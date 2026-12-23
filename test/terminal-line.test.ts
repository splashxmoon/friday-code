// A command as a line a person can run themselves (runner/terminal-line.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { shellLine } from "../src/runner/terminal-line.js";

test("the line runs the same program as the same account, quoted for the shell it is typed into", () => {
  assert.equal(shellLine({}, ["/opt/homebrew/bin/claude", "--resume", "abc-1"], "darwin"), "/opt/homebrew/bin/claude --resume abc-1");
  assert.equal(
    shellLine({ CLAUDE_CONFIG_DIR: "/Users/maya/Library/Application Support/Friday/accounts/claude/work" }, ["/usr/local/bin/claude", "--resume", "abc"], "darwin"),
    "CLAUDE_CONFIG_DIR='/Users/maya/Library/Application Support/Friday/accounts/claude/work' /usr/local/bin/claude --resume abc",
  );
  assert.equal(shellLine({}, ["/tmp/it's here/codex", "resume", "x"], "linux"), `'/tmp/it'\\''s here/codex' resume x`);
  assert.equal(shellLine({ CODEX_HOME: "C:\\Users\\Maya\\codex" }, ["C:\\Program Files\\nodejs\\node.exe", "C:\\codex.js", "resume", "x"], "win32"), `$env:CODEX_HOME='C:\\Users\\Maya\\codex'; & 'C:\\Program Files\\nodejs\\node.exe' 'C:\\codex.js' 'resume' 'x'`);
  // A variable name a shell would read as anything else is left off.
  assert.equal(shellLine({ "A;B": "1", OK: "2" }, ["claude"], "darwin"), "OK=2 claude");
});
