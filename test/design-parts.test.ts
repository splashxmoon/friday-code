import test from "node:test";
import assert from "node:assert/strict";
import { cleanFrames, findNode, oneRoot, readHtml, textOf, walk, writeHtml, type DesignDoc, type DNode, type PartProp } from "../src/design-model.js";
import { group, insert, mergeDocs, move, nodeCount, nodeIn, remove, setFlags, setFrame, setStyle, setText, styleValue, ungroup } from "../src/design-ops.js";
import {
  addVariant, anotherLook, canBeSetting, changedIn, choiceInUse, componentOf, componentsIn, detachPart, drawnCount, insideOf, instanceOf, instancesOf, loopIn, lookFor, makePart, markSlot, partKind, removeAll, removePart, resetPart, setPartProps, setLook, setPartValue, setSetting, settingsOf, settingsOn, slotsOf, syncParts, unlooped, wouldLoop,
} from "../src/design-parts.js";

let n = 0;
const text = (t: string): DNode => ({ id: `t${++n}x`, tag: "#text", text: t, attrs: {}, style: {}, children: [] });
const el = (id: string, style: Record<string, string>, ...children: (DNode | string)[]): DNode => ({ id, tag: "div", attrs: {}, style, children: children.map((c) => (typeof c === "string" ? text(c) : c)) });
const docOf = (...roots: DNode[]): DesignDoc => ({ id: "dtest", name: "T", rev: 1, by: "Ann", createdAt: 1, updatedAt: 1, tokens: [], notes: [], uses: [], frames: roots.map((root, i) => ({ id: `f${i}fr`, name: `Frame ${i + 1}`, x: i * 500, y: 0, w: 360, h: null, root })) });
/** One edit, as the store and the server make it. */
const edit = (doc: DesignDoc, fn: (d: DesignDoc) => DesignDoc): DesignDoc => syncParts(doc, fn(doc));
const at = (doc: DesignDoc, id: string): DNode => {
  const x = nodeIn(doc, id);
  assert.ok(x, `${id} is there`);
  return x;
};
const paint = (id: string, style: Record<string, string | null>) => (d: DesignDoc) => setStyle(d, [id], style);
const partIn = (top: DNode, part: string): DNode => {
  let out: DNode | undefined;
  walk(top, (x) => void (x !== top && x.part === part && (out ??= x)));
  assert.ok(out, `${part} is in it`);
  return out;
};

/** A button in the first frame made a component, and two instances of it in the second. */
function button(): { doc: DesignDoc; a: string; b: string } {
  let doc = docOf(el("root1", { display: "flex" }, el("btnxx", { padding: "8px", background: "red" }, el("icoxx", { width: "10px" }), el("labxx", { color: "white" }, "Save"))), el("root2", {}));
  doc = edit(doc, (d) => makePart(d, "btnxx").doc);
  const ids: string[] = [];
  for (let i = 0; i < 2; i++) {
    const one = instanceOf(doc, "btnxx")!;
    ids.push(one.id);
    doc = edit(doc, (d) => insert(d, "root2", [one]));
  }
  return { doc, a: ids[0]!, b: ids[1]! };
}

test("a change to a component is in every instance at once, and only there", () => {
  const { doc, a, b } = button();
  assert.equal(partKind(at(doc, "btnxx")), "component");
  assert.equal(partKind(at(doc, a)), "instance");
  const next = edit(edit(doc, paint("btnxx", { background: "blue" })), (d) => setText(d, "labxx", "Send"));
  for (const id of [a, b]) assert.deepEqual([at(next, id).style.background, textOf(at(next, id)), at(next, id).instance], ["blue", "Send", { main: "btnxx" }]);
  assert.equal(at(next, "root1").style.display, "flex");
  assert.equal(syncParts(next, next), next);
  const moved = edit(next, (d) => insert(move(d, ["icoxx"], "btnxx", 2), "btnxx", [el("new1xx", { height: "4px" })], 0));
  assert.deepEqual(at(moved, a).children.map((c) => c.part), ["new1xx", "labxx", "icoxx"]);
  assert.equal(at(moved, a).children[1]!.id, at(next, a).children[1]!.id, "what was there is what it was");
  const gone = edit(moved, (d) => remove(d, { frame: "f0fr", nodes: ["icoxx"] }));
  assert.deepEqual(at(gone, b).children.map((c) => c.part), ["new1xx", "labxx"]);
});

