import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fridayHome, personHome } from "../own-home.js";
import { COPILOT_PLUGIN } from "./copilot-hook.js";
import { PI_STOP_SOURCE } from "./pi-hook.js";
import { STOP_SHIM } from "./hook-script.js";
import { answerStop, STOP_PATH } from "./stop-hook.js";

/**
 * Friday's own MCP server, handed to every coding tool a runner starts, so the agents in a session can talk to each other
 * (docs/agent-to-agent.md, agent-mesh.ts; Arun, 2026-10-19).
 *
 * Every one of those tools speaks MCP as a client, and stdio is the transport they all take, so the server is a small script
 * the tool starts itself (SHIM below). It knows nothing: each call goes over HTTP to this runner, on 127.0.0.1 and behind a
 * token only this runner's tool is told, and the runner passes it to the Friday server on the connection it already has, as
 * its lane. The tool list, what each tool does and every rule live on the server, so they change with a deploy, not a release.
 */

/** How a tool starts the server: what goes in its MCP config. */
export interface FridayMcp {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface MeshAnswer {
  output?: string;
  isError?: boolean;
  tools?: unknown[];
  instructions?: string;
  /** The answer as MCP content blocks, when it is more than text (preview_screenshot's image). */
  content?: unknown[];
  /** From the server: a page for this runner to capture (agent-mesh.ts's PreviewCapture, screenshot.ts). */
  capture?: { url: string; width: number; height: number; fullPage: boolean };
  /** From the server: an action for this runner to do on its computer (agent-mesh.ts computerAsk, computer.ts). */
  computer?: import("./computer.js").ComputerAct;
  /** From the server: a go-ahead to ask the person before the tool is called again with `pass` (agent-mesh.ts MeshResult, chrome-link.ts). */
  goAhead?: { tag: import("../guardrails.js").GoAhead; item: string; why: string; pass: string };
  /** The same answer as facts, for the `friday` command's --json: only when it was asked for (CallHow.data). */
  data?: unknown;
  /** Friday couldn't be reached, so this says nothing about the tools or the call: never read as an empty list. */
  away?: boolean;
}

/** How a call was asked: by what id, whether its facts are wanted, and how long it may wait for Friday to be back. */
export interface CallHow {
  id: string;
  data?: boolean;
  /** Milliseconds it may still wait while Friday is away: what is left of the helper's own limit (REACH). */
  wait: number;
}

/** How a list was asked: `command` for the short one, by a tool that has the `friday` command in its shell (spec part D). */
export interface ListHow {
  command?: boolean;
  /** Every tool this agent may call, for `friday tools`. */
  full?: boolean;
}

interface Handler {
  /** The tools and the instructions, from the server; `away` when it can't be reached just now. */
  tools(how?: ListHow): Promise<MeshAnswer>;
  call(name: string, args: Record<string, unknown>, signal: AbortSignal, how: CallHow): Promise<MeshAnswer>;
  /** One of its tool's own hook events (tool-hooks.ts), told as it happens: answered at once, never waited on by the tool. */
  hook?(event: Record<string, unknown>): void;
  /** Its question for the person, from its own terminal (lane-screen.ts): what the hook answers it, however long they take. */
  ask?(event: Record<string, unknown>, signal: AbortSignal): Promise<Record<string, unknown> | null>;
  /**
   * Before a write (Claude Code's PreToolUse, spec 32 leftover b): what the hook answers the tool, waited on (4 s at most, then the
   * write goes ahead). Nothing to say: an empty answer.
   */
  guard?(event: Record<string, unknown>): Promise<Record<string, unknown> | null>;
}

/**
 * How a script of Friday's reaches this runner, in both of them: the helper below and the `friday` command (friday-cli.ts).
 *
 * Every call has an id, made here. When the runner can't be reached, or the connection drops half way, the same call goes again under
 * the same id, with growing waits, for FRIDAY_MCP_AWAY_MS in all (45 seconds: many MCP clients give a call sixty). The runner keeps
 * one run and one answer for each id (`answer` below), so nothing is ever done twice, and an answer that was on its way when the
 * connection went is handed over on the next ask. Only a connection that failed is tried again, never something Friday said no to.
 *
 * node:http and not fetch: Node's fetch alone is 20 MB, in a process every agent has (55 MB each, 34 without; 2026-12-22).
 */
export const REACH = String.raw`import http from "node:http";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const AWAY_MS = Number(process.env.FRIDAY_MCP_AWAY_MS) || 45000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Where this runner answers: in a file only this person can read (FRIDAY_MESH_FILE), read each time, or, for a tool that passes its
// own environment on (Cursor), FRIDAY_MESH_URL. Empty outside a Friday thread.
const addressFile = process.env.FRIDAY_MESH_FILE || "";
let known = (process.env.FRIDAY_MESH_URL || "").trim();
function address() {
  if (addressFile) { try { known = readFileSync(addressFile, "utf8").trim() || known; } catch {} }
  return known;
}
/** One request. What went wrong says whether it had connected (then it may have been read) and what status came back. */
function post(where, body, signal, quiet = 90000) {
  return new Promise((resolve, reject) => {
    let connected = false;
    const fail = (e, more) => reject(Object.assign(e instanceof Error ? e : new Error(String(e)), { connected, ...more }));
    let url;
    try { url = new URL(address() + where); } catch { return fail(new Error("no address")); }
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request(url, { method: "POST", agent: false, headers: { "content-type": "application/json", "content-length": data.length } }, (res) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (raw += d));
      res.on("error", fail);
      res.on("close", () => {
        if (!res.complete) return fail(new Error("the connection dropped"));
        if (res.statusCode !== 200) return fail(new Error("Friday answered " + res.statusCode), { status: res.statusCode });
        try { resolve(JSON.parse(raw.trim() || "{}")); } catch { fail(new Error("the answer was cut short")); }
      });
    });
    req.on("socket", (s) => (s.connecting ? s.once("connect", () => (connected = true)) : (connected = true)));
    req.on("error", fail);
    // The runner says something at least every 30 seconds while a call waits, so this long a silence is a dead connection.
    req.setTimeout(quiet, () => req.destroy(new Error("no answer")));
    if (signal) {
      if (signal.aborted) return req.destroy(new Error("stopped"));
      signal.addEventListener("abort", () => req.destroy(new Error("stopped")), { once: true });
    }
    req.end(data);
  });
}
/** One of Friday's tools, asked under one id until it is answered, refused, or Friday has been away too long. */
async function call(name, args, { signal, data, join, onId, id = randomUUID() } = {}) {
  onId?.(id);
  let end = Date.now() + AWAY_MS;
  let pause = 250;
  let maybe = false;
  let again = 0;
  for (;;) {
    try {
      return await post("/call", { id, name, arguments: args, wait: Math.max(1000, end - Date.now()), ...(data ? { data: true } : {}), ...(join ? { join: true } : {}) }, signal);
    } catch (e) {
      if (signal && signal.aborted) {
        post("/cancel", { id }, undefined, 2000).catch(() => {});
        throw Object.assign(new Error("Stopped."), { stopped: true });
      }
      if (e.status) throw Object.assign(new Error(e.status === 404 ? "This agent's connection to Friday has ended, so nothing was done." : e.status === 410 ? "Friday doesn't have that call any more. Its answer is kept ten minutes." : e.message), { status: e.status });
      // Dropped after a while of waiting on the answer: the time away counts from now.
      if (e.connected) { maybe = true; if (again++ < 5) end = Date.now() + AWAY_MS; }
      if (Date.now() + pause > end)
        throw Object.assign(new Error(maybe ? "The connection to Friday dropped before it answered, and it hasn't come back. This may have been done: look before you do it again." : "Friday couldn't be reached, so nothing was done. Try again in a minute."), { away: true });
      await sleep(pause);
      pause = Math.min(pause * 2, 4000);
    }
  }
}
`;

/**
 * The server a tool starts: newline-delimited JSON-RPC on stdin and stdout, as MCP's stdio transport is, with no dependencies
 * so any Node the machine has runs it (the desktop app's own, with ELECTRON_RUN_AS_NODE, when there is no other). Outside a
 * Friday turn (Cursor's global config names it for every run) there is no address and it offers no tools.
 *
 * The list is looked at by one loop for as long as the tool runs: again after 1, 2, 4, 8, 15 and then every 30 seconds while Friday
 * is away or gave none, every 45 once it is in hand (a lone driver's grows when its thread gains a linked thread, spec 31 F2). When
 * it differs from what the tool was told, the tool is told (tools/list_changed). Before 2026-12-22 a Friday away as a tool started
 * meant an empty list for that agent's whole conversation, and nobody said.
 *
 * Not every tool asks again when told, so the first list is worth waiting for: 4 seconds for Friday, then the list the runner kept
 * beside the address (openFridayMcp), and with none kept 15 seconds more, inside what every tool allows a server to start.
 *
 * It ends with its tool: when its input closes, when nobody reads what it says, or when the process that started it is gone.
 */
export const SHIM = String.raw`// Friday's MCP server for a coding tool in a Friday session. Written by Friday's runner; safe to delete.
${REACH}
const WATCH_MS = Number(process.env.FRIDAY_MCP_WATCH_MS) || 45000;
const FIRST_MS = Number(process.env.FRIDAY_MCP_FIRST_MS) || 4000;
const PATIENT_MS = Number(process.env.FRIDAY_MCP_PATIENT_MS) || 15000;
const RETRY_MS = (process.env.FRIDAY_MCP_RETRY_MS || "1000,2000,4000,8000,15000,30000").split(",").map(Number);
const command = process.env.FRIDAY_TOOLS === "command";
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
const live = new Map();
const text = (t, isError) => ({ content: [{ type: "text", text: String(t ?? "") }], ...(isError ? { isError: true } : {}) });
const has = (l) => !!l && !l.away && Array.isArray(l.tools) && l.tools.length > 0;

// The list in hand, and the one the tool was last given.
let list = null;
let told = null;
let arrived;
const inHand = new Promise((r) => (arrived = r));
let looking = false;
async function look() {
  if (looking) return;
  looking = true;
  for (let missed = 0; ; ) {
    let now = null;
    try { now = await post("/tools", command ? { command: true } : {}, AbortSignal.timeout(20000)); } catch {}
    if (has(now)) {
      missed = 0;
      list = now;
      arrived();
      if (told !== null && JSON.stringify(now.tools) !== told) {
        told = JSON.stringify(now.tools);
        out({ method: "notifications/tools/list_changed" });
      }
    }
    await sleep(has(now) ? WATCH_MS : RETRY_MS[Math.min(missed++, RETRY_MS.length - 1)]);
  }
}
/** The list the runner last had, for a tool that starts while Friday is away. */
function kept() {
  try {
    const l = JSON.parse(readFileSync(addressFile.replace(/(\.box)?\.url$/, ".tools.json"), "utf8"));
    return has(l) ? l : null;
  } catch { return null; }
}
let first = null;
const wanted = () =>
  (first ??= (async () => {
    if (!address()) return;
    void look();
    await Promise.race([inHand, sleep(FIRST_MS)]);
    if (list) return;
    list = kept();
    if (!list) await Promise.race([inHand, sleep(PATIENT_MS)]);
  })());

async function answer(m) {
  const { id, method, params } = m || {};
  if (method === "notifications/cancelled") return void live.get(params?.requestId)?.abort();
  if (id === undefined || id === null) return;
  try {
    if (method === "initialize") {
      await wanted();
      return out({ id, result: { protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: true } }, serverInfo: { name: "friday", version: "1" }, ...(list?.instructions ? { instructions: list.instructions } : {}) } });
    }
    if (method === "ping") return out({ id, result: {} });
    if (method === "tools/list") {
      await wanted();
      const tools = list?.tools || [];
      told = JSON.stringify(tools);
      return out({ id, result: { tools } });
    }
    if (method === "tools/call") {
      if (!address()) return out({ id, result: text("Friday's tools only work in a Friday session.", true) });
      const stop = new AbortController();
      live.set(id, stop);
      try {
        const r = await call(params?.name, params?.arguments || {}, { signal: stop.signal });
        // An image (preview_screenshot) comes as content blocks of its own.
        if (Array.isArray(r.content)) return out({ id, result: { content: r.content, ...(r.isError ? { isError: true } : {}) } });
        return out({ id, result: text(r.output, r.isError) });
      } finally {
        live.delete(id);
      }
    }
    out({ id, error: { code: -32601, message: "Friday's server doesn't offer " + method } });
  } catch (e) {
    out({ id, result: text((e && e.message) || "Friday couldn't be reached.", true) });
  }
}

// Read by hand rather than with readline, which is another 3 MB.
let rest = "";
let heard = Date.now();
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  heard = Date.now();
  const lines = (rest + d).split("\n");
  rest = lines.pop();
  for (const l of lines) {
    let m;
    try { m = JSON.parse(l); } catch { continue; }
    void answer(m);
  }
});
// Its tool is gone: what it was still waiting on is called off, so the server stops too, and this ends with it.
let ending = false;
const end = async () => {
  if (ending) return;
  ending = true;
  if (live.size) await sleep(1500);
  for (const s of live.values()) s.abort();
  if (live.size) await sleep(300);
  process.exit(0);
};
process.stdin.on("end", end);
process.stdin.on("error", end);
process.stdout.on("error", () => process.exit(0));
const parent = process.ppid;
const orphaned = () => {
  if (process.ppid !== parent) return true;
  try { process.kill(parent, 0); return false; } catch (e) { return e.code === "ESRCH"; }
};
// Something else may still hold the pipe open after the tool died; a tool that is only quiet is never taken for a dead one.
setInterval(() => { if (orphaned() && Date.now() - heard > 3000) void end(); }, Number(process.env.FRIDAY_MCP_PARENT_MS) || 10000).unref();
`;

export const stateDir = () => process.env.FRIDAY_STATE_DIR || fridayHome();

/** A script of Friday's on disk, written when it is missing or this runner's is newer: whole or not at all, since another agent may be starting it. */
export async function keepScript(file: string, text: string, mode?: number): Promise<string> {
  if ((await readFile(file, "utf8").catch(() => "")) !== text) {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(5).toString("hex")}.tmp`;
    await writeFile(tmp, text, mode ? { mode } : {});
    // Windows won't replace a file another process is just reading: written over in place then.
    await rename(tmp, file).catch(async () => {
      await writeFile(file, text);
      await rm(tmp, { force: true });
    });
  }
  if (mode && process.platform !== "win32") await chmod(file, mode).catch(() => {});
  return file;
}
export const shimPath = () => path.join(stateDir(), "friday-mcp.mjs");
export const hookShimPath = () => path.join(stateDir(), "friday-hook.mjs");
export const stopShimPath = () => path.join(stateDir(), "friday-stop.mjs");
export const guardShimPath = () => path.join(stateDir(), "friday-guard.mjs");

/**
 * Claude Code's PreToolUse hook for a write or a command (spec 32): the tool's event posted to this runner, and the runner's answer
 * printed for the tool, which can refuse the write before it happens (a file another linked thread in this worktree holds) or take a
 * dependency link out before an install. Four seconds at most; any failure says nothing, so the tool goes ahead as it would have.
 */
export const GUARD_SHIM = `// Friday's write guard for a coding tool in a Friday session. Written by Friday's runner; safe to delete.
import { readFileSync } from "node:fs";
const [file] = process.argv.slice(2);
setTimeout(() => process.exit(0), 4000).unref();
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", async () => {
  try {
    const base = readFileSync(file, "utf8").trim();
    const r = await fetch(base + "/guard", { method: "POST", headers: { "content-type": "application/json" }, body: input || "{}", signal: AbortSignal.timeout(3800) });
    const t = (await r.text()).trim();
    if (r.ok && t) process.stdout.write(t);
  } catch {}
  process.exit(0);
});
`;

/** The guard script on disk, written when it is missing or this runner's is newer. */
export async function ensureGuardShim(): Promise<string> {
  return keepScript(guardShimPath(), GUARD_SHIM);
}

/**
 * What a coding tool's hooks run while it is in its own terminal (screen-args.ts): the event, as Claude Code gives it on stdin,
 * posted to this runner. A second at most and nothing on stdout, so a hook never slows, blocks or steers the tool. Its question for
 * the person (PermissionRequest) is the one that waits, for as long as they take: the runner's answer is printed for the tool, and
 * none, or no runner, leaves the tool's own dialog to be answered on screen.
 */
export const HOOK_SHIM = `// Friday's hook for a coding tool in a Friday session. Written by Friday's runner; safe to delete.
import { readFileSync } from "node:fs";
const [file] = process.argv.slice(2);
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("error", () => process.exit(0));
process.stdin.on("end", async () => {
  let ask = false;
  try {
    ask = JSON.parse(input).hook_event_name === "PermissionRequest";
  } catch {}
  if (!ask) setTimeout(() => process.exit(0), 1000).unref();
  try {
    const base = readFileSync(file, "utf8").trim();
    const r = await fetch(base + (ask ? "/ask" : "/hook"), { method: "POST", headers: { "content-type": "application/json" }, body: input || "{}" });
    const t = (await r.text()).trim();
    if (ask && r.ok && t) process.stdout.write(t);
  } catch {}
  process.exit(0);
});
`;

/** The hook script on disk, written when it is missing or this runner's is newer. */
export async function ensureHookShim(): Promise<string> {
  return keepScript(hookShimPath(), HOOK_SHIM);
}

/** The Stop hook's script (hook-script.ts) on disk, written when it is missing or this runner's is newer. */
export async function ensureStopShim(): Promise<string> {
  return keepScript(stopShimPath(), STOP_SHIM);
}

/** Copilot's plugin folder with the Stop hook (copilot-hook.ts), one for every lane: a file is written only when it isn't as it should be. */
export async function ensureCopilotPlugin(): Promise<string> {
  const folder = path.join(stateDir(), "copilot-plugin");
  await Promise.all(Object.entries(COPILOT_PLUGIN).map(([name, text]) => keepScript(path.join(folder, name), text)));
  return folder;
}

/** Pi's extension with the Stop hook (pi-hook.ts) on disk, one for every lane. */
export async function ensurePiStop(): Promise<string> {
  return keepScript(path.join(stateDir(), "friday-pi-stop.js"), PI_STOP_SOURCE);
}

/** The script on disk, written when it is missing or this runner's is newer. */
const ensureShim = (): Promise<string> => keepScript(shimPath(), SHIM);

const handlers = new Map<string, Handler>();
/** Calls under way and lately answered, by token and call id: one run and one answer for each id (REACH). */
interface Asked {
  answer: Promise<MeshAnswer>;
  stop: AbortController;
  /** Connections waiting on it now. */
  waiting: number;
  /** Set while nobody waits: a dropped connection has this long to come back before the call is called off. */
  leave: ReturnType<typeof setTimeout> | null;
  done: boolean;
  /** Its asker let go of it on purpose and comes back for the answer: never stopped for having nobody waiting. */
  kept?: boolean;
}
const askedBy = new Map<string, Map<string, Asked>>();
/** How long a call whose connection dropped waits to be asked for again before it is stopped. */
const COME_BACK_MS = () => Number(process.env.FRIDAY_MCP_COME_BACK_MS) || 5_000;
/** How long an answer nobody got is kept, and one that was handed over (asked for again when it was cut short on the way). */
const KEEP_UNHEARD_MS = 10 * 60_000;
const KEEP_HEARD_MS = 60_000;
let serving: Promise<number> | null = null;
const MAX_BODY = 1024 * 1024;

/** One loopback server for every runner in this process, each reached under its own token. */
function serve(): Promise<number> {
  serving ??= new Promise<number>((resolve, reject) => {
    const s = http.createServer((req, res) => void answer(req, res));
    s.on("error", (e) => {
      serving = null;
      reject(e);
    });
    s.listen(0, "127.0.0.1", () => {
      s.unref();
      resolve((s.address() as AddressInfo).port);
    });
  });
  return serving;
}

async function answer(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  if (req.url === STOP_PATH) return answerStop(req, res).catch(() => void res.destroy());
  const m = /^\/mesh\/([\w-]{16,})\/(tools|call|cancel|keep|hook|ask|guard)$/.exec(req.url ?? "");
  const h = m ? handlers.get(m[1]!) : undefined;
  if (!m || !h || req.method !== "POST") {
    res.writeHead(404).end();
    return;
  }
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return void res.writeHead(413).end();
  }
  let body: { id?: unknown; name?: unknown; arguments?: unknown; data?: unknown; wait?: unknown; join?: unknown; command?: unknown; full?: unknown } = {};
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return void res.writeHead(400).end();
  }
  // The write guard: the tool waits on this answer (GUARD_SHIM), so it is the runner's to give, quickly.
  if (m[2] === "guard") {
    const said = await Promise.race([h.guard?.(body as Record<string, unknown>).catch(() => null) ?? Promise.resolve(null), new Promise<null>((r) => setTimeout(() => r(null), 3500))]);
    res.writeHead(200, { "content-type": "application/json" }).end(said ? JSON.stringify(said) : "");
    return;
  }
  // A hook event: told and answered at once (the tool is waiting on its hook to exit).
  if (m[2] === "hook") {
    res.writeHead(204).end();
    try {
      h.hook?.(body as Record<string, unknown>);
    } catch {
      // A hook is a signal; one the runner can't read changes nothing.
    }
    return;
  }
  // Its question for the person: held open until they answer, in Friday or on its screen. The blanks keep the wait alive, and are no
  // part of the JSON that follows.
  if (m[2] === "ask") {
    res.writeHead(200, { "content-type": "application/json" });
    res.flushHeaders();
    const alive = setInterval(() => res.write(" "), 30_000);
    const gone = new AbortController();
    res.on("close", () => (clearInterval(alive), res.writableEnded || gone.abort()));
    const said = await (h.ask?.(body as Record<string, unknown>, gone.signal) ?? Promise.resolve(null)).catch(() => null);
    return void res.end(said ? JSON.stringify(said) : "");
  }
  const calls = askedBy.get(m[1]!) ?? askedBy.set(m[1]!, new Map()).get(m[1]!)!;
  const id = typeof body.id === "string" && /^[\w-]{8,80}$/.test(body.id) ? body.id : randomUUID();
  // The tool gave up on a call itself (its own timeout, a person's stop): stopped at once.
  if (m[2] === "cancel") {
    calls.get(id)?.stop.abort();
    res.writeHead(200, { "content-type": "application/json" }).end("{}");
    return;
  }
  // The `friday` command's time is up but the call isn't over: it goes on, and its answer is kept (friday again).
  if (m[2] === "keep") {
    const c = calls.get(id);
    if (c) c.kept = true;
    res.writeHead(200, { "content-type": "application/json" }).end("{}");
    return;
  }
  if (m[2] === "call" && body.join === true && !calls.has(id)) return void res.writeHead(410).end();
  res.writeHead(200, { "content-type": "application/json" });
  res.flushHeaders();
  const beat = setInterval(() => res.write(" "), 30_000);
  try {
    if (m[2] === "tools") return void res.end(JSON.stringify(await h.tools({ ...(body.command === true ? { command: true } : {}), ...(body.full === true ? { full: true } : {}) })));
    const args = body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments) ? (body.arguments as Record<string, unknown>) : {};
    let c = calls.get(id);
    if (!c) {
      const stop = new AbortController();
      const wait = Math.min(10 * 60_000, Math.max(0, Number(body.wait) || 45_000));
      const mine: Asked = { stop, waiting: 0, leave: null, done: false, answer: h.call(typeof body.name === "string" ? body.name : "", args, stop.signal, { id, wait, ...(body.data === true ? { data: true } : {}) }).catch((e: Error): MeshAnswer => ({ output: `Friday couldn't do that: ${e.message}`, isError: true })) };
      calls.set(id, (c = mine));
      void mine.answer.then(() => {
        mine.done = true;
        if (mine.leave) clearTimeout(mine.leave);
        setTimeout(() => calls.get(id) === mine && calls.delete(id), KEEP_UNHEARD_MS).unref();
      });
    }
    const call = c;
    call.waiting++;
    if (call.leave) clearTimeout(call.leave);
    call.leave = null;
    // The connection went before the answer: a drop is given a moment to come back under the same id, then the server is told and
    // stops waiting too.
    res.on("close", () => {
      call.waiting--;
      if (res.writableFinished) return void setTimeout(() => calls.get(id) === call && !call.waiting && calls.delete(id), KEEP_HEARD_MS).unref();
      if (!call.done && !call.waiting && !call.kept) call.leave = setTimeout(() => call.stop.abort(), COME_BACK_MS());
    });
    const { away: _away, ...said } = await call.answer;
    res.end(JSON.stringify(said));
  } catch (e) {
    res.end(JSON.stringify({ output: `Friday couldn't do that: ${(e as Error).message}`, isError: true }));
  } finally {
    clearInterval(beat);
  }
}

