/**
 * What Position, Layout and Appearance know about CSS, with no DOM in it: a grid's tracks, where something is in a grid, how things
 * overlap, turning and tilting inside `transform`, shapes cut out and fades. Each is read into parts a person can change and written
 * back; what is said in a way these can't take apart answers null, and is then left as it is.
 */
import type { DesignDoc, DNode, TokenKind } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { isPlaced, longhands, num, parseLen, patchFor, readBlend, readColor, readEntry, splitTop, writeBlend, writeLen, type Axis, type Flow, type Patch, type Styles, type TokenBook } from "./inspect-values.js";

// ── Four sides in one field ──

/** "8 16" or "1,2,3,4", as CSS reads it: top, right, bottom, left. null when it is one value, or none. */
export function readSides(text: string, book: TokenBook, o: { min?: number; words?: readonly string[]; kinds?: readonly TokenKind[] } = {}): string[] | null {
  const t = text.trim();
  // A sum has spaces in it too, and so has calc().
  if (/[+*/=()×÷]|\s-\s/.test(t) || !/[\s,]/.test(t)) return null;
  const parts = t.split(/\s*,\s*|\s+/);
  if (parts.length < 2 || parts.length > 4) return null;
  const read = parts.map((p) => readEntry(p, book, o));
  if (read.some((v) => !v)) return null;
  const [a, b, c = a, d = b] = read as [string, string, string?, string?];
  return [a, b, c!, d!];
}

// ── Size ──

export type SizeKind = "fixed" | "hug" | "fill";
/** How an element is sized that says nothing of it: what the browser does with one where it stands. */
export function sizedBy(own: string | null, axis: Axis, at: { flow: Flow; position: string; display: string; align: string; picture: boolean; stretched: boolean }): SizeKind {
  if (own === "fill" || own === "hug") return own;
  if (own && own !== "auto") return "fixed";
  if (isPlaced(at.position)) return at.stretched ? "fill" : "hug";
  if (at.picture) return "hug";
  const wide = axis === "width";
  const spread = /^(normal|stretch|auto|)$/.test(at.align);
  if (at.flow === "free") return wide && !/^(inline|table|contents)/.test(at.display) ? "fill" : "hug";
  if (at.flow === "grid") return spread ? "fill" : "hug";
  return (at.flow === "row") === !wide && spread ? "fill" : "hug";
}
/** "16 / 9", "1.5" or "auto 4 / 3" as one number; null when it says none. */
export function readRatio(v: string): number | null {
  const [a, b, more] = splitTop(v.replace(/\bauto\b/, "").trim(), "/").map((x) => ((l) => (l && !l.unit ? l.n : NaN))(parseLen(x)));
  const r = a === undefined || more !== undefined ? NaN : a / (b ?? 1);
  return Number.isFinite(r) && r > 0 ? r : null;
}
export const writeRatio = (w: number, h: number): string => (Math.abs(w - h) < 0.05 ? "1" : `${num(w, 1)} / ${num(h, 1)}`);

// ── What spills out ──

export type Spill = "visible" | "hidden" | "down" | "across" | "both";
export function readSpill(x: string, y: string): Spill {
  const rolls = (v: string) => /^(auto|scroll)$/.test(v);
  if (rolls(x) || rolls(y)) return rolls(x) && rolls(y) ? "both" : rolls(x) ? "across" : "down";
  return /^(hidden|clip)$/.test(x) || /^(hidden|clip)$/.test(y) ? "hidden" : "visible";
}
export const SPILLED: Record<Spill, readonly [string | null, string | null]> = { visible: [null, null], hidden: ["hidden", "hidden"], down: ["hidden", "auto"], across: ["auto", "hidden"], both: ["auto", "auto"] };
export type Snap = "none" | "proximity" | "mandatory";
export const readSnap = (v: string): Snap => (/\bmandatory\b/.test(v) ? "mandatory" : !v || v === "none" ? "none" : "proximity");
export const writeSnap = (to: Snap, spill: Spill): string | null => (to === "none" ? null : `${spill === "across" ? "x" : spill === "both" ? "both" : "y"} ${to}`);

