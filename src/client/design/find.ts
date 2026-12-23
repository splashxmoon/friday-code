/**
 * Finding a control of the right panel by its name, or by a word like it. Nothing has to be said by a row: its label and what its fields
 * are called to a screen reader are what it goes by, and a section folded away draws its rows, unseen, for as long as someone looks.
 */
import { useSyncExternalStore } from "react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";

let finding = false;
const heard = new Set<() => void>();
export function setFinding(on: boolean): void {
  if (finding === on) return;
  finding = on;
  heard.forEach((fn) => fn());
}
const listen = (fn: () => void) => (heard.add(fn), () => void heard.delete(fn));
export const useFinding = (): boolean => useSyncExternalStore(listen, () => finding);

interface Offer {
  items: () => DropdownMenuItem[];
  open: () => void;
}
const offers = new Map<Element, Offer>();
/** A section's plus: what it can add is found too, before any row for it is there. */
export const offer = (at: Element, o: Offer): (() => void) => (offers.set(at, o), () => void offers.delete(at));

const cards = new Map<Element, (part?: string) => void>();
/** What a card holds, drawn unseen: how the card is opened, on the part of it the control is in. */
export const holds = (at: Element, open: (part?: string) => void): (() => void) => (cards.set(at, open), () => void cards.delete(at));

export interface Spot {
  label: string;
  /** Its section. */
  where: string;
  /** Everything it goes by, in small letters. */
  words: string[];
  /** The row or the section; for something to add, the plus. */
  at: Element;
  add?: boolean;
  /** In a card: how to open it, and which of the rows by this name in it this is. */
  card?: { name: string; nth: number; open: () => void };
}

/** Words people use for one and the same thing, here or in another tool. */
const LIKE: readonly string[][] = [
  ["radius", "corner", "corners", "rounded", "round", "border radius"],
  ["tracking", "letter spacing", "space between letters", "letters", "kerning"],
  ["leading", "line height", "line spacing"],
  ["drop shadow", "shadow", "box shadow", "elevation", "glow", "inner shadow"],
  ["stroke", "border", "outline", "edge"],
  ["background", "fill", "colour", "color", "paint", "gradient"],
  ["typeface", "font", "font family", "type"],
  ["bold", "weight", "font weight", "thickness"],
  ["opacity", "transparency", "see-through", "alpha", "fade"],
  ["auto layout", "flex", "flow", "layout", "stack", "row", "column", "grid"],
  ["gap", "space between", "gutter", "spacing", "between"],
  ["padding", "inset", "inner space"],
  ["margin", "around", "outer space"],
  ["rotate", "rotation", "turn", "angle"],
  ["flip", "mirror"],
  ["blur", "backdrop", "frosted", "glass", "softness"],
  ["blend", "blend mode", "multiply", "mix"],
  ["clip", "overflow", "cut off", "crop", "clip content", "scroll"],
  ["animation", "motion", "animate", "transition", "appear"],
  ["constraints", "holds to", "pin", "sticky", "fixed", "position"],
  ["z-index", "layer", "stacking", "on top"],
  ["align", "alignment", "line up", "centre", "center"],
  ["distribute", "same space", "spread out", "tidy"],
  ["width", "size", "w"],
  ["height", "size", "h"],
  ["min width", "max width", "min height", "max height", "at least", "at most", "smallest and largest"],
  ["aspect ratio", "shape", "ratio", "proportion"],
  ["uppercase", "capitals", "case", "small caps"],
  ["underline", "strikethrough", "decoration", "line"],
  ["truncate", "ellipsis", "line clamp", "cut after"],
  ["mask", "clip path", "fades", "cut to"],
  ["image", "picture", "photo", "background image"],
  ["preset", "screen", "device", "frame size", "phone", "tablet", "desktop"],
  ["guides", "layout grid", "columns", "rulers", "lines"],
  ["export", "download", "save", "png", "svg", "pdf"],
  ["css", "other styles", "custom", "cursor", "code"],
  ["variant", "component", "instance", "property"],
  ["mesh", "gradient", "soft colours"],
  ["pattern", "stripes", "dots", "checks", "texture"],
  ["exposure", "brightness", "lighten", "darken"],
  ["adjust", "contrast", "saturation", "warmth", "photo filter"],
  ["dashes", "dash", "dashed", "dotted"],
  ["arrow", "arrows", "arrowhead", "line end", "at the start of the line", "at the end of the line"],
  ["rename", "name", "number them"],
  ["words", "text", "content", "copy"],
];
const small = (t: string) => t.toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();
const starts = (w: string, q: string) => w.startsWith(q) || w.includes(` ${q}`) || w.includes(`-${q}`);

/** The best of them first. `limit`: as many as a list beside the field holds. */
export function findIn(spots: readonly Spot[], typed: string, limit = 9): Spot[] {
  const q = small(typed);
  if (!q) return [];
  const like = LIKE.filter((g) => g.some((w) => w === q || (q.length > 2 && starts(w, q))));
  const score = (s: Spot): number => {
    const label = small(s.label);
    if (label === q) return 0;
    if (label.startsWith(q)) return 1;
    if (starts(label, q)) return 2;
    if (s.words.some((w) => starts(w, q))) return 3;
    // "drop shadow": all that was said, in any order.
    if (q.includes(" ") && q.split(" ").every((p) => s.words.some((w) => starts(w, p)))) return 4;
    const near = like.findIndex((g) => g.some((w) => w.length > 1 && (label === w || s.words.includes(w))));
    if (near >= 0) return 5;
    if (like.some((g) => g.some((w) => w.length > 3 && s.words.some((x) => starts(x, w))))) return 6;
    return q.length > 2 && s.words.some((w) => w.includes(q)) ? 7 : 9;
  };
  return spots
    .map((s, i) => ({ s, i, n: score(s) + (s.add ? 0.5 : s.card ? 0.3 : 0) }))
    .filter((x) => x.n < 9)
    .sort((a, b) => a.n - b.n || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.s);
}

