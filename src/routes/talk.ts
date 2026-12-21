/**
 * Talk to Friday's routes (src/talk.ts):
 *  - POST /api/talk/reply: one reply in the talk, asked of the person's own coding tool through the runner (askCli, lean, a scratch
 *    folder, plan mode), the way the terminal helper and Deep Dive ask; streamed back as it is written (server-sent events), so the
 *    page speaks each sentence as it ends.
 *  - GET /api/talk/hear: for tests only (E2E_HEAR set), the stand-in hearing engine run here, its lines as server-sent events. The
 *    real engines run in the desktop shell (local/desktop-hear.ts), never through the server.
 * In its own file, so app.ts needs one line to serve it (see TalkDeps).
 */
import type http from "node:http";
import { parseReply, TALK_SYSTEM, talkPrompt, type TalkContext, type TalkJob, type TalkThread } from "../talk.js";
import { localeFor } from "../hear-pick.js";
import { runHear, type HearRun } from "../hear-run.js";
import { json, readJson } from "../http-util.js";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool } from "../types.js";

export interface TalkDeps {
  identity: (req: http.IncomingMessage) => Promise<{ id: string; name: string } | null>;
  /** A call to the asker's computer: callHost(method, params, { ...hostCtx(me), progress }). */
  host: (me: { id: string; name: string }, method: string, params: Record<string, unknown>, onProgress?: (v: unknown) => void) => Promise<unknown>;
}

/** The order a coding tool is picked in when the page names none that can answer: the terminal helper's (term-ask.ts). */
const ORDER: EngineTool[] = ["claude", "codex", "cursor", "devin", "opencode"];
/** A spoken reply is short: half a minute for the tool to answer, the cold start included. */
const REPLY_MS = 45_000;

