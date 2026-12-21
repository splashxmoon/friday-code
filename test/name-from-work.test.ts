import assert from "node:assert/strict";
import test from "node:test";
import { nameAsk, nameFrom } from "../src/name-from-work.js";

test("a model's answer becomes a short plain title, or nothing when it isn't one", () => {
  assert.equal(nameFrom("Fix the flaky LIMIT test"), "Fix the flaky LIMIT test");
  assert.equal(nameFrom('Title: "fix flaky limit test."\n'), "Fix flaky limit test");
  assert.equal(nameFrom("**Add retry to the upload worker**"), "Add retry to the upload worker");
  assert.equal(nameFrom("Done"), "", "one word isn't a name");
  assert.equal(nameFrom("   \n  "), "");
  assert.equal(nameFrom("---"), "");
  const long = nameFrom("Move every settings page onto the shared form layout and remove the old one");
  assert.ok(long.length <= 60 && !long.endsWith(" "), long);
});

test("the ask carries the request, the end of what the agent said, and at most 15 files", () => {
  const q = nameAsk({ ask: "the LIMIT test keeps failing on CI", said: "x".repeat(4000) + " Fixed the race in limit.ts.", files: Array.from({ length: 30 }, (_, i) => `f${i}.ts`) });
  assert.match(q.prompt, /the LIMIT test keeps failing on CI/);
  assert.match(q.prompt, /Fixed the race in limit\.ts\./);
  assert.ok(q.prompt.includes("f14.ts") && !q.prompt.includes("f15.ts"));
  assert.match(q.system, /3 to 7 words/);
});
