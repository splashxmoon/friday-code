// A coding tool's own hooks tell Friday what it is doing in its own terminal (runner/screen-args.ts; Arun, 2026-11-30: "build the
// hooks"): what it is started with, and the script each hook runs, posting to this runner's loopback server. It never blocks the
// tool, whether or not anyone answers, but for a question to the person, which waits for them. And the write guard (tool-hooks.ts).
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

let dir = "";
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "friday-hooks-"));
  process.env.FRIDAY_STATE_DIR = dir;
});
after(() => rm(dir, { recursive: true, force: true }));

const run = (args: string[], stdin?: string) =>
  new Promise<{ code: number | null; ms: number; out: string }>((resolve) => {
    const t0 = Date.now();
    const c = execFile(process.execPath, args, (_e, out) => resolve({ code: c.exitCode, ms: Date.now() - t0, out: String(out) }));
    if (stdin !== undefined) c.stdin!.end(stdin);
    else c.stdin!.end();
  });

test("the hook script posts an event to the runner whole, says nothing and exits at once", async () => {
  const { openFridayMcp, ensureHookShim } = await import("../src/runner/friday-mcp.js");
  const got: Record<string, unknown>[] = [];
  const mcp = await openFridayMcp({ tools: async () => ({ tools: [] }), call: async () => ({ output: "" }), hook: (e) => void got.push(e) }, process.execPath);
  const event = { hook_event_name: "SessionStart", source: "clear", session_id: "s1", transcript_path: "/x/s1.jsonl" };
  try {
    const a = await run([await ensureHookShim(), mcp.urlFile], JSON.stringify(event));
    assert.equal(a.code, 0);
    assert.equal(a.out, "", "nothing on stdout, which Claude Code would read as the hook's answer");
    assert.deepEqual(got, [event]);
  } finally {
    mcp.close();
  }
  // Nobody listening (the runner gone): still exits 0, within its second.
  const gone = path.join(dir, "gone.url");
  await writeFile(gone, "http://127.0.0.1:9/mesh/nobody");
  const c = await run([(await import("../src/runner/friday-mcp.js")).hookShimPath(), gone], "{}");
  assert.equal(c.code, 0);
  assert.ok(c.ms < 2500, `took ${c.ms} ms`);
});

test("Claude Code's own terminal starts as its chat does, less what is for a program reading it, with Friday's hooks in a file of its own", async () => {
  const { screenArgs, screenNode, screenSettings } = await import("../src/runner/screen-args.js");
  const { hookNode, guardSettings } = await import("../src/runner/tool-hooks.js");
  const spec = { prompt: "", resumeId: "abc", mode: "edits" as const, system: "Friday's note", model: "claude-haiku-5-5", effort: "high", ask: true, dirs: ["/w/api"], settings: "{}" };
  const args = screenArgs(spec, { settingsFile: "/s/x.terminal.json", fresh: "new" });
  const after = (f: string) => args[args.indexOf(f) + 1];
  for (const f of ["-p", "--output-format", "--input-format", "--verbose", "--include-partial-messages", "--permission-prompt-tool"]) assert.ok(!args.includes(f), f);
  assert.equal(after("--resume"), "abc");
  assert.equal(after("--model"), "claude-haiku-5-5");
  assert.equal(after("--effort"), "high");
  assert.equal(after("--permission-mode"), "acceptEdits");
  assert.equal(after("--append-system-prompt"), "Friday's note");
  assert.ok(args.includes("/w/api"));
  assert.deepEqual(args.filter((a) => a === "--settings").length, 1);
  assert.equal(after("--settings"), "/s/x.terminal.json");
  assert.ok(!args.includes("--session-id"));
  assert.deepEqual(screenArgs({ ...spec, resumeId: null }, { settingsFile: "f", fresh: "new" }).slice(-2), ["--session-id", "new"]);

  const t = { node: screenNode("/usr/local/bin/node", "/Applications/Friday.app/Friday", true)!, script: "/home/a b/friday-hook.mjs", urlFile: "/home/a b/mesh/x.url" };
  const s = JSON.parse(screenSettings(t, guardSettings({ node: "/n", script: "/g", urlFile: "/u" }))) as { disableAgentView: boolean; hooks: Record<string, { hooks: { command: string; timeout: number }[] }[]> };
  assert.equal(s.disableAgentView, true, "the conversation is never handed to a second process there");
  assert.deepEqual(Object.keys(s.hooks).sort(), ["PermissionRequest", "PreToolUse", "SessionStart", "Stop", "UserPromptSubmit"]);
  assert.equal(s.hooks.Stop![0]!.hooks[0]!.command, `"/usr/local/bin/node" "/home/a b/friday-hook.mjs" "/home/a b/mesh/x.url"`, "each path one quoted word");
  assert.ok(s.hooks.PermissionRequest![0]!.hooks[0]!.timeout > 3600, "a question waits as long as the person takes");
  // No Node on the computer: the desktop app's own program is one, where a hook's line can say so.
  const app = "/Applications/Friday.app/Contents/MacOS/Friday";
  assert.equal(screenNode(app, app, true, "darwin"), `ELECTRON_RUN_AS_NODE=1 "${app}"`);
  assert.equal(screenNode(app, app, true, "win32"), null);
  assert.equal(hookNode(app, app, true), null);
  assert.equal(hookNode("/usr/local/bin/node", app, true), "/usr/local/bin/node");
});

