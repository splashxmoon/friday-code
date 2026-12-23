/**
 * What the effects of the right panel come to as CSS, and how they are read back out of it: shadows by the light that throws them,
 * glass, grain and texture drawn by a small SVG in a background, a blur that fades, and effects kept as a style. No DOM in here.
 */
import type { DesignDoc, DesignToken, DNode, StackItem, StackProp } from "../../design-model.js";
import { cssList } from "../../design-stack.js";
import { num, readColor, readFilter, readShadow, tokenOfColor, type Rgba, type Shadow, type Styles, type TokenBook } from "./inspect-values.js";

const tidy = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places || 0;
const rad = (deg: number) => (deg * Math.PI) / 180;

// ── Shadows ──

/** Ready-made ones beside the four sizes; a layered one is several. */
export const SHADOW_KINDS: readonly { value: string; label: string; layers: readonly string[] }[] = [
  { value: "soft", label: "Soft", layers: ["0 8px 24px rgb(0 0 0 / 0.12)"] },
  { value: "close", label: "Close", layers: ["0 1px 2px rgb(0 0 0 / 0.24)"] },
  { value: "far", label: "Far", layers: ["0 28px 48px -16px rgb(0 0 0 / 0.32)"] },
  { value: "layered", label: "Layered", layers: ["0 1px 2px rgb(0 0 0 / 0.08)", "0 4px 8px rgb(0 0 0 / 0.08)", "0 16px 32px rgb(0 0 0 / 0.08)"] },
  { value: "glow", label: "Glow", layers: ["0 0 24px 4px rgb(59 130 246 / 0.5)"] },
];
export const INNER = "inset 0 2px 4px rgb(0 0 0 / 0.2)";
/** Where the light is, in degrees from the top and round to the right, and how far off the shadow falls. */
export const lightOf = (s: Pick<Shadow, "x" | "y">): { angle: number; far: number } => ({ angle: (Math.round((Math.atan2(-s.x, s.y) * 180) / Math.PI) + 360) % 360, far: tidy(Math.hypot(s.x, s.y)) });
export const fallOf = (angle: number, far: number): { x: number; y: number } => ({ x: tidy(-Math.sin(rad(angle)) * far, 2), y: tidy(Math.cos(rad(angle)) * far, 2) });
/** A colour let through more or less, a token still by its name. */
export function seeThrough(color: string, percent: number, book: TokenBook): string {
  const token = tokenOfColor(color);
  if (token) return percent >= 100 ? `var(${token.name})` : `color-mix(in srgb, var(${token.name}) ${num(percent, 0)}%, transparent)`;
  if (/^currentcolor$/i.test(color)) return percent >= 100 ? color : `color-mix(in srgb, currentColor ${num(percent, 0)}%, transparent)`;
  const c = readColor(color, book);
  return c ? rgba({ ...c, a: percent / 100 }) : color;
}
const rgba = (c: Rgba) => `rgb(${Math.round(c.r)} ${Math.round(c.g)} ${Math.round(c.b)}${c.a < 1 ? ` / ${num(c.a, 2)}` : ""})`;

// ── Glass ──

/** Percent, but for the angle and the pixels of the frost and the depth. */
export interface Glass {
  frost: number;
  angle: number;
  light: number;
  edge: number;
  depth: number;
}
export const GLASS: Glass = { frost: 12, angle: 330, light: 50, edge: 25, depth: 8 };
export const GLASS_TINT = "rgb(255 255 255 / 0.2)";
const white = (percent: number) => `rgb(255 255 255 / ${num(percent / 100, 2)})`;
const SATURATE = "saturate(180%)";
/** What is behind it, blurred and livelier; and its shadows: a fine bright edge, light on the side it comes from, shade across from it. */
export function writeGlass(g: Glass): { behind: string[]; shadows: string[] } {
  const { x, y } = fallOf(g.angle, Math.max(1, g.depth / 2));
  const at = (sign: 1 | -1) => `${px(x * sign)} ${px(y * sign)} ${px(g.depth)}`;
  return { behind: [`blur(${px(g.frost) === "0" ? "0px" : px(g.frost)})`, SATURATE], shadows: [`inset 0 0 0 1px ${white(g.edge)}`, `inset ${at(1)} ${white(g.light)}`, `inset ${at(-1)} rgb(0 0 0 / ${num(g.light / 400, 3)})`] };
}
const px = (n: number) => (n ? `${num(n, 2)}px` : "0");
/** Where glass is in an element's shadows and in what it does to what is behind it; null when it isn't glass. */
export function glassIn(shadows: readonly StackItem[], behind: readonly StackItem[], book: TokenBook): { glass: Glass; shadow: number; behind: number; off: boolean } | null {
  const b = behind.findIndex((x, i) => readFilter(x.value)?.fn === "blur" && behind[i + 1]?.value.replace(/\s/g, "") === SATURATE);
  if (b < 0) return null;
  for (let i = 0; i + 2 < shadows.length; i++) {
    const [edge, light, shade] = shadows.slice(i, i + 3).map((s) => readShadow(s.value, book)) as [Shadow | null, Shadow | null, Shadow | null];
    if (!edge?.inset || !light?.inset || !shade?.inset || edge.x || edge.y || edge.blur || edge.spread !== 1 || light.x !== (-shade.x || 0) || light.y !== (-shade.y || 0)) continue;
    const [e, l] = [readColor(edge.color, book), readColor(light.color, book)];
    if (!e || !l || Math.min(e.r, e.g, e.b, l.r, l.g, l.b) < 255) continue;
    return { glass: { frost: readFilter(behind[b]!.value)!.n, angle: lightOf(light).angle, light: Math.round(l.a * 100), edge: Math.round(e.a * 100), depth: light.blur }, shadow: i, behind: b, off: !!behind[b]!.off };
  }
  return null;
}
/** The two lists with the glass in them changed, or put in front of what is there. null takes it out. */
export function withGlass(list: readonly StackItem[], at: number, parts: readonly string[] | null, off?: boolean): StackItem[] {
  const had = at < 0 ? 0 : parts?.length ?? (list[at]!.value.startsWith("inset") ? 3 : 2);
  const put = (parts ?? []).map((value) => ({ value, ...(off ? { off: true as const } : {}) }));
  return at < 0 ? [...put, ...list] : [...list.slice(0, at), ...put, ...list.slice(at + had)];
}

