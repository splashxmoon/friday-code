import { ENGINE_NAMES, type EngineTool } from "../types.js";
import type { TalkJob } from "../talk.js";
import { api } from "./api.js";
import { guessBranch, type QuickProject } from "./quick-guess.js";
import { titleFrom } from "./quick-send.js";
import { startSession } from "./start-session.js";
import { loadRecents, saveRecents, type Identity } from "./storage.js";
import type { Team } from "./Teammates.js";

/**
 * One of Talk to Friday's jobs started as the quick start box starts a task: a coding tool's in a new thread on a new branch of its
 * project, a crew mate's in a thread with the mate. Shared by the quick start box and a coding thread's box (its jobs for others).
 */
export type TalkStarted =
  | { kind: "mate"; sid: string; invite: string; lane: string; mateId: string; mateName: string; seq: number; title: string }
  | { kind: "tool"; sid: string; invite: string; title: string; where: string };

export async function startTalkJob(
  identity: Identity,
  job: TalkJob,
  c: { projects: QuickProject[]; project?: QuickProject; tools: EngineTool[]; toolNow: EngineTool | ""; mates: { id: string; name: string }[] },
): Promise<TalkStarted> {
  if (job.who.kind === "mate") {
    const m = c.mates.find((x) => x.name === job.who.name);
    if (!m) throw new Error(`${job.who.name} isn't one of your crew mates.`);
    const got = await api<Team & { room?: string }>(identity, "/api/teammates/rooms", { method: "POST", body: JSON.stringify({ thread: m.id, name: titleFrom(job.title || job.task, 48) }), headers: { "Content-Type": "application/json" } });
    const room = got.rooms?.find((x) => x.id === got.room);
    const lane = room?.lanes[m.id];
    if (!room || !lane) throw new Error(`Couldn't start a thread with ${m.name}.`);
    const sent = await api<{ seq: number }>(identity, `/api/sessions/${encodeURIComponent(room.sid)}/instruct?invite=${encodeURIComponent(room.invite)}`, { method: "POST", body: JSON.stringify({ text: job.task, lane }), headers: { "Content-Type": "application/json" } });
    return { kind: "mate", sid: room.sid, invite: room.invite, lane, mateId: m.id, mateName: m.name, seq: sent.seq, title: job.title };
  }
  const p = c.projects.find((x) => x.name.toLowerCase() === job.project.toLowerCase()) ?? c.project;
  const t = c.tools.find((x) => ENGINE_NAMES[x] === job.who.name) ?? c.toolNow;
  if (!p) throw new Error("Open a project in Friday first.");
  if (!t) throw new Error("Install a coding tool in Friday first.");
  const name = guessBranch(job.title || job.task);
  const aside = name ? { branch: name, base: p.branch || "HEAD" } : undefined;
  const st = await startSession(identity, { path: p.path, tool: t, text: job.task, worktree: true, title: job.title, ...(aside ? { aside } : {}) });
  saveRecents([{ sid: st.sid, title: st.title, invite: st.invite, role: "owner", openedAt: Date.now(), repos: [{ name: p.name, path: p.path, live: true, worktree: true, ...(aside ? { branch: aside.branch } : {}) }] }, ...loadRecents().filter((r) => r.sid !== st.sid)]);
  return { kind: "tool", sid: st.sid, invite: st.invite, title: st.title, where: [p.name, aside?.branch, ENGINE_NAMES[t]].filter(Boolean).join(" · ") };
}
