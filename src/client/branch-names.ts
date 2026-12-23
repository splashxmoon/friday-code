/** One of the spare branches Friday keeps ready for new sessions ("friday/spare-2"): never a branch to offer anybody (audit CODE-16 A). */
export const spareBranch = (b: string): boolean => /^friday\/spare-/.test(b);

/**
 * A typed name as a branch git will take, the way GitHub makes one: "fix login bug" is fix-login-bug (2026-11-02: a name with
 * spaces started the session and stopped it straight away on git's "is not a valid branch name", with git's hints under it).
 * Spaces and what git refuses (~ ^ : ? * [ \, "..", "@{", a dot or slash at an end, ".lock") become hyphens or go.
 */
export function branchName(typed: string): string {
  return typed
    .trim()
    .replace(/[\s~^:?*[\\\x00-\x1f\x7f]+/g, "-")
    .replace(/\.{2,}|@\{/g, "-")
    .replace(/\/{2,}/g, "/")
    .split("/")
    .map((part) => part.replace(/^[.-]+/, "").replace(/\.lock$/i, "").replace(/[.-]+$/, ""))
    .filter(Boolean)
    .join("/")
    .replace(/-{2,}/g, "-");
}
