/** The right panel's pure parts: what an entry means, whose token a value is, colours, gradients, shadows, shorthands, and lining things up. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DesignToken, DNode } from "../src/design-model.js";
import { patchStyle } from "../src/design-ops.js";
import {
  alignBoxes, bookOf, canDisable, changesOf, colorsIn, flowOf, fontLabel, linedSides, lineWidth, longhands, nameOf, parseLen, patchFor, pxOf, readColor, readColorEntry, readColumns, readEntry, readBlend, readShadow,
  readSize, readVar, resolveVars, sameShadow, shared, shiftChange, showColor, showLen, sizeChange, splitTop, spreadBoxes, statesFor, sum, toHex, tokenLabel, tokenOfColor, writeColumns, writeBlend, writeLen,
  writeShadow, type Patch, type Styles,
} from "../src/client/design/inspect-values.js";

const t = (name: string, value: string, kind: DesignToken["kind"]): DesignToken => ({ name, value, kind });
const TOKENS = [
  t("--color-coral", "#F06A3C", "color"),
  t("--ink", "oklch(0.25 0.02 250)", "color"),
  t("--primary", "240 60% 50%", "color"),
  t("--rgbish", "240 106 60", "color"),
  t("--brand", "var(--color-coral)", "color"),
  t("--space-2", "8px", "space"),
  t("--space-4", "1rem", "space"),
  t("--radius-lg", "12px", "radius"),
  t("--loop-a", "var(--loop-b)", "color"),
  t("--loop-b", "var(--loop-a)", "color"),
  t("--font-display", '"Fraunces", Georgia, serif', "font"),
];
const book = bookOf(TOKENS);
const node = (over: Partial<DNode> = {}): DNode => ({ id: "n1", tag: "div", attrs: {}, style: {}, children: [], ...over });
/** What the design holds after the panel's patch, through the one function that writes it. */
const after = (style: Styles, change: Patch) => patchStyle(style, patchFor(style, change));

test("values are split outside brackets and quotes", () => {
  assert.deepEqual(splitTop("0 1px rgb(0 0 0 / 0.2)", " "), ["0", "1px", "rgb(0 0 0 / 0.2)"]);
  assert.deepEqual(splitTop('"A, B", serif', ","), ['"A, B"', "serif"]);
  assert.deepEqual(splitTop("  ", " "), []);
});

test("an entry is read as a person means it", () => {
  const cases: [string, string | null][] = [
    ["12", "12px"], ["12px", "12px"], ["1.5rem", "1.5rem"], ["50%", "50%"], ["auto", "auto"], ["AUTO", "auto"], ["=8*2", "16px"], ["8*2", "16px"], ["10 + 6/2", "13px"], ["(4+4)*2px", "16px"], ["2 * 1.5rem", "3rem"], ["-4", "-4px"], ["+3", "3px"],
    [" 7 ", "7px"], [".5", "0.5px"], ["1,5", "1.5px"], ["1,250", "1250px"], ["0", "0"], ["0px", "0"], ["", ""], ["   ", ""], ["var(--space-2)", "var(--space-2)"], ["--space-2", "var(--space-2)"], ["space-2", "var(--space-2)"], ["Space-2", "var(--space-2)"],
    ["calc(100% - 8px)", "calc(100% - 8px)"], ["clamp(8px, 2vw, 20px)", "clamp(8px, 2vw, 20px)"], ["80vw", "80vw"], ["1e3", null], ["wide", null], ["12 px 4", null], ["12banana", null], ["8*", null], ["1/0", null], ["8px + 1rem", null], ["--nope", null], ["calc(8px", null],
    ["12; color: red", null], ["url(http://x.y)", null], ["45deg", null], ["200ms", null], ["2fr", null], ["12/**/", null],
  ];
  for (const [typed, want] of cases) assert.equal(readEntry(typed, book, { words: ["auto"], kinds: ["space"] }), want, JSON.stringify(typed));
  assert.equal(readEntry("auto", book), null, "a word only where it means something");
  assert.equal(readEntry("50%", book, { percent: false }), null);
  assert.equal(readEntry("-4", book, { min: 0 }), "0");
  assert.equal(readEntry("99999", book, { max: 2000 }), "2000px");
  assert.equal(readEntry("1.4", book, { unit: "" }), "1.4");
  assert.equal(readEntry("22px", book, { unit: "" }), "22px");
  assert.equal(readEntry("0", book, { unit: "" }), "0");
  assert.equal(readEntry("coral", book, { kinds: ["space"] }), null, "a colour's name is no length");
  // A token called by a number would take over the number itself.
  assert.equal(readEntry("4", bookOf([t("--4", "99px", "space")]), { kinds: ["space"] }), "4px");
});

