// thread-19: a line whose tests passed and whose later part failed reads as tests passed; the tests failing still read as failed.
import assert from "node:assert/strict";
import test from "node:test";
import { receiptOf, testFailed } from "../src/receipt.js";

const res = (output: string) => ({ name: "run_command", output, isError: true });

test("tests that passed before a later part of the line failed are tests passed", () => {
  const chain = "$ npm test && ./restart.sh\n(exited 1)\n\n  3 passing (12ms)\n\n./restart.sh: line 2: nope: command not found";
  assert.equal(testFailed(res(chain)), false);
  assert.equal(testFailed(res("$ npm test && ./restart.sh\n(exited 1)\n  2 passing\n  1 failing")), true);
  assert.equal(testFailed(res("$ npm test\n(exited 1)\n  3 passing")), true, "the test command last: its own exit says");
  assert.equal(testFailed({ name: "run_command", output: "$ npm test\n(exited 0)\nok", isError: false }), false);
  const calls = [{ id: "c1", name: "run_command", arguments: JSON.stringify({ command: "npm test && ./restart.sh" }) }];
  const r = receiptOf({ calls, failed: () => true, testFailed: () => testFailed(res(chain)), files: [] });
  assert.equal(r.tests, "pass");
  assert.equal(r.commands[0]?.ok, false, "the command itself still failed");
});

// thread-18: after Check it passes, the receipt no longer says the code changed with no tests run.
test("Friday's own check counts as the turn's tests when the agent ran none", () => {
  const files = [{ path: "src/a.ts", status: "modified", additions: 3, deletions: 1, patch: "+x\n+y\n+z\n-w" }] as never;
  const bare = receiptOf({ calls: [], failed: () => null, files });
  assert.equal(bare.tests, "none");
  assert.ok(bare.flags.some((f) => f.text === "Changed code and ran no tests"));
  const checked = receiptOf({ calls: [], failed: () => null, files, checked: "pass" });
  assert.equal(checked.tests, "pass");
  assert.ok(!checked.flags.some((f) => f.text === "Changed code and ran no tests"));
});
