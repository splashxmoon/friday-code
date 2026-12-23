// The Fill, Pictures and Stroke parts of the design panel, without a browser: ways of writing a colour, contrast, patterns, meshes and
// where a gradient's handles stand (src/client/design/inspect-colour-math.ts, inspect-fills.ts, inspect-ground.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { codeOf } from "../src/design-code.js";
import { cleanFrames, findNode, readHtml, writeHtml, type DesignDoc, type DNode, type StackItem } from "../src/design-model.js";
import { originOf, PLAIN_LOOK, readLook, tonePixels, turned, withOrigin, withoutOrigin, writeLook } from "../src/design-pictures.js";
import { stackOf, withStack } from "../src/design-stack.js";
import { contrast, fromOklch, nearestPass, notationOf, partOf, partsOf, pasted, saidParts, tokenName, toOklch, withPart, worst, writeColor, writeParts } from "../src/client/design/inspect-colour-math.js";
import { alongAt, dressed, endTo, evenly, fade, fillsOf, lineAt, moveFill, pointAt, putFill, readPattern, shownOf, writePattern, writeSpot, type Pattern } from "../src/client/design/inspect-fills.js";
import { restack, styleIn } from "../src/client/design/inspect-desk.js";
import { dashed, dashesOf, headOf, lineOff, lineOn, onEdge, readDashes, setHead, sit, writeDashes } from "../src/client/design/inspect-lines.js";
import { cutsOf, fitOf, picOf, placeOf } from "../src/client/design/inspect-picture.js";
import { laid } from "../src/client/design/inspect-ground.js";
import { bookOf, readBlend, readColor, toHex } from "../src/client/design/inspect-values.js";

const book = bookOf([{ name: "--brand", value: "#ff0000", kind: "color" }]);
const rgb = (v: string) => readColor(v, book)!;
const WHITE = rgb("#fff");

