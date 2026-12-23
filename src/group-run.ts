import { createHash, randomBytes } from "node:crypto";
import { cpus, totalmem } from "node:os";
import { capBack } from "./orchestration.js";
import { failureOf, FINISH_HERE, lastLine, NOT_STARTED, overlaps, owned, runningCount, settled, stallWords, waitsStill, type StallWhy } from "./groups.js";
import { agreementsOf, agreementsText, checkRequest, covers, diffPath, normPath, parseCheck, repoPath, type Agreement } from "./agreements.js";

/** How many times a stalled linked thread is told to carry on before its parent's agent finishes the task. */
const CARRY_ON_MAX = 3;
/** How many times a thread whose coding tool didn't start is started again before its parent's agent does the task, and how far apart. */
const START_AGAIN = 2;
const START_GAP_MS = 30_000;
import { budgetState, cantAnswer, CLAIM_WAIT_MS, claimText, clashes, QUIET_MS, settleText, STALE_MS, type Clash, editedPaths, relTo, childBrief, endCheckOf, finishedState, groupOf, isGroup, ladder, lastSaid, mergeOrder, wakeNeeded, parentAskText, retryText, runningRoom, startable, waitingWord, wakeText, watchChild, whatIsLeft, WAKE_BATCH_MS, type ChildFacts, type EndRow, type Group, type GroupTask } from "./groups.js";
import { codeThread, driverLane, leadOf, taskState, type TaskState } from "./orchestration.js";
import { laneName } from "./session/core.js";
import { runOf, type SessionState } from "./session/projection.js";
import { asleep, type Sleeps, type ThreadEnd } from "./sleep.js";
import { spendOf } from "./spend.js";
import { toolNamed, toolOfModel } from "./thread-run.js";
import { checkingNow, type CheckingNow } from "./checking-now.js";
import { leavesMore } from "./keep-going.js";
import { planLimitHit } from "./limit-reset.js";
import { stillLimited } from "./limited.js";
import type { Rehearsal } from "./thread-combine.js";
import { draftedMade, draftsWaiting, type CombineState } from "./thread-split.js";
import { MAIN_LANE, type ClashPick, type EngineTool, type EventBody, type SessionEvent } from "./types.js";

/** Linked threads one group runs at once on this computer (groups.ts runningRoom): from its memory and cores, read once. */
// FRIDAY_GROUP_ROOM is for measuring (e2e/local-many-threads.spec.ts): the same number at once whatever computer it runs on.
const ROOM = Number(process.env.FRIDAY_GROUP_ROOM) || runningRoom(totalmem() / 2 ** 30, cpus().length);

/**
 * Spec 31 phase 3, the running part: Friday's watcher over each group of linked threads, with no model calls (section 4, jobs 4 to 7).
 * Woken by the threads' own events (hear) and on a slow tick, it reads the record and:
 *
 * - starts each waiting task once the threads it waits on are done, as many at once as the computer has room for, never past the budget's pause;
 * - pauses new starts at 80% of the group's budget, and asks the person;
 * - notes each child's end once and wakes the parent's driver once per end, batched within fifteen seconds;
 * - runs the project's checks itself, once, on a child that said done with nothing behind it;
 * - climbs the escalation ladder on a failed check: the child retries once, then the parent's driver, then the person;
 * - raises a child quiet past fifteen minutes, or running with no file change past forty, once, to the person's Needs you;
 * - notes a file one child changed that another owns, once, as a quiet line; wakes the parent's driver (batched) only when the owner
 *   changed it too and one of the two still works;
 * - once every task is done, keeps the end check: each thread's check as it actually ran, and the order to merge them in.
 *
 * It never sends a finished task on (job 7): only its end is ever noted. What it opens, where, and on which machine is GroupDeps.open's.
 */

export interface GroupDeps {
  state(sid: string): Promise<SessionState>;
  events(sid: string): Promise<SessionEvent[]>;
  /**
   * The thread was deleted (or closed some way that didn't unlink it): its state reads back blank, so without this it stayed in its
   * parent's group as "Working" for good and still owned its files (Arun, 2026-12-15, the edai400 fork). Absent in tests.
   */
  gone?(sid: string): Promise<boolean>;
  /** Kept in `sid`'s log as Friday. */
  append(sid: string, body: EventBody, lane?: string): Promise<{ ok: boolean }>;
  /** A Friday instruction to `lane` of `sid`, and its agent woken. */
  instruct(sid: string, lane: string, text: string, o?: { agreement?: true }): Promise<boolean>;
  /**
   * Opens a task's thread under `parent`: a new session filed under it (options.parent), its own copy of the code, its one agent on
   * `tool` (the split's, else the parent driver's), its brief as given, and thread.started kept in the parent. Returns the new sid.
   * Spec 32 seam: where the thread runs is this call's to decide.
   */
  open(parent: string, task: GroupTask, o: { brief: string; tool?: EngineTool }): Promise<string>;
  /**
   * How the start of `sid`'s coding tool stands here (app.ts openThread, in the background for a split's thread): going now, over
   * ("done", "failed"), or undefined when this Friday never began one, so it was closed in the middle of it. Absent in tests that start none.
   */
  opening?(sid: string): "now" | "done" | "failed" | undefined;
  /** Starts the coding tool of a thread that never got one, on the same session, in the background; `unstarted` is told if it can't. */
  reopen?(parent: string, sid: string, task: GroupTask): void;
  /** Stops a thread's running turn, as its own Stop does. */
  stop(sid: string): Promise<void>;
  /** Whether the person is Away now, and whether this parent's project lets splits start on their own then. */
  away(): Promise<boolean>;
  autoOn(parent: string): Promise<boolean>;
  /** The project's Ship when green (thread-combine.ts ship): Friday's own Bring together opens a pull request and sees its CI through. */
  shipOn?(parent: string): Promise<boolean>;
  setShip?(parent: string, on: boolean): Promise<void>;
  /** Starts a proposed split, as the person's Start does (app.ts split.act): false when it couldn't be, its card still up. */
  startSplit(parent: string, id: string): Promise<boolean | void>;
  /**
   * The finished threads merged in a hidden copy off the parent's folder and checked there in the background (thread-combine.ts
   * rehearse): Bring together then finds them checked. Absent in tests.
   */
  rehearse?(parent: string, threads: { title: string; cwd: string }[], agreements?: readonly Agreement[]): Promise<Rehearsal>;
  /**
   * Brings these finished threads together onto the parent's branch, as Bring together does, committed by itself once merged (the parent's agent checks it)
   * (app.ts split.act bring, auto). Absent in tests.
   */
  bring?(parent: string, sids: string[], split?: string): Promise<unknown>;
  /**
   * Where the parent's Bring together stands in this Friday (core.split.live): null when none is going here. A card a restart left
   * mid-way is marked ended the first time it is asked (thread-combine.ts forgotten). Absent in tests.
   */
  combining?(parent: string): Promise<{ state: CombineState } | null>;
  /** The person's pick of a side for the clash Bring together waits on (thread-combine.ts settle, by the person). */
  settleClash?(parent: string, keep: ClashPick): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Threads of `parent` ended: whoever sleeps on them is woken, and the ends still to tell its agent are given back (sleep.ts heard). */
  sleepers?: Sleeps["heard"];
  /**
   * Whether a change keeps an agreement (agreements.ts checkRequest's words): the reply, KEPT or "BROKEN: why", from one call on the
   * cheapest model of `sid`'s own coding tool, gated by the day's cap. Null when the cap is spent or the call failed, and then nothing
   * turns broken. Absent in tests that don't check.
   */
  checkAgreement?(sid: string, request: string): Promise<string | null>;
  /** The project's check commands in the parent's folder (thread-combine.ts checkCommands), named in each thread's brief. */
  checkCommands?(parent: string): Promise<string[]>;
  /** A coding tool that is here and isn't `not`, for Try another tool; null when there is none. */
  otherTool(parent: string, not: EngineTool | undefined): Promise<EngineTool | null>;
  /** Turns the project's "start splits on their own while Away" on or off. */
  setAuto(parent: string, on: boolean): Promise<void>;
  /**
   * The parents with a group, kept across restarts: the watcher knew them only in memory, so after Friday restarted a thread gone quiet
   * (no events of its own to wake it) was never raised until someone opened its parent (the review walk). Absent in tests.
   */
  keep?: { add(sid: string): Promise<void>; drop(sid: string): Promise<void>; all(): Promise<string[]> };
  /**
   * This computer is overloaded now (load above its cores; check-queue.ts overloaded): a group with a thread running here starts no more
   * until it eases, one with none starts one. Absent in tests.
   */
  busy?(): boolean;
  /** Shorter waits for the e2e walk (FRIDAY_GROUP_QUIET_MS and so on): the spec's own otherwise. */
  waits?: { quiet?: number; noChange?: number; batch?: number; tick?: number; claim?: number; /** After a start, before the kept groups are looked at. */ recall?: number; /** Before a split that couldn't start on its own while Away is tried again. */ again?: number; /** Between two tries at starting a thread's coding tool. */ start?: number; /** After the last finish, before the finished threads are merged together. */ roll?: number };
}

/** The files a thread changed itself, by its own edits (projection.ts wrote), among what its folder has changed now, relative to it. */
export function ownFiles(s: SessionState, lane: string): string[] {
  const e = s.engines[lane];
  const root = [e?.cwd ?? "", ...(e?.root && e.root !== e.cwd ? [e.root] : [])].filter(Boolean);
  // Another repo's file (multi-repo) under that repo's folder name, as the group names it (agreements.ts repoPath, diffPath).
  const wrote = new Set((s.wrote?.[lane] ?? []).map((p) => repoPath(relTo(root, p), [], e?.dirs ?? [])));
  return (s.diffs[lane]?.files ?? []).map((f) => (f.repo ? diffPath(f, root) : relTo(root, f.path))).filter((p) => wrote.has(p));
}

/**
 * A member whose holds and owned files are let go: its task finished, was cut short, or the person stopped it (groups.ts cantAnswer,
 * without its tool: a thread on Aider or Pi still keeps what it works on).
 */
export function letGo(state: SessionState, facts: { state: TaskState; lane: string }): boolean {
  return cantAnswer(facts.state, undefined, !!state.stopped?.[facts.lane]);
}

/** A child's facts for the watcher, from its own record. */
export function factsOf(sid: string, title: string, state: SessionState, events: readonly SessionEvent[]): ChildFacts & { lane: string; size: number } {
  const lane = driverLane(state);
  const on = (e: SessionEvent) => (e.lane ?? MAIN_LANE) === lane;
  // A linked thread's turn that ended as done, its last words leaving nothing more and asking nothing, is finished, whatever words it
  // used: one that described its work ("The actions row is rendered by…") read Idle here while the sidebar ticked it done, and then
  // "quiet for 15 minutes without finishing" (Arun, 2026-12-14: "the linked threads and stuff are bugged ... idk what this means").
  const t = ((r) => {
    if (r.state !== "idle" || r.endSeq === undefined) return r;
    const end = events.find((e) => e.seq === r.endSeq);
    if (end?.body.type !== "run.ended" || end.body.outcome !== "done") return r;
    const start = events.findLast((e) => e.seq < end.seq && on(e) && e.body.type === "run.started")?.seq ?? 0;
    const said = events.findLast((e) => e.seq > start && e.seq < end.seq && on(e) && e.body.type === "agent.message" && !!e.body.text.trim());
    const text = said?.body.type === "agent.message" ? said.body.text : "";
    return text && !leavesMore(text) ? { state: "done-unchecked" as TaskState, endSeq: r.endSeq } : r;
  })(((r) => {
    // Its own suite still running in the background since its turn ended ("Now waiting on the suite; I'll be woken"): still at work,
    // so the group neither counts it finished nor calls it quiet until the suite is heard to end (Arun, 2026-12-14).
    const c = r.state !== "running" ? checkingNow(events, lane) : null;
    // Asleep until something it waits for (sleep.ts): its turn ended, its work didn't.
    return c?.by === "agent" || (r.state !== "running" && asleep(state, lane)) ? { state: "running" as TaskState } : r;
  })(taskState(state, events, lane)));
  const run = events.findLast((e) => on(e) && e.body.type === "run.started");
  const change = events.findLast((e) => on(e) && e.body.type === "agent.diff" && e.body.files.length > 0);
  const files = state.diffs[lane]?.files ?? [];
  // Stopped since its last turn began: by the person (or for them: a cap on what it may spend, a go-ahead they refused), never undone by
  // Friday. Its own pause of a turn going round in a loop isn't one: that thread is seen through like any that stopped short.
  const since = run?.seq ?? 0;
  const halt = t.state === "running" ? undefined : events.findLast((e) => e.seq > since && on(e) && (e.body.type === "run.pause" || e.body.type === "run.cancel"));
  const stopped = !!halt && (halt.actor?.id !== "friday" || (halt.body.type === "run.pause" && halt.body.refused !== undefined) || events.some((e) => e.seq > since && on(e) && e.body.type === "run.capped"));
  // Out of usage, or its model's service down: it goes on by itself when that lifts (agent-mesh.ts onLimit), and is quiet only from then.
  const cutAt = t.state === "cut" ? events.findLast((e) => e.seq === t.endSeq) : undefined;
  const limit = cutAt?.body.type === "run.ended" ? planLimitHit(cutAt.body.error, cutAt.ts) : null;
  const armed = t.state === "cut" && (state.resumes?.[lane]?.at ?? 0) > Date.now() - 5 * 60_000;
  const limited = !!limit && (armed || stillLimited(events as SessionEvent[], lane));
  const engine = state.engines[lane];
  return {
    sid,
    title,
    lane,
    state: t.state,
    ...(t.endSeq !== undefined ? { endSeq: t.endSeq } : {}),
    ...(stopped ? { stopped: true } : {}),
    ...(limited ? { limited: true } : armed ? { resumes: true } : {}),
    ...(engine && !engine.cwd && !engine.computer && !events.some((e) => on(e) && (e.body.type === "engine.attached" || e.body.type === "run.started")) ? { unattached: true } : {}),
    ...(events.length && !run && !events.some((e) => on(e) && e.body.type === "instruction") ? { blank: true } : {}),
    lastAt: Math.max(events.at(-1)?.ts ?? 0, limit?.resetsAt && limit.resetsAt < Date.now() ? limit.resetsAt : 0),
    ...(t.state === "running" && run ? { runAt: run.ts } : {}),
    ...(change ? { changeAt: change.ts } : {}),
    // Another repo's file (multi-repo) under that repo's folder name, as holds and agreements name it.
    changed: files.map((f) => (f.repo ? diffPath(f, [state.engines[lane]?.cwd ?? "", state.engines[lane]?.root ?? ""].filter(Boolean)) : f.path)),
    size: files.reduce((n, f) => n + (f.additions || 0) + (f.deletions || 0), 0),
  };
}

