import { branchName } from "./branch-names.js";
import { useEffect, useRef, useState } from "react";
import { spareBranch } from "./branch-names.js";
import { createPortal } from "react-dom";
import { Icon } from "./icons.js";
import type { Send } from "./useSession.js";
import { InlineEdit, placeCard, useDismiss } from "./ui.js";
import "./branch-race.css";

interface Branch {
  name: string;
  ahead: number;
  behind: number;
  /** The other folder (a worktree) this branch is checked out in: git won't put this one on it too. */
  elsewhere?: string;
}

/** When each session's folder was last asked its branch, so the pills on a page don't each ask. */
const asked = new Map<string, number>();
/** The lanes whose folder answered that it isn't a git repository: no branch to show or pick (Arun, 2026-11-03, the Manager's). */
const notRepo = new Set<string>();

const branchesUrl = (sid: string, invite: string, lane: string) =>
  `/api/sessions/${encodeURIComponent(sid)}/repo?op=branches&invite=${encodeURIComponent(invite)}&lane=${encodeURIComponent(lane)}`;
/** Told when a folder's answer changes, so every view of it follows. */
const repoHeard = new Set<() => void>();

/** Ask the folder its branches (once in 20 s for every view on the page) and remember whether it is a git repository at all. */
function askRepo(sid: string, invite: string, lane: string): void {
  const key = `${sid}:${lane}`;
  if (Date.now() - (asked.get(key) ?? 0) < 20_000) return;
  asked.set(key, Date.now());
  void fetch(branchesUrl(sid, invite, lane))
    .then((r) => r.json() as Promise<{ error?: string }>)
    .then((r) => {
      const no = /isn't a git repository/.test(r.error ?? "");
      if (no === notRepo.has(key)) return;
      if (no) notRepo.add(key);
      else notRepo.delete(key);
      for (const f of repoHeard) f();
    })
    .catch(() => {});
}

/**
 * Whether this lane's folder answered that it isn't a git repository: commit, push, pull request and Ship can never work there
 * (the app pass, thread-13 and panels-15), so they aren't offered.
 */
export function useNotRepo(sid: string, invite: string | undefined, lane: string): boolean {
  const key = `${sid}:${lane}`;
  const [no, setNo] = useState(() => notRepo.has(key));
  useEffect(() => {
    const hear = () => setNo(notRepo.has(key));
    repoHeard.add(hear);
    hear();
    if (invite) askRepo(sid, invite, lane);
    return () => void repoHeard.delete(hear);
  }, [key, sid, invite, lane]);
  return no;
}

/**
 * Which branch the folder is on, and a way to move it.
 *
 * The branch was already written in the files panel's header, as text — which
 * meant the one thing you most often want to do about it, change it, was a
 * trip to a terminal. It is the same fact, made pressable.
 *
 * Switching goes through the session like every other change to the folder, so
 * the room sees it: a branch that changes under a teammate without a word is
 * how two people end up reading different code in the same session.
 */
