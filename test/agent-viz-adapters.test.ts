// The agent pictures' adapters (src/client/components/agent-viz/adapters.ts): what a session and a crew workflow's runs
// become in Agent Crew, Agent Monitor and Agent Handoff.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hubMonitor, sessionCrews, stepKind, workflowRelay, type Marks } from "../src/client/components/agent-viz/adapters.js";
import type { RoomRun } from "../src/team-workflow-model.js";

const marks: Marks = { engine: (t) => `engine:${t}`, step: (k) => `step:${k}`, face: (s) => `face:${s}` };
const names = { claude: "Claude Code", codex: "Codex" };
const NOW = Date.parse("2026-11-27T12:00:00");

test("a session agent's monitor: its finished steps by kind, its command waiting on you", () => {
  const a = { lane: "main", name: "Claude Code", tool: "claude" as const, status: "working" as const, line: "Running npm test", plan: { done: 2, total: 5 }, startedAt: NOW - 90_000, endedAt: null, model: "opus", branch: "ada/x", ask: null, needsYou: false };
  const m = hubMonitor(a, [{ lane: "main", text: "Edited streaks.ts", ts: NOW - 20_000, failed: false }, { lane: "main", text: "Read streaks.test.ts", ts: NOW - 45_000, failed: false }, { lane: "other", text: "Ran ls", ts: NOW, failed: false }], { now: NOW, marks, names });
  assert.deepEqual(m.steps.map((s) => [s.text, s.ms, s.tool.id]), [["Edited streaks.ts", 25_000, "edit"], ["Read streaks.test.ts", 45_000, "read"]]);
  assert.equal(m.current?.since, NOW - 20_000);
  assert.equal(m.current?.tool.id, "run");
  const asks = hubMonitor({ ...a, ask: { id: "1", items: ["rm -rf build"], scope: "commands" } }, [], { now: NOW, marks, names });
  assert.equal(asks.status, "needs");
  assert.equal(asks.ask?.command, "rm -rf build");
  assert.equal(asks.ask?.allow, "Run it");
});

test("a step's kind from its words", () => {
  assert.equal(stepKind("Edited login.js"), "edit");
  assert.equal(stepKind("Ran npm test"), "run");
  assert.equal(stepKind("Read README.md"), "read");
  assert.equal(stepKind("Searched for nextDay"), "search");
  assert.equal(stepKind("Ran git commit -m x"), "git");
  assert.equal(stepKind("Thinking"), "other");
});

test("a session's subagents as crews: each agent leads what it sent off, the session's lead first", () => {
  const subs = [
    { key: "1", lane: "codex", description: "Find callers", status: "done" as const, summary: "[harness: screened] Three callers", start: NOW - 60_000, end: NOW - 30_000, seq: 3 },
    { key: "2", lane: "main", description: "Write tests", agentType: "general-purpose", status: "running" as const, doing: "Reading x.ts", start: NOW - 10_000, seq: 4 },
  ];
  const { lanes, crewOf } = sessionCrews(subs, (l) => ({ name: l === "main" ? "Claude Code" : "Codex", tool: l === "main" ? "claude" : "codex" }), { now: NOW, marks, names, lead: "codex" });
  assert.deepEqual(lanes, ["codex", "main"]);
  assert.equal(crewOf("codex").lead.children![0]!.doing, "Three callers");
  const main = crewOf("main").lead;
  assert.equal(main.status, "working");
  assert.equal(main.children![0]!.model, undefined, "a general-purpose one says no kind");
  assert.equal(main.children![0]!.doing, "Reading x.ts");
});

test("a crew workflow's runs as a relay: what went along, what was lost, where it stands", () => {
  const runs: RoomRun[] = [
    { id: "w", name: "Launch post", run: "r2", sid: "s", seq0: 2, status: "running", at: NOW - 1000, trigger: "Run now", steps: [
      { step: "a", n: 1, kind: "do", name: "Rio", lane: "r", status: "done", title: "research", said: "Five changes" },
      { step: "b", n: 2, kind: "do", name: "Kit", lane: "k", status: "claimed", title: "write it" },
      { step: "c", n: 3, kind: "check", name: "Ada", lane: "a", status: "pending", title: "sources" },
      { step: "d", n: 4, kind: "approve", name: "You", lane: "", status: "pending", title: "OK it?" },
    ] },
    { id: "w", name: "Launch post", run: "r1", sid: "s", seq0: 1, status: "done", at: NOW - 86_400_000, trigger: "every Monday at 09:00", steps: [
      { step: "a", n: 1, kind: "do", name: "Rio", lane: "r", status: "done", title: "research", said: "Three changes" },
      { step: "b", n: 2, kind: "do", name: "Kit", lane: "k", status: "done", title: "write it", said: "A post" },
      { step: "c", n: 3, kind: "check", name: "Ada", lane: "a", status: "done", title: "sources", verdict: { pass: false, why: "No source for the number" } },
    ] },
  ];
  const { agents, relays } = workflowRelay(runs, { faceOf: (n) => n });
  assert.deepEqual(agents.map((a) => [a.name, a.status]), [["Rio", "idle"], ["Kit", "working"], ["Ada", "idle"]], "your OK isn't an agent");
  assert.deepEqual(agents[2]!.next, { title: "Launch post", more: 0 });
  assert.deepEqual(relays.map((r) => [r.from, r.to, r.items.length]), [["Rio", "Kit", 2], ["Kit", "Ada", 1]]);
  assert.equal(relays[0]!.items[0]!.state.text, "With Kit");
  assert.equal(relays[0]!.items[0]!.summary, "Five changes");
  const back = relays[1]!.items[0]!;
  assert.equal(back.state.kind, "back");
  assert.deepEqual(back.lost, [{ label: "Didn't pass the check", why: "No source for the number" }]);
});
