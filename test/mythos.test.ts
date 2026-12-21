// Claude Mythos access (runner/mythos.ts; Arun, 2026-12-02: "check if the user has CVP and access first"): what a check's answer
// means, how long it is kept, and the pickers listing Mythos 5.2 only on a yes.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fitModels, routable } from "../src/routing.js";
import { ENGINE_MODEL_INFO, PRICES, ungated } from "../src/types.js";

const dir = await mkdtemp(path.join(tmpdir(), "friday-mythos-"));
process.env.FRIDAY_STATE_DIR = dir;
const { fresh, fromClaudeRun, fromMessages, fromModelList, mythosAccess, MYTHOS_MODEL, MYTHOS_TTL_MS, readMythos } = await import("../src/runner/mythos.js");
test.after(() => rm(dir, { recursive: true, force: true }));

const result = (o: Record<string, unknown>) => ({ code: o.is_error ? 1 : 0, stdout: JSON.stringify({ type: "result", subtype: "success", num_turns: 1, ...o }), stderr: "" });

test("Claude Code answering on Mythos is a yes", () => {
  // As Claude Code 2.1.334 printed it on a verified account (2026-12-02), cut to what is read.
  const r = result({ is_error: false, result: "ok", api_error_status: null, modelUsage: { "claude-mythos-5-2": { inputTokens: 2, outputTokens: 4 } } });
  assert.deepEqual(fromClaudeRun(r), { state: "yes" });
});

test("an answer from another model is not a yes", () => {
  const r = result({ is_error: false, result: "ok", modelUsage: { "claude-sonnet-5-5": {} } });
  assert.equal(fromClaudeRun(r).state, "unknown");
  assert.match(fromClaudeRun(r).why!, /sonnet/);
});

test("Anthropic refusing the model is a no, with its words", () => {
  // Claude Code's own wording for a 404 (seen with a made-up model name, 2026-12-02).
  const notFound = result({ is_error: true, api_error_status: 404, api_error_type: "not_found_error", result: "There's an issue with the selected model (claude-mythos-5-2). It may not exist or you may not have access to it. Run --model to pick a different model." });
  const got = fromClaudeRun(notFound);
  assert.equal(got.state, "no");
  assert.match(got.why!, /may not have access/);
  assert.equal(fromClaudeRun(result({ is_error: true, api_error_status: 403, api_error_type: "permission_error", result: "API Error: 403 forbidden" })).state, "no");
  assert.equal(fromClaudeRun(result({ is_error: true, api_error_status: 400, result: "API Error: model is not available for your organization" })).state, "no");
});

test("signed out, limits, timeouts and a CLI that doesn't know the name are unknown, never no", () => {
  assert.equal(fromClaudeRun(result({ is_error: true, result: "Not logged in · Please run /login" })).state, "unknown");
  assert.equal(fromClaudeRun(result({ is_error: true, api_error_status: 401, api_error_type: "authentication_error", result: "Invalid API key" })).state, "unknown");
  assert.equal(fromClaudeRun(result({ is_error: true, api_error_status: 429, result: "You've hit your usage limit" })).state, "unknown");
  assert.equal(fromClaudeRun(result({ is_error: true, result: "Claude AI usage limit reached|1764633600" })).state, "unknown");
  const unknownName = fromClaudeRun(result({ is_error: true, api_error_status: null, result: "Unknown model: claude-mythos-5-2" }));
  assert.equal(unknownName.state, "unknown");
  assert.match(unknownName.why!, /update Claude Code/);
  assert.equal(fromClaudeRun({ code: -1, stdout: "", stderr: "", timedOut: true }).state, "unknown");
  assert.equal(fromClaudeRun({ code: 1, stdout: "", stderr: "error: unknown option '--tools'" }).state, "unknown");
  assert.equal(fromClaudeRun({ code: 1, stdout: "", stderr: "getaddrinfo ENOTFOUND api.anthropic.com" }).state, "unknown");
});

