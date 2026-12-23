import { createReadStream } from "node:fs";
import { open, readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import * as zlib from "node:zlib";
import { objectShape, readJson, writeAtomic } from "../safe-file.js";
import { plainModel } from "../plain-model.js";
import { claudeHourWrite, HAIKU_LONG, priceFor } from "../spend-price.js";
import { accountDir, accountsRoot, listAccounts, toolHome, type AccountTool } from "./accounts.js";
import { accountEmail } from "./limits.js";
import { sqliteRows } from "./tool-limits.js";

/**
 * What every account of every coding tool on this computer has used, in Friday or not, for the new thread page.
 *
 * Read from the logs the tools keep themselves: Claude Code's and Codex's transcripts, OpenCode's database. Only the model, the time,
 * the folder, the account's id and the token counts are taken from them, never a word of what was said, and nothing leaves this
 * computer. The first read goes through all of them (it can be tens of GB); after it each file is read from where it ended last time
 * (~/.friday/usage-logs.json), so a reply is still counted once its tool has cleaned the transcript away.
 *
 * - Claude Code's tokens are what its own Stats screen says for each account (stats-cache.json beside the transcripts), so the figure
 *   here is the one in the terminal, days whose transcripts are gone included. The days after that file ends, an account without one, and one this can't read: the
 *   transcripts. A day is only ever taken from one of the two.
 * - Dollars are priced from the transcripts, each reply once: until lately Stats counted most replies more than once, and would come
 *   to about double. A day with no transcript left is priced from Stats less those repeats, and is said to be approximate.
 * - One reply is several lines in a transcript, and is copied into another when a conversation is carried on: counted once, by its id.
 * - Codex moves the threads it is done with to a folder of their own (archived_sessions) and packs older ones (.jsonl.zst): both read.
 * - Accounts can share one folder of transcripts (accounts.ts links them): each folder is one account here, wherever it is linked from.
 */

export const USAGE_RANGES = [7, 30, 90] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];
export type LogTool = "claude" | "codex" | "opencode";

export interface UsageRow {
  key: string;
  name: string;
  tool: LogTool;
  tokens: number;
  usd: number;
}
export interface UsageTotal {
  tokens: number;
  /** At the models' API list prices. */
  usd: number;
  /** Tokens of models with no known list price: in `tokens`, not in `usd`. */
  unpriced: number;
  cacheRead: number;
  output: number;
  /** Of `usd`, what was worked out from Claude Code's Stats, its transcripts being gone. */
  approx: number;
  /** What reading from the cache, not afresh, came to less. */
  saved: number;
  tools: UsageRow[];
  models: UsageRow[];
  /** From the transcripts still counted here alone: Stats doesn't say where. */
  projects: UsageRow[];
  accounts: UsageRow[];
}
export interface AllUsage {
  /** Still going through the logs: how far, 0 to 1. Null once it is up to date. */
  reading: number | null;
  /** When what is here was counted (ms), 0 before the first count. */
  at: number;
  /** Ninety days, oldest first, in this computer's own days: each tool's [dollars, tokens]. */
  days: [string, Partial<Record<LogTool, [number, number]>>][];
  ranges: Record<UsageRange, UsageTotal> | null;
}

const DAY = 86_400_000;
const KEPT_DAYS = 92;
const CHUNK = 4 * 1024 * 1024;
/** How old a count may be before it is made again; a test sets its own. */
const freshMs = () => Number(process.env.FRIDAY_USAGE_FRESH_MS) || 60_000;

/** A session: [its id, the folder of logs it is in, where it ran, its tool]. */
type Sess = [string, string, string, LogTool];
/** One reply: [minute, model, session, fresh in, written to the cache for five minutes, for an hour, read from it, out]. */
type Reply = [number, number, number, number, number, number, number, number];
/** How far a file was read, and what the lines before said of the ones to come. */
interface FileAt {
  size: number;
  mtime: number;
  at: number;
  /** The last reply read: said again on the next line, it is a repeat. */
  id?: string;
  model?: string;
  sid?: string;
  cwd?: string;
}
interface Store {
  v: 2;
  models: string[];
  sessions: Sess[];
  files: Record<string, FileAt>;
  replies: Record<string, Reply>;
  /** By folder of logs: the tokens on every line, and on each reply's first, for how often a reply is said again. */
  lines: Record<string, [number, number]>;
}
const empty = (): Store => ({ v: 2, models: [], sessions: [], files: {}, replies: {}, lines: {} });

