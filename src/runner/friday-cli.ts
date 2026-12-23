import path from "node:path";
import { ORCHESTRATE } from "../orchestrate-skill.js";
import { keepScript, REACH, stateDir } from "./friday-mcp.js";

/**
 * The `friday` command: Friday for an agent's shell (docs/superpowers/specs/2026-12-22-friday-command-and-skill-design.md; Arun,
 * 2026-12-22: "We can do it like paradev and fix any gaps").
 *
 * A second way in to the tools Friday's MCP server has, never a second set of them: a verb is one call to one of those tools, over the
 * same connection, as the same lane, under the same rules (friday-mcp.ts REACH, agent-mesh.ts callOne). So it works where a tool has
 * no MCP (Pi, Aider), where its MCP was cut off, and for what a tool call is poor at: a picture in a file, long text from a file, a
 * wait inside a script.
 *
 * Three files, the same for every agent, written beside the helper: `bin/friday` (sh), `bin/friday.cmd` (Windows) and the script they
 * run. Which agent it speaks for is in the environment of the process Friday starts (commandEnv), and so is `bin` on PATH: the person's
 * own shells never see it.
 */

/** One option: `arg` is what the tool calls it. Text can also come from a file, as `--<name>-file`. */
interface Opt {
  arg: string;
  type: "text" | "list" | "number" | "flag";
  does: string;
}
export interface Verb {
  use: string;
  does: string;
  /** Friday's tool it calls, and what that tool is always given. */
  tool: string;
  fixed?: Record<string, unknown>;
  /** What comes after the verb, in order. `rest` takes everything left: a list, or text in one piece (which `--file` or `-` can give). */
  takes?: { arg: string; name: string; need?: boolean; rest?: "list" | "text" }[];
  options?: Record<string, Opt>;
  more?: string;
}

