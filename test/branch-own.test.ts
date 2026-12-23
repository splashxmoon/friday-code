import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Redis } from "ioredis";
import { renameBranchOf } from "../src/runner/git.js";
import { SessionCore } from "../src/session/core.js";
import { SessionStore } from "../src/session/store.js";

// Renaming a thread renamed whatever branch its folder was on, the person's own too, and a branch other threads were working on (the
// 2026-12-22 desktop pass): only Friday's own branch, for that thread alone, follows the name.
const ada = { id: "u-ada", name: "Ada" };

async function setup(t: test.TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), "friday-own-branch-"));
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "pipe" }).toString().trim();
  g("init", "-q", "-b", "main");
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "start");
  g("switch", "-qc", "friday/start-up-4d76");
  const redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
  const prefix = `mpatest:${Math.random().toString(36).slice(2, 10)}:`;
  t.after(async () => {
    rmSync(dir, { recursive: true, force: true });
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length) await redis.del(...keys);
    redis.disconnect();
  });
  const store = new SessionStore(redis, prefix);
  const folder = async (_sid: string, req: { op: string; ref?: string; branch?: string }) => {
    if (req.op === "status") return { output: JSON.stringify({ branch: g("branch", "--show-current"), upstream: null }) };
    if (req.op === "renamebranch") return { output: await renameBranchOf(dir, req.ref!, req.branch).then((r) => JSON.stringify(r), (e: Error) => JSON.stringify({ error: e.message })) };
    return { output: "" };
  };
  const core = new SessionCore(store, () => {}, undefined, undefined, folder as never);
  const thread = async (sid: string, title: string, cwd = dir) => {
    await store.create(sid, title, { ...ada, role: "owner" }, {}, "w");
    await store.append(sid, { id: ada.id, name: ada.name, kind: "human" }, { type: "engine.attached", engine: { id: `e-${sid}`, tool: "claude", hostId: ada.id, hostName: ada.name, machine: "mac", cwd, mode: "full", branch: "friday/start-up-4d76" } as never }, { lane: "main" });
  };
  return { dir, g, store, core, thread };
}

test("a thread's own Friday branch follows its new name", async (t) => {
  const { g, store, core, thread } = await setup(t);
  await thread("one", "Start up");
  await core.branchFollows("one", "Start up", "Boot faster", ada.id);
  assert.equal(g("branch", "--show-current"), "friday/boot-faster-4d76");
  assert.equal((await store.state("one")).engines.main!.branch, "friday/boot-faster-4d76");
});

test("a branch the person moved the folder to keeps its name", async (t) => {
  const { g, core, thread } = await setup(t);
  await thread("one", "Start up");
  g("switch", "-qc", "feature/my-own");
  await core.branchFollows("one", "Start up", "Boot faster", ada.id);
  assert.equal(g("branch", "--show-current"), "feature/my-own");
  assert.match(g("branch", "--format=%(refname:short)"), /friday\/start-up-4d76/);
});

test("a branch another thread works on too keeps its name; one elsewhere doesn't hold it", async (t) => {
  const { dir, g, core, thread } = await setup(t);
  await thread("one", "Start up");
  await thread("two", "Add a page");
  await core.branchFollows("one", "Start up", "Boot faster", ada.id);
  assert.equal(g("branch", "--show-current"), "friday/start-up-4d76");
  const alone = await setup(t);
  await alone.thread("one", "Start up");
  await alone.thread("two", "Add a page", `${dir}-elsewhere`);
  await alone.core.branchFollows("one", "Start up", "Boot faster", ada.id);
  assert.equal(alone.g("branch", "--show-current"), "friday/boot-faster-4d76");
});
