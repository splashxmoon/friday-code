/**
 * Everything the board and its panels do to a design, as plain functions from one design to the next (design-model.ts). None
 * changes what it is given; one that has nothing to do answers the same object, so it makes no step in the history. What a change
 * doesn't touch stays the same object too: the board and React draw again only what is a new one.
 */
import { guidesOf, mergedGuides, mergedPage, sameGuides } from "./design-guides.js";
import {
  allIds,
  cleanExports,
  cleanFx,
  cleanMotion,
  cleanOff,
  cleanTokens,
  designId,
  findNode,
  framesOf,
  freshIds,
  isDesignId,
  isStyleProp,
  isStyleValue,
  isTextNode,
  layerName,
  mapNode,
  MAX_DESIGN_BYTES,
  MAX_FRAMES,
  MAX_NODES,
  okAttr,
  oneRoot,
  parentOf,
  pathTo,
  STATE_NAMES,
  KEPT_FIELDS,
  textOf,
  VOID,
  walk,
  withIds,
  type DesignDoc,
  type DesignFrame,
  type DesignFx,
  type DesignMotion,
  type DesignExport,
  type DesignNote,
  type DesignOff,
  type DesignSelection,
  type DesignToken,
  type DNode,
  type StateName,
} from "./design-model.js";

export type Edge = "left" | "center" | "right" | "top" | "middle" | "bottom";
type Style = Record<string, string>;

// ── Styles: a shorthand and its parts never say two things ──

const SIDES = ["top", "right", "bottom", "left"] as const;
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;
/** What each shorthand sets, one level down. The writing-direction names are read left to right, as the board draws them. */
const PARTS: Record<string, string[]> = {
  "border-radius": CORNERS.map((c) => `border-${c}-radius`),
  "corner-shape": CORNERS.map((c) => `corner-${c}-shape`),
  gap: ["row-gap", "column-gap"],
  "grid-gap": ["row-gap", "column-gap"],
  "grid-row-gap": ["row-gap"],
  "grid-column-gap": ["column-gap"],
  overflow: ["overflow-x", "overflow-y"],
  border: ["border-width", "border-style", "border-color", "border-image"],
  background: ["image", "position", "size", "repeat", "attachment", "origin", "clip", "color"].map((p) => `background-${p}`),
  flex: ["flex-grow", "flex-shrink", "flex-basis"],
  "flex-flow": ["flex-direction", "flex-wrap"],
  outline: ["outline-width", "outline-style", "outline-color"],
  "text-decoration": ["line", "style", "color", "thickness"].map((p) => `text-decoration-${p}`),
  "place-items": ["align-items", "justify-items"],
  "place-content": ["align-content", "justify-content"],
  "place-self": ["align-self", "justify-self"],
  "grid-column": ["grid-column-start", "grid-column-end"],
  "grid-row": ["grid-row-start", "grid-row-end"],
  "grid-area": ["grid-row-start", "grid-column-start", "grid-row-end", "grid-column-end"],
  "grid-template": ["grid-template-rows", "grid-template-columns", "grid-template-areas"],
  font: ["font-style", "font-variant", "font-weight", "font-stretch", "font-size", "line-height", "font-family"],
  "list-style": ["list-style-type", "list-style-position", "list-style-image"],
  transition: ["property", "duration", "timing-function", "delay", "behavior"].map((p) => `transition-${p}`),
  animation: ["name", "duration", "timing-function", "delay", "iteration-count", "direction", "fill-mode", "play-state"].map((p) => `animation-${p}`),
};
for (const box of ["padding", "margin", "inset"]) {
  const side = (s: string) => (box === "inset" ? s : `${box}-${s}`);
  PARTS[box] = SIDES.map(side);
  PARTS[`${box}-inline`] = [side("left"), side("right")];
  PARTS[`${box}-block`] = [side("top"), side("bottom")];
  for (const [logical, s] of [["inline-start", "left"], ["inline-end", "right"], ["block-start", "top"], ["block-end", "bottom"]] as const) PARTS[`${box}-${logical}`] = [side(s)];
}
for (const what of ["width", "style", "color"]) PARTS[`border-${what}`] = SIDES.map((s) => `border-${s}-${what}`);
for (const s of SIDES) PARTS[`border-${s}`] = ["width", "style", "color"].map((w) => `border-${s}-${w}`);

const ATOMS = new Map<string, string[]>();
/** The longhands a property comes down to; itself when it is one. */
export function atomsOf(prop: string): string[] {
  const had = ATOMS.get(prop);
  if (had) return had;
  const parts = Object.hasOwn(PARTS, prop) ? PARTS[prop]! : null;
  const out = parts ? parts.flatMap(atomsOf) : [prop];
  if (parts) ATOMS.set(prop, out);
  return out;
}
/** For each property with a shorthand over it or parts under it: every property that sets some of the same thing. */
const RELATED = new Map<string, Set<string>>();
for (const p of Object.keys(PARTS))
  for (const a of atomsOf(p)) {
    if (!RELATED.has(a)) RELATED.set(a, new Set([a]));
    RELATED.get(a)!.add(p);
  }
for (const p of Object.keys(PARTS)) RELATED.set(p, new Set(atomsOf(p).flatMap((a) => [...RELATED.get(a)!])));

