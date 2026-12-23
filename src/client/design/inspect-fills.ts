/**
 * An element's fills as a person thinks of them (inspect-fill.tsx): most are one layer of its background, but a pattern or a mesh is
 * several that go together. Here they are told apart, written, and let through more or less. No DOM in it.
 *
 * Nothing marks a pattern in the design but its own CSS: it is read, written again, and only when both are the same is it one.
 */
import type { StackItem } from "../../design-model.js";
import { isPlain } from "../../design-stack.js";
import { partOf, withPart } from "./inspect-colour-math.js";
import { num, parseLen, readBlend, readColor, splitTop, toHex, writeBlend, type Blend, type Stop, type TokenBook } from "./inspect-values.js";

export type More = NonNullable<StackItem["more"]>;
export const withMore = (i: StackItem, more: More): StackItem => {
  const next = Object.fromEntries(Object.entries({ ...i.more, ...more }).filter(([, v]) => v));
  const { more: _, ...rest } = i;
  return Object.keys(next).length ? { ...rest, more: next } : rest;
};

// ── Patterns ──

export type PatternKind = "dots" | "lines" | "grid" | "checks" | "crosses";
export const PATTERNS: readonly { value: PatternKind; label: string }[] = [
  { value: "dots", label: "Dots" },
  { value: "lines", label: "Lines" },
  { value: "grid", label: "Grid" },
  { value: "checks", label: "Checks" },
  { value: "crosses", label: "Crosses" },
];
export interface Pattern {
  kind: PatternKind;
  /** Of a mark: a dot across, a line's thickness, a check's side, a cross from end to end. */
  size: number;
  /** Between one and the next. Checks have none. */
  gap: number;
  /** Lines and a grid go any way; dots stand in rows (0) or staggered (45); the others only stand straight. */
  turn: number;
  color: string;
  /** Between the marks. */
  back: string;
}
/** What each kind can be told. */
export const canTurn = (k: PatternKind) => k === "lines" || k === "grid";
export const STARTS: Record<PatternKind, Pick<Pattern, "size" | "gap" | "turn">> = {
  dots: { size: 3, gap: 13, turn: 0 },
  lines: { size: 1, gap: 11, turn: 45 },
  grid: { size: 1, gap: 23, turn: 0 },
  checks: { size: 12, gap: 0, turn: 0 },
  crosses: { size: 9, gap: 15, turn: 0 },
};
const px = (n: number) => `${num(n, 2)}px`;
const lines = (angle: number, p: Pattern, back: string) => `repeating-linear-gradient(${num(((angle % 360) + 360) % 360, 0)}deg, ${p.color} 0px ${px(p.size)}, ${back} ${px(p.size)} ${px(p.size + p.gap)})`;
const CLEAR = "transparent";
const NO_TOKENS: TokenBook = { list: [], by: new Map(), colors: [] };
const partOfIt = (c: string): number => (c === CLEAR ? 0 : partOf(c, NO_TOKENS));
/** The colour between as a layer of its own, its stops said so that it isn't taken for a colour that is a fill itself. */
const flat = (c: string) => `linear-gradient(${c} 0%, ${c} 100%)`;
const FLAT = /^linear-gradient\((.+) 0%, \1 100%\)$/;
/**
 * A pattern as the layers it takes, the one in front first. Marks that let more through than the colour between them stand on that
 * colour (a layer of its own), not on whatever is under the whole fill.
 */
