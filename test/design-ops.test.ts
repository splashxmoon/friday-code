import assert from "node:assert/strict";
import { test } from "node:test";
import { allIds, findNode, freshIds, isDesignId, oneRoot, parentOf, readHtml, textOf, walk, type DesignDoc, type DesignFrame, type DNode } from "../src/design-model.js";
import {
  addFrame, blankNode, cleanSelection, duplicate, frameOf, freeSpot, group, insert, lift, lookOf, mergeDocs, move, nodeCount, nodeIn, patchStyle, remove, replaceNode, sameNode, setAttr, setFlags, setFrame, setFx, setMotion, setStyle, setText, shift, styleValue, toEnd, ungroup,
} from "../src/design-ops.js";

const CARD = `<div data-d="card" data-name="Card" style="display: flex; flex-direction: column; gap: 12px; padding: 16px; color: #111">
  <h3 data-d="title">Go <b data-d="bold">Pro</b> now</h3>
  <p data-d="text">Everything in Free</p>
  <div data-d="row1" style="display: flex; gap: 8px"><button data-d="btn1">Yes</button><button data-d="btn2">No</button><button data-d="btn3">Later</button></div>
  <svg data-d="icon" viewBox="0 0 24 24"><path data-d="path1" d="M0 0"/><path data-d="path2" d="M1 1"/></svg>
  <img data-d="pict" alt="">
</div>`;
const ids = new Set(["card", "title", "bold", "text", "row1", "btn1", "btn2", "btn3", "icon", "path1", "path2", "pict"]);
/** Frozen all through: anything that writes to what it was given throws. */
const freeze = <T>(v: T): T => {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(freeze);
  }
  return v;
};
const doc = (o: Partial<DesignDoc> = {}): DesignDoc =>
  freeze({ id: "d1abc", name: "Card", frames: [{ id: "frame1", name: "Default", x: 0, y: 0, w: 320, h: null, root: oneRoot(readHtml(CARD, ids))! }, { id: "frame2", name: "Hover", x: 400, y: 0, w: 320, h: null, root: oneRoot(readHtml('<div data-d="other"><p data-d="para">Hi</p></div>', new Set(["other", "para"])))! }], tokens: [], notes: [], uses: [], rev: 3, by: "Ann", createdAt: 1, updatedAt: 1, ...o });
const kids = (d: DesignDoc, id: string) => nodeIn(d, id)!.children.map((c) => c.id);
const uniqueIds = (d: DesignDoc) => {
  const seen: string[] = [];
  for (const f of d.frames) walk(f.root, (n) => void seen.push(n.id));
  assert.equal(new Set(seen).size, seen.length, "an id is used twice");
  assert.ok(seen.every(isDesignId), seen.find((x) => !isDesignId(x)));
  assert.equal(new Set(d.frames.map((f) => f.id)).size, d.frames.length);
};

test("a shorthand and its parts never say two things", () => {
  const p = (style: Record<string, string>, patch: Record<string, string | null>) => Object.entries(patchStyle(style, patch)).map(([k, v]) => `${k}: ${v}`).join("; ");
  assert.equal(p({ "padding-left": "4px", color: "red" }, { padding: "8px" }), "padding: 8px; color: red");
  assert.equal(p({ padding: "8px 12px" }, { "padding-left": "4px" }), "padding-top: 8px; padding-right: 12px; padding-bottom: 8px; padding-left: 4px");
  assert.equal(p({ padding: "8px" }, { "padding-left": "8px" }), "padding: 8px", "what it says already is no change");
  assert.equal(p({ padding: "8px" }, { "padding-left": null }), "padding-top: 8px; padding-right: 8px; padding-bottom: 8px");
  assert.equal(p({ padding: "calc(1px + 2px) var(--x)" }, { "padding-top": "0" }), "padding-top: 0; padding-right: var(--x); padding-bottom: calc(1px + 2px); padding-left: var(--x)");
  assert.equal(p({ margin: "0 auto" }, { "margin-top": "8px" }), "margin-top: 8px; margin-right: auto; margin-bottom: 0; margin-left: auto");
  assert.equal(p({ "border-radius": "8px" }, { "border-top-left-radius": "0" }), "border-top-left-radius: 0; border-top-right-radius: 8px; border-bottom-right-radius: 8px; border-bottom-left-radius: 8px");
  assert.equal(p({ "border-top-left-radius": "0", "border-bottom-left-radius": "2px" }, { "border-radius": "8px" }), "border-radius: 8px");
  assert.equal(p({ gap: "8px 4px" }, { "row-gap": "2px" }), "row-gap: 2px; column-gap: 4px");
  assert.equal(p({ background: "red" }, { "background-color": "blue" }), "background-color: blue");
  assert.equal(p({ "background-color": "red" }, { background: "linear-gradient(red, blue)" }), "background: linear-gradient(red, blue)");
  assert.equal(p({ background: "url('a.png') center / cover no-repeat red" }, { "background-color": "blue" }), "background-image: url('a.png'); background-position: center; background-size: cover; background-repeat: no-repeat; background-color: blue");
  assert.equal(p({ border: "1px solid red" }, { "border-color": "blue" }), "border-width: 1px; border-style: solid; border-color: blue");
  assert.equal(p({ border: "1px solid red" }, { "border-top": "none" }), "border-top: none; border-right: 1px solid red; border-bottom: 1px solid red; border-left: 1px solid red");
  assert.equal(p({ "border-color": "red", "border-width": "2px" }, { border: "1px solid blue" }), "border: 1px solid blue");
  assert.equal(p({ inset: "0" }, { left: "10px" }), "top: 0; right: 0; bottom: 0; left: 10px");
  assert.equal(p({ flex: "1" }, { "flex-basis": "100px" }), "flex-grow: 1; flex-shrink: 1; flex-basis: 100px");
  assert.equal(p({ padding: "8px" }, { padding: null }), "");
  assert.equal(p({ color: "red" }, { "": "x", color: "red; } body {" }), "color: red", "what isn't a style is left out");
});

