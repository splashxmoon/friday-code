import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EmptyState, SegmentedControl } from "@/components/affect";
import { LiveBadge, MeteringChart } from "@/components/affect-pro/metering-chart";
import { AnimatedNumber } from "@/components/motion/animated-number";
import type { UsageDay } from "../../tool-usage.js";
import { ENGINE_TOOLS, type EngineTool } from "../../types.js";
import { EngineMark } from "../BrandMarks.js";
import { defaultModelOf, setDefaultModel } from "../default-models.js";
import { useEngineModelInfo } from "../EngineModelPill.js";
import { machineError } from "../GitHubConnect.js";
import { FridayMark, Icon } from "../icons.js";
import { useMachine } from "../local.js";
import { useAllOwnModels } from "../ownModelStore.js";
import type { Identity } from "../storage.js";
import { refreshToolLimits, useToolLimits } from "../toolLimits.js";
import { MenuButton, Skeleton, SkeletonRows } from "../ui.js";
import { apiCost, byModel, byWho, dayByWho, dollars, fromCache, spent, tokens, whoColor, whoName, type Count, type OwnRef, type Who } from "./activity.js";
import { Bar, dayWords, Part } from "./bits.js";
import { defaultModelRow, OWN } from "./default-model.js";
import { newestReading, readAgo } from "./limit-rows.js";
import { LimitsTable } from "./limits-table.js";
import { modelName } from "./fit.js";
import { runnerCall, useLocalList } from "./local-list.js";

/**
 * The Models page's Usage tab: every coding tool's limits, what the tools used day by day, and the same by tool, where each one's
 * default model is picked, or by model. Tokens, not money: most people run these tools on a plan, where what they meet is a limit.
 */

