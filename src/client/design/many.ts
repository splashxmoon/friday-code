/**
 * Working on many things at once: what is selected in plain words, everything that looks alike, one element's look put on others a part
 * at a time, and words, names and numbers changed so that each goes on from its own. Only what is done to the design is here; the head
 * of the panel, the board's menu and the keys all use it.
 */
import type { DesignDoc, DesignSelection, DNode, StateName } from "../../design-model.js";
import { isTextNode, textOf } from "../../design-model.js";
import { lookOf, nodeIn, setFlags, setFx, setStyle, setText } from "../../design-ops.js";
import { targetOf } from "./inspect-desk.js";
import { bookOf, longhands, parseLen, patchFor, readColor, sum, toHex, type Patch, type Styles, type TokenBook } from "./inspect-values.js";

// ── What a look is made of ──

export const PARTS = ["fill", "stroke", "type", "effects", "layout", "size"] as const;
export type Part = (typeof PARTS)[number];
export const PART_NAMES: Record<Part, string> = { fill: "Fill", stroke: "Border", type: "Type", effects: "Effects", layout: "Layout", size: "Size" };
const OF: Record<Part, RegExp> = {
  fill: /^(background-.*|fill|fill-(opacity|rule)|-webkit-text-fill-color)$/,
  stroke: /^(border-(?!.*radius|collapse|spacing).*|outline-.*|stroke|stroke-.*|-webkit-text-stroke-.*)$/,
  type: /^(color|font-.*|line-height|letter-spacing|word-spacing|text-(?!shadow).*|white-space.*|hyphens|hanging-punctuation|direction|writing-mode|list-style-.*|column-(count|width|rule-.*)|overflow-wrap|-webkit-(line-clamp|box-orient|font-smoothing))$/,
  effects: /^(box-shadow|text-shadow|(-webkit-)?(backdrop-)?filter|opacity|mix-blend-mode|isolation|mask-.*|clip-path)$/,
  layout: /^(display|flex-(direction|wrap)|justify-(content|items)|align-(items|content)|(row|column)-gap|grid-(template|auto)-.*|padding-.*|overflow-[xy]|border-.*-radius|corner-.*-shape)$/,
  size: /^((min-|max-)?(width|height)|aspect-ratio)$/,
};
/** Words are painted with their colour, so that is their fill, and theirs alone. */
const inPart = (part: Part, prop: string, words: boolean): boolean => (prop === "color" ? part === (words ? "fill" : "type") : OF[part].test(prop));
const partOfStyle = (s: Styles, part: Part, words: boolean): Styles => Object.fromEntries(Object.entries(s).filter(([k]) => inPart(part, k, words)));

// ── A look, copied ──

/** What Copy properties took last: one element's look as it stood in the state being designed. */
export interface Copied {
  style: Record<string, string>;
  fx: DNode["fx"];
  words: boolean;
}
let copied: Copied | null = null;
const heard = new Set<() => void>();
export const copiedLook = (): Copied | null => copied;
export const onCopied = (fn: () => void): (() => void) => (heard.add(fn), () => void heard.delete(fn));
export function takeLook(n: DNode, state: StateName | null): void {
  copied = { style: { ...n.style, ...(state ? n.states?.[state] : {}) }, fx: n.fx, words: isTextNode(n) };
  heard.forEach((fn) => fn());
}
/** The parts there is something of to paste. */
export const partsOf = (c: Copied): Part[] => PARTS.filter((p) => (p === "effects" && c.fx) || Object.keys(partOfStyle(longhands(c.style), p, c.words)).length > 0);
/** All of it but place and size, over what is there; or only some parts, each just as it was on the other, so what that didn't have goes. */
export function putLook(doc: DesignDoc, ids: readonly string[], c: Copied, parts: readonly Part[] | null, state: StateName | null): DesignDoc {
  if (!parts) return setStyle(doc, ids, lookOf(c.style), state);
  const look = longhands(c.style);
  let out = doc;
  for (const id of ids) {
    const n = nodeIn(out, id);
    if (!n) continue;
    const was = (state ? n.states?.[state] : n.style) ?? {};
    const words = isTextNode(n);
    const patch: Patch = {};
    for (const p of parts) {
      for (const k of Object.keys(longhands(was))) if (inPart(p, k, words) && !(k === "color" && p === "type" && c.words)) patch[k] = null;
      Object.assign(patch, partOfStyle(look, p, c.words));
    }
    // The fill of words is their colour, the fill of a box what is behind it.
    if (parts.includes("fill") && words !== c.words) {
      const [from, to] = c.words ? ["color", "background-color"] : ["background-color", "color"];
      delete patch[from!];
      if (look[from!]) patch[to!] = look[from!]!;
    }
    out = setStyle(out, [id], patchFor(was, patch), state);
    if (parts.includes("effects") && !state) out = setFx(out, [id], c.fx ?? null);
  }
  return out;
}

