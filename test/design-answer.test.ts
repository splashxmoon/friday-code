import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAnswer, readAnswer } from "../src/design-answer.js";
import { allIds, cleanFrames, isDesignId, oneRoot, readHtml, textOf, walk, type DesignDoc, type DNode } from "../src/design-model.js";
import { nodeIn, remove, sameNode, setStyle } from "../src/design-ops.js";

const none: ReadonlySet<string> = new Set();
const freeze = <T>(v: T): T => {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(freeze);
  }
  return v;
};
const HAD = new Set(["card", "title", "btn1"]);
const doc = (): DesignDoc =>
  freeze({ id: "d1abc", name: "Card", frames: [{ id: "frame1", name: "Default", x: 0, y: 0, w: 320, h: 200, root: oneRoot(readHtml('<div data-d="card"><h3 data-d="title">Go <b>Pro</b></h3><button data-d="btn1" style="color: red">Upgrade</button></div>', HAD))! }], tokens: [], notes: [], uses: [], rev: 1, by: "Ann", createdAt: 1, updatedAt: 1 });
const empty = (): DesignDoc => freeze({ ...doc(), frames: [] });
const read = (t: string, ids = none) => readAnswer(t, ids);
const root = (t: string) => read(t).frames[0]!.root!;
const kinds = (n: DNode) => n.children.map((c) => c.tag);

test("what was asked for is read", () => {
  const a = read(`<say>Two versions, 3 &lt; 4.</say>
<frame name="Default" w="320" h="auto"><div data-name="Card" style="padding: 8px" data-hover="color: red"><p>Hi</p></div></frame>
<frame name="Dark" w="320" h="240" replace="frame1"><div>Dark</div></frame>
<edit node="btn1"><button data-d="btn1">Buy</button></edit>`, HAD);
  assert.equal(a.say, "Two versions, 3 < 4.");
  assert.deepEqual(a.frames.map((f) => [f.name, f.w, f.h, f.replace, f.whole]), [["Default", 320, null, undefined, true], ["Dark", 320, 240, "frame1", true]]);
  assert.deepEqual([a.frames[0]!.root!.name, a.frames[0]!.root!.states], ["Card", { hover: { color: "red" } }]);
  assert.deepEqual([a.edits.length, a.edits[0]!.node, a.edits[0]!.root!.id], [1, "btn1", "btn1"]);
});

test("a model's own ways are read for what was meant", () => {
  const fenced = read('Here you go:\r\n```html\r\n<frame h=100 w=\'320px\' name=\'A "b"\'>\r\n<div>x</div>\r\n</frame>\r\n```\r\nHope it helps!');
  assert.deepEqual([fenced.say, fenced.frames.length, fenced.frames[0]!.name, fenced.frames[0]!.w, fenced.frames[0]!.h], ["Here you go:\n\nHope it helps!", 1, 'A "b"', 320, 100]);
  const plain = read('Sure.\n<div style="color: red"><p>Hi</p></div>');
  assert.deepEqual([plain.say, plain.frames.length, plain.frames[0]!.name, textOf(plain.frames[0]!.root!)], ["Sure.", 1, "", "Hi"], "HTML in no frame is one");
  const page = read("```html\n<!doctype html><html><head><title>T</title><style>.a{color:red}</style></head><body><div class=\"a\">Hi</div></body></html>\n```");
  assert.deepEqual([page.frames.length, textOf(page.frames[0]!.root!), page.frames[0]!.root!.style.color], [1, "Hi", "red"]);
  assert.equal(read("Use the <frame> tag and <div> as usual.").frames.length, 0, "tags only spoken of draw nothing");
  assert.match(read("Use the <frame> tag.").say, /<frame>/);
  const open = read('<frame name="A" w="100"><div>one</div><frame name="B" w="100"><div>two</div></frame>');
  assert.deepEqual(open.frames.map((f) => [f.name, textOf(f.root!)]), [["A", "one"], ["B", "two"]], "one never closed ends where the next starts");
  const text = read('<frame name="A" w="9"><p>Write &lt;frame name="x"&gt; here</p><code><frame></code></frame>');
  assert.equal(textOf(text.frames[0]!.root!), 'Write <frame name="x"> here<frame>');
  assert.deepEqual(kinds(root('<frame name="A" w="9"><div><span/><p>after</p></div></frame>')), ["span", "p"], "an empty <span/> doesn't swallow what follows");
  assert.equal(read("<think>hmm <frame name=\"no\" w=\"1\"><p>x</p></frame></think><say>Done</say>").frames.length, 0);
  assert.equal(read("").frames.length, 0);
});

