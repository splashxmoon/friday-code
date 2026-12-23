import assert from "node:assert/strict";
import { test } from "node:test";
import { allIds, cleanFrames, cleanNotes, findNode, isStyleValue, layerName, mapNode, MAX_NODES, oneRoot, parentOf, readHtml, readStyle, stateCss, textOf, tokensCss, walk, writeHtml } from "../src/design-model.js";

const CARD = `<div data-name="Upgrade card" style="display: flex; flex-direction: column; gap: 12px; background: url('data:image/png;base64,AA==')">
  <h3 style="font-size:18px">Go <b>Pro</b> &amp; more</h3>
  <ul><li>One<li>Two</ul>
  <svg viewBox="0 0 24 24"><linearGradient id="g"/><path d="M0 0"/></svg>
  <button data-hover="background: red; color: white" data-motion='{"hover":"lift","press":"sink","ms":180}' style="padding: 8px 12px">Upgrade</button>
</div>`;

test("HTML is read into a tree and comes back the same", () => {
  const root = oneRoot(readHtml(CARD))!;
  assert.equal(root.name, "Upgrade card");
  assert.deepEqual(root.children.map((c) => c.tag), ["h3", "ul", "svg", "button"]);
  assert.equal(textOf(root.children[0]!), "Go Pro & more");
  assert.deepEqual(root.children[1]!.children.map((c) => textOf(c)), ["One", "Two"], "an unclosed item ends where the next starts");
  assert.deepEqual(root.children[2]!.children.map((c) => c.tag), ["linearGradient", "path"], "SVG names keep their case, and a self-closed one holds nothing");
  assert.equal(root.children[2]!.attrs.viewBox, "0 0 24 24");
  assert.equal(root.style.background, "url('data:image/png;base64,AA==')");
  assert.deepEqual(root.children[3]!.states, { hover: { background: "red", color: "white" } });
  const again = oneRoot(readHtml(writeHtml(root, { marks: true }), allIds({ frames: [{ id: "f", name: "", x: 0, y: 0, w: null, h: null, root }] })))!;
  const bare = (n: typeof root) => { const out: unknown[] = []; walk(n, (x) => void out.push([x.tag, x.text, x.style, x.attrs, x.states, x.motion, x.name, x.tag === "#text" ? "" : x.id])); return out; };
  assert.deepEqual(bare(again), bare(root));
});

test("any piece of a page can be read as it is written", () => {
  for (let i = 0; i <= CARD.length; i++) {
    const nodes = readHtml(CARD.slice(0, i));
    for (const n of nodes) assert.ok(!/<\w/.test(textOf(n)), `half a tag shown as text at ${i}: ${textOf(n)}`);
  }
});

test("nothing that runs or loads from elsewhere comes in", () => {
  const html = `<div onclick="x()" style="background:url(https://evil.example/a.png);color:red"><script>alert(1)</script><style>*{}</style><img src="https://evil.example/b.png" alt="b"><a href="java
script:alert(1)">x</a><iframe src="https://evil.example"></iframe><p>kept</p></div>`;
  const out = writeHtml(oneRoot(readHtml(html))!, { marks: true });
  assert.ok(!/evil|script|onclick|iframe|<style/i.test(out), out);
  assert.match(out, /kept/);
  assert.equal(isStyleValue("red; } body { x"), false);
  assert.equal(isStyleValue("red}"), false);
  assert.equal(isStyleValue(`"a;b"`), true);
  assert.deepEqual(readStyle("color: red; --Brand-A: 4px; behavior: url(x)"), { color: "red", "--Brand-A": "4px" });
  assert.equal(tokensCss([{ name: "--a", value: "red}", kind: "color" }]), "");
});

test("a whole page's wrappers are left behind, a lone < is text", () => {
  const nodes = readHtml(`<!doctype html><html><head><title>T</title><style>a{}</style></head><body><main>1 < 2</main></body></html>`);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0]!.tag, "main");
  assert.equal(textOf(nodes[0]!), "1 < 2");
});

