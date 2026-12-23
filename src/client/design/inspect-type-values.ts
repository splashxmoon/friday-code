/**
 * What the Type section knows with no page in it: a line height and a space between letters as people say them, what a font's features
 * are called in CSS, how a box takes its words, and where its words stand in it.
 */
import { readTags, writeTags } from "./inspect-fonts.js";
import { num, parseLen, pxOf, readEntry, readVar, resolveVars, showLen, splitTop, type Flow, type Patch, type Styles, type TokenBook } from "./inspect-values.js";

// ── Line height, and the space between letters ──

/** A number in the unit it is shown in, for its label to be dragged. */
export interface Amount {
  n: number;
  /** "" is a multiple. "%" is of the letter size. */
  unit: string;
}
export interface Way {
  /** `size`: the letter size in pixels. `set`: somebody said it here; otherwise it came down to it in pixels. */
  at(css: string, size: number, set: boolean, book: TokenBook): Amount;
  write(a: Amount): string;
  show(css: string, size: number, set: boolean, book: TokenBook): string;
  /** What was typed: "" when emptied, null when it isn't one. */
  read(typed: string, css: string, size: number, set: boolean, book: TokenBook): string | null;
  step(unit: string): number;
  /** The same amount in another unit. */
  as(css: string, size: number, set: boolean, unit: string, book: TokenBook): string;
}
const tidy = (n: number, places = 2) => Number(n.toFixed(places)) || 0;
const inPx = (l: { n: number; unit: string }, size: number): number => (l.unit === "" ? l.n * size : l.unit === "%" ? (l.n / 100) * size : l.unit === "em" ? l.n * size : l.unit === "rem" ? l.n * 16 : l.n);
const amount = (a: Amount) => `${num(a.n, 3)}${a.unit}`;

/** Bare is a multiple, as CSS has it. Over 5 it can only have been meant in pixels. */
export const LINE: Way = {
  at(css, size, set, book) {
    const l = parseLen(resolveVars(css, book) ?? "");
    if (!l) return { n: 1.2, unit: "" };
    // What came down to it is measured in pixels, and was most likely a multiple.
    return !set && l.unit === "px" && size ? { n: tidy(l.n / size), unit: "" } : l;
  },
  write: (a) => amount({ n: Math.max(0, a.n), unit: a.unit }),
  show(css, size, set, book) {
    const real = resolveVars(css, book) ?? css;
    if (/^(normal|)$/i.test(real)) return real ? "Auto" : "";
    return parseLen(real) ? amount(LINE.at(css, size, set, book)) : showLen(css, book);
  },
  read(typed, css, size, set, book) {
    const t = typed.trim();
    if (/^(auto|normal)$/i.test(t)) return "normal";
    const now = LINE.at(css, size, set, book).unit;
    const v = readEntry(t, book, { unit: now, min: 0, kinds: ["leading"] });
    const l = v ? parseLen(v) : null;
    if (l && l.unit === "" && l.n > 5) return `${num(l.n)}px`;
    return v;
  },
  step: (unit) => (unit === "" ? 0.05 : /^r?em$/.test(unit) ? 0.125 : 1),
  as(css, size, set, unit, book) {
    const px = inPx(LINE.at(css, size, set, book), size);
    return unit === "px" ? `${num(px, 1)}px` : amount({ n: unit === "%" ? tidy((px / size) * 100, 1) : tidy(px / size), unit });
  },
};

/** What was measured in pixels as the multiple it is. */
export const asRatio = (css: string, size: number, book: TokenBook): string => (/^normal$/i.test(css) ? "normal" : LINE.write(LINE.at(css, size, false, book)));

/** A percent of the letter size, which CSS writes as em. */
export const SPACE: Way = {
  at(css, size, set, book) {
    const l = parseLen(resolveVars(css, book) ?? "");
    if (!l || l.n === 0) return { n: 0, unit: "%" };
    if (l.unit === "em") return { n: tidy(l.n * 100), unit: "%" };
    return !set && l.unit === "px" && size ? { n: tidy((l.n / size) * 100), unit: "%" } : l;
  },
  write: (a) => (a.n === 0 ? "0" : a.unit === "%" ? `${num(a.n / 100, 4)}em` : amount(a)),
  show(css, size, set, book) {
    const real = resolveVars(css, book) ?? css;
    return !real ? "" : parseLen(real) || real === "normal" ? amount(SPACE.at(css, size, set, book)) : showLen(css, book);
  },
  read(typed, css, size, set, book) {
    const t = typed.trim();
    if (/^(none|normal|auto)$/i.test(t)) return "0";
    const v = readEntry(t, book, { unit: SPACE.at(css, size, set, book).unit, kinds: ["tracking"] });
    const l = v ? parseLen(v) : null;
    return l ? SPACE.write(l) : v;
  },
  step: (unit) => (unit === "%" ? 0.5 : unit === "px" ? 0.1 : 0.01),
  as(css, size, set, unit, book) {
    const px = inPx(SPACE.at(css, size, set, book), size);
    return unit === "px" ? (px ? `${num(px, 2)}px` : "0") : SPACE.write({ n: tidy((px / size) * 100), unit: "%" });
  },
};
/** The letter size in pixels, as far as it can be told. */
export const sizeOf = (css: string, measured: string | undefined, book: TokenBook): number => pxOf(css, book) || pxOf(measured ?? "", book) || 16;

