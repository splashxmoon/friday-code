// Talk to Friday (docs/superpowers/specs/2026-12-20-talk-to-friday-design.md; design A, nothing said back): the answer read into the
// jobs list (a broken list keeps the old one), when a pause splits what was said, who takes a job, in a thread and out of one, which
// engine hears on each computer, the helpers' lines, and a helper run end to end through a stand-in.
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { applyPick, assigned, fixTakers, keepInThread, mergeJobs, moveJob, parseReply, placeJobs, threadMessage, threadPlan, settledSplit, TALK_SYSTEM, talkPrompt, talkWords, turnOver, TURN_PAUSE_MS, type TalkJob, type TalkThread } from "../src/talk.js";
import { FALLS_BACK, localeFor, parseHearLine, pickHearEngine, refusedLine, type HearEvent } from "../src/hear-pick.js";
import { runHear } from "../src/hear-run.js";
import { cleanTalk } from "../src/routes/talk.js";

const job = (title: string, who: TalkJob["who"], project = "shop"): TalkJob => ({ title, task: `${title}, please.`, who, project });
const OLD = [job("Fix rounding", { kind: "tool", name: "Claude Code" })];

test("an answer: the whole jobs list after JOBS:, or as a bare list; nothing else in it is kept", () => {
  const list = '[{"title":"Fix rounding","task":"Fix the cart total rounding.","who":{"kind":"tool","name":"Claude Code"},"project":"shop"},{"title":"Email design","task":"Email the design team about the logo.","who":{"kind":"mate","name":"Ivy"},"project":""}]';
  for (const text of [`JOBS: ${list}`, `Got it.\nJOBS: ${list}`, list, "```json\n" + list + "\n```"]) {
    const r = parseReply(text, OLD);
    assert.deepEqual(Object.keys(r).sort(), ["jobs", "listed"], text);
    assert.equal(r.listed, true, text);
    assert.equal(r.jobs.length, 2, text);
    assert.deepEqual(r.jobs[1], { title: "Email design", task: "Email the design team about the logo.", who: { kind: "mate", name: "Ivy" }, project: "" });
  }
});

test("an answer with a broken or missing list keeps the old list; an empty list empties it", () => {
  for (const text of ["Sure thing.", "JOBS: [{oops", "JOBS: nothing", 'JOBS: {"title":"x"}', "JOBS: [1, 2]", "Here: [1]"]) {
    const r = parseReply(text, OLD);
    assert.equal(r.listed, false, text);
    assert.deepEqual(r.jobs, OLD, text);
  }
  const empty = parseReply("JOBS: []", OLD);
  assert.equal(empty.listed, true);
  assert.deepEqual(empty.jobs, []);
});

test("JOBS: in bold still counts; a job's missing parts are filled", () => {
  const r = parseReply('**JOBS:** [{"title":"Add a test","who":{"name":"Codex"}}]', []);
  assert.deepEqual(r.jobs, [{ title: "Add a test", task: "Add a test", who: { kind: "tool", name: "Codex" }, project: "" }]);
});

test("a turn ends on a pause with words heard, never on silence alone", () => {
  assert.equal(TURN_PAUSE_MS >= 1000 && TURN_PAUSE_MS <= 1500, true);
  assert.equal(turnOver({ heard: "fix the cart", quietMs: 1300, stillMs: 1300 }), true);
  assert.equal(turnOver({ heard: "", quietMs: 9000, stillMs: 9000 }), false);
  assert.equal(turnOver({ heard: "fix the cart", quietMs: 600, stillMs: 2000 }), false, "still speaking");
  assert.equal(turnOver({ heard: "fix the cart", quietMs: 2000, stillMs: 400 }), false, "words still changing");
});

test("live words: those the same over two hearings are settled, the rest and the last word grey", () => {
  assert.deepEqual(settledSplit("fix the", "fix the cart total"), { settled: "fix the", live: "cart total" });
  assert.deepEqual(settledSplit("fix the cart", "fix the cart"), { settled: "fix the", live: "cart" });
  assert.deepEqual(settledSplit("", "hello"), { settled: "", live: "hello" });
  assert.deepEqual(settledSplit("fish the cart", "fix the cart total"), { settled: "", live: "fix the cart total" });
});