test("changing one node leaves the others as they were", () => {
  const root = oneRoot(readHtml(CARD))!;
  const btn = root.children[3]!;
  const next = mapNode(root, btn.id, (n) => ({ ...n, style: { ...n.style, padding: "4px" } }));
  assert.notEqual(next, root);
  assert.equal(next.children[0], root.children[0]);
  assert.equal(findNode(next, btn.id)!.style.padding, "4px");
  assert.equal(parentOf(next, btn.id)!.id, root.id);
  assert.equal(mapNode(root, "nope1", () => null), root);
  assert.equal(layerName(root.children[1]!), "List");
});

test("states and motion become rules", () => {
  const root = oneRoot(readHtml(CARD))!;
  const css = stateCss(root, (n) => `[data-d="${n.id}"]`, { force: true, important: true });
  assert.match(css, /:hover, \[data-d="[a-z0-9]+"\]\[data-force~="hover"\] \{ translate: 0 -3px !important; background: red !important; color: white !important; \}/);
  assert.match(css, /:active.*translate: 0 1px/);
});

test("what the pointer brings about waits for the design to be played; what is picked in the panel, and being turned off, do not", () => {
  const n = { ...oneRoot(readHtml(`<button data-d="btnone1" data-hover="color: red" data-disabled="opacity: .4">Go</button>`))! };
  const css = stateCss(n, () => "b", { force: true, important: true, within: ".live" });
  assert.match(css, /^:where\(\.live\) b:hover, b\[data-force~="hover"\] \{ color: red !important; \}$/m);
  assert.match(css, /^b:disabled, b\[data-force~="disabled"\]/m);
  assert.doesNotMatch(stateCss(n, () => "b"), /where/, "the code it is written as has none of that");
});

test("a script by another spelling, and an address by another way of writing it, stay out", () => {
  const tags = (html: string) => {
    const out: string[] = [];
    for (const n of readHtml(html)) walk(n, (x) => void out.push(x.tag));
    return out;
  };
  assert.deepEqual(tags(`<svg><x:script>alert(1)</x:script><svg:style>*{}</svg:style><path d="M0 0"></path></svg>`), ["svg", "path"]);
  const [f] = cleanFrames([{ id: "frame1", root: { tag: "svg", children: [{ tag: "x:script", children: [{ tag: "#text", text: "alert(1)" }] }, { tag: "title", children: [{ tag: "#text", text: "Sun" }] }] } }]);
  assert.deepEqual(f!.root.children.map((c) => c.tag), ["title"], "an icon keeps its name");
  for (const v of ["u\\72l(https://x.test/a.png)", 'image-set("https://x.test/a.png" 1x)', "-webkit-image-set(url(asset:abc) 1x)", 'src("https://x.test/a")', "url(https://x.test/a.png)", 'url("\\68ttps://x.test/a.png")']) assert.equal(isStyleValue(v), false, v);
  for (const v of ["url(asset:abc12)", "url(#shade)", 'url("data:image/png;base64,AA==")', '"\\201C"', "var(--image)", "linear-gradient(red, blue)"]) assert.equal(isStyleValue(v), true, v);
});

test("reading more than a design holds says so", () => {
  let cut = 0;
  readHtml("<i></i>".repeat(MAX_NODES), null, () => cut++);
  assert.equal(cut, 0);
  assert.equal(readHtml("<i></i>".repeat(MAX_NODES + 5), null, () => cut++).length, MAX_NODES);
  assert.equal(cut, 1);
});

test("what a page sends is made whole", () => {
  const root = oneRoot(readHtml(CARD))!;
  const [f] = cleanFrames([{ id: "frame1", name: "", x: 1.234567, y: "no", w: 3, h: null, root: { ...root, attrs: { onclick: "x", title: "ok" } } }, { id: "frame1", root: { tag: "script" } }]);
  assert.equal(f!.name, "Frame");
  assert.equal(f!.w, 8);
  assert.equal(f!.x, 1.23);
  assert.deepEqual(f!.root.attrs, { title: "ok" });
  const at = 1_798_000_000_000;
  assert.equal(cleanNotes([{ id: "note1", frame: "frame1", text: "hi", at }])[0]!.at, at);
});

