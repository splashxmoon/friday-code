// Export's words (save-file.ts): nothing after a cancel, never "Saved" for a save that didn't happen (settings-16, start-27).
import assert from "node:assert/strict";
import { test } from "node:test";
import { saveBlob, saveInFolder, savedWords } from "../src/client/save-file.js";

test("a cancelled save says nothing; a saved one says Saved", () => {
  assert.equal(savedWords("x.json", "cancelled"), null);
  assert.deepEqual(savedWords("x.json", "saved"), { ok: true, text: "Saved x.json." });
  assert.equal(savedWords("x.json", "failed")?.ok, false);
  assert.ok(!savedWords("x.json", "downloaded")?.text.startsWith("Saved"));
});

test("a save that fails half way leaves nothing behind, and a full disk is called that", async () => {
  const full = Object.assign(new Error("no room"), { name: "QuotaExceededError" });
  const said: string[] = [];
  const there = new Set<string>();
  const handle = (name: string, bad: boolean) => ({ name, createWritable: async () => ({ write: async () => { if (bad) throw full; }, close: async () => void said.push(`closed ${name}`), abort: async () => void said.push(`dropped ${name}`) }) });
  const g = globalThis as Record<string, unknown>;
  const was = [g.showSaveFilePicker, g.showDirectoryPicker];
  try {
    g.showSaveFilePicker = async () => handle("a.png", true);
    assert.deepEqual(await saveBlob("a.png", new Blob(["x"], { type: "image/png" }), "PNG"), { result: "full", as: "a.png" });
    assert.match(savedWords("a.png", "full")!.text, /disk is full/);
    g.showDirectoryPicker = async () => ({
      name: "Out",
      getFileHandle: async (n: string, o?: { create?: boolean }) => {
        if (!there.has(n) && !o?.create) throw Object.assign(new Error("none"), { name: "NotFoundError" });
        there.add(n);
        return handle(n, n === "b.png");
      },
      removeEntry: async (n: string) => void there.delete(n),
    });
    const files = ["a.png", "b.png"].map((name) => ({ name, blob: new Blob(["x"]) }));
    assert.deepEqual(await saveInFolder(files), { result: "full", folder: "Out", saved: 1 });
    assert.deepEqual([[...there], said], [["a.png"], ["dropped a.png", "closed a.png", "dropped b.png"]]);
  } finally {
    [g.showSaveFilePicker, g.showDirectoryPicker] = was;
  }
});
