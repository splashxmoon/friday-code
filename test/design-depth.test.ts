import assert from "node:assert/strict";
import { test } from "node:test";
import { fallOf, freshStyle, GLASS, glassIn, isGrain, lightOf, NOISE, readFade, fadeCss, readGrain, seeThrough, styleWorn, stylesIn, TEXTURE, withGlass, writeGlass, writeGrain } from "../src/client/design/inspect-depth.js";
import { fillsOf, laidOver, lineAt } from "../src/client/design/inspect-fills.js";
import { bookOf, readColor } from "../src/client/design/inspect-values.js";
import { codeOf, threadMessage } from "../src/design-code.js";
import { cleanFrames, isStyleValue, oneRoot, readHtml, writeHtml, type DesignDoc, type DesignToken, type StackItem } from "../src/design-model.js";

const book = bookOf([{ name: "--coral", value: "#f06a3c", kind: "color" }]);

test("a shadow falls away from the light", () => {
  assert.deepEqual(fallOf(0, 10), { x: 0, y: 10 });
  assert.deepEqual(fallOf(90, 10), { x: -10, y: 0 });
  for (const angle of [0, 30, 135, 200, 330]) for (const far of [2, 14, 60]) assert.deepEqual(lightOf(fallOf(angle, far)), { angle, far });
});

test("a colour is let through by so much and keeps its token", () => {
  assert.equal(seeThrough("var(--coral)", 40, book), "color-mix(in srgb, var(--coral) 40%, transparent)");
  assert.equal(seeThrough("color-mix(in srgb, var(--coral) 40%, transparent)", 100, book), "var(--coral)");
  assert.equal(Math.round(readColor(seeThrough("var(--coral)", 40, book), book)!.a * 100), 40);
  assert.equal(seeThrough("#ff0000", 25, book), "rgb(255 0 0 / 0.25)");
  assert.equal(seeThrough("rgb(0 0 0 / 0.2)", 100, book), "rgb(0 0 0)");
});

test("glass is written as plain CSS and read back out of it, whatever stands beside it", () => {
  for (const g of [GLASS, { frost: 0, angle: 45, light: 80, edge: 0, depth: 2 }, { frost: 30, angle: 180, light: 10, edge: 60, depth: 24 }]) {
    const css = writeGlass(g);
    for (const v of [css.shadows.join(", "), css.behind.join(" ")]) assert.ok(isStyleValue(v), v);
    const shadows = [{ value: "0 4px 8px red" }, ...css.shadows.map((value) => ({ value }))];
    const got = glassIn(shadows, css.behind.map((value) => ({ value })), book)!;
    assert.deepEqual(got.glass, g);
    assert.equal(got.shadow, 1);
    assert.deepEqual(withGlass(shadows, 1, null), [{ value: "0 4px 8px red" }]);
  }
  assert.equal(glassIn([{ value: "0 1px 2px red" }], [{ value: "blur(4px)" }, { value: "saturate(180%)" }], book), null);
});

test("noise and texture are a value a design can hold, read back as they were set, and go out in the code whole", () => {
  for (const g of [NOISE, TEXTURE, { ...NOISE, kind: "two" as const, color: "#ff8800", size: 3.5 }, { ...NOISE, kind: "many" as const, density: 100 }]) {
    const v = writeGrain(g);
    assert.ok(isStyleValue(v), v.slice(0, 200));
    assert.ok(isGrain(v));
    assert.deepEqual(readGrain(v), g);
    assert.ok(v.length < 2600, String(v.length));
    const n = { ...oneRoot(readHtml("<div>Hi</div>"))!, style: { "background-image": `${v}, linear-gradient(red, blue)`, "background-color": "white" } };
    assert.deepEqual(oneRoot(readHtml(writeHtml(n)))!.style, n.style);
    const doc = { id: "d", name: "Card", frames: cleanFrames([{ id: "frame1", name: "Card", root: n }]), notes: [], tokens: [], assets: {} } as unknown as DesignDoc;
    assert.deepEqual(doc.frames[0]!.root.style, n.style);
    for (const kind of ["react", "html", "tailwind"] as const) assert.ok(codeOf(n, kind, { doc }).includes(v.slice(5, -2)), kind);
    assert.ok(threadMessage(doc, ["frame1"], { note: "", pictures: 0 }).includes("data-grain"), "a thread gets it too: it is no picture to be looked at");
  }
  assert.equal(readGrain("url(data:image/png;base64,AA==)"), null);
});

