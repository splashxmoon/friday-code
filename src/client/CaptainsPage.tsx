/**
 * Captains: goals, Captains and the agent board in one page (Arun, 2026-12-04: "I think goal and captains should moved into one
 * page... and someway integrate agent board as well", then "maximum visibility" without the noise; v5 approved: "Ok looks good").
 * Design: Friday Work HQ/product/designs/captains-goals (mock-v5, notes.md v3–v5).
 *
 * The rail's Captains place. On the left, the Captains: All, then each. In the middle, what is picked: All (the numbers line, what
 * needs you in one line with Review, the away line, a row per Captain that opens into its agents as lanes), a Captain (its goals,
 * the sessions it keeps going, today's insights), or a goal (its plan with Start; its agents as lanes with a trail per task while it
 * runs; the result, how it went and the proof once done). On the right, Activity (Timeline in a goal), an agent's monitor, or the
 * chat with the Captain. The sessions board (every coding session as cards, its Timeline and Needs you) is a view of All.
 *
 * Every number is read from the Captains' records, their sessions and the Needs you list (captains-model.ts); loaded when opened.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Badge, Breadcrumb, Button, Card, ContextMenu, Dialog, DropdownMenu, IconButton, ScrollArea, SegmentedControl, Separator, Switch, Tooltip, type ContextMenuItem, type DropdownMenuItem } from "@/components/affect";
import { DecisionCard, type Decision, type DecisionAnswer } from "@/components/affect-pro/decision-card";
import { AgentPlan, type PlanStep } from "@/components/affect-pro/agent-plan";
import type { ManagerThread, Plan, PlanTask } from "../managers.js";
import type { Need } from "../needs-rank.js";
import { api } from "./api.js";
import { hostApi, useMachine } from "./local.js";
import { notificationsOn } from "./prefs.js";
import { inOf, turnUsd, type FallTurn } from "../cost-fall.js";
import { EngineMark } from "./BrandMarks.js";
import { newThreadHome } from "./threads-data.js";
import {
  allEvents,
  asksOf,
  clipOfPlan,
  clipText,
  estimator,
  eventsOf,
  goalsOf,
  hhmm,
  landingOf,
  lanesOf,
  mins,
  modelWord,
  needsYouOf,
  nobodyBlocked,
  planLeft,
  proofCounts,
  proofOfTask,
  realTasks,
  agentOf,
  agentStatus,
  taskTitle,
  taskTool,
  toolName,
  trailOf,
  TASK_RANK,
  TASK_TONE,
  TASK_WORD,
  taskStateOf,
  type TaskState,
  type Ask,
  type Cap,
  type Dot as DotKind,
  type Est,
  type Ev,
  type GoalRef,
  plural,
  type ProofCounts,
  type ProofKind,
  type TrailStep,
} from "./captains-model.js";
import { AgentLanes, type LaneTask } from "./components/agent-viz/AgentLanes.js";
import { AgentTrail } from "./components/agent-viz/AgentTrail.js";
import { useRailLimits } from "./gauge.js";
import { dragEnds } from "./drag-end.js";
import { Icon } from "./icons.js";
import { openOutside } from "./openOutside.js";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool, type SessionEvent } from "../types.js";
import type { VerdictBody } from "../verdict.js";
import { useManagers, type ManagerView, type ManagersApi } from "./Managers.js";
import type { Identity, Project, RecentSession } from "./storage.js";
import { RepoTile, capFolder, isCopyFolder, managerFor, normFolder, repoGroupsOf, repoKeyer, sameNameWord } from "./project-captain.js";
import { BlobFace } from "./teammate-face.js";
import { commandRisk } from "../command-class.js";
import { ConfirmDialog, relTime, type Confirmation } from "./ui.js";
import { isTeamSid } from "./Teammates.js";
import { TicketsSection } from "./Tickets.js";
import { STATIONS, STATION_KINDS } from "../line.js";
import { keepWatched, watched } from "./captains-watch.js";
import { StatusMark } from "./status-mark.js";
import "./captain-page.css";
import "./captains-page.css";

const CaptainSettingsPage = lazy(() => import("./CaptainSettingsPage.js"));
const LineSetupPage = lazy(() => import("./LineSetupPage.js"));
const NewCaptainPick = lazy(() => import("./LineSetupPage.js").then((x) => ({ default: x.NewCaptainPick })));
const CaptainRecapPage = lazy(() => import("./components/agent-viz/captain-recap-page.js"));
const TaskWork = lazy(() => import("./components/agent-viz/captain-places.js").then((x) => ({ default: x.TaskWork })));
const EvidenceCard = lazy(() => import("./EvidenceCard.js").then((x) => ({ default: x.EvidenceCard })));
const ProofClipCard = lazy(() => import("./ProofClipCard.js").then((x) => ({ default: x.ProofClipCard })));
const CrewPanel = lazy(() => import("./components/agent-viz/captain-places.js").then((x) => ({ default: x.CrewPanel })));
const AgentMonitor = lazy(() => import("./components/agent-viz/AgentMonitor.js").then((x) => ({ default: x.AgentMonitor })));

/** Where the page is: All, a Captain, one of its goals, or the sessions board. */
export interface CaptainsAt {
  captain?: string;
  goal?: string;
  sessions?: boolean;
  /** The Captain's settings page (its gear), under the Captain. */
  settings?: boolean;
  /** Setting up its Line, step by step (LineSetupPage), under the Captain. */
  setup?: boolean;
  /** Tickets (Ticket → PR), the list's own row since All went (2026-12-09). */
  tickets?: boolean;
}

export interface CaptainsPageProps {
  identity: Identity;
  recents: RecentSession[];
  projects: Project[];
  /** A project you made, its folder picked here for its Captain: kept on it, so its new threads start there. */
  setProjectFolder?: (id: string, folder: string) => void;
  /** Sessions running now, and those waiting on you (Attention.tsx). */
  working: ReadonlySet<string>;
  needSids: ReadonlySet<string>;
  at: CaptainsAt;
  go: (at: CaptainsAt) => void;
  /** A session, opened where sessions open. */
  onOpen: (sid: string) => void;
  /** The sessions board (Board.tsx), drawn when that view is picked. */
  board: () => ReactNode;
}

const SIDE_KEY = "friday.captains.side";
// Open until you hide it (Arun, 2026-12-04: "this should be opened by default too"); hiding it is remembered.
const readSide = () => {
  try {
    // Shut unless it was opened (2026-12-07, the simpler Captain: the box is the page's centre, the side panel on request).
    return localStorage.getItem(SIDE_KEY) === "shown";
  } catch {
    return false;
  }
};
/** The chat with the Captain left open in the side panel, per computer: it opens there again on a Captain. */
/** A Captain's page opens on its Line unless Tasks was picked last (Arun, 2026-12-09: "Line" as the Captain's first tab). */
const keep = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* kept for this visit */
  }
};

/* ── Small parts ────────────────────────────────────────────────────────────────────────────────────────────────────── */

function Face({ seed, size = 20, cap, off }: { seed: string; size?: number; cap?: boolean; off?: boolean }) {
  return (
    <span className="cps-face" style={{ width: size, height: size }} aria-hidden>
      <BlobFace seed={seed} size={size} hat={!!cap} eyes={off ? "closed" : "open"} />
    </span>
  );
}
const Dot = ({ s }: { s: DotKind }) => (s === "done" ? <Icon name="check" size={12} className="cps-ck" /> : <span className={`pd ${s}`} />);
const PROOF_WORD: Record<ProofKind, string> = { ok: "Proven", ck: "Checking", bad: "Failed", nr: "Not run" };
function ProofMarks({ p }: { p: ProofCounts }) {
  const out: ReactNode[] = [];
  const mk = (k: string, cls: string, n: number, word: string) => (
    <span key={k} className={cls} title={`${n} ${word}`} role="img" aria-label={`${n} ${word}`}>
      <i className={`p ${k}`} aria-hidden />
      <span aria-hidden>{n}</span>
    </span>
  );
  if (p.ok) out.push(mk("ok", "pf", p.ok, "proven"));
  if (p.ck) out.push(mk("ck", "pf", p.ck, "checking"));
  if (p.bad) out.push(mk("bad", "pf bad", p.bad, "failed"));
  if (p.nr) out.push(mk("nr", "pf", p.nr, "not run"));
  return out.length ? <>{out}</> : <span className="dash">—</span>;
}
const ProofWord = ({ k }: { k: ProofKind }) => (
  <span className={`pf${k === "bad" ? " bad" : ""}`}>
    <i className={`p ${k}`} />
    {PROOF_WORD[k]}
  </span>
);
const Sep = () => <i className="cps-dotsep">·</i>;

/** One of the page's one-line rows: a label, its line, and something at the end. */
function Line({ k, icon, children, end }: { k: string; icon?: ReactNode; children: ReactNode; end?: ReactNode }) {
  return (
    <div className="cps-line">
      <span className="k">
        {icon}
        {k}
      </span>
      <span className="v">{children}</span>
      <span className="e">{end}</span>
    </div>
  );
}

/** Set by All's New goal: the Captain's box takes the focus when its page opens. */
let focusNext = false;
const takeFocus = (el: HTMLTextAreaElement | null) => {
  if (focusNext && el) (el.focus(), (focusNext = false));
};

/* ── Data ───────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** What waits on you across every session (needs-you.ts), read with the page so it can be answered here. */
function useNeeds(identity: Identity, recents: RecentSession[]) {
  const [items, setItems] = useState<Need[]>([]);
  const sids = recents.map((r) => r.sid).join(",");
  const load = useCallback(async () => {
    if (document.hidden) return;
    const got = await api<{ items: Need[] }>(identity, "/api/needs-you", { method: "POST", body: JSON.stringify({ sids: sids ? sids.split(",") : [] }) }).catch(() => null);
    if (got?.items) setItems(got.items);
  }, [identity, sids]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    const now = () => void load();
    addEventListener("friday:attention", now);
    document.addEventListener("visibilitychange", now);
    return () => (clearInterval(t), removeEventListener("friday:attention", now), document.removeEventListener("visibilitychange", now));
  }, [load]);
  return { items, load };
}

/** The page's clock: a re-read every 15 seconds keeps "now" and "4m ago" honest without ticking clocks. */
function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Each agent lane's turns and edits (POST /api/edits, as the Captain's changes panel reads them), every 10 seconds while shown. */
type LaneLog = { sid: string; lane?: string; start: number | null; edits: { at: number; file: string; added: number; removed: number }[]; turns: { ask: string; start: number; end: number | null; state: "running" | "done" | "failed"; steps: number }[] };
/** What the Captain's sessions changed; `once` for a finished goal, where nothing new comes. */
function useLaneLogs(identity: Identity, m: Cap | undefined, on: boolean, once = false) {
  const [list, setList] = useState<LaneLog[]>([]);
  const sid = m?.sid;
  const folder = m?.project.folder;
  useEffect(() => {
    if (!on || !sid || !folder) return;
    let off = false;
    const read = () =>
      api<{ threads: LaneLog[] }>(identity, "/api/edits", { method: "POST", body: JSON.stringify({ sids: [sid], folder, split: true }) })
        .then((r) => !off && setList(r.threads ?? []))
        .catch(() => {});
    void read();
    const t = once ? undefined : setInterval(() => document.visibilityState === "visible" && void read(), 10_000);
    return () => ((off = true), clearInterval(t));
  }, [identity, sid, folder, on, once]);
  return list;
}

/** Lines and files the given lanes changed (their edits as /api/edits reads them), "+1,026 −210 · 14 files"; null with none. */
function changedOf(logs: LaneLog[], lanes: ReadonlySet<string>, since = 0): string | null {
  let add = 0;
  let del = 0;
  const files = new Set<string>();
  for (const l of logs) {
    if (!l.lane || !lanes.has(l.lane)) continue;
    for (const e of l.edits) {
      if (since && (l.start ?? 0) + e.at * 1000 < since) continue;
      add += e.added;
      del += e.removed;
      files.add(e.file);
    }
  }
  return files.size ? `+${add.toLocaleString()} −${del.toLocaleString()} · ${files.size} file${files.size === 1 ? "" : "s"}` : null;
}

/* ── The page ───────────────────────────────────────────────────────────────────────────────────────────────────────── */

