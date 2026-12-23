// Another Friday window changed the look (prefs.ts onOtherWindow): this one follows without a reload (settings-5, pages-34).
import assert from "node:assert/strict";
import { test } from "node:test";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
const props = new Map<string, string>();
const classes = new Set<string>();
const style = {
  setProperty: (k: string, v: string) => void (v ? props.set(k, v) : props.delete(k)),
  removeProperty: (k: string) => void props.delete(k),
  [Symbol.iterator]: () => [...props.keys()][Symbol.iterator](),
};
const classList = {
  contains: (c: string) => classes.has(c),
  add: (c: string) => void classes.add(c),
  remove: (c: string) => void classes.delete(c),
  toggle: (c: string, on?: boolean) => ((on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c), classes.has(c)),
};
(globalThis as { document?: unknown }).document = {
  documentElement: { style, classList, dataset: {} },
  addEventListener() {},
  getElementById: () => null,
};
(globalThis as { window?: unknown }).window = globalThis;
(globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
(globalThis as { dispatchEvent?: unknown }).dispatchEvent ??= () => true;
(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {};
const { onOtherWindow } = await import("../src/client/prefs.js");

test("a text size saved in another window is put on this page", () => {
  store.set("mpa.textSize", "120");
  onOtherWindow("mpa.textSize");
  assert.equal(props.get("zoom"), "1.2");
});

test("a light theme chosen in another window turns this page light", () => {
  classes.add("dark");
  store.set("mpa.theme", "light");
  onOtherWindow("mpa.theme");
  assert.equal(classes.has("dark"), false);
});

test("a key that isn't a look setting changes nothing", () => {
  store.set("mpa.textSize", "90");
  onOtherWindow("something.else");
  assert.equal(props.get("zoom"), "1.2");
});
