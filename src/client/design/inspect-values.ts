/**
 * What the right panel (Inspector.tsx) knows about CSS values, with no DOM in it: what an entry like "=8*2" or "1.5rem" means, which
 * token a value stands for, any colour as a hex, gradients and shadows taken apart and put back, and shorthands. A design comes
 * from people and from coding tools, so a colour can sit in `background`, a side in `padding: 8px 12px` or `padding-inline`: every
 * style is read through longhands(), and changed through patchFor(), which leaves one clear value behind and no two that disagree.
 */
import { isStyleValue, type DesignToken, type DNode, type StateName, type TokenKind } from "../../design-model.js";

export type Styles = Record<string, string>;
export type Patch = Record<string, string | null>;

// ── Splitting ──

/** Splits on spaces, commas or slashes that aren't inside brackets or quotes. */
export function splitTop(text: string, sep: " " | "," | "/"): string[] {
  const out: string[] = [];
  let part = "";
  let depth = 0;
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") part += c + (text[++i] ?? "");
      else {
        if (c === quote) quote = "";
        part += c;
      }
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    if (!depth && !quote && (sep === " " ? /\s/.test(c) : c === sep)) {
      if (part.trim()) out.push(part.trim());
      part = "";
    } else part += c;
  }
  if (part.trim()) out.push(part.trim());
  return out;
}
/** A number as people write it: at most `places` decimals and no zeros at the end. */
export const num = (n: number, places = 3): string => String(Number(n.toFixed(places)) || 0);

// ── Tokens ──

/** The project's variables, by name. Made once for a design's tokens (bookOf), because every field asks it. */
export interface TokenBook {
  list: DesignToken[];
  by: Map<string, string>;
  colors: ColorToken[];
}
interface ColorToken {
  name: string;
  /** What people call it: "coral" for --color-coral. */
  label: string;
  /** What a style says to use it: var(--coral), or hsl(var(--primary)) where the variable holds only the numbers. */
  use: string;
  hex: string;
}
const books = new WeakMap<DesignToken[], TokenBook>();
export function bookOf(tokens: DesignToken[]): TokenBook {
  const kept = books.get(tokens);
  if (kept) return kept;
  const book: TokenBook = { list: tokens, by: new Map(tokens.map((t) => [t.name, t.value])), colors: [] };
  for (const t of tokens) {
    if (t.kind !== "color" && t.kind !== "other") continue;
    const use = useOfColor(t.name, book);
    const c = use && readColor(use, book);
    if (use && c) book.colors.push({ name: t.name, label: tokenLabel(t.name), use, hex: toHex(c) });
  }
  books.set(tokens, book);
  return book;
}
/** `var(--x)` or `var(--x, or this)` and nothing else around it. */
export function readVar(v: string): { name: string; or?: string } | null {
  const m = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/.exec(v.trim());
  if (!m) return null;
  // "var(--a, 1) var(--b)" fits the pattern from its first bracket to its last: only one value is one token.
  if (m[2] && !balanced(m[2])) return null;
  return { name: m[1]!, ...(m[2]?.trim() ? { or: m[2]!.trim() } : {}) };
}
export const tokenLabel = (name: string): string => name.replace(/^--/, "").replace(/^(color|colour|clr)-(?=.)/, "");

/** A value with every variable in it replaced by what it holds; null when one of them isn't known. */
export function resolveVars(v: string, book: TokenBook, depth = 0): string | null {
  if (!v.includes("var(")) return v;
  if (depth > 12) return null;
  let out = "";
  let i = 0;
  while (i < v.length) {
    const at = v.indexOf("var(", i);
    if (at < 0) return out + v.slice(i);
    out += v.slice(i, at);
    let open = 1;
    let j = at + 4;
    for (; j < v.length && open; j++) open += v[j] === "(" ? 1 : v[j] === ")" ? -1 : 0;
    if (open) return null;
    const read = readVar(v.slice(at, j));
    const held = read && (book.by.get(read.name) ?? read.or);
    const whole = held ? resolveVars(held, book, depth + 1) : null;
    if (whole === null) return null;
    out += whole;
    i = j;
  }
  return out;
}

// ── Lengths ──

export interface Len {
  n: number;
  unit: string;
}
const LEN = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(px|rem|em|%|vw|vh|svw|svh|lvh|dvw|dvh|vmin|vmax|ch|ex|lh|rlh|cqw|cqh|cqi|cqb|fr|pt|pc|in|cm|mm|deg|turn|rad|ms|s)?$/i;
export function parseLen(v: string): Len | null {
  const m = LEN.exec(v.trim());
  return m ? { n: Number(m[1]), unit: (m[2] ?? "").toLowerCase() } : null;
}
export const writeLen = (l: Len): string => (l.n === 0 && (l.unit === "px" || !l.unit) ? "0" : `${num(l.n)}${l.unit}`);
/** How far one step of a drag or an arrow key moves a value in this unit. */
export const stepOf = (unit: string): number => (unit === "rem" || unit === "em" ? 0.125 : unit === "" ? 0.05 : 1);