/** A value in words, with what is in brackets or quotes kept whole, and "/" and "," words of their own. */
export function cssWords(value: string): string[] {
  const out: string[] = [];
  let word = "";
  let depth = 0;
  let quote = "";
  const end = () => {
    if (word) out.push(word);
    word = "";
  };
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (quote) {
      word += c;
      if (c === "\\") word += value[++i] ?? "";
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") word += quote = c;
    else if (c === "(") depth++, (word += c);
    else if (c === ")") (depth = Math.max(0, depth - 1)), (word += c);
    else if (depth) word += c;
    else if (/\s/.test(c)) end();
    else if (c === "/" || c === ",") end(), out.push(c);
    else word += c;
  }
  end();
  return out;
}
const WIDE = /^(inherit|initial|unset|revert|revert-layer)$/i;
const LINE_STYLE = /^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset|wavy|auto)$/i;
const LENGTH = /^(-?[\d.]+([a-z%]+)?|thin|medium|thick|from-font|(calc|min|max|clamp)\(.*)$/i;
const isVar = (w: string) => /^var\(/i.test(w);

const box = (words: string[]): [string, string, string, string] | null => {
  if (!words.length || words.length > 4 || words.includes(",") || words.includes("/")) return null;
  const [t, r = t, b = t, l = r] = words as [string, string?, string?, string?];
  return [t, r!, b!, l!];
};
/** A line (a border, an outline, a text decoration): its width, style and colour, in any order. */
function lineParts(words: string[]): { width?: string; style?: string; color?: string } | null {
  const out: { width?: string; style?: string; color?: string } = {};
  const vars: string[] = [];
  for (const w of words) {
    if (w === "/" || w === ",") return null;
    if (isVar(w)) vars.push(w);
    else if (LINE_STYLE.test(w) && !out.style) out.style = w;
    else if (LENGTH.test(w) && !out.width) out.width = w;
    else if (!out.color) out.color = w;
    else return null;
  }
  // One var() alone may be all three; beside others it is what is missing, the colour first of all.
  if (vars.length && !out.style && !out.width && !out.color && vars.length < 3) return null;
  for (const v of vars.reverse()) {
    if (!out.color) out.color = v;
    else if (!out.width) out.width = v;
    else if (!out.style) out.style = v;
    else return null;
  }
  return out;
}
function backgroundParts(words: string[]): Style | null {
  if (words.length === 1 && isVar(words[0]!)) return { "background-color": words[0]! };
  const layers: Record<string, string[]>[] = [{}];
  let size = false;
  for (const [i, w] of words.entries()) {
    const at = layers.at(-1)!;
    const add = (k: string) => void (at[k] ??= []).push(w);
    if (w === ",") layers.push({}), (size = false);
    else if (w === "/") size = true;
    else if (/^none$|gradient\(|^(-webkit-)?(url|image|image-set|cross-fade|element|paint)\(/i.test(w)) add("image");
    else if (/^(repeat|repeat-x|repeat-y|no-repeat|space|round)$/i.test(w)) add("repeat");
    else if (/^(scroll|fixed|local)$/i.test(w)) add("attachment");
    else if (/^(border-box|padding-box|content-box|text)$/i.test(w)) add(at.origin ? "clip" : "origin");
    else if (size && (at.size?.length ?? 0) < 2 && (LENGTH.test(w) || /^(auto|cover|contain)$/i.test(w))) add("size");
    else if (LENGTH.test(w) || /^(left|right|top|bottom|center)$/i.test(w)) add("position");
    // A colour is only ever in the last layer.
    else if (!at.color && !words.slice(i).includes(",")) add("color");
    else return null;
  }
  const out: Style = {};
  const REST: Style = { image: "none", position: "0% 0%", size: "auto", repeat: "repeat", attachment: "scroll", origin: "padding-box", clip: "border-box" };
  for (const l of layers) if (l.origin && !l.clip) l.clip = l.origin;
  for (const k of Object.keys(REST)) if (layers.some((l) => l[k])) out[`background-${k}`] = layers.map((l) => l[k]?.join(" ") ?? REST[k]!).join(", ");
  const color = layers.at(-1)!.color?.[0];
  if (color) out["background-color"] = color;
  return out;
}
/**
 * A shorthand's value as its parts' values, one level down; null when they can't be told apart. `toward`: the property being set,
 * so a border is taken apart by its sides for a side, and otherwise into width, style and colour.
 */
export function partsOf(prop: string, value: string, toward = ""): Style | null {
  const names = Object.hasOwn(PARTS, prop) ? PARTS[prop]! : null;
  if (!names) return null;
  const strong = /\s*!\s*important\s*$/i.exec(value);
  if (strong) {
    const bare = partsOf(prop, value.slice(0, strong.index), toward);
    return bare && Object.fromEntries(Object.entries(bare).map(([k, v]) => [k, `${v} !important`]));
  }
  const words = cssWords(value);
  const each = (values: (string | undefined)[]) => Object.fromEntries(names.flatMap((n, i) => (values[i] ? [[n, values[i]!]] : [])));
  if (prop === "border" && /^border-(top|right|bottom|left)$/.test(toward)) return Object.fromEntries(SIDES.map((s) => [`border-${s}`, value]));
  if (words.length === 1 && (WIDE.test(words[0]!) || names.length === 1)) return each(names.map(() => words[0]));
  if (/^(padding|margin|inset|border-(width|style|color)|corner-shape)$/.test(prop)) return ((b) => b && each(b))(box(words));
  if (/^(padding|margin|inset)-(inline|block)$|^(gap|grid-gap|overflow|place-)/.test(prop)) return words.length && words.length < 3 && !words.includes("/") && !words.includes(",") ? each([words[0], words[1] ?? words[0]]) : null;
  if (prop === "border-radius") {
    const cut = words.indexOf("/");
    const across = box(cut < 0 ? words : words.slice(0, cut));
    const down = cut < 0 ? across : box(words.slice(cut + 1));
    return across && down && each(across.map((a, i) => (a === down[i] ? a : `${a} ${down[i]}`)));
  }
  if (/^border(-(top|right|bottom|left))?$/.test(prop)) {
    const l = lineParts(words);
    return l && each([l.width ?? "medium", l.style ?? "none", l.color ?? "currentcolor"]);
  }
  if (prop === "outline") return ((l) => l && each([l.width ?? "medium", l.style ?? "none", l.color ?? "currentcolor"]))(lineParts(words));
  if (prop === "text-decoration") {
    const lines = words.filter((w) => /^(none|underline|overline|line-through|blink)$/i.test(w));
    const l = lineParts(words.filter((w) => !lines.includes(w)));
    return l && lines.length ? each([lines.join(" "), l.style, l.color, l.width]) : null;
  }
  if (prop === "background") return backgroundParts(words);
  if (prop === "flex") {
    if (words.length === 1 && /^(none|auto)$/i.test(words[0]!)) return each(words[0]!.toLowerCase() === "none" ? ["0", "0", "auto"] : ["1", "1", "auto"]);
    const nums = words.filter((w) => /^[\d.]+$/.test(w));
    const rest = words.filter((w) => !/^[\d.]+$/.test(w));
    if (rest.length > 1 || nums.length > 2 || !words.length || rest.some((w) => isVar(w) || w === "," || w === "/")) return null;
    return each([nums[0] ?? "1", nums[1] ?? "1", rest[0] ?? "0%"]);
  }
  if (prop === "flex-flow") {
    const wrap = words.find((w) => /wrap/i.test(w));
    const dir = words.find((w) => /^(row|column)/i.test(w));
    return words.length === (wrap ? 1 : 0) + (dir ? 1 : 0) ? each([dir ?? "row", wrap ?? "nowrap"]) : null;
  }
  if (prop === "grid-column" || prop === "grid-row") {
    const cut = words.indexOf("/");
    if (cut < 0) return /^-?\d+$|^span$/i.test(words[0] ?? "") ? each([words.join(" "), "auto"]) : null;
    return each([words.slice(0, cut).join(" "), words.slice(cut + 1).join(" ")]);
  }
  return null;
}
/** What an element's own styles say a property is, through the shorthands over it; null when they say nothing or can't be read. */
export function styleValue(style: Style, prop: string): string | null {
  const near = RELATED.get(prop);
  if (!near) return style[prop] ?? null;
  const parts = Object.hasOwn(PARTS, prop) ? PARTS[prop]! : null;
  let out: string | null = null;
  const inside = (k: string, v: string): string | null => {
    if (k === prop) return v;
    if (!atomsOf(k).includes(prop)) return null;
    for (const [p, x] of Object.entries(partsOf(k, v, prop) ?? {})) {
      const hit = inside(p, x);
      if (hit !== null) return hit;
    }
    return null;
  };
  if (!parts) {
    for (const [k, v] of Object.entries(style)) if (near.has(k)) out = inside(k, v) ?? out;
    return out;
  }
  if (parts.length !== 4 && parts.length !== 2) return style[prop] ?? null;
  // A shorthand of sides is read from the sides, each through whatever set it last.
  const each = parts.map((p) => styleValue(style, p));
  if (each.some((v) => v === null || (prop === "border-radius" && v.includes(" ")))) return style[prop] ?? null;
  return each.every((v) => v === each[0]) ? each[0]! : (style[prop] ?? each.join(" "));
}
/** One shorthand without what `want` covers: its other parts, with null where those were; null when it can't be taken apart. */
function without(prop: string, value: string, want: ReadonlySet<string>, toward: string): [string, string | null][] | null {
  const atoms = atomsOf(prop);
  if (atoms.every((a) => want.has(a))) return [[prop, null]];
  if (!atoms.some((a) => want.has(a))) return [[prop, value]];
  const parts = partsOf(prop, value, toward);
  // It says nothing of what is being set (a background with no colour): it stays as it reads best, and the new value goes after it.
  if (!parts || !Object.keys(parts).some((p) => atomsOf(p).some((a) => want.has(a)))) return null;
  const out: [string, string | null][] = [];
  for (const [p, v] of Object.entries(parts)) {
    const rest = without(p, v, want, toward);
    if (!rest) return null;
    out.push(...rest);
  }
  return out;
}
function setOne(style: Style, prop: string, value: string | null): Style {
  const near = RELATED.get(prop);
  const entries = Object.entries(style);
  if (!near || !entries.some(([k]) => k !== prop && near.has(k))) {
    if (value === null) {
      if (!Object.hasOwn(style, prop)) return style;
      const { [prop]: _, ...rest } = style;
      return rest;
    }
    return style[prop] === value ? style : { ...style, [prop]: value };
  }
  if (value !== null && !Object.hasOwn(PARTS, prop) && styleValue(style, prop) === value) return style;
  const want = new Set(atomsOf(prop));
  const out = new Map<string, string>();
  const put = (k: string, v: string) => {
    const covers = RELATED.get(k);
    if (covers) for (const had of [...out.keys()]) if (had !== k && covers.has(had) && atomsOf(had).every((a) => atomsOf(k).includes(a))) out.delete(had);
    out.delete(k);
    out.set(k, v);
  };
  let placed = false;
  let last = false;
  for (const [k, v] of entries) {
    if (!near.has(k)) {
      out.set(k, v);
      continue;
    }
    const pieces = without(k, v, want, prop);
    if (!pieces) {
      put(k, v);
      last = true;
      continue;
    }
    for (const [p, x] of pieces) {
      if (x !== null) put(p, x);
      else if (value !== null && !placed) put(prop, value), (placed = true);
    }
  }
  if (value !== null && (!placed || last)) out.delete(prop), out.set(prop, value);
  const next = Object.fromEntries(out);
  return sameRecord(next, style, true) ? style : next;
}
/**
 * Styles with some set (or, with null or nothing, cleared). A shorthand takes the place of its parts; a part set under a shorthand
 * takes it apart, so `padding: 8px` with `padding-left: 4px` over it is four sides and never a guess. A value that isn't one is left.
 */
export function patchStyle(style: Style, patch: Record<string, string | null>): Style {
  let out = style;
  for (const [prop, raw] of Object.entries(patch)) {
    if (!isStyleProp(prop)) continue;
    const value = raw?.trim() || null;
    if (value === null || isStyleValue(value)) out = setOne(out, prop, value);
  }
  return out;
}

// ── Comparing ──

/** The same keys with the same values; `ordered`: in the same order too, which is what decides between two styles. */
function sameRecord(a: object | undefined, b: object | undefined, ordered = false): boolean {
  if (a === b) return true;
  const x = Object.entries(a ?? {}).filter(([, v]) => v !== undefined);
  const y = Object.entries(b ?? {}).filter(([, v]) => v !== undefined);
  if (x.length !== y.length) return false;
  if (ordered) return x.every(([k, v], i) => y[i]![0] === k && y[i]![1] === v);
  const in2 = new Map(y);
  return x.every(([k, v]) => in2.get(k) === v);
}
/** Two plain values that hold the same: for the fields that hold more than one line of things (KEPT_FIELDS). */
function sameDeep(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [Object.entries(a).filter(([, v]) => v !== undefined), b as Record<string, unknown>];
  return x.length === Object.values(y).filter((v) => v !== undefined).length && x.every(([k, v]) => sameDeep(v, y[k]));
}
/** Two elements that draw the same and are called the same, all through. */
export function sameNode(a: DNode, b: DNode): boolean {
  return a === b || (a.children.length === b.children.length && sameOwn(a, b) && a.children.every((c, i) => sameNode(c, b.children[i]!)));
}
/** The same but for what is in them. */
function sameOwn(a: DNode, b: DNode): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.tag === b.tag &&
      (a.text ?? "") === (b.text ?? "") &&
      (a.name ?? "") === (b.name ?? "") &&
      !a.hidden === !b.hidden &&
      !a.locked === !b.locked &&
      sameRecord(a.attrs, b.attrs) &&
      sameRecord(a.style, b.style, true) &&
      (a.states === b.states || STATE_NAMES.every((s) => sameRecord(a.states?.[s], b.states?.[s], true))) &&
      sameRecord(a.fx, b.fx) &&
      sameDeep(a.motion, b.motion) &&
      sameRecord(a.from, b.from) &&
      KEPT_FIELDS.every((k) => sameDeep(a[k], b[k])))
  );
}

// ── Finding ──

/** The frame an element is in. A frame's own id finds the frame. */
export function frameOf(doc: Pick<DesignDoc, "frames">, node: string): DesignFrame | null {
  return doc.frames.find((f) => f.id === node) ?? doc.frames.find((f) => findNode(f.root, node)) ?? null;
}
/** An element of the design; for a frame's own id, its root. */
export function nodeIn(doc: Pick<DesignDoc, "frames">, id: string): DNode | null {
  const f = frameOf(doc, id);
  return f && (f.id === id ? f.root : findNode(f.root, id));
}
/** How many elements a design has: it is saved up to MAX_NODES. */
export function nodeCount(doc: Pick<DesignDoc, "frames">): number {
  let all = 0;
  for (const f of doc.frames) {
    let n = counted.get(f.root);
    if (n === undefined) {
      n = 0;
      walk(f.root, () => void n!++);
      counted.set(f.root, n);
    }
    all += n;
  }
  return all;
}
/** Nothing is changed in place, so a frame that is the same object has as many as it had: a slider counts one frame, not the design. */
const counted = new WeakMap<DNode, number>();
/** From here on a design says that it is nearly full. */
const NEAR = 0.9;
const many = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
/** How near a design is to the most it can hold, and that in words; null while there is plenty of room. `bytes`: how big it last was, saved. */
export function fullness(doc: Pick<DesignDoc, "frames">, bytes = 0): { over: boolean; why: string } | null {
  const n = nodeCount(doc);
  const frames = doc.frames.length;
  if (n > MAX_NODES) return { over: true, why: `This design has ${many(n)} elements and can hold ${many(MAX_NODES)}. Take some out, or start another design for part of it.` };
  if (frames > MAX_FRAMES) return { over: true, why: `This design has ${frames} frames and can hold ${MAX_FRAMES}. Take some out, or start another design for part of it.` };
  const next = "Start another design for what comes next.";
  if (n >= MAX_NODES * NEAR) return { over: false, why: `This design has ${many(n)} of the ${many(MAX_NODES)} elements it can hold. ${next}` };
  if (frames >= MAX_FRAMES * NEAR) return { over: false, why: `This design has ${frames} of the ${MAX_FRAMES} frames it can hold. ${next}` };
  if (bytes >= MAX_DESIGN_BYTES * NEAR) return { over: false, why: `This design is nearly as big as Friday can save. ${next}` };
  return null;
}
/** Tags that are only drawn inside an <svg>, where nothing else is. */
const DRAWN = /^(path|circle|rect|line|polyline|polygon|ellipse|g|defs|use|stop|text|tspan|textPath|image|symbol|marker|mask|pattern|clipPath|linearGradient|radialGradient|filter|foreignObject|desc|animate\w*|set|fe[A-Z]\w*)$/;
const NO_ROOM = /^(#text|textarea|select|option|optgroup|video|canvas|foreignObject)$/;
/** Whether these can be put in an element and still be seen: it may hold others, and a box in a drawing or a line out of one shows nothing. */
function takes(doc: DesignDoc, to: DNode, nodes: readonly DNode[]): boolean {
  if (NO_ROOM.test(to.tag) || VOID.has(to.tag)) return false;
  const drawing = pathTo(frameOf(doc, to.id)!.root, to.id).some((n) => n.tag === "svg");
  return nodes.every((n) => n.tag === "#text" || (drawing ? DRAWN.test(n.tag) || n.tag === "title" : !DRAWN.test(n.tag)));
}
/** The elements asked for in the design's own order, without roots or any inside another of them. */
function picked(doc: DesignDoc, ids: readonly string[]): DNode[] {
  const want = new Set(ids);
  const out: DNode[] = [];
  if (want.size)
    for (const f of doc.frames)
      walk(f.root, (n, parent) => {
        if (!parent || !want.has(n.id)) return;
        out.push(n);
        return false;
      });
  return out;
}

// ── Changing ──

/** The design with each frame's root through `fn`; the same design when none of them changed. */
function withRoots(doc: DesignDoc, fn: (root: DNode, f: DesignFrame) => DNode): DesignDoc {
  let changed = false;
  const frames = doc.frames.map((f) => {
    const root = fn(f.root, f);
    if (root === f.root) return f;
    changed = true;
    return { ...f, root };
  });
  return changed ? { ...doc, frames } : doc;
}
/** A tree with each element's children through `fn` (the same list for no change), top down. */
function mapKids(n: DNode, fn: (n: DNode) => DNode[]): DNode {
  const kids = fn(n);
  let out = kids;
  for (let i = 0; i < kids.length; i++) {
    const next = mapKids(kids[i]!, fn);
    if (next === kids[i]) continue;
    if (out === kids) out = kids.slice();
    out[i] = next;
  }
  return out === n.children ? n : { ...n, children: out };
}
/** The elements asked for through `fn`. Text has no styles of its own, so it is left out. */
function change(doc: DesignDoc, ids: readonly string[], fn: (n: DNode) => DNode): DesignDoc {
  const want = new Set(ids);
  if (!want.size) return doc;
  const step = (n: DNode): DNode => {
    const self = want.has(n.id) && n.tag !== "#text" ? fn(n) : n;
    let kids = self.children;
    for (let i = 0; i < self.children.length; i++) {
      const next = step(self.children[i]!);
      if (next === self.children[i]) continue;
      if (kids === self.children) kids = kids.slice();
      kids[i] = next;
    }
    return kids === self.children ? self : { ...self, children: kids };
  };
  return withRoots(doc, (root, f) => {
    if (want.has(f.id)) want.add(root.id);
    return step(root);
  });
}
/** An element with one of its own fields set, or taken off with undefined. */
function withField<K extends "name" | "states" | "fx" | "motion" | "from" | "hidden" | "locked" | (typeof KEPT_FIELDS)[number]>(n: DNode, key: K, value: DNode[K] | undefined): DNode {
  if (value !== undefined) return { ...n, [key]: value };
  if (!(key in n)) return n;
  const { [key]: _, ...rest } = n;
  return rest as DNode;
}
/** Notes after elements went: one on something gone stays on its frame, one on something moved goes with it, a gone frame's go too. */
function tidyNotes(doc: DesignDoc): DesignDoc {
  if (!doc.notes.length) return doc;
  const frames = new Set(doc.frames.map((f) => f.id));
  const on = new Map<string, string>();
  if (doc.notes.some((n) => n.node)) for (const f of doc.frames) walk(f.root, (n) => void on.set(n.id, f.id));
  let changed = false;
  const notes = doc.notes.flatMap((n): DesignNote[] => {
    const at = n.node ? on.get(n.node) : undefined;
    if (at ? at === n.frame : frames.has(n.frame) && !n.node) return [n];
    changed = true;
    if (at) return [{ ...n, frame: at }];
    if (!frames.has(n.frame)) return [];
    const { node: _, ...rest } = n;
    return [rest];
  });
  return changed ? { ...doc, notes } : doc;
}
/** Nodes as they can go into a design: an id already used there, or twice among them, becomes a new one. Adds them to `used`. */
function adopt(nodes: readonly DNode[], used: Set<string>): DNode[] {
  const now = new Map<string, string>();
  const step = (n: DNode): DNode => {
    const id = isDesignId(n.id) && !used.has(n.id) ? n.id : designId(n.tag === "#text" ? "t" : "n");
    if (id !== n.id) now.set(n.id, id);
    used.add(id);
    const kids = n.children.map(step);
    return id === n.id && kids.every((k, i) => k === n.children[i]) ? n : { ...n, id, children: kids };
  };
  const out = nodes.map(step);
  return now.size ? out.map((n) => withIds(n, now)) : out;
}

/** Sets (or, with null, clears) styles on elements; with a state, on that state only. On a frame's own selection: its root. */
export function setStyle(doc: DesignDoc, ids: readonly string[], patch: Record<string, string | null>, state: StateName | null = null): DesignDoc {
  return change(doc, ids, (n) => {
    if (!state) {
      const style = patchStyle(n.style, patch);
      return style === n.style ? n : { ...n, style };
    }
    const had = n.states?.[state] ?? {};
    const next = patchStyle(had, patch);
    if (next === had) return n;
    const { [state]: _, ...others } = n.states ?? {};
    const states = Object.keys(next).length ? { ...n.states, [state]: next } : others;
    return withField(n, "states", Object.keys(states).length ? states : undefined);
  });
}
/** Nothing Friday keeps in a field of its own (style, its data- marks) is set this way, nor anything a design may not hold. */
export function setAttr(doc: DesignDoc, id: string, name: string, value: string | null): DesignDoc {
  if (/^(style|data-(d|name|fx|motion|component|main|instance|part|slot|off|exports|hidden|locked|hover|pressed|focus|disabled))$/i.test(name) || (value !== null && !okAttr(name, value))) return doc;
  return change(doc, [id], (n) => {
    if (value !== null) return n.attrs[name] === value ? n : { ...n, attrs: { ...n.attrs, [name]: value } };
    if (!Object.hasOwn(n.attrs, name)) return n;
    const { [name]: _, ...attrs } = n.attrs;
    return { ...n, attrs };
  });
}
/**
 * An element with its words changed as an editor would: only the piece that differs, where it differs, so what is bold, a link or
 * an icon beside the words stays. A part left with no words goes.
 */
function retype(n: DNode, text: string): DNode {
  const old = textOf(n);
  let from = 0;
  while (from < old.length && from < text.length && old[from] === text[from]) from++;
  let tail = 0;
  while (tail < old.length - from && tail < text.length - from && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  const to = old.length - tail;
  let at = 0;
  let put = false;
  const step = (x: DNode): DNode | null => {
    if (x.tag !== "#text") {
      const kids = x.children.map(step).filter((c) => c !== null);
      if (kids.length === x.children.length && kids.every((k, i) => k === x.children[i])) return x;
      return kids.length || x === n ? { ...x, children: kids } : null;
    }
    const t = x.text ?? "";
    const start = at;
    at += t.length;
    if (at < from || (at === from && to > from) || start > to || (put && start >= to)) return x;
    const words = t.slice(0, Math.max(0, from - start)) + (put ? "" : text.slice(from, text.length - tail)) + t.slice(Math.max(0, to - start));
    put = true;
    return words === t ? x : words ? { ...x, text: words } : null;
  };
  const next = step(n)!;
  return put || !text ? next : { ...next, children: [...next.children, { id: designId("t"), tag: "#text", text, attrs: {}, style: {}, children: [] }] };
}
/**
 * The words in an element, or in a piece of text itself. A line break shows: the element is given white-space that keeps it,
 * unless it has one that does.
 */
export function setText(doc: DesignDoc, id: string, text: string): DesignDoc {
  const words = text.replace(/\r\n?/g, "\n");
  const node = nodeIn(doc, id);
  if (!node || VOID.has(node.tag) || textOf(node) === words) return doc;
  const lines = (n: DNode): DNode => {
    const ws = n.style["white-space"] ?? "";
    if (!words.includes("\n") || /^(pre|break-spaces)/.test(ws) || n.tag === "pre" || n.tag === "textarea") return n;
    return { ...n, style: patchStyle(n.style, { "white-space": ws === "nowrap" ? "pre" : "pre-wrap" }) };
  };
  if (node.tag !== "#text") return tidyNotes(change(doc, [node.id], (n) => lines(retype(n, words))));
  const parent = parentOf(frameOf(doc, id)!.root, id)!;
  return change(doc, [parent.id], (n) => lines({ ...n, children: n.children.map((c) => (c.id === id ? { ...c, text: words } : c)) }));
}
/** A frame's own id: its name is the frame's, the rest is its root's. */
export function setFlags(doc: DesignDoc, ids: readonly string[], patch: { name?: string; hidden?: boolean; locked?: boolean }): DesignDoc {
  const { name, ...flags } = patch;
  let out = doc;
  if (name !== undefined) {
    const frames = ids.filter((id) => doc.frames.some((f) => f.id === id));
    for (const id of frames) out = setFrame(out, id, { name });
    const called = name.trim().slice(0, 80) || undefined;
    out = named(out, ids.filter((id) => !frames.includes(id)), called);
  }
  return change(out, ids, (n) => {
    let next = n;
    for (const k of ["hidden", "locked"] as const) if (flags[k] !== undefined && !next[k] !== !flags[k]) next = withField(next, k, flags[k] || undefined);
    return next;
  });
}
const named = (doc: DesignDoc, ids: readonly string[], name: string | undefined) => change(doc, ids, (n) => (n.name === name ? n : withField(n, "name", name)));

export function setFx(doc: DesignDoc, ids: readonly string[], fx: DesignFx | null): DesignDoc {
  const next = fx ? cleanFx(fx) : undefined;
  if (fx && !next) return doc;
  return change(doc, ids, (n) => (sameRecord(n.fx, next) ? n : withField(n, "fx", next)));
}
/** Motion that moves nothing is no motion. */
export function setMotion(doc: DesignDoc, ids: readonly string[], motion: DesignMotion | null): DesignDoc {
  const next = motion ? cleanMotion(motion) : undefined;
  return change(doc, ids, (n) => (sameDeep(n.motion, next) ? n : withField(n, "motion", next)));
}
/** How an element is saved as files; none takes the settings off. */
export function setExports(doc: DesignDoc, ids: readonly string[], list: DesignExport[]): DesignDoc {
  const next = cleanExports(list);
  return change(doc, ids, (n) => (sameDeep(n.exports, next) ? n : withField(n, "exports", next)));
}
/** Styles and what is turned off of them, set in one: what withStack (design-stack.ts) answers. */
export function setStack(doc: DesignDoc, ids: readonly string[], fn: (n: DNode) => { style: Record<string, string | null>; off?: DesignOff | undefined }): DesignDoc {
  return change(doc, ids, (n) => {
    const to = fn(n);
    const style = patchStyle(n.style, to.style);
    const off = cleanOff(to.off);
    const next = style === n.style ? n : { ...n, style };
    return sameDeep(n.off, off) ? next : withField(next, "off", off);
  });
}

// ── Tokens ──

const uses = (value: string, name: string) => value.includes(name) && new RegExp(`var\\(\\s*${name}(?![\\w-])`).test(value);
/** Every place a style is written in the design, through `fn`: on elements, their states, what is turned off, and an instance's own. */
function mapValues(doc: DesignDoc, fn: (value: string) => string): DesignDoc {
  const deep = (v: unknown): unknown => {
    if (typeof v === "string") return fn(v);
    if (!v || typeof v !== "object") return v;
    if (Array.isArray(v)) return ((out) => (out.every((x, i) => x === v[i]) ? v : out))(v.map(deep));
    const from = Object.entries(v);
    const out = from.map(([k, x]) => [k, deep(x)] as const);
    return out.every(([, x], i) => x === from[i]![1]) ? v : Object.fromEntries(out);
  };
  const step = (n: DNode): DNode => {
    let out = n;
    const put = (patch: Partial<DNode>) => void (out = { ...out, ...patch });
    // A drawing says a colour in an attribute: fill="var(--ink)".
    const SAID = ["style", "attrs", "states", "off", "fx"] as const;
    for (const k of SAID) {
      const next = deep(n[k]);
      if (next !== n[k]) put({ [k]: next });
    }
    if (n.instance?.over) {
      const over = Object.fromEntries(Object.entries(n.instance.over).map(([k, o]) => [k, { ...o, ...Object.fromEntries(SAID.flatMap((f) => (o[f] ? [[f, deep(o[f])]] : []))) }]));
      if (!sameDeep(over, n.instance.over)) put({ instance: { ...n.instance, over } });
    }
    if (n.instance?.kept) {
      const was = n.instance.kept;
      const kept = Object.fromEntries(Object.entries(was).map(([k, x]) => [k, step(x)]));
      if (Object.keys(was).some((k) => was[k] !== kept[k])) put({ instance: { ...out.instance!, kept } });
    }
    const kids = n.children.map(step);
    if (kids.some((k, i) => k !== n.children[i])) put({ children: kids });
    return out;
  };
  const tokens = doc.tokens.map((t) => ((value) => (value === t.value ? t : { ...t, value }))(fn(t.value)));
  const next = withRoots(doc, step);
  return tokens.some((t, i) => t !== doc.tokens[i]) ? { ...next, tokens } : next;
}
/** `var(--name)` in a value as something else: the whole of it, with what it falls back to. */
function swapVar(value: string, name: string, to: string): string {
  if (!uses(value, name)) return value;
  let out = "";
  for (let i = 0; i < value.length; ) {
    const m = new RegExp(`^var\\(\\s*${name}(?![\\w-])`).exec(value.slice(i));
    if (!m || /[\w-]/.test(value[i - 1] ?? "")) {
      out += value[i++];
      continue;
    }
    let depth = 0;
    let end = i;
    for (; end < value.length; end++) if (value[end] === "(") depth++;
      else if (value[end] === ")" && !--depth) break;
    out += to;
    i = end + 1;
  }
  return out;
}
/**
 * Adds a token, or changes the one named `was`. All that uses it says var(--name), so a new value reaches it by itself, and a new name
 * is written in everywhere it was. Refuses (the same design) a name or a value that isn't one, a name that is taken, and a token that
 * would come round to itself.
 */
export function setToken(doc: DesignDoc, token: DesignToken, was?: string): DesignDoc {
  const next = cleanTokens([{ ...token, own: true }])[0];
  if (!next || (next.name !== was && doc.tokens.some((t) => t.name === next.name))) return doc;
  const at = was ? doc.tokens.findIndex((t) => t.name === was) : -1;
  if (was && at < 0) return doc;
  if (at >= 0 && sameRecord(doc.tokens[at], next)) return doc;
  const renamed = was && was !== next.name ? mapValues(doc, (v) => swapVar(v, was, `var(${next.name})`)) : doc;
  const tokens = at < 0 ? [...renamed.tokens, next] : renamed.tokens.map((t, i) => (i === at ? next : t));
  const reaches = (name: string, seen: Set<string>): boolean => {
    const t = tokens.find((x) => x.name === name);
    return !!t && [...t.value.matchAll(/var\(\s*(--[\w-]+)/g)].some(([, to]) => to === next.name || (!seen.has(to!) && reaches(to!, seen.add(to!))));
  };
  return reaches(next.name, new Set()) ? doc : { ...renamed, tokens };
}
/** Takes tokens out. What used one keeps the look it had: the value is written where the name was. */
export function removeTokens(doc: DesignDoc, names: readonly string[]): DesignDoc {
  let out = doc;
  for (const name of names) {
    const t = out.tokens.find((x) => x.name === name);
    if (t) out = mapValues({ ...out, tokens: out.tokens.filter((x) => x !== t) }, (v) => swapVar(v, name, t.value));
  }
  return out;
}

/** Puts nodes in a parent at an index (at the end without one). They keep their ids unless the design has them already. */
export function insert(doc: DesignDoc, parent: string, nodes: DNode[], index?: number): DesignDoc {
  const to = nodeIn(doc, parent);
  if (!to || !nodes.length || !takes(doc, to, nodes)) return doc;
  const add = adopt(nodes, allIds(doc));
  const at = index === undefined || Number.isNaN(index) ? to.children.length : Math.max(0, Math.min(to.children.length, index));
  return change(doc, [to.id], (n) => ({ ...n, children: [...n.children.slice(0, at), ...add, ...n.children.slice(at)] }));
}
/**
 * What only Friday reads (a component, an instance, a slot, what is turned off, how it is exported), kept on the elements that are
 * still there when a coding tool wrote them again without it.
 */
export function keepOwn(old: DNode, next: DNode): DNode {
  const was = new Map<string, DNode>();
  walk(old, (n) => void (KEPT_FIELDS.some((k) => n[k] !== undefined) && was.set(n.id, n)));
  if (!was.size) return next;
  const step = (n: DNode): DNode => {
    const kids = n.children.map(step);
    let out = kids.every((k, i) => k === n.children[i]) ? n : { ...n, children: kids };
    const from = was.get(n.id);
    if (from && from.tag !== "#text" && n.tag !== "#text") for (const k of KEPT_FIELDS) if (from[k] !== undefined && n[k] === undefined) out = { ...out, [k]: from[k] };
    return out;
  };
  return step(next);
}
/** The new one's ids are kept, unless something outside what it replaces has them. In place of a frame's root it is the root. */
export function replaceNode(doc: DesignDoc, id: string, node: DNode): DesignDoc {
  const old = nodeIn(doc, id);
  if (!old || old === node) return doc;
  const used = allIds(doc);
  walk(old, (n) => void used.delete(n.id));
  const top = doc.frames.some((f) => f.root === old);
  const next = adopt([keepOwn(old, top ? (oneRoot([node]) ?? node) : node)], used)[0]!;
  if (top && next.tag === "#text") return doc;
  return tidyNotes(withRoots(doc, (root) => mapNode(root, old.id, () => next)));
}
/** Takes elements out; with none, the frame, or each of the frames selected. A frame's root is never taken out of it. */
export function remove(doc: DesignDoc, sel: DesignSelection): DesignDoc {
  if (!sel.nodes.length) {
    const out = new Set(framesOf(sel));
    return doc.frames.some((f) => out.has(f.id)) ? tidyNotes({ ...doc, frames: doc.frames.filter((f) => !out.has(f.id)) }) : doc;
  }
  const gone = new Set(picked(doc, sel.nodes));
  if (!gone.size) return doc;
  return tidyNotes(withRoots(doc, (root) => mapKids(root, (n) => (n.children.some((c) => gone.has(c)) ? n.children.filter((c) => !gone.has(c)) : n.children))));
}
/**
 * Moves elements to a parent and index, in the order the design has them. `index` counts the parent's children as they are now, the
 * moved ones included: "before the child at `index`", so a drop line between two of them needs no sums. Refuses to put one inside itself.
 */
export function move(doc: DesignDoc, ids: readonly string[], parent: string, index: number): DesignDoc {
  const to = nodeIn(doc, parent);
  const list = picked(doc, ids);
  if (!to || !list.length || list.some((n) => findNode(n, to.id)) || !takes(doc, to, list)) return doc;
  const moving = new Set(list);
  const at = Number.isNaN(index) ? to.children.length : Math.max(0, Math.min(to.children.length, index));
  const stay = (kids: DNode[]) => kids.filter((c) => !moving.has(c));
  const kids = [...stay(to.children.slice(0, at)), ...list, ...stay(to.children.slice(at))];
  if (kids.length === to.children.length && kids.every((k, i) => k === to.children[i])) return doc;
  return tidyNotes(withRoots(doc, (root) => mapKids(root, (n) => (n.id === to.id ? kids : n.children.some((c) => moving.has(c)) ? stay(n.children) : n.children))));
}
/** One place earlier (-1) or later (1) among its siblings. Several move together, and stop together at the end. */
export function shift(doc: DesignDoc, ids: readonly string[], by: -1 | 1): DesignDoc {
  const moving = new Set(picked(doc, ids));
  if (!moving.size) return doc;
  // A space between two tags is a sibling too, and passing only that would look like nothing happened.
  const blank = (n: DNode) => n.tag === "#text" && !n.text?.trim();
  return withRoots(doc, (root) =>
    mapKids(root, (n) => {
      if (!n.children.some((c) => moving.has(c))) return n.children;
      const kids = n.children.slice();
      const order = [...kids.keys()];
      for (const i of by < 0 ? order : order.reverse()) {
        if (!moving.has(kids[i]!)) continue;
        let j = i + by;
        while (kids[j] && blank(kids[j]!)) j += by;
        if (!kids[j] || moving.has(kids[j]!)) continue;
        kids.splice(j, 0, ...kids.splice(i, 1));
      }
      return kids.every((k, i) => k === n.children[i]) ? n.children : kids;
    }),
  );
}
/** To the end of its siblings (1), drawn over the rest, or to the start (-1), under them. Several go together, in their order. */
export function toEnd(doc: DesignDoc, ids: readonly string[], end: -1 | 1): DesignDoc {
  const moving = new Set(picked(doc, ids));
  if (!moving.size) return doc;
  return withRoots(doc, (root) =>
    mapKids(root, (n) => {
      if (!n.children.some((c) => moving.has(c))) return n.children;
      const go = n.children.filter((c) => moving.has(c));
      const stay = n.children.filter((c) => !moving.has(c));
      const kids = end > 0 ? [...stay, ...go] : [...go, ...stay];
      return kids.every((k, i) => k === n.children[i]) ? n.children : kids;
    }),
  );
}
/** Where an element is and how big: what Paste properties leaves as it is, as Figma does. */
const PLACE = /^(position|inset|top|right|bottom|left|z-index|order|grid-(area|row|column)(-start|-end)?|(min-|max-)?(width|height)|margin(-.*)?)$/;
/** An element's look, for Paste properties: its style without where it is or how big. */
export function lookOf(style: Style): Record<string, string> {
  return Object.fromEntries(Object.entries(style).filter(([k]) => !PLACE.test(k)));
}
const px = (v: string | null | undefined): number | null => (v && /^-?(\d+\.?\d*|\.\d+)(px)?$/.test(v) && (v.endsWith("px") || Number(v) === 0) ? parseFloat(v) : null);
const round = (n: number) => Math.round(n * 100) / 100;
/** An absolutely placed element a little further along, or as it is when its place isn't in pixels. */
function nudged(n: DNode, dx: number, dy: number): DNode {
  if (n.style.position !== "absolute" && n.style.position !== "fixed") return n;
  const patch: Record<string, string> = {};
  for (const [side, d] of [["left", dx], ["top", dy]] as const) {
    const at = px(styleValue(n.style, side));
    if (at !== null) patch[side] = `${round(at + d)}px`;
  }
  const style = patchStyle(n.style, patch);
  return style === n.style ? n : { ...n, style };
}
/** Copies: a frame beside itself, elements right after the last of them in each parent, what is copied selected. */
export function duplicate(doc: DesignDoc, sel: DesignSelection): { doc: DesignDoc; sel: DesignSelection } {
  const list = picked(doc, sel.nodes);
  if (!list.length) {
    if (!sel.nodes.length && framesOf(sel).length > 1) {
      let next = doc;
      const made: string[] = [];
      for (const id of framesOf(sel)) {
        const one = duplicate(next, { frame: id, nodes: [] });
        if (one.doc !== next) ((next = one.doc), made.push(one.sel.frame!));
      }
      return made.length ? { doc: next, sel: cleanSelection(next, { frame: made[0]!, nodes: [], frames: made }) } : { doc, sel };
    }
    const f = doc.frames.find((x) => (sel.nodes.length ? sel.nodes.includes(x.root.id) : x.id === sel.frame));
    if (!f) return { doc, sel };
    const copy = { ...f, id: designId("f"), name: freeName(doc, `${f.name} copy`), ...beside(doc.frames, f), root: freshIds(f.root) };
    return { doc: { ...doc, frames: doc.frames.flatMap((x) => (x === f ? [f, copy] : [x])) }, sel: { frame: copy.id, nodes: [] } };
  }
  const from = new Set(list);
  const made: string[] = [];
  const next = withRoots(doc, (root) =>
    mapKids(root, (n) => {
      const at = n.children.findLastIndex((c) => from.has(c));
      if (at < 0) return n.children;
      // One placed by hand would lie exactly on the first and not be seen.
      const copies = n.children.filter((c) => from.has(c)).map((c) => nudged(freshIds(c), 16, 16));
      made.push(...copies.map((c) => c.id));
      return [...n.children.slice(0, at + 1), ...copies, ...n.children.slice(at + 1)];
    }),
  );
  return { doc: next, sel: { frame: frameOf(next, made[0]!)!.id, nodes: made } };
}
/**
 * Puts siblings in a new flex box where the first of them was. Without a direction it takes the way its parent already runs. It
 * keeps its parent's spacing and share of the room, so what is in it stays where it was; siblings placed by hand get a box around
 * where they are instead. Elements that are not siblings are left alone.
 */
export function group(doc: DesignDoc, ids: readonly string[], direction?: "row" | "column"): { doc: DesignDoc; id: string | null } {
  const list = picked(doc, ids);
  const parent = list.length ? parentOf(frameOf(doc, list[0]!.id)!.root, list[0]!.id) : null;
  // Between a table's rows, or a menu's choices, a box is nothing a browser draws.
  if (!parent || !list.every((n) => parent.children.includes(n)) || /^(table|thead|tbody|tfoot|tr|colgroup|select|optgroup)$/.test(parent.tag)) return { doc, id: null };
  const drawing = pathTo(frameOf(doc, parent.id)!.root, parent.id).some((n) => n.tag === "svg");
  // A paragraph ends where a <div> starts, once it is a page: in a line of words the box is a <span>.
  const box: DNode = { id: designId(), tag: drawing ? "g" : /^(p|span|a|label|button|h[1-6]|b|i|em|strong)$/.test(parent.tag) ? "span" : "div", attrs: {}, style: {}, children: list };
  const placed = list.map((n) => (n.style.position === "absolute" ? { n, x: px(styleValue(n.style, "left")), y: px(styleValue(n.style, "top")), w: px(n.style.width), h: px(n.style.height) } : null));
  if (drawing) box.style = {};
  else if (placed.every((p) => p && p.x !== null && p.y !== null)) {
    const at = placed as { n: DNode; x: number; y: number; w: number | null; h: number | null }[];
    const x = Math.min(...at.map((p) => p.x));
    const y = Math.min(...at.map((p) => p.y));
    box.style = { position: "absolute", left: `${round(x)}px`, top: `${round(y)}px` };
    if (at.every((p) => p.w !== null)) box.style.width = `${round(Math.max(...at.map((p) => p.x + p.w!)) - x)}px`;
    if (at.every((p) => p.h !== null)) box.style.height = `${round(Math.max(...at.map((p) => p.y + p.h!)) - y)}px`;
    box.children = at.map((p) => nudged(p.n, -x, -y));
  } else {
    const flex = /flex/.test(parent.style.display ?? "");
    const runs = flex && !(styleValue(parent.style, "flex-direction") ?? "row").startsWith("column") ? "row" : "column";
    const dir = direction ?? runs;
    box.style = { display: "flex", "flex-direction": dir };
    if (flex || /grid/.test(parent.style.display ?? "")) for (const k of ["gap", "row-gap", "column-gap"]) if (parent.style[k]) box.style[k] = parent.style[k]!;
    if (flex && dir === runs && parent.style["align-items"]) box.style["align-items"] = parent.style["align-items"]!;
    const grow = flex ? list.map((n) => Number(styleValue(n.style, "flex-grow") ?? 0) || 0) : [0];
    const share = dir === runs ? grow.reduce((a, b) => a + b, 0) : Math.max(...grow);
    if (share) box.style.flex = share === 1 ? "1" : `${round(share)} 1 0%`;
  }
  const taken = new Set(list);
  const next = withRoots(doc, (root) => mapKids(root, (n) => (n === parent ? n.children.flatMap((c) => (c === list[0] ? [box] : taken.has(c) ? [] : [c])) : n.children)));
  return { doc: next, id: box.id };
}
/** What is in a box, in its place. Words alone are left in it: outside it they would be nothing that can be picked. */
export function ungroup(doc: DesignDoc, id: string): { doc: DesignDoc; ids: string[] } {
  const box = nodeIn(doc, id);
  if (!box || !box.children.length || isTextNode(box) || box.tag === "svg" || doc.frames.some((f) => f.root === box)) return { doc, ids: [] };
  const x = box.style.position === "absolute" ? (px(styleValue(box.style, "left")) ?? 0) : 0;
  const y = box.style.position === "absolute" ? (px(styleValue(box.style, "top")) ?? 0) : 0;
  const kids = x || y ? box.children.map((c) => nudged(c, x, y)) : box.children;
  const next = withRoots(doc, (root) => mapKids(root, (n) => (n.children.includes(box) ? n.children.flatMap((c) => (c === box ? kids : [c])) : n.children)));
  return { doc: tidyNotes(next), ids: kids.filter((k) => k.tag !== "#text").map((k) => k.id) };
}

// ── Frames ──

const GAP = 80;
/** How wide something comes out, roughly: only the board can measure, and this only has to keep frames off each other. */
function guessWidth(n: DNode, font = 16): number {
  const size = px(n.style["font-size"]) ?? font;
  if (n.tag === "#text") return Math.min(600, (n.text ?? "").length * size * 0.55);
  const own = px(n.style.width);
  const pad = (px(styleValue(n.style, "padding-left")) ?? 0) + (px(styleValue(n.style, "padding-right")) ?? 0);
  if (own !== null) return own + (n.style["box-sizing"] === "content-box" ? pad : 0);
  const kids = n.children.filter((c) => !c.hidden && c.style.position !== "absolute").map((c) => guessWidth(c, size));
  const row = /flex/.test(n.style.display ?? "") && !(styleValue(n.style, "flex-direction") ?? "row").startsWith("column");
  const across = row || isTextNode(n) ? kids.reduce((a, b) => a + b, 0) + (px(styleValue(n.style, "column-gap")) ?? 0) * Math.max(0, kids.length - 1) : Math.max(0, ...kids);
  const drawn = { img: 300, video: 300, canvas: 300, svg: 24, input: 160, textarea: 180, select: 120 }[n.tag] ?? 0;
  const least = px(n.style["min-width"]) ?? (drawn && (parseFloat(n.attrs.width ?? "") || drawn));
  return Math.min(px(n.style["max-width"]) ?? 2000, Math.max(least, across + pad));
}
const widthOf = (f: DesignFrame) => f.w ?? Math.max(120, Math.ceil(guessWidth(f.root)));
/** The first clear place to the right of a frame, level with it. */
function beside(frames: readonly DesignFrame[], f: DesignFrame): { x: number; y: number } {
  const w = widthOf(f);
  const tall = (o: DesignFrame) => o.h ?? 800;
  let x = f.x + w + GAP;
  const level = frames.filter((o) => o.y < f.y + tall(f) && f.y < o.y + tall(o)).sort((a, b) => a.x - b.x);
  for (const o of level) if (o.x < x + w && x < o.x + widthOf(o) + GAP) x = o.x + widthOf(o) + GAP;
  return { x: round(x), y: f.y };
}
/** The board as wide and as tall as it usually is: frames are kept to a shape that fits it. */
const BOARD = { w: 880, h: 760 };
/**
 * Where a new frame of this width goes: right of everything, 80 clear, its top level with the first. With `tall` (how tall the board
 * drew the frames that have no height of their own) it goes at the end of the last row or starts a new one, whichever leaves the
 * whole design bigger to look at, so a component with many states is a few rows and not one long line.
 */
export function freeSpot(doc: Pick<DesignDoc, "frames">, w = 0, tall?: ReadonlyMap<string, number>): { x: number; y: number } {
  const last = doc.frames.at(-1);
  if (!last) return { x: 0, y: 0 };
  const right = { x: round(Math.max(...doc.frames.map((f) => f.x + widthOf(f))) + GAP), y: doc.frames[0]!.y };
  const all = doc.frames.map((f) => ({ x: f.x, y: f.y, w: widthOf(f), h: f.h ?? tall?.get(f.id) ?? Number.NaN }));
  if (!tall || !w || all.some((f) => Number.isNaN(f.h))) return right;
  // Its own height is not known yet: taken to be that of the tallest beside it.
  const { h: under } = all.at(-1)!;
  const h = Math.max(...all.filter((f) => f.y < last.y + under && last.y < f.y + f.h).map((f) => f.h));
  const level = all.filter((f) => f.y < last.y + h && last.y < f.y + f.h);
  const clear = Math.max(...level.map((f) => f.x + f.w)) + GAP;
  // Under a frame of another row when one begins near there, so the rows make columns.
  const column = all.map((f) => f.x).filter((x) => x >= clear && x <= clear + GAP * 2).sort((a, b) => a - b)[0];
  const end = { x: round(column ?? clear), y: last.y };
  const [left, top] = [Math.min(...all.map((f) => f.x)), Math.min(...all.map((f) => f.y))];
  const below = { x: round(left), y: round(Math.max(...all.map((f) => f.y + f.h)) + GAP) };
  const size = (at: { x: number; y: number }) =>
    Math.min(1, BOARD.w / (Math.max(at.x + w, ...all.map((f) => f.x + f.w)) - left), BOARD.h / (Math.max(at.y + h, ...all.map((f) => f.y + f.h)) - top));
  return size(end) >= size(below) ? end : below;
}
/** A name no other frame has: "Default copy", then "Default copy 2". */
function freeName(doc: Pick<DesignDoc, "frames">, name: string): string {
  const taken = new Set(doc.frames.map((f) => f.name));
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}
const side = (v: number | null | undefined, or: number | null): number | null => (v === null ? null : typeof v === "number" && Number.isFinite(v) ? round(Math.max(8, Math.min(20_000, v))) : or);
/** Without a place it goes to a free one, without a size it is a blank 360 by 240, or as big as the root it was given. */
export function addFrame(doc: DesignDoc, f: Partial<DesignFrame> & { root?: DNode }): { doc: DesignDoc; frame: DesignFrame } {
  const given = f.root && oneRoot([f.root]);
  const w = side(f.w, given ? null : 360);
  const h = side(f.h, given ? null : 240);
  const root = adopt([given || blankNode("frame")], allIds(doc))[0]!;
  let n = doc.frames.length + 1;
  while (doc.frames.some((x) => x.name === `Frame ${n}`)) n++;
  const at = freeSpot(doc);
  const free = isDesignId(f.id) && !doc.frames.some((x) => x.id === f.id);
  const frame: DesignFrame = { id: free ? f.id! : designId("f"), name: f.name?.trim().slice(0, 120) || `Frame ${n}`, x: Number.isFinite(f.x) ? round(f.x!) : at.x, y: Number.isFinite(f.y) ? round(f.y!) : at.y, w, h, root, ...guidesOf(f) };
  return { doc: { ...doc, frames: [...doc.frames, frame] }, frame };
}
export function setFrame(doc: DesignDoc, id: string, patch: Partial<Pick<DesignFrame, "name" | "x" | "y" | "w" | "h">>): DesignDoc {
  const f = doc.frames.find((x) => x.id === id);
  if (!f) return doc;
  const at = (v: number | undefined, or: number) => (typeof v === "number" && Number.isFinite(v) ? round(v) : or);
  const next: DesignFrame = { ...f, name: patch.name?.trim().slice(0, 120) || f.name, x: at(patch.x, f.x), y: at(patch.y, f.y), w: side(patch.w, f.w), h: side(patch.h, f.h) };
  return sameRecord(next, f) ? doc : { ...doc, frames: doc.frames.map((x) => (x === f ? next : x)) };
}
/** What an element takes from those around it, and would lose on its own. */
const INHERITED = "color font font-family font-size font-weight font-style line-height letter-spacing text-align text-transform white-space word-break direction".split(" ");
/** What placed it in its parent, and means nothing on its own. */
const PLACING = ["position", "inset", "margin", "flex", "align-self", "justify-self", "place-self", "order", "grid-area", "z-index"];
/** An element of a frame as a frame of its own beside it: a component to work on alone. The one it came from stays. */
export function lift(doc: DesignDoc, id: string): { doc: DesignDoc; frame: string | null } {
  const f = frameOf(doc, id);
  const path = f ? pathTo(f.root, f.id === id ? f.root.id : id) : [];
  const node = path.at(-1);
  if (!f || !node || node.tag === "#text") return { doc, frame: null };
  let keep: Style = {};
  for (const up of path.slice(0, -1)) keep = patchStyle(keep, Object.fromEntries(Object.entries(up.style).filter(([k]) => k.startsWith("--") || INHERITED.includes(k))));
  let style = patchStyle(node.style, Object.fromEntries(PLACING.map((k) => [k, null])));
  if (node.style.position === "absolute" || node.style.position === "relative") style = { position: "relative", ...style };
  // A size that is a share of its parent has no parent to be a share of.
  for (const k of ["width", "height"]) if (style[k]?.endsWith("%")) style = patchStyle(style, { [k]: null });
  const alone: DNode = freshIds({ ...node, style: patchStyle(keep, style) });
  if (alone.hidden) delete alone.hidden;
  const made = addFrame(doc, { name: freeName(doc, layerName(node)), w: null, h: null, root: alone });
  const at = beside(doc.frames, { ...made.frame, x: f.x + widthOf(f) - widthOf(made.frame), y: f.y });
  return { doc: { ...made.doc, frames: made.doc.frames.map((x) => (x === made.frame ? { ...x, ...at } : x)) }, frame: made.frame.id };
}
export function blankNode(kind: "box" | "text" | "frame"): DNode {
  const node = (tag: string, style: Style, children: DNode[] = []): DNode => ({ id: designId(), tag, attrs: {}, style, children });
  if (kind === "text") return node("p", { margin: "0", "font-size": "16px", "line-height": "1.5", color: "#1c1c1c" }, [{ id: designId("t"), tag: "#text", text: "Text", attrs: {}, style: {}, children: [] }]);
  if (kind === "box") return node("div", { width: "120px", height: "120px", background: "#e4e4e7", "border-radius": "8px" });
  return node("div", { display: "flex", "flex-direction": "column", gap: "12px", "min-height": "100%", padding: "24px", "box-sizing": "border-box", background: "#ffffff", color: "#1c1c1c" });
}
/**
 * The selection without anything the design no longer has, nor an element inside another selected one. When all of it is gone
 * nothing is selected, rather than the frame it was in: the next Delete would take the frame.
 */
export function cleanSelection(doc: DesignDoc, sel: DesignSelection): DesignSelection {
  if (!sel.nodes.length) {
    const there = new Set(doc.frames.map((f) => f.id));
    if (!sel.frames) return !sel.frame || there.has(sel.frame) ? sel : { frame: null, nodes: [] };
    // One frame of several is that frame selected, as it always was said.
    const frames = [...new Set(sel.frames)].filter((id) => there.has(id));
    const frame = sel.frame && frames.includes(sel.frame) ? sel.frame : (frames[0] ?? null);
    return frames.length < 2 ? { frame, nodes: [] } : frame === sel.frame && frames.length === sel.frames.length ? sel : { frame, nodes: [], frames };
  }
  const want = new Set(sel.nodes);
  const kept = new Map<string, string>();
  for (const f of doc.frames)
    walk(f.root, (n) => {
      if (!want.has(n.id)) return;
      kept.set(n.id, f.id);
      return false;
    });
  const nodes = [...want].filter((id) => kept.has(id));
  if (!nodes.length) return { frame: null, nodes: [] };
  const frame = nodes.some((id) => kept.get(id) === sel.frame) ? sel.frame : kept.get(nodes[0]!)!;
  return frame === sel.frame && nodes.length === sel.nodes.length && !sel.frames ? sel : { frame, nodes };
}

// ── Two versions of one design ──

/** Two lists that came from one, by key: `pick` says what each comes to. In the order of whichever side changed the order. */
function mergeLists<T>(base: readonly T[], mine: readonly T[], theirs: readonly T[], key: (t: T) => string, pick: (b: T | undefined, m: T | undefined, t: T | undefined) => T[]): T[] {
  const [b, m, t] = [base, mine, theirs].map((l) => new Map(l.map((x) => [key(x), x])));
  const shared = (l: readonly T[]) => l.map(key).filter((k) => b!.has(k) && m!.has(k) && t!.has(k));
  const wasMoved = shared(mine).join() !== shared(base).join();
  const [lead, other] = wasMoved ? [mine, theirs] : [theirs, mine];
  const order = lead.map(key);
  const has = new Set(order);
  // What only the other side has goes after what it followed there.
  let after = -1;
  for (const k of other.map(key)) {
    if (!has.has(k)) order.splice(after + 1, 0, k), has.add(k);
    after = order.indexOf(k);
  }
  return order.flatMap((k) => pick(b!.get(k), m!.get(k), t!.get(k)));
}
const nearly = (a: number, b: number) => Math.abs(a - b) < 0.011;
const samePlace = (a: DesignFrame, b: DesignFrame) => nearly(a.x, b.x) && nearly(a.y, b.y);
const sameInside = (a: DesignFrame, b: DesignFrame) => a === b || (a.name === b.name && (a.w ?? -1) === (b.w ?? -1) && (a.h ?? -1) === (b.h ?? -1) && sameGuides(a, b) && sameNode(a.root, b.root));
const sameFrame = (a: DesignFrame, b: DesignFrame) => samePlace(a, b) && sameInside(a, b);
/** What only one side changed is that side's; what both changed is mine. */
const three = <T>(b: T, m: T, t: T, same: (a: T, b: T) => boolean = Object.is): T => (same(m, t) || !same(b, m) ? m : t);

/** What of an element's style is where it is and the room it takes: an instance's own, whatever its component is like. */
export const PLACED = /^(position|inset|top|right|bottom|left|z-index|order|(align|justify|place)-self|flex|flex-(grow|shrink|basis)|grid-(area|row|column)(-.*)?|(margin|inset)(-.*)?)$/;
/** Two properties that can say the same thing of an element, so what both come to depends on which was set last. */
const akin = (a: string, b: string): boolean => {
  if (a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`)) return true;
  const kind = (k: string) => (/^border-(?!.*radius)/.test(k) ? "border" : /^(inset|top|right|bottom|left)(-|$)/.test(k) ? "inset" : /(^|-)gap$/.test(k) ? "gap" : /(^|-)radius$/.test(k) ? "radius" : k);
  return kind(a) === kind(b);
};
/**
 * One frame both sides worked in, element by element and property by property: the button one made taller and the title the other
 * made bigger are both in it. null where they did two different things to one and the same thing, which nobody but them can settle.
 */
function joinFrame(b: DesignFrame, m: DesignFrame, t: DesignFrame): DesignFrame | null {
  let clash = false;
  // What an instance shows of its component is drawn again from the component and from what the instance says of itself, and those are
  // what is settled here: two that differ just now in how it is drawn have nothing to settle.
  const quietly = <T>(quiet: boolean, fn: () => T): T => {
    const was = clash;
    const out = fn();
    if (quiet) clash = was;
    return out;
  };
  const pick = <T>(was: T, mine: T, theirs: T, same: (a: T, b: T) => boolean = Object.is): T => {
    if (same(mine, theirs) || same(was, theirs)) return mine;
    if (!same(was, mine)) clash = true;
    return theirs;
  };
  const record = (was: Record<string, string> = {}, mine: Record<string, string> = {}, theirs: Record<string, string> = {}, near = (x: string, y: string) => x === y): Record<string, string> => {
    const did = (side: Record<string, string>) => [...new Set([...Object.keys(was), ...Object.keys(side)])].filter((k) => was[k] !== side[k]);
    const [his, hers] = [did(mine), did(theirs)];
    if (!hers.length) return mine;
    if (!his.length) return theirs;
    const out = { ...mine };
    for (const k of hers) {
      if (mine[k] === theirs[k]) continue;
      if (his.some((j) => near(j, k))) clash = true;
      delete out[k];
      if (theirs[k] !== undefined) out[k] = theirs[k];
    }
    return out;
  };
  type Plain = Record<string, unknown>;
  const isPlain = (v: unknown): v is Plain => !!v && typeof v === "object" && !Array.isArray(v);
  /** What an instance or a component says, down to one property of one element: two that each said something else both said it. */
  const said = (was: unknown, mine: unknown, theirs: unknown, key = ""): unknown => {
    if (sameDeep(mine, theirs) || sameDeep(was, theirs)) return mine;
    if (sameDeep(was, mine)) return theirs;
    if (key === "filled") {
      const [w, x, y] = [was, mine, theirs].map((v) => (v ?? []) as string[]) as [string[], string[], string[]];
      return [...x.filter((k) => !w.includes(k) || y.includes(k)), ...y.filter((k) => !w.includes(k) && !x.includes(k))];
    }
    if (key === "props") {
      const [w, x, y] = [was, mine, theirs].map((v) => new Map(((v ?? []) as { id: string }[]).map((p) => [p.id, p]))) as [Map<string, unknown>, Map<string, unknown>, Map<string, unknown>];
      return [...new Set([...x.keys(), ...y.keys()])].flatMap((id) => ((p) => (p === undefined ? [] : [p]))(said(w.get(id), x.get(id), y.get(id), "prop")));
    }
    if (key === "options") {
      const [w, x, y] = [was, mine, theirs].map((v) => (v ?? []) as string[]) as [string[], string[], string[]];
      return [...x.filter((k) => !w.includes(k) || y.includes(k)), ...y.filter((k) => !w.includes(k) && !x.includes(k))];
    }
    const whole = key === "off" || key === "fx" || key === "motion" || (key === "prop" && !(mine && theirs)) || [was, mine, theirs].some((v) => isPlain(v) && "tag" in v);
    if (whole || ![was ?? {}, mine ?? {}, theirs ?? {}].every(isPlain)) return (clash = true), mine ?? theirs;
    const [w, x, y] = [was ?? {}, mine ?? {}, theirs ?? {}] as [Plain, Plain, Plain];
    if (key === "style" || (STATE_NAMES as readonly string[]).includes(key)) return record(w as Record<string, string>, x as Record<string, string>, y as Record<string, string>, akin);
    const out: Plain = {};
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const v = said(w[k], x[k], y[k], k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  };
  /** All of an element but what is in it. */
  const own = (was: DNode, mine: DNode, theirs: DNode, shown: boolean): DNode => {
    if (sameOwn(was, theirs) || sameOwn(mine, theirs)) return mine;
    if (sameOwn(was, mine)) return theirs;
    const { name: _n, text: _t, states: _s, fx: _f, motion: _m, from: _o, hidden: _h, locked: _l, ...rest } = mine;
    const [name, text] = quietly(shown, () => [pick(was.name ?? "", mine.name ?? "", theirs.name ?? ""), pick(was.text ?? "", mine.text ?? "", theirs.text ?? "")]);
    const like = shown || !!(was.instance && mine.instance && theirs.instance);
    const [fx, motion, from] = quietly(like, () => [pick(was.fx, mine.fx, theirs.fx, sameRecord), pick(was.motion, mine.motion, theirs.motion, sameDeep), pick(was.from, mine.from, theirs.from, sameRecord)]);
    const [hidden, locked] = quietly(shown, () => [pick(!!was.hidden, !!mine.hidden, !!theirs.hidden), pick(!!was.locked, !!mine.locked, !!theirs.locked)]);
    const states = quietly(like, () => Object.fromEntries(STATE_NAMES.map((s) => [s, record(was.states?.[s], mine.states?.[s], theirs.states?.[s], akin)] as const).filter(([, v]) => Object.keys(v).length)));
    const attrs = quietly(like, () => record(was.attrs, mine.attrs, theirs.attrs));
    const style = quietly(like, () => record(was.style, mine.style, theirs.style, akin));
    // But where an instance is, is its own.
    const place = (n: DNode) => Object.fromEntries(Object.entries(n.style).filter(([k]) => PLACED.test(k)));
    if (like && !shown) record(place(was), place(mine), place(theirs), akin);
    const tag = quietly(like, () => pick(was.tag, mine.tag, theirs.tag));
    const kept = Object.fromEntries(
      KEPT_FIELDS.flatMap((k) => {
        const all = was[k] && mine[k] && theirs[k];
        const v = (k === "instance" || k === "main") && all ? said(was[k], mine[k], theirs[k], k) : quietly(shown && k !== "instance", () => pick<unknown>(was[k], mine[k], theirs[k], sameDeep));
        return v === undefined ? [] : [[k, v]];
      }),
    );
    for (const k of KEPT_FIELDS) delete rest[k];
    return {
      ...rest,
      ...kept,
      tag,
      attrs,
      style,
      ...(name ? { name } : {}),
      ...(text || mine.text !== undefined ? { text } : {}),
      ...(Object.keys(states).length ? { states } : {}),
      ...(fx ? { fx } : {}),
      ...(motion ? { motion } : {}),
      ...(from ? { from } : {}),
      ...(hidden ? { hidden } : {}),
      ...(locked ? { locked } : {}),
    };
  };
  const byId = (f: DesignFrame) => {
    const all = new Map<string, DNode>();
    walk(f.root, (n) => void all.set(n.id, n));
    return all;
  };
  const [B, M, T] = [byId(b), byId(m), byId(t)];
  const ids = (n: DNode) => n.children.map((c) => c.id);
  const sameList = (x: string[], y: string[]) => x.length === y.length && x.every((id, i) => id === y[i]);
  const order = (was: string[], mine: string[], theirs: string[]): string[] => {
    if (sameList(was, theirs) || sameList(mine, theirs)) return mine;
    if (sameList(was, mine)) return theirs;
    const shared = (l: string[]) => l.filter((id) => was.includes(id) && mine.includes(id) && theirs.includes(id));
    pick(shared(was), shared(mine), shared(theirs), sameList);
    return mergeLists(was, mine, theirs, (id) => id, (w, x, y) => (x && y ? [x] : w ? [] : [(x ?? y)!]));
  };
  const done = new Set<string>();
  /** What is drawn in an instance of its component. Words in one with things of its own may be those. */
  const shownIn = (n: DNode, inside: DNode | null) => !!inside && (n.tag === "#text" ? !inside.instance?.filled?.length : !!n.part);
  const nextIn = (n: DNode, inside: DNode | null) => (n.instance ? n : shownIn(n, inside) ? inside : null);
  const build = (id: string, inside: DNode | null): DNode[] => {
    const [was, mine, theirs] = [B.get(id), M.get(id), T.get(id)];
    const one = (mine ?? theirs)!;
    const shown = shownIn(one, inside);
    // In two places at once, moved by both; or new to both and not the same.
    if (done.has(id) || (!was && mine && theirs && !sameNode(mine, theirs))) {
      if (!shown) clash = true;
      else if (done.has(id)) return [];
    }
    if (clash) return [one];
    done.add(id);
    const both = was && mine && theirs;
    const self = both ? own(was, mine, theirs, shown) : one;
    const list = both ? quietly(shown || !!self.instance, () => order(ids(was), ids(mine), ids(theirs))) : ids(one);
    const kids = list.flatMap((c) => build(c, nextIn(self, inside)));
    return [kids.length === self.children.length && kids.every((c, i) => c === self.children[i]) ? self : { ...self, children: kids }];
  };
  if (m.root.id !== t.root.id || m.root.id !== b.root.id) return null;
  const root = build(m.root.id, null)[0]!;
  const size = (x: number | null, y: number | null) => (x ?? -1) === (y ?? -1);
  const { guides: _g, lines: _l, ...rest } = m;
  const frame = { ...rest, ...mergedGuides(b, m, t), name: pick(b.name, m.name, t.name), w: pick(b.w, m.w, t.w, size), h: pick(b.h, m.h, t.h, size), root };
  // What isn't in it was taken out by one side, and the other had done nothing to it.
  const shown = new Set<string>();
  const mark = (n: DNode, inside: DNode | null): void => {
    if (shownIn(n, inside)) shown.add(n.id);
    for (const c of n.children) mark(c, nextIn(n, inside));
  };
  mark(m.root, null);
  mark(t.root, null);
  for (const [side, other] of [[M, T], [T, M]] as const) for (const [id, n] of side) if (!done.has(id) && !shown.has(id) && (other.has(id) || !B.has(id) || !sameOwn(B.get(id)!, n))) clash = true;
  return clash ? null : frame;
}

/**
 * Two versions that both came from `base`, as one: what only one side changed is taken from it, frame by frame and note by
 * note, and in a frame both changed, element by element (joinFrame). Where both changed the very same thing, mine is kept and
 * theirs is put beside it as "<name> (other copy)", so nothing anyone did is lost. The answer's rev is theirs, ready to be saved over it. Where a frame sits on the board is merged apart from
 * the frame: one side moving it while the other works in it is no clash. Something taken out on one side and changed on the other
 * stays, changed.
 */
export function mergeDocs(base: DesignDoc, mine: DesignDoc, theirs: DesignDoc): DesignDoc {
  const noteKey = (n: DesignNote) => n.id;
  const sameNote = (a: DesignNote, b: DesignNote) => sameRecord({ ...a, done: !!a.done }, { ...b, done: !!b.done });
  /** Frames a side wrote notes on: work on a frame, even when nothing in it changed. */
  const noted = (side: DesignDoc) => {
    const was = new Map(base.notes.map((n) => [n.id, n]));
    return new Set(side.notes.filter((n) => !was.has(n.id) || !sameNote(was.get(n.id)!, n)).map((n) => n.frame));
  };
  const [notedMine, notedTheirs] = [noted(mine), noted(theirs)];
  const other: DesignFrame[] = [];
  const kept = mergeLists(base.frames, mine.frames, theirs.frames, (f) => f.id, (b, m, t) => {
    if (!m || !t) {
      const left = (m ?? t)!;
      if (!left) return [];
      return b && sameFrame(b, left) && !(m ? notedMine : notedTheirs).has(left.id) ? [] : [left];
    }
    let inside = m;
    if (!sameInside(m, t)) {
      if (b && sameInside(b, m)) inside = t;
      else if (!b || !sameInside(b, t)) {
        const one = b ? joinFrame(b, m, t) : null;
        if (one) inside = one;
        else other.push(t);
      }
    }
    const place = samePlace(m, t) || !b || !samePlace(b, m) ? m : t;
    return [samePlace(inside, place) ? inside : { ...inside, x: place.x, y: place.y }];
  });
  const used = new Set<string>();
  let frames = kept.map((f) => {
    const root = adopt([f.root], used)[0]!;
    return root === f.root ? f : { ...f, root };
  });
  for (const t of other) {
    const at = frames.findIndex((f) => f.id === t.id);
    const copy: DesignFrame = { ...t, id: designId("f"), name: freeName({ frames }, `${t.name} (other copy)`), ...beside(frames, frames[at]!), root: freshIds(t.root) };
    frames = [...frames.slice(0, at + 1), copy, ...frames.slice(at + 1)];
  }

  const lost = (side: DesignDoc, frame: string) => !side.frames.some((f) => f.id === frame);
  const notes = mergeLists(base.notes, mine.notes, theirs.notes, noteKey, (b, m, t) => {
    if (!m || !t) {
      const left = (m ?? t)!;
      if (!left) return [];
      // Gone with its frame on a side, and the frame came back for the other's work in it: so does the note.
      return b && sameNote(b, left) && !lost(m ? theirs : mine, left.frame) ? [] : [left];
    }
    if (sameNote(m, t)) return [m];
    const words = !b || (m.text !== t.text && m.text !== b.text && t.text !== b.text);
    const from = b ?? m;
    const at = three(from, m, t, (x, y) => x.frame === y.frame && x.node === y.node && nearly(x.x, y.x) && nearly(x.y, y.y));
    const done = three(!!from.done, !!m.done, !!t.done);
    const { done: _, node: __, ...rest } = m;
    const one: DesignNote = { ...rest, frame: at.frame, ...(at.node ? { node: at.node } : {}), x: at.x, y: at.y, text: words ? m.text : three(from.text, m.text, t.text), ...(done ? { done: true } : {}) };
    return words && m.text !== t.text ? [one, { ...t, id: designId("c"), y: t.y + 24 }] : [one];
  });
  const uses = mergeLists(base.uses, mine.uses, theirs.uses, (u) => u.id, (b, m, t) => (m && t ? [m] : b ? [] : [(m ?? t)!]));
  const tokens = mergeLists(base.tokens, mine.tokens, theirs.tokens, (t) => t.name, (b, m, t) => {
    if (m && t) return [three(b ?? m, m, t, (x, y) => sameRecord(x, y))];
    const left = m ?? t;
    return left && !(b && sameRecord(b, left)) ? [left] : [];
  });
  const { folder: _, page: __, ...rest } = theirs;
  const folder = three(base.folder, mine.folder, theirs.folder);
  return tidyNotes({ ...rest, name: three(base.name, mine.name, theirs.name), ...(folder ? { folder } : {}), ...mergedPage(base, mine, theirs), frames, notes, uses, tokens, updatedAt: Math.max(mine.updatedAt, theirs.updatedAt) });
}
