// Where a new thread starts and which folder it works in (Arun, 2026-12-22: "design this better and more cleaner and simpler and with
// proper logic please", then "also be able to continue in your already previous branches"). Small real repositories with an origin of
// their own, the page's own params (client/start-choice.ts) and the real start: callHost and a Runner, let in by a server that only
// says "attached". No coding tool runs. Each case is a fault that was there on 2026-12-22, by its row in the study (rules.md).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { WebSocketServer } from "ws";

// A home of its own before anything of Friday's is loaded: never the person's.
// Spelled in full, as git says it: the temp folder on Windows is often its short name (RUNNER~1).
const ROOT = realpathSync.native(mkdtempSync(path.join(tmpdir(), "friday-start-")));
const HOME = path.join(ROOT, "home");
mkdirSync(HOME, { recursive: true });
writeFileSync(path.join(ROOT, "gitconfig"), "[user]\n\tname = Test\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n");
Object.assign(process.env, {
  HOME,
  USERPROFILE: HOME,
  FRIDAY_HOME: path.join(ROOT, "state"),
  FRIDAY_STATE_DIR: path.join(ROOT, "state"),
  FRIDAY_WORKTREES: path.join(ROOT, "worktrees"),
  FRIDAY_WORKSPACES: path.join(ROOT, "state", "workspaces.json"),
  FRIDAY_STACKS: path.join(ROOT, "state", "stacks.json"),
  FRIDAY_EXTRA_DIRS: path.join(ROOT, "state", "extra-dirs.json"),
  FRIDAY_DIR_COPIES: path.join(ROOT, "state", "dir-copies.json"),
  GIT_CONFIG_GLOBAL: path.join(ROOT, "gitconfig"),
  GIT_CONFIG_NOSYSTEM: "1",
  FRIDAY_FETCH_WAIT_MS: "3000",
});
const { callHost } = await import("../src/runner/local-api.js");
const { addWorktree, commitAll, dropSpares, dropWorktree, prBase } = await import("../src/runner/git.js");
const { pillWords, startFrom, startParams, staysBehind, threadsByBranch } = await import("../src/client/start-choice.js");
const { menuRows, foundBranches } = await import("../src/client/start-menu.js");
const { branchName } = await import("../src/client/branch-names.js");
type Pick = import("../src/client/start-choice.js").Pick;
type FolderInfo = import("../src/runner/workspace.js").FolderInfo;

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 }).trim();
const put = (dir: string, f: string, t: string) => (mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), writeFileSync(path.join(dir, f), t));
const commit = (dir: string, msg: string, f = `${msg.replace(/\W+/g, "-")}.txt`) => (put(dir, f, `${msg}\n`), g(dir, "add", "-A"), g(dir, "commit", "-qm", msg), g(dir, "rev-parse", "HEAD"));
const on = (dir: string) => g(dir, "branch", "--show-current");
const subjects = (dir: string, range: string) => g(dir, "log", "--format=%s", range).split("\n").filter(Boolean);

