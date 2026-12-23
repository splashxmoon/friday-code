import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after, type TestContext } from "node:test";
import type { Redis } from "ioredis";
import RedisMock from "ioredis-mock";
import type { Blobs } from "../src/blobs.js";
import { cleanFrames, findNode, MAX_NODES, readHtml, textOf, writeHtml, type DesignAsk, type DesignCard, type DesignDoc, type DesignFrame, type DNode } from "../src/design-model.js";
import { applyAnswer, readAnswer } from "../src/design-answer.js";
import { designTool } from "../src/design-tool.js";
import { insert } from "../src/design-ops.js";
import { originOf } from "../src/design-pictures.js";
import { instanceOf, makePart } from "../src/design-parts.js";
import { askWords, cleanPicture, DESIGN_SYSTEM, designPrompt, designRoutes, Designs, pickComponents, pickTokens, scrubSvg, wholeOf, type DesignHost } from "../src/designs.js";

/**
 * Designs kept, asked about and reached from threads (designs.ts, design-tool.ts; Arun, 2026-12-22: "a design tab page kinda like
 * figma but you can design components and send it to sessions … go all out").
 */

let port = 47_310;
const redis = () => new (RedisMock as unknown as new (o: object) => Redis)({ port: port++ });
/** Where its pictures go: a folder in the app, a map here. */
const shelf = (kept = new Map<string, Buffer>()): Blobs & { kept: Map<string, Buffer> } => ({
  kind: "disk",
  kept,
  put: async (k, b) => void kept.set(k, b),
  get: async (k) => kept.get(k) ?? null,
  removeAll: async (p) => [...kept.keys()].forEach((k) => (k === p || k.startsWith(`${p}/`)) && kept.delete(k)),
});
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
// Something to keep this file running: Friday's own timers never do (a server does that), so on Node 22 a test waiting only on one ended early.
const awake = setInterval(() => {}, 1000);
after(() => clearInterval(awake));

async function until<T>(fn: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 4000): Promise<T> {
  for (const end = Date.now() + ms; ; await sleep(10)) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("waited too long");
  }
}
const node = (id: string, tag = "div", children: DNode[] = [], style: Record<string, string> = {}): DNode => ({ id, tag, attrs: {}, style, children });
const text = (id: string, t: string): DNode => ({ id, tag: "#text", attrs: {}, style: {}, text: t, children: [] });
const frame = (id: string, name: string, root: DNode, w: number | null = 320): DesignFrame => ({ id, name, x: 0, y: 0, w, h: null, root });
const card = () => frame("fcard", "Booking card", node("nroot", "div", [node("ntitle", "h3", [text("ttitle", "Lisbon to Porto")], { color: "var(--ink)" }), node("nbuy", "button", [text("tbuy", "Book seat")], { background: "var(--coral)", color: "#fff" })], { padding: "16px" }));
const TOKENS = [
  { name: "--coral", value: "#f06a3c", kind: "color" as const },
  { name: "--ink", value: "#1a1a1a", kind: "color" as const },
  { name: "--unused", value: "#123456", kind: "color" as const },
];
const PNG = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]).toString("base64")}`;
const askOf = (id: string, over: Partial<DesignAsk> = {}): DesignAsk => ({ id, text: "A sold out state", tool: "claude", status: "working", answer: "", at: Date.now(), ...over });

// ── Saving ──

test("a design is made, listed newest first with its cover, saved over the rev it came from, and gone when deleted", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ name: "  Booking \n card ", folder: "/work/ferry", frames: [card()], tokens: TOKENS }, "u1");
  assert.equal(a.name, "Booking card");
  assert.deepEqual([a.rev, a.by, a.folder], [1, "u1", "/work/ferry"]);
  await sleep(3);
  const b = await d.create({}, "u1");
  assert.equal(b.name, "Untitled");
  const list = await d.list();
  assert.deepEqual(list.map((c) => c.id), [b.id, a.id]);
  assert.deepEqual([list[1]!.frames, list[1]!.cover?.name, list[1]!.tokens.map((t) => t.name)], [1, "Booking card", ["--coral", "--ink"]], "only the tokens its cover uses come along");

  const saved = await d.save(a.id, 1, { ...a, name: "Ferry card", rev: 99, by: "someone", createdAt: 5, id: "dother" } as never);
  assert.ok(saved.ok);
  assert.deepEqual([saved.design.id, saved.design.rev, saved.design.by, saved.design.createdAt, saved.design.name], [a.id, 2, "u1", a.createdAt, "Ferry card"], "what is Friday's to say isn't the page's");
  assert.equal((await d.list())[0]!.id, a.id, "the last one changed is first");

  const late = await d.save(a.id, 1, { ...a, name: "Mine" });
  assert.deepEqual([late.ok, !late.ok && late.theirs?.name], [false, "Ferry card"], "theirs comes back, to put the two together");
  assert.equal((await d.get(a.id))!.name, "Ferry card");

  assert.equal(await d.remove(a.id), true);
  assert.equal(await d.remove(a.id), false);
  assert.deepEqual([await d.get(a.id), await d.rev(a.id), (await d.list()).length], [null, null, 1]);
  assert.deepEqual(await d.save(a.id, 2, a), { ok: false, theirs: null });
});

test("twenty saves at once from one rev: exactly one is written, and an agent's changes all land", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => d.save(a.id, 1, { ...a, name: `Try ${i}` })));
  assert.equal(all.filter((r) => r.ok).length, 1);
  assert.equal(await d.rev(a.id), 2);
  await Promise.all(Array.from({ length: 4 }, (_, i) => d.change(a.id, (now) => ({ ...now, notes: [...now.notes, { id: `cnote${i}`, frame: "fcard", x: 0, y: 0, by: "u1", text: `n${i}`, at: 1 }] }))));
  const now = (await d.get(a.id))!;
  assert.deepEqual([now.rev, now.notes.length], [6, 4]);
  assert.equal(await d.change("dgone1234", (x) => x), null);
});

test("too many elements or too many bytes are refused in words, with nothing of it saved or cut short", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  const many = frame("fmany", "Many", node("nmany", "div", Array.from({ length: MAX_NODES + 1 }, (_, i) => node(`n${i}xyz`))));
  await assert.rejects(d.save(a.id, 1, { ...a, frames: [many] }), /too big to save/);
  const words = "word ".repeat(3000);
  const big = Array.from({ length: 150 }, (_, i) => frame(`fbig${i}`, `Big ${i}`, node(`nbig${i}`, "div", [text(`ta${i}xx`, words), text(`tb${i}xx`, words), text(`tc${i}xx`, words)])));
  await assert.rejects(d.save(a.id, 1, { ...a, frames: big }), (e: { status?: number; message: string }) => e.status === 413 && /too big/.test(e.message));
  assert.equal(await d.rev(a.id), 1);
});

test("one workspace's designs are nobody else's", async () => {
  const r = redis();
  const [one, two] = [new Designs(r, "a:", shelf()), new Designs(r, "b:", shelf())];
  const a = await one.create({ name: "Secret" }, "u1");
  assert.deepEqual([await two.list(), await two.get(a.id), await two.rev(a.id), await two.remove(a.id)], [[], null, null, false]);
  await assert.rejects(two.addAsset(a.id, PNG), /isn't here any more/);
});

// ── Pictures ──

test("pictures: kept once, only what is really a picture, copied with a duplicate, and shown on the shelf's cover", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ name: "With a picture", frames: [card()] }, "u1");
  const id = await d.addAsset(a.id, PNG);
  assert.equal(await d.addAsset(a.id, PNG), id);
  const spare = await d.addAsset(a.id, PNG.replace("Bwc", "CAg"));
  assert.notEqual(spare, id);
  for (const bad of ["https://x.y/a.png", "data:text/html;base64,PGI+", `data:image/png;base64,${Buffer.from("<html>hello there</html>").toString("base64")}`, "data:image/bmp;base64,Qk0=", 7, null]) await assert.rejects(d.addAsset(a.id, bad), /isn't a picture/, String(bad));
  await assert.rejects(d.addAsset(a.id, `data:image/png;base64,${Buffer.alloc(3_100_000, 1).toString("base64")}`), (e: { status?: number }) => e.status === 413);
  const img: DNode = { ...node("nimg", "img"), attrs: { src: `asset:${id}` } };
  const saved = await d.save(a.id, 1, { ...a, frames: [frame("fimg", "Pic", img)] });
  assert.ok(saved.ok);
  assert.deepEqual((await d.list())[0]!.assets, { [id]: PNG });
  const copy = (await d.duplicate(a.id, "u2"))!;
  assert.deepEqual([copy.name, copy.by, copy.rev, copy.uses], ["With a picture copy", "u2", 1, []]);
  assert.deepEqual(await d.assets(copy.id), { [id]: PNG }, "only the ones it uses");
  assert.equal(await d.duplicate("dnothere1", "u2"), null);
});

test("an adjusted picture keeps the one it was made from beside it, through a duplicate and when room is made", async () => {
  const r = redis();
  const d = new Designs(r, "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  const from = await d.addAsset(a.id, PNG);
  const url = (look: string, n: number) => `data:image/png;from=${from};look=${look};base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(n, 3)]).toString("base64")}`;
  const made = await d.addAsset(a.id, url("e10.r1", 60));
  assert.deepEqual(originOf((await d.assets(a.id))[made]!), { from, look: "e10.r1" });
  assert.ok((await d.save(a.id, 1, { ...a, frames: [frame("fimg", "Pic", { ...node("nimg", "img"), attrs: { src: `asset:${made}` } })] })).ok);
  const copy = (await d.duplicate(a.id, "u2"))!;
  assert.deepEqual(Object.keys(await d.assets(copy.id)).sort(), [from, made].sort());
  // Sliders that went on: many made, one used. They go before anything else does, and what the used one was made from stays.
  const key = "w1:design-assets:" + a.id;
  const old = async (id: string) => void (await r.hset(key, id, ((await r.hget(key, id)) ?? "").replace(/^\d+/, String(Date.now() - 2 * 3_600_000))));
  await old(from);
  const spent: string[] = [];
  for (let i = 1; i <= 7; i++) spent.push(await d.addAsset(a.id, url(`e${i}`, 2_300_000 + i)));
  for (const id of spent) await old(id);
  await d.addAsset(a.id, url("e90", 2_300_000));
  const left = Object.keys(await d.assets(a.id));
  assert.ok(left.includes(from) && left.includes(made) && !left.includes(spent[0]!), left.join());
});

test("a tree's own pictures are kept beside the design, in its states and what is turned off too", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  const pic = (n: number) => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(2000, n)]).toString("base64")}`;
  const got = await d.adopt(a.id, { ...node("nbox", "div"), states: { hover: { "background-image": `url(${pic(1)})` } }, off: { background: [{ at: 0, value: `url(${pic(2)})` }] } });
  assert.match(got.states!.hover!["background-image"]!, /^url\(asset:a[0-9a-f]{20}\)$/);
  assert.match(got.off!.background![0]!.value, /^url\(asset:a[0-9a-f]{20}\)$/);
});

