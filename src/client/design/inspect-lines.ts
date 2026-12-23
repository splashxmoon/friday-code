/**
 * The lines round a box and in a drawing, as a person thinks of them (inspect-stroke.tsx): where one sits, a gradient one, dashes, and
 * what stands at a line's ends. No DOM in it.
 *
 * CSS has two lines round a box, and where they sit is what tells them apart: a border is inside it, an outline outside, or pulled half
 * its own width in to stand on the edge. Both follow round corners.
 */
import type { DesignDoc, DNode, StackItem, StateName } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { restack, stackIn, styleIn } from "./inspect-desk.js";
import { firstGradient, lineAt, withMore } from "./inspect-fills.js";
import { partOf } from "./inspect-colour-math.js";
import { BORDER_COLOR, BORDER_STYLE, BORDER_WIDTH, linedSides, num, parseLen, readBlend, writeBlend, type Blend, type Patch, type Styles, type TokenBook } from "./inspect-values.js";

export type Sits = "inside" | "middle" | "outside";
export const lineless = (style: string | undefined): boolean => /^(none|hidden|)$/.test(style ?? "");
const all4 = (props: readonly string[], v: string | null): Patch => Object.fromEntries(props.map((p) => [p, v]));

/** Half a width inwards: what puts an outline on the edge. */
export const halfIn = (width: string): string => ((l) => (l && l.unit === "px" ? `${num(-l.n / 2, 2)}px` : l && l.n === 0 ? "0px" : `calc(${width} / -2)`))(parseLen(width));
export const onEdge = (now: Styles): boolean => !!now["outline-width"] && now["outline-offset"] === halfIn(now["outline-width"]) && !/^-?0(px)?$/.test(now["outline-offset"]);
/** A border's own look made an outline's, or the other way, or an outline put elsewhere. */
export function sit(now: Styles, from: "border" | "outline", to: Sits): Patch {
  const i = linedSides(now)[0]!;
  const [width, style, color] = from === "border" ? [now[BORDER_WIDTH[i]!] ?? "1px", now[BORDER_STYLE[i]!] ?? "solid", now[BORDER_COLOR[i]!] ?? null] : [now["outline-width"] ?? "2px", now["outline-style"] ?? "solid", now["outline-color"] ?? null];
  if (to === "inside") return from === "border" ? {} : { ...all4(BORDER_WIDTH, width), ...all4(BORDER_STYLE, style), ...all4(BORDER_COLOR, color), "outline-width": null, "outline-style": null, "outline-color": null, "outline-offset": null };
  const out: Patch = { "outline-width": width, "outline-style": style, "outline-color": color, "outline-offset": to === "middle" ? halfIn(width) : null };
  return from === "border" ? { ...all4(BORDER_WIDTH, null), ...all4(BORDER_STYLE, null), ...all4(BORDER_COLOR, null), ...out } : out;
}

// ── A gradient round a box ──

/**
 * CSS's own gradient border (`border-image`) loses the round corners. So the border is there and clear, a gradient behind it reaches
 * under it, and every fill stops at its inner edge. That takes a fill to cover the inside with.
 */
