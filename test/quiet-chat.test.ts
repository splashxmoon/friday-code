// A coding thread's quieter chat (Arun, 2026-12-22: "improve the overall coding chat responses and keep it clean and nicer kinda like
// t3, cursor, paradev etc, I don't want too much bs going on"; then "just keep the working design thing we have right now"): when a
// turn is drawn without a name, what of it folds, and what stays under its answer. Crews, Work and threads with several agents are
// drawn as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { container } from "./fake-dom.js";
import { feedLog } from "./feed-page.js";
import { foldTurn, leftFailing, liveStretches, planWords, quietLane, quietThread, stoppedWords, workedWords } from "../src/client/quiet-turn.js";
import { ENGINE_TOOLS, type EventBody, type SessionEvent } from "../src/types.js";

const thread = (options: object, lanes: string[] = [], driverLane?: string) => ({ options, lanes: lanes.map((id) => ({ id })), ...(driverLane ? { driverLane } : {}) }) as never;

test("the name goes only in a coding thread one agent works in", () => {
  assert.equal(quietThread(thread({})), true);
  assert.equal(quietThread(thread({}, ["codex"])), false, "two agents: whose words they are must be said");
  assert.equal(quietThread(thread({ team: true })), false, "a crew's room or chat");
  assert.equal(quietThread(thread({ work: true })), false, "Work");
  assert.equal(quietThread(thread({ unattended: "automation" })), false, "an automation's run");
  assert.equal(quietLane(thread({}), "main"), true);
  assert.equal(quietLane(thread({}, ["codex"]), "main"), false);
});

test("everything before the answer folds; with no answer the last thing said stays in the open; words alone have no line", () => {
  const p = (kind: string, id: string) => ({ kind, id });
  const [a, s1, b, s2] = [p("say", "a"), p("work", "1"), p("say", "b"), p("work", "2")];
  assert.deepEqual(foldTurn([a, s1, b, s2], true), { folded: [a, s1, b, s2], open: [] });
  assert.deepEqual(foldTurn([a, s1, b, s2], false), { folded: [a, s1, s2], open: [b] }, "stopped or failed half way");
  assert.deepEqual(foldTurn([s1], false), { folded: [s1], open: [] }, "worked and said nothing");
  assert.deepEqual(foldTurn([a, b], true), { folded: [], open: [a, b] }, "only answered");
  assert.deepEqual(foldTurn([], true), { folded: [], open: [] });
});

test("the line's words: the whole turn's time, and only a step left failing", () => {
  assert.equal(workedWords(48_000), "Worked for 48s");
  assert.equal(workedWords(120), "Worked for 1s");
  assert.equal(workedWords(0), "Worked");
  assert.equal(leftFailing(0), "");
  assert.equal(leftFailing(1), "1 step failed");
  assert.equal(leftFailing(3), "3 steps failed");
});

test("a folded plan is found by its steps' words, not the JSON they came in", () => {
  assert.equal(planWords({ todos: [{ content: 'Fix the "total"', status: "pending" }, { content: "Test it", status: "completed" }] }), 'Fix the "total"\nTest it');
  assert.equal(planWords({ plan: JSON.stringify([{ step: "Read", status: "pending" }]) }), "Read");
  assert.equal(planWords({}), "");
});

type Node = { childNodes: Node[]; textContent: string; getAttribute?: (k: string) => string | null; tagName?: string };
const all = (n: Node): Node[] => [n, ...n.childNodes.flatMap(all)];
const has = (n: Node, cls: string) => ((n.getAttribute?.("class") ?? "") as string).split(/\s+/).includes(cls);
const pick = (n: Node, cls: string) => all(n).filter((x) => has(x, cls));

