import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { detectStyle, guessType, plainMessage, styleNote } from "../src/commit-text.js";
import { prPartsFor, type PrParts } from "../src/pr-body.js";
import { fillPrTemplate } from "../src/pr-template.js";
import { templatedBody } from "../src/runner/pr-template-read.js";
import { readRepo } from "../src/runner/repo-read.js";
import { project } from "../src/session/projection.js";
import type { EventBody, SessionEvent } from "../src/types.js";

const conv = ["feat(auth): add magic-link sign in", "fix(api): stop retrying on 4xx", "docs: explain the env file", "chore(deps): bump vite", "fix: handle empty cart", "refactor(ui): split the header"];
const plainImperative = ["Add a Notes section to the README", "Fix the flaky checkout test", "Remove the old banner", "Update the pricing copy", "Move settings onto theme tokens"];
const past = ["Added retry to the uploader.", "Fixed the date parsing.", "Removed dead code.", "Updated the changelog.", "Renamed the config key."];

test("conventional commits are told from plain ones, with their types and scopes", () => {
  const c = detectStyle(conv);
  assert.equal(c.conventional, true);
  assert.equal(c.scopes, true);
  assert.deepEqual(c.types.slice(0, 2), ["fix", "feat"]);
  assert.equal(c.tense, "imperative");
  assert.equal(c.capital, false, "the sentence after feat: starts lower-case");
  const p = detectStyle(plainImperative);
  assert.equal(p.conventional, false);
  assert.deepEqual(p.types, []);
  assert.equal(p.capital, true);
  assert.equal(p.period, false);
});

test("imperative, past and present tense are told apart", () => {
  assert.equal(detectStyle(plainImperative).tense, "imperative");
  const p = detectStyle(past);
  assert.equal(p.tense, "past");
  assert.equal(p.period, true);
  assert.equal(detectStyle(["Adds a retry", "Fixes the date", "Removes dead code", "Updates the docs"]).tense, "present");
  // Words that only end in "ed" are not past tense.
  assert.equal(detectStyle(["Speed up the build", "Embed the logo", "Need a test for login", "Feed the cache"]).tense, "imperative");
});

test("merges and fixups are not the repo's voice, and few commits say little", () => {
  const s = detectStyle(["Merge pull request #4 from a/b", "Merge branch 'main'", "fixup! Add a thing", "Add a thing"]);
  assert.equal(s.from, 1);
  const none = detectStyle([]);
  assert.equal(none.from, 0);
  assert.equal(none.tense, "imperative");
  assert.match(styleNote(none), /imperative mood, under 65 characters/);
});

test("the subject length, bodies, tickets and emoji follow the history", () => {
  const long = detectStyle(["Add a very long subject line that goes on for quite a while indeed ok", "Add another very long subject line that also goes on for a good while", "Fix a third long subject that is nearly as long as the others are ok"]);
  assert.ok(long.maxSubject >= 66 && long.maxSubject <= 72);
  assert.equal(detectStyle(["Add a", "Fix b", "Drop c"]).maxSubject, 50);
  const body = detectStyle([{ subject: "Add a", body: true }, { subject: "Fix b", body: true }, { subject: "Drop c" }]);
  assert.equal(body.bodies, true);
  assert.equal(detectStyle(["PROJ-12 Add a", "PROJ-13 Fix b", "PROJ-14 Drop c"]).ticket, true);
  assert.equal(detectStyle(["✨ Add a", "🐛 Fix b", ":fire: Drop c"]).emoji, true);
  assert.match(styleNote(detectStyle(conv)), /conventional commits.*feat\(scope\):/);
  assert.match(styleNote(detectStyle(past)), /past tense/);
});

test("with no model, the files and the ask are set in the repo's style", () => {
  const files = [{ path: "README.md" }];
  assert.equal(plainMessage(files, "Add a Notes section to the README", detectStyle(plainImperative)), "Add a Notes section to the README");
  assert.equal(plainMessage(files, "Add a Notes section to the README", detectStyle(conv)), "docs: add a Notes section to the README");
  assert.equal(plainMessage(files, "Add a Notes section to the README", detectStyle(past)), "Added a Notes section to the README.");
  assert.equal(plainMessage([{ path: "a.ts" }, { path: "b.ts" }], "", detectStyle(past)), "Updated 2 files.");
  assert.equal(plainMessage([{ path: "src/a.ts" }], "does the login break? why", detectStyle(conv)), "chore: update src/a.ts");
  assert.equal(guessType([{ path: "src/a.ts" }], "fix the crash on empty input", ["feat", "fix"]), "fix");
  assert.equal(guessType([{ path: "test/a.test.ts" }], "", []), "test");
  // A type the repo doesn't use is not invented.
  assert.equal(guessType([{ path: "README.md" }], "", ["feat", "fix"]), "feat");
});

