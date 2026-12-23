/**
 * Type styles: the design's own named looks for type (font, weight, size, line height, spacing and capitals together). Each is a set of
 * the design's tokens under one name, as Tailwind names them: --text-title is its size, --text-title--line-height the line height that
 * goes with it. An element that has one says var(--…) for each, so a change to the style is on all of them at once, whatever code is
 * made has the style by its name, and a project that keeps its type this way has its styles here by itself.
 */
import { removeTokens, setToken } from "../../design-ops.js";
import { walk, type DesignDoc, type DesignToken, type TokenKind } from "../../design-model.js";
import { asRatio, isSlanted, LINE, sizeOf, SPACE } from "./inspect-type-values.js";
import { fontLabel, readVar, resolveVars, showLen, weightOf, type Patch, type Styles, type TokenBook } from "./inspect-values.js";
import { placeToken, readName } from "./left-tokens.js";

export const STYLE_PROPS = ["font-family", "font-weight", "font-size", "line-height", "letter-spacing", "text-transform", "font-style"] as const;
export type StyleProp = (typeof STYLE_PROPS)[number];
const KIND: Record<StyleProp, TokenKind> = { "font-family": "font", "font-weight": "weight", "font-size": "text", "line-height": "leading", "letter-spacing": "tracking", "text-transform": "other", "font-style": "other" };
const tokenOf = (name: string, prop: StyleProp) => (prop === "font-size" ? name : `${name}--${prop}`);

