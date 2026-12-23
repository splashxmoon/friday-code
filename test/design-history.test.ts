// The Design page's own part (src/client/design/use-design.ts): undo and what it leaves alone, saving and what happens when two
// windows save, asks to a coding tool, and what is sent to a thread. The server here is a small stand-in for src/designs.ts with the
// same answers, reached through fetch as the page reaches the real one.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { coverHtml } from "../src/client/design/Shelf.js";
import { few } from "../src/client/design/Versions.js";
import { askedOf, inWords, namesOf, threadsFor } from "../src/client/design/UseInThread.js";
import { DesignStore, lines, MAX_STEPS, named, NO_HISTORY, record, share, stepBack, stepOn, withProject, whyNot, NotOk, keepCopy, type History } from "../src/client/design/use-design.js";
import type { RecentSession } from "../src/client/storage.js";
import { fullness, insert, remove, setStyle, setText } from "../src/design-ops.js";
import { instanceOf, syncParts } from "../src/design-parts.js";
import { bigTask } from "../src/routing.js";
import { chatsOf, findNode, mapNode, textOf, type DesignAsk, type DesignChat, type DesignDoc, type DesignFrame, type DesignVersion, type DNode, NOTHING } from "../src/design-model.js";

const el = (id: string, style: Record<string, string> = {}, children: DNode[] = [], text?: string): DNode => ({ id, tag: "div", style, children, attrs: {}, ...(text === undefined ? {} : { text }) }) as DNode;
const frame = (id: string, root: DNode, name = id): DesignFrame => ({ id, name, x: 0, y: 0, w: 320, h: null, root }) as DesignFrame;
const doc = (frames: DesignFrame[] = [frame("fone", el("none", {}, [el("naaa", { color: "red" }), el("nbbb")]))]): DesignDoc => ({ id: "dtest", name: "Card", frames, tokens: [], notes: [], uses: [], rev: 1, by: "me", createdAt: 1, updatedAt: 1 });
/** One element's style set, as the inspector does it. */
const paint = (id: string, style: Record<string, string>) => (d: DesignDoc): DesignDoc => {
  const go = (n: DNode): DNode => (n.id === id ? { ...n, style: { ...n.style, ...style } } : { ...n, children: n.children.map(go) });
  return { ...d, frames: d.frames.map((f) => ({ ...f, root: go(f.root) })) };
};
const find = (d: DesignDoc, id: string): DNode | undefined => {
  const go = (n: DNode): DNode | undefined => (n.id === id ? n : n.children.map(go).find(Boolean));
  return d.frames.map((f) => go(f.root)).find(Boolean);
};

// ── History ──

test("edits with one key inside a second are one step, and a pause, another key or an undo starts a new one", () => {
  let d = doc();
  let h: History = NO_HISTORY;
  const edit = (at: number, color: string, key?: string) => {
    const after = paint("naaa", { color })(d);
    h = record(h, { label: "a colour", ...(key ? { key } : {}), at, before: d, after, selBefore: NOTHING, selAfter: NOTHING });
    d = after;
  };
  edit(0, "a", "k");
  edit(900, "b", "k");
  edit(1800, "c", "k");
  assert.equal(h.past.length, 1, "each within a second of the last");
  edit(2900, "d", "k");
  assert.equal(h.past.length, 2, "a second and more later");
  edit(2950, "e", "other");
  edit(2960, "f");
  edit(2970, "g");
  assert.equal(h.past.length, 5);
  const back = stepBack(h, d)!;
  assert.equal(find(back.doc, "naaa")!.style.color, "f");
  h = record(back.h, { label: "x", key: "k", at: 2980, before: back.doc, after: d, selBefore: NOTHING, selAfter: NOTHING });
  assert.equal(h.future.length, 0, "an edit after an undo forgets what was undone");
});

test("a hundred steps are kept and the oldest go first", () => {
  let d = doc();
  let h: History = NO_HISTORY;
  for (let i = 0; i < MAX_STEPS + 20; i++) {
    const after = paint("naaa", { order: String(i) })(d);
    h = record(h, { label: `step ${i}`, at: i, before: d, after, selBefore: NOTHING, selAfter: NOTHING });
    d = after;
  }
  assert.equal(h.past.length, MAX_STEPS);
  let steps = 0;
  for (let r = stepBack(h, d); r; r = stepBack(h, d)) [d, h] = [r.doc, r.h], steps++;
  assert.equal(steps, MAX_STEPS);
  assert.equal(find(d, "naaa")!.style.order, "19");
  for (let r = stepOn(h, d); r; r = stepOn(h, d)) [d, h] = [r.doc, r.h];
  assert.equal(find(d, "naaa")!.style.order, String(MAX_STEPS + 19));
});

test("undo takes back its own change and leaves what another window did since", () => {
  const before = doc();
  const after = paint("naaa", { color: "blue" })(before);
  const h = record(NO_HISTORY, { label: "a colour", at: 0, before, after, selBefore: { frame: "fone", nodes: ["naaa"] }, selAfter: NOTHING });
  // Theirs, since: the same element's width, another element, and a new frame.
  const now = { ...paint("nbbb", { gap: "4px" })(paint("naaa", { width: "9px" })(after)), frames: [...paint("nbbb", { gap: "4px" })(paint("naaa", { width: "9px" })(after)).frames, frame("ftwo", el("nccc"))] };
  const back = stepBack(h, now)!;
  assert.deepEqual(find(back.doc, "naaa")!.style, { color: "red", width: "9px" });
  assert.deepEqual(find(back.doc, "nbbb")!.style, { gap: "4px" });
  assert.deepEqual(back.doc.frames.map((f) => f.id), ["fone", "ftwo"]);
  assert.deepEqual(back.sel, { frame: "fone", nodes: ["naaa"] }, "what was selected comes back");
  const on = stepOn(back.h, back.doc)!;
  assert.deepEqual(find(on.doc, "naaa")!.style, { color: "blue", width: "9px" });
});