const ROWS = ".dz-row, .dzi-other, .dz-arrange";
const UNSEEN = ".dz-unseen";
/** What a row is called, and all else in it that has a name. What is in the card it opens is the card's. */
function sayRow(row: Element): { said: string; names: string[] } {
  const card = row.closest(UNSEEN);
  const mine = (q: string) => [...row.querySelectorAll(q)].filter((x) => x.closest(UNSEEN) === card);
  const names = mine("[aria-label]").map((x) => x.getAttribute("aria-label")!).filter((n) => n && !/^(Move|Hide|Show|Remove) /.test(n));
  return { said: (mine(".dz-lab, :scope > span")[0]?.textContent ?? "").trim() || row.getAttribute("aria-label") || names[0] || "", names };
}
/** What there is to find in the panel as it stands. */
export function spotsIn(panel: Element): Spot[] {
  const out: Spot[] = [];
  for (const sec of panel.querySelectorAll(".dz-sec")) {
    const where = sec.querySelector("h3")?.textContent?.trim() ?? "";
    if (where) out.push({ label: where, where: "", words: [small(where)], at: sec });
    // A row of buttons under no name of its own: each is one to find.
    else for (const b of sec.querySelectorAll("button[aria-label]")) out.push({ label: b.getAttribute("aria-label")!.split(".")[0]!, where: "", words: [small(b.getAttribute("aria-label")!)], at: b });
    // Beside its name: hide it, take it out of the flow. The plus says for itself what it adds.
    for (const b of sec.querySelectorAll(".dz-sec-head button[aria-label]")) {
      const label = b.getAttribute("aria-label")!.split(".")[0]!;
      if (![...offers.keys()].some((x) => x.contains(b))) out.push({ label, where, words: [small(label)], at: b });
    }
    const nth = new Map<string, number>();
    for (const row of sec.querySelectorAll<HTMLElement>(ROWS)) {
      const { said, names } = sayRow(row);
      if (!said) continue;
      const spot: Spot = { label: said, where, words: [...new Set([said, ...names].map(small))], at: row };
      const card = row.closest<HTMLElement>(UNSEEN);
      const open = card && cards.get(card);
      // A card opened from a card is two steps away: the first of them is what is found.
      if (card && (!open || card.parentElement?.closest(UNSEEN))) continue;
      if (card && open) {
        const name = card.dataset.card!;
        const part = row.closest<HTMLElement>("[data-part]")?.dataset.part;
        const key = `${[...sec.querySelectorAll(UNSEEN)].indexOf(card)} ${part ?? ""} ${said}`;
        nth.set(key, (nth.get(key) ?? -1) + 1);
        // The row that opens it says the same: "Fades", then "Fades" in its card.
        Object.assign(spot, { where: name, card: { name, nth: nth.get(key)!, open: () => open(part) } });
      }
      out.push(spot);
    }
    for (const [at, o] of offers)
      if (sec.contains(at)) for (const i of o.items()) if (!i.checked && !i.submenu && !i.disabled) out.push({ label: i.label, where: where || "Add", words: [small(i.label), ...(i.description ? [small(i.description)] : [])], at, add: true });
  }
  return out;
}

const lit = new WeakMap<Element, number>();
/** Opens what holds it, brings it into view, lights it for a moment and puts the focus on it. */
export function goToSpot(s: Spot): void {
  const sec = s.at.closest<HTMLElement>(".dz-sec");
  if (sec?.dataset.folded !== undefined) sec.querySelector<HTMLElement>(".dz-fold")?.click();
  requestAnimationFrame(() => {
    setFinding(false);
    if (s.card) {
      const { name, nth, open } = s.card;
      open();
      // The card takes the focus as it opens, and gives it on to the row.
      return void setTimeout(() => {
        const card = [...document.querySelectorAll('.dz-ins [role="dialog"]')].find((d) => d.getAttribute("aria-label") === name && d.getClientRects().length) ?? sec;
        const row = card && [...card.querySelectorAll(ROWS)].filter((r) => sayRow(r).said === s.label)[nth];
        if (row) light(row);
      }, 80);
    }
    const row = s.at;
    if (s.add) {
      offers.get(row)?.open();
      // The menu is there after the next two frames; its item is where the arrow keys go on from.
      row.scrollIntoView({ block: "center" });
      return void setTimeout(() => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((m) => m.textContent?.startsWith(s.label))?.focus(), 60);
    }
    light(row);
  });
}
function light(row: Element): void {
  row.scrollIntoView({ block: row.closest('[role="dialog"]') ? "nearest" : "center" });
  row.setAttribute("data-found", "");
  clearTimeout(lit.get(row));
  lit.set(row, window.setTimeout(() => row.removeAttribute("data-found"), 1600));
  const to = row.matches("button") ? (row as HTMLElement) : row.querySelector<HTMLElement>(".dz-ctl :is(input, textarea, button, [tabindex='0']), .dz-rows :is(input, textarea, button), :scope.dz-arrange button");
  to?.focus({ preventScroll: true });
  // Ready to be typed over, as a press on it leaves it.
  if (to instanceof HTMLInputElement) to.select();
}

export const FIND_ID = "dz-find";
/** From its key: the field takes the focus as soon as the panel is there. */
export function focusFinder(tries = 10): void {
  const el = document.getElementById(FIND_ID) as HTMLInputElement | null;
  if (el) el.focus(), el.select();
  else if (tries) setTimeout(() => focusFinder(tries - 1), 40);
}
