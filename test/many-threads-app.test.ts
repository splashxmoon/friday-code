// Many linked threads in the running app (Arun, 2026-12-22: "WHY ARE WE CAPPING"): what a split's start does to the sessions it opens,
// the hourly cap on what agents start, the project's threads past its newest sixty, and what a split was asked for with after a restart.
// No coding tool runs here (FRIDAY_LOCAL_RUNNER=0): every start is refused, "Your computer isn't connected.", as a tool that won't start.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import { localKV } from "../src/local/kv.js";
import { NO_MODELS } from "../src/local/no-models.js";
import { MAIN_LANE, type EventBody } from "../src/types.js";

process.env.FRIDAY_MINE = "1";
process.env.FRIDAY_TEAMMATES_DRY = "1";
process.env.FRIDAY_LOCAL_RUNNER = "0";
process.env.FRIDAY_GROUP_START_MS = "100";
process.env.FRIDAY_GROUP_BATCH_MS = "50";

const friday = { id: "friday", name: "Friday", kind: "system" } as const;
const me = { id: "local", name: "Me" };
const parts = (n: number, more: object = {}) => Array.from({ length: n }, (_, i) => ({ title: `Part ${i + 1}`, task: `Do part ${i + 1}`, ...more }));

/** The app on a home of its own, and a coding thread "Shop" in a repository there. */
async function shop(t: TestContext) {
  const home = await mkdtemp(path.join(tmpdir(), "friday-many-"));
  const launch = async () => {
    const kv = await localKV(home);
    return { kv, app: await createApp({ port: 0, redisUrl: "", prefix: "friday:", secret: "s", driverGraceMs: 15_000, llm: NO_MODELS, dataDir: path.join(home, "uploads"), local: { redis: kv.redis, sub: kv.sub, user: me }, teammatesHome: home }) };
  };
  let up = await launch();
  const { app, kv } = up;
  const close = async () => (await up.app.close(), await up.kv.close());
  t.after(async () => (await close(), await rm(home, { recursive: true, force: true })));
  /** Friday quit and opened again, on the same data. */
  const relaunch = async () => (await close(), (up = await launch()).app);
  const session = async (title: string) => ((await fetch(`${app.url}/api/sessions`, { method: "POST", headers: { "Content-Type": "application/json", "x-friday-local": "1" }, body: JSON.stringify({ title }) }).then((r) => r.json())) as { sessionId: string }).sessionId;
  const repo = path.join(home, "repo");
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  await writeFile(path.join(repo, "a.js"), "export const a = 1;\n");
  for (const args of [["add", "-A"], ["commit", "-qm", "base"]]) execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo });
  const attach = (sid: string, cwd = repo) => app.store.append(sid, friday, { type: "engine.attached", engine: { tool: "claude", cwd, hostId: "local" } } as never);
  const parent = await session("Shop");
  await attach(parent);
  const events = (sid = parent) => app.store.events(sid);
  const bodies = async <T extends EventBody["type"]>(type: T, sid = parent) => (await events(sid)).flatMap((e) => (e.body.type === type ? [e.body as Extract<EventBody, { type: T }>] : []));
  const propose = (id: string, threads: object[]) => app.store.append(parent, { id: "agent", name: "Claude Code", kind: "agent" }, { type: "split.proposed", id, fromLane: MAIN_LANE, fromName: "Claude Code", threads } as never);
  return { app, kv, kvNow: () => up.kv, relaunch, home, repo, parent, session, attach, events, bodies, propose };
}
const until = async (what: string, ok: () => Promise<boolean>, ms = 15_000) => {
  for (const end = Date.now() + ms; !(await ok()); await new Promise((r) => setTimeout(r, 50))) if (Date.now() > end) assert.fail(`never: ${what}`);
};

test("a split Friday starts itself is one of the hour's eight starts, however many threads it has; the ninth keeps its card", async (t) => {
  const s = await shop(t);
  const start = (id: string) => s.app.core.split!.act(s.parent, friday, { type: "split.act", action: "start", id });
  await s.propose("big", parts(4));
  assert.ok((await start("big")).ok);
  for (let i = 0; i < 7; i++) {
    await s.propose(`s${i}`, [{ title: `One ${i}`, task: "x", after: [], does: "x" }]);
    assert.ok((await start(`s${i}`)).ok, `split ${i + 2} of eight`);
  }
  await until("every thread opened", async () => (await s.bodies("thread.started")).length === 11);
  assert.ok(!(await s.bodies("group.watch")).some((w) => /sessions or runs in the last hour/.test(w.detail ?? "")), "none refused for the cap");
  await s.propose("ninth", [{ title: "Nine", task: "x", does: "x" }]);
  assert.match(JSON.stringify(await start("ninth")), /Agents have started 8 sessions or runs in the last hour/);
  assert.ok(!(await s.bodies("split.answered")).some((x) => x.id === "ninth"), "its card is still there to press");
  assert.ok((await s.app.core.split!.act(s.parent, { id: "local", name: "Me", kind: "human" }, { type: "split.act", action: "start", id: "ninth" })).ok, "the person's own Start isn't counted");
});