test("undoing a deleted element puts it back where it was, once", () => {
  const before = doc();
  const after: DesignDoc = { ...before, frames: [{ ...before.frames[0]!, root: { ...before.frames[0]!.root, children: [before.frames[0]!.root.children[1]!] } }] };
  const h = record(NO_HISTORY, { label: "deleting", at: 0, before, after, selBefore: NOTHING, selAfter: NOTHING });
  const now = { ...after, frames: [{ ...after.frames[0]!, root: { ...after.frames[0]!.root, children: [...after.frames[0]!.root.children, el("nnew")] } }] };
  const back = stepBack(h, now)!;
  assert.deepEqual(back.doc.frames[0]!.root.children.map((c) => c.id), ["naaa", "nbbb", "nnew"]);
});

test("what comes from the server keeps the objects that haven't changed, so only what did is drawn again", () => {
  const was = doc([frame("fone", el("none")), frame("ftwo", el("ntwo"))]);
  const now = JSON.parse(JSON.stringify(paint("ntwo", { color: "red" })(was))) as DesignDoc;
  const s = share(was, now);
  assert.equal(s.frames[0], was.frames[0]);
  assert.notEqual(s.frames[1], was.frames[1]);
  assert.equal(s.tokens, was.tokens);
});

test("another project's colours replace the last one's, all but those something is still drawn with", () => {
  const t = (name: string, value: string) => ({ name, value, kind: "color" }) as DesignDoc["tokens"][number];
  const d = { ...paint("naaa", { color: "var(--coral)" })(doc()), folder: "/a", tokens: [t("--coral", "var(--red-5)"), t("--red-5", "#f00"), t("--unused", "#0f0")] };
  const next = withProject(d, "/b", [t("--ink", "#111")]);
  assert.equal(next.folder, "/b");
  assert.deepEqual(next.tokens.map((x) => x.name), ["--ink", "--coral", "--red-5"]);
  assert.equal(withProject(next, undefined, []).folder, undefined);
});

// ── The store against a server ──

interface Server {
  design: DesignDoc;
  asks: DesignAsk[];
  calls: string[];
  /** Says something else than the usual, once for each entry: a status, or "down" for no answer at all. */
  next: Record<string, (number | "down")[]>;
  stream: ReadableStreamDefaultController<Uint8Array> | null;
  assets: Record<string, string>;
  versions: { version: DesignVersion; design: Partial<DesignDoc> }[];
  named: DesignChat[];
  changes: Record<string, unknown>;
}
let server: Server;
const realFetch = globalThis.fetch;
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let stores: DesignStore[] = [];
beforeEach(() => {
  server = { design: doc(), asks: [], calls: [], next: {}, stream: null, assets: {}, versions: [], named: [], changes: {} };
  stores = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const what = `${method} ${String(url).replace(/^\/api\/design\/?/, "")}`;
    server.calls.push(what);
    const odd = server.next[what]?.shift();
    if (odd === "down") throw new TypeError("Failed to fetch");
    if (odd) return answer({ error: `No (${odd})`, ...(odd === 409 ? { design: server.design } : {}) }, odd);
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (what === "GET dtest") return answer({ design: server.design, asks: server.asks, assets: server.assets, chats: chatsOf(server.asks, server.named) });
    if (what === "GET dtest/rev") return answer({ rev: server.design.rev, asks: server.asks.map(({ answer: _, ...a }) => a), chats: chatsOf(server.asks, server.named) });
    const chat = /dtest\/chat\/(\w+)$/.exec(what)?.[1];
    if (chat) {
      if (method === "PUT") server.named = [...server.named.filter((c) => c.id !== chat), ...(body.name ? [{ id: chat, name: String(body.name), named: true, at: 9e12, asks: 0 }] : [])];
      else [server.asks, server.named] = [server.asks.filter((a) => (a.chat ?? "first") !== chat), server.named.filter((c) => c.id !== chat)];
      return answer({ chats: chatsOf(server.asks, server.named) });
    }
    if (what === "POST dtest/version") {
      const { name, frames, tokens, notes } = server.design;
      server.versions.unshift({ version: { id: `v${server.versions.length}abc`, at: server.versions.length, why: body.why === "back" ? "back" : "saved", ...(body.name ? { name: String(body.name) } : {}), frames: frames.length }, design: { name, frames, tokens, notes } });
      return answer({ versions: server.versions.map((v) => v.version) }, 201);
    }
    if (what === "GET dtest/version") return answer({ versions: server.versions.map((v) => v.version) });
    if (what.startsWith("GET dtest/version/")) return answer(server.versions.find((v) => what.endsWith(v.version.id)));
    if (what.startsWith("GET dtest/changes")) return answer({ changes: server.changes });
    if (what === "PUT dtest") {
      if (body.base !== server.design.rev) return answer({ error: "Changed since.", design: server.design }, 409);
      server.design = { ...(body.design as DesignDoc), rev: server.design.rev + 1 };
      return answer({ design: server.design });
    }
    if (what === "POST dtest/ask") return new Response(new ReadableStream<Uint8Array>({ start: (c) => void (server.stream = c) }), { status: 200 });
    if (/^POST dtest\/ask\/\w+\/applied$/.test(what)) return answer({ ok: true, first: true });
    if (/^GET dtest\/ask\/\w+$/.test(what)) return answer({ ask: server.asks.find((a) => what.endsWith(a.id)) });
    if (/^DELETE dtest\/ask\//.test(what)) return answer({ ok: true });
    if (what === "POST ") return answer({ design: { ...doc(), ...body, id: "dcopy", rev: 1 } }, 201);
    if (what === "POST dcopy/asset") return answer({ id: "anew1" });
    if (what === "PUT dcopy") return ((server.design = body.design as DesignDoc), answer({ design: server.design }));
    return answer({ error: "Not found." }, 404);
  }) as typeof fetch;
});
afterEach(() => {
  for (const s of stores) s.close();
  globalThis.fetch = realFetch;
});
const opened = async () => {
  const s = new DesignStore({ id: "me", name: "Me" }, "dtest");
  stores.push(s);
  await s.open();
  assert.equal(s.state.phase, "ready");
  return s;
};
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (is: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !is(); i++) await wait(10);
  assert.ok(is(), what);
};
const says = (o: object) => server.stream!.enqueue(new TextEncoder().encode(`${JSON.stringify(o)}\n`));

