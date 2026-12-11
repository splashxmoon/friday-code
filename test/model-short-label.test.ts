import assert from "node:assert/strict";
import test from "node:test";
import { shortModelLabel, shortModelName } from "../src/model-label.js";

test("two models that shorten alike each keep the rest of their name; one alone stays short (the 2026-12-10 sweep)", () => {
  const a = "Qwen2.5-Coder-7B-Instruct-Q4_K_M.gguf";
  const b = "Qwen2.5-Coder-7B-Instruct-Q8_0.gguf";
  assert.equal(shortModelName(a), shortModelName(b));
  assert.equal(shortModelLabel(a, [a]), "Qwen2.5 Coder 7B");
  assert.equal(shortModelLabel(a, [a, b]), "Qwen2.5 Coder 7B Instruct Q4 K M");
  assert.equal(shortModelLabel(b, [a, b]), "Qwen2.5 Coder 7B Instruct Q8 0");
  const f = "meta-llama/llama-3.3-70b-instruct";
  assert.notEqual(shortModelLabel(f, [f, `${f}:free`]), shortModelLabel(`${f}:free`, [f, `${f}:free`]));
});