test("what an instance has of its own outlives changes to the component, one property at a time", () => {
  const { doc, a, b } = button();
  const lab = partIn(at(doc, a), "labxx").id;
  let next = edit(doc, (d) => setText(d, lab, "Delete"));
  next = edit(next, paint(lab, { color: "black" }));
  next = edit(next, paint(a, { "padding-left": "20px" }));
  next = edit(next, paint(a, { margin: "4px" }));
  assert.deepEqual(at(next, a).instance, { main: "btnxx", over: { labxx: { text: "Delete", style: { color: "black" } }, btnxx: { style: { "padding-left": "20px" } } } }, "where it stands is no change to it");
  next = edit(next, (d) => setText(setStyle(d, ["btnxx"], { padding: "2px" }), "labxx", "Send"));
  next = edit(next, paint("labxx", { "font-weight": "700", color: "green" }));
  const one = at(next, a);
  assert.deepEqual([one.style["padding-left"], one.style.margin, textOf(one), partIn(one, "labxx").style], ["20px", "4px", "Delete", { color: "black", "font-weight": "700" }]);
  assert.equal(textOf(at(next, b)), "Send");
  assert.deepEqual(changedIn(next, one).map((c) => c.part).sort(), ["btnxx", "labxx"]);
  const same = edit(next, paint(lab, { color: "green" }));
  assert.deepEqual(at(same, a).instance!.over!.labxx, { text: "Delete" }, "made the same again, it is no change");
  const back = edit(next, (d) => resetPart(d, a, "labxx"));
  assert.deepEqual([textOf(at(back, a)), partIn(at(back, a), "labxx").style.color, at(back, a).style["padding-left"]], ["Send", "green", "20px"]);
  const all = edit(next, (d) => resetPart(d, a));
  assert.deepEqual([at(all, a).instance, at(all, a).style], [{ main: "btnxx" }, { padding: "2px", background: "red", margin: "4px" }]);
});

test("a picture, a state and what is hidden are kept too", () => {
  const { doc, a } = button();
  const ico = partIn(at(doc, a), "icoxx").id;
  let next = edit(doc, (d) => setFlags(d, [ico], { hidden: true }));
  next = edit(next, (d) => setStyle(d, [a], { background: "pink" }, "hover"));
  next = edit(next, paint(a, { "background-image": "var(--shot)" }));
  next = edit(next, paint("btnxx", { color: "teal" }));
  const one = at(next, a);
  assert.deepEqual([partIn(one, "icoxx").hidden, one.states?.hover, one.style["background-image"], one.style.color], [true, { "background-color": "pink" }, "var(--shot)", "teal"]);
  const shown = edit(next, (d) => setFlags(d, [ico], { hidden: false }));
  assert.equal(at(shown, a).instance!.over!.icoxx, undefined);
});

test("taking something out of an instance hides it there, and putting something in makes that box its own", () => {
  const { doc, a, b } = button();
  const ico = partIn(at(doc, a), "icoxx").id;
  const cut = edit(doc, (d) => remove(d, { frame: "f1fr", nodes: [ico] }));
  assert.equal(partIn(at(cut, a), "icoxx").hidden, true);
  const put = edit(doc, (d) => insert(d, a, [el("mine1xx", { height: "3px" })], 1));
  assert.deepEqual([at(put, a).instance!.filled, at(put, a).children.map((c) => c.part ?? c.id)], [["btnxx"], ["icoxx", "mine1xx", "labxx"]]);
  const next = edit(put, paint("labxx", { color: "lime" }));
  assert.deepEqual([partIn(at(next, a), "labxx").style.color, partIn(at(next, b), "labxx").style.color, at(next, a).children.length], ["lime", "lime", 3]);
  const back = edit(next, (d) => resetPart(d, a));
  assert.deepEqual(at(back, a).children.map((c) => c.part), ["icoxx", "labxx"]);
});

test("an instance in a component is one in each of its instances, and its own changes go through", () => {
  const { doc: base } = button();
  let doc = edit(base, (d) => insert(d, "root2", [el("cardxx", { padding: "20px" }, el("ttlxx", {}, "Title"))]));
  const inner = instanceOf(doc, "btnxx")!;
  doc = edit(doc, (d) => insert(d, "cardxx", [inner]));
  doc = edit(doc, (d) => makePart(d, "cardxx").doc);
  const card = instanceOf(doc, "cardxx")!;
  doc = edit(doc, (d) => insert(d, "root1", [card]));
  const deep = () => partIn(at(doc, card.id), inner.id);
  assert.deepEqual([deep().instance, textOf(deep())], [{ main: "btnxx" }, "Save"]);
  // From the button, through the card, to the card's instance.
  doc = edit(doc, (d) => setText(d, "labxx", "Go"));
  assert.equal(textOf(deep()), "Go");
  // The card's button says something else, and so does the one in its instance, until that has words of its own.
  doc = edit(doc, (d) => setText(d, partIn(at(d, inner.id), "labxx").id, "Buy"));
  assert.deepEqual([textOf(at(doc, inner.id)), textOf(deep()), textOf(at(doc, "btnxx"))], ["Buy", "Buy", "Go"]);
  doc = edit(doc, paint(deep().id, { background: "black" }));
  doc = edit(doc, (d) => setText(d, partIn(at(d, inner.id), "labxx").id, "Pay"));
  assert.deepEqual([textOf(deep()), styleValue(deep().style, "background-color"), at(doc, inner.id).style.background], ["Pay", "black", "red"]);
  assert.deepEqual(changedIn(doc, deep()).map((c) => c.part), ["btnxx"], "only what is its own here");
  doc = edit(doc, (d) => resetPart(d, deep().id));
  assert.deepEqual([textOf(deep()), styleValue(deep().style, "background-color")], ["Pay", "red"], "back to what the card's is");
  doc = edit(doc, paint(deep().id, { background: "black" }));
  doc = edit(doc, (d) => resetPart(d, card.id));
  assert.deepEqual([textOf(deep()), styleValue(deep().style, "background-color")], ["Pay", "red"], "and with the whole card");
  assert.equal(syncParts(doc, doc), doc);
  // Detached inside, the card around it goes too, and the button in it stays one.
  const free = edit(doc, (d) => detachPart(d, card.id));
  assert.deepEqual([at(free, card.id).instance, at(free, card.id).part], [undefined, undefined]);
  const kept = at(free, card.id).children[1]!;
  assert.deepEqual([kept.instance?.main, kept.part, textOf(kept)], ["btnxx", undefined, "Pay"]);
});