test("an edit is saved half a second later, once for several, and nothing is sent when nothing changed", async () => {
  const s = await opened();
  s.acts.edit("nothing", (d) => d);
  assert.equal(s.state.undoes, null, "a function that answers the same design changes nothing");
  s.acts.edit("a colour", paint("naaa", { color: "a" }));
  s.acts.edit("a colour", paint("naaa", { color: "b" }));
  assert.equal(server.calls.filter((c) => c.startsWith("PUT")).length, 0);
  await until(() => server.design.rev === 2, "saved");
  assert.equal(find(server.design, "naaa")!.style.color, "b");
  await wait(700);
  assert.equal(server.calls.filter((c) => c.startsWith("PUT")).length, 1);
  assert.equal(s.state.saved, "saved");
  assert.equal(await s.save(), true);
  assert.equal(server.calls.filter((c) => c.startsWith("PUT")).length, 1);
});

test("two windows saving at once are merged, and nothing of either is lost", async () => {
  server.design = doc([frame("fone", el("none")), frame("ftwo", el("ntwo"))]);
  const s = await opened();
  s.acts.edit("a colour", paint("none", { color: "mine" }));
  server.design = { ...paint("ntwo", { gap: "theirs" })(server.design), rev: 7 };
  assert.equal(await s.save(), true);
  assert.equal(server.design.rev, 8);
  for (const d of [server.design, s.state.doc]) {
    assert.equal(find(d, "none")!.style.color, "mine");
    assert.equal(find(d, "ntwo")!.style.gap, "theirs");
  }
  s.acts.undo();
  assert.equal(find(s.state.doc, "none")!.style.color, undefined);
  assert.equal(find(s.state.doc, "ntwo")!.style.gap, "theirs", "undo leaves theirs");
});

test("both at work in one frame: both are in it, and undo takes back only mine", async () => {
  const s = await opened();
  s.acts.edit("a colour", paint("naaa", { color: "mine" }));
  server.design = { ...paint("nbbb", { gap: "theirs" })(server.design), rev: 7 };
  assert.equal(await s.save(), true);
  const at = () => s.state.doc.frames[0]!.root.children;
  assert.deepEqual([s.state.doc.frames.length, at()[0]!.style.color, at()[1]!.style.gap], [1, "mine", "theirs"]);
  s.acts.undo();
  assert.deepEqual([s.state.doc.frames.length, at()[0]!.style.color, at()[1]!.style.gap], [1, "red", "theirs"]);
});

test("both changing the same thing keeps both, side by side, and undo takes back only mine", async () => {
  const s = await opened();
  s.acts.edit("a colour", paint("naaa", { color: "mine" }));
  server.design = { ...paint("naaa", { color: "theirs" })(server.design), rev: 7 };
  assert.equal(await s.save(), true);
  assert.equal(s.state.doc.frames.length, 2);
  const [mine, theirs] = s.state.doc.frames;
  assert.equal(mine!.root.children[0]!.style.color, "mine");
  assert.equal(theirs!.root.children[0]!.style.color, "theirs");
  s.acts.undo();
  assert.equal(s.state.doc.frames[0]!.root.children[0]!.style.color, "red");
  assert.equal(s.state.doc.frames.length, 2);
});

test("while Friday can't be reached it says so, keeps the edits and tries again", async () => {
  const s = await opened();
  server.next["PUT dtest"] = ["down", 500];
  s.acts.edit("a colour", paint("naaa", { color: "kept" }));
  assert.equal(await s.save(), false);
  assert.equal(s.state.saved, "retrying");
  s.acts.edit("a gap", paint("nbbb", { gap: "too" }));
  await until(() => s.state.saved === "saved", "saved in the end");
  assert.equal(find(server.design, "naaa")!.style.color, "kept");
  assert.equal(find(server.design, "nbbb")!.style.gap, "too");
});