export function writePattern(p: Pattern): StackItem[] {
  if (partOfIt(p.color) < partOfIt(p.back) - 0.01) return [...marks({ ...p, back: CLEAR }), { value: flat(p.back) }];
  return marks(p);
}
/** Only the last has the colour between: it would cover the others. */
function marks(p: Pattern): StackItem[] {
  const pitch = p.size + p.gap;
  if (p.kind === "lines") return [{ value: lines(180 + p.turn, p, p.back) }];
  if (p.kind === "grid") return [{ value: lines(180 + p.turn, p, CLEAR) }, { value: lines(90 + p.turn, p, p.back) }];
  if (p.kind === "checks") return [{ value: `repeating-conic-gradient(${p.color} 0% 25%, ${p.back} 0% 50%)`, more: { size: `${px(p.size * 2)} ${px(p.size * 2)}` } }];
  if (p.kind === "dots") {
    // Half a pixel to soften its edge: none, and a small one comes out jagged.
    const dot = (back: string) => `radial-gradient(circle, ${p.color} ${px(p.size / 2)}, ${back} ${px(p.size / 2 + 0.5)})`;
    if (!p.turn) return [{ value: dot(p.back), more: { size: `${px(pitch)} ${px(pitch)}` } }];
    const wide = Math.round(pitch * Math.SQRT2 * 10) / 10;
    const size = `${px(wide)} ${px(wide)}`;
    return [{ value: dot(CLEAR), more: { size } }, { value: dot(p.back), more: { size, position: `${px(wide / 2)} ${px(wide / 2)}` } }];
  }
  const thick = Math.max(1, Math.round(p.size / 7));
  const size = `${px(pitch)} ${px(pitch)}`;
  const bar = (w: number, h: number, back: string): StackItem => ({ value: `conic-gradient(from 270deg at ${px(w)} ${px(h)}, ${p.color} 90deg, ${back} 0deg)`, more: { size, position: `${px((pitch - w) / 2)} ${px((pitch - h) / 2)}` } });
  return [bar(p.size, thick, CLEAR), bar(thick, p.size, p.back)];
}
const pixels = (v: string | undefined): number => ((l) => (l && (l.unit === "px" || l.n === 0) ? l.n : NaN))(parseLen(v ?? ""));
/** The parts of a gradient between its brackets, each split at its spaces. */
const inner = (v: string, fn: string): string[][] | null => (v.startsWith(`${fn}(`) ? splitTop(v.slice(fn.length + 1, -1), ",").map((p) => splitTop(p, " ")) : null);
/** What the first layers might be, to be written again and compared. */
function guesses(items: readonly StackItem[]): [Pattern, number][] {
  const [a, b] = items;
  if (!a) return [];
  const at = (kind: PatternKind, size: number, gap: number, turn: number, color: string | undefined, back: string | undefined): Pattern => ({ kind, size, gap, turn, color: color ?? "", back: back ?? "" });
  const line = (i?: StackItem) => (i ? inner(i.value, "repeating-linear-gradient") : null);
  const one = line(a);
  if (one) {
    const [head, on, off] = one;
    const [angle, size, end] = [parseLen(head?.[0] ?? "")?.n ?? NaN, pixels(on?.[2]), pixels(off?.[2])];
    const turn = (angle + 180) % 360;
    return [[at("grid", size, end - size, turn, on?.[0], line(b)?.[2]?.[0]), 2], [at("lines", size, end - size, turn, on?.[0], off?.[0]), 1]];
  }
  const check = inner(a.value, "repeating-conic-gradient");
  const wide = pixels(splitTop(a.more?.size ?? "", " ")[0]);
  if (check) return [[at("checks", wide / 2, 0, 0, check[0]?.[0], check[1]?.[0]), 1]];
  const dot = inner(a.value, "radial-gradient");
  if (dot) {
    const size = pixels(dot[1]?.[1]) * 2;
    const loose = Math.round((wide / Math.SQRT2 - size) * 10) / 10;
    const back = b ? inner(b.value, "radial-gradient")?.[2]?.[0] : undefined;
    // The staggered ones first: each of their two layers is also a pattern by itself.
    return [...[Math.round(loose), Math.round(loose * 2) / 2, loose].map((gap): [Pattern, number] => [at("dots", size, gap, 45, dot[1]?.[0], back), 2]), [at("dots", size, Math.round((wide - size) * 100) / 100, 0, dot[1]?.[0], dot[2]?.[0]), 1]];
  }
  const bar = inner(a.value, "conic-gradient");
  if (!bar) return [];
  const size = pixels(bar[0]?.[3]);
  return [[at("crosses", size, wide - size, 0, bar[1]?.[0], b ? inner(b.value, "conic-gradient")?.[2]?.[0] : undefined), 2]];
}
const bare = (i: StackItem): string => JSON.stringify([i.value, i.more?.size ?? "", i.more?.position ?? ""]);
/** What only the fill as a whole has: how it blends and where it stops. */
const shared = (i: StackItem): string => JSON.stringify([i.off ?? false, i.more?.["blend-mode"] ?? "", i.more?.clip ?? "", i.more?.origin ?? "", i.more?.repeat ?? "", i.more?.attachment ?? ""]);
export function readPattern(items: readonly StackItem[]): { pattern: Pattern; count: number } | null {
  const all = guesses(items).flatMap(([p, count]): [Pattern, number][] => {
    const under = p.back === CLEAR && FLAT.exec(items[count]?.value ?? "")?.[1];
    return under ? [[{ ...p, back: under }, count + 1], [p, count]] : [[p, count]];
  });
  for (const [pattern, count] of all) {
    if (items.length < count || ![pattern.size, pattern.gap, pattern.turn].every(Number.isFinite) || !pattern.color || !pattern.back) continue;
    const made = writePattern(pattern);
    if (made.every((m, i) => bare(m) === bare(items[i]!) && shared(items[i]!) === shared(items[0]!))) return { pattern, count };
  }
  return null;
}

