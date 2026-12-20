// Holds across the group (agent coordination, task 2): a linked thread's held files and its started, unfinished task's owned files
// are kept for it across the whole group, not only between threads sharing one worktree. Driven through GroupWatch with an
// in-memory GroupDeps.
import assert from "node:assert/strict";
import test from "node:test";
import { GroupWatch, type GroupDeps } from "../src/group-run.js";
import { AgentMesh } from "../src/agent-mesh.js";
import { project } from "../src/session/projection.js";
import { MAIN_LANE, type ActorRef, type EventBody, type SessionEvent } from "../src/types.js";

const friday: ActorRef = { id: "friday", name: "Friday", kind: "system" } as ActorRef;
const human: ActorRef = { id: "u", name: "Ada", kind: "human" };
const bot: ActorRef = { id: "agent", name: "Claude Code", kind: "agent" };

function world() {
  const logs = new Map<string, SessionEvent[]>();
  const told: { sid: string; lane: string; text: string }[] = [];
  const add = (sid: string, body: object, lane?: string, actor: ActorRef = friday) => {
    const list = logs.get(sid) ?? [];
    logs.set(sid, list);
    list.push({ seq: list.length + 1, ts: Date.now(), actor, body: body as EventBody, ...(lane && lane !== MAIN_LANE ? { lane } : {}) } as SessionEvent);
  };
  const deps: GroupDeps = {
    state: async (sid) => project(sid, logs.get(sid) ?? []),
    events: async (sid) => logs.get(sid) ?? [],
    append: async (sid, body, lane) => (add(sid, body, lane), { ok: true }),
    instruct: async (sid, lane, text) => (told.push({ sid, lane, text }), true),
    open: async () => "x",
    stop: async () => {},
    away: async () => false,
    autoOn: async () => false,
    startSplit: async () => {},
    otherTool: async () => null,
    setAuto: async () => {},
    waits: { claim: 0 },
  };
  const watch = new GroupWatch(deps);
  return { logs, told, add, deps, watch };
}

/** A parent P with two linked threads, A and B, each in its own worktree; B's task owns `owns`. */
function group(owns: string[] = []) {
  const w = world();
  w.add("P", { type: "session.created", title: "Checkout", ownerId: "u", ownerName: "Ada" }, undefined, human);
  w.add("P", { type: "split.proposed", id: "s1", fromLane: MAIN_LANE, fromName: "Claude Code", threads: [{ title: "Api", task: "api", does: "Api", owns: ["api/"] }, { title: "Cart", task: "cart", does: "Cart", owns }] });
  w.add("P", { type: "split.answered", id: "s1", answer: "start" });
  for (const [sid, title, cwd] of [["A", "Api", "/w/a"], ["B", "Cart", "/w/b"]] as const) {
    w.add(sid, { type: "session.created", title, ownerId: "u", ownerName: "Ada", options: { parent: "P" } }, undefined, human);
    w.add(sid, { type: "engine.attached", engine: { tool: "claude", cwd, hostId: "h" } }, MAIN_LANE, bot);
    w.add("P", { type: "thread.started", sid, title, tool: "claude", invite: "i", fromName: "Claude Code", split: "s1" });
  }
  // Both at work.
  w.add("A", { type: "run.started", causedBy: 1 }, MAIN_LANE, bot);
  w.add("B", { type: "run.started", causedBy: 1 }, MAIN_LANE, bot);
  return w;
}

const edit = (file: string): EventBody => ({ type: "agent.message", text: "", toolCalls: [{ id: "c1", name: "edit", arguments: JSON.stringify({ file_path: file, old_string: "a", new_string: "b" }) }] }) as unknown as EventBody;
const watched = (w: ReturnType<typeof world>, kind?: string) => (w.logs.get("P") ?? []).filter((e) => e.body.type === "group.watch" && (!kind || e.body.kind === kind));
const claim = (w: ReturnType<typeof world>, sid: string, body: EventBody) => (w.watch as unknown as { claim(sid: string, ev: { body: EventBody; lane?: string }): Promise<void> }).claim(sid, { body });

test("a thread in its own worktree editing a file another linked thread holds is told once, naming it and the file", async () => {
  const w = group();
  w.add("B", { type: "files.held", paths: ["web/checkout/"], why: "the cart" }, MAIN_LANE, bot);
  const ev = edit("./web\\checkout\\Cart.tsx");
  w.add("A", ev, MAIN_LANE, bot);
  await claim(w, "A", ev);
  assert.equal(w.told.length, 1);
  assert.equal(w.told[0]!.sid, "A");
  assert.match(w.told[0]!.text, /web\/checkout\/Cart\.tsx/);
  assert.match(w.told[0]!.text, /"Cart"/);
  assert.equal(watched(w, "claim").length, 1);
});

