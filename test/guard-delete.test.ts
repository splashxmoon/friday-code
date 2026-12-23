import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { accessAnswer } from "../src/crew-access.js";
import { guardCommand, guardTool, type GuardPlace } from "../src/guardrails.js";
import { realPlace } from "../src/runner/real-place.js";

// A mate never deletes what isn't its own without a yes (crew-access.ts, Arun, 2026-12-12), however the path is written. The
// 2026-12-22 desktop pass: `rm -rf ~/Documents/Taxes` ran on Auto and on Full access with no card.
const home = "/Users/ada";
const at: GuardPlace = { own: [`${home}/Friday/teammates/Iris`], given: [`${home}/code/shop`], home, cwd: `${home}/Friday/teammates/Iris` };
const say = (cmd: string, place = at) => {
  const v = guardCommand(cmd, place);
  return v.kind === "ask" ? `ask:${v.tag}` : v.kind;
};

test("a delete outside its own folders asks, whatever way the path is written", () => {
  for (const c of [
    "rm -rf ~/Documents/Taxes",
    "rm -rf /Users/shared/thing",
    "rm ~/Documents/notes.txt",
    'rm -rf "$HOME/Documents/Taxes"',
    "rm -rf ${HOME}/Documents/Taxes",
    `rm -rf '${home}/Documents/My Taxes'`,
    "rm -rf ~/Documents/My\\ Taxes",
    'rm -rf ~/"Documents"/Taxes',
    "rm -rf ../../../Documents/Taxes",
    `rm -rf ${home}/Friday/teammates/Iris/../../../Documents`,
    "rm -rf ../Rex/notes",
    "cd ~/Documents && rm -rf Taxes",
    "cd / && rm -rf data",
    "cd $SOMEWHERE && rm -rf Taxes",
    "rm -rf \\\n  ~/Documents/Taxes",
    "rm -rf build ~/{Documents,Desktop}/x",
    "rm -rf ./{a,../../../Documents}",
    "rm -- ~/Documents/x",
    "rmdir ~/Documents/x",
    "unlink ~/x",
    "/bin/rm -rf ~/Documents/Taxes",
    "bash -c 'rm -rf ~/Documents/Taxes'",
    "T=~/Documents/Taxes; rm -rf $T",
    'T="$HOME/My Documents"; rm "$T"',
    'for f in ~/Documents/*.pdf; do rm "$f"; done',
    "find ~/Documents -name '*.pdf' -delete",
    "find ~/Documents -name '*.pdf' -exec rm {} \\;",
    "find ~/Documents -name '*.pdf' | xargs rm -f",
    "ls ~/Documents | xargs rm",
    "cat list.txt | xargs rm",
    "cd ~/other && git clean -fdx",
    `python3 -c "import shutil; shutil.rmtree('${home}/Documents/Taxes')"`,
    `python3 -c "import os; os.remove(os.path.expanduser('~/x'))"`,
    "rm -rf ~/code/shop",
    "cd ~/code/shop && rm -rf *",
  ])
    assert.equal(say(c), "ask:delete", c);
});

test("its own folder, its projects and temporary files are still its to clear", () => {
  for (const c of [
    "rm -rf build dist",
    "rm -f *.log 2>/dev/null",
    "rm -rf build > /dev/null 2>&1",
    `rm -rf "${home}/Friday/teammates/Iris/old drafts"`,
    `rm -rf ${home}/Friday/teammates/Iris/old\\ drafts`,
    "rm -rf ./notes/../drafts",
    "rm -rf ~/code/shop/node_modules",
    "cd ~/code/shop && rm -rf node_modules && git clean -fd",
    "rm -rf /tmp/shots /private/var/folders/ab/x",
    "rm -rf ${TMPDIR:-/tmp}/shots",
    "cd $(mktemp -d) && rm -rf x",
    'cd "$(git rev-parse --show-toplevel)" && rm -rf dist',
    'for f in *.log; do rm "$f"; done',
    "find . -name '*.log' -delete",
    "find ~/code/shop -name '*.log' | xargs rm -f",
    "git ls-files -d | xargs rm",
    `python3 -c "import os; os.remove('out.csv')"`,
    "echo 'rm -rf ~/Documents' > notes.txt",
  ])
    assert.equal(say(c), "run", c);
});

test("Windows: its own folder runs, yours asks, in PowerShell, cmd and Git Bash", () => {
  const w: GuardPlace = { own: ["C:\\Users\\ada\\Friday\\teammates\\Iris"], given: [], home: "C:\\Users\\ada", cwd: "C:\\Users\\ada\\Friday\\teammates\\Iris" };
  for (const c of ["Remove-Item -Recurse -Force C:\\Users\\ada\\Documents\\Taxes", "del /q C:\\Users\\ada\\x.txt", "rm -rf /c/Users/ada/Documents/Taxes", "rm -rf ~/Documents/Taxes", "Remove-Item C:\\Users\\ada\\Friday\\teammates\\Iris\\..\\..\\..\\Documents"]) assert.equal(say(c, w), "ask:delete", c);
  for (const c of ["Remove-Item -Recurse build", "rm -rf /c/Users/ada/Friday/teammates/Iris/build", "rm -rf ~/Friday/teammates/Iris/build", "del C:\\Users\\ada\\AppData\\Local\\Temp\\x.txt"]) assert.equal(say(c, w), "run", c);
});

test("a link in its folder that leads to yours is yours", { skip: process.platform === "win32" }, (t) => {
  // Under this computer's own home folder's stand-in, not /tmp: temporary files are anyone's.
  const base = realpathSync(mkdtempSync(path.join(process.cwd(), "node_modules", ".guard-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  assert.ok(homedir());
  const own = path.join(base, "Friday", "teammates", "Iris");
  mkdirSync(path.join(own, "drafts"), { recursive: true });
  mkdirSync(path.join(base, "Documents", "Taxes"), { recursive: true });
  writeFileSync(path.join(base, "Documents", "Taxes", "a.txt"), "1");
  symlinkSync(path.join(base, "Documents"), path.join(own, "docs"));
  symlinkSync(own, path.join(base, "iris-link"));
  const place: GuardPlace = { own: [own], given: [], home: base, cwd: own, real: realPlace };
  for (const c of ["rm -rf docs/Taxes", "rm -rf docs/", "rm -rf docs/*", "rm -rf docs/../Documents", "cd docs && rm -rf Taxes", "find docs/ -delete"]) assert.equal(say(c, place), "ask:delete", c);
  for (const c of ["rm docs", "rm -rf drafts", "rm -rf not-there/yet", "rm -rf ./*"]) assert.equal(say(c, place), "run", c);
  // Its own folder reached through a link is still its own.
  assert.equal(say("rm -rf drafts", { ...place, own: [path.join(base, "iris-link")], cwd: path.join(base, "iris-link") }), "run");
});

test("the card comes on Auto, Full access is refused it, and unlocking lets it go", () => {
  const v = guardTool("Bash", { command: "rm -rf ~/Documents/Taxes" }, at);
  assert.ok(v.kind === "ask" && v.tag === "delete" && /~\/Documents\/Taxes, which isn't its own/.test(v.why));
  assert.equal(accessAnswer({ access: "auto" }, "delete"), null);
  assert.equal(accessAnswer({ access: "full" }, "delete"), "no");
  assert.equal(accessAnswer({ access: "full", unlocked: ["delete"] }, "delete"), "yes");
  assert.equal(guardTool("delete_file", { path: `${home}/Documents/x` }, at).kind, "ask");
});
