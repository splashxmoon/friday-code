// thread-20: Friday's Fix it words read as one short line from you, and are never offered back as your rule.
import assert from "node:assert/strict";
import test from "node:test";
import { fixAskLine, fixFirstText } from "../src/check-state.js";
import { detectRule } from "../src/repo-rules.js";
import { fixFailuresText } from "../src/client/activity/run-block.js";

test("Fix it's message is one line, and no rule", () => {
  const a = fixFailuresText([{ command: "npm test 2>&1 | tail -40", output: "$ npm test 2>&1 | tail -40\n1 failing" }]);
  assert.equal(fixAskLine(a), "Fix it: `npm test` is still failing");
  assert.equal(detectRule(a), null);
  const b = fixFirstText({ phase: "failed", command: "npm run check", tail: "boom", first: "types" } as never);
  assert.equal(fixAskLine(b), "Fix it: `npm run check` failed");
  assert.equal(detectRule(b), null);
  assert.equal(fixAskLine("Don't skip tests"), null);
  assert.equal(detectRule("Don't skip or disable tests to get there"), "Don't skip or disable tests to get there");
});