test("sums keep one unit and never run anything", () => {
  assert.deepEqual(sum("8 * 2 + 4"), { n: 20, unit: "" });
  assert.deepEqual(sum("16px / 2"), { n: 8, unit: "px" });
  assert.deepEqual(sum("2 × 8"), { n: 16, unit: "" });
  assert.deepEqual(sum("-(2 - 5)"), { n: 3, unit: "" });
  for (const bad of ["alert(1)", "2 ** 3 **", "1 +", "()", "a", "2 3"]) assert.equal(sum(bad), null, bad);
});

test("lengths are read, written and shown", () => {
  assert.deepEqual(parseLen("1.5rem"), { n: 1.5, unit: "rem" });
  assert.equal(parseLen("fit-content"), null);
  assert.equal(writeLen({ n: 0.1 + 0.2, unit: "px" }), "0.3px");
  assert.equal(writeLen({ n: 0, unit: "%" }), "0%");
  assert.equal(showLen("12px", book), "12");
  assert.equal(showLen("263.4567px", book, 1), "263.5");
  assert.equal(showLen("1.5rem", book), "1.5rem");
  assert.equal(showLen("var(--radius-lg)", book), "12");
  assert.equal(showLen("var(--gone)", book), "var(--gone)");
  assert.equal(showLen("fit-content", book), "Fit content");
  assert.equal(pxOf("var(--space-4)", book), 16);
  assert.equal(pxOf("50%", book), null);
});

test("a token is found by its variable, through others and never for ever", () => {
  assert.deepEqual(readVar("var(--a)"), { name: "--a" });
  assert.deepEqual(readVar("var(--a, 4px)"), { name: "--a", or: "4px" });
  assert.equal(readVar("var(--a) var(--b)"), null);
  assert.equal(readVar("var(--a, 1px) var(--b, 2px)"), null);
  assert.equal(readVar("calc(var(--a) * 2)"), null);
  assert.equal(tokenLabel("--color-coral"), "coral");
  assert.equal(tokenLabel("--radius-lg"), "radius-lg");
  assert.equal(resolveVars("var(--brand)", book), "#F06A3C");
  assert.equal(resolveVars("calc(var(--space-2) * 2)", book), "calc(8px * 2)");
  assert.equal(resolveVars("var(--gone, var(--space-2))", book), "8px");
  assert.equal(resolveVars("var(--gone)", book), null);
  assert.equal(resolveVars("var(--loop-a)", book), null);
});

test("every way of writing a colour comes to the same hex", () => {
  const hex = (v: string) => ((c) => c && toHex(c))(readColor(v, book));
  const cases: [string, string][] = [
    ["#F06", "#ff0066"], ["#ff006680", "#ff006680"], ["coral", "#ff7f50"], ["Transparent", "#00000000"], ["rgb(240, 106, 60)", "#f06a3c"], ["rgb(240 106 60 / 50%)", "#f06a3c80"], ["rgba(240,106,60,.5)", "#f06a3c80"], ["rgb(100% 0% 0%)", "#ff0000"],
    ["hsl(0 100% 50%)", "#ff0000"], ["hsl(120deg, 100%, 25%)", "#008000"], ["hsl(-120 100% 50%)", "#0000ff"], ["hsl(0.5turn 100% 50%)", "#00ffff"], ["hwb(0 0% 0%)", "#ff0000"], ["hwb(0 50% 50%)", "#808080"],
    ["oklch(0.628 0.2577 29.23)", "#ff0000"], ["oklch(100% 0 0)", "#ffffff"], ["oklab(0 0 0)", "#000000"], ["lab(100 0 0)", "#ffffff"], ["lch(0 0 0)", "#000000"], ["color(srgb 1 0 0)", "#ff0000"], ["color(srgb 0 0 0 / 0.5)", "#00000080"],
    ["var(--color-coral)", "#f06a3c"], ["var(--brand)", "#f06a3c"], ["hsl(var(--primary))", "#3333cc"], ["hsl(var(--primary) / 0.5)", "#3333cc80"], ["color-mix(in srgb, red 50%, transparent)", "#ff000080"], ["color-mix(in srgb, #000, #fff)", "#808080"],
  ];
  for (const [v, want] of cases) assert.equal(hex(v), want, v);
  for (const bad of ["", "red blue", "#12", "rgb(1 2)", "hsl(a b c)", "color(display-p3 1 0 0)", "url(#a)", "constructor", "var(--loop-a)", "toString"]) assert.equal(readColor(bad, book), null, bad);
});

