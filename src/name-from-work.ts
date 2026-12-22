/**
 * A thread named for what its work turned out to be (Arun, 2026-12-20: "be able to rename branches and stuff and making it fully
 * agentic and dynamic"): after its first finished turn, one small call on the thread's own coding tool's fast model reads what was
 * asked, what the agent said and which files it changed, and gives a short title. The thread takes it, and its branch follows while
 * it still has Friday's name and isn't pushed (core.branchFollows). Only a thread still called by the first line of its first message
 * is named: one the person or an agent named stays as it is.
 */

export const NAME_SYSTEM =
  "You name a coding task for a sidebar. Reply with the name only: 3 to 7 words, sentence case, no quotes, no trailing period, no emoji. Say what the work does, starting with a verb (Fix, Add, Move, Speed up). Keep file names, flags and product names as written.";

/** What the call is given: the person's ask, the end of what the agent said, and up to 15 changed files. */
export function nameAsk(p: { ask: string; said: string; files: string[] }): { system: string; prompt: string } {
  const said = p.said.trim().slice(-1500);
  const files = p.files.slice(0, 15);
  return {
    system: NAME_SYSTEM,
    prompt: `The person asked:\n${p.ask.trim().slice(0, 1500)}\n\n${said ? `The agent finished with:\n${said}\n\n` : ""}${files.length ? `Files it changed:\n${files.join("\n")}\n\n` : ""}The name:`,
  };
}

/** The model's answer as a title: its first line, plain, 60 characters at most, or "" when it isn't a usable name. */
export function nameFrom(text: string): string {
  const line = (text.split("\n").find((l) => l.trim()) ?? "")
    .replace(/^\s*(?:name|title)\s*:\s*/i, "")
    .replace(/[`*_#>"“”]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!]+$/, "");
  if (!/[\p{L}\p{N}]/u.test(line)) return "";
  const words = line.split(" ");
  if (words.length < 2 || words.length > 12) return "";
  if (line.length <= 60) return line[0]!.toUpperCase() + line.slice(1);
  const cut = line.slice(0, 60);
  const at = cut.lastIndexOf(" ");
  return (at > 30 ? cut.slice(0, at) : cut).replace(/[,.;:-]+$/, "");
}

/**
 * A thread called by the issue it is about ("ENG-1: Checkout total off by a cent", "#63 Long chips"), from Linear, a ticket or an
 * agent: that name is how its person finds it, so it is never swapped for one of Friday's. It was, once its first turn ended, and
 * the number went (public CI's Linear walk, 2026-12-21).
 */
export const namesIssue = (title: string): boolean => /^(?:[A-Z][A-Z0-9]{0,9}-\d+|#\d+)(?![\w-])/.test(title.trim());
