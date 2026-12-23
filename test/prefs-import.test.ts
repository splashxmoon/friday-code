// Importing an exported settings file (prefs.ts): an export of defaults imports, and what a file leaves out goes back to default (settings-15).
import assert from "node:assert/strict";
import { test } from "node:test";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
// A page that takes anything and does nothing: only the stored settings are under test here.
const nothing: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.iterator ? function* () {} : k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : nothing),
  apply: () => nothing,
});
(globalThis as { document?: unknown }).document = nothing;
(globalThis as { window?: unknown }).window = globalThis;
(globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
(globalThis as { dispatchEvent?: unknown }).dispatchEvent ??= () => true;
(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {};
(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {};
const prefs = await import("../src/client/prefs.js");
const { exportPrefs, importPrefs } = prefs;

test("an export of defaults imports, and puts a changed setting back", () => {
  const defaults = JSON.stringify(exportPrefs());
  store.set("mpa.glass", "1");
  assert.equal(importPrefs(defaults), 0);
  assert.equal(store.get("mpa.glass"), undefined);
});

test("a file of unknown keys is still refused", () => {
  assert.throws(() => importPrefs(JSON.stringify({ app: "friday", version: 1, prefs: { nope: "1" } })), /recognises/);
});

test("a value that isn't one of a setting's choices is left out, and counted (settings-25)", () => {
  const file = JSON.stringify({ app: "friday", version: 1, prefs: { "mpa.textSize": "999", "mpa.contrast": "more" } });
  assert.equal(importPrefs(file), 1);
  assert.equal(prefs.importLeftOut, 1);
  assert.equal(store.get("mpa.textSize"), undefined);
  assert.equal(store.get("mpa.contrast"), "more");
});