/**
 * Open this runner's way in, and say how its tool starts the server. `node` is the Node to run the script with (see
 * nodeForScripts); the desktop app's own binary runs it as Node only when told to.
 */
export async function openFridayMcp(handler: Handler, node: string): Promise<{ spec: FridayMcp; url: string; urlFile: string; close(): void }> {
  const [port, file] = await Promise.all([serve(), ensureShim()]);
  const token = randomBytes(18).toString("base64url");
  const url = `http://127.0.0.1:${port}/mesh/${token}`;
  // The URL, token and all, in a file only this person can read, and the config names the file: a tool's MCP config goes on its
  // command line (Claude's --mcp-config, Codex's -c), where another account on the computer reads it with ps and could then
  // call the agents' tools as this lane (2026-11-04 security review).
  const dir = path.join(stateDir(), "mesh");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // One that was there already keeps the mode it had: a tool that writes a file in it again may leave that file open (qwen-hook.ts).
  await chmod(dir, 0o700).catch(() => {});
  const urlFile = path.join(dir, `${randomBytes(9).toString("hex")}.url`);
  await writeFile(urlFile, url, { mode: 0o600 });
  // The list as last had, beside the address: what a helper that starts while Friday is away gives its tool (SHIM `kept`).
  const listFile = keptListFile(urlFile);
  let open = true;
  let keptText = "";
  const tools = async (how?: ListHow): Promise<MeshAnswer> => {
    const l = await handler.tools(how);
    if (l.away || !l.tools?.length || how?.full) return l;
    const text = JSON.stringify(l);
    if (text !== keptText && open) {
      keptText = text;
      await writeFile(listFile, text, { mode: 0o600 }).catch(() => {});
      // Closed while it was being written.
      if (!open) rmSync(listFile, { force: true });
    }
    return l;
  };
  // Asked now, before any tool has started, so the first of them finds it.
  void Promise.resolve().then(() => tools()).catch(() => {});
  handlers.set(token, { ...handler, tools, call: (...a) => handler.call(...a) });
  const asNode: Record<string, string> = process.versions.electron && node === process.execPath ? { ELECTRON_RUN_AS_NODE: "1" } : {};
  return {
    spec: { command: node, args: [file], env: { FRIDAY_MESH_FILE: urlFile, ...asNode } },
    url,
    urlFile,
    close: () => {
      open = false;
      handlers.delete(token);
      for (const c of askedBy.get(token)?.values() ?? []) if (!c.done) c.stop.abort();
      askedBy.delete(token);
      for (const f of [urlFile, listFile])
        try {
          rmSync(f, { force: true });
        } catch {
          // Already gone with its folder: nothing to read it from.
        }
    },
  };
}

