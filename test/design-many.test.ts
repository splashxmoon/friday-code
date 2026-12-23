import assert from "node:assert/strict";
import { test } from "node:test";
import { type DesignDoc, type DNode } from "../src/design-model.js";
import { nodeIn } from "../src/design-ops.js";
import { copyGuides, newGuide, READY_GUIDES, setGuides } from "../src/design-guides.js";
import { changeTo, commonOf, cssText, readCss } from "../src/client/design/css-text.js";
import { fileNames, SETS } from "../src/client/design/export-files.js";
import { findIn, type Spot } from "../src/client/design/find.js";
import { eachLength, eachNumber } from "../src/client/design/inspect-each.js";
import { bookOf, longhands, type Styles } from "../src/client/design/inspect-values.js";
import { alike, alikeBy, countSorts, numbered, partsOf, putLook, readSum, saysOf, sayWords, sumIn, takeLook, copiedLook, usedIn } from "../src/client/design/many.js";
import { atWidths, screenOf, screensFor, sizeIn } from "../src/client/design/screens.js";

const text = (id: string, t: string): DNode => ({ id, tag: "#text", text: t, attrs: {}, style: {}, children: [] });
const el = (id: string, tag: string, style: Record<string, string>, children: DNode[] = [], more: Partial<DNode> = {}): DNode => ({ id, tag, attrs: {}, style, children, ...more });
const doc = (...kids: DNode[]): DesignDoc => ({ id: "d1", name: "Test", frames: [{ id: "fa", name: "Home", x: 0, y: 0, w: 400, h: 600, root: el("ra", "div", { color: "#111111" }, kids) }], tokens: [], notes: [], uses: [], rev: 1, by: "u", createdAt: 0, updatedAt: 0 });
const styleOf = (d: DesignDoc, id: string) => nodeIn(d, id)!.style;

test("a sum goes on from what is there, and a value stays a value", () => {
  const go = (t: string, n: number, o?: Parameters<typeof readSum>[1]) => ((s) => s && s.by(n))(readSum(t, o));
  assert.equal(go("+10", 5), 15);
  assert.equal(go("*2", 5), 10);
  assert.equal(go("× 2", 5), 10);
  assert.equal(go("/2", 5), 2.5);
  assert.equal(Math.round(go("+10%", 200)!), 220);
  assert.equal(go("50%", 200, { share: true }), 100);
  assert.equal(go("50%", 200), null, "a percent of what holds it");
  assert.equal(go("-10", 50), null, "a value below nothing");
  assert.equal(go("-10", 50, { minus: true }), 40);
  assert.equal(go("-=10", 50), 40);
  for (const junk of ["", "+", "*", "/0", "10", "auto", "+ten", "*2px", "var(--x)"]) assert.equal(readSum(junk, { minus: true, share: true }), null, junk);
});

test("each of several goes on from its own number, in one change", () => {
  const nodes = [el("a", "div", { opacity: "0.2", "padding-left": "10px" }), el("b", "div", { opacity: "0.5", "padding-left": "24px" })];
  const got = new Map<string, Styles>();
  let times = 0;
  const desk = {
    target: () => ({ nodes }),
    css: () => undefined,
    tell: () => {},
    edit: () => {},
    stack: () => {},
    change: (_: string, to: Styles | ((n: DNode, s: Styles) => Styles)) => (times++, nodes.forEach((n) => got.set(n.id, typeof to === "function" ? to(n, longhands(n.style)) : to))),
  };
  const save = (n: number | null) => desk.change("Opacity", { opacity: String((n ?? 100) / 100) });
  assert.equal(eachNumber(desk as never, save, { value: 0, mixed: true, unit: "%", min: 0, max: 100 }, "+10"), true);
  assert.deepEqual([got.get("a"), got.get("b"), times], [{ opacity: "0.3" }, { opacity: "0.6" }, 1]);
  assert.equal(eachNumber(desk as never, save, { value: 0, mixed: true, unit: "%", min: 0, max: 100 }, "*4"), true);
  assert.deepEqual([got.get("a"), got.get("b")], [{ opacity: "0.8" }, { opacity: "1" }], "held at what it can be");
  assert.equal(eachNumber(desk as never, save, { value: 0, mixed: true, unit: "%", min: 0, max: 100 }, "50%"), false, "half see-through, for all");
  assert.equal(eachLength(desk as never, bookOf([]), { label: "Padding", props: ["padding-left"], unit: "px", min: 0 }, "50%"), true);
  assert.deepEqual([got.get("a"), got.get("b")], [{ "padding-left": "5px" }, { "padding-left": "12px" }]);
  assert.equal(eachLength(desk as never, bookOf([]), { label: "Padding", props: ["padding-left"], unit: "px", min: 0 }, "-12"), true);
  assert.deepEqual([got.get("a"), got.get("b")], [{ "padding-left": "0" }, { "padding-left": "12px" }]);
});

