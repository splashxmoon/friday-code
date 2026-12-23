// thread-9: a turn tried again after its model's service failed is not said to follow a usage limit that reset.
import assert from "node:assert/strict";
import test from "node:test";
import { isResumeNudge, OUTAGE_NUDGE, RESUME_NUDGE } from "../src/limit-handoff.js";
import { project } from "../src/session/projection.js";
import type { SessionEvent } from "../src/types.js";

test("the outage retry keeps its reason in the session and has words of its own", () => {
  const ev = (seq: number, body: SessionEvent["body"]): SessionEvent => ({ seq, ts: seq, actor: { id: "u1", name: "Ada", kind: "human" }, body }) as SessionEvent;
  const s = project("s1", [ev(1, { type: "resume.scheduled", at: 99, auto: true, why: "outage" })]);
  assert.equal(s.resumes.main?.why, "outage");
  const t = project("s2", [ev(1, { type: "resume.scheduled", at: 99, auto: true })]);
  assert.equal(t.resumes.main?.why, undefined);
  assert.doesNotMatch(OUTAGE_NUDGE, /usage limit/);
  assert.ok(isResumeNudge(OUTAGE_NUDGE) && isResumeNudge(RESUME_NUDGE));
});
