/**
 * The design that is open: its history, its saving, what a coding tool is drawing on it, and who hears of which part of it.
 *
 * It is a small store outside React rather than state in the page. The board tells it of every hover and every step of a zoom, and
 * a page that kept those in its own state would draw both panels again each time. Each panel gets an editor of its own
 * (useEditor), which notes what the panel read, and the panel is drawn again only when one of those changes.
 */
import { useState, useSyncExternalStore } from "react";
import { applyAnswer, readAnswer } from "../../design-answer.js";
import { allIds, chatOf, chatsOf, cleanTokens, designId, FIRST_CHAT, KEPT_FIELDS, MAX_ASSET_BYTES, MAX_DESIGN_BYTES, MAX_NODES, NOTHING, STATE_NAMES, type AskDoing, type DesignAsk, type DesignAssets, type DesignCard, type DesignChange, type DesignChat, type DesignDoc, type DesignFrame, type DesignSelection, type DesignToken, type DesignVersion, type DNode, type PartProp, type PartValue, type StateName } from "../../design-model.js";
import { addVariant, detachPart, drawnCount, instanceOf, loopIn, makePart, resetPart, setPartProps, setPartValue, syncParts, unlooped } from "../../design-parts.js";
import { withOrigin } from "../../design-pictures.js";
import { cleanSelection, fullness, mergeDocs, nodeCount } from "../../design-ops.js";
import type { EngineTool } from "../../types.js";
import type { Identity } from "../storage.js";
import type { AskAlso, BoardHandle, BoardTool, DesignEditor, Measured, Placing } from "./types.js";
import { workAt, type WorkAt } from "./working.js";

// ── Same or not ──

/** Whether two plain values hold the same thing. The same object is the same at once, which is most of a design most of the time. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const has = Object.keys(x).filter((k) => x[k] !== undefined);
  return has.length === Object.keys(y).filter((k) => y[k] !== undefined).length && has.every((k) => same(x[k], y[k]));
}

/**
 * `next` with every frame, note and list that is the same as in `prev` being the very same object. What came from the server is all
 * new objects, and the board draws a frame again when its object changes: without this another window's save would redraw them all.
 */
export function share(prev: DesignDoc, next: DesignDoc): DesignDoc {
  const list = <T extends { id: string }>(was: T[], now: T[]): T[] => {
    const by = new Map(was.map((x) => [x.id, x]));
    const out = now.map((x) => {
      const old = by.get(x.id);
      return old && same(old, x) ? old : x;
    });
    return out.length === was.length && out.every((x, i) => x === was[i]) ? was : out;
  };
  return { ...next, frames: list(prev.frames, next.frames), notes: list(prev.notes, next.notes), uses: list(prev.uses, next.uses), tokens: same(prev.tokens, next.tokens) ? prev.tokens : next.tokens, ...(next.page ? { page: same(prev.page, next.page) ? prev.page! : next.page } : {}) };
}

// ── History ──

export const MAX_STEPS = 100;
/** Edits with the same key this close together are one step: a slider dragged, a word typed. */
export const MERGE_MS = 1000;

export interface Step {
  label: string;
  key?: string;
  at: number;
  before: DesignDoc;
  after: DesignDoc;
  selBefore: DesignSelection;
  selAfter: DesignSelection;
}
export interface History {
  past: Step[];
  future: Step[];
  /** The next edit starts a step of its own, whatever its key: something was undone, or came in from elsewhere, since. */
  sealed: boolean;
}
export const NO_HISTORY: History = { past: [], future: [], sealed: true };

export function record(h: History, s: Step): History {
  const last = h.past.at(-1);
  if (last && s.key && last.key === s.key && !h.sealed && !h.future.length && s.at - last.at < MERGE_MS)
    return { past: [...h.past.slice(0, -1), { ...last, after: s.after, selAfter: s.selAfter, at: s.at }], future: [], sealed: false };
  return { past: [...h.past, s].slice(-MAX_STEPS), future: [], sealed: false };
}

