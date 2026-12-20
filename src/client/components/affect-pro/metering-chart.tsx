// Metering Chart (affectUI Pro, rebuilt by hand from its public docs and preview, clean style; no Pro source fetched): usage per
// day as soft rounded bars on a quiet axis, totals that roll above them, today still counting under a running sheen with a Live
// badge, and a tag beside the bar pointed at that says what the day was made of, each part with its mark, a share bar and its
// percent. Here each day's bar is stacked by agent, in each tool's own colour (Arun, 2026-12-18: the Usage page in affectUI's
// components). One focusable stop: ← → walk the days, Home / End jump, Esc closes the tag.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type MeterPart = { id: string; label: string; value: number; /** A CSS colour, e.g. var(--tool-claude). */ color: string; mark?: ReactNode };
export type MeterDay = { key: string; /** "Dec 4" */ label: string; parts: MeterPart[] };
export type MeterTotal = { label: string; value: ReactNode; title?: string };

/** A round top for the axis: 1, 2 or 5 times a power of ten, at or over the peak. */
function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

export function MeteringChart({ title, label = "Usage per day", badge, live, period, totals, days, format, axisFormat = format, height = 188, every = 1, todayLabel = "Today", aria, emptyText = "No usage yet", legend }: { /** Each series once, under the chart, when there are two or more. */ legend?: { id: string; label: string; color: string }[]; title?: ReactNode; /** The card's name when it has no title. */ label?: string; /** Beside the title, e.g. "Live". */ badge?: ReactNode; /** Today is the last bar and still counting. */ live?: boolean; period?: ReactNode; totals?: MeterTotal[]; days: MeterDay[]; format: (n: number) => string; axisFormat?: (n: number) => string; height?: number; /** A label every this many days, counted back from today. */ every?: number; todayLabel?: string; aria: string; emptyText?: string }) {
  const sum = (d: MeterDay) => d.parts.reduce((n, p) => n + p.value, 0);
  const peak = Math.max(0, ...days.map(sum));
  const top = niceMax(peak);
  const [at, setAt] = useState<number | null>(null);
  const [shown, setShown] = useState(false);
  const plot = useRef<HTMLDivElement>(null);
  const tagId = useId();
  useEffect(() => {
    const r = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(r);
  }, []);
  // A new range is new bars: point at nothing left over from the old one.
  useEffect(() => setAt((a) => (a !== null && a >= days.length ? null : a)), [days.length]);

  const onKey = (e: KeyboardEvent) => {
    const last = days.length - 1;
    const go = (i: number) => (e.preventDefault(), setAt(Math.max(0, Math.min(last, i))));
    if (e.key === "ArrowRight") go(at === null ? last : at + 1);
    else if (e.key === "ArrowLeft") go(at === null ? last : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(last);
    else if (e.key === "Escape") setAt(null);
  };
  const day = at !== null ? days[at] : undefined;
  const dayTotal = day ? sum(day) : 0;
  // The day's parts, largest first, as whole percents that add up to a hundred.
  const parts = day ? [...day.parts].filter((p) => p.value > 0).sort((a, b) => b.value - a.value) : [];
  const pcts = (() => {
    if (!dayTotal) return parts.map(() => 0);
    const raw = parts.map((p) => (p.value / dayTotal) * 100);
    const out = raw.map(Math.floor);
    let left = 100 - out.reduce((n, v) => n + v, 0);
    raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => left-- > 0 && out[i]!++);
    return out;
  })();
  // The tag sits beside its bar, on whichever side has the room.
  const frac = at !== null && days.length ? (at + 0.5) / days.length : 0;
  const right = frac < 0.6;

  return (
    <section className="ui-mc" aria-label={typeof title === "string" ? title : label}>
      <style href="ui-metering-chart-clean" precedence="default">
        {css}
      </style>
      <header className="ui-mc-head">
        {title && <h3 className="ui-mc-title">{title}</h3>}
        {live && badge}
        {period && <span className="ui-mc-period num">{period}</span>}
      </header>
      {totals && totals.length > 0 && (
        <dl className="ui-mc-totals">
          {totals.map((t) => (
            <div key={t.label} title={t.title}>
              <dt>{t.label}</dt>
              <dd className="num">{t.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {peak === 0 ? (
        <p className="ui-mc-empty" style={{ height }}>
          {emptyText}
        </p>
      ) : (
        <div className="ui-mc-frame">
          <div className="ui-mc-axis num" aria-hidden style={{ height }}>
            {[top, top / 2, 0].map((v) => (
              <span key={v}>{axisFormat(v)}</span>
            ))}
          </div>
          <div className="ui-mc-body">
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
              data-pointing={at !== null ? "" : undefined}
            >
              <i className="ui-mc-grid" style={{ top: 0 }} aria-hidden />
              <i className="ui-mc-grid" style={{ top: "50%" }} aria-hidden />
              {days.map((d, i) => {
                const all = sum(d);
                const isToday = i === days.length - 1;
                return (
                  <div key={d.key} className="ui-mc-col" data-on={at === i ? "" : undefined} onMouseEnter={() => setAt(i)}>
                    <div className="ui-mc-bar" data-live={live && isToday ? "" : undefined} style={{ height: `${(all / top) * 100}%`, transform: shown ? undefined : "scaleY(0)", transitionDelay: shown ? `${Math.min(i, 40) * 14}ms` : undefined }}>
                      {/* Top to bottom; the first part sits on the baseline. */}
                      {[...d.parts].reverse().map((p) => (p.value > 0 ? <i key={p.id} style={{ flexGrow: p.value, background: p.color }} /> : null))}
                    </div>
                  </div>
                );
              })}
              {day && (
                <div id={tagId} className="ui-mc-tag" role="status" aria-live="polite" style={right ? { left: `calc(${frac * 100}% + 14px)` } : { right: `calc(${(1 - frac) * 100}% + 14px)` }}>
                  <div className="ui-mc-tag-head">
                    <b className="num">{format(dayTotal)}</b>
                    <span>{at === days.length - 1 ? todayLabel : day.label}</span>
                  </div>
                  {parts.length ? (
                    parts.map((p, i) => (
                      <div key={p.id} className="ui-mc-tag-row">
                        <span className="ui-mc-tag-mark">{p.mark ?? <i style={{ background: p.color }} />}</span>
                        <span className="ui-mc-tag-name">{p.label}</span>
                        <span className="ui-mc-tag-share" aria-hidden>
                          <i style={{ width: `${pcts[i]}%`, background: p.color }} />
                        </span>
                        <span className="ui-mc-tag-n num">{pcts[i]}%</span>
                        <span className="ui-mc-tag-v num">{format(p.value)}</span>
                      </div>
                    ))
                  ) : (
                    <span className="ui-mc-tag-none">Nothing that day</span>
                  )}
                </div>
              )}
            </div>
            <div className="ui-mc-ticks num" aria-hidden>
              {days.map((d, i) => (
                <span key={d.key}>{(days.length - 1 - i) % every === 0 ? (i === days.length - 1 ? todayLabel : d.label) : ""}</span>
              ))}
            </div>
            {legend && legend.length > 1 && (
              <ul className="ui-mc-legend">
                {legend.map((l) => (
                  <li key={l.id}>
                    <i style={{ background: l.color }} aria-hidden />
                    {l.label}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** The Live badge: a turning ring and the word, in the accent. */
export function LiveBadge({ children = "Live", title }: { children?: ReactNode; title?: string }) {
  return (
    <span className="ui-mc-live" title={title}>
      <i aria-hidden />
      {children}
    </span>
  );
}

const css = /* css */ `
.ui-mc { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 16px 18px 12px; border-radius: var(--r-xl, 14px); background: var(--card); box-shadow: inset 0 0 0 var(--hair, 1px) var(--border), 0 1px 2px color-mix(in oklab, var(--ink) 4%, transparent); }
.ui-mc .num { font-variant-numeric: tabular-nums; }
.ui-mc-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ui-mc-title { margin: 0; color: var(--ink); font-size: 14px; font-weight: 600; }
.ui-mc-period { margin-left: auto; color: var(--text-muted); font-size: 12px; white-space: nowrap; }
.ui-mc-live { display: inline-flex; align-items: center; gap: 6px; padding: 0 7px 0 6px; border-radius: var(--r-sm, 6px); color: var(--acc-text, var(--acc)); background: color-mix(in oklab, var(--acc) 12%, transparent); font-size: 12px; font-weight: 500; line-height: 20px; }
.ui-mc-live i { position: relative; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.ui-mc-live i::after { content: ""; position: absolute; inset: -3px; border-radius: 50%; background: currentColor; opacity: .35; animation: ui-mc-pulse 1.8s var(--ease-out, ease-out) infinite; }
.ui-mc-totals { margin: -4px 0 0; display: flex; flex-wrap: wrap; gap: 6px 22px; }
.ui-mc-totals div { display: flex; align-items: baseline; gap: 7px; white-space: nowrap; }
.ui-mc-totals dt { color: var(--text-muted); font-size: 12px; }
.ui-mc-totals dd { margin: 0; display: inline-flex; align-items: baseline; gap: 6px; color: var(--ink); font-size: 16px; font-weight: 600; letter-spacing: -.01em; }
.ui-mc-change { color: var(--text-muted); font-size: 12px; font-weight: 500; letter-spacing: 0; }
.ui-mc-empty { margin: 0; display: grid; place-items: center; color: var(--text-muted); font-size: 13px; }
.ui-mc-frame { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; }
.ui-mc-axis { display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; min-width: 28px; color: var(--faint, var(--text-muted)); font-size: 11px; line-height: 1; transform: translateY(-1px); }
.ui-mc-axis span { height: 0; display: flex; align-items: center; }
.ui-mc-body { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.ui-mc-plot { position: relative; display: flex; align-items: flex-end; gap: clamp(2px, .5vw, 6px); border-bottom: var(--hair, 1px) solid var(--border); outline: none; border-radius: 2px; }
.ui-mc-plot:focus-visible { box-shadow: 0 0 0 2px var(--card), 0 0 0 4px var(--border-focus, var(--acc)); }
.ui-mc-grid { position: absolute; left: 0; right: 0; height: 0; border-top: 1px dashed color-mix(in oklab, var(--ink) 10%, transparent); pointer-events: none; }
.ui-mc-col { position: relative; z-index: 1; flex: 1; min-width: 0; height: 100%; display: flex; align-items: flex-end; justify-content: center; }
.ui-mc-bar { position: relative; display: flex; flex-direction: column; gap: 2px; width: 100%; max-width: 22px; min-height: 3px; border-radius: 5px 5px 1px 1px; overflow: hidden; transform-origin: bottom; transition: height .6s var(--ease-out, cubic-bezier(.2,.7,.2,1)), transform .7s var(--ease-out, cubic-bezier(.2,.7,.2,1)), opacity .2s; }
.ui-mc-bar i { flex-basis: 0; min-height: 2px; }
.ui-mc-plot[data-pointing] .ui-mc-col:not([data-on]) .ui-mc-bar { opacity: .38; }
.ui-mc-bar[data-live]::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 0 30%, color-mix(in oklab, white 45%, transparent) 50%, transparent 70% 100%); background-size: 100% 260%; animation: ui-mc-sheen 2.4s ease-in-out infinite; mix-blend-mode: soft-light; }
.ui-mc-bar[data-live] { box-shadow: 0 0 0 1.5px var(--card), 0 0 0 3px color-mix(in oklab, var(--acc) 55%, transparent); }
.ui-mc-ticks { display: flex; gap: clamp(2px, .5vw, 6px); color: var(--faint, var(--text-muted)); font-size: 11px; line-height: 14px; }
.ui-mc-ticks span { flex: 1; min-width: 0; display: flex; justify-content: center; white-space: nowrap; overflow: visible; }
.ui-mc-ticks span:last-child { justify-content: flex-end; color: var(--ink-2, var(--ink)); }
.ui-mc-legend { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--text-muted); font-size: 12px; }
.ui-mc-legend li { display: inline-flex; align-items: center; gap: 6px; }
.ui-mc-legend i { width: 8px; height: 8px; border-radius: 2px; }
.ui-mc-tag { position: absolute; top: 4px; z-index: 5; display: flex; flex-direction: column; gap: 6px; min-width: 248px; padding: 9px 11px; border-radius: var(--r-md, 9px); background: var(--card); box-shadow: inset 0 0 0 var(--hair, 1px) var(--border-strong), 0 8px 24px color-mix(in oklab, black 14%, transparent); pointer-events: none; animation: ui-mc-in .14s var(--ease-out, ease-out); }
.ui-mc-tag-head { display: flex; align-items: baseline; gap: 7px; padding-bottom: 6px; border-bottom: var(--hair, 1px) solid var(--border); font-size: 12px; color: var(--text-muted); }
.ui-mc-tag-head b { color: var(--ink); font-size: 14px; font-weight: 600; }
.ui-mc-tag-row { display: grid; grid-template-columns: 16px minmax(0, 1fr) 40px 30px 44px; align-items: center; gap: 7px; font-size: 12px; color: var(--ink-2, var(--ink)); }
.ui-mc-tag-mark { display: grid; place-items: center; }
.ui-mc-tag-mark > i { width: 8px; height: 8px; border-radius: 2px; }
.ui-mc-tag-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-mc-tag-share { position: relative; height: 4px; border-radius: 99px; background: color-mix(in oklab, var(--ink) 9%, transparent); overflow: hidden; }
.ui-mc-tag-share i { position: absolute; inset: 0 auto 0 0; border-radius: inherit; transition: width .25s var(--ease-out, ease-out); }
.ui-mc-tag-n { color: var(--ink); font-weight: 500; text-align: right; }
.ui-mc-tag-v { color: var(--text-muted); text-align: right; }
.ui-mc-tag-none { color: var(--text-muted); font-size: 12px; }
@keyframes ui-mc-pulse { from { transform: scale(.4); opacity: .5; } to { transform: scale(1.6); opacity: 0; } }
@keyframes ui-mc-sheen { from { background-position: 0 100%; } to { background-position: 0 -160%; } }
@keyframes ui-mc-in { from { opacity: 0; transform: translateY(2px); } }
@media (prefers-reduced-motion: reduce) { .ui-mc *, .ui-mc *::before, .ui-mc *::after { animation: none !important; transition: none !important; } }
`;
