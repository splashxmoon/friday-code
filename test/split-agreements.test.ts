// Friday drafts agreements when it splits (agent coordination, Task 6): the plan card lists the shapes the threads share, and pressing
// Start makes them agreed between the threads as they start.
import assert from "node:assert/strict";
import test from "node:test";
import { agreementsOf, agreementsText } from "../src/agreements.js";
import { GroupWatch, type GroupDeps } from "../src/group-run.js";
import { project } from "../src/session/projection.js";
import { ASK_MAX, cleanAgreements, draftedMade, draftsWaiting, type SplitThread } from "../src/thread-split.js";
import { MAIN_LANE, type ActorRef, type EventBody, type SessionEvent } from "../src/types.js";

const titles = ["Server", "Client", "Docs"];

test("cleanAgreements keeps one naming two of the split's threads, drops one naming one, and keeps as many as a split may have threads", () => {
  const out = cleanAgreements(
    [
      { title: "Apply response", terms: "POST /apply returns { ok, total }", files: ["./src/api.ts", "web\\checkout\\"], between: ["Server", "Client"] },
      { title: "Alone", terms: "Only the server", files: ["src/a.ts"], between: ["Server"] },
      { title: "Nobody", terms: "Names threads not in the split", files: [], between: ["Server", "Elsewhere"] },
      { title: "", terms: "No title", between: ["Server", "Client"] },
    ],
    titles,
  );
  assert.deepEqual(out, [{ title: "Apply response", terms: "POST /apply returns { ok, total }", files: ["src/api.ts", "web/checkout/"], between: ["Server", "Client"] }]);
  // Paths made relative to the thread's own copy; ones still absolute or up out of the repo are dropped.
  const paths = cleanAgreements([{ title: "T", terms: "x", files: ["/work/repo/src/a.ts", "/etc/passwd", "../other/b.ts", "C:\\x\\y.ts"], between: ["Server", "Docs"] }], titles, ["/work/repo"]);
  assert.deepEqual(paths[0]!.files, ["src/a.ts"]);
  // Limits: title 80, terms 1,500, at most ASK_MAX: ten threads' worth were cut to six (Arun, 2026-12-22: "WHY ARE WE CAPPING").
  assert.equal(cleanAgreements(Array.from({ length: 10 }, (_, i) => ({ title: `A${i}`, terms: "x", files: ["src/a.ts"], between: ["Server", "Client"] })), titles).length, 10);
  const many = cleanAgreements(Array.from({ length: ASK_MAX + 3 }, (_, i) => ({ title: `A${i} ${"t".repeat(100)}`, terms: "x".repeat(2000), files: ["src/a.ts"], between: ["Server", "Client"] })), titles);
  assert.equal(many.length, ASK_MAX);
  assert.equal(many[0]!.title.length, 80);
  assert.equal(many[0]!.terms.length, 1500);
  assert.deepEqual(cleanAgreements("nope", titles), []);
  // No file inside the repo: dropped, as propose_agreement refuses it.
  assert.deepEqual(cleanAgreements([{ title: "T", terms: "x", files: [], between: ["Server", "Client"] }, { title: "U", terms: "x", files: ["/etc/hosts"], between: ["Server", "Client"] }, { title: "V", terms: "x", between: ["Server", "Client"] }], titles), []);
});

const threads: SplitThread[] = [
  { title: "Server", task: "The apply endpoint", does: "Apply endpoint" },
  { title: "Client", task: "The apply button", does: "Apply button" },
];
const drafted = [
  { title: "Apply response", terms: "POST /apply returns { ok, total }", files: ["src/api.ts"], between: ["Server", "Client"] },
  { title: "Error wording", terms: "Errors read 'Couldn't apply: <why>'", files: ["src/errors.ts"], between: ["Client", "Server"] },
];
const log = (bodies: EventBody[]): SessionEvent[] => bodies.map((body, i) => ({ seq: i + 1, ts: 1000 + i, actor: { id: "local", name: "Me", kind: "human" }, body }) as SessionEvent);
const started = (sid: string, title: string): EventBody => ({ type: "thread.started", sid, title, tool: "claude", invite: "i", fromName: "Claude Code", split: "s1" });