test("its own style sheet is written into the elements", () => {
  const n = root(`<frame name="A" w="300"><style>
    /* note { } */
    :root { --x: 1px; color: #111; } * { margin: 0; box-sizing: border-box }
    .card, .other { padding: 8px 12px; color: blue; }
    .card { color: green; width: 100px }
    div.card > button { background: red }
    .card button:hover { background: blue !important }
    .btn:focus-visible { outline: 2px solid red } .btn:active { scale: .9 } .btn:disabled { opacity: .5 }
    #one { font-weight: 700 }
    .card p:first-child { margin-top: 4px }
    @media (max-width: 500px) { .card { color: pink } }
    @media (hover: hover) { .btn:hover { color: white } }
    .btn { &:hover { cursor: pointer } }
    .group:hover .btn { color: orange }
    @keyframes spin { to { rotate: 1turn } } .btn { animation: spin 1s; border: 0 }
  </style><div class="card" style="color: black"><p id="one">Hi</p><p>There</p><button class="btn">Go</button></div></frame>`);
  assert.deepEqual([n.style.color, n.style.padding, n.style.width, n.style["--x"]], ["black", "8px 12px", "100px", "1px"], "its own style attribute wins");
  const [one, two, btn] = n.children as [DNode, DNode, DNode];
  assert.equal(one.style["font-weight"], "700");
  assert.equal(one.style["margin-top"], "4px");
  assert.equal(two.style["margin-top"], undefined);
  assert.deepEqual([btn.style.background, btn.style.border, "animation" in btn.style], ["red", "0", false]);
  assert.deepEqual(btn.states, { hover: { background: "blue", color: "white", cursor: "pointer" }, focus: { outline: "2px solid red" }, pressed: { scale: ".9" }, disabled: { opacity: ".5" } });
  walk(n, (x) => assert.ok(!("class" in x.attrs), "no classes are left"));
});

test("new frames go side by side, and a replaced one keeps its place", () => {
  const d = doc();
  const a = read('<frame name="A" w="100"><p>a</p></frame><frame name="B" w="200" h="50"><p>b</p></frame>');
  const r = applyAnswer(d, a, { askId: "ask1" });
  assert.deepEqual(r.frames, r.doc.frames.slice(1).map((f) => f.id));
  assert.deepEqual(r.doc.frames.map((f) => [f.name, f.x, f.y]), [["Default", 0, 0], ["A", 400, 0], ["B", 580, 0]]);
  assert.equal(r.doc.frames[0], d.frames[0]);
  assert.deepEqual(cleanFrames(JSON.parse(JSON.stringify(r.doc.frames))), JSON.parse(JSON.stringify(r.doc.frames)), "what is put on is what can be saved");
  for (const by of ["frame1", "card", "Default"]) {
    const s = applyAnswer(d, read(`<frame name="" replace="${by}"><section><h3 data-d="title">New</h3></section></frame>`, HAD), { askId: "ask2" });
    const f = s.doc.frames[0]!;
    assert.deepEqual([s.doc.frames.length, s.frames, f.id, f.name, f.w, f.h, f.root.id, f.root.tag, f.root.children[0]!.id], [1, ["frame1"], "frame1", "Default", 320, 200, "card", "section", "title"], by);
  }
  const lost = applyAnswer(d, read('<frame name="C" w="50" replace="gone"><p>c</p></frame>'), { askId: "ask3" });
  assert.equal(lost.doc.frames.length, 2, "a frame that is gone is drawn as a new one");
});

test("edits take an element's place, and one with nothing to edit is said", () => {
  const d = doc();
  const go = (html: string, node = "btn1") => applyAnswer(d, read(`<edit node="${node}">${html}</edit>`, HAD), { askId: "ask1" });
  const one = go('<button data-d="btn1" style="color: blue">Buy <i>now</i></button>');
  assert.deepEqual([one.nodes, nodeIn(one.doc, "btn1")!.style.color, textOf(nodeIn(one.doc, "btn1")!), one.note], [["btn1"], "blue", "Buy now", ""]);
  assert.equal(nodeIn(one.doc, "title"), nodeIn(d, "title"), "the rest is the same object");
  const words = nodeIn(go("Buy").doc, "btn1")!;
  assert.deepEqual([words.tag, words.style.color, textOf(words)], ["button", "red", "Buy"], "only words change only the words");
  const bare = go("<a>Buy</a>");
  assert.equal(nodeIn(bare.doc, "btn1")!.tag, "a", "without a mark it is still the one that was meant");
  const wrap = go('<div><button data-d="btn1">Upgrade</button></div>');
  assert.equal(nodeIn(wrap.doc, "btn1")!.tag, "button", "wrapped in something new it stays itself");
  assert.equal(nodeIn(wrap.doc, wrap.nodes[0]!)!.tag, "div");
  assert.equal(nodeIn(go("").doc, "btn1"), null, "nothing in it takes it out");
  const gone = go("<p>x</p>", "gone1");
  assert.equal(gone.doc, d);
  assert.match(gone.note, /no longer on the board/);
  assert.equal(go('<button data-d="btn1" style="color: red">Upgrade</button>').doc.frames[0]!.root.children[0], d.frames[0]!.root.children[0]);
});