test("a colour is said by its token's name, with its hex beside it", () => {
  assert.deepEqual(showColor("var(--color-coral)", book), { text: "coral", aside: "#F06A3C", paint: "#f06a3c" });
  assert.deepEqual(showColor("hsl(var(--primary) / 50%)", book), { text: "primary", aside: "50%", paint: "#3333cc80" });
  assert.deepEqual(showColor("#ffffff", book), { text: "white", aside: "#FFFFFF", paint: "#ffffff" });
  assert.deepEqual(showColor("rgb(0 0 0 / 0.5)", book), { text: "#000000", aside: "50%", paint: "#00000080" });
  assert.equal(showColor("rgba(0, 0, 0, 0)", book).text, "None");
  assert.equal(showColor("none", book).text, "None");
  assert.equal(showColor("var(--gone)", book).text, "gone");
  assert.equal(tokenOfColor("color-mix(in srgb, var(--ink) 40%, transparent)")?.part, "40%");
  assert.equal(tokenOfColor("rgb(1 2 3)"), null);
  assert.equal(book.colors.find((c) => c.name === "--primary")?.use, "hsl(var(--primary))");
  assert.equal(book.colors.find((c) => c.name === "--rgbish")?.use, "rgb(var(--rgbish))");
  assert.ok(!book.colors.some((c) => c.name === "--loop-a"));
});

test("a colour as typed", () => {
  const cases: [string, string | null][] = [
    ["coral", "var(--color-coral)"], ["Coral", "var(--color-coral)"], ["primary", "hsl(var(--primary))"], ["--ink", "var(--ink)"], ["F06A3C", "#f06a3c"], ["#F06A3C", "#f06a3c"], ["fff", "#fff"], ["tomato", "tomato"], ["rgb(1, 2, 3)", "rgb(1, 2, 3)"], ["none", "transparent"], ["", ""],
    ["Same as text", "currentColor"], ["#ggg", null], ["blurple", null], ["red;}", null],
  ];
  for (const [typed, want] of cases) assert.equal(readColorEntry(typed, book), want, typed);
});

test("gradients are taken apart and put back", () => {
  /** A straight one as it is most often: its angle and its stops. */
  const readGradient = (v: string) => ((b) => (b && b.kind === "linear" && !b.space ? { angle: b.angle, stops: b.stops } : null))(readBlend(v));
  const writeGradient = (g: { angle: number; stops: { color: string; at: number }[] }) => writeBlend({ kind: "linear", repeat: false, x: 50, y: 50, shape: "", space: "", ...g });
  assert.deepEqual(readGradient("linear-gradient(red, blue)"), { angle: 180, stops: [{ color: "red", at: 0 }, { color: "blue", at: 100 }] });
  assert.deepEqual(readGradient("linear-gradient(to top right, #000 10%, rgb(1 2 3 / 0.5), var(--color-coral) 90%)"), { angle: 45, stops: [{ color: "#000", at: 10 }, { color: "rgb(1 2 3 / 0.5)", at: 50 }, { color: "var(--color-coral)", at: 90 }] });
  assert.equal(readGradient("linear-gradient(0.25turn, red, blue)")?.angle, 90);
  assert.equal(readGradient("linear-gradient(-90deg, red, blue)")?.angle, 270);
  for (const no of ["radial-gradient(red, blue)", "linear-gradient(red)", "linear-gradient(red 10px, blue)", "linear-gradient(in oklch, red, blue)", "red", "linear-gradient(red, blue), linear-gradient(red, blue)"]) assert.equal(readGradient(no), null, no);
  const g = { angle: 90, stops: [{ color: "red", at: 0 }, { color: "var(--x)", at: 100 }] };
  assert.equal(writeGradient(g), "linear-gradient(90deg, red 0%, var(--x) 100%)");
  assert.deepEqual(readGradient(writeGradient(g)), g);
});

