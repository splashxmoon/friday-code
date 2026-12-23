import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { SegmentedControl } from "@/components/affect";
import type { AllUsage, UsageRange, UsageRow } from "../runner/all-usage.js";
import { modelLabel, shortModelName } from "../model-label.js";
import { EngineMark } from "./BrandMarks.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hostApi } from "./local.js";
import type { Identity } from "./storage.js";
import "./all-usage.css";

/**
 * Stats, over the box on the new thread page: a small button with a light going round it, in the colours the coding tools have in
 * its graph (Arun, 2026-12-22: "a modal instead with a Stats button above the new thread input chat with a fun glowing... design").
 * Its window says what every account of every coding tool on this computer has used, in Friday or not, over 7, 30 or 90 days, at
 * API prices or in tokens (runner/all-usage.ts counts it from the tools' own logs). Nothing used yet: no button.
 */

type Unit = "cost" | "tokens";
type By = "accounts" | "models" | "projects";
interface Look {
  unit: Unit;
  range: UsageRange;
  by: By;
}
const KEY = "friday.home.usage";
const LOOK: Look = { unit: "cost", range: 90, by: "accounts" };
function savedLook(): Look {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Look>;
    return {
      unit: v.unit === "tokens" ? "tokens" : "cost",
      range: v.range === 7 || v.range === 30 ? v.range : 90,
      by: v.by === "models" || v.by === "projects" ? v.by : "accounts",
    };
  } catch {
    return LOOK;
  }
}

export const money = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toLocaleString("en-US", n >= 1000 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const short = (n: number) => {
  for (const [at, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) if (n >= at * 0.9995) return `${(n / at).toFixed(n / at >= 99.95 ? 0 : 1)}${unit}`;
  return String(Math.round(n));
};
const dayWords = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** The top of the axis: the next round figure up. */
export const roundUp = (n: number) => {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= n) ?? 10) * p;
};

