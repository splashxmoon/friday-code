import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, readdir, readlink, rename, rm, stat, utimes } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { copiesOf } from "./dir-copies.js";
import { dropWorktree, forgetParked, inSparePool, inWorktreeLine, isSpareCopy, madeHere, parkedLanes, parkLane, parkIdleMs, saveWork, sweepWorktrees, worktreeRoot } from "./git.js";
import { releaseStack } from "./stack.js";
import { fridayHome } from "../own-home.js";

/**
 * What Friday keeps on this computer, how much of it, and keeping it from piling up (Arun, 2026-11-19: "there is alot of stuff
 * saved on disk that was either deleted or removed and stuff by the user and it is still there we need to have proper storage
 * management so it doesnt pile up and take so much disk storage too"). On his Mac: 389 copies of folders (13 GB), most of them
 * spares a quit app left and nothing cleared, since the open-source app never ran the sweep; 213 left by test runs; copies of
 * deleted sessions; 1.8 GB of browser cache with no cap.
 *
 * The rules, so nobody's work is lost:
 * - A branch is never deleted: what an agent committed stays on it, whatever happens to the folder.
 * - A copy with uncommitted changes, or commits on no branch, is never deleted outright: it goes to Friday's trash, where it
 *   waits a week (TRASH_DAYS) and can be taken back.
 * - Never a copy an agent here is working in, never a spare this app keeps ready.
 */

const TRASH_DAYS = 7;
const DAY = 24 * 60 * 60_000;
const home = fridayHome;
export const trashRoot = (): string => path.join(home(), "trash");
const copiesTrash = () => path.join(trashRoot(), "copies");
const shotsDir = () => path.join(home(), "shots");
const run = promisify(execFile);

/** The browser's caches, from the desktop app (local/desktop.ts): where they are, and how to empty them. Absent elsewhere. */
let browser: { dirs: string[]; clear: () => Promise<void> } | null = null;
export function setBrowserCaches(b: { dirs: string[]; clear: () => Promise<void> }): void {
  browser = b;
}

/** How much a folder or file takes. `du` where there is one (fast on many files), else a walk; never through a link. */
export async function sizeOf(paths: string[]): Promise<number[]> {
  const there = await Promise.all(paths.map((p) => lstat(p).then(() => true, () => false)));
  const out = paths.map(() => 0);
  const live = paths.filter((_, i) => there[i]);
  if (!live.length) return out;
  if (process.platform !== "win32") {
    try {
      const { stdout } = await run("du", ["-sk", ...live], { maxBuffer: 16 * 1024 * 1024 });
      const got = new Map<string, number>();
      for (const line of stdout.split("\n")) {
        const m = /^(\d+)\s+(.+)$/.exec(line);
        if (m) got.set(path.resolve(m[2]!), Number(m[1]) * 1024);
      }
      paths.forEach((p, i) => (out[i] = got.get(path.resolve(p)) ?? 0));
      return out;
    } catch {
      // A folder that went while it was measured, or no du: walked below.
    }
  }
  for (let i = 0; i < paths.length; i++) if (there[i]) out[i] = await walkSize(paths[i]!);
  return out;
}

async function walkSize(p: string): Promise<number> {
  const st = await lstat(p).catch(() => null);
  if (!st) return 0;
  if (!st.isDirectory()) return st.size;
  let total = 0;
  const entries = await readdir(p).catch(() => [] as string[]);
  for (let i = 0; i < entries.length; i += 32) {
    const sizes = await Promise.all(entries.slice(i, i + 32).map((e) => walkSize(path.join(p, e))));
    total += sizes.reduce((a, b) => a + b, 0);
  }
  return total;
}

/**
 * A copy's folders, by what it is: Friday's own (`<repo>-<id>`), and any other git checkout in the worktrees folder, which agents
 * make there by name (`git worktree add ~/.friday/worktrees/edge-c2-adapt`; 16 on his Mac, 950 MB, 2026-11-24, that nothing
 * measured or cleared). Those are never marked as made here, so they are only ever "older" or "recent": put away on his say.
 */
async function copies(): Promise<string[]> {
  const root = worktreeRoot();
  const names = await readdir(root).catch(() => [] as string[]);
  const out: string[] = [];
  for (const n of names) {
    const dir = path.join(root, n);
    if (/-[0-9a-f]{8}$/.test(n)) out.push(dir);
    else if (/^gitdir:/.test((await readFile(path.join(dir, ".git"), "utf8").catch(() => "")).trimStart())) out.push(dir);
  }
  return out;
}

/**
 * Claude Code's record of a lane's conversation is kept by folder (~/.claude/projects/<the folder, every other character a "-">),
 * and stays when the copy goes: 37 folders, 409 MB on his Mac (2026-11-24, "past sessions that were deleted"). A record whose copy
 * is gone can't be resumed (Claude Code looks a conversation up by the folder it runs in), so it goes as the copy does: to the
 * trash for a week, a day after anything last wrote to it. Only records of folders in the worktrees folder, never anyone's own.
 */
const claudeProjects = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude"), "projects");
export const claudeKey = (p: string): string => p.replace(/[^a-zA-Z0-9]/g, "-");
const transcriptsTrash = () => path.join(trashRoot(), "transcripts");
export async function goneTranscripts(graceMs = DAY): Promise<string[]> {
  const root = worktreeRoot();
  const pre = claudeKey(root) + "-";
  // Every folder there now, copy or not: a record of a folder in one (a project a level down) is kept too.
  // A parked copy's too (git.ts parkLane): it comes back at the same path, and its conversation is picked up there.
  const live = [...(await readdir(root).catch(() => [] as string[])).map((n) => path.join(root, n)), ...(await parkedLanes()).map((p) => p.dir)].map((d) => claudeKey(d));
  const out: string[] = [];
  for (const name of await readdir(claudeProjects()).catch(() => [] as string[])) {
    if (!name.startsWith(pre) || live.some((k) => name === k || name.startsWith(k + "-"))) continue;
    const at = path.join(claudeProjects(), name);
    const st = await stat(at).catch(() => null);
    if (!st?.isDirectory()) continue;
    const inside = await readdir(at).catch(() => [] as string[]);
    const times = await Promise.all(inside.map((f) => stat(path.join(at, f)).then((x) => x.mtimeMs, () => 0)));
    if (Date.now() - Math.max(st.mtimeMs, ...times) >= graceMs) out.push(at);
  }
  return out;
}

/**
 * Where a copy's git folder points, and whether it is still there. A copy whose repository is gone can't be used or committed
 * from; one whose repository was in the system's temporary folder was made by a test.
 */
