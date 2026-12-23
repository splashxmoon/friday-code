// crew-14: a crew mate's own folder and knowledge folders, given at its start, aren't kept as the project's for new threads there.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { savedDirs, startDirs } from "../src/runner/extra-dirs.js";

let dir = "";
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "friday-mate-dirs-"));
  process.env.FRIDAY_EXTRA_DIRS = path.join(dir, "extra-dirs.json");
});
after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));

test("a mate's start gives its tool the folders and keeps none for the project; a person's start keeps them", async () => {
  const repo = path.join(dir, "shop-front");
  const own = path.join(dir, "crew", "iris");
  const brand = path.join(dir, "brand");
  for (const d of [repo, own, brand]) await mkdir(d, { recursive: true });
  const at = (p: unknown) => path.resolve(String(p));
  assert.deepEqual(await startDirs([own, brand], repo, at, { keep: false }), [own, brand]);
  assert.deepEqual(await savedDirs(repo), [], "nothing kept for the project");
  assert.deepEqual(await startDirs([brand], repo, at), [brand]);
  assert.deepEqual(await savedDirs(repo), [brand], "the person's own choice is kept");
});
