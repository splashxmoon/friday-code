/**
 * The model each coding tool starts on, set once in Settings › Coding tools (Arun, 2026-12-09: "I need this product to be so easy to
 * use and navigate"; the audit's fix 14: a search for "model" found no default, only the pill under the box, picked again for each
 * session). Kept on this computer; a tool with none set starts as it did: Smart where Smart routing was last left on and the tool
 * routes, else the tool's own default. The pill under the box still changes it for one session.
 */
import { ENGINE_MODEL_INFO, type EngineTool } from "../types.js";

const KEY = "friday.defaultModels";

function readAll(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** The tool's default model as set here: "" for its own default, null when none was set. */
export function defaultModelOf(tool: EngineTool): string | null {
  const v = readAll()[tool];
  return typeof v === "string" ? v : null;
}

export function setDefaultModel(tool: EngineTool, model: string | null): void {
  const all = readAll();
  if (model === null) delete all[tool];
  else all[tool] = model;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // This window keeps nothing: the next session starts as before.
  }
}

/** What a new session on this tool starts on: its default as set, else Smart when routing is on and the tool routes, else its own. */
export function startModel(tool: EngineTool, set: string | null, smartOn: boolean, routes: boolean): string {
  // Smart set as the default, for a tool that can't route now (no account to weigh): its own default instead.
  if (set !== null && (set !== "auto" || routes)) return set;
  return smartOn && routes ? "auto" : "";
}

/** The tools whose model can be picked from a list (Claude Code, Codex, Amp…), in the catalogue's order. */
export const pickableTools = (have: (t: EngineTool) => boolean): EngineTool[] => (Object.keys(ENGINE_MODEL_INFO) as EngineTool[]).filter((t) => ENGINE_MODEL_INFO[t].filter((m) => !m.gate).length > 1 && have(t));
