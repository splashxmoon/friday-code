/**
 * The board's inside: what the page and its sandboxed frame say to each other, and the script that runs in the frame.
 *
 * `boardFrame` is a real function, handed to the frame as text (its toString()), so it is type checked, read and minified like the
 * rest of the app. That holds only while it uses nothing from outside itself: everything it needs comes in through its
 * arguments. test/design-board.test.ts builds it as the app's own build does and fails if a name from outside gets in.
 *
 * The frame draws the design, and does what has to answer the hand at once: pan, zoom, picking, handles, guides, typing. It holds
 * no truth: a drag is only shown there, and ends as one message the page turns into one edit, which comes back as a new drawing.
 */
import { bandsOf, type DesignGuide, type DesignPage, type PulledLines } from "../../design-guides.js";
import { BASE_CSS, isDesignId, stateCss, walk, type DesignDoc, type DesignFrame, type DesignSelection, type DNode, type StateName } from "../../design-model.js";
import { boardGuides, type Snap } from "./board-guides.js";
import { BOARD_ONLY, commandsOf, keysOf, type BoardCommand } from "./commands.js";
import { FX_RUNTIME } from "./fx-runtime.js";
import { MARKER_CSS } from "../../design-marker.js";
import type { Rich } from "../../design-arrange.js";
import { MEASURED_PROPS, type BoardTool, type Measured, type ShotType } from "./types.js";
import type { BoardWork } from "./working.js";

// ── What the page says ──

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** One element as the frame keeps it: itself, and its children by id. */
export interface NodePatch {
  id: string;
  tag: string;
  svg?: true;
  text?: string;
  attrs?: Record<string, string>;
  style?: Record<string, string>;
  /** The effect as JSON, as fx-runtime.ts reads it. */
  fx?: string;
  /** It comes in once it is in view; "each": what is in it does, one by one. */
  wait?: "self" | "each";
  hidden?: true;
  locked?: true;
  kids: string[];
}
export interface FrameLine {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number | null;
  h: number | null;
  root: string;
  guides: DesignGuide[] | undefined;
  lines: PulledLines | undefined;
}
export interface Drawing {
  frames: FrameLine[];
  /** Only what is new or changed since the last drawing. */
  nodes: NodePatch[];
  gone: string[];
  /** States and motion, a sheet a frame; only the frames whose tree changed. */
  css: Record<string, string>;
}
export interface BoardLook {
  dark: boolean;
  /** Friday's own colours, for what is drawn over the design. */
  line: string;
  acc: string;
  soft: string;
  muted: string;
  dot: string;
  font: string;
  /** What the rulers are drawn on, and the line along them. */
  back: string;
  edge: string;
}
export interface BoardMark {
  id: string;
  n: number;
  frame: string;
  node?: string;
  x: number;
  y: number;
  text: string;
}
export interface BoardState {
  sel: DesignSelection;
  hover: string | null;
  /** The last pick or hover the page had heard of when it said this: what the frame has picked since then stands. */
  heard: number;
  tool: BoardTool;
  /** What a click puts down next, by name: a component. */
  placing: string | null;
  state: StateName | null;
  playing: boolean;
  notes: BoardMark[];
  /** The note whose card is open. */
  note: string | null;
  /** Too narrow for handles: it pans, picks and zooms, and changes nothing. */
  readOnly: boolean;
  /** What is dragged may end up between two pixels. */
  loose: boolean;
  /** Lines between the pixels, once they are big enough to have some. */
  grid: boolean;
  /** The frames' guides drawn, the rulers and the lines pulled out of them, and the page behind the frames. */
  guides: boolean;
  rulers: boolean;
  page: DesignPage | null;
  /** A coding tool at work: what it is making or changing, the piece of it being written, and the words for that. With nothing yet to point at, the words alone. */
  work: BoardWork | null;
}
export type BoardAsk = { what: "measure"; ids: string[] } | { what: "shot"; frame: string; node?: string; scale?: number; type?: ShotType };
export type ToBoard =
  | { t: "look"; look: BoardLook }
  | { t: "css"; tokens: string; fonts: string }
  | { t: "assets"; assets: Record<string, string> }
  /** One element's picture as it would be, while a slider is dragged; null: as the design has it. */
  | { t: "try"; id: string; asset: string; data: string | null }
  /** `view`: only with a design's first drawing: where the board was left, or null for all of it in view. */
  | ({ t: "draw"; view?: { x: number; y: number; z: number } | null } & Drawing)
  | { t: "state"; state: BoardState }
  /** The edit a drag asked for is made (or came to nothing): what was only shown can go. */
  | { t: "settled" }
  /** `still`: only when nobody has moved the view since it last showed everything. */
  | { t: "fit"; to: "all" | "selection" | { frame: string }; still?: boolean }
  | { t: "zoom"; z: number }
  | { t: "type"; id: string; all?: boolean; fresh?: boolean }
  | { t: "hold"; on: boolean }
  /** The pointer is somewhere else in the app. */
  | { t: "away" }
  | { t: "carry"; at: { x: number; y: number } | null }
  | { t: "drop"; x: number; y: number }
  /** Plays what one of them does, once, while the rest keeps still (motion-play.ts). */
  | { t: "play"; play: Playing | null }
  | { t: "ask"; id: number; ask: BoardAsk };

/** A move being shown: the rules it is played by, whom they are for, and when each is put in which state. */
export interface Playing {
  css: string;
  on: string[];
  steps: { at: number; ids: string[]; state: string }[];
  ms: number;
}

// ── What the frame says ──

export interface Landing {
  frame: string;
  parent: string;
  /** Before the child that is there now. */
  index: number;
  /** In a box with no flow of its own: where in it, from its corner. */
  free: { x: number; y: number } | null;
}
export type BoardEdit =
  | { op: "move"; ids: string[]; parent: string; index: number; copy: boolean }
  | { op: "style"; label: string; patches: { id: string; patch: Record<string, string | null> }[] }
  | { op: "frames"; label: string; patches: { id: string; patch: Partial<Record<"x" | "y" | "w" | "h", number>> }[]; copy: boolean }
  | { op: "name"; id: string; name: string }
  | { op: "text"; id: string; text: string; fresh: boolean }
  /** Words with parts of their own: bold, slanted, a link. */
  | { op: "rich"; id: string; kids: Rich[] }
  /** Placed by left and top, in the box they were in or another. `hold`: that box is to be what left and top count from. */
  | { op: "free"; parent: string; patches: { id: string; patch: Record<string, string | null> }[]; hold: boolean; copy: boolean }
  /** Dragged off their frame onto the ground. */
  | { op: "out"; items: { id: string; box: Box }[]; copy: boolean }
  /** A line pulled out of a ruler (`from` null), moved, or taken away (`to` null): on a frame, or on the page around them. */
  | { op: "line"; axis: "x" | "y"; from: { frame: string | null; at: number } | null; to: { frame: string | null; at: number } | null }
  /** A handle pressed twice: as big as what is in it, or as there is room for. */
  /** A picture shown through a smaller window. `box`: the window's size and place, `pic`: where in it the picture lies, in parts of the window. */
  | { op: "crop"; id: string; box: Record<string, string | null>; pic: Box }
  | { op: "fit"; how: "fit" | "fill"; axis: "both" | "width" | "height" }
  /** Something put down by the tool in hand. `drawn`: dragged to a size, rather than a click. */
  | { op: "place"; at: Landing | null; box: Box; drawn: boolean }
  /** `at`: where that is in the frame's window, for the card that is written on. */
  | { op: "note"; frame: string; node: string | null; x: number; y: number; at: { x: number; y: number } };
/** How the arrow keys move an element: along its parent's flow, or by its own left and top. */
export interface Footing {
  free: boolean;
  axis: "row" | "column" | "both";
  back: boolean;
  left: number;
  top: number;
}
export type FromBoard =
  | { t: "ready" }
  | { t: "press" }
  /** `n` counts the picks and hovers, so the page can say which it had heard of. */
  | { t: "pick"; sel: DesignSelection; n: number }
  | { t: "hover"; id: string | null; n: number }
  | { t: "view"; x: number; y: number; z: number }
  | { t: "measured"; m: Measured | null; feet: Record<string, Footing> }
  | { t: "key"; cmd: BoardCommand }
  | { t: "appKey"; key: string; code: string; meta: boolean; ctrl: boolean; shift: boolean; alt: boolean }
  | { t: "edit"; edit: BoardEdit }
  /** `keyed`: asked for with a key, at what is selected. `under`: all that is under the pointer, the nearest first. `list`: that is what was asked for. */
  | { t: "menu"; x: number; y: number; keyed: boolean; under: string[]; list: boolean }
  | { t: "openNote"; id: string; x: number; y: number }
  | { t: "noteAt"; x: number; y: number }
  | { t: "clip"; cut: boolean }
  /** What was being typed in was taken out by something else: the words there were. */
  | { t: "lost"; text: string }
  /** Some of what was selected stayed where it was. `placed`: those that moved are placed by hand, those that stayed are not. */
  | { t: "stayed"; placed: boolean }
  | { t: "paste"; html: string; text: string; files: File[] }
  /** Dropped on the board: pictures, or a piece of a page. */
  | { t: "files"; html: string; text: string; files: File[]; at: Landing | null; x: number; y: number }
  | { t: "answer"; id: number; value?: unknown; error?: string };

const COMMANDS: ReadonlySet<string> = new Set(commandsOf().map(([name]) => name));
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7;
const id = (v: unknown): v is string => isDesignId(v);
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const ids = (v: unknown): v is string[] => Array.isArray(v) && v.length < 7000 && v.every(id);
const box = (v: unknown): v is Box => obj(v) && num(v.x) && num(v.y) && num(v.w) && num(v.h);
const landing = (v: unknown): v is Landing | null => v === null || (obj(v) && id(v.frame) && id(v.parent) && num(v.index) && (v.free === null || (obj(v.free) && num(v.free.x) && num(v.free.y))));
const lineAt = (v: unknown): boolean => v === null || (obj(v) && (v.frame === null || id(v.frame)) && num(v.at));
const files = (v: unknown): v is File[] => Array.isArray(v) && v.length <= 40 && v.every((f) => typeof Blob !== "undefined" && f instanceof Blob);
const list = (v: unknown, ok: (x: Record<string, unknown>) => boolean): boolean => Array.isArray(v) && v.length < 7000 && v.every((x) => obj(x) && id(x.id) && ok(x));
const stylePatch = (v: unknown): v is Record<string, string | null> => obj(v) && Object.entries(v).every(([k, x]) => /^[a-z-]{1,40}$/.test(k) && (x === null || (typeof x === "string" && /^[\w .()%+*/-]{0,120}$/.test(x))));

const rich = (v: unknown, deep = 0): v is Rich[] =>
  Array.isArray(v) &&
  v.length < 4000 &&
  deep < 30 &&
  v.every((k) => (typeof k === "string" ? k.length <= 100_000 : obj(k) && (k.d === undefined || id(k.d)) && (k.tag === undefined || (typeof k.tag === "string" && /^[a-z]{1,8}$/.test(k.tag))) && (k.href === undefined || (typeof k.href === "string" && k.href.length < 4000)) && (k.style === undefined || stylePatch(k.style)) && rich(k.kids, deep + 1)));

function editOk(v: unknown): v is BoardEdit {
  if (!obj(v)) return false;
  switch (v.op) {
    case "move":
      return ids(v.ids) && id(v.parent) && num(v.index) && typeof v.copy === "boolean";
    case "style":
      return typeof v.label === "string" && v.label.length < 40 && list(v.patches, (p) => stylePatch(p.patch));
    case "frames":
      return typeof v.label === "string" && v.label.length < 40 && typeof v.copy === "boolean" && list(v.patches, (p) => obj(p.patch) && Object.entries(p.patch).every(([k, x]) => /^[xywh]$/.test(k) && num(x)));
    case "free":
      return id(v.parent) && typeof v.hold === "boolean" && typeof v.copy === "boolean" && list(v.patches, (p) => stylePatch(p.patch));
    case "crop":
      return id(v.id) && stylePatch(v.box) && box(v.pic);
    case "fit":
      return (v.how === "fit" || v.how === "fill") && (v.axis === "both" || v.axis === "width" || v.axis === "height");
    case "line":
      return (v.axis === "x" || v.axis === "y") && lineAt(v.from) && lineAt(v.to) && !(v.from === null && v.to === null);
    case "name":
      return id(v.id) && typeof v.name === "string" && v.name.length <= 200;
    case "text":
      return id(v.id) && typeof v.text === "string" && v.text.length <= 100_000 && typeof v.fresh === "boolean";
    case "rich":
      return id(v.id) && rich(v.kids);
    case "out":
      return list(v.items, (x) => box(x.box)) && typeof v.copy === "boolean";
    case "place":
      return landing(v.at) && box(v.box) && typeof v.drawn === "boolean";
    case "note":
      return id(v.frame) && (v.node === null || id(v.node)) && num(v.x) && num(v.y) && obj(v.at) && num(v.at.x) && num(v.at.y);
  }
  return false;
}
function measuredOk(v: unknown): v is Measured | null {
  return v === null || (obj(v) && id(v.id) && box(v) && obj(v.css) && Object.values(v.css).every((x) => typeof x === "string"));
}
/** What the frame sent, or null when it isn't something the board says. The frame is never believed further than this. */
export function readBoardMessage(v: unknown): FromBoard | null {
  if (!obj(v) || v.dz !== 1) return null;
  const m = v as Record<string, unknown> & { t: string };
  const ok = (() => {
    switch (m.t) {
      case "ready":
      case "press":
        return true;
      case "pick":
        return obj(m.sel) && (m.sel.frame === null || id(m.sel.frame)) && ids(m.sel.nodes) && (m.sel.frames === undefined || ids(m.sel.frames)) && num(m.n);
      case "hover":
        return (m.id === null || id(m.id)) && num(m.n);
      case "view":
        return num(m.x) && num(m.y) && num(m.z) && m.z > 0;
      case "measured":
        return measuredOk(m.m) && obj(m.feet) && Object.entries(m.feet).every(([k, f]) => id(k) && obj(f) && typeof f.free === "boolean" && num(f.left) && num(f.top));
      case "key":
        return typeof m.cmd === "string" && COMMANDS.has(m.cmd);
      case "appKey":
        return typeof m.key === "string" && m.key.length <= 20 && typeof m.code === "string" && m.code.length <= 30;
      case "edit":
        return editOk(m.edit);
      case "menu":
        return num(m.x) && num(m.y) && typeof m.keyed === "boolean" && ids(m.under) && typeof m.list === "boolean";
      case "noteAt":
        return num(m.x) && num(m.y);
      case "openNote":
        return id(m.id) && num(m.x) && num(m.y);
      case "clip":
        return typeof m.cut === "boolean";
      case "lost":
        return typeof m.text === "string" && m.text.length <= 100_000;
      case "stayed":
        return typeof m.placed === "boolean";
      case "paste":
        return typeof m.html === "string" && typeof m.text === "string" && files(m.files);
      case "files":
        return typeof m.html === "string" && typeof m.text === "string" && files(m.files) && landing(m.at) && num(m.x) && num(m.y);
      case "answer":
        return num(m.id) && (m.error === undefined || typeof m.error === "string");
    }
    return false;
  })();
  return ok ? (v as unknown as FromBoard) : null;
}

// ── Keys ──

