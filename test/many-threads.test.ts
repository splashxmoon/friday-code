// Many linked threads at once (Arun, 2026-12-22: "Friday caps a run at four threads, so the other seven are written but not started: WHY
// ARE WE CAPPING"): every thread of a split starts, nothing is dropped or stuck without a word, and a thread that can't start or finish
// never holds the others. The rules (groups.ts, thread-split.ts), and the watcher over a group whose record is kept in memory.
import assert from "node:assert/strict";
import { cpus, totalmem } from "node:os";
import test from "node:test";
import { betweenOf, GroupWatch, type GroupDeps } from "../src/group-run.js";
import { groupOf, runningRoom, startable, wakeText } from "../src/groups.js";
import { capBack } from "../src/orchestration.js";
import { project } from "../src/session/projection.js";
import { cleanSplit, type SplitThread } from "../src/thread-split.js";
import { MAIN_LANE, type ActorRef, type EventBody, type SessionEvent } from "../src/types.js";

const friday = { id: "friday", name: "Friday", kind: "system" } as ActorRef;
const human = { id: "u", name: "Ada", kind: "human" } as ActorRef;
const bot = { id: "agent", name: "Claude Code", kind: "agent" } as ActorRef;

const ROOM = runningRoom(totalmem() / 2 ** 30, cpus().length);

/**
 * A parent thread "P" whose split of `threads` was started, over logs kept in memory. Each thread opened gets a session of its own, its
 * coding tool attached at once, unless `o.attach` says not: then its start failed, as app.ts startThread says it. `o.quit`: Friday was
 * closed in the middle of it. `ago` puts every event so far that many milliseconds further back.
 */