/** A child's end put toward the parent's wake. */
type Ended = ThreadEnd & Parameters<typeof wakeText>[0][number];

/** One task as the strip shows it (routes/group.ts GET). */
export interface StripTask {
  title: string;
  does: string;
  after: string[];
  owns: string[];
  sid?: string;
  invite?: string;
  tool?: string;
  /** Where it stands: a TaskState, or "waiting" for a task not started yet. */
  state: TaskState | "waiting";
  /** For a waiting task, why: "After Rates", "Queued", "Paused". */
  waits?: string;
  /** When its running turn began, for the live clock. */
  since?: number;
  spent: number;
  files: number;
  /** Its branch, and the lines its change adds and takes out (Orca's card: branch and changes on each workspace). */
  branch?: string;
  add?: number;
  del?: number;
  /** In the parent's own worktree. */
  shared?: boolean;
  /** It has ended a turn (so idle means quiet, not starting). */
  ended?: boolean;
  /** Its work being checked now, its turn over (checking-now.ts): by Friday or by its own suite, since when. */
  checking?: CheckingNow;
}

export interface GroupView {
  /** This thread leads a group (it started linked threads). */
  tasks: StripTask[];
  budget: number | null;
  spent: number;
  paused: boolean;
  auto: boolean;
  /** Ship when green is on for its project. */
  ship?: boolean;
  open: Group["open"];
  ended: Group["ended"];
  /** The merge order as it stands, by sid (job 5). */
  order: string[];
  /** This thread is a linked thread: its parent, to name in its header. */
  parent?: { sid: string; title: string; invite?: string };
  /**
   * The threads working in this thread's own worktree with it (a shared linked thread and its parent, or the parent's shared children):
   * Details' Workspace lists them, each with where it stands (Arun's go, 2026-12-14: shared worktrees).
   */
  sharing: { sid: string; title: string; invite?: string; state: TaskState | "waiting"; /** Something of it waits on the person. */ needs?: boolean }[];
  /**
   * A linked thread's view: its siblings' sids, and whether their group is still going (a task waiting to start, or not every task
   * finished). The page keeps reading while it is, and a sibling the sidebar hasn't filed yet is filed: a thread that waits on
   * another started while the person looked at a finished sibling, and never reached the sidebar (phase 3's failing shared step).
   */
  family?: { sids: string[]; open: boolean };
  /**
   * The merge bringing this thread's linked threads together, as it is now (thread-combine.ts live): its state and how many threads are
   * in; null when none is going. Absent where the server doesn't say, and the page reads the chat's last merge card instead.
   */
  bringing?: { state: CombineState; merged: number; of: number } | null;
  /** Details' Between agents (betweenOf): absent when nothing has passed between the group's threads. */
  between?: BetweenView;
}

/**
 * What passed between a group's threads, for Details' Between agents section (agent coordination, task 7): the agreements, the files
 * each holds, and the latest of what they said and did to each other, newest first. Read only.
 */
export interface BetweenView {
  agreements: Agreement[];
  holds: { path: string; title: string; why?: string; sid?: string }[];
  /**
   * One line each, newest first (the newest LATEST_KEPT of them): proposals, answers, breaks, fixes, claims, and asks and messages
   * between members, with the thread that did it (`sid`) when one did: the chat card puts that thread's computer beside it.
   */
  latest: { at: number; text: string; sid?: string }[];
  /** How many lines there are in all. */
  total: number;
  /** Each member's title by sid, for the agreements' threads. */
  names: Record<string, string>;
  /**
   * The computer each member's coding tool runs on, by sid (Arun, 2026-12-19: the computers in the card's folded line): `machine`
   * its name there (EngineInfo.machine), `computer` the id of another of your computers it runs on (absent: this one).
   */
  where?: Record<string, { machine?: string; computer?: string }>;
}

/** The most lines of Between agents' Latest sent to the page. */
const LATEST_KEPT = 300;

/** An agreement's title inside a line: lowercase first, unless it starts with an acronym ("API shape"). */
const inLine = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);
/** A message's first line, cut short. */
const said = (s: string) => {
  const one = s.trim().split("\n")[0]!.trim();
  return one.length > 72 ? `${one.slice(0, 71).trimEnd()}…` : one;
};
const both = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * Between agents for a group (GroupView.between), from the root's log (agreements, claims) and each member's own (asks and messages
 * to another member, answered or not). `members` is every member with its log, the root among them; `held` is its driver's hold,
 * `owns` its task's files while that task is started and unfinished. Null when the group has nothing between its threads.
 */
export function betweenOf(root: string, members: readonly { sid: string; title: string; events: readonly SessionEvent[]; held?: { paths: string[]; why?: string }; owns?: string[]; where?: { machine?: string; computer?: string } }[]): BetweenView | null {
  const names: Record<string, string> = Object.fromEntries(members.map((m) => [m.sid, m.title]));
  const nameOf = (sid: string) => names[sid] ?? sid;
  const rootEvents = members.find((m) => m.sid === root)?.events ?? [];
  const agreements = agreementsOf(rootEvents);
  const holds: BetweenView["holds"] = [];
  const seen = new Set<string>();
  const hold = (sid: string, path: string, title: string, why?: string) => {
    const p = normPath(path);
    if (!p || seen.has(`${p}|${title}`)) return;
    seen.add(`${p}|${title}`);
    holds.push({ path: p, title, ...(why ? { why } : {}), sid });
  };
  for (const m of members) {
    for (const p of m.held?.paths ?? []) hold(m.sid, p, m.title, m.held?.why);
    for (const p of m.owns ?? []) hold(m.sid, p, m.title, "its task");
  }
  const lines: { at: number; seq: number; text: string; sid?: string }[] = [];
  const line = (e: SessionEvent, text: string, sid?: string) => lines.push({ at: e.ts, seq: e.seq, text, ...(sid ? { sid } : {}) });
  // The root's log, in order: titles by id as they were, a made one said once, a keep said only when it clears a break.
  const titles = new Map<string, string>();
  const brokenBy = new Map<string, string>();
  for (const e of rootEvents) {
    const b = e.body;
    switch (b.type) {
      case "agreement.made":
        if (!titles.has(b.id)) line(e, `Friday agreed ${inLine(b.title)} between ${both(b.between.map(nameOf))}`);
        titles.set(b.id, b.title);
        break;
      case "agreement.proposed":
        titles.set(b.id, b.title);
        line(e, `${b.fromTitle} proposed ${inLine(b.title)}`, b.from);
        break;
      case "agreement.answered": {
        const t = titles.get(b.id);
        if (t) line(e, `${b.byTitle} ${b.answer === "accept" ? "accepted" : "declined"} ${inLine(t)}${b.forThread ? ` for ${nameOf(b.forThread)}` : ""}`, b.by);
        break;
      }
      case "agreement.broken": {
        const t = titles.get(b.id);
        if (!t) break;
        // As agreementsOf reads it: the latest break is the one a keep has to clear.
        brokenBy.set(b.id, b.sid);
        line(e, `${b.title} broke ${inLine(t)} in ${b.file}`, b.sid);
        break;
      }
      case "agreement.kept": {
        const t = titles.get(b.id);
        if (!t || brokenBy.get(b.id) !== b.sid) break;
        brokenBy.delete(b.id);
        line(e, `${nameOf(b.sid)} fixed ${inLine(t)}`, b.sid);
        break;
      }
      case "group.watch":
        if (b.kind === "unchecked" && b.detail) line(e, b.detail);
        if (b.kind === "claim" && b.detail) {
          const [file, other] = b.detail.split(" · ");
          line(e, `${b.title} went to change ${file}, held by ${other}`, b.sid);
        }
        break;
    }
  }
  // Each member's asks and messages to another member: one line each, an ask marked once its answer came.
  for (const m of members) {
    const answered = new Set(m.events.flatMap((e) => (e.body.type === "peer.answer" ? [e.body.re] : [])));
    for (const e of m.events) {
      const b = e.body;
      if (b.type !== "peer.sent" || !(b.to.sid in names) || b.to.sid === m.sid) continue;
      line(e, b.ask ? `${m.title} asked ${b.to.title}: ${said(b.text)}${answered.has(b.ask) ? " · answered" : ""}` : `${m.title} told ${b.to.title}: ${said(b.text)}`, m.sid);
    }
  }
  if (!agreements.length && !holds.length && !lines.length) return null;
  lines.sort((x, y) => y.at - x.at || y.seq - x.seq);
  const where = Object.fromEntries(members.flatMap((m) => (m.where && (m.where.machine || m.where.computer) ? [[m.sid, m.where]] : [])));
  return { agreements, holds, latest: lines.slice(0, LATEST_KEPT).map(({ at, text, sid }) => ({ at, text, ...(sid ? { sid } : {}) })), total: lines.length, names, ...(Object.keys(where).length ? { where } : {}) };
}

/**
 * The threads Friday brings together by itself once a group ends, in merge order: each with work of its own (it changed files), never
 * one that works in the parent's own folder (shared), which has nothing of its own to merge.
 */
export function toBring(tasks: readonly { sid?: string; shared?: boolean }[], rows: readonly { sid: string; files: number }[], order: readonly string[]): string[] {
  const own = new Set(tasks.filter((t) => t.sid && !t.shared).map((t) => t.sid));
  return order.filter((sid) => own.has(sid) && (rows.find((r) => r.sid === sid)?.files ?? 0) > 0);
}

/** The agreements block for a brief in this group (agreements.ts agreementsText), threads named by their titles. */
function groupAgreements(root: string, rootTitle: string, g: Group, rootEvents: readonly SessionEvent[]): string {
  // A started split's drafted ones not made yet (their threads start side by side): named by title, kept to from the first turn.
  return agreementsText([...agreementsOf(rootEvents), ...draftsWaiting(rootEvents)], (s) => (s === root ? rootTitle : (g.tasks.find((t) => t.sid === s)?.title ?? s)));
}

export class GroupWatch {
  private soon = new Map<string, NodeJS.Timeout>();
  /** When each pending look is due: a sooner one replaces a later (a check that landed waited out the grace timer). */
  private due = new Map<string, number>();
  private busy = new Set<string>();
  private again = new Set<string>();
  /** Parents with a group, for the tick. */
  private known = new Set<string>();
  /** Each group's threads running on this computer, as its last look counted them: the room is the computer's, not each group's. */
  private runningHere = new Map<string, number>();
  /** Groups with tasks not started yet: looked at again when a thread ends anywhere, since a place may have come free. */
  private waitingGroups = new Set<string>();
  /** Children's ends waiting to wake their parent's driver, batched. */
  private ends = new Map<string, { list: Ended[]; timer: NodeJS.Timeout }>();
  private settles = new Map<string, { list: Clash[]; timer: NodeJS.Timeout }>();
  private parentOf = new Map<string, string | null>();
  private tick: NodeJS.Timeout | null = null;

  constructor(private d: GroupDeps) {}

  /** The slow tick (60 s, section 4 job 4): quiet and stuck threads are noticed even when nothing happens in them. */
  start(): void {
    if (this.tick) return;
    // The groups known before a restart: each looked at once, a little after the start (the lanes that were going come back first).
    void this.d.keep
      ?.all()
      .then((list) => list.forEach((p, i) => (this.track(p), this.schedule(p, (this.d.waits?.recall ?? 10_000) + i * 500))))
      .catch(() => {});
    // Spread across the minute, not all at once: every group looked at in the same moment stopped the server for a quarter second.
    const every = this.d.waits?.tick ?? 60_000;
    this.tick = setInterval(() => {
      const all = [...this.known];
      all.forEach((p, i) => this.schedule(p, Math.floor((i * every) / Math.max(1, all.length) / 2)));
    }, every);
    this.tick.unref?.();
  }

