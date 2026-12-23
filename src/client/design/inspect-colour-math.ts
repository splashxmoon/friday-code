/**
 * What the colour card (inspect-color.tsx) knows about colours: each way of writing one and its parts, how well two of them can be told
 * apart, and the smallest change that makes them pass. No DOM in it.
 */
import { isStyleValue } from "../../design-model.js";
import { num, parseLen, readColor, readVar, splitTop, toHex, tokenOfColor, type Rgba, type TokenBook } from "./inspect-values.js";

const { min, max, round } = Math;
const within = (n: number, lo: number, hi: number) => min(hi, max(lo, n));

// ── Ways of writing one ──

export type Notation = "hex" | "rgb" | "hsl" | "hsb" | "oklch" | "css";
export interface Part {
  /** In its field, and to a screen reader. */
  mark: string;
  name: string;
  max: number;
  step: number;
  unit: string;
  places: number;
}
const of = (mark: string, name: string, max: number, unit = "", step = 1, places = 0): Part => ({ mark, name, max, step, unit, places });
export const PARTS: Record<Exclude<Notation, "hex" | "css">, readonly Part[]> = {
  rgb: [of("R", "Red", 255), of("G", "Green", 255), of("B", "Blue", 255)],
  hsl: [of("H", "Hue", 360, "°"), of("S", "Strength", 100, "%"), of("L", "Light", 100, "%")],
  hsb: [of("H", "Hue", 360, "°"), of("S", "Strength", 100, "%"), of("B", "Brightness", 100, "%")],
  oklch: [of("L", "Light", 100, "%", 1, 1), of("C", "Strength", 0.4, "", 0.01, 3), of("H", "Hue", 360, "°", 1, 1)],
};
type Three = [number, number, number];

