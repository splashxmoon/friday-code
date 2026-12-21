import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { accountEnv, preferredAccount } from "./accounts.js";
import { childEnv, findBin, launcher } from "./adapters.js";
import { anthropicKey } from "./own-models.js";
import { execCli } from "./spawn-cli.js";

/**
 * Whether this person's Claude account can run Claude Mythos 5.2 (Arun, 2026-12-02: "can you add mythos support for my friday...
 * like check if the user has CVP and access first"); in the open-source edition too since 2026-12-21.
 *
 * Mythos is offered per verified organization, through Anthropic's Cyber Verification Program, and nothing documents what an
 * account without it is told. So it is asked the only honest way: Claude Code itself, signed in as the person, runs one tiny turn
 * on it, the way Friday always runs Claude Code (its token is never read here: own-plan.ts). When that can't tell, and the person
 * gave Friday an Anthropic key of their own (Settings › Models), that key is asked. "Couldn't tell" is never said as "no".
 *
 * The answer is kept a day in ~/.friday/mythos-access.json: a check spends a few tokens of the person's own usage, so it runs when
 * they press Check access (the model menu, searching "mythos"). Never on its own. A yes opens Mythos 5.2 and the earlier ones.
 */

export const MYTHOS_MODEL = "claude-mythos-5-2";
export type MythosState = "yes" | "no" | "unknown";
export interface MythosAccess {
  state: MythosState;
  checkedAt: number;
  why?: string;
  /** What answered: Claude Code under the person's sign-in, or their own Anthropic key. */
  via?: "claude-code" | "api-key";
}

export const MYTHOS_TTL_MS = 24 * 60 * 60_000;
const PROBE_MS = 60_000;
const PROMPT = "Reply with the word ok";

const dir = () => process.env.FRIDAY_STATE_DIR || path.join(homedir(), ".friday");
const file = () => path.join(dir(), "mythos-access.json");

/** A refusal that is about this account and this model, not about signing in, limits or the network. */
const NO_ACCESS = /may not have access|(?:don't|do not|doesn't|does not) have access|no access|not (?:available|allowed|enabled|permitted|entitled)|isn't available|permission|forbidden|verification|retention/i;
const SIGNED_OUT = /not logged in|please run \/login|log ?in|sign(?:ed)? ?in|authenticat|invalid api key|oauth token|credential/i;
const LIMITED = /usage limit|rate limit|limit reached|overloaded|too many requests|credit balance|quota/i;

const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 240);

/** What one `claude -p --output-format json` run on Mythos says about access. */
export function fromClaudeRun(r: { code: number; stdout: string; stderr: string; timedOut?: boolean }): { state: MythosState; why?: string } {
  if (r.timedOut) return { state: "unknown", why: `Claude Code didn't answer in ${PROBE_MS / 1000}s.` };
  let j: Record<string, any> | null = null;
  for (const line of r.stdout.split(/\r?\n/).reverse()) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      const o = JSON.parse(t);
      if (o && typeof o === "object" && o.type === "result") {
        j = o;
        break;
      }
    } catch {
      // Not the result line.
    }
  }
  const text = short(j ? (typeof j.result === "string" ? j.result : "") : `${r.stdout} ${r.stderr}`);
  if (!j) {
    if (SIGNED_OUT.test(text)) return { state: "unknown", why: "Claude Code isn't signed in." };
    if (/unknown option|unrecognized option|error: option/i.test(text)) return { state: "unknown", why: `This Claude Code can't run the check: ${text}` };
    return { state: "unknown", why: text ? `Claude Code said: ${text}` : `Claude Code ended without an answer (exit ${r.code}).` };
  }
  const status = typeof j.api_error_status === "number" ? j.api_error_status : null;
  const type = typeof j.api_error_type === "string" ? j.api_error_type : "";
  if (!j.is_error) {
    const used = Object.keys((j.modelUsage as Record<string, unknown>) ?? {});
    // Claude Code ran it on Mythos itself, not some fallback.
    if (used.some((m) => /mythos/i.test(m))) return { state: "yes" };
    return { state: "unknown", why: used.length ? `Claude Code answered on ${used.join(", ")}, not Mythos.` : "Claude Code answered without saying which model ran." };
  }
  if (status === 401 || type === "authentication_error" || (!status && SIGNED_OUT.test(text))) return { state: "unknown", why: "Claude Code isn't signed in." };
  if (status === 429 || status === 529 || type === "rate_limit_error" || type === "overloaded_error" || LIMITED.test(text)) return { state: "unknown", why: "Claude Code is at a usage or rate limit right now." };
  if (status === 403 || status === 404 || type === "permission_error" || type === "not_found_error") return { state: "no", why: text || "Anthropic refused the model for this account." };
  if (status === 400 && NO_ACCESS.test(text)) return { state: "no", why: text };
  // Refused before Anthropic was asked: this Claude Code doesn't take the name, which says nothing about the account.
  if (!status && /unrecognized|unknown model|invalid model|not a valid model/i.test(text)) return { state: "unknown", why: `This Claude Code doesn't take ${MYTHOS_MODEL}: update Claude Code. (${text})` };
  return { state: "unknown", why: text || `Claude Code ended with an error${status ? ` (${status})` : ""}.` };
}

