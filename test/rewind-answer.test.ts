import assert from "node:assert/strict";
import { test } from "node:test";
import { rewindPoint } from "../src/rewind.js";
import type { EventBody, SessionEvent } from "../src/types.js";

const ev = (seq: number, body: EventBody, lane?: string): SessionEvent => ({ seq, ts: seq * 1000, actor: { id: "u", name: "U" } as SessionEvent["actor"], body, ...(lane ? { lane } : {}) });
const ins = (seq: number, text: string, lane?: string) => ev(seq, { type: "instruction", text, interrupt: false }, lane);
const sha = (c: string) => c.repeat(40);

// Rewind to here under an answer sends the answer's own place in the log, never a message's (the 2026-12-22 desktop pass: it always
// said "That message has no checkpoint to go back to").
test("a rewind pressed under an answer goes back to before the message it answered", () => {
  const log = [
    ins(1, "first"),
    ev(2, { type: "run.started", causedBy: 1 }),
    ev(3, { type: "run.checkpoint", checkpoint: sha("a") }),
    ev(4, { type: "agent.message", text: "did first", toolCalls: [] }),
    ev(5, { type: "run.ended", outcome: "done" }),
    ins(6, "second"),
    ev(7, { type: "run.started", causedBy: 6, checkpoint: sha("b") }),
    ev(8, { type: "agent.message", text: "elsewhere", toolCalls: [] }, "other"),
    ev(9, { type: "agent.message", text: "did second", toolCalls: [] }),
    ev(10, { type: "run.ended", outcome: "done" }),
    ev(11, { type: "run.started", causedBy: 0, checkpoint: sha("c") }),
    ev(12, { type: "agent.message", text: "carried on", toolCalls: [] }),
  ];
  assert.equal(rewindPoint(log, 4, sha("a")), 1, "a coding tool's checkpoint, said after its start");
  assert.equal(rewindPoint(log, 9, sha("b")), 6);
  assert.equal(rewindPoint(log, 6, sha("b")), 6, "the message itself, as before");
  assert.equal(rewindPoint(log, 12, sha("c")), 11, "a turn no message started goes back to its own start");
  assert.equal(rewindPoint(log, 9, sha("a")), null, "never another turn's checkpoint");
  assert.equal(rewindPoint(log, 8, sha("b")), null, "nor another agent's");
  assert.equal(rewindPoint(log, 6, sha("a")), null);
  assert.equal(rewindPoint(log, 99, sha("a")), null);
});
