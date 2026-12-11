import { useEffect, useState } from "react";
import { goalsOf, type Cap } from "./captains-model.js";
import { useManagers } from "./Managers.js";
import { notificationsOn } from "./prefs.js";
import type { Identity } from "./storage.js";

/**
 * "Tell me when it's done" (the bell on a Captain's task), kept by the app rather than the Captains page, so it is said wherever you
 * are (the audit, 2026-12-10: it only worked with the Captains page open). The Captains list is read only while a task is watched.
 */
const WATCH_KEY = "fw.captains.watch";
/** Said when the watched list changes in this window (storage events only come from other windows). */
const WATCH_EVENT = "friday:captains-watch";
export const watched = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(WATCH_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
export const keepWatched = (v: string[]) => {
  try {
    localStorage.setItem(WATCH_KEY, JSON.stringify(v));
    dispatchEvent(new Event(WATCH_EVENT));
  } catch {
    /* not kept */
  }
};
/** A watched task done or stopped: said in the app and, with notifications on, on the desktop; then no longer watched. */
export function useWatchDone(caps: Cap[], loaded: boolean) {
  useEffect(() => {
    const w = watched();
    if (!w.length) return;
    const keep = w.filter((k) => {
      const [cid, key] = k.split("|");
      const m = caps.find((c) => c.id === cid);
      const g = m && goalsOf(m).find((x) => x.key === key);
      // Kept only until the list is read (the bug sweep, 2026-12-10): "no Captains" kept a removed one's task, and its poll, for ever.
      if (!m || !g) return !loaded;
      if (g.state === "running" || g.state === "plan") return true;
      const said = `${g.title} ${g.state === "done" ? "is done" : "stopped"}`;
      dispatchEvent(new CustomEvent("friday:notice", { detail: said }));
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && notificationsOn())
        try {
          new Notification(said, { body: m.project.name, tag: k });
        } catch {
          /* the in-app notice said it */
        }
      return false;
    });
    if (keep.length !== w.length) keepWatched(keep);
  }, [caps, loaded]);
}

/** Mounted once by the app: reads the Captains while anything is watched, and says each watched task done or stopped. */
export function WatchDone({ identity }: { identity: Identity }) {
  const [on, setOn] = useState(() => watched().length > 0);
  useEffect(() => {
    const look = () => setOn(watched().length > 0);
    addEventListener(WATCH_EVENT, look);
    addEventListener("storage", look);
    return () => (removeEventListener(WATCH_EVENT, look), removeEventListener("storage", look));
  }, []);
  const a = useManagers(identity, on);
  useWatchDone(a.managers as unknown as Cap[], a.loaded);
  return null;
}