function world(threads: object[], o: { attach?: (title: string, n: number) => boolean; quit?: boolean; deps?: Partial<GroupDeps> } = {}) {
  const logs = new Map<string, SessionEvent[]>();
  const add = (sid: string, actor: ActorRef, body: object, lane?: string) => {
    const list = logs.get(sid) ?? [];
    logs.set(sid, list);
    list.push({ seq: list.length + 1, ts: Date.now(), actor, body: body as EventBody, ...(lane && lane !== MAIN_LANE ? { lane } : {}) } as SessionEvent);
  };
  const opened: { title: string; sid: string }[] = [];
  const told: { sid: string; text: string }[] = [];
  const starts = new Map<string, "now" | "done" | "failed">();
  const tries = new Map<string, number>();
  const start = async (parent: string, sid: string, title: string) => {
    const n = (tries.get(sid) ?? 0) + 1;
    tries.set(sid, n);
    if (o.quit && n === 1) return;
    const ok = o.attach?.(title, n) ?? true;
    starts.set(sid, ok ? "done" : "failed");
    if (ok) attach(sid);
    else await watch.unstarted(parent, sid, title, "no room on the disk");
  };
  const attach = (sid: string, engine: object = {}) => add(sid, bot, { type: "engine.attached", engine: { tool: "claude", cwd: `/w/${sid}`, hostId: "h", ...engine } });
  const deps = {
    state: async (sid: string) => project(sid, logs.get(sid) ?? []),
    events: async (sid: string) => logs.get(sid) ?? [],
    append: async (sid: string, body: EventBody, lane?: string) => (add(sid, friday, body, lane), { ok: true }),
    instruct: async (sid: string, lane: string, text: string) => (told.push({ sid, text }), add(sid, friday, { type: "instruction", text, interrupt: false }, lane), true),
    open: async (parent: string, t: { title: string; split: string }) => {
      const sid = `t${opened.length + 1}`;
      opened.push({ title: t.title, sid });
      add(sid, human, { type: "session.created", title: t.title, ownerId: "u", ownerName: "Ada", options: { parent, oneAgent: true } });
      add(sid, human, { type: "engine.expected", tool: "claude", hostId: "h", hostName: "Mac" });
      add(parent, bot, { type: "thread.started", sid, title: t.title, tool: "claude", invite: "", fromName: "Claude Code", ...(t.split ? { split: t.split } : {}) });
      add(sid, bot, { type: "instruction", text: `Do ${t.title}`, interrupt: false });
      await start(parent, sid, t.title);
      return sid;
    },
    opening: (sid: string) => starts.get(sid),
    reopen: (parent: string, sid: string, t: { title: string }) => void start(parent, sid, t.title),
    stop: async () => {},
    away: async () => false,
    autoOn: async () => false,
    startSplit: async () => true,
    otherTool: async () => null,
    setAuto: async () => {},
    waits: { batch: 5, start: 0 },
    ...o.deps,
  } as unknown as GroupDeps;
  const watch = new GroupWatch(deps);
  add("P", human, { type: "session.created", title: "Shop", ownerId: "u", ownerName: "Ada", options: { oneAgent: true } });
  attach("P");
  add("P", bot, { type: "split.proposed", id: "s1", fromLane: MAIN_LANE, fromName: "Claude Code", threads: cleanSplit(threads) });
  add("P", human, { type: "split.answered", id: "s1", answer: "start" });
  /** One turn of `sid`'s agent, ended done with its task done, or as `end` says. */
  const turn = (sid: string, said = "Done: all of it is finished.", end: object = { outcome: "done" }) => {
    add(sid, friday, { type: "run.started", causedBy: 0 });
    add(sid, bot, { type: "agent.message", text: said, toolCalls: [] });
    add(sid, friday, { type: "run.ended", ...end });
  };
  const ago = (ms: number) => {
    for (const list of logs.values()) for (const e of list) (e as { ts: number }).ts -= ms;
  };
  const group = () => groupOf(logs.get("P")!);
  const kept = (type: string) => logs.get("P")!.filter((e) => e.body.type === type).map((e) => e.body as Record<string, unknown>);
  /** The parent's agent takes up what it was told last, and ends a turn on it. */
  const parentTurn = (said = "Done it here.") => {
    const ask = logs.get("P")!.findLast((e) => e.body.type === "instruction")!;
    add("P", bot, { type: "instructions.delivered", seqs: [ask.seq], turn: `t${ask.seq}` });
    turn("P", said);
  };
  const tell = (sid: string) => told.filter((x) => x.sid === sid).map((x) => x.text);
  return { logs, add, attach, watch, opened, told, tell, tries, turn, parentTurn, ago, group, kept };
}
const parts = (n: number, more: object = {}) => Array.from({ length: n }, (_, i) => ({ title: `Part ${i + 1}`, task: `Do part ${i + 1}`, ...more }));

test("two threads asked for by one name each get a name and a session of their own, once", async (t) => {
  const s = cleanSplit([{ title: "Add tests", task: "for the api" }, { title: "Docs", task: "x", after: ["add tests"] }, { title: "add tests", task: "for the ui" }])!;
  assert.deepEqual(s.map((x) => x.title), ["Add tests", "Docs", "add tests 2"]);
  assert.deepEqual(s[1]!.after, ["Add tests", "add tests 2"], "a wait on the name waits on both");
  assert.deepEqual(cleanSplit(s), s, "cleaned again on Start, nothing moves");
  const long = cleanSplit([1, 2].map(() => ({ title: "x".repeat(200), task: "x" })))!;
  assert.deepEqual(long.map((x) => x.title.length), [80, 80]);
  assert.notEqual(long[0]!.title, long[1]!.title);
  // In the group: opened once each, however many passes.
  const w = world([{ title: "Add tests", task: "for the api" }, { title: "Add tests", task: "for the ui" }, { title: "Docs", task: "x" }]);
  t.after(() => w.watch.stopAll());
  for (let i = 0; i < 6; i++) await w.watch.pass("P");
  assert.equal(w.opened.length, 3, `three sessions: ${w.opened.map((x) => x.title).join(", ")}`);
});