test("a longhand that stays comes after the shorthand it is over", () => {
  // A background nobody can take apart: the colour goes after it, or it would be lost under it.
  const out = Object.keys(patchStyle({ "background-color": "red", background: "var(--a) var(--b) !x" }, { "background-color": "blue" }));
  assert.equal(out.at(-1), "background-color");
  const order = Object.keys(patchStyle({ font: "12px Inter", color: "red" }, { "font-size": "20px" }));
  assert.ok(order.indexOf("font-size") > order.indexOf("font"), order.join());
});

test("a value is read through the shorthands over it", () => {
  assert.equal(styleValue({ padding: "8px 12px" }, "padding-left"), "12px");
  assert.equal(styleValue({ padding: "8px", "padding-left": "2px" }, "padding-left"), "2px");
  assert.equal(styleValue({ "padding-left": "2px", padding: "8px" }, "padding-left"), "8px", "the later one wins");
  assert.equal(styleValue({ "padding-top": "2px", "padding-right": "2px", "padding-bottom": "2px", "padding-left": "2px" }, "padding"), "2px");
  assert.equal(styleValue({ border: "1px solid red" }, "border-top-color"), "red");
  assert.equal(styleValue({}, "padding-left"), null);
  assert.equal(styleValue({ color: "red" }, "color"), "red");
});

test("styles go on elements and their states, and an empty state goes", () => {
  const d = doc();
  const on = setStyle(d, ["btn1", "btn2"], { color: "red" }, "hover");
  assert.deepEqual(nodeIn(on, "btn1")!.states, { hover: { color: "red" } });
  assert.deepEqual(nodeIn(on, "btn1")!.style, {}, "the element itself is as it was");
  const more = setStyle(on, ["btn1"], { opacity: "0.5" }, "disabled");
  const back = setStyle(more, ["btn1"], { color: null }, "hover");
  assert.deepEqual(nodeIn(back, "btn1")!.states, { disabled: { opacity: "0.5" } });
  assert.ok(!("states" in nodeIn(setStyle(back, ["btn1"], { opacity: "" }, "disabled"), "btn1")!), "the last state takes the field with it");
  assert.equal(setStyle(on, ["btn1"], { color: "red" }, "hover"), on, "nothing to do is the same design");
  assert.equal(setStyle(d, ["nobody"], { color: "red" }), d);
  assert.equal(setStyle(d, [], { color: "red" }), d);
  assert.equal(nodeIn(setStyle(d, ["frame1"], { color: "red" }), "card")!.style.color, "red", "a frame's own selection is its root");
});

test("only what changed is a new object", () => {
  const d = doc();
  const next = setStyle(d, ["btn2"], { color: "red" });
  assert.equal(next.frames[1], d.frames[1]);
  assert.notEqual(next.frames[0], d.frames[0]);
  assert.equal(nodeIn(next, "title"), nodeIn(d, "title"));
  assert.equal(nodeIn(next, "btn1"), nodeIn(d, "btn1"));
  assert.notEqual(nodeIn(next, "row1"), nodeIn(d, "row1"));
});

test("attributes are set and cleared, never what a design may not hold", () => {
  const d = doc();
  assert.equal(nodeIn(setAttr(d, "pict", "alt", "A boat"), "pict")!.attrs.alt, "A boat");
  assert.equal(nodeIn(setAttr(d, "btn1", "disabled", ""), "btn1")!.attrs.disabled, "");
  assert.ok(!("viewBox" in nodeIn(setAttr(d, "icon", "viewBox", null), "icon")!.attrs));
  for (const [k, v] of [["onclick", "x()"], ["style", "color: red"], ["data-d", "zzzz"], ["href", "javascript:alert(1)"]] as const) assert.equal(setAttr(d, "btn1", k, v), d, k);
});

test("typing changes only the words that differ", () => {
  const d = doc();
  const a = setText(d, "title", "Go Pro today");
  assert.equal(textOf(nodeIn(a, "title")!), "Go Pro today");
  assert.equal(nodeIn(a, "bold"), nodeIn(d, "bold"), "what is bold stays bold");
  assert.equal(textOf(nodeIn(setText(d, "title", "Go Premium now"), "title")!), "Go Premium now");
  assert.equal(textOf(nodeIn(setText(d, "text", ""), "text")!), "");
  assert.equal(textOf(nodeIn(setText(setText(d, "text", ""), "text", "Back"), "text")!), "Back");
  const lines = nodeIn(setText(d, "text", "One\r\nTwo"), "text")!;
  assert.equal(textOf(lines), "One\nTwo");
  assert.equal(lines.style["white-space"], "pre-wrap", "a line break shows");
  assert.equal(setText(d, "text", "Everything in Free"), d);
  assert.equal(setText(d, "pict", "x"), d, "a picture holds no words");
  const piece = nodeIn(d, "text")!.children[0]!.id;
  assert.equal(textOf(nodeIn(setText(d, piece, "New"), "text")!), "New");
});