test("an Anthropic key: listed is yes, the Messages call decides the rest", () => {
  assert.equal(fromModelList(200, { data: [{ id: "claude-opus-5-5" }, { id: MYTHOS_MODEL }] }), "yes");
  assert.equal(fromModelList(200, { data: [{ id: "claude-opus-5-5" }] }), "unlisted");
  assert.equal(fromModelList(500, null), "unknown");
  assert.equal(fromMessages(200, { content: [] }).state, "yes");
  assert.equal(fromMessages(404, { error: { type: "not_found_error", message: "model: claude-mythos-5-2" } }).state, "no");
  assert.equal(fromMessages(403, { error: { type: "permission_error", message: "Your organization does not have access" } }).state, "no");
  assert.equal(fromMessages(401, { error: { type: "authentication_error", message: "invalid x-api-key" } }).state, "unknown");
  assert.equal(fromMessages(529, null).state, "unknown");
});

test("an answer is kept a day, and nothing is asked while it is fresh or was never asked for", async () => {
  const now = Date.now();
  assert.equal(fresh({ state: "yes", checkedAt: now - 1000 }, now), true);
  assert.equal(fresh({ state: "yes", checkedAt: now - MYTHOS_TTL_MS - 1 }, now), false);
  assert.equal(fresh({ state: "no", checkedAt: now + 60_000 }, now), false, "a time from the future is not trusted");
  assert.equal(fresh(null, now), false);

  // Never checked: reading, and opening the setting, ask nothing.
  assert.equal(await mythosAccess(), null);
  assert.equal(await mythosAccess({ stale: true }), null);
  // Kept and fresh: given back as it is, even when the setting is open.
  const kept = { state: "no" as const, checkedAt: now - 60_000, why: "kept" };
  await writeFile(path.join(dir, "mythos-access.json"), JSON.stringify(kept));
  assert.deepEqual(await mythosAccess({ stale: true }), kept);
  // Kept but old: a plain read still gives it back without asking.
  const old = { ...kept, checkedAt: now - MYTHOS_TTL_MS - 60_000 };
  await writeFile(path.join(dir, "mythos-access.json"), JSON.stringify(old));
  assert.deepEqual(await mythosAccess(), old);
  await writeFile(path.join(dir, "mythos-access.json"), "not json");
  assert.equal(await readMythos(), null);
});

test("pickers list Mythos 5.2 only when its gate is open; labels and prices still know it", () => {
  const mythos = ENGINE_MODEL_INFO.claude.find((m) => m.id === MYTHOS_MODEL);
  assert.ok(mythos, "in the Claude Code list");
  assert.equal(mythos.gate, "mythos");
  assert.equal(mythos.label, "Mythos 5.2");
  const closed = ungated(ENGINE_MODEL_INFO.claude, () => false);
  assert.ok(!closed.some((m) => m.id === MYTHOS_MODEL));
  assert.equal(closed.length, ENGINE_MODEL_INFO.claude.length - 3, "nothing but the three Mythos models hidden");
  assert.ok(ungated(ENGINE_MODEL_INFO.claude, (g) => g === "mythos").some((m) => m.id === MYTHOS_MODEL));
  assert.deepEqual(PRICES[MYTHOS_MODEL], [8, 40]);
  // The earlier ones behind the same gate (Arun, 2026-12-21: "and other mythos").
  for (const id of ["claude-mythos-5-1", "claude-mythos-5"]) {
    assert.equal(ENGINE_MODEL_INFO.claude.find((m) => m.id === id)?.gate, "mythos", id);
    assert.ok(!closed.some((m) => m.id === id), id);
    assert.deepEqual(PRICES[id], [10, 50], id);
  }
});

test("smart routing never picks Mythos", () => {
  assert.equal(routable("claude", MYTHOS_MODEL), false);
  for (const tier of ["light", "standard", "heavy"] as const) assert.ok(!fitModels("claude", tier).some((f) => /mythos/.test(f.model)), tier);
});
