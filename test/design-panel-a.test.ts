// Position, Layout and Appearance in the right panel: what they read out of a design's CSS and write back (inspect-box.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { compile } from "tailwindcss";
import { codeOf, tailwindOf } from "../src/design-code.js";
import type { DesignDoc, DNode } from "../src/design-model.js";
import { nodeIn, patchStyle } from "../src/design-ops.js";
import {
  canOverlap, countTracks, cutAs, cutName, depthOf, FADE, flipChange, flipped, isOurs, leanOf, placeWhere, POLYGONS, quarter, readCut, readFade, readMoves, readOrder, readOrigin, readOverlap, readRatio, readSides, readSnap, readSpill, readSpot, readTracks, sayTracks, scaleOf, sayScale, setLean, setOrder, setOverlap, setTilt, sizedBy, SPILLED, trackAs,
  turnChange, turnOf, writeCut, writeFade, writeMoves, writeOrigin, writeRatio, writeSnap, writeSpot, writeTracks, type Track,
} from "../src/client/design/inspect-box.js";
import { eachLength } from "../src/client/design/inspect-each.js";
import { bookOf, longhands, patchFor } from "../src/client/design/inspect-values.js";

const book = bookOf([{ name: "--space-4", value: "16px", kind: "space" }]);
const node = (id: string, style: Record<string, string>, children: DNode[] = [], more: Partial<DNode> = {}): DNode => ({ id, tag: "div", attrs: {}, style, children, ...more });
const docOf = (root: DNode): DesignDoc => ({ v: 1, name: "d", folder: null, tokens: [], frames: [{ id: "f", name: "F", x: 0, y: 0, w: 400, h: null, root }] }) as unknown as DesignDoc;

const home = dirname(createRequire(import.meta.url).resolve("tailwindcss/package.json"));
const builder = () => compile('@import "tailwindcss/theme"; @import "tailwindcss/utilities";', { base: home, loadStylesheet: async (id, base) => ({ path: id, base, content: readFileSync(join(home, id.replace("tailwindcss/", "") + (id.endsWith(".css") ? "" : ".css")), "utf8") }) });

test("four sides are typed in one field as CSS says them, and a sum or one number is still that", () => {
  assert.deepEqual(readSides("8 16", book), ["8px", "16px", "8px", "16px"]);
  assert.deepEqual(readSides("1,2,3,4", book), ["1px", "2px", "3px", "4px"]);
  assert.deepEqual(readSides("1, 2, 3", book), ["1px", "2px", "3px", "2px"]);
  assert.deepEqual(readSides("space-4 2rem", book, { kinds: ["space"] }), ["var(--space-4)", "2rem", "var(--space-4)", "2rem"]);
  for (const no of ["8", "8 + 16", "8*2", "calc(1px + 2px)", "a b", "1 2 3 4 5", ""]) assert.equal(readSides(no, book), null, no);
  assert.deepEqual(readSides("-8 4", book, { min: 0 }), ["0", "4px", "0", "4px"]);
});

