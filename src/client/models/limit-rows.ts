import type { AccountUsage, Limits } from "../../runner/limits.js";
import { ENGINE_NAMES, type EngineTool } from "../../types.js";
import { groupOf, isFiveHour, isWeekly, windowsOf, type Win } from "../limitHistory.js";

/**
 * A tool's or an account's limits as the Limits table's rows: one row with its five hours and its week, and one more under it for
 * each thing it counts apart (a model's own week, Antigravity's Gemini and its Claude). A window of another length (a month, a
 * tool's own allowance) goes under Week, named for what it is, never called a week.
 */
export interface LimitLine {
  /** "" for the account's own; else what this row counts: "Fable", "Gemini". */
  of: string;
  five: Win | null;
  week: Win | null;
  /** What the week column holds when it isn't a week: "of the month", "of Cursor models". */
  weekOf: string;
}

const monthly = (w: Win) => /^month/i.test(w.label) || (!!w.minutes && w.minutes >= 40_000);

export function linesOf(wins: Win[]): LimitLine[] {
  const by = new Map<string, { five: Win | null; week: Win | null }>();
  const at = (of: string) => by.get(of) ?? (by.set(of, { five: null, week: null }), by.get(of)!);
  const rest: Win[] = [];
  for (const w of wins) {
    if (isFiveHour(w)) at(groupOf(w)).five ??= w;
    else if (isWeekly(w)) at(groupOf(w)).week ??= w;
    else rest.push(w);
  }
  const out: LimitLine[] = [...by].map(([of, v]) => ({ of, ...v, weekOf: "" }));
  // A month's or a tool's own allowance: in the account's own row where its week would be, else on a row of its own.
  for (const w of rest.sort((a, b) => b.used - a.used)) {
    const weekOf = monthly(w) ? "of the month" : `of ${w.label.replace(/^./, (c) => (/^[A-Z][a-z]+ [a-z]/.test(w.label) ? c : c.toLowerCase()))}`;
    const own = out.find((l) => !l.of && !l.week && !l.weekOf);
    if (own) Object.assign(own, { week: w, weekOf });
    else if (!out.some((l) => !l.of)) out.unshift({ of: "", five: null, week: w, weekOf });
    else out.push({ of: w.label, five: null, week: w, weekOf: monthly(w) ? "of the month" : "" });
  }
  return out.sort((a, b) => Number(!!a.of) - Number(!!b.of));
}

/** One account's windows, in the shape every tool's are read in: an account's own sign-in says them the way the runner kept them. */
export function accountWins(tool: EngineTool, a: AccountUsage, now = Date.now()): Win[] {
  const ws = a.windows;
  return windowsOf(
    (tool === "claude"
      ? { claudeWindows: ws.map((w) => ({ kind: w.kind, label: w.label, status: w.status ?? null, utilization: w.usedPercent === null ? (w.status === "rejected" ? 1 : null) : w.usedPercent / 100, resetsAt: w.resetsAt, at: w.at })) }
      : { codexWindows: ws }) as unknown as Limits,
    now,
  );
}

/** The plan each tool says it is on, with a capital, and without the tool's name again ("Antigravity Starter Quota"). */
export function planOf(tool: EngineTool, l: Limits | null): string | null {
  const p = !l ? null : tool === "claude" ? l.claudePlan : tool === "codex" ? l.codex?.plan : tool === "cursor" ? l.cursor?.plan : tool === "copilot" ? l.copilot?.plan : l.tools?.[tool]?.plan;
  return p ? planWords(tool, p) : null;
}
export function planWords(tool: EngineTool, plan: string): string {
  const cap = plan.charAt(0).toUpperCase() + plan.slice(1);
  const first = ENGINE_NAMES[tool].split(/\s+/)[0]!.toLowerCase();
  return cap.toLowerCase().startsWith(`${first} `) ? cap.slice(first.length + 1).trim() || cap : cap;
}

/** The newest of a reading's windows, in ms: when the limits on the page were read. 0 with none. */
export function newestReading(l: Limits): number {
  const all = [...(l.claudeWindows ?? []), ...(l.codexWindows ?? []), ...(l.codex ? [l.codex] : []), ...(l.cursor?.windows ?? []), ...(l.copilot?.windows ?? []), ...Object.values(l.tools ?? {}).flatMap((a) => a?.windows ?? []), ...Object.values(l.accounts ?? {}).flatMap((as) => (as ?? []).flatMap((a) => a.windows))];
  return all.reduce((n, w) => Math.max(n, w.at ?? 0), 0);
}
/** "just now", "2 min ago", "at 3:04 PM". */
export function readAgo(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  return `at ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

/** When a window starts over, short: "2h 55m" within the day, "Fri" within the week, "Jan 1" after it. */
export function resetWords(sec: number, now: number): string {
  const ms = sec * 1000 - now;
  if (ms < 86_400_000) {
    const m = Math.max(1, Math.round(ms / 60_000));
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}m` : ""}`;
  }
  const d = new Date(sec * 1000);
  return ms < 6.5 * 86_400_000 ? d.toLocaleDateString("en-US", { weekday: "short" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * When a week starts over, with its time (Arun, 2026-12-22: "give the time of the weekly reset too"): "3h 38m" within the day, "Sun
 * 9:00 AM" within the week, "Dec 29, 9:00 AM" after it.
 */
export function resetAt(sec: number, now: number): string {
  const ms = sec * 1000 - now;
  if (ms < 86_400_000) return resetWords(sec, now);
  const d = new Date(sec * 1000);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return ms < 6.5 * 86_400_000 ? `${d.toLocaleDateString("en-US", { weekday: "short" })} ${time}` : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

/** Credits left, as money is written: "$0.00", never "$-0.00" for a balance a hair under nothing; "-$1.20" when it is overdrawn. */
export function creditWords(usd: number): string {
  const v = Math.abs(usd) < 0.005 ? 0 : usd;
  return `${v < 0 ? "-" : ""}$${Math.abs(v).toFixed(2)} of credits left`;
}

/** One meaning for every limit, whatever the tool: green with room, amber from 70% used, red from 90%. */
export const level = (used: number): "ok" | "warm" | "hot" => (used >= 90 ? "hot" : used >= 70 ? "warm" : "ok");

/** Of the rows read, the one whose fullest window has the most left; none when two tie, or when there is only one. */
export function roomiest(rows: { key: string; wins: Win[]; out: boolean }[]): string | null {
  const read = rows.filter((r) => r.wins.length && !r.out).map((r) => ({ key: r.key, used: Math.max(...r.wins.map((w) => Math.round(w.used))) }));
  if (rows.filter((r) => r.wins.length || r.out).length < 2 || !read.length) return null;
  const low = Math.min(...read.map((r) => r.used));
  const at = read.filter((r) => r.used === low);
  return at.length === 1 && low < 100 ? at[0]!.key : null;
}