test("a fade is read however black was written", () => {
  for (const to of ["none", "to top", "to right"]) assert.equal(readFade(fadeCss(to) ?? undefined), to);
  assert.equal(readFade("linear-gradient(to top, black 0%, transparent 100%)"), "to top");
  assert.equal(readFade("url(asset:abc)"), null);
});

test("a style is its shadow and what goes with it by name, and is worn when all of it is on", () => {
  const t = (name: string, value: string, kind: DesignToken["kind"], file?: string): DesignToken => ({ name, value, kind, ...(file ? { file } : {}) });
  const all = stylesIn([t("--lift", "0 1px 2px red", "shadow"), t("--lift-behind", "blur(4px)", "other"), t("--haze-filter", "blur(2px)", "other"), t("--shadow-md", "0 1px 2px red", "shadow", "app.css"), t("--x-filter", "4px", "other")]);
  assert.deepEqual(all.map((s) => [s.name, Object.keys(s.parts)]), [["--lift", ["box-shadow", "backdrop-filter"]], ["--haze", ["filter"]]]);
  assert.equal(styleWorn({ "box-shadow": "var(--lift)", "backdrop-filter": "var(--lift-behind)" }, all)?.name, "--lift");
  assert.equal(styleWorn({ "box-shadow": "var(--lift)" }, all), null);
  assert.equal(styleWorn({ filter: "var(--haze-filter)" }, all)?.name, "--haze");
  assert.equal(styleWorn({}, all), null);
  assert.equal(freshStyle({ tokens: [t("--effect-filter", "blur(1px)", "other")] }), "--effect-2");
});

test("a moving fill that is turned off is kept in the design and leaves nothing in the code", () => {
  const fx = { kind: "glow" as const, color: "#ff0000", amount: 50, scale: 50, speed: 40 };
  const n = { ...oneRoot(readHtml("<div>Hi</div>"))!, style: { color: "red" } };
  const clean = (off?: boolean) => cleanFrames([{ id: "frame1", name: "Card", root: { ...n, fx: { ...fx, ...(off ? { off } : {}) } } }])[0]!.root;
  assert.equal(clean(true).fx?.off, true);
  assert.ok(!("off" in clean().fx!));
  const doc = { id: "d", name: "Card", frames: [], notes: [], tokens: [], assets: {} } as unknown as DesignDoc;
  for (const kind of ["react", "html", "tailwind"] as const) {
    const plain = codeOf(n, kind, { doc });
    assert.equal(codeOf(clean(true), kind, { doc }), plain, kind);
    assert.notEqual(codeOf(clean(), kind, { doc }), plain, kind);
  }
});

test("noise over a gradient border leaves it a border", () => {
  const line: StackItem[] = [
    { value: "linear-gradient(#ffffff, #ffffff)", more: { origin: "padding-box", clip: "padding-box" } },
    { value: "linear-gradient(135deg, #ff0000 0%, #0000ff 100%)", more: { origin: "border-box" } },
  ];
  assert.equal(lineAt(line), 1);
  const noisy = laidOver(line, [{ value: writeGrain(NOISE) }]);
  assert.equal(lineAt(noisy), 2, "still the line round the box");
  assert.deepEqual(fillsOf(noisy).map((f) => isGrain(f.item.value)), [true, false]);
  assert.deepEqual(laidOver([{ value: "#ffffff" }], [{ value: "#000000" }]), [{ value: "#000000" }, { value: "#ffffff" }], "no line: laid as it is");
});
