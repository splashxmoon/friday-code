// Away Summary (affectUI Pro, rebuilt by hand from its public preview, clean style): the "While you were away" card for a thread, how long you were gone, what needs you, what failed and what's done, one action per row, folding into a one-line divider.
"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

/*
 * One self-contained file, the clean style. A white card with a hairline shadow: the head ("While you were away · 2h 14m" and the
 * counts with colored dots), the rows (a 14px mark, the name and one line of detail, one action), and a foot with Show N more and
 * Got it. Needs-you rows come first, then failed, then done; after the first render a row keeps its place when its kind changes,
 * and the change swaps it in place (the mark pops, a done tick draws itself, the count rolls up). Got it (or Esc) slides the card
 * shut into a divider line, "You were away 2h 14m · 8 updates", which opens it again. Friday's rule over the preview: the divider
 * button is a rounded square, not a pill.
 */

export type AwayKind = "needs-you" | "failed" | "done";

export type AwayItem = {
  id: string;
  title: string;
  kind: AwayKind;
  /** One line of what happened: "Opened PR #482", "Waiting on: Which queue?", "Failed: the API timed out" */
  detail?: string;
  /** The button's label (defaults by kind: Decide, Retry, Open); false leaves the row without one */
  action?: string | false;
};

export type AwaySummaryLabels = {
  title: string;
  needsYou: (n: number) => string;
  failed: (n: number) => string;
  done: (n: number) => string;
  decide: string;
  retry: string;
  open: string;
  showMore: (n: number) => string;
  showLess: string;
  gotIt: string;
  /** The folded line: when is "2h 14m" or "since 9:40" */
  divider: (when: string, updates: number) => string;
  since: (clock: string) => string;
  /** Each row's state in words for screen readers */
  stateNeedsYou: string;
  stateFailed: string;
  stateDone: string;
};

export type AwaySummaryProps = {
  /** When the person left */
  since: Date | number | string;
  items: AwayItem[];
  onAction?: (id: string, item: AwayItem) => void | Promise<unknown>;
  onDismiss?: () => void;
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Rows before Show N more (default 5) */
  limit?: number;
  timeStyle?: "duration" | "clock";
  /** Defaults to the clock, updated every half minute */
  now?: Date | number;
  labels?: Partial<AwaySummaryLabels>;
  className?: string;
};

const DEFAULT_LABELS: AwaySummaryLabels = {
  title: "While you were away",
  needsYou: (n) => (n === 1 ? "1 needs you" : `${n} need you`),
  failed: (n) => `${n} failed`,
  done: (n) => `${n} done`,
  decide: "Decide",
  retry: "Retry",
  open: "Open",
  showMore: (n) => `Show ${n} more`,
  showLess: "Show less",
  gotIt: "Got it",
  divider: (when, n) => `You were away ${when} · ${n} ${n === 1 ? "update" : "updates"}`,
  since: (clock) => `since ${clock}`,
  stateNeedsYou: "needs you",
  stateFailed: "failed",
  stateDone: "done",
};

const RANK: Record<AwayKind, number> = { "needs-you": 0, failed: 1, done: 2 };

const toMs = (v: Date | number | string) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : new Date(v).getTime());

function duration(ms: number) {
  const m = Math.max(1, Math.floor(ms / 60000));
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
  if (h > 0) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return `${m}m`;
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const isThenable = (v: unknown): v is PromiseLike<unknown> => !!v && typeof (v as PromiseLike<unknown>).then === "function";

function useNow(fixed?: Date | number) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (fixed != null) return;
    const t = setInterval(() => setTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, [fixed]);
  return fixed != null ? toMs(fixed) : tick;
}

/** True a beat after `open` turns true (the slide is over), so the open part stops clipping focus rings and shadows. */
function useSettled(open: boolean, ms: number) {
  const [settled, setSettled] = useState(open);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSettled(false);
    if (!open) return;
    const t = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return open && settled;
}

function Mark({ kind }: { kind: AwayKind }) {
  if (kind === "needs-you")
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle className="ui-awc__halo" cx="7" cy="7" r="5.25" fill="var(--ui-awc-needs)" />
        <circle cx="7" cy="7" r="5.25" fill="none" stroke="var(--ui-awc-needs)" strokeWidth="1.5" />
        <circle cx="7" cy="7" r="2.25" fill="var(--ui-awc-needs)" />
      </svg>
    );
  if (kind === "failed")
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="7" cy="7" r="6" fill="var(--ui-awc-failed)" />
        <path d="M7 4v3.4" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="7" cy="9.8" r="0.85" fill="#fff" />
      </svg>
    );
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="6" fill="var(--ui-awc-done)" />
      <path className="ui-awc__tick" d="M4.3 7.2 6.1 9 9.7 5.2" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
    </svg>
  );
}

