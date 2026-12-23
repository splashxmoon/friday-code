import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { boardDocument, drawingOf, readBoardMessage } from "../src/client/design/board-script.js";
import { boardGuides } from "../src/client/design/board-guides.js";
import { bandsOf, cleanGuides, cleanLines, cleanPage, newGuide, setGuides, setLines, setPage } from "../src/design-guides.js";
import { cleanFrames, oneRoot, readHtml, type DesignDoc, type DesignFrame } from "../src/design-model.js";
import { duplicate, mergeDocs, addFrame } from "../src/design-ops.js";
import { codeOf } from "../src/design-code.js";

const frame = (id: string, more: Partial<DesignFrame> = {}): DesignFrame => ({ id, name: "Home", x: 0, y: 0, w: 1440, h: 900, root: oneRoot(readHtml(`<div data-d="root${id.slice(-4)}">Hi</div>`))!, ...more });
const design = (...frames: DesignFrame[]): DesignDoc => ({ id: "d12345678", name: "Test", frames, tokens: [], notes: [], uses: [], rev: 1, by: "u", createdAt: 0, updatedAt: 0 });

test("where columns fall: stretched, kept to a side, centred, as many as fit", () => {
  assert.deepEqual(bandsOf(newGuide("columns", { count: 12, edge: 120, gap: 24 }), 1440)[0], [120, 78]);
  const all = bandsOf(newGuide("columns", { count: 12, edge: 120, gap: 24 }), 1440);
  assert.equal(all.length, 12);
  assert.equal(all.at(-1)![0] + all.at(-1)![1], 1320);
  assert.deepEqual(bandsOf(newGuide("columns", { count: 2, size: 100, fit: "start", edge: 10, gap: 20 }), 400), [[10, 100], [130, 100]]);
  assert.deepEqual(bandsOf(newGuide("columns", { count: 2, size: 100, fit: "end", edge: 10, gap: 20 }), 400), [[170, 100], [290, 100]]);
  assert.deepEqual(bandsOf(newGuide("rows", { count: 2, size: 100, fit: "center", edge: 10, gap: 20 }), 400), [[90, 100], [210, 100]]);
  assert.equal(bandsOf(newGuide("columns", { count: null, size: 80, edge: 0, gap: 20 }), 400).length, 4, "four of 80 and three gaps, not five");
  assert.deepEqual(bandsOf(newGuide("columns", { count: null, size: 80, edge: 0, gap: 20 }), 400)[0], [0, 85], "stretched to what is left");
  assert.deepEqual(bandsOf(newGuide("columns", { count: 12, edge: 300 }), 400), [], "no room for any");
});

test("what is kept of a guide: numbers held to what they may be, junk left out, nothing at all when there is none", () => {
  assert.equal(cleanGuides([]), undefined);
  assert.equal(cleanGuides("x"), undefined);
  const [g] = cleanGuides([{ kind: "columns", count: 9999, size: -4, fit: "sideways", edge: Number.NaN, gap: 12.345, color: "url(x)", show: 900, off: true, more: 1 }, { kind: "spiral" }, null])!;
  assert.deepEqual(g, { kind: "columns", count: 200, size: 1, fit: "stretch", edge: 0, gap: 12.35, color: newGuide("grid").color, show: 100, off: true });
  assert.deepEqual(cleanLines({ x: [20, 10, 10, "a", Infinity], y: null }), { x: [10, 20], y: [] });
  assert.equal(cleanLines({ x: [], y: [] }), undefined);
  assert.deepEqual(cleanPage({ color: "#FFAA00", lines: { x: [] } }), { color: "#ffaa00" });
  assert.equal(cleanPage({ color: "red;}" }), undefined);
});

