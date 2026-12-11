import type { Goal, Plan, PlanTask } from "./managers.js";

/**
 * A Captain's Line (Arun, 2026-12-09, "Captains as a software factory", plan approved with "ok whatever is best"): the five
 * stations every task moves through, in order, and where each of a Captain's tasks stands now, read from the goal, plan and queue
 * records it already keeps. Pure, so the server and the page agree and it can be tested on its own.
 */
export type StationKind = "intake" | "spec" | "build" | "check" | "ship";
export const STATION_KINDS: readonly StationKind[] = ["intake", "spec", "build", "check", "ship"];
export const STATIONS: Record<StationKind, { name: string; what: string }> = {
  intake: { name: "Intake", what: "New work waits here for a free slot" },
  spec: { name: "Spec", what: "The Captain says what done means and plans the steps" },
  build: { name: "Build", what: "Crew mates make the change, each in a copy of its own" },
  check: { name: "Check", what: "Tests, a review on another tool and the end check" },
  ship: { name: "Ship", what: "Checked work, going out the way you set" },
};

/** Where a task stands at its station: at work, waiting its turn, waiting on you, stopped, or through the line. */
export type LineState = "working" | "waiting" | "needs" | "failed" | "done";
export interface LineSpot {
  station: StationKind;
  state: LineState;
  /** Its few words on the card ("Writing the plan", "3 of 5 steps"). */
  word: string;
}

/** A step that checks others' work rather than making it: a reviewer, a tester, QA, a security pass. */
export const isCheckStep = (t: Pick<PlanTask, "role" | "text" | "title">) => /review|test|\bqa\b|security|verif|audit/i.test(t.role);

const counted = (t: PlanTask) => !t.judge && !t.lost;
const over = (t: PlanTask) => t.status === "done" || !!t.skipped;

/** Where a planned task stands: its plan's state, its steps', its end check and whether it went out. */
export function spotOfPlan(p: Pick<Plan, "status" | "tasks" | "hold" | "final" | "seen" | "shipped" | "revising" | "paused">): LineSpot {
  const steps = p.tasks.filter(counted);
  if (p.status === "draft") return { station: "spec", state: "needs", word: "Plan waits for Start" };
  if (p.status === "cancelled") return { station: steps.some(over) ? "build" : "spec", state: "failed", word: "Stopped" };
  if (p.status === "done") {
    if (p.final?.status === "failed") return { station: "check", state: "failed", word: "End check failed" };
    if (p.shipped?.error) return { station: "ship", state: "failed", word: "Couldn't ship" };
    if (!p.seen && !p.shipped?.prUrl) return { station: "ship", state: "needs", word: "Ready for you" };
    return { station: "ship", state: "done", word: p.shipped?.prUrl ? "Pull request open" : p.shipped?.branch ? "On its branch" : "Done" };
  }
  // Running.
  if (p.revising) return { station: "spec", state: "working", word: "Revising the plan" };
  if (p.hold) return { station: "ship", state: "needs", word: "Ready to bring in" };
  const make = steps.filter((t) => !isCheckStep(t));
  const check = steps.filter(isCheckStep);
  const paused = p.paused ? "Paused" : null;
  if (make.some((t) => !over(t))) {
    const done = make.filter(over).length;
    const failing = make.find((t) => t.status === "failed");
    if (!paused && !failing && make.some((t) => (t.sentBack ?? 0) > 0 && (t.status === "running" || t.status === "checking"))) return { station: "build", state: "working", word: "Back from Check" };
    return { station: "build", state: paused ? "waiting" : failing ? "failed" : "working", word: paused ?? (failing ? "A step failed" : `${done} of ${make.length} ${make.length === 1 ? "step" : "steps"}`) };
  }
  if (check.some((t) => !over(t)) || steps.some((t) => t.status === "checking") || p.final?.status === "checking") {
    const failing = check.find((t) => t.status === "failed");
    return { station: "check", state: paused ? "waiting" : failing ? "failed" : "working", word: paused ?? (failing ? "A check failed" : p.final?.status === "checking" ? "End check" : "Checking") };
  }
  return { station: "ship", state: "working", word: "Bringing it together" };
}

/** Where a goal of an older Captain stands, from its threads (no plan): working, checked, ready, out. */
export function spotOfGoal(g: Pick<Goal, "status">): LineSpot {
  if (g.status === "checking") return { station: "check", state: "working", word: "Checking" };
  if (g.status === "ready") return { station: "ship", state: "needs", word: "Ready for you" };
  if (g.status === "done") return { station: "ship", state: "done", word: "Done" };
  if (g.status === "stuck" || g.status === "cancelled") return { station: "build", state: "failed", word: g.status === "stuck" ? "Stuck" : "Stopped" };
  return { station: "build", state: "working", word: "Working" };
}

/** A task still on the line (not through it, not stopped a while ago). */
export const onLine = (s: LineSpot) => s.state !== "done";

/** Local day of a time, as the line counts "today". */
export const dayOf = (at: number) => new Date(at).toDateString();

/**
 * How the line has run over the last week (wave 5), from plans it finished: the median lead time from being asked to done, and
 * the share done first pass (nothing Check sent back). Null with nothing finished in the week.
 */
export const METRIC_DAYS = 7;
export function lineMetrics(plans: readonly Plan[], goals: readonly Pick<Goal, "id" | "at">[], now: number): { n: number; leadMs: number; firstPass: number } | null {
  const done = plans.flatMap((p) => {
    if (p.status !== "done" || p.final?.status === "failed") return [];
    const end = p.shipped?.at ?? Math.max(0, ...p.tasks.map((t) => t.ended ?? 0));
    if (!end || now - end > METRIC_DAYS * 86_400_000) return [];
    const from = goals.find((g) => g.id === p.goal)?.at ?? p.at;
    return [{ lead: Math.max(0, end - from), clean: !p.tasks.some((t) => (t.sentBack ?? 0) > 0) }];
  });
  if (!done.length) return null;
  const leads = done.map((d) => d.lead).sort((a, b) => a - b);
  const mid = leads.length >> 1;
  return { n: done.length, leadMs: leads.length % 2 ? leads[mid]! : Math.round((leads[mid - 1]! + leads[mid]!) / 2), firstPass: Math.round((done.filter((d) => d.clean).length / done.length) * 100) };
}
