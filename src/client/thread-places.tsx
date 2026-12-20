// Which of your computers a linked thread runs on, picked by the person (Arun, 2026-12-19: "add more orchestration controls like
// starting threads or stuff on different machines"): the plan card's "Runs on" pill before Start (ThreadSplit.tsx), and the live
// card's ⋯ per thread while they run (group-strip.tsx SplitLive). Shown only once another computer is linked; with one, nothing
// changes.

import { useEffect, useState } from "react";
import { call, lastSeen } from "./Computers.js";
import { knownComputers, refreshComputers } from "./continue-on.js";
import { ENGINE_NAMES, type EngineTool } from "../types.js";
import { MenuButton, type MenuItem } from "./ui.js";
import { Icon, type IconName } from "./icons.js";
import { isLocal } from "./edition.js";

export interface PlaceOpt {
  /** "here" for this computer, else a linked computer's id (what SplitThread.computer and group.act link take). */
  id: string;
  name: string;
  here: boolean;
  connected: boolean;
  /** The line under its name: "This computer", the coding tools signed in there, or how long it has been offline. */
  line: string;
  /**
   * Found here but not one of your computers yet (local/machines.ts foundPlaces): a VM, an ~/.ssh/config host, one of your Tailscale
   * machines, or a new VM. Picked, it is set up and linked on a card in the chat, and the thread starts there once it is.
   */
  found?: "vm" | "ssh" | "tailnet" | "new-vm";
}

let found: PlaceOpt[] = [];
let finding: Promise<void> | null = null;
/** What "Runs on" offers beyond your computers, read again with them. */
const refreshFound = (): Promise<void> =>
  !isLocal()
    ? Promise.resolve()
    : (finding ??= call<{ found: { id: string; kind: "vm" | "ssh" | "tailnet" | "new-vm"; name: string; line: string }[] }>("/api/computers/found")
        .then((r) => void (found = r.found.map((f) => ({ id: f.id, name: f.name, here: false, connected: true, line: f.line, found: f.kind }))))
        .catch(() => {})
        .finally(() => (finding = null)));
/** A place's name from its id alone, for one an agent named that isn't in the lists here: "ssh:arun@box" reads "box". */
export const placeName = (id: string): string =>
  id === "new-vm" ? "New Linux VM" : /^(ssh|tailnet):/.test(id) ? id.slice(id.indexOf(":") + 1).replace(/^[^@]*@/, "").replace(/\..*$/, "") : /^vm:[^:]+:/.test(id) ? id.split(":").slice(2).join(":") : "Another computer";
const FOUND_ICON: Record<NonNullable<PlaceOpt["found"]>, IconName> = { vm: "box", ssh: "terminal", tailnet: "globe", "new-vm": "plus" };

const toolWords = (tools: readonly { tool: string; name: string; loggedIn?: boolean | null }[]) =>
  tools
    .filter((t) => t.loggedIn !== false)
    .map((t) => ENGINE_NAMES[t.tool as EngineTool] ?? t.name)
    .slice(0, 3)
    .join(", ");

/** Your computers, this one first, then what was found to set up; null while there is nowhere but here (or nothing is read yet). */
export function placeOpts(): PlaceOpt[] | null {
  const k = knownComputers();
  if (!k?.computers.length && !found.length) return null;
  const here: PlaceOpt[] = k?.here ? [{ id: "here", name: k.here.name, here: true, connected: true, line: "This computer" }] : [];
  return [
    ...here,
    ...(k?.computers ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      here: false,
      connected: c.connected,
      line: !c.connected ? `Offline · seen ${lastSeen(c.seen)}` : toolWords(c.tools) || "Connected",
    })),
    ...found,
  ];
}

/** placeOpts, read again every 15 seconds while shown: a computer going offline greys out in the open menu's next read. */
export function usePlaceOpts(): PlaceOpt[] | null {
  const [, tick] = useState(0);
  useEffect(() => {
    const read = () => void Promise.all([refreshComputers(), refreshFound()]).then(() => tick((n) => n + 1));
    read();
    const t = setInterval(read, 15_000);
    return () => clearInterval(t);
  }, []);
  return placeOpts();
}

/** The menu's rows: each computer, the picked one ticked, offline ones greyed with when they were last seen. */
export function placeItems(opts: readonly PlaceOpt[], picked: string | undefined, onPick: (id: string) => void, heading = "Runs on"): MenuItem[] {
  const row = (o: PlaceOpt): MenuItem => ({
    label: o.name,
    icon: o.found ? FOUND_ICON[o.found] : "monitor",
    sub: o.line,
    ...(o.found && o.found !== "new-vm" ? { hint: "Set up" } : {}),
    ...(picked !== undefined ? { checked: picked === o.id } : {}),
    ...(o.connected ? {} : { disabled: true }),
    onSelect: () => onPick(o.id),
  });
  const mine = opts.filter((o) => !o.found);
  const more = opts.filter((o) => o.found && o.found !== "new-vm");
  const make = opts.filter((o) => o.found === "new-vm");
  return [
    { heading },
    ...mine.map(row),
    ...(more.length ? [{ heading: "Found, not linked yet" }, ...more.map(row)] : []),
    ...make.map(row),
  ];
}

/** Each thread its own computer in turn, the connected ones only, this one first: "Spread across computers". */
export function spread(opts: readonly PlaceOpt[], n: number): string[] {
  const on = opts.filter((o) => o.connected && !o.found);
  return Array.from({ length: n }, (_, i) => on[i % Math.max(1, on.length)]?.id ?? "here");
}

/**
 * The plan card's pill: the computer picked for a thread, or "Any computer" (Friday places it, as before). Its menu lists your
 * computers and, for the whole split, Spread across computers.
 */
export function PlacePill({ opts, picked, onPick, onSpread, title }: { opts: readonly PlaceOpt[]; picked: string | undefined; onPick: (id: string | undefined) => void; onSpread?: () => void; title: string }) {
  const name = picked ? (opts.find((o) => o.id === picked)?.name ?? placeName(picked)) : "Any computer";
  const items: MenuItem[] = [
    ...placeItems(opts, picked ?? "", onPick),
    { label: "Any computer", sub: "Friday picks one with room", icon: "compass", checked: !picked, onSelect: () => onPick(undefined) },
    ...(onSpread ? [{ heading: "Every thread" }, { label: "Spread across computers", icon: "gitFork" as const, onSelect: onSpread }] : []),
  ];
  return <MenuButton className="menu-pill tsp-run tsp-where" label={`${title} runs on ${name}`} text={name} mark={<Icon name="monitor" size={12} />} items={() => items} width={280} maxHeight={340} />;
}
