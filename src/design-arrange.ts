/**
 * Lining up, wrapping, sizing and turning what is selected. Plain functions from one design to the next (design-ops.ts), which answer
 * the same object when there is nothing to do. `at`: where the board measured each element (BoardHandle.measure), since only the board
 * knows how big something came out. `state`: the state being designed, for what a state can change.
 */
import { designId, framesOf, isTextNode, okAttr, parentOf, pathTo, textOf, VOID, walk, type DesignDoc, type DesignFrame, type DesignSelection, type DNode, type StateName } from "./design-model.js";
import { frameOf, group, move, nodeIn, patchStyle, replaceNode, sameNode, setAttr, setFrame, setStyle, styleValue, type Edge } from "./design-ops.js";

export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Its styles as they came out. */
  css?: Readonly<Record<string, string>>;
}
export type Spots = ReadonlyMap<string, Spot>;
type Patch = Record<string, string | null>;
interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const tidy = (n: number) => Math.round(n * 100) / 100;
const px = (n: number) => `${tidy(n)}px`;
const num = (v: string | undefined | null) => parseFloat(v ?? "") || 0;
const said = (n: DNode, prop: string, at: Spots): string => at.get(n.id)?.css?.[prop] ?? styleValue(n.style, prop) ?? "";
const isFree = (n: DNode, at: Spots) => /^(absolute|fixed)$/.test(said(n, "position", at));
const upOf = (doc: DesignDoc, id: string) => ((f) => (f ? parentOf(f.root, id) : null))(frameOf(doc, id));
/** Elements of a selection that can be moved: drawn somewhere, not locked, and in something. */
const nodesOf = (doc: DesignDoc, ids: readonly string[], at: Spots): DNode[] => ids.flatMap((id) => ((n) => (n && !n.locked && at.has(id) && upOf(doc, id) ? [n] : []))(nodeIn(doc, id)));
const framesIn = (doc: DesignDoc, sel: DesignSelection): DesignFrame[] => (sel.nodes.length ? [] : framesOf(sel).flatMap((id) => doc.frames.find((f) => f.id === id && !f.root.locked) ?? []));
const frameBox = (f: DesignFrame, at: Spots): Box => ((s) => ({ id: f.id, x: f.x, y: f.y, w: s?.w ?? f.w ?? 0, h: s?.h ?? f.h ?? 0 }))(at.get(f.id));
/** Its own box: what the board measures of something turned is the box around it. */
function own(n: DNode, at: Spots): Box {
  const s = at.get(n.id)!;
  const turned = s.css && (!/^(none|0deg|)$/.test(s.css.rotate ?? "") || !/^(none|)$/.test(s.css.transform ?? ""));
  const w = turned ? num(s.css!.width) || s.w : s.w;
  const h = turned ? num(s.css!.height) || s.h : s.h;
  return { id: n.id, x: s.x + (s.w - w) / 2, y: s.y + (s.h - h) / 2, w, h };
}
function around(boxes: readonly Box[]): Omit<Box, "id"> {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
/** Inside its border: where left and top are counted from. */
function within(n: DNode, at: Spots): Omit<Box, "id"> {
  const b = own(n, at);
  const [t, r, bt, l] = ["top", "right", "bottom", "left"].map((k) => num(said(n, `border-${k}-width`, at))) as [number, number, number, number];
  return { x: b.x + l, y: b.y + t, w: b.w - l - r, h: b.h - t - bt };
}

// ── Moving by a little ──

/**
 * An element placed by left and top moved along, as a change to its style; `at` is where it is, `dx` and `dy` how far. Whatever it is
 * held by is moved: its left, its right when only that is set, or a sum when it isn't in pixels.
 */
export function nudgePatch(style: Record<string, string>, at: { left: number; top: number }, dx: number, dy: number): Record<string, string> {
  const sum = (v: string | undefined, or: number, by: number): string => {
    if (v === undefined || v === "auto") return `${Math.round((or + by) * 100) / 100}px`;
    const px = /^(-?[\d.]+)(px)?$/.exec(v.trim());
    if (px && (px[2] || Number(px[1]) === 0)) return `${Math.round((Number(px[1]) + by) * 100) / 100}px`;
    const calc = /^calc\((.*) ([+-]) ([\d.]+)px\)$/.exec(v.trim());
    const rest = calc ? Number(`${calc[2]}${calc[3]}`) + by : by;
    const base = calc ? calc[1]! : v.trim();
    return rest ? `calc(${base} ${rest < 0 ? "-" : "+"} ${Math.abs(rest)}px)` : base;
  };
  const out: Record<string, string> = {};
  const go = (near: "left" | "top", far: "right" | "bottom", by: number) => {
    if (!by) return;
    // `inset` says all four, in one value or in four.
    const n = styleValue(style, near) ?? undefined;
    const f = styleValue(style, far) ?? undefined;
    if (n !== undefined || f === undefined) out[near] = sum(n, at[near], by);
    if (f !== undefined) out[far] = sum(f, 0, -by);
  };
  go("left", "right", dx);
  go("top", "bottom", dy);
  return out;
}
interface Shift {
  id: string;
  dx: number;
  dy: number;
}
/** Each moved by its own amount: an element by what it is held by, a frame over the ground. */
function shiftAll(doc: DesignDoc, by: readonly Shift[], at: Spots, state: StateName | null): DesignDoc {
  return by.reduce((d, { id, dx, dy }) => {
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return d;
    const f = d.frames.find((x) => x.id === id);
    if (f) return setFrame(d, id, { x: Math.round(f.x + dx), y: Math.round(f.y + dy) });
    const n = nodeIn(d, id)!;
    const css = at.get(id)?.css;
    return setStyle(d, [id], nudgePatch(state ? { ...n.style, ...n.states?.[state] } : n.style, { left: num(css?.left), top: num(css?.top) }, tidy(dx), tidy(dy)), state);
  }, doc);
}

/**
 * A place given to an element as it looks in a state, as what it is at rest and what the state then says of its own. A hover that lifts
 * it is still that far from how it rests; what the state says nothing of is the element's own.
 */
export function splitPlace(n: DNode | null, patch: Patch, state: StateName | null): { rest: Patch; own: Patch } {
  const said = state ? (n?.states?.[state] ?? {}) : {};
  const rest: Patch = {};
  const own: Patch = {};
  const length = (v: string | null) => ((m) => (m ? Number(m[1]) : null))(/^(-?[\d.]+)(?:px)?$/.exec(v?.trim() ?? ""));
  for (const [k, v] of Object.entries(patch)) {
    const was = styleValue(said, k);
    rest[k] = v;
    if (was === null) continue;
    own[k] = v;
    const [to, there, from] = [length(v), length(was), length(n && styleValue(n.style, k))];
    if (to !== null && there !== null && from !== null) rest[k] = px(from + to - there);
  }
  return { rest, own };
}
/** Puts an element where it was let go, as splitPlace says it. */
export function layAs(doc: DesignDoc, id: string, patch: Patch, state: StateName | null): DesignDoc {
  const { rest, own } = splitPlace(nodeIn(doc, id), patch, state);
  const next = setStyle(doc, [id], rest);
  return state && Object.keys(own).length ? setStyle(next, [id], own, state) : next;
}

// ── Lining up ──

type Flow = "row" | "column" | "grid" | "block";
function flowOf(n: DNode, at: Spots): Flow {
  const display = said(n, "display", at);
  if (display.includes("flex")) return said(n, "flex-direction", at).startsWith("column") ? "column" : "row";
  return display.includes("grid") ? "grid" : "block";
}
/** Lines up what is selected by an edge or its middle: with each other when there are several, else with what holds it. Frames too. */
export function align(doc: DesignDoc, sel: DesignSelection, to: Edge, at: Spots, state: StateName | null = null): DesignDoc {
  const across = to === "left" || to === "center" || to === "right";
  const [p, s] = across ? (["x", "w"] as const) : (["y", "h"] as const);
  const part = to === "left" || to === "top" ? 0 : to === "right" || to === "bottom" ? 1 : 0.5;
  const shifts = (boxes: readonly Box[], into: Omit<Box, "id">): Shift[] => boxes.map((b) => ((d) => ({ id: b.id, dx: across ? d : 0, dy: across ? 0 : d }))(into[p] + (into[s] - b[s]) * part - b[p]));
  const frames = framesIn(doc, sel).map((f) => frameBox(f, at));
  if (frames.length > 1) return shiftAll(doc, shifts(frames, around(frames)), at, state);
  const list = nodesOf(doc, sel.nodes, at);
  const free = list.filter((n) => isFree(n, at));
  const boxes = free.map((n) => ({ ...at.get(n.id)!, id: n.id }));
  let next = doc;
  if (free.length > 1) next = shiftAll(doc, shifts(boxes, around(boxes)), at, state);
  else if (free.length && list.length === 1) {
    const up = upOf(doc, free[0]!.id)!;
    if (at.has(up.id)) next = shiftAll(doc, shifts(boxes, within(up, at)), at, state);
  }
  // One the layout places is lined up in the layout's own terms, across it; along it, one alone is pushed to that end.
  for (const n of list) {
    if (free.includes(n)) continue;
    const up = upOf(doc, n.id)!;
    const flow = flowOf(up, at);
    const end = (["start", "center", "end"] as const)[part * 2]!;
    let patch: Patch = {};
    if (flow === "grid") patch = { [across ? "justify-self" : "align-self"]: end };
    else if (flow !== "block" && across === (flow === "column")) patch = { "align-self": part === 0.5 ? "center" : `flex-${end}` };
    else if (list.length === 1 && (flow !== "block" || across)) {
      if (flow === "block" && (/^inline/.test(said(n, "display", at)) || at.get(n.id)!.w >= within(up, at).w - num(said(up, "padding-left", at)) - num(said(up, "padding-right", at)) - 1)) continue;
      const [near, far] = across ? ["margin-left", "margin-right"] : ["margin-top", "margin-bottom"];
      const side = (k: string, on: boolean) => (on ? { [k]: "auto" } : styleValue(n.style, k) === "auto" ? { [k]: null } : {});
      patch = { ...side(near!, part > 0), ...side(far!, part === 0.5) };
    }
    next = setStyle(next, [n.id], patch, state);
  }
  return next;
}
/** The same space between each of three or more, along a row or a column, the first and the last staying where they are. */
export function distribute(doc: DesignDoc, sel: DesignSelection, axis: "row" | "column", at: Spots, state: StateName | null = null): DesignDoc {
  const [p, s] = axis === "row" ? (["x", "w"] as const) : (["y", "h"] as const);
  const list = boxesOf(doc, sel, at).sort((a, b) => a[p] + a[s] / 2 - b[p] - b[s] / 2);
  if (list.length < 3) return doc;
  const last = list.at(-1)!;
  const gap = (last[p] + last[s] - list[0]![p] - list.reduce((n, b) => n + b[s], 0)) / (list.length - 1);
  let to = list[0]![p];
  return shiftAll(doc, list.map((b) => {
    const d = to - b[p];
    to += b[s] + gap;
    return { id: b.id, dx: axis === "row" ? d : 0, dy: axis === "row" ? 0 : d };
  }), at, state);
}
/** What of a selection is placed by hand: frames, or elements the layout doesn't place. */
const boxesOf = (doc: DesignDoc, sel: DesignSelection, at: Spots): Box[] => (sel.nodes.length ? nodesOf(doc, sel.nodes, at).filter((n) => isFree(n, at)).map((n) => ({ ...at.get(n.id)!, id: n.id })) : framesIn(doc, sel).map((f) => frameBox(f, at)));
/** The one in the middle, or halfway between the two that are. */
const middling = (list: number[]) => {
  list.sort((a, b) => a - b);
  const half = list.length >> 1;
  return ((list[half] ?? 0) + (list[list.length % 2 ? half : half - 1] ?? 0)) / 2;
};
/** Boxes as the rows they lie in, each from the left: one belongs to the row its middle is level with. */
function rowsOf(boxes: readonly Box[]): Box[][] {
  const rows: Box[][] = [];
  for (const b of [...boxes].sort((a, c) => a.y - c.y || a.x - c.x)) {
    const row = rows.at(-1);
    if (row?.some((r) => Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y) >= Math.min(r.h, b.h) / 2) && !row.some((r) => Math.min(r.x + r.w, b.x + b.w) - Math.max(r.x, b.x) > Math.min(r.w, b.w) / 2)) row.push(b);
    else rows.push([b]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x));
}
/** Two or more placed by hand put in a row, a column or a grid with the same space between them: whichever they are nearest to already. */
export function tidyUp(doc: DesignDoc, sel: DesignSelection, at: Spots, state: StateName | null = null): DesignDoc {
  const list = boxesOf(doc, sel, at);
  if (list.length < 2) return doc;
  const all = around(list);
  const rows = rowsOf(list);
  const beside = rows.flatMap((r) => r.slice(1).map((b, i) => b.x - r[i]!.x - r[i]!.w));
  const under = rows.slice(1).map((r, i) => Math.min(...r.map((b) => b.y)) - Math.max(...rows[i]!.map((b) => b.y + b.h)));
  const dx = Math.max(0, Math.round(middling(beside)));
  const dy = Math.max(0, Math.round(middling(under))) || (rows.length > 1 ? dx : 0);
  const wide = Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => Math.max(...rows.map((r) => r[i]?.w ?? 0)));
  let y = all.y;
  const by: Shift[] = [];
  for (const r of rows) {
    let x = all.x;
    r.forEach((b, i) => {
      by.push({ id: b.id, dx: x - b.x, dy: y - b.y });
      x += (rows.length > 1 ? wide[i]! : b.w) + dx;
    });
    y += Math.max(...r.map((b) => b.h)) + dy;
  }
  return shiftAll(doc, by, at, state);
}
/** Frames in front of or behind the others: one place, or all the way. What is later is drawn over what is before it. */
export function orderFrames(doc: DesignDoc, ids: readonly string[], by: -1 | 1, end = false): DesignDoc {
  const on = new Set(ids);
  const go = doc.frames.filter((f) => on.has(f.id));
  if (!go.length) return doc;
  const stay = doc.frames.filter((f) => !on.has(f.id));
  let next = by > 0 ? [...stay, ...go] : [...go, ...stay];
  if (!end) {
    next = doc.frames.slice();
    const order = [...next.keys()];
    for (const i of by < 0 ? order : order.reverse()) {
      const other = next[i + by];
      if (on.has(next[i]!.id) && other && !on.has(other.id)) [next[i], next[i + by]] = [other, next[i]!];
    }
  }
  return next.every((f, i) => f === doc.frames[i]) ? doc : { ...doc, frames: next };
}

