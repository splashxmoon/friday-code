/**
 * The folder Home's box starts on (Arun, 2026-12-09: "I need this product to be so easy to use and navigate"; the audit's fix 3): the
 * project worked in last, rather than a new folder of its own, once there is one. A folder Friday made for one task (~/Friday/Projects,
 * runner/local-api.ts projectFolder) or a crew mate's own (~/Friday/teammates) is not somebody's project, so it is never the default.
 * Pure: Code.tsx asks the computer which of these is still a folder, in this order.
 */
const MADE_BY_FRIDAY = /[\\/]Friday[\\/](Projects|teammates)[\\/]/;

export const madeByFriday = (p: string): boolean => MADE_BY_FRIDAY.test(p);

/** Where to look, newest first: the recent projects' folders, Friday's own left out, at most `max`. */
export function homeFolderCandidates(recent: readonly { path: string }[], max = 3): string[] {
  const out: string[] = [];
  for (const { path } of recent) {
    if (!path || madeByFriday(path) || out.includes(path)) continue;
    out.push(path);
    if (out.length >= max) break;
  }
  return out;
}

/** Kept off by the e2e specs written before the default came, which each pick their folder by its picker (e2e/local.ts). */
export const PICK_LAST_KEY = "friday.home.pickLast";
export function pickLastOn(): boolean {
  try {
    return localStorage.getItem(PICK_LAST_KEY) !== "off";
  } catch {
    return true;
  }
}

/**
 * Whether a new thread in this folder should work in a copy of it: another thread is at work in the folder itself (not in a copy of
 * its own), and moving the folder's branch would pull the ground from under it (the audit's fix 7: Home's box is the one new-thread
 * screen now, and the old popover started such a thread in a worktree).
 */
export function busyInFolder(folder: string, sessions: readonly { sid: string; title?: string; repos?: { path?: string; worktree?: boolean }[] }[], working: (sid: string) => boolean): string[] {
  // Windows' drive paths are one folder whatever their case; elsewhere case counts.
  const norm = (p: string) => ((s) => (/^[a-zA-Z]:\//.test(s) ? s.toLowerCase() : s))(p.replace(/[\\/]+$/, "").replace(/\\/g, "/"));
  const at = norm(folder);
  return sessions.filter((r) => working(r.sid) && r.repos?.[0]?.path && !r.repos[0].worktree && norm(r.repos[0].path) === at).map((r) => r.title || "A thread");
}
