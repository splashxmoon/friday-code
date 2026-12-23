/**
 * What the board's keys and menus do to what is selected, as the design after it: for Board.tsx to make one edit of. `at` is where the
 * board measured things (design-arrange.ts); `needs` is what it should measure first. Nothing in this file knows the screen.
 */
import { framesOf, parentOf, walk, type DesignDoc, type DesignSelection, type DNode, type StateName } from "../../design-model.js";
import { align, distribute, letters, orderFrames, resizeBy, sizeTo, tidyUp, unflex, wrap, type LetterKey, type Spots } from "../../design-arrange.js";
import { frameOf, nodeIn, setFlags, shift, toEnd, type Edge } from "../../design-ops.js";
import type { BoardCommand } from "./commands.js";

export interface HandEdit {
  label: string;
  doc: DesignDoc;
  select?: DesignSelection;
  /** Pressed again within a second it is the same step. */
  merge?: string;
}

const EDGES: Partial<Record<BoardCommand, Edge>> = { alignTop: "top", alignLeft: "left", alignBottom: "bottom", alignRight: "right", alignCenter: "center", alignMiddle: "middle" };
const LETTERS: Partial<Record<BoardCommand, string>> = { bold: "bold", italic: "slanted letters", underline: "a line under", strike: "a line through", textBigger: "letter size", textSmaller: "letter size", textBolder: "weight", textLighter: "weight", textLeft: "text align", textCenter: "text align", textRight: "text align" };
const RESIZE = /^(taller|shorter|wider|narrower)(10)?$/;
/** Those that need to know where things came out. */
export const isMeasured = (cmd: BoardCommand | "tidy"): boolean => cmd in EDGES || cmd in LETTERS || RESIZE.test(cmd) || /^(distribute(Row|Column)|wrapF(rame|lex)|unflex|tidy)$/.test(cmd);

/** The roots of the frames selected, or the elements. */
export const pickedIds = (doc: DesignDoc, sel: DesignSelection): string[] => (sel.nodes.length ? sel.nodes : framesOf(sel).flatMap((id) => doc.frames.find((f) => f.id === id)?.root.id ?? []));
/** What to measure for a key: what is selected, what holds it and what is in it. */
export function needs(doc: DesignDoc, sel: DesignSelection): string[] {
  const ids = new Set<string>(framesOf(sel));
  for (const id of pickedIds(doc, sel)) {
    const n = nodeIn(doc, id);
    const f = frameOf(doc, id);
    if (!n || !f) continue;
    ids.add(id);
    const up = parentOf(f.root, id);
    if (up) ids.add(up.id);
    if (pickedIds(doc, sel).length === 1) for (const c of n.children) if (c.tag !== "#text") ids.add(c.id);
  }
  return [...ids];
}

/** A key that needed measuring, done. What can't be done answers why, in words; null when there is simply nothing to do. */
export function handEdit(cmd: BoardCommand | "tidy", doc: DesignDoc, sel: DesignSelection, at: Spots, state: StateName | null): HandEdit | { why: string } | null {
  const ids = pickedIds(doc, sel);
  if (!ids.length) return null;
  const key = `${cmd.replace(/10$/, "")}:${ids.join()}`;
  const edge = EDGES[cmd as BoardCommand];
  if (edge) return { label: "lining up", doc: align(doc, sel, edge, at, state) };
  if (cmd in LETTERS) return { label: LETTERS[cmd as BoardCommand]!, doc: letters(doc, ids, cmd as LetterKey, at, state), ...(/^text(Big|Small|Bold|Light)/.test(cmd) ? { merge: `letters:${LETTERS[cmd as BoardCommand]}:${ids.join()}` } : {}) };
  const size = RESIZE.exec(cmd);
  if (size) {
    const by = (size[2] ? 10 : 1) * (/^(taller|wider)$/.test(size[1]!) ? 1 : -1);
    const wide = /^(wider|narrower)$/.test(size[1]!);
    return { label: "resizing", doc: resizeBy(doc, sel, wide ? by : 0, wide ? 0 : by, at, state), merge: `resize:${ids.join()}` };
  }
  switch (cmd) {
    case "distributeRow":
    case "distributeColumn": {
      const next = distribute(doc, sel, cmd === "distributeRow" ? "row" : "column", at, state);
      return next === doc && ids.length > 2 && !sel.frames && !ids.some((id) => /absolute|fixed/.test(at.get(id)?.css?.position ?? "")) ? { why: "These are spaced by the layout they are in: change its gap." } : { label: "spacing evenly", doc: next };
    }
    case "tidy":
      return { label: "tidying up", doc: tidyUp(doc, sel, at, state) };
    case "wrapFrame":
    case "wrapFlex": {
      const made = wrap(doc, sel, cmd === "wrapFlex" ? "flex" : "frame", at);
      if (!made.id) return sel.nodes.length ? { why: "Only things side by side in one box can be put in another." } : null;
      const frame = frameOf(made.doc, made.id)!;
      return { label: cmd === "wrapFlex" ? "adding a layout" : "putting in a frame", doc: made.doc, select: { frame: frame.id, nodes: frame.root.id === made.id ? [] : [made.id] } };
    }
    case "unflex": {
      const next = ids.reduce((d, id) => unflex(d, id, at), doc);
      const flows = (id: string) => /flex|grid/.test(at.get(id)?.css?.display ?? "");
      return next === doc && ids.some(flows) ? { why: "There are words loose in it, which need the layout to hold them." } : { label: "taking the layout off", doc: next, merge: key };
    }
  }
  return null;
}