test("a split kept from before with two threads of one name, or one renamed to a queued one's, still opens each once", () => {
  const alike = [{ title: "Add tests", task: "a", does: "a" }, { title: "Add tests", task: "b", does: "b" }] as SplitThread[];
  const log: object[] = [{ type: "split.proposed", id: "s", fromLane: "main", fromName: "C", threads: alike }, { type: "split.answered", id: "s", answer: "start" }];
  const evs = () => log.map((body, i) => ({ seq: i + 1, ts: i, actor: friday, body }) as unknown as SessionEvent);
  for (let i = 0; i < 6; i++) for (const t of startable(groupOf(evs()), () => "running", 18)) log.push({ type: "thread.started", sid: `k${log.length}`, title: t.title, tool: "claude", invite: "", fromName: "C", split: "s" });
  const g = groupOf(evs());
  assert.equal(new Set(g.tasks.map((t) => t.sid)).size, 2);
  assert.ok(g.tasks.every((t) => t.sid && !t.replaced), "neither took the other's place");
  // All started: a second try on another tool takes the first's place, as before.
  const again = groupOf([...evs(), { seq: 99, ts: 99, actor: friday, body: { type: "thread.started", sid: "new", title: "Add tests", tool: "codex", invite: "", fromName: "C", split: "s" } } as unknown as SessionEvent]);
  assert.equal(again.tasks.length, 2);
  assert.equal(again.tasks[0]!.sid, "new");
});

test("a wait is kept whatever its capitals, and one that can't be is said, with why; a loop costs only the wait that closes it", () => {
  const lost: string[] = [];
  const s = cleanSplit([
    { title: "Page", task: "x", after: ["Api", "docs", "Schema", "page"] },
    { title: "Docs", task: "x" },
    { title: "Api", task: "x", after: ["Page"] },
  ], lost)!;
  assert.deepEqual(s.map((t) => t.after), [["Docs"], undefined, ["Page"]], "Page still waits on Docs");
  assert.deepEqual(lost, ['"Page" on "Schema" (no thread by that name in this split)', '"Page" on "page" (itself)', '"Page" on "Api" ("Api" waits on it)']);
});

test("a split Friday starts while the person is Away and couldn't yet is tried again until it goes, and not once it is answered", async (t) => {
  let tries = 0;
  const w = world(parts(2), { deps: { away: async () => true, autoOn: async () => true, waits: { batch: 5, again: 10 }, startSplit: async () => ++tries >= 3 } });
  t.after(() => w.watch.stopAll());
  const proposed = (id: string) => ({ type: "split.proposed", id, fromLane: MAIN_LANE, fromName: "Claude Code", threads: cleanSplit(parts(2)) }) as unknown as EventBody;
  w.add("P", bot, proposed("s2"));
  w.watch.hear("P", { body: proposed("s2") });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(tries, 3, "refused twice, then it goes");
  w.watch.hear("P", { body: proposed("s1") });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(tries, 3, "one already answered is left alone");
});

const settle = () => new Promise((r) => setTimeout(r, 30));

test("a thread whose coding tool didn't start is started again on the same session, and works when it does", async (t) => {
  const w = world(parts(2), { attach: (title, n) => title !== "Part 1" || n > 1 });
  t.after(() => w.watch.stopAll());
  for (let i = 0; i < 4; i++) await w.watch.pass("P"), await settle();
  assert.equal(w.opened.length, 2, "no second session for it");
  assert.equal(w.tries.get("t1"), 2, "tried once more, then left alone");
  assert.equal(w.group().tasks[0]!.sid, "t1");
  assert.deepEqual(w.tell("P"), [], "nothing for the parent's agent to do");
});

