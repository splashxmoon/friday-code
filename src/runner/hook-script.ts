/**
 * What a coding tool that runs commands as hooks runs as it is about to end its turn: Codex (codex-hook.ts), GitHub Copilot
 * (copilot-hook.ts) and Muse Code (muse-hook.ts). Such a tool can't ask this runner itself, so this small script passes its event on and prints the answer.
 *
 * The lane's address and key are in a file only this person can read, named on the command line or in the environment: the key itself
 * is in neither, where a process list or the agent's own shell would show it.
 *
 * Nothing here is loaded from the runner's other files, which load this one.
 */

/** Where the script finds the lane's file when its command line doesn't name it. */
export const STOP_FILE_VAR = "FRIDAY_STOP_FILE";
/** What a tool waits for the script, in seconds; the script gives up a little before, and the runner before that (stop-hook.ts). */
export const HOOK_S = 30;

/** The script: the event from stdin to this runner, its answer to stdout. Any failure says nothing, and the turn ends. */
export const STOP_SHIM = `// Friday's Stop hook for a coding tool in a Friday session. Written by Friday's runner; safe to delete.
import http from "node:http";
import { readFileSync } from "node:fs";
const over = () => process.exit(0);
setTimeout(over, 27000).unref();
process.on("uncaughtException", over);
const parts = [];
process.stdin.on("error", over);
process.stdin.on("data", (d) => parts.push(d));
process.stdin.on("end", () => {
  const { url, headers } = JSON.parse(readFileSync(process.argv[2] || process.env.${STOP_FILE_VAR}, "utf8"));
  const body = Buffer.concat(parts);
  const req = http.request(url, { method: "POST", agent: false, headers: { ...headers, "content-type": "application/json", "content-length": body.length } }, (res) => {
    let said = "";
    res.setEncoding("utf8");
    res.on("data", (d) => (said += d));
    res.on("error", over);
    // Letters a Windows shell would write in its own code page go as JSON's escapes.
    res.on("end", () => (res.statusCode === 200 && said ? process.stdout.write(said.replace(/[^\\x00-\\x7e]/g, (c) => "\\\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")), over) : over()));
  });
  req.on("error", over);
  req.end(body);
});
`;