async function gitLink(dir: string): Promise<{ to: string; there: boolean; temp: boolean } | null> {
  const text = await readFile(path.join(dir, ".git"), "utf8").catch(() => null);
  const m = text && /^gitdir:\s*(.+)$/m.exec(text);
  if (!m) return null;
  const to = path.resolve(dir, m[1]!.trim());
  const there = await stat(to).then(() => true, () => false);
  const temps = [tmpdir(), "/tmp", "/private/tmp", "/private/var/folders", "/var/folders"].map((t) => path.resolve(t));
  return { to, there, temp: temps.some((t) => to.startsWith(t + path.sep)) };
}

/** When a folder was made: its birth time where the system keeps one, else when it last changed. */
const madeAt = (st: { birthtimeMs: number; mtimeMs: number }) => (st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs);

/** In a trashed copy's name: its work was saved on a ref first. */
const SAVED = "-saved";

/**
 * A copy put away: deleted when nothing in it is only there (its changes committed on a branch, or none), else moved to Friday's
 * trash for a week. Returns what happened.
 */
export async function retireCopy(dir: string): Promise<"dropped" | "trashed" | "kept"> {
  // A thread's other repos' copies (dir-copies.ts) go the same way as its own.
  for (const other of await copiesOf(dir).catch(() => [] as string[])) if (path.resolve(other) !== path.resolve(dir)) await retireCopy(other).catch(() => "kept");
  // A parked copy: its folder gone already, its record goes, its branch stays.
  await forgetParked(dir).catch(() => false);
  if (await dropWorktree(dir, "committed").catch(() => false)) return "dropped";
  if (!(await lstat(dir).then(() => true, () => false))) return "dropped";
  const link = await gitLink(dir);
  // Its work saved on a ref first (git.ts saveWork), so the trash emptying a week on loses nothing; one that can't be saved stays.
  const saved = !!link?.there && (await saveWork(dir, "moved to the trash")) !== null;
  if (link?.there && !saved) return "kept";
  // Without what can be made again (node_modules, build folders), while git can still say what is ignored: the trash is for the
  // copy's own files (2.1 GB of 2.3 GB in his trash was packages, 2026-12-20).
  if (link?.there) await dropRebuildable((await ignoredRebuildable(dir)) ?? []).catch(() => 0);
  await releaseStack(dir).catch(() => undefined);
  await mkdir(copiesTrash(), { recursive: true });
  // Said in its name when its work is on a ref: only such a one may leave before its week is up (trimTrash).
  const to = path.join(copiesTrash(), `${path.basename(dir)}${saved ? SAVED : ""}-${Date.now()}`);
  try {
    await rename(dir, to);
  } catch {
    return "kept";
  }
  // Its week starts now: a move keeps the folder's own date, and a copy untouched for a month was emptied from the trash at the
  // next clean-up, minutes after it was put there (2026-11-19, 42 of his 44 older copies).
  await utimes(to, new Date(), new Date()).catch(() => undefined);
  // git forgets the copy (its branch stays), so `git worktree list` doesn't name a folder that isn't there.
  if (link?.there) {
    const common = path.resolve(link.to, "..", "..");
    await inWorktreeLine(common, () => run("git", ["--git-dir", common, "worktree", "prune"])).catch(() => undefined);
  }
  return "trashed";
}

/** Each in turn, a few at once: hundreds of copies each asking git. */
async function eachLimited<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      while (next < xs.length) {
        const i = next++;
        out[i] = await f(xs[i]!);
      }
    }),
  );
  return out;
}

/**
 * When anything last happened in a copy: its folder, or git's record of its commits and checkouts. Not git's index, which any
 * `git status` rewrites (the three-day sweep asks each old copy), so every copy looked touched today.
 */
async function lastTouched(dir: string, gitDir?: string): Promise<number> {
  const times = await Promise.all([dir, ...(gitDir ? [path.join(gitDir, "HEAD"), path.join(gitDir, "logs", "HEAD")] : [])].map((p) => stat(p).then((x) => x.mtimeMs, () => 0)));
  return Math.max(...times);
}

const OLDER_DAYS = 3;
type Kind = "using" | "named" | "broken-temp" | "broken" | "spare" | "leftover" | "older" | "recent";

/**
 * What a copy is. `named`: copies a session here names (a lane's folder, or one inside it). "leftover": made by this app, named by
 * no session. "older": named by no session, unmarked (made before copies were marked, or by a linked Friday that shares the
 * folder), untouched OLDER_DAYS: put away only when someone says so (Settings › Storage). "recent": the same, touched lately.
 */
async function kindOf(dir: string, using: ReadonlySet<string>, named: ReadonlySet<string> | null): Promise<{ kind: Kind; age: number }> {
  const st = await stat(dir).catch(() => null);
  const age = st ? Date.now() - madeAt(st) : 0;
  if (using.has(dir)) return { kind: "using", age };
  const link = await gitLink(dir);
  if (link && !link.there) return { kind: link.temp ? "broken-temp" : "broken", age };
  if (named?.has(dir)) return { kind: "named", age };
  if (inSparePool(dir) || (await isSpareCopy(dir))) return { kind: "spare", age };
  if (!named) return { kind: "named", age };
  if (await madeHere(dir)) return { kind: "leftover", age };
  const touched = await lastTouched(dir, link?.to);
  return { kind: Date.now() - touched > OLDER_DAYS * DAY ? "older" : "recent", age };
}

/** The copies sessions name: a lane's folder is a copy, or a folder inside one (a project kept a level down). */
function copiesNamed(referenced: ReadonlySet<string> | null): Set<string> | null {
  if (!referenced) return null;
  const root = worktreeRoot();
  const out = new Set<string>();
  for (const r of referenced) {
    const p = path.resolve(r);
    if (!p.startsWith(root + path.sep)) continue;
    out.add(path.join(root, p.slice(root.length + 1).split(path.sep)[0]!));
  }
  return out;
}

export interface TidyResult {
  dropped: number;
  trashed: number;
  purged: number;
  files: number;
  /** Lanes' copies parked (git.ts parkLane), and what their folders took. */
  parked: number;
  freed: number;
  /** Made project folders with nothing in them, moved to the trash. */
  projects: number;
}

/**
 * The folders processes on this computer are running in, so a copy something still runs in (a dev server, a build an agent left)
 * is never parked. `lsof` on a Mac, /proc on Linux; null when they can't be read (then nothing is parked). Windows has neither, and
 * there only Friday's own (runners, background tasks) are known.
 */
