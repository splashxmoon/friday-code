/**
 * Claude Code asked by its own Stop hook, as it is about to end its turn, whether Friday knows of something still to do (Arun,
 * 2026-12-22: "so we dont need to rely much on friday like nudges ... more reliable because it is claude native"). Held, it goes on in
 * the same turn with one short sentence; otherwise it ends and nothing is added to the conversation.
 *
 * An `http` hook to this runner on 127.0.0.1: no process is started for it. The settings are one file written before the tool starts
 * and never changed, named on the command line, so the kept process isn't started again and the key in it is in no process list. The key
 * is this lane's own and opens nothing else. What decides is the server's (engine/hub.ts stopAsked, stop-hook.ts); here, any doubt (no
 * server, no answer in time, a body that can't be read) is an empty answer, and the turn ends as it would have.
 */
import { randomBytes } from "node:crypto";
import type http from "node:http";
import { CODEX_HOOK_FROM } from "./codex-hook.js";
import { COPILOT_HOOK_FROM } from "./copilot-hook.js";
import { MUSE_HOOK_FROM } from "./muse-hook.js";
import { PI_HOOK_FROM } from "./pi-hook.js";
import { QWEN_HOOK_FROM } from "./qwen-hook.js";
import { older } from "./tool-updates.js";
import { toolVersion, type VersionAt } from "./tool-version.js";

/** The first Claude Code whose Stop event says what still runs in the background (`background_tasks`); http hooks are older. */
export const STOP_HOOK_FROM = "2.1.145";
/** What this runner waits for the server (20 seconds to decide in, stop-hook.ts), and what Claude Code waits for this runner. */
const STOP_RUNNER_MS = 24_000;
const STOP_HOOK_S = 30;
const HEADER = "x-friday-hook";
export const STOP_PATH = "/hook/stop";
const MAX_BODY = 1024 * 1024;

/** What a Stop event says, as the server is asked it. What a tool's event leaves out, the runner reads from its turn (onStopHook). */
export interface StopAsk {
  said: string;
  /** Work of its own still running, or a wake-up it set itself: it is waiting, and carries on by itself. */
  waiting: boolean;
  /** Which of the tool's conversations asks, when it says. */
  conversation?: string;
}
type Ask = (a: StopAsk, signal: AbortSignal) => Promise<string>;
/** Each lane's, by its key, with the questions still waiting. */
const asks = new Map<string, { ask: Ask; waiting: Set<AbortController> }>();

export interface LaneHook {
  hooks: Record<string, unknown>;
  at: { url: string; headers: Record<string, string> };
  /** The question it is waiting on now, answered with nothing: the turn was stopped, and Copilot's ends only once its hook has. */
  drop(): void;
  close(): void;
}
/**
 * One lane's way in for its Stop hook: as Claude Code's `hooks`, and as where to ask, for a tool that runs a command (hook-script.ts).
 * `close` takes the key back.
 */
export function openStopHook(origin: string, ask: Ask): LaneHook {
  const key = randomBytes(24).toString("base64url");
  const lane = { ask, waiting: new Set<AbortController>() };
  asks.set(key, lane);
  const at = { url: `${origin}${STOP_PATH}`, headers: { [HEADER]: key } };
  return {
    hooks: { Stop: [{ hooks: [{ type: "http", ...at, timeout: STOP_HOOK_S }] }] },
    at,
    drop: () => lane.waiting.forEach((c) => c.abort()),
    close: () => void asks.delete(key),
  };
}

export function stopAsk(e: Record<string, unknown>): StopAsk {
  const some = (v: unknown) => Array.isArray(v) && v.length > 0;
  return { said: typeof e.last_assistant_message === "string" ? e.last_assistant_message.slice(-4000) : "", waiting: some(e.background_tasks) || some(e.session_crons) || some(e.crons), ...(typeof e.session_id === "string" ? { conversation: e.session_id } : {}) };
}

