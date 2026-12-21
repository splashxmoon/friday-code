import { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen } from "electron";
import { openScreenSettings, shotOf } from "./beside-shot.js";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SeenRaw } from "../beside.js";
import { addTab, closeTab, dockAfterDrag, expire, onNews, settle, openWithAction, PANEL, panelBounds, shown, toggleAction, type Edge, type PanelSpot, type SideTab } from "../quick-panel.js";
import { frontApp, readFront, type FrontApp } from "./beside-read.js";
import { loadSide, saveSide } from "./quick-panel-store.js";

/**
 * Where you dragged the box to (Arun, 2026-12-08: "also be able to drag this too please"), kept per window as the
 * offset from its display's work area, so the next ⌘⇧Space opens it there; on another display, or never dragged, the default.
 */
type Spot = { display: number; dx: number; dy: number };
const spotsFile = () => path.join(app.getPath("userData"), "beside-spots.json");
let spots: Record<string, Spot> = {};
try {
  spots = JSON.parse(readFileSync(spotsFile(), "utf8")) as Record<string, Spot>;
} catch {}
const saveSpot = (key: string, w: BrowserWindow) => {
  const b = w.getBounds();
  const d = screen.getDisplayMatching(b);
  spots[key] = { display: d.id, dx: b.x - d.workArea.x, dy: b.y - d.workArea.y };
  try {
    writeFileSync(spotsFile(), JSON.stringify(spots));
  } catch {}
};
/** The saved spot on this display, kept inside it. */
const spotOn = (key: string, d: Electron.Display, w: number, h: number): { x: number; y: number } | null => {
  const s = spots[key];
  if (!s || s.display !== d.id) return null;
  const { x, y, width, height } = d.workArea;
  return { x: Math.round(Math.min(Math.max(x, x + s.dx), x + width - w)), y: Math.round(Math.min(Math.max(y, y + s.dy), y + height - Math.min(h, 120))) };
};

/**
 * The quick start (Arun, 2026-12-08, of the mock: "I like 5"): one key from anywhere on the computer, ⌘⇧Space (Ctrl+Shift+Space on
 * Windows and Linux), opens a small box over whatever is on screen. A line typed, and Enter starts it as a new thread in the
 * project, on a branch and with the coding tool Friday guessed, each a chip to change; ⌘↵ also opens it in Friday. On Enter the
 * same window becomes the panel (spec 2026-12-18-quick-start-side-chat): tall, docked to a screen edge or floating, a tab per
 * thread (quick-panel.ts has its rules, quick-panel-store.ts keeps it between runs). The window is the app's own page in a bare
 * view (?view=quickstart, QuickStart.tsx), kept hidden once made so the next press is instant.
 */

export const QUICK_KEY = process.platform === "darwin" ? "Command+Shift+Space" : "Control+Shift+Space";
// Off the Mac the window is solid: Electron can't resize a transparent window on Windows (and Linux without a compositor draws its
// clear corners black), and the panel is resized by its inner edge.
const SOLID = process.platform !== "darwin";
const WIDTH = 680;
const MAX_HEIGHT = 560;

