// Agreements reach every thread, and nobody is left waiting (agent coordination, task 4): a new linked thread's brief carries the
// group's agreements, and a proposal waiting on a thread that can't answer (finished, stopped, or on Aider/Pi) goes to the parent's
// driver, once. Plus the task 3 review fixes on the tools. Same harness as agreement-tools.test.ts: a parent P with linked threads
// A ("Api") and B ("Cart"), and a third task "Docs" not started yet; AgentMesh over an in-memory store, GroupWatch for the group.
import assert from "node:assert/strict";
import test from "node:test";
import { AgentMesh } from "../src/agent-mesh.js";
import { GroupWatch, type GroupDeps } from "../src/group-run.js";
import { promptFor } from "../src/engine/hub.js";
import { childBrief, groupBrief, groupOf } from "../src/groups.js";
import { project } from "../src/session/projection.js";
import { MAIN_LANE, type ActorRef, type EventBody, type SessionEvent } from "../src/types.js";

const friday: ActorRef = { id: "friday", name: "Friday", kind: "system" } as ActorRef;
const human: ActorRef = { id: "u", name: "Ada", kind: "human" };
const bot: ActorRef = { id: "agent", name: "Claude Code", kind: "agent" };

type Opened = { parent: string; title: string; brief: string };

function world(o: { tools?: Record<string, string> } = {}) {
  const logs = new Map<string, SessionEvent[]>();
  const add = (sid: string, actor: ActorRef, body: object, lane?: string) => {
    const list = logs.get(sid) ?? [];
    logs.set(sid, list);
    list.push({ seq: list.length + 1, ts: Date.now(), actor, body: body as EventBody, ...(lane && lane !== MAIN_LANE ? { lane } : {}) } as SessionEvent);
    return { ok: true as const, seq: list.length };
  };
  const tick = () => new Promise((r) => setImmediate(r));
  const store = {
    state: async (sid: string) => project(sid, logs.get(sid) ?? []),
    events: async (sid: string) => logs.get(sid) ?? [],
    exists: async (sid: string) => logs.has(sid),
    // A tick before each write, as a real store's round trip: two calls at once interleave as they would live.
    append: async (sid: string, actor: ActorRef, body: EventBody, op: { lane?: string } = {}) => (await tick(), add(sid, actor, body, op.lane)),
  };
  const instructed: { sid: string; lane: string; text: string; o?: { agreement?: true } }[] = [];
  const opened: Opened[] = [];
  const deps = {
    state: store.state,
    events: store.events,
    append: async (sid: string, body: EventBody, lane?: string) => (add(sid, friday, body, lane), { ok: true }),
    instruct: async (sid: string, lane: string, text: string, o?: { agreement?: true }) => (instructed.push({ sid, lane, text, ...(o ? { o } : {}) }), true),
    open: async (parent: string, t: { title: string }, x: { brief: string }) => (opened.push({ parent, title: t.title, brief: x.brief }), `new-${t.title}`),
    stop: async () => {},
    away: async () => false,
    autoOn: async () => false,
    startSplit: async () => {},
    otherTool: async () => null,
    setAuto: async () => {},
    waits: { batch: 10_000 },
  } as unknown as GroupDeps;
  const watch = new GroupWatch(deps);
  const mesh = new AgentMesh(store as never, { wake: async () => {} } as never);
  mesh.groupRoot = (sid) => watch.rootOf(sid);

  add("P", human, { type: "session.created", title: "Checkout", ownerId: "u", ownerName: "Ada" });
  add("P", bot, { type: "engine.attached", engine: { tool: "claude", cwd: "/w/p", hostId: "h" } }, MAIN_LANE);
  add("P", friday, { type: "split.proposed", id: "s1", fromLane: MAIN_LANE, fromName: "Claude Code", threads: [{ title: "Api", task: "api", does: "Api" }, { title: "Cart", task: "cart", does: "Cart" }, { title: "Docs", task: "Write the docs.", does: "Docs", after: ["Api"] }] });
  add("P", friday, { type: "split.answered", id: "s1", answer: "start" });
  for (const [sid, title, cwd] of [["A", "Api", "/w/a"], ["B", "Cart", "/w/b"]] as const) {
    add(sid, human, { type: "session.created", title, ownerId: "u", ownerName: "Ada", options: { parent: "P" } });
    add(sid, bot, { type: "engine.attached", engine: { tool: o.tools?.[sid] ?? "claude", cwd, hostId: "h" } }, MAIN_LANE);
    add("P", friday, { type: "thread.started", sid, title, tool: o.tools?.[sid] ?? "claude", invite: "i", fromName: "Claude Code", split: "s1" });
  }
  /** One turn of `sid`'s agent: started, its last words, ended as `outcome`. Returns the run.ended event, as the hub would hear it. */
  const turn = (sid: string, said: string, outcome: "done" | "error" = "done") => {
    add(sid, friday, { type: "run.started", causedBy: 0 });
    add(sid, bot, { type: "agent.message", text: said, toolCalls: [] });
    add(sid, friday, { type: "run.ended", outcome });
    return logs.get(sid)!.at(-1)!;
  };
  return { logs, mesh, watch, add, turn, instructed, opened, tick };
}

