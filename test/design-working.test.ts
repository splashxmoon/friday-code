// What the Design page says of a tool at work (src/client/design/working.ts): from what it has written so far, where on the board it is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAnswer, readAnswer } from "../src/design-answer.js";
import { findNode, oneRoot, readHtml, type DesignAsk, type DesignDoc } from "../src/design-model.js";
import { askedAbout, clock, layersIn, over, workAt } from "../src/client/design/working.js";

const doc = (): DesignDoc => ({
  id: "d1abc", name: "Card", tokens: [], notes: [], uses: [], rev: 0, by: "", createdAt: 0, updatedAt: 0,
  frames: [{ id: "frame1", name: "Default", x: 0, y: 0, w: 320, h: 200, root: oneRoot(readHtml('<div data-d="card"><h3 data-d="title">Hi</h3><button data-d="btn1">Buy</button></div>', new Set(["card", "title", "btn1"])))! }],
});
const at = (text: string, d = doc()) => {
  const a = readAnswer(text, new Set(["card", "title", "btn1", "frame1"]));
  const drawn = applyAnswer(d, a, { askId: "q1", partial: true });
  const w = workAt(a, drawn.doc, drawn);
  const part = w?.part ? drawn.doc.frames.map((f) => findNode(f.root, w.part!)).find(Boolean) : null;
  return { w, on: drawn.doc.frames.find((f) => f.id === w?.on)?.name ?? w?.on ?? null, part: part?.name ?? part?.tag ?? null };
};

test("nothing written yet, or only words: nowhere", () => {
  assert.equal(at("").w, null);
  assert.equal(at("<say>A card.</say>").w, null);
});

test("a frame being written is where it is, and the element last begun in it", () => {
  const some = '<frame name="Trips" w="300"><div data-name="Trips"><h3 data-name="Heading">Trips</h3><div data-name="Row"><p data-name="Price">$4';
  assert.deepEqual([at(some).on, at(some).part], ["Trips", "Price"]);
  // A drawing is one piece, however much is in it.
  const icon = '<frame name="Icon" w="24"><div data-name="Icon"><svg data-name="Bell"><path d="M1 1"/><path d="M2';
  assert.equal(at(icon).part, "Bell");
});

test("one finished and another begun: the one begun", () => {
  const two = '<frame name="A" w="300"><div><p>x</p></div></frame><frame name="B" w="200"><div data-name="B"><p data-name="Line">y';
  assert.deepEqual([at(two).on, at(two).part], ["B", "Line"]);
  const whole = at('<frame name="A" w="300"><div><p>x</p></div></frame>');
  assert.deepEqual([whole.on, whole.part], ["A", null], "a whole one has no piece being written");
});

test("an element being changed is it, before and after its change is on the board; one that has gone is nowhere", () => {
  assert.equal(at('<edit node="btn1"><button data-d="btn1">Bu').on, "btn1");
  assert.equal(at('<edit node="btn1"><button data-d="btn1">Buy now</button></edit>').on, "btn1");
  assert.equal(at('<edit node="card"><div data-d="card">').on, "Default", "all there is in a frame is the frame");
  const gone = { ...doc(), frames: [] };
  assert.equal(at('<edit node="btn1"><button data-d="btn1">Bu', gone).w, null);
});

test("before it writes, what it was asked about, while that is there", () => {
  const ask = (o: Partial<DesignAsk>) => ({ id: "q1", text: "x", tool: "claude", status: "working", answer: "", at: 0, ...o }) as DesignAsk;
  assert.equal(askedAbout(ask({ frame: "frame1", node: "btn1" }), doc()).on, "btn1");
  assert.equal(askedAbout(ask({ frame: "frame1", node: "gone1" }), doc()).on, "frame1");
  assert.equal(askedAbout(ask({}), doc()).on, null);
});

test("the words and numbers", () => {
  assert.deepEqual(["Reading Button.tsx", "Searching the web", "Editing"].map(over), ["Read Button.tsx", "Searched the web", "Editing"]);
  assert.deepEqual([0, 7400, 760_000, -5].map(clock), ["0:00", "0:07", "12:40", "0:00"]);
  assert.equal(layersIn(doc().frames[0]!.root), 3, "words are not counted");
});
