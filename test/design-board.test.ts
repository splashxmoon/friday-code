import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { boardDocument, boardKey, drawingOf, keyGlyphs, readBoardMessage, type KeyLike } from "../src/client/design/board-script.js";
import { BOARD_ONLY, commandsOf, keyFor, keysOf, NEW_NAMES, sheetOf } from "../src/client/design/commands.js";
import { ACTIONS } from "../src/client/keybindings/model.js";
import { boxNode, chooseClip, clipOf, freeName, pasteIn, pictureNode, putDown, readClip, spotFor, wordsNode } from "../src/client/design/board-put.js";
import { FX_LOOKS, FX_RUNTIME } from "../src/client/design/fx-runtime.js";
import { allIds, oneRoot, readHtml, textOf, type DesignDoc, type DesignFrame } from "../src/design-model.js";
import { nodeIn, setFrame, setStyle } from "../src/design-ops.js";
import { nudgePatch } from "../src/design-arrange.js";
import { clientBuildOptions } from "../src/client-build.js";

const SCRIPT = fileURLToPath(new URL("../src/client/design/board-script.ts", import.meta.url));
const CARD = `<div data-d="cardroot1" data-name="Card" style="display:flex;flex-direction:column;gap:8px"><h3 data-d="cardtitl1" style="font-size:18px">Go Pro</h3><div data-d="cardrow01" data-name="Row" style="display:flex"><p data-d="cardtext1">One</p></div><button data-d="cardbutt1" data-hover="color:red" data-fx='{"kind":"glow","color":"#fff","color2":"#000","amount":50,"scale":50,"speed":50}'>Buy</button></div>`;
const FREE = `<div data-d="freeroot1" style="position:relative;width:300px;height:200px"></div>`;
const frame = (id: string, name: string, html: string, x = 0): DesignFrame => ({ id, name, x, y: 0, w: null, h: null, root: oneRoot(readHtml(html))! });
const design = (): DesignDoc => ({ id: "d12345678", name: "Test", frames: [frame("frameone1", "Card", CARD), frame("frametwo1", "Free", FREE, 500)], tokens: [], notes: [], uses: [], rev: 1, by: "u", createdAt: 0, updatedAt: 0 });
const kids = (d: DesignDoc, id: string) => nodeIn(d, id)!.children.map((c) => c.id);

// ── What the frame is given ──

const scriptOf = (html: string) => {
  const from = html.lastIndexOf("<body");
  const at = html.indexOf("<script>", from) + 8;
  return html.slice(at, html.indexOf("</script>", at));
};

test("the frame's document holds one script that reads, and allows nothing from outside", () => {
  const html = boardDocument({ mac: true, app: ["m:k"], dark: true });
  const script = scriptOf(html);
  assert.doesNotThrow(() => new Function(script));
  assert.equal(html.match(/<script>/g)!.length, 1);
  assert.match(html, /content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:"/);
  assert.ok(html.endsWith("</script></body></html>"), "nothing in the script ends it early");
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "it names no other place");
});

test("the frame's script uses nothing of the file it is written in", async () => {
  // Each name of the file is declared beside the script, and those the script doesn't use are dropped by the bundler: one that stays
  // would be missing in the frame, where the file isn't.
  const source = readFileSync(SCRIPT, "utf8");
  const names = new Set([...source.matchAll(/^(?:export )?(?:const|let|function) (\w+)/gm)].map((m) => m[1]!));
  for (const m of source.matchAll(/^import \{([^}]*)\}/gm)) for (const n of m[1]!.split(",")) if (n.trim() && !n.includes("type ")) names.add(n.trim());
  assert.ok(names.has("num") && names.has("isDesignId"));
  const script = scriptOf(boardDocument({ mac: true, app: [], dark: false }));
  const out = await build({ stdin: { contents: `${[...names].map((n) => `const ${n} = "outside:${n}";`).join("\n")}\n${script}`, loader: "js" }, bundle: true, write: false, format: "esm", treeShaking: true, logLevel: "silent" });
  assert.deepEqual([...out.outputFiles[0]!.text.matchAll(/"outside:(\w+)"/g)].map((m) => m[1]), []);
});

