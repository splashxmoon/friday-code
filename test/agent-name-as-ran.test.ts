// thread-5: after a switch to Codex, Claude Code's old turns keep its name.
import assert from "node:assert/strict";
import test from "node:test";
import { agentNameAsRan, toolAt } from "../src/client/agent-name.js";
import { project } from "../src/session/projection.js";
import type { SessionEvent } from "../src/types.js";

const ev = (seq: number, body: unknown): SessionEvent => ({ seq, ts: seq * 1000, actor: { id: "u1", name: "Ada", kind: "human" }, body }) as SessionEvent;
const events = [
  ev(1, { type: "session.created", title: "T", ownerId: "u1", options: {} }),
  ev(2, { type: "engine.attached", engine: { tool: "claude", cwd: "/w", hostId: "h", hostName: "Ada" } }),
  ev(3, { type: "instruction", text: "Do it" }),
  ev(4, { type: "engine.attached", engine: { tool: "codex", cwd: "/w", hostId: "h", hostName: "Ada" } }),
];

test("an earlier turn is named for the tool it ran on", () => {
  const s = project("s", events);
  assert.equal(toolAt(events, "main", 3), "claude");
  assert.equal(toolAt(events, "main", 4), "codex");
  assert.equal(agentNameAsRan(s, "main", toolAt(events, "main", 3)), "Claude Code");
  assert.equal(agentNameAsRan(s, "main", "codex"), "Codex");
  assert.equal(agentNameAsRan(s, "main", undefined), "Codex");
});