test("a grid's tracks are read one by one, whatever they are, and written as short as they can be", () => {
  const same = (css: string) => assert.equal(writeTracks(readTracks(css)!), css);
  for (const css of ["repeat(3, minmax(0, 1fr))", "240px minmax(0, 1fr)", "auto 1fr 2fr", "minmax(120px, 1fr) max-content", "repeat(auto-fill, minmax(160px, 1fr))", "fit-content(200px) 10%", "calc(100% - 20px) 1fr", "1fr 1fr", "repeat(3, 1fr)", "100px repeat(2, minmax(0, 2fr)) 100px"]) same(css);
  assert.equal(readTracks("repeat(2, 1fr 40px)")!.length, 4);
  assert.deepEqual(readTracks("none"), []);
  assert.equal(writeTracks([]), null);
  for (const css of ["[full-start] 1fr [full-end]", "subgrid", "var(--cols)", "repeat(var(--n), 1fr)"]) assert.equal(readTracks(css), null, css);
  assert.deepEqual([sayTracks(null), sayTracks([]), sayTracks(readTracks("repeat(3, 1fr)")), sayTracks(readTracks("240px 1fr auto"))], ["By hand", "As needed", "Equal", "Different"]);
});
test("more tracks are like the last one, and a track changes kind as big as it was", () => {
  const share: Track = { kind: "share", n: 1 };
  assert.equal(writeTracks(countTracks(readTracks("240px 1fr")!, 4, share)), "240px repeat(3, 1fr)");
  assert.equal(writeTracks(countTracks(readTracks("240px 1fr")!, 1, share)), "240px");
  assert.equal(writeTracks(countTracks([], 2, share)), "repeat(2, minmax(0, 1fr))");
  assert.deepEqual(trackAs(share, "fixed", "133.4px"), { kind: "fixed", css: "133px" });
  assert.deepEqual(trackAs({ kind: "fixed", css: "12rem" }, "range", "192px"), { kind: "range", min: "12rem", max: "1fr" });
  assert.equal(writeTracks([trackAs({ kind: "fixed", css: "160px" }, "fits", "160px")]), "repeat(auto-fill, minmax(160px, 1fr))");
});
test("where something is in a grid, and how much it takes up", () => {
  for (const [a, b, spot] of [
    ["", "", { start: null, span: 1 }], ["2", "", { start: 2, span: 1 }], ["span 2", "", { start: null, span: 2 }], ["2", "span 3", { start: 2, span: 3 }], ["1", "-1", { start: 1, span: "all" }], ["2", "5", { start: 2, span: 3 }], ["span 2", "4", { start: 2, span: 2 }],
  ] as const)
    assert.deepEqual(readSpot(a, b), spot, `${a} / ${b}`);
  assert.equal(readSpot("main-start", ""), null);
  const s = { "grid-column": "2 / span 3", padding: "4px" };
  assert.deepEqual([longhands(s)["grid-column-start"], longhands(s)["grid-column-end"]], ["2", "span 3"]);
  const put = (spot: Parameters<typeof writeSpot>[0]) => patchStyle(s, patchFor(s, writeSpot(spot, "column")));
  assert.deepEqual(put({ start: 1, span: "all" }), { padding: "4px", "grid-column": "1 / -1" });
  assert.deepEqual(put({ start: null, span: 1 }), { padding: "4px" });
  assert.deepEqual(put({ start: null, span: 2 }), { padding: "4px", "grid-column": "span 2" });
  // A place by its name isn't taken apart.
  assert.deepEqual(longhands({ "grid-area": "side" }), { "grid-area": "side" });
});

test("things overlap by a gap under nothing, and which is on top is a layer each on their own ground", () => {
  const row = node("r", { display: "flex", gap: "8px" }, [node("a", {}), node("b", { margin: "2px" }), node("c", {})]);
  assert.ok(canOverlap(row));
  const doc = setOverlap(docOf(row), "r", "-12px");
  const now = nodeIn(doc, "r")!;
  assert.deepEqual(now.children.map((c) => longhands(c.style)["margin-left"]), [undefined, "-12px", "-12px"]);
  assert.equal(longhands(now.children[1]!.style)["margin-top"], "2px", "its other sides stay");
  assert.equal(readOverlap(now), "-12px");
  assert.equal(readOrder(now), "last");
  const first = nodeIn(setOrder(doc, "r", "first"), "r")!;
  assert.deepEqual([first.style.isolation, ...first.children.map((c) => c.style["z-index"])], ["isolate", "3", "2", "1"]);
  assert.equal(readOrder(first), "first");
  assert.deepEqual(nodeIn(setOrder(docOf(first), "r", "last"), "r")!.children.map((c) => c.style["z-index"]), [undefined, undefined, undefined]);
  assert.equal(readOverlap(nodeIn(setOverlap(doc, "r", null), "r")!), null);
  // The layers that put the first on top go with the overlap; one by hand stays.
  const top = setOrder(doc, "r", "first");
  assert.equal(nodeIn(top, "r")!.style.isolation, "isolate");
  const apart = nodeIn(setOverlap(top, "r", null), "r")!;
  assert.deepEqual([apart.style.isolation, ...apart.children.map((c) => c.style["z-index"])].filter(Boolean), []);
  // Down a column it is the top side, and words loose among them take no margin.
  assert.equal(nodeIn(setOverlap(docOf({ ...row, style: { display: "flex", "flex-direction": "column" } }), "r", "-4px"), "b")!.style["margin-top"] ?? longhands(nodeIn(setOverlap(docOf({ ...row, style: { display: "flex", "flex-direction": "column" } }), "r", "-4px"), "b")!.style)["margin-top"], "-4px");
  assert.equal(canOverlap(node("r", {}, [node("a", {}), { ...node("t", {}), tag: "#text", text: "and" }, node("b", {})])), false);
});