test("name, hidden, locked, effects and motion", () => {
  const d = doc();
  assert.equal(nodeIn(setFlags(d, ["text"], { name: " Words " }), "text")!.name, "Words");
  assert.ok(!("name" in nodeIn(setFlags(d, ["card"], { name: "" }), "card")!));
  assert.equal(setFlags(d, ["frame1"], { name: "First" }).frames[0]!.name, "First");
  const hid = setFlags(d, ["text", "btn1"], { hidden: true });
  assert.equal(nodeIn(hid, "text")!.hidden, true);
  assert.ok(!("hidden" in nodeIn(setFlags(hid, ["text"], { hidden: false }), "text")!));
  assert.equal(setFlags(d, ["text"], { hidden: false }), d);
  const fx = setFx(d, ["card"], { kind: "water", color: "#3a9698", amount: 50, scale: 50, speed: 40 });
  assert.equal(nodeIn(fx, "card")!.fx!.kind, "water");
  assert.equal(setFx(fx, ["card"], { kind: "water", color: "#3a9698", amount: 50, scale: 50, speed: 40 }), fx);
  assert.ok(!("fx" in nodeIn(setFx(fx, ["card"], null), "card")!));
  const mo = setMotion(d, ["btn1"], { hover: "lift", ms: 200 });
  assert.equal(nodeIn(mo, "btn1")!.motion!.hover, "lift");
  assert.ok(!("motion" in nodeIn(setMotion(mo, ["btn1"], { ms: 200 }), "btn1")!), "motion that moves nothing is none");
});

test("things are put in, moved between frames and taken out", () => {
  const d = doc();
  const box = blankNode("box");
  assert.equal(nodeIn(insert(d, "row1", [box], 1), "row1")!.children[1], box, "a new one keeps its id");
  assert.notEqual(kids(insert(insert(d, "row1", [box]), "row1", [box]), "row1").at(-1), box.id, "put in twice, the second is another");
  assert.equal(insert(d, "pict", [box]), d);
  assert.equal(insert(d, "icon", [box]), d, "a box in a drawing shows nothing");
  assert.equal(move(d, ["path1"], "row1", 0), d);
  assert.deepEqual(kids(move(d, ["btn3"], "row1", 0), "row1"), ["btn3", "btn1", "btn2"]);
  assert.deepEqual(kids(move(d, ["btn1"], "row1", 2), "row1"), ["btn2", "btn1", "btn3"], "before the one that is third now");
  assert.equal(move(d, ["btn1"], "row1", 0), d);
  assert.equal(move(d, ["btn1"], "row1", 1), d);
  const across = move(d, ["btn3", "btn1"], "other", 0);
  assert.deepEqual(kids(across, "other"), ["btn1", "btn3", "para"], "in the order the design has them");
  assert.deepEqual(kids(across, "row1"), ["btn2"]);
  assert.equal(frameOf(across, "btn1")!.id, "frame2");
  assert.equal(move(d, ["row1"], "btn1", 0), d, "never inside itself");
  assert.equal(move(d, ["card"], "other", 0), d, "a frame's root stays its root");
  const less = remove(d, { frame: "frame1", nodes: ["row1", "btn1", "text"] });
  assert.equal(nodeIn(less, "btn1"), null);
  assert.equal(less.frames[1], d.frames[1]);
  assert.equal(remove(d, { frame: "frame1", nodes: ["card"] }), d);
  assert.equal(remove(d, { frame: null, nodes: [] }), d);
});

test("notes follow what they are on", () => {
  const note = (id: string, frame: string, node?: string) => ({ id, frame, ...(node ? { node } : {}), x: 1, y: 2, text: id, by: "Ann", at: 1 });
  const d = doc({ notes: [note("note1", "frame1", "btn1"), note("note2", "frame1"), note("note3", "frame2", "para")] });
  assert.deepEqual(remove(d, { frame: "frame1", nodes: [] }).notes.map((n) => n.id), ["note3"], "a frame takes its notes with it");
  const off = remove(d, { frame: "frame1", nodes: ["btn1"] }).notes;
  assert.deepEqual([off.length, "node" in off[0]!, off[0]!.frame], [3, false, "frame1"], "one on something gone stays on the frame");
  assert.equal(move(d, ["btn1"], "other", 0).notes[0]!.frame, "frame2");
  assert.equal(setStyle(d, ["btn1"], { color: "red" }).notes, d.notes);
});

test("one place earlier or later, several together", () => {
  const d = doc();
  assert.deepEqual(kids(shift(d, ["btn1", "btn2"], 1), "row1"), ["btn3", "btn1", "btn2"]);
  assert.deepEqual(kids(shift(d, ["btn3"], -1), "row1"), ["btn1", "btn3", "btn2"]);
  assert.equal(shift(d, ["btn2", "btn3"], 1), d, "at the end they stay as they are");
  assert.equal(shift(d, ["btn1"], -1), d);
});

