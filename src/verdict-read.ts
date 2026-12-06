/**
 * Reading a run's verdict, light enough for the chat's first load (verdict.ts holds how one is made; the reply only needs to find and
 * name it). Re-exported from verdict.ts.
 */
import { MAIN_LANE, type SessionEvent } from "./types.js";

type VerdictBody = Extract<SessionEvent["body"], { type: "proof.verdict" }>;

/** The latest verdict of one run (its run.ended), or null when it has none. */
export function verdictOf(events: readonly SessionEvent[], lane: string, endSeq: number): VerdictBody | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.seq <= endSeq) break;
    if (e.body.type === "proof.verdict" && e.body.run === endSeq && (e.lane ?? MAIN_LANE) === lane) return e.body;
  }
  return null;
}

/** Whether another agent is reading the change now: a check's review stage under way (verdict.ts reviewStage). */
const reviewing = (v: { phase: VerdictBody["phase"]; stages?: readonly { key: string; state: string }[] }): boolean => v.phase === "checking" && !!v.stages?.some((s) => s.key === "review" && s.state === "running");

/**
 * The verdict's pill: its words and how it reads. While another agent reads the change it is "Reviewing", here and so everywhere
 * that reads these words (Arun, 2026-12-05: "make sure the check is dynamic"), not "Checking" over a review a person just started.
 */
export function verdictWords(v: Pick<VerdictBody, "phase" | "try"> & { stages?: readonly { key: string; state: string }[] }): { text: string; tone: "pass" | "warn" | "fail" | "live" } {
  switch (v.phase) {
    case "checking":
      return { text: reviewing(v) ? "Reviewing" : "Checking", tone: "live" };
    case "verified":
      return { text: "Verified", tone: "pass" };
    case "unproven":
      return { text: "Not proven", tone: "warn" };
    case "failed":
      return { text: "Failed", tone: "fail" };
    default:
      return { text: `Needs you · ${v.try} ${v.try === 1 ? "try" : "tries"} failed`, tone: "warn" };
  }
}

const indexes = new WeakMap<readonly SessionEvent[], Map<string, VerdictBody>>();
/** Every run's latest verdict, by `${lane}:${run}`, read once per list of events: a long chat asks for each of its runs. */
export function verdictIndex(events: readonly SessionEvent[]): Map<string, VerdictBody> {
  let m = indexes.get(events);
  if (m) return m;
  m = new Map();
  for (const e of events) if (e.body.type === "proof.verdict") m.set(`${e.lane ?? MAIN_LANE}:${e.body.run}`, e.body);
  indexes.set(events, m);
  return m;
}
