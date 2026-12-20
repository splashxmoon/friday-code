import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { packWork, unpackWork } from "../src/runner/move.js";
import { packRepo, seedRepo } from "../src/runner/repo-seed.js";

const g = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();

const rig = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "friday-seed-"));
  const origin = path.join(dir, "edge.git");
  g(dir, "init", "-q", "--bare", "-b", "main", origin);
  const mac = path.join(dir, "mac", "edge");
  g(dir, "clone", "-q", origin, mac);
  writeFileSync(path.join(mac, "a.txt"), "one\n");
  g(mac, "add", "-A");
  g(mac, "commit", "-qm", "one");
  g(mac, "push", "-q", "origin", "HEAD:main");
  writeFileSync(path.join(mac, "b.txt"), "two\n");
  g(mac, "add", "-A");
  g(mac, "commit", "-qm", "two, not pushed");
  return { dir, origin, mac, box: path.join(dir, "box") };
};

/** A test's temporary folder, cleared; one Windows still holds open (EBUSY) is left for the system to tidy, never a failure. */
function clear(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EBUSY" && (e as NodeJS.ErrnoException).code !== "EPERM") throw e;
  }
}

test("a repo sent whole: a clone there at the same commit, origin the repo's own URL, and a move lands in it with no GitHub", async () => {
  const r = rig();
  try {
    const pack = await packRepo(r.mac);
    assert.equal(pack.name, "edge");
    assert.equal(pack.branch, "main");
    const made = await seedRepo(pack, r.box);
    assert.equal(made.reused, false);
    assert.equal(made.path, path.join(r.box, "edge"));
    assert.equal(g(made.path, "rev-parse", "HEAD"), g(r.mac, "rev-parse", "HEAD"));
    assert.equal(g(made.path, "remote", "get-url", "origin"), r.origin);
    // The thread's work, uncommitted on the Mac, carried over as a move is, into the seeded clone.
    writeFileSync(path.join(r.mac, "c.txt"), "work\n");
    const moved = await unpackWork(made.path, await packWork(r.mac), "codex");
    assert.equal(readFileSync(path.join(moved.path, "c.txt"), "utf8").replace(/\r\n/g, "\n"), "work\n");
    // Sent again: the clone there is brought up to date, not made twice.
    const again = await seedRepo(await packRepo(r.mac), r.box);
    assert.equal(again.reused, true);
  } finally {
    clear(r.dir);
  }
});

test("a repo too big to send, or a folder there that is another repo, says so", async () => {
  const r = rig();
  try {
    await assert.rejects(packRepo(r.mac, 10), /more than the 0 MB/);
    const other = path.join(r.box, "edge");
    execFileSync("mkdir", ["-p", other]);
    g(other, "init", "-q");
    g(other, "remote", "add", "origin", "https://github.com/someone/else.git");
    await assert.rejects(seedRepo(await packRepo(r.mac), r.box), /isn't a clone of/);
  } finally {
    clear(r.dir);
  }
});
