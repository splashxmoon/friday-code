// Type styles (the design's own named looks for type, kept as its tokens), and every property Type can set as HTML, React and Tailwind.
import assert from "node:assert/strict";
import test from "node:test";
import { codeOf, threadMessage } from "../src/design-code.js";
import { oneRoot, readHtml, type DesignDoc, type DesignToken } from "../src/design-model.js";
import { nodeIn, setStyle } from "../src/design-ops.js";
import { bookOf } from "../src/client/design/inspect-values.js";
import { addStyle, changeStyle, copyStyle, dropStyle, freshStyle, inStyle, letGo, lookFrom, matchStyle, putOn, renameStyle, sayStyle, strays, styleName, styleNamed, styleOn, stylesIn, styleTaken, styleUses } from "../src/client/design/type-styles.js";

const ids = new Set(["root", "oneh2", "twoh2", "threeh2"]);
const doc = (tokens: DesignToken[] = []): DesignDoc => ({
  id: "d1", name: "Card", tokens, notes: [], uses: [], rev: 1, by: "Ann", createdAt: 1, updatedAt: 1,
  frames: [{ id: "frame1", name: "Default", x: 0, y: 0, w: 320, h: null, root: oneRoot(readHtml('<div data-d="root"><h2 data-d="oneh2" style="font-size: 24px">One</h2><h2 data-d="twoh2">Two</h2><p data-d="threeh2">Three</p></div>', ids))! }],
});
const LOOK = { "font-family": "Inter, sans-serif", "font-weight": "600", "font-size": "24px", "line-height": "1.2", "letter-spacing": "-0.01em", "text-transform": "none", "font-style": "normal" };
const withTitle = () => {
  const d = addStyle(doc(), "--text-title", LOOK);
  return setStyle(d, ["oneh2", "twoh2"], putOn(styleNamed(d.tokens, "--text-title")!));
};
const style = (d: DesignDoc, id: string) => nodeIn(d, id)!.style;
const vals = (d: DesignDoc) => Object.fromEntries(d.tokens.map((t) => [t.name, t.value]));

test("a type style is the design's tokens under one name, as Tailwind names them", () => {
  const d = withTitle();
  assert.deepEqual(vals(d), { "--text-title": "24px", "--text-title--font-family": "Inter, sans-serif", "--text-title--font-weight": "600", "--text-title--line-height": "1.2", "--text-title--letter-spacing": "-0.01em", "--text-title--text-transform": "none" });
  assert.ok(d.tokens.every((t) => t.own));
  const [s] = stylesIn(d.tokens);
  assert.equal(s!.label, "Title");
  assert.equal(sayStyle(s!, bookOf(d.tokens)), "Inter 600 · 24/1.2");
  assert.ok(d.tokens.every((t) => inStyle(d.tokens, t.name)));
  assert.equal(style(d, "oneh2")["font-size"], "var(--text-title)");
  assert.equal(style(d, "oneh2")["line-height"], "var(--text-title--line-height)");
  assert.equal(styleOn(style(d, "oneh2"), stylesIn(d.tokens))?.name, "--text-title");
  assert.equal(styleOn(style(d, "threeh2"), stylesIn(d.tokens)), null);
  assert.equal(styleUses(d, "--text-title"), 2);
  // A size on its own is only a size, and a project's own styles are here by themselves.
  assert.deepEqual(stylesIn([{ name: "--text-sm", value: "14px", kind: "text" }]), []);
  assert.deepEqual(stylesIn([{ name: "--text-sm", value: "14px", kind: "text", file: "a.css" }, { name: "--text-sm--line-height", value: "1.4", kind: "leading", file: "a.css" }]).map((s) => [s.label, s.own]), [["Sm", false]]);
});