// ── In a box, and out of a layout ──

const LAYOUT = ["flex-direction", "flex-wrap", "align-items", "align-content", "justify-content", "justify-items", "place-items", "place-content", "gap", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "grid-template-areas", "grid-auto-flow", "grid-auto-rows", "grid-auto-columns"];
const nothing = (keys: readonly string[]): Patch => Object.fromEntries(keys.map((k) => [k, null]));
/** Those cleared first, then what is set: clearing one of a family after another of it was set would take that with it. */
const instead = (clear: readonly string[], set: Patch): Patch => ({ ...nothing(clear.filter((k) => !(k in set))), ...set });
const blank = (n: DNode) => n.tag === "#text" && !n.text?.trim();
/** Elements held where they were drawn, by left and top from `from`, at the size they came out. */
function pin(doc: DesignDoc, kids: readonly DNode[], from: { x: number; y: number }, at: Spots): DesignDoc {
  return kids.reduce((d, n) => {
    if (!at.has(n.id)) return d;
    const b = own(n, at);
    const words = isTextNode(n);
    const margins = ["top", "right", "bottom", "left"].map((k) => `margin-${k}`).filter((k) => num(said(n, k, at)) || styleValue(n.style, k) === "auto");
    return setStyle(d, [n.id], {
      ...nothing(["inset", "right", "bottom", "flex", "flex-grow", "flex-shrink", "flex-basis", "align-self", "justify-self", ...margins]),
      ...Object.fromEntries(margins.filter((k) => num(said(n, k, at))).map((k) => [k, "0"])),
      ...(/^inline$/.test(said(n, "display", at)) ? { display: "block" } : {}),
      position: "absolute",
      left: px(b.x - from.x),
      top: px(b.y - from.y),
      // Words are as high as they come out; a hair wider, so the last of them never goes over to a line of its own.
      width: px(words ? Math.ceil(b.w) : b.w),
      ...(words || n.tag === "img" ? {} : { height: px(b.h) }),
    });
  }, doc);
}
/** Which way things lie, and how far apart: for a box that is to lay out what was placed by hand. */
function layoutOf(boxes: readonly Box[]): { dir: "row" | "column"; gap: number; list: Box[]; middle: boolean } {
  const lie = (p: "x" | "y", s: "w" | "h") => {
    const list = [...boxes].sort((a, b) => a[p] - b[p]);
    const gaps = list.slice(1).map((b, i) => b[p] - list[i]![p] - list[i]![s]);
    return { list, gaps, clear: gaps.every((g) => g > -1), room: gaps.reduce((a, b) => a + b, 0) };
  };
  const across = lie("x", "w");
  const down = lie("y", "h");
  const row = boxes.length > 1 && across.clear && (!down.clear || across.room > down.room);
  const it = row ? across : down;
  const [p, s] = row ? (["y", "h"] as const) : (["x", "w"] as const);
  const near = (part: number) => Math.max(...boxes.map((b) => b[p] + b[s] * part)) - Math.min(...boxes.map((b) => b[p] + b[s] * part));
  return { dir: row ? "row" : "column", gap: Math.max(0, Math.round(middling(it.gaps.slice()))), list: it.list, middle: near(0.5) < 2 && near(0) >= 2 };
}
const layStyle = (l: ReturnType<typeof layoutOf>): Patch => ({ display: "flex", "flex-direction": l.dir, gap: l.gap ? px(l.gap) : null, "align-items": l.middle ? "center" : "flex-start" });
const LOOSE: Patch = nothing(["position", "inset", "left", "top", "right", "bottom"]);
/** Elements the design placed by hand, laid out by what they are in: in the order they lie. */
function layIn(doc: DesignDoc, into: string, kids: readonly DNode[], l: ReturnType<typeof layoutOf>): DesignDoc {
  let next = setStyle(doc, kids.map((n) => n.id), LOOSE);
  for (const b of l.list) next = move(next, [b.id], into, nodeIn(next, into)!.children.length);
  return next;
}
/** What is selected in a box around it that lays nothing out ("frame") or that lays it out ("flex"). A frame lays out what is in it. id: the box. */
export function wrap(doc: DesignDoc, sel: DesignSelection, how: "frame" | "flex", at: Spots): { doc: DesignDoc; id: string | null } {
  const none = { doc, id: null };
  if (!sel.nodes.length) {
    const f = framesOf(sel).length === 1 ? doc.frames.find((x) => x.id === sel.frame) : undefined;
    if (!f || how === "frame" || /flex/.test(said(f.root, "display", at)) || isTextNode(f.root) || f.root.tag === "svg") return none;
    const kids = f.root.children.filter((n) => at.has(n.id) && isFree(n, at));
    const rest = f.root.children.filter((n) => !blank(n) && !n.hidden && !kids.includes(n));
    if (!kids.length || rest.length) return { doc: setStyle(doc, [f.root.id], { display: "flex", "flex-direction": styleValue(f.root.style, "flex-direction") ?? "column" }), id: f.root.id };
    const boxes = kids.map((n) => own(n, at));
    const l = layoutOf(boxes);
    const u = around(boxes);
    const room = within(f.root, at);
    const [left, top] = [Math.max(0, Math.round(u.x - room.x)), Math.max(0, Math.round(u.y - room.y))];
    return { doc: layIn(setStyle(doc, [f.root.id], { ...layStyle(l), padding: `${top}px ${left}px` }), f.root.id, kids, l), id: f.root.id };
  }
  const list = nodesOf(doc, sel.nodes, at);
  const made = list.length === new Set(sel.nodes).size ? group(doc, sel.nodes) : { doc, id: null };
  if (!made.id) return none;
  const drawing = pathTo(frameOf(doc, list[0]!.id)!.root, list[0]!.id).slice(0, -1).some((n) => n.tag === "svg");
  if (drawing) return how === "frame" ? made : none;
  const boxes = list.map((n) => own(n, at));
  const u = around(boxes);
  const free = list.every((n) => isFree(n, at));
  if (!free) {
    if (how === "flex") return made;
    const flex = !/block/.test(flowOf(upOf(doc, list[0]!.id)!, at));
    return { doc: pin(setStyle(made.doc, [made.id], { ...nothing(LAYOUT), display: null, flex: null, position: "relative", width: px(u.w), height: px(u.h), ...(flex ? { "flex-shrink": "0" } : {}) }), list, u, at), id: made.id };
  }
  // Where left and top of 0 would put them: what they count from need not be the box they are in.
  const first = at.get(list[0]!.id)!;
  const b0 = boxes[0]!;
  const zero = { x: b0.x - num(first.css?.left) - num(first.css?.["margin-left"]), y: b0.y - num(first.css?.top) - num(first.css?.["margin-top"]) };
  const place: Patch = { flex: null, position: "absolute", left: px(u.x - zero.x), top: px(u.y - zero.y) };
  if (how === "frame") return { doc: pin(setStyle(made.doc, [made.id], instead(LAYOUT, { ...place, display: null, width: px(u.w), height: px(u.h) })), list, u, at), id: made.id };
  const l = layoutOf(boxes);
  return { doc: layIn(setStyle(made.doc, [made.id], instead(LAYOUT, { ...place, width: null, height: null, ...layStyle(l) })), made.id, list, l), id: made.id };
}
/** A box that lays things out no longer does: what is in it stays where it was drawn. */
export function unflex(doc: DesignDoc, id: string, at: Spots): DesignDoc {
  const n = nodeIn(doc, id);
  if (!n || !at.has(id) || !/flex|grid/.test(said(n, "display", at))) return doc;
  const kids = n.children.filter((c) => c.tag !== "#text" && at.has(c.id) && !isFree(c, at));
  // Words among them can't be held in place.
  if (kids.length && n.children.some((c) => c.tag === "#text" && !blank(c))) return doc;
  const b = own(n, at);
  const f = doc.frames.find((x) => x.root === n);
  const inline = said(n, "display", at).startsWith("inline");
  const box = setStyle(doc, [id], {
    ...nothing(LAYOUT),
    display: inline ? "inline-block" : null,
    ...(kids.length && !/^(absolute|fixed|relative|sticky)$/.test(said(n, "position", at)) ? { position: "relative" } : {}),
    // With nothing in it that takes up room it would close up.
    ...(kids.length && !(f ? f.w !== null : styleValue(n.style, "width")) ? { width: px(b.w) } : {}),
    ...(kids.length && !(f ? f.h !== null : styleValue(n.style, "height")) ? { height: px(b.h) } : {}),
  });
  return pin(box, kids, within(n, at), at);
}