test("how big something is that says nothing: what the browser does with it where it stands", () => {
  const at = { flow: "free", position: "static", display: "block", align: "", picture: false, stretched: false } as const;
  assert.equal(sizedBy(null, "width", at), "fill");
  assert.equal(sizedBy(null, "height", at), "hug");
  assert.equal(sizedBy(null, "width", { ...at, display: "inline-flex" }), "hug");
  assert.equal(sizedBy(null, "height", { ...at, flow: "row" }), "fill");
  assert.equal(sizedBy(null, "height", { ...at, flow: "row", align: "center" }), "hug");
  assert.equal(sizedBy(null, "width", { ...at, flow: "row" }), "hug");
  assert.equal(sizedBy(null, "width", { ...at, flow: "row", position: "absolute" }), "hug");
  assert.equal(sizedBy("300px", "width", at), "fixed");
  assert.deepEqual([readRatio("16 / 9"), readRatio("auto 4 / 3"), readRatio("2"), readRatio("auto"), readRatio("")], [16 / 9, 4 / 3, 2, null, null]);
  assert.deepEqual([writeRatio(300, 200), writeRatio(40, 40)], ["300 / 200", "1"]);
});
test("what sticks out is shown, cut off or scrolled to, and scrolling can snap", () => {
  for (const k of ["visible", "hidden", "down", "across", "both"] as const) assert.equal(readSpill(SPILLED[k][0] ?? "visible", SPILLED[k][1] ?? "visible"), k);
  assert.equal(readSpill("clip", "visible"), "hidden");
  assert.deepEqual([writeSnap("mandatory", "across"), writeSnap("proximity", "down"), writeSnap("none", "both")], ["x mandatory", "y proximity", null]);
  assert.deepEqual([readSnap("y mandatory"), readSnap("x"), readSnap("none"), readSnap("")], ["mandatory", "proximity", "none", "none"]);
});