test("a colour goes through every notation and comes back as it was", () => {
  for (const hex of ["#f06a3c", "#000000", "#ffffff", "#2f6bdf", "#00a86b", "#808080", "#0a5c3680"])
    for (const how of ["hex", "rgb", "hsb", "oklch", "hsl"] as const) {
      const back = rgb(writeColor(rgb(hex), how));
      const was = rgb(hex);
      // Whole percents of HSL and HSB are coarser than 256 steps: two or three off is as near as they get.
      for (const k of ["r", "g", "b"] as const) assert.ok(Math.abs(back[k] - was[k]) <= 3, `${hex} as ${how}: ${writeColor(was, how)} is ${toHex(back)}`);
      assert.ok(Math.abs(back.a - was.a) < 0.01);
    }
  assert.equal(writeColor(rgb("#f06a3c"), "rgb"), "rgb(240 106 60)");
  assert.equal(writeColor(rgb("#f06a3c80"), "hsl"), "hsl(15 86% 59% / 50%)");
  assert.deepEqual(saidParts("oklch(68.5% 0.172 40.2)", "oklch"), [68.5, 0.172, 40.2], "shown to the letter");
  assert.deepEqual(saidParts("rgba(1, 2, 3, .5)", "rgb"), [1, 2, 3]);
  assert.equal(saidParts("rgb(var(--x))", "rgb"), null);
  assert.equal(notationOf("hsla(1, 2%, 3%, 1)"), "hsl");
  assert.equal(notationOf("coral"), null);
  assert.deepEqual(partsOf(rgb("#ff0000"), "hsb"), [0, 100, 100]);
  assert.equal(writeParts([120, 100, 50], 1, "hsb"), "#008000");
});
test("OKLCH out of a screen's reach loses strength, not its light or its hue", () => {
  const [L, , H] = toOklch(fromOklch(0.7, 0.4, 150));
  assert.ok(Math.abs(L - 0.7) < 0.01 && Math.abs(H - 150) < 2, `${L} ${H}`);
});
test("how much of a colour shows: a token stays a token", () => {
  assert.equal(withPart("var(--brand)", 0.5, book), "color-mix(in srgb, var(--brand) 50%, transparent)");
  assert.equal(partOf("color-mix(in srgb, var(--brand) 50%, transparent)", book), 0.5);
  assert.equal(withPart("color-mix(in srgb, var(--brand) 50%, transparent)", 1, book), "var(--brand)");
  assert.equal(withPart("hsl(var(--primary) / 50%)", 0.2, book), "color-mix(in srgb, hsl(var(--primary)) 20%, transparent)");
  assert.equal(withPart("color-mix(in srgb, hsl(var(--primary)) 20%, transparent)", 1, book), "hsl(var(--primary))");
  assert.equal(withPart("#ff0000", 0.5, book), "#ff000080");
  assert.equal(withPart("rgb(1 2 3)", 0.5, book), "rgb(1 2 3 / 50%)");
  assert.equal(withPart("coral", 0.5, book), "#ff7f5080");
});
test("contrast, and the least change that passes", () => {
  assert.equal(contrast(WHITE, rgb("#000")), 21);
  assert.ok(Math.abs(contrast(rgb("#777777"), WHITE) - 4.48) < 0.01);
  const grey = nearestPass(rgb("#8a8a8a"), [WHITE], WHITE, 4.5)!;
  assert.ok(contrast(grey, WHITE) >= 4.5 && contrast(grey, WHITE) < 4.75, toHex(grey));
  const [, , was] = toOklch(rgb("#f06a3c"));
  const fixed = nearestPass(rgb("#f06a3c"), [WHITE], WHITE, 4.5)!;
  assert.ok(Math.abs(toOklch(fixed)[2] - was) < 3, "its hue is kept");
  // What is behind is changed for the words on it.
  const back = nearestPass(rgb("#f06a3c"), [WHITE], WHITE, 4.5, true)!;
  assert.ok(worst(back, [WHITE], WHITE, true) >= 4.5);
  // Between black and white at once nothing reaches 7.
  assert.equal(nearestPass(rgb("#888"), [WHITE, rgb("#000")], WHITE, 7), null);
  assert.deepEqual(nearestPass(rgb("#000"), [WHITE], WHITE, 7), rgb("#000"));
});
test("what is behind: colours over each other, a gradient's ends, a picture until something covers it", () => {
  const start = { colors: [WHITE], picture: false };
  const half = laid(start, { "background-color": "rgba(0, 0, 0, 0.5)" });
  assert.equal(Math.round(half.colors[0]!.r), 128);
  const pic = laid(start, { "background-image": 'url("data:image/png;base64,AA")' });
  assert.equal(pic.picture, true);
  assert.equal(laid(pic, { "background-color": "rgb(1, 2, 3)" }).picture, false);
  assert.equal(laid(start, { "background-image": "linear-gradient(rgb(255, 0, 0) 0%, rgb(0, 255, 0) 50%, rgb(0, 0, 0) 100%)" }).colors.length, 2);
});
test("names and pastes", () => {
  assert.equal(tokenName("Brand Red"), "--color-brand-red");
  assert.equal(tokenName("--ink"), "--ink");
  assert.equal(tokenName("color-x"), "--color-x");
  assert.equal(tokenName(" !! "), "");
  assert.equal(pasted("color: rgb(1, 2, 3);"), "rgb(1, 2, 3)");
});

