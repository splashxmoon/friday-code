import { HostSwitcher } from "./HostSwitcher.js";
// Park and Resume (park.ts) load when used: the first screen stays inside its budget (test/client-bundle.test.ts).
const parkActions = () => import("./park-actions.js");
import { numberMark, parseChangeUrl } from "../forge/detect.js";
import { openSessionWindow } from "./session-window.js";
import { ChevronRightIcon, FolderGit2Icon, ListFilterIcon, PinIcon, PlusIcon, SearchIcon, SettingsIcon, LogOutIcon, MoonIcon, SunIcon, XIcon } from "lucide-react";
import "./working-dot.css";
import "./live-session.css";
import "./sidebar-cards.css";
import "./sidebar-polish.css";
import { openKeepGoing } from "./crew-carry-open.js";
import { plainLine } from "./team-room.js";
import { mateItems, roomItems } from "./mate-menu.js";
import { askNewFolder, DRAG_TYPE as CREW_DRAG, folderItems, moveItems, useCrewFolders, useShutFolders } from "./crew-folders.js";
import { colorOf, TeamMark } from "./crew-teams.js";
import "./crew-teams.css";
import { dragEnds } from "./drag-end.js";
import { leftFor, markDragging, springCancel, springHover } from "./sidebar-drag.js";
import { SessionPrBadge } from "./SessionPrs.js";
import { Fragment, lazy, memo, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarProvider } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { shortPaths } from "./shortPaths.js";
import { UpdateRailButton } from "./AppUpdate.js";
import { forkSession } from "./github-menu.js";
import { CodingToolLimits, RailRing, useRailLimits } from "./gauge.js";
import { AccountGlance } from "./account-glance.js";
import type { McpPublic } from "../mcp-types.js";
import { Avatar, Icon, type IconName } from "./icons.js";
import { isDefaultRail, moveInRail, readRail, saveRail, setShown, shownOf, useRailLayout, type RailPlace } from "./rail-layout.js";
import type { AgentView, PersonListing } from "../agents.js";
import { useNeedsCount, withCode, type AttentionState } from "./Attention.js";
import { RepoTile, baseWord, ownFolder, isCopyFolder, keyFolder, keyName, normFolder, repoKeyer, sameNameWord, useTileHues } from "./project-folders.js";
import type { Attention } from "../attention.js";
import { recordLine, useAgentRecords } from "./useAgentRecords.js";
import type { Crew, CrewState, Preview, RowFacts, SessionPr, Working } from "../attention.js";
import { usePrs } from "./prWatch.js";
import { hostApi } from "./local.js";
import { openOutside } from "./openOutside.js";
import { chooseTheme } from "./prefs.js";
import { applyTheme, readTheme } from "./theme.js";
import { currentLook, loadRecentFolders, loadSectionOrder, saveSectionOrder } from "./storage.js";
import { flipGroup, Fold, useGroupOpen } from "./sidebar-fold.js";
import { ListThumb } from "./sidebar-scroll.js";
import type { Identity, Project, RecentSession } from "./storage.js";
import { branchName, spareBranch } from "./branch-names.js";
import { ContextMenu, InlineEdit, MenuButton, agoWords, relTime, useConfirm, type Confirmation, type MenuItem } from "./ui.js";
import { StatusMark } from "./status-mark.js";
import type { WorkspaceUsage } from "./workspace-types.js";
import { isLocal, planLimits, planNow } from "./edition.js";
import type { SessionSummary } from "../board.js";
import { EngineMark, FridayMark } from "./BrandMarks.js";
import { backAt, isRawError } from "../activity-line.js";
import { agentLine, lowerWord } from "../agent-line.js";
import { agentWord, CrewMark, CrewTools } from "./crew-marks.js";
import { ENGINE_NAMES, type EngineTool } from "../types.js";
import { liveWords, QUIET_AFTER_MS, quietFor, runClock, workingStep } from "../step-words.js";
import { useSettledOrder } from "./sidebar-order.js";
import { shortcut } from "./Shortcuts.js";
import { choosePlace, CodeCrewToggle, isWorkSid, useWorkSessions } from "./WorkMode.js";
import { BlobFace } from "./teammate-face.js";
import { ScreenDot } from "./screen-store.js";
import { Face, isTeamSid, MateRing, mateOn, mateStatus, newTeammate, openRoom, openTeammate, ownOf, refreshTeam, RoomDialog, roomNow, roomsOf, RoomFaces, SidebarTeammates, useTeam, useTeamTab, type RoomView } from "./Teammates.js";
import { roleWord, rowState } from "./team-status.js";
import { ALL as ALL_AGENTS, useFocusedAgent } from "./agentFocus.js";
import { checkingTitle, checkingWord, type CheckingNow } from "../checking-words.js";
import { byState, DoneRing, reducedMotion, StateRing, useFlip, useNow, useSecond, type Presence } from "./presence.js";
import { fitLater, useRowFit } from "./sidebar-fit.js";
import { Shine } from "./shine.js";
import { MateLast } from "./MateLast.js";
import { api } from "./api.js";
import { continueOnItems, hasOtherComputers } from "./continue-on.js";
import { markUnread, useUnread } from "./unread.js";
import { noticeDue, UsageNotice, useUsageSharing } from "./UsageSharing.js";
import { folderName } from "./Workspace.js";
import { newThreadHome } from "./threads-data.js";
import { threadDrag } from "./tab-open.js";
import { askFolderMove, carriedThread, lightTarget, litTarget as lit, movePatch, pinnedAtFor, startThreadDrag } from "./thread-drag.js";
/** A pinned thread carried over a row in Pinned: that drop reorders Pinned (pinZone), so the row's own drop (linking) steps aside. */
const pinReorder = (row: Element) => !!carriedThread()?.pinned && !!row.closest(".sb-pin-zone");