const FIELDS = ["name", "text", "fx", "motion", "from", "hidden", "locked", "tag", ...KEPT_FIELDS] as const;
const MAPS = ["attrs", "style", "states"] as const;
type Plain = Record<string, unknown>;
/** `cur` with these of its fields as `to` has them, wherever `from` and `to` differ. */
function fieldsBack<T extends object>(cur: T, from: object, to: object, keys: Iterable<string>): T {
  const out = { ...cur } as Plain;
  for (const k of keys)
    if (!same((from as Plain)[k], (to as Plain)[k])) {
      if ((to as Plain)[k] === undefined) delete out[k];
      else out[k] = (to as Plain)[k];
    }
  return out as T;
}
const keysOf = (...o: object[]) => new Set(o.flatMap((x) => Object.keys(x)));
/** Fieldwise, down to the last value: only where `cur` still has what the step put there. What `whole` names is one thing. */
function valuesBack(cur: unknown, from: unknown, to: unknown, whole: (key: string) => boolean): unknown {
  if (same(from, to)) return cur;
  if (same(cur, from)) return to;
  const plain = (v: unknown): v is Plain => !!v && typeof v === "object" && !Array.isArray(v);
  if (!plain(cur ?? {}) || !plain(from ?? {}) || !plain(to ?? {})) return cur;
  const [c, f, t] = [cur ?? {}, from ?? {}, to ?? {}] as [Plain, Plain, Plain];
  const out: Plain = {};
  for (const k of keysOf(c, t)) {
    const v = whole(k) ? (same(c[k], f[k]) ? t[k] : c[k]) : valuesBack(c[k], f[k], t[k], whole);
    if (v !== undefined) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}
const WHOLE = new Set(["text", "hidden", "off", "fx", "motion"]);
/** What an instance has of its own with a step taken back, one change at a time: another window's to the same instance stays. */
function instanceBack(cur: DNode["instance"], from: DNode["instance"], to: DNode["instance"]): DNode["instance"] {
  if (!cur || !from || !to || same(cur, from)) return to;
  const [over, values, kept] = [
    valuesBack(cur.over, from.over, to.over, (k) => WHOLE.has(k)),
    valuesBack(cur.values, from.values, to.values, () => true),
    valuesBack(cur.kept, from.kept, to.kept, () => true),
  ];
  const [had, then] = [from.filled ?? [], to.filled ?? []];
  const filled = [...(cur.filled ?? []).filter((k) => !had.includes(k) || then.includes(k)), ...then.filter((k) => !had.includes(k) && !cur.filled?.includes(k))];
  return { main: cur.main === from.main ? to.main : cur.main, ...(values ? { values } : {}), ...(over ? { over } : {}), ...(filled.length ? { filled } : {}), ...(kept ? { kept } : {}) } as DNode["instance"];
}
/**
 * One element with a step taken back: only what the step changed goes, so what someone else did to it since stays. `within`: it is in an
 * instance, whose own say of it (instanceBack) and what is drawn of it have to go on agreeing.
 */
function nodeBack(cur: DNode, from: DNode, to: DNode, within = false): DNode {
  if (from === to) return cur;
  if (cur === from || same(cur, from)) return to;
  const inside = within || !!(cur.instance && from.instance && to.instance);
  const out = inside ? { ...cur } : fieldsBack(cur, from, to, FIELDS);
  if (inside) {
    for (const k of FIELDS) {
      const v = k === "instance" ? instanceBack(cur.instance, from.instance, to.instance) : same(cur[k], from[k]) ? to[k] : cur[k];
      if (v === undefined) delete out[k];
      else (out as unknown as Plain)[k] = v;
    }
    for (const k of MAPS) (out as unknown as Plain)[k] = valuesBack(cur[k], from[k], to[k], (x) => k !== "states" || !(STATE_NAMES as readonly string[]).includes(x)) ?? (k === "states" ? undefined : {});
    if (!out.states) delete out.states;
  } else
    for (const k of MAPS) {
      const a = from[k] ?? {};
      const b = to[k] ?? {};
      if (!same(a, b)) (out as unknown as Plain)[k] = fieldsBack(cur[k] ?? {}, a, b, keysOf(a, b));
    }
  const was = new Map(from.children.map((c) => [c.id, c]));
  const then = new Map(to.children.map((c) => [c.id, c]));
  const now = new Map(cur.children.map((c) => [c.id, c]));
  // The order the step came from, with what was added since kept beside the one it followed.
  const kids: DNode[] = [];
  for (const c of to.children) {
    const here = now.get(c.id);
    const before = was.get(c.id);
    if (here) kids.push(before ? nodeBack(here, before, c, inside) : here);
    else if (!before) kids.push(c);
  }
  cur.children.forEach((c, i) => {
    if (was.has(c.id) || then.has(c.id)) return;
    const after = cur.children[i - 1];
    kids.splice(after ? kids.findIndex((k) => k.id === after.id) + 1 : 0, 0, c);
  });
  out.children = kids;
  return out;
}
const ids = (n: DNode, out: string[] = []): string[] => (out.push(n.id), n.children.forEach((c) => ids(c, out)), out);
function frameBack(cur: DesignFrame, from: DesignFrame, to: DesignFrame): DesignFrame {
  if (cur === from) return to;
  const out = fieldsBack(cur, from, to, ["name", "x", "y", "w", "h", "guides", "lines"]);
  out.root = nodeBack(cur.root, from.root, to.root);
  // An element moved out of one box and into another, one of which is gone since, could end up twice or in both: the step as it was then.
  const all = ids(out.root);
  return new Set(all).size === all.length ? out : to;
}

/**
 * The design `cur` with the change from `from` to `to` made to it. Undo asks for it from a step's after to its before: when nothing
 * else has happened that is just the design as it was, and when another window or a thread's agent has changed something since, only
 * the parts this step touched go back.
 */
export function carry(cur: DesignDoc, from: DesignDoc, to: DesignDoc): DesignDoc {
  const out = fieldsBack(cur, from, to, ["name", "folder", "page"]);
  const lists = <T,>(now: T[], was: T[], then: T[], back: (cur: T, from: T, to: T) => T, key: (x: T) => string): T[] => {
    if (was === then) return now;
    if (now === was) return then;
    const a = new Map(was.map((x) => [key(x), x]));
    const b = new Map(then.map((x) => [key(x), x]));
    const next = now.flatMap((x) => {
      const f = a.get(key(x));
      const t = b.get(key(x));
      if (f && !t) return [];
      return [f && t && f !== t ? back(x, f, t) : x];
    });
    // What the step took out comes back where it was, unless it is there already.
    then.forEach((x, i) => {
      if (a.has(key(x)) || next.some((y) => key(y) === key(x))) return;
      const after = then[i - 1];
      const at = after ? next.findIndex((y) => key(y) === key(after)) : -1;
      next.splice(after && at < 0 ? next.length : at + 1, 0, x);
    });
    return next;
  };
  out.frames = lists(cur.frames, from.frames, to.frames, frameBack, (f) => f.id);
  out.notes = lists(cur.notes, from.notes, to.notes, (c, f, t) => (same(c, f) ? t : fieldsBack(c, f, t, keysOf(f, t))), (n) => n.id);
  out.tokens = lists(cur.tokens, from.tokens, to.tokens, (c, f, t) => (same(c, f) ? t : fieldsBack(c, f, t, keysOf(f, t))), (t) => t.name);
  return out;
}

/** What was changed from one design to the next, and only that; null when nothing was. carry() does it to any later design. */
export function changeOf(from: DesignDoc, to: DesignDoc): DesignChange | null {
  const only = <T,>(a: T[], b: T[], key: (x: T) => string): [T[], T[]] => {
    if (a === b) return [[], []];
    const [x, y] = [new Map(a.map((v) => [key(v), v])), new Map(b.map((v) => [key(v), v]))];
    return [a.filter((v) => !same(v, y.get(key(v)))), b.filter((v) => !same(v, x.get(key(v))))];
  };
  const [frames, notes, tokens] = [only(from.frames, to.frames, (f) => f.id), only(from.notes, to.notes, (n) => n.id), only(from.tokens, to.tokens, (t) => t.name)];
  if (![...frames, ...notes, ...tokens].some((l) => l.length) && from.name === to.name && from.folder === to.folder && same(from.page, to.page)) return null;
  const side = (d: DesignDoc, i: 0 | 1): DesignDoc => ({ ...d, frames: frames[i], notes: notes[i], tokens: tokens[i], uses: [] });
  return { from: side(from, 0), to: side(to, 1) };
}
/**
 * The design with a change taken back, or null when that would take something else with it, or there is nothing of it left. Taken back and
 * done again it has to come to what is there now: work done since on the very same things would not come through that.
 */
export function takeBack(cur: DesignDoc, c: DesignChange): DesignDoc | null {
  const back = carry(cur, c.to, c.from);
  const what = (d: DesignDoc) => ({ name: d.name, folder: d.folder, page: d.page, frames: Object.fromEntries(d.frames.map((f) => [f.id, f])), notes: Object.fromEntries(d.notes.map((n) => [n.id, n])), tokens: Object.fromEntries(d.tokens.map((t) => [t.name, t])) });
  const now = what(cur);
  return !same(what(back), now) && same(what(carry(back, c.from, c.to)), now) ? back : null;
}
/** A change without the design's own name and project: the first answer names a design, and it may have been called something else since. */
export function drawnOnly(doc: DesignDoc, c: DesignChange): DesignChange {
  const { name, folder } = doc;
  const as = (d: DesignDoc): DesignDoc => (({ folder: _, ...rest }) => ({ ...rest, name, ...(folder ? { folder } : {}) }))(d);
  return { from: as(c.from), to: as(c.to) };
}
/** What one answer changed, taken back from the design; the name it gave goes too, unless the design has another by now. */
export const undone = (doc: DesignDoc, c: DesignChange): DesignDoc | null => takeBack(doc, doc.name === c.to.name && doc.folder === c.to.folder ? c : drawnOnly(doc, c));

/** Takes the last step back: the design, what was selected before it, and the history after. null: nothing to undo. */
export function stepBack(h: History, doc: DesignDoc): { doc: DesignDoc; sel: DesignSelection; h: History } | null {
  const s = h.past.at(-1);
  return s ? { doc: carry(doc, s.after, s.before), sel: s.selBefore, h: { past: h.past.slice(0, -1), future: [...h.future, s], sealed: true } } : null;
}
export function stepOn(h: History, doc: DesignDoc): { doc: DesignDoc; sel: DesignSelection; h: History } | null {
  const s = h.future.at(-1);
  return s ? { doc: carry(doc, s.before, s.after), sel: s.selAfter, h: { past: [...h.past, s], future: h.future.slice(0, -1), sealed: true } } : null;
}

// ── The server ──

/** An answer that wasn't a yes, with its number: a clash, a design that is gone and one too big each need their own handling. */
export class NotOk extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
/** One that never answers is given up on, or the next save would wait on it for ever. */
const PATIENCE = 45_000;
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin", signal: AbortSignal.timeout(PATIENCE), ...init, headers: { "Content-Type": "application/json", ...init.headers } });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new NotOk(res.status, typeof body.error === "string" ? body.error : "Friday couldn't do that. Try again.", body);
  return body as T;
}
const at = (id: string, rest = "") => `/api/design/${encodeURIComponent(id)}${rest}`;
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export interface Opened {
  design: DesignDoc;
  assets?: DesignAssets;
  asks?: DesignAsk[];
  chats?: DesignChat[];
}
/** What a version has in it. */
type VersionDoc = Pick<DesignDoc, "name" | "frames" | "tokens" | "notes" | "page">;
export const designApi = {
  open: (id: string) => call<Opened>(at(id)),
  /** Its rev, and the newest asks without what they wrote. */
  rev: (id: string) => call<{ rev: number; asks?: Omit<DesignAsk, "answer">[]; chats?: DesignChat[] }>(at(id, "/rev")),
  /** One ask with what it has written so far. */
  ask: (id: string, ask: string) => call<{ ask: DesignAsk }>(at(id, `/ask/${ask}`)).then((r) => r.ask),
  nameChat: (id: string, chat: string, name: string) => call<{ chats: DesignChat[] }>(at(id, `/chat/${chat}`), { method: "PUT", body: JSON.stringify({ name }) }).then((r) => r.chats),
  removeChat: (id: string, chat: string) => call<{ chats: DesignChat[] }>(at(id, `/chat/${chat}`), { method: "DELETE" }).then((r) => r.chats),
  versions: (id: string) => call<{ versions: DesignVersion[] }>(at(id, "/version")).then((r) => r.versions),
  /** What a version has in it, for a picture of it as well as for going back to it. */
  version: (id: string, version: string) => call<{ version: DesignVersion; design: VersionDoc }>(at(id, `/version/${version}`)),
  /** `back`: kept before going back to another, so nothing is lost by it. */
  keepVersion: (id: string, o: { name?: string; why?: "back" } = {}) => call<{ versions: DesignVersion[] }>(at(id, "/version"), post(o)).then((r) => r.versions),
  nameVersion: (id: string, version: string, name: string) => call<{ versions: DesignVersion[] }>(at(id, `/version/${version}`), { method: "PUT", body: JSON.stringify({ name }) }).then((r) => r.versions),
  removeVersion: (id: string, version: string) => call<{ versions: DesignVersion[] }>(at(id, `/version/${version}`), { method: "DELETE" }).then((r) => r.versions),
  changes: (id: string, asks: string[]) => call<{ changes: Record<string, DesignChange> }>(at(id, `/changes?asks=${asks.join(",")}`)).then((r) => r.changes),
  /** Saved, and how big it was. */
  save: (id: string, base: number, design: DesignDoc, keepalive = false) => {
    const body = JSON.stringify({ base, design });
    return call<{ design: DesignDoc }>(at(id), { method: "PUT", body, ...(keepalive ? { keepalive } : {}) }).then((r) => ({ ...r, bytes: body.length }));
  },
  list: () => call<{ designs: DesignCard[] }>("/api/design").then((r) => r.designs),
  make: (from: { name?: string; folder?: string; frames?: DesignFrame[]; tokens?: DesignToken[]; page?: DesignDoc["page"] }) => call<{ design: DesignDoc }>("/api/design", post(from)).then((r) => r.design),
  copy: (id: string) => call<{ design: DesignDoc }>(at(id, "/duplicate"), post({})).then((r) => r.design),
  remove: (id: string) => call(at(id), { method: "DELETE" }),
  /** A project's own colours and components, read on the computer it is on. */
  scan: (folder: string, fresh = false) => call<{ tokens: DesignToken[] }>(`/api/design/scan?folder=${encodeURIComponent(folder)}${fresh ? "&fresh=1" : ""}`),
};