async function processDirs(): Promise<string[] | null> {
  if (process.platform === "win32") return [];
  if (process.platform === "linux") {
    const pids = (await readdir("/proc").catch(() => [] as string[])).filter((n) => /^\d+$/.test(n));
    if (!pids.length) return null;
    return (await Promise.all(pids.map((p) => readlink(`/proc/${p}/cwd`).catch(() => "")))).filter(Boolean);
  }
  const parse = (out: string) => out.split("\n").filter((l) => l.startsWith("n/")).map((l) => l.slice(1));
  try {
    return parse((await run("lsof", ["-a", "-d", "cwd", "-Fn", "-w"], { maxBuffer: 64 * 1024 * 1024, timeout: 30_000 })).stdout);
  } catch (e) {
    // lsof says 1 when some process couldn't be read; what it could read is still there.
    const out = (e as { stdout?: string }).stdout;
    return out ? parse(out) : null;
  }
}

/** When a lane's copy was last used: its folder, its commits and checkouts (lastTouched), and Claude Code's conversation there. */
async function laneTouched(dir: string, gitDir?: string): Promise<number> {
  const conv = path.join(claudeProjects(), claudeKey(dir));
  const files = await readdir(conv).catch(() => [] as string[]);
  const times = await Promise.all([conv, ...files.slice(-200).map((f) => path.join(conv, f))].map((p) => stat(p).then((x) => x.mtimeMs, () => 0)));
  return Math.max(await lastTouched(dir, gitDir), ...times);
}

/** Whether `p` is `dir` or inside it. */
const within = (dir: string, p: string) => p === dir || p.startsWith(dir + path.sep);

/** Where Friday makes a project folder for a session started with no folder (local-api.ts projectFolder). */
export const projectsRoot = (): string => path.join(homedir(), "Friday", "Projects");
const projectsTrash = () => path.join(trashRoot(), "projects");

/**
 * A project folder Friday made that nothing was ever put in: only its "Starting point" commit on its branches, and no commit
 * anywhere in it (its checkpoints too) with a file in it; no copy of it; nothing in the folder but its .git, so no new file, ignored
 * or not. 598 of them on his Mac, one for every
 * automation run with no folder (Arun, 2026-12-05: "we need to really optimize for storage and disk space").
 */
export async function emptyProject(dir: string): Promise<boolean> {
  const names = await readdir(dir).catch(() => null);
  if (!names || names.length !== 1 || names[0] !== ".git") return false;
  const g = (args: string[]) => {
    const p = run("git", ["-C", dir, ...args], { timeout: 15_000 });
    p.child.stdin?.end();
    return p.then((r) => r.stdout.trim());
  };
  try {
    // Friday's own checkpoints of a run (refs/friday/…) are commits too: kept, so long as every one of them holds no file either.
    // The empty tree is hashed from empty input, not from os.devNull: Git for Windows refuses \\.\nul as a path, so no made
    // folder ever counted as empty there (public CI, v0.4.11).
    const [branches, subject, trees, empty, copies] = await Promise.all([g(["rev-list", "--branches"]), g(["log", "-1", "--format=%s"]), g(["log", "--all", "--format=%T"]), g(["hash-object", "-t", "tree", "--stdin"]), g(["worktree", "list", "--porcelain"])]);
    return branches.split("\n").filter(Boolean).length === 1 && subject === "Starting point" && trees.split("\n").every((t) => t === empty) && copies.split("\n").filter((l) => l.startsWith("worktree ")).length === 1;
  } catch {
    return false;
  }
}

/**
 * A made project folder put away when it holds nothing (emptyProject) and no session uses it: to Friday's trash for a week, never
 * deleted outright. `referenced` null: no session's folders are known, so only what `inUse` says. Only a folder straight under
 * ~/Friday/Projects.
 */
export async function retireProject(dir: string, inUse: ReadonlySet<string>, referenced: ReadonlySet<string> | null): Promise<boolean> {
  const at = path.resolve(dir);
  if (path.dirname(at) !== projectsRoot()) return false;
  const using = [...inUse, ...(referenced ?? [])].map((d) => path.resolve(d));
  if (using.some((u) => within(at, u))) return false;
  if (!(await emptyProject(at))) return false;
  await mkdir(projectsTrash(), { recursive: true });
  const to = path.join(projectsTrash(), `${path.basename(at)}-${Date.now()}`);
  if (!(await rename(at, to).then(() => true, () => false))) return false;
  await utimes(to, new Date(), new Date()).catch(() => undefined);
  return true;
}

/**
 * Everything that piles up, cleared by the rules above. `inUse`: folders an agent here works in now. `referenced`: every folder a
 * session that still exists names (its lanes'), or null when that isn't known (then no copy counts as left behind). `liveSids`:
 * the sessions that exist, for their screenshots (null: none are touched). `since`: when this app started; files a lane writes
 * as it starts (its MCP settings, its link to the other agents) from before then belong to lanes that have gone.
 */
