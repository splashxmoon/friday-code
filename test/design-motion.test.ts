import assert from "node:assert/strict";
import { test } from "node:test";
import { codeOf, threadMessage } from "../src/design-code.js";
import { cleanFrames, oneRoot, readHtml, stateCss, writeHtml, type DesignDoc, type DNode } from "../src/design-model.js";
import { animsOf, cleanEase, cleanMotion, IN_VIEW_JS, moveCss, partOfMotion, pointsOf, springCss, springFor, springMs, springOf } from "../src/design-motion.js";
import { sameNode, setMotion } from "../src/design-ops.js";

const root = (html: string) => oneRoot(readHtml(html))!;
const board = (n: DNode) => stateCss(n, (x) => `#${x.id}`, { force: true, important: true });
const doc = (n: DNode): DesignDoc => ({ id: "d1", name: "Card", frames: cleanFrames([{ id: "frame1", name: "Card", w: 300, h: 200, x: 0, y: 0, root: n }]), notes: [], tokens: [], assets: {} }) as unknown as DesignDoc;

test("motion as it always was reads, plays and is kept the same", () => {
  const was = { enter: "rise", hover: "lift", press: "sink", ms: 240, delay: 80 };
  assert.deepEqual(cleanMotion(was), was);
  const css = board({ ...root(`<div>Hi</div>`), motion: cleanMotion(was) });
  assert.match(css, /transition: all 240ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\);/);
  assert.match(css, /animation: design-rise 240ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\) 80ms both;/);
  assert.match(css, /@keyframes design-rise \{ from \{ opacity: 0; translate: 0 16px; \} \}/);
  assert.match(css, /:hover.* \{ translate: 0 -3px !important; \}/);
  assert.equal(cleanMotion({ ms: 300 }), undefined, "a time and nothing that moves is no motion");
  assert.equal(cleanMotion({ enter: "nope", hover: {}, press: { scale: 1 }, ms: 300 }), undefined);
});

test("a move of its own: only what moves is kept, and one that is a ready-made one goes by its name", () => {
  assert.deepEqual(cleanMotion({ enter: { opacity: 0, y: 16 }, ms: 240 }), { enter: "rise", ms: 240 });
  assert.deepEqual(cleanMotion({ enter: { kind: "rise", ms: 400, ease: "Ease-Out" }, ms: 240 }), { enter: { opacity: 0, y: 16, ms: 400, ease: "ease-out" }, ms: 240 });
  assert.deepEqual(cleanMotion({ enter: { opacity: 3, x: "-50%", y: "junk", scale: 1, rotate: 0, blur: -4, bad: 1 } }), { enter: { opacity: 1, x: "-50%" }, ms: 240 });
  assert.deepEqual(cleanMotion({ enter: { y: 9, delay: 0 }, view: true, each: 60, ms: 240 }), { enter: { y: 9 }, view: true, each: 60, ms: 240 });
  assert.deepEqual(cleanMotion({ hover: "lift", view: true, each: 60, ms: 240 }), { hover: "lift", ms: 240 }, "nothing to wait for");
  assert.deepEqual(cleanMotion({ loop: { scale: 1.05, ms: 900, ease: "ease-in-out", back: true } }), { loop: "pulse", ms: 240 });
  for (const m of [{ enter: { y: 9, ms: 300 }, loop: { rotate: 360, times: 2, ms: 800 }, each: 40, view: true, ms: 200 }, { hover: { scale: 1.1, ease: "spring(200, 12)" }, ms: 200 }]) {
    const kept = cleanMotion(m)!;
    assert.deepEqual(cleanMotion(kept), kept, "cleaned twice is cleaned once");
    const n = { ...root("<div>Hi</div>"), motion: kept };
    assert.deepEqual(root(writeHtml(n, { marks: true })).motion, kept, "and it is written and read the same");
  }
});