const thread = { arg: "thread", name: "thread", need: true };
export const VERBS: Record<string, Verb> = {
  start: {
    use: "friday start plan.json | - | --thread <title> --task <text> [--owns <paths>] [--after <title>] …",
    does: "Propose linked threads, each its own agent in its own copy of the code. The person presses Start.",
    tool: "start_session",
    options: {
      thread: { arg: "title", type: "text", does: "A thread's title. Repeat it for each; the options after it are that thread's." },
      task: { arg: "task", type: "text", does: "Its whole task: what, where, and what done looks like." },
      does: { arg: "does", type: "text", does: "The same in a few words, for the card." },
      owns: { arg: "owns", type: "list", does: "The files or folders it changes, with commas between." },
      after: { arg: "after", type: "list", does: "Titles of threads it must wait for." },
      tool: { arg: "tool", type: "text", does: "Its coding tool, only if the person named one." },
      model: { arg: "model", type: "text", does: "Its model, only if the person named one." },
    },
    more: `plan.json is {"threads": [{"title", "task", "does", "owns": [], "after": []}], "agreements": [{"title", "terms", "files": [], "between": []}]}. A - reads it from stdin.`,
  },
  list: { use: "friday list", does: "This project's threads, and where each stands.", tool: "manage_threads", fixed: { action: "list" } },
  read: { use: "friday read <thread> [--full]", does: "What one did: where it stands, its files, its commits, what its agent last said.", tool: "manage_threads", fixed: { action: "check" }, takes: [thread], options: { full: { arg: "full", type: "flag", does: "Its agent's last message whole." } } },
  wait: {
    use: "friday wait [thread …] [--all] [--for <seconds>]",
    does: "Wait until one of your linked threads ends, or all of them. Exits 4 if the time runs out first.",
    tool: "manage_threads",
    fixed: { action: "wait" },
    takes: [{ arg: "threads", name: "thread", rest: "list" }],
    options: {
      any: { arg: "any", type: "flag", does: "Until the first one ends (this is the usual)." },
      all: { arg: "all", type: "flag", does: "Until every one has ended." },
      for: { arg: "wait_seconds", type: "number", does: "How long, in seconds: 90 unless you say, 110 at most." },
    },
    more: "You rarely need this: end your turn, and Friday wakes you. A thread is said once, so waiting again waits for the next.",
  },
  wake: {
    use: "friday wake --then <what you'll do> (--thread <thread> | --agent <name> | --task <id> | --minutes <n>)",
    does: "Have Friday wake you when something happens, then end your turn.",
    tool: "wake_me_when",
    options: {
      then: { arg: "then", type: "text", does: "What you'll do when woken. It comes back to you." },
      thread: { arg: "thread", type: "text", does: "When this linked thread ends." },
      agent: { arg: "agent", type: "text", does: "When this agent in your own thread ends its turn." },
      task: { arg: "task", type: "text", does: "When this board task is done or stuck." },
      minutes: { arg: "minutes", type: "number", does: "After this long, for what nothing will report." },
    },
  },
  tell: { use: "friday tell <thread> <text> | --file <path> | -", does: "Send a thread's agent something it needs to know. It reads it at its next step.", tool: "message_session", takes: [{ arg: "to", name: "thread", need: true }, { arg: "text", name: "text", need: true, rest: "text" }], options: { agent: { arg: "agent", type: "text", does: "Which agent there, by name." } } },
  ask: { use: "friday ask <thread> <question> | --file <path> | -", does: "Ask a thread's agent a question and wait for its answer.", tool: "ask_session", takes: [{ arg: "to", name: "thread", need: true }, { arg: "question", name: "question", need: true, rest: "text" }], options: { agent: { arg: "agent", type: "text", does: "Which agent there, by name." }, for: { arg: "wait_seconds", type: "number", does: "How long to wait, in seconds. After that the answer reaches you as a message." } } },
  hand: { use: "friday hand <thread> <note> | --file <path> | -", does: "Give a thread more work: its agent acts on the note, and tells you when it is done.", tool: "manage_threads", fixed: { action: "hand_off" }, takes: [thread, { arg: "note", name: "note", need: true, rest: "text" }] },
  stop: { use: "friday stop <thread>", does: "Stop a thread's turn. Its work stays.", tool: "manage_threads", fixed: { action: "stop" }, takes: [thread] },
  close: { use: "friday close <thread>", does: "Close a thread whose work is already in your branch.", tool: "manage_threads", fixed: { action: "close" }, takes: [thread] },
  rename: { use: "friday rename <thread> <title>", does: "Give a thread a clearer title.", tool: "manage_threads", fixed: { action: "rename" }, takes: [thread, { arg: "title", name: "title", need: true, rest: "text" }] },
  branch: { use: "friday branch <name> [--thread <thread>]", does: "Rename your branch for what the work is, or a thread's.", tool: "manage_threads", fixed: { action: "rename_branch" }, takes: [{ arg: "branch", name: "name", need: true }], options: { thread: { arg: "thread", type: "text", does: "Whose branch; yours unless you say." } } },
  bring: { use: "friday bring [thread …]", does: "Bring threads together on your branch as one commit: those named, or every finished linked thread.", tool: "manage_threads", fixed: { action: "bring_together" }, takes: [{ arg: "threads", name: "thread", rest: "list" }] },
  settle: {
    use: "friday settle <file> --keep ours|theirs|both | --content-file <path>",
    does: "Settle a conflict Friday asked you about while bringing threads together.",
    tool: "manage_threads",
    fixed: { action: "settle" },
    takes: [{ arg: "file", name: "file", need: true }],
    options: { keep: { arg: "keep", type: "text", does: "ours (already in), theirs (the thread's), or both." }, content: { arg: "content", type: "text", does: "The whole settled file, when neither side alone is right." }, why: { arg: "why", type: "text", does: "One sentence: what you kept from each." } },
  },
  agree: {
    use: "friday agree --with <threads> --title <name> --terms <text> --files <paths>",
    does: "Propose a shape you share with other linked threads: an API, a type, a schema.",
    tool: "propose_agreement",
    options: { with: { arg: "to", type: "list", does: "The threads it binds besides yours, with commas between." }, title: { arg: "title", type: "text", does: "A short name." }, terms: { arg: "terms", type: "text", does: "Exactly what is agreed: names, fields, types." }, files: { arg: "files", type: "list", does: "The files it covers; a folder ends in /." }, replaces: { arg: "replaces", type: "text", does: "The id of the one it changes." } },
  },
  agreements: { use: "friday agreements", does: "What your group has agreed, and what waits for your answer.", tool: "list_agreements" },
  answer: { use: "friday answer <id> accept|decline [--note <why>]", does: "Answer an agreement another thread proposed.", tool: "answer_agreement", takes: [{ arg: "id", name: "id", need: true }, { arg: "answer", name: "accept or decline", need: true }], options: { note: { arg: "note", type: "text", does: "What you need instead, for a decline." }, thread: { arg: "thread", type: "text", does: "The thread you answer for, when Friday asks you to." } } },
  hold: { use: "friday hold <path …> [--why <text>]", does: "Hold files before you change them, so other agents leave them alone.", tool: "claim_files", takes: [{ arg: "paths", name: "path", need: true, rest: "list" }], options: { why: { arg: "why", type: "text", does: "What for, in a few words." } } },
  release: { use: "friday release [path …]", does: "Let go of files you hold.", tool: "release_files", takes: [{ arg: "paths", name: "path", rest: "list" }] },
  inbox: { use: "friday inbox", does: "Read what other agents sent you.", tool: "check_messages" },
  preview: { use: "friday preview <address> [--new-tab]", does: "Open a page you are serving on this machine in the Preview panel.", tool: "show_preview", takes: [{ arg: "url", name: "address", need: true }], options: { "new-tab": { arg: "new_tab", type: "flag", does: "In a tab of its own." } } },
  shot: { use: "friday shot <address> [--out <file>] [--width <n>] [--height <n>] [--full-page]", does: "Take a picture of a page you are serving. Prints the file it is in.", tool: "preview_screenshot", takes: [{ arg: "url", name: "address", need: true }], options: { out: { arg: "out", type: "text", does: "Where to put it; a temporary file unless you say." }, width: { arg: "width", type: "number", does: "1280 unless you say; 390 for a phone." }, height: { arg: "height", type: "number", does: "900 unless you say." }, "full-page": { arg: "full_page", type: "flag", does: "The whole page, scrolled to its end." } } },
  proof: { use: "friday proof --done <text> --checked <text> --unsure <text> [--page <address>]", does: "Hand in what you did, what you checked and what is uncertain.", tool: "post_proof", options: { done: { arg: "done", type: "text", does: "What you did, in one to three sentences." }, checked: { arg: "checked", type: "text", does: "What you ran and what it showed." }, unsure: { arg: "unsure", type: "text", does: "What is untested or uncertain, or Nothing." }, page: { arg: "page", type: "text", does: "The page it changed, on this machine." } } },
  helper: { use: "friday helper <question> | --file <path> | - [--kind ask|review|research]", does: "Ask another agent for a second opinion, a review of your diff, or research. It only reads.", tool: "ask_helper", fixed: { kind: "ask" }, takes: [{ arg: "question", name: "question", rest: "text" }], options: { kind: { arg: "kind", type: "text", does: "ask (unless you say), review or research." }, tool: { arg: "tool", type: "text", does: "The coding tool it runs on." } } },
  search: { use: "friday search <words> [--days <n>]", does: "Search what was said in every past thread.", tool: "search_sessions", takes: [{ arg: "query", name: "words", need: true, rest: "text" }], options: { days: { arg: "days", type: "number", does: "Only the last this many days." }, from: { arg: "from", type: "text", does: "people or agents: only what they said." } } },
};