export default function CaptainsPage(p: CaptainsPageProps) {
  const { identity } = p;
  const a = useManagers(identity);
  // Each Captain's threads as its project's card in the sidebar lists them, live from Attention (Arun, 2026-12-04: "there is no
  // threads for this", "we need multi thread orchestration and management for captains").
  const caps = useMemo(() => withThreads(a.managers as unknown as Cap[], p.recents, p.working, p.needSids), [a.managers, p.recents, p.working, p.needSids]);
  const needs = useNeeds(identity, p.recents);
  const now = useNow();
  const est = useMemo(() => estimator(caps), [caps]);
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const allAsks = useMemo(() => asksOf(caps, needs.items, now), [caps, needs.items, now]);
  const asks = useMemo(() => allAsks.filter((x) => !answered.has(x.id)), [allAsks, answered]);
  // An answer is kept back only while its ask is still listed (the bug sweep, 2026-12-10): kept for good, an ask that came again
  // under the same id (an agent's next go-ahead, a ticket stopping again) never showed until a reload.
  useEffect(() => {
    const ids = new Set(allAsks.map((x) => x.id));
    setAnswered((s) => ([...s].every((id) => ids.has(id)) ? s : new Set([...s].filter((id) => ids.has(id)))));
  }, [allAsks]);
  // No All any more (Arun, 2026-12-09: "get rid of the all tab and view instead"): Captains opens the Captain you had open last, else
  // the first; one that's gone falls back the same way, said once.
  const asked = p.at.captain ? caps.find((x) => x.id === p.at.captain) : undefined;
  const lastId = ((): string | null => {
    try {
      return localStorage.getItem(LAST_KEY);
    } catch {
      return null;
    }
  })();
  const m = asked ?? (p.at.sessions || p.at.tickets || (p.at.captain && !a.loaded) ? undefined : (caps.find((x) => x.id === lastId) ?? caps[0]));
  useEffect(() => {
    if (!m) return;
    try {
      localStorage.setItem(LAST_KEY, m.id);
    } catch {
      /* it opens on the first */
    }
  }, [m?.id]);
  const goals = useMemo(() => (m ? goalsOf(m) : []), [m]);
  const goal = m && p.at.goal ? goals.find((g) => g.key === p.at.goal) : undefined;
  const [review, setReview] = useState<{ open: boolean; first?: string }>({ open: false });
  const openReview = (first?: string) => setReview({ open: true, ...(first ? { first } : {}) });
  // A Captain is a project linked up, in one pick (Arun, 2026-12-04: "it should only offer to link up to a project"). Made off,
  // with the defaults, then its steps open first (Arun, 2026-12-09: "we should have the step form be the first thing"): Make the
  // Captain turns it on; Cancel removes it, so nothing is left behind. Show me the plan first starts on (Arun, 2026-12-09: "show
  // the plan by default ... when you start something"): each task's plan waits for Start.
  const [adding, setAdding] = useState<string | null>(null);
  /** New Captain's project step, in place of the page. */
  const [picking, setPicking] = useState(false);
  /** The Captain made a moment ago, on its steps until Make the Captain or Cancel. */
  const readFresh = () => {
    try {
      return localStorage.getItem(FRESH_KEY);
    } catch {
      return null;
    }
  };
  const [fresh, setFresh0] = useState<string | null>(readFresh);
  // Read again on each way to a Captain's steps (the bug sweep, 2026-12-10): the sidebar's rocket writes it while this page may be
  // open already, and its new Captain's steps had no Cancel to remove it.
  useEffect(() => setFresh0(readFresh()), [p.at.captain, p.at.setup]); // eslint-disable-line react-hooks/exhaustive-deps
  // Kept for the tab, so a reload on its steps (or the sidebar's rocket, which made it) still has Cancel remove it.
  const setFresh = (id: string | null) => {
    setFresh0(id);
    try {
      if (id) localStorage.setItem(FRESH_KEY, id);
      else localStorage.removeItem(FRESH_KEY);
    } catch {
      /* this tab only */
    }
  };
  const addTo = async (pick: CapPick) => {
    if (adding) return;
    setAdding(pick.folder);
    // A project you made keeps the folder picked for it, and its Captain is its own (Arun, 2026-12-05: "Build it").
    if (pick.projectId && !p.projects.find((x) => x.id === pick.projectId)?.folder) p.setProjectFolder?.(pick.projectId, pick.folder);
    const look = FACES[[...pick.name].reduce((n, c) => n + c.charCodeAt(0), 0) % FACES.length]!;
    const ok = await a.create({ on: false, folder: pick.folder, name: pick.name, look, level: "run", autonomy: "ask", mind: false, startThreads: true, startQueued: true, checkWork: true, splitWork: true, tidyIdle: true, dailyWakes: 40, quiet: null, tool: "claude", model: "haiku", stepUp: "sonnet", ...(pick.projectId ? { projectId: pick.projectId } : {}) });
    if (!ok) fail(a.lastError() || `Couldn't add a Captain to ${pick.name}.`);
    const got = ok ? await api<{ managers?: Cap[] }>(p.identity, "/api/managers").catch(() => null) : null;
    setAdding(null);
    const made = got?.managers?.find((x) => (pick.projectId ? x.project.projectId === pick.projectId : !x.project.projectId) && sameFolder(x.project.folder, pick.folder));
    if (made) (setPicking(false), setFresh(made.id), refresh(), p.go({ captain: made.id, setup: true }));
  };
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  // The right panel: Activity (Timeline in a goal), a task's agent, or the chat with the Captain; hidden is remembered.
  const [sideOn, setSideOn0] = useState(readSide);
  const setSideOn = (v: boolean) => (setSideOn0(v), keep(SIDE_KEY, v ? "shown" : null));
  const [side, setSide0] = useState<SideState>({ kind: "activity" });
  // The chat's open or closed is kept; Activity, the monitor and goals leave it as it was.
  const setSide = (s: SideState) => setSide0(s);
  const [drawer, setDrawer] = useState<null | "recap" | "changes">(null);
  // The goal being edited in place (its key), from its row's Edit or its own Edit goal; left when you go elsewhere.
  const [edit, setEdit] = useState<string | null>(null);
  useEffect(() => setEdit((e) => (e && e === p.at.goal ? e : null)), [p.at.goal, p.at.captain]);
  const [crewView, setCrewView] = useState<"changes" | "cost">("changes");
  const [crewSel, setCrewSel] = useState<string | null>(null);
  useEffect(() => (setSide0({ kind: "activity" }), setDrawer(null)), [p.at.captain, p.at.goal]); // eslint-disable-line react-hooks/exhaustive-deps
  // Its settings opened over its Details or Changes: the drawer goes, or it sat over the settings page's sections (2026-12-07).
  useEffect(() => void (p.at.settings && setDrawer(null)), [p.at.settings]);
  // An older Captain opened here moves to the new way (plans and its own agents), from its old level, as its chat did on open.
  useEffect(() => {
    if (m && m.autonomy === undefined) void a.change(m.id, { autonomy: m.level === "watch" ? "ask" : m.level === "run" ? "run" : "merge" });
  }, [m?.id, m?.autonomy]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Show changes" from captain-places (the chat that also opened from here went, 2026-12-10).
  useEffect(() => {
    const panel = () => setDrawer("changes");
    addEventListener("friday:captain-panel", panel);
    return () => removeEventListener("friday:captain-panel", panel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Its width decides the layout: wide (list, center, side), middle (list, center), narrow (tabs and a switcher).
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1400);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const narrow = width < 760;
  const roomForSide = width >= 1080;
  const [tab, setTab] = useState<"caps" | "act">("caps");
  // The side panel's width, dragged by its left edge as the coding view's overview is (WorkRail's .wr-grip): Activity's and the
  // chat's each kept (Arun, 2026-12-04: "make the side panel for the side chat and timeline draggable").
  const [sideW, setSideW] = useState<{ act: number; chat: number }>(() => {
    try {
      return { act: 288, chat: 380, ...(JSON.parse(localStorage.getItem(SIDE_W_KEY) ?? "{}") as object) };
    } catch {
      return { act: 288, chat: 380 };
    }
  });

  const refresh = () => (void a.read(), void needs.load());
  const done = (id: string) => setAnswered((s) => new Set(s).add(id));
  // What went wrong, said once at the foot of the page (the audit, 2026-12-04: Add Captain, Plan it, Retry and the rest failed silently).
  // Something that didn't go through is said the way the rest of the app says things: its notice.
  const fail = useCallback((msg: string) => void dispatchEvent(new CustomEvent("friday:notice", { detail: msg })), []);
  useEffect(() => {
    if (a.error) fail(a.error);
  }, [a.error, fail]);

  /** An ask answered from the Review sheet, a lane's pin or a goal's needs line. */
  const answer = async (ask: Ask, ans: DecisionAnswer, always = false) => {
    done(ask.id);
    const cap = ask.cap;
    const post = (path: string, body?: unknown) => api(identity, path, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) }).then(() => true, () => false);
    let ok = true;
    if (ask.kind === "question" && ask.at && cap) {
      const text = typeof ans === "object" ? ("text" in ans ? ans.text : (ask.options?.find((o) => o.id === ans.option)?.title ?? "")) : ans === "approve" ? "Yes" : "No";
      ok = await a.answer(cap, ask.at, text);
    } else if (ask.need) {
      const n = ask.need;
      const value = typeof ans === "object" ? ("text" in ans ? ans.text : ans.option) : ans === "approve" ? (n.choices.find((c) => c.value === "yes")?.value ?? n.choices[0]?.value ?? "yes") : (n.choices.find((c) => c.value === "no")?.value ?? "no");
      ok = await post("/api/needs-you/answer", { id: n.id, answer: value, edited: typeof ans === "object" && "text" in ans, ...(always && ans === "approve" ? { always: true } : {}) });
    } else if (ask.kind === "plan" && cap && ask.plan) {
      // Not now moves on: the plan stays a draft on its goal for later.
      if (ans === "approve") ok = await post(`/api/managers/${cap}/plans/${ask.plan}/start`);
    } else if (ask.kind === "hold" && cap && ask.plan) {
      if (ans === "approve") ok = await post(`/api/managers/${cap}/plans/${ask.plan}/merge`);
      else if (ask.goal) (setAnswered((s) => (s.delete(ask.id), new Set(s))), setReview({ open: false }), p.go({ captain: cap, goal: ask.goal }));
    } else if (ask.kind === "goahead" && cap && ask.agent) ok = await a.answerAgent(cap, ask.agent, ans === "approve");
    // It didn't go: the ask comes back, saying so.
    if (!ok) (setAnswered((s) => (s.delete(ask.id), new Set(s))), fail("That didn't go through. Try again."));
    refresh();
  };

  const openTask = (sid?: string) => sid && p.onOpen(sid);
  const shared: Shared = { p, a, caps, asks, est, now, openReview, answer, narrow, addTo: (x) => void addTo(x), newCaptain: () => setPicking(true), adding, fail, refresh, openTask, edit, setEdit, confirm: setConfirm };
  // One level up: out of an edit, a goal to its Captain, a Captain or the sessions board to All. The header's ← and ⌘[.
  const up = () => (edit ? setEdit(null) : p.at.goal || p.at.settings || p.at.setup ? p.go({ captain: p.at.captain! }) : p.at.sessions || p.at.tickets ? p.go({}) : undefined);
  const upRef = useRef(up);
  upRef.current = up;
  const keysRef = useRef({ review: () => {}, write: () => {} });
  keysRef.current = {
    // R: the asks, when there are any.
    review: () => asks.length > 0 && openReview(),
    // N: the box if it shows, else this Captain's New task page.
    write: () => {
      const box = document.querySelector<HTMLTextAreaElement>(".cps-ctr .cps-box textarea, .cps-ctr .cps-start textarea");
      if (box) return box.focus();
      const btn = document.querySelector<HTMLElement>('[data-testid="new-task-btn"]');
      if (btn) return btn.click();
      if (m) (focusNext = true), p.go({ captain: m.id });
    },
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = !!(e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]");
      if (typing || e.defaultPrevented) return;
      if (e.key === "[" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) return (e.preventDefault(), upRef.current());
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || document.querySelector("[role=dialog], [role=menu]")) return;
      const key = e.key.toLowerCase();
      if (key === "r") (e.preventDefault(), keysRef.current.review());
      else if (key === "n") (e.preventDefault(), keysRef.current.write());
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);

  // A new page: if what was clicked went away with the old one, the focus starts at its heading, not lost on the body.
  const navKey = `${p.at.captain ?? ""}|${p.at.goal ?? ""}|${p.at.sessions ? 1 : 0}|${p.at.settings ? 1 : 0}|${p.at.setup ? 1 : 0}`;
  const firstNav = useRef(true);
  // A move elsewhere closes the project pick, except Back from a new Captain's first step, which moves to the pick itself.
  const pickNext = useRef(false);
  useEffect(() => (setPicking(pickNext.current), void (pickNext.current = false)), [navKey]);
  useEffect(() => {
    if (firstNav.current) return void (firstNav.current = false);
    const t = setTimeout(() => {
      const f = document.activeElement;
      if (f && f !== document.body && f.isConnected) return;
      const h = document.querySelector<HTMLElement>(".cps-ctr h2, .cps-ctr h1");
      if (!h) return;
      if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
      h.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [navKey]);

  const loaded = a.loaded;
  const empty = loaded && !caps.length && !p.at.sessions && !p.at.tickets;
  // A Captain or goal gone: back to All, saying so.
  const gone = !!p.at.captain && loaded && !asked;
  useEffect(() => {
    if (gone) dispatchEvent(new CustomEvent("friday:notice", { detail: "That Captain is gone. It may have been removed." }));
  }, [gone]);
  const scope = goal && m ? { kind: "goal" as const, m, goal } : m ? { kind: "cap" as const, m } : { kind: "all" as const };
  // Its settings and steps only for the Captain asked for (the bug sweep, 2026-12-10): one that's gone fell back to another Captain,
  // whose settings then showed under the gone one's place.
  const setting = !!p.at.settings && !!asked && !p.at.sessions;
  // A new Captain closed before its last step is a draft: still off, it opens on its steps again until it is made or discarded
  // (Arun, 2026-12-11, the step form: "closing loses nothing"). Kept across restarts (FRESH_KEY in localStorage).
  const draft = !!asked && asked.id === fresh && !asked.on;
  const settingUp = (!!p.at.setup || draft) && !p.at.settings && !!asked && !p.at.sessions;
  const sideShown = !picking && !p.at.sessions && !setting && !settingUp && !empty && sideOn && (roomForSide || narrow || (scope.kind === "goal" && side.kind === "monitor")) && (narrow || scope.kind !== "cap");

  // The panel's buttons only where the panel can show: beside the page when there's room, as the Activity tab when narrow (the
  // audit, 2026-12-04: between the two they did nothing).
  const sideToggle = roomForSide ? (
    <SideToggle on={sideShown} set={setSideOn} />
  ) : null;
  const center = picking ? (
    <Suspense fallback={null}>
      <NewCaptainPick
        list={projectsOf(p.recents, caps, p.working, p.projects)}
        taken={caps.map((c) => c.project.name)}
        adding={adding}
        onPick={(x) => void addTo(x)}
        where={(x) => whereFor(shared, x as Free)}
        other={window.fridayDesktop?.pickFolder ? () => otherFolder(shared) : undefined}
        onCancel={() => setPicking(false)}
      />
    </Suspense>
  ) : p.at.sessions ? (
    <>
      <header className="cps-hd">
        <Back onClick={() => p.go({})} />
        <Breadcrumb items={[{ label: "Captains", onClick: () => p.go({}) }, { label: "Sessions" }]} />
        <span className="cps-sp" />
        <ViewMenu sh={shared} />
      </header>
      <div className="cps-board">{p.board()}</div>
    </>
  ) : setting && m ? (
    <Suspense fallback={null}>
      <CaptainSettingsPage m={m as unknown as ManagerView} a={a} onBack={() => p.go({ captain: m.id })} onGone={() => p.go({})} />
    </Suspense>
  ) : settingUp && m ? (
    <Suspense fallback={null}>
      <LineSetupPage
        m={m as unknown as ManagerView}
        a={a}
        // A draft's close keeps it and goes back to the Captains; it opens on its steps again from there.
        onBack={() => (draft ? p.go({}) : p.go({ captain: m.id }))}
        onDone={() => (setFresh(null), p.go({ captain: m.id }))}
        // Only one still off: a Captain that's running is never removed by its steps' Cancel.
        fresh={
          fresh === m.id && !m.on
            ? {
                onCancel: () => void a.remove(m.id).then(() => (setFresh(null), refresh(), p.go({}))),
                onRepick: () => void a.remove(m.id).then(() => ((pickNext.current = true), setFresh(null), refresh(), p.go({}))),
              }
            : undefined
        }
      />
    </Suspense>
  ) : p.at.tickets ? (
    <>
      <header className="cps-hd"><b>Tickets</b></header>
      <div className="cps-main simple cps-tickets" data-testid="captains-tickets">
        <TicketsSection identity={p.identity} narrow={narrow} />
      </div>
    </>
  ) : !loaded && a.unread ? (
    <>
      <header className="cps-hd"><b>Captains</b></header>
      <div className="cps-empty" data-testid="captains-unread" role="alert">
        <p>Couldn't read your Captains.</p>
        <Button variant="secondary" size="sm" icon={<Icon name="refresh" size={13} />} onClick={() => void a.reread()}>Try again</Button>
      </div>
    </>
  ) : empty ? (
    <Empty sh={shared} />
  ) : scope.kind === "goal" ? (
    <GoalView sh={shared} m={scope.m} g={scope.goal} setConfirm={setConfirm} side={side} setSide={(s) => (setSide(s), setSideOn(true), narrow && s.kind === "monitor" && setTab("act"))} onDrawer={setDrawer} sideToggle={sideToggle} />
  ) : scope.kind === "cap" ? (
    <CaptainView sh={shared} m={scope.m} onSettings={() => p.go({ captain: scope.m.id, settings: true })} onDrawer={setDrawer} setConfirm={setConfirm} sideToggle={sideToggle} />
  ) : (
    null
  );

  const sidePanel =
    side.kind === "monitor" && scope.kind === "goal" ? (
      <MonitorSide sh={shared} m={scope.m} g={scope.goal} task={side.task} onClose={() => setSide({ kind: "activity" })} />
    ) : (
      <ActivitySide sh={shared} scope={scope} onHide={() => setSideOn(false)} narrow={narrow} />
    );

  const sideKind = "act";
  const sideMax = Math.max(SIDE_MIN, width - 200 - 480);
  const sideWidth = Math.round(Math.min(Math.max(sideW[sideKind], SIDE_MIN), sideMax));
  const keepSideW = (w: number) =>
    setSideW((x) => {
      const kept = { ...x, [sideKind]: Math.round(Math.min(Math.max(w, SIDE_MIN), sideMax)) };
      try {
        localStorage.setItem(SIDE_W_KEY, JSON.stringify(kept));
      } catch {
        /* a preference */
      }
      return kept;
    });
  const dragSide = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = root.current;
    if (!el) return;
    e.preventDefault();
    const right = el.getBoundingClientRect().right;
    let next = sideWidth;
    let frame = 0;
    document.body.classList.add("resizing", "resizing-x");
    const held = dragEnds(e, () => up());
    const move = (ev: PointerEvent) => {
      if (!held.live(ev)) return;
      next = Math.min(Math.max(right - ev.clientX, SIDE_MIN), sideMax);
      frame ||= requestAnimationFrame(() => ((frame = 0), el.style.setProperty("--side-w", `${next}px`)));
    };
    const up = () => {
      if (frame) cancelAnimationFrame(frame);
      document.body.classList.remove("resizing", "resizing-x");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", held.stop);
      removeEventListener("pointercancel", held.stop);
      keepSideW(next);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", held.stop);
    addEventListener("pointercancel", held.stop);
  };

  return (
    <div ref={root} style={{ "--side-w": `${sideWidth}px` } as CSSProperties} className={`cps${narrow ? " narrow" : ""}${sideShown && !narrow ? "" : " noside"}${picking || settingUp ? " form" : ""}`} data-testid="captains-page">
      {/* A Captain's page has its own panel (its tasks); everywhere else, the list of Captains. */}
      {/* The step form takes the page (the approved mock, 2026-12-11): no list beside it. */}
      {!narrow && !picking && !settingUp && <CapList sh={shared} sel={p.at.sessions ? "sessions" : p.at.tickets ? "tickets" : (m?.id ?? "")} goal={goal?.key} />}
      {/* A Captain picked: its page (the testid older specs and tools reach a Captain's page by). */}
      <section className="cps-ctr" aria-label={m ? `${m.project.name}'s Captain` : "Captains"} {...(m && !p.at.sessions ? { "data-testid": "captain-page" } : {})}>
        {narrow && !p.at.sessions && !empty && (
          <NarrowHead sh={shared} m={m} goal={goal} tab={tab} setTab={setTab} />
        )}
        {narrow && tab === "act" && !p.at.sessions && !empty ? <div className="cps-narrow-act">{sidePanel}</div> : center}
        {drawer && m && (
          <div className={`cps-drawer ${drawer}`} role="region" aria-label={drawer === "recap" ? "Details" : "Changes and cost"}>
            <Suspense fallback={null}>
              {drawer === "recap" ? (
                <CaptainRecapPage identity={identity} m={m as unknown as ManagerView} a={a} open={p.onOpen} onBack={() => setDrawer(null)} pid={goal?.plan?.id} />
              ) : (
                <CrewPanel identity={identity} m={m as unknown as ManagerView} open setOpen={(o) => !o && setDrawer(null)} sel={crewSel} setSel={setCrewSel} view={crewView} setView={setCrewView} />
              )}
            </Suspense>
          </div>
        )}
      </section>
      {sideShown && !narrow && (
        <aside className="cps-side">
          <div
            className="wr-grip"
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize the side panel"
            aria-valuenow={sideWidth}
            aria-valuemin={SIDE_MIN}
            aria-valuemax={sideMax}
            onPointerDown={dragSide}
            onDoubleClick={() => keepSideW(288)}
            onKeyDown={(e) => {
              const by = e.key === "ArrowLeft" ? 24 : e.key === "ArrowRight" ? -24 : 0;
              if (!by && e.key !== "Home") return;
              e.preventDefault();
              keepSideW(e.key === "Home" ? 288 : sideWidth + by);
            }}
          />
          {sidePanel}
        </aside>
      )}
      <ReviewSheet sh={shared} open={review.open} first={review.first} onClose={() => setReview({ open: false })} />
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

interface Shared {
  p: CaptainsPageProps;
  a: ManagersApi;
  caps: Cap[];
  asks: Ask[];
  est: Est;
  now: number;
  openReview: (first?: string) => void;
  answer: (ask: Ask, ans: DecisionAnswer, always?: boolean) => Promise<void>;
  narrow: boolean;
  addTo: (pick: CapPick) => void;
  /** New Captain: its steps, the project first. */
  newCaptain: () => void;
  adding: string | null;
  /** Says what went wrong at the foot of the page. */
  fail: (msg: string) => void;
  /** Asks before something that can't be taken back (the app's ConfirmDialog). */
  confirm: (c: Confirmation) => void;
  refresh: () => void;
  openTask: (sid?: string) => void;
  edit: string | null;
  setEdit: (key: string | null) => void;
}

/** The projects Friday knows from the sessions list: their folders, and how many sessions run in each. */
/**
 * The projects in use, as the coding sidebar shows them (Arun, 2026-12-04: "THIS SHOULD ONLY APPEAR FOR CURRENT PROJECTS IN USE"):
 * a card per repo by name, from your own threads' home folder; never a crew room or a crew mate's, never a folder Friday made for
 * one thread, never its worktree copies as projects of their own. Those without a Captain, busiest first.
 */
/**
 * A Captain's threads, the ones its project's card in the sidebar holds: every session of yours filed under that repo (its copies
 * and other clones too), not settled or snoozed away unless it waits on you, with what the Captain knows of each (its question, its
 * tool) and the state Attention sees now. One the Captain keeps that the sidebar doesn't list stays when it waits on you.
 */
function withThreads(list: Cap[], recents: readonly RecentSession[], working: ReadonlySet<string>, needs: ReadonlySet<string>): Cap[] {
  const t0 = Date.now();
  const norm = (x: string) => x.replace(/[\\/]+$/, "").toLowerCase();
  const shown = (r: RecentSession) => !isTeamSid(r.sid) && ((!r.settledAt && !(r.snoozedUntil && r.snoozedUntil > t0)) || needs.has(r.sid));
  const bySid = new Map(recents.map((r) => [r.sid, r]));
  return list.map((m) => {
    const name = m.project.name.toLowerCase();
    const folder = norm(m.project.folder);
    // Its project's threads: the project you made it from, by its id; else its folder's; by its repo's name only for Friday's copies
    // and threads with no folder, and only when no other Captain has that name (Arun, 2026-12-05: "Build it": two "web"s, two
    // Captains).
    const pid = m.project.projectId;
    const byName = list.filter((x) => x.project.name.toLowerCase() === name).length === 1;
    const mine = recents.filter((r) => {
      const u = r.repos?.[0];
      if (!shown(r)) return false;
      if (pid && r.projectId === pid) return true;
      if (!u) return false;
      if (u.path && norm(u.path) === folder) return true;
      return byName && !pid && u.name.toLowerCase() === name && (!u.path || isCopyFolder(u.path));
    });
    const kept = new Map((m.threads ?? []).map((t) => [t.sid, t]));
    const stateOf = (sid: string, had?: ManagerThread["state"]): ManagerThread["state"] => (needs.has(sid) || had === "needs" ? "needs" : working.has(sid) || had === "working" ? "working" : (had ?? "idle"));
    const threads: ManagerThread[] = mine.map((r) => {
      const k = kept.get(r.sid);
      return { ...(k ?? {}), sid: r.sid, title: r.alias || r.title || k?.title || "A thread", state: stateOf(r.sid, k?.state), since: k?.since || r.openedAt };
    });
    for (const k of kept.values()) {
      if (threads.some((t) => t.sid === k.sid)) continue;
      const r = bySid.get(k.sid);
      if ((r && !shown(r)) || (!r && k.state !== "needs" && k.state !== "working")) continue;
      threads.push({ ...k, state: stateOf(k.sid, k.state) });
    }
    const rank: Record<ManagerThread["state"], number> = { needs: 0, working: 1, idle: 2, stopped: 3 };
    threads.sort((x, y) => rank[x.state] - rank[y.state] || y.since - x.since);
    return { ...m, threads };
  });
}

/** A project a Captain can be added to: a repo or a folder Friday made, by its folder, or a project you made (`projectId`). */
type CapPick = { name: string; folder: string; projectId?: string };
type Free = CapPick & { running: number; last: number; count: number; /** Its parent folder's name, when another project shown has its name. */ word: string };

/**
 * The projects without a Captain, as the coding sidebar has them (Arun, 2026-12-05: "Build it", projects + Captains mock): each
 * repo by its folder (two "web"s are two), a folder Friday made too, then the projects you made (one with no folder yet has
 * folder ""). Never a crew room or a crew mate's home, never Friday's own copies. Busiest first.
 */
function projectsOf(recents: RecentSession[], caps: readonly Cap[], working?: ReadonlySet<string>, projects: readonly Project[] = []): Free[] {
  const live = new Set(projects.map((x) => x.id));
  const mine = recents.filter((r) => !isTeamSid(r.sid));
  // Threads filed in a project you made are that project's, as in the sidebar.
  const loose = mine.filter((r) => !(r.projectId && live.has(r.projectId)) && !!r.repos?.[0]?.path);
  const minded = (folder: string) => caps.some((m) => normFolder(m.project.folder) === normFolder(folder));
  const repos = repoGroupsOf(loose, repoKeyer(mine))
    .filter((g) => !!g.folder && !minded(g.folder))
    .map((g) => ({ name: g.name, folder: g.folder!, running: g.chats.filter((c) => working?.has(c.sid)).length, last: Math.max(0, ...g.chats.map((c) => c.openedAt)), count: g.chats.length }))
    .sort((x, y) => y.running - x.running || y.last - x.last);
  const made = projects
    .map((x) => ({ x, chats: mine.filter((r) => r.projectId === x.id) }))
    .map(({ x, chats }) => ({ name: x.name, folder: x.folder ?? capFolder(chats) ?? "", projectId: x.id, running: chats.filter((c) => working?.has(c.sid)).length, last: Math.max(x.createdAt, ...chats.map((c) => c.openedAt)), count: chats.length }))
    .filter((x) => !managerFor(caps, { projectId: x.projectId, folder: x.folder }, live) && !(x.folder && minded(x.folder)));
  const all = [...repos, ...made];
  const word = sameNameWord([...caps.map((m) => ({ name: m.project.name, folder: m.project.folder })), ...all]);
  return all.map((x) => ({ ...x, word: word(x) }));
}

function SideToggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <>
      <IconButton icon={<Icon name="rewind" size={16} />} label={on ? "Hide history" : "Show history"} pressed={on} onClick={() => set(!on)} />
    </>
  );
}

/* ── Simpler parts (Arun, 2026-12-04: "too much info and not easy to follow", then "easy to setup and run", mock v6) ──────── */

/** The way back up: a goal to its Captain, a Captain or the sessions board to All. ⌘[ does the same. */
function Back({ onClick }: { onClick: () => void }) {
  return (
    <Tooltip content="Back" shortcut="⌘[">
      <IconButton className="cps-back" icon={<Icon name="arrowLeft" size={14} />} label="Back" size="sm" onClick={onClick} />
    </Tooltip>
  );
}

/**
 * Each ask in full, as the thread's permission card shows it (Arun, 2026-12-04: "fully functional and shows everything"): a command
 * whole in its block with what it does chipped beside the question and Always allow, a plan's every step with its tool.
 */
const decisionsOf = (asks: readonly Ask[]): Decision[] =>
  asks.map((x) => {
    const risk = x.command?.length ? commandRisk(x.command) : null;
    const detail = x.command?.length ? (
      <pre className="cps-cmd">{x.command.map((c) => `$ ${c}`).join("\n")}</pre>
    ) : x.steps?.length ? (
      // Each step's tool beside its number, not at the card's far edge (Arun, 2026-12-10: "go").
      <ol className="cps-steps" data-tools={x.steps.some((t) => t.tool) || undefined}>
        {x.steps.map((t, i) => (
          <li key={i}>
            <span className="n">{i + 1}</span>
            {x.steps!.some((y) => y.tool) && <span className="i">{t.tool && <EngineMark tool={t.tool as EngineTool} size={13} />}</span>}
            <span className="t">{t.title}</span>
          </li>
        ))}
      </ol>
    ) : null;
    return {
      id: x.id,
      question: x.question,
      task: x.line,
      taskHint: x.meta,
      ...(risk?.label ? { tag: { label: risk.label, ...(risk.tone ? { tone: risk.tone } : {}) } } : {}),
      ...(detail ? { detail } : {}),
      ...(x.kind === "question" ? { kind: "decision" as const, options: (x.options ?? []).map((o) => ({ id: o.id, title: o.title, ...(o.summary ? { summary: o.summary } : {}), ...(o.recommended ? { recommended: true } : {}) })) } : { kind: "approval" as const, facts: [...(x.facts ?? []), ...(x.effect ? [{ label: "Meanwhile", value: x.effect }] : [])], ...askLabels(x), ...(x.always?.length ? { always: `Always allow ${x.always.map((a) => (a.endsWith("*") ? `${a.slice(0, -1).trim()} …` : a)).join(", ")}` } : {}) }),
    };
  });
// Each ask's own words (a stack can hold a plan, a hold and a question), so paging never shows Start on a question.
const askLabels = (cur?: Ask) => ({ approve: cur?.kind === "plan" ? "Start" : cur?.kind === "hold" ? "Bring it together" : cur?.command?.length ? "Run it" : "Yes", decline: cur?.kind === "hold" ? "Look first" : cur?.command?.length ? "Don't" : "Not now" });
const CARD_LABELS = { needsYou: "Needs you", own: "Something else…" };

/** What waits on you, answered where you are: the first ask open with its choices, the rest behind it. */
function NeedsYou({ sh, asks }: { sh: Shared; asks: Ask[] }) {
  if (!asks.length) return null;
  return (
    <section className="cps-needs" data-testid="needs-you" aria-label="Needs you">
      <DecisionCard
        decisions={decisionsOf(asks)}
        onDecide={(id, ans, extra) => {
          const x = asks.find((y) => y.id === id);
          if (x) void sh.answer(x, ans, !!extra?.always);
        }}
        labels={CARD_LABELS}
      />
    </section>
  );
}

/** A button's call to the server: true when it went, else what went wrong is said at the foot of the page. */
/**
 * A goal deleted, from its row or its page, after one question (Arun, 2026-12-04: "be able to delete and edit goals too more
 * easily"): a running one is stopped first, then the goal and its plans leave the list. Sessions its agents worked in stay.
 */
function deleteGoal(sh: Shared, m: Cap, g: GoalRef) {
  const running = g.plan?.status === "running" || g.plan?.status === "draft";
  sh.confirm({
    title: `Delete “${clipText(g.title, 60)}”?`,
    body: g.plan?.status === "running" ? "Its agents stop first. What they made stays in their sessions." : "It leaves the list. Its sessions stay.",
    action: "Delete",
    danger: true,
    onConfirm: () =>
      void (async () => {
        if (running && !(await act(sh, `/api/managers/${m.id}/plans/${g.plan!.id}/cancel`))) return;
        if (!(await act(sh, `/api/managers/${m.id}/forget`, { ...(g.goal ? { goal: g.goal.id } : {}), ...(g.plan ? { plan: g.plan.id } : {}) }))) return;
        if (sh.p.at.goal === g.key) sh.p.go({ captain: m.id });
      })(),
  });
}

async function act(sh: Shared, path: string, body?: unknown): Promise<boolean> {
  const ok = await api(sh.p.identity, path, { method: "POST", ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }).then(
    () => true,
    (e: Error) => (sh.fail(e?.message ? `That didn't go through: ${clipText(e.message, 120)}` : "That didn't go through. Try again."), false),
  );
  sh.refresh();
  return ok;
}

/** A plan's pause, stop or edit sent; what went wrong, or "". */
async function planCall(sh: Shared, m: Cap, pid: string, what: "pause" | "cancel" | "edit", body?: unknown): Promise<string> {
  const r = await api<{ error?: string; unapplied?: { title: string }[] }>(sh.p.identity, `/api/managers/${m.id}/plans/${pid}/${what}`, { method: "POST", body: JSON.stringify(body ?? {}) }).catch((e: Error) => ({ error: e.message, unapplied: undefined }));
  sh.refresh();
  // Finished steps not yet in the folder stay in their copies: said, so nobody thinks the work is lost.
  const left = r?.unapplied?.length ?? 0;
  if (what === "cancel" && left) dispatchEvent(new CustomEvent("friday:notice", { detail: left === 1 ? `Stopped. "${clipText(r!.unapplied![0]!.title, 50)}" finished; its work stays in its copy.` : `Stopped. ${left} finished steps' work stays in their copies.` }));
  return r?.error ?? "";
}

/**
 * Edit, Pause or Resume, and Stop for a running goal, one click each (Arun, 2026-12-04: "easy stopping and editing the goals ...
 * so responsive and easy"). Paused, its agents finish the step they're on and nothing new starts. Stop asks once more, in place.
 * Icons on a row; words in a goal's header.
 */
function GoalControls({ sh, m, g, labels, slim }: { sh: Shared; m: Cap; g: GoalRef; labels?: boolean; /** Pause and Stop only: Edit task and Delete in the page's ⋯ (the task page, 2026-12-10). */ slim?: boolean }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState<"" | "pause" | "cancel">("");
  const plan = g.plan;
  const running = plan?.status === "running";
  const editable = plan?.status === "running" || plan?.status === "draft";
  const paused = !!plan?.paused;
  const run = async (what: "pause" | "cancel", body?: unknown) => {
    if (!plan) return;
    setBusy(what);
    const err = await planCall(sh, m, plan.id, what, body);
    if (err) sh.fail(`Couldn't ${what === "cancel" ? "stop" : paused ? "resume" : "pause"} it: ${clipText(err, 100)}`);
    setBusy("");
    setSure(false);
  };
  const stopEv = (e: { stopPropagation: () => void }) => e.stopPropagation();
  // A running goal opens in its editor; a plan waiting for Start is edited where it shows.
  const edit = () => (running && sh.setEdit(g.key), sh.p.go({ captain: m.id, goal: g.key }));
  const del = () => deleteGoal(sh, m, g);
  const pause = () => void run("pause", { pause: !paused });
  if (sure)
    return (
      <span className={`cps-ctl sure${labels ? " big" : ""}`} onClick={stopEv} data-testid="stop-confirm">
        {labels && <span className="q">Stop every agent? What they made stays.</span>}
        <Button size="sm" variant="destructive" loading={busy === "cancel"} onClick={() => void run("cancel")}>
          Stop
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
          {labels ? "Cancel" : "Keep"}
        </Button>
      </span>
    );
  return labels ? (
    <span className="cps-ctl big" data-testid="goal-controls">
      {running && !slim && (
        <Button size="sm" variant="ghost" icon={<Icon name="pencil" size={13} />} onClick={edit}>
          Edit task
        </Button>
      )}
      {running && (
        <Tooltip content={paused ? "Start the next steps again" : "Agents finish the step they're on; nothing new starts"}>
          <Button size="sm" variant="ghost" icon={<Icon name={paused ? "play" : "pause"} size={13} />} loading={busy === "pause"} onClick={pause}>
            {paused ? "Resume" : "Pause"}
          </Button>
        </Tooltip>
      )}
      {running && (
        <Button size="sm" variant="ghost" icon={<Icon name="stop" size={13} />} onClick={() => setSure(true)}>
          Stop
        </Button>
      )}
      {!slim && (
        <Button size="sm" variant="ghost" icon={<Icon name="trash" size={13} />} onClick={del} data-testid="goal-delete">
          Delete
        </Button>
      )}
    </span>
  ) : (
    <span className="cps-ctl" onClick={stopEv} onKeyDown={stopEv} data-testid="row-controls">
      {editable ? <IconButton size="sm" icon={<Icon name="pencil" size={13} />} label="Edit task" onClick={edit} /> : <span className="slot" />}
      {running ? <IconButton size="sm" icon={<Icon name={paused ? "play" : "pause"} size={13} />} label={paused ? "Resume" : "Pause"} onClick={pause} disabled={!!busy} /> : <span className="slot" />}
      {running ? <IconButton size="sm" icon={<Icon name="stop" size={13} />} label="Stop" onClick={() => setSure(true)} /> : <span className="slot" />}
      <IconButton size="sm" icon={<Icon name="trash" size={13} />} label="Delete task" onClick={del} data-testid="row-delete" />
    </span>
  );
}

/**
 * A running goal changed in place: its name, and its steps that haven't started (reworded, given another tool, dropped, added).
 * Started steps show as they are. Saved, the Captain carries on with the new list; agents on the other steps never stop.
 */
function EditGoal({ sh, m, g, onDone }: { sh: Shared; m: Cap; g: GoalRef; onDone: () => void }) {
  const plan = g.plan!;
  const tasks = realTasks(plan);
  const open = (t: PlanTask) => t.status === "queued" || t.status === "blocked";
  const [title, setTitle] = useState(g.title);
  const [rows, setRows] = useState(() => tasks.filter(open).map((t) => ({ key: t.id, id: t.id as string | undefined, text: t.text, tool: t.tool as EngineTool | undefined })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (i: number, v: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...v } : r)));
  // Dragged by its handle, or moved with ⌥↑ ⌥↓ in its box: the order the steps that haven't started go in.
  const [drag, setDrag] = useState<number | null>(null);
  const move = (from: number, to: number) => setRows((rs) => (to < 0 || to >= rs.length ? rs : ((c) => (c.splice(to, 0, c.splice(from, 1)[0]!), c))([...rs])));
  const save = async () => {
    setBusy(true);
    setErr("");
    const e = await planCall(sh, m, plan.id, "edit", { title, tasks: rows.filter((r) => r.text.trim()).map((r) => ({ ...(r.id ? { id: r.id } : {}), text: r.text, ...(r.tool ? { tool: r.tool } : {}) })) });
    setBusy(false);
    if (e && !/Nothing changed/.test(e)) setErr(e);
    else onDone();
  };
  // A step whose agent waits on you is amber, as in the step list and everywhere else (2026-12-07 audit: it was the working blue).
  const dot = (t: PlanTask): DotKind => {
    if (t.status === "done") return "done";
    if (t.status === "failed") return "bad";
    const ag = agentOf(m, t.agent);
    return ag && agentStatus(ag) === "needs" ? "need" : "live";
  };
  return (
    <div
      className="cps-edit"
      data-testid="goal-edit"
      onKeyDown={(e) => {
        // Esc leaves it as it was; ⌘↵ saves, like the plan's Start.
        if (e.key === "Escape" && !e.defaultPrevented) (e.preventDefault(), e.stopPropagation(), onDone());
        else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !busy) (e.preventDefault(), void save());
      }}
    >
      <input className="ttl" value={title} onChange={(e) => setTitle(e.currentTarget.value)} aria-label="Goal" maxLength={160} />
      <div className="steps">
        {tasks.filter((t) => !open(t)).map((t) => (
          <div className="st locked" key={t.id}>
            <Dot s={dot(t)} />
            <span className="t">{taskTitle(t)}</span>
            <span className="who">{taskTool(m, t) ? <EngineMark tool={taskTool(m, t)!} size={12} /> : null}{toolName(taskTool(m, t))}</span>
          </div>
        ))}
        {rows.map((r, i) => (
          <div
            className={`st${drag === i ? " dragging" : ""}`}
            key={r.key}
            data-testid="edit-step"
            onDragOver={(e) => {
              if (drag === null) return;
              e.preventDefault();
              if (drag !== i) (move(drag, i), setDrag(i));
            }}
            onDrop={(e) => e.preventDefault()}
          >
            <span className="grip" draggable onDragStart={(e) => (e.dataTransfer.setData("text/plain", r.key), (e.dataTransfer.effectAllowed = "move"), setDrag(i))} onDragEnd={() => setDrag(null)} title="Drag to move" aria-hidden>
              <Icon name="grip" size={14} />
            </span>
            <input
              value={r.text}
              onChange={(e) => set(i, { text: e.currentTarget.value })}
              onKeyDown={(e) => e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && (e.preventDefault(), move(i, i + (e.key === "ArrowUp" ? -1 : 1)))}
              aria-label={`Step ${i + 1}`}
              placeholder="What this step does"
              autoFocus={!r.id && i === rows.length - 1}
            />
            <DropdownMenu
              align="end"
              aria-label="Coding tool"
              items={[{ label: "Captain picks", icon: <Face seed={m.look} size={14} cap />, checked: !r.tool, onSelect: () => set(i, { tool: undefined }) }, ...ENGINE_TOOLS.map((t) => ({ label: ENGINE_NAMES[t], icon: <EngineMark tool={t} size={14} />, checked: r.tool === t, onSelect: () => set(i, { tool: t }) }))]}
              trigger={({ triggerProps }) => (
                <Button {...triggerProps} size="sm" variant="secondary" icon={r.tool ? <EngineMark tool={r.tool} size={13} /> : <Face seed={m.look} size={13} cap />} iconRight={<Icon name="chevronDown" size={11} />}>
                  {r.tool ? ENGINE_NAMES[r.tool] : "Captain picks"}
                </Button>
              )}
            />
            <IconButton size="sm" icon={<Icon name="x" size={13} />} label="Drop this step" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} />
          </div>
        ))}
        <button type="button" className="st add" onClick={() => setRows((rs) => [...rs, { key: `n${Date.now()}`, id: undefined, text: "", tool: undefined }])}>
          <Icon name="plus" size={13} />
          Add a step
        </button>
      </div>
      {err && <p className="cps-err" role="alert">{err}</p>}
      <div className="pfoot">
        <Tooltip content="Save the plan" shortcut="⌘↵">
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            Save
          </Button>
        </Tooltip>
        <Tooltip content="Leave it as it was" shortcut="Esc">
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

/* ── Making the plan (Arun, 2026-12-04: "i need some visual feedback ... for the captain plan ... as it works to make the plan") ── */

type Pending = { text: string; at: number };
const PLANNING_KEY = "fw.captains.planning";
const readPlanning = (): Record<string, Pending> => {
  try {
    return JSON.parse(sessionStorage.getItem(PLANNING_KEY) ?? "{}") as Record<string, Pending>;
  } catch {
    return {};
  }
};
const markPlanning = (id: string, v: Pending | null) => {
  try {
    const all = readPlanning();
    if (v) all[id] = v;
    else delete all[id];
    sessionStorage.setItem(PLANNING_KEY, JSON.stringify(all));
  } catch {
    /* it shows without */
  }
  dispatchEvent(new Event(PLANNING_KEY));
};
/** A goal just asked for, until its plan is made: then the goal opens (its plan to approve, or it running on Run to ready). */
function usePlanning(sh: Shared, m: Cap, follow = true): Pending | null {
  const [all, setAll] = useState(readPlanning);
  useEffect(() => {
    const on = () => setAll(readPlanning());
    addEventListener(PLANNING_KEY, on);
    return () => removeEventListener(PLANNING_KEY, on);
  }, []);
  const pl = all[m.id];
  const made = pl ? (m.plans ?? []).filter((x) => x.at >= pl.at - 2000).sort((a, b) => b.at - a.at)[0] : undefined;
  const stale = !!pl && sh.now - pl.at > 15 * 60_000;
  useEffect(() => {
    if (!pl) return;
    if (stale) return markPlanning(m.id, null);
    if (!made) return;
    markPlanning(m.id, null);
    const g = follow ? goalsOf(m).find((x) => x.plans.some((y) => y.id === made.id)) : undefined;
    if (g) sh.p.go({ captain: m.id, goal: g.key });
  }, [pl, made?.id, stale]);
  return pl && !made && !stale ? pl : null;
}

const STEP_MARK: Record<string, string> = { read: "file", search: "search", run: "terminal", edit: "pencil", web: "globe" };

/** The Captain at work on the plan: what you asked, its steps as they happen, the plan's place drawn in until it lands. */
function Planning({ sh, m, pl }: { sh: Shared; m: Cap; pl: Pending }) {
  const c = m.captain;
  const working = c?.state === "running";
  const turn = c?.since && c.since >= pl.at - 5000 ? c : undefined;
  const steps = turn?.steps ?? [];
  const reply = [...(m.chat ?? [])].reverse().find((x) => x.who === "captain" && x.at >= pl.at);
  // Its own second hand (the page's clock moves slower than a timer should), stopped once it has stopped.
  const [now, setNow] = useState(Date.now);
  const quiet = !working && now - pl.at > 20_000;
  const over = quiet || c?.state === "errored";
  useEffect(() => {
    if (over) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [over]);
  const stoppedAt = Math.max(pl.at, ...(turn?.steps ?? []).map((x) => x.at), reply?.at ?? 0);
  const took = Math.max(0, Math.round(((over ? stoppedAt : now) - pl.at) / 1000));
  const last = steps.at(-1);
  const thinking = working && !!turn?.activity && (!last || last.done);
  return (
    <div className="cps-planning" data-testid="captain-planning">
      <div className="phd">
        <span className={`face${!over ? " on" : ""}`} aria-hidden><Face seed={m.look} size={32} cap /></span>
        <div>
          <h2 role="status">{c?.state === "errored" ? "It couldn't start on the plan" : quiet ? (reply ? "The Captain answered" : "It stopped before a plan") : "Making the plan"}</h2>
          <div className="s">
            <span className="q">“{clipText(pl.text, 140)}”</span>
            <span className="t" aria-hidden>{Math.floor(took / 60)}:{String(took % 60).padStart(2, "0")}</span>
          </div>
        </div>
      </div>
      {c?.state === "errored" && c.reason && <p className="cps-err" role="alert">{c.reason}</p>}
      <div className="trail">
        {steps.map((x, i) => (
          <div className={`st${x.done ? " ok" : " go"}`} key={`${x.at}:${i}`}>
            <StatusMark state={x.done ? "done" : "working"} quiet className="k" label="" />
            {STEP_MARK[x.kind] ? <Icon name={STEP_MARK[x.kind] as never} size={13} className="ic" /> : <span className="ic" />}
            <span className="tx">{x.text}</span>
          </div>
        ))}
        {(thinking || (!steps.length && !quiet)) && (
          <div className="st go">
            <StatusMark state="working" className="k" label="" />
            <span className="tx">{turn?.activity ?? "Reading what you asked"}</span>
          </div>
        )}
      </div>
      {reply && quiet && <p className="reply">{clipText(reply.text, 600)}</p>}
      {!quiet && (
        <div className="ghost" aria-hidden>
          <div className="gh-t">The plan</div>
          {[0.9, 0.7, 0.8].map((w, i) => (
            <div className="gh-r" key={i}><span className="n">{i + 1}</span><span className="bar" style={{ width: `${w * 60}%` }} /></div>
          ))}
        </div>
      )}
      <div className="foot">
        {quiet || c?.state === "errored" ? (
          <>
            <Button size="sm" variant="primary" onClick={() => void sh.a.say(m.id, pl.text, { wait: true }).then(() => (markPlanning(m.id, { text: pl.text, at: Date.now() }), sh.refresh()))}>Ask again</Button>
            <Button size="sm" variant="ghost" onClick={() => markPlanning(m.id, null)}>Back</Button>
          </>
        ) : (
          <span className="mu">Waits for your Start</span>
        )}
      </div>
    </div>
  );
}


const SIDE_W_KEY = "fw.captains.sideW";
/** The Captain open last: Captains opens on it. */
const LAST_KEY = "fw.captains.last";
/** A Captain made a moment ago and still on its steps (the Sidebar's rocket writes it too). */
const FRESH_KEY = "fw.captains.fresh";
const SIDE_MIN = 260;

const FACES = ["cap:ada", "cap:bo", "cap:cy", "cap:dee", "cap:eli", "cap:fay", "cap:gus", "cap:hal", "cap:ivy", "cap:jo"];
const sameFolder = (x: string, y: string) => x.replace(/[\\/]+$/, "").toLowerCase() === y.replace(/[\\/]+$/, "").toLowerCase();

/**
 * A project's Captain added on one page (Arun, 2026-12-04: "so easy to add a captain ... to a project where there is alot of
 * threads"): the sessions it takes over, how far it goes on its own, one button. Its tool, model and limits start as the New
 * Captain sheet's do and are in its settings.
 */
/** A folder that isn't a project yet, from the computer's own picker. */
const otherFolder = (sh: Shared) => {
  const pick = window.fridayDesktop?.pickFolder;
  if (pick) void pick().then((f) => f && sh.addTo({ name: f.split(/[\\/]/).filter(Boolean).pop() ?? f, folder: f }), () => sh.fail("The folder picker didn't open. Try again."));
};

/** A project you made with no folder yet: a folder of yours, or a new one in ~/Friday/Projects, then its Captain there. */
const whereFor = (sh: Shared, x: Free): DropdownMenuItem[] => {
  const pick = window.fridayDesktop?.pickFolder;
  return [
    ...(pick ? [{ label: "Choose a folder…", icon: <Icon name="folder" size={14} />, onSelect: () => void pick().then((f) => f && sh.addTo({ ...x, folder: f }), () => sh.fail("The folder picker didn't open. Try again.")) }] : []),
    {
      label: "Make a new one",
      icon: <Icon name="folderPlus" size={14} />,
      shortcut: "~/Friday/Projects",
      onSelect: () =>
        void hostApi<{ folder: string }>(sh.p.identity, "/api/runner/folder.new", { method: "POST", body: JSON.stringify({ name: x.name }) }).then(
          (r) => sh.addTo({ ...x, folder: r.folder }),
          (e: Error) => sh.fail(`Couldn't make a folder for ${x.name}: ${e.message}`),
        ),
    },
  ];
};

/** New Captain: its steps open, the project first. The list's own row, as the Sessions and Security lists' New (2026-12-09). */
function LinkProject({ sh, wide }: { sh: Shared; wide?: boolean }) {
  return wide ? (
    <button type="button" data-testid="link-project" className="sb-new group flex h-8 w-full min-w-0 items-center gap-2 rounded-[var(--r-sm)] border border-sidebar-border bg-[var(--card)] pl-2 pr-1.5 text-[13px] font-medium text-sidebar-accent-foreground shadow-xs outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring" onClick={sh.newCaptain}>
      <Icon name="plus" size={16} />
      New Captain
    </button>
  ) : (
    <IconButton icon={<Icon name="plus" size={15} />} label="New Captain" onClick={sh.newCaptain} data-testid="link-project" />
  );
}

/** The projects without a Captain as cards (affectUI Card): its tile, name, what's going on in it, Add Captain. */
function ProjectCards({ sh, list }: { sh: Shared; list: Free[] }) {
  const pick = window.fridayDesktop?.pickFolder;
  if (!list.length && !pick) return <p className="cps-none">Every project has a Captain.</p>;
  return (
    <ul className="cps-pcards" aria-label="Projects">
      {list.map((x) => (
        <Card as="li" key={x.folder || x.projectId || x.name} className="pj">
          {x.projectId ? <span className="pj-ic" aria-hidden><Icon name="folder" size={15} /></span> : <RepoTile name={x.name} />}
          <span className="pj-t">
            <b>
              {x.name}
              {x.word && <span className="w">{x.word}</span>}
            </b>
            <span className="m">
              {x.running ? (
                <>
                  <i className="live" aria-hidden />
                  {x.running} running
                </>
              ) : x.last ? (
                `Last used ${new Date(x.last).toLocaleDateString([], { month: "short", day: "numeric" })}`
              ) : (
                "No sessions yet"
              )}
            </span>
          </span>
          {x.folder ? (
            <Button size="sm" variant="secondary" loading={sh.adding === x.folder} disabled={!!sh.adding} onClick={() => sh.addTo(x)}>
              Add Captain
            </Button>
          ) : (
            <DropdownMenu align="end" title="Where it lives" items={whereFor(sh, x)} trigger={({ triggerProps }) => <Button {...triggerProps} size="sm" variant="secondary">Add Captain</Button>} />
          )}
        </Card>
      ))}
      {pick && (
        <li className="pj-more-li">
          <button type="button" className="pj more" onClick={() => otherFolder(sh)} disabled={!!sh.adding}>
            <span className="pj-ic" aria-hidden><Icon name="plus" size={15} /></span>
            Another folder…
          </button>
        </li>
      )}
    </ul>
  );
}

/* ── The Captains list ──────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * The Captains list as the coding sidebar's projects (Arun, 2026-12-10: "And like coding session side bar", mock B picked): a quiet
 * New Captain row with Show beside it, then each Captain a card of its own, its tasks inside it, what needs you first with the word it
 * waits on. A card's chevron folds it; its + (on hover, in its count's place) starts a task.
 */
type ListShow = "all" | "needs" | "working" | "ready";
const FOLD_KEY = "friday.captains.folded";
const readFolded = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};
const STATE_ORDER: Record<TaskState, number> = { needs: 0, working: 1, ready: 2, failed: 3, done: 4 };
/** Not now (Next up's): the task goes after the others on this computer until it changes, so the next one comes up. */
const LATER_KEY = "friday.captains.later";
const readLater = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(LATER_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
};
function putLater(key: string) {
  const had = readLater();
  had.add(key);
  localStorage.setItem(LATER_KEY, JSON.stringify([...had].slice(-50)));
  dispatchEvent(new CustomEvent("friday:captain-later"));
}
/** Order on a Captain: needs, working, ready; one put off with Not now after them. */
const rankOf = (r: TaskRow, later: Set<string>) => STATE_ORDER[r.s] + (later.has(`${r.g.key}:${r.s}`) ? 10 : 0);
function useLater(): Set<string> {
  const [later, setLater] = useState(readLater);
  useEffect(() => {
    const on = () => setLater(readLater());
    addEventListener("friday:captain-later", on);
    return () => removeEventListener("friday:captain-later", on);
  }, []);
  return later;
}
/** The word a task waits on you with: what pressing Yes would do, asked. */
const askWord = (r: TaskRow): string => {
  const x = r.asks[0];
  if (!x) return r.g.plan?.status === "draft" ? "Start?" : "Needs you";
  if (x.kind === "plan") return "Start?";
  if (x.kind === "hold") return "Bring in?";
  if (x.command?.length) return "Run it?";
  if (x.kind === "question") return "Answer?";
  return "Allow?";
};
/** A task's state as a shape (a ring that needs you, a spinner at work, a tick ready), read without its colour. */
function StateMark({ s }: { s: TaskState }) {
  // The set's marks (status-mark.tsx): ready is a fresh done, done a quiet one.
  return <StatusMark state={s === "ready" || s === "done" ? "done" : s} quiet={s === "done"} label={TASK_WORD[s]} className="cps-sm" />;
}

/** A step's state as the set's mark (status-mark.tsx), for the step lists' own "k" words. */
const K_MARK = { ok: "done", bad: "failed", wait: "needs", go: "working", q: "queued", skip: "skipped" } as const;

function CapList({ sh, sel, goal }: { sh: Shared; sel: string; goal?: string | undefined }) {
  const { caps, p } = sh;
  const [show, setShow] = useState<ListShow>("all");
  const [folded, setFolded] = useState<string[]>(readFolded);
  const fold = (id: string) =>
    setFolded((f) => {
      const next = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
      keep(FOLD_KEY, JSON.stringify(next));
      return next;
    });
  // Two projects shown with one name: each Captain's says its parent folder after it, faint (the mock's "web  acme"), only then.
  const word = sameNameWord([...caps.map((m) => ({ name: m.project.name, folder: m.project.folder })), ...projectsOf(p.recents, caps, p.working, p.projects)]);
  const showItems: DropdownMenuItem[] = (
    [
      ["all", "All tasks"],
      ["needs", "Needs you"],
      ["working", "Working"],
      ["ready", "Ready"],
    ] as const
  ).map(([v, label]) => ({ label, checked: show === v, onSelect: () => setShow(v) }));
  return (
    <aside className="cps-list" aria-label="Captains list">
      <div className="cl-h">
        <button type="button" className="cl-new" onClick={sh.newCaptain} data-testid="link-project">
          <Icon name="plus" size={15} />
          New Captain
        </button>
        <DropdownMenu
          align="end"
          title="Show"
          items={showItems}
          trigger={({ triggerProps }) => <IconButton {...triggerProps} size="sm" icon={<Icon name="sliders" size={14} />} label="Show" pressed={show !== "all"} data-testid="list-show" />}
        />
      </div>
      <div className="cl-b">
        {caps.map((m) => (
          <CapCard key={m.id} sh={sh} m={m} here={sel === m.id} goal={goal} show={show} folded={folded.includes(m.id)} onFold={() => fold(m.id)} word={word({ name: m.project.name, folder: m.project.folder })} />
        ))}
        {/* No Sessions board row: the board is the Sessions place's own page since 2026-12-09 (the audit's fix 5). */}
      </div>
      {/* Tickets, at the list's foot: All held them till it went (2026-12-09). */}
      <div className="cl-f">
        <button type="button" className={`li${sel === "tickets" ? " on" : ""}`} onClick={() => p.go({ tickets: true })}>
          <span className="gi"><Icon name="clipboard" size={14} /></span>
          <span className="t">Tickets</span>
        </button>
      </div>
    </aside>
  );
}

/** One Captain's card: its head (face, name, the fold's chevron, what needs you, + on hover), then its tasks. */
function CapCard({ sh, m, here, goal, show, folded, onFold, word }: { sh: Shared; m: Cap; here: boolean; goal?: string | undefined; show: ListShow; folded: boolean; onFold: () => void; word?: string | undefined }) {
  const { p, now } = sh;
  const later = useLater();
  const rows = tasksOf(m, sh.asks).sort((x, y) => rankOf(x, later) - rankOf(y, later) || y.g.at - x.g.at);
  const [more, setMore] = useState(false);
  // The sidebar's row says the same number (needsYouOf, the bug sweep, 2026-12-10).
  const n = needsYouOf(m.id, sh.asks);
  const bad = !!m.stall || m.captain?.state === "errored" || (m.plans ?? []).some((x) => x.status === "running" && x.tasks.some((t) => t.status === "failed"));
  const open = rows.filter((r) => openState(r.s));
  const earlier = rows.filter((r) => !openState(r.s));
  // Its page open: what's open, and the rest behind Earlier; any other: only what's open.
  const listed = (show === "all" ? (here && more ? rows : open) : rows.filter((r) => r.s === show)).filter((r) => r.g.key !== undefined);
  if (show !== "all" && !listed.length) return null;
  // Its page already open: its New task page by event (the page keeps its state); else there, the box focused.
  const newTask = () => (here && !goal ? dispatchEvent(new CustomEvent("friday:captain-new-task", { detail: m.id })) : ((focusNext = true), p.go({ captain: m.id })));
  const hasEarlier = here && show === "all" && !more && earlier.length > 0;
  const earlierShown = !folded && hasEarlier;
  // Nothing to list in it, folded or not: a one-line row, not an empty card, and no chevron with nothing to fold (Arun, 2026-12-10:
  // "go"). A folded one with tasks keeps its chevron, or it couldn't be opened again.
  const bare = !listed.length && !hasEarlier;
  return (
    <section className={`cl-card${here ? " here" : ""}`} data-folded={folded || undefined} data-bare={bare || undefined} data-testid={`cap-card-${m.id}`}>
      <div className="cl-ch">
        <button type="button" className="cl-name" aria-current={here && !goal ? "page" : undefined} onClick={() => p.go({ captain: m.id })}>
          <Face seed={m.look} cap off={!m.on} />
          <span className="t">
            {m.project.name}
            {word && <span className="w">{word}</span>}
          </span>
        </button>
        {!bare && <button type="button" className="cl-fold" aria-expanded={!folded} aria-label={folded ? `Show ${m.project.name}'s tasks` : `Fold ${m.project.name}'s tasks`} onClick={onFold}>
          <Icon name="chevronRight" size={11} />
        </button>}
        <span className="cps-sp" />
        <span className="cl-end">
          {bad && <span className="pd bad" role="img" aria-label="something failed" />}
          {n ? <span className="n need">{n}</span> : null}
        </span>
        <IconButton className="cl-add" size="sm" icon={<Icon name="plus" size={13} />} label={`New task for ${m.project.name}`} onClick={newTask} />
      </div>
      {!folded && listed.length > 0 && (
        <div className="cl-tasks" role="group" aria-label={`${m.project.name}'s tasks`}>
          {listed.map((r) => (
            <button key={r.g.key} type="button" className={`cp-task${goal === r.g.key && here ? " on" : ""}`} aria-current={goal === r.g.key && here ? "page" : undefined} title={`${r.g.title} · ${TASK_WORD[r.s]}`} onClick={() => p.go({ captain: m.id, goal: r.g.key })}>
              <StateMark s={r.s} />
              <span className="t">{r.g.title}</span>
              <span className={`a ${r.s}`}>{r.s === "needs" ? askWord(r) : r.s === "working" ? (r.g.total > 1 ? `${r.g.done}/${r.g.total}` : "") : r.s === "ready" ? "Review" : r.s === "failed" ? "Failed" : ago(r.g.at, now)}</span>
            </button>
          ))}
        </div>
      )}
      {earlierShown && (
        <button type="button" className="cp-more" aria-expanded={false} onClick={() => setMore(true)}>
          Earlier<span className="cps-sp" /><span>{earlier.length}</span>
        </button>
      )}
    </section>
  );
}

/** Table, the sessions board, and which rows to show. */
function ViewMenu({ sh }: { sh: Shared }) {
  const sessions = !!sh.p.at.sessions;
  const items: DropdownMenuItem[] = [
    { label: "Tasks", icon: <Icon name="list" size={14} />, checked: !sessions, onSelect: () => sh.p.go({}) },
    { label: "Sessions board", description: "Every session as cards, its Timeline", icon: <Icon name="board" size={14} />, checked: sessions, onSelect: () => sh.p.go({ sessions: true }) },
  ];
  return (
    <DropdownMenu
      align="end"
      items={items}
      aria-label="View"
      trigger={({ triggerProps }) => (
        <Button {...triggerProps} variant="ghost" size="sm" iconRight={<Icon name="chevronDown" size={12} />}>
          {sessions ? "Sessions board" : "Tasks"}
        </Button>
      )}
    />
  );
}

/* ── All ────────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** The narrow header: the switcher (where you are, as a menu), then Captains · Activity. */
function NarrowHead({ sh, m, goal, tab, setTab }: { sh: Shared; m: Cap | undefined; goal: GoalRef | undefined; tab: "caps" | "act"; setTab: (t: "caps" | "act") => void }) {
  const items: DropdownMenuItem[] = [...sh.caps.map((c) => ({ label: c.project.name, checked: m?.id === c.id, onSelect: () => sh.p.go({ captain: c.id }) })), { label: "Sessions board", divider: true, onSelect: () => sh.p.go({ sessions: true }) }];
  const evN = (m ? eventsOf(m, sh.now) : allEvents(sh.caps, sh.now)).filter((e) => sh.now - e.at < 864e5).length;
  return (
    <>
      <header className="cps-hd">
        <DropdownMenu
          items={items}
          aria-label="Where"
          trigger={({ triggerProps }) => (
            <Button {...triggerProps} variant="ghost" size="sm" className="cps-switch" iconRight={<Icon name="chevronDown" size={12} />}>
              {m ? `${m.project.name}${goal ? ` / ${goal.title}` : ""}` : "Captains"}
            </Button>
          )}
        />
        <span className="cps-sp" />
        <LinkProject sh={sh} />
      </header>
      <div className="cps-tabs">
        <SegmentedControl
          kind="tabs"
          variant="underline"
          size="sm"
          value={tab}
          onChange={setTab}
          aria-label="Captains or Activity"
          options={[
            { value: "caps", label: m ? (goal ? "Task" : m.project.name) : "Captains", ...(m ? {} : { count: sh.caps.length }) },
            { value: "act", label: goal ? "Timeline" : "Activity", count: evN },
          ]}
        />
      </div>
    </>
  );
}

/* ── A Captain ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

/* ── The simpler Captain: hand it a task, get back a change or a question (Arun, 2026-12-07, phase 1) ───────────────────── */

/** Every task of a Captain with its state, for the page's list and the left panel: open ones by what they ask of you, then newest. */
type TaskRow = { g: GoalRef; s: TaskState; asks: Ask[] };
function tasksOf(m: Cap, asks: readonly Ask[]): TaskRow[] {
  return goalsOf(m)
    .map((g) => {
      const mine = asks.filter((x) => x.cap === m.id && x.goal === g.key);
      return { g, s: taskStateOf(g, mine.length), asks: mine };
    })
    .sort((a, b) => TASK_RANK[a.s] - TASK_RANK[b.s] || b.g.at - a.g.at);
}
const openState = (s: TaskState) => s === "needs" || s === "ready" || s === "working";

/** A task's state in its one word: the app's Badge, with a turning ring while it works. */
function TaskChip({ s }: { s: TaskState }) {
  return (
    <Badge tone={TASK_TONE[s]} className={`cps-chip ${s}`} data-testid="state-chip" {...(s === "working" ? { icon: <StatusMark state="working" size="sm" label="" /> } : {})}>
      {TASK_WORD[s]}
    </Badge>
  );
}

/** "4m", "2h", "3d": how long ago, short. */
const ago = (at: number, now: number) => {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  return m < 60 ? `${m || 1}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

/** The ··· of a task: edit, pause or resume, stop (asked first), delete. */
function TaskMenu({ sh, m, g }: { sh: Shared; m: Cap; g: GoalRef }) {
  const plan = g.plan;
  const running = plan?.status === "running";
  const editable = running || plan?.status === "draft";
  const paused = !!plan?.paused;
  const call = async (what: "pause" | "cancel", body?: unknown) => {
    if (!plan) return;
    const err = await planCall(sh, m, plan.id, what, body);
    if (err) sh.fail(`Couldn't ${what === "cancel" ? "stop" : paused ? "resume" : "pause"} it: ${clipText(err, 100)}`);
  };
  const items: DropdownMenuItem[] = [
    ...(editable ? [{ label: "Edit task", onSelect: () => (running && sh.setEdit(g.key), sh.p.go({ captain: m.id, goal: g.key })) }] : []),
    ...(running ? [{ label: paused ? "Resume" : "Pause", onSelect: () => void call("pause", { pause: !paused }) }] : []),
    ...(running ? [{ label: "Stop", onSelect: () => sh.confirm({ title: `Stop "${clipText(g.title, 60)}"?`, body: "Every agent on it stops. What they made stays.", action: "Stop", danger: true, onConfirm: () => void call("cancel") }) }] : []),
    { label: "Delete", danger: true, divider: editable || running, onSelect: () => deleteGoal(sh, m, g) },
  ];
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu align="end" aria-label="Task" items={items} trigger={({ triggerProps }) => <IconButton {...triggerProps} size="sm" icon={<Icon name="more" size={14} />} label="Task menu" />} />
    </span>
  );
}

