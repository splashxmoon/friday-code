import type { SessionEvent } from "./types.js";

/**
 * Agreements between linked threads: a shape two or more threads share (a type, an endpoint, a prop) written down once, so each keeps
 * to it. They are events in the group's root log (agreement.*), folded here the way groupOf folds the group. Pure: every rule is a
 * test (test/agreements.test.ts). Paths are repo-relative with forward slashes; a folder ends in "/".
 */

export type AgreementStatus = "proposed" | "agreed" | "changing" | "broken";

export interface Agreement {
  id: string;
  title: string;
  terms: string;
  files: string[];
  /** The threads it binds (the proposer and the ones it was proposed to; the named ones for a drafted agreement). */
  between: string[];
  status: AgreementStatus;
  /** "friday" for a drafted one, else the proposing thread. */
  by: "friday" | string;
  /** Threads that have not answered a proposal yet. */
  waitingOn: string[];
  broken?: { sid: string; title: string; file: string; why: string };
  /** The proposal replacing this one, while it waits. */
  pending?: string;
  seq: number;
}

interface Proposal {
  a: Agreement;
  to: string[];
  accepted: Set<string>;
  declined: boolean;
  replaces?: string;
}

/** The agreements of a group, newest first, read from its root log. */
export function agreementsOf(events: readonly SessionEvent[]): Agreement[] {
  const all = new Map<string, Agreement>();
  const props = new Map<string, Proposal>();
  const dropped = new Set<string>();
  for (const e of events) {
    const b = e.body;
    switch (b.type) {
      case "agreement.made": {
        // Made again with the same id (a drafted one, as more of its threads start): the latest words and threads, its state kept.
        const had = all.get(b.id);
        // Copies of the event's lists: a caller changing an agreement never changes the log it came from.
        if (had && had.by === "friday") Object.assign(had, { title: b.title, terms: b.terms, files: [...b.files], between: [...b.between] });
        else all.set(b.id, { id: b.id, title: b.title, terms: b.terms, files: [...b.files], between: [...b.between], status: "agreed", by: "friday", waitingOn: [], seq: e.seq });
        break;
      }
      case "agreement.proposed": {
        const a: Agreement = { id: b.id, title: b.title, terms: b.terms, files: [...b.files], between: [b.from, ...b.to.filter((t) => t !== b.from)], status: "proposed", by: b.from, waitingOn: [...b.to], seq: e.seq };
        all.set(b.id, a);
        props.set(b.id, { a, to: b.to, accepted: new Set(), declined: false, ...(b.replaces ? { replaces: b.replaces } : {}) });
        break;
      }
      case "agreement.answered": {
        const p = props.get(b.id);
        // Declined already, or agreed already: a later answer (a decline after it was agreed) changes nothing.
        if (!p || p.declined || p.a.status === "agreed") break;
        const who = b.forThread ?? b.by;
        if (b.answer === "decline") {
          p.declined = true;
          dropped.add(b.id);
          break;
        }
        if (p.to.includes(who)) p.accepted.add(who);
        p.a.waitingOn = p.to.filter((t) => !p.accepted.has(t));
        if (!p.a.waitingOn.length) {
          p.a.status = "agreed";
          if (p.replaces) dropped.add(p.replaces);
        }
        break;
      }
      case "agreement.broken": {
        const a = all.get(b.id);
        if (a) a.broken = { sid: b.sid, title: b.title, file: b.file, why: b.why };
        break;
      }
      case "agreement.kept": {
        const a = all.get(b.id);
        if (a && (!a.broken || a.broken.sid === b.sid)) delete a.broken;
        break;
      }
    }
  }
  // A replacement still waiting marks the one it replaces as changing (the latest waiting one wins).
  for (const p of props.values()) {
    if (p.declined || p.a.status !== "proposed" || !p.replaces) continue;
    const old = all.get(p.replaces);
    if (old && !dropped.has(old.id)) old.pending = p.a.id;
  }
  const out: Agreement[] = [];
  for (const a of all.values()) {
    if (dropped.has(a.id)) continue;
    if (a.status !== "proposed") a.status = a.broken ? "broken" : a.pending ? "changing" : "agreed";
    out.push(a);
  }
  return out.sort((x, y) => y.seq - x.seq);
}

const slashes = (p: string) => p.replace(/\\/g, "/");

/** A path as the agreements write it: forward slashes, no leading "./", made relative to any of `roots` it sits under. */
export function normPath(p: string, roots: readonly string[] = []): string {
  let s = slashes(p);
  for (const r of roots) {
    const root = slashes(r).replace(/\/+$/, "");
    if (root && s.startsWith(`${root}/`)) {
      s = s.slice(root.length + 1);
      break;
    }
  }
  while (s.startsWith("./")) s = s.slice(2);
  return s;
}

/** A folder's own name, the prefix a multi-repo group writes its files under ("/w/api/" is "api"). */
const repoName = (dir: string) => slashes(dir).replace(/\/+$/, "").split("/").pop() ?? "";

/**
 * A path as the group names it, for a thread that also works in other repos (EngineInfo.dirs): under one of `dirs`, that repo's
 * folder name then the path inside it ("api/src/x.ts"); else as normPath has it against `roots`. Single-repo paths are unchanged.
 */
export function repoPath(p: string, roots: readonly string[] = [], dirs: readonly string[] = []): string {
  const own = normPath(p, roots);
  if (!outsideRepo(own)) return own;
  const s = slashes(p);
  for (const d of dirs) {
    const r = slashes(d).replace(/\/+$/, "");
    if (r && s.startsWith(`${r}/`)) return `${repoName(r)}/${normPath(s.slice(r.length + 1))}`;
  }
  return own;
}