test("an absolute path inside the thread's own worktree matches a hold too", async () => {
  const w = group();
  w.add("B", { type: "files.held", paths: ["web/checkout/"] }, MAIN_LANE, bot);
  assert.deepEqual(await w.watch.heldInGroup("A", ["/w/a/web/checkout/Cart.tsx"]), [{ path: "web/checkout/Cart.tsx", title: "Cart" }]);
});

test("the write guard never refuses a held or owned file: only another thread's uncommitted change in a worktree they share", async () => {
  const w = group(["web/checkout/"]);
  w.add("B", { type: "files.held", paths: ["web/checkout/"] }, MAIN_LANE, bot);
  assert.equal(await w.watch.claimHolder("A", "/w/a/web/checkout/Cart.tsx"), null, "held and owned by Cart: a warning after, never a refusal");
  assert.equal(await w.watch.claimHolder("A", "/w/a/api/y.ts"), null);
  // A thread sharing its parent's worktree: the parent's own uncommitted change there is refused.
  const s = world();
  s.add("P", { type: "session.created", title: "Checkout", ownerId: "u", ownerName: "Ada" }, undefined, human);
  s.add("P", { type: "engine.attached", engine: { tool: "claude", cwd: "/w/p", hostId: "h" } }, MAIN_LANE, bot);
  s.add("P", { type: "split.proposed", id: "s1", fromLane: MAIN_LANE, fromName: "Claude Code", threads: [{ title: "Tax", task: "tax", does: "Tax", owns: [] }] });
  s.add("P", { type: "split.answered", id: "s1", answer: "start" });
  s.add("S", { type: "session.created", title: "Tax", ownerId: "u", ownerName: "Ada", options: { parent: "P", shared: true } }, undefined, human);
  s.add("S", { type: "engine.attached", engine: { tool: "claude", cwd: "/w/p", hostId: "h" } }, MAIN_LANE, bot);
  s.add("P", { type: "thread.started", sid: "S", title: "Tax", tool: "claude", invite: "i", fromName: "Claude Code", split: "s1", shared: true });
  s.add("P", { type: "agent.message", text: "", toolCalls: [{ id: "c1", name: "edit", arguments: JSON.stringify({ path: "/w/p/cart.js" }) }] }, MAIN_LANE, bot);
  s.add("P", { type: "agent.diff", base: "x", files: [{ path: "cart.js", status: "modified", additions: 1, deletions: 0, patch: "+" }] }, MAIN_LANE, bot);
  assert.equal(await s.watch.claimHolder("S", "/w/p/cart.js"), "Checkout");
  assert.equal(await s.watch.claimHolder("S", "/w/p/other.js"), null);
});

test("a file both owned by another's task and held by it: one instruction and one watch line, no crossover line besides", async () => {
  const w = group(["web/checkout/"]);
  w.add("B", { type: "files.held", paths: ["web/checkout/"] }, MAIN_LANE, bot);
  const ev = edit("web/checkout/Cart.tsx");
  w.add("A", ev, MAIN_LANE, bot);
  await claim(w, "A", ev);
  w.add("A", { type: "agent.diff", base: "x", files: [{ path: "web/checkout/Cart.tsx", status: "modified", additions: 1, deletions: 0, patch: "+" }] }, MAIN_LANE, bot);
  await w.watch.pass("P");
  assert.equal(w.told.filter((t) => t.sid === "A").length, 1);
  assert.equal(watched(w, "claim").length, 1);
  assert.equal(watched(w, "crossover").length, 0, "the claim line says it already");
});

test("a finished thread's owned files are no longer kept for it", async () => {
  const w = group(["web/checkout/"]);
  w.add("B", { type: "agent.message", text: "Done: the cart is built and its tests pass." }, MAIN_LANE, bot);
  w.add("B", { type: "run.ended", outcome: "done" }, MAIN_LANE, bot);
  const ev = edit("web/checkout/Cart.tsx");
  w.add("A", ev, MAIN_LANE, bot);
  await claim(w, "A", ev);
  assert.equal(w.told.length, 0);
  assert.deepEqual(await w.watch.heldInGroup("A", ["web/checkout/Cart.tsx"]), []);
});

test("heldInGroup names the other thread holding each path, and nothing outside a group", async () => {
  const w = group();
  w.add("B", { type: "files.held", paths: ["web/checkout/"], why: "the cart" }, MAIN_LANE, bot);
  assert.deepEqual(await w.watch.heldInGroup("A", ["web/checkout/x.ts", "api/y.ts"]), [{ path: "web/checkout/x.ts", title: "Cart", why: "the cart" }]);
  assert.deepEqual(await w.watch.heldInGroup("B", ["web/checkout/x.ts"]), [], "its own hold isn't another's");
  w.add("L", { type: "session.created", title: "Lone", ownerId: "u", ownerName: "Ada" }, undefined, human);
  assert.deepEqual(await w.watch.heldInGroup("L", ["web/checkout/x.ts"]), []);
});