type W = ReturnType<typeof world>;
const of = (w: W, sid: string, type: string) => (w.logs.get(sid) ?? []).filter((e) => e.body.type === type);
const told = (w: W, sid: string, re: RegExp) => (w.logs.get(sid) ?? []).filter((e) => e.body.type === "instruction" && re.test(e.body.text));
const propose = (w: W, from: string, to: string[], extra: Record<string, unknown> = {}) =>
  w.mesh.call(from, MAIN_LANE, "propose_agreement", { to, title: "Cart API", terms: "GET /api/cart returns { items: Item[], total: number }", files: ["api/cart.ts"], ...extra });
const lastId = (w: W) => (of(w, "P", "agreement.proposed").at(-1)!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
/** Lets the watcher's work started by hear (not awaited) run through the in-memory store. */
const settle = async (w: W) => {
  for (let i = 0; i < 40; i++) await w.tick();
};
const parentAsks = (w: W, id: string) => w.instructed.filter((x) => x.sid === "P" && x.text.includes(`(id ${id})`));

// ── The brief ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test("childBrief and groupBrief carry the agreements block when there is one, and nothing more when there isn't", () => {
  const block = 'Agreements in this group (keep to them; to change one, propose_agreement with replaces):\n- "Cart API" (Api, Cart): GET /api/cart';
  const parent = { title: "Checkout", asker: "Claude Code", sid: "P" };
  const t = { title: "Docs", task: "Write the docs.", owns: [] };
  assert.equal(childBrief(t, [], parent), childBrief(t, [], parent, [], ""));
  const b = childBrief(t, [], parent, [], block);
  assert.ok(b.includes(block), b);
  assert.match(b, /\(Started by Claude Code from "Checkout"\./, "how a thread knows its parent is kept");
  const w = world();
  const g = groupOf(w.logs.get("P")!);
  assert.equal(groupBrief(g), groupBrief(g, ""));
  assert.ok(groupBrief(g, block).endsWith(block));
  assert.equal(groupBrief({ ...g, tasks: [] }, block), "", "a thread that never split has no group brief");
});

test("a new linked thread started after an agreement was made gets a brief with its title and terms", async () => {
  const w = world();
  w.add("P", friday, { type: "agreement.made", id: "m1", title: "Cart API", terms: "GET /api/cart returns { items: Item[], total: number }", files: ["api/cart.ts"], between: ["A", "B"] });
  // Docs waits on Api: Api finishing lets it start.
  w.turn("A", "Done: the cart endpoint is in.");
  await w.watch.pass("P");
  w.watch.stopAll();
  const docs = w.opened.find((x) => x.title === "Docs");
  assert.ok(docs, `Docs started: ${JSON.stringify(w.opened.map((x) => x.title))}`);
  assert.match(docs.brief, /"Cart API" \(Api, Cart\): GET \/api\/cart returns \{ items: Item\[\], total: number \}/);
  assert.match(docs.brief, /^Write the docs\./);
});

// ── Nobody left waiting ───────────────────────────────────────────────────────────────────────────────────────────────────────────