test("a thread whose coding tool won't start says so, is tried three times on the one session, then its task is given to the thread that split it", async (t) => {
  const s = await shop(t);
  await s.propose("two", parts(2));
  const at = Date.now();
  assert.ok((await s.app.core.split!.act(s.parent, { id: "local", name: "Me", kind: "human" }, { type: "split.act", action: "start", id: "two" })).ok);
  const opened = await s.bodies("thread.started");
  assert.equal(opened.length, 2);
  await until("both given over", async () => (await s.bodies("instruction")).filter((x) => /^The linked thread "Part \d" couldn't finish its task .*tried 3 times: Your computer isn't connected\)/.test(x.text)).length === 2);
  assert.ok(Date.now() - at < 12_000);
  assert.equal((await s.bodies("thread.started")).length, 2, "no second session for either");
  const said = (await s.bodies("chat", opened[0]!.sid)).map((x) => x.text);
  assert.deepEqual(said, Array(3).fill("Its coding tool couldn't start: Your computer isn't connected."));
  // The person's own press says why, there and then.
  const linked = await s.app.core.group!.act(s.parent, { id: "local", name: "Me", kind: "human" }, { type: "group.act", action: "link", tool: "codex", task: "Look at the cart" });
  assert.match(JSON.stringify(linked), /Your computer isn't connected/);
});

