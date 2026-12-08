import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool } from "../types.js";
import type { Need } from "../needs-rank.js";
import { useAttention } from "./Attention.js";
import { api } from "./api.js";
import { EngineMark } from "./BrandMarks.js";
import { Icon } from "./icons.js";
import { useMachine } from "./local.js";
import { guessBranch, quickProjects } from "./quick-guess.js";
import { startSession } from "./start-session.js";
import { loadRecentFolders, loadRecents, saveRecents, type Identity, type RecentSession } from "./storage.js";
import { folderName } from "./Workspace.js";
import "./quick-start.css";

/**
 * The quick start's box (desktop-quick.ts; Arun, 2026-12-08, of the mock: "I like 5"). A line for the task; under it the guesses,
 * each a chip to change: the project you were last in, a new branch named from the words, the coding tool you use. Enter starts
 * it and leaves you where you were, ⌘↵ starts it and opens it, Esc puts the box away. Under the chips, the threads that need you
 * or are working, to carry on instead (↑↓ and Enter). Its own small page (?view=quickstart), not the app.
 */

type QuickApi = {
  size: (height: number) => void;
  hide: () => void;
  open: (sid: string, invite?: string) => void;
  started: (what: { sid: string; invite?: string; title: string; where: string }) => void;
  menu: (items: { id: string; label: string; sub?: string; checked?: boolean }[], at: { x: number; y: number }) => Promise<string | null>;
  onShown: (fn: () => void) => () => void;
};
const quickApi = (): QuickApi | undefined => (window as unknown as { fridayDesktop?: { quickStart?: QuickApi } }).fridayDesktop?.quickStart;

/** Where a branch goes: a new one named from the words, or the folder as it is. */
type Where = { kind: "new" } | { kind: "folder" };