/** The list kept for the address in `urlFile` (or a sandbox's own address file, `.box.url`). */
export const keptListFile = (urlFile: string) => urlFile.replace(/(\.box)?\.url$/, ".tools.json");

/**
 * The same server for a tool in Friday's Docker sandbox (spec 32 phase 4): the container reaches this computer's loopback as
 * host.docker.internal (Docker Desktop, and Colima with --add-host host-gateway, both checked live), so it gets a URL file of its own
 * naming that host, mounted read-only beside the shim, and runs the shim with the image's own node. Its token is the lane's own.
 */
export async function boxedMcp(f: { url: string; urlFile: string }): Promise<{ spec: FridayMcp; mounts: string[] }> {
  const boxFile = f.urlFile.replace(/\.url$/, ".box.url");
  await writeFile(boxFile, f.url.replace("http://127.0.0.1:", "http://host.docker.internal:"), { mode: 0o600 });
  // The list kept beside it, for a container that starts while Friday is away. Docker makes a folder of a mount that isn't there.
  const listFile = keptListFile(boxFile);
  await writeFile(listFile, "{}", { mode: 0o600, flag: "wx" }).catch(() => {});
  const shim = shimPath();
  return { spec: { command: "node", args: [shim], env: { FRIDAY_MESH_FILE: boxFile } }, mounts: [shim, boxFile, listFile] };
}

