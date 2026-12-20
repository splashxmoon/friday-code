// Usage Meter (affectUI Pro, rebuilt by hand from its public docs and preview, clean style; no Pro source fetched): a plan's usage
// as one card. The name and plan with when it resets, the figure it will meet first as a headline, one meter that fills on first
// view, a strip of days with its average, the plan's other limits as thin meters in a grid (an amber dot once one runs warm), and
// a quiet footer. The Usage page's tool cards (Arun, 2026-12-18: "go all out with affectUI components… same with the usage page").
import { useEffect, useState, type ReactNode } from "react";

export type UmLevel = "ok" | "warm" | "hot";

/** The card: head, then whatever parts follow, the footer at the foot however tall its neighbours. */
export function UsageMeterCard({ label, title, badge, sub, children, footer, out, level }: { label: string; title: ReactNode; /** Top right: the share used, a state. */ badge?: ReactNode; /** Under the name: the plan, when it resets. */ sub?: ReactNode; children?: ReactNode; footer?: ReactNode; out?: boolean; level?: UmLevel }) {
  return (
    <section className="ui-um" aria-label={label} data-out={out ? "" : undefined} data-level={level}>
      <style href="ui-usage-meter-clean" precedence="default">
        {css}
      </style>
      <header className="ui-um-head">
        <div className="ui-um-title">{title}</div>
        {badge}
      </header>
      {sub && <p className="ui-um-sub">{sub}</p>}
      {children}
      {footer && <footer className="ui-um-foot">{footer}</footer>}
    </section>
  );
}

/** The share used, as the card's corner badge: tinted only once it runs warm. */
export function UmBadge({ children, level = "ok", title }: { children: ReactNode; level?: UmLevel; title?: string }) {
  return (
    <span className="ui-um-badge num" data-level={level} title={title}>
      {children}
    </span>
  );
}

/** The headline: what's left, what it is of. */
export function UmHero({ value, unit, level = "ok" }: { value: ReactNode; unit: ReactNode; level?: UmLevel }) {
  return (
    <p className="ui-um-hero">
      <span className="ui-um-big num" data-level={level}>
        {value}
      </span>
      <span className="ui-um-unit">{unit}</span>
    </p>
  );
}

/** Mounted once, then true: what fills from nothing on first view eases to its width. */
function useShown() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(r);
  }, []);
  return shown;
}

/** One meter, 0 to 100, with where the pace ends as a tick. */
export function UmMeter({ value, tick, level = "ok", label, text, thin }: { value: number; tick?: number | null; level?: UmLevel; label: string; text: string; thin?: boolean }) {
  const shown = useShown();
  const v = Math.max(0, Math.min(100, value));
  return (
    <span className={thin ? "ui-um-meter thin" : "ui-um-meter"} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-valuetext={text} title={text}>
      <i className="ui-um-fill" data-level={level} style={{ width: shown ? `${v}%` : 0 }} />
      {tick != null && <i className="ui-um-tick" style={{ left: `${Math.min(100, tick)}%` }} aria-hidden />}
    </span>
  );
}

/** A line under the meter: the pace, said. */
export function UmNote({ children, level }: { children: ReactNode; level?: UmLevel }) {
  return (
    <p className="ui-um-note" data-level={level}>
      {children}
    </p>
  );
}

