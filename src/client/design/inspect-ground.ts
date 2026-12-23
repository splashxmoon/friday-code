/**
 * What a colour is really seen against, for the check in its card: every element painted under the middle of the selected one, laid
 * over each other as the board shows them, or the words that stand on it. Asked of the board once, as the card opens.
 */
import type { DNode } from "../../design-model.js";
import type { Desk } from "./inspect-desk.js";
import { contrast, isLarge, over, type Aim } from "./inspect-colour-math.js";
import { bookOf, parseLen, readBlend, readColor, splitTop, type Rgba } from "./inspect-values.js";
import type { Measured } from "./types.js";

/** What a colour is of: the words, what is behind them, or a line or a shape. */
export type Sees = "words" | "back" | "line";
export interface Ground {
  /** What it has to be told from: one colour, or a gradient's lightest and darkest. */
  others: Rgba[];
  /** What shows through it. */
  under: Rgba;
  /** The colour is what is behind, and `others` stand on it. */
  flip: boolean;
  /** Said in place of a number: there is a picture there, whose colours aren't known. */
  picture: boolean;
  aim: Aim;
}
const PAPER: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const PLAIN = bookOf([]);
/** Enough for any page a person draws; past this the first ones are the least likely to matter. */
const MOST = 400;

/** The elements painted before `id`, the ones furthest back first, and the way down to it. */
export function paintedBefore(root: DNode, id: string): DNode[] | null {
  const out: DNode[] = [];
  const visit = (n: DNode): boolean => {
    if (n.id === id) return true;
    if (n.hidden || n.tag === "#text") return false;
    out.push(n);
    return n.children.some(visit);
  };
  return visit(root) ? out : null;
}
/** One element's own paint over what is there. */
export function laid(was: { colors: Rgba[]; picture: boolean }, css: Record<string, string>): { colors: Rgba[]; picture: boolean } {
  let { colors, picture } = was;
  const put = (tops: Rgba[]) => {
    const all = tops.flatMap((t) => colors.map((c) => over(t, c)));
    // Of many, only the two that differ most can be the worst.
    const by = [...all].sort((a, b) => contrast(b, { r: 0, g: 0, b: 0, a: 1 }) - contrast(a, { r: 0, g: 0, b: 0, a: 1 }));
    colors = by.length > 2 ? [by[0]!, by.at(-1)!] : by;
    if (tops.every((t) => t.a >= 0.999)) picture = false;
  };
  const images = splitTop(css["background-image"] ?? "", ",").filter((v) => v !== "none");
  const clips = splitTop(css["background-clip"] ?? "", ",");
  const back = readColor(css["background-color"] ?? "");
  if (back && back.a > 0 && clips.at(-1) !== "text") put([back]);
  for (let i = images.length - 1; i >= 0; i--) {
    if (clips[i % (clips.length || 1)] === "text") continue;
    const stops = readBlend(images[i]!)?.stops.flatMap((s) => readColor(s.color) ?? []);
    if (stops?.length) put(stops);
    else picture = true;
  }
  return { colors, picture };
}
const hasWords = (n: DNode) => n.children.some((c) => c.tag === "#text" && c.text?.trim());
/** The words that stand right on it: not those in something with a colour of its own. */
function wordsOn(n: DNode, css: (id: string) => Record<string, string> | undefined, top = true): DNode[] {
  if (n.hidden || n.tag === "#text") return [];
  const own = css(n.id);
  if (!top && own && ((readColor(own["background-color"] ?? "")?.a ?? 0) > 0.5 || !/^(none|)$/.test(own["background-image"] ?? ""))) return [];
  return [...(hasWords(n) ? [n] : []), ...n.children.flatMap((c) => wordsOn(c, css, false))];
}
const flatten = (n: DNode): DNode[] => (n.tag === "#text" ? [] : [n, ...n.children.flatMap(flatten)]);
const aimOf = (css: Record<string, string> | undefined): Aim => (css && isLarge(parseLen(css["font-size"] ?? "")?.n ?? 16, Number(css["font-weight"]) || 400) ? "aa-large" : "aa");

export async function groundOf(desk: Desk, sees: Sees): Promise<Ground | null> {
  const { board, doc } = desk.ed();
  const { nodes } = desk.target();
  const n = nodes[0];
  if (!board || !n || nodes.length !== 1) return null;
  const root = doc.frames.map((f) => f.root).find((r) => paintedBefore(r, n.id));
  if (!root) return null;
  const before = paintedBefore(root, n.id)!.slice(-MOST);
  const inside = sees === "back" ? flatten(n).slice(1, MOST) : [];
  const got = await board.measure([...new Set([n.id, ...before.map((b) => b.id), ...inside.map((b) => b.id)])]).catch((): Measured[] => []);
  const by = new Map(got.map((m) => [m.id, m]));
  const own = by.get(n.id);
  if (!own) return null;
  const [x, y] = [own.x + own.w / 2, own.y + own.h / 2];
  let there: { colors: Rgba[]; picture: boolean } = { colors: [PAPER], picture: false };
  for (const b of before) {
    const m = by.get(b.id);
    if (m && x >= m.x && x <= m.x + m.w && y >= m.y && y <= m.y + m.h) there = laid(there, m.css);
  }
  if (sees !== "back") {
    if (sees === "words") there = laid(there, own.css);
    return { others: there.colors, under: PAPER, flip: false, picture: there.picture, aim: sees === "line" ? "graphic" : aimOf(own.css) };
  }
  const words = wordsOn(n, (id) => by.get(id)?.css);
  const inks = words.flatMap((w) => readColor(by.get(w.id)?.css.color ?? "", PLAIN) ?? []);
  if (!inks.length) return null;
  return { others: inks, under: there.colors[0]!, flip: true, picture: false, aim: words.some((w) => aimOf(by.get(w.id)?.css) === "aa") ? "aa" : "aa-large" };
}
