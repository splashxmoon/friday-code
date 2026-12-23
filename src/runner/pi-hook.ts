/**
 * Pi asked, as it is about to end its turn, whether Friday knows of something still to do: Claude Code's Stop hook (stop-hook.ts), given
 * to Pi. The same question goes to the same place, and the same sentence comes back.
 *
 * - Pi has no hooks in its settings, only extensions: this is a small one of Friday's, named as it starts (`-e`), beside the gate that
 *   asks before its tool calls (adapters.ts piGate) and the person's own extensions, which stay as they are.
 * - Asked at `turn_end`, which Pi waits for and which can carry the turn on with a message of the extension's. Pi puts no limit on that,
 *   so Friday's is the only one (keep-going.ts mayKeepGoing). A step with tool calls in it isn't an end, and one another extension
 *   carries on already isn't either.
 * - The lane's address and key are in a file only this person can read, named in the environment.
 *
 * Nothing here is loaded from the runner's other files, which load this one.
 */
import { STOP_FILE_VAR } from "./hook-script.js";

/**
 * The first Pi whose extensions can carry a turn on, and the first this was run against (and 1.11.0). It is published as
 * @earendil-works/pi-coding-agent; the @mariozechner one it was before ended at 0.73.1 and keeps the old way (keep-going.ts).
 */
export const PI_HOOK_FROM = "0.87.0";

/** The extension, the same for every lane. Any failure says nothing, and the turn ends. */
export const PI_STOP_SOURCE = `// Friday's Stop hook for Pi in a Friday session. Written by Friday's runner, loaded with -e for its own turns only; safe to delete.
import { readFileSync } from "node:fs";
export default function (pi) {
  pi.on("turn_end", async (event, ctx) => {
    if (event.outcome !== "completed" || event.toolResults.length || event.continue) return;
    try {
      const { url, headers } = JSON.parse(readFileSync(process.env.${STOP_FILE_VAR}, "utf8"));
      const content = Array.isArray(event.message?.content) ? event.message.content : [];
      const last = content.filter((c) => c?.type === "text").map((c) => c.text).join("");
      const r = await fetch(url, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ hook_event_name: "Stop", last_assistant_message: last }),
        signal: AbortSignal.any([AbortSignal.timeout(27000), ...(ctx.signal ? [ctx.signal] : [])]),
      });
      const said = JSON.parse((r.ok && (await r.text())) || "{}");
      if (said.decision !== "block" || !said.reason) return;
      return { entries: [...event.entries, { type: "custom_message", customType: "friday", content: said.reason, display: false }], continue: true };
    } catch {}
  });
}
`;

/** How one turn's Pi is started with the hook. `file` has the lane's address and key. */
export const piHook = (r: { extension: string; file: string }): { args: string[]; env: Record<string, string> } => ({ args: ["-e", r.extension], env: { [STOP_FILE_VAR]: r.file } });
