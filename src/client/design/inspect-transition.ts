/** How a change of state goes, read out of a style's `transition` however it was written, and written back a part at a time. */
import { cleanEase, type Timing } from "../../design-motion.js";
import { splitTop, type Patch, type Styles } from "./inspect-values.js";

export interface Layer extends Required<Timing> {
  /** "all", or one property. */
  prop: string;
}
/** Milliseconds, from "200ms" or ".2s". */
const msOf = (v: string): number | null => ((m) => (m ? Math.round(Number(m[1]) * (m[2]!.toLowerCase() === "s" ? 1000 : 1)) : null))(/^(-?\d*\.?\d+)(ms|s)$/i.exec(v));
/** Its layers, or null when it says something else (a token, a sum). "none" is no layer at all. */
export function readTransition(style: Styles): Layer[] | null {
  let layers: Layer[] = [{ prop: "all", ms: 0, delay: 0, ease: "ease" }];
  for (const [k, raw] of Object.entries(style)) {
    const v = raw.trim();
    if (k === "transition") {
      if (v === "none") return [];
      layers = [];
      for (const layer of splitTop(v, ",")) {
        const out: Layer = { prop: "all", ms: 0, delay: 0, ease: "ease" };
        let times = 0;
        for (const w of splitTop(layer.trim(), " ")) {
          const [t, ease] = [msOf(w), cleanEase(w)];
          if (t !== null) out[times++ ? "delay" : "ms"] = t;
          else if (ease) out.ease = ease;
          else if (/^[a-z-]+$/i.test(w)) w !== "allow-discrete" && w !== "normal" && (out.prop = w.toLowerCase());
          else return null;
        }
        layers.push(out);
      }
      continue;
    }
    const part = /^transition-(property|duration|timing-function|delay)$/.exec(k)?.[1];
    if (!part) continue;
    const list = splitTop(v, ",").map((x) => x.trim());
    if (part === "property") {
      if (v === "none") return [];
      if (!list.every((x) => /^[a-z-]+$/i.test(x))) return null;
      layers = list.map((prop, i) => ({ ...layers[i % layers.length]!, prop }));
    } else {
      const key = part === "duration" ? "ms" : part === "delay" ? "delay" : "ease";
      const read = list.map((x) => (key === "ease" ? (cleanEase(x) ?? null) : msOf(x)));
      if (read.some((x) => x === null) || !read.length) return null;
      layers = layers.map((l, i) => ({ ...l, [key]: read[i % read.length]! }));
    }
  }
  return layers;
}
/** Every property at one pace, each part said by itself, so none of them can undo another. `ease`: as CSS has it. */
export const writeTransition = (props: readonly string[], t: Required<Timing>): Patch => ({
  transition: null,
  "transition-behavior": null,
  "transition-property": props.length ? props.join(", ") : "all",
  "transition-duration": `${t.ms}ms`,
  "transition-timing-function": t.ease,
  "transition-delay": t.delay ? `${t.delay}ms` : null,
});
export const NO_TRANSITION: Patch = { transition: null, "transition-behavior": null, "transition-property": null, "transition-duration": null, "transition-timing-function": null, "transition-delay": null };

/** What can change, in a person's words, and the properties each is. */
export const CHANGES: readonly { value: string; label: string; props: readonly string[] }[] = [
  { value: "colour", label: "Colour", props: ["color", "background-color", "border-color", "fill", "stroke"] },
  { value: "place", label: "Place", props: ["translate", "rotate", "transform"] },
  { value: "scale", label: "Scale", props: ["scale"] },
  { value: "size", label: "Size", props: ["width", "height", "padding", "border-radius"] },
  { value: "fade", label: "Opacity", props: ["opacity"] },
  { value: "depth", label: "Shadow", props: ["box-shadow", "filter", "backdrop-filter"] },
];
/** Which of those a list of properties covers; what is none of them is kept beside it. */
export function readChanges(props: readonly string[]): { on: string[]; rest: string[] } {
  const on = CHANGES.filter((c) => c.props.some((p) => props.includes(p)));
  return { on: on.map((c) => c.value), rest: props.filter((p) => p !== "all" && !on.some((c) => c.props.includes(p))) };
}
export const writeChanges = (on: readonly string[], rest: readonly string[]): string[] => [...CHANGES.filter((c) => on.includes(c.value)).flatMap((c) => c.props), ...rest];
