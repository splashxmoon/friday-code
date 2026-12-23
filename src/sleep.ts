import type { MeshResult } from "./agent-mesh.js";
import { finishedState, type Group, groupOf, isReport, lastSaid, REPORT_MAX } from "./groups.js";
import { linkedRows, pickRow, rowLine, type ThreadRow } from "./linked-threads.js";
import { capBack } from "./orchestration.js";
import { meshOf } from "./session/projection.js";
import type { SessionState } from "./session/projection.js";
import type { SessionStore } from "./session/store.js";
import { type EventBody, MAIN_LANE, type SessionEvent } from "./types.js";

/**
 * An agent that waits, asleep (Arun, 2026-12-22: "less tokens used and more reliable"): it ends its turn, costs nothing, and is woken
 * once, when all it waits for is done or one of them needs it. It was told to "wait again" every minute and a half, or woken at 10, 30
 * and 90 minutes to look.
 *
 * The wake is a line in the session's own log (wake.set) and Friday's own message, never something held by the coding tool's process:
 * that process ends when Friday closes, when the thread is closed and when it sits idle, and a wake kept there (Claude Code's own
 * asyncRewake) goes with it.
 */
const SLEEPERS = new Set(["claude"]);
/** Whether the coding tool on this lane sleeps rather than waits in its turn. The others keep waiting as they did. */
export const sleeps = (state: SessionState, lane: string): boolean => SLEEPERS.has(state.engines[lane]?.tool ?? "");

type Wake = NonNullable<SessionState["wakes"]>[string];
/** The threads a wake waits for: ids and titles (one not started yet has no id), and the end of each it was already told of. */
export interface ThreadWait {
  threads: string[];
  told: Record<string, number>;
}
/** One thread's end, as the group's watcher tells it (group-run.ts ended). */
export interface ThreadEnd {
  sid: string;
  endSeq: number;
  state: ThreadRow["state"];
}

/** How often a wait is looked at besides its events, for one whose end Friday missed: closed, asleep or restarting as it came. */
export const LOOK_MS = 60_000;
/** An end this recent is still the watcher's to tell, with any others ending beside it. */
const graceMs = () => Number(process.env.FRIDAY_SLEEP_GRACE_MS) || 60_000;
/** Ended, not done, and nothing has moved it since: stuck, whatever was to carry it on. */
const STUCK_MS = 30 * 60_000;

/** Its turn's end is taken for its answer to someone (an agent's question, a board task, a hub's part): it waits in its turn instead. */
export function owesAnswer(state: SessionState, events: readonly SessionEvent[], lane: string): boolean {
  if (Object.values(meshOf(state).asks).some((a) => a.toLane === lane && !a.reply)) return true;
  if (state.board?.tasks.some((t) => (t.status === "claimed" && t.lane === lane) || (t.status === "review" && t.reviewer?.lane === lane))) return true;
  if (Object.values(state.hub?.runs ?? {}).some((r) => (r as { lane?: string }).lane === lane && r.status === "running")) return true;
  const answered = new Set(events.flatMap((e) => (e.body.type === "peer.answer" ? [e.body.re] : [])));
  return events.some((e) => e.body.type === "instruction" && (e.lane ?? MAIN_LANE) === lane && !!e.body.peer?.ask && !answered.has(e.body.peer.ask));
}

/** A lane asleep on a wait of its own: its turn ended, its work didn't. */
export const asleep = (state: SessionState, lane: string): boolean => Object.values(state.wakes ?? {}).some((w) => w.lane === lane && !!w.wait);

export type Stands = "going" | "done" | "needs" | "told";
/**
 * Where a thread stands for the one waiting on it. One that stopped with work left, or failed its checks, is Friday's to send on first
 * (group-run.ts carryOn, failed); `told` once Friday has put it to the parent in words of its own.
 */
