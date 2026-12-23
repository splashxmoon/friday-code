// A design's chats, its versions and the pictures asks are sent with (designs.ts): kept, named, found again, and deleted with nothing
// left behind. What was asked before there were several chats is in the first.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import type { Redis } from "ioredis";
import RedisMock from "ioredis-mock";
import type { Blobs } from "../src/blobs.js";
import { chatName, chatsOf, FIRST_CHAT, type DesignAsk, type DesignDoc, type DesignFrame, type DesignVersion } from "../src/design-model.js";
import { readAnswer } from "../src/design-answer.js";
import { AUTO_VERSIONS, designRoutes, Designs, MAX_ASKS, MAX_CHATS, shortAnswer, type DesignHost } from "../src/designs.js";

let port = 47_710;
const redis = () => new (RedisMock as unknown as new (o: object) => Redis)({ port: port++ });
const shelf = (kept = new Map<string, Buffer>()): Blobs & { kept: Map<string, Buffer> } => ({
  kind: "disk",
  kept,
  put: async (k, b) => void kept.set(k, b),
  get: async (k) => kept.get(k) ?? null,
  removeAll: async (p) => [...kept.keys()].forEach((k) => (k === p || k.startsWith(`${p}/`)) && kept.delete(k)),
});
const frame = (id: string, color = "red"): DesignFrame => ({ id, name: id, x: 0, y: 0, w: 320, h: null, root: { id: `n${id}`, tag: "div", attrs: {}, style: { color }, children: [] } });
const png = (n: number) => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, n)]).toString("base64")}`;
const askOf = (id: string, over: Partial<DesignAsk> = {}): DesignAsk => ({ id, text: `Ask ${id}`, tool: "claude", status: "working", answer: "", at: Date.now(), ...over });
const FRAME = '<say>Here it &lt;is&gt;.</say><frame name="Sold &amp; out" w="320" h="90"><div data-name="Card"><p>Sold out</p></div></frame><edit node="nfone"><section data-name="Row" style="color:blue">x</section></edit>';
async function asked(d: Designs, id: string, ask: DesignAsk, answer = "<say>Done</say>", applied = true) {
  assert.ok(await d.begin(id, ask));
  await d.run(id, ask, async () => ({ text: answer }));
  if (applied) await d.applied(id, ask.id);
}
const made = async (o: object = { frames: [frame("fone")] }) => {
  const r = redis();
  const files = shelf();
  const d = new Designs(r, "w1:", files);
  return { r, files, d, id: (await d.create(o, "u1")).id };
};

// ── Chats ──

test("a chat goes by the first thing asked in it, in a few words, until it is named", async () => {
  assert.equal(chatName(undefined), "New chat");
  assert.equal(chatName("  Time \n slots "), "Time slots");
  assert.equal(chatName("Make the time slots and the price easier to read on a small phone"), "Make the time slots and the price easier to…");
  const { d, id } = await made();
  await asked(d, id, askOf("qone1", { at: 10 }));
  await asked(d, id, askOf("qtwo1", { at: 20, chat: "hsecond", text: "A dark one" }));
  await asked(d, id, askOf("qthree", { at: 30, text: "And smaller" }));
  assert.deepEqual(await d.chats(id), [{ id: FIRST_CHAT, name: "Ask qone1", at: 30, asks: 2 }, { id: "hsecond", name: "A dark one", at: 20, asks: 1 }], "what says no chat is in the first");
  await d.nameChat(id, "hsecond", "  Night \n mode ");
  assert.deepEqual((await d.chats(id))[1], { id: "hsecond", name: "Night mode", named: true, at: 20, asks: 1 });
  await d.nameChat(id, "hsecond", "");
  assert.equal((await d.chats(id))[1]!.name, "A dark one", "an empty name goes back");
  await d.nameChat(id, "hempty", "Later");
  assert.deepEqual((await d.chats(id))[0], { ...(await d.chats(id))[0]!, id: "hempty", name: "Later", asks: 0 });
  assert.deepEqual(chatsOf([]), []);
});

test("every ask stays in its chat: older ones keep what the chat shows, and one not yet on the board all of it", async () => {
  const { d, id, r } = await made();
  await asked(d, id, askOf("qfirst", { at: 1 }), FRAME);
  await asked(d, id, askOf("qwaits", { at: 2 }), FRAME, false);
  for (let i = 0; i < 45; i++) await asked(d, id, askOf(`q${i}xyz`, { at: 100 + i }), FRAME);
  const all = await d.asks(id);
  assert.equal(all.length, 47);
  assert.equal(all[1]!.answer, FRAME, "it still has to go on the board");
  assert.equal(all.at(-1)!.answer, FRAME);
  assert.ok(all[0]!.answer.length < FRAME.length);
  const [short, whole] = [all[0]!.answer, FRAME].map((x) => readAnswer(x, new Set(["nfone"])));
  assert.deepEqual([short!.say, short!.frames.map((f) => [f.name, f.w, f.h, f.whole]), short!.edits.map((e) => [e.node, e.root?.name])], [whole!.say, whole!.frames.map((f) => [f.name, f.w, f.h, f.whole]), whole!.edits.map((e) => [e.node, e.root?.name])], "the chat reads the same");
  assert.equal(shortAnswer(short ? all[0]!.answer : ""), all[0]!.answer, "cut once, it stays as it is");
  assert.equal(await r.hlen(`w1:design-asks:${id}`), 47);
});

test("a design full of asks or chats says so, and lets nothing go", async () => {
  const { d, id, r } = await made();
  const fill = (n: number, chat: (i: number) => string | undefined) => r.hset(`w1:design-asks:${id}`, Object.fromEntries(Array.from({ length: n }, (_, i) => [`q${i}abc`, JSON.stringify({ id: `q${i}abc`, text: "x", tool: "claude", status: "done", applied: true, short: true, at: i, ...(chat(i) ? { chat: chat(i) } : {}) })])));
  await fill(MAX_CHATS, (i) => `h${i}abc`);
  await assert.rejects(d.begin(id, askOf("qnew1", { chat: "hnewone" })), /200 chats, which is the most/);
  assert.ok(await d.begin(id, askOf("qnew1", { chat: "h3abc" })), "one that is there goes on");
  await d.stop(id, "qnew1");
  await fill(MAX_ASKS, () => undefined);
  await assert.rejects(d.begin(id, askOf("qnew2")), /1000 asks, which is the most/);
  assert.ok((await d.briefs(id)).length >= MAX_ASKS);
});

test("a chat deleted takes its asks, their pictures and what is being drawn for it, and nothing of another", async () => {
  const { d, id, r, files } = await made();
  const [mine, shared] = [await d.addPicture(id, png(1)), await d.addPicture(id, png(2))];
  await asked(d, id, askOf("qkeep", { pictures: [shared] }));
  await asked(d, id, askOf("qgone", { chat: "hgone", pictures: [mine, shared] }));
  await d.nameChat(id, "hgone", "Old");
  const ask = askOf("qruns", { chat: "hgone" });
  await d.begin(id, ask);
  let stopped = false;
  const run = d.run(id, ask, (_on, signal) => new Promise((_, no) => signal.addEventListener("abort", () => ((stopped = true), no(new Error("stopped"))))));
  await d.removeChat(id, "hgone");
  await run;
  assert.ok(stopped);
  assert.deepEqual((await d.asks(id)).map((a) => a.id), ["qkeep"], "nothing of it comes back when its run ends");
  assert.deepEqual((await d.chats(id)).map((c) => c.id), [FIRST_CHAT]);
  for (const k of ["asks", "answers", "applied"]) assert.ok((await r.hkeys(`w1:design-${k}:${id}`)).every((x) => x === "qkeep"), k);
  assert.deepEqual((await d.pictures(id, [mine, shared])).map((p) => p.id), [shared]);
  assert.ok(![...files.kept.keys()].some((k) => k.endsWith(mine)));
  assert.ok(await d.begin(id, askOf("qnext")), "the next can be asked");
  await d.stop(id, "qnext");
});

// ── Versions ──

const change = async (d: Designs, id: string, color: string) => {
  const cur = (await d.get(id))!;
  const r = await d.save(id, cur.rev, { ...cur, frames: [frame("fone", color)] });
  assert.ok(r.ok);
};
const colorOf = async (d: Designs, id: string, v: DesignVersion) => (await d.version(id, v.id))!.design.frames[0]!.root.style.color;

test("an answer that went on is a version, and so is the design as it was before it when that was changed by hand", async () => {
  const { d, id } = await made();
  const ask = askOf("qone1", { text: "Make it blue" });
  await d.begin(id, ask);
  await d.keepVersion(id, { why: "before", ask });
  await d.run(id, ask, async () => ({ text: "<say>ok</say>" }));
  const before = (await d.get(id))!;
  await change(d, id, "blue");
  const c = { from: before, to: (await d.get(id))! };
  assert.deepEqual(await d.applied(id, "qone1", c), { first: true });
  assert.deepEqual(await d.applied(id, "qone1", c), { first: false });
  const all = await d.versions(id);
  assert.deepEqual(all.map((v) => [v.why, v.ask, v.text, v.frames]), [["answer", "qone1", "Make it blue", 1], ["before", "qone1", "Make it blue", 1]], "once, though two windows said it");
  assert.deepEqual([await colorOf(d, id, all[0]!), await colorOf(d, id, all[1]!)], ["blue", "red"]);
  await d.keepVersion(id, { why: "before", ask: askOf("qtwo1") });
  assert.equal((await d.versions(id)).length, 2, "nothing was done since");
  assert.deepEqual((await d.versions(id))[0]!.before, ["qtwo1"], "and that one is what is before it");
  const back = (await d.changes(id, ["qone1", "qnope"])).qone1!;
  assert.deepEqual([back.from.frames[0]!.root.style.color, back.to.frames[0]!.root.style.color], ["red", "blue"]);
  assert.ok(!("file" in all[0]!) && !("assets" in all[0]!), "where it is kept is nobody's business");
});

test("versions are kept, named, deleted and gone back to; those kept by themselves make room for one another, never those the person kept", async () => {
  const { d, id, files } = await made();
  const mine = (await d.keepVersion(id, { why: "saved", name: " Before \n launch " }))!;
  assert.equal(mine.name, "Before launch");
  for (let i = 0; i < AUTO_VERSIONS + 5; i++) {
    await change(d, id, `rgb(${i},0,0)`);
    await d.keepVersion(id, { why: "back" });
  }
  const all = await d.versions(id);
  assert.equal(all.length, AUTO_VERSIONS + 1);
  assert.equal(all.at(-1)!.id, mine.id);
  assert.equal(await colorOf(d, id, all.at(-1)!), "red");
  assert.equal([...files.kept.keys()].filter((k) => k.startsWith(`design-${id}/v`)).length, AUTO_VERSIONS + 1, "what was let go is off the disk");
  assert.ok(await d.nameVersion(id, all[0]!.id, "Good"));
  assert.equal((await d.versions(id))[0]!.name, "Good");
  assert.ok(await d.removeVersion(id, mine.id));
  assert.equal(await d.version(id, mine.id), null);
  assert.equal(await d.removeVersion(id, mine.id), false);
  assert.equal(await d.nameVersion(id, mine.id, "x"), false);
});

test("two versions that are the same design share one file, which goes with the last of them", async () => {
  const { d, id, files } = await made();
  const a = (await d.keepVersion(id, { why: "saved" }))!;
  const b = (await d.keepVersion(id, { why: "saved", name: "Same" }))!;
  const kept = () => [...files.kept.keys()].filter((k) => k.startsWith(`design-${id}/v`)).length;
  assert.equal(kept(), 1);
  await d.removeVersion(id, a.id);
  assert.deepEqual([kept(), await colorOf(d, id, b)], [1, "red"]);
  await d.removeVersion(id, b.id);
  assert.equal(kept(), 0);
});

test("a design deleted leaves nothing of its chats, versions or pictures", async () => {
  const { d, id, r, files } = await made();
  await d.addPicture(id, png(1));
  await d.nameChat(id, "hnamed", "x");
  await d.keepVersion(id, { why: "saved" });
  await d.remove(id);
  assert.deepEqual((await r.keys("w1:*")).filter((k) => k.includes(id)), []);
  assert.deepEqual([...files.kept.keys()], []);
  await assert.rejects(d.keepVersion(id, { why: "saved" }), /isn't here any more/);
  await assert.rejects(d.nameChat(id, "hnamed", "x"), /isn't here any more/);
});

// ── Over the wire ──

async function serve(t: TestContext, host: DesignHost) {
  const designs = new Designs(redis(), "w1:", shelf());
  const server = http.createServer((req, res) => void designRoutes({ context: async () => ({ me: { id: "u1", name: "Me" } as never, t: { designs } }), host: () => host, local: true }, req, res, new URL(req.url!, "http://x")));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => (await designs.close(), server.closeAllConnections(), await new Promise((ok) => server.close(ok))));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/design`;
  const raw = (method: string, p: string, body?: unknown) => fetch(url + p, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const call = async (method: string, p: string, body?: unknown) => ((r) => r.json().then((b) => ({ status: r.status, body: b as Record<string, any> })))(await raw(method, p, body));
  return { designs, raw, call };
}