test("changed, it changes for all that have it; what it didn't say is put on them", () => {
  let d = changeStyle(withTitle(), "--text-title", "font-size", "30px");
  assert.equal(vals(d)["--text-title"], "30px");
  assert.equal(changeStyle(d, "--text-title", "font-size", ""), d, "it has to have a size");
  d = changeStyle(d, "--text-title", "font-style", "italic");
  assert.equal(style(d, "twoh2")["font-style"], "var(--text-title--font-style)");
  assert.equal(style(d, "threeh2")["font-style"], undefined);
  assert.equal(changeStyle(d, "--text-title", "line-height", "var(--text-title--line-height)"), d, "it can't go by itself");
  d = changeStyle(d, "--text-title", "font-style", "");
  assert.equal(style(d, "twoh2")["font-style"], "italic", "taken out of the style, they stay as they were");
  const m = matchStyle(d, "--text-title", { ...LOOK, "font-size": "18px", "font-weight": "700" });
  assert.deepEqual([vals(m)["--text-title"], vals(m)["--text-title--font-weight"], vals(m)["--text-title--line-height"]], ["18px", "700", "1.2"]);
});

test("named anew, copied and taken out, with every element following", () => {
  const d = withTitle();
  const r = renameStyle(d, "--text-title", "--text-big-title");
  assert.equal(stylesIn(r.tokens)[0]!.label, "Big title");
  assert.deepEqual([style(r, "oneh2")["font-size"], style(r, "oneh2")["letter-spacing"]], ["var(--text-big-title)", "var(--text-big-title--letter-spacing)"]);
  assert.ok(!JSON.stringify(r).includes("--text-title"));
  assert.equal(renameStyle(addStyle(d, "--text-body", LOOK), "--text-title", "--text-body").tokens.filter((t) => t.name.startsWith("--text-title")).length, 6, "a name somebody has is refused");
  const c = copyStyle(d, "--text-title");
  assert.equal(c.name, "--text-title-2");
  assert.deepEqual(stylesIn(c.doc.tokens).map((s) => s.label), ["Title", "Title 2"]);
  const gone = dropStyle(d, "--text-title");
  assert.deepEqual(gone.tokens, []);
  assert.deepEqual([style(gone, "oneh2")["font-size"], style(gone, "oneh2")["line-height"]], ["24px", "1.2"]);
  assert.deepEqual(["Big title", "text-lead", "--text-a", "  ", "!!"].map(styleName), ["--text-big-title", "--text-lead", "--text-a", null, null]);
  assert.equal(freshStyle(d.tokens, "Title"), "--text-title-2");
  assert.ok(styleTaken(d.tokens, "--text-title"));
});

test("made of an element, strayed from and let go of", () => {
  const d = withTitle();
  const s = stylesIn(d.tokens)[0]!;
  const book = bookOf(d.tokens);
  const now = { ...style(d, "oneh2"), "font-size": "28px" };
  assert.equal(strays(style(d, "oneh2"), s), false);
  assert.equal(strays(now, s), true);
  assert.equal(styleOn(now, [s])?.name, s.name);
  assert.deepEqual(letGo(now, s), { "font-family": "Inter, sans-serif", "font-weight": "600", "line-height": "1.2", "letter-spacing": "-0.01em", "text-transform": "none" });
  // A new one stands by itself: nothing in it goes by the other style.
  const look = lookFrom(now, { "font-size": "28px" }, d.tokens, book);
  assert.ok(!Object.values(look).some((v) => v.includes("var(")), JSON.stringify(look));
  assert.equal(look["font-size"], "28px");
  // What nobody said is as it came out, in the units people use.
  assert.deepEqual(lookFrom({}, { "font-size": "20px", "line-height": "30px", "letter-spacing": "0.4px", "font-weight": "700", "font-family": "Georgia, serif", "text-transform": "none", "font-style": "italic" }, [], bookOf([])), { "font-family": "Georgia, serif", "font-weight": "700", "font-size": "20px", "line-height": "1.5", "letter-spacing": "0.02em", "text-transform": "none", "font-style": "italic" });
});