/** A count of lines as a row says it: exact under ten thousand, then "16k", "1.2M". */
const lines = (n: number) => (n < 10_000 ? String(n) : n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`);
/** The same said short, for a row short of room (sidebar-fit.ts): 4803 is "4.8k". */
const fewLines = (n: number) => (n < 1000 ? String(n) : n < 10_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : lines(n));
/** A side of a diff, with its short form beside it for when the row is short of room; only where the two differ. */
const diffSide = (sign: string, n: number) => (fewLines(n) === lines(n) ? `${sign}${lines(n)}` : <><span className="sb-n-full">{sign}{lines(n)}</span><span className="sb-n-short">{sign}{fewLines(n)}</span></>);

/** `fresh`: a project just made, whose name box was never confirmed: Escape takes it away again. */
type Renaming = { kind: "session" | "project" | "branch"; id: string; fresh?: boolean } | null;
const DRAG_TYPE = "application/x-mpa-session";
/** A title that starts with a web address, as people read one: no scheme or www. ("https://paper.design/x" is "paper.design/x"). */
const linkTitle = (t: string) => t.replace(/^\s*https?:\/\/(www\.)?(?=\S)/i, "");
/** What is carried when a whole section of the list is dragged, as opposed to one chat. */
const SECTION_TYPE = "application/x-mpa-section";

export interface SidebarProps {
  identity: Identity;
  /** Which workspace and plan this is, for the account menu. */
  workspace: WorkspaceUsage | null;
  /** The account's email, shown under the name in the account menu. */
  email?: string;
  recents: RecentSession[];
  projects: Project[];
  connections: McpPublic[];
  /** Everyone who has joined a session on this server, most recently seen first. */
  people: PersonListing[];
  /** Requests in both directions, and who is left to ask. */
  /** Invite links for the session currently open, when this person may see them. */
  sessionInvites: Record<string, string> | null;
  /** Invites addressed to this person, waiting to be accepted or declined. */
  /** Sessions waiting on this person, across all of them. */
  attention: AttentionState;
  identityForApi: Identity;
  reloadPeople: () => Promise<void>;
  reloadInbox: () => Promise<void>;
  activeSid: string | null;
  /** On the new-session page opened from a project's "New session here": the project it will go in, shown in the list. */
  draftProject?: string | undefined;
  view:
    | "home" | "session" | "connections" | "agents" | "automations" | "people" | "library" | "crew" | "board" | "sessions-board" | "deepdive" | "design" | "mcp" | "skills" | "review" | "needs" | "settings" | "models";
  /** Whether the chat list is showing beside the rail. */
  panelOpen: boolean;
  /** Whether the session list shows beside the rail: false when the sidebar's button folded it and the rail stayed. */
  listOpen?: boolean;
  /** The Chat button: opens Chat, or folds its list away when already there. */
  onChat: () => void;
  /** Whether the Chat button also folds the chat list while you are in chats. Off in the Mac app, where the window's toolbar does that. */
  chatToggles?: boolean;
  agentsCount: number;
  agents: AgentView[];
  agentSel: string | null;
  onSelectAgent: (id: string) => void;
  onNewAgent: () => void;
  /** Bring agents in from the person's own Claude Code, Cursor and Codex. */
  onImportAgents?: () => void;
  agentMenu: (a: AgentView) => MenuItem[];
  onOpenAgents: () => void;
  onOpenAutomations: () => void;
  onOpenPeople: () => void;
  /** The team's library of past sessions (TeamLibrary.tsx). */
  onOpenLibrary: () => void;
  /** The hosted service's Crew (Teammates.tsx): given, the sidebar has its Code and Crew switch. */
  /** Settings is a page: the gear goes there, where it was last left. */
  onOpenSettings: () => void;
  /** What your coding tools have left and used: the Models page's Usage tab (models/ModelsPage.tsx). */
  onOpenUsage: () => void;
  onOpenModels: () => void;
  /** A rail button the pointer or focus has reached: its page's code can be fetched ahead of the click. */
  onWarm?: (view: SidebarProps["view"]) => void;
  onOpenBoard: () => void;
  /** The sessions board (Needs you, Working, In review, Ready), the Sessions place's own page (the 2026-12-09 audit's fix 5). */
  onOpenSessionsBoard?: () => void;
  /** Deep Dive: the repos explained (DeepDive.tsx). */
  onOpenDeepDive?: () => void;
  /** Design: components and screens drawn as real markup, and handed to threads (design/DesignPage.tsx). */
  onOpenDesign?: () => void;
  /** MCP servers for every coding tool on this computer (McpServers.tsx). */
  onOpenMcp?: () => void;
  onOpenSkills?: () => void;
  /** MCP servers and Skills as one page of two tabs, from the open-source rail (Customize). */
  onOpenCustomize?: () => void;
  onOpenReview: () => void;
  /** The Needs you queue (NeedsYou.tsx). */
  onOpenNeeds?: () => void;
  /** Pull requests waiting on this person's review, for a mark on Code Review's button. */
  reviewsWaiting?: number;
  peopleCount: number;
  /** People asking to connect with you, waiting for your answer: the People row says so, and More does while it is folded. */
  peopleRequests?: number;
  onNew: (projectId?: string) => void;
  onOpen: (r: RecentSession) => void;
  onRename: (name: string) => void;
  updateRecent: (sid: string, patch: Partial<RecentSession>) => void;
  removeRecent: (sid: string) => void;
  /** Delete a session you own, for everyone in it, freeing everything it kept. Resolves to why it couldn't, or nothing. */
  deleteSession: (sid: string) => Promise<string | void>;
  createProject: (name: string) => string;
  updateProject: (id: string, patch: Partial<Project>) => void;
  deleteProject: (id: string) => void;
}

/**
 * The sidebar, in the Dass design language (docs/dass-design-language.md): one column, no rail (Arun, 2026-10-19: "get rid of
 * this"). Where you are at the top, with New session; then the places, the few used most in sight and the rest under More;
 * then what you work in, with what waits on you pulled to the top; and you, the theme and Settings at the foot. Built from
 * shadcn's sidebar pieces, inside the app's own frame (the grid and the Mac window's bar hold it where it was).
 */
/**
 * A row acting as a button opens on Enter and on Space, as a button does (Testing F-21, A11Y-2: Space did nothing). Only
 * for the row itself: a key typed into its rename box or pressed on its actions button is theirs.
 */
/**
 * Whether a session can be forked, as far as the list knows: in the open-source edition a fork carries its coding tools on, so a
 * session with none (Friday's own agent alone) can't be (app.ts forkTools). Unknown sessions keep the item; the server says why.
 */
export function canFork(crew: Crew | null | undefined, local: boolean): boolean {
  return !local || !crew || crew.agents.some((a) => !!a.tool);
}


/** A line said in the app's own notice, not the browser's alert (App.tsx "friday:notice"). */
export const sayNotice = (text: string) => void window.dispatchEvent(new CustomEvent("friday:notice", { detail: text }));

export function activates(e: { key: string; target: unknown; currentTarget: unknown; preventDefault(): void }): boolean {
  if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return false;
  if (e.key === " ") e.preventDefault();
  return true;
}

/**
 * The sidebar's width, the person's own: dragged at its edge, between enough for a session's name and half a laptop's screen,
 * double-clicked back to where it starts (Arun, 2026-10-30: "redesign this so we can have a lot space for the side bar").
 * Everything laid out beside it follows --panel-w (drawPanelWidth).
 */
const PANEL_KEY = "friday.panelWidth";
/** The open-source build's rail (OssRail), part of the sidebar's width: its list keeps the room it had before the rail came. */
// 52: icons alone, each named on its hover tip (Arun, 2026-12-09: "get rid of the text under the icons I hate that being back the
// hover tool tip"; the words under them were 64px wide for a day).
const RAIL_W = isLocal() ? 52 : 0;
const PANEL_MIN = 240 + RAIL_W;
const PANEL_MAX = 480 + RAIL_W;
// The sidebar as wide as it was with the 52px rail: the words' 12px come out of the list, not the page beside it (a chat column
// a few pixels narrower dropped below the approval card's 380px and lost its key hints).
const PANEL_START = 300 + (RAIL_W ? 52 : 0);
const clampPanel = (w: number) => Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, w)));
/**
 * The width is drawn in a rule of its own, on the few elements laid out by it (style.css --panel-w, not inherited), not on the page:
 * set on the page, each frame of a drag restyled every element in the window, a long session's thousands (Arun, 2026-12-06: "the
 * whole app is laggy when i close and open the side bar"). A rule, not each element's own style, so an element drawn again later
 * has it too.
 */
const PANEL_DRAWN = ".shell, .shell::after, #band-left, .sb-panel, .sb-panel-inner";
let panelRule: CSSStyleRule | null = null;
let panelNow = PANEL_START;
function drawPanelWidth(px: number): void {
  panelNow = px;
  if (!panelRule) {
    const el = document.createElement("style");
    el.id = "panel-width";
    document.head.append(el);
    el.sheet!.insertRule(`${PANEL_DRAWN} { --panel-w: ${px}px; }`);
    panelRule = el.sheet!.cssRules[0] as CSSStyleRule;
  } else panelRule.style.setProperty("--panel-w", `${px}px`);
}
function setPanelWidth(w: number, keep = true): void {
  drawPanelWidth(clampPanel(w));
  if (!keep) return;
  try {
    localStorage.setItem(PANEL_KEY, String(clampPanel(w)));
  } catch {
    // Private browsing: this window keeps it.
  }
}
if (typeof document !== "undefined") {
  let kept = PANEL_START;
  try {
    kept = Number(localStorage.getItem(PANEL_KEY)) || PANEL_START;
    // A width kept before the rail came (the list's alone): the rail's is added once, so the list is as wide as it was.
    // A width kept before the rail came (the list's alone): the rail's is added once. Kept with the 52px rail ("1"), it stays as it
    // was: the wider rail's 12px come out of the list, so the page beside it keeps its room.
    if (RAIL_W && localStorage.getItem(PANEL_KEY) && !localStorage.getItem(`${PANEL_KEY}.rail`)) {
      kept += RAIL_W;
      localStorage.setItem(PANEL_KEY, String(clampPanel(kept)));
    }
    if (RAIL_W) localStorage.setItem(`${PANEL_KEY}.rail`, "1");
  } catch {
    // As it starts.
  }
  setPanelWidth(kept, false);
}

function PanelResize({ hidden }: { hidden: boolean }) {
  return (
    <div
      className="sb-resize"
      hidden={hidden}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the sidebar"
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onDoubleClick={() => setPanelWidth(PANEL_START)}
      // It lies over the list's scrollbar (sidebar-scroll.tsx): the wheel there scrolls the list under it, as a system bar's does
      // (2026-12-22 review: the wheel did nothing with the pointer on the bar).
      onWheel={(e) => {
        const list = document.querySelector<HTMLElement>(".sb-scroll.sb-threads");
        const at = list?.getBoundingClientRect();
        if (list && at && e.clientY >= at.top && e.clientY <= at.bottom) list.scrollBy({ top: e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? list.clientHeight : 1), left: 0 });
      }}
      // A press doesn't focus it (Arun, 2026-11-18): focused by the mouse, the next key pressed anywhere made it focus-visible,
      // and its line stayed lit by the list's edge until something else was clicked. Tab still reaches it for the arrow keys.
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setPanelWidth(panelNow + (e.key === "ArrowRight" ? 16 : -16));
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        const left = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().left;
        const from = e.clientX;
        let x = from;
        let frame = 0;
        // A drag once it has moved 3px: a click, or each half of a double-click, leaves the width as it is, so the double-click lands
        // on the handle and resets it (audit REST-4, Arun 2026-11-04: each click took 4px off and the double-click missed).
        let dragging = false;
        // Ends however the pointer goes, released over the preview's page or outside the window too (drag-end.ts).
        const held = dragEnds(e, () => up());
        const move = (ev: PointerEvent) => {
          if (!held.live(ev)) return;
          x = ev.clientX;
          if (!dragging && Math.abs(x - from) < 3) return;
          // Not the seams' "resizing": its messages skipping layout (style.css body.resizing .feed-item) restyled a long session's
          // every message, and all inside them, as the drag began and again as it ended, more than all its frames between.
          if (!dragging) document.body.classList.add("resizing-x", "resizing-panel");
          dragging = true;
          frame ||= requestAnimationFrame(() => {
            frame = 0;
            setPanelWidth(x - left, false);
          });
        };
        const up = () => {
          if (frame) cancelAnimationFrame(frame);
          if (dragging) setPanelWidth(x - left);
          document.body.classList.remove("resizing-x", "resizing-panel");
          removeEventListener("pointermove", move);
          removeEventListener("pointerup", held.stop);
          removeEventListener("pointercancel", held.stop);
        };
        addEventListener("pointermove", move);
        addEventListener("pointerup", held.stop);
        addEventListener("pointercancel", held.stop);
      }}
    />
  );
}


/**
 * How a folded group stands, beside its count: "1 needs you" over "2 working". Open, its rows say it. What waits on you is said once, in
 * Needs you at the top, and here only while a project that has some is folded (audit CODE-1 B, Arun 2026-11-04).
 */
function GroupState({ working, needs = 0, listed = needs }: { working: number; /** Its sessions waiting on you. */ needs?: number; /** How many of them Needs you lists: not a linked thread, which stays under its parent here, nor one closed there. */ listed?: number }) {
  // Its tip says where they are (2026-12-22 review: a waiting linked thread was said to be "under Needs you", which never lists it).
  const where = listed >= needs ? ", under Needs you" : listed > 0 ? `, ${listed} under Needs you, ${needs - listed} in this group` : ", in this group";
  if (needs) return <span className="sb-gstate needs" title={`${needs} waiting on you${where}`}>{needs} needs you</span>;
  return working ? <span className="sb-gstate live">{working} working</span> : null;
}

// The same on every draw: a fresh function here made shadcn's sidebar context new each time, and every piece reading it (each row's
// menu button) was drawn again with the sidebar, on each fold and open of the list too.
const heldOpen = () => {};
const noStyle = {};
export function Sidebar(p: SidebarProps) {
  // On a place's own page (Needs you, the Board, Automations, Code review, Usage, Settings) the open-source build shows the rail
  // alone, and the page takes the list's room (Arun, 2026-11-11: "make sure the side bar isnt there when you click on like the
  // other pages"). style.css html.rail-only narrows the panel to the rail.
  // The list folded with the sidebar's button leaves the rail too, the same way (App.tsx keepRail).
  const railOnly = isLocal() && (RAIL_PAGES.includes(p.view ?? "") || p.listOpen === false);
  // The rail is drawn again only when what it shows changes, not on every session opened (it was some 600 components a switch;
  // Arun, 2026-12-06: "Yes make switching sessions faster"): it reads the sidebar's props of now through one object that never
  // changes, so its clicks act on today's session and handlers.
  const liveP = useRef(p);
  liveP.current = p;
  const [railP] = useState(() => {
    const calls = new Map<PropertyKey, (...a: unknown[]) => unknown>();
    return new Proxy({} as SidebarProps, {
      get: (_, k) => {
        const v = liveP.current[k as keyof SidebarProps];
        if (typeof v !== "function") return v;
        // A handler taken while drawing (`go: p.onOpenUsage`) calls the one of the moment it is used.
        let call = calls.get(k);
        if (!call) calls.set(k, (call = (...a: unknown[]) => (liveP.current[k as keyof SidebarProps] as ((...a: unknown[]) => unknown) | undefined)?.(...a)));
        return call;
      },
    });
  });
  useEffect(() => {
    document.documentElement.classList.toggle("rail-only", railOnly);
    return () => document.documentElement.classList.remove("rail-only");
  }, [railOnly]);
  // The new-thread page is a panel under the window's row with the list open too, as it is beside the rail alone (Arun,
  // 2026-11-16: "make the new session page has this same layout thing when the side bar is open too"). style.css html.page-panel.
  // The Crew's Agents page too, as it is with the list folded (Arun, 2026-11-16: "i want this layout when the side bar is also open
  // for this page"); a room or a crew mate is already one, under its header in the window's row.
  const pagePanel = isLocal() && !railOnly && p.view === "home";
  useEffect(() => {
    document.documentElement.classList.toggle("page-panel", pagePanel);
    return () => document.documentElement.classList.remove("page-panel");
  }, [pagePanel]);
  return (
    <aside className={`sb-panel ${p.panelOpen ? "open" : ""}`} aria-label="Sidebar" aria-hidden={!p.panelOpen} inert={!p.panelOpen}>
      {/* Hidden while the list is folded, not taken out: an element leaving the panel restyled all of it (its `* + *` rules). */}
      {p.panelOpen && <PanelResize hidden={railOnly} />}
      {/* shadcn's menu pieces read their sidebar's state; held open here, since the app decides when the column shows. */}
      <SidebarProvider open onOpenChange={heldOpen} className="contents" style={noStyle}>
        {isLocal() ? (
          // The open-source build: the places as a rail down the left, then the list (Arun, 2026-11-11: the production build's
          // sidebar), with your agents above your sessions.
          // The list stays drawn while folded to the rail, only hidden: drawing every row again on each open was the hitch the
          // whole window felt when the sidebar opened (Arun, 2026-12-06: "the whole app is laggyg when i close and open the side bar").
          <div className="sb-panel-inner dass-panel sb-rail-on flex" data-folded={railOnly || undefined}>
            <OssRail
              p={railP}
              view={p.view}
              waits={railWaits(p.attention)}
              identity={p.identityForApi}
              reviewsWaiting={p.reviewsWaiting}
              offers={`${!!p.onOpenDeepDive}${!!p.onOpenDesign}${!!p.onOpenCustomize}`}
            />
            <OssList p={p} folded={railOnly} />
          </div>
        ) : (
          <div className="sb-panel-inner dass-panel flex flex-col gap-2">
            <Head p={p} />
            {p.view === "agents" ? <AgentsList p={p} /> : <SessionsList p={p} />}
            <Foot p={p} />
          </div>
        )}
      </SidebarProvider>
    </aside>
  );
}

/**
 * A session's agents in its row, in place of the last thing said (Arun, 2026-10-24: "instead of the secondary text like the most
 * recent message maybe we add the agent status and stuff with their icons"): each agent's mark in a small disc ringed in its
 * state's colour (working blue, waiting amber, done green, stopped red, offline dashed), a little overlapped, then the one that
 * matters most in words. Each mark names its agent and state on hover.
 */
// "stopped" is a turn somebody stopped (it read "done" after Stop: 2026-10-28 QA); "failed" is one that ended on an error.
/** A crew state as the shared presence ring draws it (presence.tsx). */
// Stopped part way through its plan ("stopped at 3 of 5", Carry on waiting on you) reads as needs you, as the Work rail and bar
// say it: the amber ring and "?", and the row rises with Needs you (coordinator, 2026-10-29).
// Waiting on somebody else is the quiet dashed ring, never amber: amber is for the one it waits on (audit B-14).
const CREW_PRESENCE: Record<CrewState, Presence> = { needs: "needs", waiting: "queued", working: "working", failed: "error", limited: "limited", offline: "asleep", done: "idle", short: "needs", stopped: "idle", idle: "idle" };
/** A session whose agent stopped short of its plan, waiting on the person to carry it on, with nothing of it still running. */
const stoppedShort = (crew: Crew | null | undefined, working: unknown): boolean => !working && !!crew?.agents.some((x) => x.state === "short");


/** Every agent that stopped did so on its usage limit: waiting on the clock, never the red of an error. */
const onlyLimited = (a: Crew["agents"]) => a.some((x) => x.state === "limited") && !a.some((x) => x.state === "failed");

/**
 * A session's state as a small ring just after its name (Arun, 2026-11-03: "get rid of the agent icon to the left … add the
 * spinning circle ring thing to the right of the tab session title name"): the turning ring while its agents work, amber while
 * it waits on you, red when a run failed. A quiet session has none, so the ones at work stand out.
 */
/** An idle thread's quiet grey ring: never a check, silence isn't done. Its row and its parent's "N linked" count draw the same one. */
function IdleRing({ title = "Idle", label = true }: { title?: string; label?: boolean }) {
  return (
    <span className="state-ring sb-idle" {...(label ? { role: "img", "aria-label": "Idle", title } : { "aria-hidden": true })}>
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <circle cx="6" cy="6" r="4.375" />
      </svg>
    </span>
  );
}

function SessionRing({ state, crew, working, title, unread = false, stopped = false, quiet, idleRing = false }: { state: "needs" | "working" | "checking" | "idle"; crew: Crew | null; working: Working | null; title?: string | undefined; /** A sidebar row: an idle thread shows a grey ring in the ring's place rather than nothing. */ idleRing?: boolean; /** Its agents finished while you were elsewhere (unread.ts). */ unread?: boolean; /** What waits on you is a run that stopped on an error: the red ring, as everywhere a stop shows. */ stopped?: boolean; /** Its agents are working but haven't been heard from in a while: how long, for the dashed ring's tip. */ quiet?: string | undefined }) {
  const a = crew?.agents ?? [];
  // Working, but nothing heard for a while: a still, dashed ring in place of the turning one, so it doesn't pass for busy (Orca's
  // "unconfirmed", Arun 2026-11-03). Never a check: silence isn't done.
  if (state === "working" && quiet)
    return (
      <span className="state-ring sb-quiet" role="img" aria-label={`No update in ${quiet}`} title={`Working, but no update in ${quiet}`}>
        <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <circle cx="6" cy="6" r="4.6" strokeDasharray="2.2 1.9" />
        </svg>
      </span>
    );
  const pr: Presence | null = state === "needs" ? (stopped && !working ? "error" : "needs") : state === "working" ? "working" : state === "checking" ? "checking" : a.some((x) => x.state === "failed") ? "error" : a.some((x) => x.state === "needs" && x.you) ? "needs" : a.some((x) => x.state === "working") ? "working" : onlyLimited(a) ? "limited" : a.some((x) => x.state === "waiting") ? "queued" : null;
  // Finished: a green ring where the ring turned (Arun, 2026-11-03: "add something to show that it was finished"; 2026-11-04:
  // "also can they make this just a green ring instead"), the size and place of the other rings, lit while you haven't opened it
  // since, quieter once you have.
  if (!pr && (unread || a.some((x) => x.state === "done")))
    return (
      <DoneRing fresh={unread} />
    );
  // Idle, in the sidebar: a quiet grey ring, the finished ring's size and place, so every thread hangs off the tree by a ring (Arun,
  // 2026-11-24: "also add a grey circle or something for the idle chats too").
  if (!pr && idleRing) return <IdleRing title={title ?? "Idle"} />;
  return <StateRing state={pr} title={title} />;
}

/** A thread tab's ring (threads.tsx), worked out as its sidebar row's is (ChatRow), so a tab and its row never disagree. */
export function ThreadRing({ attention: a, sid, active }: { attention: AttentionState; sid: string; active: boolean }) {
  const now = useNow(30_000);
  const unread = useUnread().has(sid);
  const needs = a.items.find((i) => i.sid === sid) ?? null;
  const working = a.working.get(sid) ?? null;
  const crew = a.crews.get(sid) ?? null;
  // A linked thread its parent asks about (stopped short, checks failed) is amber here too, as its sidebar row is.
  const asked = !working && a.items.some((i) => i.about === sid);
  const checking = a.checking.get(sid);
  const state = needs || asked || (a.needSids.has(sid) && !working) ? "needs" : working ? "working" : checking ? "checking" : "idle";
  const quiet = working && !needs && crewQuiet(crew, now) && working.heardAt ? quietFor(working.heardAt, now) : undefined;
  return <SessionRing state={state} crew={crew} working={working} unread={unread && !active && state === "idle"} stopped={needs?.kind === "stopped"} quiet={quiet} title={needs ? `${needs.kind === "stopped" ? "" : "Needs you: "}${shortPaths(needs.detail ?? needs.text)}` : working ? workingTitle(working, crew) : checking ? checkingTitle(checking) : undefined} />;
}

/**
 * A working ring's hover, the same on a thread's tab and its sidebar row, and in the words the tab's line says (threads.tsx
 * workingStep): its agent's step under way, else where it is between steps. The tab's said the lane's "what" while its row said the step.
 */
export function workingTitle(working: { what: string }, crew: Crew | null | undefined): string {
  const step = workingStep(crew?.agents);
  return `Working now: ${step ? shortPaths(step) : working.what}`;
}

/** A working agent unheard for QUIET_AFTER_MS: said as quiet, never as working or done (step-words.ts). */
const isQuiet = (x: { state: CrewState; heardAt?: number }, now: number) => x.state === "working" && !!x.heardAt && now - x.heardAt > QUIET_AFTER_MS;
/** A session whose every working agent has gone quiet: its ring is the dashed one, and it sorts after those at work. */
export const crewQuiet = (crew: Crew | null | undefined, now: number): boolean => {
  const w = crew?.agents.filter((x) => x.state === "working") ?? [];
  return w.length > 0 && w.every((x) => isQuiet(x, now));
};

/**
 * The line under a session's name, the most telling thing first (Arun, 2026-11-03, after Orca's row line): who stopped and why,
 * who has gone quiet and for how long, what the one at work is doing this minute ("Codex · Editing Sidebar.tsx"), then how the
 * agents stand. Said agent first, so a line cut short keeps who and loses the detail. What needs you is the row's own line (ChatRow).
 */
export function CrewLine({ crew, now, lead }: { crew: Crew; now: number; /** What fills the line's left when the agents are all done or ready and their marks alone are on the right: what was last asked. */ lead?: ReactNode }) {
  const a = crew.agents;
  const short = (n: string, tool?: EngineTool) => agentWord(n.replace(/^[^']+'s /, ""), tool);
  const of = (st: CrewState) => a.filter((x) => x.state === st);
  const working = of("working").filter((x) => !isQuiet(x, now));
  const quiet = of("working").filter((x) => isQuiet(x, now));
  const failed = of("failed");
  // Stopped short of its plan, among several agents too: the row sits under Needs you, so its line says why, never "ready"
  // (Arun, 2026-10-29: "Yes, fix them"; "2 agents · ready" under Needs you).
  const early = of("short");
  const held = a.filter((x) => x.state === "needs" || x.state === "waiting");
  // Each agent's words are the one selector's (agent-state.ts), the same its tab, the feed and the status bar say: "Rio hit an
  // error · too many requests", "Rio · waiting on Ada" (audit B-19, B-35).
  const line = (x: Crew["agents"][number]) => agentLine(short(x.name, x.tool), { phase: x.state === "failed" ? "failed" : "ready", word: x.until ? `${x.word} until ${backAt(x.until)}` : x.word, needsYou: false, held: null, ...(x.plain ? { error: { plain: x.plain, raw: x.why ?? "" } } : {}) });
  const about = failed[0] ?? held[0] ?? working[0] ?? quiet[0] ?? (a.length === 1 ? a[0] : (early[0] ?? of("limited")[0])) ?? null;
  const words =
    failed.length ? line(failed[0]!)
    : held.length ? line(held[0]!)
    // Handed on to a crew mate: said in the row's own line while it works (Code and Crew, connected, 2026-11-13).
    : crew.handed && working.every((x) => crew.handedLanes?.includes(x.lane)) ? crew.handed
    : working.length > 1 ? "working"
    // Its step under way, else where it is between steps, in the words the reply and the side panel say (step-words.ts liveWords).
    : working.length ? `${short(working[0]!.name, working[0]!.tool)} · ${liveWords(working[0]!)}`
    : quiet.length ? `${short(quiet[0]!.name, quiet[0]!.tool)} · no update in ${quietFor(quiet[0]!.heardAt!, now)}`
    : a.every((x) => x.state === "offline") ? "Offline"
    : a.length === 1 || early.length || of("limited").length ? line(early[0] ?? of("limited")[0] ?? a[0]!)
    : null;
  // Several finished or ready, nothing more telling to say: no words, each one's coding tool at the line's right, under the time
  // (Arun, 2026-11-10: "instead of 3 agents done text can we have the coding tool icons on the right side and get rid of the
  // text"). What the words said is the marks' label.
  if (words === null) {
    const said = `${a.length} agents, ${a.some((x) => x.state === "done") ? "done" : "ready"}`;
    return (
      <span className="sb-crew sb-crew-end">
        {/* Not an empty left half (Arun, 2026-11-16: "need more details and info here there is empty space on the left"): what was
            last asked, else how they stand in words. */}
        <span className="sb-crew-lead truncate">{lead ?? `${a.length} agents · ${a.some((x) => x.state === "done") ? "done" : "ready"}`}</span>
        <CrewTools agents={a.map((x) => ({ key: x.lane, tool: x.tool, face: x.face }))} names={a.map((x) => short(x.name, x.tool))} label={`${said}: ${a.map((x) => short(x.name, x.tool)).join(", ")}`} />
      </span>
    );
  }
  // Several at work and nothing more telling than that: the word on the left and their marks at the line's right, under the time,
  // where the same row's marks sit once they finish and a teammate's row has them (TeamSessions.tsx), not at its left.
  const split = working.length > 1 && words === "working";
  return (
    <span className={`sb-crew${split ? " sb-crew-split" : ""}`}>
      {/* Several at work: each one's coding tool, small, in place of a count (Arun, 2026-11-03: "add the icons off the agents
          working instead of 3 working, make the icons small but visible"). */}
      {working.length > 1 && <CrewTools agents={working.map((x) => ({ key: x.lane, tool: x.tool, face: x.face }))} names={working.map((x) => short(x.name, x.tool))} label={`${working.length} working: ${working.map((x) => short(x.name, x.tool)).join(", ")}`} />}
      {/* The agent the line is about, in the face it wears everywhere (agent-face.ts): two of Friday's agents are told apart here too. */}
      {about && working.length <= 1 && <span className="sb-crew-mark" aria-hidden="true"><CrewMark x={about} /></span>}
      {/* The step under way shines as a reply's live line does (shine.tsx): working, said as working (spec 13). */}
      <Shine on={!failed.length && !held.length && working.length > 0} className={`truncate sb-crew-words${failed.length ? " failed" : held.some((x) => x.you) ? " needs" : held.length ? "" : working.length ? " working" : quiet.length ? " quiet" : early.some((x) => x.you) ? " needs" : ""}`}>{words}</Shine>
    </span>
  );
}

// ── head: where you are, search, and the one thing to start ─────────────────────────────────

function Head({ p }: { p: SidebarProps }) {
  const agents = p.view === "agents";
  let onNew: () => void = agents ? p.onNewAgent : () => p.onNew();
  let label = agents ? "New agent" : isLocal() ? "New thread" : "New session";
  let kbd = !agents;
  // On the Team tab (Teammates.tsx) the button adds a teammate.
  // With the rail (the open-source build), New session stays itself in the Crew too: New agent is the Agents section's +.
  const crewTab = useTeamTab()[0] && !isLocal();
  if (crewTab) [onNew, label, kbd] = [newTeammate, "New teammate", false];
  return (
    <div className="flex shrink-0 flex-col gap-2 px-1">
      {/* In the local edition this row is only the search button, which the desktop app moves into its header: there it goes. */}
      <div className={`flex items-center gap-1${isLocal() ? " sb-head-local" : ""}`}>
        {/* The workspace's name where the logo was (Arun, 2026-10-24: "get rid of logo and make the workspace/team name replace
            its place"): which team you're in is what this corner should say. */}
        <div className="panel-title brand flex min-w-0 flex-1 items-center gap-2">
        </div>
        {/* No Search button (Arun, 2026-10-30: "get rid of the search icon in the side bar too"): ⌘⇧F and ⌘K find everything. */}
        {/* In a browser there is no window bar with the sidebar's button: one here folds it, as ⌘B does (2026-10-27 audit: the
            keyboard was the only way). The desktop app's window bar has its own. */}
        {!window.fridayDesktop && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="dass-rail-btn sidebar-fold size-8" aria-label="Hide the sidebar" onClick={() => window.dispatchEvent(new Event("friday:fold-sidebar"))}>
                <Icon name="sidebar" size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              Hide the sidebar <span className="dass-kbd ml-2">{shortcut("⌘B")}</span>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {/* Code or Crew, in both editions the same switch (Arun, 2026-11-04: "add this for production btw"): in the desktop app it
          is in the window's bar (WindowNav), in a browser here. */}
      {!agents && !window.fridayDesktop && !isLocal() && <CodeCrewToggle className="in-sidebar" working={p.attention.working.keys()} needs={p.attention.needSids} />}
      {/* Which Friday this window is, this computer's or a host's, and a press to another (HostSwitcher.tsx, spec 15). */}
      {isLocal() && <HostSwitcher />}
      {/* Not in the Crew: its faces end with their own Add (Teammates.tsx, Sidebar B). */}
      {!crewTab && (
        <div className="sb-top">
          {/* New thread, with what narrows the list and the sessions board at its end. Search is the window bar's again, beside the
              sidebar's button (Arun, 2026-12-22: "move the search button thing back where it was in the header"). */}
          <div className="sb-new-row">
            <button type="button" onClick={onNew} className="sb-new">
              <PlusIcon aria-hidden="true" />
              <span>{label}</span>
              {/* ⌘N, the key that starts one: ⌘K opens the palette (the 2026-12-09 audit's fix 7). */}
              {kbd && <span className="dass-kbd">{shortcut("⌘N")}</span>}
            </button>
            {!agents && <ListFilter p={p} />}
            {!agents && isLocal() && p.onOpenSessionsBoard && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" className="sb-filter-btn sb-board-btn" aria-label="Sessions board" onClick={p.onOpenSessionsBoard}>
                    <Icon name="board" size={16} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Sessions board</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


const SB_FILTER_WORD: Record<SbFilter, string> = { all: "All", needs: "Needs you", working: "Working", unread: "Unread" };

/** The Code list's filter button (Head): its menu the four choices with their counts; lit, with the choice's count, while it narrows. */
function ListFilter({ p }: { p: SidebarProps }) {
  const filter = useSbFilter();
  const unread = useUnread();
  const sids = p.recents.filter((r) => !isTeamSid(r.sid)).map((r) => r.sid);
  const n = { all: sids.length, needs: sids.filter((x) => p.attention.needSids.has(x)).length, working: sids.filter((x) => p.attention.working.has(x)).length, unread: sids.filter((x) => unread.has(x)).length };
  const word = SB_FILTER_WORD;
  const on = filter !== "all";
  return (
    <MenuButton
      label={on ? `Showing ${word[filter]}. Change what the list shows` : "Filter the list"}
      className={`sb-filter-btn${on ? " on" : ""}`}
      width={200}
      end
      items={() => [
        { heading: "Show" },
        ...(["all", "needs", "working", "unread"] as const).map((k): MenuItem => ({ label: word[k], icon: ({ all: "list", needs: "hand", working: "zap", unread: "mail" } as const)[k], checked: filter === k, hint: String(n[k]), onSelect: () => setSbFilter(k) })),
      ]}
    >
      <ListFilterIcon aria-hidden="true" />
      {/* Its count while it narrows, never a 0: the button lit already says a filter is on (Arun, 2026-11-19). */}
      {on && n[filter] > 0 && <span className="sb-filter-n" data-kind={filter}>{n[filter]}</span>}
    </MenuButton>
  );
}

const NEEDS_CLOSED_KEY = "friday.sidebar.needsClosed";

// ── the foot: you, the theme, Settings ──────────────────────────────────────────────────────

/**
 * The places as a row of icons at the sidebar's foot, in place of their list under New session (Arun, 2026-10-24: "remove these
 * tab buttons and just a group of SVG icon buttons ... placed at the bottom of the side bar"): the sessions get the room. Each
 * says its name as a tip, the one you are on is raised, and what waits on you stays on it as a count.
 */
function PlaceIcons({ p }: { p: SidebarProps }) {
  const team = !!p.workspace && planLimits(planNow(p.workspace)).team;
  const requests = team ? (p.peopleRequests ?? 0) : 0;
  const [usageCard, setUsageCard] = useState(false);
  // What the Needs you page lists, put off ones left out, as it counts them (Attention.tsx useNeedsCount).
  const waiting = useNeedsCount(p.attention);
  const places: { icon: IconName; label: string; on: boolean; go: () => void; warm?: SidebarProps["view"]; count?: number; needs?: boolean }[] = [
    ...(p.onOpenNeeds ? [{ icon: "hand" as const, label: "Needs you", on: p.view === "needs", go: p.onOpenNeeds, warm: "needs" as const, count: waiting || undefined, needs: true }] : []),
    { icon: "board", label: "Agent Board", on: p.view === "board", go: p.onOpenBoard, warm: "board" },
    { icon: "gitPullRequest", label: "Code Review", on: p.view === "review", go: p.onOpenReview, warm: "review", count: p.reviewsWaiting, needs: true },
    ...(team ? [{ icon: "book" as const, label: "Team library", on: p.view === "library", go: p.onOpenLibrary, warm: "library" as const }] : []),
    { icon: "automations", label: "Automations", on: p.view === "automations" || p.view === "agents", go: p.onOpenAutomations, warm: "automations" },
    { icon: "cpu", label: "Models", on: p.view === "models", go: p.onOpenModels, warm: "models" },
    ...(team ? [{ icon: "users" as const, label: "People", on: p.view === "people", go: p.onOpenPeople, warm: "people" as const, count: requests || undefined, needs: requests > 0 }] : []),
  ];
  return (
    <nav className="sb-places" aria-label="Places">
      {places.map((x) => {
        const button = (
          <button type="button" className="sb-place" data-active={x.on || undefined} aria-current={x.on ? "page" : undefined} aria-label={x.count ? `${x.label}, ${x.count} waiting` : x.label} data-tour={x.label} onClick={x.go} onPointerEnter={() => x.warm && p.onWarm?.(x.warm)} onFocus={() => x.warm && p.onWarm?.(x.warm)}>
            <Icon name={x.icon} size={20} />
            {!!x.count && <span className={`sb-place-n${x.needs ? " needs" : ""}`}>{x.count > 99 ? "99+" : x.count}</span>}
          </button>
        );
        // Usage, with your coding tools' limits a short rest away: "how much have I got left?" needs no page. Not over the Usage page
        // itself, which says it all, and gone when the pointer leaves or the button is pressed (audit REST-10, Arun 2026-11-04).
        if (x.icon === "cpu" && !x.on)
          return (
            <HoverCard key={x.label} openDelay={500} closeDelay={150} open={usageCard} onOpenChange={setUsageCard}>
              <HoverCardTrigger asChild onClick={() => setUsageCard(false)}>
                {button}
              </HoverCardTrigger>
              {/* Five tools of two bars each ran past the top of the window: the card stays short and scrolls (Arun, 2026-10-25). */}
              <HoverCardContent side="top" align="center" className="usage-card w-80 p-3">
                <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Usage · your coding tools' limits</div>
                <CodingToolLimits identity={p.identityForApi} />
              </HoverCardContent>
            </HoverCard>
          );
        return (
          <Tooltip key={x.label}>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent side="top">{x.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}

/**
 * The open-source build's places as a rail down the sidebar's left edge, as the production build has them (Arun, 2026-11-11: "use
 * the side bar design i have in the production build for the open source build"): Sessions and Agents, the two lists you work in,
 * then Needs you, the Board, Automations and Code review, with Usage and Settings at its foot. One icon each, named on its tip
 * and to a screen reader, what waits on you as a count, the place you're on lit. It takes the Code and Crew switch's place and
 * the dock's at the foot.
 */
const sessionsWaiting = (a: SidebarProps["attention"]) => [...a.needSids].filter((sid) => !isTeamSid(sid)).length;
/** What else waits on you with no session row to count it (a workflow at its Your OK, a crew mate's ask, a Code chat's ask). */
const boardWaitsOf = (a: SidebarProps["attention"]) => a.needs.filter((n) => (!n.sid || isTeamSid(n.sid))).length;
/** The counts the rail shows of what waits on you: a new `attention` with the same counts doesn't draw it again. */
const railWaits = (a: SidebarProps["attention"]) => `${sessionsWaiting(a)}/${boardWaitsOf(a)}`;
/** What the rail shows, besides `p` (which reads the sidebar's props of now): it is drawn again when one of these changes. */
type RailShows = { view: SidebarProps["view"]; waits: string; identity: SidebarProps["identityForApi"]; reviewsWaiting: SidebarProps["reviewsWaiting"]; offers: string };
const OssRail = memo(OssRailView);
function OssRailView({ p }: { p: SidebarProps } & RailShows) {
  const [crew] = useTeamTab();
  const t = useTeam(p.identityForApi);
  const mates = t ? ownOf(t) : [];
  const mateNeeds = mates.filter((m) => m.status === "waiting").length;
  const agentsDot = useAgentsDot(mates, crew);
  const onPage = RAIL_PAGES.includes(p.view ?? "") && p.view !== "sessions-board";
  // A place's page is lit; else the list you are in, Sessions or Crew.
  // Crew always opens the Crew page; Sessions is the way Home from anywhere, a session too (Arun, 2026-12-09: "I need this product
  // to be so easy to use and navigate"; the audit's fix 4: from a session it did nothing, and New thread read as making something).
  const go = (place: "code" | "team") => {
    p.onNew();
    choosePlace(place);
  };
  const item = (o: { id: string; icon: IconName; label: string; on: boolean; go: () => void; n?: number | undefined; needs?: boolean; warm?: SidebarProps["view"]; tour?: string; /** A quiet dot where there is no count: something new since you looked. */ dot?: boolean }) => {
    const button = (
      <button
        type="button"
        className="oss-rail-btn"
        data-active={o.on || undefined}
        aria-current={o.on ? "page" : undefined}
        aria-label={o.n ? `${o.label}, ${o.n} ${o.needs ? "waiting on you" : "new"}` : o.dot ? `${o.label}, new` : o.label}
        data-tour={o.tour ?? o.label}
        onClick={o.go}
        onPointerEnter={() => o.warm && p.onWarm?.(o.warm)}
        onFocus={() => o.warm && p.onWarm?.(o.warm)}
      >
        {o.id === "agents" ? <CrewIcon seeds={mates.map((m) => m.look ?? m.name)} /> : <Icon name={o.icon} size={20} />}
        {!!o.n && <span className={`oss-rail-n${o.needs ? " needs" : ""}`} aria-hidden="true">{o.n > 9 ? "9+" : o.n}</span>}
        {/* Someone at work: a small dot that breathes in its corner (Arun, 2026-11-17: "add a little dot on the top right corner when
            an agent or room or whatever is working"; only here since "get rid of the working dot for the mascots", the list's faces
            showing it already); what waits on you, or just finished, comes first. */}
        {!o.n && (o.id === "agents" && mates.some((m) => m.status === "working") ? <span className="oss-rail-dot wk" aria-hidden="true" /> : o.dot && <span className="oss-rail-dot" aria-hidden="true" />)}
      </button>
    );
    return (
      <Tooltip key={o.id}>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent side="right">
          {o.label}
          {o.n ? <span className="ml-1 opacity-70">· {o.n}</span> : null}
        </TooltipContent>
      </Tooltip>
    );
  };
  // Your coding tools' limits, a twin ring each, in the Usage icon's place once any has a reading (gauge.tsx RailRing); pressed, the
  // Usage page, and the same card over them as over the Usage icon.
  const rings = useRailLimits(p.identityForApi);
  const onUsage = p.view === "models";
  // Each ring hovered shows that tool's own limits; pressed, the Usage page. Not over the Usage page itself.
  const [ringCard, setRingCard] = useState<string | null>(null);
  // And put away whenever the page changes, however it changed.
  useEffect(() => setRingCard(null), [p.view]);
  // Many tools, three rings at most (Arun, 2026-11-18: "add a design or something to handle alot of coding tool usage limits",
  // picking "Top 3 + more"): the ones nearest their limit first, red then yellow, the rest in the order they always come; the others
  // fold into one "+N" whose card lists every tool's limits. Four or more read as a column taller than the rail's own places.
  const top = (r: (typeof rings)[number]) => Math.max(r.outer, r.inner ?? 0);
  const ordered = rings
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (top(a.r) >= 90 ? 0 : top(a.r) >= 70 ? 1 : 2) - (top(b.r) >= 90 ? 0 : top(b.r) >= 70 ? 1 : 2) || Math.round(top(b.r) / 10) - Math.round(top(a.r) / 10) || a.i - b.i)
    .map((x) => x.r);
  const RAIL_RINGS = 3;
  const shownRings = ordered.length > RAIL_RINGS ? ordered.slice(0, RAIL_RINGS) : ordered;
  const foldedRings = ordered.slice(shownRings.length);
  const foldedHot = foldedRings.some((r) => top(r) >= 90) ? "hot" : foldedRings.some((r) => top(r) >= 70) ? "warm" : "";
  const moreRings =
    foldedRings.length > 0
      ? (() => {
          const label = `${foldedRings.length} more coding tool${foldedRings.length === 1 ? "" : "s"}: ${foldedRings.map((r) => r.label).join("; ")}`;
          const button = (
            <button type="button" className="oss-rail-btn oss-rail-more" aria-label={label} onClick={() => (setRingCard(null), p.onOpenUsage())} onPointerEnter={() => p.onWarm?.("models")} onFocus={() => p.onWarm?.("models")}>
              <span className="oss-rail-more-n">+{foldedRings.length}</span>
              {foldedHot && <i className={`oss-rail-more-dot ${foldedHot}`} aria-hidden="true" />}
            </button>
          );
          return onUsage ? (
            <span key="more">{button}</span>
          ) : (
            <HoverCard key="more" openDelay={300} closeDelay={120} open={ringCard === "*more"} onOpenChange={(o) => setRingCard(o ? "*more" : (c) => (c === "*more" ? null : c))}>
              <HoverCardTrigger asChild>{button}</HoverCardTrigger>
              <HoverCardContent side="right" align="end" className="usage-card rlc-card w-72 p-0">
                {/* The tools not on the rail, a row each (Arun, 2026-11-18: "this should just show the other tools not on the rails"):
                    its mark, the bar of its fullest limit, how much and which. */}
                <div className="rlc-head">
                  <b>More limits</b>
                  <span>
                    {foldedRings.length} tool{foldedRings.length === 1 ? "" : "s"}
                  </span>
                </div>
                <ul className="rlc-list">
                  {foldedRings.map((r) => {
                    // Its 5 hours and its week, each a bar of its own (Arun, 2026-11-18: "make sure it shws like the hourly and wkeely").
                    const wins = r.windows.length ? r.windows : [{ short: r.outerShort, used: top(r), resets: "" }];
                    return (
                      <li key={r.tool}>
                        <button type="button" className="rlc-row" onClick={() => (setRingCard(null), p.onOpenUsage())} title={r.label}>
                          <span className="rlc-tool">
                            <EngineMark tool={r.tool} size={14} />
                            <span className="rlc-name">{ENGINE_NAMES[r.tool]}</span>
                          </span>
                          {/* Stacked, one under the other (Arun, 2026-11-18: "stack it vertically not horinxtonally"). */}
                          {wins.map((w) => {
                            const tone = w.used >= 90 ? "hot" : w.used >= 70 ? "warm" : "";
                            return (
                              <span key={w.short} className="rlc-win" title={w.resets ? `${w.short === "5h" ? "5-hour" : w.short === "wk" ? "Weekly" : w.short}: ${Math.round(w.used)}% used · ${w.resets}` : undefined}>
                                <span className="rlc-win-name">{w.short}</span>
                                <span className="rlc-bar" aria-hidden="true">
                                  <i className={tone} style={{ width: `${Math.max(2, Math.min(100, w.used))}%` }} />
                                </span>
                                <span className={`rlc-n${tone ? ` ${tone}` : ""}`}>{Math.round(w.used)}%</span>
                              </span>
                            );
                          })}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button type="button" className="rlc-foot" onClick={() => (setRingCard(null), p.onOpenUsage())}>
                  Open Usage
                </button>
              </HoverCardContent>
            </HoverCard>
          );
        })()
      : null;
  const railRings = (
    <div className="oss-rail-rings">
      {shownRings.map((r) => {
        const button = (
          <button type="button" className="oss-rail-btn oss-rail-ring" aria-label={r.label} data-tour={r.tool === shownRings[0]!.tool ? "Usage" : undefined} onClick={() => (setRingCard(null), p.onOpenUsage())} onPointerEnter={() => p.onWarm?.("models")} onFocus={() => p.onWarm?.("models")}>
            <RailRing tool={r.tool} outer={r.outer} inner={r.inner} />
            {/* More than one account: how many, small at the ring's foot; the ring is the one new sessions use. */}
            {r.accounts > 1 && <span className="oss-rail-accts" aria-hidden="true">{r.accounts}</span>}
          </button>
        );
        return onUsage ? (
          <span key={r.tool}>{button}</span>
        ) : (
          <HoverCard key={r.tool} openDelay={300} closeDelay={120} open={ringCard === r.tool} onOpenChange={(o) => setRingCard(o ? r.tool : (c) => (c === r.tool ? null : c))}>
            <HoverCardTrigger asChild>{button}</HoverCardTrigger>
            <HoverCardContent side="right" align="end" className="usage-card w-72 p-3">
              {r.accounts > 1 ? <AccountGlance tool={r.tool} identity={p.identityForApi} /> : <CodingToolLimits identity={p.identityForApi} only={r.tool} />}
            </HoverCardContent>
          </HoverCard>
        );
      })}
      {moreRings}
    </div>
  );
  // Up and down move along the rail, as along any toolbar.
  const onKey = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const to = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length;
    all[to]?.focus();
  };
  // Each place the rail can hold: what it shows, and whether this window offers it (Deep Dive, MCP servers and Skills are the
  // open-source edition's).
  type Place = { id: RailPlace; icon: IconName; label: string; go: () => void; on: boolean; render: () => React.ReactNode };
  const all: Place[] = [];
  const add = (o: Omit<Place, "render" | "on"> & { on?: boolean; render?: () => React.ReactNode }) => all.push({ on: p.view === o.id, render: () => item({ id: o.id, icon: o.icon, label: o.label, on: p.view === o.id, go: o.go, warm: o.id as SidebarProps["view"] }), ...o } as Place);
  // What waits on you that no session row counts (a workflow at its Your OK, a crew mate's ask, a Code chat's ask) is answered on the
  // Sessions board, so Sessions counts it with the sessions' own asks (the bug sweep,
  // 2026-12-10).
  const boardWaits = boardWaitsOf(p.attention);
  add({ id: "sessions", icon: "chat", label: "Sessions", go: () => go("code"), on: !crew && !onPage, render: () => item({ id: "sessions", icon: "chat", label: "Sessions", on: !crew && !onPage, go: () => go("code"), n: sessionsWaiting(p.attention) + boardWaits || undefined, needs: true }) });
  // Crew, not Agents (Arun, 2026-12-09, the audit's second fix): "Agents" also named the window's mode and a Settings page.
  add({ id: "agents", icon: "agent", label: "Crew", go: () => go("team"), on: crew && !onPage, render: () => item({ id: "agents", icon: "agent", label: "Crew", tour: "Crew", on: crew && !onPage, go: () => go("team"), n: mateNeeds || undefined, needs: true, dot: agentsDot }) });
  add({ id: "automations", icon: "automations", label: "Automations", go: p.onOpenAutomations, on: p.view === "automations" || p.view === "agents", render: () => item({ id: "automations", icon: "automations", label: "Automations", on: p.view === "automations" || p.view === "agents", go: p.onOpenAutomations, warm: "automations" }) });
  add({ id: "review", icon: "gitPullRequest", label: "Code Review", go: p.onOpenReview, render: () => item({ id: "review", icon: "gitPullRequest", label: "Code Review", on: p.view === "review", go: p.onOpenReview, warm: "review", n: p.reviewsWaiting || undefined, needs: true }) });
  if (p.onOpenDesign) add({ id: "design", icon: "design", label: "Design", go: p.onOpenDesign });
  if (p.onOpenDeepDive) add({ id: "deepdive", icon: "puzzle", label: "Deep Dive", go: p.onOpenDeepDive });
  // MCP servers and Skills, one place with a tab each (Arun, 2026-11-20): lit on either.
  if (p.onOpenCustomize) {
    const open = p.onOpenCustomize;
    const here = p.view === "mcp" || p.view === "skills";
    // Named Plugins, as its page and ⌘K call it (it was Customize on the rail, Plugins on the page).
    add({ id: "customize", icon: "plugin", label: "Plugins", go: open, on: here, render: () => item({ id: "customize", icon: "plugin", label: "Plugins", on: here, go: open, warm: "mcp" }) });
  }
  // What your tools have left, the models on this computer and your API keys (Arun, 2026-12-22). A ring below opens its Usage tab.
  add({ id: "models", icon: "cpu", label: "Models", go: p.onOpenModels });
  const placeOf = (id: RailPlace) => all.find((x) => x.id === id);
  // Which sit on the rail and in what order: yours to choose (rail-layout.ts), in Customize rail from a right-click anywhere on the
  // rail; the ⋯ that held the rest is gone (Arun, 2026-11-21).
  const layout = useRailLayout();
  const offered = (id: RailPlace) => !!placeOf(id);
  const onRail = shownOf(layout, offered);
  const lineAt = onRail.slice(0, 3).includes("design") ? 3 : 2;
  const [customize, setCustomize] = useState<DOMRect | null>(null);
  const [railCtx, setRailCtx] = useState<{ x: number; y: number; id?: RailPlace } | null>(null);
  const navRef = useRef<HTMLElement>(null);
  /** Beside the rail, level with where it was asked for. */
  const openCustomize = (y: number) => {
    const r = navRef.current?.getBoundingClientRect();
    if (r) setCustomize(new DOMRect(r.left, Math.max(y - 20, 8), r.width - 10, 1));
  };
  const railMenu = (id?: RailPlace): MenuItem[] => {
    const place = id && placeOf(id);
    const at = id ? onRail.indexOf(id) : -1;
    return [
      ...(place
        ? ([
            { label: "Move up", icon: "arrowUp", disabled: at <= 0, onSelect: () => saveRail(moveInRail(readRail(), place.id, -1, offered)) },
            { label: "Move down", icon: "arrowDown", disabled: at < 0 || at >= onRail.length - 1, onSelect: () => saveRail(moveInRail(readRail(), place.id, 1, offered)) },
            place.id !== "sessions" && { label: "Hide from rail", icon: "eye", onSelect: () => saveRail(setShown(readRail(), place.id, false)) },
            { node: <i className="rail-menu-sep" />, height: 9 },
          ] as MenuItem[])
        : []),
      { label: "Customize rail", icon: "sidebar", onSelect: () => openCustomize(railCtx?.y ?? 120) },
      !isDefaultRail(layout) && { label: "Reset rail", icon: "refresh", onSelect: () => saveRail(null) },
    ];
  };
  return (
    <nav
      ref={navRef}
      className="oss-rail"
      aria-label="Places"
      onKeyDown={onKey}
      // Any press on the rail puts the usage cards away: one stayed open over Settings after its gear was pressed (Arun, 2026-12-09;
      // the audit's fix 15).
      onClickCapture={() => setRingCard(null)}
      onContextMenu={(e) => {
        e.preventDefault();
        const id = (e.target as HTMLElement).closest<HTMLElement>("[data-place]")?.dataset.place as RailPlace | undefined;
        setRailCtx({ x: e.clientX, y: e.clientY, ...(id ? { id } : {}) });
      }}
    >
      <div className="oss-rail-group">
        {/* One line after the first two places, as the rail always had it (Sessions and Crew, then the pages); Design, which sits
            between them by default, isn't counted. */}
        {onRail.map((s, i) => (
          <span key={s} className="oss-rail-place" data-place={s}>
            {i === lineAt && <span className="oss-rail-sep" aria-hidden="true" />}
            {placeOf(s)!.render()}
          </span>
        ))}
      </div>
      <div className="oss-rail-foot">
        <UpdateRailButton />
        {rings.length ? railRings : null}
        {item({ id: "settings", icon: "settings", label: "Settings", on: p.view === "settings", go: p.onOpenSettings })}
      </div>
      {railCtx && <ContextMenu at={railCtx} items={() => railMenu(railCtx.id)} onClose={() => setRailCtx(null)} />}
      {customize && (
        <Suspense fallback={null}>
          <RailCustomize places={all.map(({ id, icon, label }) => ({ id, icon, label }))} anchor={customize} onClose={() => setCustomize(null)} />
        </Suspense>
      )}
    </nav>
  );
}

const RailCustomize = lazy(() => import("./rail-customize.js").then((m) => ({ default: m.RailCustomize })));

/**
 * Three faces when the crew has fewer than three of its own, so the icon is always a group: violet in front, blue and sunflower
 * behind, pinned (teammate-look.ts "~c<n>"), the same shapes as before (Arun, 2026-12-05: "make this default like when there are
 * no agents like change the colors for the mascot here like purple blue yellow").
 */
const CREW_ICON_SEEDS = ["v2:rail-a~c1", "v2:rail-b~c3", "v2:rail-c~c8"];
/**
 * The Agents place's icon: three of the crew's faces in a small group, the first three of your own crew, made up from Friday's
 * when it has fewer (Arun, 2026-11-17: "use like the mascots like three of them grouped together as the button icon thing for the
 * agents button on the rail"). Two behind, one in front.
 */
function CrewIcon({ seeds }: { seeds: string[] }) {
  const three = [...seeds, ...CREW_ICON_SEEDS.filter((s) => !seeds.includes(s))].slice(0, 3);
  return (
    <span className="oss-rail-crew" aria-hidden="true">
      <span className="oss-rail-crew-l"><BlobFace seed={three[1]!} size={15} /></span>
      <span className="oss-rail-crew-r"><BlobFace seed={three[2]!} size={15} /></span>
      <span className="oss-rail-crew-f"><BlobFace seed={three[0]!} size={18} /></span>
    </span>
  );
}

/** Pages of their own, on the rail: none of them is the Sessions or the Agents list. */
export const RAIL_PAGES = ["needs", "board", "sessions-board", "deepdive", "design", "mcp", "skills", "review", "automations", "agents", "models", "settings"];

/**
 * The list beside the rail: the crew's own on the Agents side (CrewList), New session and your sessions on the other, with no
 * agents in it (Arun, 2026-11-11: "also no agents in the coding session side bar too").
 */
// Not drawn again while folded to the rail, where it is hidden: folding the sidebar drew the whole list again to put it away, and a
// place's own page (Settings, the Board) drew it on every change there. Opened, it is drawn once with everything as it is then.
const OssList = memo(function OssList({ p }: { p: SidebarProps; folded: boolean }) {
  const [crew] = useTeamTab();
  if (crew && !RAIL_PAGES.includes(p.view ?? "")) return <CrewList p={p} />;
  return (
    <div className="sb-list flex min-w-0 flex-1 flex-col gap-2">
      <Head p={p} />
      {p.view === "agents" ? <AgentsList p={p} /> : <SessionsList p={p} />}
      <ListNotices p={p} />
    </div>
  );
}, (_, now) => now.folded);

/**
 * The Agents side's list, as OpenBot and Oh My Hermes keep theirs (Arun, 2026-11-11: "for the crew side bar.... there should be no
 * new session button", "follow like the same similar design as like OMH and openbot"): Agents and a + for a new one, a search,
 * the rooms with their faces and last words, then every agent with its role in a word, when it last spoke and its latest line,
 * who needs you first. No sessions: they are the Sessions side's.
 */
/**
 * A crew mate or room at work, in the Agents list: the thinking dot grid the chat shows (Response.tsx Working), blue and turning,
 * in the row's bottom-right corner in place of the ring by its name (Arun, 2026-11-19: "make that the working state thing but blue
 * for the agents side bar and place it like in the bottom right of the tab session thing").
 */
// Loaded once something is at work, not with the first screen (test/client-bundle.test.ts).
const Orb = lazy(() => import("@/components/aicss/Orb").then((m) => ({ default: m.Orb })));
// The New team sheet, loaded when it opens (test/client-bundle.test.ts).
const NewTeamDialog = lazy(() => import("./crew-team-dialog.js").then((m) => ({ default: m.NewTeamDialog })));
function WorkingOrb({ who }: { who: string }) {
  return (
    <span className="crew-working-orb" title={`${who} is working`}>
      <Suspense fallback={null}>
        <Orb variant="S3" size={22} label={`${who} is working`} />
      </Suspense>
    </span>
  );
}

function CrewList({ p }: { p: SidebarProps }) {
  const t = useTeam(p.identityForApi);
  const focused = useFocusedAgent(t?.sid ?? "");
  const [q, setQ] = useState("");
  const [rooming, setRooming] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomView | null>(null);
  const [ask, confirmUI] = useConfirm();
  const [menuAt, setMenuAt] = useState<{ id: string; x: number; y: number } | null>(null);
  const [folders, saveFolders] = useCrewFolders(p.identityForApi);
  const [shut, flipShut] = useShutFolders();
  const [folderAt, setFolderAt] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  // A crew mate or room being dragged: while it is, a New group target shows at the foot, so it can go into a group not made yet.
  const [dragKey, setDragKey] = useState<string | null>(null);
  // The New team sheet: closed, open, or open with a crew mate already in it ("New team with Juno").
  const [teaming, setTeaming] = useState<false | { first?: string }>(false);
  useEffect(() => {
    const end = () => (setDragKey(null), setDropOn(null));
    addEventListener("dragend", end);
    addEventListener("drop", end);
    return () => (removeEventListener("dragend", end), removeEventListener("drop", end));
  }, []);
  // Pinned agents and how the list looks, kept in this browser (Arun, 2026-11-18: the clean Agents sidebar, "modern, easy to use").
  const [pins, setPins] = useCrewPins();
  const [view, setView] = useCrewView();
  if (!t) return <div className="sb-list oss-crew flex min-w-0 flex-1 flex-col" />;
  const has = (...words: (string | null | undefined)[]) => !q.trim() || words.some((w) => w?.toLowerCase().includes(q.trim().toLowerCase()));
  const rank = (s: string) => (s === "waiting" ? 0 : s === "stopped" ? 1 : s === "working" ? 2 : 3);
  const sorted = [...ownOf(t)].sort((a, b) => (view.sort === "name" ? a.name.localeCompare(b.name) : rank(a.status) - rank(b.status) || (b.lastAt ?? 0) - (a.lastAt ?? 0)));
  // Pinned ones sit as faces at the top, out of the list below; a search looks through all of them.
  const pinned = q.trim() ? [] : sorted.filter((m) => pins.has(m.id));
  // A pinned lead stays in its team too, crowned at its head (the org tree mockup); in one list it is only up top.
  const teamsShown = folders.folders.length > 0 && !view.flat;
  const mates = sorted.filter((m) => has(m.name, m.role) && (teamsShown || !pinned.includes(m)));
  const pin = (id: string, on: boolean) => {
    const next = new Set(pins);
    if (on) next.add(id);
    else next.delete(id);
    setPins(next);
  };
  type RoomRow = ReturnType<typeof roomNow> & { key: string; name: string; here: boolean; open: () => void };
  const roomRowOf = (r: RoomView): RoomRow => ({ ...roomNow(r, ownOf(t)), key: r.id, name: r.name, here: p.activeSid === r.sid, open: () => openRoom(r, p.onOpen) });
  const rooms: RoomRow[] = [
    // No default Crew room in the list (Arun, 2026-11-15: "get rid of this default crew room thing"): its session stays, as the
    // home of each crew mate's main chat, and is reached from a crew mate's crew work line.
    ...roomsOf(t).map(roomRowOf),
  ].filter((r) => has(r.name));
  /** What can be done to an agent, a room or the list, as its right-click and its ⋯ both offer it. */
  const itemsFor = (id: string): MenuItem[] => {
    if (id === "blank")
      return [
        { label: "New agent", icon: "agent", onSelect: newTeammate },
        { label: "New room for a project", icon: "users", onSelect: () => setRooming(true) },
        { label: "New team", icon: "users", onSelect: () => setTeaming({}) },
        { label: "All agents", icon: "user", onSelect: () => (p.onNew(), choosePlace("team")) },
      ];
    const move = moveItems(id, folders, saveFolders, ask);
    const m = id.startsWith("mate:") ? t.teammates.find((x) => `mate:${x.id}` === id) : null;
    const pinItem = m ? { label: pins.has(m.id) ? "Unpin" : "Pin as a lead", icon: "pin" as const, onSelect: () => pin(m.id, !pins.has(m.id)) } : null;
    if (m) {
      // Its team's lead, and a new team with it (Arun, 2026-11-28, the crew's teams).
      const team = folders.folders.find((f) => f.id === folders.place[id]);
      const teamItems: MenuItem[] = [
        team && team.lead !== id ? { label: `Make ${team.name}'s lead`, icon: "crown", onSelect: () => void saveFolders({ ...folders, folders: folders.folders.map((f) => (f.id === team.id ? { ...f, lead: id } : f)) }) } : null,
        { label: `New team with ${m.name}`, icon: "users", onSelect: () => setTeaming({ first: id }) },
      ];
      const own = mateItems({ identity: p.identityForApi, team: t, mate: m, ask });
      return [pinItem!, ...teamItems, ...own.slice(0, -1), ...move, own.at(-1)];
    }
    // A room's own (the Crew room has no other): open, edit, remove, with the folders between.
    const r = (t.rooms ?? []).find((x) => `room:${x.id}` === id);
    if (!r) return [{ label: "Open", icon: "users", onSelect: () => openTeammate(t, null, p.onOpen) }, ...move];
    const own = roomItems({ identity: p.identityForApi, room: r, ask, onOpen: () => openRoom(r, p.onOpen), onEdit: () => setEditingRoom(r), onRemoved: () => p.activeSid === r.sid && openTeammate(t, null, p.onOpen) });
    return [...own.slice(0, -1), ...move, own.at(-1)];
  };
  const onPage = !p.activeSid;
  return (
    <div
      className="sb-list oss-crew flex min-w-0 flex-1 flex-col"
      role="group"
      aria-label="Your crew"
      // A right-click anywhere on it, its empty space too, opens what can be made here (Arun, 2026-11-15: "ALLOW FOR RIGHT CLICK ON
      // THIS SIDE BAR!!!!! LIKE ANYWHERE ON IT LIKE THE EMPTY SPACE"). A row's or a group's own menu comes first; the search keeps
      // the system's, for paste.
      onContextMenu={(e) => {
        if (e.defaultPrevented || (e.target as HTMLElement).closest("input, textarea")) return;
        e.preventDefault();
        setMenuAt({ id: "blank", x: e.clientX, y: e.clientY });
      }}
    >
      <div className="oss-crew-head">
        <button type="button" className="oss-crew-title mr-auto" data-active={onPage || undefined} onClick={() => (p.onNew(), choosePlace("team"))} title="All your agents, what needs you and what finished today">
          Crew
        </button>
        {/* Teams or everyone in one list, in the head beside the ⋯ (Arun, 2026-11-28: "move this toggle thing to the header part
            next to the three dot button"), once there is a team. */}
        {folders.folders.length > 0 && (
          <div className="crew-seg in-head" role="radiogroup" aria-label="Show">
            <button type="button" role="radio" aria-checked={!view.flat} onClick={() => setView({ ...view, flat: false })}>
              Teams
            </button>
            <button type="button" role="radio" aria-checked={!!view.flat} onClick={() => setView({ ...view, flat: true })}>
              All
            </button>
          </div>
        )}
        {/* How the list looks: density, order, and unpinning every agent at once. */}
        {/* The app's own menu, as every other ⋯ in it (Arun, 2026-11-18: "follow my app design language and consistency"). */}
        <MenuButton
          className="oss-agents-add"
          label="View options"
          items={() => [
            { heading: "Density" },
            { label: "Cozy", icon: "list", sub: "Face, name and what it's on", checked: view.density === "cozy", onSelect: () => setView({ ...view, density: "cozy" }) },
            { label: "Compact", icon: "collapseAll", sub: "One line each, more in view", checked: view.density === "compact", onSelect: () => setView({ ...view, density: "compact" }) },
            { heading: "Sort" },
            { label: "Needs you first", icon: "hand", checked: view.sort === "attention", onSelect: () => setView({ ...view, sort: "attention" }) },
            { label: "By name", icon: "user", checked: view.sort === "name", onSelect: () => setView({ ...view, sort: "name" }) },
            pins.size > 0 && { heading: "Pinned" },
            pins.size > 0 && { label: "Unpin all", icon: "pin", onSelect: () => setPins(new Set()) },
          ]}
        />
        {/* One + for both, a new agent or a new room (Arun, 2026-11-14: "link up the rooms plus button like remove it and add its
            function to the agents plus button at the top"). */}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button type="button" className="oss-agents-add" aria-label="New agent, room or team">
                  <PlusIcon aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="right">New agent, room or team</TooltipContent>
          </Tooltip>
          <DropdownMenuContent side="bottom" align="end" className="w-52">
            <DropdownMenuItem onSelect={newTeammate}>
              <Icon name="agent" size={14} /> New agent
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setRooming(true)}>
              <Icon name="users" size={14} /> New room for a project
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTeaming({})}>
              <Icon name="users" size={14} /> New team
            </DropdownMenuItem>
            {/* No sharing of crews (Arun, 2026-11-28: "get rid of all of the sharing stuff like agents, crews sessions etc"). */}
          </DropdownMenuContent>
        </DropdownMenu>
        {/* In a browser, the sidebar's own fold, as the Sessions side has it; the desktop app's window bar has its own. */}
        {!window.fridayDesktop && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="dass-rail-btn sidebar-fold size-8" aria-label="Hide the sidebar" onClick={() => window.dispatchEvent(new Event("friday:fold-sidebar"))}>
                <Icon name="sidebar" size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              Hide the sidebar <span className="dass-kbd ml-2">{shortcut("⌘B")}</span>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <label className="oss-crew-search">
        <SearchIcon aria-hidden="true" />
        <input type="search" placeholder="Search" aria-label="Search agents and rooms" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQ("")} />
      </label>
      {/* Pinned agents as leads: a tile each, three across, that glows from its foot with what it is doing, blue at work and amber
          when it needs you (the kit's Gradient Floor; Arun, 2026-11-28, the crew sidebar's org tree). No ring round a face. */}
      {pinned.length > 0 && (
        <div className="crew-leads" role="list" aria-label="Leads">
          {pinned.map((m) => {
            const st = rowState(m, mateStatus(m));
            const on = p.activeSid === t.sid && focused === m.lane;
            return (
              <div key={m.id} role="listitem" className="crew-lead" data-s={m.status} data-active={on || undefined}>
                <button
                  type="button"
                  className="crew-lead-btn"
                  title={st.line ? `${m.name}: ${st.line}` : m.name}
                  aria-label={`${m.name}, ${st.word}`}
                  onClick={() => openTeammate(t, m.lane, p.onOpen)}
                  onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), setMenuAt({ id: `mate:${m.id}`, x: e.clientX, y: e.clientY }))}
                >
                  <Face seed={m.look ?? m.name} size={32} status={m.status} lead />
                  <span className="crew-lead-name">{m.name}</span>
                </button>
                {m.status === "waiting" && <span className="crew-lead-ask" aria-hidden="true" />}
                {m.status === "working" && <WorkingOrb who={m.name} />}
                <button type="button" className="crew-lead-unpin" aria-label={`Unpin ${m.name}`} onClick={() => pin(m.id, false)}>
                  <Icon name="pin" size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className={`oss-crew-scroll${view.density === "compact" ? " compact" : ""}`}>
        {(() => {
          // Each crew mate and room as its row, carried by a drag onto a folder and opened from a right-click.
          // Its own row dims while it is carried (sidebar-drag.ts); the New group target comes a moment after, never mid-dragstart.
          const dragOf = (key: string) => ({
            draggable: true,
            onDragStart: (e: DragEvent<HTMLElement>) => {
              e.dataTransfer.setData(CREW_DRAG, key);
              e.dataTransfer.effectAllowed = "move";
              markDragging(e.currentTarget);
              setTimeout(() => setDragKey(key), 0);
            },
          });
          const roomRow = (r: (typeof rooms)[number]) => (
            <div key={r.key} className="oss-crew-item" {...dragOf(`room:${r.key}`)} onContextMenu={(e) => (e.preventDefault(), setMenuAt({ id: `room:${r.key}`, x: e.clientX, y: e.clientY }))}>
              <button type="button" className="oss-crew-row" data-active={r.here || undefined} onClick={r.open}>
                <RoomFaces seeds={r.seeds} size={view.density === "compact" ? 26 : 34} states={r.states} />
                <span className="oss-crew-text">
                  <span className="oss-crew-top">
                    <b>{r.name}</b>
                    {r.ring && r.ring !== "working" && <MateRing status={r.ring} title={r.state?.word} />}
                    {/* No time on the crew's rows (the org tree mockup, Arun 2026-11-28). */}
                    {r.state ? (
                      <span className="oss-crew-state" data-tone={r.state.tone}>
                        {r.state.word}
                      </span>
                    ) : null}
                  </span>
                  {/* A room's last words as plain text: the lead's Markdown ("**Notes**", `code`, its lists) as words on one line. */}
                  <span className={`oss-crew-line${r.state ? ` s-${r.state.tone}` : ""}`}>{plainLine(r.line)}</span>
                </span>
              </button>
              {r.ring === "working" && <WorkingOrb who={r.name} />}
            </div>
          );
          const mateRow = (m: (typeof mates)[number], teamLead = false) => {
            // One line (Arun, 2026-11-28, the org tree): its face with its coding tool on its corner, its name, and only what matters
            // after it: the question when it needs you (amber), the step under way (shining), a failure (red). At rest, its name alone.
            const st = rowState(m, mateStatus(m));
            const tone = m.status === "waiting" ? "amber" : m.status === "working" ? "live" : m.status === "stopped" ? "red" : null;
            const on = pins.has(m.id);
            return (
              <div key={m.id} className="oss-crew-item crew-mate crew-tree-row" data-lead={teamLead || undefined} {...dragOf(`mate:${m.id}`)} onContextMenu={(e) => (e.preventDefault(), setMenuAt({ id: `mate:${m.id}`, x: e.clientX, y: e.clientY }))}>
                <button type="button" className="oss-crew-row" data-active={(p.activeSid === t.sid && focused === m.lane) || undefined} onClick={() => openTeammate(t, m.lane, p.onOpen)} aria-label={`${m.name}: ${st.word}${st.line ? `, ${st.line}` : ""}`}>
                  <span className="crew-face">
                    <Face seed={m.look ?? m.name} size={view.density === "compact" ? 22 : 26} status={m.status} lead={teamLead || t.lead === m.lane} />
                    <span className="crew-face-tool" aria-hidden="true">
                      {m.tool === "friday" ? <FridayMark size={9} /> : <EngineMark tool={m.tool} size={9} />}
                    </span>
                  </span>
                  <span className="crew-one">
                    <b>{m.name}</b>
                    {/* What it is, always beside its name (Arun, 2026-11-30: "i need to show the roles or these crew mates like assistant, engineer etc"). */}
                    {roleWord(m.role ?? "") && <span className="crew-one-role">{roleWord(m.role ?? "")}</span>}
                    {/* Browsing now, on its screen (MateScreen.tsx): a quiet dot, no pop-up. */}
                    <ScreenDot mine={(l) => mateOn(l)?.id === m.id} />
                    {/* After its name: the step under way, "Needs you", a failure, or its last words with an unread dot (MateLast.tsx). */}
                    {view.density !== "compact" && <MateLast m={m} tone={tone} line={st.line} active={p.activeSid === t.sid && focused === m.lane} />}
                  </span>
                </button>
                {m.status === "working" && <WorkingOrb who={m.name} />}
                <span className="crew-acts">
                  <button type="button" className="icon-btn tiny sb-row-pin" aria-label={on ? `Unpin ${m.name}` : `Pin ${m.name} as a lead`} title={on ? "Unpin" : "Pin as a lead"} onClick={() => pin(m.id, !on)}>
                    <Icon name="pin" size={13} />
                  </button>
                  <MenuButton label={`Actions for ${m.name}`} items={() => itemsFor(`mate:${m.id}`)} />
                </span>
              </div>
            );
          };
          // While one is carried, a target at the foot that makes a new group with it in (askNewFolder), so dragging is the way to
          // make groups too, not only to fill them.
          const newGroup = dragKey && (
            <div
              className="oss-drop-new"
              data-drop={dropOn === "__new" || undefined}
              onDragOver={(e) => e.dataTransfer.types.includes(CREW_DRAG) && (e.preventDefault(), (e.dataTransfer.dropEffect = "move"), dropOn !== "__new" && setDropOn("__new"))}
              onDragLeave={(e) => leftFor(e) && setDropOn((d) => (d === "__new" ? null : d))}
              onDrop={(e) => {
                e.preventDefault();
                const item = e.dataTransfer.getData(CREW_DRAG);
                setDropOn(null);
                setDragKey(null);
                if (item) askNewFolder(ask, folders, saveFolders, item);
              }}
            >
              <Icon name="plus" size={13} />
              <span>New team</span>
            </div>
          );
          // No folders yet: rooms, then the crew, as before.
          if (!folders.folders.length || (view.flat && !q.trim()))
            return (
              <>
                {rooms.length > 0 && (
                  <div className="oss-crew-label">
                    <span>Chats</span>
                  </div>
                )}
                {rooms.map(roomRow)}
                <div className="oss-crew-label">
                  <span>Mates</span>
                  <MovingCount className="oss-crew-count" n={ownOf(t).length} />
                </div>
                {mates.map((m) => mateRow(m))}
                {newGroup}
              </>
            );
          // Project folders (Arun, 2026-11-15: "placing agents and like crew rooms into prodject folders too... like categories"):
          // each folds, takes what is dropped on it and opens its own menu from a right-click; what is in none comes last.
          const where = (key: string) => (folders.folders.some((f) => f.id === folders.place[key]) ? folders.place[key]! : null);
          const group = (id: string | null, name: string) => {
            const rs = rooms.filter((r) => where(`room:${r.key}`) === id);
            const team = id ? folders.folders.find((f) => f.id === id) : undefined;
            // Its lead first, crowned; the rest as the list sorts them.
            const ms = mates.filter((m) => where(`mate:${m.id}`) === id).sort((a, b) => Number(team?.lead === `mate:${b.id}`) - Number(team?.lead === `mate:${a.id}`));
            if (q.trim() && !rs.length && !ms.length) return null;
            const key = id ?? "none";
            const open = !shut.has(key);
            // The whole group takes a drop, its rows as much as its name, and a folded one opens once the drag rests on it
            // (sidebar-drag.ts): only the name line took one, a thin strip to hit (Arun, 2026-11-19: "much more smoother and easier").
            return (
              <div
                key={key}
                className="oss-folder"
                data-drop={dropOn === key || undefined}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(CREW_DRAG)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dropOn !== key) setDropOn(key);
                  springHover(`crew:${key}`, !open, () => flipShut(key));
                }}
                onDragLeave={(e) => leftFor(e) && (setDropOn((d) => (d === key ? null : d)), springCancel(`crew:${key}`))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropOn(null);
                  springCancel();
                  const item = e.dataTransfer.getData(CREW_DRAG);
                  if (!item) return;
                  const place = { ...folders.place };
                  if (id) place[item] = id;
                  else delete place[item];
                  void saveFolders({ ...folders, place });
                }}
              >
                {id ? (
                  // A team's head (Arun, 2026-11-28): its mark in its colour, its name, and how it stands at the right: Needs you when
                  // one in it asks, the blue dots and how many work, else, folded, its faces.
                  <button
                    type="button"
                    className="oss-folder-head crew-team-head"
                    aria-expanded={open}
                    onClick={() => flipShut(key)}
                    onContextMenu={(e) => (e.preventDefault(), setFolderAt({ id, x: e.clientX, y: e.clientY }))}
                  >
                    <Icon name="chevronRight" size={12} className={`oss-folder-chev sb-fold-chev${open ? " rotate-90" : ""}`} />
                    <TeamMark name={name} color={colorOf(folders, id)} />
                    <span className="oss-folder-name">{name}</span>
                    <span className="oss-folder-gap" />
                    {(() => {
                      const asks = ms.filter((m) => m.status === "waiting").length;
                      const busy = ms.filter((m) => m.status === "working").length;
                      if (asks) return <span className="crew-team-chip s-amber">Needs you</span>;
                      if (busy)
                        return (
                          <span className="crew-team-busy">
                            <WorkingOrb who={`${busy} in ${name}`} />
                            <MovingCount className="oss-crew-count" n={busy} />
                          </span>
                        );
                      if (!open && ms.length) return <RoomFaces seeds={ms.slice(0, 3).map((m) => m.look ?? m.name)} size={20} />;
                      return <MovingCount className="oss-crew-count" n={rs.length + ms.length} />;
                    })()}
                  </button>
                ) : (
                  <button type="button" className="oss-folder-head" aria-expanded={open} onClick={() => flipShut(key)}>
                    <span className="oss-folder-name">{name}</span>
                    <Icon name="chevronRight" size={12} className={`oss-folder-chev sb-fold-chev${open ? " rotate-90" : ""}`} />
                    <span className="oss-folder-gap" />
                    <MovingCount className="oss-crew-count" n={rs.length + ms.length} />
                  </button>
                )}
                {/* Folds as a project's card does (sidebar-fold.tsx); a team's rows hang off a line in its colour. */}
                <Fold open={open}>
                  <div className={`oss-folder-body${id ? " crew-tree" : ""}`} {...(id ? { "data-color": colorOf(folders, id) } : {})}>
                    {ms.map((m) => mateRow(m, !!team && team.lead === `mate:${m.id}`))}
                    {rs.map(roomRow)}
                  </div>
                </Fold>
              </div>
            );
          };
          return (
            <>
              {folders.folders.map((f) => group(f.id, f.name))}
              {group(null, "No team")}
              {newGroup}
            </>
          );
        })()}
        {q.trim() && !mates.length && !rooms.length && <p className="oss-crew-none">Nothing called “{q.trim()}”.</p>}
        {!q.trim() && !mates.length && (
          <button type="button" className="oss-agent oss-agent-first" onClick={() => (choosePlace("team"), p.onNew())}>
            <span className="oss-agent-plus" aria-hidden="true">
              <PlusIcon />
            </span>
            <span className="oss-agent-text">
              <span className="oss-agent-name">Make your first agent</span>
              <span className="oss-agent-line">A coworker with its own memory</span>
            </span>
          </button>
        )}
      </div>
      {rooming && p.identityForApi && <RoomDialog identity={p.identityForApi} team={t} editing={null} onClose={() => setRooming(false)} onMade={(r) => openRoom(r, p.onOpen)} />}
      {editingRoom && <RoomDialog identity={p.identityForApi} team={t} editing={editingRoom} onClose={() => setEditingRoom(null)} onMade={() => setEditingRoom(null)} />}
      {menuAt && (
        <ContextMenu
          at={menuAt}
          items={() => itemsFor(menuAt.id)}
          onClose={() => setMenuAt(null)}
        />
      )}
      {folderAt && <ContextMenu at={folderAt} items={() => folderItems(folderAt.id, folders, saveFolders, ask)} onClose={() => setFolderAt(null)} />}
      {teaming && (
        <Suspense fallback={null}>
          <NewTeamDialog folders={folders} mates={ownOf(t)} {...(teaming.first ? { first: teaming.first } : {})} onSave={saveFolders} onClose={() => setTeaming(false)} />
        </Suspense>
      )}
      {confirmUI}
    </div>
  );
}