  stopAll(): void {
    if (this.tick) clearInterval(this.tick);
    for (const t of this.soon.values()) clearTimeout(t);
    for (const e of this.ends.values()) clearTimeout(e.timer);
    for (const t of this.later) clearTimeout(t);
    for (const t of this.rolling.values()) clearTimeout(t);
  }

  /** A parent with a group: watched on the tick, and remembered for after a restart. */
  private track(parent: string): void {
    if (this.known.has(parent)) return;
    this.known.add(parent);
    void this.d.keep?.add(parent).catch(() => {});
  }

  /** Every event this node wrote: a child's or a parent's that can change its group. */
  hear(sid: string, ev: { body: EventBody }): void {
    const t = ev.body.type;
    if (t === "session.updated") this.parentOf.delete(sid);
    if (t === "split.proposed") return void this.auto(sid, ev.body.type === "split.proposed" ? ev.body.id : "").catch(() => {});
    if (t === "split.answered" || t === "thread.started" || t === "group.budget" || t === "group.resumed") {
      this.track(sid);
      return this.schedule(sid);
    }
    // A turn ending anywhere in a group: a proposal left waiting on a thread that can't answer goes to the parent's driver.
    // A person's Stop writes run.pause and no run.ended: heard too.
    if (t === "run.ended" || t === "run.pause") void this.unanswered(sid).catch((e) => console.error("[groups] agreements", e));
    // A turn that changed files an agreement covers: checked against it (once per agreement per run).
    if (t === "run.ended") void this.keptTo(sid, ev as Partial<SessionEvent>).catch((e) => console.error("[groups] agreement check", e));
    if (t === "agent.message") return void this.claim(sid, ev as { body: Extract<EventBody, { type: "agent.message" }>; lane?: string }).catch((e) => console.error("[groups] claim", e));
    if (t !== "run.ended" && t !== "run.started" && t !== "proof.verdict" && t !== "repo.checked" && t !== "agent.diff" && t !== "engine.approval" && t !== "session.created") return;
    void this.parent(sid).then((p) => {
      if (!p) return;
      this.track(p);
      this.schedule(p, t === "agent.diff" ? 3000 : 1200);
      // A turn ended: a place on this computer may be free for another group's queued threads.
      if (t === "run.ended") for (const q of this.waitingGroups) if (q !== p) this.schedule(q, 1500);
    });
  }

  /** Claims told, by thread, file and the thread holding it: how many times, so a second is the person's. */
  private claimed = new Map<string, number>();

  /**
   * The other members of `sid`'s group (its parent and every linked thread) with what each keeps for itself: what its driver holds
   * (claim_files), what its started, unfinished task owns (only its own split's tasks, and not a file `sid`'s own task owns, as the
   * crossover rule reads them), and, sharing `sid`'s worktree, what it changed and hasn't committed. Null when `sid` is in no group.
   */
  private async keepers(sid: string): Promise<{ root: string; me: SessionState; roots: string[]; dirs: string[]; of: (file: string) => { sid: string; title: string; why?: string; changed?: true } | null; changedBy: (file: string) => { sid: string; title: string } | null } | null> {
    const root = (await this.parent(sid)) ?? sid;
    const g = groupOf(await this.d.events(root).catch(() => [] as SessionEvent[]));
    if (!g.tasks.some((t) => t.sid)) return null;
    const rootState = await this.d.state(root);
    const members = [{ sid: root, title: rootState.title, task: undefined as GroupTask | undefined }, ...g.tasks.filter((t) => t.sid).map((t) => ({ sid: t.sid!, title: t.title, task: t as GroupTask | undefined }))];
    const mine = members.find((m) => m.sid === sid);
    if (!mine) return null;
    const me = sid === root ? rootState : await this.d.state(sid);
    const e = me.engines[driverLane(me)];
    const roots = [e?.cwd ?? "", ...(e?.root && e.root !== e.cwd ? [e.root] : [])];
    const sharing = (m: (typeof members)[number]) => (m.sid === root ? !!mine.task?.shared : !!m.task?.shared && (sid === root || !!mine.task?.shared));
    const rows = (
      await Promise.all(
        members
          .filter((m) => m.sid !== sid)
          .map(async (m) => {
            const st = m.sid === root ? rootState : await this.d.state(m.sid).catch(() => null);
            if (!st) return null;
            const lane = driverLane(st);
            const t = m.task;
            const changed = sharing(m) ? ownFiles(st, lane) : [];
            const hold = st.holds?.[lane];
            const owns = t?.owns.length && (!mine.task || t.split === mine.task.split) ? t.owns : [];
            // Finished, cut short or stopped: what it held and owned is let go (agent coordination, goal 8); its uncommitted change stays.
            // Its record is read only when it keeps something.
            if ((hold?.paths.length || owns.length) && letGo(st, factsOf(m.sid, m.title, st, await this.d.events(m.sid).catch(() => [] as SessionEvent[])))) return { sid: m.sid, title: m.title, held: [] as string[], owns: [] as string[], changed };
            return { sid: m.sid, title: m.title, held: hold?.paths ?? [], ...(hold?.why ? { why: hold.why } : {}), owns, changed };
          }),
      )
    ).filter((r): r is NonNullable<typeof r> => !!r);
    const of = (file: string) => {
      for (const r of rows) {
        if (r.held.length && covers({ files: r.held }, file)) return { sid: r.sid, title: r.title, ...(r.why ? { why: r.why } : {}) };
        if (r.owns.length && owned(file, r.owns) && !(mine.task && owned(file, mine.task.owns))) return { sid: r.sid, title: r.title, why: "its task" };
        if (r.changed.includes(file)) return { sid: r.sid, title: r.title, changed: true as const };
      }
      return null;
    };
    // Only what another thread sharing this worktree changed and hasn't committed: the one thing the write guard refuses.
    const changedBy = (file: string) => {
      const r = rows.find((x) => x.changed.includes(file));
      return r ? { sid: r.sid, title: r.title } : null;
    };
    return { root, me, roots, dirs: e?.dirs ?? [], of, changedBy };
  }

  /**
   * For each path, the other member of `sid`'s group keeping it: held by its driver, owned by its started, unfinished task, or (in
   * `sid`'s own worktree) changed and not committed. Paths come back repo-relative with forward slashes. [] outside a group.
   */
  async heldInGroup(sid: string, paths: readonly string[]): Promise<{ path: string; title: string; why?: string }[]> {
    const k = await this.keepers(sid);
    if (!k) return [];
    const out: { path: string; title: string; why?: string }[] = [];
    for (const p of new Set(paths.map((x) => repoPath(relTo(k.roots, x), [], k.dirs)).filter(Boolean))) {
      const h = k.of(p);
      if (h) out.push({ path: p, title: h.title, ...(h.why ? { why: h.why } : {}) });
    }
    return out;
  }

  /**
   * Before a write (Claude Code's PreToolUse hook, runner/tool-hooks.ts guardSettings): the member of this group sharing `sid`'s
   * worktree that has `path` changed and not committed, or null. The write is then refused before it happens, with that thread named.
   * A file another thread holds or owns is never refused (holds are warnings: the edit step's note says so after it).
   */
  async claimHolder(sid: string, path: string): Promise<string | null> {
    const k = await this.keepers(sid);
    if (!k) return null;
    const file = repoPath(relTo(k.roots, path), [], k.dirs);
    const h = k.changedBy(file);
    if (!h) return null;
    // Refused with the reason already: the edit step's note after it would say it twice.
    this.denied.set(`${sid}|${file}`, Date.now());
    return h.title;
  }
  /** Writes the guard refused, by "sid|file", when: the edit step's claim note skips them for two minutes. */
  private denied = new Map<string, number>();

  /**
   * File claims across the group: an edit step by a thread on a file another member keeps (heldInGroup). After a moment (it may have
   * only read it), if it is still kept, its agent is told to leave it or work elsewhere; a second time, plainly to leave it. One watch
   * line per file: none when the pass already noted the same file as a crossover.
   */
  private async claim(sid: string, ev: { body: Extract<EventBody, { type: "agent.message" }>; lane?: string }): Promise<void> {
    if (!ev.body.toolCalls?.length || !editedPaths(ev.body.toolCalls, []).length) return;
    // Only its driver's edits: another lane's step reads nothing of the group.
    const lane = driverLane(await this.d.state(sid));
    if ((ev.lane ?? MAIN_LANE) !== lane) return;
    const first = await this.keepers(sid);
    if (!first) return;
    const files = editedPaths(ev.body.toolCalls, first.roots).map((f) => repoPath(f, [], first.dirs));
    if (!files.length) return;
    for (const file of files) {
      if (Date.now() - (this.denied.get(`${sid}|${file}`) ?? 0) < 120_000) continue;
      const other = first.of(file);
      if (!other) continue;
      await new Promise((r) => setTimeout(r, this.d.waits?.claim ?? CLAIM_WAIT_MS));
      if ((await this.keepers(sid))?.of(file)?.sid !== other.sid) continue;
      const key = `${sid}|${file}|${other.sid}`;
      const n = (this.claimed.get(key) ?? 0) + 1;
      this.claimed.set(key, n);
      const g = groupOf(await this.d.events(first.root).catch(() => [] as SessionEvent[]));
      const crossed = g.watched.some((w) => w.sid === sid && w.kind === "crossover" && !!w.detail && normPath(w.detail) === file);
      if (n === 1 && !crossed) await this.d.append(first.root, { type: "group.watch", sid, title: first.me.title, kind: "claim", detail: `${file} · ${other.title}` });
      const told = other.changed ? claimText(file, other.title) : heldText(file, other.title, other.why);
      if (n === 1) await this.d.instruct(sid, lane, told);
      // Again: told plainly to leave it to the thread that has it, never put to the person (Arun, 2026-12-14: fully autonomous).
      else if (n === 2) await this.d.instruct(sid, lane, `${told} Leave ${file} to "${other.title}" and finish the rest of your task; say in your last message what you needed changed there.`);
    }
  }

  /**
   * The root (parent) of `sid`'s group, where its agreements are written: its parent while it is one of the parent's started
   * threads, itself when it is a parent with started threads, else null (no group).
   */
  async rootOf(sid: string): Promise<string | null> {
    const root = (await this.parent(sid)) ?? sid;
    const g = groupOf(await this.d.events(root).catch(() => [] as SessionEvent[]));
    if (!g.tasks.some((t) => t.sid)) return null;
    return root === sid || g.tasks.some((t) => t.sid === sid) ? root : null;
  }

  /** Proposals the parent's driver was asked to answer for a thread, by "id|sid": once each. */
  private askedFor = new Set<string>();

  /**
   * Nobody left waiting on an agreement: on a turn's end in a group, each proposal still waiting on a thread that can't answer it
   * (finished, stopped, unlinked, or on a tool without Friday's tools) goes to the parent's driver, once per proposal and thread, to
   * accept or decline for it (answer_agreement with thread, kept as forThread).
   */
  async unanswered(sid: string): Promise<void> {
    if (!(await this.parent(sid)) && !this.known.has(sid)) return;
    const root = await this.rootOf(sid);
    if (!root) return;
    const [rState, rEvents] = await Promise.all([this.d.state(root), this.d.events(root)]);
    const waiting = agreementsOf(rEvents).filter((a) => a.status === "proposed" && a.waitingOn.length);
    if (!waiting.length) return;
    const g = groupOf(rEvents);
    const titleOf = (s: string) => (s === root ? rState.title : (g.tasks.find((t) => t.sid === s)?.title ?? s));
    for (const a of waiting.reverse()) {
      for (const t of a.waitingOn) {
        const key = `${a.id}|${t}`;
        // Taken before any wait, so two turn ends heard together ask once; given back when it isn't asked after all, so a later end
        // (or a failed send) tries again.
        if (this.askedFor.has(key)) continue;
        this.askedFor.add(key);
        // The parent's own thread waiting on it: answered by the parent itself, not "for" itself.
        const text =
          t === root
            ? `[Friday] "${a.title}" was proposed to this thread and still waits on its answer. Answer it yourself with answer_agreement (id ${a.id}): accept, or decline with a note.`
            : `[Friday] "${a.title}" was proposed to "${titleOf(t)}", which can't answer now. Accept or decline it for that thread with answer_agreement (id ${a.id}).`;
        // Already asked before Friday restarted: the instruction is in the parent's log.
        if (rEvents.some((e) => e.body.type === "instruction" && e.body.text === text)) continue;
        const sent = (await this.cantAnswerNow(root, g, t, a).catch(() => false)) && (await this.d.instruct(root, await this.lead(root, driverLane(rState)), text, { agreement: true }).catch(() => false));
        if (!sent) this.askedFor.delete(key);
      }
    }
  }

  /**
   * The covered patches last checked, by "id|sid" and their hash: the same ones aren't checked again (a covered file stays in a thread's
   * change set run after run). Taken before the call, given back when no verdict came, so a run heard twice checks once.
   */
  private checkedPatches = new Map<string, string>();
  /** Breaks the parent's driver was told to settle, by "id|seq of the agreement.broken": once each. */
  private settledUp = new Set<string>();

