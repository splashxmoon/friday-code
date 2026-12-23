/**
 * Threads an agent runs for the person, and their work brought together as one commit (Arun, 2026-12-12: "i need a better agentic
 * ability for thread management ... make it dynamic in the threads when merging all of the work into one commit ... give as much
 * like visual and confirmation stuff to the user so they are not lost"; mock thread-mock 9958d3a1a, approved "ok").
 *
 * What is pure lives here: a split as proposed, the combine's steps as the card reads them, the commit message, and a conflict
 * said in the card's few lines. The work is thread-combine.ts's; the card is client/ThreadSplit.tsx.
 */

import { outsideRepo, repoPath, type Agreement } from "./agreements.js";
import type { EventBody, SessionEvent } from "./types.js";

/** One thread of a split: its name, its task as its agent is told it, and what it does in a few words for the card. */
export interface SplitThread {
  title: string;
  task: string;
  does: string;
  /** The titles of the threads in its split it waits on (spec 31 section 4, Plan): it starts once they are done. */
  after?: string[];
  /** The files or folders it owns: it is told them, and the others' (section 5, Conflicts). */
  owns?: string[];
  /**
   * What it runs on, when the person named it (thread-run.ts; Arun, 2026-12-14: "open up threads with certain models and accounts based
   * on the prompt"): words as written ("codex", "astra 6.3", "work"), checked when it starts. Absent: the parent's own.
   */
  tool?: string;
  model?: string;
  account?: string;
  /**
   * Which of your computers it runs on, picked on the plan card (Arun, 2026-12-19: "starting threads ... on different machines"):
   * "here" for this one, else a linked computer's id (local/computers.ts). Absent: Friday places it (placeLinked), as before.
   */
  computer?: string;
}

/**
 * The most threads one turn may ask for, so an agent going round in a loop can't open them without end: far past any real split, and
 * said when reached, never dropped. It was four, and the rest of a longer split went without a word (Arun, 2026-12-22: "WHY ARE WE
 * CAPPING"). How many run at once is the computer's room (groups.ts runningRoom); the others start by themselves as those end.
 */
export const ASK_MAX = 40;

/**
 * A split as an agent asked for it, cleaned: every thread with a name and a task, however many. Null when none is usable. `lost` is given
 * a line for each wait that couldn't be kept, for the agent to be told.
 */
export function cleanSplit(raw: unknown, lost: string[] = []): SplitThread[] | null {
  if (!Array.isArray(raw)) return null;
  const out: SplitThread[] = [];
  /** Each name asked for, in lower case, and what the threads asked for by it are called here. */
  const named = new Map<string, string[]>();
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const asked = typeof o.title === "string" ? o.title.replace(/\s+/g, " ").trim().slice(0, 80).trim() : "";
    const task = typeof o.task === "string" ? o.task.trim().slice(0, 8000) : "";
    if (!asked || !task) continue;
    // Two of one name are told apart by a number: the group finds a task by its name (groups.ts groupOf), and two alike were one to it,
    // the other's session opened again on every pass, without end.
    let title = asked;
    for (let n = 2; out.some((t) => t.title.toLowerCase() === title.toLowerCase()); n++) title = `${asked.slice(0, 79 - `${n}`.length).trim()} ${n}`;
    named.set(asked.toLowerCase(), [...(named.get(asked.toLowerCase()) ?? []), title]);
    const said = typeof o.does === "string" ? o.does.replace(/\s+/g, " ").trim() : "";
    const list = (v: unknown, n: number, most: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.replace(/\s+/g, " ").trim().slice(0, n).trim()).filter(Boolean).slice(0, most) : []);
    // Every wait is kept: one dropped would start a thread before what it builds on is done.
    const after = list(o.after, 80, ASK_MAX);
    const owns = list(o.owns, 200, 12);
    const word = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
    const tool = word(o.tool, 40).toLowerCase();
    const model = word(o.model, 60);
    const account = word(o.account, 60);
    const computer = typeof o.computer === "string" && /^[\w.:@-]{1,120}$/.test(o.computer) ? o.computer : "";
    out.push({ title, task, does: (said || firstSentence(task)).slice(0, 120), ...(after.length ? { after } : {}), ...(owns.length ? { owns } : {}), ...(tool ? { tool } : {}), ...(model ? { model } : {}), ...(account ? { account } : {}), ...(computer ? { computer } : {}) });
  }
  // By name whatever its capitals, and on every thread asked for by that name. A wait on a thread that isn't in the split, or on itself,
  // can't be kept; nor can one that closes a loop (each waits on the other): they'd never start. Its other waits stay.
  for (const t of out) {
    if (!t.after) continue;
    const on = new Set<string>();
    for (const a of t.after) {
      const hits = named.get(a.toLowerCase()) ?? [];
      const others = hits.filter((x) => x !== t.title);
      if (!others.length) lost.push(`"${t.title}" on "${a}" (${hits.length ? "itself" : "no thread by that name in this split"})`);
      for (const x of others) on.add(x);
    }
    t.after = [...on];
  }
  for (const t of out) {
    const loop = (t.after ?? []).filter((a) => waitsOn(out, a, t.title, new Set()));
    for (const a of loop) lost.push(`"${t.title}" on "${a}" ("${a}" waits on it)`);
    if (loop.length) t.after = t.after!.filter((a) => !loop.includes(a));
  }
  for (const t of out) if (t.after && !t.after.length) delete t.after;
  return out.length ? out : null;
}