test("plain words are right: acronyms stay, a verb is not said twice, past tense doubles its consonant", () => {
  const c = detectStyle(conv);
  assert.equal(plainMessage([{ path: "src/a.ts" }], "API returns 500 on empty input", c), "chore: API returns 500 on empty input");
  assert.equal(plainMessage([{ path: "src/a.ts" }], "Fix the crash on empty input", c), "fix: crash on empty input");
  const p = detectStyle(past);
  for (const [v, w] of [["Stop", "Stopped"], ["Drop", "Dropped"], ["Skip", "Skipped"], ["Log", "Logged"], ["Wrap", "Wrapped"], ["Show", "Showed"], ["Load", "Loaded"]]) {
    assert.equal(plainMessage([{ path: "a.ts" }], `${v} the old retries`, p), `${w} the old retries.`);
  }
});

test("area prefixes outside the conventional types are a prefix style, and the prompt says so", () => {
  const s = detectStyle(["core: fix the parser", "ui: tidy the header", "core: drop the old cache", "docs: explain it"]);
  assert.equal(s.conventional, false);
  assert.equal(s.prefixed, true);
  assert.deepEqual(s.prefixes.slice(0, 2), ["core", "ui"]);
  assert.equal(s.capital, false);
  assert.equal(s.tense, "imperative");
  assert.match(styleNote(s), /area prefix, like core: ui:/);
  assert.doesNotMatch(styleNote(s), /does not use/);
  assert.equal(plainMessage([{ path: "core/a.ts" }], "Fix the parser bug", s), "core: fix the parser bug");
  assert.equal(detectStyle(plainImperative).prefixed, false);
});

const ada = { id: "u", name: "Ada", kind: "human" as const };
const bot = { id: "e", name: "Claude Code", kind: "agent" as const };
let seq = 0;
const ev = (actor: SessionEvent["actor"], body: EventBody): SessionEvent => ({ seq: ++seq, ts: 1000 + seq, actor, body });
function chat(extra: SessionEvent[] = []) {
  seq = 0;
  const events = [
    ev(ada, { type: "session.created", title: "Notes", ownerId: "u", ownerName: "Ada", workspaceId: "w", options: { webSearch: false, controlMode: "ask", mcp: true, model: "", agent: null } } as EventBody),
    ev(ada, { type: "instruction", text: "Add a Notes section to the README so people know how to run the tests", interrupt: false }),
    ev(bot, { type: "memory.saved", key: "where", text: "Notes goes under Usage, not at the end." }),
    ev(bot, { type: "agent.diff", lane: "main", files: [{ path: "README.md", status: "modified", additions: 4, deletions: 0, patch: "" }] } as unknown as EventBody),
    ev(bot, { type: "agent.message", text: "Done: I added a Notes section to README.md", toolCalls: [] }),
    ...extra,
  ];
  return { events, state: project("s", events) };
}

// ---- pull-request templates

const parts = (extra: Partial<PrParts> = {}): PrParts => ({ why: "Closes https://github.com/o/r/issues/4\n\nAdd a Notes section to the README.", did: "I added a Notes section to README.md.", changes: ["`README.md` (+4 −0)"], decisions: ["**where**: under Usage"], tests: "pass", testCmd: "npm test", addedTests: false, notDone: [], ...extra });
const TEMPLATE = `<!-- Thanks for the PR! Fill this in. -->
## Summary
<!-- what does it do -->

## Motivation
Why is this needed?

## Changes
-

## How was this tested?
Describe.

## Screenshots
N/A

## Checklist
- [ ] I ran the tests
- [ ] I added tests for this change
- [ ] I updated the docs
`;

