// Kept coding tools sitting idle on one computer are capped (2026-12-22, long-runs: a group of 64 linked threads kept 68 tools for 15
// minutes after all were done): past the cap the longest idle is ended, and one given a turn is never counted idle.
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.FRIDAY_KEEP_IDLE = "3";
const { WarmClaude, idleKeptCount } = await import("../src/runner/spawn-cli.js");

const dir = await mkdtemp(path.join(tmpdir(), "friday-idle-cap-"));
const bin = path.join(dir, "fake-claude.mjs");
// A stand-in that stays up reading stdin until it is ended.
await writeFile(bin, `#!/usr/bin/env node\nprocess.stdin.on("data", () => {});\nsetInterval(() => {}, 1000);\n`);
await chmod(bin, 0o755);
const kept: InstanceType<typeof WarmClaude>[] = [];
after(async () => {
  for (const w of kept) w.close();
  // Windows holds a folder a moment after the program in it was ended.
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const alive = (pid: number | undefined) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("past the cap the longest idle kept tool is ended; the newest stay", async () => {
  for (let i = 0; i < 5; i++) {
    const w = new WarmClaude();
    kept.push(w);
    // By node, not by its own first line: Windows starts no script that way.
    w.prepare(process.execPath, [bin, "-p"], { cwd: dir });
  }
  assert.equal(idleKeptCount(), 3);
  assert.equal(kept[0]!.pid, undefined, "the first one kept is ended");
  assert.equal(kept[1]!.pid, undefined);
  for (const w of kept.slice(2)) assert.ok(alive(w.pid), "the three newest stay up");
  kept[4]!.close();
  assert.equal(idleKeptCount(), 2, "one closed isn't counted");
});