const storeFile = () => path.join(process.env.FRIDAY_STATE_DIR || path.join(homedir(), ".friday"), "usage-logs.json");

interface Root {
  tool: "claude" | "codex";
  /** The folder the logs are in, links followed. */
  dir: string;
  /** Where Codex puts the ones it has archived, links followed: this account's too. */
  archive?: string;
  /** The folders of the accounts that keep them there. */
  homes: string[];
}

/** Every folder of transcripts here, each once: the tool's own, the accounts' Friday added, and other Claude Code folders beside ~/.claude. */
export async function logRoots(): Promise<Root[]> {
  const out = new Map<string, Root>();
  const add = async (tool: Root["tool"], home: string) => {
    const archive = tool === "codex" ? await realpath(path.join(home, "archived_sessions")).catch(() => undefined) : undefined;
    const dir = (await realpath(path.join(home, tool === "claude" ? "projects" : "sessions")).catch(() => null)) ?? archive;
    if (!dir) return;
    const had = out.get(dir);
    if (had) had.homes.push(home);
    else out.set(dir, { tool, dir, archive, homes: [home] });
  };
  const under = (dir: string) => readdir(dir).catch(() => [] as string[]);
  for (const [tool, dot] of [["claude", ".claude"], ["codex", ".codex"]] as const) {
    await add(tool, path.join(homedir(), dot));
    if (toolHome(tool) !== path.join(homedir(), dot)) await add(tool, toolHome(tool));
    for (const id of (await under(path.join(accountsRoot(), tool))).sort()) await add(tool, accountDir(tool, id));
  }
  for (const n of (await under(homedir())).sort()) if (/^\.claude[-_.]/.test(n)) await add("claude", path.join(homedir(), n));
  return [...out.values()];
}

/** A packed transcript can be read: Node has it since 22.15. */
const UNPACKS = typeof zlib.createZstdDecompress === "function";

async function transcripts(root: Root, since: number): Promise<{ file: string; size: number; mtime: number }[]> {
  const out: { file: string; size: number; mtime: number }[] = [];
  const dirs = new Set([root.dir, root.archive ?? root.dir]);
  const names = (await Promise.all([...dirs].map((dir) => readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])))).flat();
  for (const e of names) {
    if (!e.isFile() || !(e.name.endsWith(".jsonl") || (UNPACKS && e.name.endsWith(".jsonl.zst")))) continue;
    const file = path.join(e.parentPath, e.name);
    const s = await stat(file).catch(() => null);
    if (s && s.mtimeMs >= since) out.push({ file, size: s.size, mtime: s.mtimeMs });
  }
  // Oldest first: a reply copied on into a later conversation is the one's it was first said in.
  return out.sort((a, b) => a.mtime - b.mtime);
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** What marks the lines worth parsing: the rest, nearly all of a transcript, is only stepped over. */
const MARKS = { claude: ['"usage":{'], codex: ['"token_count"', '"turn_context"', '"session_meta"'] };

class Reader {
  private readonly models = new Map<string, number>();
  private readonly sessions = new Map<string, number>();
  constructor(
    readonly s: Store,
    private readonly since: number,
  ) {
    s.models.forEach((m, i) => this.models.set(m, i));
    s.sessions.forEach((x, i) => this.sessions.set(`${x[0]}|${x[3]}`, i));
  }

  private model(name: string): number {
    let i = this.models.get(name);
    if (i === undefined) this.models.set(name, (i = this.s.models.push(name) - 1));
    return i;
  }
  private session(x: Sess): number {
    const k = `${x[0]}|${x[3]}`;
    let i = this.sessions.get(k);
    if (i === undefined) this.sessions.set(k, (i = this.s.sessions.push(x) - 1));
    return i;
  }

  line(tool: Root["tool"], dir: string, at: FileAt, text: string): void {
    let d: Record<string, any>;
    try {
      d = JSON.parse(text) as Record<string, any>;
    } catch {
      return;
    }
    if (!d || typeof d !== "object") return;
    if (tool === "claude") this.claude(dir, at, d);
    else this.codex(dir, at, d);
  }

