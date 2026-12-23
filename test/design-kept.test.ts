// What a design holds beside its frames: components and their instances, fills and shadows turned off, export settings, tokens of each
// kind and several frames selected (design-model.ts, design-ops.ts, design-stack.ts). That they come through a save, a copy, a merge
// and a coding tool's rewrite, stay as strict as the rest, and that a design from before there were any opens as it was.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clipOf, readClip } from "../src/client/design/board-put.js";
import { changeOf, takeBack } from "../src/client/design/use-design.js";
import { cleanFrames, cleanTokens, freshIds, oneRoot, readHtml, TOKEN_KINDS, writeHtml, type DesignDoc, type DesignExport, type DNode, type StackItem, type StackProp } from "../src/design-model.js";
import { cleanSelection, duplicate, keepOwn, mergeDocs, nodeIn, remove, removeTokens, replaceNode, setAttr, setExports, setFlags, setStack, setStyle, setToken } from "../src/design-ops.js";
import { cssList, stackOf, withStack } from "../src/design-stack.js";
import { marked } from "../src/designs.js";

const save = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const el = (id: string, more: Partial<DNode> = {}, children: DNode[] = []): DNode => ({ id, tag: "div", attrs: {}, style: {}, ...more, children });
const words = (id: string, text: string): DNode => ({ id, tag: "#text", attrs: {}, style: {}, text, children: [] });
const main = () =>
  el("nmain", {
    name: "Button",
    main: { props: [
      { id: "plabel", name: "Label", kind: "text", value: "Buy", on: ["nlabel"] },
      { id: "picon", name: "Icon", kind: "toggle", value: true, on: ["nicon"] },
      { id: "psize", name: "Size", kind: "choice", value: "Small", options: ["Small", "Large"] },
      { id: "pmark", name: "Mark", kind: "swap", value: "nother", on: ["nicon"] },
    ], is: { psize: "Small" } },
    exports: [{ type: "png", scale: 2, name: "button@2x" }, { type: "svg", scale: 1 }],
    off: { background: [{ at: 0, value: "url(asset:a1b2c3)", more: { size: "cover" } }], "box-shadow": [{ at: 1, value: "0 1px 2px rgba(0,0,0,.2)" }] },
  }, [el("nlabel", { tag: "span" }, [words("tlabel", "Buy")]), el("nicon"), el("nslot", { slot: "Extra" })]);
const variant = () => el("nlarge", { main: { of: "nmain", is: { psize: "Large" } } }, [el("nlab2", { part: "nlabel", tag: "span" })]);
const instance = () =>
  el("ninst", {
    instance: {
      main: "nmain",
      values: { plabel: "Book", picon: false },
      over: { nmain: { style: { color: "red", "font-size": null }, states: { hover: { color: "blue" } } }, nlabel: { text: "Book it", attrs: { title: "x" }, hidden: true, fx: null, motion: null, off: null } },
      filled: ["nslot"],
    },
  }, [el("ninsl", { part: "nlabel", tag: "span" }), el("ninss", { part: "nslot" })]);
const doc = (o: Partial<DesignDoc> = {}): DesignDoc => ({ id: "dkept", name: "Kept", frames: [{ id: "fone", name: "One", x: 0, y: 0, w: 320, h: null, root: el("nroot", {}, [main(), variant(), instance()]) }, { id: "ftwo", name: "Two", x: 400, y: 0, w: 320, h: null, root: el("ntwo") }, { id: "fthree", name: "Three", x: 800, y: 0, w: 320, h: null, root: el("nthree") }], tokens: [], notes: [], uses: [], rev: 1, by: "me", createdAt: 1, updatedAt: 1, ...o });

// ── A save ──

test("a component, its variants, instances, slots, export settings and what is turned off come through a save as they were", () => {
  const { frames } = doc();
  assert.deepEqual(cleanFrames(save(frames)), frames);
});