  /**
   * Friday checks the code keeps to the agreements: a member's run that ended with files an agreement binding it covers (its last
   * change set) is checked on the cheap model, seeing only the terms and those files' patches, and only when those patches changed
   * since the thread's last verdict on it. Broken: kept in the root and both sides told once, to settle it between them (a second
   * thread breaking one already broken tells both sides, and the first stays the one that broke it). Kept by the thread that broke it:
   * cleared. Broken again by that thread after it changed the files again: the parent's driver is told once to settle it (the
   * ladder's "parent" step), never the person. No verdict (cap spent, call failed, an answer that isn't one) changes nothing.
   */
  private async keptTo(sid: string, ev: Partial<SessionEvent>): Promise<void> {
    if (!this.d.checkAgreement) return;
    // Not in any group: nothing to read (as unanswered checks).
    if (!(await this.parent(sid)) && !this.known.has(sid)) return;
    const root = await this.rootOf(sid);
    if (!root) return;
    const [rEvents, events, me] = await Promise.all([this.d.events(root), this.d.events(sid), this.d.state(sid)]);
    const lane = ev.lane ?? MAIN_LANE;
    if (lane !== driverLane(me)) return;
    const on = (e: SessionEvent) => (e.lane ?? MAIN_LANE) === lane;
    const end = ev.seq ?? events.findLast((e) => on(e) && e.body.type === "run.ended")?.seq;
    if (!end) return;
    const start = events.findLast((e) => e.seq < end && on(e) && e.body.type === "run.started")?.seq ?? 0;
    const diff = events.findLast((e) => e.seq > start && e.seq < end && on(e) && e.body.type === "agent.diff");
    const eng = me.engines[lane];
    const roots = [eng?.cwd ?? "", ...(eng?.root && eng.root !== eng.cwd ? [eng.root] : [])].filter(Boolean);
    const changed = diff?.body.type === "agent.diff" ? diff.body.files.map((f) => ({ path: diffPath(f, roots), patch: f.patch })) : [];
    const bound = agreementsOf(rEvents).filter((a) => (a.status === "agreed" || a.status === "changing" || a.status === "broken") && a.between.includes(sid));
    for (const a of bound) {
      const patches = changed.filter((f) => covers(a, f.path));
      // Changed again since the last verdict: checked. The same patches, or none: only the settle step below.
      const verdict = patches.length ? await this.checkOnce(a, sid, patches, rEvents) : null;
      // Read again after the wait: another run's check may have written since.
      const now = await this.d.events(root);
      const cur = agreementsOf(now).find((x) => x.id === a.id);
      if (!cur || cur.status === "proposed") continue;
      const g = groupOf(now);
      const rTitle = (await this.d.state(root)).title;
      const titleOf = (s: string) => (s === root ? rTitle : (g.tasks.find((t) => t.sid === s)?.title ?? s));
      if (verdict?.v.kept) {
        if (cur.broken?.sid === sid) await this.d.append(root, { type: "agreement.kept", id: a.id, sid, patches: verdict.hash });
        continue;
      }
      if (cur.broken?.sid === sid) {
        // Still broken by the thread that broke it, at the end of its next run after it was told (whatever that run did): up the
        // ladder to the parent's driver, once per break.
        const brokeEv = now.findLast((e) => e.body.type === "agreement.broken" && e.body.id === a.id);
        const brokeAt = brokeEv?.seq ?? 0;
        const toldAt = events.findLast((e) => on(e) && e.body.type === "instruction" && !!e.body.agreement && e.body.text.startsWith(`[Friday] "${a.title}" is broken in `) && e.ts >= (brokeEv?.ts ?? 0));
        if (!toldAt || end < toldAt.seq) continue;
        const k = `${a.id}|${brokeAt}`;
        if (this.settledUp.has(k)) continue;
        this.settledUp.add(k);
        // Told before Friday restarted: the instruction is in the parent's log after the break.
        if (now.some((e) => e.seq > brokeAt && e.body.type === "instruction" && e.body.text.includes(`"${a.title}" is still broken`) && e.body.text.includes(`(id ${a.id})`))) continue;
        const file = verdict && !verdict.v.kept ? verdict.file : cur.broken.file;
        const why = (verdict && !verdict.v.kept ? verdict.v.why : cur.broken.why) || "it doesn't match the terms";
        const others = a.between.filter((s) => s !== sid).map(titleOf);
        const text = `[Friday] "${a.title}" is still broken in ${file} after "${titleOf(sid)}" was told: ${why}. Agreed: ${a.terms}. Settle it between "${titleOf(sid)}"${others.length ? ` and "${others.join('", "')}"` : ""}: tell them which way to go, or propose a change (id ${a.id}).`;
        const sent = await this.d.instruct(root, await this.lead(root, driverLane(await this.d.state(root))), text, { agreement: true }).catch(() => false);
        if (!sent) this.settledUp.delete(k);
        continue;
      }
      if (!verdict) continue;
      const { file } = verdict;
      const why = verdict.v.why || "it doesn't match the terms";
      // A fresh break is written; one already broken by another thread keeps that thread as the one that broke it.
      if (!cur.broken) await this.d.append(root, { type: "agreement.broken", id: a.id, sid, title: titleOf(sid), file, why, patches: verdict.hash });
      const told = (other?: string) => `[Friday] "${a.title}" is broken in ${file}: ${why}. Agreed: ${a.terms}. ${other ? `Settle it with "${other}" (ask_session), then keep to it or propose a change.` : "Keep to it or propose a change."}`;
      // Only threads that can still answer hear it (a finished or stopped one would be started again for it).
      const hear = async (s: string): Promise<string | null> => ((await this.canHear(root, g, s).catch(() => false)) ? s : null);
      const rest = a.between.filter((s) => s !== sid);
      const live = (await Promise.all(rest.map(hear))).filter((s): s is string => !!s);
      const gone = rest.filter((s) => !live.includes(s));
      const to = async (s: string, text: string) => {
        const st = await this.d.state(s);
        const l = s === root ? await this.lead(root, driverLane(st)) : driverLane(st);
        await this.d.instruct(s, l, text, { agreement: true }).catch(() => false);
      };
      const breakerHears = !!(await hear(sid));
      if (breakerHears) await to(sid, told(live.length ? live.map(titleOf).join('", "') : undefined));
      for (const s of live) await to(s, told(titleOf(sid)));
      // The other side (or the breaker) can't answer: the parent's driver settles it with whoever can, unless it is already told above.
      const unheard = [...gone, ...(breakerHears ? [] : [sid])];
      if (unheard.length && root !== sid && !live.includes(root)) {
        const cant = unheard.map(titleOf).join('", "');
        await to(root, `[Friday] "${a.title}" is broken in ${file} by "${titleOf(sid)}": ${why}. Agreed: ${a.terms}. "${cant}" can't answer now, so settle it: tell ${breakerHears ? `"${titleOf(sid)}"` : "the thread that carries on"} which way to go, or propose a change (id ${a.id}).`);
      }
    }
  }

  /**
   * One check of thread `sid`'s covered patches against agreement `a`, unless the same patches were already checked (by this Friday,
   * or before a restart: the hash its last break or keep was written with). Null when skipped or no verdict came.
   */
  private async checkOnce(a: Agreement, sid: string, patches: { path: string; patch: string }[], rEvents: readonly SessionEvent[]): Promise<{ v: { kept: boolean; why: string }; hash: string; file: string } | null> {
    const hash = createHash("sha1").update(JSON.stringify([...patches].sort((x, y) => x.path.localeCompare(y.path)))).digest("hex").slice(0, 16);
    const pair = `${a.id}|${sid}`;
    const last = rEvents.findLast((e) => (e.body.type === "agreement.broken" || e.body.type === "agreement.kept") && e.body.id === a.id && e.body.sid === sid)?.body;
    const was = this.checkedPatches.get(pair) ?? (last?.type === "agreement.broken" || last?.type === "agreement.kept" ? last.patches : undefined);
    if (was === hash) return null;
    this.checkedPatches.set(pair, hash);
    // Too much of the covered change cut from the prompt: no check (no verdict), rather than a guess from a part of it.
    const request = checkRequest(a, patches);
    const reply = request ? await this.d.checkAgreement!(sid, request).catch(() => null) : null;
    const v = reply ? parseCheck(reply) : null;
    if (!v) {
      if (this.checkedPatches.get(pair) === hash) was === undefined ? this.checkedPatches.delete(pair) : this.checkedPatches.set(pair, was);
      return null;
    }
    return { v, hash, file: patches[0]!.path };
  }

  /** Whether thread `s` of the group rooted at `root` can be told something now: still in the group, there, and able to answer. */
  private async canHear(root: string, g: Group, s: string): Promise<boolean> {
    if (s !== root && !g.tasks.some((t) => t.sid === s)) return false;
    if (this.d.gone && (await this.d.gone(s).catch(() => false))) return false;
    const [st, ev] = await Promise.all([this.d.state(s), this.d.events(s)]);
    const f = factsOf(s, "", st, ev);
    return !cantAnswer(f.state, st.engines[f.lane]?.tool, !!st.stopped?.[f.lane]);
  }

  /**
   * Whether thread `t` can't answer proposal `a` now. Unlinked or deleted, or on Aider or Pi: never. Finished or stopped short: once
   * the turn after it was told has ended too, since a line told mid-turn starts a turn of its own when that turn ends.
   */
  private async cantAnswerNow(root: string, g: Group, t: string, a: Agreement): Promise<boolean> {
    if (t !== root && !g.tasks.some((x) => x.sid === t)) return true;
    if (this.d.gone && (await this.d.gone(t).catch(() => false))) return true;
    const [st, ev] = await Promise.all([this.d.state(t), this.d.events(t)]);
    const facts = factsOf(t, "", st, ev);
    if (!cantAnswer(facts.state, st.engines[facts.lane]?.tool, !!st.stopped?.[facts.lane])) return false;
    const on = (e: SessionEvent) => (e.lane ?? MAIN_LANE) === facts.lane;
    const ask = ev.findLast((e) => on(e) && e.body.type === "instruction" && e.body.text.includes(`answer_agreement, id ${a.id}`));
    return !ask || ev.some((e) => e.seq > ask.seq && on(e) && e.body.type === "run.started");
  }

  /** The parent of a linked thread, kept once read. */
  private async parent(sid: string): Promise<string | null> {
    if (this.parentOf.has(sid)) return this.parentOf.get(sid)!;
    const p = (await this.d.state(sid).catch(() => null))?.options.parent ?? null;
    this.parentOf.set(sid, p);
    return p;
  }

  /** A pass over this parent's group soon; passes asked for while one runs come after it, once. */
  schedule(parent: string, ms = 1200): void {
    const at = Date.now() + ms;
    if (this.soon.has(parent)) {
      if ((this.due.get(parent) ?? 0) <= at) return;
      clearTimeout(this.soon.get(parent)!);
    }
    this.due.set(parent, at);
    const t = setTimeout(() => {
      this.soon.delete(parent);
      this.due.delete(parent);
      void this.pass(parent).catch((e) => console.error("[groups]", e));
    }, ms);
    t.unref?.();
    this.soon.set(parent, t);
  }

  /**
   * A split proposed while the person is Away, in a project set to start splits on their own: started, unless its group is paused.
   * Linked threads have no budget since 504f5e8f5 (Arun, 2026-12-14), so one is no longer waited on: none ever was set, and no split
   * started while Away (e2e/local-orchestration-away.spec.ts).
   */
  private async auto(parent: string, id: string): Promise<void> {
    if (!id || !(await this.d.away()) || !(await this.d.autoOn(parent))) return;
    const events = await this.d.events(parent);
    if (groupOf(events).paused || events.some((e) => e.body.type === "split.answered" && e.body.id === id)) return;
    if ((await this.d.startSplit(parent, id)) !== false) return;
    // Refused (the hour's starts are used up): tried again while the person is Away, never left on its card without a word.
    this.in(this.d.waits?.again ?? 10 * 60_000, () => void this.auto(parent, id).catch(() => {}));
  }

  private later = new Set<NodeJS.Timeout>();
  /** `run` after `ms`, unless the watcher is stopped first. */
  private in(ms: number, run: () => void): void {
    const timer = setTimeout(() => (this.later.delete(timer), run()), ms);
    timer.unref?.();
    this.later.add(timer);
  }

  /**
   * A thread's coding tool couldn't start (app.ts openThread, in the background; `sid` "" when not even its session was made): kept in
   * the parent's log, and looked at again in a little while, when it is started again (startAgain).
   */
  async unstarted(parent: string, sid: string, title: string, why: string): Promise<void> {
    await this.d.append(parent, watchNote(sid, title, "cut", { detail: `${NOT_STARTED}${why.replace(/\.$/, "").slice(0, 160)}` }));
    this.in((this.d.waits?.start ?? START_GAP_MS) + 50, () => this.schedule(parent, 0));
  }

  /** How a group's threads stand for the queue (groups.ts startable): each one's state, the idle ones that hold no room, and where each runs. */
  private seats(g: Group, kids: ReadonlyMap<string, { facts: ReturnType<typeof factsOf>; state: SessionState }>) {
    const of = (sid: string) => kids.get(sid)?.facts;
    // Its tool never started, and nobody is starting it.
    const never = (sid: string) => !!this.d.opening && !!of(sid)?.unattached && this.d.opening(sid) !== "now";
    return {
      stateOf: (sid: string) => of(sid)?.state,
      ended: (sid: string) => of(sid)?.endSeq !== undefined || !!of(sid)?.stopped || !!of(sid)?.blank || never(sid) || g.tasks.some((t) => t.sid === sid && !!t.handed),
      where: (t: GroupTask) => {
        const k = t.sid ? kids.get(t.sid) : undefined;
        return k && !k.facts.unattached ? (k.state.engines[k.facts.lane]?.computer ?? "") : t.computer && t.computer !== "here" ? t.computer : "";
      },
      never,
    };
  }