/**
 * The Agents icon's dot (Arun, 2026-11-13: "add a notification dot or whatever for the agent tab too"): one that needs you is the
 * count beside it already; this is the quiet dot while one finished something since you last looked at the Agents side.
 */
/** The agents pinned to the top of the Agents side, by id, kept in this browser. */
const CREW_PINS = "friday.crew.pins";
function useCrewPins(): [Set<string>, (s: Set<string>) => void] {
  const [pins, set] = useState<Set<string>>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(CREW_PINS) ?? "[]") as unknown;
      return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    } catch {
      return new Set();
    }
  });
  const save = (s: Set<string>) => {
    set(s);
    try {
      localStorage.setItem(CREW_PINS, JSON.stringify([...s]));
    } catch {
      // Private mode: pinned for now only.
    }
  };
  return [pins, save];
}
/** How the Agents side's list looks: Cozy or Compact, who needs you first or by name. */
type CrewView = { density: "cozy" | "compact"; sort: "attention" | "name"; /** Everyone in one list, teams aside. */ flat?: boolean };
const CREW_VIEW = "friday.crew.view";
function useCrewView(): [CrewView, (v: CrewView) => void] {
  const [v, set] = useState<CrewView>(() => {
    try {
      const got = JSON.parse(localStorage.getItem(CREW_VIEW) ?? "{}") as Partial<CrewView>;
      return { density: got.density === "compact" ? "compact" : "cozy", sort: got.sort === "name" ? "name" : "attention", flat: got.flat === true };
    } catch {
      return { density: "cozy", sort: "attention" };
    }
  });
  const save = (n: CrewView) => {
    set(n);
    try {
      localStorage.setItem(CREW_VIEW, JSON.stringify(n));
    } catch {
      // Private mode: for now only.
    }
  };
  return [v, save];
}

