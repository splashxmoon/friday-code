import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { StartBranch, StartFacts } from "../runner/start-plan.js";
import type { FolderInfo } from "../runner/workspace.js";
import { busyInFolder } from "./home-folder.js";
import { Icon } from "./icons.js";
import { hostApi } from "./local.js";
import { RepoTile } from "./project-folders.js";
import { INLINE_REPOS, MoreRepos, RepoChip } from "./repo-chips.js";
import { folderKey, keepPick, keptPick, pillWords, threadsByBranch, type BranchThread, type Pick, type Threads } from "./start-choice.js";
import type { Identity, RecentSession } from "./storage.js";
import { folderName, useExtraDirs } from "./Workspace.js";

/**
 * The row under the new thread box: the project, another beside it, and what the thread does about branches (Arun, 2026-12-22: "design
 * this better and more cleaner and simpler and with proper logic please"). Each pill says what will happen; what it opens is
 * start-pickers.tsx, loaded then (test/client-bundle.test.ts budget).
 */
// Fetched as the pointer or the keyboard comes to the pills, so what is typed right after a press lands in the field.
const pickers = () => import("./start-pickers.js");
const ProjectPicker = lazy(() => pickers().then((m) => ({ default: m.ProjectPicker })));
const BranchPicker = lazy(() => pickers().then((m) => ({ default: m.BranchPicker })));

const NOBODY: ReadonlyMap<string, unknown> = new Map();

export interface Start {
  pick: Pick;
  setPick: (p: Pick) => void;
  /** Null until the repository has been read. */
  facts: StartFacts | null;
  branches: StartBranch[] | null;
  threads: Threads;
  /** A thread is at work in the folder itself. */
  busy: (folder: string) => boolean;
  /** Origin was asked just now and didn't answer. */
  stale: boolean;
  /** Read it again, and ask origin for its main, both beside whatever is being typed. */
  look: () => void;
  ask: () => void;
}