/** A key as commands.ts writes it, as a Mac writes it ("mod+alt+]" is ⌘⌥]); shortcut() in Shortcuts.tsx turns that into Ctrl+Alt+]. */
export function keyGlyphs(name: string, mac: boolean): string {
  const parts = name === "+" ? ["+"] : name.split("+");
  const key = parts.pop()!;
  const held = new Set(parts);
  const NAMES: Record<string, string> = { arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", arrows: "↑↓←→", enter: mac ? "↵" : "Enter", escape: "Esc", tab: "Tab", backspace: mac ? "⌫" : "Backspace", delete: "Del", space: "Space", "=": "+" };
  // "?" is typed with Shift: that it is held goes without saying.
  if (key === "?") held.delete("shift");
  return `${held.has("ctrl") ? "⌃" : ""}${held.has("mod") ? "⌘" : ""}${held.has("alt") ? "⌥" : ""}${held.has("shift") ? "⇧" : ""}${NAMES[key] ?? key.toUpperCase()}`;
}

export interface KeyLike {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}
/**
 * A key as commands.ts writes it, or "" with the Windows key held. Letters by what they type, or by where they are when the keyboard
 * types another alphabet, and with Option on a Mac, which types a symbol; digits and signs by where they are. Runs in the frame too,
 * as text.
 */
export function boardKey(e: KeyLike, mac: boolean): string {
  if (!mac && e.metaKey) return "";
  const typed = e.key.toLowerCase();
  const place = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase();
  const sign = ({ BracketLeft: "[", BracketRight: "]", Equal: "=", Minus: "-", NumpadAdd: "=", NumpadSubtract: "-", Numpad0: "0", Quote: "'", Comma: ",", Period: "." } as Record<string, string>)[e.code];
  const digit = /^Digit(\d)$/.exec(e.code)?.[1];
  const name = typed === "[" || typed === "]" || typed === "-" ? typed : typed === "+" ? "=" : place ? (/^[a-z]$/.test(typed) && !(mac && e.altKey) ? typed : place) : (digit ?? sign ?? typed);
  return `${mac && e.ctrlKey ? "ctrl+" : ""}${(mac ? e.metaKey : e.ctrlKey) ? "mod+" : ""}${e.altKey ? "alt+" : ""}${e.shiftKey ? "shift+" : ""}${name}`;
}

// ── The design as a drawing ──

const lineOf = (f: DesignFrame): FrameLine => ({ id: f.id, name: f.name, x: f.x, y: f.y, w: f.w, h: f.h, root: f.root.id, guides: f.guides, lines: f.lines });
function patchOf(n: DNode, svg: boolean): NodePatch {
  if (n.tag === "#text") return { id: n.id, tag: n.tag, text: n.text ?? "", kids: [] };
  return {
    id: n.id,
    tag: n.tag,
    ...(svg ? { svg: true as const } : {}),
    attrs: n.attrs,
    style: n.style,
    ...(n.fx && !n.fx.off ? { fx: JSON.stringify(n.fx) } : {}),
    ...(n.motion?.view && n.motion.enter ? { wait: n.motion.each ? "each" : "self" } : {}),
    ...(n.hidden ? { hidden: true as const } : {}),
    ...(n.locked ? { locked: true as const } : {}),
    kids: n.children.map((c) => c.id),
  };
}
const sheetOf = (f: DesignFrame) => stateCss(f.root, (n) => `[data-d="${n.id}"]`, { force: true, important: true, within: ".dz-live" });

/**
 * What to tell the frame so its drawing goes from `prev` to `next`, or null when nothing it shows changed. An unchanged part of a
 * design is the very same object (design-ops.ts changes nothing in place), so this looks only where something changed, and a slider
 * dragged in a design of thousands of elements sends one of them.
 */
export function drawingOf(prev: Pick<DesignDoc, "frames"> | null, next: Pick<DesignDoc, "frames">): Drawing | null {
  if (prev?.frames === next.frames) return null;
  const was = new Map((prev?.frames ?? []).map((f) => [f.id, f]));
  const nodes: NodePatch[] = [];
  const css: Record<string, string> = {};
  const before = new Set<string>();
  const now = new Set<string>();
  const add = (n: DNode, old: DNode | null, svg: boolean) => {
    if (n === old) return;
    const inside = svg || n.tag === "svg";
    nodes.push(patchOf(n, inside));
    const by = old ? new Map(old.children.map((c) => [c.id, c])) : null;
    for (const c of n.children) add(c, by?.get(c.id) ?? null, inside && n.tag !== "foreignObject");
  };
  let moved = prev === null || prev.frames.length !== next.frames.length;
  next.frames.forEach((f, i) => {
    const old = was.get(f.id);
    if (prev?.frames[i] !== f) moved = true;
    was.delete(f.id);
    if (old?.root === f.root) return;
    if (old) walk(old.root, (n) => void before.add(n.id));
    walk(f.root, (n) => void now.add(n.id));
    add(f.root, old?.root ?? null, false);
    css[f.id] = sheetOf(f);
  });
  for (const f of was.values()) walk(f.root, (n) => void before.add(n.id));
  if (!moved) return null;
  return { frames: next.frames.map(lineOf), nodes, gone: [...before].filter((x) => !now.has(x)), css };
}

// ── The frame ──

interface FrameConfig {
  mac: boolean;
  keys: Record<string, BoardCommand>;
  /** The app's own chords (keybindings/model.ts chord()): the frame keeps the browser off them and hands them up. */
  app: string[];
  props: string[];
  /** Commands that are only the board's while something is selected. */
  selected: string[];
}

/**
 * The script in the sandbox. Nothing from outside may be used in here but what it is handed (see the top of this file): types are
 * fine, they are gone by then. `guidesWith` and `bands` are functions given as text too (board-guides.ts).
 */
function boardFrame(cfg: FrameConfig, keyOf: typeof boardKey, guidesWith: typeof boardGuides, bands: typeof bandsOf) {
  type Act = {
    /** Only pressed so far: what is under the pointer still shows it. */
    press?: boolean;
    /** Once a frame while the pointer is down, with where it is now. */
    step(): void;
    end(): void;
    cancel?(): void;
    /** The board slides along when the pointer is held at its edge. */
    edge?: boolean;
    cursor?: string;
  };
  interface Fr extends FrameLine {
    box: HTMLElement;
    sheet: HTMLStyleElement;
    label: HTMLElement;
    /** As last drawn by the page; x, y, w and h run ahead of it while dragged. */
    line: FrameLine;
    /** Its size as laid out. */
    bw: number;
    bh: number;
  }
  const MIN = 0.05;
  const MAX = 16;
  /** Kept clear when something is brought into view: the buttons over the top, the tool bar at the foot. */
  const PAD = { top: 84, right: 36, bottom: 84, left: 36 };
  /** What the tool bar takes at the foot of the view, and how tall the tag with a size in it is. */
  const TOOLS = 72;
  const TAG = 18;
  const HOLDS_NOTHING = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr|textarea|select|video|audio|canvas|picture|progress|meter)$/i;
  const WORDS = /^(p|h[1-6]|button|a|label|summary|b|i|em|strong|small|code|span|td|th|option|legend|figcaption)$/i;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const fx = () => (window as unknown as { __designFx: { start(r: Element): void; stop(): void; still(r?: Element): void } }).__designFx;
  const say = (m: FromBoard) => parent.postMessage({ dz: 1, ...m }, "*");
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  const tidy = (n: number) => Math.round(n * 100) / 100;
  const whole = (n: number) => Math.round(n);

  // ── What is on the page ──

  const make = (cls: string, into?: Element, tag = "div") => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    into?.append(el);
    return el;
  };
  const tokens = make("", document.head, "style");
  const fonts = make("", document.head, "style");
  const ground = make("dz-ground", document.body);
  const world = make("dz-world dz-calm dz-still", document.body);
  const shield = make("dz-shield", document.body);
  const over = make("dz-over", document.body);
  const pixels = make("dz-pixels", over);
  const layer = {
    labels: make("", over),
    pad: make("", over),
    zones: make("", over),
    marks: make("", over),
    lines: make("", over),
    notes: make("", over),
  };
  const hoverBox = make("dz-box dz-thin", over);
  const workBox = make("dz-work", over);
  const partBox = make("dz-box dz-part", over);
  const workTag = make("dz-worktag", over);
  workTag.setAttribute("aria-hidden", "true");
  const workWords = make("", workTag, "span");
  const landBox = make("dz-box dz-land", over);
  const drop = make("dz-drop", over);
  const area = make("dz-area", over);
  /** Around several things, when they can be pulled as one. */
  const wholeBox = make("dz-box", over);
  const gapBars = make("", over);
  const tag = make("dz-tag", over);
  /** What the space under the pointer comes to, or how far something is being turned. */
  const amount = make("dz-amount", over);
  const turns = ["nw", "ne", "se", "sw"].map((d) => {
    const el = make("dz-turn", over);
    el.dataset.turn = d;
    return el;
  });
  const grips = ["n", "e", "s", "w", "nw", "ne", "sw", "se"].map((d) => {
    const el = make(`dz-grip dz-${d.length > 1 ? "corner" : "side"}`, over);
    el.dataset.grip = d;
    return el;
  });

  const view = { x: 0, y: 0, z: 1 };
  const laid = guidesWith({
    over,
    view,
    bands,
    need: () => need(),
    frames: () => [...frames.values()].filter((f) => !data.get(f.root)?.hidden),
    on: () => ({ guides: state.guides, rulers: state.rulers && !state.readOnly, lines: state.page?.lines ?? null }),
  });

  // ── The design, as told ──

  const data = new Map<string, NodePatch>();
  const els = new Map<string, Element | Text>();
  const idOf = new WeakMap<Node, string>();
  const frames = new Map<string, Fr>();
  let order: string[] = [];
  const assets = new Map<string, string>();
  let tried: { id: string; asset: string; data: string } | null = null;
  /** Elements that want a picture that hasn't come yet. */
  const waiting = new Set<string>();
  let state: BoardState = { sel: { frame: null, nodes: [] }, hover: null, heard: 0, tool: "select", placing: null, state: null, playing: false, notes: [], note: null, work: null, readOnly: false, loose: false, grid: true, guides: true, rulers: false, page: null };
  /** The last selection this side made itself: it is on screen already, so it isn't scrolled to. */
  let mine = "";
  /** Shown changed by hand and put back when the page has answered. */
  const touched = new Set<string>();

  const VIEW_UNITS = /url\([^)]*\)|"[^"]*"|'[^']*'|(-?\d*\.?\d+)[sld]?(v[wh])\b/g;
  /** Sizes in parts of the window mean the frame they are in, not the board. */
  const inFrame = (css: string) => (/\dv|\d[sld]v/.test(css) ? css.replace(VIEW_UNITS, (all, n?: string, u?: string) => (n ? `calc(${n} * var(--dz-${u}))` : all)) : css);
  const withAssets = (v: string, id: string) =>
    v.replace(/asset:([a-z0-9]+)/g, (_, a: string) => {
      const got = tried?.id === id && tried.asset === a ? tried.data : assets.get(a);
      if (!got) waiting.add(id);
      return got ?? "";
    });

  function styleOf(p: NodePatch): string {
    let css = "";
    for (const k in p.style) css += `${k}:${withAssets(inFrame(p.style[k]!), p.id)};`;
    return p.hidden ? `${css}display:none !important;` : css;
  }
  /** An element as the page last told it, whatever was done to it here since. */
  function dress(p: NodePatch, was?: NodePatch) {
    const el = els.get(p.id);
    if (!el) return;
    waiting.delete(p.id);
    if (el instanceof Text) return void (el.data = p.text ?? "");
    for (const k in was?.attrs) if (!(k in p.attrs!)) el.removeAttribute(k);
    for (const k in p.attrs) {
      const v = withAssets(p.attrs[k]!, p.id);
      try {
        // By its name a form or a picture would stand in for one of the document's own, such as `document.body`.
        if (/^(autofocus|tabindex|contenteditable|popover)$/i.test(k) || (k === "name" && /^(form|img|object|embed|iframe)$/i.test(p.tag))) continue;
        if (k === "src" && !v) el.removeAttribute(k);
        else if (k === "xlink:href") el.setAttributeNS("http://www.w3.org/1999/xlink", k, v);
        else if (el.getAttribute(k) !== v) el.setAttribute(k, v);
      } catch {
        // A name no browser takes: the element is drawn without it.
      }
    }
    el.setAttribute("data-d", p.id);
    if (p.fx) el.setAttribute("data-fx", p.fx);
    else el.removeAttribute("data-fx");
    const css = styleOf(p);
    if (css) el.setAttribute("style", css);
    else el.removeAttribute("style");
    if (el.tagName === "IMG") el.classList.toggle("dz-empty", !el.getAttribute("src"));
    // Tab goes over the selection, never through the design's own buttons.
    if (/^(a|button|input|select|textarea|summary|video|audio|details)$/i.test(p.tag)) el.setAttribute("tabindex", "-1");
  }
  function build(p: NodePatch): Element | Text {
    let el: Element | Text;
    if (p.tag === "#text") el = document.createTextNode("");
    else
      try {
        el = p.svg ? document.createElementNS("http://www.w3.org/2000/svg", p.tag) : document.createElement(p.tag);
      } catch {
        el = document.createElement("div");
      }
    idOf.set(el, p.id);
    els.set(p.id, el);
    return el;
  }
  /** Puts an element's children in it, in order. What is there already and in its place isn't touched, so it keeps running. */
  function fill(p: NodePatch) {
    const el = els.get(p.id);
    if (!(el instanceof Element)) return;
    const skip = (n: ChildNode | null): ChildNode | null => {
      while (n && !idOf.has(n) && n !== typing?.span) n = n.nextSibling;
      return n;
    };
    let at = skip(el.firstChild);
    for (const k of p.kids) {
      let kid: ChildNode | undefined = els.get(k);
      if (kid && typing?.span.contains(kid)) {
        if (at === typing.span) at = skip(at.nextSibling);
        continue;
      }
      if (!kid) continue;
      if (kid === at) at = skip(at.nextSibling);
      else el.insertBefore(kid, at);
    }
  }

  function draw(m: Drawing) {
    const was = new Map<string, NodePatch | undefined>();
    const again: string[] = [];
    stopNow();
    unrest();
    if (typing && m.gone.includes(typing.id)) {
      const text = typing.span.innerText.trim();
      const changed = typing.fresh || text !== typing.was.trim();
      endTyping(false);
      if (text && changed) say({ t: "lost", text: text.slice(0, 100_000) });
    }
    for (const p of m.nodes) {
      const old = data.get(p.id);
      was.set(p.id, old);
      data.set(p.id, p);
      const el = els.get(p.id);
      if (el && old && old.tag === p.tag && !old.svg === !p.svg) continue;
      const next = build(p);
      if (!el) continue;
      // The same element as another tag: it takes the old one's place.
      if (el instanceof Element && next instanceof Element) next.append(...el.childNodes);
      el.replaceWith(next);
      was.set(p.id, undefined);
      again.push(p.id);
    }
    for (const p of m.nodes) if (!typing || (p.id !== typing.id && !typing.texts.includes(p.id))) dress(p, was.get(p.id));
    for (const p of m.nodes) fill(p);
    for (const f of m.frames) {
      let fr = frames.get(f.id);
      if (!fr) {
        const label = make("dz-label", layer.labels);
        label.dataset.label = f.id;
        const box = make("dz-frame");
        box.dataset.f = f.id;
        fr = { ...f, line: f, box, label, sheet: make("", document.head, "style") as HTMLStyleElement, bw: 0, bh: 0 };
        frames.set(f.id, fr);
        sizes.observe(box);
      }
      if (JSON.stringify([fr.line.guides, fr.line.lines]) !== JSON.stringify([f.guides, f.lines])) laid.stale();
      fr.line = f;
      if (!act || !dragged.includes(f.id)) Object.assign(fr, f);
      const root = els.get(f.root);
      if (root && root.parentNode !== fr.box) fr.box.prepend(root);
      for (const n of [...fr.box.childNodes]) if (n !== root) n.remove();
      const off = !!data.get(f.root)?.hidden;
      fr.box.classList.toggle("dz-off", off);
      fr.label.classList.toggle("dz-off-label", off);
      if (renaming !== fr.label) fr.label.textContent = f.name;
      if (m.css[f.id] !== undefined) fr.sheet.textContent = inFrame(m.css[f.id]!);
      size(fr);
      // Nothing glides to what it was changed to: a slider is followed at once, and what is measured next is where things end up.
      if (m.css[f.id] !== undefined) calmed(fr.box);
    }
    const ids = new Set(m.frames.map((f) => f.id));
    for (const [id, fr] of frames)
      if (!ids.has(id)) {
        sizes.unobserve(fr.box);
        fr.box.remove();
        fr.label.remove();
        fr.sheet.remove();
        frames.delete(id);
      }
    for (const id of m.gone) {
      els.get(id)?.remove();
      els.delete(id);
      data.delete(id);
      waiting.delete(id);
      touched.delete(id);
    }
    // Only when the order changed: putting an element back in its place would start its movement over.
    if (m.frames.map((f) => f.id).join() !== order.join() || world.childElementCount !== m.frames.length) for (const f of m.frames) world.append(frames.get(f.id)!.box);
    order = m.frames.map((f) => f.id);
    if (again.length) force();
    kidsOf.clear();
    if (!act) settle();
    if (act && dragged.some((id) => !els.has(id) && !frames.has(id))) stopAct(false);
    force();
    remeasure();
    tellNext = true;
  }
  function calmed(box: HTMLElement) {
    box.classList.add("dz-calm");
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove("dz-calm")));
  }
  /** Where a frame is and how big; null sides are as big as what is in it. */
  function size(f: Fr) {
    const s = f.box.style;
    s.left = `${f.x}px`;
    s.top = `${f.y}px`;
    s.width = f.w === null ? "" : `${f.w}px`;
    s.height = f.h === null ? "" : `${f.h}px`;
    s.setProperty("--dz-vw", `${(f.w ?? 1440) / 100}px`);
    s.setProperty("--dz-vh", `${(f.h ?? 900) / 100}px`);
    f.box.classList.toggle("dz-screen", f.w !== null && f.h !== null);
  }
  const sizes = new ResizeObserver(() => remeasure());
  // ── One of them, played ──

  const nowCss = make("", document.head, "style");
  let nowTimers: number[] = [];
  function stopNow() {
    if (!nowTimers.length) return;
    for (const t of nowTimers) clearTimeout(t);
    nowTimers = [];
    nowCss.textContent = "";
    for (const el of world.querySelectorAll("[data-now]")) el.removeAttribute("data-now");
    force();
    changed();
  }
  function playNow(play: Playing) {
    stopNow();
    if (calm.matches) return;
    nowCss.textContent = inFrame(play.css);
    const each = (ids: string[], fn: (el: Element) => void) => ids.forEach((id) => ((el) => el instanceof Element && fn(el))(els.get(id)));
    each(play.on, (el) => el.setAttribute("data-now", ""));
    nowTimers = [
      ...play.steps.map((step) => setTimeout(() => each(step.ids, (el) => (step.state ? el.setAttribute("data-force", step.state) : el.removeAttribute("data-force"))), step.at)),
      setTimeout(stopNow, play.ms),
    ] as unknown as number[];
  }
  /** While it all plays, what comes in once it is in view is held back until it is. */
  let seen: IntersectionObserver | null = null;
  function waitForView(on: boolean) {
    seen?.disconnect();
    seen = null;
    for (const el of world.querySelectorAll("[data-wait]")) el.removeAttribute("data-wait");
    if (!on || calm.matches) return;
    const own = [...data.values()].flatMap((p) => ((el) => (p.wait && el instanceof Element ? [{ el, held: p.wait === "each" ? [...el.children] : [el] }] : []))(els.get(p.id)));
    if (!own.length) return;
    const watch = (seen = new IntersectionObserver(
      (all) => {
        for (const e of all) {
          if (!e.isIntersecting || (e.intersectionRatio < 0.2 && e.boundingClientRect.height < innerHeight)) continue;
          for (const x of own.find((o) => o.el === e.target)?.held ?? []) x.removeAttribute("data-wait");
          watch.unobserve(e.target);
        }
      },
      { threshold: [0, 0.2] },
    ));
    for (const o of own) o.held.forEach((x) => x.setAttribute("data-wait", "")), watch.observe(o.el);
  }
  /** What is being changed is shown in the state being designed. */
  function force() {
    for (const el of world.querySelectorAll("[data-force]")) el.removeAttribute("data-force");
    if (!state.state) return;
    for (const id of picked()) {
      const el = els.get(id);
      if (el instanceof Element) el.setAttribute("data-force", state.state);
    }
  }

  // ── Where things are ──

  /** The view the page is drawn at now, which is what the browser measures by. */
  const drawn = { x: 0, y: 0, z: 1 };
  const toWorld = (x: number, y: number) => ({ x: (x - view.x) / view.z, y: (y - view.y) / view.z });
  const toScreen = (b: Box): Box => ({ x: b.x * view.z + view.x, y: b.y * view.z + view.y, w: b.w * view.z, h: b.h * view.z });
  const worldRect = (r: DOMRect): Box => ({ x: (r.left - drawn.x) / drawn.z, y: (r.top - drawn.y) / drawn.z, w: r.width / drawn.z, h: r.height / drawn.z });
  /** A frame's or an element's box on the board; words on their own have one too. null when it isn't drawn. */
  function rectOf(id: string): Box | null {
    const f = frames.get(id);
    if (f) return { x: f.x, y: f.y, w: f.bw, h: f.bh };
    const n = els.get(id);
    if (!n?.isConnected) return null;
    let r: DOMRect;
    if (n instanceof Element) r = n.getBoundingClientRect();
    if (!(n instanceof Element) || (!r!.width && !r!.height && n.childNodes.length)) {
      const range = document.createRange();
      if (n instanceof Element) range.selectNodeContents(n);
      else range.selectNode(n);
      r = range.getBoundingClientRect();
    }
    const b = worldRect(r!);
    // Something of no size still has its place; something hidden, or in what is, has none.
    return b.w || b.h || (n instanceof HTMLElement && n.getClientRects().length) ? b : null;
  }
  const inside = (b: Box, x: number, y: number, by = 0) => x >= b.x - by && y >= b.y - by && x <= b.x + b.w + by && y <= b.y + b.h + by;
  const union = (all: Box[]): Box | null => {
    if (!all.length) return null;
    const x = Math.min(...all.map((b) => b.x));
    const y = Math.min(...all.map((b) => b.y));
    return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y };
  };
  const frameIdOf = (id: string): string | null => {
    const n = els.get(id);
    const el = n instanceof Element ? n : n?.parentElement;
    return el?.closest<HTMLElement>(".dz-frame")?.dataset.f ?? null;
  };
  const parentId = (id: string): string | null => {
    for (let n = els.get(id)?.parentNode; n && n !== world; n = n.parentNode) if (idOf.has(n)) return idOf.get(n)!;
    return null;
  };
  /** From a frame's root down to the element, by id. */
  function pathOf(from: Node | null): string[] {
    const out: string[] = [];
    let n = from;
    for (; n && n !== world; n = n.parentNode) {
      if (idOf.has(n)) out.unshift(idOf.get(n)!);
      else if (n instanceof HTMLElement && n.dataset.f && !out.length) return frames.has(n.dataset.f) ? [frames.get(n.dataset.f)!.root] : [];
    }
    return n ? out : [];
  }
  /** What is under a point: the ids from its frame's root down to it. What is locked is looked through; an icon is one thing. */
  function hit(x: number, y: number): string[] | null {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === world || !world.contains(el)) continue;
      const path = pathOf(el);
      if (!path.length || path.some((id, i) => i > 0 && data.get(id)?.locked)) continue;
      const icon = path.findIndex((id) => data.get(id)?.tag === "svg");
      const within = icon >= 0 && state.sel.nodes.some((s) => s !== path[icon] && path[icon] && els.get(path[icon]!)?.contains(els.get(s) ?? null));
      if (icon >= 0 && !within) path.length = icon + 1;
      return path;
    }
    return null;
  }
  /** What a click there picks: a sibling of what is selected, or of anything it is in; the outermost element otherwise. */
  function choose(path: string[], deep: boolean): DesignSelection {
    const frame = frameIdOf(path[0]!);
    if (path.length < 2) return { frame, nodes: [] };
    if (deep) return { frame, nodes: [path.at(-1)!] };
    const open = new Set<string>();
    for (const s of state.sel.nodes) for (const p of pathOf(els.get(s)?.parentNode ?? null)) open.add(p);
    for (let i = path.length - 1; i > 0; i--) if (open.has(path[i - 1]!)) return { frame, nodes: [path[i]!] };
    return { frame, nodes: [path[1]!] };
  }
  /** The frames selected, when it is frames that are. */
  const onFrames = (): string[] => (state.sel.nodes.length ? [] : (state.sel.frames ?? (state.sel.frame ? [state.sel.frame] : [])).filter((id) => frames.has(id)));
  /** What is selected, as elements: a frame's own selection is its root. */
  const picked = (): string[] => (state.sel.nodes.length ? state.sel.nodes : onFrames().map((id) => frames.get(id)!.root));
  const isPicked = (path: string[]) => state.sel.nodes.length > 0 && state.sel.nodes.some((s) => path.includes(s));

  // ── Drawing ──

  let frameAsked = 0;
  let viewMoved = true;
  let measureNext = true;
  let settling = 0;
  function need() {
    frameAsked ||= requestAnimationFrame(paint);
  }
  function remeasure() {
    measureNext = true;
    need();
  }
  function moved() {
    viewMoved = true;
    need();
  }
  /** `turned`: the one selected as it is before it is turned, around the same middle, and by how much. */
  let boxes: { sel: Box[]; work: Box | null; part: Box | null; turned: { box: Box; deg: number } | null; hover: Box | null; notes: Map<string, { x: number; y: number }> } = { sel: [], work: null, part: null, turned: null, hover: null, notes: new Map() };
  /** How far something is turned: by itself (`own`), with all it is in (`deg`), and how big all of that draws it. */
  function turnOf(el: Element): { own: number; deg: number; k: number } {
    const out = { own: 0, deg: 0, k: 1 };
    for (let n: Element | null = el; n && !n.classList.contains("dz-frame"); n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.rotate === "none" && cs.transform === "none" && cs.scale === "none") continue;
      const m = cs.transform === "none" ? null : new DOMMatrixReadOnly(cs.transform);
      const by = (parseFloat(cs.rotate) || 0) + (m && m.a * m.d - m.b * m.c > 0 ? (Math.atan2(m.b, m.a) * 180) / Math.PI : 0);
      if (n === el) out.own = by;
      out.deg += by;
      out.k *= (m ? Math.hypot(m.a, m.b) : 1) * Math.abs(parseFloat(cs.scale) || 1) || 1;
    }
    out.deg = tidy(((((out.deg + 180) % 360) + 360) % 360) - 180);
    return out;
  }
  /** Its box as it is laid out, whatever turns it, around where its middle is. */
  function laidOut(el: Element, seen: Box, k = 1): Box {
    const cs = el instanceof HTMLElement ? null : getComputedStyle(el);
    const w = (el instanceof HTMLElement ? el.offsetWidth : parseFloat(cs!.width) || seen.w) * k;
    const h = (el instanceof HTMLElement ? el.offsetHeight : parseFloat(cs!.height) || seen.h) * k;
    return { x: seen.x + (seen.w - w) / 2, y: seen.y + (seen.h - h) / 2, w, h };
  }

  const put = (el: HTMLElement, b: Box | null, out = 0) => {
    if (!b) return void (el.style.display = "none");
    const s = el.style;
    s.display = "block";
    s.transform = `translate(${whole(b.x) - out}px, ${whole(b.y) - out}px)`;
    s.width = `${Math.max(0, whole(b.x + b.w) - whole(b.x)) + out * 2}px`;
    s.height = `${Math.max(0, whole(b.y + b.h) - whole(b.y)) + out * 2}px`;
  };
  /** As many of a kind of box as there are things to show it on. */
  const pool = (into: HTMLElement, cls: string, n: number): HTMLElement[] => {
    while (into.childElementCount < n) make(cls, into);
    while (into.childElementCount > n) into.lastElementChild!.remove();
    return [...into.children] as HTMLElement[];
  };

  function measureAll() {
    measureNext = false;
    for (const f of frames.values()) {
      f.bw = f.box.offsetWidth;
      f.bh = f.box.offsetHeight;
    }
    const sel = state.sel.nodes.length ? state.sel.nodes : onFrames();
    const lone = state.sel.nodes.length === 1 ? els.get(sel[0]!) : null;
    const seen = lone instanceof Element && lone.isConnected ? rectOf(sel[0]!) : null;
    const turn = seen && turnOf(lone as Element);
    boxes = {
      sel: sel.map(rectOf).filter((b): b is Box => !!b),
      turned: seen && turn && turn.deg ? { box: laidOut(lone as Element, seen, turn.k), deg: turn.deg } : null,
      hover: state.hover && !sel.includes(state.hover) ? rectOf(state.hover) : null,
      work: state.work?.on ? rectOf(state.work.on) : null,
      part: state.work?.part ? rectOf(state.work.part) : null,
      notes: new Map(
        state.notes.flatMap((n) => {
          const f = frames.get(n.frame);
          const on = n.node ? rectOf(n.node) : null;
          const b = on ?? (f ? { x: f.x, y: f.y } : null);
          return b ? [[n.id, { x: b.x + n.x, y: b.y + n.y }] as const] : [];
        }),
      ),
    };
    if (!act || spacing) spaces = findSpaces();
  }

  let dotSize = 0;
  function paint(now: number) {
    frameAsked = 0;
    if (glide) glide(now);
    if (act) {
      if (act.edge) slide();
      act.step();
    }
    if (viewMoved) {
      viewMoved = false;
      // Scaled as a picture while it moves, drawn sharp again once it rests.
      world.style.willChange = "transform";
      clearTimeout(settling);
      settling = window.setTimeout(() => (world.style.willChange = ""), 180);
      world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
      Object.assign(drawn, view);
      let cell = 22 * view.z;
      while (cell < 15) cell *= 2;
      while (cell > 46) cell /= 2;
      if (cell !== dotSize) ground.style.backgroundSize = `${(dotSize = cell)}px ${cell}px`;
      showPixels();
      ground.style.transform = `translate(${(view.x % cell) - cell}px, ${(view.y % cell) - cell}px)`;
      report();
    }
    if (measureNext) measureAll();
    if (tellNext && !act) tell();
    paintOver();
    if (act || glide) need();
  }

  /** The page's own colour, with dots and names that can be seen on it. */
  function backdrop() {
    const color = state.page?.color ?? "";
    ground.style.backgroundColor = color;
    const n = parseInt(color.slice(1), 16);
    const ink = color ? ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 140 ? "0 0 0" : "255 255 255") : "";
    ground.style.setProperty("--dz-dot", ink && `rgb(${ink} / .12)`);
    layer.labels.style.setProperty("--dz-muted", ink && `rgb(${ink} / .62)`);
  }
  function showPixels() {
    const { z } = view;
    const on = state.grid && z >= 6;
    pixels.style.display = on ? "block" : "none";
    if (!on) return;
    pixels.style.backgroundSize = `${z}px ${z}px`;
    pixels.style.backgroundPosition = `${view.x % z}px ${view.y % z}px`;
  }
  /** Where a coding tool is at work: around it, a line that breathes; over it, what it is doing. Out of view, the words wait at that edge. */
  function paintWork() {
    const { work } = state;
    const b = work && boxes.work ? toScreen(boxes.work) : null;
    put(workBox, b, 4);
    put(partBox, work && boxes.part ? toScreen(boxes.part) : null, 1);
    workTag.style.display = work ? "flex" : "none";
    if (!work) return;
    if (workWords.textContent !== work.words) workWords.textContent = work.words;
    const w = workTag.offsetWidth;
    // Clear of a frame's own name, which is right over it.
    const up = work.on && frames.has(work.on) ? 50 : 32;
    const x = b ? b.x - 4 : innerWidth / 2 - w / 2;
    const y = b ? b.y - up : frames.size ? 12 : innerHeight / 2 - 13;
    workTag.style.transform = `translate(${whole(clamp(x, 8, Math.max(8, innerWidth - w - 8)))}px, ${whole(clamp(y, 8, Math.max(8, innerHeight - TOOLS - 34)))}px)`;
  }
  function paintOver() {
    const on = onFrames();
    for (const f of frames.values()) {
      const b = toScreen({ x: f.x, y: f.y, w: f.bw, h: f.bh });
      const s = f.label.style;
      s.transform = `translate(${whole(b.x)}px, ${whole(b.y) - 23}px)`;
      s.maxWidth = `${Math.max(48, b.w)}px`;
      s.visibility = b.x > innerWidth || b.x + Math.max(48, b.w) < 0 || b.y > innerHeight + 30 || b.y < -10 ? "hidden" : "";
      f.label.classList.toggle("dz-on", on.includes(f.id));
    }
    for (const n of names) n.el.style.transform = `translate(${whole(n.x * view.z + view.x)}px, ${whole(n.y * view.z + view.y) - 23}px)`;
    const sel = boxes.sel.map(toScreen);
    const all = union(sel);
    const turned = boxes.turned && { box: toScreen(boxes.turned.box), deg: boxes.turned.deg };
    const deg = turned?.deg ?? 0;
    pool(layer.marks, "dz-box", sel.length).forEach((el, i) => (put(el, turned?.box ?? sel[i]!, 1), deg && (el.style.transform += ` rotate(${deg}deg)`)));
    put(hoverBox, boxes.hover && !act ? toScreen(boxes.hover) : null, 1);
    paintWork();
    const able = !typing && !state.readOnly && !moving && !spacing && canSize();
    put(wholeBox, able && sel.length > 1 ? all : null, 1);
    const one = able ? (turned?.box ?? all) : null;
    /** A place on it, turned with it. */
    const at = (x: number, y: number) => {
      const c = { x: one!.x + one!.w / 2, y: one!.y + one!.h / 2 };
      const a = (deg * Math.PI) / 180;
      return { x: c.x + (x - c.x) * Math.cos(a) - (y - c.y) * Math.sin(a), y: c.y + (x - c.x) * Math.sin(a) + (y - c.y) * Math.cos(a) };
    };
    // A small element keeps the one corner that is easy to pull; its sides are for taking hold of it.
    const small = !!one && Math.min(one.w, one.h) < 24;
    for (const g of [...grips, ...turns]) {
      const spins = !g.dataset.grip;
      const d = g.dataset.grip ?? g.dataset.turn!;
      if (!one || (small && d !== "se") || (spins && (state.sel.nodes.length !== 1 || p.touch || !!act))) {
        g.style.display = "none";
        continue;
      }
      const x = d.includes("w") ? one.x : d.includes("e") ? one.x + one.w : one.x + one.w / 2;
      const y = d.includes("n") ? one.y : d.includes("s") ? one.y + one.h : one.y + one.h / 2;
      g.style.display = "block";
      const cursor = spins ? spinCursor((d === "nw" ? 0 : d === "ne" ? 90 : d === "se" ? 180 : 270) + deg) : sizeCursor(d, deg);
      if (g.dataset.cursor !== cursor) g.style.cursor = g.dataset.cursor = cursor;
      const off = spins ? 13 : 0;
      const c = at(x + (d.includes("w") ? -off : off), y + (d.includes("n") ? -off : off));
      if (d.length > 1) g.style.transform = `translate(${whole(c.x)}px, ${whole(c.y)}px)`;
      else put(g, d === "n" || d === "s" ? { x: c.x - one.w / 2 + 6, y: c.y - 3, w: one.w - 12, h: 6 } : { x: c.x - 3, y: c.y - one.h / 2 + 6, w: 6, h: one.h - 12 });
      if (deg) g.style.transform += ` rotate(${deg}deg)`;
    }
    const tagged = area.style.display === "block" && areaBox ? areaBox : typing || moving ? null : union(boxes.sel);
    if (tagged && tagged.w + tagged.h > 0) {
      const b = toScreen(tagged);
      const own = turned && tagged !== areaBox ? boxes.turned!.box : tagged;
      tag.textContent = `${whole(own.w)} × ${whole(own.h)}`;
      tag.style.display = "block";
      const w = tag.offsetWidth;
      // Under what is selected, clear of what is over it; at the foot of the view, just inside its lower edge.
      const foot = innerHeight - TOOLS;
      const y = b.y + b.h + 7 + TAG <= foot ? b.y + b.h + 7 : Math.min(b.y + b.h, foot) - TAG - 6;
      tag.style.transform = `translate(${whole(clamp(b.x + b.w / 2 - w / 2, 4, innerWidth - w - 4))}px, ${whole(Math.max(4, y))}px)`;
      tag.style.visibility = b.x > innerWidth || b.x + b.w < 0 || b.y > innerHeight || b.y + b.h < 0 ? "hidden" : "";
    } else tag.style.display = "none";
    paintSpace(all);
    paintGaps(able);
    const marks = pool(layer.notes, "dz-note", state.notes.length);
    state.notes.forEach((n, i) => {
      const el = marks[i]!;
      const at = boxes.notes.get(n.id);
      el.style.display = at ? "" : "none";
      if (!at) return;
      el.dataset.note = n.id;
      el.textContent = String(n.n);
      el.classList.toggle("dz-on", state.note === n.id);
      el.setAttribute("role", "button");
      el.tabIndex = 0;
      el.setAttribute("aria-label", `Note ${n.n}: ${n.text}`);
      el.style.transform = `translate(${whole(at.x * view.z + view.x)}px, ${whole(at.y * view.z + view.y)}px)`;
    });
    laid.paint(union(boxes.sel), state.sel.frame);
  }

  /** The cursor over a handle, turned as far as what it is on. */
  const sizeCursor = (d: string, deg: number) => `${["ew", "nwse", "ns", "nesw"][(((["e", "se", "s", "sw", "w", "nw", "n", "ne"].indexOf(d) + Math.round(deg / 45)) % 4) + 4) % 4]}-resize`;
  const spinCursor = (deg: number) => {
    const d = "M6.5 17.5A11 11 0 0 1 17.5 6.5M14 3l3.7 3.5L14 10M3 14l3.5 3.7L10 14";
    const line = (c: string, w: number) => `<path d="${d}" stroke="${c}" stroke-width="${w}"/>`;
    return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(${Math.round(deg)} 12 12)">${line("#fff", 4)}${line("#111", 1.75)}</g></svg>`)}") 12 12, grab`;
  };

  // ── The space in a box and between things, pulled by a bar in it ──

  interface Space {
    /** `spread`: between several placed freely, evenly apart. */
    kind: "pad" | "gap" | "spread";
    side: "top" | "right" | "bottom" | "left" | "row" | "column";
    n: number;
    zones: Box[];
  }
  let spaces: Space[] = [];
  /** The one under the pointer, or held. */
  let spaceOn = -1;
  let spacing = false;
  const flat = (s: Space) => /top|bottom|row/.test(s.side);
  function findSpaces(): Space[] {
    if (state.readOnly || typing || boxes.turned) return [];
    if (boxes.sel.length > 1) return evenly();
    const id = picked()[0];
    const el = id ? els.get(id) : null;
    const b = boxes.sel[0];
    if (!(el instanceof HTMLElement) || !b || boxes.sel.length !== 1 || data.get(id!)!.locked) return [];
    const cs = getComputedStyle(el);
    const px = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0;
    const [t, r, d, l] = ["top", "right", "bottom", "left"].map((k) => px(`padding-${k}`)) as [number, number, number, number];
    const inn = { x: b.x + px("border-left-width"), y: b.y + px("border-top-width"), w: el.clientWidth, h: el.clientHeight };
    const out: Space[] = [
      { kind: "pad", side: "top", n: t, zones: [{ ...inn, h: t }] },
      { kind: "pad", side: "bottom", n: d, zones: [{ ...inn, y: inn.y + inn.h - d, h: d }] },
      { kind: "pad", side: "left", n: l, zones: [{ ...inn, w: l }] },
      { kind: "pad", side: "right", n: r, zones: [{ ...inn, x: inn.x + inn.w - r, w: r }] },
    ];
    if (/flex|grid/.test(cs.display)) {
      const kids = data
        .get(id!)!
        .kids.slice(0, 80)
        .flatMap((k) => ((kid) => (kid instanceof Element && !data.get(k)!.hidden && !isFree(getComputedStyle(kid)) ? (rectOf(k) ?? []) : []))(els.get(k)));
      const [across, down] = [px("column-gap"), px("row-gap")];
      const cols: Box[] = [];
      const rows: Box[] = [];
      const taken: number[] = [];
      for (const a of kids) {
        const beside = kids.filter((c) => c.x >= a.x + a.w - 0.5 && c.y < a.y + a.h && a.y < c.y + c.h).sort((x, y) => x.x - y.x)[0];
        if (beside && Math.abs(beside.x - a.x - a.w - across) < 1) cols.push({ x: a.x + a.w, y: Math.min(a.y, beside.y), w: across, h: Math.max(a.y + a.h, beside.y + beside.h) - Math.min(a.y, beside.y) });
        const under = kids.filter((c) => c.y >= a.y + a.h - 0.5).sort((x, y) => x.y - y.y)[0];
        const y = a.y + a.h;
        if (under && Math.abs(under.y - y - down) < 1 && !taken.some((v) => Math.abs(v - y) < 1)) (taken.push(y), rows.push({ x: inn.x + l, y, w: inn.w - l - r, h: down }));
      }
      out.push({ kind: "gap", side: "column", n: across, zones: cols }, { kind: "gap", side: "row", n: down, zones: rows });
    }
    return out.filter((x) => x.n > 0 && x.zones.length);
  }
  /** Several placed by hand, or frames, in a row or a column with the same space between each: that space. */
  function evenly(): Space[] {
    const nodes = state.sel.nodes;
    if (boxes.sel.length > 60 || !canSize() || !nodes.every((id) => isFree(getComputedStyle(els.get(id) as Element)))) return [];
    for (const side of ["column", "row"] as const) {
      const [at, size, x, w] = side === "column" ? (["x", "w", "y", "h"] as const) : (["y", "h", "x", "w"] as const);
      const all = [...boxes.sel].sort((a, b) => a[at] - b[at]);
      const gaps = all.slice(1).map((b, i) => b[at] - all[i]![at] - all[i]![size]);
      const zones = all.slice(1).map((b, i) => ((a) => ((from) => ({ [at]: a[at] + a[size], [size]: gaps[i]!, [x]: from, [w]: Math.min(a[x] + a[w], b[x] + b[w]) - from }) as unknown as Box)(Math.max(a[x], b[x])))(all[i]!));
      if (gaps.every((g) => g >= 1 && Math.abs(g - gaps[0]!) <= 1) && zones.every((z) => z[w] > 0)) return [{ kind: "spread", side, n: tidy(gaps[0]!), zones }];
    }
    return [];
  }
  function paintGaps(able: boolean) {
    const b = boxes.sel.length ? toScreen(union(boxes.sel)!) : null;
    const show = !!b && spaces.length > 0 && !p.touch && (spacing || (able && !act && pointed && inside(b, p.x, p.y) && b.w > 40 && b.h > 28));
    const bars = !show || spacing ? [] : spaces.flatMap((s, i) => s.zones.map((z) => ({ s, i, z: toScreen(z) }))).filter(({ s, z }) => (flat(s) ? z.h >= 6 && z.w >= 24 : z.w >= 6 && z.h >= 16));
    pool(gapBars, "dz-gap", bars.length).forEach((el, k) => {
      const { s, i, z } = bars[k]!;
      const long = Math.min(26, flat(s) ? z.w : z.h);
      const thick = Math.min(14, flat(s) ? z.h : z.w);
      const [w, h] = flat(s) ? [long, thick] : [thick, long];
      put(el, { x: z.x + z.w / 2 - w / 2, y: z.y + z.h / 2 - h / 2, w, h });
      el.dataset.gap = String(i);
      el.classList.toggle("dz-flat", flat(s));
    });
    const on = show ? spaces[spaceOn] : undefined;
    const lit = on && !spacing ? (bars.some((x) => x.i === spaceOn) ? on.zones : []) : on ? on.zones : [];
    pool(layer.zones, "dz-pad", lit.length).forEach((el, i) => put(el, toScreen(lit[i]!)));
    const said = turning ?? (on && lit.length ? String(tidy(on.n)) : null);
    amount.style.display = said === null ? "none" : "block";
    if (said === null) return;
    amount.textContent = said;
    amount.style.transform = `translate(${whole(clamp(p.x + 14, 4, innerWidth - amount.offsetWidth - 4))}px, ${whole(clamp(p.y + 16, 4, innerHeight - TAG - 4))}px)`;
  }
  function startSpace(i: number) {
    const s = spaces[i];
    if (!s) return;
    const cursor = flat(s) ? "ns-resize" : "ew-resize";
    press({ drag: () => ({ ...pullSpace(i, s), cursor }), tap: () => clickOn() });
    shape(cursor);
  }
  function pullSpace(i: number, s: Space): Act {
    spacing = true;
    spaceOn = i;
    const from = toWorld(start.x, start.y);
    const id = picked()[0]!;
    const bases = s.kind === "spread" && state.sel.nodes.length ? state.sel.nodes.map(baseOf) : [];
    const moves = s.kind === "spread" && !bases.length ? onFrames().map((x) => frames.get(x)!) : [];
    const key = flat(s) ? "y" : "x";
    /** From the first, which stays, each goes as much further as there are before it. */
    const rank = <T,>(all: T[], of: (t: T) => Box) => [...all].sort((a, b) => of(a)[key] - of(b)[key]);
    const nodes = rank(bases, (b) => b.box);
    const fs = rank(moves, (f) => rectOf(f.id)!).map((f) => ({ f, x: f.x, y: f.y }));
    dragged = bases.length ? bases.map((b) => b.id) : fs.length ? fs.map((f) => f.f.id) : [frames.has(id) ? frames.get(id)!.root : id];
    let n = s.n;
    let patch: Record<string, string> = {};
    const by = (k: number) => ({ x: key === "x" ? (n - s.n) * k : 0, y: key === "y" ? (n - s.n) * k : 0 });
    return {
      edge: false,
      step() {
        const at = toWorld(p.x, p.y);
        const d = flat(s) ? at.y - from.y : at.x - from.x;
        n = Math.max(0, snapped(s.n + (/right|bottom/.test(s.side) ? -d : d)));
        if (s.kind === "spread") {
          nodes.forEach((b, k) => {
            touched.add(b.id);
            b.el.classList.add("dz-calm");
            b.el.style.setProperty("translate", `${b.was.x + by(k).x}px ${b.was.y + by(k).y}px`, "important");
          });
          fs.forEach((b, k) => (touched.add(b.f.id), Object.assign(b.f, { x: tidy(b.x + by(k).x), y: tidy(b.y + by(k).y) }), size(b.f)));
        } else {
          const el = els.get(id) as HTMLElement;
          const other = { top: "bottom", bottom: "top", left: "right", right: "left" } as Record<string, string>;
          const sides = s.kind === "gap" ? [] : p.alt && p.shift ? Object.keys(other) : p.alt ? [s.side, other[s.side]!] : [s.side];
          patch = s.kind === "gap" ? { [`${s.side}-gap`]: `${n}px` } : Object.fromEntries(sides.map((k) => [`padding-${k}`, `${n}px`]));
          touched.add(id);
          el.classList.add("dz-calm");
          el.setAttribute("style", styleOf(data.get(id)!));
          for (const k in patch) el.style.setProperty(k, patch[k]!, "important");
        }
        measureNext = true;
      },
      end() {
        if (n === s.n && Object.keys(patch).length < 2) return settle();
        if (nodes.length) say({ t: "edit", edit: { op: "style", label: "spacing", patches: nodes.map((b, k) => byHand(b, by(k).x, by(k).y)) } });
        else if (fs.length) say({ t: "edit", edit: { op: "frames", label: "spacing", patches: fs.map((b) => ({ id: b.f.id, patch: { x: b.f.x, y: b.f.y } })), copy: false } });
        else say({ t: "edit", edit: { op: "style", label: s.kind === "pad" ? "changing padding" : "spacing", patches: [{ id, patch }] } });
      },
    };
  }

  /** Alt held, or its padding just changed: the padding of what is selected, and how far it is from what is pointed at. */
  let altHeld = false;
  let padUntil = 0;
  let padWas = "";
  function paintSpace(all: Box | null) {
    const show = (altHeld || performance.now() < padUntil) && !act && all && picked().length === 1;
    const el = show ? els.get(picked()[0]!) : null;
    const b = boxes.sel[0];
    if (!(el instanceof HTMLElement) || !b) {
      pool(layer.pad, "dz-pad", 0);
      if (!guides.length) pool(layer.lines, "dz-line", 0);
      return;
    }
    const cs = getComputedStyle(el);
    const px = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0;
    const [pt, pr, pb, pl] = ["top", "right", "bottom", "left"].map((k) => px(`padding-${k}`)) as [number, number, number, number];
    const inn = { x: b.x + px("border-left-width"), y: b.y + px("border-top-width"), w: el.clientWidth, h: el.clientHeight };
    const sides: Box[] = [
      { x: inn.x, y: inn.y, w: inn.w, h: pt },
      { x: inn.x, y: inn.y + inn.h - pb, w: inn.w, h: pb },
      { x: inn.x, y: inn.y + pt, w: pl, h: inn.h - pt - pb },
      { x: inn.x + inn.w - pr, y: inn.y + pt, w: pr, h: inn.h - pt - pb },
    ].filter((s) => s.w > 0.5 && s.h > 0.5);
    pool(layer.pad, "dz-pad", sides.length).forEach((x, i) => put(x, toScreen(sides[i]!)));
    if (altHeld && !guides.length) paintLines(distances(b, boxes.hover ?? parentBox()));
  }
  const parentBox = (): Box | null => {
    const p = picked()[0] ? parentId(picked()[0]!) : null;
    return p ? rectOf(p) : null;
  };
  interface Line extends Box {
    n?: number;
  }
  /** From each side of `a` to the same side of the box around it, or across the gap to one beside it. */
  function distances(a: Box, b: Box | null): Line[] {
    if (!b) return [];
    const out: Line[] = [];
    const mx = a.x + a.w / 2;
    const my = a.y + a.h / 2;
    const h = (x1: number, x2: number) => Math.abs(x2 - x1) > 0.5 && out.push({ x: Math.min(x1, x2), y: my, w: Math.abs(x2 - x1), h: 0, n: whole(Math.abs(x2 - x1)) });
    const v = (y1: number, y2: number) => Math.abs(y2 - y1) > 0.5 && out.push({ x: mx, y: Math.min(y1, y2), w: 0, h: Math.abs(y2 - y1), n: whole(Math.abs(y2 - y1)) });
    if (b.x + b.w <= a.x) h(b.x + b.w, a.x);
    else if (b.x >= a.x + a.w) h(a.x + a.w, b.x);
    else (h(b.x, a.x), h(a.x + a.w, b.x + b.w));
    if (b.y + b.h <= a.y) v(b.y + b.h, a.y);
    else if (b.y >= a.y + a.h) v(a.y + a.h, b.y);
    else (v(b.y, a.y), v(a.y + a.h, b.y + b.h));
    return out;
  }
  let guides: Line[] = [];
  function paintLines(lines: Line[]) {
    pool(layer.lines, "dz-line", lines.length).forEach((el, i) => {
      const l = lines[i]!;
      const b = toScreen(l);
      put(el, { ...b, w: Math.max(1, b.w), h: Math.max(1, b.h) });
      el.dataset.n = l.n === undefined ? "" : String(l.n);
      el.classList.toggle("dz-far", l.n !== undefined);
    });
  }

  /** The zoom and the place, for the page to show and to come back to: a few times a second, never once a frame. */
  let said = 0;
  let saidView = "";
  function report() {
    if (said) return;
    said = window.setTimeout(() => {
      said = 0;
      const now = `${view.x},${view.y},${view.z}`;
      if (now === saidView) return;
      saidView = now;
      say({ t: "view", x: view.x, y: view.y, z: view.z });
      if (state.note) noteAt();
    }, 90);
  }

  // ── What the page hears about the selection ──

  let told = "";
  let tellNext = false;
  function measureOne(id: string): Measured | null {
    const f = frames.get(id);
    const el = els.get(f ? f.root : id);
    const fr = f ?? frames.get(frameIdOf(id) ?? "");
    const from = el instanceof Element ? el : el?.parentElement;
    if (!fr || !from) return null;
    let b: Box | null = null;
    const css: Record<string, string> = {};
    const look = () => {
      b = rectOf(id);
      const cs = getComputedStyle(from);
      for (const p of cfg.props) css[p] = cs.getPropertyValue(p);
      const high = wordsHeight(from);
      if (high !== null) css["words-height"] = `${tidy(high)}px`;
    };
    // What it is, not what the pointer happens to be doing to it.
    if (world.classList.contains("dz-live") && from.closest(":hover, :active, :focus-within")) atRest(look);
    else look();
    const at = b as Box | null;
    return at && { id, x: tidy(at.x - fr.x), y: tidy(at.y - fr.y), w: tidy(at.w), h: tidy(at.h), css };
  }
  /** How high the words an element holds itself stand, in the design's own pixels: what is over is room above and below them. */
  function wordsHeight(el: Element): number | null {
    if (!(el instanceof HTMLElement) || ![...el.childNodes].some((c) => c.nodeType === 3 && c.nodeValue!.trim())) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    const drawn = el.getBoundingClientRect().height;
    const line = range.getClientRects()[0];
    if (!drawn || !line) return null;
    const by = el.offsetHeight / drawn;
    // The letters' own height is measured; a line is as high as it is said to be.
    const over = (parseFloat(getComputedStyle(el).lineHeight) || line.height * by) - line.height * by;
    return range.getBoundingClientRect().height * by + over;
  }
  /** Read as if nothing were pointed at. Nothing is drawn meanwhile, and nothing on the board starts to move for it. */
  function atRest(read: () => void) {
    const { classList } = world;
    const calmly = classList.contains("dz-calm");
    classList.add("dz-calm");
    classList.remove("dz-live");
    read();
    classList.add("dz-live");
    void getComputedStyle(world).opacity;
    if (!calmly) classList.remove("dz-calm");
  }
  function footing(id: string): Footing | null {
    const el = els.get(id);
    const parent = el?.parentElement;
    if (!parent) return null;
    const cs = el instanceof Element ? getComputedStyle(el) : null;
    const flow = flowOf(parent);
    return { free: isFree(cs), axis: flow.wraps ? "both" : flow.axis, back: flow.back, left: parseFloat(cs?.left ?? "") || 0, top: parseFloat(cs?.top ?? "") || 0 };
  }
  function tell() {
    tellNext = false;
    const first = state.sel.nodes[0] ?? state.sel.frame;
    if (measureNext) measureAll();
    const m = first ? measureOne(first) : null;
    const feet: Record<string, Footing> = {};
    for (const id of state.sel.nodes.slice(0, 200)) {
      const f = footing(id);
      if (f) feet[id] = f;
    }
    const text = JSON.stringify([m, feet]);
    if (text === told) return;
    told = text;
    const pad = m ? ["top", "right", "bottom", "left"].map((k) => m.css[`padding-${k}`]).join() + m.id : "";
    // Changed on the same element: shown for a moment, so a slider in the panel is seen at work.
    if (pad && padWas && pad !== padWas && padWas.endsWith(m!.id)) {
      padUntil = performance.now() + 900;
      setTimeout(need, 920);
    }
    padWas = pad;
    say({ t: "measured", m, feet });
  }

  // ── Moving about ──

  let glide: ((now: number) => void) | null = null;
  /** Where the glide is going. */
  let toward = "";
  function goTo(to: { x: number; y: number; z: number }, now = false) {
    const from = { ...view };
    if (glide && !now && toward === [to.x, to.y, to.z].join()) return;
    toward = [to.x, to.y, to.z].join();
    if (now || calm.matches || document.hidden) {
      glide = null;
      Object.assign(view, to);
      return moved();
    }
    let began = 0;
    glide = (t) => {
      began ||= t;
      const k = Math.min(1, (t - began) / 180);
      const e = 1 - (1 - k) ** 3;
      // The zoom goes in even steps of itself, so far and near feel the same.
      const z = from.z * (to.z / from.z) ** e;
      const p = to.z === from.z ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z);
      const cx = -from.x / from.z + (-to.x / to.z + from.x / from.z) * p;
      const cy = -from.y / from.z + (-to.y / to.z + from.y / from.z) * p;
      Object.assign(view, { z, x: -cx * z, y: -cy * z });
      viewMoved = true;
      if (k === 1) {
        glide = null;
        Object.assign(view, to);
      }
    };
    need();
  }
  function zoomTo(z: number, x = innerWidth / 2, y = innerHeight / 2, soft = false) {
    const to = clamp(z, MIN, MAX);
    const next = { z: to, x: x - ((x - view.x) * to) / view.z, y: y - ((y - view.y) * to) / view.z };
    if (soft) return goTo(next);
    glide = null;
    Object.assign(view, next);
    moved();
  }
  let unfitted = false;
  /** The view that showed everything. Left there, it goes on showing everything as the board gets wider or narrower. */
  let around = "";
  const fitted = () => around === (glide ? toward : [view.x, view.y, view.z].join());
  function fit(to: "all" | "selection" | { frame: string }, now = false) {
    if (measureNext) measureAll();
    if (innerWidth < 8 || innerHeight < 8) return void (unfitted = true);
    const one = typeof to === "object" ? rectOf(to.frame) : null;
    const b = one ?? (to === "selection" ? union(boxes.sel) : null) ?? union([...frames.values()].map((f) => ({ x: f.x, y: f.y, w: f.bw, h: f.bh })));
    if (!b) return goTo({ x: innerWidth / 2, y: innerHeight / 2, z: 1 }, now);
    const side = innerWidth < 560 ? 16 : PAD.left;
    const w = Math.max(40, innerWidth - side * 2);
    const h = Math.max(40, innerHeight - PAD.top - PAD.bottom);
    // All but its real size is its real size: 98% only makes every edge and word a little soft.
    const real = b.w <= w + 20 && b.h <= h + 20;
    const z = clamp(Math.min(w / Math.max(1, b.w), h / Math.max(1, b.h)), real ? 1 : MIN, to === "selection" ? 4 : 1);
    const at = { z, x: whole(side + w / 2 - (b.x + b.w / 2) * z), y: whole(PAD.top + h / 2 - (b.y + b.h / 2) * z) };
    if (to === "all") around = [at.x, at.y, at.z].join();
    goTo(at, now);
  }
  /** Something picked elsewhere (the layers list) comes into view if none of it is. */
  function reveal() {
    const all = union(boxes.sel);
    if (!all || innerWidth < 8) return;
    const b = toScreen(all);
    const x = Math.min(b.x + b.w, innerWidth - PAD.right) - Math.max(b.x, PAD.left);
    const y = Math.min(b.y + b.h, innerHeight - PAD.bottom) - Math.max(b.y, 40);
    if (x > Math.min(24, b.w - 1) && y > Math.min(24, b.h - 1)) return;
    if (b.w > innerWidth || b.h > innerHeight) return fit("selection");
    goTo({ z: view.z, x: view.x + innerWidth / 2 - (b.x + b.w / 2), y: view.y + innerHeight / 2 - (b.y + b.h / 2) });
  }

  // ── The pointer ──

  const p = { x: 0, y: 0, shift: false, mod: false, alt: false, touch: false };
  const start = { x: 0, y: 0 };
  let act: Act | null = null;
  /** What a drag has hold of, elements or a frame: hidden from picking, and the drag ends if one of them goes. */
  let dragged: string[] = [];
  /** Elements are being carried: no handles, no size. */
  let moving = false;
  /** How far something is turned, while it is. */
  let turning: string | null = null;
  let space = false;
  const fingers = new Map<number, { x: number; y: number }>();
  const placing = () => !state.readOnly && (state.placing !== null || (state.tool !== "select" && state.tool !== "hand"));

  /** Playing, with the pointer over the board: only then does the design answer to it. Worked on, it keeps still. */
  let pointed = false;
  const live = () => void world.classList.toggle("dz-live", state.playing && pointed);
  function here(is: boolean) {
    if (pointed === is) return;
    pointed = is;
    live();
    need();
  }
  function shape(cursor?: string) {
    const c = cursor ?? act?.cursor ?? (space || state.tool === "hand" ? "grab" : state.placing !== null || state.tool === "note" ? "copy" : state.tool === "text" ? "text" : placing() ? "crosshair" : "default");
    if (shield.style.cursor !== c) shield.style.cursor = c;
    // Playing, the pointer reaches the design, so what it does on hover shows; any work on it takes the pointer back.
    const through = !!typing || (state.playing && (!act || act.press) && !space && state.tool === "select" && state.placing === null);
    shield.style.pointerEvents = through ? "none" : "";
  }
  function begin(a: Act) {
    act = a;
    setHover(null);
    shape();
    need();
  }
  function stopAct(done: boolean) {
    let a = act;
    if (!a) return;
    if (done) {
      // Let go before a frame was drawn: the press may only now turn out to be a drag.
      a.step();
      a = act ?? a;
    }
    act = null;
    if (done) a.end();
    else {
      a.cancel?.();
      settle();
    }
    for (const id of dragged) (els.get(id) as HTMLElement | undefined)?.classList?.remove("dz-held", "dz-pass", "dz-calm");
    twins(null);
    dragged = [];
    moving = false;
    spacing = false;
    turning = null;
    guides = [];
    areaBox = null;
    pool(layer.lines, "dz-line", 0);
    for (const el of [landBox, drop, area]) el.style.display = "none";
    kidsOf.clear();
    shape();
    remeasure();
    tellNext = true;
  }
  /** Alt held as something is dragged: it is a copy that goes along, and what it was made of is shown where it stays. */
  let left: Element[] = [];
  /** The names of the frames that stay, over where they are. */
  let names: { el: HTMLElement; x: number; y: number }[] = [];
  function twins(of: (() => Element[]) | null) {
    if (!of === !left.length) return;
    for (const el of [...left, ...names.map((n) => n.el)]) el.remove();
    names = [];
    left = of?.() ?? [];
    shape();
  }
  /** Everything only shown goes back to what the page says it is. */
  function settle() {
    unrest();
    for (const id of touched) {
      const f = frames.get(id);
      const d = data.get(id);
      if (f) {
        Object.assign(f, f.line);
        size(f);
        f.label.textContent = f.name;
      } else if (d && id !== typing?.id) dress(d, d);
    }
    touched.clear();
    laid.drop();
    remeasure();
  }
  /** Held at the edge, the board slides under the pointer. */
  function slide() {
    const push = (at: number, end: number) => (at < 28 ? 28 - Math.max(at, 0) : at > end - 28 ? end - 28 - Math.min(at, end) : 0) * 0.45;
    const dx = push(p.x, innerWidth);
    const dy = push(p.y, innerHeight);
    if (!dx && !dy) return;
    view.x += dx;
    view.y += dy;
    viewMoved = true;
  }

  function pan(cursor = "grabbing"): Act {
    const from = { x: view.x - start.x, y: view.y - start.y };
    return {
      cursor,
      step() {
        const x = from.x + p.x;
        const y = from.y + p.y;
        if (x === view.x && y === view.y) return;
        view.x = x;
        view.y = y;
        viewMoved = true;
      },
      end() {},
    };
  }

  /** Pressed, and not yet either a click or a drag. */
  function press(o: { drag: (() => Act | null) | null; tap(): void; hold?: boolean }) {
    let timer = 0;
    if (o.hold && p.touch)
      timer = window.setTimeout(() => {
        if (act !== a) return;
        stopAct(false);
        askMenu(start.x, start.y);
      }, 500);
    const a: Act = {
      press: true,
      step() {
        if (Math.hypot(p.x - start.x, p.y - start.y) < (p.touch ? 9 : 4)) return;
        clearTimeout(timer);
        const next = o.drag?.();
        if (!next) return;
        act = null;
        begin(next);
        next.step();
      },
      end() {
        clearTimeout(timer);
        o.tap();
      },
      cancel: () => clearTimeout(timer),
    };
    begin(a);
  }

  let picks = 0;
  function setHover(id: string | null) {
    if (id === state.hover) return;
    state.hover = id;
    say({ t: "hover", id, n: ++picks });
    remeasure();
  }
  function pick(sel: DesignSelection) {
    const now = JSON.stringify(sel);
    if (now === JSON.stringify(state.sel)) return;
    mine = now;
    // Shown at once; the page says the same a moment later.
    state = { ...state, sel };
    force();
    remeasure();
    tellNext = true;
    say({ t: "pick", sel, n: ++picks });
  }
  const framed = (ids: string[], main?: string | null): DesignSelection => ({ frame: main && ids.includes(main) ? main : (ids[0] ?? null), nodes: [], ...(ids.length > 1 ? { frames: ids } : {}) });
  /** One more, or one less, with Shift: elements of one frame, or frames. */
  function toggle(sel: DesignSelection) {
    const had = onFrames();
    if (!sel.nodes.length && sel.frame && had.length) return pick(framed(had.includes(sel.frame) ? had.filter((id) => id !== sel.frame) : [...had, sel.frame], state.sel.frame));
    const same = state.sel.frame === sel.frame && state.sel.nodes.length > 0;
    if (!same || !sel.nodes.length) return pick(sel);
    const id = sel.nodes[0]!;
    const nodes = state.sel.nodes.includes(id) ? state.sel.nodes.filter((x) => x !== id) : [...state.sel.nodes.filter((x) => !els.get(id)?.contains(els.get(x) ?? null) && !els.get(x)?.contains(els.get(id) ?? null)), id];
    pick({ frame: sel.frame, nodes });
  }

  let lastTap = { at: 0, x: 0, y: 0 };
  function twice(): boolean {
    const now = performance.now();
    const again = now - lastTap.at < 420 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < (p.touch ? 24 : 6);
    lastTap = { at: again ? 0 : now, x: p.x, y: p.y };
    return again;
  }
  /** A second click goes in: to the element inside, or into the words. */
  function goIn(path: string[]) {
    const at = path.findIndex((id) => state.sel.nodes.includes(id));
    const next = path[at < 0 ? 1 : at + 1];
    if (next && at !== path.length - 1 && !(at >= 0 && !state.readOnly && isRich(path[at]!))) return pick({ frame: frameIdOf(path[0]!), nodes: [next] });
    const id = path[at];
    if (id && !state.readOnly) startType(id, { x: p.x, y: p.y });
  }

  // Come to with Tab, the board shows it has the keys; pressed, or once a key is used on it, what is selected shows that.
  let pressed = false;
  document.body.addEventListener("focus", () => document.body.classList.toggle("dz-ring", !pressed));
  document.body.addEventListener("blur", () => document.body.classList.remove("dz-ring"));
  function down(e: PointerEvent) {
    early = null;
    const on = e.target as HTMLElement;
    if (typing) {
      if (typing.span.contains(on)) return;
      endTyping(true);
    }
    if (renaming) {
      if (renaming === on) return;
      renaming.blur();
    }
    pressed = true;
    document.body.focus({ preventScroll: true });
    pressed = false;
    document.body.classList.remove("dz-ring");
    say({ t: "press" });
    glide = null;
    keep(e);
    if (p.touch) {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) {
        if (act) stopAct(false);
        return begin(pinch());
      }
      if (fingers.size > 2) return;
    }
    if (act) return;
    Object.assign(start, { x: p.x, y: p.y });
    // What is pressed as it plays keeps the look it has under the pointer, which it would lose to whatever holds the pointer.
    if (p.touch || !world.classList.contains("dz-live")) seize(e.pointerId);
    else unheld = e.pointerId;
    if (e.button === 1 || (e.button === 0 && (space || state.tool === "hand") && !on.dataset.note)) return begin(pan());
    if (e.button !== 0 || (cfg.mac && e.ctrlKey)) return;
    const { grip, turn, gap, label, note } = on.dataset;
    const rule = laid.hit(p.x, p.y);
    if (rule === "corner") return;
    if (rule && !rule.line) return startLine(rule.axis, null);
    if (note) return press({ drag: null, tap: () => openNote(note) });
    if (grip && !state.readOnly) return startSize(grip);
    if (turn && !state.readOnly) return startTurn(turn);
    if (gap && !state.readOnly) return startSpace(Number(gap));
    if (placing()) return startPlace();
    if (label && frames.has(label)) {
      const sel = { frame: label, nodes: [] };
      const more = p.shift;
      if (!p.touch && !more && !onFrames().includes(label)) pick(sel);
      return press({ drag: () => (state.readOnly || (p.touch && !onFrames().includes(label)) ? pan() : moveFrames(label)), hold: true, tap: () => (more ? toggle(sel) : (pick(sel), twice() && rename(label))) });
    }
    if (rule) return startLine(rule.axis, rule.line);
    const path = hit(p.x, p.y);
    if (!path) return press({ drag: () => (p.touch || state.readOnly ? pan() : marquee()), hold: true, tap: () => (twice(), pick({ frame: null, nodes: [] })) });
    const sel = choose(path, p.mod);
    const had = isPicked(path);
    if (!sel.nodes.length) {
      const f = sel.frame!;
      const own = onFrames().includes(f);
      const bare = !data.get(path[0]!)?.kids.some((k) => data.get(k)?.tag !== "#text");
      const more = p.shift;
      const alone = bare && !p.touch;
      if (alone && !own && !more) pick(sel);
      return press({ drag: () => (state.readOnly ? pan() : own || (alone && !more) ? moveFrames(f) : p.touch ? pan() : marquee()), hold: true, tap: () => (more ? toggle(sel) : (pick(sel), twice() && path.length === 1 && bare && !state.readOnly && startType(path[0]!, { x: p.x, y: p.y }))) });
    }
    if (p.shift) return press({ drag: () => (p.touch || state.readOnly ? pan() : had ? moveNodes() : marquee()), tap: () => toggle(sel) });
    if (!had && !p.touch) pick(sel);
    press({
      drag: () => (state.readOnly || (p.touch && !had) ? pan() : moveNodes()),
      hold: true,
      tap: () => {
        const second = twice();
        if (second && isPicked(path)) return goIn(path);
        pick(sel);
      },
    });
  }
  /** Out of a ruler, or one that is there: pressed without a drag, it is not in the way of what is under it. */
  function startLine(axis: "x" | "y", from: { frame: string | null; at: number } | null) {
    const cursor = axis === "x" ? "ew-resize" : "ns-resize";
    const within = (id: string): string[] => [id, ...(data.get(id)?.kids.flatMap(within) ?? [])];
    press({
      tap: () => void (from && clickOn()),
      drag: () => {
        const line = laid.pull(axis, from, {
          snapped,
          near: (id) => [...snapLines(within(frames.get(id)!.root).filter((k) => data.get(k)?.tag !== "#text"))[axis], ...laid.snaps(id)[axis].filter((x) => x.box)],
        });
        return {
          cursor,
          step: () => line.step(p.x, p.y, p.mod),
          cancel: line.cancel,
          end() {
            const edit = line.end();
            if (edit) say({ t: "edit", edit });
          },
        };
      },
    });
    shape(cursor);
  }
  /** A handle clicked rather than pulled is not there: the click is for what is under it. */
  function clickOn() {
    const path = hit(p.x, p.y);
    if (!path) return pick({ frame: null, nodes: [] });
    if (twice() && isPicked(path)) return goIn(path);
    pick(choose(path, p.mod));
  }
  function keep(e: PointerEvent | MouseEvent) {
    p.x = e.clientX;
    p.y = e.clientY;
    p.shift = e.shiftKey;
    p.mod = cfg.mac ? e.metaKey : e.ctrlKey;
    p.alt = e.altKey;
    if ("pointerType" in e) p.touch = e.pointerType === "touch";
  }
  let hovering = false;
  /** A press that isn't held yet: it is once it goes anywhere. */
  let unheld: number | null = null;
  function seize(id: number) {
    unheld = null;
    try {
      document.documentElement.setPointerCapture(id);
    } catch {
      // Gone already.
    }
  }
  function move(e: PointerEvent) {
    if (unheld === e.pointerId && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 3) seize(e.pointerId);
    // Let go where this frame wasn't told of it: what was being done ends where it was last seen.
    if (act && e.pointerType === "mouse" && !e.buttons) return stopAct(true);
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size < 2) keep(e);
    if (act) return need();
    if (typing || p.touch || hovering) return;
    // Once a frame, however often the pointer reports.
    hovering = true;
    const on = e.target as HTMLElement;
    requestAnimationFrame(() => {
      hovering = false;
      if (act || typing) return;
      if (altHeld !== p.alt) {
        altHeld = p.alt;
        need();
      }
      const at = on.dataset?.gap ? Number(on.dataset.gap) : -1;
      if (at !== spaceOn || spaces.length) (spaceOn = at), need();
      const over = on.dataset ?? {};
      // A handle is in front of a line, and a ruler in front of everything.
      const rule = space || state.tool === "hand" ? null : laid.hover(p.x, p.y, over.grip || over.gap || over.label || over.note || placing() ? -1 : 4);
      shape(rule ?? undefined);
      if (rule) return setHover(null);
      if (on.dataset?.label) return setHover(on.dataset.label);
      if (at >= 0 || on.dataset?.turn || on.dataset?.grip || on.dataset?.note || space || state.tool === "hand") return setHover(null);
      if (placing()) return aim();
      const path = hit(p.x, p.y);
      const sel = path && choose(path, p.mod);
      setHover(sel ? (sel.nodes[0] ?? null) : null);
    });
  }
  function up(e: PointerEvent) {
    unheld = null;
    fingers.delete(e.pointerId);
    if (!act) return;
    if (p.touch && fingers.size) return;
    keep(e);
    stopAct(true);
  }
  function lost(e: PointerEvent) {
    fingers.delete(e.pointerId);
    if (act) stopAct(false);
  }

  function pinch(): Act {
    const now = () => {
      const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)) };
    };
    const from = { ...now(), view: { ...view } };
    return {
      step() {
        if (fingers.size < 2) return;
        const at = now();
        const z = clamp((from.view.z * at.d) / from.d, MIN, MAX);
        Object.assign(view, { z, x: at.x - ((from.x - from.view.x) * z) / from.view.z, y: at.y - ((from.y - from.view.y) * z) / from.view.z });
        viewMoved = true;
      },
      end() {},
    };
  }

  /** A box pulled over the ground: every element it touches in one frame, or the frame when it goes around all of it. */
  let areaBox: Box | null = null;
  const pulled = (square = false): Box => {
    const a = toWorld(start.x, start.y);
    const b = toWorld(p.x, p.y);
    let w = Math.abs(b.x - a.x);
    let h = Math.abs(b.y - a.y);
    if (square) w = h = Math.max(w, h);
    return { x: b.x < a.x ? a.x - w : a.x, y: b.y < a.y ? a.y - h : a.y, w, h };
  };
  function marquee(): Act {
    const origin = toWorld(start.x, start.y);
    const base: DesignSelection = p.shift ? state.sel : { frame: null, nodes: [] };
    let kids: { frame: string; box: Box; nodes: { id: string; box: Box }[] }[] | null = null;
    const touch = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    return {
      edge: true,
      step() {
        const at = toScreen({ ...origin, w: 0, h: 0 });
        Object.assign(start, { x: at.x, y: at.y });
        const b = pulled();
        put(area, toScreen(b));
        kids ??= [...frames.values()].map((f) => ({
          frame: f.id,
          box: rectOf(f.id)!,
          nodes: (data.get(f.root)?.kids ?? []).flatMap((id) => {
            const box = data.get(id)?.tag === "#text" || data.get(id)?.locked ? null : rectOf(id);
            return box && box.w && box.h ? [{ id, box }] : [];
          }),
        }));
        const on = kids.filter((k) => touch(b, k.box));
        const wholes = on.filter((k) => k.box.x >= b.x && k.box.y >= b.y && k.box.x + k.box.w <= b.x + b.w && k.box.y + k.box.h <= b.y + b.h).map((k) => k.frame);
        const had = base.nodes.length ? [] : (base.frames ?? (base.frame ? [base.frame] : []));
        // Around more than one frame, it is the frames that are meant; and going on from frames with Shift, more of them.
        if (wholes.length > 1 || (wholes.length && had.length)) return pick(framed([...new Set([...had, ...wholes])], base.frame));
        const whole = on.find((k) => k.frame === wholes[0]);
        const f = on.find((k) => k.frame === base.frame) ?? on.find((k) => inside(k.box, origin.x, origin.y)) ?? on[0];
        const nodes = f && f !== whole ? f.nodes.filter((n) => touch(b, n.box)).map((n) => n.id) : [];
        if (f && nodes.length) pick({ frame: f.frame, nodes: [...new Set([...(base.frame === f.frame ? base.nodes : []), ...nodes])] });
        else if (whole) pick({ frame: whole.frame, nodes: [] });
        else pick(base);
      },
      end() {},
    };
  }

  // ── Carrying elements ──

  const isFree = (cs: CSSStyleDeclaration | null) => cs?.position === "absolute" || cs?.position === "fixed";
  function flowOf(el: Element): { axis: "row" | "column"; back: boolean; wraps: boolean } {
    const cs = getComputedStyle(el);
    const rtl = cs.direction === "rtl";
    if (cs.display.includes("flex")) {
      const row = cs.flexDirection.startsWith("row");
      return { axis: row ? "row" : "column", back: cs.flexDirection.endsWith("reverse") !== (row && rtl), wraps: cs.flexWrap !== "nowrap" };
    }
    if (cs.display.includes("grid")) {
      const cols = cs.gridTemplateColumns.split(" ").filter((x) => /\d/.test(x)).length;
      return { axis: cols > 1 || cs.gridAutoFlow.startsWith("column") ? "row" : "column", back: cols > 1 && rtl, wraps: cols > 1 };
    }
    const kids = [...el.children].filter((k) => idOf.has(k));
    const line = kids.length > 0 && kids.every((k) => getComputedStyle(k).display.startsWith("inline"));
    return { axis: line ? "row" : "column", back: line && rtl, wraps: line };
  }
  interface Kids {
    box: Box;
    axis: "row" | "column";
    back: boolean;
    flows: boolean;
    list: { id: string; box: Box }[];
    /** Its padding box's corner, where left and top are counted from. */
    corner: { x: number; y: number };
  }
  /** A box and what flows in it, measured once a drag: nothing moves in it until the drag is done. */
  const kidsOf = new Map<string, Kids>();
  function measureKids(id: string): Kids {
    const had = kidsOf.get(id);
    if (had) return had;
    const el = els.get(id) as Element;
    const box = rectOf(id) ?? { x: 0, y: 0, w: 0, h: 0 };
    const list = data.get(id)!.kids.flatMap((k) => {
      const kid = els.get(k);
      const d = data.get(k);
      if (!kid || !d || d.hidden || dragged.includes(k) || (kid instanceof Text ? !kid.data.trim() : isFree(getComputedStyle(kid)))) return [];
      const b = rectOf(k);
      return b ? [{ id: k, box: b }] : [];
    });
    const cs = getComputedStyle(el);
    const out: Kids = { box, ...flowOf(el), list, flows: list.length > 0 || /flex|grid/.test(cs.display), corner: { x: box.x + (parseFloat(cs.borderLeftWidth) || 0), y: box.y + (parseFloat(cs.borderTopWidth) || 0) } };
    kidsOf.set(id, out);
    return out;
  }
  const isWords = (id: string) => {
    const kids = data.get(id)?.kids ?? [];
    return kids.length > 0 && kids.every((k) => data.get(k)?.tag === "#text");
  };
  /** Words with only parts of a line among them: typed as one. */
  const inLine = (id: string): boolean => ((d) => !!d && (d.tag === "#text" || (/^(a|b|strong|i|em|u|s|del|ins|span|small|mark|code|sub|sup|br)$/.test(d.tag) && !d.fx && d.kids.every(inLine))))(data.get(id));
  const isRich = (id: string): boolean => {
    const d = data.get(id);
    return !!d && !d.svg && d.kids.some((k) => data.get(k)?.tag === "#text" && data.get(k)!.text!.trim()) && d.kids.some((k) => data.get(k)?.tag !== "#text") && d.kids.every(inLine);
  };
  const takes = (id: string, root = false) => {
    const d = data.get(id);
    return !!d && d.tag !== "#text" && !d.svg && !HOLDS_NOTHING.test(d.tag) && (root || (!isWords(id) && !WORDS.test(d.tag))) && !d.locked;
  };
  /** Where something let go here would land. `own`: the box it came from, which it stays in while the pointer does. */
  function landingAt(x: number, y: number, o: { own?: string | null; nest?: string | null; deep?: boolean } = {}): (Landing & { line: Box | null; box: Box }) | null {
    const at = toWorld(x, y);
    let id: string | null = null;
    if (o.own && !o.deep && inside(measureKids(o.own).box, at.x, at.y, 10 / view.z)) id = o.nest ?? o.own;
    else {
      const path = hit(x, y);
      if (!path) return null;
      id = [...path].reverse().find((n) => !dragged.includes(n) && takes(n)) ?? (takes(path[0]!, true) ? path[0]! : null);
    }
    if (!id) return null;
    const frame = frameIdOf(id);
    if (!frame) return null;
    const k = measureKids(id);
    const all = data.get(id)!.kids;
    if (!k.flows) return { frame, parent: id, index: all.length, free: { x: tidy(at.x - k.corner.x), y: tidy(at.y - k.corner.y) }, line: null, box: k.box };
    if (!k.list.length) return { frame, parent: id, index: all.length, free: null, line: null, box: k.box };
    const row = k.axis === "row";
    const far = (b: Box) => Math.hypot(Math.max(b.x - at.x, 0, at.x - b.x - b.w), Math.max(b.y - at.y, 0, at.y - b.y - b.h));
    const near = k.list.reduce((a, b) => (far(b.box) < far(a.box) ? b : a));
    const past = row ? at.x > near.box.x + near.box.w / 2 : at.y > near.box.y + near.box.h / 2;
    const after = past !== k.back;
    // The line sits halfway to the neighbour on that side, when there is one on the same row.
    const n = k.list.indexOf(near);
    const beside = k.list[n + (after ? 1 : -1)]?.box;
    const edge = row ? (past ? near.box.x + near.box.w : near.box.x) : past ? near.box.y + near.box.h : near.box.y;
    const other = beside && (row ? (past ? beside.x : beside.x + beside.w) : past ? beside.y : beside.y + beside.h);
    const level = beside && (row ? Math.abs(beside.y - near.box.y) < Math.max(near.box.h, beside.h) : true);
    const gap = other !== undefined && level && (past ? other >= edge - 1 : other <= edge + 1) ? (edge + other) / 2 : edge + (past ? 3 : -3) / view.z;
    const across = k.list.filter((c) => (row ? Math.abs(c.box.y + c.box.h / 2 - near.box.y - near.box.h / 2) < near.box.h : true)).map((c) => c.box);
    const span = union(across)!;
    const line: Box = row ? { x: gap, y: span.y, w: 0, h: span.h } : { x: span.x, y: gap, w: span.w, h: 0 };
    return { frame, parent: id, index: all.indexOf(near.id) + (after ? 1 : 0), free: null, line, box: k.box };
  }
  const bare = (l: Landing | null): Landing | null => (l ? { frame: l.frame, parent: l.parent, index: l.index, free: l.free } : null);
  function showLanding(l: ReturnType<typeof landingAt>) {
    put(landBox, l ? toScreen(l.box) : null, 1);
    if (!l?.line) return void (drop.style.display = "none");
    const b = toScreen(l.line);
    put(drop, l.line.w ? { x: b.x, y: b.y - 1, w: b.w, h: 2 } : { x: b.x - 1, y: b.y, w: 2, h: b.h });
  }

  const shifted = (el: HTMLElement | SVGElement): { x: number; y: number } => {
    const [x = "0", y = "0"] = getComputedStyle(el).translate === "none" ? [] : getComputedStyle(el).translate.split(" ");
    return { x: parseFloat(x) || 0, y: parseFloat(y) || 0 };
  };
  /** What the last drag of elements placed by hand came to, as a change to each: by how far, from whatever it is held by. */
  interface Base {
    id: string;
    el: HTMLElement;
    was: { x: number; y: number };
    box: Box;
    left: number;
    top: number;
    right: number;
    bottom: number;
  }
  function baseOf(id: string): Base {
    const el = els.get(id) as HTMLElement;
    const cs = getComputedStyle(el);
    const n = (k: "left" | "top" | "right" | "bottom") => parseFloat(cs[k]) || 0;
    return { id, el, was: shifted(el), box: rectOf(id) ?? { x: 0, y: 0, w: 0, h: 0 }, left: n("left"), top: n("top"), right: n("right"), bottom: n("bottom") };
  }
  function byHand(b: Base, dx: number, dy: number) {
    const s = data.get(b.id)!.style!;
    const patch: Record<string, string | null> = {};
    const go = (near: "left" | "top", far: "right" | "bottom", size: string, by: number) => {
      if (!by) return;
      const n = near in s || "inset" in s;
      const f = far in s || "inset" in s;
      if (n || !f) patch[near] = `${tidy(b[near] + by)}px`;
      if (f && !(n && size in s)) patch[far] = `${tidy(b[far] - by)}px`;
    };
    go("left", "right", "width", dx);
    go("top", "bottom", "height", dy);
    return { id: b.id, patch };
  }
  /** Where left and top are counted from in a box, and whether it has first to be made what they are counted from. */
  function zeroOf(id: string): { x: number; y: number; hold: boolean } {
    let el = els.get(id) as HTMLElement;
    const loose = getComputedStyle(el).position === "static";
    // One that holds something placed from further out goes on not being what that counts from.
    const hold = loose && !data.get(id)!.kids.some((k) => ((kid) => kid instanceof Element && isFree(getComputedStyle(kid)))(els.get(k)));
    if (loose && !hold) while (el.parentElement && el.parentElement !== world && getComputedStyle(el).position === "static") el = el.parentElement;
    const cs = getComputedStyle(el);
    const b = worldRect(el.getBoundingClientRect());
    return { x: b.x + (parseFloat(cs.borderLeftWidth) || 0), y: b.y + (parseFloat(cs.borderTopWidth) || 0), hold };
  }
  /** Placed in another box where it is now. */
  function placedIn(b: Base, at: { x: number; y: number }, dx: number, dy: number) {
    const s = data.get(b.id)!.style!;
    const cs = getComputedStyle(b.el);
    const w = b.el.offsetWidth ?? b.box.w;
    const h = b.el.offsetHeight ?? b.box.h;
    const n = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0;
    const patch: Record<string, string | null> = { inset: null, right: null, bottom: null, position: "absolute", left: `${tidy(b.box.x + (b.box.w - w) / 2 + dx - at.x - n("margin-left"))}px`, top: `${tidy(b.box.y + (b.box.h - h) / 2 + dy - at.y - n("margin-top"))}px` };
    // A size that came from the box it was in is written down, or it would be another in this one.
    const held = (size: string, a: string, z: string) => /%|v[wh]/.test(s[size] ?? "") || (!(size in s) && ("inset" in s || (a in s && z in s)));
    if (held("width", "left", "right")) patch.width = `${tidy(w)}px`;
    if (held("height", "top", "bottom")) patch.height = `${tidy(h)}px`;
    return { id: b.id, patch };
  }
  function moveNodes(): Act | null {
    const ids = state.sel.nodes.filter((id) => els.get(id) instanceof Element && !data.get(id)?.locked);
    if (!ids.length) return null;
    const first = els.get(ids[0]!) as HTMLElement;
    const free = isFree(getComputedStyle(first));
    const all = ids.filter((id) => isFree(getComputedStyle(els.get(id) as Element)) === free);
    const from = toWorld(start.x, start.y);
    const bases = all.map(baseOf);
    const own = parentId(all[0]!);
    const whole = union(bases.map((b) => b.box))!;
    dragged = all;
    moving = true;
    for (const b of bases) b.el.classList.add("dz-calm", free ? "dz-pass" : "dz-held");
    const linesOf = new Map<string, Snaps>();
    const linesIn = (id: string) => linesOf.get(id) ?? (linesOf.set(id, withLaid(snapLines([id, ...data.get(id)!.kids.filter((k) => !all.includes(k))]), frameIdOf(id))), linesOf.get(id)!);
    let dx = 0;
    let dy = 0;
    let land: ReturnType<typeof landingAt> = null;
    let nest: string | null = null;
    let over: string | null = null;
    let since = 0;
    const lift = () => {
      for (const b of bases) {
        touched.add(b.id);
        b.el.style.setProperty("translate", `${b.was.x + dx}px ${b.was.y + dy}px`, "important");
      }
      boxes.sel = bases.map((b) => ({ ...b.box, x: b.box.x + dx, y: b.box.y + dy }));
    };
    /** The box under the pointer that there is room for them in; null on the ground. */
    const holder = (): string | null => {
      const path = hit(p.x, p.y);
      if (!path) return null;
      return [...path].reverse().find((n, i) => i === path.length - 1 || (takes(n) && ((b) => !!b && b.w * b.h > whole.w * whole.h)(rectOf(n)))) ?? null;
    };
    const began = free ? holder() : null;
    let into: string | null = own;
    const act: Act = {
      edge: true,
      cursor: free ? "move" : "grabbing",
      cancel() {},
      step() {
        const at = toWorld(p.x, p.y);
        dx = at.x - from.x;
        dy = at.y - from.y;
        const cursor = p.alt ? "copy" : free ? "move" : "grabbing";
        if (cursor !== act.cursor) (act.cursor = cursor), shape();
        if (free) {
          // Over another box it goes into it, staying where it is let go; with Cmd or Ctrl held it stays in its own.
          const on = holder();
          const stays = p.mod || on === began || (on === null && !!own && inside(rectOf(own)!, at.x, at.y));
          into = stays ? own : on;
          const other = into !== own;
          if (p.shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
          if (dx) dx = snapped(whole.x + dx) - whole.x;
          if (dy) dy = snapped(whole.y + dy) - whole.y;
          const s = p.mod || !into ? { x: 0, y: 0, lines: [] } : snap({ ...whole, x: whole.x + dx, y: whole.y + dy }, linesIn(into), !(p.shift && !dx), !(p.shift && !dy));
          dx += s.x;
          dy += s.y;
          guides = s.lines;
          paintLines(guides);
          put(landBox, other && into ? toScreen(rectOf(into)!) : null, 1);
          twins(p.alt ? () => bases.map((b) => ((c) => (c.setAttribute("style", styleOf(data.get(b.id)!)), c.classList.remove("dz-calm"), b.el.before(c), c))(b.el.cloneNode(true) as HTMLElement)) : null);
          return lift();
        }
        lift();
        // Resting on a box beside it opens that box, so it can be put in; passing over it only goes past.
        const inOwn = own && inside(measureKids(own).box, at.x, at.y);
        const kid = inOwn ? measureKids(own).list.find((k) => takes(k.id) && inside({ x: k.box.x + k.box.w * 0.15, y: k.box.y + k.box.h * 0.15, w: k.box.w * 0.7, h: k.box.h * 0.7 }, at.x, at.y)) : undefined;
        if ((kid?.id ?? null) !== over) {
          over = kid?.id ?? null;
          since = performance.now();
        }
        nest = over && performance.now() - since > 450 ? over : nest && inOwn && inside(measureKids(nest).box, at.x, at.y) ? nest : null;
        land = landingAt(p.x, p.y, { own, nest, deep: p.mod });
        showLanding(land);
      },
      end() {
        if (all.length < ids.length && (dx || dy)) say({ t: "stayed", placed: free });
        const out = () => say({ t: "edit", edit: { op: "out", items: bases.map((b) => ({ id: b.id, box: { ...b.box, x: tidy(b.box.x + dx), y: tidy(b.box.y + dy) } })), copy: p.alt } });
        if (free) {
          if (!dx && !dy) return settle();
          if (!into) return out();
          if (into === own) {
            if (!p.alt) return say({ t: "edit", edit: { op: "style", label: "moving", patches: bases.map((b) => byHand(b, dx, dy)) } });
            // Copies all go in one box: one whose own was another counts its place from this one.
            const zero = bases.some((b) => parentId(b.id) !== own) ? zeroOf(own!) : null;
            return say({ t: "edit", edit: { op: "free", parent: own!, patches: bases.map((b) => (zero && parentId(b.id) !== own ? placedIn(b, zero, dx, dy) : byHand(b, dx, dy))), hold: !!zero?.hold, copy: true } });
          }
          const zero = zeroOf(into);
          return say({ t: "edit", edit: { op: "free", parent: into, patches: bases.map((b) => placedIn(b, zero, dx, dy)), hold: zero.hold, copy: p.alt } });
        }
        if (land) return say({ t: "edit", edit: { op: "move", ids: all, parent: land.parent, index: land.index, copy: p.alt } });
        if (!hit(p.x, p.y)) return out();
        settle();
      },
    };
    return act;
  }

  // ── Guides ──

  interface Snaps {
    x: Snap[];
    y: Snap[];
  }
  /** And what is laid over the frame they are in. */
  const withLaid = (s: Snaps | null, frame: string | null): Snaps => ((l) => ({ x: [...(s?.x ?? []), ...l.x], y: [...(s?.y ?? []), ...l.y] }))(laid.snaps(frame));
  const snapLines = (ids: string[]): Snaps => {
    const all = ids.slice(0, 400).flatMap((id) => rectOf(id) ?? []).filter((b) => b.w && b.h);
    return { x: all.flatMap((box) => [box.x, box.x + box.w / 2, box.x + box.w].map((at) => ({ at, box }))), y: all.flatMap((box) => [box.y, box.y + box.h / 2, box.y + box.h].map((at) => ({ at, box }))) };
  };
  /** How far to nudge a box so an edge or its middle meets one of the lines, and the lines to show for it. */
  function snap(b: Box, s: Snaps, sx = true, sy = true, edges?: string): { x: number; y: number; lines: Line[] } {
    const near = 6 / view.z;
    const one = (at: number[], lines: Snaps["x"]) => {
      let best: { by: number; at: number } | null = null;
      for (const [i, a] of at.entries()) for (const l of lines) if (Math.abs(l.at - a) < near && !(l.edge && !edges && i === 1) && (!best || Math.abs(l.at - a) < Math.abs(best.by))) best = { by: l.at - a, at: l.at };
      return best;
    };
    const xs = !edges ? [b.x, b.x + b.w / 2, b.x + b.w] : edges.includes("w") ? [b.x] : edges.includes("e") ? [b.x + b.w] : [];
    const ys = !edges ? [b.y, b.y + b.h / 2, b.y + b.h] : edges.includes("n") ? [b.y] : edges.includes("s") ? [b.y + b.h] : [];
    const x = sx ? one(xs, s.x) : null;
    const y = sy ? one(ys, s.y) : null;
    const to = { ...b, x: b.x + (x?.by ?? 0), y: b.y + (y?.by ?? 0) };
    const lines: Line[] = [];
    if (x) {
      const met = s.x.flatMap((l) => (l.at === x.at && l.box ? [l.box] : []));
      const u = union([to, ...met])!;
      if (met.length) lines.push({ x: x.at, y: u.y, w: 0, h: u.h });
    }
    if (y) {
      const met = s.y.flatMap((l) => (l.at === y.at && l.box ? [l.box] : []));
      const u = union([to, ...met])!;
      if (met.length) lines.push({ x: u.x, y: y.at, w: u.w, h: 0 });
    }
    return { x: x?.by ?? 0, y: y?.by ?? 0, lines };
  }

  // ── Frames, moved and pulled ──

  /** A frame dragged takes the others selected with it. */
  function moveFrames(id: string): Act | null {
    if (!onFrames().includes(id)) pick({ frame: id, nodes: [] });
    const all = onFrames().map((x) => frames.get(x)!).filter((f) => !data.get(f.root)?.locked);
    if (!all.some((f) => f.id === id)) return null;
    const from = toWorld(start.x, start.y);
    dragged = all.map((f) => f.id);
    const lines = withLaid(snapLines(order.filter((x) => !dragged.includes(x))), null);
    const was = all.map((f) => ({ f, x: f.x, y: f.y }));
    const whole = union(all.map((f) => ({ x: f.x, y: f.y, w: f.bw, h: f.bh })))!;
    const noted = new Set(state.notes.filter((n) => dragged.includes(n.frame)).map((n) => n.id));
    let dx = 0;
    let dy = 0;
    const act: Act = {
      edge: true,
      cursor: "move",
      step() {
        const at = toWorld(p.x, p.y);
        dx = at.x - from.x;
        dy = at.y - from.y;
        if (p.shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        if (dx) dx = snapped(whole.x + dx) - whole.x;
        if (dy) dy = snapped(whole.y + dy) - whole.y;
        const s = p.mod ? { x: 0, y: 0, lines: [] } : snap({ ...whole, x: whole.x + dx, y: whole.y + dy }, lines);
        dx = tidy(dx + s.x);
        dy = tidy(dy + s.y);
        for (const b of was) {
          Object.assign(b.f, { x: tidy(b.x + dx), y: tidy(b.y + dy) });
          touched.add(b.f.id);
          size(b.f);
        }
        guides = s.lines;
        paintLines(guides);
        boxes.sel = dragged.map((x) => rectOf(x)!);
        if (noted.size) measureNext = true;
        const cursor = p.alt ? "copy" : "move";
        if (cursor !== act.cursor) (act.cursor = cursor), shape();
        twins(p.alt ? () => was.map((b) => ((c) => (c.removeAttribute("data-f"), Object.assign(c.style, { left: `${b.x}px`, top: `${b.y}px` }), b.f.box.before(c), names.push({ el: Object.assign(make("dz-label", over), { textContent: b.f.name }), x: b.x, y: b.y }), c))(b.f.box.cloneNode(true) as HTMLElement)) : null);
      },
      end() {
        if (!dx && !dy) return settle();
        say({ t: "edit", edit: { op: "frames", label: "moving", patches: was.map((b) => ({ id: b.f.id, patch: { x: b.f.x, y: b.f.y } })), copy: p.alt } });
      },
    };
    return act;
  }
  /** Whole pixels, unless that is turned off. */
  const snapped = (n: number) => (state.loose ? tidy(n) : Math.round(n));

  /** What the handles pull: every frame selected, or every element, but words on their own and what is locked. */
  function canSize(): boolean {
    return picked().length > 0 && picked().every((id) => els.get(id) instanceof Element && !data.get(id)!.locked);
  }
  function startSize(dir: string) {
    if (!canSize()) return;
    const cursor = sizeCursor(dir, boxes.turned?.deg ?? 0);
    press({ drag: () => ({ ...sizeAll(dir), cursor }), tap: () => void (twice() && say({ t: "edit", edit: { op: "fit", how: p.alt ? "fill" : "fit", axis: dir.length > 1 ? "both" : /[ew]/.test(dir) ? "width" : "height" } })) });
    shape(cursor);
  }
  /** The box a handle has been pulled to, from the one it began at. `ratio`: its sides keep their proportion. `middle`: it grows both ways. */
  function pulledTo(b: Box, dir: string, dx: number, dy: number, o: { ratio?: boolean; middle?: boolean; least: number }): Box {
    const by = o.middle ? 2 : 1;
    let w = b.w + by * (dir.includes("e") ? dx : dir.includes("w") ? -dx : 0);
    let h = b.h + by * (dir.includes("s") ? dy : dir.includes("n") ? -dy : 0);
    if (o.ratio && b.w > 0 && b.h > 0) {
      const k = dir.length === 1 ? (dir === "e" || dir === "w" ? w / b.w : h / b.h) : Math.max(w / b.w, h / b.h);
      w = b.w * k;
      h = b.h * k;
    }
    w = Math.max(o.least, snapped(w));
    h = Math.max(o.least, snapped(h));
    return { x: o.middle ? b.x + (b.w - w) / 2 : dir.includes("w") ? b.x + b.w - w : b.x, y: o.middle ? b.y + (b.h - h) / 2 : dir.includes("n") ? b.y + b.h - h : b.y, w, h };
  }
  interface Sizer {
    id: string;
    b: Box;
    /** Shown at that size and place; `w` and `h`: which of its sides are the ones changed. */
    lay(to: Box, w: boolean, h: boolean): void;
  }
  function frameSizer(f: Fr): Sizer {
    return {
      id: f.id,
      b: { x: f.x, y: f.y, w: f.bw, h: f.bh },
      // A side that was as big as what is in it stays so unless it is the one pulled.
      lay(to, w, h) {
        Object.assign(f, { x: tidy(to.x), y: tidy(to.y), w: w ? tidy(to.w) : f.line.w, h: h ? tidy(to.h) : f.line.h });
        size(f);
      },
    };
  }
  function nodeSizer(id: string, patches: Map<string, Record<string, string | null>>): Sizer {
    const el = els.get(id) as HTMLElement;
    const cs = getComputedStyle(el);
    // Its own size, not that of the box around it when it is turned.
    const b = laidOut(el, rectOf(id)!);
    const s = data.get(id)!.style!;
    const free = isFree(cs);
    const near = baseOf(id);
    const parent = el.parentElement!;
    const flex = !free && getComputedStyle(parent).display.includes("flex") ? flowOf(parent).axis : null;
    const inline = cs.display === "inline" && !isPicture(el);
    el.classList.add("dz-calm");
    return {
      id,
      b,
      lay(to, setW, setH) {
        const patch: Record<string, string | null> = {};
        patches.set(id, patch);
        if (setW) patch.width = `${tidy(to.w)}px`;
        if (setH) patch.height = `${tidy(to.h)}px`;
        if (inline) patch.display = "inline-block";
        // One that grows to fill its row takes no size until it stops growing.
        if (flex && (flex === "row" ? setW : setH) && ("flex" in s || "flex-grow" in s || "flex-basis" in s)) Object.assign(patch, { "flex-grow": null, "flex-shrink": null, "flex-basis": null, flex: "none" });
        if (free) {
          const side = (a: "left" | "top", z: "right" | "bottom", first: number, last: number) => {
            const n = a in s || "inset" in s;
            const r = z in s || "inset" in s;
            if ((n || !r) && first) patch[a] = `${tidy(near[a] + first)}px`;
            if (r && (last || first)) patch[z] = `${tidy(near[z] - last)}px`;
          };
          side("left", "right", to.x - b.x, to.x + to.w - b.x - b.w);
          side("top", "bottom", to.y - b.y, to.y + to.h - b.y - b.h);
        }
        const show = () => {
          el.setAttribute("style", styleOf(data.get(id)!));
          for (const k in patch) patch[k] === null ? el.style.removeProperty(k) : el.style.setProperty(k, patch[k]!, "important");
        };
        show();
        // Squeezed by the row it is in all the same: it is told to hold its size.
        if (flex && el instanceof HTMLElement && !patch.flex && ((flex === "row" && setW && el.offsetWidth < to.w - 1) || (flex === "column" && setH && el.offsetHeight < to.h - 1))) {
          patch["flex-shrink"] = "0";
          show();
        }
      },
    };
  }
  /** The picture an element shows, and where in it that lies, from its padding box: its own, or one that was cropped before. */
  function pictureIn(id: string): { el: HTMLElement; pic: Box; kept: string | null } | null {
    const d = data.get(id)!;
    const el = els.get(id);
    if (el instanceof HTMLImageElement) {
      if (!el.naturalWidth || !el.naturalHeight) return null;
      const cs = getComputedStyle(el);
      const n = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0;
      const [w, h] = [el.clientWidth - n("padding-left") - n("padding-right"), el.clientHeight - n("padding-top") - n("padding-bottom")];
      const [kx, ky] = [w / el.naturalWidth, h / el.naturalHeight];
      const k = { fill: 0, none: 1, cover: Math.max(kx, ky), contain: Math.min(kx, ky), "scale-down": Math.min(1, kx, ky) }[cs.objectFit] ?? 0;
      const pic = k ? { w: el.naturalWidth * k, h: el.naturalHeight * k } : { w, h };
      const [px = "50%", py = "50%"] = cs.objectPosition.split(" ");
      const off = (v: string, room: number) => (v.endsWith("%") ? (room * parseFloat(v)) / 100 : parseFloat(v) || 0);
      return { el, pic: { x: n("padding-left") + off(px, w - pic.w), y: n("padding-top") + off(py, h - pic.h), ...pic }, kept: null };
    }
    const kid = d.kids.length === 1 ? els.get(d.kids[0]!) : null;
    if (!(el instanceof HTMLElement) || !(kid instanceof HTMLImageElement) || !/hidden|clip/.test(getComputedStyle(el).overflowX) || getComputedStyle(kid).position !== "absolute") return null;
    return { el, pic: { x: kid.offsetLeft, y: kid.offsetTop, w: kid.offsetWidth, h: kid.offsetHeight }, kept: d.kids[0]! };
  }
  const isPicture = (el: Element) => /^(img|svg|video|canvas)$/i.test(el.tagName);
  /** Whatever is selected, pulled as one: each keeps its part of the whole, in size and in place. */
  function sizeAll(dir: string): Act {
    const on = onFrames();
    const patches = new Map<string, Record<string, string | null>>();
    const all = on.length ? on.map((id) => frameSizer(frames.get(id)!)) : state.sel.nodes.filter(rectOf).map((id) => nodeSizer(id, patches));
    const one = all.length === 1 ? all[0]! : null;
    const el = one && !on.length ? (els.get(one.id) as HTMLElement) : null;
    const shown = one && el ? pictureIn(one.id) : null;
    let crop: Box | null = null;
    const turn = el ? turnOf(el) : { own: 0, deg: 0, k: 1 };
    const b = one ? one.b : union(all.map((x) => x.b))!;
    const from = toWorld(start.x, start.y);
    const least = on.length ? 8 : 1;
    const wide = /[ew]/.test(dir);
    const tall = /[ns]/.test(dir);
    dragged = all.map((x) => x.id);
    const own = on.length ? null : parentId(all[0]!.id);
    const free = !on.length && all.every((x) => isFree(getComputedStyle(els.get(x.id) as Element)));
    let lines = turn.deg ? null : on.length ? withLaid(snapLines(order.filter((x) => !on.includes(x))), null) : withLaid(free && own ? snapLines([own, ...data.get(own)!.kids.filter((k) => !dragged.includes(k))]) : null, frameIdOf(all[0]!.id));
    /** No further out than the picture goes, on the sides that are pulled; `crop` is then where it lies in what is left. */
    const cut = (to: Box, pic: Box, of: HTMLElement) => {
      const [bx, by] = [of.clientLeft, of.clientTop];
      const [ox, oy] = [of.offsetWidth - of.clientWidth, of.offsetHeight - of.clientHeight];
      const at = { x: b.x + bx + pic.x, y: b.y + by + pic.y };
      const side = (a: "x" | "y", l: "w" | "h", near: boolean, far: boolean, first: number, extra: number) => {
        const from = near ? Math.max(to[a], at[a] - first) : to[a];
        const till = far ? Math.min(to[a] + to[l], at[a] + pic[l] - first + extra) : to[a] + to[l];
        to[a] = from;
        to[l] = Math.max(1, till - from);
      };
      side("x", "w", dir.includes("w") || p.alt, dir.includes("e") || p.alt, bx, ox);
      side("y", "h", dir.includes("n") || p.alt, dir.includes("s") || p.alt, by, oy);
      const [w, h] = [Math.max(1, to.w - ox), Math.max(1, to.h - oy)];
      const part = (n: number) => Math.round(n * 1e4) / 1e4;
      crop = { x: part((at.x - to.x - bx) / w), y: part((at.y - to.y - by) / h), w: part(pic.w / w), h: part(pic.h / h) };
    };
    const uncut = (of: { el: HTMLElement; kept: string | null }) => (of.kept ? dress(data.get(of.kept)!) : of.el.style.removeProperty("object-view-box"));
    /** Seen as it will be, before the page has put the picture in a box of its own. */
    const showCut = (of: { el: HTMLElement; kept: string | null }, c: Box) => {
      if (of.kept) {
        touched.add(of.kept);
        const kid = els.get(of.kept) as HTMLElement;
        for (const [k, v] of [["left", c.x], ["top", c.y], ["width", c.w], ["height", c.h]] as const) kid.style.setProperty(k, `${v * 100}%`, "important");
      } else {
        const parts = [-c.y / c.h, 1 - (1 - c.x) / c.w, 1 - (1 - c.y) / c.h, -c.x / c.w].map((n) => `${n * 100}%`);
        of.el.style.setProperty("object-fit", "fill", "important");
        of.el.style.setProperty("object-view-box", `inset(${parts.join(" ")})`, "important");
      }
    };
    /** Turned from the board's way round to its own. */
    const round = (x: number, y: number, deg: number) => ((a) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }))((deg * Math.PI) / 180);
    const act: Act = {
      edge: true,
      step() {
        const at = toWorld(p.x, p.y);
        let { x: dx, y: dy } = round((at.x - from.x) / turn.k, (at.y - from.y) / turn.k, -turn.deg);
        const o = { ratio: el && (isPicture(el) || shown) && dir.length > 1 ? !p.shift : p.shift, middle: p.alt && (free || on.length > 0), least };
        // Held on a picture, Cmd or Ctrl cuts it to size instead of stretching it.
        const cuts = !!shown && p.mod;
        if (cuts) o.ratio = p.shift;
        guides = [];
        let met = false;
        if (lines && !o.ratio && !p.mod) {
          const s = snap(pulledTo(b, dir, dx, dy, { ...o, ratio: false }), lines, true, true, dir);
          dx += s.x;
          dy += s.y;
          guides = s.lines;
          met = !!(s.x || s.y);
        }
        paintLines(guides);
        const to = pulledTo(b, dir, dx, dy, o);
        if (one && shown) {
          if (cuts) cut(to, shown.pic, shown.el);
          else if (crop) {
            crop = null;
            uncut(shown);
          }
        }
        const setW = wide || !!o.ratio || cuts;
        const setH = tall || !!o.ratio || cuts;
        for (const x of all) {
          touched.add(x.id);
          if (!one) {
            const [kx, ky] = [b.w ? to.w / b.w : 1, b.h ? to.h / b.h : 1];
            x.lay({ x: x.b.x + snapped(to.x + (x.b.x - b.x) * kx - x.b.x), y: x.b.y + snapped(to.y + (x.b.y - b.y) * ky - x.b.y), w: Math.max(least, snapped(x.b.w * kx)), h: Math.max(least, snapped(x.b.h * ky)) }, setW, setH);
          } else if (turn.own) {
            // It turns around its middle, which moves as it grows: the corner across from the one pulled is to stay.
            const c = { x: to.x + to.w / 2 - b.x - b.w / 2, y: to.y + to.h / 2 - b.y - b.h / 2 };
            const m = round(c.x, c.y, turn.own);
            x.lay({ ...to, x: to.x + m.x - c.x, y: to.y + m.y - c.y }, setW, setH);
          } else x.lay(to, setW, setH);
        }
        if (crop && shown) showCut(shown, crop);
        measureNext = true;
        // In a row that is centred, or one with no more room to give, the edge pulled isn't where it was pulled to: nothing to land on.
        if (met && one && el && !free) {
          const got = rectOf(one.id);
          const off = (near: string, far: string, a: "x" | "y", l: "w" | "h") => !!got && ((dir.includes(near) && Math.abs(got[a] - to[a]) > 1) || (dir.includes(far) && Math.abs(got[a] + got[l] - to[a] - to[l]) > 1));
          if (off("w", "e", "x", "w") || off("n", "s", "y", "h")) (lines = null), act.step();
        }
      },
      end() {
        if (crop && shown && one) {
          const { x, y, w, h } = crop;
          return say({ t: "edit", edit: { op: "crop", id: one.id, box: patches.get(one.id) ?? {}, pic: { x, y, w, h } } });
        }
        if (on.length) {
          const changed = on.flatMap((id) => {
            const f = frames.get(id)!;
            const patch: Partial<Record<"x" | "y" | "w" | "h", number>> = {};
            for (const k of ["x", "y", "w", "h"] as const) if (f[k] !== null && f[k] !== f.line[k]) patch[k] = f[k]!;
            return Object.keys(patch).length ? [{ id, patch }] : [];
          });
          return changed.length ? say({ t: "edit", edit: { op: "frames", label: "resizing", patches: changed, copy: false } }) : settle();
        }
        const list = [...patches].filter(([, patch]) => Object.keys(patch).length).map(([id, patch]) => ({ id, patch }));
        if (list.length) say({ t: "edit", edit: { op: "style", label: "resizing", patches: list } });
        else settle();
      },
    };
    return act;
  }

  /** Just outside a corner, an element is turned around its middle; with Shift in steps of 15. */
  function startTurn(corner: string) {
    const id = state.sel.nodes[0];
    const el = id ? els.get(id) : null;
    if (!id || !(el instanceof Element) || !canSize()) return;
    const at0 = corner === "nw" ? 0 : corner === "ne" ? 90 : corner === "se" ? 180 : 270;
    const turnBy = (): Act => {
      const node = el as HTMLElement;
      const cs = getComputedStyle(node);
      const was = parseFloat(cs.rotate) || 0;
      const rest = turnOf(node).deg - was;
      const seen = rectOf(id)!;
      const c = { x: seen.x + seen.w / 2, y: seen.y + seen.h / 2 };
      const angle = (x: number, y: number) => ((at) => (Math.atan2(at.y - c.y, at.x - c.x) * 180) / Math.PI)(toWorld(x, y));
      const from = angle(start.x, start.y);
      const inline = cs.display === "inline" && !isPicture(node);
      let patch: Record<string, string | null> = {};
      let to = was;
      dragged = [id];
      node.classList.add("dz-calm");
      const act: Act = {
        cursor: "",
        step() {
          to = was + angle(p.x, p.y) - from;
          to = p.shift ? Math.round((to + rest) / 15) * 15 - rest : snapped(to);
          to = tidy(((((to + 180) % 360) + 360) % 360) - 180);
          patch = { rotate: to || state.state ? `${to}deg` : null, ...(inline ? { display: "inline-block" } : {}) };
          touched.add(id);
          node.style.setProperty("rotate", `${to}deg`, "important");
          if (inline) node.style.setProperty("display", "inline-block", "important");
          turning = `${tidy(to)}°`;
          const cursor = spinCursor(at0 + to + rest);
          if (cursor !== act.cursor) (act.cursor = cursor), shape();
          measureNext = true;
        },
        end() {
          if (to === was) return settle();
          say({ t: "edit", edit: { op: "style", label: "rotating", patches: [{ id, patch }] } });
        },
      };
      return act;
    };
    press({ drag: turnBy, tap: () => clickOn() });
    shape(spinCursor(at0 + (boxes.turned?.deg ?? 0)));
  }

  // ── Putting something down ──

  let carried: { x: number; y: number } | null = null;
  /** Shows where the thing in hand would land. */
  function aim() {
    if (state.tool === "note" && state.placing === null) {
      const path = hit(p.x, p.y);
      showLanding(null);
      return setHover(path ? (choose(path, true).nodes[0] ?? null) : null);
    }
    setHover(null);
    showLanding(state.tool === "frame" && state.placing === null ? null : landingAt(p.x, p.y));
  }
  function startPlace() {
    if (state.tool === "note" && state.placing === null) {
      return press({
        drag: null,
        tap() {
          const path = hit(p.x, p.y);
          const at = toWorld(p.x, p.y);
          const label = path ? frameIdOf(path[0]!) : ([...frames.values()].sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0]?.id ?? null);
          if (!label) return;
          const node = path && path.length > 1 ? path.at(-1)! : null;
          const b = rectOf(node ?? label)!;
          say({ t: "edit", edit: { op: "note", frame: label, node, x: tidy(at.x - b.x), y: tidy(at.y - b.y), at: { x: p.x, y: p.y } } });
        },
      });
    }
    const at = state.tool === "frame" && state.placing === null ? null : bare(landingAt(p.x, p.y));
    const origin = toWorld(start.x, start.y);
    const put1 = (box: Box, drawn: boolean) => {
      if (state.tool === "text" && state.placing === null) {
        expect();
      }
      say({ t: "edit", edit: { op: "place", at, box, drawn } });
    };
    const lines = laid.snaps(at?.frame ?? null);
    /** Both its corners on what is laid there: where it was begun, and where it is let go. */
    const drawnTo = (): Box => {
      const b = pulled(p.shift);
      if (p.mod || p.shift) return b;
      const a = snap(b, lines, true, true, "nw");
      const z = snap(b, lines, true, true, "se");
      return { x: b.x + a.x, y: b.y + a.y, w: Math.max(0, b.w + z.x - a.x), h: Math.max(0, b.h + z.y - a.y) };
    };
    press({
      tap: () => put1({ ...origin, w: 0, h: 0 }, false),
      drag: () => ({
        edge: true,
        cursor: "crosshair",
        step() {
          Object.assign(start, (({ x, y }) => ({ x, y }))(toScreen({ ...origin, w: 0, h: 0 })));
          areaBox = drawnTo();
          put(area, toScreen(areaBox));
        },
        end() {
          const b = drawnTo();
          put1({ x: snapped(b.x), y: snapped(b.y), w: snapped(b.w), h: snapped(b.h) }, b.w * view.z > 4 && b.h * view.z > 4);
        },
      }),
    });
  }

  // ── Typing ──

  /** `rich`: it has parts of its own, whose ids are among `texts`; `was` is then all of them as JSON. */
  let typing: { id: string; span: HTMLElement; texts: string[]; was: string; fresh: boolean; rich: boolean } | null = null;
  /** Typed and not drawn by the page yet: what was typed stands in for what it was. */
  let rest: { span: HTMLElement; id: string; texts: string[] } | null = null;
  function unrest() {
    const was = rest;
    if (!was) return;
    rest = null;
    was.span.remove();
    for (const id of was.texts) (els.get(id) as Element | undefined)?.replaceChildren?.();
    for (const id of [...was.texts, was.id]) {
      const d = data.get(id);
      if (d && id !== was.id) dress(d);
      if (d && d.tag !== "#text") fill(d);
    }
  }
  interface Early {
    key: string;
    typed: boolean;
    shift: boolean;
    by: "word" | "line" | "";
    how?: string;
  }
  /** Keys pressed between putting words down, or Enter on some, and there being somewhere to type: theirs, not the board's, and given
   *  to them in order. `over` once they are ended with Escape. */
  let early: { keys: Early[]; over: boolean } | null = null;
  function expect() {
    const mine = (early = { keys: [], over: false });
    setTimeout(() => early === mine && (early = null), 1500);
  }
  /** Whether Enter opens words here, rather than going into a box: one element with words of its own. */
  const opens = (): boolean => {
    const { sel } = state;
    const d = sel.nodes.length === 1 && state.tool === "select" && state.placing === null && !state.readOnly ? data.get(sel.nodes[0]!) : undefined;
    return !!d && d.tag !== "svg" && !HOLDS_NOTHING.test(d.tag) && d.kids.some((k) => ((t) => t?.tag === "#text" && !!t.text?.trim())(data.get(k)));
  };
  /** Keeps a key for the words that are opening; false for one that isn't theirs. */
  function keepKey(e: KeyboardEvent, mod: boolean): boolean {
    if (!early || early.over || /^(Meta|Control|Alt|Shift|AltGraph)$/.test(e.key)) return false;
    const typed = e.key.length === 1 && ((!e.ctrlKey && !e.metaKey) || e.getModifierState("AltGraph"));
    const how = typed ? undefined : plainly(cfg.keys[keyOf(e, cfg.mac)]);
    if (/^(Escape|Tab)$/.test(e.key) || (e.key === "Enter" && !e.shiftKey)) early.over = true;
    else if (typed || how || (mod && e.key.toLowerCase() === "a") || /^(Enter|Backspace|Delete|Home|End|Arrow(Left|Right|Up|Down))$/.test(e.key)) early.keys.push({ key: typed || !mod ? e.key : e.key.toLowerCase(), typed, shift: e.shiftKey, by: (cfg.mac ? e.altKey : e.ctrlKey) ? "word" : cfg.mac && e.metaKey ? "line" : "", ...(how ? { how } : {}) });
    else return false;
    e.preventDefault();
    return true;
  }
  /** One of them, now that the words are open: as the browser would have done it. */
  function playKey(k: Early) {
    if (k.typed) return void document.execCommand("insertText", false, k.key);
    if (k.how) return void (typing?.span.contentEditable === "true" && document.execCommand(k.how));
    if (k.key === "Enter") return insert("\n");
    const s = getSelection();
    if (k.key === "a") return void (typing && s?.selectAllChildren(typing.span));
    const way = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "backward", ArrowDown: "forward", Home: "backward", End: "forward", Backspace: "backward", Delete: "forward" }[k.key]!;
    const upDown = /^Arrow(Up|Down)$/.test(k.key);
    const step = /^(Home|End)$/.test(k.key) ? "lineboundary" : k.by === "line" ? (upDown ? "documentboundary" : "lineboundary") : k.by && !upDown ? "word" : upDown ? "line" : "character";
    if (!/^(Backspace|Delete)$/.test(k.key)) return s?.modify(k.shift ? "extend" : "move", way, step);
    if (k.by && s?.isCollapsed) s.modify("extend", way, step);
    document.execCommand(k.key === "Delete" ? "forwardDelete" : "delete");
  }
  /** The words of an element, edited where they are. One with other elements among its words has the words under the pointer edited. */
  function startType(id: string, o: { x?: number; y?: number; all?: boolean; fresh?: boolean } = {}) {
    if (state.readOnly) return;
    if (typing) endTyping(true);
    let d = data.get(id);
    let el = els.get(id);
    if (!d || !el) return;
    if (el instanceof Element && (d.svg || HOLDS_NOTHING.test(d.tag))) return;
    const mixed = isRich(id);
    if (d.kids.length && !mixed && !isWords(id)) {
      const has = d.kids.filter((k) => data.get(k)?.tag === "#text" && data.get(k)!.text!.trim());
      const at = o.x === undefined ? null : has.find((k) => { const b = rectOf(k); const w = toWorld(o.x!, o.y!); return b && inside(b, w.x, w.y, 2); });
      const text = at ?? (o.x === undefined ? has[0] : undefined);
      if (!text) return;
      id = text;
      d = data.get(id)!;
      el = els.get(id)!;
    }
    const within = (all: string[]): string[] => all.flatMap((k) => [k, ...within(data.get(k)?.kids ?? [])]);
    const texts = el instanceof Text ? [id] : mixed ? within(d.kids) : d.kids;
    const nodes = (mixed ? d.kids : texts).map((k) => els.get(k)).filter((n): n is Text => !!n && (mixed || n instanceof Text));
    const holder = (el instanceof Text ? el.parentElement : el) as HTMLElement;
    const span = make("dz-type", undefined, "span");
    // Parts of it can be made bold, or a link, where it is an element of its own to hold them.
    span.setAttribute("contenteditable", el instanceof Text || /^(option|textarea|legend|label)$/i.test(d.tag) ? "plaintext-only" : "true");
    span.spellcheck = false;
    span.style.whiteSpace = getComputedStyle(holder).whiteSpace.includes("nowrap") ? "pre" : "pre-wrap";
    const words = mixed ? (el as Element).textContent! : nodes.map((n) => n.data).join("");
    if (nodes[0]) nodes[0].before(span);
    else holder.append(span);
    span.append(...nodes);
    typing = { id, span, texts, was: mixed ? JSON.stringify(partsIn(span)) : words, fresh: !!o.fresh, rich: mixed };
    span.classList.toggle("dz-blank", !words);
    act && stopAct(false);
    shape();
    window.focus();
    span.focus({ preventScroll: true });
    const s = getSelection();
    const spot = o.x === undefined ? null : ((document as unknown as { caretRangeFromPoint?(x: number, y: number): Range | null }).caretRangeFromPoint?.(o.x, o.y!) ?? null);
    if (o.all || !spot || !span.contains(spot.startContainer)) s?.selectAllChildren(span);
    else s?.collapse(spot.startContainer, spot.startOffset);
    // Only words, line breaks and what the letters look like: nothing else a browser would do to a page being written.
    span.addEventListener("beforeinput", (e) => !/^(insert(Text|CompositionText|FromComposition|ReplacementText|LineBreak|Link)|delete.*|history.*|format(Bold|Italic|Underline|StrikeThrough))$/.test(e.inputType) && e.inputType && e.preventDefault());
    span.addEventListener("input", () => (span.classList.toggle("dz-blank", !span.textContent), remeasure()));
    span.addEventListener("blur", () => endTyping(true));
    remeasure();
  }
  function wordsIn(n: Node): string {
    if (n instanceof Text) return n.data;
    if (n.nodeName === "BR") return "\n";
    return [...n.childNodes].map((c, i) => (i && c.nodeName === "DIV" ? "\n" : "") + wordsIn(c)).join("");
  }
  /** What was typed, with the parts of it that look or lead somewhere of their own. */
  function partsIn(n: Node): Rich[] {
    const out: Rich[] = [];
    n.childNodes.forEach((c, i) => {
      if (c instanceof Text) return void (c.data && out.push(c.data.replace(/\u00a0/g, " ")));
      if (!(c instanceof HTMLElement)) return;
      const d = c.getAttribute("data-d");
      if (c.tagName === "BR" && !d) return void out.push("\n");
      if (/^(DIV|P)$/.test(c.tagName) && !d) return void (i && out.push("\n"), out.push(...partsIn(c)));
      const own = d ? (data.get(d)?.style ?? {}) : {};
      const style: Record<string, string | null> = {};
      for (const k of ["font-weight", "font-style", "text-decoration-line"]) {
        const v = c.style.getPropertyValue(k);
        if (v !== (own[k] ?? "") && !(d && !v && !(k in own))) style[k] = v || null;
      }
      const tag = c.tagName.toLowerCase().replace("strike", "s").replace("font", "span");
      out.push({ ...(d ? { d } : {}), tag, ...(tag === "a" && !d ? { href: c.getAttribute("href") ?? "" } : {}), ...(Object.keys(style).length ? { style } : {}), kids: partsIn(c) });
    });
    return out;
  }
  function endTyping(done: boolean) {
    const t = typing;
    if (!t) return;
    typing = null;
    if (t.rich || t.span.querySelector(":not(br, div)")) {
      const kids = partsIn(t.span);
      // A line break at the very end is only there for the caret.
      const trim = (all: Rich[]) => {
        const k = all.at(-1);
        if (typeof k === "string") all.splice(-1, 1, ...(k === "\n" ? [] : [k.replace(/\n$/, "")]));
        else if (k) trim(k.kids);
      };
      const changed = JSON.stringify(kids) !== t.was;
      trim(kids);
      rest = { span: t.span, id: t.id, texts: t.texts };
      for (const k of [t.id, ...t.texts]) touched.add(k);
      if (done && els.has(t.id) && (changed || t.fresh)) {
        t.span.removeAttribute("contenteditable");
        say({ t: "edit", edit: t.span.textContent!.trim() || !t.fresh ? { op: "rich", id: t.id, kids } : { op: "text", id: t.id, text: "", fresh: true } });
      } else settle();
      getSelection()?.removeAllRanges();
      shape();
      return remeasure();
    }
    const text = wordsIn(t.span).replace(/\r\n?/g, "\n").replace(/\n$/, "").replace(/\u00a0/g, " ");
    const nodes = t.texts.map((k) => els.get(k)).filter((n): n is Text => n instanceof Text);
    // The words stand in what was there before, until the page has drawn them.
    const el = els.get(t.id);
    nodes.forEach((n, i) => (n.data = i ? "" : done ? text : t.was));
    if (nodes.length) t.span.replaceWith(...nodes);
    else t.span.remove();
    for (const k of [t.id, ...t.texts]) touched.add(k);
    const change = done && el && (text !== t.was || (t.fresh && !text.trim()));
    if (change) say({ t: "edit", edit: { op: "text", id: t.id, text, fresh: t.fresh } });
    else settle();
    const d = data.get(t.id);
    if (d && d.tag !== "#text") fill(d);
    getSelection()?.removeAllRanges();
    shape();
    remeasure();
  }

  let renaming: HTMLElement | null = null;
  function rename(id: string) {
    const f = frames.get(id);
    if (!f || state.readOnly) return;
    const el = f.label;
    renaming = el;
    el.setAttribute("contenteditable", "plaintext-only");
    el.focus({ preventScroll: true });
    getSelection()?.selectAllChildren(el);
    el.addEventListener(
      "blur",
      () => {
        renaming = null;
        el.removeAttribute("contenteditable");
        el.scrollLeft = 0;
        getSelection()?.removeAllRanges();
        const name = el.textContent!.replace(/\s+/g, " ").trim().slice(0, 120);
        touched.add(id);
        if (el.dataset.keep !== undefined || !name || name === f.line.name) (delete el.dataset.keep, settle());
        else say({ t: "edit", edit: { op: "name", id, name } });
      },
      { once: true },
    );
  }

  // ── Notes, the menu, the clipboard ──

  const openNote = (id: string) => {
    const at = boxes.notes.get(id);
    if (at) say({ t: "openNote", id, x: at.x * view.z + view.x, y: at.y * view.z + view.y });
  };
  function noteAt() {
    const at = state.note && boxes.notes.get(state.note);
    if (at) say({ t: "noteAt", x: at.x * view.z + view.x, y: at.y * view.z + view.y });
  }
  function askMenu(x: number, y: number) {
    const on = document.elementFromPoint(x, y) as HTMLElement | null;
    const label = on?.dataset.label;
    const path = label ? null : hit(x, y);
    const under = label ? [] : underneath(x, y);
    const list = p.mod && under.length > 0;
    if (list) return say({ t: "menu", x, y, keyed: false, under, list });
    if (label) onFrames().includes(label) || pick({ frame: label, nodes: [] });
    else if (!path) pick({ frame: null, nodes: [] });
    else if (path.length < 2) onFrames().includes(frameIdOf(path[0]!)!) || pick(choose(path, false));
    else if (!isPicked(path)) pick(choose(path, false));
    say({ t: "menu", x, y, keyed: false, under, list });
  }
  /** All that is under a point, the nearest first: each element there and what it is in, also what is locked. */
  function underneath(x: number, y: number): string[] {
    const out = new Set<string>();
    for (const el of document.elementsFromPoint(x, y)) if (idOf.has(el) && world.contains(el)) out.add(idOf.get(el)!);
    return [...out].filter((id) => !data.get(id)!.svg || data.get(id)!.tag === "svg").slice(0, 60);
  }

  addEventListener("contextmenu", (e) => {
    if (typing?.span.contains(e.target as Node) || renaming?.contains(e.target as Node)) return;
    e.preventDefault();
    if (act) stopAct(false);
    // From the keyboard it opens at what is selected.
    const keyed = e.button !== 2 && !(cfg.mac && e.ctrlKey) && !(e as PointerEvent).pointerType;
    if (keyed || p.touch) return void (keyed && menuAtSelection());
    keep(e);
    askMenu(e.clientX, e.clientY);
  });
  function menuAtSelection() {
    const b = union(boxes.sel);
    const s = b ? toScreen(b) : { x: innerWidth / 2, y: innerHeight / 2, w: 0, h: 0 };
    say({ t: "menu", x: clamp(s.x + 12, 8, innerWidth - 8), y: clamp(s.y + Math.min(26, s.h), 8, innerHeight - 8), keyed: true, under: [], list: false });
  }

  for (const kind of ["copy", "cut"] as const)
    addEventListener(kind, (e) => {
      if (typing || renaming) return;
      e.preventDefault();
      if (state.sel.frame) say({ t: "clip", cut: kind === "cut" });
    });
  const pictures = (d: DataTransfer | null) => [...(d?.files ?? [])].filter((f) => f.type.startsWith("image/")).slice(0, 20);
  addEventListener("paste", (e) => {
    if (renaming) return;
    if (typing) {
      e.preventDefault();
      const text = e.clipboardData?.getData("text/plain") ?? "";
      // An address pasted over some of the words is where they lead.
      const over = getSelection()?.toString() ?? "";
      if (over && /^(https?:\/\/|mailto:)\S+$/i.test(text.trim()) && typing.span.contentEditable === "true") document.execCommand("createLink", false, text.trim());
      else insert(text);
      return;
    }
    e.preventDefault();
    const c = e.clipboardData;
    say({ t: "paste", html: c?.getData("text/html") ?? "", text: c?.getData("text/plain") ?? "", files: pictures(c) });
  });
  addEventListener("dragover", (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = state.readOnly ? "none" : "copy";
    if (!state.readOnly) showLanding(landingAt(e.clientX, e.clientY));
  });
  addEventListener("dragleave", (e) => !e.relatedTarget && showLanding(null));
  addEventListener("drop", (e) => {
    e.preventDefault();
    const files = pictures(e.dataTransfer);
    const at = toWorld(e.clientX, e.clientY);
    const land = bare(landingAt(e.clientX, e.clientY));
    showLanding(null);
    if (state.readOnly) return;
    const html = e.dataTransfer?.getData("text/html") ?? "";
    const text = e.dataTransfer?.getData("text/plain") ?? "";
    if (files.length || html || text) say({ t: "files", html, text, files, at: land, x: whole(at.x), y: whole(at.y) });
  });
  addEventListener("dragstart", (e) => e.preventDefault());

  // ── Keys ──

  function hold(on: boolean) {
    if (space === on) return;
    space = on;
    if (on) setHover(null);
    shape();
  }
  const appChord = (e: KeyboardEvent): boolean => {
    const held = `${e.metaKey ? "m" : ""}${e.ctrlKey ? "c" : ""}${e.altKey ? "a" : ""}${e.shiftKey ? "s" : ""}:`;
    const code = /^(Key|Digit)(.)$/.exec(e.code)?.[2]?.toLowerCase();
    return cfg.app.includes(held + e.key.toLowerCase()) || (code !== undefined && cfg.app.includes(held + code));
  };
  /** A key of the app's, handed up; the browser is kept off it, and off no other. The clipboard's come as events of their own. */
  function pass(e: KeyboardEvent, own = true) {
    if (own) e.preventDefault();
    const key = e.key.toLowerCase();
    if (/^(meta|control|alt|shift)$/.test(key) || (!own && (cfg.mac ? e.metaKey : e.ctrlKey) && !e.altKey && /^[cxv]$/.test(key))) return;
    say({ t: "appKey", key: e.key, code: e.code, meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey });
  }
  const plainly = (cmd?: BoardCommand) => ({ bold: "bold", italic: "italic", underline: "underline", strike: "strikeThrough" } as Partial<Record<BoardCommand, string>>)[cmd!];
  /** Words put where the caret is, a line at a time: a browser would make a paragraph of each. */
  function insert(text: string) {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    if (typing?.span.contentEditable !== "true") return void document.execCommand("insertText", false, lines.join("\n"));
    lines.forEach((l, i) => {
      if (i) document.execCommand("insertLineBreak");
      if (l) document.execCommand("insertText", false, l);
    });
  }
  addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = cfg.mac ? e.metaKey : e.ctrlKey;
      if (typing) {
        if (e.key === "Escape" || e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
          e.preventDefault();
          endTyping(true);
        } else if (e.key === "Enter") {
          e.preventDefault();
          insert("\n");
        } else if (mod && plainly(cfg.keys[keyOf(e, cfg.mac)])) {
          e.preventDefault();
          const how = plainly(cfg.keys[keyOf(e, cfg.mac)])!;
          if (typing.span.contentEditable === "true") document.execCommand(how);
        } else if (e.key === " " && !mod) {
          // A button takes the space bar for a press.
          e.preventDefault();
          document.execCommand("insertText", false, " ");
        } else if (mod && appChord(e)) {
          endTyping(true);
          pass(e);
        }
        return;
      }
      if (renaming) {
        if (e.key === "Escape") renaming.dataset.keep = "";
        if (e.key === "Escape" || e.key === "Enter" || e.key === "Tab") (e.preventDefault(), renaming.blur());
        return;
      }
      if (keepKey(e, mod)) return;
      const note = (e.target as HTMLElement).dataset?.note;
      if (note && (e.key === "Enter" || e.key === " ")) return (e.preventDefault(), openNote(note));
      if (note && e.key === "Tab") return;
      if (e.key !== "Tab" && !/^(Meta|Control|Alt|Shift)$/.test(e.key)) document.body.classList.remove("dz-ring");
      if (e.key === " " && !mod) {
        e.preventDefault();
        return hold(true);
      }
      if (e.key === "Alt") {
        altHeld = true;
        need();
      }
      if (act) {
        if (e.key === "Escape") stopAct(false);
        // Alt alone goes to a menu bar on Windows, and arrows would move the page.
        e.preventDefault();
        return heldNow(e);
      }
      const cmd = cfg.keys[keyOf(e, cfg.mac)];
      // With nothing selected Tab leaves the board, as it leaves anything else, and bold is the app's own key.
      if (cmd && (state.sel.frame || !cfg.selected.includes(cmd))) {
        e.preventDefault();
        if (cmd === "menu") return menuAtSelection();
        // The page opens the words, a moment from now: what is typed until then is theirs.
        if (cmd === "in" && opens()) expect();
        return say({ t: "key", cmd });
      }
      const own = appChord(e);
      if (own || e.metaKey || e.ctrlKey || e.altKey) pass(e, own);
    },
    true,
  );
  addEventListener("keyup", (e) => {
    if (e.key === " ") hold(false);
    if (e.key === "Alt") {
      altHeld = false;
      e.preventDefault();
      need();
    }
    if (act) heldNow(e);
  });
  /** What a key held means to a drag counts at once, not when the pointer next moves. */
  function heldNow(e: KeyboardEvent) {
    p.shift = e.shiftKey;
    p.alt = e.altKey;
    p.mod = cfg.mac ? e.metaKey : e.ctrlKey;
    need();
  }
  addEventListener("blur", () => {
    hold(false);
    altHeld = false;
    fingers.clear();
    if (act) stopAct(false);
    need();
  });

  // ── Listening ──

  addEventListener("pointerdown", down, true);
  addEventListener("pointermove", move, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", lost, true);
  document.documentElement.addEventListener("pointerleave", () => {
    here(false);
    if (!act) (setHover(null), showLanding(null));
  });
  // Not always told, when the pointer goes fast or to another window: the page says so too.
  addEventListener("blur", () => here(false));
  for (const kind of ["pointermove", "pointerdown"]) addEventListener(kind, () => here(true), true);
  const quiet = (e: Event) => {
    const on = e.target as Node;
    if (typing?.span.contains(on) || (renaming && renaming.contains(on))) return;
    e.preventDefault();
  };
  for (const kind of ["mousedown", "click", "auxclick", "dblclick", "submit", "selectstart"]) addEventListener(kind, quiet, true);
  addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (act && !fingers.size) keep(e);
      glide = null;
      const by = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
      let dx = e.deltaX * by;
      let dy = e.deltaY * by;
      if (e.ctrlKey || e.metaKey) return zoomTo(view.z * Math.exp(-clamp(dy, -24, 24) * 0.0085), e.clientX, e.clientY);
      if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
      view.x -= dx;
      view.y -= dy;
      moved();
    },
    { passive: false, capture: true },
  );
  // Safari's trackpad pinch is an event of its own.
  let gesture = 1;
  addEventListener("gesturestart", (e) => (e.preventDefault(), (gesture = view.z)));
  addEventListener("gesturechange", (e) => {
    e.preventDefault();
    const g = e as unknown as { scale: number; clientX: number; clientY: number };
    zoomTo(gesture * g.scale, g.clientX, g.clientY);
  });
  addEventListener("resize", () => {
    if ((unfitted || fitted()) && !act && innerWidth >= 8 && innerHeight >= 8) {
      unfitted = false;
      fit("all", true);
    }
    remeasure();
  });
  const changed = () => {
    tellNext = true;
    remeasure();
  };
  for (const kind of ["load", "transitionend", "animationend"]) world.addEventListener(kind, changed, true);
  document.fonts?.addEventListener("loadingdone", changed);

  // ── Pictures of the design ──

  const px = (n: number) => Math.max(1, Math.ceil(n - 0.01));
  /** Drawn from the design at `scale` times its size, whatever the zoom, or as near as a canvas can be: the frame's markup in an SVG picture, everything in it inline. */
  async function shot(frame: string, node?: string, scale = 2, type: ShotType = "png"): Promise<string> {
    const f = frames.get(frame);
    if (!f) throw new Error("That frame is gone.");
    if (measureNext) measureAll();
    if (type === "svg") return svgOf(node, scale);
    const at = node ? rectOf(node) : { x: f.x, y: f.y, w: f.bw, h: f.bh };
    if (!at || !at.w || !at.h) throw new Error("There is nothing to draw yet.");
    const b = { ...at };
    if (f.box.querySelector("[data-fx]")) fx().still(world);
    const copy = f.box.cloneNode(true) as HTMLElement;
    const from = f.box.querySelectorAll("canvas");
    copy.querySelectorAll("canvas").forEach((c, i) => {
      const img = document.createElement("img");
      img.src = from[i]!.toDataURL();
      img.setAttribute("style", c.getAttribute("style") ?? "");
      c.replaceWith(img);
    });
    copy.querySelectorAll(".dz-type").forEach((s) => s.replaceWith(...s.childNodes));
    const own = copy.getAttribute("style");
    const put = (x: number, y: number) => copy.setAttribute("style", `${own};position:absolute;left:${-x}px;top:${-y}px;width:${f.bw}px`);
    put(0, 0);
    for (const el of [copy, ...copy.querySelectorAll("*")]) {
      el.removeAttribute("data-force");
      if (touched.size && el.hasAttribute("data-d") && touched.has(el.getAttribute("data-d")!)) (el as HTMLElement).style.removeProperty("translate");
      // A name XML can't read would leave the whole picture blank.
      for (const a of [...el.attributes]) if ((a.name.includes(":") && !/^x(link|ml):/.test(a.name)) || a.name === "xmlns") el.removeAttribute(a.name);
    }
    const css = [fonts.textContent, document.getElementById("dz-base")!.textContent, tokens.textContent, f.sheet.textContent, ":where([data-fx]){position:relative;isolation:isolate}", "*,*::before,*::after{animation:none !important;transition:none !important}"].join("\n");
    if (node) {
      // Where it is in the picture, not on the board: there the pointer may be over it, and it lifted, or halfway through appearing.
      const aside = document.createElement("div");
      aside.className = "dz-aside";
      aside.setAttribute("aria-hidden", "true");
      aside.append(copy);
      document.body.append(aside);
      await Promise.all([...copy.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
      const el = copy.getAttribute("data-d") === node ? copy : copy.querySelector(`[data-d="${node}"]`);
      const [to, from] = [el?.getBoundingClientRect(), copy.getBoundingClientRect()];
      aside.remove();
      if (to?.width && to.height) Object.assign(b, { x: to.x - from.x, y: to.y - from.y, w: to.width, h: to.height });
      else Object.assign(b, { x: b.x - f.x, y: b.y - f.y });
      put(b.x, b.y);
    }
    const w = px(b.w);
    const h = px(b.h);
    const k = Math.min(scale, 8000 / w, 8000 / h, Math.sqrt(60_000_000 / (w * h)));
    const body = new XMLSerializer().serializeToString(copy);
    // An element on its own is cut to its own corners: the ground behind them would show as four odd specks.
    const on = node ? els.get(node) : null;
    const round = on instanceof HTMLElement ? getComputedStyle(on).borderRadius : "0";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${w}px;height:${h}px;overflow:hidden;border-radius:${round}"><style>${css.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</style>${body}</div></foreignObject></svg>`;
    const clean = svg.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
    await img.decode().catch(() => { throw new Error("The picture couldn't be drawn."); });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const g = canvas.getContext("2d")!;
    // A JPG has nothing to see through: what is clear in it would come out black.
    if (type === "jpg") {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, canvas.width, canvas.height);
    }
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const mime = `image/${type === "jpg" ? "jpeg" : type}`;
    const url = canvas.toDataURL(mime, 0.92);
    // One it can't make comes back as a PNG, under the name that was asked for.
    if (!url.startsWith(`data:${mime};`)) throw new Error(url.startsWith("data:image/png;") ? `This browser can't make ${type === "avif" ? "an AVIF" : `a ${type === "webp" ? "WebP" : "JPG"}`}. A PNG or a JPG works everywhere.` : "That is too big for one picture. Try a smaller size.");
    return url;
  }
  const PAINT = "fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity color stop-color stop-opacity font-family font-size font-weight font-style text-anchor visibility".split(" ");
  /**
   * An icon or another drawing as a drawing: its own shapes, with the colours it takes from around it written in. Only that: HTML in an
   * SVG is a file most programs show empty.
   */
  function svgOf(node: string | undefined, scale: number): string {
    const el = node ? els.get(node) : null;
    if (!(el instanceof SVGSVGElement)) throw new Error("Only an icon or a drawing can be an SVG. Save this as a PNG instead.");
    const copy = el.cloneNode(true) as SVGSVGElement;
    const from = [el, ...el.querySelectorAll("*")];
    const plain = make("dz-aside", document.body);
    const bare = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    plain.append(bare);
    [copy, ...copy.querySelectorAll("*")].forEach((c, i) => {
      const own = from[i] as SVGElement;
      const cs = getComputedStyle(own);
      const up = i ? getComputedStyle(own.parentElement!) : getComputedStyle(bare);
      const style = [...own.style].filter((k) => !PAINT.includes(k) && !(own === el && !/^(filter|mix-blend-mode|transform.*|rotate|scale)$/.test(k))).map((k) => `${k}:${cs.getPropertyValue(k)}`);
      for (const a of [...c.attributes]) if (/^(data-|style$|class$|tabindex$)/.test(a.name) || PAINT.includes(a.name)) c.removeAttribute(a.name);
      for (const k of PAINT) {
        const v = cs.getPropertyValue(k);
        // Said only where it isn't what it would be anyway. Opacity and a stop's colour are never taken from around.
        if (v && !(k === "visibility" && v === "visible") && v !== (/^(opacity|stop-)/.test(k) ? getComputedStyle(bare) : up).getPropertyValue(k)) c.setAttribute(k, v);
      }
      if (style.length) c.setAttribute("style", style.join(";"));
    });
    plain.remove();
    const cs = getComputedStyle(el);
    const w = parseFloat(cs.width) || el.clientWidth;
    const h = parseFloat(cs.height) || el.clientHeight;
    if (!w || !h) throw new Error("There is nothing to draw yet.");
    if (!copy.hasAttribute("viewBox")) copy.setAttribute("viewBox", `0 0 ${tidy(w)} ${tidy(h)}`);
    copy.setAttribute("width", String(tidy(w * scale)));
    copy.setAttribute("height", String(tidy(h * scale)));
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  }

  // ── What the page says ──

  addEventListener("message", (e: MessageEvent) => {
    if (e.source !== parent || !e.data || e.data.dz !== 1) return;
    const m = e.data as ToBoard;
    switch (m.t) {
      case "look": {
        const r = document.documentElement.style;
        r.colorScheme = m.look.dark ? "dark" : "light";
        for (const k of ["line", "acc", "soft", "muted", "dot", "font", "back", "edge"] as const) r.setProperty(`--dz-${k}`, m.look[k]);
        laid.again();
        return remeasure();
      }
      case "css":
        if (fonts.textContent !== m.fonts) fonts.textContent = m.fonts;
        tokens.textContent = m.tokens;
        if (world.querySelector("[data-fx]")) fx().still(world);
        tellNext = true;
        return remeasure();
      case "assets":
        for (const [k, v] of Object.entries(m.assets)) assets.set(k, v);
        for (const id of [...waiting]) dress(data.get(id)!, data.get(id));
        return remeasure();
      case "try": {
        tried = m.data ? { id: m.id, asset: m.asset, data: m.data } : null;
        const p = data.get(m.id);
        if (p) dress(p, p);
        return force();
      }
      case "draw":
        draw(m);
        if (m.view !== undefined) {
          if (m.view && innerWidth >= 8) goTo(m.view, true);
          else fit("all", true);
        }
        return;
      case "state": {
        const was = state;
        state = m.state.heard < picks ? { ...m.state, sel: was.sel, hover: was.hover } : m.state;
        const sel = JSON.stringify(state.sel);
        const other = sel !== JSON.stringify(was.sel);
        if (was.playing !== state.playing) {
          stopNow();
          waitForView(state.playing);
          for (const c of ["dz-calm", "dz-still"]) world.classList.toggle(c, !state.playing);
          live();
        }
        if (state.readOnly && typing) endTyping(true);
        if (was.tool !== state.tool || was.placing !== state.placing) showLanding(null);
        if (other || was.state !== state.state) force();
        shape();
        measureAll();
        if (other || was.state !== state.state) tellNext = true;
        if (other && sel !== mine && !act && !typing) reveal();
        if (state.note) noteAt();
        if (was.grid !== state.grid) showPixels();
        if (was.page?.color !== state.page?.color) backdrop();
        if (JSON.stringify(was.page?.lines) !== JSON.stringify(state.page?.lines)) laid.stale();
        return need();
      }
      case "settled":
        if (!act) settle();
        tellNext = true;
        return need();
      case "fit":
        if (m.still && !fitted()) return;
        return fit(m.to);
      case "zoom":
        return zoomTo(m.z, undefined, undefined, true);
      case "type":
        startType(m.id, { all: m.all ?? true, fresh: m.fresh });
        if (early && typing) early.keys.forEach(playKey);
        if (early?.over) endTyping(true);
        early = null;
        return;
      case "away":
        return here(false);
      case "hold":
        return hold(m.on);
      case "carry":
        carried = m.at;
        if (m.at) Object.assign(p, m.at);
        return showLanding(carried && !state.readOnly ? landingAt(carried.x, carried.y) : null);
      case "drop": {
        carried = null;
        const land = bare(landingAt(m.x, m.y));
        const at = toWorld(m.x, m.y);
        showLanding(null);
        if (!state.readOnly) say({ t: "edit", edit: { op: "place", at: land, box: { x: at.x, y: at.y, w: 0, h: 0 }, drawn: false } });
        return;
      }
      case "play":
        return m.play ? playNow(m.play) : stopNow();
      case "ask": {
        const { id, ask } = m;
        Promise.resolve()
          .then((): unknown => (ask.what === "measure" ? ask.ids.map(measureOne).filter(Boolean) : shot(ask.frame, ask.node, ask.scale, ask.type)))
          .then(
            (value) => say({ t: "answer", id, value }),
            (err: unknown) => say({ t: "answer", id, error: err instanceof Error ? err.message : "That didn't work." }),
          );
      }
    }
  });
  // A moving fill is what the element looks like, so it moves while it is worked on too.
  fx().start(world);
  say({ t: "ready" });
}