// ── Weight ──

export const isSlanted = (css: string): boolean => /^(italic|oblique)/i.test(css);
/** A weight as a number, whatever it is said as. */
export const weightIn = (css: string, book: TokenBook): number | null => {
  const v = (resolveVars(css, book) ?? "").trim();
  return v === "normal" ? 400 : v === "bold" ? 700 : /^\d+(\.\d+)?$/.test(v) ? Number(v) : null;
};

// ── How the box takes its words ──

/** Whether a font's weight axis runs as CSS weights do. An old one counts from 1, and is only reached by its axis. */
export const cssWeights = (a: { tag: string; max: number }): boolean => a.tag === "wght" && a.max > 100;

/** What lets a weight be seen again when the font's own axis was set over it: the axes without that one. Nothing to say when it wasn't. */
export function offAxis(variation: string | undefined, state: boolean): Record<string, string | null> {
  const tags = readTags(variation ?? "");
  return tags.delete("wght") ? { "font-variation-settings": writeTags(tags) ?? (state ? "normal" : null) } : {};
}

export type Hold = "wide" | "tall" | "fixed";
/** `w`, `h`: as readSize has them. `flow`: what it sits in; `lines`: how that lines up what is in it across. */
export function holdOf(o: { display: string; w: string; h: string; flow: Flow; placed: boolean; lines: string }): Hold {
  if (o.display === "inline") return "wide";
  if (o.h && o.h !== "hug" && o.h !== "auto") return "fixed";
  if (o.w && o.w !== "auto") return o.w === "hug" ? "wide" : "tall";
  // Nobody said: beside others, placed by hand, or not stretched across, it is as wide as its words.
  return o.placed || o.flow === "row" || (o.flow === "column" && !/^(normal|stretch|)$/.test(o.lines)) ? "wide" : "tall";
}

export type Down = "start" | "center" | "end";
/** Which property lines up the words of a box from top to bottom. */
export const downProp = (now: Styles): string => {
  const display = now.display ?? "";
  return display.includes("flex") ? (now["flex-direction"]?.startsWith("column") ? "justify-content" : "align-items") : "align-content";
};
export const readDown = (css: string): Down => (/center/.test(css) ? "center" : /end$/.test(css) ? "end" : "start");

// ── What a font's features are called in CSS ──

const LIGA = "font-variant-ligatures";
const CAPS = "font-variant-caps";
const NUMS = "font-variant-numeric";
const RAISED = "font-variant-position";
export const VARIANTS = [LIGA, CAPS, NUMS, RAISED] as const;
/** The property, the word that turns it on, and the one that turns it off where it is on by itself. */
const SAID: Record<string, readonly [prop: string, on: string, off?: string]> = {
  liga: [LIGA, "common-ligatures", "no-common-ligatures"],
  dlig: [LIGA, "discretionary-ligatures", "no-discretionary-ligatures"],
  hlig: [LIGA, "historical-ligatures", "no-historical-ligatures"],
  calt: [LIGA, "contextual", "no-contextual"],
  zero: [NUMS, "slashed-zero"],
  ordn: [NUMS, "ordinal"],
};
/** Words of which only one holds at a time. */
const ONE_OF: readonly (readonly string[])[] = [
  ["lining-nums", "oldstyle-nums"], ["proportional-nums", "tabular-nums"], ["diagonal-fractions", "stacked-fractions"],
  ...Object.values(SAID).flatMap(([, on, off]) => (off ? [[on, off]] : [])),
  ["small-caps", "all-small-caps", "petite-caps", "all-petite-caps", "unicase", "titling-caps"], ["super", "sub"],
];
/** The tags each word stands for, to hear a style that says it by its tag and to take that back. */
const TAGS: Record<string, readonly string[]> = {
  "lining-nums": ["lnum"], "oldstyle-nums": ["onum"], "proportional-nums": ["pnum"], "tabular-nums": ["tnum"], "diagonal-fractions": ["frac"], "stacked-fractions": ["afrc"], "slashed-zero": ["zero"], ordinal: ["ordn"],
  "small-caps": ["smcp"], "all-small-caps": ["c2sc", "smcp"], "petite-caps": ["pcap"], "all-petite-caps": ["c2pc", "pcap"], unicase: ["unic"], "titling-caps": ["titl"], super: ["sups"], sub: ["subs"],
  "common-ligatures": ["liga"], "discretionary-ligatures": ["dlig"], "historical-ligatures": ["hlig"], contextual: ["calt"],
};
const NONE = ["no-common-ligatures", "no-discretionary-ligatures", "no-historical-ligatures", "no-contextual"];
const words = (v: string | undefined): string[] => splitTop((v ?? "").toLowerCase(), " ").filter((w) => w && w !== "normal").flatMap((w) => (w === "none" ? NONE : [w]));
const propOf = (word: string): string => (/ligatures$|contextual$/.test(word) ? LIGA : /caps$|^unicase$/.test(word) ? CAPS : /^(super|sub)$/.test(word) ? RAISED : /(nums|fractions|zero)$|^ordinal$/.test(word) ? NUMS : "");

