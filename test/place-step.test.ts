// A linked thread being started on another computer, step by step (place-step.ts; boat-pr80, 2026-12-19: "we need more better
// status states too"): its live line, its agent's word for the owner and for others, its sidebar row, and the step cleared once
// its agent attaches.
import assert from "node:assert/strict";
import test from "node:test";
import { placeLine, placeWord, type Placing } from "../src/place-step.js";
import { agentState } from "../src/agent-state.js";
import { crewOf, rowFactsOf } from "../src/attention.js";
import { apply as fold, type SessionState } from "../src/session/projection.js";

const step = (over: Partial<Placing>): Placing => ({ step: "starting", machine: "m1", name: "pr80-research", tool: "codex", repo: "edge", at: 1_000, ...over });

test("each step in words, with how long it has taken and the colour it is drawn in", () => {
  assert.deepEqual(placeLine(step({ step: "sending", bytes: 18 * 1024 * 1024 }), 13_000), { text: "Sending edge to pr80-research · 18 MB · 12s", tone: "live" });
  assert.deepEqual(placeLine(step({ step: "cloning" }), 13_000), { text: "Cloning edge on pr80-research · 12s", tone: "live" });
  assert.deepEqual(placeLine(step({ step: "github-signin" }), 13_000), { text: "Waiting for you: sign in to GitHub on pr80-research", tone: "needs" });
  assert.deepEqual(placeLine(step({ step: "tool-signin" }), 13_000), { text: "Waiting for you: sign in to Codex on pr80-research", tone: "needs" });
  assert.deepEqual(placeLine(step({ step: "starting" }), 5_000), { text: "Starting Codex on pr80-research · 4s", tone: "live" });
  assert.deepEqual(placeLine(step({ step: "failed", why: "edge isn't there" })), { text: "Couldn't start on pr80-research: edge isn't there", tone: "failed" });
  assert.equal(placeLine(step({ step: "setup" }), 126_000).text, "Setting up pr80-research · 2m 5s");
  assert.deepEqual(["setup", "github-signin", "failed"].map((s) => placeWord({ step: s as Placing["step"] })), ["Setting up", "Waiting for you", "Couldn't start"]);
});

const ADA = "u-ada";
const BEA = "u-bea";
const thread = (placing?: Placing, online = false): SessionState =>
  ({
    id: "t1",
    title: "Codex research: PR #80",
    ownerId: ADA,
    members: { [ADA]: { name: "Ada", role: "owner" }, [BEA]: { name: "Bea", role: "editor" } },
    run: { status: "idle", sinceSeq: 0 },
    laneRuns: {},
    lanes: [],
    engines: { main: { tool: "codex", hostId: ADA, hostName: "Ada", cwd: online ? "/home/user/Friday/edge" : "", mode: "full", online, sinceSeq: 1 } },
    approvals: {},
    openQuestions: {},
    diffs: {},
    options: { parent: "p1" },
    ...(placing ? { placing } : {}),
  }) as unknown as SessionState;

test("its agent says the step, never Offline: setting up, waiting on the owner's sign-in, or why it couldn't start", () => {
  assert.deepEqual(agentState(thread(), "main", ADA).word, "Offline", "no step: as before");
  const setting = agentState(thread(step({ step: "cloning" })), "main", ADA);
  assert.deepEqual([setting.phase, setting.word], ["working", "Setting up"]);
  const mine = agentState(thread(step({ step: "github-signin" })), "main", ADA);
  assert.deepEqual([mine.phase, mine.word, mine.needsYou], ["needs", "Waiting for you", true]);
  const theirs = agentState(thread(step({ step: "github-signin" })), "main", BEA);
  assert.deepEqual([theirs.phase, theirs.word, theirs.needsYou], ["waiting", "Waiting on a sign-in on pr80-research", false], "amber only for the person who can sign in");
  const failed = agentState(thread(step({ step: "failed", why: "edge isn't there" })), "main", ADA);
  assert.deepEqual([failed.phase, failed.word, failed.error?.plain], ["failed", "Couldn't start", "edge isn't there"]);
  assert.equal(agentState(thread(step({ step: "cloning" }), true), "main", ADA).word, "Ready", "its agent there: the step is over");
  const sent = { ...thread(step({ step: "starting" })), run: { status: "running", sinceSeq: 3 } } as SessionState;
  assert.equal(agentState(sent, "main", ADA).word, "Setting up", "its task already sent: still setting up until its agent is there");
});

test("the sidebar row: its state, and its repo and computer where its folder will be", () => {
  const t = thread(step({ step: "sending" }));
  assert.equal(crewOf(t, undefined, ADA)?.agents[0]?.state, "working");
  assert.deepEqual([rowFactsOf(t)?.folder, rowFactsOf(t)?.going], ["edge", "pr80-research"]);
});

test("the log: each step replaces the one before, and its agent attaching clears it", () => {
  const actor = { id: "friday", name: "Friday", kind: "system" as const };
  let s = thread();
  s = fold(s, { seq: 2, ts: 5_000, actor, body: { type: "place.step", step: "sending", machine: "m1", name: "pr80-research", tool: "codex", repo: "edge" } });
  assert.deepEqual(s.placing, { step: "sending", machine: "m1", name: "pr80-research", tool: "codex", repo: "edge", at: 5_000 });
  s = fold(s, { seq: 3, ts: 9_000, actor, body: { type: "place.step", step: "starting", machine: "m1", name: "pr80-research", tool: "codex" } });
  assert.equal(s.placing?.step, "starting");
  s = fold(s, { seq: 4, ts: 10_000, actor, body: { type: "engine.attached", engine: { tool: "codex", hostId: ADA, hostName: "Ada", cwd: "/home/user/Friday/edge", mode: "full", computer: "m1" } } as never });
  assert.equal(s.placing, undefined);
});
