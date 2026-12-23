/**
 * What the Tokens tab (Tokens.tsx) knows with no page in it: what each kind is called and starts as, what someone typed as a token's
 * name or value, where a token is used, and the steps that change them. A token is a CSS variable (design-model.ts DesignToken), so
 * whatever says var(--name) follows it by itself.
 */
import { removeTokens, setToken } from "../../design-ops.js";
import { isStyleValue, mapNode, TOKEN_KINDS, walk, type DesignDoc, type DesignToken, type DNode, type TokenKind } from "../../design-model.js";
import { readColorEntry, readEntry, readVar, tokenLabel, type TokenBook } from "./inspect-values.js";

interface Kind {
  /** Over the kind's list. */
  title: string;
  /** "Add a colour", "That is not a colour". */
  one: string;
  /** What a new one is called and holds. */
  name: string;
  value: string;
  /** Where its value is a value, for the page to check one it can't read itself. */
  prop?: string;
}
export const KINDS: Record<TokenKind, Kind> = {
  color: { title: "Colours", one: "a colour", name: "new-colour", value: "#2f6df6", prop: "color" },
  text: { title: "Text sizes", one: "a text size", name: "text", value: "16px", prop: "font-size" },
  font: { title: "Fonts", one: "a font", name: "font", value: "system-ui, sans-serif", prop: "font-family" },
  weight: { title: "Weights", one: "a weight", name: "weight", value: "500", prop: "font-weight" },
  leading: { title: "Line heights", one: "a line height", name: "leading", value: "1.5", prop: "line-height" },
  tracking: { title: "Letter spacing", one: "a letter spacing", name: "tracking", value: "0.02em", prop: "letter-spacing" },
  space: { title: "Spacing", one: "a space", name: "space", value: "8px", prop: "padding" },
  size: { title: "Sizes", one: "a size", name: "size", value: "320px", prop: "width" },
  radius: { title: "Corners", one: "a corner", name: "radius", value: "8px", prop: "border-radius" },
  shadow: { title: "Shadows", one: "a shadow", name: "shadow", value: "0 4px 14px rgb(0 0 0 / 0.14)", prop: "box-shadow" },
  opacity: { title: "Opacity", one: "an opacity", name: "opacity", value: "0.5", prop: "opacity" },
  screen: { title: "Screens", one: "a screen width", name: "screen", value: "768px", prop: "width" },
  other: { title: "Other", one: "a value", name: "value", value: "1" },
};
/** The order the tab lists them in: what is reached for most comes first. */
export const KIND_ORDER = Object.keys(KINDS) as TokenKind[];

/** Tokens by kind, in the order of the tab; kinds with none are left out. */
export function byKind(tokens: readonly DesignToken[]): [TokenKind, DesignToken[]][] {
  const map = new Map<TokenKind, DesignToken[]>();
  for (const t of tokens) {
    const kind = TOKEN_KINDS.includes(t.kind) ? t.kind : "other";
    const list = map.get(kind);
    if (list) list.push(t);
    else map.set(kind, [t]);
  }
  return KIND_ORDER.flatMap((k): [TokenKind, DesignToken[]][] => (map.has(k) ? [[k, map.get(k)!]] : []));
}