test("one that never starts is tried three times in all, holds no place meanwhile, then its task is the parent's agent's and the group ends", async (t) => {
  const brought: string[][] = [];
  const w = world([...parts(2), { title: "After it", task: "Build on part 1", after: ["Part 1"] }], { attach: (title) => title !== "Part 1", deps: { bring: async (_p, sids) => void brought.push(sids) } });
  t.after(() => w.watch.stopAll());
  for (let i = 0; i < 6; i++) await w.watch.pass("P"), await settle();
  assert.equal(w.tries.get("t1"), 3);
  assert.equal(w.opened.length, 2);
  assert.equal(w.tell("P").length, 1, "asked once");
  assert.match(w.tell("P")[0]!, /^The linked thread "Part 1" couldn't finish its task \("Part 1" couldn't start, tried 3 times: no room on the disk\)\. Finish it yourself here, fully, then check it: Do part 1/);
  const row = async () => (await w.watch.view("P")).tasks[0]!;
  assert.deepEqual([(await row()).sid, (await row()).state, (await row()).waits], ["t1", "waiting", "Being done in this thread instead"], "never \"Working\"");
  // What waits on it starts once the parent's agent has done it, and not before; the group ends then, and brings in what is a thread's own.
  await w.watch.pass("P");
  assert.ok(!w.opened.some((x) => x.title === "After it"));
  w.parentTurn();
  await w.watch.pass("P");
  assert.equal((await row()).waits, "Done in this thread instead");
  assert.equal(w.opened.at(-1)!.title, "After it");
  for (const sid of ["t2", "t3"]) w.add(sid, bot, { type: "agent.diff", files: [{ path: `${sid}.js`, additions: 1, deletions: 0, patch: "" }] }), w.turn(sid);
  await w.watch.pass("P");
  await w.watch.pass("P");
  assert.equal(w.kept("group.ended").length, 1, "the end check, once");
  assert.deepEqual(brought, [["t2", "t3"]], "never the one the parent did itself");
});

