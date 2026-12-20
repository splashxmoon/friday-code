// Agreement tools for agents (agent coordination, task 3): propose_agreement, answer_agreement and list_agreements, driven through
// AgentMesh over an in-memory store of a parent P with two linked threads, A ("Api") and B ("Cart"), and GroupWatch.rootOf for the
// group's root.
import assert from "node:assert/strict";
import test from "node:test";
import { AgentMesh } from "../src/agent-mesh.js";
import { GroupWatch, type GroupDeps } from "../src/group-run.js";
import { NOT_LINKED } from "../src/orchestration.js";
import { project } from "../src/session/projection.js";
import { MAIN_LANE, type ActorRef, type EventBody, type SessionEvent } from "../src/types.js";

const friday: ActorRef = { id: "friday", name: "Friday", kind: "system" } as ActorRef;
const human: ActorRef = { id: "u", name: "Ada", kind: "human" };
const bot: ActorRef = { id: "agent", name: "Claude Code", kind: "agent" };

function world() {
  const logs = new Map<string, SessionEvent[]>();
  const add = (sid: string, actor: ActorRef, body: object, lane?: string) => {
    const list = logs.get(sid) ?? [];
    logs.set(sid, list);
    list.push({ seq: list.length + 1, ts: Date.now(), actor, body: body as EventBody, ...(lane && lane !== MAIN_LANE ? { lane } : {}) } as SessionEvent);
    return { ok: true as const, seq: list.length };
  };
  const store = {
    state: async (sid: string) => project(sid, logs.get(sid) ?? []),
    events: async (sid: string) => logs.get(sid) ?? [],
    exists: async (sid: string) => logs.has(sid),
    append: async (sid: string, actor: ActorRef, body: EventBody, o: { lane?: string } = {}) => add(sid, actor, body, o.lane),
  };
  const deps = {
    state: store.state,
    events: store.events,
    append: async (sid: string, body: EventBody, lane?: string) => (add(sid, friday, body, lane), { ok: true }),
    instruct: async () => true,
    open: async () => "x",
    stop: async () => {},
    away: async () => false,
    autoOn: async () => false,
    startSplit: async () => {},
    otherTool: async () => null,
    setAuto: async () => {},
  } as unknown as GroupDeps;
  const watch = new GroupWatch(deps);
  const mesh = new AgentMesh(store as never, { wake: async () => {} } as never);
  mesh.groupRoot = (sid) => watch.rootOf(sid);

  add("P", human, { type: "session.created", title: "Checkout", ownerId: "u", ownerName: "Ada" });
  add("P", bot, { type: "engine.attached", engine: { tool: "claude", cwd: "/w/p", hostId: "h" } }, MAIN_LANE);
  add("P", friday, { type: "split.proposed", id: "s1", fromLane: MAIN_LANE, fromName: "Claude Code", threads: [{ title: "Api", task: "api", does: "Api" }, { title: "Cart", task: "cart", does: "Cart" }] });
  add("P", friday, { type: "split.answered", id: "s1", answer: "start" });
  for (const [sid, title, cwd] of [["A", "Api", "/w/a"], ["B", "Cart", "/w/b"]] as const) {
    add(sid, human, { type: "session.created", title, ownerId: "u", ownerName: "Ada", options: { parent: "P" } });
    add(sid, bot, { type: "engine.attached", engine: { tool: "claude", cwd, hostId: "h" } }, MAIN_LANE);
    add("P", friday, { type: "thread.started", sid, title, tool: "claude", invite: "i", fromName: "Claude Code", split: "s1" });
  }
  // A thread outside the group, and a lone one.
  add("X", human, { type: "session.created", title: "Elsewhere", ownerId: "u", ownerName: "Ada" });
  add("L", human, { type: "session.created", title: "Lone", ownerId: "u", ownerName: "Ada" });
  add("L", bot, { type: "engine.attached", engine: { tool: "claude", cwd: "/w/l", hostId: "h" } }, MAIN_LANE);
  return { logs, mesh, watch };
}

const of = (w: ReturnType<typeof world>, sid: string, type: string) => (w.logs.get(sid) ?? []).filter((e) => e.body.type === type);
const told = (w: ReturnType<typeof world>, sid: string, re: RegExp) =>
  (w.logs.get(sid) ?? []).filter((e) => e.body.type === "instruction" && re.test(e.body.text));

const propose = (w: ReturnType<typeof world>, from: string, to: string[]) =>
  w.mesh.call(from, MAIN_LANE, "propose_agreement", { to, title: "Cart API", terms: "GET /api/cart returns { items: Item[], total: number }", files: ["./api/cart.ts", "web\\checkout/"] });