// ── Pictures ──

const MAX_SIDE = 1600;
const read = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(new Error("That picture couldn't be read."));
    r.readAsDataURL(b);
  });
/** A picture small enough to keep in a design: at most 1600 px on its longer side, as webp unless it was already smaller as it came. */
export async function smallPicture(file: Blob): Promise<Blob> {
  const from = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = from;
    await img.decode().catch(() => {
      throw new Error("Friday can't read that picture. Try a PNG, a JPEG or a WebP.");
    });
    // An SVG with no size of its own has none to give: it is drawn at a size worth having.
    const w = img.naturalWidth || 800;
    const h = img.naturalHeight || 600;
    const by = Math.min(1, MAX_SIDE / Math.max(w, h));
    const asItIs = by === 1 && /^image\/(png|jpeg|webp|gif)$/.test(file.type);
    // A small GIF keeps moving; drawn on a canvas it would be its first picture.
    if (asItIs && file.type === "image/gif" && file.size <= MAX_ASSET_BYTES) return file;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * by));
    c.height = Math.max(1, Math.round(h * by));
    const g = c.getContext("2d");
    if (!g) throw new Error("That picture couldn't be read.");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/webp", 0.86));
    const best = asItIs && (!out || file.size <= out.size) ? file : out;
    if (!best) throw new Error("That picture couldn't be read.");
    if (best.size > MAX_ASSET_BYTES) throw new Error("That picture is too big, even made smaller. Try one under 3 MB.");
    return best;
  } finally {
    URL.revokeObjectURL(from);
  }
}

// ── The store ──

/** `slow`: being saved, and long enough about it to say so. `gone`: deleted, here or in another window. */
export type Saved = "saved" | "slow" | "retrying" | "refused" | "gone";
export interface DesignState {
  phase: "loading" | "ready" | "failed" | "gone";
  /** Why it couldn't be opened, or saved. */
  why: string;
  saved: Saved;
  /** How big it was, last saved. */
  bytes: number;
  doc: DesignDoc;
  shown: DesignDoc;
  work: WorkAt | null;
  assets: DesignAssets;
  sel: DesignSelection;
  hover: string | null;
  tool: BoardTool;
  placing: Placing | null;
  state: StateName | null;
  playing: boolean;
  zoom: number;
  undoes: string | null;
  redoes: string | null;
  board: BoardHandle | null;
  measured: Measured | null;
  asks: DesignAsk[];
  chat: string;
  chats: DesignChat[];
  changes: ReadonlyMap<string, DesignChange>;
  versions: DesignVersion[] | null;
}
const READS = ["doc", "shown", "work", "assets", "sel", "hover", "tool", "placing", "state", "playing", "zoom", "undoes", "redoes", "board", "measured", "asks", "chat", "chats", "changes", "versions"] as const satisfies readonly (keyof DesignState & keyof DesignEditor)[];
type Acts = Omit<DesignEditor, (typeof READS)[number]>;

const NO_ROOM = "There is no room for that in this design. Take something out, or start another design for it.";
const SAVE_AFTER = 500;
/** Someone who never stops for half a second is still saved this often. */
const SAVE_AT_LEAST = 5000;
const LOOK_EVERY = 3000;
const DRAW_EVERY = 80;
/** Browsers let a page being closed send 64 KB in all. */
const LAST_WORDS = 60_000;
const blank = (id: string): DesignDoc => ({ id, name: "", frames: [], tokens: [], notes: [], uses: [], rev: 0, by: "", createdAt: 0, updatedAt: 0 });
/** The ids a coding tool may write again: the elements it was shown, and the frames it may replace. */
const known = (doc: DesignDoc) => new Set([...allIds(doc), ...doc.frames.map((f) => f.id)]);
const inSight = () => typeof document === "undefined" || document.visibilityState !== "hidden";

interface Live {
  id: string;
  text: string;
  /** What it was shown and may write again. */
  ids: Set<string>;
  /** Its words come straight to this window. When not (the page was closed, the line dropped, another window asked), they are looked up. */
  streaming: boolean;
  timer?: ReturnType<typeof setTimeout> | undefined;
  /** How long the last drawing of it took. */
  cost: number;
  /** What was selected as it was asked. */
  sel: DesignSelection;
  /** The board has made room for a new frame of it. */
  seen: boolean;
  /** How tall the board drew each frame, asked again as it draws: where the next one goes (freeSpot). */
  tall: Map<string, number>;
  asked?: boolean;
  /** Seen to have ended, once. */
  over?: boolean;
}

export class DesignStore {
  state: DesignState;
  readonly acts: Acts;
  /** The last version this window and the server both had: what a clash is worked out from. */
  private base: DesignDoc;
  /** The design as it was last saved or read; edited since, `state.doc` is another object. */
  private clean: DesignDoc;
  private h: History = NO_HISTORY;
  private subs = new Set<() => void>();
  private saving: Promise<boolean> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private lookTimer: ReturnType<typeof setTimeout> | undefined;
  private dirtySince = 0;
  private tries = 0;
  private opening = false;
  private visits = 0;
  private closed = false;
  /** What a coding tool is writing now. */
  private live: Live | null = null;
  private asking = false;
  private queue: DesignAsk[] = [];
  /** Asked here, with no word from the server that it has them: waiting, on their way, or never got there. */
  private own = new Set<string>();
  /** Stopped before the server had them: told so as soon as it does. */
  private halted = new Set<string>();
  /** Answers put on the board here, and whether the server knows. */
  private landed = new Map<string, boolean>();
  /** Chats deleted from here: a word still on its way to one is let go. */
  private dropped = new Set<string>();
  /** What the person called their chats, as the server last said. */
  private called: DesignChat[] = [];
  /** Asks whose change was looked up already. */
  private looked = new Set<string>();
  /** Those of them asked after a second time. */
  private late = new Set<string>();
  /** Something to ask as soon as the design is open: what was typed on the shelf. */
  first: { text: string; tool: EngineTool; model?: string; account?: string } | null = null;