test("who takes a job: a real tool or mate by name, else the box's rules; a code job gets a real project", () => {
  const mates = [{ id: "m1", name: "Ivy", apps: { gmail: {} } }];
  const c = { tools: ["Claude Code", "Codex"], defaultTool: "Claude Code", mates, projects: ["shop", "site"], defaultProject: "shop" };
  const out = fixTakers(
    [
      job("Write tests", { kind: "tool", name: "codex" }, "SITE"),
      job("Email the design team", { kind: "mate", name: "Nobody" }, ""),
      { ...job("Fix the build", { kind: "tool", name: "Gemini" }, "nowhere"), task: "Fix the failing build in the repo." },
      job("Reply to Sam", { kind: "mate", name: "ivy" }, "shop"),
    ],
    c,
  );
  assert.deepEqual(out.map((j) => [j.who.kind, j.who.name, j.project]), [
    ["tool", "Codex", "site"],
    ["mate", "Ivy", ""],
    ["tool", "Claude Code", "shop"],
    ["mate", "Ivy", ""],
  ]);
  // No crew mates: a mate's job goes to the default coding tool.
  assert.deepEqual(fixTakers([job("Email Sam", { kind: "mate", name: "Ivy" }, "")], { ...c, mates: [] })[0]!.who, { kind: "tool", name: "Claude Code" });
});

test("the prompt holds the projects, tools, mates, what's working, the jobs and the talk; the words list is deduplicated", () => {
  const p = talkPrompt({ turns: [{ who: "you", text: "fix the cart" }], projects: [{ name: "shop", branch: "main" }], mates: [{ name: "Ivy", lane: "Inbox and email" }], tools: ["Claude Code"], sessions: [{ title: "Dark mode", tool: "Codex", project: "site" }], jobs: OLD });
  for (const bit of ["- shop (on main)", "- Claude Code", "- Ivy: Inbox and email", "- Dark mode (Codex, site)", '"title":"Fix rounding"', "You: fix the cart"]) assert.ok(p.includes(bit), bit);
  assert.ok(p.trimEnd().endsWith("You: fix the cart"), "the last line is what you said");
  // Nothing is said back: the prompt asks for the list alone.
  assert.match(TALK_SYSTEM, /You say nothing back/);
  assert.doesNotMatch(TALK_SYSTEM, /spoken|sentences of plain/);
  const w = talkWords({ projects: ["shop", "Shop"], branch: "fix/cart", mates: ["Ivy"], tools: ["Claude Code"], own: "Supabase, webhooks\nshop" });
  assert.deepEqual(w.slice(0, 4), ["shop", "fix/cart", "Ivy", "Claude Code"]);
  assert.ok(w.includes("Supabase") && w.includes("webhooks") && w.includes("Antigravity"));
  assert.equal(w.filter((x) => x.toLowerCase() === "shop").length, 1);
});

test("what the page sends is cleaned: turns, lists and jobs kept to their shapes", () => {
  const c = cleanTalk({ turns: [{ who: "you", text: "hi" }, { who: "x", text: "" }, "junk"], projects: [{ name: "shop", path: "/p" }], tools: ["Claude Code", 4], jobs: [{ title: "A", who: { kind: "mate", name: "Ivy" } }, { nope: 1 }] });
  assert.deepEqual(c.turns, [{ who: "you", text: "hi" }]);
  assert.deepEqual(c.projects, [{ name: "shop" }]);
  assert.deepEqual(c.tools, ["Claude Code"]);
  assert.equal(c.jobs.length, 1);
});

const THREAD: TalkThread = { tool: "Claude Code", project: "shop", branch: "fix/cart", title: "Cart totals", lastUser: "Look at the cart page", status: "idle" };

test("in a thread: jobs stay with the agent here unless the person named another tool or a crew mate", () => {
  const jobs = [job("Fix rounding", { kind: "tool", name: "Codex" }), job("Add a test", { kind: "tool", name: "Codex" }), job("Email design", { kind: "mate", name: "Ivy" }, ""), job("Tidy", { kind: "tool", name: "Claude Code" }, "")];
  const kept = keepInThread(jobs, THREAD, ["Fix the rounding and add a test, Codex can write the test", "and have Ivy email design"]);
  // Codex was named: both its jobs stay with it (the model's pick, the person's word). Ivy was named. The unnamed project is filled.
  assert.deepEqual(kept.map((j) => j.who.name), ["Codex", "Codex", "Ivy", "Claude Code"]);
  assert.equal(kept[3]!.project, "shop");
  // Nobody named: everything comes back to this thread's agent and project.
  const back = keepInThread(jobs, THREAD, ["fix the rounding, add a test, email the design team"]);
  assert.deepEqual(back.map((j) => [j.who.kind, j.who.name, j.project]), [["tool", "Claude Code", "shop"], ["tool", "Claude Code", "shop"], ["tool", "Claude Code", "shop"], ["tool", "Claude Code", "shop"]]);
  // "Claude" alone names Claude Code.
  const other: TalkThread = { tool: "Codex", project: "shop" };
  assert.equal(keepInThread([job("A", { kind: "tool", name: "Claude Code" })], other, ["let Claude do it"])[0]!.who.name, "Claude Code");
});

