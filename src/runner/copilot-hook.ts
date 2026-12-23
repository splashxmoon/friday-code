/**
 * GitHub Copilot asked by its own Stop hook, as it is about to end its turn, whether Friday knows of something still to do: Claude Code's
 * (stop-hook.ts), given to Copilot. The same question goes to the same place, and the same sentence comes back.
 *
 * - It takes the hook from a plugin folder named as it starts (`--plugin-dir`), beside the person's own hooks and settings, which stay as
 *   they are. The folder is Friday's own and one for every lane, since Copilot keeps an empty folder in the person's ~/.copilot for each
 *   path it is given. So nothing in it is a lane's: what it runs, and the lane's file, are named in that one process's environment.
 * - A command, not one of its http hooks: those reach this computer only with a setting that lets a repo's own hooks do so too.
 * - Its event has neither its last words nor what it left running: both are read from what the lane streamed (adapters.ts `ending`).
 * - A Stop waits for the hook (1.0.129), so Friday answers its own at once (stop-hook.ts `drop`).
 *
 * Nothing here is loaded from the runner's other files, which load this one.
 */
import { HOOK_S, STOP_FILE_VAR } from "./hook-script.js";

/** The Copilot all of this was run against, message by message. An older one keeps the old way (keep-going.ts). */
export const COPILOT_HOOK_FROM = "1.0.129";

const NODE_VAR = "FRIDAY_STOP_NODE";
const SCRIPT_VAR = "FRIDAY_STOP_SCRIPT";

/**
 * The plugin folder's files, the same words for every lane and every computer. Copilot runs `bash` on a Mac and Linux and `powershell` on
 * Windows; both take a path from the environment whole, spaces and all. The desktop app's own program has to be told to be a Node, which
 * a Node takes no notice of. Named `Stop`, its event has Claude Code's names for things.
 */
export const COPILOT_PLUGIN: Record<string, string> = {
  "plugin.json": `${JSON.stringify({ name: "friday-stop", version: "1.0.0", description: "Asks Friday, as a turn is about to end, whether something is still to do.", hooks: "hooks.json" }, null, 2)}\n`,
  "hooks.json": `${JSON.stringify(
    {
      version: 1,
      hooks: {
        Stop: [
          {
            type: "command",
            bash: `ELECTRON_RUN_AS_NODE=1 "$${NODE_VAR}" "$${SCRIPT_VAR}"`,
            powershell: `$env:ELECTRON_RUN_AS_NODE = '1'; & $env:${NODE_VAR} $env:${SCRIPT_VAR}`,
            timeoutSec: HOOK_S,
          },
        ],
      },
    },
    null,
    2,
  )}\n`,
};

/** How one lane's Copilot is started with the hook. `file` has the lane's address and key (hook-script.ts). */
export const copilotHook = (r: { folder: string; node: string; script: string; file: string }): { args: string[]; env: Record<string, string> } => ({
  args: ["--plugin-dir", r.folder],
  env: { [NODE_VAR]: r.node, [SCRIPT_VAR]: r.script, [STOP_FILE_VAR]: r.file },
});
