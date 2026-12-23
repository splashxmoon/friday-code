import { useEffect, useSyncExternalStore } from "react";
import type { RecentSession, RepoUse } from "./storage.js";

/** Project folders as the sidebar's cards read them: a repo by its folder, two "web"s in different folders as two cards. */

/** A folder as the page compares them: no trailing slash, any case (the server's folderKey resolves links too). */
// macOS's /var, /tmp and /etc are links into /private: a folder read through its link (the runner's real path) is the same one.
export const normFolder = (x: string) => x.replace(/[\\/]+$/, "").replace(/^\/private(?=\/(?:var|tmp|etc)\/)/, "").toLowerCase();
/** Friday's own copies of a project (~/.friday/…) and crew mates' homes (~/Friday/teammates/Ivy): never a project of yours. */
export const isCopyFolder = (x: string) => /[\\/]\.friday[\\/]|[\\/]teammates[\\/]/i.test(x);
/** The folder a folder is in, by its name: "acme" for ~/code/acme/web. */
export const parentWord = (folder: string) => folder.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean).slice(-2, -1)[0] ?? "";
/** A folder's own name: "web" for ~/code/acme/web. */
export const baseWord = (folder: string) => folder.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean).pop() ?? folder;

/** A project's own folder, from its threads: never Friday's copy of it or a crew mate's home. A folder Friday made counts. */
export const ownFolder = (chats: readonly RecentSession[]) => chats.map((c) => c.repos?.[0]).find((u) => !!u?.path && !isCopyFolder(u.path))?.path;

/** Between a repo's name and its folder in a card's key: never in a folder's name. */
const SEP = "@@";
/** The repo name a card key is for. */
export const keyName = (key: string) => key.split(SEP)[0]!;

/**
 * Which card a repo's threads go on: its name, as before, while one folder by that name is in use; with two or more, each folder its
 * own card, the busiest keeping the name alone (so its place and fold stay as they were) and the others the name and their folder.
 * Friday's copies and threads with no folder go with the busiest.
 */
export function repoKeyer(rows: readonly { repos?: RepoUse[] }[]): (u: RepoUse) => string {
  const by = new Map<string, Map<string, number>>();
  for (const r of rows)
    for (const u of r.repos ?? []) {
      if (!u.path || isCopyFolder(u.path)) continue;
      const m = by.get(u.name) ?? new Map<string, number>();
      m.set(normFolder(u.path), (m.get(normFolder(u.path)) ?? 0) + 1);
      by.set(u.name, m);
    }
  const top = new Map([...by].map(([n, m]) => [n, [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]]));
  return (u) => {
    const m = by.get(u.name);
    if (!m || m.size < 2 || !u.path || isCopyFolder(u.path)) return u.name;
    const f = normFolder(u.path);
    return f === top.get(u.name) ? u.name : `${u.name}${SEP}${f}`;
  };
}

export interface RepoGroup {
  key: string;
  name: string;
  /** Its folder on this computer, the first of its threads' own (not a copy). */
  folder?: string;
  chats: RecentSession[];
}

/** Threads filed by their home repo's card, in the order given (Sidebar.tsx's repo cards). */
export function repoGroupsOf(rows: readonly RecentSession[], keyOf: (u: RepoUse) => string = repoKeyer(rows)): RepoGroup[] {
  const by = new Map<string, RepoGroup>();
  for (const r of rows) {
    const u = r.repos?.[0];
    if (!u) continue;
    const key = keyOf(u);
    const g = by.get(key) ?? { key, name: u.name, chats: [] };
    if (!g.folder && u.path && !isCopyFolder(u.path)) g.folder = u.path;
    g.chats.push(r);
    by.set(key, g);
  }
  return [...by.values()];
}

/**
 * The faint word after a project's name when another one shown has the same name: its parent folder's ("web  acme"), only then,
 * never otherwise. `shown` is every project shown, by name and folder.
 */
export function sameNameWord(shown: readonly { name: string; folder?: string }[]): (p: { name: string; folder?: string }) => string {
  const folders = new Map<string, Set<string>>();
  for (const s of shown) {
    const k = s.name.toLowerCase();
    const set = folders.get(k) ?? new Set<string>();
    set.add(s.folder ? normFolder(s.folder) : `?${set.size}`);
    folders.set(k, set);
  }
  return (p) => ((folders.get(p.name.toLowerCase())?.size ?? 0) > 1 && p.folder ? parentWord(p.folder) : "");
}

/**
 * A project's tile hue: one of the kind colours (style.css --k-*), never a state's, keyed on its name as a person reads it (case and
 * punctuation aside), so the same project has the same tile in every place (2026-12-07 audit: a teammate hue made one project's
 * tile amber in the sidebar and coral in a menu, which read as needs-you and failed). A second project shown with the same name, in
 * another folder (its card's key says so), is keyed on its folder too, so the two "web"s have two colours.
 */
const TILE_HUES = ["--k-blue", "--k-violet", "--k-teal", "--k-indigo", "--k-slate", "--k-rose"];
const hueKey = (name: string, folder?: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "") + (folder ? `@${normFolder(folder)}` : "");
const ownHue = (name: string) => [...hueKey(name)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 2166136261) % TILE_HUES.length;
const tileLetter = (name: string) => (name.replace(/^[^A-Za-z0-9]+/, "")[0] ?? "?").toUpperCase();
/** The folder a card's key is for, when it is a second card by its name (repoKeyer): its tile's colour is keyed on it. */
export const keyFolder = (key: string) => key.split(SEP)[1] || undefined;
/** The projects whose tile isn't their name's own hue (useTileHues), by hueKey. */
let moved = new Map<string, number>();
export const tileHue = (name: string, folder?: string) => `var(${TILE_HUES[moved.get(hueKey(name, folder)) ?? ownHue(name)]})`;

