import type { Project, RecentSession } from "./storage.js";
import { isTeamSid } from "./Teammates.js";

/**
 * The threads of a session's project, exactly as the sidebar files them (the list it shows: App's recents, which leave out Code's
 * own chats, less the Crew's): its project's, else the unfiled ones in the same repo. Reading storage directly listed Code's
 * chats too, threads nobody sees in the sidebar (Arun, 2026-11-27: "it is showing extra threads that arent even there"). Kept for
 * the project's audit log when the project overview went (Arun, 2026-12-10).
 */
export function projectThreads(sid: string, recents: readonly RecentSession[], projects: readonly Project[]): { name: string; id?: string; threads: RecentSession[] } {
  const listed = recents.filter((r) => !isTeamSid(r.sid));
  const me = listed.find((r) => r.sid === sid);
  const filed = me?.projectId ? projects.find((p) => p.id === me.projectId) : undefined;
  const filedIds = new Set(projects.map((p) => p.id));
  const repo = me?.repos?.[0]?.name;
  const threads = filed ? listed.filter((r) => r.projectId === filed.id) : repo ? listed.filter((r) => !(r.projectId && filedIds.has(r.projectId)) && r.repos?.[0]?.name === repo) : me ? [me] : [];
  return { name: filed?.name ?? repo ?? me?.title ?? "This project", ...(filed ? { id: filed.id } : {}), threads: [...threads].sort((a, b) => b.openedAt - a.openedAt).slice(0, 40) };
}