test("all the way to the front or the back, several together in their order", () => {
  const d = doc();
  assert.deepEqual(kids(toEnd(d, ["btn1"], 1), "row1"), ["btn2", "btn3", "btn1"]);
  assert.deepEqual(kids(toEnd(d, ["btn3", "btn1"], 1), "row1"), ["btn2", "btn1", "btn3"], "in the order the design has them");
  assert.deepEqual(kids(toEnd(d, ["btn3"], -1), "row1"), ["btn3", "btn1", "btn2"]);
  assert.deepEqual(kids(toEnd(d, ["btn2", "path2"], -1), "row1"), ["btn2", "btn1", "btn3"], "each among its own siblings");
  assert.deepEqual(kids(toEnd(d, ["btn2", "path2"], -1), "icon"), ["path2", "path1"]);
  assert.equal(toEnd(d, ["btn3"], 1), d, "at the front already it stays as it is");
  assert.equal(toEnd(d, ["btn1", "btn2"], -1), d);
  assert.equal(toEnd(d, ["card"], 1), d, "a frame's root has no siblings");
  assert.equal(toEnd(d, ["nothere"], 1), d);
});

test("an element's look leaves out where it is and how big", () => {
  const look = lookOf({ position: "absolute", left: "4px", top: "8px", width: "120px", "min-height": "40px", "margin-top": "6px", "z-index": "2", "grid-column": "1 / 3", "background-color": "red", "border-top-left-radius": "8px", opacity: "0.5", padding: "12px", color: "#111", "box-shadow": "none" });
  assert.deepEqual(look, { "background-color": "red", "border-top-left-radius": "8px", opacity: "0.5", padding: "12px", color: "#111", "box-shadow": "none" });
  const d = setStyle(doc(), ["btn2"], { width: "80px" });
  const pasted = setStyle(d, ["btn2", "btn3"], lookOf({ ...nodeIn(d, "card")!.style, width: "999px" }));
  assert.equal(nodeIn(pasted, "btn2")!.style.width, "80px", "its own size stays");
  assert.equal(nodeIn(pasted, "btn3")!.style.color, "#111");
  assert.equal(nodeIn(pasted, "btn3")!.style.gap, "12px");
});

test("a copy has ids of its own and lands beside what it is of", () => {
  const d = doc();
  const two = duplicate(d, { frame: "frame1", nodes: ["btn1", "btn2"] });
  assert.deepEqual(kids(two.doc, "row1"), ["btn1", "btn2", ...two.sel.nodes, "btn3"]);
  uniqueIds(two.doc);
  const f = duplicate(d, { frame: "frame1", nodes: [] });
  const made = f.doc.frames[1]!;
  assert.deepEqual([f.doc.frames.length, made.name, f.sel.frame, f.sel.nodes], [3, "Default copy", made.id, []]);
  assert.ok(made.x >= 720 + 80, `clear of the one beside it: ${made.x}`);
  uniqueIds(f.doc);
  assert.equal(duplicate(f.doc, { frame: "frame1", nodes: [] }).doc.frames[1]!.name, "Default copy 2");
  assert.equal(duplicate(d, { frame: null, nodes: [] }).doc, d);
  const abs = setStyle(d, ["btn1"], { position: "absolute", left: "10px", top: "20px" });
  const c = duplicate(abs, { frame: "frame1", nodes: ["btn1"] });
  assert.deepEqual([nodeIn(c.doc, c.sel.nodes[0]!)!.style.left, nodeIn(c.doc, c.sel.nodes[0]!)!.style.top], ["26px", "36px"], "one placed by hand isn't exactly on the first");
});

test("grouping keeps order and place, and comes apart again", () => {
  const d = doc();
  const g = group(d, ["btn3", "btn1"]);
  assert.deepEqual(kids(g.doc, "row1"), [g.id, "btn2"]);
  assert.deepEqual(kids(g.doc, g.id!), ["btn1", "btn3"]);
  assert.deepEqual(nodeIn(g.doc, g.id!)!.style, { display: "flex", "flex-direction": "row", gap: "8px" }, "the way its parent runs, with its spacing");
  assert.equal(nodeIn(group(d, ["title", "text"], "row").doc, "title")!.id, "title");
  assert.deepEqual(group(d, ["title", "btn1"]), { doc: d, id: null }, "only siblings");
  assert.deepEqual(group(d, ["card"]), { doc: d, id: null });
  assert.equal(nodeIn(group(d, ["path1", "path2"]).doc, "icon")!.children[0]!.tag, "g", "in a drawing it is a drawing's group");
  const back = ungroup(g.doc, g.id!);
  assert.deepEqual([kids(back.doc, "row1"), back.ids], [["btn1", "btn3", "btn2"], ["btn1", "btn3"]]);
  assert.deepEqual(ungroup(d, "text"), { doc: d, ids: [] }, "words alone stay in their box");
  assert.deepEqual(ungroup(d, "card"), { doc: d, ids: [] });

  let abs = setStyle(d, ["btn1"], { position: "absolute", left: "10px", top: "30px", width: "50px", height: "20px" });
  abs = setStyle(abs, ["btn2"], { position: "absolute", left: "100px", top: "10px", width: "40px", height: "20px" });
  const a = group(abs, ["btn1", "btn2"]);
  assert.deepEqual(nodeIn(a.doc, a.id!)!.style, { position: "absolute", left: "10px", top: "10px", width: "130px", height: "40px" });
  assert.deepEqual([nodeIn(a.doc, "btn1")!.style.left, nodeIn(a.doc, "btn1")!.style.top, nodeIn(a.doc, "btn2")!.style.left], ["0px", "20px", "90px"]);
  const u = ungroup(a.doc, a.id!).doc;
  assert.deepEqual([nodeIn(u, "btn1")!.style.left, nodeIn(u, "btn2")!.style.top], ["10px", "10px"], "back where they were");
});