test("a design saved before there were any opens as it was", () => {
  const old = [{ id: "fold1", name: "Default", x: 10, y: 20, w: 320, h: null, root: { id: "nold1", tag: "div", name: "Card", attrs: { title: "Hi" }, style: { color: "var(--ink)", background: "url(asset:a1b2c3)" }, states: { hover: { opacity: "0.5" } }, fx: { kind: "glow", color: "#fff", color2: "#000", amount: 50, scale: 50, speed: 50 }, from: { from: "project", name: "Card", file: "src/card.tsx" }, locked: true, children: [{ id: "told1", tag: "#text", attrs: {}, style: {}, text: "Hi", children: [] }] } }];
  assert.deepEqual(save(cleanFrames(old)), old);
  const tokens = [{ name: "--ink", value: "#111", kind: "color", file: "src/app.css" }, { name: "--gap", value: "4px", kind: "space" }];
  assert.deepEqual(cleanTokens(tokens), tokens);
  assert.deepEqual(cleanSelection({ ...doc(), frames: cleanFrames(old) }, { frame: "fold1", nodes: ["nold1"] }), { frame: "fold1", nodes: ["nold1"] });
});

test("every style the inspector is to offer is kept, and none that reaches elsewhere is", () => {
  const style: Record<string, string> = {
    rotate: "12deg", scale: "1.1", "transform-origin": "0 0", "mix-blend-mode": "multiply", "background-blend-mode": "screen, normal", outline: "2px dashed #f00", "outline-offset": "4px",
    filter: "blur(4px) saturate(1.2)", "backdrop-filter": "blur(12px) brightness(0.9)", "border-top": "1px solid red", "border-left-width": "3px", "border-left-style": "dotted", "border-left-color": "var(--ink)",
    "background-image": "linear-gradient(red, blue), url(asset:a1b2c3)", "background-size": "auto, cover", "background-position": "0 0, 50% 50%", "background-clip": "text, border-box",
    "box-shadow": "0 1px 2px #000, inset 0 0 0 1px rgba(0,0,0,.1)", "text-shadow": "0 1px 0 #fff, 0 2px 4px #000", "min-width": "10px", "max-width": "100%", "min-height": "fit-content", "max-height": "50vh",
    "aspect-ratio": "16 / 9", "-webkit-text-stroke": "1px red", "font-feature-settings": '"tnum" 1', "font-variation-settings": '"wght" 450', "-webkit-line-clamp": "2", "object-position": "20% 30%", "clip-path": "inset(0 round 8px)",
  };
  const kept = (s: Record<string, string>) => cleanFrames([{ id: "fone", name: "x", x: 0, y: 0, w: 1, h: null, root: el("nroot", { style: s }) }])[0]!.root.style;
  assert.deepEqual(kept(style), style);
  for (const bad of ["url(https://x.test/a.png)", "url(//x.test/a)", "u\\72l(https://x.test)", "\\75rl(//x.test)", "image-set('https://x.test/a.png' 1x)", "expression(alert(1))", "url(javascript:alert(1))"]) assert.deepEqual(kept({ "background-image": bad, filter: bad }), {}, bad);
});

test("the new fields are as strict as the rest", () => {
  const evil = "url(https://x.test/a.png)";
  const [f] = cleanFrames([{ id: "fone", name: "x", x: 0, y: 0, w: 1, h: null, root: {
    ...el("nroot"),
    main: { props: [{ id: "../x", name: "a", kind: "text", value: "" }, { id: "pok", name: "ok", kind: "nope", value: "" }, { id: "pempty", name: "none", kind: "choice", options: [], value: "" }, "junk"] },
    instance: { main: "nmain", over: { nlabel: { style: { color: "red", "background-image": evil, "x;y": "1" }, attrs: { onclick: "alert(1)", href: "javascript:alert(1)", title: "ok", style: "x" }, states: { hover: { background: evil }, nope: { color: "red" } }, off: { filter: [{ at: 0, value: evil }] } }, __proto__: { text: "x" } } },
    off: { background: [{ at: -4, value: evil }, { at: 1e9, value: "red", more: { size: evil, position: "0 0" } }], color: [{ at: 0, value: "red" }] },
    exports: [{ type: "exe", scale: 1 }, { type: "png", scale: 900, name: "../../etc/passwd" }],
    slot: 4,
    part: "no spaces",
  } }]);
  assert.deepEqual(f!.root, {
    ...el("nroot"),
    main: {},
    instance: { main: "nmain", over: { nlabel: { attrs: { title: "ok" }, style: { color: "red" } } } },
    off: { background: [{ at: 400, value: "red", more: { position: "0 0" } }] },
    exports: [{ type: "png", scale: 8, name: ".. .. etc passwd" }],
  });
  const d = doc();
  for (const mark of ["main", "instance", "part", "slot", "off", "exports"]) assert.equal(setAttr(d, "nmain", `data-${mark}`, "{}"), d, "set by nothing but its own calls");
});