const AGENTS_SEEN = "friday.agents.seen";
function useAgentsDot(mates: { status: string; halted?: true; line?: string | null; lastAt?: number }[], looking: boolean): boolean {
  const seen = (() => {
    try {
      return Number(localStorage.getItem(AGENTS_SEEN)) || 0;
    } catch {
      return 0;
    }
  })();
  // Seen again as each new finish comes in while you look.
  const latest = Math.max(0, ...mates.map((m) => m.lastAt ?? 0));
  useEffect(() => {
    if (!looking) return;
    try {
      localStorage.setItem(AGENTS_SEEN, String(Date.now()));
    } catch {
      // A mark only: the dot comes back once, nothing more.
    }
  }, [looking, latest]);
  if (looking) return false;
  return mates.some((m) => m.status === "idle" && !m.halted && !!m.line && (m.lastAt ?? 0) > seen);
}

/** With the rail, the foot's notices sit at the list's foot: the usage question once, then the word about Friday Team. */
function ListNotices({ p }: { p: SidebarProps }) {
  const usageNoticeUp = noticeDue(useUsageSharing());
  // No Friday Team tile under the list (Arun, 2026-12-09: "I need this product to be so easy to use and navigate"; the audit's fix
  // 15, quiet the first hour): the open-source edition's sidebar is your sessions. Friday Team is in Settings › About.
  return usageNoticeUp ? <div className="sb-list-foot"><UsageNotice /></div> : null;
}

