import { likeness, SAME_AT } from "./crew-dupes.js";
import type { Manager, ManagerTask } from "./managers.js";

/**
 * The Line's Intake (Arun, 2026-12-09, Captain Line wave 4): new GitHub issues on the Captain's repo come onto its line by
 * themselves (Security findings did too, until Security left the app, Arun, 2026-12-11). Each source starts its work on its own, or waits for the person's Accept, as they set
 * it (CaptainPrefs.intake). Only what's new: a source's first look notes what's there and takes nothing. The same thing never comes
 * in twice, and one like work already on the line is left out. Pure here; managers-run.ts looks, app.ts reads GitHub and Security.
 */

export type IntakeFrom = "issues";
export interface IntakeNew {
  key: string;
  from: IntakeFrom;
  title: string;
  text: string;
  ref?: string;
  url?: string;
  labels?: string[];
  /** From somebody who could have made the change themselves (the person, an owner, member or collaborator). False waits for a nod whatever is set. */
  trusted?: boolean;
  /** Keys it was seen under before (a Security finding moved to its stable key, the bug sweep, 2026-12-10): seen under one, it is seen. */
  was?: string[];
}

export const INTAKE_LOOK_MS = 2 * 60_000;
/** At most this many from one look; the rest wait for the next. */
export const INTAKE_PER_LOOK = 3;
const SEEN_KEEP = 400;
const QUEUE_CAP = 30;

type M = Pick<Manager, "on" | "level" | "queue" | "goals" | "intakeSeen" | "intakeAt"> & { prefs?: { intake?: { issues?: "own" | "nod"; label?: string } } | undefined };

export const intakeSources = (m: M): IntakeFrom[] => (["issues"] as const).filter((k) => !!m.prefs?.intake?.[k]);
export const intakeDue = (m: M, now: number) => m.on && m.level === "run" && intakeSources(m).length > 0 && now - (m.intakeAt ?? 0) >= INTAKE_LOOK_MS;

/** What's new taken onto the queue: what came in, and how many were left out as like work already there. */
export function takeIn<T extends M>(m: T, seen: readonly IntakeNew[], now: number, newId: () => string): { m: T; added: ManagerTask[]; folded: number } {
  const it = m.prefs?.intake ?? {};
  const had = new Set(m.intakeSeen ?? []);
  const fresh: string[] = [];
  const added: ManagerTask[] = [];
  let folded = 0;
  const onLine = [...m.queue.map((q) => q.text.split("\n")[0]!), ...(m.goals ?? []).filter((g) => g.status === "working").map((g) => g.title)];
  for (const from of ["issues"] as const) {
    const mode = it[from];
    if (!mode) continue;
    const mark = `@${from}`;
    const first = !had.has(mark);
    if (first) fresh.push(mark);
    for (const s of seen.filter((x) => x.from === from)) {
      if (had.has(s.key) || fresh.includes(s.key) || (s.was ?? []).some((k) => had.has(k))) continue;
      // An issue without the label it was set to take isn't seen: it comes in when it's given one.
      if (from === "issues" && it.label && !(s.labels ?? []).some((l) => l.toLowerCase() === it.label!.toLowerCase())) continue;
      if (first) {
        fresh.push(s.key);
        continue;
      }
      // Full, or enough for one look: it stays unseen and comes in on a later look.
      if (m.queue.length + added.length >= QUEUE_CAP || added.length >= INTAKE_PER_LOOK) continue;
      fresh.push(s.key);
      if (onLine.some((t) => likeness(s.title, t) >= SAME_AT)) {
        folded++;
        continue;
      }
      onLine.push(s.title);
      added.push({ id: newId(), text: s.text.slice(0, 2000), at: now, from, ...(s.ref ? { ref: s.ref } : {}), ...(s.url ? { url: s.url } : {}), ...(mode === "nod" || s.trusted === false ? { nod: true } : {}) });
    }
  }
  const next = { ...m, intakeAt: now, ...(fresh.length ? { intakeSeen: [...(m.intakeSeen ?? []), ...fresh].slice(-SEEN_KEEP) } : {}), queue: [...m.queue, ...added] };
  // The source markers are kept past the window: a forgotten one would make its source's next look a first look again.
  if (next.intakeSeen) next.intakeSeen = [...new Set([...(m.intakeSeen ?? []).filter((k) => k.startsWith("@")), ...next.intakeSeen])];
  return { m: next, added, folded };
}

/** The queue in the order the person dragged it to: the ids named first in that order, anything not named after, as it was. */
export function reorder<T extends { id: string }>(queue: readonly T[], ids: readonly string[]): T[] {
  const at = new Map(ids.map((id, i) => [id, i]));
  return [...queue].sort((a, b) => (at.get(a.id) ?? ids.length + queue.indexOf(a)) - (at.get(b.id) ?? ids.length + queue.indexOf(b)));
}