test("a pace is one CSS has, or a spring", () => {
  assert.equal(cleanEase("cubic-bezier(.3,1.6,  2,1)"), "cubic-bezier(0.3, 1.6, 1, 1)");
  assert.equal(cleanEase("steps(4, end)"), "steps(4, end)");
  assert.equal(cleanEase("linear(0, 0.5 20%, 1)"), "linear(0, 0.5 20%, 1)");
  for (const bad of ["", "cubic-bezier(1,2,3)", "linear(1)", "url(x)", "ease; color: red", "cubic-bezier(0,0,0,a)", 4]) assert.equal(cleanEase(bad), undefined, String(bad));
  assert.equal(cleanEase("spring(180 12)"), "spring(180, 12)");
  assert.deepEqual(pointsOf("linear(0, 0.4, 0.8 80%, 1)")!.map((p) => p.at), [0, 0.4, 0.8, 1]);
  for (const [k, c] of [[180, 12], [100, 10], [300, 40], [170, 26], [400, 8]] as const) {
    const css = springCss(k, c);
    const back = springOf(css, springMs(k, c))!;
    assert.ok(Math.abs(back.stiffness - k) / k < 0.06 && Math.abs(back.damping - c) / c < 0.06, `${k}/${c} came back as ${JSON.stringify(back)}`);
    assert.ok(css.length < 900, `${css.length} long`);
    const slower = springFor(k, c, springMs(k, c) * 2);
    assert.ok(Math.abs(springMs(slower.stiffness, slower.damping) - springMs(k, c) * 2) < springMs(k, c) * 0.02);
    assert.equal(springCss(slower.stiffness, slower.damping).split(",").length, css.split(",").length, "it swings as it did");
  }
  assert.ok(Math.max(...pointsOf(springCss(180, 8))!.map((p) => p.v)) > 1.2, "it goes past");
  assert.equal(springOf("linear(0, 0.2, 0.9, 0.3, 0.1, 1)", 400), null);
});

test("a move goes on top of where the element is already", () => {
  assert.deepEqual(moveCss({ x: 4, y: "50%", scale: 1.1, rotate: 10, blur: 2 }, { translate: "-50% 10px", scale: "2", rotate: "45deg", filter: "grayscale(1)" }), { translate: "calc(-50% + 4px) calc(10px + 50%)", scale: "2.2", rotate: "55deg", filter: "grayscale(1) blur(2px)" });
  assert.deepEqual(moveCss({ y: -3 }, { translate: "none", filter: "none" }), { translate: "0 -3px" });
});

test("what repeats starts once it has come in", () => {
  const [enter, loop] = animsOf(cleanMotion({ enter: "fade", loop: "pulse", ms: 300, delay: 100 }), {});
  assert.match(enter!.how, /^300ms .* 100ms both$/);
  assert.equal(loop!.how, "900ms ease-in-out 400ms infinite alternate");
  assert.equal(animsOf(cleanMotion({ loop: { y: 5, ms: 500, back: true, times: 3 } }), {})[0]!.how.replace(/cubic.*?\)/, "E"), "500ms E 6 alternate");
  assert.equal(partOfMotion(cleanMotion({ enter: { y: 4, delay: 50 }, ms: 300, delay: 100 }), "enter")!.delay, 50);
});