test("claim_files names a path another linked thread holds and doesn't hold it", async () => {
  const events: SessionEvent[] = [];
  const store = {
    state: async () => project("A", events),
    events: async () => events,
    exists: async () => true,
    append: async (_sid: string, actor: ActorRef, body: EventBody, o: { lane?: string } = {}) => (events.push({ seq: events.length + 1, ts: Date.now(), actor, body, ...(o.lane && o.lane !== MAIN_LANE ? { lane: o.lane } : {}) } as SessionEvent), { ok: true as const, seq: events.length }),
  };
  await store.append("A", human, { type: "session.created", title: "Api", ownerId: "u", ownerName: "Ada" } as EventBody);
  const mesh = new AgentMesh(store as never, { wake: async () => {} } as never);
  mesh.groupHeld = async (_sid, paths) => paths.filter((p) => p.startsWith("web/checkout/")).map((path) => ({ path, title: "Cart", why: "the cart" }));
  const r = await mesh.holdFiles("A", MAIN_LANE, ["./web/checkout/Cart.tsx", "api/y.ts"], "the api");
  assert.match(r.output, /Holding api\/y\.ts/);
  assert.match(r.output, /- web\/checkout\/Cart\.tsx: Cart, for the cart/);
  assert.deepEqual((await store.state()).holds?.[MAIN_LANE]?.paths, ["api/y.ts"]);
});

test("a claim line stands for the crossover: the owner changing the same file too while one works brings one settle", async () => {
  const w = group(["web/checkout/"]);
  w.add("B", { type: "files.held", paths: ["web/checkout/"] }, MAIN_LANE, bot);
  const ev = edit("web/checkout/Cart.tsx");
  w.add("A", ev, MAIN_LANE, bot);
  await claim(w, "A", ev);
  const diff = { type: "agent.diff", base: "x", files: [{ path: "web/checkout/Cart.tsx", status: "modified", additions: 1, deletions: 0, patch: "+" }] };
  w.add("A", diff, MAIN_LANE, bot);
  w.add("B", diff, MAIN_LANE, bot);
  await w.watch.pass("P");
  await w.watch.pass("P");
  assert.equal(watched(w, "claim").length, 1);
  assert.equal(watched(w, "crossover").length, 0);
  const settles = watched(w, "settle");
  assert.equal(settles.length, 1);
  assert.equal(settles[0]!.body.type === "group.watch" ? settles[0]!.body.detail : "", "web/checkout/Cart.tsx");
  w.watch.stopAll();
});

test("a stopped thread lets go of what it held and owned: no note to others, and Between agents lists none of it", async () => {
  const w = group(["web/checkout/"]);
  w.add("B", { type: "files.held", paths: ["web/checkout/", "web/cart.css"] }, MAIN_LANE, bot);
  const betweenHolds = async () => ((await (w.watch as unknown as { betweenFor(root: string): Promise<{ holds: { path: string; title: string }[] } | null> }).betweenFor("P"))?.holds ?? []).filter((h) => h.title === "Cart");
  assert.equal((await betweenHolds()).length, 2, "held and owned while it works");
  assert.equal((await w.watch.heldInGroup("A", ["web/cart.css", "web/checkout/x.ts"])).length, 2);
  // The person stops Cart (a Stop writes run.pause, not a run.ended: projection.ts keeps its hold).
  w.add("B", { type: "run.pause" }, MAIN_LANE, human);
  assert.deepEqual(await w.watch.heldInGroup("A", ["web/cart.css", "web/checkout/x.ts"]), []);
  const ev = edit("web/checkout/Cart.tsx");
  w.add("A", ev, MAIN_LANE, bot);
  await claim(w, "A", ev);
  assert.equal(w.told.length, 0, "nobody told to leave a stopped thread's files");
  assert.deepEqual(await betweenHolds(), []);
  w.watch.stopAll();
});

test("a multi-repo thread: a hold on another repo's file is named under that repo's folder name, and so is the path asked about", async () => {
  const w = group();
  w.add("A", { type: "folder.dirs", dirs: ["/w/types"] }, MAIN_LANE, bot);
  w.add("B", { type: "files.held", paths: ["types/src/cart.ts"] }, MAIN_LANE, bot);
  assert.deepEqual(await w.watch.heldInGroup("A", ["/w/types/src/cart.ts", "/w/a/api/x.ts"]), [{ path: "types/src/cart.ts", title: "Cart" }]);
});
