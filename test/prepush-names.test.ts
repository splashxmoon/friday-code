// panels-28: new files with accented or Japanese names are read by their real name, so the key and password check sees them.
import assert from "node:assert/strict";
import test from "node:test";
import { parseDiff, unquotePath } from "../src/prepush.js";

test("git's C-quoted paths come back as written", () => {
  assert.equal(unquotePath('"b/caf\\303\\251.txt"'), "b/café.txt");
  assert.equal(unquotePath('"b/\\346\\227\\245\\346\\234\\254.md"'), "b/日本.md");
  assert.equal(unquotePath('"b/say \\"hi\\".txt"'), 'b/say "hi".txt');
  assert.equal(unquotePath("b/plain.txt"), "b/plain.txt");
  const files = parseDiff('diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"\nnew file mode 100644\n--- /dev/null\n+++ "b/caf\\303\\251.txt"\n@@ -0,0 +1 @@\n+KEY=1\n');
  assert.equal(files[0]?.path, "café.txt");
  assert.equal(files[0]?.added[0]?.text, "KEY=1");
});