const LIST = `<ul data-motion='{"enter":"rise","each":60,"view":true,"ms":300}'><li>A</li><li>B</li><li data-hidden="">X</li><li>C</li></ul>`;
test("one after another: each child has its turn, on the board and in all three kinds of code", () => {
  const n = root(LIST);
  const css = board(n);
  assert.doesNotMatch(css, new RegExp(`#${n.id} \\{ animation`), "not the list itself");
  assert.deepEqual([...css.matchAll(/animation: design-rise 300ms cubic-bezier\([^)]*\)(?: (\d+)ms)? both/g)].map((m) => m[1] ?? "0"), ["0", "60", "120"]);
  const react = codeOf(n, "react", { name: "List", doc: doc(n) });
  assert.match(react, /\.list > \* \{\n  animation: list-rise 300ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\) both;/);
  assert.match(react, /\.list > :nth-child\(3\) \{\n  animation-delay: 120ms;/);
  assert.match(react, /"use client";/);
  assert.match(react, /data-in-view="each"/);
  assert.match(react, /prefers-reduced-motion: reduce\) \{\n  \.list > \* \{/);
  const tail = codeOf(n, "tailwind", { name: "List", doc: doc(n) });
  assert.match(tail, /animate-\[design-rise_300ms_cubic-bezier\(0\.2,0\.8,0\.2,1\)_120ms_both\] motion-reduce:animate-none/);
  const html = codeOf(n, "html", { name: "List", doc: doc(n) });
  assert.ok(html.includes(IN_VIEW_JS));
  assert.match(threadMessage(doc(n), ["frame1"], { note: "", pictures: 0 }), /data-in-view marks what/);
  assert.doesNotThrow(() => new Function(IN_VIEW_JS), "it is plain JavaScript");
});

test("children that don't come in alike each have a rule, and one with its own way in keeps it", () => {
  const n = root(`<div data-motion='{"enter":"fade","each":50,"ms":200}'><b data-motion='{"loop":"pulse","ms":200}'>A</b><i data-motion='{"enter":"pop","ms":500}'>B</i><u style="translate: 4px 0">C</u></div>`);
  const css = codeOf(n, "react", { name: "Row", doc: doc(n) });
  assert.match(css, /\.row > :nth-child\(1\) \{\n  animation: row-fade 200ms [^;]* both, row-pulse 900ms ease-in-out 200ms infinite alternate;/);
  assert.match(css, /animation: row-pop 500ms/);
  assert.doesNotMatch(css, /nth-child\(2\)/);
  assert.match(css, /nth-child\(3\) \{\n  animation: row-fade 200ms [^;]* 100ms both;/);
});

test("the pointer's move has its own time, and what repeats doesn't hide it", () => {
  const n = root(`<button data-motion='{"hover":{"y":-6,"ms":400,"ease":"linear"},"press":{"scale":0.9,"ms":80},"loop":"float","ms":200}'>Go</button>`);
  const css = board(n);
  assert.match(css, /transition: all 400ms linear;/);
  assert.match(css, /:active.* \{ scale: 0\.9 !important; transition-duration: 80ms !important; transition-timing-function: cubic-bezier/);
  assert.doesNotMatch(css.match(/:hover[^}]*/)![0], /transition/);
  const react = codeOf(n, "react", { name: "Go", doc: doc(n) });
  assert.match(react, /\.go:hover \{\n  translate: 0 -6px !important;\n\}/);
  assert.match(react, /\.go:active \{\n  scale: 0\.9;\n  transition-duration: 80ms;/);
  assert.match(codeOf(n, "tailwind", { name: "Go", doc: doc(n) }), /hover:[^ ]+! /);
  const said = root(`<button style="transition: color 1s linear" data-hover="color: red" data-motion='{"hover":"lift","ms":200}'>Go</button>`);
  assert.doesNotMatch(board(said), /transition: all/, "its own way of changing is left alone");
  assert.match(codeOf(said, "react", { name: "Go", doc: doc(said) }), /prefers-reduced-motion[^}]*\.go \{\n    animation: none;/);
});

test("the same motion set again is no step, however it is written", () => {
  const n = root("<div>Hi</div>");
  const d = doc(n);
  const id = d.frames[0]!.root.id;
  const one = setMotion(d, [id], { enter: { y: 9 }, ms: 200 });
  assert.notEqual(one, d);
  assert.equal(setMotion(one, [id], { enter: { y: 9 }, ms: 200 }), one);
  assert.ok(!sameNode(one.frames[0]!.root, d.frames[0]!.root));
});