function Foot({ p }: { p: SidebarProps }) {
  const [look, setLook] = useState(currentLook);
  // Whatever changes the look (Settings, the system going dark at night, another window) changes this button too: it read the
  // look once, and offered "Switch to dark" over a dark page after Settings changed it (2026-10-27 audit).
  useEffect(() => {
    const mo = new MutationObserver(() => setLook(currentLook()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  const nextLook = look === "light" ? "dark" : "light";
  // Light or dark here is Friday's own, as in Settings: a colour theme on (Dracula, one of yours) comes off, or the button only
  // flipped the class under it and left a mix nobody could read (2026-10-27 audit).
  const switchLook = () => {
    if (readTheme()) applyTheme(null);
    chooseTheme(nextLook);
    setLook(currentLook());
  };
  const usageNoticeUp = noticeDue(useUsageSharing());
  const w = p.workspace;
  // The local edition has no plan: it is yours, on this computer.
  const plan = w?.limits?.name ?? (isLocal() ? "Local" : "Free");
  return (
    // Its line runs the sidebar's full width, edge to edge, level with the page's footer line beside it.
    <div className="dass-foot -mx-[10px] mt-auto flex shrink-0 flex-col justify-center gap-1 border-t border-sidebar-border px-[14px]">
      {/* The usage notice, once, takes the tip's place in the foot until it is answered. */}
      {/* The word about Friday Team once someone has used Friday a while, not in their first minutes (2026-11-01, the first run). */}
      {isLocal() && usageNoticeUp && <UsageNotice />}
      {/* One card at the foot (Arun, 2026-10-26: "integrate the profile thing, light and dark mode and settings button into the
          card where the agent board, code review and usage buttons are"): the places on top, who you are and the app's own
          controls under them. */}
      {/* One row (Arun, 2026-10-26: "in a row together, the profile thing can just be the circle"): you, as your avatar, then
          the places, then the theme and settings. Your name and plan are in the menu the avatar opens. */}
      <div className="sb-dock sb-tray">
        {/* No account on your own computer, so no avatar and its menu (Arun, 2026-10-26: "get rid of the profile button"). */}
        <PlaceIcons p={p} />
        <UpdateRailButton />
        {/* In the open-source edition, with no profile menu, Settings stays in the dock, alone at its right end, apart from the
            places. No light and dark button beside it (Arun, 2026-11-03: "rework the bottom of the side bar with all of the
            buttons... we need to work with space too"): Settings and ⌘K have it. The hosted service has both in the menu. */}
        {isLocal() && <span className="sb-tray-sep" aria-hidden="true" />}
        {/* Send feedback lives in Settings › About, not here (Arun, 2026-11-01: "add the send feed back button out of the side bar
            and into the settings page... for open source"). */}
        {isLocal() && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="dass-rail-btn sb-dock-settings size-8" data-active={p.view === "settings"} aria-label="Settings" onClick={p.onOpenSettings}>
                <Icon name="settings" size={19} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">Settings</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/** What deleting a session does, truly, in the session's own terms (w3 P2-6). */
let deleteBody = (_r: RecentSession): string => "It's deleted for everyone in it, with its history and files. This can't be undone.";
deleteBody = (r) =>
  isWorkSid(r.sid)
    ? `Its chat and history go, for everyone in it. ${r.repos?.[0]?.name ? `Its folder, ${r.repos[0].name},` : "Its folder"} stays on your computer with everything the agents saved in it. This can't be undone.`
    : "It's deleted for everyone in it, with its history and files. This can't be undone.";

// ── a group of the list: a label that folds it, an action, and its rows ─────────────────────

function Group({ fold, label, open: held = true, onToggle, count, status, action, actionsShown = false, drag, onMenu, children, className = "" }: { /** Its buttons always in sight, beside its count rather than in its place. */ actionsShown?: boolean; /** The list's group it is (sidebar-fold.tsx): it folds on its own, drawing nothing else. */ fold?: string; label: ReactNode; open?: boolean; onToggle?: () => void; count?: number; /** How it stands, beside its count while it is folded. */ status?: ReactNode; /** Its buttons, in its count's place under the pointer. */ action?: ReactNode; drag?: Partial<React.HTMLAttributes<HTMLDivElement>>; /** Right-click on its head. */ onMenu?: (e: ReactMouseEvent) => void; children: ReactNode; className?: string }) {
  const body = useId();
  const listOpen = useGroupOpen(fold ?? "");
  const open = fold ? listOpen : held;
  return (
    <SidebarGroup className={`sb-tray p-0 ${className}`} data-folded={!open || undefined}>
      <Collapsible open={open} onOpenChange={fold ? () => flipGroup(fold) : onToggle}>
        <div className={`group/label relative flex items-center${action && !actionsShown ? " sb-has-acts" : ""}`} {...drag} onContextMenu={onMenu}>
          <SidebarGroupLabel asChild className="sb-head">
            <CollapsibleTrigger aria-controls={body}>
              {label}
              {/* The fold's chevron just after the name (Arun, 2026-11-18: "move the chevron to the right of the text"), and the count
                  at the row's right end, after how it stands (Arun, 2026-11-19: "move the numbers ... on the right of section too"). */}
              <ChevronRightIcon className={`sb-fold-chev ${open ? "rotate-90" : ""}`} />
              <span className="sb-head-end">
                {!open && status}
                {!!count && <span className="sb-group-count">{count}</span>}
              </span>
            </CollapsibleTrigger>
          </SidebarGroupLabel>
          {action && <span className={`sb-head-acts${actionsShown ? " sb-head-acts-on" : ""}`}>{action}</span>}
        </div>
        <Fold open={open} id={body}>
          <SidebarGroupContent className="sb-rows">{children}</SidebarGroupContent>
        </Fold>
      </Collapsible>
    </SidebarGroup>
  );
}

/** A thread's row, `kid` when it is one of the linked threads under its parent's. */
type RowOf = (r: RecentSession, kid?: boolean) => ReactNode;
/** The threads a group counts: not the linked ones, filed under their parent. */
const tops = (rows: readonly RecentSession[]) => rows.filter((r) => !(r.parent && rows.some((x) => x.sid === r.parent)));

/**
 * A card's threads: five, then "Show N more", which opens the rest in place (Arun, 2026-11-27, the approved mock). The open thread is
 * never hidden behind it.
 */
function CardRows({ rows: all, row: one, active, stand }: { rows: readonly RecentSession[]; row: RowOf; active: string | null; /** Where each stands: a parent's linked threads stay open while one works or waits on you, and their control counts them. */ stand?: (sid: string) => Stand }) {
  const [more, setMore] = useState<boolean | null>(null);
  const { top: rows, row } = nested(all, one, active, stand);
  // The computer a thread runs on is said on its own row (sb-on-machine), so a card's threads stay in one list.
  const cut = rows.length > 6 ? 5 : rows.length;
  const rest = rows.slice(cut);
  const open = more ?? rest.some((r) => r.sid === active || all.some((k) => k.parent === r.sid && k.sid === active));
  return (
    <>
      {rows.slice(0, cut).map(row)}
      {rest.length > 0 && (
        <>
          <Fold open={open}>
            <div className="sb-rows sb-more-rows">{rest.map(row)}</div>
          </Fold>
          <button type="button" className="sb-more" aria-expanded={open} onClick={() => setMore(!open)}>
            {open ? "Show fewer" : `Show ${rest.length} more`}
            <ChevronRightIcon className={`sb-fold-chev ${open ? "-rotate-90" : "rotate-90"}`} />
          </button>
        </>
      )}
    </>
  );
}

/**
 * Linked threads filed under their parent (spec 31 phase 3; T3's thread groups): a parent's row with its linked threads nested under it,
 * one status each, folded to one line when none is working or waiting on you. Only where the parent is in the same list.
 */
function nested(rows: readonly RecentSession[], row: RowOf, active: string | null, stand?: (sid: string) => Stand): { top: RecentSession[]; row: (r: RecentSession) => ReactNode } {
  const here = new Set(rows.map((r) => r.sid));
  const kids = new Map<string, RecentSession[]>();
  for (const r of rows) if (r.parent && here.has(r.parent)) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r]);
  for (const r of rows) if (r.planned?.length && !kids.has(r.sid)) kids.set(r.sid, []);
  // Every row the same element, with linked threads or without: a parent whose last linked thread was closed used to turn from a
  // Fragment into its bare row, so React built the row again and the card jumped (Arun, 2026-12-15: "it keeps like resizing the
  // project groups" as threads were closed).
  return {
    top: rows.filter((r) => !(r.parent && here.has(r.parent))),
    row: (r) => {
      const k = kids.get(r.sid);
      return (
        <Fragment key={r.sid}>
          {row(r)}
          {k && <LinkedKids kids={k} planned={r.planned ?? []} row={row} active={active} stand={stand} />}
        </Fragment>
      );
    },
  };
}

type Stand = "needs" | "failed" | "working" | "done" | "idle";
/**
 * A parent's linked threads (Orca's agents under their worktree): one line each, a step in under the parent's title, no tree line.
 * Open, each on its own line, whether they work, wait on you or are done.
 */
function LinkedKids({ kids, planned: queued, row, active, stand }: { kids: RecentSession[]; /** Its queued ones, not started yet: counted, and quiet rows under the started. */ planned: string[]; row: RowOf; active: string | null; stand?: ((sid: string) => Stand) | undefined }) {
  // One that has started is a row, not also a queued one: the list of the queued can lag its start a moment, and "4 linked threads"
  // was read for three (the fast-checks walk).
  const started = new Set(kids.map((k) => k.title.trim().toLowerCase()));
  const planned = queued.filter((t) => !started.has(t.trim().toLowerCase()));
  const of = (k: RecentSession) => stand?.(k.sid) ?? "done";
  // Open by default, done or not (Arun, 2026-12-16: "have the child threads be open by default on the side bar"): folded, finished
  // ones hid behind "4 linked threads" and took a press to reach.
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? true;
  const counts = (["needs", "failed", "working", "done", "idle"] as const).map((st) => [st, kids.filter((k) => of(k) === st).length] as const).filter(([, n]) => n);
  const WORDS: Record<Stand, string> = { needs: "need you", failed: "failed", working: "working", done: "done", idle: "idle" };
  const said = [...counts.map(([st, n]) => `${n} ${st === "needs" && n === 1 ? "needs you" : WORDS[st]}`), ...(planned.length ? [`${planned.length} queued`] : [])].join(", ");
  // Needs you, then failed, then working, then done, then by recency (Orca's smart sort), the family kept together under its parent.
  const RANK = ["needs", "failed", "working", "done", "idle"];
  const order = [...kids].sort((a, b) => RANK.indexOf(of(a)) - RANK.indexOf(of(b)) || b.openedAt - a.openedAt);
  return (
    <div className="sb-kids" role="group" aria-label="Linked threads">
      {/* Folded: one quiet line, "3 linked threads", an amber mark only when one waits on you (Arun, 2026-12-14: the counts line and
          tree line "look so ugly"). Open: the threads alone, one line each, no header. */}
      {!shown && (
        <button type="button" className="sb-kids-fold" aria-expanded={false} title={said} onClick={() => setOpen(true)}>
          <span>{kids.length + planned.length} linked {kids.length + planned.length === 1 ? "thread" : "threads"}</span>
          {counts.some(([st]) => st === "needs") && <StatusMark state="needs" size="sm" label="" />}
          <ChevronRightIcon className="sb-fold-chev size-3 shrink-0" />
          <span className="sr-only">{said}</span>
        </button>
      )}
      {shown ? order.map((k) => row(k, true)) : null}
      {shown
        ? planned.map((t, i) => (
            <div key={`q${i}`} className="dass-row sb-row sb-kid sb-queued" aria-label={`${t}, queued`}>
              <span className="sb-lead" aria-hidden="true">
                <StatusMark state="queued" size="sm" label="" />
              </span>
              <span className="dass-row-title">{t}</span>
              <span className="sb-age">Queued</span>
            </div>
          ))
        : null}
    </div>
  );
}

// ── the agents (on the Agents page) ─────────────────────────────────────────────────────────

function AgentsList({ p }: { p: SidebarProps }) {
  const agentRecords = useAgentRecords(p.identityForApi, p.agents.map((a) => `${a.id}:${a.updatedAt}`).join(","));
  const [open, setOpen] = useState(true);
  const [ctx, setCtx] = useState<{ id: string; x: number; y: number } | null>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1">
      <Group
        label="Your agents"
        open={open}
        onToggle={() => setOpen((v) => !v)}
        count={p.agents.length || undefined}
        // The list's only way to import, so always in sight, not only under the pointer (2026-12-22 review).
        actionsShown
        action={
          p.onImportAgents && (
            <button type="button" className="icon-btn tiny" title="Import agents from Claude Code, Cursor or Codex" aria-label="Import agents from Claude Code, Cursor or Codex" onClick={p.onImportAgents}>
              <Icon name="download" size={14} />
            </button>
          )
        }
      >
        {p.agentSel === null && (
          <div className="dass-row" data-active="true">
            <div className="flex items-center gap-2">
              <span className="dass-dot" data-state="idle" />
              <span className="dass-row-title">Untitled agent</span>
              <span className="chip-mini">Draft</span>
            </div>
          </div>
        )}
        {p.agents.map((a) => {
          const rec = recordLine(agentRecords[a.id]);
          return (
            <div
              key={a.id}
              role="button"
              tabIndex={0}
              className="dass-row"
              data-active={p.agentSel === a.id}
              onClick={() => p.onSelectAgent(a.id)}
              onKeyDown={(e) => activates(e) && p.onSelectAgent(a.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtx({ id: a.id, x: e.clientX, y: e.clientY });
              }}
            >
              <div className="flex items-center gap-2">
                <Icon name="agent" size={14} />
                <span className="dass-row-title" title={a.name}>
                  {a.name || "Untitled agent"}
                </span>
                {a.access === "shared" && <span className="text-[12px] text-[var(--text-muted)]">shared</span>}
                <span className="dass-row-act">
                  <MenuButton label={`${a.name} actions`} items={() => p.agentMenu(a)} />
                </span>
              </div>
              {rec && <div className="dass-row-sub">This week: {rec}</div>}
            </div>
          );
        })}
        {p.agents.length === 0 && <p className="px-2 py-1 text-xs text-[var(--text-muted)]">No agents yet. New agent starts one.</p>}
      </Group>
      {ctx && p.agents.find((a) => a.id === ctx.id) && <ContextMenu at={ctx} items={() => p.agentMenu(p.agents.find((a) => a.id === ctx.id)!)} onClose={() => setCtx(null)} />}
    </div>
  );
}

// ── the sessions ────────────────────────────────────────────────────────────────────────────

function SessionsList({ p }: { p: SidebarProps }) {
  const [renaming, setRenaming] = useState<Renaming>(null);
  // Deleting a project is the one thing in this list that is not undoable, so it asks first.
  const [ask, confirmUI] = useConfirm();
  /** The thread a New linked thread… was asked for from its row (spec 31 phase 3): the dialog's tool pick, then it opens. */
  const [linkFor, setLinkFor] = useState<RecentSession | null>(null);
  // Show only what needs you, what works or what finished unseen (Arun, 2026-11-19: "Filter and keys"), set from the filter button
  // beside New thread (Head).
  const filter = useSbFilter();
  const setFilter = setSbFilter;
  // Several picked at once, to act on together (Arun, 2026-11-19: "Select several at once"): ⌘ or Ctrl-click adds one, Shift-click
  // the run of rows from the last one picked; a plain click lets them go and opens the row, as Finder does. Escape lets them go.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  useEffect(() => {
    if (!picked.size) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setPicked(new Set());
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [picked.size]);
  const pickWith = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }, sid: string): boolean => {
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(picked);
      if (next.has(sid)) next.delete(sid);
      else next.add(sid);
      anchor.current = sid;
      setPicked(next);
      return true;
    }
    if (e.shiftKey) {
      // The rows as they show, top to bottom, from the last one picked to this one.
      const order = [...new Set([...document.querySelectorAll<HTMLElement>(".sb-scroll .dass-row[data-sid]")].filter((el) => el.offsetParent !== null).map((el) => el.dataset.sid!))];
      const from = anchor.current ? order.indexOf(anchor.current) : -1;
      const to = order.indexOf(sid);
      const run = from < 0 || to < 0 ? [sid] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
      setPicked(new Set([...picked, ...run]));
      if (!anchor.current) anchor.current = sid;
      return true;
    }
    if (picked.size) setPicked(new Set());
    anchor.current = sid;
    return false;
  };
  // Holding ⌘⌥ (Ctrl+Alt elsewhere) numbers the first nine rows, the ones ⌘⌥1–9 open (App.tsx): the keys said where they work.
  const [showKeys, setShowKeys] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => setShowKeys((e.metaKey || e.ctrlKey) && e.altKey && !e.getModifierState("AltGraph"));
    const off = () => setShowKeys(false);
    addEventListener("keydown", on);
    addEventListener("keyup", on);
    addEventListener("blur", off);
    return () => (removeEventListener("keydown", on), removeEventListener("keyup", on), removeEventListener("blur", off));
  }, []);
  useEffect(() => {
    const rows = [...document.querySelectorAll<HTMLElement>(".sb-scroll .dass-row[data-sid]")];
    for (const el of rows) el.removeAttribute("data-jump");
    if (!showKeys) return;
    const seen = new Set<string>();
    for (const el of rows) {
      if (el.offsetParent === null || seen.has(el.dataset.sid!)) continue;
      seen.add(el.dataset.sid!);
      el.setAttribute("data-jump", String(seen.size));
      if (seen.size === 9) break;
    }
  }, [showKeys]);
  // A session being dragged, from anywhere in the list: Recent stays out while that drag lasts, so a session can be dragged out
  // of a project onto it (Arun, 2026-10-28: "TEST EVERYTHING… EVERY INTERACTION, EVERY VISUAL"). Shown by the stylesheet from the
  // page's data-thread-drag (thread-drag.ts), so picking a thread up redraws nothing here.
  /** The order the sections were dragged into, the one being dragged, and where it would land. */
  const [order, setOrder] = useState<string[]>(loadSectionOrder);
  const [dragSec, setDragSec] = useState<string | null>(null);
  const [secOver, setSecOver] = useState<{ id: string; after: boolean } | null>(null);
  const [projectCtx, setProjectCtx] = useState<{ id: string; x: number; y: number } | null>(null);
  const [panelCtx, setPanelCtx] = useState<{ x: number; y: number } | null>(null);
  /** A folder's group right-clicked: the menu its ⋯ opens. */
  const [groupCtx, setGroupCtx] = useState<{ id: string; x: number; y: number } | null>(null);
  /** The sessions "Needs you" was closed for: hidden from it until they stop waiting and wait again. */
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(NEEDS_CLOSED_KEY) ?? "[]") as string[];
    } catch {
      return [];
    }
  });

  /** A section's label can be dragged to move the whole section. */
  const dragSection = (id: string) => ({
    draggable: true,
    title: "Drag to move this section",
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(SECTION_TYPE, id);
      e.dataTransfer.effectAllowed = "move";
      setDragSec(id);
    },
    onDragEnd: () => (setDragSec(null), setSecOver(null)),
  });

  // A link as its title shows as the address people read, "paper.design/recreate", not "https://paper.desi…" (Arun, 2026-11-17:
  // "also fix formatting problems too"): its scheme and www. take the row's room and say nothing.
  const label = (r: RecentSession) => r.alias || linkTitle(r.title);
  // The clock the snoozes and settling read, moved on once a minute so a snooze ends while the sidebar is up.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  // Snoozed and settled sessions sit in folded groups at the foot (sidebar-buckets.ts); only one that needs you or has an
  // agent working comes back by itself.
  // The pull requests your computer reads for Code Review, for a row's pull request marks.
  const { prs: github } = usePrs();
  // The sessions this list shows.
  let listed = p.recents;
  let teamTab = false;
  teamTab = useTeamTab()[0];
  // Kept fresh on every tab, so the team's session stays out of Code's list and its robots show wherever it is open.
  useTeam(p.identityForApi);
  // Which sessions are Work ones, still told apart for what deleting one does (deleteBody).
  useWorkSessions(p.identityForApi);
  // The hosted service's Crew: its sessions (your own Crew room and the rooms) kept out of Code's list.
  // Every session but a Crew room, Work ones made before Work was taken out included (Arun, 2026-11-03).
  if (isLocal()) listed = p.recents.filter((r) => !isTeamSid(r.sid));
  // Every session in the list, none put to bed (Arun, 2026-11-19: "get rid of the settled BS and stuff", "and snooze"): Snoozed and
  // Settled, folded at the foot, hid sessions that were still yours.
  const beds = { active: [...listed].sort((a, b) => b.openedAt - a.openedAt) };
  // Held in the order it stands while the pointer or the keyboard is in the list, so the row under them doesn't move as the list
  // re-sorts; a new session still goes on top, and the rest settle once they leave (Arun, 2026-10-28: "iron everything and
  // ensure we are good… any logic errors and fixes").
  const [pointerIn, setPointerIn] = useState(false);
  const flip = useFlip<HTMLDivElement>();
  const [focusIn, setFocusIn] = useState(false);
  // Needs you, then working, then the rest, within each group (owner call D); a row that moves slides there (useFlip).
  // What waits on you is what the Needs you page lists, a plan stopped short included, and not what was put off there: the group
  // left out STORM and QUESTIONS while the page listed them, and kept one put off (2026-11-04 retest).
  const needSet = p.attention.needSids;
  const unreadNow = useUnread();
  // A finished one you open keeps its place until you leave it, so it doesn't drop away under you as it stops being new (Herdr,
  // 2026-11-01). Read as it was the moment it was opened: App lets go of its unread mark just after.
  const doneHeld = useRef<{ sid: string | null; done: boolean }>({ sid: null, done: false });
  if (doneHeld.current.sid !== p.activeSid) doneHeld.current = { sid: p.activeSid, done: !!p.activeSid && unreadNow.has(p.activeSid) };
  const isDone = (sid: string) => unreadNow.has(sid) || (doneHeld.current.done && sid === doneHeld.current.sid);
  // Needs you, finished and unread, working, gone quiet (working, nothing heard in a while: crewQuiet), then the rest. Within each,
  // the one that came to stand so most recently first (Orca's smart sort, Arun 2026-11-03): a turn that just started over one
  // that has run an hour, the latest to finish over the earlier. The rest, by when you last opened them.
  const stateOf = (r: RecentSession) => (needSet.has(r.sid) ? "needs" : p.attention.working.has(r.sid) ? (crewQuiet(p.attention.crews.get(r.sid), now) ? "quiet" : "working") : isDone(r.sid) ? "done" : null);
  const keyOf = (r: RecentSession) => (stateOf(r) ? (p.attention.since.get(r.sid) ?? r.openedAt) : r.openedAt);
  const activeIds = byState([...beds.active].sort((a, b) => keyOf(b) - keyOf(a)), stateOf).map((r) => r.sid);
  // Held while the pointer or keyboard is in the list, so the row under them doesn't move; a burst of changes moves the rows once,
  // a moment after (sidebar-order.ts). New and gone rows come and go at once.
  const orderIds = useSettledOrder(activeIds, pointerIn || focusIn);
  const byId = new Map(beds.active.map((r) => [r.sid, r]));
  // A linked thread is filed where its parent is (spec 31 phase 3, Orca's agents under their worktree): its own copy of the repository
  // is in another folder, which would have put it on a card of its own. Its own folders and branch stay its row's.
  const filedWith = (r: RecentSession): RecentSession => {
    const up = r.parent ? byId.get(r.parent) : undefined;
    if (!up) return r;
    // The same object while neither changed, so its row isn't drawn again for nothing (ChatRow's memo).
    const kept = filedRows.get(r.sid);
    if (kept && kept.r === r && kept.up === up) return kept.out;
    const out = { ...r, projectId: up.projectId, repos: [...(up.repos?.slice(0, 1) ?? []).map((u) => ({ ...u, branch: r.repos?.[0]?.branch ?? "" })), ...(r.repos ?? []).filter((u) => u.name !== up.repos?.[0]?.name)] };
    filedRows.set(r.sid, { r, up, out });
    return out;
  };
  const sorted = orderIds.map((id) => filedWith(byId.get(id)!));
  const projectIds = new Set(p.projects.map((x) => x.id));
  // Pinned ones sit in Pinned, in the order pinned, and only there (Herdr's pins, 2026-11-01).
  const pinned = sorted.filter((r) => r.pinnedAt).sort((a, b) => a.pinnedAt! - b.pinnedAt!);
  const loose = sorted.filter((r) => !r.pinnedAt && !(r.projectId && projectIds.has(r.projectId)));
  const pin = (r: RecentSession) => p.updateRecent(r.sid, r.pinnedAt ? { pinnedAt: undefined } : { pinnedAt: Date.now(), snoozedUntil: undefined, settledAt: undefined });

  const newProject = () => {
    const id = p.createProject("New project");
    setRenaming({ kind: "project", id, fresh: true });
  };

  // Drag a session onto a project (or onto Recent to unfile it). A session row's own drag (DRAG_TYPE), not the crew list's
  // (CREW_DRAG): with the crew's, no session could be dropped in a project (Arun, 2026-11-17: "i cant drag and drop the tabs into
  // say a folder"). A folded project opens once the drag rests on it (sidebar-drag.ts; Arun, 2026-11-19: "much more smoother and
  // easier"). The target is lit on the element itself (thread-drag.ts), never through state, so the list isn't redrawn as the
  // pointer moves; one the thread is already in isn't lit and takes nothing.
  const moveThread = (sid: string, to: string | undefined) => {
    const r = p.recents.find((x) => x.sid === sid);
    const patch = r && movePatch(r, to, projectIds);
    if (!patch) return false;
    p.updateRecent(sid, patch);
    if (to && p.projects.find((x) => x.id === to)?.collapsed) p.updateProject(to, { collapsed: false });
    return true;
  };
  const takes = (target: string | null) => {
    const c = carriedThread();
    const r = c && p.recents.find((x) => x.sid === c.sid);
    return !!r && !!movePatch(r, target ?? undefined, projectIds);
  };
  const dropZone = (target: string | null, folded = false) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE) || !takes(target)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      lightTarget(e.currentTarget);
      if (target) springHover(`project:${target}`, folded, () => p.updateProject(target, { collapsed: false }));
    },
    onDragLeave: (e: DragEvent) => {
      if (leftFor(e)) (lit() === e.currentTarget && lightTarget(null), target && springCancel(`project:${target}`));
    },
    onDrop: (e: DragEvent) => {
      const sid = e.dataTransfer.getData(DRAG_TYPE);
      lightTarget(null);
      springCancel();
      if (!sid) return;
      e.preventDefault();
      moveThread(sid, target ?? undefined);
    },
  });
  // Dropped on New project: a project made with the session in it, its name ready to type (newProject).
  const newProjectZone = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      lightTarget(e.currentTarget);
    },
    onDragLeave: (e: DragEvent) => leftFor(e) && lit() === e.currentTarget && lightTarget(null),
    onDrop: (e: DragEvent) => {
      const sid = e.dataTransfer.getData(DRAG_TYPE);
      lightTarget(null);
      if (!sid) return;
      e.preventDefault();
      const id = p.createProject("New project");
      p.updateRecent(sid, { projectId: id, pinnedAt: undefined });
      setRenaming({ kind: "project", id, fresh: true });
    },
  };
  // Pinned is the one group with an order of its own: a pinned row dropped on another lands above or below it, as the line drawn
  // there says.
  const pinRowAt = (e: DragEvent) => {
    const row = (e.target as Element).closest<HTMLElement>(".dass-row[data-sid]");
    const c = carriedThread();
    if (!row || !c?.pinned || row.dataset.sid === c.sid) return null;
    const b = row.getBoundingClientRect();
    return { row, onto: row.dataset.sid!, after: e.clientY > b.top + b.height / 2 };
  };
  // A folder's card takes a thread too, asked first: the thread's agent starts again in that folder (thread-drag.ts askFolderMove,
  // folder-move.ts), and it is filed there, out of a project or Pinned as a move into a project is. Not a thread already there,
  // nor one at work now (its card isn't lit for it, its menu's folders greyed); on this computer only.
  const moveToFolder = (r: RecentSession, to: string) =>
    void askFolderMove({ get: (u, init) => api(p.identityForApi, u, init), sid: r.sid, invite: r.invite, title: label(r), to, ask, say: sayNotice, done: (repos) => repos?.length && p.updateRecent(r.sid, { repos, projectId: undefined, pinnedAt: undefined }) });
  const folderTakes = (key: string, to: string | undefined, r: RecentSession | undefined) => !!to && !!r && isLocal() && r.role === "owner" && homeKey(r) !== key && !p.attention.working.has(r.sid);
  const folderZone = (key: string, to: string | undefined) => ({
    onDragOver: (e: DragEvent) => {
      const c = carriedThread();
      if (!e.dataTransfer.types.includes(DRAG_TYPE) || !folderTakes(key, to, c ? p.recents.find((x) => x.sid === c.sid) : undefined)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      lightTarget(e.currentTarget);
    },
    onDragLeave: (e: DragEvent) => leftFor(e) && lit() === e.currentTarget && lightTarget(null),
    onDrop: (e: DragEvent) => {
      const r = p.recents.find((x) => x.sid === e.dataTransfer.getData(DRAG_TYPE));
      lightTarget(null);
      if (!folderTakes(key, to, r)) return;
      e.preventDefault();
      moveToFolder(r!, to!);
    },
  });
  const pinZone = {
    onDragOver: (e: DragEvent) => {
      const at = e.dataTransfer.types.includes(DRAG_TYPE) ? pinRowAt(e) : null;
      if (!at || pinnedAtFor(pinned, carriedThread()!.sid, at.onto, at.after) === null) return void (lit()?.closest(".sb-pin-zone") && lightTarget(null));
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      lightTarget(at.row, at.after ? "after" : "before");
    },
    onDragLeave: (e: DragEvent) => leftFor(e) && lit()?.closest(".sb-pin-zone") && lightTarget(null),
    onDrop: (e: DragEvent) => {
      const at = pinRowAt(e);
      const sid = carriedThread()?.sid;
      lightTarget(null);
      if (!at || !sid) return;
      const t = pinnedAtFor(pinned, sid, at.onto, at.after);
      if (t === null) return;
      e.preventDefault();
      p.updateRecent(sid, { pinnedAt: t });
    },
  };

  /**
   * Renamed here: its owner renames the session itself, for everyone and everywhere it shows (the header, the tab, ⌘K, Search,
   * the server), as the header's rename does; anyone else, who may not, gives it a name of their own in this list (2026-10-27
   * QA: the sidebar's rename was only ever that name of one's own). Refused, the name stays as one's own.
   */
  /** Its branch, renamed as the Details panel's branch button renames it; the row shows the new name at once and the old one back if it fails. */
  const renameBranch = async (r: RecentSession, name: string) => {
    const typed = branchName(name);
    const was = r.repos?.find((u) => u.branch)?.branch ?? "";
    if (!typed || typed === was) return;
    const named = (branch: string) => r.repos?.map((u) => (u.branch === was ? { ...u, branch } : u));
    p.updateRecent(r.sid, { repos: named(typed) });
    try {
      const done = await api<{ branch: string }>(p.identity, `/api/sessions/${encodeURIComponent(r.sid)}/branch?invite=${encodeURIComponent(r.invite)}`, { method: "POST", body: JSON.stringify({ name: typed }) });
      if (done.branch && done.branch !== typed) p.updateRecent(r.sid, { repos: named(done.branch) });
    } catch (e) {
      p.updateRecent(r.sid, { repos: r.repos });
      sayNotice((e as Error).message || "Couldn't rename the branch.");
    }
  };

  const renameSession = async (r: RecentSession, name: string) => {
    const title = name.trim();
    if (!title || title === (r.alias || r.title)) return;
    if (r.role !== "owner") return p.updateRecent(r.sid, { alias: title });
    p.updateRecent(r.sid, { title, alias: undefined });
    try {
      const done = await api<{ title: string }>(p.identity, `/api/sessions/${encodeURIComponent(r.sid)}/title?invite=${encodeURIComponent(r.invite)}`, { method: "POST", body: JSON.stringify({ title }) });
      if (done.title && done.title !== title) p.updateRecent(r.sid, { title: done.title });
    } catch {
      p.updateRecent(r.sid, { title: r.title, alias: title });
    }
  };

  /**
   * The pull requests a session opened, in its menu and on right-click (Arun, 2026-11-02: "be able to open the PR or merge etc
   * too with right click or the dropdown"): each opens on GitHub, and one ready to merge has Merge at its end, asked first, done
   * as Code Review does it (squash, through this computer's GitHub login). Newest first, four at most; the badge has them all.
   */
  const prItems = (sid: string): MenuItem[] => {
    const urls = [...(p.attention.prs.get(sid)?.urls ?? [])].reverse();
    if (!urls.length) return [];
    const known = new Map([...(github?.merged ?? []), ...(github?.review ?? []), ...(github?.mine ?? [])].map((x) => [x.url, x]));
    const merge = (pr: NonNullable<ReturnType<typeof known.get>>) =>
      ask({
        title: `Squash and merge #${pr.number}?`,
        body: `${pr.title} goes into ${pr.base || "its base branch"} in ${pr.repo}. This can't be undone from here.`,
        action: "Squash and merge",
        danger: false,
        // Its promise, so the dialog stays open and busy while it merges and says there if it couldn't: closed at once, Merge could
        // be pressed again while the first ran, then said "Couldn't merge" after it had.
        onConfirm: () =>
          hostApi<{ note?: string }>(p.identityForApi, "/api/runner/pr.act", { method: "POST", body: JSON.stringify({ url: pr.url, action: "merge", method: "squash", head: pr.head, id: pr.id }) }).then((r) => sayNotice(r.note ?? `Merged #${pr.number}.`)),
      });
    return [
      { heading: urls.some((u) => parseChangeUrl(u)?.kind === "gitlab") && urls.every((u) => parseChangeUrl(u)?.kind === "gitlab") ? (urls.length === 1 ? "Merge request" : "Merge requests") : urls.length === 1 ? "Pull request" : "Pull requests" },
      ...urls.slice(0, 4).map((url): MenuItem => {
        const pr = known.get(url);
        const found = parseChangeUrl(url);
        const mark = numberMark(found?.kind);
        const m = found ? ([url, found.project, String(found.number)] as const) : null;
        const where = m ? `${m[1]} ${mark}${m[2]}` : url;
        const isMerged = !!pr && (!!pr.mergedAt || (github?.merged ?? []).some((x) => x.url === url));
        const ready = !!pr && !isMerged && !pr.draft && pr.mergeable !== false;
        // A pull request as GitHub draws it (Arun, 2026-12-06: "design this better please"): its mark in its state's colour, the
        // title on one line, then number, repo and state; one ready to merge says Merge in words at its end.
        const state = isMerged ? "merged" : pr?.draft ? "draft" : "open";
        const repo = m ? m[1]!.split("/").at(found?.kind === "gitlab" ? -1 : 1) : "";
        return {
          label: pr?.title ?? where,
          title: pr?.title ?? url,
          mark: <Icon name={isMerged ? "gitMerge" : "gitPullRequest"} size={16} className={`menu-pr-mark ${state}`} />,
          sub: [m ? `${mark}${m[2]}` : "", repo, isMerged ? "Merged" : pr?.draft ? "Draft" : "Open"].filter(Boolean).join(" · "),
          onSelect: () => openOutside(url),
          ...(ready ? { action: { icon: "gitMerge" as const, text: "Merge", label: `Squash and merge #${pr!.number}`, onSelect: () => merge(pr!) } } : {}),
        };
      }),
      { heading: "Session" },
    ];
  };
  /** Linked threads (spec 31 phase 3): a say over a thread's group from its row, sent as that thread's group.act. */
  const groupAct = (sid: string, invite: string, body: Record<string, unknown>) =>
    fetch(`/api/sessions/${encodeURIComponent(sid)}/group?invite=${encodeURIComponent(invite)}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then((x) => x.json() as Promise<{ ok: boolean; error?: string; sid?: string; invite?: string }>)
      .catch(() => ({ ok: false, error: "Friday didn't answer." }));
  const kidsOf = (sid: string) => sorted.filter((x) => x.parent === sid);
  /** Where a thread stands, in a word, for its parent's linked-threads control and roll-up. */
  const standOf = (sid: string): Stand => {
    const n = p.attention.items.find((i) => i.sid === sid);
    // An ask at its parent about this thread (a group's escalation) counts here too, so the "N linked" marks agree with Details.
    const asked = p.attention.items.some((i) => i.about === sid);
    if (n?.kind === "stopped") return "failed";
    if (needSet.has(sid) || asked) return "needs";
    if (p.attention.working.has(sid) || p.attention.checking.has(sid)) return "working";
    // Done only as its own row says done (a finished agent, or finished while you were away); one that hasn't finished anything yet,
    // just started or opened with nothing to do, is idle, as its row's grey ring says: "3 linked ✓3" read done over a thread starting.
    return p.attention.crews.get(sid)?.agents.some((x) => x.state === "done") || unreadNow.has(sid) ? "done" : "idle";
  };
  /**
   * A linked thread's own row says what its parent asks about it: amber when it stopped short or failed its checks, as Details does, never
   * the done tick its ended run alone would give (Arun, 2026-12-14: the sidebar ticked threads Details called stopped short or failed).
   */
  const ownAsk = (sid: string): "needs" | undefined => (p.attention.items.some((i) => i.about === sid) ? "needs" : undefined);
  /** A parent's ring speaks for its linked threads too: one that needs you or failed shows on it (the roll-up). */
  const rollupOf = (sid: string): "needs" | "failed" | undefined => {
    const k = kidsOf(sid).map((x) => standOf(x.sid));
    return k.includes("needs") ? "needs" : k.includes("failed") ? "failed" : undefined;
  };
  const chatMenu = (r: RecentSession): MenuItem[] => [
    // A linked thread from here, or out of its group (the research's creation flow: from a thread's menu; the link only groups).
    isLocal() && r.role !== "viewer" && !r.parent ? { label: "New linked thread…", icon: "gitBranch" as const, onSelect: () => setLinkFor(r) } : null,
    isLocal() && r.role !== "viewer" && r.parent ? { label: "Unlink from its parent", icon: "x" as const, onSelect: () => { const up = byId.get(r.parent!); if (up) void groupAct(up.sid, up.invite, { action: "unlink", sid: r.sid }).then((x) => (x.ok ? p.updateRecent(r.sid, { parent: undefined }) : sayNotice(x.error ?? "It didn't unlink."))); } } : null,
    ...prItems(r.sid),
    // In a window of its own (session-window.ts), ⌘⇧N on the open one: the desktop app refused the tab this used to open.
    { label: "Open in new window", icon: "external", ...(r.sid === p.activeSid ? { hint: "⌘⇧N" } : {}), onSelect: () => openSessionWindow(r.sid, r.invite) },
    // Said in the app's notice, not an alert that froze the page; and not offered where it can't be done (Arun, 2026-10-28: "TEST EVERYTHING… EVERY INTERACTION, EVERY VISUAL").
    canFork(p.attention.crews.get(r.sid), isLocal()) ? { label: "Fork session", icon: "gitFork", onSelect: () => void forkSession(r.sid, r.invite).then((e) => e && sayNotice(e)) } : null,
    // The rest handed on, to your crew or a crew room (Code and Crew, connected, 2026-11-13).
    isLocal() && r.role !== "viewer" ? { label: "Keep this going", icon: "handoff" as const, onSelect: () => openKeepGoing({ sid: r.sid, invite: r.invite }) } : null,
    // Its coding agent moved to another of your computers, its work carried (continue-on.ts, spec 21).
    isLocal() && r.role !== "viewer" && hasOtherComputers() ? { label: "Continue on…", icon: "monitor" as const, onSelect: () => {}, submenu: () => continueOnItems(r.sid) } : null,
    // Park it (park.ts, spec 26 item 9): it waits on Home with its branch, folder and draft; a new chat for the urgent thing opens.
    isLocal() && r.role !== "viewer"
      ? r.park
        ? { label: "Resume", icon: "play" as const, sub: "Parked", onSelect: () => void parkActions().then((m) => m.resumeChat(r)) }
        : kidsOf(r.sid).length
          ? // Put away with or without its linked threads, as Delete asks (phase 3 leftover): this one alone leaves them in the
            // sidebar as they are; with them, each is parked too and comes back from Home with it.
            {
              label: "Park",
              icon: "pause" as const,
              onSelect: () => {},
              submenu: () => [
                { label: "This one", sub: "Its linked threads stay in the sidebar", onSelect: () => void parkActions().then((m) => (m.parkChat(r), p.onNew(r.projectId))) },
                {
                  label: `With linked threads (${kidsOf(r.sid).length})`,
                  sub: "Each comes back from Home",
                  onSelect: () =>
                    void parkActions().then((m) => {
                      for (const k of kidsOf(r.sid)) if (!k.park) m.parkChat(k);
                      m.parkChat(r);
                      p.onNew(r.projectId);
                    }),
                },
              ],
            }
          : { label: "Park", icon: "pause" as const, sub: "Come back to it from Home", onSelect: () => void parkActions().then((m) => (m.parkChat(r), p.onNew(r.projectId))) }
      : null,
    { label: "Rename session", icon: "pencil", onSelect: () => setRenaming({ kind: "session", id: r.sid }) },
    // Its branch, named on the row's branch line (Arun, 2026-12-20: "be able to rename branches"): only a thread of its own, on one.
    r.role === "owner" && !r.parent && r.repos?.some((u) => u.branch) ? { label: "Rename branch", icon: "gitBranch" as const, onSelect: () => setRenaming({ kind: "branch", id: r.sid }) } : null,
    // New again on every device, as a mail list's "Mark as unread" (Herdr's most-asked-for, 2026-11-01): its last finished turn unread.
    r.sid !== p.activeSid && !unreadNow.has(r.sid) ? { label: "Mark as unread", icon: "mail", onSelect: () => (markUnread([r.sid]), void api(p.identityForApi, `/api/sessions/${encodeURIComponent(r.sid)}/unread`, { method: "POST" }).catch(() => {})) } : null,
    { label: r.pinnedAt ? "Unpin" : "Pin to top", icon: "pin", onSelect: () => pin(r) },
    r.alias ? { label: "Use the original title", icon: "refresh", onSelect: () => p.updateRecent(r.sid, { alias: undefined }) } : null,
    // Its projects one level in, the keyboard's way to what a drag does (thread-drag.ts): → or Enter opens them, ← comes back.
    {
      label: "Move to project",
      icon: "folder",
      onSelect: () => {},
      submenu: () => [
        ...p.projects.map((proj): MenuItem => ({ label: proj.name, icon: "folder", checked: r.projectId === proj.id, onSelect: () => void moveThread(r.sid, proj.id) })),
        {
          label: "New project",
          icon: "plus",
          onSelect: () => {
            const id = p.createProject("New project");
            p.updateRecent(r.sid, { projectId: id, pinnedAt: undefined });
            setRenaming({ kind: "project", id, fresh: true });
          },
        },
        r.projectId && projectIds.has(r.projectId) ? { label: "Remove from project", icon: "x", onSelect: () => void moveThread(r.sid, undefined) } : null,
      ],
    },
    // The folders' cards, the keyboard's way to a drop on one: asked first, the same as a drop (folder-move.ts).
    isLocal() && r.role === "owner"
      ? {
          label: "Move to folder",
          icon: "folderOpen" as const,
          onSelect: () => {},
          submenu: () => {
            const cards = repoGroups.map((g) => ({ g, to: ownFolder(g.chats) })).filter((x) => x.to && x.g.key !== homeKey(r));
            const busy = p.attention.working.has(r.sid);
            return cards.length
              ? cards.map(({ g, to }): MenuItem => ({ label: folderName({ name: g.name, path: "" }), icon: "folder", ...(busy ? { disabled: true, sub: "Working now: move it once it finishes" } : { sub: to }), onSelect: () => moveToFolder(r, to!) }))
              : [{ label: "No other folders yet", icon: "folder", disabled: true, onSelect: () => {} }];
          },
        }
      : null,
    // Up with the session's own actions, in sight without scrolling (Arun, 2026-11-11: "make it easy to delete the session like it
    // needs to be visible and not have to scroll"); it still asks before it deletes.
    { heading: "" },
    // Yours to delete: gone for everyone in it, with its history and files. Anyone else's only leaves your list.
    r.role === "owner"
      ? {
          label: "Delete session",
          icon: "trash",
          danger: true,
          onSelect: () => {},
          // With linked threads: this one (they stay, as threads of their own), or all of them, children first.
          ...(kidsOf(r.sid).length
            ? {
                submenu: () => [
                  {
                    label: "This one",
                    sub: "Its linked threads stay, as threads of their own",
                    onSelect: () =>
                      ask({
                        title: `Delete ${r.alias || r.title || "this session"}?`,
                        body: `${deleteBody(r) ?? ""} Its ${kidsOf(r.sid).length} linked thread${kidsOf(r.sid).length === 1 ? "" : "s"} stay, as threads of their own.`.trim(),
                        action: "Delete session",
                        onConfirm: async () => {
                          for (const k of kidsOf(r.sid)) await groupAct(r.sid, r.invite, { action: "unlink", sid: k.sid }).then((x) => x.ok && p.updateRecent(k.sid, { parent: undefined }));
                          const e = await p.deleteSession(r.sid);
                          if (e) sayNotice(e);
                        },
                      }),
                  },
                  {
                    label: `With linked threads (${kidsOf(r.sid).length})`,
                    danger: true,
                    onSelect: () =>
                      ask({
                        title: `Delete ${r.alias || r.title || "this session"} and its ${kidsOf(r.sid).length} linked thread${kidsOf(r.sid).length === 1 ? "" : "s"}?`,
                        body: "Each goes for everyone in it, with its history. Branches with work not brought in are kept in the repository.",
                        action: "Delete them",
                        onConfirm: async () => {
                          // Its linked threads all at once, so their rows leave together, not one a server answer apart while the
                          // card shrank a row at a time (Arun, 2026-12-15); the parent after them, as before.
                          const errs = await Promise.all(kidsOf(r.sid).map((k) => p.deleteSession(k.sid)));
                          const e = errs.find(Boolean) ?? (await p.deleteSession(r.sid));
                          if (e) sayNotice(e);
                        },
                      }),
                  },
                ],
              }
            : {
                onSelect: () =>
                  ask({
                    title: `Delete ${r.alias || r.title || "this session"}?`,
                    body: deleteBody(r),
                    action: "Delete session",
                    onConfirm: () => void p.deleteSession(r.sid).then((e) => e && sayNotice(e)),
                  }),
              }),
        }
      : { label: "Remove from recents", icon: "x", onSelect: () => p.removeRecent(r.sid) },
  ];

  const projectMenu = (proj: Project, count: number): MenuItem[] => [
    { label: isLocal() ? "New thread here" : "New session here", icon: "plus", onSelect: () => p.onNew(proj.id) },
    { label: "Rename", icon: "pencil", onSelect: () => setRenaming({ kind: "project", id: proj.id }) },
    { heading: "" },
    {
      label: "Delete project",
      icon: "trash",
      danger: true,
      hint: count ? "keeps sessions" : undefined,
      onSelect: () => ask({ title: `Delete ${proj.name}?`, body: count ? "Its sessions go back to Recent." : undefined, action: "Delete project", onConfirm: () => p.deleteProject(proj.id) }),
    },
  ];

  // A project you made: its folder is the one picked for it, else its threads' own.
  const projFolder = (proj: Project) => proj.folder ?? ownFolder(sorted.filter((r) => r.projectId === proj.id));

  // What a row's clicks do, now: a row drawn again only when what it shows changes (ChatRow's memo) still acts on today's list.
  // A thread dropped on another: linked to it, and filed under it at once (the server says no to one with links of its own).
  const link = (r: RecentSession, child: string) => groupAct(r.sid, r.invite, { action: "adopt", sid: child }).then((x) => (x.ok ? p.updateRecent(child, { parent: r.sid }) : sayNotice(x.error ?? "It didn't link.")));
  const act = useRef({ open: p.onOpen, rename: renameSession, renameBranch, pickWith, pin, chatMenu, link });
  act.current = { open: p.onOpen, rename: renameSession, renameBranch, pickWith, pin, chatMenu, link };
  /** The project a thread is filed under, by a person's name for it: its tile's, where a list holds several projects' threads. */
  const homeName = (r: RecentSession) => (r.repos?.[0] ? folderName({ name: r.repos[0].name, path: "" }) : undefined);
  // Cards are keyed by repo and folder, not by name alone: two repos called "web" in different folders are two cards (Arun,
  // 2026-12-05). One folder by a name keeps the name as its key. The second "web" has a colour of its own, keyed on its folder.
  const cardOf = repoKeyer(sorted);
  const homeKey = (r: RecentSession) => (r.repos?.[0] ? cardOf(r.repos[0]) : "");
  useTileHues(sorted.flatMap((r) => (r.repos ?? []).map((u) => ({ name: folderName({ name: u.name, path: "" }), folder: keyFolder(cardOf(u)), at: u.path && !isCopyFolder(u.path) ? u.path : undefined }))));
  const row = (r: RecentSession, { compact = false, lane = false, kid = false, linkedFrom }: { compact?: boolean; /** In a list of several projects. */ lane?: boolean; kid?: boolean | undefined; linkedFrom?: string } = {}) => (
    <ChatRow
      key={linkedFrom ? `linked:${r.sid}` : r.sid}
      {...(linkedFrom ? { linkedFrom } : {})}
      {...(lane && !kid ? { lane: homeName(r), laneFolder: keyFolder(homeKey(r)) } : {})}
      r={r}
      kid={kid}
      me={p.identity.name}
      active={r.sid === p.activeSid}
      renaming={renaming?.kind === "session" && renaming.id === r.sid}
      label={label(r)}
      compact={compact}
      onOpen={() => act.current.open(r)}
      onRename={(name) => {
        setRenaming(null);
        void act.current.rename(r, name);
      }}
      onCancelRename={() => setRenaming(null)}
      renamingBranch={renaming?.kind === "branch" && renaming.id === r.sid}
      onRenameBranch={(name) => {
        setRenaming(null);
        void act.current.renameBranch(r, name);
      }}
      working={p.attention.working.get(r.sid) ?? null}
      needs={p.attention.items.find((i) => i.sid === r.sid) ?? null}
      waiting={p.attention.needSids.has(r.sid)}
      preview={p.attention.previews.get(r.sid) ?? null}
      summary={p.attention.summaries.get(r.sid) ?? null}
      crew={p.attention.crews.get(r.sid) ?? null}
      since={p.attention.since.get(r.sid)}
      prs={p.attention.prs.get(r.sid)?.urls ?? NO_PRS}
      pr={p.attention.prs.get(r.sid) ?? null}
      facts={p.attention.facts.get(r.sid) ?? null}
      picked={picked.has(r.sid)}
      onPick={(e) => act.current.pickWith(e, r.sid)}
      onPin={() => act.current.pin(r)}
      menu={() => act.current.chatMenu(r)}
      {...(isLocal() && !r.parent && !linkedFrom && r.role !== "viewer" ? { onLink: (child: string) => void act.current.link(r, child) } : {})}
      {...((r.parent ? ownAsk(r.sid) : rollupOf(r.sid)) ? { rollup: r.parent ? ownAsk(r.sid) : rollupOf(r.sid) } : {})}
      {...(p.attention.checking.get(r.sid) ? { checking: p.attention.checking.get(r.sid) } : {})}
    />
  );

  // Sessions waiting on you, pulled to the top: what needs you first (Dass: "what needs you rises"). Closed with its ×, it
  // stays closed for the ones waiting then, and comes back with any session that starts waiting after (Arun, 2026-10-20).
  const needsIds = [...needSet];
  // A linked thread stays under its parent, never pulled up to Needs you on its own: its parent's ring says it (the roll-up).
  const needing = needsIds.flatMap((sid) => sorted.filter((r) => r.sid === sid)).filter((r) => !dismissed.includes(r.sid) && !(r.parent && byId.has(r.parent)));
  // Said once: a session in Needs you leaves its own group (pinned, project, folder or Recent) while it waits, and goes back
  // when it stops waiting or Needs you is closed (audit CODE-1 B, Arun 2026-11-04).
  // A parent waiting on you brings its linked threads with it: a family moves as one block (Orca's smart sort).
  const needingFamily = needing.flatMap((r) => [r, ...sorted.filter((k) => k.parent === r.sid)]);
  const inNeeds = new Set(needingFamily.map((r) => r.sid));
  const pinnedShown = pinned.filter((r) => !inNeeds.has(r.sid));
  // A closed session that has stopped waiting is forgotten, so the next time it waits it shows again.
  const waitingKey = needsIds.join(",");
  // Not before the first look has answered: until then nothing reads as waiting, and every closed one was forgotten on a reload (Arun, 2026-10-28: "TEST EVERYTHING… EVERY INTERACTION, EVERY VISUAL").
  useEffect(() => {
    if (!p.attention.loaded || !dismissed.some((sid) => !needsIds.includes(sid))) return;
    const kept = dismissed.filter((sid) => needsIds.includes(sid));
    setDismissed(kept);
    try {
      localStorage.setItem(NEEDS_CLOSED_KEY, JSON.stringify(kept));
    } catch {
      /* a preference */
    }
  }, [waitingKey, p.attention.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const dismissNeeds = () => {
    const next = [...new Set([...dismissed.filter((sid) => needsIds.includes(sid)), ...needsIds])];
    setDismissed(next);
    try {
      localStorage.setItem(NEEDS_CLOSED_KEY, JSON.stringify(next));
    } catch {
      /* a preference */
    }
  };

  // A thread that works in more than one repo (a multi-repo session, or lanes in different folders) is filed under its first, its
  // home, and listed under each of the others too, as a linked row at the end of that repo's card (Arun, 2026-11-30, mock B). Not
  // while it waits in Needs you, where it shows once.
  const linkedBy = new Map<string, RecentSession[]>();
  for (const r of sorted) {
    const home = r.repos?.[0];
    // A thread an agent opened is its opener's project's: its own folders are its detail, not rows on other cards.
    if (!home || inNeeds.has(r.sid) || r.openedFrom) continue;
    for (const u of r.repos!.slice(1)) {
      if (u.made || cardOf(u) === cardOf(home)) continue;
      const l = linkedBy.get(cardOf(u)) ?? [];
      if (!l.includes(r)) l.push(r);
      linkedBy.set(cardOf(u), l);
    }
  }
  // Sessions that work in a repo are filed under its card, not under Recent. Projects win.
  const repoGroups = (() => {
    const by = new Map<string, { key: string; name: string; chats: RecentSession[] }>();
    for (const r of loose) {
      if (inNeeds.has(r.sid)) continue;
      const u = r.repos?.[0];
      if (!u) continue;
      const g = by.get(cardOf(u)) ?? { key: cardOf(u), name: u.name, chats: [] };
      g.chats.push(r);
      by.set(cardOf(u), g);
    }
    // A folder Friday made for one session ("ask-clean-out-folder-2") is no group of its own: its session stays in Recent until a
    // second one works there (audit CODE-20 A, Arun 2026-11-04: one-session groups with letter tiles fragmented the list).
    // A repo whose only threads started elsewhere still has its card, holding their linked rows.
    for (const key of linkedBy.keys()) if (!by.has(key)) by.set(key, { key, name: keyName(key), chats: [] });
    return [...by.values()].filter((g) => (g.chats.length === 0 ? linkedBy.has(g.key) : g.chats.length > 1 || !g.chats[0]!.repos?.[0]?.made));
  })();
  const filed = new Set(repoGroups.flatMap((g) => g.chats.map((c) => c.sid)));
  // The faint parent folder after a name two shown projects share ("web  acme"), only then.
  const dupWord = sameNameWord([
    ...repoGroups.map((g) => ({ name: folderName({ name: g.name, path: "" }), folder: ownFolder(g.chats) })),
    ...p.projects.map((x) => ({ name: x.name, folder: projFolder(x) })),
  ]);
  const unfiled = loose.filter((r) => !filed.has(r.sid) && !inNeeds.has(r.sid));

  const defaults = [...(p.projects.length ? ["projects"] : []), ...repoGroups.map((g) => `repo:${g.key}`), "recent"];
  const ids = order.filter((id) => defaults.includes(id));
  for (const id of defaults) if (!ids.includes(id)) ids.splice(id !== "recent" && ids.includes("recent") ? ids.indexOf("recent") : ids.length, 0, id);
  // Sessions there are, in a folder's group or waiting in Needs you: an empty Recent is then left out, never "Sessions you start or
  // join appear here" under three of them (audit e2e, Arun 2026-11-04).
  const elsewhere = repoGroups.length > 0 || inNeeds.size > 0;
  const recentHidden = unfiled.length === 0 && elsewhere;
  const shownIds = ids.filter((id) => id !== "recent" || !recentHidden);
  const move = (id: string, onto: string, after: boolean) => {
    if (id === onto) return;
    const rest = ids.filter((x) => x !== id);
    rest.splice(rest.indexOf(onto) + (after ? 1 : 0), 0, id);
    setOrder(rest);
    saveSectionOrder(rest);
  };

  const blocks = new Map<string, ReactNode>();
  const groupMenus = new Map<string, MenuItem[]>();
  if (p.projects.length > 0)
    blocks.set(
      "projects",
      // Each project as its own named group, with no "Projects" heading over them (Arun, 2026-11-19: "get rid of this extra
      // projects thing ... since there is already the named project there"). A new one: right-click the list, a session's Move to
      // project, or a session dropped on New project.
      <>
        {p.projects.map((proj) => {
          const items = sorted.filter((r) => r.projectId === proj.id && !r.pinnedAt && !inNeeds.has(r.sid));
          // The new session about to go in it (its "New session here"): drawn in it, so it's plain where it will go (Arun, 2026-10-28: "TEST EVERYTHING… EVERY INTERACTION, EVERY VISUAL").
          const draft = p.draftProject === proj.id;
          const open = !proj.collapsed || draft;
          const isRenaming = renaming?.kind === "project" && renaming.id === proj.id;
          const word = dupWord({ name: proj.name, folder: projFolder(proj) });
          const mixed = new Set(items.flatMap((r) => (r.repos?.[0] ? [homeKey(r)] : []))).size > 1;
          return (
            <div key={proj.id} className="sb-tray sb-card sb-proj-card" data-folded={!open || undefined} {...dropZone(proj.id, !open)}>
              <div className="group/label sb-has-acts relative flex items-center">
                <div
                  data-proj-head={proj.id}
                  className="sb-head"
                  role="button"
                  tabIndex={0}
                  aria-expanded={open}
                  onClick={() => !isRenaming && p.updateProject(proj.id, { collapsed: !proj.collapsed })}
                  onKeyDown={(e) => activates(e) && !isRenaming && p.updateProject(proj.id, { collapsed: !proj.collapsed })}
                  onDoubleClick={() => setRenaming({ kind: "project", id: proj.id })}
                  onContextMenu={(e) => {
                    if (isRenaming) return;
                    e.preventDefault();
                    setProjectCtx({ id: proj.id, x: e.clientX, y: e.clientY });
                  }}
                >
                  <span className="sb-mark" aria-hidden>
                    <Icon name={open ? "folderOpen" : "folder"} size={14} />
                  </span>
                  {isRenaming ? (
                    <InlineEdit
                      className="sb-rename"
                      value={proj.name}
                      maxLength={40}
                      onSave={(name) => {
                        p.updateProject(proj.id, { name });
                        setRenaming(null);
                      }}
                      onCancel={() => {
                        // Escape on a project just made takes it away again: it had stayed as "New project" (Arun, 2026-10-28: "TEST EVERYTHING… EVERY INTERACTION, EVERY VISUAL").
                        if (renaming?.fresh && !items.length) p.deleteProject(proj.id);
                        setRenaming(null);
                      }}
                    />
                  ) : (
                    <span className="sb-head-name" title={proj.folder ?? proj.name}>
                      {proj.name}
                    </span>
                  )}
                  {word && !isRenaming && <span className="sb-dup-word">{word}</span>}
                  <ChevronRightIcon className={`sb-fold-chev ${open ? "rotate-90" : ""}`} />
                  {/* Its count at the right, as every group's (Arun, 2026-11-19: "move the numbers ... on the right of section too"),
                      after how it stands while it is folded; under the pointer, New thread and ⋯ in their place. */}
                  {!isRenaming && (
                    <span className="sb-head-end">
                      {!open && ((w) => <GroupState working={items.filter((c) => p.attention.working.has(c.sid)).length} needs={w.length} listed={w.filter((r) => inNeeds.has(r.sid)).length} />)(sorted.filter((r) => r.projectId === proj.id && needSet.has(r.sid)))}
                      {items.length > 0 && <span className="sb-group-count">{tops(items).length}</span>}
                    </span>
                  )}
                </div>
                {!isRenaming && (
                  <span className="sb-head-acts">
                    <button type="button" className="icon-btn tiny" aria-label={`${isLocal() ? "New thread" : "New session"} in ${proj.name}`} title={`${isLocal() ? "New thread" : "New session"} in ${proj.name}`} onClick={() => p.onNew(proj.id)}>
                      <Icon name="plus" size={14} />
                    </button>
                    <MenuButton label={`${proj.name} actions`} items={() => projectMenu(proj, items.length)} />
                  </span>
                )}
              </div>
              <Fold open={open}>
                {/* Nothing in it yet: one dashed slot with New thread, so the project isn't just a name (Arun, 2026-11-27, the mock). */}
                {items.length === 0 && !draft ? (
                  <div className="sb-card-empty">
                    <span>Start the first one here</span>
                    <button type="button" onClick={() => p.onNew(proj.id)}>
                      <PlusIcon aria-hidden />
                      {isLocal() ? "New thread" : "New session"}
                    </button>
                  </div>
                ) : (
                  <div className="sb-rows">
                    {draft && (
                      <div className="dass-row sb-row" data-active="true" aria-current="page">
                        <span className="sb-lead">
                          <IdleRing label={false} />
                        </span>
                        <span className="dass-row-title">{isLocal() ? "New thread" : "New session"}</span>
                        <div className="sb-row-branch">
                          <span className="sb-branch">Draft</span>
                        </div>
                      </div>
                    )}
                    {/* A project you made can hold threads from several folders: then its rows say theirs, by its tile. */}
                    <CardRows rows={items} row={(r, kid) => row(r, { kid, lane: mixed })} active={p.activeSid} stand={standOf} />
                  </div>
                )}
              </Fold>
            </div>
          );
        })}
      </>,
    );
  for (const g of repoGroups) {
    const id = `repo:${g.key}`;
    const shown = folderName({ name: g.name, path: "" });
    const word = dupWord({ name: shown, folder: ownFolder(g.chats) });
    // Home's box, in the folder its newest thread works in: the one new-thread screen (the 2026-12-09 audit's fix 7).
    const at = isLocal() ? [...g.chats].filter((c) => c.repos?.[0]?.path).sort((a, b) => b.openedAt - a.openedAt)[0]?.repos?.[0]?.path : undefined;
    const newIn = at ? () => newThreadHome(at) : undefined;
    // Its place among the groups that show, which a drag of its head changes too, for the keyboard: an empty Recent, left out of the
    // list, is no place to move past (2026-12-22 review: Move down on the last project swapped it with the hidden Recent, seen to do nothing).
    const nth = shownIds.indexOf(id);
    groupMenus.set(id, [
      newIn && { label: "New thread here", icon: "plus", onSelect: newIn },
      newIn && { heading: "" },
      { label: "Move up", icon: "arrowUp", disabled: nth < 1, onSelect: () => move(id, shownIds[nth - 1]!, false) },
      { label: "Move down", icon: "arrowDown", disabled: nth < 0 || nth >= shownIds.length - 1, onSelect: () => move(id, shownIds[nth + 1]!, true) },
    ]);
    blocks.set(
      id,
      <div className="sb-folder-drop" {...folderZone(g.key, ownFolder(g.chats))}>
      <Group
        label={
          <>
            <span className="sb-mark"><RepoTile name={shown} folder={keyFolder(g.key)} /></span>
            {/* A coding app's scratch folder by a person's name for it, not "scratch-2026-11-03-c0317b" (Arun's e2e pass, 2026-11-04). */}
            <span className="sb-head-name" title={((f) => (f ? `${shown}\n${f}` : shown))(ownFolder(g.chats))}>{shown}</span>
            {word && <span className="sb-dup-word">{word}</span>}
          </>
        }
        fold={id}
        className="sb-card"
        count={tops(g.chats).length}
        status={((w) => <GroupState working={g.chats.filter((c) => p.attention.working.has(c.sid)).length} needs={w.length} listed={w.filter((c) => inNeeds.has(c.sid)).length} />)(loose.filter((c) => needSet.has(c.sid) && homeKey(c) === g.key))}
        drag={dragSection(id)}
        onMenu={(e) => {
          e.preventDefault();
          setGroupCtx({ id, x: e.clientX, y: e.clientY });
        }}
        action={
          <>
            {newIn && (
              <button type="button" className="icon-btn tiny" title={`New thread in ${shown} (${shortcut("⌘N")})`} aria-label={`New thread in ${shown}`} onClick={newIn}>
                <Icon name="plus" size={14} />
              </button>
            )}
            <MenuButton label={`${shown} actions`} items={() => groupMenus.get(id)!} />
          </>
        }
      >
        <CardRows rows={g.chats} row={(x, kid) => row(x, { kid })} active={p.activeSid} stand={standOf} />
        {(linkedBy.get(g.key) ?? []).map((x) => row(x, { linkedFrom: homeName(x)! }))}
      </Group>
      </div>,
    );
  }
  blocks.set(
    "recent",
    <div className="sb-recent-drop rounded-lg" data-idle-hidden={recentHidden || undefined} {...dropZone(null)}>
      <Group label={<><span className="sb-mark"><Icon name="chat" size={14} /></span><span className="sb-head-name">Recent</span></>} fold="recent" count={tops(unfiled).length} status={<GroupState working={unfiled.filter((c) => p.attention.working.has(c.sid)).length} />} drag={dragSection("recent")}>
        {unfiled.length === 0 && !elsewhere ? <p className="sb-none">{isLocal() ? "Threads you start appear here." : "Sessions you start or join appear here."}</p> : ((n) => n.top.map((r) => n.row(r)))(nested(unfiled, (x, kid) => row(x, { kid }), p.activeSid, standOf))}
      </Group>
    </div>,
  );
  const newProjectTarget = (
    <div className="sb-drop-new" {...newProjectZone}>
      <PlusIcon aria-hidden="true" />
      <span>New project</span>
    </div>
  );

  // The Team tab (Teammates.tsx): the sidebar is the team, not the sessions.
  if (teamTab && !isLocal()) return <div className="sb-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1"><SidebarTeammates identity={p.identityForApi} onOpen={p.onOpen} activeSid={p.activeSid} needs={p.attention.items} marks={p.attention.needs} /></div>;
  return (
    <>
    <div
      ref={flip}
      className="sb-scroll sb-threads"
      onPointerEnter={() => setPointerIn(true)}
      // Not as a drag starts: Chromium ends the pointer then (pointercancel, then leave), and the list re-sorted under the thread being
      // carried. Picked up, its button is still down; let go outside the list, the order is let go then.
      onPointerLeave={(e) => !e.buttons && setPointerIn(false)}
      onDragEnd={(e) => !e.currentTarget.contains(document.elementFromPoint(e.clientX, e.clientY)) && setPointerIn(false)}
      onFocus={() => setFocusIn(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setFocusIn(false)}
      onContextMenu={(e) => {
        if (e.isDefaultPrevented()) return;
        e.preventDefault();
        setPanelCtx({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className="flow-root">
      {linkFor && (
        <Suspense fallback={null}>
          <LinkedThreadDialog title={linkFor.alias || linkFor.title} parent={linkFor.sid} identity={p.identityForApi} send={(cmd) => groupAct(linkFor.sid, linkFor.invite, { ...cmd, type: undefined })} onClose={() => setLinkFor(null)} />
        </Suspense>
      )}
      {confirmUI}
      {projectCtx &&
        (() => {
          const proj = p.projects.find((x) => x.id === projectCtx.id);
          if (!proj) return null;
          return <ContextMenu at={projectCtx} items={() => projectMenu(proj, sorted.filter((r) => r.projectId === proj.id).length)} onClose={() => setProjectCtx(null)} />;
        })()}
      {groupCtx && groupMenus.has(groupCtx.id) && <ContextMenu at={groupCtx} items={() => groupMenus.get(groupCtx.id)!} onClose={() => setGroupCtx(null)} />}
      {panelCtx && (
        <ContextMenu
          at={panelCtx}
          items={() => [
            { label: "New project", icon: "folder", onSelect: newProject },
            { label: isLocal() ? "New thread" : "New session", icon: "compose", onSelect: () => p.onNew() },
          ]}
          onClose={() => setPanelCtx(null)}
        />
      )}
      {filter !== "all" ? (
        (() => {
          const shown = sorted.filter((r) => (filter === "needs" ? needSet.has(r.sid) : filter === "working" ? p.attention.working.has(r.sid) : isDone(r.sid)));
          return shown.length ? (
            <>
              {/* Which filter is on, over what it lets through: the rest of the list had gone with only the lit button to say why. */}
              <div className="sb-filter-head">
                <span>{SB_FILTER_WORD[filter]}</span>
                <button type="button" className="sb-filter-all" onClick={() => setFilter("all")}>
                  Show all
                </button>
              </div>
              <div className="sb-rows">{shown.map((r) => row(r, { lane: true }))}</div>
            </>
          ) : (
            <p className="sb-filter-none">
              {filter === "needs" ? "Nothing needs you." : filter === "working" ? "Nothing is working now." : "Nothing new since you looked."}{" "}
              <button type="button" className="tm-link" onClick={() => setFilter("all")}>
                Show all
              </button>
            </p>
          );
        })()
      ) : (
      <>
      {needing.length > 0 && (
        <Group
          label={<><span className="sb-mark sb-needs-icon" aria-hidden><Icon name="clock" size={14} /></span><span className="sb-head-name">Needs you</span></>}
          fold="needs"
          count={needing.length}
          action={
            <button type="button" className="icon-btn tiny" title="Close until something new waits on you" aria-label="Close Needs you" onClick={dismissNeeds}>
              <Icon name="x" size={14} />
            </button>
          }
          className="sb-group-needs"
        >
          {((n) => n.top.map((r) => n.row(r)))(nested(needingFamily, (r, kid) => row(r, { compact: true, lane: true, kid }), p.activeSid, standOf))}
        </Group>
      )}
      {pinnedShown.length > 0 && (
        <Group
          label={<><span className="sb-mark" aria-hidden><Icon name="pin" size={14} /></span><span className="sb-head-name">Pinned</span></>}
          fold="pinned"
          count={pinnedShown.length}
          status={<GroupState working={pinnedShown.filter((c) => p.attention.working.has(c.sid)).length} />}
        >
          <div className="sb-rows sb-pin-zone" {...pinZone}>
            {pinnedShown.map((r) => row(r, { lane: true }))}
          </div>
        </Group>
      )}
      {/* While a session is carried, a New project target: under Projects, or at the top when there are none yet. */}
      {!ids.includes("projects") && newProjectTarget}
      {ids.map((id) => (
        <div
          key={id}
          className={`${dragSec === id ? "opacity-50" : ""} ${secOver?.id === id && dragSec !== id ? (secOver.after ? "border-b-2 border-sidebar-ring" : "border-t-2 border-sidebar-ring") : ""}`}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(SECTION_TYPE)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            const r = e.currentTarget.getBoundingClientRect();
            const after = e.clientY > r.top + r.height / 2;
            if (secOver?.id !== id || secOver.after !== after) setSecOver({ id, after });
          }}
          onDrop={(e) => {
            const from = e.dataTransfer.getData(SECTION_TYPE);
            if (!from) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            move(from, id, e.clientY > r.top + r.height / 2);
            setDragSec(null);
            setSecOver(null);
          }}
        >
          {blocks.get(id)}
          {id === "projects" && newProjectTarget}
        </div>
      ))}
      </>
      )}
      {picked.size > 0 && <PickBar picked={[...picked].map((sid) => p.recents.find((r) => r.sid === sid)).filter((r): r is RecentSession => !!r)} projects={p.projects} ask={ask} onDone={() => setPicked(new Set())} update={p.updateRecent} remove={p.removeRecent} del={p.deleteSession} createProject={p.createProject} setRenaming={setRenaming} />}
      </div>
    </div>
    <ListThumb of={flip} />
    </>
  );
}

/**
 * One session: its state, its name and when you were last in it, and under them in one quiet line what it is doing. Compact
 * (in Needs you) it is the name and what waits on you.
 */
/**
 * Several threads picked at once, and what can be done to all of them (Arun, 2026-11-19: "Select several at once"): pin or unpin,
 * settle, move to a project or a new one, delete. Deleting asks once for all of them: yours go for everyone in them, anyone else's
 * only leave your list. At the list's foot while any are picked; × or Escape lets them go.
 */
function PickBar({ picked, projects, ask, onDone, update, remove, del, createProject, setRenaming }: { picked: RecentSession[]; projects: Project[]; ask: (c: Confirmation) => void; onDone: () => void; update: (sid: string, patch: Partial<RecentSession>) => void; remove: (sid: string) => void; del: (sid: string) => Promise<string | void>; createProject: (name: string) => string; setRenaming: (r: Renaming) => void }) {
  const n = picked.length;
  const allPinned = picked.every((r) => r.pinnedAt);
  const now = Date.now();
  const mine = picked.filter((r) => r.role === "owner");
  const each = (patch: (r: RecentSession, i: number) => Partial<RecentSession>) => (picked.forEach((r, i) => update(r.sid, patch(r, i))), onDone());
  const moveTo = (id: string | undefined) => each(() => ({ projectId: id }));
  return (
    <div className="sb-pickbar" role="toolbar" aria-label={`${n} selected`}>
      <span className="sb-pick-n">{n} selected</span>
      <button type="button" className="icon-btn tiny" title={allPinned ? "Unpin" : "Pin to top"} aria-label={allPinned ? "Unpin them" : "Pin them to the top"} onClick={() => each((_, i) => (allPinned ? { pinnedAt: undefined } : { pinnedAt: now + i, snoozedUntil: undefined, settledAt: undefined }))}>
        <Icon name="pin" size={14} />
      </button>
      <MenuButton
        label="Move them to a project"
        icon="folder"
        items={() => [
          { heading: "Move to project" },
          ...projects.map((proj): MenuItem => ({ label: proj.name, icon: "folder", checked: picked.every((r) => r.projectId === proj.id), onSelect: () => moveTo(proj.id) })),
          {
            label: "New project",
            icon: "plus",
            onSelect: () => {
              const id = createProject("New project");
              moveTo(id);
              setRenaming({ kind: "project", id, fresh: true });
            },
          },
          picked.some((r) => r.projectId) ? { label: "Out of their project", icon: "x", onSelect: () => moveTo(undefined) } : null,
        ]}
      />
      <button
        type="button"
        className="icon-btn tiny sb-pick-del"
        title="Delete"
        aria-label="Delete them"
        onClick={() =>
          ask({
            title: `Delete ${n} thread${n === 1 ? "" : "s"}?`,
            body: mine.length === n ? "They're deleted for everyone in them, with their history and files. This can't be undone." : mine.length ? `The ${mine.length} that are yours are deleted for everyone in them, with their history and files; the others only leave your list. This can't be undone.` : "They only leave your list: they're other people's.",
            action: mine.length ? "Delete" : "Remove",
            // All at once, each off the list as it is asked (App.tsx deleteSession); one refused comes back and says why.
            onConfirm: () => {
              for (const r of picked) {
                if (r.role === "owner") void del(r.sid).then((e) => e && sayNotice(e));
                else remove(r.sid);
              }
              onDone();
            },
          })
        }
      >
        <Icon name="trash" size={14} />
      </button>
      <button type="button" className="icon-btn tiny sb-pick-x" title="Done (Esc)" aria-label="Let them go" onClick={onDone}>
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