test("a component is never inside itself", () => {
  const { doc: base } = button();
  let doc = edit(base, (d) => insert(d, "root2", [el("cardxx", {}, el("spotxx", {}))]));
  doc = edit(doc, (d) => makePart(d, "cardxx").doc);
  doc = edit(doc, (d) => insert(d, "spotxx", [instanceOf(d, "btnxx")!]));
  assert.equal(loopIn(doc), null);
  assert.deepEqual([wouldLoop(doc, "btnxx", "labxx"), wouldLoop(doc, "cardxx", "spotxx"), wouldLoop(doc, "cardxx", "btnxx"), wouldLoop(doc, "btnxx", "spotxx"), wouldLoop(doc, "cardxx", "root1")], [true, true, true, false, false]);
  assert.equal(instanceOf(doc, "cardxx", "labxx"), null);
  const looped = insert(doc, "btnxx", [instanceOf(doc, "cardxx")!]);
  assert.ok(loopIn(looped));
  assert.ok(syncParts(doc, looped), "and one that gets in all the same doesn't hang");
});

test("a component made out of a part of another goes to its own frame, with an instance in its place", () => {
  const { doc: base } = button();
  const r = makePart(base, "icoxx");
  const made = r.id!;
  const doc = syncParts(base, r.doc);
  assert.equal(doc.frames.length, 3);
  assert.equal(doc.frames[2]!.root.id, made);
  assert.deepEqual([at(doc, "btnxx").children[0]!.id, at(doc, "icoxx").instance?.main], ["icoxx", made], "what was there is the instance");
  assert.equal(makePart(doc, "icoxx").id, null);
  const inst = instancesOf(doc, "btnxx")[0]!;
  assert.equal(inst.children[0]!.instance?.main, made);
  assert.equal(makePart(doc, inst.id).id, null, "an instance is none");
  assert.equal(makePart(doc, partIn(inst, "labxx").id).id, null);
});

const props: PartProp[] = [
  { id: "p1aa", name: "Label", kind: "text", value: "Save", on: ["labxx"] },
  { id: "p2aa", name: "Icon", kind: "toggle", value: true, on: ["icoxx"] },
  { id: "p3aa", name: "Size", kind: "choice", value: "Small", options: ["Small", "Large"] },
];

test("settings: words, on or off, and which variant", () => {
  const b = button();
  let doc = edit(b.doc, (d) => setPartProps(d, "btnxx", props));
  assert.deepEqual(settingsOf(doc, at(doc, b.a)).map((s) => [s.prop.name, s.value, s.own]), [["Label", "Save", false], ["Icon", true, false], ["Size", "Small", false]]);
  doc = edit(doc, (d) => setPartValue(d, b.a, "p1aa", "Hello"));
  doc = edit(doc, (d) => setPartValue(d, b.a, "p2aa", false));
  assert.deepEqual([textOf(at(doc, b.a)), partIn(at(doc, b.a), "icoxx").hidden, at(doc, b.a).instance], ["Hello", true, { main: "btnxx", values: { p1aa: "Hello", p2aa: false } }]);
  // Typing on the board is the same setting, and so is what the component shows.
  doc = edit(doc, (d) => setText(d, partIn(at(d, b.b), "labxx").id, "Typed"));
  assert.deepEqual(at(doc, b.b).instance!.values, { p1aa: "Typed" });
  doc = edit(doc, (d) => setText(d, "labxx", "Store"));
  assert.equal(componentOf(doc, at(doc, "btnxx"))!.props[0]!.value, "Store");
  doc = edit(doc, (d) => setPartProps(d, "btnxx", d.frames && componentsIn(d)[0]!.props.map((p) => (p.kind === "text" ? { ...p, value: "Keep" } : p))));
  assert.equal(textOf(at(doc, "btnxx")), "Keep");
  // A variant.
  const v = addVariant(doc, "btnxx", { p3aa: "Large" });
  doc = syncParts(doc, v.doc);
  assert.equal(partKind(at(doc, v.id!)), "variant");
  assert.equal(addVariant(doc, "btnxx", { p3aa: "Large" }).id, v.id, "there is one for that already");
  doc = edit(doc, paint(v.id!, { padding: "30px" }));
  assert.equal(at(doc, "btnxx").style.padding, "8px");
  doc = edit(doc, (d) => setPartValue(d, b.a, "p3aa", "Large"));
  const one = at(doc, b.a);
  assert.deepEqual([one.style.padding, textOf(one), partIn(one, "icoxx").hidden, one.instance!.main], ["30px", "Hello", true, v.id]);
  assert.deepEqual(settingsOf(doc, one).map((s) => s.value), ["Hello", false, "Large"]);
  assert.equal(choiceInUse(doc, "btnxx", "p3aa", "Large"), true);
  // Its option renamed keeps it; taken away, it stays while the variant does.
  const list = () => componentsIn(doc)[0]!.props;
  doc = edit(doc, (d) => setPartProps(d, "btnxx", list().map((p) => (p.id === "p3aa" ? { ...p, options: ["Small", "Big"] } : p))));
  assert.equal(settingsOf(doc, at(doc, b.a))[2]!.value, "Big");
  doc = edit(doc, (d) => setPartProps(d, "btnxx", list().filter((p) => p.kind === "toggle")));
  assert.deepEqual([list().map((p) => p.name), at(doc, b.a).instance!.values], [["Icon", "Size"], { p2aa: false }]);
  // The variant deleted, its instances are the component's.
  doc = edit(doc, (d) => removePart(d, v.id!));
  assert.deepEqual([at(doc, b.a).instance!.main, componentsIn(doc)[0]!.looks.length], ["btnxx", 1]);
});