// ── A grid's tracks ──

export type Track =
  | { kind: "share"; n: number; /** Written "1fr", which never gets smaller than what is in it. */ bare?: true }
  | { kind: "fixed"; css: string }
  | { kind: "hug"; css: string }
  | { kind: "range"; min: string; max: string }
  /** As many as there is room for, each at least so wide. */
  | { kind: "fits"; how: "auto-fill" | "auto-fit"; min: string; max: string };
const LENGTHY = /^(calc|min|max|clamp|var)\(/i;
const isLength = (v: string) => LENGTHY.test(v) || !!((l) => l && (l.unit ? !/^(fr|deg|turn|rad|ms|s)$/.test(l.unit) : l.n === 0))(parseLen(v));
const HUGS = /^(auto|min-content|max-content|fit-content(\(.*\))?)$/i;
const inside = (v: string, fn: string): string[] | null => ((m) => (m ? splitTop(m[1]!, ",") : null))(new RegExp(`^${fn}\\(([\\s\\S]*)\\)$`, "i").exec(v));
function readTrack(v: string): Track | null {
  const share = parseLen(v);
  if (share?.unit === "fr") return { kind: "share", n: share.n, bare: true };
  if (HUGS.test(v)) return { kind: "hug", css: v.toLowerCase() };
  // A variable alone may hold a whole list of them.
  if (isLength(v)) return /^var\(/i.test(v) ? null : { kind: "fixed", css: v };
  const [min, max, more] = inside(v, "minmax") ?? [];
  if (!min || !max || more) return null;
  const top = parseLen(max);
  if (top?.unit === "fr" && parseLen(min)?.n === 0) return { kind: "share", n: top.n };
  return [min, max].every((x) => isLength(x) || HUGS.test(x) || parseLen(x)?.unit === "fr") ? { kind: "range", min, max } : null;
}
/** Every track, one by one; [] when there are none, null when they are said in a way that can't be listed (named lines, a variable). */
export function readTracks(v: string): Track[] | null {
  const t = v.trim();
  if (!t || t === "none") return [];
  const out: Track[] = [];
  for (const part of splitTop(t, " ")) {
    const many = inside(part, "repeat");
    if (!many) {
      const one = readTrack(part);
      if (!one) return null;
      out.push(one);
      continue;
    }
    const [count = "", list = "", more] = many;
    if (more !== undefined) return null;
    const each = splitTop(list, " ").map(readTrack);
    if (!each.length || each.some((x) => !x)) return null;
    if (/^auto-fi(ll|t)$/i.test(count)) {
      const [one, two] = each as Track[];
      if (two || !one || one.kind === "hug" || one.kind === "fits") return null;
      const [min, max] = one.kind === "range" ? [one.min, one.max] : one.kind === "fixed" ? [one.css, one.css] : ["0", `${num(one.n)}fr`];
      out.push({ kind: "fits", how: count.toLowerCase() as "auto-fill", min, max });
      continue;
    }
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n * each.length > 100) return null;
    for (let i = 0; i < n; i++) out.push(...(each as Track[]));
  }
  return out;
}
export function writeTrack(t: Track): string {
  switch (t.kind) {
    case "share":
      return t.bare ? `${num(t.n)}fr` : `minmax(0, ${num(t.n)}fr)`;
    case "fixed":
    case "hug":
      return t.css;
    case "range":
      return `minmax(${t.min}, ${t.max})`;
    case "fits":
      return `repeat(${t.how}, ${t.min === t.max ? t.min : `minmax(${t.min}, ${t.max})`})`;
  }
}
/** Those alike beside each other are said once: `240px repeat(3, minmax(0, 1fr))`. */
export function writeTracks(list: readonly Track[]): string | null {
  const said = list.map(writeTrack);
  const out: string[] = [];
  for (let i = 0; i < said.length; ) {
    let n = 1;
    while (said[i + n] === said[i]) n++;
    const alone = list[i]!.kind === "fits" || n === 1 || (n === 2 && said[i]!.length < 7);
    out.push(...(alone ? said.slice(i, i + n) : [`repeat(${n}, ${said[i]})`]));
    i += n;
  }
  return out.join(" ") || null;
}
/** So many of them: more are like the last one, fewer lose their last. */
export function countTracks(list: readonly Track[], n: number, one: Track): Track[] {
  const like = list.at(-1);
  return Array.from({ length: n }, (_, i) => list[i] ?? (like && like.kind !== "fits" ? like : one));
}
/** A track of another kind, as near as can be to how big it is now. */
export function trackAs(t: Track, kind: Track["kind"], now: string): Track {
  if (t.kind === kind) return t;
  const px = parseLen(now)?.unit === "px" ? `${num(parseLen(now)!.n, 0)}px` : "200px";
  if (kind === "share") return { kind, n: 1 };
  if (kind === "fixed") return { kind, css: t.kind === "range" && isLength(t.min) ? t.min : px };
  if (kind === "hug") return { kind, css: "auto" };
  const least = t.kind === "fixed" ? t.css : (t.kind === "range" || t.kind === "fits") && isLength(t.min) ? t.min : px;
  return kind === "range" ? { kind, min: least, max: "1fr" } : { kind, how: "auto-fill", min: least, max: "1fr" };
}
/** In a few words, for the button that opens them. */
export function sayTracks(list: readonly Track[] | null): string {
  if (!list) return "By hand";
  if (!list.length) return "As needed";
  const each = list.map((t) => (t.kind === "share" ? (t.n === 1 ? "Share" : `${num(t.n)} shares`) : t.kind === "hug" ? "Hug" : t.kind === "fixed" ? t.css.replace(/px$/, "") : t.kind === "fits" ? "As fits" : `From ${t.min.replace(/px$/, "")}`));
  const same = list.every((t) => writeTrack(t) === writeTrack(list[0]!));
  return same ? (list[0]!.kind === "share" ? "Equal" : each[0]!) : ((all) => (all.length > 14 ? "Different" : all))(each.join(", "));
}

// ── Where something is in a grid ──

export interface Spot {
  /** The line it starts at; null: wherever it falls. */
  start: number | null;
  /** How many it takes up; "all" is from the first to the last. */
  span: number | "all";
}
/** null when it is held to a line by name, or in another way there are no numbers for. */
export function readSpot(start: string, end: string): Spot | null {
  const read = (v: string): { line?: number; span?: number } | null => {
    const t = v.trim().toLowerCase();
    if (!t || t === "auto") return {};
    const span = /^span\s+(\d+)$|^(\d+)\s+span$/.exec(t);
    if (span) return { span: Number(span[1] ?? span[2]) };
    return /^-?\d+$/.test(t) && Number(t) ? { line: Number(t) } : null;
  };
  const [a, b] = [read(start), read(end)];
  if (!a || !b) return null;
  if (a.line === 1 && b.line === -1) return { start: 1, span: "all" };
  if (a.line !== undefined && b.line !== undefined) return a.line > 0 && b.line > a.line ? { start: a.line, span: b.line - a.line } : null;
  if (b.line !== undefined) return b.line > 1 && b.line - (a.span ?? 1) > 0 ? { start: b.line - (a.span ?? 1), span: a.span ?? 1 } : null;
  return { start: a.line ?? null, span: a.span ?? b.span ?? 1 };
}
export function writeSpot(s: Spot, axis: "column" | "row", none: string | null = null): Patch {
  const [a, b] = [`grid-${axis}-start`, `grid-${axis}-end`];
  if (s.span === "all") return { [a]: "1", [b]: "-1" };
  if (s.start === null) return { [a]: s.span > 1 ? `span ${s.span}` : none, [b]: null };
  return { [a]: String(s.start), [b]: s.span > 1 ? `span ${s.span}` : null };
}

// ── What stands in a row or a column ──

/** What is laid out in it: not what is hidden, blank or placed by hand. null when words stand loose among them, which take no margin. */
function laidOut(n: DNode): DNode[] | null {
  const kids = n.children.filter((c) => !c.hidden && !(c.tag === "#text" && !c.text?.trim()) && !isPlaced(c.style.position));
  return kids.some((c) => c.tag === "#text") ? null : kids;
}
export const canOverlap = (n: DNode): boolean => (laidOut(n)?.length ?? 0) > 1;
/** The side of each but the first that pulls it over the one before. */
const pulls = (n: DNode): string => {
  const dir = longhands(n.style)["flex-direction"] ?? "row";
  return dir === "row" ? "margin-left" : dir === "column" ? "margin-top" : dir === "row-reverse" ? "margin-right" : "margin-bottom";
};
/** CSS has no gap under nothing: things overlap when each but the first is pulled back by as much. That much, or null when they aren't. */
export function readOverlap(n: DNode): string | null {
  const kids = laidOut(n);
  if (!kids || kids.length < 2) return null;
  const side = pulls(n);
  const of = (c: DNode) => longhands(c.style)[side] ?? "";
  const by = of(kids[1]!);
  return (parseLen(by)?.n ?? 0) < 0 && kids.slice(2).every((c) => of(c) === by) && !((parseLen(of(kids[0]!))?.n ?? 0) < 0) ? by : null;
}
/** What is in it pulled together by so much (a length under 0), or no longer. */
export function setOverlap(doc: DesignDoc, id: string, by: string | null): DesignDoc {
  const n = nodeIn(doc, id);
  const kids = n && laidOut(n);
  if (!kids || (by === null && readOverlap(n) === null)) return doc;
  const side = pulls(n);
  const to = kids.slice(1).reduce((d, c) => setStyle(d, [c.id], patchFor(c.style, { [side]: by })), doc);
  // Apart again, the layers this wrote for them say nothing. Any that were written by hand stay.
  return by === null && n.style.isolation === "isolate" && kids.every((c, i) => c.style["z-index"] === String(kids.length - i)) ? setOrder(to, id, "last") : to;
}
/** Which of them is drawn over the others: the last, as a page does, or the first, when their layers say so one after the other. */
export function readOrder(n: DNode): "first" | "last" | null {
  const kids = laidOut(n);
  if (!kids || kids.length < 2) return null;
  const z = kids.map((c) => (c.style["z-index"] ? Number(c.style["z-index"]) : null));
  if (z.every((x) => x === null || x === z[0])) return "last";
  return z.every((x, i) => x !== null && Number.isInteger(x) && (i === 0 || x < z[i - 1]!)) ? "first" : null;
}
export function setOrder(doc: DesignDoc, id: string, to: "first" | "last"): DesignDoc {
  const n = nodeIn(doc, id);
  const kids = n && laidOut(n);
  if (!kids || readOrder(n) === to) return doc;
  // Its own ground for them: none of them comes to stand over what is beside it.
  const base = setStyle(doc, [id], { isolation: to === "first" ? "isolate" : null });
  return kids.reduce((d, c, i) => setStyle(d, [c.id], { "z-index": to === "first" ? String(kids.length - i) : null }), base);
}

// ── Turned, leaning, tilted ──

export interface Move {
  fn: string;
  args: string[];
}
/** `transform` as its functions, in order; null when it is no list of them. */
export function readMoves(v: string): Move[] | null {
  const t = v.trim();
  if (!t || t === "none") return [];
  const out = splitTop(t, " ").map((p) => ((m) => (m ? { fn: m[1]!, args: splitTop(m[2]!, ",") } : null))(/^([a-z][a-z0-9]*)\(([\s\S]*)\)$/i.exec(p)));
  return out.some((m) => !m || /^(var|calc)$/i.test(m.fn)) ? null : (out as Move[]);
}
export const writeMoves = (list: readonly Move[]): string | null => list.map((m) => `${m.fn}(${m.args.join(", ")})`).join(" ") || null;
const is = (m: Move, fn: string) => m.fn.toLowerCase() === fn.toLowerCase();
export const degrees = (v: string): number | null => ((l) => (!l ? null : l.unit === "deg" ? l.n : l.unit === "turn" ? l.n * 360 : l.unit === "rad" ? (l.n * 180) / Math.PI : l.n === 0 ? 0 : null))(parseLen(v));
type Lean = "skewX" | "skewY" | "rotateX" | "rotateY";
/** `skew(10deg, 5deg)` says two at once. */
const slot = (list: readonly Move[], fn: Lean | "rotate"): [number, number] => {
  const own = list.findIndex((m) => is(m, fn) || (fn === "rotate" && is(m, "rotateZ")));
  if (own >= 0 || !fn.startsWith("skew")) return [own, 0];
  return [list.findIndex((m) => is(m, "skew")), fn === "skewX" ? 0 : 1];
};
export function leanOf(list: readonly Move[], fn: Lean | "rotate"): number {
  const [i, k] = slot(list, fn);
  return i < 0 ? 0 : (degrees(list[i]!.args[k] ?? "0") ?? 0);
}
export function setLean(list: readonly Move[], fn: Lean | "rotate", n: number): Move[] {
  const [i, k] = slot(list, fn);
  const out = list.map((m) => ({ ...m, args: [...m.args] }));
  const v = `${num(n, 2)}deg`;
  if (i < 0) return n ? [...out, { fn, args: [v] }] : out;
  if (is(out[i]!, "skew")) out[i]!.args = [k ? (out[i]!.args[0] ?? "0deg") : v, k ? v : (out[i]!.args[1] ?? "0deg")];
  else out[i]!.args = [v];
  return out[i]!.args.every((a) => degrees(a) === 0) ? out.filter((_, j) => j !== i) : out;
}
/** How far away it is looked at from, in pixels; null when nothing says, and tilting then only squeezes it. */
export const depthOf = (list: readonly Move[]): number | null => ((m) => (m ? (parseLen(m.args[0] ?? "")?.n ?? null) : null))(list.find((m) => is(m, "perspective")));
/** It counts for what comes after it, so it is always the first. */
export const setDepth = (list: readonly Move[], px: number | null): Move[] => [...(px ? [{ fn: "perspective", args: [`${num(px, 0)}px`] }] : []), ...list.filter((m) => !is(m, "perspective"))];
export const DEPTH = 800;
/** Tilted, it is looked at from somewhere; straight again, from nowhere. */
export function setTilt(list: readonly Move[], fn: "rotateX" | "rotateY", n: number): Move[] {
  const out = setLean(list, fn, n);
  const tilted = leanOf(out, "rotateX") || leanOf(out, "rotateY");
  return !tilted ? setDepth(out, null) : depthOf(out) === null ? setDepth(out, DEPTH) : out;
}
/** Only what the panel has fields for: anything else in it is shown by its CSS name. */
export const isOurs = (v: string): boolean => !!readMoves(v)?.every((m) => /^(rotate|rotateZ|rotateX|rotateY|skew|skewX|skewY|perspective)$/i.test(m.fn) && m.args.every((a) => parseLen(a)));

/** How far it is turned, said by `rotate` or, by hand, inside `transform`; null when it is turned some other way. */
export function turnOf(s: Styles): number | null {
  const own = s.rotate;
  if (own && own !== "none") return degrees(own.replace(/^z\s+/i, ""));
  return own ? 0 : leanOf(readMoves(s.transform ?? "") ?? [], "rotate");
}
/** `none`: what says it is straight where nothing said would not (in a state). */
export function turnChange(s: Styles, n: number, none: string | null): Patch {
  const list = readMoves(s.transform ?? "");
  if (!s.rotate && list && slot(list, "rotate")[0] >= 0) return { transform: writeMoves(setLean(list, "rotate", n)) ?? none };
  return { rotate: n ? `${num(n, 2)}deg` : none };
}
/** A quarter more, said as people say it: 90, 180, -90. */
export const quarter = (n: number): number => ((to) => (to > 180 ? to - 360 : to))((((Math.round((n + 90) * 100) / 100) % 360) + 360) % 360);

/** "1.2", "1 -1" or "120% 80%": across, down, and deep when it is said; null when it is no numbers. */
export const scaleOf = (v: string): number[] | null => {
  if (!v || v === "none") return [1, 1];
  const n = splitTop(v, " ").map((w) => ((l) => (!l ? NaN : l.unit === "%" ? l.n / 100 : l.unit ? NaN : l.n))(parseLen(w)));
  return !n.length || n.length > 3 || n.some(Number.isNaN) ? null : [n[0]!, n[1] ?? n[0]!, ...n.slice(2)];
};
export const sayScale = ([x = 1, y = 1, z]: readonly number[]): string | null => (z !== undefined && z !== 1 ? [x, y, z].map((n) => num(n)).join(" ") : x === 1 && y === 1 ? null : x === y ? num(x) : `${num(x)} ${num(y)}`);
/** Whether it is the other way round across (0) or down (1), whichever way that was said. */
export function flipped(s: Styles, i: 0 | 1): boolean {
  const own = scaleOf(s.scale ?? "")?.[i] ?? 1;
  const by = (readMoves(s.transform ?? "") ?? []).reduce((n, m) => n * (is(m, "scale") ? (parseLen(m.args[i] ?? m.args[0] ?? "")?.n ?? 1) : is(m, i ? "scaleY" : "scaleX") ? (parseLen(m.args[0] ?? "")?.n ?? 1) : 1), 1);
  return own * by < 0;
}
export function flipChange(s: Styles, i: 0 | 1, none: string | null): Patch {
  const was = scaleOf(s.scale ?? "");
  return was ? { scale: sayScale(was.map((v, k) => (k === i ? -v : v))) ?? none } : {};
}

const WORDS: Record<string, string> = { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" };
/** The point it turns about, across and down; null when it can't be told. */
export function readOrigin(v: string): { x: string; y: string; z: string } {
  const words = splitTop(v.toLowerCase(), " ");
  if (!words.length) return { x: "50%", y: "50%", z: "" };
  const two = words.slice(0, 2);
  if (two.length === 1) return /^(top|bottom)$/.test(two[0]!) ? { x: "50%", y: WORDS[two[0]!]!, z: "" } : { x: WORDS[two[0]!] ?? two[0]!, y: "50%", z: "" };
  if (/^(top|bottom)$/.test(two[0]!) || /^(left|right)$/.test(two[1]!)) two.reverse();
  return { x: WORDS[two[0]!] ?? two[0]!, y: WORDS[two[1]!] ?? two[1]!, z: words[2] ?? "" };
}
export function writeOrigin(o: { x: string; y: string; z: string }): string | null {
  const [x, y] = [o.x === "0" ? "0%" : o.x, o.y === "0" ? "0%" : o.y];
  return x === "50%" && y === "50%" && !o.z ? null : [x, y, o.z].filter(Boolean).join(" ");
}

// ── Cut to a shape ──

export type Cut = { kind: "circle"; r: number; x: number; y: number } | { kind: "ellipse"; rx: number; ry: number; x: number; y: number } | { kind: "inset"; sides: string[]; round: string } | { kind: "polygon"; points: string };
export const POLYGONS: readonly { value: string; label: string; points: string }[] = [
  { value: "triangle", label: "Triangle", points: "50% 0%, 100% 100%, 0% 100%" },
  { value: "diamond", label: "Diamond", points: "50% 0%, 100% 50%, 50% 100%, 0% 50%" },
  { value: "slant", label: "Slanted", points: "20% 0%, 100% 0%, 80% 100%, 0% 100%" },
  { value: "pentagon", label: "Pentagon", points: "50% 0%, 100% 38%, 82% 100%, 18% 100%, 0% 38%" },
  { value: "hexagon", label: "Hexagon", points: "25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%" },
  { value: "star", label: "Star", points: "50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%" },
  { value: "arrow", label: "Arrow", points: "0% 20%, 60% 20%, 60% 0%, 100% 50%, 60% 100%, 60% 80%, 0% 80%" },
  { value: "point", label: "Pointed", points: "0% 0%, 80% 0%, 100% 50%, 80% 100%, 0% 100%, 20% 50%" },
];
const pc = (v: string | undefined): number | null => ((l) => (l && (l.unit === "%" || l.n === 0) ? l.n : null))(parseLen(WORDS[v ?? ""] ?? v ?? ""));
const flat = (v: string) => v.replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").replace(/(^|\s)0(?=[\s,]|$)/g, "$10%").trim();
export function readCut(v: string): Cut | null {
  const m = /^(circle|ellipse|inset|polygon)\(([\s\S]*)\)$/i.exec(v.trim());
  if (!m) return null;
  const kind = m[1]!.toLowerCase();
  if (kind === "polygon") return m[2]!.trim() ? { kind: "polygon", points: flat(m[2]!) } : null;
  const words = splitTop(m[2]!, " ");
  if (kind === "inset") {
    const at = words.findIndex((w) => w.toLowerCase() === "round");
    const four = at < 0 ? words : words.slice(0, at);
    if (!four.length || four.length > 4 || !four.every(isLength)) return null;
    const [a, b = a, c = a, d = b] = four;
    return { kind, sides: [a!, b!, c!, d!], round: at < 0 ? "" : words.slice(at + 1).join(" ") };
  }
  const at = words.indexOf("at");
  const size = (at < 0 ? words : words.slice(0, at)).map(pc);
  const mid = at < 0 ? [50, 50] : [pc(words[at + 1]), words[at + 2] === undefined ? 50 : pc(words[at + 2])];
  if ([...size, ...mid].some((n) => n === null) || size.length !== (kind === "circle" ? 1 : 2)) return null;
  const [x, y] = mid as [number, number];
  return kind === "circle" ? { kind, r: size[0]!, x, y } : { kind: "ellipse", rx: size[0]!, ry: size[1]!, x, y };
}
export function writeCut(c: Cut): string {
  const at = (x: number, y: number) => ` at ${num(x, 1)}% ${num(y, 1)}%`;
  switch (c.kind) {
    case "circle":
      return `circle(${num(c.r, 1)}%${at(c.x, c.y)})`;
    case "ellipse":
      return `ellipse(${num(c.rx, 1)}% ${num(c.ry, 1)}%${at(c.x, c.y)})`;
    case "inset": {
      const [a, b, d, e] = c.sides;
      const four = b === e ? (a === d ? (a === b ? [a] : [a, b]) : [a, b, d]) : c.sides;
      return `inset(${four.join(" ")}${c.round && parseLen(c.round)?.n !== 0 ? ` round ${c.round}` : ""})`;
    }
    case "polygon":
      return `polygon(${c.points})`;
  }
}
/** Which of the panel's shapes it is; "own" for corners of its own. */
export const cutName = (c: Cut): string => (c.kind === "polygon" ? (POLYGONS.find((p) => p.points === c.points)?.value ?? "own") : c.kind);
export const cutAs = (name: string): Cut =>
  name === "circle" ? { kind: "circle", r: 50, x: 50, y: 50 } : name === "ellipse" ? { kind: "ellipse", rx: 50, ry: 35, x: 50, y: 50 } : name === "inset" ? { kind: "inset", sides: ["10%", "10%", "10%", "10%"], round: "" } : { kind: "polygon", points: POLYGONS.find((p) => p.value === name)?.points ?? POLYGONS[0]!.points };

// ── Fading out ──

export type FadeSide = "top" | "right" | "bottom" | "left" | "edges";
export interface Fade {
  /** The side it is gone at; "edges" is all round. */
  side: FadeSide;
  /** Where it begins to go and where it has gone, in percent of the way to that side. */
  from: number;
  to: number;
  /** How much of it is left there, in percent. */
  least: number;
}
const TOWARDS: Record<Exclude<FadeSide, "edges">, number> = { top: 0, right: 90, bottom: 180, left: 270 };
const NO_TOKENS: TokenBook = { list: [], by: new Map(), colors: [] };
/** A mask that is one gradient from all of it to less; null for any other. */
export function readFade(v: string): Fade | null {
  const b = readBlend(v);
  if (!b || b.repeat || b.space || b.stops.length !== 2) return null;
  const [a, z] = b.stops as [(typeof b.stops)[0], (typeof b.stops)[0]];
  const [full, less] = [readColor(a.color, NO_TOKENS), readColor(z.color, NO_TOKENS)];
  if (!full || !less || full.a !== 1 || less.a === 1) return null;
  const side = b.kind === "linear" ? (Object.keys(TOWARDS) as (keyof typeof TOWARDS)[]).find((k) => TOWARDS[k] === b.angle) : b.kind === "radial" && b.shape === "closest-side" && b.x === 50 && b.y === 50 ? "edges" : undefined;
  return side ? { side, from: a.at, to: z.at, least: Math.round(less.a * 100) } : null;
}
export function writeFade(f: Fade): string {
  const stops = [{ color: "#000", at: f.from }, { color: f.least > 0 ? `rgb(0 0 0 / ${num(f.least / 100, 2)})` : "transparent", at: Math.max(f.from, f.to) }];
  return writeBlend({ kind: f.side === "edges" ? "radial" : "linear", repeat: false, angle: f.side === "edges" ? 0 : TOWARDS[f.side], x: 50, y: 50, shape: f.side === "edges" ? "closest-side" : "", space: "", stops });
}
export const FADE: Fade = { side: "bottom", from: 60, to: 100, least: 0 };

// ── Corners ──

/** What a corner can be made as. `radius` alone says how much of it. */
export const CORNER_KINDS: readonly { value: string; label: string }[] = [
  { value: "round", label: "Round" },
  { value: "squircle", label: "Smooth" },
  { value: "bevel", label: "Cut" },
  { value: "notch", label: "Notch" },
  { value: "scoop", label: "Scoop" },
];
export const CORNER_SHAPES: readonly string[] = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => `corner-${c}-shape`);

// ── Taken out of the flow ──

/** An element placed by hand exactly where it was drawn, `at` in the design's pixels, from the inside of the border of what holds it. */
export function placeWhere(s: Styles, m: { x: number; y: number; w: number; h: number; css: Styles }, holder: { x: number; y: number; css: Styles }, sized: { width: SizeKind; height: SizeKind }): Patch {
  const px = (v: string | undefined) => parseLen(v ?? "")?.n ?? 0;
  const len = (n: number) => writeLen({ n: Math.round(n * 100) / 100, unit: "px" });
  // What the board measures of something turned is the box around it: its middle is the same.
  const bent = !/^(none|0deg|)$/.test(m.css.rotate ?? "") || !/^(none|)$/.test(m.css.transform ?? "") || !/^(none|1|)$/.test(m.css.scale ?? "");
  const [w, h] = bent ? [px(m.css.width) || m.w, px(m.css.height) || m.h] : [m.w, m.h];
  const [dx, dy] = /^(none|)$/.test(m.css.translate ?? "") ? [0, 0] : splitTop(m.css.translate!, " ").map(px);
  const x = m.x + (m.w - w) / 2 - (dx ?? 0) - holder.x - px(holder.css["border-left-width"]);
  const y = m.y + (m.h - h) / 2 - (dy ?? 0) - holder.y - px(holder.css["border-top-width"]);
  // Its margins would push it off again. One the browser gives a heading has to be said to be none.
  const margins = ["margin-top", "margin-right", "margin-bottom", "margin-left"].flatMap((k): [string, string | null][] => (px(m.css[k]) ? [[k, "0"]] : s[k] === "auto" ? [[k, null]] : []));
  const loose = ["flex-grow", "flex-shrink", "flex-basis", "align-self", "justify-self", "right", "bottom", "grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end"].filter((k) => s[k]);
  return {
    ...Object.fromEntries(loose.map((k) => [k, null])),
    ...Object.fromEntries(margins),
    position: "absolute",
    left: len(x),
    top: len(y),
    ...(sized.width === "fill" ? { width: len(w) } : {}),
    ...(sized.height === "fill" ? { height: len(h) } : {}),
  };
}
