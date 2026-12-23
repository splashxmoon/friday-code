import { useEffect, useRef, useState } from "react";
import { dangerOutline } from "@/components/dass";
import { SetRow } from "./settings/kit.js";
import { Button, Choice, Switch } from "./settings-kit.js";
import type { Pile, PileId, StorageSettings } from "../runner/storage.js";
import { api } from "./api.js";
import type { Identity } from "./storage.js";
import { Skeleton, useConfirm } from "./ui.js";
import "./settings-storage.css";

/**
 * Settings › Storage (Arun, 2026-11-19: "proper storage management so it doesnt pile up"; storage v2, 2026-12-20: "friday uses up
 * so much disk space when left unchecked"): what Friday keeps on this computer in six plain groups, one button for everything safe
 * to free, each group's own one-tap, and what Friday does by itself. The rules are runner/storage.ts's: a branch is never deleted,
 * uncommitted work waits in the trash, nothing an agent or a process works in is touched, projects are never cleared.
 */
type Measured = {
  piles: Pile[];
  total: number;
  home: string;
  /** When it was measured (the server keeps the last one). */
  at?: number;
  /** Left out by an older runner. */
  due?: number;
  soon?: number;
  disk?: { free: number; size: number } | null;
  packages?: { copies: number; bytes: number };
  can?: number;
  projectsDir?: string;
  settings?: StorageSettings;
};
type Act = "all" | "packages" | "trash" | "cache" | "caches" | "older";
/** What a press is doing, as its button says it. */
const DOING: Record<Act, string> = { all: "Freeing…", packages: "Freeing…", trash: "Emptying…", cache: "Clearing…", caches: "Clearing…", older: "Moving…" };

type GroupId = "workspaces" | "trash" | "projects" | "web" | "caches" | "history" | "other";
const GROUPS: { id: GroupId; label: string; tone: string; piles: PileId[] }[] = [
  { id: "workspaces", label: "Workspaces", tone: "#5b8def", piles: ["copies", "leftover", "older", "spares"] },
  { id: "trash", label: "Trash", tone: "#d85b6a", piles: ["trash", "transcripts"] },
  { id: "projects", label: "Projects", tone: "#8a8f98", piles: ["projects"] },
  { id: "web", label: "Web data", tone: "#3fae8c", piles: ["cache"] },
  { id: "caches", label: "Caches", tone: "#c2a03a", piles: ["index", "notes", "update"] },
  { id: "history", label: "History and screenshots", tone: "#4fb0c6", piles: ["logs", "shots"] },
  { id: "other", label: "Everything else", tone: "#b5b8bf", piles: ["models", "other"] },
];
const TRASH_CHOICES = [
  ["1", "1 GB"],
  ["2", "2 GB"],
  ["5", "5 GB"],
  ["0", "None"],
] as const;

const copiesWord = (n: number) => `${n} ${n === 1 ? "copy" : "copies"}`;

function count(n: number | undefined, word: string) {
  return `${n ?? 0} ${word}${n === 1 ? "" : "s"}`;
}

