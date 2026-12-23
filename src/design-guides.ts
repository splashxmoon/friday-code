/**
 * What helps lay a frame out and is never part of it: its guides (columns, rows, a grid), the lines pulled out of the rulers, and the
 * colour of the page the frames lie on. Kept with the design, so they are saved, undone and copied, and drawn only over the board: no
 * code, picture or export has any of it.
 */
import type { DesignDoc, DesignFrame } from "./design-model.js";

export const GUIDE_KINDS = ["columns", "rows", "grid"] as const;
export type GuideKind = (typeof GUIDE_KINDS)[number];
/** Stretch: they share the room between them. The others keep their width, against the start, the middle or the end. */
export const GUIDE_FITS = ["stretch", "start", "center", "end"] as const;
export type GuideFit = (typeof GUIDE_FITS)[number];
export interface DesignGuide {
  kind: GuideKind;
  /** null: as many as fit. */
  count: number | null;
  /** A grid's square; how wide a column is, or the least it may be when as many as fit are stretched. */
  size: number;
  fit: GuideFit;
  /** Kept clear at the frame's edge: both edges when stretched. */
  edge: number;
  gap: number;
  color: string;
  /** How much of the colour shows, in percent. */
  show: number;
  off?: true;
}
/** Where lines pulled out of the rulers stand: `x` those that run down, `y` those that run across. */
export interface PulledLines {
  x: number[];
  y: number[];
}
export interface DesignPage {
  /** Behind the frames, on the board alone. */
  color?: string;
  /** Lines let go outside every frame. */
  lines?: PulledLines;
}
const MAX_GUIDES = 20;
const MAX_LINES = 60;
const PINK = "#e5489b";
export const newGuide = (kind: GuideKind, more: Partial<DesignGuide> = {}): DesignGuide => ({ kind, count: kind === "grid" ? null : 4, size: kind === "grid" ? 8 : 80, fit: "stretch", edge: kind === "columns" ? 24 : 0, gap: 16, color: PINK, show: 10, ...more });

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const tidy = (n: number) => Math.round(n * 100) / 100;
const within = (v: unknown, lo: number, hi: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? tidy(Math.min(hi, Math.max(lo, v))) : or);
const one = <T extends string>(v: unknown, of: readonly T[], or: T): T => ((of as readonly unknown[]).includes(v) ? (v as T) : or);
const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
export function cleanGuides(v: unknown): DesignGuide[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.slice(0, MAX_GUIDES).flatMap((g): DesignGuide[] => {
    if (!obj(g) || !(GUIDE_KINDS as readonly unknown[]).includes(g.kind)) return [];
    const n = newGuide(g.kind as GuideKind);
    return [{ kind: n.kind, count: typeof g.count === "number" ? Math.round(within(g.count, 1, 200, 4)) : null, size: within(g.size, 1, 4000, n.size), fit: one(g.fit, GUIDE_FITS, "stretch"), edge: within(g.edge, 0, 4000, 0), gap: within(g.gap, 0, 2000, 0), color: typeof g.color === "string" && HEX.test(g.color) ? g.color.slice(0, 7).toLowerCase() : PINK, show: within(g.show, 1, 100, 10), ...(g.off === true ? { off: true as const } : {}) }];
  });
  return out.length ? out : undefined;
}
export function cleanLines(v: unknown): PulledLines | undefined {
  if (!obj(v)) return undefined;
  const list = (l: unknown) => (Array.isArray(l) ? [...new Set(l.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e6).map(tidy))].slice(0, MAX_LINES).sort((a, b) => a - b) : []);
  const out = { x: list(v.x), y: list(v.y) };
  return out.x.length || out.y.length ? out : undefined;
}
export function cleanPage(v: unknown): DesignPage | undefined {
  if (!obj(v)) return undefined;
  const color = typeof v.color === "string" && HEX.test(v.color) ? v.color.slice(0, 7).toLowerCase() : undefined;
  const lines = cleanLines(v.lines);
  return color || lines ? { ...(color ? { color } : {}), ...(lines ? { lines } : {}) } : undefined;
}
/** The part of a frame that is this, to go into another: a copy, a frame made again, what was sent to be saved. */
export function guidesOf(f: { guides?: unknown; lines?: unknown }): Pick<DesignFrame, "guides" | "lines"> {
  const [guides, lines] = [cleanGuides(f.guides), cleanLines(f.lines)];
  return { ...(guides ? { guides } : {}), ...(lines ? { lines } : {}) };
}
export const pageOf = (d: { page?: unknown }): Pick<DesignDoc, "page"> => ((page) => (page ? { page } : {}))(cleanPage(d.page));

