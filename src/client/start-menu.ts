import type { StartBranch, StartFacts } from "../runner/start-plan.js";
import { spareBranch } from "./branch-names.js";
import { startFrom, threadLabel, type BranchThread, type Pick, type Threads } from "./start-choice.js";

/** The rows of the new thread box's branch menu (start-pickers.tsx), from what start-choice.ts knows. Pure. */

export interface BranchRow {
  /** What the row does: start a new branch from it, carry on with it, or open the thread at work on it. */
  does: "from" | "on" | "open";
  branch: string;
  /** A thread's name, or the branch's own. */
  label: string;
  /** The branch's name beside a thread's, when it says something else. */
  beside?: string;
  fact?: string;
  working?: boolean;
  on: boolean;
  thread?: BranchThread;
}

export interface MenuState {
  pick: Pick;
  facts: StartFacts;
  branches: readonly StartBranch[];
  threads: Threads;
  /** Origin was asked and didn't answer. */
  stale?: boolean;
}

/** Earlier branches in sight before anything is typed. */
const RECENT = 6;
const leaf = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const files = (n: number) => `${n} changed ${n === 1 ? "file" : "files"}`;

/** "Tuesday" within the last six days, "Nov 3" before; "" for today, when there is nothing to say. */
export function sinceDay(ms: number | undefined, now = Date.now()): string {
  if (!ms) return "";
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? "" : days === 1 ? "yesterday" : new Date(ms).toLocaleDateString("en-US", days < 7 ? { weekday: "long" } : { month: "short", day: "numeric" });
}

/** The one quiet fact beside a branch's name, only when the name alone wouldn't tell. */
function factOf(b: StartBranch | undefined, name: string, does: BranchRow["does"], s: MenuState): string {
  const f = s.facts;
  if (name === f.main && does === "from") {
    const mine = f.ahead ? `with your ${f.ahead} unpushed ${f.ahead === 1 ? "commit" : "commits"}${f.behind ? `, origin has ${f.behind} newer` : ""}` : "";
    const day = s.stale ? sinceDay(f.asOf) : "";
    return mine || (day ? `as of ${day}` : "");
  }
  if (name === f.loose) return "this folder, on no branch";
  if (name === f.current) return `this folder${does === "on" && f.changes ? `, ${files(f.changes)}` : ""}`;
  if (b?.merged) return "merged";
  if (b?.elsewhere && !s.threads.has(name) && !b.made) return `open in ${leaf(b.elsewhere)}`;
  return b?.remote ? "on origin" : "";
}

/** Whether a branch is only its thread's title again, as Friday names them: friday/pay-with-a-link-1a2b for "Pay with a link". */
const saysSame = (title: string, branch: string): boolean => {
  const slug = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  const b = slug(branch.split("/").pop()!.replace(/-[0-9a-z]{4}$/, ""));
  return !!b && slug(title).startsWith(b);
};
/** Two threads of one title are told apart by their branches. */
const apart = (rows: BranchRow[]): BranchRow[] => rows.map((r) => (!r.beside && r.label !== r.branch && rows.some((x) => x !== r && x.label === r.label) ? { ...r, beside: r.branch } : r));

function row(name: string, does: "from" | "on", s: MenuState): BranchRow {
  const b = s.branches.find((x) => x.name === name);
  const t = s.threads.get(name);
  const label = t?.title || name;
  const working = !!t?.working;
  return {
    does: does === "on" && working ? "open" : does,
    branch: name,
    label,
    ...(label !== name && !saysSame(label, name) ? { beside: name } : {}),
    ...(does === "on" && working ? { working: true } : ((fact) => (fact ? { fact } : {}))(factOf(b, name, does, s))),
    on: does === "on" ? s.pick.on === name : !s.pick.on && startFrom(s.pick, s.facts, s.threads) === name,
    ...(t ? { thread: t } : {}),
  };
}

/** Before typing: where a new branch may start, and the branches used lately, to carry on with. */
export function menuRows(s: MenuState): { from: BranchRow[]; on: BranchRow[] } {
  const f = s.facts;
  const has = (n: string | undefined): n is string => !!n && (n === f.main || n === f.loose || s.branches.some((b) => b.name === n));
  const from = [...new Set([startFrom({}, f, s.threads), f.main, f.own && !s.threads.has(f.current) ? f.current : f.loose, s.pick.from].filter(has))].sort((a, b) => Number(b === f.main) - Number(a === f.main));
  const lately = s.branches
    .filter((b) => !b.remote && !b.merged && !spareBranch(b.name) && b.name !== f.main)
    .map((b) => ({ name: b.name, at: Math.max((b.at ?? 0) * 1000, s.threads.get(b.name)?.at ?? 0) }))
    .sort((a, b) => b.at - a.at)
    .map((b) => b.name);
  // The folder's own branch always, main too when the folder stands on it: the one press that keeps the changes in it.
  const first = [f.current, s.pick.on].filter(has).filter((n) => !spareBranch(n));
  const on = [...new Set([...first, ...lately])].slice(0, Math.max(RECENT, first.length));
  // Newest first, whichever way each got in; the folder's own leads.
  return { from: apart(from.map((n) => row(n, "from", s))), on: apart(on.map((n) => row(n, "on", s))) };
}

/** While typing: every branch that matches by its name or its thread's, and whether the words can be a new branch's name. */
export function foundBranches(s: MenuState, q: string, clean: (typed: string) => string): { on: BranchRow[]; from: BranchRow[]; create?: { name: string; from: string }; cannot?: string } {
  const word = q.trim().toLowerCase();
  const name = clean(q);
  const score = (b: StartBranch) => {
    const n = b.name.toLowerCase();
    const t = s.threads.get(b.name)?.title.toLowerCase() ?? "";
    if (n === word || n === name.toLowerCase()) return 0;
    if (!n.includes(word) && !t.includes(word)) return -1;
    return (n.startsWith(word) || t.startsWith(word) ? 1 : 2) + (b.remote ? 4 : 0) + (b.merged ? 2 : 0);
  };
  const hits = s.branches
    .filter((b) => !spareBranch(b.name))
    .map((b, i) => ({ b, i, n: score(b) }))
    .filter((x) => x.n >= 0)
    .sort((a, b) => a.n - b.n || (b.b.at ?? 0) - (a.b.at ?? 0) || a.i - b.i);
  const rows = { on: apart(hits.map(({ b }) => row(b.name, "on", s))), from: apart(hits.map(({ b }) => row(b.name, "from", s))) };
  const low = name.toLowerCase();
  const names = s.branches.map((b) => b.name.toLowerCase());
  if (!low || names.includes(low)) return rows;
  const over = s.branches.find((b) => low.startsWith(`${b.name.toLowerCase()}/`))?.name;
  if (over) return { ...rows, cannot: `${name} can't be made while a branch is called ${over}.` };
  const under = s.branches.find((b) => b.name.toLowerCase().startsWith(`${low}/`))?.name;
  if (under) return { ...rows, cannot: `${name} can't be made while a branch is called ${under}.` };
  return { ...rows, create: { name, from: threadLabel(startFrom(s.pick.on ? {} : s.pick, s.facts, s.threads), s.threads) } };
}
