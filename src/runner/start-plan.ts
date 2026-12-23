import { access, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { authEnv } from "./github.js";
import { defaultBranch, git, gitEnv, inWorktreeLine, NO_PROMPT, restoreLane, toplevel, worktreeRoot } from "./git.js";

/**
 * Where a new thread starts and which folder it works in, worked out here beside git rather than on the page (Arun, 2026-12-22: "design
 * this better and more cleaner and simpler and with proper logic please", then "also be able to continue in your already previous
 * branches"). The page says what the person chose (`Begin`); this reads the repository and answers with one plan the start carries out.
 *
 * What it keeps true: a new branch starts from the latest main, or from the branch picked, and carries nobody else's commits; the
 * folder moves only when nothing in it could be disturbed, and otherwise the thread gets a copy of its own; uncommitted changes are
 * never moved, mixed in or lost; a branch called new is new; a branch continued on is that very branch, with its commits.
 */

/** What the person chose, as the page sends it (`begin` on the start). */
export type Begin =
  /** A new branch. `from`: the branch it starts from, main when none is said. `given`: the person typed the name, so a change to it is said. */
  | { kind: "new"; name: string; from?: string; given?: boolean }
  /** Carry on with a branch there is, here or on origin. */
  | { kind: "on"; branch: string }
  /** A pull request's own branch, fetched first. */
  | { kind: "pr"; number: number; branch: string; fork?: boolean };

/** What the page and this app know about other threads in the folder, which git doesn't. */
export interface Others {
  /** A thread is at work in the folder itself now. */
  working?: boolean;
  /** A thread that isn't finished stands on the folder's branch. */
  open?: boolean;
  /** The folders a thread is at work in now. */
  busy?: (dir: string) => boolean;
}

export interface StartPlan {
  /** The folder to work in: the one asked for, or the worktree that already has the branch. */
  cwd: string;
  /** In a copy of its own, made on `branch`. */
  copy: boolean;
  branch: string;
  /** For a new branch: what it starts from, by name, and the commit. */
  base?: string;
  at?: string;
  /** Origin's copy of the branch it carries on with, to catch up with once in the folder. */
  catchUp?: string;
  /** A branch this made here (origin's, or a pull request's), taken back if the start fails. */
  made?: string;
  /** Said to the person: a name that was taken, a main that couldn't be asked for. */
  said?: string;
}

/** The start's facts for the pill and the menu (`describe` with `branches`). */
export interface StartFacts {
  /** The repository's default branch, whatever it is called. */
  main: string;
  /** The branch the folder is on; "" on none. */
  current: string;
  /** On no branch: the commit it stands on. */
  loose?: string;
  /** No commits yet. */
  empty?: true;
  /** The folder stands on a branch the person made: not main, not a thread's, not merged. A new branch starts from it. */
  own?: true;
  /** Files changed and not committed. */
  changes: number;
  /** Commits on this computer's main that origin hasn't, and origin's that it hasn't: only when this computer's is the one used. */
  ahead?: number;
  behind?: number;
  /** When main was last fetched, in milliseconds. */
  asOf?: number;
}

export interface StartBranch {
  name: string;
  /** The other folder it is checked out in. */
  elsewhere?: string;
  /** Only on origin. */
  remote?: true;
  /** When it was last committed to or switched to here, in seconds. */
  at?: number;
  merged?: true;
  /** Made by a thread. */
  made?: true;
}

/** How long a start waits for origin before it goes on with what is here. */
const waitMs = () => Number(process.env.FRIDAY_FETCH_WAIT_MS) || 3_000;
/** How long the fetch itself may take before it is stopped. */
const FETCH_MS = 20_000;
/** Origin asked this recently is not asked again. */
const FRESH_MS = 60_000;
const HEADS = "refs/heads/";
const ORIGIN = "refs/remotes/origin/";
/** Friday's own branches, by their name; any other a thread made is marked in the repository's config (`friday-from`). */
const FRIDAYS = /^friday\//;

const lines = (s: string) => s.split(/\r?\n/).filter(Boolean);
const ask = (cwd: string, args: string[]): Promise<string> => git(cwd, args).then((s) => s.trim(), () => "");
const yes = (cwd: string, args: string[]): Promise<boolean> => git(cwd, args).then(() => true, () => false);
const commitOf = (root: string, ref: string) => ask(root, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);
const samePath = (a: string, b: string) => (process.platform === "win32" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));
const isDir = (p: string) => stat(p).then((s) => s.isDirectory(), () => false);
const soon = <T>(p: Promise<T>, ms: number, late: T): Promise<T> => {
  let t: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((r) => (t = setTimeout(() => r(late), ms)))]).finally(() => clearTimeout(t));
};

