import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { transformSync } from "esbuild";
import { compile } from "tailwindcss";
import { makeStarter, SHAPES, STARTERS } from "../src/client/design/starters.js";
import { codeOf, tailwindOf, threadMessage, tidyStyle, type CodeKind } from "../src/design-code.js";
import { oneRoot, readHtml, walk, type DesignDoc, type DesignToken, type DNode } from "../src/design-model.js";
import { insert, setFlags, setStyle } from "../src/design-ops.js";
import { addVariant, instanceOf, makePart, markSlot, setPartProps, setPartValue, syncParts } from "../src/design-parts.js";

const KINDS: CodeKind[] = ["react", "html", "tailwind"];
const TOKENS: DesignToken[] = [
  { name: "--coral", value: "#f06a3c", kind: "color", file: "src/app.css" },
  { name: "--ink", value: "var(--deep)", kind: "color", file: "src/app.css" },
  { name: "--deep", value: "#123", kind: "color" },
  { name: "--unused", value: "#999", kind: "color" },
];
const node = (html: string): DNode => oneRoot(readHtml(html))!;
const out = (html: string, kind: CodeKind, name = "Card", tokens: DesignToken[] = []) => codeOf(node(html), kind, { name, doc: { tokens } });
/** The TSX file of an export, without what comes beside it. */
const file = (code: string) => code.split(/\n\/\* |\n\/\/ design-fx\.ts/)[0]!;
const parses = (code: string) => transformSync(file(code), { loader: "tsx", jsx: "preserve" }).code;
const CARD = `<div data-name="Card" style="display: flex; flex-direction: column; gap: 4px; width: 300px; padding: 18px; background: #fbf7f0; color: var(--ink)">
  <h3 style="font-size: 20px">Sunrise <b>paddle</b></h3>
  <button data-name="Slot" style="border: 1px solid #ddd" data-hover="background: #eee">6:30</button><button data-name="Slot" style="border: 1px solid #ddd" data-hover="background: #eee">8:00</button>
  <button data-name="Book" data-motion='{"enter":"rise","hover":"lift","press":"sink","ms":180}' style="background-color: var(--coral)" data-disabled="opacity: 0.5">Book</button>
</div>`;