/** Whether `word` is one of the command's own (or a tool of Friday's by name), for the public `friday` to hand over (local/main.ts). */
export const isVerb = (word: string): boolean => Object.hasOwn(VERBS, word) || ["tools", "call", "again", "help", "--help", "-h"].includes(word) || /^[a-z]+(_[a-z]+)+$/.test(word);

/** Exit codes, said in the help. */
export const EXITS = { done: 0, refused: 1, usage: 2, away: 3, waiting: 4, outside: 5 } as const;
export const OUTSIDE = "This works inside a Friday thread, and this isn't one.";

const SCRIPT = String.raw`// Friday's command for the agents Friday runs. Written by Friday's runner; safe to delete.
${REACH}
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const VERBS = __VERBS__;
const GUIDE = __GUIDE__;
const OUTSIDE = __OUTSIDE__;
const LIMIT_MS = Number(process.env.FRIDAY_CLI_LIMIT_MS) || 112000;

// --json and --dry-run may be anywhere before a bare --, after which everything is words.
const given = process.argv.slice(2);
const bare = given.indexOf("--");
const flags = bare < 0 ? given : given.slice(0, bare);
const json = flags.includes("--json");
const dry = flags.includes("--dry-run");
const argv = [...flags.filter((a) => a !== "--json" && a !== "--dry-run"), ...(bare < 0 ? [] : given.slice(bare))];
/** Said once, then out: the words first, whole, since a pipe is written after this returns. */
function finish(code, words, facts = {}) {
  const line = json ? JSON.stringify({ ok: code === 0, ...(code ? { code } : {}), ...facts, text: words }) : words;
  const to = json || code === 0 || code === 4 ? process.stdout : process.stderr;
  return new Promise(() => to.write(line + "\n", () => process.exit(code)));
}
class Usage extends Error {}
const wrong = (words) => { throw new Usage(words); };

/** Text as people's editors and shells write it, Windows' included: UTF-8 or UTF-16, with or without a byte order mark, any line end. */
function decode(b) {
  const s = b[0] === 0xff && b[1] === 0xfe ? b.subarray(2).toString("utf16le") : b[0] === 0xfe && b[1] === 0xff ? Buffer.from(b.subarray(2, b.length - (b.length % 2))).swap16().toString("utf16le") : b.toString("utf8").replace(/^\uFEFF/, "");
  return s.replace(/\r\n/g, "\n");
}
let piped = null;
async function stdin() {
  if (piped !== null) return piped;
  const parts = [];
  for await (const d of process.stdin) parts.push(d);
  return (piped = decode(Buffer.concat(parts)));
}
async function fromFile(f) {
  if (f === "-") return stdin();
  try { return decode(readFileSync(f)); } catch (e) { return wrong("Couldn't read " + f + ": " + (e.code === "ENOENT" ? "there is no such file." : e.message)); }
}

/** The words after the verb, as [name, value] pairs in order; a bare word has no name. */
function tokens(args, options) {
  const out = [];
  let plain = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (plain || a === "-" || !a.startsWith("--")) { out.push([null, a]); continue; }
    if (a === "--") { plain = true; continue; }
    const at = a.indexOf("=");
    const name = a.slice(2, at < 0 ? undefined : at);
    const known = options[name] || (name.endsWith("-file") && options[name.slice(0, -5)]?.type === "text") || name === "file";
    if (!known) wrong("There is no option --" + name + ".");
    if (options[name]?.type === "flag") { out.push([name, at < 0 ? "true" : a.slice(at + 1)]); continue; }
    const value = at < 0 ? args[++i] : a.slice(at + 1);
    if (value === undefined) wrong("--" + name + " needs a value.");
    out.push([name, value]);
  }
  return out;
}
const list = (v) => v.split(",").map((x) => x.trim()).filter(Boolean);
async function put(into, name, value, options) {
  if (options[name]) {
    const o = options[name];
    if (o.type === "flag") into[o.arg] = value !== "false";
    else if (o.type === "number") { const n = Number(value); if (!Number.isFinite(n)) wrong("--" + name + " takes a number, not " + JSON.stringify(value) + "."); into[o.arg] = n; }
    else if (o.type === "list") into[o.arg] = [...(into[o.arg] ?? []), ...list(value)];
    else into[o.arg] = value;
    return;
  }
  into[options[name.slice(0, -5)].arg] = await fromFile(value);
}

function plan(text) {
  let p;
  try { p = JSON.parse(text); } catch (e) { return wrong("The plan isn't JSON Friday can read: " + e.message); }
  return Array.isArray(p) ? { threads: p } : p && typeof p === "object" ? p : wrong('The plan is an object with "threads", or a list of them.');
}
/** start: a plan, or each --thread with what follows it. */
async function startArgs(pairs, options) {
  let args = null;
  const threads = [];
  for (const [name, value] of pairs) {
    if (name === null || name === "file") args = plan(await fromFile(value));
    else if (name === "thread") threads.push({ title: value });
    else if (!threads.length) wrong("--" + name + " comes after the --thread it is for.");
    else await put(threads.at(-1), name, value, options);
  }
  args = args ?? (threads.length ? { threads } : wrong("Give the threads: a plan file, a plan on stdin with -, or --thread and --task for each."));
  if (!Array.isArray(args.threads) || !args.threads.length) wrong('The plan has no "threads".');
  for (const t of args.threads) {
    if (!t || typeof t.title !== "string" || !t.title.trim()) wrong("A thread has no title.");
    if (typeof t.task !== "string" || !t.task.trim()) wrong('The thread "' + t.title + '" has no task: give it --task or --task-file.');
  }
  return args;
}
async function argsFor(verb, rest) {
  const v = VERBS[verb];
  const options = v.options ?? {};
  const pairs = tokens(rest, options);
  if (verb === "start") return startArgs(pairs, options);
  const args = { ...(v.fixed ?? {}) };
  const words = [];
  let file = null;
  for (const [name, value] of pairs) {
    if (name === null) words.push(value);
    else if (name === "file") file = value;
    else await put(args, name, value, options);
  }
  for (const t of v.takes ?? []) {
    if (t.rest === "text") {
      const said = file !== null ? await fromFile(file) : words.length === 1 && words[0] === "-" ? await stdin() : words.join(" ");
      if (said.trim()) args[t.arg] = said;
      words.length = 0;
    } else if (t.rest === "list") {
      if (words.length) args[t.arg] = words.splice(0);
    } else if (words.length) args[t.arg] = words.shift();
    if (t.need && args[t.arg] === undefined) wrong("Say " + (/^(accept)/.test(t.name) ? t.name : "the " + t.name) + ".");
  }
  if (words.length) wrong("There is something left over: " + words.join(" "));
  delete args.any;
  return args;
}

const pad = (s, n) => s + " ".repeat(Math.max(1, n - s.length));
const usage = (verb) => {
  const v = VERBS[verb];
  const opts = Object.entries(v.options ?? {}).map(([n, o]) => "  " + pad("--" + n + (o.type === "flag" ? "" : o.type === "number" ? " <n>" : o.type === "list" ? " <a,b>" : " <text>"), 20) + o.does);
  return [v.use, "", v.does, ...(opts.length ? ["", ...opts] : []), ...(v.more ? ["", v.more] : [])].join("\n");
};
const help = () => [
  "friday: this Friday thread, from your shell. It does what Friday's MCP tools do, as you and under the same rules.",
  "",
  ...Object.entries(VERBS).map(([n, v]) => "  " + pad(n, 12) + v.does),
  "  " + pad("tools", 12) + "Every tool Friday offers you here; with a name, what that one takes.",
  "  " + pad("call", 12) + "Any of them: friday call <tool> '<json>', or - for JSON on stdin.",
  "  " + pad("again", 12) + "The answer to a call that was still going: friday again <id>.",
  "  " + pad("help", 12) + "This; friday help <verb>; friday help orchestrate, on splitting work into linked threads.",
  "",
  "Name a thread by its title or id. Any text option also reads a file: --task-file notes.md. A lone - reads stdin. Add --json for one line of JSON,",
  "or --dry-run to see the call it would make without making it.",
  "Where Friday's words name one of its tools (read_session), friday call read_session runs it.",
  "Exit codes: 0 done, 1 Friday said no, 2 typed wrong, 3 Friday can't be reached, 4 still going when the time ran out, 5 not in a Friday thread.",
].join("\n");

async function shot(r, out) {
  const img = (r.content ?? []).find((c) => c.type === "image");
  if (!img) return null;
  const ext = /jpe?g/.test(img.mimeType ?? "") ? "jpg" : "png";
  const file = path.resolve(out || path.join(tmpdir(), "friday-shots", "shot-" + Date.now().toString(36) + "." + ext));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(img.data, "base64"));
  return file;
}

async function main() {
  let verb = argv[0] ?? "help";
  let rest = argv.slice(1);
  if (verb === "--help" || verb === "-h") verb = "help";
  const before = rest.indexOf("--") < 0 ? rest : rest.slice(0, rest.indexOf("--"));
  if (before.includes("--help") || before.includes("-h")) { rest = [verb]; verb = "help"; }
  if (verb === "help") {
    const on = rest[0];
    if (!on) return finish(0, help());
    if (on === "orchestrate") return finish(0, GUIDE);
    return VERBS[on] ? finish(0, usage(on)) : on === "help" || ["tools", "call", "again"].includes(on) ? finish(0, help()) : wrong("There is no verb " + on + ".");
  }
  // One of Friday's tools by its own name, as its messages name them.
  if (!VERBS[verb] && /^[a-z]+(_[a-z]+)+$/.test(verb)) { rest = [verb, ...rest]; verb = "call"; }
  if (!VERBS[verb] && !["tools", "call", "again"].includes(verb)) wrong("There is no verb " + verb + ".");

  let tool, args, id;
  if (verb === "again") id = rest[0] ?? wrong("Say the id you were given.");
  else if (verb === "call") {
    tool = rest[0] ?? wrong("Say which tool: friday tools lists them.");
    const at = rest.indexOf("--file");
    const text = at > 0 ? await fromFile(rest[at + 1] ?? wrong("--file needs a path.")) : rest[1] === "-" ? await stdin() : rest[1] ?? "{}";
    try { args = JSON.parse(text); } catch (e) { return wrong("Its arguments aren't JSON: " + e.message); }
    if (!args || typeof args !== "object" || Array.isArray(args)) wrong("Its arguments are a JSON object.");
  } else if (VERBS[verb]) {
    args = await argsFor(verb, rest);
    tool = VERBS[verb].tool;
  }
  const out = verb === "shot" ? args.out : undefined;
  if (verb === "shot") delete args.out;
  if (dry) return finish(0, JSON.stringify({ tool, arguments: args }));
  if (!address()) return finish(5, OUTSIDE);

  if (verb === "tools") {
    const l = await post("/tools", { full: true }, AbortSignal.timeout(20000)).catch(() => null);
    if (!l || l.away) return finish(3, "Friday couldn't be reached. Try again in a minute.");
    const one = rest[0] && l.tools.find((t) => t.name === rest[0]);
    if (rest[0] && !one) wrong("Friday has no tool called " + rest[0] + " here.");
    if (one) return finish(0, json ? one.description : one.name + "\n\n" + one.description + "\n\n" + JSON.stringify(one.inputSchema, null, 2), { tool: one });
    return finish(0, l.tools.map((t) => "  " + pad(t.name, 22) + t.description.split(/(?<=\.)\s/)[0]).join("\n"), json ? { tools: l.tools.map((t) => t.name) } : {});
  }

  // A shell gives a command about two minutes: past that this says how to get the answer, which Friday keeps, rather than being cut off.
  const late = new Promise((r) => setTimeout(() => r("late"), LIMIT_MS).unref());
  const asked = call(tool, args, { data: true, ...(id ? { id, join: true } : { onId: (x) => (id = x) }) });
  const r = await Promise.race([asked, late]);
  if (r === "late") {
    await post("/keep", { id }, undefined, 5000).catch(() => {});
    return finish(4, "Still going. Its answer: friday again " + id, { again: id });
  }
  const facts = r.data && typeof r.data === "object" ? r.data : {};
  const file = r.content ? await shot(r, out) : null;
  const text = r.content ? r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") : String(r.output ?? "");
  if (file) return finish(0, json ? text : file + (text ? "\n" + text : ""), { file });
  if (verb === "wait" && !r.isError) return finish(facts.done === false ? 4 : 0, text, facts);
  if (facts.gaveWay) return finish(4, text);
  return finish(r.isError ? 1 : 0, text, facts);
}
main().catch((e) => {
  if (e instanceof Usage) return finish(2, e.message + (json ? "" : "\n" + (VERBS[argv.find((a) => VERBS[a])] ? "Use: " + VERBS[argv.find((a) => VERBS[a])].use : "friday help lists what there is.")));
  return finish(e.away ? 3 : e.status === 404 ? 5 : e.status === 410 ? 1 : 3, e.message || String(e));
});
`;

