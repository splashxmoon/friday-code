/**
 * Design: what a design is (Arun, 2026-12-22: "a design tab page kinda like figma but you can design components and send it to
 * sessions … go all out"). The whole of it is docs/superpowers/specs/2026-12-22-design-page-design.md.
 *
 * A design is real markup, kept as a tree rather than as text, so the layers list, the controls and undo all work on the same
 * thing and the code is never a translation of a drawing. This module is shared by the page and the server and has no DOM in it:
 * the shape, reading HTML into it (what a coding tool writes, a piece at a time), writing it back out, and its CSS.
 */
import { guidesOf, type DesignGuide, type DesignPage, type PulledLines } from "./design-guides.js";

import { animsOf, cleanMotion, frameName, framesCss, lentTo, restTiming, saysTransition, stateMove, timeCss, type DesignMotion, type Lent } from "./design-motion.js";
export { cleanMotion, EASE } from "./design-motion.js";
export type { DesignMotion, EnterMotion, HoverMotion, PressMotion } from "./design-motion.js";

export type StateName = "hover" | "pressed" | "focus" | "disabled";
export const STATE_NAMES: readonly StateName[] = ["hover", "pressed", "focus", "disabled"];

export type FxKind = "water" | "dither" | "grain" | "glow";
/** A moving fill drawn on a canvas behind what is in the element (client/design/fx-runtime.ts). The numbers are 0 to 100. */
export interface DesignFx {
  kind: FxKind;
  color: string;
  color2?: string;
  amount: number;
  scale: number;
  speed: number;
  /** Kept, and not drawn. */
  off?: boolean;
}
/** The component an element stands for: the project's own (its file), or a free affectUI one (how to add it). */
export interface DesignSource {
  name: string;
  from: "project" | "affectui";
  /** The project's file, from its folder, with forward slashes. */
  file?: string;
  /** affectUI's slug: its install command is affectInstall(slug). */
  slug?: string;
}


// ── Components ──

/** What a setting of a component is worth: words, a choice, or on and off. For a swap it is the id of the component put there. */
export type PartValue = string | boolean;
export type PartPropKind = "text" | "toggle" | "choice" | "swap";
/** A setting of a component, which each instance may give a value of its own. */
export interface PartProp {
  id: string;
  name: string;
  kind: PartPropKind;
  /** What it is until an instance says otherwise. */
  value: PartValue;
  /** What there is to choose from, for a choice. */
  options?: string[];
  /** The elements of the component it acts on: whose words it is, which are shown, which instance is swapped. None for a choice: that picks a variant. */
  on?: string[];
}
/** On the element others are instances of. A variant is an element of its own on the board, made from the first one. */
export interface DesignMain {
  props?: PartProp[];
  /** A variant: the first one, whose settings it goes by. It has none itself. */
  of?: string;
  /** Which choices it is the look for, by the setting's id: { "p…": "Large" }. */
  is?: Record<string, PartValue>;
}
type Patch = Record<string, string | null>;
/** What an instance has that its component doesn't. null takes something off that the component has. */
export interface PartOver {
  text?: string;
  hidden?: boolean;
  attrs?: Patch;
  style?: Patch;
  states?: Partial<Record<StateName, Patch>>;
  off?: DesignOff | null;
  fx?: DesignFx | null;
  motion?: DesignMotion | null;
}
export interface DesignInstance {
  /** The element it is an instance of: the component, or one of its variants. */
  main: string;
  /** Its own values, by the setting's id. */
  values?: Record<string, PartValue>;
  /** Its own changes, by the `part` of the element they are to (partOf). The instance itself is under its component's id. */
  over?: Record<string, PartOver>;
  /** The slots, by `part`, that hold what was put in this instance rather than what the component has there. */
  filled?: string[];
  /** What is its own in elements its component's look has none of now, by `part`: an instance in it with its changes, a slot with what was put there. It is back when they are. */
  kept?: Record<string, DNode>;
}

// ── Fills, shadows and filters that are turned off ──

/** The properties that hold several, one over the other: fills, shadows, the shadows of words, filters, and filters of what is behind. */
export type StackProp = "background" | "box-shadow" | "text-shadow" | "filter" | "backdrop-filter";
export const STACK_PROPS: readonly StackProp[] = ["background", "box-shadow", "text-shadow", "filter", "backdrop-filter"];
/** One of a stack (design-stack.ts). `value` is its own CSS: a colour, a gradient or a picture; one shadow; one filter. */
export interface StackItem {
  value: string;
  /** A fill's own size, position, repeat, clip and so on, by the name after "background-". */
  more?: Record<string, string>;
  off?: boolean;
}
/** What is turned off, by what it belongs to, with its place in the whole stack. All that shows is in the style and nowhere else. */
export type DesignOff = Partial<Record<StackProp, { at: number; value: string; more?: Record<string, string> }[]>>;

// ── Export settings ──

export const EXPORT_TYPES = ["png", "jpg", "webp", "avif", "svg", "pdf"] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];
/** One way an element is saved as a file. An element may have several. */
export interface DesignExport {
  type: ExportType;
  /** 0.25 to 8. Nothing to an SVG or a PDF. */
  scale: number;
  /** So many pixels wide instead, whatever it measures: 16 to 8000. */
  width?: number;
  /** The file's name without its ending; without one, the layer's. */
  name?: string;
  /** What goes after the name, before the dot: "@2x", "-dark". */
  end?: string;
}

export interface DNode {
  /** Unique in the whole design, never reused. */
  id: string;
  /** An HTML or SVG tag, or "#text". */
  tag: string;
  /** What the layers list calls it; without one, layerName() says something fitting. */
  name?: string;
  /** Only on "#text". */
  text?: string;
  /** Never style, nor anything Friday keeps in the fields below, nor an event handler. */
  attrs: Record<string, string>;
  /** Kebab-case CSS, in the order it was set. */
  style: Record<string, string>;
  states?: Partial<Record<StateName, Record<string, string>>>;
  fx?: DesignFx;
  motion?: DesignMotion;
  from?: DesignSource;
  hidden?: boolean;
  locked?: boolean;
  /** It is a component, or a variant of one. */
  main?: DesignMain;
  /** It is an instance of one. What is in it is kept as real elements, made again from the component as that changes (design-parts.ts). */
  instance?: DesignInstance;
  /** In an instance or a variant: the element of the first component this one stands for (partOf). */
  part?: string;
  /** In a component: a place each instance may put its own things, by this name. */
  slot?: string;
  off?: DesignOff;
  exports?: DesignExport[];
  children: DNode[];
}