  /** The group's view, for the strip (routes/group.ts): each task's state, budget and spend, and what waits on the person. */
  async view(sid: string): Promise<GroupView> {
    const [state, events] = await Promise.all([this.d.state(sid), this.d.events(sid)]);
    const g = await this.heal(sid, groupOf(events));
    const out: GroupView = { tasks: [], budget: g.budget, spent: 0, paused: !!g.paused, auto: await this.d.autoOn(sid).catch(() => false), ship: (await this.d.shipOn?.(sid).catch(() => false)) ?? false, open: g.open, ended: g.ended, order: [], sharing: [] };
    if (state.options.parent) {
      const [p, pEvents] = await Promise.all([this.d.state(state.options.parent).catch(() => null), this.d.events(state.options.parent).catch(() => [] as SessionEvent[])]);
      if (p) {
        out.parent = { sid: p.id, title: p.title };
        // Shared with its parent: the parent and its other shared children, each where it stands.
        const pg = groupOf(pEvents);
        out.family = { sids: pg.tasks.flatMap((t) => (t.sid && t.sid !== sid ? [t.sid] : [])), open: isGroup(pg) && (pg.tasks.some((t) => !t.sid) || !pg.ended) };
        if (pg.tasks.some((t) => t.sid === sid && t.shared)) {
          out.sharing.push({ sid: p.id, title: p.title, state: taskState(p, pEvents, driverLane(p)).state, ...(Object.keys(p.groupAsks ?? {}).length ? { needs: true } : {}) });
          for (const t of pg.tasks) {
            if (!t.shared || !t.sid || t.sid === sid) continue;
            const [ts, te] = await Promise.all([this.d.state(t.sid).catch(() => null), this.d.events(t.sid).catch(() => [] as SessionEvent[])]);
            if (ts) out.sharing.push({ sid: t.sid, title: t.title, ...(t.invite ? { invite: t.invite } : {}), state: taskState(ts, te, driverLane(ts)).state });
          }
        }
      }
    }
    // Between agents, in every thread of a group: read from its root's log and each member's own.
    const root = await this.rootOf(sid).catch(() => null);
    const between = root ? await this.betweenFor(root).catch(() => null) : null;
    if (between) out.between = between;
    if (!isGroup(g)) return out;
    this.track(sid);
    const kids = await this.children(g);
    const { stateOf, ended, where, never } = this.seats(g, kids);
    const busy = this.d.busy?.() === true;
    for (const t of g.tasks) {
      const k = t.sid ? kids.get(t.sid) : undefined;
      // Not at work: not opened yet, or opened with a coding tool that didn't start, which read "Working". Its row says why.
      const waits = !k || never(t.sid!);
      // What the record says, with Friday's own check of its last end over a "done" with nothing behind it (group.checked): one state
      // for the strip and for Details' Workspace, which read "Done" beside the strip's "Checks failed".
      const st: StripTask["state"] = k ? (k.facts.state === "done-unchecked" && g.checked.findLast((c) => c.sid === t.sid && c.endSeq === k.facts.endSeq)?.ok === false ? "failed-check" : k.facts.state) : "waiting";
      out.tasks.push({
        title: t.title,
        does: t.does,
        after: t.after,
        owns: t.owns,
        ...(t.sid ? { sid: t.sid } : {}),
        ...(t.invite ? { invite: t.invite } : {}),
        // Not started yet: the tool it will start on (what it asked for, else this thread's own), so a queued row shows its tool's mark.
        ...((x) => (x ? { tool: x } : {}))(t.tool || toolNamed(t.ask?.tool) || toolOfModel(t.ask?.model) || toolNamed(t.asked?.tool) || state.engines[driverLane(state)]?.tool),
        state: waits ? "waiting" : st,
        ...(waits ? { waits: ((w) => (busy && !where(t) && w.startsWith("Queued") ? "Queued · this computer is busy" : w))(waitingWord(g, t, stateOf, ROOM, ended, where)) } : {}),
        // It has ended a turn: "Idle", never "Starting", when it went quiet without saying it was done.
        ...(k?.facts.endSeq ? { ended: true } : {}),
        ...((c) => (c ? { checking: c } : {}))(k ? checkingNow(k.events, k.facts.lane) : null),
        ...(k?.facts.runAt ? { since: k.facts.runAt } : {}),
        spent: k?.spent ?? 0,
        files: k?.facts.changed.length ?? 0,
        ...(k?.state.engines[k.facts.lane]?.branch ? { branch: k.state.engines[k.facts.lane]!.branch! } : {}),
        ...(k ? lines(k.state.diffs[k.facts.lane]?.files) : {}),
        ...(t.shared ? { shared: true } : {}),
      });
      if (t.shared && t.sid) out.sharing.push({ sid: t.sid, title: t.title, ...(t.invite ? { invite: t.invite } : {}), state: st });
    }
    out.spent = [...kids.values()].reduce((n, k) => n + k.spent, 0);
    out.order = mergeOrder(g.tasks.flatMap((t) => (t.sid && kids.get(t.sid) ? [{ sid: t.sid, title: t.title, after: t.after, size: kids.get(t.sid)!.facts.size }] : [])));
    return out;
  }

  /** Between agents for the group rooted at `root` (betweenOf): every member's log, its driver's hold, its unfinished task's files. */
  private async betweenFor(root: string): Promise<BetweenView | null> {
    const [rState, rEvents] = await Promise.all([this.d.state(root), this.d.events(root)]);
    const g = groupOf(rEvents);
    if (!g.tasks.some((t) => t.sid)) return null;
    // Where each one's coding tool runs (its driver lane's engine): the card's computer beside each thread.
    const whereOf = (st: { engines?: Record<string, { machine?: string; computer?: string } | undefined> }, lane: string) => ((e) => (e ? { ...(e.machine ? { machine: e.machine } : {}), ...(e.computer ? { computer: e.computer } : {}) } : undefined))(st.engines?.[lane]);
    const rWhere = whereOf(rState, driverLane(rState));
    const members: Parameters<typeof betweenOf>[1][number][] = [{ sid: root, title: rState.title, events: rEvents, ...(rWhere ? { where: rWhere } : {}), ...((h) => (h && !letGo(rState, factsOf(root, rState.title, rState, rEvents)) ? { held: h } : {}))(rState.holds?.[driverLane(rState)]) }];
    const kids = await Promise.all(
      g.tasks.map(async (t) => {
        if (!t.sid) return null;
        const [st, ev] = await Promise.all([this.d.state(t.sid).catch(() => null), this.d.events(t.sid).catch(() => [] as SessionEvent[])]);
        if (!st) return null;
        const lane = driverLane(st);
        const h = st.holds?.[lane];
        const where = whereOf(st, lane);
        const at = where ? { where } : {};
        // Finished, cut short or stopped: nothing held or owned any more (keepers reads it the same way).
        if (letGo(st, factsOf(t.sid, t.title, st, ev))) return { sid: t.sid, title: t.title, events: ev, owns: [], ...at };
        return { sid: t.sid, title: t.title, events: ev, ...(h ? { held: h } : {}), owns: t.owns, ...at };
      }),
    );
    for (const k of kids) if (k) members.push(k);
    return betweenOf(root, members);
  }

  /**
   * A linked thread whose session is gone leaves the group, as a close unlinks it: thread.unlinked kept in the parent once, so the
   * group, the panel, the ownership notes and Bring together all stop counting it. Returns the group without it.
   */
  private async heal(parent: string, g: Group): Promise<Group> {
    if (!this.d.gone) return g;
    const gone = (await Promise.all(g.tasks.map(async (t) => (t.sid && (await this.d.gone!(t.sid).catch(() => false)) ? t : null)))).filter((t): t is GroupTask => !!t);
    if (!gone.length) return g;
    for (const t of gone) await this.d.append(parent, { type: "thread.unlinked", sid: t.sid!, title: t.title });
    return { ...g, tasks: g.tasks.filter((t) => !gone.includes(t)) };
  }

  /** Each started child's facts, events and spend. */
  private async children(g: Group): Promise<Map<string, { facts: ReturnType<typeof factsOf>; events: SessionEvent[]; state: SessionState; spent: number }>> {
    const out = new Map<string, { facts: ReturnType<typeof factsOf>; events: SessionEvent[]; state: SessionState; spent: number }>();
    await Promise.all(
      g.tasks.map(async (t) => {
        if (!t.sid) return;
        const [state, events] = await Promise.all([this.d.state(t.sid).catch(() => null), this.d.events(t.sid).catch(() => [] as SessionEvent[])]);
        if (!state) return;
        const lanes = [MAIN_LANE, ...state.lanes.map((l) => l.id)];
        const spent = spendOf([{ sid: t.sid, lanes, events, engines: state.engines }], 0).usd;
        out.set(t.sid, { facts: factsOf(t.sid, t.title, state, events), events, state, spent });
      }),
    );
    return out;
  }

  /** One look at a parent's group: everything the watcher does, in order. */
  async pass(parent: string): Promise<void> {
    if (this.busy.has(parent)) return void this.again.add(parent);
    this.busy.add(parent);
    try {
      await this.look(parent);
    } finally {
      this.busy.delete(parent);
      if (this.again.delete(parent)) this.schedule(parent, 500);
    }
  }

  /** Each parent's drafted-agreement writes, one at a time: a split's threads start side by side and each start looks. */
  private drafting = new Map<string, Promise<void>>();

  /**
   * A started split's drafted agreements made agreed (agreement.made in the parent's log) as their threads start (thread-split.ts
   * draftedMade): called after each start, and on every pass, so a write that failed is made on a later one.
   */
  makeDrafted(parent: string): Promise<void> {
    const next = (this.drafting.get(parent) ?? Promise.resolve()).then(async () => {
      try {
        for (const made of draftedMade(await this.d.events(parent))) {
          const r = await this.d.append(parent, made).catch((e: unknown) => ({ ok: false, error: e }));
          if (!r.ok) console.error(`[groups] drafted agreement "${made.title}" (${made.id}) in ${parent} wasn't written:`, (r as { error?: unknown }).error ?? r);
        }
      } catch (e) {
        console.error(`[groups] drafted agreements in ${parent}:`, e);
      }
    });
    this.drafting.set(parent, next);
    void next.then(() => this.drafting.get(parent) === next && this.drafting.delete(parent));
    return next;
  }

