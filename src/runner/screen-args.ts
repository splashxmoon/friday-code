import { ADAPTERS, type TurnSpec } from "./adapters.js";

/**
 * How a coding tool is started in its own terminal: exactly as Friday starts it for a turn in the chat (same model, effort, mode,
 * folders, standing note, Friday's tools and Connections), less what only makes sense for a program reading its output. Taken from
 * the adapter's own arguments rather than written again here, so the two can't drift apart.
 *
 * Claude Code only. Codex and Cursor both carried a conversation to their terminal and back when tried (2026-12-22), but neither
 * tells Friday when it waits on the person, so a thread could read as working while its tool sat on a question.
 */
export const hasScreen = (tool: string | undefined): boolean => tool === "claude";

/** The stream's own flags: alone, and with a value. `--settings` too: the terminal's own (below) take its place and hold what it held. */
const ALONE = new Set(["-p", "--print", "--verbose", "--include-partial-messages", "--replay-user-messages"]);
const VALUED = new Set(["--output-format", "--input-format", "--permission-prompt-tool", "--thinking-display", "--settings"]);

export function screenArgs(spec: TurnSpec, o: { settingsFile: string; /** The id for a conversation not begun yet. */ fresh: string }): string[] {
  const all = ADAPTERS.claude.args(spec);
  const out: string[] = [];
  for (let i = 0; i < all.length; i++) {
    if (ALONE.has(all[i]!)) continue;
    if (VALUED.has(all[i]!)) i++;
    else out.push(all[i]!);
  }
  return [...out, "--settings", o.settingsFile, ...(spec.resumeId ? [] : ["--session-id", o.fresh])];
}

/**
 * What runs its hooks, as the start of a command line: a real Node, or the desktop app's own program told to be one, which a hook's
 * line can say everywhere but Windows. Null where neither can: its terminal isn't offered, since Friday couldn't tell its state.
 */
export const screenNode = (node: string, app: string, electron: boolean, os: NodeJS.Platform = process.platform): string | null =>
  electron && node === app ? (os === "win32" ? null : `ELECTRON_RUN_AS_NODE=1 ${word(node)}`) : word(node);

/** A word to the shell a hook runs in: double-quoted, which bash, zsh and cmd all read as one word. */
const word = (s: string) => JSON.stringify(s);

/** The events the terminal's Claude Code tells Friday of, and how long each may take, in seconds. */
const EVENTS: [event: string, timeout: number][] = [
  // Which conversation it is in: /clear and /resume move to another.
  ["SessionStart", 5],
  ["UserPromptSubmit", 5],
  // A question for the person. It waits here as long as they take: its own dialog is on screen meanwhile, and whichever is answered
  // first, there or in Friday, settles both.
  ["PermissionRequest", 86_400],
  ["Stop", 5],
];

/**
 * The settings file it is started with: Friday's hooks, given to this process alone and merged by Claude Code with the person's own
 * (their files are never written). `guard`: the lane's write guard (tool-hooks.ts guardSettings), when it has one. Its list of
 * background agents is off: "← for agents" there hands the conversation to a second process.
 */
export function screenSettings(t: { /** screenNode. */ node: string; script: string; urlFile: string }, guard?: string | null): string {
  const hooks: Record<string, unknown[]> = guard ? { ...(JSON.parse(guard) as { hooks: Record<string, unknown[]> }).hooks } : {};
  for (const [event, timeout] of EVENTS) hooks[event] = [...(hooks[event] ?? []), { hooks: [{ type: "command", command: `${t.node} ${word(t.script)} ${word(t.urlFile)}`, timeout }] }];
  return JSON.stringify({ disableAgentView: true, hooks });
}
