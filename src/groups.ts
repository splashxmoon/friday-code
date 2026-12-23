import { capBack } from "./orchestration.js";
import type { TaskState } from "./orchestration.js";
import type { SplitThread } from "./thread-split.js";
import { MAIN_LANE, NO_AGENT_TOOLS, type ClashPick, type EngineTool, type SessionEvent } from "./types.js";

/**
 * Spec 31 phase 3: linked threads as a group (Arun, 2026-12-14: "make me proud and go all out"; "keep it one
 * agent per thread"). A group is a parent thread and the threads started from it: each its own copy, its own one agent. The parent's
 * driver plans the split and is woken when a child ends; Friday's watcher (group-run.ts) does the watching with no model calls.
 *
 * What is pure lives here, so every rule is a test (test/groups.test.ts): the group read from the parent's log, the task list with
 * its dependencies, which waiting task may start, the budget and its pause at 80%, what the watcher raises and when, the escalation
 * ladder, the merge order and the end check's rows.
 *
 * Seams for spec 32 (workspaces): a task's thread is opened through one call (GroupDeps.open in group-run.ts) given the task and
 * the parent; where it runs (a worktree today, another machine or kind of workspace later) is that call's to choose.
 */

// ── The group, read from the parent's log ───────────────────────────────────────────────────────────────────────────────────────

/** What the watcher saw, one line each in the parent's log (group.watch): never posted in the chat; the strip and the end check read them. */
export type WatchKind = "finished" | "failed" | "blocked" | "cut" | "quiet" | "stuck" | "crossover" | "settle" | "retried" | "woke" | "replaced" | "claim" | /** The day's agreement checks are used up (agreements.ts agreementCheckAllowed). */ "unchecked";

/** One task of the group: a thread of a split, or a linked thread opened on its own (a second agent, an old lane moved out). */
export interface GroupTask {
  /** The split it is one of; "" for a linked thread opened on its own. */
  split: string;
  title: string;
  does: string;
  task: string;
  after: string[];
  owns: string[];
  /** Its thread, once started; earlier ones it replaced (Try another tool) in `replaced`. */
  sid?: string;
  invite?: string;
  tool?: string;
  /** What the split asked it to run on (thread-run.ts), as written: checked when it starts. */
  ask?: { tool?: string; model?: string; account?: string };
  /** What its split was asked for with, for the threads that name nothing of their own (split.proposed): the tool, folder and kind. */
  asked?: { tool?: string; folder?: string; work?: boolean };
  /** The computer picked for it on the plan card (SplitThread.computer): "here" or a linked computer's id. */
  computer?: string;
  startedAt?: number;
  replaced?: string[];
  /** It works in the parent's own worktree (file claims keep it apart from the others there). */
  shared?: boolean;
  /** Its coding tool didn't start: how many times now, when last, and why (group-run.ts unstarted). Gone once a new thread is its. */
  unstarted?: { n: number; at: number; why: string };
  /** Given to the parent's agent to finish (group-run.ts finishHere): `done` once that agent has ended a turn on it. */
  handed?: { seq: number; done: boolean };
}

export interface Escalation {
  id: string;
  kind: "failed" | "stuck" | "budget" | "clash";
  sid?: string;
  title: string;
  what: string;
  tried?: string;
  /** For a stall, why: which two answers fit (stallActs). */
  why?: StallWhy;
  seq: number;
  /** When it was asked: the thread going on after this makes it moot (group-run.ts). */
  ts: number;
}

/**
 * A parent's linked threads in a few lines, for the tool taking the thread over after a switch (Arun, 2026-12-15: "think about the
 * logic for when a user wants to switch a tool in the parent thread"): which threads there are, where each last stood as this log
 * heard it, what is open, and whether they were brought together, so the new driver neither redoes their parts nor waits blind. ""
 * for a thread that never split.
 */
export function groupBrief(g: Group, agreements = ""): string {
  if (!isGroup(g)) return "";
  const said: Partial<Record<WatchKind, string>> = { finished: "finished", failed: "failed its checks", blocked: "blocked", cut: "cut off", quiet: "quiet a while", stuck: "stuck", crossover: "touching another's files", settle: "waiting on a clash to be settled", retried: "sent back to carry on", woke: "handed back to this thread", replaced: "restarted on another tool", claim: "waiting on a file another holds" };
  const last = new Map<string, WatchKind>();
  // A start that failed is no thread cut off: it is started again, or its task handed back to this thread.
  for (const w of g.watched) if (said[w.kind] && !(w.kind === "cut" && w.detail?.startsWith(NOT_STARTED))) last.set(w.sid, w.kind);
  const brought = new Set(g.ended?.rows.map((r) => r.sid) ?? []);
  const lines = g.tasks.map((t) => {
    const where = !t.sid ? (t.after.length ? `waits on ${t.after.join(", ")}` : "not started yet") : brought.has(t.sid) ? "brought together" : last.has(t.sid) ? said[last.get(t.sid)!]! : "working";
    return `- "${t.title}"${t.sid ? ` [id ${t.sid}]` : ""}${t.tool ? ` (${t.tool})` : ""}: ${where}${t.does ? `. Does: ${t.does.slice(0, 140)}` : ""}`;
  });
  const open = g.open.map((e) => `- ${e.title}: ${e.what.slice(0, 200)}`);
  return [
    `[Friday] This thread has linked threads working on parts of it. Don't do their parts here; Friday wakes you when they end and brings them together once they're done and the checks pass.`,
    lines.join("\n"),
    open.length ? `Waiting on this thread to decide:\n${open.join("\n")}` : "",
    g.ended ? "They were brought together already." : "",
    agreements,
  ].filter(Boolean).join("\n");
}

/** One thread's line in the end check: where it stands from the record, and the check that actually ran on its last turn, if any. */
export interface EndRow {
  sid: string;
  title: string;
  state: TaskState;
  check: { by: "agent" | "friday" | "none"; ok: boolean | null; command?: string; note: string };
  files: number;
}

export interface Group {
  tasks: GroupTask[];
  /** The budget in dollars, set on the first split; null for a group from before budgets. */
  budget: number | null;
  paused: { spent: number; budget: number; seq: number } | null;
  open: Escalation[];
  watched: { sid: string; kind: WatchKind; endSeq?: number; detail?: string; seq: number; ts: number }[];
  checked: { sid: string; endSeq: number; ok: boolean; command: string; note: string }[];
  ended: { seq: number; rows: EndRow[]; order: string[]; split?: string } | null;
}

