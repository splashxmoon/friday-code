// Storage v2 (runner/storage.ts; Arun, 2026-12-20: "friday uses up so much disk space when left unchecked"): what can be made again
// leaves a copy as it goes to the trash and leaves the trash; idle copies' packages are freed and node_modules linked back; the
// trash holds to its limit but never what went in today; folder caches no folder uses go; the settings take only what they know;
// a low disk cleans up at once, hourly at most. All in a home of its own.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const home = mkdtempSync(path.join(tmpdir(), "friday-storage-v2-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.FRIDAY_HOME = path.join(home, ".friday");
process.env.FRIDAY_WORKTREES = path.join(home, ".friday", "worktrees");
process.env.CLAUDE_CONFIG_DIR = path.join(home, ".claude");
const s = await import("../src/runner/storage.js");
const { addWorktree, markMadeHere } = await import("../src/runner/git.js");
test.after(() => rmSync(home, { recursive: true, force: true }));

const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const DAY = 86_400_000;
const ago = (p: string, ms: number) => existsSync(p) && utimesSync(p, (Date.now() - ms) / 1000, (Date.now() - ms) / 1000);
const fill = (dir: string, kb = 64) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "blob.bin"), Buffer.alloc(kb * 1024, 1));
};

async function repoWithCopy(name: string) {
  const repo = path.join(home, "code", name);
  mkdirSync(repo, { recursive: true });
  writeFileSync(path.join(repo, ".gitignore"), "node_modules/\ndist/\n");
  writeFileSync(path.join(repo, "package-lock.json"), '{"lockfileVersion":3}\n');
  writeFileSync(path.join(repo, "a.txt"), "a\n");
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
  fill(path.join(repo, "node_modules", "left-pad"));
  const copy = (await addWorktree(repo, name)).path;
  await markMadeHere(copy);
  // A new copy's node_modules is a link to the main checkout's (workspaces.ts); a clone or an install makes it a folder of its own.
  const nm = path.join(copy, "node_modules");
  if (existsSync(nm) && lstatSync(nm).isSymbolicLink()) unlinkSync(nm);
  return { repo, copy };
}
/** A copy nobody has touched for `ms`: its folder and git's record of it. */
const idleFor = (copy: string, ms: number) => {
  const gd = git(copy, "rev-parse", "--absolute-git-dir");
  for (const p of [copy, path.join(gd, "HEAD"), path.join(gd, "logs", "HEAD")]) ago(p, ms);
};

test("names: packages always, build outputs only when git says they're ignored, any slash", () => {
  assert.equal(s.rebuildableName("node_modules/", false), true);
  assert.equal(s.rebuildableName("packages\\web\\node_modules\\", false), true, "a Windows path");
  assert.equal(s.rebuildableName("apps/site/.next/", false), true);
  assert.equal(s.rebuildableName("dist/", false), false, "a folder named dist can be anyone's");
  assert.equal(s.rebuildableName("dist/", true), true);
  assert.equal(s.rebuildableName("src/", true), false);
});

test("a copy going to the trash leaves its packages behind, keeps its uncommitted work", async () => {
  const { copy } = await repoWithCopy("trashy");
  fill(path.join(copy, "node_modules", "react"));
  fill(path.join(copy, "dist"));
  writeFileSync(path.join(copy, "wip.txt"), "unsaved\n");
  assert.equal(await s.retireCopy(copy), "trashed");
  const trash = path.join(process.env.FRIDAY_HOME!, "trash", "copies");
  const kept = readdirSync(trash).find((n) => n.startsWith(path.basename(copy)))!;
  assert.ok(existsSync(path.join(trash, kept, "wip.txt")), "the work is there");
  assert.equal(existsSync(path.join(trash, kept, "node_modules")), false, "packages are not");
  assert.equal(existsSync(path.join(trash, kept, "dist")), false, "nor an ignored build");
});

test("the trash's older copies lose packages by name; a dist, or a target with no Cargo.toml, stays", async () => {
  const at = path.join(process.env.FRIDAY_HOME!, "trash", "copies", `old-1234abcd-${Date.now() - 2 * DAY}`);
  fill(path.join(at, "node_modules", "x"));
  fill(path.join(at, "web", ".next"));
  fill(path.join(at, "crate", "target"));
  writeFileSync(path.join(at, "crate", "Cargo.toml"), "[package]\n");
  fill(path.join(at, "other", "target"));
  fill(path.join(at, "dist"));
  fill(path.join(at, ".git", "node_modules"));
  writeFileSync(path.join(at, "mine.txt"), "x\n");
  const freed = await s.stripTrash();
  assert.ok(freed > 0);
  for (const gone of ["node_modules", "web/.next", "crate/target"]) assert.equal(existsSync(path.join(at, gone)), false, gone);
  for (const stays of ["other/target", "dist", ".git/node_modules", "mine.txt"]) assert.ok(existsSync(path.join(at, stays)), stays);
});