test("a design saved before a value was refused opens without it", async () => {
  const r = redis();
  const d = new Designs(r, "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  const raw = JSON.parse((await r.get("w1:design:" + a.id))!) as typeof a;
  raw.frames[0]!.root.states = { hover: { width: "calc(1px", color: "red" } };
  raw.tokens = [{ name: "--a", value: "calc(1px", kind: "space" }, { name: "--b", value: "red", kind: "color" }];
  await r.set("w1:design:" + a.id, JSON.stringify(raw));
  const now = (await d.get(a.id))!;
  assert.deepEqual([now.frames[0]!.root.states, now.tokens.map((t) => t.name)], [{ hover: { color: "red" } }, ["--b"]]);
  assert.ok((await d.save(a.id, a.rev, now)).ok);
});

test("a design full of pictures says so, and a picture on the board or just taken off it is never the one let go", async () => {
  const r = redis();
  const files = shelf();
  const d = new Designs(r, "w1:", files);
  const a = await d.create({ frames: [card()] }, "u1");
  const big = (n: number) => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(2_900_000, n)]).toString("base64")}`;
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) ids.push(await d.addAsset(a.id, big(i)));
  await assert.rejects(d.addAsset(a.id, big(9)), /as many pictures as it can/);
  // The first two were put on two hours ago; the first is still on the board.
  for (const id of ids.slice(0, 2)) await r.hset("w1:design-assets:" + a.id, id, ((await r.hget("w1:design-assets:" + a.id, id)) ?? "").replace(/^\d+/, String(Date.now() - 2 * 3_600_000)));
  assert.match((await r.hget("w1:design-assets:" + a.id, ids[0]!))!, /^\d+ \d+$/, "Redis holds its time and size, never the picture");
  assert.ok((await d.save(a.id, 1, { ...a, frames: [frame("fimg", "Pic", { ...node("nimg", "img"), attrs: { src: `asset:${ids[0]}` } })] })).ok);
  const fresh = await d.addAsset(a.id, big(9));
  assert.deepEqual(Object.keys(await d.assets(a.id)).sort(), [ids[0]!, ...ids.slice(2), fresh].sort());
  assert.equal(files.kept.size, 6, "and its file went with it");
  await d.remove(a.id);
  assert.equal(files.kept.size, 0);
});

test("an SVG keeps what draws and loses what runs or loads; one that can't be read is refused", () => {
  const svg = (inner: string, at = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"${at}>${inner}</svg>`;
  assert.equal(scrubSvg(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]>\r\n${svg('<path d="M0 0h8" fill="url(#g)"/>')}`), svg('<path d="M0 0h8" fill="url(#g)"/>'));
  assert.equal(scrubSvg(svg("<script>alert(1)</script><rect width='1'/>", ' onload="x()"')), svg('<rect width="1"/>'));
  assert.equal(scrubSvg(svg("<foreignObject><div><foreignObject></foreignObject></div></foreignObject><g/>")), svg("<g/>"));
  assert.equal(scrubSvg(svg('<a href="javascript:alert(1)"><use href="#a"/><image xlink:href="https://x.y/a.png"/></a>')), svg('<a><use href="#a"/><image/></a>'));
  assert.equal(scrubSvg(svg('<style>@import "https://x.y/a.css"; .a{fill:url(https://x.y/b)} .b{fill:url(#c)}</style>')), svg("<style> .a{fill:none} .b{fill:url(#c)}</style>"));
  assert.equal(scrubSvg(svg('<set attributeName="onclick" to="alert(1)"/><animate attributeName="opacity" to="1"/>')), svg('<animate attributeName="opacity" to="1"/>'));
  assert.equal(scrubSvg(svg("<svg:script>alert(1)</svg:script><SCRIPT>alert(2)</SCRIPT><!-- <script> --><g/>")), svg("<g/>"));
  assert.equal(scrubSvg(svg('<rect fill="&#117;rl(https://x.y/a)" style="fill:\\75rl(https://x.y/b)"/><style>a{b:u&#x72;l(//x.y);c:image-set("https://x.y/c" 1x)}</style>')), svg('<rect fill="none" style="fill:75rl(https://x.y/b)"/><style>a{b:none;c:none}</style>'));
  for (const bad of ["<svg><g", "<svg><g></g>", "no picture", "<svg onload=alert(1)></svg>", "<svg><!-- </svg>"]) assert.equal(scrubSvg(bad), null, bad);
  const plain = cleanPicture(`data:image/svg+xml,${encodeURIComponent(svg("<script>x</script><g/>"))}`);
  assert.equal(Buffer.from(plain.split(",")[1]!, "base64").toString(), svg("<g/>"));
  assert.match(cleanPicture(`data:image/svg+xml;charset=utf-8;base64,${Buffer.from(svg("<g/>")).toString("base64")}`), /^data:image\/svg\+xml;base64,/);
});

// ── Asking ──

test("an ask runs to its end with nobody looking, is kept with its answer, and one is drawn at a time", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  let write: (s: string) => void = () => {};
  let finish: () => void = () => {};
  const heard: string[] = [];
  const ask = askOf("qone1");
  assert.equal(await d.begin(a.id, ask), true);
  const run = d.run(a.id, ask, (onText) => ((write = onText), new Promise((ok) => (finish = () => ok({ text: "<say>Done.</say><frame name=\"X\" w=\"1\"><b>x</b></frame>" })))), (p) => heard.push(p));
  write("<say>Do");
  assert.equal((await d.asks(a.id))[0]!.answer, "<say>Do", "a page that opens now sees it as far as it is");
  assert.equal(await d.begin(a.id, askOf("qtwo2")), false);
  assert.equal((await d.applied(a.id, "qone1").catch((e: Error) => e.message)) as unknown, "It is still being drawn.");
  finish();
  assert.equal((await run).status, "done");
  assert.deepEqual(heard, ["<say>Do"]);
  const [kept] = await d.asks(a.id);
  assert.deepEqual([kept!.status, kept!.answer], ["done", '<say>Done.</say><frame name="X" w="1"><b>x</b></frame>']);
  assert.ok(!("answer" in (await d.briefs(a.id))[0]!), "what is polled doesn't carry the answers");
  assert.deepEqual([await d.applied(a.id, "qone1"), await d.applied(a.id, "qone1"), await d.applied(a.id, "qnone")], [{ first: true }, { first: false }, null]);
  assert.equal((await d.asks(a.id))[0]!.applied, true);
  assert.equal(await d.begin(a.id, askOf("qtwo2")), true, "its turn was given back");
});

test("Stop is at once, tells the tool, and keeps what was written; nothing written after it counts", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  const ask = askOf("qone1");
  await d.begin(a.id, ask);
  let told = false;
  let write: (s: string) => void = () => {};
  const run = d.run(a.id, ask, (onText, signal) => ((write = onText), signal.addEventListener("abort", () => (told = true)), new Promise(() => {})));
  write("<say>Half");
  const said = await d.stop(a.id, "qone1");
  assert.equal(said!.status, "stopped");
  const end = await run;
  write(" more");
  assert.deepEqual([end.status, end.answer, end.error, told], ["stopped", "<say>Half", undefined, true]);
  assert.equal((await d.asks(a.id))[0]!.answer, "<say>Half");
  assert.equal((await d.stop(a.id, "qone1"))!.status, "stopped", "stopping one that ended says how it ended");
  assert.equal(await d.stop(a.id, "qnone"), null);
});

test("two servers: one can stop the other's ask, and neither takes it for cut off while it runs", async () => {
  const r = redis();
  const [here, there] = [new Designs(r, "w1:", shelf()), new Designs(r, "w1:", shelf())];
  const a = await here.create({ frames: [card()] }, "u1");
  const ask = askOf("qone1");
  await here.begin(a.id, ask);
  let write: (s: string) => void = () => {};
  const run = here.run(a.id, ask, (onText) => ((write = onText), new Promise(() => {})), undefined, { beatMs: 15 });
  write("so far");
  await until(async () => (await there.asks(a.id))[0]!.answer === "so far");
  assert.equal((await there.briefs(a.id))[0]!.status, "working");
  await there.stop(a.id, "qone1");
  assert.equal((await run).status, "stopped");
});

test("an ask Friday closed on is said as failed, by the closing itself and by the next start; a deleted design's is gone", async () => {
  const r = redis();
  const d = new Designs(r, "w1:", shelf());
  const a = await d.create({ frames: [card()] }, "u1");
  await d.begin(a.id, askOf("qone1"));
  const run = d.run(a.id, askOf("qone1"), () => new Promise(() => {}));
  await d.close();
  assert.deepEqual([(await run).status, (await run).error], ["failed", "It stopped when Friday closed. Ask again."]);
  // Killed outright: it says "working", and nothing says it is alive.
  await d.begin(a.id, askOf("qtwo2"));
  await r.del("w1:design-busy:" + a.id);
  const next = new Designs(r, "w1:", shelf());
  const two = (await next.asks(a.id)).find((x) => x.id === "qtwo2")!;
  assert.deepEqual([two.status, two.error], ["failed", "It stopped when Friday closed. Ask again."]);
  // Deleted while drawing.
  await d.begin(a.id, askOf("qthree3"));
  const gone = d.run(a.id, askOf("qthree3"), () => new Promise(() => {}));
  await d.remove(a.id);
  await gone;
  assert.deepEqual((await r.keys("w1:*")).filter((k) => k.includes(a.id)), [], "nothing of it is left behind");
});

test("the whole answer: the tool's last word, unless what it drew was in an earlier one", () => {
  assert.equal(wholeOf("<say>a</say><frame", "<say>a</say><frame name=x>1</frame>"), "<say>a</say><frame name=x>1</frame>");
  assert.equal(wholeOf("<say>a</say><frame>1</frame>", "I drew it."), "<say>a</say><frame>1</frame>");
  assert.equal(wholeOf("only pieces", " "), "only pieces");
});

// ── What the tool is told ──

const doc = (over: Partial<DesignDoc> = {}) => ({ frames: [card()], tokens: TOKENS, notes: [], ...over });
test("a small change costs little: the selected element, where it is, the tokens and components, and not the rest of the board", () => {
  const other = frame("fother", "Search bar", node("nsearch", "div", [text("tsearch", "x".repeat(9000))]));
  const p = designPrompt({ ask: { text: "Make it green", node: "nbuy", frame: "fcard" }, doc: doc({ frames: [card(), other] }), components: [{ name: "Button", file: "src/ui/button.tsx", group: "ui" }] });
  assert.ok(p.startsWith("Make it green\n"));
  assert.match(p, /Selected: ".*", in "Booking card" \(frame fcard, 320 x auto\), inside <div style="padding: ?16px;?">/);
  assert.match(p, /<button[^>]*data-d="nbuy"/);
  assert.doesNotMatch(p, /Lisbon|xxxx/);
  assert.match(p, /Other frames, not shown: "Search bar" \(frame fother, 320 x auto\)/);
  assert.match(p, /--coral: #f06a3c\n--ink: #1a1a1a\n--unused/, "the ones the design uses first");
  assert.match(p, /Button src\/ui\/button\.tsx/);
  assert.ok(p.length < 900, `${p.length}`);
  assert.ok(DESIGN_SYSTEM.length < 4200, `${DESIGN_SYSTEM.length}`);
});

test("a new state of what is selected brings its frame; a frame selected comes whole; nothing selected brings the board", () => {
  assert.match(designPrompt({ ask: { text: "A sold out state", node: "nbuy", frame: "fcard" }, doc: doc() }), /The whole of that frame, to work from:\n<div[^>]*data-d="nroot"/);
  assert.match(designPrompt({ ask: { text: "Tighter", frame: "fcard" }, doc: doc() }), /Selected: "Booking card" \(frame fcard[^\n]*\n<div[^>]*data-d="nroot"/);
  const long = frame("flong", "Everything", node("nlong", "div", [text("tlong", "y".repeat(40_000))]));
  const p = designPrompt({ ask: { text: "Something like the booking card, for hotels" }, doc: doc({ frames: [long, card()] }) });
  assert.match(p, /On the board:\n"Booking card"/);
  assert.match(p, /Other frames, not shown: "Everything"/);
  assert.match(designPrompt({ ask: { text: "A sign-in form" }, doc: doc({ frames: [] }) }), /The board is empty\./);
  assert.throws(() => designPrompt({ ask: { text: "Tighter", frame: "fall" }, doc: doc({ frames: [frame("fall", "All", node("nall", "div", Array.from({ length: 12 }, (_, i) => text(`t${i}abc`, "z".repeat(10_000)))))] }) }), /Select a smaller part/);
});

test("the form the tool is told to write is the form that is read", () => {
  // Every example in the prompt, as a tool would send it back.
  const example = (name: string) => new RegExp(`${name}='(\\{[^']+\\})'`).exec(DESIGN_SYSTEM)![0];
  const text = `<say>A sold out card.</say>
<edit node="nbuy"><button data-d="nbuy" style="background: var(--coral)" ${/data-hover="background[^"]*"/.exec(DESIGN_SYSTEM)![0]}>Book now</button></edit>
<frame name="Sold out" w="320"><div data-name="Card" ${example("data-motion")} ${example("data-fx")}><button ${example("data-component")}>Sold out</button></div></frame>`;
  const d: DesignDoc = { id: "dtest123", name: "Card", frames: [card()], tokens: TOKENS, notes: [], uses: [], rev: 1, by: "u1", createdAt: 1, updatedAt: 1 };
  const got = readAnswer(text, new Set(["nroot", "ntitle", "nbuy", "ttitle", "tbuy"]));
  assert.equal(got.say, "A sold out card.");
  const after = cleanFrames(applyAnswer(d, got, { askId: "qone1" }).doc.frames);
  assert.deepEqual(findNode(after[0]!.root, "nbuy")!.states?.hover, { background: "#d95a2e" });
  const made = after[1]!;
  assert.deepEqual([made.name, made.w, made.h, made.root.name], ["Sold out", 320, null, "Card"]);
  assert.deepEqual(made.root.motion, { enter: "rise", hover: "lift", press: "sink", ms: 240 });
  assert.deepEqual(made.root.fx, { kind: "water", color: "#0f6b78", color2: "#ffbf86", amount: 50, scale: 50, speed: 40 });
  assert.deepEqual(made.root.children[0]!.from, { name: "Button", from: "project", file: "src/ui/button.tsx" });
});

