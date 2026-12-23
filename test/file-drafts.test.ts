import assert from "node:assert/strict";
import test from "node:test";

const holds = new Set<unknown>();
Object.assign(globalThis, { addEventListener: (_: string, f: unknown) => void holds.add(f), removeEventListener: (_: string, f: unknown) => void holds.delete(f) });
const { draftOf, draftsOf, keepDraft } = await import("../src/client/file-drafts.js");

test("a file's unsaved text is kept by session, path and folder, and holds the window until none is left", () => {
  keepDraft("s1", "src/a.ts", "one");
  keepDraft("s1", "src/a.ts", "theirs", "l2");
  keepDraft("s2", "src/a.ts", "");
  assert.deepEqual(draftsOf("s1"), { "src/a.ts": "one" });
  assert.equal(draftOf("s1", "src/a.ts", "l2"), "theirs");
  assert.deepEqual(draftsOf("s2"), { "src/a.ts": "" }, "a file emptied is a change too");
  assert.equal(holds.size, 1);
  keepDraft("s1", "src/a.ts", undefined);
  assert.deepEqual(draftsOf("s1"), {});
  keepDraft("s1", "src/a.ts", undefined, "l2");
  assert.equal(holds.size, 1);
  keepDraft("s2", "src/a.ts", undefined);
  assert.equal(holds.size, 0);
});