  constructor(
    readonly identity: Identity,
    readonly id: string,
  ) {
    this.base = this.clean = blank(id);
    this.state = { phase: "loading", why: "", saved: "saved", bytes: 0, doc: this.clean, shown: this.clean, work: null, assets: {}, sel: NOTHING, hover: null, tool: "select", placing: null, state: null, playing: false, zoom: 1, undoes: null, redoes: null, board: null, measured: null, asks: [], chat: FIRST_CHAT, chats: [], changes: new Map(), versions: null };
    this.acts = {
      identity,
      addAsset: (f) => this.addAsset(f),
      addMade: (f, from, look) => this.addMade(f, from, look),
      select: (s) => this.select(s),
      setHover: (hover) => this.set({ hover }),
      setTool: (tool) => this.set({ tool, placing: null }),
      setPlacing: (placing) => this.set({ placing, tool: "select" }),
      setState: (state) => this.set({ state }),
      // A state being designed is let go of: playing is for seeing them come and go by themselves.
      setPlaying: (playing) => this.set({ playing, ...(playing ? { state: null } : {}) }),
      onZoom: (zoom) => this.set({ zoom }),
      edit: (label, fn, o) => this.edit(label, fn, o),
      preview: (fn) => ((this.trying = fn), this.set({ shown: this.overlay(this.state.doc) })),
      undo: () => this.step(stepBack),
      redo: () => this.step(stepOn),
      setBoard: (board) => this.set({ board }),
      onMeasured: (measured) => this.set({ measured }),
      ask: (text, o) => this.ask(text, o),
      stopAsk: (id) => void this.stopAsk(id),
      setTokens: (tokens, label = "the tokens") => this.edit(label, (d) => ((next) => (same(next, d.tokens) ? d : { ...d, tokens: next }))(cleanTokens(tokens))),
      makePart: (id) => this.made("making a component", (d) => makePart(d, id)),
      placePart: (main) => {
        const n = instanceOf(this.state.doc, main);
        if (n) this.set({ placing: { label: n.name ?? "component", make: () => instanceOf(this.state.doc, main) ?? n }, tool: "select" });
      },
      addVariant: (main, is) => this.made("adding a variant", (d) => addVariant(d, main, is)),
      setPartProps: (main, props: PartProp[]) => this.edit("a component's settings", (d) => setPartProps(d, main, props)),
      setPartValue: (id, prop, value: PartValue | null) => this.edit("a setting", (d) => setPartValue(d, id, prop, value), { merge: `part:${id}:${prop}` }),
      resetPart: (id, part) => this.edit("putting it back as its component is", (d) => resetPart(d, id, part)),
      detachPart: (id) => this.edit("detaching it from its component", (d) => detachPart(d, id)),
      addPicture: (f) => this.addPicture(f),
      pictureAt: (picture) => at(id, `/picture/${picture}`),
      startChat: () => this.startChat(),
      openChat: (chat) => this.openChat(chat),
      nameChat: (chat, name) => this.tried(async () => this.setAsks(this.state.asks, await designApi.nameChat(id, chat, name))),
      removeChat: (chat) => this.removeChat(chat),
      canUndoAsk: (ask) => this.canUndo(ask),
      undoAsk: (ask) => {
        const c = this.state.changes.get(ask);
        if (c) this.edit("what was asked", (d) => undone(d, c) ?? d, { anyway: true });
      },
      learnAsks: (asks) => void this.learn(asks),
      loadVersions: async () => void (await this.tried(async () => this.set({ versions: await designApi.versions(id) }))),
      saveVersion: (name) => this.tried(async () => ((await this.settled()), this.set({ versions: await designApi.keepVersion(id, name?.trim() ? { name: name.trim() } : {}) }))),
      nameVersion: (version, name) => this.tried(async () => this.set({ versions: await designApi.nameVersion(id, version, name) })),
      removeVersion: (version) => this.tried(async () => this.set({ versions: await designApi.removeVersion(id, version) })),
      restoreVersion: (version) => this.tried(() => this.restore(version)),
      say,
    };
  }

  subscribe = (fn: () => void): (() => void) => (this.subs.add(fn), () => void this.subs.delete(fn));
  set(patch: Partial<DesignState>): void {
    if ((Object.keys(patch) as (keyof DesignState)[]).every((k) => Object.is(this.state[k], patch[k]))) return;
    this.state = { ...this.state, ...patch };
    for (const fn of [...this.subs]) fn();
  }

  // ── Changing it ──

  private select(to: DesignSelection): void {
    const sel = cleanSelection(this.state.doc, to);
    if (same(sel, this.state.sel)) return;
    // A state is being designed on what was selected: the next thing starts at rest, so a change meant for it never lands on its hover.
    this.set({ sel, state: null, ...(sel.frame ? {} : { measured: null }) });
  }

  /** Puts a design in front: `shown` with it, and what undo and redo now say. */
  private put(doc: DesignDoc, sel: DesignSelection): void {
    const now = cleanSelection(doc, sel);
    const moved = !same(now, this.state.sel);
    this.set({ doc, shown: this.overlay(doc), sel: moved ? now : this.state.sel, ...(moved ? { state: null, ...(now.frame ? {} : { measured: null }) } : {}), undoes: this.h.past.at(-1)?.label ?? null, redoes: this.h.future.at(-1)?.label ?? null });
  }

  edit(label: string, fn: (doc: DesignDoc) => DesignDoc, o: { merge?: string; select?: DesignSelection; anyway?: boolean } = {}): void {
    if (this.state.phase !== "ready") return;
    const before = this.state.doc;
    const to = fn(before);
    // More than it holds could never be saved, nor be drawn in a moment: a component with a thousand instances is counted first.
    if (!o.anyway && to !== before && drawnCount(to) > 2 * MAX_NODES && drawnCount(to) > drawnCount(before)) return say(NO_ROOM, { tone: "bad" });
    const after = to === before ? before : syncParts(before, to);
    if (after === before) return void (o.select && this.select(o.select));
    const loop = loopIn(after);
    if (loop && !loopIn(before)) return say(`${loop} can’t go inside itself.`, { tone: "bad" });
    // More than it holds could never be saved. What a coding tool drew is the one thing let on: it can't be made again as easily.
    const full = o.anyway ? null : fullness(after);
    if (full?.over && nodeCount(after) + after.frames.length > nodeCount(before) + before.frames.length) return say(NO_ROOM, { tone: "bad" });
    // Where a design was used is a record of what happened, not something to undo.
    const { uses: _a, ...was } = before;
    const { uses: _b, ...now } = after;
    const only = (Object.keys({ ...was, ...now }) as (keyof typeof was)[]).every((k) => was[k] === now[k]);
    const sel = o.select ?? this.state.sel;
    if (!only) this.h = record(this.h, { label, ...(o.merge ? { key: o.merge } : {}), at: Date.now(), before, after, selBefore: this.state.sel, selAfter: cleanSelection(after, sel) });
    this.put(after, sel);
    this.touch();
  }
  /** An edit that makes something, which is then selected. */
  private made(label: string, fn: (d: DesignDoc) => { doc: DesignDoc; id: string | null }): void {
    const r = fn(this.state.doc);
    const frame = r.id && r.doc.frames.find((f) => f.id === r.id || allIds({ frames: [f] }).has(r.id!));
    if (r.doc !== this.state.doc) this.edit(label, () => r.doc, frame ? { select: { frame: frame.id, nodes: r.id === frame.id ? [] : [r.id!] } } : {});
  }
  private step(fn: typeof stepBack): void {
    const r = this.state.phase === "ready" ? fn(this.h, this.state.doc) : null;
    if (!r) return;
    this.h = r.h;
    // An instance brought back is as its component is by now, which somebody may have changed since.
    this.put(syncParts(this.state.doc, r.doc, true), r.sel);
    this.touch();
  }

  // ── Opening, and keeping up ──

  async open(): Promise<void> {
    if (this.opening || this.closed) return;
    this.opening = true;
    if (this.state.phase !== "ready") this.set({ phase: "loading", why: "" });
    try {
      const o = await designApi.open(this.id);
      if (this.closed) return;
      this.base = this.clean = o.design;
      this.h = NO_HISTORY;
      const asks = o.asks ?? [];
      this.set({ phase: "ready", why: "", saved: "saved", doc: o.design, shown: o.design, assets: o.assets ?? {} });
      this.setAsks(asks, o.chats);
      this.set({ chat: this.state.chats[0]?.id ?? FIRST_CHAT });
      this.catchUp(asks);
      void this.learn();
      const f = this.first;
      this.first = null;
      if (f) void this.ask(f.text, f);
    } catch (e) {
      if (this.closed) return;
      if (e instanceof NotOk && e.status === 404) this.gone();
      else this.set({ phase: "failed", why: whyNot(e) });
    } finally {
      this.opening = false;
    }
  }
  private gone(): void {
    this.quiet();
    this.set({ phase: "gone", saved: "gone" });
  }
  private quiet(): void {
    clearTimeout(this.saveTimer);
    clearTimeout(this.lookTimer);
    clearTimeout(this.live?.timer);
  }

