import { agentsOf, codeThread } from "../orchestration.js";
import type { SessionState } from "../session/projection.js";
import { tookFor } from "./Response.js";

/**
 * The quieter chat of a coding thread (Arun, 2026-12-22: "improve the overall coding chat responses and keep it clean and nicer kinda
 * like t3, cursor, paradev etc, I don't want too much bs going on"): the rules a finished turn there is drawn by. At work it is each
 * stretch of steps as one count with its last three under it, and the live line at the foot ("Fold to answer", picked on a mockup the
 * same day). Every other chat is as it was: a crew's, Work, and an old thread
 * with several agents, where the name over each reply says who is speaking.
 */

type Thread = Pick<SessionState, "options" | "driverLane" | "lanes">;

/** Whether a thread reads the quiet way: a coding thread one agent works in. */
export const quietThread = (s: Thread): boolean => codeThread(s) && agentsOf(s).length === 1;

/** Whether this lane's finished turns need no name: they are the one agent's. A lane the thread was switched from keeps its own. */
export const quietLane = (s: Thread, lane: string): boolean => quietThread(s) && agentsOf(s)[0] === lane;

/**
 * What of a finished turn folds under its "Worked for" line and what stays in the open, given its parts in the order they happened.
 * With a final answer everything before it folds: its steps, its thinking and what it said on the way. Stopped or failed before one,
 * the last thing it said stays, as the nearest there is to an answer. A turn with no steps has no line, so nothing folds.
 */
export function foldTurn<P extends { kind: string }>(parts: readonly P[], answered: boolean): { folded: P[]; open: P[] } {
  if (!parts.some((p) => p.kind !== "say")) return { folded: [], open: [...parts] };
  const last = answered ? undefined : parts.findLast((p) => p.kind === "say");
  return { folded: parts.filter((p) => p !== last), open: last ? [last] : [] };
}

/** The line over a finished turn: how long the whole of it took. Under a second is a second; no start known, only that it worked. */
export const workedWords = (ms: number): string => (ms > 0 ? `Worked for ${tookFor(Math.max(1000, ms))}` : "Worked");

/** The line over a turn a person stopped: who did, and how far in. */
export const stoppedWords = (ms: number, mine: boolean): string => `${mine ? "You stopped" : "Stopped"}${ms > 0 ? ` after ${tookFor(Math.max(1000, ms))}` : ""}`;

/**
 * A quiet turn at work, in the order it happened: what it said, and between that each stretch of steps as one (its thinking goes with
 * the steps beside it). Its subagents have a place of their own.
 */
export function liveStretches<P extends { kind: string }>(parts: readonly P[]): ({ say: P } | { steps: P[] })[] {
  const out: ({ say: P } | { steps: P[] })[] = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (p.kind === "say") out.push({ say: p });
    else if (p.kind === "subs") continue;
    else if (last && "steps" in last) last.steps.push(p);
    else out.push({ steps: [p] });
  }
  return out.filter((x) => "say" in x || x.steps.some((p) => p.kind === "work"));
}

/** What the line says beside its time about steps the turn left failing: nothing for one that failed and then passed. */
export const leftFailing = (n: number): string => (n > 0 ? `${n} step${n === 1 ? "" : "s"} failed` : "");

/** A plan's own steps, as the chat's find reads them while the plan is folded away: the words, not the JSON a tool sent them in. */
export const planWords = (args: Record<string, unknown>): string =>
  [...Object.values(args).map((v) => (typeof v === "string" ? v : JSON.stringify(v) ?? "")).join("\n").matchAll(/"(?:content|step|title|text)"\s*:\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]!) as string).join("\n");