// ── Sizes ──

/** The change that makes an element this wide or high, whatever it was sized by before. */
function sizePatch(n: DNode, up: DNode, to: { w?: number; h?: number }, at: Spots): Patch {
  const flow = isFree(n, at) ? "block" : flowOf(up, at);
  const main = flow === "row" ? to.w !== undefined : flow === "column" && to.h !== undefined;
  const grows = main && ["flex", "flex-grow", "flex-basis"].some((k) => k in n.style);
  return {
    ...(to.w === undefined ? {} : { width: px(Math.max(1, to.w)) }),
    ...(to.h === undefined ? {} : { height: px(Math.max(1, to.h)) }),
    ...(said(n, "display", at) === "inline" && !VOID.has(n.tag) && n.tag !== "svg" ? { display: "inline-block" } : {}),
    ...(grows ? { "flex-grow": null, "flex-shrink": null, "flex-basis": null, flex: "none" } : main ? { "flex-shrink": "0" } : {}),
  };
}
/** Makes what is selected bigger or smaller by this much each way. */
export function resizeBy(doc: DesignDoc, sel: DesignSelection, dw: number, dh: number, at: Spots, state: StateName | null = null): DesignDoc {
  const frames = framesIn(doc, sel);
  if (frames.length) return frames.reduce((d, f) => ((b) => setFrame(d, f.id, { ...(dw ? { w: Math.max(1, Math.round(b.w) + dw) } : {}), ...(dh ? { h: Math.max(1, Math.round(b.h) + dh) } : {}) }))(frameBox(f, at)), doc);
  return nodesOf(doc, sel.nodes, at).reduce((d, n) => ((b) => setStyle(d, [n.id], sizePatch(n, upOf(doc, n.id)!, { ...(dw ? { w: b.w + dw } : {}), ...(dh ? { h: b.h + dh } : {}) }, at), state))(own(n, at)), doc);
}
/** As big as what is in it, or as big as there is room for: both ways, or one. */
export function sizeTo(doc: DesignDoc, ids: readonly string[], how: "fit" | "fill", axis: "both" | "width" | "height" = "both", state: StateName | null = null): DesignDoc {
  const sides = axis === "both" ? (["width", "height"] as const) : [axis];
  const NONE: Spots = new Map();
  return ids.reduce((d, id) => {
    const f = d.frames.find((x) => x.id === id || x.root.id === id);
    if (f) return how === "fit" ? setFrame(d, f.id, Object.fromEntries(sides.map((s) => [s === "width" ? "w" : "h", null]))) : d;
    const n = nodeIn(d, id);
    const up = n && upOf(d, id);
    if (!n || !up || n.tag === "#text" || (how === "fit" && n.tag === "svg")) return d;
    const free = isFree(n, NONE);
    const flow = free ? "block" : flowOf(up, NONE);
    const picture = /^(img|video|canvas)$/.test(n.tag);
    let patch: Patch = {};
    for (const s of sides) {
      const main = flow === (s === "width" ? "row" : "column");
      const least = `min-${s}`;
      const grown = main && ["flex", "flex-grow"].some((k) => k in n.style);
      const undo: Patch = { ...(grown ? { "flex-grow": null, "flex-shrink": null, "flex-basis": null, flex: null, ...(n.style[least] === "0" ? { [least]: null } : {}) } : {}), ...(!main && n.style["align-self"] === "stretch" ? { "align-self": null } : {}) };
      if (how === "fit") patch = { ...patch, ...undo, [s]: picture ? null : "fit-content" };
      // A row's children share its width by growing; without a least width of 0 a long word would push past the edge.
      else if (main) patch = { ...patch, [s]: null, "flex-grow": "1", "flex-shrink": "1", "flex-basis": "0%", ...(s === "width" && !n.style[least] ? { [least]: "0" } : {}) };
      else patch = { ...patch, ...undo, [s]: "100%", ...(free ? (s === "width" ? { left: "0px", right: null } : { top: "0px", bottom: null }) : {}) };
    }
    return setStyle(d, [id], patch, state);
  }, doc);
}