const P = (p: Partial<Pattern>): Pattern => ({ kind: "dots", size: 3, gap: 13, turn: 0, color: "#112233", back: "transparent", ...p });
test("every pattern is read back as it was written, by itself and through an element's style", () => {
  for (const p of [P({}), P({ turn: 45 }), P({ turn: 45, size: 2.5, gap: 7.5 }), P({ kind: "lines", turn: 45, back: "var(--brand)" }), P({ kind: "lines", turn: 200 }), P({ kind: "grid", size: 1, gap: 23 }), P({ kind: "grid", turn: 30, back: "rgb(1 2 3 / 50%)" }), P({ kind: "checks", size: 12, gap: 0, back: "#fff" }), P({ kind: "crosses", size: 9, gap: 15, back: "#eee" }), ...(["dots", "lines", "grid", "checks", "crosses"] as const).map((kind) => P({ kind, size: 9, gap: kind === "checks" ? 0 : 15, color: "#00000040", back: "#ffffff" })), P({ turn: 45, color: "#00000040", back: "var(--brand)" })]) {
    const items = writePattern(p);
    assert.deepEqual(readPattern(items)?.pattern, p, JSON.stringify(items));
    const { style } = withStack({}, "background", [...items, { value: "#ffffff" }]);
    const back = stackOf({ style: Object.fromEntries(Object.entries(style).filter(([, v]) => v !== null)) as Record<string, string> }, "background")!;
    const fills = fillsOf(back);
    assert.deepEqual([fills.length, fills[0]!.kind, fills[0]!.pattern, fills[1]!.kind], [2, "Pattern", p, "Colour"]);
  }
  assert.equal(readPattern([{ value: "repeating-linear-gradient(45deg, #000 0px 1px, #fff 1px 3px, #f00 3px 5px)" }]), null, "one with more in it is left alone");
  assert.equal(readPattern([{ value: "radial-gradient(circle, red 1px, blue 9px)", more: { size: "16px 16px" } }]), null);
});
test("marks that are see-through stand on the colour between them, not on the fill below", () => {
  const p = P({ kind: "crosses", size: 9, gap: 15, color: "#00000040", back: "#ffffff" });
  const items = writePattern(p);
  assert.equal(items.length, 3);
  assert.equal(items[2]!.value, "linear-gradient(#ffffff 0%, #ffffff 100%)");
  assert.ok(items.slice(0, 2).every((i) => i.value.includes("transparent 0deg")), "both bars are the mark's colour and nothing else");
  assert.equal(writePattern({ ...p, color: "#000000" }).length, 2, "marks that cover need no more");
  // Let through as a whole, it is written as it was, so half of it is half.
  assert.equal(writePattern({ ...p, color: "#00000080", back: "#ffffff80" }).length, 2);
  // A plain colour right under a pattern stays a fill of its own.
  const bare = writePattern({ ...p, back: "transparent" });
  assert.deepEqual(fillsOf([...bare, { value: "linear-gradient(#ffffff, #ffffff)" }, { value: "#ff0000" }]).map((f) => f.count), [2, 1, 1]);
});
test("a mesh is one fill, moved and changed as one", () => {
  const spots = [{ x: 10, y: 20, far: 60, color: "#ff0000" }, { x: 80, y: 20, far: 60, color: "var(--brand)" }, { x: 50, y: 90, far: 50, color: "#0000ff" }];
  const mesh = spots.map((s): StackItem => ({ value: writeSpot(s) }));
  const all: StackItem[] = [{ value: "#00000033" }, ...mesh, { value: "#ffffff" }];
  const fills = fillsOf(all);
  assert.deepEqual(fills.map((f) => [f.kind, f.from, f.count]), [["Colour", 0, 1], ["Mesh", 1, 3], ["Colour", 4, 1]]);
  assert.deepEqual(fills[1]!.spots, spots);
  assert.deepEqual(moveFill(all, 1, 0), [...mesh, all[0], all[4]]);
  assert.deepEqual(putFill(all, 1, [{ value: "red" }]), [all[0], { value: "red" }, all[4]]);
});
test("a fill let through and back again is what it was", () => {
  const item: StackItem = { value: "linear-gradient(90deg, #ff0000 0%, #0000ff80 100%)" };
  const f = fillsOf([item])[0]!;
  assert.equal(shownOf(f, book), 1);
  const low = fade(f, 0.01, book);
  assert.ok(shownOf(fillsOf(low)[0]!, book)! < 0.02);
  assert.deepEqual(fade(fillsOf(low)[0]!, 1, book), [item]);
  const dots = dressed(writePattern(P({ back: "#ffffff" })), { value: "", more: { "blend-mode": "multiply" } });
  const half = fade(fillsOf(dots)[0]!, 0.5, book);
  assert.deepEqual([half[0]!.more!["blend-mode"], fillsOf(half)[0]!.pattern!.color], ["multiply", "#11223380"]);
});
test("a gradient's handles: where they stand, and what dragging one does", () => {
  const b = readBlend("linear-gradient(90deg, #000 0%, #fff 100%)")!;
  assert.deepEqual(Object.values(pointAt(b, 0, 200, 100)!).map(Math.round), [0, 50]);
  const down = endTo(b, "end", { x: 100, y: 150 }, 200, 100);
  assert.equal(down.angle, 180);
  assert.deepEqual(down.stops.map((s) => s.at), [0, 150], "the other end stays as far along, and this one goes past the edge");
  const back = endTo(down, "end", { x: 200, y: 50 }, 200, 100);
  assert.deepEqual([back.angle, back.stops.map((s) => s.at)], [90, [0, 100]]);
  const round = readBlend("radial-gradient(circle at 50% 50%, #000, #fff)")!;
  assert.equal(alongAt(round, pointAt(round, 40, 200, 100)!, 200, 100), 40);
  const about = readBlend("conic-gradient(from 90deg, #000, #fff)")!;
  assert.ok(Math.abs(alongAt(about, pointAt(about, 25, 200, 100)!, 200, 100) - 25) < 0.3);
  assert.deepEqual(evenly([{ color: "a", at: 3 }, { color: "b", at: 4 }, { color: "c", at: 90 }]).map((s) => s.at), [0, 50, 100]);
});
test("the line round a box is told from its fills", () => {
  const line: StackItem = { value: "linear-gradient(90deg, #000 0%, #fff 100%)", more: { origin: "border-box" } };
  assert.equal(lineAt([{ value: "#fff", more: { clip: "padding-box" } }, line]), 1);
  assert.equal(lineAt([{ value: "#fff" }, line]), -1);
  assert.equal(fillsOf([{ value: "#fff", more: { clip: "padding-box" } }, line]).length, 1);
});