/** The strip of days: each day's highest with its name under it, today in ink, a day it ran out in red; unread days a flat stub. */
export function UmDays({ label, aside, days, aria }: { label: string; aside?: ReactNode; days: { key: string; /** "Mon" */ name: string; value: number | null; title: string; today?: boolean; hot?: boolean }[]; aria: string }) {
  const shown = useShown();
  return (
    <div className="ui-um-days">
      <div className="ui-um-days-head">
        <span>{label}</span>
        {aside && <span className="num">{aside}</span>}
      </div>
      <div className="ui-um-days-cols" role="img" aria-label={aria}>
        {days.map((d, i) => (
          <span key={d.key} className="ui-um-day" title={d.title} data-today={d.today ? "" : undefined}>
            <span className="ui-um-day-plot">
              <i data-hot={d.hot ? "" : undefined} data-none={d.value === null ? "" : undefined} style={{ height: d.value === null ? undefined : `${shown ? Math.max(8, d.value) : 8}%`, transitionDelay: `${i * 30}ms` }} />
            </span>
            <span className="ui-um-day-name" aria-hidden>
              {d.name}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** The plan's other limits, as thin meters in a grid. */
export function UmLimits({ items }: { items: { key: string; label: string; value: number; level: UmLevel; when?: string; text: string }[] }) {
  if (!items.length) return null;
  return (
    <ul className="ui-um-limits">
      {items.map((x) => (
        <li key={x.key} title={x.text}>
          <span className="ui-um-limit-label">
            <span className="ui-um-limit-name">{x.label}</span>
            {x.level !== "ok" && <i className="ui-um-dot" data-level={x.level} aria-hidden />}
          </span>
          <span className="ui-um-limit-n num">
            <b data-level={x.level}>{Math.round(x.value)}%</b>
            {x.when && <span> · {x.when}</span>}
          </span>
          <UmMeter value={x.value} level={x.level} label={`${x.label} used`} text={x.text} thin />
        </li>
      ))}
    </ul>
  );
}

const css = /* css */ `
.ui-um { container-type: inline-size; display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 16px 16px 12px; border-radius: var(--r-xl, 14px); background: var(--card); box-shadow: inset 0 0 0 var(--hair, 1px) var(--border), 0 1px 2px color-mix(in oklab, var(--ink) 4%, transparent); }
.ui-um .num { font-variant-numeric: tabular-nums; }
.ui-um-head { display: flex; align-items: center; gap: 8px; min-width: 0; margin-bottom: -8px; }
.ui-um-title { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; font-size: 14px; color: var(--ink); }
.ui-um-title > svg { flex: none; }
.ui-um-title > b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; flex: 0 1 auto; }
.ui-um-badge { flex: none; padding: 0 6px; border-radius: var(--r-sm, 6px); font-size: 12px; font-weight: 500; line-height: 20px; color: var(--text-muted); background: color-mix(in oklab, var(--ink) 6%, transparent); }
.ui-um-badge[data-level="warm"] { color: var(--lvl-warn-text); background: color-mix(in oklab, var(--lvl-warn) 14%, transparent); }
.ui-um-badge[data-level="hot"] { color: var(--lvl-hot); background: color-mix(in oklab, var(--lvl-hot) 13%, transparent); }
.ui-um-sub { margin: 0; display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--text-muted); font-size: 12px; line-height: 16px; white-space: nowrap; overflow: hidden; }
.ui-um-sub > * { flex: none; }
.ui-um-sub > :last-child { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ui-um-sub .sep { width: 2px; height: 2px; border-radius: 50%; background: currentColor; opacity: .7; }
.ui-um-hero { margin: 4px 0 0; display: flex; align-items: baseline; gap: 7px; min-width: 0; }
.ui-um-big { flex: none; color: var(--ink); font: 600 32px/36px var(--font); letter-spacing: -.03em; }
.ui-um-big[data-level="warm"] { color: var(--lvl-warn-text); }
.ui-um-big[data-level="hot"] { color: var(--lvl-hot); }
.ui-um-unit { min-width: 0; color: var(--text-muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-um-meter { position: relative; display: block; height: 8px; border-radius: 99px; background: var(--chart-track, color-mix(in oklab, var(--ink) 8%, transparent)); }
.ui-um-meter.thin { height: 4px; }
.ui-um-fill { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: var(--lvl-ok); transition: width .9s var(--ease-out, cubic-bezier(.2,.7,.2,1)), background-color .3s; }
.ui-um-fill[data-level="warm"] { background: var(--lvl-warn); }
.ui-um-fill[data-level="hot"] { background: var(--lvl-hot); }
.ui-um-tick { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; border-radius: 2px; background: var(--ink); box-shadow: 0 0 0 1.5px var(--card); }
.ui-um-meter.thin .ui-um-tick { display: none; }
.ui-um-note { margin: -4px 0 0; color: var(--text-muted); font-size: 12px; line-height: 16px; text-wrap: pretty; }
.ui-um-note[data-level="warm"] { color: var(--lvl-warn-text); }
.ui-um-note[data-level="hot"] { color: var(--lvl-hot); }
.ui-um-days { display: flex; flex-direction: column; gap: 6px; }
.ui-um-days-head { display: flex; justify-content: space-between; gap: 8px; color: var(--text-muted); font-size: 12px; white-space: nowrap; }
.ui-um-days-cols { display: flex; gap: 6px; }
.ui-um-day { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; }
.ui-um-day-plot { position: relative; display: flex; align-items: flex-end; justify-content: center; width: 100%; height: 36px; border-radius: 3px; background: repeating-linear-gradient(to top, transparent 0 calc(100% - 1px), color-mix(in oklab, var(--ink) 9%, transparent) calc(100% - 1px) 100%); }
.ui-um-day-plot i { width: min(100%, 18px); height: 8%; border-radius: 4px 4px 1px 1px; background: color-mix(in oklab, var(--ink) 16%, transparent); transition: height .7s var(--ease-out, cubic-bezier(.2,.7,.2,1)); }
.ui-um-day[data-today] .ui-um-day-plot i { background: var(--ink-2, var(--ink)); }
.ui-um-day-plot i[data-hot] { background: color-mix(in oklab, var(--lvl-hot) 78%, var(--card)); }
.ui-um-day[data-today] .ui-um-day-plot i[data-hot] { background: var(--lvl-hot); }
.ui-um-day-plot i[data-none] { height: 2px; background: color-mix(in oklab, var(--ink) 8%, transparent); }
.ui-um-day-name { color: var(--faint, var(--text-muted)); font-size: 11px; line-height: 12px; white-space: nowrap; }
.ui-um-day[data-today] .ui-um-day-name { color: var(--ink); font-weight: 500; }
.ui-um-limits { list-style: none; margin: 0; padding: 12px 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); gap: 10px 14px; border-top: var(--hair, 1px) solid var(--border); }
.ui-um-limits li { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.ui-um-limit-label { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--text-muted); font-size: 12px; line-height: 16px; }
.ui-um-limit-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-um-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--lvl-warn); animation: ui-um-pop .35s var(--ease-out, ease-out) both; }
.ui-um-dot[data-level="hot"] { background: var(--lvl-hot); }
.ui-um-limit-n { margin-bottom: 3px; color: var(--text-muted); font-size: 12px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ui-um-limit-n b { color: var(--ink); font-size: 13px; font-weight: 500; }
.ui-um-limit-n b[data-level="warm"] { color: var(--lvl-warn-text); }
.ui-um-limit-n b[data-level="hot"] { color: var(--lvl-hot); }
.ui-um-foot { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 37px; margin-top: auto; padding-top: 8px; border-top: var(--hair, 1px) solid var(--border); font-size: 13px; }
.ui-um-foot > * { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; }
.ui-um-foot > * > :last-child:not(:first-child) { margin-left: auto; }
@keyframes ui-um-pop { from { transform: scale(0); } 60% { transform: scale(1.3); } }
@media (prefers-reduced-motion: reduce) { .ui-um *, .ui-um *::before, .ui-um *::after { animation: none !important; transition: none !important; } }
`;