test("a permission question waits on Friday's answer; everything else is told and let go", async () => {
  const { openFridayMcp, ensureHookShim } = await import("../src/runner/friday-mcp.js");
  let answer!: (a: Record<string, unknown> | null) => void;
  let gone = false;
  const ask = (_e: Record<string, unknown>, signal: AbortSignal) => (signal.addEventListener("abort", () => (gone = true)), new Promise<Record<string, unknown> | null>((r) => (answer = r)));
  const mcp = await openFridayMcp({ tools: async () => ({ tools: [] }), call: async () => ({ output: "" }), ask }, process.execPath);
  try {
    const script = await ensureHookShim();
    const event = JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm publish" } });
    const waits = run([script, mcp.urlFile], event);
    await new Promise((r) => setTimeout(r, 1500));
    answer({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
    const a = await waits;
    assert.ok(a.ms > 1400, "longer than any other hook may take");
    assert.equal(JSON.parse(a.out).hookSpecificOutput.decision.behavior, "allow");
    // Answered on the screen: nothing is printed, and the tool goes by its own dialog.
    const b = run([script, mcp.urlFile], event);
    await new Promise((r) => setTimeout(r, 400));
    answer(null);
    assert.equal((await b).out, "");
    // Ended by the tool (a No there): Friday hears that it isn't waiting any more.
    const c = execFile(process.execPath, [script, mcp.urlFile], () => {});
    c.stdin!.end(event);
    await new Promise((r) => setTimeout(r, 400));
    c.kill("SIGKILL");
    for (let i = 0; i < 40 && !gone; i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(gone);
  } finally {
    mcp.close();
  }
});

test("the write guard is prepared for Claude Code in a shared worktree or over linked dependencies, never for a linked thread's own", async () => {
  const { guardWanted } = await import("../src/runner/tool-hooks.js");
  assert.equal(guardWanted({ tool: "claude", linked: true } as never), false, "a linked thread in its own worktree: holds are warnings, not refusals");
  assert.equal(guardWanted({ tool: "claude", share: true }), true);
  assert.equal(guardWanted({ tool: "claude" }, "link"), true);
  assert.equal(guardWanted({ tool: "claude" }), false, "a thread on its own has nothing to guard");
  assert.equal(guardWanted({ tool: "codex", share: true }), false, "Claude Code only");
  assert.equal(guardWanted({ tool: "claude", share: true, sandbox: {} }), false, "not in a sandbox");
});
