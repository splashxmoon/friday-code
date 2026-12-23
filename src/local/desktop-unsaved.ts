import type { BrowserWindow, MessageBoxOptions } from "electron";

/**
 * Unsaved work and the window: a page holding some (client/leave-guard.ts, a mate's memory) stops its window from closing or
 * reloading, and Electron shows nothing of its own then, so the window looked stuck; quitting took the work without a word (the
 * 2026-12-22 desktop pass). Each asks here first, as a sheet on that window. Never the kind that waits: that one holds the whole
 * process, the server and the crew with it, until it is answered (desktop-always-on.ts).
 */
export const UNSAVED: MessageBoxOptions = {
  type: "question",
  message: "Leave without saving?",
  detail: "What you haven't saved here is lost.",
  buttons: ["Keep editing", "Leave"],
  defaultId: 0,
  cancelId: 0,
};
/** Asked of the page itself, as closing would ask it; nothing happens there but the answer. */
const HOLDS = `!dispatchEvent(new Event("beforeunload", { cancelable: true }))`;

export function unsavedWork(d: { ask: (w: BrowserWindow, o: MessageBoxOptions) => Promise<{ response: number }>; /** Quitting outright (an update, the system shutting down): nothing is asked any more. */ going: () => boolean; log?: (e: Error) => void }) {
  /** Windows let go: the person said Leave, so the close or reload under way passes. */
  const free = new WeakSet<BrowserWindow>();
  const asking = new WeakSet<BrowserWindow>();
  const leave = async (w: BrowserWindow): Promise<boolean> => {
    if (asking.has(w)) return false;
    asking.add(w);
    try {
      return (await d.ask(w, UNSAVED)).response === 1 && !w.isDestroyed();
    } catch (e) {
      d.log?.(e as Error);
      return false;
    } finally {
      asking.delete(w);
    }
  };

  /** A window of Friday's watched: called after its own `close` handling, so one kept in the tray isn't taken for a close. */
  const watch = (w: BrowserWindow): void => {
    let closing = false;
    w.on("close", (e) => void (closing = !e.defaultPrevented));
    w.webContents.on("will-prevent-unload", (e) => {
      const close = closing;
      closing = false;
      // preventDefault here lets the page go.
      if (free.delete(w) || d.going()) return e.preventDefault();
      void leave(w).then((yes) => {
        if (!yes) return;
        free.add(w);
        if (close) w.close();
        else w.webContents.reload();
      });
    });
  };

  /** Before quitting: whether every window may go, asked on the first one that holds unsaved work. A page that can't answer holds none. */
  const mayQuit = async (windows: Iterable<BrowserWindow>): Promise<boolean> => {
    for (const w of windows) {
      if (w.isDestroyed()) continue;
      const held = await Promise.race([w.webContents.executeJavaScript(HOLDS).catch(() => false), new Promise((r) => setTimeout(r, 1000, false))]);
      if (held !== true || w.isDestroyed()) continue;
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
      if (!(await leave(w))) return false;
    }
    return true;
  };
  return { watch, mayQuit };
}