/** How a watch line says a thread's coding tool didn't start, its reason after it (GroupTask.unstarted). */
export const NOT_STARTED = "couldn't start: ";
/** How the parent's agent is asked to finish a linked thread's task itself, the thread's title after it (GroupTask.handed). */
export const FINISH_HERE = 'The linked thread "';

/** The group this thread is the parent of, from its own log. Empty (no tasks) for a thread that never split. */
export function groupOf(events: readonly SessionEvent[]): Group {
  const g: Group = { tasks: [], budget: null, paused: null, open: [], watched: [], checked: [], ended: null };
  const proposed = new Map<string, Extract<SessionEvent["body"], { type: "split.proposed" }>>();
  const esc = new Map<string, Escalation>();
  /** What the parent's agent was asked to finish itself, by the ask: the task, and the lane it was read on once it was. */
  const asked = new Map<number, { t: GroupTask; lane?: string }>();
  for (const e of events) {
    const b = e.body;
    switch (b.type) {
      case "instruction": {
        if (!b.text.startsWith(FINISH_HERE)) break;
        const t = g.tasks.findLast((x) => x.handed && !x.handed.done && b.text.startsWith(`${FINISH_HERE}${x.title}"`));
        if (t) asked.set(e.seq, { t });
        break;
      }
      case "instructions.delivered":
        for (const seq of b.seqs) if (asked.has(seq)) asked.get(seq)!.lane = e.lane ?? MAIN_LANE;
        break;
      // Taken back by the person: nothing more is to come of it.
      case "instruction.withdrawn":
        if (asked.get(b.seq)?.t.handed) asked.get(b.seq)!.t.handed!.done = true;
        break;
      case "run.ended":
        if (b.outcome === "done") for (const a of asked.values()) if (a.lane === (e.lane ?? MAIN_LANE) && a.t.handed) a.t.handed.done = true;
        break;
      case "split.proposed":
        proposed.set(b.id, b);
        break;
      case "split.answered":
        if (b.answer !== "start") break;
        if (typeof b.budget === "number" && b.budget > 0) g.budget = b.budget;
        for (const t of b.threads ?? proposed.get(b.id)?.threads ?? []) g.tasks.push({ split: b.id, title: t.title, does: t.does, task: t.task, after: t.after ?? [], owns: t.owns ?? [], ...((p) => (p?.tool || p?.folder || p?.work ? { asked: { ...(p.tool ? { tool: p.tool } : {}), ...(p.folder ? { folder: p.folder } : {}), ...(p.work ? { work: true } : {}) } } : {}))(proposed.get(b.id)), ...(b.shared ? { shared: true } : {}), ...(t.tool || t.model || t.account ? { ask: { ...(t.tool ? { tool: t.tool } : {}), ...(t.model ? { model: t.model } : {}), ...(t.account ? { account: t.account } : {}) } } : {}), ...(t.computer ? { computer: t.computer } : {}) });
        break;
      case "thread.started": {
        // The one of that name not started yet first: a name two share (a thread renamed to a queued one's) left the second with no thread
        // for good, so it was opened again on every pass. With all started, it takes the place of the one there (Try another tool).
        const at = b.split ? (g.tasks.find((t) => t.split === b.split && t.title === b.title && !t.sid) ?? g.tasks.find((t) => t.split === b.split && t.title === b.title)) : g.tasks.find((t) => t.sid === b.sid);
        if (at) {
          if (at.sid && at.sid !== b.sid) at.replaced = [...(at.replaced ?? []), at.sid];
          if (at.sid !== b.sid) delete at.unstarted, delete at.handed;
          Object.assign(at, { sid: b.sid, invite: b.invite, tool: b.tool, startedAt: e.ts, ...(b.shared ? { shared: true } : {}) });
        } else g.tasks.push({ split: b.split ?? "", title: b.title, does: "", task: "", after: [], owns: [], sid: b.sid, invite: b.invite, tool: b.tool, startedAt: e.ts, ...(b.shared ? { shared: true } : {}) });
        break;
      }
      case "thread.unlinked":
        g.tasks = g.tasks.filter((t) => t.sid !== b.sid);
        break;
      case "thread.renamed": {
        // Its new name, and every wait on it ("After <name>") follows. Another of its split by that name already: told apart here, or a
        // queued one could end up waiting on a thread that waits on it.
        const at = g.tasks.find((t) => t.sid === b.sid);
        if (!at || !b.title || at.title === b.title) break;
        const taken = (name: string) => g.tasks.some((t) => t !== at && t.split === at.split && t.title === name);
        let title = b.title;
        for (let n = 2; taken(title); n++) title = `${b.title} ${n}`;
        for (const t of g.tasks) if (t.split === at.split) t.after = t.after.map((a) => (a === at.title ? title : a));
        at.title = title;
        break;
      }
      case "group.budget":
        g.budget = b.usd > 0 ? b.usd : null;
        break;
      case "group.paused":
        g.paused = { spent: b.spent, budget: b.budget, seq: e.seq };
        break;
      case "group.resumed":
        g.paused = null;
        break;
      case "group.watch":
        g.watched.push({ sid: b.sid, kind: b.kind, ...(b.endSeq !== undefined ? { endSeq: b.endSeq } : {}), ...(b.detail ? { detail: b.detail } : {}), seq: e.seq, ts: e.ts });
        {
          const at = b.sid ? g.tasks.find((t) => t.sid === b.sid) : g.tasks.find((t) => !t.sid && t.title === b.title);
          if (at && b.kind === "cut" && b.detail?.startsWith(NOT_STARTED)) at.unstarted = { n: (at.unstarted?.n ?? 0) + 1, at: e.ts, why: b.detail.slice(NOT_STARTED.length) };
          else if (at && b.kind === "woke" && b.detail?.startsWith("finish: ")) at.handed = { seq: e.seq, done: false };
          else if (at && b.kind === "finished") delete at.handed;
        }
        break;
      case "group.escalated":
        esc.set(b.id, { id: b.id, kind: b.kind, ...(b.sid ? { sid: b.sid } : {}), title: b.title, what: b.what, ...(b.tried ? { tried: b.tried } : {}), ...(b.why ? { why: b.why } : {}), seq: e.seq, ts: e.ts });
        break;
      case "group.answered":
        esc.delete(b.id);
        break;
      case "group.checked":
        g.checked.push({ sid: b.sid, endSeq: b.endSeq, ok: b.ok, command: b.command, note: b.note });
        break;
      case "group.ended":
        g.ended = { seq: e.seq, rows: b.rows, order: b.order, ...(b.split ? { split: b.split } : {}) };
        break;
    }
  }
  g.open = [...esc.values()];
  return g;
}

