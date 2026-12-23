// A run's title (task-title.ts): Friday's own instructions never stand as the title (pages-19, shell-41).
import assert from "node:assert/strict";
import { test } from "node:test";
import { taskTitle } from "../src/client/task-title.js";

test("Friday's own words give way to the session's name", () => {
  assert.equal(taskTitle("[Friday] This is an automation, “Breaks”, running when you press Run now.", "Breaks"), "Breaks");
  assert.equal(taskTitle('Board task "s3": Build it as planned', "Plan, your OK, then build"), "Plan, your OK, then build");
  assert.equal(taskTitle("Fix the login bug", "Session 4"), "Fix the login bug");
  assert.equal(taskTitle("", "Session 4"), "Session 4");
});