// ── A mesh: soft spots of colour over each other ──

export interface Spot {
  x: number;
  y: number;
  /** How far it goes, in percent of the way to the furthest corner. */
  far: number;
  color: string;
}
export const MOST_SPOTS = 8;
export const writeSpot = (s: Spot): string => `radial-gradient(circle at ${num(s.x, 1)}% ${num(s.y, 1)}%, ${s.color} 0%, transparent ${num(s.far, 1)}%)`;
function readSpot(i: StackItem): Spot | null {
  if (i.more?.size || i.more?.position || i.more?.repeat) return null;
  const b = readBlend(i.value);
  const [from, to] = b?.stops ?? [];
  if (!b || b.kind !== "radial" || b.repeat || b.space || b.shape !== "circle" || b.stops.length !== 2 || from!.at !== 0 || to!.color !== "transparent") return null;
  return { x: b.x, y: b.y, far: to!.at, color: from!.color };
}
export function readMesh(items: readonly StackItem[]): { spots: Spot[]; count: number } | null {
  const spots: Spot[] = [];
  for (const i of items) {
    const s = shared(i) === shared(items[0]!) ? readSpot(i) : null;
    if (!s) break;
    spots.push(s);
  }
  return spots.length > 1 ? { spots, count: spots.length } : null;
}
const CORNERS: readonly [number, number][] = [[12, 14], [86, 20], [78, 88], [18, 82], [50, 48], [50, 4], [96, 56], [4, 48]];
/** A gradient's colours as spots about the box, and back. */
export const meshOf = (b: Blend): Spot[] => {
  const stops = b.stops.length < 3 ? [...b.stops, ...b.stops] : b.stops;
  return stops.slice(0, MOST_SPOTS).map((s, i) => ({ x: CORNERS[i]![0], y: CORNERS[i]![1], far: 65, color: s.color }));
};
export const blendOf = (spots: readonly Spot[], kind: Blend["kind"]): Blend => ({ kind, repeat: false, angle: kind === "linear" ? 180 : 0, x: 50, y: 50, shape: "", space: "", stops: evenly(spots.map((s) => ({ color: s.color, at: 0 }))) });

// ── The list ──