test("a design says that it is nearly full before it is, and takes nothing it couldn't save", async () => {
  const s = await opened();
  const kids = (n: number, as: string) => Array.from({ length: n }, (_, i) => el(`${as}${i}`));
  const grow = (n: number, as: string) => (d: DesignDoc) => ({ ...d, frames: [...d.frames, frame(as, el(`${as}root`, {}, kids(n - 1, as)))] });
  assert.equal(fullness(s.state.doc), null);
  s.acts.edit("pasting", grow(5000, "fbig"));
  assert.equal(fullness(s.state.doc), null);
  s.acts.edit("pasting", grow(500, "fmore"));
  assert.deepEqual(fullness(s.state.doc), { over: false, why: "This design has 5,503 of the 6,000 elements it can hold. Start another design for what comes next." });
  const was = s.state.doc;
  s.acts.edit("pasting", grow(900, "ftoo"));
  assert.equal(s.state.doc, was, "not taken in, since it could never be saved");
  s.acts.edit("deleting", (d) => ({ ...d, frames: d.frames.slice(0, 2) }));
  assert.equal(fullness(s.state.doc), null, "and quiet again with room");
  assert.match(fullness({ frames: Array.from({ length: 180 }, (_, i) => frame(`f${i}aaa`, el(`r${i}aaa`))) })!.why, /180 of the 200 frames/);
  s.close();
});

test("one that is too big is refused in plain words, and the next edit tries again", async () => {
  const s = await opened();
  server.next["PUT dtest"] = [413];
  s.acts.edit("a colour", paint("naaa", { color: "x" }));
  assert.equal(await s.save(), false);
  assert.equal(s.state.saved, "refused");
  assert.match(s.state.why, /too big/);
  s.acts.edit("a colour", paint("naaa", { color: "y" }));
  assert.equal(await s.save(), true);
  assert.equal(s.state.saved, "saved");
});

test("another window's change is taken in, without a step of history and without drawing the rest again", async () => {
  server.design = doc([frame("fone", el("none")), frame("ftwo", el("ntwo"))]);
  const s = await opened();
  const was = s.state.doc.frames[0];
  server.design = { ...paint("ntwo", { color: "theirs" })(server.design), rev: 5 };
  await s.look();
  assert.equal(find(s.state.doc, "ntwo")!.style.color, "theirs");
  assert.equal(s.state.doc.frames[0], was);
  assert.equal(s.state.undoes, null);
  assert.equal(s.dirty, false);
});

test("deleted elsewhere: it says so, keeps what was open and saves nothing more", async () => {
  const s = await opened();
  server.next["GET dtest/rev"] = [404];
  await s.look();
  assert.equal(s.state.phase, "gone");
  assert.equal(s.state.doc.frames.length, 1);
  s.acts.edit("a colour", paint("naaa", { color: "x" }));
  assert.equal(find(s.state.doc, "naaa")!.style.color, "red");
});

test("a design kept from a deleted one has its pictures again under their new names", async () => {
  const pic = "data:image/png;base64,AAAA";
  const d = { ...doc([frame("fone", { ...el("npic"), tag: "img", attrs: { src: "asset:aold1" } } as DNode)]) };
  assert.equal(await keepCopy({ doc: d, assets: { aold1: pic } }), "dcopy");
  assert.equal(server.design.frames[0]!.root.attrs!.src, "asset:anew1");
});

test("where it was used is no step to undo", async () => {
  const s = await opened();
  s.acts.edit("using it", (d) => ({ ...d, uses: [{ id: "uone", sid: "s1", invite: "i", title: "T", frames: ["fone"], at: 1 }] }));
  assert.equal(s.state.undoes, null);
  assert.equal(s.dirty, true);
});

// ── Asking ──

const ask = (o: Partial<DesignAsk> = {}): DesignAsk => ({ id: "qone1", text: "A card", tool: "claude", status: "working", answer: "", at: 5, ...o }) as DesignAsk;
const FRAME = `<say>Here.</say><frame name="Sold out" w="300" h="200"><div style="color: red">Sold out</div></frame>`;

test("what a tool writes is on the board as it comes, one step when it is done, and the server told once it is saved", async () => {
  const s = await opened();
  await s.acts.ask("A card", { tool: "claude" });
  await until(() => !!server.stream, "asked");
  says({ t: "start", ask: ask() });
  says({ t: "text", text: FRAME.slice(0, 95) });
  await until(() => s.state.shown.frames.length === 2, "half of it is drawn");
  assert.equal(s.state.doc.frames.length, 1, "and not in the design yet");
  says({ t: "text", text: "" });
  says({ t: "done", ask: ask({ status: "done", answer: FRAME }) });
  server.stream!.close();
  await until(() => s.state.doc.frames.length === 2, "landed");
  assert.equal(s.state.shown, s.state.doc);
  assert.equal(s.state.undoes, "what was asked");
  assert.equal(s.state.sel.frame, s.state.doc.frames[1]!.id, "what it made is selected");
  await until(() => server.calls.includes("POST dtest/ask/qone1/applied"), "told");
  assert.ok(server.calls.lastIndexOf("PUT dtest") < server.calls.indexOf("POST dtest/ask/qone1/applied"), "after the save");
  s.acts.undo();
  assert.equal(s.state.doc.frames.length, 1);
  assert.equal(s.state.asks.length, 1);
});

test("a second ask waits for the first, and can be taken back", async () => {
  const s = await opened();
  await s.acts.ask("One", { tool: "claude" });
  await until(() => !!server.stream, "asked");
  await s.acts.ask("Two", { tool: "claude" });
  await s.acts.ask("Three", { tool: "claude" });
  assert.deepEqual(s.state.asks.map((a) => !!a.waiting), [false, true, true]);
  s.acts.stopAsk(s.state.asks[1]!.id);
  assert.equal(s.state.asks[1]!.status, "stopped");
  says({ t: "start", ask: ask() });
  says({ t: "failed", ask: ask({ status: "failed", error: "Claude Code is signed out." }) });
  const one = server.stream!;
  server.stream = null;
  one.close();
  await until(() => !!server.stream, "the third is asked when the first has ended");
  assert.equal(s.state.asks[0]!.error, "Claude Code is signed out.");
});