export function stands(r: ThreadRow, g: Group, now: number): Stands {
  if (!r.id || !r.ended) return "going";
  if (finishedState(r.state as never)) return "done";
  if (r.state === "blocked" || r.state === "cut") return "needs";
  const since = Math.max(0, ...g.watched.filter((w) => w.sid === r.id && w.kind === "finished").map((w) => w.seq));
  const mine = g.watched.filter((w) => w.sid === r.id && w.seq > since);
  if (mine.some((w) => w.kind === "woke" && w.detail?.startsWith("finish")) || mine.filter((w) => w.kind === "failed").length > 1) return "told";
  return now - (r.at ?? now) > STUCK_MS ? "needs" : "going";
}

const covers = (w: ThreadWait, r: { id: string; title: string }) => w.threads.includes(r.id) || w.threads.includes(r.title);
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export interface SleepDeps {
  store: Pick<SessionStore, "state" | "events" | "append" | "exists">;
  /** AgentMesh.fireWake: once for each wake, `text` said as it is, and `next` written with it in one step. */
  fire(sid: string, id: string, why: string, o: { text: string; next?: EventBody }): Promise<boolean>;
  /** The turn of the agent on `lane`, or the thread `sid`, has ended, or a board task landed: whoever waits on it is woken (AgentMesh). */
  turnOver(sid: string, lane: string): Promise<void>;
  threadOver(sid: string): Promise<void>;
  taskOver(sid: string, id: string): Promise<void>;
  id(): string;
}

export class Sleeps {
  constructor(private readonly d: SleepDeps) {}
  /** Friday is bringing this session's threads together now: how that went wakes its agent, so an "all done" before it would be a second. */
  bringing: (sid: string) => boolean = () => false;
  /** The ends each agent has been told of, by lane then thread. */
  private readonly told = new Map<string, Map<string, number>>();

  /** What this agent now knows of its threads' ends: the watcher doesn't tell them again. */
  knows(sid: string, lane: string, rows: readonly { id: string; end?: number }[]): void {
    const key = `${sid}|${lane}`;
    const had = this.told.get(key) ?? this.told.set(key, new Map()).get(key)!;
    for (const r of rows) if (r.id && r.end !== undefined) had.set(r.id, r.end);
  }

  /** manage_threads `wait`, and wake_me_when on a thread: the ends there are, or a wake for when the rest have come. */
  async wait(sid: string, lane: string, want: string[], o: { then?: string; at?: number } = {}): Promise<MeshResult> {
    const rows = await linkedRows(this.d.store, sid);
    if (!rows.length) return { output: "This thread has no linked threads to wait for. Start some first.", isError: true };
    const picked = want.map((w) => pickRow(rows, w));
    const missing = want.filter((_, i) => !picked[i]);
    if (missing.length) return { output: `There's no linked thread ${missing.map((m) => `"${m}"`).join(", ")}. There are: ${rows.map((r) => `"${r.title}"`).join(", ")}.`, isError: true };
    const mine = want.length ? (picked as ThreadRow[]) : rows;
    const [g, now] = [groupOf(await this.d.store.events(sid)), Date.now()];
    const going = mine.filter((r) => stands(r, g, now) === "going");
    const over = mine.filter((r) => !going.includes(r));
    const before = this.told.get(`${sid}|${lane}`);
    const news = over.filter((r) => stands(r, g, now) === "needs" && before?.get(r.id) !== r.end);
    this.knows(sid, lane, over);
    const ended = over.length ? `Ended:\n${over.map(rowLine).join("\n")}` : "";
    // Nothing left to wait for, or one that needs it: said now, no sleep.
    if (!going.length || news.length) {
      if (!going.length) await this.off(sid, lane);
      return { output: [ended, going.length ? `Still going:\n${going.map(rowLine).join("\n")}` : mine.length === 1 ? "It has ended." : `All ${mine.length} have ended.`].filter(Boolean).join("\n\n") };
    }
    await this.set(sid, lane, mine, o);
    if (o.then !== undefined) return { output: `Friday wakes you when the thread "${mine[0]!.title}" ends${o.at ? `, or ${Math.round((o.at - Date.now()) / 60_000)} minutes pass` : ""}, with what you said you'd do then. End your turn now; don't wait here.` };
    return { output: [ended, `Still going:\n${going.map(rowLine).join("\n")}`, this.promise(mine.length)].filter(Boolean).join("\n\n") };
  }