// ── A copy, a merge, a tool ──

test("copied and pasted, everything comes along; copied with its component, an instance follows the copy", async () => {
  const d = doc();
  const clip = clipOf(d, { frame: "fone", nodes: ["nmain", "nlarge", "ninst"] }, {})!;
  const back = (await readClip(clip.html, {}, async () => "")).nodes;
  // Words have no mark of their own to go by.
  const words1 = (n: DNode): DNode => ({ ...n, id: n.tag === "#text" ? "t" : n.id, children: n.children.map(words1) });
  assert.deepEqual(back.map(words1), [main(), variant(), instance()].map(words1));
  assert.doesNotMatch(clip.text, /data-(main|off|exports|instance|part|slot)/, "none of it in the code an editor gets");
  const copy = freshIds(d.frames[0]!.root);
  const [m, v, i] = copy.children as [DNode, DNode, DNode];
  assert.notEqual(m.id, "nmain");
  assert.deepEqual([v.main!.of, i.instance!.main, v.children[0]!.part, Object.keys(i.instance!.over!), i.instance!.filled], [m.id, m.id, m.children[0]!.id, [m.id, m.children[0]!.id], [m.children[2]!.id]]);
  assert.deepEqual(m.main!.props!.map((p) => p.on), [[m.children[0]!.id], [m.children[1]!.id], undefined, [m.children[1]!.id]]);
  const alone = freshIds(instance());
  assert.deepEqual([alone.instance!.main, alone.children[0]!.part], ["nmain", "nlabel"], "alone, it goes on following the one it did");
});

test("a coding tool isn't told of them, and what it leaves out stays on what is still there", () => {
  const d = doc();
  const said = marked(d.frames[0]!.root);
  assert.doesNotMatch(said, /data-(main|off|exports|instance|part|slot)=/);
  const again = oneRoot(readHtml(said, new Set(["nroot", "nmain", "nlabel", "tlabel", "nicon", "nslot", "nlarge", "nlab2", "ninst", "ninsl", "ninss"])))!;
  assert.equal(again.children[0]!.main, undefined);
  const next = keepOwn(d.frames[0]!.root, again);
  assert.deepEqual([next.children[0]!.main, next.children[0]!.exports, next.children[2]!.instance, next.children[0]!.children[2]!.slot], [main().main, main().exports, instance().instance, "Extra"]);
  const put = replaceNode(d, "nmain", again.children[0]!);
  assert.deepEqual(nodeIn(put, "nmain")!.off, main().off);
  assert.equal(writeHtml(el("nplain"), { marks: "all" }), writeHtml(el("nplain"), { marks: true }));
});

test("two windows: one changes the settings, the other the name, and both are there", () => {
  const base = doc();
  const mine = setExports(base, ["nmain"], [{ type: "pdf", scale: 1 }]);
  const theirs = setFlags(base, ["nmain"], { name: "Buy button" });
  const n = nodeIn(mergeDocs(base, mine, theirs), "nmain")!;
  assert.deepEqual([n.exports, n.name], [[{ type: "pdf", scale: 1 }], "Buy button"]);
  assert.deepEqual(nodeIn(mergeDocs(base, theirs, mine), "nmain")!.exports, [{ type: "pdf", scale: 1 }]);
});

test("export settings: several on one element, the same set again is no change, none takes them off", () => {
  const d = doc();
  const list: DesignExport[] = [{ type: "png", scale: 1 }, { type: "png", scale: 3, name: "big" }];
  const next = setExports(d, ["nicon"], list);
  assert.deepEqual(nodeIn(next, "nicon")!.exports, list);
  assert.equal(setExports(next, ["nicon"], save(list)), next);
  assert.ok(!("exports" in nodeIn(setExports(next, ["nicon"], []), "nicon")!));
});

// ── Stacks ──