  private async look(parent: string): Promise<void> {
    const [pState, pEvents] = await Promise.all([this.d.state(parent), this.d.events(parent)]);
    if (!codeThread(pState)) return;
    let g = groupOf(pEvents);
    if (!isGroup(g)) return;
    g = await this.heal(parent, g);
    // Long finished (its end check kept, nothing asked, nothing new for a week): off the tick and the kept list.
    if (g.ended && !g.open.length && Date.now() - (pEvents.at(-1)?.ts ?? 0) > 7 * 86_400_000) {
      this.known.delete(parent);
      return void this.d.keep?.drop(parent).catch(() => {});
    }
    this.track(parent);
    // Drafted agreements a failed write left unmade, caught up here.
    await this.makeDrafted(parent);
    const kids = await this.children(g);
    const now = Date.now();
    const note = (sid: string, title: string, kind: Parameters<typeof watchNote>[2], extra: { detail?: string; endSeq?: number } = {}) => this.d.append(parent, watchNote(sid, title, kind, extra));

    // The budget: new starts pause at 80% of it, and the person is asked once.
    const spent = [...kids.values()].reduce((n, k) => n + k.spent, 0);
    if (g.budget && !g.paused && budgetState(spent, g.budget).pause) {
      await this.d.append(parent, { type: "group.paused", spent, budget: g.budget });
      await this.d.append(parent, { type: "group.escalated", id: randomBytes(4).toString("hex"), kind: "budget", title: pState.title, what: `${Math.round((spent / g.budget) * 100)}% of the ${usd(g.budget)} budget is spent, so no new linked thread starts. The ones running finish their turn.` });
      g = groupOf(await this.d.events(parent));
    }

    const pLane = driverLane(pState);

    // Waiting tasks whose threads they wait on are done: started, as many at once as this computer has room for (runningRoom).
    // A wait counts done-unchecked as finished, so nothing here needs a check's verdict.
    // How each start stands is read before the log is: one that failed in between had its failure counted already, and read the other way
    // round it was tried once more than it should be, at once (startAgain).
    const starts = new Map(g.tasks.flatMap((t) => (t.sid ? [[t.sid, this.d.opening?.(t.sid)] as const] : [])));
    g = groupOf(await this.d.events(parent));
    const fresh = await this.children(g);
    const { stateOf, ended, where, never } = this.seats(g, fresh);
    const tasksOfSplit = (split: string) => g.tasks.filter((x) => x.split === split);
    // Each one's copy is made while the others' are (git's own adds stay in their per-repository line, and a port block is reserved at
    // once in stack.ts), so a split's threads all run within about a second of Start. Each brief names the project's own check commands
    // (checks-v2: threads prove their own work).
    const commands = (await this.d.checkCommands?.(parent).catch(() => [])) ?? [];
    // An overloaded computer starts no more while one of the group's threads runs on it (Arun, 2026-12-15: "Hold off heavy work when the
    // machine is overloaded"; the load reached 116 on 2026-12-14): the tick looks again each minute. With none running, one starts anyway,
    // not a roomful at once. Threads on other computers take none of this one's room.
    // The computer's room is shared by every group on it: two groups of 32 ran 18 at once where it has room for 9 (2026-12-22). What
    // the others run here is taken off; a group with none running here may always start one, so none starves.
    const others = [...this.runningHere].reduce((n, [p, k]) => (p === parent ? n : n + k), 0);
    const mine = runningCount(g, stateOf, ended, where);
    const shared = Math.max(ROOM - others, mine ? 0 : 1);
    const max = this.d.busy?.() === true ? 1 : shared;
    // First the ones that have a session and no coding tool.
    const again = await this.startAgain(parent, pLane, g, fresh, max, starts);
    if (again.handed) g = groupOf(await this.d.events(parent));
    const gap = this.d.waits?.start ?? START_GAP_MS;
    const starting = startable(g, stateOf, max - again.here, ended, { where, far: ROOM, not: (t) => !!t.unstarted && now - t.unstarted.at < gap });
    this.runningHere.set(parent, mine + again.here + starting.filter((t) => !where(t)).length);
    if (g.tasks.some((t) => !t.sid && !t.handed)) this.waitingGroups.add(parent);
    else this.waitingGroups.delete(parent);
    // The group's agreements so far, so a thread started after one was made keeps to it from its first turn.
    const agreed = starting.length ? groupAgreements(parent, pState.title, g, await this.d.events(parent)) : "";
    await Promise.all(
      starting.map((t) => {
        const brief = childBrief(t, tasksOfSplit(t.split), { title: pState.title, asker: laneName(pState, pLane), sid: parent }, commands, agreed);
        return this.d.open(parent, t, { brief }).catch((e: Error) => this.unstarted(parent, "", t.title, e.message));
      }),
    );

    const waits = { ...(this.d.waits?.quiet ? { quiet: this.d.waits.quiet } : {}), ...(this.d.waits?.noChange ? { noChange: this.d.waits.noChange } : {}) };
    /** A thread finished this pass: the finished ones are merged together in the background (roll). */
    let rolled = false;

    for (const t of g.tasks) {
      const k = t.sid ? kids.get(t.sid) : undefined;
      if (!k) continue;
      for (const act of watchChild(k.facts, g, now, waits)) {
        // Given to the parent's agent already: never sent on again here.
        if (t.handed && (act.kind === "quiet" || act.kind === "stuck")) continue;
        if (act.kind === "finished") {
          // No check per thread (Arun, 2026-12-15: "get rid of the checks we have in general after each turn and only do one big check
          // when we are bringing everything in"): the whole suite runs once, on the merged work, at Bring together. So one thread's
          // check no longer holds the group's other work (starts, stalls) for as long as the suite takes.
          await note(k.facts.sid, t.title, "finished", { endSeq: act.endSeq });
          await this.d.append(parent, { type: "group.update", sid: k.facts.sid, title: t.title, state: k.facts.state, text: capBack(lastSaid(k.events), 600, "in the thread"), files: k.facts.changed.length, ...(t.tool ? { tool: t.tool } : {}), ...(t.invite ? { invite: t.invite } : {}), ...(t.shared ? { shared: true as const } : {}) });
          this.ended(parent, pLane, { sid: k.facts.sid, endSeq: act.endSeq, title: t.title, state: k.facts.state, files: k.facts.changed.length, said: lastSaid(k.events), check: endCheckOf(k.events, act.endSeq).note.replace(/^Checked when brought together$/, "") });
          rolled = true;
        } else if (act.kind === "failed") {
          const v = k.events.findLast((e) => e.body.type === "proof.verdict" && e.body.run === act.endSeq);
          // Friday's own check already sent it back to the same agent: that is its retry (step 1). One loop: for a split's thread Friday
          // sends back only that once (verdict.ts decide `group`), and the parent's hint and the person come from here.
          const sent = v?.body.type === "proof.verdict" && !!v.body.sent;
          await this.failed(parent, pLane, g, t, k, act.endSeq, failureOf(k.events, act.endSeq), sent);
        } else if (act.kind === "blocked" || act.kind === "cut") {
          await note(k.facts.sid, t.title, act.kind, { endSeq: act.endSeq });
          await this.d.append(parent, { type: "group.update", sid: k.facts.sid, title: t.title, state: k.facts.state, text: capBack(lastSaid(k.events) || (act.kind === "cut" ? "It stopped short." : "It's waiting on you."), 600, "in the thread"), files: k.facts.changed.length, ...(t.tool ? { tool: t.tool } : {}), ...(t.invite ? { invite: t.invite } : {}), ...(t.shared ? { shared: true as const } : {}) });
          // One cut short by an error is sent on by Friday itself in a minute (below): nothing for the parent's agent to do. One the
          // person stopped, or out of usage, it hears of, and that it is left as it is.
          const own = act.kind === "cut" && !k.facts.stopped && !k.facts.limited && now - k.facts.lastAt < STALE_MS;
          if (!own) this.ended(parent, pLane, { sid: k.facts.sid, endSeq: act.endSeq, title: t.title, state: k.facts.state, files: k.facts.changed.length, said: lastSaid(k.events), check: "", ...(k.facts.stopped ? { why: "stopped" as const } : k.facts.limited ? { why: "limit" as const } : {}) });
        } else if (act.kind === "quiet" || act.kind === "stuck") {
          const mins = Math.max(1, Math.round((now - act.since) / 60_000));
          const said = lastSaid(k.events);
          const cut = k.facts.state === "cut" ? k.events.find((e) => e.seq === k.facts.endSeq) : undefined;
          const why: StallWhy | "failed" = act.kind === "stuck" ? "slow" : k.facts.state === "failed-check" ? "failed" : k.facts.endSeq === undefined ? "silent" : !cut && /\?\s*$/.test(lastLine(said)) ? "asked" : "stopped";
          const what = cut ? `"${t.title}" stopped on an error${cut.body.type === "run.ended" && cut.body.error ? `: ${cut.body.error.split("\n")[0]!.slice(0, 160)}` : ""}` : why === "failed" ? `"${t.title}" failed its checks and didn't go on` : stallWords(why, t.title, mins, said);
          await note(k.facts.sid, t.title, act.kind, { detail: what });
          // Handled by Friday, never put to the person (Arun, 2026-12-14: "we shouldnt even get these messages everything needs to be
          // fully autonomous and the task fully completed").
          await this.carryOn(parent, pLane, g, t, k, why, what);
        } else if (act.kind === "crossover") {
          // Said as a quiet line in the parent's chat (group.watch), never a wake: the parent's agent is woken only when it must act.
          // Not when the edit step's claim line already said it: one line per file.
          const f = normPath(act.file);
          if (g.watched.some((w) => w.sid === k.facts.sid && w.kind === "claim" && !!w.detail && w.detail.startsWith(`${f} · `))) continue;
          await note(k.facts.sid, t.title, "crossover", { detail: act.file });
        }
      }
    }

    // A thread the person stopped that another waits on: left as they left it, never sent on by Friday, but said once in Needs you, so
    // the group never stands still without a word (Arun, 2026-12-22: "nothing is ever stuck silently").
    {
      const after = Math.min(this.d.waits?.quiet ?? QUIET_MS, 60_000);
      const evs = await this.d.events(parent);
      for (const t of g.tasks) {
        const k = t.sid ? fresh.get(t.sid) : undefined;
        if (!k?.facts.stopped || t.handed || finishedState(k.facts.state) || k.facts.state === "running" || now - k.facts.lastAt < after) continue;
        const held = g.tasks.filter((x) => !x.sid && waitsStill(g, x, stateOf).includes(t));
        if (!held.length || evs.some((e) => e.body.type === "group.escalated" && e.body.sid === t.sid && e.ts >= k.facts.lastAt)) continue;
        const names = held.map((x) => `"${x.title}"`).join(", ");
        await this.d.append(parent, { type: "group.escalated", id: randomBytes(4).toString("hex"), kind: "stuck", why: "stopped", sid: t.sid!, title: t.title, what: `"${t.title}" was stopped, and ${names} ${held.length === 1 ? "waits" : "wait"} on it. Keep it going, or open it.` });
      }
    }

    // A crossed file the owner changed too, while one of them still works: the parent's agent settles how they fit, batched.
    for (const c of clashes(groupOf(await this.d.events(parent)), (s) => kids.get(s)?.facts)) {
      await note(c.by.sid, c.by.title, "settle", { detail: c.file });
      this.toSettle(parent, pLane, c);
    }
    // Two threads that changed the same file, owned by neither: a quiet line always, and the parent's agent woken while one still works.
    const rel = (k: { state: SessionState; facts: ReturnType<typeof factsOf> }) => {
      const e = k.state.engines[k.facts.lane];
      return { state: k.facts.state, changed: k.facts.changed.map((p) => relTo([e?.cwd ?? "", ...(e?.root && e.root !== e.cwd ? [e.root] : [])], p)) };
    };
    for (const c of overlaps(groupOf(await this.d.events(parent)), (s) => ((k) => (k ? rel(k) : undefined))(kids.get(s)))) {
      await note(c.by.sid, c.by.title, "settle", { detail: c.file });
      if (c.working.length) this.toSettle(parent, pLane, c);
    }

    // An ask about a quiet or stuck thread is moot once the thread goes on by itself (it said something, changed a file or ended
    // after the ask): it leaves Needs you, quietly, so the person never answers a question that has gone away.
    {
      const g2 = groupOf(await this.d.events(parent));
      const now2 = await this.children(g2);
      // (Quiet asks are kept as "stuck" too.) Also any whose thread now stands finished or at work: "quiet without finishing" stayed up beside a thread the
      // sidebar ticked done (Arun, 2026-12-14).
      for (const o of g2.open.filter((x) => x.kind === "stuck" && x.sid)) {
        const k = now2.get(o.sid!);
        if (k && (finishedState(k.facts.state) || k.facts.state === "running" || k.events.some((e) => e.ts > o.ts && (e.body.type === "agent.message" || e.body.type === "agent.diff" || e.body.type === "run.ended"))))
          await this.d.append(parent, { type: "group.answered", id: o.id, choice: "moved" });
      }
    }

    // Read again for the end check: the checks above may have kept their verdicts (group.checked) since.
    g = groupOf(await this.d.events(parent));

    // Bring together under way or lost: a clash let go by is asked again, then put to the person once; one a restart lost starts again.
    await this.bringing(parent, pLane, g);

    // Every task done: the end check, from the checks that actually ran, and the merge order. Kept again only after a newer end.
    // One given to this thread's agent is over once that agent has done it. A thread opened on its own that never got a tool, or was never
    // asked anything, has no end to wait for: either kept the group from ending, and its finished threads from coming together, for good.
    const none = (t: GroupTask) => !!t.sid && (!!fresh.get(t.sid)?.facts.blank || (!t.split && never(t.sid)));
    const all = g.tasks.some((t) => settled(t, stateOf)) && g.tasks.every((t) => settled(t, stateOf) || none(t));
    // Not in a pass where every task is done: Bring together merges them now, and a rehearsal beside it in the same copies made it fail
    // on index.lock (both groups of 32, 2026-12-22).
    if (rolled && !all) this.rollSoon(parent);
    const lastEnd = Math.max(0, ...g.watched.filter((w) => w.kind === "finished" || (w.kind === "woke" && w.detail?.startsWith("finish: "))).map((w) => w.seq));
    if (all && (!g.ended || g.ended.seq < lastEnd)) {
      const over = g.tasks.flatMap((t) => ((k) => (k && !none(t) ? [{ t, k }] : []))(t.sid ? fresh.get(t.sid) : undefined));
      const rows: EndRow[] = over.map(({ t, k }) => {
        const own = g.checked.findLast((c) => c.sid === t.sid && c.endSeq === k.facts.endSeq);
        return { sid: t.sid!, title: t.title, state: k.facts.state, check: t.handed ? { by: "none", ok: null, note: "Finished in this thread instead" } : endCheckOf(k.events, k.facts.endSeq, own), files: k.facts.changed.length };
      });
      const order = mergeOrder(over.map(({ t, k }) => ({ sid: t.sid!, title: t.title, after: t.after, size: k.facts.size })));
      const splits = [...new Set(g.tasks.map((t) => t.split).filter(Boolean))];
      // Then brought together by Friday, not waiting on the person (Arun, 2026-12-15: "you will handle bringing them automatically no
      // longer waiting on user"): every thread with work of its own, in merge order.
      const sids = toBring(g.tasks.filter((t) => !t.handed), rows, order);
      // The same end check again, with nothing to bring in, is not kept again: a monitor thread that ends a turn every few minutes
      // re-posted the same End check card each time, nine times in one evening (2026-12-16, "Pi monitor" and "Pentest box").
      if (g.ended && !sids.length && sameEnd(g.ended, rows, order)) return void (await this.offTick(parent, g, mine));
      await this.d.append(parent, { type: "group.ended", rows, order, ...(splits.length === 1 ? { split: splits[0]! } : {}) });
      if (sids.length && this.d.bring) {
        // It merges them itself.
        clearTimeout(this.rolling.get(parent));
        this.rolling.delete(parent);
        void this.d.bring(parent, sids, splits.length === 1 ? splits[0] : undefined).catch((e: Error) => console.warn("[group] bring together:", e.message));
      }
    }
    await this.offTick(parent, g, mine);
  }

