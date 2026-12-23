/**
 * What comes onto the board: something put down with a tool, pasted, or dropped. Each is worked out here as the design after it and
 * what is then selected, for Board.tsx to make one edit of; nothing in this file knows the screen.
 *
 * Elements are copied as HTML with Friday's own marks in it (names, states, effects), so they go from one design to another whole,
 * and to anywhere else as plain HTML. The pictures in it are written out, since "asset:ID" means nothing outside its design.
 */
import { designId, framesOf, freshIds, isStyleValue, isTextNode, layerName, oneRoot, parentOf, readHtml, VOID, walk, writeHtml, type DesignAssets, type DesignDoc, type DesignFrame, type DesignSelection, type DNode } from "../../design-model.js";
import type { Spots } from "../../design-arrange.js";
import { addFrame, blankNode, frameOf, insert, nodeIn, patchStyle, remove, replaceNode, setStyle } from "../../design-ops.js";
import type { Box, Landing } from "./board-script.js";

/** The design after, and what is selected in it. */
export interface Made {
  doc: DesignDoc;
  sel: DesignSelection;
}

// ── Putting one thing down ──

export const boxNode = (w: number, h: number): DNode => {
  const n = blankNode("box");
  return { ...n, style: { ...n.style, width: `${w}px`, height: `${h}px` } };
};
export const wordsNode = (text: string): DNode => {
  const n = blankNode("text");
  return { ...n, children: text ? [{ id: designId("t"), tag: "#text", text, attrs: {}, style: {}, children: [] }] : [], ...(text.includes("\n") ? { style: { ...n.style, "white-space": "pre-wrap" } } : {}) };
};
/** A picture kept in the design, no wider than what it is in. */
export const pictureNode = (src: string, name: string, w: number): DNode => ({
  id: designId(),
  tag: "img",
  attrs: { src, alt: name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim() },
  style: { display: "block", width: `${Math.max(1, Math.round(w))}px`, "max-width": "100%", height: "auto" },
  children: [],
});

const put = (style: Record<string, string>, more: Record<string, string>): Record<string, string> => ({ ...style, ...more });
/**
 * Things put down at a point: in the box they were let go over, or on the ground as a frame of their own. In a box where nothing
 * flows they stay where they were put, by left and top; the box is then what those count from.
 */
export function putDown(doc: DesignDoc, nodes: DNode[], at: Landing | null, on: { x: number; y: number }, name?: string): Made {
  if (at && nodeIn(doc, at.parent)) {
    const { free } = at;
    const placed = free ? nodes.map((n, i) => (n.tag === "#text" ? n : { ...n, style: put(n.style, { position: "absolute", left: `${Math.round(free.x) + i * 16}px`, top: `${Math.round(free.y) + i * 16}px` }) })) : nodes;
    const next = insert(doc, at.parent, placed, at.index);
    if (next !== doc) {
      const held = nodeIn(next, at.parent)!;
      const steady = free && !held.style.position ? setStyle(next, [at.parent], { position: "relative" }) : next;
      // insert() gives a new id to anything whose own is taken, so what was made is read back from where it was put.
      const made = held.children.slice(at.index, at.index + nodes.length).filter((n) => n.tag !== "#text");
      return { doc: steady, sel: { frame: frameOf(next, at.parent)!.id, nodes: made.map((n) => n.id) } };
    }
  }
  const root = oneRoot(nodes);
  if (!root) return { doc, sel: { frame: null, nodes: [] } };
  const made = addFrame(doc, { name: freeName(doc, name ?? layerName(root)), x: Math.round(on.x), y: Math.round(on.y), w: null, h: null, root });
  return { doc: made.doc, sel: { frame: made.frame.id, nodes: [] } };
}
/** A name no frame has yet: "Card", then "Card 2". */
export function freeName(doc: Pick<DesignDoc, "frames">, name: string): string {
  const taken = new Set(doc.frames.map((f) => f.name));
  let n = 1;
  let out = name;
  while (taken.has(out)) out = `${name} ${++n}`;
  return out;
}

/** What may hold other elements: not words, a picture, an icon, nor a control. */
export const holdsThings = (n: DNode): boolean => n.tag !== "#text" && n.tag !== "svg" && !VOID.has(n.tag) && !/^(p|h[1-6]|button|a|label|span|textarea|select|video|audio|canvas|summary)$/.test(n.tag) && !isTextNode(n);

/** Where something goes that came with no point of its own: into the box or frame selected, after the element selected, or nowhere. */
export function spotFor(doc: DesignDoc, sel: DesignSelection, not: ReadonlySet<string> = new Set()): Landing | null {
  const frame = sel.nodes.length ? frameOf(doc, sel.nodes[0]!) : doc.frames.find((f) => f.id === sel.frame);
  if (!frame) return null;
  const end = (n: DNode): Landing => ({ frame: frame.id, parent: n.id, index: n.children.length, free: null });
  if (!sel.nodes.length) return holdsThings(frame.root) ? end(frame.root) : null;
  const last = nodeIn(doc, sel.nodes.at(-1)!);
  if (!last) return null;
  if (sel.nodes.length === 1 && holdsThings(last) && !not.has(last.id)) return end(last);
  const parent = parentOf(frame.root, last.id);
  return parent ? { frame: frame.id, parent: parent.id, index: parent.children.indexOf(last) + 1, free: null } : null;
}

