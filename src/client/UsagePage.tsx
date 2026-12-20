import { useEffect, useMemo, useRef, useState } from "react";
import type { Limits } from "../runner/limits.js";
import { shortTokens, USAGE_TOOLS, type CarriedEntry, type Tokens, type UsageDay, type UsageTool } from "../tool-usage.js";
import { EngineMark } from "./BrandMarks.js";
import { FridayMark } from "./icons.js";
import { hostApi, useMachine } from "./local.js";
import { refreshToolLimits, useToolLimits } from "./toolLimits.js";
import type { Identity } from "./storage.js";
import { ENGINE_NAMES } from "../types.js";
import { Skeleton, SkeletonRows } from "./ui.js";
import { ChartColumnIcon, CircleAlertIcon, RefreshCwIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader, SectionHeader, surface } from "@/components/dass";
import { EmptyState as KitEmptyState } from "@/components/affect";
import { Button, Choice } from "./settings-kit.js";
import { LimitsHub } from "./LimitsHub.js";
import "./settings-polish.css";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { LiveBadge, MeteringChart } from "@/components/affect-pro/metering-chart";

/**
 * Every agent a workspace runs, in tokens: Friday's own and the coding tools people bring (Claude Code, Codex, Cursor), side by
 * side, which no tool shows on its own. Tokens, not money: most people run those tools on a subscription, where what they meet
 * is a limit, so each tool's limit as it stands now is here too.
 *
 * And "tokens saved", said as what it is: when an agent joined or took over, what the agents before it had spent getting the
 * work there, less what Friday passed on. Both measured; that redoing the work would have cost as much again is the estimate.
 */

const NAMES: Record<UsageTool, string> = { friday: "Friday", ...ENGINE_NAMES };
const RANGES: ["7" | "30" | "90", string][] = [
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
];
type Range = (typeof RANGES)[number][0];
/** The range picked, kept in this browser: leaving the page and coming back put it back to 30 days (audit e2e, Arun 2026-11-04). */
const RANGE_KEY = "friday.usage.range";
function savedRange(): Range {
  try {
    const v = localStorage.getItem(RANGE_KEY);
    return RANGES.some(([r]) => r === v) ? (v as Range) : "30";
  } catch {
    return "30";
  }
}
function keepRange(r: Range): void {
  try {
    localStorage.setItem(RANGE_KEY, r);
  } catch {
    /* a preference */
  }
}

/**
 * Tokens used: read fresh and written. What a tool reads back from its cache isn't counted here: it reads the whole conversation
 * again at every step, so on a long task it is nearly all of the figure (Arun, 2026-10-31: "2177.5M" over 30 days, 97% of it
 * cache) and says nothing about the work. It is shown on its own, with the share it makes of what was read.
 */
const sum = (t: Tokens) => t.input + t.output;
/** Each agent's own colour (style.css --tool-*), and one grey for the tools without one. */
const TOOL_COLOR = (t: UsageTool) => `var(--tool-${t}, var(--tool-other))`;

function Mark({ tool }: { tool: UsageTool }) {
  return tool === "friday" ? <FridayMark size={16} /> : <EngineMark tool={tool} size={16} />;
}