test("stopped before the server had it, it is stopped as soon as it does", async () => {
  const s = await opened();
  await s.acts.ask("One", { tool: "claude" });
  await until(() => !!server.stream, "asked");
  s.acts.stopAsk(s.state.asks[0]!.id);
  assert.ok(!server.calls.some((c) => c.startsWith("DELETE")));
  says({ t: "start", ask: ask() });
  await until(() => server.calls.includes("DELETE dtest/ask/qone1"), "stopped");
});

test("an ask that never got there says why, in its own place", async () => {
  const s = await opened();
  server.next["POST dtest/ask"] = ["down", 400];
  await s.acts.ask("One", { tool: "claude" });
  await until(() => s.state.asks[0]?.status === "failed", "failed");
  assert.match(s.state.asks[0]!.error!, /couldn't be reached/);
  await s.acts.ask("Two", { tool: "claude" });
  await until(() => s.state.asks[1]?.status === "failed", "failed");
  assert.equal(s.state.asks[1]!.error, "No (400)");
});

test("an answer that ended while the page was closed goes on as it opens, once", async () => {
  server.asks = [ask({ status: "done", answer: FRAME })];
  const s = await opened();
  await until(() => s.state.doc.frames.length === 2, "applied on open");
  server.asks = [ask({ status: "done", answer: FRAME, applied: true })];
  await s.save();
  await s.look();
  assert.equal(s.state.doc.frames.length, 2);
});

test("asks belong to the chat that is open; a new one is there from its first ask, and it opens on the newest", async () => {
  server.asks = [ask({ id: "qold1", status: "done", applied: true, at: 1, text: "Old words" }), ask({ id: "qold2", chat: "hlater", status: "done", applied: true, at: 2, text: "Later words" })];
  const s = await opened();
  assert.deepEqual([s.state.chat, s.state.chats.map((c) => c.name)], ["hlater", ["Later words", "Old words"]]);
  s.acts.startChat();
  const fresh = s.state.chat;
  assert.deepEqual([["first", "hlater"].includes(fresh), s.state.chats.length], [false, 2]);
  s.acts.startChat();
  assert.equal(s.state.chat, fresh, "an empty one is new already");
  await s.acts.ask("A third matter", { tool: "claude" });
  assert.deepEqual([s.state.asks.at(-1)!.chat, s.state.chats[0]!.id, s.state.chats[0]!.name], [fresh, fresh, "A third matter"]);
  s.acts.openChat("first");
  assert.equal(s.state.chat, "first");
  assert.equal(await s.acts.nameChat("first", "Beginnings"), true);
  assert.equal(s.state.chats.find((c) => c.id === "first")!.name, "Beginnings");
});

test("a chat deleted takes what waits in it, and what is drawn for it never lands", async () => {
  const s = await opened();
  s.acts.startChat();
  s.acts.openChat("hgone1");
  await s.acts.ask("One", { tool: "claude" });
  await until(() => !!server.stream, "asked");
  server.asks = [ask({ chat: "hgone1" })];
  says({ t: "start", ask: ask({ chat: "hgone1" }) });
  await until(() => s.state.asks[0]!.id === "qone1", "started");
  await s.acts.ask("Two", { tool: "claude" });
  const one = server.stream!;
  server.stream = null;
  assert.equal(await s.acts.removeChat("hgone1"), true);
  assert.deepEqual([s.state.asks, s.state.chats], [[], []]);
  assert.notEqual(s.state.chat, "hgone1");
  try {
    one.enqueue(new TextEncoder().encode(`${JSON.stringify({ t: "done", ask: ask({ chat: "hgone1", status: "done", answer: FRAME }) })}\n`));
    one.close();
  } catch {
    // The page stopped listening.
  }
  await wait(60);
  assert.deepEqual([s.state.doc.frames.length, s.state.asks.length, server.stream], [1, 0, null], "and the one that waited isn't asked");
  server.next["DELETE dtest/chat/first"] = [500];
  assert.equal(await s.acts.removeChat("first"), false, "one that didn't go says so");
});

test("a chat deleted in another window goes here too", async () => {
  server.asks = [ask({ id: "qold1", status: "done", applied: true, at: 1 }), ask({ id: "qold2", chat: "hlater", status: "done", applied: true, at: 2 })];
  const s = await opened();
  server.asks = server.asks.slice(0, 1);
  await s.look();
  assert.deepEqual([s.state.asks.map((a) => a.id), s.state.chats.length], [["qold1"], 1]);
});

test("one answer is taken back and what came after stays; where that can't be, it isn't offered", async () => {
  const s = await opened();
  await s.acts.ask("A card", { tool: "claude" });
  await until(() => !!server.stream, "asked");
  says({ t: "start", ask: ask() });
  says({ t: "done", ask: ask({ status: "done", answer: FRAME }) });
  server.stream!.close();
  await until(() => s.state.doc.frames.length === 2, "landed");
  s.acts.edit("a colour", paint("naaa", { color: "blue" }));
  assert.equal(s.acts.canUndoAsk("qone1"), true);
  const made = s.state.doc.frames[1]!.root.id;
  s.acts.edit("its colour", paint(made, { color: "green" }));
  assert.equal(s.acts.canUndoAsk("qone1"), false, "what it drew was worked on since");
  s.acts.undo();
  s.acts.undoAsk("qone1");
  assert.deepEqual([s.state.doc.frames.length, find(s.state.doc, "naaa")!.style.color, s.acts.canUndoAsk("qone1")], [1, "blue", false]);
  s.acts.undo();
  assert.deepEqual([s.state.doc.frames.length, s.acts.canUndoAsk("qone1")], [2, true], "and that is a step like any other");
});

test("the first answer, which names the design, is taken back after it was called something else", async () => {
  server.design = { ...doc([]), name: "Untitled" };
  const s = await opened();
  await s.acts.ask("A card", { tool: "claude" });
  await until(() => !!server.stream, "asked");
  says({ t: "start", ask: ask() });
  says({ t: "done", ask: ask({ status: "done", answer: FRAME.replace("<div ", `<div data-name="BookingCard" `) }) });
  server.stream!.close();
  await until(() => s.state.doc.name === "Booking card", "named by it");
  s.acts.edit("the name", (d) => ({ ...d, name: "My design" }));
  assert.equal(s.acts.canUndoAsk("qone1"), true);
  s.acts.undoAsk("qone1");
  assert.deepEqual([s.state.doc.frames.length, s.state.doc.name], [0, "My design"], "and keeps the name it was given");
  s.acts.undo();
  s.acts.undo();
  s.acts.undoAsk("qone1");
  assert.deepEqual([s.state.doc.frames.length, s.state.doc.name], [0, "Untitled"], "its own name for it goes with it");
});

test("another window's answer is followed without reading the design again, and can be taken back here once it lands", async () => {
  server.asks = [ask({ answer: FRAME.slice(0, 60) })];
  const s = await opened();
  server.calls.length = 0;
  server.asks = [ask({ answer: FRAME.slice(0, 95) })];
  await s.look();
  assert.deepEqual([s.state.shown.frames.length, server.calls.includes("GET dtest"), server.calls.includes("GET dtest/ask/qone1")], [2, false, true]);
  const before = server.design;
  server.design = { ...paint("naaa", { color: "blue" })(before), rev: before.rev + 1 };
  server.changes = { qone1: { from: before, to: server.design } };
  server.asks = [ask({ status: "done", answer: FRAME, applied: true })];
  await s.look();
  await until(() => s.acts.canUndoAsk("qone1"), "known here");
});

test("what the server wouldn't keep is gone from the window too, not only at the next opening", async () => {
  const s = await opened();
  const long = "x".repeat(5000);
  s.acts.edit("words", (d) => ({ ...d, frames: d.frames.map((f) => ({ ...f, root: { ...f.root, attrs: { title: long } } })) }));
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const r = await real(url, init);
    if (init.method !== "PUT") return r;
    server.design = { ...server.design, frames: server.design.frames.map((f) => ({ ...f, root: { ...f.root, attrs: {} } })) };
    return answer({ design: server.design });
  }) as typeof fetch;
  assert.equal(await s.save(), true);
  assert.deepEqual([s.state.doc.frames[0]!.root.attrs, s.dirty], [{}, false]);
});

