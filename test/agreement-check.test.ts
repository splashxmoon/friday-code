// Friday checks the code keeps to the agreements (agent coordination, task 5): a linked thread's turn that changed files an agreement
// covers is checked once per agreement per run on the cheap model (GroupDeps.checkAgreement, stubbed here). A break tells both sides
// once; kept on the breaker's later run clears it; still broken after the breaker's next run goes to the parent's driver, once, never
// as a group.escalated and never to the person. Bring together's rehearsal names a break still standing and goes ahead anyway.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { agreementsOf } from "../src/agreements.js";
import { GroupWatch, type GroupDeps } from "../src/group-run.js";
import { project } from "../src/session/projection.js";
import { rehearse } from "../src/thread-combine.js";
import { MAIN_LANE, type ActorRef, type EventBody, type SessionEvent } from "../src/types.js";

const friday: ActorRef = { id: "friday", name: "Friday", kind: "system" } as ActorRef;
const human: ActorRef = { id: "u", name: "Ada", kind: "human" };
const bot: ActorRef = { id: "agent", name: "Claude Code", kind: "agent" };

const TERMS = "Cart total is an integer number of cents";

function world(replies: (string | null)[] = [], shared?: Map<string, SessionEvent[]>) {
  const logs = shared ?? new Map<string, SessionEvent[]>();
  const add = (sid: string, actor: ActorRef, body: object, lane?: string) => {
    const list = logs.get(sid) ?? [];
    logs.set(sid, list);
    list.push({ seq: list.length + 1, ts: Date.now(), actor, body: body as EventBody, ...(lane && lane !== MAIN_LANE ? { lane } : {}) } as SessionEvent);
    return list.at(-1)!;
  };
  const tick = () => new Promise((r) => setImmediate(r));
  const instructed: { sid: string; lane: string; text: string; o?: { agreement?: true } }[] = [];
  const asked: { sid: string; request: string }[] = [];
  const deps = {
    state: async (sid: string) => project(sid, logs.get(sid) ?? []),
    events: async (sid: string) => (await tick(), logs.get(sid) ?? []),
    append: async (sid: string, body: EventBody, lane?: string) => (await tick(), add(sid, friday, body, lane), { ok: true }),
    instruct: async (sid: string, lane: string, text: string, o?: { agreement?: true }) => (instructed.push({ sid, lane, text, ...(o ? { o } : {}) }), add(sid, friday, { type: "instruction", text, interrupt: false, ...(o?.agreement ? { agreement: true } : {}) }, lane), true),
    open: async () => "x",
    stop: async () => {},
    away: async () => false,
    autoOn: async () => false,
    startSplit: async () => {},
    otherTool: async () => null,
    setAuto: async () => {},
    checkAgreement: async (sid: string, request: string) => (asked.push({ sid, request }), await tick(), replies.length ? replies.shift()! : null),
    waits: { batch: 10_000 },
  } as unknown as GroupDeps;
  const watch = new GroupWatch(deps);
  if (!shared) seed(add);
  /**
   * One turn of `sid`'s agent that changed `files` (its last change set, its patches written as version `v`), ended done with more
   * still to do (so the thread can still answer); the run.ended event, as the hub hears it.
   */
  const turn = (sid: string, files: string[], v = 1) => {
    add(sid, friday, { type: "run.started", causedBy: 0 });
    add(sid, bot, { type: "agent.message", text: "Working on it; next I'll wire the tests.", toolCalls: [] });
    add(sid, bot, { type: "agent.diff", base: "abc", files: files.map((p) => ({ path: p, status: "modified", additions: 1, deletions: 1, patch: `@@ -1 +1 @@\n-old ${p}\n+new ${p} v${v}` })) });
    return add(sid, friday, { type: "run.ended", outcome: "done" });
  };
  const settle = async () => {
    for (let i = 0; i < 60; i++) await tick();
  };
  const of = (sid: string, type: string) => (logs.get(sid) ?? []).filter((e) => e.body.type === type);
  return { logs, watch, add, turn, settle, of, instructed, asked };
}

function seed(add: (sid: string, actor: ActorRef, body: object, lane?: string) => SessionEvent) {
  add("P", human, { type: "session.created", title: "Checkout", ownerId: "u", ownerName: "Ada" });
  add("P", bot, { type: "engine.attached", engine: { tool: "claude", cwd: "/w/p", hostId: "h" } }, MAIN_LANE);
  add("P", friday, { type: "split.proposed", id: "s1", fromLane: MAIN_LANE, fromName: "Claude Code", threads: [{ title: "Api", task: "api", does: "Api" }, { title: "Cart", task: "cart", does: "Cart" }] });
  add("P", friday, { type: "split.answered", id: "s1", answer: "start" });
  for (const [sid, title, cwd] of [["A", "Api", "/w/a"], ["B", "Cart", "/w/b"]] as const) {
    add(sid, human, { type: "session.created", title, ownerId: "u", ownerName: "Ada", options: { parent: "P" } });
    add(sid, bot, { type: "engine.attached", engine: { tool: "claude", cwd, hostId: "h" } }, MAIN_LANE);
    add("P", friday, { type: "thread.started", sid, title, tool: "claude", invite: "i", fromName: "Claude Code", split: "s1" });
  }
  add("P", friday, { type: "agreement.made", id: "m1", title: "Cart total", terms: TERMS, files: ["web/checkout/"], between: ["A", "B"] });
}