const page = () =>
  doc(
    el("t1", "h2", { "font-size": "24px", "font-weight": "600" }, [text("x1", "One")]),
    el("t2", "h2", { "font-size": "24px", "font-weight": "bold", color: "#ff0000" }, [text("x2", "Two")]),
    el("t3", "h2", { "font-size": "24px", "font-weight": "600", width: "90px" }, [text("x3", "Three")]),
    el("b1", "div", { background: "#ff0000", "box-shadow": "0 1px 2px #000", "border-radius": "8px", width: "40px" }),
    el("b2", "div", { "background-color": "red", width: "90px" }),
    el("b3", "div", { "background-color": "#00ff00", "box-shadow": "0 1px 2px #000" }),
    el("b4", "div", { "background-color": "#ff0000" }, [], { hidden: true }),
  );

test("select alike: by one respect or in everything, whatever a colour is written as", () => {
  const d = page();
  assert.deepEqual(alike(d, ["b1"], "fill"), ["b1", "b2"], "red is #ff0000, and what is hidden is left alone");
  assert.deepEqual(alike(d, ["b1"], "effects"), ["b1", "b3"]);
  assert.deepEqual(alike(d, ["t1"], "type"), ["t1", "t3"]);
  assert.deepEqual(alike(d, ["t1"], "fill"), ["t1", "t3"], "words by the colour they are handed");
  assert.deepEqual(alike(d, ["t1"], "all"), ["t1", "t3"], "but for where it is and how large");
  assert.deepEqual(alikeBy(d, ["b2"]), ["fill", "all"], "nothing there is nothing to go by");
  assert.deepEqual(alike(d, ["b2"], "stroke"), ["b2"]);
  assert.deepEqual(usedIn(d, "effects").map((u) => u.ids), [["b1", "b3"]]);
  assert.equal(usedIn(d, "type").length, 2);
});

test("a look put on others a part at a time: that part becomes the same and the rest stays", () => {
  const d = page();
  takeLook(nodeIn(d, "b1")!, null);
  const look = copiedLook()!;
  assert.deepEqual(partsOf(look), ["fill", "effects", "layout", "size"]);
  const fill = putLook(d, ["b3"], look, ["fill"], null);
  assert.equal(longhands(styleOf(fill, "b3"))["background-color"], "#ff0000");
  assert.equal(styleOf(fill, "b3")["box-shadow"], "0 1px 2px #000");
  assert.equal(styleOf(putLook(d, ["b2"], look, ["size"], null), "b2").width, "40px");
  const words = putLook(d, ["t1"], look, ["fill"], null);
  assert.equal(styleOf(words, "t1").color, "#ff0000", "words are filled by their colour");
  assert.equal(longhands(styleOf(words, "t1"))["background-color"], undefined);
  const all = putLook(d, ["b2"], look, null, null);
  assert.equal(styleOf(all, "b2").width, "90px", "all of it leaves the size");
  takeLook(nodeIn(d, "b2")!, null);
  assert.equal(styleOf(putLook(d, ["b3"], copiedLook()!, ["effects"], null), "b3")["box-shadow"], undefined, "none on the one is none on the other");
});

test("words, names and numbers of several", () => {
  assert.deepEqual([0, 1, 9].map((i) => numbered("Card ##", i)), ["Card 01", "Card 02", "Card 10"]);
  assert.equal(numbered("#1 choice of #fff", 3), "#1 choice of #fff", "a # with something after it is only that");
  assert.equal(sumIn("$1,200.50", (n) => n * 2), "$2,401.00");
  assert.equal(sumIn("12 left", (n) => n + 5), "17 left");
  assert.equal(sumIn("none", (n) => n), null);
  const d = doc(el("p1", "p", {}, [text("y1", "$10")]), el("p2", "p", {}, [text("y2", "$25")]));
  const said = (x: DesignDoc) => ["p1", "p2"].map((id) => nodeIn(x, id)!.children[0]!.text);
  assert.deepEqual(said(sayWords(d, ["p1", "p2"], "+5")), ["$15", "$30"]);
  assert.deepEqual(said(sayWords(d, ["p1", "p2"], "Item #")), ["Item 1", "Item 2"]);
  assert.equal(saysOf([nodeIn(d, "p1")!, nodeIn(d, "p2")!]), "2 texts");
  assert.equal(saysOf([nodeIn(page(), "t1")!, nodeIn(page(), "b1")!, nodeIn(page(), "b2")!]), "2 boxes and 1 heading");
  assert.equal(countSorts([nodeIn(d, "p1")!])[0]!.sort, "text");
});

