// The friday-orchestrate skill (orchestrate-skill.ts): short, only for an agent inside Friday, every command and tool in it real, kept
// current in the shared library without touching a version somebody made their own, and told to the tools that don't read it themselves.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { MESH_TOOLS } from "../src/agent-mesh.js";
import { APP_TOOLS } from "../src/app-tools.js";
import { ensureOrchestrateSkill, ORCHESTRATE, ORCHESTRATE_SKILL } from "../src/orchestrate-skill.js";
import { CLI_NOTE, CLI_SCRIPT, VERBS, withoutFriday } from "../src/runner/friday-cli.js";
import { keepScript } from "../src/runner/friday-mcp.js";
import { skillsNote } from "../src/runner/shared-skills.js";
import { described } from "../src/runner/shared-skills.js";
import { libraryDir, readLibrary } from "../src/runner/skill-library.js";

let dir = "";
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "friday-orchestrate-"));
  await writeFile(path.join(dir, "friday-cli.mjs"), CLI_SCRIPT);
  await writeFile(path.join(dir, "note.md"), "Add the euro\n");
});
after(() => rm(dir, { recursive: true, force: true }));

const TOOLS = new Map([...MESH_TOOLS, ...APP_TOOLS].map((t) => [t.name, t]));
/** A command line as it stands in the skill, its quotes read as a shell reads them, made into the call it would make. */
const words = (line: string) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!).slice(1);
const dry = (args: string[], input = "") => JSON.parse(execFileSync(process.execPath, [path.join(dir, "friday-cli.mjs"), args[0]!, "--dry-run", ...args.slice(1)], { cwd: dir, input, env: withoutFriday(process.env), encoding: "utf8" })) as { tool: string; arguments: Record<string, unknown> };
const help = (...args: string[]) => execFileSync(process.execPath, [path.join(dir, "friday-cli.mjs"), "help", ...args], { env: withoutFriday(process.env), encoding: "utf8" });

test("under 6 KB, plain words, and it stops outside Friday", () => {
  const bytes = Buffer.byteLength(ORCHESTRATE_SKILL);
  console.log(`[skill] ${bytes} bytes, ~${Math.round(bytes / 4)} tokens, read only when needed`);
  assert.ok(bytes < 6_000, `${bytes} bytes`);
  const d = described(ORCHESTRATE_SKILL);
  assert.equal(d.name, "friday-orchestrate");
  assert.match(d.description, /inside a Friday thread[\s\S]*Not outside Friday/);
  assert.match(ORCHESTRATE, /^# [^\n]+\n\nOnly for an agent inside a Friday thread\.[^\n]*stop reading/, "said first");
  assert.doesNotMatch(ORCHESTRATE_SKILL, /\u2014/);
  assert.doesNotMatch(ORCHESTRATE, /while true|sleep \d|for i in/, "no loops");
  assert.equal(help("orchestrate").trim(), ORCHESTRATE.trim(), "the command says the same");
});

test("every command in it runs, and calls a tool that takes what it is given", async () => {
  const lines = [...ORCHESTRATE.matchAll(/`(friday [^`]+)`/g)].map((m) => m[1]!);
  assert.ok(lines.length >= 14, `${lines.length} found`);
  const plan = /```json\n([\s\S]*?)\n```/.exec(ORCHESTRATE)![1]!;
  await writeFile(path.join(dir, "plan.json"), plan);
  const check = (what: string, c: { tool: string; arguments: Record<string, unknown> }) => {
    const tool = TOOLS.get(c.tool);
    assert.ok(tool, `${what}: Friday has ${c.tool}`);
    const schema = tool.inputSchema as { properties: Record<string, { enum?: string[] }>; required?: string[] };
    for (const [k, v] of Object.entries(c.arguments)) {
      assert.ok(schema.properties[k], `${what}: ${c.tool} takes ${k}`);
      if (schema.properties[k].enum) assert.ok(schema.properties[k].enum.includes(String(v)), `${what}: ${k} may be ${v}`);
    }
    for (const k of schema.required ?? []) assert.ok(k in c.arguments, `${what}: ${c.tool} needs ${k}`);
  };
  for (const line of lines) {
    const args = words(line);
    if (args[0] === "help") {
      for (const v of args[1] === "<verb>" ? Object.keys(VERBS) : [args[1]!]) assert.ok(help(v).length > 20, line);
      continue;
    }
    if (args[0] === "tools") continue;
    check(line, dry(args));
  }
  assert.deepEqual(dry(["start", "plan.json"]).arguments, JSON.parse(plan), "the plan it shows is one Friday takes");
  // The tool beside each command in its table is the one the command calls, and the action too.
  for (const [, tool, action, line] of ORCHESTRATE.matchAll(/^\| [^|]+ \| (\w+)(?: (\w+))? \| `(friday [^`]+)` \|$/gm)) {
    const c = dry(words(line!));
    assert.equal(c.tool, tool, line);
    if (tool === "manage_threads") assert.equal(c.arguments.action, action, line);
  }
  // Every verb the command has, the same: its options and words are ones its tool takes.
  for (const [name, v] of Object.entries(VERBS)) {
    const schema = TOOLS.get(v.tool)!.inputSchema as { properties: Record<string, unknown> };
    for (const a of [...Object.keys(v.fixed ?? {}), ...(v.takes ?? []).map((x) => x.arg), ...Object.values(v.options ?? {}).map((o) => o.arg)]) if (name !== "start" && !(name === "wait" && a === "any") && !(name === "shot" && a === "out")) assert.ok(schema.properties[a], `${name}: ${v.tool} takes ${a}`);
  }
});

test("kept current in the shared library, on Friday's shelf; a version the person made their own is left alone", async () => {
  const home = await mkdtemp(path.join(dir, "home-"));
  const file = path.join(libraryDir(home), "friday-orchestrate", "SKILL.md");
  await ensureOrchestrateSkill(libraryDir(home), keepScript);
  assert.equal(await readFile(file, "utf8"), ORCHESTRATE_SKILL);
  assert.deepEqual((await readLibrary(home)).shelves.find((s) => s.kind === "friday")?.skills.map((s) => s.folder), ["friday-orchestrate"]);
  await writeFile(file, ORCHESTRATE_SKILL.replace("## Then let go", "## An older heading"));
  await ensureOrchestrateSkill(libraryDir(home), keepScript);
  assert.equal(await readFile(file, "utf8"), ORCHESTRATE_SKILL, "an older one is brought up to date");
  const own = ORCHESTRATE_SKILL.replace(/<!-- Friday writes this file[^\n]*\n/, "").replace("Split only when it pays", "Never split");
  await writeFile(file, own);
  await ensureOrchestrateSkill(libraryDir(home), keepScript);
  assert.equal(await readFile(file, "utf8"), own);
});

test("a tool that reads the shared folder has it by itself; every other is told where it is; one with no MCP is told of the command", async () => {
  const home = await mkdtemp(path.join(dir, "home-"));
  const cwd = path.join(home, "repo");
  await mkdir(cwd);
  await ensureOrchestrateSkill(libraryDir(home), keepScript);
  for (const tool of ["claude", "cursor", "copilot", "gemini", "goose", "amp", "crush", "aider", "droid"] as const) assert.match(await skillsNote(tool, cwd, home), /In ~\/\.agents\/skills:\n- friday-orchestrate: Split a task into linked threads in the Friday app/, tool);
  for (const tool of ["codex", "opencode", "pi"] as const) assert.doesNotMatch(await skillsNote(tool, cwd, home), /friday-orchestrate/, tool);
  assert.match(CLI_NOTE, /friday help orchestrate/);
});