/**
 * The page's centre: the Captain's face, "What should shop get done?", the box, the one switch and a few starters (Arun, 2026-12-07:
 * "make the chat input box the center focus"). Off, the Captain plans and starts, and its finished work waits for "Put in my folder";
 * on, every task waits for Start. A Captain set to run to ready reads as off until the switch is touched.
 */
const STARTERS = ["Find and fix bugs", "Tighten up the tests", "What should we work on next?"];
function TaskStart({ sh, m: m0, pick, slim }: { sh: Shared; m: Cap; pick?: readonly Cap[]; /** The Line's: its box alone, over the board. */ slim?: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // On All, which Captain gets it: the one you picked, else the first.
  const [chosen, setChosen] = useState<string | null>(null);
  const m = (pick && pick.find((c) => c.id === chosen)) || m0;
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => takeFocus(box.current), [m0.id]);
  const send = async (t: string) => {
    const v = t.trim();
    if (!v || busy) return;
    setBusy(true);
    const at = Date.now();
    // Its plan shows and waits for your Start (Arun, 2026-12-09: "it isnt showing me the plan for me the confirm"), whatever the
    // Captain's Show me the plan first, which only the box no longer shows.
    if (await sh.a.say(m.id, v, { wait: true })) {
      setText("");
      markPlanning(m.id, { text: v, at });
      sh.refresh();
      // From All, its Captain's page shows it being planned.
      if (pick) sh.p.go({ captain: m.id });
    }
    setBusy(false);
  };
  const many = !!pick && pick.length > 1;
  return (
    <div className={`cps-start hero${slim ? " slim" : ""}`} data-testid="captain-start">
      {!slim && <Face seed={m.look} size={44} cap off={!m.on} />}
      {!slim && <h2>{many ? "What should get done?" : `What should ${m.project.name} get done?`}</h2>}
      <form
        className="box"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <textarea
          ref={box}
          aria-label="What should get done"
          placeholder={`Describe a change to ${m.project.name}`}
          rows={1}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(text);
            }
          }}
        />
        <div className="ft">
          {many && (
            <DropdownMenu
              align="start"
              aria-label="Which Captain"
              items={pick!.map((c) => ({ label: c.project.name, icon: <Face seed={c.look} size={14} cap />, checked: c.id === m.id, onSelect: () => setChosen(c.id) }))}
              trigger={({ triggerProps }) => (
                <button {...triggerProps} type="button" className="cps-pick" data-testid="task-for">
                  <Face seed={m.look} size={16} cap />
                  {m.project.name}
                  <Icon name="chevronDown" size={12} />
                </button>
              )}
            />
          )}
          <span className="cps-sp" />
          {/* No Show me the plan first here (Arun, 2026-12-09: "get rid of this"): the plan shows by default; Captain settings › Permissions changes it. */}
          <IconButton icon={<Icon name="arrowUp" size={15} />} label="Hand it over" variant="secondary" disabled={!text.trim() || busy} type="submit" />
        </div>
      </form>
      {!slim && <div className="starters">
        {STARTERS.map((t) => (
          <button key={t} type="button" className="starter" onClick={() => void send(t)} disabled={busy}>
            {t}
          </button>
        ))}
      </div>}
    </div>
  );
}