/** Whether `from` waits, through the others, on `target`: a loop. */
function waitsOn(all: readonly SplitThread[], from: string, target: string, seen: Set<string>): boolean {
  for (const a of all.find((t) => t.title === from)?.after ?? []) {
    if (a === target) return true;
    if (seen.has(a)) continue;
    seen.add(a);
    if (waitsOn(all, a, target, seen)) return true;
  }
  return false;
}

const firstSentence = (s: string) => (s.replace(/\s+/g, " ").trim().match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim().replace(/[.!?]$/, "");

/**
 * An agreement Friday drafts with a split (agent coordination, spec 2026-12-18 goal 5): a shape two or more of its threads share,
 * between them by title. Pressing Start makes each one agreed (agreement.made in the parent's log) once its threads have started.
 */
export interface DraftAgreement {
  title: string;
  terms: string;
  /** Repo-relative, forward slashes; a folder ends in "/". */
  files: string[];
  /** The split's thread titles it binds: two at least. */
  between: string[];
}

/**
 * Drafted agreements as an agent gave them, cleaned: at most ASK_MAX, as its threads, each with a title (80 at most) and terms (1,500 at most),
 * between at least two of the split's `titles` (else dropped). Paths go through repoPath against `roots` and `dirs`; one still absolute or up
 * out of the repo is dropped, and an entry left with no files is dropped, as propose_agreement refuses both.
 */
export function cleanAgreements(raw: unknown, titles: readonly string[], roots: readonly string[] = [], dirs: readonly string[] = []): DraftAgreement[] {
  if (!Array.isArray(raw)) return [];
  const out: DraftAgreement[] = [];
  for (const r of raw) {
    if (out.length >= ASK_MAX) break;
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const title = typeof o.title === "string" ? o.title.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    const terms = typeof o.terms === "string" ? o.terms.trim().slice(0, 1500) : "";
    if (!title || !terms) continue;
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    const between: string[] = [];
    for (const name of strings(o.between)) {
      const want = name.replace(/\s+/g, " ").trim();
      const t = titles.find((x) => x === want) ?? titles.find((x) => x.toLowerCase() === want.toLowerCase());
      if (t && !between.includes(t)) between.push(t);
    }
    if (between.length < 2) continue;
    // A file in another repo the thread works in (multi-repo): under that repo's folder name (agreements.ts repoPath).
    const files = [...new Set(strings(o.files).map((f) => repoPath(f.trim(), roots, dirs)).filter((f) => f && !outsideRepo(f)))].slice(0, 20);
    // No file inside the repo: nothing to check it against, as propose_agreement refuses it.
    if (!files.length) continue;
    out.push({ title, terms, files, between });
  }
  return out;
}

/** A started split's drafted agreements, each with its threads' titles as they started (renamed on Start, by place). */
function draftsOf(events: readonly SessionEvent[]): { id: string; split: string; a: DraftAgreement; names: string[]; seq: number }[] {
  const out: { id: string; split: string; a: DraftAgreement; names: string[]; seq: number }[] = [];
  for (const e of events) {
    const p = e.body;
    if (p.type !== "split.proposed" || !p.agreements?.length) continue;
    const ans = events.find((x) => x.body.type === "split.answered" && x.body.id === p.id);
    if (ans?.body.type !== "split.answered" || ans.body.answer !== "start") continue;
    const final = ans.body.threads;
    const rename = new Map(final && final.length === p.threads.length ? p.threads.map((t, i) => [t.title, final[i]!.title] as const) : []);
    p.agreements.forEach((a, i) => {
      const id = `${p.id}-${i + 1}`;
      out.push({ id, split: p.id, a, names: a.between.map((t) => rename.get(t) ?? t), seq: ans.seq });
    });
  }
  return out;
}

/**
 * The agreement.made events due now for started splits' drafted agreements: one per draft as soon as two or more of its threads have
 * started (their thread.started in this log), between those sids; made again, same id (the split's and its place), with the fuller
 * between when another of its threads starts. Nothing when its last made one already has every started one. A split dismissed, done
 * here, or not answered yet has none.
 */
export function draftedMade(events: readonly SessionEvent[]): Extract<EventBody, { type: "agreement.made" }>[] {
  const out: Extract<EventBody, { type: "agreement.made" }>[] = [];
  const last = new Map(events.flatMap((e) => (e.body.type === "agreement.made" ? [[e.body.id, e.body.between] as const] : [])));
  for (const d of draftsOf(events)) {
    const sids: string[] = [];
    for (const n of d.names) {
      const s = events.find((e) => e.body.type === "thread.started" && e.body.split === d.split && e.body.title === n);
      if (s?.body.type === "thread.started" && !sids.includes(s.body.sid)) sids.push(s.body.sid);
    }
    if (sids.length < 2) continue;
    const had = last.get(d.id);
    if (had && sids.every((s) => had.includes(s))) continue;
    out.push({ type: "agreement.made", id: d.id, title: d.a.title, terms: d.a.terms, files: d.a.files, between: sids });
  }
  return out;
}

/**
 * A started split's drafted agreements not made yet (fewer than two of their threads started), as agreements between titles: a brief
 * built for the first of them to start (the others start beside it) keeps to them from its first turn. None once the group has ended.
 */
export function draftsWaiting(events: readonly SessionEvent[]): Agreement[] {
  const made = new Set(events.flatMap((e) => (e.body.type === "agreement.made" ? [e.body.id] : [])));
  const ended = (split: string) => events.some((e) => e.body.type === "group.ended" && (!e.body.split || e.body.split === split));
  return draftsOf(events).filter((d) => !made.has(d.id) && !ended(d.split)).map((d) => ({ id: d.id, title: d.a.title, terms: d.a.terms, files: d.a.files, between: d.names, status: "agreed", by: "friday", waitingOn: [], seq: d.seq }));
}

/** A step of bringing threads together, as the card lists it. */
export type StepMark = "wait" | "run" | "done" | "fail" | "ask" | "skip";
export interface CombineStep {
  kind: "merge" | "checks" | "review" | "commit";
  mark: StepMark;
  /** merge: the thread merged. */
  thread?: { sid: string; title: string; branch: string };
  files?: number;
  add?: number;
  del?: number;
  /** The words at the row's right: "Conflict in cart.js · fixing", "48 tests · 1m 12s", "Waiting on you". */
  note?: string;
}

/** A conflict, in the card's few lines: where, why in one sentence, and each side's lines with the thread it came from. */
export interface CombineConflict {
  file: string;
  line: number;
  why: string;
  lines: { sign: "-" | "+"; text: string; from: string }[];
  settled: boolean;
  /** While it waits: how many places clash (0: not by side, the agent writes the file), and each side's thread, for the card over the box (Arun, 2026-12-16). */
  places?: number;
  ours?: string;
  theirs?: string;
}

export type CombineState = "picking" | "merging" | "settling" | "checking" | "failed" | "ready" | "committing" | "done" | "stopped" | "undone" | "error" | /** None of the threads changed a file: nothing merged, checked or committed. */ "empty";

/** The combine as the card shows it, kept as a split.combine event each time it changes. */
export interface CombineView {
  id: string;
  /** picking: the threads to tick, the card asks the person (bring_together); the others: the combine under way. */
  /** The split whose threads these are, when there was one. */
  split?: string;
  state: CombineState;
  steps: CombineStep[];
  conflicts: CombineConflict[];
  /** The commit's message, as it will be, or as the person edited it. */
  message: string;
  /** The branch it lands on: the opener's own. */
  branch: string;
  sha?: string;
  prUrl?: string;
  /** Opened by Ship when green: Friday sees its checks through, and merging it stays the person's (Arun, 2026-12-16). */
  shipping?: true;
  /** Files a thread left that look like keys or environment files, kept out of the commit: "Cart: .env". */
  skipped?: string[];
  /** What went wrong, in a sentence (error, failed). */
  error?: string;
  /** The checks' last lines, when they failed. */
  out?: string;
  files?: number;
  /** Agreements between the threads still broken as they were brought together, one line each: said, never a stop. */
  broken?: string[];
}

/** The commit's message: the opener's title, then one line per thread, each with what it did. */
export function commitMessage(title: string, threads: readonly { title: string; does?: string }[]): string {
  // A session's title is its first ask, cut short with "…": its first clause, whole, reads as a commit's subject.
  const said = title.replace(/\s+/g, " ").replace(/…$/, "").trim();
  const clause = said.split(/: |\. /)[0]!.trim();
  const head = (clause.length >= 12 ? clause : said).slice(0, 72) || "Bring threads together";
  const lines = threads.map((t) => `- ${t.title}${t.does ? `: ${lowerFirst(t.does)}` : ""}`);
  return `${head}\n\n${lines.join("\n")}\n`;
}
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/** git diff --numstat, summed: files, lines added, lines taken out. */
export function numstat(out: string): { files: number; add: number; del: number } {
  let files = 0;
  let add = 0;
  let del = 0;
  for (const l of out.split("\n")) {
    const m = l.match(/^(\d+|-)\t(\d+|-)\t/);
    if (!m) continue;
    files++;
    add += m[1] === "-" ? 0 : Number(m[1]);
    del += m[2] === "-" ? 0 : Number(m[2]);
  }
  return { files, add, del };
}

export const hasMarkers = (text: string) => /^(<{7}|>{7})( |$)/m.test(text) || /^={7}$/m.test(text);

/** The first conflict in a file git left markers in: the line it starts at (1-based, as the file will read), and each side's lines. */
export function firstConflict(text: string): { line: number; ours: string[]; theirs: string[]; before?: string; after?: string } | null {
  const ls = text.split("\n");
  const start = ls.findIndex((l) => /^<{7}( |$)/.test(l));
  if (start < 0) return null;
  const mid = ls.findIndex((l, i) => i > start && /^={7}$/.test(l));
  const base = ls.findIndex((l, i) => i > start && i < (mid < 0 ? ls.length : mid) && /^\|{7}( |$)/.test(l));
  const end = ls.findIndex((l, i) => i > mid && /^>{7}( |$)/.test(l));
  if (mid < 0 || end < 0) return null;
  return {
    line: start + 1,
    ours: ls.slice(start + 1, base >= 0 ? base : mid),
    theirs: ls.slice(mid + 1, end),
    ...(start > 0 ? { before: ls[start - 1] } : {}),
    ...(end + 1 < ls.length ? { after: ls[end + 1] } : {}),
  };
}

/** The lines a settled file has where the first conflict was: between the line before it and the line after it. */
export function settledLines(settled: string, c: { before?: string; after?: string; line: number }): string[] {
  const ls = settled.split("\n");
  const from = c.before !== undefined ? ls.indexOf(c.before, Math.max(0, c.line - 6)) : -1;
  const start = from >= 0 ? from + 1 : c.before === undefined ? 0 : -1;
  if (start < 0) return [];
  const to = c.after !== undefined ? ls.indexOf(c.after, start) : ls.length;
  return to < 0 ? [] : ls.slice(start, to);
}

/** A conflict in the card's lines: each side's (three at most) by the thread it came from, then what it became, from both. */
export function conflictLines(c: { ours: string[]; theirs: string[] }, settled: readonly string[], oursFrom: string, theirsFrom: string): CombineConflict["lines"] {
  const cap = (xs: readonly string[]) => xs.filter((x) => x.trim()).slice(0, 3);
  return [
    ...cap(c.ours).map((text) => ({ sign: "-" as const, text, from: oursFrom })),
    ...cap(c.theirs).map((text) => ({ sign: "-" as const, text, from: theirsFrom })),
    ...cap(settled).map((text) => ({ sign: "+" as const, text, from: "Both" })),
  ];
}

/** A conflicted file with git's labels said as the threads': HEAD as what is already in, the branch as the thread being merged. */
export function relabel(text: string, ours: string, theirs: string): string {
  return text.replace(/^<{7} .*$/gm, `<<<<<<< ${ours}`).replace(/^>{7} .*$/gm, `>>>>>>> ${theirs}`);
}

/** How long, as a step's right-hand words have it: 48s, 1m 12s. */
export function took(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * Where an agent said a thread runs (start_session runs_on; Arun, 2026-12-19: "friday should pick this up and have a thread within our
 * edge project … to show the thread and its chat"), as a SplitThread.computer: "here", a linked computer's id, a found machine's id
 * (local/machines.ts foundPlaces: a VM, an ~/.ssh/config host, a Tailscale machine), "new-vm", or any other SSH host ("ssh:<host>"),
 * set up and linked when the thread starts. "" for what can't be a place.
 */
export function resolveRunsOn(
  said: string,
  k: { here?: string; computers: { id: string; name: string; host?: string }[]; found: { id: string; name: string }[] },
): string {
  const raw = said.replace(/\s+/g, " ").trim();
  const low = raw.toLowerCase().replace(/^(the|my|our)\s+/, "").replace(/\s+(vm|box|machine|computer|server)$/, "");
  if (!low) return "";
  const bare = (x: string) => x.toLowerCase().replace(/^[^@]*@/, "").replace(/\.local$/, "");
  if (/^(here|this( computer| mac| pc| machine)?|local(ly)?)$/.test(low) || (k.here && bare(k.here) === bare(raw))) return "here";
  const c = k.computers.find((x) => x.id === raw || x.name.toLowerCase() === low || x.name.toLowerCase() === raw.toLowerCase() || (x.host && bare(x.host) === bare(raw)));
  if (c) return c.id;
  const f = k.found.find((x) => x.id === raw || x.name.toLowerCase() === low || x.name.toLowerCase() === raw.toLowerCase());
  if (f) return f.id;
  if (/^(a )?new( linux)?( vm)?$/.test(low)) return k.found.some((x) => x.id === "new-vm") ? "new-vm" : "";
  return /^[\w.-]+(@[\w.:-]+)?$/.test(raw) && !raw.startsWith("-") && raw.length <= 100 ? `ssh:${raw}` : "";
}