export const CLI_SCRIPT = SCRIPT.replace("__VERBS__", () => JSON.stringify(VERBS))
  .replace("__GUIDE__", () => JSON.stringify(ORCHESTRATE))
  .replace("__OUTSIDE__", () => JSON.stringify(OUTSIDE));

/** `bin/friday`. The Node it runs is in the environment, so the file is the same for every agent and every install. */
export const SH = `#!/bin/sh
# Friday's command for the agents Friday runs. Written by Friday's runner; safe to delete.
ELECTRON_RUN_AS_NODE=1 exec "\${FRIDAY_NODE:-node}" "\${0%/*}/../friday-cli.mjs" "$@"
`;
/** `bin/friday.cmd`, for cmd and PowerShell; Git Bash runs the one above. Its lines end as cmd needs them to. */
export const CMD = ["@echo off", "rem Friday's command for the agents Friday runs. Written by Friday's runner; safe to delete.", "setlocal", 'if not defined FRIDAY_NODE set "FRIDAY_NODE=node"', 'set "ELECTRON_RUN_AS_NODE=1"', '"%FRIDAY_NODE%" "%~dp0..\\friday-cli.mjs" %*', "exit /b %ERRORLEVEL%", ""].join("\r\n");

export const cliScriptPath = () => path.join(stateDir(), "friday-cli.mjs");
export const cliBinDir = () => path.join(stateDir(), "bin");
/** The command by its whole path, for a shell whose own start-up put something else first on PATH. */
export const cliPath = (platform: NodeJS.Platform = process.platform) => path.join(cliBinDir(), platform === "win32" ? "friday.cmd" : "friday");