test("a run that changes a covered file and breaks the agreement: one agreement.broken, the breaker and the other side told once each", async () => {
  const w = world(["BROKEN: uses float"]);
  const end = w.turn("A", ["web/checkout/Cart.tsx", "README.md"]);
  w.watch.hear("A", end);
  w.watch.hear("A", end); // heard twice, as two nodes might: still one check
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.asked.length, 1, "one check per agreement per run");
  assert.match(w.asked[0]!.request, /Terms: Cart total is an integer number of cents/);
  assert.match(w.asked[0]!.request, /--- web\/checkout\/Cart\.tsx\n@@ -1 \+1 @@/);
  assert.doesNotMatch(w.asked[0]!.request, /README/, "only the covered files' patches");
  const broken = w.of("P", "agreement.broken");
  assert.equal(broken.length, 1);
  const { patches, ...rest } = broken[0]!.body as Extract<EventBody, { type: "agreement.broken" }>;
  assert.deepEqual(rest, { type: "agreement.broken", id: "m1", sid: "A", title: "Api", file: "web/checkout/Cart.tsx", why: "uses float" });
  assert.match(patches ?? "", /^[0-9a-f]{16}$/, "the checked patches' hash, so a restart doesn't check them again");
  assert.equal(agreementsOf(w.logs.get("P")!)[0]!.status, "broken");
  assert.deepEqual(
    w.instructed.map((x) => [x.sid, x.lane, x.text]),
    [
      ["A", MAIN_LANE, `[Friday] "Cart total" is broken in web/checkout/Cart.tsx: uses float. Agreed: ${TERMS}. Settle it with "Cart" (ask_session), then keep to it or propose a change.`],
      ["B", MAIN_LANE, `[Friday] "Cart total" is broken in web/checkout/Cart.tsx: uses float. Agreed: ${TERMS}. Settle it with "Api" (ask_session), then keep to it or propose a change.`],
    ],
  );
});

test("a run that changes only files no agreement covers is never checked", async () => {
  const w = world(["BROKEN: x"]);
  w.watch.hear("A", w.turn("A", ["README.md", "web/checkoutX.ts"]));
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.asked.length, 0);
  assert.equal(w.instructed.length, 0);
});

test("no verdict (the day's cap spent, the model failed, or an answer that isn't KEPT or BROKEN): nothing turns broken, nobody is told", async () => {
  for (const reply of [null, "I think it is probably fine?"]) {
    const w = world([reply]);
    w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
    await w.settle();
    w.watch.stopAll();
    assert.equal(w.asked.length, 1);
    assert.equal(w.of("P", "agreement.broken").length, 0, String(reply));
    assert.equal(w.instructed.length, 0, String(reply));
  }
});

test("a thread that isn't bound by the agreement isn't checked against it", async () => {
  const w = world(["BROKEN: x"]);
  w.add("P", friday, { type: "agreement.made", id: "m2", title: "Only P", terms: "t", files: ["api/"], between: ["P"] });
  w.watch.hear("A", w.turn("A", ["api/cart.ts"]));
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.asked.length, 0);
});

test("broken, then the breaker's next run keeps to it: agreement.kept, and it reads agreed again", async () => {
  const w = world(["BROKEN: uses float", "KEPT"]);
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
  await w.settle();
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"], 2));
  await w.settle();
  w.watch.stopAll();
  const kept = w.of("P", "agreement.kept");
  assert.equal(kept.length, 1);
  assert.equal((kept[0]!.body as Extract<EventBody, { type: "agreement.kept" }>).sid, "A");
  assert.equal(agreementsOf(w.logs.get("P")!)[0]!.status, "agreed");
});

