// crew-8: a crew mate whose tool is signed out goes on with its backup told that, not that it "ran out of usage".
import assert from "node:assert/strict";
import test from "node:test";
import { backupText } from "../src/teammates.js";

test("the backup is told why it took over", () => {
  assert.match(backupText("claude", "codex", ""), /^\[Friday\] Claude Code ran out of usage partway through your work, so you are on Codex now\./);
  const out = backupText("claude", "codex", "", "signedOut");
  assert.match(out, /^\[Friday\] Claude Code isn't signed in on this computer any more, so you are on Codex now\./);
  assert.doesNotMatch(out, /usage/);
});