/** At most this many replies from one person in ten minutes: a talk is a few minutes, not a way to run a model all day. */
const LIMIT = 90;
const asked = new Map<string, number[]>();
function allowed(key: string, now = Date.now()): boolean {
  const recent = (asked.get(key) ?? []).filter((t) => now - t < 10 * 60_000);
  if (recent.length >= LIMIT) return (asked.set(key, recent), false);
  asked.set(key, [...recent, now]);
  return true;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

/** What the page sent, cleaned: the talk, what is on this computer, the jobs so far. */
export function cleanTalk(body: Record<string, unknown>): TalkContext {
  return {
    turns: list(body.turns, 60).map((t) => ({ who: t.who === "friday" ? ("friday" as const) : ("you" as const), text: str(t.text, 4000) })).filter((t) => t.text.trim()),
    projects: list(body.projects, 30).map((p) => ({ name: str(p.name, 120), ...(str(p.branch, 120) ? { branch: str(p.branch, 120) } : {}) })).filter((p) => p.name),
    mates: list(body.mates, 30).map((m) => ({ name: str(m.name, 60), ...(str(m.lane, 200) ? { lane: str(m.lane, 200) } : {}) })).filter((m) => m.name),
    tools: (Array.isArray(body.tools) ? body.tools : []).filter((t): t is string => typeof t === "string").map((t) => t.slice(0, 40)).slice(0, 12),
    sessions: list(body.sessions, 20).map((s) => ({ title: str(s.title, 120), ...(str(s.tool, 40) ? { tool: str(s.tool, 40) } : {}), ...(str(s.project, 120) ? { project: str(s.project, 120) } : {}) })).filter((s) => s.title),
    jobs: parseReply(`JOBS: ${JSON.stringify(Array.isArray(body.jobs) ? body.jobs.slice(0, 12) : [])}`, []).jobs as TalkJob[],
    ...threadOf(body.thread),
  };
}

/** The coding thread the talk opened in, when the page says one: its agent's tool name, at least. */
function threadOf(raw: unknown): { thread?: TalkThread } {
  const [t] = list([raw], 1);
  const tool = t ? str(t.tool, 40) : "";
  if (!t || !tool) return {};
  const thread: TalkThread = { tool };
  for (const [k, max] of [["project", 120], ["branch", 120], ["title", 160], ["lastUser", 600], ["status", 60]] as const) if (str(t[k], max)) thread[k] = str(t[k], max);
  return { thread };
}

/**
 * The model each coding tool splits a talk with, when it is not the tool's own default: Claude Code's top model by its alias (an
 * answer that says the model can't be had is asked again on the tool's default). Codex and the others already default to their top model, so are left alone.
 */
export const STRONG: Partial<Record<EngineTool, string>> = { claude: "opus" };

/** One hearing by the stand-in per page, for tests: GET opens it, POST …/stop or closing the stream ends it. */
const standIns = new Map<string, HearRun>();

/** Answers /api/talk/*; false when the request isn't one. */
export async function talkRoutes(d: TalkDeps, req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
  if (!url.pathname.startsWith("/api/talk/")) return false;
  const me = await d.identity(req);
  if (!me) return void json(res, 401, { error: "Sign in first." }), true;

  if (url.pathname === "/api/talk/reply" && req.method === "POST") {
    const body = (await readJson(req).catch(() => null)) as Record<string, unknown> | null;
    if (!body) return void json(res, 400, { error: "That body is not JSON." }), true;
    const talk = cleanTalk(body);
    if (!talk.turns.length || talk.turns.at(-1)!.who !== "you") return void json(res, 400, { error: "Say something first." }), true;
    if (!allowed(me.id)) return void json(res, 429, { error: "That's a lot of talking. Give it a few minutes." }), true;
    // The coding tool: the page's pick when it can answer, else the first signed-in one in the terminal helper's order.
    let usable: EngineTool[] = [];
    try {
      const listed = (await d.host(me, "tools", {})) as { tools?: { tool: EngineTool; path: string | null; loggedIn: boolean | null; unavailable?: string }[] };
      const rank = (t: EngineTool) => (ORDER.indexOf(t) < 0 ? 99 : ORDER.indexOf(t));
      usable = (listed.tools ?? []).filter((t) => ENGINE_TOOLS.includes(t.tool) && t.path && t.loggedIn !== false && !t.unavailable).map((t) => t.tool).sort((a, b) => rank(a) - rank(b));
    } catch {
      return void json(res, 503, { error: "Couldn't reach a coding tool on this computer." }), true;
    }
    const want = str(body.tool, 20) as EngineTool;
    const tool = usable.includes(want) ? want : usable[0];
    if (!tool) return void json(res, 409, { error: "No coding tool here is signed in, so nobody can answer. Sign in to Claude Code, Codex or Cursor in Friday." }), true;

    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" });
    const send = (e: unknown) => void (res.writableEnded || res.write(`data: ${JSON.stringify(e)}\n\n`));
    send({ type: "tool", tool, name: ENGINE_NAMES[tool] });
    try {
      // Nothing is said back (Arun, 2026-12-20: "no talking back"): only the jobs list, when the answer is whole.
      // A stronger model for this ask than Friday's own background calls (Arun, 2026-12-20: "more accurate with the jobs"): who
      // takes what, and whether to ask, need judgment. Where the tool's top model can't be had, its own default.
      const model = STRONG[tool];
      const ask = (m?: string) => d.host(me, "ask", { tool, system: TALK_SYSTEM, prompt: talkPrompt(talk), lean: true, timeoutMs: REPLY_MS, ...(m ? { model: m } : {}) }) as Promise<{ text?: string }>;
      const r = model ? await ask(model).catch((e: Error) => (/model/i.test(String(e?.message)) ? ask() : Promise.reject(e))) : await ask();
      const got = parseReply(String(r?.text ?? ""), talk.jobs);
      send({ type: "done", jobs: got.jobs, listed: got.listed });
    } catch (e) {
      console.warn("[talk]", e instanceof Error ? e.message : e);
      send({ type: "error", error: /timed? ?out|code null|SIGTERM|killed/i.test(String((e as Error)?.message)) ? `${ENGINE_NAMES[tool]} took too long to split that up. Keep talking, or say it again.` : `${ENGINE_NAMES[tool]} couldn't split that up this time. Keep talking, or say it again.` });
    }
    res.end();
    return true;
  }

  // The stand-in hearing engine, for tests only.
  if (url.pathname === "/api/talk/hear" && req.method === "GET") {
    const script = process.env.E2E_HEAR;
    if (!script) return void json(res, 404, { error: "Not here." }), true;
    standIns.get(me.id)?.kill();
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform" });
    const words = (url.searchParams.get("words") ?? "").split("\n").map((w) => w.slice(0, 60)).filter(Boolean).slice(0, 100);
    const run = runHear(process.execPath, [script], { language: localeFor(url.searchParams.get("language") ?? "en"), words }, (ev) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`);
      if (ev.type === "end") {
        if (standIns.get(me.id) === run) standIns.delete(me.id);
        res.end();
      }
    });
    standIns.set(me.id, run);
    res.on("close", () => (standIns.get(me.id) === run ? (run.kill(), standIns.delete(me.id)) : undefined));
    return true;
  }
  if (url.pathname === "/api/talk/hear/stop" && req.method === "POST") {
    if (!process.env.E2E_HEAR) return void json(res, 404, { error: "Not here." }), true;
    const run = standIns.get(me.id);
    if (url.searchParams.get("how") === "cancel") run?.kill();
    else run?.stop();
    return void json(res, 200, { ok: !!run }), true;
  }
  if (url.pathname === "/api/talk/hear" && req.method === "HEAD") {
    // 204 says a stand-in hears here; 200 says there is none. Not a 404: the page asks this on every start of Settings › Voice and
    // of a talk, and a 404 is a console error in every normal run.
    res.writeHead(process.env.E2E_HEAR ? 204 : 200).end();
    return true;
  }
  return void json(res, 404, { error: "Not here." }), true;
}
