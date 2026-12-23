import assert from "node:assert/strict";
import { test } from "node:test";
import { reachForMessage } from "../src/client/smartReach.js";
import { bisectText, byLine, fixForwardText, readBisect, revertText, shortSha } from "../src/client/bisect.js";

const good = { commit: "3f9a1c2b7d", title: "Trim the intro", author: "Ana Ruiz", date: "2026-11-02", files: ["a.ts", "b.ts"], why: "Dropped the line.", check: "npm test" };

test("a bisect report is read, with bad parts made safe", () => {
  assert.deepEqual(readBisect(JSON.stringify(good)), good);
  const c = readBisect(JSON.stringify({ commit: "ABCDEF1", title: " t ", files: ["x", 5, "", "y"], why: 3, author: null }))!;
  assert.deepEqual([c.commit, c.title, c.files, c.why, c.author, c.date, c.check], ["ABCDEF1", "t", ["x", "y"], "", "", "", ""]);
  // Not a commit, no title, not an object, not JSON: drawn as plain code instead.
  assert.equal(readBisect(JSON.stringify({ ...good, commit: "not-a-sha" })), null);
  assert.equal(readBisect(JSON.stringify({ ...good, commit: "abc" })), null);
  assert.equal(readBisect(JSON.stringify({ ...good, title: "" })), null);
  assert.equal(readBisect("[]"), null);
  assert.equal(readBisect("{"), null);
  assert.equal(readBisect(JSON.stringify({ ...good, commit: "a".repeat(41) })), null);
  assert.equal(readBisect(JSON.stringify({ ...good, files: Array.from({ length: 30 }, (_, i) => "f" + i) }))!.files.length, 12);
});

test("short hash and byline", () => {
  assert.equal(shortSha("3f9a1c2b7d"), "3f9a1c2");
  assert.equal(byLine(good), "Ana Ruiz · 2026-11-02");
  assert.equal(byLine({ ...good, date: "" }), "Ana Ruiz");
  assert.equal(byLine({ ...good, author: "", date: "" }), "");
});

test("the ask keeps the person's checkout safe and asks for the block", () => {
  const t = bisectText();
  assert.match(t, /^Find what broke\n/);
  assert.match(t, /SEPARATE worktree/);
  assert.match(t, /uncommitted work and my branch must stay exactly as they are/);
  assert.match(t, /git bisect reset/);
  assert.match(t, /remove the worktree/);
  assert.match(t, /```friday-bisect/);
  assert.match(t, /ask me/);
  const c = bisectText({ command: "npm test", output: "FAIL checkout\n" });
  assert.match(c, /^Find what broke `npm test`\n/);
  assert.match(c, /Use `npm test` as the check/);
  assert.match(c, /FAIL checkout/);
  assert.match(bisectText({ what: "login 500s" }), /What broke: login 500s\. Find the commit/);
});

test("the asks run where the agent can work, never in Plan", () => {
  for (const t of [bisectText(), bisectText({ command: "npm test" }), fixForwardText(good), revertText(good)]) {
    const r = reachForMessage(t);
    assert.ok(!r || r.mode !== "plan", t.split("\n")[0] + " " + JSON.stringify(r));
  }
});

test("fix and revert name the commit, and a revert is never pushed or made in the checkout", () => {
  assert.match(fixForwardText(good), /^Fix what 3f9a1c2 broke/);
  assert.match(fixForwardText(good), /Do not push/);
  const r = revertText(good);
  assert.match(r, /^Revert 3f9a1c2/);
  assert.match(r, /git revert/);
  assert.match(r, /separate worktree/);
  assert.match(r, /Do not push/);
});