test("a template keeps its headings and order, and gets what the session knows", () => {
  const out = fillPrTemplate(TEMPLATE, parts(), "FULL ACCOUNT");
  const heads = [...out.matchAll(/^## (.*)$/gm)].map((m) => m[1]);
  assert.deepEqual(heads, ["Summary", "Motivation", "Changes", "How was this tested?", "Screenshots", "Checklist"]);
  assert.ok(!out.includes("<!--"), "its comments are removed");
  assert.match(out, /## Summary\n\nI added a Notes section to README\.md\./);
  assert.match(out, /## Motivation\n\nAdd a Notes section to the README\./);
  assert.match(out, /## Changes\n\n- `README\.md` \(\+4 −0\)/);
  assert.match(out, /## How was this tested\?\n\nThe tests passed \(`npm test`\), run by the agent in this session\./);
  assert.match(out, /## Screenshots\n\nN\/A/, "a section the session knows nothing about keeps the template's text");
  assert.match(out, /<details>\n<summary>The session behind this change<\/summary>\n\nFULL ACCOUNT\n\n<\/details>$/);
});

test("a box is ticked only when the session can vouch for it", () => {
  const passed = fillPrTemplate(TEMPLATE, parts(), "");
  assert.match(passed, /- \[x\] I ran the tests/);
  assert.match(passed, /- \[ \] I added tests for this change/, "no test file changed");
  assert.match(passed, /- \[ \] I updated the docs/);
  const added = fillPrTemplate(TEMPLATE, parts({ addedTests: true }), "");
  assert.match(added, /- \[x\] I added tests for this change/);
  const failed = fillPrTemplate(TEMPLATE, parts({ tests: "fail" }), "");
  assert.match(failed, /- \[ \] I ran the tests/);
  assert.match(failed, /The tests failed/);
  const unrun = fillPrTemplate(TEMPLATE, parts({ tests: "none", testCmd: "" }), "");
  assert.match(unrun, /## How was this tested\?\n\nDescribe\./);
  assert.match(unrun, /- \[ \] I ran the tests/);
});

test("a box is not ticked for what the session cannot vouch for", () => {
  const tpl = ["- [ ] No tests are needed for this change", "- [ ] Unit tests", "- [ ] Integration tests", "- [ ] Tests pass on Windows", "- [ ] Tests pass in CI", "- [ ] All tests pass", "- [ ] Tests were run", "- [ ] I added tests", "- [ ] Manual testing done"].join("\n");
  const out = fillPrTemplate(`## Checklist\n${tpl}\n`, parts({ tests: "pass", addedTests: false }), "");
  assert.deepEqual(out.split("\n").filter((l) => l.includes("[x]")).map((l) => l.slice(6)), ["All tests pass", "Tests were run"]);
  const added = fillPrTemplate(`## Checklist\n${tpl}\n`, parts({ tests: "pass", addedTests: true }), "");
  assert.ok(added.includes("[x] I added tests"));
  assert.ok(added.includes("[ ] No tests are needed"));
  assert.ok(!fillPrTemplate(`## Checklist\n${tpl}\n`, parts({ tests: "fail" }), "").includes("[x]"));
});

test("each kind of section is filled once, and an issue section only ever gets the issue", () => {
  const out = fillPrTemplate("## Motivation\n\n## Additional context\nAnything else?\n\n## Related issues\nFixes #\n\n## Release notes\nNONE\n", parts(), "");
  assert.match(out, /## Motivation\n\nAdd a Notes section to the README\./);
  assert.match(out, /## Additional context\n\nAnything else\?/, "the second why keeps the template's words");
  assert.equal(out.split("Add a Notes section to the README.").length, 2, "the ask appears once");
  assert.match(out, /## Related issues\n\nCloses https:\/\/github\.com\/o\/r\/issues\/4/);
  assert.match(out, /## Release notes\n\nNONE/);
  const none = fillPrTemplate("## Related issues\nFixes #\n", parts({ why: "Add a Notes section." }), "");
  assert.match(none, /## Related issues\n\nFixes #/, "no issue: the prompt stays");
});

test("a template with no headings gets the why on top; decisions and what is not done fill their own section", () => {
  assert.match(fillPrTemplate("Describe your change.\n", parts(), ""), /^Closes https:\/\/github\.com\/o\/r\/issues\/4[\s\S]*Describe your change\.$/);
  const out = fillPrTemplate("## Notes for reviewers\n\n## Why\n", parts({ notDone: ["`npm run lint` last failed"] }), "");
  assert.match(out, /## Notes for reviewers\n\n- \*\*where\*\*: under Usage\n\nNot done:\n- `npm run lint` last failed/);
  assert.match(out, /## Why\n\nAdd a Notes section/);
  // A heading inside a code fence is not a section.
  assert.equal([...fillPrTemplate("## Screenshots\n\n```\n## not a heading\n```\n", parts(), "").matchAll(/^## /gm)].length, 2);
});

test("the session's parts are read as the pull request body reads it", () => {
  const { events, state } = chat([ev(bot, { type: "agent.message", text: "", toolCalls: [{ id: "t", name: "run_command", arguments: JSON.stringify({ command: "npm test" }) }] }), ev(bot, { type: "tool.result", callId: "t", name: "run_command", output: "$ npm test\n(exited 0)\nok", isError: false }), ev(bot, { type: "agent.message", text: "All green.", toolCalls: [] })]);
  const p = prPartsFor(state, events);
  assert.match(p.why, /^Add a Notes section/);
  assert.deepEqual(p.changes, ["`README.md` (+4 −0)"]);
  assert.equal(p.tests, "pass");
  assert.equal(p.testCmd, "npm test");
  assert.equal(p.did, "All green.");
});

test("the runner fills the repo's template when it has one, and leaves the body alone when it has none", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "friday-prt-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    assert.equal(await templatedBody(dir, "BODY", JSON.stringify(parts())), "BODY");
    fs.mkdirSync(path.join(dir, ".github"));
    fs.writeFileSync(path.join(dir, ".github", "pull_request_template.md"), "## Why\n");
    const out = await templatedBody(dir, "BODY", JSON.stringify(parts()));
    assert.match(out, /## Why\n\nAdd a Notes section/);
    assert.match(out, /BODY/);
    assert.equal(await templatedBody(dir, "BODY", undefined), "BODY");
    assert.equal(await templatedBody(dir, "BODY", "{not json"), "BODY");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("opening a pull request through the runner puts the filled template in gh's body", { skip: process.platform === "win32" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "friday-pub-"));
  try {
    const run = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, stdio: "pipe" });
    const origin = path.join(dir, "origin.git");
    const repo = path.join(dir, "repo");
    fs.mkdirSync(repo);
    run(dir, "init", "-q", "--bare", origin);
    run(repo, "init", "-q", "-b", "main");
    fs.mkdirSync(path.join(repo, ".github"));
    fs.writeFileSync(path.join(repo, ".github", "pull_request_template.md"), "## Summary\n\n## Checklist\n- [ ] All tests pass\n- [ ] No tests are needed\n");
    fs.writeFileSync(path.join(repo, "a.txt"), "1\n");
    run(repo, "add", "-A");
    run(repo, "commit", "-qm", "first");
    run(repo, "remote", "add", "origin", origin);
    run(repo, "push", "-q", "origin", "main");
    run(repo, "checkout", "-q", "-b", "feature");
    fs.writeFileSync(path.join(repo, "a.txt"), "2\n");
    run(repo, "commit", "-qam", "second");
    // A gh that keeps the body it was given and answers with a pull request address.
    const bin = path.join(dir, "bin");
    const kept = path.join(dir, "body.md");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh\nwhile [ $# -gt 0 ]; do if [ "$1" = "--body-file" ]; then cp "$2" "${kept}"; fi; shift; done\necho https://github.com/o/r/pull/9\n`, { mode: 0o755 });
    const was = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${was}`;
    try {
      const answer = JSON.parse(await readRepo(repo, { op: "publish", mode: "full", approved: true, pr: true, message: "Add it\n\nFULL ACCOUNT", prParts: JSON.stringify(parts()) })) as { prUrl?: string; error?: string };
      assert.equal(answer.error, undefined);
      assert.equal(answer.prUrl, "https://github.com/o/r/pull/9");
    } finally {
      process.env.PATH = was;
    }
    const body = fs.readFileSync(kept, "utf8");
    assert.match(body, /## Summary\n\nI added a Notes section to README\.md\./);
    assert.match(body, /- \[x\] All tests pass/);
    assert.match(body, /- \[ \] No tests are needed/);
    assert.match(body, /FULL ACCOUNT/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- the extension's reading of git

test("one or two commits are not a voice: the usual habits stand", () => {
  const s = detectStyle(["init", "wip stuff"]);
  assert.equal(s.capital, true);
  assert.equal(s.period, false);
  assert.equal(s.tense, "imperative");
  assert.equal(plainMessage([{ path: "README.md" }], "add a notes section to the README", detectStyle(["init"])), "Add a notes section to the README");
});