test("a split started with two drafted agreements makes both agreed between the started threads, once", () => {
  const before: EventBody[] = [{ type: "split.proposed", id: "s1", fromLane: "main", fromName: "Claude Code", threads, agreements: drafted }, { type: "split.answered", id: "s1", answer: "start" }];
  // Nothing yet while only one of the two has started; the brief still names them by title.
  const one = log([...before, started("sidA", "Server")]);
  assert.deepEqual(draftedMade(one), []);
  assert.match(agreementsText(draftsWaiting(one)), /"Apply response" \(Server, Client\): POST \/apply/);
  const both = [...before, started("sidA", "Server"), started("sidB", "Client")];
  const made = draftedMade(log(both));
  assert.equal(made.length, 2);
  const after = log([...both, ...made]);
  const list = agreementsOf(after);
  assert.deepEqual(
    list.map((a) => [a.title, a.status, a.by, [...a.between].sort()]).sort(),
    [
      ["Apply response", "agreed", "friday", ["sidA", "sidB"]],
      ["Error wording", "agreed", "friday", ["sidA", "sidB"]],
    ],
  );
  assert.deepEqual(draftedMade(after), [], "written once");
  assert.deepEqual(draftsWaiting(after), [], "made ones aren't drafts any more");
});

test("a thread renamed on Start keeps its drafted agreements", () => {
  const renamed: SplitThread[] = [{ ...threads[0]!, title: "API" }, threads[1]!];
  const ev = log([{ type: "split.proposed", id: "s1", fromLane: "main", fromName: "Claude Code", threads, agreements: drafted }, { type: "split.answered", id: "s1", answer: "start", threads: renamed }, started("sidA", "API"), started("sidB", "Client")]);
  assert.equal(draftedMade(ev).length, 2);
});

test("a dismissed split, or one done here, writes no agreement", () => {
  for (const answer of ["dismissed", "here"] as const) {
    const ev = log([{ type: "split.proposed", id: "s1", fromLane: "main", fromName: "Claude Code", threads, agreements: drafted }, { type: "split.answered", id: "s1", answer }]);
    assert.deepEqual(draftedMade(ev), [], answer);
    assert.deepEqual(draftsWaiting(ev), [], answer);
  }
  // Not answered yet: nothing either.
  assert.deepEqual(draftedMade(log([{ type: "split.proposed", id: "s1", fromLane: "main", fromName: "Claude Code", threads, agreements: drafted }])), []);
});

