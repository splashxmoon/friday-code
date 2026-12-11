import { useEffect, useState, type RefObject } from "react";
import { notificationsOn } from "../prefs.js";
import { useMachine } from "../local.js";
import { toolsReady } from "../tool-meters.js";
import { isLocal } from "../edition.js";
import type { Identity } from "../storage.js";

/**
 * Settings v2's list and page extras (Arun, 2026-12-09, HQ design/settings-v2.html): an amber dot on a page where something waits
 * on you, and jump links under a long page's title.
 */

/** The pages that need you, with why (said on hover and to a screen reader): alerts turned on but blocked; a coding tool signed out. */
export function useNeedsYou(identity: Identity): Record<string, string> {
  // Coding tools are this computer's: the hosted edition has none to read (and no /api/computers). The edition never changes while
  // the app runs, so the hook is called or not the same way every time.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const machine = isLocal() ? useMachine(identity).state : null;
  const [perm, setPerm] = useState(() => (typeof Notification !== "undefined" ? Notification.permission : "default"));
  useEffect(() => {
    // Allowed or blocked in System Settings while Settings is open: read again when the window comes back.
    const on = () => typeof Notification !== "undefined" && setPerm(Notification.permission);
    addEventListener("focus", on);
    return () => removeEventListener("focus", on);
  }, []);
  const out: Record<string, string> = {};
  if (notificationsOn() && perm === "denied") out.notifications = "Alerts are blocked";
  if (machine && (machine.mode === "local" || machine.mode === "linked")) {
    const r = toolsReady(machine.tools, null);
    if (r.needs.length) out.tools = `${r.needs.length} ${r.needs.length === 1 ? "tool needs" : "tools need"} you`;
  }
  return out;
}

/** Under a long page's title (SectionDef.jump, three parts or more): a link to each part, read from its headings once it has drawn. */
export function JumpLinks({ body, page }: { body: RefObject<HTMLElement | null>; page: string }) {
  const [parts, setParts] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    const read = () => {
      const hs = [...(body.current?.querySelectorAll<HTMLElement>(":scope > .set-sec[id] > .set-sec-head > .set-sec-title") ?? [])];
      const next = hs.map((h) => ({ id: h.closest(".set-sec")!.id, title: h.textContent ?? "" })).filter((x) => x.title);
      setParts((was) => (was.length === next.length && was.every((x, i) => x.id === next[i]!.id) ? was : next));
    };
    read();
    // Parts that load their data draw their heading late: read again as the page changes.
    const mo = new MutationObserver(read);
    if (body.current) mo.observe(body.current, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [body, page]);
  if (parts.length < 3) return null;
  return (
    <nav className="set-jump" aria-label="On this page">
      {parts.map((p) => (
        <button key={p.id} type="button" className="set-jump-link" onClick={() => document.getElementById(p.id)?.scrollIntoView({ block: "start", behavior: "smooth" })}>
          {p.title}
        </button>
      ))}
    </nav>
  );
}