  private promise = (n: number) => `End your turn now: Friday wakes you once ${n === 1 ? "it is done, or sooner if it needs you" : "they are all done, or sooner if one needs you"}. Don't check on ${n === 1 ? "it" : "them"} before.`;

  /** `friday wait` in a script ran out of time: the same wake, so ending the turn is enough. The words said instead of "wait again". */
  async after(sid: string, lane: string, rows: readonly ThreadRow[]): Promise<string> {
    await this.set(sid, lane, rows, {});
    return this.promise(rows.length);
  }

  /** Its waits on threads are over: it was told in its turn. */
  async off(sid: string, lane: string): Promise<void> {
    for (const w of this.on(await this.d.store.state(sid), lane)) await this.d.store.append(sid, FRIDAY, { type: "wake.cancelled", id: w.id }, { lane });
  }

  private on = (state: SessionState, lane?: string): (Wake & { on: { threads: ThreadWait } })[] =>
    Object.values(state.wakes ?? {}).filter((w): w is Wake & { on: { threads: ThreadWait } } => !!w.on.threads && (lane === undefined || w.lane === lane));

  private async set(sid: string, lane: string, rows: readonly ThreadRow[], o: { then?: string; at?: number }): Promise<void> {
    await this.off(sid, lane);
    const threads = [...new Set(rows.flatMap((r) => [r.id, r.title]).filter(Boolean))];
    const told = Object.fromEntries(rows.flatMap((r) => (r.id && r.ended && r.end !== undefined ? [[r.id, r.end]] : [])));
    await this.d.store.append(sid, FRIDAY, { type: "wake.set", id: this.d.id(), on: { threads: { threads, told }, ...(o.at ? { at: o.at } : {}) }, then: o.then ?? "", wait: true }, { lane });
  }

  /**
   * One wait on threads looked at: woken if all it waits for is done, or one needs it. `grace`: ends newer than this are left to the
   * watcher, which tells those close together at once.
   */
  private async see(sid: string, w: Wake & { on: { threads: ThreadWait } }, grace = 0): Promise<boolean> {
    const now = Date.now();
    const events = await this.d.store.events(sid);
    const g = groupOf(events);
    const rows = (await linkedRows(this.d.store, sid)).filter((r) => covers(w.on.threads, r));
    const at = new Map(rows.map((r) => [r, stands(r, g, now)]));
    const going = rows.filter((r) => at.get(r) === "going");
    const need = rows.filter((r) => at.get(r) === "needs" && w.on.threads.told[r.id] !== r.end);
    if (going.length && !need.length) return false;
    if (grace && rows.some((r) => r.ended && now - (r.at ?? 0) < grace)) return false;
    // Their work is on its way in: that message is the wake (over), and it says what came.
    if (!going.length && !need.length && this.bringing(sid)) return false;
    const say = going.length ? need : rows;
    const lines = await Promise.all(say.map((r) => this.line(r)));
    const left = rows.length - say.length;
    const head = !rows.length
      ? "The threads you were waiting for are no longer linked to this one."
      : going.length
        ? `${say.length === 1 ? "A thread you're waiting for needs" : `${say.length} threads you're waiting for need`} you:`
        : rows.length === 1 ? "The thread you were waiting for has ended:" : `All ${rows.length} threads you were waiting for have ended:`;
    const more = going.length ? `The other${plural(left, " is", "s are")} still going: end your turn again when you've dealt with ${say.length === 1 ? "this" : "these"}, and Friday wakes you once more when ${plural(left, "it is", "they are")} done.` : "";
    const then = w.then.trim() ? `You said you'd: ${w.then.trim()}` : "";
    const text = `[Friday] ${[[head, ...lines].join("\n"), more, then].filter(Boolean).join("\n\n")}`;
    const next: EventBody | undefined = going.length
      ? { type: "wake.set", id: this.d.id(), on: { ...w.on, threads: { ...w.on.threads, told: { ...w.on.threads.told, ...Object.fromEntries(rows.flatMap((r) => (r.ended && r.end !== undefined ? [[r.id, r.end]] : []))) } } }, then: w.then, wait: true }
      : undefined;
    if (!(await this.d.fire(sid, w.id, head.replace(/:$/, "."), { text, ...(next ? { next } : {}) }))) return false;
    this.knows(sid, w.lane, say);
    return true;
  }