// ── The clipboard ──

export interface Clip {
  html: string;
  text: string;
}
/** What is selected, as HTML for the clipboard, and as plain HTML for an editor. */
export function clipOf(doc: DesignDoc, sel: DesignSelection, assets: DesignAssets): Clip | null {
  const whole = { marks: "all" as const, assets };
  const wrap = (html: string) => `<div data-friday="design">${html}</div>`;
  if (sel.nodes.length) {
    // In the order the design has them, whatever order they were picked in.
    const want = new Set(sel.nodes);
    const nodes: DNode[] = [];
    for (const f of doc.frames) walk(f.root, (n) => (want.has(n.id) ? (nodes.push(n), false) : undefined));
    return nodes.length ? { html: wrap(nodes.map((n) => writeHtml(n, whole)).join("")), text: nodes.map((n) => writeHtml(n, { pretty: true, visible: true })).join("\n") } : null;
  }
  const on = new Set(framesOf(sel));
  const list = doc.frames.filter((x) => on.has(x.id));
  if (!list.length) return null;
  const about = (f: DesignFrame) => JSON.stringify({ name: f.name, w: f.w, h: f.h }).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return { html: wrap(list.map((f) => `<div data-friday-frame="${about(f)}">${writeHtml(f.root, whole)}</div>`).join("")), text: list.map((f) => writeHtml(f.root, { pretty: true, visible: true })).join("\n") };
}

export interface Pasted {
  nodes: DNode[];
  frames: Pick<DesignFrame, "name" | "w" | "h" | "root">[];
}
const TAG = /^\s*<(!doctype\b|!--|[a-z][\w:-]*(\s|\/?>))/i;
/**
 * Which of what is on the clipboard to read, as HTML or as words. An editor copies code as coloured spans beside the code itself, so
 * text that is HTML wins over the HTML it is shown in; Friday's own marks win over both.
 */
export function chooseClip(html: string, text: string): { html: string } | { text: string } | null {
  const inner = /<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i.exec(html)?.[1] ?? html;
  if (/\bdata-friday=/.test(inner)) return { html: inner };
  if (TAG.test(text) && />\s*$/.test(text)) return { html: text };
  if (inner.trim() && /<[a-z]/i.test(inner)) return { html: inner };
  return text.trim() ? { text: text.replace(/\r\n?/g, "\n").replace(/\s+$/, "") } : null;
}
/** What a browser writes beside every element it copies, and says nothing about how it looks. */
const NOISE = /^(orphans|widows|-webkit-|text-size-adjust|text-decoration-(style|color|thickness)$|white-space-collapse|text-wrap-mode|font-(variant|feature|kerning|optical|size-adjust)|word-spacing|text-indent)/;
const MAX_PICTURES = 40;
/**
 * The clipboard's HTML as elements and frames. Pictures written out in it are kept beside the design first (`keep` answers
 * "asset:ID"), so a design never holds one in its own text; one that couldn't be kept is left empty.
 */
export async function readClip(html: string, assets: DesignAssets, keep: (picture: string) => Promise<string>): Promise<Pasted> {
  const known = new Map(Object.entries(assets).map(([id, url]) => [url, `asset:${id}`]));
  const found = [...new Set(html.match(/data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g) ?? [])].sort((a, b) => b.length - a.length);
  let text = html;
  for (const [i, url] of found.entries()) {
    const as = known.get(url) ?? (i < MAX_PICTURES ? await keep(url).catch(() => "") : "");
    text = text.replaceAll(url, () => as);
  }
  const ours = /\bdata-friday=/.test(html);
  const out: Pasted = { nodes: [], frames: [] };
  const take = (n: DNode) => {
    if (n.tag === "#text" && !n.text!.trim()) return;
    if (ours && n.attrs["data-friday"]) return n.children.forEach(take);
    const about = ours ? n.attrs["data-friday-frame"] : undefined;
    const root = about === undefined ? null : oneRoot(n.children);
    if (!root) return void out.nodes.push(ours ? n : plain(n));
    const f = readAbout(about!);
    out.frames.push({ ...f, root });
  };
  readHtml(text, null, () => {
    throw new Error("That is more than one design can hold. Copy a part of it and paste that.");
  }).forEach(take);
  return out;
}
const side = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
function readAbout(json: string): Pick<DesignFrame, "name" | "w" | "h"> {
  try {
    const v = JSON.parse(json) as Record<string, unknown>;
    return { name: typeof v.name === "string" && v.name.trim() ? v.name.slice(0, 120) : "Frame", w: side(v.w), h: side(v.h) };
  } catch {
    return { name: "Frame", w: null, h: null };
  }
}
/** An element from somewhere else, without what its browser wrote on it that changes nothing. */
function plain(n: DNode): DNode {
  const style = Object.fromEntries(Object.entries(n.style).filter(([k, v]) => !NOISE.test(k) && v !== "initial" && isStyleValue(v)));
  return { ...n, style, children: n.children.map(plain) };
}