  /**
   * A finished group with nothing open, nothing running or waiting and its Bring together over: off the minute's tick. Eight finished
   * groups of 45 reread every minute held 558 MB more and stopped the server about 250 ms a minute, for a week (2026-12-22). It stays
   * on the kept list, so a restart looks once, and any event of its threads (hear) puts it back on the tick.
   */
  private async offTick(parent: string, g: Group, running: number): Promise<void> {
    if (!g.ended || g.open.length || running || g.tasks.some((t) => !t.sid && !t.handed)) return;
    const events = await this.d.events(parent);
    const last = events.findLast((e) => e.body.type === "split.combine");
    const after = last && last.seq > g.ended.seq && last.body.type === "split.combine" ? last.body.view.state : null;
    // Brought together and over, or nothing of its own to bring in: a Bring together going, lost or failed belongs on the tick.
    if (after ? !["done", "empty", "stopped", "undone"].includes(after) : toBring(g.tasks.filter((t) => !t.handed), g.ended.rows, g.ended.order).length > 0) return;
    this.known.delete(parent);
    this.runningHere.delete(parent);
    this.waitingGroups.delete(parent);
  }

  private rolling = new Map<string, NodeJS.Timeout>();
  /**
   * `roll`, once no more have finished for a while: every finish merges all the finished ones afresh, so forty finishing one by one were
   * 820 merges (Arun, 2026-12-22).
   */
  private rollSoon(parent: string): void {
    clearTimeout(this.rolling.get(parent));
    const timer = setTimeout(() => (this.rolling.delete(parent), void this.roll(parent).catch((e: Error) => console.warn("[group] rehearse:", e.message))), this.d.waits?.roll ?? 60_000);
    timer.unref?.();
    this.rolling.set(parent, timer);
  }

  /**
   * The running merged branch (Arun, 2026-12-15: "Keep a running merged branch of finished threads, so Bring together becomes one
   * step"): the finished threads, in merge order, merged off the parent's own HEAD in a hidden copy as they finish, and kept on
   * friday/<its branch>-together (thread-combine.ts togetherBranch). Nothing is checked here: the parent's agent checks what Bring together lands.
   * A conflict is Bring together's to settle, with both sides' intent.
   */
  private async roll(parent: string): Promise<void> {
    if (!this.d.rehearse) return;
    const pEvents = await this.d.events(parent);
    const g = groupOf(pEvents);
    const kids = await this.children(g);
    const done = g.tasks.flatMap((t) => {
      const k = t.sid ? kids.get(t.sid) : undefined;
      const cwd = k?.state.engines[k.facts.lane]?.cwd;
      return k && cwd && finishedState(k.facts.state) && !t.shared ? [{ sid: t.sid!, title: t.title, cwd, after: t.after, size: k.facts.size }] : [];
    });
    if (!done.length) return;
    // Everything finished by now: Bring together's, not a rehearsal's.
    if (g.tasks.every((t) => !t.sid || done.some((x) => x.sid === t.sid) || t.shared)) return;
    const order = mergeOrder(done.map((x) => ({ sid: x.sid, title: x.title, after: x.after, size: x.size })));
    const threads = order.map((sid) => done.find((x) => x.sid === sid)!).filter(Boolean);
    // The group's agreements: one still broken is a line in the rehearsal's note, never a stop.
    await this.d.rehearse(parent, threads.map((x) => ({ title: x.title, cwd: x.cwd })), agreementsOf(pEvents));
  }

  /**
   * After the group ended, while its threads are brought together (Arun, 2026-12-22: nothing is ever stuck silently):
   * - a clash the parent's agent was asked to settle and whose turn ended without settling it (or that waited longer than a quiet
   *   thread may) is asked once more; the same again, it goes to the person as one item, the sides to keep as its answers, gone
   *   again as soon as it is settled either way;
   * - a Bring together Friday started itself that a restart lost (it lived only in that run) or that stopped on an error is started
   *   again, twice at most for one end. Threads already in are left out by Bring together itself.
   */
  private async bringing(parent: string, pLane: string, g: Group): Promise<void> {
    if (!g.ended || !this.d.combining) return;
    const events = await this.d.events(parent);
    const at = events.findLastIndex((e) => e.body.type === "split.combine");
    const last = events[at];
    const view = last?.body.type === "split.combine" ? last.body.view : undefined;
    const clashOpen = g.open.filter((o) => o.kind === "clash");
    const live = view ? await this.d.combining(parent).catch(() => null) : null;
    const settling = live?.state === "settling" && !!view && view.state === "settling";
    // Moot asks: the clash they were about is settled, or nothing waits on one now.
    const idx = view ? view.conflicts.length - 1 : -1;
    const clashId = view ? `clash-${view.id}-${idx}` : "";
    for (const o of clashOpen) if (!settling || o.id !== clashId) await this.d.append(parent, { type: "group.answered", id: o.id, choice: "moved" });
    if (!view || last!.seq < g.ended.seq) return;
    const auto = !view.steps.some((s) => s.kind === "checks");
    if (settling) {
      const c = view.conflicts[idx];
      if (!c || c.settled) return;
      // When it was first asked: the first card of this combine showing this clash.
      const asked = events.find((e) => e.body.type === "split.combine" && e.body.view.id === view.id && e.body.view.state === "settling" && e.body.view.conflicts.length === idx + 1) ?? last!;
      const pState = await this.d.state(parent);
      const lane = leadOf(pState, pLane);
      const running = runOf(pState, lane).status === "running";
      const quiet = this.d.waits?.quiet ?? QUIET_MS;
      const now = Date.now();
      const endedSince = (seq: number) => !running && events.some((e) => e.seq > seq && (e.lane ?? MAIN_LANE) === lane && e.body.type === "run.ended");
      const again = g.watched.find((w) => w.sid === parent && w.kind === "retried" && w.seq > asked.seq && w.detail === `settle again: ${c.file}`);
      const ours = c.ours ?? "what was already in";
      const theirs = c.theirs ?? "the incoming thread";
      if (!again) {
        if (!endedSince(asked.seq) && now - asked.ts < quiet) return;
        await this.d.append(parent, watchNote(parent, "Bring together", "retried", { detail: `settle again: ${c.file}` }));
        // The first ask again in full (its excerpt of both sides), under one line saying it still waits.
        const first = events.findLast((e) => e.seq > asked.seq && e.body.type === "instruction" && e.body.text.startsWith("[Friday] Bringing the threads together") && e.body.text.includes(c.file));
        const head = `[Friday] Still waiting on you: nothing lands until ${c.file} is settled.`;
        await this.d.instruct(parent, lane, first?.body.type === "instruction" ? `${head}\n\n${first.body.text}` : `${head} "${ours}" and "${theirs}" changed the same lines. Settle it now with manage_threads action "settle" (file "${c.file}", and keep "ours", "theirs" or "both", or the whole settled file as content, with why), so both threads' intent is kept.`);
        return;
      }
      if (clashOpen.some((o) => o.id === clashId) || events.some((e) => e.body.type === "group.escalated" && e.body.id === clashId)) return;
      if (!endedSince(again.seq) && now - again.ts < quiet) return;
      await this.d.append(parent, {
        type: "group.escalated",
        id: clashId,
        kind: "clash",
        title: pState.title,
        what: `Bringing the threads together waits on a clash in ${c.file}: "${ours}" and "${theirs}" changed the same lines, and the agent was asked twice to settle it. Pick what to keep.`,
      });
      return;
    }
    if (!auto || !this.d.bring) return;
    // Lost to a restart (asking just marked its card ended) or stopped on an error: started again, twice at most for this end.
    const lost = !live && !["done", "stopped", "undone", "empty"].includes(view.state) && (view.state !== "error" || !!view.error);
    if (!lost) return;
    const tries = g.watched.filter((w) => w.sid === parent && w.kind === "retried" && w.seq > g.ended!.seq && w.detail?.startsWith("bring again")).length;
    if (tries >= 2) return;
    const sids = toBring(g.tasks.filter((t) => !t.handed), g.ended.rows, g.ended.order);
    if (!sids.length) return;
    await this.d.append(parent, watchNote(parent, "Bring together", "retried", { detail: `bring again: ${view.state === "error" ? (view.error ?? "it stopped") : "Friday was restarted while it ran"}` }));
    void this.d.bring(parent, sids, g.ended.split).catch((e: Error) => console.warn("[group] bring together again:", e.message));
  }

  /** Threads found never started that this Friday wasn't starting: counted as one try each, once. */
  private cutOff = new Set<string>();

  /**
   * The group's threads with a session and no coding tool: its start failed, or Friday was closed in the middle of it. Neither a restart
   * nor a message brings such a one back, and it held its place in the queue for good (Arun, 2026-12-22). Started again on the same
   * session, twice at most and a little apart, as room allows; then its task is the parent's agent's. How many take this computer's room.
   */
  private async startAgain(parent: string, pLane: string, g: Group, kids: Awaited<ReturnType<GroupWatch["children"]>>, max: number, starts: ReadonlyMap<string, "now" | "done" | "failed" | undefined>): Promise<{ here: number; handed: boolean }> {
    const out = { here: 0, handed: false };
    if (g.paused) return out;
    const { stateOf, ended, where } = this.seats(g, kids);
    const room = max - runningCount(g, stateOf, ended, where);
    const now = Date.now();
    for (const t of g.tasks) {
      if (t.handed) continue;
      const k = t.sid ? kids.get(t.sid) : undefined;
      let { n, at, why } = t.unstarted ?? { n: 0, at: 0, why: "" };
      if (t.sid) {
        if (!k?.facts.unattached || k.facts.stopped || k.facts.blank || !this.d.opening || !this.d.reopen) continue;
        // One made since the look began is starting.
        const how = starts.has(t.sid) ? starts.get(t.sid) : "now";
        // One left like this a week ago is left, as the group itself is. One the person opened on its own told them it couldn't start.
        if (how === "now" || now - k.facts.lastAt > 7 * 86_400_000 || (how === "failed" && !t.split)) continue;
        if (how === "done" && now - k.facts.lastAt < QUIET_MS) continue;
        if (how !== "failed" && !this.cutOff.has(t.sid)) {
          this.cutOff.add(t.sid);
          why = how ? "its coding tool never came up" : "Friday was closed while it was starting";
          n++;
          await this.d.append(parent, watchNote(t.sid, t.title, "cut", { detail: `${NOT_STARTED}${why}` }));
        } else if (now - at < (this.d.waits?.start ?? START_GAP_MS)) continue;
      }
      if (n > START_AGAIN) {
        await this.finishHere(parent, pLane, t, `"${t.title}" couldn't start, tried ${n} times: ${why}`, k);
        out.handed = true;
      } else if (t.sid) {
        const far = !!where(t);
        if (!far && out.here >= room) continue;
        if (!far) out.here++;
        this.d.reopen!(parent, t.sid, t);
      }
    }
    return out;
  }

  /** A failed check, up the ladder: the child once, then the parent's driver, then the person. */
  private async failed(parent: string, pLane: string, g: Group, t: GroupTask, k: { facts: ReturnType<typeof factsOf>; events: SessionEvent[]; state: SessionState }, endSeq: number, f: { command: string; tail: string }, sentBack = false): Promise<void> {
    const failures = g.watched.filter((w) => w.sid === k.facts.sid && w.kind === "failed").length + 1;
    await this.d.append(parent, watchNote(k.facts.sid, t.title, "failed", { endSeq, detail: f.command }));
    const step = ladder(failures);
    if (step === "retry") {
      if (!sentBack) {
        await this.d.instruct(k.facts.sid, k.facts.lane, retryText(f.command, f.tail));
        await this.d.append(parent, watchNote(k.facts.sid, t.title, "retried", { endSeq }));
      }
      return;
    }
    if (step === "parent") return void (await this.d.instruct(parent, pLane, parentAskText("failed", { title: t.title, sid: k.facts.sid, detail: `\`${f.command}\`\n${f.tail.split("\n").slice(-12).join("\n")}` })));
    // Past its own retry and the parent's hint: another tool, then the parent's agent finishes it. Never the person.
    await this.carryOn(parent, pLane, g, t, k, "failed", `"${t.title}" failed its checks ${failures} times: ${f.command}.`);
  }

