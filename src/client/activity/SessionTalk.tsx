import { useState } from "react";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool } from "../../types.js";
import { talkWords, type TalkJob, type TalkThread, type TalkWhere } from "../../talk.js";
import { EngineMark } from "../BrandMarks.js";
import { useMachine } from "../local.js";
import { quickProjects, type QuickProject } from "../quick-guess.js";
import { Talk } from "../Talk.js";
import { startTalkJob } from "../talk-start.js";
import { Face, refreshTeam, useTeam } from "../Teammates.js";
import { Icon } from "../icons.js";
import { ContextMenu, type MenuItem } from "../ui.js";
import { loadRecentFolders, loadRecents, saveRecents, type Identity } from "../storage.js";
import { voicePrefs } from "../voice-prefs.js";
import type { Send } from "../useSession.js";
import { folderName } from "../Workspace.js";
import "../quick-start.css";

/**
 * Talk to Friday in a coding thread's message box (Arun, 2026-12-20: "waveform button add this into the coding sessions...... input
 * chat"): the same talk view as the quick start box, in place of the box. It knows the thread it is in (talk.ts TalkThread): jobs
 * stay with the agent here unless you name another coding tool or a crew mate, and the end button sends this thread's jobs to its
 * agent as one message, the way a typed message goes (onSend), and starts the others each as their own thread.
 */
