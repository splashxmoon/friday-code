// The Models page (2026-12-22): its sums, how a tool's windows become rows, which file of a model a size means, and every old
// address landing on the tab that holds it now. The page itself is walked in e2e/local-models-page.spec.ts.
import assert from "node:assert/strict";
import test from "node:test";
import type { UsageDay } from "../src/tool-usage.js";
import { apiCost, byModel, byWho, dollars, fromCache, type OwnRef } from "../src/client/models/activity.js";
import { bitsOf, fitWord, modelName, pickQuant, repoName, timeLeft } from "../src/client/models/fit.js";
import { level, linesOf, planWords, readAgo, resetWords, roomiest } from "../src/client/models/limit-rows.js";
import { cleanAddress, providerName, startWith } from "../src/client/models/providers.js";
import { isModelsTab, modelsAt, modelsTabOf } from "../src/client/models/tabs.js";
import { lastUsed, ownUse } from "../src/client/models/use-by-model.js";
import type { Win } from "../src/client/limitHistory.js";
import { setEdition } from "../src/client/edition.js";

const own = new Map<string, OwnRef>([
  ["qwen", { id: "qwen", name: "Qwen3 Coder 30B", local: true }],
  ["groq", { id: "groq", name: "llama-4-maverick", local: false }],
]);
const day = (d: string, more: Partial<UsageDay>): UsageDay => ({ day: d, tools: {}, ...more }) as UsageDay;
const days: UsageDay[] = [
  day("2026-12-20", { tools: { claude: { input: 100, cached: 900, output: 50, turns: 3 } } }),
  day("2026-12-21", {
    tools: { claude: { input: 1000, cached: 9000, output: 500, turns: 4 }, friday: { input: 300, cached: 0, output: 60, turns: 3 } },
    models: [
      { tool: "claude", model: "opus", input: 1000, cached: 9000, output: 500, write: 0, turns: 4, usd: 12 },
      { tool: "friday", model: "own:qwen", input: 200, cached: 0, output: 40, write: 0, turns: 1 },
      { tool: "friday", model: "own:groq", input: 50, cached: 0, output: 10, write: 0, turns: 1 },
      { tool: "friday", model: "own:gone", input: 50, cached: 0, output: 10, write: 0, turns: 1 },
    ],
  }),
];

test("activity: a local model's work is This computer's, a keyed one's API keys', a removed one's stays Friday Code's; nothing is counted twice", () => {
  const rows = byWho(days, own);
  assert.deepEqual(rows.map((r) => [r.who, r.count.input + r.count.output, r.count.turns]), [["claude", 1650, 7], ["computer", 240, 1], ["friday", 60, 1], ["keys", 60, 1]]);
  assert.equal(rows.reduce((n, r) => n + r.count.input + r.count.output, 0), 100 + 50 + 1000 + 500 + 300 + 60);
  assert.equal(fromCache({ input: 0, cached: 0, output: 9 }), "");
  assert.equal(fromCache({ input: 100, cached: 900, output: 0 }), "90%");
});

test("activity: by model only from the days that kept models; the cost only for priced turns, with how much of the use it covers", () => {
  const rows = byModel(days, own);
  assert.deepEqual(rows.map((r) => r.who), ["claude", "computer", "keys", "friday"]);
  assert.equal(rows.at(-1)!.name, "A removed model");
  const cost = apiCost(days, own)!;
  assert.equal(cost.usd, 12);
  assert.ok(cost.part > 0.85 && cost.part < 0.9, `partly priced: ${cost.part}`);
  assert.equal(apiCost([days[0]!], own), null, "no price known: no figure, never a guess");
  assert.deepEqual([dollars(1840.4), dollars(3.456), dollars(0.001)], ["$1,840", "$3.46", "under $0.01"]);
});

