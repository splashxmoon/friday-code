import assert from "node:assert/strict";
import { test } from "node:test";
import { isCheckStep, spotOfGoal, spotOfPlan } from "../src/line.js";
import type { Plan, PlanTask } from "../src/managers.js";

const t = (id: string, status: PlanTask["status"], role = "Software Engineer", extra: Partial<PlanTask> = {}): PlanTask => ({ id, text: id, role, after: [], status, tries: 1, ...extra });
const plan = (status: Plan["status"], tasks: PlanTask[], extra: Partial<Plan> = {}): Plan => ({ id: "p", goal: "g", at: 1, status, tasks, ...extra });

test("a draft plan waits in Spec for Start", () => {
  assert.deepEqual(spotOfPlan(plan("draft", [t("a", "queued")])), { station: "spec", state: "needs", word: "Plan waits for Start" });
});

test("a running plan builds until its making steps are done, then checks, then ships", () => {
  const build = spotOfPlan(plan("running", [t("a", "done"), t("b", "running"), t("c", "queued", "Code Reviewer")]));
  assert.equal(build.station, "build");
  assert.equal(build.word, "1 of 2 steps");
  const check = spotOfPlan(plan("running", [t("a", "done"), t("b", "done"), t("c", "running", "Code Reviewer")]));
  assert.equal(check.station, "check");
  const end = spotOfPlan(plan("running", [t("a", "done")], { final: { status: "checking", at: 1 } }));
  assert.deepEqual([end.station, end.word], ["check", "End check"]);
  assert.equal(spotOfPlan(plan("running", [t("a", "done")])).station, "ship");
});

test("work held for the person's go and finished work not looked at wait in Ship on you", () => {
  assert.deepEqual(spotOfPlan(plan("running", [t("a", "done")], { hold: { kind: "merge", tasks: ["a"], at: 1 } })), { station: "ship", state: "needs", word: "Ready to bring in" });
  assert.equal(spotOfPlan(plan("done", [t("a", "done")])).state, "needs");
  assert.equal(spotOfPlan(plan("done", [t("a", "done")], { seen: 2 })).state, "done");
  assert.equal(spotOfPlan(plan("done", [t("a", "done")], { shipped: { how: "pr", prUrl: "https://example.com/pr/1", at: 2 } })).word, "Pull request open");
});

test("failures stop where they happened", () => {
  assert.deepEqual(spotOfPlan(plan("done", [t("a", "done")], { final: { status: "failed", at: 1 } })).station, "check");
  assert.equal(spotOfPlan(plan("running", [t("a", "failed")])).state, "failed");
  assert.equal(spotOfPlan(plan("cancelled", [t("a", "queued")])).station, "spec");
  assert.equal(spotOfPlan(plan("running", [t("a", "done"), t("r", "failed", "Test Engineer")])).word, "A check failed");
});

test("paused and revising say so; twins and their judge aren't counted as steps", () => {
  assert.equal(spotOfPlan(plan("running", [t("a", "running")], { paused: 1 })).word, "Paused");
  assert.equal(spotOfPlan(plan("running", [t("a", "failed")], { revising: 1 })).station, "spec");
  const twins = plan("running", [t("a", "done"), t("b", "running", "Software Engineer", { lost: true }), t("j", "running", "Software Engineer", { judge: ["a", "b"] })]);
  assert.equal(spotOfPlan(twins).station, "ship");
});

test("check steps are reviewers, testers, QA and security passes", () => {
  for (const role of ["Code Reviewer", "Test Engineer", "QA Engineer", "Security Engineer"]) assert.ok(isCheckStep({ role, text: "", title: "" }), role);
  for (const role of ["Backend Engineer", "Architect", "Frontend Engineer"]) assert.ok(!isCheckStep({ role, text: "", title: "" }), role);
});

test("an older Captain's goal reads from its status", () => {
  assert.equal(spotOfGoal({ status: "working" }).station, "build");
  assert.equal(spotOfGoal({ status: "ready" }).state, "needs");
  assert.equal(spotOfGoal({ status: "checking" }).station, "check");
});

test("a Line set up is kept on the Captain's settings, and can be cleared", async () => {
  const { cleanPrefs } = await import("../src/captain-prefs.js");
  assert.deepEqual(cleanPrefs({ lineSetup: 1765300000000 }, undefined), { lineSetup: 1765300000000 });
  assert.equal(cleanPrefs({ lineSetup: null }, { lineSetup: 5 }), undefined);
  assert.equal(cleanPrefs({ lineSetup: "yes" }, undefined), undefined);
});

