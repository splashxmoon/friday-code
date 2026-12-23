import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { ENGINE_NAMES, ENGINE_TOOLS, toolList, type EngineTool } from "../types.js";
import { ADAPTERS, childEnv, claudePictures, codexExec, findBin, launcher, refusedFlag, type Adapter } from "./adapters.js";
import { callDoing, doingWords, thoughtLine } from "../step-words.js";
import { scratch } from "./ask-folder.js";
import { accountEnv } from "./accounts.js";
import { withoutFriday } from "./friday-cli.js";
import { spawnCli, stillRunning } from "./spawn-cli.js";
import { kiloStart } from "./kilo-mode.js";
import { openCodeStart } from "./opencode-mode.js";
import { openCodeVersion } from "./tool-version.js";

/**
 * One question to the person's own CLI, answered as text.
 *
 * The agent builder is a short structured conversation, not a coding run: it needs a model, not a folder. Somebody with
 * Claude Code, Codex or Cursor on their machine already has a model on their own account, so the builder can run there,
 * through the same adapters the sessions use, in plan mode so nothing is changed, in a scratch folder so there is nothing
 * to change. Nothing leaves the machine but the answer.
 */

/** What a tool does on its way to an answer: a step as it begins it ("Reading Button.tsx"), or what it is thinking about, in a line. */
export type AskDoes = { step: string } | { thought: string };
export interface AskInput {
  tool: EngineTool;
  system: string;
  prompt: string;
  model?: string;
  timeoutMs?: number;
  /**
   * The folder it answers in, when the question is about one (Deep Dive's pages and questions, deep-dive.ts): still plan mode,
   * so it reads and changes nothing. Without it, a scratch folder of Friday's own, as the agent builder needs nothing more.
   */
  cwd?: string;
  /** Answered from its prompt alone: no tools, no MCP servers, Friday's words as its whole system prompt (TurnSpec.lean). */
  lean?: boolean;
  /**
   * Folders it may read besides its cwd (a pull request's copy, pr-ide.ts): given as the tool's own extra-folder flag, and named in
   * the system note for a tool that has none. A folder it only reads is not its working folder, so the tool never loads that
   * folder's own settings, hooks, MCP file or instructions: what a stranger wrote in it is data, not setup.
   */
  dirs?: string[];
  /**
   * Which of the tool's accounts it runs as (accounts.ts), checked by the caller: the Design page's picker has an Account row as a
   * coding thread's does (Arun, 2026-12-22). Absent for the tool's own sign-in.
   */
  account?: string;
  /**
   * Pictures for it to look at, as data URLs (the Design page's references, and what is selected as it looks). Each is a file of its
   * own while the tool runs, handed over as a coding thread's attachments are (TurnSpec.files), and gone once it has answered,
   * failed or been stopped.
   */
  pictures?: string[];
}

/** As many as are ever sent at once, and what one may weigh. */
const MAX_PICTURES = 8;
const PICTURE_BYTES = 4 * 1024 * 1024;
const PICTURE = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
/** Where the pictures of one ask are, inside the folder a tool with no project answers in: it may open what is there without asking. */
const PICTURES_IN = "pictures-";
async function picturesToFiles(pictures: readonly string[]): Promise<{ dir: string; files: string[] }> {
  if (pictures.length > MAX_PICTURES) throw new Error(`Send ${MAX_PICTURES} pictures at most.`);
  const read = pictures.map((p) => {
    const m = PICTURE.exec(p);
    if (!m || m[2]!.length > (PICTURE_BYTES * 4) / 3 + 4) throw new Error("One of the pictures couldn't be read. Add it again.");
    return { ext: m[1] === "jpeg" ? "jpg" : m[1]!, bytes: Buffer.from(m[2]!, "base64") };
  });
  await mkdir(scratch(), { recursive: true });
  // Any that a Friday closed in the middle of an ask left behind.
  for (const n of await readdir(scratch()).catch(() => [] as string[])) {
    if (!n.startsWith(PICTURES_IN)) continue;
    const at = path.join(scratch(), n);
    if (Date.now() - (await stat(at).then((s) => s.mtimeMs, () => Date.now())) > 24 * 60 * 60_000) await rm(at, { recursive: true, force: true }).catch(() => {});
  }
  // Only this person can read it, on a computer others use too.
  const dir = await mkdtemp(path.join(scratch(), PICTURES_IN));
  try {
    const files = read.map((_, i) => path.join(dir, `picture-${i + 1}.${read[i]!.ext}`));
    await Promise.all(read.map((r, i) => writeFile(files[i]!, r.bytes, { mode: 0o600 })));
    return { dir, files };
  } catch (e) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}
