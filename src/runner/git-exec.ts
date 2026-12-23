import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * One plain git call for code that runs git in a folder it owns (thread-combine.ts, the app's own checks): never through a shell,
 * no prompts, git's messages in English, merges and commits without an editor.
 */

const QUICK = 30_000;

function gitEnv(): NodeJS.ProcessEnv {
  // GIT_OPTIONAL_LOCKS=0: a `git status` that only reads must not take the copy's index.lock to save its refreshed index, or a
  // `git add`/`git commit` in the same copy at the same moment (Bring together beside a look at the threads) dies on "index.lock: File exists".
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_MESSAGES: "C", GIT_EDITOR: "true", GIT_MERGE_AUTOEDIT: "no", GIT_OPTIONAL_LOCKS: "0" };
  delete env.LANGUAGE;
  return env;
}

/** Another git in the same copy held its index for a moment (a person's own git, their editor's, a coding tool's). */
export const isIndexLock = (msg: string): boolean => /index\.lock'?:? File exists|Unable to create '[^']*index\.lock'/i.test(msg);

/** Waits between tries when the index was locked: about 2 s in all. */
const LOCK_WAITS = [150, 350, 600, 900];

function once(cwd: string, args: string[], o: { ok?: number[]; timeout?: number; env?: Record<string, string> }): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, timeout: o.timeout ?? QUICK, maxBuffer: 64 * 1024 * 1024, env: o.env ? { ...gitEnv(), ...o.env } : gitEnv(), windowsHide: true, encoding: "utf8" }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const e = err as NodeJS.ErrnoException & { code?: number | string };
      if (typeof e.code === "number" && o.ok?.includes(e.code)) return resolve(stdout);
      if (e.code === "ENOENT") return reject(new Error("Git isn't installed on this computer."));
      reject(Object.assign(new Error(`${stderr}\n${stdout}`.trim().split("\n").filter(Boolean).slice(-4).join(" ") || e.message), { code: e.code, lock: isIndexLock(stderr) }));
    });
  });
}

/** The rev-parse questions that only ask where a folder's repository is: the same answer for a while, kept (whereOf). */
const WHERE = new Set(["--show-toplevel", "--absolute-git-dir", "--git-common-dir", "--git-dir", "--path-format=absolute"]);
const isWhere = (args: readonly string[]): boolean => args[0] === "rev-parse" && args.length > 1 && args.slice(1).every((a) => WHERE.has(a));
const WHERE_MS = 30_000;
const MOVES_WHERE = new Set(["init", "clone", "worktree"]);
const where = new Map<string, { out: string; at: number }>();
/**
 * Where a folder's repository is, its top, git dir or common dir, kept for 30 s once git has said it, and only while what it named
 * is still there. A group of 64 linked threads asked these about a thousand times (2026-12-22, 3,533 rev-parse of 10,232 git
 * processes). Any other call runs as it is.
 */
export async function whereOf(cwd: string, args: readonly string[], run: () => Promise<string>): Promise<string> {
  if (!isWhere(args)) {
    // What can move a folder's repository (a new one made, a copy added or taken away): nothing kept is trusted after it.
    if (MOVES_WHERE.has(args.find((a) => !a.startsWith("-")) ?? "")) where.clear();
    return run();
  }
  const k = `${cwd}\0${args.join(" ")}`;
  const had = where.get(k);
  const first = (out: string) => out.trim().split("\n")[0] ?? "";
  if (had && Date.now() - had.at < WHERE_MS && existsSync(path.resolve(cwd, first(had.out)))) return had.out;
  const out = await run();
  if (first(out)) {
    where.delete(k);
    where.set(k, { out, at: Date.now() });
    if (where.size > 2000) where.delete(where.keys().next().value!);
  }
  return out;
}

/** One git call, never through a shell: stdout, or an Error with git's own last words. A call that found the index locked is tried again over about 2 s. */
export async function git(cwd: string, args: string[], o: { ok?: number[]; timeout?: number; /** Added to git's own (GIT_INDEX_FILE for a throwaway index). */ env?: Record<string, string> } = {}): Promise<string> {
  if (!o.env) return whereOf(cwd, args, () => git(cwd, args, { ...o, env: {} }));
  for (let i = 0; ; i++) {
    try {
      return await once(cwd, args, o);
    } catch (e) {
      if (!(e as { lock?: boolean }).lock || i >= LOCK_WAITS.length) throw e;
      await new Promise((r) => setTimeout(r, LOCK_WAITS[i]));
    }
  }
}
