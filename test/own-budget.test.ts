// The session cache's room on a person's own computer (store.ts ownComputerBudget): a 64th of its memory, 64MB to 256MB.
import assert from "node:assert/strict";
import test from "node:test";
import { ownComputerBudget } from "../src/session/store.js";

test("a person's own computer holds a long session's log without dropping it", () => {
  const GB = 1024 ** 3, MB = 1024 ** 2;
  assert.equal(ownComputerBudget(16 * GB), 256 * MB);
  assert.equal(ownComputerBudget(8 * GB), 128 * MB);
  assert.equal(ownComputerBudget(2 * GB), 64 * MB);
  assert.equal(ownComputerBudget(64 * GB), 256 * MB);
});