export type FillKind = "Colour" | "Gradient" | "Mesh" | "Pattern" | "Picture";
export interface Fill {
  kind: FillKind;
  /** The layers it is made of, from this one on. */
  from: number;
  count: number;
  item: StackItem;
  pattern?: Pattern;
  spots?: Spot[];
}
/** A gradient that is the line round the box: it reaches under the border, and all in front of it stops short of that. */
export function lineAt(items: readonly StackItem[]): number {
  const i = items.length - 1;
  const last = items[i];
  return i > 0 && last && last.more?.origin === "border-box" && !last.more.clip && !last.off && readBlend(last.value) && items.slice(0, i).every((x) => x.off || /^(padding-box|text)$/.test(x.more?.clip ?? "")) ? i : -1;
}
/** Laid over all there is. Over a gradient line round the box they stop short of it, or it would no longer be a line. */
export const laidOver = (all: readonly StackItem[], to: readonly StackItem[]): StackItem[] => [...(lineAt(all) < 0 ? to : to.map((i) => withMore(i, { clip: "padding-box" }))), ...all];
export function fillsOf(all: readonly StackItem[]): Fill[] {
  const line = lineAt(all);
  const items = line < 0 ? all : all.slice(0, line);
  const out: Fill[] = [];
  for (let i = 0; i < items.length; ) {
    const item = items[i]!;
    const rest = items.slice(i);
    const pattern = isPlain(item.value) ? null : readPattern(rest);
    const mesh = pattern || isPlain(item.value) ? null : readMesh(rest);
    const count = pattern?.count ?? mesh?.count ?? 1;
    const kind: FillKind = isPlain(item.value) ? "Colour" : pattern ? "Pattern" : mesh ? "Mesh" : /gradient\(/i.test(item.value) ? "Gradient" : "Picture";
    out.push({ kind, from: i, count, item, ...(pattern ? { pattern: pattern.pattern } : {}), ...(mesh ? { spots: mesh.spots } : {}) });
    i += count;
  }
  return out;
}
/** One of them made again, the rest as they are. What it has as a whole (blend, where it stops, hidden) goes with it. */
export function putFill(all: readonly StackItem[], at: number, to: readonly StackItem[]): StackItem[] {
  const f = fillsOf(all)[at];
  return f ? [...all.slice(0, f.from), ...to, ...all.slice(f.from + f.count)] : [...all];
}
export function dressed(made: readonly StackItem[], was: StackItem): StackItem[] {
  const keep: More = Object.fromEntries((["blend-mode", "clip", "origin", "attachment"] as const).flatMap((k) => (was.more?.[k] ? [[k, was.more[k]!]] : [])));
  return made.map((m) => ({ ...withMore(m, keep), ...(was.off ? { off: true as const } : {}) }));
}
/** The fills in another order, each with all its layers; the line round the box stays last. */
export function moveFill(all: readonly StackItem[], from: number, to: number): StackItem[] {
  const list = fillsOf(all);
  const line = lineAt(all);
  const [one] = list.splice(from, 1);
  if (!one) return [...all];
  list.splice(to, 0, one);
  return [...list.flatMap((f) => all.slice(f.from, f.from + f.count)), ...(line < 0 ? [] : [all[line]!])];
}

// ── How much shows ──

/** The colours one layer is made of, each made again. null: it can't be taken apart. */
function eachStop(value: string, fn: (color: string) => string): string | null {
  if (isPlain(value)) return fn(value);
  const b = readBlend(value);
  return b ? writeBlend({ ...b, stops: b.stops.map((s) => ({ ...s, color: fn(s.color) })) }) : null;
}
const colorsOf = (f: Fill): string[] => (f.pattern ? [f.pattern.color, f.pattern.back] : f.spots ? f.spots.map((s) => s.color) : isPlain(f.item.value) ? [f.item.value] : (readBlend(f.item.value)?.stops.map((s) => s.color) ?? []));
/** From 0 to 1: as much as the part of it that shows the most. null: there is no saying (a picture says it itself). */
export function shownOf(f: Fill, book: TokenBook): number | null {
  const all = colorsOf(f).filter((c) => c !== CLEAR);
  return all.length ? Math.max(...all.map((c) => partOf(c, book))) : null;
}
/** The last one faded, and what it was made from: back up from 1% the difference between its colours has to be there still. */
let faded: { wrote: string; from: Fill } | null = null;
export function fade(f: Fill, to: number, book: TokenBook): StackItem[] {
  const from = faded && faded.wrote === JSON.stringify([f.item, f.count]) ? faded.from : f;
  const was = shownOf(from, book);
  if (was === null) return [f.item];
  const one = (c: string) => (c === CLEAR ? c : withPart(c, was ? partOf(c, book) * (to / was) : to, book));
  const made = from.pattern
    ? dressed(writePattern({ ...from.pattern, color: one(from.pattern.color), back: one(from.pattern.back) }), f.item)
    : from.spots
      ? dressed(from.spots.map((s) => ({ value: writeSpot({ ...s, color: one(s.color) }) })), f.item)
      : [{ ...f.item, value: eachStop(from.item.value, one) ?? f.item.value }];
  faded = { wrote: JSON.stringify([made[0], made.length]), from };
  return made;
}

// ── Gradients ──

/** The stops at the same distance from one to the next, in the order they have. */
export function evenly(stops: readonly Stop[]): Stop[] {
  return stops.map((s, i) => ({ ...s, at: stops.length < 2 ? 0 : Math.round((i / (stops.length - 1)) * 1000) / 10 }));
}
export const SPACES: readonly { value: string; label: string }[] = [
  { value: "", label: "sRGB" },
  { value: "in oklab", label: "OKLab" },
  { value: "in oklch", label: "OKLCH" },
];
export const READY: readonly { label: string; stops: Stop[] }[] = (
  [
    ["Dawn", "#ff9a8b", "#ff6a88", "#ff99ac"],
    ["Sunset", "#ffb347", "#ff5e62"],
    ["Peach", "#ffecd2", "#fcb69f"],
    ["Lemon", "#fff6b7", "#f6d365"],
    ["Mint", "#d4fc79", "#96e6a1"],
    ["Lagoon", "#43e97b", "#38f9d7"],
    ["Sky", "#a1c4fd", "#c2e9fb"],
    ["Ocean", "#2193b0", "#6dd5ed"],
    ["Deep", "#0f2027", "#203a43", "#2c5364"],
    ["Iris", "#667eea", "#764ba2"],
    ["Orchid", "#f093fb", "#f5576c"],
    ["Aurora", "#00c9a7", "#845ec2", "#ff6f91"],
    ["Steel", "#e6e9f0", "#c3cfe2"],
    ["Night", "#141e30", "#243b55"],
    ["Rainbow", "#ff5f6d", "#ffc371", "#47cf73", "#2f80ed", "#9b51e0"],
    ["Fade", "#000000", "#00000000"],
  ] as [string, ...string[]][]
).map(([label, ...colors]) => ({ label, stops: evenly(colors.map((color) => ({ color, at: 0 }))) }));
/** A first gradient, from the colour already there to a deeper one of it, so adding it changes little and shows what it is. */
export function firstGradient(from: string | undefined, book: TokenBook): Blend {
  const own = from && (readColor(from, book)?.a ?? 0) > 0 ? from : "#2f6bdf";
  const c = readColor(own, book)!;
  const deep = toHex({ r: c.r * 0.55, g: c.g * 0.55, b: c.b * 0.6, a: c.a });
  return { kind: "linear", repeat: false, angle: 180, x: 50, y: 50, shape: "", space: "", stops: [{ color: own, at: 0 }, { color: deep, at: 100 }] };
}

// ── The line of a gradient on its box ──

export interface Dot {
  x: number;
  y: number;
}
const rad = (deg: number) => (deg * Math.PI) / 180;
const degOf = (dx: number, dy: number) => ((Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) % 360) + 360) % 360;
/** How far 100% is from the middle across a round one; null for a shape that says its own reach. */
const reach = (b: Blend, w: number, h: number): number | null => {
  const [x, y] = [(b.x / 100) * w, (b.y / 100) * h];
  const [dx, dy] = [Math.max(Math.abs(x), Math.abs(w - x)), Math.max(Math.abs(y), Math.abs(h - y))];
  return b.shape === "circle" ? Math.hypot(dx, dy) : b.shape === "" || b.shape === "ellipse" ? dx * Math.SQRT2 : null;
};
/** How far out a turning one's handles stand. */
export const ringOf = (w: number, h: number): number => Math.max(18, Math.min(w, h) * 0.35);
/** Where a point of the way is on the box, in its own pixels from its top left. */
export function pointAt(b: Blend, at: number, w: number, h: number): Dot | null {
  if (b.kind === "linear") {
    const [s, c] = [Math.sin(rad(b.angle)), Math.cos(rad(b.angle))];
    const long = Math.abs(w * s) + Math.abs(h * c);
    const by = (at / 100 - 0.5) * long;
    return { x: w / 2 + s * by, y: h / 2 - c * by };
  }
  const mid = { x: (b.x / 100) * w, y: (b.y / 100) * h };
  if (b.kind === "radial") {
    const r = reach(b, w, h);
    return r === null ? null : { x: mid.x + (r * at) / 100, y: mid.y };
  }
  const turn = rad(b.angle + at * 3.6);
  const r = ringOf(w, h);
  return { x: mid.x + Math.sin(turn) * r, y: mid.y - Math.cos(turn) * r };
}
const tenth = (n: number) => Math.round(n * 10) / 10;
/** Which point of the way is the nearest to a place on the box. */
export function alongAt(b: Blend, p: Dot, w: number, h: number): number {
  if (b.kind === "linear") {
    const [s, c] = [Math.sin(rad(b.angle)), Math.cos(rad(b.angle))];
    const long = Math.abs(w * s) + Math.abs(h * c) || 1;
    return tenth((((p.x - w / 2) * s - (p.y - h / 2) * c) / long + 0.5) * 100);
  }
  const [dx, dy] = [p.x - (b.x / 100) * w, p.y - (b.y / 100) * h];
  if (b.kind === "radial") return tenth((Math.hypot(dx, dy) / (reach(b, w, h) || 1)) * 100);
  return tenth(((degOf(dx, dy) - b.angle + 720) % 360) / 3.6);
}
/** Stops stretched so that the first and the last are at these places. */
const stretched = (stops: readonly Stop[], a: number, b: number): Stop[] => {
  const [lo, hi] = [stops[0]!.at, stops.at(-1)!.at];
  return stops.map((s, i) => ({ ...s, at: tenth(hi === lo ? (i ? b : a) : a + ((s.at - lo) / (hi - lo)) * (b - a)) }));
};
const snapped = (deg: number, even: boolean) => (even ? (Math.round(deg / 15) * 15) % 360 : deg);
/** The ends of the box's own line pull a little: a colour is nearly always meant to start or stop at an edge. */
const caught = (at: number) => (Math.abs(at) < 3 ? 0 : Math.abs(at - 100) < 3 ? 100 : at);
/**
 * One end of a straight one put somewhere. The line of a CSS gradient always goes through the middle of its box, so the gradient turns
 * about that: the end goes where the pointer is, the other stays as far along as it was, and the colours between keep their proportions.
 */