test("frames: told how tall the others came out, new ones make rows that keep the whole design big, in columns", () => {
  const card = (id: string, x: number, y: number, w = 300): DesignFrame => ({ id, name: id, x, y, w, h: null, root: blankNode("frame") });
  const tall = new Map([["f1", 319], ["f2", 319], ["f3", 279], ["f4", 311]]);
  const two = [card("f1", 0, 0), card("f2", 380, 0)];
  assert.deepEqual(freeSpot({ frames: two.slice(0, 1) }, 300, tall), { x: 380, y: 0 }, "beside the first");
  assert.deepEqual(freeSpot({ frames: two }, 246, tall), { x: 0, y: 399 }, "a third would make the row too long to see: a new row");
  const three = [...two, card("f3", 0, 399, 246)];
  assert.deepEqual(freeSpot({ frames: three }, 300, tall), { x: 380, y: 399 }, "under the second, not 54 short of it");
  assert.deepEqual(freeSpot({ frames: [...two, card("new", 0, 399, 246)] }, 300, tall), { x: 760, y: 0 }, "one nobody has measured: right of everything, where nothing can be under it");
  assert.deepEqual(freeSpot({ frames: [{ ...card("big", 0, 0, 1440), h: 1024 }] }, 1440, tall), { x: 0, y: 1104 }, "wide screens go under each other");
  assert.deepEqual(freeSpot({ frames: [] }, 300, tall), { x: 0, y: 0 });
});

test("frames: new ones clear of the rest, sizes and names", () => {
  const d = doc();
  assert.deepEqual(freeSpot(d), { x: 800, y: 0 });
  assert.deepEqual(freeSpot({ frames: [] }), { x: 0, y: 0 });
  const { doc: next, frame } = addFrame(d, {});
  assert.deepEqual([frame.name, frame.x, frame.w, frame.h], ["Frame 3", 800, 360, 240]);
  assert.equal(next.frames.at(-1), frame);
  const lone = addFrame(d, { root: nodeIn(d, "btn1")!, name: "Button" });
  assert.deepEqual([lone.frame.w, lone.frame.h], [null, null]);
  uniqueIds(lone.doc);
  assert.deepEqual((({ w, h, name }) => [w, h, name])(setFrame(d, "frame1", { w: 2, h: null, name: "  " }).frames[0]!), [8, null, "Default"]);
  assert.equal(setFrame(d, "frame1", { x: Number.NaN }), d);
  assert.equal(setFrame(d, "gone", { x: 1 }), d);
  const l = lift(setStyle(d, ["row1"], { "margin-top": "8px", width: "100%" }), "row1");
  const root = l.doc.frames.at(-1)!.root;
  assert.equal(l.doc.frames.at(-1)!.id, l.frame);
  assert.equal(root.style.color, "#111", "what it took from around it comes along");
  assert.ok(!("margin-top" in root.style) && !("width" in root.style));
  assert.ok(nodeIn(l.doc, "row1"), "the one it came from stays");
  uniqueIds(l.doc);
  assert.deepEqual(lift(d, "gone"), { doc: d, frame: null });
});

test("one element in another's place", () => {
  const d = doc();
  const n = oneRoot(readHtml('<div data-d="row1"><i data-d="btn1">x</i><i data-d="title">y</i></div>', ids))!;
  const next = replaceNode(d, "row1", n);
  assert.deepEqual([kids(next, "row1").length, kids(next, "row1")[0]], [2, "btn1"], "ids inside it are used again");
  assert.notEqual(kids(next, "row1")[1], "title", "one used elsewhere isn't");
  uniqueIds(next);
  uniqueIds(replaceNode(d, "btn1", { ...blankNode("box"), children: [nodeIn(d, "btn1")!] }));
  assert.equal(replaceNode(d, "card", n).frames[0]!.root.children.length, 2);
});

test("the selection holds only what is there", () => {
  const d = doc();
  const sel = { frame: "frame1", nodes: ["btn1"] };
  assert.equal(cleanSelection(d, sel), sel);
  assert.deepEqual(cleanSelection(d, { frame: "frame1", nodes: ["btn1", "gone", "row1"] }), { frame: "frame1", nodes: ["row1"] });
  assert.deepEqual(cleanSelection(d, { frame: "frame1", nodes: ["gone"] }), { frame: null, nodes: [] }, "not the frame, or the next Delete would take it");
  assert.deepEqual(cleanSelection(d, { frame: "gone", nodes: [] }), { frame: null, nodes: [] });
  assert.deepEqual(cleanSelection(move(d, ["btn1"], "other", 0), sel), { frame: "frame2", nodes: ["btn1"] });
});

// ── Two versions ──

