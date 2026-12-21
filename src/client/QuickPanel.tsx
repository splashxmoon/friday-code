import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentView } from "../agents.js";
import type { McpPublic } from "../mcp-types.js";
import type { Need } from "../needs-rank.js";
import type { Plan } from "../plan-types.js";
import { liveState, shortTitle, tabsInView, tabTitle, type SideTab } from "../quick-panel.js";
import { AskEscOff } from "./activity/ask-esc.js";
import { useAttention } from "./Attention.js";
import { api } from "./api.js";
import { isLocal, planNow } from "./edition.js";
import { Icon } from "./icons.js";
import { loadRecents, type Identity, type RecentSession } from "./storage.js";
import { Face, useTeam } from "./Teammates.js";
import { MenuButton, type MenuItem } from "./ui.js";
import type { QuickApi, QuickSide } from "./QuickStart.js";
import "./quick-panel.css";

// The thread's chat, as a tab group draws another thread beside the one in view: loaded when the panel first shows, so the box stays instant.
const SessionView = lazy(() => import("./SessionView.js").then((m) => ({ default: m.SessionView })));

/**
 * The quick start panel (spec 2026-12-18-quick-start-side-chat; desktop-quick.ts owns the window and the tabs): after Start the
 * ⌘⇧Space window docks to a screen edge, or floats, with a tab per thread. The header carries the open thread's live dot and title,
 * Pin, Collapse and a menu; the tabs follow; the body is the thread's own chat. "+" or ⌘T draws the box above the tabs for another task.
 */

const quickApi = (): QuickApi | undefined => (window as unknown as { fridayDesktop?: { quickStart?: QuickApi } }).fridayDesktop?.quickStart;
const noop = () => {};
/** The narrowest a tab gets before the rest move into the overflow menu, and the room "+" and that menu take. */
const TAB_MIN = 76;
const STRIP_KEEP = 64;