export function endTo(b: Blend, which: "start" | "end", p: Dot, w: number, h: number, even = false): Blend {
  const [dx, dy] = [p.x - w / 2, p.y - h / 2];
  if (Math.hypot(dx, dy) < 2) return b;
  const [first, last] = [b.stops[0]!.at, b.stops.at(-1)!.at];
  const ahead = (which === "start" ? first : last) >= 50 && !(which === "start" && first === last) ? 1 : -1;
  const next = { ...b, angle: snapped(degOf(dx * ahead, dy * ahead), even) };
  const at = caught(alongAt(next, p, w, h));
  return { ...next, stops: which === "start" ? stretched(b.stops, Math.min(at, last - 1), last) : stretched(b.stops, first, Math.max(at, first + 1)) };
}
/** The outermost colour of a round one put somewhere, the others kept in proportion. */
export const farTo = (b: Blend, p: Dot, w: number, h: number): Blend => ({ ...b, stops: stretched(b.stops, b.stops[0]!.at, Math.max(b.stops[0]!.at + 1, alongAt(b, p, w, h))) });
export const midTo = (b: Blend, p: Dot, w: number, h: number): Blend => ({ ...b, x: tenth((p.x / (w || 1)) * 100), y: tenth((p.y / (h || 1)) * 100) });
export const turnTo = (b: Blend, p: Dot, w: number, h: number, even = false): Blend => ({ ...b, angle: snapped(((degOf(p.x - (b.x / 100) * w, p.y - (b.y / 100) * h) - b.stops[0]!.at * 3.6 + 720) % 360 + 0.5) | 0, even) });