const win = (label: string, used: number, minutes?: number): Win => ({ key: label, label, used, resetsAt: 0, ...(minutes ? { minutes } : {}) }) as unknown as Win;
test("limits: a month is said as a month, a model's own week gets a row of its own, and the roomiest account is said only when there is one", () => {
  const claude = linesOf([win("5h", 38, 300), win("Weekly", 43, 10_080), win("Weekly · Fable", 71, 10_080)]);
  assert.deepEqual(claude.map((l) => [l.of, l.five?.used ?? null, l.week?.used ?? null]), [["", 38, 43], ["Fable", null, 71]]);
  const signedIn = linesOf([win("Session", 5, 300), win("Weekly", 35, 10_080), win("Weekly · Fable", 14, 10_080)]);
  assert.deepEqual(signedIn.map((l) => [l.of, l.five?.used ?? null, l.week?.used ?? null]), [["", 5, 35], ["Fable", null, 14]], "an account's own \"Session\" window is its five hours, not a row of its own");
  const cursor = linesOf([win("Monthly", 40, 43_200)]);
  assert.deepEqual(cursor.map((l) => [l.of, l.five, l.week?.used, l.weekOf]), [["", null, 40, "of the month"]]);
  assert.deepEqual(linesOf([]), []);
  assert.deepEqual([level(69), level(70), level(89), level(90)], ["ok", "warm", "warm", "hot"]);
  assert.equal(roomiest([{ key: "a", wins: [win("5h", 38)], out: false }]), null, "one account: nothing to compare");
  assert.equal(roomiest([{ key: "a", wins: [win("5h", 38)], out: false }, { key: "b", wins: [win("5h", 9)], out: false }]), "b");
  assert.equal(roomiest([{ key: "a", wins: [win("5h", 9)], out: false }, { key: "b", wins: [win("5h", 9)], out: false }]), null, "a tie says neither");
  assert.equal(planWords("antigravity", "antigravity starter quota"), "starter quota".replace(/^s/, "s"));
});

test("limits: times in words", () => {
  const now = new Date("2026-12-21T12:00:00").getTime();
  assert.equal(readAgo(now - 5_000, now), "just now");
  assert.equal(readAgo(now - 120_000, now), "2 min ago");
  assert.match(readAgo(now - 2 * 3_600_000, now), /^at /);
  assert.equal(resetWords(now / 1000 + 175 * 60, now), "2h 55m");
  assert.equal(resetWords(now / 1000 + 30, now), "1m");
  assert.equal(resetWords(now / 1000 + 4 * 86_400, now), "Fri");
  assert.equal(resetWords(now / 1000 + 11 * 86_400, now), "Jan 1");
});

test("get a model: a size means a file, never one of two bits while there is better; the fit in words", () => {
  const q = (quant: string, bytes: number) => ({ quant, bytes }) as Parameters<typeof pickQuant>[0][number];
  const all = [q("Q2_K", 2), q("Q3_K_M", 3), q("Q4_K_S", 4), q("Q4_K_M", 4.2), q("Q6_K", 6), q("Q8_0", 8), q("F16", 16)];
  assert.deepEqual((["smaller", "balanced", "best"] as const).map((s) => pickQuant(all, s)!.quant), ["Q3_K_M", "Q4_K_M", "Q8_0"]);
  assert.equal(pickQuant([q("Q2_K", 2)], "best")!.quant, "Q2_K", "the only one there is");
  assert.equal(pickQuant([], "best"), undefined);
  assert.equal(bitsOf("mxfp4"), 4);
  assert.equal(fitWord({ need: 5, fit: "ok" }, 48, true), "Runs fast");
  assert.equal(fitWord({ need: 5, fit: "ok" }, 48, false), "Runs well", "no graphics cores: never fast");
  assert.equal(fitWord({ need: 30, fit: "ok" }, 48, true), "Runs well");
  assert.equal(fitWord({ need: 47, fit: "tight" }, 48, true), "Tight");
  assert.equal(fitWord({ need: 90, fit: "no" }, 48, true), "Won't fit");
  assert.equal(repoName("unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF"), "Qwen3 Coder 30B A3B Instruct");
  assert.deepEqual([timeLeft(0, 100, 0), timeLeft(0, 100, 10), timeLeft(0, 600, 5), timeLeft(0, 9000, 1)], ["", "under a minute left", "2 min left", "2 h 30 min left"]);
});

