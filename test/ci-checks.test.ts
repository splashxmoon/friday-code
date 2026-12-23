import assert from "node:assert/strict";
import { test } from "node:test";
import { checksFrom, rollup } from "../src/runner/ci-checks.js";

test("gh's checks as the overview counts them: cancelled is failed, skipped is passed, a status context's state stands in", () => {
  const checks = checksFrom([
    { name: "lint", workflow: "CI", bucket: "pass", link: "https://github.com/o/r/actions/runs/11/job/22" },
    { name: "unit", bucket: "fail", link: "https://github.com/o/r/actions/runs/11/job/33" },
    { name: "e2e", bucket: "pending" },
    { name: "docs", bucket: "skipping" },
    { name: "deploy", bucket: "cancel" },
    { name: "vercel", state: "SUCCESS" },
    { name: "", bucket: "pass" },
    null,
  ]);
  assert.equal(checks.length, 6);
  assert.equal(checks[1]!.runId, "11");
  assert.equal(checks[1]!.jobId, "33");
  assert.equal(checks[5]!.bucket, "pass");
  assert.deepEqual(rollup(checks), { counts: { pass: 3, fail: 2, pending: 1 }, state: "failing" });
  assert.equal(rollup(checks.filter((c) => c.bucket === "pending")).state, "running");
  assert.equal(rollup(checks.filter((c) => c.bucket === "pass")).state, "passing");
  assert.equal(rollup([]).state, "none");
  assert.deepEqual(checksFrom("nope"), []);
});

test("checks that share a name are told apart by id: the passing one is not the failing one", () => {
  const checks = checksFrom([
    { name: "build", workflow: "push", bucket: "pass", link: "https://github.com/o/r/actions/runs/1/job/10" },
    { name: "build", workflow: "pull_request", bucket: "fail", link: "https://github.com/o/r/actions/runs/2/job/20" },
    { name: "ctx", bucket: "pass" },
    { name: "ctx", bucket: "fail" },
  ]);
  assert.equal(new Set(checks.map((c) => c.id)).size, 4);
  assert.equal(checks[1]!.id, "job:20");
});
