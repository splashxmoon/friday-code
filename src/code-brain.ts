import type { BrainEntry } from "./brain.js";

/**
 * One brain per repo (Arun, 2026-11-20, wave 5: "what the agents learn about a repo (how to run it, its quirks, decisions) is kept
 * and given to every tool, one shared brain"). Every session's finished runs teach the project brain through learnFromRun, under
 * the repo key its folder gives (repo-key.ts). What this file adds is the "Remembered" line's rows.
 */

/**
 * What a run saved, set against what the repo's brain held before it: one row per lesson that is new or changed, with the text it
 * replaced when it only brought an older one up to date. A lesson saved word for word again says nothing new.
 */
export function remembered(before: BrainEntry[], saved: BrainEntry[]): { entry: string; kind: string; text: string; was?: { text: string; kind: string } }[] {
  const out: { entry: string; kind: string; text: string; was?: { text: string; kind: string } }[] = [];
  for (const e of saved) {
    const had = before.find((b) => b.id === e.id);
    if (had && had.text === e.text && had.kind === e.kind && !had.retired) continue;
    out.push({ entry: e.id, kind: e.kind, text: e.text, ...(had ? { was: { text: had.text, kind: had.kind } } : {}) });
  }
  return out;
}
