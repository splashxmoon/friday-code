/**
 * What the right panel does from a key, wherever the focus is on the page: a colour taken from the screen, the fill and the border
 * swapped, and the list of effects opened.
 */
import type { DNode, StateName } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { showPanel } from "./commands.js";
import { focusFinder } from "./find.js";
import { styleIn, targetOf } from "./inspect-desk.js";
import { alike } from "./many.js";
import { BORDER_COLOR, BORDER_STYLE, BORDER_WIDTH, longhands, patchFor, type Patch } from "./inspect-values.js";
import type { DesignEditor } from "./types.js";

interface Dropper {
  open(): Promise<{ sRGBHex: string }>;
}
// Functions, not constants: the table of commands reads these as it loads, and this file reads that one.
function dropper(): (new () => Dropper) | undefined {
  return (globalThis as { EyeDropper?: new () => Dropper }).EyeDropper;
}
/** Whether the browser can take a colour from the screen. */
export function canPick(): boolean {
  return !!dropper();
}
/** null when it was left with Escape. */
export const pickFromScreen = (): Promise<string | null> => new (dropper()!)().open().then((r) => (/^#[0-9a-f]{6}$/i.test(r.sRGBHex) ? r.sRGBHex : hexOf(r.sRGBHex)), () => null);
/** Some browsers answer with rgb(…) in spite of the name. */
const hexOf = (v: string): string | null => ((n) => (n && n.length >= 3 ? `#${n.slice(0, 3).map((x) => Math.min(255, Number(x)).toString(16).padStart(2, "0")).join("")}` : null))(v.match(/\d+/g));

const each = (ed: DesignEditor, label: string, fn: (n: DNode, state: StateName | null) => Patch): void => {
  const ids = targetOf(ed.doc, ed.sel).nodes.map((n) => n.id);
  const { state } = ed;
  ed.edit(label, (doc) =>
    ids.reduce((d, id) => {
      const n = nodeIn(d, id);
      const patch = n && patchFor((state ? n.states?.[state] : n.style) ?? {}, fn(n, state));
      return patch && Object.keys(patch).length ? setStyle(d, [id], patch, state) : d;
    }, doc),
  );
};
/** Words take it as their own colour, a drawing as what its lines and shapes go by, anything else behind it. */
const paintsWords = (n: DNode) => /^(svg|path|circle|rect|line|polyline|polygon|ellipse|g)$/.test(n.tag) || (n.tag !== "button" && !longhands(n.style)["background-color"] && n.children.length > 0 && n.children.every((c) => c.tag === "#text"));
export function eyedropper(ed: DesignEditor): void {
  if (!targetOf(ed.doc, ed.sel).nodes.length) return ed.say("Pick something on the board first, then a colour for it.");
  void pickFromScreen().then((hex) => hex && each(ed, "Colour", (n) => ({ [paintsWords(n) ? "color" : "background-color"]: hex })));
}

const CLEAR = /^(transparent|none|rgba\(0, 0, 0, 0\)|)$/i;
const all = (props: readonly string[], v: string | null): Patch => Object.fromEntries(props.map((p) => [p, v]));
/** The colour behind becomes the border's and the border's the one behind. With only one of them, the other goes. */
export function swapped(n: DNode, state: StateName | null): Patch {
  const s = styleIn(n, state);
  const sides = [0, 1, 2, 3].filter((i) => !/^(none|hidden|)$/.test(s[BORDER_STYLE[i]!] ?? "") && parseFloat(s[BORDER_WIDTH[i]!] ?? "3") > 0);
  const back = s["background-color"] ?? "";
  const line = sides.length ? (s[BORDER_COLOR[sides[0]!]!] ?? "currentcolor") : "";
  if (CLEAR.test(back) && !line) return {};
  const border: Patch = CLEAR.test(back)
    ? { ...all(BORDER_WIDTH, state ? "0px" : null), ...all(BORDER_STYLE, state ? "none" : null), ...all(BORDER_COLOR, null) }
    : sides.length
      ? Object.fromEntries(sides.map((i) => [BORDER_COLOR[i]!, back]))
      : { ...all(BORDER_WIDTH, "1px"), ...all(BORDER_STYLE, "solid"), ...all(BORDER_COLOR, back) };
  return { "background-color": line || (state ? "transparent" : null), ...border };
}
export function swapFill(ed: DesignEditor): void {
  each(ed, "Swap fill and border", swapped);
}

// ── The list of effects ──

let wanted = false;
const heard = new Set<() => void>();
export function effects(ed: DesignEditor): void {
  if (!targetOf(ed.doc, ed.sel).nodes.length) return ed.say("Pick something on the board first, then an effect for it.");
  wanted = true;
  showPanel("design");
  // Its section is under the first of the panel's tabs.
  const tab = document.querySelector<HTMLElement>('.dz-ins-tabs [role="tab"]');
  if (tab?.getAttribute("aria-selected") === "false") tab.click();
  heard.forEach((f) => f());
}
/** Called when the list is asked for, or at once when it was while the panel was away. */
export function onEffects(fn: () => void): () => void {
  const go = () => wanted && ((wanted = false), fn());
  heard.add(go);
  go();
  return () => void heard.delete(go);
}

// ── Everything alike, and finding a control ──

export function selectAlike(ed: DesignEditor): void {
  const ids = ed.sel.nodes.length ? targetOf(ed.doc, ed.sel).nodes.map((n) => n.id) : [];
  if (!ids.length) return ed.say("Pick something on the board first, then all that is like it.");
  const all = alike(ed.doc, ids, "all");
  if (all.length <= ids.length) return ed.say("Nothing else is just like it.");
  ed.select({ frame: ed.sel.frame, nodes: all });
}
export function findControl(ed: DesignEditor): void {
  if (!targetOf(ed.doc, ed.sel).nodes.length) return ed.say("Pick something on the board first, then look for how to change it.");
  showPanel("design");
  focusFinder();
}
