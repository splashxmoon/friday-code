// thread-4: a question card's picks and words are kept per ask while Friday runs, and go once the answer is sent.
import assert from "node:assert/strict";
import test from "node:test";
import { forgetAnswers, keepAnswer, keptAnswer } from "../src/client/kept-answers.js";

test("an ask's picks and words come back, and go with its answer", () => {
  keepAnswer("ask:s1:main:Which db?:picks", ["Postgres"]);
  keepAnswer("ask:s1:main:Which db?:own", ["with pgvector"]);
  keepAnswer("ask:s2:main:Which db?:picks", ["SQLite"]);
  assert.deepEqual(keptAnswer("ask:s1:main:Which db?:picks"), ["Postgres"]);
  assert.deepEqual(keptAnswer("ask:s1:main:Which db?:own"), ["with pgvector"]);
  forgetAnswers("ask:s1:main:Which db?");
  assert.equal(keptAnswer("ask:s1:main:Which db?:picks"), undefined);
  assert.equal(keptAnswer("ask:s1:main:Which db?:own"), undefined);
  assert.deepEqual(keptAnswer("ask:s2:main:Which db?:picks"), ["SQLite"]);
});

test("only the newest asks are kept", () => {
  for (let i = 0; i < 100; i++) keepAnswer(`k${i}`, i);
  assert.equal(keptAnswer("k0"), undefined);
  assert.equal(keptAnswer("k99"), 99);
});