test("it survives the client's own build", async () => {
  const { outdir: _, splitting: __, entryPoints: ___, metafile: ____, ...options } = clientBuildOptions("/tmp/none", true);
  const out = await build({ ...options, entryPoints: [SCRIPT], bundle: true, write: false, splitting: false, outfile: "/tmp/none.js", format: "esm", sourcemap: false });
  const js = out.outputFiles.find((f) => f.path.endsWith(".js"))!.text;
  const built = (await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)) as { boardDocument: typeof boardDocument };
  const script = scriptOf(built.boardDocument({ mac: false, app: [], dark: false }));
  assert.doesNotThrow(() => new Function(script));
  assert.ok(script.length < 120_000, `${script.length} characters`);
});

test("the effects' script is small, whole, and has a look for each kind", () => {
  assert.doesNotThrow(() => new Function(FX_RUNTIME));
  assert.ok(FX_RUNTIME.length < 6300, `${FX_RUNTIME.length} characters`);
  assert.doesNotMatch(FX_RUNTIME, /<\/script/i);
  assert.deepEqual(Object.keys(FX_LOOKS).sort(), ["dither", "glow", "grain", "water"]);
  for (const [k, fx] of Object.entries(FX_LOOKS)) assert.equal(fx.kind, k);
});

// ── What it says ──

test("only what the board says is heard", () => {
  const say = (m: object) => readBoardMessage({ dz: 1, ...m });
  assert.ok(say({ t: "ready" }));
  assert.ok(say({ t: "pick", sel: { frame: "frameone1", nodes: ["cardtitl1"] }, n: 1 }));
  assert.ok(say({ t: "edit", edit: { op: "move", ids: ["cardtitl1"], parent: "cardroot1", index: 2, copy: false } }));
  assert.ok(say({ t: "edit", edit: { op: "style", label: "moving", patches: [{ id: "cardtitl1", patch: { left: "4px", right: null } }] } }));
  assert.ok(say({ t: "view", x: 1, y: 2, z: 0.5 }));
  assert.ok(say({ t: "lost", text: "Paddle" }));
  assert.ok(say({ t: "stayed", placed: true }));
  assert.equal(say({ t: "lost", text: "x".repeat(100_001) }), null);
  assert.ok(say({ t: "menu", x: 1, y: 2, keyed: true, under: ["cardtitl1"], list: false }));
  assert.ok(say({ t: "edit", edit: { op: "frames", label: "moving", copy: true, patches: [{ id: "frameone1", patch: { x: 1, y: 2 } }] } }));
  assert.ok(say({ t: "edit", edit: { op: "free", parent: "cardroot1", hold: true, copy: false, patches: [{ id: "cardtitl1", patch: { left: "4px", inset: null } }] } }));
  assert.ok(say({ t: "edit", edit: { op: "out", copy: false, items: [{ id: "cardtitl1", box: { x: 0, y: 0, w: 1, h: 1 } }] } }));
  assert.ok(say({ t: "edit", edit: { op: "fit", how: "fill", axis: "width" } }));
  assert.ok(say({ t: "edit", edit: { op: "crop", id: "cardtitl1", box: { width: "10px" }, pic: { x: 0, y: -0.5, w: 2, h: 2 } } }));
  assert.ok(say({ t: "edit", edit: { op: "rich", id: "cardtitl1", kids: ["a", { tag: "b", kids: ["b", { d: "cardbody1", kids: [] }] }] } }));
  for (const bad of [
    { dz: 1, t: "edit", edit: { op: "rich", id: "cardtitl1", kids: [{ tag: "b", style: { background: "url(https://x.y/z)" }, kids: [] }] } },
    { dz: 1, t: "edit", edit: { op: "rich", id: "cardtitl1", kids: [{ tag: "b" }] } },
    { dz: 1, t: "edit", edit: { op: "crop", id: "cardtitl1", box: { background: "url(https://x.y/z)" }, pic: { x: 0, y: 0, w: 1, h: 1 } } },
    null,
    "ready",
    { t: "ready" },
    { dz: 1, t: "nothing" },
    { dz: 1, t: "pick", sel: { frame: "<b>", nodes: [] }, n: 1 },
    { dz: 1, t: "pick", sel: { frame: null, nodes: "x" }, n: 1 },
    { dz: 1, t: "view", x: 0, y: 0, z: 0 },
    { dz: 1, t: "view", x: Number.NaN, y: 0, z: 1 },
    { dz: 1, t: "key", cmd: "format" },
    { dz: 1, t: "edit", edit: { op: "style", label: "moving", patches: [{ id: "cardtitl1", patch: { background: "url(https://x.y/z)" } }] } },
    { dz: 1, t: "edit", edit: { op: "frames", label: "moving", copy: false, patches: [{ id: "frameone1", patch: { root: 1 } }] } },
    { dz: 1, t: "edit", edit: { op: "free", parent: "cardroot1", hold: true, copy: false, patches: [{ id: "cardtitl1", patch: { background: "url(https://x.y/z)" } }] } },
    { dz: 1, t: "edit", edit: { op: "out", copy: false, items: [{ id: "cardtitl1", box: { x: 0 } }] } },
    { dz: 1, t: "edit", edit: { op: "fit", how: "stretch", axis: "width" } },
    { dz: 1, t: "menu", x: 1, y: 2, keyed: true, under: ["<b>"], list: false },
    { dz: 1, t: "edit", edit: { op: "drop", id: "cardtitl1" } },
    { dz: 1, t: "paste", html: "", text: "", files: [{}] },
    { dz: 1, t: "measured", m: { id: "cardtitl1" }, feet: {} },
  ])
    assert.equal(readBoardMessage(bad), null, JSON.stringify(bad));
});