/** What was pasted, in the design: frames beside the others, elements where `at` says, or in a frame of their own at `on`. */
export function pasteIn(doc: DesignDoc, got: Pasted, at: Landing | null, on: { x: number; y: number }): Made | null {
  let made: Made | null = null;
  if (got.nodes.length) {
    // One placed by hand, pasted beside the one it came from, would lie on it and not be seen.
    const nodes = got.nodes.map((n) => (n.style.position === "absolute" && nodeIn(doc, n.id) ? { ...n, style: put(n.style, Object.fromEntries((["left", "top"] as const).flatMap((k) => (/^-?[\d.]+(px)?$/.test(n.style[k] ?? "") ? [[k, `${parseFloat(n.style[k]!) + 16}px`]] : [])))) } : n));
    // Words alone are nothing that can be picked: they come as a line of text, unless they go among other words.
    made = putDown(doc, nodes.map((n) => (n.tag === "#text" ? wordsNode(n.text!) : n)), at, on);
  }
  const frames: string[] = [];
  for (const f of got.frames) {
    const next = addFrame(made?.doc ?? doc, { ...f, name: freeName(made?.doc ?? doc, f.name) });
    frames.push(next.frame.id);
    made = { doc: next.doc, sel: { frame: frames[0]!, nodes: [], ...(frames.length > 1 ? { frames } : {}) } };
  }
  return made && made.doc !== doc ? made : null;
}
/** What was pasted as elements, whatever it was: a frame is what is in it. */
const asNodes = (got: Pasted): DNode[] => [...got.nodes.map((n) => (n.tag === "#text" ? wordsNode(n.text!) : n)), ...got.frames.map((f) => f.root)];
/** Where an element is and how it sits there, which whatever comes in its place takes over. */
const PLACE = ["position", "inset", "left", "top", "right", "bottom", "z-index", "order", "margin", "margin-left", "margin-top", "margin-right", "margin-bottom", "align-self", "justify-self", "grid-area", "grid-row", "grid-column", "grid-row-start", "grid-row-end", "grid-column-start", "grid-column-end", "flex-grow", "flex-shrink", "flex-basis", "flex"];
/** Pasted in place of what is selected, each of them; in a frame, in place of all that is in it. null when it can't go there. */
export function pasteFor(doc: DesignDoc, got: Pasted, sel: DesignSelection): Made | null {
  const nodes = asNodes(got);
  if (!nodes.length) return null;
  if (!sel.nodes.length) {
    const root = oneRoot(nodes);
    const on = framesOf(sel);
    if (!root) return null;
    const next = on.reduce((d, id) => ((f) => (f ? replaceNode(d, f.root.id, { ...freshIds(root), id: f.root.id }) : d))(d.frames.find((f) => f.id === id)), doc);
    return next === doc ? null : { doc: next, sel };
  }
  const made: string[] = [];
  let next = doc;
  for (const id of sel.nodes) {
    const old = nodeIn(next, id);
    const f = old && frameOf(next, id);
    const up = f && parentOf(f.root, id);
    if (!old || !up) continue;
    const place = Object.fromEntries(PLACE.map((k) => [k, old.style[k] ?? null]));
    const copies = nodes.map((n) => ((c) => ({ ...c, style: patchStyle(c.style, place) }))(freshIds(n)));
    const put = insert(next, up.id, copies, up.children.indexOf(old));
    if (put === next) return null;
    next = remove(put, { frame: null, nodes: [id] });
    made.push(...copies.map((c) => c.id));
  }
  return made.length ? { doc: next, sel: { frame: frameOf(next, made[0]!)!.id, nodes: made } } : null;
}
/** Pasted over what is selected: in the same box, drawn after it, its corner on that one's. In a frame, at the frame's corner. */
export function pasteOn(doc: DesignDoc, got: Pasted, sel: DesignSelection, at: Spots): Made | null {
  const nodes = asNodes(got);
  const frame = doc.frames.find((f) => f.id === sel.frame);
  if (!nodes.length || !frame) return null;
  const last = sel.nodes.length ? nodeIn(doc, sel.nodes.at(-1)!) : null;
  const up = last ? parentOf(frame.root, last.id) : frame.root;
  const on = at.get(last?.id ?? frame.root.id);
  const box = up && at.get(up.id);
  if (!up || !on || !box) return null;
  const side = (k: string) => parseFloat(box.css?.[`border-${k}-width`] ?? "") || 0;
  const free = last ? { x: on.x - box.x - side("left"), y: on.y - box.y - side("top") } : { x: 0, y: 0 };
  const loose = nodes.map((n) => ({ ...n, style: patchStyle(n.style, Object.fromEntries(PLACE.map((k) => [k, null]))) }));
  const made = putDown(doc, loose, { frame: frame.id, parent: up.id, index: last ? up.children.indexOf(last) + 1 : up.children.length, free }, on);
  return made.doc === doc || made.sel.nodes.length === 0 ? null : made;
}