/** What the Code list shows: everything, or only what needs you, works, or finished unseen. */
type SbFilter = "all" | "needs" | "working" | "unread";
const FILTER_KEY = "friday.sidebar.filter";
/** The list's filter, set from the filter button beside New thread (Head) and read by the list, kept in this browser. */
let sbFilterNow: SbFilter = (() => {
  try {
    const v = localStorage.getItem(FILTER_KEY);
    return v === "needs" || v === "working" || v === "unread" ? v : "all";
  } catch {
    return "all";
  }
})();
const sbFilterWatch = new Set<() => void>();
function setSbFilter(f: SbFilter) {
  sbFilterNow = f;
  try {
    localStorage.setItem(FILTER_KEY, f);
  } catch {
    /* this window only */
  }
  for (const w of sbFilterWatch) w();
}
function useSbFilter(): SbFilter {
  return useSyncExternalStore(
    (f) => (sbFilterWatch.add(f), () => void sbFilterWatch.delete(f)),
    () => sbFilterNow,
  );
}

/** A row's time in words, for its tooltip: "Working for 4m", "Waiting on you since just now", "Finished 12m ago". */
/**
 * A count that moves to its new value rather than snapping (spec 13: "Counts, new rows and moving cards snap"): counted through in
 * 450ms, eased out, as the motion library's AnimatedNumber does, without that library on the first load (test/client-bundle.test.ts
 * keeps it out). Drawn first as it is; with less motion asked for, it changes at once.
 */
