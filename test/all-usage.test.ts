// What every account of the coding tools here used, counted from the tools' own logs (runner/all-usage.ts): a home of its own, made-up
// transcripts, never this computer's.
import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import { after, before, test } from "node:test";

let home = "";
const saved = { ...process.env };
before(async () => {
  home = await mkdtemp(path.join(tmpdir(), "friday-all-usage-"));
  for (const k of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_DATA_HOME", "OPENCODE_DATA_DIR", "OPENCODE_DB"]) delete process.env[k];
  process.env.HOME = process.env.USERPROFILE = home;
  process.env.FRIDAY_STATE_DIR = path.join(home, ".friday");
});
after(async () => {
  process.env = saved;
  await rm(home, { recursive: true, force: true });
});

const NOW = new Date(2026, 11, 22, 15).getTime();
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
let n = 0;
type Said = { id?: string; model?: string; at?: number; sid?: string; cwd?: string; in?: number; w5?: number; w60?: number; read?: number; out?: number };
const said = (o: Said) =>
  JSON.stringify({ type: "assistant", sessionId: o.sid ?? "s1", cwd: o.cwd ?? "/gone/shop", timestamp: ago(o.at ?? 1), message: { id: o.id ?? `msg_${String(++n).padStart(20, "0")}`, model: o.model ?? "claude-opus-5-6", usage: { input_tokens: o.in ?? 0, cache_creation_input_tokens: (o.w5 ?? 0) + (o.w60 ?? 0), cache_read_input_tokens: o.read ?? 0, output_tokens: o.out ?? 0, cache_creation: { ephemeral_5m_input_tokens: o.w5 ?? 0, ephemeral_1h_input_tokens: o.w60 ?? 0 } } } });
async function log(file: string, lines: string[], eol = "\n") {
  const at = path.join(home, file);
  await mkdir(path.dirname(at), { recursive: true });
  await writeFile(at, lines.map((l) => l + eol).join(""));
  return at;
}
const M = 1_000_000;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const people: Record<string, string> = { ".claude": "main@example.com", ".claude-two": "two@example.com" };
const who = async (_: string, dir: string) => people[path.basename(dir)] ?? null;

test("every account's use, once each: repeats, copies, linked folders, prices by kind, the range it is in", async () => {
  const { countUsage } = await import("../src/runner/all-usage.js");
  const twice = said({ id: "msg_same_reply_00000001", out: 10 });
  const main = await log(".claude/projects/-shop/s1.jsonl", [
    twice,
    said({ id: "msg_same_reply_00000001", out: M }), // $20, said again when it was done
    JSON.stringify({ type: "user", message: { content: 'the words "usage":{ in a message are not a count' } }),
    "not json, \"usage\":{ at all",
    said({ model: "<synthetic>", in: M }),
    said({ read: 10 * M, w5: M, w60: M }), // $2 + $5 + $8
    said({ model: "claude-haiku-5-5", in: 50_000, read: 60_000, at: 40 }), // over 100,000: 5 x ($0.005 + $0.0006)
  ], "\r\n");
  // Another account's folder, with a conversation carried over from the first.
  await log(".claude-two/projects/-shop/s2.jsonl", [said({ id: "msg_same_reply_00000001", out: M, sid: "s2" }), said({ sid: "s2", model: "claude-sonnet-5-6", in: M, at: 20 })]);
  // An account Friday added keeps its transcripts in the default folder: the same ones, not more.
  await mkdir(path.join(home, ".friday/accounts/claude/team"), { recursive: true });
  await symlink(path.join(home, ".claude/projects"), path.join(home, ".friday/accounts/claude/team/projects"), "junction");
  await log(".claude/projects/-shop/s3.jsonl", [said({ sid: "s3", in: M, at: 100 }), said({ sid: "s3", in: M, at: 2, cwd: "/gone/copies/shop-0a1b2c3d" })]);

  const a = await countUsage({ now: NOW, who });
  near(a.ranges![7].usd, 20 + 15 + 4);
  near(a.ranges![30].usd, 39 + 2);
  near(a.ranges![90].usd, 41 + 0.028);
  assert.equal(a.ranges![7].tokens, M + 12 * M + M);
  near(a.ranges![7].saved, 10 * 3.8);
  assert.equal(a.days.length, 90);
  assert.equal(a.days.at(-1)![0], "2026-12-22");
  near(a.days.reduce((s, d) => s + (d[1].claude?.[0] ?? 0), 0), a.ranges![90].usd);
  assert.deepEqual(a.ranges![90].projects.map((p) => p.name), ["shop"], "a copy that is gone is its project's");
  const by = Object.fromEntries(a.ranges![90].accounts.map((x) => [x.name, Math.round(x.usd * 1000) / 1000]));
  assert.deepEqual(by, { "main@example.com": 39.028, "two@example.com": 2 });

  // Later: only what is new is added, a line still being written waits, and a transcript cleaned away stays counted.
  await appendFile(main, `${said({ out: M })}\r\n${said({ out: M }).slice(0, 80)}`);
  await unlink(path.join(home, ".claude-two/projects/-shop/s2.jsonl"));
  const b = await countUsage({ now: NOW, who });
  near(b.ranges![90].usd, a.ranges![90].usd + 20);
  // Counted from nothing, but for the transcript that is gone, it comes to the same.
  assert.ok(!(await readFile(path.join(home, ".friday/usage-logs.json"), "utf8")).includes("example.com"), "no email is kept");
  await rm(path.join(home, ".friday/usage-logs.json"));
  near((await countUsage({ now: NOW, who })).ranges![90].usd, b.ranges![90].usd - 2);
});

test("Codex: each reply by its running total, told twice counted once; a model with no price is counted in tokens only", async () => {
  const { countUsage } = await import("../src/runner/all-usage.js");
  const before = (await countUsage({ now: NOW, who })).ranges![90];
  const count = (total: number, u: Record<string, number>) => JSON.stringify({ type: "event_msg", timestamp: ago(1), payload: { type: "token_count", info: { total_token_usage: { total_tokens: total }, last_token_usage: u } } });
  const turn = (model: string) => JSON.stringify({ type: "turn_context", payload: { model } });
  await log(".codex/sessions/2026/12/21/rollout-a.jsonl", [
    JSON.stringify({ type: "session_meta", payload: { id: "codex-session-000001", cwd: "/gone/api" } }),
    turn("gpt-6.2-sol"),
    count(1, { input_tokens: 2 * M, cached_input_tokens: M, output_tokens: M }), // $2 + $0.10 + $10
    count(1, { input_tokens: 2 * M, cached_input_tokens: M, output_tokens: M }),
    turn("someone-elses-model"),
    count(2, { input_tokens: 5, cached_input_tokens: 0, output_tokens: 5 }),
  ]);
  const t = (await countUsage({ now: NOW, who })).ranges![90];
  near(t.usd - before.usd, 12.1);
  assert.equal(t.tokens - before.tokens, 3 * M + 10);
  assert.equal(t.unpriced, 10);
  assert.equal(t.accounts.find((x) => x.tool === "codex")!.name, "Codex");
});

test("Codex's archived threads count too, packed or not: one that is in both places counts once, a broken one is left out", async () => {
  const { countUsage } = await import("../src/runner/all-usage.js");
  const before = (await countUsage({ now: NOW, who })).ranges![90];
  const thread = (sid: string, words: string) =>
    [
      { type: "session_meta", payload: { id: sid, cwd: "/gone/api" } },
      { type: "turn_context", payload: { model: "gpt-6.2-sol" } },
      // Longer than one piece of what is unpacked, so its line comes in parts.
      { type: "response_item", payload: { text: words.repeat(300_000) } },
      { type: "event_msg", timestamp: ago(1), payload: { type: "token_count", info: { total_token_usage: { total_tokens: 7 }, last_token_usage: { input_tokens: M, cached_input_tokens: 0, output_tokens: M } } } },
    ].map((l) => JSON.stringify(l));
  const packed = async (file: string, lines: string[]) => writeFile(await log(file, []), zstdCompressSync(lines.map((l) => `${l}\n`).join("")));
  await log(".codex/sessions/2026/12/21/rollout-b.jsonl", thread("codex-session-000002", "é one "));
  await log(".codex/archived_sessions/rollout-c.jsonl", thread("codex-session-000003", "two "));
  await packed(".codex/archived_sessions/rollout-d.jsonl.zst", thread("codex-session-000004", "three "));
  await writeFile(path.join(home, ".codex/archived_sessions/rollout-e.jsonl.zst"), "not packed at all");
  const t = (await countUsage({ now: NOW, who })).ranges![90];
  assert.equal(t.tokens - before.tokens, 6 * M);
  assert.equal(t.accounts.filter((x) => x.tool === "codex").length, 1, "the archive is the same account's");

  // Archived and packed since: the same thread, still once.
  await packed(".codex/archived_sessions/rollout-b.jsonl.zst", thread("codex-session-000002", "é one "));
  assert.equal((await countUsage({ now: NOW, who })).ranges![90].tokens, t.tokens);
});

const stats = (o: object) => JSON.stringify({ version: 5, dailyModelTokensVersion: 6, lastComputedDate: "2026-12-20", ...o });
const kinds = (i: number, w: number, r: number, out: number) => ({ inputTokens: i, cacheCreationInputTokens: w, cacheReadInputTokens: r, outputTokens: out });

test("Claude Code's own Stats lead: its days as it says them, the logs after, a day whose logs are gone in it, its cost an estimate", async () => {
  const { countUsage } = await import("../src/runner/all-usage.js");
  const dir = ".claude-stats";
  const reply = said({ sid: "t1", id: "msg_stats_reply_0000001", in: M, at: 5 }); // Dec 17: $4
  await log(`${dir}/projects/-p/t1.jsonl`, [reply, reply, said({ sid: "t1", in: 3 * M, at: 1 })]); // Dec 21: $12
  // The same conversation carried on in another file, its past copied in.
  await log(`${dir}/projects/-p/t2.jsonl`, [reply, reply]);
  // Dec 17's reply is said again in it; Dec 10's logs are gone; Dec 21 is after it ends.
  const file = path.join(home, dir, "stats-cache.json");
  const good = stats({ dailyModelTokens: [{ date: "2026-12-10", tokensByModel: { "claude-opus-5-6": 4 * M } }, { date: "2026-12-17", tokensByModel: { "claude-opus-5-6": 1.5 * M } }, { date: "2026-12-21", tokensByModel: { "claude-opus-5-6": 99 * M } }], modelUsage: { "claude-opus-5-6": kinds(6 * M, 0, 0, 0) } });
  await writeFile(file, good);
  const mine = async () => (await countUsage({ now: NOW, who })).ranges![30].accounts.find((a) => a.name === "claude-stats")!;
  const got = await mine();
  assert.equal(got.tokens, (4 + 1.5 + 3) * M, "Stats' days, then the logs, no day from both");
  // Each line twice on the first reply of three lines' worth: (1+1+3+1+1)/(1+3+1) = 1.4 times. Dec 10: 4M / 1.4 at $4.
  near(got.usd, 4 + 12 + (4 / 1.4) * 4);
  near((await countUsage({ now: NOW, who })).ranges![30].approx, (4 / 1.4) * 4);

  // Not there, half written, of another version, or with a figure that isn't one: the logs, never a wrong or empty total.
  for (const bad of ["", good.slice(0, 90), good.replace('"version":5', '"version":9'), good.replace('"dailyModelTokensVersion":6', '"dailyModelTokensVersion":2'), good.replace(String(4 * M), "-1"), stats({ dailyModelTokens: [], modelUsage: {} }), "null", "[]"]) {
    await writeFile(file, bad);
    assert.equal((await mine()).tokens, 4 * M, bad.slice(0, 60));
  }
  // Cleared logs lose nothing already counted.
  await unlink(path.join(home, dir, "projects/-p/t1.jsonl"));
  await unlink(path.join(home, dir, "projects/-p/t2.jsonl"));
  assert.equal((await mine()).tokens, 4 * M);
});

test("one account signed in to in two folders is one row, with both folders' use", async () => {
  const { countUsage } = await import("../src/runner/all-usage.js");
  for (const f of [".claude-twin-a", ".claude-twin-b"]) await log(`${f}/projects/-p/${f}.jsonl`, [said({ sid: f, in: M })]);
  const both = async (tool: string, dir: string) => (path.basename(dir).startsWith(".claude-twin") ? "twin@example.com" : who(tool, dir));
  const rows = (await countUsage({ now: NOW, who: both })).ranges![90].accounts.filter((x) => x.name === "twin@example.com");
  assert.deepEqual(rows.map((x) => x.tokens), [2 * M]);
});

test("no coding tool's logs at all: nothing, and no error", async () => {
  const { countUsage } = await import("../src/runner/all-usage.js");
  const was = { ...process.env };
  const bare = path.join(home, "bare");
  await mkdir(bare);
  process.env.HOME = process.env.USERPROFILE = bare;
  process.env.FRIDAY_STATE_DIR = path.join(bare, ".friday");
  try {
    const r = await countUsage({ now: NOW });
    assert.equal(r.ranges![90].tokens, 0);
    assert.deepEqual(r.ranges![90].accounts, []);
  } finally {
    process.env = was;
  }
});
