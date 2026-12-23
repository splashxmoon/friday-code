import assert from "node:assert/strict";
import { test } from "node:test";
import { oneRoot, readHtml, type DesignDoc, type DesignFrame } from "../src/design-model.js";
import { nodeIn, setFrame, setStyle } from "../src/design-ops.js";
import { align, cropTo, distribute, layAs, letters, linkOf, nudgePatch, orderFrames, resizeBy, setLink, setRich, sizeTo, tidyUp, unflex, wrap, type Spot, type Spots } from "../src/design-arrange.js";
import { inside, outside, reorder, siblings, unlockAll } from "../src/client/design/hand.js";
import { pasteFor, pasteOn } from "../src/client/design/board-put.js";

const frame = (id: string, name: string, html: string, x = 0): DesignFrame => ({ id, name, x, y: 0, w: null, h: null, root: oneRoot(readHtml(html))! });
const free = (id: string, x: number, y: number, w: number, h: number) => `<div data-d="${id}" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>`;
const FREE = `<div data-d="freeroot1" style="position:relative;width:300px;height:200px">${free("one111111", 10, 20, 40, 20)}${free("two222222", 100, 30, 60, 40)}${free("three3333", 230, 60, 20, 20)}</div>`;
const FLOW = `<div data-d="flowroot1" style="display:flex;flex-direction:row;gap:8px;padding:10px"><p data-d="wordsone1" style="font-size:16px">One</p><div data-d="boxinrow1" style="width:50px;height:30px;flex:1"><p data-d="deepdeep1">In</p></div><div data-d="boxinrow2" style="width:50px;height:30px"></div></div>`;
const design = (): DesignDoc => ({ id: "d12345678", name: "Test", frames: [frame("frameone1", "Free", FREE), frame("frametwo1", "Flow", FLOW, 500), frame("framethr1", "Third", FREE.replaceAll(/data-d="(\w)/g, 'data-d="z$1'), 1000)], tokens: [], notes: [], uses: [], rev: 1, by: "u", createdAt: 0, updatedAt: 0 });
const spot = (x: number, y: number, w: number, h: number, css: Record<string, string> = {}): Spot => ({ x, y, w, h, css });
const abs = (x: number, y: number, w: number, h: number) => spot(x, y, w, h, { position: "absolute", left: `${x}px`, top: `${y}px` });
const AT: Spots = new Map(Object.entries({
  frameone1: spot(0, 0, 300, 200), frametwo1: spot(0, 0, 200, 50), framethr1: spot(0, 0, 300, 200),
  freeroot1: spot(0, 0, 300, 200, { position: "relative", display: "block" }),
  one111111: abs(10, 20, 40, 20), two222222: abs(100, 30, 60, 40), three3333: abs(230, 60, 20, 20),
  flowroot1: spot(0, 0, 200, 50, { display: "flex", "flex-direction": "row", position: "static" }),
  wordsone1: spot(10, 10, 30.4, 24, { display: "block", position: "static", "font-size": "16px", "font-weight": "400", "text-decoration-line": "none" }),
  boxinrow1: spot(48.4, 10, 83.6, 30, { display: "block", position: "static", "font-size": "16px", "font-weight": "700", "text-decoration-line": "none" }),
  boxinrow2: spot(140, 10, 50, 30, { display: "block", position: "static" }),
}));
const sel = (...nodes: string[]) => ({ frame: "frameone1", nodes });
const at = (d: DesignDoc, id: string) => ((s) => [s.left, s.top])(nodeIn(d, id)!.style);
const style = (d: DesignDoc, id: string) => nodeIn(d, id)!.style;
const kids = (d: DesignDoc, id: string) => nodeIn(d, id)!.children.map((c) => c.id);

test("several are lined up with each other, one with what holds it, and what is there already is left alone", () => {
  const d = design();
  const two = sel("one111111", "two222222");
  assert.deepEqual(["left", "top"].map((e) => align(d, two, e as "left", AT)).map((x) => [at(x, "one111111"), at(x, "two222222")]), [[["10px", "20px"], ["10px", "30px"]], [["10px", "20px"], ["100px", "20px"]]]);
  assert.deepEqual(at(align(d, two, "right", AT), "one111111"), ["120px", "20px"]);
  assert.deepEqual(at(align(d, two, "middle", AT), "one111111"), ["10px", "35px"]);
  assert.deepEqual(at(align(d, sel("one111111"), "center", AT), "one111111"), ["130px", "20px"]);
  assert.deepEqual(at(align(d, sel("one111111"), "bottom", AT), "one111111"), ["10px", "180px"]);
  const once = align(d, two, "left", AT);
  assert.equal(align(d, sel("one111111"), "left", new Map([...AT, ["one111111", abs(0, 20, 40, 20)]])), d, "there already");
  assert.notEqual(once, d);
  // Only in the state being designed, when there is one.
  const hover = align(d, two, "left", AT, "hover");
  assert.deepEqual([at(hover, "two222222"), nodeIn(hover, "two222222")!.states?.hover], [["100px", "30px"], { left: "10px" }]);
});

test("what a layout places is lined up in the layout's own terms", () => {
  const d = design();
  const one = { frame: "frametwo1", nodes: ["boxinrow2"] };
  assert.equal(style(align(d, one, "bottom", AT), "boxinrow2")["align-self"], "flex-end");
  assert.equal(style(align(d, one, "middle", AT), "boxinrow2")["align-self"], "center");
  assert.equal(style(align(d, one, "right", AT), "boxinrow2")["margin-left"], "auto");
  const back = align(align(d, one, "right", AT), one, "left", AT);
  assert.equal(style(back, "boxinrow2")["margin-left"], undefined);
});

test("frames line up, are spaced evenly and go in front of each other", () => {
  let d = setFrame(design(), "frametwo1", { x: 400, y: 70 });
  const all = { frame: "frameone1", nodes: [], frames: ["frameone1", "frametwo1", "framethr1"] };
  assert.deepEqual(align(d, all, "top", AT).frames.map((f) => f.y), [0, 0, 0]);
  assert.equal(align(d, { frame: "frameone1", nodes: [] }, "left", AT), d, "one frame alone has nothing to line up with");
  assert.deepEqual(distribute(d, all, "row", AT).frames.map((f) => f.x), [0, 550, 1000]);
  const order = (x: DesignDoc) => x.frames.map((f) => f.name).join();
  assert.equal(order(orderFrames(d, ["frameone1"], 1)), "Flow,Free,Third");
  assert.equal(order(orderFrames(d, ["frameone1", "frametwo1"], 1)), "Third,Free,Flow");
  assert.equal(order(reorder(d, { frame: "framethr1", nodes: [] }, -1, true)), "Third,Free,Flow");
  assert.equal(orderFrames(d, ["framethr1"], 1), d);
  // A locked one stays where it is.
  d = { ...d, frames: d.frames.map((f) => (f.id === "frametwo1" ? { ...f, root: { ...f.root, locked: true } } : f)) };
  assert.equal(align(d, all, "top", AT), d);
});

test("three or more are spaced evenly, the outer two staying", () => {
  const d = distribute(design(), sel("three3333", "one111111", "two222222"), "row", AT);
  assert.deepEqual(["one111111", "two222222", "three3333"].map((id) => at(d, id)[0]), ["10px", "110px", "230px"]);
  const two = design();
  assert.equal(distribute(two, sel("one111111", "two222222"), "row", AT), two);
});

test("tidied up, things lie in the row, the column or the grid they were nearest to", () => {
  const row = tidyUp(design(), sel("one111111", "two222222", "three3333"), new Map([...AT, ["three3333", abs(230, 34, 20, 20)]]));
  assert.deepEqual(["one111111", "two222222"].map((id) => at(row, id)), [["10px", "20px"], ["110px", "20px"]], "halfway between the two spaces there were");
  const spots: Spots = new Map([...AT, ["one111111", abs(0, 0, 40, 40)], ["two222222", abs(53, 4, 40, 40)], ["three3333", abs(3, 61, 40, 40)]]);
  const grid = tidyUp(design(), sel("one111111", "two222222", "three3333"), spots);
  assert.deepEqual([at(grid, "two222222"), at(grid, "three3333")], [["100px", "26px"], ["227px", "56px"]], "each moved by as much as it was off by");
});

test("put in a frame, things stay where they are; put in a layout, it holds them", () => {
  const d = design();
  const made = wrap(d, sel("one111111", "two222222"), "frame", AT);
  const box = nodeIn(made.doc, made.id!)!;
  assert.deepEqual([box.style.left, box.style.top, box.style.width, box.style.height, box.style.position], ["10px", "20px", "150px", "50px", "absolute"]);
  assert.deepEqual(["one111111", "two222222"].map((id) => at(made.doc, id)), [["0px", "0px"], ["90px", "10px"]]);
  const flex = wrap(d, sel("two222222", "one111111"), "flex", AT);
  const row = nodeIn(flex.doc, flex.id!)!;
  assert.deepEqual([row.style.display, row.style["flex-direction"], row.style.gap, row.style.left, row.style.width], ["flex", "row", "50px", "10px", undefined]);
  assert.deepEqual(kids(flex.doc, flex.id!), ["one111111", "two222222"], "in the order they lie");
  assert.deepEqual(style(flex.doc, "one111111"), { width: "40px", height: "20px" });
  // From a row, into a box that holds them where they were.
  const flow = wrap(d, { frame: "frametwo1", nodes: ["wordsone1", "boxinrow1"] }, "frame", AT);
  assert.deepEqual([at(flow.doc, "wordsone1"), at(flow.doc, "boxinrow1"), style(flow.doc, "wordsone1").width, style(flow.doc, "boxinrow1").flex], [["0px", "0px"], ["38.4px", "0px"], "31px", undefined]);
  // A frame lays out what was placed in it.
  const whole = wrap(d, { frame: "frameone1", nodes: [] }, "flex", AT);
  assert.deepEqual([whole.id, style(whole.doc, "freeroot1").display, style(whole.doc, "freeroot1").padding, style(whole.doc, "one111111").position], ["freeroot1", "flex", "20px 10px", undefined]);
  assert.equal(wrap(d, { frame: "frameone1", nodes: ["one111111", "wordsone1"] }, "flex", AT).id, null, "not from two boxes");
});

test("taken off, a layout leaves everything where it was drawn", () => {
  const d = unflex(design(), "flowroot1", AT);
  assert.deepEqual([style(d, "flowroot1").display, style(d, "flowroot1").gap, style(d, "flowroot1").position, style(d, "flowroot1").width], [undefined, undefined, "relative", "200px"]);
  assert.deepEqual([at(d, "wordsone1"), at(d, "boxinrow1"), style(d, "boxinrow1").width], [["10px", "10px"], ["48.4px", "10px"], "83.6px"]);
  const plain = design();
  assert.equal(unflex(plain, "freeroot1", AT), plain);
});

test("sizes: by a key, as big as what is in it, as big as there is room for", () => {
  const d = design();
  assert.equal(style(resizeBy(d, sel("one111111"), 10, 0, AT), "one111111").width, "50px");
  const grown = style(resizeBy(d, { frame: "frametwo1", nodes: ["boxinrow1"] }, 1, 0, AT), "boxinrow1");
  assert.deepEqual([grown.width, grown.flex], ["84.6px", "none"], "one that grew to fill its row takes a size of its own");
  assert.deepEqual(((f) => [f.w, f.h])(resizeBy(d, { frame: "frameone1", nodes: [] }, 0, 10, AT).frames[0]!), [null, 210]);
  assert.equal(style(sizeTo(d, ["one111111"], "fit"), "one111111").width, "fit-content");
  assert.deepEqual(((s) => [s.width, s.height, s.left, s.top])(style(sizeTo(d, ["one111111"], "fill"), "one111111")), ["100%", "100%", "0px", "0px"]);
  const row = style(sizeTo(d, ["boxinrow2"], "fill", "width"), "boxinrow2");
  assert.deepEqual([row["flex-grow"], row.width, row.height], ["1", undefined, "30px"]);
  const back = style(sizeTo(sizeTo(d, ["boxinrow2"], "fill", "width"), ["boxinrow2"], "fit", "width"), "boxinrow2");
  assert.deepEqual([back["flex-grow"], back.width, back["min-width"]], [undefined, "fit-content", undefined]);
  const f = setFrame(d, "frameone1", { w: 400, h: 300 });
  assert.deepEqual(((x) => [x.w, x.h])(sizeTo(f, ["frameone1"], "fit").frames[0]!), [null, null]);
});

test("a key for letters turns on what not all have, then off again", () => {
  const d = design();
  const both = ["wordsone1", "boxinrow1"];
  const bold = letters(d, both, "bold", AT);
  assert.deepEqual(both.map((id) => style(bold, id)["font-weight"]), ["700", "700"]);
  assert.equal(style(letters(d, ["boxinrow1"], "bold", AT), "boxinrow1")["font-weight"], "400");
  assert.equal(style(letters(d, both, "underline", AT), "wordsone1")["text-decoration-line"], "underline");
  assert.equal(style(letters(d, both, "textBigger", AT), "wordsone1")["font-size"], "17px");
  assert.equal(style(letters(d, both, "textLighter", AT), "wordsone1")["font-weight"], "300");
  assert.equal(nodeIn(letters(d, both, "italic", AT, "hover"), "wordsone1")!.states?.hover?.["font-style"], "italic");
});

test("up, in and beside: what a key selects from what is selected", () => {
  const d = design();
  const flow = (...nodes: string[]) => ({ frame: "frametwo1", nodes });
  assert.deepEqual(outside(d, flow("deepdeep1")), flow("boxinrow1"));
  assert.deepEqual(outside(d, flow("boxinrow1")), flow());
  assert.deepEqual(outside(d, flow()), { frame: null, nodes: [] });
  assert.deepEqual(inside(d, flow()), flow("wordsone1", "boxinrow1", "boxinrow2"));
  assert.deepEqual(siblings(d, flow("boxinrow1")), flow("wordsone1", "boxinrow2"));
  assert.deepEqual(siblings(d, { frame: "frameone1", nodes: [] }), { frame: "frametwo1", nodes: [], frames: ["frametwo1", "framethr1"] });
  const locked = { ...d, frames: d.frames.map((f) => ({ ...f, root: { ...f.root, locked: true as const } })) };
  assert.ok(unlockAll(locked).frames.every((f) => !f.root.locked));
  assert.equal(unlockAll(d), d);
});

test("pasted in its place, it sits where that sat; pasted on top, over it", () => {
  const d = design();
  const was = JSON.stringify(d);
  const got = { nodes: readHtml(`<b data-d="pasted111" style="color:red;left:3px">New</b>`), frames: [] };
  const made = pasteFor(d, got, sel("one111111", "two222222"))!;
  assert.equal(made.sel.nodes.length, 2);
  assert.equal(nodeIn(made.doc, "one111111"), null);
  assert.deepEqual(made.sel.nodes.map((id) => [at(made.doc, id), style(made.doc, id).color, style(made.doc, id).position]), [[["10px", "20px"], "red", "absolute"], [["100px", "30px"], "red", "absolute"]]);
  assert.deepEqual(kids(made.doc, "freeroot1").slice(0, 2), made.sel.nodes, "in the same order");
  const over = pasteOn(d, got, { frame: "frametwo1", nodes: ["boxinrow2"] }, AT)!;
  assert.deepEqual([at(over.doc, over.sel.nodes[0]!), style(over.doc, "flowroot1").position], [["140px", "10px"], "relative"]);
  const root = pasteFor(d, got, { frame: "frameone1", nodes: [] })!;
  assert.equal(nodeIn(root.doc, "one111111"), null);
  assert.equal(root.doc.frames[0]!.id, "frameone1");
  // Nothing here writes over what it was given.
  assert.equal(JSON.stringify(d), was);
  assert.equal(setStyle(d, ["one111111"], {}), d);
});

test("words come back with their parts: what was there keeps its id, a new one is made, and equal neighbours are one", () => {
  const d = design();
  const p = nodeIn(d, "wordsone1")!;
  const text = p.children[0]!.id;
  const bold = setRich(d, "wordsone1", ["O", { tag: "b", kids: ["n"] }, { tag: "b", kids: ["e"] }, " more"]);
  const kids1 = nodeIn(bold, "wordsone1")!.children;
  assert.deepEqual(kids1.map((c) => [c.tag, c.text ?? c.children.map((x) => x.text).join("|")]), [["#text", "O"], ["b", "ne"], ["#text", " more"]]);
  assert.equal(kids1[0]!.id, text);
  // The same words are no change; taken out of bold they are one piece again.
  assert.equal(setRich(d, "wordsone1", ["One"]), d);
  assert.deepEqual(nodeIn(setRich(bold, "wordsone1", ["One more"]), "wordsone1")!.children.map((c) => c.text), ["One more"]);
  // Split in two, the first keeps its id and the second gets its own.
  const b = kids1[1]!.id;
  const split = nodeIn(setRich(bold, "wordsone1", ["O", { d: b, tag: "b", kids: ["n"] }, "x", { d: b, tag: "b", kids: ["e"] }]), "wordsone1")!.children;
  assert.equal(split[1]!.id, b);
  assert.notEqual(split[3]!.id, b);
  assert.equal(new Set(split.map((c) => c.id)).size, 4);
  // Nothing but the looks of letters, and no address that runs something.
  const bad = nodeIn(setRich(d, "wordsone1", [{ tag: "a", href: "javascript:alert(1)", kids: ["x"] }, { tag: "script", style: { "font-weight": "400", position: "fixed" }, kids: ["y"] }]), "wordsone1")!.children;
  assert.deepEqual(bad.map((c) => [c.tag, c.attrs, c.style]), [["a", {}, {}], ["span", {}, { "font-weight": "400" }]]);
  assert.equal(nodeIn(setRich(d, "wordsone1", ["a\nb"]), "wordsone1")!.style["white-space"], "pre-wrap");
});

test("words are made a link and are none again", () => {
  const d = design();
  const made = setLink(d, ["wordsone1", "boxinrow1"], "example.com/a");
  const a = nodeIn(made, "wordsone1")!.children[0]!;
  assert.deepEqual([a.tag, a.attrs.href, a.children[0]!.text], ["a", "https://example.com/a", "One"]);
  assert.equal(linkOf(nodeIn(made, "wordsone1")!), "https://example.com/a");
  assert.equal(nodeIn(made, "boxinrow1"), nodeIn(d, "boxinrow1"), "a box is no line of words");
  assert.equal(nodeIn(setLink(made, ["wordsone1"], "me@example.com"), "wordsone1")!.children[0]!.attrs.href, "mailto:me@example.com");
  assert.equal(setLink(made, ["wordsone1"], "javascript:alert(1)"), made);
  assert.deepEqual(nodeIn(setLink(made, ["wordsone1"], ""), "wordsone1"), nodeIn(d, "wordsone1"));
});

test("a cropped picture lies in a box of its own, which has the picture's place and look", () => {
  let d = design();
  d = { ...d, frames: [{ ...d.frames[0]!, root: oneRoot(readHtml(`<div data-d="picroot11"><img data-d="picture11" alt="A boat" src="asset:abcdefgh1" style="width:200px;height:100px;object-fit:cover;border-radius:8px"></div>`))! }] };
  const cut = cropTo(d, "picture11", { width: "100px", height: "50px" }, { x: -0.5, y: 0, w: 2, h: 2 });
  const [box, pic] = [nodeIn(cut.doc, cut.id)!, nodeIn(cut.doc, "picture11")!];
  assert.deepEqual([box.tag, box.name, box.style], ["div", "Picture", { width: "100px", height: "50px", "border-radius": "8px", overflow: "hidden", position: "relative" }]);
  assert.deepEqual([pic.attrs.alt, pic.style], ["A boat", { position: "absolute", left: "-50%", top: "0%", width: "200%", height: "200%", "max-width": "none" }]);
  // Again: no second box.
  const again = cropTo(cut.doc, cut.id, { width: "80px" }, { x: 0, y: 0, w: 2.5, h: 2 });
  assert.equal(again.id, cut.id);
  assert.deepEqual([nodeIn(again.doc, cut.id)!.style.width, nodeIn(again.doc, "picture11")!.style.width, kids(again.doc, cut.id)], ["80px", "250%", ["picture11"]]);
});

test("an arrow key moves what is held by one inset for all sides, by four of them, or by some", () => {
  assert.deepEqual(nudgePatch({ inset: "10px 20px" }, { left: 20, top: 10 }, 1, 0), { left: "21px", right: "19px" });
  assert.deepEqual(nudgePatch({ inset: "10px" }, { left: 10, top: 10 }, 0, 2), { top: "12px", bottom: "8px" });
  assert.deepEqual(nudgePatch({ inset: "auto 4px 0 auto" }, { left: 50, top: 60 }, 3, 0), { left: "53px", right: "1px" });
  assert.deepEqual(nudgePatch({ left: "4px" }, { left: 4, top: 0 }, 1, 1), { left: "5px", top: "1px" });
});

test("let go in another box while a state is designed: it is there in that state, and still as far from it at rest", () => {
  const d = setStyle(design(), ["one111111"], { left: "30px" }, "hover");
  const put = { inset: null, right: null, position: "absolute", left: "100px", top: "50px" };
  const next = nodeIn(layAs(d, "one111111", put, "hover"), "one111111")!;
  assert.deepEqual([next.style.left, next.style.top, next.states!.hover], ["80px", "50px", { left: "100px" }]);
  const rest = nodeIn(layAs(d, "one111111", put, null), "one111111")!;
  assert.deepEqual([rest.style.left, rest.states!.hover], ["100px", { left: "30px" }]);
  const plain = nodeIn(layAs(design(), "one111111", put, "hover"), "one111111")!;
  assert.deepEqual([plain.style.left, plain.states], ["100px", undefined], "a state that says nothing of its place still says nothing");
});