test("an answer from before the page was opened is taken back too, by what the server kept", async () => {
  const before = doc();
  server.design = paint("naaa", { color: "blue" })(before);
  server.asks = [ask({ id: "qold1", status: "done", applied: true, at: 1 })];
  server.changes = { qold1: { from: before, to: server.design } };
  const s = await opened();
  await until(() => s.acts.canUndoAsk("qold1"), "known");
  s.acts.undoAsk("qold1");
  assert.equal(find(s.state.doc, "naaa")!.style.color, "red");
});

test("going back to a version keeps the design as it is now first, and is one step to undo", async () => {
  const s = await opened();
  assert.equal(await s.acts.saveVersion(" Good "), true);
  assert.equal(s.state.versions![0]!.name, "Good");
  s.acts.edit("a colour", paint("naaa", { color: "blue" }));
  assert.equal(await s.acts.restoreVersion(s.state.versions![0]!.id), true);
  assert.equal(find(s.state.doc, "naaa")!.style.color, "red");
  assert.deepEqual([s.state.versions!.length, find(server.versions[0]!.design as DesignDoc, "naaa")!.style.color], [2, "blue"], "what was there was saved, and kept");
  s.acts.undo();
  assert.equal(find(s.state.doc, "naaa")!.style.color, "blue");
  server.next["POST dtest/version"] = [413];
  assert.equal(await s.acts.restoreVersion("v0abc"), false);
  assert.equal(find(s.state.doc, "naaa")!.style.color, "blue", "not kept, so not gone back");
});

test("components: made, placed, followed, refused inside themselves, and each step undone", async () => {
  const s = await opened();
  s.acts.makePart("naaa");
  assert.deepEqual([s.state.undoes, s.state.sel.nodes.length < 2, !!find(s.state.doc, "naaa")!.main], ["making a component", true, true]);
  s.acts.placePart("naaa");
  assert.ok(s.state.placing);
  const one = s.state.placing!.make();
  const f = s.state.doc.frames.find((x) => findNode(x.root, "naaa"))!;
  s.acts.edit("a new element", (d) => insert(d, f.root.id, [one]));
  s.acts.edit("a colour", paint("naaa", { color: "teal" }));
  assert.equal(find(s.state.doc, one.id)!.style.color, "teal");
  s.acts.edit("a colour", paint(one.id, { color: "pink" }));
  assert.deepEqual(find(s.state.doc, one.id)!.instance, { main: "naaa", over: { naaa: { style: { color: "pink" } } } });
  s.acts.resetPart(one.id);
  assert.equal(find(s.state.doc, one.id)!.style.color, "teal");
  s.acts.undo();
  assert.equal(find(s.state.doc, one.id)!.style.color, "pink");
  s.acts.undo();
  s.acts.undo();
  assert.deepEqual([find(s.state.doc, one.id)!.style.color, find(s.state.doc, "naaa")!.style.color], ["red", "red"], "the component and its instance in one step");
  const was = s.state.doc;
  s.acts.edit("a move", (d) => insert(d, "naaa", [instanceOf(d, "naaa")!]));
  assert.equal(s.state.doc, was, "not inside itself");
  s.acts.detachPart(one.id);
  assert.equal(find(s.state.doc, one.id)!.instance, undefined);
});

