/**
 * What the rows of the right panel share: the values of what is selected (useLook), one way to change them (Desk), and changing a
 * number by dragging its label (useScrub). The desk never changes, so a row is drawn again only when its own value does.
 */
import { createContext, useContext, useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { type DesignDoc, type DesignFrame, type DNode, type StackItem, type StackProp, type StateName } from "../../design-model.js";
import { nodeIn, patchStyle, setStack, setStyle, styleValue } from "../../design-ops.js";
import { stackOf, withStack } from "../../design-stack.js";
import { bookOf, flowOf, longhands, parseLen, patchFor, readSize, resolveVars, stepOf, writeLen, type Flow, type Len, type Patch, type Styles, type TokenBook } from "./inspect-values.js";
import { MEASURED_PROPS, type DesignEditor } from "./types.js";

// ── What is selected ──

export interface Target {
  frame: DesignFrame | null;
  /** The frame itself is selected, or several: a root takes the styles. `frame` is the first. */
  whole: boolean;
  nodes: DNode[];
  /** What each sits in, by the node's id. */
  parents: Map<string, DNode | null>;
}
const NONE: Target = { frame: null, whole: false, nodes: [], parents: new Map() };
const EMPTY: Styles = {};

/** The selection as nodes. One the design no longer has is left out; words on their own stand for the element they are in. */
export function targetOf(doc: DesignDoc, sel: DesignEditor["sel"]): Target {
  const frame = doc.frames.find((f) => f.id === sel.frame) ?? null;
  // Several frames: the root of each takes what is set.
  const more = sel.nodes.length ? [] : doc.frames.filter((f) => sel.frames?.includes(f.id));
  if (more.length > 1) return { frame: frame ?? more[0]!, whole: true, nodes: more.map((f) => f.root), parents: new Map(more.map((f) => [f.root.id, null])) };
  if (!sel.nodes.length) return frame ? { frame, whole: true, nodes: [frame.root], parents: new Map([[frame.root.id, null]]) } : NONE;
  const want = new Set(sel.nodes);
  const nodes: DNode[] = [];
  const parents = new Map<string, DNode | null>();
  const visit = (n: DNode, parent: DNode | null, above: DNode | null) => {
    if (want.has(n.id)) {
      const [hit, up] = n.tag === "#text" && parent ? [parent, above] : [n, parent];
      if (!parents.has(hit.id)) nodes.push(hit), parents.set(hit.id, up);
    }
    for (const c of n.children) visit(c, n, parent);
  };
  let first: DesignFrame | null = null;
  for (const f of doc.frames) {
    const had = nodes.length;
    visit(f.root, null, null);
    if (nodes.length > had) first ??= f;
  }
  return nodes.length ? { frame: first, whole: false, nodes, parents } : NONE;
}

// ── Its values ──

/** One value of what is selected, as CSS. `set`: the design says it (here, in this state); otherwise it is how it came out. */
export interface Val {
  css: string;
  set: boolean;
  /** Several are selected and they differ. */
  mixed: boolean;
}
export type Look = Record<string, Val>;
/** Read on top of what the board measures; width and height come as "fill", "hug" or a size under these names. */
const PROPS = [
  ...MEASURED_PROPS.filter((p) => p !== "width" && p !== "height" && p !== "gap" && p !== "overflow"),
  ..."justify-items justify-self overflow-x overflow-y fill stroke stroke-width list-style-type text-wrap text-indent word-spacing text-decoration-style text-decoration-color text-decoration-thickness text-underline-offset font-optical-sizing background-origin -webkit-text-fill-color".split(" "),
  // Where it is and how it is laid out.
  ..."aspect-ratio align-content justify-items grid-auto-flow grid-auto-columns grid-auto-rows grid-column-start grid-column-end grid-row-start grid-row-end order box-sizing visibility isolation perspective perspective-origin transform-style backface-visibility scroll-snap-type scroll-snap-align scrollbar-width corner-top-left-shape corner-top-right-shape corner-bottom-right-shape corner-bottom-left-shape".split(" "),
  // Its words.
  ..."text-box-trim text-box-edge hyphens hanging-punctuation text-decoration-skip-ink font-kerning font-stretch font-synthesis column-count column-width column-rule-width direction writing-mode vertical-align overflow-wrap text-align-last text-justify tab-size list-style-position -webkit-font-smoothing".split(" "),
  ..."text-box font-variant font-variant-caps font-variant-numeric font-variant-ligatures font-variant-position columns column-rule column-rule-style column-rule-color text-orientation --marker-color words-height".split(" "),
  // Its lines, its mask.
  ..."border-image-source stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity fill-opacity fill-rule vector-effect marker-start marker-end mask-image mask-size mask-position mask-repeat mask-composite clip-path image-rendering".split(" "),
];
/** An SVG shape says these as attributes too, under any style it has. */
const DRAWN_AS = new Set(["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-opacity", "fill-opacity", "fill-rule", "vector-effect", "marker-start", "marker-end"]);
export const NO_VAL: Val = { css: "", set: false, mixed: false };
export const valOf = (look: Look, p: string): Val => look[p] ?? NO_VAL;
/** Several properties shown in one field: the same everywhere, or mixed. Kept as the first one's own object, so its row holds still. */
export function oneVal(look: Look, props: readonly string[]): Val {
  const vals = props.map((p) => valOf(look, p));
  return vals.find((v) => v.mixed) ?? (vals.every((v) => v.css === vals[0]!.css) ? (vals.find((v) => v.set) ?? vals[0]!) : MIXED);
}
const MIXED: Val = { css: "", set: true, mixed: true };

export type CssOf = (id: string) => Styles | undefined;
export const parentFlow = (t: Target, id: string, css?: CssOf): Flow => {
  const p = t.parents.get(id);
  if (!p) return "free";
  const s = longhands(p.style);
  return flowOf(s.display ?? css?.(p.id)?.display ?? "", s["flex-direction"] ?? "");
};
function lookAt(t: Target, state: StateName | null, cssOf: CssOf, was: Look): Look {
  const views = t.nodes.map((n) => {
    const rest = longhands(n.style);
    const own = state ? longhands(n.states?.[state] ?? EMPTY) : rest;
    return { own, rest, css: cssOf(n.id) ?? EMPTY, flow: parentFlow(t, n.id), attrs: n.attrs };
  });
  const next: Look = {};
  let same = Object.keys(was).length > 0;
  const keep = (p: string, vals: { css: string; set: boolean }[]) => {
    const mixed = vals.some((v) => v.css !== vals[0]!.css);
    const v: Val = { css: mixed ? "" : (vals[0]?.css ?? ""), set: vals.some((x) => x.set), mixed };
    const old = was[p];
    if (old && old.css === v.css && old.set === v.set && old.mixed === v.mixed) next[p] = old;
    else (next[p] = v), (same = false);
  };
  for (const p of PROPS)
    keep(p, views.map((v) => {
      const attr = DRAWN_AS.has(p) ? v.attrs[p] : undefined;
      return { css: v.own[p] ?? v.rest[p] ?? attr ?? v.css[p] ?? "", set: v.own[p] !== undefined || (!state && v.rest[p] === undefined && attr !== undefined) };
    }));
  for (const axis of ["width", "height"] as const)
    keep(`size-${axis}`, views.map((v) => {
      const own = readSize(v.own, axis, v.flow);
      return { css: own ?? (state ? readSize(v.rest, axis, v.flow) : null) ?? v.css[axis] ?? "", set: own !== null };
    }));
  return same ? was : next;
}
/** The values of what is selected, each kept as the same object for as long as it holds the same. */
export function useLook(t: Target, state: StateName | null, cssOf: CssOf): Look {
  const was = useRef<Look>({});
  return useMemo(() => (was.current = lookAt(t, state, cssOf, was.current)), [t, state, cssOf]);
}

// ── Changing them ──

export type Change = Patch | ((n: DNode, now: Styles) => Patch);
export interface Desk {
  ed(): DesignEditor;
  target(): Target;
  /** Any change to the design. `merge`: those with the same key close together are one step to undo. */
  edit(label: string, fn: (doc: DesignDoc) => DesignDoc, merge?: string): void;
  /** Sets longhands on everything selected (or on `ids`), in the state being designed. */
  change(label: string, to: Change, o?: { merge?: string; ids?: readonly string[]; state?: StateName | null }): void;
  /**
   * Changes the fills, the shadows or the filters of everything selected as a list, front first (design-stack.ts). In a state only what
   * differs from how it rests is written, and nothing is turned off there: a state has no place to keep what doesn't show.
   */
  stack(label: string, prop: StackProp, fn: (items: StackItem[], n: DNode) => StackItem[], o?: { merge?: string | undefined; ids?: readonly string[]; state?: StateName | null }): void;
  /** A drag starts: until end(), every change is the same step to undo, however long the hand rests. back() takes it back. */
  grab(): Grab;
  /** What the board measured of an element, when it has. */
  css: CssOf;
  /** Says something to a screen reader. */
  tell(text: string): void;
}
interface Grab {
  end(): void;
  back(): void;
}
/** How an element stands in a state: its own styles with the state's over them. */
export const styleIn = (n: DNode, state: StateName | null): Styles => (state ? { ...longhands(n.style), ...longhands(n.states?.[state] ?? EMPTY) } : longhands(n.style));


/** What each part of a list is when nothing says: how a state says that something it rests with isn't there. */
const BARE: Styles = { "background-color": "transparent", "background-image": "none", "background-size": "auto", "background-position": "0% 0%", "background-repeat": "repeat", "background-attachment": "scroll", "background-origin": "padding-box", "background-clip": "border-box", "background-blend-mode": "normal", "-webkit-text-fill-color": "currentcolor" };
/** An element's fills, shadows or filters as they are in a state, front first; null when they are written in a way that can't be taken apart. */
export const stackIn = (n: DNode, state: StateName | null, prop: StackProp): StackItem[] | null => (state ? stackOf({ style: patchStyle(n.style, n.states?.[state] ?? EMPTY) }, prop) : stackOf(n, prop));
/** Words painted with a fill let it through: their own colour is kept, and only not drawn. */
const inkFor = (items: readonly StackItem[]): string | null => (items.some((i) => !i.off && i.more?.clip === "text") ? "transparent" : null);
export function restack(doc: DesignDoc, id: string, state: StateName | null, prop: StackProp, items: StackItem[]): DesignDoc {
  const n = nodeIn(doc, id);
  if (!n) return doc;
  const inked = prop === "background" && (inkFor(items) || styleValue(n.style, "-webkit-text-fill-color") === "transparent");
  if (!state) return setStyle(setStack(doc, [id], (n) => withStack(n, prop, items)), [id], inked ? { "-webkit-text-fill-color": inkFor(items) } : {});
  const said: Patch = { ...withStack({}, prop, items).style, ...(inked ? { "-webkit-text-fill-color": inkFor(items) } : {}) };
  const patch: Patch = {};
  if (prop === "background") patch.background = null;
  for (const k of prop === "background" ? Object.keys(BARE) : [prop]) {
    const [to, rest] = [said[k] ?? null, styleValue(n.style, k)];
    patch[k] = to === rest ? null : (to ?? BARE[k] ?? "none");
  }
  return setStyle(doc, [id], patch, state);
}

const DeskContext = createContext<Desk | null>(null);
export const DeskProvider = DeskContext.Provider;
export function useDesk(): Desk {
  const d = useContext(DeskContext);
  if (!d) throw new Error("A row of the inspector outside it");
  return d;
}
const BookContext = createContext<TokenBook>(bookOf([]));
export const BookProvider = BookContext.Provider;
export const useBook = (): TokenBook => useContext(BookContext);

let grabs = 0;
export function useMakeDesk(ed: DesignEditor, target: Target, css: CssOf, tell: (text: string) => void): Desk {
  const now = useRef({ ed, target, css, tell });
  now.current = { ed, target, css, tell };
  return useMemo<Desk>(() => {
    let held: { key: string; label: string; at: number; first: DNode | null } | null = null;
    const desk: Desk = {
      ed: () => now.current.ed,
      target: () => now.current.target,
      css: (id) => now.current.css(id),
      tell: (text) => now.current.tell(text),
      edit(label, fn, merge) {
        const { ed, target } = now.current;
        const run = (doc: DesignDoc) => {
          const next = fn(doc);
          if (held && next !== doc) (held.label = label), (held.at = Date.now());
          return next;
        };
        // The key names what it is done to, so the same field used on the next element is a step of its own.
        const on = `${ed.state ?? "rest"}:${target.whole ? target.frame?.id : target.nodes[0]?.id}+${target.nodes.length}`;
        ed.edit(label, run, held ? { merge: held.key } : merge ? { merge: `inspect:${on}:${merge}` } : undefined);
      },
      change(label, to, o) {
        const { ed, target } = now.current;
        const ids = o?.ids ?? target.nodes.map((n) => n.id);
        const state = o?.state === undefined ? ed.state : o.state;
        if (!ids.length) return;
        const fn = (doc: DesignDoc) =>
          ids.reduce((d, id) => {
            const n = nodeIn(d, id);
            if (!n) return d;
            const patch = patchFor(state ? (n.states?.[state] ?? EMPTY) : n.style, typeof to === "function" ? to(n, styleIn(n, state)) : to);
            return Object.keys(patch).length ? setStyle(d, [id], patch, state) : d;
          }, doc);
        desk.edit(state ? `${label} ${STATE_SAID[state]}` : label, fn, o?.merge);
      },
      stack(label, prop, fn, o) {
        const { ed, target } = now.current;
        const state = o?.state === undefined ? ed.state : o.state;
        const ids = o?.ids ?? target.nodes.map((n) => n.id);
        const run = (doc: DesignDoc) =>
          ids.reduce((d, id) => {
            const n = nodeIn(d, id);
            const was = n && (stackIn(n, state, prop) ?? []);
            const next = was && fn(was, n);
            return !next || next === was ? d : restack(d, id, state, prop, next);
          }, doc);
        desk.edit(state ? `${label} ${STATE_SAID[state]}` : label, run, o?.merge);
      },
      grab() {
        const mine = (held = { key: `inspect:drag${++grabs}`, label: "", at: 0, first: now.current.target.nodes[0] ?? null });
        // The page joins what comes within a second. A hand that rests longer says the same again, so the drag stays one step.
        const beat = window.setInterval(() => {
          const id = mine.first?.id;
          if (held !== mine || !mine.at || !id || Date.now() - mine.at < 600) return;
          desk.edit(mine.label, (doc) => ({ ...doc, frames: doc.frames.map((f) => (nodeIn({ frames: [f] }, id) ? { ...f } : f)) }));
        }, 200);
        const end = () => {
          window.clearInterval(beat);
          if (held === mine) held = null;
        };
        return {
          end,
          back() {
            end();
            const { ed } = now.current;
            if (mine.at && ed.undoes === mine.label) ed.undo();
          },
        };
      },
    };
    return desk;
  }, []);
}

// ── Numbers changed by dragging ──

/** The number a value is, to step it: a token's, a keyword's as measured, in the unit it was written in. */
export function numberOf(css: string, book: TokenBook, unit: string, measured?: string): Len {
  const l = parseLen(resolveVars(css, book) ?? "") ?? parseLen(measured ?? "");
  if (!l) return { n: 0, unit };
  return { n: l.unit === "px" ? Math.round(l.n * 100) / 100 : l.n, unit: l.unit || (l.n === 0 ? unit : "") };
}
export function stepped(l: Len, by: number, min = -Infinity, max = Infinity): Len {
  const step = stepOf(l.unit);
  // A measured 263.5 goes to 264 and then by whole ones.
  const from = l.unit === "px" ? (by > 0 ? Math.floor(l.n) : Math.ceil(l.n)) : l.n;
  return { n: Math.min(max, Math.max(min, Math.round((from + by * step) * 1000) / 1000)), unit: l.unit };
}

interface Scrub {
  /** The number as the drag starts. */
  from: () => number;
  /** How much a pixel of the pointer is worth. */
  step: number;
  min?: number;
  max?: number;
  /** Called at most once a frame. */
  to: (n: number) => void;
  /** Pressed and let go without moving. */
  tap?: () => void;
}
/**
 * Dragging a field's label sideways changes its number: a pixel is one, ten with Shift; Escape puts it back. Everything lives in refs, so nothing is
 * drawn again but the row whose value changed. Up and down on a touch screen still scrolls the panel.
 */
export function useScrub(o: Scrub): { onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void; "data-scrub": "" } {
  const desk = useDesk();
  const now = useRef(o);
  now.current = o;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const down = useRef((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    // The field around it would take the focus, and the text under the pointer would be selected.
    e.preventDefault();
    e.stopPropagation();
    stop.current?.();
    const el = e.currentTarget;
    const id = e.pointerId;
    let grab: Grab | null = null;
    let x = e.clientX;
    let moved = 0;
    let going = false;
    let n = 0;
    let sent = NaN;
    let frame = 0;
    try {
      el.setPointerCapture(id);
    } catch {
      /* a pointer already gone */
    }
    const send = () => {
      frame = 0;
      const { min = -Infinity, max = Infinity, step } = now.current;
      const next = Math.min(max, Math.max(min, Math.round(n / step) * step));
      if (next !== sent) now.current.to((sent = Math.round(next * 1000) / 1000));
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      const dx = m.clientX - x;
      x = m.clientX;
      moved += dx;
      if (!going) {
        if (Math.abs(moved) < 3) return;
        going = true;
        grab = desk.grab();
        n = now.current.from();
        sent = n;
        document.documentElement.classList.add("dz-scrubbing");
      }
      const { min = -Infinity, max = Infinity, step } = now.current;
      // Held at the limits, so dragging back answers at once.
      n = Math.min(max, Math.max(min, n + dx * step * (m.shiftKey ? 10 : 1)));
      frame ||= requestAnimationFrame(send);
    };
    const end = () => {
      stop.current = null;
      cancelAnimationFrame(frame);
      document.documentElement.classList.remove("dz-scrubbing");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
    };
    const up = (u: PointerEvent) => {
      if (u.pointerId !== id) return;
      if (going && frame) send();
      const tapped = !going;
      end();
      grab?.end();
      if (tapped) now.current.tap?.();
    };
    const cancel = (c: PointerEvent) => {
      if (c.pointerId !== id) return;
      end();
      grab?.end();
    };
    const key = (k: KeyboardEvent) => {
      if (k.key !== "Escape" || !going) return;
      k.preventDefault();
      k.stopPropagation();
      end();
      grab?.back();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    stop.current = () => (end(), grab?.end());
  });
  return { onPointerDown: down.current, "data-scrub": "" };
}
/** A number back as CSS, in the unit it had. */
export const inUnit = (n: number, unit: string): string => writeLen({ n, unit });

const STATE_SAID: Record<StateName, string> = { hover: "on hover", pressed: "when pressed", focus: "on focus", disabled: "when disabled" };
export const STATE_LABEL: Record<StateName, string> = { hover: "Hover", pressed: "Pressed", focus: "Focus", disabled: "Disabled" };
