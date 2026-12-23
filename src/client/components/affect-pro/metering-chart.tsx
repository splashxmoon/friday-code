// Metering Chart (affectUI Pro, rebuilt by hand from its public docs and preview; no Pro source fetched): usage per day as soft
// rounded bars on a quiet axis, blue at one end of the range and violet at the other, today solid and still counting under a Live
// badge, and a card beside the bar pointed at that says what the day was made of, each part with its mark, a share bar and its
// percent (Arun, 2026-12-22: the Models page drawings). One focusable stop: arrows walk the days, Home and End jump, Esc closes.
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

export type MeterPart = { id: string; label: string; value: number; mark?: ReactNode };
export type MeterDay = { key: string; /** "Dec 4", on the axis. */ label: string; /** "Fri, Dec 4", on the card. */ long: string; parts: MeterPart[] };
export type MeterTotal = { label: string; value: ReactNode; title?: string };

/** A round top for the axis: 1, 2 or 5 times a power of ten, at or over the peak. */
function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

/** Whole percents that add up to a hundred: the largest remainders take what rounding down left over. */
function wholePercents(values: number[]): number[] {
  const all = values.reduce((n, v) => n + v, 0);
  if (!all) return values.map(() => 0);
  const raw = values.map((v) => (v / all) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((n, v) => n + v, 0);
  raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => left-- > 0 && out[i]!++);
  return out;
}