test("turning goes where it was said, and what else a transform holds stays as it was written", () => {
  assert.equal(turnOf({ rotate: "0.25turn" }), 90);
  assert.equal(turnOf({ transform: "translateX(4px) rotate(30deg)" }), 30);
  assert.equal(turnOf({ rotate: "x 45deg" }), null, "about another axis: not one number");
  assert.deepEqual(turnChange({ transform: "translateX(4px) rotate(30deg)" }, 45, null), { transform: "translateX(4px) rotate(45deg)" });
  assert.deepEqual(turnChange({ transform: "translateX(4px)" }, 45, null), { rotate: "45deg" });
  assert.deepEqual([turnChange({ rotate: "4deg" }, 0, null), turnChange({ rotate: "4deg" }, 0, "none")], [{ rotate: null }, { rotate: "none" }]);
  assert.deepEqual([0, 90, 180, -90, 45, 300].map(quarter), [90, 180, -90, 0, 135, 30]);
  assert.deepEqual(flipChange({}, 0, null), { scale: "-1 1" });
  assert.deepEqual(flipChange({ scale: "-1 1" }, 0, null), { scale: null });
  assert.equal(flipped({ transform: "scaleX(-1)" }, 0), true);
  assert.equal(flipped({ transform: "scaleX(-1)", scale: "-1 1" }, 0), false);
  assert.deepEqual([sayScale(scaleOf("120%")!), sayScale(scaleOf("1 2 3")!), scaleOf("var(--s)")], ["1.2", "1 2 3", null]);
});
test("leaning and tilting keep the rest of the transform, and something tilted is looked at from somewhere", () => {
  const list = readMoves("translate(10px, 0) skew(10deg, 5deg)")!;
  assert.equal(leanOf(list, "skewY"), 5);
  assert.equal(writeMoves(setLean(list, "skewX", 20)), "translate(10px, 0) skew(20deg, 5deg)");
  assert.equal(writeMoves(setLean(setLean(list, "skewX", 0), "skewY", 0)), "translate(10px, 0)");
  const tilted = setTilt([], "rotateY", 30);
  assert.equal(writeMoves(tilted), "perspective(800px) rotateY(30deg)");
  assert.equal(depthOf(tilted), 800);
  assert.equal(writeMoves(setTilt(tilted, "rotateY", 0)), null);
  assert.equal(readMoves("var(--move)"), null);
  assert.deepEqual([isOurs("skewX(4deg)"), isOurs("translateX(4px) skewX(4deg)"), isOurs("var(--x)")], [true, false, false]);
  for (const [css, x, y] of [["left top", "0%", "0%"], ["top", "50%", "0%"], ["bottom right", "100%", "100%"], ["10px 20%", "10px", "20%"], ["", "50%", "50%"]] as const) assert.deepEqual([readOrigin(css).x, readOrigin(css).y], [x, y], css);
  assert.deepEqual([writeOrigin(readOrigin("center")), writeOrigin(readOrigin("left top"))], [null, "0% 0%"]);
});

test("shapes and fades are read into their numbers, and written back the same", () => {
  for (const css of ["circle(40% at 50% 50%)", "ellipse(50% 35% at 20% 50%)", "inset(10%)", "inset(10% 0 round 12px)", ...POLYGONS.map((p) => `polygon(${p.points})`)]) assert.equal(writeCut(readCut(css)!), css);
  assert.deepEqual(POLYGONS.map((p) => cutName(cutAs(p.value))), POLYGONS.map((p) => p.value));
  assert.equal(cutName(readCut("polygon(0 0, 100% 0, 50% 100%)")!), "own");
  for (const no of ["none", "url(#x)", "path('M0 0')", "circle(20px at 10px 10px)", ""]) assert.equal(readCut(no), null, no);
  for (const side of ["top", "right", "bottom", "left", "edges"] as const) for (const least of [0, 40]) assert.deepEqual(readFade(writeFade({ ...FADE, side, least })), { ...FADE, side, least });
  assert.deepEqual(readFade("linear-gradient(to right, black 20%, transparent)"), { side: "right", from: 20, to: 100, least: 0 });
  for (const no of ["linear-gradient(red, blue)", "linear-gradient(45deg, #000, transparent)", "url(asset:a)", "none"]) assert.equal(readFade(no), null, no);
});
test("placed freely, an element stands where it was drawn and as big", () => {
  const css = { "margin-top": "20px", rotate: "none", transform: "none", scale: "none", translate: "none" };
  const to = placeWhere({ "flex-grow": "1", "margin-top": "20px" }, { x: 130, y: 260, w: 200, h: 40, css }, { x: 100, y: 200, css: { "border-left-width": "2px", "border-top-width": "2px" } }, { width: "fill", height: "hug" });
  assert.deepEqual(to, { "flex-grow": null, "margin-top": "0", position: "absolute", left: "28px", top: "58px", width: "200px" });
  // The box around something turned is bigger than it is: its middle is what stays.
  const turned = placeWhere({}, { x: 0, y: 0, w: 40, h: 100, css: { ...css, "margin-top": "0px", rotate: "90deg", width: "100px", height: "40px" } }, { x: 0, y: 0, css: {} }, { width: "fixed", height: "fixed" });
  assert.deepEqual([turned.left, turned.top], ["-30px", "30px"]);
});

