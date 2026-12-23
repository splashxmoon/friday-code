import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { AgentView } from "../agents.js";
import type { CliSession } from "../runner/imports.js";
import type { FolderInfo } from "../runner/workspace.js";
import { EFFORT_LEVELS, ENGINE_EFFORT_INFO, ENGINE_NAMES, ENGINE_TOOLS, type Attachment, type EngineEffort, type EngineMode, type EngineTool, modeRefusal } from "../types.js";
import { api } from "./api.js";
import { titleFrom } from "./quick-send.js";
// The project suggestion and Parked load after the first screen (test/client-bundle.test.ts budget).
const ProjectHintBox = lazy(() => import("./ProjectHint.js"));
const ParkedRows = lazy(() => import("./Parked.js").then((m) => ({ default: m.ParkedRows })));
const rememberStart = (text: string, project: string | null | undefined) => void import("./ProjectHint.js").then((m) => m.rememberStart(text, project));
import { AttachButton, AttachedRow, DropOverlay, attach, droppedFiles, pasteAttach, uploadAll, useFileDragging, type Attached } from "./Attach.js";
import { Icon, type IconName } from "./icons.js";
import { rememberAsk, walkAsks } from "./askHistory.js";
import { NoMachine, connectThisComputer, hostApi, pickMachine, pickedMachine, useMachine } from "./local.js";
import { AddComputerDialog } from "./Computers.js";
import { keepWorkIn, keptWorkIn, workInParams, type WorkIn } from "./work-in.js";
import { HeroTitle } from "./HeroTitle.js";
import { HeroMascot, heroFor } from "./HeroMascot.js";
import "./home.css";
import { MachineBadge } from "./MachineBadge.js";
import type { Identity, RecentSession } from "./storage.js";
import { homeFolderCandidates, pickLastOn } from "./home-folder.js";
import { cardSeenAt, phoneCardRetired } from "./phone-app.js";
import { defaultModelOf, startModel } from "./default-models.js";
import { recentProjects } from "./projects-api.js";
import { InBand, MenuButton, useDismiss } from "./ui.js";
import { preferredAccount, useAccountChoice } from "./Accounts.js";
import { useReadyAhead } from "./ready-ahead.js";
import { EngineMark } from "./BrandMarks.js";
import { savedCommands, useSavedCommands, useShortcuts } from "./Shortcuts.js";
import { AgentModelPicker } from "./AgentModelPicker.js";
import { keptMode, MODE_BLURB, MODE_ICON, MODE_KEY, MODE_NAME } from "./StartControls.js";
import { canRoute, saveSmartRouting, smartRoutingOn, useRouteHint } from "./RouteWhy.js";
import type { Plan } from "../plan-types.js";
import { isLocal, ownModel, planLimits } from "./edition.js";
import { repoKey } from "../placement.js";
import { Today } from "./Today.js";
import { AlsoWorksIn, FolderCard, folderName, useResumeLink, type Picked } from "./Workspace.js";
import { branchName } from "./branch-names.js";
import { startParams, staysBehind } from "./start-choice.js";
import { StartPills, useStart } from "./start-pills.js";
import type { ResumeLink } from "./resume-link.js";
import { issueBranch, parseIssueUrl, parsePrLink, withIssue, withPr, type Issue, type Pr } from "../github-issue.js";
import { isTeamSid } from "./Teammates.js";
import { CircleDotIcon, GitPullRequestIcon } from "lucide-react";
// The brief loads after the first screen (test/client-bundle.test.ts budget, 2026-11-28); "/brief" only sends the event its
// host listens for (DailyBrief.tsx openBrief).
const DailyBriefCard = lazy(() => import("./DailyBrief.js").then((m) => ({ default: m.DailyBriefCard })));
const openBrief = () => dispatchEvent(new CustomEvent("friday:brief", { detail: {} }));
import { markOwnFolder } from "./gs-marks.js";
import { takePendingModel } from "./localModelStore.js";
import { useVoice, VoiceBar, VoiceButton, VoiceLive } from "./VoiceMic.js";

// The checklist waits for the first screen to be up: it kept the local first load over its 448 KB budget (client-bundle.test.ts).
// Goals draws nothing until there are goals, so it waits too.
const GoalsCard = lazy(() => import("./Goals.js").then((m) => ({ default: m.GoalsCard })));
// The sandbox's panel (Arun, 2026-11-30): only once Sandbox is on.
const SandboxPanel = lazy(() => import("./SandboxPanel.js"));
// The Work in picker (spec 32, work-in-picker.tsx): its menu loads after the first screen.
const RunsOnLine = lazy(() => import("./work-in-picker.js").then((m) => ({ default: m.RunsOnLine })));
const GettingStarted = lazy(() => import("./GettingStarted.js").then((m) => ({ default: m.GettingStarted })));
// The iPhone card and its code-drawing, after the box (client-bundle.test.ts: no qrcode-generator in the first load).
const PhoneAppCard = lazy(() => import("./PhoneAppCard.js").then((m) => ({ default: m.PhoneAppCard })));

// The message box is this page's state, so every keystroke draws the page again. These take nothing that changes as you type,
// so they are left as they were. The template shelf is not among them: it is given what is in the box.
const Badge = memo(MachineBadge);
const TodayCard = memo(Today);
// What's on my plate (spec 26 item 2): quiet rows under the box. After the first screen (client-bundle.test.ts budget).
const StatsButton = lazy(() => import("./AllUsageCard.js").then((m) => ({ default: m.StatsButton })));
const Plate = lazy(() => import("./Plate.js").then((m) => ({ default: m.Plate })));

/** The repo a prompt link names, when it does. */
const linkRepoOf = (preset?: { repo?: string } | null) => preset?.repo ?? "";

/** What was being typed here, kept for this tab, so going to a session and back doesn't lose a half-written task. */
const DRAFT = "mpa.draft.home";
/** Home's last tool, model and effort (start-9), on this computer. */
const PICK_KEY = "mpa.homePick";
type HomePick = { engine?: EngineTool; model?: string; effort?: EngineEffort | null };
function homePick(): HomePick {
  try {
    return (JSON.parse(localStorage.getItem(PICK_KEY) ?? "{}") as HomePick) ?? {};
  } catch {
    return {};
  }
}
function keepHomePick(p: HomePick): void {
  try {
    localStorage.setItem(PICK_KEY, JSON.stringify(p));
  } catch {
    /* a preference */
  }
}
/** owner/repo of a GitHub remote, lowercased, to tell whether a folder is the repository a link names. */
const originSlug = (remote?: string): string => {
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(remote ?? "");
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : "";
};

/**
 * Starting a coding run.
 *
 * The same composer as Work, because it is the same act: say what you want and
 * the room can watch, redirect and take over. Everything underneath is shared —
 * the ordered log, one driver at a time, redirects at step boundaries, lanes.
 * What differs is the deliverable: a repository and a diff, not a document.
 *
 * Two choices sit in the composer itself: who does the work (Friday Code, or
 * your own Claude Code / Codex / Cursor) and which code it works on. Everything
 * else has a sensible default, so the fast path is: type, press Enter.
 */
/**
 * Openings, and a different four each time.
 *
 * There were four, fixed, and they were the four anybody would guess: find a
 * bug, add a feature, review, write tests. Fixed means they stop being read
 * after the second session — the eye files them as furniture — and four means
 * the only jobs on offer are the ones you would have thought of unprompted.
 *
 * So there are sixteen and you get four, drawn fresh on every visit to this
 * screen. The point is not novelty; it is that some of these are jobs people
 * do not think to ask an agent for, and a rotating shelf is how they find out.
 * Every one ends mid-sentence, because the prompt is a beginning and the
 * cursor should land where you carry on.
 */
const STARTERS = [
  { icon: "search" as const, label: "Find a bug", detail: "Traces the cause and shows the fix before it touches a file.", prompt: "Find the cause of this bug, then show me the fix before changing anything: " },
  { icon: "file" as const, label: "Add a feature", detail: "Plans first: which files it would change, then builds it.", prompt: "Add this feature. Show me the plan and the files you'd touch first: " },
  { icon: "shield" as const, label: "Review a change", detail: "Reads the diff for correctness, security and missed edge cases.", prompt: "Review this change for correctness, security and edge cases: " },
  { icon: "flask" as const, label: "Write tests", detail: "Adds tests that fail the moment this behaviour regresses.", prompt: "Write tests that fail if this behaviour regresses: " },
  { icon: "refresh" as const, label: "Explain this code", detail: "A walkthrough of how it works, and what is surprising in it.", prompt: "Walk me through how this works, and say what surprised you about it: " },
  { icon: "zap" as const, label: "Make it faster", detail: "Measures before and after, in the same conditions.", prompt: "Measure this before and after, in the same conditions, and tell me the number: " },
  { icon: "trash" as const, label: "Find dead code", detail: "Lists what nothing reaches any more, with the evidence.", prompt: "Find code nothing reaches any more, and say how you know for each one: " },
  { icon: "chain" as const, label: "Upgrade a dependency", detail: "Bumps it and fixes what breaks, one thing at a time.", prompt: "Upgrade this dependency and deal with what breaks, one thing at a time: " },
  { icon: "book" as const, label: "Fix the docs", detail: "Checks the README against the code and lists where they differ.", prompt: "Read the README against the code and tell me where they disagree: " },
  { icon: "box" as const, label: "Write a migration", detail: "The migration, and the way back out of it.", prompt: "Write this migration and the way back out of it: " },
  { icon: "globe" as const, label: "Trace a request", detail: "Follows one request through every hop it makes.", prompt: "Follow one request all the way through and show me every hop it makes: " },
  { icon: "check" as const, label: "Fix a flaky test", detail: "Runs it until it fails, then explains why.", prompt: "This test fails about one run in ten. Run it enough times to see it fail, then tell me why: " },
  { icon: "eye" as const, label: "Check accessibility", detail: "Keyboard and screen reader pass, reporting what can't be reached.", prompt: "Go through this with a keyboard and a screen reader, and report what can't be reached: " },
  { icon: "agent" as const, label: "Clean up a diff", detail: "Splits behaviour changes from changes that only move things.", prompt: "Split this change into the parts that alter behaviour and the parts that only move things: " },
  { icon: "plus" as const, label: "Add logging", detail: "The logs that would have made the last outage obvious.", prompt: "Add the logging that would have made the last outage obvious in one minute: " },
  { icon: "x" as const, label: "Reproduce a report", detail: "Turns a bug report into a failing test first.", prompt: "Turn this bug report into a failing test before touching anything: " },
];

