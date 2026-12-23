import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import path from "node:path";

/**
 * What happens in a coding tool's own terminal, read from the record the tool itself keeps (Arun, 2026-12-22: the coding chat "with
 * the use of terminal.... i think that would be more reliable"). Claude Code writes every message, step and result to its transcript
 * as it happens, in its terminal and in Friday's stream alike, in the same file; Friday reads the lines added since the terminal
 * opened and shows them in the chat as ordinary turns. Nothing is read off the screen.
 *
 * Checked against Claude Code 2.1.353, 2026-12-22: a turn's lines carry one `promptId`, a finished turn ends with
 * `system/turn_duration`, and one stopped with Esc (which runs no Stop hook) with "[Request interrupted by user]".
 */

export type RecordItem =
  /** The person's message: a turn begins. `key`: the tool's own id for it, so a turn is shown once however often its line is read. */
  | { kind: "prompt"; key: string; text: string }
  /** A slash command. One of the tool's own screens (/model) or the start of a turn (/review): what follows says which. */
  | { kind: "command"; key: string; text: string }
  /** The agent's words, a step, or a step's result: for the parser the chat reads a turn with. */
  | { kind: "say" }
  | { kind: "ended" }
  | { kind: "stopped" }
  | { kind: "failed"; error: string }
  | { kind: "skip" };

const SKIP: RecordItem = { kind: "skip" };
/** Shown in the terminal only, or said to the agent by the tool itself: never a person's message. */
const TERMINAL_ONLY = /^<(local-command-|bash-|task-notification|system-reminder|user-memory-input)/;

const tag = (text: string, name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim() ?? "";

/** One line of Claude Code's transcript, as what it means for the thread. */
export function claudeLine(line: string): RecordItem {
  let m: Record<string, any>;
  try {
    m = JSON.parse(line);
  } catch {
    return SKIP;
  }
  // A subagent's own talk: the thread shows what it came back with.
  if (!m || m.isSidechain) return SKIP;
  if (m.type === "system") return m.subtype === "turn_duration" ? { kind: "ended" } : SKIP;
  const content = m.message?.content;
  const blocks: any[] = Array.isArray(content) ? content : typeof content === "string" ? [{ type: "text", text: content }] : [];
  const text = blocks.flatMap((b) => (b?.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("\n").trim();
  if (m.type === "assistant") return m.isApiErrorMessage ? { kind: "failed", error: text || "The model's server gave an error." } : { kind: "say" };
  if (m.type !== "user") return SKIP;
  if (blocks.some((b) => b?.type === "tool_result")) return { kind: "say" };
  if (m.isMeta || m.isCompactSummary || !text) return SKIP;
  if (/^\[Request interrupted by user/.test(text)) return { kind: "stopped" };
  const key = typeof m.promptId === "string" ? m.promptId : typeof m.uuid === "string" ? m.uuid : "";
  if (/^<command-(name|message)>/.test(text)) return { kind: "command", key, text: [tag(text, "command-name"), tag(text, "command-args")].filter(Boolean).join(" ") };
  return TERMINAL_ONLY.test(text) ? SKIP : { kind: "prompt", key, text };
}

/** The file Claude Code keeps a conversation in, under its own folder (~/.claude, or an account's), by its name alone; null for none yet. */
export function claudeRecord(home: string, id: string): string | null {
  if (!/^[\w-]{1,100}$/.test(id)) return null;
  const root = path.join(home, "projects");
  try {
    for (const d of readdirSync(root)) {
      const file = path.join(root, d, `${id}.jsonl`);
      if (existsSync(file)) return file;
    }
  } catch {
    // No conversations here yet.
  }
  return null;
}

const STEP = 4 * 1024 * 1024;

/** A file read on from a place in it, whole lines at a time. `at` is always the start of a line: where to read on from later. */
export class Tail {
  constructor(
    readonly file: string,
    public at: number,
  ) {}

  /** The lines finished since the last read, each with where it ends in the file. A file not there yet has none. */
  read(): { text: string; end: number }[] {
    let fd: number;
    try {
      fd = openSync(this.file, "r");
    } catch {
      return [];
    }
    try {
      const size = fstatSync(fd).size;
      if (size <= this.at) return [];
      const parts: Buffer[] = [];
      for (let pos = this.at; pos < size; ) {
        const b = Buffer.alloc(Math.min(STEP, size - pos));
        const n = readSync(fd, b, 0, b.length, pos);
        if (!n) break;
        parts.push(b.subarray(0, n));
        pos += n;
      }
      const all = Buffer.concat(parts);
      const out: { text: string; end: number }[] = [];
      let from = 0;
      for (let nl = all.indexOf(0x0a); nl >= 0; nl = all.indexOf(0x0a, from)) {
        const text = all.toString("utf8", from, nl).trimEnd();
        from = nl + 1;
        if (text) out.push({ text, end: this.at + from });
      }
      this.at += from;
      return out;
    } finally {
      closeSync(fd);
    }
  }
}
