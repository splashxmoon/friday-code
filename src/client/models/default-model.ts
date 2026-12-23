import type { EngineModelInfo } from "../../types.js";

/** The choice that leaves the model to the tool itself. */
export const OWN = "own";

/**
 * A tool's default model as it shows: what is set ("" set on purpose is its own default too: with ??, it matched no option and the
 * box came back blank after a reload), the choices (its models, and a default set before that its list doesn't have now, shown as
 * set), and whether there is anything to pick at all.
 */
export function defaultModelRow(models: readonly EngineModelInfo[], stored: string | null): { value: string; options: { value: string; label: string; description?: string }[]; shown: boolean } {
  const value = stored || OWN;
  const options = [{ value: OWN, label: "Its own default" }, ...models.filter((m) => !m.gate).map((m) => ({ value: m.id, label: m.label, ...(m.id === "auto" ? { description: m.blurb } : {}) }))];
  if (!options.some((o) => o.value === value)) options.push({ value, label: value });
  return { value, options, shown: options.length > 1 && !(options.length === 2 && options[1]!.value === "auto") };
}
