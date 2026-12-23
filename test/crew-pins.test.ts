// crew-12: a file pinned in one crew mate's chat is pinned there only; every mate's chat is a lane of the crew's one session.
import assert from "node:assert/strict";
import test from "node:test";
import { pinsOf, project } from "../src/session/projection.js";
import type { SessionEvent } from "../src/types.js";

const ev = (seq: number, body: unknown, lane?: string): SessionEvent => ({ seq, ts: seq, actor: { id: "u1", name: "Ada", kind: "human" }, body, ...(lane ? { lane } : {}) }) as SessionEvent;

test("in the crew's session a pin is its lane's own; elsewhere it is the session's", () => {
  const made = (team: boolean) => ev(1, { type: "session.created", title: "Crew", options: { team } });
  const crew = project("c", [made(true), ev(2, { type: "pin.added", path: "note.md" }, "wim"), ev(3, { type: "pin.added", path: "a.md" }, "juno"), ev(4, { type: "pin.removed", path: "a.md" }, "juno")]);
  assert.deepEqual(pinsOf(crew, "wim"), ["note.md"]);
  assert.deepEqual(pinsOf(crew, "juno"), []);
  assert.deepEqual(pinsOf(crew, "iris"), []);
  const code = project("s", [made(false), ev(2, { type: "pin.added", path: "note.md" }, "agent-2")]);
  assert.deepEqual(pinsOf(code, "main"), ["note.md"]);
});