/** What Anthropic's model list for a key says: listed is yes; not listed is no answer yet (the list may leave it out). */
export function fromModelList(status: number, body: unknown): MythosState | "unlisted" {
  if (status === 200) {
    const data = (body as { data?: { id?: unknown }[] } | null)?.data;
    return Array.isArray(data) && data.some((m) => m?.id === MYTHOS_MODEL) ? "yes" : "unlisted";
  }
  return "unknown";
}

/** What one minimal Messages call with a key says. */
export function fromMessages(status: number, body: unknown): { state: MythosState; why?: string } {
  const err = (body as { error?: { type?: string; message?: string } } | null)?.error;
  const msg = short(err?.message ?? "");
  if (status === 200) return { state: "yes" };
  if (status === 401) return { state: "unknown", why: "Anthropic refused your saved key." };
  if (status === 403 || status === 404 || err?.type === "permission_error" || err?.type === "not_found_error") return { state: "no", why: msg || "Anthropic refused the model for this key's organization." };
  if (status === 400 && NO_ACCESS.test(msg)) return { state: "no", why: msg };
  if (status === 429 || status === 529) return { state: "unknown", why: "Anthropic is rate limiting your key right now." };
  return { state: "unknown", why: msg || `Anthropic answered ${status}.` };
}

/** A kept answer still good at `now`: a day old at most. */
export const fresh = (a: MythosAccess | null, now = Date.now()): a is MythosAccess => !!a && now - a.checkedAt < MYTHOS_TTL_MS && a.checkedAt <= now;

export async function readMythos(): Promise<MythosAccess | null> {
  try {
    const j = JSON.parse(await readFile(file(), "utf8")) as MythosAccess;
    return j && (j.state === "yes" || j.state === "no" || j.state === "unknown") && typeof j.checkedAt === "number" ? j : null;
  } catch {
    return null;
  }
}

async function keep(a: MythosAccess): Promise<MythosAccess> {
  await mkdir(dir(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(a, null, 2), { mode: 0o600 });
  await rename(tmp, file());
  return a;
}

async function askClaudeCode(): Promise<{ state: MythosState; why?: string }> {
  const bin = await findBin("claude");
  if (!bin) return { state: "unknown", why: "Claude Code isn't installed here." };
  const how = await launcher(bin);
  const account = await preferredAccount("claude").catch(() => undefined);
  const env = { ...childEnv(), ...how.env, ...accountEnv("claude", account) };
  // One turn, no tools, no MCP servers, nothing kept, a one-line system prompt: the cheapest turn Claude Code runs.
  const args = [...how.prefix, "-p", PROMPT, "--model", MYTHOS_MODEL, "--output-format", "json", "--no-session-persistence", "--strict-mcp-config", "--system-prompt", "Reply with the word ok.", "--tools", ""];
  const started = Date.now();
  const r = await execCli(how.command, args, { env, cwd: tmpdir(), timeoutMs: PROBE_MS });
  return fromClaudeRun({ ...r, timedOut: r.code === -1 && Date.now() - started >= PROBE_MS - 500 });
}

async function askKey(key: string): Promise<{ state: MythosState; why?: string }> {
  const headers = { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" };
  const call = async (url: string, init: RequestInit = {}) => {
    const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(20_000) });
    return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
  };
  try {
    const list = await call("https://api.anthropic.com/v1/models?limit=1000");
    const listed = fromModelList(list.status, list.body);
    if (listed === "yes") return { state: "yes" };
    if (list.status === 401) return { state: "unknown", why: "Anthropic refused your saved key." };
    const m = await call("https://api.anthropic.com/v1/messages", { method: "POST", body: JSON.stringify({ model: MYTHOS_MODEL, max_tokens: 1, messages: [{ role: "user", content: PROMPT }] }) });
    return fromMessages(m.status, m.body);
  } catch (e) {
    return { state: "unknown", why: `Couldn't reach Anthropic: ${short(e instanceof Error ? e.message : String(e))}` };
  }
}

let running: Promise<MythosAccess> | null = null;

/**
 * Mythos access. `force`: ask now (Check access). `stale`: ask only when a kept answer is over a day old (the setting opened).
 * Otherwise, and whenever the kept answer is fresh, what is kept, null when it was never checked. One check at a time.
 */
export async function mythosAccess(o: { force?: boolean; stale?: boolean } = {}): Promise<MythosAccess | null> {
  const had = await readMythos();
  if (!o.force && (fresh(had) || !o.stale || !had)) return had;
  running ??= (async () => {
    let got = await askClaudeCode().catch((e: Error) => ({ state: "unknown" as const, why: short(e.message) }));
    let via: MythosAccess["via"] = "claude-code";
    if (got.state === "unknown") {
      const key = await anthropicKey().catch(() => undefined);
      if (key) {
        const k = await askKey(key);
        if (k.state !== "unknown") ((got = { ...k, why: [k.why, `Checked with your own Anthropic key: Claude Code couldn't tell (${got.why}).`].filter(Boolean).join(" ") }), (via = "api-key"));
      }
    }
    return keep({ state: got.state, checkedAt: Date.now(), ...(got.why ? { why: got.why } : {}), via });
  })().finally(() => (running = null));
  return running;
}
