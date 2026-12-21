import { helperFor, mateFor, type MateLike } from "./beside.js";

/**
 * Talk to Friday (docs/superpowers/specs/2026-12-20-talk-to-friday-design.md; Arun, 2026-12-20: "typing can't cover everything a
 * person might be thinking, speaking would"; reworked the same day: "no talking back and all it does is confirm and split up the
 * jobs"). You talk through what you want worked on and the jobs form as you go, each with who takes it. Friday never answers
 * aloud; nothing starts until Start jobs.
 *
 * This file is the rules, apart from the page and the runner, so each can be checked on its own (test/talk.test.ts): the prompt,
 * reading the answer (the whole jobs list, after `JOBS:` or on its own), when you have paused long enough to split up what you
 * said, and who takes a job the model named nobody (or nobody there) for. The ask itself runs on the person's
 * own coding tool through the runner (talkReply below, routes/talk.ts), the way the terminal helper and Deep Dive ask.
 */

export interface TalkWho {
  kind: "tool" | "mate";
  /** A coding tool's name ("Claude Code") or a crew mate's ("Ivy"), as listed to the model. */
  name: string;
}
export interface TalkJob {
  /** A few words, for the list. */
  title: string;
  /** The whole instruction for whoever takes it, standing on its own: what Start jobs sends. */
  task: string;
  who: TalkWho;
  /** One of the projects' names, for code; "" for a crew mate's job. */
  project: string;
  /** Kept across updates, so a job is matched to itself as the list changes ("j1"). */
  id?: string;
  /** The model is unsure of something only the person can say: one question, two or three answers, each a change made here. */
  ask?: TalkAsk;
  /** What the person settled by hand (a taker picked, a question answered): later updates never change it. */
  locked?: true;
  /**
   * Inside a coding thread, where it goes: "here" to the agent in this thread (work that carries on what it is doing), "new" as a
   * thread of its own running beside it. Unsaid, placeJobs decides.
   */
  where?: TalkWhere;
}

export type TalkWhere = "here" | "new";

/** A question on a job, and what each answer does to it, applied on the page with no model call. */
export interface TalkAsk {
  q: string;
  options: { label: string; pick: TalkPick }[];
}
export interface TalkPick {
  who?: TalkWho;
  title?: string;
  task?: string;
  /** The job becomes these jobs instead (both research it, side by side). */
  split?: { title: string; task: string; who?: TalkWho; project?: string }[];
}
export interface TalkTurn {
  who: "you" | "friday";
  text: string;
}
export interface TalkContext {
  /** The talk so far, oldest first; the last is what you just said. */
  turns: TalkTurn[];
  projects: { name: string; path?: string; branch?: string }[];
  /** Crew mates, with the first line of what they do. */
  mates: { name: string; lane?: string }[];
  /** The coding tools installed, by name. */
  tools: string[];
  /** The threads working now. */
  sessions: { title: string; tool?: string; project?: string }[];
  jobs: TalkJob[];
  /** Set when the talk opened from a coding thread's box: the thread it is inside. */
  thread?: TalkThread;
}

/** The coding thread a talk opened in (its message box's waveform): its agent, where it works, and what it is on now. */
export interface TalkThread {
  /** The agent here, by its coding tool's name ("Claude Code"). */
  tool: string;
  project?: string;
  branch?: string;
  title?: string;
  /** The last thing the person asked the agent here. */
  lastUser?: string;
  /** What the agent is doing: "working", "waiting on you", "idle". */
  status?: string;
}

/** How long a pause, with words heard, ends your turn (the design leaves 1.0 to 1.5 seconds to the builder). */
export const TURN_PAUSE_MS = 1200;
/**
 * How loud (0 to 1) counts as a voice in the levels every engine gives: the Mac's helper and Whisper's recorder send RMS times four
 * (so about -40 dBFS), Windows its own audio level over a hundred.
 */
export const LOUD = 0.04;
/** At most this many jobs in the list. */
export const MOST_JOBS = 12;
/** The talk sent with each ask: its last turns, enough for the thread of it without a prompt that grows all day. */
const TURNS_SENT = 24;