/** Everything Type can set that CSS says by one property of its own. */
const SAID: Record<string, string> = {
  "font-family": '"Inter", sans-serif', "font-weight": "600", "font-style": "italic", "font-size": "18px", "line-height": "1.4", "letter-spacing": "-0.02em", "word-spacing": "2px", "text-align": "justify", "align-content": "center",
  "text-transform": "uppercase", "text-decoration-line": "underline line-through", "text-decoration-style": "wavy", "text-decoration-thickness": "3px", "text-decoration-color": "#ff0000", "text-underline-offset": "4px", "text-decoration-skip-ink": "none",
  "text-indent": "-0.4em", "text-wrap": "balance", hyphens: "auto", "text-box-trim": "trim-both", "text-box-edge": "cap alphabetic", "font-variant-caps": "small-caps", "font-variant-numeric": "tabular-nums slashed-zero", "font-variant-ligatures": "no-common-ligatures",
  "font-variant-position": "super", "font-feature-settings": '"ss01" 1', "font-variation-settings": '"wdth" 80', "font-kerning": "none", direction: "rtl", "writing-mode": "vertical-rl", "text-orientation": "upright",
  "column-count": "2", "column-gap": "24px", "column-rule-width": "1px", "column-rule-style": "solid", "column-rule-color": "#00ff00", "-webkit-text-stroke-width": "1px", "-webkit-text-stroke-color": "#0000ff", "list-style-type": "square",
};
test("everything Type sets is in the code, in each kind of it", () => {
  const n = { ...nodeIn(doc(), "oneh2")!, style: { ...SAID } };
  const o = { name: "Words", doc: { tokens: [] } };
  const html = codeOf(n, "html", o);
  const react = codeOf(n, "react", o);
  const wind = codeOf(n, "tailwind", o);
  for (const [p, v] of Object.entries(SAID)) {
    assert.ok(html.includes(`${p}: ${v};`), `HTML has ${p}: ${v}\n${html}`);
    assert.ok(react.includes(`${p}: ${v};`) || react.includes(v.replace(/"/g, '\\"')), `React has ${p}\n${react}`);
  }
  if (process.env.SHOW) console.log(html, "\n", react, "\n", wind);
  for (const p of ["text-box-trim", "font-variant-caps", "hyphens", "text-orientation", "column-rule-color"]) assert.match(wind, new RegExp(p), wind);
});

test("the colour of a list's marks is said on the marks", () => {
  const list = oneRoot(readHtml('<ul data-d="root" style="--marker-color: #ff0000; list-style-type: disc; padding-left: 20px"><li data-d="oneh2">One</li></ul>', ids))!;
  const o = { name: "List", doc: { tokens: [] } };
  for (const kind of ["html", "react"] as const) {
    const code = codeOf(list, kind, o);
    assert.match(code, /::marker,\s*\S+ ::marker \{\s*color: #ff0000;/, code);
    assert.doesNotMatch(code, /--marker-color/);
  }
  assert.match(codeOf(list, "tailwind", o), /marker:text-\[#ff0000\]/);
  const d = { ...doc(), frames: [{ ...doc().frames[0]!, root: list }] };
  assert.match(threadMessage(d, ["frame1"], { note: "Build it", pictures: 0 }), /::marker/);
});

test("a type style reaches the code by its name", () => {
  const d = withTitle();
  const o = { name: "Title", doc: { tokens: d.tokens } };
  assert.match(codeOf(nodeIn(d, "oneh2")!, "html", o), /--text-title--line-height: 1\.2;[\s\S]*font-size: var\(--text-title\);/);
  const wind = codeOf(nodeIn(d, "oneh2")!, "tailwind", o);
  if (process.env.SHOW) console.log(wind);
  assert.match(wind, /--text-title/);
  assert.match(wind, /--text-title--line-height/);
});