test("a finished turn as the feed draws it, beside the same turn in a crew's room and one still at work", async (t) => {
  (globalThis as Record<string, unknown>).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
  // Drawn as the app draws it, with its lazy parts arriving when they do.
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = false;
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { Activity } = await import("../src/client/Activity.js");
  const { project } = await import("../src/session/projection.js");
  await import("../src/client/activity/quiet-actions.js");
  await import("../src/client/components/affect/tool-call-card.js");
  const ada = { id: "u1", name: "Ada" };
  const bot = { id: "agent", name: "Friday", kind: "agent" as const };
  const log = (bodies: object[]): SessionEvent[] => {
    const out = feedLog(2);
    const push = (body: object, actor: object = bot) => out.push({ seq: out.length + 1, ts: 1_700_000_000_000 + out.length * 1000, actor, body: body as EventBody } as SessionEvent);
    push({ type: "instruction", text: "Fix the total", interrupt: false }, { ...ada, kind: "human" });
    push({ type: "run.started", causedBy: out.length });
    for (const b of bodies) push(b);
    return out;
  };
  const call = (id: string, command: string, text = "") => ({ type: "agent.message", text, toolCalls: [{ id, name: "shell", arguments: JSON.stringify({ command }) }] });
  const back = (id: string, output = "ok", isError = false) => ({ type: "tool.result", callId: id, name: "shell", output, isError });
  const says = (text: string) => ({ type: "agent.message", text, toolCalls: [] });
  const ended = (outcome = "done") => ({ type: "run.ended", outcome });

  const draw = async (events: SessionEvent[], over?: (s: ReturnType<typeof project>) => void) => {
    const el = container();
    const root = createRoot(el as never, { onCaughtError: () => {} } as never);
    t.after(() => root.unmount());
    const state = project("s1", events);
    over?.(state);
    for (let i = 0; i < 12; i++) {
      flushSync(() => root.render(React.createElement(Activity, { plan: "pro", connections: [], state, me: { ...ada, role: "owner" }, events, streams: {}, send: async () => ({ ok: true }), sid: "s1", invite: "inv", notify: () => {}, identity: ada } as never)));
      await new Promise((r) => setTimeout(r, 15));
    }
    return el as unknown as Node;
  };
  const line = (n: Node) => pick(n, "rl-worked").map((x) => pick(x, "ui-tclc-group__title")[0]!.textContent);

  const done = [call("a", "ls", "Reading the layout first."), back("a"), call("b", "npm test"), back("b"), says("It rounds once now."), ended()];
  const quiet = await draw(log(done));
  assert.equal(pick(quiet, "rsp-quiet").length, 1);
  assert.equal(pick(quiet, "rsp-who").length, 0, "no name over the answer");
  assert.equal(pick(quiet, "rsp-head").length, 0);
  assert.equal(line(quiet).length, 1, "one line for all it did");
  assert.match(line(quiet)[0]!, /^Worked for \d+s$/);
  assert.equal(pick(quiet, "rsp-answer").length, 1);
  assert.match(pick(quiet, "rsp-answer")[0]!.textContent, /It rounds once now/);
  assert.equal(pick(quiet, "rsp-say").length, 0, "what it said on the way is folded");
  assert.match(pick(quiet, "ui-tclc__found").map((x) => x.textContent).join(), /Reading the layout first/, "and a find still reads it");
  assert.equal(pick(quiet, "rsp-quiet-acts").length, 1, "the row kept for what can be done with it");
  const label = all(quiet).find((x) => has(x, "rsp-quiet"))!.getAttribute!("aria-label") ?? "";
  assert.match(label, /\d/, "a screen reader is told who and when");

  const failed = await draw(log([call("a", "npm test"), back("a", "1 failing", true), says("It still fails."), ended()]));
  assert.match(line(failed)[0]!, /1 step failed/, "left failing, said on the line");
  const passed = await draw(log([call("a", "npm test"), back("a", "1 failing", true), call("b", "npm test"), back("b", "3 passing"), says("Fixed."), ended()]));
  assert.doesNotMatch(line(passed)[0]!, /failed/, "failed on the way and passed since: quiet");

  const answered = await draw(log([says("It is in cart.ts."), ended()]));
  assert.equal(line(answered).length, 0, "no steps, no line");
  assert.equal(pick(answered, "rsp-quiet").length, 1);

  const room = await draw(log(done), (s) => void (s.options = { ...s.options, team: true } as never));
  assert.equal(pick(room, "rsp-quiet").length + pick(room, "rl-worked").length + pick(room, "quiet-feed").length, 0, "a crew's room is as it was");
  const work = await draw(log(done), (s) => void (s.options = { ...s.options, work: true } as never));
  assert.equal(pick(work, "rsp-quiet").length + pick(work, "rl-worked").length + pick(work, "quiet-feed").length, 0, "so is Work");
  assert.ok(pick(work, "rsp-who").length > 0, "with its name");

  const live = await draw(log(done.slice(0, 3)));
  assert.equal(pick(live, "rsp-quiet").length, 0);
  assert.equal(pick(live, "rsp-quiet-live").length, 1);
  assert.equal(pick(live, "rsp-who").length, 0, "no name over a turn at work either");
  assert.equal(pick(live, "rl-worked").length, 0, "nothing folded over an answer yet");
  assert.equal(pick(live, "rsp-say").length, 1, "with what it says on the way in the open");

  // Every coding tool, every way a turn can stand: what needs the person, and what went wrong, is never in a fold.
  const inFold = (n: Node, words: RegExp) => pick(n, "rl-worked").some((x) => words.test(x.textContent));
  const step = [call("a", "ls", "Reading the layout first."), back("a"), call("b", "npm test")];
  const you = { ...ada, kind: "human" };
  for (const tool of ENGINE_TOOLS) {
    const as = (s: ReturnType<typeof project>) => void (s.engines = { ...s.engines, main: { tool, hostId: "u1", hostName: "Ada", label: "Ada's laptop", cwd: "/work/cart", mode: "edits", dirs: [], since: 1 } } as never);
    const fine = await draw(log(done), as);
    assert.match(line(fine)[0]!, /^Worked for/, tool);
    assert.match(pick(fine, "rsp-answer")[0]!.textContent, /It rounds once now/, tool);

    const mute = await draw(log([call("a", "ls", "Reading the layout first."), back("a"), ended()]), as);
    assert.ok(!inFold(mute, /Reading the layout first/) && /Reading the layout first/.test(mute.textContent), `${tool}: no written answer, the last thing it said stays`);

    const broke = await draw(log([...step.slice(0, 2), { type: "run.ended", outcome: "error", error: "API Error: 500 the server had a problem" }]), as);
    assert.match(broke.textContent, /500|problem|error/i, tool);
    assert.ok(!inFold(broke, /server had a problem/), `${tool}: why it failed is in the open`);

    const halt = log(step);
    halt.push({ seq: halt.length + 1, ts: halt.at(-1)!.ts + 1000, actor: you, body: { type: "run.pause" } } as SessionEvent);
    const stopped = await draw(halt, as);
    assert.match(line(stopped)[0]!, /^You stopped after \d+s$/, tool);
    assert.doesNotMatch(stopped.textContent, /failed/i, `${tool}: stopped is not failed`);

    halt.push({ seq: halt.length + 1, ts: halt.at(-1)!.ts + 200, actor: bot, body: back("b", "The tool use was rejected.", true) } as unknown as SessionEvent);
    const cut = await draw(halt, as);
    assert.match(line(cut)[0]!, /^You stopped after \d+s$/, `${tool}: its own error for the step it was stopped in is no failure`);
    assert.doesNotMatch(cut.textContent, /failed/i, tool);

    const asks = await draw(log([...step, { type: "engine.approval", id: "p1", tool, scope: "commands", items: ["npm test"], live: true }]), as);
    assert.equal(pick(asks, "rl-needs").length, 1, tool);
    assert.equal(pick(asks, "rl-needs")[0]!.textContent, "Needs you", tool);
    assert.equal(pick(asks, "rl-think").length + pick(asks, "rl-worked").length, 0, `${tool}: no clock and no fold while it waits`);

    const wonders = await draw(log([...step, { type: "engine.approval", id: "q1", tool, scope: "turn", items: [], live: true, questions: [{ question: "Which database?", options: [{ label: "Postgres" }, { label: "SQLite" }] }] }]), as);
    assert.equal(pick(wonders, "rl-needs").length, 1, tool);
    assert.match(wonders.textContent, /Which database\?/, tool);
  }
});

