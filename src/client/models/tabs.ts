
/** The Models page's tabs, and which one each old address or event opens: Usage was a page, and the rest was Settings › Models. */
export type ModelsTab = "usage" | "computer" | "keys";
export const MODELS_TABS: { value: ModelsTab; label: string }[] = [
  { value: "usage", label: "Usage" },
  { value: "computer", label: "Local models" },
  { value: "keys", label: "API keys" },
];
export const isModelsTab = (v: string | null | undefined): v is ModelsTab => v === "usage" || v === "computer" || v === "keys";

const FROM: Record<string, ModelsTab> = { usage: "usage", "usage-limits": "usage", "default-model": "usage", "default-models": "usage", mythos: "usage", "local-models": "computer", keys: "keys", "own-models": "keys", models: "keys" };
/** The tab a Settings section or setting of old means now; undefined for one that is still in Settings. */
export const modelsTabOf = (section: string | null | undefined): ModelsTab | undefined => {
  if (!section) return undefined;
  return Object.hasOwn(FROM, section) ? FROM[section] : undefined;
};
/** Where on its tab: a setting's own row, to bring into view. */
export const modelsAt = (section: string | null | undefined): string | undefined => (section === "own-models" || section === "local-models" || section === "default-model" ? section : undefined);