test("what these sections write comes out in the code as it was, in all three kinds", async () => {
  const props: Record<string, string> = {
    rotate: "12deg", scale: "-1 1", translate: "4px 8px", transform: "perspective(800px) rotateY(30deg) skewX(4deg)", "transform-origin": "0% 100%", "aspect-ratio": "16 / 9", "grid-template-columns": "240px repeat(2, minmax(0, 1fr))", "grid-template-rows": "auto minmax(80px, 1fr)", "grid-auto-flow": "column dense", "grid-auto-rows": "120px", "align-content": "space-between", "grid-column": "2 / span 2", "grid-row": "1 / -1", order: "3", overflow: "auto hidden", "scroll-snap-type": "x mandatory", "scroll-snap-align": "center", "scrollbar-width": "none", "corner-shape": "squircle", "clip-path": "polygon(50% 0%, 100% 100%, 0% 100%)", "mask-image": "linear-gradient(180deg, #000 60%, transparent 100%)", visibility: "hidden", "align-self": "baseline", isolation: "isolate", "z-index": "2", "margin-left": "-12px",
  };
  const root = node("r", { display: "grid", ...props }, [node("t", {}, [{ ...node("w", {}), tag: "#text", text: "Hello" }])]);
  for (const kind of ["react", "html"] as const) {
    const code = codeOf(root, kind, { name: "Card", doc: { tokens: [] } });
    for (const [p, v] of Object.entries(props)) assert.ok(code.includes(`${p}: ${v};`), `${kind}: ${p}: ${v}\n${code}`);
  }
  // Each class, built by Tailwind itself, says the same again.
  for (const [p, v] of Object.entries(props)) {
    const classes = tailwindOf({ [p]: v });
    const css = (await builder()).build(classes);
    const said = [...css.matchAll(/^\s+([\w-]+):\s*([^;]+);/gm)].map((m) => [m[1]!, m[2]!.replace(/\s+/g, " ")]);
    // Tailwind keeps an element's turns, sizes and moves across and down in variables, and says a corner's number of steps.
    const flat = (x: string) => x.replace(/\s+/g, "").replace(/(^|[(,])0%/g, "$10");
    assert.ok(said.some(([k, x]) => k === p && (flat(x!) === flat(v) || x!.includes("var(--"))) || (p === "overflow" && said.length === 2), `${p}: ${v} as ${classes.join(" ")} is ${JSON.stringify(said)}`);
  }
});

test("a sum over several goes on from the half of a value that is each one's own", () => {
  const nodes = [{ id: "a", style: { translate: "8px 3px", "max-width": "none" } }, { id: "b", style: { translate: "20px", "max-width": "300px" } }];
  const got: Record<string, unknown> = {};
  const desk = { target: () => ({ nodes }), css: () => undefined, change: (_: string, to: (n: unknown, s: Record<string, string>) => unknown) => nodes.forEach((n) => (got[n.id] = to(n, n.style as unknown as Record<string, string>))) } as never;
  const plan = (v: string | null, now: Record<string, string | undefined>) => ({ translate: [v, ...now.translate!.split(" ").slice(1)].join(" ") });
  assert.equal(eachLength(desk, book, { label: "Shift", props: ["translate"], unit: "px", plan, own: (now) => now.translate!.split(" ")[0]! }, "*2"), true);
  assert.deepEqual(got, { a: { translate: "16px 3px" }, b: { translate: "40px" } });
  // No limit is nothing to go on from.
  eachLength(desk, book, { label: "Most", props: ["max-width"], unit: "px", min: 0 }, "+10");
  assert.deepEqual(got, { a: {}, b: { "max-width": "310px" } });
  // Saved some other way, it goes on from the number that shows; a percent there is a place, and no half of it.
  const saved: string[] = [];
  const own = { label: "Cut", props: ["clip-path"], unit: "%", from: () => ({ n: 25, unit: "%" }), save: (v: string) => void saved.push(v) };
  assert.equal(eachLength(desk, book, own, "+10"), true);
  assert.equal(eachLength(desk, book, own, "50%"), false);
  assert.deepEqual(saved, ["35%"]);
});