test("a component swapped in an instance, and never for one it is in", () => {
  const { doc: base } = button();
  let doc = edit(base, (d) => insert(d, "root2", [el("dotxx", { height: "2px" }), el("cardxx", {})]));
  doc = edit(doc, (d) => makePart(d, "dotxx").doc);
  const inner = instanceOf(doc, "btnxx")!;
  doc = edit(doc, (d) => insert(d, "cardxx", [inner]));
  doc = edit(doc, (d) => makePart(d, "cardxx").doc);
  doc = edit(doc, (d) => setPartProps(d, "cardxx", [{ id: "p9aa", name: "Inside", kind: "swap", value: "btnxx", on: [inner.id] }]));
  const card = instanceOf(doc, "cardxx")!;
  doc = edit(doc, (d) => insert(d, "root1", [card]));
  doc = edit(doc, (d) => setPartValue(d, card.id, "p9aa", "dotxx"));
  const inside = at(doc, card.id).children[0]!;
  assert.deepEqual([inside.instance?.main, inside.style.height, inside.children.length, at(doc, inner.id).instance?.main], ["dotxx", "2px", 0, "btnxx"]);
  const called = () => at(doc, card.id).children[0]!.name;
  assert.equal(called(), at(doc, "dotxx").name, "it goes by the name of what it is now");
  doc = edit(doc, (d) => setPartValue(d, card.id, "p9aa", null));
  assert.equal(textOf(at(doc, card.id)), "Save");
  assert.equal(called(), at(doc, "btnxx").name);
});

test("a slot holds what each instance puts in it", () => {
  const { doc: base } = button();
  let doc = edit(base, (d) => insert(d, "root2", [el("cardxx", {}, el("bodyxx", {}, el("phxx", { height: "9px" })))]));
  doc = edit(doc, (d) => makePart(d, "cardxx").doc);
  doc = edit(doc, (d) => markSlot(d, "bodyxx", "Content"));
  const card = instanceOf(doc, "cardxx")!;
  doc = edit(doc, (d) => insert(d, "root1", [card]));
  const slot = () => slotsOf(doc, at(doc, card.id))[0]!;
  assert.deepEqual([slot().name, slot().filled], ["Content", false]);
  doc = edit(doc, (d) => remove(d, { frame: "f0fr", nodes: [slot().node.children[0]!.id] }));
  assert.deepEqual([slot().filled, slot().node.children.length], [true, 0], "taken out of a slot, it is gone");
  doc = edit(doc, (d) => insert(d, slot().node.id, [instanceOf(d, "btnxx")!, el("own1xx", {}, "Mine")]));
  doc = edit(doc, paint("btnxx", { background: "gold" }));
  assert.deepEqual([slot().node.children[0]!.style.background, textOf(slot().node.children[1]!)], ["gold", "Mine"]);
  doc = edit(doc, (d) => detachPart(d, slot().node.children[0]!.id));
  assert.ok(at(doc, card.id).instance, "what was put in is let go of alone");
  doc = edit(doc, (d) => resetPart(d, card.id, "bodyxx"));
  assert.deepEqual([slot().filled, slot().node.children.map((c) => c.part)], [false, ["phxx"]]);
});

test("a component deleted leaves its instances as they look", () => {
  const { doc: base, a } = button();
  let doc = edit(base, (d) => insert(d, "root2", [el("cardxx", {})]));
  const inner = instanceOf(doc, "btnxx")!;
  doc = edit(doc, (d) => insert(d, "cardxx", [inner]));
  doc = edit(doc, (d) => makePart(d, "cardxx").doc);
  const card = instanceOf(doc, "cardxx")!;
  doc = edit(doc, (d) => insert(d, "root1", [card]));
  doc = edit(doc, (d) => removePart(d, "btnxx"));
  assert.equal(nodeIn(doc, "btnxx"), null);
  assert.deepEqual([at(doc, a).instance, at(doc, a).style.background, textOf(at(doc, a))], [undefined, "red", "Save"]);
  assert.ok(at(doc, card.id).instance, "the card is still one, with a plain button in it");
  assert.equal(at(doc, card.id).children[0]!.instance, undefined);
  assert.equal(textOf(at(doc, card.id)), "Save");
  // Deleted any other way it is as good as gone too: they stay, and are its again when it is back.
  const cut = edit(base, (d) => remove(d, { frame: "f0fr", nodes: ["btnxx"] }));
  assert.equal(textOf(at(cut, a)), "Save");
  const back = edit(edit(cut, (d) => insert(d, "root1", [at(base, "btnxx")])), paint("btnxx", { background: "navy" }));
  assert.equal(at(back, a).style.background, "navy");
});