test("shadows", () => {
  assert.deepEqual(readShadow("rgb(0 0 0 / 0.1) 0px 4px 14px 0px", book), { x: 0, y: 4, blur: 14, spread: 0, color: "rgb(0 0 0 / 0.1)", inset: false });
  assert.deepEqual(readShadow("inset 0 1px var(--color-coral)", book), { x: 0, y: 1, blur: 0, spread: 0, color: "var(--color-coral)", inset: true });
  assert.equal(readShadow("none", book), null);
  assert.equal(readShadow("0 1vw red", book), null);
  assert.equal(writeShadow({ x: 0, y: 2, blur: 6, spread: -1, color: "red", inset: true }), "inset 0 2px 6px -1px red");
  assert.ok(sameShadow("0 4px 14px rgb(0 0 0 / 0.14)", "rgba(0, 0, 0, 0.14) 0px 4px 14px"));
  assert.ok(!sameShadow("0 4px 14px red", "0 4px 15px red"));
});

test("a shorthand is read as its parts, the later of two winning", () => {
  assert.equal(longhands({ padding: "8px 12px" })["padding-left"], "12px");
  assert.equal(longhands({ padding: "8px", "padding-left": "4px" })["padding-left"], "4px");
  assert.equal(longhands({ "padding-left": "4px", padding: "8px" })["padding-left"], "8px");
  assert.equal(longhands({ "padding-inline": "3px" })["padding-right"], "3px");
  assert.equal(longhands({ "border-radius": "1px 2px 3px" })["border-bottom-left-radius"], "2px");
  assert.equal(longhands({ border: "1px solid var(--line)" })["border-left-color"], "var(--line)");
  assert.equal(longhands({ border: "none" })["border-top-style"], "none");
  assert.equal(longhands({ background: "coral" })["background-color"], "coral");
  assert.equal(longhands({ background: "none" })["background-color"], "transparent");
  const b = longhands({ background: "url(asset:a1) center / cover no-repeat, #fff" });
  assert.equal(b["background-image"], "url(asset:a1)");
  assert.equal(b["background-color"], "#fff");
  assert.equal(b["background-size"], "cover, auto");
  const f = longhands({ font: "italic 600 14px/1.5 Inter, sans-serif" });
  assert.deepEqual([f["font-style"], f["font-weight"], f["font-size"], f["line-height"], f["font-family"]], ["italic", "600", "14px", "1.5", "Inter, sans-serif"]);
  assert.deepEqual([longhands({ flex: "1" })["flex-grow"], longhands({ flex: "1" })["flex-basis"]], ["1", "0%"]);
  assert.equal(longhands({ inset: "0 auto" }).left, "auto");
  assert.equal(longhands({ gap: "4px 8px" })["column-gap"], "8px");
});