/**
 * A project the sidebar shows: its name, its folder when it is the second by that name (`folder`, which keys its tile), and the
 * folder it is in (`at`), which its kept hue is remembered by: which of two "web"s is the second can change as their threads do, and
 * each keeps its own colour through that.
 */
export type TileOf = string | { name: string; folder?: string | undefined; at?: string | undefined };

/**
 * Two projects shown together never share a tile: of two with one letter and one hue ("harbor" and "harbor-api"), one takes the hue
 * before it that no other project of that letter has. A project keeps the hue it was given before (`kept`), so one that arrives or
 * goes never moves another's (2026-12-22 review: harbor-api changed colour when harbor was added); of two new ones, the later by name
 * gives way. Always the same for the same projects and the same `kept`, however they are ordered. Every project's hue, by hueKey.
 */
export function assignHues(shown: readonly TileOf[], kept: ReadonlyMap<string, number> = new Map()): Map<string, number> {
  return new Map(assign(shown, kept).map((x) => [x.key, x.hue]));
}
/** Each project's hue, by the key its tile reads (`key`) and the one it is remembered by (`keep`). */
function assign(shown: readonly TileOf[], kept: ReadonlyMap<string, number>) {
  const all = [...new Map(shown.map((t) => (typeof t === "string" ? { name: t } : t)).map((t) => [hueKey(t.name, t.folder), { name: t.name, keep: hueKey(t.name, t.at ?? t.folder) }])).entries()];
  const byKey = (a: [string, unknown], b: [string, unknown]) => (a[0] < b[0] ? -1 : 1);
  const order = [...all.filter(([, t]) => kept.has(t.keep)).sort(byKey), ...all.filter(([, t]) => !kept.has(t.keep)).sort(byKey)];
  const out: { key: string; keep: string; hue: number }[] = [];
  const taken = new Map<string, Set<number>>();
  for (const [key, t] of order) {
    const had = taken.get(tileLetter(t.name)) ?? new Set<number>();
    taken.set(tileLetter(t.name), had);
    let h = kept.get(t.keep) ?? ownHue(t.name);
    for (let i = 0; had.has(h) && i < TILE_HUES.length; i++) h = (h || TILE_HUES.length) - 1;
    had.add(h);
    out.push({ key, keep: t.keep, hue: h });
  }
  return out;
}
/** The ones of `assignHues` that aren't their name's own hue. */
export function tileHues(shown: readonly TileOf[], kept?: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [key, h] of assignHues(shown, kept)) if (h !== ownHue(key.split("@")[0]!)) out.set(key, h);
  return out;
}

/** The hue each project was given, kept on this computer so it stays its colour (a preference: lost, they are worked out again). */
const KEPT_KEY = "friday.tile-hues";
let kept: Map<string, number> | null = null;
const keptHues = () => {
  if (kept) return kept;
  try {
    const raw = JSON.parse(localStorage.getItem(KEPT_KEY) ?? "{}") as Record<string, unknown>;
    kept = new Map(Object.entries(raw).filter((e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) >= 0 && (e[1] as number) < TILE_HUES.length));
  } catch {
    kept = new Map();
  }
  return kept;
};
const hueWatch = new Set<() => void>();
/** The projects the sidebar shows, so their tiles differ, there and in every menu that draws one, and each keeps its own. */
export function useTileHues(shown: readonly TileOf[]) {
  const all = assign(shown, keptHues());
  const next = new Map(all.filter((x) => x.hue !== ownHue(x.key.split("@")[0]!)).map((x) => [x.key, x.hue]));
  const key = [...next].join();
  const keep = all.map((x) => `${x.keep}:${x.hue}`).join();
  // Set as the list draws, so its tiles are right the first time; the rows it didn't draw again are told after.
  if (key !== [...moved].join()) moved = next;
  useEffect(() => hueWatch.forEach((f) => f()), [key]);
  useEffect(() => {
    const k = keptHues();
    let changed = false;
    for (const { keep: at, hue } of all) if (k.get(at) !== hue) (k.delete(at), k.set(at, hue), (changed = true));
    if (!changed) return;
    // The newest 300 are plenty: one that comes back after that is worked out again.
    for (const old of [...k.keys()].slice(0, Math.max(0, k.size - 300))) k.delete(old);
    try {
      localStorage.setItem(KEPT_KEY, JSON.stringify(Object.fromEntries(k)));
    } catch {
      /* a preference */
    }
  }, [keep]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A folder's mark, as herdr's: its first letter on a tile in one of the kind hues, the same one each time. */
export function RepoTile({ name, folder }: { name: string; /** Its folder, when it is the second project shown by its name (keyFolder). */ folder?: string | undefined }) {
  const hue = useSyncExternalStore((f) => (hueWatch.add(f), () => void hueWatch.delete(f)), () => tileHue(name, folder));
  return (
    <span className="sb-tile" style={{ background: hue }} aria-hidden>
      {tileLetter(name)}
    </span>
  );
}