export async function tidy(o: {
  inUse: ReadonlySet<string>;
  referenced: ReadonlySet<string> | null;
  liveSids: ReadonlySet<string> | null;
  since: number;
  /** How old a copy must be before it counts as left behind (tests). */ graceMs?: number;
  /** Of `referenced`, the folders whose every lane is offline and quiet two hours or more, as the sessions say: their copies may be parked. */
  quiet?: ReadonlySet<string> | null;
  /** How long a lane's copy must be unused before it is parked (tests). */ parkIdleMs?: number;
}): Promise<TidyResult> {
  const grace = o.graceMs ?? DAY;
  const res: TidyResult = { dropped: 0, trashed: 0, purged: 0, files: 0, parked: 0, freed: 0, projects: 0 };
  const using = new Set([...o.inUse].map((d) => path.resolve(d)));
  const named = copiesNamed(o.referenced);
  // Spares a quit app left, copies untouched three days with nothing only in them, the old snapshot indexes (git.ts). Not a copy a
  // session names: that one is parked below, so it comes back when its session is opened, rather than gone with no word.
  res.dropped += await sweepWorktrees(undefined, new Set([...using, ...(named ?? [])])).catch(() => 0);
  // Lanes' copies a session names but nobody has used for two hours, with nothing in them that isn't on their branch: parked, the
  // branch kept, the folder made again when the session is opened (Arun, 2026-12-05: "we need to really optimize for storage and
  // disk space"). Never one an agent here is in, one a process runs in, or one with uncommitted or new files.
  if (o.quiet?.size && o.referenced && named) {
    const idleMs = o.parkIdleMs ?? parkIdleMs();
    const quiet = copiesNamed(o.quiet)!;
    const loud = copiesNamed(new Set([...o.referenced].filter((r) => !o.quiet!.has(path.resolve(r)))))!;
    const busy = [...using];
    const procs = quiet.size ? await processDirs() : null;
    if (procs) {
      busy.push(...procs.map((d) => path.resolve(d)));
      for (const dir of await copies()) {
        if (!quiet.has(dir) || loud.has(dir) || busy.some((b) => within(dir, b))) continue;
        const { kind } = await kindOf(dir, using, named);
        if (kind !== "named") continue;
        if (Date.now() - (await laneTouched(dir, (await gitLink(dir))?.to)) < idleMs) continue;
        const [bytes] = await sizeOf([dir]);
        if ((await parkLane(dir, bytes).catch(() => "failed")) === "parked") {
          res.parked++;
          res.freed += bytes ?? 0;
        }
      }
    }
  }
  // A parked copy no session names any more (its session deleted): its record goes, its ports are freed; its branch stays.
  if (o.referenced && named) for (const p of await parkedLanes()) if (!named.has(path.resolve(p.dir))) await retireCopy(p.dir).then(() => res.files++, () => undefined);
  // Project folders Friday made that nothing was put in, a day on, when no session uses them: to the trash.
  if (o.referenced)
    for (const name of await readdir(projectsRoot()).catch(() => [] as string[])) {
      const dir = path.join(projectsRoot(), name);
      const st = await stat(dir).catch(() => null);
      if (!st?.isDirectory() || Date.now() - madeAt(st) < grace) continue;
      if (await retireProject(dir, using, o.referenced).catch(() => false)) res.projects++;
    }
  for (const dir of await copies()) {
    const { kind, age } = await kindOf(dir, using, named);
    // Its repository gone: a test's (in the temporary folder) deleted, anyone else's to the trash, an hour on.
    if ((kind === "broken-temp" || kind === "broken") && age >= Math.min(grace, 60 * 60_000)) {
      if (kind === "broken-temp") await rm(dir, { recursive: true, force: true }).then(() => res.dropped++, () => undefined);
      else if ((await retireCopy(dir)) === "trashed") res.trashed++;
    }
    // One this app made that no session names any more (its session deleted, its agent removed), a day on: put away.
    if (kind === "leftover" && age >= grace) {
      const r = await retireCopy(dir);
      if (r === "dropped") res.dropped++;
      else if (r === "trashed") res.trashed++;
    }
  }
  // Claude Code's records of copies that are gone.
  for (const at of await goneTranscripts(grace)) {
    await mkdir(transcriptsTrash(), { recursive: true });
    const to = path.join(transcriptsTrash(), `${path.basename(at)}-${Date.now()}`);
    await rename(at, to).then(() => res.files++, () => undefined);
  }
  // The trash: a week for copies and records, a month for skills, from when each went in.
  for (const [dir, days] of [
    [copiesTrash(), TRASH_DAYS],
    [transcriptsTrash(), TRASH_DAYS],
    [projectsTrash(), TRASH_DAYS],
    [path.join(trashRoot(), "skills"), 30],
  ] as const) {
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const at = path.join(dir, name);
      const when = await trashedAt(at);
      if (when && Date.now() - when > days * DAY) await rm(at, { recursive: true, force: true }).then(() => res.purged++, () => undefined);
    }
  }
  // What can be made again out of the trash, the folder caches no folder here uses, the update's second copy, and the trash held to
  // its limit (storage v2, below).
  await stripTrash().catch(() => 0);
  await clearCaches({ referenced: o.referenced, inUse: using, all: false }).catch(() => 0);
  const limit = (await storageSettings()).trashLimitGB;
  if (limit > 0) await trimTrash(limit * 1024 ** 3).catch(() => 0);
  // A lane's MCP settings and its link to the other agents, written as it starts, from lanes before this app started.
  for (const [dir, re] of [
    [path.join(home(), "run"), /^mcp-.+\.json$/],
    [path.join(home(), "mesh"), /\.(?:url|turn-hooks\.(?:json|cmd))$/],
  ] as const) {
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (!re.test(name)) continue;
      const st = await stat(path.join(dir, name)).catch(() => null);
      // Two days old too: a linked Friday's runner writes here as well, and its lanes may have started before this app.
      if (st && st.mtimeMs < o.since && Date.now() - st.mtimeMs > 2 * DAY) await rm(path.join(dir, name), { force: true }).then(() => res.files++, () => undefined);
    }
  }
  // Screenshots of sessions that are gone.
  if (o.liveSids) for (const name of await readdir(shotsDir()).catch(() => [] as string[])) {
    const sid = shotSid(name);
    if (sid && !o.liveSids.has(sid)) await rm(path.join(shotsDir(), name), { force: true }).then(() => res.files++, () => undefined);
  }
  return res;
}

/** The session a screenshot is of: its name is `<sid>-<time>.png`, and a session's id may itself have a "-" in it. */
export const shotSid = (name: string): string | null => {
  const m = /^(.+)-\d{10,}\.png$/.exec(name);
  return m ? m[1]! : null;
};

/**
 * When something went into the trash: the time in its name (a copy's `-<ms>`, a skill's ISO time, skill-library.ts), which a move
 * can't carry over from the folder's own date; else the folder's date, which retireCopy sets as it moves one in.
 */
export async function trashedAt(at: string): Promise<number | null> {
  const name = path.basename(at);
  const ms = /-(\d{13})$/.exec(name);
  if (ms) return Number(ms[1]);
  const iso = /-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(name);
  if (iso) {
    const t = Date.parse(`${iso[1]}T${iso[2]}:${iso[3]}:${iso[4]}.${iso[5]}Z`);
    if (Number.isFinite(t)) return t;
  }
  return (await stat(at).catch(() => null))?.mtimeMs ?? null;
}

/** A deleted session's screenshots. */
export async function dropShots(sid: string): Promise<number> {
  let n = 0;
  for (const name of await readdir(shotsDir()).catch(() => [] as string[])) if (shotSid(name) === sid) await rm(path.join(shotsDir(), name), { force: true }).then(() => n++, () => undefined);
  return n;
}

export async function emptyTrash(): Promise<number> {
  const before = (await sizeOf([trashRoot()]))[0]!;
  await rm(trashRoot(), { recursive: true, force: true }).catch(() => undefined);
  return before;
}

export async function clearBrowserCaches(): Promise<number> {
  if (!browser) return 0;
  const before = (await sizeOf(browser.dirs)).reduce((a, b) => a + b, 0);
  await browser.clear().catch(() => undefined);
  const after = (await sizeOf(browser.dirs)).reduce((a, b) => a + b, 0);
  return Math.max(0, before - after);
}

export type PileId = "copies" | "spares" | "leftover" | "older" | "transcripts" | "trash" | "cache" | "index" | "notes" | "update" | "projects" | "shots" | "logs" | "models" | "other";
export interface Pile {
  id: PileId;
  bytes: number;
  count?: number;
  /** Copies only: lanes' copies parked while idle (git.ts parkLane), and what their folders took before. */
  parked?: number;
  freed?: number;
}