/** "8*2 + 4", with at most one unit in it: "2 * 1.5rem" is 3rem. null when it isn't a sum. */
export function sum(text: string): Len | null {
  const t = text.replace(/[×x](?=\s*[\d.(])/gi, "*").replace(/÷/g, "/").replace(/−/g, "-");
  let i = 0;
  let unit = "";
  let bad = false;
  const skip = () => {
    while (/\s/.test(t[i] ?? "")) i++;
  };
  const atom = (): number => {
    skip();
    if (t[i] === "-" || t[i] === "+") return t[i++] === "-" ? -atom() : atom();
    if (t[i] === "(") {
      i++;
      const v = add();
      skip();
      if (t[i++] !== ")") bad = true;
      return v;
    }
    const m = /^(\d+\.?\d*|\.\d+)([a-z]+|%)?/i.exec(t.slice(i));
    if (!m) {
      bad = true;
      return 0;
    }
    i += m[0].length;
    if (m[2]) {
      const u = m[2].toLowerCase();
      if ((unit && unit !== u) || !LEN.test(`1${u}`)) bad = true;
      unit = u;
    }
    return Number(m[1]);
  };
  const times = (): number => {
    let v = atom();
    for (skip(); !bad && (t[i] === "*" || t[i] === "/"); skip()) v = t[i++] === "*" ? v * atom() : v / atom();
    return v;
  };
  const add = (): number => {
    let v = times();
    for (skip(); !bad && (t[i] === "+" || t[i] === "-"); skip()) v = t[i++] === "+" ? v + times() : v - times();
    return v;
  };
  const n = add();
  skip();
  return bad || i < t.length || !Number.isFinite(n) ? null : { n, unit };
}

interface EntryRules {
  /** What a bare number means. "" for a value with no unit (line height). */
  unit?: string;
  /** Words it also takes, as they are saved: "auto". */
  words?: readonly string[];
  min?: number;
  max?: number;
  /** Whether a percent makes sense here (not in a border's width). Yes unless said. */
  percent?: boolean;
  /** Which tokens can be called by name. */
  kinds?: readonly TokenKind[];
}
/**
 * What someone typed as the CSS it means: "" when they emptied it, null when it isn't a value this field can hold (the field then
 * goes back to what it was).
 */
export function readEntry(text: string, book: TokenBook, o: EntryRules = {}): string | null {
  const t = text.trim();
  if (!t) return "";
  const word = o.words?.find((w) => w.toLowerCase() === t.toLowerCase());
  if (word) return word;
  if (/^var\(/i.test(t)) return readVar(t) && isStyleValue(t) ? t : null;
  const named = t.replace(/^--/, "").toLowerCase();
  const token = LEN.test(t) ? undefined : book.list.find((k) => (t.startsWith("--") || !o.kinds || o.kinds.includes(k.kind)) && (k.name.toLowerCase() === `--${named}` || tokenLabel(k.name).toLowerCase() === named));
  if (token) return `var(${token.name})`;
  if (t.startsWith("--")) return null;
  if (/^(calc|min|max|clamp|fit-content)\(/i.test(t)) return balanced(t) && isStyleValue(t) ? t : null;
  // "1,5" is one and a half to much of the world, and "1,250" is over a thousand to the rest.
  const plain = t.replace(/(\d),(\d{3})(?!\d)/g, "$1$2").replace(/(\d),(\d)/g, "$1.$2");
  const l = parseLen(plain) ?? sum(plain.replace(/^=/, ""));
  if (!l) return null;
  const unit = l.unit || (o.unit ?? "px");
  if ((unit === "%" && o.percent === false) || (/^(deg|turn|rad)$/.test(unit) && o.unit !== "deg") || (/^m?s$/.test(unit) && o.unit !== "ms") || unit === "fr") return null;
  return writeLen({ n: Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, l.n)), unit });
}
/** A plain number as typed, a sum too, in the field's own unit: null when it is none, "" when it was emptied. */
export function readNumber(text: string, unit: string, min = -Infinity, max = Infinity): number | "" | null {
  const t = text.trim().replace(/°/g, "deg");
  if (!t) return "";
  const plain = t.replace(/(\d),(\d{3})(?!\d)/g, "$1$2").replace(/(\d),(\d)/g, "$1.$2");
  const l = parseLen(plain) ?? sum(plain.replace(/^=/, ""));
  if (!l) return null;
  const own = unit === "°" ? "deg" : unit;
  const n = !l.unit || l.unit === own ? l.n : own === "px" && l.unit === "rem" ? l.n * 16 : own === "ms" && l.unit === "s" ? l.n * 1000 : own === "deg" ? degrees(l) : null;
  return n === null ? null : Math.min(max, Math.max(min, Math.round(n * 1000) / 1000));
}
const balanced = (t: string) => {
  let d = 0;
  for (const c of t) if ((d += c === "(" ? 1 : c === ")" ? -1 : 0) < 0) return false;
  return d === 0;
};
/** A value as a field shows it: 12px is "12", a token is what it holds (its name stands beside it), a word gets a capital. */
export function showLen(v: string, book: TokenBook, places = 3): string {
  const real = resolveVars(v, book) ?? v;
  const l = parseLen(real);
  if (l) return l.unit === "px" ? num(l.n, places) : `${num(l.n, places)}${l.unit}`;
  return /^[a-z-]+$/.test(real) ? real[0]!.toUpperCase() + real.slice(1).replace(/-/g, " ") : real;
}
/** In pixels, where that can be said without the page: px, rem and pt. */
export function pxOf(v: string, book: TokenBook): number | null {
  const l = parseLen(resolveVars(v, book) ?? "");
  if (!l) return null;
  return l.unit === "px" || (!l.unit && l.n === 0) ? l.n : l.unit === "rem" ? l.n * 16 : l.unit === "pt" ? (l.n * 4) / 3 : null;
}

// ── Colours ──

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}
const NAMED: Record<string, string> = Object.fromEntries(
  "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32"
    .split(" ")
    .map((x) => x.split(":") as [string, string]),
);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const byte = (n: number) => clamp(Math.round(n), 0, 255);
const hex2 = (n: number) => byte(n).toString(16).padStart(2, "0");
/** #rrggbb, and #rrggbbaa when some of what is behind it shows. */
export const toHex = (c: Rgba): string => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${c.a < 1 ? hex2(c.a * 255) : ""}`;

/** Linear light to what a screen is sent. */
const gamma = (x: number) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const oklab = (L: number, A: number, B: number, a: number): Rgba => {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return { r: byte(gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)), g: byte(gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)), b: byte(gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)), a };
};
const lab = (L: number, A: number, B: number, a: number): Rgba => {
  const fy = (L + 16) / 116;
  const back = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const X = 0.96422 * back(fy + A / 500);
  const Y = L > 8 ? fy ** 3 : L / (24389 / 27);
  const Z = 0.82521 * back(fy - B / 200);
  // From the D50 white of Lab straight to sRGB's own light.
  return { r: byte(gamma(3.1341359 * X - 1.6173863 * Y - 0.4906619 * Z)), g: byte(gamma(-0.978795 * X + 1.9162544 * Y + 0.0334428 * Z)), b: byte(gamma(0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z)), a };
};
const hsl = (h: number, s: number, l: number, a: number): Rgba => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return { r: byte(f(0)), g: byte(f(8)), b: byte(f(4)), a };
};

/** Any colour CSS can write, or null: a hex, a name, rgb, hsl, hwb, lab, lch, oklab, oklch, color(srgb …), color-mix, and tokens of those. */
export function readColor(value: string, book?: TokenBook): Rgba | null {
  const said = book ? resolveVars(value, book) : value;
  const v = said?.trim().toLowerCase();
  if (!v) return null;
  if (v === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v)?.[1] ?? (Object.hasOwn(NAMED, v) ? NAMED[v] : undefined);
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
    const at = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return { r: at(0), g: at(2), b: at(4), a: full.length === 8 ? at(6) / 255 : 1 };
  }
  const fn = /^([a-z-]+)\(([\s\S]*)\)$/.exec(v);
  if (!fn) return null;
  const [, name, body] = fn as unknown as [string, string, string];
  if (name === "color-mix") return mix(body);
  const [main = "", alpha] = splitTop(body, "/");
  let parts = main.includes(",") ? splitTop(main, ",") : splitTop(main, " ");
  if (name === "color") {
    if (parts[0] !== "srgb") return null;
    parts = parts.slice(1);
  }
  const old = parts.length === 4 && !alpha ? parts.pop() : alpha;
  if (parts.length !== 3) return null;
  /** One part: a percent is of `whole`; "none" is nothing. */
  const n = (s: string, whole: number): number => {
    if (s === "none") return 0;
    const l = parseLen(s);
    if (!l) return NaN;
    if (l.unit === "%") return (l.n / 100) * whole;
    if (l.unit === "turn") return l.n * 360;
    if (l.unit === "rad") return (l.n * 180) / Math.PI;
    return l.unit && l.unit !== "deg" ? NaN : l.n;
  };
  const a = old === undefined ? 1 : clamp(n(old, 1), 0, 1);
  const [x, y, z] = parts as [string, string, string];
  const hue = (s: string) => ((n(s, 360) % 360) + 360) % 360;
  /** hsl's and hwb's percents, which newer CSS lets go without the sign. */
  const pc = (s: string) => clamp(n(s, 100) / 100, 0, 1);
  let c: Rgba | null = null;
  if (name === "rgb" || name === "rgba") c = { r: byte(n(x, 255)), g: byte(n(y, 255)), b: byte(n(z, 255)), a };
  else if (name === "hsl" || name === "hsla") c = hsl(hue(x), pc(y), pc(z), a);
  else if (name === "hwb") {
    const [w, k] = [pc(y), pc(z)];
    const p = hsl(hue(x), 1, 0.5, a);
    const f = (q: number) => byte(w + k >= 1 ? (255 * w) / (w + k) : q * (1 - w - k) + 255 * w);
    c = { r: f(p.r), g: f(p.g), b: f(p.b), a };
  } else if (name === "oklch" || name === "lch") {
    const [L, C, H] = [n(x, name === "lch" ? 100 : 1), n(y, name === "lch" ? 150 : 0.4), (hue(z) * Math.PI) / 180];
    c = (name === "lch" ? lab : oklab)(L, C * Math.cos(H), C * Math.sin(H), a);
  } else if (name === "oklab") c = oklab(n(x, 1), n(y, 0.4), n(z, 0.4), a);
  else if (name === "lab") c = lab(n(x, 100), n(y, 125), n(z, 125), a);
  else if (name === "color") c = { r: byte(n(x, 1) * 255), g: byte(n(y, 1) * 255), b: byte(n(z, 1) * 255), a };
  return c && [c.r, c.g, c.b, c.a].every(Number.isFinite) ? c : null;
}
/** color-mix in any space, mixed in sRGB: close enough for a swatch, and exact for the usual mix with transparent. */
function mix(body: string): Rgba | null {
  const [space, one, two, more] = splitTop(body, ",");
  if (!space?.startsWith("in ") || !one || !two || more) return null;
  const read = (s: string): [Rgba | null, number | null] => {
    const bits = splitTop(s, " ");
    const at = bits.findIndex((b) => b.endsWith("%"));
    const pct = at >= 0 ? parseFloat(bits.splice(at, 1)[0]!) / 100 : null;
    return [readColor(bits.join(" ")), pct];
  };
  const [[c1, p1], [c2, p2]] = [read(one), read(two)];
  if (!c1 || !c2) return null;
  const a1 = p1 ?? (p2 === null ? 0.5 : 1 - p2);
  const a2 = p2 ?? 1 - a1;
  if (a1 + a2 <= 0) return null;
  const [w1, w2] = [a1 / (a1 + a2), a2 / (a1 + a2)];
  const a = c1.a * w1 + c2.a * w2;
  const f = (k: "r" | "g" | "b") => (a ? byte((c1[k] * c1.a * w1 + c2[k] * c2.a * w2) / a) : 0);
  return { r: f("r"), g: f("g"), b: f("b"), a: a * Math.min(1, a1 + a2) };
}
/** How a style uses a colour variable: shadcn's hold "240 10% 4%", which only means something inside hsl(). */
function useOfColor(name: string, book: TokenBook): string | null {
  for (const use of [`var(${name})`, `hsl(var(${name}))`, `rgb(var(${name}))`]) {
    if (use.startsWith("hsl") && !/%/.test(resolveVars(`var(${name})`, book) ?? "")) continue;
    if (readColor(use, book)) return use;
  }
  return null;
}
/** The token a colour is, and how much of it, when that is all it is: var(--coral), hsl(var(--primary) / 50%), a mix of one with transparent. */
export function tokenOfColor(v: string): { name: string; part: string } | null {
  const t = v.trim();
  const plain = readVar(t);
  if (plain) return { name: plain.name, part: "" };
  const inside = /^(?:hsl|rgb|oklch)a?\(\s*var\((--[\w-]+)\)\s*(?:[/,]\s*([\d.]+%?)\s*)?\)$/i.exec(t);
  if (inside) return { name: inside[1]!, part: percent(inside[2]) };
  const mixed = /^color-mix\(in [\w-]+(?: \w+)*,\s*var\((--[\w-]+)\)\s*([\d.]+%)\s*,\s*transparent\s*\)$/i.exec(t);
  return mixed ? { name: mixed[1]!, part: percent(mixed[2]) } : null;
}
const percent = (s: string | undefined): string => (!s ? "" : s.endsWith("%") ? `${num(parseFloat(s), 0)}%` : `${num(Number(s) * 100, 0)}%`);

/** A colour as its field says it: the token's name with its hex beside it, or the hex alone. */
export function showColor(v: string, book: TokenBook): { text: string; aside: string; paint: string | null } {
  if (!v || v === "none") return { text: "None", aside: "", paint: null };
  const c = readColor(v, book);
  const hex = c ? toHex({ ...c, a: 1 }).toUpperCase() : "";
  const part = c && c.a < 1 ? `${num(c.a * 100, 0)}%` : "";
  const token = tokenOfColor(v);
  if (token) return { text: tokenLabel(token.name), aside: part || hex, paint: c ? toHex(c) : null };
  if (/^currentcolor$/i.test(v)) return { text: "Same as text", aside: "", paint: null };
  if (!c) return { text: v, aside: "", paint: null };
  if (c.a === 0) return { text: "None", aside: "", paint: null };
  const word = hex === "#FFFFFF" ? "white" : hex === "#000000" ? "black" : "";
  return { text: word && !part ? word : hex, aside: part || (word ? hex : ""), paint: toHex(c) };
}
/** What someone typed as a colour: "" to clear it, null when it isn't one. A token's name comes before CSS's own. */
export function readColorEntry(text: string, book: TokenBook): string | null {
  const t = text.trim();
  if (!t) return "";
  const l = t.toLowerCase();
  if (l === "none" || l === "transparent") return "transparent";
  if (l === "same as text" || l === "currentcolor") return "currentColor";
  const token = book.colors.find((c) => c.label.toLowerCase() === l || c.name.toLowerCase() === l || c.name.toLowerCase() === `--${l}`);
  if (token) return token.use;
  const bare = /^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(l) ? `#${l}` : t;
  return readColor(bare, book) && isStyleValue(bare) ? (bare.startsWith("#") ? bare.toLowerCase() : bare) : null;
}