/** "Good morning, Arun · Wednesday, 8 October": the page knows who you are and what day it is. */
function Greeting({ name }: { name: string }) {
  const h = new Date().getHours();
  const word = h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const first = name.trim().split(/\s+/)[0] ?? "";
  return (
    <p className="hero-kicker">
      <span>
        {word}
        {first ? `, ${first}` : ""}
      </span>
    </p>
  );
}

/** Four of them, drawn once per mount so they do not shuffle under the cursor. */
function useStarters(): typeof STARTERS {
  return useMemo(() => {
    const pool = [...STARTERS];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    // All of them, shuffled once: the shelf shows four and turns through the rest.
    return pool;
  }, []);
}


/**
 * The branch a new piece of work lands on, when its field is left empty: named for the thread, as a worktree's is (spec 32 section 3.2,
 * workspace-model.ts branchForTitle), `friday/<title>-<4 hex>`. Worked out once, as it starts, from the thread's title, so the field
 * never rewrites itself while somebody types (why it was a date and a time before; Arun, 2026-12-14: a parent's branch read
 * `friday/2026-12-14-0618`, a date where its title belonged). Anybody who wants another name types it.
 */
export async function branchFor(title: string): Promise<string> {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(2)), (b) => b.toString(16).padStart(2, "0")).join("");
  // Loaded as it starts, not with the first screen (the first-load budget, test/client-bundle.test.ts): the workspace sheet's own module.
  const { branchForTitle } = await import("../workspace-model.js");
  return branchForTitle(title, id, "work");
}