  /** The page shows it, until the returned function is called; it is saved then, and an answer being written is still taken in. */
  enter(): () => void {
    this.visits++;
    if (this.state.phase === "loading" || this.state.phase === "failed") void this.open();
    const seen = () => {
      if (!inSight()) return void this.last();
      void this.look();
      if (this.dirty) this.later(0);
    };
    const online = () => {
      this.tries = 0;
      if (this.state.phase === "failed") void this.open();
      else if (this.dirty) this.later(0);
    };
    const hide = () => this.last();
    document.addEventListener("visibilitychange", seen);
    addEventListener("pagehide", hide);
    addEventListener("online", online);
    void this.look();
    return () => {
      this.visits--;
      document.removeEventListener("visibilitychange", seen);
      removeEventListener("pagehide", hide);
      removeEventListener("online", online);
      clearTimeout(this.lookTimer);
      this.set({ hover: null, placing: null, tool: "select", board: null, measured: null, playing: false });
      if (this.dirty) this.later(0);
    };
  }
  /** Whether it can be let go of: saved, nobody looking, nothing being drawn. */
  get idle(): boolean {
    return this.visits === 0 && !this.dirty && !this.saving && !this.live;
  }
  /** Deleted from here: nothing more is saved or read. */
  close(): void {
    this.closed = true;
    this.quiet();
    this.live = null;
  }

  private lookSoon(): void {
    clearTimeout(this.lookTimer);
    if (this.visits > 0 && !this.closed) this.lookTimer = setTimeout(() => void this.look(), LOOK_EVERY);
  }
  /** Whether another window or a thread's agent saved something since, taken in when so. */
  async look(): Promise<void> {
    clearTimeout(this.lookTimer);
    if (this.closed || this.state.phase !== "ready") return this.lookSoon();
    try {
      if (inSight() && !this.saving) {
        const now = await designApi.rev(this.id);
        if (now.chats) this.hearChats(now.chats);
        const mine = new Map(this.state.asks.map((a) => [a.id, a.status]));
        // An ask from another window, one this window lost its line to, or one that has ended since.
        const news = now.asks?.some((a) => mine.get(a.id) !== a.status || (a.status === "done" && !a.applied && !this.landed.has(a.id)));
        // One still being drawn elsewhere: only its own words are read again, not the design and all its pictures.
        const going = now.asks?.find((a) => a.status === "working" && !(this.live?.streaming && this.live.id === a.id));
        if ((now.rev > this.base.rev || news) && !this.saving) {
          const o = await designApi.open(this.id);
          if (!this.closed && !this.saving) this.takeIn(o);
        } else if (going) {
          const a = await designApi.ask(this.id, going.id);
          if (!this.closed) this.catchUp(this.state.asks.flatMap((x) => (this.own.has(x.id) ? [] : [x.id === a.id ? a : x])));
        }
      }
      void this.tell();
      void this.next();
    } catch (e) {
      if (!this.closed && e instanceof NotOk && e.status === 404) return this.gone();
      // Anything else is asked again in three seconds: a save says when Friday can't be reached.
    }
    if (inSight()) this.lookSoon();
  }
  private takeIn(o: Opened, clash = false): void {
    if (o.assets && !same(Object.keys(o.assets), Object.keys(this.state.assets))) this.set({ assets: { ...this.state.assets, ...o.assets } });
    // An older one is an answer that was on its way while something newer was saved from here.
    if (o.design.rev > this.base.rev || clash) {
      const theirs = share(this.base, o.design);
      const dirty = this.dirty;
      const next = share(this.state.doc, dirty ? unlooped(syncParts(this.state.doc, mergeDocs(this.base, this.state.doc, theirs))) : theirs);
      this.base = theirs;
      if (!dirty) this.clean = next;
      this.h = { ...this.h, sealed: true };
      this.put(next, this.state.sel);
    }
    if (o.asks) {
      this.catchUp(o.asks);
      // An answer put on in another window can be taken back from this one too.
      void this.learn();
    }
  }

  // ── Saving ──

  get dirty(): boolean {
    return this.state.phase === "ready" && this.state.doc !== this.clean;
  }
  private touch(): void {
    if (!this.dirty) return;
    this.dirtySince ||= Date.now();
    if (this.state.saved === "refused") this.set({ saved: "saved", why: "" });
    // Not reachable just now: the retry that is coming takes this edit with it.
    if (this.tries > 0) return;
    this.later(Date.now() - this.dirtySince > SAVE_AT_LEAST ? 0 : SAVE_AFTER);
  }
  private later(ms: number): void {
    clearTimeout(this.saveTimer);
    if (!this.closed) this.saveTimer = setTimeout(() => void this.save(), ms);
  }
  /** Saved as it is now. Answers whether it is. */
  save(): Promise<boolean> {
    clearTimeout(this.saveTimer);
    if (this.closed) return Promise.resolve(false);
    if (this.saving) return this.saving.then((ok) => (ok && this.dirty ? this.save() : ok));
    if (!this.dirty) return Promise.resolve(this.state.phase === "ready");
    const run: Promise<boolean> = this.write().finally(() => {
      if (this.saving === run) this.saving = null;
    });
    return (this.saving = run);
  }
  private async write(): Promise<boolean> {
    const slow = setTimeout(() => this.state.saved === "saved" && this.set({ saved: "slow" }), 400);
    try {
      for (let clash = 0; ; clash++) {
        const sent = this.state.doc;
        this.dirtySince = 0;
        const full = fullness(sent);
        if (full?.over) {
          this.set({ saved: "refused", why: full.why });
          return false;
        }
        try {
          const r = await designApi.save(this.id, this.base.rev, sent);
          // What the server holds is what the next opening shows. All but always that is just what was sent, frame for frame.
          const kept = share(sent, r.design);
          const whole = kept.frames === sent.frames && same(kept.page, sent.page) && kept.tokens === sent.tokens && kept.notes === sent.notes;
          this.base = whole ? { ...sent, rev: r.design.rev } : kept;
          this.clean = sent;
          this.tries = 0;
          if (!whole && !this.closed && this.state.doc === sent) {
            this.clean = kept;
            this.h = { ...this.h, sealed: true };
            this.put(kept, this.state.sel);
            if (r.bytes - JSON.stringify({ base: 0, design: kept }).length > 1000) say("Part of that was too long to keep in a design, so it was left out.", { tone: "bad" });
          }
          if (!this.closed) this.set({ saved: "saved", why: "", bytes: r.bytes });
          if (this.dirty) this.touch();
          return true;
        } catch (e) {
          if (this.closed) return false;
          if (!(e instanceof NotOk) || e.status !== 409 || clash > 5) throw e;
          // Someone else saved first: theirs and mine as one, saved over theirs.
          this.takeIn({ design: e.body.design as DesignDoc }, true);
        }
      }
    } catch (e) {
      if (this.closed) return false;
      const status = e instanceof NotOk ? e.status : 0;
      if (status === 404) this.gone();
      else if (status === 413 || status === 400) {
        // Asking again would get the same answer: the next edit tries again.
        this.set({ saved: "refused", why: status === 413 ? "This design is too big to save. Take out a frame or a picture." : (e as Error).message });
      } else {
        this.set({ saved: "retrying", why: "" });
        this.later(Math.min(30_000, 1000 * 2 ** this.tries++));
      }
      return false;
    } finally {
      clearTimeout(slow);
    }
  }
  /** The window is going, or may be: what isn't saved is sent in a way that outlives it, when it is small enough for that. */
  private last(): void {
    if (!this.dirty || this.closed) return;
    const doc = this.state.doc;
    const size = new Blob([JSON.stringify(doc)]).size;
    if (size > LAST_WORDS || size > MAX_DESIGN_BYTES) return void this.save();
    // One on its way already has the older half of this: this one follows it.
    if (!this.saving) return void this.farewell(doc, this.base.rev);
    void this.farewell(doc, this.base.rev + 1);
  }
  private farewell(doc: DesignDoc, base: number): Promise<void> {
    clearTimeout(this.saveTimer);
    const run = designApi.save(this.id, base, doc, true).then(
      (r) => {
        if (r.design.rev <= this.base.rev) return true;
        this.base = { ...doc, rev: r.design.rev };
        this.clean = doc;
        this.set({ saved: "saved", why: "" });
        return true;
      },
      () => false,
    );
    const mine: Promise<boolean> = (this.saving ? Promise.all([this.saving, run]).then(([, ok]) => ok) : run).finally(() => {
      if (this.saving === mine) this.saving = null;
    });
    this.saving = mine;
    // Still here after all, and it didn't go through or more has changed: saved the usual way.
    return mine.then(() => void (this.dirty && this.later(0)));
  }