/** Tools given a picture as part of the message itself. The others are told where the files are, to open them. */
const SHOWN = new Set<EngineTool>(["claude", "codex", "muse", "pi"]);

/**
 * onText hears the answer as the CLI writes it, a piece at a time; the whole answer is still what this returns. `signal`: whoever
 * asked stopped waiting (Stop on the Design page, designs.ts), so the tool is ended rather than left writing on their plan.
 */
export async function askCli(input: AskInput, onText?: (chunk: string) => void, signal?: AbortSignal, onDoing?: (d: AskDoes) => void): Promise<{ text: string; pictures?: number }> {
  if (!input.pictures?.length) return askAs(input, [], onText, signal, onDoing);
  const { dir, files } = await picturesToFiles(input.pictures);
  try {
    // How many it was given, so whoever asked knows they weren't left behind by a Friday that doesn't know of them.
    return { ...(await askAs(input, files, onText, signal, onDoing)), pictures: files.length };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

async function askAs(input: AskInput, files: string[], onText?: (chunk: string) => void, signal?: AbortSignal, onDoing?: (d: AskDoes) => void): Promise<{ text: string }> {
  // An older version that doesn't know one of the newer flags (Adapter.optional: --ephemeral, --no-session-persistence, a lean
  // ask's --tools, --system-prompt, --strict-mcp-config) is asked again without it, as a session's turn is, one flag at a time.
  const skip: string[] = [];
  // A Codex too old for its app-server ("unrecognized subcommand 'app-server'") is asked the old way, `codex exec --json`, as the
  // runner runs its turns (runner.ts legacyCodex): a review by such a Codex said only that error (2026-12-02).
  let legacy = false;
  for (;;) {
    try {
      return await askOnce(input, files, onText, skip, legacy ? codexExec : undefined, signal, onDoing);
    } catch (e) {
      if (signal?.aborted) throw e;
      if (input.tool === "codex" && !legacy && /unrecognized subcommand/i.test((e as Error).message)) {
        legacy = true;
        continue;
      }
      const flag = refusedFlag((e as Error).message, ((legacy ? codexExec : ADAPTERS[input.tool])?.optional ?? []).filter((f) => !skip.includes(f)));
      if (!flag) throw e;
      skip.push(flag);
    }
  }
}

async function askOnce(input: AskInput, files: string[], onText: ((chunk: string) => void) | undefined, skip: string[], instead?: Adapter, signal?: AbortSignal, onDoing?: (d: AskDoes) => void): Promise<{ text: string }> {
  if (!ENGINE_TOOLS.includes(input.tool)) throw new Error(`Pick ${toolList()}.`);
  // The wording is a coding thread's (runner.ts), so a tool that opens them itself is told the same way in both.
  const named = files.length && !SHOWN.has(input.tool) ? `\n\nFiles attached, saved on this machine:\n${files.map((f) => `- ${f}`).join("\n")}\nThey are pictures and part of the request: look at each one, opening it with your file-reading tool if it isn't already shown to you.` : "";
  const prompt = input.prompt.trim() && input.prompt.trim() + named;
  if (!prompt) throw new Error("Nothing to ask.");
  const adapter = instead ?? ADAPTERS[input.tool];
  const cannot = adapter.unavailable?.();
  if (cannot) throw new Error(cannot);
  const bin = await findBin(input.tool);
  if (!bin) throw new Error(`${ENGINE_NAMES[input.tool]} isn't installed on this machine.`);
  const launch = await launcher(bin);
  const cwd = input.cwd ?? scratch();
  if (!input.cwd) await mkdir(cwd, { recursive: true });

  // Never resumed, so never kept as a conversation of the tool's own (TurnSpec.ephemeral).
  // In a project's folder the pictures are outside it, so a tool that opens them itself is let read theirs too.
  const dirs = [...(input.dirs ?? []), ...(input.cwd && named ? [path.dirname(files[0]!)] : [])].filter(Boolean);
  const system = dirs.length && !adapter.dirs ? `${input.system}\n\nYou may read these folders too (read only): ${dirs.join(", ")}` : input.system;
  const spec = { prompt, resumeId: null, mode: "plan" as const, system, ephemeral: true, ...(input.lean && !input.cwd && !dirs.length ? { lean: true } : {}), ...(dirs.length ? { dirs } : {}), ...(skip.length ? { skip } : {}), ...(input.model ? { model: input.model } : {}), ...(files.length ? { files } : {}), ...(input.tool === "opencode" ? { openCode: openCodeStart(await openCodeVersion(bin), input.cwd, childEnv()) } : input.tool === "kilo" ? { openCode: kiloStart(input.cwd, childEnv()) } : {}) };
  // Claude Code takes a picture only in a message of its own form (spawn-cli.ts userLine), never beside words on plain stdin.
  const seen = input.tool === "claude" && files.length ? claudePictures(spec) : [];
  const args = [...adapter.args(spec), ...(seen.length ? ["--input-format", "stream-json"] : [])];
  // Cursor's answer streams as it is written (the adapter asks for that), and its own result line has it whole.
  const partial = input.tool === "cursor";
  if (signal?.aborted) throw new Error("Stopped.");
  // It gets no way in to a thread, not even an outer one's (a Friday started from a thread's shell): what it is asked may quote anything.
  const child = spawnCli(launch.command, [...launch.prefix, ...args], { cwd, env: { ...withoutFriday(childEnv()), ...launch.env, ...adapter.env?.(spec), ...accountEnv(input.tool, input.account) } });
  const stdin = child.stdin!;
  stdin.on("error", () => {});
  // A tool spoken to as it runs (ACP) keeps its stdin until it has answered.
  if (adapter.interactive) stdin.write(adapter.stdin(spec));
  else if (seen.length) stdin.end(`${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: adapter.stdin(spec) }, ...seen] }, parent_tool_use_id: null, session_id: "" })}\n`);
  else stdin.end(adapter.stdin(spec));

  const parse = adapter.parser(spec, adapter.interactive ? { cwd, write: (l) => void (stdin.writableEnded || stdin.write(l)), end: () => void (stdin.writableEnded || stdin.end()) } : undefined);
  let text = "";
  let mind = "";
  let thought = "";
  let streamed = "";
  let done: { error?: string } | null = null;
  let note = "";
  let stderr = "";
  /** The finished answer as the CLI's own result line states it, when it gives one. */
  let final = "";
  child.stderr!.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
  const lines = createInterface({ input: child.stdout! });
  lines.on("line", (line) => {
    if (line.includes('"result"')) {
      try {
        const r = JSON.parse(line) as { type?: string; result?: unknown; is_error?: boolean };
        if (r.type === "result" && !r.is_error && typeof r.result === "string") final = r.result;
      } catch {
        // not one of its JSON lines
      }
    }
    for (const out of parse(line)) {
      if (out.kind === "message" && onDoing) for (const c of out.toolCalls) onDoing({ step: doingWords(callDoing(c)) });
      if (out.kind === "delta" && out.channel === "reasoning" && onDoing) {
        const now = thoughtLine((mind = (mind + out.text).slice(-4000)));
        if (now && now !== thought) onDoing({ thought: (thought = now) });
      }
      if (out.kind === "message" && out.text) text = out.text;
      else if (out.kind === "delta" && out.channel === "text") {
        streamed += out.text;
        onText?.(out.text);
      }
      else if (out.kind === "note") note = out.text;
      else if (out.kind === "done") done = out;
    }
  });
  const killer = setTimeout(() => child.kill(), input.timeoutMs ?? 150_000);
  // Stopped: ended at once, and for good if it won't go.
  const stop = () => {
    child.kill();
    setTimeout(() => stillRunning(child) && child.kill("SIGKILL"), 3000).unref?.();
  };
  signal?.addEventListener("abort", stop, { once: true });
  const exit = await new Promise<{ code: number | null }>((resolve) => {
    child.on("close", (code) => resolve({ code }));
    child.on("error", (err) => {
      stderr += err.message;
      resolve({ code: -1 });
    });
  });
  clearTimeout(killer);
  signal?.removeEventListener("abort", stop);
  lines.close();
  if (signal?.aborted) throw new Error("Stopped.");

  const finished = done as { error?: string } | null;
  const answer = (partial ? final || streamed || text : text || final || streamed).trim();
  if (finished?.error || (!answer && (!finished || exit.code))) {
    throw new Error(adapter.explain(finished?.error || note || stderr.trim() || `${ENGINE_NAMES[input.tool]} exited with code ${exit.code}.`));
  }
  return { text: answer };
}