// ── Letters ──

export type LetterKey = "bold" | "italic" | "underline" | "strike" | "textBigger" | "textSmaller" | "textBolder" | "textLighter" | "textLeft" | "textCenter" | "textRight";
/** A key for how words look, on whole elements. One that turns something on turns it off when all of them have it. */
export function letters(doc: DesignDoc, ids: readonly string[], key: LetterKey, at: Spots, state: StateName | null = null): DesignDoc {
  const list = ids.flatMap((id) => (at.get(id)?.css ? (nodeIn(doc, id) ?? []) : [])).filter((n) => n.tag !== "svg" && !VOID.has(n.tag));
  if (!list.length) return doc;
  const css = (n: DNode) => at.get(n.id)!.css!;
  const weight = (n: DNode) => num(css(n)["font-weight"]) || 400;
  const each = (patch: (n: DNode) => Patch) => list.reduce((d, n) => setStyle(d, [n.id], patch(n), state), doc);
  const line = (name: string) => {
    const has = (n: DNode) => (css(n)["text-decoration-line"] ?? "").split(" ").filter((x) => x && x !== "none");
    const on = list.every((n) => has(n).includes(name));
    return each((n) => ({ "text-decoration-line": [...has(n).filter((x) => x !== name), ...(on ? [] : [name])].join(" ") || "none" }));
  };
  switch (key) {
    case "bold": {
      const on = list.every((n) => weight(n) >= 600);
      return each(() => ({ "font-weight": on ? "400" : "700" }));
    }
    case "italic": {
      const on = list.every((n) => /italic|oblique/.test(css(n)["font-style"] ?? ""));
      return each(() => ({ "font-style": on ? "normal" : "italic" }));
    }
    case "underline":
      return line("underline");
    case "strike":
      return line("line-through");
    case "textBigger":
    case "textSmaller":
      return each((n) => ({ "font-size": px(Math.max(1, Math.round(num(css(n)["font-size"]) || 16) + (key === "textBigger" ? 1 : -1))) }));
    case "textBolder":
    case "textLighter":
      return each((n) => ({ "font-weight": String(Math.min(900, Math.max(100, key === "textBolder" ? (Math.floor(weight(n) / 100) + 1) * 100 : (Math.ceil(weight(n) / 100) - 1) * 100))) }));
    default:
      return each(() => ({ "text-align": key === "textLeft" ? "left" : key === "textCenter" ? "center" : "right" }));
  }
}

