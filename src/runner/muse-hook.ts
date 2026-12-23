/**
 * Muse Code asked by its own Stop hook, as it is about to end its turn, whether Friday knows of something still to do: Claude Code's
 * (stop-hook.ts), given to Muse. The same question goes to the same place, and the same sentence comes back.
 *
 * - It takes the hook from its command line (`-c hooks.Stop=[…]`), for that one process. Nothing is written to the person's settings.
 * - That setting takes the place of the Stop hooks in the person's own settings.json (1.5.1), so theirs are read and given back ahead of
 *   Friday's in the same list. The project's and a company's come from elsewhere and run as they did. Where theirs can't be read, or
 *   hold anything but plain commands, Muse gets no hook of Friday's: better the old way than a hook of the person's lost. A web hook's
 *   headers, say, could hold a key, which has no place on a command line.
 * - The command is a script (hook-script.ts), which finds the lane's address and key in a file only this person can read.
 *
 * Nothing here is loaded from the runner's other files, which load this one.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { HOOK_S } from "./hook-script.js";

/** The Muse all of this was run against, message by message. An older one keeps the old way (keep-going.ts). */
export const MUSE_HOOK_FROM = "1.5.1";

/** The person's own settings, where Muse looks for them. */
export const museSettings = (env: NodeJS.ProcessEnv, home: string): string => path.join(env.XDG_CONFIG_HOME || path.join(env.HOME || home, ".config"), "muse", "settings.json");

const only = (v: unknown, keys: string[]): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).every((k) => keys.includes(k));
const plain = (group: unknown): boolean =>
  only(group, ["matcher", "hooks"]) && Array.isArray(group.hooks) && group.hooks.every((h: unknown) => only(h, ["type", "command", "timeout", "async", "statusMessage"]) && h.type === "command" && typeof h.command === "string");

/** The person's own Stop hooks: none is an empty list; null when they can't be read, or aren't all plain commands. */
export function ownStopHooks(file: string): unknown[] | null {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
  }
  try {
    const { hooks } = JSON.parse(text) as { hooks?: unknown };
    if (hooks === undefined) return [];
    if (!hooks || typeof hooks !== "object" || Array.isArray(hooks)) return null;
    const stop = (hooks as { Stop?: unknown }).Stop;
    if (stop === undefined) return [];
    return Array.isArray(stop) && stop.every(plain) ? stop : null;
  } catch {
    return null;
  }
}

/** How one turn's Muse is started with the hook, or undefined for one that goes without. `command` runs the script. */
export function museHook(command: string, settings: string): { args: string[]; env: Record<string, string> } | undefined {
  const own = ownStopHooks(settings);
  return own ? { args: ["-c", `hooks.Stop=${JSON.stringify([...own, { hooks: [{ type: "command", command, timeout: HOOK_S }] }])}`], env: {} } : undefined;
}