export function BranchButton({ sid, invite, send, lane, branch, idle = true, editable = false }: { sid: string; invite: string; send: Send; lane: string; branch?: string; /** No run going: an agent may just have switched. */ idle?: boolean; /** A pencil beside it that renames the branch in place (the Details panel; Arun, 2026-12-20). */ editable?: boolean }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState("");
  const rename = async (typed: string) => {
    const to = branchName(typed);
    setEditing(false);
    if (!to || to === branch) return;
    setSaving(to);
    const r = await send({ type: "folder.git", action: "rename", name: to, lane, quiet: true });
    setSaving("");
    if (!r.ok) window.dispatchEvent(new CustomEvent("friday:notice", { detail: r.error ?? "Couldn't rename the branch." }));
  };
  const btn = useRef<HTMLButtonElement>(null);
  const none = useNotRepo(sid, invite, lane);

  /**
   * The branch the folder is on now, asked of the folder itself.
   *
   * The name came from when the agent attached, so an agent's own `git switch`, or one in a terminal, left the pill naming a
   * branch the files were no longer on (Arun, 2026-10-24: "make this fully functional"). It asks when the session opens, when
   * a run ends and when the window comes back into focus; the server records a move it finds, so the whole room's pill follows.
   */
  useEffect(() => {
    if (!idle) return;
    // Shared by every pill on the page (the header's and the status bar's), so one folder is asked once.
    const ask = () => askRepo(sid, invite, lane);
    ask();
    const onFocus = () => document.visibilityState === "visible" && ask();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [sid, invite, lane, idle]);

  if (none) return null;
  if (editing) return <InlineEdit className="branch-edit" value={branch ?? ""} label="Branch name" maxLength={100} onSave={(v) => void rename(v)} onCancel={() => setEditing(false)} caretAtEnd />;
  const shown = saving || branch;
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`branch-pill ${open ? "on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        // The name is cut short with an ellipsis in a narrow header, so the whole of it is in the tooltip.
        title={shown || "Which branch this folder is on"}
        // Named even when a narrow bar shows only its icon.
        aria-label={`Branch: ${shown || "no branch"}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="gitBranch" size={12} />
        <span className="branch-name">{shown || "no branch"}</span>
        <Icon name="chevronsUpDown" size={12} />
      </button>
      {editable && branch && (
        <button type="button" className="icon-btn tiny branch-edit-btn" aria-label={`Rename branch ${branch}`} title="Rename branch" disabled={!!saving} onClick={() => setEditing(true)}>
          {saving ? <span className="spinner" /> : <Icon name="pencil" size={12} />}
        </button>
      )}
      {open && <BranchCard sid={sid} invite={invite} send={send} lane={lane} current={branch} trigger={btn.current} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The list of branches with a box to find one or name a new one; also what the Git menu's "New branch…" opens. */
export function BranchCard({
  sid,
  invite,
  send,
  lane,
  current,
  trigger,
  onClose,
}: {
  sid: string;
  invite: string;
  send: Send;
  lane: string;
  current?: string;
  trigger: HTMLElement | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose, trigger);
  const [list, setList] = useState<Branch[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  // What the folder says it is on, which outranks the name the session last heard.
  const [on, setOn] = useState(current);

  useEffect(() => {
    let live = true;
    fetch(branchesUrl(sid, invite, lane))
      .then((r) => r.json() as Promise<{ output?: string; error?: string }>)
      .then((r) => {
        if (!live) return;
        if (r.error) return setErr(r.error);
        /**
         * The folder answers in JSON when it can answer at all.
         *
         * When it can't — no machine connected, an older server that doesn't
         * know this question — it answers in a sentence, and parsing that as
         * JSON turned an explanation somebody could act on into "Unexpected
         * non-whitespace character after JSON at position 3". The sentence is
         * the better error, so it is the one shown.
         */
        const out = (r.output ?? "").trim();
        let parsed: { branches?: Branch[]; current?: string; error?: string };
        try {
          parsed = JSON.parse(out || "{}") as { branches?: Branch[]; current?: string; error?: string };
        } catch {
          return setErr(out.slice(0, 300) || "The folder didn't answer.");
        }
        if (parsed.error) return setErr(parsed.error);
        if (parsed.current) setOn(parsed.current);
        // Never Friday's spare branches, kept ready for new sessions (audit CODE-16 A); the one it is on, whatever it is.
        setList((parsed.branches ?? []).filter((b) => !spareBranch(b.name) || b.name === parsed.current));
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [sid, invite, lane]);

  const go = async (name: string, create = false) => {
    setBusy(name);
    setErr("");
    const r = await send({ type: "folder.switch", branch: name, create, lane, quiet: true });
    setBusy("");
    if (!r.ok) return setErr(r.error ?? "Couldn't switch branch. Commit or discard the folder's changes first, then try again.");
    onClose();
  };

  // Renaming the branch the folder is on (Arun, 2026-11-16: "be able to rename the branch and stuff too"): the box takes its new
  // name, Enter renames it, Esc goes back to finding.
  const [renaming, setRenaming] = useState(false);
  const rename = async () => {
    const to = branchName(q.trim());
    if (!to || to === on) return setRenaming(false);
    setBusy("rename");
    setErr("");
    const r = await send({ type: "folder.git", action: "rename", name: to, lane, quiet: true });
    setBusy("");
    if (!r.ok) return setErr(r.error ?? "Couldn't rename the branch.");
    setOn(to);
    setRenaming(false);
    onClose();
  };
  const typed = renaming ? "" : q.trim();
  // A name nothing matches is a branch you are asking for, not a search that failed, made one git takes.
  const named = branchName(typed);
  const hits = (list ?? []).filter((b) => !typed || b.name.toLowerCase().includes(typed.toLowerCase()) || b.name === named);
  const isNew = !!named && !(list ?? []).some((b) => b.name === named);

  // On the page itself, placed under its button: inside the header, whose rows clip what overflows them, everything under
  // the search box was cut off and no branch could be picked from the list.
  const place = placeCard(trigger?.getBoundingClientRect(), 300, { want: 360, min: 160, prefer: "below" });
  return createPortal(
    <div ref={ref} className="branch-card surface" role="dialog" aria-label="Branches" style={{ ...place, position: "fixed", right: "auto", marginTop: 0 }}>
      <div className={`branch-find${renaming ? " renaming" : ""}`}>
        <Icon name={renaming ? "pencil" : "search"} size={13} />
        <input
          autoFocus
          key={renaming ? "rename" : "find"}
          value={q}
          spellCheck={false}
          placeholder={renaming ? `A new name for ${on ?? "this branch"}` : "Find or name a branch"}
          aria-label={renaming ? `A new name for ${on ?? "this branch"}` : "Find or name a branch"}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (renaming && e.key === "Escape") return void (e.preventDefault(), e.stopPropagation(), setRenaming(false), setQ(""));
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (renaming) return void rename();
            if (isNew) void go(named, true);
            else if (hits[0]) void go(hits[0].name);
          }}
        />
        {renaming && (busy === "rename" ? <span className="spinner" /> : <span className="branch-key">↵</span>)}
      </div>
      <div className="branch-list">
        {err && <p role="alert" className="error small branch-note">{err}</p>}
        {list === null && !err && <p className="muted small branch-note">Reading the branches…</p>}
        {isNew && (
          <button type="button" className="branch-row" disabled={!!busy} onClick={() => void go(named, true)}>
            {busy === named ? <span className="spinner" /> : <Icon name="plus" size={13} />}
            <span className="branch-name">Start “{named}” from here</span>
          </button>
        )}
        {hits.map((b) => (
          <button
            key={b.name}
            type="button"
            className={`branch-row ${b.name === on ? "on" : ""}`}
            disabled={!!busy || b.name === on}
            // Checked out in another folder: git won't switch this one onto it, so it says where it is instead. Greyed but not
            // disabled, so the pointer still gets the reason.
            aria-disabled={b.elsewhere && b.name !== on ? true : undefined}
            title={b.elsewhere ? `Checked out in ${b.elsewhere}: git keeps a branch in one folder at a time` : b.name}
            onClick={() => (b.elsewhere ? setErr(`“${b.name}” is checked out in ${b.elsewhere}. Git keeps a branch in one folder at a time: work on it there, or start a new branch from it here.`) : void go(b.name))}
          >
            {busy === b.name ? <span className="spinner" /> : <Icon name={b.name === on ? "check" : "gitBranch"} size={13} />}
            <span className="branch-name">{b.name}</span>
            {b.elsewhere && b.name !== on && <span className="branch-elsewhere">in {b.elsewhere.split(/[\\/]/).filter(Boolean).pop()}</span>}
            {(b.ahead > 0 || b.behind > 0) && (
              <span className="branch-track">
                {b.ahead > 0 && `↑${b.ahead}`}
                {b.behind > 0 && `↓${b.behind}`}
              </span>
            )}
          </button>
        ))}
        {list?.length === 0 && !isNew && <p className="muted small branch-note">This folder has no branches yet.</p>}
      </div>
      {on && !renaming && (
        <button type="button" className="branch-row branch-rename" disabled={!!busy} onClick={() => (setRenaming(true), setQ(on), setErr(""))}>
          <Icon name="pencil" size={13} />
          <span className="branch-name">Rename {on}</span>
        </button>
      )}
      <p className="branch-foot muted small">{renaming ? "Only here: one already pushed keeps its old name on GitHub until you push again." : "Uncommitted work stays where it is; git refuses the switch if it would be overwritten."}</p>
    </div>,
    document.body,
  );
}

export { branchName };
