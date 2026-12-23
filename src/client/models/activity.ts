import { shortTokens, USAGE_TOOLS, type ModelUse, type Tokens, type UsageDay, type UsageTool } from "../../tool-usage.js";
import { modelLabel, shortModelName } from "../../model-label.js";
import { ENGINE_NAMES, type EngineTool } from "../../types.js";

/** The Usage tab's sums, apart from its drawing so they can be tested (test/models-page.test.ts). */

/** What the page needs to know of one of your own models to say whose use was whose. */
export interface OwnRef {
  id: string;
  name: string;
  local: boolean;
}
/** Who the tokens went to: a coding tool, Friday's own agent, a model on this computer, or one on your own keys. */
export type Who = UsageTool | "computer" | "keys";
export const whoName = (w: Who) => (w === "computer" ? "This computer" : w === "keys" ? "API keys" : w === "friday" ? "Friday Code" : ENGINE_NAMES[w]);
export const whoColor = (w: Who) => (w === "computer" || w === "keys" ? "var(--mdp-blue)" : `var(--tool-${w}, var(--tool-other))`);

export type Count = Tokens & { turns: number };
const zero = (): Count => ({ input: 0, cached: 0, output: 0, turns: 0 });
const plus = (a: Count, b: Count): Count => ({ input: a.input + b.input, cached: a.cached + b.cached, output: a.output + b.output, turns: a.turns + b.turns });

/**
 * Tokens used: read fresh and written. What is read back from a cache isn't counted here: a tool reads the whole conversation again
 * at every step, so it would be nearly all of the figure and say nothing about the work. It has its own share, From cache.
 */
export const spent = (t: Tokens) => t.input + t.output;
/** "92%" of what was read came from a cache; "" when nothing was read. */
export const fromCache = (t: Tokens) => (t.cached + t.input ? `${Math.round((t.cached / (t.cached + t.input)) * 100)}%` : "");

const ownId = (m: ModelUse) => (m.model.startsWith("own:") ? m.model.slice(4) : "");

/**
 * One day by who did the work. Friday's own agent runs your own models too: those turns are put under This computer or API keys,
 * where Friday kept which model ran, and the rest stay its own. One you have since removed stays Friday Code's.
 */
export function dayByWho(d: UsageDay, own: ReadonlyMap<string, OwnRef>): Map<Who, Count> {
  const out = new Map<Who, Count>();
  for (const t of USAGE_TOOLS) if (d.tools[t]) out.set(t, { ...d.tools[t]! });
  const rest = out.get("friday");
  if (!rest) return out;
  for (const m of d.models ?? []) {
    if (m.tool !== "friday") continue;
    const ref = own.get(ownId(m));
    if (!ref) continue;
    const who: Who = ref.local ? "computer" : "keys";
    out.set(who, plus(out.get(who) ?? zero(), m));
    for (const k of ["input", "cached", "output", "turns"] as const) rest[k] = Math.max(0, rest[k] - m[k]);
  }
  if (!rest.turns && !spent(rest) && !rest.cached) out.delete("friday");
  return out;
}

export function byWho(days: UsageDay[], own: ReadonlyMap<string, OwnRef>): { who: Who; count: Count }[] {
  const all = new Map<Who, Count>();
  for (const d of days) for (const [w, c] of dayByWho(d, own)) all.set(w, plus(all.get(w) ?? zero(), c));
  return [...all].map(([who, count]) => ({ who, count })).sort((a, b) => spent(b.count) - spent(a.count));
}

export interface ModelRow {
  key: string;
  name: string;
  /** The whole id, where the name is shortened. */
  title: string;
  who: Who;
  count: Count;
}
/** The same by model, for the days Friday kept them. A turn whose tool never said its model is that tool's own default. */
export function byModel(days: UsageDay[], own: ReadonlyMap<string, OwnRef>): ModelRow[] {
  const all = new Map<string, ModelRow>();
  for (const d of days)
    for (const m of d.models ?? []) {
      const id = ownId(m);
      const ref = id ? own.get(id) : undefined;
      const who: Who = ref ? (ref.local ? "computer" : "keys") : m.tool;
      const key = `${who}|${m.model}`;
      const name = ref ? shortModelName(ref.name) : id ? "A removed model" : !m.model ? "Not reported" : m.tool === "friday" ? shortModelName(m.model) : modelLabel(m.tool as EngineTool, m.model);
      const row = all.get(key) ?? { key, name, title: ref?.name ?? (id ? "One of your own models, since removed" : m.model || `${whoName(who)} didn't say which model it ran`), who, count: zero() };
      row.count = plus(row.count, m);
      all.set(key, row);
    }
  return [...all.values()].sort((a, b) => spent(b.count) - spent(a.count));
}

/**
 * What the work on a plan would have cost by the token, at the models' list prices: only the turns whose model and price are both
 * known. `part` is how much of the coding tools' tokens in the range that covers (1 is all of it); null when it covers none.
 */
export function apiCost(days: UsageDay[], own: ReadonlyMap<string, OwnRef>): { usd: number; part: number } | null {
  let usd = 0;
  let priced = 0;
  let all = 0;
  for (const d of days) {
    for (const [w, c] of dayByWho(d, own)) if (w !== "computer" && w !== "keys") all += spent(c);
    for (const m of d.models ?? []) if (typeof m.usd === "number") (usd += m.usd), (priced += spent(m));
  }
  return priced > 0 ? { usd, part: all ? Math.min(1, priced / all) : 1 } : null;
}
export const dollars = (n: number) => (n >= 100 ? `$${Math.round(n).toLocaleString("en-US")}` : n >= 0.01 ? `$${n.toFixed(2)}` : "under $0.01");

export const tokens = shortTokens;