// ── Gradients ──

export interface Stop {
  color: string;
  /** Percent of the way. */
  at: number;
}
export type BlendKind = "linear" | "radial" | "conic";
/** Any gradient the panel can edit: straight, round, or turning about a point. */
export interface Blend {
  kind: BlendKind;
  repeat: boolean;
  /** Which way a straight one goes, or where a turning one starts. */
  angle: number;
  /** Where the middle is, in percent: a round or a turning one. */
  x: number;
  y: number;
  /** How a round one is shaped and how far it reaches, as it was written: "circle closest-side". */
  shape: string;
  /** Which colours it goes through on the way, as it was written: "in oklch". */
  space: string;
  stops: Stop[];
}
const SIDES: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270, "top right": 45, "right top": 45, "bottom right": 135, "right bottom": 135, "bottom left": 225, "left bottom": 225, "top left": 315, "left top": 315 };
const degrees = (l: Len | null): number | null => (!l ? null : l.unit === "deg" ? l.n : l.unit === "turn" ? l.n * 360 : l.unit === "rad" ? (l.n * 180) / Math.PI : null);
const round360 = (n: number) => ((Math.round(n) % 360) + 360) % 360;
/** "30% 40%", "top left", "center": percents across and down; null when it is in another unit. */
function readSpot(words: string[]): { x: number; y: number } | null {
  if (!words.length || words.length > 2) return null;
  const at: { x?: number; y?: number } = {};
  const loose: number[] = [];
  for (const w of words) {
    if (w === "left" || w === "right") at.x = w === "left" ? 0 : 100;
    else if (w === "top" || w === "bottom") at.y = w === "top" ? 0 : 100;
    else if (w === "center") loose.push(50);
    else {
      const l = parseLen(w);
      if (!l || (l.unit !== "%" && l.n !== 0)) return null;
      loose.push(l.n);
    }
  }
  if (at.x === undefined && at.y === undefined) return { x: loose[0]!, y: loose[1] ?? 50 };
  return { x: at.x ?? loose[0] ?? 50, y: at.y ?? loose[0] ?? 50 };
}
/** What comes before the colours; null when the first part is a colour already, false when it is said in a way there is no control for. */
function readHead(kind: BlendKind, part: string): Partial<Blend> | null | false {
  const words = splitTop(part.toLowerCase(), " ");
  const out: Partial<Blend> = {};
  const into = words.indexOf("in");
  if (into >= 0) out.space = words.splice(into, words[into + 3] === "hue" ? 4 : 2).join(" ");
  if (kind === "linear") {
    const turn = words.length === 1 ? degrees(parseLen(words[0]!)) : null;
    if (turn !== null) return { ...out, angle: round360(turn) };
    if (words[0] === "to") return ((side) => (side === undefined ? false : { ...out, angle: side }))(SIDES[words.slice(1).join(" ")]);
    return words.length ? (into >= 0 ? false : null) : out;
  }
  const at = words.indexOf("at");
  if (at >= 0) {
    const spot = readSpot(words.splice(at).slice(1));
    if (!spot) return false;
    Object.assign(out, spot);
  }
  if (kind === "conic" && words[0] === "from") {
    const turn = degrees(parseLen(words[1] ?? "") ?? null) ?? (words[1] === "0" ? 0 : null);
    if (turn === null || words.length !== 2) return false;
    return { ...out, angle: round360(turn) };
  }
  if (kind === "radial" && words.length && words.every((w) => /^(circle|ellipse|(closest|farthest)-(side|corner))$/.test(w) || parseLen(w))) return { ...out, shape: words.join(" ") };
  return words.length ? (into >= 0 || at >= 0 ? false : null) : out;
}
/** A gradient taken apart, with its stops placed; null for one said in a way the panel has no controls for. */
export function readBlend(v: string): Blend | null {
  const m = /^(repeating-)?(linear|radial|conic)-gradient\(([\s\S]*)\)$/i.exec(v.trim());
  if (!m || !balanced(m[3]!)) return null;
  const kind = m[2]!.toLowerCase() as BlendKind;
  const parts = splitTop(m[3]!, ",");
  const head = readHead(kind, parts[0] ?? "");
  if (head === false) return null;
  if (head) parts.shift();
  const stops: { color: string; at: number | null }[] = [];
  for (const p of parts) {
    const bits = splitTop(p, " ");
    const places: number[] = [];
    while (bits.length > 1 && places.length < 2) {
      const l = parseLen(bits.at(-1)!);
      if (!l) break;
      const turn = kind === "conic" ? degrees(l) : null;
      if (l.unit !== "%" && l.n !== 0 && turn === null) return null;
      places.unshift(turn === null ? l.n : turn / 3.6);
      bits.pop();
    }
    // A bare number between two colours is where they meet halfway: no control for that.
    if (bits.length !== 1 || parseLen(bits[0]!)) return null;
    for (const at of places.length ? places : [null]) stops.push({ color: bits[0]!, at });
  }
  if (stops.length < 2) return null;
  stops[0]!.at ??= 0;
  stops.at(-1)!.at ??= 100;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i]!.at !== null) continue;
    let j = i;
    while (stops[j]!.at === null) j++;
    const from = stops[i - 1]!.at!;
    for (let k = i; k < j; k++) stops[k]!.at = from + ((stops[j]!.at! - from) * (k - i + 1)) / (j - i + 1);
  }
  return { kind, repeat: !!m[1], angle: kind === "linear" ? 180 : 0, x: 50, y: 50, shape: "", space: "", ...head, stops: stops as Stop[] };
}
export function writeBlend(b: Blend): string {
  const at = b.x === 50 && b.y === 50 ? "" : `at ${num(b.x, 1)}% ${num(b.y, 1)}%`;
  const head = (b.kind === "linear" ? [`${num(b.angle, 0)}deg`, b.space] : b.kind === "conic" ? [b.angle ? `from ${num(b.angle, 0)}deg` : "", at, b.space] : [b.shape, at, b.space]).filter(Boolean).join(" ");
  return `${b.repeat ? "repeating-" : ""}${b.kind}-gradient(${head ? `${head}, ` : ""}${b.stops.map((s) => `${s.color} ${num(s.at, 1)}%`).join(", ")})`;
}
/** The same gradient as another kind, its colours kept and what the new kind doesn't have let go. */
export function blendAs(b: Blend, kind: BlendKind): Blend {
  return b.kind === kind ? b : { ...b, kind, angle: kind === "linear" ? 180 : 0, shape: "" };
}
/** One stop moved, the others kept in their order along the way. `i`: where it ended up. */
export function moveStop(stops: readonly Stop[], i: number, at: number): { stops: Stop[]; i: number } {
  const own = { ...stops[i]!, at: clamp(Math.round(at * 10) / 10, 0, 100) };
  const rest = stops.filter((_, j) => j !== i);
  // Between those it is level with, it stays on the side it came from.
  const to = rest.filter((s, j) => s.at < own.at || (s.at === own.at && j < i)).length;
  return { stops: [...rest.slice(0, to), own, ...rest.slice(to)], i: to };
}
/** The colour a gradient has at a point, for a stop put there. */
export function colorAt(stops: readonly Stop[], at: number, book: TokenBook): string {
  const next = stops.findIndex((s) => s.at >= at);
  const [a, b] = [stops[next < 0 ? stops.length - 1 : Math.max(0, next - 1)]!, stops[next < 0 ? stops.length - 1 : next]!];
  const [x, y] = [readColor(a.color, book), readColor(b.color, book)];
  if (!x || !y) return a.color;
  const t = b.at === a.at ? 0 : clamp((at - a.at) / (b.at - a.at), 0, 1);
  const f = (k: keyof Rgba) => x[k] + (y[k] - x[k]) * t;
  return toHex({ r: f("r"), g: f("g"), b: f("b"), a: f("a") });
}

