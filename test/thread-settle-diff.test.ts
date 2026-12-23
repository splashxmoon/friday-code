// panels-24: a review note isn't closed by a diff that lists its file only because the file was changed before the note was sent.
import assert from "node:assert/strict";
import test from "node:test";
import { threadsToSettle } from "../src/threads.js";
import type { Thread } from "../src/session/projection.js";
import type { DiffFile, EventBody, SessionEvent } from "../src/types.js";

const ev = (seq: number, body: EventBody): SessionEvent => ({ seq, ts: seq, actor: { id: "x", name: "X" } as SessionEvent["actor"], body });
const thread: Thread = { id: "t1", path: "src/app.ts", line: 12, code: "x", removed: false, text: "Fix", by: { id: "u1", name: "Bo" }, replies: [], resolved: false, seq: 1, sent: { lane: "main", seq: 5 } };
const file = (path: string, add: number) => ({ path, status: "modified", additions: add, deletions: 0, patch: `+${add}` }) as unknown as DiffFile;

test("only a change to the noted file since the note closes it", () => {
  const before = ev(3, { type: "agent.diff", base: "b", files: [file("src/app.ts", 2)] });
  const run = [ev(5, { type: "instruction", text: "…", interrupt: false }), ev(6, { type: "run.started", causedBy: 5 })];
  const other = ev(7, { type: "agent.diff", base: "b", files: [file("src/app.ts", 2), file("src/other.ts", 4)] });
  assert.deepEqual(threadsToSettle([before, ...run, other, ev(8, { type: "run.ended", outcome: "done" })], [thread], "main"), []);
  const same = ev(7, { type: "agent.diff", base: "b", files: [file("src/app.ts", 5)] });
  assert.deepEqual(threadsToSettle([before, ...run, same, ev(8, { type: "run.ended", outcome: "done" })], [thread], "main"), ["t1"]);
});