/** Whether it has a control of its own among the numbers and the capitals, and so none in the list. */
export const hasOwnRow = (tag: string): boolean => /^(lnum|onum|pnum|tnum|frac|afrc|smcp|c2sc|pcap|c2pc|unic|titl|sups|subs)$/.test(tag);
/** Every word that holds: by its own property, in `font-variant`, or by its tag, which wins. */
export function variantsIn(now: Styles): Set<string> {
  const short = words(now["font-variant"]);
  const out = new Set(VARIANTS.flatMap((p) => (now[p] !== undefined ? words(now[p]) : short.filter((w) => propOf(w) === p))));
  const tags = readTags(now["font-feature-settings"] ?? "");
  const put = (word: string) => (oneOf(word).forEach((w) => out.delete(w)), out.add(word));
  for (const [word, own] of Object.entries(TAGS)) {
    const n = own.length > 1 ? undefined : tags.get(own[0]!);
    if (n) put(word);
    else if (n === 0) out.delete(word);
  }
  // Capitals made small too, beside the small letters.
  if (tags.get("smcp") && tags.get("c2sc")) put("all-small-caps");
  if (tags.get("pcap") && tags.get("c2pc")) put("all-petite-caps");
  return out;
}
const oneOf = (word: string): readonly string[] => ONE_OF.find((g) => g.includes(word)) ?? [word];
/**
 * One word turned on, or its whole group turned off (`on` null, with any word of the group). A `font-variant` in the way is said by its
 * parts, and the same thing said by its tag is taken out, which would win over it. `inState`: nothing left has to be said there.
 */
export function setVariant(now: Styles, of: string, on: string | null, inState = false): Patch {
  const patch: Patch = {};
  const prop = propOf(of);
  const group = oneOf(of);
  if (now["font-variant"] !== undefined) {
    const short = words(now["font-variant"]);
    patch["font-variant"] = null;
    for (const p of VARIANTS) if (now[p] === undefined) patch[p] = short.filter((w) => propOf(w) === p).join(" ") || null;
  }
  const kept = words(prop in patch ? (patch[prop] ?? "") : now[prop]).filter((w) => !group.includes(w));
  patch[prop] = [...kept, ...(on ? [on] : [])].join(" ") || (inState ? "normal" : null);
  const tags = readTags(now["font-feature-settings"] ?? "");
  const had = tags.size;
  for (const w of group) for (const t of TAGS[w] ?? []) tags.delete(t);
  if (tags.size !== had) patch["font-feature-settings"] = writeTags(tags) ?? (inState ? "normal" : null);
  return patch;
}
/** Whether a feature is on: by its own word in CSS where it has one, else by its tag. */
export function featureOn(now: Styles, tag: string, usual: boolean): boolean {
  const tags = readTags(now["font-feature-settings"] ?? "");
  if (tags.has(tag)) return tags.get(tag)! > 0;
  const said = SAID[tag];
  if (!said) return usual;
  const has = variantsIn(now);
  return has.has(said[1]) || (usual && !(said[2] && has.has(said[2])));
}
export function setFeature(now: Styles, tag: string, usual: boolean, on: boolean, inState = false): Patch {
  const said = SAID[tag];
  if (said) return setVariant(now, said[1], on === usual ? null : on ? said[1] : (said[2] ?? null), inState);
  const tags = readTags(now["font-feature-settings"] ?? "");
  if (on === usual) tags.delete(tag);
  else tags.set(tag, on ? 1 : 0);
  return { "font-feature-settings": writeTags(tags) ?? (inState ? "normal" : null) };
}

// ── The space above and below the letters ──