  private claude(dir: string, at: FileAt, d: Record<string, any>): void {
    const m = d.message;
    const u = d.type === "assistant" ? m?.usage : null;
    const minute = Math.floor(Date.parse(str(d.timestamp)) / 60_000);
    if (!u || !str(m.id) || !str(m.model) || m.model === "<synthetic>" || !(minute * 60_000 >= this.since)) return;
    const hour = num(u.cache_creation?.ephemeral_1h_input_tokens);
    const write = Math.max(num(u.cache_creation_input_tokens), hour);
    const id = `c${str(m.id).slice(-16)}`;
    const all = num(u.input_tokens) + write + num(u.cache_read_input_tokens) + num(u.output_tokens);
    const seen = (this.s.lines[dir] ??= [0, 0]);
    seen[0] += all;
    if (at.id !== id) seen[1] += all;
    at.id = id;
    const had = this.s.replies[id];
    // Said again on its next line, as it stood then: the fullest count is the reply's.
    if (had && had[7] >= num(u.output_tokens)) return;
    const sess = had?.[2] ?? this.session([str(d.sessionId), dir, str(d.cwd), "claude"]);
    this.s.replies[id] = [had?.[0] ?? minute, this.model(m.model), sess, num(u.input_tokens), write - hour, hour, num(u.cache_read_input_tokens), num(u.output_tokens)];
  }

  private codex(dir: string, at: FileAt, d: Record<string, any>): void {
    const p = d.payload ?? {};
    if (d.type === "session_meta") {
      // A conversation carried on starts with the ones it came from: its own is the first.
      at.sid ??= str(p.id);
      at.cwd ??= str(p.cwd);
    } else if (d.type === "turn_context") at.model = str(p.model) || at.model;
    else if (p.type === "token_count" && p.info?.last_token_usage) {
      const u = p.info.last_token_usage;
      const minute = Math.floor(Date.parse(str(d.timestamp)) / 60_000);
      if (!(minute * 60_000 >= this.since)) return;
      // The running total names the reply: it is told again, unchanged, whenever the limits are.
      const id = `x${str(at.sid).slice(-12)}:${num(p.info.total_token_usage?.total_tokens)}`;
      if (this.s.replies[id]) return;
      const read = Math.min(num(u.cached_input_tokens), num(u.input_tokens));
      const write = Math.min(num(u.cache_write_input_tokens), num(u.input_tokens) - read);
      this.s.replies[id] = [minute, this.model(at.model ?? ""), this.session([str(at.sid), dir, str(at.cwd), "codex"]), num(u.input_tokens) - read - write, write, 0, read, num(u.output_tokens)];
    }
  }

  /** A file from where it was read to last, whole lines only: one still being written is read to its end next time. */
  async file(root: Root, f: { file: string; size: number; mtime: number }, step: (bytes: number) => void): Promise<void> {
    const had = this.s.files[f.file];
    if (had && had.size === f.size && had.mtime === f.mtime) return step(f.size);
    if (f.file.endsWith(".zst")) return this.packed(root, f, step);
    // Shorter than it was: written afresh, so read afresh. Its replies are the same ones by their ids.
    const at: FileAt = had && f.size >= had.at ? had : { size: 0, mtime: 0, at: 0 };
    step(at.at);
    const marks = MARKS[root.tool].map((m) => Buffer.from(m));
    const h = await open(f.file, "r");
    try {
      let rest: Buffer = Buffer.alloc(0);
      let pos = at.at;
      while (pos < f.size) {
        const buf = Buffer.allocUnsafe(rest.length + Math.min(CHUNK, f.size - pos));
        rest.copy(buf);
        const { bytesRead } = await h.read(buf, rest.length, buf.length - rest.length, pos);
        if (!bytesRead) break;
        pos += bytesRead;
        step(bytesRead);
        const got = buf.subarray(0, rest.length + bytesRead);
        const end = got.lastIndexOf(10) + 1;
        this.lines(root, at, got.subarray(0, end), marks);
        rest = Buffer.from(got.subarray(end));
        at.at = pos - rest.length;
      }
    } finally {
      await h.close();
    }
    at.size = f.size;
    at.mtime = f.mtime;
    this.s.files[f.file] = at;
  }