// ── Words with parts of their own ──

/** A piece of text itself. */
const isText = (n: DNode) => n.tag === "#text";
/** Tags that stand in a line of words: what can be typed among, and what a part of a line is given. */
const INLINE = /^(a|b|strong|i|em|u|s|del|ins|span|small|mark|code|sub|sup|br)$/;
const LOOKS = ["font-weight", "font-style", "text-decoration-line"];
/** Words and what is among them, as they were left after typing. `d`: the element it was, `style`: what of its letters changed. */
export type Rich = string | { d?: string; tag?: string; href?: string; style?: Patch; kids: Rich[] };

/** An element's words, with its bold, slanted and linked parts, put in place of what it holds. What is still there keeps its id. */
export function setRich(doc: DesignDoc, id: string, kids: readonly Rich[]): DesignDoc {
  const node = nodeIn(doc, id);
  if (!node || isText(node) || VOID.has(node.tag)) return doc;
  const had = new Map<string, DNode>();
  const texts: string[] = [];
  walk(node, (n) => void (n !== node && (isText(n) ? texts.push(n.id) : had.set(n.id, n))));
  const used = new Set<string>();
  const letters = (text: string): DNode => ({ id: texts.shift() ?? designId("t"), tag: "#text", text, attrs: {}, style: {}, children: [] });
  const list = (all: readonly Rich[], deep: number): DNode[] => {
    const out: DNode[] = [];
    let line = "";
    const flush = () => line && (out.push(letters(line)), (line = ""));
    for (const k of all) {
      if (typeof k === "string") {
        line += k.replace(/\r\n?/g, "\n");
        continue;
      }
      const was = k.d ? had.get(k.d) : undefined;
      const tag = k.tag && INLINE.test(k.tag) ? k.tag : (was?.tag ?? "span");
      const look = patchStyle(was?.style ?? {}, Object.fromEntries(Object.entries(k.style ?? {}).filter(([p]) => LOOKS.includes(p))));
      const attrs = k.href !== undefined && tag === "a" && okAttr("href", k.href) ? { ...was?.attrs, href: k.href } : (was?.attrs ?? {});
      flush();
      const inner = deep < 20 ? list(k.kids, deep + 1) : [];
      if (!inner.length && tag !== "br") continue;
      if (tag === "span" && !was && !Object.keys(look).length) {
        out.push(...inner);
        continue;
      }
      // Two parts beside each other that were made the same way are one.
      const last = out.at(-1);
      if (last && !was && !had.has(last.id) && last.tag === tag && JSON.stringify([last.style, last.attrs]) === JSON.stringify([look, attrs])) out[out.length - 1] = { ...last, children: joined([...last.children, ...inner]) };
      else out.push(was ? { ...was, id: used.has(was.id) ? designId("n") : was.id, tag, style: look, attrs, children: tag === "br" ? [] : inner } : { id: designId("n"), tag, attrs, style: look, children: tag === "br" ? [] : inner });
      if (was) used.add(was.id);
    }
    flush();
    return joined(out);
  };
  const children = list(kids, 0);
  const next = { ...node, children };
  const ws = node.style["white-space"] ?? "";
  if (textOf(next).includes("\n") && !/^(pre|break-spaces)/.test(ws) && node.tag !== "pre") next.style = patchStyle(node.style, { "white-space": ws === "nowrap" ? "pre" : "pre-wrap" });
  return sameNode(node, next) ? doc : replaceNode(doc, id, next);
}
/** Pieces of text that came to stand beside each other are one. */
const joined = (all: DNode[]): DNode[] =>
  all.reduce<DNode[]>((out, n) => {
    const last = out.at(-1);
    if (last && isText(last) && isText(n)) out[out.length - 1] = { ...last, text: (last.text ?? "") + (n.text ?? "") };
    else out.push(n);
    return out;
  }, []);