test("a change leaves one clear value, whatever was there", () => {
  assert.deepEqual(after({ padding: "8px 12px" }, { "padding-left": "20px", "padding-right": "20px" }), { padding: "8px 20px" });
  assert.deepEqual(after({ padding: "8px" }, { "padding-top": "4px" }), { padding: "4px 8px 8px" });
  assert.deepEqual(after({ "padding-inline": "4px" }, { "padding-top": "2px", "padding-bottom": "2px" }), { padding: "2px 4px" });
  assert.deepEqual(after({ "padding-left": "4px" }, { "padding-left": null }), {});
  assert.deepEqual(after({ padding: "8px", "padding-left": "4px" }, { "padding-left": "8px" }), { padding: "8px" }, "clearing a side never takes the shorthand apart after it was said");
  assert.deepEqual(after({ background: "none", "background-color": "red" }, { "background-image": "linear-gradient(red, blue)" }), { "background-color": "red", "background-image": "linear-gradient(red, blue)" });
  assert.deepEqual(after({ background: "red" }, { "background-color": "var(--color-coral)" }), { "background-color": "var(--color-coral)" });
  assert.deepEqual(after({ border: "1px solid red" }, Object.fromEntries(["top", "right", "bottom", "left"].map((s) => [`border-${s}-width`, "2px"]))), { border: "2px solid red" });
  assert.deepEqual(after({ border: "1px solid red" }, { "border-bottom-width": "3px" }), { "border-width": "1px 1px 3px", "border-style": "solid", "border-color": "red" });
  assert.deepEqual(after({ "border-bottom": "1px solid red" }, { "border-bottom-color": "blue" }), { "border-bottom": "1px solid blue" });
  assert.deepEqual(after({ "border-radius": "8px" }, { "border-top-left-radius": "0" }), { "border-radius": "0 8px 8px" });
  assert.equal(after({ font: "600 14px/1.5 Inter" }, { "font-size": "16px" })["font-size"], "16px");
  assert.equal(after({ font: "600 14px/1.5 Inter" }, { "font-size": "16px" })["font-weight"], "600");
  assert.deepEqual(after({ "row-gap": "4px" }, { "row-gap": "8px", "column-gap": "8px" }), { gap: "8px" });
  assert.deepEqual(patchFor({ padding: "8px 12px" }, { "padding-top": "8px" }), {}, "the same again is no change");
  assert.deepEqual(patchFor({ color: "red" }, { color: "red" }), {});
  assert.deepEqual(patchFor({}, { color: null }), {});
});

test("a line on one side stays on one side", () => {
  const under = { "border-bottom": "1px solid red" };
  const now = longhands(under);
  assert.deepEqual(linedSides(now), [2]);
  assert.deepEqual(linedSides({}), [0, 1, 2, 3]);
  assert.deepEqual(after(under, lineWidth([2], "3px", now)), { "border-bottom": "3px solid red" });
  // A side that had none is drawn like the one that has.
  const two = longhands(after(under, lineWidth([0], "2px", now)));
  assert.deepEqual([two["border-top-width"], two["border-top-style"], two["border-top-color"], two["border-left-style"] ?? "none"], ["2px", "solid", "red", "none"]);
  // Without its width CSS would draw it three pixels wide.
  assert.deepEqual(after(under, lineWidth([2], null, now)), {});
  assert.equal(longhands(after({}, lineWidth([0, 1, 2, 3], "2px", {})))["border-left-style"], "solid");
});

test("fill, hug and a size of its own", () => {
  assert.equal(readSize({ flex: "1" }, "width", "row"), null, "it reads longhands");
  const row = longhands({ flex: "1" });
  assert.equal(readSize(row, "width", "row"), "fill");
  assert.equal(readSize(row, "height", "row"), null);
  assert.equal(readSize({ width: "100%" }, "width", "column"), "fill");
  assert.equal(readSize({ width: "fit-content" }, "width", "free"), "hug");
  assert.equal(readSize({ width: "320px" }, "width", "free"), "320px");
  assert.equal(readSize({ "align-self": "stretch" }, "height", "row"), "fill");
  assert.deepEqual(after({ width: "200px" }, sizeChange({ width: "200px" }, "width", "row", "fill")), { flex: "1", "min-width": "0" });
  const filled = { flex: "1", "min-width": "0" };
  assert.deepEqual(after(filled, sizeChange(longhands(filled), "width", "row", "240px")), { width: "240px" });
  assert.deepEqual(after(filled, sizeChange(longhands(filled), "width", "row", "hug")), { width: "fit-content" });
  assert.deepEqual(after({}, sizeChange({}, "width", "column", "fill")), { width: "100%" });
  assert.deepEqual(after({ height: "40px" }, sizeChange({ height: "40px" }, "height", "column", "")), {});
  assert.equal(flowOf("inline-flex", "column-reverse"), "column");
  assert.equal(flowOf("flex", ""), "row");
  assert.equal(flowOf("block", ""), "free");
});