// ── Keys ──

test("a key means the same on every keyboard", () => {
  const key = (o: Partial<KeyLike>): KeyLike => ({ key: "", code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });
  const does = (o: Partial<KeyLike>, mac = true) => keysOf(mac)[boardKey(key(o), mac)];
  assert.equal(does({ key: "v", code: "KeyV" }), "select");
  assert.equal(does({ key: "м", code: "KeyV" }), "select", "a Cyrillic keyboard");
  assert.equal(does({ key: "d", code: "KeyD", metaKey: true }), "duplicate");
  assert.equal(does({ key: "d", code: "KeyD", ctrlKey: true }), undefined, "Ctrl is not Cmd on a Mac");
  assert.equal(does({ key: "d", code: "KeyD", ctrlKey: true }, false), "duplicate");
  assert.equal(does({ key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }), "redo");
  assert.equal(does({ key: "z", code: "KeyY", metaKey: true }), "undo", "Z is where Y is on a German keyboard");
  assert.equal(does({ key: "!", code: "Digit1", shiftKey: true }), "fitAll");
  assert.equal(does({ key: "1", code: "Digit1", metaKey: true }), undefined, "the app's own");
  assert.equal(does({ key: "k", code: "KeyK", metaKey: true }), undefined, "the app's own");
  assert.equal(does({ key: "ArrowUp", code: "ArrowUp", shiftKey: true }), "up10");
  assert.equal(does({ key: "+", code: "Equal", metaKey: true, shiftKey: true }), "zoomIn");
  assert.equal(does({ key: "F10", code: "F10", shiftKey: true }), "menu");
  // Figma's, where the app hasn't one of its own.
  assert.equal(does({ key: "‘", code: "BracketRight", metaKey: true, altKey: true }), "toFront", "Option types a symbol on a Mac");
  assert.equal(does({ key: "[", code: "BracketLeft", ctrlKey: true, altKey: true }, false), "toBack");
  assert.equal(does({ key: "ç", code: "KeyC", metaKey: true, altKey: true }), "copyLook");
  assert.equal(does({ key: "√", code: "KeyV", metaKey: true, altKey: true }), "pasteLook");
  assert.equal(does({ key: "L", code: "KeyL", metaKey: true, shiftKey: true }), "lock");
  assert.equal(does({ key: "H", code: "KeyH", shiftKey: true }), "hide");
  assert.equal(does({ key: "H", code: "KeyH", metaKey: true, shiftKey: true }), undefined, "the app's Home");
  assert.equal(does({ key: "5", code: "Digit5" }), "opacity50");
  assert.equal(does({ key: "(", code: "Digit5" }), "opacity50", "a French keyboard");
  assert.equal(does({ key: "0", code: "Digit0" }), "opacity100");
  assert.equal(does({ key: "0", code: "Digit0", metaKey: true }), "actual");
  assert.equal(does({ key: "?", code: "Slash", shiftKey: true }), "keys");
});

