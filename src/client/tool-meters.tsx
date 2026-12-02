import type { ReactNode } from "react";
import type { AccountUsage, Limits, LimitWindow } from "../runner/limits.js";
import { ENGINE_NAMES, type EngineTool } from "../types.js";
import { groupOf, windowsOf, type Win } from "./limitHistory.js";
import type { LocalTool } from "./local.js";
import { formatDate, formatNumber, t as translate, tPlural, useT } from "./i18n/index.js";
import "./tool-meters.css";

/**
 * Settings › Coding tools, as people read it (Arun, 2026-12-02: "redesign this better please... more User focused also display the
 * account email as well in the usage limits and accounts stuff too for easier tracking", design A): who each tool is signed in as,
 * and how much of each of its limits is left, as a bar with when it starts over; and three cards over it all, saying how many are
 * ready, which is lowest, and what waits on the person.
 */

/** One limit as a bar shows it: its name, how much is left, and when it starts over (Unix seconds). */
export interface Meter {
  name: string;
  left: number;
  resetsAt: number | null;
}

const CLAUDE_MINUTES: Record<string, number> = { five_hour: 300, seven_day: 10_080 };

/** A limit's name in a word or two: "5 hours", "Week", "Month", or the tool's own name for it. */
export function meterName(minutes: number | null, label: string): string {
  const period = minutes && minutes >= 40_000 ? "Month" : minutes && minutes >= 10_080 ? "Week" : null;
  if (!period && minutes && minutes >= 60) {
    return tPlural("settings.meters.hours", Math.round(minutes / 60), { one: "{count} hour", other: "{count} hours" });
  }
  switch (period ?? label) {
    case "Month":
    case "Monthly": return translate("settings.meters.month", "Month");
    case "Week":
    case "Weekly": return translate("settings.meters.week", "Week");
    case "5h":
    case "5 hours": return tPlural("settings.meters.hours", 5, { one: "{count} hour", other: "{count} hours" });
    default: return label;
  }
}

/** The shortest and the longest of a set of limits: the two a person watches. */
function twoOf(list: (Meter & { minutes: number | null })[]): Meter[] {
  if (!list.length) return [];
  const by = [...list].sort((a, b) => (a.minutes ?? 1e9) - (b.minutes ?? 1e9));
  const first = by[0]!;
  const last = by.length > 1 ? by[by.length - 1]! : null;
  return (last && last !== first ? [first, last] : [first]).map(({ name, left, resetsAt }) => ({ name, left, resetsAt }));
}

/** A tool's own limits (its main ones, not the per-model weeks beside them). */
export function toolMeters(limits: Limits | null | "none", tool: EngineTool, now = Date.now()): Meter[] {
  const all = windowsOf(limits, now).filter((w: Win) => w.tool === tool);
  const main = all.filter((w) => !groupOf(w));
  return twoOf((main.length ? main : all).map((w) => ({ name: meterName(w.minutes, w.label), left: Math.max(0, Math.round(100 - w.used)), resetsAt: w.resetsAt, minutes: w.minutes })));
}

/** One account's limits, from what its own sign-in said. */
export function accountMeters(u: AccountUsage | undefined, now = Date.now()): Meter[] {
  const ws = (u?.windows ?? []).filter((w: LimitWindow) => w.usedPercent !== null && w.kind !== "overage" && !/opus|sonnet/i.test(w.kind));
  return twoOf(
    ws.map((w) => {
      const minutes = w.windowMinutes ?? CLAUDE_MINUTES[w.kind] ?? null;
      const over = w.resetsAt && w.resetsAt * 1000 <= now;
      return { name: meterName(minutes, w.label ?? w.kind), left: over ? 100 : Math.max(0, Math.round(100 - w.usedPercent!)), resetsAt: over ? null : w.resetsAt, minutes };
    }),
  );
}

/** When a limit starts over, as a person says it: "in 2h 10m" today, "Thu 9:00" this week, "Dec 18" after. */
export function resetWords(resetsAt: number | null, now = Date.now()): string {
  if (!resetsAt) return "";
  const ms = resetsAt * 1000 - now;
  if (ms <= 0) return "";
  if (ms < 24 * 3_600_000) {
    const h = Math.floor(ms / 3_600_000);
    const m = Math.round((ms % 3_600_000) / 60_000);
    if (!h) return translate("settings.meters.inMinutes", "in {minutes}m", { minutes: formatNumber(Math.max(1, m)) });
    if (!m) return translate("settings.meters.inHours", "in {hours}h", { hours: formatNumber(h) });
    return translate("settings.meters.inHoursMinutes", "in {hours}h {minutes}m", { hours: formatNumber(h), minutes: formatNumber(m) });
  }
  const d = new Date(resetsAt * 1000);
  if (ms < 7 * 24 * 3_600_000) return formatDate(d, { weekday: "short", hour: "numeric", minute: "2-digit" });
  return formatDate(d, { month: "short", day: "numeric" });
}

const remaining = (m: Meter) => translate("settings.meters.remaining", "{percent}% of its {window} left", { percent: formatNumber(m.left), window: m.name.toLowerCase() });