export function QuickPanel({ identity, side, box }: { identity: Identity; side: QuickSide; /** The new-task box, drawn by QuickStart.tsx (which draws this panel): `close` puts it away. */ box: (close: () => void) => ReactNode }) {
  const q = quickApi();
  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
  const tabs = side.tabs;
  const active = tabs.find((t) => t.sid === side.active) ?? tabs[0] ?? null;

  // Titles: a tab's own, else the needs-you item's, your list's, the chat's as it loads, or attention's (news from elsewhere can come untitled).
  const [recents, setRecents] = useState<RecentSession[]>(loadRecents);
  useEffect(() => {
    const on = (e: StorageEvent) => e.key === "mpa.sessions" && setRecents(loadRecents());
    addEventListener("storage", on);
    return () => removeEventListener("storage", on);
  }, []);
  // Attention asks about the tabs' threads too, the ones from elsewhere not on your list among them.
  const watched = useMemo(() => [...recents, ...tabs.filter((t) => !recents.some((r) => r.sid === t.sid)).map((t): RecentSession => ({ sid: t.sid, title: t.title, invite: t.invite, role: "owner", openedAt: t.touched }))], [recents, tabs]);
  const a = useAttention(identity, watched);
  // Each dot as it stands now (liveState): the stored state moves only on needs and done news, so an answered ask or a reply would
  // stay amber or green while the agent works, and an error would show as done.
  const stateOf = (t: SideTab): SideTab["state"] => {
    const its = a.items.filter((i) => i.sid === t.sid);
    const crew = a.crews.get(t.sid)?.agents ?? [];
    const failed = its.some((i) => i.kind === "stopped") || crew.some((g) => g.state === "failed");
    const needs = its.some((i) => i.kind !== "stopped") || (a.needSids.has(t.sid) && !its.some((i) => i.kind === "stopped")) || crew.some((g) => g.you);
    return liveState(t.state, { needs, working: a.working.has(t.sid) || crew.some((g) => g.state === "working"), failed, done: crew.length > 0 && crew.every((g) => g.state === "done" || g.state === "idle") && crew.some((g) => g.state === "done") });
  };
  const [seen, setSeen] = useState<Map<string, string>>(new Map());
  const [needs, setNeeds] = useState<Map<string, string>>(new Map());
  const asking = tabs.map((t) => `${t.sid}:${t.state}`).join(",");
  useEffect(() => {
    const sids = tabs.map((t) => t.sid);
    if (!sids.length) return;
    void api<{ items: Need[] }>(identity, "/api/needs-you", { method: "POST", body: JSON.stringify({ sids }) })
      .then((got) => setNeeds(new Map(got.items.flatMap((n) => (n.where.sid && n.where.title ? [[n.where.sid, n.where.title] as const] : [])))))
      .catch(() => {});
  }, [identity, asking]); // eslint-disable-line react-hooks/exhaustive-deps
  const titleOf = (t: SideTab) => {
    const r = recents.find((x) => x.sid === t.sid);
    return tabTitle(t, { need: needs.get(t.sid), recent: r ?? (seen.get(t.sid) ? { title: seen.get(t.sid)! } : undefined), attention: a.items.find((i) => i.sid === t.sid)?.title });
  };
  const team = useTeam(identity);
  const mateOf = (t: SideTab) => (t.mate ? team?.teammates.find((m) => m.id === t.mate) : undefined);

  // What SessionView needs, as App loads it: the plan from the workspace; agents and connections only off the open-source edition.
  const [plan, setPlan] = useState<Plan>("free");
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [connections, setConnections] = useState<McpPublic[]>([]);
  useEffect(() => {
    void fetch("/api/workspace", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { workspace?: Parameters<typeof planNow>[0] } | null) => b?.workspace && setPlan(planNow(b.workspace)))
      .catch(() => {});
    if (isLocal()) return;
    void api<{ agents: AgentView[] }>(identity, "/api/agents").then((g) => setAgents(g.agents)).catch(() => {});
    void fetch("/api/mcp", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { connections?: McpPublic[] } | null) => b?.connections && setConnections(b.connections))
      .catch(() => {});
  }, [identity]);

  // A tab looked at: its 24 hours start again. Only when the tab shown changes; main answers with the side state, so never on an update.
  const shownSid = active?.sid ?? "";
  useEffect(() => {
    if (shownSid) q?.touch?.(shownSid);
  }, [shownSid]); // eslint-disable-line react-hooks/exhaustive-deps

  // A tab stored working that the live read finds finished is told to main (quick-panel.ts settle), so it closes after 24 hours and
  // makes room for a ninth start like any done tab: a run too quick for the main window to see working sends no done news.
  const finished = tabs.flatMap((t) => {
    const now = t.state === "working" ? stateOf(t) : t.state;
    return t.state === "working" && (now === "done" || now === "failed") ? [`${t.sid}:${now}`] : [];
  }).join(",");
  useEffect(() => {
    for (const f of finished ? finished.split(",") : []) {
      const at = f.lastIndexOf(":");
      q?.settle?.(f.slice(0, at), f.slice(at + 1) as "done" | "failed");
    }
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // The new-task box: "+" or ⌘T. Main is told once the box is drawn, so its fresh start (the app you were in) reaches it.
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (adding) q?.newTask?.();
  }, [adding]); // eslint-disable-line react-hooks/exhaustive-deps
  // A start lands as a new or newly open tab: the box goes. Refused (eight open), it stays with the line that says why.
  const shape = `${side.active}|${tabs.length}`;
  const lastShape = useRef(shape);
  useEffect(() => {
    if (lastShape.current !== shape) setAdding(false);
    lastShape.current = shape;
  }, [shape]);

  // A menu open lends it the focus: the unpinned panel stays, and Esc is the menu's.
  const menu = useRef(false);
  const escForMenu = useRef(false);
  const onMenu = (open: boolean) => {
    menu.current = open;
    q?.menuOpen?.(open);
  };

  // Read through a ref: the key listener is added once, and must compare with the tab open now.
  const openNow = useRef(side.active);
  openNow.current = side.active;
  const select = (sid: string) => sid !== openNow.current && q?.select?.(sid);
  const openInFriday = (t: SideTab) => q?.open(t.sid, t.invite);

  // Keys: ⌘1 to ⌘8 a tab, ⌘W close it, ⌘T a new task, Esc collapse (a draft in the reply line keeps its Esc). Ctrl off the Mac.
  const keys = useRef({ tabs, active, adding, shape: side.shape });
  keys.current = { tabs, active, adding, shape: side.shape };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const k = keys.current;
      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (mod && !e.altKey && !e.shiftKey) {
        const n = /^Digit([1-8])$/.exec(e.code)?.[1];
        if (n) {
          const t = k.tabs[Number(n) - 1];
          if (t) (e.preventDefault(), select(t.sid));
          return;
        }
        // Only in the panel's shape: in the box a tab is not what's in front of you (main's own ⌘W steps aside there too).
        if (e.code === "KeyW" && k.active && k.shape === "panel") return (e.preventDefault(), q?.closeTab?.(k.active.sid));
        if (e.code === "KeyT") return (e.preventDefault(), setAdding(true));
        return;
      }
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || escForMenu.current) return;
      // A draft keeps its Esc, the box open or not; an ask in the chat never takes it here (AskEscOff below).
      const at = e.target;
      if ((at instanceof HTMLTextAreaElement || at instanceof HTMLInputElement) && at.value.trim()) return;
      e.preventDefault();
      if (k.adding) return setAdding(false);
      q?.collapse?.();
    };
    // A menu closes on Esc before this hears it: whether one was open is read on the way down.
    const snap = (e: KeyboardEvent) => void (e.key === "Escape" && (escForMenu.current = menu.current));
    addEventListener("keydown", snap, true);
    addEventListener("keydown", on);
    return () => (removeEventListener("keydown", snap, true), removeEventListener("keydown", on));
  }, [mac]); // eslint-disable-line react-hooks/exhaustive-deps

  // As many tabs as fit at their narrowest; the rest in the overflow menu, the open one always in view.
  const strip = useRef<HTMLDivElement>(null);
  const [stripW, setStripW] = useState(0);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStripW(el.getBoundingClientRect().width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = stripW ? Math.floor((stripW - STRIP_KEEP) / TAB_MIN) : tabs.length;
  const view = tabsInView(tabs, active?.sid ?? null, fit);

  const headMenu = (): MenuItem[] =>
    active
      ? [
          { label: "Open in Friday", icon: "external", hint: `${mac ? "⌘" : "Ctrl+"}↵`, onSelect: () => openInFriday(active) },
          { label: "Pop out", icon: "arrowUpRight", onSelect: () => q?.popOut?.(active.sid) },
          { label: "Close tab", icon: "x", hint: `${mac ? "⌘" : "Ctrl+"}W`, onSelect: () => q?.closeTab?.(active.sid) },
          { heading: "Where it sits" },
          { label: "Dock left", icon: "sidebar", checked: side.edge === "left", onSelect: () => q?.dock?.("left") },
          { label: "Dock right", icon: "panelRight", checked: side.edge === "right", onSelect: () => q?.dock?.("right") },
          { label: "Float", icon: "expand", checked: side.edge === null, onSelect: () => q?.dock?.("float") },
        ]
      : [];
  const moreMenu = (): MenuItem[] =>
    view.more.map((t) => ({ label: titleOf(t), after: <i className={`qp-dot ${stateOf(t)}`} aria-hidden="true" />, onSelect: () => select(t.sid) }));

  const title = active ? titleOf(active) : "";
  return (
    <div className="qp" data-edge={side.edge ?? "float"} role="region" aria-label="Quick start panel">
      <header className="qp-head">
        {active && <i className={`qp-dot ${stateOf(active)}`} role="img" aria-label={STATE_WORDS[stateOf(active)]} />}
        <span className="qp-title" title={title}>
          {title}
        </span>
        <button type="button" className={`qp-btn${side.pinned ? " on" : ""}`} aria-label="Pin" aria-pressed={side.pinned} title={side.pinned ? "Pinned: stays open" : "Pin"} onClick={() => q?.pin?.(!side.pinned)}>
          <Icon name="pin" size={14} />
        </button>
        <button type="button" className="qp-btn" aria-label="Collapse" title="Collapse  Esc" onClick={() => q?.collapse?.()}>
          <Icon name="minus" size={14} />
        </button>
        <MenuButton className="qp-btn" items={headMenu} label="Thread actions" end onOpenChange={onMenu} />
      </header>
      {adding && <div className="qp-new">{box(() => setAdding(false))}</div>}
      <div className="qp-strip" ref={strip}>
        <div
          className="qp-tabs"
          role="tablist"
          aria-label="Threads"
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const i = view.shown.findIndex((t) => t.sid === active?.sid);
            const next = view.shown[(i + (e.key === "ArrowRight" ? 1 : view.shown.length - 1)) % view.shown.length];
            if (next) (select(next.sid), requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>(`[data-sid="${CSS.escape(next.sid)}"]`)?.focus()));
          }}
        >
          {view.shown.map((t) => {
            const on = t.sid === active?.sid;
            const full = titleOf(t);
            const mate = mateOf(t);
            return (
              <button
                key={t.sid}
                type="button"
                role="tab"
                data-sid={t.sid}
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                className={`qp-tab${on ? " on" : ""}`}
                title={full}
                onClick={() => select(t.sid)}
                onAuxClick={(e) => e.button === 1 && q?.closeTab?.(t.sid)}
              >
                <i className={`qp-dot ${stateOf(t)}`} role="img" aria-label={STATE_WORDS[stateOf(t)]} />
                {mate && <Face seed={mate.look ?? mate.name} size={14} />}
                <span>{shortTitle(full)}</span>
              </button>
            );
          })}
        </div>
        {view.more.length > 0 && (
          <MenuButton className="qp-btn qp-more" items={moreMenu} label={`${view.more.length} more threads`} end compact onOpenChange={onMenu}>
            <span className="qp-more-n">+{view.more.length}</span>
          </MenuButton>
        )}
        <button type="button" className="qp-btn qp-add" aria-label="New task" aria-pressed={adding} title={`New task  ${mac ? "⌘" : "Ctrl+"}T`} onClick={() => setAdding((x) => !x)}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      {side.full && (
        <div className="qp-full" role="status">
          Close a tab to start another
        </div>
      )}
      <div
        className="qp-body"
        onKeyDownCapture={(e) => {
          // ⌘↵ in the reply line opens the thread in Friday rather than sending.
          const mod = mac ? e.metaKey : e.ctrlKey;
          if (mod && e.key === "Enter" && active && e.target instanceof HTMLTextAreaElement && e.target.id === "composer-input") {
            e.preventDefault();
            e.stopPropagation();
            openInFriday(active);
          }
        }}
      >
        {active && (
          <AskEscOff.Provider value={true}>
          <Suspense fallback={null}>
            <SessionView
              key={active.sid}
              sid={active.sid}
              invite={active.invite}
              identity={identity}
              agents={agents}
              onSeen={(r) => r.title && setSeen((m) => (m.get(r.sid) === r.title ? m : new Map(m).set(r.sid, r.title)))}
              onInvites={noop}
              doc={DOC}
              onDocChange={noop}
              plan={plan}
              connections={connections}
              beside
            />
          </Suspense>
          </AskEscOff.Provider>
        )}
      </div>
    </div>
  );
}

const DOC = { open: false, width: 0 };
/** Said to a screen reader for a tab's dot. */
const STATE_WORDS: Record<SideTab["state"], string> = { working: "Working", needs: "Needs you", done: "Done", failed: "Failed" };
