import { app, BrowserWindow, globalShortcut, ipcMain, Menu, Notification, screen } from "electron";

/**
 * The quick start (Arun, 2026-12-08, of the mock: "I like 5"): one key from anywhere on the computer, ⌘⇧Space (Ctrl+Shift+Space on
 * Windows and Linux), opens a small box over whatever is on screen. A line typed, and Enter starts it as a new thread in the
 * project, on a branch and with the coding tool Friday guessed, each a chip to change; ⌘↵ also opens it. Friday stays where it is
 * on Enter: a notification says it started, and pressing it opens the thread. The box is the app's own page in a bare view
 * (?view=quickstart, QuickStart.tsx), kept hidden once made so the next press is instant.
 */

export const QUICK_KEY = process.platform === "darwin" ? "Command+Shift+Space" : "Control+Shift+Space";
const WIDTH = 680;
const MAX_HEIGHT = 420;

export function registerQuickStart(deps: {
  /** Friday's address, once it is running. */
  origin: () => string | null;
  preload: string;
  /** Opens this thread in the main window, bringing it forward. */
  openSession: (sid: string, invite?: string) => boolean;
  trusted: (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => boolean;
}): void {
  let box: BrowserWindow | null = null;
  let height = 196;
  // A chip's menu is open over the box: it takes the focus for a moment, and the box stays.
  let menuOpen = false;

  const place = () => {
    if (!box) return;
    // On the display the cursor is on, a fifth of the way down: where a spotlight box is expected.
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { x, y, width, height: h } = d.workArea;
    box.setBounds({ x: Math.round(x + (width - WIDTH) / 2), y: Math.round(y + h * 0.2), width: WIDTH, height: Math.min(height, MAX_HEIGHT) });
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
      backgroundColor: "#00000000",
      transparent: true,
      ...(process.platform === "darwin" ? { vibrancy: "popover" as const, visualEffectState: "active" as const, roundedCorners: true } : {}),
      webPreferences: { contextIsolation: true, sandbox: true, preload: deps.preload, backgroundThrottling: false },
    });
    w.setAlwaysOnTop(true, "floating");
    // skipTransformProcessType: without it Electron makes the app menu-bar-only to do this, and Friday loses its Dock dot (desktop-tray.ts).
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    // Gone when it loses the eye: a box left open over another app is in the way.
    w.on("blur", () => {
      if (w.isVisible() && !menuOpen) w.hide();
    });
    w.on("closed", () => {
      if (box === w) box = null;
    });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    void w.loadURL(`${origin}/?view=quickstart`);
    return w;
  };

  const toggle = () => {
    if (box?.isVisible()) return box.hide();
    box ??= make();
    if (!box) return;
    place();
    box.show();
    box.focus();
    box.webContents.send("friday:quickstart-shown");
  };

  app.whenReady().then(() => {
    if (!globalShortcut.register(QUICK_KEY, toggle)) console.warn(`[quick start] ${QUICK_KEY} is taken by another app; the quick start has no key.`);
  });
  app.on("will-quit", () => globalShortcut.unregister(QUICK_KEY));

  const fromBox = (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => !!box && e.sender === box.webContents && deps.trusted(e);

  // As tall as what it shows, up to MAX_HEIGHT.
  ipcMain.on("friday:quickstart-size", (e, h: unknown) => {
    if (!fromBox(e)) return;
    const next = Math.max(120, Math.min(MAX_HEIGHT, Math.round(Number(h) || 0)));
    if (next === height) return;
    height = next;
    if (box?.isVisible()) {
      const b = box.getBounds();
      box.setBounds({ ...b, height: next });
    }
  });
  ipcMain.on("friday:quickstart-hide", (e) => {
    if (fromBox(e)) box?.hide();
  });
  // A thread in the main window: the box goes, the window comes forward on it.
  ipcMain.on("friday:quickstart-open", (e, sid: unknown, invite: unknown) => {
    if (!fromBox(e) || typeof sid !== "string") return;
    box?.hide();
    deps.openSession(sid.slice(0, 80), typeof invite === "string" ? invite.slice(0, 2000) : undefined);
  });
  // Started and left to run: the box goes, and the computer's own notification says so; pressing it opens the thread.
  ipcMain.on("friday:quickstart-started", (e, what: unknown) => {
    if (!fromBox(e)) return;
    box?.hide();
    const w = (what ?? {}) as { sid?: unknown; invite?: unknown; title?: unknown; where?: unknown };
    if (typeof w.sid !== "string" || !Notification.isSupported()) return;
    const sid = w.sid.slice(0, 80);
    const invite = typeof w.invite === "string" ? w.invite.slice(0, 2000) : undefined;
    const n = new Notification({ title: `Started: ${String(w.title ?? "").slice(0, 80)}`, body: String(w.where ?? "").slice(0, 160), silent: true });
    n.on("click", () => deps.openSession(sid, invite));
    n.show();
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
}