test("idle copies' packages go and node_modules links back; a busy or recent copy is left alone", async () => {
  const idle = await repoWithCopy("idle");
  fill(path.join(idle.copy, "node_modules", "react"));
  fill(path.join(idle.copy, "dist"));
  writeFileSync(path.join(idle.copy, "wip.txt"), "uncommitted, kept\n");
  idleFor(idle.copy, 3 * DAY);
  // As git on Windows checks a copy out: the same lockfile with the other line endings.
  writeFileSync(path.join(idle.copy, "package-lock.json"), '{"lockfileVersion":3}\r\n');
  idleFor(idle.copy, 3 * DAY);
  const busy = await repoWithCopy("busy");
  fill(path.join(busy.copy, "node_modules", "react"));
  idleFor(busy.copy, 3 * DAY);
  const recent = await repoWithCopy("recent");
  fill(path.join(recent.copy, "node_modules", "react"));
  const r = await s.freePackages({ inUse: new Set([busy.copy]), procs: [] });
  assert.equal(r.copies, 1);
  assert.ok(r.bytes > 0);
  const nm = path.join(idle.copy, "node_modules");
  assert.ok(lstatSync(nm).isSymbolicLink(), "linked back to the main checkout's");
  assert.equal(existsSync(path.join(nm, "left-pad", "blob.bin")), true, "and it reads through");
  assert.equal(existsSync(path.join(idle.copy, "dist")), false);
  assert.ok(existsSync(path.join(idle.copy, "wip.txt")), "the copy's own files stay");
  assert.ok(existsSync(path.join(busy.copy, "node_modules", "react")), "an agent's copy is untouched");
  assert.ok(existsSync(path.join(idle.repo, "node_modules", "left-pad")), "the main checkout's packages are never touched");
  assert.ok(existsSync(path.join(recent.copy, "node_modules", "react")), "a copy used today is untouched");
  // Unknown processes: nothing at all.
  const again = await s.freePackages({ inUse: new Set(), procs: null });
  assert.deepEqual(again, { copies: 0, bytes: 0 });
});

test("a program running above a copy (a shell in the home folder) doesn't keep its packages; one inside it does (settings-6)", async () => {
  const above = await repoWithCopy("above");
  fill(path.join(above.copy, "node_modules", "react"));
  idleFor(above.copy, 3 * DAY);
  const inside = await repoWithCopy("inside");
  fill(path.join(inside.copy, "node_modules", "react"));
  idleFor(inside.copy, 3 * DAY);
  const r = await s.freePackages({ inUse: new Set(), procs: [home, path.join(home, ".friday", "worktrees"), path.join(inside.copy, "src")] });
  assert.ok(r.copies >= 1, "the earlier test's copies may go too");
  assert.ok(lstatSync(path.join(above.copy, "node_modules")).isSymbolicLink(), "freed under a shell in the home folder");
  assert.ok(existsSync(path.join(inside.copy, "node_modules", "react")), "a program in the copy keeps it");
});

test("by itself: only copies Friday made here, only packages and Rust builds; nothing on Windows", async () => {
  const mine = await repoWithCopy("bymyself");
  fill(path.join(mine.copy, "node_modules", "react"));
  fill(path.join(mine.copy, "dist"));
  idleFor(mine.copy, 3 * DAY);
  // Made in the worktrees folder by someone else: never marked.
  const theirs = path.join(process.env.FRIDAY_WORKTREES!, "by-hand");
  git(mine.repo, "worktree", "add", "-q", "-b", "by-hand", theirs);
  fill(path.join(theirs, "node_modules", "react"));
  idleFor(theirs, 3 * DAY);
  const r = await s.freePackages({ inUse: new Set(), procs: [], byItself: true });
  if (process.platform === "win32") return assert.deepEqual(r, { copies: 0, bytes: 0 });
  assert.ok(!existsSync(path.join(mine.copy, "node_modules", "react")), "its packages go");
  assert.ok(existsSync(path.join(mine.copy, "dist", "blob.bin")), "a dist stays");
  assert.ok(existsSync(path.join(theirs, "node_modules", "react")), "a copy someone else made stays whole");
});

test("the trash holds to its limit, oldest out first, never what went in today", async () => {
  const trash = path.join(process.env.FRIDAY_HOME!, "trash");
  rmSync(trash, { recursive: true, force: true });
  const item = (name: string, ageMs: number, kind = "copies") => {
    const at = path.join(trash, kind, `${name}-${Date.now() - ageMs}`);
    fill(at, 512);
    return at;
  };
  // Never for the size: a project, a conversation, a skill, a copy whose work wasn't saved on a ref, one with no date in its name.
  const whole = [item("my-app", 6 * DAY, "projects"), item("talk", 6 * DAY, "transcripts"), item("skill", 6 * DAY, "skills"), item("old-00000009", 6 * DAY)];
  const undated = path.join(trash, "copies", "someone-saved");
  fill(undated, 512);
  ago(undated, 6 * DAY);
  const oldest = item("a-00000001-saved", 5 * DAY);
  const middle = item("b-00000002-saved", 3 * DAY);
  const today = item("c-00000003-saved", 60_000);
  const freed = await s.trimTrash(900 * 1024);
  assert.ok(freed > 0);
  assert.equal(existsSync(oldest), false);
  assert.equal(existsSync(middle), false, "still over: the next oldest");
  assert.ok(existsSync(today), "today's stays though the trash is over");
  for (const at of [...whole, undated]) assert.ok(existsSync(at), `${path.basename(at)} has its week`);
  assert.equal(await s.trimTrash(0), 0, "no limit, nothing goes");
});