// ── how each tool is told about it ──────────────────────────────────

/** Claude Code: `--mcp-config` takes the JSON itself, beside the person's own servers (no --strict-mcp-config). */
export const claudeConfig = (f: FridayMcp) => JSON.stringify({ mcpServers: { friday: { type: "stdio", command: f.command, args: f.args, env: f.env } } });

/** A TOML value from a string, a list or a table of strings: JSON's string escapes are TOML's too. */
const toml = (v: string | string[] | Record<string, string>): string =>
  typeof v === "string" ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(", ")}]` : `{${Object.entries(v).map(([k, x]) => `${k} = ${JSON.stringify(x)}`).join(", ")}}`;

/**
 * Codex: `-c` settings before the subcommand, which it applies to every subcommand. Its env given whole, since Codex starts an
 * MCP server with only a few of its own variables. A tool call may wait for another agent's answer, so it is given 16 minutes
 * (an ask waits 15 at most) where Codex's own default is one.
 */
export const codexConfig = (f: FridayMcp): string[] => [
  "-c",
  `mcp_servers.friday.command=${toml(f.command)}`,
  "-c",
  `mcp_servers.friday.args=${toml(f.args)}`,
  "-c",
  `mcp_servers.friday.env=${toml(f.env)}`,
  "-c",
  "mcp_servers.friday.tool_timeout_sec=960",
];

/** An ACP tool: one more server passed with the conversation (`session/new`), as the project's own are (mcp-servers.ts). */
export const acpEntry = (f: FridayMcp) => ({ name: "friday", command: f.command, args: f.args, env: Object.entries(f.env).map(([name, value]) => ({ name, value })) });

/** Amp: its `--mcp-config`, a map of servers by name. */
export const ampConfig = (f: FridayMcp) => JSON.stringify({ friday: { command: f.command, args: f.args, env: f.env } });

/**
 * Cursor's headless agent takes no MCP flag and reads ~/.cursor/mcp.json, so the server is named there, once, without its URL:
 * the script finds that in FRIDAY_MESH_URL, which the runner sets on Cursor's own process and Cursor passes on. Started outside
 * Friday it offers nothing. A file that isn't plain JSON (comments, a typo) is left alone rather than rewritten.
 */
export async function ensureCursorEntry(f: FridayMcp): Promise<void> {
  const file = path.join(personHome(), ".cursor", "mcp.json");
  const text = await readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? "" : null));
  if (text === null) return;
  let j: { mcpServers?: Record<string, unknown> };
  try {
    j = text.trim() ? JSON.parse(text) : {};
  } catch {
    return;
  }
  const want = { command: f.command, args: f.args, ...(f.env.ELECTRON_RUN_AS_NODE ? { env: { ELECTRON_RUN_AS_NODE: "1" } } : {}) };
  if (JSON.stringify(j.mcpServers?.friday) === JSON.stringify(want)) return;
  j.mcpServers = { ...(j.mcpServers ?? {}), friday: want };
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(j, null, 2)}\n`);
}
