/**
 * An element's fills, shadows and filters as lists: read from its style, changed, and written back.
 *
 * What shows is in the style and nowhere else, so whatever changes the style (the Code tab, a coding tool, Paste properties) changes the
 * list. Only what is turned off is kept beside it (`off` on the element), with its place among the rest. The first of a list is in front.
 */
import type { DesignOff, DNode, StackItem, StackProp } from "./design-model.js";
import { cssWords, styleValue } from "./design-ops.js";

/** What each fill has of its own, by the name after "background-", and what it is when nothing says. */
const FILL: Record<string, string> = { size: "auto", position: "0% 0%", repeat: "repeat", attachment: "scroll", origin: "padding-box", clip: "border-box", "blend-mode": "normal" };
const IMAGE = /gradient\(|^(-webkit-)?(url|image|cross-fade|element|paint)\(/i;
/** Whether a fill is a plain colour rather than a gradient or a picture. */
export const isPlain = (value: string): boolean => !IMAGE.test(value.trim());

/** A value's parts between commas, those in brackets and quotes left whole. */
export function cssList(value: string): string[] {
  const out: string[][] = [[]];
  for (const w of cssWords(value)) w === "," ? out.push([]) : out.at(-1)!.push(w);
  return out.map((w) => w.join(" ")).filter(Boolean);
}
/** A colour over other fills is written as a gradient of it alone: only the last fill can be a colour in CSS. */
const flat = (color: string) => `linear-gradient(${color}, ${color})`;
const flatOf = (image: string): string | null => {
  const inner = /^linear-gradient\(([\s\S]*)\)$/i.exec(image.trim())?.[1];
  const parts = inner === undefined ? [] : cssList(inner);
  return parts.length === 2 && parts[0] === parts[1] && !/\s\d|^\d|^to /.test(parts[0]!) ? parts[0]! : null;
};
const none = (v: string | null | undefined): boolean => !v || /^none$/i.test(v.trim());

/** What shows of one of them, front first; null when it is written in a way that can't be taken apart. */
function showing(style: Record<string, string>, prop: StackProp): StackItem[] | null {
  if (prop !== "background") {
    const v = style[prop];
    if (none(v)) return [];
    if (/^(var\(|inherit|initial|unset|revert)/i.test(v!.trim()) && prop.endsWith("filter")) return null;
    return (prop.endsWith("filter") ? cssWords(v!) : cssList(v!)).map((value) => ({ value }));
  }
  const image = styleValue(style, "background-image");
  const color = styleValue(style, "background-color");
  if (style.background && image === null && color === null) return null;
  const lists = Object.fromEntries(Object.keys(FILL).map((k) => [k, cssList(styleValue(style, `background-${k}`) ?? "")]));
  const images = none(image) ? [] : cssList(image!);
  const out = images.map((value, i): StackItem => {
    const more = Object.fromEntries(Object.keys(FILL).flatMap((k) => ((all) => ((v) => (v && v !== FILL[k] ? [[k, v]] : []))(all[i % (all.length || 1)]))(lists[k]!)));
    return { value: flatOf(value) ?? value, ...(Object.keys(more).length ? { more } : {}) };
  });
  return color && !/^(transparent|none)$/i.test(color) ? [...out, { value: color }] : out;
}
/** All of them, what is turned off in its place. */
export function stackOf(n: Pick<DNode, "style" | "off">, prop: StackProp): StackItem[] | null {
  const out = showing(n.style, prop);
  if (!out) return null;
  for (const { at, ...item } of [...(n.off?.[prop] ?? [])].sort((a, b) => a.at - b.at)) out.splice(Math.min(at, out.length), 0, { ...item, off: true });
  return out;
}

/** The style and the `off` an element has once one of its lists is this: hand it to setStack (design-ops.ts). */
export function withStack(n: Pick<DNode, "off">, prop: StackProp, items: readonly StackItem[]): { style: Record<string, string | null>; off?: DesignOff } {
  const { [prop]: _, ...rest } = n.off ?? {};
  const hidden = items.flatMap((i, at) => (i.off ? [{ at, value: i.value, ...(i.more ? { more: i.more } : {}) }] : []));
  const off: DesignOff = { ...rest, ...(hidden.length ? { [prop]: hidden } : {}) };
  const shown = items.filter((i) => !i.off);
  const done = (style: Record<string, string | null>) => ({ style, ...(Object.keys(off).length ? { off } : {}) });
  if (prop !== "background") return done({ [prop]: shown.map((i) => i.value).join(prop.endsWith("filter") ? " " : ", ") || null });
  const last = shown.at(-1);
  const color = last && isPlain(last.value) && !last.more ? last.value : null;
  const images = color ? shown.slice(0, -1) : shown;
  const style: Record<string, string | null> = { background: null, "background-blend-mode": null };
  if (images.length) style["background-image"] = images.map((i) => (isPlain(i.value) ? flat(i.value) : i.value)).join(", ");
  for (const [k, or] of Object.entries(FILL)) if (images.some((i) => i.more?.[k])) style[`background-${k}`] = images.map((i) => i.more?.[k] ?? or).join(", ");
  if (color) style["background-color"] = color;
  return done(style);
}