// ── Changing them ──

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const sameGuides = (a: DesignFrame, b: DesignFrame): boolean => (a.guides === b.guides || same(a.guides, b.guides)) && (a.lines === b.lines || same(a.lines, b.lines));
const put = <T extends object, K extends keyof T>(o: T, key: K, v: T[K] | undefined): T => {
  const { [key]: _, ...rest } = o;
  return (v === undefined ? rest : { ...rest, [key]: v }) as T;
};
const frame = (doc: DesignDoc, id: string, fn: (f: DesignFrame) => DesignFrame): DesignDoc => {
  const at = doc.frames.findIndex((f) => f.id === id);
  const next = at < 0 ? null : fn(doc.frames[at]!);
  return !next || next === doc.frames[at] ? doc : { ...doc, frames: doc.frames.map((f, i) => (i === at ? next : f)) };
};
export const setGuides = (doc: DesignDoc, id: string, fn: (now: DesignGuide[]) => DesignGuide[]): DesignDoc =>
  frame(doc, id, (f) => ((guides) => (same(guides, f.guides) ? f : put(f, "guides", guides)))(cleanGuides(fn(f.guides ?? []))));
/** On a frame, or with null on the page around them. */
export function setLines(doc: DesignDoc, id: string | null, fn: (now: PulledLines) => PulledLines): DesignDoc {
  const next = (was: PulledLines | undefined) => ((l) => (same(l, was) ? was : l))(cleanLines(fn(was ?? { x: [], y: [] })));
  if (id !== null) return frame(doc, id, (f) => ((l) => (l === f.lines ? f : put(f, "lines", l)))(next(f.lines)));
  return setPage(doc, { lines: next(doc.page?.lines) });
}
/** Each named part of it set, or with undefined taken off. */
export function setPage(doc: DesignDoc, patch: { color?: string | undefined; lines?: PulledLines | undefined }): DesignDoc {
  const page = cleanPage({ ...doc.page, ...patch });
  return same(page, doc.page) ? doc : put(doc, "page", page);
}
/** One frame by both sides: a guide is no reason to keep two copies of a frame, so what only one changed is theirs and the rest mine. */
export function mergedGuides(b: DesignFrame | undefined, m: DesignFrame, t: DesignFrame): Pick<DesignFrame, "guides" | "lines"> {
  const three = <T>(was: T, mine: T, theirs: T): T => (b && same(was, mine) ? theirs : mine);
  const [guides, lines] = [three(b?.guides, m.guides, t.guides), three(b?.lines, m.lines, t.lines)];
  return { ...(guides ? { guides } : {}), ...(lines ? { lines } : {}) };
}
export const mergedPage = (b: DesignDoc, m: DesignDoc, t: DesignDoc): Pick<DesignDoc, "page"> => ((page) => (page ? { page } : {}))(same(b.page, m.page) ? t.page : m.page);

// ── Where they fall ──

/**
 * Where each column or row begins and how wide it is, in a frame with this much room that way. The board's frame has this as text
 * (board-script.ts), so it uses nothing from outside itself.
 */
export function bandsOf(g: DesignGuide, room: number): [at: number, wide: number][] {
  const spread = g.fit === "stretch";
  const clear = g.fit === "center" ? 0 : g.edge * (spread ? 2 : 1);
  const n = Math.min(400, g.count ?? Math.floor((room - clear + g.gap) / (g.size + g.gap)));
  const wide = spread ? (room - clear - g.gap * (n - 1)) / n : g.size;
  if (!(n >= 1) || !(wide > 0)) return [];
  const all = n * wide + g.gap * (n - 1);
  const from = g.fit === "end" ? room - g.edge - all : g.fit === "center" ? (room - all) / 2 : g.edge;
  return Array.from({ length: n }, (_, i) => [from + i * (wide + g.gap), wide]);
}

// ── Ready-made ones, and one frame's put on another ──

export const READY_GUIDES: readonly { label: string; guide: () => DesignGuide }[] = [
  { label: "12 columns", guide: () => newGuide("columns", { count: 12, edge: 24, gap: 24 }) },
  { label: "8 pt grid", guide: () => newGuide("grid", { size: 8 }) },
  { label: "Phone, 4 columns", guide: () => newGuide("columns", { count: 4, edge: 16, gap: 16 }) },
];
/** What a frame shows of one in its row. */
export const guideSays = (g: DesignGuide): string =>
  g.kind === "grid" ? `${g.size} pt squares`
  : g.count === null ? `As many as fit, ${g.size} ${g.kind === "rows" ? "high" : "wide"}`
  : g.count === 1 ? `1 ${g.kind === "rows" ? "row" : "column"}`
  : `${g.count} ${g.kind}`;
/** One frame's guides added to others, save those they have already. */
export const copyGuides = (doc: DesignDoc, from: string, to: readonly string[]): DesignDoc => {
  const mine = doc.frames.find((f) => f.id === from)?.guides ?? [];
  return to.reduce((d, id) => (id === from ? d : setGuides(d, id, (now) => [...now, ...mine.filter((g) => !now.some((x) => same(x, g)))])), doc);
};
/** What a new line goes in at: the middle, or a little on from one that is there. */
export function freshLine(now: readonly number[], room: number): number {
  let at = Math.round(room / 2);
  while (now.includes(at)) at += 16;
  return at;
}