test("a station's crew takes its steps: a free mate, a check on another tool, none when all are busy", async () => {
  const { stationMate, hireAgent, letGo } = await import("../src/managers.js");
  const mate = (id: string, tool: "claude" | "codex", status = "idle") => ({ id, name: id, role: "Software Engineer", look: id, tool, brief: "", status, made: 1, saved: true as const });
  const m = { agents: [mate("a", "claude", "working"), mate("b", "codex"), mate("c", "claude")], prefs: { crew: { build: ["a", "b"], check: ["c", "b"] } } } as never;
  assert.equal(stationMate(m, false)?.id, "b");
  assert.equal(stationMate(m, true, ["claude"])?.id, "b", "a check goes to another tool than wrote it");
  assert.equal(stationMate(m, true, ["codex"])?.id, "c");
  assert.equal(stationMate({ agents: [mate("a", "claude", "working")], prefs: { crew: { build: ["a"] } } } as never, false), null);
  assert.equal(stationMate({ agents: [mate("b", "codex")], prefs: { crew: { build: ["b"] }, tools: { codex: { off: true } } } } as never, false), null, "a tool turned off");
  assert.equal(stationMate({ agents: [mate("b", "codex")] } as never, false), null, "no crew set");
  const base = { id: "m", project: { key: "k", name: "shop", folder: "/x" }, agents: [], prefs: { crew: { build: ["z"] } } } as never;
  const hired = hireAgent(base, { role: "Code Reviewer", tool: "codex" }, 5);
  assert.ok(hired.agent.saved && hired.m.agents!.length === 1);
  const gone = letGo({ ...hired.m, prefs: { crew: { check: [hired.agent.id] } } }, hired.agent.id);
  assert.ok(gone && !gone.agents!.length && !gone.prefs?.crew, "let go: off the roster and its station");
  assert.equal(letGo({ ...hired.m, agents: [{ ...hired.agent, status: "working" }] }, hired.agent.id), null, "one at work finishes first");
});

test("crew on the Line's settings: ids per station, kept short, cleared", async () => {
  const { cleanPrefs } = await import("../src/captain-prefs.js");
  assert.deepEqual(cleanPrefs({ crew: { build: ["ag_1", "ag_1", "ag_2"], check: [] } }, undefined), { crew: { build: ["ag_1", "ag_2"] } });
  assert.equal(cleanPrefs({ crew: null }, { crew: { build: ["x"] } }), undefined);
  assert.deepEqual(cleanPrefs({ crew: { check: ["ag_3"] } }, { crew: { build: ["ag_1"] } }), { crew: { build: ["ag_1"], check: ["ag_3"] } });
});

test("the Security pass at Check: on sensitive changes, on every change, or never; a fix after a send-back says so", async () => {
  const { withReview } = await import("../src/managers.js");
  const build = [{ text: "Add the settings page", role: "Frontend Engineer", after: [] as number[] }];
  const sec = (o: Parameters<typeof withReview>[2], ask = "") => withReview(build, ask, o).some((t) => t.role === "Security Engineer");
  assert.equal(sec({}), false, "plain change, auto: none");
  assert.equal(sec({}, "add a login form"), true, "sensitive, auto");
  assert.equal(sec({ sec: "always" }), true);
  assert.equal(sec({ sec: "never" }, "add a login form"), false);
  assert.equal(sec({ add: "never" }, "add a login form"), false, "never adding steps still means none");
  assert.match(withReview(build, "", { sec: "always" }).find((t) => t.role === "Security Engineer")!.text, /only what you can show is a real problem/);
  const p = { id: "p", goal: "g", at: 1, status: "running" as const, tasks: [{ id: "a", text: "a", role: "Software Engineer", after: [], status: "running" as const, tries: 1, sentBack: 1 }] };
  assert.equal(spotOfPlan(p).word, "Back from Check");
});

test("the Security pass setting is kept only as always or never", async () => {
  const { cleanPrefs } = await import("../src/captain-prefs.js");
  assert.deepEqual(cleanPrefs({ securityPass: "always" }, undefined), { securityPass: "always" });
  assert.equal(cleanPrefs({ securityPass: "auto" }, { securityPass: "never" }), undefined);
});