/** The tools a task's agents run on, as their marks: who is doing it, at a glance. */
function TaskTools({ m, g }: { m: Cap; g: GoalRef }) {
  const tools = [...new Set((g.plan ? realTasks(g.plan) : []).map((t) => taskTool(m, t)).filter(Boolean) as string[])].slice(0, 3);
  if (!tools.length) return <Face seed={m.look} size={22} cap off={!m.on} />;
  return (
    <span className="cps-tools" aria-label={tools.map(toolName).join(", ")}>
      {tools.map((t) => (
        <span key={t} className="mk"><EngineMark tool={t as EngineTool} size={14} /></span>
      ))}
    </span>
  );
}

/** What to do next on a Captain's page (mock B): what needs you, else what's working, else what's ready; wide, its question on it. */
function NextCard({ sh, m, r: row }: { sh: Shared; m: Cap; r: TaskRow }) {
  const { g, s, asks } = row;
  const { now, p } = sh;
  const open = () => p.go({ captain: m.id, goal: g.key });
  const plan = g.plan;
  const tasks = plan ? realTasks(plan) : [];
  const ask = asks[0];
  const isPlan = s === "needs" && (ask ? ask.kind === "plan" : plan?.status === "draft");
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState(false);
  const start = async () => {
    setBusy(true);
    if (ask) await sh.answer(ask, "approve");
    else if (plan) await act(sh, `/api/managers/${m.id}/plans/${plan.id}/start`);
    setBusy(false);
  };
  const busyAgents = (m.agents ?? []).filter((x) => (agentStatus(x) === "working" || agentStatus(x) === "needs") && tasks.some((t) => t.id === x.task && t.agent === x.id));
  const lead = busyAgents[0];
  const leadTask = lead ? tasks.find((t) => t.id === lead.task) : undefined;
  const failed = tasks.find((t) => t.status === "failed");
  const doing = plan?.paused ? "Paused: nothing new starts" : plan?.revising ? "Revising the plan" : plan?.waitWhy ? plan.waitWhy : failed ? `${taskTitle(failed)} failed, trying again` : lead ? clipText(lead.activity ?? (leadTask ? taskTitle(leadTask) : "Working"), 90) : "Between steps";
  const ship = plan?.shipped;
  const part = plan?.hold && plan.status === "running" ? `${plan.hold.tasks.length} of ${tasks.length} steps ready` : null;
  const facts = [part ?? plural(tasks.length, "step"), plan?.final && plan.final.status !== "none" ? `end check ${plan.final.status}` : "", ship?.branch ?? ""].filter(Boolean);
  const merge = () => plan && (setMerging(true), void act(sh, `/api/managers/${m.id}/plans/${plan.id}/merge`).finally(() => setMerging(false)));
  // A plan lists every step right under its title, so no "4 steps" line above them (the polish pass, 2026-12-10).
  const sub = isPlan ? "" : s === "working" ? doing.replace(/^./, (c) => c.toUpperCase()) : s === "ready" ? facts.join(" · ") : "";
  return (
    <Card className={`cps-next ${s}`} data-testid={`task-${g.key}`}>
      <div className="nx-h">
        <StateMark s={s} />
        <div className="nx-t">
          <button type="button" className="tc-t" onClick={open} title={g.title}>{isPlan ? `Start the ${g.title} plan?` : g.title}</button>
          {sub && <span className="nx-s">{sub}</span>}
        </div>
        <TaskTools m={m} g={g} />
        <span className="tc-n">{s === "working" && g.total > 1 ? `${g.done} of ${g.total}` : ago(g.at, now)}</span>
        <TaskMenu sh={sh} m={m} g={g} />
      </div>
      {s === "working" && g.total > 0 && <div className="nx-bar" aria-hidden><i style={{ width: `${Math.round((g.done / g.total) * 100)}%` }} /></div>}
      {isPlan && (
        <>
          <ol className="cps-steps nx-steps" data-tools={tasks.some((t) => taskTool(m, t)) || undefined}>
            {tasks.map((t, i) => (
              <li key={t.id}>
                <b>{i + 1}</b>
                {tasks.some((y) => taskTool(m, y)) && <span className="i">{taskTool(m, t) && <EngineMark tool={taskTool(m, t)!} size={13} />}</span>}
                <span className="t">{taskTitle(t)}</span>
              </li>
            ))}
          </ol>
          <div className="nx-acts">
            <Button size="sm" variant="primary" loading={busy} onClick={() => void start()} data-testid="next-start">Start</Button>
            <Button size="sm" variant="secondary" onClick={open}>Edit plan</Button>
            <Button size="sm" variant="ghost" onClick={() => (putLater(`${g.key}:${s}`), ask && void sh.answer(ask, "decline"))} data-testid="not-now">Not now</Button>
          </div>
        </>
      )}
      {s === "needs" && !isPlan && asks.length > 0 && (
        <DecisionCard
          decisions={decisionsOf(asks)}
          onDecide={(id, ans, extra) => {
            const x = asks.find((y) => y.id === id);
            if (x) void sh.answer(x, ans, !!extra?.always);
          }}
          labels={CARD_LABELS}
        />
      )}
      {s === "ready" && (
        <div className="nx-acts">
          <Button size="sm" variant="primary" icon={<Icon name="eye" size={13} />} onClick={open}>Review</Button>
          {ship?.prUrl && <Button size="sm" variant="secondary" icon={<Icon name="gitPullRequest" size={13} />} onClick={() => window.open(ship.prUrl, "_blank", "noopener")}>Open PR</Button>}
          {plan?.hold && <Button size="sm" variant="secondary" icon={<Icon name="folder" size={13} />} loading={merging} onClick={merge} data-testid="put-in-folder">Put in my folder</Button>}
        </div>
      )}
    </Card>
  );
}