test("a thread that was opening when Friday quit is started again at once, one place in the queue all along", async (t) => {
  const w = world(parts(1), { quit: true });
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  assert.equal(w.tries.get("t1"), 1);
  await w.watch.pass("P");
  await settle();
  assert.equal(w.tries.get("t1"), 2);
  assert.match(String(w.kept("group.watch")[0]!.detail), /^couldn't start: Friday was closed while it was starting/);
  await w.watch.pass("P");
  assert.equal(w.tries.get("t1"), 2, "it is up: left alone");
  // One the person stopped meanwhile isn't: their Stop stands.
  const s = world(parts(1), { quit: true });
  t.after(() => s.watch.stopAll());
  await s.watch.pass("P");
  s.add("t1", human, { type: "run.pause" });
  for (let i = 0; i < 3; i++) await s.watch.pass("P");
  assert.equal(s.tries.get("t1"), 1);
});

test("threads that never started hold no room: the ones queued behind them go", async (t) => {
  const w = world(parts(ROOM + 3), { attach: (title) => Number(title.slice(5)) > 3, deps: { waits: { batch: 5, start: 60_000 } } });
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  assert.equal(w.opened.length, ROOM);
  assert.equal((await w.watch.view("P")).tasks[0]!.waits, "Couldn't start, trying again: no room on the disk");
  await w.watch.pass("P");
  assert.equal(w.opened.length, ROOM + 3, "three never started, so three more go");
});

test("a session that can't even be made is tried three times, then handed over, with no line on every pass", async (t) => {
  const w = world(parts(1), { deps: { open: async () => Promise.reject(new Error("disk full.")) } });
  t.after(() => w.watch.stopAll());
  for (let i = 0; i < 8; i++) await w.watch.pass("P");
  assert.equal(w.kept("group.watch").filter((x) => x.kind === "cut").length, 3);
  assert.equal(w.tell("P").length, 1);
  assert.equal((await w.watch.view("P")).tasks[0]!.waits, "Being done in this thread instead");
});

test("a thread stopped by an error is sent on by Friday, then its task is the parent's; one the person stopped is left", async (t) => {
  const w = world([...parts(2), { title: "After it", task: "x", after: ["Part 1"] }]);
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  w.turn("t1", "Half of it is in.", { outcome: "error", error: "the tool exited (1)" });
  w.add("t2", friday, { type: "run.started", causedBy: 0 });
  await w.watch.pass("P");
  await settle();
  assert.deepEqual(w.tell("P"), [], "the parent's agent isn't woken for one Friday sends on itself");
  for (let i = 1; i <= 3; i++) {
    w.ago(2 * 60_000);
    await w.watch.pass("P");
    assert.equal(w.tell("t1").length, i);
    assert.match(w.tell("t1").at(-1)!, /^Carry on until the task is fully done/);
    await settle();
    w.turn("t1", "Half of it is in.", { outcome: "error", error: "the tool exited (1)" });
    await w.watch.pass("P");
  }
  w.ago(2 * 60_000);
  await w.watch.pass("P");
  assert.equal(w.tell("t1").length, 3, "three times at most");
  assert.match(w.tell("P").at(-1)!, /^The linked thread "Part 1" couldn't finish its task \("Part 1" stopped on an error: the tool exited \(1\)\)/);
  w.parentTurn();
  await w.watch.pass("P");
  assert.equal(w.opened.at(-1)!.title, "After it", "what waited on it goes on");

  // Stopped by the person, in a turn or after one that failed: never sent on, whatever the time.
  const s = world(parts(2));
  t.after(() => s.watch.stopAll());
  await s.watch.pass("P");
  s.add("t1", friday, { type: "run.started", causedBy: 0 });
  s.add("t1", human, { type: "run.pause" });
  s.turn("t2", "Half.", { outcome: "error", error: "x" });
  s.add("t2", human, { type: "run.pause" });
  for (let i = 0; i < 4; i++) s.ago(20 * 60_000), await s.watch.pass("P");
  await settle();
  assert.deepEqual([...s.tell("t1"), ...s.tell("t2")], []);
  assert.ok(!s.tell("P").some((x) => x.includes("Finish it yourself")));
});

test("a failed check nobody goes on with is the parent's agent's after a while; one out of usage waits for it to come back", async (t) => {
  const w = world(parts(2));
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  w.turn("t1");
  const end = w.logs.get("t1")!.at(-1)!.seq;
  w.add("t1", friday, { type: "proof.verdict", run: end, phase: "failed", checks: [{ command: "npm test", ran: true, ok: false, by: "friday" }] });
  const at = Date.now() + 3 * 3_600_000;
  w.turn("t2", "Half.", { outcome: "error", error: `Claude usage limit reached|${Math.floor(at / 1000)}` });
  await w.watch.pass("P");
  assert.equal(w.tell("t1").length, 1, "its own retry first");
  w.ago(20 * 60_000);
  await w.watch.pass("P");
  await settle();
  assert.ok(w.tell("P").some((x) => /^The linked thread "Part 1" couldn't finish its task \("Part 1" failed its checks and didn't go on\)/.test(x)), w.tell("P").join("\n"));
  assert.deepEqual(w.tell("t2"), [], "nothing would come of sending it on now");
  assert.ok(w.tell("P").some((x) => x.includes('"Part 2" is out of usage and goes on by itself when that comes back')));
  // Its model's service down, set to be tried again: left to that, with no word to anyone.
  const s = world(parts(1));
  t.after(() => s.watch.stopAll());
  await s.watch.pass("P");
  s.turn("t1", "Half.", { outcome: "error", error: "529 overloaded" });
  s.ago(4 * 60_000);
  s.add("t1", human, { type: "resume.scheduled", at: Date.now() + 60_000, auto: true });
  s.ago(2 * 60_000);
  await s.watch.pass("P");
  await settle();
  assert.deepEqual(s.told, []);
});

test("the parent's agent is told the truth of what is left: what goes on by itself, and what waits on one that doesn't", async (t) => {
  const w = world([{ title: "Api", task: "x" }, ...parts(5, { after: ["Api"] })]);
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  w.turn("t1", "Half.", { outcome: "error", error: "x" });
  w.add("t1", human, { type: "run.pause" });
  await w.watch.pass("P");
  await settle();
  const said = w.tell("P")[0]!;
  assert.match(said, /- "Api" was stopped by the person and stays so until they send it on: Half\./);
  assert.match(said, /No other linked thread is running now\./);
  assert.match(said, /Not going on yet: "Part 1" waits on "Api", which was stopped by the person/);
  assert.doesNotMatch(said, /still going|Every linked thread has ended/);
});

test("a second agent opened beside the thread and never written to doesn't keep the group from ending", async (t) => {
  const w = world(parts(1));
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  w.add("beside", human, { type: "session.created", title: "Codex beside Shop", ownerId: "u", ownerName: "Ada", options: { parent: "P" } });
  w.attach("beside", { tool: "codex" });
  w.add("P", human, { type: "thread.started", sid: "beside", title: "Codex beside Shop", tool: "codex", invite: "", fromName: "You" });
  w.turn("t1");
  w.ago(20 * 60_000);
  await w.watch.pass("P");
  await w.watch.pass("P");
  assert.equal(w.kept("group.ended").length, 1);
  assert.deepEqual((w.kept("group.ended")[0]!.rows as { sid: string }[]).map((r) => r.sid), ["t1"]);
  assert.deepEqual(w.tell("beside"), [], "and is never told to start on a task it doesn't have");
});

test("an overloaded computer with none of the group running starts one, not a roomful; the rest say why they wait", async (t) => {
  let busy = true;
  const w = world(parts(6), { deps: { busy: () => busy } });
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  assert.equal(w.opened.length, 1);
  await w.watch.pass("P");
  assert.equal(w.opened.length, 1, "one runs, so no more while it is overloaded");
  assert.equal((await w.watch.view("P")).tasks[1]!.waits, "Queued · this computer is busy");
  busy = false;
  await w.watch.pass("P");
  assert.equal(w.opened.length, Math.min(6, ROOM));
});

test("threads on another computer take none of this one's room, busy or not, and that one has a room of its own", async (t) => {
  const w = world([...parts(ROOM + 2, { computer: "box" }), { title: "Here", task: "x" }, { title: "Here too", task: "x", computer: "here" }], { attach: () => true, deps: { busy: () => true } });
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  assert.equal(w.opened.filter((x) => x.title.startsWith("Part")).length, ROOM, "as many there as it has room for");
  assert.deepEqual(w.opened.filter((x) => !x.title.startsWith("Part")).map((x) => x.title), ["Here"], "one here, this computer being busy");
  for (const x of w.opened) if (x.title.startsWith("Part")) w.attach(x.sid, { computer: "box" });
  await w.watch.pass("P");
  assert.equal(w.opened.length, ROOM + 1);
  const waits = (await w.watch.view("P")).tasks.filter((x) => x.waits).map((x) => x.waits);
  assert.deepEqual(waits, [`Queued · ${ROOM} of ${ROOM} running`, `Queued · ${ROOM} of ${ROOM} running`, "Queued · this computer is busy"]);
});

test("a queued thread keeps the tool, folder and kind its split was asked for with, in the parent's own log", () => {
  const at = (seq: number, body: object) => ({ seq, ts: seq, actor: friday, body }) as unknown as SessionEvent;
  const split = { type: "split.proposed", id: "s", fromLane: MAIN_LANE, fromName: "Claude Code", threads: parts(1), tool: "codex", folder: "/other", work: true };
  assert.deepEqual(groupOf([at(1, split), at(2, { type: "split.answered", id: "s", answer: "start" })]).tasks[0]!.asked, { tool: "codex", folder: "/other", work: true });
});

test("however many threads end together, the parent's agent reads enough of each to act on, and where the rest is", () => {
  const ends = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Part ${i}`, state: "blocked" as const, files: 1, said: `I was on step ${i}. ${"More of what it said. ".repeat(100)}`, check: "" }));
  for (const n of [1, 8, 19, 40]) {
    const said = wakeText(ends(n), 0);
    assert.equal(said.match(/I was on step \d+\. (More of what it said\. ?){8}/g)?.length, n, `${n} ending together`);
    assert.ok(said.length < 2_000 + n * 450, `${n}: ${said.length} characters`);
    assert.match(said, /more characters in the thread: manage_threads check\./);
  }
  assert.ok(capBack("x".repeat(5000), 50).length < 100, "a limit under the note's own length keeps to it");
});

test("threads finishing one after another are merged together once, when no more have finished for a while, and not beside the end's own merge", async (t) => {
  const merged: string[][] = [];
  const brought: string[][] = [];
  const w = world(parts(4), { deps: { waits: { batch: 5, start: 0, roll: 60 }, rehearse: async (_p, threads) => (merged.push(threads.map((x) => x.title)), { ok: true } as never), bring: async (_p, sids) => void brought.push(sids) } });
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  const end = async (n: number) => {
    w.add(`t${n}`, bot, { type: "agent.diff", files: [{ path: `${n}.js`, additions: 1, deletions: 0, patch: "" }] });
    w.turn(`t${n}`);
    await w.watch.pass("P");
  };
  for (const n of [1, 2, 3]) await end(n);
  assert.deepEqual(merged, []);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(merged.length, 1);
  assert.deepEqual([...merged[0]!].sort(), ["Part 1", "Part 2", "Part 3"]);
  await end(4);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(brought.length, 1);
  assert.equal(merged.length, 1, "the end merges them itself");
});

test("the lines between a group's agents are all sent, and one says when their agreements go unchecked", async () => {
  const at = (seq: number, body: object) => ({ seq, ts: seq, actor: friday, body }) as unknown as SessionEvent;
  const root = [...Array.from({ length: 150 }, (_, i) => at(i + 1, { type: "group.watch", sid: "a", title: "A", kind: "claim", detail: `src/${i}.ts · B` })), at(151, { type: "group.watch", sid: "", title: "", kind: "unchecked", detail: "Friday has checked agreements 90 times today" })];
  const b = betweenOf("P", [{ sid: "P", title: "Shop", events: root }, { sid: "a", title: "A", events: [] }])!;
  assert.equal(b.latest.length, 151);
  assert.equal(b.latest[0]!.text, "Friday has checked agreements 90 times today");
});

test("a thread renamed to a queued one's name leaves the waits as they were: nothing waits on itself, round and round", async (t) => {
  const w = world([{ title: "A", task: "x" }, { title: "B", task: "x", after: ["A"] }, { title: "C", task: "x", after: ["B"] }]);
  t.after(() => w.watch.stopAll());
  await w.watch.pass("P");
  w.add("P", friday, { type: "thread.renamed", sid: "t1", title: "C" });
  assert.deepEqual(w.group().tasks.map((x) => [x.title, x.after]), [["C 2", []], ["B", ["C 2"]], ["C", ["B"]]]);
  // One it is told of while the others wait on it.
  w.turn("t1", "Which database?", { outcome: "done" });
  w.add("t1", human, { type: "run.pause" });
  await w.watch.pass("P");
  w.turn("t1");
  for (let i = 2; i <= 3; i++) {
    await w.watch.pass("P");
    assert.equal(w.opened.length, i);
    w.turn(`t${i}`);
  }
});

test("a start that fails while its group is being looked at is counted, and waits its turn like any other", async () => {
  let landed = 0;
  // Every moment of the look it could fail at: as each thing the look reads is read.
  for (let at = 1; at <= 40; at++) {
    let how: "now" | "failed" = "now";
    let reads = 0;
    let reopened = 0;
    let armed = false;
    const w = world(parts(1), {
      quit: true,
      deps: {
        opening: () => how,
        reopen: () => void reopened++,
        waits: { batch: 5, start: 60_000 },
        state: async (sid: string) => (await read(), project(sid, w.logs.get(sid) ?? [])),
        events: async (sid: string) => (await read(), w.logs.get(sid) ?? []),
      } as Partial<GroupDeps>,
    });
    async function read() {
      if (!armed || ++reads !== at) return;
      // As app.ts startThread has it: in the log first, then over.
      w.add("P", friday, { type: "group.watch", sid: "t1", title: "Part 1", kind: "cut", detail: "couldn't start: no room on the disk" });
      how = "failed";
      landed++;
    }
    await w.watch.pass("P");
    armed = true;
    await w.watch.pass("P");
    assert.equal(reopened, 0, `failing as read ${at} is made: not started again before its wait is over`);
    assert.equal(w.group().tasks[0]!.unstarted?.n ?? 0, reads >= at ? 1 : 0);
    w.watch.stopAll();
  }
  assert.ok(landed > 3, `it did fail during the look (${landed})`);
});