test("only what was finished lands, and what is being written shows", () => {
  const d = doc();
  const half = read('<say>On it</say><frame name="A" w="100"><p>a</p></frame><frame name="B" w="100"><div><p>b');
  assert.deepEqual(half.frames.map((f) => [f.whole, textOf(f.root!)]), [[true, "a"], [false, "b"]]);
  assert.equal(applyAnswer(d, half, { askId: "ask1" }).doc.frames.length, 2);
  assert.equal(applyAnswer(d, half, { askId: "ask1", partial: true }).doc.frames.length, 3);
  const forgot = read('<frame name="A" w="100"><div><p>a</p></div>');
  assert.equal(applyAnswer(d, forgot, { askId: "ask2" }).doc.frames.length, 2, "only its closing tag is missing");
  const edit = read('<edit node="btn1"><button>Bu', HAD);
  assert.equal(applyAnswer(d, edit, { askId: "ask3", partial: true }).doc, d, "an edit waits until it is whole");
  const soon = applyAnswer(d, read('<frame name="A" w="100">'), { askId: "ask4", partial: true });
  assert.deepEqual([soon.doc.frames.length, soon.doc.frames[1]!.root.children.length], [2, 0], "an empty frame shows where it is coming");
});

const LONG = `Here is what I would do.
<say>Three states &amp; a wide one.</say>
\`\`\`html
<style>.card { padding: 8px } .card:hover { color: red } button.go { background: url("data:image/png;base64,AA==") }</style>
<frame name="Default" w="320" h="auto">
  <!-- the card > here -->
  <div class="card" data-name="Card" style="display: flex; flex-direction: column; font-family: 'A &gt; b'" data-hover="color: blue">
    <h3>Go <b>Pro</b> &amp; more — 3 < 4</h3><ul><li>One<li>Two</ul>
    <svg viewBox="0 0 24 24"><linearGradient id="g"/><path d="M0 0"/></svg><textarea><b>not bold</textarea>
    <button class="go" data-motion='{"hover":"lift","ms":180}'>Upgrade<br>now</button>
  </div>
</frame>
<frame name="Two" w="200" h="100"><p>One</p><p>Two</p>and words</frame>
<frame replace="frame1" name="Default"><div data-d="card"><h3 data-d="title">New</h3><script>alert("</frame>")</script></div></frame>
<edit node="btn1"><button data-d="btn1">Buy</button></edit>
\`\`\`
That is all.`;