test("still broken after the breaker's next run (after it was told): the parent's driver is told once, never a group.escalated, nothing more to the threads", async () => {
  const w = world(["BROKEN: uses float", "BROKEN: still a float", "BROKEN: still a float"]);
  for (let i = 0; i < 3; i++) {
    w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"], i + 1));
    await w.settle();
  }
  w.watch.stopAll();
  assert.equal(w.asked.length, 3);
  const toP = w.instructed.filter((x) => x.sid === "P");
  assert.equal(toP.length, 1, JSON.stringify(w.instructed));
  assert.equal(toP[0]!.lane, MAIN_LANE);
  assert.equal(toP[0]!.text, `[Friday] "Cart total" is still broken in web/checkout/Cart.tsx after "Api" was told: still a float. Agreed: ${TERMS}. Settle it between "Api" and "Cart": tell them which way to go, or propose a change (id m1).`);
  assert.equal(w.instructed.filter((x) => x.sid === "A").length, 1, "the breaker was told once, at the break");
  assert.equal(w.instructed.filter((x) => x.sid === "B").length, 1);
  for (const sid of ["P", "A", "B"]) assert.equal(w.of(sid, "group.escalated").length, 0, sid);
  // Broken and still broken are the agents' words, never chat rows of their own (event-item.tsx reads the flag).
  for (const x of w.instructed) assert.deepEqual(x.o, { agreement: true }, x.text);
});

test("the other side breaking it while the first break stands: both sides told, and the first stays the one that broke it", async () => {
  const w = world(["BROKEN: uses float", "BROKEN: reads a string"]);
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
  await w.settle();
  w.instructed.length = 0;
  w.watch.hear("B", w.turn("B", ["web/checkout/Total.tsx"]));
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.of("P", "agreement.broken").length, 1, "not written again");
  assert.equal(agreementsOf(w.logs.get("P")!)[0]!.broken?.sid, "A");
  assert.deepEqual(
    w.instructed.map((x) => [x.sid, x.text]),
    [
      ["B", `[Friday] "Cart total" is broken in web/checkout/Total.tsx: reads a string. Agreed: ${TERMS}. Settle it with "Api" (ask_session), then keep to it or propose a change.`],
      ["A", `[Friday] "Cart total" is broken in web/checkout/Total.tsx: reads a string. Agreed: ${TERMS}. Settle it with "Cart" (ask_session), then keep to it or propose a change.`],
    ],
  );
  assert.equal(w.instructed.filter((x) => x.sid === "P").length, 0, "not the parent's");
});

test("two runs with the same covered patch: one check; changed again, checked again", async () => {
  const w = world(["BROKEN: uses float", "BROKEN: still"]);
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
  await w.settle();
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx", "README.md"]));
  await w.settle();
  assert.equal(w.asked.length, 1, "the same covered patch isn't checked again");
  // Its next run after it was told left it broken, the same patch or not: the parent's driver settles it (once).
  assert.equal(w.instructed.filter((x) => x.sid === "P").length, 1);
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"], 2));
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.asked.length, 2);
  assert.equal(w.instructed.filter((x) => x.sid === "P").length, 1);
});

test("after a restart, the patches a break was written with aren't checked again; a no-verdict check is tried again", async () => {
  const w = world(["BROKEN: uses float"]);
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
  await w.settle();
  w.watch.stopAll();
  const again = world(["KEPT"], w.logs);
  again.watch.hear("A", again.turn("A", ["web/checkout/Cart.tsx"]));
  await again.settle();
  again.watch.stopAll();
  assert.equal(again.asked.length, 0, "seeded from agreement.broken");
  const n = world([null, "KEPT"]);
  n.watch.hear("A", n.turn("A", ["web/checkout/Cart.tsx"]));
  await n.settle();
  n.watch.hear("A", n.turn("A", ["web/checkout/Cart.tsx"]));
  await n.settle();
  n.watch.stopAll();
  assert.equal(n.asked.length, 2, "no verdict leaves nothing seen");
});

test("a breaker alone in the agreement is still told", async () => {
  const w = world(["BROKEN: uses float"]);
  w.add("P", friday, { type: "agreement.made", id: "m2", title: "Solo", terms: "t", files: ["solo/"], between: ["A"] });
  w.watch.hear("A", w.turn("A", ["solo/x.ts"]));
  await w.settle();
  w.watch.stopAll();
  assert.deepEqual(w.instructed.map((x) => [x.sid, x.text]), [["A", `[Friday] "Solo" is broken in solo/x.ts: uses float. Agreed: t. Keep to it or propose a change.`]]);
});

// ── The rehearsal ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

