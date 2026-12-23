import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { parseRepo, remoteKey } from "../runner/repo.js";
import type { FolderInfo, GithubRepo } from "../runner/workspace.js";
import { branchName } from "./branch-names.js";
import { GitHubMark } from "./BrandMarks.js";
import FolderWays from "./FolderWays.js";
import { GitHubConnect } from "./GitHubConnect.js";
import { Icon } from "./icons.js";
import { hostApi } from "./local.js";
import { RepoTile } from "./project-folders.js";
import { folderKey, startFrom, type BranchThread, type Pick } from "./start-choice.js";
import { foundBranches, menuRows, type BranchRow, type MenuState } from "./start-menu.js";
import { StatusMark } from "./status-mark.js";
import { loadRecentFolderTimes, loadRecentFolders, saveRecentFolder, type Identity, type RecentSession } from "./storage.js";
import { placeCard, uiZoom, useDismiss } from "./ui.js";
import { cached, folderName, forgetWorkspaceCache, githubRepos, shortPath } from "./Workspace.js";
import "./start-pickers.css";

/**
 * The new thread box's two pickers: which project, and which branch (Arun, 2026-12-22: "design this better and more cleaner and simpler
 * and with proper logic please", "also be able to continue in your already previous branches"). One card for both: a field that finds or
 * names, one list under it, and rows that each do one plain thing. What a branch row means is start-menu.ts.
 */

// ── the card ──────────────────────────────────────────────────────────

interface Row {
  key: string;
  /** What a screen reader says it does. */
  label: string;
  lead?: ReactNode;
  text: string;
  beside?: string | undefined;
  fact?: ReactNode;
  on?: boolean;
  title?: string;
  /** Goes into the folder rather than choosing it. */
  into?: () => void;
  /** Its own card beside it, once it has been lit a moment. */
  tip?: () => ReactNode;
  press: () => void;
}
interface Section {
  key: string;
  head?: ReactNode;
  rows: Row[];
  none?: ReactNode;
  make?: boolean;
}