test("columns of a grid", () => {
  assert.equal(readColumns("repeat(3, minmax(0, 1fr))"), 3);
  assert.equal(readColumns("1fr 1fr"), 2);
  assert.equal(readColumns("120.5px 120.5px 120.5px"), 3);
  assert.equal(readColumns("200px 1fr"), null);
  assert.equal(readColumns("none"), null);
  assert.equal(writeColumns(40), "repeat(24, minmax(0, 1fr))");
});

test("several are the same, or mixed", () => {
  assert.deepEqual(shared([1, 1]), { value: 1, mixed: false });
  assert.deepEqual(shared(["a", "b"]), { value: undefined, mixed: true });
  assert.deepEqual(shared([]), { value: undefined, mixed: false });
});

test("lining up and spreading out", () => {
  const at = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });
  const boxes = [at("a", 10, 0, 20, 20), at("b", 50, 40, 40, 20), at("c", 100, 90, 20, 10)];
  assert.deepEqual([...alignBoxes(boxes, "left")], [["b", { dx: -40, dy: 0 }], ["c", { dx: -90, dy: 0 }]]);
  assert.deepEqual(alignBoxes(boxes, "right").get("a"), { dx: 90, dy: 0 });
  assert.deepEqual(alignBoxes(boxes, "middle").get("a"), { dx: 0, dy: 40 });
  assert.deepEqual([...spreadBoxes(boxes, "x")], [["b", { dx: -5, dy: 0 }]]);
  assert.equal(spreadBoxes(boxes.slice(0, 2), "x").size, 0);
  assert.deepEqual(shiftChange({ position: "absolute", left: "10px" }, { left: "10px" }, { dx: 5, dy: 0 }), { left: "15px" });
  assert.deepEqual(shiftChange({ position: "absolute", right: "10px" }, { left: "70px", right: "10px" }, { dx: 5, dy: 0 }), { right: "5px" });
  assert.deepEqual(shiftChange({ position: "absolute", left: "0", right: "0" }, { left: "0px", right: "0px" }, { dx: 5, dy: 0 }), { left: "5px", right: "-5px" });
  assert.deepEqual(shiftChange({ position: "absolute" }, { top: "8px" }, { dx: 0, dy: -8 }), { top: "0" });
});

test("what a state changes, in words", () => {
  assert.deepEqual(changesOf({ "background-color": "red", "box-shadow": "none", background: "blue" }), ["Colour", "Shadow"]);
  assert.deepEqual(changesOf({ translate: "0 -2px", "--x": "1" }), ["Position", "X"]);
  assert.deepEqual(changesOf(undefined), []);
  assert.equal(nameOf("padding-left"), "Padding");
  assert.equal(nameOf("border-top-left-radius"), "Radius");
  assert.equal(nameOf("object-fit"), "Object fit");
  assert.ok(canDisable(node({ tag: "button" })));
  assert.deepEqual(statesFor([node({ tag: "button" }), node()]), ["hover", "pressed", "focus"]);
  assert.ok(statesFor([node({ tag: "input" })]).includes("disabled"));
});

test("a design's colours, the most used first", () => {
  const root = node({ style: { background: "var(--color-coral)", border: "1px solid #EEE" }, states: { hover: { "background-color": "red" } }, children: [node({ id: "n2", style: { color: "#fff", "background-image": "linear-gradient(#fff, var(--color-coral))" } }), node({ id: "n3", tag: "svg", attrs: { fill: "#fff" } })] });
  const all = colorsIn([root], book);
  assert.deepEqual(all.map((c) => c.value), ["#ffffff", "var(--color-coral)", "#eeeeee", "#ff0000"]);
  assert.equal(all[1]!.label, "coral");
  assert.deepEqual(colorsIn([], book), []);
});

test("a font by the name people know it by", () => {
  assert.equal(fontLabel('"Helvetica Neue", Arial', book), "Helvetica Neue");
  assert.equal(fontLabel("system-ui, sans-serif", book), "System");
  assert.equal(fontLabel("var(--font-display)", book), "Fraunces");
  assert.equal(fontLabel("var(--font-gone)", book), "font-gone");
});