/** Any other open task on a Captain's page (mock B's After that): one line, its state, its progress when at work, its tools, its menu. */
function TaskLine({ sh, m, r: row }: { sh: Shared; m: Cap; r: TaskRow }) {
  const { g, s } = row;
  const open = () => sh.p.go({ captain: m.id, goal: g.key });
  return (
    <div className={`cps-tline ${s}`} role="button" tabIndex={0} onClick={open} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.currentTarget === e.target && (e.preventDefault(), open())} data-testid={`task-${g.key}`}>
      <StateMark s={s} />
      <span className="tln-t">
        <span className="t">{g.title}</span>
        {s === "working" && g.total > 0 && <span className="nx-bar" aria-hidden><i style={{ width: `${Math.round((g.done / g.total) * 100)}%` }} /></span>}
      </span>
      {/* One cell whatever it holds, so every line's tools, time and menu stand in the same columns. */}
      <span className="tln-act">
        {s === "ready" && <Button size="sm" variant="secondary" onClick={(e) => (e.stopPropagation(), open())}>Review</Button>}
        {s === "needs" && <span className="tln-w">{askWord(row)}</span>}
      </span>
      <TaskTools m={m} g={g} />
      <span className="tc-n">{s === "working" && g.total > 1 ? `${g.done} of ${g.total}` : ago(g.at, sh.now)}</span>
      <span onClick={(e) => e.stopPropagation()}>
        <TaskMenu sh={sh} m={m} g={g} />
      </span>
    </div>
  );
}