/** Whether this thread leads a group: it started linked threads, or has a split started. */
export const isGroup = (g: Group): boolean => g.tasks.length > 0;

// ── What may start (the task list's dependencies, the room to run, the budget) ────────────────────────────────────────────────

/** Running at once on the smallest computer: four, so an ordinary split starts whole (Arun, 2026-12-14: "make the thread setup faster"). */
export const RUNNING_MAX = 4;
/**
 * How many of a group's threads run at once on this computer (Arun, 2026-12-14: "why are threads being queued … smarter starting"):
 * a fixed four held a second split's threads back while the computer sat mostly idle. A thread mostly waits on its model (only Friday's
 * own heavy checks queue machine-wide, check-queue.ts heavySlot, not the ones an agent runs), so the bound is memory: 2 GB a thread, never
 * fewer than RUNNING_MAX, never more than the cores. 36 GB and 18 cores: eighteen. It was 4 GB and twelve at most, nine there, a guess: a real Claude Code
 * takes 200 to 300 MB and Friday's helper 55 (measured 2026-12-22, "WHY ARE WE CAPPING"), the rest left for a dev server. A computer
 * already overloaded starts no more until it eases (group-run.ts busy).
 */
export function runningRoom(totalGb: number, cores: number): number {
  return Math.max(RUNNING_MAX, Math.min(cores, Math.floor(totalGb / 2)));
}
/** New starts pause at this share of the budget; running threads finish their turn (section 8, decision 8). */
export const PAUSE_AT = 0.8;

/** A task's thread is finished, as the record has it: done (said, or proven). */
export const finishedState = (s: TaskState | undefined): boolean => s === "done" || s === "done-unchecked";

/**
 * A thread that can't answer an agreement proposed to it now: its task finished or stopped short, the person stopped it (`stopped`:
 * projection.ts state.stopped for its lane; a Stop writes run.pause, not a run.ended, so taskState doesn't read it as cut), or its
 * tool has none of Friday's tools (Aider, Pi). It isn't woken for one; the parent's driver answers for it (group-run.ts unanswered).
 */
export const cantAnswer = (s: TaskState | undefined, tool?: EngineTool | string, stopped = false): boolean =>
  finishedState(s) || s === "cut" || (stopped && s !== "running") || (!!tool && NO_AGENT_TOOLS.has(tool as EngineTool));

/**
 * Whether nothing more is to come of a task's thread: finished, or given to the parent's agent, whose turn on it has ended. What waits
 * on it may start then, and the group may end: one thread that couldn't start or finish kept both waiting for good (Arun, 2026-12-22).
 */
export const settled = (t: GroupTask, stateOf: (sid: string) => TaskState | undefined): boolean => {
  const s = t.sid ? stateOf(t.sid) : undefined;
  return finishedState(s) || (!!t.handed?.done && s !== "running");
};

/** The threads `t` waits on that aren't settled yet: every thread of its split by a name it waits on. */
export const waitsStill = (g: Group, t: GroupTask, stateOf: (sid: string) => TaskState | undefined): GroupTask[] =>
  t.after.flatMap((a) => g.tasks.filter((x) => x !== t && x.split === t.split && x.title === a && !settled(x, stateOf)));

/** Which computer a task's thread runs on, or is picked for: "" for this one, else the other's id. */
export type WhereOf = (t: GroupTask) => string;

/**
 * The waiting tasks that may start now: each thread it waits on settled, fewer than `max` running (the server passes runningRoom for
 * this computer), and the group not paused for its budget. In the split's own order. One picked for another computer takes none of this
 * one's room, only that one's own (as many as `far`). `not`: held back for now (a start that just failed).
 */
export function startable(g: Group, stateOf: (sid: string) => TaskState | undefined, max = RUNNING_MAX, ended?: (sid: string) => boolean, o: { where?: WhereOf; far?: number; not?: (t: GroupTask) => boolean } = {}): GroupTask[] {
  if (g.paused) return [];
  const room = new Map<string, number>();
  const out: GroupTask[] = [];
  for (const t of g.tasks) {
    if (t.sid || t.handed || o.not?.(t) || waitsStill(g, t, stateOf).length) continue;
    const at = o.where?.(t) ?? "";
    const left = room.get(at) ?? (at ? (o.far ?? max) : max) - runningCount(g, stateOf, ended, o.where, at);
    if (left > 0) out.push(t);
    room.set(at, left > 0 ? left - 1 : left);
  }
  return out;
}

/**
 * A group's threads running now on this computer (or on `at`, another): a turn going, or one just opened (idle before its first turn).
 * One idle after a turn ended (it ended on an open line, "want me to…?") runs nothing and holds no room: five such kept the last three
 * queued for good (Arun, 2026-12-14: "start the other threads get them out of queue"). `ended` says an idle thread holds none: it has
 * ended a turn, its tool never started, the person stopped it; without it, idle counts.
 */
export const runningCount = (g: Group, stateOf: (sid: string) => TaskState | undefined, ended?: (sid: string) => boolean, where?: WhereOf, at = ""): number =>
  g.tasks.filter((t) => {
    if (!t.sid || (where?.(t) ?? "") !== at) return false;
    const s = stateOf(t.sid);
    return s === undefined || s === "running" || (s === "idle" && !ended?.(t.sid));
  }).length;

/** Where a task that hasn't started stands: waiting on the threads it names, or queued behind the ones running, or paused. */
export function waitingWord(g: Group, t: GroupTask, stateOf: (sid: string) => TaskState | undefined, max = RUNNING_MAX, ended?: (sid: string) => boolean, where?: WhereOf): string {
  if (g.paused) return "Paused";
  if (t.handed) return `${t.handed.done ? "Done" : "Being done"} in this thread instead`;
  const on = new Set(waitsStill(g, t, stateOf).map((x) => x.title));
  if (on.size) return `After ${[...on].join(", ")}`;
  if (t.unstarted) return `Couldn't start, trying again: ${t.unstarted.why}`;
  return `Queued · ${Math.min(runningCount(g, stateOf, ended, where, where?.(t) ?? ""), max)} of ${max} running`;
}

