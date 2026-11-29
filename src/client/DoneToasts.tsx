import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from "react";
import { doneChime } from "./chime.js";
import { doneChimeOn } from "./prefs.js";
import { isLocal } from "./edition.js";
import { Icon } from "./icons.js";
import { openOutside } from "./openOutside.js";
import { REPO_URL } from "./whats-new.js";
import "./done-toasts.css";

// The kit's Toaster (affectUI Pro, rebuilt; kit experiment 2026-11-28): the stack that fans out on hover, swipe to dismiss, the
// time left as a hairline, F8 to reach it. Loaded on its own, out of the first screen's download.
const kit = () => import("@/components/affect-pro/toaster");
const KitToaster = lazy(() => kit().then((m) => ({ default: m.Toaster })));
/** A finished run as a kit toast: pressing it opens the session (or Needs you), as the old toast did. */
function kitToast(d: { sid: string; title: string; what: string; plain?: boolean }) {
  void kit().then((m) =>
    m.toast.success(d.title, {
      id: `done:${d.sid || d.title}`,
      description: d.plain ? d.what : `Finished${d.what && d.what !== "Main" ? ` · ${d.what}` : ""}`,
      duration: 7000,
      toaster: "done",
      // Pressed, it opens what finished and goes, as the old toast did.
      onClick: () => (window.dispatchEvent(d.sid ? new CustomEvent("friday:open-session", { detail: { sid: d.sid } }) : new Event("friday:open-needs")), m.toast.dismiss(`done:${d.sid || d.title}`)),
    }),
  );
}

const Notices = lazy(() => import("./components/affect/notification-stack.js").then((m) => ({ default: m.NotificationStack })));

/**
 * An agent finished somewhere you weren't looking (Herdr's "done" toast and sound, 2026-11-01): a soft sound, and while Friday's
 * window is in sight a small toast that opens the session when pressed and goes by itself. Nothing for the session on screen,
 * whose own chat already shows it; with the window hidden the system notification says it (Attention.tsx notifyDone).
 */
export type Done = { sid: string; title: string; what: string; /** Said as it is, not as "Finished · …": the summary of what was held while you typed (ide/quiet.ts). */ plain?: boolean };

/** Said by the attention poll as a run ends (Attention.tsx). */
export const sayDone = (d: Done) => void window.dispatchEvent(new CustomEvent<Done>("friday:done", { detail: d }));

/**
 * A star, asked for once (2026-11-25: "I want more users and stars and contributors"; about a thousand installs, under a hundred stars):
 * in the open-source app, under its Finished toasts, a moment after the first run that finishes while Friday is in sight, or on
 * the third day it is opened (a Code chat's finish is said in its own column, not here, so most never see a Finished toast). It
 * stays until Star or ×, and is never asked again. Settings › Help and What's new have the link for later.
 */
const STAR_ASKED = "friday.star.asked";
const starAsked = () => {
  try {
    return !!localStorage.getItem(STAR_ASKED);
  } catch {
    return true;
  }
};
const markStarAsked = () => {
  try {
    localStorage.setItem(STAR_ASKED, String(Date.now()));
  } catch {}
};
/** How long after the run finishes: its toast first. */
const STAR_AFTER_MS = 2500;
/** The days Friday was opened on, up to the third: then it asks. */
const STAR_DAYS = "friday.star.days";
const STAR_ON_DAY = 3;
/** How long after the window opens on that day: once it has settled. */
const STAR_OPEN_MS = 8000;
/** Today noted as a day Friday was opened; true once it has been opened on STAR_ON_DAY days. */
function openedOnEnoughDays(today = new Date().toDateString()): boolean {
  try {
    const days = (JSON.parse(localStorage.getItem(STAR_DAYS) ?? "[]") as unknown[]).filter((d): d is string => typeof d === "string");
    if (!days.includes(today)) days.push(today);
    localStorage.setItem(STAR_DAYS, JSON.stringify(days.slice(-STAR_ON_DAY)));
    return days.length >= STAR_ON_DAY;
  } catch {
    return false;
  }
}

/** How long a toast stays, unless the pointer is on it. */
const SHOWN_MS = 7000;
/** The most shown at once: the newest. */
const MAX = 3;