/** The repository's shared .git, which every worktree of it has in common. */
const commonDir = async (root: string): Promise<string> => path.resolve(root, (await ask(root, ["rev-parse", "--git-common-dir"])) || ".git");

// ── asking origin ─────────────────────────────────────────────────────

/** `git fetch` and `ls-remote` with no window or prompt of any kind: nobody pressed anything that should ask for a password. */
const quietEnv = async () => ({ ...NO_PROMPT, SSH_ASKPASS_REQUIRE: "never", ...(await authEnv()) });

async function fetchRefs(root: string, specs: string[], timeout: number): Promise<void> {
  const env = await quietEnv();
  const args = (extra: string[]) => ["-c", "gc.auto=0", "-c", "maintenance.auto=false", "fetch", "-q", "--no-tags", "--no-recurse-submodules", ...extra, "origin", ...specs];
  // The person's own FETCH_HEAD is left as it was. A git older than 2.29 doesn't know the option, and is asked without it.
  await gitEnv(root, args(["--no-write-fetch-head"]), env, { timeout }).catch((e: Error) => {
    if (!/unknown option|usage: git fetch/i.test(e.message)) throw e;
    return gitEnv(root, args([]), env, { timeout });
  });
}

/** The branch origin itself calls its default, asked over the network; "" when it can't say. */
async function originDefault(root: string): Promise<string> {
  const out = await gitEnv(root, ["ls-remote", "--symref", "origin", "HEAD"], await quietEnv(), { timeout: FETCH_MS }).catch(() => "");
  return /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(out)?.[1] ?? "";
}

const FETCHED = "friday-fetched";
const asked = new Map<string, { at: number; ok?: boolean; p: Promise<boolean> }>();

/**
 * Origin's copy of one branch brought here, no tags and nothing else, at most once a minute. True when origin answered. With no
 * `branch`, the default one: which that is gets asked again when it isn't known, or is gone from origin.
 */
