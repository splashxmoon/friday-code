// The right panel's own rules (src/client/design/inspect-*.ts): gradients, filters, places, colours, fonts and typed styles.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { DesignDoc, DNode } from "../src/design-model.js";
import { swapped } from "../src/client/design/inspect-acts.js";
import { restack, stackIn } from "../src/client/design/inspect-desk.js";
import { swapPicture } from "../src/client/design/inspect-fill.js";
import { uncut } from "../src/client/design/inspect-letters.js";
import { familiesOf, isGeneric, partsOf, readTags, writeTags } from "../src/client/design/inspect-fonts.js";
import { readFont } from "../src/client/design/inspect-font.js";
import { readStyle } from "../src/client/design/inspect-other.js";
import {
  alignBoxes, blendAs, bookOf, colorAt, colorThere, mapColors, moveStop, pinChange, readBlend, readDrop, readFilter, readNumber, readPin, recolor, shiftChange, spotNow, usedColors, writeBlend, writeDrop, writeFilter,
} from "../src/client/design/inspect-values.js";

const book = bookOf([{ name: "--brand", value: "#ff0000", kind: "color" }, { name: "--font-brand", value: "Geist, sans-serif", kind: "font" }]);
const node = (id: string, style: Record<string, string>, children: DNode[] = [], more: Partial<DNode> = {}): DNode => ({ id, tag: "div", attrs: {}, style, children, ...more });