test("any piece of an answer applies, and what was drawn keeps its ids", () => {
  const d = doc();
  let before: DesignDoc = d;
  const first = new Map<string, string>();
  for (let i = 0; i <= LONG.length; i++) {
    const a = readAnswer(LONG.slice(0, i), HAD);
    assert.ok(!/<\/?(say|frame|edit|div|style)|```/.test(a.say), `markup in what it said at ${i}: ${a.say}`);
    const r = applyAnswer(d, a, { askId: "asklive", partial: true });
    applyAnswer(d, a, { askId: "asklive2" });
    const seen = new Set<string>();
    for (const f of r.doc.frames)
      walk(f.root, (n, parent) => {
        assert.ok(isDesignId(n.id) && !seen.has(n.id), `at ${i}: ${n.id}`);
        seen.add(n.id);
        if (n.tag === "#text") assert.ok(!/<\/?\w+[\s>]/.test(n.text!) || parent!.tag === "textarea", `half a tag as words at ${i}: ${n.text}`);
        // An id stands for the same thing from one piece to the next.
        const was = first.get(n.id);
        if (was === undefined) first.set(n.id, n.tag);
        else if (f.id !== "frame1") assert.equal(n.tag, was, `${n.id} changed at ${i}`);
      });
    // What was there stays there: nothing blinks.
    for (const f of before.frames) {
      const now = r.doc.frames.find((x) => x.id === f.id);
      assert.ok(now, `a frame went at ${i}`);
      if (sameNode(now.root, f.root)) assert.equal(now.root, f.root, `the same tree is another object at ${i}`);
    }
    before = r.doc;
  }
  const end = applyAnswer(d, readAnswer(LONG, HAD), { askId: "asklive" });
  assert.deepEqual(end.doc.frames.map((f) => [f.name, f.id]), before.frames.map((f) => [f.name, f.id]), "what lands is what was drawn");
  assert.deepEqual([...allIds(end.doc)], [...allIds(before)]);
  assert.deepEqual(end.doc.frames.map((f) => f.name), ["Default", "Default", "Two"]);
  assert.equal(nodeIn(end.doc, "title")!.tag, "h3");
});

test("the same answer on the same design twice is the same, and a design that has it keeps it as it is now", () => {
  const d = doc();
  const a = read('<frame name="A" w="100"><p>a</p></frame>');
  const one = applyAnswer(d, a, { askId: "ask1" });
  const two = applyAnswer(d, a, { askId: "ask1" });
  assert.deepEqual(one.frames, two.frames);
  assert.deepEqual([...allIds(one.doc)], [...allIds(two.doc)]);
  assert.notDeepEqual(applyAnswer(d, a, { askId: "ask9" }).frames, one.frames, "another ask has ids of its own");
  const edited = setStyle(one.doc, [one.frames[0]!], { color: "red" });
  const again = applyAnswer(edited, a, { askId: "ask1" });
  assert.deepEqual([again.frames, again.doc.frames.at(-1)], [one.frames, edited.frames.at(-1)]);
  assert.equal(applyAnswer(remove(one.doc, { frame: one.frames[0]!, nodes: [] }), a, { askId: "ask1" }).doc.frames.length, 2);
});

test("an id it wasn't given, or used twice, becomes one of its own", () => {
  const d = doc();
  const r = applyAnswer(d, read('<frame name="A" w="100"><div data-d="card"><p data-d="btn1">x</p><p data-d="btn1">y</p></div></frame>', HAD), { askId: "ask1" });
  assert.equal(nodeIn(r.doc, "btn1")!.tag, "button", "the one on the board is still that one");
  const ids: string[] = [];
  for (const f of r.doc.frames) walk(f.root, (n) => void ids.push(n.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("nothing an answer holds can break it", () => {
  const bits = ["<", ">", "</", "<frame", "<frame name=\"x\" w=\"1\">", "</frame>", "<edit node=\"btn1\">", "</edit>", "<say>", "</say>", "<div", " style=\"", "\"", "'", "=", "<style>", ".a{", "}", "</style>", "class=\"a\"", "<!--", "-->", "<svg>", "<path/>", "&", "&amp;", "```", "\n", " ", "text", "<p>", "</p>", "<script>", "<textarea>", "<li>", "\u0000", "😀", "@media", "(", ")", "*", ":hover", "{", ";", "color:red"];
  let seed = 7;
  const r = () => (seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647;
  const d = doc();
  for (let i = 0; i < 3000; i++) {
    const text = Array.from({ length: 1 + Math.floor(r() * 30) }, () => bits[Math.floor(r() * bits.length)]).join("");
    const a = readAnswer(text, HAD);
    for (const partial of [true, false]) {
      const out = applyAnswer(d, a, { askId: `ask${i % 9}`, partial });
      const seen = new Set<string>();
      for (const f of out.doc.frames) walk(f.root, (n) => void (assert.ok(!seen.has(n.id), text), seen.add(n.id)));
    }
  }
});

test("200 KB is read several times a second", () => {
  const card = (i: number) => `<div class="card" style="display: flex; gap: 8px; padding: ${i % 20}px"><h3 style="font-size: 18px">Card ${i}</h3><p style="color: #555">Some words about it, long enough to be real &amp; read.</p><button style="border: 0" data-hover="background: red">Open</button></div>\n`;
  const body = (n: number) => Array.from({ length: n }, (_, i) => card(i)).join("");
  const time = (text: string, id: string) => {
    let worst = 0;
    for (let i = Math.floor(text.length * 0.9); i < text.length; i += 2000) {
      const from = performance.now();
      applyAnswer(doc(), readAnswer(text.slice(0, i), HAD), { askId: id, partial: true });
      worst = Math.max(worst, performance.now() - from);
    }
    return worst;
  };
  const many = time(Array.from({ length: 8 }, (_, i) => `<frame name="F${i}" w="400">${body(100)}</frame>`).join("\n"), "askmany");
  const single = time(`<style>.card { color: red } .card:hover { color: blue } .card > p { margin: 0 }</style><frame name="F" w="400">${body(800)}</frame>`, "askone");
  console.log(`eight frames: ${many.toFixed(1)} ms at most; one frame: ${single.toFixed(1)} ms at most`);
  // A shared build machine takes a few times as long as the laptop these were set on (184 ms on GitHub's Linux, 2026-12-22).
  const slow = process.env.CI ? 4 : 1;
  assert.ok(many < 150 * slow && single < 250 * slow, `${many} ${single}`);
});