test("the shortcut list says every key of the board, and only those", () => {
  for (const mac of [true, false]) {
    for (const all of [commandsOf(), commandsOf(NEW_NAMES)]) {
      const keys = keysOf(mac, all);
      const rows = sheetOf(mac, all).flatMap((g) => g.rows);
      const listed = rows.flatMap((r) => r.cmds);
      for (const cmd of new Set(Object.values(keys))) assert.ok(listed.includes(cmd), `${cmd} is in the list`);
      for (const r of rows) {
        assert.ok(r.keys.length, `${r.does} shows a key`);
        for (const k of r.keys) assert.ok(keys[k] ? r.cmds.includes(keys[k]) : /^(mod\+)?(shift\+)?(space|arrows)$/.test(k), `${k} does what ${r.does} says`);
      }
    }
  }
  assert.equal(keyFor("redo", true), "mod+shift+z");
  assert.equal(keyFor("toFront", true), "]");
  assert.equal(keyFor("copyLook", false), "alt+shift+c", "Ctrl+Alt is AltGr on many keyboards");
});

test("a command nobody does yet has no key and is listed nowhere; one that works takes its key", () => {
  const now = commandsOf([]);
  assert.equal(keysOf(true, now)["mod+r"], undefined);
  assert.equal(keysOf(true, now).i, "image");
  assert.ok(!sheetOf(true, now).some((g) => g.title === "Text" || g.title === "Components"));
  const then = commandsOf(["eyedropper", "rename", "detachPart"]);
  assert.deepEqual([keysOf(true, then).i, keysOf(true, then)["mod+r"], keyFor("image", true, then), keyFor("detachPart", true, then)], ["eyedropper", "rename", "mod+shift+k", undefined]);
});

test("no two commands want one key, and none takes a key of the app's but bold and italic on the board", () => {
  // Heard by the app only in the thread's message box, or by the board since before there was a table.
  const fine = new Set(["mod+u", "mod+[", "mod+]", "shift+?"]);
  const app = new Set(ACTIONS.flatMap((x) => x.rules.map((r) => r.key)));
  for (const mac of [true, false]) {
    const all = commandsOf(NEW_NAMES);
    const by = new Map<string, string>();
    for (const [name, c] of all) {
      for (const k of [...(c.keys ?? []), ...(mac ? [] : (c.pc ?? []))]) {
        assert.ok(!by.has(k) || k === "i", `${k} is ${by.get(k)} and ${name}`);
        by.set(k, name);
        assert.ok(!app.has(k) || fine.has(k) || BOARD_ONLY.has(name), `${k} (${name}) is the app's`);
        // Every one with Ctrl and Alt has another way in off a Mac.
        if (!mac && /^(mod\+alt|ctrl\+alt)/.test(k)) assert.ok(c.pc?.length || c.keys!.some((x) => !x.includes("alt")), `${name} has a key every keyboard has`);
      }
    }
  }
});

test("Option and Control on a Mac, and the signs, are read by where they are", () => {
  const key = (o: Partial<KeyLike>): KeyLike => ({ key: "", code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });
  assert.equal(boardKey(key({ key: "∑", code: "KeyW", altKey: true }), true), "alt+w");
  assert.equal(boardKey(key({ key: "Dead", code: "KeyU", altKey: true }), true), "alt+u");
  assert.equal(boardKey(key({ key: "˙", code: "KeyH", altKey: true, ctrlKey: true }), true), "ctrl+alt+h");
  assert.equal(boardKey(key({ key: '"', code: "Quote", metaKey: true, shiftKey: true }), true), "mod+shift+'");
  assert.equal(boardKey(key({ key: ">", code: "Period", metaKey: true, shiftKey: true }), true), "mod+shift+.");
  assert.equal(boardKey(key({ key: "K", code: "KeyK", altKey: true, shiftKey: true }), false), "alt+shift+k");
  assert.equal(boardKey(key({ key: "e", code: "KeyE", metaKey: true }), false), "", "the Windows key");
});

test("a key written as each keyboard names it", () => {
  assert.equal(keyGlyphs("mod+alt+]", true), "⌘⌥]");
  assert.equal(keyGlyphs("mod+shift+l", true), "⌘⇧L");
  assert.equal(keyGlyphs("shift+?", true), "?");
  assert.equal(keyGlyphs("mod+=", true), "⌘+");
  assert.equal(keyGlyphs("shift+arrows", true), "⇧↑↓←→");
  assert.equal(keyGlyphs("backspace", true), "⌫");
  assert.equal(keyGlyphs("backspace", false), "Backspace");
  assert.equal(keyGlyphs("shift+enter", false), "⇧Enter");
  assert.equal(keyGlyphs("shift+f10", true), "⇧F10");
});

