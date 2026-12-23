// What the Models page is told by the server and the runner: use by model and its list price, a key's ending, a model switched
// off, a key replaced or removed, and where this computer's memory goes.
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { Redis } from "ioredis";
import RedisMock from "ioredis-mock";
import { chipName, macAvailable, memoryParts } from "../src/runner/this-machine.js";
import { priceFor } from "../src/spend-price.js";
import { ToolUsage } from "../src/tool-usage.js";
import { withCost } from "../src/usage-cost.js";

test("use is counted by model beside its tool, a run once, and priced only where there is a list price", async () => {
  const usage = new ToolUsage(new RedisMock() as unknown as Redis, `models${Date.now()}:`);
  assert.equal(await usage.modelsSince("w"), null);
  await usage.record("w", "claude", { input: 1000, cached: 5000, output: 200, cacheWrite: 400, model: "claude-opus-5-6-20261001[1m]" });
  await usage.record("w", "claude", { input: 10, cached: 0, output: 5, model: "auto" });
  // Friday Code reports each step: one run, one turn.
  await usage.record("w", "friday", { input: 70, cached: 0, output: 30, model: "own:user_1:ab12" }, true);
  await usage.record("w", "friday", { input: 90, cached: 0, output: 10, model: "own:user_1:ab12" }, false);
  await usage.record("w", "claude", { input: 0, cached: 0, output: 0, model: "claude-opus-5-6" });

  const [today] = await usage.history("w", 1);
  assert.equal(await usage.modelsSince("w"), today!.day);
  assert.deepEqual(today!.tools.claude, { input: 1010, cached: 5000, output: 205, turns: 2 }, "the tool's own count is as it was");
  assert.deepEqual(today!.tools.friday, { input: 160, cached: 0, output: 40, turns: 1 });
  const by = Object.fromEntries(today!.models!.map((m) => [`${m.tool}:${m.model}`, m]));
  assert.deepEqual(by["claude:claude-opus-5-6"], { tool: "claude", model: "claude-opus-5-6", input: 1000, cached: 5000, output: 200, write: 400, turns: 1 });
  assert.equal(by["claude:"]!.turns, 1, "a turn whose tool never said its model is kept apart");
  assert.deepEqual([by["friday:own:ab12"]!.input, by["friday:own:ab12"]!.turns], [160, 1], "one of your own, by its entry, never whose it is");

  const priced = withCost([today!])[0]!.models!;
  const p = priceFor("claude", "claude-opus-5-6")!;
  const opus = priced.find((m) => m.model === "claude-opus-5-6")!;
  assert.ok(Math.abs(opus.usd! - (600 * p.in + 400 * p.write + 5000 * p.read + 200 * p.out) / 1e6) < 1e-9, `${opus.usd}`);
  assert.equal(priced.find((m) => m.model === "")!.usd, null);
  assert.equal(priced.find((m) => m.model === "own:ab12")!.usd, null);
});

test("your keys: known by their ending only, switched off without losing anything, replaced once the server takes the new one, and removed with their models", async (t) => {
  let takes = "Bearer sk-made-up-first-0001";
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== takes) return void res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Incorrect API key" } }));
    res.end(JSON.stringify({ data: [{ id: "a" }, { id: "b" }] }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const home = await mkdtemp(path.join(tmpdir(), "friday-keys-"));
  const was = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  t.after(async () => {
    server.close();
    for (const [k, v] of Object.entries(was)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
    await rm(home, { recursive: true, force: true });
  });
  const own = await import("../src/runner/own-models.js");

  assert.equal(own.keyEnd("sk-ant-api03-abcdefgh4f2a"), "sk-ant-…4f2a");
  assert.equal(own.keyEnd("0123456789abcdefgh"), "…efgh");
  assert.equal(own.keyEnd("short-key"), undefined, "a short key shows nothing of itself");

  const { added } = await own.addOwnModels({ baseUrl: base, apiKey: "sk-made-up-first-0001", models: ["a", "b"] });
  assert.equal(added[0]!.keyEnd, "sk-…0001");
  assert.ok(!JSON.stringify(await own.listOwnModels()).includes("made-up"), "never more of it than that");

  await own.switchOwnModel({ id: added[0]!.id, on: false });
  let list = (await own.listOwnModels()).models;
  assert.deepEqual(list.map((m) => !!m.off), [true, false]);
  await own.saveOwnModel({ id: added[0]!.id, name: "First" });
  assert.equal((await own.listOwnModels()).models[0]!.off, true, "a rename leaves it switched off");
  await own.switchOwnModel({ id: added[0]!.id, on: true });
  assert.equal((await own.listOwnModels()).models[0]!.off, undefined);

  // Refused: the old one stays.
  await assert.rejects(own.replaceOwnKey({ id: added[0]!.id, apiKey: "sk-made-up-wrong-0002" }), /didn't accept the key/);
  assert.equal((await own.listOwnModels()).models[0]!.keyEnd, "sk-…0001");
  takes = "Bearer sk-made-up-second-0003";
  assert.deepEqual(await own.replaceOwnKey({ id: added[0]!.id, apiKey: "sk-made-up-second-0003" }), { keyEnd: "sk-…0003" });
  list = (await own.listOwnModels()).models;
  assert.deepEqual(list.map((m) => m.keyEnd), ["sk-…0003", "sk-…0003"], "every model on that server");
  // A sign-in's token isn't a key, whichever way it is pasted.
  await assert.rejects(own.replaceOwnKey({ id: added[0]!.id, apiKey: "sk-ant-oat01-made-up-made-up" }));

  await own.addOwnModels({ baseUrl: "http://127.0.0.1:9/v1", models: ["elsewhere"] });
  assert.equal((await own.removeOwnServer({ id: added[1]!.id })).removed.length, 2);
  assert.deepEqual((await own.listOwnModels()).models.map((m) => m.model), ["elsewhere"]);
  assert.ok(!(await readFile(path.join(home, ".friday", "models.json"), "utf8")).includes("sk-made-up"), "and the key is off this computer");
});

test("this computer's memory: its parts add up, and what models could have is what is free within their share", () => {
  const gb = 1e9;
  assert.deepEqual(memoryParts({ total: 48 * gb, budget: 36 * gb, available: 12 * gb, models: 21 * gb }), { apps: 15 * gb, free: 12 * gb, forModels: 12 * gb });
  assert.deepEqual(memoryParts({ total: 48 * gb, budget: 36 * gb, available: 40 * gb, models: 0 }), { apps: 8 * gb, free: 40 * gb, forModels: 36 * gb }, "never past the share models get");
  // A model's file counted as free to take back: it comes out of the free part, never below nothing.
  assert.deepEqual(memoryParts({ total: 48 * gb, budget: 36 * gb, available: 40 * gb, models: 21 * gb }), { apps: 8 * gb, free: 19 * gb, forModels: 15 * gb });
  assert.equal(memoryParts({ total: 16 * gb, budget: 12 * gb, available: 1 * gb, models: 14 * gb }).forModels, 0);

  assert.equal(macAvailable("Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                               100.\nPages active: 5.\nPages purgeable:                          10.\nFile-backed pages:                        50.\n"), 160 * 16384);
  assert.equal(macAvailable(""), null);
  assert.deepEqual(["Apple M4 Pro", "Intel(R) Core(TM) i7-1185G7 @ 3.00GHz", "AMD Ryzen 9 7950X 16-Core Processor            "].map(chipName), ["M4 Pro", "Intel Core i7-1185G7", "AMD Ryzen 9 7950X"]);
});