test("in a thread: the end button and the one message sent to the agent here", () => {
  const mine = [{ ...job("Fix rounding", { kind: "tool", name: "Claude Code" }), where: "here" as const }, { ...job("Add a test", { kind: "tool", name: "claude code" }, ""), where: "here" as const }];
  assert.equal(threadPlan(mine, THREAD).label, "Send to Claude Code");
  assert.equal(threadPlan(mine, THREAD).others.length, 0);
  assert.equal(threadPlan(mine, THREAD).count, "2 jobs");
  assert.equal(threadPlan(mine, THREAD).sent, "Sent to Claude Code");
  const mixed = [...mine, job("Email design", { kind: "mate", name: "Ivy" }, ""), job("Docs site", { kind: "tool", name: "Claude Code" }, "docs")];
  const plan = threadPlan(mixed, THREAD);
  // Another project is another thread, even for the same tool; more than one "here" still go as one message.
  assert.equal(plan.label, "Send 2 · start 2 threads");
  assert.equal(plan.count, "4 jobs · 2 new threads");
  assert.equal(plan.sent, "Sent to Claude Code · started 2 threads");
  assert.deepEqual(plan.mine.map((j) => j.title), ["Fix rounding", "Add a test"]);
  assert.deepEqual(plan.others.map((j) => j.title), ["Email design", "Docs site"]);
  assert.equal(threadPlan([job("Email design", { kind: "mate", name: "Ivy" }, "")], THREAD).label, "Start thread");
  assert.equal(threadPlan(mixed.slice(2), THREAD).label, "Start 2 threads");
  assert.equal(threadPlan(mixed.slice(2), THREAD).sent, "Started 2 threads");
  assert.equal(threadPlan([mine[0]!, mixed[2]!], THREAD).label, "Send 1 · start 1 thread");
  assert.equal(threadMessage(mine), "1. Fix rounding, please.\n2. Add a test, please.");
  assert.equal(threadMessage([{ ...mine[0]!, task: "Fix the\n rounding." }]), "Fix the rounding.");
  assert.equal(threadMessage([]), "");
});

test("in a thread: the prompt says where the talk is and who takes jobs; the page's thread is cleaned", () => {
  const c = cleanTalk({ turns: [{ who: "you", text: "fix it" }], thread: { tool: "Claude Code", project: "shop", branch: "fix/cart", title: "Cart totals", lastUser: "Look at the cart page", status: "idle", extra: 1 } });
  assert.deepEqual(c.thread, THREAD);
  const p = talkPrompt(c);
  assert.match(p, /inside a coding thread/);
  assert.match(p, /The agent here: Claude Code, working on shop \(branch fix\/cart\)/);
  assert.match(p, /Last asked of it: Look at the cart page/);
  assert.match(p, /Every job goes to Claude Code, project shop, unless the person hands it to another coding tool or a crew mate/);
  assert.equal(cleanTalk({ turns: [], thread: { project: "shop" } }).thread, undefined);
  assert.doesNotMatch(talkPrompt(cleanTalk({ turns: [{ who: "you", text: "hi" }] })), /coding thread/);
});

