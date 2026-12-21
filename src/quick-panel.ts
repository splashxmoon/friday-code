// The rules for the quick start panel (the docked chat after Start): where it docks, which thread tabs it holds, and what the shortcut does.
// Pure functions only, so the Electron window and the page share them and tests need no app.

export type Rect = { x: number; y: number; width: number; height: number };
export type Edge = "left" | "right" | null;
/** Where the panel was left: on which display, docked to an edge (or floating at x, y), and how big. */
export type PanelSpot = { display: number; edge: Edge; x: number; y: number; width: number; height: number };
export type TabState = "working" | "needs" | "done" | "failed";
/** One thread in the panel. `closedOn` marks a closed tab: the ask it was closed on, or "closed" when there was none. */
export type SideTab = { sid: string; invite: string; title: string; lane?: string; mate?: string; state: TabState; from: "box" | "elsewhere"; touched: number; closedOn?: string };

export const PANEL = { minW: 340, maxW: 640, defW: 400, minH: 320, snap: 24, maxTabs: 8, doneTtl: 86_400_000 };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, Math.max(lo, hi)));

/** The spot a dropped window takes: docked when it lands within the snap distance of a side, floating where it is otherwise. */
export function dockAfterDrag(win: Rect, workArea: Rect, display: number): PanelSpot {
  const left = win.x - workArea.x;
  const right = workArea.x + workArea.width - (win.x + win.width);
  const edge: Edge = left <= PANEL.snap ? "left" : right <= PANEL.snap ? "right" : null;
  return { display, edge, x: win.x, y: win.y, width: win.width, height: win.height };
}

/** The panel's rectangle on a display. Always fully inside the work area, whatever the saved spot says. */
export function panelBounds(spot: PanelSpot | null, d: { id: number; workArea: Rect }): Rect {
  const w = d.workArea;
  const mine = spot && spot.display === d.id ? spot : null;
  // Only a work area narrower than the minimum width can make it narrower than that.
  const width = Math.min(clamp(mine ? mine.width : PANEL.defW, PANEL.minW, PANEL.maxW), w.width);
  if (!mine || mine.edge === "right") return { x: w.x + w.width - width, y: w.y, width, height: w.height };
  if (mine.edge === "left") return { x: w.x, y: w.y, width, height: w.height };
  const height = Math.min(clamp(mine.height, PANEL.minH, w.height), w.height);
  return { x: clamp(mine.x, w.x, w.x + w.width - width), y: clamp(mine.y, w.y, w.y + w.height - height), width, height };
}

/** The tabs the person sees: closed ones are only remembered, so a closed thread's same ask does not bring it back. */
export function shown(tabs: SideTab[]): SideTab[] {
  return tabs.filter((t) => t.closedOn === undefined);
}

/** Adds a tab last, or updates it in place when its thread is already there. When full, the oldest done tab makes room; none done, it refuses. */
export function addTab(tabs: SideTab[], tab: SideTab): { tabs: SideTab[]; refused?: "full" } {
  const i = tabs.findIndex((t) => t.sid === tab.sid);
  if (i >= 0 && tabs[i]!.closedOn === undefined) return { tabs: tabs.map((t, j) => (j === i ? { ...tab } : t)) };
  const rest = i >= 0 ? tabs.filter((_, j) => j !== i) : tabs;
  if (shown(rest).length < PANEL.maxTabs) return { tabs: [...rest, { ...tab, closedOn: undefined }] };
  const oldest = shown(rest).filter((t) => t.state === "done").sort((a, b) => a.touched - b.touched)[0];
  if (!oldest) return { tabs, refused: "full" };
  return { tabs: [...rest.filter((t) => t !== oldest), { ...tab, closedOn: undefined }] };
}

/** Whether a tab for this thread (or a new one) would be taken, by addTab's own rule: the page refuses a ninth start before making the thread. */
export function canAdd(tabs: SideTab[], sid = ""): boolean {
  return !addTab(tabs, { sid, invite: "", title: "", state: "working", from: "box", touched: 0 }).refused;
}

/** What a thread just did, from any source. Working news never adds a tab; a closed tab returns only for a needs-you with a new ask. */
export function onNews(
  tabs: SideTab[],
  news: { sid: string; invite: string; title: string; state: TabState; ask?: string; lane?: string },
  now: number,
): SideTab[] {
  const old = tabs.find((t) => t.sid === news.sid);
  if (old && old.closedOn === undefined) {
    return tabs.map((t) => (t === old ? { ...t, state: news.state, title: news.title, touched: now } : t));
  }
  if (news.state === "working") return tabs;
  if (old && !(news.state === "needs" && news.ask !== undefined && news.ask !== old.closedOn)) return tabs;
  const fresh: SideTab = { sid: news.sid, invite: news.invite, title: news.title, state: news.state, from: old?.from ?? "elsewhere", touched: now };
  const lane = news.lane ?? old?.lane;
  if (lane) fresh.lane = lane;
  if (old?.mate) fresh.mate = old.mate;
  return addTab(tabs, fresh).tabs;
}