test("a space between words stays wherever its tags are, and the file's own layout doesn't", () => {
  const words = (html: string) => textOf(oneRoot(readHtml(html))!);
  assert.equal(words("<p>Go<b> Pro</b></p>"), "Go Pro");
  assert.equal(words("<p>\n  <b>Go</b>\n  <i>Pro</i>\n</p>"), "Go Pro");
  assert.equal(words("<p>From <b> $48</b> a day</p>"), "From $48 a day", "one space, not two");
  assert.equal(words("<p>One<br>\n Two</p>"), "OneTwo", "nothing at the start of a line");
  const bits = (html: string) => oneRoot(readHtml(html))!.children.map((c) => (c.tag === "#text" ? c.text : c.tag));
  assert.deepEqual(bits(`<div>\r\n  <p>A</p>\r\n  <p>B</p>\r\n</div>`), ["p", "p"]);
  assert.deepEqual(bits(`<div style="display: flex">\n  <span>A</span> <span>B</span>\n</div>`), ["span", "span"], "a row draws no space between its parts");
  assert.deepEqual(bits(`<div><span style="display: block">A</span> <span style="display: block">B</span></div>`), ["span", "span"]);
  assert.deepEqual(bits(`<div><button>A</button>\n<button>B</button></div>`), ["button", " ", "button"]);
  assert.equal(textOf(oneRoot(readHtml("<pre>  a\n    b</pre>"))!), "  a\n    b");
  const once = oneRoot(readHtml("<p>Go<b> Pro</b> <i>now</i></p>"))!;
  assert.equal(writeHtml(oneRoot(readHtml(writeHtml(once)))!), writeHtml(once), "and it reads back the same");
});

test("a bracket left open is refused whichever way it comes, and nothing after it is lost", () => {
  for (const v of ["calc(1px", "rgb(0,0,0", "[a", "1px)", "var(--x", "calc((1px + 2px)", "min(1px]", '"a\nb"']) assert.equal(isStyleValue(v), false, v);
  for (const v of ["calc((1px + 2px) * 2)", "[full-start] 1fr [full-end]", '"("', "url(asset:abc12)"]) assert.equal(isStyleValue(v), true, v);
  // As a paste and a coding tool write it.
  assert.deepEqual(readStyle("color: red; width: calc(1px; height: 4px; gap: 2px"), { color: "red", height: "4px", gap: "2px" });
  assert.deepEqual(readStyle(`background: url(data:image/png;base64,AA==); color: red`), { color: "red" });
  const started = performance.now();
  readStyle("a:(;".repeat(50_000));
  assert.ok(performance.now() - started < 2000);
  // As one saved before had it: it opens, without that value, and the rest of it is as it was.
  const [f] = cleanFrames([{ id: "faaaa", name: "F", x: 0, y: 0, w: 1, h: 1, root: { id: "naaaa", tag: "div", attrs: {}, style: { width: "calc(1px", color: "red" }, states: { hover: { width: "calc(1px", color: "blue" } }, off: { background: [{ at: 0, value: "rgb(0,0,0" }, { at: 0, value: "red" }] }, children: [] } }]);
  assert.deepEqual([f!.root.style, f!.root.states, f!.root.off], [{ color: "red" }, { hover: { color: "blue" } }, { background: [{ at: 0, value: "red" }] }]);
  assert.equal(tokensCss([{ name: "--a", value: "calc(1px", kind: "space" }, { name: "--b", value: "red", kind: "color" }]), ":root { --b: red; }");
});

test("a copy brings the pictures of its states and of what is turned off", () => {
  const n = { id: "naaaa", tag: "div", attrs: {}, style: { "background-image": "url(asset:rest1)" }, states: { hover: { "background-image": "url(asset:hov1)" } }, off: { background: [{ at: 0, value: "url(asset:off1)" }] }, children: [] };
  const html = writeHtml(n, { marks: "all", assets: { rest1: "data:image/png;base64,AA", hov1: "data:image/png;base64,BB", off1: "data:image/png;base64,CC" } });
  assert.ok(!html.includes("asset:"), html);
});