export const TALK_SYSTEM = [
  "You are Friday, listening while the person who uses Friday says out loud what they want worked on. Friday is a workspace where coding tools (Claude Code, Codex, Cursor and others) take coding work, and crew mates (AI teammates) take simple tasks that are not code, like email, research, writing or chasing people. You say nothing back: you only split what they said into jobs.",
  "",
  'Answer with one line and nothing else: JOBS: followed by the whole list of jobs so far as JSON on that line: [{"id": "j1", "title": "...", "task": "...", "who": {"kind": "tool", "name": "..."}, "project": "..."}]. No other words, no markdown.',
  "",
  "Jobs: one for each separate piece of work the person wants done. title: a few words. task: the full instruction for whoever takes it, with everything the person said that it needs, written so it stands alone. who: kind \"tool\" with a coding tool's name for anything in code, kind \"mate\" with a crew mate's name for simple tasks outside code. Use only the names listed. project: one of the project names listed, for code; \"\" for a crew mate's job.",
  "ids: keep each job's id from Jobs so far exactly as it is, for as long as it is the same piece of work; a new job gets a new id (j and the next number). Keep the jobs already in the list unless the person changed or dropped them.",
  "Locked jobs (\"locked\": true) were settled by the person by hand: copy them as they are, never change their who, title or task, and never ask about them.",
  "",
  "Who takes a job: only words that hand work to someone assign it: \"have Ivy…\", \"ask Codex to…\", \"get Claude Code on…\", \"let Cursor…\", \"give it to…\", \"<name> should…\", \"<name> can take…\". A tool or mate named as part of what the work is about is the topic, not a taker: in \"research auto patching with Claude and Codex\" or \"compare Cursor and Codex\" nobody is assigned, so the job goes to the default taker (inside a coding thread, its own agent).",
  "",
  'Questions: when, and only when, it is genuinely unclear what the person means and the answer changes the jobs (one job or two, which of two people, which of two things), add to that job "ask": {"q": "a short question", "options": [{"label": "a few words", "pick": {...}}, ...]} with two or three options. Each pick says what the answer changes: "who" (a taker), "title", "task", or "split": a list of jobs [{"title", "task", "who", "project"}] that replace this one. Do not ask when the person was clear, when a sensible default fits, or about anything already locked; most answers ask nothing.',
  "",
  "What they said is heard words, still coming: a half-finished thought is not a job yet. Never start anything: the person presses the button when ready. Read nothing and change nothing.",
].join("\n");