/** The ways a colour can go over what is behind it, as Figma lists them. */
export const BLENDS: readonly { value: string; label: string }[] = "normal multiply darken color-burn screen lighten color-dodge overlay soft-light hard-light difference exclusion hue saturation color luminosity"
  .split(" ")
  .map((value) => ({ value, label: value === "color" ? "Colour" : (value[0]!.toUpperCase() + value.slice(1).replace("-", " ")).replace(/^Color/, "Colour") }));

// ── Shadows and filters ──

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  inset: boolean;
}
export const SHADOWS: readonly { value: string; label: string; css: string }[] = [
  { value: "small", label: "Small", css: "0 1px 3px rgb(0 0 0 / 0.12)" },
  { value: "medium", label: "Medium", css: "0 4px 14px rgb(0 0 0 / 0.14)" },
  { value: "large", label: "Large", css: "0 12px 32px rgb(0 0 0 / 0.18)" },
  { value: "huge", label: "Extra large", css: "0 24px 64px rgb(0 0 0 / 0.24)" },
];
/** One shadow taken apart; null when a length in it isn't in pixels. */
export function readShadow(layer: string, book: TokenBook): Shadow | null {
  const out: Shadow = { x: 0, y: 0, blur: 0, spread: 0, color: "rgb(0 0 0 / 0.2)", inset: false };
  const sizes: number[] = [];
  for (const bit of splitTop(layer, " ")) {
    if (bit.toLowerCase() === "inset") out.inset = true;
    else if (readColor(bit, book) || /^currentcolor$/i.test(bit)) out.color = bit;
    else {
      const n = pxOf(bit, book);
      if (n === null) return null;
      sizes.push(n);
    }
  }
  if (sizes.length < 2 || sizes.length > 4) return null;
  [out.x, out.y, out.blur = 0, out.spread = 0] = sizes as [number, number, number?, number?];
  return out;
}
export const writeShadow = (s: Shadow): string => [s.inset ? "inset" : "", ...[s.x, s.y, s.blur, ...(s.spread ? [s.spread] : [])].map((n) => writeLen({ n, unit: "px" })), s.color].filter(Boolean).join(" ");
/** The same shadow, however it was written: a design read back from a file has other spaces and another order. */
export const sameShadow = (a: string, b: string): boolean => {
  const flat = (v: string) =>
    splitTop(v, ",")
      .map((l) => splitTop(l, " ").map((x) => (readColor(x) ? toHex(readColor(x)!) : x === "0px" ? "0" : x.toLowerCase())).sort().join(" "))
      .join(",");
  return flat(a) === flat(b);
};

/** What a filter can do, in the order they are offered. `start`: what one is put on with. */
export const FILTERS: readonly { fn: string; label: string; unit: "px" | "%" | "°"; min: number; max: number; start: number }[] = [
  { fn: "blur", label: "Blur", unit: "px", min: 0, max: 200, start: 8 },
  { fn: "brightness", label: "Brightness", unit: "%", min: 0, max: 400, start: 120 },
  { fn: "contrast", label: "Contrast", unit: "%", min: 0, max: 400, start: 120 },
  { fn: "saturate", label: "Saturation", unit: "%", min: 0, max: 400, start: 150 },
  { fn: "hue-rotate", label: "Hue", unit: "°", min: -360, max: 360, start: 90 },
  { fn: "grayscale", label: "Greyscale", unit: "%", min: 0, max: 100, start: 100 },
  { fn: "sepia", label: "Sepia", unit: "%", min: 0, max: 100, start: 100 },
  { fn: "invert", label: "Invert", unit: "%", min: 0, max: 100, start: 100 },
];
/** One filter as its number: brightness(1.1) is 110 percent. null for one with no number of its own (a shadow, a drawing's). */
export function readFilter(item: string, book?: TokenBook): { fn: string; n: number } | null {
  const m = /^([a-z-]+)\(([\s\S]*)\)$/i.exec(item.trim());
  const of = m && FILTERS.find((f) => f.fn === m[1]!.toLowerCase());
  if (!of) return null;
  const said = (book ? resolveVars(m[2]!, book) : m[2]!)?.trim();
  if (said === undefined) return null;
  // With nothing in it, a filter is all of what it does; a blur and a turn of the hue are none.
  if (!said) return { fn: of.fn, n: of.unit === "%" ? 100 : 0 };
  const l = parseLen(said);
  if (!l) return null;
  const n = of.unit === "%" ? (l.unit === "%" ? l.n : l.unit ? null : l.n * 100) : of.unit === "°" ? (degrees(l) ?? (l.n === 0 ? 0 : null)) : l.unit === "rem" ? l.n * 16 : l.unit === "px" || l.n === 0 ? l.n : null;
  return n === null ? null : { fn: of.fn, n: Math.round(n * 100) / 100 };
}
export function writeFilter(fn: string, n: number): string {
  const unit = FILTERS.find((f) => f.fn === fn)!.unit;
  return `${fn}(${num(n, 2)}${unit === "°" ? "deg" : unit})`;
}
/** A shadow as a filter: it follows what is drawn, and takes no size and no inside. */
export const readDrop = (item: string, book: TokenBook): Shadow | null => ((m) => (m ? readShadow(m[1]!, book) : null))(/^drop-shadow\(([\s\S]*)\)$/i.exec(item.trim()));
export const writeDrop = (s: Shadow): string => `drop-shadow(${writeShadow({ ...s, spread: 0, inset: false })})`;

// ── Shorthands ──

const four = (v: string): [string, string, string, string] => {
  const [a = "", b = a, c = a, d = b] = splitTop(v, " ");
  return [a, b, c, d];
};
const shortFour = ([a, b, c, d]: string[]): string => (b === d ? (a === c ? (a === b ? a! : `${a} ${b}`) : `${a} ${b} ${c}`) : `${a} ${b} ${c} ${d}`);
const SIDE = ["top", "right", "bottom", "left"] as const;
export const PADDING = SIDE.map((s) => `padding-${s}`);
export const MARGIN = SIDE.map((s) => `margin-${s}`);
export const INSET: readonly string[] = SIDE;
export const RADIUS = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => `border-${c}-radius`);
export const BORDER_WIDTH = SIDE.map((s) => `border-${s}-width`);
export const BORDER_STYLE = SIDE.map((s) => `border-${s}-style`);
export const BORDER_COLOR = SIDE.map((s) => `border-${s}-color`);
const ALL_SIDES = [0, 1, 2, 3] as const;
/** The sides (top, right, bottom, left) that have a line now; all four when none has. */
export function linedSides(now: Styles): readonly number[] {
  const on = ALL_SIDES.filter((i) => !/^(none|hidden|)$/.test(now[BORDER_STYLE[i]!] ?? ""));
  return on.length ? on : ALL_SIDES;
}
/**
 * How wide the line is on these sides. CSS draws no line without a kind, and one three pixels wide without a width: so a side that
 * had none takes the kind and colour of one that has, and a width taken away takes the line with it.
 */
export function lineWidth(sides: readonly number[], v: string | null, now: Styles): Patch {
  const like = linedSides(now)[0]!;
  const out: Patch = {};
  for (const i of sides) {
    const [width, style, color] = [BORDER_WIDTH[i]!, BORDER_STYLE[i]!, BORDER_COLOR[i]!];
    out[width] = v;
    if (v === null) (out[style] = null), (out[color] = null);
    else if (/^(none|hidden|)$/.test(now[style] ?? "")) {
      out[style] = /^(none|hidden|)$/.test(now[BORDER_STYLE[like]!] ?? "") ? "solid" : now[BORDER_STYLE[like]!]!;
      if (!now[color] && now[BORDER_COLOR[like]!]) out[color] = now[BORDER_COLOR[like]!]!;
    }
  }
  return out;
}
const LINES = new Set("none hidden dotted dashed solid double groove ridge inset outset".split(" "));
const REPEATS = new Set("repeat repeat-x repeat-y no-repeat space round".split(" "));

