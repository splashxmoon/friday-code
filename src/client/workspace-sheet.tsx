/**
 * Spec 32 section 5: a thread's workspace, quiet. One live line under the thread's title while it is being made or set up (gone when
 * ready), a chip by the title only when it isn't a worktree on this computer, a row in Details, and the workspace sheet a press away:
 * name, kind, computer, branch and base, path, ports, setup with its log, and Remove. Built from affectUI's Dialog, Badge, Button and
 * CodeBlock. "Workspace" in the sheet; "worktree", "container" or a computer's name in pickers; never "lane", "copy" or "spare".
 */
import { useEffect, useState } from "react";
import { Badge, Button, CodeBlock, Dialog } from "@/components/affect";
import { cn } from "@/lib/utils";
import { commandShort, folderShown, workspaceLine, workspaceMark, type WorkspaceInfo } from "../workspace-model.js";
import { MAIN_LANE } from "../types.js";
import { placeLine } from "../place-step.js";
import type { SessionState } from "../session/projection.js";
import type { Identity } from "./storage.js";
import { hostApi } from "./local.js";
import { useNow } from "./presence.js";
import { Icon } from "./icons.js";
import { openIn, openTargets, type OpenTarget } from "./openIn.js";
import { drivingLane } from "./group-data.js";
import { machineNamed, machineOnline, useMachines } from "./sidebar-machines.js";
import "./workspace-sheet.css";

/** The workspace of the thread's driving lane, if Friday made one for it. */
export function threadWorkspace(state: SessionState): WorkspaceInfo | null {
  const lane = drivingLane(state) ?? MAIN_LANE;
  return state.engines[lane]?.workspace ?? state.engines[MAIN_LANE]?.workspace ?? state.workspaceGone ?? null;
}

const KIND_WORD: Record<WorkspaceInfo["kind"], string> = { worktree: "Worktree", container: "Container", machine: "Another computer" };

/** The runner call for this workspace: on the computer that holds it (the page's host, or the lane's computer through the server). */
const call = <T,>(identity: Identity, method: string, body: Record<string, unknown>) => hostApi<T>(identity, `/api/runner/${method}`, { method: "POST", body: JSON.stringify(body) });

/**
 * A linked thread whose agent isn't there yet is having its worktree made (spec 32 section 3: the row at once, then the live line).
 * Not one whose agent came and went: an agent that attached had its folder, and "Making the worktree · 1 s" counted up again each
 * time a finished linked thread with no workspace record was opened with its agent gone.
 */
export function makingWorktree(state: Pick<SessionState, "options" | "engines">, ws: WorkspaceInfo | null): boolean {
  return !ws && !!state.options.parent && !state.options.shared && !Object.values(state.engines).some((e) => e.online || !!e.cwd);
}

/**
 * Under the thread's title: the one live line while its workspace matters ("Setting up · pnpm install · 14 s", "This repo wants to
 * run 2 setup commands · Review", "Setup failed at …"), and the kind chip when it isn't a worktree here. Nothing otherwise.
 */
