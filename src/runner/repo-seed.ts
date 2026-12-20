import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gitCall, NO_PROMPT, toplevel } from "./git.js";
import { canonicalUrl, parseRepo } from "./repo.js";
import { defaultCloneRoot, describe, type FolderInfo } from "./workspace.js";

/**
 * A repo sent from one of your computers to another that has no copy of it, so the other never needs GitHub to get it (Arun,
 * 2026-12-19: a thread for box-node couldn't clone his private repo there, "Write access to repository not granted"; "we have the
 * current machine sends the repo and fallback as the sign in on the box"). Pack, here: the history of the branch the folder is on,
 * as a git bundle. Seed, there: a clone made from that bundle, its origin set to the repo's own URL, in the folder a clone from
 * GitHub would have gone to. The work itself still goes as a move does (move.ts); this is only the copy it lands in.
 */

/**
 * Past this the repo is cloned from GitHub instead. Sent as base64 in one message, it has to fit the linked computer's socket
 * (ws's 100 MB a message, host.ts): 64 MB comes to about 85.
 */
export const SEED_MAX_BYTES = 64 * 1024 * 1024;

export interface RepoPack {
  bundle: string;
  head: string;
  branch: string;
  remote: string;
  name: string;
  bytes: number;
}

function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv, timeout = 300_000): Promise<string> {
  const call = gitCall(args, env);
  return new Promise((resolve, reject) =>
    execFile("git", call.args, { cwd, env: call.env, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (e, out, err) => (e ? reject(new Error(String(err).trim() || e.message)) : resolve(String(out)))),
  );
}

const exists = (p: string) => stat(p).then(() => true, () => false);

/** The repo the folder is in, packed whole for a computer that has none of it: HEAD's history, under its branch name. */
export async function packRepo(cwd: string, max = SEED_MAX_BYTES): Promise<RepoPack> {
  const root = await toplevel(cwd);
  const head = (await git(root, ["rev-parse", "HEAD"])).trim();
  const branch = (await git(root, ["symbolic-ref", "-q", "--short", "HEAD"]).catch(() => "")).trim();
  const remote = (await git(root, ["remote", "get-url", "origin"]).catch(() => "")).trim();
  // A worktree's folder is named for the worktree, not the repo: the repo's name from its remote when it has one.
  const name = parseRepo(remote)?.name || path.basename((await git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).catch(() => "")).trim().replace(/[\\/]\.git[\\/]?$/, "")) || path.basename(root);
  const file = path.join(tmpdir(), `friday-seed-${randomUUID().slice(0, 8)}.bundle`);
  const ref = `refs/heads/${branch || "friday-seed"}`;
  const tmp = branch ? "" : ref;
  try {
    if (tmp) await git(root, ["update-ref", tmp, head]);
    await git(root, ["bundle", "create", "-q", file, ref]);
    const bytes = (await stat(file)).size;
    if (bytes > max) throw new Error(`${name}'s history is ${Math.round(bytes / 1024 / 1024)} MB, more than the ${Math.round(max / 1024 / 1024)} MB Friday sends between computers`);
    return { bundle: (await readFile(file)).toString("base64"), head, branch, remote, name, bytes };
  } finally {
    if (tmp) await git(root, ["update-ref", "-d", tmp]).catch(() => {});
    await rm(file, { force: true }).catch(() => {});
  }
}

/**
 * The packed repo made into a clone here, where a clone from GitHub would have gone (~/Friday/<name>): a clone of it already there is
 * only brought up to date with the bundle. Its origin is the repo's own URL, so it pushes and fetches like any clone once this
 * computer can reach the repo.
 */
export async function seedRepo(p: Pick<RepoPack, "bundle" | "head" | "branch" | "remote" | "name">, parent = defaultCloneRoot()): Promise<FolderInfo & { reused: boolean }> {
  const name = (p.name || parseRepo(p.remote)?.name || "repo").replace(/[^\w.-]/g, "-").replace(/^\.+/, "") || "repo";
  await mkdir(parent, { recursive: true });
  const dest = path.join(parent, name);
  const file = path.join(tmpdir(), `friday-seed-${randomUUID().slice(0, 8)}.bundle`);
  await writeFile(file, Buffer.from(p.bundle, "base64"));
  try {
    const branch = p.branch || "friday-seed";
    if (await exists(dest)) {
      const info = await describe(dest);
      const same = !!info.remote && !!p.remote && canonicalUrl(parseRepo(info.remote)?.url ?? info.remote) === canonicalUrl(parseRepo(p.remote)?.url ?? p.remote);
      if (!info.isRepo || (info.remote && !same)) throw new Error(`${dest} already exists and isn't a clone of ${p.remote || name}`);
      // Its history brought in beside what it has, as origin's: nothing of the folder's own is touched.
      await git(dest, ["fetch", "-q", file, `refs/heads/${branch}:refs/remotes/origin/${branch}`], NO_PROMPT);
      return { ...(await describe(dest)), reused: true };
    }
    try {
      await git(parent, ["clone", "-q", "--branch", branch, "--", file, dest], NO_PROMPT);
      if (p.remote) await git(dest, ["remote", "set-url", "origin", p.remote]);
      else await git(dest, ["remote", "remove", "origin"]);
    } catch (e) {
      // A half-made folder would be taken for an existing clone next time.
      await rm(dest, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
    if ((await git(dest, ["rev-parse", "HEAD"])).trim() !== p.head) throw new Error("The repo didn't arrive whole.");
    return { ...(await describe(dest)), reused: false };
  } finally {
    await rm(file, { force: true }).catch(() => {});
  }
}