/** When the figures are from, in words: "just now", "4 minutes ago", "2 hours ago". */
function measuredWhen(at: number): string {
  const min = Math.floor((Date.now() - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} hour${h === 1 ? "" : "s"} ago` : new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) (v /= 1024), i++;
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** A group's size and count from its piles. */
function group(m: Measured, g: (typeof GROUPS)[number]): { bytes: number; count: number } {
  const ps = g.piles.map((id) => m.piles.find((p) => p.id === id)).filter((p): p is Pile => !!p);
  return { bytes: ps.reduce((a, p) => a + p.bytes, 0), count: ps.reduce((a, p) => a + (p.count ?? 0), 0) };
}

export function StorageSection({ identity }: { identity: Identity }) {
  const [m, setM] = useState<Measured | null>(null);
  const [busy, setBusy] = useState<"" | Act>("");
  // Measuring again behind what is shown: the last measurement opens at once, the new one replaces it.
  const [updating, setUpdating] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [ask, confirmUI] = useConfirm();
  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);
  const fail = (e: Error) => live.current && setNote({ ok: false, text: e.message || "Storage couldn't be measured." });
  const refresh = () => {
    setUpdating(true);
    return api<Measured>(identity, "/api/storage?fresh=1")
      .then((r) => live.current && setM(r), fail)
      .finally(() => live.current && setUpdating(false));
  };
  useEffect(() => {
    void api<Measured>(identity, "/api/storage").then((r) => {
      if (!live.current) return;
      setM(r);
      // Older than a minute: measured again, quietly, with "Updating…" beside the free space.
      if (!r.at || Date.now() - r.at > 60_000) void refresh();
    }, fail);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (what: Act) => {
    setBusy(what);
    setNote(null);
    const before = m?.total ?? 0;
    try {
      const r = await api<Measured & { freed?: number }>(identity, `/api/storage/${what}`, { method: "POST" });
      if (!live.current) return;
      setM(r);
      // What the disk says it got back where the server knows (a cloned node_modules shares blocks, so du would say more), else
      // what the measurement went down by.
      const freed = r.freed && r.freed > 0 ? r.freed : Math.max(0, before - r.total);
      setNote({ ok: true, text: freed > 0 ? `Freed ${bytes(freed)}` : "Nothing more to free right now" });
    } catch (e) {
      fail(e as Error);
    } finally {
      if (live.current) setBusy("");
    }
  };
  const settings = m?.settings;
  // A setting that didn't save goes back, and its own row says why (settings-7: the switch stayed on, the word was in the top card).
  const [unsaved, setUnsaved] = useState<{ key: keyof StorageSettings; text: string } | null>(null);
  const set = async (patch: Partial<StorageSettings>) => {
    if (!m?.settings) return;
    const before = m.settings;
    setM({ ...m, settings: { ...m.settings, ...patch } });
    try {
      const r = await api<{ settings: StorageSettings }>(identity, "/api/storage/settings", { method: "POST", body: JSON.stringify(patch) });
      if (live.current) setM((x) => (x ? { ...x, settings: r.settings } : x)), setUnsaved(null);
    } catch (e) {
      if (!live.current) return;
      setM((x) => (x ? { ...x, settings: before } : x));
      setUnsaved({ key: Object.keys(patch)[0] as keyof StorageSettings, text: (e as Error).message || "Try again." });
    }
  };
  const subOr = (key: keyof StorageSettings, sub: string | undefined) => (unsaved?.key === key ? <span className="sto-unsaved" role="alert">Didn't save: {unsaved.text}</span> : sub);

  // A folder in Finder (the system's file manager elsewhere), from the desktop app.
  const desk = (window as { fridayDesktop?: { openIn?(target: string, path: string): Promise<{ ok: boolean; error?: string }> } }).fridayDesktop;
  const show = async (dir: string) => {
    if (!desk?.openIn) return;
    const r = await desk.openIn("files", dir).catch((e: Error) => ({ ok: false, error: e.message }));
    if (!r.ok) setNote({ ok: false, text: r.error || "The folder couldn't be shown." });
  };
  const mac = /Mac/.test(navigator.platform);

  const groups = m ? GROUPS.map((g) => ({ ...g, ...group(m, g) })) : [];
  const pile = (id: PileId) => m?.piles.find((p) => p.id === id);
  // An older runner says no `can`: what its clean-up would clear, as before.
  const can = m?.can ?? m?.due ?? pile("leftover")?.bytes ?? 0;
  const packages = m?.packages?.bytes ?? 0;
  const older = pile("older");
  const lastLow = settings?.last && Date.now() - settings.last.at < 7 * 86_400_000 ? settings.last : null;
  const disk = m?.disk;

  return (
    <>
      {/* The total, the disk's free space, the bar, and the one button for everything that's safe (the 2026-12-20 mockup). */}
      <div className="set-card2 sto-card2">
        <div className="sto-sum" aria-busy={!m || updating || !!busy}>
          <div className="sto-total">
            {m ? <b>{bytes(m.total)}</b> : <Skeleton w={120} h={30} r={8} />}
            <span className="sto-where" role="status">
              {m ? (
                <>
                  {disk ? <span>{bytes(disk.free)} free on this disk</span> : null}
                  <span className="sto-when">{updating ? "Updating…" : m.at ? `measured ${measuredWhen(m.at)}` : ""}</span>
                </>
              ) : (
                "Adding up what Friday keeps…"
              )}
            </span>
          </div>
          <div className="sto-bar" role="img" aria-label={m ? `Storage by kind: ${groups.filter((g) => g.bytes > 0).map((g) => `${g.label} ${bytes(g.bytes)}`).join(", ")}` : "Measuring"}>
            {m && m.total > 0 && groups.map((g) => (g.bytes > 0 ? <i key={g.id} style={{ flexGrow: g.bytes, background: g.tone }} title={`${g.label}: ${bytes(g.bytes)}`} /> : null))}
          </div>
          <div className="sto-free">
            <span className="sto-free-text">
              {note ? <span className={note.ok ? "sto-done" : "set-row-sub-bad"}>{note.text}</span> : m ? (can > 0 ? `${bytes(can)} can go now` : "Nothing to free right now") : ""}
              {!note && lastLow ? <span className="sto-low">Freed {bytes(lastLow.freed)} when the disk was low, {measuredWhen(lastLow.at)}</span> : null}
            </span>
            <Button size="sm" disabled={!m || !!busy || can <= 0} onClick={() => void act("all")}>
              {busy === "all" ? DOING.all : can > 0 ? `Free ${bytes(can)}` : "Free"}
            </Button>
          </div>
        </div>
      </div>

      {/* Each group, with what it can do on its own. */}
      <div className="set-card2 sto-rows">
        {!m &&
          [62, 48, 40, 54, 44].map((w, i) => (
            <div key={i} className="sto-sk" aria-hidden="true">
              <div>
                <Skeleton w={`${w}%`} h={13} />
                <Skeleton w={`${w + 22}%`} h={11} />
              </div>
              <Skeleton w={56} h={13} />
            </div>
          ))}
        {m &&
          groups.map((g) => {
            const label = (
              <span className="sto-label">
                <i style={{ background: g.tone }} aria-hidden="true" />
                {g.label}
              </span>
            );
            const size = <span className="sto-size">{bytes(g.bytes)}</span>;
            if (g.id === "workspaces")
              return (
                <SetRow key={g.id} label={label} sub={`${copiesWord(g.count)}${packages > 0 ? ` · ${bytes(packages)} in packages` : ""}`} help="Copies of your folders for threads. Packages and build folders in ones unused for a day can be freed; files and branches stay, and node_modules links back to the main checkout's where it can.">
                  {size}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!!busy || packages <= 0}
                    onClick={() =>
                      ask({
                        title: "Free packages in idle workspaces?",
                        body: `${bytes(packages)} of node_modules and build folders in ${count(m.packages?.copies, "workspace")} unused for a day. Their files and branches stay. One an agent or a program is using is left alone.`,
                        action: "Free packages",
                        danger: false,
                        onConfirm: () => act("packages"),
                      })
                    }
                  >
                    {busy === "packages" ? DOING.packages : "Free packages"}
                  </Button>
                </SetRow>
              );
            if (g.id === "trash")
              return (
                <SetRow key={g.id} label={label} sub={settings && settings.trashLimitGB > 0 ? `7 days · ${settings.trashLimitGB} GB limit` : "7 days"} help="Copies that had uncommitted work, and conversations of removed copies. Their work was saved on a branch first.">
                  {size}
                  <Button
                    variant="outline"
                    size="sm"
                    className={dangerOutline}
                    disabled={!(pile("trash")?.bytes ?? 0) || !!busy}
                    onClick={() =>
                      ask({
                        title: "Empty the trash?",
                        body: `${bytes(pile("trash")?.bytes ?? 0)} is deleted for good. Branches, and what was committed on them, stay.`,
                        action: "Empty trash",
                        onConfirm: () => act("trash"),
                      })
                    }
                  >
                    {busy === "trash" ? DOING.trash : "Empty"}
                  </Button>
                </SetRow>
              );
            if (g.id === "projects")
              return (
                <SetRow key={g.id} label={label} sub={`${count(g.count, "folder")} · never cleared`} help="Folders Friday made for threads started without one. Empty ones go to the trash; the rest are yours.">
                  {size}
                  {desk?.openIn && m.projectsDir ? (
                    // Off with none yet, as the other empty rows are: the folder isn't made until a first project (settings-31).
                    <Button variant="outline" size="sm" disabled={!g.count} title={g.count ? undefined : "No projects yet"} onClick={() => void show(m.projectsDir!)}>
                      Show
                    </Button>
                  ) : null}
                </SetRow>
              );
            if (g.id === "web")
              return (
                <SetRow key={g.id} label={label} sub="Browser and Preview" help="Pages and scripts the Browser and the Preview keep, 256 MB each at most. Sign-ins are kept.">
                  {size}
                  <Button variant="outline" size="sm" disabled={!g.bytes || !!busy} onClick={() => void act("cache")}>
                    {busy === "cache" ? DOING.cache : "Clear"}
                  </Button>
                </SetRow>
              );
            if (g.id === "caches")
              return (
                <SetRow key={g.id} label={label} sub="Change tracking, repo notes, update" help="What Friday keeps per folder to show changes fast, and the last update's download. Made again when needed.">
                  {size}
                  <Button variant="outline" size="sm" disabled={!g.bytes || !!busy} onClick={() => void act("caches")}>
                    {busy === "caches" ? DOING.caches : "Clear"}
                  </Button>
                </SetRow>
              );
            if (g.id === "history")
              return (
                <SetRow key={g.id} label={label} sub="Go with their session">
                  {size}
                </SetRow>
              );
            return (
              <SetRow key={g.id} label={label} sub="Settings, uploads, voice models">
                {size}
                {desk?.openIn ? (
                  <Button variant="ghost" size="sm" onClick={() => void show(m.home)}>
                    {mac ? "Show in Finder" : "Show folder"}
                  </Button>
                ) : null}
              </SetRow>
            );
          })}
        {/* Copies no session here names, untouched three days: only ever on the person's word (storage.ts retireOlder). */}
        {m && older && older.bytes > 0 ? (
          <SetRow label="Older copies" sub={`${count(older.count, "folder")} no thread uses · ${bytes(older.bytes)}`}>
            <Button
              variant="outline"
              size="sm"
              disabled={!!busy}
              onClick={() =>
                ask({
                  title: `Move ${older.count === 1 ? "1 older copy" : `${older.count ?? 0} older copies`} to the trash?`,
                  body: "Each one's committed work stays on its branch. Uncommitted changes wait a week in the trash. A copy an agent is working in now is left alone.",
                  action: "Move to trash",
                  danger: false,
                  icon: "trash",
                  onConfirm: () => act("older"),
                })
              }
            >
              {busy === "older" ? DOING.older : "Move to trash"}
            </Button>
          </SetRow>
        ) : null}
      </div>

      {/* What Friday does by itself. */}
      {settings ? <p className="sto-h">By itself</p> : null}
      {settings ? (
        <div className="set-card2 sto-rows" aria-label="By itself" role="group">
          <SetRow label="Clean up by itself" sub={subOr("auto", "At start and every 6 hours")} htmlFor="sto-auto">
            <Switch id="sto-auto" checked={settings.auto} onCheckedChange={(on) => void set({ auto: on })} />
          </SetRow>
          <SetRow label="When the disk is low" sub={subOr("lowDisk", `Under ${settings.lowDiskGB} GB free`)} htmlFor="sto-low">
            <Switch id="sto-low" checked={settings.lowDisk} onCheckedChange={(on) => void set({ lowDisk: on })} />
          </SetRow>
          <SetRow label="Trash limit" setting="trash-limit" sub={subOr("trashLimitGB", undefined)} help="Over it, the oldest copies go first, never one from the last day, and only ones whose work is saved on a branch. Projects and conversations always keep their 7 days.">
            <Choice label="Trash limit" value={String(settings.trashLimitGB) as (typeof TRASH_CHOICES)[number][0]} options={TRASH_CHOICES} onChange={(v) => void set({ trashLimitGB: Number(v) })} />
          </SetRow>
        </div>
      ) : null}
      {confirmUI}
    </>
  );
}