/** What someone typed as a variable's name: "Brand coral" is --brand-coral. null when nothing in it can be one. */
export function readName(typed: string): string | null {
  const plain = typed
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/^--/, "")
    .replace(/[^\w-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  // Words are written as CSS writes them; brandCoral, typed as one, stays as it is.
  return plain ? `--${/\s/.test(typed.trim()) ? plain.toLowerCase() : plain}` : null;
}
/** A name nobody has yet: --space, then --space-2. */
export function freshName(tokens: readonly DesignToken[], base: string): string {
  const taken = new Set(tokens.map((t) => t.name));
  const stem = `--${base.replace(/^--/, "").slice(0, 74)}`;
  let name = stem;
  for (let i = 2; taken.has(name); i++) name = `${stem}-${i}`;
  return name;
}

const LENGTHS: Partial<Record<TokenKind, Parameters<typeof readEntry>[2]>> = {
  text: { kinds: ["text"], min: 0 },
  space: { kinds: ["space"] },
  size: { kinds: ["size"], min: 0 },
  radius: { kinds: ["radius"], min: 0 },
  tracking: { kinds: ["tracking"], unit: "em" },
  leading: { kinds: ["leading"], unit: "", min: 0 },
  opacity: { kinds: ["opacity"], unit: "", min: 0 },
  screen: { kinds: ["screen"], min: 0, percent: false },
};
/** Whether the browser takes a value for a property. Where there is no browser to ask, it does. */
const taken = (prop: string | undefined, value: string): boolean => !prop || value.includes("var(") || typeof CSS === "undefined" || !CSS.supports || CSS.supports(prop, value);
/** What someone typed as a token of this kind holds: another token's name too, by reference. null when it can't be one. */
export function readValue(typed: string, kind: TokenKind, book: TokenBook): string | null {
  const t = typed.trim();
  if (!t) return null;
  if (kind === "color") return readColorEntry(t, book) || null;
  const byName = book.list.find((k) => k.kind === kind && (k.name === t || k.name === `--${t}` || tokenLabel(k.name).toLowerCase() === t.toLowerCase()));
  if (byName) return `var(${byName.name})`;
  const as = LENGTHS[kind];
  if (as) {
    const v = readEntry(t, book, as);
    if (!v) return null;
    // 50 is half, as the inspector has it.
    if (kind === "opacity" && Number(v) > 1) return String(Math.min(100, Number(v)) / 100);
    return taken(KINDS[kind].prop, v) ? v : null;
  }
  return isStyleValue(t) && taken(KINDS[kind].prop, t) ? t : null;
}
/** A value as the list and the field say it: another token by its name, anything else as it is written. */
export function sayValue(value: string): string {
  const v = readVar(value);
  return v && !v.or ? tokenLabel(v.name) : value;
}

// ── Where it is used ──

/** How many elements and other tokens go by one. */
export function usesOf(doc: DesignDoc, name: string): number {
  const has = new RegExp(`var\\(\\s*${name}(?![\\w-])`);
  const says = (v: unknown): boolean => !!v && (typeof v === "string" ? v.includes(name) && has.test(v) : typeof v === "object" && Object.values(v).some(says));
  let n = doc.tokens.filter((t) => t.name !== name && says(t.value)).length;
  const drawn = (x: DNode) => says([x.style, x.attrs, x.states, x.off, x.fx]);
  // What an instance says of an element its component has none of now is one more, for when it has.
  const waits = (x: DNode): boolean => !!x.instance && says([x.instance.over, x.instance.kept]) && !within(x);
  const within = (x: DNode): boolean => drawn(x) || x.children.some(within);
  for (const f of doc.frames) walk(f.root, (x) => void ((drawn(x) || waits(x)) && n++));
  return n;
}

// ── The steps ──

export const addToken = (doc: DesignDoc, kind: TokenKind, name = freshName(doc.tokens, KINDS[kind].name)): DesignDoc => setToken(doc, { name, value: KINDS[kind].value, kind });
/** What it is called and holds. Refuses (the same design) what setToken does. */
export function changeToken(doc: DesignDoc, name: string, to: { name?: string; value?: string }): DesignDoc {
  const t = doc.tokens.find((x) => x.name === name);
  if (!t) return doc;
  const next = { ...t, ...to };
  return setToken(doc, next, name);
}
/** Taken out; what used it keeps the look it had. */
export const dropToken = (doc: DesignDoc, name: string): DesignDoc => (doc.tokens.some((t) => t.name === name) ? removeTokens(doc, [name]) : doc);
/** A copy after it, the design's own whoever's it was. */
export function copyToken(doc: DesignDoc, name: string): { doc: DesignDoc; name: string } {
  const t = doc.tokens.find((x) => x.name === name);
  if (!t) return { doc, name };
  const to = freshName(doc.tokens, name.replace(/-\d+$/, ""));
  const made = setToken(doc, { name: to, value: t.value, kind: t.kind });
  return { doc: t.own ? placeToken(made, to, name, true) : made, name: to };
}
/** Moved to stand before another of its kind, or after it. */
export function placeToken(doc: DesignDoc, name: string, by: string, after = false): DesignDoc {
  const t = doc.tokens.find((x) => x.name === name);
  if (!t || name === by) return doc;
  const rest = doc.tokens.filter((x) => x !== t);
  const at = rest.findIndex((x) => x.name === by);
  if (at < 0) return doc;
  rest.splice(at + (after ? 1 : 0), 0, t);
  return rest.every((x, i) => x === doc.tokens[i]) ? doc : { ...doc, tokens: rest };
}

/** The variables as a stylesheet has them. */
export const cssOf = (tokens: readonly DesignToken[]): string => `:root {\n${tokens.map((t) => `  ${t.name}: ${t.value};\n`).join("")}}\n`;