test("a proposal to B that B's finished task never answers: the parent's driver is asked once, on B's run.ended, with the id", async () => {
  const w = world();
  const r = await propose(w, "A", ["Cart"]);
  assert.ok(!r.isError, r.output);
  const id = lastId(w);
  assert.equal(told(w, "B", new RegExp(id)).length, 1, "B, still live, is told");
  const end = w.turn("B", "Done: the cart page is in.");
  w.watch.hear("B", end);
  await settle(w);
  const asks = parentAsks(w, id);
  assert.equal(asks.length, 1, JSON.stringify(w.instructed));
  assert.equal(asks[0]!.lane, MAIN_LANE);
  assert.equal(asks[0]!.text, `[Friday] "Cart API" was proposed to "Cart", which can't answer now. Accept or decline it for that thread with answer_agreement (id ${id}).`);
  assert.deepEqual(asks[0]!.o, { agreement: true }, "the parent's ask to answer is never a chat row of its own");
  // A second end in the group asks nothing more.
  const again = w.turn("B", "Done.");
  w.watch.hear("B", again);
  w.watch.hear("A", w.turn("A", "Done."));
  await settle(w);
  w.watch.stopAll();
  assert.equal(parentAsks(w, id).length, 1);
});

test("a thread told mid-turn gets the turn after it to answer: the parent isn't asked on the end of the turn it was told in", async () => {
  const w = world();
  w.add("B", friday, { type: "run.started", causedBy: 0 });
  await propose(w, "A", ["Cart"]);
  const id = lastId(w);
  w.add("B", bot, { type: "agent.message", text: "Done: the cart page is in.", toolCalls: [] });
  w.add("B", friday, { type: "run.ended", outcome: "done" });
  w.watch.hear("B", w.logs.get("B")!.at(-1)!);
  await settle(w);
  assert.equal(parentAsks(w, id).length, 0, "its next turn reads the proposal");
  w.watch.hear("B", w.turn("B", "Done, nothing else."));
  await settle(w);
  w.watch.stopAll();
  assert.equal(parentAsks(w, id).length, 1);
});

test("a proposal to B where B runs aider: B isn't told, and the parent is asked at the next run.ended in the group", async () => {
  const w = world({ tools: { B: "aider" } });
  const r = await propose(w, "A", ["Cart"]);
  assert.ok(!r.isError, r.output);
  const id = lastId(w);
  assert.equal(of(w, "B", "instruction").length, 0, "Aider has no answer_agreement");
  w.watch.hear("A", w.turn("A", "Working on it; the cart route is next."));
  await settle(w);
  w.watch.stopAll();
  assert.equal(parentAsks(w, id).length, 1, JSON.stringify(w.instructed));
});

test("an answered proposal asks the parent nothing", async () => {
  const w = world();
  await propose(w, "A", ["Cart"]);
  const id = lastId(w);
  await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  w.watch.hear("B", w.turn("B", "Done."));
  await settle(w);
  w.watch.stopAll();
  assert.equal(parentAsks(w, id).length, 0);
});

// ── Review fix 1: a finished or stopped target isn't woken ───────────────────────────────────────────────────────────────────────

test("a proposal to a finished or stopped thread doesn't wake it; a live one is told without interrupting", async () => {
  for (const outcome of ["done", "error"] as const) {
    const w = world();
    w.turn("B", outcome === "done" ? "Done: the cart page is in." : "", outcome);
    const r = await propose(w, "A", ["Cart"]);
    assert.ok(!r.isError, r.output);
    assert.equal(of(w, "B", "instruction").length, 0, outcome);
    assert.match(r.output, /Cart can't answer now, so "Checkout" answers for it\./, r.output);
  }
  const w = world();
  w.add("B", friday, { type: "run.started", causedBy: 0 });
  await propose(w, "A", ["Cart"]);
  const toB = of(w, "B", "instruction");
  assert.equal(toB.length, 1);
  assert.equal((toB[0]!.body as Extract<EventBody, { type: "instruction" }>).interrupt, false);
});

// ── Review fix 2: the parent's driver answers for a thread ───────────────────────────────────────────────────────────────────────

test("the parent's driver answers for a thread it names (forThread); a sibling can't, and the parent without a thread can't", async () => {
  const w = world({ tools: { B: "aider" } });
  await propose(w, "A", ["Cart"]);
  const id = lastId(w);
  const bare = await w.mesh.call("P", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  assert.equal(bare.isError, true, "the parent names the thread it answers for");
  const sib = await w.mesh.call("A", MAIN_LANE, "answer_agreement", { id, answer: "accept", thread: "Cart" });
  assert.equal(sib.isError, true, "only the parent's driver answers for another thread");
  assert.equal(of(w, "P", "agreement.answered").length, 0);
  const r = await w.mesh.call("P", MAIN_LANE, "answer_agreement", { id, answer: "accept", thread: "Cart" });
  assert.ok(!r.isError, r.output);
  const a = of(w, "P", "agreement.answered");
  assert.equal(a.length, 1);
  const b = a[0]!.body as Extract<EventBody, { type: "agreement.answered" }>;
  assert.equal(b.by, "P");
  assert.equal(b.forThread, "B");
  assert.equal(told(w, "A", /^\[Friday\] Agreed in this group: "Cart API"/).length, 1);
});

// ── Review fix 3: two accepts at once announce once ──────────────────────────────────────────────────────────────────────────────

test("two accepts racing announce Agreed once", async () => {
  const line = /^\[Friday\] Agreed in this group: "Cart API"/;
  {
    const w = world();
    await propose(w, "A", ["Cart"]);
    const id = lastId(w);
    await Promise.all([w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "accept" }), w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "accept" })]);
    assert.equal(told(w, "A", line).length, 1, "the same thread twice");
  }
  {
    // A three-way proposal from the parent, both threads accepting at once.
    const w = world();
    await propose(w, "P", ["Api", "Cart"]);
    const id = lastId(w);
    await Promise.all([w.mesh.call("A", MAIN_LANE, "answer_agreement", { id, answer: "accept" }), w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "accept" })]);
    assert.equal(told(w, "P", line).length, 1, "two threads at once");
  }
});