// ── What is drawn ──

test("only what changed is sent to be drawn", () => {
  const doc = design();
  const first = drawingOf(null, doc)!;
  assert.deepEqual(first.frames.map((f) => f.id), ["frameone1", "frametwo1"]);
  assert.equal(first.nodes.length, [...allIds(doc)].filter((x) => !x.startsWith("frame")).length);
  assert.match(first.css.frameone1!, /\[data-d="cardbutt1"\]/);
  assert.equal(drawingOf(doc, doc), null);
  assert.equal(drawingOf(doc, { ...doc }), null, "a design saved is not a design changed");

  const styled = setStyle(doc, ["cardtext1"], { color: "red" });
  const small = drawingOf(doc, styled)!;
  assert.deepEqual(small.nodes.map((n) => n.id), ["cardroot1", "cardrow01", "cardtext1"], "it, and what it is in");
  assert.deepEqual(Object.keys(small.css), ["frameone1"]);
  assert.deepEqual(small.gone, []);

  const moved = drawingOf(doc, setFrame(doc, "frametwo1", { x: 600 }))!;
  assert.deepEqual([moved.nodes, moved.css, moved.frames[1]!.x], [[], {}, 600], "a frame moved is only a frame moved");

  const without = drawingOf(doc, { ...doc, frames: [doc.frames[0]!] })!;
  assert.deepEqual(without.gone, ["freeroot1"]);
});

test("an arrow key moves an element by what holds it", () => {
  const at = { left: 30, top: 40 };
  assert.deepEqual(nudgePatch({ left: "30px", top: "40px" }, at, 1, 0), { left: "31px" });
  assert.deepEqual(nudgePatch({ right: "20px" }, at, 10, 0), { right: "10px" });
  assert.deepEqual(nudgePatch({ left: "10px", right: "10px" }, at, 1, 0), { left: "11px", right: "9px" });
  assert.deepEqual(nudgePatch({}, at, 0, -1), { top: "39px" });
  assert.deepEqual(nudgePatch({ left: "50%" }, at, 4, 0), { left: "calc(50% + 4px)" });
  assert.deepEqual(nudgePatch({ left: "calc(50% + 4px)" }, at, -4, 0), { left: "50%" }, "and back is where it was");
});

// ── Putting things down ──

test("something put in a box that flows goes where the line was; where nothing flows it stays under the pointer", () => {
  const doc = design();
  const row = putDown(doc, [boxNode(40, 20)], { frame: "frameone1", parent: "cardroot1", index: 1, free: null }, { x: 0, y: 0 });
  assert.equal(kids(row.doc, "cardroot1").indexOf(row.sel.nodes[0]!), 1);
  assert.equal(nodeIn(row.doc, row.sel.nodes[0]!)!.style.position, undefined);
  const free = putDown(doc, [wordsNode("Hi")], { frame: "frametwo1", parent: "freeroot1", index: 0, free: { x: 12.4, y: 8 } }, { x: 0, y: 0 });
  const style = nodeIn(free.doc, free.sel.nodes[0]!)!.style;
  assert.deepEqual([style.position, style.left, style.top], ["absolute", "12px", "8px"]);
  const ground = putDown(doc, [wordsNode("Hi")], null, { x: 900, y: 10 }, "Card");
  assert.equal(ground.doc.frames.length, 3);
  assert.equal(ground.doc.frames[2]!.name, "Card 2");
  assert.deepEqual(ground.sel, { frame: ground.doc.frames[2]!.id, nodes: [] });
  assert.equal(putDown(doc, [wordsNode("Hi")], { frame: "frameone1", parent: "gonegone1", index: 0, free: null }, { x: 0, y: 0 }).doc.frames.length, 3, "a box deleted meanwhile");
  assert.equal(freeName(doc, "Phone"), "Phone");
  assert.equal(pictureNode("asset:p1", "beach-at_dawn.jpg", 480).attrs.alt, "beach at dawn");
});

