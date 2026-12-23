import assert from "node:assert/strict";
import { test } from "node:test";
import { reachForMessage } from "../src/client/smartReach.js";
import { OPEN_PR_ASK, parseReview, readReview, reviewCounts, SELF_REVIEW_ASK, TICKET_REVIEW_STEP } from "../src/client/self-review.js";


test("a review report is read, with bad parts made safe", () => {
  const f = parseReview(JSON.stringify([
    { title: "Missing Retry-After waited 0 ms", severity: "bug", status: "fixed", detail: "falls back", file: "retry.ts", line: 8 },
    { title: "Needs LEDGER-88", severity: "weird", status: "later", detail: 5, file: null, line: -2 },
    { title: "" },
    "x",
  ]))!;
  assert.equal(f.length, 2);
  assert.deepEqual(f[0], { title: "Missing Retry-After waited 0 ms", severity: "bug", status: "fixed", detail: "falls back", file: "retry.ts", line: 8 });
  assert.deepEqual([f[1]!.severity, f[1]!.status, f[1]!.detail, f[1]!.file, f[1]!.line], ["style", "open", "", "", 0]);
  assert.equal(parseReview("not json"), null);
  assert.equal(parseReview("{}"), null);
  assert.deepEqual(parseReview("[]"), []);
});

test("the header counts files and findings", () => {
  const mk = (file: string) => ({ title: "t", severity: "bug" as const, status: "fixed" as const, detail: "", file, line: 1 });
  assert.equal(reviewCounts([mk("a.ts"), mk("a.ts"), mk("b.ts"), mk("")]), "2 files · 4 findings");
  assert.equal(reviewCounts([mk("a.ts")]), "1 file · 1 finding");
  assert.equal(reviewCounts([]), "no findings");
  // The agent's own count of files it went over wins, so a clean review of 3 files says so.
  assert.equal(reviewCounts([], 3), "3 files · no findings");
  assert.deepEqual(readReview(JSON.stringify({ files: 3, findings: [] })), { findings: [], files: 3 });
  assert.equal(readReview(JSON.stringify({ files: "x", findings: [{ title: "a" }] }))!.files, 0);
  assert.equal(readReview(JSON.stringify({ files: 2 })), null);
});

test("the self-review ask runs where the agent can edit, never in Plan", () => {
  // "Review your…" read as a reading job, and the agent was put in Plan with nothing to fix with (review, 2026-11-19).
  const r = reachForMessage(SELF_REVIEW_ASK);
  assert.ok(r && r.mode !== "plan", JSON.stringify(r));
});

test("the asks name the fence and the pull request", () => {
  assert.match(SELF_REVIEW_ASK, /friday-review/);
  assert.match(SELF_REVIEW_ASK, /git diff/);
  assert.match(TICKET_REVIEW_STEP, /friday-review/);
  assert.match(OPEN_PR_ASK, /Open the pull request now/);
  assert.doesNotMatch(SELF_REVIEW_ASK + TICKET_REVIEW_STEP, /VS Code/);
});