// ── Noise and texture ──

export interface Noise {
  kind: "one" | "two" | "many";
  /** Pixels a grain is across. */
  size: number;
  /** How much of it there is, 0 to 100, and how much each lets through. */
  density: number;
  opacity: number;
  color: string;
  color2: string;
}
export interface Texture {
  kind: "texture";
  size: number;
  rough: number;
  opacity: number;
}
export type Grain = Noise | Texture;
export const NOISE: Noise = { kind: "one", size: 1.2, density: 45, opacity: 25, color: "#000000", color2: "#ffffff" };
export const TEXTURE: Texture = { kind: "texture", size: 6, rough: 40, opacity: 35 };
const MARK = "data:image/svg+xml,%3Csvg%20data-grain=";
export const isGrain = (value: string): boolean => value.includes(MARK);
const esc = (s: string) => encodeURIComponent(s).replace(/%3D/g, "=").replace(/%2F/g, "/").replace(/[()'!*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hexOf = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : "#000000");
const channels = (hex: string) => [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255, 3)).join(" ");
/** A picture that repeats without a seam, drawn by the browser itself: a few hundred letters of CSS and nothing to fetch. */
export function writeGrain(g: Grain): string {
  const said = g.kind === "texture" ? [g.kind, g.size, g.rough, g.opacity] : [g.kind, g.size, g.density, g.opacity, hexOf(g.color).slice(1), hexOf(g.color2).slice(1)];
  const side = Math.min(600, Math.max(180, Math.round(g.size * 40)));
  const often = num(0.9 / Math.max(0.5, g.size), 4);
  const turbulence = (octaves: number) => `<feTurbulence type="fractalNoise" baseFrequency="${often}" numOctaves="${octaves}" stitchTiles="stitch"/>`;
  const matrix = (rows: string) => `<feColorMatrix values="${rows}"/>`;
  const filter = (id: string, inside: string) => `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">${inside}</filter>`;
  const rect = (id: string) => `<rect width="100%" height="100%" filter="url(#${id})" opacity="${num(g.opacity / 100, 2)}"/>`;
  let body: string;
  if (g.kind === "texture") {
    // Lit from one side: what faces the light is brighter than flat and the rest darker, each let through by how much.
    const lit = `${turbulence(4)}<feDiffuseLighting lighting-color="#fff" surfaceScale="${num(g.rough / 12, 2)}"><feDistantLight azimuth="225" elevation="55"/></feDiffuseLighting>`;
    body = filter("a", lit + matrix("0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -3 0 0 0 2.45")) + filter("b", lit + matrix("0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 3 0 0 0 -2.45")) + rect("a") + rect("b");
  } else {
    // A grain is where the noise is over a line; the line is lower the more there is to be of it.
    const line = 0.72 - (g.density / 100) * 0.44;
    const ink = (hex: string, from: string) => matrix(`${channels(hex).split(" ").map((c) => `0 0 0 0 ${c}`).join(" ")} ${from} ${num(-14 * line, 2)}`);
    if (g.kind === "many") body = filter("a", turbulence(2) + matrix(`3 0 0 0 -1 0 3 0 0 -1 0 0 3 0 -1 0 0 0 14 ${num(-14 * line, 2)}`)) + rect("a");
    else body = filter("a", turbulence(2) + ink(hexOf(g.color), "14 0 0 0")) + (g.kind === "two" ? filter("b", turbulence(2) + ink(hexOf(g.color2), "0 14 0 0")) : "") + rect("a") + (g.kind === "two" ? rect("b") : "");
  }
  return `url("${MARK}${esc(`"${said.join(" ")}" xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">${body}</svg>`)}")`;
}
export function readGrain(value: string): Grain | null {
  const at = value.indexOf(MARK);
  if (at < 0) return null;
  const said = /^(?:%22|")([\w.]+(?:(?:%20| )[\w.]+)*)(?:%22|")/.exec(value.slice(at + MARK.length))?.[1]?.split(/%20| /);
  if (!said) return null;
  const n = (i: number, or: number) => ((v) => (Number.isFinite(v) ? v : or))(Number(said[i]));
  if (said[0] === "texture") return { kind: "texture", size: n(1, TEXTURE.size), rough: n(2, TEXTURE.rough), opacity: n(3, TEXTURE.opacity) };
  if (said[0] !== "one" && said[0] !== "two" && said[0] !== "many") return null;
  return { kind: said[0], size: n(1, NOISE.size), density: n(2, NOISE.density), opacity: n(3, NOISE.opacity), color: `#${said[4] ?? "000000"}`, color2: `#${said[5] ?? "ffffff"}` };
}