test("rehearse with a broken agreement in the root log: the note names it still broken, and ok is unchanged", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agreement-check-"));
  process.env.FRIDAY_WORKTREES = path.join(root, "wt");
  const main = path.join(root, "main");
  execFileSync("git", ["init", "-q", "-b", "main", main]);
  await writeFile(path.join(main, "a.js"), "export const a = 1;\n");
  g(main, "add", "-A");
  g(main, "commit", "-qm", "base");
  const one = path.join(root, "one");
  g(main, "worktree", "add", "-q", "-b", "one", one);
  await writeFile(path.join(one, "b.js"), "export const b = 2;\n");
  const w = world(["BROKEN: uses float"]);
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
  await w.settle();
  w.watch.stopAll();
  const list = agreementsOf(w.logs.get("P")!);
  const r = await rehearse(main, [{ title: "One", cwd: one }], null, list);
  assert.equal(r.ok, true, r.note);
  assert.match(r.note, /^1 merged\nAgreement "Cart total" still broken in web\/checkout\/Cart\.tsx\.$/);
  const clean = await rehearse(main, [{ title: "One", cwd: one }], null, agreementsOf(w.logs.get("P")!.filter((e) => e.body.type !== "agreement.broken")));
  assert.equal(clean.ok, true);
  assert.equal(clean.note, "1 merged", "nothing added when none is broken");
  // Two at once: the one a newer set replaced says nothing of its own.
  const both = await Promise.all([rehearse(main, [{ title: "One", cwd: one }], null, list), rehearse(main, [{ title: "One", cwd: one }], null, list)]);
  for (const x of both) if (x.note.startsWith("Replaced")) assert.equal(x.note, "Replaced by a newer one");
  assert.ok(both.some((x) => x.note.includes("still broken")));
});

test("still broken by its next run without touching the files again: the parent's driver is told once all the same", async () => {
  const w = world(["BROKEN: uses float"]);
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
  await w.settle();
  // A's next turn (the one the break line started) ends having changed nothing the agreement covers, and with no change at all.
  w.watch.hear("A", w.turn("A", ["README.md"]));
  await w.settle();
  w.add("A", friday, { type: "run.started", causedBy: 0 });
  w.watch.hear("A", w.add("A", friday, { type: "run.ended", outcome: "error" }));
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.asked.length, 1, "nothing new to check");
  const toP = w.instructed.filter((x) => x.sid === "P");
  assert.equal(toP.length, 1, JSON.stringify(w.instructed));
  assert.match(toP[0]!.text, /^\[Friday\] "Cart total" is still broken in web\/checkout\/Cart\.tsx after "Api" was told: uses float\./);
});

test("a break whose other side can't answer: only the breaker and the parent's driver are told", async () => {
  const w = world(["BROKEN: uses float"]);
  // Cart finished its task.
  w.add("B", friday, { type: "run.started", causedBy: 0 });
  w.add("B", bot, { type: "agent.message", text: "Done: the cart is built and its tests pass." });
  w.add("B", friday, { type: "run.ended", outcome: "done" });
  w.watch.hear("A", w.turn("A", ["web/checkout/Cart.tsx"]));
  await w.settle();
  w.watch.stopAll();
  assert.deepEqual(
    w.instructed.map((x) => [x.sid, x.text]),
    [
      ["A", `[Friday] "Cart total" is broken in web/checkout/Cart.tsx: uses float. Agreed: ${TERMS}. Keep to it or propose a change.`],
      ["P", `[Friday] "Cart total" is broken in web/checkout/Cart.tsx by "Api": uses float. Agreed: ${TERMS}. "Cart" can't answer now, so settle it: tell "Api" which way to go, or propose a change (id m1).`],
    ],
  );
});

test("a session in no group: its turn's end reads nothing for agreements", async () => {
  const w = world(["BROKEN: x"]);
  w.add("L", human, { type: "session.created", title: "Lone", ownerId: "u", ownerName: "Ada" });
  const d = (w.watch as unknown as { d: GroupDeps }).d;
  const read: string[] = [];
  const events = d.events;
  d.events = async (sid) => (read.push(sid), events(sid));
  w.watch.hear("L", w.turn("L", ["web/checkout/Cart.tsx"]));
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.asked.length, 0);
  assert.deepEqual(read, [], "not even its own log");
});

test("a change in another repo the thread works in is checked against an agreement naming that repo's folder", async () => {
  const w = world(["BROKEN: total is a float"]);
  w.add("P", friday, { type: "agreement.made", id: "m3", title: "Cart type", terms: TERMS, files: ["types/src/"], between: ["A", "B"] });
  w.add("A", friday, { type: "run.started", causedBy: 0 });
  w.add("A", bot, { type: "agent.message", text: "Working on it; next I'll wire the tests.", toolCalls: [] });
  w.add("A", bot, { type: "agent.diff", base: "abc", files: [{ path: "src/cart.ts", repo: "/w/types", status: "modified", additions: 1, deletions: 1, patch: "+total: number" }] });
  w.watch.hear("A", w.add("A", friday, { type: "run.ended", outcome: "done" }));
  await w.settle();
  w.watch.stopAll();
  assert.equal(w.asked.length, 1);
  assert.match(w.asked[0]!.request, /--- types\/src\/cart\.ts\n\+total: number/);
  assert.equal((w.of("P", "agreement.broken")[0]!.body as Extract<EventBody, { type: "agreement.broken" }>).file, "types/src/cart.ts");
});