  /** A packed one, always from its start: its replies are the ones they were before it was packed, by their ids. */
  private async packed(root: Root, f: { file: string; size: number; mtime: number }, step: (bytes: number) => void): Promise<void> {
    const at: FileAt = { size: f.size, mtime: f.mtime, at: f.size };
    const marks = MARKS[root.tool].map((m) => Buffer.from(m));
    let rest: Buffer[] = [];
    const file = createReadStream(f.file);
    file.on("data", (b) => step(b.length));
    await pipeline(file, zlib.createZstdDecompress(), async (out: AsyncIterable<Buffer>) => {
      for await (const b of out) {
        const end = b.lastIndexOf(10) + 1;
        if (end) {
          this.lines(root, at, Buffer.concat([...rest, b.subarray(0, end)]), marks);
          rest = [];
        }
        if (end < b.length) rest.push(b.subarray(end));
      }
    });
    this.s.files[f.file] = at;
  }

  private lines(root: Root, at: FileAt, b: Buffer, marks: Buffer[]): void {
    const next = marks.map((m) => b.indexOf(m));
    for (;;) {
      let first = -1;
      for (const n of next) if (n >= 0 && (first < 0 || n < first)) first = n;
      if (first < 0) return;
      const start = b.lastIndexOf(10, first) + 1;
      const end = b.indexOf(10, first);
      this.line(root.tool, root.dir, at, b.toString("utf8", start, end));
      for (let i = 0; i < next.length; i++) if (next[i]! >= 0 && next[i]! < end) next[i] = b.indexOf(marks[i]!, end);
    }
  }
}

/** OpenCode's own count, already in a database: asked for by day, model and folder each time. */
async function openCode(since: number): Promise<{ minute: number; model: string; cwd: string; n: number[]; usd: number }[]> {
  const base = process.env.OPENCODE_DATA_DIR || path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "opencode");
  const j = (k: string) => `coalesce(sum(json_extract(m.data, '$.${k}')), 0)`;
  const rows = await sqliteRows(
    path.join(base, process.env.OPENCODE_DB || "opencode.db"),
    `select min(m.time_created) t, json_extract(m.data, '$.modelID') model, s.directory cwd, ${j("tokens.input")} i, ${j("tokens.cache.write")} w, ${j("tokens.cache.read")} r, ${j("tokens.output")} o, ${j("tokens.reasoning")} z, ${j("cost")} usd
     from message m left join session s on s.id = m.session_id
     where m.time_created >= ${Math.floor(since)} and json_extract(m.data, '$.role') = 'assistant'
     group by date(m.time_created / 1000, 'unixepoch', 'localtime'), model, cwd`,
  );
  return (rows ?? []).map((r) => ({ minute: Math.floor(num(r.t) / 60_000), model: str(r.model), cwd: str(r.cwd), n: [num(r.i), num(r.w), 0, num(r.r), num(r.o) + num(r.z)], usd: typeof r.usd === "number" ? r.usd : 0 }));
}

/** What to call the project a session ran in: a worktree's is its repository's, by the `.git` file git leaves in it. */
async function projectOf(cwd: string): Promise<string> {
  if (!cwd) return "";
  // A copy an agent made inside the project is the project's, still there or not.
  let dir = cwd.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, "");
  for (let at = dir; ; at = path.dirname(at)) {
    const git = path.join(at, ".git");
    const s = await stat(git).catch(() => null);
    if (s?.isDirectory()) return path.basename(at);
    if (s) {
      const to = /^gitdir: (.+?)[\\/]\.git[\\/]worktrees[\\/]/m.exec(await readFile(git, "utf8").catch(() => ""));
      return path.basename(to ? to[1]! : at);
    }
    if (path.dirname(at) === at || at === homedir()) break;
  }
  if (dir === homedir()) return "Home folder";
  // A copy of Friday's that is gone: named after its repository, with eight letters of its own.
  dir = path.basename(dir).replace(/-[0-9a-f]{8}$/, "");
  return dir || cwd;
}

