/** The sizes a frame can be given by name, a frame turned on its side, and copies of one at other widths beside it. */
import type { DesignDoc, DesignFrame } from "../../design-model.js";
import { duplicate, setFrame } from "../../design-ops.js";
import { isPlaced, longhands } from "./inspect-values.js";

export interface Screen {
  name: string;
  w: number;
  h: number;
  /** The group it is in. */
  of: string;
}
const group = (of: string, all: readonly (readonly [name: string, w: number, h: number])[]): Screen[] => all.map(([name, w, h]) => ({ name, w, h, of }));
/** Paper is as large as it prints: 96 to an inch, as the PDF is made (export-files.ts). */
export const SCREENS: readonly Screen[] = [
  ...group("Phone", [
    ["Phone", 390, 844], ["Small phone", 360, 800], ["iPhone 17", 402, 874], ["iPhone 17 Pro Max", 440, 956], ["iPhone Air", 420, 912], ["iPhone 16", 393, 852], ["iPhone 16 Plus", 430, 932], ["iPhone SE", 375, 667], ["Android", 412, 917], ["Galaxy S25", 360, 780],
  ]),
  ...group("Tablet", [
    ["Tablet", 834, 1112], ["iPad mini", 744, 1133], ["iPad", 820, 1180], ["iPad Pro 11", 834, 1210], ["iPad Pro 13", 1032, 1376], ["Android tablet", 800, 1280], ["Surface Pro", 1440, 960],
  ]),
  ...group("Laptop", [
    ["Laptop", 1280, 800], ["MacBook Air 13", 1470, 956], ["MacBook Pro 14", 1512, 982], ["MacBook Pro 16", 1728, 1117], ["Windows laptop", 1366, 768], ["Large laptop", 1536, 864],
  ]),
  ...group("Desktop", [["Desktop", 1440, 900], ["Tall desktop", 1440, 1024], ["Full HD", 1920, 1080], ["Large desktop", 2560, 1440]]),
  ...group("Watch", [["Apple Watch 42", 187, 223], ["Apple Watch 46", 208, 248], ["Apple Watch Ultra", 205, 251], ["Round watch", 192, 192]]),
  ...group("Social", [
    ["Square post", 1080, 1080], ["Portrait post", 1080, 1350], ["Story or reel", 1080, 1920], ["Link preview", 1200, 630], ["X post", 1600, 900], ["X header", 1500, 500], ["LinkedIn cover", 1584, 396], ["Facebook cover", 820, 312], ["YouTube thumbnail", 1280, 720], ["YouTube banner", 2560, 1440], ["Pinterest pin", 1000, 1500],
  ]),
  ...group("Slides", [["Slide 16:9", 1920, 1080], ["Slide 4:3", 1024, 768]]),
  ...group("Paper", [["A4", 794, 1123], ["A3", 1123, 1587], ["A5", 559, 794], ["A6", 397, 559], ["Letter", 816, 1056], ["Legal", 816, 1344], ["Tabloid", 1056, 1632], ["Business card", 336, 192], ["Postcard", 576, 384]]),
];
const small = (t: string) => t.toLowerCase().replace(/[×*]/g, "x").replace(/\s+/g, " ").trim();
/** By its name, its group, or its size as "390", "390x844" or "390 844". */
export function screensFor(typed: string): Screen[] {
  const q = small(typed);
  if (!q) return [...SCREENS];
  return SCREENS.filter((s) => {
    const said = small(`${s.of} ${s.name} ${s.w}x${s.h} ${s.w} ${s.h}`);
    return q.replace(/ ?x ?/g, "x").split(" ").every((p) => said.includes(p));
  });
}
/** "390 x 844", typed where a name would be: a size of one's own. */
export function sizeIn(typed: string): { w: number; h: number } | null {
  const m = /^\s*(\d{1,5})\s*(?:[x×*, ]|by)\s*(\d{1,5})\s*$/i.exec(typed);
  const [w, h] = [Number(m?.[1]), Number(m?.[2])];
  return m && w >= 8 && h >= 8 && w <= 20_000 && h <= 20_000 ? { w, h } : null;
}
/** What this size is called: `last` says which, of two of one size. */
export function screenOf(w: number | null, h: number | null, last?: string): { screen: Screen; turned: boolean } | null {
  if (!w || !h) return null;
  const is = (a: number, b: number) => SCREENS.filter((s) => s.w === a && s.h === b);
  const [as, side] = [is(w, h), is(h, w)];
  const screen = as.find((s) => s.name === last) ?? as[0];
  if (screen) return { screen, turned: false };
  return side.length ? { screen: side.find((s) => s.name === last) ?? side[0]!, turned: true } : null;
}

export const WIDTHS = [
  { name: "phone", w: 390 },
  { name: "tablet", w: 834 },
  { name: "desktop", w: 1440 },
] as const;
const GAP = 80;
/** Copies at phone, tablet and desktop width, each as tall as it comes to (or as it was, round things placed by hand), in a line to the right of it. `measured`: how large one that hugs is. */
export function atWidths(doc: DesignDoc, id: string, measured?: { w: number; h: number }): { doc: DesignDoc; frames: string[] } {
  const f = doc.frames.find((x) => x.id === id);
  if (!f) return { doc, frames: [] };
  const wide = (x: DesignFrame) => x.w ?? (x === f ? measured?.w : undefined) ?? 400;
  const tall = (x: DesignFrame) => x.h ?? (x === f ? measured?.h : undefined) ?? 1200;
  let at = f.x + wide(f) + GAP;
  // Past whatever already lies in the way, to the right of it.
  for (const o of [...doc.frames].sort((a, b) => a.x - b.x)) if (o !== f && o.y < f.y + tall(f) && f.y < o.y + tall(o) && o.x + wide(o) > at - GAP) at = Math.max(at, o.x + wide(o) + GAP);
  // What is placed by hand takes no room, so a frame round it wouldn't know how tall to be.
  const placed = f.root.children.some((c) => isPlaced(longhands(c.style).position));
  let next = doc;
  const frames: string[] = [];
  for (const { name, w } of WIDTHS) {
    if (w === Math.round(wide(f))) continue;
    const made = duplicate(next, { frame: id, nodes: [] });
    const copy = made.sel.frame;
    if (!copy || copy === id) continue;
    next = setFrame(made.doc, copy, { name: `${f.name}, ${name}`, x: at, y: f.y, w, h: placed ? f.h : null });
    frames.push(copy);
    at += w + GAP;
  }
  return { doc: next, frames };
}