export function SessionTalk(p: {
  identity: Identity;
  thread: TalkThread;
  /** The agent here's coding tool, when it is one ("" for Friday's own agent). */
  tool: EngineTool | "";
  /** The folder the agent here works in. */
  path?: string;
  onEnd: () => void;
  onSend: (text: string) => Promise<string | null>;
  notify: (m: string) => void;
  /**
   * This thread's own commands (useSession's send), when it can open linked threads (spec 31: a coding thread that isn't one
   * itself): a new thread for this project then opens as a linked thread of this one, filed under it.
   */
  link?: { sid: string; send: Send } | undefined;
}) {
  const { state: machine } = useMachine(p.identity);
  const team = useTeam(p.identity);
  const mates = team?.teammates ?? [];
  const tools = ENGINE_TOOLS.filter((t) => machine.tools.some((x) => x.tool === t && x.path));
  // This thread's project first, then the ones the quick start box offers.
  const here: QuickProject | undefined = p.path && p.thread.project ? { name: p.thread.project, path: p.path, ...(p.thread.branch ? { branch: p.thread.branch } : {}) } : undefined;
  const [projects] = useState<QuickProject[]>(() => {
    const all = quickProjects(loadRecents(), loadRecentFolders(), folderName);
    return here ? [here, ...all.filter((x) => x.path !== here.path)] : all;
  });
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: () => MenuItem[] } | null>(null);

  // Who takes a job: the agent here, another coding tool (a thread of its own), or a crew mate. The app's own menu.
  const pickWho = (el: HTMLElement, job: TalkJob, set: (who: TalkJob["who"]) => void, move?: (where: TalkWhere) => void) => {
    const r = el.getBoundingClientRect();
    const isTool = (name: string) => job.who.kind === "tool" && job.who.name === name;
    setMenu({
      at: { x: r.right, y: r.bottom + 4 },
      items: () => [
        // Where it goes: sent to the agent here, or a thread of its own beside this one.
        ...(move
          ? [
              { heading: "Where" },
              { label: "In this thread", sub: `Sent to ${p.thread.tool} here`, mark: <Icon name="message" size={14} />, checked: job.where === "here", onSelect: () => move("here") },
              { label: "As a new thread", sub: "Runs beside this one", mark: <Icon name="gitFork" size={14} />, checked: job.where !== "here", onSelect: () => move("new") },
            ]
          : []),
        { heading: "Who takes it" },
        ...tools.map((t) => ({ label: ENGINE_NAMES[t], ...(ENGINE_NAMES[t] === p.thread.tool ? { sub: "The agent here" } : {}), mark: <EngineMark tool={t} size={14} />, checked: isTool(ENGINE_NAMES[t]), onSelect: () => set({ kind: "tool", name: ENGINE_NAMES[t] }) })),
        ...(mates.length ? [{ heading: "Crew mates" }] : []),
        ...mates.map((m) => ({ label: m.name, ...(m.role ? { sub: m.role.split("\n")[0]!.slice(0, 90) } : {}), mark: <Face seed={m.look ?? m.name} size={16} />, checked: job.who.kind === "mate" && job.who.name === m.name, onSelect: () => set({ kind: "mate", name: m.name }) })),
      ],
    });
  };

  // One job for others: a coding tool's work on this thread's project opens as a linked thread of this one (spec 31), in its own
  // copy of the code and filed under it; anything else (another project, a crew mate, a thread that can't link) starts the way the
  // quick start box starts it. A link that is refused falls back to that too.
  const startOne = async (job: TalkJob): Promise<string> => {
    const t = job.who.kind === "tool" ? tools.find((x) => ENGINE_NAMES[x] === job.who.name) : undefined;
    const same = !job.project || !p.thread.project || job.project.toLowerCase() === p.thread.project.toLowerCase();
    if (p.link && t && same) {
      const r = await p.link.send({ type: "group.act", action: "link", tool: t, task: job.task, title: job.title }).catch(() => null);
      if (r?.ok && r.sid) {
        const mine = loadRecents().find((x) => x.sid === p.link!.sid);
        saveRecents([{ sid: r.sid, title: job.title, invite: r.invite ?? "", role: "owner", openedAt: Date.now(), openedFrom: p.link.sid, parent: p.link.sid, ...(mine?.projectId ? { projectId: mine.projectId } : {}), ...(mine?.repos ? { repos: mine.repos } : {}) }, ...loadRecents().filter((x) => x.sid !== r.sid)]);
        return job.title;
      }
    }
    const got = await startTalkJob(p.identity, job, { projects, ...(here ? { project: here } : {}), tools, toolNow: p.tool, mates });
    return got.kind === "mate" ? `${got.mateName}: ${job.title}` : got.title;
  };

  // The jobs for others, all started at once so they run in parallel; each that went is off the talk's list; said in one line.
  const startOthers = async (jobs: TalkJob[], went?: (job: TalkJob) => void): Promise<string | null> => {
    const got = await Promise.all(jobs.map((job) => startOne(job).then((title) => (went?.(job), { title }), (e: Error) => ({ job, why: e.message || "That didn't start." }))));
    const started = got.flatMap((g) => ("title" in g ? [g.title] : []));
    const failed = got.flatMap((g) => ("why" in g ? [g] : []));
    void refreshTeam(p.identity);
    if (started.length) p.notify(started.length === 1 ? `Started ${started[0]}.` : `Started ${started.length} threads: ${started.join(", ")}.`);
    if (!failed.length) return null;
    const first = failed[0]!;
    return `${started.length ? `Started ${started.length} of ${jobs.length}. ` : ""}${first.job.title}: ${first.why}`;
  };

  return (
    <div className="qs tk-session" role="dialog" aria-label="Talk to Friday">
      <Talk
        projects={projects}
        project={p.thread.project ?? ""}
        tools={tools}
        toolNow={p.tool}
        mates={mates}
        {...(team?.lead ? { lead: team.lead } : {})}
        sessions={[]}
        words={talkWords({ projects: projects.map((x) => x.name), ...(p.thread.branch ? { branch: p.thread.branch } : {}), mates: mates.map((m) => m.name), tools: tools.map((t) => ENGINE_NAMES[t]), own: voicePrefs().talkWords })}
        thread={p.thread}
        onEnd={() => (setMenu(null), p.onEnd())}
        onSend={p.onSend}
        onStart={startOthers}
        pickWho={pickWho}
      />
      {menu && <ContextMenu at={menu.at} end width={240} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
