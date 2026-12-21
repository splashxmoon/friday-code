import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { parseHearLine, type HearEvent } from "./hear-pick.js";

/**
 * One hearing by a helper (Talk to Friday): the Mac's friday-hear, Windows' hear.ps1, or a test's stand-in. The helper is told the
 * language and the words to expect on its first line in, says what it hears as JSON lines out, and ends on "stop" (its last words
 * then, as a final line). Run by the desktop shell (local/desktop-hear.ts) and, for tests only, by Friday's server (routes/talk.ts).
 */
export interface HearRun {
  /** Ends the hearing: the helper says its last words (final) and exits. */
  stop(): void;
  /** Ends it at once, nothing more said. */
  kill(): void;
}

/** The longest a hearing runs, whatever happens: a helper that never exits is ended. */
const MOST_MS = 10 * 60_000;

export function runHear(cmd: string, args: string[], input: { language: string; words: string[] }, onEvent: (e: HearEvent) => void, env?: NodeJS.ProcessEnv): HearRun {
  const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, ...(env ? { env } : {}) });
  let over = false;
  /** The helper said what went wrong itself: its exit code says nothing more. */
  let erred = false;
  let stderr = "";
  const finish = (e?: HearEvent) => {
    if (over) return;
    if (e) onEvent(e);
    over = true;
    clearTimeout(cap);
    onEvent({ type: "end" });
  };
  const cap = setTimeout(() => child.kill(), MOST_MS);
  child.stdin.on("error", () => {});
  child.stdin.write(`${JSON.stringify({ language: input.language, words: input.words })}\n`);
  child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (l) => {
    const e = parseHearLine(l);
    if (e?.type === "error") erred = true;
    if (e && !over) onEvent(e);
  });
  child.on("error", (err) => finish({ type: "error", code: "start", message: err.message }));
  child.on("close", (code) => {
    lines.close();
    finish(code && code !== 0 && !stopped && !erred ? { type: "error", code: "exit", message: stderr.trim().split(/\r?\n/).pop()?.slice(0, 300) || `It exited with code ${code}.` } : undefined);
  });
  let stopped = false;
  return {
    stop: () => {
      if (stopped || over) return;
      stopped = true;
      if (!child.stdin.writableEnded) child.stdin.end("stop\n");
      // A helper that doesn't end on its own after a few seconds is ended.
      setTimeout(() => !over && child.kill(), 4000).unref?.();
    },
    kill: () => {
      stopped = true;
      if (!over) child.kill();
    },
  };
}