/** Where the element is a link to, or all of it is; "" when it isn't one. */
export function linkOf(n: DNode): string {
  const a = n.tag === "a" ? n : n.children.length === 1 && n.children[0]!.tag === "a" ? n.children[0]! : null;
  return a?.attrs.href ?? "";
}
/** Whether all of an element's words can be a link. */
export const canLink = (n: DNode): boolean => n.tag === "a" || (!isText(n) && !VOID.has(n.tag) && !/^(button|svg|textarea|select)$/.test(n.tag) && n.children.length > 0 && n.children.every(function inLine(c): boolean { return isText(c) || (INLINE.test(c.tag) && c.children.every(inLine)); }) && n.children.some((c) => textOf(c).trim() !== ""));
/** Each made a link to an address, or none with an empty one. An address with no scheme that looks like a site's is one. */
export function setLink(doc: DesignDoc, ids: readonly string[], address: string): DesignDoc {
  const to = asLink(address);
  if (to && !okAttr("href", to)) return doc;
  return ids.reduce((d, id) => {
    const n = nodeIn(d, id);
    if (!n || !canLink(n)) return d;
    const a = n.tag === "a" ? n : n.children.length === 1 && n.children[0]!.tag === "a" ? n.children[0]! : null;
    if (a) return to || a === n ? setAttr(d, a.id, "href", to || null) : replaceNode(d, n.id, { ...n, children: a.children });
    // A link in a link is none: those in it go, their words stay.
    const bare = (all: DNode[]): DNode[] => joined(all.flatMap((c) => (c.tag === "a" ? bare(c.children) : [{ ...c, children: bare(c.children) }])));
    return to ? replaceNode(d, n.id, { ...n, children: [{ id: designId("n"), tag: "a", attrs: { href: to }, style: {}, children: bare(n.children) }] }) : d;
  }, doc);
}
export const asLink = (address: string): string => ((to) => (/^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(to) ? `https://${to}` : /^[^\s@/]+@[\w-]+(\.[\w-]+)+$/.test(to) ? `mailto:${to}` : to))(address.trim());