test("fills, shadows and filters are read as lists and written back the same", () => {
  const n = (style: Record<string, string>): DNode => el("nroot", { style });
  assert.deepEqual(cssList("0 1px 2px rgba(0, 0, 0, .2), inset 0 0 0 1px red"), ["0 1px 2px rgba(0, 0, 0, .2)", "inset 0 0 0 1px red"]);
  const fills = n({ "background-image": "linear-gradient(red, blue), url(asset:a1b2c3)", "background-size": "auto, cover", "background-color": "#fff" });
  const stack: StackItem[] = [{ value: "linear-gradient(red, blue)" }, { value: "url(asset:a1b2c3)", more: { size: "cover" } }, { value: "#fff" }];
  assert.deepEqual(stackOf(fills, "background"), stack);
  assert.deepEqual(stackOf(n({ background: "#f0f" }), "background"), [{ value: "#f0f" }]);
  assert.deepEqual(stackOf(n({}), "background"), []);
  assert.deepEqual(stackOf(n({ "box-shadow": "none" }), "box-shadow"), []);
  assert.deepEqual(stackOf(n({ filter: "blur(4px) drop-shadow(0 1px 2px red)" }), "filter")!.map((i) => i.value), ["blur(4px)", "drop-shadow(0 1px 2px red)"]);
  assert.equal(stackOf(n({ filter: "var(--soft)" }), "filter"), null, "what can't be taken apart is left whole");
});

test("one turned off or moved is where it was when it is back, and nothing of it is drawn meanwhile", () => {
  const start = setStyle(doc(), ["nicon"], { "background-image": "linear-gradient(red, blue)", "background-color": "#fff", "box-shadow": "0 1px 2px red, 0 4px 8px blue", filter: "blur(2px)" });
  const set = (d: DesignDoc, prop: StackProp, fn: (l: StackItem[]) => StackItem[]) => setStack(d, ["nicon"], (n) => withStack(n, prop, fn(stackOf(n, prop)!)));
  const at = (d: DesignDoc) => nodeIn(d, "nicon")!;
  for (const prop of ["background", "box-shadow", "filter"] as const) {
    const was = stackOf(at(start), prop)!;
    for (let i = 0; i < was.length; i++) {
      const off = set(start, prop, (l) => l.map((x, j) => (j === i ? { ...x, off: true } : x)));
      assert.ok(!JSON.stringify(at(off).style).includes(was[i]!.value), `${was[i]!.value} isn't drawn`);
      assert.deepEqual(stackOf(at(cleanDoc(off)), prop), was.map((x, j) => (j === i ? { ...x, off: true } : x)), "and is known after a save");
      const on = set(off, prop, (l) => l.map(({ off: _, ...x }) => x));
      assert.deepEqual([stackOf(at(on), prop), at(on).off], [was, undefined]);
    }
  }
  const moved = set(start, "background", (l) => [...l].reverse());
  assert.deepEqual(stackOf(at(moved), "background"), [{ value: "#fff" }, { value: "linear-gradient(red, blue)" }], "a colour can be over a gradient");
  assert.deepEqual(stackOf(at(set(moved, "background", (l) => [...l].reverse())), "background"), stackOf(at(start), "background"));
  assert.equal(set(start, "box-shadow", (l) => l), start, "the same again is no change");
  assert.deepEqual(stackOf(at(set(start, "box-shadow", () => [])), "box-shadow"), []);
});
const cleanDoc = (d: DesignDoc): DesignDoc => ({ ...d, frames: cleanFrames(save(d.frames)) });

// ── Tokens ──

const tokens = [{ name: "--ink", value: "#111", kind: "color" as const }, { name: "--ink-soft", value: "color-mix(in srgb, var(--ink) 50%, white)", kind: "color" as const }];
const inked = () => {
  let d = doc({ tokens });
  d = setStyle(d, ["nicon"], { color: "var(--ink)", border: "1px solid var( --ink , red)", background: "var(--ink-soft)" });
  d = setStyle(d, ["nicon"], { color: "var(--ink)" }, "hover");
  d = setStack(d, ["nicon"], (n) => ({ style: {}, off: { ...n.off, "box-shadow": [{ at: 0, value: "0 0 1px var(--ink)" }] } }));
  return { ...d, frames: d.frames.map((f, i) => (i ? f : { ...f, root: { ...f.root, children: f.root.children.map((c) => (c.id === "ninst" ? { ...c, instance: { main: "nmain", over: { nlabel: { style: { color: "var(--ink)" } } } } } : c)) } })) };
};

test("a token of each kind there is comes through a save", () => {
  const all = TOKEN_KINDS.map((kind) => ({ name: `--${kind}`, value: kind === "font" ? "Inter, sans-serif" : "1", kind, own: true }));
  assert.deepEqual(cleanTokens(save(all)), all);
});