export async function freshen(cwd: string, branch = ""): Promise<boolean> {
  const root = await toplevel(cwd);
  if (!(await ask(root, ["config", "--get", "remote.origin.url"]))) return false;
  const common = await commonDir(root);
  const key = `${common}\0${branch}`;
  const had = asked.get(key);
  if (had && (had.ok === undefined || (had.ok && Date.now() - had.at < FRESH_MS))) return had.p;
  const p = (async () => {
    const known = branch || (await ask(root, ["symbolic-ref", "-q", `${ORIGIN}HEAD`])).replace(ORIGIN, "");
    const get = (b: string) => fetchRefs(root, [`+${HEADS}${b}:${ORIGIN}${b}`], FETCH_MS);
    try {
      if (known) await get(known);
      else throw new Error("couldn't find remote ref");
    } catch (e) {
      if (branch || !/couldn't find remote ref/i.test((e as Error).message)) return false;
      const now = await originDefault(root);
      if (!now) return false;
      await get(now);
      await git(root, ["symbolic-ref", `${ORIGIN}HEAD`, `${ORIGIN}${now}`]);
    }
    if (!branch) await writeFile(path.join(common, FETCHED), "").catch(() => undefined);
    return true;
  })().catch(() => false);
  const entry: { at: number; ok?: boolean; p: Promise<boolean> } = { at: Date.now(), p };
  asked.set(key, entry);
  void p.then((ok) => ((entry.ok = ok), (entry.at = Date.now())));
  return p;
}

/** When origin's main last came here: Friday's own fetch, the person's, or the clone. */
async function lastFetched(common: string, main: string): Promise<number> {
  const times = await Promise.all([
    stat(path.join(common, FETCHED)).then((s) => s.mtimeMs, () => 0),
    // git empties it as a fetch starts, so an empty one is a fetch that failed.
    stat(path.join(common, "FETCH_HEAD")).then((s) => (s.size ? s.mtimeMs : 0), () => 0),
    stat(path.join(common, "logs", "refs", "remotes", "origin", ...main.split("/"))).then((s) => s.mtimeMs, () => 0),
    stat(path.join(common, "logs", "refs", "remotes", "origin", "HEAD")).then((s) => s.mtimeMs, () => 0),
  ]);
  return Math.round(Math.max(...times));
}

// ── reading the repository ────────────────────────────────────────────

/** Whether everything `ref` did is in `into` already, a squash merge too: put together, they add nothing to it. */
async function addsNothing(root: string, ref: string, into: string): Promise<boolean> {
  if (await yes(root, ["merge-base", "--is-ancestor", ref, into])) return true;
  // git 2.38 on; an older one can't say, and it counts as not merged.
  const [tree, was] = await Promise.all([ask(root, ["merge-tree", "--write-tree", into, ref]), ask(root, ["rev-parse", `${into}^{tree}`])]);
  return !!tree && tree === was;
}

/** Whether `branch` was merged into main. One with no commit of its own yet stands on main's own line, and was never merged. */
async function mergedInto(root: string, branch: string, mainAt: string): Promise<boolean> {
  const tip = await commitOf(root, `${HEADS}${branch}`);
  if (!tip || !mainAt || tip === mainAt) return false;
  if (!(await addsNothing(root, tip, mainAt))) return false;
  return !lines(await ask(root, ["rev-list", "--first-parent", "-n", "5000", mainAt])).includes(tip);
}

export interface Tip {
  at: string;
  /** Commits here that origin hasn't, and origin's that aren't here: both 0 unless this computer's copy is the one used. */
  ahead: number;
  behind: number;
}

/**
 * The commit a branch stands at, as origin has it, or as this computer has it when there are commits here origin lacks. Those a
 * squash on origin already holds don't count. Null when there is no such branch anywhere.
 */
export async function tipOf(root: string, branch: string): Promise<Tip | null> {
  const [here, there] = await Promise.all([commitOf(root, `${HEADS}${branch}`), commitOf(root, `${ORIGIN}${branch}`)]);
  if (!here || !there || here === there) return here || there ? { at: here || there, ahead: 0, behind: 0 } : null;
  const [behind = 0, ahead = 0] = (await ask(root, ["rev-list", "--left-right", "--count", `${there}...${here}`])).split(/\s+/).map(Number);
  if (!ahead || (await addsNothing(root, here, there))) return { at: there, ahead: 0, behind: 0 };
  return { at: here, ahead, behind };
}

/** The repository's main branch: origin's default, else one of the usual names, else the branch the folder is on. */
export async function mainOf(root: string): Promise<string> {
  const main = await defaultBranch(root);
  if ((await commitOf(root, `${ORIGIN}${main}`)) || (await commitOf(root, `${HEADS}${main}`))) return main;
  return (await ask(root, ["symbolic-ref", "-q", "--short", "HEAD"])) || main;
}

/** Every folder of the repository and the branch it has checked out. */
async function worktrees(root: string): Promise<{ dir: string; branch: string }[]> {
  return (await ask(root, ["worktree", "list", "--porcelain"]))
    .split(/\r?\n\r?\n/)
    .map((b) => ({ dir: /^worktree (.+?)\r?$/m.exec(b)?.[1] ?? "", branch: /^branch refs\/heads\/(.+?)\r?$/m.exec(b)?.[1] ?? "" }))
    .filter((w) => w.dir);
}

const countChanges = async (root: string) => lines(await git(root, ["status", "--porcelain", "--untracked-files=no"]).catch(() => "")).length;

/** The branches a thread made and named something of its own: marked in the repository's config when it made them (git.ts markFrom). */
const threadMade = async (root: string): Promise<Set<string>> => new Set(lines(await ask(root, ["config", "--get-regexp", "^branch\\..*\\.friday-from$"])).map((l) => l.split(" ")[0]!.slice("branch.".length, -".friday-from".length)));

/** The facts the pill says and the start goes by. No network. */
export async function startFacts(cwd: string): Promise<StartFacts> {
  const root = await toplevel(cwd);
  const [head, current, common, main] = await Promise.all([commitOf(root, "HEAD"), ask(root, ["symbolic-ref", "-q", "--short", "HEAD"]), commonDir(root), mainOf(root)]);
  if (!head) return { main: current || main, current, empty: true, changes: 0 };
  const [changes, tip, asOf, made] = await Promise.all([countChanges(root), tipOf(root, main), lastFetched(common, main), threadMade(root)]);
  const mine = !!current && current !== main && !FRIDAYS.test(current) && !made.has(current);
  const own = mine && !(tip && (await addsNothing(root, head, tip.at)));
  return {
    main,
    current,
    changes,
    ...(current ? {} : { loose: head.slice(0, 7) }),
    ...(own ? { own: true as const } : {}),
    ...(tip?.ahead ? { ahead: tip.ahead, ...(tip.behind ? { behind: tip.behind } : {}) } : {}),
    ...(asOf ? { asOf } : {}),
  };
}

/** How many of the newest branches get the slower look for a squash merge. */
const SQUASH_LOOK = 8;

/** Every branch, this computer's by when each was last used, then origin's that aren't here. No cap, no network. */
export async function startBranches(cwd: string): Promise<StartBranch[]> {
  const root = await toplevel(cwd);
  const main = await mainOf(root);
  const mainAt = (await tipOf(root, main))?.at ?? "";
  const [refs, trees, made, moves, contained, line] = await Promise.all([
    ask(root, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)%09%(committerdate:unix)%09%(objectname)%09%(symref)", HEADS, ORIGIN]),
    worktrees(root),
    threadMade(root),
    ask(root, ["log", "-g", "-n", "400", "--date=unix", "--format=%gd%x09%gs", "HEAD"]),
    mainAt ? ask(root, ["for-each-ref", `--merged=${mainAt}`, "--format=%(refname)", HEADS, ORIGIN]) : "",
    mainAt ? ask(root, ["rev-list", "--first-parent", "-n", "5000", mainAt]) : "",
  ]);
  const used = new Map<string, number>();
  for (const l of lines(moves)) {
    const m = /^HEAD@\{(\d+)\}\tcheckout: moving from (\S+) to (\S+)$/.exec(l);
    if (m) for (const b of [m[2]!, m[3]!]) if (!used.has(b)) used.set(b, Number(m[1]));
  }
  const open = new Map(trees.filter((t) => t.branch && !samePath(t.dir, root)).map((t) => [t.branch, path.resolve(t.dir)]));
  const done = new Set(lines(contained));
  // A branch with no commit of its own yet stands on main's own line of commits: contained, and never merged.
  const own = new Set(lines(line));
  const all = lines(refs)
    .map((l) => l.split("\t"))
    .filter((f) => !f[3])
    .map(([ref = "", date = "", sha = ""]) => ({ ref, date: Number(date) || 0, sha }));
  const here: (StartBranch & { sha: string })[] = all
    .filter((r) => r.ref.startsWith(HEADS))
    .map((r) => {
      const name = r.ref.slice(HEADS.length);
      const elsewhere = open.get(name);
      return { name, sha: r.sha, at: Math.max(r.date, used.get(name) ?? 0), ...(elsewhere ? { elsewhere } : {}), ...(name !== main && done.has(r.ref) && !own.has(r.sha) ? { merged: true as const } : {}), ...(FRIDAYS.test(name) || made.has(name) ? { made: true as const } : {}) };
    })
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  if (mainAt) {
    const look = here.filter((b) => b.name !== main && !b.merged && !own.has(b.sha)).slice(0, SQUASH_LOOK);
    await Promise.all(look.map(async (b) => void ((await addsNothing(root, b.sha, mainAt)) && (b.merged = true))));
  }
  const names = new Set(here.map((b) => b.name));
  const there: StartBranch[] = all
    .filter((r) => r.ref.startsWith(ORIGIN))
    .map((r) => ({ name: r.ref.slice(ORIGIN.length), remote: true as const, at: r.date, ...(r.ref !== `${ORIGIN}${main}` && done.has(r.ref) && !own.has(r.sha) ? { merged: true as const } : {}) }))
    .filter((b) => !names.has(b.name));
  return [...here.map(({ sha: _, ...b }) => b), ...there];
}

// ── the plan ──────────────────────────────────────────────────────────

/** A merge, rebase, pick or bisect the person is in the middle of. */
async function midway(root: string): Promise<boolean> {
  const dir = await ask(root, ["rev-parse", "--absolute-git-dir"]);
  const there = await Promise.all(["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "BISECT_LOG"].map((f) => access(path.join(dir, f)).then(() => true, () => false)));
  return there.some(Boolean);
}

/**
 * Whether the folder itself may move to `to`: nothing uncommitted, nothing half merged, no open thread in it, standing on main or a
 * branch Friday made, and no file of the person's in the way (git says so without touching anything). Otherwise it stays as it is.
 */
async function mayMove(root: string, to: string, others: Others): Promise<boolean> {
  if (others.working || others.busy?.(root)) return false;
  const [head, current, changes, busy, main] = await Promise.all([commitOf(root, "HEAD"), ask(root, ["symbolic-ref", "-q", "--short", "HEAD"]), countChanges(root), midway(root), mainOf(root)]);
  if (!head || !current || changes || busy) return false;
  if (current !== main) {
    if (!FRIDAYS.test(current) && !(await threadMade(root)).has(current)) return false;
    // Main belongs to no thread; a thread's own branch does, until it is merged.
    if (others.open && !(await mergedInto(root, current, (await tipOf(root, main))?.at ?? ""))) return false;
  }
  return yes(root, ["read-tree", "-n", "-m", "-u", "HEAD", to]);
}

/** Names a branch may not take: those there are, here or on origin. Compared without case, as the disks of most computers do. */
async function takenNames(root: string): Promise<string[]> {
  return lines(await ask(root, ["for-each-ref", "--format=%(refname)", HEADS, ORIGIN])).map((r) => r.replace(HEADS, "").replace(ORIGIN, "").toLowerCase());
}

/** `name`, or name-2, name-3 … when it is taken; an automatic friday/ name steps aside for a branch called friday. */
async function freeName(root: string, name: string, given: boolean): Promise<string> {
  const taken = await takenNames(root);
  const set = new Set(taken);
  const parts = name.toLowerCase().split("/");
  const over = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/")).find((p) => set.has(p));
  if (over && given) throw new Error(`${name} can't be made while a branch is called ${over}.`);
  const stem = over ? name.replace(/\//g, "-") : name;
  // A branch can't be called fix while there is a fix/login either.
  const free = (n: string) => !set.has(n.toLowerCase()) && !taken.some((t) => t.startsWith(`${n.toLowerCase()}/`));
  if (free(stem)) return stem;
  for (let i = 2; ; i++) if (free(`${stem}-${i}`)) return `${stem}-${i}`;
}

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
/** "Tuesday" for the last six days, "Nov 3" before that, "today" for today. */
export function dayOf(ms: number, now = Date.now()): string {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? DAY.format(ms) : DATE.format(ms);
}

/** The commit a new branch starts from: origin asked first (three seconds at most), then the best copy there is. */
async function startPoint(root: string, from: string): Promise<{ base: string; tip: Tip; said?: string }> {
  const main = await mainOf(root);
  // The commit a folder on no branch stands at, picked in the menu.
  const loose = /^[0-9a-f]{7,40}$/.test(from) && !(await tipOf(root, from)) ? await commitOf(root, from) : "";
  if (loose) return { base: from, tip: { at: loose, ahead: 0, behind: 0 } };
  const first = from || main;
  const origin = first === main || !!(await commitOf(root, `${ORIGIN}${first}`)) || !(await commitOf(root, `${HEADS}${first}`));
  const ok = origin ? await soon(freshen(root, first === main ? "" : first), waitMs(), false) : true;
  // Origin may have just said its default is called something else.
  const base = from && from !== main ? from : await mainOf(root);
  const tip = await tipOf(root, base);
  if (!tip) throw new Error(`There's no branch called ${base} here or on origin.`);
  if (ok || !(await commitOf(root, `${ORIGIN}${base}`))) return { base, tip };
  const at = await lastFetched(await commonDir(root), base);
  return { base, tip, said: `Couldn't reach origin, so this starts from ${base}${at ? ` as of ${dayOf(at)}` : " as it is here"}.` };
}

/** A pull request's branch here, as origin has it now, forks too. Its name here; throws when it can't be had. */
async function pullRequest(root: string, b: Extract<Begin, { kind: "pr" }>): Promise<{ branch: string; made: boolean; catchUp?: string }> {
  try {
    // Its branch on origin; deleted there since it was merged, it is had as a fork's is.
    const there = b.fork ? false : await fetchRefs(root, [`+${HEADS}${b.branch}:${ORIGIN}${b.branch}`], 60_000).then(() => true, (e: Error) => (/couldn't find remote ref/i.test(e.message) ? false : Promise.reject(e)));
    if (there) return { branch: b.branch, made: await bringHere(root, b.branch) };
    // A fork's branch isn't on origin by its name: GitHub keeps it as pull/<n>/head. Here it gets a name of its own, since a fork's
    // is often main.
    const ref = `refs/friday/pull/${b.number}`;
    await fetchRefs(root, [`+refs/pull/${b.number}/head:${ref}`], 60_000);
    const branch = `pr-${b.number}`;
    if (await commitOf(root, `${HEADS}${branch}`)) return { branch, made: false, catchUp: ref };
    await git(root, ["branch", "--no-track", branch, ref]);
    return { branch, made: true };
  } catch {
    throw new Error(`Couldn't get pull request ${b.number}. Try again.`);
  }
}

/** A branch only origin has, made here tracking origin's by its full name, so a second remote with the same branch can't get in the way. */
async function bringHere(root: string, branch: string): Promise<boolean> {
  if (await commitOf(root, `${HEADS}${branch}`)) return false;
  if (!(await commitOf(root, `${ORIGIN}${branch}`))) throw new Error(`There's no branch called ${branch} here or on origin.`);
  await git(root, ["branch", "--track", branch, `${ORIGIN}${branch}`]);
  return true;
}

/** Behind origin's copy and nothing more: that copy's ref, to catch up with. */
async function onlyBehind(root: string, branch: string, ref: string): Promise<boolean> {
  const [here, there] = await Promise.all([commitOf(root, `${HEADS}${branch}`), commitOf(root, ref)]);
  return !!here && !!there && here !== there && (await yes(root, ["merge-base", "--is-ancestor", here, there]));
}

/**
 * The plan for a start. `cwd` is the folder picked. `copy`: it works in a copy whatever the folder is like (a sandbox, another
 * computer). Nothing is moved or made here but refs: the caller makes the copy, or switches the folder once the server has said yes.
 */
/** Whether a new thread from `from` would be given a copy of its own rather than this folder, before it is sent. Changes nothing here. */
export async function needsCopy(cwd: string, from: string, others: Others): Promise<boolean> {
  const root = path.resolve(await toplevel(cwd));
  if (!(await commitOf(root, "HEAD"))) return false;
  return !(await mayMove(root, (await startPoint(root, from)).tip.at, others));
}

export async function planStart(cwd: string, begin: Begin, o: { copy?: boolean; others?: Others } = {}): Promise<StartPlan> {
  const root = path.resolve(await toplevel(cwd));
  const others = o.others ?? {};
  if (!(await commitOf(root, "HEAD"))) {
    // No commits yet: nothing to branch from, and nothing to copy. The first commit is main's.
    if (begin.kind === "new" && !(await tipOf(root, begin.from || (await mainOf(root))))) {
      if (o.copy) throw new Error("A sandbox needs one commit first.");
      return { cwd, copy: false, branch: "" };
    }
  }
  if (begin.kind === "new") {
    const { base, tip, said } = await startPoint(root, begin.from ?? "");
    const branch = await freeName(root, begin.name, !!begin.given);
    const renamed = begin.given && branch !== begin.name ? `${begin.name} was taken, so this is ${branch}.` : "";
    const copy = !!o.copy || !(await mayMove(root, tip.at, others));
    const words = [renamed, said].filter(Boolean).join(" ");
    return { cwd, copy, branch, base, at: tip.at, ...(words ? { said: words } : {}) };
  }

  let branch = begin.branch;
  let made = false;
  let catchUp = `${ORIGIN}${branch}`;
  if (begin.kind === "pr") {
    const pr = await pullRequest(root, begin);
    ({ branch, made } = pr);
    catchUp = pr.catchUp ?? `${ORIGIN}${branch}`;
  } else {
    if ((await commitOf(root, catchUp)) || !(await commitOf(root, `${HEADS}${branch}`))) await soon(freshen(root, branch), waitMs(), false);
    made = await bringHere(root, branch);
  }
  const plan = { branch, ...(made ? { made: branch } : {}) };
  const behind = await onlyBehind(root, branch, catchUp);
  const open = (await worktrees(root)).find((w) => w.branch === branch);
  if (open) {
    const dir = path.resolve(open.dir);
    // A thread's copy put away while it was idle is brought back where it was; one deleted by hand is forgotten by git first.
    if (!(await isDir(dir))) (await restoreLane(dir, root, branch).catch(() => null)) || (await inWorktreeLine(root, () => git(root, ["worktree", "prune"])).catch(() => ""));
    if (await isDir(dir)) {
      if (others.busy?.(dir) || (samePath(dir, root) && others.working)) throw new Error(`A thread is at work on ${branch} now. Open that thread instead.`);
      const sub = path.relative(root, path.resolve(cwd));
      const inside = sub && !sub.startsWith("..") && !path.isAbsolute(sub) && (await isDir(path.join(dir, sub))) ? path.join(dir, sub) : dir;
      // Caught up only where nothing uncommitted stands in the way.
      return { ...plan, cwd: samePath(dir, root) ? cwd : inside, copy: false, ...(behind && !(await countChanges(dir)) ? { catchUp } : {}) };
    }
  }
  // Checked out nowhere, so catching up is moving its name along.
  if (behind) await git(root, ["update-ref", `${HEADS}${branch}`, await commitOf(root, catchUp)]);
  return { ...plan, cwd, copy: !!o.copy || !(await mayMove(root, `${HEADS}${branch}`, others)) };
}

/**
 * The same start on another of the person's computers, in its own clone: from origin when the start is there (`aside`, for a runner
 * that doesn't read `begin` itself), else the commit to send along.
 */
export async function awayFrom(cwd: string, begin: Begin): Promise<{ at?: string; aside?: { branch: string; base?: string; fetch: true } }> {
  const root = await toplevel(cwd);
  if (begin.kind === "new") {
    const { base, tip } = await startPoint(root, begin.from ?? "");
    const there = await commitOf(root, `${ORIGIN}${base}`);
    return there && (await yes(root, ["merge-base", "--is-ancestor", tip.at, there])) ? { aside: { branch: begin.name, base: `origin/${base}`, fetch: true } } : { at: tip.at };
  }
  // Sent along, it would be another branch in this one's name.
  if (begin.kind === "on" && ((await tipOf(root, begin.branch))?.ahead || !(await commitOf(root, `${ORIGIN}${begin.branch}`)))) throw new Error(`${begin.branch} has commits that aren't on origin. Push it first, to go on with it on another computer.`);
  return { aside: { branch: begin.branch, fetch: true } };
}

/**
 * Another repository a thread works in beside its own, by the same rules: its branch of the same name, made from its own main, in the
 * folder when it may move. Null for one with no commits, or no repository at all: worked in as it is.
 */
export async function dirStart(dir: string, branch: string, others: Others): Promise<{ moves: boolean; at?: string; base: string } | null> {
  const root = path.resolve(await toplevel(dir));
  if (!(await commitOf(root, "HEAD"))) return null;
  if (await commitOf(root, `${HEADS}${branch}`)) {
    const here = (await ask(root, ["symbolic-ref", "-q", "--short", "HEAD"])) === branch;
    return { base: branch, moves: here || (await mayMove(root, `${HEADS}${branch}`, others)) };
  }
  const { base, tip } = await startPoint(root, "");
  return { base, at: tip.at, moves: await mayMove(root, tip.at, others) };
}

/** Whether a folder is one of the copies Friday makes, which a thread may put away or bring back. */
export const isCopy = (dir: string): boolean => !path.relative(worktreeRoot(), path.resolve(dir)).startsWith("..") && !path.isAbsolute(path.relative(worktreeRoot(), path.resolve(dir)));

/** The repository's main checkout a worktree belongs to, by git's own link; the folder itself when it is one. */
export async function mainCheckout(dir: string): Promise<string> {
  const common = await commonDir(await toplevel(dir));
  return path.basename(common) === ".git" ? path.dirname(common) : dir;
}

/** `begin` as it came off the wire, checked, or null. */
export function readBegin(v: unknown, ok: (name: string) => boolean): Begin | null {
  const b = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!b) return null;
  const name = (k: string) => {
    const s = typeof b[k] === "string" ? (b[k] as string).trim() : "";
    if (s && !ok(s)) throw new Error(`“${s}” can't be a branch name: git doesn't take it.`);
    return s;
  };
  if (b.kind === "new" && name("name")) return { kind: "new", name: name("name"), ...(name("from") ? { from: name("from") } : {}), ...(b.given === true ? { given: true } : {}) };
  if (b.kind === "on" && name("branch")) return { kind: "on", branch: name("branch") };
  if (b.kind === "pr" && name("branch") && Number.isInteger(b.number) && Number(b.number) > 0) return { kind: "pr", number: Number(b.number), branch: name("branch"), ...(b.fork === true ? { fork: true } : {}) };
  return null;
}