test("rootOf: a linked thread's parent, the parent itself when it has tasks, null outside a group", async () => {
  const w = world();
  assert.equal(await w.watch.rootOf("A"), "P");
  assert.equal(await w.watch.rootOf("P"), "P");
  assert.equal(await w.watch.rootOf("L"), null);
});

test("a proposal from A to its sibling B lands in the root's log, and B is told without being interrupted", async () => {
  const w = world();
  const r = await propose(w, "A", ["Cart"]);
  assert.ok(!r.isError, r.output);
  assert.match(r.output, /^Proposed "Cart API" to Cart\. Build against it once they accept; until then carry on with the rest\./);
  const p = of(w, "P", "agreement.proposed");
  assert.equal(p.length, 1);
  const b = p[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>;
  assert.equal(b.from, "A");
  assert.equal(b.fromTitle, "Api");
  assert.deepEqual(b.to, ["B"]);
  assert.deepEqual(b.files, ["api/cart.ts", "web/checkout/"]);
  const toB = of(w, "B", "instruction");
  assert.equal(toB.length, 1);
  const ib = toB[0]!.body as Extract<EventBody, { type: "instruction" }>;
  assert.equal(ib.interrupt, false);
  assert.ok(ib.text.includes(b.id), "names the id to answer");
  assert.match(ib.text, /answer_agreement/);
  assert.equal(of(w, "A", "instruction").length, 0, "the proposer isn't told its own proposal");
});

test("a proposal naming a thread outside the group is refused with the not-linked words and writes nothing", async () => {
  const w = world();
  const before = (w.logs.get("P") ?? []).length;
  for (const to of [["X"], ["Cart", "X"]]) {
    const r = await propose(w, "A", to);
    assert.equal(r.isError, true);
    assert.ok(r.output.includes(NOT_LINKED), r.output);
  }
  assert.equal((w.logs.get("P") ?? []).length, before);
  assert.equal(of(w, "B", "instruction").length, 0);
});

test("a proposal to nobody is refused", async () => {
  const w = world();
  const r = await propose(w, "A", []);
  assert.equal(r.isError, true);
  assert.equal(of(w, "P", "agreement.proposed").length, 0);
});

test("a thread with no group can't propose: agreements are for linked threads", async () => {
  const w = world();
  const r = await propose(w, "L", ["Cart"]);
  assert.equal(r.isError, true);
  assert.match(r.output, /Agreements are for linked threads\./);
});

test("B accepting makes it agreed: A and B, the threads it binds, each hear it once; the parent, not bound, hears nothing", async () => {
  const w = world();
  await propose(w, "A", ["B"]);
  const id = (of(w, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
  const r = await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  assert.ok(!r.isError, r.output);
  const a = of(w, "P", "agreement.answered");
  assert.equal(a.length, 1);
  assert.equal((a[0]!.body as Extract<EventBody, { type: "agreement.answered" }>).by, "B");
  const line = /^\[Friday\] Agreed in this group: "Cart API": GET \/api\/cart returns \{ items: Item\[\], total: number \}$/;
  for (const sid of ["A", "B"]) {
    const got = told(w, sid, line);
    assert.equal(got.length, 1, sid);
    assert.equal((got[0]!.body as Extract<EventBody, { type: "instruction" }>).interrupt, false);
  }
  assert.equal(told(w, "P", /Agreed in this group/).length, 0, "the parent isn't in between");
  // Already agreed: a second answer is refused and nothing more is said.
  const again = await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "decline" });
  assert.equal(again.isError, true);
  assert.equal(of(w, "P", "agreement.answered").length, 1);
  assert.equal(told(w, "A", line).length, 1);
});

test("only a thread the proposal went to may answer it, and a declined one can't be answered again", async () => {
  const w = world();
  await propose(w, "A", ["B"]);
  const id = (of(w, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
  const fromA = await w.mesh.call("A", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  assert.equal(fromA.isError, true);
  const fromP = await w.mesh.call("P", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  assert.equal(fromP.isError, true);
  assert.equal(of(w, "P", "agreement.answered").length, 0);
  const no = await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "decline", note: "total is cents" });
  assert.ok(!no.isError, no.output);
  const again = await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  assert.equal(again.isError, true);
  assert.equal(of(w, "P", "agreement.answered").length, 1);
});

test("list_agreements in B before answering shows the waiting proposal and its id; after, the agreement", async () => {
  const w = world();
  await propose(w, "A", ["Cart"]);
  const id = (of(w, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
  const before = await w.mesh.call("B", MAIN_LANE, "list_agreements", {});
  assert.ok(!before.isError, before.output);
  assert.ok(before.output.includes(id), before.output);
  assert.match(before.output, /Cart API/);
  await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id, answer: "accept" });
  const after = await w.mesh.call("A", MAIN_LANE, "list_agreements", {});
  assert.match(after.output, /"Cart API" \(Api, Cart\): GET \/api\/cart/);
});

test("every agreement instruction carries the agreement flag, so none is a chat row of its own: the ask, the agreed line, the decline", async () => {
  const w = world();
  await propose(w, "A", ["B"]);
  const first = (of(w, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
  await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id: first, answer: "accept" });
  await w.mesh.call("A", MAIN_LANE, "propose_agreement", { to: ["B"], title: "Cart event", terms: "cart.updated carries { total }", files: ["web/events.ts"] });
  const second = (of(w, "P", "agreement.proposed")[1]!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
  await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id: second, answer: "decline", note: "no event" });
  const kinds = [/proposes an agreement/, /Agreed in this group/, /declined "Cart event"/];
  for (const re of kinds) {
    const got = [...told(w, "A", re), ...told(w, "B", re)];
    assert.ok(got.length, String(re));
    for (const e of got) assert.equal((e.body as Extract<EventBody, { type: "instruction" }>).agreement, true, String(re));
  }
});

/** A's turn ended done with nothing left to do: its task is finished, so it can't answer any more. */
const finish = (w: ReturnType<typeof world>, sid: string) => {
  const add = (body: object, actor: ActorRef) => {
    const list = w.logs.get(sid)!;
    list.push({ seq: list.length + 1, ts: Date.now(), actor, body: body as EventBody } as SessionEvent);
  };
  add({ type: "run.started", causedBy: 0 }, friday);
  add({ type: "agent.message", text: "Done: the api is built and its tests pass." }, bot);
  add({ type: "run.ended", outcome: "done" }, friday);
};

test("a finished thread hears no agreement news: neither the Agreed line nor a decline starts a turn in it", async () => {
  const w = world();
  await propose(w, "A", ["B"]);
  const first = (of(w, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
  finish(w, "A");
  const before = of(w, "A", "instruction").length;
  const r = await w.mesh.call("B", MAIN_LANE, "answer_agreement", { id: first, answer: "accept" });
  assert.ok(!r.isError, r.output);
  assert.equal(told(w, "B", /Agreed in this group/).length, 1, "the thread still at work hears it");
  assert.equal(of(w, "A", "instruction").length, before, "the finished proposer is not started again for it");
  // A decline back to a finished proposer: not sent either.
  const w2 = world();
  await propose(w2, "A", ["B"]);
  const id2 = (of(w2, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>).id;
  finish(w2, "A");
  const n = of(w2, "A", "instruction").length;
  await w2.mesh.call("B", MAIN_LANE, "answer_agreement", { id: id2, answer: "decline", note: "no" });
  assert.equal(of(w2, "A", "instruction").length, n);
});

test("a thread working in another repo too names that repo's files under its folder's name", async () => {
  const w = world();
  w.logs.get("A")!.push({ seq: w.logs.get("A")!.length + 1, ts: Date.now(), actor: bot, body: { type: "folder.dirs", dirs: ["/w/shared-types"] } as EventBody } as SessionEvent);
  const r = await w.mesh.call("A", MAIN_LANE, "propose_agreement", { to: ["B"], title: "Cart type", terms: "Cart is { items, total }", files: ["/w/shared-types/src/cart.ts", "/w/a/api/cart.ts"] });
  assert.ok(!r.isError, r.output);
  const b = of(w, "P", "agreement.proposed")[0]!.body as Extract<EventBody, { type: "agreement.proposed" }>;
  assert.deepEqual(b.files, ["shared-types/src/cart.ts", "api/cart.ts"]);
});

test("the agreement tools and their words are offered only in a group of linked threads", async () => {
  const w = world();
  const inGroup = await w.mesh.listingFor("A", true);
  assert.ok(inGroup.tools.some((t) => t.name === "propose_agreement"));
  assert.match(inGroup.instructions, /propose_agreement/);
  const outside = await w.mesh.listingFor("X", true);
  for (const name of ["propose_agreement", "answer_agreement", "list_agreements"]) assert.ok(!outside.tools.some((t) => t.name === name), name);
  assert.doesNotMatch(outside.instructions, /agreement/);
});