export function WorkspaceHead({ state, sid, identity, invite }: { state: SessionState; sid: string; identity: Identity | null; invite?: string }) {
  const ws = threadWorkspace(state);
  const [open, setOpen] = useState(false);
  const placing = state.placing;
  const live = ws?.state === "making" || ws?.setup?.state === "running" || (!ws && !!state.options.parent) || (!!placing && placing.step !== "failed");
  const now = useNow(live ? 1000 : 60_000);
  const making = makingWorktree(state, ws);
  const [since] = useState(Date.now);
  // Being started on another computer: the step it is on, never "Making the worktree" while Friday sends, clones or waits on a
  // sign-in there (place-step.ts).
  if (placing) {
    const p = placeLine(placing, Math.max(now, placing.at));
    return (
      <div className="ws-head" data-testid="workspace-head">
        <span className={cn("ws-line", `is-${p.tone}`)} aria-live="polite" data-step={placing.step}>
          <i className="ws-ring" aria-hidden />
          <span>{p.text}</span>
        </span>
      </div>
    );
  }
  if (making) {
    const s = Math.max(0, Math.round((now - since) / 1000));
    return (
      <div className="ws-head" data-testid="workspace-head">
        <span className="ws-line is-live" aria-live="polite">
          <i className="ws-ring" aria-hidden />
          <span>Making the worktree{s >= 1 ? ` · ${s} s` : ""}</span>
        </span>
      </div>
    );
  }
  const line = workspaceLine(ws, now);
  const mark = workspaceMark(ws);
  if (!ws || (!line && !mark)) return null;
  return (
    <div className="ws-head" data-testid="workspace-head">
      {mark && (
        <button type="button" className="ws-chip" onClick={() => setOpen(true)} title={`${KIND_WORD[ws.kind]}: open the workspace`}>
          <Icon name={ws.kind === "machine" ? "server" : "box"} size={12} />
          {mark}
        </button>
      )}
      {line && (
        <button type="button" className={cn("ws-line", `is-${line.tone}`)} onClick={() => setOpen(true)} aria-live="polite">
          <i className="ws-ring" aria-hidden />
          <span>{line.text}</span>
          {line.tone !== "live" && <span className="ws-line-act">{line.tone === "needs" ? "Review" : line.tone === "quiet" ? "Details" : "Log"}</span>}
        </button>
      )}
      {open && identity && <WorkspaceSheet ws={ws} sid={sid} identity={identity} invite={invite} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Details' Workspace row for it: its kind and branch, the sheet a press away. */
export function WorkspaceRow({ state, sid, identity, invite }: { state: SessionState; sid: string; identity: Identity; invite?: string }) {
  const ws = threadWorkspace(state);
  const [open, setOpen] = useState(false);
  const known = useMachines(ws?.kind === "machine");
  if (!ws) return null;
  const line = workspaceLine(ws);
  return (
    <div className="tc-row-wrap">
      <button type="button" className="tc-row" onClick={() => setOpen(true)} title="Open the workspace" data-testid="workspace-row">
        <span className="tc-ic">
          <Icon name={ws.kind === "machine" ? "server" : ws.kind === "container" ? "box" : "gitBranch"} size={14} />
        </span>
        <span className="tc-text">
          {ws.kind === "machine" ? (ws.machine ? machineNamed(known, ws.machine) || ws.machine : "Another computer") : KIND_WORD[ws.kind]}
          {/* The branch is the row under it (Details' branch switcher): this says what the branch doesn't. */}
          <span className="tc-dim">{ws.state === "gone" ? " · removed" : ws.state === "parked" ? " · parked" : ws.repos?.length ? ` · ${ws.repos.length + 1} repos` : ws.ports ? ` · ports ${ws.ports[0]} to ${ws.ports[1]}` : ""}</span>
        </span>
        {line && <i className={cn("ws-dot", `is-${line.tone}`)} aria-label={line.text} />}
      </button>
      {open && <WorkspaceSheet ws={ws} sid={sid} identity={identity} invite={invite} onClose={() => setOpen(false)} />}
    </div>
  );
}

const SETUP_BADGE: Record<NonNullable<WorkspaceInfo["setup"]>["state"], { tone: "info" | "warning" | "success" | "danger" | "neutral"; word: string }> = {
  none: { tone: "neutral", word: "No setup" },
  approval: { tone: "warning", word: "Waiting for you" },
  running: { tone: "info", word: "Running" },
  done: { tone: "success", word: "Done" },
  failed: { tone: "danger", word: "Failed" },
  skipped: { tone: "neutral", word: "Skipped" },
};

/**
 * Which log the sheet shows: while setup runs, the record's (the runner sends it every 0.7 s), since the full log is fetched only
 * when a step starts and, shown first, stood still through a long install; once it ends, the full one fetched then.
 */
export function setupLines(fetched: string[] | null, record: string[] | undefined, running: boolean): string[] {
  if (running && record?.length) return record;
  return fetched?.length ? fetched : (record ?? []);
}

/** The log as the sheet shows it: for a failure, the failing step's own output (from its "$ " line); otherwise the last 30 lines. */
export function logShown(lines: string[], failed: boolean): string {
  if (failed) {
    const at = lines.map((l) => l.startsWith("$ ")).lastIndexOf(true);
    if (at >= 0) return lines.slice(at).slice(-30).join("\n");
  }
  return lines.slice(-30).join("\n");
}

/** A repo's own name, from its main checkout's folder ("api"). */
const repoName = (ws: WorkspaceInfo) => ws.repo.split(/[\\/]/).filter(Boolean).pop() ?? ws.name;

/** The workspace sheet: everything about where this thread works, and the person's say on its setup (each repo's, in a multi-repo thread). */
export function WorkspaceSheet({ ws: given, sid, identity, invite, onClose }: { ws: WorkspaceInfo; sid: string; identity: Identity; invite?: string; onClose: () => void }) {
  const [ws, setWs] = useState(given);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [targets, setTargets] = useState<OpenTarget[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // The record from the session moves with the runner's news; the sheet follows it.
  useEffect(() => setWs(given), [given]);
  useEffect(() => void openTargets().then(setTargets), []);
  // Another computer's work brought back here as a bundle (spec 32 section 7): by itself when it ends, or now.
  const bring = async () => {
    setBusy("bring");
    setErr("");
    try {
      const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/workspace${invite ? `?invite=${encodeURIComponent(invite)}` : ""}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "bring" }) });
      const b = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; back?: WorkspaceInfo["back"] };
      if (!r.ok || !b.ok) setErr(b.error ?? "Couldn't bring it back.");
      else if (b.back) setWs((w) => ({ ...w, back: b.back }));
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy("");
  };
  const remove = async () => {
    setBusy("remove");
    setErr("");
    try {
      const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/workspace${invite ? `?invite=${encodeURIComponent(invite)}` : ""}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove" }) });
      const b = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!b.ok) setErr(b.error ?? "Couldn't remove it.");
      else onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy("");
  };
  const repos = (ws.repos ?? []).filter((r) => r.state !== "gone");
  const many = repos.length > 0;
  const files = targets.find((t) => t.id === "files");
  const editor = targets.find((t) => t.editor);
  const terminal = targets.find((t) => !t.editor && t.id !== "files");
  // Each repo's ports, named by repo, when the thread works in more than one.
  const ported = [ws, ...repos].filter((w) => w.ports);
  // Another computer's: which one, linked now or not, said under the title (Arun, 2026-12-19, sheet mock 1), not as a "Kind" fact.
  const away = ws.kind === "machine";
  const known = useMachines(away && !!ws.machine);
  // The computer by the name you gave it here, not the host name it calls itself (machineNamed).
  const where = away && ws.machine ? machineNamed(known, ws.machine) || ws.machine : ws.machine;
  const online = away && where ? machineOnline(known, where) : undefined;
  const facts: [string, React.ReactNode, string?][] = [
    ...(away ? [] : ([["Kind", `${KIND_WORD[ws.kind]}${ws.kind === "worktree" ? " on this computer" : ""}`]] as [string, React.ReactNode][])),
    ...(away && ws.boxed ? ([["Runs in", "A container"]] as [string, React.ReactNode][]) : []),
    ["Branch", <code key="b">{ws.branch}</code>, ws.branch],
    ...(ws.base ? ([["From", <code key="f">{shortSha(ws.base)}{ws.baseSha ? ` at ${ws.baseSha.slice(0, 7)}` : ""}</code>]] as [string, React.ReactNode][]) : []),
    ["Folder", many ? <span key="p" className="ws-many">{[ws, ...repos].map((w) => <span key={w.path}><b>{repoName(w)}</b> <code className="ws-path" title={w.path}>{folderShown(w.path)}</code></span>)}</span> : <code key="p" className="ws-path" title={ws.path}>{folderShown(ws.path)}</code>, many ? undefined : ws.path],
    ...(ported.length ? ([["Ports", many ? <span key="o" className="ws-many" data-testid="workspace-ports">{ported.map((w) => <span key={w.path}><b>{repoName(w)}</b> <span className="mono">{w.ports![0]} to {w.ports![1]}</span></span>)}</span> : <span key="o" className="mono" data-testid="workspace-ports">{ws.ports![0]} to {ws.ports![1]}</span>]] as [string, React.ReactNode][]) : []),
    ...(ws.deps && ws.deps !== "none" ? ([["Dependencies", ws.deps === "clone" ? "Its own copy" : ws.deps === "install" ? "Its own install" : "Linked to your folder's, read-only"]] as [string, React.ReactNode][]) : []),
    ...(ws.madeIn !== undefined ? ([["Ready in", `${(ws.madeIn / 1000).toFixed(1)} s`]] as [string, React.ReactNode][]) : []),
  ];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={ws.name}
      description={away && ws.state !== "gone" ? (
        <span className="ws-where" data-testid="workspace-where">
          {online !== undefined && <i className="ws-where-dot" data-on={online || undefined} />}
          {online === false ? `On ${where ?? "another computer"}, not linked now` : `Running on ${where ?? "another computer"}`}
        </span>
      ) : ws.state === "parked" ? "Parked: its folder is put away, its branch and any uncommitted work kept. It comes back when the thread is opened." : ws.state === "gone" ? `Removed: its folder is gone, its branch ${ws.branch} kept.` : undefined}
      size="md"
      footer={
        <div className="ws-foot">
          {ws.state === "gone" || ws.kind === "machine" ? (
            <Button variant="secondary" size="sm" onClick={onClose}>
              Done
            </Button>
          ) : confirmRemove ? (
            <>
              <span className="ws-foot-note">Its branch stays. Uncommitted work is saved and comes back if the thread is opened again.</span>
              <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(false)}>
                Keep it
              </Button>
              <Button variant="destructive" size="sm" disabled={busy === "remove"} onClick={() => void remove()}>
                Remove workspace
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)}>
                Remove workspace
              </Button>
              <Button variant="secondary" size="sm" onClick={onClose}>
                Done
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="ws-sheet" data-testid="workspace-sheet">
        <dl className="ws-facts">
          {facts.map(([k, v, copy]) => (
            <div key={k} className="ws-fact">
              <dt>{k}</dt>
              <dd>{v}</dd>
              {copy ? <CopyButton text={copy} what={k.toLowerCase()} /> : <span aria-hidden="true" />}
            </div>
          ))}
        </dl>
        {away && (
          <div className="ws-bring">
            <span className="ws-bring-text">
              <b>{ws.back ? "Its work is here" : "Bring its work here"}</b>
              {ws.back ? (
                <span data-testid="workspace-back">
                  <code>{ws.back.branch}</code>
                  {ws.back.commits ? ` · ${ws.back.commits} commit${ws.back.commits === 1 ? "" : "s"}` : ""}
                  {ws.back.changed ? ` · ${ws.back.changed} not committed` : ""}
                </span>
              ) : (
                <span>Its branch comes as a bundle. Nothing is pushed.</span>
              )}
            </span>
            <Button variant={ws.back ? "secondary" : "primary"} size="sm" disabled={busy === "bring"} onClick={() => void bring()}>
              {busy === "bring" ? "Bringing it back…" : ws.back ? "Bring back again" : "Bring back"}
            </Button>
          </div>
        )}
        {ws.kind !== "machine" && (files || editor || terminal) && (
          <div className="ws-open">
            {editor && (
              <Button variant="secondary" size="sm" onClick={() => void openIn(editor, ws.path).then((e) => e && setErr(e))}>
                Open in {editor.label}
              </Button>
            )}
            {terminal && (
              <Button variant="secondary" size="sm" onClick={() => void openIn(terminal, ws.path).then((e) => e && setErr(e))}>
                Open terminal here
              </Button>
            )}
            {files && (
              <Button variant="ghost" size="sm" onClick={() => void openIn(files, ws.path).then((e) => e && setErr(e))}>
                Reveal in {files.label}
              </Button>
            )}
          </div>
        )}
        {ws.state !== "gone" && <SetupSection ws={ws} repo={many ? repoName(ws) : undefined} sid={sid} identity={identity} onWs={(w) => setWs((was) => ({ ...w, ...(was.repos ? { repos: was.repos } : {}) }))} />}
        {ws.state !== "gone" && repos.map((r) => <SetupSection key={r.path} ws={r} repo={repoName(r)} sid={sid} identity={identity} onWs={(w) => setWs((was) => ({ ...was, repos: (was.repos ?? []).map((x) => (x.path === w.path ? w : x)) }))} />)}
        {err && <p className="ws-fail">{err}</p>}
      </div>
    </Dialog>
  );
}

