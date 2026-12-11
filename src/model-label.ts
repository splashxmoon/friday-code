import { ENGINE_MODEL_INFO, type EngineTool } from "./types.js";

/**
 * A model's name as the model chip writes it (AgentChip.tsx), small enough to load with the session screen; the rest of what the
 * model menu says of a model is in model-meta.ts, which loads with the menu.
 */

/**
 * What a tool's Default runs when it hasn't said (the model menu writes it: "Default → Opus 5.5"): Claude Code's newest Opus on a
 * subscription, Codex's own default. Other tools pick per account, so their Default stays unnamed. What the tool last said it ran
 * (its usage) is used over this where there is one.
 */
const DEFAULT_OF: Partial<Record<EngineTool, string>> = { claude: "opus", codex: "gpt-6.2-sol" };

/** A model id as its label: the tool's own list's, or a name the tool reported ("claude-opus-5-5" → "Opus 5.5"). */
export function modelLabel(tool: EngineTool, id: string): string {
  const hit = (ENGINE_MODEL_INFO[tool] ?? []).find((m) => m.id === id);
  if (hit) return hit.label;
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?$/.exec(id);
  if (claude) return `${claude[1]![0]!.toUpperCase()}${claude[1]!.slice(1)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  return id;
}

/** What Default resolves to for a tool, as a label: what it last said it ran, else its usual default; "" when not known. */
export function defaultLabel(tool: EngineTool | undefined, observed?: string): string {
  if (!tool) return "";
  if (observed) return modelLabel(tool, observed);
  const id = DEFAULT_OF[tool];
  return id ? modelLabel(tool, id) : "";
}

/**
 * A local model's file name as a name you can read, up to its size: "Qwen3.8-27B-TBrill-TurboFCFusion-…-Q4_K_M.gguf" → "Qwen3.8
 * 27B", "qwen2.5-coder:32b-instruct-q4_K_M" → "qwen2.5 coder 32b" (Arun, 2026-12-10: "can we somehow fix this for the local model
 * names"). A short name is kept as it is; one with no size loses its quantisation and file ending and keeps its first four words.
 * The whole name stays where it's hovered.
 */
export function shortModelName(id: string): string {
  if (id.length <= 28 && !/\.gguf$/i.test(id)) return id;
  const base = (id.split(/[\\/]/).pop() ?? id).replace(/\.gguf$/i, "").replace(/-\d{5}-of-\d{5}$/i, "");
  const parts = base.split(/[-_:\s]+/).filter(Boolean);
  const size = parts.findIndex((p) => /^(\d+x)?\d+(\.\d+)?[bm]$/i.test(p));
  if (size > 0) return parts.slice(0, size + (/^a\d+(\.\d+)?b$/i.test(parts[size + 1] ?? "") ? 2 : 1)).join(" ");
  const kept = parts.filter((p) => !/^(i?q\d\w*|k|m|s|l|xs|f16|bf16|f32|gguf)$/i.test(p));
  return kept.slice(0, 4).join(" ") || base;
}

/**
 * The short name in a list of models: two that shorten to the same words ("…-Q4_K_M" and "…-Q8_0", "…-instruct" and
 * "…-instruct:free") each keep the rest of their name, so no two rows read alike (the 2026-12-10 sweep). The whole id if even that
 * is shared.
 */
export function shortModelLabel(id: string, all: readonly string[]): string {
  const short = shortModelName(id);
  const others = all.filter((o) => o !== id);
  if (!others.some((o) => shortModelName(o) === short)) return short;
  const whole = (v: string) => (v.split(/[\\/]/).pop() ?? v).replace(/\.gguf$/i, "").split(/[-_:\s]+/).filter(Boolean).join(" ");
  return others.some((o) => whole(o) === whole(id)) ? id : whole(id);
}
