// Type in the Design page's right panel, with no page in it: line height and spacing as people say them, a font's features by their
// names in CSS, the weights a font has, how a box takes its words, and the design's own looks for type (type styles).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cutsOf, partsOf, readFace, sortFaces } from "../src/client/design/inspect-fonts.js";
import { columnParts, downProp, featureOn, holdOf, LINE, offAxis, readCount, readDown, readTrim, setFeature, setTrim, setVariant, SPACE, variantsIn } from "../src/client/design/inspect-type-values.js";
import { bookOf } from "../src/client/design/inspect-values.js";

const book = bookOf([{ name: "--leading-body", value: "1.6", kind: "leading" }, { name: "--tight", value: "-0.02em", kind: "tracking" }]);

test("line height: a multiple, pixels, a percent or Auto, each kept as it was said", () => {
  const read = (t: string, css = "1.5", set = true) => LINE.read(t, css, 20, set, book);
  assert.deepEqual(["1.4", "Auto", "28px", "150%", "", "body 1", "1;2"].map((t) => read(t)), ["1.4", "normal", "28px", "150%", "", null, null]);
  assert.equal(read("24"), "24px", "nobody means twenty-four times");
  assert.equal(read("30", "24px"), "30px", "bare is in the unit it has");
  assert.equal(read("120", "150%"), "120%");
  assert.equal(read("leading-body"), "var(--leading-body)");
  assert.equal(LINE.show("var(--leading-body)", 20, true, book), "1.6");
  assert.equal(LINE.show("30px", 20, true, book), "30px");
  assert.equal(LINE.show("30px", 20, false, book), "1.5", "what came down to it is shown as the multiple it is");
  assert.equal(LINE.show("normal", 20, false, book), "Auto");
  assert.deepEqual(LINE.at("normal", 20, true, book), { n: 1.2, unit: "" }, "a step from Auto starts where letters are, not at nothing");
  assert.deepEqual([LINE.as("1.5", 20, true, "px", book), LINE.as("30px", 20, true, "", book), LINE.as("30px", 20, true, "%", book)], ["30px", "1.5", "150%"]);
  assert.equal(LINE.show("calc(1em + 4px)", 20, true, book), "calc(1em + 4px)", "what it can't say it shows as it is written");
});
test("space between letters: a percent of the letters unless pixels are said, written as em", () => {
  const read = (t: string, css = "", set = false) => SPACE.read(t, css, 20, set, book);
  assert.deepEqual(["2", "2%", "0.5px", "-0.02em", "0", "none", "x"].map((t) => read(t)), ["0.02em", "0.02em", "0.5px", "-0.02em", "0", "0", null]);
  assert.equal(read("1", "2px", true), "1px");
  assert.equal(read("tight"), "var(--tight)");
  assert.deepEqual(["0.02em", "2px", "normal", "var(--tight)"].map((c) => SPACE.show(c, 20, true, book)), ["2%", "2px", "0%", "-2%"]);
  assert.equal(SPACE.show("0.4px", 20, false, book), "2%");
  assert.deepEqual([SPACE.as("0.05em", 20, true, "px", book), SPACE.as("1px", 20, true, "%", book)], ["1px", "0.05em"]);
});
test("features are said by their own words in CSS, whatever way they were said before", () => {
  assert.deepEqual(setVariant({}, "tabular-nums", "tabular-nums"), { "font-variant-numeric": "tabular-nums" });
  assert.deepEqual(setVariant({ "font-variant-numeric": "tabular-nums lining-nums" }, "tabular-nums", "proportional-nums"), { "font-variant-numeric": "lining-nums proportional-nums" });
  assert.deepEqual(setVariant({ "font-variant-numeric": "tabular-nums" }, "tabular-nums", null), { "font-variant-numeric": null });
  assert.deepEqual(setVariant({ "font-variant-numeric": "tabular-nums" }, "tabular-nums", null, true), { "font-variant-numeric": "normal" });
  // By its tag, which would win: heard, and taken out.
  const tagged = { "font-feature-settings": '"tnum", "ss01"' };
  assert.ok(variantsIn(tagged).has("tabular-nums"));
  assert.deepEqual(setVariant(tagged, "tabular-nums", null), { "font-variant-numeric": null, "font-feature-settings": '"ss01" 1' });
  // The shorthand is said by its parts, with nothing lost.
  const short = { "font-variant": "small-caps tabular-nums" };
  assert.deepEqual([...variantsIn(short)].sort(), ["small-caps", "tabular-nums"]);
  assert.deepEqual(setVariant(short, "small-caps", "all-small-caps"), { "font-variant": null, "font-variant-ligatures": null, "font-variant-caps": "all-small-caps", "font-variant-numeric": "tabular-nums", "font-variant-position": null });
  assert.ok(variantsIn({ "font-feature-settings": '"smcp", "c2sc"' }).has("all-small-caps"));
  assert.ok(variantsIn({ "font-feature-settings": '"smcp"' }).has("small-caps"));
});
test("a feature that is on by itself is turned off, and one with no word of its own goes by its tag", () => {
  assert.equal(featureOn({}, "liga", true), true);
  assert.deepEqual(setFeature({}, "liga", true, false), { "font-variant-ligatures": "no-common-ligatures" });
  assert.equal(featureOn({ "font-variant-ligatures": "none" }, "liga", true), false);
  assert.equal(featureOn({ "font-variant-ligatures": "none" }, "calt", true), false);
  assert.deepEqual(setFeature({ "font-variant-ligatures": "none" }, "liga", true, true), { "font-variant-ligatures": "no-discretionary-ligatures no-historical-ligatures no-contextual" });
  assert.deepEqual(setFeature({}, "ss01", false, true), { "font-feature-settings": '"ss01" 1' });
  assert.deepEqual(setFeature({ "font-feature-settings": '"ss01" 1, "cv05" 2' }, "ss01", false, false), { "font-feature-settings": '"cv05" 2' });
  assert.equal(featureOn({ "font-feature-settings": '"zero"' }, "zero", false), true);
  assert.deepEqual(setFeature({ "font-feature-settings": '"zero"' }, "zero", false, false), { "font-variant-numeric": null, "font-feature-settings": null });
});
test("the space above and below the letters, however it is said", () => {
  assert.equal(readTrim({}), "none");
  assert.equal(readTrim({ "text-box": "trim-both cap alphabetic" }), "caps");
  assert.equal(readTrim({ "text-box-trim": "trim-start", "text-box-edge": "cap alphabetic" }), "top");
  assert.equal(readTrim({ "text-box": "trim-both cap text" }), "", "one of its own is left as it is");
  assert.deepEqual(setTrim({ "text-box": "trim-both cap alphabetic" }, "small"), { "text-box": null, "text-box-trim": "trim-both", "text-box-edge": "ex alphabetic" });
  assert.deepEqual(setTrim({}, "none"), { "text-box-trim": null, "text-box-edge": null });
});
test("columns and the line between them by their parts", () => {
  assert.equal(readCount({ columns: "2 200px" }), 2);
  assert.equal(readCount({ columns: "200px" }), 1);
  assert.deepEqual(columnParts({ columns: "200px 3", "column-rule": "1px solid rgb(0 0 0 / 20%)" }), { columns: null, "column-width": "200px", "column-count": "3", "column-rule": null, "column-rule-width": "1px", "column-rule-style": "solid", "column-rule-color": "rgb(0 0 0 / 20%)" });
  assert.deepEqual(columnParts({ "column-count": "2" }), {});
});
test("how a box takes its words is read from its sizes and what it is in", () => {
  const of = (o: Partial<Parameters<typeof holdOf>[0]>) => holdOf({ display: "block", w: "", h: "", flow: "column", placed: false, lines: "normal", ...o });
  assert.deepEqual([of({}), of({ w: "hug" }), of({ w: "240px" }), of({ w: "240px", h: "80px" }), of({ h: "hug", w: "fill" }), of({ flow: "row" }), of({ lines: "center" }), of({ placed: true }), of({ display: "inline", w: "10px" })], ["tall", "wide", "tall", "fixed", "tall", "wide", "wide", "wide", "wide"]);
  assert.deepEqual([downProp({}), downProp({ display: "flex" }), downProp({ display: "inline-flex", "flex-direction": "column" })], ["align-content", "align-items", "justify-content"]);
  assert.deepEqual(["", "normal", "center", "flex-end", "end"].map(readDown), ["start", "start", "center", "end", "end"]);
});
test("a font's weights by the names of its files, and by which come out different where those aren't given", () => {
  assert.deepEqual(["Regular", "SemiBold Italic", "Ultra Light", "Oblique", "W6", "Heavy"].map((s) => ((f) => f && [f.weight, f.italic, f.label])(readFace(s))), [[400, false, "Regular"], [600, true, "Semi Bold Italic"], [200, false, "Ultra Light"], [400, true, "Oblique"], [600, false, "W6"], [800, false, "Heavy"]]);
  assert.equal(readFace("Condensed Bold"), null);
  assert.deepEqual(sortFaces(["Bold Italic", "Bold", "Italic", "Regular", "Bold"].map((s) => readFace(s)!)).map((f) => f.label), ["Regular", "Bold", "Italic", "Bold Italic"]);
  // One file up to 500 and another from 600, which is how most fonts with two weights come out.
  assert.deepEqual(cutsOf([..."aaaaabbbb"]), [400, 700]);
  assert.deepEqual(cutsOf([..."aaabcddee"]), [300, 400, 500, 700, 800]);
  assert.deepEqual(cutsOf([..."123456789"]), [100, 200, 300, 400, 500, 600, 700, 800, 900]);
});
/** A variable font with nothing in it but its axes, its named looks and their names. */
function variable(): Uint8Array {
  const said = ["Weight", "Condensed Bold", "Heading alternates"];
  const strings = said.map((s) => Uint8Array.from([...s].flatMap((c) => [0, c.charCodeAt(0)])));
  const name = new DataView(new ArrayBuffer(6 + said.length * 12 + strings.reduce((n, s) => n + s.length, 0)));
  name.setUint16(2, said.length);
  name.setUint16(4, 6 + said.length * 12);
  let at = 0;
  strings.forEach((s, i) => {
    [3, 1, 0x409, 256 + i, s.length, at].forEach((v, j) => name.setUint16(6 + i * 12 + j * 2, v));
    s.forEach((b, j) => name.setUint8(6 + said.length * 12 + at + j, b));
    at += s.length;
  });
  const fvar = new DataView(new ArrayBuffer(16 + 40 + 12));
  [1, 0, 16, 2, 2, 20, 1, 12].forEach((v, i) => fvar.setUint16(i * 2, v));
  const fixed = (o: number, n: number) => fvar.setInt32(o, n * 65536);
  [["wght", 100, 400, 900], ["wdth", 75, 100, 100]].forEach(([t, a, b, c], i) => {
    [...(t as string)].forEach((ch, j) => fvar.setUint8(16 + i * 20 + j, ch.charCodeAt(0)));
    [a, b, c].forEach((n, j) => fixed(16 + i * 20 + 4 + j * 4, n as number));
    fvar.setUint16(16 + i * 20 + 18, 256);
  });
  fvar.setUint16(56, 257);
  fixed(60, 700);
  fixed(64, 75);
  const gpos = new DataView(new ArrayBuffer(10 + 2 + 6));
  gpos.setUint16(6, 10);
  gpos.setUint16(10, 1);
  [..."kern"].forEach((c, i) => gpos.setUint8(12 + i, c.charCodeAt(0)));
  const tables = [["GPOS", gpos], ["fvar", fvar], ["name", name]] as const;
  const out = new Uint8Array(12 + tables.length * 16 + tables.reduce((n, [, t]) => n + t.byteLength, 0));
  const v = new DataView(out.buffer);
  v.setUint16(4, tables.length);
  let put = 12 + tables.length * 16;
  tables.forEach(([tag, t], i) => {
    [...tag].forEach((c, j) => v.setUint8(12 + i * 16 + j, c.charCodeAt(0)));
    v.setUint32(12 + i * 16 + 8, put);
    v.setUint32(12 + i * 16 + 12, t.byteLength);
    out.set(new Uint8Array(t.buffer), put);
    put += t.byteLength;
  });
  return out;
}
test("axes, named looks, kerning and features come from the font's own file", async () => {
  const read = (b: Uint8Array) => partsOf((from, length) => Promise.resolve(new DataView(b.buffer, b.byteOffset + from, length)), b.length);
  const v = await read(variable());
  assert.deepEqual(v.axes.map((a) => [a.tag, a.min, a.usual, a.max]), [["wght", 100, 400, 900], ["wdth", 75, 100, 100]]);
  assert.deepEqual(v.named, [{ label: "Condensed Bold", at: { wght: 700, wdth: 75 } }]);
  assert.equal(v.kerning, true);
  const inter = await read(readFileSync(new URL("../public/fonts/inter-latin-400.ttf", import.meta.url)));
  assert.deepEqual(inter.named, []);
  assert.ok(!inter.features.some((f) => /^(ccmp|locl|mark|kern|aalt|numr|dnom)$/.test(f.tag)), "what works by itself is nobody's to turn on");
  assert.ok(inter.features.every((f) => f.label));
});
test("a weight picked takes over from the font's own axis, and the other axes stay", () => {
  assert.deepEqual(offAxis('"wght" 3.2, "wdth" 1.3', false), { "font-variation-settings": '"wdth" 1.3' });
  assert.deepEqual(offAxis('"wght" 650', false), { "font-variation-settings": null });
  assert.deepEqual(offAxis('"wght" 650', true), { "font-variation-settings": "normal" });
  for (const v of [undefined, "normal", "var(--shape)", '"wdth" 80']) assert.deepEqual(offAxis(v, false), {});
});