test("what has no point of its own goes by what is selected", () => {
  const doc = design();
  const spot = (nodes: string[], frame: string | null = "frameone1") => ((s) => s && [s.parent, s.index])(spotFor(doc, { frame, nodes }));
  assert.deepEqual(spot(["cardrow01"]), ["cardrow01", 1], "into a box");
  assert.deepEqual(spot(["cardtitl1"]), ["cardroot1", 1], "after words");
  assert.deepEqual(spot([]), ["cardroot1", 3], "into a frame");
  assert.equal(spot([], null), null);
  assert.equal(spot(["gonegone1"]), null);
});

test("what is copied comes back whole, in this design or another", async () => {
  const doc = design();
  const clip = clipOf(doc, { frame: "frameone1", nodes: ["cardbutt1", "cardtitl1"] }, {})!;
  assert.match(clip.text, /^<h3[\s\S]*<button/, "in the design's order, as plain HTML");
  assert.doesNotMatch(clip.text, /data-(d|friday|fx)/);
  const got = await readClip(clip.html, {}, async () => "");
  assert.deepEqual(got.nodes.map((n) => n.tag), ["h3", "button"]);
  assert.equal(got.nodes[1]!.fx?.kind, "glow");
  assert.equal(got.nodes[1]!.states?.hover?.color, "red");
  const again = pasteIn(doc, got, spotFor(doc, { frame: "frameone1", nodes: ["cardrow01"] }), { x: 0, y: 0 })!;
  assert.equal(again.sel.nodes.length, 2);
  assert.equal(new Set(allIds(again.doc)).size, [...allIds(again.doc)].length);
  assert.ok(!again.sel.nodes.includes("cardbutt1"), "a second one is not the first");

  const whole = clipOf(doc, { frame: "frameone1", nodes: [] }, {})!;
  const frames = await readClip(whole.html, {}, async () => "");
  assert.deepEqual(frames.frames.map((f) => [f.name, f.w]), [["Card", null]]);
  assert.equal(pasteIn(doc, frames, null, { x: 0, y: 0 })!.doc.frames.at(-1)!.name, "Card 2");
  const both = pasteIn(doc, frames, null, { x: 0, y: 0 })!.doc;
  const every = clipOf(both, { frame: both.frames[0]!.id, nodes: [], frames: both.frames.map((f) => f.id) }, {})!;
  const back = await readClip(every.html, {}, async () => "");
  assert.deepEqual(back.frames.map((f) => f.name), both.frames.map((f) => f.name), "every frame selected, not one");
  assert.ok(both.frames.length > 1);
  assert.equal(pasteIn(both, back, null, { x: 0, y: 0 })!.doc.frames.length, both.frames.length * 2);
  assert.equal(clipOf(doc, { frame: null, nodes: [] }, {}), null);
});

test("pictures in what is pasted are kept beside the design, once each", async () => {
  const a = "data:image/png;base64,AAAA";
  const b = "data:image/png;base64,AAAABBBB";
  const kept: string[] = [];
  const got = await readClip(`<img src="${a}"><img src="${b}"><img src="${b}">`, { p1: a }, async (url) => (kept.push(url), "asset:p2"));
  assert.deepEqual(got.nodes.map((n) => n.attrs.src), ["asset:p1", "asset:p2", "asset:p2"]);
  assert.deepEqual(kept, [b]);
  const failed = await readClip(`<div><img src="${b}">Words</div>`, {}, async () => Promise.reject(new Error("full")));
  assert.equal(textOf(failed.nodes[0]!), "Words");
  assert.ok(!JSON.stringify(failed.nodes).includes("base64"));
});

test("the clipboard is read as what it is", () => {
  assert.deepEqual(chooseClip(`<meta charset="utf-8"><span>&lt;b&gt;x&lt;/b&gt;</span>`, "<b>x</b>"), { html: "<b>x</b>" }, "code copied from an editor");
  assert.deepEqual(chooseClip("", "Two\r\nlines\n"), { text: "Two\nlines" });
  assert.deepEqual(chooseClip("<html><!--StartFragment--><p>Hi</p><!--EndFragment--></html>", "Hi"), { html: "<p>Hi</p>" });
  assert.deepEqual(chooseClip("", "a < b"), { text: "a < b" });
  assert.equal(chooseClip("", "  "), null);
});
