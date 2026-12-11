import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readRepo } from "../src/runner/repo-read.js";

test("a folder of thousands doesn't take the whole listing: every folder beside it is still listed, and the cut is said (2026-12-10)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "friday-tree-fair-"));
  try {
    await mkdir(path.join(dir, "data"));
    await mkdir(path.join(dir, "src"));
    await mkdir(path.join(dir, "tests"));
    await Promise.all(Array.from({ length: 1500 }, (_, i) => writeFile(path.join(dir, "data", `row-${i}.json`), "{}")));
    await writeFile(path.join(dir, "src", "main.py"), "x = 1\n");
    await writeFile(path.join(dir, "tests", "test_main.py"), "x = 1\n");
    await writeFile(path.join(dir, "README.md"), "hi\n");
    const out = String(await readRepo(dir, { op: "tree", mode: "plan" } as never));
    const lines = out.split("\n");
    for (const f of ["README.md", "src/main.py", "tests/test_main.py"]) assert.ok(lines.includes(f), `${f} is listed`);
    assert.ok(lines.some((l) => l.startsWith("data/")), "some of the big folder too");
    assert.match(out, /\[listing stopped at \d+ files/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