  /** Something asked of the server that is worth saying when it doesn't come off. Answers whether it did. */
  private async tried(fn: () => unknown): Promise<boolean> {
    try {
      await fn();
      return !this.closed;
    } catch (e) {
      if (!this.closed) say(whyNot(e), { tone: "bad" });
      return false;
    }
  }
  /** Saved, or said why not: what is done next goes by what the server has. */
  private async settled(): Promise<void> {
    if (!(await this.save())) throw new Error(this.state.why || "This design isn't saved yet, so that can't be done. Try again in a moment.");
  }

  // ── Versions ──

  private async restore(version: string): Promise<void> {
    await this.settled();
    const versions = await designApi.keepVersion(this.id, { why: "back" });
    const { design } = await designApi.version(this.id, version);
    if (this.closed) return;
    // Notes written since stay, on the frames that are there: they are words to someone, not how it looked.
    const had = new Set(design.notes.map((n) => n.id));
    const frames = new Set(design.frames.map((f) => f.id));
    this.edit("going back to a version", (d) => share(d, { ...d, page: design.page, frames: design.frames, tokens: design.tokens, notes: [...design.notes, ...d.notes.filter((n) => !had.has(n.id) && frames.has(n.frame))] }), { anyway: true, select: NOTHING });
    this.set({ versions });
  }

  // ── Chats ──

  /** The asks, and with them the chats they are in. */
  private setAsks(asks: DesignAsk[], chats?: DesignChat[]): void {
    if (chats) this.called = chats.filter((c) => c.named);
    const now = chatsOf(asks, this.called);
    this.set({ asks, chats: same(now, this.state.chats) ? this.state.chats : now });
  }
  /** Named or deleted in another window. */
  private hearChats(chats: DesignChat[]): void {
    const there = new Set(chats.map((c) => c.id));
    const kept = this.state.asks.filter((a) => there.has(chatOf(a)) || this.own.has(a.id) || a.id === this.live?.id);
    const named = chats.filter((c) => c.named);
    if (kept.length === this.state.asks.length && same(named.map((c) => [c.id, c.name]), this.called.map((c) => [c.id, c.name]))) return;
    this.setAsks(kept.length === this.state.asks.length ? this.state.asks : kept, chats);
  }
  private startChat(): void {
    // One nothing was asked in is as new as it gets.
    if (this.state.asks.some((a) => chatOf(a) === this.state.chat) || this.called.some((c) => c.id === this.state.chat)) this.set({ chat: designId("h") });
  }
  private openChat(chat: string): void {
    this.set({ chat });
    void this.learn();
  }
  private removeChat(chat: string): Promise<boolean> {
    return this.tried(async () => {
      const chats = await designApi.removeChat(this.id, chat);
      this.dropped.add(chat);
      this.queue = this.queue.filter((a) => chatOf(a) !== chat);
      if (this.live && this.state.asks.some((a) => a.id === this.live!.id && chatOf(a) === chat)) (this.unfollow(), this.set({ shown: this.state.doc, work: null }));
      this.setAsks(this.state.asks.filter((a) => chatOf(a) !== chat), chats);
      if (this.state.chat === chat) this.set({ chat: this.state.chats[0]?.id ?? designId("h") });
      void this.next();
    });
  }

  // ── Taking one answer back ──

  /** What answers changed, for those not known here: read once. These, or the newest of the open chat. */
  private async learn(asks?: readonly string[]): Promise<void> {
    const want = this.state.asks.filter((a) => a.applied && (asks ? asks.includes(a.id) : chatOf(a) === this.state.chat) && !this.state.changes.has(a.id) && !this.looked.has(a.id)).slice(-20).map((a) => a.id);
    if (!want.length) return;
    for (const a of want) this.looked.add(a);
    const found = await designApi.changes(this.id, want).catch(() => null);
    if (this.closed) return;
    if (!found) for (const a of want) this.looked.delete(a);
    else if (Object.keys(found).length) this.set({ changes: new Map([...Object.entries(found), ...this.state.changes]) });
    // Said to be on the board a moment before what it changed is kept: a new one is asked after once more.
    const late = found ? want.filter((a) => !found[a] && !this.late.has(a) && Date.now() - (this.state.asks.find((x) => x.id === a)?.at ?? 0) < 3_600_000) : [];
    if (!late.length) return;
    for (const a of late) (this.late.add(a), this.looked.delete(a));
    setTimeout(() => void this.learn(late), LOOK_EVERY);
  }
  /** Worked out again only when something the answer changed is another object by now. */
  private said = new WeakMap<DesignChange, { on: unknown[]; can: boolean }>();
  private canUndo(ask: string): boolean {
    const c = this.state.changes.get(ask);
    if (!c) return false;
    const { doc } = this.state;
    const its = new Set([...c.from.frames, ...c.to.frames].map((f) => f.id));
    const on: unknown[] = [doc.name, doc.folder, doc.tokens, doc.notes, ...doc.frames.filter((f) => its.has(f.id))];
    const had = this.said.get(c);
    if (had && had.on.length === on.length && on.every((x, i) => x === had.on[i])) return had.can;
    const can = !!undone(doc, c);
    this.said.set(c, { on, can });
    return can;
  }

  // ── Pictures ──

  private async addPicture(file: Blob): Promise<string> {
    const small = await smallPicture(file);
    return (await call<{ id: string }>(at(this.id, "/picture"), post({ data: await read(small) }))).id;
  }
  private async addAsset(file: Blob): Promise<string> {
    return this.keepAsset(await read(await smallPicture(file)));
  }
  private async addMade(file: Blob, from: string, look: string): Promise<string> {
    return this.keepAsset(withOrigin(await read(file), from, look));
  }
  private async keepAsset(data: string): Promise<string> {
    const r = await call<{ id: string }>(at(this.id, "/asset"), post({ data }));
    this.set({ assets: { ...this.state.assets, [r.id]: data } });
    return `asset:${r.id}`;
  }

  // ── Asking ──