test("a turn at work: its steps where they happened, between what it said", () => {
  const p = (kind: string, id: number) => ({ kind, id });
  assert.deepEqual(liveStretches([p("say", 1), p("think", 2), p("work", 3), p("subs", 4), p("work", 5), p("say", 6), p("think", 7)]), [{ say: p("say", 1) }, { steps: [p("think", 2), p("work", 3), p("work", 5)] }, { say: p("say", 6) }]);
  assert.deepEqual(liveStretches([]), []);
});

test("a turn a person stopped says who and when", () => {
  assert.equal(stoppedWords(8_000, true), "You stopped after 8s");
  assert.equal(stoppedWords(8_000, false), "Stopped after 8s");
  assert.equal(stoppedWords(0, true), "You stopped");
});

test("an ask to edit shows the change only when it is the one edit it names", async () => {
  const { askedEdit } = await import("../src/client/activity/permissions.js");
  let seq = 0;
  const ev = (body: object): SessionEvent => ({ seq: ++seq, ts: seq, lane: "main", body }) as never;
  const edit = (id: string, file: string) => ({ id, name: "Edit", arguments: JSON.stringify({ file_path: file, old_string: "a", new_string: "b" }) });
  const asks = (items: string[], ...calls: object[]) => askedEdit([ev({ type: "run.started" }), ...calls.map((c) => ev({ type: "agent.message", text: "", toolCalls: [c] }))], "main", seq, items)?.id;
  assert.equal(asks(["Edit /a/cart.ts"], edit("1", "/a/cart.ts")), "1");
  assert.equal(asks(["Edit /a/my cart.ts"], edit("1", "/a/my cart.ts")), "1", "a space in its name");
  assert.equal(asks(["Edit C:\\a\\cart.ts"], edit("1", "C:\\a\\cart.ts")), "1", "Windows");
  assert.equal(asks(["Edit /a/cart.ts"], edit("1", "/b/cart.ts")), undefined, "the same name in another folder");
  assert.equal(asks(["Edit /a/shopcart.ts"], edit("1", "cart.ts")), undefined, "a name that ends the same");
  assert.equal(asks(["Edit /a/cart.ts", "Edit /a/tax.ts"], edit("1", "/a/cart.ts")), undefined, "two things asked at once");
  assert.equal(asks(["Edit /a/cart.ts"], edit("1", "/a/cart.ts"), edit("2", "/a/cart.ts")), undefined, "two changes to the file: which one, it can't say");
});