export async function ensureCli(): Promise<void> {
  await Promise.all([keepScript(cliScriptPath(), CLI_SCRIPT), keepScript(path.join(cliBinDir(), "friday"), SH, 0o755), keepScript(path.join(cliBinDir(), "friday.cmd"), CMD)]);
}

/** The same command inside Friday's Docker sandbox: on the image's own PATH, run by the image's Node, on the address boxedMcp made. */
export function boxedCli(boxFile: string): { placed: [string, string][]; vars: Record<string, string> } {
  return {
    placed: [[cliScriptPath(), "/usr/local/friday-cli.mjs"], [path.join(cliBinDir(), "friday"), "/usr/local/bin/friday"]],
    vars: { FRIDAY_MESH_FILE: boxFile, FRIDAY_CLI: "/usr/local/bin/friday" },
  };
}

/**
 * What the process of a coding tool Friday starts is given so its shell has the command: `bin` first on its PATH, the address of its
 * lane, the Node to run it with, and the command's own path. This is the only place `bin` is put on a PATH.
 */
export function commandEnv(f: { urlFile: string; node: string }, pathNow: string | undefined, delimiter = path.delimiter): Record<string, string> {
  return { PATH: [cliBinDir(), pathNow].filter(Boolean).join(delimiter), FRIDAY_MESH_FILE: f.urlFile, FRIDAY_NODE: f.node, FRIDAY_CLI: cliPath() };
}

/**
 * An environment with what an outer Friday put there taken out: a Friday started from a thread's own shell (its developer's) would
 * otherwise hand its agents that thread's address, and a Freehand tool, which is given no way in, would find one.
 */
export function withoutFriday(env: NodeJS.ProcessEnv, delimiter = path.delimiter): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const k of ["FRIDAY_MESH_FILE", "FRIDAY_MESH_URL", "FRIDAY_CLI", "FRIDAY_NODE", "FRIDAY_TOOLS"]) delete out[k];
  if (out.PATH) out.PATH = out.PATH.split(delimiter).filter((d) => d !== cliBinDir()).join(delimiter);
  return out;
}

/** The tools that speak no MCP: their agents have the command alone, and one line that says so. */
export const NO_MCP: ReadonlySet<string> = new Set(["pi", "aider"]);
export const CLI_NOTE = "Friday, the app this thread runs in, is the friday command in your shell: friday help lists what it does (open a page in the Preview, take its picture, ask a helper, search past threads, message another thread, hand in proof). To split work into linked threads, run friday help orchestrate first.";
