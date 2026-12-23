// What happened in the tool's own terminal, read from its own record (runner/screen-record.ts): every turn once, however it ended.
import assert from "node:assert/strict";
import { appendFile, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { claudeLine, Tail } from "../src/runner/screen-record.js";

const user = (content: unknown, more = {}) => JSON.stringify({ type: "user", promptId: "p1", message: { role: "user", content }, ...more });
const says = (content: unknown[], more = {}) => JSON.stringify({ type: "assistant", message: { id: "m1", role: "assistant", content }, ...more });
const kind = (l: string) => claudeLine(l).kind;

test("a typed message opens a turn, with the tool's own id for it", () => {
  assert.deepEqual(claudeLine(user("fix the footer")), { kind: "prompt", key: "p1", text: "fix the footer" });
  assert.deepEqual(claudeLine(user([{ type: "image" }, { type: "text", text: "like this" }])), { kind: "prompt", key: "p1", text: "like this" });
});

test("what the agent says and what its steps gave back go to the chat's own reader", () => {
  assert.equal(kind(says([{ type: "text", text: "Done." }])), "say");
  assert.equal(kind(says([{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }])), "say");
  assert.equal(kind(user([{ type: "tool_result", tool_use_id: "t1", content: "a.txt" }])), "say");
});

test("a turn ends as finished, as stopped by the person, or on the API's error", () => {
  assert.equal(kind(JSON.stringify({ type: "system", subtype: "turn_duration", durationMs: 5 })), "ended");
  assert.equal(kind(user([{ type: "text", text: "[Request interrupted by user]" }])), "stopped");
  assert.equal(kind(user([{ type: "text", text: "[Request interrupted by user for tool use]" }])), "stopped");
  assert.deepEqual(claudeLine(says([{ type: "text", text: "API Error: 500" }], { isApiErrorMessage: true })), { kind: "failed", error: "API Error: 500" });
});

test("a slash command is held as the words of the turn it may start; what only the terminal shows is left out", () => {
  assert.deepEqual(claudeLine(user("<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the diff</command-args>")), { kind: "command", key: "p1", text: "/review the diff" });
  for (const text of ["<local-command-stdout>Set model to Opus</local-command-stdout>", "<bash-input>ls</bash-input>", "<bash-stdout>a</bash-stdout>", "<task-notification>x</task-notification>"]) assert.equal(kind(user(text)), "skip");
  assert.equal(kind(user("the skill's own text", { isMeta: true })), "skip");
  assert.equal(kind(says([{ type: "text", text: "a subagent's" }], { isSidechain: true })), "skip");
  assert.equal(kind(user("a summary", { isCompactSummary: true })), "skip");
  assert.equal(kind(JSON.stringify({ type: "file-history-snapshot" })), "skip");
  assert.equal(kind("{half a li"), "skip");
});

test("the file is read on from where it was, whole lines only, a line written in two halves once", async () => {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "screen-record-")), "s.jsonl");
  await writeFile(file, "old\n");
  const t = new Tail(file, 4);
  assert.deepEqual(t.read(), []);
  await appendFile(file, "one\ntw");
  const words = () => t.read().map((l) => l.text);
  assert.deepEqual(t.read(), [{ text: "one", end: 8 }]);
  assert.equal(t.at, 8);
  await appendFile(file, "o é\n\nthree\n");
  assert.deepEqual(words(), ["two é", "three"]);
  assert.deepEqual(new Tail(file, t.at).read(), []);
  assert.deepEqual(new Tail(path.join(tmpdir(), "no-such-record.jsonl"), 0).read(), []);
  // Longer than one read (a tool result with a picture in it).
  await appendFile(file, `${"x".repeat(9_000_000)}\n`);
  assert.equal(words()[0]?.length, 9_000_000);
});