/** "1px solid red", in any order, as its three parts. */
function readLine(v: string): { width: string; style: string; color: string } {
  const out = { width: "medium", style: "none", color: "currentColor" };
  for (const bit of splitTop(v, " ")) {
    if (LINES.has(bit.toLowerCase())) out.style = bit.toLowerCase();
    else if (parseLen(bit) || /^(thin|medium|thick)$/i.test(bit) || /^calc\(/i.test(bit)) out.width = bit;
    else out.color = bit;
  }
  return out;
}
function readBackground(v: string): Styles {
  const layers = splitTop(v, ",");
  // The shorthand sets the colour even when it doesn't say one: a button's own grey is gone under `background: none`.
  const at: Styles = { "background-color": "transparent" };
  const images: string[] = [];
  const each = { "background-position": [] as string[], "background-size": [] as string[], "background-repeat": [] as string[] };
  layers.forEach((layer, i) => {
    const [before = "", after = ""] = splitTop(layer, "/");
    const rest = splitTop(after, " ");
    const size = rest.splice(0, rest[1] && (parseLen(rest[1]) || rest[1] === "auto") ? 2 : 1);
    const place: string[] = [];
    let repeat = "";
    for (const bit of [...splitTop(before, " "), ...rest]) {
      const l = bit.toLowerCase();
      if (/^(url|(repeating-)?(linear|radial|conic)-gradient|image-set)\(/.test(l)) images.push(bit);
      else if (REPEATS.has(l)) repeat = repeat ? `${repeat} ${l}` : l;
      else if (l === "fixed" || l === "local") at["background-attachment"] = l;
      else if (/^((border|padding|content)-box|text)$/.test(l)) at["background-clip"] = l;
      else if (parseLen(l) || /^(left|right|top|bottom|center)$/.test(l)) place.push(bit);
      else if (l !== "none" && l !== "scroll" && i === layers.length - 1) at["background-color"] = bit;
    }
    each["background-position"].push(place.join(" "));
    each["background-size"].push(size.join(" "));
    each["background-repeat"].push(repeat);
  });
  const usual = { "background-position": "0% 0%", "background-size": "auto", "background-repeat": "repeat" };
  for (const [k, all] of Object.entries(each)) if (all.some(Boolean)) at[k] = all.map((x) => x || usual[k as keyof typeof usual]).join(", ");
  if (images.length) at["background-image"] = images.join(", ");
  return at;
}
function readFont(v: string): Styles {
  const bits = splitTop(v, " ");
  const out: Styles = {};
  const at = bits.findIndex((b) => (parseLen(splitTop(b, "/")[0]!)?.unit ?? "") !== "" || /^(var|calc|clamp)\(/i.test(b));
  if (at < 0 || at === bits.length - 1) return out;
  for (const b of bits.slice(0, at)) {
    if (/^(italic|oblique)$/i.test(b)) out["font-style"] = b;
    else if (/^(bold|bolder|lighter|\d{3})$/i.test(b)) out["font-weight"] = b.toLowerCase() === "bold" ? "700" : b;
  }
  const [size, line] = splitTop(bits[at]!, "/");
  out["font-size"] = size!;
  let rest = bits.slice(at + 1);
  if (line) out["line-height"] = line;
  else if (rest[0] === "/") {
    out["line-height"] = rest[1] ?? "normal";
    rest = rest.slice(2);
  }
  out["font-family"] = rest.join(" ");
  return out;
}
function readFlex(v: string): [string, string, string] {
  const l = v.trim().toLowerCase();
  if (l === "none") return ["0", "0", "auto"];
  if (l === "auto") return ["1", "1", "auto"];
  if (l === "initial") return ["0", "1", "auto"];
  const bits = splitTop(v, " ");
  const bare = bits.filter((b) => parseLen(b)?.unit === "");
  // "1 1 0": a third bare number is the basis.
  const basis = bits.find((b) => parseLen(b)?.unit !== "") ?? (bare.length === 3 ? bare[2]! : bare.length ? "0%" : "auto");
  return [bare[0] ?? "1", bare[1] ?? "1", basis === "0" || basis === "0px" ? "0%" : basis];
}

/** One shorthand and what it stands for. The logical ones are read left to right, which is how the board is laid out. */
interface Family {
  longs: readonly string[];
  /** Every other name that sets one of them, and what it sets. */
  shorts: Record<string, (v: string) => Styles>;
  /** The least that says these, or the longhands as they are. */
  write?: (s: Styles) => Styles;
}
const zip = (keys: readonly string[], vals: readonly string[]): Styles => Object.fromEntries(keys.map((k, i) => [k, vals[i] ?? ""]).filter(([, v]) => v));
const pair = (v: string): [string, string] => {
  const [a = "", b = a] = splitTop(v, " ");
  return [a, b];
};
const boxed = (longs: readonly string[], short: string, stem: string): Family => {
  const [t, r, b, l] = longs as [string, string, string, string];
  return {
    longs,
    shorts: {
      [short]: (v) => zip(longs, four(v)),
      [`${stem}-inline`]: (v) => zip([l, r], pair(v)),
      [`${stem}-block`]: (v) => zip([t, b], pair(v)),
      [`${stem}-inline-start`]: (v) => ({ [l]: v }),
      [`${stem}-inline-end`]: (v) => ({ [r]: v }),
      [`${stem}-block-start`]: (v) => ({ [t]: v }),
      [`${stem}-block-end`]: (v) => ({ [b]: v }),
    },
    write: (s) => (longs.every((k) => s[k]) ? { [short]: shortFour(longs.map((k) => s[k]!)) } : s),
  };
};
const both = (a: string, b: string, short: string, old?: string): Family => ({
  longs: [a, b],
  shorts: Object.fromEntries([short, ...(old ? [old] : [])].map((k) => [k, (v: string) => zip([a, b], pair(v))])),
  write: (s) => (s[a] && s[b] ? { [short]: s[a] === s[b] ? s[a]! : `${s[a]} ${s[b]}` } : s),
});
const line = (side: string): ((v: string) => Styles) => (v) => {
  const l = readLine(v);
  return { [`border-${side}-width`]: l.width, [`border-${side}-style`]: l.style, [`border-${side}-color`]: l.color };
};
/** "2 / span 3": where it starts and ends; a line by its name alone is both. */
const lines = (axis: "column" | "row", v: string): Styles => {
  const [a = "auto", b = /^(auto|-?\d+|span\b.*|\d+\s+span)$/i.test(a) ? "auto" : a] = splitTop(v, "/");
  return { [`grid-${axis}-start`]: a, [`grid-${axis}-end`]: b };
};
const CORNER_SHAPE = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => `corner-${c}-shape`);
const FAMILIES: readonly Family[] = [
  boxed(PADDING, "padding", "padding"),
  boxed(MARGIN, "margin", "margin"),
  boxed(INSET, "inset", "inset"),
  {
    longs: RADIUS,
    // Corners that aren't round ("12px / 6px") have no control of their own and stay as they were written.
    shorts: { "border-radius": (v) => (splitTop(v, "/").length > 1 ? {} : zip(RADIUS, four(v))) },
    write: (s) => (RADIUS.every((k) => s[k]) ? { "border-radius": shortFour(RADIUS.map((k) => s[k]!)) } : s),
  },
  {
    longs: [...BORDER_WIDTH, ...BORDER_STYLE, ...BORDER_COLOR],
    shorts: {
      border: (v) => Object.assign({}, ...SIDE.map((s) => line(s)(v))) as Styles,
      "border-width": (v) => zip(BORDER_WIDTH, four(v)),
      "border-style": (v) => zip(BORDER_STYLE, four(v)),
      "border-color": (v) => zip(BORDER_COLOR, four(v)),
      ...Object.fromEntries(SIDE.map((s) => [`border-${s}`, line(s)])),
    },
    write: (s) => {
      const of = (keys: string[]) => (keys.every((k) => s[k]) ? keys.map((k) => s[k]!) : null);
      const [w, st, c] = [of(BORDER_WIDTH), of(BORDER_STYLE), of(BORDER_COLOR)];
      if (w && st && c && [w, st, c].every((x) => new Set(x).size === 1)) return { border: `${w[0]} ${st[0]} ${c[0]}` };
      const out: Styles = {};
      SIDE.forEach((side, i) => {
        const [a, b, d] = [s[BORDER_WIDTH[i]!], s[BORDER_STYLE[i]!], s[BORDER_COLOR[i]!]];
        if (a && b && d && !(w && st && c)) out[`border-${side}`] = `${a} ${b} ${d}`;
        else {
          if (a && !w) out[BORDER_WIDTH[i]!] = a;
          if (b && !st) out[BORDER_STYLE[i]!] = b;
          if (d && !c) out[BORDER_COLOR[i]!] = d;
        }
      });
      if (Object.keys(out).some((k) => /^border-(top|right|bottom|left)$/.test(k))) {
        // Whole sides said one by one; what is left over is said by the same side's longhands above.
        for (const [keys, all] of [[BORDER_WIDTH, w], [BORDER_STYLE, st], [BORDER_COLOR, c]] as const) if (all) keys.forEach((k, i) => out[`border-${SIDE[i]}`] || (out[k] = all[i]!));
        return out;
      }
      return { ...(w ? { "border-width": shortFour(w) } : {}), ...(st ? { "border-style": shortFour(st) } : {}), ...(c ? { "border-color": shortFour(c) } : {}), ...out };
    },
  },
  {
    longs: ["outline-width", "outline-style", "outline-color"],
    shorts: { outline: (v) => ((l) => ({ "outline-width": l.width, "outline-style": l.style, "outline-color": l.color }))(readLine(v)) },
    write: (s) => (s["outline-width"] && s["outline-style"] && s["outline-color"] ? { outline: `${s["outline-width"]} ${s["outline-style"]} ${s["outline-color"]}` } : s),
  },
  both("row-gap", "column-gap", "gap", "grid-gap"),
  both("overflow-x", "overflow-y", "overflow"),
  both("align-items", "justify-items", "place-items"),
  both("align-content", "justify-content", "place-content"),
  { longs: ["align-self", "justify-self"], shorts: { "place-self": (v) => zip(["align-self", "justify-self"], pair(v)) } },
  {
    longs: ["grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end"],
    shorts: {
      "grid-column": (v) => lines("column", v),
      "grid-row": (v) => lines("row", v),
      // By numbers it is all four; a place by its name stays as it is.
      "grid-area": (v) => ((p) => (p.length < 2 ? { "grid-area": v } : zip(["grid-row-start", "grid-column-start", "grid-row-end", "grid-column-end"], [p[0]!, p[1]!, p[2] ?? "auto", p[3] ?? "auto"])))(splitTop(v, "/")),
    },
    write: (s) =>
      Object.fromEntries(
        ["column", "row"].flatMap((axis) => {
          const [a, b] = [s[`grid-${axis}-start`], s[`grid-${axis}-end`]];
          return a || b ? [[`grid-${axis}`, b && b !== "auto" ? `${a ?? "auto"} / ${b}` : a!]] : [];
        }),
      ),
  },
  {
    longs: CORNER_SHAPE,
    shorts: { "corner-shape": (v) => zip(CORNER_SHAPE, four(v)) },
    write: (s) => (CORNER_SHAPE.every((k) => s[k]) ? { "corner-shape": shortFour(CORNER_SHAPE.map((k) => s[k]!)) } : s),
  },
  {
    longs: ["background-color", "background-image", "background-position", "background-size", "background-repeat", "background-attachment", "background-origin", "background-clip"],
    shorts: { background: readBackground },
  },
  { longs: ["font-style", "font-weight", "font-size", "line-height", "font-family"], shorts: { font: readFont } },
  {
    longs: ["flex-direction", "flex-wrap"],
    shorts: { "flex-flow": (v) => Object.fromEntries(splitTop(v.toLowerCase(), " ").map((b) => [/wrap/.test(b) ? "flex-wrap" : "flex-direction", b])) },
  },
  {
    longs: ["flex-grow", "flex-shrink", "flex-basis"],
    shorts: { flex: (v) => zip(["flex-grow", "flex-shrink", "flex-basis"], readFlex(v)) },
    write: (s) => {
      const [g, k, b] = [s["flex-grow"], s["flex-shrink"], s["flex-basis"]];
      if (!g || !k || !b) return s;
      return { flex: k === "1" && b === "0%" ? g : g === "0" && k === "0" && b === "auto" ? "none" : `${g} ${k} ${b}` };
    },
  },
  {
    longs: ["text-decoration-line", "text-decoration-color", "text-decoration-style", "text-decoration-thickness"],
    shorts: {
      "text-decoration": (v) => {
        const out: Styles = {};
        const lines: string[] = [];
        for (const b of splitTop(v, " ")) {
          const l = b.toLowerCase();
          if (/^(none|underline|overline|line-through)$/.test(l)) lines.push(l);
          else if (/^(solid|double|dotted|dashed|wavy)$/.test(l)) out["text-decoration-style"] = l;
          else if (parseLen(l) || l === "from-font") out["text-decoration-thickness"] = b;
          else out["text-decoration-color"] = b;
        }
        return { ...(lines.length ? { "text-decoration-line": lines.join(" ") } : {}), ...out };
      },
    },
    write: (s) => (Object.keys(s).length === 1 && s["text-decoration-line"] ? { "text-decoration": s["text-decoration-line"] } : s),
  },
];
const SHORT = new Map<string, (v: string) => Styles>(FAMILIES.flatMap((f) => Object.entries(f.shorts)));
const FAMILY = new Map<string, Family>(FAMILIES.flatMap((f) => [...f.longs, ...Object.keys(f.shorts)].map((k) => [k, f] as const)));

const expanded = new WeakMap<Styles, Styles>();
/** A style with every shorthand said as its parts, the later of two winning as in CSS. Kept per style: styles are never changed in place. */
export function longhands(style: Styles): Styles {
  const kept = expanded.get(style);
  if (kept) return kept;
  const out: Styles = {};
  for (const [k, v] of Object.entries(style)) {
    const read = SHORT.get(k);
    if (read) Object.assign(out, read(v));
    else out[k] = v;
  }
  expanded.set(style, out);
  return out;
}
/**
 * Longhands to set (or, with null or "", to clear) on a style, as the patch setStyle takes. A shorthand in the way is taken
 * apart, and put together again when its parts can be said as one: `padding: 0 15px`, never both a shorthand and a side.
 */
export function patchFor(style: Styles, change: Patch): Patch {
  const patch: Patch = {};
  const done = new Set<Family>();
  const now = longhands(style);
  for (const [key, value] of Object.entries(change)) {
    const fam = FAMILY.get(key);
    if (!fam) {
      if ((value || undefined) !== style[key]) patch[key] = value || null;
      continue;
    }
    if (done.has(fam)) continue;
    done.add(fam);
    const next: Styles = {};
    for (const k of fam.longs) {
      const v = k in change ? change[k] : now[k];
      if (v) next[k] = v;
    }
    const said = fam.write ? fam.write(next) : next;
    const had = [...Object.keys(fam.shorts), ...fam.longs].filter((k) => k in style);
    if (had.length === Object.keys(said).length && had.every((k) => said[k] === style[k])) continue;
    // Clearing one of a family can clear or take apart the others (patchStyle), so what is kept is said again after it, in full.
    for (const k of had) if (!(k in said)) patch[k] = null;
    Object.assign(patch, said);
  }
  return patch;
}

// ── Size ──

export type Flow = "column" | "row" | "grid" | "free";
export function flowOf(display: string, direction: string): Flow {
  if (display.includes("flex")) return direction.startsWith("column") ? "column" : "row";
  return display.includes("grid") ? "grid" : "free";
}
export type Axis = "width" | "height";
const isMain = (axis: Axis, parent: Flow) => (axis === "width" ? parent === "row" : parent === "column");
/** How wide or high an element says it is: filling its parent, hugging what is in it, or a size of its own; null when it says nothing. */
export function readSize(s: Styles, axis: Axis, parent: Flow): "fill" | "hug" | (string & {}) | null {
  const v = s[axis]?.toLowerCase();
  if (isMain(axis, parent) && Number(s["flex-grow"] ?? 0) > 0) return "fill";
  if (!v) return !isMain(axis, parent) && (parent === "row" || parent === "column") && s["align-self"] === "stretch" ? "fill" : null;
  if (v === "100%" || v === "stretch" || v === "-webkit-fill-available") return "fill";
  return /^(fit|max|min)-content$/.test(v) ? "hug" : s[axis]!;
}
/** The longhands that make it so. */
export function sizeChange(s: Styles, axis: Axis, parent: Flow, to: string): Patch {
  const main = isMain(axis, parent);
  const least = `min-${axis}`;
  // What filling had set is taken back, whichever way it was filling.
  const undo: Patch = {
    ...(main && s["flex-grow"] ? { "flex-grow": null, "flex-shrink": null, "flex-basis": null } : {}),
    ...(main && s["flex-grow"] && s[least] === "0" ? { [least]: null } : {}),
    ...(!main && s["align-self"] === "stretch" ? { "align-self": null } : {}),
  };
  if (!to) return { ...undo, [axis]: null };
  if (to === "hug") return { ...undo, [axis]: "fit-content" };
  if (to !== "fill") return { ...undo, [axis]: to };
  // A row's children share its width by growing; without a least width of 0 a long word would push past the edge.
  if (main) return { "flex-grow": "1", "flex-shrink": "1", "flex-basis": "0%", [axis]: null, ...(axis === "width" && !s[least] ? { [least]: "0" } : {}) };
  return { ...undo, [axis]: "100%" };
}

/** `grid-template-columns` as how many equal ones, when they are. */
export function readColumns(v: string): number | null {
  const same = /^repeat\(\s*(\d+)\s*,\s*(?:1fr|minmax\(\s*0(?:px)?\s*,\s*1fr\s*\))\s*\)$/i.exec(v.trim());
  if (same) return Number(same[1]);
  const parts = splitTop(v, " ");
  if (!parts.length || v === "none") return null;
  // What the board measured: sizes in pixels that came out the same.
  const px = parts.map((p) => parseLen(p));
  return px.every((p) => p && (p.unit === "px" || p.unit === "fr") && p.unit === px[0]!.unit && Math.abs(p.n - px[0]!.n) < 1) ? parts.length : null;
}
export const writeColumns = (n: number): string => `repeat(${clamp(Math.round(n), 1, 24)}, minmax(0, 1fr))`;

// ── Several at once ──

/** One value for what several hold, or that they differ. */
export function shared<T>(values: readonly T[]): { value: T | undefined; mixed: boolean } {
  const mixed = values.some((v) => v !== values[0]);
  return { value: mixed ? undefined : values[0], mixed };
}
export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom";
/** How far each moves to line up with the others' outer edge or middle, or with those of `within`. Those already there are left out. */
export function alignBoxes(boxes: readonly Box[], to: AlignTo, within?: Box | null): Map<string, { dx: number; dy: number }> {
  const across = to === "left" || to === "center" || to === "right";
  const [p, s] = across ? (["x", "w"] as const) : (["y", "h"] as const);
  const edges = within ? [within] : boxes;
  const lo = Math.min(...edges.map((b) => b[p]));
  const hi = Math.max(...edges.map((b) => b[p] + b[s]));
  const out = new Map<string, { dx: number; dy: number }>();
  for (const b of boxes) {
    const at = to === "left" || to === "top" ? lo : to === "right" || to === "bottom" ? hi - b[s] : (lo + hi - b[s]) / 2;
    const d = Math.round((at - b[p]) * 100) / 100;
    if (Math.abs(d) > 0.01) out.set(b.id, across ? { dx: d, dy: 0 } : { dx: 0, dy: d });
  }
  return out;
}
/** Equal gaps between three or more, the outer two staying where they are. */
export function spreadBoxes(boxes: readonly Box[], axis: "x" | "y"): Map<string, { dx: number; dy: number }> {
  const s = axis === "x" ? "w" : "h";
  const list = [...boxes].sort((a, b) => a[axis] + a[s] / 2 - (b[axis] + b[s] / 2));
  const out = new Map<string, { dx: number; dy: number }>();
  if (list.length < 3) return out;
  const first = list[0]!;
  const last = list.at(-1)!;
  const gap = (last[axis] + last[s] - first[axis] - list.reduce((n, b) => n + b[s], 0)) / (list.length - 1);
  let at = first[axis];
  for (const b of list) {
    const d = Math.round((at - b[axis]) * 100) / 100;
    if (Math.abs(d) > 0.01) out.set(b.id, axis === "x" ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    at += b[s] + gap;
  }
  return out;
}
const PX = (n: number): string => writeLen({ n: Math.round(n * 100) / 100, unit: "px" });
/** An edge in pixels: as the style says it, else as it came out. */
const edge = (v: string | undefined, came: string | undefined): number => ((l) => (l && (l.unit === "px" || l.n === 0) ? l.n : (parseLen(came ?? "")?.n ?? 0)))(parseLen(v ?? ""));
const HALF = /^calc\(\s*50%\s*([+-])\s*([\d.]+)px\s*\)$/;
/** How big what it is placed in is, from the edges and the size it came out with. */
const around = (css: Styles, axis: "x" | "y"): number => (axis === "x" ? ["left", "width", "right"] : ["top", "height", "bottom"]).reduce((n, k) => n + (parseLen(css[k] ?? "")?.n ?? NaN), 0);
export const isPlaced = (position: string | undefined): boolean => /^(absolute|fixed)$/.test(position ?? "");
/**
 * Moves an element by this much and nothing around it. One placed freely moves by the edge it is held to, in the way it is held; one in
 * the flow keeps its place there and is drawn that far from it.
 */
export function shiftChange(s: Styles, css: Styles, d: { dx: number; dy: number }): Patch {
  const position = s.position ?? css.position ?? "static";
  const out: Patch = position === "static" ? { position: "relative" } : {};
  const one = (near: "left" | "top", far: "right" | "bottom", by: number) => {
    if (!by) return;
    const [n, f] = [s[near] === "auto" ? undefined : s[near], s[far] === "auto" ? undefined : s[far]];
    if (!n && f) return void (out[far] = PX(edge(f, css[far]) - by));
    const half = HALF.exec(n ?? "");
    const whole = around(css, near === "left" ? "x" : "y");
    if (half || n === "50%") {
      const k = Math.round(((half ? Number(`${half[1]}${half[2]}`) : 0) + by) * 100) / 100;
      out[near] = k ? `calc(50% ${k < 0 ? "-" : "+"} ${num(Math.abs(k), 2)}px)` : "50%";
    } else if (n?.endsWith("%") && whole > 0) out[near] = `${num(parseFloat(n) + (by / whole) * 100)}%`;
    else out[near] = PX(edge(n, css[near]) + by);
    // Held at both edges, it would stretch instead of moving.
    if (n && f) out[far] = PX(edge(f, css[far]) - by);
  };
  one("left", "right", d.dx);
  one("top", "bottom", d.dy);
  return Object.keys(out).length === 1 && out.position ? {} : out;
}
/**
 * Where an element is in what holds it, from what the board measured last and what was changed since: a field held down asks many
 * times before the board answers once.
 */
export function spotNow(s: Styles, m: { x: number; y: number; css: Styles }, parent: { x: number; y: number }): { x: number; y: number } {
  const one = (at: number, near: "left" | "top", far: "right" | "bottom") => {
    const was = (k: string) => parseLen(m.css[k] ?? "")?.n ?? 0;
    const px = (k: string) => ((l) => (l && (l.unit === "px" || l.n === 0) ? l.n : null))(parseLen(s[k] ?? ""));
    const [n, f] = [px(near), px(far)];
    return Math.round((at + (n !== null ? n - was(near) : f !== null && !s[near] ? was(far) - f : 0)) * 100) / 100;
  };
  return { x: one(m.x - parent.x, "left", "right"), y: one(m.y - parent.y, "top", "bottom") };
}

/** What an element placed freely keeps as the thing around it changes size. */
export type Pin = "start" | "end" | "both" | "middle" | "scale";
const EDGES = { width: ["left", "right"], height: ["top", "bottom"] } as const;
export function readPin(s: Styles, axis: Axis): Pin {
  const [near, far] = EDGES[axis].map((k) => (s[k] && s[k] !== "auto" ? s[k]! : ""));
  if (near && far) return "both";
  if (far) return "end";
  return near === "50%" || HALF.test(near!) ? "middle" : near!.endsWith("%") ? "scale" : "start";
}
/** The longhands that hold it so, where it stands now and as big as it is. null when the board hasn't said where that is. */
export function pinChange(s: Styles, css: Styles, axis: Axis, to: Pin): Patch | null {
  const [near, far] = EDGES[axis];
  const [a, w, b] = [near, axis, far].map((k) => parseLen(css[k] ?? "")?.n ?? NaN) as [number, number, number];
  const whole = a + w + b;
  if (!(whole > 0)) return null;
  const own = readPin(s, axis);
  // What had no size of its own, or one in proportion, keeps the one it has.
  const size: Patch = own === "both" || own === "scale" ? { [axis]: PX(w) } : {};
  if (to === "start") return { ...size, [near]: PX(a), [far]: null };
  if (to === "end") return { ...size, [near]: null, [far]: PX(b) };
  if (to === "both") return { [near]: PX(a), [far]: PX(b), [axis]: null };
  if (to === "scale") return { [near]: `${num((a / whole) * 100)}%`, [far]: null, [axis]: `${num((w / whole) * 100)}%` };
  const k = Math.round((a - whole / 2) * 100) / 100;
  return { ...size, [near]: k ? `calc(50% ${k < 0 ? "-" : "+"} ${num(Math.abs(k), 2)}px)` : "50%", [far]: null };
}

// ── States ──

const CHANGES: readonly [RegExp, string][] = [
  [/^background(-color)?$/, "Colour"],
  [/^background-image$/, "Fill"],
  [/^color$/, "Text"],
  [/^border.*radius$/, "Corners"],
  [/^border/, "Border"],
  [/^outline/, "Outline"],
  [/^box-shadow$/, "Shadow"],
  [/^opacity$/, "Opacity"],
  [/^(translate|transform|top|right|bottom|left|margin)/, "Position"],
  [/^(scale|width|height|min-|max-|flex)/, "Size"],
  [/^rotate$/, "Turn"],
  [/^(filter|backdrop-filter)$/, "Filters"],
  [/^mix-blend-mode$/, "Blend"],
  [/^(padding|gap|row-gap|column-gap)/, "Space"],
  [/^(font|line-height|letter-spacing|text-)/, "Type"],
  [/^(display|flex-direction|align|justify|grid|place)/, "Layout"],
  [/^cursor$/, "Pointer"],
];
/** What a set of styles changes, in a word or two each: "Colour, Shadow". */
export function changesOf(style: Styles | undefined): string[] {
  const out = new Set<string>();
  for (const k of Object.keys(style ?? {})) out.add(CHANGES.find(([re]) => re.test(k))?.[1] ?? k.replace(/^-+/, "").replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()));
  return [...out];
}
const NAMES: Record<string, string> = {
  "background-color": "Colour", "background-image": "Fill", color: "Text", "box-shadow": "Shadow", "backdrop-filter": "Filters behind", filter: "Filters", "mix-blend-mode": "Blend", "text-shadow": "Text shadow", "outline-offset": "Outline gap", "-webkit-text-stroke-width": "Text line", "-webkit-text-stroke-color": "Text line colour", "text-wrap": "Wrapping", "font-size": "Letter size", "font-weight": "Weight", "font-family": "Font", "font-style": "Slant",
  "letter-spacing": "Letters", "text-transform": "Capitals", "text-align": "Text align", "text-decoration-line": "Lines", "z-index": "Layer", translate: "Moved", rotate: "Turned", scale: "Size", "row-gap": "Between", "column-gap": "Between", fill: "Inside", stroke: "Line",
};
const GROUPS: readonly [RegExp, string][] = [[/^padding-/, "Padding"], [/^margin-/, "Around"], [/^border-.*-radius$/, "Radius"], [/^border-.*-width$/, "Border width"], [/^border-.*-style$/, "Border line"], [/^border-.*-color$/, "Border colour"], [/^outline-(width|style|color)$/, "Outline"], [/^background-(size|position|repeat|attachment|origin|clip|blend-mode)$/, "Picture fit"], [/^overflow-/, "Cut off"], [/^flex-(grow|shrink|basis)$/, "Fill"]];
/** What a longhand is called in the panel: its sides and corners go by one name. */
export const nameOf = (p: string): string => NAMES[p] ?? GROUPS.find(([re]) => re.test(p))?.[1] ?? p.replace(/^-+/, "").replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
/** Only what a browser can really disable: `:disabled` never matches anything else. */
export const canDisable = (n: DNode): boolean => /^(button|input|select|textarea|fieldset|optgroup|option)$/.test(n.tag);
export const statesFor = (nodes: readonly DNode[]): StateName[] => (nodes.length && nodes.every(canDisable) ? ["hover", "pressed", "focus", "disabled"] : ["hover", "pressed", "focus"]);

// ── A design's own colours ──

/** The colours a design uses, the most used first, each said the way it is written in the design. */
export function colorsIn(roots: readonly DNode[], book: TokenBook, max = 60): { value: string; label: string; hex: string; count: number }[] {
  const seen = new Map<string, { value: string; label: string; hex: string; count: number }>();
  const add = (v: string | undefined) => {
    if (!v || v.length > 200) return;
    const c = readColor(v, book);
    if (!c || c.a === 0) return;
    const token = tokenOfColor(v);
    const hex = toHex(c);
    const key = token ? v : hex;
    const was = seen.get(key);
    if (was) was.count++;
    else seen.set(key, { value: token ? v : hex, label: token ? `${tokenLabel(token.name)}${token.part ? ` ${token.part}` : ""}` : showColor(v, book).text, hex, count: 1 });
  };
  const from = (st: Styles) => {
    const s = longhands(st);
    add(s["background-color"]);
    add(s["color"]);
    add(s["border-top-color"]);
    if (s["border-bottom-color"] !== s["border-top-color"]) add(s["border-bottom-color"]);
    add(s["fill"]);
    add(s["stroke"]);
    if (s["background-image"]) for (const g of splitTop(s["background-image"], ",")) for (const stop of readBlend(g)?.stops ?? []) add(stop.color);
  };
  const visit = (n: DNode) => {
    from(n.style);
    for (const st of Object.values(n.states ?? {})) if (st) from(st);
    if (n.fx) add(n.fx.color), add(n.fx.color2);
    add(n.attrs.fill);
    add(n.attrs.stroke);
    for (const c of n.children) visit(c);
  };
  for (const r of roots) visit(r);
  return [...seen.values()].sort((a, b) => b.count - a.count).slice(0, max);
}

/** Styles a colour can be in. */
const HOLDS_COLOR = /^(color|background(-color|-image)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|box-shadow|text-shadow|filter|backdrop-filter|fill|stroke|text-decoration(-color)?|caret-color|accent-color|column-rule(-color)?|-webkit-text-(stroke|fill)(-color)?|(stop|flood|lighting)-color|--[\w-]+)$/;
const COLOR_FN = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|var)$/i;
/** A value with each colour in it through `fn`, in the order they are written; what is no colour is left letter for letter. */
export function mapColors(value: string, book: TokenBook, fn: (color: string, i: number) => string): string {
  let out = "";
  let count = 0;
  for (let i = 0; i < value.length; ) {
    const rest = value.slice(i);
    const plain = /^(#[0-9a-f]{3,8}(?![\w-])|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[+-]?[\d.]+[a-z%]*|-{0,2}[a-z_][\w-]*)/i.exec(rest)?.[0];
    if (!plain) {
      out += value[i++];
      continue;
    }
    let word = plain;
    if (/^[a-z-]/i.test(plain) && value[i + plain.length] === "(") {
      let open = 0;
      let j = i + plain.length;
      for (; j < value.length; j++) if (value[j] === "(") open++;
        else if (value[j] === ")" && !--open) break;
      const whole = value.slice(i, j + 1);
      if (COLOR_FN.test(plain) || /^(-webkit-)?(url|image|image-set)$/i.test(plain)) word = whole;
      else {
        // A gradient or a mask: its own colours are inside.
        out += `${plain}(`;
        i += plain.length + 1;
        continue;
      }
    }
    i += word.length;
    const c = /^["'\d.+]/.test(word) || /^(transparent|currentcolor)$/i.test(word) ? null : readColor(word, book);
    out += c ? fn(word, count++) : word;
  }
  return out;
}
/** What makes two colours the same one: a token by its name, any other by what it looks like. */
export const colorKey = (v: string, book: TokenBook): string => (tokenOfColor(v) ? v.trim() : toHex(readColor(v, book)!));
export interface UsedColor {
  key: string;
  value: string;
  count: number;
  /** By element: which of its colours, in the order they are written. */
  places: Map<string, Set<number>>;
}
/** Where one element holds colours: a style, one of a state's, what is turned off, its moving fill, a drawing's own. */
function eachColor(n: DNode, book: TokenBook, fn: (color: string) => string | null): DNode {
  let out = n;
  const through = (v: string) => mapColors(v, book, (c) => fn(c) ?? c);
  const styles = <T extends Styles>(s: T): T => {
    let next = s;
    for (const [k, v] of Object.entries(s)) {
      if (!HOLDS_COLOR.test(k)) continue;
      const to = through(v);
      if (to !== v) next = { ...next, [k]: to };
    }
    return next;
  };
  const style = styles(n.style);
  if (style !== n.style) out = { ...out, style };
  for (const [name, st] of Object.entries(n.states ?? {}) as [StateName, Styles][]) {
    const to = styles(st);
    if (to !== st) out = { ...out, states: { ...out.states, [name]: to } };
  }
  for (const [prop, list] of Object.entries(n.off ?? {}) as ["background", { at: number; value: string }[]][]) {
    const to = list.map((x) => ((value) => (value === x.value ? x : { ...x, value }))(through(x.value)));
    if (to.some((x, i) => x !== list[i])) out = { ...out, off: { ...out.off, [prop]: to } };
  }
  if (n.fx) {
    const [color, color2] = [through(n.fx.color), n.fx.color2 && through(n.fx.color2)];
    if (color !== n.fx.color || color2 !== n.fx.color2) out = { ...out, fx: { ...n.fx, color, ...(color2 ? { color2 } : {}) } };
  }
  for (const k of ["fill", "stroke", "stop-color"]) {
    const had = n.attrs[k];
    if (!had) continue;
    const to = through(had);
    if (to !== had) out = { ...out, attrs: { ...out.attrs, [k]: to } };
  }
  return out;
}
/** One element's own colours that show, each with its place, read once for as long as it is the same one. */
const madeOf = new WeakMap<DNode, { book: TokenBook; list: [key: string, value: string, at: number][] }>();
function colorsOf(n: DNode, book: TokenBook): [string, string, number][] {
  const kept = madeOf.get(n);
  if (kept?.book === book) return kept.list;
  const list: [string, string, number][] = [];
  let i = 0;
  eachColor(n, book, (c) => {
    if ((readColor(c, book)?.a ?? 0) > 0) list.push([colorKey(c, book), c, i]);
    i++;
    return null;
  });
  madeOf.set(n, { book, list });
  return list;
}
/** Every colour in these and what is in them, the most used first, each with where it is. */
export function usedColors(roots: readonly DNode[], book: TokenBook): UsedColor[] {
  const seen = new Map<string, UsedColor>();
  const visit = (n: DNode) => {
    for (const [key, value, at] of colorsOf(n, book)) {
      let one = seen.get(key);
      if (!one) seen.set(key, (one = { key, value: tokenOfColor(value) ? value : key, count: 0, places: new Map() }));
      one.count++;
      const mine = one.places.get(n.id);
      if (mine) mine.add(at);
      else one.places.set(n.id, new Set([at]));
    }
    for (const c of n.children) visit(c);
  };
  for (const r of roots) visit(r);
  return [...seen.values()].sort((a, b) => b.count - a.count);
}
/** The colour at one of an element's places, as it is now. */
export function colorThere(n: DNode, at: number, book: TokenBook): string {
  let i = 0;
  let found = "";
  eachColor(n, book, (c) => {
    if (i++ === at) found = c;
    return null;
  });
  return found;
}
/** The colours at these places as another one: a colour dragged over one that was there already takes only its own along. */
export const recolor = (n: DNode, at: ReadonlySet<number>, to: string, book: TokenBook): DNode => ((i) => eachColor(n, book, () => (at.has(i++) ? to : null)))(0);

// ── Type ──

export const WEIGHTS: readonly { value: string; label: string }[] = [
  { value: "300", label: "Light" },
  { value: "400", label: "Regular" },
  { value: "500", label: "Medium" },
  { value: "600", label: "Semibold" },
  { value: "700", label: "Bold" },
  { value: "800", label: "Extra bold" },
];
export const weightOf = (v: string): string => (v === "normal" ? "400" : v === "bold" ? "700" : v);
/** The first family in a list, without its quotes: what a person calls the font. */
export function fontLabel(v: string, book: TokenBook): string {
  const token = readVar(v);
  const first = splitTop(resolveVars(v, book) ?? "", ",")[0]?.replace(/^["']|["']$/g, "") ?? "";
  const plain: Record<string, string> = { "system-ui": "System", "-apple-system": "System", blinkmacsystemfont: "System", "ui-sans-serif": "System", "sans-serif": "Sans serif", serif: "Serif", "ui-serif": "Serif", monospace: "Mono", "ui-monospace": "Mono" };
  return plain[first.toLowerCase()] ?? (first || (token ? tokenLabel(token.name) : v));
}