/**
 * A changed file of an agent.diff as the group names it: one in another repo (its `repo`) under that repo's folder name, or where it
 * sits in the thread's own folder when that repo is inside it.
 */
export function diffPath(f: { path: string; repo?: string }, roots: readonly string[] = []): string {
  if (!f.repo) return normPath(f.path, roots);
  const inOwn = normPath(`${slashes(f.repo).replace(/\/+$/, "")}/${normPath(f.path)}`, roots);
  return outsideRepo(inOwn) ? `${repoName(f.repo)}/${normPath(f.path)}` : inOwn;
}

/** A path, already through normPath, that is still absolute or goes up out of the repo: not a file the group shares. */
export const outsideRepo = (f: string) => f.startsWith("/") || /^[A-Za-z]:/.test(f) || f === ".." || f.startsWith("../");

/** Whether an agreement's files include this path: the exact file, or anything under a folder written with a trailing "/". */
export function covers(a: Pick<Agreement, "files">, path: string): boolean {
  const p = normPath(path);
  return a.files.some((f) => {
    const n = normPath(f);
    return n.endsWith("/") ? p.startsWith(n) : p === n;
  });
}

/** The brief block for an agent: the agreed, changing and broken ones (a broken one is still in force), one line each, threads named through `titleOf`. "" when there are none. */
export function agreementsText(list: readonly Agreement[], titleOf: (sid: string) => string = (s) => s): string {
  const live = list.filter((a) => a.status === "agreed" || a.status === "changing" || a.status === "broken");
  if (!live.length) return "";
  return [
    "Agreements in this group (keep to them; to change one, propose_agreement with replaces):",
    ...live.map((a) => `- "${a.title}"${a.broken ? ` (broken in ${a.broken.file})` : ""} (${a.between.map(titleOf).join(", ")}): ${a.terms}`),
  ].join("\n");
}

/**
 * Agreement checks one group may make in a day (cost-optimization rules), counted apart from Friday's other cheap calls: thirty, or
 * six a thread in a group of more than five. Thirty whatever its size was one or two turns of a large one (Arun, 2026-12-22).
 */
export const AGREEMENT_CHECKS_PER_DAY = 30;
const CHECKS_PER_THREAD = 6;

/** The day's counter of a group's agreement checks, by its root and the UTC date. */
export const agreementCheckKey = (root: string, now = new Date()): string => `agreement-checks:${root}:${now.toISOString().slice(0, 10)}`;

/**
 * Counts one agreement check against its group's day (`incr`: the store's counter, returning the new count) and says whether it is
 * within what a group of `threads` may make. A counter that fails counts as spent. `spent` is called at the day's first refusal, so it
 * can be said once.
 */
export async function agreementCheckAllowed(incr: (key: string) => Promise<number>, root: string, now = new Date(), threads = 0, spent?: (most: number) => void): Promise<boolean> {
  const most = Math.max(AGREEMENT_CHECKS_PER_DAY, CHECKS_PER_THREAD * threads);
  const n = await incr(agreementCheckKey(root, now)).catch(() => Number.MAX_SAFE_INTEGER);
  if (n === most + 1) spent?.(most);
  return n <= most;
}

/** The most patch text one agreement check sends (cost-optimization rules: the cheap model sees a small prompt). */
export const CHECK_PATCH_CHARS = 14_000;

/**
 * The words for the cheap model that checks whether a change keeps an agreement. Sees only the terms and the covered files' patches,
 * at most CHECK_PATCH_CHARS of them: the smallest files first, whole while they fit, the one that doesn't fit cut short and marked so,
 * the rest left out and named. Null when most of the covered patch text would be cut: no check then (no verdict, nothing turns broken).
 */
export function checkRequest(a: Agreement, patches: readonly { path: string; patch: string }[]): string | null {
  const total = patches.reduce((n, p) => n + p.patch.length, 0);
  let room = CHECK_PATCH_CHARS;
  let sent = 0;
  const shown: string[] = [];
  const left: string[] = [];
  for (const p of [...patches].sort((x, y) => x.patch.length - y.patch.length || x.path.localeCompare(y.path))) {
    if (room <= 0) {
      left.push(p.path);
      continue;
    }
    const whole = p.patch.length <= room;
    const text = whole ? p.patch : `${p.patch.slice(0, room)}\n(cut short)`;
    sent += Math.min(p.patch.length, room);
    room -= p.patch.length;
    shown.push(`--- ${p.path}\n${text}`);
  }
  if (total > 0 && sent * 2 < total) return null;
  return [
    "Two or more people's code shares a shape they agreed on. Decide whether this change keeps to the agreement.",
    `Agreement: "${a.title}"`,
    `Terms: ${a.terms}`,
    "Changes:",
    ...shown,
    ...(left.length ? [`(cut short: not shown, ${left.join(", ")})`] : []),
    "Reply with one line only: KEPT, or BROKEN: <one line why>.",
  ].join("\n");
}

/** The check's reply: first line KEPT or "BROKEN: why"; anything else is null (no verdict, so nothing turns broken). */
export function parseCheck(text: string): { kept: boolean; why: string } | null {
  const line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  if (/^KEPT\b/i.test(line)) return { kept: true, why: "" };
  const m = /^BROKEN\b:?\s*(.*)$/i.exec(line);
  return m ? { kept: false, why: m[1].trim() } : null;
}