test("a token is used by its name: a new value reaches all that uses it, a new name is written everywhere", () => {
  const d = inked();
  const red = setToken(d, { ...tokens[0]!, value: "red" }, "--ink");
  assert.equal(red.frames, d.frames, "nothing that uses it is touched");
  assert.deepEqual(red.tokens[0], { name: "--ink", value: "red", kind: "color", own: true });
  const named = setToken(d, { ...tokens[0]!, name: "--text" }, "--ink");
  const n = nodeIn(named, "nicon")!;
  assert.deepEqual([n.style.color, n.style.border, n.style.background, n.states!.hover!.color, n.off!["box-shadow"]![0]!.value, nodeIn(named, "ninst")!.instance!.over!.nlabel!.style!.color], ["var(--text)", "1px solid var(--text)", "var(--ink-soft)", "var(--text)", "0 0 1px var(--text)", "var(--text)"]);
  assert.equal(named.tokens[1]!.value, "color-mix(in srgb, var(--text) 50%, white)");
  assert.equal(named.frames[1], d.frames[1]);
});

test("taken out, what used it looks as it did; a name twice, a name that isn't one, or a circle is refused", () => {
  const d = inked();
  const gone = removeTokens(d, ["--ink"]);
  assert.deepEqual([nodeIn(gone, "nicon")!.style.color, gone.tokens.map((t) => t.value)], ["#111", ["color-mix(in srgb, #111 50%, white)"]]);
  const t = (name: string, value: string) => ({ name, value, kind: "color" as const });
  for (const [bad, was] of [[t("ink", "red")], [t("--ink", "red")], [t("--new", "url(https://x.test)")], [t("--ink", "var(--ink-soft)"), "--ink"], [t("--ink-soft", "red"), "--ink"], [t("--x", "var(--x)")], [t("--x", "red"), "--nope"]] as const) assert.equal(setToken(d, bad, was), d, JSON.stringify(bad));
  assert.equal(setToken(d, t("--new", "var(--ink)")).tokens.length, 3);
});

// ── Several frames ──

test("several frames selected: copied and deleted together, and what is gone leaves the selection", () => {
  const d = doc();
  const sel = { frame: "ftwo", nodes: [], frames: ["fone", "ftwo"] };
  assert.equal(cleanSelection(d, sel), sel);
  assert.deepEqual(remove(d, sel).frames.map((f) => f.id), ["fthree"]);
  const twice = duplicate(d, sel);
  assert.equal(twice.doc.frames.length, 5);
  assert.deepEqual([twice.sel.frames!.length, twice.sel.nodes], [2, []]);
  assert.ok(twice.sel.frames!.every((id) => !d.frames.some((f) => f.id === id)));
  assert.deepEqual(cleanSelection({ ...d, frames: [d.frames[0]!] }, sel), { frame: "fone", nodes: [] }, "one left is that one selected");
  assert.deepEqual(cleanSelection({ ...d, frames: [] }, sel), { frame: null, nodes: [] });
});

// ── One change taken back ──

test("one change is taken back alone, and only where nothing of it has been changed since", () => {
  const before = doc({ tokens });
  const after = setToken(setStyle(before, ["nicon"], { color: "red" }), { name: "--new", value: "1px", kind: "size" });
  const c = save(changeOf(before, after)!);
  assert.deepEqual([c.from.frames.map((f) => f.id), c.to.tokens.map((t) => t.name)], [["fone"], ["--new"]], "only what it touched");
  assert.equal(changeOf(before, before), null);
  const later = setStyle(setFlags(after, ["nmain"], { name: "Later" }), ["nlarge"], { opacity: "0.5" });
  const back = takeBack(later, c)!;
  assert.deepEqual([nodeIn(back, "nicon")!.style.color, nodeIn(back, "nmain")!.name, nodeIn(back, "nlarge")!.style.opacity, back.tokens.length], [undefined, "Later", "0.5", 2], "what came after stays");
  assert.equal(takeBack(setStyle(after, ["nicon"], { color: "blue" }), c), null, "its own colour was changed since");
  assert.equal(takeBack(back, c), null, "nothing of it is left");
  // A frame it made, worked on since, isn't thrown away with it.
  const made = { ...before, frames: [...before.frames, { id: "fnew", name: "New", x: 0, y: 900, w: 100, h: null, root: el("nnew") }] };
  const m = changeOf(before, made)!;
  assert.deepEqual(takeBack(made, m)!.frames.map((f) => f.id), ["fone", "ftwo", "fthree"]);
  assert.equal(takeBack(setStyle(made, ["nnew"], { color: "red" }), m), null);
});