export function QuickStartRoot() {
  const [identity, setIdentity] = useState<Identity>({ id: "", name: "" });
  useEffect(() => {
    document.documentElement.classList.add("quick-view");
    void fetch("/api/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { user?: { id: string; name: string } } | null) => b?.user && setIdentity({ id: b.user.id, name: b.user.name }))
      .catch(() => {});
  }, []);
  return identity.id ? <QuickStart identity={identity} /> : null;
}

function QuickStart({ identity }: { identity: Identity }) {
  const q = quickApi();
  const [recents, setRecents] = useState<RecentSession[]>(loadRecents);
  useEffect(() => {
    const on = (e: StorageEvent) => e.key === "mpa.sessions" && setRecents(loadRecents());
    addEventListener("storage", on);
    return () => removeEventListener("storage", on);
  }, []);
  const a = useAttention(identity, recents);
  const { state: machine } = useMachine(identity);

  const projects = useMemo(() => quickProjects(recents, loadRecentFolders(), folderName), [recents]);
  const [projectPath, setProjectPath] = useState("");
  const project = projects.find((p) => p.path === projectPath) ?? projects[0];
  const tools = ENGINE_TOOLS.filter((t) => machine.tools.some((x) => x.tool === t && x.path));
  const [tool, setTool] = useState<EngineTool | "">("");
  // The tool you started your last thread with, else the first one signed in.
  const lastTool = recents.map((r) => a.crews.get(r.sid)?.agents[0]?.tool).find((t): t is EngineTool => !!t && tools.includes(t as EngineTool));
  const toolNow: EngineTool | "" = tool && tools.includes(tool) ? tool : (lastTool ?? tools.find((t) => machine.tools.some((x) => x.tool === t && x.loggedIn === true)) ?? tools[0] ?? "");

  const [text, setText] = useState("");
  const [where, setWhere] = useState<Where>({ kind: "new" });
  const branch = guessBranch(text);
  // Said only when the guesses really are your last thread's.
  const why = !projectPath && !tool && recents[0]?.repos?.[0]?.path === project?.path ? "from your last thread" : "";

  // What needs you, then what is working: to carry on instead of starting.
  const sids = recents.map((r) => r.sid).join(",");
  const [needs, setNeeds] = useState<Need[]>([]);
  const loadNeeds = useCallback(async () => {
    const got = await api<{ items: Need[] }>(identity, "/api/needs-you", { method: "POST", body: JSON.stringify({ sids: sids ? sids.split(",") : [] }) }).catch(() => null);
    if (got) setNeeds(got.items.filter((n) => !n.putOff && n.kind !== "review" && n.where.sid));
  }, [identity, sids]);
  useEffect(() => void loadNeeds(), [loadNeeds]);
  const titleOf = (sid: string) => ((r) => (r ? r.alias || r.title : "A thread"))(recents.find((r) => r.sid === sid));
  const carry = useMemo(() => {
    const seen = new Set<string>();
    const out: { sid: string; title: string; state: "needs" | "working"; said: string }[] = [];
    for (const n of needs) if (n.where.sid && !seen.has(n.where.sid)) (seen.add(n.where.sid), out.push({ sid: n.where.sid, title: titleOf(n.where.sid), state: "needs", said: "needs you" }));
    for (const w of a.working.values()) if (!seen.has(w.sid) && !a.needSids.has(w.sid)) (seen.add(w.sid), out.push({ sid: w.sid, title: titleOf(w.sid), state: "working", said: "working" }));
    return out.slice(0, 3);
  }, [needs, a.working, a.needSids, recents]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(-1);
  useEffect(() => setSel((s) => (s >= carry.length ? -1 : s)), [carry.length]);

  // Opened again: last time's words gone, the box focused, the lists read now.
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    box.current?.focus();
    return q?.onShown(() => {
      setText("");
      setSaid("");
      setSel(-1);
      setWhere({ kind: "new" });
      setProjectPath("");
      setTool("");
      setRecents(loadRecents());
      dispatchEvent(new Event("friday:attention"));
      void loadNeeds();
      requestAnimationFrame(() => box.current?.focus());
    });
  }, [loadNeeds]); // eslint-disable-line react-hooks/exhaustive-deps

  // As tall as what it shows: the window follows.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || !q) return;
    const ro = new ResizeObserver(() => q.size(Math.ceil(el.getBoundingClientRect().height) + 2));
    ro.observe(el);
    return () => ro.disconnect();
  }, [q]);

  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [started, setStarted] = useState<{ sid: string; invite: string; title: string } | null>(null);
  const openThread = (sid: string, invite?: string) => {
    if (q) return q.open(sid, invite);
    location.assign(`/?session=${encodeURIComponent(sid)}${invite ? `&invite=${encodeURIComponent(invite)}` : ""}`);
  };
  const start = async (andOpen: boolean) => {
    const task = text.trim();
    if (!task || !project || !toolNow || busy) return;
    setBusy(true);
    setSaid("");
    try {
      const aside = where.kind === "new" && branch ? { branch, base: project.branch || "HEAD" } : undefined;
      const s = await startSession(identity, { path: project.path, tool: toolNow, text: task, worktree: where.kind === "new", ...(aside ? { aside } : {}) });
      // On the main window's list now (it hears the change), so it is a sidebar row before it is opened.
      const kept = loadRecents();
      saveRecents([{ sid: s.sid, title: s.title, invite: s.invite, role: "owner", openedAt: Date.now(), repos: [{ name: project.name, path: project.path, live: true, ...(where.kind === "new" ? { worktree: true, ...(aside ? { branch: aside.branch } : {}) } : {}) }] }, ...kept.filter((r) => r.sid !== s.sid)]);
      setText("");
      const whereSaid = [project.name, where.kind === "new" ? aside?.branch : "in the folder", ENGINE_NAMES[toolNow]].filter(Boolean).join(" · ");
      if (andOpen) openThread(s.sid, s.invite);
      else if (q) q.started({ sid: s.sid, invite: s.invite, title: s.title, where: whereSaid });
      else setStarted({ sid: s.sid, invite: s.invite, title: s.title });
    } catch (e) {
      setSaid((e as Error).message || "That didn't start.");
    } finally {
      setBusy(false);
    }
  };

  // A chip's choices: the system's own menu in the desktop app, else the next one in turn.
  const pick = async (el: HTMLElement, items: { id: string; label: string; sub?: string; checked?: boolean }[], onPick: (id: string) => void) => {
    if (!items.length) return;
    if (q) {
      const r = el.getBoundingClientRect();
      const id = await q.menu(items, { x: r.left, y: r.bottom + 4 });
      if (id) onPick(id);
    } else {
      const i = items.findIndex((x) => x.checked);
      onPick(items[(i + 1) % items.length]!.id);
    }
    box.current?.focus();
  };
  const chips = useRef<HTMLDivElement>(null);

  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
  // While the computer is still being looked at, the box takes typing; only a look that found no tool says so.
  const nothing = !projects.length ? "Open a project in Friday first" : !tools.length && machine.mode !== "checking" ? "Install a coding tool in Friday first" : "";
  useEffect(() => {
    if (!nothing) box.current?.focus();
  }, [nothing]);
  return (
    <div ref={root} className="qs" role="dialog" aria-label="Start a task">
      <div className="qs-in">
        <span className="qs-mark" aria-hidden="true">
          <Icon name="plus" size={14} />
        </span>
        <textarea
          ref={box}
          className="qs-text"
          value={text}
          rows={1}
          placeholder={nothing || "What should an agent do?"}
          aria-label="Your task"
          maxLength={8000}
          disabled={!!nothing}
          onChange={(e) => {
            setText(e.target.value);
            setStarted(null);
            setSel(-1);
          }}
          onKeyDown={(e) => {
            // Mid-word in Chinese, Japanese or Korean, Enter picks the word and Escape drops it: neither is for the box.
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") return void (q ? q.hide() : setText(""));
            if (e.key === "ArrowDown" && carry.length && !text.includes("\n")) return (e.preventDefault(), setSel((s) => Math.min(carry.length - 1, s + 1)));
            if (e.key === "ArrowUp" && sel >= 0) return (e.preventDefault(), setSel((s) => s - 1));
            if (e.key === "Tab" && !e.shiftKey) return (e.preventDefault(), chips.current?.querySelector<HTMLButtonElement>("button")?.focus());
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (sel >= 0 && carry[sel]) {
                const r = recents.find((x) => x.sid === carry[sel]!.sid);
                return openThread(carry[sel]!.sid, r?.invite);
              }
              void start(e.metaKey || e.ctrlKey);
            }
          }}
          style={{ height: "auto" }}
          onInput={(e) => {
            const t = e.currentTarget;
            t.style.height = "auto";
            t.style.height = `${Math.min(t.scrollHeight, 96)}px`;
          }}
        />
      </div>
      {!nothing && (
        <div ref={chips} className="qs-chips" onKeyDown={(e) => e.key === "Escape" && box.current?.focus()}>
          <button type="button" className="qs-chip" aria-label={`Project: ${project?.name ?? ""}. Change it`} onClick={(e) => void pick(e.currentTarget, projects.map((p) => ({ id: p.path, label: p.name, sub: p.path, checked: p.path === project?.path })), setProjectPath)}>
            <Icon name="folder" size={13} />
            <b>{project?.name}</b>
          </button>
          <button
            type="button"
            className={`qs-chip${where.kind === "new" ? " new" : ""}`}
            aria-label={`Branch: ${where.kind === "new" ? branch || "a new branch" : "the folder as it is"}. Change it`}
            onClick={(e) => void pick(e.currentTarget, [{ id: "new", label: branch ? `New branch: ${branch}` : "A new branch", checked: where.kind === "new" }, { id: "folder", label: "In the folder as it is", sub: "No branch of its own", checked: where.kind === "folder" }], (id) => setWhere(id === "folder" ? { kind: "folder" } : { kind: "new" }))}
          >
            <Icon name="gitBranch" size={13} />
            {where.kind === "new" ? branch ? <b className="mono">{branch}</b> : <b>New branch</b> : <b>In the folder</b>}
          </button>
          {toolNow && (
            <button type="button" className="qs-chip" aria-label={`Coding tool: ${ENGINE_NAMES[toolNow]}. Change it`} onClick={(e) => void pick(e.currentTarget, tools.map((t) => ({ id: t, label: ENGINE_NAMES[t], checked: t === toolNow })), (id) => setTool(id as EngineTool))}>
              <EngineMark tool={toolNow} size={13} />
              <b>{ENGINE_NAMES[toolNow]}</b>
            </button>
          )}
          {why && <span className="qs-why">{why}</span>}
        </div>
      )}
      {carry.length > 0 && !started && (
        <div className="qs-carry" role="listbox" aria-label="Or carry on">
          <div className="qs-carry-h">Or carry on</div>
          {carry.map((c, i) => (
            <button
              key={c.sid}
              type="button"
              role="option"
              aria-selected={i === sel}
              className={`qs-row${i === sel ? " sel" : ""}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => openThread(c.sid, recents.find((x) => x.sid === c.sid)?.invite)}
            >
              <i className={`qs-ring ${c.state}`} aria-hidden="true" />
              <span className="qs-row-t">{c.title}</span>
              <em>{c.said}</em>
            </button>
          ))}
        </div>
      )}
      {started && (
        <div className="qs-started" role="status">
          <Icon name="check" size={13} />
          <span>
            Started: <b>{started.title}</b>
          </span>
          <button type="button" className="btn ghost small" onClick={() => openThread(started.sid, started.invite)}>
            Open
          </button>
        </div>
      )}
      <div className="qs-foot">
        {said ? (
          <span className="qs-err" role="alert">
            {said}
          </span>
        ) : (
          <>
            <span>
              <kbd>⇥</kbd>change a guess
            </span>
            <span>
              <kbd>{mac ? "⌘" : "Ctrl"}</kbd>
              <kbd>↵</kbd>start and open
            </span>
          </>
        )}
        <button type="button" className="qs-go" disabled={busy || !text.trim() || !!nothing} onClick={() => void start(false)}>
          <kbd>↵</kbd>
          {busy ? "Starting…" : "Start"}
        </button>
      </div>
    </div>
  );
}
