import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ArtifactStore } from "../src/artifacts.js";

// A comment on words of a Doc quotes them as they are shown, and was refused when any were bold, code or a link: the Doc is kept
// as Markdown (the 2026-12-22 desktop pass, crew-5).
test("a comment on a Doc quotes its words as shown, whatever they are written with", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "friday-doc-quote-"));
  try {
    const s = new ArtifactStore(dir);
    const me = { lane: "you", name: "Me" };
    const body = "# The plan\n\nShip **the new pricing** in *June*, run `npm test` and read [the notes](https://x.test/a_(b)) first.\n\n1. Tell R&amp;D\n2. Then ~~nobody~~ \\*everyone\\*\n\n- [ ] Buy a_long_name\n\n> Quoted\n> words\n";
    const doc = await s.make("s1", me, "doc", "Plan", body);
    const on = async (q: string) => await s.note("s1", doc.id, me, "Why?", q);
    for (const q of ["Ship the new pricing in June", "run npm test and read the notes first.", "The plan Ship the new", "Tell R&D Then nobody *everyone*", "Buy a_long_name", "Quoted words"]) {
      const n = await on(q);
      assert.ok(n && !("error" in n), `${q}: ${JSON.stringify(n)}`);
      assert.equal(n.quote, q, "kept as it is shown");
    }
    for (const q of ["Ship the old pricing", "---- ----"]) {
      const n = await on(q);
      assert.ok(n && "error" in n && /isn't in it/.test(n.error), `${q}: ${JSON.stringify(n)}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