/** The copies of a kind now, for an action on them. */
async function copiesOfKind(want: Kind, referenced: ReadonlySet<string> | null, inUse: ReadonlySet<string>): Promise<string[]> {
  const using = new Set([...inUse].map((d) => path.resolve(d)));
  const named = copiesNamed(referenced);
  const all = await copies();
  const kinds = await eachLimited(all, 12, (d) => kindOf(d, using, named));
  return all.filter((_, i) => kinds[i]!.kind === want);
}

/** The older copies, put away when someone asks (Settings › Storage): committed work stays on its branch, the rest to the trash. */
export async function retireOlder(referenced: ReadonlySet<string> | null, inUse: ReadonlySet<string>): Promise<{ dropped: number; trashed: number }> {
  const res = { dropped: 0, trashed: 0 };
  if (!referenced) return res;
  for (const dir of await copiesOfKind("older", referenced, inUse)) {
    const r = await retireCopy(dir);
    if (r === "dropped") res.dropped++;
    else if (r === "trashed") res.trashed++;
  }
  return res;
}

/** What Friday keeps here, by kind, for Settings › Storage. `referenced` as for tidy. */
export async function measure(referenced: ReadonlySet<string> | null, inUse: ReadonlySet<string> = new Set()) {
  const using = new Set([...inUse].map((d) => path.resolve(d)));
  const named = copiesNamed(referenced);
  const all = await copies();
  const kinds = await eachLimited(all, 12, (d) => kindOf(d, using, named));
  const pileOf = (k: Kind): PileId => (k === "spare" ? "spares" : k === "leftover" || k === "broken" || k === "broken-temp" ? "leftover" : k === "older" ? "older" : "copies");
  const sizes = await sizeOf(all);
  const sum = (id: PileId) => sizes.reduce((a, b, i) => a + (pileOf(kinds[i]!.kind) === id ? b : 0), 0);
  const count = (id: PileId) => kinds.filter((k) => pileOf(k.kind) === id).length;
  // As tidy decides (Arun, 2026-11-20: "grey out the clean up now if nothing is there to clear"): a copy left behind goes a day on.
  const isDue = (k: { kind: Kind; age: number }) => (k.kind === "leftover" && k.age >= DAY) || ((k.kind === "broken" || k.kind === "broken-temp") && k.age >= 60 * 60_000);
  // And what the trash holds past its week, which a clean-up empties too.
  const expired: string[] = [];
  for (const dir of [copiesTrash(), transcriptsTrash(), projectsTrash()])
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const at = path.join(dir, name);
      const when = await trashedAt(at);
      if (when && Date.now() - when > TRASH_DAYS * DAY) expired.push(at);
    }
  // Claude Code's records of copies that are gone, a day on (tidy): outside Friday's folder, so counted on their own.
  const gone = await goneTranscripts();
  const transcripts = gone.length ? (await sizeOf(gone)).reduce((a, b) => a + b, 0) : 0;
  const due = sizes.reduce((a, b, i) => a + (isDue(kinds[i]!) ? b : 0), 0) + transcripts + (expired.length ? (await sizeOf(expired)).reduce((a, b) => a + b, 0) || expired.length : 0);
  const soon = sizes.reduce((a, b, i) => a + (pileOf(kinds[i]!.kind) === "leftover" && !isDue(kinds[i]!) ? b : 0), 0);
  const parked = await parkedLanes();
  const h = home();
  const [trash, index, shots, logs, models] = await sizeOf([trashRoot(), path.join(h, "snapshot-index"), shotsDir(), path.join(h, "logs"), path.join(h, "models")]);
  const cache = browser ? (await sizeOf(browser.dirs)).reduce((a, b) => a + b, 0) : 0;
  const whole = (await sizeOf([h]))[0]!;
  const piles: Pile[] = [
    { id: "copies", bytes: sum("copies"), count: count("copies"), ...(parked.length ? { parked: parked.length, freed: parked.reduce((a, p) => a + (p.bytes || 0), 0) } : {}) },
    { id: "leftover", bytes: sum("leftover"), count: count("leftover") },
    { id: "older", bytes: sum("older"), count: count("older") },
    { id: "spares", bytes: sum("spares"), count: count("spares") },
    { id: "transcripts", bytes: transcripts, count: gone.length },
    { id: "trash", bytes: trash! },
    { id: "cache", bytes: cache },
    { id: "index", bytes: index! },
    { id: "shots", bytes: shots! },
    { id: "logs", bytes: logs! },
    { id: "models", bytes: models! },
  ];
  // The rest of Friday's folder: its settings, uploads, keys. The worktrees folder and the trash are inside it unless moved.
  const inside = (p: string) => p === h || p.startsWith(h + path.sep);
  const copiesIn = inside(worktreeRoot());
  const counted = piles.filter((p) => p.id !== "cache" && p.id !== "transcripts" && (copiesIn || !["copies", "leftover", "older", "spares"].includes(p.id))).reduce((a, p) => a + p.bytes, 0);
  piles.push({ id: "other", bytes: Math.max(0, whole - counted) });
  // Storage v2: what lives outside Friday's folder, and what each one-tap would free.
  const [notes, update, projects] = await sizeOf([notesDir(), updates?.dir ?? path.join(h, ".no-update-cache"), projectsRoot()]);
  // Repo notes are in Friday's folder, so out of "other"; the update download and projects are outside it.
  const other = piles.find((p) => p.id === "other")!;
  other.bytes = Math.max(0, other.bytes - (notes ?? 0));
  piles.push({ id: "notes", bytes: notes ?? 0 }, { id: "update", bytes: update ?? 0 }, { id: "projects", bytes: projects ?? 0, count: (await readdir(projectsRoot()).catch(() => [] as string[])).length });
  const stale = await staleCaches(referenced, using);
  const staleBytes = stale.reduce((a, f) => a + f.size, 0);
  const pending = updates && !updates.busy() ? (await sizeOf(updateFiles(false)))[0]! : 0;
  const strip = await trashRebuildable();
  const packages = await packagesFreeable(using);
  return {
    piles,
    total: piles.reduce((a, p) => a + p.bytes, 0),
    home: h,
    due,
    soon,
    disk: await diskSpace(h),
    packages,
    /** What Free all frees now (freeAll), by du: the clean-up's, the trash's packages, stale caches, the update's second copy. */
    can: due + strip + staleBytes + pending,
    projectsDir: projectsRoot(),
    settings: await storageSettings(),
  };
}

/** When this app started: what a lane wrote before then belongs to a lane that has gone (tidy). */
export const appStarted = Date.now();

