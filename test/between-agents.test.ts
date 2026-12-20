// Between agents (agent coordination, task 7): what the chat's Between agents card shows for a group of linked threads, read from the group's root
// log and each member's own (group-run.ts betweenOf): the agreements, the held files, and the latest of what passed between them.
import assert from "node:assert/strict";
import test from "node:test";
import { betweenOf } from "../src/group-run.js";
import type { SessionEvent } from "../src/types.js";

const friday = { id: "friday", name: "Friday", kind: "system" as const };
const evs = (bodies: object[], ts0 = 1000): SessionEvent[] => bodies.map((body, i) => ({ seq: i + 1, ts: ts0 + i * 1000, actor: friday, body }) as unknown as SessionEvent);
const peer = (sid: string, title: string) => ({ sid, title, lane: "main", name: "Claude Code" });

const root = evs([
  { type: "agreement.made", id: "a1", title: "Apply response", terms: "POST /discounts/apply returns { code, amount, valid }", files: ["api/discounts/"], between: ["api", "ui"] },
  { type: "agreement.made", id: "a1", title: "Apply response", terms: "POST /discounts/apply returns { code, amount, valid }", files: ["api/discounts/"], between: ["api", "ui"] },
  { type: "agreement.made", id: "a2", title: "Error wording", terms: 'An expired code reads "This code has expired"', files: ["web/checkout/"], between: ["api", "ui"] },
  { type: "agreement.proposed", id: "p1", title: "Amount in cents", terms: "amount is an integer number of cents", files: ["api/discounts/apply.js"], from: "api", fromTitle: "Backend API", to: ["ui"] },
  { type: "agreement.broken", id: "a2", sid: "ui", title: "Checkout UI", file: "web/checkout/Coupon.tsx", why: 'it says "Coupon expired"' },
  { type: "group.watch", sid: "ui", title: "Checkout UI", kind: "claim", detail: "api/discounts/apply.js · Backend API" },
  { type: "group.watch", sid: "ui", title: "Checkout UI", kind: "finished" },
]);
const api = evs([], 5000);
const ui = evs(
  [
    { type: "peer.sent", to: peer("api", "Backend API"), text: "What does apply return?\nThe field needs it.", held: false, ask: "q1" },
    // The answer is kept in the asker's own log.
    { type: "peer.answer", re: "q1", from: peer("api", "Backend API"), text: "{ code, amount, valid }" },
    { type: "peer.sent", to: peer("api", "Backend API"), text: "The coupon field is in", held: false },
    { type: "peer.sent", to: peer("elsewhere", "Not linked"), text: "hello", held: false },
  ],
  9000,
);

const view = () =>
  betweenOf("root", [
    { sid: "root", title: "Ship discount codes", events: root },
    { sid: "api", title: "Backend API", events: api, held: { paths: ["api/discounts/"], why: "the apply endpoint" }, owns: ["api/discounts/", "api/discounts.test.js"] },
    { sid: "ui", title: "Checkout UI", events: ui, owns: [] },
  ]);

test("the agreements are the group's, newest first, with the threads' names", () => {
  const v = view()!;
  assert.deepEqual(
    v.agreements.map((a) => [a.title, a.status]),
    [
      ["Amount in cents", "proposed"],
      ["Error wording", "broken"],
      ["Apply response", "agreed"],
    ],
  );
  assert.equal(v.names.api, "Backend API");
  assert.equal(v.names.ui, "Checkout UI");
});

test("held files: each member's hold and its unfinished task's files, once each, with who", () => {
  assert.deepEqual(view()!.holds, [
    { path: "api/discounts/", title: "Backend API", why: "the apply endpoint", sid: "api" },
    { path: "api/discounts.test.js", title: "Backend API", why: "its task", sid: "api" },
  ]);
});

test("latest: proposals, breaks, claims and asks between members, one line each, newest first; nothing to a thread outside", () => {
  const v = view()!;
  const texts = v.latest.map((l) => l.text);
  assert.deepEqual(texts, [
    "Checkout UI told Backend API: The coupon field is in",
    "Checkout UI asked Backend API: What does apply return? · answered",
    "Checkout UI went to change api/discounts/apply.js, held by Backend API",
    "Checkout UI broke error wording in web/checkout/Coupon.tsx",
    "Backend API proposed amount in cents",
    "Friday agreed error wording between Backend API and Checkout UI",
    "Friday agreed apply response between Backend API and Checkout UI",
  ]);
  assert.equal(v.total, 7);
  assert.ok(v.latest[0]!.at > v.latest[1]!.at);
  assert.ok(!texts.some((t) => /Not linked|finished/.test(t)));
});

test("answers, and a break kept by its breaker, are lines too; a keep with nothing broken is not", () => {
  const more = evs([
    ...root.map((e) => e.body),
    { type: "agreement.answered", id: "p1", by: "root", byTitle: "Ship discount codes", answer: "accept", forThread: "ui" },
    { type: "agreement.kept", id: "a2", sid: "ui" },
    { type: "agreement.kept", id: "a1", sid: "api" },
  ]);
  const v = betweenOf("root", [{ sid: "root", title: "Ship discount codes", events: more }, { sid: "ui", title: "Checkout UI", events: [] }])!;
  assert.equal(v.latest[0]!.text, "Checkout UI fixed error wording");
  assert.equal(v.latest[1]!.text, "Ship discount codes accepted amount in cents for Checkout UI");
  assert.ok(!v.latest.some((l) => /apply response$/.test(l.text) && /fixed/.test(l.text)));
  assert.equal(v.agreements.find((a) => a.id === "a2")!.status, "agreed");
});

