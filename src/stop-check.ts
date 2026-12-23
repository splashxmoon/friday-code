import { AFTER_RUN_TRIES } from "./brain.js";
import type { RepoCheck } from "./agent-mesh.js";
import { linkedRows } from "./linked-threads.js";
import type { SessionState } from "./session/projection.js";
import type { SessionStore } from "./session/store.js";
import { failingLine, oneLine, type StopHold } from "./stop-hook.js";
import { MAIN_LANE, type SessionEvent } from "./types.js";

/** One saved check run in an agent's folder: its answer, and what of it was failing before the change (baseline.ts), in words. */
export interface CheckRun {
  verdict: "passed" | "failed" | "skipped";
  out: string;
  timedOut?: boolean;
  pre?: string;
}

/** A check that took longer than this last time isn't waited on in a turn: it runs once the turn is over, as it always did. */
const SLOW_CHECK_MS = 15_000;
const KEEP_MS = 10 * 60_000;

/**
 * What the app knows of a turn about to end (stop-hook.ts StopCheck), and each thing found out once: a check run or a condition judged
 * while the turn was held is the one read when it ends, since nothing was done in between.
 */
export class StopChecks {
  private readonly made = new Map<string, Promise<unknown>>();
  private readonly took = new Map<string, number>();
  constructor(private readonly store: Pick<SessionStore, "state" | "events">) {}

  /** `make`'s answer for the turn on `lane` as it stands: asked again before the agent says or does anything more, it is the same one. */
  async once<T>(kind: string, sid: string, lane: string, make: () => Promise<T>): Promise<T> {
    const last = (await this.store.events(sid)).findLast((e) => (e.lane ?? MAIN_LANE) === lane && e.body.type === "agent.message")?.seq ?? 0;
    const key = `${kind}|${sid}|${lane}|${last}`;
    const had = this.made.get(key) as Promise<T> | undefined;
    if (had) return had;
    const now = make();
    this.made.set(key, now);
    // One that failed is asked again.
    now.catch(() => this.made.delete(key));
    setTimeout(() => this.made.delete(key), KEEP_MS).unref();
    return now;
  }

  /** The linked threads this session started are still at work, or wait on the person: it is woken when they need it. */
  async going(sid: string): Promise<boolean> {
    return (await linkedRows(this.store, sid)).some((r) => !r.ended || r.state === "blocked");
  }

  async check(sid: string, lane: string, command: string, run: () => Promise<CheckRun>): Promise<CheckRun> {
    const at = Date.now();
    return this.once(`check:${command}`, sid, lane, () => run().finally(() => this.took.set(command, Date.now() - at)));
  }

  /** The first of the repo's saved checks the turn's change fails. The same turns are left out as after a run (app.ts checkAfterRun). */
  async failing(sid: string, lane: string, d: { state: SessionState; events: SessionEvent[]; checks: () => Promise<RepoCheck[]>; run: (c: RepoCheck) => Promise<CheckRun> }): Promise<StopHold | null> {
    const mine = (e: SessionEvent) => (e.lane ?? MAIN_LANE) === lane;
    const start = d.events.findLast((e) => mine(e) && e.body.type === "run.started")?.seq ?? 0;
    if (!d.events.some((e) => e.seq > start && mine(e) && e.body.type === "agent.diff" && e.body.files.length)) return null;
    if (d.state.board?.tasks.some((t) => t.lane === lane && (t.status === "claimed" || t.status === "review"))) return null;
    const spoke = d.events.findLast((e) => mine(e) && e.body.type === "instruction" && e.actor.kind === "human")?.seq ?? 0;
    if (d.events.filter((e) => e.seq > spoke && mine(e) && e.body.type === "instruction" && !!e.body.check).length >= AFTER_RUN_TRIES) return null;
    for (const c of await d.checks()) {
      if (c.judge) {
        const broke = await this.once(`rule:${c.command}`, sid, lane, c.judge).catch(() => null);
        const rule = broke && /^Rule: (.+)$/m.exec(broke)?.[1];
        if (rule) return { text: `Your change breaks a rule of this repo, "${oneLine(rule, 120)}"${((at) => (at ? ` (${oneLine(at, 120)})` : ""))(/^- (.+)$/m.exec(broke)?.[1])}: put it right.`, check: c.command };
        continue;
      }
      if ((this.took.get(c.command) ?? 0) > SLOW_CHECK_MS) continue;
      const r = await d.run(c);
      if (r.verdict !== "failed") continue;
      const line = failingLine(r.out);
      return { text: `\`${c.command}\` fails after your change${line ? `: ${line}` : ""}. Fix it.`, check: c.command };
    }
    return null;
  }
}

/** `work`'s answer, or "late" once `ms` are over; the work goes on, and its answer is kept for the turn's end (StopChecks.once). */
export async function inTime<T>(ms: number, work: Promise<T>): Promise<T | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  work.catch(() => {});
  try {
    return await Promise.race([work, new Promise<"late">((r) => (timer = setTimeout(() => r("late"), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}
