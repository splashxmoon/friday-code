// tough-3: Undo on a ship in a repository with no remote reverts it here, on the branch that holds it, and never fetches or pushes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { revertHere, revertShipped } from "../src/runner/ship-host.js";

const g = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@e.x", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }).trim();
function repo(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "friday-undo-t-")));
  g(dir, "init", "-q", "-b", "main");
  // Files as they were written, whatever this computer's git makes of line endings (Windows: CRLF).
  g(dir, "config", "core.autocrlf", "false");
  writeFileSync(path.join(dir, "a.txt"), "one\n");
  g(dir, "add", "-A");
  g(dir, "commit", "-qm", "first");
  return dir;
}
const ship = (dir: string, text: string) => (writeFileSync(path.join(dir, "a.txt"), text), g(dir, "commit", "-qam", "shipped"), g(dir, "rev-parse", "HEAD"));

test("with no remote, the shipped commit is reverted in the folder that has its branch", async () => {
  const dir = repo();
  const sha = ship(dir, "two\n");
  const r = await revertShipped({ cwd: dir, sha, toMain: true, title: "Undo" });
  assert.match(r.sha ?? "", /^[0-9a-f]{40}$/);
  assert.equal(g(dir, "rev-parse", "HEAD"), r.sha);
  assert.equal(readFileSync(path.join(dir, "a.txt"), "utf8"), "one\n");
  assert.equal(g(dir, "status", "--porcelain"), "");
});

test("a commit on neither main nor the folder's branch says so; on the folder's own branch it is reverted there", async () => {
  const dir = repo();
  g(dir, "switch", "-qc", "friday/work-1a2b");
  const sha = ship(dir, "two\n");
  g(dir, "switch", "-q", "main");
  const now = await revertHere(dir, sha).catch((e: Error) => e);
  // Not on main: the branch the folder is on (main) doesn't hold it either, so it says so.
  assert.ok(now instanceof Error && /isn't on main/.test(now.message));
  g(dir, "switch", "-q", "friday/work-1a2b");
  g(dir, "switch", "-qc", "elsewhere");
  // The folder on another branch that holds it: reverted there, in the folder.
  const r = await revertHere(dir, sha);
  assert.equal(g(dir, "rev-parse", "elsewhere"), r);
  assert.equal(g(dir, "rev-parse", "friday/work-1a2b"), sha);
});

test("main checked out nowhere is moved to the revert; uncommitted changes in the folder stop it with a plain reason", async () => {
  const dir = repo();
  const sha = ship(dir, "two\n");
  g(dir, "switch", "-qc", "side");
  const r = await revertHere(dir, sha);
  assert.equal(g(dir, "rev-parse", "main"), r);
  assert.equal(g(dir, "show", "main:a.txt"), "one");
  assert.equal(g(dir, "rev-parse", "--abbrev-ref", "HEAD"), "side");
  assert.equal(g(dir, "worktree", "list").split("\n").length, 1);

  const dirty = repo();
  const s2 = ship(dirty, "two\n");
  writeFileSync(path.join(dirty, "a.txt"), "half done\n");
  await assert.rejects(revertHere(dirty, s2), /changes not committed on main/);
  assert.equal(readFileSync(path.join(dirty, "a.txt"), "utf8"), "half done\n");
});