// ── Pictures ──

test("how a picture was adjusted is said in its address, and taken out of code that leaves", () => {
  const look = { ...PLAIN_LOOK, exposure: 12, contrast: -100, warmth: 7, turn: 3, flipX: true, shown: 40 };
  assert.equal(writeLook(PLAIN_LOOK), "");
  assert.equal(writeLook(look), "e12.c-100.w7.r3.x1.o40");
  assert.deepEqual(readLook(writeLook(look)), look);
  assert.deepEqual(readLook("e900.zz.r1"), { ...PLAIN_LOOK, exposure: 100, turn: 1 });
  const from = `a${"0f".repeat(10)}`;
  const url = withOrigin("data:image/webp;base64,AAAA", from, "e12");
  assert.deepEqual(originOf(url), { from, look: "e12" });
  assert.equal(withoutOrigin(url), "data:image/webp;base64,AAAA");
  assert.equal(withoutOrigin("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
  // Four turns are none, whichever way it is flipped.
  assert.deepEqual([1, 2, 3, 4].reduce((l) => turned(l), look), look);
});
test("each slider does what it says, and nothing at nought", () => {
  const px = (r: number, g: number, b: number, to: Partial<typeof PLAIN_LOOK>) => ((d) => (tonePixels(d, { ...PLAIN_LOOK, ...to }), [...d]))(new Uint8ClampedArray([r, g, b, 200]));
  const light = (v: number[]) => v[0]! + v[1]! + v[2]!;
  assert.ok(px(120, 90, 200, {}).every((v, i) => Math.abs(v - [120, 90, 200, 200][i]!) <= 1));
  assert.ok(light(px(120, 90, 200, { exposure: 40 })) > 450 && light(px(120, 90, 200, { exposure: -40 })) < 370);
  assert.ok(px(200, 200, 200, { contrast: 50 })[0]! > 210 && px(60, 60, 60, { contrast: 50 })[0]! < 50);
  assert.deepEqual(new Set(px(120, 90, 200, { saturation: -100 }).slice(0, 3)).size, 1, "no colour left");
  assert.ok(((v) => v[0]! > v[2]!)(px(128, 128, 128, { warmth: 50 })) && ((v) => v[0]! < v[2]!)(px(128, 128, 128, { warmth: -50 })));
  assert.ok(((v) => v[1]! < v[0]!)(px(128, 128, 128, { tint: 50 })) && ((v) => v[1]! > v[0]!)(px(128, 128, 128, { tint: -50 })));
  const [dark, bright] = [20, 235];
  assert.ok(px(dark, dark, dark, { shadows: 80 })[0]! - dark > 10 && Math.abs(px(bright, bright, bright, { shadows: 80 })[0]! - bright) < 4);
  assert.ok(bright - px(bright, bright, bright, { highlights: -80 })[0]! > 30 && Math.abs(px(dark, dark, dark, { highlights: -80 })[0]! - dark) < 3);
  // Lighter in stays lighter out, however far the two are pulled: no bands turned inside out.
  for (const to of [{ highlights: 100, shadows: 100 }, { highlights: -100, shadows: -100 }, { highlights: -100, shadows: 100 }]) {
    const row = Array.from({ length: 256 }, (_, n) => px(n, n, n, to)[0]!);
    assert.ok(row.every((v, i) => !i || v >= row[i - 1]! - 1), JSON.stringify(to));
  }
});
test("how a picture sits, and a crop by numbers", () => {
  assert.deepEqual([undefined, { size: "cover" }, { size: "150% auto", repeat: "no-repeat" }, { size: "80px auto" }, { repeat: "no-repeat" }, { size: "100% 100%" }].map((m) => fitOf(m as Record<string, string> | undefined)), ["tile", "cover", "crop", "tile", "own", "stretch"]);
  assert.deepEqual(placeOf("top left"), { x: 0, y: 0 });
  const cuts = { left: 10, right: 20, top: 0, bottom: 25 };
  const back = cutsOf(picOf(cuts));
  for (const k of ["left", "right", "top", "bottom"] as const) assert.ok(Math.abs(back[k] - cuts[k]) < 1e-9);
});

// ── Lines ──

const n = (id: string, tag: string, style: Record<string, string> = {}, children: DNode[] = [], attrs: Record<string, string> = {}): DNode => ({ id, tag, attrs, style, children });
const docOf = (root: DNode): DesignDoc => ({ frames: [{ id: "f1", name: "F", x: 0, y: 0, w: 300, h: null, root }], tokens: [] }) as unknown as DesignDoc;
let made = 0;
const newId = () => `nmade${made++}`;
test("where a line sits, and back again", () => {
  const border = styleIn(n("a", "div", { border: "3px dashed #f00" }), null);
  const middle = sit(border, "border", "middle");
  assert.deepEqual([middle["outline-width"], middle["outline-style"], middle["outline-color"], middle["outline-offset"], middle["border-top-width"]], ["3px", "dashed", "#f00", "-1.5px", null]);
  assert.ok(onEdge(middle as Record<string, string>) && !onEdge({ "outline-width": "3px", "outline-offset": "0px" }));
  assert.equal(sit(border, "border", "outside")["outline-offset"], null);
  const inside = sit(middle as Record<string, string>, "outline", "inside");
  assert.deepEqual([inside["border-left-width"], inside["border-left-color"], inside["outline-width"]], ["3px", "#f00", null]);
  assert.equal(sit({ "outline-width": "var(--w)" }, "outline", "middle")["outline-offset"], "calc(var(--w) / -2)");
});
test("a gradient round a box, its fills kept inside it, and taken off again", () => {
  const doc = docOf(n("a", "div", { "background-color": "#ffffff", border: "2px solid #ff0000" }));
  const on = lineOn(doc, "a", null, book);
  const style = on.frames[0]!.root.style;
  const items = stackOf({ style }, "background")!;
  assert.equal(lineAt(items), 1);
  assert.equal(items[0]!.more!.clip, "padding-box");
  assert.equal(fillsOf(items)[0]!.kind, "Colour");
  assert.match(styleIn(on.frames[0]!.root, null)["border-top-color"]!, /transparent/);
  const off = styleIn(lineOff(on, "a", null, false).frames[0]!.root, null);
  assert.deepEqual([off["background-color"], off["background-image"], off["border-top-color"], off["border-top-width"]], ["#ffffff", undefined, "#ff0000", "2px"]);
  const faint = lineOn(docOf(n("a", "div", { "background-color": "#ffffff", "border-top-width": "1px", "border-top-style": "solid", "border-top-color": "#8888884d", "border-right-width": "1px", "border-right-style": "solid", "border-right-color": "#8888884d", "border-bottom-width": "1px", "border-bottom-style": "solid", "border-bottom-color": "#8888884d", "border-left-width": "1px", "border-left-style": "solid", "border-left-color": "#8888884d" })), "a", null, book).frames[0]!.root;
  assert.match(faint.style["background-image"]!, /#2f6bdf/i, "a border's faint first grey isn't what a gradient starts from");
  assert.doesNotMatch(faint.style["background-image"]!, /888888/);
  assert.equal(lineOn(docOf(n("a", "div")), "a", null, book).frames[0]!.root.style["background-image"], undefined, "nothing to sit round");
});
test("dashes are read and written", () => {
  assert.deepEqual([readDashes("4, 2"), readDashes("4px 2px 1"), readDashes("none"), readDashes("5% 2")], [[4, 2], [4, 2, 1], [], null]);
  assert.equal(writeDashes([0, 0]), "none", "no line at all is not a pattern");
  assert.deepEqual([dashesOf("", ""), dashesOf("4 2", ""), dashesOf("0 6", "round"), dashesOf("1 2 3", ""), dashesOf("var(--d)", "")], ["none", "dashed", "dotted", "own", "own"]);
  assert.equal(dashesOf(dashed("dotted", 2)["stroke-dasharray"]!, "round"), "dotted");
});
test("a head at a line's end is kept in its drawing, once, and goes with the last line that has it", () => {
  const svg = n("nsvg1", "svg", { stroke: "#000" }, [n("npath", "path", {}, [], { d: "M0 0L9 9" }), n("nline", "line", {}, [], { x2: "9" })], { viewBox: "0 0 24 24" });
  const two = setHead(setHead(docOf(n("nroot", "div", {}, [svg])), "npath", "end", "arrow", newId), "nline", "start", "arrow", newId);
  const drawing = findNode(two.frames[0]!.root, "nsvg1")!;
  assert.deepEqual(drawing.children.map((c) => c.tag), ["defs", "path", "line"]);
  assert.equal(drawing.children[0]!.children.length, 1);
  assert.equal(headOf(findNode(two.frames[0]!.root, "npath")!.style["marker-end"]!), "arrow");
  // Saved, opened, and written as HTML and read again.
  assert.equal(findNode(cleanFrames([{ ...two.frames[0]!, id: "fdraw1" }])[0]!.root, "nsvg1")!.children[0]!.children[0]!.attrs.refX, "7.4");
  assert.match(writeHtml(two.frames[0]!.root), /<marker[^>]* id="line-end-arrow"[^>]* refX="7.4"/);
  assert.match(writeHtml(readHtml(writeHtml(two.frames[0]!.root))[0]!), /<marker[^>]* markerWidth="5"/);
  const none = setHead(setHead(two, "npath", "end", "", newId), "nline", "start", "", newId);
  assert.deepEqual(findNode(none.frames[0]!.root, "nsvg1")!.children.map((c) => c.tag), ["path", "line"]);
});

// ── The code a thread gets ──

test("everything the panel writes is in the code, in React, HTML and Tailwind", () => {
  const id = `a${"0f".repeat(10)}`;
  const line = lineOn(docOf(n("a", "div", { "background-color": "#ffffff", "border-radius": "12px" })), "a", null, book).frames[0]!.root;
  const pattern = restack(docOf(n("a", "div")), "a", null, "background", writePattern({ kind: "crosses", size: 9, gap: 15, turn: 0, color: "#112233", back: "#fafafa" })).frames[0]!.root.style;
  const svg = setHead(docOf(n("s", "svg", { stroke: "#123456", "stroke-width": "2", "stroke-dasharray": "4 2", "stroke-linecap": "round", "stroke-linejoin": "miter", "stroke-miterlimit": "7", "stroke-opacity": "0.5" }, [n("p", "path", { "vector-effect": "non-scaling-stroke" }, [], { d: "M0 0L9 9" })], { viewBox: "0 0 24 24" })), "p", "end", "triangle", newId).frames[0]!.root;
  const root = n("r", "div", {}, [
    line,
    n("b", "div", { ...pattern, "outline-width": "3px", "outline-style": "solid", "outline-color": "#abcdef", "outline-offset": "-1.5px" }),
    n("c", "div", { "background-image": "linear-gradient(90deg in oklch, #ff0000 0%, #0000ff 100%)", "background-blend-mode": "multiply" }),
    svg,
    n("i", "img", {}, [], { src: `asset:${id}`, alt: "" }),
  ]);
  const assets = { [id]: withOrigin("data:image/webp;base64,UklGRg==", `a${"1e".repeat(10)}`, "e10") };
  for (const kind of ["react", "html", "tailwind"] as const) {
    // A class has its spaces as underscores.
    const code = codeOf(root, kind, { doc: { tokens: [] }, assets, name: "Panel" }).replace(/_/g, " ").replace(/\s+/g, " ");
    for (const want of [/padding-box/, /border-box/, /conic-gradient\(from 270deg at/, /in oklch/, /multiply/, /-1\.5px/, /4 2/, /miterlimit/i, /non-scaling-stroke/, /url\(#line-end-triangle\)/, /<marker/, /context-stroke/, /refX=/]) assert.match(code, want, `${kind}: ${want}`);
    assert.doesNotMatch(code, /look=|from=a1e/, kind);
    if (kind === "html") assert.match(code, /src="data:image\/webp;base64,UklGRg=="/);
    else assert.match(code, /markerWidth="5"|markerWidth=/);
  }
});
