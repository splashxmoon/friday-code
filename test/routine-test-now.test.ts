import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createApp } from "../src/app.js";
import { localKV } from "../src/local/kv.js";
import { NO_MODELS } from "../src/local/no-models.js";

process.env.FRIDAY_MINE = "1";
process.env.FRIDAY_TEAMMATES_DRY = "1";
process.env.FRIDAY_NO_TELEMETRY = "1";

// Test now pressed twice ran the routine twice, and the second run stayed Running (the 2026-12-22 desktop pass, crew-3).
test("Test now while a run of it is under way starts nothing more", async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), "friday-test-now-"));
  const kv = await localKV(home);
  const app = await createApp({ port: 0, redisUrl: "", prefix: "friday:", secret: "s", driverGraceMs: 15_000, llm: NO_MODELS, dataDir: path.join(home, "uploads"), local: { redis: kv.redis, sub: kv.sub, user: { id: "local", name: "Me" } }, teammatesHome: home });
  t.after(async () => (await app.close(), await kv.close(), await rm(home, { recursive: true, force: true })));
  const api = (url: string, method = "GET", body?: unknown) =>
    fetch(`${app.url}${url}`, { method, headers: { "Content-Type": "application/json", "x-friday-local": "1" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async (r) => ({ status: r.status, json: (await r.json()) as any }));
  const team = (await api("/api/teammates", "POST", { name: "Ivy", tool: "claude", folder: path.join(home, "Ivy") })).json;
  const ivy = team.teammates[0] as { id: string };
  const routine = (id: string) => ({ id, name: id, text: `Do ${id}`, every: "weekdays", at: "08:00", days: [], tz: "UTC" });
  assert.equal((await api(`/api/teammates/${ivy.id}`, "PATCH", { checkins: [routine("rtone1"), routine("rttwo1")] })).status, 200);
  const press = (id: string) => api(`/api/teammates/${ivy.id}/routine`, "POST", { id });
  const got = await Promise.all([press("rtone1"), press("rtone1"), press("rttwo1")]);
  assert.deepEqual(got.map((x) => x.status), [200, 200, 200], JSON.stringify(got.map((x) => x.json.error)) + " a second press is let go, not an error");
  await press("rtone1");
  const runs = Object.fromEntries((await api("/api/teammates")).json.teammates[0].checkins.map((c: any) => [c.id, c.runs?.length]));
  assert.deepEqual(runs, { rtone1: 1, rttwo1: 1 });
  const asks = (await app.store.events(team.sid)).filter((e) => e.body.type === "instruction" && /Do rtone1/.test(e.body.text));
  assert.equal(asks.length, 1);
});