/** What a new thread in this folder starts from, and what was picked for it. Never waited on by the box: Send works before it is in. */
export function useStart(identity: Identity, folder: FolderInfo | null, recents: readonly RecentSession[], atWork: ReadonlyMap<string, unknown> = NOBODY): Start {
  const [pick, set] = useState<Pick>({});
  const [seen, setSeen] = useState<{ at: string; facts: StartFacts; branches: StartBranch[] } | null>(null);
  const [stale, setStale] = useState(false);
  const path = folder?.isRepo ? folder.path : "";
  const now = useRef(path);
  now.current = path;
  // Picked by the person for this folder: what was kept for it no longer comes back over it.
  const chosen = useRef(false);
  const threads = useMemo(() => (folder && path ? threadsByBranch(recents, folder, (sid) => atWork.has(sid)) : new Map<string, BranchThread>()), [path, recents, atWork]); // eslint-disable-line react-hooks/exhaustive-deps
  const repo = folder ? folderKey(folder.home || folder.path) : "";
  const turn = useRef(0);
  const look = () => {
    if (!path) return;
    const mine = ++turn.current;
    void hostApi<{ folder: FolderInfo }>(identity, `/api/runner/describe?path=${encodeURIComponent(path)}&branches=1`).then(
      ({ folder: f }) => {
        if (mine !== turn.current || now.current !== path || !f.start) return;
        const got = { at: path, facts: f.start, branches: f.branches ?? [] };
        setSeen(got);
        const there = (b?: string) => !b || b === got.facts.main || b === got.facts.loose || got.branches.some((x) => x.name === b);
        set((p) => (!chosen.current ? keptPick(repo, got.facts, got.branches, threads) : there(p.on) && there(p.from) ? p : {}));
      },
      () => {},
    );
  };
  const asked = useRef({ path: "", at: 0 });
  const ask = () => {
    if (!path || (asked.current.path === path && Date.now() - asked.current.at < 60_000)) return;
    asked.current = { path, at: Date.now() };
    void hostApi<{ ok: boolean }>(identity, "/api/runner/freshen", { method: "POST", body: JSON.stringify({ path }) }).then((r) => now.current === path && (setStale(!r.ok), look()), () => {});
  };
  useEffect(() => {
    chosen.current = false;
    set({});
    setStale(false);
    if (!path) return;
    look();
    // Back from a terminal or an editor, where the folder may have moved.
    const back = () => look();
    addEventListener("focus", back);
    return () => removeEventListener("focus", back);
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const got = seen?.at === path ? seen : null;
  return {
    pick,
    setPick: (p) => {
      chosen.current = true;
      set(p);
      if (got) keepPick(repo, p, got.facts, threads);
    },
    facts: got?.facts ?? null,
    branches: got?.branches ?? null,
    threads,
    busy: (at) => busyInFolder(at, recents, (sid) => atWork.has(sid)).length > 0,
    stale,
    look,
    ask,
  };
}

export function StartPills({ identity, folder, bare = false, dirs, onDirs, recents, start, fixed, noBranch = false, none, onFolder, onOpening, onThread, onDone }: { identity: Identity; folder: FolderInfo | null; /** No folder at all was picked: the thread only talks. */ bare?: boolean; dirs: string[] | null; onDirs: (d: string[]) => void; recents: readonly RecentSession[]; start: Start; /** A pull request's own branch: said, nothing to choose. */ fixed?: string | undefined; /** The branch is said somewhere else (a continued conversation's card). */ noBranch?: boolean; /** What happens with no project, on its pill. */ none: string; onFolder: (f: FolderInfo | null | "none") => void; onOpening: (on: boolean) => void; /** The thread at work on the branch pressed. */ onThread: (t: BranchThread) => void; /** Picked: back to the message. */ onDone: () => void }) {
  const [open, setOpen] = useState<"project" | "add" | "branch" | null>(null);
  const project = useRef<HTMLButtonElement>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const branch = useRef<HTMLButtonElement>(null);
  const extra = useExtraDirs(identity, folder?.path ?? "", dirs, onDirs);
  const picked = useRef(false);
  const toggle = (which: typeof open) => () => ((picked.current = false), setOpen((v) => (v === which ? null : which)));
  const shut = (from: HTMLElement | null) => () => (setOpen(null), picked.current ? onDone() : from?.focus());
  const others = folder ? extra.dirs : [];
  const n = others.length;
  // A worktree opened by hand: its project, then which one it is.
  const home = folder?.home && folder.home !== folder.path ? folder.home.split(/[\\/]/).filter(Boolean).pop() : "";
  const name = folder ? `${home && home !== folderName(folder) ? `${home}, ` : ""}${folderName(folder)}` : bare ? "No folder" : "New folder";
  const { facts, pick } = start;
  const says = fixed ? { name: fixed, words: "" } : facts ? pillWords(pick, facts, start.threads) : pick.on ? { name: pick.on, words: "" } : { words: "New branch" };
  const words = `${says.name ?? ""}${says.words}${"from" in says ? (says.from ?? "") : ""}`;
  const still = !!fixed || !!facts?.empty;
  const say = (
    <span className="cw-say">
      {says.name && <b>{says.name}</b>}
      {says.words}
      {"from" in says && says.from && <b>{says.from}</b>}
    </span>
  );
  return (
    <span className="cw-where" onPointerEnter={() => void pickers()} onFocus={() => void pickers()}>
      <button
        ref={project}
        type="button"
        className="cw-drop cw-folder"
        aria-haspopup="dialog"
        aria-expanded={open === "project"}
        aria-label={folder ? `Folder: ${name}${n ? `, and ${n} more` : ""}. Change where it works` : `${name}, choose where it works`}
        title={folder ? folder.path : bare ? "No folder: it works in an empty place of its own, for a question or a plan. Choose one to work on code." : none}
        onClick={toggle("project")}
      >
        {folder?.isRepo ? <RepoTile name={home || folderName(folder)} /> : <Icon name={!folder && bare ? "folderOff" : "folder"} size={16} />}
        <span className="cw-drop-text">{name}</span>
        <Icon name="chevronDown" size={14} className="menu-pill-caret" />
      </button>
      {/* Each other project in sight with its own remove; past INLINE_REPOS the first ones and "+N more", which lists them all. */}
      {(n > INLINE_REPOS ? others.slice(0, INLINE_REPOS - 1) : others).map((d) => (
        <RepoChip key={d} path={d} tile onRemove={() => extra.remove(d)} />
      ))}
      {n > INLINE_REPOS && <MoreRepos dirs={others} hidden={n - (INLINE_REPOS - 1)} onRemove={(d) => extra.remove(d)} onAdd={toggle("add")} />}
      {folder && n < 8 && (
        <button ref={plus} type="button" className="cw-plus" aria-haspopup="dialog" aria-expanded={open === "add"} aria-label="Add another repo for it to work in" title="Add another project" onClick={toggle("add")}>
          <Icon name="plus" size={14} />
        </button>
      )}
      {folder?.isRepo && !noBranch && (
        <button
          ref={branch}
          type="button"
          className={`cw-drop cw-branch${still ? " fixed" : ""}`}
          {...(still ? { "aria-disabled": true } : { "aria-haspopup": "dialog" as const, "aria-expanded": open === "branch" })}
          aria-label={`Branch: ${words}${still ? "" : ". Change the branch"}`}
          title={fixed ? "The pull request's own branch: what is committed here belongs to it" : facts?.empty ? "Nothing is committed here yet" : pick.on ? `Goes on with ${pick.on}` : words}
          onClick={still ? undefined : () => (toggle("branch")(), start.look(), start.ask())}
        >
          <Icon name="gitBranch" size={14} />
          {say}
          {!still && <Icon name="chevronDown" size={14} className="menu-pill-caret" />}
        </button>
      )}
      {extra.err && (
        <span role="alert" className="cw-repo-err">
          {extra.err}
        </span>
      )}
      <Suspense fallback={null}>
        {open === "project" && <ProjectPicker identity={identity} trigger={project.current} current={folder} bare={!folder && bare} recents={recents} onPick={(f) => ((picked.current = true), onFolder(f))} onOpening={onOpening} onClose={shut(project.current)} />}
        {open === "add" && folder && <ProjectPicker identity={identity} trigger={plus.current ?? project.current} current={null} adding taken={[folder.path, ...others]} recents={recents} onPick={(f) => ((picked.current = true), f && f !== "none" && void extra.add(f.path))} onOpening={onOpening} onClose={shut(plus.current)} />}
        {open === "branch" && <BranchPicker trigger={branch.current} state={facts && start.branches ? { pick, facts, branches: start.branches, threads: start.threads, stale: start.stale } : null} onPick={(p) => ((picked.current = true), start.setPick(p))} onOpen={onThread} onClose={shut(branch.current)} />}
      </Suspense>
    </span>
  );
}