export interface DesignFrame {
  id: string;
  name: string;
  /** Where it is on the board. */
  x: number;
  y: number;
  /** null: as big as what is in it (a component on its own). */
  w: number | null;
  h: number | null;
  root: DNode;
  /** Laid over it on the board, and the lines pulled onto it: never part of what it is (design-guides.ts). */
  guides?: DesignGuide[];
  lines?: PulledLines;
}
/** font: a family. text: how big letters are. leading: line height. tracking: letter spacing. size: how wide a thing is. screen: where a layout changes. */
export const TOKEN_KINDS = ["color", "space", "radius", "font", "text", "weight", "leading", "tracking", "opacity", "size", "screen", "shadow", "other"] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];
/** A CSS variable, used as var(--name): the project's own, or one made here. */
export interface DesignToken {
  name: string;
  value: string;
  kind: TokenKind;
  file?: string;
  /** Made or changed here: reading the project again leaves it as it is. */
  own?: boolean;
}
export interface DesignNote {
  id: string;
  frame: string;
  /** The element it is on; without one, x and y are on the frame. */
  node?: string;
  x: number;
  y: number;
  text: string;
  by: string;
  at: number;
  done?: boolean;
}
/** A thread a design was sent to. */
export interface DesignUse {
  id: string;
  sid: string;
  invite: string;
  title: string;
  frames: string[];
  at: number;
}
export interface DesignDoc {
  id: string;
  name: string;
  /** The project it is for: where its tokens and components are read from. */
  folder?: string;
  frames: DesignFrame[];
  tokens: DesignToken[];
  notes: DesignNote[];
  uses: DesignUse[];
  /** The board behind the frames. */
  page?: DesignPage;
  /** Goes up by one at every save. */
  rev: number;
  by: string;
  createdAt: number;
  updatedAt: number;
}
/** A design as the shelf lists it: its first frame drawn small. */
export interface DesignCard {
  id: string;
  name: string;
  folder?: string;
  frames: number;
  cover: DesignFrame | null;
  tokens: DesignToken[];
  /** The pictures its cover shows, when they are small enough to come along. */
  assets?: DesignAssets;
  updatedAt: number;
}
/** Pictures put on the board, kept beside the design rather than in it: an element says src="asset:ID". */
export type DesignAssets = Record<string, string>;

export type AskStatus = "working" | "done" | "failed" | "stopped";
/** Something asked of a coding tool on the board (designs.ts). The page applies the answer, so it can be undone. */
export interface DesignAsk {
  id: string;
  /** The chat it is in (chatOf): without one, the design's first. */
  chat?: string;
  text: string;
  /** Pictures it was asked with, for the tool to look at. Kept apart from those on the board. */
  pictures?: string[];
  tool: string;
  model?: string;
  /** Which of the tool's accounts it ran as (runner/accounts.ts); absent for the tool's own sign-in. */
  account?: string;
  /** What was selected as it was asked. */
  frame?: string;
  node?: string;
  status: AskStatus;
  /** What it wrote, as it came (design-answer.ts reads it). */
  answer: string;
  /** Another is being drawn, and this one comes after it: only one is drawn at a time. */
  waiting?: boolean;
  /** The page has put it on the board. */
  applied?: boolean;
  error?: string;
  at: number;
  /** While it is being drawn: what the tool has done on the way (files it opened, searches) and what it is thinking about. Not kept. */
  doing?: AskDoing;
  /** How long it took, once it ended, in ms. */
  took?: number;
}
export interface AskDoing {
  /** As they were said when each began ("Reading Button.tsx"), the last one last. */
  steps: string[];
  thought?: string;
}

/** One of a design's chats. */
export interface DesignChat {
  id: string;
  /** What the person called it, or else its first ask, cut short. */
  name: string;
  /** The person named it. */
  named?: boolean;
  /** When it was last asked something. */
  at: number;
  asks: number;
}
/** Where asks from before there were several chats are, and a new design's first. */
export const FIRST_CHAT = "first";
export const chatOf = (a: Pick<DesignAsk, "chat">): string => a.chat ?? FIRST_CHAT;
export const NEW_CHAT = "New chat";
/** What a chat goes by: the first thing asked in it, in a few words. */
export function chatName(first: string | undefined): string {
  const words = (first ?? "").replace(/\s+/g, " ").trim();
  if (words.length <= 48) return words || NEW_CHAT;
  const cut = words.slice(0, 48);
  return `${cut.slice(0, Math.max(24, cut.lastIndexOf(" "))).trimEnd()}…`;
}

/**
 * The chats these asks are in, the last one asked in first. `named`: what the person called them; one that was named is there before
 * anything is asked in it.
 */
export function chatsOf(asks: readonly Pick<DesignAsk, "chat" | "text" | "at">[], named: readonly Pick<DesignChat, "id" | "name" | "at">[] = []): DesignChat[] {
  const out = new Map<string, DesignChat>();
  for (const a of [...asks].sort((x, y) => x.at - y.at)) {
    const c = out.get(chatOf(a));
    if (c) ((c.at = a.at), c.asks++);
    else out.set(chatOf(a), { id: chatOf(a), name: chatName(a.text), at: a.at, asks: 1 });
  }
  for (const n of named) out.set(n.id, { ...(out.get(n.id) ?? { id: n.id, at: n.at, asks: 0 }), name: n.name, named: true });
  return [...out.values()].sort((a, b) => b.at - a.at);
}

/** Why a version was kept: a tool's answer went on, one was about to, the person kept it, or was about to go back to another. */
export type VersionWhy = "answer" | "before" | "saved" | "back";
/** The design as it was. What is in it is read by itself (designs.ts version). */
export interface DesignVersion {
  id: string;
  at: number;
  why: VersionWhy;
  name?: string;
  /** The ask it came with, and its words. */
  ask?: string;
  text?: string;
  frames: number;
}
/** What an answer changed, before and after, and nothing it left alone: all that taking it back needs. */
export interface DesignChange {
  from: DesignDoc;
  to: DesignDoc;
}

export interface DesignSelection {
  /** The frame selected, or that what is selected is in; with several, the main one. */
  frame: string | null;
  /** Empty: the frame itself. */
  nodes: string[];
  /** Only when several frames are selected: all of them, `frame` too. `nodes` is empty then. */
  frames?: string[];
}
export const NOTHING: DesignSelection = { frame: null, nodes: [] };
/** Every frame that is itself selected. */
export const framesOf = (sel: DesignSelection): string[] => (sel.nodes.length ? [] : (sel.frames ?? (sel.frame ? [sel.frame] : [])));

export const MAX_DESIGN_BYTES = 4_000_000;
export const MAX_ASSET_BYTES = 3_000_000;
export const MAX_NODES = 6000;
export const MAX_FRAMES = 200;

export const affectInstall = (slug: string) => `npx shadcn@latest add https://www.affectui.com/r/${slug}-clean.json`;

// ── Ids ──

/** A new id. Random rather than counted: two people, or a person and a coding tool, add to one design at once. */
export function designId(prefix = "n"): string {
  const b = new Uint8Array(8);
  globalThis.crypto.getRandomValues(b);
  return prefix + [...b].map((x) => (x % 36).toString(36)).join("");
}
export const isDesignId = (s: unknown): s is string => typeof s === "string" && /^[a-z][a-z0-9]{3,24}$/.test(s);

// ── Styles ──

