import { useEffect, useState } from "react";
import type { UsageDay } from "../../tool-usage.js";
import { spent } from "./activity.js";

/** What each of your own models used since the first of the month, and the last day it did any work. */
export type OwnUse = ReadonlyMap<string, { month: number; last: string }>;

export function useOwnUse(): OwnUse {
  const [use, setUse] = useState<OwnUse>(new Map());
  useEffect(() => {
    let live = true;
    const read = () =>
      document.visibilityState === "visible" &&
      void fetch("/api/workspace/tool-usage?days=31", { credentials: "same-origin" })
        .then((r) => (r.ok ? (r.json() as Promise<{ days: UsageDay[] }>) : null))
        .then((b) => live && b && setUse(ownUse(b.days)), () => {});
    read();
    const t = setInterval(read, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return use;
}

export function ownUse(days: UsageDay[], today = new Date().toISOString().slice(0, 10)): OwnUse {
  const out = new Map<string, { month: number; last: string }>();
  for (const d of days)
    for (const m of d.models ?? []) {
      if (!m.model.startsWith("own:")) continue;
      const id = m.model.slice(4);
      const had = out.get(id) ?? { month: 0, last: "" };
      out.set(id, { month: had.month + (d.day.slice(0, 7) === today.slice(0, 7) ? spent(m) : 0), last: d.day > had.last ? d.day : had.last });
    }
  return out;
}

/** "today", "yesterday", "Dec 14". */
export function lastUsed(day: string, today = new Date().toISOString().slice(0, 10)): string {
  const ago = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  return ago <= 0 ? "today" : ago === 1 ? "yesterday" : new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