function CaptainView({ sh, m, onSettings, onDrawer, setConfirm, sideToggle }: { sh: Shared; m: Cap; onSettings: () => void; onDrawer: (d: "recap" | "changes") => void; setConfirm: (c: Confirmation) => void; sideToggle: ReactNode }) {
  const { asks, p, a } = sh;
  const mine = asks.filter((x) => x.cap === m.id);
  // What no Captain owns (a session's go-ahead, say) lived on All; with All gone it waits on whichever Captain is open (2026-12-09).
  const orphan = asks.filter((x) => !x.cap || !sh.caps.some((c) => c.id === x.cap));
  const goals = goalsOf(m);
  const loose = [...orphan, ...mine.filter((x) => !x.goal || !goals.some((g) => g.key === x.goal))];
  // The plan, once made, opens on its own page with Start, on the Line too (Arun, 2026-12-09: "it isnt showing me the plan for me the
  // confirm"): it used to land quietly on the board.
  const planning = usePlanning(sh, m);
  const rows = tasksOf(m, asks);
  const later = useLater();
  const open = rows.filter((r) => openState(r.s)).sort((x, y) => rankOf(x, later) - rankOf(y, later) || y.g.at - x.g.at);
  const [next, ...after] = open;
  // New task, from the header (Arun, 2026-12-09: "get rid of the describe a change box at the top ... a new task button in the header
  // which will open up the captains new task page"): the box on a page of its own; handing it over moves on to the plan.
  // All's New task (and N) lands here with focusNext set: straight onto the new task page, its box focused.
  const [asking, setAsking] = useState(() => focusNext);
  // Another Captain, or its plan begun: off the new task page, unless All's New task sent it here. Not on the first render, whose box
  // has already taken focusNext by the time effects run.
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<string>).detail === m.id && setAsking(true);
    addEventListener("friday:captain-new-task", on);
    return () => removeEventListener("friday:captain-new-task", on);
  }, [m.id]);
  // Mock B (Arun, 2026-12-10: "B"): the page shows what to do next, Activity a tab beside it rather than a third column.
  const [pane, setPane] = useState<"next" | "activity">("next");
  const askKey = useRef(`${m.id}|${!!planning}`);
  useEffect(() => {
    const k = `${m.id}|${!!planning}`;
    if (k === askKey.current) return;
    askKey.current = k;
    setAsking(focusNext);
  }, [m.id, !!planning]);
  const more: DropdownMenuItem[] = [
    { label: "Details", description: "What it noticed, decided and its notebook", onSelect: () => onDrawer("recap") },
    { label: "Changes and cost", onSelect: () => onDrawer("changes") },
    { label: "Set up the line", onSelect: () => p.go({ captain: m.id, setup: true }) },
    { label: m.on ? "Turn it off" : "Turn it on", divider: true, onSelect: () => void a.change(m.id, { on: !m.on }) },
    { label: "Remove Captain", danger: true, divider: true, onSelect: () => setConfirm({ title: `Remove ${m.project.name}'s Captain?`, body: "Its tasks and plans go with it. Your sessions and files stay.", action: "Remove", danger: true, onConfirm: async () => void (await a.remove(m.id), p.go({})) }) },
  ];
  // While it makes the plan, the plan is the page (Arun, 2026-12-09: "the plan stuff should be the main focus"): only the way
  // back over it, no tabs, buttons, box, numbers or board. They come back when the plan lands.
  if (planning)
    return (
      <>
        <header className="cps-hd">
          <Back onClick={() => markPlanning(m.id, null)} />
          <Breadcrumb items={[{ label: m.project.name, onClick: () => markPlanning(m.id, null) }, { label: "Making the plan" }]} />
        </header>
        <div className="cps-main plan-focus" data-testid="plan-focus">
          {m.stall && <p className="cps-err" role="alert">{m.stall.why}</p>}
          <NeedsYou sh={sh} asks={loose} />
          <Planning sh={sh} m={m} pl={planning} />
        </div>
      </>
    );
  if (asking)
    return (
      <>
        <header className="cps-hd">
          <Back onClick={() => setAsking(false)} />
          <Breadcrumb items={[{ label: m.project.name, onClick: () => setAsking(false) }, { label: "New task" }]} />
        </header>
        <div className="cps-main simple" data-testid="new-task">
          <TaskStart sh={sh} m={m} />
        </div>
      </>
    );
  // A Captain with nothing yet is its new task page already; otherwise the box is behind New task.
  const fresh = !rows.length && !(m.queue?.length ?? 0);
  // Nothing open, only finished work: the box at the centre again, as a new Captain's, and what it did lately under it (Arun,
  // 2026-12-10: "we need a better empty state" for "Nothing open. Hand it something with New task.").
  const idle = !fresh && !next && !(m.queue?.length ?? 0);
  const lately = idle ? rows.filter((r) => !openState(r.s) && r.g.key !== undefined).sort((x, y) => y.g.at - x.g.at).slice(0, 3) : [];
  return (
    <>
      <header className="cps-hd">
        {/* Its name and its on switch, from the panel that held them before the list took its tasks (2026-12-09). */}
        {!sh.narrow && (
          <span className="cps-who">
            <Face seed={m.look} size={20} cap off={!m.on} />
            <b>{m.project.name}</b>
            <Switch size="sm" aria-label={m.on ? "Captain on" : "Captain off"} checked={m.on} onChange={(e) => void a.change(m.id, { on: e.currentTarget.checked })} data-testid="captain-on" />
          </span>
        )}
        <span className="cps-sp" />
        {!sh.narrow && !fresh && (
          <SegmentedControl size="sm" value={pane} onChange={setPane} aria-label="Next up or Activity" options={[{ value: "next", label: "Next up" }, { value: "activity", label: "Activity" }]} />
        )}
        {!fresh && !(idle && pane === "next") && (
          <Button size="sm" variant="primary" icon={<Icon name="plus" size={13} />} onClick={() => ((focusNext = true), setAsking(true))} data-testid="new-task-btn">
            New task
          </Button>
        )}
        <IconButton icon={<Icon name="settings" size={16} />} label="Captain settings" onClick={onSettings} />
        {sh.narrow && sideToggle}
        <DropdownMenu align="end" aria-label="More" items={more} trigger={({ triggerProps }) => <IconButton {...triggerProps} icon={<Icon name="more" size={16} />} label="More" />} />
      </header>
      {/* No Line page (Arun, 2026-12-10: "get rid of this and the line page as well"): a Captain is its tasks. */}
      {pane === "activity" && !sh.narrow && !fresh ? (
        <div className="cps-main simple cap-act">
          <ActivitySide sh={sh} scope={{ kind: "cap", m }} narrow={false} />
        </div>
      ) : (
      <div className="cps-main simple">
        {m.stall ? <p className="cps-err" role="alert">{m.stall.why}</p> : m.captain?.state === "errored" && m.captain.reason ? <p className="cps-err" role="alert">{m.captain.reason}</p> : null}
        {/* What it asks that isn't any one task's. */}
        <NeedsYou sh={sh} asks={loose} />
        {(fresh || idle) && <TaskStart sh={sh} m={m} />}
        {planning && <Planning sh={sh} m={m} pl={planning} />}
        {lately.length > 0 && (
          <section className="cps-tasks cps-lately" aria-label="Done lately">
            <div className="sec"><b>Done lately</b></div>
            <Card className="cps-tlines">
              {lately.map((x) => (
                <TaskLine key={x.g.key} sh={sh} m={m} r={x} />
              ))}
            </Card>
          </section>
        )}
        {next && (
          <section className="cps-tasks" aria-label="Tasks">
            <NextCard sh={sh} m={m} r={next} />
            {after.length > 0 && (
              <>
                <div className="sec"><b>After that</b></div>
                <Card className="cps-tlines">
                  {after.map((x) => (
                    <TaskLine key={x.g.key} sh={sh} m={m} r={x} />
                  ))}
                </Card>
              </>
            )}
          </section>
        )}
        {/* No Threads list under the box (Arun, 2026-12-09: "get rid of this"): they're in Sessions. */}

        {(m.queue?.length ?? 0) > 0 && (
          <>
            <div className="sec"><b>Queued</b>{m.queue!.length}</div>
            <div className="cps-tb goals">
              {m.queue!.map((t) => (
                <div className="tr" key={t.id}>
                  <div className="cell"><div className="p1"><span className="t nm">{clipText(t.text, 80)}</span></div><div className="p2">{t.from === "issues" ? `Issue${t.ref ? ` ${t.ref}` : ""} · ` : ""}queued {hhmm(t.at)}</div></div>
                  <div className="cell"><div className="p1">{t.nod ? <Badge tone="warning">Waits for your OK</Badge> : <span className="t mu">Waits its turn</span>}</div></div>
                  <div className="cell" /><div className="cell" /><div className="cell" />
                  <div className="cell r-end"><div className="p1">
                    {/* The Line's Accept, kept here since the Line went (2026-12-10). */}
                    {t.nod && <Button size="sm" variant="primary" icon={<Icon name="check" size={13} />} onClick={() => void a.accept(m.id, t.id)} data-testid={`accept-${t.id}`}>Accept</Button>}
                    <Button size="sm" variant="ghost" onClick={() => void a.unqueue(m.id, t.id)}>Drop</Button>
                  </div></div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      )}
    </>
  );
}


/* ── A goal ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */

type SideState = { kind: "activity" } | { kind: "monitor"; task: string };

function GoalView({ sh, m, g, setConfirm, side, setSide, onDrawer, sideToggle }: { sh: Shared; m: Cap; g: GoalRef; setConfirm: (c: Confirmation) => void; side: SideState; setSide: (s: SideState) => void; onDrawer: (d: "recap" | "changes") => void; sideToggle: ReactNode }) {
  const { p, a } = sh;
  const plan = g.plan;
  const editing = sh.edit === g.key && !!plan && (plan.status === "running" || plan.status === "draft") && g.state === "running";
  const atWork = !!plan && g.state === "running" && !editing;
  const more: DropdownMenuItem[] = [
    ...(atWork ? [{ label: "Edit task", icon: <Icon name="pencil" size={13} />, onSelect: () => sh.setEdit(g.key) }] : []),
    { label: "Details", description: "Notebook, what it noticed and decided", onSelect: () => onDrawer("recap") },
    // At work, its changes and cost are the page's own tabs.
    ...(atWork ? [] : [{ label: "Changes and cost", onSelect: () => onDrawer("changes") }]),
    ...(g.goal?.mission && (g.goal.status === "working" || g.goal.status === "checking") ? [{ label: g.goal.mission.paused ? "Carry on the mission" : "Pause the mission", onSelect: () => void a.pauseMission(m.id, g.goal!.id, !g.goal!.mission!.paused) }, { label: "Stop the mission", danger: true, onSelect: () => void a.stopMission(m.id, g.goal!.id) }] : []),
    ...(atWork ? [{ label: "Delete task", danger: true, divider: true, onSelect: () => deleteGoal(sh, m, g) }] : []),
  ];
  return (
    <>
      <header className="cps-hd">
        {!sh.narrow && <Back onClick={() => (editing ? sh.setEdit(null) : p.go({ captain: m.id }))} />}
        {!sh.narrow && <Breadcrumb items={[{ label: m.project.name, onClick: () => p.go({ captain: m.id }) }, { label: g.title }]} />}
        <span className="cps-sp" />
        {!editing && <GoalControls sh={sh} m={m} g={g} labels slim={atWork} />}
        {atWork && <WatchBell key={g.key} m={m} g={g} />}
        {sideToggle}
        <DropdownMenu align="end" aria-label="More" items={more} trigger={({ triggerProps }) => <IconButton {...triggerProps} icon={<Icon name="more" size={16} />} label="More" />} />
      </header>
      <div className="cps-main">
        {editing ? (
          <EditGoal key={plan!.id} sh={sh} m={m} g={g} onDone={() => sh.setEdit(null)} />
        ) : g.state === "plan" && plan ? (
          <PlanView key={plan.id} sh={sh} m={m} g={g} />
        ) : plan && g.state === "running" ? (
          <RunView key={g.key} sh={sh} m={m} g={g} side={side} setSide={setSide} />
        ) : plan ? (
          // Keyed as the plan's and the running page are (the bug sweep, 2026-12-10): one finished task's tab and picks stayed on the next.
          <DoneView key={g.key} sh={sh} m={m} g={g} onDrawer={onDrawer} />
        ) : (
          <ThreadsGoal sh={sh} m={m} g={g} />
        )}
      </div>
    </>
  );
}

const SHIP_LINE: Record<string, string> = { folder: "the project folder, uncommitted", branch: "a friday/ branch on this computer", push: "a friday/ branch, pushed", pr: "a pull request" };

function PlanView({ sh, m, g }: { sh: Shared; m: Cap; g: GoalRef }) {
  const plan = g.plan!;
  const tasks = realTasks(plan);
  const est = sh.est;
  const estOf = (t: PlanTask) => est(taskTool(m, t));
  const toSteps = (): PlanStep[] =>
    tasks.map((t, i) => {
      const e = estOf(t);
      const after = t.after.map((x) => tasks.findIndex((u) => u.id === x) + 1).filter((n) => n > 0);
      return { id: t.id, title: taskTitle(t), detail: [toolName(taskTool(m, t)) || "Auto", t.role, clipText(t.text.includes(":") ? t.text.slice(t.text.indexOf(":") + 1) : "", 90), after.length ? `after ${after.join(", ")}` : i === 0 ? "first" : "at once"].filter(Boolean).join(" · "), ...(e !== null ? { tool: `~${Math.max(1, Math.round(e / 60_000))}m` } : {}) };
    });
  const [steps, setSteps] = useState<PlanStep[]>(toSteps);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const total = tasks.reduce((n, t) => n + (estOf(t) ?? 0), 0);
  const known = tasks.every((t) => estOf(t) !== null);
  const tools = [...new Set(tasks.map((t) => toolName(taskTool(m, t))).filter(Boolean))];
  const start = async () => {
    if (busy) return;
    setBusy(true);
    setErr("");
    const edited = JSON.stringify(steps.map((s) => [s.id, s.title])) !== JSON.stringify(toSteps().map((s) => [s.id, s.title]));
    const body = edited
      ? {
          tasks: steps.map((s, i) => {
            const t = tasks.find((x) => x.id === s.id);
            const title = taskTitle(t ?? { text: s.title });
            const text = !t ? s.title : s.title === title ? t.text : t.text.startsWith(title) ? `${s.title}${t.text.slice(title.length)}` : `${s.title}: ${t.text}`;
            const earlier = new Set(steps.slice(0, i).map((x) => x.id));
            return { ...(t ? { id: t.id, role: t.role, after: t.after.filter((x) => earlier.has(x)) } : {}), text };
          }),
        }
      : {};
    const r = await api<{ error?: string }>(sh.p.identity, `/api/managers/${m.id}/plans/${plan.id}/start`, { method: "POST", body: JSON.stringify(body) }).catch((e: Error) => ({ error: e.message }));
    setBusy(false);
    if (r?.error) setErr(r.error);
    else sh.refresh();
  };
  const [asking, setAsking] = useState(false);
  const again = async () => {
    if (asking) return;
    setAsking(true);
    const text = g.goal?.ask ?? g.title;
    const at = Date.now();
    const ok = (await sh.a.say(m.id, `Plan this again, differently: ${text}`, { wait: true })) && (await act(sh, `/api/managers/${m.id}/plans/${plan.id}/cancel`));
    setAsking(false);
    // Its new plan is made where you can watch it, then opens.
    if (ok) (markPlanning(m.id, { text, at }), sh.p.go({ captain: m.id }));
  };
  // ⌘↵ starts it, as its tooltip says; never from the Captain's box, where ⌘↵ sends.
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.defaultPrevented && !(e.target as Element | null)?.closest?.(".cps-box, .cps-edit") && !document.querySelector("[role=dialog]") && (e.preventDefault(), void start());
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  });
  return (
    <div className="cps-plan" data-testid="goal-plan">
      <div className="gh">
        <div>
          <h2>{g.title}</h2>
          <div className="s"><Badge tone="warning" dot>Plan ready</Badge>{tasks.length} step{tasks.length === 1 ? "" : "s"}{known && total > 0 ? ` · about ${mins(total)}` : ""}{tools.length > 0 ? ` · ${tools.join(", ")}` : ""}</div>
        </div>
      </div>
      <div className={`plan-wrap${sh.now - plan.at < 30_000 ? " fresh" : ""}`}>
        <AgentPlan title={g.title} {...(known && total ? { estimate: `~${mins(total)}` } : {})} steps={steps} onChange={setSteps} status="draft" />
      </div>
      <div className="lines">
        {(g.goal?.criteria?.length ?? 0) > 0 && (
          <Line k="Done when" icon={<Icon name="check" size={13} />}>
            {g.goal!.criteria!.map((c, i) => (
              <span key={i}>{i > 0 && <Sep />}{c}</span>
            ))}
          </Line>
        )}
        <Line k="Lands in" icon={<Icon name="gitMerge" size={13} />}>
          {SHIP_LINE[m.ship ?? "folder"] ?? SHIP_LINE.folder}
        </Line>
      </div>
      {err && <p className="cps-err" role="alert">{err}</p>}
      <div className="pfoot">
        <Tooltip content="Start the plan" shortcut="⌘↵">
          <Button variant="primary" onClick={() => void start()} loading={busy}>
            Start
          </Button>
        </Tooltip>
        <Button variant="ghost" loading={asking} onClick={() => void again()}>
          Ask again
        </Button>
      </div>
    </div>
  );
}

/** A plan's lanes, faces drawn in, its pin opening the Review sheet on that ask. */
function GoalLanes({ sh, m, lanes, compact, selected, onPick, title, summary }: { sh: Shared; m: Cap; lanes: NonNullable<ReturnType<typeof lanesOf>>; compact?: boolean; selected?: string | null; onPick?: (t: LaneTask) => void; title?: string; summary?: ReactNode }) {
  const agents = lanes.agents.map((x) => ({ id: x.id, name: x.name, model: x.model, face: <Face seed={x.look} size={16} cap={!!x.captain} />, ...(x.tag ? { tag: x.tag } : {}) }));
  const onAsk = (t: LaneTask) => {
    const ag = agentOf(m, lanes.agents.find((x) => x.id === t.agentId)?.id);
    const ask = sh.asks.find((x) => x.cap === m.id && x.kind === "question" && x.at && ag?.lane && m.log.some((l) => l.at === x.at && l.lane === ag.lane));
    sh.openReview(ask?.id);
  };
  return <AgentLanes agents={agents} tasks={lanes.tasks} from={lanes.from} to={lanes.to} {...(lanes.now ? { now: lanes.now } : {})} ticks={lanes.ticks} {...(selected !== undefined ? { selected } : {})} {...(onPick ? { onSelect: onPick } : {})} onAsk={onAsk} {...(compact ? { compact } : {})} {...(title ? { title } : {})} {...(summary ? { summary } : {})} />;
}

/** Tasks you asked to hear about when they end (the task page's bell): "captain|goal". */
function WatchBell({ m, g }: { m: Cap; g: GoalRef }) {
  const k = `${m.id}|${g.key}`;
  const [on, setOn] = useState(() => watched().includes(k));
  const flip = () => {
    const next = !on;
    keepWatched([...watched().filter((x) => x !== k), ...(next ? [k] : [])]);
    setOn(next);
    if (next && typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission().catch(() => {});
  };
  return <IconButton icon={<Icon name="bell" size={16} />} label={on ? "Telling you when it's done" : "Tell me when it's done"} pressed={on} onClick={flip} data-testid="watch-done" />;
}

type RunTab = "steps" | "changes" | "cost" | "notes";

/** What a set of lanes changed and spent since a time: lines, files, dollars, tokens (the task page's stat cards and tabs). */
function workOf(logs: LaneLog[], lanes: ReadonlySet<string>, since: number, until?: number) {
  let add = 0;
  let del = 0;
  let usd: number | null = null;
  let tokens = 0;
  const files = new Set<string>();
  for (const l of logs) {
    if (!l.lane || !lanes.has(l.lane)) continue;
    for (const e of l.edits) {
      const at = (l.start ?? 0) + e.at * 1000;
      if ((since && at < since) || (until && at > until)) continue;
      add += e.added;
      del += e.removed;
      files.add(e.file);
    }
    for (const t of l.turns as unknown as FallTurn[]) {
      if ((since && (t.end ?? Date.now()) < since) || (until && t.start > until)) continue;
      const u = turnUsd(t);
      if (u != null) usd = (usd ?? 0) + u;
      if (t.tokens) tokens += inOf(t.tokens) + t.tokens.output;
    }
  }
  return { add, del, files: files.size, usd, tokens };
}
const shortN = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString());

/**
 * A task at work (Arun, 2026-12-10, mock B, "I like this"): its title and what waits on you with Answer; four cards (time, steps,
 * changes, cost), each opening its tab; the agents' timeline as it was; then Steps, Changes, Cost and Notes as tabs, a step opening
 * in place with its question, its trail and what can be done with it.
 */
function RunView({ sh, m, g, side, setSide }: { sh: Shared; m: Cap; g: GoalRef; side: SideState; setSide: (s: SideState) => void }) {
  const { now, est, asks } = sh;
  const plan = g.plan!;
  const tasks = realTasks(plan);
  const lanes = lanesOf(m, plan, est, now);
  const left = planLeft(m, plan, est, now);
  const started = Math.min(...tasks.map((t) => t.started ?? Infinity));
  const since = started < Infinity ? started : 0;
  const failed = tasks.filter((t) => t.status === "failed");
  // The Captain's own questions with no task, never a session's in its folder (the bug sweep, 2026-12-10: your own thread's question
  // said "Waits on you" on every task at work).
  const mine = asks.filter((x) => x.cap === m.id && (x.goal === g.key || (x.kind === "question" && !x.goal && !x.need)));
  const asksOf = (t: PlanTask) => (t.agent ? mine.filter((x) => x.agent === t.agent) : []);
  const loose = mine.filter((x) => !x.agent || !tasks.some((t) => t.agent === x.agent));
  const live = tasks.filter((t) => t.started);
  const waitsOn = (t: PlanTask) => (t.status === "running" || t.status === "checking") && (asksOf(t).length > 0 || agentStatus(agentOf(m, t.agent) ?? ({} as never)) === "needs");
  const waitT = tasks.find(waitsOn);
  const pick0 = waitT ?? live.find((t) => t.status === "failed") ?? live.find((t) => t.status === "running" || t.status === "checking") ?? live.at(-1);
  const [open, setOpen] = useState<string | null>(pick0?.id ?? null);
  const [tab, setTab] = useState<RunTab>("steps");
  const [pickAgent, setPickAgent] = useState<string | null>(null);
  const logs = useLaneLogs(sh.p.identity, m, true);
  const landing = landingOf(m, plan);
  const working = (m.agents ?? []).filter((x) => agentStatus(x) === "working" && tasks.some((t) => t.agent === x.id)).length;
  const notes = g.goal?.notebook ?? [];
  const laneIds = [...new Set([...tasks.flatMap((t) => (t.lane ? [t.lane] : [])), ...(m.agents ?? []).filter((x) => x.lane && tasks.some((t) => t.agent === x.id)).map((x) => x.lane!)])];
  const laneSet = new Set(laneIds);
  const work = workOf(logs, laneSet, since);
  const stepWork = (t: PlanTask) => {
    const ln = t.lane ?? agentOf(m, t.agent)?.lane;
    return ln && t.started ? workOf(logs, new Set([ln]), t.started, t.ended ?? undefined) : null;
  };
  const tools = useHandTools(sh);
  // A block's or a step's menu: the app's own right-click menu (the board's, the tree's), on the block under the pointer.
  const [menuOn, setMenuOn] = useState<string | null>(null);
  const menuTask = menuOn ? tasks.find((t) => t.id === menuOn) : undefined;
  const taskOf = (el: HTMLElement) => tasks.find((t) => t.id === el.closest<HTMLElement>("[data-task]")?.dataset.task);
  const menuItems = (el: HTMLElement): ContextMenuItem[] => {
    const t = taskOf(el);
    if (!t) return [];
    const redo = (how: "retry" | "skip") => void act(sh, `/api/managers/${m.id}/plans/${plan.id}/tasks/${t.id}/${how}`);
    return [
      ...(t.agent ? [{ label: "Open agent", onSelect: () => setSide({ kind: "monitor", task: t.id }) }] : []),
      ...(t.status === "failed" || t.status === "blocked" ? [{ label: "Run it again", onSelect: () => redo("retry") }] : []),
      { label: "Edit the task", onSelect: () => sh.setEdit(g.key) },
      ...(t.status === "queued" || t.status === "blocked" || t.status === "failed" ? [{ label: "Skip it", danger: true, divider: true, onSelect: () => redo("skip") }] : []),
    ];
  };
  const waits = !!waitT || mine.length > 0;
  const state = plan.paused ? "Paused" : plan.revising ? "Revising the plan" : failed.length ? `${plural(failed.length, "step")} failed` : waits ? "Waits on you" : plan.waitWhy ? plan.waitWhy.split(":")[0]! : plan.final?.status === "checking" ? "Checking the whole task" : "Working";
  const tone = plan.paused || plan.waitWhy ? "neutral" : plan.revising ? "info" : failed.length ? "danger" : waits ? "warning" : "info";
  const firstAsk = (waitT ? asksOf(waitT)[0] : undefined) ?? mine[0];
  const showStep = (id: string) => {
    setTab("steps");
    setOpen(id);
    requestAnimationFrame(() => document.querySelector(`.run-steps [data-task="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const cost = work.usd != null ? `$${work.usd.toFixed(2)}` : "$0.00";
  const stat = (k: string, v: ReactNode, sub: string, to: RunTab) => (
    <Card interactive selected={tab === to && to !== "steps"} className="run-stat">
      <button type="button" onClick={() => (setTab(to), setPickAgent(null))} data-testid={`stat-${to === "steps" && k === "Time" ? "time" : to}`}>
        <span className="l">{k}</span>
        <span className="v">{v}{sub && <small>{sub}</small>}</span>
      </button>
    </Card>
  );
  return (
    // A block's or a step's menu is a right-click (or the menu key, ⇧F10) away; a click only picks it (Arun, 2026-12-04: "stop
    // having this pop over appear everytime i click").
    <ContextMenu items={menuItems} {...(menuTask ? { title: taskTitle(menuTask) } : {})} aria-label="Step" menuClassName="cps-blockmenu" onOpenChange={(o, el) => setMenuOn(o && el ? (taskOf(el)?.id ?? null) : null)}>
    <div data-testid="goal-running" className="run2">
      <div className="gh">
        <div>
          <h2>{g.title}</h2>
          <div className="s">
            <Badge tone={tone} data-testid="run-state">{state}</Badge>
            {firstAsk || waitT ? (
              <>
                <span className="mu run-ask">{firstAsk ? clipText(`${firstAsk.who} asks: ${firstAsk.question}`, 90) : `${toolName(taskTool(m, waitT!)) || "An agent"} waits on you in ${taskTitle(waitT!)}`}</span>
                <Button size="sm" variant="secondary" onClick={() => (waitT ? showStep(waitT.id) : setTab("steps"))} data-testid="run-answer">Answer</Button>
              </>
            ) : plan.paused ? (
              <span className="mu">Agents finish the step they're on</span>
            ) : null}
          </div>
        </div>
      </div>
      <div className="run-stats">
        {stat("Time", since ? mins(now - since) : "Not started", since && left && !plan.paused ? `~${mins(left)} left` : "", "steps")}
        {stat("Steps", `${g.done} of ${g.total}`, working ? `${working} working` : "", "steps")}
        {stat("Changes", work.files ? <><span className="add">+{shortN(work.add)}</span> <span className="del">−{shortN(work.del)}</span></> : "None yet", work.files ? plural(work.files, "file") : "", "changes")}
        {stat("Cost", cost, work.tokens ? `${shortN(work.tokens)} tokens` : "", "cost")}
      </div>
      {loose.length > 0 && <NeedsYou sh={sh} asks={loose} />}
      {lanes ? (
        <div>
          <GoalLanes sh={sh} m={m} lanes={lanes} selected={open} onPick={(t) => (showStep(t.id), side.kind === "monitor" && setSide({ kind: "monitor", task: t.id }))} title="Agents" summary={<>{plural(lanes.agents.length, "agent")} · {working} working</>} />
        </div>
      ) : (
        <p className="cps-quiet">Not started</p>
      )}
      <div className="run-tabs">
        <SegmentedControl
          size="sm"
          value={tab}
          onChange={(v) => (setTab(v), setPickAgent(null))}
          aria-label="Steps, changes, cost or notes"
          options={[
            { value: "steps", label: "Steps", count: g.total },
            { value: "changes", label: "Changes", count: work.files },
            { value: "cost", label: `Cost ${cost}` },
            { value: "notes", label: "Notes", count: notes.length },
          ]}
        />
      </div>
      {tab === "steps" && (
        <Card className="run-steps" data-testid="step-list">
          {tasks.map((t) => {
            const ag = agentOf(m, t.agent);
            const asks = waitsOn(t);
            // Done, but its copy couldn't come over: on you (bring it again or leave it out), not a green tick.
            const stuck = !!t.bringFailed && !t.applied && t.status === "done" && !t.skipped;
            const k = stuck ? "wait" : t.status === "done" ? "ok" : t.status === "failed" ? "bad" : asks ? "wait" : t.status === "running" || t.status === "checking" ? "go" : "q";
            const on = open === t.id;
            const w = stepWork(t);
            const tool = taskTool(m, t);
            const took = t.started ? (t.ended ?? now) - t.started : 0;
            // Any step not done (Arun, 2026-12-10: "Hand work to yes"): one at work stops its agent, its session and work kept.
            const ctl = <StepControls sh={sh} m={m} plan={plan} t={t} tools={tools} changed={!!w && w.files > 0} onChanges={() => (setPickAgent(t.agent ?? null), setTab("changes"))} />;
            return (
              <div className={`rs${on ? " on" : ""} ${k}`} key={t.id} data-task={t.id}>
                <button type="button" className="rs-row" aria-expanded={on} onClick={() => setOpen(on ? null : t.id)} data-testid={`step-${t.id}`}>
                  <StatusMark state={K_MARK[k]} className="k" label="" />
                  <span className="t">
                    {taskTitle(t)}
                    {k === "wait" && <Badge tone="warning">{stuck ? "Didn't come over" : "Waits on you"}</Badge>}
                    {k === "bad" && <Badge tone="danger">Failed</Badge>}
                    {t.tries > 1 && k !== "bad" && <span className="mu">try {t.tries}</span>}
                  </span>
                  {tool ? <Tooltip content={`${toolName(tool)}${ag?.model ? ` · ${ag.model}` : ""}`}><span className="rs-tl"><EngineMark tool={tool} size={14} /></span></Tooltip> : <span className="rs-tl" />}
                  <span className="tm">{t.started ? mins(took) : k === "q" ? "waits its turn" : ""}</span>
                  <span className="ch">{w && (w.add || w.del) ? <><span className="add">+{shortN(w.add)}</span> <span className="del">−{shortN(w.del)}</span></> : null}</span>
                </button>
                {on && (
                  <div className="rs-open">
                    {asksOf(t).length > 0 && <NeedsYou sh={sh} asks={asksOf(t)} />}
                    {t.started ? (
                      <TaskTrail sh={sh} m={m} t={t} logs={logs} onOpen={() => setSide({ kind: "monitor", task: t.id })} extra={ctl} />
                    ) : (
                      <div className="rs-wait">
                        {t.status === "blocked" ? (
                          <span className="mu">{clipText(t.result ?? "Held up by an earlier step", 120)}</span>
                        ) : (
                          ((before) => (
                            <span className="rs-after">
                              <Icon name="clock" size={13} />
                              {before.length ? <>After <b>{before.map((x) => taskTitle(x)).join(", ")}</b></> : "Next up"}
                            </span>
                          ))(tasks.filter((x) => t.after.includes(x.id) && x.status !== "done"))
                        )}
                        <span className="cps-sp" />
                        {ctl}
                      </div>
                    )}
                    {(t.status === "running" || t.status === "checking") && ag && <TellAgent sh={sh} m={m} name={ag.name} agent={ag.id} />}
                  </div>
                )}
              </div>
            );
          })}
          <AddStep sh={sh} m={m} plan={plan} />
        </Card>
      )}
      {(tab === "changes" || tab === "cost") && (
        <div className={`run-work ${tab}`} data-testid={`run-${tab}`}>
          {tab === "changes" && (
            <div className="run-land">
              <Icon name="gitMerge" size={13} />
              <span className="mu">Lands</span>
              <span>{landing.parts.map((x, i) => <span key={i}>{i > 0 && <Sep />}{x}</span>)}</span>
              <span className="cps-sp" />
              {landing.hold && <Button size="sm" variant="secondary" onClick={() => void act(sh, `/api/managers/${m.id}/plans/${plan.id}/merge`)}>Bring it together</Button>}
            </div>
          )}
          <Suspense fallback={<p className="viz-empty" role="status">Reading the agents' work…</p>}>
            <TaskWork key={`${tab}:${pickAgent ?? ""}`} identity={sh.p.identity} m={m as unknown as ManagerView} view={tab} lanes={laneIds} since={since} pick={pickAgent} />
          </Suspense>
        </div>
      )}
      {tab === "notes" && (
        <Card className="run-notes" data-testid="run-notes">
          {notes.length ? (
            [...notes].reverse().map((n, i) => (
              <div className="ev" key={i}><span className="tm">{hhmm(n.at)}</span><span className="tx"><b>{n.by}</b> {n.text}</span></div>
            ))
          ) : (
            <p className="cps-none">The agents haven't left notes on this task yet.</p>
          )}
        </Card>
      )}
    </div>
    </ContextMenu>
  );
}

/** The steps that haven't started, as the plan's edit takes them (EditGoal's rows). */
const openSteps = (plan: Plan) => realTasks(plan).filter((t) => t.status === "queued" || t.status === "blocked").map((t) => ({ id: t.id as string | undefined, text: t.text, ...(t.tool ? { tool: t.tool } : {}) }));
async function editSteps(sh: Shared, m: Cap, plan: Plan, rows: { id?: string | undefined; text: string; tool?: EngineTool }[]) {
  const e = await planCall(sh, m, plan.id, "edit", { tasks: rows.map((x) => ({ ...(x.id ? { id: x.id } : {}), text: x.text, ...(x.tool ? { tool: x.tool } : {}) })) });
  if (e && !/Nothing changed/.test(e)) sh.fail(`Couldn't change the steps: ${clipText(e, 120)}`);
  return !e;
}

/**
 * What you can do with one step (Arun, 2026-12-10: "add user controls over the tasks"): one waiting its turn is edited, moved,
 * skipped, removed or handed to another tool; one at work handed over or stopped and skipped; a failed one handed to another tool
 * (Retry and Skip are its trail's); any with changes shows them. A step that ends something asks once more, in place.
 */
function StepControls({ sh, m, plan, t, tools, changed, onChanges }: { sh: Shared; m: Cap; plan: Plan; t: PlanTask; tools: EngineTool[]; changed: boolean; onChanges: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [sure, setSure] = useState<"" | "remove" | "stop">("");
  const [busy, setBusy] = useState(false);
  const waiting = t.status === "queued" || t.status === "blocked";
  const atWork = t.status === "running" || t.status === "checking";
  const tool = taskTool(m, t);
  const rows = openSteps(plan);
  const i = rows.findIndex((x) => x.id === t.id);
  const run = async (f: () => Promise<unknown>) => (setBusy(true), await f(), setBusy(false), setSure(""), setEditing(null));
  const move = (by: number) => void run(() => editSteps(sh, m, plan, ((c) => (c.splice(i + by, 0, c.splice(i, 1)[0]!), c))([...rows])));
  const redo = (how: "skip" | "bring") => act(sh, `/api/managers/${m.id}/plans/${plan.id}/tasks/${t.id}/${how}`);
  const handTo = tools.filter((x) => x !== tool);
  // Its copy couldn't come over (bringFailed): kept, so it can be tried again once what stopped it is fixed, or left out.
  const stuck = !!t.bringFailed && !t.applied && !t.skipped;
  // Hooks before the early returns below (a step's Edit or its second ask), or React counts them differently between renders.
  const movable = waiting && i >= 0;
  useEffect(() => {
    if (!movable || editing !== null || sure) return;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || el?.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu]")) return;
      if (!e.altKey && !e.shiftKey && e.key.toLowerCase() === "e") (e.preventDefault(), setEditing(t.text));
      else if (e.altKey && e.key === "ArrowUp" && i > 0 && !busy) (e.preventDefault(), move(-1));
      else if (e.altKey && e.key === "ArrowDown" && i < rows.length - 1 && !busy) (e.preventDefault(), move(1));
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  });
  if (editing !== null)
    return (
      <span className="rs-edit">
        <input
          autoFocus
          value={editing}
          aria-label="What the step asks"
          onChange={(e) => setEditing(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && editing.trim()) void run(() => editSteps(sh, m, plan, rows.map((x) => (x.id === t.id ? { ...x, text: editing.trim() } : x))));
            if (e.key === "Escape") (e.stopPropagation(), setEditing(null));
          }}
        />
        <Button size="sm" variant="primary" loading={busy} disabled={!editing.trim()} onClick={() => void run(() => editSteps(sh, m, plan, rows.map((x) => (x.id === t.id ? { ...x, text: editing.trim() } : x))))}>Save</Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
      </span>
    );
  if (sure)
    return (
      <span className="rs-sure" data-testid="step-sure">
        <span>{sure === "remove" ? "Remove this step from the plan?" : `Stop ${toolName(tool) || "its agent"} and skip this step? Its work so far stays in its session.`}</span>
        <Button size="sm" variant="destructive" loading={busy} onClick={() => void run(() => (sure === "remove" ? editSteps(sh, m, plan, rows.filter((x) => x.id !== t.id)) : redo("skip")))}>{sure === "remove" ? "Remove" : "Stop and skip"}</Button>
        <Button size="sm" variant="ghost" onClick={() => setSure("")}>Keep</Button>
      </span>
    );
  // Mock B (Arun, 2026-12-10: "B"): Hand to stays out, everything else is in ⋯ with its key. E edits, ⌥↑ and ⌥↓ move, while the step
  // is open and nothing is being typed.
  const rule = (t.sentWhy ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
  const lessons = m.prefs?.lessons ?? [];
  const kept = !!rule && lessons.includes(rule);
  const flipRule = () =>
    void sh.a.change(m.id, { prefs: { lessons: kept ? lessons.filter((x) => x !== rule) : [...lessons, rule].slice(-10) } }).then(() =>
      dispatchEvent(new CustomEvent("friday:notice", { detail: kept ? "Taken off the Captain's rules" : "Kept as a rule: built right first, checked for after" })),
    );
  const more: DropdownMenuItem[] = [
    ...(movable
      ? [
          { label: "Edit", icon: <Icon name="pencil" size={13} />, shortcut: "E", onSelect: () => setEditing(t.text) },
          { label: "Move up", icon: <Icon name="arrowUp" size={13} />, shortcut: "⌥↑", disabled: i === 0 || busy, onSelect: () => move(-1) },
          { label: "Move down", icon: <Icon name="arrowDown" size={13} />, shortcut: "⌥↓", disabled: i === rows.length - 1 || busy, onSelect: () => move(1) },
        ]
      : []),
    ...(changed ? [{ label: "See its changes", icon: <Icon name="code" size={13} />, onSelect: onChanges }] : []),
    ...(rule ? [{ label: kept ? "Undo rule" : "Keep as a rule", description: `Check sent it back: ${clipText(rule, 80)}`, icon: <Icon name={kept ? "rewind" : "book"} size={13} />, onSelect: flipRule }] : []),
    ...(waiting ? [{ label: "Skip", icon: <Icon name="arrowRight" size={13} />, divider: true, onSelect: () => void run(() => redo("skip")) }] : []),
    ...(movable ? [{ label: "Remove", icon: <Icon name="trash" size={13} />, danger: true, onSelect: () => setSure("remove") }] : []),
    ...(atWork ? [{ label: "Stop and skip", icon: <Icon name="stop" size={13} />, danger: true, divider: true, onSelect: () => setSure("stop") }] : []),
    ...(stuck ? [{ label: "Leave it out", icon: <Icon name="arrowRight" size={13} />, danger: true, divider: true, onSelect: () => void run(() => redo("skip")) }] : []),
  ];
  return (
    <span className="rs-ctl" data-testid="step-controls">
      {stuck && <Button size="sm" variant="primary" loading={busy} onClick={() => void run(() => redo("bring"))} data-testid="bring-again">Bring it in again</Button>}
      {t.status !== "done" && handTo.length > 0 && (
        <DropdownMenu
          align="end"
          title={atWork ? `Stop ${toolName(tool) || "its agent"} and hand to` : "Hand to"}
          items={handTo.map((x) => ({ label: ENGINE_NAMES[x] ?? x, icon: <EngineMark tool={x} size={13} />, onSelect: () => void act(sh, `/api/managers/${m.id}/plans/${plan.id}/tasks/${t.id}/hand`, { tool: x }) }))}
          trigger={({ triggerProps }) => (
            <Button {...triggerProps} size="sm" variant="secondary" iconRight={<Icon name="chevronDown" size={11} />} data-testid="hand-to">Hand to</Button>
          )}
        />
      )}
      {more.length > 0 && (
        <DropdownMenu
          align="end"
          items={more}
          aria-label="More for this step"
          trigger={({ triggerProps }) => <IconButton {...triggerProps} size="sm" variant="secondary" icon={<Icon name="more" size={14} />} label="More for this step" data-testid="step-more" />}
        />
      )}
    </span>
  );
}

/** A word straight to the agent on a step at work (the task page, 2026-12-10). */
function TellAgent({ sh, m, name, agent }: { sh: Shared; m: Cap; name: string; agent: string }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!v.trim()) return;
    setBusy(true);
    if (await act(sh, `/api/managers/${m.id}/agents/${agent}/say`, { text: v })) (setV(""), dispatchEvent(new CustomEvent("friday:notice", { detail: `Told ${name}` })));
    setBusy(false);
  };
  return (
    <label className="rs-tell" data-testid="tell-agent">
      <input value={v} placeholder={`Tell ${name} something`} aria-label={`Tell ${name} something`} disabled={busy} onChange={(e) => setV(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && void send()} />
      <IconButton size="sm" icon={<Icon name="arrowUp" size={13} />} label="Send" disabled={!v.trim() || busy} onClick={() => void send()} />
    </label>
  );
}

/** A step added at the plan's end, while it runs (the Steps tab's foot). */
function AddStep({ sh, m, plan }: { sh: Shared; m: Cap; plan: Plan }) {
  const [v, setV] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!v?.trim()) return;
    setBusy(true);
    if (await editSteps(sh, m, plan, [...openSteps(plan), { text: v.trim() }])) setV(null);
    setBusy(false);
  };
  if (plan.status !== "running") return null;
  return v === null ? (
    <button type="button" className="rs-add" onClick={() => setV("")} data-testid="add-step">
      <Icon name="plus" size={13} />Add a step
    </button>
  ) : (
    <span className="rs-add on">
      <Icon name="plus" size={13} />
      <input autoFocus value={v} placeholder="What should the next step do?" aria-label="A new step" disabled={busy} onChange={(e) => setV(e.currentTarget.value)} onKeyDown={(e) => (e.key === "Enter" ? void add() : e.key === "Escape" && (e.stopPropagation(), setV(null)))} />
      <Button size="sm" variant="primary" loading={busy} disabled={!v.trim()} onClick={() => void add()}>Add</Button>
      <Button size="sm" variant="ghost" onClick={() => setV(null)}>Cancel</Button>
    </span>
  );
}

/** The coding tools on this computer a step can be handed to (the ones Captain settings lists as installed). */
function useHandTools(sh: Shared): EngineTool[] {
  const { state } = useMachine(sh.p.identity);
  return (state?.tools ?? []).filter((f) => f.path && !f.unavailable).map((f) => f.tool as EngineTool).filter((t) => (ENGINE_TOOLS as readonly string[]).includes(t));
}

/** Every step of a goal in order, one line each: done, at work, waiting on you, failed, or waiting its turn (mock v6). */
function StepList({ m, tasks, sel, onPick, done }: { m: Cap; tasks: PlanTask[]; sel?: string | null; onPick?: (t: PlanTask, e: { clientX: number; clientY: number }) => void; done?: boolean }) {
  return (
    <div className="cps-stepl" data-testid={done ? "done-steps" : "step-list"}>
      {tasks.map((t) => {
        const ag = agentOf(m, t.agent);
        const asks = !!ag && agentStatus(ag) === "needs" && (t.status === "running" || t.status === "checking");
        const stuck = !!t.bringFailed && !t.applied && !t.skipped;
        const k = stuck ? "wait" : t.status === "done" ? "ok" : t.status === "failed" ? "bad" : asks ? "wait" : t.status === "running" || t.status === "checking" ? "go" : "q";
        const line = stuck ? "Its work didn't come over" : done ? "" : k === "bad" ? clipText(t.result ?? "It failed", 90) : k === "wait" ? "Waiting on your answer" : k === "go" ? clipText(ag?.activity ?? (t.status === "checking" ? "Checking its work" : "Working"), 90) : t.status === "blocked" ? "Held up by a failed step" : k === "q" ? "Waits its turn" : "";
        const inner = (
          <>
            <StatusMark state={K_MARK[k]} className="k" label="" />
            <span className="t">
              <span className="n">{taskTitle(t)}</span>
              {line && <span className={`l ${k}`}>{line}</span>}
            </span>
            {done && <ProofWord k={proofOfTask(t)} />}
            <span className="who">{toolName(taskTool(m, t)) || t.role}</span>
          </>
        );
        return onPick ? (
          <button type="button" className={`st${sel === t.id ? " on" : ""}`} key={t.id} data-task={t.id} onClick={(e) => onPick(t, e)} aria-current={sel === t.id ? "true" : undefined}>
            {inner}
          </button>
        ) : (
          <div className="st" key={t.id} title={t.checked ?? t.result ?? ""}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

function TaskTrail({ sh, m, t, logs, onOpen, extra }: { sh: Shared; m: Cap; t: PlanTask; logs: LaneLog[]; onOpen: () => void; /** More buttons, before its own (the task page's See its changes, Hand to). */ extra?: ReactNode }) {
  const ag = agentOf(m, t.agent);
  const log = ag?.lane ? logs.find((x) => x.lane === ag.lane) : undefined;
  const steps = trailOf(m, t, { ...(log ? { turns: log.turns, edits: log.edits, runStart: log.start } : {}), now: sh.now });
  const e = sh.est(taskTool(m, t));
  const took = t.started ? (t.ended ?? sh.now) - t.started : 0;
  const meta = [toolName(taskTool(m, t)) || t.role, t.tries > 1 ? `try ${t.tries}` : "", t.started ? `${mins(took)}${t.ended ? "" : " so far"}${e !== null ? `, est ${mins(e)}` : ""}` : ""].filter(Boolean).join(" · ");
  const [redoing, setRedoing] = useState<"" | "retry" | "skip">("");
  const redo = (how: "retry" | "skip") => (setRedoing(how), void act(sh, `/api/managers/${m.id}/plans/${planOfTask(m, t)?.id}/tasks/${t.id}/${how}`).finally(() => setRedoing("")));
  return (
    <AgentTrail
      key={t.id}
      title={taskTitle(t)}
      agent={<Face seed={ag?.look ?? `${m.id}:${t.role}`} size={16} />}
      meta={meta}
      steps={steps}
      end={
        <span className="cps-trail-acts">
          {extra}
          {t.status === "failed" && (
            <>
              <Button variant="secondary" size="sm" loading={redoing === "retry"} disabled={!!redoing} onClick={() => redo("retry")}>Retry</Button>
              <Button variant="ghost" size="sm" loading={redoing === "skip"} disabled={!!redoing} onClick={() => redo("skip")}>Skip it</Button>
            </>
          )}
          <Button variant="ghost" size="sm" iconRight={<Icon name="chevronRight" size={11} />} onClick={onOpen}>Open agent</Button>
        </span>
      }
    />
  );
}
const planOfTask = (m: Cap, t: PlanTask) => m.plans?.find((p) => p.tasks.includes(t));

/* ── A step's proof (Arun, 2026-12-10: "the proof needs to be more detailed and informative and shown") ───────────────────── */

type CrewProof = { sid: string | null; events: SessionEvent[] };
/** Its crew's checks, tests and clips, read once for a finished task's page. */
function useCrewProof(sh: Shared, id: string): CrewProof {
  const [v, setV] = useState<CrewProof>({ sid: null, events: [] });
  useEffect(() => {
    let off = false;
    void api<CrewProof>(sh.p.identity, `/api/managers/${id}/proof`).then((r) => !off && setV(r), () => {});
    return () => void (off = true);
  }, [sh.p.identity, id]);
  return v;
}
/** One step's: Friday's own checks of its agent's runs while it worked on the step (newest last), and the clips of what it changed. */
function proofFor(p: CrewProof, lane: string | undefined, t: PlanTask): { checks: SessionEvent[]; clips: SessionEvent[] } {
  if (!lane || !t.started) return { checks: [], clips: [] };
  const end = (t.ended ?? Date.now()) + 10 * 60_000;
  const mine = p.events.filter((e) => (e.lane ?? "main") === lane && e.ts >= t.started! - 5000 && e.ts <= end);
  return { checks: mine.filter((e) => e.body.type === "proof.verdict"), clips: mine.filter((e) => e.body.type === "proof.clip") };
}
/**
 * A finished step's proof: Friday's check of its last run as the chat's check card draws it (what ran and passed, the review, the
 * pages walked; it opens), the agent's own Checked line when Friday's adds to it, and the clip of a page it changed.
 */
function StepProof({ proof, lane, t, tool }: { proof: CrewProof; lane: string | undefined; t: PlanTask; tool: string }) {
  const { checks, clips } = proofFor(proof, lane, t);
  const last = checks.at(-1);
  if (!last && !clips.length && !t.checked) return null;
  return (
    <div className="ds-proof" data-testid="step-proof">
      {last && proof.sid && lane && (
        <Suspense fallback={null}>
          <EvidenceCard v={last.body as VerdictBody} events={proof.events} lane={lane} sid={proof.sid} invite="" agent={tool} startOpen details={false} />
        </Suspense>
      )}
      {!last && t.checked && <div className="ds-kv"><span>Proof</span><p>{t.checked}</p></div>}
      {proof.sid && clips.length > 0 && <Suspense fallback={null}>{clips.map((c) => <ProofClipCard key={c.seq} ev={c} sid={proof.sid!} invite="" />)}</Suspense>}
    </div>
  );
}

type DoneTab = "steps" | "changes" | "cost" | "notes" | "timeline";
const PROOF_TONE: Record<ProofKind, "success" | "info" | "danger" | "neutral"> = { ok: "success", ck: "info", bad: "danger", nr: "neutral" };

/** One of a task page's four cards: a number, a word under it, a press opening its tab (the running page's, and the finished one's). */
function StatCard({ k, v, sub, on, onClick, testid }: { k: string; v: ReactNode; sub?: string; on?: boolean; onClick: () => void; testid: string }) {
  return (
    <Card interactive selected={!!on} className="run-stat">
      <button type="button" onClick={onClick} data-testid={testid}>
        <span className="l">{k}</span>
        <span className="v">{v}{sub && <small>{sub}</small>}</span>
      </button>
    </Card>
  );
}

/**
 * A finished task (Arun, 2026-12-10: "even this should be better details and info ... more attention details and styling"): where
 * it landed with its branch to copy, what it did in its own words, whole; four cards (how long, proven, changes, cost); the goal
 * checked point by point, what's left with Make it the next task; then Steps, Changes, Cost, Notes and Timeline as tabs, a step
 * opening on what proved it and what it reported. The running page's shape, for a task that's over.
 */
function DoneView({ sh, m, g, onDrawer }: { sh: Shared; m: Cap; g: GoalRef; onDrawer: (d: "recap" | "changes") => void }) {
  const { now, est } = sh;
  const plan = g.plan!;
  const tasks = realTasks(plan);
  const lanes = lanesOf(m, plan, est, now);
  const pr = proofCounts(tasks);
  const started = Math.min(...tasks.map((t) => t.started ?? Infinity));
  const since = started < Infinity ? started : 0;
  const ended = Math.max(...tasks.map((t) => t.ended ?? 0), plan.final?.at ?? 0);
  const wall = since && ended ? ended - since : 0;
  const ship = plan.shipped;
  const crit = plan.verdict?.criteria ?? [];
  const left = crit.filter((c) => !c.ok);
  const stopped = g.state === "stopped";
  const logs = useLaneLogs(sh.p.identity, m, true, true);
  // Opened is seen: a finished task without a pull request leaves Ready (it said Review for ever: the Captains audit, 2026-12-10).
  const unseen = g.state === "done" && !plan.seen && !plan.shipped?.prUrl;
  useEffect(() => {
    if (unseen) void act(sh, `/api/managers/${m.id}/plans/${plan.id}/seen`);
  }, [unseen, m.id, plan.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const failedAll = stopped || plan.final?.status === "failed";
  // Its new plan shows and waits for your Start, as every other way in (the bug sweep, 2026-12-10: on Run it started unseen).
  const again = () => {
    const text = g.goal?.ask || g.title;
    const at = Date.now();
    void sh.a.say(m.id, text, { wait: true }).then((ok) => ok && (markPlanning(m.id, { text, at }), sh.p.go({ captain: m.id })));
  };
  const laneIds = [...new Set([...tasks.flatMap((t) => (t.lane ? [t.lane] : [])), ...(m.agents ?? []).filter((x) => x.lane && tasks.some((t) => t.agent === x.id)).map((x) => x.lane!)])];
  const work = workOf(logs, new Set(laneIds), since);
  const usd = work.usd != null || plan.captainUsd ? (work.usd ?? 0) + (plan.captainUsd ?? 0) : null;
  const notes = g.goal?.notebook ?? [];
  const [tab, setTab] = useState<DoneTab>("steps");
  const [open, setOpen] = useState<string | null>(null);
  const [pickAgent, setPickAgent] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const [clips, setClips] = useState(0);
  const crewProof = useCrewProof(sh, m.id);
  const [merging, setMerging] = useState(false);
  const [nexting, setNexting] = useState(false);
  useEffect(() => {
    // This task's clips only: by its plan id, or an older clip by its time (clipOfPlan).
    void api<{ clips: { ts: number; body: { type: string; plan?: unknown } }[] }>(sh.p.identity, `/api/managers/${m.id}/clips`).then((r) => setClips(r.clips.filter((c) => c.body.type === "proof.clip" && clipOfPlan(c, plan, m.plans ?? [])).length), () => {});
  }, [sh.p.identity, m.id, plan.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const merge = () => (setMerging(true), void act(sh, `/api/managers/${m.id}/plans/${plan.id}/merge`).finally(() => setMerging(false)));
  // Sent on from here (Arun, 2026-12-10: "a proper pipeline from the captains finishing a task to either like opening a PR or
  // bringing it in"): where it got to decides the next step. In the folder: a pull request, or its own branch. On its branch: a pull
  // request, or brought into your build through Land it. Pushed: a pull request. Never while it's still at work.
  const [sending, setSending] = useState<"" | "pr" | "branch">("");
  const send = (how: "pr" | "branch") => (setSending(how), void act(sh, `/api/managers/${m.id}/plans/${plan.id}/ship`, { how }).finally(() => setSending("")));
  const bring = () => dispatchEvent(new CustomEvent("friday:land-page", { detail: { kind: "land", root: m.project.folder, ...(ship?.branch ? { pick: ship.branch } : {}) } }));
  const canSend = plan.status !== "running" && !failedAll && !ship?.prUrl;
  // Steps whose copy couldn't come over: brought in from here (each kept in its copy until then), or left out from its step.
  const behind = tasks.filter((t) => t.bringFailed && !t.applied && !t.skipped);
  const [bringing, setBringing] = useState(false);
  const bringRest = async () => {
    setBringing(true);
    for (const t of behind) if (!(await act(sh, `/api/managers/${m.id}/plans/${plan.id}/tasks/${t.id}/bring`))) break;
    setBringing(false);
  };
  // Where it is first; a goal not fully met still says it landed, and Left for later carries the rest.
  const chip = stopped ? "Stopped" : plan.hold ? "Ready to merge" : ship && !ship.error ? "Landed" : plan.verdict && !plan.verdict.met ? "Not met yet" : "Ready for you";
  const good = chip === "Ready to merge" || chip === "Landed" || chip === "Ready for you";
  const report = (plan.report ?? "").trim();
  // A line ending without its stop gets one before the next joins it ("…to the shop" "The cart…" read as one run before).
  const paras = report.split(/\n\s*\n/).map((x) => x.replace(/([^.!?:;,])\s*\n\s*/g, "$1. ").replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  const long = report.length > 420;
  const copy = (v: string) => void navigator.clipboard?.writeText(v).then(() => dispatchEvent(new CustomEvent("friday:notice", { detail: "Copied" })), () => {});
  const nextTask = () => {
    const text = left.map((c) => c.text).join("; ");
    const at = Date.now();
    setNexting(true);
    void sh.a.say(m.id, `Next goal: ${text}`, { wait: true }).then((ok) => (setNexting(false), ok && (markPlanning(m.id, { text, at }), sh.p.go({ captain: m.id }))));
  };
  const endTone = plan.final?.status === "passed" ? "success" : plan.final?.status === "failed" ? "danger" : "neutral";
  const notProven = tasks.length - pr.ok;
  return (
    <div data-testid="goal-done" className="run2 done2">
      <div className="gh">
        <div>
          <h2>{g.title}</h2>
          <div className="s">
            <Badge tone={good ? "success" : chip === "Not met yet" ? "warning" : "neutral"} dot={good} data-testid="done-chip">{chip}</Badge>
            {ended ? <span className="mu">{wall ? `took ${mins(wall)} · ` : ""}finished {hhmm(ended)}</span> : null}
            {ship?.branch && (
              <span className="done-branch">
                <Icon name="gitBranch" size={12} />
                <code>{ship.branch}</code>
                {ship.sha && <span className="mu">{ship.sha.slice(0, 7)}</span>}
                <IconButton size="sm" icon={<Icon name="copy" size={12} />} label="Copy the branch" onClick={() => copy(ship.branch!)} />
              </span>
            )}
          </div>
        </div>
      </div>
      <Card className="done-out" as="section">
        <div className="done-out-h">
          <b>What it did</b>
          <span className="cps-sp" />
          {plan.final && plan.final.status !== "none" && <Badge tone={endTone} dot>End check {plan.final.status}</Badge>}
        </div>
        {ship?.error && <p className="done-err">Couldn't ship: {clipText(ship.error, 200)}</p>}
        {paras.length ? (
          <div className={`done-rep${long && !whole ? " clip" : ""}`}>
            {paras.map((x, i) => <p key={i}>{x}</p>)}
          </div>
        ) : (
          <p className="mu done-rep-none">{stopped ? "It was stopped before it finished." : "No summary from the Captain."}</p>
        )}
        {long && <button type="button" className="done-more" onClick={() => setWhole((v) => !v)}>{whole ? "Show less" : "Show all"}</button>}
        <div className="acts">
          {failedAll && <Button variant="primary" size="sm" icon={<Icon name="refresh" size={13} />} onClick={again} data-testid="try-again">Try again</Button>}
          {plan.hold && plan.status === "running" && <Button variant="primary" size="sm" loading={merging} onClick={merge}>Merge</Button>}
          {ship?.prUrl && <Button variant={plan.hold || failedAll ? "secondary" : "primary"} size="sm" iconRight={<Icon name="arrowUpRight" size={12} />} onClick={() => window.open(ship.prUrl, "_blank", "noopener")}>Open PR</Button>}
          {behind.length > 0 && (
            <Button variant="primary" size="sm" loading={bringing} onClick={() => void bringRest()} data-testid="bring-rest">
              {behind.length === 1 ? "Bring in the step left behind" : `Bring in ${behind.length} steps left behind`}
            </Button>
          )}
          {canSend && (
            <Button variant={plan.hold || behind.length ? "secondary" : "primary"} size="sm" loading={sending === "pr"} disabled={!!sending} icon={<Icon name="gitPullRequest" size={13} />} onClick={() => send("pr")} data-testid="send-pr">
              Open a pull request
            </Button>
          )}
          {canSend && ship?.sha && <Button variant="secondary" size="sm" disabled={!!sending} onClick={bring} data-testid="bring-in">Bring it in</Button>}
          {canSend && !ship?.sha && <Button variant="secondary" size="sm" loading={sending === "branch"} disabled={!!sending} onClick={() => send("branch")} data-testid="send-branch">Commit to a branch</Button>}
          <Button variant={plan.hold || ship?.prUrl || failedAll || canSend ? "secondary" : "primary"} size="sm" onClick={() => (setPickAgent(null), setTab("changes"))}>Review changes</Button>
          {clips > 0 && <Button variant="secondary" size="sm" onClick={() => onDrawer("recap")}>Watch clips</Button>}
          <Button variant="ghost" size="sm" onClick={() => onDrawer("recap")}>Details</Button>
        </div>
      </Card>
      <div className="run-stats">
        <StatCard k="Took" v={wall ? mins(wall) : "—"} {...(since && ended ? { sub: `${hhmm(since)} – ${hhmm(ended)}` } : {})} onClick={() => setTab("timeline")} on={tab === "timeline"} testid="stat-took" />
        <StatCard k="Proven" v={<>{pr.ok} of {tasks.length}<span className="sr"> steps proven</span></>} {...(notProven ? { sub: `${notProven} not` } : {})} onClick={() => setTab("steps")} testid="stat-steps" />
        <StatCard k="Changes" v={work.files ? <><span className="add">+{shortN(work.add)}</span> <span className="del">−{shortN(work.del)}</span></> : "None"} {...(work.files ? { sub: plural(work.files, "file") } : {})} onClick={() => (setPickAgent(null), setTab("changes"))} on={tab === "changes"} testid="stat-changes" />
        <StatCard k="Cost" v={usd != null ? `$${usd.toFixed(2)}` : "—"} {...(work.tokens ? { sub: `${shortN(work.tokens)} tokens` } : {})} onClick={() => setTab("cost")} on={tab === "cost"} testid="stat-cost" />
      </div>
      {crit.length > 0 && (
        <Card className="done-goal" as="section" data-testid="done-goal">
          <div className="done-out-h"><b>The goal, checked</b><span className="mu">{crit.length - left.length} of {crit.length} met</span></div>
          <ul>
            {crit.map((c, i) => (
              <li key={i} className={c.ok ? "ok" : "no"}>
                <StatusMark state={c.ok ? "done" : "failed"} className="k" label={c.ok ? "Met" : "Not met"} />
                <span className="t">{c.text}{(c.proof || c.check) && <span className="mu" title={c.proof ?? c.check}>{clipText(c.proof ?? c.check ?? "", 140)}</span>}</span>
              </li>
            ))}
          </ul>
          {left.length > 0 && (
            <div className="done-left">
              <span>Left for later: {plural(left.length, "point")}</span>
              <span className="cps-sp" />
              <Button size="sm" variant="secondary" loading={nexting} onClick={nextTask}>Make it the next task</Button>
            </div>
          )}
        </Card>
      )}
      <div className="run-tabs">
        <SegmentedControl
          size="sm"
          value={tab}
          onChange={(v) => (setTab(v), setPickAgent(null))}
          aria-label="Steps, changes, cost, notes or timeline"
          options={[
            { value: "steps", label: "Steps", count: tasks.length },
            { value: "changes", label: "Changes", count: work.files },
            { value: "cost", label: usd != null ? `Cost $${usd.toFixed(2)}` : "Cost" },
            { value: "notes", label: "Notes", count: notes.length },
            ...(lanes ? [{ value: "timeline" as const, label: "Timeline" }] : []),
          ]}
        />
      </div>
      {tab === "steps" && (
        <Card className="run-steps" data-testid="done-steps">
          {tasks.map((t) => {
            const k = t.status === "done" ? (t.skipped ? "skip" : "ok") : t.status === "failed" ? "bad" : "q";
            const on = open === t.id;
            const ln = t.lane ?? agentOf(m, t.agent)?.lane;
            const w = ln && t.started ? workOf(logs, new Set([ln]), t.started, t.ended ?? undefined) : null;
            const tool = taskTool(m, t);
            const proof = proofOfTask(t);
            return (
              <div className={`rs${on ? " on" : ""} ${k}`} key={t.id} data-task={t.id}>
                <button type="button" className="rs-row" aria-expanded={on} onClick={() => setOpen(on ? null : t.id)} data-testid={`step-${t.id}`}>
                  <StatusMark state={K_MARK[k]} className="k" label="" />
                  <span className="t">
                    {taskTitle(t)}
                    {t.skipped ? <Badge tone="neutral">Skipped</Badge> : <Badge tone={PROOF_TONE[proof]} dot>{PROOF_WORD[proof]}</Badge>}
                  </span>
                  {tool ? <Tooltip content={toolName(tool)}><span className="rs-tl"><EngineMark tool={tool} size={14} /></span></Tooltip> : <span className="rs-tl" />}
                  <span className="tm">{t.started && t.ended ? mins(t.ended - t.started) : ""}</span>
                  <span className="ch">{w && (w.add || w.del) ? <><span className="add">+{shortN(w.add)}</span> <span className="del">−{shortN(w.del)}</span></> : null}</span>
                </button>
                {on && (
                  <div className="rs-open done-step">
                    <StepProof proof={crewProof} lane={ln} t={t} tool={toolName(tool) || "its agent"} />
                    {t.result && <div className="ds-kv"><span>{t.status === "failed" ? "What went wrong" : "It reported"}</span><p>{clipText(t.result, 600)}</p></div>}
                    {!t.checked && !t.result && !proofFor(crewProof, ln, t).checks.length && <p className="mu">Nothing more on this step.</p>}
                    <span className="rs-ctl">
                      {w && w.files > 0 && <Button size="sm" variant="secondary" onClick={() => (setPickAgent(t.agent ?? null), setTab("changes"))}>See its changes</Button>}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}
      {(tab === "changes" || tab === "cost") && (
        <div className={`run-work ${tab}`} data-testid={`run-${tab}`}>
          <Suspense fallback={<p className="viz-empty" role="status">Reading the agents' work…</p>}>
            <TaskWork key={`${tab}:${pickAgent ?? ""}`} identity={sh.p.identity} m={m as unknown as ManagerView} view={tab} lanes={laneIds} since={since} pick={pickAgent} />
          </Suspense>
        </div>
      )}
      {tab === "notes" && (
        <Card className="run-notes" data-testid="run-notes">
          {notes.length ? [...notes].reverse().map((n, i) => <div className="ev" key={i}><span className="tm">{hhmm(n.at)}</span><span className="tx"><b>{n.by}</b> {n.text}</span></div>) : <p className="cps-none">The agents left no notes on this task.</p>}
        </Card>
      )}
      {tab === "timeline" && lanes && (
        <GoalLanes sh={sh} m={m} lanes={lanes} title="How it went" summary={<>{since ? `${hhmm(since)} – ${hhmm(ended)} · ` : ""}{plural(tasks.length, "step")}, {plural(lanes.agents.filter((x) => !x.captain).length, "agent")}</>} />
      )}
    </div>
  );
}

/** An older Captain's goal: its threads, tracked to ready and shipped. */
function ThreadsGoal({ sh, m, g }: { sh: Shared; m: Cap; g: GoalRef }) {
  const threads = g.goal?.threads ?? [];
  return (
    <div>
      <div className="gh"><div><h2>{g.title}</h2><div className="s">{g.done} of {g.total} ready{g.goal?.mission ? " · a mission" : ""}</div></div></div>
      {g.goal?.ask && <p className="cps-quiet">You asked: {clipText(g.goal.ask, 240)}</p>}
      <div className="cps-tb goals" role="table" aria-label="Threads">
        {threads.map((t) => (
          <div className="tr click" role="row" tabIndex={0} key={t.sid} onClick={() => sh.openTask(t.sid)} onKeyDown={(e) => e.key === "Enter" && sh.openTask(t.sid)}>
            <div className="cell"><div className="p1"><span className="t nm">{clipText(t.task, 80)}</span></div></div>
            <div className="cell"><div className="p1"><Dot s={t.state === "running" ? "live" : t.state === "stuck" ? "bad" : "done"} /><span className="t">{t.state === "running" ? "Working" : t.state === "stuck" ? "Stuck" : t.state === "shipped" ? "Shipped" : "Ready"}</span></div></div>
            <div className="cell" /><div className="cell" /><div className="cell" />
            <div className="cell r-end"><div className="p1"><span className="mu">Open</span></div></div>
          </div>
        ))}
      </div>
      {!threads.length && <p className="cps-quiet">Not started</p>}
      {(m.queue ?? []).filter((q) => q.goal === g.goal?.id).length > 0 && <p className="cps-quiet">{(m.queue ?? []).filter((q) => q.goal === g.goal?.id).length} more queued.</p>}
    </div>
  );
}

/** The threads a Captain keeps going in its project (the sidebar's card for it): state, what each waits on, open or answer. */
function ThreadList({ sh, m, max }: { sh: Shared; m: Cap; max?: number }) {
  const all = m.threads ?? [];
  const threads = max ? all.slice(0, max) : all;
  if (!threads.length) return null;
  const askOf = (sid: string) => sh.asks.find((x) => x.need?.where.sid === sid);
  const asking = threads.some((t) => t.state === "needs");
  return (
    <div className={`cps-tb thr${asking ? " asking" : ""}`} role="table" aria-label={`${m.project.name} threads`}>
      {threads.map((t) => {
        const ask = t.state === "needs" ? askOf(t.sid) : undefined;
        const now = t.question ?? t.ask ?? "";
        const open = () => sh.openTask(t.sid);
        return (
          <div className="tr click" role="row" tabIndex={0} key={t.sid} data-testid={`thread-${t.sid}`} aria-label={`Open ${t.title || "thread"}`} onClick={open} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && open()}>
            <div role="cell" className="cell">
              <div className="p1">
                {t.tool ? <EngineMark tool={t.tool} size={12} /> : null}
                <span className="t nm" title={now ? `${t.title}: ${now}` : t.title}>{t.title || "A thread"}</span>
                {now && <span className="t mu now">{clipText(now, 120)}</span>}
              </div>
            </div>
            <div role="cell" className="cell"><div className="p1"><Dot s={t.state === "working" ? "live" : t.state === "needs" ? "need" : "idle"} /><span className="t">{t.state === "working" ? "Working" : t.state === "needs" ? "Needs you" : t.state === "stopped" ? "Stopped" : "Idle"}</span></div></div>
            <div role="cell" className="cell r-end"><div className="p1"><time className="mu" dateTime={new Date(t.since).toISOString()} title={new Date(t.since).toLocaleString()}>{relTime(t.since)}</time></div></div>
            {asking && (
              <div role="cell" className="cell r-end">
                <div className="p1">{t.state === "needs" && <Button size="sm" variant="secondary" onClick={(e) => (e.stopPropagation(), ask ? sh.openReview(ask.id) : open())}>Answer</Button>}</div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** New thread in the Captain's project: Home's box in its folder, as the sidebar's + does (the 2026-12-09 audit's fix 7). */
function newThreadIn(_sh: Shared, m: Cap) {
  newThreadHome(m.project.folder || undefined);
}

/* ── The side panel ─────────────────────────────────────────────────────────────────────────────────────────────────── */

const MK: Record<Ev["kind"], ReactNode> = {
  ok: <i className="p ok" />,
  bad: <i className="p bad" />,
  need: <span className="pd need" />,
  live: <span className="pd live" />,
  hand: <Icon name="handoff" size={13} />,
  land: <Icon name="gitMerge" size={13} />,
  you: <Icon name="message" size={13} />,
  plan: <Icon name="star" size={13} />,
};
function Stream({ evs, showProject, hl, days = true }: { evs: Ev[]; showProject: boolean; hl?: string; /** Day lines between days ("Today"); off where a heading already says what the list is. */ days?: boolean }) {
  if (!evs.length) return <div className="act-none">Nothing here yet.</div>;
  let day = "";
  return (
    <>
      {evs.map((e, i) => {
        const d = new Date(e.at).toDateString();
        const label = days && d !== day ? (d === new Date().toDateString() ? "Today" : new Date(e.at).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })) : null;
        day = d;
        return (
          <div key={`${e.at}:${i}`}>
            {label && <div className="ai-day">{label}</div>}
            <div className={`ai${e.kind === "bad" ? " bad" : ""}${hl && e.task === hl ? " hl" : ""}`} title={e.sub || undefined}>
              <span className="mk">{MK[e.kind]}</span>
              <span className="tx">
                <b>{e.lead}</b>
                {e.text}
                {showProject && <span className="pj"> · {e.project}</span>}
              </span>
              <span className="tm">{hhmm(e.at)}</span>
            </div>
          </div>
        );
      })}
    </>
  );
}

type Scope = { kind: "all" } | { kind: "cap"; m: Cap } | { kind: "goal"; m: Cap; goal: GoalRef };
/** onHide: the side panel's; none where it's the page's Activity tab (mock B). */
function ActivitySide({ sh, scope, onHide, narrow }: { sh: Shared; scope: Scope; onHide?: () => void; narrow: boolean }) {
  const [cap, setCap] = useState<string>("all");
  const [kind, setKind] = useState<"all" | "need" | "bad">("all");
  const fixed = scope.kind === "goal";
  const base = scope.kind === "all" ? (cap === "all" ? allEvents(sh.caps, sh.now) : eventsOf(sh.caps.find((m) => m.id === cap) ?? sh.caps[0]!, sh.now)) : eventsOf(scope.m, sh.now);
  // A goal's timeline: its own events, and what you said while it ran (not another goal's chat).
  const plan = scope.kind === "goal" ? scope.goal.plan : undefined;
  const from = plan?.at ?? (scope.kind === "goal" ? scope.goal.at : 0);
  const to = plan && plan.status !== "running" && plan.status !== "draft" ? Math.max(...plan.tasks.map((t) => t.ended ?? 0), plan.final?.at ?? 0, plan.shipped?.at ?? 0) || Infinity : Infinity;
  let evs = scope.kind === "goal" ? base.filter((e) => e.goal === scope.goal.key || (!e.goal && e.kind === "you" && e.at >= from - 60_000 && e.at <= to)) : base;
  if (kind !== "all") evs = evs.filter((e) => e.kind === kind);
  // Live only when something in this view is at work.
  const live =
    scope.kind === "goal"
      ? !!plan && plan.status === "running" && !plan.paused && (scope.m.agents ?? []).some((x) => agentStatus(x) === "working" && plan.tasks.some((t) => t.agent === x.id))
      : (scope.kind === "cap" ? [scope.m] : sh.caps).some((m) => (m.agents ?? []).some((x) => agentStatus(x) === "working"));
  const label = kind === "need" ? "Needs you" : kind === "bad" ? "Failed" : scope.kind === "cap" ? scope.m.project.name : scope.kind === "goal" ? "This task" : cap === "all" ? "All Captains" : (sh.caps.find((m) => m.id === cap)?.project.name ?? "All Captains");
  const items: DropdownMenuItem[] = [
    ...(scope.kind === "all" ? [{ label: "All Captains", checked: cap === "all" && kind === "all", onSelect: () => (setCap("all"), setKind("all")) }, ...sh.caps.map((m) => ({ label: m.project.name, checked: cap === m.id && kind === "all", onSelect: () => (setCap(m.id), setKind("all")) }))] : [{ label: scope.kind === "cap" ? scope.m.project.name : "This task", checked: kind === "all", onSelect: () => setKind("all") }]),
    { label: "Needs you only", checked: kind === "need", divider: true, onSelect: () => setKind(kind === "need" ? "all" : "need") },
    { label: "Failed only", checked: kind === "bad", onSelect: () => setKind(kind === "bad" ? "all" : "bad") },
  ];
  return (
    <div className="act" data-testid="activity">
      {!narrow && (
        <div className="act-h">
          <b>{fixed ? "Timeline" : "Activity"}</b>
          {live && <Badge dot>live</Badge>}
          <span className="cps-sp" />
          <DropdownMenu align="end" items={items} title="Show" trigger={({ triggerProps }) => <Button {...triggerProps} variant="ghost" size="sm" iconRight={<Icon name="chevronDown" size={12} />}>{label}</Button>} />
          {onHide && <IconButton icon={<Icon name="panelRight" size={15} />} label="Hide" onClick={onHide} />}
        </div>
      )}
      <ScrollArea style={{ flex: 1, minHeight: 0 }} fade>
        <div className="act-b">
          <Stream evs={evs} showProject={scope.kind === "all"} />
        </div>
      </ScrollArea>
    </div>
  );
}

/** "Open agent" on a trail: the task's agent as Agent Monitor, its facts, and the timeline of that task. */
function MonitorSide({ sh, m, g, task, onClose }: { sh: Shared; m: Cap; g: GoalRef; task: string; onClose: () => void }) {
  const t = g.plan?.tasks.find((x) => x.id === task);
  const logs = useLaneLogs(sh.p.identity, m, true);
  // Its task gone (dropped in an edit): back to the timeline rather than an empty panel.
  useEffect(() => {
    if (!t) onClose();
  }, [!t]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!t) return null;
  const ag = agentOf(m, t.agent);
  const log = ag?.lane ? logs.find((x) => x.lane === ag.lane) : undefined;
  const steps: TrailStep[] = trailOf(m, t, { ...(log ? { turns: log.turns, edits: log.edits, runStart: log.start } : {}), now: sh.now });
  const tool = taskTool(m, t);
  const mark = (id: string, label: string) => ({ id, label, mark: id === "engine" && tool ? <EngineMark tool={tool} size={11} /> : <Icon name={id === "fail" ? "x" : id === "ask" ? "hand" : "check"} size={11} /> });
  const fin = steps.filter((s) => (s.state === "done" || s.state === "failed") && s.ms).map((s) => ({ id: s.id, text: s.title, ms: s.ms!, tool: mark(s.state === "failed" ? "fail" : "engine", s.state === "failed" ? "Failed" : toolName(tool) || "Step"), ...(s.state === "failed" ? { failed: true } : {}), ...(s.note ? { note: s.note } : {}) })).reverse();
  const run = steps.find((s) => s.state === "running");
  const status = t.status === "failed" ? "failed" : t.status === "done" ? "done" : ag && agentStatus(ag) === "needs" ? "needs" : t.status === "running" || t.status === "checking" ? "working" : "queued";
  const evs = eventsOf(m, sh.now).filter((e) => e.task === t.id);
  const e = sh.est(tool);
  return (
    <div className="act mon" data-testid="agent-monitor">
      <div className="act-h">
        <Button variant="ghost" size="sm" icon={<Icon name="arrowLeft" size={12} />} onClick={onClose}>Timeline</Button>
        <span className="cps-sp" />
        {status === "needs" && !ag?.goAhead && (
          <Button size="sm" variant="secondary" onClick={() => sh.openReview()}>
            Answer
          </Button>
        )}
      </div>
      <div className="mon-b">
        <Suspense fallback={null}>
          <AgentMonitor
            name={toolName(tool) || t.role}
            subtitle={[modelWord(ag?.model), ag?.name].filter(Boolean).join(" · ")}
            avatar={<Face seed={ag?.look ?? `${m.id}:${t.role}`} size={20} />}
            status={status}
            words={{ working: "Working", done: "Done", queued: "Waiting" }}
            {...(run ? { current: { key: run.id, text: run.title, tool: mark("engine", toolName(tool) || "Step"), since: run.since ?? sh.now } } : {})}
            {...(ag?.goAhead ? { ask: { title: "Wants to run", command: ag.goAhead, onAllow: () => void sh.a.answerAgent(m.id, ag.id, true), onDecline: () => void sh.a.answerAgent(m.id, ag.id, false) } } : {})}
            steps={fin}
            progress={{ done: steps.filter((s) => s.state === "done").length, total: steps.length }}
            {...(t.started ? { started: t.started } : {})}
          />
        </Suspense>
        <div className="mon-facts">
          <div><span>Task</span><b>{clipText(t.text, 160)}</b></div>
          <div><span>Where</span><b>{t.copy ? (t.applied ? `its copy, now in ${m.project.name}` : "a copy of its own") : m.project.name}</b></div>
          <div><span>Proof</span><b>{t.checked ? clipText(t.checked, 120) : t.status === "done" || t.status === "failed" ? PROOF_WORD[proofOfTask(t)].toLowerCase() : "not yet"}</b></div>
          <div><span>Time</span><b>{t.started ? `${mins((t.ended ?? sh.now) - t.started)}${e !== null ? `, est ${mins(e)}` : ""}` : "not started"}{t.tries > 1 ? ` · try ${t.tries}` : ""}</b></div>
        </div>
        <Separator label="This task" />
        <Stream evs={evs} showProject={false} days={false} />
      </div>
    </div>
  );
}

/* ── Review ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */

function ReviewSheet({ sh, open, first, onClose }: { sh: Shared; open: boolean; first?: string | undefined; onClose: () => void }) {
  // The asks as they stood when it opened, the one asked for first; answered ones leave as they are answered.
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    const all = sh.asks.map((x) => x.id);
    setIds(first && all.includes(first) ? [first, ...all.filter((x) => x !== first)] : all);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = ids.map((id) => sh.asks.find((x) => x.id === id)).filter((x): x is Ask => !!x);
  const decisions = decisionsOf(left);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => body.current?.querySelector<HTMLElement>('[role="option"][tabindex="0"]')?.focus({ preventScroll: true }), 80);
    return () => clearTimeout(t);
  }, [open, left[0]?.id]);
  const cur = left[0];
  // The last one answered: it says so, then gets out of the way.
  const cleared = open && ids.length > 0 && !left.length;
  useEffect(() => {
    if (!cleared) return;
    const t = setTimeout(onClose, 1200);
    return () => clearTimeout(t);
  }, [cleared]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      width={560}
      title="Review"
      {...(left.length ? { description: `${plural(left.length, "ask")}${nobodyBlocked(left) ? "" : " · an agent waits"}` } : {})}
      closeButton
      closeOnBackdrop
      className="cps-rv"
    >
      {left.length ? (
        <div ref={body} data-testid="review-sheet">
          {cur?.effect && cur.kind === "question" && <p className="rv-eff">{cur.effect}</p>}
          <DecisionCard
            decisions={decisions}
            onDecide={(id, ans, extra) => {
              const x = left.find((y) => y.id === id);
              if (x) void sh.answer(x, ans, !!extra?.always);
            }}
            onLater={() => onClose()}
            labels={CARD_LABELS}
          />
          {left.length > 1 && (
            <div className="rv-next">
              <h5>Also waiting</h5>
              {left.slice(1).map((x) => (
                <div key={x.id}>
                  <span className="pd need" />
                  {x.project} · {clipText(x.question, 90)}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mu rv-done">Nothing waits on you.</div>
      )}
    </Dialog>
  );
}

/* ── Empty ──────────────────────────────────────────────────────────────────────────────────────────────────────────── */

function Empty({ sh }: { sh: Shared }) {
  const projects = projectsOf(sh.p.recents, sh.caps, sh.p.working, sh.p.projects).slice(0, 6);
  return (
    <>
      <header className="cps-hd"><b>Captains</b></header>
      <div className="cps-empty" data-testid="captains-empty">
        {/* Refined, little motion (Arun, 2026-12-09: "not too much animations keep it simple and clean"): one rise as it opens. */}
        <div className="cps-hero">
          <span className="cps-hero-face" aria-hidden><Face seed="captain:empty" size={44} cap /></span>
          <h2>Give a project a Captain</h2>
          <ol className="cps-stations" aria-label="How its work moves">
            {STATION_KINDS.map((k) => (
              <li key={k}>
                <Tooltip content={STATIONS[k].what}>
                  <span tabIndex={0}>{STATIONS[k].name}</span>
                </Tooltip>
              </li>
            ))}
          </ol>
          <div className="cps-hero-acts">
            <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={sh.newCaptain} data-testid="empty-new-captain">New Captain</Button>
            <Button variant="secondary" onClick={() => dispatchEvent(new Event("friday:from-ticket"))}>From a ticket</Button>
          </div>
        </div>
        {/* Only with projects to show: an "Another folder…" card alone, off to one side under the centred heading, said what New
            Captain already does (the polish pass, 2026-12-10). */}
        {projects.length > 0 ? (
          <section className="cps-pj-sec" aria-label="Your projects">
            <div className="sec"><b>Your projects</b>{projects.length > 0 && <span className="n">{projects.length}</span>}</div>
            <ProjectCards sh={sh} list={projects} />
          </section>
        ) : null}
        {/* Tickets need no Captain: a ticket's own session works it (Tickets.tsx). */}
        <div className="cps-empty-tk">
          <TicketsSection identity={sh.p.identity} narrow={sh.narrow} quietEmpty />
        </div>
      </div>
    </>
  );
}
