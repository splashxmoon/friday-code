/**
 * Qwen Code asked by its own Stop hook, as it is about to end its turn, whether Friday knows of something still to do: Claude Code's
 * (stop-hook.ts), given to Qwen. The same question goes to the same place, and the same sentence comes back.
 *
 * - It takes the hook from a file of defaults named in its environment, which it puts together with the person's own settings: their
 *   hooks run beside it, and "all hooks off" or a list of addresses hooks may reach still holds. It is an http hook, as Claude Code's is,
 *   so no process is started and no shell is needed. The file has the lane's key and only this person can read it.
 * - That name takes the place of a company's own file of defaults. Where there is one, or somebody named one, Qwen gets no hook.
 * - What its agent runs in a shell inherits the name, so a `qwen` started there asks as well: the runner answers only for its own
 *   conversation (runner.ts onStopHook).
 *
 * Nothing here is loaded from the runner's other files, which load this one.
 */
import { lstatSync } from "node:fs";
import path from "node:path";

/** The first Qwen all of this was run against (and 0.31.0). An older one keeps the old way (keep-going.ts). */
export const QWEN_HOOK_FROM = "0.25.0";
const DEFAULTS_VAR = "QWEN_CODE_SYSTEM_DEFAULTS_PATH";

/**
 * The lane's file of defaults. Its number is Qwen's own for how its settings are written (4 in both): a file without it is written again
 * by Qwen as it starts, and 0.25.0 leaves it for everybody on the computer to read. A later number would have it written again, in a
 * folder that is still only this person's (friday-mcp.ts).
 */
export const qwenFile = (hooks: Record<string, unknown>): string => JSON.stringify({ $version: 4, hooks });

/** A company's own file of defaults, beside its settings, where Qwen looks for them. */
export function qwenDefaults(env: NodeJS.ProcessEnv, os: NodeJS.Platform = process.platform): string {
  const settings = env.QWEN_CODE_SYSTEM_SETTINGS_PATH || (os === "darwin" ? "/Library/Application Support/QwenCode/settings.json" : os === "win32" ? "C:\\ProgramData\\qwen-code\\settings.json" : "/etc/qwen-code/settings.json");
  const p = os === "win32" ? path.win32 : path.posix;
  return p.join(p.dirname(settings), "system-defaults.json");
}

const isThere = (file: string): boolean => {
  try {
    lstatSync(file);
    return true;
  } catch (e) {
    // Only "no such file" is none: one that can't be looked at may well be there.
    return !["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "");
  }
};

/** How Qwen is started with the hook, given what it would be started with otherwise; undefined for one that goes without. */
export function qwenHook(file: string, env: NodeJS.ProcessEnv, os?: NodeJS.Platform): { args: string[]; env: Record<string, string> } | undefined {
  return env[DEFAULTS_VAR] || isThere(qwenDefaults(env, os)) ? undefined : { args: [], env: { [DEFAULTS_VAR]: file } };
}