/** Claude Code's own count of one account, as its Stats screen adds it up. */
export interface Stats {
  /** The last day it holds whole; Stats adds the days after it from the transcripts, each reply once, and so does this. */
  until: string;
  days: Map<string, Map<string, number>>;
  /** All time, by model: [fresh in, written to the cache, read from it, out]. */
  kinds: Map<string, [number, number, number, number]>;
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fine = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** Stats' file, or null for one that isn't there, is half written, or is of a version this doesn't know: the transcripts are used. */
export function statsFrom(text: string): Stats | null {
  let d: Record<string, any> | null;
  try {
    d = objectShape<Record<string, any>>(JSON.parse(text));
  } catch {
    return null;
  }
  // Versions whose days hold every kind of token; an earlier one's left the cache out.
  if (!d || d.version !== 5 || ![5, 6].includes(d.dailyModelTokensVersion) || !DATE.test(str(d.lastComputedDate)) || !Array.isArray(d.dailyModelTokens) || !objectShape(d.modelUsage)) return null;
  const days: Stats["days"] = new Map();
  for (const x of d.dailyModelTokens) {
    if (!DATE.test(str(x?.date)) || !objectShape(x.tokensByModel)) return null;
    const of = days.get(x.date) ?? new Map<string, number>();
    for (const [m, n] of Object.entries(x.tokensByModel)) {
      if (!fine(n)) return null;
      of.set(plainModel(m), (of.get(plainModel(m)) ?? 0) + n);
    }
    days.set(x.date, of);
  }
  if (!days.size) return null;
  const kinds: Stats["kinds"] = new Map();
  for (const [m, u] of Object.entries(d.modelUsage as Record<string, any>)) {
    const k = [u?.inputTokens, u?.cacheCreationInputTokens, u?.cacheReadInputTokens, u?.outputTokens];
    if (!k.every(fine)) return null;
    const had = kinds.get(plainModel(m)) ?? [0, 0, 0, 0];
    kinds.set(plainModel(m), k.map((n, i) => n + had[i]!) as [number, number, number, number]);
  }
  return { until: d.lastComputedDate, days, kinds };
}

/** Whose folder it is, by the email the tool keeps beside its sign-in (limits.ts accountEmail). Never the sign-in itself. */
export type WhoIs = (tool: AccountTool, home: string) => Promise<string | null>;
// Claude Code keeps the default folder's beside it, not in it.
const whoIs: WhoIs = (tool, home) => accountEmail(tool, tool === "claude" && home === path.join(homedir(), ".claude") ? homedir() : home);

/** What to call each folder's account: the name given it in Friday, where there are several; its email; else its folder. */
async function accountNames(roots: Root[], who: WhoIs): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  for (const t of ["claude", "codex"] as const) {
    const all = await listAccounts(t).catch(() => []);
    // "Main" says something only beside another.
    if (all.length > 1) for (const a of all) labels.set(a.id === "default" ? toolHome(t) : accountDir(t, a.id), a.label);
  }
  const out = new Map<string, string>();
  for (const r of roots) {
    const home = r.homes[0]!;
    const alone = roots.filter((x) => x.tool === r.tool).length === 1;
    const name = labels.get(home) ?? (await who(r.tool, home).catch(() => null)) ?? (alone ? TOOL_WORDS[r.tool] : path.basename(home).replace(/^\./, ""));
    const more = r.homes.slice(1).filter((h) => labels.has(h)).length;
    out.set(r.dir, more ? `${name} and ${more} more` : name);
  }
  return out;
}