/** The budget as it stands: the share spent, and whether new starts pause. No budget, no pause. */
export function budgetState(spent: number, budget: number | null): { share: number; pause: boolean } {
  if (!budget || budget <= 0) return { share: 0, pause: false };
  const share = spent / budget;
  return { share, pause: share >= PAUSE_AT };
}

/** Dollars as the strip says them: "$0.42", "$12", "<$0.01". */
export const usdWords = (n: number): string => (n <= 0 ? "$0" : n < 0.01 ? "<$0.01" : Number.isInteger(n) || n >= 10 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`);

/** The budgets offered on a first split: no silent default, the person picks one (decision 8). */
export const BUDGETS = [2, 5, 10, 25] as const;

// ── The watcher's rules (section 4, job 4), no model calls ──────────────────────────────────────────────────────────────────────

/** Quiet past this with no run: raised once. A run with no file change past NO_CHANGE_MS: raised once. */
export const QUIET_MS = 15 * 60_000;
export const NO_CHANGE_MS = 40 * 60_000;
/** Ends within this of each other wake the parent's driver once (section 3). */
export const WAKE_BATCH_MS = 15_000;

/** A thread cut short, or whose checks failed, longer ago than this is left as it is. */
export const STALE_MS = 24 * 3_600_000;

/** What the watcher knows of one child from its record. */
/** How long a thread whose turn ended asking something, or leaving work, is left before the person hears of it. */
export const ENDED_QUIET_MS = 60_000;

/**
 * Why a linked thread stands still, in words the person reads at a glance, with the two answers that fit (Arun, 2026-12-14: "fix this
 * logic and make it easier to understand"; "has been quiet for 16 minutes without finishing" said nothing of why or what to do).
 */
export type StallWhy = "asked" | "stopped" | "silent" | "slow";
/**
 * The line a thread's last message ends on, past the "Checks: …" line its brief asks for last: quoting that one said "stopped before it
 * was done. It said: "Checks: none run"" (2026-12-15, "Pi monitor", six times), and hid a question asked just above it.
 */
export function lastLine(said: string): string {
  const lines = said.trim().split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return lines.findLast((l) => !/^\W*checks?\b[^:]*:/i.test(l)) ?? lines.at(-1) ?? "";
}
export function stallWords(why: StallWhy, title: string, mins: number, said: string): string {
  const line = lastLine(said).slice(0, 200);
  const quote = line ? ` "${line}"` : "";
  if (why === "asked") return `"${title}" asked something and is waiting for an answer:${quote || " open it to see."}`;
  if (why === "stopped") return `"${title}" stopped before it was done.${quote ? ` It said:${quote}` : ""}`;
  if (why === "slow") return `"${title}" has been working ${mins} min without changing a file.`;
  return `"${title}" hasn't done anything for ${mins} min.`;
}

/** A clash in Bring together put to the person: which side of the file to keep (thread-combine.ts settle, by the person). */
export function clashActs(): { label: string; choice: ClashPick }[] {
  return [
    { label: "Keep what was in", choice: "ours" },
    { label: "Keep the incoming", choice: "theirs" },
    { label: "Keep both", choice: "both" },
  ];
}

/** The two answers to a stall, the likelier one last (the filled button): what each says and the choice it sends. */
export function stallActs(why: StallWhy | undefined): { label: string; choice: "decide" | "takeover" | "go" | "tool" }[] {
  if (why === "asked") return [{ label: "Let it decide", choice: "decide" }, { label: "Answer it", choice: "takeover" }];
  if (why === "stopped") return [{ label: "Open it", choice: "takeover" }, { label: "Keep it going", choice: "go" }];
  return [{ label: "Open it", choice: "takeover" }, { label: "Try another tool", choice: "tool" }];
}

export interface ChildFacts {
  sid: string;
  title: string;
  state: TaskState;
  /** Its latest run.ended, when there is one. */
  endSeq?: number;
  /** When anything last happened in it. */
  lastAt: number;
  /** When its running turn began, and when it last changed a file. */
  runAt?: number;
  changeAt?: number;
  /** The files its change set has now. */
  changed: string[];
  /** The person stopped it (or its parent's agent did): never sent on by Friday. */
  stopped?: boolean;
  /** Out of usage: it goes on by itself when that comes back. */
  limited?: boolean;
  /** Its turn failed on something passing (its model's service down) and is set to be tried again by itself. */
  resumes?: boolean;
  /** Its coding tool never started: no folder, and on no other computer. */
  unattached?: boolean;
  /** Nothing was ever asked of it (a second agent opened beside this thread, not written to yet). */
  blank?: boolean;
}

export type WatchAct =
  | { kind: "finished" | "failed" | "blocked" | "cut"; endSeq: number }
  | { kind: "quiet" | "stuck"; since: number }
  | { kind: "crossover"; file: string; owner: string };