/** The Stop event answered: `{"decision":"block","reason"}` to go on, or nothing. Never an error the tool could trip over. */
export async function answerStop(req: http.IncomingMessage, res: http.ServerResponse, waitMs = STOP_RUNNER_MS): Promise<void> {
  const key = req.headers[HEADER];
  const lane = typeof key === "string" ? asks.get(key) : undefined;
  if (!lane || req.method !== "POST") return void res.writeHead(404).end();
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return void res.writeHead(413).end();
  }
  const end = (reason: string) => void res.writeHead(200, { "content-type": "application/json" }).end(reason ? JSON.stringify({ decision: "block", reason }) : "");
  let e: Record<string, unknown>;
  try {
    e = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return end("");
  }
  // A helper of the tool's own ending its part (Copilot asks for those too) is not the turn's end.
  if (!e || typeof e !== "object" || e.hook_event_name !== "Stop" || e.agent_id) return end("");
  const over = new AbortController();
  lane.waiting.add(over);
  const timer = setTimeout(() => over.abort(), waitMs);
  // The tool stopped waiting (the person's Stop ended it): the server is told, and nothing is held.
  res.on("close", () => over.abort());
  const late = new Promise<string>((r) => over.signal.addEventListener("abort", () => r(""), { once: true }));
  const reason = await Promise.race([lane.ask(stopAsk(e), over.signal).catch(() => ""), late]);
  clearTimeout(timer);
  lane.waiting.delete(over);
  if (!res.destroyed) end(reason);
}

/** The tools that take the hook: from which version, and where one says it in the path it is installed at (its folder, its npm package). */
const TAKES: Record<string, VersionAt & { from: string }> = {
  claude: { from: STOP_HOOK_FROM, folder: /[\\/](?:versions|claude-code(?:@[\w.]+)?)[\\/](\d+\.\d+\.\d+)(?:[\\/]|$)/, pkg: /^(.*[\\/]@anthropic-ai[\\/]claude-code)[\\/]/ },
  codex: { from: CODEX_HOOK_FROM, folder: /[\\/]codex[\\/](\d+\.\d+\.\d+)(?:[\\/]|$)/, pkg: /^(.*[\\/]@openai[\\/]codex)[\\/]/ },
  copilot: { from: COPILOT_HOOK_FROM, folder: /[\\/]copilot(?:-cli)?[\\/](\d+\.\d+\.\d+)(?:[\\/]|$)/, pkg: /^(.*[\\/]@github[\\/]copilot)[\\/]/ },
  // Asked which it is, Muse's own launcher would look for a newer one and put it in.
  muse: { from: MUSE_HOOK_FROM, folder: /[\\/]muse-bin-(\d+\.\d+\.\d+)(?:-[\w.]+)?$/, pkg: /^$/, env: { MUSE_NO_AUTO_UPDATE: "1" } },
  qwen: { from: QWEN_HOOK_FROM, folder: /[\\/]qwen-code[\\/](\d+\.\d+\.\d+)(?:[\\/]|$)/, pkg: /^(.*[\\/]@qwen-code[\\/]qwen-code)[\\/]/ },
  pi: { from: PI_HOOK_FROM, folder: /[\\/]pi-coding-agent[\\/](\d+\.\d+\.\d+)(?:[\\/]|$)/, pkg: /^(.*[\\/]@earendil-works[\\/]pi-coding-agent)[\\/]/ },
};

/**
 * Whether a lane's coding tool is given the Stop hook: not in a sandbox, which can't reach this computer's 127.0.0.1, and a
 * version known to have what it needs. An older Claude Code can refuse a whole settings file for a hook it doesn't know, the write
 * guard with it.
 */
export async function stopHookWanted(o: { tool?: string; sandbox?: unknown }, bin: string | undefined): Promise<boolean> {
  const takes = TAKES[o.tool ?? ""];
  if (!takes || o.sandbox || !bin || process.env.FRIDAY_NO_STOP_HOOK) return false;
  const v = await toolVersion(bin, takes);
  return !!v && !older(v, takes.from);
}

/** One settings value from the hooks of each (the write guard's, the Stop hook's); null with none. */
export function joinHooks(...all: (string | Record<string, unknown> | null)[]): string | null {
  const hooks = Object.assign({}, ...all.map((h) => (typeof h === "string" ? (JSON.parse(h) as { hooks: object }).hooks : (h ?? {})))) as Record<string, unknown>;
  return Object.keys(hooks).length ? JSON.stringify({ hooks }) : null;
}