export function DoneToasts({ activeSid }: { activeSid: string | null }) {
  const [shown, setShown] = useState<(Done & { id: number })[]>([]);
  const [star, setStar] = useState(false);
  const active = useRef(activeSid);
  active.current = activeSid;
  const held = useRef(false);
  useEffect(() => {
    let n = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const drop = (id: number) => {
      // Not while it is being read: it goes when the pointer leaves.
      if (held.current) {
        const t = setTimeout(() => (timers.delete(t), drop(id)), 1500);
        timers.add(t);
        return;
      }
      setShown((s) => s.filter((x) => x.id !== id));
    };
    const on = (e: Event) => {
      const d = (e as CustomEvent<Done>).detail;
      const looking = document.visibilityState === "visible" && document.hasFocus();
      if (looking && isLocal() && !starAsked()) {
        markStarAsked();
        const t = setTimeout(() => (timers.delete(t), setStar(true)), STAR_AFTER_MS);
        timers.add(t);
      }
      // The session you're looking at: its chat says so already.
      if (looking && d.sid === active.current) return;
      if (doneChimeOn()) doneChime();
      if (document.visibilityState !== "visible") return;
      kitToast(d);
    };
    // What was held while you typed (ide/quiet.ts), as one toast: pressing it opens the one session, or Needs you when several.
    const onHeld = (e: Event) => {
      const d = (e as CustomEvent<{ title: string; what: string; sid: string | null }>).detail;
      if (doneChimeOn()) doneChime();
      if (document.visibilityState !== "visible") return;
      kitToast({ sid: d.sid ?? "", title: d.title, what: d.what, plain: true });
    };
    addEventListener("friday:done", on);
    addEventListener("friday:held", onHeld);
    return () => {
      removeEventListener("friday:done", on);
      removeEventListener("friday:held", onHeld);
      for (const t of timers) clearTimeout(t);
    };
  }, []);
  // The third day it is opened: asked a while after the window settles, if still not asked and Friday is in sight.
  useEffect(() => {
    if (!isLocal() || starAsked() || !openedOnEnoughDays()) return;
    const t = setTimeout(() => {
      if (starAsked() || document.visibilityState !== "visible") return;
      markStarAsked();
      setStar(true);
    }, STAR_OPEN_MS);
    return () => clearTimeout(t);
  }, []);
  // Opened from elsewhere (the sidebar): its toast has said what it had to.
  useEffect(() => void (activeSid && kit().then((m) => m.toast.dismiss(`done:${activeSid}`))), [activeSid]);
  // Never over the message box: where the corner would sit on the box docked at the window's foot (a narrow window, or a wide one
  // whose box reaches the right edge), it rises to just above it, and follows the box as it grows (2026-11-28: the star covered Send at 420px).
  const corner = useRef<HTMLDivElement>(null);
  const up = true;
  useEffect(() => {
    if (!up) return;
    const boxes = () =>
      [...document.querySelectorAll<HTMLElement>("textarea, [contenteditable='true']")]
        .map((el) => (el.closest("form") as HTMLElement | null) ?? el.parentElement ?? el)
        .filter((el) => !el.closest(".done-corner"));
    const lift = () => {
      const c = corner.current;
      if (!c) return;
      const left = innerWidth - 16 - c.offsetWidth;
      let bottom = 16;
      for (const el of boxes()) {
        const r = el.getBoundingClientRect();
        if (!r.width || r.bottom < innerHeight - 160 || r.right <= left) continue;
        bottom = Math.max(bottom, Math.ceil(innerHeight - r.top + 8));
      }
      c.style.bottom = `${bottom}px`;
    };
    const ro = new ResizeObserver(lift);
    for (const el of boxes()) ro.observe(el);
    lift();
    addEventListener("resize", lift);
    return () => (ro.disconnect(), removeEventListener("resize", lift));
  }, [up, activeSid]);
  return (
    <div className="done-corner" ref={corner}>
      {/* A box of no height above the star: the kit's inline toaster draws up from its foot, so toasts stack over the page above the
          star's card, never on it. */}
      <div className="done-kit-toasts">
        <Suspense fallback={null}>
          <KitToaster id="done" inline position="bottom-right" offset={0} visibleToasts={3} label="Finished" />
        </Suspense>
      </div>
      {/* The star, asked once: the kit's notice card (its line art, the ask, Star), loaded only when it is asked. */}
      {star && (
        <Suspense fallback={null}>
          <Notices
            className="star-ask"
            notices={[{ id: "star", badge: "Friday", title: "Like Friday?", text: "A star helps others find it.", pattern: "rays", action: { label: "Star", onClick: () => (openOutside(REPO_URL), setStar(false)) } }]}
            onDismiss={() => setTimeout(() => setStar(false), 320)}
          />
        </Suspense>
      )}
    </div>
  );
}