test("React: a component with a class for each thing, and its CSS", () => {
  const code = out(CARD, "react", "Booking card");
  assert.match(code, /^\/\/ BookingCard\.tsx\nimport "\.\/BookingCard\.css";\n\nexport function BookingCard\(\) \{/);
  assert.match(code, /<div className="booking-card">/);
  assert.match(code, /<h3 className="booking-card-title">Sunrise <b>paddle<\/b><\/h3>/);
  assert.equal(code.match(/className="booking-card-slot"/g)!.length, 2, "what looks the same shares a class");
  assert.equal(code.match(/\.booking-card-slot \{/g)!.length, 1);
  assert.match(code, /\/\* BookingCard\.css \*\//);
  assert.match(code, /\.booking-card-slot:hover \{\n {2}background: #eee;\n\}/);
  assert.match(code, /\.booking-card-book:disabled \{\n {2}opacity: 0\.5;/);
  assert.match(code, /@keyframes booking-card-rise \{\n {2}from \{/);
  assert.match(code, /prefers-reduced-motion/);
  assert.ok(!/style=|data-|canvas|design-fx/.test(code), code);
  parses(code);
});

test("HTML: a page that stands alone", () => {
  const code = out(CARD, "html", "Card & more", TOKENS);
  assert.match(code, /^<!doctype html>/);
  assert.match(code, /<title>Card &amp; more<\/title>/);
  assert.match(code, /--coral: #f06a3c;/);
  assert.match(code, /--deep: #123;/, "what a token is made of comes too");
  assert.ok(!code.includes("--unused"));
  assert.match(code, /box-sizing: border-box/);
  assert.ok(!/<script/.test(code), "nothing runs that needn't");
});

test("Tailwind: a step where a value is on the scale, the value itself otherwise", () => {
  const is = (style: Record<string, string>) => tailwindOf(style).join(" ");
  assert.equal(is({ display: "flex", "flex-direction": "column", gap: "12px", padding: "8px 12px" }), "flex flex-col gap-3 px-3 py-2");
  assert.equal(is({ padding: "18px", "margin-top": "-4px", width: "13px", height: "100%" }), "p-4.5 -mt-1 w-[13px] h-full");
  assert.equal(is({ width: "40px", height: "40px", "border-radius": "999px" }), "size-10 rounded-full");
  assert.equal(is({ "font-size": "14px", "line-height": "20px", "font-weight": "600" }), "text-sm font-semibold");
  assert.equal(is({ "font-size": "14px" }), "text-[14px]", "a size alone doesn't bring a line height along");
  assert.equal(is({ "font-size": "13px", "line-height": "20px" }), "text-[13px]/5");
  assert.equal(is({ color: "var(--ink)", "background-color": "#ffffff" }), "text-[color:var(--ink)] bg-white");
  assert.equal(is({ border: "1px solid #dddddd" }), "border border-[#dddddd]");
  assert.equal(is({ "border-radius": "10px", opacity: "0.5" }), "rounded-[10px] opacity-50");
  assert.equal(is({ background: "linear-gradient(90deg, red 10%, blue)" }), "[background:linear-gradient(90deg,red_10%,blue)]");
  assert.equal(is({ "background-image": "url('a_b c.png')" }), "[background-image:url('a_b%20c.png')]");
  assert.equal(is({ "grid-area": "side_bar" }), "[grid-area:side\\_bar]");
  assert.equal(is({ width: "calc(100% - 8px)" }), "w-[calc(100%_-_8px)]");
  const code = out(CARD, "tailwind", "Card", TOKENS);
  assert.match(code, /hover:bg-\[#eee\]/);
  assert.match(code, /disabled:opacity-50/);
  assert.match(code, /bg-\[var\(--coral\)\]/);
  assert.match(code, /animate-\[design-rise_180ms/);
  assert.match(code, /@keyframes design-rise/);
  parses(code);
});

const home = dirname(createRequire(import.meta.url).resolve("tailwindcss/package.json"));
/** The classes Tailwind itself makes nothing of. */
async function unknown(classes: string[]): Promise<string[]> {
  const loadStylesheet = async (id: string, base: string) => ({ path: id, base, content: readFileSync(join(home, id === "tailwindcss" ? "index.css" : id), "utf8") });
  const known = (await compile('@import "tailwindcss";', { base: home, loadStylesheet })).build([]);
  const bad: string[] = [];
  for (const c of new Set(classes)) if ((await compile('@import "tailwindcss";', { base: home, loadStylesheet })).build([c]) === known) bad.push(c);
  return bad;
}
const classesIn = (code: string) => [...file(code).matchAll(/className=(?:"([^"]*)"|\{("(?:[^"\\]|\\.)*")\})/g)].flatMap((m) => (m[1] ?? (JSON.parse(m[2]!) as string)).split(" "));
test("every class written is one Tailwind knows", async () => {
  const styles: Record<string, string>[] = [];
  const add = (k: string, ...v: string[]) => v.forEach((x) => styles.push({ [k]: x }));
  for (const k of ["padding", "margin", "gap", "top", "width", "height", "min-width", "min-height", "max-width", "max-height", "flex-basis", "inset", "border-radius", "border-top-left-radius", "border-width", "border-left-width", "letter-spacing", "line-height", "font-size"]) add(k, "0", "1px", "2px", "7px", "7.5px", "16px", "24px", "1.5rem", "3em", "var(--x)", "calc(1px + 2%)", "inherit", ...(/padding|gap|radius|spacing|border|line|font/.test(k) ? [] : ["50%", "100%"]), ...(/margin|top|^(min-)?(width|height)|basis|inset/.test(k) ? ["auto"] : []), ...(/margin|top|spacing/.test(k) ? ["-3px", "-8px"] : []));
  for (const k of ["width", "height", "min-width", "min-height", "max-width", "max-height"]) add(k, "100vh", "100vw", "100dvh", "fit-content", "min-content", "max-content");
  add("max-width", "none"); add("padding", "1px 2px 3px 4px", "1px 2px 3px"); add("gap", "1px 2px");
  for (const k of ["color", "background-color", "border-color", "border-top-color"]) add(k, "#fff", "#1234", "rgb(1 2 3 / 0.4)", "rgba(1, 2, 3, .4)", "transparent", "currentColor", "var(--x)", "color-mix(in srgb, red 20%, transparent)", "red");
  add("display", "flex", "none", "inline-grid", "list-item"); add("position", "absolute", "sticky"); add("overflow", "hidden", "auto"); add("overflow-x", "scroll");
  add("font-weight", "450", "600", "bold", "var(--x)"); add("line-height", "1.5", "1.25", "20px", "normal"); add("box-shadow", "0 1px 2px rgba(0, 0, 0, .1), inset 0 0 0 1px #fff", "none", "var(--x)");
  add("grid-template-columns", "repeat(3, minmax(0, 1fr))", "1fr auto", "[a] 1fr [b]"); add("grid-column", "span 2", "1 / -1", "1 / 3"); add("grid-row", "2");
  add("flex", "1", "none", "auto", "2 1 0%", "1 1 200px"); add("flex-grow", "1", "2"); add("flex-shrink", "0"); add("aspect-ratio", "1", "16 / 9"); add("opacity", "0", ".5", "0.123", "1"); add("z-index", "3", "-1", "auto"); add("order", "2", "-1");
  add("transform", "rotate(3deg) translate(1px, 2px)"); add("filter", "blur(3px)"); add("font-family", "'A B', sans-serif"); add("background", "red", "url(a.png) center / cover no-repeat", "var(--x)", "none"); add("cursor", "pointer", "nwse-resize"); add("border", "2px dashed red", "1.5px solid", "0", "none"); add("--x", "1px"); add("-webkit-line-clamp", "2"); add("text-decoration", "underline dotted red", "none");
  const tokens: DesignToken[] = [{ name: "--x", value: "red", kind: "color" }];
  const all = styles.flatMap((s) => [...tailwindOf(s, true, tokens), ...tailwindOf(s, false, tokens).map((c) => `hover:${c}`)]);
  for (const s of [...STARTERS, ...SHAPES]) all.push(...classesIn(codeOf({ ...makeStarter(s), from: undefined }, "tailwind", { doc: { tokens: [] } })));
  assert.ok(all.every((c) => c && !/\s/.test(c)));
  assert.deepEqual(await unknown(all), []);
});

test("awkward words and attributes are still what they were", () => {
  const html = `<form data-name='1st "form" / Büro'>
  <label for="a" tabindex="-1" class="mine">{name} &lt;b&gt; AT&amp;T &amp;amp; "it's"</label> <i>a</i>&nbsp;<b>b </b>
  <input id="a" value="x" disabled maxlength="3" placeholder='say "hi" &amp; it&#39;s' autocomplete="off"><input type="checkbox" checked value="1"><textarea rows="2">one
two {x}</textarea>
  <select><option>a</option><option selected value="b">B</option></select><img src="data:image/gif;base64,AA==" alt="">
  <svg viewBox="0 0 2 2" stroke-width="2" xmlns:xlink="x" x.y="1"><path d="M0 0" fill-rule="evenodd"/></svg><p style="white-space: pre">a
  b <b>c</b></p><p>*/ --&gt; \u2028 \\n \${x}</p></form>`;
  const react = out(html, "react", 'My "card" */ 2');
  parses(react);
  assert.match(react, /export function MyCard2\(\)/);
  assert.match(react, /htmlFor="a"/);
  assert.match(react, /tabIndex=\{-1\}/);
  assert.match(react, /maxLength=\{3\}/);
  assert.match(react, /defaultValue="x"/);
  assert.match(react, /type="checkbox" defaultChecked value="1"/);
  assert.match(react, /<select defaultValue="b">/);
  assert.match(react, /defaultValue=\{"one\\ntwo \{x\}"\}/);
  assert.match(react, /strokeWidth="2"/);
  assert.match(react, /fillRule="evenodd"/);
  assert.ok(!/x\.y/.test(react));
  assert.match(react, /placeholder=\{"say \\"hi\\" & it's"\}/);
  assert.ok(react.includes(`>{${JSON.stringify('{name} <b> AT&T &amp; "it\'s"')}}</label>`), react);
  assert.match(react, /<\/i>(\s*)(&nbsp;|\{"\\u00a0"\})/);
  parses(out(html, "tailwind"));
  const page = out(html, "html");
  assert.match(page, /<label class="mine" for="a" tabindex="-1">\{name\} &lt;b&gt; AT&amp;T &amp;amp; "it's"<\/label> <i>a<\/i>&nbsp;<b>b <\/b>/, "a line of words stays on its line");
  assert.match(page, />a\n {2}b <b>c<\/b><\/p>/);
});

test("the words come out the same however they are written", () => {
  const html = `<div style="display: block"><p>Hello <b>big</b> <i>wide</i> world, this line is long enough that it is broken over several lines <a href="#">when it is written</a> </p><p>  </p><span> a</span><span>b </span></div>`;
  const n = node(html);
  const words = (() => { const l: string[] = []; walk(n, (x) => void (x.tag === "#text" && l.push(x.text!))); return l.join(""); })();
  // The page: tags gone, line breaks between blocks gone.
  const page = codeOf(n, "html", { doc: { tokens: [] } }).split("<body>")[1]!.replace(/\n\s*/g, "").replace(/<[^>]+>/g, "");
  assert.equal(page, words);
  // React: drawn for real, with a stand-in for createElement.
  const code = transformSync(file(codeOf(n, "react", { name: "Words", doc: { tokens: [] } })).replace(/^import .*$/gm, ""), { loader: "tsx", jsx: "transform", jsxFactory: "h", format: "cjs" }).code;
  const m = { exports: {} as Record<string, () => string> };
  new Function("h", "module", "exports", code)((_t: string, _p: unknown, ...k: string[]) => k.join(""), m, m.exports);
  assert.equal(m.exports.Words!(), words);
});

test("any words and attributes at all come through React unchanged", () => {
  let seed = 11;
  const r = () => (seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647;
  const one = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
  const some = () => Array.from({ length: 1 + Math.floor(r() * 6) }, () => one(["{", "}", "<", ">", "&", "&amp;", '"', "'", "`", "\\", "\\n", "\n", "\r\n", "\t", " ", "  ", "\u00a0", "\u2028", "a", "word", "$", "/", "*/", "//", "é", "😀"])).join("");
  let id = 0;
  const make = (depth: number): DNode => {
    const base = { id: `n${String(++id).padStart(4, "0")}`, attrs: {} as Record<string, string>, style: {} as Record<string, string> };
    if (!depth || r() < 0.4) return { ...base, tag: "#text", text: some(), children: [] };
    return { ...base, tag: one(["div", "span", "b", "p", "button"]), ...(r() < 0.3 ? { name: some() } : {}), attrs: r() < 0.5 ? { title: some() } : {}, style: r() < 0.3 ? { "white-space": "pre-wrap", color: "red" } : {}, children: Array.from({ length: Math.floor(r() * 4) }, () => make(depth - 1)) };
  };
  for (let i = 0; i < 400; i++) {
    const n: DNode = { ...make(0), tag: "div", text: undefined, children: [make(3), make(2)] };
    const words: string[] = [];
    walk(n, (x) => void (x.tag === "#text" ? words.push(x.text!) : x.attrs.title !== undefined && words.push(`[${x.attrs.title}]`)));
    for (const kind of ["react", "tailwind"] as const) {
      const code = transformSync(file(codeOf(n, kind, { name: "Words", doc: { tokens: [] } })).replace(/^import .*$/gm, ""), { loader: "tsx", jsx: "transform", jsxFactory: "h", format: "cjs" }).code;
      const m = { exports: {} as Record<string, () => string> };
      new Function("h", "module", "exports", code)((_t: string, p: { title?: string } | null, ...k: string[]) => (p?.title === undefined ? "" : `[${p.title}]`) + k.join(""), m, m.exports);
      assert.equal(m.exports.Words!(), words.join(""), `${kind}, tree ${i}`);
    }
    codeOf(n, "html", { doc: { tokens: [] } });
  }
});

test("the project's components and affectUI's are brought in, not drawn", () => {
  const html = `<div><button data-component='{"name":"Button","from":"project","file":"src/components/ui/button.tsx"}' type="button" style="flex: 1; background: red">Save</button>
<button data-component='{"name":"Button","from":"project","file":"apps/web/src/other/button.tsx"}'>Other</button>
<div data-component='{"name":"Card.Header","from":"project","file":"src/card/index.tsx"}'><b>Hi</b></div>
<div data-component='{"name":"Chart","from":"project","file":"src/chart.tsx"}'><div><i>1</i><i>2</i></div><div><i>3</i></div></div></div>`;
  const code = out(html, "react", "Save bar");
  assert.match(code, /import \{ Button \} from "@\/components\/ui\/button";/);
  assert.match(code, /import \{ Button as Button2 \} from "@\/other\/button";/);
  assert.match(code, /import \{ Card \} from "@\/card";/);
  assert.match(code, /<Button className="save-bar-button">Save<\/Button>/);
  assert.match(code, /<Button2>Other<\/Button2>/);
  assert.match(code, /<Card\.Header>/);
  assert.match(code, /<Chart>\{\/\* 1 · 2 · 3 \*\/\}<\/Chart>/);
  assert.match(code, /\.save-bar-button \{\n {2}flex: 1;\n\}/, "only where it stands: how it looks is its own");
  parses(code);
  assert.match(out('<button data-component=\'{"name":"Button","from":"project","file":"src/button.tsx"}\'>Go</button>', "react", "Button"), /export function ButtonExample\(\)/);
  assert.ok(!/import/.test(out(html, "html")), "a page that stands alone draws them");

  for (const s of STARTERS.filter((x) => x.component)) {
    const n = makeStarter(s);
    const own = codeOf(n, "react", { doc: { tokens: [] } });
    assert.ok(own.includes(`from "@/components/ui/${s.component!.slug}-clean"`), own);
    assert.match(own, /\/\/ npx shadcn@latest add /);
    parses(own);
  }
  const button = makeStarter(STARTERS.find((s) => s.component?.slug === "button")!);
  const doc: DesignDoc = { id: "d1abc", name: "D", frames: [{ id: "frame1", name: "F", x: 0, y: 0, w: null, h: null, root: button }], tokens: [], notes: [], uses: [], rev: 1, by: "", createdAt: 0, updatedAt: 0 };
  assert.ok(!codeOf(button, "react", { doc }).includes("className"), "as it came, it is only itself");
  assert.match(codeOf(setStyle(doc, [button.id], { "background-color": "#ff0000" }).frames[0]!.root, "react", { doc }), /background-color: #ff0000;/, "what was changed on it is said");
});

test("effects bring their script, only when there is one", () => {
  const fx = `<div data-fx='{"kind":"water","color":"#3a9698","amount":50,"scale":50,"speed":40}' style="height: 90px"><p>Hi</p></div>`;
  const react = out(fx, "react", "Hero");
  assert.match(react, /data-fx='\{"kind":"water"/);
  assert.match(react, /import\("\.\/design-fx"\)/);
  assert.match(react, /\/\/ design-fx\.ts\n\/\/ @ts-nocheck/);
  parses(react);
  transformSync(react.split("// design-fx.ts")[1]!, { loader: "ts" });
  assert.match(out(fx, "tailwind", "Hero"), /design-fx/);
  const page = out(fx, "html", "Hero");
  assert.match(page, /__designFx\.start\(document\.body\)/);
  transformSync(/<script>([\s\S]*)<\/script>/.exec(page)![1]!, { loader: "js" });
  const d = setFlags({ id: "d1abc", name: "D", frames: [{ id: "frame1", name: "F", x: 0, y: 0, w: null, h: null, root: node(`<div><p>x</p><div data-d="fxbox" data-name="Off" data-fx='{"kind":"grain","color":"red","amount":5,"scale":5,"speed":5}'></div></div>`) }], tokens: [], notes: [], uses: [], rev: 1, by: "", createdAt: 0, updatedAt: 0 }, [], {});
  const off = d.frames[0]!.root.children[1]!;
  assert.ok(!codeOf(setFlags(d, [off.id], { hidden: true }).frames[0]!.root, "react", { doc: d }).includes("design-fx"), "one that is hidden needs none");
});

test("pictures: in the page itself, or a file beside the app", () => {
  const n = node('<div style="background: url(asset:pic1)"><img src="asset:pic1" alt="Boat"></div>');
  const assets = { pic1: "data:image/png;base64,AAAA" };
  assert.equal(codeOf(n, "html", { doc: { tokens: [] }, assets }).match(/data:image\/png;base64,AAAA/g)!.length, 2);
  assert.match(codeOf(n, "react", { doc: { tokens: [] }, assets }), /src="\/pictures\/pic1\.png"/);
  assert.ok(!KINDS.some((k) => codeOf(n, k, { doc: { tokens: [] } }).includes("asset:")));
});

test("four sides said one by one are one line, unless something else speaks of them", () => {
  assert.deepEqual(tidyStyle({ "padding-top": "1px", color: "red", "padding-right": "2px", "padding-bottom": "1px", "padding-left": "2px" }), { padding: "1px 2px", color: "red" });
  assert.deepEqual(tidyStyle({ "padding-top": "1px", "padding-left": "2px" }), { "padding-top": "1px", "padding-left": "2px" });
  assert.deepEqual(tidyStyle({ "border-width": "1px", "border-style": "solid", "border-color": "red" }), { border: "1px solid red" });
  const over = { "border-width": "1px", "border-style": "solid", "border-color": "red", "border-top-color": "blue" };
  assert.deepEqual(tidyStyle(over), over);
});

const design = (o: Partial<DesignDoc> = {}): DesignDoc => ({ id: "d1abc", name: "Booking card", frames: [{ id: "frame1", name: "Default", x: 0, y: 0, w: 300, h: null, root: node(CARD) }, { id: "frame2", name: "Sold out", x: 400, y: 0, w: 300, h: null, root: node(CARD.replace(">Book<", ">Join the waitlist<").replace("18px", "20px")) }], tokens: TOKENS, notes: [], uses: [], rev: 1, by: "", createdAt: 0, updatedAt: 0, ...o });
test("the message to a thread says it once, and all of it", () => {
  const m = threadMessage(design(), ["frame1", "frame2"], { note: " On the booking page ", pictures: 2 });
  assert.match(m, /^On the booking page\n\nBuild BookingCard/);
  assert.match(m, /Default and Sold out/);
  assert.match(m, /<!-- Sold out, 300 wide -->/);
  assert.equal(m.match(/^\.booking-card-book \{/gm)!.length, 1, "what both frames share is written once");
  assert.equal(m.match(/#f06a3c/g), null, "a token the project has is only named");
  assert.match(m, /--ink, --coral from src\/app\.css|--coral, --ink from src\/app\.css/);
  assert.match(m, /--deep \(#123\)/);
  assert.match(m, /compare it with the attached pictures/);
  assert.ok(!/__designFx|npx shadcn|asset:|data-d=|\u2014/.test(m), m);
  assert.ok(m.length < 3200, `${m.length} characters`);
  assert.match(threadMessage(design(), ["frame1"], { note: "", pictures: 1 }), /^Build BookingCard[\s\S]*compare it with the attached picture and/);
  assert.ok(!/attached/.test(threadMessage(design(), ["frame1"], { note: "", pictures: 0 })));
  assert.equal(threadMessage(design(), ["gone"], { note: "Hi", pictures: 0 }), "Hi");
  const one = threadMessage(design({ name: "" }), [design().frames[0]!.root.id, "frame1"], { note: "", pictures: 1 });
  assert.match(one, /Build Card /);
});

test("the message brings what the design needs and nothing else", () => {
  const fx = design({ frames: [{ id: "frame1", name: "Hero", x: 0, y: 0, w: 390, h: 844, root: node(`<div data-fx='{"kind":"glow","color":"red","amount":5,"scale":5,"speed":5}'><button data-component='{"name":"Button","from":"affectui","slug":"button"}'>Go</button><b data-component='{"name":"Tag","from":"project","file":"src/ui/tag.tsx"}' style="color: red">New</b><img src="asset:pic1" alt=""><img src="data:image/png;base64,${"A".repeat(5000)}" alt=""><p>\`\`\`</p></div>`) }] });
  const m = threadMessage(fx, ["frame1"], { note: "x", pictures: 1 });
  assert.match(m, /Build Hero from the design "Booking card"\. Match/);
  assert.match(m, /Hero, 390 × 844/);
  assert.match(m, /`npx shadcn@latest add [^`]*button-clean[^`]*`/);
  assert.match(m, /<Tag> is src\/ui\/tag\.tsx/);
  assert.match(m, /\.hero-tag \{ color: red; \}/, "how the project's own was drawn is said, to see what differs");
  assert.match(m, /asset:… stands for a picture/);
  assert.ok(!m.includes("AAAAAA"), "a picture's bytes are not words");
  assert.match(m, /````html/, "a fence longer than any in it");
  assert.match(m, /__designFx/);
});

test("the message carries every fill, shadow and filter that is on, and none that is off", () => {
  const box = node(`<div data-name="Tile" data-off='{"background":[{"at":1,"value":"linear-gradient(#0a0,#0b0)"}],"box-shadow":[{"at":0,"value":"0 9px 9px #0c0"}]}' style="background: linear-gradient(90deg, var(--coral), transparent), radial-gradient(#fff, #eee), #fbf7f0; box-shadow: 0 1px 2px #0003, inset 0 0 0 1px var(--ink); filter: blur(2px) saturate(1.2); backdrop-filter: blur(8px); text-shadow: 0 1px 0 #fff, 0 2px 4px #0004; -webkit-text-stroke-width: 1px; outline: 2px solid #345; outline-offset: 3px">Hi</div>`);
  const m = threadMessage(design({ frames: [{ id: "frame1", name: "Tile", x: 0, y: 0, w: 300, h: null, root: box }] }), ["frame1"], { note: "", pictures: 0 });
  for (const want of ["linear-gradient(90deg, var(--coral), transparent)", "radial-gradient(#fff, #eee)", "#fbf7f0", "0 1px 2px #0003", "inset 0 0 0 1px var(--ink)", "blur(2px) saturate(1.2)", "backdrop-filter: blur(8px)", "0 2px 4px #0004", "-webkit-text-stroke-width: 1px", "outline-offset: 3px"]) assert.ok(m.includes(want), want);
  assert.ok(!/#0a0|#0b0|#0c0|data-off/.test(m), m);
  assert.match(m, /Tokens, by name: [^\n]*--coral/);
});

test("the message says which component an element is one of, its settings, and how its other looks are drawn", () => {
  const button = (id: string, color: string, words: string, more: Partial<DNode>): DNode => ({ ...node(`<button data-name="Button" style="background: ${color}">${words}</button>`), id, ...more });
  const main = button("nmain", "#111111", "Go", { main: { props: [{ id: "psize", name: "Size", kind: "choice", value: "Small", options: ["Small", "Large"] }, { id: "plabel", name: "Label", kind: "text", value: "Go", on: ["x"] }, { id: "picon", name: "Icon", kind: "toggle", value: true }] } });
  const large = button("nlarge", "#222222", "Go", { main: { of: "nmain", is: { psize: "Large" } } });
  const board: DNode = { ...node(`<div data-name="Page" style="padding: 20px"></div>`), children: [button("n1", "#222222", "Book a spot", { instance: { main: "nlarge", values: { plabel: "Book a spot", picon: false } } }), button("n2", "#111111", "Go", { instance: { main: "nmain" } })] };
  const parts: DNode = { ...node(`<div data-name="Parts"></div>`), children: [main, large] };
  const f = (id: string, root: DNode) => ({ id, name: id, x: 0, y: 0, w: 300, h: null, root });
  const doc = design({ frames: [f("Page", board), f("Parts", parts)] });
  const m = threadMessage(doc, ["Page"], { note: "", pictures: 0 });
  assert.match(m, /data-is='Button, Size Large, Label "Book a spot", Icon off'/);
  assert.match(m, /data-is="Button, the component"/);
  assert.match(m, /<!-- Button, the component -->/);
  assert.match(m, /<!-- Button, Size Large -->/);
  assert.match(m, /Button \(Size: Small or Large, Small unless said; Label: words, "Go" unless said; Icon: on or off, on unless said\)/);
  assert.equal(m.match(/#222222/g)!.length, 1, "a look two elements share is written once");
  const both = threadMessage(doc, ["Page", "Parts"], { note: "", pictures: 0 });
  assert.ok(!both.includes("<!-- Button, Size Large -->"), "one that is sent already isn't sent again");
  const plain = threadMessage(design(), ["frame1"], { note: "", pictures: 0 });
  assert.ok(!/data-is|Made as components/.test(plain));
});

test("any starter, any odd tree, in every kind", () => {
  for (const s of [...STARTERS, ...SHAPES]) for (const k of KINDS) {
    const c = codeOf(makeStarter(s), k, { name: s.label, doc: { tokens: TOKENS } });
    assert.ok(!/undefined|\[object|NaN/.test(file(c)), `${s.id} ${k}: ${c}`);
    if (k !== "html") parses(c);
  }
  const text: DNode = { id: "t1abc", tag: "#text", text: "just {words}", attrs: {}, style: {}, children: [] };
  for (const k of KINDS) assert.match(codeOf(text, k, { doc: { tokens: [] } }), /just \{words\}/);
  parses(codeOf(text, "react", { doc: { tokens: [] } }));
  for (const name of ["", "123", "日本語", "class", "default", "a".repeat(300), "<script>", "*/"]) for (const k of KINDS) {
    const c = codeOf(node("<p style='color: red'>x</p>"), k, { name, doc: { tokens: [] } });
    if (k === "html") assert.ok(!c.includes("<title><"));
    else parses(c);
  }
});

test("a huge design is written in a moment", () => {
  const root = node(`<div>${Array.from({ length: 900 }, (_, i) => `<div data-name="Row ${i}" style="display: flex; gap: ${i % 9}px"><span style="color: #555">Seat ${i}</span><button style="border: 0" data-hover="background: red">Go</button></div>`).join("")}</div>`);
  for (const k of KINDS) {
    const from = performance.now();
    codeOf(root, k, { doc: { tokens: TOKENS } });
    assert.ok(performance.now() - from < 1500, `${k}: ${Math.round(performance.now() - from)} ms`);
  }
});

/** A page of real instances, each made as a person makes one: a Button with a size, words and an icon, and a Card with a slot. */
function withParts() {
  const f = (id: string, x: number, html: string) => ({ id, name: id, x, y: 0, w: 360, h: null, root: node(html) });
  let doc = design({
    name: "Booking",
    tokens: [{ name: "--brand", value: "#f06a3c", kind: "color", file: "src/app.css" }, { name: "--pad", value: "12px", kind: "size" }],
    frames: [
      f("Parts", 0, `<div data-d="partsroot" style="display: flex"><button data-d="btnbtnbt" data-name="Button" style="padding: var(--pad); background: var(--brand)" data-hover="background: #111"><img data-d="iconicon" data-name="Icon" src="asset:aaaaaaaa" style="width: 16px"><span data-d="labellab" data-name="Label">Go</span></button><div data-d="cardcard" data-name="Card" style="padding: var(--pad)"><h3 data-d="titletit" data-name="Title">Title</h3><div data-d="bodybody" data-name="Body" style="display: flex"></div></div></div>`),
      f("Page", 900, `<div data-d="pageroot" data-name="Page" style="display: flex; gap: 20px"></div>`),
    ],
  });
  const edit = (fn: (d: DesignDoc) => DesignDoc) => void (doc = syncParts(doc, fn(doc)));
  const find = (ok: (n: DNode) => boolean) => {
    let hit: DNode | undefined;
    for (const x of doc.frames) walk(x.root, (n) => void (ok(n) && (hit ??= n)));
    return hit!;
  };
  const put = (main: string, into: string) => {
    const one = instanceOf(doc, main)!;
    edit((d) => insert(d, into, [one]));
    return one.id;
  };
  const inside = (id: string, part: string) => {
    let hit = "";
    walk(find((n) => n.id === id), (n) => void (n.part === part && (hit ||= n.id)));
    return hit;
  };
  edit((d) => makePart(d, "btnbtnbt").doc);
  edit((d) => makePart(d, "cardcard").doc);
  edit((d) => markSlot(d, "bodybody", "Body"));
  edit((d) => setPartProps(d, "btnbtnbt", [{ id: "psize111", name: "Size", kind: "choice", value: "Small", options: ["Small"] }, { id: "plabel11", name: "Label", kind: "text", value: "Go", on: ["labellab"] }, { id: "picon111", name: "Icon", kind: "toggle", value: true, on: ["iconicon"] }]));
  let large = "";
  edit((d) => ((m) => ((large = m.id!), m.doc))(addVariant(d, "btnbtnbt", { psize111: "Large" })));
  edit((d) => setStyle(d, [large], { "font-size": "20px" }));
  const big = put("btnbtnbt", "pageroot");
  for (const [k, v] of [["psize111", "Large"], ["plabel11", "Book a spot"], ["picon111", false]] as const) edit((d) => setPartValue(d, big, k, v));
  const card = put("cardcard", "pageroot");
  put("btnbtnbt", inside(card, "bodybody"));
  edit((d) => setStyle(d, [inside(card, "titletit")], { color: "var(--brand)" }));
  return { doc, big, card, page: find((n) => n.id === "pageroot") };
}

test("real components to a thread: settings, looks, what is in a slot and what was changed on one", () => {
  const { doc, big, card } = withParts();
  const m = threadMessage(doc, ["Page"], { note: "", pictures: 0 });
  assert.match(m, /data-is='Button, Size Large, Label "Book a spot", Icon off'>\s*<span[^>]*>Book a spot<\/span>\s*<\/button>/, "a setting is no change of its own, and an icon that is off isn't there");
  assert.match(m, /data-is="Card, changed here">[\s\S]*?<button[^>]*data-is="Button">\s*<img[\s\S]*?Go<\/span>/, "with what is in its slot");
  for (const look of ["Button, the component", "Button, Size Large", "Card, the component"]) assert.equal(m.split(`<!-- ${look} -->`).length, 2, look);
  assert.match(m, /Button \(Size: Small or Large, Small unless said; Label: words, "Go" unless said; Icon: on or off, on unless said\)/);
  assert.match(m, /Card \(Body: a slot, for whatever is put in it\)/);
  assert.match(m, /Tokens, by name: .*--pad \(12px\).*--brand from src\/app\.css|Tokens, by name: .*--brand from src\/app\.css.*--pad \(12px\)/);
  assert.ok(!m.includes("#f06a3c"), "a token the project has goes by its name alone");
  const two = threadMessage(doc, [big, card], { note: "", pictures: 2 });
  assert.match(two, /^Build Button and Card from the design "Booking"\. These are 2 parts of it, each a thing of its own\. Match it/);
  assert.match(two, /compare it with the attached pictures/);
});

test("real components copied: as they stand, tokens by name, with the value of one the project doesn't have", async () => {
  const { doc, page } = withParts();
  for (const kind of ["react", "tailwind"] as const) {
    const code = codeOf(page, kind, { name: "Page", doc });
    assert.doesNotThrow(() => parses(code));
    assert.match(code, /<span[^>]*>Book a spot<\/span>/);
    assert.equal(code.match(/<img/g)!.length, 1, "the icon turned off isn't there, the one in the slot is");
    assert.match(code, /:root \{\n {2}--pad: 12px;\n\}/);
    assert.ok(!/#f06a3c|data-is|data-d/.test(code));
    assert.match(code, kind === "react" ? /color: var\(--brand\)/ : /text-\[color:var\(--brand\)\]/);
  }
});