test("guides go with their frame: saved, copied, merged, and never in its code", () => {
  const with12 = setGuides(design(frame("frameone1"), frame("frametwo2")), "frameone1", () => [newGuide("columns", { count: 12 })]);
  const doc = setLines(with12, "frameone1", () => ({ x: [40], y: [] }));
  assert.equal(doc.frames[1], with12.frames[1], "the other frame is the same object");
  assert.equal(setGuides(doc, "frameone1", (g) => [...g]), doc, "nothing changed, nothing made");
  const back = cleanFrames(JSON.parse(JSON.stringify(doc.frames)));
  assert.deepEqual(back[0]!.guides, doc.frames[0]!.guides);
  assert.deepEqual(back[0]!.lines, { x: [40], y: [] });
  const twice = duplicate(doc, { frame: "frameone1", nodes: [] }).doc;
  assert.deepEqual(twice.frames.find((f) => f.name !== "Home")!.guides, doc.frames[0]!.guides);
  assert.deepEqual(addFrame(doc, { ...doc.frames[0]!, id: undefined }).frame.lines, { x: [40], y: [] });
  for (const kind of ["react", "html", "tailwind"] as const) assert.equal(codeOf(doc.frames[0]!.root, kind, { name: "Home", doc, assets: {} }), codeOf(design(frame("frameone1")).frames[0]!.root, kind, { name: "Home", doc: design(frame("frameone1")), assets: {} }));
  // One side adds guides while the other renames: both, and one frame.
  const base = design(frame("frameone1"));
  const mine = { ...base, frames: [{ ...base.frames[0]!, name: "Start" }] };
  const theirs = setPage(setGuides(base, "frameone1", () => [newGuide("grid")]), { color: "#112233" });
  const both = mergeDocs(base, mine, theirs);
  assert.equal(both.frames.length, 1);
  assert.deepEqual([both.frames[0]!.name, both.frames[0]!.guides?.length, both.page?.color], ["Start", 1, "#112233"]);
  // Taken off by one, left alone by the other: off.
  const had = design(frame("frameone1", { guides: [newGuide("grid")] }));
  assert.equal(mergeDocs(had, setGuides(had, "frameone1", () => []), { ...had, frames: [{ ...had.frames[0]!, x: 40 }] }).frames[0]!.guides, undefined);
});

test("the board is told of guides, and believes only lines that are lines", () => {
  const was = design(frame("frameone1"));
  const d = drawingOf(was, setGuides(was, "frameone1", () => [newGuide("grid")]))!;
  assert.deepEqual([d.nodes.length, d.frames[0]!.guides?.length], [0, 1]);
  const say = (edit: object) => readBoardMessage({ dz: 1, t: "edit", edit });
  assert.ok(say({ op: "line", axis: "x", from: null, to: { frame: "frameone1", at: 12 } }));
  assert.ok(say({ op: "line", axis: "y", from: { frame: null, at: 3 }, to: null }));
  for (const bad of [{ axis: "z", from: null, to: { frame: null, at: 1 } }, { axis: "x", from: null, to: null }, { axis: "x", from: null, to: { frame: "<b>", at: 1 } }, { axis: "x", from: null, to: { frame: null, at: "1" } }]) assert.equal(say({ op: "line", ...bad }), null);
});

test("what draws them in the board's frame uses nothing of the files it is written in", async () => {
  const names = new Set<string>();
  for (const file of ["../src/client/design/board-guides.ts", "../src/design-guides.ts"]) for (const m of readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8").matchAll(/^(?:export )?(?:const|let|function) (\w+)/gm)) names.add(m[1]!);
  const contents = `${[...names].map((n) => `const ${n} = "outside:${n}";`).join("\n")}\nglobalThis.x = [${boardGuides.toString()}, ${bandsOf.toString()}];`;
  const out = await build({ stdin: { contents, loader: "js" }, bundle: true, write: false, format: "esm", treeShaking: true, logLevel: "silent" });
  assert.deepEqual([...out.outputFiles[0]!.text.matchAll(/"outside:(\w+)"/g)].map((m) => m[1]), []);
  assert.ok(boardDocument({ mac: true, app: [], dark: false }).includes("dz-guides"));
});