export interface TypeStyle {
  /** The token of its size, which is what it is known by: --text-title. */
  name: string;
  /** "Title". */
  label: string;
  /** The design's own; else the project's, which stays as it is there. */
  own: boolean;
  file?: string | undefined;
  /** What it says, as its tokens hold it. */
  parts: Partial<Record<StyleProp, string>>;
}
const labelOf = (name: string) => name.replace(/^--text-/, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
const kept = new WeakMap<readonly DesignToken[], { styles: TypeStyle[]; members: Set<string> }>();
function read(tokens: readonly DesignToken[]) {
  const had = kept.get(tokens);
  if (had) return had;
  const by = new Map(tokens.map((t) => [t.name, t]));
  const members = new Set<string>();
  const styles = tokens.flatMap((t): TypeStyle[] => {
    if (!/^--text-[\w-]*\w$/.test(t.name) || /\w--/.test(t.name.slice(7))) return [];
    const found = STYLE_PROPS.flatMap((p) => ((x) => (x ? [[p, x] as const] : []))(by.get(tokenOf(t.name, p))));
    // A size alone is only a size.
    if (found.length < 2) return [];
    for (const [, x] of found) members.add(x.name);
    return [{ name: t.name, label: labelOf(t.name), own: !!t.own, file: t.file, parts: Object.fromEntries(found.map(([p, x]) => [p, x.value])) }];
  });
  const out = { styles, members };
  kept.set(tokens, out);
  return out;
}
export const stylesIn = (tokens: readonly DesignToken[]): TypeStyle[] => read(tokens).styles;
/** Tokens that are a part of a style, which are listed with it and nowhere else. */
export const inStyle = (tokens: readonly DesignToken[], name: string): boolean => read(tokens).members.has(name);
export const styleNamed = (tokens: readonly DesignToken[], name: string): TypeStyle | undefined => stylesIn(tokens).find((s) => s.name === name);

// ── On an element ──

const says = (style: TypeStyle, prop: StyleProp) => `var(${tokenOf(style.name, prop)})`;
/** The style an element has: the one it takes most from. null when it takes from none. */
export function styleOn(now: Styles, styles: readonly TypeStyle[]): TypeStyle | null {
  let best: TypeStyle | null = null;
  let most = 0;
  for (const s of styles) {
    const n = STYLE_PROPS.filter((p) => s.parts[p] !== undefined && now[p] === says(s, p)).length;
    if (n > most) (best = s), (most = n);
  }
  return best;
}
/** Whether it says something else than its style does. */
export const strays = (now: Styles, style: TypeStyle): boolean => STYLE_PROPS.some((p) => style.parts[p] !== undefined && now[p] !== says(style, p));
export const putOn = (style: TypeStyle): Patch => Object.fromEntries(STYLE_PROPS.flatMap((p) => (style.parts[p] === undefined ? [] : [[p, says(style, p)]])));
/** Let go of: it says for itself what the style said. */
export const letGo = (now: Styles, style: TypeStyle): Patch => Object.fromEntries(STYLE_PROPS.flatMap((p) => (style.parts[p] !== undefined && now[p] === says(style, p) ? [[p, style.parts[p]!]] : [])));

/** What a style made of an element says: its own words where it has them, else how it came out. */
export function lookFrom(now: Styles, css: Styles, tokens: readonly DesignToken[], book: TokenBook): Record<StyleProp, string> {
  /** Another style's token by what it holds, so the new one stands by itself; any other token by its name. */
  const own = (p: StyleProp): string | undefined => {
    let v: string | undefined = now[p];
    for (let i = 0; v && i < 8; i++) {
      const name = readVar(v)?.name;
      if (!name || !inStyle(tokens, name)) break;
      v = book.by.get(name);
    }
    return v || undefined;
  };
  const size = own("font-size") ?? css["font-size"] ?? "16px";
  const px = sizeOf(size, css["font-size"], book);
  return {
    "font-family": own("font-family") ?? css["font-family"] ?? "Inter, sans-serif",
    "font-weight": own("font-weight") ?? weightOf(css["font-weight"] ?? "400"),
    "font-size": size,
    "line-height": own("line-height") ?? (css["line-height"] ? asRatio(css["line-height"], px, book) : "1.5"),
    "letter-spacing": own("letter-spacing") ?? SPACE.write(SPACE.at(css["letter-spacing"] ?? "", px, false, book)),
    "text-transform": own("text-transform") ?? css["text-transform"] ?? "none",
    "font-style": isSlanted(own("font-style") ?? css["font-style"] ?? "") ? "italic" : "normal",
  };
}

// ── The steps, each one edit ──

/** "Big title" is --text-big-title. null when nothing in it can be a name. */
export function styleName(typed: string): string | null {
  const n = readName(typed.trim().toLowerCase().replace(/^-*(text-)?/i, "").replace(/-{2,}/g, "-"));
  return n ? `--text-${n.slice(2, 60)}` : null;
}
/** Whether a name is somebody's already: a style's, or a token's that a style of that name would need. */
export const styleTaken = (tokens: readonly DesignToken[], name: string): boolean => tokens.some((t) => STYLE_PROPS.some((p) => t.name === tokenOf(name, p)));
export function freshStyle(tokens: readonly DesignToken[], label = "New style"): string {
  const stem = styleName(label)!;
  let name = stem;
  for (let i = 2; styleTaken(tokens, name); i++) name = `${stem}-${i}`;
  return name;
}
/** Adds a style, or refuses (the same design) when a part of it can't be a token. */
export function addStyle(doc: DesignDoc, name: string, look: Partial<Record<StyleProp, string>>): DesignDoc {
  if (styleTaken(doc.tokens, name)) return doc;
  let out = doc;
  for (const p of STYLE_PROPS) {
    const value = look[p];
    // Upright is what letters are: said only where it is not so.
    if (!value || (p === "font-style" && value === "normal")) continue;
    const next = setToken(out, { name: tokenOf(name, p), value, kind: KIND[p] });
    if (next === out) return doc;
    out = next;
  }
  return out;
}
/** Says one thing of a style anew, for all that have it. Something it didn't say is put on those too. "" takes it out of the style. */
export function changeStyle(doc: DesignDoc, name: string, prop: StyleProp, value: string): DesignDoc {
  const s = styleNamed(doc.tokens, name);
  if (!s?.own || s.parts[prop] === value) return doc;
  const token = tokenOf(name, prop);
  if (!value) return prop === "font-size" ? doc : removeTokens(doc, [token]);
  if (s.parts[prop] !== undefined) return setToken(doc, { name: token, value, kind: KIND[prop] }, token);
  const next = setToken(doc, { name: token, value, kind: KIND[prop] });
  if (next === doc) return doc;
  const has = says(s, "font-size");
  const step = (n: DesignDoc["frames"][number]["root"]): typeof n => {
    const children = n.children.map(step);
    const kids = children.every((c, i) => c === n.children[i]) ? n.children : children;
    const on = n.style["font-size"] === has && n.style[prop] === undefined;
    return on || kids !== n.children ? { ...n, children: kids, ...(on ? { style: { ...n.style, [prop]: `var(${token})` } } : {}) } : n;
  };
  return { ...next, frames: next.frames.map((f) => ((root) => (root === f.root ? f : { ...f, root }))(step(f.root))) };
}
/** Everything it says, as an element has it now. */
export const matchStyle = (doc: DesignDoc, name: string, look: Partial<Record<StyleProp, string>>): DesignDoc => {
  const had = styleNamed(doc.tokens, name)?.parts;
  return STYLE_PROPS.reduce((d, p) => (look[p] && !(p === "font-style" && look[p] === "normal" && had?.[p] === undefined) ? changeStyle(d, name, p, look[p]!) : d), doc);
};
export function renameStyle(doc: DesignDoc, name: string, to: string): DesignDoc {
  const s = styleNamed(doc.tokens, name);
  if (!s?.own || name === to || styleTaken(doc.tokens, to)) return doc;
  return STYLE_PROPS.reduce((d, p) => (s.parts[p] === undefined ? d : setToken(d, { name: tokenOf(to, p), value: s.parts[p]!, kind: KIND[p] }, tokenOf(name, p))), doc);
}
/** Taken out; what had it keeps the look it had. */
export function dropStyle(doc: DesignDoc, name: string): DesignDoc {
  const s = styleNamed(doc.tokens, name);
  return s?.own ? removeTokens(doc, STYLE_PROPS.filter((p) => s.parts[p] !== undefined).map((p) => tokenOf(name, p))) : doc;
}
export function copyStyle(doc: DesignDoc, name: string): { doc: DesignDoc; name: string } {
  const s = styleNamed(doc.tokens, name);
  if (!s) return { doc, name };
  const to = freshStyle(doc.tokens, s.label.replace(/ \d+$/, ""));
  const made = addStyle(doc, to, s.parts);
  return { doc: s.own ? placeToken(made, to, name, true) : made, name: to };
}
export const moveStyle = (doc: DesignDoc, name: string, by: string, after: boolean): DesignDoc => placeToken(doc, name, by, after);
/** How many elements go by it. */
export function styleUses(doc: DesignDoc, name: string): number {
  const has = new RegExp(`var\\(\\s*${name}(--(${STYLE_PROPS.join("|")}))?(?![\\w-])`);
  let n = 0;
  for (const f of doc.frames) walk(f.root, (x) => void (has.test(JSON.stringify([x.style, x.states, x.off, x.instance])) && n++));
  return n;
}
/** Its tokens, for a stylesheet. */
export const styleTokens = (tokens: readonly DesignToken[], name: string): DesignToken[] => STYLE_PROPS.flatMap((p) => tokens.filter((t) => t.name === tokenOf(name, p)));

/** "Inter 600 · 24/1.2", as a list says it. */
export function sayStyle(s: TypeStyle, book: TokenBook): string {
  const at = (p: StyleProp) => s.parts[p] ?? "";
  const size = showLen(at("font-size"), book, 1);
  const line = at("line-height") && LINE.show(at("line-height"), sizeOf(at("font-size"), undefined, book), true, book);
  const weight = at("font-weight") && weightOf(resolveVars(at("font-weight"), book) ?? "");
  return [[at("font-family") && fontLabel(at("font-family"), book), weight].filter(Boolean).join(" "), line && line !== "Auto" ? `${size}/${line.replace(/px$/, "")}` : size].filter(Boolean).join(" · ");
}