function MovingCount({ n, className }: { n: number; className: string }) {
  const [shown, setShown] = useState(n);
  const from = useRef(n);
  useEffect(() => {
    const start = from.current;
    from.current = n;
    if (start === n || reducedMotion()) return void setShown(n);
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 450);
      setShown(Math.round(start + (n - start) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return <span className={`${className} tabular-nums`}>{shown}</span>;
}

/** The sessions the sidebar has drawn a row for since it opened: a row not among them is new, and rises in (ChatRow `fresh`). */
const seenRows = new Set<string>();



/**
 * How a run that isn't working ended, for the row's time: stopped by someone, on an error, or out of usage are not "Finished" (spec 13
 * polish: a stopped row's time read "Finished just now" while its marks and the side panel said "Stopped").
 */
const endWord = (crew: Crew | null | undefined) => {
  const a = crew?.agents ?? [];
  return a.some((x) => x.state === "failed") ? "Stopped on an error" : a.length && onlyLimited(a) ? "Out of usage" : a.some((x) => x.state === "stopped") && !a.some((x) => x.state === "done") ? "Stopped" : "Finished";
};
const stateFor = (st: "needs" | "working" | "done", t: string, ended = "Finished") =>
  // Out of usage still is: "since just now", "for 4m", as a wait is said.
  st === "done" && ended !== "Out of usage" ? `${ended} ${t === "now" ? "just now" : `${t} ago`}` : `${st === "needs" ? "Waiting on you" : st === "working" ? "Working" : ended} ${t === "now" ? "since just now" : `for ${t}`}`;

const NO_PRS: string[] = [];

/** How long a turn has run, ticking, as a clock: "2:14", and past the hour "1h 5m" (step-words.ts runClock). */
// It keeps the room of its widest reading under the hour ("00:00"), so "9:59" to "10:00" moves nothing in its row (2026-12-22 review:
// the clock left the row at 10:00 and the pull request slid 33px). Past the hour its room grows once, and the row is fitted again.
function RowClock({ since }: { since: number }) {
  const s = Math.max(0, Math.floor((useSecond() - since) / 1000));
  const hours = s >= 3600;
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => void (hours && fitLater(ref.current?.closest(".sb-row-branch"))), [hours]);
  return (
    <span ref={ref} className="sb-clock" title="How long it has been at it">
      <span className="sb-clock-room" aria-hidden="true">{hours ? "00h 00m" : "00:00"}</span>
      <span>{hours ? runClock(s * 1000) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</span>
    </span>
  );
}

/** What waits on you, as a row says it: "Claude Code wants to run `npm test`" is "Wants to run npm test" beside Claude Code's mark. */
const askWords = (n: Attention) => {
  const t = shortPaths(n.text).replace(/`/g, "");
  return n.agent && t.startsWith(`${n.agent} `) ? t[n.agent.length + 1]!.toUpperCase() + t.slice(n.agent.length + 2) : t;
};

/**
 * A row drawn again only when what it shows changes, not on every change of the sidebar (opening another session redrew every
 * row, about 1,300 components a switch; Arun, 2026-12-06: "Yes make switching sessions faster"). Its clicks reach the sidebar's
 * handlers of now through `act`, so the ones a row kept from its last draw are as good as new ones.
 */

/** Linked threads as filed with their parent (Sidebar's filedWith), kept while neither row changes. */
const filedRows = new Map<string, { r: RecentSession; up: RecentSession; out: RecentSession }>();

const LinkedThreadDialog = lazy(() => import("./second-writer-offer.js").then((m) => ({ default: m.LinkedThreadDialog })));

const ChatRow = memo(ChatRowView, (a, b) => {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof typeof a>) {
    if (a[k] !== b[k] && !(typeof a[k] === "function" && typeof b[k] === "function")) return false;
  }
  return true;
});

function ChatRowView({
  r,
  me,
  active,
  renaming,
  label,
  preview,
  working,
  onOpen,
  onRename,
  onCancelRename,
  renamingBranch = false,
  onRenameBranch,
  onPin,
  menu,
  compact = false,
  needs = null,
  checking,
  summary = null,
  crew = null,
  quiet,
  since,
  prs = [],
  pr = null,
  waiting = false,
  facts = null,
  picked = false,
  onPick,
  lane,
  laneFolder,
  kid = false,
  linkedFrom,
  onLink,
  rollup,
}: {
  /** Its linked threads' state that matters, on its own ring (the roll-up): one needs you, or failed. */
  rollup?: "needs" | "failed" | undefined;
  /** Another thread dropped on this row: it becomes a linked thread of this one (spec 31 phase 3; the link only groups threads). */
  onLink?: ((child: string) => void) | undefined;
  /** In a list of several projects (Needs you, Pinned, a filter): its own project's name, for its tile. */
  lane?: string | undefined;
  /** Its project's folder, when that is the second project shown by its name: its tile's colour is its own. */
  laneFolder?: string | undefined;
  /** Under its parent's row, as one of its linked threads: one line. */
  kid?: boolean;
  /**
   * Shown on the card of a repo it also works in, not its own (Arun, 2026-11-30: "list the multi-repo thread under each project in
   * the sidebar too", mock B in Friday Work HQ/product/designs/2026-11-30-sessions-plus/sidebar-repos.html): its home's name. A
   * quieter row at the card's end: its live ring, dimmed, its home named under it with a link; it opens the same thread, but the
   * row on its home card is the one marked open, carried or scrolled to.
   */
  linkedFrom?: string;
  /** Its latest pull request and whether it merged (attention.ts SessionPr): a finished row with one says where it stands. */
  pr?: SessionPr | null;
  /** Picked with others, to act on together (SessionList's pickWith). */
  picked?: boolean;
  /** A click with ⌘, Ctrl or Shift picks it rather than opening it: true when it did. */
  onPick?: (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => boolean;
  /** Its folder, branch and change size now (attention.ts rowFactsOf): the line under its name. */
  facts?: RowFacts | null;
  /** The Needs you page lists something of it that isn't put off (Attention.tsx needSids): its ring says so, and only then. */
  waiting?: boolean;
  /** The pull requests it opened (projection.ts prs): a mark on its row, each on hover (SessionPrs.tsx). */
  prs?: string[];
  /** Asleep (snoozed or settled): this in place of what is going on, since nothing is. */
  quiet?: string;
  /** Since when it has stood as it does (attention.ts sinceOf): its time is that, not when you last opened it. */
  since?: number | undefined;
  summary?: SessionSummary | null;
  /** Its agents and where each stands (attention.ts crewOf). */
  crew?: Crew | null;
  r: RecentSession;
  me: string;
  active: boolean;
  renaming: boolean;
  label: string;
  preview: Preview | null;
  working: Working | null;
  needs?: Attention | null;
  /** Its work being checked now, its turn over (checking-now.ts): the Checking mark and a clock in Working's place. */
  checking?: CheckingNow | undefined;
  compact?: boolean;
  onOpen: () => void;
  onRename: (alias: string) => void;
  onCancelRename: () => void;
  /** Its branch being renamed on its branch line (the row menu's Rename branch). */
  renamingBranch?: boolean;
  onRenameBranch?: (name: string) => void;
  /** Pin it to the top, or let it go back: the row's time turns into this on hover (Herdr, 2026-11-01). */
  onPin: () => void;
  menu: () => MenuItem[];
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  // A linked row is never the one marked open: its home row is.
  if (linkedFrom) active = false;
  // On its home row, the other repos it works in as small tiles (mock B), so a glance says it reaches beyond this card.
  const home = r.repos?.[0]?.name;
  const also = linkedFrom ? [] : [...new Set((r.repos ?? []).slice(1).filter((u) => !u.made && u.name !== home).map((u) => folderName({ name: u.name, path: "" })))];
  // Ticks a minute at a time, for "no update in 14m" and when a quiet agent's ring turns dashed.
  const now = useNow(30_000);
  const quietRing = working && !needs && crewQuiet(crew, now) && working.heardAt ? quietFor(working.heardAt, now) : undefined;
  const short = !needs && waiting && stoppedShort(crew, working);
  const state = needs || short || (waiting && !working) || rollup ? "needs" : working ? "working" : checking ? "checking" : "idle";
  // Checking: a clock that ticks each second, as Working's does.
  const tick = useNow(state === "checking" ? 1000 : 3_600_000);
  // Its agents finished while you were elsewhere, and you haven't opened it since (unread.ts).
  const unread = useUnread().has(r.sid) && !active && state === "idle";
  // Where it works: the branch its agents are on now (attention.ts rowFactsOf), else what this list remembered when it was last open;
  // on one of Friday's spare copies, or in a folder with no branch, the folder; in no folder at all, how long ago it was. In a list of several projects, where its project's tile
  // is beside it, "main" says less than the project's name does. "friday/" is left off, and is in the tooltip.
  const repo = r.repos?.find((u) => u.branch) ?? r.repos?.[0];
  const anyBranch = facts?.branch || repo?.branch || "";
  const folder = facts?.folder || repo?.name || "";
  const where = !anyBranch || anyBranch === "HEAD" || spareBranch(anyBranch) || (lane && /^(?:main|master|trunk)$/.test(anyBranch)) ? lane || (folder && folderName({ name: folder, path: "" })) : anyBranch.replace(/^friday\//, "");
  const diffN = (facts?.added ?? 0) + (facts?.removed ?? 0);
  // What it asks, said on its second line: the ring's own words, without its agent's name, which its tool's mark at the end says. A
  // run stopped on an error keeps its branch and diff, as drawn: its red ring says it failed, and its tip says how.
  const stopped = needs?.kind === "stopped";
  const asks = needs && !stopped ? askWords(needs) : short ? crew!.agents.find((x) => x.state === "short")!.word : "";
  // How long it has stood as it does, short ("4m", "2h"), on a linked thread's row.
  const age = state === "checking" && checking ? checkingWord(checking, tick) : relTime(since ?? r.openedAt);
  // At work, and not stopped or quiet.
  const live = !!working && !needs && !quiet && !short;
  const clock = live && !r.machine && !!working.startedAt;
  // Its agent works in a Docker sandbox (Arun, 2026-12-01: "what coding sessions are running on a docker sandbox").
  const boxed = r.sandbox && (
    <span className="sb-sandbox" title="Runs in a Docker sandbox">
      <Icon name="box" size={12} />
      <span className="sr-only">, in a sandbox</span>
    </span>
  );
  // The computer it runs on, by its mark (its name in the tip and to a screen reader), and by name too where the line has room.
  const onMachine = (named: boolean) =>
    r.machine && (
      <span className="sb-running-on" title={`Running on ${r.machine}`}>
        <Icon name="monitor" size={12} />
        <span className="sr-only">Running on {r.machine}, </span>
        {named && <span className="sb-running-on-name" aria-hidden="true">{r.machine}</span>}
      </span>
    );
  const others = also.length > 0 && (
    <span className="sb-also" title={`Also works in ${also.join(", ")}`}>
      {also.slice(0, 2).map((n) => <RepoTile key={n} name={n} />)}
      {also.length > 2 && <span className="sb-also-more">+{also.length - 2}</span>}
    </span>
  );
  const names = crew?.agents.map((x) => agentWord(x.name.replace(/^[^']+'s /, ""), x.tool)) ?? [];
  // The row's end: its coding tools' marks, up to four and +N, in one column down the list; on hover ⋯ stands in their place.
  const end = (
    <span className="sb-row-end">
      {!!crew?.agents.length && <CrewTools className="sb-where-tools" size={13} agents={(kid ? crew.agents.slice(0, 1) : crew.agents).map((x) => ({ key: x.lane, tool: x.tool, face: x.face }))} names={names} label={crew.agents.map((x, i) => `${names[i]}: ${x.state === "working" ? liveWords(x) : x.word}`).join(", ")} />}
      {!renaming && <MenuButton className="sb-act sb-row-more" label={`Actions for ${label}`} items={menu} onOpenChange={setMenuOpen} />}
    </span>
  );
  // Finished with a pull request: where that stands, from the PR watch's latest read (prWatch.ts), else open or merged.
  // A row new since the list was first drawn rises into place (tm-rise); the rows there at the start just are.
  const [fresh] = useState(() => seenRows.size > 0 && !seenRows.has(r.sid));
  useEffect(() => void seenRows.add(r.sid), [r.sid]);
  const ref = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  useRowFit(line);
  // The open session is scrolled into view when it changes, so the list always shows where you are.
  useEffect(() => {
    if (active && !compact) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active, compact]);
  return (
    <div
      ref={ref}
      className={`dass-row sb-row${kid ? " sb-kid" : ""}${linkedFrom ? " sb-linked" : ""}`}
      {...(linkedFrom ? { "data-linked-sid": r.sid } : { "data-sid": r.sid })}
      data-flip={`${linkedFrom ? `k${linkedFrom}` : compact ? "n" : "l"}:${r.sid}`}
      data-active={active}
      data-unread={unread || undefined}
      data-menu={menuOpen || !!ctx}
      data-picked={picked || undefined}
      data-fresh={fresh || undefined}
      data-live={live || undefined}
      data-needs={state === "needs" || undefined}
      role="button"
      tabIndex={0}
      aria-current={active ? "page" : undefined}
      draggable={!renaming && !linkedFrom}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, r.sid);
        // A small image of its name, not the whole row; remembered while it is carried (thread-drag.ts).
        startThreadDrag(e.dataTransfer, r, label);
        // And as a thread, for a coding thread's tab groups to open beside its own chat (TabGroups.tsx, mock o3).
        threadDrag(e.dataTransfer, r.sid, r.invite);
        e.dataTransfer.effectAllowed = "move";
        markDragging(e.currentTarget);
      }}
      onDragOver={(e) => {
        // A pinned thread over another pinned row is put in another order there (the pin zone's line above or below), not linked.
        if (!onLink || !e.dataTransfer.types.includes(DRAG_TYPE) || pinReorder(e.currentTarget)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "link";
        e.currentTarget.setAttribute("data-link-drop", "");
      }}
      onDragLeave={(e) => e.currentTarget.removeAttribute("data-link-drop")}
      onDrop={(e) => {
        e.currentTarget.removeAttribute("data-link-drop");
        const child = onLink && !pinReorder(e.currentTarget) ? e.dataTransfer.getData(DRAG_TYPE) : "";
        if (!child || child === r.sid) return;
        e.preventDefault();
        e.stopPropagation();
        onLink!(child);
      }}
      onClick={(e) => !renaming && !onPick?.(e) && onOpen()}
      onKeyDown={(e) => {
        if (renaming || e.target !== e.currentTarget) return;
        // Up and down move through the sessions, Home and End to either end, as a list does (2026-10-27 audit: Tab was the
        // only way through a hundred of them).
        const move = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
        if (move !== undefined) {
          const rows = [...document.querySelectorAll<HTMLElement>(".dass-row")].filter((x) => x.getClientRects().length > 0);
          const at = rows.indexOf(e.currentTarget);
          const next = rows[Math.max(0, Math.min(rows.length - 1, Number.isFinite(move) ? at + move : move < 0 ? 0 : rows.length - 1))];
          if (next) (e.preventDefault(), next.focus());
          return;
        }
        if (activates(e)) onOpen();
      }}
      onContextMenu={(e) => {
        if (renaming) return;
        e.preventDefault();
        setCtx({ x: e.clientX, y: e.clientY });
      }}
      title={linkedFrom ? `${label}: started in ${linkedFrom}, works here too` : r.alias ? `${label} (${r.title})` : label}
    >
      {ctx && <ContextMenu at={ctx} items={menu} onClose={() => setCtx(null)} />}
      {/* The first line is how it stands and its name, nothing else, so a name is cut only by the row's own end (Arun, 2026-12-22, the
          sidebar he picked). New since you looked, or marked unread: its check solid and its name in semibold, with no dot of its own. */}
      <span className="sb-lead">
        {/* What it is on, or what it asks, in full on hover of its ring. */}
        <SessionRing idleRing state={state} crew={crew} working={working} unread={unread} stopped={stopped || (!needs && rollup === "failed")} quiet={quietRing} title={needs ? `${stopped ? "" : "Needs you: "}${shortPaths(needs.detail ?? needs.text)}` : working ? workingTitle(working, crew) : state === "checking" && checking ? checkingTitle(checking) : undefined} />
      </span>
      {renaming && !linkedFrom ? <InlineEdit className="sb-rename" value={label} onSave={onRename} onCancel={onCancelRename} caretAtEnd /> : <span className="dass-row-title">{label}{linkedFrom && <span className="sr-only">, from {linkedFrom}</span>}{unread && <span className="sr-only">, new since you looked</span>}{picked && <span className="sr-only">, selected</span>}</span>}
      {kid ? (
        // A linked thread under its parent: one line, its name, then its computer's mark, the other repos it works in, its age, its tool.
        <>
          {/* The same width on every row so they line up; the name on hover (Arun, 2026-12-18: "Change…" beside "ArunsMac…"). */}
          {r.machine && <span className="sb-on-machine" title={`Running on ${r.machine}`}><Icon name="monitor" size={12} /><span className="sr-only">, runs on <span className="sb-on-machine-name">{r.machine}</span></span></span>}
          {boxed}
          {others}
          {/* Being started on another computer: that computer, in the age's place, until its agent is there. */}
          <span className="sb-age" data-going={facts?.going ? "" : undefined}>{facts?.going || age}</span>
          {end}
        </>
      ) : (
        // The second line is where it works: its computer, its branch, then its changes, pull request and clock, and its tool at the end.
        // While it waits on you, what it asks instead: its branch and changes come back once you have answered.
        <div ref={line} className="sb-row-branch">
          {lane && <RepoTile name={lane} folder={laneFolder} />}
          <span className="sb-where">
            {linkedFrom ? (
              // Started in another project: its computer and sandbox marks, then that project's name.
              <>{onMachine(false)}{boxed}<Icon name="link" size={12} /><span className="sb-branch" aria-hidden="true">{linkedFrom}</span></>
            ) : renamingBranch ? (
              // Its branch being renamed takes the line, even while it asks: what it asks comes back after.
              <>{onMachine(true)}<InlineEdit className="sb-rename sb-branch-rename" value={anyBranch} label="Branch name" onSave={(v) => onRenameBranch?.(v)} onCancel={onCancelRename} caretAtEnd /></>
            ) : asks ? (
              // Asking: where it would run that, by its marks, then the words.
              <>{onMachine(false)}{boxed}<span className="sb-branch sb-asks" title={needs ? shortPaths(needs.detail ?? needs.text) : asks}>{asks}</span></>
            ) : (
              <>{onMachine(true)}<span className="sb-branch" title={anyBranch || undefined}>{where || agoWords(since ?? r.openedAt)}</span></>
            )}
            {/* Over the branch's end as the pointer comes, which fades under it: nothing in the row moves or is cut again. */}
            {!renaming && !renamingBranch && (
              <button
                type="button"
                className="sb-act sb-row-pin"
                data-pinned={!!r.pinnedAt || undefined}
                aria-label={r.pinnedAt ? `Unpin ${label}` : `Pin ${label} to the top`}
                aria-pressed={!!r.pinnedAt}
                title={r.pinnedAt ? "Unpin" : "Pin to top"}
                onClick={(e) => (e.stopPropagation(), onPin())}
              >
                <Icon name="pin" size={13} />
              </button>
            )}
          </span>
          {!asks && !linkedFrom && !renamingBranch && (!!boxed || !!others || diffN > 0 || prs.length > 0 || clock) && (
            // What doesn't fit leaves whole, in sidebar-fit.ts's order, and gives its room to the branch: never a cut number.
            <span className="sb-facts">
              {others}
              {boxed}
              {diffN > 0 && (
                <span className="sb-diff" title={`${facts!.files} ${facts!.files === 1 ? "file" : "files"} changed, +${facts!.added.toLocaleString("en-US")} −${facts!.removed.toLocaleString("en-US")}`} aria-label={`${facts!.added} lines added, ${facts!.removed} taken out`}>
                  {/* Only the sides that moved: "+8 −0" spent a word of the line's room saying nothing. */}
                  {facts!.added > 0 && <span className="sb-add">{diffSide("+", facts!.added)}</span>}
                  {facts!.removed > 0 && <span className="sb-del">{diffSide("−", facts!.removed)}</span>}
                </span>
              )}
              <SessionPrBadge urls={prs} number mergedUrl={pr?.merged ? pr.url : undefined} landed={pr?.merged ? pr.landed : undefined} />
              {/* How long its turn has run, on the sidebar's one shared clock; left out where the line says which computer. */}
              {clock && <RowClock since={working.startedAt!} />}
            </span>
          )}
          {end}
        </div>
      )}
    </div>
  );
}