/** One repo's setup in the sheet: its commands, where they came from, its log, and Allow, Skip, Stop or Retry for it alone. */
function SetupSection({ ws, repo, sid, identity, onWs }: { ws: WorkspaceInfo; repo?: string; sid: string; identity: Identity; onWs: (ws: WorkspaceInfo) => void }) {
  const [log, setLog] = useState<string[] | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    let off = false;
    void call<{ log: string[]; workspace: WorkspaceInfo | null }>(identity, "workspace.log", { path: ws.path }).then(
      (r) => !off && (setLog(r.log), r.workspace && onWs(r.workspace)),
      () => !off && setLog(null),
    );
    return () => void (off = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, ws.path, ws.setup?.state, ws.setup?.at]);
  const s = ws.setup;
  const live = s?.state === "running";
  const now = useNow(live ? 1000 : 60_000);
  const act = async (a: "approve" | "retry" | "skip" | "stop") => {
    setBusy(a);
    setErr("");
    try {
      const r = await call<{ workspace: WorkspaceInfo | null }>(identity, "workspace.act", { path: ws.path, act: a, sid });
      if (r.workspace) onWs(r.workspace);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy("");
  };
  const badge = s ? SETUP_BADGE[s.state] : null;
  // No setup: one quiet line, where to add one on hover (sheet mock 1).
  if (!s || s.state === "none")
    return (
      <section className="ws-setup ws-setup-none" aria-label={repo ? `Setup for ${repo}` : "Setup"} data-testid="workspace-setup" data-repo={repo ?? ""} title="Add a workspace block to .friday/actions.json, or set this computer's own in Environment.">
        <Icon name="wrench" size={13} />
        <span>
          <b>No setup</b>
          {repo ? ` in ${repo}` : " for this repo"}
        </span>
      </section>
    );
  const elapsed = s?.since ? Math.round(((s.ended ?? now) - s.since) / 1000) : 0;
  return (
    <section className="ws-setup" aria-label={repo ? `Setup for ${repo}` : "Setup"} data-testid="workspace-setup" data-repo={repo ?? ""}>
      <div className="ws-setup-head">
        <b>Setup{repo ? <span className="ws-repo"> · {repo}</span> : null}</b>
        {badge && (
          <Badge tone={badge.tone} dot={live} live={live}>
            {badge.word}
            {live || s?.state === "done" || s?.state === "failed" ? ` · ${elapsed} s` : ""}
          </Badge>
        )}
      </div>
      <>
          {s.state === "approval" && <p className="ws-ask">{repo ? `${repo} wants` : "This repo wants"} to run {s.commands.length === 1 ? "this command" : `these ${s.commands.length} commands`} in each new workspace. Allow them on this computer?</p>}
          {s.from && <p className="ws-quiet" data-testid="workspace-setup-from">From {s.from}</p>}
          <ol className="ws-cmds">
            {s.commands.map((c, i) => (
              <li key={i} className={cn(s.at === i && (s.state === "running" ? "is-live" : s.state === "failed" ? "is-failed" : ""), s.at !== undefined && i < s.at && "is-done", s.state === "done" && "is-done")}>
                <code>{c}</code>
              </li>
            ))}
            {s.personal && (
              <li className={cn(s.state === "done" && "is-done")}>
                <code>{s.personal}</code> <span className="ws-quiet">This computer also runs</span>
              </li>
            )}
          </ol>
          {s.state === "failed" && s.at !== undefined && <p className="ws-fail">Failed at “{commandShort(s.commands[s.at] ?? s.personal ?? "")}”{s.exit !== undefined ? ` (exit ${s.exit})` : ""}. The workspace still works; the app may not run until it's fixed.</p>}
          {(log?.length || s.log?.length) && s.state !== "approval" ? <CodeBlock code={logShown(setupLines(log, s.log, live), s.state === "failed")} filename={s.state === "failed" ? "What the failing step said" : "Setup log"} maxHeight={220} wrap /> : null}
      </>
      <div className="ws-acts">
        {s?.state === "approval" && (
          <>
            <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void act("skip")}>
              Work without setup
            </Button>
            <Button size="sm" disabled={!!busy} onClick={() => void act("approve")}>
              Allow on this computer
            </Button>
          </>
        )}
        {s?.state === "running" && (
          <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void act("stop")}>
            Stop setup
          </Button>
        )}
        {(s?.state === "failed" || s?.state === "skipped" || s?.state === "done") && (
          <>
            {s.state === "failed" && (
              <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void act("skip")}>
                Work without setup
              </Button>
            )}
            <Button variant={s.state === "failed" ? "primary" : "secondary"} size="sm" disabled={!!busy} onClick={() => void act("retry")}>
              {s.state === "done" ? "Run setup again" : "Retry setup"}
            </Button>
          </>
        )}
      </div>
      {err && <p className="ws-fail">{err}</p>}
    </section>
  );
}

/** A commit's 7 characters, where a base is given as a whole commit; a branch name as it is. */
const shortSha = (base: string): string => (/^[0-9a-f]{40}$/i.test(base) ? base.slice(0, 7) : base);

/** A fact's copy button: the whole branch or folder, said done for a moment. */
function CopyButton({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button type="button" className="icon-btn tiny ws-copy" aria-label={done ? "Copied" : `Copy the ${what}`} title={done ? "Copied" : `Copy the ${what}`} onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}>
      <Icon name={done ? "check" : "copy"} size={12} />
    </button>
  );
}