test("what one side changed is taken from it, and nothing anyone did is lost", () => {
  const b = doc();
  assert.deepEqual(mergeDocs(b, b, b), b);
  const mine = setStyle(b, ["btn1"], { color: "red" });
  const theirs = { ...setText(b, "para", "Hello"), rev: 4, by: "Bo", updatedAt: 9 };
  const m = mergeDocs(b, mine, theirs);
  assert.deepEqual([nodeIn(m, "btn1")!.style.color, textOf(nodeIn(m, "para")!), m.rev, m.by, m.frames.length], ["red", "Hello", 4, "Bo", 2]);
  assert.equal(m.frames[0], mine.frames[0]);

  const both = mergeDocs(b, mine, { ...setStyle(b, ["btn1"], { color: "blue" }), rev: 4 });
  assert.deepEqual(both.frames.map((f) => f.name), ["Default", "Default (other copy)", "Hover"]);
  assert.equal(nodeIn(both, "btn1")!.style.color, "red", "mine is kept");
  uniqueIds(both);

  const same = mergeDocs(b, mine, { ...setStyle(b, ["btn1"], { color: "red" }), rev: 4 });
  assert.equal(same.frames.length, 2, "the same change twice is no clash");
  const moved = mergeDocs(b, setFrame(b, "frame1", { x: 50 }), setStyle(b, ["btn1"], { color: "blue" }));
  assert.deepEqual([moved.frames.length, moved.frames[0]!.x, nodeIn(moved, "btn1")!.style.color], [2, 50, "blue"], "moving a frame while it is worked in is no clash");
});

test("two people at work in one frame: each one's changes are in it, down to the property", () => {
  const b = doc();
  const [mine, theirs] = [setStyle(b, ["btn1"], { "border-radius": "20px", height: "50px" }), { ...setStyle(setStyle(b, ["btn1"], { color: "blue" }), ["title"], { "font-size": "24px" }), rev: 4 }];
  const m = mergeDocs(b, mine, theirs);
  assert.deepEqual(m.frames.map((f) => f.name), ["Default", "Hover"], "no copy of the frame");
  const btn = nodeIn(m, "btn1")!.style;
  assert.deepEqual([btn["border-radius"], btn.height, btn.color, nodeIn(m, "title")!.style["font-size"]], ["20px", "50px", "blue", "24px"]);
  assert.equal(nodeIn(m, "text"), nodeIn(b, "text"), "what neither touched is the very same");

  // Something put in, taken out, moved or put in a group on one side, and worked on or added to on the other.
  const box = blankNode("box");
  const put = mergeDocs(b, insert(b, "card", [box], 0), setText(b, "text", "Hello"));
  assert.deepEqual([put.frames.length, nodeIn(put, box.id)?.id, textOf(nodeIn(put, "text")!)], [2, box.id, "Hello"]);
  const twice = mergeDocs(b, insert(b, "card", [box], 0), insert(b, "card", [{ ...blankNode("box"), id: "nbox2" }], 0));
  assert.deepEqual([twice.frames.length, !!nodeIn(twice, box.id), !!nodeIn(twice, "nbox2")], [2, true, true], "both put something in the same place");
  const out = mergeDocs(b, remove(b, { frame: "frame1", nodes: ["text"] }), setStyle(b, ["btn1"], { color: "blue" }));
  assert.deepEqual([out.frames.length, nodeIn(out, "text"), nodeIn(out, "btn1")!.style.color], [2, null, "blue"]);
  const grouped = mergeDocs(b, group(b, ["title", "text"]).doc, setStyle(b, ["text"], { color: "blue" }));
  assert.deepEqual([grouped.frames.length, nodeIn(grouped, "text")!.style.color], [2, "blue"], "in the group, in its new colour");
  for (const d of [m, put, twice, out, grouped]) uniqueIds(d);

  // Two things that can't both be: nobody's is thrown away.
  const name = (x: DesignDoc) => x.frames.map((f) => f.name);
  const fork = ["Default", "Default (other copy)", "Hover"];
  assert.deepEqual(name(mergeDocs(b, setStyle(b, ["btn1"], { padding: "8px" }), setStyle(b, ["btn1"], { "padding-left": "2px" }))), fork);
  assert.deepEqual(name(mergeDocs(b, remove(b, { frame: "frame1", nodes: ["text"] }), setStyle(b, ["text"], { color: "blue" }))), fork);
  assert.deepEqual(name(mergeDocs(b, setText(b, "text", "One"), setText(b, "text", "Two"))), fork);
});

test("deleted on one side and changed on the other: the changed one stays", () => {
  const b = doc();
  const less = remove(b, { frame: "frame1", nodes: [] });
  assert.deepEqual(mergeDocs(b, less, b).frames.map((f) => f.id), ["frame2"]);
  assert.deepEqual(mergeDocs(b, b, less).frames.map((f) => f.id), ["frame2"]);
  const worked = setStyle(b, ["btn1"], { color: "red" });
  for (const m of [mergeDocs(b, less, worked), mergeDocs(b, worked, less)]) assert.equal(nodeIn(m, "btn1")?.style.color, "red");
  const extra = addFrame(b, { name: "New" }).doc;
  assert.deepEqual(mergeDocs(b, less, extra).frames.map((f) => f.name), ["Hover", "New"]);
});