// ── The page the frame is handed ──

/** What the design is drawn in, and what is drawn over it. Class names start with "dz-", which nothing in a design does. */
const FRAME_CSS = `
html, body { margin: 0; height: 100%; overflow: clip; background: transparent; touch-action: none; overscroll-behavior: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
body:focus { outline: none; }
body.dz-ring .dz-over { box-shadow: inset 0 0 0 2px var(--dz-line); }
.dz-ground { position: fixed; inset: 0 -96px -96px 0; pointer-events: none; background: radial-gradient(circle at 1px 1px, var(--dz-dot, transparent) 1px, transparent 1.4px) 0 0 / 22px 22px; }
.dz-world { position: fixed; left: 0; top: 0; width: 0; height: 0; transform-origin: 0 0; }
.dz-calm, .dz-calm * { transition: none !important; }
/* A picture's copy of a frame, being measured: out of sight and at rest. */
.dz-aside { position: absolute; left: 0; top: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; }
.dz-aside *, .dz-aside *::before, .dz-aside *::after { animation: none !important; transition: none !important; }
.dz-still .dz-frame * { animation: none !important; }
.dz-frame [data-wait] { visibility: hidden !important; animation: none !important; }
.dz-shield, .dz-over { position: fixed; inset: 0; }
.dz-over { overflow: clip; pointer-events: none; font: 12px/18px var(--dz-font, system-ui, sans-serif); }
.dz-over div { position: absolute; left: 0; top: 0; box-sizing: border-box; }
.dz-over .dz-pixels { display: none; width: 100%; height: 100%; background-image: linear-gradient(to right, rgb(127 127 127 / .28) 1px, transparent 1px), linear-gradient(to bottom, rgb(127 127 127 / .28) 1px, transparent 1px); }
.dz-over canvas { position: absolute; left: 0; top: 0; display: none; }
.dz-over div.dz-rule { display: none; width: 20px; height: 20px; border: solid var(--dz-edge); border-width: 0 1px 1px 0; background: var(--dz-back); }
.dz-box { display: none; border: 1px solid var(--dz-line); }
/* A coding tool at work. */
.dz-work { display: none; border-radius: 6px; box-shadow: 0 0 0 1.5px var(--dz-acc), 0 0 0 5px var(--dz-soft); animation: dz-breathe 1.8s ease-in-out infinite; }
.dz-over .dz-part { border: 1px dashed var(--dz-line); border-radius: 2px; }
.dz-over .dz-worktag { display: none; align-items: center; gap: 6px; max-width: min(320px, 100% - 16px); height: 22px; padding: 0 8px 0 7px; border-radius: 6px; background: var(--dz-acc); color: #fff; white-space: nowrap; }
.dz-worktag::before { content: ""; flex: none; box-sizing: border-box; width: 11px; height: 11px; border: 1.5px solid rgb(255 255 255 / .4); border-top-color: #fff; border-radius: 50%; animation: dz-round .8s linear infinite; }
.dz-worktag span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
@keyframes dz-breathe { 50% { opacity: .45; } }
@keyframes dz-round { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .dz-work, .dz-worktag::before { animation: none; } }
.dz-land { border-color: var(--dz-line); background: var(--dz-soft); }
.dz-area { display: none; border: 1px solid var(--dz-line); background: var(--dz-soft); }
.dz-drop { display: none; border-radius: 1px; background: var(--dz-line); }
.dz-pad { background: var(--dz-line); opacity: .22; }
.dz-over .dz-gap { pointer-events: auto; cursor: ew-resize; }
.dz-gap.dz-flat { cursor: ns-resize; }
.dz-gap::after { content: ""; position: absolute; left: 50%; top: 50%; translate: -50% -50%; width: 3px; height: 14px; max-height: 100%; border-radius: 2px; background: var(--dz-line); box-shadow: 0 0 0 1px #fff; }
.dz-gap.dz-flat::after { width: 14px; height: 3px; }
.dz-over .dz-turn { display: none; width: 22px; height: 22px; margin: -11px 0 0 -11px; pointer-events: auto; }
.dz-line { background: var(--dz-line); }
.dz-far::after { content: attr(data-n); position: absolute; left: 50%; top: 50%; translate: -50% -50%; padding: 0 4px; border-radius: 4px; background: var(--dz-acc); color: #fff; font-size: 11px; line-height: 15px; }
.dz-over :is(.dz-tag, .dz-at, .dz-amount) { display: none; padding: 1px 6px; border-radius: 5px; background: var(--dz-acc); color: #fff; font-size: 11px; line-height: 15.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dz-grip { display: none; pointer-events: auto; }
.dz-over .dz-corner { width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border: 1.5px solid var(--dz-line); border-radius: 2px; background: #fff; }
.dz-corner::after { content: ""; position: absolute; inset: -7px; }
@media (pointer: coarse) {
  .dz-over .dz-corner { width: 11px; height: 11px; margin: -5.5px 0 0 -5.5px; border-radius: 3px; }
  .dz-corner::after { inset: -14px; }
}
.dz-label { max-width: 100%; overflow: hidden; color: var(--dz-muted); white-space: nowrap; text-overflow: ellipsis; pointer-events: auto; cursor: default; }
.dz-label:hover { color: var(--dz-line); }
.dz-label.dz-off-label { opacity: .5; }
.dz-label.dz-on { color: var(--dz-line); }
.dz-label[contenteditable] { overflow: visible; padding: 0 3px; margin-left: -3px; outline: 1px solid var(--dz-line); border-radius: 3px; text-overflow: clip; cursor: text; -webkit-user-select: text; user-select: text; }
.dz-note { display: grid; place-items: center; min-width: 20px; height: 20px; margin: -10px 0 0 -10px; padding: 0 5px; border-radius: 6px; background: var(--dz-acc); box-shadow: 0 0 0 1.5px #fff, 0 2px 6px rgb(0 0 0 / .3); color: #fff; font-size: 11px; font-weight: 600; line-height: 20px; pointer-events: auto; cursor: pointer; }
.dz-note.dz-on, .dz-note:focus-visible { outline: none; box-shadow: 0 0 0 1.5px #fff, 0 0 0 4px var(--dz-line); }
`;
/** The part of it a picture of a frame needs too. */
const DRAWN_CSS = `
.dz-frame { position: absolute; display: grid; grid-template: minmax(100%, auto) / minmax(0, 1fr); width: max-content; max-width: 2400px; contain: layout style; color: #000; color-scheme: light; font: 16px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-align: start; }
.dz-frame.dz-screen { overflow: clip; background: #fff; }
.dz-frame > * { min-width: 0; }
.dz-held { opacity: .85; pointer-events: none !important; }
.dz-pass { pointer-events: none !important; }
.dz-off { visibility: hidden; }
.dz-type { outline: none; -webkit-user-select: text; user-select: text; cursor: text; }
.dz-type a { cursor: text; }
.dz-type.dz-blank { display: inline-block; min-width: 2px; }
.dz-empty { min-width: 24px; min-height: 24px; background: rgb(127 127 127 / .22); }
.dz-frame ${BASE_CSS.replace(/ :where/g, " .dz-frame :where").replace("body, ", "")}
.dz-frame${MARKER_CSS}
`;

/** The frame may run its own script and show pictures it was handed, and nothing else: it asks the network for nothing. */
const FRAME_RULES = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:";

/** The whole document, for the frame's name (page-csp.ts writes it there). */
export function boardDocument(o: { mac: boolean; app: string[]; dark: boolean }): string {
  const cfg: FrameConfig = { mac: o.mac, keys: { ...keysOf(o.mac) }, app: o.app, props: MEASURED_PROPS, selected: ["next", "previous", ...BOARD_ONLY] };
  // `</` in the script would end it early; `__name` is what tsx (the tests, the dev server) wraps a function's name in.
  const script = `var __name=(f)=>f;${FX_RUNTIME}\n(${boardFrame.toString()})(${JSON.stringify(cfg)},${boardKey.toString()},${boardGuides.toString()},${bandsOf.toString()});`.replace(/<\/(script)/gi, "<\\/$1");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_RULES}"><meta name="viewport" content="width=device-width"><style>${FRAME_CSS}</style><style id="dz-base">${DRAWN_CSS}</style><html lang="en" style="color-scheme:${o.dark ? "dark" : "light"}"><title>Board</title><body tabindex="0" role="application" aria-label="The board"><script>${script}</script></body></html>`;
}