// ── Storage v2 (Arun, 2026-12-20: "friday uses up so much disk space when left unchecked") ─────────────────────────────────────
// Measured on his Mac, nothing deleted: of 3.4 GB in the trash, 2.1 GB was node_modules and build folders; of 3.3 GB of copies,
// 2.8 GB; 42,000 kept indexes and 35,800 repo notes for folders long gone; the update download kept twice. What follows keeps each
// from growing: what can be made again goes first, caches of folders no longer used go, the trash has a size limit, and a low disk
// gets a clean-up at once. Nothing a person made, nothing on a branch, nothing a session or a process is using.

export interface StorageSettings {
  /** Clean up by itself: five minutes after the start and every six hours (app.ts). */
  auto: boolean;
  /** When the disk has under `lowDiskGB` free: a clean-up at once (lowDisk). */
  lowDisk: boolean;
  lowDiskGB: number;
  /** The trash's most, in GB; 0 is no limit. */
  trashLimitGB: number;
  /** The last clean-up a low disk started, for Settings › Storage to say. */
  last?: { at: number; freed: number };
}
export const STORAGE_DEFAULTS: StorageSettings = { auto: true, lowDisk: true, lowDiskGB: 10, trashLimitGB: 2 };
export const TRASH_LIMITS = [1, 2, 5, 0] as const;
const settingsFile = () => path.join(home(), "storage.json");

export async function storageSettings(): Promise<StorageSettings> {
  const raw = await readFile(settingsFile(), "utf8").then((t) => JSON.parse(t) as Partial<StorageSettings>, () => ({}) as Partial<StorageSettings>);
  const s = { ...STORAGE_DEFAULTS };
  if (typeof raw.auto === "boolean") s.auto = raw.auto;
  if (typeof raw.lowDisk === "boolean") s.lowDisk = raw.lowDisk;
  if (typeof raw.lowDiskGB === "number" && raw.lowDiskGB >= 1 && raw.lowDiskGB <= 500) s.lowDiskGB = raw.lowDiskGB;
  if (typeof raw.trashLimitGB === "number" && (TRASH_LIMITS as readonly number[]).includes(raw.trashLimitGB)) s.trashLimitGB = raw.trashLimitGB;
  if (raw.last && typeof raw.last.at === "number" && typeof raw.last.freed === "number") s.last = { at: raw.last.at, freed: raw.last.freed };
  return s;
}