const RANGES = ["7", "30", "90"] as const;
type Range = (typeof RANGES)[number];
/** The range picked, kept in this browser. */
const RANGE_KEY = "friday.usage.range";
function savedRange(): Range {
  try {
    const v = localStorage.getItem(RANGE_KEY) as Range;
    return RANGES.includes(v) ? v : "30";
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

type Usage = { days: UsageDay[]; modelsSince?: string | null };

/**
 * The figures for the range picked, read again while agents spend: every minute the window is in sight, when it comes back into
 * sight, and when something is answered or finished (friday:attention). The old figures stay up until the new ones land, so a
 * re-read never flashes the placeholders; one that fails with figures on the page keeps them and says nothing.
 */
function useUsage(range: Range): { data: Usage | null; failed: string; again: () => void } {
  const [data, setData] = useState<Usage | null>(null);
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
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
  const shown = useRef<Range | null>(null);
  useEffect(() => {
    let live = true;
    const quiet = beat > 0 && shown.current === range;
    if (!quiet) setFailed("");
    // Twice the range, as far as the hundred days kept go: the days before it are what "vs the 30 days before" is measured on.
    fetch(`/api/workspace/tool-usage?days=${Math.min(100, Number(range) * 2)}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Friday didn't answer."))))
      .then((b) => live && ((shown.current = range), setData(b as Usage), setFailed("")))
      // Never a raw exception: an answer that isn't the figures (a half-written reply) is said as that.
      .catch((e) => live && !quiet && setFailed(e instanceof TypeError ? "Friday can't be reached. Check your connection." : e instanceof SyntaxError ? "Friday's answer couldn't be read." : (e as Error).message));
    return () => {
      live = false;
    };
  }, [range, tries, beat]);
  return { data, failed, again: () => setTries((n) => n + 1) };
}

export function WhoMark({ who, size = 16 }: { who: Who; size?: number }) {
  return who === "friday" ? <FridayMark size={size} /> : who === "computer" ? <Icon name="monitor" size={size} /> : who === "keys" ? <Icon name="key" size={size} /> : <EngineMark tool={who} size={size} />;
}

export function UsageTab({ identity, solo, onTools }: { identity: Identity; solo: boolean; onTools: () => void }) {
  // From the shared reading (toolLimits.ts): shown at once, and read fresh as the page that says it all opens.
  const read = useToolLimits(identity);
  useEffect(() => refreshToolLimits(identity, true), []); // eslint-disable-line react-hooks/exhaustive-deps
  const readAt = read && read !== "none" ? newestReading(read) : 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  // Refresh says it is reading until a new reading lands, or for a few seconds when nothing changes.
  const [rereading, setRereading] = useState(false);
  // Nothing new because the last reading is under five minutes old (runner/limits.ts reads at most that often): said, with when it
  // can read again (pages-30: Refresh did nothing and said nothing).
  const [fresh, setFresh] = useState("");
  useEffect(() => (setRereading(false), setFresh(""), setNow(Date.now())), [read]);
  useEffect(() => {
    if (!rereading) return;
    const t = setTimeout(() => {
      setRereading(false);
      const next = readAt + 5 * 60_000;
      if (readAt && next > Date.now()) setFresh(`Up to date. It reads again from ${new Date(next).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
    }, 6000);
    return () => clearTimeout(t);
  }, [rereading]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Part
        title="Limits"
        setting="usage-limits"
        near={
          read === "none" ? undefined : (
            <>
              {fresh && now < readAt + 5 * 60_000 ? (
                <span className="mdp-q mdp-read" role="status">
                  {fresh}
                </span>
              ) : (
                readAt > 0 && <span className="mdp-q mdp-read">Read {readAgo(readAt, now)}</span>
              )}
              <button type="button" className="mdp-ghost" disabled={rereading} title="Read the limits again" onClick={() => (setRereading(true), refreshToolLimits(identity, true))}>
                <Icon name="refresh" size={14} className={rereading ? "mdp-spin" : ""} />
                {rereading ? "Reading…" : "Refresh"}
              </button>
            </>
          )
        }
      >
        <LimitsTable identity={identity} read={read} now={now} onTools={onTools} />
      </Part>
      <Activity identity={identity} solo={solo} />
    </>
  );
}

function Activity({ identity, solo }: { identity: Identity; solo: boolean }) {
  const [range, setRange] = useState<Range>(savedRange);
  const { data, failed, again } = useUsage(range);
  const own = useAllOwnModels(identity);
  const refs = useMemo(() => new Map<string, OwnRef>(own.map((m) => [m.id, { id: m.id, name: m.name || m.model, local: !!m.local }])), [own]);
  const all = data?.days ?? [];
  const n = Number(range);
  const days = useMemo(() => all.slice(-n), [all, n]);
  // The same span just before it, only when all of it was asked for (90 days has none: a hundred are kept).
  const before = all.length >= n * 2 ? all.slice(-n * 2, -n) : null;
  const who = useMemo(() => byWho(days, refs), [days, refs]);
  const sum = who.reduce((s, w) => ({ input: s.input + w.count.input, cached: s.cached + w.count.cached, output: s.output + w.count.output, turns: s.turns + w.count.turns }), { input: 0, cached: 0, output: 0, turns: 0 });
  const total = spent(sum);
  const prior = before ? byWho(before, refs).reduce((s, w) => s + spent(w.count), 0) : 0;
  const change = prior > 0 ? Math.round(((total - prior) / prior) * 100) : null;
  const cost = useMemo(() => apiCost(days, refs), [days, refs]);
  const carried = days.reduce((s, d) => ({ saved: s.saved + d.carried.spent - d.carried.sent, count: s.count + d.carried.count }), { saved: 0, count: 0 });
  const since = data?.modelsSince && days[0] && data.modelsSince > days[0].day ? data.modelsSince : "";
  const range_ = (
    <SegmentedControl
      variant="tray"
      size="sm"
      aria-label="Range"
      value={range}
      options={RANGES.map((r) => ({ value: r, label: `${r} days` }))}
      onChange={(r) => (setRange(r as Range), keepRange(r as Range))}
    />
  );
  return (
    <>
      <Part title="Activity" end={range_}>
        <div className="mdp-card mdp-pad mdp-act">
          {failed ? (
            <EmptyState
              bare
              icon={<Icon name="chart" size={18} />}
              title="Couldn't read the usage"
              text={<span role="alert">{failed}</span>}
              action={
                <button type="button" className="btn small" onClick={again}>
                  Try again
                </button>
              }
            />
          ) : !data ? (
            <div role="status" aria-label="Reading the usage" className="mdp-act-wait">
              <Skeleton w="46%" h={18} />
              <Skeleton h={176} r={8} />
            </div>
          ) : (
            <MeteringChart
              live={!!days.length && [...dayByWho(days.at(-1)!, refs).values()].some((c) => spent(c) > 0)}
              badge={<LiveBadge title="Today is still counting as agents work" />}
              totals={
                total === 0
                  ? []
                  : [
                      {
                        label: "Used",
                        value: <AnimatedNumber value={total} format={tokens} startOnView={false} duration={0.9} />,
                        title: `Tokens read fresh and written; what is read back from a cache isn't counted.${change !== null ? ` ${change === 0 ? "The same as" : `${change > 0 ? "+" : "−"}${Math.abs(change)}% on`} the ${range} days before.` : ""}`,
                      },
                      { label: "Turns", value: <AnimatedNumber value={sum.turns} startOnView={false} duration={0.9} />, title: "Each time an agent answered: one message in, one reply out" },
                      ...(fromCache(sum) ? [{ label: "From cache", value: fromCache(sum), title: `${tokens(sum.cached)} read back from a cache, cheaper and faster than reading it fresh` }] : []),
                      // Only from real prices and models a tool named: part of it when some turns' models have no price Friday knows.
                      ...(cost
                        ? [{ label: "Would cost by API", value: `${dollars(cost.usd)}${cost.part < 0.98 ? "+" : ""}`, title: `At the models' list prices, not what your plans cost.${cost.part < 0.98 ? ` Covers ${Math.max(1, Math.round(cost.part * 100))}% of the tokens: the turns whose model and price Friday knows${since ? `, counted since ${dayWords(since)}` : ""}.` : ""}` }]
                        : []),
                      ...(carried.count > 0 && carried.saved > 0 ? [{ label: "Saved by hand-offs", value: `≈${tokens(carried.saved)}`, title: `An estimate over ${carried.count} hand-off${carried.count === 1 ? "" : "s"}: what an agent taking over would have spent reading the work so far, less the short hand-off it got instead` }] : []),
                    ]
              }
              days={days.map((d) => ({
                key: d.day,
                label: dayWords(d.day),
                long: new Date(`${d.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
                parts: [...dayByWho(d, refs)].map(([w, c]) => ({ id: w, label: whoName(w), value: spent(c), mark: <WhoMark who={w} size={13} /> })),
              }))}
              every={n > 45 ? 14 : n > 10 ? 7 : 1}
              format={tokens}
              aria={`Tokens used each day over ${days.length} days. Use the arrow keys to read each day.`}
              emptyText={<EmptyState bare icon={<Icon name="chart" size={18} />} title="Nothing used yet" text={solo ? "Your coding tools' work shows here from their next turn." : "Friday's agent and your coding tools show here from their next turn."} />}
            />
          )}
        </div>
      </Part>
      {!failed && <Split identity={identity} data={data} days={days} refs={refs} who={who} total={total} since={since} />}
    </>
  );
}

const COLUMNS: [string, string][] = [
  ["Turns", "Each time an agent answered: one message in, one reply out"],
  ["Per turn", "Used, over its turns"],
  ["From cache", "Of what it read, the share it read back from a cache: cheaper and faster, and not counted in Used"],
  ["Written", "What it wrote: replies, code and commands"],
  ["Used", "Read fresh and written"],
];

function StatRow({ mark, name, title, second, color, count, total }: { mark: ReactNode; name: string; title?: string; second: ReactNode; color: string; count: Count; total: number }) {
  const has = count.turns > 0 || spent(count) > 0;
  const share = total && has ? (spent(count) / total) * 100 : 0;
  const cell = (v: string) => (has && v ? v : "–");
  return (
    <div role="row" className="mdp-tr mdp-stat" data-idle={!has || undefined}>
      <span role="cell" className="mdp-stat-name" title={title ?? name}>
        {mark}
        <span>{name}</span>
      </span>
      <span role="cell" className="mdp-stat-2">
        {second}
      </span>
      <span role="cell" className="mdp-stat-share">
        <Bar n={share} color={color} />
        <em>{!has ? "–" : share > 0 && share < 1 ? "<1%" : `${Math.round(share)}%`}</em>
      </span>
      <span role="cell">{cell(count.turns.toLocaleString("en-US"))}</span>
      <span role="cell">{cell(count.turns ? tokens(spent(count) / count.turns) : "")}</span>
      <span role="cell">{cell(fromCache(count))}</span>
      <span role="cell">{cell(tokens(count.output))}</span>
      <span role="cell">
        <b>{cell(tokens(spent(count)))}</b>
      </span>
    </div>
  );
}

function Split({ identity, data, days, refs, who, total, since }: { identity: Identity; data: Usage | null; days: UsageDay[]; refs: ReadonlyMap<string, OwnRef>; who: { who: Who; count: Count }[]; total: number; since: string }) {
  const [by, setBy] = useState<"tool" | "model">("tool");
  const { state: machine } = useMachine(identity);
  const { list, load } = useLocalList(identity, machine.mode === "local" || machine.mode === "linked");
  const have = new Set(machine.tools.filter((t) => !!t.path && !t.unavailable).map((t) => t.tool));
  const none: Count = { input: 0, cached: 0, output: 0, turns: 0 };
  const files = (list?.rows ?? []).filter((r) => r.kind !== "outside");
  // Everything that did work in the range, then each installed tool that didn't: its default model is still picked here.
  const rows = [...who, ...ENGINE_TOOLS.filter((t) => have.has(t) && !who.some((w) => w.who === t)).map((t) => ({ who: t as Who, count: none })), ...(files.length && !who.some((w) => w.who === "computer") ? [{ who: "computer" as Who, count: none }] : [])];
  const models = useMemo(() => byModel(days, refs), [days, refs]);
  const modelTotal = models.reduce((n, m) => n + spent(m.count), 0);
  if (data && !rows.length) return null;
  return (
    <Part
      label={by === "tool" ? "By tool" : "By model"}
      setting="default-model"
      near={
        <>
          <SegmentedControl variant="tray" size="sm" kind="tabs" aria-label="Split by" value={by} options={[{ value: "tool", label: "By tool" }, { value: "model", label: "By model" }]} onChange={(v) => setBy(v as "tool" | "model")} />
          {by === "model" && since && models.length > 0 && <span className="mdp-q">Counted since {dayWords(since)}</span>}
        </>
      }
    >
      <div className="mdp-card mdp-scroll">
        {!data ? (
          <SkeletonRows rows={3} />
        ) : (
          <div role="table" aria-label={by === "tool" ? "Usage by tool" : "Usage by model"} className="mdp-stat-table">
            <div role="row" className="mdp-tr mdp-stat mdp-th">
              <span role="columnheader">{by === "tool" ? "Tool" : "Model"}</span>
              <span role="columnheader">{by === "tool" ? "Default model" : "Tool"}</span>
              <span role="columnheader">Share</span>
              {COLUMNS.map(([c, title]) => (
                <span key={c} role="columnheader" title={title}>
                  {c}
                </span>
              ))}
            </div>
            {by === "tool"
              ? rows.map((r) => (
                  <StatRow
                    key={r.who}
                    mark={<WhoMark who={r.who} />}
                    name={whoName(r.who)}
                    color={whoColor(r.who)}
                    count={r.count}
                    total={total}
                    second={r.who === "computer" ? <LocalDefault identity={identity} rows={files} onChange={() => load()} /> : r.who === "friday" || r.who === "keys" ? <span className="mdp-muted">Picked in each session</span> : <DefaultModel tool={r.who} identity={identity} />}
                  />
                ))
              : models.map((m) => <StatRow key={m.key} mark={<WhoMark who={m.who} />} name={m.name} title={m.title} color={whoColor(m.who)} count={m.count} total={modelTotal} second={<span className="mdp-cut">{whoName(m.who)}</span>} />)}
            {by === "model" && !models.length && <p className="mdp-none">Each model's use shows here from its next turn.</p>}
          </div>
        )}
      </div>
    </Part>
  );
}

/** A tool's default model, picked in place: its models as the message box's picker has them, or its own default. */
function DefaultModel({ tool, identity }: { tool: EngineTool; identity: Identity }) {
  const models = useEngineModelInfo(tool, identity);
  // Read once and kept here as it changes: the store is this computer's, read again by each new session.
  const [stored, setStored] = useState(() => defaultModelOf(tool));
  const row = defaultModelRow(models, stored);
  if (!row.shown) return <span className="mdp-muted">Its own default</span>;
  const now = row.options.find((o) => o.value === row.value)!;
  return (
    <MenuButton
      className="mdp-pick"
      label={`${whoName(tool)}'s default model: ${String(now.label)}`}
      width={240}
      maxHeight={340}
      items={() => row.options.map((o) => ({ label: String(o.label), checked: o.value === row.value, onSelect: () => (setDefaultModel(tool, o.value === OWN ? "" : o.value), setStored(o.value === OWN ? "" : o.value)) }))}
    >
      <span>{String(now.label)}</span>
      <Icon name="chevronDown" size={13} />
    </MenuButton>
  );
}

/** The model on this computer that starts first where no other is named (runner/local-launch.ts setDefault). */
function LocalDefault({ identity, rows, onChange }: { identity: Identity; rows: { id: string; name: string; isDefault?: boolean }[]; onChange: () => Promise<void> }) {
  const [err, setErr] = useState("");
  const at = rows.find((r) => r.isDefault);
  if (!rows.length) return <span className="mdp-muted">None</span>;
  const pick = (id: string) => void runnerCall(identity, "models.local.default", { id }).then(() => (setErr(""), onChange()), (e) => setErr(machineError(e)));
  return (
    <>
      <MenuButton className="mdp-pick" label={`This computer's default model: ${at?.name ?? "none"}`} width={260} maxHeight={340} items={() => [{ label: "None", checked: !at, onSelect: () => pick("") }, ...rows.map((r) => ({ label: r.name, checked: !!r.isDefault, onSelect: () => pick(r.id) }))]}>
        <span title={at?.name}>{at ? modelName(at.name) : "None"}</span>
        <Icon name="chevronDown" size={13} />
      </MenuButton>
      {err && (
        <span role="alert" className="mdp-err" title={err}>
          Not saved
        </span>
      )}
    </>
  );
}