const linear = (n: number) => ((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))(n / 255);
const screen = (x: number) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const hueOf = (r: number, g: number, b: number, d: number) => (d === 0 ? 0 : (((r >= g && r >= b ? (g - b) / d : g >= b ? (b - r) / d + 2 : (r - g) / d + 4) + 6) % 6) * 60);
function hslOf({ r, g, b }: Rgba): Three {
  const [hi, lo] = [max(r, g, b) / 255, min(r, g, b) / 255];
  const l = (hi + lo) / 2;
  return [hueOf(r / 255, g / 255, b / 255, hi - lo), hi === lo ? 0 : ((hi - lo) / (1 - Math.abs(2 * l - 1))) * 100, l * 100];
}
function hsbOf({ r, g, b }: Rgba): Three {
  const [hi, lo] = [max(r, g, b) / 255, min(r, g, b) / 255];
  return [hueOf(r / 255, g / 255, b / 255, hi - lo), hi ? ((hi - lo) / hi) * 100 : 0, hi * 100];
}
/** Light from 0 to 1, strength, and hue in degrees. */
export function toOklch(c: Rgba): Three {
  const [r, g, b] = [linear(c.r), linear(c.g), linear(c.b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const [A, B] = [1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  const C = Math.hypot(A, B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C < 0.0005 ? 0 : C, C < 0.0005 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}
const light = (L: number, C: number, H: number): Three => {
  const [A, B] = [C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
};
const fits = (c: Three) => c.every((x) => x >= -0.0002 && x <= 1.0002);
/** A colour of this light and hue, as strong as a screen can show it: never one with its light or its hue bent instead. */
export function fromOklch(L: number, C: number, H: number, a = 1): Rgba {
  let c = light(L, C, H);
  if (!fits(c)) {
    let [lo, hi] = [0, C];
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (fits(light(L, mid, H))) lo = mid;
      else hi = mid;
    }
    c = light(L, lo, H);
  }
  const [r, g, b] = c.map((x) => within(round(screen(within(x, 0, 1))), 0, 255)) as Three;
  return { r, g, b, a };
}
const fromHsb = (h: number, s: number, v: number, a: number): Rgba => {
  const [S, V] = [s / 100, v / 100];
  const f = (n: number) => ((k) => round(255 * (V - V * S * max(0, min(k, 4 - k, 1)))))((n + h / 60) % 6);
  return { r: f(5), g: f(3), b: f(1), a };
};

export type Space = keyof typeof PARTS;
/** A colour's parts as its fields show them. */
export function partsOf(c: Rgba, how: Space): number[] {
  if (how === "rgb") return [c.r, c.g, c.b];
  if (how === "oklch") return ((o) => [o[0] * 100, o[1], o[2]])(toOklch(c)).map((n, i) => Number(n.toFixed(PARTS.oklch[i]!.places)));
  return (how === "hsl" ? hslOf(c) : hsbOf(c)).map(round);
}
const part = (a: number) => (a < 1 ? ` / ${num(a * 100, 0)}%` : "");
/** Parts as CSS. CSS has no HSB: that is only a way to pick, and is written as a hex. */
export function writeParts(p: readonly number[], a: number, how: Space): string {
  const [x, y, z] = p as Three;
  if (how === "rgb") return `rgb(${num(x, 0)} ${num(y, 0)} ${num(z, 0)}${part(a)})`;
  if (how === "hsl") return `hsl(${num(x, 1)} ${num(y, 1)}% ${num(z, 1)}%${part(a)})`;
  if (how === "oklch") return `oklch(${num(x, 1)}% ${num(y, 3)} ${num(z, 1)}${part(a)})`;
  return toHex(fromHsb(x, y, z, a));
}
export const writeColor = (c: Rgba, how: Notation): string => (how === "hex" || how === "css" || how === "hsb" ? toHex(c) : writeParts(partsOf(c, how), c.a, how));
/** Which of the ways a value is written in; null for a name, a token or anything else. */
export function notationOf(v: string): Exclude<Notation, "hsb" | "css"> | null {
  const t = v.trim().toLowerCase();
  return t.startsWith("#") ? "hex" : /^(rgb|hsl)a?\(/.test(t) ? (t.slice(0, 3) as "rgb" | "hsl") : t.startsWith("oklch(") ? "oklch" : null;
}
/** The parts as they were written, so that opening a colour in its own notation shows it to the letter. null: they have to be worked out. */
export function saidParts(v: string, how: Space): number[] | null {
  if (how === "hsb" || notationOf(v) !== how || v.includes("var(")) return null;
  const body = /\(([\s\S]*)\)/.exec(v)?.[1]?.split("/")[0] ?? "";
  const words = splitTop(body, body.includes(",") ? "," : " ").slice(0, 3);
  const out = words.map((w, i) => {
    const l = parseLen(w);
    if (!l || (l.unit !== "" && l.unit !== "%" && l.unit !== "deg")) return NaN;
    if (how === "oklch") return i === 0 ? (l.unit === "%" ? l.n : l.n * 100) : i === 1 && l.unit === "%" ? l.n * 0.004 : l.n;
    return how === "rgb" && l.unit === "%" ? l.n * 2.55 : l.n;
  });
  return out.length === 3 && out.every(Number.isFinite) ? out : null;
}
/** Part of a colour, and nothing else mixed in. */
const MIXED = /^color-mix\(in [\w-]+,\s*(\S[\s\S]*?)\s+([\d.]+)%\s*,\s*transparent\s*\)$/i;
/** The same colour let through more or less; a token stays one. */
export function withPart(v: string, a: number, book: TokenBook): string {
  const t = v.trim();
  const c = readColor(v, book);
  const pct = `${num(within(a, 0, 1) * 100, 0)}%`;
  // What a token itself lets through is its own: only the part taken of it is said here.
  const use = MIXED.exec(t)?.[1] ?? (readVar(t) ? t : tokenOfColor(t) ? t.replace(/\)\s*[/,][^)]*\)$/, "))") : null);
  if (use) return a >= 1 ? use : `color-mix(in srgb, ${use} ${pct}, transparent)`;
  if (!c) return v;
  const how = notationOf(v) ?? "hex";
  if (how === "hex") return toHex({ ...c, a });
  return writeParts(saidParts(v, how) ?? partsOf(c, how), a, how);
}
/** How much of a colour shows, of what it would by itself: a token at half is 0.5, whatever the token is. */
export function partOf(v: string, book: TokenBook): number {
  const token = tokenOfColor(v);
  if (token) return token.part ? parseFloat(token.part) / 100 : 1;
  const mixed = MIXED.exec(v.trim());
  return mixed ? Number(mixed[2]) / 100 : (readColor(v, book)?.a ?? 1);
}

// ── Whether it can be read ──

/** A colour over another that is solid. */
export const over = (top: Rgba, under: Rgba): Rgba => {
  const f = (k: "r" | "g" | "b") => top[k] * top.a + under[k] * (1 - top.a);
  return { r: f("r"), g: f("g"), b: f("b"), a: 1 };
};
const lum = (c: Rgba) => 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
/** WCAG's ratio, 1 to 21, of two solid colours. */
export function contrast(a: Rgba, b: Rgba): number {
  const [x, y] = [lum(a), lum(b)];
  return (max(x, y) + 0.05) / (min(x, y) + 0.05);
}
/** As it is said: never rounded up to a pass. */
export const ratio = (n: number): string => (Math.floor(n * 100) / 100).toFixed(n >= 10 ? 1 : 2).replace(/\.0+$/, "");
/** The worst of a colour against several. `flip`: it is what is behind, and they are in front of it. */
export const worst = (c: Rgba, others: readonly Rgba[], under: Rgba, flip = false): number =>
  min(...others.map((o) => (flip ? ((back) => contrast(over(o, back), back))(over(c, under)) : contrast(over(c, o), o))));

export type Aim = "aa" | "aaa" | "aa-large" | "aaa-large" | "graphic";
export const AIMS: readonly { value: Aim; label: string; need: number }[] = [
  { value: "aa", label: "AA, normal text", need: 4.5 },
  { value: "aaa", label: "AAA, normal text", need: 7 },
  { value: "aa-large", label: "AA, large text", need: 3 },
  { value: "aaa-large", label: "AAA, large text", need: 4.5 },
  { value: "graphic", label: "AA, graphics", need: 3 },
];
/** Large, as WCAG means it: 24px, or 18.66px in bold. */
export const isLarge = (px: number, weight: number): boolean => px >= 24 || (px >= 18.66 && weight >= 700);
/** The colour with its light moved the least that makes it pass, its hue kept; null when no light does. */
export function nearestPass(c: Rgba, others: readonly Rgba[], under: Rgba, need: number, flip = false): Rgba | null {
  if (!others.length) return null;
  const [L, C, H] = toOklch(c);
  const good = (l: number) => ((x) => (worst(x, others, under, flip) >= need ? x : null))(fromOklch(l, C, H, c.a));
  if (good(L)) return c;
  let best: { by: number; c: Rgba } | null = null;
  for (const way of [-1, 1]) {
    const far = way < 0 ? L : 1 - L;
    // Found in steps first: with several behind it, what passes needn't be all of one side.
    for (let i = 1; i <= 50; i++) {
      const at = (far * i) / 50;
      if (best && at >= best.by) break;
      if (!good(L + way * at)) continue;
      let [lo, hi] = [(far * (i - 1)) / 50, at];
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2;
        if (good(L + way * mid)) hi = mid;
        else lo = mid;
      }
      best = { by: hi, c: good(L + way * hi)! };
      break;
    }
  }
  return best?.c ?? null;
}

// ── Names ──

/** What was typed as a token's name, as CSS spells one: "Brand Red" is --color-brand-red. "" when nothing is left of it. */
export function tokenName(typed: string): string {
  const t = typed.trim();
  const bare = t.replace(/^--/, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return !bare ? "" : t.startsWith("--") || /^(color|colour|clr)-./.test(bare) ? `--${bare}` : `--color-${bare}`;
}
/** Anything pasted that is a colour, its semicolon or its property's name along with it. */
export function pasted(text: string): string {
  const t = text.trim().replace(/;$/, "").replace(/^[-\w]+\s*:\s*/, "").trim();
  return isStyleValue(t) ? t : text;
}