/** Only the known fields, each checked; anything else is left as it was. */
export async function setStorageSettings(patch: Record<string, unknown>): Promise<StorageSettings> {
  const s = await storageSettings();
  if (typeof patch.auto === "boolean") s.auto = patch.auto;
  if (typeof patch.lowDisk === "boolean") s.lowDisk = patch.lowDisk;
  if (typeof patch.trashLimitGB === "number" && (TRASH_LIMITS as readonly number[]).includes(patch.trashLimitGB)) s.trashLimitGB = patch.trashLimitGB;
  if (patch.last && typeof patch.last === "object") {
    const l = patch.last as { at?: unknown; freed?: unknown };
    if (typeof l.at === "number" && typeof l.freed === "number") s.last = { at: l.at, freed: l.freed };
  }
  await mkdir(home(), { recursive: true });
  const { writeFile } = await import("node:fs/promises");
  const tmp = `${settingsFile()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(s, null, 2));
  await rename(tmp, settingsFile());
  return s;
}

/** Free space on the disk Friday's folder is on. Null where it can't be read. */
export async function diskSpace(at = home()): Promise<{ free: number; size: number } | null> {
  const { statfs } = await import("node:fs/promises");
  let p = path.resolve(at);
  // The folder may not be there yet: its nearest parent that is.
  while (!(await lstat(p).then(() => true, () => false)) && path.dirname(p) !== p) p = path.dirname(p);
  try {
    const s = await statfs(p);
    return { free: Number(s.bavail) * Number(s.bsize), size: Number(s.blocks) * Number(s.bsize) };
  } catch {
    return null;
  }
}

/**
 * Folders anyone can make again from what is committed: packages (`npm install`), and frameworks' and tools' caches. Only ever
 * removed when git says they are ignored, or, in the trash where a copy's git has gone, by these names alone.
 */
const DEP_DIRS = new Set(["node_modules", ".next", ".nuxt", ".turbo", ".parcel-cache", ".svelte-kit", ".vite", ".expo", "__pycache__", ".gradle", "DerivedData", ".pytest_cache", ".mypy_cache", ".ruff_cache"]);
/** Build outputs: made again by a build, so only when git says they're ignored (a folder named dist can be anyone's own). */
const BUILD_DIRS = new Set(["dist", "build", "target", ".venv", "venv"]);
export const rebuildableName = (rel: string, ignored: boolean): boolean => {
  const n = rel.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
  return DEP_DIRS.has(n) || (ignored && BUILD_DIRS.has(n));
};

/** The ignored folders in a checkout git lists at their top (`--directory`), the rebuildable ones; null when git can't say. */
async function ignoredRebuildable(dir: string): Promise<string[] | null> {
  try {
    const p = run("git", ["-C", dir, "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"], { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    p.child.stdin?.end();
    const { stdout } = await p;
    const out: string[] = [];
    for (const rel of stdout.split("\0")) {
      if (!rel.endsWith("/") || !rebuildableName(rel, true)) continue;
      const at = path.resolve(dir, rel);
      if (!at.startsWith(path.resolve(dir) + path.sep)) continue;
      out.push(at);
    }
    return out;
  } catch {
    return null;
  }
}

/** By name alone, four levels down at most, never into .git or a folder already found: for a copy in the trash, whose git is gone. */
async function namedRebuildable(dir: string, depth = 4): Promise<string[]> {
  const out: string[] = [];
  const walk = async (at: string, left: number) => {
    const entries = await readdir(at, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const sub = path.join(at, e.name);
      // A copy's node_modules link to its main checkout's, left in the trash: the link goes, never what it points to.
      if (e.isSymbolicLink() && DEP_DIRS.has(e.name)) {
        out.push(sub);
        continue;
      }
      if (!e.isDirectory() || e.name === ".git") continue;
      if (DEP_DIRS.has(e.name)) out.push(sub);
      // A Rust build or a Python environment, only when what it belongs to says so.
      else if (e.name === "target" && (await lstat(path.join(at, "Cargo.toml")).then(() => true, () => false))) out.push(sub);
      else if ((e.name === ".venv" || e.name === "venv") && (await lstat(path.join(sub, "pyvenv.cfg")).then(() => true, () => false))) out.push(sub);
      else if (left > 1) await walk(sub, left - 1);
    }
  };
  await walk(dir, depth);
  return out;
}

/** What in a folder can be made again: git's word where it has one, else by name. Never a link (a copy's node_modules may be one). */
export async function rebuildableIn(dir: string): Promise<string[]> {
  const found = (await ignoredRebuildable(dir)) ?? (await namedRebuildable(dir));
  const real: string[] = [];
  for (const p of found) if ((await lstat(p).catch(() => null))?.isDirectory()) real.push(p);
  return real;
}

/** Removes them; what they took, by du. */
async function dropRebuildable(paths: string[]): Promise<number> {
  if (!paths.length) return 0;
  const bytes = (await sizeOf(paths)).reduce((a, b) => a + b, 0);
  for (const p of paths) await rm(p, { recursive: true, force: true }).catch(() => undefined);
  return bytes;
}

/**
 * A copy's top-level node_modules put back as the link a new copy starts with, to its main checkout's, when that has one and the
 * lockfiles are the same: the copy works again at once, and nothing was installed twice.
 */
const LOCKS = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"];
async function relinkPackages(dir: string): Promise<boolean> {
  const link = await gitLink(dir);
  if (!link?.there) return false;
  // .git/worktrees/<name> → .git → the main checkout.
  const main = path.dirname(path.resolve(link.to, "..", ".."));
  const from = path.join(main, "node_modules");
  if (!(await lstat(from).then((s) => s.isDirectory() || s.isSymbolicLink(), () => false))) return false;
  if (await lstat(path.join(dir, "node_modules")).then(() => true, () => false)) return false;
  let same = false;
  for (const f of LOCKS) {
    const [a, b] = await Promise.all([readFile(path.join(main, f)).catch(() => null), readFile(path.join(dir, f)).catch(() => null)]);
    if (!a && !b) continue;
    // The same words, whichever line endings git checked each out with (Windows, core.autocrlf).
    const plain = (x: Buffer) => x.toString("utf8").replace(/\r\n/g, "\n");
    same = !!a && !!b && plain(a) === plain(b);
    break;
  }
  if (!same) return false;
  const { symlink } = await import("node:fs/promises");
  return symlink(from, path.join(dir, "node_modules"), "junction").then(() => true, () => false);
}

/**
 * Packages and build folders in copies nobody has used for `idleMs`: removed (their node_modules put back as a link where it can
 * be), so an idle copy keeps its files and branch but not 400 MB of installs. Never one an agent or a process is in, never a
 * parked or spare one, never anything outside the worktrees folder.
 */
export async function freePackages(o: { inUse: ReadonlySet<string>; idleMs?: number; procs?: string[] | null; /** Nobody pressed anything (a low disk). */ byItself?: boolean }): Promise<{ copies: number; bytes: number }> {
  const idle = o.idleMs ?? DAY;
  // By itself, only what is surely Friday's and surely made again: copies it made here, their packages and Rust builds, never a
  // dist or a Python environment someone may have set up by hand. Not on Windows, where what runs in a folder can't be read.
  if (o.byItself && process.platform === "win32") return { copies: 0, bytes: 0 };
  const using = [...o.inUse].map((d) => path.resolve(d));
  const procs = o.procs !== undefined ? o.procs : await processDirs();
  // Without knowing what runs where, nothing is touched (Windows says [] and only Friday's own are known there).
  if (procs === null) return { copies: 0, bytes: 0 };
  const running = procs.map((d) => path.resolve(d));
  const res = { copies: 0, bytes: 0 };
  for (const dir of await copies()) {
    // A program runs in the copy or inside it: left. One running in a folder above it (a shell in the home folder, the worktrees
    // folder itself) isn't in the copy, and with that rule one Terminal kept every copy's packages (settings-6).
    if (using.some((b) => within(dir, b) || within(b, dir)) || running.some((b) => within(dir, b)) || inSparePool(dir) || (await isSpareCopy(dir).catch(() => true))) continue;
    const link = await gitLink(dir);
    if (!link?.there) continue;
    if (o.byItself && !(await madeHere(dir))) continue;
    if (Date.now() - (await laneTouched(dir, link.to)) < idle) continue;
    const found = await ignoredRebuildable(dir);
    if (!found?.length) continue;
    const real: string[] = [];
    for (const p of found) {
      if (!(await lstat(p).catch(() => null))?.isDirectory()) continue;
      const cargo = path.basename(p) === "target" && (await lstat(path.join(path.dirname(p), "Cargo.toml")).then(() => true, () => false));
      if (!o.byItself || DEP_DIRS.has(path.basename(p)) || cargo) real.push(p);
    }
    if (!real.length) continue;
    res.bytes += await dropRebuildable(real);
    res.copies++;
    if (real.some((p) => p === path.join(dir, "node_modules"))) await relinkPackages(dir).catch(() => false);
  }
  return res;
}

/** What freePackages would remove now, for Settings › Storage: the same copies, the same rule. */
async function packagesFreeable(inUse: ReadonlySet<string>, idleMs = DAY): Promise<{ copies: number; bytes: number }> {
  const using = [...inUse].map((d) => path.resolve(d));
  const res = { copies: 0, bytes: 0 };
  for (const dir of await copies()) {
    if (using.some((b) => within(dir, b) || within(b, dir)) || inSparePool(dir)) continue;
    const link = await gitLink(dir);
    if (!link?.there) continue;
    if (Date.now() - (await laneTouched(dir, link.to)) < idleMs) continue;
    const found = (await ignoredRebuildable(dir)) ?? [];
    const real: string[] = [];
    for (const p of found) if ((await lstat(p).catch(() => null))?.isDirectory()) real.push(p);
    if (!real.length) continue;
    res.copies++;
    res.bytes += (await sizeOf(real)).reduce((a, b) => a + b, 0);
  }
  return res;
}

/** The trash's copies, each without what can be made again: what is in the trash is there for its uncommitted files. */
export async function stripTrash(): Promise<number> {
  let freed = 0;
  for (const name of await readdir(copiesTrash()).catch(() => [] as string[])) freed += await dropRebuildable(await namedRebuildable(path.join(copiesTrash(), name)));
  return freed;
}
async function trashRebuildable(): Promise<number> {
  const found: string[] = [];
  for (const name of await readdir(copiesTrash()).catch(() => [] as string[])) found.push(...(await namedRebuildable(path.join(copiesTrash(), name))));
  return found.length ? (await sizeOf(found)).reduce((a, b) => a + b, 0) : 0;
}

/**
 * The trash held to its limit: the oldest copies out first, never one put there in the last `minAgeMs` (a day), and only copies
 * whose work was saved on a ref as they went in (retireCopy says so in the name), so nothing is lost with them. Everything else in
 * the trash, a made project, a conversation, a skill, a backdrop or a copy from before this, has its whole week whatever the size,
 * and one whose date can't be read is left (review before 0.4.23, 2026-12-21: the limit took those too, dateless ones first).
 */
export async function trimTrash(limitBytes: number, minAgeMs = DAY): Promise<number> {
  if (!(limitBytes > 0)) return 0;
  const items: { at: string; when: number }[] = [];
  for (const name of await readdir(copiesTrash()).catch(() => [] as string[])) {
    if (!/-saved-\d{13}$/.test(name)) continue;
    const at = path.join(copiesTrash(), name);
    const when = await trashedAt(at);
    if (when && Date.now() - when >= minAgeMs) items.push({ at, when });
  }
  if (!items.length) return 0;
  items.sort((x, y) => x.when - y.when);
  let total = (await sizeOf([trashRoot()]))[0]!;
  let freed = 0;
  for (const it of items) {
    if (total <= limitBytes) break;
    const [size] = await sizeOf([it.at]);
    if (!(await rm(it.at, { recursive: true, force: true }).then(() => true, () => false))) continue;
    total -= size ?? 0;
    freed += size ?? 0;
  }
  return freed;
}

/** The desktop app's update download (desktop-update.ts), and whether the updater is using it now. Absent elsewhere. */
let updates: { dir: string; busy: () => boolean } | null = null;
export function setUpdateCache(u: { dir: string; busy: () => boolean }): void {
  updates = u;
}
/** The download kept after an update installed: `pending` always (a second copy of it), the base zip too when `all`. */
const updateFiles = (all: boolean) => (updates ? [path.join(updates.dir, "pending"), ...(all ? [path.join(updates.dir, "update.zip")] : [])] : []);
async function clearUpdate(all: boolean): Promise<number> {
  if (!updates || updates.busy()) return 0;
  return dropRebuildable(updateFiles(all));
}

/** The folder caches kept per folder (a snapshot's index, a repo's notes), by the hash of the folder they are for. */
const indexDir = () => path.join(home(), "snapshot-index");
const notesDir = () => path.join(home(), "repo-ways");
const hash16 = async (p: string) => (await import("node:crypto")).createHash("sha1").update(p).digest("hex").slice(0, 16);

/**
 * Cache files of folders nothing here uses any more: every spelling of every folder a session names, an agent works in, a copy
 * or a made project is, hashed as git.ts and repo-ways.ts hash them; a file for none of those, a day untouched, is stale. Two
 * weeks untouched is stale whatever it is for. `referenced` null: only the age rule.
 */
async function staleCaches(referenced: ReadonlySet<string> | null, inUse: ReadonlySet<string>): Promise<{ at: string; size: number }[]> {
  const { realpathSync } = await import("node:fs");
  const live = new Set<string>();
  if (referenced) {
    const roots = [...referenced, ...inUse, ...(await copies()), ...(await readdir(projectsRoot()).catch(() => [] as string[])).map((n) => path.join(projectsRoot(), n))];
    for (const r of roots) {
      const spellings = new Set([r, path.resolve(r)]);
      try {
        spellings.add(realpathSync.native(r));
      } catch {
        // Gone: its cache is stale too.
      }
      for (const s of spellings) live.add(await hash16(s));
    }
  }
  const out: { at: string; size: number }[] = [];
  for (const dir of [indexDir(), notesDir()])
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const m = /^([0-9a-f]{16})/.exec(name);
      if (!m) continue;
      const at = path.join(dir, name);
      const st = await stat(at).catch(() => null);
      if (!st) continue;
      const age = Date.now() - st.mtimeMs;
      if (age > 14 * DAY || (referenced && age > DAY && !live.has(m[1]!))) out.push({ at, size: st.size });
    }
  return out;
}

/** The folder caches: the stale ones (all false), or all of them but those written in the last ten minutes (a snapshot under way). */
export async function clearCaches(o: { referenced: ReadonlySet<string> | null; inUse: ReadonlySet<string>; all: boolean }): Promise<number> {
  let files: string[];
  if (o.all) {
    files = [];
    for (const dir of [indexDir(), notesDir()])
      for (const name of await readdir(dir).catch(() => [] as string[])) {
        const at = path.join(dir, name);
        const st = await stat(at).catch(() => null);
        if (st && Date.now() - st.mtimeMs > 10 * 60_000) files.push(at);
      }
  } else files = (await staleCaches(o.referenced, o.inUse)).map((f) => f.at);
  let freed = 0;
  // In batches: tens of thousands of small files, one du each would take minutes.
  for (let i = 0; i < files.length; i += 500) {
    const batch = files.slice(i, i + 500);
    freed += (await sizeOf(batch)).reduce((a, b) => a + b, 0);
    await Promise.all(batch.map((f) => rm(f, { recursive: true, force: true }).catch(() => undefined)));
  }
  return freed + (await clearUpdate(o.all));
}

/**
 * Everything that is safe to free at once (Settings › Storage's one button): the clean-up, what can be made again in the trash,
 * stale folder caches, the second copy of the update download. Freed is what the disk says, since a cloned node_modules (APFS)
 * shares its blocks and du counts them twice.
 */
export async function freeAll(o: Parameters<typeof tidy>[0]): Promise<{ freed: number }> {
  const before = await diskSpace();
  await tidy(o);
  await stripTrash();
  await clearCaches({ referenced: o.referenced, inUse: o.inUse, all: false });
  const after = await diskSpace();
  return { freed: before && after ? Math.max(0, after.free - before.free) : 0 };
}

let lowDiskAt = 0;
/**
 * A low disk, as the settings say (on, under 10 GB): a clean-up at once, packages in copies idle a day freed, the folder caches
 * cleared, the trash down to its limit (or 1 GB when it has none), at most once an hour. Returns null when the disk isn't low.
 */
export async function lowDisk(o: Parameters<typeof tidy>[0], now = Date.now()): Promise<{ freed: number } | null> {
  const s = await storageSettings();
  if (!s.lowDisk || now - lowDiskAt < 60 * 60_000) return null;
  const before = await diskSpace();
  if (!before || before.free >= s.lowDiskGB * 1024 ** 3) return null;
  lowDiskAt = now;
  await tidy(o);
  await stripTrash();
  await freePackages({ inUse: o.inUse, idleMs: DAY, byItself: true });
  await clearCaches({ referenced: o.referenced, inUse: o.inUse, all: true });
  await trimTrash((s.trashLimitGB || 1) * 1024 ** 3);
  const after = await diskSpace();
  const freed = after ? Math.max(0, after.free - before.free) : 0;
  await setStorageSettings({ last: { at: now, freed } }).catch(() => undefined);
  return { freed };
}
/** Tests: the hour between low-disk clean-ups starts again. */
export const resetLowDisk = (): void => void (lowDiskAt = 0);