// ── A blur that fades ──

/** Towards which side what is behind comes clear again. */
export const FADES = [
  { value: "none", label: "Even" },
  { value: "to top", label: "Clear at the top" },
  { value: "to bottom", label: "Clear at the foot" },
  { value: "to left", label: "Clear on the left" },
  { value: "to right", label: "Clear on the right" },
] as const;
export const fadeCss = (to: string): string | null => (to === "none" ? null : `linear-gradient(${to}, #000, transparent)`);
/** "none" for no mask, null for one that is another thing. */
export function readFade(mask: string | undefined): string | null {
  if (!mask || mask === "none") return "none";
  const said = /^linear-gradient\((to (?:top|bottom|left|right)),\s*(.+?),\s*transparent(?: 100%)?\)$/i.exec(mask.trim());
  return said && /^(#000(000)?|black|rgb\(0,? 0,? 0\))( 0%)?$/i.test(said[2]!) ? said[1]!.toLowerCase() : null;
}
/** An element laid over what is in a box, that blurs it more and more towards its foot. */
/** Its blur behind fades by its mask: Effects has the row for it, and no other section. */
export const fadesBehind = (n: DNode): boolean => !n.children.length && /blur\(/.test(n.style["backdrop-filter"] ?? "") && (readFade(n.style["mask-image"]) ?? "none") !== "none";
export const fadingBlur = (id: string): DNode => ({
  id,
  tag: "div",
  name: "Fading blur",
  attrs: { "aria-hidden": "true" },
  style: { position: "absolute", left: "0", right: "0", bottom: "0", height: "50%", "backdrop-filter": "blur(12px)", "mask-image": fadeCss("to top")!, "pointer-events": "none" },
  children: [],
});

// ── A style: effects kept by name ──

/** What of a look a style holds, and what is added to its name for each. */
export const STYLED: readonly { prop: "box-shadow" | "filter" | "backdrop-filter"; end: string; kind: DesignToken["kind"] }[] = [
  { prop: "box-shadow", end: "", kind: "shadow" },
  { prop: "filter", end: "-filter", kind: "other" },
  { prop: "backdrop-filter", end: "-behind", kind: "other" },
];
export interface EffectStyle {
  name: string;
  /** Its tokens, by the property each is for. */
  parts: Partial<Record<StackProp, DesignToken>>;
}
/** The design's own styles: its shadows, and what goes with each by name. A shadow of the project's stays the project's. */
export function stylesIn(tokens: readonly DesignToken[]): EffectStyle[] {
  const by = new Map(tokens.map((t) => [t.name, t]));
  const out = new Map<string, EffectStyle>();
  for (const t of tokens) {
    if (t.file) continue;
    const at = t.kind === "shadow" ? STYLED[0]! : STYLED.find((s) => s.end && t.name.endsWith(s.end) && /^[a-z-]+\(/.test(t.value));
    const name = at && (at.end ? t.name.slice(0, -at.end.length) : t.name);
    if (!at || !name || (at.end && by.get(name)?.file)) continue;
    const had = out.get(name) ?? { name, parts: {} };
    out.set(name, { name, parts: { ...had.parts, [at.prop]: t } });
  }
  return [...out.values()];
}
/** The style an element wears: every part the style has is on it by name. What the style has no say in may be there beside it. */
export const styleWorn = (style: Styles, all: readonly EffectStyle[]): EffectStyle | null => all.find((s) => STYLED.every(({ prop }) => ((t) => !t || style[prop]?.replace(/\s/g, "") === `var(${t.name})`)(s.parts[prop]))) ?? null;
/** A name nothing has yet. */
export function freshStyle(doc: Pick<DesignDoc, "tokens">, base = "effect"): string {
  const taken = (n: string) => STYLED.some((s) => doc.tokens.some((t) => t.name === `--${n}${s.end}`));
  let name = base;
  for (let i = 2; taken(name); i++) name = `${base}-${i}`;
  return `--${name}`;
}
export const layersIn = (value: string): string[] => cssList(value);