/** `a: b; c: d` as a record: strings, brackets and data: addresses keep their own semicolons and colons. */
export function readStyle(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  let from = 0;
  let depth = 0;
  let quote = "";
  /** The first semicolon in a bracket still open: where that value ends if it is never closed, so what follows isn't lost with it. */
  let inside = -1;
  let again = 20;
  const take = (part: string) => {
    const at = part.indexOf(":");
    if (at < 1) return;
    const key = part.slice(0, at).trim();
    const prop = key.startsWith("--") ? key : key.toLowerCase();
    const value = part.slice(at + 1).trim();
    if (value && isStyleProp(prop) && isStyleValue(value)) out[prop] = value;
  };
  for (let i = 0; i < text.length || (inside >= 0 && again-- > 0); i++) {
    if (i >= text.length) {
      i = inside;
      from = i + 1;
      depth = 0;
      quote = "";
      inside = -1;
      continue;
    }
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") {
      depth = Math.max(0, depth - 1);
      if (!depth) inside = -1;
    } else if (c === ";" && depth) {
      if (inside < 0) inside = i;
    } else if (c === ";") {
      take(text.slice(from, i));
      from = i + 1;
    }
  }
  take(text.slice(from));
  return out;
}
export const isStyleProp = (p: string) => /^(--[\w-]+|-?[a-z][a-z-]*)$/.test(p) && p !== "behavior" && p !== "-moz-binding";
/** A value that stays one value: nothing that ends the rule it is written in, and no address but a picture kept in the design. */
export function isStyleValue(v: string): boolean {
  if (v.length > 4000 || /[{}<]|\/\*|\*\/|expression\s*\(|@import/i.test(v)) return false;
  const bare = v.replace(/"(?:[^"\\\n\r\f]|\\.)*"|'(?:[^'\\\n\r\f]|\\.)*'/g, "");
  // A backslash outside quotes spells a word another way (`u\72l(…)` is url), so none is let through.
  if (/["';\\]/.test(bare)) return false;
  return paired(bare) && noAddress(v);
}
/** Every bracket closed, by its own kind, in turn: one left open takes in all the rules after it, and the browser calls it valid. */
function paired(v: string): boolean {
  const open: string[] = [];
  for (const c of v) {
    if (c === "(" || c === "[") open.push(c === "(" ? ")" : "]");
    else if ((c === ")" || c === "]") && open.pop() !== c) return false;
  }
  return !open.length;
}
/** Fetches nothing: no address but a picture kept in the design or a part of the same drawing, and none of the ways to give one as plain words. */
export const noAddress = (v: string): boolean => !/(^|[^\w-])(-webkit-)?(image-set|image|src)\(/i.test(v) && [...v.matchAll(/url\(\s*["']?([^"')]*)/gi)].every((m) => /^(data:image\/|asset:[a-z0-9]+$|#)/i.test(m[1]!.trim()));
export const writeStyle = (s: Record<string, string>): string =>
  Object.entries(s)
    .map(([k, v]) => `${k}: ${v}`)
    .join("; ");

// ── Reading HTML ──

/** Tags that hold nothing. */
export const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
/** Left out with everything in them: they run, load or restyle, and a design is only what is seen. */
const DROP = new Set("script style iframe object embed link meta base noscript template frame frameset applet title head".split(" "));
/** By the name after any prefix: `<svg:script>` in a drawing is a script like any other. */
const dropped = (tag: string): boolean => DROP.has(tag.slice(tag.lastIndexOf(":") + 1).toLowerCase());
const RAW = new Set(["script", "style", "textarea", "title"]);
/** An opening tag that closes the one before it, as a browser reads it. */
const CLOSES: Record<string, string[]> = { li: ["li"], option: ["option"], tr: ["tr", "td", "th"], td: ["td", "th"], th: ["td", "th"], dt: ["dt", "dd"], dd: ["dt", "dd"] };
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", middot: "·", bull: "•", rarr: "→", larr: "←", uarr: "↑", darr: "↓", times: "×", check: "✓", euro: "€", pound: "£", yen: "¥", deg: "°", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };

export function unescapeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, name: string) => {
    if (name[0] !== "#") return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? all;
    const n = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });
}
export const escapeHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string): string => escapeHtml(s).replace(/"/g, "&quot;");

const OK_ATTR = /^[a-zA-Z_][\w:.-]*$/;
/** An attribute a design may keep: nothing that runs, and no address but a link or a picture kept in the design. */
export function okAttr(name: string, value: string): boolean {
  if (!OK_ATTR.test(name) || /^on/i.test(name)) return false;
  const n = name.toLowerCase();
  if (n === "srcdoc" || n === "srcset" || n === "ping" || n === "formaction" || n === "action" || n === "background") return false;
  if (n === "src" || n === "poster" || n === "data") return /^(data:image\/|asset:[a-z0-9]+$)/i.test(value.trim());
  if (n === "href" || n === "xlink:href") {
    // A browser reads an address without its tabs, line breaks and leading spaces, so it is judged that way too.
    const to = [...value].filter((c) => c > " " && c !== "\u007f").join("");
    return !/^[a-z][a-z0-9+.-]*:/i.test(to) || /^(https?|mailto|tel):/i.test(to);
  }
  if (n === "attributename") return !/href|src/i.test(value);
  return true;
}
/** JSON in an attribute, or nothing. */
function readJson<T>(s: string | undefined): T | undefined {
  if (!s) return undefined;
  try {
    const v = JSON.parse(s) as T;
    return v && typeof v === "object" ? v : undefined;
  } catch {
    return undefined;
  }
}
const FX_KINDS: readonly string[] = ["water", "dither", "grain", "glow"];
const within = (v: unknown, lo: number, hi: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const plainColor = (v: unknown): v is string => typeof v === "string" && v.length < 120 && isStyleValue(v) && !/url\(/i.test(v);
export function cleanFx(v: unknown): DesignFx | undefined {
  const f = v as Partial<DesignFx> | undefined;
  if (!f || typeof f !== "object" || !FX_KINDS.includes(f.kind as string)) return undefined;
  return { kind: f.kind!, color: plainColor(f.color) ? f.color : "#2f6bdf", ...(plainColor(f.color2) ? { color2: f.color2 } : {}), amount: within(f.amount, 0, 100, 50), scale: within(f.scale, 0, 100, 50), speed: within(f.speed, 0, 100, 40), ...(f.off === true ? { off: true } : {}) };
}
export function cleanSource(v: unknown): DesignSource | undefined {
  const s = v as Partial<DesignSource> | undefined;
  if (!s || typeof s !== "object" || typeof s.name !== "string" || !/^[\w.$ -]{1,80}$/.test(s.name)) return undefined;
  if (s.from === "affectui") return typeof s.slug === "string" && /^[a-z0-9-]{1,60}$/.test(s.slug) ? { name: s.name, from: "affectui", slug: s.slug } : undefined;
  if (s.from !== "project") return undefined;
  const file = typeof s.file === "string" ? s.file.replace(/\\/g, "/") : "";
  return { name: s.name, from: "project", ...(file && file.length < 400 && !file.startsWith("/") && !/(^|\/)\.\.(\/|$)|[\r\n]|^[a-z]:/i.test(file) ? { file } : {}) };
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Entries of a record that `ok` keeps, a few hundred at most; undefined when none is left. */
function some<T>(v: unknown, ok: (k: string, x: unknown) => T | undefined, most = 400): Record<string, T> | undefined {
  if (!record(v)) return undefined;
  const out = Object.entries(v).slice(0, most).flatMap(([k, x]) => ((y) => (y === undefined ? [] : [[k, y] as const]))(ok(k, x)));
  return out.length ? Object.fromEntries(out) : undefined;
}
const partValue = (v: unknown): PartValue | undefined => (typeof v === "boolean" ? v : typeof v === "string" ? v.slice(0, 100_000) : undefined);
const values = (v: unknown) => some(v, (k, x) => (isDesignId(k) ? partValue(x) : undefined), 60);
const PROP_KINDS: readonly string[] = ["text", "toggle", "choice", "swap"];
/** What one choice has to choose from, at most. */
export const MAX_OPTIONS = 60;
export function cleanMain(v: unknown): DesignMain | undefined {
  if (!record(v)) return undefined;
  if (isDesignId(v.of)) {
    const is = values(v.is);
    return { of: v.of, ...(is ? { is } : {}) };
  }
  const used = new Set<string>();
  const props = (Array.isArray(v.props) ? v.props : []).slice(0, 60).flatMap((x): PartProp[] => {
    if (!record(x) || !isDesignId(x.id) || used.has(x.id) || !PROP_KINDS.includes(x.kind as string) || !line(x.name, 80)) return [];
    used.add(x.id);
    const kind = x.kind as PartPropKind;
    const options = kind === "choice" && Array.isArray(x.options) ? [...new Set(x.options.map((o) => line(o, 80)).filter(Boolean))].slice(0, MAX_OPTIONS) : [];
    if (kind === "choice" && !options.length) return [];
    const said = partValue(x.value);
    const value = kind === "toggle" ? said === true : kind === "choice" ? (options.includes(said as string) ? said! : options[0]!) : kind === "swap" ? (isDesignId(said) ? said : "") : typeof said === "string" ? said : "";
    const on = Array.isArray(x.on) ? x.on.filter(isDesignId).slice(0, 200) : [];
    return [{ id: x.id, name: line(x.name, 80), kind, value, ...(options.length ? { options } : {}), ...(on.length ? { on } : {}) }];
  });
  // The first look has choices too: what each is until a variant says otherwise.
  const is = values(v.is);
  return { ...(props.length ? { props } : {}), ...(is ? { is } : {}) };
}
const patchOf = (v: unknown, ok: (k: string, x: string) => boolean) => some(v, (k, x) => (x === null || (typeof x === "string" && ok(k, x)) ? (x as string | null) : undefined));
const stylePatch = (v: unknown) => patchOf(v, (k, x) => !!x && isStyleValue(x)) as Patch | undefined;
const onlyProps = (p: Patch | undefined): Patch | undefined => some(p, (k, x) => (isStyleProp(k) ? (x as string | null) : undefined));
export function cleanOver(v: unknown): PartOver | undefined {
  if (!record(v)) return undefined;
  const states = some(v.states, (k, x) => ((STATE_NAMES as readonly string[]).includes(k) ? onlyProps(stylePatch(x)) : undefined));
  const attrs = some(patchOf(v.attrs, okAttr), (k, x) => (k.toLowerCase() === "style" || !OK_ATTR.test(k) || /^on/i.test(k) ? undefined : (x as string | null)));
  const style = onlyProps(stylePatch(v.style));
  const [off, fx, motion] = [v.off === null ? null : cleanOff(v.off), v.fx === null ? null : cleanFx(v.fx), v.motion === null ? null : cleanMotion(v.motion)];
  const out: PartOver = {
    ...(typeof v.text === "string" ? { text: v.text.slice(0, 100_000) } : {}),
    ...(typeof v.hidden === "boolean" ? { hidden: v.hidden } : {}),
    ...(attrs ? { attrs } : {}),
    ...(style ? { style } : {}),
    ...(states ? { states } : {}),
    ...(off !== undefined ? { off } : {}),
    ...(fx !== undefined ? { fx } : {}),
    ...(motion !== undefined ? { motion } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}
export function cleanInstance(v: unknown): DesignInstance | undefined {
  if (!record(v) || !isDesignId(v.main)) return undefined;
  const own = values(v.values);
  const over = some(v.over, (k, x) => (isDesignId(k) ? cleanOver(x) : undefined), MAX_NODES);
  const filled = Array.isArray(v.filled) ? [...new Set(v.filled.filter(isDesignId))].slice(0, 200) : [];
  // Elements like any other, so as safe as those; one that waits in one that waits is far enough.
  if (waiting >= 2) v = { ...v, kept: undefined };
  waiting++;
  try {
    const kept = some((v as Record<string, unknown>).kept, (k, x) => (isDesignId(k) && record(x) && x.tag !== "#text" ? (cleanNode(x, new Set(), { n: 2000 }, 0) ?? undefined) : undefined), 100);
    return { main: (v as { main: string }).main, ...(own ? { values: own } : {}), ...(over ? { over } : {}), ...(filled.length ? { filled } : {}), ...(kept ? { kept } : {}) };
  } finally {
    waiting--;
  }
}
let waiting = 0;
/** At most this many of one stack turned off, on one element. */
const MAX_OFF = 40;
export function cleanOff(v: unknown): DesignOff | undefined {
  return some(v, (k, x) => {
    if (!(STACK_PROPS as readonly string[]).includes(k) || !Array.isArray(x)) return undefined;
    const kept = x.slice(0, MAX_OFF).flatMap((i) => {
      if (!record(i) || typeof i.value !== "string" || !i.value || !isStyleValue(i.value)) return [];
      const more = k === "background" ? some(i.more, (p, y) => (/^[a-z-]{1,24}$/.test(p) && typeof y === "string" && y && isStyleValue(y) ? y : undefined)) : undefined;
      return [{ at: Math.round(within(i.at, 0, 400, 0)), value: i.value, ...(more ? { more } : {}) }];
    });
    return kept.length ? kept : undefined;
  }) as DesignOff | undefined;
}
export function cleanExports(v: unknown): DesignExport[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.slice(0, 20).flatMap((x): DesignExport[] => {
    if (!record(x) || !(EXPORT_TYPES as readonly unknown[]).includes(x.type)) return [];
    // A file's name, never a path.
    const name = typeof x.name === "string" ? line(x.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " "), 120) : "";
    return [{ type: x.type as ExportType, scale: within(x.scale, 0.25, 8, 2), ...(typeof x.width === "number" ? { width: Math.round(within(x.width, 16, 8000, 1200)) } : {}), ...(name ? { name } : {}), ...cleanEnd(x.end) }];
  });
  return out.length ? out : undefined;
}
/** What goes after a file's name: nothing a name can't hold, on any system. */
const cleanEnd = (v: unknown): { end?: string } => ((end) => (end ? { end } : {}))(typeof v === "string" ? v.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, "").replace(/\s+/g, " ").trimEnd().replace(/[. ]+$/, "").slice(0, 40) : "");
/** The fields of an element that are Friday's own and say nothing of how it is drawn, by the mark each is written in. */
const MARKED = {
  "data-main": ["main", cleanMain],
  "data-instance": ["instance", cleanInstance],
  "data-off": ["off", cleanOff],
  "data-exports": ["exports", cleanExports],
} as const;
export const KEPT_FIELDS = ["main", "instance", "part", "slot", "off", "exports"] as const;

function nodeOf(tag: string, raw: Record<string, string>, keepIds: ReadonlySet<string> | null): DNode {
  const attrs: Record<string, string> = {};
  const n: DNode = { id: "", tag, attrs, style: {}, children: [] };
  for (const [name, value] of Object.entries(raw)) {
    const l = name.toLowerCase();
    if (l === "style") n.style = readStyle(value);
    else if (l === "data-d") {
      if (isDesignId(value) && (!keepIds || keepIds.has(value))) n.id = value;
    } else if (l === "data-name") n.name = value.trim().slice(0, 80) || undefined;
    else if (l === "data-fx") n.fx = cleanFx(readJson(value));
    else if (l === "data-motion") n.motion = cleanMotion(readJson(value));
    else if (l === "data-component") n.from = cleanSource(readJson(value));
    else if (l === "data-part") isDesignId(value) && (n.part = value);
    else if (l === "data-slot") n.slot = line(value, 80) || undefined;
    else if (Object.hasOwn(MARKED, l)) {
      const [field, clean] = MARKED[l as keyof typeof MARKED];
      Object.assign(n, { [field]: clean(readJson(value)) });
    } else if (l === "data-hidden") n.hidden = true;
    else if (l === "data-locked") n.locked = true;
    else if (/^data-(hover|pressed|focus|disabled)$/.test(l)) {
      const st = readStyle(value);
      if (Object.keys(st).length) (n.states ??= {})[l.slice(5) as StateName] = st;
    } else if (okAttr(name, value)) attrs[name] = value.slice(0, 200_000);
  }
  n.id ||= designId();
  for (const k of ["name", "fx", "motion", "from", ...KEPT_FIELDS] as const) if (n[k] === undefined) delete n[k];
  return n;
}

/**
 * HTML as nodes. Forgiving, and safe to call on a piece of a page as it is being written: a tag still open at the end is closed,
 * half a tag at the end is left out. What runs or loads from elsewhere never comes in. `keepIds`: the ids the text may name
 * (those the coding tool was given); any other gets a new one, and so does the second use of one. `cut`: told when there was more than
 * a design holds, and the rest was left out.
 */
export function readHtml(html: string, keepIds: ReadonlySet<string> | null = null, cut?: () => void): DNode[] {
  const top: DNode[] = [];
  const open: DNode[] = [];
  const used = new Set<string>();
  let count = 0;
  let i = 0;
  const into = () => (open.length ? open[open.length - 1]!.children : top);
  const pre = () => open.some((n) => n.tag === "pre" || n.tag === "textarea" || /^(pre|break-spaces)/.test(n.style["white-space"] ?? ""));
  const text = (raw: string) => {
    if (!raw || count >= MAX_NODES) return;
    let t = unescapeHtml(raw);
    if (!pre()) {
      t = t.replace(/[ \t\r\n\f]+/g, " ");
      if (t === " " && !into().length) return;
    }
    if (!t) return;
    count++;
    into().push({ id: designId("t"), tag: "#text", text: t, attrs: {}, style: {}, children: [] });
  };
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      text(html.slice(i));
      break;
    }
    if (lt > i) text(html.slice(i, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const end = html.indexOf(">", lt);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    const close = /^<\/([a-zA-Z][\w:-]*)\s*>/.exec(html.slice(lt, lt + 80));
    if (close) {
      const name = close[1]!.toLowerCase();
      const at = open.map((n) => n.tag.toLowerCase()).lastIndexOf(name);
      if (at >= 0) open.length = at;
      i = lt + close[0].length;
      continue;
    }
    if (html[lt + 1] === "/") {
      const end = html.indexOf(">", lt);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    const name = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(lt, lt + 80))?.[1];
    if (!name) {
      // The very end may be half a tag still being written; anywhere else a lone "<" is text.
      if (lt >= html.length - 1) break;
      text("&lt;");
      i = lt + 1;
      continue;
    }
    // The attributes, up to the ">" that isn't inside one.
    const raw: Record<string, string> = {};
    let j = lt + 1 + name.length;
    let self = false;
    let whole = false;
    while (j < html.length) {
      while (j < html.length && /[\s/]/.test(html[j]!)) self = html[j++] === "/";
      if (html[j] === ">") {
        whole = true;
        j++;
        break;
      }
      self = false;
      const from = j;
      while (j < html.length && !/[\s=>/]/.test(html[j]!)) j++;
      const key = html.slice(from, j);
      while (j < html.length && /\s/.test(html[j]!)) j++;
      let value = "";
      if (html[j] === "=") {
        j++;
        while (j < html.length && /\s/.test(html[j]!)) j++;
        const q = html[j];
        if (q === '"' || q === "'") {
          const end = html.indexOf(q, j + 1);
          if (end < 0) {
            j = html.length;
            break;
          }
          value = html.slice(j + 1, end);
          j = end + 1;
        } else {
          const vf = j;
          while (j < html.length && !/[\s>]/.test(html[j]!)) j++;
          value = html.slice(vf, j);
        }
      }
      if (key && !(key in raw)) raw[key] = unescapeHtml(value);
      else if (!key) j++;
    }
    if (!whole) break;
    i = j;
    const lower = name.toLowerCase();
    const inSvg = open.some((n) => n.tag === "svg") || lower === "svg";
    if (dropped(lower) && !(inSvg && lower === "title")) {
      if (self || VOID.has(lower)) continue;
      const end = new RegExp(`</${lower}\\s*>`, "i").exec(html.slice(i));
      if (!end) {
        // A page's head closes nothing here when it was left open; anything else open to the end is dropped whole.
        break;
      }
      i += end.index + end[0].length;
      continue;
    }
    // A whole page's own wrappers: only what is in them is the design.
    if (lower === "html" || lower === "body") {
      const n = nodeOf("div", raw, keepIds);
      if (lower === "body" && Object.keys(n.style).length && !used.has(n.id)) {
        into().push(n);
        used.add(n.id);
        open.push(n);
      }
      continue;
    }
    if (++count > MAX_NODES) {
      cut?.();
      break;
    }
    for (const c of CLOSES[lower] ?? []) {
      const at = open.map((n) => n.tag).lastIndexOf(c);
      const fence = Math.max(...["ul", "ol", "table", "select", "dl"].map((t) => open.map((n) => n.tag).lastIndexOf(t)));
      if (at > fence) open.length = at;
    }
    const n = nodeOf(inSvg ? name : lower, raw, keepIds);
    if (used.has(n.id)) n.id = designId();
    used.add(n.id);
    into().push(n);
    if (self && inSvg) continue;
    if (VOID.has(lower)) continue;
    if (RAW.has(lower)) {
      const end = new RegExp(`</${lower}\\s*>`, "i").exec(html.slice(i));
      const body = html.slice(i, end ? i + end.index : undefined);
      open.push(n);
      text(body);
      open.pop();
      if (!end) break;
      i += end.index + end[0].length;
      continue;
    }
    if (open.length < 200) open.push(n);
  }
  return onlySpacesThatShow(top);
}
const INLINE = new Set("a abbr b br code em i img kbd label mark q s small span strong sub sup time u".split(" "));
/** Whether it sits in a line, with words before and after it: "Go <b>Pro</b>". */
function inLine(n: DNode): boolean {
  if (n.tag === "#text") return true;
  if (/^(absolute|fixed)$/.test(n.style.position ?? "") || /^(left|right)$/.test(n.style.float ?? "")) return false;
  const d = n.style.display;
  return d ? d.startsWith("inline") : INLINE.has(n.tag) || /^(svg|button|input|select|textarea)$/.test(n.tag);
}
/**
 * Leaves out the spaces that are only how a page was laid out in its file, and keeps those between words, as a browser does: the
 * one in "Go<b> Pro</b>", and the line break between two words each in a tag of its own. `joins`: words come right before these.
 */
function onlySpacesThatShow(kids: DNode[], parent: DNode | null = null, joins = false): DNode[] {
  if (parent && (parent.tag === "pre" || parent.tag === "textarea" || /^(pre|break-spaces)/.test(parent.style["white-space"] ?? ""))) return kids;
  // Each thing in a row or a grid is on its own there: spaces between them are never drawn.
  const apart = /flex|grid/.test(parent?.style.display ?? "") || parent?.tag === "svg";
  const out: DNode[] = [];
  /** Words, or something in a line, right before, that don't end in a space already. */
  let after = joins && !apart;
  kids.forEach((n, i) => {
    if (n.tag === "#text") {
      const next = kids[i + 1];
      const text = after ? n.text! : n.text!.replace(/^ /, "");
      if (!text || (text === " " && (apart || !next || next.tag === "br" || !inLine(next)))) return;
      if (text !== n.text) n.text = text;
      after = !apart && !text.endsWith(" ");
    } else {
      n.children = onlySpacesThatShow(n.children, n, after && inLine(n));
      after = !apart && inLine(n) && n.tag !== "br" && !/ $/.test(textOf(n));
    }
    out.push(n);
  });
  return out.length === kids.length ? kids : out;
}

/** One node to stand for what was read: the element itself, or a box around several. Text alone becomes a line of it. */
export function oneRoot(nodes: DNode[]): DNode | null {
  const real = nodes.filter((n) => n.tag !== "#text" || n.text!.trim());
  if (!real.length) return null;
  if (real.length === 1 && real[0]!.tag !== "#text") return real[0]!;
  return { id: designId(), tag: "div", attrs: {}, style: real.every((n) => n.tag === "#text") ? {} : { display: "flex", "flex-direction": "column" }, children: real };
}

// ── Writing HTML ──

export interface WriteOpts {
  /**
   * Friday's own marks (ids, names, states, effects): on for a coding tool that will edit it, and for the board. "all" has what only
   * Friday reads too (KEPT_FIELDS), for a copy that comes back whole; a tool needn't be told, and what it leaves out stays (keepOwn).
   */
  marks?: boolean | "all";
  /** Line breaks and indents, for reading. */
  pretty?: boolean;
  /** Leave out what is hidden (the board draws it hidden instead). */
  visible?: boolean;
  /** Pictures by id, in place of asset:ID. */
  assets?: DesignAssets;
  /** Added to an element's attributes as it is written: the exporters' class names. */
  attrs?: (n: DNode) => Record<string, string>;
  /** Without the style attribute: the exporters write rules instead. */
  noStyle?: boolean;
}

export function writeHtml(n: DNode, o: WriteOpts = {}, depth = 0): string {
  if (n.tag === "#text") return escapeHtml(n.text ?? "");
  if (o.visible && n.hidden) return "";
  /** A picture where a style is written, in a state and in what is turned off too: a copy has to bring all of them. */
  const asset = (v: string) => (o.assets ? v.replace(/asset:([a-z0-9]+)/g, (all, id: string) => o.assets![id] ?? all) : v);
  const at: string[] = [];
  const put = (k: string, v: string) => at.push(v === "" ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`);
  for (const [k, v] of Object.entries({ ...n.attrs, ...o.attrs?.(n) })) put(k, asset(v));
  if (!o.noStyle && Object.keys(n.style).length) put("style", asset(writeStyle(n.style)));
  if (o.marks) {
    put("data-d", n.id);
    if (n.name) put("data-name", n.name);
    for (const s of STATE_NAMES) if (n.states?.[s] && Object.keys(n.states[s]!).length) put(`data-${s}`, asset(writeStyle(n.states[s]!)));
    if (n.fx) put("data-fx", JSON.stringify(n.fx));
    if (n.motion) put("data-motion", JSON.stringify(n.motion));
    if (n.from) put("data-component", JSON.stringify(n.from));
    if (n.hidden) put("data-hidden", "");
    if (n.locked) put("data-locked", "");
  }
  if (o.marks === "all") {
    if (n.part) put("data-part", n.part);
    if (n.slot) put("data-slot", n.slot);
    for (const [mark, [field]] of Object.entries(MARKED)) if (n[field]) put(mark, asset(JSON.stringify(n[field])));
  }
  const head = `<${n.tag}${at.join("")}`;
  if (VOID.has(n.tag)) return `${head}>`;
  if (!n.children.length) return `${head}></${n.tag}>`;
  // Broken over lines only where a line break can't show as a space: nothing in it is text or sits in a line of text.
  const block = o.pretty && n.tag !== "pre" && n.tag !== "textarea" && n.children.every((c) => c.tag !== "#text" && !INLINE.has(c.tag));
  const kids = n.children.map((c) => writeHtml(c, o, depth + 1)).filter(Boolean);
  if (!block) return `${head}>${kids.join("")}</${n.tag}>`;
  const pad = "  ".repeat(depth + 1);
  return `${head}>\n${kids.map((k) => pad + k).join("\n")}\n${"  ".repeat(depth)}</${n.tag}>`;
}

// ── CSS a style attribute can't hold: states, motion ──

const PSEUDO: Record<StateName, string> = { hover: ":hover", pressed: ":active", focus: ":focus-visible", disabled: ":disabled" };

/**
 * The rules for a tree's states and motion. `selector` says how an element is found (`[data-d="…"]` on the board, a class in the
 * code). `force`: the board also shows a state while it is edited, through a data-force attribute. A state's values win over the
 * element's own style attribute, so they are !important on the board; the exported code has rules for both and needs none.
 * `within`: what the pointer brings about counts only inside this (a selector), so a design being worked on keeps still.
 */
export function stateCss(root: DNode, selector: (n: DNode) => string, o: { force?: boolean; important?: boolean; within?: string } = {}): string {
  const out: string[] = [];
  const frames = new Map<string, string>();
  const turns = new Map<string, Lent | null>();
  const body = (s: Record<string, string>) =>
    Object.entries(s)
      .map(([k, v]) => `${k}: ${v}${o.important ? " !important" : ""};`)
      .join(" ");
  walk(root, (n) => {
    if (n.tag === "#text") return;
    const sel = selector(n);
    const m = n.motion;
    if ((m?.hover || m?.press || n.states) && !saysTransition(n.style)) out.push(`${sel} { transition: all ${timeCss(restTiming(m))}; }`);
    for (const t of lentTo(n) ?? []) turns.set(t.node.id, t.lent);
    const plays = animsOf(m, n.style, turns.get(n.id));
    for (const a of plays) frames.set(frameName(a), framesCss(frameName(a), a.frames));
    if (plays.length) out.push(`${sel} { animation: ${plays.map((a) => `${frameName(a)} ${a.how}`).join(", ")}; }`);
    for (const s of STATE_NAMES) {
      const all = { ...stateMove(n, s), ...n.states?.[s] };
      if (!Object.keys(all).length) continue;
      // Turned off is how it is, not something done to it. :where weighs nothing, so the order of the states stays what decides.
      out.push(`${o.within && s !== "disabled" ? `:where(${o.within}) ` : ""}${sel}${PSEUDO[s]}${o.force ? `, ${sel}[data-force~="${s}"]` : ""} { ${body(all)} }`);
    }
  });
  out.push(...frames.values());
  if (out.length) out.push(`@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }`);
  return out.join("\n");
}
/**
 * What a design is drawn under, on the board and in its picture: sizes that count the padding, no margins but its own, and controls
 * in the text's own font, as nearly every project's reset has it. It weighs nothing (:where), so an element's own style wins.
 */
export const BASE_CSS = `:where(*, ::before, ::after) { box-sizing: border-box; } :where(body, h1, h2, h3, h4, h5, h6, p, figure, blockquote, dl, dd, ul, ol, pre, fieldset) { margin: 0; } :where(button, input, select, textarea) { margin: 0; font: inherit; }`;
export const tokensCss = (tokens: DesignToken[]): string => {
  const ok = tokens.filter((t) => /^--[\w-]+$/.test(t.name) && isStyleValue(t.value));
  return ok.length ? `:root { ${ok.map((t) => `${t.name}: ${t.value};`).join(" ")} }` : "";
};

// ── Finding and changing nodes (never in place) ──

/** Every node, parents first. Return false to leave out what is in one. */
export function walk(n: DNode, fn: (n: DNode, parent: DNode | null, depth: number) => void | false, parent: DNode | null = null, depth = 0): void {
  if (fn(n, parent, depth) === false) return;
  for (const c of n.children) walk(c, fn, n, depth + 1);
}
export function findNode(root: DNode, id: string): DNode | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const hit = findNode(c, id);
    if (hit) return hit;
  }
  return null;
}
/** From the root down to it, both included; empty when it isn't there. */
export function pathTo(root: DNode, id: string): DNode[] {
  if (root.id === id) return [root];
  for (const c of root.children) {
    const rest = pathTo(c, id);
    if (rest.length) return [root, ...rest];
  }
  return [];
}
export const parentOf = (root: DNode, id: string): DNode | null => pathTo(root, id).at(-2) ?? null;
/** The name an element goes by in its component, the same in every variant and instance of it. */
export const partOf = (n: Pick<DNode, "id" | "part">): string => n.part ?? n.id;
/** The tree with one node changed; every other node is the same object, so what didn't change isn't drawn again. */
export function mapNode(root: DNode, id: string, fn: (n: DNode) => DNode | DNode[] | null): DNode {
  const step = (n: DNode): DNode => {
    let changed = false;
    const kids: DNode[] = [];
    for (const c of n.children) {
      if (c.id === id) {
        const r = fn(c);
        changed = true;
        if (Array.isArray(r)) kids.push(...r);
        else if (r) kids.push(r);
      } else {
        const next = changed ? c : step(c);
        if (next !== c) changed = true;
        kids.push(next);
      }
    }
    return changed ? { ...n, children: kids } : n;
  };
  if (root.id !== id) return step(root);
  const r = fn(root);
  return r && !Array.isArray(r) ? r : root;
}
/** A copy with new ids all through. A component copied with its instances or its variants in it: those are the copy's. */
export function freshIds(n: DNode): DNode {
  const now = new Map<string, string>();
  const step = (x: DNode): DNode => {
    const id = designId(x.tag === "#text" ? "t" : "n");
    now.set(x.id, id);
    return { ...x, id, children: x.children.map(step) };
  };
  return withIds(step(n), now);
}
/** A tree with what its components say of other elements said by the ids those have now. The same tree when it says nothing of them. */
export function withIds(n: DNode, now: ReadonlyMap<string, string>): DNode {
  if (!now.size) return n;
  const to = (id: string) => now.get(id) ?? id;
  // A component put in place of another, by a setting.
  const worth = <T,>(v: T): T => (typeof v === "string" ? (to(v) as T) : v);
  /** `inside`: in an instance, whose component was copied too, or wasn't. */
  const step = (x: DNode, inside?: boolean): DNode => {
    const kids = x.children.map((c) => step(c, x.instance ? now.has(x.instance.main) : inside));
    let out = kids.every((k, i) => k === x.children[i]) ? x : { ...x, children: kids };
    if (x.part && now.has(x.part) && inside !== false) out = { ...out, part: to(x.part) };
    if (x.main) out = { ...out, main: { ...x.main, ...(x.main.of ? { of: to(x.main.of) } : {}), ...(x.main.props ? { props: x.main.props.map((p) => ({ ...p, ...(p.on ? { on: p.on.map(to) } : {}), ...(p.kind === "swap" ? { value: worth(p.value) } : {}) })) } : {}) } };
    if (x.instance) {
      const { main, over, filled, values, kept } = x.instance;
      // Its changes are by the elements of its component: they have other ids only when that was copied too.
      const of = (k: string) => (now.has(main) || inside ? to(k) : k);
      out = {
        ...out,
        instance: {
          ...x.instance,
          main: to(main),
          ...(values ? { values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, worth(v)])) } : {}),
          ...(over ? { over: Object.fromEntries(Object.entries(over).map(([k, v]) => [now.has(main) ? to(k) : k, v])) } : {}),
          ...(filled ? { filled: filled.map(of) } : {}),
          ...(kept ? { kept: Object.fromEntries(Object.entries(kept).map(([k, v]) => [now.has(main) ? to(k) : k, step(v, now.has(main))])) } : {}),
        },
      };
    }
    return out;
  };
  return step(n);
}
export function allIds(doc: Pick<DesignDoc, "frames">): Set<string> {
  const out = new Set<string>();
  for (const f of doc.frames) walk(f.root, (n) => void out.add(n.id));
  return out;
}
export const textOf = (n: DNode): string => (n.tag === "#text" ? (n.text ?? "") : n.children.map(textOf).join(""));
/** Its words are all there is in it: edited by typing, and listed as one line. */
export const isTextNode = (n: DNode): boolean => n.tag !== "#text" && n.children.length > 0 && n.children.every((c) => c.tag === "#text");

const TAG_NAMES: Record<string, string> = { button: "Button", a: "Link", img: "Picture", input: "Field", textarea: "Text box", select: "Menu", svg: "Icon", nav: "Navigation", header: "Header", footer: "Footer", main: "Main", section: "Section", aside: "Side", form: "Form", ul: "List", ol: "List", li: "Item", table: "Table", label: "Label", video: "Video", hr: "Line" };
/** What the layers list calls it: its own name, the component it stands for, its words, or what kind of thing it is. */
export function layerName(n: DNode): string {
  if (n.name) return n.name;
  if (n.from) return n.from.name;
  const t = textOf(n).trim().replace(/\s+/g, " ");
  if (isTextNode(n) && t) return t.length > 40 ? `${t.slice(0, 39)}…` : t;
  if (/^h[1-6]$/.test(n.tag)) return "Heading";
  if (TAG_NAMES[n.tag]) return TAG_NAMES[n.tag]!;
  const d = n.style.display ?? "";
  if (d.includes("flex")) return (n.style["flex-direction"] ?? "row").startsWith("column") ? "Stack" : "Row";
  if (d.includes("grid")) return "Grid";
  return n.children.length ? "Group" : "Box";
}

// ── Reading a saved or sent design back ──

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, or: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(1e6, Math.max(-1e6, v)) * 100) / 100 : or);
function cleanStyles(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (isStyleProp(k) && typeof x === "string" && x && isStyleValue(x)) out[k] = x;
  return out;
}
function cleanNode(v: unknown, used: Set<string>, left: { n: number }, depth: number): DNode | null {
  const r = v as Partial<DNode> | null;
  if (!r || typeof r !== "object" || depth > 200 || --left.n < 0) return null;
  const tag = str(r.tag, 40);
  const id = isDesignId(r.id) && !used.has(r.id) ? r.id : designId();
  used.add(id);
  if (tag === "#text") return { id, tag, text: str(r.text, 100_000), attrs: {}, style: {}, children: [] };
  if (!/^[a-zA-Z][\w:-]*$/.test(tag) || (dropped(tag) && tag !== "title")) return null;
  const attrs: Record<string, string> = {};
  if (r.attrs && typeof r.attrs === "object") for (const [k, x] of Object.entries(r.attrs)) if (typeof x === "string" && k.toLowerCase() !== "style" && okAttr(k, x)) attrs[k] = x.slice(0, 200_000);
  const n: DNode = { id, tag, attrs, style: cleanStyles(r.style), children: [] };
  if (r.name) n.name = str(r.name, 80);
  const states: DNode["states"] = {};
  for (const s of STATE_NAMES) {
    const st = cleanStyles(r.states?.[s]);
    if (Object.keys(st).length) states[s] = st;
  }
  if (Object.keys(states).length) n.states = states;
  const fx = cleanFx(r.fx);
  if (fx) n.fx = fx;
  const motion = cleanMotion(r.motion);
  if (motion) n.motion = motion;
  const from = cleanSource(r.from);
  if (from) n.from = from;
  if (r.hidden) n.hidden = true;
  if (r.locked) n.locked = true;
  if (isDesignId(r.part)) n.part = r.part;
  const slot = line(r.slot, 80);
  if (slot) n.slot = slot;
  for (const [field, clean] of Object.values(MARKED)) {
    const v = clean(r[field]);
    if (v) Object.assign(n, { [field]: v });
  }
  if (!VOID.has(tag) && Array.isArray(r.children)) for (const c of r.children) {
    const k = cleanNode(c, used, left, depth + 1);
    if (k) n.children.push(k);
  }
  return n;
}
/** What a page or a coding tool sent, made whole and safe: nothing is trusted to have come from the board. */
export function cleanFrames(v: unknown): DesignFrame[] {
  if (!Array.isArray(v)) return [];
  const used = new Set<string>();
  const frames = new Set<string>();
  const left = { n: MAX_NODES };
  return v.slice(0, MAX_FRAMES).flatMap((x) => {
    const f = x as Partial<DesignFrame> | null;
    const root = f && typeof f === "object" ? cleanNode(f.root, used, left, 0) : null;
    if (!f || !root || root.tag === "#text") return [];
    const id = isDesignId(f.id) && !frames.has(f.id) ? f.id : designId("f");
    frames.add(id);
    const side = (n: unknown) => (n === null || n === undefined ? null : Math.max(8, Math.min(20_000, num(n, 320))));
    return [{ id, name: str(f.name, 120).trim() || "Frame", x: num(f.x, 0), y: num(f.y, 0), w: side(f.w), h: side(f.h), root, ...guidesOf(f) }];
  });
}
const MAX_TOKENS = 600;
export function cleanTokens(v: unknown): DesignToken[] {
  if (!Array.isArray(v)) return [];
  // More than it keeps: the design's own are nowhere else, a project's are read again from the project.
  const room = v.length > MAX_TOKENS ? MAX_TOKENS - Math.min(MAX_TOKENS, v.filter((x) => (x as DesignToken | null)?.own).length) : v.length;
  let [own, others] = [0, 0];
  return v.filter((x) => ((x as DesignToken | null)?.own ? own++ < MAX_TOKENS : others++ < room)).flatMap((x) => {
    const t = x as Partial<DesignToken> | null;
    if (!t || typeof t.name !== "string" || !/^--[\w-]{1,80}$/.test(t.name) || typeof t.value !== "string" || !t.value || !isStyleValue(t.value)) return [];
    return [{ name: t.name, value: t.value, kind: (TOKEN_KINDS as readonly unknown[]).includes(t.kind) ? t.kind! : "other", ...(typeof t.file === "string" ? { file: t.file.slice(0, 400) } : {}), ...(t.own ? { own: true } : {}) }];
  });
}
export function cleanNotes(v: unknown): DesignNote[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 500).flatMap((x) => {
    const n = x as Partial<DesignNote> | null;
    if (!n || typeof n.text !== "string" || !n.text.trim() || !isDesignId(n.frame)) return [];
    return [{ id: isDesignId(n.id) ? n.id : designId("c"), frame: n.frame, ...(isDesignId(n.node) ? { node: n.node } : {}), x: num(n.x, 0), y: num(n.y, 0), text: n.text.slice(0, 4000), by: str(n.by, 120), at: typeof n.at === "number" ? n.at : Date.now(), ...(n.done ? { done: true } : {}) }];
  });
}
export function cleanUses(v: unknown): DesignUse[] {
  if (!Array.isArray(v)) return [];
  return v.slice(-50).flatMap((x) => {
    const u = x as Partial<DesignUse> | null;
    if (!u || typeof u.sid !== "string" || !u.sid || typeof u.invite !== "string") return [];
    return [{ id: isDesignId(u.id) ? u.id : designId("u"), sid: u.sid.slice(0, 200), invite: u.invite.slice(0, 200), title: str(u.title, 200) || "Thread", frames: Array.isArray(u.frames) ? u.frames.filter(isDesignId).slice(0, 200) : [], at: typeof u.at === "number" ? u.at : Date.now() }];
  });
}
