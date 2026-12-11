import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { StatusMark } from "../../status-mark.js";

/**
 * Agent Progress — a multi-step plan, while the agent works through it.
 *
 * One block that answers the question people actually have while an agent
 * runs: how much of this is left. Done steps are struck through and get out of
 * the way, the step being worked on is the only one that looks live, and what
 * hasn't started yet is visible but quiet — so the shape of the remaining work
 * is readable at a glance rather than by counting.
 *
 * It holds its own minimised state, which survives the plan changing
 * underneath it: an agent that rewrites its list nine times shouldn't reopen a
 * block somebody deliberately folded away.
 *
 * (boardui's own `agent-progress` is a Pro component and needs a licence key;
 * this is the same design, built on our tokens.)
 */

export type ProgressStatus = "completed" | "active" | "pending" | "cancelled";

export interface ProgressStep {
  id: string;
  title: string;
  status: ProgressStatus;
}

/** The ring on the header and the active step: one turn, shared timing. */
// The set's marks (status-mark.tsx): one design for a step's state everywhere (Arun, 2026-12-10).
function Spinner() {
  return <StatusMark state="working" label="" />;
}

function Mark({ status }: { status: ProgressStatus }) {
  return <StatusMark state={status === "completed" ? "done" : status === "cancelled" ? "skipped" : status === "active" ? "working" : "queued"} label="" />;
}

/** "3 steps left", or what to say when there is nothing left to do. */
export function progressLabel(steps: ProgressStep[]): string {
  const left = steps.filter((s) => s.status === "pending" || s.status === "active").length;
  if (!steps.length) return "No steps yet";
  if (!left) return `Done · ${steps.length} step${steps.length === 1 ? "" : "s"}`;
  return `${left} step${left === 1 ? "" : "s"} left`;
}

export function AgentProgress({
  steps,
  title,
  className,
  defaultMinimized = false,
}: {
  steps: ProgressStep[];
  /** Replaces "N steps left" in the header, when something better is known. */
  title?: string;
  className?: string;
  defaultMinimized?: boolean;
}) {
  const [minimized, setMinimized] = useState(defaultMinimized);
  const done = steps.filter((s) => s.status === "completed").length;
  const left = steps.filter((s) => s.status === "pending" || s.status === "active").length;
  const finished = steps.length > 0 && left === 0;
  // Steps arriving later are the ones worth animating in; the first render is
  // a list that was already there, and staggering it just delays reading it.
  const seen = useRef(0);
  const introFrom = seen.current;
  useEffect(() => {
    seen.current = steps.length;
  }, [steps.length]);

  return (
    <div className={cn("ap", finished && "ap-finished", className)} role="group" aria-label="Agent progress">
      <div className="ap-head">
        {finished ? <Mark status="completed" /> : <Spinner />}
        <span className="ap-title">{title ?? progressLabel(steps)}</span>
        <span className="ap-count" aria-hidden>
          {done}/{steps.length}
        </span>
        <button
          type="button"
          className="ap-min"
          aria-expanded={!minimized}
          aria-label={minimized ? "Show the steps" : "Hide the steps"}
          title={minimized ? "Show the steps" : "Hide the steps"}
          onClick={() => setMinimized((v) => !v)}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
            {minimized ? <path d="M3 8h10M8 3v10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /> : <path d="M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
          </svg>
        </button>
      </div>
      {!minimized && (
        <ol className="ap-steps">
          {steps.map((s, i) => (
            <li
              key={s.id}
              className={cn("ap-step", `is-${s.status}`, i >= introFrom && "ap-in")}
              style={i >= introFrom ? { animationDelay: `${Math.min(i - introFrom, 6) * 55}ms` } : undefined}
            >
              <Mark status={s.status} />
              <span className="ap-step-text">{s.title}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