const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 9l6 6 6-6" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
  </svg>
);

export function AwaySummary({
  since,
  items,
  onAction,
  onDismiss,
  collapsed: collapsedProp,
  defaultCollapsed = false,
  onCollapsedChange,
  limit = 5,
  timeStyle = "duration",
  now: nowProp,
  labels: labelsProp,
  className,
}: AwaySummaryProps) {
  const L = { ...DEFAULT_LABELS, ...labelsProp };
  const uid = useId();
  const cardId = `${uid}-card`;
  const now = useNow(nowProp);

  const [collapsedState, setCollapsedState] = useState(defaultCollapsed);
  const controlled = collapsedProp !== undefined;
  const collapsed = controlled ? !!collapsedProp : collapsedState;
  const open = !collapsed;
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [announce, setAnnounce] = useState("");

  const rootRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const gotItRef = useRef<HTMLButtonElement>(null);
  const lastActId = useRef<string | null>(null);
  const lastActIdx = useRef(0);
  const lastFocusEl = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<"divider" | "return" | { firstOf: number } | null>(null);

  // Order: needs you, failed, done on first sight; then a row keeps its place, and a new item goes in after its own kind.
  const order = useRef<string[]>([]);
  const byId = new Map(items.map((it) => [it.id, it]));
  {
    const kept = order.current.filter((id) => byId.has(id));
    const fresh = items.filter((it) => !kept.includes(it.id));
    for (const it of fresh) {
      const at = kept.findIndex((id) => RANK[byId.get(id)!.kind] > RANK[it.kind]);
      if (at < 0) kept.push(it.id);
      else kept.splice(at, 0, it.id);
    }
    order.current = kept;
  }
  const ordered = order.current.map((id) => byId.get(id)!);
  const visible = ordered.slice(0, Math.max(0, limit));
  const extra = ordered.slice(Math.max(0, limit));

  const counts = { "needs-you": 0, failed: 0, done: 0 } as Record<AwayKind, number>;
  for (const it of items) counts[it.kind]++;
  const total = items.length;
  const sinceMs = toMs(since);
  const when = timeStyle === "clock" ? L.since(clock(sinceMs)) : duration(now - sinceMs);
  const countWords = [counts["needs-you"] ? L.needsYou(counts["needs-you"]) : "", counts.failed ? L.failed(counts.failed) : "", counts.done ? L.done(counts.done) : ""].filter(Boolean);
  const leadKind: AwayKind = counts["needs-you"] ? "needs-you" : counts.failed ? "failed" : "done";
  const stateWord = (k: AwayKind) => (k === "needs-you" ? L.stateNeedsYou : k === "failed" ? L.stateFailed : L.stateDone);

  const cardSettled = useSettled(open, 340);
  const extraSettled = useSettled(expanded, 400);

  const setCollapsed = useCallback(
    (next: boolean) => {
      if (!controlled) setCollapsedState(next);
      onCollapsedChange?.(next);
    },
    [controlled, onCollapsedChange],
  );

  // A polite line when an item changes: "Ingest pipeline: done. 1 needs you"
  const prevKinds = useRef<Map<string, AwayKind> | null>(null);
  useEffect(() => {
    const prev = prevKinds.current;
    const next = new Map(items.map((it) => [it.id, it.kind]));
    prevKinds.current = next;
    if (!prev) return;
    const changed = items.filter((it) => prev.has(it.id) && prev.get(it.id) !== it.kind);
    if (!changed.length) return;
    const tail = counts["needs-you"] ? L.needsYou(counts["needs-you"]) : counts.failed ? L.failed(counts.failed) : L.done(counts.done);
    setAnnounce(changed.map((it) => `${it.title}: ${stateWord(it.kind)}.`).join(" ") + ` ${tail}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const actions = () => [...(cardRef.current?.querySelectorAll<HTMLButtonElement>(".ui-awc__act") ?? [])].filter((b) => !b.closest("[inert]"));

  // Focus never drops to the page: folding from outside, a row losing its button, a focused button going away.
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    const p = pendingFocus.current;
    pendingFocus.current = null;
    if (wasOpen.current && !open) {
      if (p === "divider" || (active && cardRef.current?.contains(active))) dividerRef.current?.focus();
    } else if (!wasOpen.current && open && p === "return") {
      const list = actions();
      const back = list.find((b) => b.dataset.id === lastActId.current) ?? list[0] ?? gotItRef.current;
      back?.focus();
    } else if (p && typeof p === "object") {
      const rows = cardRef.current?.querySelectorAll<HTMLElement>(".ui-awc__extra .ui-awc__row");
      const btn = rows ? [...rows].map((r) => r.querySelector<HTMLButtonElement>(".ui-awc__act")).find(Boolean) : null;
      (btn ?? moreRef.current)?.focus();
    } else if (open) {
      const lost = lastFocusEl.current;
      if (lost && !lost.isConnected && (!active || active === document.body)) {
        const list = actions();
        const idx = lastActIdx.current;
        const next = list.find((b) => order.current.indexOf(b.dataset.id ?? "") >= idx) ?? list[list.length - 1];
        (next ?? gotItRef.current ?? dividerRef.current)?.focus();
      }
    }
    wasOpen.current = open;
  });

  const fold = (focusDivider: boolean) => {
    if (focusDivider) pendingFocus.current = "divider";
    setCollapsed(true);
  };

  const onGotIt = () => {
    onDismiss?.();
    fold(true);
  };

  const onDivider = () => {
    pendingFocus.current = "return";
    setCollapsed(false);
  };

  const onMore = () => {
    if (!expanded) pendingFocus.current = { firstOf: visible.length };
    setExpanded((v) => !v);
  };

  const onCardKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || !open) return;
    e.stopPropagation();
    e.preventDefault();
    fold(true);
  };

  const run = (it: AwayItem) => {
    if (busy.has(it.id)) return;
    const r = onAction?.(it.id, it);
    if (!isThenable(r)) return;
    setBusy((s) => new Set(s).add(it.id));
    const clear = () =>
      setBusy((s) => {
        const n = new Set(s);
        n.delete(it.id);
        return n;
      });
    r.then(clear, clear);
  };

  const row = (it: AwayItem) => {
    const label = it.action === false ? null : it.action ?? (it.kind === "needs-you" ? L.decide : it.kind === "failed" ? L.retry : L.open);
    const working = busy.has(it.id);
    return (
      <li key={it.id} className="ui-awc__row" data-kind={it.kind} data-row={it.id} data-detail={it.detail ? "" : undefined}>
        <span key={it.kind} className="ui-awc__mark">
          <Mark kind={it.kind} />
          <span className="ui-awc__sr">{stateWord(it.kind)}: </span>
        </span>
        <span className="ui-awc__text">
          <span className="ui-awc__name" dir="auto" title={it.title}>
            {it.title}
          </span>
          {it.detail && (
            <span key={it.detail} className="ui-awc__detail" dir="auto" title={it.detail}>
              {it.detail}
            </span>
          )}
        </span>
        {label != null && (
          <button
            type="button"
            className="ui-awc__act"
            data-kind={it.kind}
            data-id={it.id}
            aria-label={`${label}: ${it.title}`}
            aria-busy={working || undefined}
            aria-disabled={working || undefined}
            onClick={() => run(it)}
            onFocus={(e) => {
              lastActId.current = it.id;
              lastActIdx.current = order.current.indexOf(it.id);
              lastFocusEl.current = e.currentTarget;
            }}
          >
            <span className="ui-awc__act-label">{label}</span>
            {working && <span className="ui-awc__spin" aria-hidden="true" />}
          </button>
        )}
      </li>
    );
  };

  return (
    <section ref={rootRef} className={["ui-awc", className].filter(Boolean).join(" ")} aria-label={L.title}>
      <style href="ui-away-summary-clean" precedence="default">
        {css}
      </style>
      <span className="ui-awc__sr" role="status" aria-live="polite">
        {announce}
      </span>

      <div className="ui-awc__fold" data-open={collapsed ? "" : undefined} data-settled={collapsed ? "" : undefined}>
        <div className="ui-awc__fold-in" inert={!collapsed}>
          <div className="ui-awc__divider">
            <span className="ui-awc__rule" aria-hidden="true" />
            <button ref={dividerRef} type="button" className="ui-awc__divider-btn" aria-expanded={false} aria-controls={cardId} onClick={onDivider}>
              <span className="ui-awc__dot" data-kind={leadKind} aria-hidden="true" />
              <span className="ui-awc__divider-text" title={L.divider(when, total)}>
                {L.divider(when, total)}
              </span>
              {counts["needs-you"] > 0 && <span className="ui-awc__sr">, {L.needsYou(counts["needs-you"])}</span>}
              <Chevron />
            </button>
            <span className="ui-awc__rule" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="ui-awc__fold" data-open={open ? "" : undefined} data-settled={cardSettled ? "" : undefined}>
        <div className="ui-awc__fold-in" inert={!open}>
          <div ref={cardRef} id={cardId} className="ui-awc__card" onKeyDown={onCardKey}>
            <header className="ui-awc__head">
              <h3 className="ui-awc__title">
                {L.title}
                <span className="ui-awc__when">
                  <span aria-hidden="true"> · </span>
                  <span className="ui-awc__sr">, </span>
                  {when}
                </span>
              </h3>
              {countWords.length > 0 && (
                <p className="ui-awc__counts" aria-label={countWords.join(", ")}>
                  {(["needs-you", "failed", "done"] as AwayKind[])
                    .filter((k) => counts[k] > 0)
                    .map((k, i) => (
                      <span key={k} className="ui-awc__count" aria-hidden="true">
                        {i > 0 && <span className="ui-awc__sep">·</span>}
                        <span className="ui-awc__dot" data-kind={k} />
                        <span key={counts[k]} className="ui-awc__n">
                          {k === "needs-you" ? L.needsYou(counts[k]) : k === "failed" ? L.failed(counts[k]) : L.done(counts[k])}
                        </span>
                      </span>
                    ))}
                </p>
              )}
            </header>

            <div className="ui-awc__rows">
              <ul className="ui-awc__list">{visible.map(row)}</ul>
              {extra.length > 0 && (
                <div className="ui-awc__extra" data-open={expanded ? "" : undefined} data-settled={extraSettled ? "" : undefined}>
                  <div className="ui-awc__extra-in" inert={!expanded}>
                    <ul className="ui-awc__list">{extra.map(row)}</ul>
                  </div>
                </div>
              )}
            </div>

            <footer className="ui-awc__foot">
              {extra.length > 0 && (
                <button ref={moreRef} type="button" className="ui-awc__more" aria-expanded={expanded} onClick={onMore}>
                  {expanded ? L.showLess : L.showMore(extra.length)}
                  <Chevron />
                </button>
              )}
              <button ref={gotItRef} type="button" className="ui-awc__done-btn" aria-expanded={true} aria-controls={cardId} onClick={onGotIt}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
                </svg>
                {L.gotIt}
              </button>
            </footer>
          </div>
        </div>
      </div>
    </section>
  );
}

export default AwaySummary;

const css = /* css */ `
.ui-awc {
  --ui-awc-card: var(--aui-surface, #ffffff);
  --ui-awc-ink: var(--aui-ink, #000000);
  --ui-awc-name: color-mix(in srgb, var(--ui-awc-ink) 88%, transparent);
  --ui-awc-text: var(--aui-muted, rgba(0, 0, 0, 0.61));
  --ui-awc-faint: color-mix(in srgb, var(--ui-awc-text) 74%, transparent);
  --ui-awc-fainter: color-mix(in srgb, var(--ui-awc-text) 45%, transparent);
  --ui-awc-line: var(--aui-border, rgba(0, 0, 0, 0.06));
  --ui-awc-rule: color-mix(in srgb, var(--ui-awc-ink) 10%, transparent);
  --ui-awc-hover: var(--aui-subtle, rgba(0, 0, 0, 0.05));
  --ui-awc-row-hover: color-mix(in srgb, var(--ui-awc-ink) 3%, transparent);
  --ui-awc-shadow: var(--aui-shadow-card, 0 0 0 0.5px rgba(0, 0, 0, 0.06), 0 1px 1px -1px rgba(0, 0, 0, 0.1), 0 1px 2px rgba(0, 0, 0, 0.05));
  --ui-awc-focus: var(--aui-focus, rgba(0, 96, 226, 0.7));
  --ui-awc-needs: var(--ui-aw-needs, var(--aui-amber, #e8b000));
  --ui-awc-failed: var(--ui-aw-failed, var(--aui-red, #f04438));
  --ui-awc-done: var(--ui-aw-done, var(--aui-blue, #0190fe));
  --ui-awc-ease: cubic-bezier(0.32, 0.72, 0.24, 1);
  position: relative;
  display: block;
  font-family: var(--aui-font, Inter, InterVariable, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  font-size: 13px;
  line-height: 20px;
  color: var(--ui-awc-text);
  -webkit-font-smoothing: antialiased;
}
.ui-awc *, .ui-awc *::before, .ui-awc *::after { box-sizing: border-box; }
:where(.ui-awc) button { font: inherit; margin: 0; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.ui-awc button:focus-visible { outline: 2px solid var(--ui-awc-focus); outline-offset: 2px; }
:where(.ui-awc) :is(h3, p, ul) { margin: 0; padding: 0; }
:where(.ui-awc) ul { list-style: none; }
.ui-awc__sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; inset: 0 auto auto 0; }

/* The two folds slide their height between the divider and the card */
.ui-awc__fold {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 0.32s var(--ui-awc-ease), opacity 0.22s;
}
.ui-awc__fold[data-open] { grid-template-rows: 1fr; opacity: 1; }
.ui-awc__fold-in { min-height: 0; overflow: hidden; }
.ui-awc__fold[data-settled] > .ui-awc__fold-in { overflow: visible; }

/* Divider */
.ui-awc__divider { display: flex; align-items: center; gap: 8px; height: 28px; }
.ui-awc__rule { flex: 1; min-width: 8px; height: 0.5px; background: var(--ui-awc-rule); }
.ui-awc__divider-btn {
  display: flex; align-items: center; gap: 6px; min-width: 0; height: 28px; padding: 0 8px 0 10px;
  border-radius: var(--aui-radius-sm, 6px); color: var(--ui-awc-faint); font-size: 12px; line-height: 16px;
  transition: background-color 0.14s, color 0.14s;
}
.ui-awc__divider-btn:hover { background: var(--ui-awc-hover); color: var(--ui-awc-name); }
.ui-awc__divider-btn svg { flex: none; color: var(--ui-awc-fainter); }
.ui-awc__divider-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ui-awc__dot { flex: none; display: block; width: 6px; height: 6px; border-radius: 50%; background: var(--ui-awc-done); }
.ui-awc__dot[data-kind="needs-you"] { background: var(--ui-awc-needs); }
.ui-awc__dot[data-kind="failed"] { background: var(--ui-awc-failed); }

/* Card */
.ui-awc__card {
  display: grid;
  background: var(--ui-awc-card);
  border-radius: var(--aui-radius-lg, 12px);
  box-shadow: var(--ui-awc-shadow);
}
.ui-awc__head {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px;
  padding: 10px 14px 9px; border-bottom: 1px solid var(--ui-awc-line);
}
.ui-awc__title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 20px; font-weight: 500; color: var(--ui-awc-ink); }
.ui-awc__when { font-weight: 400; color: var(--ui-awc-faint); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ui-awc__counts { display: flex; align-items: center; gap: 6px; font-size: 12px; line-height: 16px; color: var(--ui-awc-faint); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ui-awc__count { display: flex; align-items: center; gap: 6px; }
.ui-awc__sep { color: var(--ui-awc-fainter); }
.ui-awc__n { display: block; animation: ui-awc-tick 0.32s var(--ui-awc-ease) both; }

.ui-awc__rows { padding: 4px; }
.ui-awc__list { display: grid; }
.ui-awc__row {
  display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; align-items: center; column-gap: 10px;
  min-height: 48px; padding: 6px 8px 6px 10px; border-radius: var(--aui-radius, 8px);
  transition: background-color 0.14s;
}
.ui-awc__row:hover { background: var(--ui-awc-row-hover); }
.ui-awc__mark { position: relative; display: grid; width: 14px; height: 14px; animation: ui-awc-pop 0.36s var(--ui-awc-ease) both; }
.ui-awc__row[data-detail] .ui-awc__mark { align-self: start; margin-top: 3px; }
.ui-awc__mark svg { display: block; overflow: visible; }
.ui-awc__halo { transform-box: fill-box; transform-origin: center; opacity: 0; animation: ui-awc-breathe 2.4s ease-out infinite; }
.ui-awc__tick { stroke-dasharray: 1; animation: ui-awc-draw 0.36s ease-out 0.12s both; }
.ui-awc__text { display: grid; min-width: 0; }
.ui-awc__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--ui-awc-name); }
.ui-awc__detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 16px; color: var(--ui-awc-faint); animation: ui-awc-fade 0.32s both; }

.ui-awc__act {
  position: relative; display: grid; place-items: center; min-width: 56px; height: 26px; padding: 0 10px;
  border-radius: var(--aui-radius-sm, 6px); font-size: 12px; line-height: 16px; font-weight: 500; white-space: nowrap;
  color: var(--ui-awc-text);
  transition: background-color 0.14s, color 0.14s, box-shadow 0.14s;
}
.ui-awc__act:hover { background: var(--ui-awc-hover); color: var(--ui-awc-name); }
.ui-awc__act[data-kind="needs-you"] { background: var(--ui-awc-card); color: var(--ui-awc-name); box-shadow: var(--ui-awc-shadow); }
.ui-awc__act[data-kind="needs-you"]:hover { background: color-mix(in srgb, var(--ui-awc-ink) 2.4%, var(--ui-awc-card)); }
.ui-awc__act[aria-disabled="true"] { cursor: default; }
.ui-awc__act[aria-disabled="true"]:hover { background: transparent; color: var(--ui-awc-text); }
.ui-awc__act[data-kind="needs-you"][aria-disabled="true"]:hover { background: var(--ui-awc-card); color: var(--ui-awc-name); }
.ui-awc__act-label { overflow: hidden; }
.ui-awc__act[aria-busy="true"] .ui-awc__act-label { opacity: 0; }
.ui-awc__spin {
  position: absolute; top: 50%; left: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%;
  border: 1.5px solid var(--ui-awc-hover); border-top-color: var(--ui-awc-faint);
  animation: ui-awc-spin 0.7s linear infinite;
}

.ui-awc__extra { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 0.38s var(--ui-awc-ease), opacity 0.26s; }
.ui-awc__extra[data-open] { grid-template-rows: 1fr; opacity: 1; }
.ui-awc__extra-in { min-height: 0; overflow: hidden; }
.ui-awc__extra[data-settled] > .ui-awc__extra-in { overflow: visible; }

.ui-awc__foot { display: flex; align-items: center; gap: 4px; padding: 4px 6px 6px; border-top: 1px solid var(--ui-awc-line); }
.ui-awc__more, .ui-awc__done-btn {
  display: flex; align-items: center; height: 28px; border-radius: var(--aui-radius-sm, 6px);
  font-size: 12px; line-height: 16px; font-weight: 500; white-space: nowrap; color: var(--ui-awc-text);
  transition: background-color 0.14s, color 0.14s;
}
.ui-awc__more { gap: 4px; padding: 0 8px; }
.ui-awc__more svg { color: var(--ui-awc-fainter); transition: transform 0.32s var(--ui-awc-ease); }
.ui-awc__more[aria-expanded="true"] svg { transform: rotate(180deg); }
.ui-awc__done-btn { gap: 6px; padding: 0 10px 0 8px; margin-left: auto; }
.ui-awc__done-btn svg { color: var(--ui-awc-faint); }
.ui-awc__more:hover, .ui-awc__done-btn:hover { background: var(--ui-awc-hover); color: var(--ui-awc-name); }
.ui-awc__more svg, .ui-awc__done-btn svg { display: block; flex: none; }

@keyframes ui-awc-tick { from { transform: translateY(4px); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes ui-awc-pop { 0% { transform: scale(0.4); opacity: 0; } 60% { transform: scale(1.12); } 100% { transform: none; opacity: 1; } }
@keyframes ui-awc-breathe { 0% { transform: scale(1); opacity: 0.35; } 70%, 100% { transform: scale(1.6); opacity: 0; } }
@keyframes ui-awc-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes ui-awc-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes ui-awc-spin { to { transform: rotate(360deg); } }

@media (prefers-reduced-motion: reduce) {
  .ui-awc *, .ui-awc *::before, .ui-awc *::after { animation: none !important; transition: none !important; }
  .ui-awc__halo { opacity: 0; }
  .ui-awc__spin { border-color: var(--ui-awc-faint); border-right-color: var(--ui-awc-hover); }
}
`;
