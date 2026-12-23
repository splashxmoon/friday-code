import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { commitAll, stageFiles } from "../src/runner/git.js";
import { commitStaged, continueOf, flowStatusOf } from "../src/runner/git-flow.js";

/** A folder git stopped mid-merge (the 2026-12-22 desktop pass): nothing commits the clash marks, and nothing throws the merge away. */
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=Sam", "-c", "user.email=sam@example.test", ...a], { cwd, encoding: "utf8", stdio: "pipe" }).trim();

async function clashing(t: test.TestContext): Promise<string> {
  const r = await mkdtemp(path.join(tmpdir(), "friday-midmerge-"));
  t.after(() => rm(r, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  git(r, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.email", "sam@example.test"], ["user.name", "Sam"], ["core.autocrlf", "false"]] as const) git(r, "config", k, v);
  const readme = path.join(r, "README.md");
  await writeFile(readme, "# Notes\n");
  git(r, "add", "-A");
  git(r, "commit", "-qm", "First");
  git(r, "switch", "-qc", "other");
  await writeFile(readme, "# Theirs\n");
  git(r, "commit", "-qam", "Theirs");
  git(r, "switch", "-q", "main");
  await writeFile(readme, "# Ours\n");
  git(r, "commit", "-qam", "Ours");
  assert.throws(() => git(r, "merge", "other"));
  return r;
}

test("a commit during an unfinished merge is refused, and the merge is still there to finish", async (t) => {
  const r = await clashing(t);
  const was = git(r, "rev-parse", "HEAD");
  await assert.rejects(commitAll(r, "Ship it"), /merge of other isn't finished/);
  await assert.rejects(commitAll(r, "Ship it", undefined, ["README.md"]), /merge of other isn't finished/);
  assert.equal(git(r, "rev-parse", "HEAD"), was);
  assert.equal((await flowStatusOf(r)).midway?.kind, "merge");
  assert.equal(git(r, "status", "--porcelain"), "UU README.md");
});

test("a clash left by a stash coming back is not committed either", async (t) => {
  const r = await clashing(t);
  git(r, "merge", "--abort");
  await writeFile(path.join(r, "README.md"), "# Stashed\n");
  git(r, "stash", "-q");
  await writeFile(path.join(r, "README.md"), "# Moved on\n");
  git(r, "commit", "-qam", "Moved on");
  assert.throws(() => git(r, "stash", "pop", "-q"));
  await assert.rejects(commitAll(r, "Ship it"), /README\.md still clashes/);
  assert.equal(git(r, "status", "--porcelain"), "UU README.md");
});

test("Mark resolved, Continue and a staged commit all stop at a file that still holds the clash marks", async (t) => {
  const r = await clashing(t);
  await assert.rejects(stageFiles(r, ["README.md"]), /README\.md still has both sides of the clash in it/);
  assert.equal(git(r, "status", "--porcelain"), "UU README.md");
  // Staged past Friday, in a terminal or by an agent: Continue looks for itself.
  git(r, "add", "README.md");
  await assert.rejects(continueOf(r), /README\.md still has both sides of the clash in it/);
  await assert.rejects(commitStaged(r, "Merge"), /README\.md still has both sides of the clash in it/);
  assert.equal((await flowStatusOf(r)).midway?.kind, "merge");
  // Settled, it goes through; seven = under a heading is a heading, not a clash.
  await writeFile(path.join(r, "README.md"), "Notes\n=======\nBoth\n");
  await stageFiles(r, ["README.md"]);
  await continueOf(r);
  assert.equal(git(r, "rev-list", "--parents", "-n1", "HEAD").split(" ").length, 3);
  assert.match(await readFile(path.join(r, "README.md"), "utf8"), /Both/);
});
