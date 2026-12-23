import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { inWorkOf } from "../src/artifact-model.js";
import { ArtifactStore } from "../src/artifacts.js";

// What the person makes in a mate's Work is in that mate's Work: it was gone on Back (the 2026-12-22 desktop pass, crew-2).
test("the person's own new artifact is in the Work it was made in, and one from before has a place to be found", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "friday-work-mine-"));
  try {
    const s = new ArtifactStore(dir);
    const you = { lane: "you", name: "Me" };
    await s.make("s1", you, "doc", "In Ivy's", "Hi", undefined, "l-ivy");
    await s.make("s1", you, "doc", "From before", "Hi");
    await s.make("s1", { lane: "l-rex", name: "Rex" }, "doc", "Rex's", "Hi");
    const of = async (lane: string) => (await s.summaries("s1")).filter((a) => inWorkOf(a, lane)).map((a) => a.title).sort();
    assert.deepEqual(await of("l-ivy"), ["From before", "In Ivy's"]);
    assert.deepEqual(await of("l-rex"), ["From before", "Rex's"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
