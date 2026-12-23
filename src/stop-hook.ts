import { reportsDone, mayKeepGoing, unfinishedPlan } from "./keep-going.js";
import { runOf, type SessionState } from "./session/projection.js";
import { MAIN_LANE, type ActorRef, type EventBody, type SessionEvent } from "./types.js";

/**
 * Whether a coding tool that asks as it is about to end its turn (its Stop hook, runner/stop-hook.ts) is to go on, and the one sentence
 * it goes on with. By facts alone: a message it was sent and hasn't answered, a step of its plan still open, a task it claimed,
 * and what the app knows (a saved check that fails, a done condition or goal not met: app.ts stopCheck). Its words never hold it: they
 * were keep-going.ts's to read, and "Let me run the linter once more" at the end of finished work cost a turn that found nothing to do.
 * They can only let it go: a question, or a report that it is done over a step it forgot to tick.
 *
 * Who asks. One that never does (the rest, an older one, or one of those where its hooks don't run) keeps the follow-up: its turns' ends
 * are read as before, by keep-going.ts, agentic.ts and goal.ts.
 *
 *   Claude Code   from 2.1.145   asks: an http hook in its settings
 *   Codex         from 0.179.0   asks: a command (runner/codex-hook.ts)
 *   Copilot       from 1.0.129   asks: a command in a plugin folder (runner/copilot-hook.ts)
 *   Muse Code     from 1.5.1     asks: a command, beside the person's own (runner/muse-hook.ts). Seen on its echo model only
 *   Qwen Code     from 0.25.0    asks: an http hook in its defaults (runner/qwen-hook.ts), unless a company has a file there
 *   Pi            from 0.87.0    asks: a small extension (runner/pi-hook.ts). The older @mariozechner package can't be held
 *   Cursor                       follow-up: it has a hook, which doesn't run in the mode Friday runs it in (2026.12.15)
 *   Grok, Droid, Gemini,         follow-up: each may be able to by what it says of itself, and nobody has seen it do it
 *     OpenCode v2
 *   Goose, Kiro, Amp,            follow-up: only by a file in the person's own home or project, which Friday doesn't write
 *     Antigravity
 *   OpenCode v1, Kilo, Cline,    follow-up: they only say that a turn is over, or nothing at all
 *     Crush, Auggie, Aider
 *   Devin, Junie, Rovo           follow-up: no way is known that works as Friday runs them
 */
export interface StopHold {
  text: string;
  /** The saved check that failed, so its tries are counted (brain.ts AFTER_RUN_TRIES). */
  check?: string;
  /** Who it is from when not Friday (goal mode), and what else goes in the log with it. */
  by?: ActorRef;
  also?: EventBody[];
}
/**
 * What the app says of a turn about to end, given what the record alone says is open (`fact`) and how long it may take: hold with this;
 * nothing, it may end (its linked threads are still going, say); or not known in time, to be read again once the turn is over.
 */
export type StopCheck = (fact: string | null, ms: number) => Promise<StopHold | "late" | null>;

/** How long the app has to say it, inside what the runner and the tool wait (runner/stop-hook.ts). */
export const STOP_SERVER_MS = 20_000;

/** How a done condition not met is said, found again to count them (agentic.ts doneJudgeWanted). */
export const DONE_HOLD_HEAD = "This isn't done yet:";

export const oneLine = (t: string, n: number): string => ((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x))(t.replace(/\s+/g, " ").trim());
/** The first sentence of a judge's reason, without its full stop. */
export const firstSentence = (t: string, n = 200): string => oneLine((/^[\s\S]*?[.!?](?=\s|$)/.exec(t.trim())?.[0] ?? t).replace(/[.\s]+$/, ""), n);

/** The line of a check's output that says what is wrong: the first that names an error or a failure, else the last. */
export function failingLine(output: string): string {
  const lines = output.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/).filter((l) => l.trim() && !/^\$ /.test(l) && !/^\((?:exited \d+|timed out[^)]*)\)$/.test(l.trim()));
  return oneLine(lines.find((l) => /\berror\b|\bfail(?:ed|ure|s)?\b|not ok|✖|✗|✘|×/i.test(l) && !/\b0 (?:errors?|failed|failures)\b/i.test(l)) ?? lines.at(-1) ?? "", 160);
}

const onLane = (lane: string) => (e: SessionEvent) => (e.lane ?? MAIN_LANE) === lane;

/** Whether the turn may be held at all: nothing it waits on, nobody holding it, and not told too often already (keep-going.ts). */
export function mayHold(state: SessionState, events: SessionEvent[], lane: string, said: string): boolean {
  return !/\?["')\]*_\s]*$/.test(said.trim()) && mayKeepGoing(state, events, lane, { facts: true });
}

/** What the session's own record says is still to do, as one sentence; null when nothing is. `owed`: messages it hasn't answered. */
export function stopFact(state: SessionState, events: SessionEvent[], lane: string, said: string, owed: readonly number[]): string | null {
  const sent = events.find((e) => e.seq === owed[0]);
  if (sent?.body.type === "instruction") return `You were sent "${oneLine(sent.body.text, 120)}"${owed.length > 1 ? ` and ${owed.length - 1} more` : ""} while you worked and haven't answered it.`;
  const since = runOf(state, lane).sinceSeq;
  const left = unfinishedPlan(events, lane, since, { notStarted: reportsDone(said) });
  if (left) return `Your plan still has ${left} open step${left === 1 ? "" : "s"}: finish ${left === 1 ? "it" : "them"}, or cancel what can't be done and say why.`;
  const claimed = new Set(events.flatMap((e) => (e.seq > since && onLane(lane)(e) && e.body.type === "board.claimed" ? [e.body.id] : [])));
  const task = state.board?.tasks.find((t) => t.status === "claimed" && t.lane === lane && claimed.has(t.id));
  return task ? `The board task "${oneLine(task.title, 100)}" is still yours: finish it with finish_task, or mark it blocked.` : null;
}