test("the routes of chats, versions and pictures", async (t) => {
  const prompts: string[] = [];
  const { designs, raw, call } = await serve(t, async (_m, p) => (prompts.push(String(p.prompt)), { text: "<say>Answered well</say>" }));
  const d = (await call("POST", "", { frames: [frame("fone")] })).body.design as DesignDoc;
  const pic = await call("POST", `/${d.id}/picture`, { data: png(3) });
  assert.equal(pic.status, 201);
  const shown = await raw("GET", `/${d.id}/picture/${pic.body.id}`);
  assert.deepEqual([shown.status, shown.headers.get("content-type"), shown.headers.get("x-content-type-options"), (await shown.arrayBuffer()).byteLength], [200, "image/png", "nosniff", 48]);
  assert.equal((await raw("GET", `/${d.id}/picture/rnotthere`)).status, 404);
  assert.equal((await call("POST", `/${d.id}/picture`, { data: `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64")}` })).status, 400, "a tool can't look at one");
  const say = async (body: object) => ((await raw("POST", `/${d.id}/ask`, { tool: "claude", ...body })).text()).then((x) => x.trim().split("\n").map((l) => JSON.parse(l) as { t: string; ask: DesignAsk }).at(-1)!.ask);
  const one = await say({ text: "First things", pictures: [pic.body.id] });
  assert.deepEqual([one.chat, one.pictures], [undefined, [pic.body.id]]);
  const two = await say({ text: "Another matter", chat: "hother" });
  assert.equal(two.chat, "hother");
  assert.doesNotMatch(prompts.at(-1)!, /First things/, "another chat's is nothing to it");
  await say({ text: "Go on", chat: "hother" });
  assert.match(prompts.at(-1)!, /Another matter/);
  assert.equal((await call("POST", `/${d.id}/ask`, { text: "x", tool: "claude", pictures: ["rgone1"] })).status, 400);
  assert.deepEqual(((await call("GET", `/${d.id}/chat`)).body.chats as { id: string }[]).map((c) => c.id), ["hother", FIRST_CHAT]);
  assert.equal((await call("PUT", `/${d.id}/chat/hother`, { name: "Colours" })).body.chats[0].name, "Colours");
  assert.equal(((await call("GET", `/${d.id}/rev`)).body.chats as unknown[]).length, 2);
  assert.equal((await call("GET", `/${d.id}`)).body.chats[0].name, "Colours");
  assert.deepEqual(((await call("DELETE", `/${d.id}/chat/hother`)).body.chats as { id: string }[]).map((c) => c.id), [FIRST_CHAT]);

  const kept = await call("POST", `/${d.id}/version`, { name: "Mine", why: "answer" });
  assert.deepEqual([kept.status, kept.body.versions[0].why, kept.body.versions[0].name], [201, "saved", "Mine"], "a page can't say it was an answer");
  const v = kept.body.versions[0].id as string;
  assert.equal((await call("GET", `/${d.id}/version/${v}`)).body.design.frames[0].id, "fone");
  assert.equal((await call("PUT", `/${d.id}/version/${v}`, { name: "Ours" })).body.versions[0].name, "Ours");
  await call("POST", `/${d.id}/ask/${one.id}/applied`, { change: { from: d, to: { ...d, frames: [{ ...frame("fone"), root: { ...frame("fone").root, attrs: { onclick: "alert(1)" }, style: { "background-image": "url(https://x.test)" } } }] } } });
  const c = (await call("GET", `/${d.id}/changes?asks=${one.id},nope`)).body.changes[one.id];
  assert.deepEqual([c.to.frames[0].root.attrs, c.to.frames[0].root.style], [{}, {}], "as clean as a design is");
  assert.ok(!((await call("DELETE", `/${d.id}/version/${v}`)).body.versions as { id: string }[]).some((x) => x.id === v));
  for (const m of ["GET", "PUT", "DELETE"]) assert.equal((await call(m, `/${d.id}/version/${v}`, m === "PUT" ? { name: "x" } : undefined)).status, 404);
  assert.equal((await designs.versions(d.id))[0]!.why, "answer");
});