/**
 * A tab's dot as it stands now: what the panel's own attention read says (something waits on you, a run going, a run that hit an
 * error, its agents done) over the state stored with the tab, which moves only on news (needs and done), and a run too quick for
 * the main window to see working sends no done news at all. Read before attention answers: the stored one.
 */
export function liveState(stored: TabState, now: { needs: boolean; working: boolean; failed: boolean; done?: boolean }): TabState {
  if (now.needs) return "needs";
  if (now.working) return "working";
  if (now.failed) return "failed";
  if (now.done) return "done";
  return stored;
}

/**
 * A tab stored "working" that the panel's live read finds finished (liveState says done or failed): a run too quick for the main
 * window to see working sends no done news, so without this it stays working for good, never closes after 24 hours and never makes
 * room for a ninth start. Only "working" is settled: a live read never undoes an ask or moves a finished tab. Unchanged, the same array.
 */
export function settle(tabs: SideTab[], sid: string, state: TabState, now: number): SideTab[] {
  if (state !== "done" && state !== "failed") return tabs;
  const old = tabs.find((t) => t.sid === sid);
  if (!old || old.state !== "working") return tabs;
  return tabs.map((t) => (t === old ? { ...t, state, touched: now } : t));
}

/** Closes a tab, remembering the ask it was waiting on so the same ask does not reopen it. */
export function closeTab(tabs: SideTab[], sid: string, ask?: string): SideTab[] {
  return tabs.map((t) => (t.sid === sid && t.closedOn === undefined ? { ...t, closedOn: ask ?? "closed" } : t));
}

/** Drops done tabs untouched for a day, and closed records that old. Tabs that need you or are working stay. */
export function expire(tabs: SideTab[], now: number): SideTab[] {
  return tabs.filter((t) => !((t.state === "done" || t.closedOn !== undefined) && now - t.touched > PANEL.doneTtl));
}

/** What the shortcut does: open the box or the panel, then focus it, then collapse it to the pill. */
export function toggleAction(s: { visible: boolean; focused: boolean; hasTabs: boolean }): "show-box" | "show-panel" | "focus" | "collapse" {
  if (!s.visible) return s.hasTabs ? "show-panel" : "show-box";
  return s.focused ? "collapse" : "focus";
}

/**
 * What a start from the corner window does to the quick window (Fix it, Why?, or a quiet "just do"). A quiet one while you type in
 * the box goes to the corner window instead; any other quiet one starts out of sight, the window left as it is; the rest show the
 * box with the words, the page told of the new shape.
 */
export function openWithAction(s: { quiet: boolean; visible: boolean; shape: "box" | "panel" }): "corner" | "out-of-sight" | "box" {
  if (!s.quiet) return "box";
  return s.visible && s.shape === "box" ? "corner" : "out-of-sight";
}

/**
 * Where the page sends what main said on a show. To a box that is drawn; with none, a quiet start while the panel is drawn gets a
 * box out of sight to start it; anything else is kept for the box main is about to have drawn (it can say so before the page knows).
 */
export function shownRoute(front: { text?: string; go?: boolean; quiet?: boolean } | null, s: { listening: boolean; shape: "box" | "panel" }): "box" | "out-of-sight" | "keep" {
  if (s.listening) return "box";
  return front?.quiet && front.go && front.text && s.shape === "panel" ? "out-of-sight" : "keep";
}

/** A tab's title: its own, else the needs-you item's, else your own name for it or its title on your list, else attention's; "A thread" only when none has one. */
export function tabTitle(tab: SideTab, from: { need?: string; recent?: { title: string; alias?: string }; attention?: string }): string {
  const got = [tab.title, from.need, from.recent?.alias, from.recent?.title, from.attention].map((t) => t?.trim()).find(Boolean);
  return got || "A thread";
}

/** A title cut to 18 characters for its tab, with an ellipsis when cut. */
export function shortTitle(t: string): string {
  return t.length > 18 ? `${t.slice(0, 18).trimEnd()}…` : t;
}

/** Which tabs show in the strip when `fit` of them fit (at least one), in order and with the open one always among them; the rest go in the overflow menu. */
export function tabsInView(tabs: SideTab[], active: string | null, fit: number): { shown: SideTab[]; more: SideTab[] } {
  const n = Math.max(1, fit);
  let shown = tabs.slice(0, n);
  const open = tabs.find((t) => t.sid === active);
  if (open && !shown.includes(open)) shown = [...tabs.slice(0, n - 1), open];
  return { shown, more: tabs.filter((t) => !shown.includes(t)) };
}