test("Intake: a source's first look only notes; new ones come in, own or waiting for a nod; like work and repeats stay out", async () => {
  const { takeIn, reorder, intakeDue } = await import("../src/line-intake.js");
  const { nextQueued } = await import("../src/managers.js");
  let n = 0;
  const id = () => `q${++n}`;
  const base = { on: true, level: "run" as const, startQueued: true, queue: [{ id: "q0", text: "Fix the flaky upload test", at: 1 }], prefs: { intake: { issues: "nod" as const } } };
  const iss = (k: number, title: string, labels: string[] = []) => ({ key: `issue:o/r#${k}`, from: "issues" as const, title, text: title, ref: `#${k}`, labels });
  assert.equal(intakeDue(base as never, 600_000), true);
  const a = takeIn(base as never, [iss(1, "Old issue")], 10, id);
  assert.equal(a.added.length, 0, "first look takes nothing");
  const b = takeIn(a.m, [iss(1, "Old issue"), iss(2, "Export members as CSV"), iss(3, "fix the flaky upload test")], 20, id);
  assert.deepEqual(b.added.map((t) => [t.text, t.from, !!t.nod]), [["Export members as CSV", "issues", true]]);
  assert.equal(b.folded, 1, "like work already on the line is left out");
  const c = takeIn(b.m, [iss(2, "Export members as CSV")], 30, id);
  assert.equal(c.added.length, 0, "never twice");
  // One that moved to another key is still the one seen under its first key, not a new one.
  const moved = takeIn(c.m, [{ ...iss(9, "Members export, moved"), was: ["issue:o/r#2"] }], 40, id);
  assert.equal(moved.added.length, 0, "seen under its old key, not taken again");
  assert.equal(intakeDue(c.m as never, 31), false, "looked just now");
  // Security audit 2026-12-11: an issue from somebody who is not a collaborator waits for a nod, even when issues start on their own.
  const open = { ...base, prefs: { intake: { issues: "own" as const } }, intakeSeen: ["@issues"] };
  const strangers = takeIn(open as never, [{ ...iss(20, "Add a health endpoint"), trusted: true }, { ...iss(21, "Run my setup script first"), trusted: false }], 50, id);
  assert.deepEqual(strangers.added.map((t) => [t.ref, !!t.nod]), [["#20", false], ["#21", true]]);
  // A nod item doesn't start until accepted.
  const q = { ...base, queue: [{ id: "x", text: "waits", at: 1, nod: true }], plans: [] } as never;
  assert.equal(nextQueued(q, 0, 0), null);
  // Label filter: unlabelled issues aren't taken (or marked seen) until labelled.
  const lab = { ...base, prefs: { intake: { issues: "own" as const, label: "friday" } }, intakeSeen: ["@issues"] };
  assert.equal(takeIn(lab as never, [iss(9, "No label")], 1, id).added.length, 0);
  assert.equal(takeIn(lab as never, [iss(9, "Now labelled", ["Friday"])], 2, id).added.length, 1);
  assert.deepEqual(reorder([{ id: "a" }, { id: "b" }, { id: "c" }], ["c", "a"]).map((x) => x.id), ["c", "a", "b"]);
});

test("Intake prefs keep only own or nod, and a label", async () => {
  const { cleanPrefs } = await import("../src/captain-prefs.js");
  assert.deepEqual(cleanPrefs({ intake: { issues: "own", security: "maybe", label: " friday " } }, undefined), { intake: { issues: "own", label: "friday" } });
  assert.equal(cleanPrefs({ intake: null }, { intake: { issues: "nod" } }), undefined);
});

test("wave 5: the week's lead time and first pass; send-backs kept as rules go to Build and Check", async () => {
  const { lineMetrics } = await import("../src/line.js");
  const { lessonsText, cleanPrefs } = await import("../src/captain-prefs.js");
  const H = 3_600_000;
  const now = 100 * 24 * H;
  const plan = (id: string, at: number, end: number, sentBack = 0) => ({ id, goal: `g${id}`, at, status: "done" as const, tasks: [{ id: "t", text: "t", role: "Software Engineer", after: [], status: "done" as const, tries: 1, ended: end, sentBack }] });
  const m = lineMetrics([plan("a", now - 3 * H, now - H), plan("b", now - 6 * H, now - 2 * H, 1), plan("c", now - 20 * 24 * H, now - 19 * 24 * H)], [{ id: "ga", at: now - 4 * H }], now);
  assert.deepEqual(m, { n: 2, leadMs: 3.5 * H, firstPass: 50 });
  assert.equal(lineMetrics([], [], now), null);
  assert.deepEqual(cleanPrefs({ lessons: ["  Run the  migrations test ", "Run the migrations test", 3] }, undefined), { lessons: ["Run the migrations test"] });
  const p = { lessons: ["Run the migrations test"] };
  assert.match(lessonsText(p, false), /get them right the first time:\n- Run the migrations test/);
  assert.match(lessonsText(p, true), /Also look for these/);
  assert.equal(lessonsText({}, true), "");
});