test("a group with nothing between its threads has no section", () => {
  assert.equal(betweenOf("root", [{ sid: "root", title: "Root", events: evs([]) }, { sid: "ui", title: "UI", events: [] }]), null);
});

test("an acronym stays as written in a line", () => {
  const v = betweenOf("root", [{ sid: "root", title: "Root", events: evs([{ type: "agreement.proposed", id: "p", title: "API shape", terms: "x", files: [], from: "ui", fromTitle: "UI", to: ["root"] }]) }])!;
  assert.equal(v.latest[0]!.text, "UI proposed API shape");
});

test("a break fixed by the thread that broke it last is a line, as the agreement goes back to agreed; a keep by an earlier breaker is not", () => {
  const more = evs([
    ...root.map((e) => e.body),
    { type: "agreement.broken", id: "a2", sid: "api", title: "Backend API", file: "api/discounts/errors.js", why: "it says Expired" },
    { type: "agreement.kept", id: "a2", sid: "ui" },
    { type: "agreement.kept", id: "a2", sid: "api" },
  ]);
  const v = betweenOf("root", [{ sid: "root", title: "Root", events: more }, { sid: "ui", title: "Checkout UI", events: [] }, { sid: "api", title: "Backend API", events: [] }])!;
  assert.equal(v.latest[0]!.text, "Backend API fixed error wording");
  assert.ok(!v.latest.some((l) => l.text === "Checkout UI fixed error wording"));
  assert.equal(v.agreements.find((a) => a.id === "a2")!.status, "agreed");
});

test("each line says which thread did it, so the card can put its computer beside it", () => {
  const v = view()!;
  const by = Object.fromEntries(v.latest.map((l) => [l.text, l.sid]));
  assert.equal(by["Checkout UI told Backend API: The coupon field is in"], "ui");
  assert.equal(by["Checkout UI broke error wording in web/checkout/Coupon.tsx"], "ui");
  assert.equal(by["Backend API proposed amount in cents"], "api");
  assert.equal(by["Friday agreed apply response between Backend API and Checkout UI"], undefined);
});

test("where each thread runs: its computer's name, another of yours by id, none when its runner never said", () => {
  const v = betweenOf("root", [
    { sid: "root", title: "Root", events: root, where: { machine: "MacM4" } },
    { sid: "api", title: "Backend API", events: api, where: { machine: "MacM4" } },
    { sid: "ui", title: "Checkout UI", events: ui, where: { machine: "Mac-mini", computer: "dev-2" } },
    { sid: "old", title: "Old", events: [], where: {} },
  ])!;
  assert.deepEqual(v.where, { root: { machine: "MacM4" }, api: { machine: "MacM4" }, ui: { machine: "Mac-mini", computer: "dev-2" } });
  assert.equal(view()!.where, undefined);
});

test("the card's chips: this computer always online, another of yours online while it is linked now, its label when it has no name", async () => {
  const { placesOf } = await import("../src/client/between-agents.js");
  const where = { a: { machine: "MacM4" }, b: { machine: "Mac-mini", computer: "dev-2" }, c: { computer: "dev-3" }, d: { computer: "dev-4" } };
  const p = placesOf(where, [{ id: "dev-2", label: "Mac mini" }, { id: "dev-3", label: "Studio" }]);
  assert.deepEqual(p.a, { name: "MacM4", linked: false, online: true });
  assert.deepEqual(p.b, { name: "Mac-mini", linked: true, online: true });
  assert.deepEqual(p.c, { name: "Studio", linked: true, online: true });
  assert.deepEqual(p.d, { name: "Another computer", linked: true, online: false });
  assert.deepEqual(placesOf(undefined, null), {});
});

test("a split's card holds only its own threads, and waits until something has passed between them", async () => {
  const { onlyThreads, nothingBetween } = await import("../src/client/between-agents.js");
  const view = {
    tasks: [{ title: "A", sid: "a" }, { title: "B", sid: "b" }, { title: "Old", sid: "old" }],
    between: {
      agreements: [{ id: "x", title: "API", status: "agreed", between: ["old"], seq: 1 }],
      holds: [{ path: "src/x.ts", title: "Old", sid: "old" }],
      latest: [{ at: 1, text: "old said hi", sid: "old" }],
      total: 1,
      names: { a: "A", b: "B", old: "Old" },
    },
  } as never;
  const mine = onlyThreads(view, ["a", "b"]);
  assert.deepEqual((mine as { tasks: { sid: string }[] }).tasks.map((t) => t.sid), ["a", "b"]);
  assert.equal(nothingBetween(mine), true);
  assert.equal(nothingBetween(onlyThreads(view, ["old"])), false);
  assert.equal(nothingBetween(view), false);
});