/** The newest of a reading's windows: when the limits on the page were read. */
function newestReading(l: Limits): number {
  const all = [...(l.claudeWindows ?? []), ...(l.codexWindows ?? []), ...(l.codex ? [l.codex] : []), ...(l.cursor?.windows ?? []), ...(l.copilot?.windows ?? []), ...Object.values(l.tools ?? {}).flatMap((a) => a?.windows ?? [])];
  return all.reduce((n, w) => Math.max(n, w.at ?? 0), 0);
}
/** "just now", "2 min ago", "at 3:04 PM". */
function readAgo(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  return `at ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

/** "Jun 4", for a day key. */
const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * `solo`: your own coding tools, on your own plans. Friday's own agent isn't there (its row shows only if your history has it),
 * there is no allowance to point at, and everything listed is yours, so nobody's name goes in front of it.
 */
export function UsagePage({ identity, solo = false }: { identity: Identity; solo?: boolean }) {
  const [range, setRange] = useState<Range>(savedRange);
  const [data, setData] = useState<{ days: UsageDay[]; recent: CarriedEntry[] } | null>(null);
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
  // From the shared reading (toolLimits.ts): shown at once, refreshed behind.
  const read = useToolLimits(identity);
  // The page that says it all reads them fresh as it opens: a reading from minutes ago said an account was out after a run on it
  // had gone through.
  useEffect(() => refreshToolLimits(identity, true), []); // eslint-disable-line react-hooks/exhaustive-deps
  const limits = read && read !== "none" ? read : null;
  // When the newest of the readings was taken, said beside Refresh; the clock moves it on.
  const readAt = limits ? newestReading(limits) : 0;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  // Refresh shows it is reading until a new reading lands, or for a few seconds when nothing changes.
  const [rereading, setRereading] = useState(false);
  useEffect(() => setRereading(false), [read]);
  useEffect(() => {
    if (!rereading) return;
    const t = setTimeout(() => setRereading(false), 6000);
    return () => clearTimeout(t);
  }, [rereading]);
  // The coding tools on this computer: the table lists those and any that did work in the range, not all sixteen Friday knows,
  // most of them dashes (Arun, 2026-10-28: "TEST EVERYTHING… EVERY INTERACTION, EVERY VISUAL").
  const { state: machine } = useMachine(identity);
  const installed = new Set<string>(machine.tools.filter((t) => t.path).map((t) => t.tool));

  // The figures, read for the range picked, and again while agents spend: every minute the window is in sight, when it comes back
  // into sight, and when something is answered or finished (friday:attention). The old figures stay up until the new ones land, so
  // a re-read never flashes the placeholders; one that fails with figures on the page keeps them and says nothing.
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const again = () => document.visibilityState === "visible" && setBeat((n) => n + 1);
    const t = setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    addEventListener("friday:attention", again);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", again);
      removeEventListener("friday:attention", again);
    };
  }, []);
  const shownRange = useRef<Range | null>(null);
  useEffect(() => {
    let live = true;
    const quiet = beat > 0 && shownRange.current === range;
    if (!quiet) setFailed("");
    // Twice the range, as far as the hundred days kept go: the days before it are what "vs the 30 days before" is measured on.
    fetch(`/api/workspace/tool-usage?days=${Math.min(100, Number(range) * 2)}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Friday didn't answer."))))
      .then((b) => live && ((shownRange.current = range), setData(b), setFailed("")))
      // Never a raw exception: an answer that isn't the figures (a half-written reply) is said as that.
      .catch((e) => live && !quiet && setFailed(e instanceof TypeError ? "Friday can't be reached. Check your connection." : e instanceof SyntaxError ? "Friday's answer couldn't be read." : (e as Error).message));
    return () => {
      live = false;
    };
  }, [range, tries, beat]);

  const all = data?.days ?? [];
  const days = useMemo(() => all.slice(-Number(range)), [all, range]);
  // The same span just before it, only when all of it was asked for (90 days has none: a hundred are kept).
  const before = all.length >= Number(range) * 2 ? all.slice(-Number(range) * 2, -Number(range)) : null;
  const totals = useMemo(() => {
    const by: Record<UsageTool, Tokens & { turns: number }> = Object.fromEntries(USAGE_TOOLS.map((t) => [t, { input: 0, cached: 0, output: 0, turns: 0 }])) as never;
    const carried = { spent: 0, sent: 0, count: 0 };
    for (const d of days) {
      for (const t of USAGE_TOOLS) {
        const x = d.tools[t];
        if (!x) continue;
        by[t].input += x.input;
        by[t].cached += x.cached;
        by[t].output += x.output;
        by[t].turns += x.turns;
      }
      carried.spent += d.carried.spent;
      carried.sent += d.carried.sent;
      carried.count += d.carried.count;
    }
    return { by, carried };
  }, [days]);
  const used = USAGE_TOOLS.filter((t) => totals.by[t].turns > 0);
  const total = used.reduce((n, t) => n + sum(totals.by[t]), 0);
  const turns = used.reduce((n, t) => n + totals.by[t].turns, 0);
  const cached = used.reduce((n, t) => n + totals.by[t].cached, 0);
  const fresh = used.reduce((n, t) => n + totals.by[t].input, 0);
  const saved = Math.max(0, totals.carried.spent - totals.carried.sent);
  const prior = before ? before.reduce((n, d) => n + USAGE_TOOLS.reduce((m, t) => m + (d.tools[t] ? sum(d.tools[t]!) : 0), 0), 0) : 0;
  // "+12%" against the span before; said only when that span had something to measure against.
  const change = before && prior > 0 ? Math.round(((total - prior) / prior) * 100) : null;
  // A day's average over the days that had any work, so a quiet weekend doesn't halve it.
  const worked = days.filter((d) => USAGE_TOOLS.some((t) => d.tools[t])).length;
  const dayTotal = (d: UsageDay) => USAGE_TOOLS.reduce((n, t) => n + (d.tools[t] ? sum(d.tools[t]!) : 0), 0);
  // A label a week on a month, "Oct 13" rather than a bare 13 (audit REST-29, Arun 2026-11-04).
  const every = days.length > 45 ? 14 : days.length > 20 ? 7 : days.length > 10 ? 2 : 1;
  const tick = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <div className="page conns-page usage-page px-6!">
      <div className="flex flex-col gap-10">
        <PageHeader className="mb-0" title="Usage" />
        {/* No heading over the cards (Arun, 2026-11-08: "get rid of this"): the page opens on them. When they were read and a way
            to read them again stay, small, at the top right; what the thin line on a bar means is in its hover. */}
        <section aria-label="Limits" className="flex flex-col gap-3">
          <div className="lh-top">
            {readAt > 0 && <span className="lh-read num">Read {readAgo(readAt, clock)}</span>}
            <Button variant="ghost" size="xs" className="text-[var(--text-muted)]" disabled={rereading} onClick={() => (setRereading(true), refreshToolLimits(identity, true))} title="Read the limits again">
              <RefreshCwIcon className={cn("size-3.5", rereading && "animate-spin")} />
              {rereading ? "Reading…" : "Refresh"}
            </Button>
          </div>
          <LimitsHub read={read} identity={identity} />
        </section>

        <section aria-label="Activity" className="flex flex-col gap-6">
          <SectionHeader
            className="mb-0"
            title="Activity"
            action={<Choice<Range> label="Range" value={range} options={RANGES} onChange={(r) => (setRange(r), keepRange(r))} />}
          />

          {failed ? (
            <KitEmptyState
              icon={<CircleAlertIcon />}
              title="Couldn't read the usage"
              text={<span role="alert">{failed}</span>}
              action={
                <Button variant="outline" size="sm" onClick={() => setTries((t) => t + 1)}>
                  Try again
                </Button>
              }
            />
          ) : !data ? (
            // The chart's card and the table's rows, in their places and at their sizes, until the figures arrive.
            <div className="flex flex-col gap-4" role="status" aria-label="Reading the usage">
              <Skeleton h={330} r={14} />
              <SkeletonRows rows={3} />
            </div>
          ) : (
            <>
              {total === 0 ? (
                <KitEmptyState
                  icon={<ChartColumnIcon />}
                  title="Nothing counted in this range"
                  text={
                    // Said as what to expect, not which version counts: every Friday that runs this page counts them.
                    solo ? "Each coding tool's tokens show here from its next turn." : "Friday's own agent and each coding tool show here from their next turn."
                  }
                />
              ) : (
                // affectUI's Metering Chart (Arun, 2026-12-18, layout A): the totals over it, a bar a day stacked by agent, today still
                // counting, and what a day was made of beside the bar pointed at.
                <MeteringChart
                  label="Tokens used each day"
                  live={!!days.length && dayTotal(days[days.length - 1]!) > 0}
                  badge={<LiveBadge title="Today is still counting as agents work">Live</LiveBadge>}
                  period={days.length ? `${dayName(days[0]!.day)} – Today` : undefined}
                  totals={[
                    // Counted up to as they land and as agents spend, not swapped in place.
                    {
                      label: "Used",
                      value: (
                        <>
                          <AnimatedNumber value={total} format={shortTokens} startOnView={false} duration={0.9} />
                          {change !== null && <span className="ui-mc-change">{change === 0 ? "same as" : `${change > 0 ? "+" : "−"}${Math.abs(change)}% vs`} the {range} days before</span>}
                        </>
                      ),
                      title: `Read fresh and written: what is read back from a cache isn't counted${before ? `. The ${range} days before: ${shortTokens(prior)}` : ""}`,
                    },
                    ...(worked ? [{ label: "A working day", value: shortTokens(total / worked), title: `On average, over the ${worked} day${worked === 1 ? "" : "s"} agents worked in this range` }] : []),
                    { label: "Turns", value: <AnimatedNumber value={turns} startOnView={false} duration={0.9} /> },
                    { label: "From cache", value: cached + fresh ? `${Math.round((cached / (cached + fresh)) * 100)}%` : "—", title: cached ? `${shortTokens(cached)} read back, cheaper and faster than reading it fresh` : "Cheaper and faster than reading it fresh" },
                    // Only once there was a hand-off: "Saved by 0 hand-offs" said nothing.
                    ...(totals.carried.count > 0 ? [{ label: `Saved by ${totals.carried.count} hand-off${totals.carried.count === 1 ? "" : "s"}`, value: saved ? `≈${shortTokens(saved)}` : "—", title: "An estimate: what an agent taking over would have spent reading the work so far, less the short hand-off it got instead" }] : []),
                  ]}
                  days={days.map((d) => ({ key: d.day, label: tick(d.day), parts: USAGE_TOOLS.filter((t) => d.tools[t]).map((t) => ({ id: t, label: NAMES[t], value: sum(d.tools[t]!), color: TOOL_COLOR(t), mark: <Mark tool={t} /> })) }))}
                  legend={[...used].sort((a, b) => sum(totals.by[b]) - sum(totals.by[a])).map((t) => ({ id: t, label: NAMES[t], color: TOOL_COLOR(t) }))}
                  format={shortTokens}
                  every={every}
                  aria={`Tokens used each day over ${days.length} days, by agent. Use the arrow keys to read each day.`}
                />
              )}

              {/* Nothing counted, the empty state above says so: a table of dashes under it said it again. */}
              {total > 0 && (
              <div>
                <h3 className="mt-0 mb-2 text-[13px] font-semibold text-[var(--ink)]">By agent</h3>
                {/* scroll-x-cue: a narrow window scrolls the table sideways, and a shade at the cut edge says so (style.css). */}
                <div className={cn(surface, "scroll-x-cue overflow-x-auto")}>
                  <div className="min-w-[760px]" role="table" aria-label="Tokens by agent">
                    <div className={cn(ROW, "border-b border-[var(--border)] py-2 text-[12px] font-medium text-[var(--text-muted)]")} role="row">
                      <span role="columnheader">Agent</span>
                      <span role="columnheader">Share</span>
                      <span role="columnheader" className="text-right" title="Each time an agent answered: one message in, one reply out">Turns</span>
                      <span role="columnheader" className="text-right" title="Used, over its turns: how much a turn takes on average">Per turn</span>
                      <span role="columnheader" className="text-right" title="What it read for the first time: your message, files, command output">Read fresh</span>
                      <span role="columnheader" className="text-right" title="What it read again from its cache, the conversation so far: cheaper and faster, and not counted in Used">From cache</span>
                      <span role="columnheader" className="text-right" title="What it wrote: replies, code and commands">Written</span>
                      <span role="columnheader" className="text-right" title="Read fresh and written: what is read from the cache isn't counted">Used</span>
                    </div>
                    {USAGE_TOOLS.filter((t) => totals.by[t].turns > 0 || (t === "friday" ? !solo : installed.has(t) || !installed.size)).map((t) => {
                      const x = totals.by[t];
                      return (
                        <div key={t} className={cn(ROW, "border-b border-[var(--border)] py-2.5 text-[13px] tabular-nums text-[var(--ink-2)] last:border-b-0", !x.turns && "text-[var(--text-muted)]")} role="row">
                          <span role="cell" className={cn("flex min-w-0 items-center gap-2 font-medium text-[var(--ink)]", !x.turns && "font-normal text-[var(--text-muted)]")}>
                            <Mark tool={t} /> <span className="truncate">{NAMES[t]}</span>
                          </span>
                          {/* Its share of what all of them used, as Model Usage draws it: a bar in its colour and the percent. */}
                          <span role="cell" className="flex min-w-0 items-center gap-2.5" title={x.turns && total ? `${Math.round((sum(x) / total) * 100)}% of all the tokens used` : undefined}>
                            <span className="relative h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--ink)_8%,transparent)]">
                              {x.turns > 0 && total > 0 && <i className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700" style={{ width: `${Math.max(2, (sum(x) / total) * 100)}%`, background: TOOL_COLOR(t) }} />}
                            </span>
                            <span className="w-9 flex-none text-right text-[12px] text-[var(--text-muted)]">{x.turns && total ? `${Math.round((sum(x) / total) * 100)}%` : "—"}</span>
                          </span>
                          <span role="cell" className="text-right">{x.turns ? x.turns.toLocaleString() : "—"}</span>
                          <span role="cell" className="text-right">{x.turns ? shortTokens(sum(x) / x.turns) : "—"}</span>
                          <span role="cell" className="text-right">{x.turns ? shortTokens(x.input) : "—"}</span>
                          <span role="cell" className="text-right">{x.turns ? shortTokens(x.cached) : "—"}</span>
                          <span role="cell" className="text-right">{x.turns ? shortTokens(x.output) : "—"}</span>
                          <span role="cell" className={cn("text-right", x.turns && "font-semibold text-[var(--ink)]")}>{x.turns ? shortTokens(sum(x)) : "—"}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              )}

              <p className="m-0 max-w-[80ch] text-[12px] leading-relaxed text-[var(--text-muted)]">
                Tokens as each tool reports them at the end of every turn, not what they cost.{" "}
                {solo ? "Your coding tools run on your own plans, so Friday never meters them." : "Coding tools run on their own plans and never count against Friday's; Friday's own allowance is under Settings › Usage."}
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** The by-agent table's columns: the agent, its share and six figures. Its limit is on its card at the top of the page, said once. */
const ROW = "grid grid-cols-[minmax(140px,1.3fr)_minmax(110px,1.2fr)_repeat(6,minmax(56px,.75fr))] items-center gap-3 px-4";
