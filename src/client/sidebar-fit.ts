import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A thread row's second line fitted to its width (sidebar-cards.css [data-fit]). When the branch would get less than its room, what
 * is beside it leaves in this order, each step only if the one before wasn't enough: the clock; the tool marks beyond the first two,
 * for "+N"; big diffs said short ("+4.8k"); the computer's name, its icon kept; the other repos' tiles; the pull request; the diff.
 * Whatever leaves is display none, so it gives its room back to the branch and is out of the Tab order, and a number is never cut
 * (2026-12-22 review: at 240 wide a wrapped, clipped line read "+1204" as "04", and the row jumped when its clock reached 10:00).
 *
 * Decided when the row is drawn and when its width changes, never as its clock ticks: the clock keeps the room of its widest reading.
 * Every row waiting to be fitted is done together, one layout a step however many rows there are.
 */
const STEPS = ["clock", "tools", "short", "machine", "others", "pr", "diff"] as const;
/** The least a branch is given before anything beside it leaves (or all of it, when it is shorter). */
const BRANCH_ROOM = 56;

const waiting = new Set<HTMLElement>();
let queued = false;
const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((all) => {
  for (const e of all) waiting.add(e.target as HTMLElement);
  fitNow();
});

/** A line fitted again before the next paint: its content changed, or its clock's room did. */
export function fitLater(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return;
  waiting.add(el);
  if (queued) return;
  queued = true;
  queueMicrotask(fitNow);
}

/**
 * Short of room: its end is pushed past the line's, the branch has less than its room, or the computer's name is cut. The end's own
 * box, not the line's scrollWidth: the row's ⋯, drawn over the end and a little past it, would make every line read as too wide.
 */
function short(el: HTMLElement): boolean {
  const end = el.lastElementChild;
  if (end && end.getBoundingClientRect().right > el.getBoundingClientRect().right + 1) return true;
  const branch = el.querySelector<HTMLElement>(":scope > .sb-where > .sb-branch");
  if (branch && branch.clientWidth + 1 < Math.min(BRANCH_ROOM, branch.scrollWidth)) return true;
  const machine = el.querySelector<HTMLElement>(":scope > .sb-where > .sb-running-on > .sb-running-on-name");
  return !!machine && machine.getClientRects().length > 0 && machine.scrollWidth > machine.clientWidth + 1;
}

function fitNow() {
  queued = false;
  let rows = [...waiting].filter((el) => el.isConnected);
  waiting.clear();
  // Every line from whole, then step by step only the ones still short. A hidden one (a folded group) is fitted when it shows: its
  // width changes then, and the observer says so.
  for (let i = 0; i <= STEPS.length && rows.length; i++) {
    const fit = STEPS.slice(0, i).join(" ");
    for (const el of rows) if ((el.getAttribute("data-fit") ?? "") !== fit) fit ? el.setAttribute("data-fit", fit) : el.removeAttribute("data-fit");
    rows = rows.filter((el) => el.clientWidth > 0 && short(el));
  }
}

/** A row's second line, watched for its width and fitted again each time the row is drawn. */
export function useRowFit(ref: RefObject<HTMLElement | null>) {
  const watched = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el !== watched.current) {
      if (watched.current) seen?.unobserve(watched.current);
      if (el) seen?.observe(el);
      watched.current = el;
    }
    fitLater(el);
  });
  useLayoutEffect(() => () => void (watched.current && seen?.unobserve(watched.current)), []);
}