/** The letters typed, bold where they are in the name. */
function marked(text: string, q: string): ReactNode {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  return i < 0 ? text : (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

function PickerCard({ name, trigger, field, placeholder, q, onQ, find = q, sections, foot, back, ghost, busy, onEnter, onFile, onClose }: { name: string; trigger: HTMLElement | null; /** The field's own name. */ field: string; placeholder: string; q: string; onQ: (q: string) => void; /** What to mark in the names, when it isn't the whole of what is typed. */ find?: string; sections: Section[]; foot?: ReactNode; back?: (() => void) | undefined; /** The rest of the path the lit row would complete. */ ghost?: string; busy?: boolean; /** Enter with nothing to choose yet. */ onEnter?: () => void; /** A folder dropped on it. */ onFile?: ((f: File) => void) | undefined; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  useDismiss(ref, onClose, trigger);
  const rows = sections.flatMap((s) => s.rows);
  const chosen = Math.max(0, rows.findIndex((r) => r.on));
  // The row lit by hand, until the list is another; then the chosen one, or the first of what was found.
  const [lit, setLit] = useState<{ q: string; key: string } | null>(null);
  const held = lit?.q === q ? rows.findIndex((r) => r.key === lit.key) : -1;
  const at = held >= 0 ? held : q ? 0 : chosen;
  const row = rows[at];
  const [tip, setTip] = useState("");
  useEffect(() => {
    setTip("");
    if (!lit || !row?.tip) return;
    const t = setTimeout(() => setTip(row.key), 550);
    return () => clearTimeout(t);
  }, [lit?.key, row?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Under the strip the pill is on, its text under the pill's own; as wide as the strip in a narrow window.
  const strip = (trigger?.closest(".composer-below") ?? trigger)?.getBoundingClientRect();
  const pill = trigger?.getBoundingClientRect();
  const narrow = innerWidth / uiZoom() <= 480 && !!strip;
  const from = strip && pill ? new DOMRect(narrow ? strip.left : pill.left - 6 * uiZoom(), strip.top, narrow ? strip.width : pill.width, strip.height) : undefined;
  const place = placeCard(from, narrow ? strip!.width / uiZoom() : 400, { want: 520, min: 240, gap: 8, prefer: "below" });
  // More than fits: the list ends half way through a row, so it is plain that it goes on.
  useLayoutEffect(() => {
    const el = ref.current;
    const box = list.current;
    if (!el || !box) return;
    el.style.height = "";
    if (box.scrollHeight <= box.clientHeight + 1) return;
    const z = uiZoom();
    const top = box.getBoundingClientRect().top;
    const end = box.clientHeight * z;
    const last = [...box.querySelectorAll(".pk-row")].map((x) => x.getBoundingClientRect()).map((r) => r.top - top + box.scrollTop * z + r.height / 2).filter((mid) => mid <= end).pop();
    if (last) el.style.height = `${el.offsetHeight - (end - last) / z}px`;
  });
  useEffect(() => {
    if (row) list.current?.querySelector(`[id="${CSS.escape(`${id}${row.key}`)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [row?.key, sections.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const end = e.currentTarget.selectionStart === q.length && e.currentTarget.selectionEnd === q.length;
    if (step) {
      e.preventDefault();
      if (rows.length) setLit({ q, key: rows[(at + step + rows.length) % rows.length]!.key });
    } else if (((e.key === "Tab" && !e.shiftKey) || (e.key === "ArrowRight" && end)) && q && row?.into) {
      e.preventDefault();
      row.into();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (busy) return;
      if (row) row.press();
      else onEnter?.();
    }
  };
  return createPortal(
    <div
      ref={ref}
      className="pk"
      role="dialog"
      aria-label={name}
      data-owned-floating
      style={place}
      {...(onFile
        ? {
            onDragOver: (e: DragEvent) => e.preventDefault(),
            onDrop: (e: DragEvent) => {
              e.preventDefault();
              e.stopPropagation();
              const f = e.dataTransfer.files[0];
              if (f) onFile(f);
            },
          }
        : {})}
      onKeyDown={(e) => {
        // One press, one step: what was typed, then the list it went into, then the card.
        if (e.key !== "Escape" || (!q && !back)) return;
        e.preventDefault();
        e.stopPropagation();
        if (q) onQ("");
        else back!();
      }}
    >
      <div className="pk-find">
        {back ? (
          <button type="button" className="pk-back" aria-label="Back" onClick={back}>
            <Icon name="arrowLeft" size={16} />
          </button>
        ) : (
          <Icon name="search" size={16} />
        )}
        <span className="pk-in">
          {ghost && (
            <span className="pk-ghost" aria-hidden>
              <i>{q}</i>
              {ghost}
            </span>
          )}
          <input autoFocus value={q} placeholder={placeholder} spellCheck={false} autoComplete="off" aria-label={field} aria-controls={`${id}list`} {...(row ? { "aria-activedescendant": `${id}${row.key}` } : {})} onChange={(e) => onQ(e.target.value)} onKeyDown={keys} />
        </span>
      </div>
      <div className="pk-list" id={`${id}list`} ref={list}>
        {sections.map((s) => (
          <div key={s.key} className={`pk-sec${s.make ? " make" : ""}`} role="group" {...(s.head ? { "aria-labelledby": `${id}h${s.key}` } : {})}>
            {s.head && (
              <div className="pk-h" id={`${id}h${s.key}`}>
                {s.head}
              </div>
            )}
            {s.rows.map((r) => {
              const button = (
                <button
                  type="button"
                  id={`${id}${r.key}`}
                  tabIndex={-1}
                  className="pk-row"
                  aria-label={r.label}
                  {...(r === row ? { "aria-current": "true" as const } : {})}
                  {...(r.on === undefined ? {} : { "aria-pressed": r.on })}
                  {...(r.title && tip !== r.key ? { title: r.title } : {})}
                  disabled={busy}
                  onMouseMove={lit?.q === q && lit.key === r.key ? undefined : () => setLit({ q, key: r.key })}
                  onClick={r.press}
                >
                  {r.lead}
                  <span className="pk-lead">
                    <span className="pk-n">{marked(r.text, find)}</span>
                    {r.beside && <span className="pk-f beside">{marked(r.beside, find)}</span>}
                    {r.fact && <span className="pk-f">{r.fact}</span>}
                  </span>
                  {r.on && <Icon name="check" size={16} className="pk-ck" />}
                </button>
              );
              return (
                <div key={r.key} className={`pk-item${r.into ? " goes" : ""}`}>
                  {r.tip && tip === r.key ? (
                    <HoverCard open>
                      <HoverCardTrigger asChild>{button}</HoverCardTrigger>
                      <HoverCardContent side="right" align="start" sideOffset={14} className="pk-tip" data-owned-floating>
                        {r.tip()}
                      </HoverCardContent>
                    </HoverCard>
                  ) : (
                    button
                  )}
                  {r.into && (
                    <button type="button" tabIndex={-1} className="pk-go" aria-label={`Look in ${r.text}`} onClick={r.into}>
                      <Icon name="chevronRight" size={14} />
                    </button>
                  )}
                </div>
              );
            })}
            {s.none && <div className="pk-none">{s.none}</div>}
          </div>
        ))}
      </div>
      {foot && <div className="pk-foot">{foot}</div>}
    </div>,
    document.body,
  );
}

// ── projects ──────────────────────────────────────────────────────────

/** The projects worked in last, before the rest by name. */
const LATEST = 5;
/** GitHub's rows under a search of everything; the rest behind its own list. */
const ON_GITHUB = 6;
const PATH = /^(~|\/|[A-Za-z]:[\\/]|\.\.?[\\/])/;
const projectKey = (f: FolderInfo): string => (f.remote ? remoteKey(f.remote) : folderKey(f.home || f.path));

/** One row a repository, the ones worked in last first: what the computer found, and what was picked here before. */
function projectsOf(found: FolderInfo[], mine: FolderInfo[], recents: readonly RecentSession[]): FolderInfo[] {
  const times = loadRecentFolderTimes();
  const rows = new Map(found.map((f) => [projectKey(f), f]));
  const keyAt = new Map(found.map((f) => [folderKey(f.path), projectKey(f)]));
  const used = new Map<string, number>();
  const use = (key: string | undefined, at = 0) => void (key && used.set(key, Math.max(used.get(key) ?? 0, at)));
  for (const f of mine) {
    const key = projectKey(f);
    const had = rows.get(key);
    // Never a worktree: the repository it belongs to. Of two clones, the one picked last.
    if (f.home && f.home !== f.path) had || rows.set(key, { ...f, path: f.home, name: f.home.split(/[\\/]/).pop() || f.name });
    else if (!had || (times[f.path] ?? 0) > (times[had.path] ?? 0)) rows.set(key, f);
    keyAt.set(folderKey(f.path), key);
    use(key, times[f.path]);
  }
  for (const s of recents) if (s.repos?.[0]?.path) use(keyAt.get(folderKey(s.repos[0].path)), s.openedAt);
  return [...rows].map(([key, f], i) => ({ f, i, at: used.get(key) ?? 0 })).sort((a, b) => b.at - a.at || a.i - b.i).map((x) => x.f);
}

export function ProjectPicker({ identity, trigger, current, bare = false, taken = [], adding = false, recents, onPick, onOpening, onClose }: { identity: Identity; trigger: HTMLElement | null; /** The folder picked now. */ current: FolderInfo | null; /** No folder is picked now (a thread that only talks). */ bare?: boolean; /** Folders it works in already, left out when adding one. */ taken?: string[]; /** Another project beside the one picked. */ adding?: boolean; recents: readonly RecentSession[]; /** Null for a new folder of its own, "none" for no folder at all. */ onPick: (f: FolderInfo | null | "none") => void; onOpening?: (opening: boolean) => void; onClose: () => void }) {
  const [q, setQuery] = useState("");
  const [gh, setGh] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const setQ = (v: string) => (setQuery(v), setErr(""));
  const [data, setData] = useState<{ home: string; found: FolderInfo[]; mine: FolderInfo[] } | null>(null);
  const [github, setGithub] = useState<{ available: boolean; account?: string; repos: GithubRepo[] } | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let live = true;
    const one = (p: string) => hostApi<{ folder: FolderInfo }>(identity, `/api/runner/describe?path=${encodeURIComponent(p)}`).then((r) => r.folder, () => null);
    void cached("folders", () => hostApi<{ home?: string; recent: FolderInfo[]; projects?: FolderInfo[] }>(identity, "/api/runner/folders")).then(
      async (r) => {
        const mine = (await Promise.all(loadRecentFolders().map(one))).filter((f): f is FolderInfo => !!f);
        if (live) setData({ home: r.home ?? "", found: r.projects ?? r.recent, mine });
      },
      () => live && setData({ home: "", found: [], mine: [] }),
    );
    void githubRepos(identity).then((g) => live && setGithub(g));
    return () => void (live = false);
  }, [identity, nonce]);

  const choose = (f: FolderInfo) => {
    // Another one added isn't the project to start in next time.
    if (!adding) saveRecentFolder(f.path);
    onPick(f);
    onClose();
  };
  const during = async (key: string, get: () => Promise<FolderInfo>) => {
    setBusy(key);
    setErr("");
    onOpening?.(true);
    try {
      choose(await get());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
      onOpening?.(false);
    }
  };
  const byPath = (p: string) => void during(p, () => hostApi<{ folder: FolderInfo }>(identity, `/api/runner/describe?path=${encodeURIComponent(p)}`).then((r) => r.folder));
  const clone = (repo: string) => void during(repo, () => hostApi<{ folder: FolderInfo }>(identity, "/api/runner/clone", { method: "POST", body: JSON.stringify({ repo }) }).then((r) => (forgetWorkspaceCache(), r.folder)));
  const make = (name: string) => void during("new", async () => {
    const r = await hostApi<{ folder: string }>(identity, "/api/runner/folder.new", { method: "POST", body: JSON.stringify({ name }) });
    forgetWorkspaceCache();
    return (await hostApi<{ folder: FolderInfo }>(identity, `/api/runner/describe?path=${encodeURIComponent(r.folder)}`)).folder;
  });
  const desktop = window.fridayDesktop;
  const openFolder = async () => {
    if (!desktop?.pickFolder) return setQ("~/");
    const p = await desktop.pickFolder();
    if (p) byPath(p);
  };

  // ── a path being typed: that folder, and the ones it could be going on to ──
  const word = q.trim();
  const typing = !gh && PATH.test(word);
  const cut = word.search(/[\\/][^\\/]*$/);
  const part = typing && cut >= 0 ? word.slice(cut + 1) : "";
  const [typed, setTyped] = useState<{ q: string; self: FolderInfo | null; within: FolderInfo[] } | null>(null);
  useEffect(() => {
    if (!typing) return;
    let live = true;
    const parent = cut >= 0 ? word.slice(0, cut + 1) : word;
    const get = <T,>(what: string, p: string) => hostApi<T>(identity, `/api/runner/${what}?path=${encodeURIComponent(p)}`).catch(() => null);
    void Promise.all([get<{ folder: FolderInfo }>("describe", word), get<{ entries: FolderInfo[] }>("browse", parent)]).then(([a, b]) => {
      if (!live) return;
      const self = a?.folder ?? null;
      const within = (b?.entries ?? []).filter((f) => f.name.toLowerCase().startsWith(part.toLowerCase()) && (!self || folderKey(f.path) !== folderKey(self.path)));
      setTyped({ q: word, self, within });
    });
    return () => void (live = false);
  }, [typing, word, identity]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── rows ──
  const all = useMemo(() => (data ? projectsOf(data.found, data.mine, recents) : []), [data, recents]);
  const now = current ? projectKey(current) : "";
  const without = new Set(taken.map(folderKey));
  const listed = (current && !adding && !all.some((f) => projectKey(f) === now) ? [current, ...all] : all).filter((f) => !without.has(folderKey(f.path)));
  const home = data?.home ?? "";
  const where = (p: string) => shortPath(p.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "") || p, home);
  const names = new Map<string, number>();
  for (const f of listed) names.set(folderName(f), (names.get(folderName(f)) ?? 0) + 1);
  const spin = (
    <span className="pk-ic">
      <StatusMark state="working" size="sm" label="" />
    </span>
  );
  const icon = (name: "folder" | "folderOpen" | "folderPlus" | "folderOff") => (
    <span className="pk-ic">
      <Icon name={name} size={16} />
    </span>
  );
  const folderRow = (f: FolderInfo, more: Partial<Row> = {}): Row => ({
    key: `f${f.path}`,
    label: `Use ${folderName(f)} ${f.path}`,
    lead: busy === f.path ? spin : f.isRepo ? <RepoTile name={folderName(f)} /> : icon("folder"),
    text: folderName(f),
    title: f.path,
    ...(f.isRepo ? { tip: () => <Tip identity={identity} f={f} /> } : {}),
    press: () => choose(f),
    ...more,
  });
  const project = (f: FolderInfo): Row => folderRow(f, { on: !adding && !!now && projectKey(f) === now, ...((names.get(folderName(f)) ?? 0) > 1 ? { fact: where(f.path) } : {}) });
  const ghRow = (g: GithubRepo): Row => {
    const [owner = "", name = g.slug] = g.slug.split("/");
    const waiting = busy === g.slug;
    const fact = waiting ? "cloning" : owner.toLowerCase() === github?.account?.toLowerCase() ? "" : owner;
    return { key: `g${g.slug}`, label: `Clone ${g.slug}`, lead: waiting ? spin : <span className="hollow"><RepoTile name={name} /></span>, text: name, ...(fact ? { fact } : {}), title: g.description || g.slug, press: () => clone(g.slug) };
  };
  // No folder at all (Arun, 2026-12-22: "also be able to work in no folder as well"): the agent gets an empty place of its own to stand
  // in (runner/local-api.ts scratchFolder), for a question, a plan or anything that needs no code. Not when adding a second project.
  const noneRow: Row = { key: "none", label: "No folder", lead: icon("folderOff"), text: "No folder", fact: "just the chat", on: bare, press: () => (onPick("none"), onClose()) };
  const low = word.toLowerCase();
  const has = (s: string) => s.toLowerCase().includes(low);
  const here = new Set(listed.filter((f) => f.remote).map((f) => remoteKey(f.remote!)));
  const onGithub = (github?.repos ?? []).filter((g) => !here.has(remoteKey(g.url)) && (!low || has(g.slug)));
  const address = typing ? null : parseRepo(word);
  const sections: Section[] = [];
  const toGithub = () => (setGh(true), setErr(""));
  if (err) sections.push({ key: "err", rows: [], none: <span role="alert" className="err">{err}</span> });
  if (typing) {
    const got = typed?.q === word ? typed : null;
    const slash = word.includes("\\") ? "\\" : "/";
    const into = (f: FolderInfo) => () => setQ(`${cut >= 0 ? word.slice(0, cut + 1) : `${word}${slash}`}${f.name}${slash}`);
    const rows = [
      ...(got?.self ? [folderRow(got.self, part ? { into: () => setQ(`${word}${slash}`) } : { fact: "this folder" })] : []),
      ...(got?.within ?? []).slice(0, 200).map((f) => folderRow(f, { into: into(f) })),
    ];
    sections.push({ key: "path", rows, ...(got && !rows.length ? { none: `There's no folder at ${word}.` } : {}) });
  } else if (gh) {
    const rows = onGithub.map(ghRow);
    if (address && !onGithub.some((g) => g.slug.toLowerCase() === address.slug?.toLowerCase())) rows.unshift({ key: "gaddress", label: `Clone ${address.slug ?? address.name}`, lead: busy === word ? spin : <span className="hollow"><RepoTile name={address.name} /></span>, text: address.slug ?? address.name, press: () => clone(word) });
    sections.push({
      key: "gh",
      rows,
      ...(rows.length
        ? {}
        : {
            none: !github ? (
              "Asking GitHub…"
            ) : !github.available ? (
              <GitHubConnect identity={identity} compact why="Pick from your repos and clone them here." onChange={() => (forgetWorkspaceCache(), setGithub(null), setNonce((n) => n + 1))} />
            ) : word ? (
              `No repo called ${word}.`
            ) : (
              "Every repo on this account is on this computer."
            ),
          }),
    });
  } else if (!word) {
    if (!data) sections.push({ key: "wait", rows: current && !adding ? [project(current)] : [], none: "Looking for your projects…" });
    else if (!listed.length)
      sections.push({
        key: "first",
        rows: [
          { key: "open", label: "Open folder", lead: icon("folderOpen"), text: "Open folder…", press: () => void openFolder() },
          { key: "clone", label: "Clone from GitHub", lead: <span className="pk-ic"><GitHubMark size={16} /></span>, text: "Clone from GitHub…", press: toGithub },
          ...(adding ? [] : [{ key: "new", label: "New folder", lead: icon("folderPlus"), text: "New folder", on: !current && !bare, press: () => (onPick(null), onClose()) }, noneRow]),
        ],
      });
    else {
      sections.push({ key: "latest", rows: [...listed.slice(0, LATEST).map(project), ...(adding ? [] : [noneRow])] });
      const rest = listed.slice(LATEST).sort((a, b) => folderName(a).localeCompare(folderName(b), undefined, { sensitivity: "base" }));
      if (rest.length) sections.push({ key: "other", head: <span>Other projects</span>, rows: rest.map(project) });
    }
  } else {
    const same = address ? listed.filter((f) => f.remote && remoteKey(f.remote) === remoteKey(address.url)) : [];
    const named = listed.filter((f) => has(folderName(f)));
    const mine = [...new Set([...same, ...named.filter((f) => folderName(f).toLowerCase().startsWith(low)), ...named, ...(named.length ? [] : listed.filter((f) => has(f.path)))])];
    const theirs = onGithub.slice(0, ON_GITHUB);
    if (mine.length) sections.push({ key: "mine", rows: mine.map(project) });
    if (!adding && low.length >= 2 && ("no folder".startsWith(low) || low === "none")) sections.push({ key: "none", rows: [noneRow] });
    const rows = theirs.map(ghRow);
    if (address && !same.length && !theirs.some((g) => g.slug.toLowerCase() === address.slug?.toLowerCase())) rows.unshift({ key: "gaddress", label: `Clone ${address.slug ?? address.name}`, lead: busy === word ? spin : <span className="hollow"><RepoTile name={address.name} /></span>, text: address.slug ?? address.name, press: () => clone(word) });
    if (onGithub.length > theirs.length) rows.push({ key: "gmore", label: "Show every match on GitHub", lead: <span className="pk-ic" />, text: `${onGithub.length - theirs.length} more`, press: toGithub });
    if (rows.length) sections.push({ key: "gh", head: <span>On GitHub</span>, rows });
    if (!mine.length && !rows.length) sections.push(!data ? { key: "wait", rows: [], none: "Looking for your projects…" } : { key: "new", rows: [{ key: "create", label: `Create ${word}`, lead: busy === "new" ? spin : icon("folderPlus"), text: `Create ${word} in ${shortPath([home || "~", "Friday", "Projects"].join(home.includes("\\") ? "\\" : "/"), home)}`, press: () => make(word) }] });
  }
  const first = typing && typed?.q === word && !typed.self && part ? typed.within[0] : undefined;
  const empty = !gh && !word && !!data && !listed.length;
  return (
    <PickerCard
      name={adding ? "Add a project" : "Project"}
      trigger={trigger}
      field="Search repos"
      placeholder={gh ? "Find a repo or paste its address" : "Find a project or type a path"}
      q={q}
      onQ={setQ}
      find={typing ? part : word}
      sections={sections}
      busy={!!busy}
      {...(first ? { ghost: first.name.slice(part.length) } : {})}
      {...(gh ? { back: () => (setGh(false), setQ("")) } : {})}
      onEnter={() => typing && byPath(word)}
      // Dropped from Finder or Explorer: worked in where it is.
      {...(desktop ? { onFile: (f: File) => ((p) => p && byPath(p))(desktop.pathForFile(f)) } : {})}
      onClose={onClose}
      foot={
        gh || empty ? undefined : (
          <>
            <button type="button" onClick={() => void openFolder()}>
              <Icon name="folderOpen" size={15} />
              Open folder…
            </button>
            <button type="button" onClick={() => (setQ(""), toGithub())}>
              <GitHubMark size={15} />
              Clone from GitHub…
            </button>
            {!adding && (
              <button type="button" onClick={() => (onPick(null), onClose())}>
                <Icon name="folderPlus" size={15} />
                New folder
              </button>
            )}
          </>
        )
      }
    />
  );
}

/** Where a project is, and how its repo works, beside its row. */
function Tip({ identity, f }: { identity: Identity; f: FolderInfo }) {
  return (
    <>
      <p className="pk-tip-path">{f.path}</p>
      <FolderWays identity={identity} folder={f.path} />
    </>
  );
}

// ── branches ──────────────────────────────────────────────────────────

/** Matches in sight of each kind while typing; the rest a press away. */
const SHOWN = 6;

export function BranchPicker({ trigger, state, onPick, onOpen, onClose }: { trigger: HTMLElement | null; /** Null while the repository is still being read. */ state: MenuState | null; onPick: (p: Pick) => void; /** The thread at work on a branch, opened instead of a second agent put on it. */ onOpen: (t: BranchThread) => void; onClose: () => void }) {
  const [q, setQuery] = useState("");
  const [every, setEvery] = useState("");
  const setQ = (v: string) => (setQuery(v), setEvery(""));
  const word = q.trim();
  const pick = (p: Pick) => (onPick(p), onClose());
  const sections: Section[] = [];
  if (!state) sections.push({ key: "wait", rows: [], none: "Reading the branches…" });
  else {
    const kept = state.pick.name;
    const base = startFrom({}, state.facts, state.threads);
    const row = (r: BranchRow): Row => {
      const beside = r.beside ?? (word && r.label !== r.branch && !r.label.toLowerCase().includes(word.toLowerCase()) ? r.branch : undefined);
      const doing = r.does === "open" ? `Open ${r.label}, working on ${r.branch}` : `${r.does === "on" ? "Continue on" : "New branch from"} ${r.label === r.branch ? r.branch : `${r.label}, ${r.branch}`}${r.fact ? `, ${r.fact}` : ""}`;
      return {
        key: `${r.does === "from" ? "n" : "c"}${r.branch}`,
        label: doing,
        text: r.label,
        beside,
        title: r.does === "open" ? `${r.branch}: opens the thread working on it` : r.branch,
        ...(r.working ? { fact: <><StatusMark state="working" size="sm" label="" />working</> } : r.fact ? { fact: r.fact } : {}),
        on: r.on,
        press: () => (r.does === "open" ? (onOpen(r.thread!), onClose()) : r.does === "on" ? pick({ on: r.branch }) : pick({ ...(r.branch === base ? {} : { from: r.branch }), ...(kept ? { name: kept } : {}) })),
      };
    };
    const some = (key: string, rows: BranchRow[]): Row[] => {
      const shown = every === key || rows.length <= SHOWN + 1 ? rows : rows.slice(0, SHOWN);
      return [...shown.map(row), ...(shown.length < rows.length ? [{ key: `more${key}`, label: `Show ${rows.length - shown.length} more`, text: `${rows.length - shown.length} more`, press: () => setEvery(key) }] : [])];
    };
    const head = kept ? (
      <>
        <span>{kept} from</span>
        <button type="button" className="pk-act" onClick={() => onPick(state.pick.from ? { from: state.pick.from } : {})}>
          Clear name
        </button>
      </>
    ) : (
      <span>New branch from</span>
    );
    if (!word) {
      const { from, on } = menuRows(state);
      sections.push({ key: "from", head, rows: from.map(row) });
      if (on.length) sections.push({ key: "on", head: <span>Continue on</span>, rows: on.map(row) });
    } else {
      const found = foundBranches(state, word, branchName);
      if (found.on.length) {
        sections.push({ key: "on", head: <span>Continue on</span>, rows: some("on", found.on) });
        sections.push({ key: "from", head: <span>New branch from</span>, rows: some("from", found.from) });
      }
      const c = found.create;
      if (c) sections.push({ key: "make", make: true, rows: [{ key: "create", label: `Create ${c.name} from ${c.from}`, text: `Create ${c.name} from ${c.from}`, press: () => pick({ ...(state.pick.from ? { from: state.pick.from } : {}), name: c.name }) }] });
      else if (found.cannot || !found.on.length) sections.push({ key: "none", rows: [], none: found.cannot ?? `No branch called ${word}.` });
    }
  }
  return <PickerCard name="Branch" trigger={trigger} field="Find or name a branch" placeholder="Find or name a branch" q={q} onQ={setQ} find={word} sections={sections} onClose={onClose} />;
}
