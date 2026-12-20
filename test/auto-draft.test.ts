// A coding-tool automation drafted from a sentence (Arun, 2026-12-18: "Build A but also offer manual control too"): the model's
// answer made a draft the builder fills, its tools the ones on this computer, its check sending the work back, junk refused.
import assert from "node:assert/strict";
import test from "node:test";
import { autoDraftFromAnswer, autoDraftPrompt, autoFromTemplate } from "../src/auto-flow-model.js";

test("an answer becomes a draft: trigger, steps by tool, a check sending the work back", () => {
  const answer = 'Sure:\n{"name":"Fix CI","when":{"kind":"github","event":"ci","repo":"acme/app"},"ask":"","pr":true,"said":"Claude Code fixes CI, Codex checks.","steps":[{"n":1,"col":0,"kind":"do","tool":"claude","mode":"full","does":"Fix what fails."},{"n":2,"col":1,"kind":"check","tool":"codex","does":"The tests pass.","back":1,"tries":9}]}';
  const d = autoDraftFromAnswer(answer, ["claude", "codex"])!;
  assert.equal(d.name, "Fix CI");
  assert.deepEqual(d.when, { kind: "github", event: "ci", repo: "acme/app" });
  assert.equal(d.pr, true);
  assert.equal(d.said, "Claude Code fixes CI, Codex checks.");
  assert.deepEqual(d.steps[0], { tools: ["claude"], mode: "full", does: "Fix what fails.", col: 0 });
  assert.deepEqual(d.steps[1], { tools: ["codex"], mode: "plan", does: "The tests pass.", col: 1, kind: "check", back: 0, tries: 5 });
  const steps = autoFromTemplate({ id: "x", name: d.name, blurb: "", pr: d.pr, steps: d.steps }, ["claude", "codex"], (() => { let n = 0; return () => `s${++n}`; })());
  assert.equal(steps[1]!.back, steps[0]!.id);
});

test("a tool not on this computer is the first that is; a schedule gets its days", () => {
  const d = autoDraftFromAnswer('{"name":"x","when":{"kind":"schedule","every":"weekly","at":"9:30"},"steps":[{"n":1,"tool":"cursor","does":"Bump deps"}]}', ["codex"])!;
  assert.deepEqual(d.steps[0]!.tools, ["codex"]);
  assert.deepEqual(d.when, { kind: "schedule", every: "weekly", at: "09:30", days: [1, 2, 3, 4, 5] });
});

test("no step that does the work, or no JSON, is no draft", () => {
  assert.equal(autoDraftFromAnswer("I can't", ["claude"]), null);
  assert.equal(autoDraftFromAnswer('{"steps":[{"kind":"approve","does":"OK?"}]}', ["claude"]), null);
  assert.match(autoDraftPrompt("fix ci", ["claude", "codex"]).system, /claude, codex/);
});