  /** What is only tried on (DesignEditor.preview). */
  private trying: ((doc: DesignDoc) => DesignDoc) | null = null;
  private overlay(kept: DesignDoc): DesignDoc {
    const tried = this.trying?.(kept) ?? kept;
    const doc = tried === kept ? kept : syncParts(kept, tried);
    const l = this.live;
    if (!l?.text) return this.at(null), doc;
    try {
      const answer = readAnswer(l.text, l.ids);
      const drawn = applyAnswer(doc, answer, { askId: l.id, partial: true, tall: l.tall });
      this.at(workAt(answer, drawn.doc, drawn));
      // Off to the side of what is there, a new frame would be drawn where nobody is looking: the board makes room for it, once, and
      // goes on making room as more comes unless it is moved meanwhile.
      if (drawn.frames.some((f) => !doc.frames.some((x) => x.id === f))) {
        const still = l.seen;
        l.seen = true;
        setTimeout(() => this.state.board?.fit("all", { still }), 0);
      }
      return drawn.doc;
    } catch {
      // Half of something can be something nobody thought of: the board keeps what it had until more has come.
      return doc;
    }
  }
  /** Where the tool is at work, for the board to mark. Told with the drawing it goes with, so it is only put down here. */
  private at(w: WorkAt | null): void {
    const was = this.state.work;
    if (was !== w && !(was && w && was.on === w.on && was.part === w.part)) this.state = { ...this.state, work: w };
  }
  private patchAsk(id: string, patch: Partial<DesignAsk>): void {
    this.setAsks(this.state.asks.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }
  /** What has come so far, on the board: at most every 80 ms, and further apart for an answer so long that drawing it takes longer. */
  private draw(): void {
    const l = this.live;
    if (!l || l.timer) return;
    l.timer = setTimeout(
      () => {
        if (this.live !== l) return;
        const from = performance.now();
        l.timer = undefined;
        this.patchAsk(l.id, { answer: l.text });
        this.set({ shown: this.overlay(this.state.doc) });
        this.gauge(l);
        l.cost = performance.now() - from;
      },
      Math.max(DRAW_EVERY, l.cost * 3),
    );
  }
  /** Asks the board how tall it drew the frames that are as tall as what is in them, one question at a time. */
  private gauge(l: Live): void {
    const ids = this.state.shown.frames.flatMap((f) => (f.h === null ? [f.id] : []));
    if (l.asked || !ids.length || !this.state.board) return;
    l.asked = true;
    void this.state.board.measure(ids).then((all) => all.forEach((m) => l.tall.set(m.id, m.h)), () => {}).finally(() => (l.asked = false));
  }
  private follow(id: string, text: string, streaming: boolean, sel = this.state.sel): void {
    this.unfollow();
    this.live = { id, text, ids: known(this.state.doc), streaming, cost: 0, sel, seen: false, tall: new Map() };
    this.gauge(this.live);
  }
  private unfollow(): void {
    clearTimeout(this.live?.timer);
    this.live = null;
  }

  private also = new Map<string, () => Promise<AskAlso>>();
  /** Taken at once, and drawn when its turn comes: one at a time, since each is told what the one before it left on the board. */
  private async ask(text: string, o: { tool: EngineTool; model?: string; account?: string; pictures?: string[]; also?: () => Promise<AskAlso> }): Promise<void> {
    const words = text.trim();
    if (!words || this.state.phase !== "ready") return;
    const { sel } = this.state;
    const mine: DesignAsk = { id: designId("q"), ...(this.state.chat === FIRST_CHAT ? {} : { chat: this.state.chat }), ...(o.pictures?.length ? { pictures: o.pictures } : {}), text: words, tool: o.tool, ...(o.model ? { model: o.model } : {}), ...(o.account ? { account: o.account } : {}), ...(sel.frame ? { frame: sel.frame } : {}), ...(sel.nodes[0] ? { node: sel.nodes[0] } : {}), status: "working", answer: "", at: Date.now() };
    this.own.add(mine.id);
    if (o.also) this.also.set(mine.id, o.also);
    this.queue.push(mine);
    this.setAsks([...this.state.asks, this.asking || this.live ? { ...mine, waiting: true } : mine]);
    void this.next();
  }
  private async next(): Promise<void> {
    const mine = this.queue[0];
    if (!mine || this.asking || this.live || this.closed) return;
    this.queue.shift();
    this.asking = true;
    this.patchAsk(mine.id, { waiting: false });
    const taken = await this.run(mine);
    this.asking = false;
    // Another window's is being drawn: this one goes back to the front, and the next look tries again.
    if (!taken) return void (this.queue.unshift(mine), this.patchAsk(mine.id, { waiting: true }));
    void this.next();
  }
  /** Asks, and stays with it to its end. False: the design's one turn is taken. */
  private async run(mine: DesignAsk): Promise<boolean> {
    const failed = (error: string) => (this.patchAsk(mine.id, { status: "failed", error }), true);
    // The tool is told what is on the board now, so that is what has to be saved.
    if (!(await this.save()) && (this.state.saved === "refused" || this.state.phase !== "ready")) return failed(this.state.why || "This design was deleted.");
    const also = await this.also.get(mine.id)?.().catch(() => undefined);
    if (this.halted.delete(mine.id)) return (this.own.delete(mine.id), this.patchAsk(mine.id, { status: "stopped" }), true);
    let id = mine.id;
    let ended = false;
    try {
      const res = await fetch(at(this.id, "/ask"), { ...post({ ...also, text: mine.text, chat: mine.chat, pictures: mine.pictures, tool: mine.tool, model: mine.model, account: mine.account, frame: mine.frame, node: mine.node }), credentials: "same-origin", headers: { "Content-Type": "application/json" } });
      if (res.status === 409) return false;
      this.also.delete(mine.id);
      if (!res.ok || !res.body) return failed(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That couldn't be asked. Try again.");
      for await (const m of lines(res.body)) {
        if (this.closed) return true;
        const a = m.ask as DesignAsk | undefined;
        if (m.t === "start" && a) {
          this.own.delete(id);
          // Its chat was deleted as it was on its way.
          if (this.dropped.has(chatOf(a))) return (void this.stopThere(a.id), true);
          this.setAsks(this.state.asks.filter((x) => x.id !== a.id).map((x) => (x.id === id ? a : x)));
          id = a.id;
          this.follow(id, "", true, { frame: mine.frame ?? null, nodes: mine.node ? [mine.node] : [] });
          if (this.halted.delete(mine.id)) void this.stopAsk(id);
        } else if (m.t === "text" && m.text && this.live?.id === id) {
          this.live.text += String(m.text);
          this.draw();
        } else if (m.t === "doing" && m.doing) {
          this.patchAsk(id, { doing: m.doing as AskDoing });
        } else if ((m.t === "done" || m.t === "failed") && a) {
          ended = true;
          this.land(a);
        }
      }
    } catch {
      if (this.closed || ended) return true;
      if (id === mine.id) return failed("Friday couldn't be reached. Try again.");
    }
    // The line dropped, not the work: the tool carries on where it runs, and the look every three seconds follows it from here.
    if (!ended && this.live?.id === id) ((this.live.streaming = false), this.lookSoon());
    return true;
  }

  /** An answer that has ended goes on the design as one step. What was whole before it was stopped or failed is kept: it can be undone. */
  private land(a: DesignAsk): void {
    if (this.dropped.has(chatOf(a))) return;
    const l = this.live?.id === a.id ? this.live : null;
    const before = this.state.doc;
    const may = l?.ids ?? known(before);
    if (l) this.unfollow();
    this.setAsks(this.state.asks.some((x) => x.id === a.id) ? this.state.asks.map((x) => (x.id === a.id ? a : x)) : [...this.state.asks, a]);
    if (!a.applied && !this.landed.has(a.id)) {
      this.landed.set(a.id, false);
      this.apply(a, before, may, l);
    }
    this.set({ shown: this.overlay(this.state.doc) });
    void this.tell();
  }
  private apply(a: DesignAsk, before: DesignDoc, may: Set<string>, l: Live | null): void {
    let r: ReturnType<typeof applyAnswer>;
    try {
      const answer = readAnswer(a.answer, may);
      r = applyAnswer(before, answer, { askId: a.id, ...(l ? { tall: l.tall } : {}) });
      // There already: put on before a reload that came before the server was told of it.
      if (r.frames.length && !answer.edits.length && answer.frames.every((f) => !f.replace) && r.frames.every((id) => before.frames.some((f) => f.id === id))) return;
    } catch {
      return say("Friday couldn't read what came back. Ask again.", { tone: "bad" });
    }
    if (r.doc === before) return;
    const fresh = r.frames.filter((id) => !before.frames.some((f) => f.id === id));
    // What it made is selected, unless something else has been picked since.
    const still = !l || same(this.state.sel, cleanSelection(before, l.sel));
    this.edit("what was asked", () => named(before, r.doc, fresh[0]), { anyway: true, ...(still && fresh[0] ? { select: { frame: fresh[0], nodes: [] } } : {}) });
    const change = changeOf(before, this.state.doc);
    if (change) this.set({ changes: new Map([...this.state.changes, [a.id, change]]) });
    if (fresh.length) setTimeout(() => this.state.board?.fit("all", { still: !!l?.seen }), 0);
  }
  /** Says which answers are on the board. Only once that is saved: said before, a design that couldn't be saved would have lost them. */
  private async tell(): Promise<void> {
    if (![...this.landed.values()].includes(false) || !(await this.save())) return;
    for (const [id, told] of this.landed) {
      if (told) continue;
      this.landed.set(id, true);
      // With what it changed: the server keeps the design as a version, and that change beside it.
      await call(at(this.id, `/ask/${id}/applied`), post({ change: this.state.changes.get(id) })).then(
        () => (this.patchAsk(id, { applied: true }), this.state.versions && void this.acts.loadVersions()),
        // Not heard: the next look says it again. One the server no longer has needs no telling.
        (e) => void (!(e instanceof NotOk && e.status === 404) && this.landed.set(id, false)),
      );
    }
  }
  /** One that ended with this window not the one that asked. Of two windows only the first to say so puts it on; the other gets it saved. */
  private async claim(a: DesignAsk): Promise<void> {
    if (this.landed.has(a.id)) return;
    this.landed.set(a.id, true);
    try {
      const { first } = await call<{ first: boolean }>(at(this.id, `/ask/${a.id}/applied`), post({}));
      if (this.closed) return;
      if (first) this.landed.delete(a.id);
      this.land({ ...a, applied: !first });
    } catch (e) {
      if (!(e instanceof NotOk && e.status === 404)) this.landed.delete(a.id);
    }
  }
  /** Asks as the server has them: one that ended while nobody was looking goes on now, and one still going is followed. */
  private catchUp(theirs: DesignAsk[]): void {
    const mine = new Map(this.state.asks.map((a) => [a.id, a]));
    const here = this.live?.streaming ? this.live.id : "";
    const all = [...theirs].sort((a, b) => a.at - b.at).map((a) => {
      const m = mine.get(a.id);
      const now = m && this.landed.get(a.id) !== undefined ? { ...a, applied: true } : a;
      return m && (a.id === here || same(m, now)) ? m : now;
    });
    const next = [...all, ...this.state.asks.filter((a) => this.own.has(a.id))];
    if (next.length !== this.state.asks.length || next.some((a, i) => a !== this.state.asks[i])) this.setAsks(next);
    for (const a of theirs) {
      if (a.id === here || this.landed.has(a.id)) continue;
      if (a.status === "working") {
        if (this.live && this.live.id !== a.id) continue;
        if (!this.live) this.follow(a.id, "", false);
        this.live!.text = a.answer;
        this.set({ shown: this.overlay(this.state.doc) });
      } else if (this.live?.id === a.id) {
        if (a.applied) this.land(a);
        // The window that asked is about to put it on itself: it has until the next look.
        else if (this.live.over) void this.claim(a);
        else ((this.live.over = true), (this.live.text = a.answer));
      } else if (a.status === "done" && !a.applied) void this.claim(a);
    }
    // Deleted from the list there, or cut off with nothing kept: nothing more will come of it.
    if (this.live && !this.live.streaming && !theirs.some((a) => a.id === this.live!.id)) (this.unfollow(), this.set({ shown: this.state.doc, work: null }));
  }
  private async stopAsk(id: string): Promise<void> {
    const waits = this.queue.findIndex((a) => a.id === id);
    if (waits >= 0) return void (this.queue.splice(waits, 1), this.patchAsk(id, { status: "stopped", waiting: false }));
    if (this.state.asks.find((a) => a.id === id)?.status !== "working") return;
    if (this.own.has(id)) return void this.halted.add(id);
    await this.stopThere(id);
  }
  private async stopThere(id: string): Promise<void> {
    try {
      await call(at(this.id, `/ask/${id}`), { method: "DELETE" });
      // Its own line says so when there is one; without it, the look does.
      if (!this.live?.streaming) void this.look();
    } catch (e) {
      say(e instanceof NotOk ? e.message : "Friday couldn't be reached, so it is still going.", { tone: "bad" });
    }
  }
}

/** A design nobody has named takes the name of the first thing drawn for it: "BookingCard" is "Booking card". */
export function named(before: DesignDoc, after: DesignDoc, first: string | undefined): DesignDoc {
  const said = before.name === UNNAMED && !before.frames.length && after.frames.find((f) => f.id === first)?.root.name;
  const words = said && said.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").replace(/ ([A-Z])(?=[a-z])/g, (m) => m.toLowerCase()).trim();
  return words ? { ...after, name: (words[0]!.toUpperCase() + words.slice(1)).slice(0, 120) } : after;
}
/** What the server calls a design made without a name (designs.ts). */
const UNNAMED = "Untitled";

/** A stream of JSON, a line at a time. A last line without its end is read too. */
export async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<{ t: string } & Record<string, unknown>> {
  const reader = body.getReader();
  const text = new TextDecoder();
  let rest = "";
  const one = (l: string) => {
    try {
      const v = JSON.parse(l) as { t: string };
      return v && typeof v === "object" ? [v as { t: string } & Record<string, unknown>] : [];
    } catch {
      return [];
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    rest += done ? text.decode() : text.decode(value, { stream: true });
    const parts = rest.split(/\r?\n/);
    rest = done ? "" : parts.pop()!;
    for (const p of parts) if (p.trim()) yield* one(p);
    if (done) return;
  }
}

/** Said once, in the app's own toast. */
export const say: DesignEditor["say"] = (text, o = {}) => {
  const action = o.action;
  void import("@/components/affect-pro/toaster").then(({ toast }) => (o.tone === "bad" ? toast.error : o.tone === "ok" ? toast.success : toast)(text, { toaster: "design", ...(action ? { action: { label: action.label, onClick: () => action.run() }, duration: 8000 } : {}) }));
};

// ── What React sees ──

/** The designs opened lately, kept while the app is open: coming back to one finds its history, and an answer being written goes on. */
const kept = new Map<string, DesignStore>();
const KEEP = 4;
export function designStore(identity: Identity, id: string): DesignStore {
  const was = kept.get(id);
  if (was && was.identity.id === identity.id && was.state.phase !== "gone") {
    kept.delete(id);
    kept.set(id, was);
    return was;
  }
  const s = new DesignStore(identity, id);
  kept.set(id, s);
  for (const [k, x] of kept) if (kept.size > KEEP && x !== s && x.idle) (x.close(), kept.delete(k));
  return s;
}
/** Deleted here: whatever is still on its way to it is let go. */
export function forgetDesign(id: string): void {
  kept.get(id)?.close();
  kept.delete(id);
}

/** One part of the store, for the page itself. */
export const useDesign = <T,>(s: DesignStore, pick: (x: DesignState) => T): T => useSyncExternalStore(s.subscribe, () => pick(s.state));

export function editorFor(s: DesignStore) {
  const read = new Set<(typeof READS)[number]>();
  const make = () => {
    const ed = { ...s.acts } as DesignEditor;
    for (const k of READS) Object.defineProperty(ed, k, { enumerable: true, get: () => (read.add(k), s.state[k]) });
    return ed;
  };
  let seen = s.state;
  let ed = make();
  return () => {
    if (s.state !== seen && [...read].some((k) => !Object.is(s.state[k], seen[k]))) ed = make();
    // Only what was read is compared, against when the editor was last handed out or last found to be the same.
    seen = s.state;
    return ed;
  };
}
/**
 * The editor a panel is handed. It reads the design as it is at that moment, in a handler too, and it is a new object, so the panel is
 * drawn again, only when something the panel has read has changed.
 */
export function useEditor(s: DesignStore): DesignEditor {
  const [of, setOf] = useState(() => ({ s, now: editorFor(s) }));
  let use = of;
  if (of.s !== s) setOf((use = { s, now: editorFor(s) }));
  return useSyncExternalStore(s.subscribe, use.now);
}

/**
 * The design for another project (or none), with that project's own colours and sizes. One of the last project's that something on
 * the board is still drawn with stays, unless the new one has its own by that name: without it the element would lose its colour.
 */
export function withProject(doc: DesignDoc, folder: string | undefined, tokens: DesignToken[]): DesignDoc {
  const has = new Set(tokens.map((t) => t.name));
  const was = new Map(doc.tokens.map((t) => [t.name, t]));
  const kept: DesignToken[] = [];
  const read = (text: string): void => {
    for (const [, name] of text.matchAll(/var\(\s*(--[\w-]+)/g)) {
      const t = was.get(name!);
      if (!t || has.has(name!)) continue;
      has.add(name!);
      if (!t.own) kept.push(t);
      read(t.value);
    }
  };
  read(JSON.stringify(doc.frames));
  // What was made here is the design's own, whichever project it is for.
  const own = doc.tokens.filter((t) => t.own);
  const mine = new Set(own.map((t) => t.name));
  const { folder: _was, ...rest } = doc;
  return { ...rest, ...(folder ? { folder } : {}), tokens: [...tokens.filter((t) => !mine.has(t.name)), ...kept, ...own] };
}
/** A design given another name without being open. Another window saving at the same moment is no reason to lose either. */
export async function renameDesign(id: string, name: string): Promise<void> {
  for (let tries = 0; ; tries++) {
    const { design } = await designApi.open(id);
    try {
      return void (await designApi.save(id, design.rev, { ...design, name }));
    } catch (e) {
      if (!(e instanceof NotOk) || e.status !== 409 || tries > 3) throw e;
    }
  }
}
/** What was open of a design that has been deleted, as a new one with its pictures. Its id. */
export async function keepCopy({ doc, assets }: Pick<DesignState, "doc" | "assets">): Promise<string> {
  const made = await designApi.make({ name: doc.name, ...(doc.folder ? { folder: doc.folder } : {}), frames: doc.frames, tokens: doc.tokens, ...(doc.page ? { page: doc.page } : {}) });
  const now = new Map<string, string>();
  for (const [, id] of JSON.stringify(doc.frames).matchAll(/asset:([a-z0-9]+)/g))
    if (assets[id!] && !now.has(id!)) now.set(id!, (await call<{ id: string }>(at(made.id, "/asset"), post({ data: assets[id!] }))).id);
  if (now.size) await designApi.save(made.id, made.rev, { ...made, frames: JSON.parse(JSON.stringify(made.frames).replace(/asset:([a-z0-9]+)/g, (all, id: string) => (now.has(id) ? `asset:${now.get(id)}` : all))) as DesignFrame[] });
  return made.id;
}
/** What went wrong, in words: the server's own, or that it wasn't reached. */
export const whyNot = (e: unknown): string => (e instanceof NotOk || (e instanceof Error && !/^(TypeError|AbortError|TimeoutError)$/.test(e.name)) ? (e as Error).message : "Friday couldn't be reached. Try again.");