export const canLine = (items: readonly StackItem[] | null, book: TokenBook): boolean => !!items?.some((i) => !i.off && i.more?.clip !== "text" && !i.more?.["blend-mode"] && (i.value.startsWith("url(") || (/gradient\(/.test(i.value) ? !/transparent/.test(i.value) : partOf(i.value, book) > 0.99)));
export function lineOn(doc: DesignDoc, id: string, state: StateName | null, book: TokenBook): DesignDoc {
  const n = nodeIn(doc, id);
  const items = n && stackIn(n, state, "background");
  if (!n || !items || !canLine(items, book) || lineAt(items) >= 0) return doc;
  const now = styleIn(n, state);
  const i = linedSides(now)[0]!;
  const has = !lineless(now[BORDER_STYLE[i]!]);
  // From the line's own colour, unless it is one of the faint greys a border starts as: a gradient of that can't be seen.
  const own = has ? now[BORDER_COLOR[i]!] : undefined;
  const value = writeBlend({ ...firstGradient(own && partOf(own, book) >= 0.5 ? own : undefined, book), angle: 135 });
  const kept = items.map((x) => (x.more?.clip === "text" ? x : withMore(x, { clip: "padding-box" })));
  return setStyle(restack(doc, id, state, "background", [...kept, { value, more: { origin: "border-box" } }]), [id], { ...(has ? {} : all4(BORDER_WIDTH, "2px")), ...all4(BORDER_STYLE, "solid"), ...all4(BORDER_COLOR, "transparent") }, state ?? undefined);
}
/** The line a plain one again, of its first colour; or gone. */
export function lineOff(doc: DesignDoc, id: string, state: StateName | null, gone: boolean): DesignDoc {
  const n = nodeIn(doc, id);
  const items = n ? (stackIn(n, state, "background") ?? []) : [];
  const at = lineAt(items);
  if (!n || at < 0) return doc;
  const color = readBlend(items[at]!.value)!.stops[0]!.color;
  const fills = items.slice(0, at).map((x) => (x.more?.clip === "padding-box" ? withMore(x, { clip: "" }) : x));
  // Said to be a plain colour by its place alone, once nothing else is said of it.
  const last = fills.at(-1);
  const plain = /^linear-gradient\((.+), \1\)$/.exec(last?.value ?? "");
  if (last && plain && !last.more) fills[fills.length - 1] = { ...last, value: plain[1]! };
  return setStyle(restack(doc, id, state, "background", fills), [id], gone ? { ...all4(BORDER_WIDTH, null), ...all4(BORDER_STYLE, null), ...all4(BORDER_COLOR, null) } : all4(BORDER_COLOR, color), state ?? undefined);
}
export const relined = (items: readonly StackItem[], fn: (b: Blend) => Blend): StackItem[] => ((at) => items.map((x, i) => (i === at ? { ...x, value: writeBlend(fn(readBlend(x.value)!)) } : x)))(lineAt(items));

// ── Dashes ──

export type Dashes = "none" | "dashed" | "dotted" | "own";
export const readDashes = (v: string): number[] | null => {
  if (!v.trim() || v.trim() === "none") return [];
  const list = v.trim().split(/[\s,]+/).map((x) => parseLen(x));
  return list.length <= 24 && list.every((l) => l && l.n >= 0 && (!l.unit || l.unit === "px")) ? list.map((l) => l!.n) : null;
};
export const writeDashes = (list: readonly number[]): string => (list.length && list.some((n) => n > 0) ? list.map((n) => num(n, 2)).join(" ") : "none");
export function dashesOf(v: string, cap: string): Dashes {
  const list = readDashes(v);
  if (!list || list.length > 2) return "own";
  if (!list.length) return "none";
  return list[0] === 0 && cap === "round" ? "dotted" : "dashed";
}
/** Each kind as it is first drawn, by how thick the line is. */
export function dashed(kind: Dashes, thick: number): Patch {
  if (kind === "none") return { "stroke-dasharray": null };
  if (kind === "dotted") return { "stroke-dasharray": writeDashes([0, thick * 2]), "stroke-linecap": "round" };
  return { "stroke-dasharray": writeDashes(kind === "dashed" ? [thick * 4, thick * 3] : [thick * 6, thick * 3, thick, thick * 3]) };
}

// ── What stands at the ends of a line ──

export type Head = "arrow" | "triangle" | "dot" | "square" | "bar";
export const HEADS: readonly { value: Head; label: string }[] = [
  { value: "arrow", label: "Arrow" },
  { value: "triangle", label: "Triangle" },
  { value: "dot", label: "Dot" },
  { value: "square", label: "Square" },
  { value: "bar", label: "Bar" },
];
const SHAPE: Record<Head, [string, Record<string, string>, number]> = {
  arrow: ["path", { d: "M2 2 8 5 2 8", fill: "none", stroke: "context-stroke", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" }, 7.4],
  triangle: ["path", { d: "M1 1 9 5 1 9Z", fill: "context-stroke", stroke: "none" }, 5],
  dot: ["circle", { cx: "5", cy: "5", r: "3.5", fill: "context-stroke", stroke: "none" }, 5],
  square: ["rect", { x: "1.5", y: "1.5", width: "7", height: "7", fill: "context-stroke", stroke: "none" }, 5],
  bar: ["path", { d: "M5 1V9", fill: "none", stroke: "context-stroke", "stroke-width": "1.6", "stroke-linecap": "round" }, 5],
};
/** The same name for the same shape in every drawing: two that share it on one page are the same, so it doesn't matter which is used. */
const nameOf = (h: Head) => `line-end-${h}`;
export const headOf = (v: string): Head | "" | null => {
  if (!v || v === "none") return "";
  const m = /^url\(["']?#line-end-([a-z]+)["']?\)$/.exec(v);
  return m && Object.hasOwn(SHAPE, m[1]!) ? (m[1] as Head) : null;
};
const part = (id: string, tag: string, attrs: Record<string, string>, children: DNode[] = []): DNode => ({ id, tag, attrs, style: {}, children });
function marker(h: Head, id: () => string): DNode {
  const [tag, attrs, ref] = SHAPE[h];
  // Drawn once, for the start as for the end: at the start it is turned round. Never dashed or see-through by what the line has.
  return part(id(), "marker", { id: nameOf(h), viewBox: "0 0 10 10", refX: String(ref), refY: "5", markerWidth: "5", markerHeight: "5", orient: "auto-start-reverse", overflow: "visible" }, [part(id(), tag, { ...attrs, "stroke-dasharray": "none" })]);
}
const TAKES_HEADS = /^(path|line|polyline|polygon)$/;
/** Only a line that goes somewhere has ends; round or square ones have none. */
export const hasEnds = (n: DNode): boolean => TAKES_HEADS.test(n.tag) || n.children.some((c) => c.tag !== "defs" && hasEnds(c));
/** The shapes a drawing is made of. */
export const shapesOf = (n: DNode): DNode[] => (n.children.some((c) => c.tag !== "#text") ? n.children.filter((c) => c.tag !== "defs").flatMap(shapesOf) : [n]);
/** The drawing an element is in, or is; null too inside an instance, where nothing can be put in. */
export function drawingOf(doc: DesignDoc, id: string): DNode | null {
  let found: DNode | null = null;
  const visit = (n: DNode, svg: DNode | null, held: boolean): boolean => {
    const at = n.tag === "svg" ? n : svg;
    const inside = held || !!n.instance;
    if (n.id === id) return (found = inside ? null : at), true;
    return n.children.some((c) => visit(c, at, inside));
  };
  doc.frames.some((f) => visit(f.root, null, false));
  return found;
}
/** The drawing with the shapes its lines name now in it, and those they don't any more out of it. */
function supplied(svg: DNode, id: () => string): DNode {
  const named = new Set<string>();
  const look = (n: DNode) => {
    for (const s of [n.style, ...Object.values(n.states ?? {})]) for (const k of ["marker-start", "marker-end"]) ((h) => h && named.add(nameOf(h)))(headOf(s?.[k] ?? ""));
    n.children.forEach(look);
  };
  look(svg);
  const ours = (n: DNode) => n.tag === "marker" && /^line-end-/.test(n.attrs.id ?? "");
  const defs = svg.children.find((c) => c.tag === "defs");
  const has = new Set(defs?.children.filter(ours).map((c) => c.attrs.id!));
  const missing = HEADS.filter((h) => named.has(nameOf(h.value)) && !has.has(nameOf(h.value))).map((h) => marker(h.value, id));
  const kept = (defs?.children ?? []).filter((c) => !ours(c) || named.has(c.attrs.id!));
  if (!missing.length && kept.length === (defs?.children.length ?? 0)) return svg;
  const next = [...kept, ...missing];
  const rest = svg.children.filter((c) => c !== defs);
  return { ...svg, children: next.length ? [defs ? { ...defs, children: next } : part(id(), "defs", {}, next), ...rest] : rest };
}
const replaced = (n: DNode, id: string, to: (n: DNode) => DNode): DNode => {
  if (n.id === id) return to(n);
  const children = n.children.map((c) => replaced(c, id, to));
  return children.some((c, i) => c !== n.children[i]) ? { ...n, children } : n;
};
export function setHead(doc: DesignDoc, id: string, end: "start" | "end", head: Head | "", newId: () => string, state?: StateName | null): DesignDoc {
  const svg = drawingOf(doc, id);
  if (!svg) return doc;
  const next = setStyle(doc, [id], { [`marker-${end}`]: head ? `url(#${nameOf(head)})` : null }, state ?? undefined);
  return { ...next, frames: next.frames.map((f) => ((root) => (root === f.root ? f : { ...f, root }))(replaced(f.root, svg.id, (n) => supplied(n, newId)))) };
}
