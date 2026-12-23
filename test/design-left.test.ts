import assert from "node:assert/strict";
import { test } from "node:test";
import { bookOf } from "../src/client/design/inspect-values.js";
import { addToken, byKind, changeToken, copyToken, cssOf, dropToken, freshName, placeToken, readName, readValue, sayValue, usesOf } from "../src/client/design/left-tokens.js";
import { findNode, type DesignDoc, type DesignToken, type DNode } from "../src/design-model.js";

const el = (id: string, style: Record<string, string> = {}, children: DNode[] = [], more: Partial<DNode> = {}): DNode => ({ id, tag: "div", attrs: {}, style, children, ...more });
const token = (name: string, value: string, kind: DesignToken["kind"] = "color", own = true): DesignToken => ({ name, value, kind, ...(own ? { own: true as const } : {}) });
const doc = (root: DNode, tokens: DesignToken[] = []): DesignDoc => ({ id: "done1", name: "Card", frames: [{ id: "fone1", name: "Default", x: 0, y: 0, w: 320, h: null, root }], tokens, notes: [], uses: [], rev: 1, by: "Ann", createdAt: 1, updatedAt: 1 });

test("a name is read as people type one", () => {
  assert.deepEqual(["Brand coral", "--ink", "  Größe 2 ", "brandCoral", "a/b", "珊瑚", "--", ""].map(readName), ["--brand-coral", "--ink", "--grosse-2", "--brandCoral", "--a-b", null, null, null]);
  assert.equal(freshName([token("--space", "8px"), token("--space-2", "8px")], "space"), "--space-3");
});

test("a value is read by its kind, another token by its name, and what isn't one is refused", () => {
  const book = bookOf([token("--color-coral", "#f06a3c"), token("--gap", "12px", "space"), token("--card", "18px", "radius")]);
  assert.equal(readValue("F06A3C", "color", book), "#f06a3c");
  assert.equal(readValue("coral", "color", book), "var(--color-coral)");
  assert.equal(readValue("not one", "color", book), null);
  assert.equal(readValue("12", "space", book), "12px");
  assert.equal(readValue("8*2", "space", book), "16px");
  assert.equal(readValue("gap", "space", book), "var(--gap)");
  assert.equal(readValue("card", "space", book), null, "a corner is not a space");
  assert.equal(readValue("60", "opacity", book), "0.6");
  assert.equal(readValue("1.4", "leading", book), "1.4");
  assert.equal(readValue("Georgia, serif", "font", book), "Georgia, serif");
  for (const bad of ["url(https://x.test/a.png)", "red; } body { color: red", "u\\72l(x)", "a{b}"]) for (const kind of ["shadow", "font", "other", "color", "space"] as const) assert.equal(readValue(bad, kind, book), null, `${kind}: ${bad}`);
  assert.equal(sayValue("var(--color-coral)"), "coral");
  assert.equal(sayValue("12px"), "12px");
});

test("a token is added, moved and copied, and the list says them by kind", () => {
  let d = addToken(addToken(addToken(doc(el("root1")), "space"), "color"), "space");
  assert.deepEqual(d.tokens.map((t) => [t.name, t.own]), [["--space", true], ["--new-colour", true], ["--space-2", true]]);
  assert.deepEqual(byKind(d.tokens).map(([k, l]) => [k, l.length]), [["color", 1], ["space", 2]]);
  d = placeToken(d, "--space-2", "--space");
  assert.deepEqual(d.tokens.map((t) => t.name), ["--space-2", "--space", "--new-colour"]);
  assert.equal(placeToken(d, "--space-2", "--space"), d, "already there");
  const c = copyToken(d, "--space-2");
  assert.deepEqual([c.name, c.doc.tokens.map((t) => t.name)], ["--space-3", ["--space-2", "--space-3", "--space", "--new-colour"]]);
  const theirs = copyToken(doc(el("root1"), [token("--sea", "#0a5c6b", "color", false)]), "--sea");
  assert.deepEqual(theirs.doc.tokens.map((t) => [t.name, !!t.own]), [["--sea", false], ["--sea-2", true]], "a copy of the project's is the design's own");
  assert.equal(cssOf([token("--a", "1px"), token("--b", "var(--a)")]), ":root {\n  --a: 1px;\n  --b: var(--a);\n}\n");
});

test("a new name reaches everything that uses it, and one taken out leaves every look as it was: styles, states, what is off, and a drawing's own attributes", () => {
  const icon = el("path1", {}, [], { tag: "path", attrs: { fill: "var(--ink)", d: "M0 0" } });
  const before = doc(
    el("root1", { color: "var(--ink)", border: "1px solid var(--ink-soft)" }, [el("kid1", {}, [], { states: { hover: { color: "var( --ink )" } }, off: { shadow: [{ at: 0, value: "0 1px var(--ink)" }] } as never }), icon, el("kid2", { color: "red" })]),
    [token("--ink", "#111111"), token("--ink-soft", "#777777"), token("--text", "var(--ink)")],
  );
  assert.equal(usesOf(before, "--ink"), 4, "three elements and another token; --ink-soft is not --ink");
  const named = changeToken(before, "--ink", { name: "--night" });
  assert.equal(findNode(named.frames[0]!.root, "path1")!.attrs.fill, "var(--night)");
  assert.equal(findNode(named.frames[0]!.root, "kid1")!.states!.hover!.color, "var(--night)");
  assert.equal(named.tokens[2]!.value, "var(--night)");
  assert.doesNotMatch(JSON.stringify(named), /--ink(?!-soft)|--lent/);
  const gone = dropToken(before, "--ink");
  assert.equal(gone.frames[0]!.root.style.color, "#111111");
  assert.equal(findNode(gone.frames[0]!.root, "path1")!.attrs.fill, "#111111");
  assert.equal(gone.tokens.find((t) => t.name === "--text")!.value, "#111111");
  assert.equal(findNode(gone.frames[0]!.root, "kid2"), findNode(before.frames[0]!.root, "kid2"), "what doesn't use it is the same object");
  assert.equal(usesOf(gone, "--ink"), 0);
  assert.equal(changeToken(before, "--ink", { name: "--text" }), before, "a name that is taken");
  assert.equal(changeToken(before, "--ink", { value: "var(--text)" }), before, "one that would go by itself");
  assert.equal(changeToken(before, "--ink", { value: "url(https://x.test/a)" }), before);
});
