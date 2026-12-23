import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { cleanFrames, isTextNode, layerName, readHtml, stateCss, textOf, walk, writeHtml, type DNode } from "../src/design-model.js";
import { drawAsk, isUndrawn, makeStarter, matches, projectBox, SHAPES, STARTERS } from "../src/client/design/starters.js";

const ALL = [...STARTERS, ...SHAPES];
/** affectUI's free set: anything else would be an install command that doesn't work. */
const FREE = new Set(
  "avatar badge breadcrumb button card checkbox color-picker context-menu date-picker dialog dropdown-menu empty-state form-field hover-card icon-button kbd notification-stack number-input otp-input pagination popover progress-tracker rating scroll-area segmented-control select separator skeleton spinner switch tag-input text-area text-field toggle-group tooltip tree-view".split(" "),
);
const bare = (n: DNode): unknown => [n.tag, n.name, n.text, n.attrs, n.style, n.states, n.from, n.children.map(bare)];
const all = (n: DNode) => {
  const out: DNode[] = [];
  walk(n, (x) => void out.push(x));
  return out;
};

test("every starter is read whole: nothing in its HTML is lost, and it is saved as it is", () => {
  for (const s of ALL) {
    const root = makeStarter(s);
    // As many elements as opening tags, so no tag, attribute or style was dropped by the reader.
    const tags = s.html.match(/<[a-z][\w]*/gi)!.length;
    assert.equal(all(root).filter((n) => n.tag !== "#text").length, tags, `${s.id}: elements`);
    const styles = [...s.html.matchAll(/ style="([^"]*)"/g)];
    assert.equal(all(root).filter((n) => Object.keys(n.style).length).length, styles.length, `${s.id}: styles`);
    for (const [, st] of styles) for (const part of st!.split(/;(?![^(]*\))/)) assert.match(part, /^\s*(--)?[a-z-]+: \S.*$/, `${s.id}: "${part}"`);
    const states = [...s.html.matchAll(/ data-(hover|pressed|focus|disabled)="[^"]+"/g)].length;
    assert.equal(all(root).reduce((n, x) => n + Object.keys(x.states ?? {}).length, 0), states, `${s.id}: states`);
    // Written out with Friday's marks and read again, and saved and read again, it is the same thing.
    assert.deepEqual(readHtml(writeHtml(root, { marks: true })).map(bare), [bare(root)], `${s.id}: written and read`);
    const [f] = cleanFrames([{ id: "f12345678", name: s.label, x: 0, y: 0, w: null, h: null, root }]);
    assert.deepEqual(f!.root, root, `${s.id}: saved`);
  }
});

test("each one made has ids of its own", () => {
  const seen = new Set<string>();
  for (const s of ALL)
    for (let i = 0; i < 3; i++)
      for (const n of all(makeStarter(s))) {
        assert.ok(!seen.has(n.id), `${s.id}: ${n.id} twice`);
        seen.add(n.id);
      }
  assert.equal(new Set(ALL.map((s) => s.id)).size, ALL.length, "and the list has no id twice");
  assert.equal(new Set(ALL.map((s) => s.label)).size, ALL.length, "nor a name");
});

test("nothing in a starter loads or runs anything", () => {
  for (const s of ALL) {
    assert.doesNotMatch(s.html, /https?:|\/\/|www\.|url\(|<script|\son\w+=|javascript:/i, s.id);
    for (const n of all(makeStarter(s))) if (n.attrs.src) assert.match(n.attrs.src, /^data:image\//, s.id);
  }
});

test("affectUI's say which component they are, and the bigger ones don't claim to be", () => {
  for (const s of STARTERS) {
    const root = makeStarter(s);
    if (s.group !== "affectui") {
      assert.equal(root.from, undefined, s.id);
      continue;
    }
    assert.ok(FREE.has(s.component!.slug), `${s.component!.slug} is not one of affectUI's free components`);
    assert.ok(existsSync(new URL(`../src/client/components/affect/${s.component!.slug}.tsx`, import.meta.url)), `${s.id}: drawn from the kit's own file`);
    assert.deepEqual(root.from, { name: s.component!.name, from: "affectui", slug: s.component!.slug });
  }
  assert.deepEqual(STARTERS.filter((s) => s.group === "bigger").map((s) => s.label), ["Sign-in form", "Pricing card", "App top bar"]);
});

test("what can be pressed has every state and a name, and is a real control", () => {
  for (const s of STARTERS)
    for (const n of all(makeStarter(s))) {
      if (n.tag === "button") {
        assert.deepEqual(Object.keys(n.states ?? {}).sort(), ["disabled", "focus", "hover", "pressed"], `${s.id}: ${layerName(n)}`);
        assert.ok(textOf(n).trim() || n.attrs["aria-label"], `${s.id}: a button says what it does`);
      }
      if (n.tag === "input" || n.tag === "textarea") assert.ok(n.states?.focus && n.states.disabled, `${s.id}: a field shows it has the focus`);
      if (n.tag === "a") assert.ok(n.states?.focus && n.states.hover, `${s.id}: a link too`);
    }
  // And the rules those states come to are whole.
  for (const s of STARTERS) assert.doesNotMatch(stateCss(makeStarter(s), (n) => `#${n.id}`), /undefined|\{\s*\}/);
});

/** WCAG contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
test("the words in a starter can be read (4.5:1)", () => {
  for (const s of STARTERS) {
    const see = (n: DNode, color: string, ground: string) => {
      const c = /^#[0-9a-f]{6}$/i.test(n.style.color ?? "") ? n.style.color! : color;
      const g = /^#[0-9a-f]{6}$/i.test(n.style["background-color"] ?? "") ? n.style["background-color"]! : ground;
      if (isTextNode(n) || n.tag === "#text") assert.ok(contrast(c, g) >= 4.5, `${s.id}: "${textOf(n)}" is ${contrast(c, g).toFixed(1)}:1`);
      for (const k of n.children) see(k, c, g);
    };
    see(makeStarter(s), "#1f1f1f", "#ffffff");
  }
});

test("no pictures of words, and no long dashes", () => {
  for (const s of ALL) assert.doesNotMatch(s.html, /—|lorem/i, s.id);
});

test("a project's component waits as a box that knows its file, until it is drawn", () => {
  const box = projectBox({ name: "BookingCard", file: "src\\components\\cards\\BookingCard.tsx" });
  assert.deepEqual(box.from, { name: "BookingCard", from: "project", file: "src/components/cards/BookingCard.tsx" }, "a Windows path is kept with forward slashes");
  assert.equal(textOf(box), "BookingCardBookingCard.tsx");
  assert.ok(isUndrawn(box));
  assert.match(drawAsk(box), /read src\/components\/cards\/BookingCard\.tsx/);
  assert.ok(!isUndrawn({ ...box, children: [...box.children, ...readHtml("<p>More</p>")] }), "changed by hand, it is a drawing");
  assert.ok(!isUndrawn(makeStarter(STARTERS[0]!)));
  assert.notEqual(projectBox({ name: "A", file: "a.tsx" }).id, projectBox({ name: "A", file: "a.tsx" }).id);
  const [f] = cleanFrames([{ id: "f12345678", name: "x", x: 0, y: 0, w: null, h: null, root: box }]);
  assert.ok(isUndrawn(f!.root), "still so once it is saved and read back");
  assert.ok(isUndrawn(projectBox({ name: "Odd", file: "" })), "and with no file said");
});

test("a search finds by any of its words, in any order", () => {
  assert.ok(matches("field text", "Text field", "input form"));
  assert.ok(matches("MODAL", "Dialog", "modal alert"));
  assert.ok(matches("  ", "Dialog"));
  assert.ok(!matches("modal box", "Dialog", "modal alert"));
});

test("a starter keeps its own size in whatever it is put in", () => {
  for (const s of STARTERS) assert.ok(makeStarter(s).style.width, s.id);
  assert.equal(makeStarter(STARTERS.find((s) => s.id === "badge")!).style.width, "fit-content");
  assert.equal(makeStarter(STARTERS.find((s) => s.id === "text-field")!).style.width, "280px");
});