test("API keys: what a new key starts with, addresses cleaned, use this month and last used", () => {
  assert.deepEqual(startWith(["a", "b", "c"], ["c", "z", "a"]).sort(), ["a", "c"], "only picks the provider really has");
  assert.ok(startWith(["a", "b"], ["z"]).length > 0, "none of the picks: still something to use");
  assert.equal(cleanAddress(" https://api.example.com/v1/chat/completions "), "https://api.example.com/v1");
  assert.equal(cleanAddress("http://localhost:8000/v1//"), "http://localhost:8000/v1");
  assert.equal(providerName("anthropic"), "Anthropic");
  assert.equal(providerName("custom"), undefined);
  const use = ownUse([...days, day("2026-11-30", { models: [{ tool: "friday", model: "own:groq", input: 999, cached: 0, output: 0, write: 0, turns: 1 }] })], "2026-12-22");
  assert.deepEqual(use.get("groq"), { month: 60, last: "2026-12-21" }, "last month's use isn't this month's");
  assert.deepEqual([lastUsed("2026-12-22", "2026-12-22"), lastUsed("2026-12-21", "2026-12-22"), lastUsed("2026-12-14", "2026-12-22")], ["today", "yesterday", "Dec 14"]);
});

test("every old address has a tab; Credits used stays the hosted edition's own Settings page", () => {
  setEdition("local");
  assert.deepEqual(["usage", "usage-limits", "default-model", "local-models", "own-models", "models"].map(modelsTabOf), ["usage", "usage", "usage", "computer", "keys", "keys"]);
  assert.deepEqual([modelsTabOf("appearance"), modelsTabOf(""), modelsTabOf(null), modelsTabOf("constructor")], [undefined, undefined, undefined, undefined]);
  assert.deepEqual([modelsAt("default-model"), modelsAt("usage-limits")], ["default-model", undefined]);
  assert.ok(isModelsTab("keys") && !isModelsTab("limits") && !isModelsTab(null));
});

test("a model file is called by its model's name, without how it was packed", () => {
  assert.deepEqual(
    ["Qwen3-Coder-30B-A3B-Instruct-Q4_K_M", "gemma-3-12b-it-Q4_K_M", "Devstral-Small-2507-UD-Q5_K_XL", "gpt-oss-20b-mxfp4", "phi-4-mini-instruct-Q8_0", "qwen2.5-coder:7b", "Q4_K_M"].map(modelName),
    ["Qwen3 Coder 30B A3B", "gemma 3 12B", "Devstral Small 2507", "gpt-oss 20B", "phi 4 mini", "qwen2.5 coder:7B", "Q4 K M"],
  );
  assert.equal(repoName("unsloth/gpt-oss-20b-GGUF"), "gpt-oss 20B");
});

test("a week's reset says its time; credits never read $-0.00", async () => {
  const { resetAt, creditWords } = await import("../src/client/models/limit-rows.js");
  const now = new Date(2026, 11, 22, 11, 0).getTime();
  const at = (d: Date) => d.getTime() / 1000;
  assert.equal(resetAt(at(new Date(2026, 11, 22, 14, 38)), now), "3h 38m", "within the day: how long");
  assert.equal(resetAt(at(new Date(2026, 11, 27, 9, 0)), now), "Sun 9:00 AM", "within the week: the day and its time");
  assert.equal(resetAt(at(new Date(2027, 0, 2, 17, 30)), now), "Jan 2, 5:30 PM", "after it: the date and its time");
  assert.equal(creditWords(-0.001), "$0.00 of credits left");
  assert.equal(creditWords(-0), "$0.00 of credits left");
  assert.equal(creditWords(12.5), "$12.50 of credits left");
  assert.equal(creditWords(-1.2), "-$1.20 of credits left");
});
