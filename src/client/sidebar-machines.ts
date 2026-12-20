import { useEffect, useState } from "react";
import { call, type State } from "./Computers.js";
import { isLocal } from "./edition.js";

/**
 * Your computers as the sidebar's cards file threads under them (Arun, 2026-12-19, mock B: "threads filed under their computer"):
 * each one's name and whether it is linked now, read every 10 seconds while a card shows a thread on another computer, one read
 * shared by every card.
 */

let known: State | null = null;
const seen = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

const read = () =>
  void call<State>("/api/computers").then(
    (s) => ((known = s), seen.forEach((f) => f())),
    () => {},
  );

export function useMachines(on: boolean): State | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on || !isLocal()) return;
    const f = () => tick((n) => n + 1);
    seen.add(f);
    if (!timer) (read(), (timer = setInterval(read, 10_000)));
    return () => {
      seen.delete(f);
      if (!seen.size && timer) (clearInterval(timer), (timer = undefined));
    };
  }, [on]);
  return known;
}

/** This computer, in the words its system uses: "This Mac", "This PC", else "This computer". */
export const hereWord = (platform: string | undefined): string => (platform === "darwin" ? "This Mac" : platform === "win32" ? "This PC" : "This computer");

/** Whether a computer by the name a thread's lane gives is linked now: unknown while the list hasn't come back or doesn't name it. */
export const machineOnline = (s: State | null, name: string): boolean | undefined => {
  const c = s?.computers.find((x) => x.name === name);
  return c ? c.connected : undefined;
};

/**
 * A thread's computer by the name you gave it (Arun, 2026-12-19: "it should say MacM4 and not just Mac"). A lane on another computer
 * can name it by what that computer calls itself (its host name, the workspace's `machine`), not its name here: matched to the linked
 * computer with that host. This computer's own host name is "" (this computer), so one computer is never two headings.
 */
export const machineNamed = (s: State | null, raw: string): string => {
  if (!raw || !s) return raw;
  const bare = (x: string | undefined) => (x ?? "").replace(/\.local$/i, "").toLowerCase();
  if (s.computers.some((c) => c.name === raw)) return raw;
  const by = s.computers.find((c) => bare((c as { host?: string }).host) === bare(raw));
  if (by) return by.name;
  if (s.here && bare(s.here.name) === bare(raw)) return "";
  return raw;
};