test("notes when they are spoken of, what was asked before, and a picture written into it left out", () => {
  const pic = frame("fpic", "Pic", { ...node("npic", "img"), attrs: { src: `data:image/png;base64,${"A".repeat(5000)}` } });
  const notes = [{ id: "c1abc", frame: "fpic", node: "npic", x: 0, y: 0, by: "u1", text: "Too\nbig", at: 1 }, { id: "c2abc", frame: "fpic", x: 0, y: 0, by: "u1", text: "old", at: 1, done: true }];
  const p = designPrompt({ ask: { text: "Do what the notes say", frame: "fpic" }, doc: doc({ frames: [pic], notes }), before: [{ text: "A picture", answer: "<say>Drew a boat.</say><frame></frame>" }] });
  assert.match(p, /- on npic: Too big/);
  assert.doesNotMatch(p, /AAAA|: old/);
  assert.match(p, /- "A picture": .*you said "Drew a boat\."/);
  assert.doesNotMatch(designPrompt({ ask: { text: "Bigger", frame: "fpic" }, doc: doc({ frames: [pic], notes }) }), /Notes left/);
});

test("eighty tokens with some of each kind, sixty components with the ones named first", () => {
  const greys = Array.from({ length: 200 }, (_, i) => ({ name: `--grey-${i}`, value: "#888", kind: "color" as const }));
  const picked = pickTokens([...greys, { name: "--radius", value: "8px", kind: "radius" }, { name: "--hero", value: `url(${"x".repeat(300)})`, kind: "other" }, ...TOKENS], [card()]);
  assert.equal(picked.length, 80);
  assert.deepEqual(picked.slice(0, 2).map((t) => t.name).sort(), ["--coral", "--ink"]);
  assert.ok(picked.some((t) => t.name === "--radius") && !picked.some((t) => t.name === "--hero"));
  const comps = Array.from({ length: 100 }, (_, i) => ({ name: `Thing${i}`, file: `src/${i}.tsx`, group: "x" }));
  const c = pickComponents(comps, "use the thing 99 here", []);
  assert.deepEqual([c.length, c.some((x) => x.name === "Thing99")], [60, true]);
});