const line = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** The ask's prompt: what Friday knows of this computer's work, the jobs so far, and what the person has said. */
export function talkPrompt(c: TalkContext): string {
  const out: string[] = [];
  const t = c.thread;
  if (t) {
    out.push(
      "This talk is inside a coding thread, opened from its message box:",
      `- The agent here: ${line(t.tool, 40)}${t.project ? `, working on ${line(t.project, 80)}` : ""}${t.branch ? ` (branch ${line(t.branch, 80)})` : ""}`,
      ...(t.title ? [`- The thread: ${line(t.title, 120)}`] : []),
      ...(t.lastUser ? [`- Last asked of it: ${line(t.lastUser, 400)}`] : []),
      ...(t.status ? [`- Now: ${line(t.status, 60)}`] : []),
      `Every job goes to ${line(t.tool, 40)}${t.project ? `, project ${line(t.project, 80)}` : ""}, unless the person hands it to another coding tool or a crew mate (naming one as what the work is about does not).`,
      'Give every job "where": "here" (to the agent in this thread) or "new" (a thread of its own, running beside this one in its own copy of the code). "here" only for work that carries on or builds on what this thread is doing or was last asked, or when the person says "here" or "in this thread". Every other separate piece of work is "new", so it runs in parallel. A job another tool or a crew mate takes is always "new".',
      'Examples: in a thread fixing cart rounding, "fix the rounding and also add dark mode to settings" is two jobs: the rounding "here", dark mode "new". "Research X and research Y" is two separate studies: both "new". Steps of one task ("write the test then fix it") are ONE job, never split. Work on the same files or feature that would clash stays in one job (or both "here").',
      "Pressing the end button sends the \"here\" jobs to the agent here as one message and starts each \"new\" job as its own thread.",
      "",
    );
  }
  out.push("Projects:", ...(c.projects.length ? c.projects.slice(0, 20).map((p) => `- ${line(p.name, 80)}${p.branch ? ` (on ${line(p.branch, 80)})` : ""}`) : ["- none"]));
  out.push("", "Coding tools:", ...(c.tools.length ? c.tools.slice(0, 12).map((t) => `- ${line(t, 40)}`) : ["- none installed"]));
  out.push("", "Crew mates:", ...(c.mates.length ? c.mates.slice(0, 20).map((m) => `- ${line(m.name, 40)}${m.lane ? `: ${line(m.lane, 120)}` : ""}`) : ["- none"]));
  if (c.sessions.length) out.push("", "Working now:", ...c.sessions.slice(0, 12).map((s) => `- ${line(s.title, 100)}${s.tool ? ` (${line(s.tool, 30)}` : ""}${s.project ? `${s.tool ? ", " : " ("}${line(s.project, 60)}` : ""}${s.tool || s.project ? ")" : ""}`));
  out.push("", "Jobs so far:", JSON.stringify(c.jobs.slice(0, MOST_JOBS)));
  out.push("", "What they have said so far:", ...c.turns.filter((t) => t.who === "you").slice(-TURNS_SENT).map((t) => `You: ${line(t.text, 4000)}`));
  return out.join("\n");
}

/** Where the jobs list begins in a reply: a line that starts with JOBS:. */
const MARK = /(^|\n)[ \t>*_`#-]*JOBS\s*:/;

const KINDS = new Set(["tool", "mate"]);
function jobOf(x: unknown): TalkJob | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const title = typeof o.title === "string" ? line(o.title, 80) : "";
  const task = typeof o.task === "string" ? o.task.trim().slice(0, 4000) : "";
  if (!title && !task) return null;
  const w = o.who && typeof o.who === "object" ? (o.who as Record<string, unknown>) : {};
  const kind = typeof w.kind === "string" && KINDS.has(w.kind) ? (w.kind as TalkWho["kind"]) : "tool";
  const ask = askOf(o.ask);
  return {
    title: title || line(task, 60),
    task: task || title,
    who: { kind, name: typeof w.name === "string" ? line(w.name, 60) : "" },
    project: typeof o.project === "string" ? line(o.project, 120) : "",
    ...(typeof o.id === "string" && /^[\w-]{1,24}$/.test(o.id) ? { id: o.id } : {}),
    ...(ask ? { ask } : {}),
    ...(o.locked === true ? { locked: true as const } : {}),
    ...(o.where === "here" || o.where === "new" ? { where: o.where } : {}),
  };
}

function whoOf(x: unknown): TalkWho | undefined {
  if (!x || typeof x !== "object") return undefined;
  const w = x as Record<string, unknown>;
  const name = typeof w.name === "string" ? line(w.name, 60) : "";
  return name ? { kind: w.kind === "mate" ? "mate" : "tool", name } : undefined;
}

/** A job's question, made safe: a question and two or three answers, each with what it changes; anything less is no question. */
function askOf(x: unknown): TalkAsk | undefined {
  if (!x || typeof x !== "object") return undefined;
  const a = x as Record<string, unknown>;
  const q = typeof a.q === "string" ? line(a.q, 140) : "";
  if (!q || !Array.isArray(a.options)) return undefined;
  const options = a.options
    .slice(0, 3)
    .map((o): TalkAsk["options"][number] | null => {
      if (typeof o === "string") return line(o, 60) ? { label: line(o, 60), pick: {} } : null;
      if (!o || typeof o !== "object") return null;
      const r = o as Record<string, unknown>;
      const label = typeof r.label === "string" ? line(r.label, 60) : "";
      if (!label) return null;
      const k = r.pick && typeof r.pick === "object" ? (r.pick as Record<string, unknown>) : {};
      const pick: TalkPick = {};
      const who = whoOf(k.who);
      if (who) pick.who = who;
      if (typeof k.title === "string" && line(k.title, 80)) pick.title = line(k.title, 80);
      if (typeof k.task === "string" && k.task.trim()) pick.task = k.task.trim().slice(0, 4000);
      if (Array.isArray(k.split)) {
        const split = k.split.slice(0, 4).map(jobOf).filter((j): j is TalkJob => !!j).map((j) => ({ title: j.title, task: j.task, ...(j.who.name ? { who: j.who } : {}), ...(j.project ? { project: j.project } : {}) }));
        if (split.length) pick.split = split;
      }
      return { label, pick };
    })
    .filter((o): o is TalkAsk["options"][number] => !!o);
  return options.length >= 2 ? { q, options } : undefined;
}

/**
 * A finished answer: the jobs list, after JOBS: or as a bare JSON list. An answer whose list is missing or broken keeps the old list
 * (`listed` false); an empty list is a list (the person dropped every job).
 */
export function parseReply(text: string, old: TalkJob[]): { jobs: TalkJob[]; listed: boolean } {
  const m = MARK.exec(text);
  const rest = m ? text.slice(m.index + m[0].length) : /^\s*(?:```(?:json)?\s*)?\[/.test(text) ? text : "";
  const a = rest.indexOf("[");
  const b = rest.lastIndexOf("]");
  if (a < 0 || b < a) return { jobs: old, listed: false };
  let got: unknown;
  try {
    got = JSON.parse(rest.slice(a, b + 1));
  } catch {
    return { jobs: old, listed: false };
  }
  if (!Array.isArray(got)) return { jobs: old, listed: false };
  const jobs = got.map(jobOf).filter((j): j is TalkJob => !!j);
  // Items there and none of them a job: broken, not emptied.
  if (got.length && !jobs.length) return { jobs: old, listed: false };
  return { jobs: jobs.slice(0, MOST_JOBS), listed: true };
}

/**
 * Whether your turn is over: words were heard, and both the voice and the words have been still for the pause. `quietMs`: how long
 * the level has been under speaking (the words' own stillness when the engine gives no level); `stillMs`: since the words last changed.
 */
export function turnOver(o: { heard: string; quietMs: number; stillMs: number; pauseMs?: number }): boolean {
  const pause = o.pauseMs ?? TURN_PAUSE_MS;
  return !!o.heard.trim() && o.quietMs >= pause && o.stillMs >= pause;
}

/**
 * Live words, split into those that have settled (the same over the last two hearings, word for word from the start) and those still
 * changing: settled show black, the rest grey. The last word is never settled while it is heard: it may still grow.
 */
export function settledSplit(prev: string, now: string): { settled: string; live: string } {
  const a = prev.trim().split(/\s+/).filter(Boolean);
  const b = now.trim().split(/\s+/).filter(Boolean);
  let n = 0;
  while (n < a.length && n < b.length - 1 && a[n]!.toLowerCase() === b[n]!.toLowerCase()) n++;
  return { settled: b.slice(0, n).join(" "), live: b.slice(n).join(" ") };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Who takes each job, made real: a coding tool or crew mate that is here, by its own name. A job naming nobody, or someone who isn't
 * here, goes by the box's own rules (beside.ts): code to the default coding tool, a simple task to the crew mate whose apps fit. A code
 * job's project is one of the projects, else the box's own.
 */
export function fixTakers<M extends MateLike>(
  jobs: TalkJob[],
  c: { tools: string[]; defaultTool: string; mates: M[]; projects: string[]; defaultProject: string; lead?: string },
): TalkJob[] {
  const toolNamed = (n: string) => c.tools.find((t) => norm(t) === norm(n) || (norm(n).length > 2 && norm(t).startsWith(norm(n))));
  const mateNamed = (n: string) => c.mates.find((m) => norm(m.name) === norm(n));
  const projectNamed = (n: string) => c.projects.find((p) => norm(p) === norm(n));
  return jobs.map((j) => {
    // The person's own pick is theirs.
    if (j.locked) return j;
    let who: TalkWho | null = null;
    if (j.who.kind === "tool" && toolNamed(j.who.name)) who = { kind: "tool", name: toolNamed(j.who.name)! };
    else if (j.who.kind === "mate" && mateNamed(j.who.name)) who = { kind: "mate", name: mateNamed(j.who.name)!.name };
    if (!who) {
      const kind = helperFor(j.task, null);
      const wantsMate = j.who.kind === "mate" ? kind !== "code" : kind === "mate";
      const mate = (wantsMate || !c.tools.length) && c.mates.length ? mateFor(c.mates, `${j.title} ${j.task}`, null, undefined, c.lead)?.mate : undefined;
      who = mate ? { kind: "mate", name: mate.name } : c.defaultTool ? { kind: "tool", name: c.defaultTool } : { kind: j.who.kind, name: j.who.name };
    }
    const project = who.kind === "mate" ? "" : (projectNamed(j.project) ?? c.defaultProject);
    return { ...j, who, project };
  });
}

/**
 * In a thread, a job stays with the agent here unless the person named its other taker: a coding tool or crew mate the model chose
 * by itself (its name nowhere in what the person said) comes back to this thread's tool and project.
 */
export function keepInThread(jobs: TalkJob[], thread: TalkThread, said: string[]): TalkJob[] {
  return jobs.map((j) => {
    if (j.who.kind === "tool" && norm(j.who.name) === norm(thread.tool)) return { ...j, project: j.project || thread.project || "" };
    if (j.locked || assigned(j.who.name, said)) return j;
    return { ...j, who: { kind: "tool", name: thread.tool }, project: thread.project ?? j.project };
  });
}

/**
 * Whether what the person said hands work to this name, rather than only mentioning it: "have Ivy…", "ask Codex to…", "get Claude
 * Code on…", "Codex should…", "give it to Cursor". "Research auto patching with Claude and Codex" names two tools and assigns neither.
 * "Claude" stands for Claude Code: the first word of a name, when it is a word of its own.
 */
export function assigned(name: string, said: string[]): boolean {
  const text = ` ${said.join(" ").toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ")} `;
  const full = name.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!full) return false;
  const first = full.split(" ")[0]!;
  const names = [full, ...(first.length > 3 && first !== full ? [first] : [])].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const n = `(?:${names.join("|")})`;
  const before = `(?:have|ask|get|let|tell|give (?:it|that|this|them) to|hand (?:it|that|this|them)(?: over)? to|put|assign(?: it)? to|send (?:it|that|this) to|for)`;
  const after = `(?:should|can|could|will|would|to take|takes|take|handle|handles|is on|on it|please)`;
  return new RegExp(`\\b${before} ${n}\\b`).test(text) || new RegExp(`\\b${n} ${after}\\b`).test(text) || new RegExp(`\\b${n}'ll\\b`).test(text);
}

/**
 * The model's new list, matched to the jobs as they are: by id, else by a title that shares most of its words. What the person
 * settled by hand (locked) stays as they left it; a job they dropped while the model was asked stays dropped unless it is new
 * work. Each job gets an id. Says which ids are new and which changed, for the rows' glide and flash.
 */
export function mergeJobs(now: TalkJob[], got: TalkJob[], dropped: string[] = []): { jobs: TalkJob[]; added: string[]; changed: string[] } {
  const used = new Set<string>();
  const ids = new Set(now.map((j) => j.id).filter(Boolean) as string[]);
  let n = Math.max(0, ...[...ids, ...got.map((j) => j.id ?? "")].map((id) => Number(/^j(\d+)$/.exec(id)?.[1] ?? 0)));
  const words = (t: string) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
  const alike = (a: string, b: string) => {
    const x = words(a);
    const y = words(b);
    if (!x.size || !y.size) return norm(a) === norm(b);
    let same = 0;
    for (const w of x) if (y.has(w)) same++;
    return same / Math.min(x.size, y.size) >= 0.6;
  };
  const added: string[] = [];
  const changed: string[] = [];
  const jobs: TalkJob[] = [];
  for (const g of got) {
    let old = g.id ? now.find((j) => j.id === g.id && !used.has(j.id!)) : undefined;
    old ??= now.find((j) => j.id && !used.has(j.id) && alike(j.title, g.title));
    if (!old && ((g.id && dropped.includes(g.id)) || dropped.some((d) => d.startsWith("title:") && alike(d.slice(6), g.title)))) continue;
    if (old?.id) used.add(old.id);
    if (old?.locked) {
      jobs.push(old);
      continue;
    }
    const id = old?.id ?? (g.id && !ids.has(g.id) && !jobs.some((j) => j.id === g.id) ? g.id : `j${++n}`);
    const job: TalkJob = { ...g, id };
    delete job.locked;
    if (!old) added.push(id);
    else if (old.title !== job.title || old.task !== job.task || old.who.name !== job.who.name || old.project !== job.project || !!old.ask !== !!job.ask || (old.where ?? "") !== (job.where ?? "")) changed.push(id);
    jobs.push(job);
  }
  // A job the person settled stays, even when the model left it out.
  for (const j of now) if (j.locked && j.id && !used.has(j.id)) jobs.push(j);
  return { jobs: jobs.slice(0, MOST_JOBS), added, changed };
}

/** An answer to a job's question, applied here: its changes made, the question gone, and the result locked as the person's own. */
export function applyPick(jobs: TalkJob[], id: string, option: number, defaultProject = ""): TalkJob[] {
  const at = jobs.findIndex((j) => j.id === id);
  const j = jobs[at];
  const o = j?.ask?.options[option];
  if (!j || !o) return jobs;
  const base: TalkJob = { title: j.title, task: j.task, who: j.who, project: j.project, ...(j.id ? { id: j.id } : {}), locked: true };
  const pick = o.pick;
  if (pick.split?.length) {
    const parts: TalkJob[] = pick.split.map((x, i) => ({ id: `${id}-${i + 1}`, title: x.title, task: x.task, who: x.who ?? j.who, project: (x.who ?? j.who).kind === "mate" ? "" : x.project || j.project || defaultProject, locked: true as const }));
    return [...jobs.slice(0, at), ...parts, ...jobs.slice(at + 1)];
  }
  const who = pick.who ?? j.who;
  const next: TalkJob = { ...base, who, ...(pick.title ? { title: pick.title } : {}), ...(pick.task ? { task: pick.task } : {}), project: who.kind === "mate" ? "" : j.project || defaultProject };
  return jobs.map((x, k) => (k === at ? next : x));
}

/** A job the thread's own agent takes: its tool, in its project (or none said). */
export function forThread(j: TalkJob, thread: TalkThread): boolean {
  return j.who.kind === "tool" && norm(j.who.name) === norm(thread.tool) && (!j.project || !thread.project || norm(j.project) === norm(thread.project));
}

/**
 * The end button in a thread: "Send to <tool>" when every job is this thread's, "Send and start N" with some for others too, and
 * Start jobs as the quick start box says it when none is.
 */
export function threadPlan(jobs: TalkJob[], thread: TalkThread): { mine: TalkJob[]; others: TalkJob[]; label: string; count: string; sent: string } {
  const placed = placeJobs(jobs, thread);
  const mine = placed.filter((j) => j.where === "here");
  const others = placed.filter((j) => j.where !== "here");
  const n = others.length;
  const threads = (k: number) => (k === 1 ? "1 thread" : `${k} threads`);
  const label = !n ? `Send to ${thread.tool}` : mine.length ? `Send ${mine.length} · start ${threads(n)}` : n > 1 ? `Start ${n} threads` : "Start thread";
  const count = `${jobs.length === 1 ? "1 job" : `${jobs.length} jobs`}${n ? ` · ${n === 1 ? "1 new thread" : `${n} new threads`}` : ""}`;
  const sent = mine.length ? `Sent to ${thread.tool}${n ? ` · started ${threads(n)}` : ""}` : `Started ${threads(n)}`;
  return { mine, others, label, count, sent };
}

/**
 * Where each job goes in a thread (Arun, 2026-12-20: "make sure the multiple jobs can be split into threads"): a job another tool,
 * project or crew mate takes is always a new thread; the agent here's own jobs go where the model or the person said, and unsaid,
 * the first is "here" (when none is) and every further one "new", so separate pieces of work run in parallel.
 */
export function placeJobs(jobs: TalkJob[], thread: TalkThread): TalkJob[] {
  let here = jobs.some((j) => j.where === "here" && forThread(j, thread));
  return jobs.map((j) => {
    if (!forThread(j, thread)) return { ...j, where: "new" as const };
    if (j.where) return j;
    const where: TalkWhere = here ? "new" : "here";
    here = true;
    return { ...j, where };
  });
}

/**
 * A job moved by hand: "here" makes it the agent here's (its tool and project), "new" a thread of its own; either way it is the
 * person's own now.
 */
export function moveJob(j: TalkJob, where: TalkWhere, thread: TalkThread): TalkJob {
  if (where === "new") return { ...j, where, locked: true };
  return { ...j, where, who: { kind: "tool", name: thread.tool }, project: thread.project || j.project, locked: true };
}

/** This thread's jobs as the one message sent to its agent: the task alone for one, a short numbered list for more. */
export function threadMessage(jobs: TalkJob[]): string {
  const tasks = jobs.map((j) => (j.task || j.title).replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  if (tasks.length <= 1) return tasks[0] ?? "";
  return tasks.map((t, i) => `${i + 1}. ${t}`).join("\n");
}

/** The words the hearing should expect: the projects, the branch, the crew mates, the coding tools, and your own list. */
export function talkWords(o: { projects: string[]; branch?: string; mates: string[]; tools: string[]; own?: string }): string[] {
  const own = (o.own ?? "").split(/[,\n]/).map((w) => w.trim());
  const all = [...o.projects, o.branch ?? "", ...o.mates, ...o.tools, "Claude Code", "Codex", "Cursor", "Antigravity", "Friday", ...own];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of all.map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x && x.length <= 60)) if (!seen.has(w.toLowerCase())) (seen.add(w.toLowerCase()), out.push(w));
  return out.slice(0, 100);
}