// ── What looks alike ──

export const ALIKE = ["fill", "stroke", "type", "effects", "component", "all"] as const;
export type Alike = (typeof ALIKE)[number];
export const ALIKE_NAMES: Record<Alike, string> = { fill: "Same fill", stroke: "Same border", type: "Same type", effects: "Same effects", component: "Same component", all: "Alike in everything" };
/** What an element has from those it is in, when it says nothing itself. */
const HANDED = /^(color|font-(family|size|weight|style)|line-height|letter-spacing|text-(align|transform)|direction)$/;
const DRAWS = /^(svg|path|circle|rect|line|polyline|polygon|ellipse|g)$/;
interface Seen {
  n: DNode;
  /** Its own style and what it is handed, as longhands. */
  s: Styles;
}
/** Every element that can be picked on the board, with what it is handed. A frame itself isn't one: it is picked as a frame. */
function seenIn(doc: Pick<DesignDoc, "frames">): Seen[] {
  const out: Seen[] = [];
  const visit = (n: DNode, handed: Styles, top: boolean) => {
    if (n.tag === "#text" || ((n.hidden || n.locked) && !top)) return;
    const own = longhands(n.style);
    const s = { ...handed, ...own };
    if (!top) out.push({ n, s });
    const down = Object.fromEntries(Object.entries(s).filter(([k]) => HANDED.test(k)));
    for (const c of n.children) visit(c, down, false);
  };
  for (const f of doc.frames) visit(f.root, {}, true);
  return out;
}
/** A colour however it is written is one colour; one that stands for another by name is that name. */
const plain = (v: string, book: TokenBook): string => (v.includes("var(") ? v : ((c) => (c ? toHex(c) : v))(readColor(v, book)));
const said = (s: Styles, book: TokenBook): string => JSON.stringify(Object.entries(s).map(([k, v]) => [k, plain(v, book)]).sort(([a], [b]) => (a! < b! ? -1 : 1)));
const NOTHING = /^(none|normal|0px|0|transparent|1|auto|0s)$/;
/** What an element goes by in one respect; "" when it has nothing there to be alike in. */
function keyOf({ n, s }: Seen, by: Alike, book: TokenBook): string {
  const words = isTextNode(n);
  if (by === "component") return n.instance ? n.instance.main : n.main ? n.id : "";
  if (by === "all") {
    const own = Object.fromEntries(Object.entries(s).filter(([k]) => !HANDED.test(k) || words));
    return `${n.tag}|${n.instance?.main ?? ""}|${n.fx ? JSON.stringify(n.fx) : ""}|${said(lookOf(own), book)}`;
  }
  if (by === "type") {
    if (!words) return "";
    const t = Object.fromEntries(Object.entries(partOfStyle(s, "type", true)).filter(([k]) => /^(font-|line-height|letter-spacing|text-transform)/.test(k)));
    // A heading that says nothing of its size has the one headings come with.
    return `${/^h[1-6]$/.test(n.tag) ? n.tag : ""}${said(t, book)}`;
  }
  const part = partOfStyle(s, by, words);
  if (by === "fill" && !DRAWS.test(n.tag)) delete part.fill;
  if (by === "stroke") for (const side of ["top", "right", "bottom", "left"]) if (/^(none|hidden)$/.test(part[`border-${side}-style`] ?? "none")) for (const k of Object.keys(part)) if (k.startsWith(`border-${side}-`)) delete part[k];
  const has = Object.entries(part).filter(([, v]) => !NOTHING.test(v));
  if (!has.length && !(by === "effects" && n.fx)) return "";
  return `${by === "effects" && n.fx ? JSON.stringify(n.fx) : ""}${said(Object.fromEntries(has), book)}`;
}
/** Everything in the design that is as any of these are, these with it. */
export function alike(doc: DesignDoc, ids: readonly string[], by: Alike): string[] {
  const book = bookOf(doc.tokens);
  const all = seenIn(doc).map((x) => ({ id: x.n.id, key: keyOf(x, by, book) }));
  const mine = new Set(ids);
  const keys = new Set(all.filter((x) => mine.has(x.id) && x.key).map((x) => x.key));
  return all.filter((x) => mine.has(x.id) || keys.has(x.key)).map((x) => x.id);
}
/** What of these there is to go by. */
export function alikeBy(doc: DesignDoc, ids: readonly string[]): Alike[] {
  const book = bookOf(doc.tokens);
  const want = new Set(ids);
  const mine = seenIn(doc).filter((x) => want.has(x.n.id));
  return mine.length ? ALIKE.filter((by) => mine.some((x) => keyOf(x, by, book))) : [];
}
interface Used {
  key: string;
  ids: string[];
  /** The first that has it, to say what it is. */
  s: Styles;
  n: DNode;
}
/** The kinds of type and of effect a design has, the most used first. */
export function usedIn(doc: DesignDoc, by: "type" | "effects"): Used[] {
  const book = bookOf(doc.tokens);
  const found = new Map<string, Used>();
  for (const x of seenIn(doc)) {
    const key = keyOf(x, by, book);
    if (!key) continue;
    const was = found.get(key);
    if (was) was.ids.push(x.n.id);
    else found.set(key, { key, ids: [x.n.id], s: x.s, n: x.n });
  }
  return [...found.values()].sort((a, b) => b.ids.length - a.ids.length);
}