const dayKey = (minute: number) => {
  const d = new Date(minute * 60_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const TOOL_WORDS: Record<LogTool, string> = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode" };

/** What one account's one model came to on one day. */
interface Cell {
  tool: LogTool;
  account: string;
  day: string;
  model: string;
  tokens: number;
  cacheRead: number;
  output: number;
  usd: number;
  approx: number;
  saved: number;
  unpriced: number;
}
/** How often a reply is said again where there are no lines to tell by. */
const REPEATED = 1.8;

async function sum(s: Store, roots: Root[], now: number, who: WhoIs): Promise<Pick<AllUsage, "days" | "ranges">> {
  const names = await accountNames(roots, who);
  const projects = new Map<string, string>();
  const project = async (cwd: string) => {
    let p = projects.get(cwd);
    if (p === undefined) projects.set(cwd, (p = await projectOf(cwd)));
    return p;
  };
  const inProject: string[] = [];
  for (const x of s.sessions) inProject.push(await project(x[2]));

  const today = new Date(now);
  const back = (i: number) => dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12).getTime() / 60_000);
  const starts = USAGE_RANGES.map((d) => back(d - 1));
  const days = new Map<string, Partial<Record<LogTool, [number, number]>>>();
  for (let i = 89; i >= 0; i--) days.set(back(i), {});
  const cells = new Map<string, Cell>();
  const cell = (tool: LogTool, account: string, day: string, model: string): Cell => {
    const key = `${account}|${day}|${model}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { tool, account, day, model, tokens: 0, cacheRead: 0, output: 0, usd: 0, approx: 0, saved: 0, unpriced: 0 }));
    return c;
  };
  const inProjects = USAGE_RANGES.map(() => new Map<string, UsageRow>());
  const put = (m: Map<string, UsageRow>, key: string, name: string, tool: LogTool, tokens: number, usd: number) => {
    const r = m.get(key);
    if (r) (r.tokens += tokens), (r.usd += usd);
    else m.set(key, { key, name, tool, tokens, usd });
  };

  // The logs: every reply once.
  const count = (minute: number, model: string, tool: LogTool, proj: string, account: string, [fresh, w5, w60, read, out]: number[], given: number | null) => {
    const day = dayKey(minute);
    if (!days.has(day)) return;
    const tokens = fresh! + w5! + w60! + read! + out!;
    const p = priceFor(tool, model, minute * 60_000);
    // Haiku's dearer price is by the whole prompt of the one request, so it can only be told for a single reply.
    const long = p && given === null && /^claude-haiku-5-5\b/.test(plainModel(model)) && tokens - out! > HAIKU_LONG ? 5 : 1;
    const usd = given ?? (p ? ((fresh! * p.in + w5! * p.write + w60! * claudeHourWrite(p) + read! * p.read + out! * p.out) * long) / 1e6 : 0);
    const c = cell(tool, account, day, plainModel(model));
    c.tokens += tokens;
    c.cacheRead += read!;
    c.output += out!;
    c.usd += usd;
    if (!p && !given) c.unpriced += tokens;
    if (p) c.saved += (read! * (p.in - p.read) * long) / 1e6;
    inProjects.forEach((m, i) => day >= starts[i]! && put(m, proj, proj || "No project", tool, tokens, usd));
  };
  let n = 0;
  for (const id in s.replies) {
    const r = s.replies[id]!;
    const x = s.sessions[r[2]]!;
    count(r[0], s.models[r[1]] ?? "", x[3], inProject[r[2]]!, x[1], r.slice(3), null);
    // The terminal and the threads run in this same process: let them have their turn.
    if (++n % 20_000 === 0) await new Promise((ok) => setImmediate(ok));
  }
  for (const r of await openCode(now - 90 * DAY)) count(r.minute, r.model, "opencode", await project(r.cwd), "opencode", r.n, r.usd);

  // Claude Code's own count in their place, for the days it holds.
  for (const root of roots) {
    if (root.tool !== "claude") continue;
    const stats = await readFile(path.join(path.dirname(root.dir), "stats-cache.json"), "utf8").then(statsFrom, () => null);
    if (!stats) continue;
    const [lines, once] = s.lines[root.dir] ?? [0, 0];
    const repeated = once ? lines / once : REPEATED;
    const logged = new Map<Cell, number>();
    for (const c of cells.values()) if (c.account === root.dir && c.day <= stats.until) logged.set(c, c.tokens), (c.tokens = c.cacheRead = c.output = c.unpriced = 0);
    for (const [day, models] of stats.days) {
      if (!days.has(day) || day > stats.until) continue;
      for (const [model, tokens] of models) {
        if (!tokens) continue;
        const had = cells.get(`${root.dir}|${day}|${model}`);
        const inLogs = had ? (logged.get(had) ?? 0) : 0;
        const c = had ?? cell("claude", root.dir, day, model);
        const k = stats.kinds.get(model);
        const all = k ? k[0] + k[1] + k[2] + k[3] : 0;
        c.tokens = tokens;
        if (k && all) (c.cacheRead = (tokens * k[2]) / all), (c.output = (tokens * k[3]) / all);
        const p = priceFor("claude", model, Date.parse(`${day}T12:00:00`));
        if (!p) c.unpriced = tokens;
        else if (k && all) {
          // What the transcripts still here don't account for, less a little: the two never agree to the token.
          const gone = tokens / repeated - inLogs;
          if (gone < (tokens / repeated) * 0.15) continue;
          const usd = (gone * (k[0] * p.in + k[1] * p.write + k[2] * p.read + k[3] * p.out)) / all / 1e6;
          c.usd += usd;
          c.approx += usd;
          c.saved += (gone * k[2] * (p.in - p.read)) / all / 1e6;
        }
      }
    }
  }

  const sums = USAGE_RANGES.map(() => ({ tokens: 0, usd: 0, unpriced: 0, approx: 0, cacheRead: 0, output: 0, saved: 0, tools: new Map<string, UsageRow>(), models: new Map<string, UsageRow>(), accounts: new Map<string, UsageRow>() }));
  for (const c of cells.values()) {
    const day = days.get(c.day)!;
    const d = (day[c.tool] ??= [0, 0]);
    d[0] += c.usd;
    d[1] += c.tokens;
    sums.forEach((t, i) => {
      if (c.day < starts[i]!) return;
      for (const k of ["tokens", "usd", "unpriced", "approx", "cacheRead", "output", "saved"] as const) t[k] += c[k];
      put(t.tools, c.tool, TOOL_WORDS[c.tool], c.tool, c.tokens, c.usd);
      put(t.models, `${c.tool}:${c.model}`, c.model, c.tool, c.tokens, c.usd);
      const name = names.get(c.account) ?? TOOL_WORDS[c.tool];
      // One account signed in to in two folders is one account: a row each, both with its email, read as a mistake.
      put(t.accounts, `${c.tool}:${name}`, name, c.tool, c.tokens, c.usd);
    });
  }
  const sorted = (m: Map<string, UsageRow>) => [...m.values()].sort((a, b) => b.usd - a.usd || b.tokens - a.tokens);
  const ranges = Object.fromEntries(USAGE_RANGES.map((d, i) => [d, { ...sums[i]!, tools: sorted(sums[i]!.tools), models: sorted(sums[i]!.models), projects: sorted(inProjects[i]!), accounts: sorted(sums[i]!.accounts) }])) as unknown as Record<UsageRange, UsageTotal>;
  return { days: [...days], ranges };
}

let last: AllUsage = { reading: null, at: 0, days: [], ranges: null };
let running: Promise<void> | null = null;
let failedAt = 0;

/** Everything counted afresh: what is new in the logs, then the sums. Tests call this; the page asks allUsage. */
export async function countUsage(o: { now?: number; who?: WhoIs; onProgress?: (share: number) => void } = {}): Promise<Pick<AllUsage, "days" | "ranges">> {
  const now = o.now ?? Date.now();
  const since = now - KEPT_DAYS * DAY;
  const s = await readJson<Store>(storeFile(), (v) => ((objectShape<Store>(v)?.v === 2 ? v : null) as Store | null), empty);
  const roots = await logRoots();
  const lists = await Promise.all(roots.map(async (root) => ({ root, files: await transcripts(root, since) })));
  const total = lists.reduce((n, l) => n + l.files.reduce((m, f) => m + f.size, 0), 0) || 1;
  const reader = new Reader(s, since);
  let done = 0;
  let changed = false;
  for (const { root, files } of lists)
    for (const f of files) {
      const was = s.files[f.file];
      if (!was || was.size !== f.size || was.mtime !== f.mtime) changed = true;
      // One that went, or can't be read, is left out: the rest still count.
      await reader.file(root, f, (b) => o.onProgress?.(Math.min(1, (done += b) / total))).catch(() => {});
    }
  if (changed) {
    for (const id in s.replies) if (s.replies[id]![0] * 60_000 < since) delete s.replies[id];
    for (const f in s.files) if (s.files[f]!.mtime < since) delete s.files[f];
    await writeAtomic(storeFile(), JSON.stringify(s), { mode: 0o600 });
  }
  return sum(s, roots, now, o.who ?? whoIs);
}

/** What is known now, at once; when that is over a minute old, counted again behind it. */
export function allUsage(): AllUsage {
  if (!running && Date.now() - Math.max(last.at, failedAt) > freshMs()) {
    last = { ...last, reading: 0 };
    running = countUsage({ onProgress: (share) => (last = { ...last, reading: share }) })
      .then((got) => void (last = { ...got, at: Date.now(), reading: null }))
      .catch((e: Error) => {
        failedAt = Date.now();
        last = { ...last, reading: null };
        console.error(`[friday] couldn't count the coding tools' usage: ${e.message}`);
      })
      .finally(() => (running = null));
  }
  return last;
}