const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
await new Promise((r) => wss.on("listening", r));
wss.on("connection", (ws) => ws.send(JSON.stringify({ kind: "attached", lane: "main", laneName: "main" })));
const runners = new Map();
const ctx = { serverUrl: `http://127.0.0.1:${(wss.address() as { port: number }).port}`, user: { id: "u", name: "Test" }, runners, log: () => {} } as unknown as Parameters<typeof callHost>[2];
const host = (m: string, p: Record<string, unknown> = {}) => callHost(m, p, ctx) as Promise<Record<string, unknown>>;
const leave = async () => {
  for (const r of runners.values()) r.stop();
  runners.clear();
  await new Promise((r) => setTimeout(r, 50));
  await dropSpares();
};
after(async () => {
  await leave();
  wss.close();
  try {
    rmSync(ROOT, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch (e) {
    // Windows, a git still leaving the folder: a temp folder left behind is no failure of what is tested here.
    if (process.platform !== "win32") throw e;
  }
});

let n = 0;
/** A bare origin with two commits on `def`, a teammate's clone and the person's. */
function pair(def = "main"): { dir: string; origin: string; shop: string; mate: string } {
  const dir = path.join(ROOT, "cases", String(++n));
  mkdirSync(dir, { recursive: true });
  const [origin, mate, shop] = ["origin.git", "teammate", "shop"].map((x) => path.join(dir, x)) as [string, string, string];
  g(dir, "init", "-q", "--bare", "-b", def, origin);
  g(dir, "init", "-q", "-b", def, mate);
  g(mate, "remote", "add", "origin", origin);
  commit(mate, "first");
  commit(mate, "second");
  g(mate, "push", "-q", "-u", "origin", def);
  g(dir, "clone", "-q", origin, shop);
  return { dir, origin, shop, mate };
}
const teammatePushes = (p: { mate: string }, msg: string, branch = "main") => {
  if (on(p.mate) !== branch) g(p.mate, "switch", "-q", ...(existsSync(path.join(p.mate, ".git", "refs", "heads", ...branch.split("/"))) ? [branch] : ["-c", branch]));
  const sha = commit(p.mate, msg);
  g(p.mate, "push", "-q", "origin", branch);
  return sha;
};
/** A branch a thread made in the folder, with a commit of its own; the folder is left on it. */
const threadBranch = (shop: string, name = "friday/pay-with-a-link-1a2b", msg = "the other thread's work") => (g(shop, "switch", "-q", "-c", name), commit(shop, msg));

type Recent = Parameters<typeof threadsByBranch>[0][number];
const thread = (shop: string, branch: string, more: { sid?: string; title?: string; worktree?: boolean } = {}): Recent => ({ sid: more.sid ?? "other", invite: "i", title: more.title ?? "Pay with a link", openedAt: Date.now(), repos: [{ path: shop, branch, ...(more.worktree ? { worktree: true } : {}) }] });

interface Sent {
  error?: string;
  cwd: string;
  branch: string;
  said?: string;
  dirs: string[];
  ms: number;
}
let sid = 0;
const NAME = "friday/fix-the-login-page";
/** Send pressed on the new thread box: what the page asks for, by its own rule, then the real start. */
async function send(cwd: string, pick: Pick = {}, o: { recents?: Recent[]; working?: string[]; dirs?: string[]; params?: Record<string, unknown>; own?: boolean; name?: string } = {}): Promise<Sent> {
  const { folder } = (await host("describe", { path: cwd, branches: "1" })) as { folder: FolderInfo };
  const threads = threadsByBranch(o.recents ?? [], folder, (s) => !!o.working?.includes(s));
  const name = pick.name || o.name || `${NAME}-${(0xa000 + ++sid).toString(16)}`;
  const params = o.params ?? { ...startParams(pick, name, folder.path, folder.start ?? null, folder.branches ?? null, threads, () => (o.recents ?? []).some((r) => o.working?.includes(r.sid) && !r.repos![0]!.worktree)), ...(o.own ? { worktree: "lane", copyName: "claude", title: "Fix the login page" } : {}) };
  const s = `s${++sid}`;
  const t0 = Date.now();
  try {
    const r = (await host("start", { sid: s, invite: "i", cwd, mode: "full", ...(o.dirs ? { dirs: o.dirs } : {}), ...params })) as { cwd?: string; said?: string };
    const at = r.cwd ?? cwd;
    return { cwd: path.resolve(at), branch: on(at), ...(r.said ? { said: r.said } : {}), dirs: runners.get(`${s}|main`)?.opts.dirs ?? [], ms: Date.now() - t0 };
  } catch (e) {
    return { error: (e as Error).message, cwd, branch: on(cwd), dirs: [], ms: Date.now() - t0 };
  }
}
const look = async (cwd: string) => ((await host("describe", { path: cwd, branches: "1" })) as { folder: FolderInfo }).folder;
const say = (w: { name?: string; words: string; from?: string }) => `${w.name ?? ""}${w.words}${w.from ?? ""}`;

test("1, 2: a new thread starts from main, in the folder, never from the last thread's branch", async (t) => {
  t.after(leave);
  const { shop } = pair();
  threadBranch(shop);
  const r = await send(shop);
  assert.equal(r.cwd, shop, "nobody is in the folder, so it moves");
  assert.match(r.branch, /^friday\/fix-the-login-page/);
  assert.deepEqual(subjects(shop, "origin/main..HEAD"), [], "none of the other thread's commits come along");
  assert.equal(g(shop, "log", "-1", "--format=%s", "friday/pay-with-a-link-1a2b"), "the other thread's work", "whose branch is as it was");
});

test("3, 4, 6: the folder stays put under an open thread, idle or at work, and under uncommitted changes", async (t) => {
  t.after(leave);
  for (const how of ["idle", "working", "changes on main", "changes on a thread's branch", "changes on your own"] as const) {
    const { shop } = pair();
    const branch = how === "changes on main" ? "main" : how === "changes on your own" ? "checkout-v2" : "friday/pay-with-a-link-1a2b";
    if (branch !== "main") threadBranch(shop, branch, "mine");
    const changed = how.startsWith("changes");
    if (changed) put(shop, "first.txt", "half finished\n");
    const recents = branch.startsWith("friday/") && !changed ? [thread(shop, branch)] : [];
    const r = await send(shop, {}, { recents, working: how === "working" ? ["other"] : [] });
    assert.equal(r.error, undefined, how);
    assert.notEqual(r.cwd, shop, `${how}: a copy of its own`);
    assert.equal(on(shop), branch, `${how}: the folder is where it was`);
    if (changed) assert.equal(readFileSync(path.join(shop, "first.txt"), "utf8"), "half finished\n", `${how}: the changes are where they were`);
    assert.equal(g(r.cwd, "status", "--porcelain"), "", `${how}: and none are in the copy`);
    assert.deepEqual(subjects(r.cwd, "origin/main..HEAD"), how === "changes on your own" ? ["mine"] : [], how);
  }
});

test("5: standing on your own branch, a new one starts from it in a copy, the pill says so, and its pull request goes onto it", async (t) => {
  t.after(leave);
  const { shop } = pair();
  threadBranch(shop, "checkout-v2", "my feature");
  g(shop, "push", "-q", "-u", "origin", "checkout-v2");
  const f = await look(shop);
  assert.equal(say(pillWords({}, f.start!, new Map())), "New branch from checkout-v2");
  const r = await send(shop);
  assert.notEqual(r.cwd, shop);
  assert.equal(on(shop), "checkout-v2");
  assert.deepEqual(subjects(r.cwd, "origin/main..HEAD"), ["my feature"]);
  assert.equal(await prBase(r.cwd, r.branch), "checkout-v2");
  // Renamed, it still knows; merged, its pull requests go onto main.
  g(r.cwd, "branch", "-m", "fix/login");
  assert.equal(await prBase(r.cwd, "fix/login"), "checkout-v2");
  g(shop, "push", "-q", "origin", "checkout-v2:main");
  g(shop, "fetch", "-q");
  assert.equal(await prBase(r.cwd, "fix/login"), "main");
});

test("6e: a new file never committed stays where it is, and one in the way keeps the folder still", async (t) => {
  t.after(leave);
  const { shop, mate } = pair();
  put(shop, "notes.txt", "mine\n");
  const r = await send(shop);
  assert.equal(r.cwd, shop);
  assert.equal(readFileSync(path.join(shop, "notes.txt"), "utf8"), "mine\n");
  // Nor does it go into the thread's commit, until the thread has changed it.
  put(shop, "login.txt", "fixed\n");
  await commitAll(shop, "Fix login");
  assert.deepEqual(g(shop, "show", "--name-only", "--format=", "HEAD").split("\n"), ["login.txt"]);
  await leave();
  g(shop, "switch", "-q", "main");
  put(mate, "notes.txt", "theirs\n");
  teammatePushes({ mate }, "adds notes");
  g(shop, "fetch", "-q");
  const again = await send(shop);
  assert.notEqual(again.cwd, shop, "main now has a file of that name");
  assert.equal(readFileSync(path.join(shop, "notes.txt"), "utf8"), "mine\n");
  assert.equal(readFileSync(path.join(again.cwd, "notes.txt"), "utf8"), "theirs\n");
});

test("7: main is origin's as it is now; your unpushed commits on it count, and the menu says how many", async (t) => {
  t.after(leave);
  const behind = pair();
  teammatePushes(behind, "third");
  assert.equal(g((await send(behind.shop)).cwd, "log", "-1", "--format=%s"), "third");
  const ahead = pair();
  commit(ahead.shop, "mine, not pushed");
  assert.deepEqual(subjects((await send(ahead.shop)).cwd, "origin/main..HEAD"), ["mine, not pushed"]);
  const both = pair();
  commit(both.shop, "mine, not pushed");
  teammatePushes(both, "theirs");
  await host("freshen", { path: both.shop });
  const f = await look(both.shop);
  const { from } = menuRows({ pick: {}, facts: f.start!, branches: f.branches!, threads: new Map() });
  assert.deepEqual([from[0]!.branch, from[0]!.fact], ["main", "with your 1 unpushed commit, origin has 1 newer"]);
  // A commit of yours that origin already has, squashed, is no commit of yours to keep.
  const squashed = pair();
  commit(squashed.shop, "small fix", "fix.txt");
  put(squashed.mate, "fix.txt", "small fix\n");
  teammatePushes(squashed, "small fix (#4)", "main");
  assert.equal(g((await send(squashed.shop)).cwd, "rev-parse", "HEAD"), g(squashed.mate, "rev-parse", "HEAD"));
});

test("8, 10: main is the default whatever it is called: no origin, trunk added by hand, renamed on origin", async (t) => {
  t.after(leave);
  const alone = path.join(ROOT, "cases", "alone");
  mkdirSync(alone, { recursive: true });
  g(alone, "init", "-q", "-b", "develop");
  commit(alone, "first");
  g(alone, "switch", "-q", "-c", "friday/earlier-1a2b");
  commit(alone, "earlier");
  assert.equal((await look(alone)).start!.main, "develop");
  assert.deepEqual(subjects((await send(alone)).cwd, "develop..HEAD"), []);

  const trunk = pair("trunk");
  g(trunk.shop, "remote", "set-head", "origin", "--delete");
  assert.equal((await look(trunk.shop)).start!.main, "trunk");
  const odd = pair("production");
  g(odd.shop, "remote", "set-head", "origin", "--delete");
  g(odd.shop, "switch", "-q", "-c", "friday/earlier-1a2b");
  commit(odd.shop, "earlier");
  assert.deepEqual(subjects((await send(odd.shop)).cwd, "origin/production..HEAD"), [], "a name nobody could guess, asked of origin");

  const moved = pair("master");
  g(moved.mate, "branch", "-m", "main");
  g(moved.mate, "push", "-q", "origin", "main");
  g(moved.origin, "symbolic-ref", "HEAD", "refs/heads/main");
  g(moved.mate, "push", "-q", "origin", "--delete", "master");
  teammatePushes(moved, "on the renamed branch");
  assert.equal(g((await send(moved.shop)).cwd, "log", "-1", "--format=%s"), "on the renamed branch");
});

test("9: an origin that never answers holds a start three seconds at most, and the thread is told from when main is", async (t) => {
  const { shop } = pair();
  threadBranch(shop);
  const deaf = createServer(() => {});
  await new Promise<void>((r) => deaf.listen(0, "127.0.0.1", r));
  t.after(async () => (await leave(), deaf.close()));
  g(shop, "remote", "set-url", "origin", `git://127.0.0.1:${(deaf.address() as { port: number }).port}/x.git`);
  const r = await send(shop);
  assert.equal(r.error, undefined);
  assert.ok(r.ms < 8_000, `${r.ms} ms`);
  assert.deepEqual(subjects(r.cwd, "origin/main..HEAD"), []);
  assert.match(r.said ?? "", /^Couldn't reach origin, so this starts from main as of today\.$/);
});

test("11: with no commits yet the first one lands on main, and a sandbox says what it needs", async (t) => {
  t.after(leave);
  const dir = path.join(ROOT, "cases", "empty");
  mkdirSync(dir, { recursive: true });
  g(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "a\n");
  const f = await look(dir);
  assert.equal(say(pillWords({}, f.start!, new Map())), "main");
  const r = await send(dir);
  assert.deepEqual([r.error, r.cwd, g(dir, "symbolic-ref", "--short", "HEAD")], [undefined, dir, "main"]);
  assert.match((await send(dir, {}, { own: true })).error ?? "", /^A sandbox needs one commit first\.$/);
});

test("12: on no branch, it starts from main in a copy, and the commit stood on is kept", async (t) => {
  t.after(leave);
  const { shop } = pair();
  g(shop, "switch", "-q", "--detach", "HEAD~1");
  const at = g(shop, "rev-parse", "HEAD");
  const r = await send(shop);
  assert.notEqual(r.cwd, shop);
  assert.equal(g(r.cwd, "log", "-1", "--format=%s"), "second");
  assert.deepEqual([on(shop), g(shop, "rev-parse", "HEAD")], ["", at]);
  // Or from that commit, picked: the menu says which it is.
  const f = await look(shop);
  assert.deepEqual(menuRows({ pick: {}, facts: f.start!, branches: f.branches!, threads: new Map() }).from.map((x) => [x.label, x.fact ?? ""]), [["main", ""], [at.slice(0, 7), "this folder, on no branch"]]);
  assert.equal(g((await send(shop, { from: at.slice(0, 7) })).cwd, "rev-parse", "HEAD"), at);
});

test("13: a branch open in another worktree is worked on there, and its row says where", async (t) => {
  t.after(leave);
  const { shop, dir } = pair();
  const fix = path.join(dir, "shop-hotfix");
  g(shop, "worktree", "add", "-q", "-b", "hotfix", fix);
  put(fix, "first.txt", "in the middle of it\n");
  const f = await look(shop);
  const { on: rows } = menuRows({ pick: {}, facts: f.start!, branches: f.branches!, threads: new Map() });
  assert.equal(rows.find((r) => r.branch === "hotfix")?.fact, "open in shop-hotfix");
  const r = await send(shop, { on: "hotfix" });
  assert.deepEqual([r.error, r.cwd, r.branch], [undefined, fix, "hotfix"]);
  assert.equal(readFileSync(path.join(fix, "first.txt"), "utf8"), "in the middle of it\n");
});

test("14: a branch only origin has is carried on with as origin has it now, whichever remotes have one too", async (t) => {
  t.after(leave);
  const p = pair();
  teammatePushes(p, "coupons one", "coupons");
  g(p.shop, "fetch", "-q");
  teammatePushes(p, "coupons two", "coupons");
  g(p.shop, "remote", "add", "second", p.origin);
  g(p.shop, "fetch", "-q", "second");
  const r = await send(p.shop, { on: "coupons" });
  assert.deepEqual([r.error, r.branch, g(r.cwd, "log", "-1", "--format=%s")], [undefined, "coupons", "coupons two"]);
  assert.equal(g(r.cwd, "rev-parse", "--abbrev-ref", "coupons@{upstream}"), "origin/coupons");
  await leave();
  // And a new one from it follows nothing until it is pushed.
  g(p.shop, "switch", "-q", "main");
  g(p.shop, "branch", "-D", "coupons");
  const from = await send(p.shop, { from: "coupons" });
  assert.equal(g(from.cwd, "log", "-1", "--format=%s"), "coupons two");
  assert.throws(() => g(from.cwd, "rev-parse", "--abbrev-ref", "@{upstream}"));
});

test("15: a name that is taken is never called new", async (t) => {
  t.after(leave);
  const p = pair();
  g(p.shop, "branch", "fix/login");
  teammatePushes(p, "theirs", "fix/cart");
  const f = await look(p.shop);
  const state = { pick: {}, facts: f.start!, branches: f.branches!, threads: new Map() };
  assert.equal(foundBranches(state, "fix/login", branchName).create, undefined, "typing it shows that branch");
  assert.equal(foundBranches(state, "fix/login/more", branchName).cannot, "fix/login/more can't be made while a branch is called fix/login.");
  assert.deepEqual(foundBranches(state, "fix/new one", branchName).create, { name: "fix/new-one", from: "main" });
  // Taken between typing and Send, here and on origin alike.
  const r = await send(p.shop, { name: "fix/login" });
  assert.deepEqual([r.branch, r.said], ["fix/login-2", "fix/login was taken, so this is fix/login-2."]);
  await leave();
  g(p.shop, "fetch", "-q");
  assert.equal((await send(p.shop, { name: "fix/cart" })).branch, "fix/cart-2");
  // The names Friday gives have to step aside for a branch called friday.
  await leave();
  g(p.shop, "switch", "-q", "main");
  for (const b of g(p.shop, "for-each-ref", "--format=%(refname:short)", "refs/heads/friday").split("\n").filter(Boolean)) g(p.shop, "branch", "-D", b);
  g(p.shop, "branch", "friday");
  assert.match((await send(p.shop)).branch, /^friday-fix-the-login-page/);
});

const pr = (number: number, branch: string, more = {}) => ({ params: { followBranch: branch, begin: { kind: "pr", number, branch, ...more } } });
test("16: a pull request's branch is fetched and worked on, wherever the folder stands; when it can't be, nothing starts", async (t) => {
  t.after(leave);
  const p = pair();
  teammatePushes(p, "coupons", "fix/#12-coupons");
  // Under a thread at work in the folder: the folder stays.
  threadBranch(p.shop);
  const busy = await send(p.shop, {}, { ...pr(7, "fix/#12-coupons"), params: { ...pr(7, "fix/#12-coupons").params, begin: { kind: "pr", number: 7, branch: "fix/#12-coupons", working: true } } });
  assert.deepEqual([busy.error, busy.branch, on(p.shop)], [undefined, "fix/#12-coupons", "friday/pay-with-a-link-1a2b"]);
  await leave();
  // Open elsewhere: there.
  assert.equal((await send(p.shop, {}, pr(7, "fix/#12-coupons"))).cwd, busy.cwd);
  await leave();
  const gone = await send(p.shop, {}, pr(8, "never-pushed"));
  assert.equal(gone.error, "Couldn't get pull request 8. Try again.");
  assert.equal(on(p.shop), "friday/pay-with-a-link-1a2b");
  // Merged, its branch deleted: origin still has the pull request itself.
  g(p.mate, "push", "-q", "origin", "fix/#12-coupons:refs/pull/6/head");
  assert.equal((await send(p.shop, {}, pr(6, "deleted-since"))).branch, "pr-6");
  await leave();
  // From a fork, whose branch is called main as theirs often are.
  g(p.mate, "switch", "-q", "-c", "their-main", "main");
  const sha = commit(p.mate, "from the fork");
  g(p.mate, "push", "-q", "origin", "HEAD:refs/pull/9/head");
  const fork = await send(p.shop, {}, pr(9, "main", { fork: true }));
  assert.deepEqual([fork.error, fork.branch, g(fork.cwd, "rev-parse", "HEAD")], [undefined, "pr-9", sha]);
});

test("17: a linked thread starts from its parent's work, wherever the parent works", async (t) => {
  t.after(leave);
  const { shop } = pair();
  const parent = await addWorktree(shop, "claude", false, { branch: "friday/parent-1a2b", base: "main" });
  commit(parent.path, "the parent's commit");
  put(parent.path, "first.txt", "the parent's change\n");
  const s = `s${++sid}`;
  const r = (await host("start", { sid: s, invite: "i", cwd: shop, mode: "full", worktree: "lane", carry: true, copyName: "claude", title: "Linked", from: parent.path })) as { cwd: string; branch: string };
  assert.equal(g(r.cwd, "log", "-1", "--format=%s"), "the parent's commit");
  assert.equal(readFileSync(path.join(r.cwd, "first.txt"), "utf8"), "the parent's change\n");
  assert.equal(runners.get(`${s}|main`).opts.copyOf, shop, "still a copy of the repository, not of the parent's copy");
});

test("18: each further repo starts from its own main, and one with changes gets a copy", async (t) => {
  t.after(leave);
  const web = pair();
  const api = pair();
  threadBranch(api.shop, "friday/other-1a2b", "another thread's, in api");
  const r = await send(web.shop, {}, { dirs: [api.shop] });
  assert.equal(r.cwd, web.shop);
  assert.equal(on(api.shop), r.branch, "the same branch name in both");
  assert.deepEqual(subjects(api.shop, "origin/main..HEAD"), []);
  await leave();
  const web2 = pair();
  const api2 = pair();
  put(api2.shop, "first.txt", "mine\n");
  const c = await send(web2.shop, {}, { dirs: [api2.shop] });
  assert.equal(on(api2.shop), "main");
  assert.equal(readFileSync(path.join(api2.shop, "first.txt"), "utf8"), "mine\n");
  assert.equal(c.dirs.length, 1);
  assert.notEqual(path.resolve(c.dirs[0]!), api2.shop, "the agent doesn't work among your changes");
  assert.equal(on(c.dirs[0]!), c.branch);
});

test("19: on another of your computers it starts from the start picked, not from the branch this folder is on", async () => {
  const p = pair();
  threadBranch(p.shop);
  put(p.shop, "first.txt", "mine\n");
  const away = (begin: Record<string, unknown>) => host("start.away", { cwd: p.shop, begin }) as Promise<{ at?: string; aside?: unknown }>;
  assert.deepEqual(await away({ kind: "new", name: "friday/x-1a2b" }), { aside: { branch: "friday/x-1a2b", base: "origin/main", fetch: true } });
  // A start origin doesn't have is sent along, on its own: none of the folder's changes with it.
  const mine = await away({ kind: "new", name: "friday/x-1a2b", from: "friday/pay-with-a-link-1a2b" });
  assert.equal(mine.at, g(p.shop, "rev-parse", "HEAD"));
  const { packWork } = await import("../src/runner/move.js");
  const packed = await packWork(p.shop, mine.at);
  assert.equal(packed.head, mine.at);
  assert.equal(g(p.shop, "rev-parse", `${mine.at}^{tree}`), g(p.shop, "rev-parse", `${packed.snapshot}^{tree}`));
  await assert.rejects(away({ kind: "on", branch: "friday/pay-with-a-link-1a2b" }), /has commits that aren't on origin\. Push it first/);
  g(p.shop, "push", "-q", "origin", "friday/pay-with-a-link-1a2b");
  assert.deepEqual(await away({ kind: "on", branch: "friday/pay-with-a-link-1a2b" }), { aside: { branch: "friday/pay-with-a-link-1a2b", fetch: true } });
});

test("20: a sandbox's copy starts from main too, changes or not, with no question", async (t) => {
  t.after(leave);
  const { shop } = pair();
  threadBranch(shop);
  put(shop, "first.txt", "mine\n");
  const r = await send(shop, {}, { own: true });
  assert.equal(r.error, undefined);
  assert.notEqual(r.cwd, shop);
  assert.deepEqual(subjects(r.cwd, "origin/main..HEAD"), []);
  assert.equal(readFileSync(path.join(shop, "first.txt"), "utf8"), "mine\n");
});

test("21: a folder inside a repo is that repo, worked in at that folder; a plain folder has no branch", async (t) => {
  t.after(leave);
  const { shop, dir } = pair();
  put(shop, "web/index.html", "hi\n");
  g(shop, "add", "-A");
  g(shop, "commit", "-qm", "web");
  const f = await look(path.join(shop, "web"));
  assert.deepEqual([f.isRepo, f.branch, f.name], [true, "main", "web"]);
  put(shop, "first.txt", "mine\n");
  const r = await send(path.join(shop, "web"));
  assert.equal(path.basename(r.cwd), "web");
  assert.notEqual(r.cwd, path.join(shop, "web"));
  assert.equal(on(shop), "main");
  const plain = path.join(dir, "invoices");
  mkdirSync(plain);
  assert.deepEqual([(await look(plain)).isRepo, (await look(plain)).start], [false, undefined]);
});

test("continue on an earlier thread's branch: that very branch, with its commits, in the folder or a copy", async (t) => {
  t.after(leave);
  const { shop } = pair();
  threadBranch(shop, "friday/earlier-1a2b", "earlier work");
  g(shop, "push", "-q", "-u", "origin", "friday/earlier-1a2b");
  g(shop, "switch", "-q", "main");
  const a = await send(shop, { on: "friday/earlier-1a2b" });
  assert.deepEqual([a.cwd, a.branch, g(shop, "log", "-1", "--format=%s")], [shop, "friday/earlier-1a2b", "earlier work"]);
  await leave();
  // With changes in the folder: a copy on that branch, and they stay.
  g(shop, "switch", "-q", "main");
  put(shop, "first.txt", "mine\n");
  const f = await look(shop);
  assert.equal(staysBehind({ on: "friday/earlier-1a2b" }, f.start!, "shop"), "Your changes in shop stay there. This starts without them.");
  assert.equal(staysBehind({ on: "main" }, f.start!, "shop"), "", "carrying on where they are takes them along");
  const b = await send(shop, { on: "friday/earlier-1a2b" });
  assert.notEqual(b.cwd, shop);
  assert.deepEqual([b.branch, g(b.cwd, "log", "-1", "--format=%s"), on(shop), readFileSync(path.join(shop, "first.txt"), "utf8")], ["friday/earlier-1a2b", "earlier work", "main", "mine\n"]);
  commit(b.cwd, "more");
  g(b.cwd, "push", "-q");
  assert.equal(g(shop, "rev-parse", "origin/friday/earlier-1a2b"), g(b.cwd, "rev-parse", "HEAD"), "its commits go to that branch, and so to its pull request");
  await leave();
  // Again, now that the copy has it: there, not in a second one.
  assert.equal((await send(shop, { on: "friday/earlier-1a2b" })).cwd, b.cwd);
  await leave();
  // On the branch the folder is on, changes and all.
  const c = await send(shop, { on: "main" });
  assert.deepEqual([c.cwd, c.branch, readFileSync(path.join(shop, "first.txt"), "utf8")], [shop, "main", "mine\n"]);
});

test("a thread's copy removed comes back when it is written to, on its branch, whatever the branch is called", async (t) => {
  t.after(leave);
  const { shop } = pair();
  threadBranch(shop, "friday/earlier-9f8e");
  g(shop, "switch", "-q", "main");
  put(shop, "draft.txt", "mine\n");
  put(shop, "first.txt", "changed\n");
  // Each in a copy, for the changes in the folder: Friday's own name, one named by hand, renamed since, and one continued on.
  for (const [pick, now] of [[{}, ""], [{ name: "fix/#12-login" }, ""], [{ name: "fix/typo" }, "fix/a-better-name"], [{ on: "friday/earlier-9f8e" }, ""]] as [Pick, string][]) {
    const s = await send(shop, pick);
    assert.ok(!s.error, s.error);
    assert.notEqual(s.cwd, shop);
    await leave();
    if (now) g(s.cwd, "branch", "-m", now);
    assert.equal(await dropWorktree(s.cwd), true);
    assert.ok(!existsSync(s.cwd));
    // As the page asks when its thread is written to again.
    await host("describe", { path: s.cwd, parked: "1", copyOf: shop });
    assert.equal(on(s.cwd), now || s.branch);
  }
});

test("continuing catches up with origin when merely behind, and leaves commits of yours alone", async (t) => {
  t.after(leave);
  const p = pair();
  teammatePushes(p, "one", "feature");
  g(p.shop, "fetch", "-q");
  g(p.shop, "switch", "-q", "feature");
  teammatePushes(p, "two", "feature");
  assert.equal(g((await send(p.shop, { on: "feature" })).cwd, "log", "-1", "--format=%s"), "two", "where it is checked out");
  await leave();
  g(p.shop, "switch", "-q", "main");
  teammatePushes(p, "three", "feature");
  await new Promise((r) => setTimeout(r, 10));
  g(p.shop, "fetch", "-q");
  assert.equal(g((await send(p.shop, { on: "feature" })).cwd, "log", "-1", "--format=%s"), "three", "and where it isn't");
  await leave();
  commit(p.shop, "mine");
  teammatePushes(p, "four", "feature");
  g(p.shop, "fetch", "-q");
  assert.equal(g((await send(p.shop, { on: "feature" })).cwd, "log", "-1", "--format=%s"), "mine");
});

test("the menu: where a new branch starts, and your branches used lately by their threads' names, merged ones only when typed", async () => {
  const { shop } = pair();
  for (const [b, day] of [["friday/old-banner-1a2b", 1], ["friday/pay-with-a-link-3c4d", 2], ["friday/device-research-5e6f", 3], ["fix/flaky", 4]] as const) {
    g(shop, "switch", "-q", "-c", b, "main");
    put(shop, `${b}.txt`, `${b}\n`);
    g(shop, "add", "-A");
    execFileSync("git", ["commit", "-q", "-m", b], { cwd: shop, env: { ...process.env, GIT_COMMITTER_DATE: `2026-12-0${day}T10:00:00Z` } });
  }
  g(shop, "switch", "-q", "main");
  g(shop, "merge", "-q", "--no-ff", "-m", "merge", "friday/old-banner-1a2b");
  for (let i = 0; i < 60; i++) g(shop, "branch", `friday/filler-${i}`, "main");
  const f = await look(shop);
  assert.ok(f.branches!.length > 60, "no cap");
  const recents = [thread(shop, "friday/pay-with-a-link-3c4d", { sid: "busy", worktree: true }), { ...thread(shop, "friday/device-research-5e6f", { sid: "idle", title: "Device research" }), openedAt: Date.now() - 1 }];
  const s = { pick: {} as Pick, facts: f.start!, branches: f.branches!, threads: threadsByBranch(recents, f, (x) => x === "busy") };
  const { from, on: rows } = menuRows(s);
  assert.deepEqual(from.map((r) => [r.label, r.on]), [["main", true]]);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.does, r.label, r.beside ?? "", r.fact ?? ""]), [
    ["on", "main", "", "this folder"],
    ["open", "Pay with a link", "", ""],
    ["on", "Device research", "", ""],
  ]);
  const renamed = threadsByBranch([{ ...recents[1]!, title: "Which device next" }], f, () => false);
  assert.equal(menuRows({ ...s, threads: renamed }).on.find((r) => r.label === "Which device next")?.beside, "friday/device-research-5e6f", "the branch beside a name that isn't its own");
  assert.ok(rows[1]!.working, "a thread at work on it is opened, not joined");
  assert.ok(!rows.some((r) => r.fact === "merged"));
  const found = foundBranches(s, "old-ban", branchName);
  assert.deepEqual([found.on.length, found.on[0]!.branch, found.on[0]!.fact, found.from[0]!.does], [1, "friday/old-banner-1a2b", "merged", "from"]);
  assert.equal(foundBranches(s, "device rese", branchName).on[0]!.branch, "friday/device-research-5e6f", "found by the thread's name");
  assert.equal(startFrom({ from: "fix/flaky" }, f.start!, s.threads), "fix/flaky");
});