  /**
   * A linked thread that stalled or keeps failing, seen through by Friday alone, on its own tool (Arun, 2026-12-14: "everything needs to
   * be fully autonomous and the task fully completed"; "dont switch to another tool if it stalls"). What it is told fits why it stands
   * still: one that asked something decides for itself, one that stopped with work left finishes it (three times at most), one that never
   * got going is woken, one working long without a file change gets one word (a long read is no stall). Past that, or a check that
   * still fails after the parent's hint, the parent's own agent finishes the task. Each step is a line in "How they worked it out".
   */
  private async carryOn(parent: string, pLane: string, g: Group, t: GroupTask, k: { facts: ReturnType<typeof factsOf>; events: SessionEvent[]; state: SessionState }, why: StallWhy | "failed", what: string): Promise<void> {
    const sid = k.facts.sid;
    // Counted since it last finished: a thread that finishes and is woken again (a monitor, one sent more work) starts afresh. Counted
    // over its whole life, a monitor told to carry on three times in an hour, finishing between, had its parent told to finish its task
    // for it (2026-12-15 23:31, "Pi monitor").
    const since = Math.max(0, ...g.watched.filter((w) => w.sid === sid && w.kind === "finished").map((w) => w.seq));
    const tries = g.watched.filter((w) => w.sid === sid && w.seq > since && w.kind === "retried" && w.detail?.startsWith("carry on")).length;
    const most = why === "slow" ? 1 : why === "failed" ? 0 : CARRY_ON_MAX;
    if (tries < most) {
      const text =
        why === "asked" ? "Go with your best judgment on what you asked, and carry on until the task is fully done." :
        why === "slow" ? "You've worked a long while without changing a file. If you're stuck, take another approach; carry on until the task is fully done." :
        why === "silent" ? "Start on your task now and carry on until it is fully done." :
        "Carry on until the task is fully done: finish every part of it, then check your work.";
      if (await this.d.instruct(sid, k.facts.lane, text)) return void (await this.d.append(parent, watchNote(sid, t.title, "retried", { detail: `carry on: ${what}` })));
    }
    if (why === "slow") return; // Still at work: left to it.
    if (g.watched.some((w) => w.sid === sid && w.seq > since && w.kind === "woke" && w.detail?.startsWith("finish"))) return;
    await this.finishHere(parent, pLane, t, what, k);
  }

  /**
   * A task its own thread couldn't start or finish, given to the parent's agent: once that agent has ended a turn on it, it is over
   * (groups.ts settled), so what waits on it starts and the group ends. What the thread did change stays in its copy, never merged in
   * beside the parent's own work on the same task, so the parent's agent is told where it is.
   */
  private async finishHere(parent: string, pLane: string, t: GroupTask, what: string, k?: { facts: ReturnType<typeof factsOf>; state: SessionState }): Promise<void> {
    await this.d.append(parent, watchNote(t.sid ?? "", t.title, "woke", { detail: `finish: ${what}` }));
    const e = k?.state.engines[k.facts.lane];
    const at = e?.workspace?.back?.path ?? (e?.computer ? "" : e?.cwd);
    const n = t.shared ? 0 : (k?.facts.changed.length ?? 0);
    const kept = n ? `\n\nWhat it had changed (${n} file${n === 1 ? "" : "s"}) isn't brought in: it is in its copy${at ? ` at ${at}` : ", on the computer it ran on"}. Take over what is good of it.` : "";
    await this.d.instruct(parent, pLane, `${FINISH_HERE}${t.title}" couldn't finish its task (${what}). Finish it yourself here, fully, then check it${t.task ? `: ${t.task}` : "."}${kept}`);
    // Its own "Try again" goes from Needs you: the task is carried on in the parent now.
    if (t.sid && k) await this.d.append(t.sid, { type: "task.handed", lane: k.facts.lane, to: (await this.d.state(parent).catch(() => null))?.title ?? "" }).catch(() => {});
  }

  /** The parent's driver now (orchestration.ts leadOf), for a wake held a while: `was` when it can't be read. */
  private async lead(parent: string, was: string): Promise<string> {
    return this.d.state(parent).then((s) => leadOf(s, was), () => was);
  }

  /** A clash for the parent's driver to settle, put toward one wake with any others found within the batch. */
  private toSettle(parent: string, lane: string, c: Clash): void {
    const was = this.settles.get(parent);
    if (was) return void was.list.push(c);
    const timer = setTimeout(() => {
      const b = this.settles.get(parent);
      this.settles.delete(parent);
      // To whoever drives the parent when the batch goes, not when it began: the person may have switched its tool in between.
      if (b?.list.length) void this.lead(parent, lane).then((to) => this.d.instruct(parent, to, settleText(b.list))).catch((x) => console.error("[groups] settle", x));
    }, this.d.waits?.batch ?? WAKE_BATCH_MS);
    timer.unref?.();
    this.settles.set(parent, { list: [c], timer });
  }

  /** A child's end, put toward waking the parent's driver once, with any others ending within the batch. */
  private ended(parent: string, lane: string, e: Ended): void {
    const was = this.ends.get(parent);
    if (was) return void was.list.push(e);
    const timer = setTimeout(() => void this.wake(parent, lane).catch((x) => console.error("[groups] wake", x)), this.d.waits?.batch ?? WAKE_BATCH_MS);
    timer.unref?.();
    this.ends.set(parent, { list: [e], timer });
  }

  private async wake(parent: string, lane: string): Promise<void> {
    const b = this.ends.get(parent);
    this.ends.delete(parent);
    if (!b?.list.length) return;
    // An agent asleep on these threads is woken by its own wait (sleep.ts): only the ends it doesn't cover are told here.
    if (this.d.sleepers) b.list = await this.d.sleepers(parent, await this.lead(parent, lane), b.list);
    if (!b.list.length) return;
    const g = groupOf(await this.d.events(parent));
    const kids = await this.children(g);
    const { going, held } = whatIsLeft(g, (s) => kids.get(s)?.facts, new Set(b.list.map((x) => x.sid ?? "")));
    // Only with something to do (groups.ts wakeNeeded): the rest is said by each thread's Update card.
    if (!wakeNeeded(b.list, going)) return;
    const changes = g.tasks.some((t) => t.sid && !t.shared && (kids.get(t.sid)?.facts.changed.length ?? 0) > 0);
    await this.d.instruct(parent, await this.lead(parent, lane), wakeText(b.list, going, changes, held));
    await this.d.append(parent, watchNote("", "", "woke", { detail: b.list.map((x) => x.title).join(", ") }));
  }

  /**
   * The person's answer to an escalation: Try another tool (a fresh thread for the task on another tool, the old one stopped), Take it
   * over (its turn stopped; the page opens it), raise the budget, keep it paused, or put it aside.
   */
  async answer(parent: string, id: string, choice: "tool" | "takeover" | "raise" | "stop" | "dismiss" | "decide" | "go" | ClashPick, o: { usd?: number } = {}): Promise<{ ok: true; sid?: string } | { ok: false; error: string }> {
    // Claimed before anything is awaited: two quick presses both found it open, and Try another tool opened two threads.
    const claim = `${parent}:${id}`;
    if (this.answering.has(claim)) return { ok: false, error: "That was already answered." };
    this.answering.add(claim);
    try {
      return await this.answerOnce(parent, id, choice, o);
    } finally {
      this.answering.delete(claim);
    }
  }
  private answering = new Set<string>();

  private async answerOnce(parent: string, id: string, choice: "tool" | "takeover" | "raise" | "stop" | "dismiss" | "decide" | "go" | ClashPick, o: { usd?: number }): Promise<{ ok: true; sid?: string } | { ok: false; error: string }> {
    const g = groupOf(await this.d.events(parent));
    const e = g.open.find((x) => x.id === id);
    if (!e) return { ok: false, error: "That was already answered." };
    if (choice === "raise") {
      const usdNow = o.usd && o.usd > 0 ? o.usd : (g.budget ?? 0) * 2;
      if (!usdNow) return { ok: false, error: "Say the new budget." };
      await this.d.append(parent, { type: "group.budget", usd: usdNow });
      await this.d.append(parent, { type: "group.resumed" });
    }
    if (choice === "ours" || choice === "theirs" || choice === "both") {
      if (e.kind !== "clash" || !this.d.settleClash) return { ok: false, error: "Pick one of its answers." };
      const r = await this.d.settleClash(parent, choice);
      // Settled a moment before by the agent: the ask is moot, not an error.
      if (!r.ok && !/already settled|Nothing here is waiting/.test(r.error)) return r;
      await this.d.append(parent, { type: "group.answered", id, choice: r.ok ? choice : "moved" });
      this.schedule(parent, 300);
      return { ok: true };
    }
    let opened: string | undefined;
    // Let it decide (it asked) or Keep it going (it stopped short): a word to the thread, which carries on in place.
    if (choice === "decide" || choice === "go") {
      if (!e.sid) return { ok: false, error: "That thread isn't in the group any more." };
      const child = await this.d.state(e.sid);
      const sent = await this.d.instruct(e.sid, driverLane(child), choice === "decide" ? "Go with your best judgment on what you asked, and carry on until the task is done." : "Carry on until the task is done.");
      if (!sent) return { ok: false, error: "It couldn't be reached. Open it to see why." };
    }
    if (choice === "tool" || choice === "takeover") {
      const t = g.tasks.find((x) => x.sid === e.sid);
      if (!t?.sid) return { ok: false, error: "That thread isn't in the group any more." };
      await this.d.stop(t.sid);
      if (choice === "tool") {
        const tool = await this.d.otherTool(parent, t.tool as EngineTool | undefined);
        if (!tool) return { ok: false, error: "No other coding tool is set up on this computer." };
        const pState = await this.d.state(parent);
        const brief = `${childBrief(t, g.tasks.filter((x) => x.split === t.split), { title: pState.title, asker: laneName(pState, driverLane(pState)), sid: parent }, [], groupAgreements(parent, pState.title, g, await this.d.events(parent)))}\n\nAn earlier try at this, on another tool, didn't get there: ${e.what}`;
        opened = await this.d.open(parent, { ...t, tool }, { brief, tool });
        await this.d.append(parent, watchNote(t.sid, t.title, "replaced", { detail: `${t.tool ?? "its tool"} → ${tool}` }));
      } else opened = t.sid;
    }
    await this.d.append(parent, { type: "group.answered", id, choice });
    this.schedule(parent, 300);
    return { ok: true, ...(opened ? { sid: opened } : {}) };
  }

  /**
   * The person handed a linked thread to another tool from its ⋯ on the split's card (Arun, 2026-12-19: more orchestration controls):
   * stopped, and its task opened again on `tool` with its brief, as Try another tool does; the new thread's sid.
   */
  async retool(parent: string, sid: string, tool: EngineTool): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
    const g = groupOf(await this.d.events(parent));
    const t = g.tasks.find((x) => x.sid === sid);
    if (!t?.sid) return { ok: false, error: "That thread isn't in the group any more." };
    if (t.tool === tool) return { ok: false, error: "It runs on that tool already." };
    await this.d.stop(t.sid);
    const pState = await this.d.state(parent);
    const brief = `${childBrief(t, g.tasks.filter((x) => x.split === t.split), { title: pState.title, asker: laneName(pState, driverLane(pState)), sid: parent }, [], groupAgreements(parent, pState.title, g, await this.d.events(parent)))}\n\nAn earlier try at this, on another tool, was handed to you by the person: carry it on from what its copy holds.`;
    const opened = await this.d.open(parent, { ...t, tool }, { brief, tool });
    await this.d.append(parent, watchNote(t.sid, t.title, "replaced", { detail: `${t.tool ?? "its tool"} → ${tool}` }));
    this.schedule(parent, 300);
    return { ok: true, sid: opened };
  }

  /** The project's "start splits on their own while Away". */
  setAuto(parent: string, on: boolean): Promise<void> {
    return this.d.setAuto(parent, on);
  }

  /** The project's Ship when green, and turning it on or off. */
  async shipOn(parent: string): Promise<boolean> {
    return (await this.d.shipOn?.(parent).catch(() => false)) ?? false;
  }
  async setShip(parent: string, on: boolean): Promise<void> {
    if (!this.d.setShip) throw new Error("Ship when green isn't here.");
    await this.d.setShip(parent, on);
  }

  /** The person changed the group's budget: new starts go again when it is under the pause. */
  async setBudget(parent: string, usd: number): Promise<void> {
    await this.d.append(parent, { type: "group.budget", usd });
    const g = groupOf(await this.d.events(parent));
    const spent = [...(await this.children(g)).values()].reduce((n, k) => n + k.spent, 0);
    if (g.paused && !budgetState(spent, usd).pause) {
      await this.d.append(parent, { type: "group.resumed" });
      for (const o of g.open.filter((x) => x.kind === "budget")) await this.d.append(parent, { type: "group.answered", id: o.id, choice: "raise" });
    }
    this.schedule(parent, 300);
  }
}

/** An end check that says what the kept one says: the same threads, in the same order, each where it stood and with the same check. */
export function sameEnd(was: { rows: readonly EndRow[]; order: readonly string[] }, rows: readonly EndRow[], order: readonly string[]): boolean {
  const key = (r: EndRow) => `${r.sid}|${r.state}|${r.files}|${r.check.ok}|${r.check.note}`;
  return was.order.join() === order.join() && was.rows.length === rows.length && rows.every((r, i) => key(r) === key(was.rows[i]!));
}

const lines = (files: readonly { additions?: number; deletions?: number }[] | undefined) => (files?.length ? { add: files.reduce((n, f) => n + (f.additions || 0), 0), del: files.reduce((n, f) => n + (f.deletions || 0), 0) } : {});
const usd = (n: number) => `$${n % 1 ? n.toFixed(2) : n}`;

function watchNote(sid: string, title: string, kind: Extract<EventBody, { type: "group.watch" }>["kind"], extra: { detail?: string; endSeq?: number } = {}): EventBody {
  return { type: "group.watch", sid, title, kind, ...(extra.detail ? { detail: extra.detail.slice(0, 300) } : {}), ...(extra.endSeq !== undefined ? { endSeq: extra.endSeq } : {}) };
}

/** What a thread is told when it went to change a file another thread of its group holds or its task owns. */
function heldText(file: string, other: string, why?: string): string {
  return `[Friday] ${file} is held by the thread "${other}"${why ? ` (for ${why})` : ""}. Leave it to that thread, or work elsewhere: don't change it. If you need it changed, say so in one line.`;
}