test("a control is found by its name, or by a word like it", () => {
  const at = {} as Element;
  const spots: Spot[] = [
    { label: "Radius", where: "Layout", words: ["radius", "top left"], at },
    { label: "Letters", where: "Type", words: ["letters", "letter spacing"], at },
    { label: "Shadow", where: "Effects", words: ["shadow"], at, add: true },
    { label: "Opacity", where: "Appearance", words: ["opacity"], at },
    { label: "Fill", where: "", words: ["fill"], at },
  ];
  const first = (q: string) => findIn(spots, q)[0]?.label;
  assert.equal(first("rounded"), "Radius");
  assert.equal(first("tracking"), "Letters");
  assert.equal(first("drop shadow"), "Shadow");
  assert.equal(first("transparency"), "Opacity");
  assert.equal(first("background"), "Fill");
  assert.equal(first("op"), "Opacity");
  assert.equal(first("zzz"), undefined);
  assert.deepEqual(findIn(spots, "  "), []);
});

test("CSS as text goes round, and nothing bad gets in", () => {
  const yes = () => true;
  const read = (t: string, knows = yes) => readCss(t, bookOf([]), knows as never);
  const s = { color: "#111", background: "linear-gradient(90deg, #fff, #000)", "font-family": '"A; b", serif' };
  assert.deepEqual(read(cssText(s)), { style: s, wrong: null });
  assert.deepEqual(read(".card {\r\n  color: red; /* note: x; */\r\n  Gap: 4px\r\n}").style, { color: "red", gap: "4px" });
  assert.equal(read("color: red;\ncolor").wrong?.line, 2);
  assert.match(read("color: red\nmargin-top: 4px;").wrong!.why, /semicolon/);
  assert.match(read("behavior: url(x.htc)").wrong!.why, /can’t/);
  assert.match(read("color: url(javascript:alert(1))").wrong!.why, /can’t/);
  const some = ((p: string, v: string) => p === "color" && v !== "12px") as never;
  assert.match(read("color: 12px", some).wrong!.why, /browser/);
  assert.match(read("pading: 12px", some).wrong!.why, /There is no pading/);
  assert.deepEqual(commonOf([{ a: "1", b: "2" }, { a: "1", b: "3" }]), { a: "1" });
  assert.deepEqual(changeTo({ a: "1", b: "2" }, { a: "1", c: "3" }), { off: { b: null }, on: { c: "3" } });
});

test("screens are found by name or size, and a frame is shown at other widths beside it", () => {
  assert.equal(screenOf(844, 390)?.turned, true);
  assert.equal(screenOf(1920, 1080, "Slide 16:9")?.screen.name, "Slide 16:9");
  assert.equal(screenOf(111, 222), null);
  assert.ok(screensFor("390").some((s) => s.name === "Phone"));
  assert.deepEqual(screensFor("390 x 844").map((s) => s.name), ["Phone"]);
  assert.ok(screensFor("paper a4").length === 1);
  assert.deepEqual([sizeIn("300x200"), sizeIn("300"), sizeIn("4 x 4")], [{ w: 300, h: 200 }, null, null]);
  const { doc: d, frames } = atWidths(doc(el("b", "div", {})), "fa");
  assert.deepEqual(d.frames.slice(-3).map((f) => [f.w, f.h, f.name]).sort((a, b) => Number(a[0]) - Number(b[0])), [[390, null, "Home, phone"], [834, null, "Home, tablet"], [1440, null, "Home, desktop"]]);
  const line = frames.map((id) => d.frames.find((f) => f.id === id)!);
  assert.ok(line.every((f, i) => f.y === 0 && f.x >= (i ? line[i - 1]!.x + line[i - 1]!.w! : 400)), "none on another");
});

test("ready-made guides, copied to another frame once, and an export's name ending", () => {
  let d = doc();
  d = { ...d, frames: [...d.frames, { ...d.frames[0]!, id: "fb", root: { ...d.frames[0]!.root, id: "rb" } }] };
  d = setGuides(d, "fa", () => READY_GUIDES.map((r) => r.guide()));
  d = copyGuides(copyGuides(d, "fa", ["fb"]), "fa", ["fb"]);
  assert.equal(d.frames[1]!.guides?.length, 3);
  assert.deepEqual(newGuide("grid").size, 8);
  assert.deepEqual(fileNames(SETS.find((s) => s.label === "Android")!.list.map((x) => ({ name: "Icon", x }))).slice(0, 2), ["Icon-mdpi.png", "Icon-hdpi.png"]);
  assert.deepEqual(fileNames(SETS[0]!.list.map((x) => ({ name: "Icon", x }))), ["Icon.png", "Icon@2x.png", "Icon@3x.png"]);
});