test("which engine hears: the Mac's helper, Windows PowerShell's script, Whisper on Linux and as every fallback", () => {
  assert.equal(pickHearEngine({ platform: "darwin", macHelper: "/A/friday-hear" }).engine, "mac");
  assert.equal(pickHearEngine({ platform: "darwin", macHelper: null }).engine, "whisper");
  assert.equal(pickHearEngine({ platform: "win32", winScript: "C:\\hear.ps1", powershell: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" }).engine, "windows");
  assert.equal(pickHearEngine({ platform: "win32", winScript: "C:\\hear.ps1", powershell: null }).engine, "whisper");
  assert.match(pickHearEngine({ platform: "linux" }).why, /Linux has no built-in dictation/);
  assert.equal(pickHearEngine({ platform: "darwin", macHelper: "/A/friday-hear", refused: refusedLine("denied") }).engine, "whisper");
  assert.equal(pickHearEngine({ platform: "linux", standIn: "/t/hear.mjs" }).engine, "stand-in");
  assert.ok(FALLS_BACK.has("denied") && FALLS_BACK.has("on-device") && !FALLS_BACK.has("mic"));
  assert.equal(localeFor("en"), "en-US");
  assert.equal(localeFor("en-GB"), "en-GB");
  assert.equal(localeFor("xx"), "en-US");
});

test("a helper's lines: what it heard, how loud, what went wrong; anything else is not a line", () => {
  assert.deepEqual(parseHearLine('{"type":"partial","text":"fix  the\\ncart"}'), { type: "partial", text: "fix the cart" });
  assert.deepEqual(parseHearLine('{"type":"level","value":3}'), { type: "level", value: 1 });
  assert.deepEqual(parseHearLine('{"type":"error","code":"denied"}'), { type: "error", code: "denied", message: "" });
  assert.equal(parseHearLine("Windows PowerShell banner"), null);
  assert.equal(parseHearLine('{"type":"nope"}'), null);
  assert.equal(parseHearLine("{broken"), null);
  // A Windows line ends in CRLF.
  assert.deepEqual(parseHearLine('{"type":"ready"}\r'), { type: "ready" });
});

test("a helper run: settings in, live words out, stop brings the last words, then the end", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "friday-hear-"));
  try {
    const script = path.join(dir, "hear.mjs");
    await writeFile(
      script,
      [
        'import { createInterface } from "node:readline";',
        "const rl = createInterface({ input: process.stdin });",
        "let first = true;",
        'const say = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
        'rl.on("line", (l) => {',
        '  if (first) { first = false; const c = JSON.parse(l); say({ type: "ready" }); say({ type: "partial", text: c.language + " " + c.words.join(" ") }); return; }',
        '  if (l.trim() === "stop") { say({ type: "final", text: "all of it" }); process.exit(0); }',
        "});",
      ].join("\n"),
    );
    await chmod(script, 0o755);
    const got: HearEvent[] = [];
    const ended = new Promise<void>((resolve) => {
      const run = runHear(process.execPath, [script], { language: "en-US", words: ["shop", "Ivy"] }, (e) => {
        got.push(e);
        if (e.type === "partial") run.stop();
        if (e.type === "end") resolve();
      });
    });
    await ended;
    assert.deepEqual(got, [{ type: "ready" }, { type: "partial", text: "en-US shop Ivy" }, { type: "final", text: "all of it" }, { type: "end" }]);

    // A helper that says what went wrong and exits: that error, once, then the end.
    const bad = path.join(dir, "bad.mjs");
    await writeFile(bad, 'process.stdout.write(JSON.stringify({ type: "error", code: "denied", message: "no" }) + "\\n"); process.exit(2);\n');
    const errs: HearEvent[] = [];
    await new Promise<void>((resolve) => runHear(process.execPath, [bad], { language: "en-US", words: [] }, (e) => (errs.push(e), e.type === "end" && resolve())));
    assert.deepEqual(errs, [{ type: "error", code: "denied", message: "no" }, { type: "end" }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a job's id and question: kept to their shapes, an answer's changes with it; one answer, or none, is no question", () => {
  const r = parseReply(
    'JOBS: [{"id":"j1","title":"Research auto patching","task":"Research auto patching.","who":{"kind":"tool","name":"Claude Code"},"project":"shop","ask":{"q":"Who researches it?","options":[{"label":"Claude Code here","pick":{"who":{"kind":"tool","name":"Claude Code"}}},{"label":"Both research it, side by side","pick":{"split":[{"title":"Research with Claude Code","task":"A","who":{"kind":"tool","name":"Claude Code"}},{"title":"Research with Codex","task":"B","who":{"kind":"tool","name":"Codex"}}]}},"plain words"]}},{"id":"bad id!","title":"B","ask":{"q":"x?","options":["only one"]}}]',
    [],
  );
  const [a, b] = r.jobs;
  assert.equal(a!.id, "j1");
  assert.equal(a!.ask!.q, "Who researches it?");
  assert.deepEqual(a!.ask!.options.map((o) => o.label), ["Claude Code here", "Both research it, side by side", "plain words"]);
  assert.deepEqual(a!.ask!.options[0]!.pick, { who: { kind: "tool", name: "Claude Code" } });
  assert.deepEqual(a!.ask!.options[1]!.pick.split!.map((x) => x.who!.name), ["Claude Code", "Codex"]);
  assert.deepEqual(a!.ask!.options[2]!.pick, {});
  assert.equal(b!.id, undefined, "an id that isn't a plain word is dropped");
  assert.equal(b!.ask, undefined, "one answer is no question");
});

test("an answer applied here: a split becomes its jobs, a taker is set, and both are the person's own (locked)", () => {
  const [q] = parseReply('JOBS: [{"id":"j1","title":"Research","task":"R","who":{"kind":"tool","name":"Claude Code"},"project":"shop","ask":{"q":"Who?","options":[{"label":"Ivy","pick":{"who":{"kind":"mate","name":"Ivy"}}},{"label":"Both","pick":{"split":[{"title":"With Claude Code","task":"A","who":{"kind":"tool","name":"Claude Code"}},{"title":"With Codex","task":"B","who":{"kind":"tool","name":"Codex"}}]}}]}}]', []).jobs;
  const other = { ...job("Tidy", { kind: "tool", name: "Claude Code" }), id: "j2" };
  const split = applyPick([q!, other], "j1", 1, "shop");
  assert.deepEqual(split.map((j) => [j.id, j.title, j.who.name, j.project, !!j.locked, !!j.ask]), [["j1-1", "With Claude Code", "Claude Code", "shop", true, false], ["j1-2", "With Codex", "Codex", "shop", true, false], ["j2", "Tidy", "Claude Code", "shop", false, false]]);
  const ivy = applyPick([q!], "j1", 0);
  assert.deepEqual([ivy[0]!.who, ivy[0]!.project, ivy[0]!.locked, ivy[0]!.ask], [{ kind: "mate", name: "Ivy" }, "", true, undefined]);
  assert.equal(applyPick([q!], "nope", 0)[0], q, "an unknown job changes nothing");
});

test("the model's new list matched to the rows: by id, else by a like title; the person's picks and drops stand", () => {
  const now: TalkJob[] = [
    { ...job("Fix cart rounding", { kind: "tool", name: "Claude Code" }), id: "j1" },
    { ...job("Email the design team", { kind: "mate", name: "Ivy" }, ""), id: "j2", locked: true },
    { ...job("Old idea", { kind: "tool", name: "Claude Code" }), id: "j3" },
  ];
  const got: TalkJob[] = [
    { ...job("Fix the cart total rounding", { kind: "tool", name: "Claude Code" }) },
    { ...job("Email the design team", { kind: "tool", name: "Claude Code" }), id: "j2" },
    { ...job("Add a test", { kind: "tool", name: "Claude Code" }), id: "j1" },
    { ...job("Dropped thing", { kind: "tool", name: "Claude Code" }) },
  ];
  const m = mergeJobs(now, got, ["j9", "title:Dropped thing"]);
  // "Fix the cart total rounding" has no id but is j1's work by its title; the model's "j1" on new work can't take that id.
  assert.deepEqual(m.jobs.map((j) => [j.id, j.title, j.who.name]), [["j1", "Fix the cart total rounding", "Claude Code"], ["j2", "Email the design team", "Ivy"], ["j4", "Add a test", "Claude Code"]]);
  assert.equal(m.jobs[1]!.locked, true, "the person's pick of Ivy stands");
  assert.deepEqual(m.added, ["j4"]);
  assert.deepEqual(m.changed, ["j1"]);
  // A locked job the model left out is kept.
  assert.deepEqual(mergeJobs(now, []).jobs.map((j) => j.id), ["j2"]);
});

test("who takes a job: only words that hand it over assign it; a name in the topic assigns nobody", () => {
  const said = (x: string) => [x];
  for (const s of ["Can we look at doing some research for auto patching with Claude and Codex?", "compare Cursor and Codex on the cart", "how does Codex do auto patching"]) {
    assert.equal(assigned("Codex", said(s)), false, s);
    assert.equal(assigned("Claude Code", said(s)), false, s);
  }
  for (const [s, n] of [["have Ivy email the team", "Ivy"], ["ask Codex to write the test", "Codex"], ["get Claude Code on the cart", "Claude Code"], ["Codex should check receipts", "Codex"], ["give it to Cursor", "Cursor"], ["let Claude do it", "Claude Code"]] as const) assert.equal(assigned(n, said(s)), true, s);
  const t: TalkThread = { tool: "Claude Code", project: "shop" };
  const r = keepInThread([job("Research auto patching", { kind: "tool", name: "Codex" }, "shop")], t, ["Can we look at doing some research for auto patching with Claude and Codex?"]);
  assert.equal(r[0]!.who.name, "Claude Code", "Codex was the topic, not the taker");
  assert.equal(keepInThread([{ ...job("X", { kind: "tool", name: "Codex" }), locked: true }], t, ["nothing"])[0]!.who.name, "Codex", "a locked pick stays");
});

test("the prompt: ids kept, locked jobs untouched, topic is not taker, and questions only when genuinely unclear", () => {
  for (const bit of [/keep each job's id/, /Locked jobs .* never change their who/, /research auto patching with Claude and Codex/, /compare Cursor and Codex/, /nobody is assigned/, /only when, it is genuinely unclear/, /"split"/, /most answers ask nothing/]) assert.match(TALK_SYSTEM, bit);
  const p = talkPrompt(cleanTalk({ turns: [{ who: "you", text: "x" }], jobs: [{ id: "j2", title: "A", task: "A", who: { kind: "mate", name: "Ivy" }, locked: true }] }));
  assert.match(p, /"id":"j2"/);
  assert.match(p, /"locked":true/);
});

test("where each job goes in a thread: said by the model, else the first here and the rest new threads; others' work always new", () => {
  const r = parseReply('JOBS: [{"id":"j1","title":"Rounding","task":"R","who":{"kind":"tool","name":"Claude Code"},"project":"shop","where":"here"},{"id":"j2","title":"Dark mode","task":"D","who":{"kind":"tool","name":"Claude Code"},"project":"shop","where":"new"},{"id":"j3","title":"X","task":"X","where":"elsewhere"}]', []);
  assert.deepEqual(r.jobs.map((j) => j.where), ["here", "new", undefined]);
  const cc = (t: string, where?: "here" | "new") => ({ ...job(t, { kind: "tool", name: "Claude Code" }), ...(where ? { where } : {}) });
  // Unsaid: the first of the agent here's jobs stays here, the second and on are threads of their own.
  assert.deepEqual(placeJobs([cc("A"), cc("B"), cc("C")], THREAD).map((j) => j.where), ["here", "new", "new"]);
  // A "here" said later takes "here"; the unsaid one before it is a new thread.
  assert.deepEqual(placeJobs([cc("A"), cc("B", "here")], THREAD).map((j) => j.where), ["new", "here"]);
  // "here" for another tool, project or a crew mate can't be: they are new threads.
  assert.deepEqual(placeJobs([{ ...job("Codex work", { kind: "tool", name: "Codex" }), where: "here" as const }, { ...job("Docs", { kind: "tool", name: "Claude Code" }, "docs"), where: "here" as const }, job("Email", { kind: "mate", name: "Ivy" }, "")], THREAD).map((j) => j.where), ["new", "new", "new"]);
});

test("a job moved by hand is the person's own: here makes it the agent here's; the model's next list can't move it back", () => {
  const codex = { ...job("Receipts", { kind: "tool", name: "Codex" }), id: "j1" };
  const moved = moveJob(codex, "here", THREAD);
  assert.deepEqual([moved.where, moved.who, moved.project, moved.locked], ["here", { kind: "tool", name: "Claude Code" }, "shop", true]);
  const out = moveJob({ ...job("Rounding", { kind: "tool", name: "Claude Code" }), id: "j2", where: "here" as const }, "new", THREAD);
  assert.deepEqual([out.where, out.locked], ["new", true]);
  const m = mergeJobs([out], [{ ...job("Rounding", { kind: "tool", name: "Claude Code" }), id: "j2", where: "here" as const }]);
  assert.equal(m.jobs[0]!.where, "new", "the person's move stands");
  // A model's change of where alone counts as a change (the row flashes).
  assert.deepEqual(mergeJobs([{ ...job("A", { kind: "tool", name: "Claude Code" }), id: "j1", where: "here" as const }], [{ ...job("A", { kind: "tool", name: "Claude Code" }), id: "j1", where: "new" as const }]).changed, ["j1"]);
});

test("the thread prompt: where rules with their examples", () => {
  const p = talkPrompt(cleanTalk({ turns: [{ who: "you", text: "x" }], thread: { tool: "Claude Code", project: "shop" } }));
  for (const bit of [/"where": "here".*or "new"/, /fix the rounding and also add dark mode to settings/, /the rounding "here", dark mode "new"/, /both "new"/, /write the test then fix it.*ONE job/, /would clash stays in one job/, /always "new"/]) assert.match(p, bit);
  assert.doesNotMatch(talkPrompt(cleanTalk({ turns: [{ who: "you", text: "x" }] })), /"where"/, "the quick start box has no where: every job is its own thread");
});