test("notes, tokens, uses, name and folder are put together too", () => {
  const note = (id: string, text = id) => ({ id, frame: "frame1", x: 1, y: 2, text, by: "Ann", at: 1 });
  const token = (name: string, value: string) => ({ name, value, kind: "color" as const });
  const use = (id: string) => ({ id, sid: "s", invite: "i", title: "T", frames: [], at: 1 });
  const b = doc({ notes: [note("note1"), note("note2")], tokens: [token("--a", "red"), token("--b", "red")], uses: [use("use1")], folder: "/a" });
  const mine = { ...b, name: "Mine", notes: [note("note1"), note("note3")], tokens: [token("--a", "blue"), token("--b", "red")], uses: [use("use1"), use("use2")] };
  const theirs = { ...b, notes: [{ ...note("note1"), done: true }, note("note2"), note("note4")], tokens: [token("--a", "red")], uses: [use("use1"), use("use3")], folder: "C:\\b", rev: 9 };
  const m = mergeDocs(b, mine, theirs);
  assert.deepEqual(m.notes.map((n) => [n.id, !!n.done]), [["note1", true], ["note3", false], ["note4", false]]);
  assert.deepEqual(m.tokens.map((t) => [t.name, t.value]), [["--a", "blue"]]);
  assert.deepEqual(m.uses.map((u) => u.id).sort(), ["use1", "use2", "use3"]);
  assert.deepEqual([m.name, m.folder, m.rev], ["Mine", "C:\\b", 9]);
  const words = mergeDocs(b, { ...b, notes: [note("note1", "mine"), note("note2")] }, { ...b, notes: [note("note1", "theirs"), note("note2")] });
  assert.deepEqual(words.notes.map((n) => n.text).sort(), ["mine", "note2", "theirs"], "both ways of saying it are kept");
  assert.ok(!("folder" in mergeDocs(b, (({ folder: _, ...r }) => r)(b), b)), "a folder let go of on one side is let go of");
  // A frame one side deleted comes back for the note the other wrote on it.
  const gone = remove(b, { frame: "frame1", nodes: [] });
  const back = mergeDocs(b, gone, { ...b, notes: [...b.notes, note("note9")] });
  assert.ok(back.frames.some((f) => f.id === "frame1") && back.notes.some((n) => n.id === "note9"));
});

// ── Anything at all, on any design ──