/** Whether `file` is one a task owns: the same path, under a folder it owns, or a match for a pattern with `*`. */
export function owned(file: string, owns: readonly string[]): boolean {
  const f = file.replace(/\\/g, "/").replace(/^\.\//, "");
  return owns.some((o) => {
    const p = o.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
    if (!p) return false;
    if (p.includes("*")) return new RegExp(`^${p.replace(/[.+?^${}()|[\]]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*")}$`).test(f);
    return f === p || f.startsWith(`${p}/`);
  });
}

/**
 * What the watcher raises for one child now: its end, once per end; quiet past QUIET_MS with no run, or a run with no file change
 * past NO_CHANGE_MS, once each since it last moved; a file it changed that another task owns, once per file. Never anything about a
 * finished task but its end (spec 31 job 7: never nudge a finished task).
 */
export function watchChild(c: ChildFacts, g: Group, now: number, t: { quiet?: number; noChange?: number } = {}): WatchAct[] {
  const out: WatchAct[] = [];
  const seen = g.watched.filter((w) => w.sid === c.sid);
  const END: Partial<Record<TaskState, "finished" | "failed" | "blocked" | "cut">> = { done: "finished", "done-unchecked": "finished", "failed-check": "failed", blocked: "blocked", cut: "cut" };
  const end = END[c.state];
  if (end && c.endSeq !== undefined && !seen.some((w) => w.endSeq === c.endSeq && (w.kind === end || (end === "finished" && w.kind === "failed")))) out.push({ kind: end, endSeq: c.endSeq });
  // A turn that ended asking something or leaving work is raised after a minute, not fifteen: waiting longer changes nothing (Arun,
  // 2026-12-14: "fix this logic and make it easier to understand").
  const quietMs = c.endSeq !== undefined ? Math.min(t.quiet ?? QUIET_MS, ENDED_QUIET_MS) : (t.quiet ?? QUIET_MS);
  // Nothing read of it (lastAt 0: its record gone or unreadable) is no stall: read as quiet since 1970, three threads brought together
  // hours before were raised as "hasn't done anything for 29956230 min" and their parent told to finish them (2026-12-15 22:30).
  // Never one the person stopped, one nothing was asked of, one whose tool never started (group-run.ts unstarted), or one waiting for
  // its usage to come back. One cut short by an error, or left standing on a failed check, is seen through too: nothing else sends it on,
  // and what waits on it stayed queued for good (Arun, 2026-12-22). Not one that stopped long ago (STALE_MS): the person moved on.
  const over = c.state === "cut" || c.state === "failed-check";
  const wait = c.state === "failed-check" ? (t.quiet ?? QUIET_MS) : quietMs;
  if ((c.state === "idle" || (over && now - c.lastAt < STALE_MS)) && !c.stopped && !c.blank && !c.unattached && !c.limited && !c.resumes && c.lastAt > 0 && now - c.lastAt > wait && !seen.some((w) => w.kind === "quiet" && w.ts >= c.lastAt)) out.push({ kind: "quiet", since: c.lastAt });
  const moved = c.changeAt ?? c.runAt ?? c.lastAt;
  if (c.state === "running" && now - moved > (t.noChange ?? NO_CHANGE_MS) && !seen.some((w) => w.kind === "stuck" && w.ts >= moved)) out.push({ kind: "stuck", since: moved });
  if (!finishedState(c.state) || end) {
    const me = g.tasks.find((x) => x.sid === c.sid);
    for (const other of g.tasks) {
      // Only what its own split's threads own: what each owns is declared per split, and a thread's brief names only those. Against
      // an earlier split's threads, long brought together, a follow-up thread was raised for eleven files at once (2026-12-15 22:43).
      if (other === me || !other.owns.length || (me && other.split !== me.split)) continue;
      for (const f of c.changed) if (owned(f, other.owns) && !(me && owned(f, me.owns)) && !seen.some((w) => w.kind === "crossover" && w.detail === f)) out.push({ kind: "crossover", file: f, owner: other.title });
    }
  }
  return out;
}

/**
 * The escalation ladder for a failed check, per task (section 5): its own driver retries once with the failure in front of it (Friday's
 * own check sends it back already when it ran the check: then that was the retry); the second failure wakes the parent's driver; the
 * third goes to the person, once.
 */
export function ladder(failures: number): "retry" | "parent" | "person" {
  return failures <= 1 ? "retry" : failures === 2 ? "parent" : "person";
}

// ── What the parent's driver and a child are told ───────────────────────────────────────────────────────────────────────────────

/** A child's task as its agent is told it: the task, what it owns and what the others own, and that Friday reports back for it. */
export function childBrief(t: Pick<SplitThread, "title" | "task" | "owns">, all: readonly Pick<SplitThread, "title" | "owns">[], parent: { title: string; asker: string; sid: string }, checks: readonly string[] = [], agreements = ""): string {
  const others = all.filter((x) => x.title !== t.title && x.owns?.length).map((x) => `${x.title}: ${x.owns!.join(", ")}`);
  const owns = t.owns?.length ? `\n\nYou own: ${t.owns.join(", ")}.${others.length ? ` Other linked threads own: ${others.join("; ")}. If you must change one of their files, you may, but say so in your last message.` : ""}` : others.length ? `\n\nOther linked threads own: ${others.join("; ")}. Leave their files alone unless you must, and say so if you do.` : "";
  // "(Started by … from …)" is how the thread knows its parent (orchestration.ts linkedSids): kept word for word.
  // Its own proof (the checks research, 2026-12-14, recommendation 4: Paradev's "checks" envelope, Codex and Devin running the
  // project's commands in their own loop): the exact commands, and a line of what came of them, so Friday reruns only what it can't trust.
  // One big check, when the threads are brought together (Arun, 2026-12-15: "get rid of the checks we have in general after each turn and
  // only do one big check when we are bringing everything in"): a thread runs only the tests its change touches, never the whole suite,
  // so four threads don't run four suites at once (the load went past 100 on 2026-12-14).
  const prove = checks.length ? `\n\nBefore you finish, run only the tests your change touches${checks.some((c) => /tsc|typecheck/.test(c)) ? " and the type check" : ""}, after your last edit. Don't run the whole suite: it runs once, on everything together, when the threads are brought together. End your last message with one line per check: "Checks: <command> → passed" or "→ failed: <what failed>".` : "";
  // The group's agreements (agreements.ts agreementsText), so a thread started after one was made builds to it from its first turn.
  const agreed = agreements ? `\n\n${agreements}` : "";
  return `${t.task}${owns}${prove}${agreed}\n\n(Started by ${parent.asker} from "${parent.title}". You are one linked thread of it, in your own copy of the code; Friday tells it when you finish, so you needn't message it. Don't start threads of your own.)`;
}

/** Why a thread stands still with Friday leaving it so, for the parent's agent. */
const HELD_WORD = { stopped: "was stopped by the person and stays so until they send it on", limit: "is out of usage and goes on by itself when that comes back" } as const;

/**
 * What is left of a group besides the threads just ended (`but`): how many go on by themselves (working, starting, queued, or sent on by
 * Friday), and a line for each that waits on one that doesn't. The parent's agent was told threads were "still going" with nothing
 * running: they waited on one that had stopped (Arun, 2026-12-22).
 */
export function whatIsLeft(g: Group, facts: (sid: string) => ChildFacts | undefined, but: ReadonlySet<string> = new Set()): { going: number; held: string[] } {
  const stateOf = (sid: string) => facts(sid)?.state;
  /** Why this one doesn't go on by itself, or null when it does. */
  const why = (t: GroupTask, seen: readonly GroupTask[] = []): string | null => {
    const f = t.sid ? facts(t.sid) : undefined;
    if (t.handed) return "is yours to finish";
    if (f?.stopped) return HELD_WORD.stopped;
    if (f?.limited) return HELD_WORD.limit;
    if (f?.state === "blocked") return "is waiting on the person";
    if (t.sid || seen.includes(t)) return null;
    for (const on of waitsStill(g, t, stateOf)) {
      const w = why(on, [...seen, t]);
      if (w) return `waits on "${on.title}", which ${w}`;
    }
    return null;
  };
  const open = g.tasks.filter((t) => !settled(t, stateOf) && !(t.sid && (but.has(t.sid) || facts(t.sid)?.blank)));
  const held = open.flatMap((t) => ((w) => (w ? [`"${t.title}" ${w}`] : []))(why(t)));
  return { going: open.length - held.length, held };
}

/** What the parent's driver is told when children end, batched: one line each, their last words capped (F6). */
/**
 * Whether a batch of ends is worth a turn of the parent's agent. A thread finishing is said by its Update card, and the last one by the
 * End check card: waking the parent for them got "Noted." under a "Friday sent the agent a note" line, once per thread and once more at
 * the end (2026-12-14 review of p3-strip-working). It is woken when there is something for it to do: one stopped short or waits on a
 * question. A failed check climbs the ladder (its own hint ask), and a conflict while bringing them together asks it then.
 */
export function wakeNeeded(ends: readonly { state: TaskState; files?: number; said?: string }[], _left: number): boolean {
  return ends.some((e) => e.state === "blocked" || e.state === "cut" || isReport(e));
}

/**
 * A finished thread that changed no files and said something: an audit, a review, research. Its report goes to the parent's agent
 * whole, to act on (Arun, 2026-12-15: "Pass audit results to the driver whole"): cut at 1,500 characters, the parent's agent dug the
 * tables out of the thread's transcript instead.
 */
export const isReport = (e: { state: TaskState; files?: number; said?: string }): boolean => finishedState(e.state) && e.files === 0 && !!e.said?.trim();
/** How much of one report the parent's agent is given. */
export const REPORT_MAX = 20_000;
/** What each other thread said, in the one note: these characters between them, never less than SAID_LEAST each. */
const SAID_MAX = 1500;
const SAID_LEAST = 300;
/** Where the rest of it is, for an agent, which doesn't see the chat's cards. */
const REST_IN = "in the thread: manage_threads check";

/**
 * `changes`: whether any of the group's threads has changes of its own to bring in. Friday brings them together itself since 2026-12-15;
 * "the person brings their work together from the end check" was said to a parent whose threads changed nothing (2026-12-16 01:05).
 */
export function wakeText(ends: readonly { sid?: string; title: string; state: TaskState; files: number; said: string; check: string; /** Why it stopped short, when Friday leaves it so. */ why?: "stopped" | "limit" }[], left: number, changes = true, held: readonly string[] = []): string {
  const WORD: Partial<Record<TaskState, string>> = { done: "finished", "done-unchecked": "finished (nothing ran to check it)", "failed-check": "finished, but its checks failed", blocked: "is waiting on the person", cut: "stopped short" };
  const word = (e: (typeof ends)[number]) => (e.why ? HELD_WORD[e.why] : (WORD[e.state] ?? "ended"));
  const each = ends.map((e) => (isReport(e) ? `- "${e.title}" ${word(e)} with a report and no file changes. Its report, whole:\n\n${capBack(e.said, REPORT_MAX, REST_IN)}\n` : `- "${e.title}" ${word(e)}${e.files ? `, ${e.files} file${e.files === 1 ? "" : "s"}` : ""}${e.check ? `, ${e.check}` : ""}: ${capBack(e.said || "(it said nothing)", Math.max(SAID_LEAST, Math.floor(SAID_MAX / Math.max(1, ends.length))), REST_IN)}`)).join("\n");
  const rest = left ? `${left} other linked thread${left === 1 ? " is" : "s are"} still going; you're woken again when ${left === 1 ? "it ends" : "they end"}.` : held.length || ends.some((e) => !finishedState(e.state)) ? "No other linked thread is running now. Friday brings them together once each has finished." : changes ? "Every linked thread has ended: Friday brings their changes together into this thread and runs the checks once on the result." : "Every linked thread has ended. None changed a file, so there is nothing to bring together.";
  const act = ends.some(isReport) ? " Act on each report: what it found that is worth fixing becomes follow-up threads (start_session, one per area, with what to change and where), or say in one line why not." : "";
  return `[Friday] Linked thread${ends.length === 1 ? "" : "s"} ended:\n${each}\n\n${rest}${held.length ? ` Not going on yet: ${held.join("; ")}.` : ""}${act} Don't redo their work or message them to check in. If one needs a hint, say it in one line for the person. End your turn with one short line.`;
}

/**
 * What failed on a thread's end, from whichever record failed it (orchestration.ts taskState's three): a check in Friday's verdict, a
 * repo check, or a claim the check contradicted, else the verdict's own why. Read from the verdict alone, a repo check's failure reached
 * the thread as "`its checks` failed" over an empty block, and it found nothing to fix (2026-12-15, "API leftovers (A1)").
 */
export function failureOf(events: readonly SessionEvent[], endSeq: number): { command: string; tail: string } {
  const at = events.filter((e) => e.seq > endSeq);
  const v = at.findLast((e) => e.body.type === "proof.verdict" && e.body.run === endSeq);
  const bad = v?.body.type === "proof.verdict" ? v.body.checks.find((c) => c.ran && !c.ok) : undefined;
  if (bad) return { command: bad.command, tail: bad.tail ?? "" };
  const repo = at.findLast((e) => e.body.type === "repo.checked" && e.body.run === endSeq && !e.body.ok && !e.body.timedOut);
  if (repo?.body.type === "repo.checked") return { command: repo.body.command, tail: repo.body.output ?? "" };
  const claim = at.findLast((e) => e.body.type === "claim.checked" && e.body.run === endSeq && e.body.verdict === "contradicted");
  if (claim?.body.type === "claim.checked") return { command: claim.body.command ?? `its ${claim.body.kind}`, tail: `You said: "${claim.body.claim}". Friday ran ${claim.body.command ? `\`${claim.body.command}\`` : "the check"} and it says otherwise.` };
  return { command: "its checks", tail: v?.body.type === "proof.verdict" ? (v.body.why ?? "") : "" };
}

/** What a child is told when Friday's own check of its "done" failed: the failure, once (escalation step 1). */
export function retryText(command: string, tail: string): string {
  return `[Friday] You said this was done, so Friday ran the project's checks on it: \`${command}\` failed.\n\n\`\`\`\n${tail.slice(-2500)}\n\`\`\`\n\nFix the first failure, run the checks again, and say where it stands. Don't skip or disable anything to get there.`;
}

/**
 * The crossovers the parent's driver must act on: a file one linked thread changed that another owns, which the owner has changed too,
 * while one of the two still works (so a word to it can still change what it does). A crossover alone is a quiet Friday line in the
 * parent's chat and a line in "How they worked it out": waking the parent for each one got a "Noted." in the chat every time (Arun,
 * 2026-12-14, the orch review's p3-end-check). Two finished threads that both changed it are settled when they're brought together.
 * Once per file.
 */
export interface Clash {
  file: string;
  /** The thread that crossed into the file, and the one that owns it. */
  by: { sid: string; title: string };
  owner: { sid: string; title: string };
  /** Of the two, the ones still working: who the parent can still tell. */
  working: string[];
  /** Neither owns it: the two simply changed the same file (overlaps). */
  overlap?: true;
}
export function clashes(g: Group, kids: (sid: string) => { state: TaskState; changed: readonly string[] } | undefined): Clash[] {
  const out: Clash[] = [];
  for (const w of g.watched) {
    // A claim line ("<file> · <title>", group-run.ts claim) stands for the crossover it replaces, once the thread did change the file.
    const file = w.kind === "crossover" ? w.detail : w.kind === "claim" ? w.detail?.split(" · ")[0] : undefined;
    if (!file || g.watched.some((x) => x.kind === "settle" && x.detail === file) || out.some((c) => c.file === file)) continue;
    const by = g.tasks.find((t) => t.sid === w.sid);
    const owner = g.tasks.find((t) => t !== by && t.sid && (!by || t.split === by.split) && owned(file, t.owns));
    const a = by?.sid ? kids(by.sid) : undefined;
    const o = owner?.sid ? kids(owner.sid) : undefined;
    if (!by?.sid || !owner?.sid || !a || !o || !o.changed.some((f) => f === file)) continue;
    if (w.kind === "claim" && !a.changed.some((f) => f === file)) continue;
    const working = [a.state === "running" ? by.title : "", o.state === "running" ? owner.title : ""].filter(Boolean);
    if (working.length) out.push({ file, by: { sid: by.sid, title: by.title }, owner: { sid: owner.sid, title: owner.title }, working });
  }
  return out;
}

/**
 * Two linked threads, each in its own copy, that both changed a file no task owns (an owned one is the crossover rule's, above): caught
 * as they work, not first as a conflict when they're brought together (Arun, 2026-12-15: "Flag two threads editing the same file, even
 * without declared ownership"). Once per file; `changed` is each thread's files relative to its own copy. Shared-worktree threads have
 * file claims instead.
 */
export function overlaps(g: Group, kids: (sid: string) => { state: TaskState; changed: readonly string[] } | undefined): Clash[] {
  const out: Clash[] = [];
  const seen = (f: string) => out.some((c) => c.file === f) || g.watched.some((w) => (w.kind === "settle" || w.kind === "crossover") && w.detail === f);
  const live = g.tasks.filter((t) => t.sid && !t.shared && kids(t.sid));
  for (const [i, a] of live.entries()) {
    const ka = kids(a.sid!)!;
    for (const b of live.slice(i + 1)) {
      const kb = kids(b.sid!)!;
      const theirs = new Set(kb.changed);
      for (const f of ka.changed) {
        if (!theirs.has(f) || seen(f) || g.tasks.some((t) => owned(f, t.owns))) continue;
        const working = [ka.state === "running" ? a.title : "", kb.state === "running" ? b.title : ""].filter(Boolean);
        out.push({ file: f, by: { sid: a.sid!, title: a.title }, owner: { sid: b.sid!, title: b.title }, working, overlap: true });
      }
    }
  }
  return out;
}

/** What the parent's driver is told about clashes, batched (one wake for those found within the batch). */
export function settleText(list: readonly Clash[]): string {
  const each = list.map((c) => `- ${c.file}: "${c.by.title}" [id ${c.by.sid}] and "${c.owner.title}" [id ${c.owner.sid}]${c.overlap ? "" : ", which owns it,"} both changed it. Still working: ${c.working.map((t) => `"${t}"`).join(" and ")}.`).join("\n");
  return `[Friday] Linked threads both changed the same file:\n${each}\n\nWork out how the two changes fit, and tell the thread still working what to keep with message_session (one message to it, then end your turn with one short line). Don't edit files yourself for this.`;
}

/** What the parent's driver is told when a child failed its checks twice (job 4); a crossover's text, for older logs' labels. */
export function parentAskText(kind: "failed" | "crossover", o: { title: string; detail: string; sid?: string }): string {
  const id = o.sid ? ` [id ${o.sid}]` : "";
  if (kind === "crossover") return `[Friday] Linked thread "${o.title}"${id} changed ${o.detail}. Tell the person in one line whether that will clash when the threads are brought together. Don't edit files yourself for this.`;
  return `[Friday] Linked thread "${o.title}"${id} failed its checks twice: ${o.detail}\n\nIf you can see why, send it one hint with message_session (one message, then end your turn); else say so in one line and the person decides.`;
}

// ── Merge order and the end check (jobs 5 and 6) ────────────────────────────────────────────────────────────────────────────────

/**
 * The order threads are brought together in: what others wait on first (the task list's `after`), then the smallest change first,
 * then as the split listed them.
 */
export function mergeOrder(items: readonly { sid: string; title: string; after: readonly string[]; size: number }[]): string[] {
  const left = items.map((x, i) => ({ ...x, i }));
  const out: string[] = [];
  const placed = new Set<string>();
  while (left.length) {
    const ready = left.filter((x) => x.after.every((a) => placed.has(a) || !items.some((y) => y.title === a)));
    const pick = (ready.length ? ready : left).sort((a, b) => a.size - b.size || a.i - b.i)[0]!;
    out.push(pick.sid);
    placed.add(pick.title);
    left.splice(left.indexOf(pick), 1);
  }
  return out;
}

/**
 * The check that actually ran on a child's last turn, from its record: Friday's verdict, a repo check, Friday's own group check, or
 * none. Nothing ran is never a pass.
 */
export function endCheckOf(events: readonly SessionEvent[], endSeq: number | undefined, own?: { ok: boolean; command: string; note: string }): EndRow["check"] {
  if (endSeq === undefined) return { by: "none", ok: null, note: "No turn ended yet" };
  const after = events.filter((e) => e.seq > endSeq && (e.lane ?? MAIN_LANE) === MAIN_LANE);
  const v = after.findLast((e) => e.body.type === "proof.verdict" && e.body.run === endSeq);
  if (v?.body.type === "proof.verdict" && v.body.phase !== "checking") {
    const ran = v.body.checks.filter((c) => c.ran);
    if (ran.length) {
      const bad = ran.find((c) => !c.ok);
      const by = ran.every((c) => c.by === "agent") ? "agent" : "friday";
      return { by, ok: !bad && v.body.phase === "verified", command: (bad ?? ran[0]!).command, note: bad ? `${bad.command} failed` : `${ran.map((c) => c.command).join(", ")} passed` };
    }
  }
  const repo = after.findLast((e) => e.body.type === "repo.checked" && e.body.run === endSeq && !e.body.timedOut);
  if (repo?.body.type === "repo.checked") return { by: "friday", ok: repo.body.ok, command: repo.body.command, note: `${repo.body.command} ${repo.body.ok ? "passed" : "failed"}` };
  if (own) return { by: "friday", ok: own.ok, command: own.command, note: own.note };
  // Not a failure: since 2026-12-15 the whole check runs once, on everything together, at Bring together.
  return { by: "none", ok: null, note: "Checked when brought together" };
}

/**
 * A row of the end check with nothing to bring in: it changed no files, and no check ran on it. Never merged (thread-combine.ts skips it,
 * group-run.ts toBring leaves it out), so never "checked when brought together" either.
 */
export const nothingIn = (r: Pick<EndRow, "files" | "check">): boolean => r.files === 0 && r.check.ok === null;

/** A row's check in words: what ran, or that it changed nothing; logs from before kept "Checked when brought together" for those too. */
export const rowNote = (r: Pick<EndRow, "files" | "check">): string => (nothingIn(r) ? "Changed no files" : r.check.note);

/** The end check in a line for the card's head: "3 threads · checks pass", "1 of 3 failed its checks", "2 checked, 1 when brought together". */
export function endWords(rows: readonly EndRow[]): { text: string; tone: "pass" | "fail" | "none" } {
  const failed = rows.filter((r) => r.check.ok === false).length;
  const empty = rows.filter(nothingIn).length;
  const none = rows.filter((r) => r.check.ok === null).length - empty;
  const checked = rows.length - none - empty;
  if (failed) return { text: `${failed} of ${rows.length} failed ${failed === 1 ? "its" : "their"} checks`, tone: "fail" };
  if (empty === rows.length) return { text: rows.length === 1 ? "It changed no files" : "None changed a file", tone: "none" };
  const nothing = empty ? `, ${empty} changed nothing` : "";
  if (!checked) return { text: `Checked once, when brought together${nothing}`, tone: "none" };
  if (none) return { text: `${checked} checked, ${none} when brought together${nothing}`, tone: "none" };
  return { text: `Checks pass${nothing}`, tone: "pass" };
}

/** Text of a thread's last words for the parent: its last agent message on the main lane. */
export function lastSaid(events: readonly SessionEvent[]): string {
  const m = events.findLast((e) => (e.lane ?? MAIN_LANE) === MAIN_LANE && e.body.type === "agent.message" && !!e.body.text.trim());
  return m?.body.type === "agent.message" ? m.body.text.trim() : "";
}

// ── Shared worktrees: file claims (Arun's go, 2026-12-14) ───────────────────────────────────────────────────────────────────────

/** How long a thread that went to edit another's uncommitted file is given before it is told: it may have only read it. */
export const CLAIM_WAIT_MS = 4000;

/** The files an edit step names, relative to the folder: Edit, Write, MultiEdit and the like, by their file path. */
export function editedPaths(calls: readonly { name: string; arguments?: unknown }[], root: string | readonly string[]): string[] {
  const out: string[] = [];
  for (const c of calls) {
    // As the log keeps them (projection.ts wrote): "edit" and "write", their arguments a JSON string.
    if (!/^(?:edit|multiedit|write|notebookedit|str_replace_based_edit_tool|write_file|edit_file|create_file)$/i.test(c.name)) continue;
    let a: Record<string, unknown> = {};
    try {
      a = (typeof c.arguments === "string" ? JSON.parse(c.arguments) : (c.arguments ?? {})) as Record<string, unknown>;
    } catch {
      continue;
    }
    const p = [a.file_path, a.path, a.filePath, a.notebook_path].find((x): x is string => typeof x === "string");
    if (p) out.push(relTo(root, p));
  }
  return [...new Set(out)];
}
/**
 * A path as it reads from the top of the worktree. `root` may be several spellings of one folder (the lane's cwd as given, and its
 * `root` with links resolved): a tool reports what its own working folder resolves to, so on a Mac a folder under /var came back as
 * /private/var/..., matched nothing, and no file claim was ever found (the escalate walk, 2026-12-14).
 */
export const relTo = (root: string | readonly string[], p: string): string => {
  const f = p.replace(/\\/g, "/");
  for (const one of typeof root === "string" ? [root] : root) {
    const r = one.replace(/\\/g, "/").replace(/\/+$/, "");
    if (r && f.startsWith(`${r}/`)) return f.slice(r.length + 1);
  }
  return f.replace(/^\.\//, "");
};

/** What a thread is told when it went to change a file another thread in its worktree has changed and not committed. */
export function claimText(file: string, other: string): string {
  return `[Friday] ${file} is being changed by the linked thread "${other}", and its change isn't committed yet. Wait for it, or work elsewhere: don't overwrite its change. If you need it changed, say so in one line for the person.`;
}
