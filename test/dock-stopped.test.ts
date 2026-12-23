// thread-12: a thread stopped short of its plan is under Needs you, so the dock over the box draws it, with Carry on.
import assert from "node:assert/strict";
import test from "node:test";
import { dockItems, stoppedOf } from "../src/client/DecisionDock.js";
import { project, type SessionState } from "../src/session/projection.js";
import type { SessionEvent } from "../src/types.js";

const created = { seq: 1, ts: 1000, actor: { id: "u1", name: "Ada", kind: "human" }, body: { type: "session.created", title: "T", ownerId: "u1", options: {} } } as SessionEvent;

test("stopped at 2 of 3 of its plan: the dock offers Carry on", () => {
  const s = project("s", [created]);
  s.planDone = { main: { done: 2, of: 3 } };
  s.finished = { main: 9 };
  const items = dockItems(s, "u1");
  assert.deepEqual(items.map((i) => [i.kind, i.text]), [["stopped", "Stopped at 2 of 3 of its plan"]]);
  assert.equal(stoppedOf(s, "main")?.go, "Carry on with the plan.");
  // Someone who can't steer it is not asked.
  assert.deepEqual(dockItems(s, "u9"), []);
});

test("a plan done, or a turn not yet over, asks nothing", () => {
  const s = project("s", [created]);
  s.planDone = { main: { done: 3, of: 3 } };
  s.finished = { main: 9 };
  assert.deepEqual(dockItems(s, "u1"), []);
  s.planDone = { main: { done: 1, of: 3 } };
  delete s.finished!.main;
  assert.deepEqual(dockItems(s, "u1"), []);
});