/** In front or behind, one place or all the way: elements among those beside them, frames among frames. */
export function reorder(doc: DesignDoc, sel: DesignSelection, by: -1 | 1, end: boolean): DesignDoc {
  if (!sel.nodes.length) return orderFrames(doc, framesOf(sel), by, end);
  return end ? toEnd(doc, sel.nodes, by) : shift(doc, sel.nodes, by);
}
export const fitted = (doc: DesignDoc, sel: DesignSelection, how: "fit" | "fill", axis: "both" | "width" | "height", state: StateName | null): DesignDoc => sizeTo(doc, sel.nodes.length ? sel.nodes : framesOf(sel), how, axis, state);
export function unlockAll(doc: DesignDoc): DesignDoc {
  const ids: string[] = [];
  for (const f of doc.frames) walk(f.root, (n) => void (n.locked && ids.push(n.id)));
  return ids.length ? setFlags(doc, ids, { locked: false }) : doc;
}

// ── Selecting from what is selected ──

const shown = (n: DNode) => n.tag !== "#text" && !n.hidden;
/** Everything beside what is selected but it: elements in the same box, or the other frames. */
export function siblings(doc: DesignDoc, sel: DesignSelection): DesignSelection | null {
  if (!sel.nodes.length) {
    const on = new Set(framesOf(sel));
    const rest = on.size ? doc.frames.filter((f) => !on.has(f.id)).map((f) => f.id) : [];
    return rest.length ? { frame: rest[0]!, nodes: [], ...(rest.length > 1 ? { frames: rest } : {}) } : null;
  }
  const root = doc.frames.find((f) => f.id === sel.frame)?.root;
  const on = new Set(sel.nodes);
  const nodes = [...new Set(sel.nodes.map((id) => root && parentOf(root, id)))].flatMap((up) => up?.children.filter((n) => shown(n) && !n.locked && !on.has(n.id)).map((n) => n.id) ?? []);
  return nodes.length ? { frame: sel.frame, nodes } : null;
}
/** Every element right inside what is selected. */
export function inside(doc: DesignDoc, sel: DesignSelection): DesignSelection | null {
  const ids = sel.nodes.length ? sel.nodes : pickedIds(doc, { frame: sel.frame, nodes: [] });
  const nodes = ids.flatMap((id) => ((n) => (!n || n.tag === "svg" ? [] : n.children.filter((c) => shown(c) && !c.locked).map((c) => c.id)))(nodeIn(doc, id)));
  return nodes.length ? { frame: sel.frame, nodes } : null;
}
/** What holds what is selected: the box around it, then the frame, then nothing. */
export function outside(doc: DesignDoc, sel: DesignSelection): DesignSelection {
  const root = doc.frames.find((f) => f.id === sel.frame)?.root;
  const ups = root ? [...new Set(sel.nodes.map((id) => parentOf(root, id)?.id).filter((id): id is string => !!id))] : [];
  if (!ups.length || !root) return { frame: null, nodes: [] };
  const nodes = ups.filter((id) => id !== root.id);
  // Boxes one inside the other can't both be: the outer one stands.
  const tops = nodes.filter((id) => !nodes.some((o) => o !== id && containsId(nodeIn(doc, o)!, id)));
  return { frame: sel.frame, nodes: nodes.length < ups.length ? [] : tops };
}
function containsId(n: DNode, id: string): boolean {
  return n.children.some((c) => c.id === id || containsId(c, id));
}