// ── In plain words ──

type Sort = [one: string, more: string];
const SORTS: Record<string, Sort> = {
  text: ["text", "texts"], heading: ["heading", "headings"], button: ["button", "buttons"], a: ["link", "links"], img: ["picture", "pictures"], video: ["video", "videos"], svg: ["icon", "icons"], input: ["field", "fields"], instance: ["instance", "instances"], component: ["component", "components"], list: ["list", "lists"], row: ["row", "rows"], stack: ["stack", "stacks"], grid: ["grid", "grids"], box: ["box", "boxes"], shape: ["shape", "shapes"],
};
export function sortOf(n: DNode): keyof typeof SORTS {
  if (n.main) return "component";
  if (n.instance) return "instance";
  if (/^h[1-6]$/.test(n.tag)) return "heading";
  if (n.tag === "button" || n.tag === "a" || n.tag === "img" || n.tag === "video" || n.tag === "svg") return n.tag;
  if (/^(input|textarea|select)$/.test(n.tag)) return "input";
  if (/^(ul|ol)$/.test(n.tag)) return "list";
  if (DRAWS.test(n.tag)) return "shape";
  if (isTextNode(n)) return "text";
  const s = longhands(n.style);
  if (/grid/.test(s.display ?? "")) return "grid";
  if (/flex/.test(s.display ?? "")) return (s["flex-direction"] ?? "row").startsWith("column") ? "stack" : "row";
  return "box";
}
export function countSorts(nodes: readonly DNode[]): { sort: string; n: number }[] {
  const count = new Map<string, number>();
  for (const n of nodes) ((k) => count.set(k, (count.get(k) ?? 0) + 1))(sortOf(n));
  return [...count].map(([k, n]) => ({ sort: SORTS[k]![n === 1 ? 0 : 1], n })).sort((a, b) => b.n - a.n);
}
/** "2 texts and a picture". */
export function saysOf(nodes: readonly DNode[]): string {
  const all = countSorts(nodes);
  if (all.length === 1 && all[0]!.n === 1) return cap(all[0]!.sort);
  const words = all.slice(0, 3).map((x) => `${x.n} ${x.sort}`);
  if (all.length > 3) words.splice(2, 1, `${all.slice(2).reduce((n, x) => n + x.n, 0)} more`);
  return words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}
const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);
/** Every element of a design. */
export function everyNode(doc: Pick<DesignDoc, "frames">): DNode[] {
  const out: DNode[] = [];
  const visit = (n: DNode) => {
    if (n.tag === "#text") return;
    out.push(n);
    // What an icon is drawn with is the icon.
    if (n.tag !== "svg") n.children.forEach(visit);
  };
  for (const f of doc.frames) f.root.children.forEach(visit);
  return out;
}

