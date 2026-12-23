// A kept Claude Code is given its MCP servers just after it starts, not on its command line (spawn-cli.ts serversAside): named there it
// read its first message only once every server the person has was connected (Arun, 2026-12-22: the first reply "take[s] some time").
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { serversAside, WarmClaude } from "../src/runner/spawn-cli.js";

/** Notes what it was started with and what it reads, in order. HOW: takes the servers, refuses them, says nothing, or takes a while. */
const FAKE = `
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const argv = process.argv.slice(2);
const note = (o) => appendFileSync(process.env.NOTES, JSON.stringify(o) + "\\n");
const out = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
note({ start: argv });
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_request") {
    const answer = (more) => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, ...more } });
    if (m.request.subtype !== "mcp_set_servers") return answer({});
    note({ servers: m.request.servers });
    if (process.env.HOW === "refuses") return answer({ subtype: "error", error: "Unsupported control request subtype: mcp_set_servers" });
    if (process.env.HOW === "silent") return;
    return void setTimeout(() => (note({ took: true }), answer({ response: { added: Object.keys(m.request.servers), removed: [], errors: {} } })), process.env.HOW === "slow" ? 600 : 0);
  }
  if (m.type !== "user") return;
  note({ read: m.message.content });
  out({ type: "result", subtype: "success", result: String(process.pid), session_id: "s1" });
});
`;
let dir = "";
let bin = "";
const was = process.env.FRIDAY_MCP_BY_FLAG;
before(async () => {
  delete process.env.FRIDAY_MCP_BY_FLAG;
  dir = await mkdtemp(path.join(tmpdir(), "friday-servers-"));
  bin = path.join(dir, "fake-claude.mjs");
  await writeFile(bin, FAKE);
});
after(async () => {
  if (was !== undefined) process.env.FRIDAY_MCP_BY_FLAG = was;
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

const FRIDAY = { friday: { type: "stdio", command: "node", args: ["mesh.mjs"], env: { A: "1" } } };
const FLAG = ["--mcp-config", JSON.stringify({ mcpServers: FRIDAY }), "--allowedTools", "mcp__friday"];

function rig(t: test.TestContext, how: string, serversMs?: number) {
  const file = path.join(dir, `${how}-${Math.random().toString(36).slice(2)}.jsonl`);
  const warm = new WarmClaude(60_000, serversMs);
  t.after(() => warm.close());
  const opts = { env: { ...process.env, HOW: how, NOTES: file } as Record<string, string> };
  const args = [bin, "-p", ...FLAG];
  const notes = async () => (await readFile(file, "utf8").catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);
  const turn = (text: string) => {
    const child = warm.start(process.execPath, args, opts);
    let said = "";
    child.stdout!.on("data", (d: Buffer) => (said += String(d)));
    const over = new Promise<string>((r) => child.once("exit", () => setImmediate(() => r(/"result":"(\d+)"/.exec(said)?.[1] ?? ""))));
    child.stdin!.end(text);
    return { child, over };
  };
  return { warm, args, opts, notes, turn };
}

test("the servers come off the command line, Friday's own and a file of the person's, and nothing else does", async () => {
  const file = path.join(dir, "mounted.json");
  await writeFile(file, JSON.stringify({ mcpServers: { notion: { type: "http", url: "https://n" } } }));
  assert.deepEqual(serversAside(["-p", ...FLAG, "--mcp-config", file, "--resume", "s1"]), {
    args: ["-p", "--allowedTools", "mcp__friday", "--resume", "s1"],
    servers: { ...FRIDAY, notion: { type: "http", url: "https://n" } },
  });
  assert.equal(serversAside(["-p", "--model", "opus"]), null, "none named");
  assert.equal(serversAside(["-p", ...FLAG, "--strict-mcp-config"]), null, "only those named are wanted: the command line says so");
  assert.equal(serversAside(["-p", ...FLAG, "--mcp-config", "/no/such.json"]), null, "a file that isn't on this computer");
  assert.equal(serversAside(["-p", "--mcp-config", JSON.stringify({ mcpServers: { a: { type: "http", url: "https://${HOST}" } } })]), null, "one for Claude Code to fill in");
});

test("they are given as it starts, and the message is read once it has them", async (t) => {
  const r = rig(t, "slow");
  const pid = await r.turn("hello").over;
  const n = await r.notes();
  assert.ok(!n[0]!.start.includes("--mcp-config") && n[0]!.start.includes("mcp__friday"), JSON.stringify(n[0]));
  assert.deepEqual(n.slice(1), [{ servers: FRIDAY }, { took: true }, { read: "hello" }]);
  assert.equal(await r.turn("again").over, pid, "the same process takes the next one");
  assert.deepEqual((await r.notes()).slice(4), [{ read: "again" }], "given once");
});

test("a Claude Code that doesn't take them that way is started again with them on its command line, the message read once", async (t) => {
  const r = rig(t, "refuses");
  assert.ok(await r.turn("hello").over);
  const n = await r.notes();
  assert.deepEqual(n.map((x) => Object.keys(x)[0]), ["start", "servers", "start", "read"]);
  assert.ok(n[2]!.start.includes("--mcp-config"));
});

test("one started ahead that refuses them is ready again before a message comes", async (t) => {
  const r = rig(t, "refuses");
  r.warm.prepare(process.execPath, r.args, r.opts);
  for (const end = Date.now() + 10_000; (await r.notes()).length < 3 && Date.now() < end; ) await new Promise((f) => setTimeout(f, 30));
  assert.ok(await r.turn("hello").over);
  assert.deepEqual((await r.notes()).map((x) => Object.keys(x)[0]), ["start", "servers", "start", "read"]);
});

test("no word on them holds the message only so long", async (t) => {
  const r = rig(t, "silent", 200);
  assert.ok(await r.turn("hello").over);
  assert.deepEqual((await r.notes()).map((x) => Object.keys(x)[0]), ["start", "servers", "read"]);
});

test("stopped while they connect, the message is never read, and the process takes the next", async (t) => {
  const r = rig(t, "slow");
  const one = r.turn("first");
  for (const end = Date.now() + 10_000; (await r.notes()).length < 2 && Date.now() < end; ) await new Promise((f) => setTimeout(f, 20));
  assert.equal((one.child as unknown as { sent: boolean }).sent, false);
  assert.equal(r.warm.steer("and this"), false, "nothing to steer yet: it waits for the next turn");
  one.child.kill("SIGINT");
  await one.over;
  assert.ok(await r.turn("second").over);
  assert.deepEqual((await r.notes()).map((x) => x.read).filter(Boolean), ["second"]);
  assert.equal((await r.notes()).filter((x) => x.start).length, 1);
});
