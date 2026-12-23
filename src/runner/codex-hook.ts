/**
 * Codex asked by its own Stop hook, as it is about to end its turn, whether Friday knows of something still to do: Claude Code's
 * (stop-hook.ts), given to Codex. The same question goes to the same place, and the same sentence comes back.
 *
 * - Codex runs commands as hooks and has no http ones, so a small script (hook-script.ts) passes its event to this runner and prints the
 *   answer. The lane's key is in a file only this person can read; the command line only names the file.
 * - The hook is a `-c` setting of the one process, so nothing is written to the person's Codex config. Codex skips a hook nobody has
 *   vouched for, so Friday vouches for this one: Codex is asked for its hash (hooks/list), and that hash alone goes back with the
 *   conversation (thread/start's `config`), for as long as it is open. Any other hook, the person's or a repo's, stays as trusted or
 *   as skipped as it was: Codex puts the two lists of vouched hooks together, one hook at a time.
 *
 * Nothing here is loaded from the runner's other files, which load this one.
 */
import { HOOK_S } from "./hook-script.js";

/** The Codex all of this was run against, message by message. An older one keeps the old way (keep-going.ts). */
export const CODEX_HOOK_FROM = "0.179.0";
/** How long Codex has to list its hooks: it takes about 2 ms, and one that says nothing goes on without this. */
export const HOOK_LIST_MS = 2000;
export interface HookRun {
  /** The Node that runs the script, and whether it is the desktop app's own program, which has to be told to be one. */
  node: string;
  asNode: boolean;
  script: string;
  /** The file with this lane's address and key. */
  file: string;
}

/**
 * The hook's command line, and on Windows the file it runs. Codex hands the line to whichever shell it found: PowerShell or cmd there,
 * which agree on no way to start a program whose path has a space, but both run `cmd /c call "a file"`. That file says the rest.
 */
export function hookCommand(r: HookRun, os: NodeJS.Platform = process.platform): { command: string; bat?: { file: string; text: string } } {
  if (os !== "win32") {
    const word = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    return { command: `${r.asNode ? "env ELECTRON_RUN_AS_NODE=1 " : ""}${word(r.node)} ${word(r.script)} ${word(r.file)}` };
  }
  const word = (s: string) => `"${s.replace(/%/g, "%%")}"`;
  const file = r.file.replace(/\.json$/, ".cmd");
  // The paths are written in UTF-8, which cmd reads a file as only once told.
  const lines = ["@echo off", "chcp 65001 >nul", ...(r.asNode ? ['set "ELECTRON_RUN_AS_NODE=1"'] : []), `${word(r.node)} ${word(r.script)} ${word(r.file)}`];
  return { command: `cmd /d /c call "${file}"`, bat: { file, text: `${lines.join("\r\n")}\r\n` } };
}

/** Codex's `-c` settings for the hook. JSON's string escapes are TOML's too. */
export const codexHookArgs = (command: string): string[] => ["-c", `hooks.Stop=[{hooks=[{type="command",command=${JSON.stringify(command)},timeout=${HOOK_S}}]}]`];

/**
 * What `thread/start`, `thread/resume` and `thread/fork` take as `config` to vouch for Friday's hook, from Codex's own list of the
 * hooks it has: the one given on the command line with exactly this command, by the hash Codex gave it. Null when it isn't there (its
 * hooks are off, or only a company's may run), isn't alone, or was turned off: then nothing is vouched for and it never runs.
 */
export function vouchFor(listed: unknown, command: string): Record<string, unknown> | null {
  const data = (listed as { data?: unknown } | null | undefined)?.data;
  const all = (Array.isArray(data) ? data : []).flatMap((d: { hooks?: unknown } | null) => (Array.isArray(d?.hooks) ? (d.hooks as Record<string, unknown>[]) : []));
  const ours = all.filter((h) => h?.source === "sessionFlags" && h.eventName === "stop" && h.handlerType === "command" && h.command === command);
  const h = ours[0];
  if (!h || ours.length > 1 || h.enabled === false || typeof h.key !== "string" || !h.key || typeof h.currentHash !== "string" || !h.currentHash) return null;
  return { "hooks.state": { [h.key]: { trusted_hash: h.currentHash } } };
}
