import type { ReactNode } from "react";
import { StatusMark, type Mark } from "./status-mark.js";

/**
 * A step's or a gate's mark and row, for Land it and Release (LandPage.tsx, ReleasePage.tsx): Friday's own, drawn in the affectUI
 * kit's style (its Spinner, its 16px marks, hairline rows) rather than the kit's paid Agent Loop or Approval Gates. One mark per
 * state: a green check in a soft disc, the kit's spinner while it runs, a dashed ring waiting, an amber "!" on you, a red × failed,
 * a lock for the gate that waits on your word.
 */
export type MarkState = "pass" | "run" | "wait" | "ask" | "fail" | "lock" | "skip" | "stop";

export function StepMark({ state, label }: { state: MarkState; label?: string }) {
  const name = label ?? WORDS[state];
  // The set's marks (status-mark.tsx) for every state it has; a lock and a stop are a step's own, drawn in the same grey ring.
  const set = SET[state];
  if (set)
    return (
      <span className={`sm-mark is-${state}`}>
        <StatusMark state={set} label={name} />
      </span>
    );
  return (
    <span className={`sm-mark is-${state}`} role="img" aria-label={name}>
      {state === "lock" && (
        <svg viewBox="0 0 16 16" aria-hidden>
          <rect x="3.5" y="7" width="9" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5.6 7V5.2a2.4 2.4 0 014.8 0V7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      )}
      {state === "stop" && (
        <svg viewBox="0 0 16 16" aria-hidden>
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <rect x="5.9" y="5.9" width="4.2" height="4.2" rx="1" fill="currentColor" />
        </svg>
      )}
    </span>
  );
}

const SET: Partial<Record<MarkState, Mark>> = { pass: "done", run: "working", wait: "queued", ask: "needs", fail: "failed", skip: "skipped" };

const WORDS: Record<MarkState, string> = { pass: "Passed", run: "Running", wait: "Waiting", ask: "Waiting on you", fail: "Failed", lock: "Locked", skip: "Skipped", stop: "Stopped" };

/** A row: the mark, a title over a quiet line, what goes under it, and something on the right (a time, a button). */
export function StepRow({ state, title, line, side, children, on, className, label }: { state: MarkState; title: ReactNode; line?: ReactNode; side?: ReactNode; children?: ReactNode; on?: boolean; className?: string; label?: string }) {
  return (
    <li className={`sm-row is-${state}${on ? " is-on" : ""}${className ? ` ${className}` : ""}`}>
      <StepMark state={state} label={label} />
      <div className="sm-body">
        <div className="sm-title">{title}</div>
        {line && <div className="sm-line">{line}</div>}
        {children}
      </div>
      {side !== undefined && side !== null && side !== false && <div className="sm-side">{side}</div>}
    </li>
  );
}