test("in the app: start_session's drafted agreements reach the card, and Start makes them agreed between the started threads", async (t) => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { createApp } = await import("../src/app.js");
  const { localKV } = await import("../src/local/kv.js");
  const { NO_MODELS } = await import("../src/local/no-models.js");
  const had = { mine: process.env.FRIDAY_MINE, dry: process.env.FRIDAY_TEAMMATES_DRY };
  t.after(() => {
    for (const [k, v] of [["FRIDAY_MINE", had.mine], ["FRIDAY_TEAMMATES_DRY", had.dry]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });
  process.env.FRIDAY_MINE = "1";
  process.env.FRIDAY_TEAMMATES_DRY = "1";
  const home = await mkdtemp(path.join(tmpdir(), "friday-split-agreements-"));
  const kv = await localKV(home);
  const app = await createApp({ port: 0, redisUrl: "", prefix: "friday:", secret: "s", driverGraceMs: 15_000, llm: NO_MODELS, dataDir: path.join(home, "uploads"), local: { redis: kv.redis, sub: kv.sub, user: { id: "local", name: "Me" } }, teammatesHome: home });
  t.after(async () => (await app.close(), await kv.close(), await rm(home, { recursive: true, force: true })));
  const post = <T>(url: string, body: unknown) => fetch(`${app.url}${url}`, { method: "POST", headers: { "Content-Type": "application/json", "x-friday-local": "1" }, body: JSON.stringify(body) }).then((r) => r.json() as Promise<T>);
  const me = { id: "local", name: "Me", kind: "human" } as const;
  const split = async () => {
    const { sessionId: sid } = await post<{ sessionId: string }>("/api/sessions", { title: "Apply a coupon" });
    const asked = await app.mesh.call(sid, MAIN_LANE, "start_session", { threads: [{ title: "Server", task: "The apply endpoint" }, { title: "Client", task: "The apply button" }], agreements: [...drafted, { title: "Alone", terms: "x", between: ["Server"] }] });
    assert.ok(!asked.isError, asked.output);
    assert.match(asked.output, /Drafted agreements kept: Apply response, Error wording\. Dropped .*: Alone\./);
    const card = (await app.store.events(sid)).find((e) => e.body.type === "split.proposed");
    assert.ok(card?.body.type === "split.proposed");
    assert.deepEqual(card.body.agreements?.map((a) => a.title), ["Apply response", "Error wording"], "the one naming one thread is dropped");
    return { sid, id: card.body.id };
  };
  const a = await split();
  assert.ok((await app.core.handle(a.sid, me, { type: "split.act", action: "start", id: a.id })).ok);
  let made: SessionEvent[] = [];
  for (let i = 0; i < 100 && made.length < 2; i++) {
    made = (await app.store.events(a.sid)).filter((e) => e.body.type === "agreement.made");
    if (made.length < 2) await new Promise((r) => setTimeout(r, 100));
  }
  const kids = (await app.store.events(a.sid)).flatMap((e) => (e.body.type === "thread.started" && e.body.split === a.id ? [e.body.sid] : []));
  assert.equal(made.length, 2, "one agreement.made per drafted agreement");
  assert.deepEqual(agreementsOf(await app.store.events(a.sid)).map((x) => [x.status, [...x.between].sort()]), [["agreed", [...kids].sort()], ["agreed", [...kids].sort()]]);
  // Dismissed: none written.
  const b = await split();
  assert.ok((await app.core.handle(b.sid, me, { type: "split.act", action: "dismiss", id: b.id })).ok);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await app.store.events(b.sid)).filter((e) => e.body.type === "agreement.made").length, 0);
});

test("a drafted agreement is made once two of its threads start, and made again with the third", () => {
  const three: SplitThread[] = [...threads, { title: "Docs", task: "The docs", does: "Docs" }];
  const all = [{ title: "Apply response", terms: "POST /apply returns { ok, total }", files: ["src/api.ts"], between: ["Server", "Client", "Docs"] }];
  const base: EventBody[] = [{ type: "split.proposed", id: "s1", fromLane: "main", fromName: "Claude Code", threads: three, agreements: all }, { type: "split.answered", id: "s1", answer: "start" }, started("sidA", "Server"), started("sidB", "Client")];
  const first = draftedMade(log(base));
  assert.deepEqual(first.map((m) => [m.id, m.between]), [["s1-1", ["sidA", "sidB"]]]);
  // Broken by the time Docs starts: made again with every thread, still broken.
  const mid: EventBody[] = [...base, ...first, { type: "agreement.broken", id: "s1-1", sid: "sidB", title: "Client", file: "src/api.ts", why: "total dropped" }, started("sidC", "Docs")];
  assert.deepEqual(draftedMade(log(mid.slice(0, -1))), [], "nothing new before Docs starts");
  const again = draftedMade(log(mid));
  assert.deepEqual(again.map((m) => [m.id, m.between]), [["s1-1", ["sidA", "sidB", "sidC"]]]);
  const list = agreementsOf(log([...mid, ...again]));
  assert.equal(list.length, 1);
  assert.deepEqual(list[0]!.between, ["sidA", "sidB", "sidC"]);
  assert.equal(list[0]!.status, "broken", "its state kept");
  assert.deepEqual(draftedMade(log([...mid, ...again])), []);
});