test("folder caches: a used folder's stays, a gone one's goes after a day, everything after two weeks; Clear takes all but the last minutes", async () => {
  const { createHash } = await import("node:crypto");
  const h = (p: string) => createHash("sha1").update(p).digest("hex").slice(0, 16);
  const used = path.join(home, "code", "idle");
  const index = path.join(process.env.FRIDAY_HOME!, "snapshot-index");
  const notes = path.join(process.env.FRIDAY_HOME!, "repo-ways");
  mkdirSync(index, { recursive: true });
  mkdirSync(notes, { recursive: true });
  const put = (dir: string, name: string, ageMs: number) => {
    writeFileSync(path.join(dir, name), "x");
    ago(path.join(dir, name), ageMs);
    return path.join(dir, name);
  };
  const live = put(index, h(used), 3 * DAY);
  const liveNotes = put(notes, `${h(used)}.json`, 3 * DAY);
  const gone = put(index, "0123456789abcdef", 2 * DAY);
  const goneEx = put(index, "0123456789abcdef.exclude", 2 * DAY);
  const fresh = put(notes, "fedcba9876543210.json", 60 * 60_000);
  const ancient = put(notes, `${h(path.join(home, "code", "busy"))}.json`, 20 * DAY);
  await s.clearCaches({ referenced: new Set([used]), inUse: new Set(), all: false });
  assert.ok(existsSync(live) && existsSync(liveNotes), "a used folder's caches stay");
  assert.equal(existsSync(gone) || existsSync(goneEx), false, "a gone folder's go");
  assert.ok(existsSync(fresh), "one written this hour stays");
  assert.equal(existsSync(ancient), false, "two weeks unused goes whatever it is for");
  const now = put(index, "aaaaaaaaaaaaaaaa", 0);
  await s.clearCaches({ referenced: null, inUse: new Set(), all: true });
  assert.equal(existsSync(live), false, "Clear takes them all");
  assert.ok(existsSync(now), "but not one a snapshot is writing");
});

test("settings: defaults, known fields only, bad values ignored", async () => {
  assert.deepEqual(await s.storageSettings(), s.STORAGE_DEFAULTS);
  const r = await s.setStorageSettings({ auto: false, trashLimitGB: 5, lowDisk: "yes", lowDiskGB: 1, other: 1 });
  assert.equal(r.auto, false);
  assert.equal(r.trashLimitGB, 5);
  assert.equal(r.lowDisk, true, "a non-boolean is ignored");
  assert.equal(r.lowDiskGB, 10, "the threshold isn't set from the page");
  assert.equal((await s.setStorageSettings({ trashLimitGB: 3 })).trashLimitGB, 5, "only the offered limits");
  await s.setStorageSettings({ auto: true, trashLimitGB: 2 });
});

test("a low disk cleans up at once and says so, hourly at most; off does nothing; measure says it all", async () => {
  const args = { inUse: new Set<string>(), referenced: new Set<string>(), liveSids: null, quiet: null, since: Date.now() };
  const file = path.join(process.env.FRIDAY_HOME!, "storage.json");
  writeFileSync(file, JSON.stringify({ ...s.STORAGE_DEFAULTS, lowDisk: false, lowDiskGB: 500 }));
  s.resetLowDisk();
  assert.equal(await s.lowDisk(args), null, "off");
  const disk = await s.diskSpace();
  assert.ok(disk && disk.free > 0 && disk.size >= disk.free);
  // Low for any disk with under 500 GB free.
  writeFileSync(file, JSON.stringify({ ...s.STORAGE_DEFAULTS, lowDiskGB: 500 }));
  if (disk!.free < 500 * 1024 ** 3) {
    const r = await s.lowDisk(args);
    assert.ok(r && r.freed >= 0);
    assert.ok((await s.storageSettings()).last, "what it freed is kept for the page");
    assert.equal(await s.lowDisk(args), null, "not again within the hour");
  }
  writeFileSync(file, JSON.stringify(s.STORAGE_DEFAULTS));
  const m = await s.measure(new Set(), new Set());
  assert.ok(m.disk && m.disk.free > 0);
  assert.deepEqual(m.settings.trashLimitGB, 2);
  assert.ok(typeof m.can === "number" && m.packages && typeof m.packages.bytes === "number");
  for (const id of ["notes", "update", "projects"]) assert.ok(m.piles.some((p) => p.id === id), id);
});
