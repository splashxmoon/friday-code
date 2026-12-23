// thread-11: a thread whose folder was moved or deleted says so, not "its tool didn't start" or "its model's service had a problem".
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { plainError } from "../src/agent-state.js";
import { folderGone } from "../src/runner/runner.js";

test("the runner's words for a folder gone read as that", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "friday-gone-"));
  assert.equal(await folderGone(dir), null);
  rmSync(dir, { recursive: true });
  const why = await folderGone(dir);
  assert.match(why ?? "", /is gone/);
  assert.equal(plainError(why), "its folder is gone");
  writeFileSync(dir, "a file now");
  assert.equal(plainError(await folderGone(dir)), "its folder is gone");
  rmSync(dir);
});

test("a spawn error said twice is still a tool that didn't start; digits in a path are not a server's 5xx", () => {
  assert.equal(plainError("spawn /private/tmp/501/bin/claude ENOENTspawn /private/tmp/501/bin/claude ENOENT"), "its tool didn't start");
  assert.equal(plainError("Error: failed reading /tmp/claude-501/x.json\n    at foo (/a/b.js:1:2)"), "something went wrong");
  assert.equal(plainError('API Error: 503 {"type":"error"}'), "its model's service had a problem");
  assert.equal(plainError("request failed with status 502"), "its model's service had a problem");
});
