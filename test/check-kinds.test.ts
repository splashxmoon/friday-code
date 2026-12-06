import assert from "node:assert/strict";
import test from "node:test";
import { kindOf } from "../src/verdict.js";

// Arun, 2026-12-02: "as a user this doesnt even give me any info": a run that only read a file in a folder named live-attack-test
// showed "Ran the tests · passed". A check is a command whose program runs one, never a word somewhere in it.
test("only a real check counts as one: a folder or file named with the word is not", () => {
  for (const c of ["cat /tmp/live-attack-test/slow-login/truth.txt; date -u +%T", "grep -rn build src/", "ls tests/", "cat test/x.ts", "git commit -m 'fix tests and build'", "echo lint"]) assert.equal(kindOf(c), null, c);
});

test("real checks are known by their program", () => {
  const cases: [string, string][] = [
    ["npm test", "tests"],
    ["cd app && npx vitest run", "tests"],
    ["go test ./...", "tests"],
    ["python -m pytest -q", "tests"],
    ["npm run build", "build"],
    ["tsc -b", "build"],
    ["cargo build --release", "build"],
    ["npx tsc --noEmit -p .", "types"],
    ["npm run typecheck", "types"],
    ["mypy src", "types"],
    ["cd app && pnpm lint", "lint"],
    ["npx eslint .", "lint"],
    ["ruff check .", "lint"],
  ];
  for (const [c, k] of cases) assert.equal(kindOf(c), k, c);
});