/** The count so far, asked again every second while it is being made, every minute the window is in sight after. */
function useAllUsage(identity: Identity): AllUsage | null {
  const [got, setGot] = useState<AllUsage | null>(null);
  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      clearTimeout(t);
      const u = await hostApi<AllUsage>(identity, "/api/runner/usage.all").catch(() => null);
      if (!live) return;
      // Asked meanwhile too (back in sight): one timer, not two.
      clearTimeout(t);
      if (u) setGot(u);
      if (document.visibilityState === "visible") t = setTimeout(ask, u && u.reading !== null ? 1000 : 60_000);
    };
    const back = () => document.visibilityState === "visible" && void ask();
    void ask();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      clearTimeout(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [identity.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return got;
}

/** Every coding tool's days in one graph, a line each; the day under the pointer, or picked with the arrow keys, said over it. */
function Chart({ days, unit, tools }: { days: AllUsage["days"]; unit: Unit; tools: UsageRow[] }) {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => setAt(null), [days.length]);
  const say = unit === "cost" ? money : short;
  const of = (r: UsageRow) => (unit === "cost" ? r.usd : r.tokens);
  const series = tools
    .filter((r) => r.tokens > 0)
    .sort((a, b) => of(b) - of(a) || b.tokens - a.tokens)
    .map((tool) => ({ tool, vals: days.map(([, d]) => d[tool.tool]?.[unit === "cost" ? 0 : 1] ?? 0) }));
  const top = roundUp(Math.max(0, ...series.flatMap((r) => r.vals)));
  const x = (i: number) => (days.length > 1 ? (i / (days.length - 1)) * 100 : 50);
  const y = (v: number) => 100 - (v / top) * 100;
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join(" ");
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(days.length - 1, Math.round(((e.clientX - r.left) / r.width) * (days.length - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: (at ?? days.length) - 1, ArrowRight: (at ?? -1) + 1, Home: 0, End: days.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(days.length - 1, to)));
  };
  const day = at === null ? undefined : days[at];
  const told = at ?? days.length - 1;
  const axis = (n: number) => `${unit === "cost" ? "$" : ""}${n < 10 && n % 1 ? +n.toFixed(4) : short(n).replace(".0", "")}`;
  return (
    <figure className="alu-chart">
      <figcaption>
        {series.map(({ tool }) => (
          <span key={tool.key} data-tool={tool.tool}>
            <i aria-hidden />
            <EngineMark tool={tool.tool} size={14} />
            <span>{tool.name}</span>
            <b>{say(of(tool))}</b>
          </span>
        ))}
      </figcaption>
      <div className="alu-y" aria-hidden>
        <span>{axis(top)}</span>
        <span>{axis(top / 2)}</span>
        <span>0</span>
      </div>
      <div
        className="alu-plot"
        role="slider"
        tabIndex={0}
        aria-label={unit === "cost" ? "Cost by day" : "Tokens by day"}
        aria-valuemin={1}
        aria-valuemax={days.length}
        aria-valuenow={told + 1}
        aria-valuetext={`${dayWords(days[told]![0])}: ${series.map((r) => `${r.tool.name} ${say(r.vals[told]!)}`).join(", ")}`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={key}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {[0, 50, 100].map((g) => (
            <line key={g} className="alu-grid" x1="0" x2="100" y1={g} y2={g} />
          ))}
          {/* The busiest last, so it is never under a quieter one's line. */}
          {[...series].reverse().map((r) => (
            <path key={r.tool.key} data-tool={r.tool.tool} className="alu-line" d={path(r.vals)} />
          ))}
        </svg>
        {day && at !== null && (
          <>
            <i className="alu-rule" style={{ left: `${x(at)}%` }} aria-hidden />
            {series.map((r) => (
              <i key={r.tool.key} data-tool={r.tool.tool} className="alu-dot" style={{ left: `${x(at)}%`, top: `${y(r.vals[at]!)}%` }} aria-hidden />
            ))}
            <span className="alu-tip" style={{ left: `${x(at)}%`, transform: `translateX(-${x(at)}%)` }} aria-hidden>
              <span>{dayWords(day[0])}</span>
              {series.map((r) => (
                <span key={r.tool.key} className="alu-tip-row" data-tool={r.tool.tool}>
                  <i />
                  {r.tool.name}
                  <b>{say(r.vals[at]!)}</b>
                </span>
              ))}
            </span>
          </>
        )}
      </div>
      <div className="alu-x" aria-hidden>
        {[0, Math.floor((days.length - 1) / 2), days.length - 1].map((i) => (
          <span key={i}>{dayWords(days[i]![0])}</span>
        ))}
      </div>
    </figure>
  );
}

const SHOWN = 6;
function Rows({ rows, by, unit }: { rows: UsageRow[]; by: By; unit: Unit }) {
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [by]);
  const of = (r: UsageRow) => (unit === "cost" ? r.usd : r.tokens);
  const sorted = useMemo(() => [...rows].sort((a, b) => of(b) - of(a) || b.tokens - a.tokens), [rows, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const most = Math.max(...sorted.map(of), 0) || 1;
  const name = (r: UsageRow) => (by !== "models" ? r.name : r.name ? shortModelName(modelLabel(r.tool, r.name)) : "Model not named");
  return (
    <>
      <ul className="alu-rows">
        {(all ? sorted : sorted.slice(0, SHOWN)).map((r) => (
          <li key={r.key} data-tool={by === "projects" ? undefined : r.tool}>
            {by !== "projects" && <EngineMark tool={r.tool} size={14} />}
            <span className="alu-name" title={name(r)}>{name(r)}</span>
            <span className="alu-bar" aria-hidden>
              <i style={{ width: `${of(r) > 0 ? Math.max(1, (of(r) / most) * 100) : 0}%` }} />
            </span>
            <span className="alu-n">{unit === "cost" ? money(r.usd) : short(r.tokens)}</span>
          </li>
        ))}
      </ul>
      {sorted.length > SHOWN && (
        <button type="button" className="alu-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${sorted.length}`}
        </button>
      )}
    </>
  );
}

export function StatsButton({ identity }: { identity: Identity }) {
  const usage = useAllUsage(identity);
  const [open, setOpen] = useState(false);
  // The first count goes through every log there is: there from when it is under way, so a computer with none never flashes it.
  if (!usage || (usage.ranges ? !usage.ranges[90].tokens : !usage.reading)) return null;
  return (
    <>
      <button type="button" className="st-btn" aria-haspopup="dialog" title="What your coding tools have used" onClick={() => setOpen(true)}>
        <span className="st-ring" aria-hidden />
        <span className="st-bars" aria-hidden>
          <i className="st-bar" data-tool="claude" />
          <i className="st-bar" data-tool="codex" />
          <i className="st-bar" data-tool="opencode" />
        </span>
        Stats
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="alu" aria-describedby={undefined}>
          <Stats usage={usage} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function Stats({ usage }: { usage: AllUsage }) {
  const [look, setLook] = useState(savedLook);
  const set = (p: Partial<Look>) => {
    const next = { ...look, ...p };
    setLook(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* a preference */
    }
  };
  if (!usage.ranges)
    return (
      <>
        <DialogHeader className="alu-top">
          <DialogTitle className="alu-t">Stats</DialogTitle>
        </DialogHeader>
        <p className="alu-count" role="status">{`Counting what your coding tools have used, ${Math.floor((usage.reading ?? 0) * 100)}%`}</p>
      </>
    );
  const t = usage.ranges[look.range];
  const { unit } = look;
  const days = usage.days.slice(-look.range);
  // Part of it worked out where the logs are gone (runner/all-usage.ts): never given as if it were to the cent.
  const cost = t.approx > 0.005 ? `About ${money(t.approx > 1 ? Math.round(t.usd) : t.usd).replace(/\.00$/, "")}` : money(t.usd);
  const inProjects = t.projects.reduce((n, r) => n + r.tokens, 0);
  const notes = [
    t.approx > 0.005 && unit === "cost" ? `${money(t.approx)} of this is an estimate, for days whose logs are gone.` : "",
    unit === "cost" && t.unpriced > 0 ? `${short(t.unpriced)} tokens ran on models with no list price.` : "",
    look.by === "projects" && inProjects < t.tokens * 0.99 ? "Projects are counted from the logs still on this computer, so they come to less than the total." : "",
  ].filter(Boolean);
  return (
    <>
      <DialogHeader className="alu-top">
        <DialogTitle className="alu-t">Stats</DialogTitle>
        <span className="alu-grow" />
        <SegmentedControl variant="tray" size="sm" aria-label="Show" value={unit} options={[{ value: "cost", label: "Cost" }, { value: "tokens", label: "Tokens" }]} onChange={(v) => set({ unit: v as Unit })} />
        <SegmentedControl variant="tray" size="sm" aria-label="Range" value={String(look.range)} options={["7", "30", "90"].map((d) => ({ value: d, label: `${d}d`, ariaLabel: `${d} days` }))} onChange={(v) => set({ range: Number(v) as UsageRange })} />
      </DialogHeader>
      <div className="alu-body">
        <div className="alu-head">
          <b className="alu-big">{unit === "cost" ? cost : short(t.tokens)}</b>
          <span className="alu-q">{unit === "cost" ? "at API prices, every account" : "tokens, every account"}</span>
        </div>
        <Chart days={days} unit={unit} tools={t.tools} />
        <dl className="alu-facts">
          <div><dt>{unit === "cost" ? "Tokens" : "Cost"}</dt><dd>{unit === "cost" ? short(t.tokens) : cost}</dd></div>
          <div><dt>Read from cache</dt><dd>{short(t.cacheRead)}</dd></div>
          <div><dt>Written</dt><dd>{short(t.output)}</dd></div>
          <div><dt>Cache saved</dt><dd>{money(t.saved)}</dd></div>
        </dl>
        <SegmentedControl variant="underline" size="sm" kind="tabs" aria-label="Split by" value={look.by} options={[{ value: "accounts", label: "Accounts" }, { value: "models", label: "Models" }, { value: "projects", label: "Projects" }]} onChange={(v) => set({ by: v as By })} />
        <Rows rows={t[look.by]} by={look.by} unit={unit} />
        {notes.map((n) => (
          <p key={n} className="alu-note">{n}</p>
        ))}
      </div>
    </>
  );
}