test("a component that is a frame has one name, and its size is the instances'", () => {
  let doc = docOf(el("root1", { color: "red" }), el("root2", {}));
  doc = edit(doc, (d) => makePart(d, "root1").doc);
  const one = instanceOf(doc, "root1")!;
  assert.deepEqual([at(doc, "root1").name, one.style.width], ["Frame 1", "360px"]);
  doc = edit(doc, (d) => insert(d, "root2", [one]));
  doc = edit(doc, (d) => setFrame(d, "f0fr", { name: "Card", w: 200 }));
  assert.deepEqual([at(doc, "root1").name, at(doc, one.id).name, at(doc, one.id).style.width], ["Card", "Card", "200px"]);
  doc = edit(doc, (d) => setFlags(d, ["root1"], { name: "Tile" }));
  assert.deepEqual([doc.frames[0]!.name, at(doc, one.id).name], ["Tile", "Tile"]);
});

test("any run of edits leaves every instance as its component and its own changes make it", () => {
  let seed = 1;
  const rnd = (max: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % max;
  const plain = (d: DesignDoc) => JSON.stringify(d.frames, (k, v) => (k === "name" || k === "locked" || k === "exports" ? undefined : v));
  for (let run = 0; run < 60; run++) {
    seed = run * 7919 + 1;
    let doc = button().doc;
    const done: string[] = [];
    for (let i = 0; i < 45; i++) {
      const all: DNode[] = [];
      for (const f of doc.frames) walk(f.root, (x) => void (x.tag !== "#text" && all.push(x)));
      const pick = () => all[rnd(all.length)]!;
      const [x, y] = [pick(), pick()];
      const mains = componentsIn(doc).flatMap((c) => c.looks);
      const main = mains.length ? mains[rnd(mains.length)]! : null;
      const frame = doc.frames.find((f) => findNode(f.root, x.id))!.id;
      const kind = rnd(17);
      const value = ["red", "blue", "green"][rnd(3)]!;
      const fn: (d: DesignDoc) => DesignDoc = [
        (d: DesignDoc) => setStyle(d, [x.id], { color: value }),
        (d: DesignDoc) => setStyle(d, [x.id], { padding: `${rnd(9)}px` }),
        (d: DesignDoc) => setStyle(d, [x.id], { "padding-left": `${rnd(9)}px` }),
        (d: DesignDoc) => (x.children.every((c) => c.tag === "#text") ? setText(d, x.id, value) : d),
        (d: DesignDoc) => setFlags(d, [x.id], { hidden: !x.hidden }),
        (d: DesignDoc) => (all.length < 250 ? insert(d, x.id, [el(`q${run}z${i}`, { color: value }, value)], rnd(3)) : d),
        (d: DesignDoc) => (d.frames.some((f) => f.root.id === x.id) ? d : remove(d, { frame, nodes: [x.id] })),
        (d: DesignDoc) => (d.frames.some((f) => f.root.id === x.id) ? d : move(d, [x.id], y.id, rnd(3))),
        (d: DesignDoc) => (d.frames.some((f) => f.root.id === x.id) ? d : group(d, [x.id]).doc),
        (d: DesignDoc) => makePart(d, x.id).doc,
        (d: DesignDoc) => ((one) => (one && all.length < 250 ? insert(d, x.id, [one], rnd(3)) : d))(main && instanceOf(d, main.id, x.id)),
        (d: DesignDoc) => (main && all.length < 250 ? addVariant(d, main.id, { p3aa: value }).doc : d),
        (d: DesignDoc) => (main ? setPartProps(d, main.id, [...componentOf(d, main)!.props.filter((p) => rnd(3)), { id: "p3aa", name: "Size", kind: "choice", value: "red", options: ["red", "blue", "green"] }, { id: `p${i}bb`, name: "T", kind: (["text", "toggle"] as const)[rnd(2)]!, value: "x", on: [pickIn(main, rnd)] }]) : d),
        (d: DesignDoc) => ((s) => (x.instance && s ? setPartValue(d, x.id, s.prop.id, s.prop.kind === "toggle" ? !s.value : value) : d))(settingsOf(d, x)[rnd(3)]),
        (d: DesignDoc) => resetPart(d, x.id, rnd(2) ? Object.keys(x.instance?.over ?? {})[0] : undefined),
        (d: DesignDoc) => (rnd(3) ? d : detachPart(d, x.id)),
        (d: DesignDoc) => (rnd(3) ? markSlot(d, x.id, rnd(2) ? "Slot" : null) : main && !rnd(3) ? removePart(d, main.id) : d),
      ][kind]!;
      const to = fn(doc);
      if (!to.frames.length || loopIn(to)) continue;
      done.push(`${kind}:${x.id}`);
      const next = syncParts(doc, to);
      const why = `run ${run}, step ${i}: ${done.slice(-4).join(" ")}`;
      const ids = new Set<string>();
      for (const f of next.frames) walk(f.root, (k) => void (assert.ok(!ids.has(k.id), `${why}: ${k.id} is there twice`), ids.add(k.id)));
      assert.equal(syncParts(next, next), next, why);
      const again = syncParts({ ...next, frames: [] }, next);
      if (plain(again) !== plain(next)) assert.fail(`${why}: ${apart(JSON.parse(plain(next)), JSON.parse(plain(again)))}`);
      doc = next;
    }
  }
});
/** Where two designs first differ. */
const apart = (a: unknown, b: unknown, where = ""): string => {
  if (JSON.stringify(a) === JSON.stringify(b)) return "";
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return `${where}: ${JSON.stringify(a)} and then ${JSON.stringify(b)}`;
  const name = (a as DNode).id ?? where;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const hit = apart((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${name} ${k}`);
    if (hit) return hit;
  }
  return `${name}: the order`;
};
const pickIn = (main: DNode, rnd: (n: number) => number): string => {
  const all: string[] = [];
  walk(main, (x) => void (x.tag !== "#text" && all.push(x.part ?? x.id)));
  return all[rnd(all.length)]!;
};

test("a component with 200 instances is changed in no time", () => {
  let doc = button().doc;
  doc = edit(doc, (d) => insert(d, "root2", Array.from({ length: 200 }, () => instanceOf(d, "btnxx")!)));
  doc = edit(doc, (d) => insert(d, "root1", Array.from({ length: 1200 }, (_, i) => el(`w${i}wxx`, { color: "red" }))));
  const took = (fn: (i: number, d: DesignDoc) => DesignDoc): number => {
    const all: number[] = [];
    for (let i = 0; i < 40; i++) {
      const to = fn(i, doc);
      const from = performance.now();
      const next = syncParts(doc, to);
      all.push(performance.now() - from);
      doc = next;
    }
    return all.sort((a, b) => a - b)[20]!;
  };
  const main = took((i, d) => setStyle(d, ["btnxx"], { padding: `${i}px` }));
  const other = took((i, d) => setStyle(d, ["w5wxx"], { padding: `${i}px` }));
  const own = took((i, d) => setStyle(d, [instancesOf(d, "btnxx")[7]!.id], { padding: `${i}px` }));
  console.log(`# 200 instances: the component ${main.toFixed(2)} ms, one instance ${own.toFixed(2)} ms, something else ${other.toFixed(2)} ms`);
  assert.equal(at(doc, instancesOf(doc, "btnxx")[9]!.id).style.padding, "39px");
  assert.ok(main < 60 && other < 20 && own < 20, `${main} ${other} ${own}`);
});

test("what is in a component is made a setting, and its looks are named", () => {
  const b = button();
  let doc = b.doc;
  assert.deepEqual([canBeSetting(doc, "labxx"), canBeSetting(doc, "btnxx"), canBeSetting(doc, partIn(at(doc, b.a), "labxx").id)], [["text", "toggle"], [], []]);
  doc = edit(doc, (d) => setSetting(d, "labxx", "text", true));
  doc = edit(doc, (d) => setSetting(d, "icoxx", "toggle", true));
  assert.deepEqual(settingsOf(doc, at(doc, b.a)).map((s) => [s.prop.name, s.value]), [["Text", "Save"], ["Box", true]]);
  const v = anotherLook(doc, "btnxx");
  doc = syncParts(doc, v.doc);
  assert.deepEqual(settingsOf(doc, at(doc, v.id!)).map((s) => s.value), ["Save", true, "Variant 2"]);
  const choice = () => componentsIn(doc)[0]!.props.find((p) => p.kind === "choice")!;
  assert.equal(setLook(doc, v.id!, choice().id, "Default"), doc, "there is a look for that");
  doc = edit(doc, (d) => setLook(d, v.id!, choice().id, "Large"));
  assert.match(doc.frames.find((f) => f.root.id === v.id)!.name, /, Large$/, "its frame goes by its new name");
  doc = edit(doc, (d) => setLook(d, "btnxx", choice().id, "Small"));
  assert.deepEqual([choice().options, choice().value], [["Large", "Small"], "Small"]);
  assert.equal(lookFor(doc, at(doc, b.a), choice().id, "Large")!.id, v.id);
  // An element of a variant is the same one: made a setting there, it is one of all.
  const lab = partIn(at(doc, v.id!), "labxx").id;
  assert.deepEqual(settingsOn(doc, lab).map((p) => p.name), ["Text"]);
  doc = edit(doc, (d) => setSetting(d, lab, "text", false));
  assert.deepEqual(componentsIn(doc)[0]!.props.map((p) => p.name), ["Box", "Variant"]);
});

test("an instance copied to another design, or without its component, stays as it looks", () => {
  const { doc, a } = button();
  const html = writeHtml(at(edit(doc, paint(a, { color: "pink" })), a), { marks: "all" });
  const read = oneRoot(readHtml(html))!;
  const other = docOf(el("root9", {}));
  const next = edit(other, (d) => insert(d, "root9", [read]));
  const one = at(next, "root9").children[0]!;
  assert.deepEqual([one.style.color, textOf(one), one.instance?.main, componentOf(next, one)], ["pink", "Save", "btnxx", null]);
  // The component brought over too, they are one again.
  const comp = oneRoot(readHtml(writeHtml(at(doc, "btnxx"), { marks: "all" })))!;
  const both = edit(edit(next, (d) => insert(d, "root9", [comp])), paint("btnxx", { background: "navy" }));
  assert.deepEqual([at(both, one.id).style.background, at(both, one.id).style.color], ["navy", "pink"]);
});

// ── What a review found ──

/** A card with a button in it, twice in use; in each the button's words and the title's colour are its own. */
function card(): { doc: DesignDoc; one: string } {
  let doc = docOf(
    el("root1", {}, el("cardx", { padding: "4px" }, el("titlx", {}, "Card"), el("bodyx", { display: "flex" }, el("btnxx", { background: "red" }, el("labxx", {}, "Save"))))),
    el("root2", {}),
  );
  doc = edit(doc, (d) => makePart(d, "cardx").doc);
  const one = instanceOf(doc, "cardx")!;
  doc = edit(doc, (d) => insert(d, "root2", [one]));
  doc = edit(doc, (d) => setText(d, partIn(at(d, one.id), "labxx").id, "Buy"));
  doc = edit(doc, (d) => setStyle(d, [partIn(at(d, one.id), "titlx").id], { color: "pink" }));
  return { doc, one: one.id };
}
const deep = (n: DNode, is: (x: DNode) => boolean): DNode | undefined => {
  let out: DNode | undefined;
  walk(n, (x) => void (out ??= is(x) ? x : undefined));
  return out;
};
const said = (doc: DesignDoc, id: string) => {
  const top = at(doc, id);
  return [textOf(top), deep(top, (x) => x.style.color === "pink") ? "pink" : "none"];
};

test("whatever its component's inside goes through, an instance keeps what was changed on it", () => {
  const ways: [string, (d: DesignDoc) => DesignDoc][] = [
    ["wrapped", (d) => group(d, ["btnxx"]).doc],
    ["its words' box wrapped", (d) => group(d, ["labxx"]).doc],
    ["both wrapped together", (d) => group(d, ["titlx", "bodyx"]).doc],
    ["taken out of its box", (d) => ungroup(d, "bodyx").doc],
    ["moved to another box", (d) => move(d, ["labxx"], "cardx", 0)],
    ["the title moved in with the button", (d) => move(d, ["titlx"], "bodyx", 0)],
    ["a component itself", (d) => makePart(d, "btnxx").doc],
    ["its words a component", (d) => makePart(d, "labxx").doc],
    ["given a variant", (d) => anotherLook(d, "cardx").doc],
  ];
  for (const [what, fn] of ways) {
    const { doc, one } = card();
    const next = edit(doc, fn);
    assert.notEqual(next, doc, what);
    assert.equal(said(next, one)[1], "pink", what);
    assert.ok(["Buy", "Card"].every((w) => textOf(at(next, one)).includes(w)), what);
    // And after one more change to the component.
    const later = edit(next, paint("cardx", { padding: "9px" }));
    assert.ok(textOf(at(later, one)).includes("Buy") && at(later, one).style.padding === "9px", what);
  }
  // Made a component and let go of again, or deleted.
  for (const back of [(d: DesignDoc) => detachPart(d, "btnxx"), (d: DesignDoc) => removePart(d, at(d, "btnxx").instance!.main)]) {
    const { doc, one } = card();
    const next = edit(edit(doc, (d) => makePart(d, "btnxx").doc), back);
    assert.equal(at(next, "btnxx").instance, undefined);
    assert.deepEqual(said(next, one), said(doc, one));
  }
});

test("put in an instance inside the component, or taken out of it, an element keeps what instances changed of it", () => {
  let doc = docOf(el("root1", {}, el("slotx", { width: "9px" }, el("sinnr", {}))), el("root3", {}, el("cardx", {}, el("titlx", {}, "Card"))), el("root2", {}));
  doc = edit(doc, (d) => makePart(d, "slotx").doc);
  const inner = instanceOf(doc, "slotx")!;
  doc = edit(doc, (d) => insert(d, "cardx", [inner]));
  doc = edit(doc, (d) => makePart(d, "cardx").doc);
  const one = instanceOf(doc, "cardx")!;
  doc = edit(doc, (d) => insert(d, "root2", [one]));
  doc = edit(doc, (d) => setText(d, partIn(at(d, one.id), "titlx").id, "Mine"));
  const into = edit(doc, (d) => move(d, ["titlx"], inner.id, 0));
  assert.equal(textOf(at(into, one.id)), "Mine");
  const out = edit(into, (d) => move(d, ["titlx"], "cardx", 0));
  assert.equal(textOf(at(out, one.id)), "Mine");
});

test("an element taken out and put back, and a setting turned off and on, bring back what instances said", () => {
  const { doc, one } = card();
  const title = findNode(doc.frames[0]!.root, "titlx")!;
  const gone = edit(doc, (d) => remove(d, { frame: d.frames[0]!.id, nodes: ["titlx"] }));
  assert.equal(said(gone, one)[1], "none");
  const back = edit(gone, (d) => insert(d, "cardx", [title], 0));
  assert.equal(said(back, one)[1], "pink");

  let on = edit(doc, (d) => setSetting(d, "titlx", "text", true));
  const prop = settingsOf(on, at(on, one))[0]!.prop.id;
  on = edit(on, (d) => setPartValue(d, one, prop, "Hello"));
  const off = edit(on, (d) => setSetting(d, "titlx", "text", false));
  assert.ok(textOf(at(off, one)).includes("Hello"), "it says so still, by itself");
  const again = edit(off, (d) => setSetting(d, "titlx", "text", true));
  assert.deepEqual(settingsOf(again, at(again, one)).map((s) => [s.value, s.own]), [["Hello", true]]);
});

test("a component taken out with anything else lets go of its instances as they look, in one another too", () => {
  const { doc, one } = card();
  const made = edit(doc, (d) => makePart(d, "btnxx").doc);
  const main = at(made, "btnxx").instance!.main;
  const next = edit(made, (d) => removeAll(d, { frame: d.frames.find((f) => f.root.id === main)!.id, nodes: [] }));
  assert.equal(componentsIn(next).length, 1);
  assert.deepEqual(said(next, one), said(doc, one));
  const none = edit(next, (d) => removeAll(d, { frame: "f0fr", nodes: ["cardx"] }));
  assert.equal(at(none, one).instance, undefined);
  assert.deepEqual(said(none, one), said(doc, one));
});

test("two windows: a component changed in one and its instance in the other are both in it, and so are two changes to one instance", () => {
  const { doc, one } = card();
  const lab = partIn(at(doc, one), "labxx").id;
  const [a, b] = [edit(doc, paint("btnxx", { background: "blue" })), edit(doc, paint(partIn(at(doc, one), "btnxx").id, { color: "gold" }))];
  for (const [mine, theirs] of [[a, b], [b, a]] as const) {
    const next = unlooped(syncParts(mine, mergeDocs(doc, mine, theirs)));
    assert.equal(next.frames.length, 2, "one of each frame");
    assert.deepEqual([partIn(at(next, one), "btnxx").style.background, partIn(at(next, one), "btnxx").style.color], ["blue", "gold"]);
    assert.equal(textOf(at(next, lab)), "Buy");
  }
  const [c, d] = [edit(doc, (x) => setText(x, lab, "Pay")), edit(doc, paint(lab, { color: "teal" }))];
  const both = syncParts(c, mergeDocs(doc, c, d));
  assert.deepEqual([both.frames.length, textOf(at(both, lab)), at(both, lab).style.color], [2, "Pay", "teal"]);
  // The same words, two ways: both are kept.
  const e = edit(doc, (x) => setText(x, lab, "Order"));
  const kept = syncParts(c, mergeDocs(doc, c, e));
  assert.equal(kept.frames.length, 3);
  assert.deepEqual(["Pay", "Order"].map((w) => JSON.stringify(kept.frames).includes(w)), [true, true]);
});

test("two windows each put one component in the other: it is drawn, and in neither for ever", () => {
  let doc = docOf(el("root1", {}, el("aaaaa", {}, "A"), el("bbbbb", {}, "B")), el("root2", {}));
  doc = edit(edit(doc, (d) => makePart(d, "aaaaa").doc), (d) => makePart(d, "bbbbb").doc);
  const mine = edit(doc, (d) => insert(d, "aaaaa", [instanceOf(d, "bbbbb")!]));
  const theirs = edit(doc, (d) => insert(d, "bbbbb", [instanceOf(d, "aaaaa")!]));
  const next = unlooped(syncParts(mine, mergeDocs(doc, mine, theirs)));
  assert.equal(loopIn(next), null);
  assert.equal(unlooped(next), next);
  assert.ok(nodeCount(next) < 30);
  assert.equal(syncParts(next, { ...next, frames: [...next.frames] }).frames.length, next.frames.length);
});

test("what is far too much is known before it is drawn", () => {
  let doc = docOf(el("root1", {}, el("aaaaa", {})), el("root2", {}));
  doc = edit(doc, (d) => makePart(d, "aaaaa").doc);
  for (let i = 0; i < 40; i++) doc = edit(doc, (d) => insert(d, "root2", [instanceOf(d, "aaaaa")!]));
  assert.equal(drawnCount(doc), nodeCount(doc));
  const to = insert(doc, "aaaaa", Array.from({ length: 50 }, (_, i) => el(`many${i}`, {})));
  assert.equal(drawnCount(to), nodeCount(syncParts(doc, to)));
});

test("a design from before opens as it was: records without what waits, and the ones from today", () => {
  const { doc, one } = card();
  for (const d of [doc, edit(doc, (x) => remove(x, { frame: x.frames[0]!.id, nodes: ["titlx"] }))]) {
    const open = { ...d, frames: cleanFrames(JSON.parse(JSON.stringify(d.frames))) };
    assert.deepEqual(open.frames, JSON.parse(JSON.stringify(d.frames)));
    assert.equal(syncParts(open, { ...open, frames: [...open.frames] }).frames[1]!.root, open.frames[1]!.root);
  }
  assert.ok(!("kept" in at(doc, one).instance!));
});

test("sixty names to choose from are the most, and the next is refused with nothing changed", () => {
  let doc = card().doc;
  for (let i = 0; i < 59; i++) doc = edit(doc, (d) => anotherLook(d, "cardx").doc);
  assert.equal(componentsIn(doc)[0]!.looks.length, 60);
  assert.deepEqual(((r) => [r.id, r.doc === doc])(anotherLook(doc, "cardx")), [null, true]);
  const prop = componentsIn(doc)[0]!.props[0]!.id;
  assert.equal(componentOf(setLook(doc, "cardx", prop, "  Big   one "), at(doc, "cardx"))!.node.main!.is![prop], "Big one");
});
