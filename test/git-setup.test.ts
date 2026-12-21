import assert from "node:assert/strict";
import test from "node:test";
import { gitCandidates, gitStatus, installCommand, installHow } from "../src/runner/git-setup.js";

test("Windows looks in Git for Windows' own folders after the PATH; elsewhere the PATH only", () => {
  const win = gitCandidates("win32", { LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" });
  assert.equal(win[0], "git");
  assert.ok(win.includes("C:\\Program Files\\Git\\cmd\\git.exe"));
  assert.ok(win.some((p) => p.startsWith("C:\\Users\\a\\AppData\\Local\\Programs\\Git")));
  assert.deepEqual(gitCandidates("darwin", {}), ["git"]);
});

test("installing: Apple's own installer on a Mac, winget on Windows, the package manager on Linux", () => {
  assert.equal(installCommand("darwin"), null);
  assert.deepEqual(installCommand("win32")!.slice(0, 4), ["winget", "install", "--id", "Git.Git"]);
  assert.equal(installCommand("linux")![0], "bash");
  for (const p of ["darwin", "win32", "linux"] as const) assert.ok(installHow(p).length > 10);
});

test("this computer's git reads back a version", async () => {
  const g = await gitStatus();
  assert.equal(g.ok, true);
  assert.match(g.version, /^\d+\.\d+/);
});

test("a git installed while Friday is open goes on its PATH once, so the coding tools it starts find it", async () => {
  const { onPath } = await import("../src/runner/git-setup.js");
  const env: NodeJS.ProcessEnv = { Path: "C:\\Windows\\system32;C:\\Windows" };
  assert.equal(onPath("C:\\Program Files\\Git\\cmd\\git.exe", env, "win32"), true);
  assert.equal(env.Path, "C:\\Program Files\\Git\\cmd;C:\\Windows\\system32;C:\\Windows");
  assert.equal(env.PATH, undefined, "Windows' own Path key is kept, not a second PATH");
  assert.equal(onPath("C:\\Program Files\\Git\\cmd\\git.exe", env, "win32"), false, "not added twice");
  assert.equal(onPath("", env, "win32"), false);
});

test("Linux installs git with whichever package manager is there, apt's list refreshed first", async () => {
  const { installCommand, LINUX_INSTALL } = await import("../src/runner/git-setup.js");
  assert.deepEqual(installCommand("linux"), ["bash", "-lc", LINUX_INSTALL]);
  for (const pm of ["apt-get update && sudo apt-get install -y git", "dnf install", "zypper install", "pacman -S", "apk add"]) assert.ok(LINUX_INSTALL.includes(pm), pm);
});