test("lines are read whole however the stream is cut, with CRLF, and a broken one is skipped", async () => {
  const text = `{"t":"start"}\r\n{"t":"te`;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      const all = new TextEncoder().encode(`${text}xt","text":"é✓"}\nnot json\n\n{"t":"done"}`);
      for (let i = 0; i < all.length; i += 7) c.enqueue(all.slice(i, i + 7));
      c.close();
    },
  });
  const got: unknown[] = [];
  for await (const m of lines(body)) got.push(m);
  assert.deepEqual(got, [{ t: "start" }, { t: "text", text: "é✓" }, { t: "done" }]);
});

test("what went wrong is the server's own words, or that it wasn't reached", () => {
  assert.equal(whyNot(new NotOk(400, "Pick a folder.")), "Pick a folder.");
  assert.match(whyNot(new TypeError("Failed to fetch")), /couldn't be reached/);
});

// ── The shelf ──

test("a tile's drawing runs nothing and loads nothing from anywhere", () => {
  const bad = el("nbad", { "background-image": "url(https://x.test/a.png)" }, [
    { ...el("npic"), tag: "img", attrs: { src: "https://x.test/b.png", onerror: "alert(1)" } } as DNode,
    { ...el("nlnk"), tag: "a", attrs: { href: "javascript:alert(1)" } } as DNode,
    { ...el("nscr"), tag: "script", text: "alert(1)" } as DNode,
    { ...el("nsvg"), tag: "path", attrs: { fill: "u\\72l(https://x.test/c.svg)", mask: "image-set('https://x.test/d.png' 1x)" } } as DNode,
    { ...el("nass"), tag: "img", attrs: { src: "asset:agone1" } } as DNode,
  ]);
  const html = coverHtml({ cover: frame("fone", bad), tokens: [], assets: {} } as never);
  assert.ok(html.includes("class=\"f\""));
  assert.doesNotMatch(html, /x\.test|onerror|javascript:|<script|asset:/i);
  assert.equal(coverHtml({ cover: null, tokens: [], assets: {} } as never), "");
});

// ── Use in a thread ──

const thread = (sid: string, o: Partial<RecentSession> = {}): RecentSession => ({ sid, title: sid, invite: `i-${sid}`, role: "owner", openedAt: 1, ...o });

test("this project's threads come first, then the last opened; those that can't be sent to are left out", () => {
  const repo = (path: string) => [{ name: "app", path, live: true }];
  const all = [
    thread("old", { openedAt: 1 }),
    thread("new", { openedAt: 9 }),
    thread("here", { openedAt: 2, repos: repo("C:\\Code\\App\\") }),
    thread("watching", { role: "viewer" }),
    thread("settled", { settledAt: 5, alias: "Shipped card" }),
    thread("parked", { park: {} as never }),
    thread("lead", { openedAt: 3, planned: ["planned"] }),
    thread("planned"),
    thread("gone"),
    thread("linked", { openedAt: 20, parent: "new" }),
  ];
  assert.deepEqual(threadsFor(all, "c:/code/app", { gone: new Set(["gone"]) }).map((r) => r.sid), ["here", "new", "lead", "old", "linked"]);
  assert.equal(threadsFor(all, "c:/code/app", { last: "old" })[0]!.sid, "old", "the one it went to last is first");
  assert.deepEqual(threadsFor(all, undefined, { find: "shipped CARD" }).map((r) => r.sid), ["settled"], "a settled one is found by name");
});

test("a message too long for one goes as a file, with the note and where to look in the message itself", () => {
  assert.deepEqual(inWords("short", "note", "Card"), { text: "short" });
  const long = `note\n\n${"x".repeat(9000)}`;
  const r = inWords(long, "note", "Card");
  assert.equal(r.file, long);
  assert.match(r.text, /^note\n\nBuild Card from the attached design/);
  assert.equal(inWords("short", "", "Card", true).file, "short", "a new thread's is always a file");
  assert.equal(bigTask(inWords("short", "Use it for every trip", "Booking card", true).text), false, "so Friday doesn't share it out among several threads");
  assert.ok(inWords(long, "n".repeat(9000), "Card").text.length <= 7800);
});

test("a design nobody named takes the name of the first thing drawn for it", () => {
  const doc = (name: string, roots: (string | undefined)[]) => ({ name, frames: roots.map((n, i) => ({ id: `f${i}`, name: "Default", x: 0, y: 0, w: 300, h: null, root: { id: `r${i}`, tag: "div", ...(n ? { name: n } : {}), attrs: {}, style: {}, children: [] } })) }) as unknown as DesignDoc;
  const called = (n: string | undefined, before = doc("Untitled", [])) => named(before, { ...doc(before.name, [n]) }, "f0").name;
  assert.equal(called("BookingCard"), "Booking card");
  assert.equal(called("pricing-page"), "Pricing page");
  assert.equal(called("FAQ list"), "FAQ list");
  assert.equal(called(undefined), "Untitled", "nothing to call it by");
  assert.equal(called("BookingCard", doc("Mine", [])), "Mine", "somebody named it");
  assert.equal(called("BookingCard", doc("Untitled", ["Old"])), "Untitled", "it was there before");
});

test("everything selected goes to a thread, in the design's order, and is called what it is", () => {
  const n = (id: string, name: string, children: DNode[] = []): DNode => ({ id, tag: "div", name, attrs: {}, style: {}, children });
  const f = (id: string, name: string, root: DNode) => ({ id, name, x: 0, y: 0, w: 300, h: null, root });
  const d = { frames: [f("fone11", "Card", n("root11", "Card", [n("times1", "Times", [n("slot11", "Slot"), n("slot22", "Slot")]), n("button", "Button")])), f("ftwo22", "Loading", n("root22", "Loading"))] } as unknown as DesignDoc;
  assert.deepEqual(askedOf(d, { nodes: ["button", "slot11", "times1"] }), ["times1", "button"], "what is in another of them goes with it");
  assert.equal(namesOf(d, ["times1", "button"]), "Times and Button");
  assert.equal(namesOf(d, ["slot11", "slot22"]), "2 elements");
  assert.deepEqual(askedOf(d, { frames: ["ftwo22", "fone11"] }), ["fone11", "ftwo22"]);
  assert.equal(namesOf(d, ["fone11", "ftwo22"]), "Card and Loading");
  assert.deepEqual([askedOf(d, { nodes: ["root22"] }), askedOf(d, { nodes: ["gone11"] }), askedOf(d, undefined)], [["ftwo22"], [], []], "a frame's root is the frame");
});

test("a version's small picture is never more than a design's worth of elements, however big its first frame", () => {
  const many = (n: number): DNode => ({ id: `r${n}root`, tag: "div", attrs: {}, style: {}, children: Array.from({ length: n - 1 }, (_, i) => ({ id: `k${n}x${i}`, tag: "p", attrs: {}, style: {}, children: [] })) });
  const f = (n: number) => ({ id: `f${n}rame`, name: "F", x: 0, y: 0, w: 300, h: null, root: many(n) });
  assert.equal(few([f(5000), f(10)])[0]!.root.children.length, 1199);
  assert.deepEqual(few([f(500), f(900), f(20)]).map((x) => x.root.children.length + 1), [500, 20]);
  const small = f(20);
  assert.equal(few([small])[0], small);
});

test("undo takes back what I changed on an instance, and leaves what an agent changed on the same one since", async () => {
  const s = await opened();
  s.acts.makePart("naaa");
  s.acts.edit("words", (d) => ({ ...d, frames: d.frames.map((f) => ({ ...f, root: mapNode(f.root, "naaa", (n) => ({ ...n, children: [el("lone", {}, [{ id: "tone", tag: "#text", text: "Save", attrs: {}, style: {}, children: [] }]), el("ltwo")] })) })) }));
  const one = instanceOf(s.state.doc, "naaa")!;
  s.acts.edit("a new element", (d) => insert(d, d.frames.find((f) => !findNode(f.root, "naaa") || f.root.id !== "naaa")!.root.id, [one]));
  assert.equal(await s.save(), true);
  const inside = (i: number) => find(s.state.doc, one.id)!.children[i]!;
  s.acts.edit("a colour", (d) => setStyle(d, [inside(1).id], { color: "mine" }));
  assert.equal(await s.save(), true);
  // An agent, from its thread: other words, and a colour on the very same instance.
  const agent = async (fn: (d: DesignDoc) => DesignDoc) => {
    server.design = { ...syncParts(server.design, fn(server.design)), rev: server.design.rev + 1 };
    await s.look();
  };
  await agent((d) => setStyle(setText(d, inside(0).id, "Buy"), [inside(0).id], { color: "theirs" }));
  assert.equal(textOf(inside(0)), "Buy");
  s.acts.undo();
  assert.deepEqual([inside(1).style.color, textOf(inside(0)), inside(0).style.color], [undefined, "Buy", "theirs"]);
  s.acts.edit("a gap", paint("naaa", { gap: "1px" }));
  assert.deepEqual([textOf(inside(0)), inside(0).style.color, find(s.state.doc, one.id)!.style.gap], ["Buy", "theirs", "1px"], "and it is said by the instance, so it lasts");
  // Deleted here, its component changed there, and brought back: as its component is by now.
  s.acts.edit("deleting", (d) => remove(d, { frame: d.frames.find((f) => findNode(f.root, one.id))!.id, nodes: [one.id] }));
  assert.equal(await s.save(), true);
  await agent((d) => setStyle(d, ["naaa"], { background: "blue" }));
  s.acts.undo();
  assert.deepEqual([find(s.state.doc, one.id)!.style.background, textOf(inside(0))], ["blue", "Buy"]);
});

test("what would be far more than a design can hold is refused before it is drawn, in words", async () => {
  const s = await opened();
  s.acts.makePart("naaa");
  const into = () => s.state.doc.frames.find((f) => findNode(f.root, "nbbb"))!.root.id;
  s.acts.edit("many", (d) => insert(d, into(), Array.from({ length: 900 }, () => instanceOf(d, "naaa")!)));
  const was = s.state.doc;
  const from = performance.now();
  s.acts.edit("far too many", (d) => insert(d, "naaa", Array.from({ length: 900 }, (_, i) => el(`many${i}`))));
  assert.equal(s.state.doc, was);
  assert.ok(performance.now() - from < 300, "at once");
});
