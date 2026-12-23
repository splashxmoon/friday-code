// What makes a Bring together land or say why, against real repositories (2026-12-22, the long-runs findings): a file the merged
// commit brings that the opener's folder already has with the same content is cleared before the fast-forward, one that differs is
// named and left alone; a git call that finds the index locked is tried again; a thread whose folder is gone counts as in, one whose
// git can't be read does not.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const scratch = await mkdtemp(path.join(tmpdir(), "friday-land-test-"));
process.env.FRIDAY_WORKTREES = path.join(scratch, "worktrees");
const { clearSame, workIn } = await import("../src/thread-combine.js");
const { git, isIndexLock } = await import("../src/runner/git-exec.js");
after(() => rm(scratch, { recursive: true, force: true, maxRetries: 5 }));

const g = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
let n = 0;
async function repo() {
  const dir = path.join(scratch, `repo-${++n}`);
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  g(dir, "config", "user.email", "t@x");
  g(dir, "config", "user.name", "T");
  g(dir, "config", "core.autocrlf", "false");
  await writeFile(path.join(dir, "a.js"), "export const a = 1;\n");
  g(dir, "add", "-A");
  g(dir, "commit", "-qm", "start");
  return dir;
}
/** The merged commit off `base`, as Bring together's own copy makes it: on a side branch, the opener's folder left where it was. */
async function merged(dir: string, files: Record<string, string>) {
  const base = g(dir, "rev-parse", "HEAD");
  const wt = path.join(scratch, `wt-${n}`);
  g(dir, "worktree", "add", "-q", "--detach", wt, base);
  for (const [f, text] of Object.entries(files)) await writeFile(path.join(wt, f), text);
  g(wt, "add", "-A");
  g(wt, "commit", "-qm", "threads");
  return { base, sha: g(wt, "rev-parse", "HEAD") };
}

test("a file the threads bring that is already here, the same, is cleared so the commit goes on; one that differs is named", async () => {
  const dir = await repo();
  const { base, sha } = await merged(dir, { "first.js": "export const first = 1;\n", "a.js": "export const a = 2;\n" });
  // The opener's agent did First's task itself (untracked) and the same change to a.js (tracked, modified).
  await writeFile(path.join(dir, "first.js"), "export const first = 1;\n");
  await writeFile(path.join(dir, "a.js"), "export const a = 2;\n");
  assert.throws(() => g(dir, "merge", "-q", "--ff-only", sha), "git alone refuses it");
  await clearSame(dir, base, sha);
  g(dir, "merge", "-q", "--ff-only", sha);
  assert.equal(g(dir, "rev-parse", "HEAD"), sha);
  assert.equal(g(dir, "status", "--porcelain"), "");
  assert.equal(await readFile(path.join(dir, "first.js"), "utf8"), "export const first = 1;\n");

  const dir2 = await repo();
  const two = await merged(dir2, { "first.js": "export const first = 1;\n" });
  await writeFile(path.join(dir2, "first.js"), "export const first = 'mine';\n");
  await assert.rejects(clearSame(dir2, two.base, two.sha), /first\.js has changes in your folder that differ/);
  assert.equal(await readFile(path.join(dir2, "first.js"), "utf8"), "export const first = 'mine';\n", "never overwritten");
});

test("a git call that finds the index locked is tried again; other failures are not", async () => {
  const dir = await repo();
  const lock = path.join(dir, ".git", "index.lock");
  await writeFile(lock, "");
  setTimeout(() => void rm(lock, { force: true }), 300);
  await writeFile(path.join(dir, "b.js"), "b\n");
  await git(dir, ["add", "b.js"]);
  assert.match(g(dir, "status", "--porcelain"), /^A {2}b\.js/m);
  assert.ok(isIndexLock("fatal: Unable to create '/x/.git/index.lock': File exists."));
  const t0 = Date.now();
  await assert.rejects(git(dir, ["rev-parse", "--verify", "nope"]));
  assert.ok(Date.now() - t0 < 1000, "no waits for an error that isn't a lock");
});

test("a thread's folder gone counts as in; one there whose git can't be read is not", async () => {
  const dir = await repo();
  assert.deepEqual(await workIn(path.join(scratch, "gone"), dir), { in: true });
  const plain = path.join(scratch, "not-a-repo");
  execFileSync("mkdir", ["-p", plain]);
  // Under the scratch folder, which is no repository: git can't read it.
  const r = await workIn(plain, dir);
  if (existsSync(path.join(scratch, ".git"))) return;
  assert.equal(r.in, false);
  assert.match(r.why ?? "", /couldn't be read/);
});