// ── Each from its own number ──

/** What is done to a number: "+10", "-10", "*2", "/2", "50%" of it. */
export type Sum = (n: number) => number;
/**
 * A sum that begins with what to do, so it goes on from what is there. `minus`: whether "-10" is that, or a value of its own, where the
 * field can hold one below nothing. `share`: whether "50%" is half of what is there.
 */
export function readSum(typed: string, o: { minus?: boolean; share?: boolean } = {}): { by: Sum; unit: string } | null {
  const t = typed.trim().replace(/−/g, "-").replace(/^[×x](?=\s*[\d.(])/i, "*").replace(/^÷/, "/");
  const pct = /^(\d+(?:[.,]\d+)?|[.,]\d+)\s*%$/.exec(t);
  if (pct) return o.share ? ((k) => ({ by: (n: number) => n * k, unit: "" }))(Number(pct[1]!.replace(",", ".")) / 100) : null;
  const m = /^([+\-*/])(=?)\s*(\S[\s\S]*)$/.exec(t);
  if (!m || (m[1] === "-" && !m[2] && !o.minus)) return null;
  const share = /^(\d+(?:\.\d+)?)\s*%$/.exec(m[3]!);
  if (share && (m[1] === "+" || m[1] === "-")) return ((k) => ({ by: (n: number) => (m[1] === "+" ? n * (1 + k) : n * (1 - k)), unit: "" }))(Number(share[1]) / 100);
  const l = parseLen(m[3]!) ?? sum(m[3]!);
  if (!l || (m[1] === "/" && !l.n) || (/[*/]/.test(m[1]!) && l.unit)) return null;
  const k = l.n;
  return { by: { "+": (n: number) => n + k, "-": (n: number) => n - k, "*": (n: number) => n * k, "/": (n: number) => n / k }[m[1] as "+"], unit: l.unit };
}

// ── Words and names of several ──

/** "#" is each one's place, counted from one, with as many figures as there are of it: "Card ##" is Card 01, Card 02. */
export const numbered = (text: string, at: number): string => text.replace(/#+(?![\p{L}\p{N}#])/gu, (m) => String(at + 1).padStart(m.length, "0"));
/** Changes the number in what is there: "$20" and "+5" is "$25". null: it has none. */
export function sumIn(text: string, by: Sum): string | null {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(text);
  if (!m) return null;
  const was = m[0];
  const places = was.split(".")[1]?.length ?? 0;
  const n = by(Number(was.replace(/,/g, "")));
  const tidy = Number(n.toFixed(Math.max(places, Number.isInteger(n) ? 0 : 2)));
  const out = was.includes(",") || Math.abs(tidy) >= 10_000 ? tidy.toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: 6 }) : places ? tidy.toFixed(Math.max(places, String(tidy).split(".")[1]?.length ?? 0)) : String(tidy);
  return text.slice(0, m.index) + out + text.slice(m.index + was.length);
}
export function sayWords(doc: DesignDoc, ids: readonly string[], typed: string): DesignDoc {
  const s = readSum(typed, { minus: true, share: true });
  const each = s && ids.every((id) => ((n) => n && sumIn(textOf(n), s.by) !== null)(nodeIn(doc, id)));
  return ids.reduce((d, id, i) => ((n) => (n ? setText(d, id, each ? sumIn(textOf(n), s.by)! : numbered(typed, i)) : d))(nodeIn(d, id)), doc);
}
export const callThem = (doc: DesignDoc, ids: readonly string[], typed: string): DesignDoc => ids.reduce((d, id, i) => setFlags(d, [id], { name: numbered(typed, i) }), doc);
/** What each is called now with a number after it: a number it ends in already goes. */
export const numberThem = (doc: DesignDoc, ids: readonly string[], nameOf: (n: DNode) => string): DesignDoc =>
  ids.reduce((d, id, i) => ((n) => (n ? setFlags(d, [id], { name: `${nameOf(n).replace(/\s*\d+$/, "").trim() || "Layer"} ${i + 1}` }) : d))(nodeIn(d, id)), doc);

export const pickedNodes = (doc: DesignDoc, sel: DesignSelection): DNode[] => targetOf(doc, sel).nodes;