test("why it couldn't draw, in words with what to do", () => {
  for (const [error, want, o] of [
    ["Claude Code isn't installed on this machine.", /isn't installed on this computer\. Install it from Settings › Coding tools/],
    ["Invalid API key · Please run /login", /isn't signed in on this computer\. Sign in/],
    ["You've hit your usage limit · resets 3pm", /is out of usage/],
    ["Your computer isn't connected right now. Open the Friday desktop app there, then try again.", /Your computer isn't connected right now/],
    ["That machine isn't connected right now.", /Your computer isn't connected right now/],
    ["Your machine didn't answer in time", /took too long/],
    ["code null", /took too long/, { late: true }],
    ["There's no folder at C:\\work\\ferry.", /Pick the project again/],
    ["getaddrinfo ENOTFOUND api.example.com", /couldn't reach its service/],
    ["prompt is too long: 210000 tokens > 200000 maximum", /Select a smaller part/],
    ["The model gpt-9 does not exist", /can't use that model/],
    ["Claude Code exited with code 1.", /stopped before it finished/],
    ["Something odd\nhappened", /couldn't finish: Something odd happened/],
  ] as [string, RegExp, object?][])
    assert.match(askWords("claude", error, o), want, error);
});

// ── The routes ──

/** The routes alone on a server, with a stand-in for the person's computer. */
async function serve(t: TestContext, host: DesignHost) {
  const designs = new Designs(redis(), "w1:", shelf());
  const server = http.createServer((req, res) => void designRoutes({ context: async (r) => (r.headers["x-out"] ? null : { me: { id: "u1", name: "Me" } as never, t: { designs } }), host: () => host, local: true }, req, res, new URL(req.url!, "http://x")).then((mine) => mine || (res.writeHead(418), res.end()), (e: Error) => (res.writeHead(500), res.end(e.message))));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => (await designs.close(), server.closeAllConnections(), await new Promise((ok) => server.close(ok))));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(url + p, { method, headers: { "Content-Type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as never as Record<string, never> };
  };
  return { designs, url, call };
}
const linesOf = async (r: Response) => (await r.text()).trim().split("\n").map((l) => JSON.parse(l) as { t: string; ask?: DesignAsk; text?: string });

test("the routes: make, read, save, a clash, copy, a picture, delete; plain words for what isn't there", async (t) => {
  const { call } = await serve(t, async () => ({}));
  assert.equal((await call("GET", "/api/design", undefined, { "x-out": "1" })).status, 401);
  assert.equal((await call("GET", "/api/designer")).status, 418, "not one of these");
  const made = await call("POST", "/api/design", { name: "Card", frames: [card()], tokens: TOKENS });
  assert.equal(made.status, 201);
  const d = made.body.design as DesignDoc;
  assert.equal((await call("GET", "/api/design")).body.designs[0]["id"], d.id);
  const pic = await call("POST", `/api/design/${d.id}/asset`, { data: PNG });
  assert.equal(pic.status, 201);
  const open = await call("GET", `/api/design/${d.id}`);
  assert.deepEqual([open.status, (open.body.design as DesignDoc).id, open.body.asks, open.body.assets], [200, d.id, [], { [pic.body.id as string]: PNG }]);
  const saved = await call("PUT", `/api/design/${d.id}`, { base: 1, design: { ...d, name: "Two" } });
  assert.deepEqual([saved.status, (saved.body.design as DesignDoc).rev], [200, 2]);
  const clash = await call("PUT", `/api/design/${d.id}`, { base: 1, design: d });
  assert.deepEqual([clash.status, (clash.body.design as DesignDoc).name, typeof clash.body.error], [409, "Two", "string"]);
  for (const bad of [{}, { base: 2 }, { base: "2", design: d }, { base: 2, design: { name: "x" } }]) assert.equal((await call("PUT", `/api/design/${d.id}`, bad)).status, 400, "never saved as an empty design");
  assert.deepEqual((await call("GET", `/api/design/${d.id}/rev`)).body, { rev: 2, asks: [], chats: [] });
  assert.equal(((await call("POST", `/api/design/${d.id}/duplicate`, {})).body.design as DesignDoc).name, "Two copy");
  assert.deepEqual((await call("DELETE", `/api/design/${d.id}`)).body, { ok: true });
  for (const [m, p] of [["GET", ""], ["PUT", ""], ["DELETE", ""], ["GET", "/rev"], ["POST", "/ask"], ["POST", "/duplicate"], ["POST", "/asset"]] as const) {
    const r = await call(m, `/api/design/${d.id}${p}`, m === "GET" || m === "DELETE" ? undefined : { base: 1, design: d, data: PNG });
    assert.deepEqual([r.status, r.body.error], [404, "This design isn't here any more."], `${m} ${p}`);
  }
  for (const p of ["/api/design/..%2f", "/api/design/x", `/api/design/${d.id}/nope`]) assert.equal((await call("GET", p)).status, 404, p);
});

test("a body bigger than a design may be is refused in words, not with a dropped line", async (t) => {
  const { call } = await serve(t, async () => ({}));
  const r = await call("POST", "/api/design", { name: "x".repeat(6_000_000) });
  assert.deepEqual([r.status, /too big to save/.test(r.body.error)], [413, true]);
});

test("asking over the wire: what is written comes in pieces, the project is read, and the right things reach the tool", async (t) => {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const { call, url } = await serve(t, async (method, params, _ms, o) => {
    calls.push({ method, params });
    if (method === "design.scan") return { scan: { tokens: [{ name: "--sea", value: "#0f6b78", kind: "color" }], components: [{ name: "Button", file: "src/ui/button.tsx", group: "ui" }, { name: "bad name", file: "x" }], framework: "Vue", tailwind: false } };
    o?.progress?.({ text: "<say>Here.</say>" });
    o?.progress?.({ text: '<frame name="Sold out" w="320"><p>Sold out</p></frame>' });
    return { text: '<say>Here.</say><frame name="Sold out" w="320"><p>Sold out</p></frame>' };
  });
  const d = (await call("POST", "/api/design", { name: "Card", folder: "/work/ferry", frames: [card()] })).body.design as DesignDoc;
  assert.deepEqual((await call("GET", `/api/design/scan?folder=${encodeURIComponent("/work/ferry")}`)).body, { tokens: [{ name: "--sea", value: "#0f6b78", kind: "color" }], components: [{ name: "Button", file: "src/ui/button.tsx", group: "ui" }], framework: "Vue", tailwind: false });
  const r = await fetch(`${url}/api/design/${d.id}/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "A sold out state", tool: "claude", model: "opus", frame: "fcard", node: "nbuy" }) });
  assert.match(r.headers.get("content-type")!, /ndjson/);
  const got = await linesOf(r);
  assert.deepEqual(got.map((l) => l.t), ["start", "text", "text", "done"]);
  assert.deepEqual([got[0]!.ask!.status, got[0]!.ask!.frame, got[0]!.ask!.node, got[0]!.ask!.model], ["working", "fcard", "nbuy", "opus"]);
  assert.equal(got[1]!.text! + got[2]!.text!, got[3]!.ask!.answer);
  assert.deepEqual(calls.map((c) => c.method), ["design.scan", "ask"], "the project was read a moment ago: not twice");
  const p = calls[1]!.params;
  assert.deepEqual([p.tool, p.model, p.cwd, p.lean, p.system === DESIGN_SYSTEM], ["claude", "opus", "/work/ferry", undefined, true]);
  assert.match(String(p.prompt), /--sea: #0f6b78[\s\S]*Button src\/ui\/button\.tsx/);
  const now = (await call("GET", `/api/design/${d.id}`)).body.design as DesignDoc;
  assert.deepEqual([now.rev, now.tokens.map((x) => x.name)], [2, ["--sea"]], "a token the tool may write is one the board can draw");
  assert.deepEqual((await call("POST", `/api/design/${d.id}/ask/${got[0]!.ask!.id}/applied`, {})).body, { ok: true, first: true });
  // And what can't be asked.
  for (const [body, want] of [[{ text: " ", tool: "claude" }, /Say what you want/], [{ text: "x", tool: "vim" }, /^Pick /], [{ text: "x", tool: "claude", model: "--dangerously" }, /Pick a model/]] as const) {
    const bad = await call("POST", `/api/design/${d.id}/ask`, body);
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, want);
  }
});

test("one at a time, stopped from the page, still there when the page left, and a failure in words", async (t) => {
  let end: (e?: Error) => void = () => {};
  let write: (s: string) => void = () => {};
  let aborted = 0;
  const { call, url } = await serve(t, (method, _p, _ms, o) => {
    if (method !== "ask") return Promise.reject(new Error("There's no folder at /gone."));
    write = (s) => o?.progress?.({ text: s });
    return new Promise((ok, no) => {
      end = (e) => (e ? no(e) : ok({ text: "<say>All done.</say>" }));
      o?.signal?.addEventListener("abort", () => aborted++);
    });
  });
  const d = (await call("POST", "/api/design", { folder: "/gone" })).body.design as DesignDoc;
  const ask = (signal?: AbortSignal) => fetch(`${url}/api/design/${d.id}/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "A form", tool: "codex" }), ...(signal ? { signal } : {}) });
  const asks = async () => (await call("GET", `/api/design/${d.id}`)).body.asks as unknown as DesignAsk[];
  const started = () => { end = () => {}; const was = end; return () => until(() => end !== was); };

  // The page goes away in the middle: it runs on and is kept, waiting to be put on.
  const page = new AbortController();
  let on = started();
  const r1 = await ask(page.signal);
  await on();
  const second = await call("POST", `/api/design/${d.id}/ask`, { text: "Another", tool: "codex" });
  assert.deepEqual([second.status, /drawn already/.test(second.body.error)], [409, true]);
  page.abort();
  await r1.text().catch(() => {});
  await sleep(20);
  write("<say>All");
  assert.deepEqual([(await asks())[0]!.status, (await asks())[0]!.answer, aborted], ["working", "<say>All", 0]);
  end();
  await until(async () => (await asks())[0]!.status === "done");
  assert.equal((await asks())[0]!.applied, undefined);

  on = started();
  const r2 = await ask();
  await on();
  const said = await call("DELETE", `/api/design/${d.id}/ask/${(await asks()).at(-1)!.id}`);
  assert.equal((said.body.ask as DesignAsk).status, "stopped");
  const cut = (await linesOf(r2)).at(-1)!;
  assert.deepEqual([cut.t, cut.ask!.status, aborted], ["failed", "stopped", 1]);

  on = started();
  const r3 = await ask();
  await on();
  end(new Error("Codex isn't installed on this machine."));
  const last = (await linesOf(r3)).at(-1)!;
  assert.deepEqual([last.t, last.ask!.status], ["failed", "failed"]);
  assert.match(last.ask!.error!, /^Codex isn't installed on this computer\. Install it/);
  assert.equal((await call("GET", "/api/design/scan?folder=%2Fgone")).body.error, "That folder isn't there any more. Pick the project again.");
  assert.equal((await call("GET", "/api/design/scan")).status, 400);
});

// ── The tool agents in threads use ──

test("design, for a thread's agent: lists, reads, adds and changes frames, in its own workspace only", async () => {
  const r = redis();
  const mine = new Designs(r, "a:", shelf());
  const other = await new Designs(r, "b:", shelf()).create({ name: "Theirs", frames: [card()] }, "u9");
  const tool = designTool({ designs: async (sid) => (sid === "s1" ? mine : null), by: "u1" });
  const go = (args: Record<string, unknown>, sid = "s1") => tool.call(sid, "main", args);
  assert.match((await go({ action: "list" })).output, /No designs yet/);
  assert.equal((await go({ action: "list" }, "s2")).isError, true);
  assert.equal((await go({ action: "read", design: other.id })).isError, true, "not another workspace's, even by its id");

  const first = await go({ action: "add_frame", name: "Booking card", w: 320, html: `<div class="card" style="padding:16px; color:var(--coral)"><button data-d="nstolen" style="color:#fff">Book</button><img src="${PNG.replace("Bwc", "Bwc".repeat(700))}"></div>` });
  assert.ok(!first.isError, first.output);
  assert.match(first.output, /a new design, "Booking card"/);
  assert.match(first.output, /every style has to be inline.*has no --coral/);
  const [c] = (await mine.list()) as DesignCard[];
  let d = (await mine.get(c!.id))!;
  assert.deepEqual([d.by, d.frames.length, d.frames[0]!.w, d.frames[0]!.h], ["u1", 1, 320, null]);
  assert.equal(findNode(d.frames[0]!.root, "nstolen"), null, "an id is the design's to give");
  assert.match(writeHtml(d.frames[0]!.root), /src="asset:a[0-9a-f]{20}"/, "a picture is kept beside the design, not in it");
  assert.equal(Object.keys(await mine.assets(d.id)).length, 1);

  await go({ action: "add_frame", design: "booking card", html: "<p style='margin:0'>Sold out</p>", name: "Sold out" });
  d = (await mine.get(d.id))!;
  assert.deepEqual(d.frames.map((f) => f.name), ["Booking card", "Sold out"]);
  assert.ok(d.frames[1]!.x >= 320, "beside the first, not on it");

  const read = await go({ action: "read", design: d.id, frame: "Sold out" });
  assert.match(read.output, /"Sold out" \(f\w+\)[\s\S]*data-d="/);
  assert.doesNotMatch(read.output, /Book</);
  const btn = d.frames[0]!.root.children[0]!;
  const changed = await go({ action: "update_frame", frame: d.frames[0]!.id, node: btn.id, html: '<button style="color:#000" data-hover="color:#333">Book now</button>', name: "Card", h: 200 });
  assert.ok(!changed.isError, changed.output);
  const f = (await mine.get(d.id))!.frames[0]!;
  assert.deepEqual([f.name, f.w, f.h, f.root.id, f.root.children[0]!.id, f.root.children[0]!.states?.hover], ["Card", 320, 200, d.frames[0]!.root.id, btn.id, { color: "#333" }]);
  for (const [args, want] of [
    [{ action: "update_frame", html: "<b>x</b>" }, /Say which frame/],
    [{ action: "update_frame", frame: "Nope", html: "<b>x</b>" }, /no frame "Nope".*"Card"/],
    [{ action: "update_frame", frame: "Card" }, /Nothing to change/],
    [{ action: "add_frame", html: " " }, /html is empty/],
    [{ action: "add_frame", design: "d12345678", html: "<b>x</b>" }, /isn't there any more/],
    [{ action: "read", node: "nnope" }, /no element nnope/],
    [{ action: "paint" }, /action is one of/],
  ] as const) {
    const bad = await go(args);
    assert.deepEqual([bad.isError, want.test(bad.output)], [true, true], `${JSON.stringify(args)}: ${bad.output}`);
  }
  assert.ok(JSON.stringify(tool.tool).length < 1100, `${JSON.stringify(tool.tool).length}`);
});

test("reading a big design gives what fits and says how to read the rest", async () => {
  const mine = new Designs(redis(), "a:", shelf());
  const long = (i: number) => frame(`flong${i}`, `Long ${i}`, node(`nlong${i}`, "section", [node(`npart${i}`, "div", [text(`tpart${i}`, "w".repeat(19_000)), text(`tparb${i}`, "w".repeat(9_000))]), node(`nrest${i}`, "div", [text(`trest${i}`, "v".repeat(15_000))])]));
  const d = await mine.create({ name: "Big", frames: [card(), long(1)] }, "u1");
  const tool = designTool({ designs: async () => mine, by: "u1" });
  const all = (await tool.call("s", "main", { action: "read" })).output;
  assert.match(all, /Lisbon to Porto[\s\S]*"Long 1".*not shown, \d+ characters\. Read it with frame/);
  const one = (await tool.call("s", "main", { action: "read", design: d.id, frame: "Long 1" })).output;
  assert.match(one, /Read a part of it with node:\nnlong1 <section>[\s\S]*npart1 <div>/);
  assert.match((await tool.call("s", "main", { action: "read", node: "nrest1" })).output, /vvvv/);
});

// ── In the app ──

test("in the app: saved and asked with a real coding tool's command, big saves let through, offered to threads", async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), "friday-designs-"));
  const env: Record<string, string> = { FRIDAY_STATE_DIR: path.join(home, "state"), FRIDAY_WORKTREES: path.join(home, "worktrees"), FRIDAY_NO_TELEMETRY: "1", FRIDAY_LOCAL_RUNNER: "1" };
  // A stand-in for Claude Code that writes down what it was asked, answers in two pieces, and for "slow" waits to be stopped.
  const js = path.join(home, "claude.mjs");
  await writeFile(
    js,
    `import { appendFileSync } from "node:fs";
let input = ""; process.stdin.on("data", (d) => (input += d)); process.stdin.on("end", async () => {
  appendFileSync(${JSON.stringify(path.join(home, "asked.txt"))}, JSON.stringify({ args: process.argv.slice(2), input, cwd: process.cwd() }) + "\\n");
  const say = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  const piece = (text) => say({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
  piece("<say>A sold out card.</say>");
  if ((input + process.argv.join(" ")).includes("slowly")) return setInterval(() => {}, 1000);
  piece('<frame name="Sold out" w="320"><p>Sold out</p></frame>');
  say({ type: "result", subtype: "success", is_error: false, result: '<say>A sold out card.</say><frame name="Sold out" w="320"><p>Sold out</p></frame>' });
});
process.on("SIGTERM", () => { appendFileSync(${JSON.stringify(path.join(home, "asked.txt"))}, '"ended"\\n'); process.exit(0); });
`,
  );
  // The script itself: Friday runs one with its own node on every system (adapters.ts launcher), where Windows starts no wrapper.
  await chmod(js, 0o755);
  env.FRIDAY_CLAUDE_BIN = js;
  const was = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  const { createApp } = await import("../src/app.js");
  const { localKV } = await import("../src/local/kv.js");
  const { NO_MODELS } = await import("../src/local/no-models.js");
  const kv = await localKV(home);
  const app = await createApp({ port: 0, redisUrl: "", prefix: "friday:", secret: "s", driverGraceMs: 15_000, llm: NO_MODELS, dataDir: path.join(home, "uploads"), local: { redis: kv.redis, sub: kv.sub, user: { id: "local", name: "Me" } }, teammatesHome: home });
  let closed = false;
  t.after(async () => {
    if (!closed) await app.close();
    await kv.close();
    for (const [k, v] of Object.entries(was)) v === undefined ? delete process.env[k] : (process.env[k] = v);
    // Windows holds a folder a moment after the program in it was ended; one left running would hold it past this, and fail here.
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const api = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(app.url + p, { method, headers: { "Content-Type": "application/json", "x-friday-local": "1" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, never> };
  };
  const project = path.join(home, "ferry");
  await mkdir(path.join(project, "src/ui"), { recursive: true });
  await writeFile(path.join(project, "theme.css"), ":root { --sea: #0f6b78; }");
  await writeFile(path.join(project, "src/ui/button.tsx"), "export function Button() { return <button/> }");
  const d = (await api("POST", "/api/design", { name: "Card", folder: project, frames: [card()] })).body.design as DesignDoc;
  assert.deepEqual(((await api("GET", `/api/design/scan?folder=${encodeURIComponent(project)}`)).body.components as unknown as { name: string }[]).map((c) => c.name), ["Button"]);
  assert.match((await api("GET", `/api/design/scan?folder=${encodeURIComponent("~")}`)).body.error, /Pick the project's own folder|isn't there any more/);

  const pic = (await api("POST", `/api/design/${d.id}/asset`, { data: PNG })).body.id as string;
  assert.equal(await readFile(path.join(home, "uploads", `design-${d.id}`, pic), "utf8"), PNG);
  assert.deepEqual((await api("GET", `/api/design/${d.id}`)).body.assets, { [pic]: PNG });

  // More than readJson's 256 KB: a design with a lot on it still saves.
  const lots = Array.from({ length: 60 }, (_, i) => frame(`flot${i}`, `F${i}`, node(`nlot${i}`, "div", [text(`tlot${i}`, "words ".repeat(1200))])));
  const big = await api("PUT", `/api/design/${d.id}`, { base: 1, design: { ...d, frames: [card(), ...lots] } });
  assert.equal(big.status, 200, JSON.stringify(big.body).slice(0, 200));
  assert.equal((await api("PUT", `/api/design/${d.id}`, { base: 2, design: d })).status, 200);

  const ask = (words: string) => fetch(`${app.url}/api/design/${d.id}/ask`, { method: "POST", headers: { "Content-Type": "application/json", "x-friday-local": "1" }, body: JSON.stringify({ text: words, tool: "claude", frame: "fcard" }) });
  const got = await linesOf(await ask("A sold out state"));
  assert.equal(got[0]!.t, "start");
  assert.equal(got.at(-1)!.t, "done", JSON.stringify(got.at(-1)));
  assert.equal(got.filter((l) => l.t === "text").map((l) => l.text).join(""), got.at(-1)!.ask!.answer);
  const asked = JSON.parse((await readFile(path.join(home, "asked.txt"), "utf8")).split("\n")[0]!) as { args: string[]; input: string; cwd: string };
  assert.ok(asked.cwd.endsWith("ferry"), asked.cwd);
  assert.ok(asked.args.includes("plan"), "it reads and changes nothing");
  assert.match(asked.input + asked.args.join(" "), /--sea: #0f6b78[\s\S]*Button src\/ui\/button\.tsx/);

  // Stop ends the tool itself, not only the wait for it.
  const slow = await ask("Do it slowly");
  const id = await until(async () => ((await api("GET", `/api/design/${d.id}`)).body.asks as unknown as DesignAsk[]).find((a) => a.status === "working" && a.answer)?.id);
  await api("DELETE", `/api/design/${d.id}/ask/${id}`);
  assert.equal((await linesOf(slow)).at(-1)!.ask!.status, "stopped");
  if (process.platform !== "win32") await until(async () => (await readFile(path.join(home, "asked.txt"), "utf8")).includes('"ended"'));

  // A thread's agent is offered the tool and reaches this workspace's designs with it.
  const sid = ((await api("POST", "/api/sessions", { title: "Build the card" })).body as unknown as { sessionId: string }).sessionId;
  const listing = await app.mesh.listingFor(sid, false);
  assert.ok(listing.tools.some((x) => x.name === "design"));
  const out = await app.mesh.call(sid, "main", "design", { action: "read", design: "Card" });
  assert.match(out.output, /Lisbon to Porto/);

  // Friday closing in the middle of one doesn't wait on it, and the next start says what became of it.
  const cut = await ask("Do another slowly");
  await until(async () => ((await api("GET", `/api/design/${d.id}`)).body.asks as unknown as DesignAsk[]).some((a) => a.status === "working" && a.answer));
  const from = Date.now();
  await app.close();
  closed = true;
  await cut.text().catch(() => {});
  assert.ok(Date.now() - from < 8000, `${Date.now() - from} ms to close`);
  const key = (await kv.redis.keys("*design-asks:*"))[0]!;
  const last = (await new Designs(kv.redis, key.slice(0, key.indexOf("design-asks:")), shelf()).asks(d.id)).at(-1)!;
  assert.deepEqual([last.status, last.answer, last.error], ["failed", "<say>A sold out card.</say>", "It stopped when Friday closed. Ask again."]);
});

test("what a design keeps is what the page sent, through html and back", () => {
  const f = card();
  const [root] = readHtml(writeHtml(f.root, { marks: true }), new Set(["nroot", "ntitle", "nbuy", "ttitle", "tbuy"]));
  assert.deepEqual(cleanFrames([{ ...f, root }])[0]!.root.children.map((c) => c.id), ["ntitle", "nbuy"]);
});

test("a thread's agent and a component: what it writes on an instance is that instance's own, and what it changes in the component is in all", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const tool = designTool({ designs: async () => d, by: "u1" });
  const call = (args: Record<string, unknown>) => tool.call("s1", "a", args);
  let made = await d.create({ name: "Shop", frames: [frame("fcomp", "Button", node("nbtnx", "button", [node("nword", "span", [text("tword", "Save")])], { color: "red" })), frame("fpage", "Page", node("npage", "div", []))] }, "u1");
  made = (await d.change(made.id, (now) => makePart(now, "nbtnx").doc))!;
  const [a, b] = [instanceOf(made, "nbtnx")!, instanceOf(made, "nbtnx")!];
  made = (await d.change(made.id, (now) => insert(now, "npage", [a, b])))!;
  const page = made.frames[1]!;
  // As an agent does it: it reads the frame, and writes it again with the words of one button changed and a colour given.
  const read = (await call({ action: "read", design: made.id, frame: page.name })).output;
  const html = read.slice(read.indexOf("<"));
  assert.ok(!/kept=|"over"/.test(html), "it isn't given what only Friday reads");
  const at = html.indexOf(">Save<", html.indexOf(b.id));
  const out = await call({ action: "update_frame", design: made.id, frame: page.name, html: `${html.slice(0, at)}>Buy<${html.slice(at + 6)}` });
  assert.ok(!(out as { isError?: boolean }).isError, out.output);
  let now = (await d.get(made.id))!;
  const [one, two] = [a.id, b.id].map((id) => () => findNode(now.frames[1]!.root, id)!);
  assert.deepEqual([textOf(one!()), textOf(two!())], ["Save", "Buy"]);
  assert.deepEqual([one!().instance, two!().instance], [{ main: "nbtnx" }, { main: "nbtnx", over: { nword: { text: "Buy" } } }]);
  // And then the component itself.
  await call({ action: "update_frame", design: made.id, node: "nbtnx", html: `<button data-d="nbtnx" style="color: blue"><span data-d="nword">Order</span></button>` });
  now = (await d.get(made.id))!;
  assert.deepEqual([textOf(one!()), textOf(two!()), one!().style.color, two!().style.color], ["Order", "Buy", "blue", "blue"]);
});

test("what a tool does on the way is told while it runs, to every window, and how long it took is kept once it is over", async () => {
  const d = new Designs(redis(), "w1:", shelf());
  const a = await d.create({ name: "Trips" }, "u1");
  const ask = askOf("qdoing1");
  assert.ok(await d.begin(a.id, ask));
  let finish = () => {};
  const run = d.run(a.id, ask, () => new Promise((ok) => (finish = () => ok({ text: "<say>Done.</say>" }))));
  assert.deepEqual(d.does(ask.id, { step: "Reading Card.tsx" }), { steps: ["Reading Card.tsx"] });
  d.does(ask.id, { step: "Reading  Card.tsx " });
  d.does(ask.id, { thought: "A sold out trip should look quieter" });
  assert.deepEqual((await d.asks(a.id))[0]!.doing, { steps: ["Reading Card.tsx"], thought: "A sold out trip should look quieter" });
  assert.deepEqual(d.does(ask.id, { step: "Reading Button.tsx" }), { steps: ["Reading Card.tsx", "Reading Button.tsx"] }, "on to something else: the thought is over");
  for (const odd of [null, "x", {}, { step: 4 }, { step: "  " }]) assert.equal(d.does(ask.id, odd), null);
  for (let i = 0; i < 150; i++) d.does(ask.id, { step: `Reading ${i}.tsx` });
  assert.equal((await d.asks(a.id))[0]!.doing!.steps.length, 100);
  finish();
  await run;
  assert.equal(d.does(ask.id, { step: "Reading late.tsx" }), null);
  const over = (await d.asks(a.id))[0]!;
  assert.deepEqual([over.status, over.doing, typeof over.took], ["done", undefined, "number"]);
});