export function Code({
  identity,
  agents,
  plan = "free",
  defaults,
  preset,
  onPresetUsed,
  initialAgentId,
  onStart,
  recents = [],
  onOpenBoard,
  resumeLink,
  atWork,
}: {
  /** The threads at work now, by session: one in the folder itself, and a new thread works in a copy of it. */
  atWork?: ReadonlyMap<string, unknown>;
  /** A `?resume=<tool>:<id>&cwd=<path>` link (resume-link.ts): its folder is picked, with that conversation to continue. */
  resumeLink?: ResumeLink;
  /** The sessions this browser knows, for "Right now" under the box. */
  recents?: RecentSession[];
  onOpenBoard?: () => void;
  identity: Identity;
  agents: AgentView[];
  plan?: Plan;
  defaults?: { model?: string };
  /** A brief carried over from the Skills page, Code Review or a prompt link, dropped into the box. `shepherd`: Friday sees its pull
   *  request through once it starts. `repo` and `tool` come with a prompt link (prompt-link.ts). */
  preset?: { brief?: string; shepherd?: boolean; repo?: string; tool?: EngineTool; /** A folder on this computer to start in. */ folder?: string; /** The brief came from a prompt link, not the app. */ fromLink?: boolean } | null;
  onPresetUsed?: () => void;
  /** An agent picked on the Agents page runs this session. */
  initialAgentId?: string;
  /** `meta.tool`: the coding tool it was started with ("" for Friday's own agent). */
  onStart: (sid: string, invite: string, meta?: { tool?: string }) => void;
}) {
  const draftKey = DRAFT;
  const [goal, setGoal] = useState(() => {
    // A brief arriving (Skills' Use, Code Review's "work on this") goes after what was half-written here, never over it: the draft
    // was gone from the box, and from where it is kept a moment later (the 2026-12-10 sweep).
    if (preset?.brief) {
      let kept = "";
      try {
        kept = localStorage.getItem(draftKey) ?? "";
      } catch {}
      return kept.trim() && !kept.includes(preset.brief) ? `${kept.trimEnd()}\n\n${preset.brief}` : preset.brief;
    }
    try {
      return localStorage.getItem(draftKey) ?? "";
    } catch {
      return "";
    }
  });
  // A brief that arrives after the page is up (a prompt link read once sign-in is through): into the box, unless words are there already.
  useEffect(() => {
    if (preset?.brief && !goal.trim()) setGoal(preset.brief);
  }, [preset?.brief]); // eslint-disable-line react-hooks/exhaustive-deps
  // A prompt link's task is said to be from a link for as long as it is the words in the box: the box looks as if the person
  // typed it, and a long task can carry a line nobody scrolled down to (audit L7, 2026-11-27).
  const [linked, setLinked] = useState("");
  useEffect(() => {
    if (preset?.fromLink) setLinked(preset.brief ?? "");
  }, [preset?.fromLink, preset?.brief]);
  // Kept once typing pauses, not on every key: a synchronous storage write per keystroke was work the key waited on. What is
  // still waiting is written when the page is left or the box goes away.
  const saveDraft = useRef<(() => void) | null>(null);
  useEffect(() => {
    saveDraft.current = () => {
      saveDraft.current = null;
      try {
        if (goal) localStorage.setItem(draftKey, goal);
        else localStorage.removeItem(draftKey);
      } catch {
        /* nothing kept: the box still works */
      }
    };
    const t = setTimeout(() => saveDraft.current?.(), 300);
    return () => clearTimeout(t);
  }, [goal]);
  useEffect(() => {
    const flush = () => saveDraft.current?.();
    addEventListener("pagehide", flush);
    return () => {
      removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  // Code Review's "See it through": kept past the preset being cleared, for as long as the box still names a pull request.
  const shepherd = useRef(!!preset?.shepherd);
  // The brief is used once: it belongs to the visit that carried it here. So is a project's folder (presetFolder below keeps it).
  useEffect(() => {
    if (preset?.brief || preset?.folder) onPresetUsed?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Which model Friday Code runs, when it is Friday Code doing the work.
  // Smart routing left on is kept on, whatever model the workspace starts sessions on (a default of "" used to win over it).
  const [fridayModelId, setFridayModelId] = useState(smartRoutingOn() && planLimits(plan).fridayAgent !== "none" ? "auto" : (defaults?.model ?? ""));
  // The workspace's default can arrive after the page is drawn, or change while it is open: taken as it comes, unless somebody
  // has picked a model here for themselves. The page used to be rebuilt for it instead, which lost the folder already picked.
  const choseModel = useRef(false);
  useEffect(() => {
    if (!choseModel.current && defaults?.model && !smartRoutingOn()) setFridayModelId(defaults.model);
  }, [defaults?.model]);
  // A local model picked in Settings with "Use in a session": this box on it, Friday Code doing the work (LocalModels.tsx).
  useEffect(() => {
    const take = () => {
      const m = takePendingModel();
      if (!m) return;
      choseModel.current = chose.current = true;
      setEngine("");
      setFridayModelId(m);
    };
    take();
    addEventListener("friday:use-model", take);
    return () => removeEventListener("friday:use-model", take);
  }, []);
  const [agentId, setAgentId] = useState(initialAgentId ?? "");
  /** Commands allowed in advance, carried from a template saved out of an earlier session. */
  const [allow, setAllow] = useState<string[]>([]);
  /**
   * Who does the work. Friday Code by default.
   *
   * It used to be Claude Code, on the reasoning that the best coding agent is
   * the one already installed on the person's machine with their repo and
   * their login. That is still true of the agent, and it was the wrong thing
   * to optimise: opening on a CLI means opening on a setup task. Somebody who
   * has not linked a machine — which is everybody, the first time — meets a
   * wall about connecting one before they have seen the product do anything.
   *
   * Friday Code needs nothing, so the composer opens on something that can
   * run. Claude Code is one click away in the same menu and still the better
   * answer once a machine is linked; it is just no longer the price of entry.
   */
  // An agent picked elsewhere is Friday's to run, not a CLI's.
  const [engine, setEngine] = useState<EngineTool | "">("");
  // Set once somebody chooses for themselves, so the fallback below stops
  // second-guessing them.
  const chose = useRef(false);
  // Solo has no Friday agent of its own, so it opens on your coding tools: the first this computer has ready, else Claude Code.
  const solo = planLimits(plan).fridayAgent === "none";
  const [picked, setPicked] = useState<Picked | null>(null);
  // No folder at all, picked by hand (Arun, 2026-12-22: "also be able to work in no folder as well"): the agent gets an empty place of
  // its own to stand in, where no folder means a new project folder named from what was asked. A folder picked after wins.
  const [bare, setBare] = useState(false);
  // What the agent may do in that folder: Full access unless picked otherwise, then whatever was picked last on this computer.
  // Full access is the full mode: Auto and "bypass" picked before both come back as it (StartControls.tsx keptMode).
  const [mode, setMode] = useState<EngineMode>(() => {
    try {
      return keptMode(localStorage.getItem(MODE_KEY)) ?? "full";
    } catch {
      return "full";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // A preference: losing it costs nothing.
    }
  }, [mode]);
  // Which of that CLI's own models it runs on; empty means its default.
  const [model, setModel] = useState("");
  // The model picked by hand before smart routing was turned on, put back when it is turned off: it went back to the tool's
  // default and the pick was lost (Arun, 2026-10-28: "iron everything and ensure we are good… any logic errors and fixes").
  const pickedModel = useRef("");
  // A model belongs to its CLI: another CLI starts on its own default, or on Auto when smart routing is on and it can route.
  // Or the default set for it in Settings › Coding tools (default-models.ts; the 2026-12-09 audit's fix 14).
  useEffect(() => setModel(engine ? (homePick().engine === engine && homePick().model) || startModel(engine, defaultModelOf(engine), smartRoutingOn(), canRoute(engine)) : ""), [engine]);
  // How hard it thinks, for a tool that takes a level; Auto (null) is the tool's own default. Another tool starts on Auto.
  const [effort, setEffort] = useState<EngineEffort | null>(null);
  useEffect(() => setEffort(engine && homePick().engine === engine ? (homePick().effort ?? null) : null), [engine]);
  // Home's tool, model and effort as picked, kept like its words and its mode (the app pass, start-9): leaving Home put it back on
  // the first tool at its default, and the next send ran on something else.
  useEffect(() => {
    if (chose.current && engine) keepHomePick({ engine, model, effort });
  }, [engine, model, effort]); // eslint-disable-line react-hooks/exhaustive-deps
  // Which of the tool's accounts on the computer (runner/accounts.ts): "" for the one new sessions use (Accounts.tsx
  // preferredAccount), the tool's own sign-in until another is picked. Another tool starts on that.
  const [account, setAccount] = useState("");
  useEffect(() => setAccount(""), [engine]);
  const effortLevels = (engine && EFFORT_LEVELS[engine]) || [];
  // Where it works (spec 32 section 5.1, work-in.tsx): this folder, a new worktree, a container (Friday's Docker sandbox around a
  // worktree), or another of your computers. One picker in place of the Sandbox pill, Runs on and the New branch switch; kept as the
  // last choice on this computer.
  const [workIn, setWorkIn] = useState<WorkIn>(keptWorkIn);
  const where = { sandbox: workIn.kind === "container", network: workIn.kind === "container" ? workIn.network : true };
  const setWhere = (f: (w: { sandbox: boolean; network: boolean }) => { sandbox: boolean; network: boolean }) => {
    const next = f(where);
    const w: WorkIn = next.sandbox ? { kind: "container", network: next.network } : workIn.kind === "container" ? { kind: "worktree" } : workIn;
    keepWorkIn(w);
    setWorkIn(w);
  };
  // The box is this computer's: a computer picked under the old Runs on goes back to this one (Another computer is a Work in choice now).
  useEffect(() => {
    if (isLocal() && pickedMachine()) pickMachine("");
  }, []);
  // Only the tools the sandbox's image has.
  // Any coding tool (Arun, 2026-12-01: tools picked in Sandbox › Set up); Friday Code and a custom ACP tool run here only.
  const sandboxable = !!engine && engine !== "acp";
  const sandboxed = where.sandbox && sandboxable;
  const [adding, setAdding] = useState(false);
  // Carrying on from a conversation means carrying on where it was: the same folder, on the branch it was working on, not a new one.
  // Whoever wants a fresh branch picks that in its card, and may name it there; empty, it is named for the thread as it starts.
  const [resumeNew, setResumeNew] = useState(false);
  const [resumeName, setResumeName] = useState("");
  useEffect(() => (setResumeNew(false), setResumeName("")), [picked?.resume?.id]);
  /**
   * A GitHub issue link in the box is the task: the issue's title and text go to the agent with whatever else was
   * typed, and the branch and pull request are named after it. Read once per link, a moment after it stops changing.
   */
  /** The link being read from GitHub just now, by kind: Send waits for it, so a link sent at once is not started as plain words. */
  const reading = useRef({ pr: "", issue: "" });
  /** A read finished (each read's done): what a send waiting on it listens for. */
  const [readDone, setReadDone] = useState(0);
  /** Send was pressed, or an ask from the IDE sent, while a link was being read: sent as soon as the read is done. */
  const [sendWhenRead, setSendWhenRead] = useState(false);
  const [issue, setIssue] = useState<Issue | null>(null);
  useEffect(() => {
    const ref = parseIssueUrl(goal);
    if (!ref) return void ((reading.current.issue = ""), setIssue(null));
    if (issue?.url === ref.url) return;
    reading.current.issue = ref.url;
    const done = () => void (reading.current.issue === ref.url && ((reading.current.issue = ""), setReadDone((n) => n + 1)));
    const t = setTimeout(() => {
      // The server reads it with the workspace's GitHub connection; a private repo it can't see, this computer's own login can.
      api<{ issue: Issue }>(identity, `/api/github/issue?url=${encodeURIComponent(ref.url)}`)
        .catch(() => hostApi<{ issue: Issue }>(identity, `/api/runner/github.item?url=${encodeURIComponent(ref.url)}`))
        .then((r) => (done(), setIssue(r.issue)))
        .catch(() => (done(), setIssue(null)));
    }, 300);
    return () => clearTimeout(t);
  }, [goal]); // eslint-disable-line react-hooks/exhaustive-deps
  const [cloning, setCloning] = useState(false);
  // A folder picked from the card still being looked at: Start waits for it, or the run would go to a new project folder instead.
  const [opening, setOpening] = useState(false);
  /**
   * A pull-request link is the change to look at: the agent is told what it is, and the folder is put on its branch rather
   * than a new one, so reviewing or carrying on happens where the change lives.
   */
  const [pr, setPr] = useState<Pr | null>(null);
  useEffect(() => {
    const ref = parsePrLink(goal);
    if (!ref) {
      reading.current.pr = "";
      return void setPr(null);
    }
    if (pr?.url === ref.url) return;
    reading.current.pr = ref.url;
    const done = () => void (reading.current.pr === ref.url && ((reading.current.pr = ""), setReadDone((n) => n + 1)));
    const t = setTimeout(() => {
      api<{ pr: Pr }>(identity, `/api/github/pr?url=${encodeURIComponent(ref.url)}`)
        .catch(() => hostApi<{ pr: Pr }>(identity, `/api/runner/github.item?url=${encodeURIComponent(ref.url)}`))
        .then((r) => (done(), setPr(r.pr)))
        .catch(() => (done(), setPr(null)));
    }, 300);
    return () => clearTimeout(t);
  }, [goal]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * Worked out once, when the page loads (or when an issue arrives, which names it).
   *
   * Recomputing it on every render would tick the minute over while somebody
   * is mid-sentence, so the name they were shown is not the name they get.
   */
  // An issue names its branch; otherwise the thread's title does, as it starts (branchFor).
  const branchSuggestion = useMemo(() => (issue ? issueBranch(issue) : ""), [issue?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const { state: machine, refresh } = useMachine(identity);
  useEffect(() => {
    if (chose.current) return;
    // The one picked on Home last, while it is still here.
    const last = homePick().engine;
    if (last && machine.tools.some((x) => x.tool === last && x.path)) return void ((chose.current = true), setEngine(last));
    // A tool known to be signed in first; one whose check hasn't answered yet only if none is (sign-ins now arrive one by one).
    const has = (ok: (x: (typeof machine.tools)[number]) => boolean) => ENGINE_TOOLS.find((t) => machine.tools.some((x) => x.tool === t && x.path && ok(x)));
    // None ready: one that is installed, signed in or not, so a first message ends on that tool's way to sign in; Claude Code
    // when nothing is installed at all.
    const ready = has((x) => x.loggedIn === true) ?? has((x) => x.loggedIn !== false) ?? has(() => true);
    setEngine(solo ? (ready ?? "claude") : "");
  }, [solo, machine.tools]);
  const [files, setFiles] = useState<Attached[]>([]);
  // Files dragged over the window: said over it while they are (Attach.tsx DropOverlay).
  const draggingFiles = useFileDragging();
  // What the picker left out. Worth saying, but not a failure.
  const [attachNote, setAttachNote] = useState("");
  // A file dropped beside the box is attached as one dropped on it would be (the box's onDrop), not opened by the browser in
  // place of Friday. A drop on something that takes drops itself (the folder card) is left to it.
  const filesNow = useRef(files);
  filesNow.current = files;
  useEffect(() => {
    const over = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files") || e.defaultPrevented) return;
      // A box out of sight (Code's column behind Agents, or Agents' behind Code) leaves the drop to the one in view.
      if (input.current && input.current.offsetParent === null) return;
      e.preventDefault();
      void droppedFiles(e.dataTransfer).then((got) => got.length && attach(filesNow.current, got, setFiles, setAttachNote));
    };
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, []);
  const [busy, setBusy] = useState(false);
  // Opened when someone reaches for their code before any machine is linked:
  // there is nothing to choose from until then, so ask for that instead.
  const [linking, setLinking] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  // The welcome's Your project (Setup.tsx): what they want to make arrives here as the first task, after anything half-written,
  // with the folder left as it is (none picked: a new project folder of its own). Only the home box takes it.
  useEffect(() => {
    const on = (e: Event) => {
      const text = String((e as CustomEvent).detail ?? "").trim();
      if (!text) return;
      setGoal((g) => (g.trim() && !g.includes(text) ? `${g.trimEnd()}\n\n${text}` : text));
      requestAnimationFrame(() => input.current?.focus());
    };
    window.addEventListener("friday:box-text", on);
    return () => window.removeEventListener("friday:box-text", on);
  }, []);
  const starters = useStarters();
  // Your computer: the one Friday runs on, or the one you linked.
  const hasMachine = machine.mode === "local" || machine.mode === "linked";
  // A shared link's conversation, picked once the computer has listed it. It is still open in the terminal that shared it, so
  // the agent carries on from a copy (resumeFork) rather than writing into the same transcript.
  const resumeNote = useResumeLink(identity, resumeLink, machine.mode, machine.mode === "linked" ? (machine.machine?.name ?? "your computer") : "this computer", (p) => {
    setPicked(p);
    if (p.resume) {
      chose.current = true;
      setEngine(p.resume.tool);
    }
  });
  const forkResume = !!resumeLink && picked?.resume?.id === resumeLink.id && picked.resume.tool === resumeLink.tool;
  // The note about connecting goes once there is a computer.
  useEffect(() => void (hasMachine && setLinking(false)), [hasMachine]);
  // Friday Code is the default now, so there is nothing to fall back from:
  // the composer already opens on the agent that can always run.
  const tool = engine ? (machine.tools.find((t) => t.tool === engine) ?? null) : null;
  // Which of its accounts, for a tool with more than one here: a row of the agent picker (design D), not a pill of its own.
  const accountChoice = useAccountChoice(identity, tool ?? undefined, account, setAccount);
  // Which coding model suits what is being typed, and why, shown in the agent picker (useRouteHint): a suggestion only.
  const route = useRouteHint(
    identity,
    hasMachine ? goal : "",
    ENGINE_TOOLS.filter((t) => machine.tools.some((x) => x.tool === t && x.path && x.loggedIn !== false && !x.unavailable)),
  );
  const folder = picked?.folder ?? null;
  /** Its own workspace (a worktree, a container, another computer): the New branch switch is the folder's only. */
  const ownWorkspace = !!folder?.isRepo && workIn.kind !== "folder" && !(workIn.kind === "container" && !sandboxable);
  // The plate's rows, by link: Today leaves out what the plate already shows (an assigned issue, a broken main).
  const [plateUrls, setPlateUrls] = useState<string[]>([]);
  // A quiet suggestion of a project from what was typed (spec 26 item 1; Arun, 2026-12-09: "a subtle hint or suggestion"): beside the
  // folder pill, applied only when pressed or Tab'd, never in place of the folder picked. Links the box handles itself (a PR, an issue,
  // a prompt link's repo) keep their own card and clone offer.
  const hintOn = hasMachine && !picked?.resume && !pr && !issue && !linkRepoOf(preset);
  const hintTab = useRef<(() => boolean) | null>(null);
  const applyHint = (h: { path: string } | { clone: string }) => {
    if (!("path" in h)) {
      setCloning(true);
      return void hostApi<{ folder: Picked["folder"] }>(identity, "/api/runner/clone", { method: "POST", body: JSON.stringify({ repo: h.clone }) })
        .then((r) => setPicked({ folder: r.folder }))
        .catch((e: Error) => setErr(e.message))
        .finally(() => setCloning(false));
    }
    setOpening(true);
    void hostApi<{ folder: FolderInfo }>(identity, `/api/runner/describe?path=${encodeURIComponent(h.path)}`)
      .then((r) => r.folder && setPicked({ folder: r.folder }))
      .catch((e: Error) => setErr(e.message))
      .finally(() => (setOpening(false), input.current?.focus()));
  };
  const ready = ENGINE_TOOLS.filter((t) => machine.tools.some((x) => x.tool === t && x.path && x.loggedIn !== false && !x.unavailable));
  // The folders beside it the coding tool may work in too, once changed here (see AlsoWorksIn); null keeps those kept for the folder.
  const [dirs, setDirs] = useState<string[] | null>(null);
  useEffect(() => setDirs(null), [folder?.path]);
  // A pull request, an issue or a prompt link names its repo: a copy already on this computer is picked for it, so nobody has to
  // go and find it. When there is none, the link's repo is offered to clone (below the box).
  const linkRepo = linkRepoOf(preset);
  // A folder on this computer the preset names (a session started in a folder, as Arun's own build does): picked once this
  // computer can say what it is. Kept from the first draw, as the preset itself is cleared once read.
  const presetFolder = useRef(preset?.folder);
  useEffect(() => {
    const p = presetFolder.current;
    if (!p || !hasMachine || !isLocal()) return;
    presetFolder.current = undefined;
    void hostApi<{ folder: FolderInfo }>(identity, `/api/runner/describe?path=${encodeURIComponent(p)}`).then(
      (r) => r.folder && setPicked({ folder: r.folder }),
      () => {},
    );
  }, [hasMachine]); // eslint-disable-line react-hooks/exhaustive-deps
  // No folder named by anything: the project worked in last, rather than a new folder of its own (Arun, 2026-12-09: "I need this
  // product to be so easy to use and navigate"; the audit's fix 3: a first task ran in a throwaway folder unless the small pill under
  // the box was found). Not once the folder is taken off by hand, nor in Code's column or a ⌘K edit, which have their own.
  const tookOff = useRef(false);
  /** The folder that default chose, by path: a link that names another repository replaces it; one picked by hand is left. */
  const defaulted = useRef("");
  useEffect(() => {
    if (!hasMachine || !isLocal() || picked || tookOff.current || preset?.folder || resumeLink || pr || issue || linkRepoOf(preset) || !pickLastOn()) return;
    const tries = homeFolderCandidates(recentProjects());
    if (!tries.length) return;
    let live = true;
    void (async () => {
      for (const at of tries) {
        const r = await hostApi<{ folder: FolderInfo }>(identity, `/api/runner/describe?path=${encodeURIComponent(at)}`).catch(() => null);
        if (!live) return;
        if (r?.folder) return void (!tookOff.current && setPicked((p) => p ?? ((defaulted.current = r.folder.path), { folder: r.folder })));
      }
    })();
    return () => void (live = false);
  }, [hasMachine]); // eslint-disable-line react-hooks/exhaustive-deps
  const wantRepo = pr?.repo ?? issue?.repo ?? linkRepo;
  const [repoMissing, setRepoMissing] = useState("");
  // The last project, picked by default, gives way to the repository a link names: a pull request or issue link for another repo
  // started in the last project, on a branch named after that pull request, made there (the 2026-12-10 sweep). The link's own
  // folder when this computer has it; none otherwise, so the card offers to clone it.
  const stoodIn = !!picked && defaulted.current === picked.folder.path && !!wantRepo && originSlug(picked.folder.remote) !== wantRepo.toLowerCase();
  useEffect(() => {
    if (!wantRepo || !hasMachine || (picked && !stoodIn)) return;
    let live = true;
    const was = stoodIn ? picked!.folder.path : "";
    const put = (f: FolderInfo | null) => setPicked((p) => (p && p.folder.path !== was ? p : f ? { folder: f } : null));
    void hostApi<{ folder: FolderInfo | null }>(identity, `/api/runner/repo.local?repo=${encodeURIComponent(wantRepo)}`).then(
      (r) => live && (put(r.folder), r.folder || setRepoMissing(wantRepo)),
      () => live && (put(null), setRepoMissing(wantRepo)),
    );
    return () => void (live = false);
  }, [wantRepo, hasMachine, stoodIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // The link's tool, once this computer has said what it has: chosen when it is here, left alone otherwise.
  useEffect(() => {
    const t = preset?.tool;
    if (!t || chose.current || !hasMachine || !machine.tools.some((x) => x.tool === t && x.path)) return;
    chose.current = true;
    setEngine(t);
  }, [preset?.tool, hasMachine, machine.tools]); // eslint-disable-line react-hooks/exhaustive-deps
  // The branch the conversation being continued was on, when that is not the one the folder is on now.
  const resumeBranch = folder?.isRepo && picked?.resume?.branch && picked.resume.branch !== folder.branch ? picked.resume.branch : undefined;
  // What a new thread here does about branches: a new one from main unless another start was picked, or an earlier branch carried on
  // with (start-choice.ts; Arun, 2026-12-22: "with proper logic please"). A pull request and a conversation being continued have
  // their own branch, and Code's column works in its folder as it is.
  const start = useStart(identity, hasMachine ? folder : null, recents, atWork);
  // Origin is asked for its main from the first letter, so Send needn't wait for it.
  const words = !!goal.trim();
  useEffect(() => {
    if (words) start.ask();
  }, [words, folder?.path]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The branch the conversation being continued goes on with. */
  const keepOn = resumeBranch && (!start.branches || start.branches.some((b) => b.name === resumeBranch)) ? resumeBranch : folder?.branch;
  // A coding agent needs a machine, code to work on, and a login.
  // Only a CLI run is blocked by a missing machine: Friday Code works in
  // whatever was attached here, and with nothing attached it can still answer
  // about code in the message.
  // No folder is fine: the runner makes a project folder for the session, named from what was asked (~/Friday/Projects/…),
  // where the tool builds, clones what the message names, or just answers. Nothing has to be picked, opened or uploaded first.
  /** Why the agent picked can't be held to a mode (Amp's Manual, an old OpenCode 2's): said in the menu, and Send waits. */
  const cannot = (m: EngineMode) => (engine ? modeRefusal(engine, m, tool?.toolVersion) : null);
  const blocked = !!engine && (!hasMachine || !tool?.path || tool.loggedIn === false || !!cannot(mode));
  // Said on hover, and under the box when Enter is pressed anyway: Enter used to do nothing at all.
  // Which of the three it is, said as such: "isn't ready" didn't say what to do (Arun, 2026-10-24: UX gaps).
  const toolName = engine ? ENGINE_NAMES[engine as EngineTool] : "";
  const blockedWhy = !blocked
    ? ""
    : !hasMachine
      ? solo
        ? "Connect your computer first: the run happens on it."
        : "Connect your computer, or pick Friday Code."
      : !tool?.path
        ? `${toolName} isn't installed on this computer.`
        : tool.loggedIn !== false
          ? cannot(mode)!
          : `${toolName} is signed out on this computer. Sign in to it, then send.`;
  // Signing the tool in from here, as the computer badge does: the page the tool opens, or the command to run.
  const [signing, setSigning] = useState<{ busy?: boolean; url?: string; command?: string; error?: string } | null>(null);
  const signIn = async () => {
    if (!engine) return;
    setSigning({ busy: true });
    try {
      const r = await hostApi<{ opened?: boolean; command: string; url?: string }>(identity, "/api/runner/login", { method: "POST", body: JSON.stringify({ tool: engine }) });
      setSigning(r.url ? { url: r.url } : r.opened ? {} : { command: r.command });
      // The machine is looked at again until it says signed in (useMachine), which takes the notice away by itself: every few
      // seconds for three minutes (the effect below). One look after 4 s was over before a browser sign-in is, and the box
      // went on saying signed out with Send held (the 2026-12-10 sweep).
    } catch (e) {
      setSigning({ error: (e as Error).message });
    }
  };
  const waitingSignIn = !!signing && !signing.busy && !signing.error;
  useEffect(() => {
    if (!waitingSignIn) return;
    let left = 45;
    const t = setInterval(() => (left-- > 0 && document.visibilityState === "visible" ? refresh() : left <= 0 && clearInterval(t)), 4000);
    return () => clearInterval(t);
  }, [waitingSignIn, engine]); // eslint-disable-line react-hooks/exhaustive-deps
  // Shown once Enter was pressed, and gone by itself once the reason is (blockedWhy is "" then).
  const [nudged, setNudged] = useState(false);

  const grow = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  };
  // A task brought back from the draft, or carried in from the Skills page, gets the height it needs.
  useEffect(() => {
    if (input.current && goal) grow(input.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Started: the draft has become a session, so it isn't offered here again.
  const started = (sid: string, invite: string, as?: EngineTool) => {
    // A save still waiting would put it back as the box goes away.
    saveDraft.current = null;
    try {
      localStorage.removeItem(draftKey);
    } catch {
      /* nothing was kept */
    }
    onStart(sid, invite, { tool: as ?? (engine || "") });
  };


  // A first visit: nobody has a session of their own yet (the Crew room is Friday's).
  const firstRun = !recents.some((r) => !isTeamSid(r.sid));
  // The headline's line, before HeroTitle draws it: "What should we build?" to someone new (HeroMascot.tsx heroFor).
  heroFor(firstRun);

  // What each coding agent's row says about the computer it would run on. Nothing is ruled out before a machine has told us what it has.
  const toolState = (t: EngineTool) => {
    const f = hasMachine ? machine.tools.find((x) => x.tool === t) : null;
    return {
      disabled: !!f && (!f.path || !!f.unavailable),
      absent: !!f && !f.path,
      ready: !!f?.path && !f.unavailable && f.loggedIn !== false,
      hint: f ? (f.path ? (f.unavailable ? "not here yet" : f.loggedIn === false ? "sign in" : f.source === "claude-app" ? "Claude app" : "ready") : "not installed") : machine.mode === "checking" ? "…" : "connect",
    };
  };

  /** Where ↑ has got to in your past asks (askHistory.ts); -1 while the box holds your own text. */
  const askAt = useRef(-1);
  // "/", "@" and "#" as a session's box has them (audit CODE-9, Arun 2026-11-04: the home box ignored all three): the tool's
  // commands and your saved ones, the coding tools to send it to, and the files of the folder picked.
  const savedCmds = useSavedCommands();
  const shortcuts = useShortcuts({
    textarea: input,
    sid: "",
    invite: "",
    commands: true,
    files: hasMachine && !!folder,
    saved: savedCommands(savedCmds.commands),
    ...(engine ? { tool: ENGINE_NAMES[engine] } : {}),
    agents: ready.map((t) => ({ id: t, name: ENGINE_NAMES[t], mark: <EngineMark tool={t} size={13} />, hint: t === engine ? "Writing to it" : "Send it to" })),
    onAgent: (id) => ((chose.current = true), setEngine(id as EngineTool)),
    loadFiles: () => hostApi<{ output?: string; error?: string }>(identity, `/api/runner/tree?path=${encodeURIComponent(folder?.path ?? "")}`).catch((e: Error) => ({ error: e.message })),
    filesFrom: folder?.path ?? "",
    noFolder: hasMachine ? "Pick a folder first: # names the files in it." : "Connect this computer first: # names the files in the folder you pick.",
    below: true,
  });
  const sendWhenOpen = useRef(false);
  const submitNow = useRef<() => Promise<void>>(async () => {});
  /** The id its thread was made ready under, taken as it is sent (readyAhead below). */
  const takeReady = useRef<() => string>(() => "");
  useEffect(() => {
    if (opening || cloning || !sendWhenOpen.current) return;
    sendWhenOpen.current = false;
    void submitNow.current();
  }, [opening, cloning]);
  const submit = async () => {
    // A folder picked (or cloned) and not yet open isn't no folder: started now, the run would work in a new one of its own.
    // Sent while the folder just picked opens: it starts the moment it is open, rather than asking to be sent again (Arun,
    // 2026-12-17, "optimizing workflow": Enter a second after picking a repo said "Send again in a moment" and did nothing).
    if (opening || cloning) return void (sendWhenOpen.current = true);
    // "/brief": the daily brief, not a task (DailyBrief.tsx).
    if (goal.trim().toLowerCase() === "/brief") return void (setGoal(""), openBrief());
    if (blocked && goal.trim()) return setNudged(true);
    if (!goal.trim() || busy || blocked) return;
    // A link pasted and sent before GitHub answered about it: started now, it was a plain task on a new dated branch in whatever
    // folder was picked, with no pull request or issue on it (the 2026-12-10 sweep). A link that couldn't be read still goes as words.
    const prLink = parsePrLink(goal);
    const issueLink = parseIssueUrl(goal);
    if ((prLink && pr?.url !== prLink.url && reading.current.pr === prLink.url) || (issueLink && issue?.url !== issueLink.url && reading.current.issue === issueLink.url)) return void setSendWhenRead(true);
    // Before anything is waited for: a second press while the branch was being named started the task twice (2026-12-22 desktop pass).
    // Taken before the box reads as sent, which would let it go.
    const readySid = takeReady.current();
    setBusy(true);
    rememberAsk(goal);
    rememberStart(goal, folder?.path);
    askAt.current = -1;
    // With an issue, the agent reads the issue itself after what was typed, and the session is called what the issue is.
    const text = issue ? withIssue(goal, issue) : pr ? withPr(goal, pr) : goal.trim();
    // Whether a machine will join this session before the first instruction.
    // A coding tool always joins (in the folder picked, or a fresh one of its own); Friday Code joins when there is a folder.
    // In the desktop app Friday Code always has this computer, folder or not: with none picked it works in a folder of its
    // own (~/Friday/Projects/…), with the same shell and tools as any coding tool, held to the mode picked like they are.
    const willAttach = hasMachine && (!!folder || !!engine || !!window.fridayDesktop);
    // The thread's title, as the session is made with it below, and the new branch named for it when its field is empty.
    const title = titleFrom(issue ? `#${issue.number} ${issue.title}` : pr ? `PR #${pr.number} ${pr.title}` : goal);
    const typedName = branchName(picked?.resume ? resumeName : (start.pick.name ?? ""));
    // The branch it works on, and where a new one starts: worked out by the runner, beside git, from what was picked (start-plan.ts).
    // Nothing for a folder that is no repository.
    const branchy = async (): Promise<Record<string, unknown>> => {
      if (!folder?.isRepo) return {};
      const from = (pick: typeof start.pick, name: string) => startParams(pick, name, folder.path, start.facts, start.branches, start.threads, start.busy);
      // A pull request's own branch is fetched as origin has it, and what is committed belongs to it.
      if (pr?.head) return { ...(pr.fork ? {} : { followBranch: pr.head }), begin: { ...(from({ on: pr.head }, "").begin as object), kind: "pr", number: pr.number, ...(pr.fork ? { fork: true } : {}) } };
      if (picked?.resume && (!keepOn || start.facts?.empty)) return {};
      if (picked?.resume && !resumeNew) return from({ on: keepOn! }, "");
      const name = typedName || branchSuggestion || (await branchFor(title));
      return from(picked?.resume ? { from: keepOn!, ...(typedName ? { name: typedName } : {}) } : start.pick, name);
    };
    setErr("");
    // The session once made, until the task is sent to it: one left without its task is taken away again.
    let made = "";
    // Said under the box as it goes: starting takes a few seconds, and a spinner alone said nothing about which of them was slow.
    try {
      setAttachNote("Creating the session…");
      const branches = await branchy();
      const r = await api<{ sessionId: string; invites: Record<string, string> }>(identity, "/api/sessions", {
        method: "POST",
        body: JSON.stringify({
          userId: identity.id,
          name: identity.name,
          title,
          ...(issue ? { issue: { url: issue.url, repo: issue.repo, number: issue.number, title: issue.title } } : {}),
          ...(pr ? { pr: { url: pr.url, repo: pr.repo, number: pr.number, title: pr.title, head: pr.head } } : {}),
          kind: "code",
          // The invite links start on, so there is something to copy from People the moment the session exists.
          // Everything the first step needs has to be in place before the
          // agent takes it. Sending the goal at creation woke the agent
          // immediately — before the computer holding the code had attached —
          // so its first act was to ask which repository to look at, about a
          // folder the person had just chosen. The goal now waits.
          goal: willAttach || files.length ? "" : text,
          // On Solo a saved agent runs on your coding tool (its instructions go to the tool); elsewhere a CLI runs as itself.
          agentId: engine && !solo ? undefined : agentId || undefined,
          ...(allow.length ? { allow } : {}),
          ...(engine ? {} : { model: fridayModelId }),
          engine: engine || undefined,
          ...(readySid ? { sid: readySid } : {}),
          // Set on the lane as the session opens, so the first turn already runs at it.
          ...(engine && effort && effortLevels.includes(effort) ? { effort } : {}),
        }),
      });
      const invite = r.invites.owner!;
      made = r.sessionId;
      // The machine joins first. With a CLI selected the CLI does the work;
      // with Friday Code the computer lends the folder and Friday works in
      // it — same bridge either way, so files, terminal, preview and diffs
      // are the same.
      // The machine joining and the files uploading don't depend on each other,
      // so they go together; the first instruction waits for both.
      let attached = true;
      const attach = async () => {
        if (!willAttach) return;
        if (folder) markOwnFolder();
        try {
          const begun = await hostApi<{ cwd?: string; said?: string }>(identity, "/api/runner/start", {
            method: "POST",
            body: JSON.stringify({
              sid: r.sessionId,
              invite,
              ...(engine ? { tool: engine } : {}),
              // No folder: a new project folder for it, named from what was asked, which is the session's code from then on.
              ...(folder ? { cwd: folder.path } : bare ? { noFolder: true } : { noFolder: true, project: goal.trim().slice(0, 400) }),
              ...(folder && engine && dirs ? { dirs } : {}),
              // The mode picked, and only that: Friday never picks one from the words (Arun, 2026-11-30: "do not auto switch modes").
              mode,
              ...(mode === "full" ? { fullAccess: true } : {}),
              handMode: mode,
              ...(sandboxed ? { sandbox: { network: where.network } } : {}),
              ...(model ? { model } : {}),
              // The account its pill shows, the tool's own sign-in too, so the run starts on what the person saw.
              ...((ac) => (engine && tool?.accounts?.some((a) => a.id === ac) ? { account: ac } : {}))(account || (engine ? preferredAccount(engine, tool?.accounts) : "default")),
              // Its own workspace when Work in says so (spec 32): a worktree named for the thread, boxed, or on another computer. The
              // branch it is on is the one picked either way.
              ...(folder ? (ownWorkspace && !branches.followBranch ? { ...workInParams(workIn, engine || "friday", true), ...(branches.begin ? { begin: branches.begin } : {}) } : branches) : {}),
              // Continuing a past conversation belongs to the CLI that had it.
              // Switching to Friday Code keeps the folder — that is a place,
              // and places don't belong to an agent — but drops the resume,
              // which would otherwise claim this lane continues a Claude Code
              // session that nothing here is running.
              // Any agent may carry on from any tool's conversation: its own resumes it, another's is read in as history.
              // No count for a transcript too long to read whole: the part that was read says nothing about the rest.
              ...(picked?.resume ? { resumeId: picked.resume.id, resumeTitle: picked.resume.title, resumeMessages: picked.resume.approx ? 0 : picked.resume.messages, resumeTool: picked.resume.tool } : {}),
              ...(picked?.resume && forkResume ? { resumeFork: true } : {}),
            }),
          });
          // A name that was taken, or an origin that couldn't be reached: said over the thread it opens.
          if (begun.said) dispatchEvent(new CustomEvent("friday:notice", { detail: begun.said }));
        } catch (e) {
          attached = false;
          setErr(`${engine ? ENGINE_NAMES[engine] : "Your folder"} didn't connect: ${(e as Error).message}`);
        }
      };
      let attachments: Attachment[] = [];
      const upload = async () => {
        if (!files.length) return;
        const up = await uploadAll(files, r.sessionId, invite, identity.id, (done, total) =>
          setAttachNote(done < total ? `Uploading ${done} of ${total}…` : "Uploaded."),
        );
        attachments = up.attachments;
        failedUploads = up.failed;
      };
      let failedUploads = 0;
      if (willAttach) setAttachNote(`Starting ${engine ? ENGINE_NAMES[engine] : "Friday Code"}…`);
      await Promise.all([attach(), upload()]);
      // Not into a session whose agent never arrived, with the task waiting on it and the reason left behind on this page:
      // the reason stays here, beside the message, so it can be fixed and sent again.
      // Nor sent without some of its files: "2 didn't upload" was replaced by "Sending the task…" at once and the agent worked
      // without them (2026-11-02 review). Stopped here instead, with the files still on the box to try again or take off.
      if (attached && failedUploads) {
        attached = false;
        setErr(`${failedUploads === 1 ? "A file" : `${failedUploads} files`} didn't upload, so nothing was sent. Send again, or take ${failedUploads === 1 ? "it" : "them"} off.`);
      }
      if (!attached) {
        setAttachNote("");
        setBusy(false);
        // Nor left on the list as an empty session, one more each time it is tried again.
        made = "";
        void api(identity, "/api/sessions/mine/forget", { method: "POST", body: JSON.stringify({ sid: r.sessionId }) }).catch(() => {});
        return;
      }
      // Now the agent can start: the folder is attached and the files are up.
      if (willAttach || files.length) {
        setAttachNote("Sending the task…");
        await api(identity, `/api/sessions/${encodeURIComponent(r.sessionId)}/instruct?invite=${encodeURIComponent(invite)}`, {
          method: "POST",
          body: JSON.stringify({ text, attachments, ...(shepherd.current && pr ? { shepherd: true } : {}) }),
        });
      }
      made = "";
      started(r.sessionId, invite);
    } catch (e) {
      setErr((e as Error).message);
      setAttachNote("");
      setBusy(false);
      // Made, then the task couldn't be sent: the session goes, as one whose agent never arrived does, or each try left another
      // behind with its agent attached and nothing asked of it (2026-11-02 review).
      if (made) void api(identity, "/api/sessions/mine/forget", { method: "POST", body: JSON.stringify({ sid: made }) }).catch(() => {});
    }
  };
  submitNow.current = submit;
  // Its thread made ready while this is typed (ready-ahead.ts): only one that starts in the folder picked, as it is. A box, a copy, a
  // conversation carried on and another computer start as they are sent.
  const readyPicks =
    engine && tool?.path && !tool.unavailable && tool.loggedIn !== false && folder && !ownWorkspace && !sandboxed && workIn.kind === "folder" && !picked?.resume && !pr && !issue && !dirs?.length && !opening && !cloning
      ? {
          tool: engine,
          cwd: folder.path,
          mode,
          handMode: mode,
          ...(model ? { model } : {}),
          ...(effort && effortLevels.includes(effort) ? { effort } : {}),
          ...((ac) => (tool.accounts?.some((a) => a.id === ac) ? { account: ac } : {}))(account || preferredAccount(engine, tool.accounts)),
          ...(folder.isRepo && start.facts ? { begin: startParams(start.pick, "friday/next", folder.path, start.facts, start.branches, start.threads, start.busy).begin } : {}),
        }
      : null;
  const readyAhead = useReadyAhead(identity, !!goal.trim() && !busy, goal, readyPicks);
  takeReady.current = readyAhead.take;
  // Voice input (VoiceMic.tsx): the mic before the arrow, ⌥ Space held in the box. The folder and branch picked tell Whisper the
  // words to expect.
  const voice = useVoice({
    box: input,
    onText: (v) => {
      setGoal(v);
      requestAnimationFrame(() => input.current && grow(input.current));
    },
    send: () => void submit(),
    context: () => ({ ...(folder?.name ? { repo: folder.name } : {}), ...(folder?.branch ? { branch: folder.branch } : {}) }),
  });

  // A send that waited on a link being read, sent now with what the read found (an ask from the IDE names its pull request, and
  // was refused with "Still reading the link" and never sent: audit 2026-12-13, e2e local-ide-ci). Changed words drop it.
  useEffect(() => void setSendWhenRead(false), [goal]);
  useEffect(() => {
    if (!sendWhenRead || reading.current.pr || reading.current.issue) return;
    setSendWhenRead(false);
    void submit();
  }, [sendWhenRead, readDone]); // eslint-disable-line react-hooks/exhaustive-deps
  let placeholder = solo ? "Describe the change…" : "Describe the change. Teammates can join, watch the run and steer it live…";
  // In a continued conversation's card, one quiet menu in its row (Arun, 2026-11-04, design A): the branch it carries on, or a new
  // one from it, named in the field that follows. The switch and its words stay for the other ways in.
  const cardBranch = folder?.isRepo ? (
    <span className="ws-branch-set">
      <MenuButton
        className="ccard-branch"
        text={resumeNew ? "New branch" : (keepOn ?? "its branch")}
        mark={<Icon name="gitBranch" size={12} />}
        label="Which branch the work lands on"
        compact
        items={() => [
          { label: `Keep working on ${keepOn ?? "its branch"}`, sub: "Where the conversation left off", checked: !resumeNew, onSelect: () => (setResumeNew(false), setErr("")) },
          { label: "Start a new branch from it", sub: "Named in the field beside it", checked: resumeNew, onSelect: () => (setResumeNew(true), setErr("")) },
        ]}
      />
      {resumeNew && (
        <input className="ws-branch-input" value={resumeName} placeholder={branchSuggestion || "Named for the thread"} spellCheck={false} aria-label="Branch name" title="Leave it empty to use the suggested name" onChange={(e) => setResumeName(e.target.value)} />
      )}
    </span>
  ) : null;
  const behind = folder?.isRepo && hasMachine && !picked?.resume && !pr ? staysBehind(start.pick, start.facts, folderName(folder)) : "";
  return (
    <div className="home">
      {/* Code's home is one flat ground (Arun, 2026-10-29: "so clean and beautiful really with a clear direction in design
          language"; DIRECTION.md §9.5: the dot field goes). */}
      {/* Which coding tools are here, as one pill in the corner opposite "tokens saved": their marks and how many are ready,
          with the card that signs in, switches account or installs one behind it. */}
      <div className="home-tools">
        <Badge identity={identity} machine={machine} refresh={refresh} />
      </div>
      <Greeting name={identity.name} />
      <HeroTitle />
      {/* No coding tool ready on this computer: said here, with the way to set one up, before a message is written that can only
          stop on "isn't signed in" (Arun, 2026-10-30: the first few minutes after install are where people quit). */}
      {(machine.mode === "local" || machine.mode === "linked") && !machine.tools.some((t) => t.path && t.loggedIn !== false && !t.unavailable) && (
        <div className="home-setup" role="status">
          <span>
            <b>No coding tool is ready yet.</b> Friday runs Claude Code, Codex and the others on their own plans: install or sign in to
            one to start.
          </span>
          <button type="button" className="btn small" onClick={() => window.dispatchEvent(new Event("friday:setup"))}>
            Set up
          </button>
        </div>
      )}

      <div className="composer-above">
        {/* Smart routing is the tool's model "Smart" (AgentModelPicker), said on its pill: "Claude Code · Smart" (Arun, 2026-11-04,
            design A: nothing over the box). */}
        {/* Which computer it runs on, on its own line above the box (Computers.tsx RunsOn; Arun, 2026-11-07: "Move the machine
            selector to above the input chat"): its folders and tools are the ones the box offers. */}
        {/* Back above the box (Arun, 2026-12-16): This Mac or another computer, which starts from this folder as a bundle there. */}
        {isLocal() && hasMachine && !pr && <Suspense fallback={null}><RunsOnLine value={workIn} onChange={setWorkIn} onAdd={() => setAdding(true)} disabled={busy} repo={!!folder?.isRepo} /></Suspense>}
        {/* What every account of the coding tools here has used, in a window of its own (AllUsageCard.tsx). */}
        {isLocal() && hasMachine && <Suspense fallback={null}><StatsButton identity={identity} /></Suspense>}
        {adding && <AddComputerDialog onClose={() => setAdding(false)} />}
      </div>
      <form
        className="composer-card"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        // A link or a block of text dropped on the box becomes the task: a failing CI log, a ticket, a thread. Files and folders
        // dropped are attached, as + › Files or Folder would (the drop was ignored, and a browser then opened the file in place
        // of Friday: 2026-10-28 QA; Arun: "TEST EVERYTHING… EVERY INTERACTION").
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes("text/uri-list") || e.dataTransfer.types.includes("text/plain")) e.preventDefault();
        }}
        onDrop={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            void droppedFiles(e.dataTransfer).then((got) => got.length && attach(filesNow.current, got, setFiles, setAttachNote));
            input.current?.focus();
            return;
          }
          const dropped = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain")).trim();
          if (!dropped) return;
          e.preventDefault();
          setGoal((g) => (g.trim() ? `${g.replace(/\s+$/, "")}\n\n${dropped}` : dropped));
          input.current?.focus();
        }}
      >
        <HeroMascot />
        {shortcuts.popover}
        <div className="composer-inner">
          <AttachedRow files={files} onChange={setFiles} />
          <DropOverlay on={draggingFiles} to="your new session" />
          {/* The folder is part of the request, so it sits in the box with it: a card with where it is, that it stays on the computer, and the branch. */}
          {/* The folder is said by the footer's dropdown (DIRECTION.md §9.5); its branch, when it is a repository, is one quiet line
              here, and a conversation picked up again keeps its card, which says so. */}
          {hasMachine && folder && picked?.resume && (
            <FolderCard
              folder={folder}
              resume={picked.resume}
              where={machine.mode === "linked" ? (machine.machine?.name ?? "your computer") : "this computer"}
              onClear={() => setPicked(null)}
              {...(engine ? { extra: <AlsoWorksIn identity={identity} folder={folder.path} value={dirs} onChange={setDirs} inCard /> } : {})}
            >
              {/* Only a repository has a branch to say: otherwise the card says where the folder is (an empty line here was a rule
                  with nothing under it). */}
              {cardBranch}
            </FolderCard>
          )}
          {linked && goal === linked && (
            <div className="composer-link-repo">
              <span>From a link. Read it before you send.</span>
              <button type="button" className="link-btn" onClick={() => setGoal("")}>
                Clear
              </button>
            </div>
          )}
          {/* A prompt link's repo that isn't on this computer yet: one press clones it, and the box is ready. */}
          {linkRepo && !pr && !issue && hasMachine && !picked && repoMissing === linkRepo && (
            <div className="composer-link-repo">
              <Icon name="gitFork" size={13} />
              <span>
                This task is for <b>{linkRepo}</b>, which isn't on this computer yet.
              </span>
              <button
                type="button"
                className="link-btn"
                style={{ whiteSpace: "nowrap" }}
                disabled={cloning}
                onClick={() => {
                  setCloning(true);
                  hostApi<{ folder: Picked["folder"] }>(identity, "/api/runner/clone", { method: "POST", body: JSON.stringify({ repo: linkRepo }) })
                    .then((r) => setPicked({ folder: r.folder }))
                    .catch((e) => setErr((e as Error).message))
                    .finally(() => setCloning(false));
                }}
              >
                {cloning ? "Cloning…" : `Clone ${linkRepo} here`}
              </button>
            </div>
          )}
          {pr && (
            <div className="fcard">
              <div className="fcard-top">
                <span className={`fcard-icon pr ${pr.state}`} aria-hidden>
                  <GitPullRequestIcon className="size-4" />
                </span>
                <div className="fcard-body">
                  <div className="fcard-head">
                    <span className="fcard-name" title={pr.title}>
                      <span className="fcard-num">#{pr.number}</span> {pr.title}
                    </span>
                    {pr.state !== "open" && <span className="fcard-kind">{pr.state === "merged" ? "Merged" : "Closed"}</span>}
                  </div>
                  <div className="fcard-path" title={`The agent reads the change.${pr.fork ? " It comes from a fork: it works on a copy of its branch." : ` What is committed goes to ${pr.head}, so it belongs to this pull request.`}`}>
                    <span className="fcard-where">{pr.repo}</span>
                    <span className="fcard-dot">·</span>
                    {pr.fork ? <span className="fcard-where">from a fork</span> : <span className="fcard-p">{pr.head}</span>}
                    {hasMachine && !folder && (
                      <button
                        type="button"
                        className="link-btn"
                        style={{ whiteSpace: "nowrap" }}
                        disabled={cloning}
                        onClick={() => {
                          setCloning(true);
                          hostApi<{ folder: Picked["folder"] }>(identity, "/api/runner/clone", { method: "POST", body: JSON.stringify({ repo: pr.repo }) })
                            .then((r) => setPicked({ folder: r.folder }))
                            .catch((e) => setErr((e as Error).message))
                            .finally(() => setCloning(false));
                        }}
                      >
                        {cloning ? "Cloning…" : `Clone ${pr.repo} here`}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
          {issue && (
            <div className="fcard">
              <div className="fcard-top">
              <span className="fcard-icon" aria-hidden>
                <CircleDotIcon className="size-4" />
              </span>
              <div className="fcard-body">
                <div className="fcard-head">
                  <span className="fcard-name" title={issue.title}>
                    <span className="fcard-num">#{issue.number}</span> {issue.title}
                  </span>
                  {issue.state === "closed" && <span className="fcard-kind">Closed</span>}
                </div>
                <div className="fcard-path" title="The agent reads it; the branch and pull request are named after it.">
                  <span className="fcard-where">{issue.repo}</span>
                  <span className="fcard-dot">·</span>
                  <span className="fcard-where">issue</span>
                  {/* Nothing picked yet and a machine to clone onto: the issue says which repo, so one press gets it. */}
                  {hasMachine && !folder && (
                    <button
                      type="button"
                      className="link-btn"
                      style={{ whiteSpace: "nowrap" }}
                      disabled={cloning}
                      onClick={() => {
                        setCloning(true);
                        hostApi<{ folder: Picked["folder"] }>(identity, "/api/runner/clone", { method: "POST", body: JSON.stringify({ repo: issue.repo }) })
                          .then((r) => setPicked({ folder: r.folder }))
                          .catch((e) => setErr((e as Error).message))
                          .finally(() => setCloning(false));
                      }}
                    >
                      {cloning ? "Cloning…" : `Clone ${issue.repo} here`}
                    </button>
                  )}
                </div>
              </div>
              </div>
            </div>
          )}
          <textarea
            ref={input}
            id="code-input"
            aria-label="Describe the change"
            autoFocus
            // Kept as it was sent while the session is being made: an edit now would not be what the agent is given.
            readOnly={busy}
            onPaste={pasteAttach(files, setFiles, setAttachNote)}
            rows={2}
            placeholder={placeholder}
            value={goal}
            onChange={(e) => {
              setGoal(e.target.value);
              grow(e.target);
              shortcuts.sync();
            }}
            onClick={shortcuts.sync}
            onBlur={shortcuts.close}
            onKeyUp={voice.keyUp}
            onKeyDown={(e) => {
              // ⌥ Space to talk, and Esc while it listens (VoiceMic.tsx).
              if (!busy && voice.keyDown(e)) return;
              // A list of commands, tools or files that is open takes the arrows, Enter and Escape.
              if (shortcuts.onKeyDown(e)) return;
              // ↑ in an empty box: what you asked before, in any session.
              if (!busy && walkAsks(e, e.currentTarget, askAt, (t) => setGoal(t))) return;
              // The project suggestion showing beside the folder: Tab takes it, as its ⇥ says.
              if (e.key === "Tab" && !e.shiftKey && !busy && hintTab.current?.()) return e.preventDefault();
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <VoiceLive v={voice} />
          <div className="composer-bar" data-voice={voice.phase.kind !== "idle" ? "" : undefined}>
            {/* While voice has something to say, it has the bar's left side (VoiceMic.tsx). */}
            <VoiceBar v={voice} />
            {/* One control for everything a run starts from: files, a folder
                you hand over, and the code already on your computer. A folder
                is a folder whoever works in it — a CLI opens it, and Friday's
                own agent borrows it from the computer, which is what makes the
                files, the terminal and the preview work. */}
            <AttachButton
              files={files}
              onChange={setFiles}
              onNote={setAttachNote}
              workspace={{
                identity,
                tool: engine || "claude",
                resume: picked?.resume,
                onPick: setPicked,
                onOpening: setOpening,
                onTool: (t) => ((chose.current = true), setEngine(t)),
                // In the app, it connects itself (the box says so); in a browser, straight to connecting this computer.
                ...(hasMachine ? {} : { onNeedsMachine: () => (window.fridayDesktop?.link ? setLinking(true) : connectThisComputer()) }),
              }}
            />
            {/* On Solo a saved agent rides on the coding tool: said here, and taken off with the cross. */}
            {solo && agentId && agents.some((a) => a.id === agentId) && (
              <button type="button" className="menu-pill agent-pill solo-agent" title="Its instructions go to your coding tool. Click to run without it." onClick={() => setAgentId("")}>
                <Icon name="agent" size={13} />
                <span>{agents.find((a) => a.id === agentId)!.name}</span>
                <Icon name="x" size={12} className="menu-pill-caret" />
              </button>
            )}
            {/* Who does the work and on which model are one decision, so one control: the agent, and the models that agent runs. At
                the left beside the +, never at the right by the mic (Arun, 2026-11-27: "move the model picker thing to the left again"). */}
            <AgentModelPicker
              route={route}
              engine={engine}
              // Friday Code is a choice too: not marking it let the next check of the computer switch back to a coding tool.
              onEngine={(t) => ((chose.current = true), t ? setEngine(t) : (setEngine(""), setAgentId("")))}
              model={model}
              // Choosing a model in the picker decides routing too, and is remembered: Auto turns it on, any other model off.
              onModel={(id) => (engine && canRoute(engine) && saveSmartRouting(id === "auto"), id !== "auto" && (pickedModel.current = id), setModel(id))}
              fridayModelId={fridayModelId}
              onFridayModel={(id) => (saveSmartRouting(id === "auto"), (choseModel.current = true), setFridayModelId(id))}
              fridayName={agents.find((a) => a.id === agentId)?.name ?? "Friday Code"}
              plan={plan}
              identity={identity}
              toolState={toolState}
              machineName={machine.machine?.name}
              // It's your tool on your plan, so every level is yours to pick here.
              effort={effortLevels.length ? { now: effort, options: effortLevels.map((e) => ({ value: e, label: ENGINE_EFFORT_INFO[e].label, title: ENGINE_EFFORT_INFO[e].blurb })), set: setEffort } : null}
              accounts={accountChoice}
            />
            {/* Which of its accounts, for a tool with more than one on the computer: each with how much of it is used. */}
            {/* What the agent may do without asking: read and propose, ask before it runs a command, or run freely. Applies to whichever agent is chosen. */}
            {/* Full access said as what it is: a shield (Arun, 2026-11-16: "add like a shield or something next to the full access
                text… and get rid of the secondary texts too"), in neutral ink since the colour pass (2026-12-06), amber being for
                needs you only. Each choice its icon, its name alone; what each means is in its tip. */}
            <MenuButton
              className={`agent-pill mode-pill${mode === "full" ? " mode-full" : ""}`}
              label="Permissions"
              text={MODE_NAME[mode]}
              // Each choice wears its icon on the pill, as the chat composer's mode button does (SPEC chat-composer).
              mark={<Icon name={MODE_ICON[mode]} size={16} />}
              above
              items={() => [
                { heading: "Permissions" },
                ...(["plan", "edits", "full"] as EngineMode[]).map((m) => ({
                  label: MODE_NAME[m],
                  icon: MODE_ICON[m],
                  // Codex and Cursor cannot ask about one command at a time, so for them Manual asks once for the whole turn.
                  disabled: !!cannot(m),
                  title: cannot(m) ?? (m === "edits" && (engine === "codex" || engine === "cursor") ? "Asks you before any turn that changes something." : MODE_BLURB[m]),
                  checked: mode === m,
                  onSelect: () => setMode(m),
                })),
              ]}
            />
            {!busy && <VoiceButton v={voice} kind="home" />}
            <button
              className="send"
              type="submit"
              disabled={!goal.trim() || busy || blocked || opening || cloning}
              aria-label="Start the run"
              // A new session starts from what it is asked to do, so files alone don't start one: said, rather than a grey arrow.
              title={blockedWhy || (opening || cloning ? "Opening the folder you picked" : !goal.trim() && files.length ? "Say what to do with the files you attached" : undefined)}
            >
              {busy ? <span className="spinner" /> : <Icon name="arrowUp" size={17} />}
            </button>
          </div>
        </div>
      </form>
        {/* Where it works, on a thin card of its own under the box (Arun, 2026-11-08: "add a rounded card thing below, thin but
            good size under the input chat where the new folder button thing will go"): the picker of folders behind it, the line
            that said "No folder picked: … Choose a folder" its title. Picked, the cross beside it takes it off again. */}
        {hasMachine && (
          <div className="composer-below">
            <StartPills
              identity={identity}
              folder={folder}
              bare={bare}
              dirs={dirs}
              onDirs={setDirs}
              recents={recents}
              start={start}
              fixed={pr?.head ? `#${pr.number} ${pr.title}` : undefined}
              noBranch={!!picked?.resume}
              none={
                files.some((f) => f.folder)
                  ? // A folder's copy attached is not a folder picked (2026-10-28 QA).
                    `${toolName || "The agent"} starts in a new project folder, with your copy of “${files.find((f) => f.folder)!.folder}” attached to the message. Choose a folder to work in it instead.`
                  : `No folder picked: ${toolName || "the agent"} starts in a new project folder. Choose one.`
              }
              onFolder={(f) => ((tookOff.current = !f || f === "none"), setBare(f === "none"), setErr(""), setPicked(f && f !== "none" ? { folder: f } : null))}
              onOpening={setOpening}
              onThread={(t) => onStart(t.sid, t.invite)}
              onDone={() => input.current?.focus()}
            />
            {hintOn && goal.trim() && (
              <Suspense fallback={null}>
                <ProjectHintBox identity={identity} text={goal} recents={recents} current={folder?.path ?? null} tab={hintTab} onApply={applyHint} busy={cloning || opening} />
              </Suspense>
            )}
            {/* The sandbox (runner/sandbox.ts), at the right of where it works (Arun, 2026-11-30: "put the docker thing where the like folder
                picker thing is under the input chat and place it to the right side"): for the tools its image has. */}
            {/* Work in (spec 32 section 5.1, work-in.tsx): this folder, a new worktree, a container, or another of your computers. */}
            {/* The Sandbox pill back at the right (Arun, 2026-12-16: "this is confusing bring back sandbox thing we had before and place
                it to the right side"): Off works in the folder on this computer; Docker sandbox boxes it (a worktree of a repository). On
                another computer (Runs on, above the box) it works in its own worktree there, so there is nothing to pick. */}
            {hasMachine && !pr && sandboxable && workIn.kind !== "machine" && (
              <MenuButton
                className={`where-pill sandbox-pill${sandboxed ? " on" : " off"}`}
                label="Sandbox"
                text={sandboxed ? (where.network ? "Sandbox" : "Sandbox · offline") : "Sandbox off"}
                mark={<Icon name="box" size={16} />}
                items={() => [
                  { heading: "Sandbox" },
                  { label: "Off", icon: "server", checked: !where.sandbox, title: "Runs in the folder on this computer, as your own tools do.", onSelect: () => (keepWorkIn({ kind: "folder" }), setWorkIn({ kind: "folder" })) },
                  { label: "Docker sandbox", icon: "box", checked: where.sandbox, title: "Only this folder is mounted. Your keys and sign-ins stay outside; the tool signs in with its own token.", onSelect: () => setWhere((w) => ({ ...w, sandbox: true })) },
                  ...(where.sandbox ? [{ heading: "" } as const, { label: "Internet access", icon: "globe" as const, multi: true, checked: where.network, sub: where.network ? "It can install packages and call APIs" : "Cut off: only its folder, no web", onSelect: () => setWhere((w) => ({ ...w, network: !w.network })) }] : []),
                ]}
              />
            )}
          </div>
        )}
      {behind && <p className="cw-under">{behind}</p>}
      {/* Its own panel while Sandbox is on, gone when it's off (SandboxPanel.tsx): Docker, sign-in, the sandboxes there are. */}
      {hasMachine && sandboxed && (
        <Suspense fallback={null}>
          <SandboxPanel identity={identity} folder={folder?.path ?? null} tool={engine || null} recents={recents} starting={busy} network={where.network} onNetwork={() => setWhere((w) => ({ ...w, network: !w.network }))} />
        </Suspense>
      )}

      {(engine || folder || picked) && !(hasMachine && folder && !(engine && tool && (!tool.path || tool.loggedIn === false))) && (
        <div className="code-ws">
          {machine.mode === "checking" ? (
            <p className="muted small">Looking for your computer…</p>
          ) : hasMachine ? (
            <>
              {/* Not while no tool at all is ready: the card over the box says so already, with Set up (a second, red line under the
                  box said the same thing again; 2026-11-01, the first-run pass). */}
              {engine && tool?.path && tool.loggedIn === false && machine.tools.some((t) => t.path && t.loggedIn !== false && !t.unavailable) && (
                <p role="alert" className="error small">
                  {toolName} is signed out on this computer.{" "}
                  <button type="button" className="link-btn" disabled={signing?.busy} onClick={() => void signIn()}>
                    {signing?.busy ? "Opening…" : `Sign in to ${toolName}`}
                  </button>
                  {signing?.url && (
                    <>
                      {" · "}
                      <a className="link-btn" href={signing.url} target="_blank" rel="noreferrer">
                        Finish signing in
                      </a>
                    </>
                  )}
                  {signing?.command && <> Run this in a terminal there: <code>{signing.command}</code></>}
                  {signing?.error && <> {signing.error}</>}
                </p>
              )}
              {engine && tool && !tool.path && (
                <p role="alert" className="error small">
                  {ENGINE_NAMES[engine]} isn't installed on {machine.mode === "linked" ? machine.machine?.name : "this computer"}.{" "}
                  {/* Never a dead end: the other agent in the menu can do this
                      job in the same folder, it just can't run anything. */}
                  {!solo && (
                    <button type="button" className="link-btn" onClick={() => setEngine("")}>
                      Use Friday Code instead
                    </button>
                  )}
                </p>
              )}
              {/* No folder: said by the folder in the box's footer, whose title has what this line said (DIRECTION.md §9.5). */}
              {/* The grant is on the summary now, as a pill beside the
                  folder: a whole line of amber prose under every session is
                  a line nobody reads by the third time. */}
            </>
          ) : (
            <>
              {/* The desktop app connects its own computer. Somebody without
                  one still has a way to work: a folder attached in the
                  composer is a working copy Friday's agent can read and edit. */}
              <NoMachine />
              {engine && !solo && (
                <p className="muted small">
                  No machine?{" "}
                  <button type="button" className="link-btn" onClick={() => setEngine("")}>
                    Friday Code
                  </button>{" "}
                  can work on a folder you attach here — reading, searching and editing it. It can't run anything, which is what a machine is for.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {linking && <LinkDialog onClose={() => setLinking(false)} />}

      {resumeNote && <p className="muted small attach-note" role="status">{resumeNote}</p>}
      {/* Said with a project picked too: a file over the limit was left out there without a word (the app pass, start-4). */}
      {attachNote && <p className="muted small attach-note" role="status">{attachNote}</p>}
      {(err || (nudged && blockedWhy)) && <p role="alert" className="error">{err || blockedWhy}</p>}
      {/* On your plate (Plate.tsx): your issues, reviews asked of you, your PRs with red CI or comments, a broken main. Part of the
          quick start, quiet, nothing when there is nothing (Arun, 2026-12-09). */}
      {isLocal() && recents.some((r) => r.park) && (
        <Suspense fallback={null}>
          <ParkedRows recents={recents} />
        </Suspense>
      )}
      {isLocal() && hasMachine && (
        <Suspense fallback={null}>
          <Plate identity={identity} tool={engine} mode={mode} onRows={setPlateUrls} />
        </Suspense>
      )}


      {/* The sample runs Friday's own agent: Team's, or on Solo the person's own model. */}

      {/* Someone new: the things that show what Friday is for, one press each (GettingStarted.tsx). In both editions, the hosted
          service following the local build (Arun, 2026-11-04); "Since you left" below still says what happened while away. */}
      {/* Today (Today.tsx): last night's queue, work found in your repos, and Tonight, with the box's coding tool. Local edition only: it runs on this computer. */}
      {/* Friday is on iPhone: the TestFlight code and the way to pair, until a phone pairs or it is put away (PhoneAppCard.tsx). In
          both builds since v0.4.15 (Arun, 2026-12-09: "set everything even the phone stuff so users can use it"). */}
      {/* Retired after the first session started once it was seen (phone-app.ts phoneCardRetired; the 2026-12-09 audit's fix 12). */}
      {isLocal() && !phoneCardRetired(cardSeenAt(), recents.filter((r) => !isTeamSid(r.sid)).map((r) => r.openedAt)) && (
        <Suspense fallback={null}>
          <PhoneAppCard />
        </Suspense>
      )}
      {isLocal() && <TodayCard hide={plateUrls} identity={identity} tool={engine || ""} mode={mode} fullAccess={mode === "full"} model={model} box={{ account, accounts: tool?.accounts, effort, levels: effortLevels }} />}
      <Suspense fallback={null}>
        <GettingStarted recents={recents} onPickFolder={() => setTimeout(() => document.querySelector<HTMLButtonElement>(".cw-where .cw-drop")?.click(), 0)} />
      </Suspense>
      {/* The morning brief or evening wrap-up across everything, then what happened in each session while you were away. */}
      <Suspense fallback={null}>
        <DailyBriefCard />
      </Suspense>
      {/* Every goal you set, at risk first (goals.ts). */}
      {/* Every agent's finished work, proven first, one press from shipped (ready.ts). */}
      <Suspense fallback={null}>
        <GoalsCard identity={identity} />
      </Suspense>
      {/* What happened while you were away, before what you might do next. */}

      {/* No Right now or Your year under the box (Arun, 2026-11-20: "get rid of this", "get rid of the right now section too"): the
          sidebar and the Agent Board say what each agent is doing. */}
    </div>
  );
}

export type { Picked, CliSession, FolderInfo };


/** "No computer connected": a dialog like the rest, with Escape and the focus kept in it (it had neither). */
function LinkDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose, null, { trap: true });
  return (
    <div className="overlay">
      <div className="modal link-modal" ref={ref} role="dialog" aria-modal="true" aria-labelledby="link-modal-title">
        <div className="pop-head">
          <h2 id="link-modal-title">No computer connected</h2>
          <button type="button" className="icon-btn tiny" aria-label="Close" onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </div>
        <p className="muted small">Connect it to see your repositories.</p>
        <NoMachine />
      </div>
    </div>
  );
}
