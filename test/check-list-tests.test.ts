// panels-17: tests Friday ran from Check it are listed on the Check tab, which said "No checks yet" after them.
import assert from "node:assert/strict";
import test from "node:test";
import { sessionChecks } from "../src/check-list.js";
import type { SessionEvent } from "../src/types.js";

const ev = (seq: number, body: unknown): SessionEvent => ({ seq, ts: seq * 1000, actor: { id: "friday", name: "Friday", kind: "system" }, body }) as SessionEvent;

test("a Check it run is a row, and a verdict on the same run takes its place", () => {
  const ran = ev(5, { type: "proof.tests", run: 3, by: "friday", runs: [{ command: "npm test", ok: true, passed: 12, tail: "" }] });
  const failed = ev(9, { type: "proof.tests", run: 7, by: "friday", runs: [{ command: "npm test", ok: false, failed: 2, tail: "" }] });
  const rows = sessionChecks([ran, failed], () => "Claude Code");
  assert.deepEqual(rows.map((r) => [r.run, r.word, r.tests.text]), [[7, "Failed", "2 failed"], [3, "Verified", "12 passed"]]);
  const agentOwn = ev(6, { type: "proof.tests", run: 4, by: "agent", runs: [{ command: "npm test", ok: true, tail: "" }] });
  assert.equal(sessionChecks([agentOwn], () => "x").length, 0, "the agent's own tests ride on its verdict");
});