test("a linked thread older than the person's sixty newest sessions is still listed, brought together and closed", async (t) => {
  const s = await shop(t);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();
  const link = async (title: string, cwd?: string) => {
    const sid = await s.session(title);
    if (cwd) await s.attach(sid, cwd);
    await s.app.store.append(sid, friday, { type: "session.updated", options: { parent: s.parent } });
    await s.app.store.append(s.parent, friday, { type: "thread.started", sid, title, tool: "claude", invite: "x", fromName: "Claude Code" });
    return sid;
  };
  const copy = path.join(s.home, "copy");
  git(s.repo, "worktree", "add", "-q", "-b", "friday/first", copy);
  const first = await link("The first thread", copy);
  await writeFile(path.join(copy, "first.js"), "export const first = 1;\n");
  git(copy, "add", "-A");
  git(copy, "commit", "-qm", "first");
  const loose = await link("Let go of", s.repo);
  await s.app.store.append(s.parent, friday, { type: "thread.unlinked", sid: loose, title: "Let go of" });
  // Thirteen more that never got a folder, then a busy day's worth of the person's own sessions.
  const empty = await Promise.all(Array.from({ length: 13 }, (_, i) => link(`Empty ${i + 1}`)));
  for (let i = 0; i < 61; i++) await s.session(`Another ${i}`);
  const manage = (args: Record<string, unknown>) => s.app.mesh.call(s.parent, MAIN_LANE, "manage_threads", args);
  const list = (await manage({ action: "list" })).output;
  assert.match(list, /"The first thread" .*on friday\/first/);
  assert.doesNotMatch(list, /Let go of/, "one let go of is only one of the project's threads again, by its age");
  // Every thread asked for is looked at, past the twelfth: each that can't be taken in is named.
  const none = await s.app.core.handle(s.parent, me, { type: "split.act", action: "bring", sids: empty });
  assert.equal(none.ok, false);
  for (let i = 1; i <= 13; i++) assert.ok(JSON.stringify(none).includes(`Empty ${i}\\" (it never started)`), `Empty ${i}: ${JSON.stringify(none)}`);
  // Closed only once its work is in; its work can be brought in.
  const close = () => s.app.core.group!.act(s.parent, { id: "local", name: "Me", kind: "human" }, { type: "group.act", action: "close", sid: first });
  assert.match(JSON.stringify(await close()), /has work that isn't in your branch yet/);
  const brought = await s.app.core.split!.act(s.parent, friday, { type: "split.act", action: "bring", sids: [first], auto: true });
  assert.ok(brought.ok, JSON.stringify(brought));
  await until("brought together", async () => git(s.repo, "ls-files").includes("first.js"));
  assert.ok((await close()).ok);
});

/** The hosted service's links, which stand in for a computer that is slow to answer. */
const linked = { skip: existsSync("src/link") ? false : "needs the hosted service's links" };
/** A computer linked to `app`, every start asked of it kept, answered only when the test says. */
async function standIn(t: TestContext, app: { url: string }, redis: { hset(...a: string[]): unknown }) {
  // Only an account that is there may link a computer, and this edition's person has none.
  await redis.hset("friday:accounts", "local", JSON.stringify({ id: "local", name: "Me", provider: "test", providerId: "local", createdAt: 1, lastSeenAt: 1 }));
  const { token } = (await fetch(`${app.url}/api/link/new`, { method: "POST", headers: { "Content-Type": "application/json", "x-friday-local": "1" }, body: "{}" }).then((r) => r.json())) as { token: string };
  const sock = new WebSocket(`${app.url.replace(/^http/, "ws")}/link`, { headers: { "x-friday-link-token": token } });
  t.after(() => sock.terminate());
  await new Promise((r) => sock.once("open", r));
  const asked: { params: Record<string, unknown>; answer: () => void }[] = [];
  sock.on("message", (raw) => {
    const m = JSON.parse(String(raw)) as { kind?: string; id?: string; method?: string; params?: Record<string, unknown> };
    if (m.kind !== "call") return;
    const reply = (value: unknown) => sock.send(JSON.stringify({ kind: "result", id: m.id, ok: true, value }));
    if (m.method === "start") asked.push({ params: m.params ?? {}, answer: () => reply({ lane: MAIN_LANE }) });
    else reply({});
  });
  sock.send(JSON.stringify({ kind: "hello", machine: { name: "slow", platform: "linux" }, tools: [{ tool: "claude", name: "Claude Code", path: "/bin/claude", loggedIn: true }] }));
  await until("linked", async () => ((await fetch(`${app.url}/api/link/status`, { headers: { "x-friday-local": "1", "x-friday-link": token } }).then((r) => r.json())) as { connected?: boolean }).connected === true);
  return asked;
}
const finish = async (app: { store: { append(sid: string, by: typeof friday, body: never): unknown } }, sid: string) => {
  for (const body of [{ type: "run.started", causedBy: 0 }, { type: "agent.message", text: "Done: all of it is finished.", toolCalls: [] }, { type: "run.ended", outcome: "done" }]) await app.store.append(sid, friday, body as never);
};

test("Start answers at once, and the queue goes on, while the threads' copies are still being made", linked, async (t) => {
  const s = await shop(t);
  const asked = await standIn(t, s.app, s.kv.redis);
  await s.propose("slow", [...parts(3), { title: "After one", task: "x", after: ["Part 1"], does: "x" }]);
  const at = Date.now();
  assert.ok((await s.app.core.split!.act(s.parent, { id: "local", name: "Me", kind: "human" }, { type: "split.act", action: "start", id: "slow" })).ok);
  assert.ok(Date.now() - at < 3_000, `answered in ${Date.now() - at} ms`);
  const opened = await s.bodies("thread.started");
  assert.equal(opened.length, 3);
  await until("all three asked for", async () => asked.length === 3);
  // One is up and done while the others are still starting: what waited on it starts, and none is opened twice.
  await s.attach(opened[0]!.sid);
  await finish(s.app, opened[0]!.sid);
  await until("the one after it", async () => (await s.bodies("thread.started")).some((x) => x.title === "After one"));
  assert.equal((await s.bodies("thread.started")).length, 4);
  assert.deepEqual((await s.bodies("group.watch")).filter((x) => x.kind === "cut"), []);
  for (const a of asked) a.answer();
});

test("a thread still queued when Friday is quit starts with the tool, folder and kind the split was asked for with", linked, async (t) => {
  const s = await shop(t);
  const other = path.join(s.home, "other");
  execFileSync("git", ["init", "-q", "-b", "main", other]);
  const said = await s.app.mesh.call(s.parent, MAIN_LANE, "start_session", { tool: "codex", folder: other, kind: "work", threads: [{ title: "First", task: "x" }, { title: "Second", task: "y", after: ["First"] }] });
  assert.ok(!said.isError, said.output);
  const { id } = (await s.bodies("split.proposed"))[0]!;
  assert.ok((await s.app.core.split!.act(s.parent, { id: "local", name: "Me", kind: "human" }, { type: "split.act", action: "start", id })).ok);
  const first = (await s.bodies("thread.started"))[0]!;
  await s.attach(first.sid, other);
  const app = await s.relaunch();
  const asked = await standIn(t, app, s.kvNow().redis);
  await finish(app, first.sid);
  await until("the second started", async () => asked.length > 0);
  const second = (await app.store.events(s.parent)).flatMap((e) => (e.body.type === "thread.started" ? [e.body] : []))[1]!;
  assert.equal(second.title, "Second");
  assert.equal(second.tool, "codex");
  assert.equal(asked[0]!.params.cwd, other);
  assert.equal(asked[0]!.params.tool, "codex");
  assert.ok((await app.store.state(second.sid)).options.work);
});