export function registerQuickStart(deps: {
  /** Friday's address, once it is running. */
  origin: () => string | null;
  preload: string;
  /** Opens this thread in the main window, bringing it forward; on one agent of it when a lane is named. */
  openSession: (sid: string, invite?: string, lane?: string) => boolean;
  /** Opens this thread in a session window of its own, or brings its window forward. */
  popOut: (sid: string, invite: string) => void;
  trusted: (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => boolean;
  /** Beside you's corner window (desktop-beside.ts): a quiet fix with no project of yours is offered there. */
  pill: { unplaced: () => void };
  /** The main window's own ground for the theme the page last showed (desktop.ts WINDOW_BG): the solid window's colour off the Mac. */
  background: () => string;
}): {
  toggle: () => void;
  openWith: (o: { raw: SeenRaw; text: string; go: boolean; mode?: "plan"; quiet?: boolean }) => void;
  /** What a thread just did, from any source: its tab follows it, or one opens when it needs you or finished. */
  news: (n: Parameters<typeof onNews>[1]) => void;
  /** A thread started from the box (or a fix started for you): its tab, and the panel on it when show is true. */
  addFromBox: (tab: SideTab, show: boolean) => void;
  /** Whether this thread has an open tab. */
  has: (sid: string) => boolean;
  /** Whether the panel holds any tabs. */
  active: () => boolean;
  /** The page's light or dark ground changed: the solid window (off the Mac) follows it. */
  ground: (color: string) => void;
} {
  let box: BrowserWindow | null = null;
  let height = 196;
  // A chip's menu, or the page's own menu or pick panel, is open over the window: it takes the focus for a moment, and the window stays.
  let menuOpen = false;
  // The box (a line to start something) or the panel (the threads started, as tabs).
  let shape: "box" | "panel" = "box";
  const dir = app.getPath("userData");
  const store = loadSide(dir, Date.now());
  // The question each thread waits on now, from news: a tab closed while waiting stays closed for that same question.
  const asks = new Map<string, string>();

  const place = () => {
    if (!box) return;
    // On the display the cursor is on, a fifth of the way down: where a spotlight box is expected.
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { x, y, width, height: h } = d.workArea;
    const at = spotOn("box", d, WIDTH, height) ?? { x: Math.round(x + (width - WIDTH) / 2), y: Math.round(y + h * 0.2) };
    box.setBounds({ ...at, width: WIDTH, height: Math.min(height, MAX_HEIGHT) });
  };

  // The panel's display: the one the window is on while it shows, else the one the cursor is on.
  const panelDisplay = () => (box?.isVisible() ? screen.getDisplayMatching(box.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));
  const spotOf = (d: Electron.Display): PanelSpot | null => store.spots[String(d.id)] ?? null;
  // Never dragged on this display: docked right, as panelBounds places it.
  const edgeNow = (): Edge => {
    const s = spotOf(panelDisplay());
    return s ? s.edge : "right";
  };
  const setIf = (w: BrowserWindow, r: Electron.Rectangle) => {
    const b = w.getBounds();
    if (b.x !== r.x || b.y !== r.y || b.width !== r.width || b.height !== r.height) w.setBounds(r);
  };
  /** The window as the box: today's size and spot, not resizable. */
  const toBox = () => {
    if (!box) return;
    shape = "box";
    box.setMinimumSize(0, 0);
    box.setMaximumSize(0, 0);
    box.setResizable(false);
    place();
  };
  /** The window as the panel, where it was left on this display: resizable within the panel's sizes, never outside the work area. */
  const toPanel = (d: Electron.Display) => {
    if (!box) return;
    shape = "panel";
    box.setResizable(true);
    box.setMinimumSize(PANEL.minW, PANEL.minH);
    box.setMaximumSize(PANEL.maxW, d.workArea.height);
    setIf(box, panelBounds(spotOf(d), d));
  };
  /** The page's view of the panel; full when a tab was just refused for want of room. */
  const sideNow = (full?: boolean) => ({ shape, tabs: shown(store.tabs), active: store.active, pinned: store.pinned, edge: edgeNow(), ...(full ? { full: true } : {}) });
  /** After every change: kept on disk, and the page told. */
  const changed = (full?: boolean) => {
    const open = shown(store.tabs);
    if (store.active && !open.some((t) => t.sid === store.active)) store.active = open.at(-1)?.sid ?? null;
    saveSide(dir, store);
    if (box && !box.isDestroyed()) box.webContents.send("friday:quickstart-side", sideNow(full));
  };
  // Dropped or resized as the panel: docked when it lands near a side (and snapped to it), floating otherwise; kept per display.
  const panelSettled = (w: BrowserWindow) => {
    if (w.isDestroyed() || shape !== "panel" || !w.isVisible()) return;
    const d = screen.getDisplayMatching(w.getBounds());
    const spot = dockAfterDrag(w.getBounds(), d.workArea, d.id);
    const was = store.spots[String(d.id)];
    w.setMaximumSize(PANEL.maxW, d.workArea.height);
    if (spot.edge) setIf(w, panelBounds(spot, d));
    if (was && JSON.stringify(was) === JSON.stringify(spot)) return;
    store.spots[String(d.id)] = spot;
    changed();
  };
  // move and resize fire through a drag (macOS's moved is move; Linux has no moved or resized): settled only once they stop.
  let settling: ReturnType<typeof setTimeout> | null = null;
  const settleSoon = (w: BrowserWindow) => {
    if (shape !== "panel") return;
    if (settling) clearTimeout(settling);
    settling = setTimeout(() => {
      settling = null;
      panelSettled(w);
    }, 200);
  };

  const make = () => {
    const origin = deps.origin();
    if (!origin) return null;
    const w = new BrowserWindow({
      width: WIDTH,
      height,
      show: false,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: true,
      title: "Friday",
      backgroundColor: SOLID ? deps.background() : "#00000000",
      transparent: !SOLID,
      ...(process.platform === "darwin" ? { vibrancy: "popover" as const, visualEffectState: "active" as const, roundedCorners: true } : {}),
      webPreferences: { contextIsolation: true, sandbox: true, preload: deps.preload, backgroundThrottling: false },
    });
    w.setAlwaysOnTop(true, "floating");
    // skipTransformProcessType: without it Electron makes the app menu-bar-only to do this, and Friday loses its Dock dot (desktop-tray.ts).
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    // Gone when it loses the eye: a box left open over another app is in the way. The panel stays while pinned.
    w.on("blur", () => {
      if (!w.isVisible() || menuOpen) return;
      if (shape === "box" || !store.pinned) w.hide();
    });
    w.on("closed", () => {
      if (box === w) box = null;
    });
    // Dragged by its empty parts (quick-start.css): it opens there next time.
    w.on("moved", () => {
      if (shape === "box") saveSpot("box", w);
    });
    w.on("move", () => settleSoon(w));
    w.on("resize", () => settleSoon(w));
    // A reload can't leave a menu counted as open.
    w.webContents.on("did-finish-load", () => (menuOpen = false));
    // ⌘W (Ctrl+W) in the panel closes the open tab, never the window, whatever an app menu's Close would do with it first.
    w.webContents.on("before-input-event", (e, input) => {
      if (input.type !== "keyDown" || shape !== "panel" || input.alt || input.shift || input.code !== "KeyW") return;
      if (!(process.platform === "darwin" ? input.meta && !input.control : input.control && !input.meta)) return;
      e.preventDefault();
      if (store.active) closeTabNow(store.active);
    });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    void w.loadURL(`${origin}/?view=quickstart`);
    return w;
  };

  // The app you were in, taken before the box takes the focus (beside-read.ts): only its name here, its details when the box asks.
  let front: FrontApp | null = null;
  // Opened from the corner window on something it noticed: what it read then, instead of the app in front now.
  let preset: SeenRaw | null = null;
  const takeFront = () => {
    preset = null;
    const f = frontApp();
    // Friday's own windows (the corner window included) are not "what you were on".
    front = f && f.pid !== process.pid && !/^(friday|electron)( \d+)?$/i.test(f.app) ? f : null;
  };
  /** Old done tabs go: on every show, and hourly. */
  const tidy = () => {
    const next = expire(store.tabs, Date.now());
    if (next.length === store.tabs.length) return false;
    store.tabs = next;
    return true;
  };
  setInterval(() => {
    if (tidy()) changed();
  }, 3_600_000).unref();
  /** The panel shown and focused, on the display the cursor is on. */
  const showPanel = () => {
    box ??= make();
    if (!box) return;
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    toPanel(d);
    menuOpen = false;
    box.show();
    box.focus();
  };
  // ⌘⇧Space: the box, or the panel when it holds tabs; pressed again it brings the window forward, then puts it away.
  const toggle = () => {
    if (tidy()) changed();
    const act = toggleAction({ visible: !!box?.isVisible(), focused: !!box?.isFocused(), hasTabs: shown(store.tabs).length > 0 });
    if (act === "collapse") return box?.hide();
    if (act === "focus") {
      box?.show();
      return box?.focus();
    }
    takeFront();
    if (act === "show-panel") {
      showPanel();
      return changed();
    }
    box ??= make();
    if (!box) return;
    toBox();
    menuOpen = false;
    box.show();
    box.focus();
    box.webContents.send("friday:quickstart-shown", front ? { app: front.app } : null);
    changed();
  };

  const addFromBox = (tab: SideTab, show: boolean) => {
    const r = addTab(store.tabs, tab);
    // Eight threads and none done: the page says so, the window keeps its shape.
    if (r.refused) return changed(true);
    store.tabs = r.tabs;
    if (show || !store.active) store.active = tab.sid;
    if (show) showPanel();
    changed();
  };
  const news = (n: Parameters<typeof onNews>[1]) => {
    if (n.state === "needs" && n.ask !== undefined) asks.set(n.sid, n.ask);
    else asks.delete(n.sid);
    store.tabs = onNews(store.tabs, n, Date.now());
    if (!store.active) store.active = shown(store.tabs)[0]?.sid ?? null;
    changed();
  };

  // Quiet: a kind you told Friday to just do (beside.ts habits). The box starts it out of sight; while you're typing in it, or when the
  // folder isn't one of your projects, it is offered in the corner window instead.
  const openWith = (o: { raw: SeenRaw; text: string; go: boolean; mode?: "plan"; quiet?: boolean }) => {
    // Quiet while you type in the box: the corner window. Any other quiet start runs out of sight, the window left as it is (the
    // page draws a box out of sight under the panel to start it), and its tab is added. Fix it and Why? show the box with the words.
    const act = openWithAction({ quiet: o.quiet === true, visible: !!box?.isVisible(), shape });
    if (act === "corner") return deps.pill.unplaced();
    preset = o.raw;
    front = { app: o.raw.app };
    box ??= make();
    if (!box) return;
    const b = box;
    if (act === "box") {
      toBox();
      menuOpen = false;
      b.show();
      b.focus();
      // The page draws the box now, not the panel squeezed into it; it keeps the words below until that box can hear them.
      changed();
    }
    const say = () => b.webContents.send("friday:quickstart-shown", { app: o.raw.app, text: o.text.slice(0, 400), go: o.go, ...(o.mode ? { mode: o.mode } : {}), ...(o.quiet ? { quiet: true } : {}) });
    if (b.webContents.isLoading()) b.webContents.once("did-finish-load", () => setTimeout(say, 300));
    else say();
  };
  ipcMain.on("friday:quickstart-unplaced", (e) => {
    if (fromBox(e)) deps.pill.unplaced();
  });

  app.whenReady().then(() => {
    if (!globalShortcut.register(QUICK_KEY, toggle)) console.warn(`[quick start] ${QUICK_KEY} is taken by another app; the quick start has no key.`);
  });
  // Never ready (quit during start-up): there is nothing to unregister, and asking throws.
  app.on("will-quit", () => app.isReady() && globalShortcut.unregister(QUICK_KEY));

  const fromBox = (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => !!box && e.sender === box.webContents && deps.trusted(e);

  // What the app you were in shows, read only when the box asks (Beside you on) and never from an app on the never list.
  ipcMain.handle("friday:quickstart-read", async (e, never: unknown) => {
    if (!fromBox(e) || !front) return null;
    if (preset) return preset;
    const list = Array.isArray(never) ? never.filter((x): x is string => typeof x === "string").slice(0, 100).map((x) => x.slice(0, 80)) : [];
    return readFront(front, list);
  });
  // "Add a picture": the front app's window, only when you press it (beside-shot.ts).
  ipcMain.handle("friday:quickstart-shot", async (e) => (fromBox(e) ? shotOf(front) : { ok: false, error: "Not allowed." }));
  ipcMain.on("friday:quickstart-screen-settings", (e) => {
    if (fromBox(e)) openScreenSettings();
  });
  // A crew mate took it: the window becomes the panel on the mate's thread. A quiet start only adds its tab, out of sight.
  ipcMain.on("friday:quickstart-card", (e, what: unknown) => {
    if (!fromBox(e)) return;
    const w = (what ?? {}) as Record<string, unknown>;
    const s = (k: string, n: number) => (typeof w[k] === "string" ? (w[k] as string).slice(0, n) : "");
    if (!s("sid", 80) || !s("lane", 40)) return void box?.hide();
    const tab: SideTab = { sid: s("sid", 80), invite: s("invite", 2000), title: s("task", 120), lane: s("lane", 40), state: "working", from: "box", touched: Date.now() };
    if (s("mate", 80)) tab.mate = s("mate", 80);
    addFromBox(tab, w.quiet !== true);
  });

  // As tall as what it shows, up to MAX_HEIGHT. The panel keeps its own size.
  ipcMain.on("friday:quickstart-size", (e, h: unknown) => {
    if (!fromBox(e)) return;
    const next = Math.max(120, Math.min(MAX_HEIGHT, Math.round(Number(h) || 0)));
    if (next === height) return;
    height = next;
    if (box?.isVisible() && shape === "box") {
      const b = box.getBounds();
      box.setBounds({ ...b, height: next });
    }
  });
  ipcMain.on("friday:quickstart-hide", (e) => {
    if (fromBox(e)) box?.hide();
  });
  // A thread in the main window: the box goes, the window comes forward on it. A pinned panel stays, as pinned says.
  ipcMain.on("friday:quickstart-open", (e, sid: unknown, invite: unknown) => {
    if (!fromBox(e) || typeof sid !== "string") return;
    if (shape === "box" || !store.pinned) box?.hide();
    deps.openSession(sid.slice(0, 80), typeof invite === "string" ? invite.slice(0, 2000) : undefined);
  });
  // Started: the window stays, now the panel on the new thread's tab. A quiet start only adds its tab, out of sight.
  ipcMain.on("friday:quickstart-started", (e, what: unknown) => {
    if (!fromBox(e)) return;
    const w = (what ?? {}) as { sid?: unknown; invite?: unknown; title?: unknown; quiet?: unknown };
    if (typeof w.sid !== "string" || !w.sid) return void box?.hide();
    const tab: SideTab = { sid: w.sid.slice(0, 80), invite: typeof w.invite === "string" ? w.invite.slice(0, 2000) : "", title: String(w.title ?? "").slice(0, 120), state: "working", from: "box", touched: Date.now() };
    addFromBox(tab, w.quiet !== true);
  });

  // The panel (QuickPanel.tsx): its state, and what its tabs, header and menu ask for.
  ipcMain.handle("friday:quickstart-side-now", (e) => (fromBox(e) ? sideNow() : null));
  const sidArg = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : "");
  const openTab = (sid: string) => shown(store.tabs).find((t) => t.sid === sid);
  ipcMain.on("friday:quickstart-select", (e, sid: unknown) => {
    if (!fromBox(e) || !openTab(sidArg(sid))) return;
    store.active = sidArg(sid);
    changed();
  });
  /** Closes an open tab: its neighbour opens, and with none left the window is the box again. */
  const closeTabNow = (sid: string) => {
    const tab = openTab(sid);
    if (!tab) return;
    const open = shown(store.tabs);
    const at = open.indexOf(tab);
    store.tabs = closeTab(store.tabs, tab.sid, tab.state === "needs" ? asks.get(tab.sid) : undefined);
    // The open tab closed: its neighbour opens. The last one closed: back to the box.
    if (store.active === tab.sid) store.active = (open[at + 1] ?? open[at - 1])?.sid ?? null;
    if (!shown(store.tabs).length && box?.isVisible()) toBox();
    changed();
  };
  ipcMain.on("friday:quickstart-close-tab", (e, sid: unknown) => {
    if (fromBox(e)) closeTabNow(sidArg(sid));
  });
  // "Or carry on": the thread joins the panel as a tab in the state it is in, and the panel shows on it.
  ipcMain.on("friday:quickstart-carry", (e, what: unknown) => {
    if (!fromBox(e)) return;
    const w = (what ?? {}) as Record<string, unknown>;
    const sid = sidArg(w.sid);
    const state = w.state === "needs" || w.state === "done" || w.state === "failed" ? w.state : "working";
    if (!sid) return;
    addFromBox({ sid, invite: typeof w.invite === "string" ? w.invite.slice(0, 2000) : "", title: typeof w.title === "string" ? w.title.slice(0, 120) : "", state, from: "box", touched: Date.now() }, true);
  });
  // A working tab the panel's live read finds finished: stored finished, so it expires and makes room (quick-panel.ts settle).
  ipcMain.on("friday:quickstart-settle", (e, sid: unknown, state: unknown) => {
    if (!fromBox(e) || (state !== "done" && state !== "failed")) return;
    const next = settle(store.tabs, sidArg(sid), state, Date.now());
    if (next === store.tabs) return;
    store.tabs = next;
    changed();
  });
  // A tab looked at: its 24 hours start again.
  ipcMain.on("friday:quickstart-touch", (e, sid: unknown) => {
    if (!fromBox(e) || !openTab(sidArg(sid))) return;
    const now = Date.now();
    store.tabs = store.tabs.map((t) => (t.sid === sidArg(sid) && t.closedOn === undefined ? { ...t, touched: now } : t));
    changed();
  });
  ipcMain.on("friday:quickstart-pin", (e, on: unknown) => {
    if (!fromBox(e)) return;
    store.pinned = on === true;
    changed();
  });
  // Collapse: the panel hides; the corner window's pill, or the menu bar mark, carries the count. ⌘⇧Space brings it back.
  ipcMain.on("friday:quickstart-collapse", (e) => {
    if (fromBox(e)) box?.hide();
  });
  // The new-task line in the panel: it reads the app you were on before the panel, as a fresh press does.
  ipcMain.on("friday:quickstart-new-task", (e) => {
    if (!fromBox(e) || !box) return;
    preset = null;
    box.webContents.send("friday:quickstart-shown", front ? { app: front.app } : null);
  });
  ipcMain.on("friday:quickstart-dock", (e, where: unknown) => {
    if (!fromBox(e) || !box || shape !== "panel" || (where !== "left" && where !== "right" && where !== "float")) return;
    const d = screen.getDisplayMatching(box.getBounds());
    const b = box.getBounds();
    const wa = d.workArea;
    // Floated off an edge: a little in from it, shorter than the screen, where it can be dragged.
    const spot: PanelSpot =
      where === "float"
        ? { display: d.id, edge: null, x: b.x + (b.x - wa.x < wa.x + wa.width - (b.x + b.width) ? 48 : -48), y: wa.y + 48, width: b.width, height: Math.round(wa.height * 0.7) }
        : { display: d.id, edge: where, x: b.x, y: b.y, width: b.width, height: b.height };
    store.spots[String(d.id)] = spot;
    setIf(box, panelBounds(spot, d));
    changed();
  });
  ipcMain.on("friday:quickstart-pop-out", (e, sid: unknown) => {
    const tab = fromBox(e) ? openTab(sidArg(sid)) : undefined;
    if (tab) deps.popOut(tab.sid, tab.invite);
  });
  // A MenuButton menu or the pick panel open in the page: the window keeps the focus it lends them.
  ipcMain.on("friday:quickstart-menu-open", (e, on: unknown) => {
    if (fromBox(e)) menuOpen = on === true;
  });
  // A chip's choices as the system's own menu under it: drawn by the OS, so never cut to the box's height (desktop-tray.ts).
  ipcMain.handle("friday:quickstart-menu", (e, items: unknown, at: unknown) => {
    if (!fromBox(e) || !box || !Array.isArray(items)) return null;
    const list = items.slice(0, 40).flatMap((it) => {
      const i = (it ?? {}) as { id?: unknown; label?: unknown; sub?: unknown; checked?: unknown };
      return typeof i.id === "string" && typeof i.label === "string" ? [{ id: i.id.slice(0, 400), label: i.label.slice(0, 80), ...(typeof i.sub === "string" ? { sub: i.sub.slice(0, 120) } : {}), checked: i.checked === true }] : [];
    });
    const p = (at ?? {}) as { x?: unknown; y?: unknown };
    return new Promise<string | null>((resolve) => {
      let done = false;
      const end = (v: string | null) => {
        if (done) return;
        done = true;
        menuOpen = false;
        resolve(v);
      };
      menuOpen = true;
      Menu.buildFromTemplate(list.map((i) => ({ label: i.label, ...(i.sub ? { sublabel: i.sub } : {}), type: "checkbox" as const, checked: i.checked, click: () => end(i.id) }))).popup({
        window: box!,
        x: Math.round(Number(p.x) || 0),
        y: Math.round(Number(p.y) || 0),
        callback: () => setTimeout(() => end(null), 50),
      });
    });
  });
  const ground = (color: string) => {
    if (SOLID && box && !box.isDestroyed()) box.setBackgroundColor(color);
  };
  return { ground, toggle, openWith, news, addFromBox, has: (sid) => shown(store.tabs).some((t) => t.sid === sid), active: () => shown(store.tabs).length > 0 };
}