/**
 * A picture cut to a window: in a box of its own that hides what is outside, as pages do it, so it shows the same in every browser.
 * `pic` is in parts of the window, so the box pulled larger later takes the picture with it. One that is in such a box already
 * only moves in it. Answers with what to select.
 */
export function cropTo(doc: DesignDoc, id: string, box: Patch, pic: { x: number; y: number; w: number; h: number }): { doc: DesignDoc; id: string } {
  const n = nodeIn(doc, id);
  if (!n) return { doc, id };
  const part = (v: number) => `${tidy(v * 100)}%`;
  const lies: Patch = { position: "absolute", left: part(pic.x), top: part(pic.y), width: part(pic.w), height: part(pic.h), "max-width": "none" };
  if (n.tag !== "img") return { doc: setStyle(setStyle(doc, [id], box), [n.children[0]?.id ?? ""], lies), id };
  // Everything that was the picture's own look and place is now the box's.
  const { attrs, children, tag, ...own } = n;
  const at = own.style.position;
  const style = patchStyle(own.style, { "object-fit": null, "object-position": null, padding: null, ...box, overflow: "hidden", ...(at && at !== "static" ? {} : { position: "relative" }) });
  const inner: DNode = { id, tag, attrs, children, style: patchStyle({}, lies) };
  const outer: DNode = { ...own, id: designId("n"), tag: "div", attrs: {}, style, name: own.name ?? "Picture", children: [inner] };
  return { doc: replaceNode(doc, id, outer), id: outer.id };
}
