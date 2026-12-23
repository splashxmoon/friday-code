/**
 * The write guard's hook (spec 32, leftover b): Claude Code asks this runner before a write, where there is something to guard. What
 * its own terminal is started with, and the hooks that say how it is there, are screen-args.ts.
 */

/** A word to the shell a hook runs in: double-quoted, which bash, zsh and cmd all read as one word. */
const word = (s: string) => JSON.stringify(s);

/**
 * The Node for hooks: a real `node`, never the desktop app's own binary, which runs a script as Node only with ELECTRON_RUN_AS_NODE
 * set, and a hook's command line can't set that on Windows. Without one there is no guard.
 */
export const hookNode = (node: string, appBinary: string, electron: boolean): string | null => (electron && node === appBinary ? null : node);

/**
 * Whether a lane gets the write guard: Claude Code, not in a sandbox, and either working in a worktree shared with other linked
 * threads or with its dependencies a link to the person's own folder. A linked thread in a worktree of its own gets none: what its
 * group holds or owns is a warning, never a refused write.
 */
export function guardWanted(o: { tool?: string; sandbox?: unknown; share?: boolean }, deps?: string): boolean {
  if (o.tool !== "claude" || o.sandbox) return false;
  return !!o.share || deps === "link";
}

/**
 * Claude Code's `--settings` for a turn in a Friday stream (spec 32): a PreToolUse hook on writes and commands that waits for the
 * runner's answer (friday-mcp.ts GUARD_SHIM). Only given where there is something to guard: a worktree shared with other linked
 * threads (file claims), or one whose dependencies are a link to the person's own folder.
 */
export function guardSettings(t: { node: string; script: string; urlFile: string }): string {
  return JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Edit|Write|MultiEdit|NotebookEdit|Bash", hooks: [{ type: "command", command: `${word(t.node)} ${word(t.script)} ${word(t.urlFile)}`, timeout: 5 }] }] } });
}

/**
 * The guard's answer to a PreToolUse event: deny a write to a file another thread sharing this worktree has changed and not committed. `holder` names that thread, or null. The
 * reason is what the tool reads, so it says what to do instead.
 */
export function guardAnswer(holder: string | null, file: string): Record<string, unknown> | null {
  if (!holder) return null;
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `"${holder}" is working on ${file}, so this write was stopped. Ask that thread (ask_session) or leave the file to it.` } };
}

/** The file a write's PreToolUse event is about, or null for anything else. */
export function guardedPath(e: Record<string, unknown>): string | null {
  const name = typeof e.tool_name === "string" ? e.tool_name : "";
  if (!/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return null;
  const input = (e.tool_input && typeof e.tool_input === "object" ? e.tool_input : {}) as Record<string, unknown>;
  const p = [input.file_path, input.notebook_path, input.path].find((x): x is string => typeof x === "string" && !!x);
  return p ?? null;
}