const random = (seed: number) => () => {
  seed = (Math.imul(seed ^ (seed >>> 15), 1 | seed) + 0x6d2b79f5) | 0;
  const t = seed ^ (seed + Math.imul(seed ^ (seed >>> 7), 61 | seed));
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
test("whatever is done, ids stay unique, nothing given is changed, and a merge loses nothing", () => {
  const STYLES: Record<string, string | null>[] = [{ padding: "8px" }, { "padding-left": "2px" }, { "padding-left": null }, { border: "1px solid red" }, { "border-top-color": "blue" }, { background: "red" }, { "background-color": null }, { position: "absolute", left: "5px", top: "9px" }, { inset: "0" }, { left: null }, { display: "flex", "flex-direction": "row", gap: "3px" }, { flex: "1" }, { "flex-grow": "2" }];
  for (let run = 0; run < 200; run++) {
    const r = random(run * 7919 + 13);
    const one = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
    const step = (d: DesignDoc): DesignDoc => {
      const every = [...allIds(d), ...d.frames.map((f) => f.id), "nobody"];
      const some = () => Array.from({ length: Math.floor(r() * 4) }, () => one(every));
      const sel = { frame: one([...d.frames.map((f) => f.id), null]), nodes: r() < 0.15 ? [] : some() };
      switch (Math.floor(r() * 17)) {
        case 0: return setStyle(d, some(), one(STYLES), one(["hover", "pressed", "focus", "disabled", null, null, null] as const));
        case 1: return setAttr(d, one(every), one(["title", "disabled", "href"]), one(["", "x", null]));
        case 2: return setText(d, one(every), one(["", "a\nb", "Go Pro", "x"]));
        case 3: return setFlags(d, some(), { name: one(["", "N"]), hidden: r() < 0.5 });
        case 4: return insert(d, one(every), [one([blankNode("box"), blankNode("text"), nodeIn(d, one([...allIds(d), "none1"])) ?? blankNode("box")])], Math.floor(r() * 5) - 1);
        case 5: return replaceNode(d, one(every), one([blankNode("frame"), nodeIn(d, one([...allIds(d), "none1"])) ?? blankNode("box")]));
        case 6: return d.frames.length > 1 || sel.nodes.length ? remove(d, sel) : d;
        case 7: return move(d, some(), one(every), Math.floor(r() * 6) - 1);
        case 8: return shift(d, some(), one([1, -1] as const));
        case 9: return duplicate(d, sel).doc;
        case 10: {
          const p = one([...allIds(d)]);
          const g = group(d, (nodeIn(d, p)?.children ?? []).filter(() => r() < 0.6).map((c) => c.id));
          return g.doc;
        }
        case 11: return ungroup(d, one(every)).doc;
        case 12: return addFrame(d, one([{}, { root: d.frames[0]?.root }, { name: "X", w: 100 }])).doc;
        case 13: return setFrame(d, one(every), { x: r() * 100, w: one([null, 10, 500]) });
        case 14: return lift(d, one(every)).doc;
        case 15: return setMotion(d, some(), one([null, { enter: "rise", ms: 200 }]));
        default: return setFx(d, some(), one([null, { kind: "grain", color: "red", amount: 1, scale: 2, speed: 3 }]));
      }
    };
    const start = doc();
    let a = start;
    let b = start;
    for (let i = 0; i < 40; i++) {
      const next = freeze(step(a));
      uniqueIds(next);
      assert.ok(nodeCount(next) < 200_000);
      // What is different is a new object, and what is a new object is different.
      for (const f of next.frames) {
        const was = a.frames.find((x) => x.id === f.id);
        if (was && was !== f) assert.ok(!sameNode(was.root, f.root) || was.name !== f.name || was.x !== f.x || was.y !== f.y || was.w !== f.w || was.h !== f.h, `run ${run}, step ${i}: a new frame that is the same`);
      }
      const sel = cleanSelection(next, { frame: next.frames[0]?.id ?? null, nodes: [...allIds(a)].slice(0, 5) });
      assert.ok(sel.nodes.every((id) => nodeIn(next, id)));
      a = next;
      if (nodeCount(a) > 3000) break;
    }
    for (let i = 0; i < 8; i++) b = freeze(step(b));
    const m = freeze(mergeDocs(start, a, b));
    uniqueIds(m);
    // Each side's frame is there as it left it, or everything it did in it is; but what one took out and the other
    // moved stays, moved, and what was moved between frames may have come out under a new id.
    const holds = (n: DNode, id: string): boolean => n.id === id || n.children.some((c) => holds(c, id));
    const inside = (d: DesignDoc, id: string) => { const up: string[] = []; for (const f of d.frames) walk(f.root, (n) => void (holds(n, id) && up.push(n.id))); return up.join(); };
    const moved = (id: string) => [a, b].some((side) => nodeIn(side, id) && inside(side, id) !== inside(start, id));
    const has = (f: DesignFrame) => m.frames.some((x) => sameWords(x.root, f.root)) || m.frames.some((x) => x.id === f.id && did(start, f).every((d) => did(start, x).includes(d) || (moved(d.split(" ")[0]!) && (d.endsWith(" gone") || did(start, x).some((l) => l.slice(l.indexOf(" ")) === d.slice(d.indexOf(" ")))))));
    for (const side of [a, b]) for (const f of side.frames) if (!start.frames.some((s) => s.id === f.id && sameWords(s.root, f.root))) assert.ok(has(f), `run ${run}: a changed frame is lost`);
    assert.deepEqual(mergeDocs(start, m, start), m);
  }
});
/** What was done to a frame since `start`, a line for each: every property set or taken off, every element new to it or gone. */
const did = (start: DesignDoc, f: DesignFrame): string[] => {
  const all = (n: DNode): DNode[] => [n, ...n.children.flatMap(all)];
  const was = new Map((start.frames.find((x) => x.id === f.id) ? all(start.frames.find((x) => x.id === f.id)!.root) : []).map((n) => [n.id, n]));
  const flat = (n: DNode | undefined) => Object.fromEntries(Object.entries({ tag: n?.tag, text: n?.text, name: n?.name, hidden: !!n?.hidden, fx: JSON.stringify(n?.fx), motion: JSON.stringify(n?.motion), ...Object.fromEntries(Object.entries({ attrs: n?.attrs, style: n?.style, ...n?.states }).flatMap(([k, r]) => Object.entries(r ?? {}).map(([p, v]) => [`${k}.${p}`, v]))) }));
  const now = all(f.root);
  const lines = now.flatMap((n) => {
    const [x, y] = [flat(was.get(n.id)), flat(n)];
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]).map((k) => `${n.id} ${k}: ${y[k]}`);
  });
  const here = new Set(now.map((n) => n.id));
  return [...lines, ...[...was.keys()].filter((id) => !here.has(id)).map((id) => `${id} gone`)];
};
/** The same but for its ids. */
const sameWords = (a: DNode, b: DNode): boolean => a.tag === b.tag && a.text === b.text && JSON.stringify([a.style, a.attrs, a.states, a.name]) === JSON.stringify([b.style, b.attrs, b.states, b.name]) && a.children.length === b.children.length && a.children.every((c, i) => sameWords(c, b.children[i]!));

test("a big design is changed in no time", () => {
  const row = (i: number) => `<div><span>${i}</span><button>Go</button></div>`;
  const big = doc({ frames: [{ id: "frame1", name: "Big", x: 0, y: 0, w: null, h: null, root: oneRoot(readHtml(`<div>${Array.from({ length: 1100 }, (_, i) => row(i)).join("")}</div>`))! }] });
  const id = big.frames[0]!.root.children[500]!.id;
  const from = performance.now();
  let d = big;
  for (let i = 0; i < 20; i++) d = setStyle(d, [id], { width: `${i}px` });
  assert.ok(performance.now() - from < 2000, `${Math.round(performance.now() - from)} ms for twenty steps of a drag`);
  assert.equal(findNode(d.frames[0]!.root, id)!.style.width, "19px");
  assert.equal(parentOf(d.frames[0]!.root, id)!.children[0], big.frames[0]!.root.children[0]);
  assert.equal(freshIds(big.frames[0]!.root).children.length, 1100);
});
