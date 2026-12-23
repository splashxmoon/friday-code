import type { StartBranch, StartFacts } from "../runner/start-plan.js";

/**
 * What the new thread box's branch pill says, and what a start is asked for (Arun, 2026-12-22): a new branch, from main unless another
 * was picked, or an earlier branch carried on with. The git side of it is runner/start-plan.ts; this knows what the person picked and
 * which threads are on which branches. Pure, for the pill and Send; the menu's rows are start-menu.ts, loaded with the menu.
 */

/** What was picked in the menu; nothing, and it is a new branch from where one starts by itself. */
export interface Pick {
  /** Carry on with this branch. */
  on?: string;
  /** Start the new branch from this one. */
  from?: string;
  /** The new branch's name, as typed. Kept while the start changes. */
  name?: string;
}

/** A thread on a branch of this repository. */
export interface BranchThread {
  sid: string;
  invite: string;
  title: string;
  at: number;
  working: boolean;
  /** In the folder itself, rather than a copy of it. */
  here: boolean;
  done: boolean;
}

interface Session {
  sid: string;
  invite: string;
  title: string;
  alias?: string;
  openedAt: number;
  settledAt?: number;
  repos?: { path?: string; branch?: string; worktree?: boolean }[];
}

/** One spelling of a folder: Windows' drive paths whatever their case and slashes, elsewhere case counts; macOS's /tmp is /private/tmp. */
export const folderKey = (p: string): string => ((s) => (/^[a-zA-Z]:\//.test(s) ? s.toLowerCase() : s))(p.replace(/[\\/]+$/, "").replace(/\\/g, "/").replace(/^\/private(?=\/(?:var|tmp|etc)\/)/, ""));

/** The threads of this repository by the branch each works on: one at work before an idle one, then the one opened last. */
export function threadsByBranch(sessions: readonly Session[], folder: { path: string; home?: string }, working: (sid: string) => boolean): Map<string, BranchThread> {
  const mine = new Set([folder.path, ...(folder.home ? [folder.home] : [])].map(folderKey));
  const out = new Map<string, BranchThread>();
  for (const s of sessions) {
    const r = s.repos?.[0];
    if (!r?.branch || !r.path || !mine.has(folderKey(r.path))) continue;
    const t: BranchThread = { sid: s.sid, invite: s.invite, title: s.alias || s.title, at: s.openedAt, working: working(s.sid), here: !r.worktree && folderKey(r.path) === folderKey(folder.path), done: !!s.settledAt };
    const had = out.get(r.branch);
    if (!had || (t.working && !had.working) || (t.working === had.working && t.at > had.at)) out.set(r.branch, t);
  }
  return out;
}

export type Threads = ReadonlyMap<string, BranchThread>;

/** The branch a new one starts from: picked, or kept for this repository, or the person's own the folder stands on, or main. */
export function startFrom(p: Pick, facts: StartFacts, threads: Threads): string {
  return p.from || (facts.own && !threads.has(facts.current) ? facts.current : facts.main);
}

/** What the pill says, the names apart from the words so only a name shortens: [name, words, name]. */
export function pillWords(p: Pick, facts: StartFacts, threads: Threads): { name?: string; words: string; from?: string } {
  if (facts.empty) return { name: facts.main, words: "" };
  if (p.on) return { name: p.on, words: "" };
  const from = startFrom(p, facts, threads);
  return { ...(p.name ? { name: p.name } : {}), words: p.name ? " from " : "New branch from ", from: threadLabel(from, threads) };
}
export const threadLabel = (b: string, threads: Threads): string => threads.get(b)?.title ?? b;

/** The start's params for what was picked: `begin` for this runner, and beside it the branch params one from before it goes by. */
export function startParams(p: Pick, name: string, folder: string, facts: StartFacts | null, branches: readonly StartBranch[] | null, threads: Threads, working: (folder: string) => boolean): Record<string, unknown> {
  const seen = {
    ...(working(folder) ? { working: true } : {}),
    // A thread not settled yet stands on the folder's own branch: the folder isn't moved from under it.
    ...(facts?.current && ((t) => t?.here && !t.done)(threads.get(facts.current)) ? { open: true } : {}),
  };
  if (p.on) return { branch: p.on, begin: { kind: "on", branch: p.on, ...seen } };
  const from = facts ? startFrom(p, facts, threads) : "";
  const ref = branches?.find((b) => b.name === from)?.remote ? `origin/${from}` : from;
  return { branch: name, ...(from && from !== facts?.current ? { branchFrom: ref } : {}), begin: { kind: "new", name, ...(from ? { from } : {}), ...(p.name ? { given: true } : {}), ...seen } };
}

/** The line under the box: only when changes in the folder stay behind. */
export function staysBehind(p: Pick, facts: StartFacts | null, name: string): string {
  if (!facts?.changes || facts.empty || p.on === facts.current) return "";
  return `Your changes in ${name} stay there. This starts without them.`;
}

// ── kept for a repository ─────────────────────────────────────────────

const KEPT = "cw.start.";
/** What was kept for this repository, while it still holds: a start neither gone nor merged, never a thread's own branch. */
export function keptPick(repo: string, facts: StartFacts, branches: readonly StartBranch[], threads: Threads): Pick {
  let k: Pick | null = null;
  try {
    k = JSON.parse(localStorage.getItem(KEPT + repo) ?? "null") as Pick | null;
  } catch {
    // Nothing kept, or storage blocked: where a new branch starts by itself.
  }
  if (k?.on && k.on === facts.main) return { on: k.on };
  const b = k?.from ? branches.find((x) => x.name === k!.from) : undefined;
  return b && !b.merged && !b.made && !threads.has(b.name) ? { from: b.name } : {};
}
export function keepPick(repo: string, p: Pick, facts: StartFacts, threads: Threads): void {
  const was = startFrom({}, facts, threads);
  const keep: Pick | null = p.on === facts.main ? { on: p.on } : p.from && p.from !== was && !threads.has(p.from) ? { from: p.from } : null;
  try {
    // Carrying on with an earlier branch is this once: what was kept before it stays.
    if (keep) localStorage.setItem(KEPT + repo, JSON.stringify(keep));
    else if (!p.on) localStorage.removeItem(KEPT + repo);
  } catch {
    // Remembering is a courtesy.
  }
}