/** One limit's bar: how much is left, its name, and when it starts over; green while there's plenty, amber when it runs low. */
export function MeterBar({ m }: { m: Meter }) {
  const t = useT();
  const when = m.left < 100 ? resetWords(m.resetsAt) : "";
  return (
    <span className="cdt-meter" title={when ? t("settings.meters.startsOver", "{left}, starts over {when}", { left: remaining(m), when }) : remaining(m)}>
      <span className="cdt-meter-top">
        <b>{formatNumber(m.left)}%</b>
        <span className="cdt-meter-name">{m.name}</span>
        {when && <i>{t("settings.meters.resets", "resets {when}", { when })}</i>}
      </span>
      <span className={`cdt-bar${m.left <= 25 ? " low" : m.left >= 80 ? " ok" : ""}`} aria-hidden>
        <span style={{ width: `${m.left}%` }} />
      </span>
    </span>
  );
}

/** A row's limits: one or two bars, or that the tool reports none. */
export function Meters({ list, none }: { list: Meter[]; none?: string }) {
  const t = useT();
  if (!list.length) return <span className="cdt-meters cdt-meters-none">{none ?? t("settings.meters.noLimits", "No limits reported")}</span>;
  return (
    <span className="cdt-meters">
      {list.map((m) => (
        <MeterBar key={m.name} m={m} />
      ))}
      {list.length === 1 && <span className="cdt-meter cdt-meter-gap" aria-hidden />}
    </span>
  );
}

/** Who a tool with one sign-in is: its email or login where the tool says, and its plan. */
export function whoOf(t: LocalTool, limits: Limits | null | "none"): string {
  const l = limits && limits !== "none" ? limits : null;
  const who = t.email ?? (t.tool === "cursor" ? l?.cursor?.who : t.tool === "copilot" ? l?.copilot?.who : null) ?? null;
  const plan = t.tool === "claude" ? l?.claudePlan : t.tool === "cursor" ? l?.cursor?.plan : t.tool === "copilot" ? l?.copilot?.plan : l?.tools?.[t.tool]?.plan;
  return [who, plan].filter(Boolean).join(" · ");
}

/** The three cards over the list: how many are ready, which is lowest and when it starts over, and what waits on the person. */
export function ToolsSummary({ tools, limits }: { tools: LocalTool[]; limits: Limits | null | "none" }) {
  const t = useT();
  const installed = tools.filter((t) => t.path);
  const ready = installed.filter((t) => t.loggedIn !== false);
  const l = limits && limits !== "none" ? limits : null;
  let accounts = 0;
  const needs: string[] = [];
  let low: { who: string; m: Meter } | null = null;
  const consider = (who: string, ms: Meter[]) => {
    for (const m of ms) if (!low || m.left < low.m.left) low = { who, m };
  };
  for (const tool of installed) {
    const name = ENGINE_NAMES[tool.tool];
    if (tool.accounts && tool.accounts.length > 1) {
      for (const a of tool.accounts) {
        const who = t("settings.meters.account", "{name}, {account}", { name, account: a.label });
        if (a.loggedIn === false) needs.push(t("settings.meters.signedOut", "{who} is signed out", { who: a.email ? `${who} (${a.email})` : who }));
        else {
          accounts++;
          consider(who, accountMeters(l?.accounts?.[tool.tool as "claude" | "codex"]?.find((u) => u.id === a.id)));
        }
      }
    } else if (tool.loggedIn === false) needs.push(t("settings.meters.signedOut", "{who} is signed out", { who: name }));
    else {
      accounts++;
      consider(name, toolMeters(limits, tool.tool));
    }
  }
  const lowest = low as { who: string; m: Meter } | null;
  const when = lowest && resetWords(lowest.m.resetsAt);
  const card = (tone: string, title: ReactNode, sub: ReactNode) => (
    <div className="cdt-sum-card">
      <span className={`cdt-dot ${tone}`} aria-hidden />
      <span className="cdt-sum-words">
        <b>{title}</b>
        <span>{sub}</span>
      </span>
    </div>
  );
  return (
    <div className="cdt-sum" role="group" aria-label={t("settings.meters.overview", "Your coding tools at a glance")}>
      {card("on", tPlural("settings.meters.ready", ready.length, { one: "{count} tool ready", other: "{count} tools ready" }), tPlural("settings.meters.accounts", accounts, { one: "{count} account signed in", other: "{count} accounts signed in" }))}
      {lowest
        ? card(lowest.m.left <= 25 ? "warn" : "mid", t("settings.meters.lowest", "Lowest: {who}", { who: lowest.who }), when ? t("settings.meters.leftAndReset", "{left} · resets {when}", { left: remaining(lowest.m), when }) : remaining(lowest.m))
        : card("mid", t("settings.meters.limits", "Limits"), t("settings.meters.asReported", "Read as each tool reports them"))}
      {needs.length
        ? card("bad", tPlural("settings.meters.needsYou", needs.length, { one: "{count} needs you", other: "{count} need you" }), needs[0])
        : card("on", t("settings.meters.nothingNeedsYou", "Nothing needs you"), t("settings.meters.allSignedIn", "Every tool is signed in"))}
    </div>
  );
}