test("drafts leave the briefs once the group has ended", () => {
  const ev: EventBody[] = [{ type: "split.proposed", id: "s1", fromLane: "main", fromName: "Claude Code", threads, agreements: drafted }, { type: "split.answered", id: "s1", answer: "start" }, started("sidA", "Server")];
  assert.equal(draftsWaiting(log(ev)).length, 2);
  assert.deepEqual(draftsWaiting(log([...ev, { type: "group.ended", split: "s1", rows: [], order: [] }])), []);
});

test("a drafted agreement whose write failed is made on the watcher's next pass", async () => {
  const friday = { id: "friday", name: "Friday", kind: "system" } as ActorRef;
  const logs = new Map<string, SessionEvent[]>();
  const add = (sid: string, actor: ActorRef, body: object, lane?: string) => {
    const list = logs.get(sid) ?? [];
    logs.set(sid, list);
    list.push({ seq: list.length + 1, ts: Date.now(), actor, body: body as EventBody, ...(lane && lane !== MAIN_LANE ? { lane } : {}) } as SessionEvent);
  };
  let fail = 1;
  const deps = {
    state: async (sid: string) => project(sid, logs.get(sid) ?? []),
    events: async (sid: string) => logs.get(sid) ?? [],
    append: async (sid: string, body: EventBody, lane?: string) => {
      if (body.type === "agreement.made" && fail-- > 0) throw new Error("disk full");
      add(sid, friday, body, lane);
      return { ok: true };
    },
    instruct: async () => true,
    open: async () => "x",
    stop: async () => {},
    away: async () => false,
    autoOn: async () => false,
    startSplit: async () => {},
    otherTool: async () => null,
    setAuto: async () => {},
    waits: { batch: 10_000 },
  } as unknown as GroupDeps;
  const watch = new GroupWatch(deps);
  const human: ActorRef = { id: "u", name: "Ada", kind: "human" };
  const bot: ActorRef = { id: "agent", name: "Claude Code", kind: "agent" };
  add("P", human, { type: "session.created", title: "Coupons", ownerId: "u", ownerName: "Ada" });
  add("P", bot, { type: "engine.attached", engine: { tool: "claude", cwd: "/w/p", hostId: "h" } }, MAIN_LANE);
  add("P", friday, { type: "split.proposed", id: "s1", fromLane: MAIN_LANE, fromName: "Claude Code", threads, agreements: [drafted[0]!] });
  add("P", friday, { type: "split.answered", id: "s1", answer: "start" });
  for (const [sid, title] of [["A", "Server"], ["B", "Client"]] as const) {
    add(sid, human, { type: "session.created", title, ownerId: "u", ownerName: "Ada", options: { parent: "P" } });
    add(sid, bot, { type: "engine.attached", engine: { tool: "claude", cwd: `/w/${sid}`, hostId: "h" } }, MAIN_LANE);
    add("P", friday, { type: "thread.started", sid, title, tool: "claude", invite: "i", fromName: "Claude Code", split: "s1" });
  }
  const errors: unknown[] = [];
  const was = console.error;
  console.error = (...a: unknown[]) => void errors.push(a);
  try {
    await watch.makeDrafted("P");
  } finally {
    console.error = was;
  }
  const made = () => (logs.get("P") ?? []).filter((e) => e.body.type === "agreement.made");
  assert.equal(made().length, 0);
  assert.equal(errors.length, 1, "the failed write is logged");
  await watch.pass("P");
  assert.equal(made().length, 1, "caught up on the next pass");
  assert.deepEqual(agreementsOf(logs.get("P")!).map((a) => [a.title, a.status, a.between]), [["Apply response", "agreed", ["A", "B"]]]);
});

test("cleanAgreements names a file in another repo the thread works in under that repo's folder name; its own files as before", () => {
  const out = cleanAgreements([{ title: "Cart type", terms: "Cart is { items, total }", between: ["Api", "Cart"], files: ["/w/types/src/cart.ts", "/w/p/api/cart.ts", "/elsewhere/x.ts"] }], ["Api", "Cart"], ["/w/p"], ["/w/types"]);
  assert.deepEqual(out[0]?.files, ["types/src/cart.ts", "api/cart.ts"]);
});