export function MeteringChart({ badge, live, totals, days, format, height = 150, every = 1, aria, emptyText }: { badge?: ReactNode; live?: boolean; totals?: MeterTotal[]; days: MeterDay[]; format: (n: number) => string; height?: number; /** A date every so many days, counted back from today. */ every?: number; aria: string; emptyText: ReactNode }) {
  const sum = (d: MeterDay) => d.parts.reduce((n, p) => n + p.value, 0);
  const peak = Math.max(0, ...days.map(sum));
  const top = niceMax(peak);
  const [at, setAt] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const tagId = useId();
  // A new range is new bars: point at nothing left over from the old one.
  useEffect(() => setAt((a) => (a !== null && a >= days.length ? null : a)), [days.length]);

  const last = days.length - 1;
  const onKey = (e: KeyboardEvent) => {
    const go = (i: number) => (e.preventDefault(), setAt(Math.max(0, Math.min(last, i))));
    if (e.key === "ArrowRight") go(at === null ? last : at + 1);
    else if (e.key === "ArrowLeft") go(at === null ? last : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(last);
    else if (e.key === "Escape") setAt(null);
  };
  const day = at !== null ? days[at] : undefined;
  const parts = day ? [...day.parts].filter((p) => p.value > 0).sort((a, b) => b.value - a.value) : [];
  const pcts = wholePercents(parts.map((p) => p.value));
  // The card sits before its bar while there is room there, else after it.
  const mid = at !== null && days.length ? (at + 0.5) / days.length : 0;
  const after = mid < 0.5;

  return (
    <div className="ui-mc">
      <style href="ui-metering-chart-clean" precedence="default">
        {css}
      </style>
      {totals && totals.length > 0 && (
        <div className="ui-mc-top">
          {live && badge}
          <dl className="ui-mc-totals">
            {totals.map((t) => (
              <div key={t.label} title={t.title}>
                <dt>{t.label}</dt>
                <dd>{t.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {peak === 0 ? (
        <div className="ui-mc-empty" style={{ minHeight: height }}>
          {emptyText}
        </div>
      ) : (
        <>
          <div
            ref={plot}
            className="ui-mc-plot"
            style={{ height }}
            tabIndex={0}
            role="img"
            aria-label={aria}
            aria-describedby={day ? tagId : undefined}
            onKeyDown={onKey}
            onMouseLeave={() => setAt(null)}
            onBlur={() => setAt(null)}
          >
            {[top, top / 2, 0].map((v, i) => (
              <i key={i} className="ui-mc-grid" style={{ top: `${i * 50}%` }} aria-hidden>
                <span>{v ? format(v) : "0"}</span>
              </i>
            ))}
            <div className="ui-mc-bars" data-many={days.length > 45 || undefined}>
              {days.map((d, i) => (
                <div key={d.key} className="ui-mc-col" data-on={at === i ? "" : undefined} onMouseEnter={() => setAt(i)}>
                  {sum(d) > 0 && <i className="ui-mc-bar" data-live={live && i === last ? "" : undefined} style={{ height: `${(sum(d) / top) * 100}%`, "--m": `${Math.round((i / Math.max(1, last)) * 100)}%` } as CSSProperties} />}
                </div>
              ))}
            </div>
            {day && (
              <div id={tagId} className="ui-mc-tag" role="status" style={after ? { left: `calc(${((at! + 1) / days.length) * 100}% + 10px)` } : { right: `calc(${(1 - at! / days.length) * 100}% + 10px)` }}>
                <div className="ui-mc-tag-head">
                  <b>{at === last ? "Today" : day.long}</b>
                  <b>{format(sum(day))}</b>
                </div>
                {parts.length ? (
                  parts.map((p, i) => (
                    <div key={p.id} className="ui-mc-tag-row">
                      <span className="ui-mc-tag-mark">{p.mark}</span>
                      <span className="ui-mc-tag-name">{p.label}</span>
                      <span className="ui-mc-tag-share" aria-hidden>
                        <i style={{ width: `${pcts[i]}%` }} />
                      </span>
                      <em>{pcts[i] || "<1"}%</em>
                    </div>
                  ))
                ) : (
                  <span className="ui-mc-tag-none">Nothing that day</span>
                )}
              </div>
            )}
          </div>
          <div className="ui-mc-ticks" aria-hidden>
            {days.map((d, i) =>
              // The date beside Today would run into it: a week's step always leaves room, a shorter one may not.
              i === last ? (
                <span key={d.key} style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>
                  Today
                </span>
              ) : (last - i) % every === 0 ? (
                <span key={d.key} data-half={((last - i) / every) % 2 === 1 || undefined} style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>
                  {d.label}
                </span>
              ) : null,
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** The Live badge: a dot and the word, in the accent. */
export function LiveBadge({ children = "Live", title }: { children?: ReactNode; title?: string }) {
  return (
    <span className="ui-mc-live" title={title}>
      <i aria-hidden />
      {children}
    </span>
  );
}

const css = /* css */ `
.ui-mc { min-width: 0; font-variant-numeric: tabular-nums; --bar0: #7ea3ff; --bar1: #b9a3ff; --bar-now: var(--mdp-blue, var(--acc)); }
.dark .ui-mc { --bar0: #5b8cff; --bar1: #a58bff; }
.ui-mc-top { display: flex; align-items: center; gap: 12px 24px; flex-wrap: wrap; min-height: 22px; margin-bottom: 18px; }
.ui-mc-live { display: inline-flex; align-items: center; gap: 5px; height: 20px; padding: 0 7px; border-radius: 6px; color: var(--mdp-blue, var(--acc-text)); background: var(--mdp-blue-soft, var(--acc-soft)); font-size: 12px; font-weight: 500; }
.ui-mc-live i { position: relative; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.ui-mc-live i::after { content: ""; position: absolute; inset: -3px; border-radius: 50%; background: currentColor; opacity: 0; animation: ui-mc-pulse 1.8s ease-out infinite; }
.ui-mc-totals { margin: 0; display: flex; flex-wrap: wrap; gap: 6px 24px; }
.ui-mc-totals div { display: flex; align-items: baseline; gap: 7px; white-space: nowrap; }
.ui-mc-totals dt { color: var(--text-muted); font-size: 13px; }
.ui-mc-totals dd { margin: 0; color: var(--ink); font-size: 16px; font-weight: 600; }
.ui-mc-empty { display: grid; place-items: center; color: var(--text-muted); font-size: 13px; }
.ui-mc-plot { position: relative; margin-left: 38px; outline: none; border-radius: 4px; }
.ui-mc-plot:focus-visible { box-shadow: 0 0 0 2px var(--card), 0 0 0 4px var(--border-focus, var(--acc)); }
.ui-mc-grid { position: absolute; left: 0; right: 0; height: 0; border-top: 1px dashed var(--border); pointer-events: none; }
.ui-mc-grid:nth-of-type(3) { border-top-style: solid; }
.ui-mc-grid span { position: absolute; right: 100%; margin-right: 10px; top: -8px; color: var(--text-muted); font-size: 11.5px; font-style: normal; line-height: 15px; white-space: nowrap; }
.ui-mc-bars { position: absolute; inset: 0; display: flex; align-items: flex-end; padding: 0 4px; }
.ui-mc-col { flex: 1; min-width: 0; height: 100%; display: flex; align-items: flex-end; justify-content: center; padding: 0 min(4.5px, 12%); }
.ui-mc-bars[data-many] .ui-mc-col { padding: 0 1.5px; }
.ui-mc-bar { width: 100%; max-width: 64px; min-height: 3px; border-radius: 5px 5px 2px 2px; opacity: .62; transition: height .5s cubic-bezier(.2,.7,.2,1), opacity .12s;
  background: linear-gradient(color-mix(in srgb, var(--bar1) var(--m), var(--bar0)), color-mix(in srgb, color-mix(in srgb, var(--bar1) var(--m), var(--bar0)) 38%, var(--card))); }
.ui-mc-bars[data-many] .ui-mc-bar { border-radius: 3px 3px 1px 1px; }
.ui-mc-col[data-on] .ui-mc-bar { opacity: 1; }
.ui-mc-bar[data-live] { opacity: 1; background: var(--bar-now); }
.ui-mc-ticks { position: relative; height: 18px; margin: 9px 4px 0 42px; color: var(--text-muted); font-size: 11.5px; line-height: 18px; }
.ui-mc-ticks span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
.ui-mc-tag { position: absolute; z-index: 5; top: -14px; width: 236px; padding: 9px 12px; border-radius: 11px; background: var(--card-2); box-shadow: 0 0 0 1px var(--border-strong), var(--shadow-pop); pointer-events: none; animation: ui-mc-in .12s ease-out; }
:root:not(.dark) .ui-mc-tag { background: var(--card); }
.ui-mc-tag-head { display: flex; justify-content: space-between; gap: 12px; height: 22px; align-items: center; color: var(--ink); font-size: 12.5px; }
.ui-mc-tag-head b { font-weight: 600; }
.ui-mc-tag-row { display: grid; grid-template-columns: 16px minmax(0, 1fr) 44px 32px; gap: 6px; align-items: center; height: 22px; color: var(--ink-2); font-size: 12.5px; }
.ui-mc-tag-mark { display: grid; place-items: center start; }
.ui-mc-tag-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-mc-tag-share { height: 4px; border-radius: 9px; background: color-mix(in oklab, var(--ink) 9%, transparent); overflow: hidden; }
.ui-mc-tag-share i { display: block; height: 100%; min-width: 2px; border-radius: 9px; background: var(--ink-2); }
.ui-mc-tag-row em { color: var(--text-muted); font-style: normal; text-align: right; }
.ui-mc-tag-none { display: block; height: 22px; line-height: 22px; color: var(--text-muted); font-size: 12.5px; }
@container (max-width: 560px) { .ui-mc-ticks span[data-half] { display: none; } }
@keyframes ui-mc-pulse { 0% { transform: scale(.4); opacity: .4; } 100% { transform: scale(1.4); opacity: 0; } }
@keyframes ui-mc-in { from { opacity: 0; transform: translateY(2px); } }
@media (prefers-reduced-motion: reduce) { .ui-mc *, .ui-mc *::after { animation: none !important; transition: none !important; } }
`;