// ── Review fix 4: paths stay inside the repo ─────────────────────────────────────────────────────────────────────────────────────

test("a proposal with a file outside the repo (absolute, or up out of it) is refused and writes nothing", async () => {
  for (const f of ["/etc/cart.ts", "C:\\elsewhere\\cart.ts", "../other/cart.ts", "..\\other\\cart.ts", "./../cart.ts"]) {
    const w = world();
    const r = await propose(w, "A", ["Cart"], { files: ["api/cart.ts", f] });
    assert.equal(r.isError, true, f);
    assert.match(r.output, /repo-relative/, r.output);
    assert.equal(of(w, "P", "agreement.proposed").length, 0, f);
  }
  const w = world();
  const ok = await propose(w, "A", ["Cart"], { files: ["/w/a/api/cart.ts"] });
  assert.ok(!ok.isError, ok.output);
  assert.deepEqual((of(w, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>).files, ["api/cart.ts"], "its own worktree's path is made relative");
});

// ── Review fix 5: only a thread an agreement binds changes it ────────────────────────────────────────────────────────────────────

test("a replaces proposal must come from a thread the replaced agreement binds", async () => {
  const w = world();
  w.add("P", friday, { type: "agreement.made", id: "m1", title: "Cart API", terms: "GET /api/cart", files: ["api/cart.ts"], between: ["A", "B"] });
  const outsider = await w.mesh.call("P", MAIN_LANE, "propose_agreement", { to: ["Cart"], title: "Cart API v2", terms: "GET /api/cart/v2", files: ["api/cart.ts"], replaces: "m1" });
  assert.equal(outsider.isError, true);
  assert.match(outsider.output, /Only the threads "Cart API" binds can change it: Api, Cart\./, outsider.output);
  assert.equal(of(w, "P", "agreement.proposed").length, 0);
  const own = await w.mesh.call("A", MAIN_LANE, "propose_agreement", { to: ["Cart"], title: "Cart API v2", terms: "GET /api/cart/v2", files: ["api/cart.ts"], replaces: "m1" });
  assert.ok(!own.isError, own.output);
});

test("a proposal waiting on a thread unlinked since: the parent is asked, naming it by id, and can answer for it", async () => {
  const w = world();
  await propose(w, "A", ["Cart"]);
  const id = lastId(w);
  w.add("P", friday, { type: "thread.unlinked", sid: "B", title: "Cart" });
  w.watch.hear("A", w.turn("A", "Working on it; the cart route is next."));
  await settle(w);
  w.watch.stopAll();
  const asks = parentAsks(w, id);
  assert.equal(asks.length, 1, JSON.stringify(w.instructed));
  assert.match(asks[0]!.text, /was proposed to "B", which can't answer now/);
  const r = await w.mesh.call("P", MAIN_LANE, "answer_agreement", { id, answer: "decline", thread: "B", note: "B left the group" });
  assert.ok(!r.isError, r.output);
  assert.equal((of(w, "P", "agreement.answered")[0]!.body as Extract<EventBody, { type: "agreement.answered" }>).forThread, "B");
});

// ── Review fix round 1 ───────────────────────────────────────────────────────────────────────────────────────────────────────────

test("two turn ends heard together ask the parent once", async () => {
  const w = world({ tools: { B: "aider" } });
  await propose(w, "A", ["Cart"]);
  const id = lastId(w);
  const end = w.turn("A", "Working on it.");
  w.watch.hear("A", end);
  w.watch.hear("A", end);
  w.watch.hear("P", w.turn("P", "Waiting on the threads."));
  await settle(w);
  w.watch.stopAll();
  assert.equal(parentAsks(w, id).length, 1, JSON.stringify(w.instructed));
});

test("a send to the parent that fails is tried again at the next turn end", async () => {
  const w = world({ tools: { B: "aider" } });
  await propose(w, "A", ["Cart"]);
  const id = lastId(w);
  let fail = true;
  const sends: string[] = [];
  (w.watch as unknown as { d: GroupDeps }).d.instruct = async (_sid, _lane, text) => (sends.push(text), !fail);
  w.watch.hear("A", w.turn("A", "Working on it."));
  await settle(w);
  fail = false;
  w.watch.hear("A", w.turn("A", "Still on it."));
  await settle(w);
  w.watch.hear("A", w.turn("A", "Still on it."));
  await settle(w);
  w.watch.stopAll();
  assert.equal(sends.filter((t) => t.includes(`(id ${id})`)).length, 2, "the failed one, then one that went");
});

test("a thread the person stopped: no run.ended, read as stopped; not woken, and the parent is asked on the Stop", async () => {
  const w = world();
  w.add("B", friday, { type: "run.started", causedBy: 0 });
  w.add("B", human, { type: "run.pause" });
  const r = await propose(w, "A", ["Cart"]);
  assert.match(r.output, /Cart can't answer now/, r.output);
  assert.equal(of(w, "B", "instruction").length, 0, "a stopped thread isn't woken");
  const id = lastId(w);
  w.watch.hear("B", w.logs.get("B")!.at(-1)!);
  await settle(w);
  w.watch.stopAll();
  assert.equal(parentAsks(w, id).length, 1, JSON.stringify(w.instructed));
});

test("the parent can't answer for a thread that can still answer itself", async () => {
  const w = world();
  await propose(w, "A", ["Cart"]);
  const id = lastId(w);
  const r = await w.mesh.call("P", MAIN_LANE, "answer_agreement", { id, answer: "accept", thread: "Cart" });
  assert.equal(r.isError, true);
  assert.match(r.output, /"Cart" can still answer "Cart API" itself\. Leave it to that thread\./);
  assert.equal(of(w, "P", "agreement.answered").length, 0);
});

test("a switched parent driver's brief names its own thread \"this thread\" and the others by title or id", () => {
  const w = world();
  w.add("P", friday, { type: "agreement.made", id: "m1", title: "Cart API", terms: "GET /api/cart", files: ["api/cart.ts"], between: ["P", "B", "Z"] });
  w.add("P", bot, { type: "instruction", text: "carry on", interrupt: false, handoff: { fromLane: MAIN_LANE, fromName: "Codex", toName: "Claude Code", reason: "r", carried: [] } });
  const seq = w.logs.get("P")!.length;
  const own = promptFor(w.logs.get("P")!, [seq], [], "", "", true, "P").prompt;
  assert.match(own, /"Cart API" \(this thread, Cart, Z\): GET \/api\/cart/, own);
  const other = promptFor(w.logs.get("P")!, [seq], [], "", "", true).prompt;
  assert.match(other, /"Cart API" \(P, Cart, Z\): GET \/api\/cart/, other);
});

test("a proposal waiting on the parent's own thread, which can't answer now: it is asked to answer it itself, not for itself", async () => {
  const w = world();
  // The parent's driver ended its turn done.
  w.turn("P", "Done: the split is running.");
  const r = await propose(w, "A", ["Checkout"]);
  assert.ok(!r.isError, r.output);
  const id = lastId(w);
  w.watch.hear("A", w.turn("A", "Working on it; next I'll wire the tests."));
  await settle(w);
  w.watch.stopAll();
  const asks = parentAsks(w, id);
  assert.equal(asks.length, 1, JSON.stringify(w.instructed));
  assert.equal(asks[0]!.text, `[Friday] "Cart API" was proposed to this thread and still waits on its answer. Answer it yourself with answer_agreement (id ${id}): accept, or decline with a note.`);
  // And it can: answered as its own, with no thread named.
  const a = await w.mesh.call("P", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  assert.ok(!a.isError, a.output);
});
