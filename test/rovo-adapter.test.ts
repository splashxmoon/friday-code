// Synthetic ACP exchanges for the standalone Rovo CLI. No login or model calls.
import assert from "node:assert/strict";
import test from "node:test";
import { ADAPTERS, findBin, loginStatus, type TurnSpec } from "../src/runner/adapters.js";

const rovo = ADAPTERS.rovo;

function agent(resumeId: string | null = null) {
  const turn: TurnSpec = { prompt: "Check the tests", system: "Project note", resumeId, mode: "edits", ask: true };
  const sent: Record<string, any>[] = [JSON.parse(rovo.stdin(turn))];
  const parse = rovo.parser(turn, { cwd: "/work/repo", write: (line) => void sent.push(JSON.parse(line)), end: () => {} });
  const say = (frame: Record<string, unknown>) => parse(JSON.stringify({ jsonrpc: "2.0", ...frame }));
  const last = () => sent.at(-1)!;
  const answer = (result: Record<string, unknown>) => say({ id: last().id, result });
  return { turn, parse, say, last, answer };
}

test("Rovo uses its own CLI and leaves sign-in to the tool", async () => {
  assert.deepEqual(rovo.bins, ["rovo"]);
  assert.deepEqual(rovo.args(agent().turn), ["acp"]);
  const saved = process.env.FRIDAY_ROVO_BIN;
  try {
    process.env.FRIDAY_ROVO_BIN = process.execPath + ".missing";
    assert.equal(await findBin("rovo"), null);
    process.env.FRIDAY_ROVO_BIN = process.execPath;
    assert.equal(await findBin("rovo"), process.execPath);
    assert.equal(await loginStatus("rovo", process.execPath), null);
  } finally {
    if (saved === undefined) delete process.env.FRIDAY_ROVO_BIN;
    else process.env.FRIDAY_ROVO_BIN = saved;
  }
  const a = agent();
  a.answer({ protocolVersion: 1 });
  const failure = a.say({ id: a.last().id, error: { code: -32000, message: "Authentication required" } }).at(-1);
  assert.ok(failure?.kind === "done" && failure.error);
  assert.match(rovo.explain(failure.error), /Run `rovo`/);
});

test("Rovo starts in the selected folder, streams a response and loads the session only when offered", () => {
  const a = agent();
  assert.equal(a.last().method, "initialize");
  a.answer({ protocolVersion: 1 });
  assert.equal(a.last().method, "session/new");
  assert.deepEqual(a.last().params, { cwd: "/work/repo", mcpServers: [] });
  assert.deepEqual(a.answer({ sessionId: "s1" }), [{ kind: "session", id: "s1" }]);
  assert.equal(a.last().method, "session/prompt");
  assert.match(a.last().params.prompt[0].text, /^Project note[\s\S]*Check the tests$/);
  const update = { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Ready." } };
  assert.deepEqual(a.say({ method: "session/update", params: { sessionId: "s1", update } }), [{ kind: "delta", channel: "text", text: "Ready." }]);
  assert.equal(a.answer({ stopReason: "end_turn" }).at(-1)?.kind, "done");

  const fresh = agent("s1");
  fresh.answer({ protocolVersion: 1 });
  assert.equal(fresh.last().method, "session/new");

  const next = agent("s1");
  next.answer({ protocolVersion: 1, agentCapabilities: { loadSession: true } });
  assert.equal(next.last().method, "session/load");
  assert.equal(next.last().params.sessionId, "s1");
  next.answer({});
  assert.equal(next.last().method, "session/prompt");
  assert.equal(next.last().params.sessionId, "s1");
});

test("Rovo sends the chosen rejection and cancels the active session on Stop", () => {
  const a = agent();
  a.answer({ protocolVersion: 1 });
  a.answer({ sessionId: "s1" });
  const toolCall = { toolCallId: "c1", title: "npm test", kind: "execute", rawInput: { command: "npm test" } };
  a.say({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "tool_call", ...toolCall } } });
  const options = [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }];
  const request = a.say({ id: 8, method: "session/request_permission", params: { sessionId: "s1", toolCall, options } }).at(-1);
  assert.ok(request?.kind === "ask" && request.reply);
  request.reply(false);
  assert.deepEqual(a.last(), { jsonrpc: "2.0", id: 8, result: { outcome: { outcome: "selected", optionId: "no" } } });
  a.parse.cancel!();
  assert.deepEqual(a.last(), { jsonrpc: "2.0", method: "session/cancel", params: { sessionId: "s1" } });
});