test("a gradient of any kind with any number of stops is read and written back the same", () => {
  for (const css of [
    "linear-gradient(90deg, #ff0000 0%, #00ff00 30%, #0000ff 60%, #ffffff 100%)",
    "conic-gradient(from 45deg at 20% 80%, #ff0000 0%, #0000ff 100%)",
    "repeating-linear-gradient(45deg, #000000 0%, #ffffff 10%)",
  ])
    assert.deepEqual(readBlend(writeBlend(readBlend(css)!)), readBlend(css), css);
  const r = readBlend("radial-gradient(circle at 20% 50%, red, var(--brand) 40%, blue)")!;
  assert.deepEqual([r.kind, r.x, r.y, r.stops.length, r.stops[1]!.color], ["radial", 20, 50, 3, "var(--brand)"]);
  // A stop that says no place stands evenly between its neighbours.
  assert.deepEqual(readBlend("linear-gradient(red, lime, blue)")!.stops.map((s) => s.at), [0, 50, 100]);
  assert.equal(readBlend("linear-gradient(red 10px, blue)"), null, "places in lengths can't be shown on a bar, so they are left as they are");
  assert.equal(readBlend("url(asset:abc)"), null);
});
test("another kind of gradient keeps its colours, and a stop dragged past another changes places with it", () => {
  const b = readBlend("linear-gradient(90deg, #ff0000 0%, #00ff00 50%, #0000ff 100%)")!;
  const c = blendAs(b, "conic");
  assert.equal(c.kind, "conic");
  assert.deepEqual(c.stops, b.stops);
  const m = moveStop(b.stops, 0, 70);
  assert.equal(m.i, 1);
  assert.deepEqual(m.stops.map((s) => [s.color, s.at]), [["#00ff00", 50], ["#ff0000", 70], ["#0000ff", 100]]);
  assert.match(colorAt([{ color: "#000000", at: 0 }, { color: "#ffffff", at: 100 }], 50, book), /^#(7f7f7f|808080)$/i);
});
test("filters are numbers a person knows, and what has none is left alone", () => {
  assert.deepEqual(readFilter("brightness(1.1)"), { fn: "brightness", n: 110 });
  assert.deepEqual(readFilter("blur(4px)"), { fn: "blur", n: 4 });
  assert.deepEqual(readFilter("hue-rotate(0.5turn)"), { fn: "hue-rotate", n: 180 });
  assert.equal(readFilter("url(#wave)"), null);
  assert.equal(readFilter(writeFilter("contrast", 140))!.n, 140);
  const d = readDrop("drop-shadow(0 4px 8px #ff0000)", book)!;
  assert.deepEqual([d.x, d.y, d.blur], [0, 4, 8]);
  assert.deepEqual(readDrop(writeDrop(d), book), d);
});
test("numbers take sums and units, and nothing else", () => {
  assert.equal(readNumber("40+16", "", -1000, 1000), 56);
  assert.equal(readNumber("100/4", "%", 0, 100), 25);
  assert.equal(readNumber("0.5turn", "°", -360, 360), 180);
  assert.equal(readNumber("900", "%", 0, 100), 100, "held at its limit");
  assert.equal(readNumber("", "", 0, 10), "");
  for (const bad of ["abc", "alert(1)", "1;2", "2**9"]) assert.equal(readNumber(bad, "", 0, 1000), null, bad);
});
test("moved from where it stands: placed by its edge, in the flow drawn that far from it", () => {
  assert.deepEqual(shiftChange({}, { position: "static" }, { dx: 16, dy: 0 }), { position: "relative", left: "16px" });
  assert.deepEqual(shiftChange({ position: "absolute", right: "10px" }, { right: "10px", left: "70px" }, { dx: 5, dy: 0 }), { right: "5px" });
  // The board's measure may be a drag behind: what the design says by now counts.
  const m = { x: 100, y: 40, css: { position: "absolute", left: "80px", top: "20px" } };
  assert.deepEqual(spotNow({ position: "absolute", left: "95px", top: "20px" }, m, { x: 20, y: 20 }), { x: 95, y: 20 });
  assert.deepEqual([...alignBoxes([{ id: "a", x: 10, y: 0, w: 20, h: 20 }], "right", { id: "", x: 0, y: 0, w: 100, h: 50 })], [["a", { dx: 70, dy: 0 }]]);
});
test("what it holds to is read from its edges, and changing that leaves it where it is", () => {
  const css = { left: "300px", right: "60px", width: "60px", top: "400px", bottom: "100px", height: "60px" };
  assert.equal(readPin({ left: "300px" }, "width"), "start");
  assert.equal(readPin({ right: "60px" }, "width"), "end");
  const end = pinChange({ position: "absolute", left: "300px", width: "60px" }, css, "width", "end")!;
  assert.deepEqual([end.left ?? null, end.right], [null, "60px"]);
  const both = pinChange({ position: "absolute", left: "300px", width: "60px" }, css, "width", "both")!;
  assert.deepEqual([both.right, both.width ?? null], ["60px", null]);
  for (const to of ["start", "end", "both", "middle", "scale"] as const) {
    const change = pinChange({ position: "absolute", left: "300px", width: "60px" }, css, "width", to)!;
    const next = Object.fromEntries(Object.entries({ left: "300px", width: "60px", ...change }).filter(([, v]) => v)) as Record<string, string>;
    assert.equal(readPin(next, "width"), to, to);
  }
});
test("a colour is changed everywhere it is and nowhere else", () => {
  const n = node("aaaa", { "background-image": "linear-gradient(#ff0000, rgba(0, 0, 255, 0.5))", "box-shadow": "0 1px 2px red", "font-family": '"Red Hat"' }, [node("bbbb", { color: "#f00" }, [], { states: { hover: { color: "red" } } }), node("cccc", { color: "var(--brand)" })]);
  const used = usedColors([n], book);
  assert.deepEqual(used.map((u) => [u.value, u.count]), [["#ff0000", 4], ["#0000ff80", 1], ["var(--brand)", 1]].sort((a, b) => Number(b[1]) - Number(a[1])));
  const red = used[0]!;
  const next = recolor(n, red.places.get("aaaa")!, "#00ff00", book);
  assert.equal(next.style["background-image"], "linear-gradient(#00ff00, rgba(0, 0, 255, 0.5))");
  assert.equal(next.style["box-shadow"], "0 1px 2px #00ff00");
  assert.equal(next.style["font-family"], '"Red Hat"', "a name with a colour in it is no colour");
  const child = recolor(n.children[0]!, red.places.get("bbbb")!, "#00ff00", book);
  assert.equal(child.states!.hover!.color, "#00ff00");
  assert.equal(colorThere(child, 0, book), "#00ff00");
  assert.equal(mapColors("url(data:image/svg+xml;red) red", book, () => "blue"), "url(data:image/svg+xml;red) blue");
});
test("a list changed in a state says only what differs, and what it rests with stays", () => {
  const doc = { frames: [{ id: "ffff", name: "", x: 0, y: 0, w: 1, h: 1, root: node("aaaa", { "box-shadow": "0 1px 2px #000000, 0 9px 9px #ff0000", "background-color": "#ffffff" }) }] } as unknown as DesignDoc;
  const root = (d: DesignDoc) => d.frames[0]!.root;
  const none = root(restack(doc, "aaaa", "hover", "box-shadow", []));
  assert.equal(none.states!.hover!["box-shadow"], "none");
  assert.equal(none.style["box-shadow"], "0 1px 2px #000000, 0 9px 9px #ff0000");
  const same = root(restack(doc, "aaaa", "hover", "box-shadow", stackIn(root(doc), null, "box-shadow")!));
  assert.equal(same.states?.hover?.["box-shadow"], undefined);
  // At rest one can be hidden: it is kept, and shows nowhere in the style.
  const items = stackIn(root(doc), null, "box-shadow")!;
  const hid = root(restack(doc, "aaaa", null, "box-shadow", [{ ...items[0]!, off: true }, items[1]!]));
  assert.equal(stackIn(hid, null, "box-shadow")!.length, 2);
  assert.doesNotMatch(hid.style["box-shadow"]!, /1px 2px/);
});
test("fill and border change places, and one alone goes over", () => {
  const both = swapped(node("aaaa", { "background-color": "#111111", border: "2px solid #eeeeee" }), null);
  assert.equal(both["background-color"], "#eeeeee");
  assert.equal(both["border-top-color"], "#111111");
  const one = swapped(node("aaaa", { "background-color": "#111111" }), null);
  assert.deepEqual([one["background-color"], one["border-left-width"], one["border-left-color"]], [null, "1px", "#111111"]);
  const back = swapped(node("aaaa", { border: "1px solid #111111" }), null);
  assert.deepEqual([back["background-color"], back["border-left-width"]], ["#111111", null]);
  assert.deepEqual(swapped(node("aaaa", {}), null), {});
});
test("a font by name gets something to fall back on, and only a name is taken", () => {
  assert.equal(readFont("Fira Code", book), '"Fira Code", sans-serif');
  assert.equal(readFont("geist", book), "var(--font-brand)");
  assert.equal(readFont("Source Sans 3", book), '"Source Sans 3", sans-serif');
  for (const bad of ["a;b", "x}", "url(http://x)", 'half"', "a\\b"]) assert.equal(readFont(bad, book), null, bad);
  assert.deepEqual(familiesOf(`"Fira Code", 'A, B', serif`), ["Fira Code", "A, B", "serif"]);
  assert.ok(isGeneric("ui-monospace") && !isGeneric("Georgia"));
});
test("what a font can do is read from its own file, and a file that isn't one is refused", async () => {
  const b = readFileSync(new URL("../public/fonts/inter-latin-400.ttf", import.meta.url));
  const read = (from: number, length: number) => Promise.resolve(new DataView(b.buffer, b.byteOffset + from, length));
  const parts = await partsOf(read, b.length);
  assert.ok(parts.features.some((f) => f.tag === "tnum") && parts.features.find((f) => f.tag === "calt")!.usual);
  assert.deepEqual(parts.axes, []);
  const junk = new Uint8Array(64).fill(255);
  await assert.rejects(partsOf((from, length) => Promise.resolve(new DataView(junk.buffer, from, length)), 64));
  assert.equal(writeTags(readTags(`"tnum", "ss01" on, "liga" off`)), '"tnum" 1, "ss01" 1, "liga" 0');
  assert.equal(writeTags(new Map()), null);
});
test("a typed style has to be one, and fetches nothing", () => {
  const yes = () => true;
  assert.deepEqual(readStyle(" Cursor ", "pointer;", book, yes), { cursor: "pointer" });
  assert.equal(readStyle("cursor", "nonsense", book, () => false), null);
  for (const [p, v] of [["background", "url(https://x.test/a.png)"], ["behavior", "x"], ["cursor", "u\\72l(https://x)"], ["cursor", "pointer} body{color:red"], ["mask", "image-set('https://x' 1x)"]] as const) assert.equal(readStyle(p, v, book, yes), null, `${p}: ${v}`);
});

test("a picture picked for a fill goes in that fill, wherever it is by then, and nowhere once it is gone", () => {
  const list = ["url(asset:aaaaaa)", "#ff0000", "url(asset:bbbbbb)"].map((value) => ({ value }));
  const values = (l: { value: string }[]) => l.map((x) => x.value);
  assert.deepEqual(values(swapPicture(list, "url(asset:bbbbbb)", "asset:cccccc", 2)), ["url(asset:aaaaaa)", "#ff0000", "url(asset:cccccc)"]);
  assert.deepEqual(values(swapPicture(list.slice(1), "url(asset:bbbbbb)", "asset:cccccc", 2)), ["#ff0000", "url(asset:cccccc)"]);
  assert.equal(swapPicture(list, "url(asset:gone11)", "asset:cccccc", 0), list);
});

test("words no longer cut short keep what the box had of its own", () => {
  assert.deepEqual(uncut({ display: "flex", "overflow-x": "hidden", "overflow-y": "hidden" }), { "-webkit-line-clamp": null, "-webkit-box-orient": null });
  assert.deepEqual(uncut({ display: "-webkit-box", "-webkit-line-clamp": "2", "overflow-x": "hidden", "overflow-y": "auto" }), { "-webkit-line-clamp": null, "-webkit-box-orient": null, display: null, "overflow-x": null });
});