export const TRIMS = [
  { value: "none", label: "None", trim: "", edge: "" },
  { value: "caps", label: "Capitals to line", trim: "trim-both", edge: "cap alphabetic" },
  { value: "small", label: "Small letters to line", trim: "trim-both", edge: "ex alphabetic" },
  { value: "top", label: "Only above", trim: "trim-start", edge: "cap alphabetic" },
  { value: "bottom", label: "Only below", trim: "trim-end", edge: "cap alphabetic" },
] as const;
/** Which of them it is, however it is said; "" when it is none of ours. */
export function readTrim(now: Styles): string {
  const short = (now["text-box"] ?? "").toLowerCase();
  const trim = now["text-box-trim"] ?? /trim-(both|start|end)/.exec(short)?.[0] ?? (/^(normal|none|)$/.test(short) ? "none" : "trim-both");
  if (trim === "none") return "none";
  const edge = (now["text-box-edge"] ?? short.replace(/trim-(both|start|end)/, "").trim()).toLowerCase();
  return TRIMS.find((t) => t.trim === trim && t.edge === edge)?.value ?? "";
}
export function setTrim(now: Styles, value: string, inState = false): Patch {
  const t = TRIMS.find((x) => x.value === value);
  if (!t) return {};
  return { ...(now["text-box"] !== undefined ? { "text-box": null } : {}), "text-box-trim": t.trim || (inState ? "none" : null), "text-box-edge": t.edge || null };
}

// ── Columns ──

/** How many columns, whether as `columns` or on its own. 1 when it has none. */
export const readCount = (now: Styles): number => Number(now["column-count"] ?? splitTop(now.columns ?? "", " ").find((w) => /^\d+$/.test(w))) || 1;
/** `columns` and `column-rule` said by their parts, so one of them can be changed. */
export function columnParts(now: Styles): Patch {
  const out: Patch = {};
  if (now.columns !== undefined) {
    out.columns = null;
    for (const w of splitTop(now.columns, " ")) if (/^\d+$/.test(w)) out["column-count"] ??= w;
      else if (parseLen(w)) out["column-width"] ??= w;
  }
  if (now["column-rule"] !== undefined) {
    out["column-rule"] = null;
    for (const w of splitTop(now["column-rule"], " "))
      if (/^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i.test(w)) out["column-rule-style"] ??= w;
      else if (parseLen(w) || /^(thin|medium|thick)$/i.test(w)) out["column-rule-width"] ??= w;
      else out["column-rule-color"] ??= w;
  }
  return out;
}

/** The first words of what it holds, for a sample: a line's worth. */
export const sampleOf = (text: string): string => {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > 64 ? `${t.slice(0, 64).replace(/\s\S*$/, "")}…` : t || "Good things 0123";
};
export const tokenName = (css: string): string | null => readVar(css)?.name ?? null;

// ── Raised and lowered ──

/** `byFont`: the font has small raised figures of its own. Elsewhere words inside a line are moved up or down and made smaller. */
export const readRaised = (now: Styles): "super" | "sub" | "none" => {
  const has = variantsIn(now);
  const at = has.has("super") ? "super" : has.has("sub") ? "sub" : now["vertical-align"];
  return at === "super" || at === "sub" ? at : "none";
};
export function setRaised(now: Styles, to: string, byFont: boolean, inState = false): Patch {
  const on = to === "super" || to === "sub" ? to : null;
  if (byFont && !/^(super|sub)$/.test(now["vertical-align"] ?? "")) return setVariant(now, "super", on, inState);
  const small = now["font-size"] === "0.7em";
  return { ...(variantsIn(now).has("super") || variantsIn(now).has("sub") ? setVariant(now, "super", null, inState) : {}), "vertical-align": on ?? (inState ? "baseline" : null), ...(on && !now["font-size"] ? { "font-size": "0.7em" } : !on && small ? { "font-size": null } : {}) };
}

// ── What stands one under another ──

const BLOCK = /^(p|div|h[1-6]|li|ul|ol|blockquote|section|article|pre|figure|dl|table)$/;
/** Whether what a box holds is paragraphs, one under another, that a space can be put between. */
export const holdsBlocks = (tags: readonly string[], flow: Flow): boolean => tags.length > 1 && flow !== "row" && tags.every((t) => BLOCK.test(t));
/** The space between them. A box that only lets them follow each other is made a column first, since only that has a gap. */
export const setBetween = (now: Styles, v: string | null, flow: Flow): Patch => ({ "row-gap": v, ...(v && flow === "free" ? { display: "flex", "flex-direction": "column" } : {}) });

// ── Top, middle or bottom ──

/** Whether a box is taller than its words, so that where they stand in it can be told. */
export function hasRoom(css: Styles): boolean {
  const px = (k: string) => parseFloat(css[k] ?? "") || 0;
  const around = css["box-sizing"] === "content-box" ? 0 : px("padding-top") + px("padding-bottom") + px("border-top-width") + px("border-bottom-width");
  return !!css["words-height"] && px("height") - around - px("words-height") > 1;
}
