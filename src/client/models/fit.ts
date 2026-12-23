import type { HfQuant } from "../../runner/hf.js";

/** Which file of a model to get and how it would run here, in plain words; tested in test/models-page.test.ts. */

export const SIZES = [
  { value: "smaller", label: "Smaller", title: "Quicker and lighter, a little less exact" },
  { value: "balanced", label: "Balanced", title: "What most people run: small, and close to the full model" },
  { value: "best", label: "Best quality", title: "Closest to the full model, and the largest" },
] as const;
export type Size = (typeof SIZES)[number]["value"];

/** How many bits a weight keeps, from a file's quantisation ("Q4_K_M" is 4, "mxfp4" 4, "F16" 16); 0 when it doesn't say. */
export const bitsOf = (quant: string | undefined) => Number(/(\d+)/.exec(quant ?? "")?.[1] ?? 0);

/**
 * The file for a size: three, four or eight bits, or the nearest there is. Never two bits or fewer while there is more, which
 * loses too much, nor a full sixteen, which takes twice the memory for nothing a person would see.
 */
export function pickQuant(quants: HfQuant[], size: Size): HfQuant | undefined {
  const target = size === "smaller" ? 3 : size === "balanced" ? 4 : 8;
  const cost = (q: HfQuant) => {
    const b = bitsOf(q.quant) || 4;
    const far = b > 8 ? 20 + b : b < 3 ? 5 + (3 - b) : Math.abs(b - target);
    // Of the same bits, the kind most people run ("K_M"), then the larger.
    return far * 100 + (/K_M/i.test(q.quant ?? "") ? 0 : /K_L/i.test(q.quant ?? "") ? 1 : /K_S/i.test(q.quant ?? "") ? 2 : 3);
  };
  return [...quants].sort((a, b) => cost(a) - cost(b) || b.bytes - a.bytes)[0];
}

export type FitWord = "Runs fast" | "Runs well" | "Tight" | "Won't fit";
/** "Runs fast" only for one that takes little of what models can have here, on a computer that runs them on its graphics cores. */
export function fitWord(m: { need: number; fit: "ok" | "tight" | "no" }, budget: number, gpu: boolean): FitWord {
  return m.fit === "no" ? "Won't fit" : m.fit === "tight" ? "Tight" : gpu && m.need <= budget * 0.4 ? "Runs fast" : "Runs well";
}
export const fitTone = (w: FitWord) => (w === "Runs fast" ? "green" : w === "Runs well" ? "blue" : w === "Tight" ? "amber" : "red");

/** A repository's model name, as a person says it: "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF" is "Qwen3 Coder 30B A3B Instruct". */
export const repoName = (id: string) =>
  (id.split("/").pop() ?? id)
    .replace(/[-_.]?gguf$/i, "")
    .replace(/\bgpt-oss\b/i, "gpt~oss")
    .replace(/[-_]+/g, " ")
    .replace("~", "-")
    .replace(/\b(\d+(?:\.\d+)?|\d+x\d+)b\b/g, "$1B")
    .trim();

/** A model file's name the same way, without how it was packed: "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M" is "Qwen3 Coder 30B A3B". Its row's size says the packing apart where two are the same model. */
export function modelName(file: string): string {
  const plain = repoName(file.replace(/[-_.](?:UD-)?(?:I?Q\d\w*|B?F16|F32|MXFP4)$/i, "").replace(/[-_](?:instruct|it|chat)$/i, ""));
  return plain || file;
}

/** "1 min left", "under a minute left"; "" until a speed is known. */
export function timeLeft(done: number, total: number, speed: number): string {
  if (!speed || total <= done) return "";
  const s = (total - done) / speed;
  if (s < 50) return "under a minute left";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min left`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return `${h} h${m ? ` ${m} min` : ""} left`;
}