  /** A thread's line, a report too long for it whole (groups.ts isReport): the agent waited for its words. */
  private async line(r: ThreadRow): Promise<string> {
    const said = lastSaid(await this.d.store.events(r.id).catch(() => [] as SessionEvent[]));
    return said.length > 300 && isReport({ state: r.state as never, files: r.files.length, said }) ? `${rowLine({ ...r, last: "" })}. Its report:\n\n${capBack(said, REPORT_MAX)}\n` : rowLine(r);
  }

  /**
   * Linked threads ended (group-run.ts wake): the waits on them are looked at, and the ends still to be told the old way are given
   * back, those no wait on `lane` covers and that it hasn't been told of.
   */
  async heard<E extends ThreadEnd & { title: string }>(sid: string, lane: string, ends: readonly E[]): Promise<E[]> {
    for (const w of this.on(await this.d.store.state(sid))) await this.see(sid, w);
    const live = this.on(await this.d.store.state(sid), lane);
    const told = this.told.get(`${sid}|${lane}`);
    return ends.filter((e) => told?.get(e.sid) !== e.endSeq && !live.some((w) => covers(w.on.threads, { id: e.sid, title: e.title })));
  }

  /**
   * What Friday says to this agent now tells it all its threads are done (their work landed, or couldn't): the waits that ends, written
   * with it in one step, and the reports of those that had no work to land.
   */
  async over(sid: string, lane: string): Promise<{ ends: EventBody[]; reports: string }> {
    const [state, events] = await Promise.all([this.d.store.state(sid), this.d.store.events(sid)]);
    const waits = this.on(state, lane);
    if (!waits.length) return { ends: [], reports: "" };
    const [g, rows, now] = [groupOf(events), await linkedRows(this.d.store, sid), Date.now()];
    const done = waits.filter((w) => rows.filter((r) => covers(w.on.threads, r)).every((r) => stands(r, g, now) !== "going"));
    const told = this.told.get(`${sid}|${lane}`);
    const quiet = rows.filter((r) => r.ended && !r.files.length && told?.get(r.id) !== r.end && done.some((w) => covers(w.on.threads, r)));
    const reports = quiet.length ? `\n\nThese ended with no change to bring in:\n${(await Promise.all(quiet.map((r) => this.line(r)))).join("\n")}` : "";
    if (done.length) this.knows(sid, lane, rows.filter((r) => r.ended));
    return { ends: done.map((w) => ({ type: "wake.fired" as const, id: w.id, why: "Its threads are done." })), reports };
  }

  /** Every minute while a wait lasts (app.ts tickWakes): what it waits for came while nobody was listening. False: still waiting. */
  async look(sid: string, id: string): Promise<boolean> {
    const state = await this.d.store.state(sid);
    const w = state.wakes?.[id];
    if (!w) return true;
    if (w.on.threads) return this.see(sid, w as never, graceMs());
    if (w.on.lane) {
      const at = w.on.lane;
      const last = (await this.d.store.events(sid)).findLast((e) => (e.lane ?? MAIN_LANE) === at && /^run\./.test(e.body.type));
      if (last?.body.type === "run.ended" && Date.now() - last.ts > graceMs()) await this.d.turnOver(sid, at);
    }
    if (w.on.thread) await this.d.threadOver(w.on.thread);
    if (w.on.task) await this.d.taskOver(sid, w.on.task);
    return !(await this.d.store.state(sid)).wakes?.[id];
  }
}

const FRIDAY = { id: "friday", name: "Friday", kind: "system" as const };
