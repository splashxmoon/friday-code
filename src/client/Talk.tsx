import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool } from "../types.js";
import { FALLS_BACK, refusedLine, type HearEvent } from "../hear-pick.js";
import { applyPick, fixTakers, keepInThread, mergeJobs, moveJob, placeJobs, settledSplit, threadMessage, threadPlan, turnOver, type TalkJob, type TalkThread, type TalkWhere } from "../talk.js";
import type { MateLike } from "../beside.js";
import { EngineMark } from "./BrandMarks.js";
import { Icon } from "./icons.js";
import { Face } from "./Teammates.js";
import { canOpenMicSettings, loud, openMicSettings, startHearing, type Hearing } from "./talk-hear.js";
import { modelStatus, startDownload } from "./voice.js";
import { voicePrefs } from "./voice-prefs.js";
import { clock, mb } from "./voice-text.js";
import "./talk.css";

/**
 * Talk to Friday (src/talk.ts; design A, "voice well", Arun 2026-12-20: "nicer and simpler... no talking back and all it does is
 * confirm and split up the jobs"): the box turned into a quiet well of voice bars with the time, your words large (muted while still
 * being heard), a one-line count of the jobs, the jobs with who takes each, and one button. The microphone stays open the whole time;
 * each pause of about a second splits what you have said so far into jobs, without a word back. Nothing starts until the button;
 * Esc ends the talk and starts nothing.
 */

export type TalkMate = MateLike & { look?: string | null; role?: string | null };

export interface TalkProps {
  projects: { name: string; path: string; branch?: string }[];
  /** The box's project and coding tool: who takes a job the model gave nobody (or nobody here). */
  project: string;
  tools: EngineTool[];
  toolNow: EngineTool | "";
  mates: TalkMate[];
  lead?: string;
  /** The threads working now, for the reply's context. */
  sessions: { title: string; tool?: string; project?: string }[];
  /** The words the hearing should expect (talk.ts talkWords). */
  words: string[];
  /** Ends the talk (✕, Esc): nothing is started. */
  onEnd: () => void;
  /** Start jobs: each job started as the box starts a task. Says what went wrong, or null when all started. */
  /** Starts these jobs; `went` is told of each that did, so a try again after a failure never starts it twice. */
  onStart: (jobs: TalkJob[], went?: (job: TalkJob) => void) => Promise<string | null>;
  /** Change who takes a job: the box's own pick panel, opened under the job's taker. */
  /** Who takes a job (and, in a thread, where it goes: the menu's "In this thread" / "As a new thread"). */
  pickWho: (from: HTMLElement, job: TalkJob, set: (who: TalkJob["who"]) => void, move?: (where: TalkWhere) => void) => void;
  /** The pick panel when it is open, drawn under the jobs. */
  picker?: ReactNode;
  /**
   * Opened from a coding thread's box: the thread it is inside. Its jobs stay with the agent here unless you name another taker, and
   * the end button sends them to it as one message (onSend), starting only the others (onStart).
   */
  thread?: TalkThread;
  /** Sends the thread's jobs as one message, the way a typed one is sent. Says what went wrong, or null when it went. */
  onSend?: (text: string) => Promise<string | null>;
}

type Phase = "starting" | "listening" | "offer" | "downloading" | "stopped";

/** How many bars the well draws. */
const BARS = 18;
/** Voice within this long counts as talking now: the well says Listening, else Paused. */
const VOICE_MS = 700;
/** This long open with no words at all: the well says so. */
const SILENT_MS = 8000;

/** Something in the way, in amber, with the one thing to do about it. */
type Problem = { kind: "cant-hear" | "silent" | "no-answer" | "stopping"; text: string; sub?: string };

export function Talk(p: TalkProps) {
  const [phase, setPhase] = useState<Phase>("starting");
  const [heard, setHeard] = useState<{ settled: string; live: string }>({ settled: "", live: "" });
  const [jobs, setJobs] = useState<TalkJob[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [offer, setOffer] = useState<{ bytes: number; got?: number } | null>(null);
  const [starting, setStarting] = useState(false);
  const [now, setNow] = useState(0);
  /** The engine has given its first level or word: the mic is really open. */
  const [opened, setOpened] = useState(false);
  /** Voice heard just now. */
  const [voice, setVoice] = useState(false);
  /** An ask is out, and the coding tool answering it. */
  const [splitting, setSplitting] = useState<string | null>(null);
  /** The rows to glide in, flash once, or fold away. */
  const [anim, setAnim] = useState<{ added: Set<string>; changed: Set<string>; gone: TalkJob[] }>({ added: new Set(), changed: new Set(), gone: [] });
  /** After the button: the one line that says what went, before the talk closes. */
  const [done, setDone] = useState("");
  const t0 = useRef(performance.now());

  // What the running parts need now, read from callbacks that outlive a render.
  const live = useRef({ p, jobs });
  live.current = { p, jobs };
  const hearing = useRef<Hearing | null>(null);
  /** Each hearing's number: what an older one still says is not heard. */
  const gen = useRef(0);
  /** What earlier hearings in this talk heard (a helper that ended by itself is started again, and its words kept). */
  const committed = useRef("");
  /** What this hearing has heard so far: its words are cumulative. */
  const heardText = useRef("");
  /** What was last split into jobs. */
  const asked = useRef("");
  const lastChange = useRef(0);
  const lastLoud = useRef(0);
  const sawLevel = useRef(false);
  const openedRef = useRef(false);
  /** The mic's level now, for the well's bars. */
  const level = useRef(0);
  const whisperOnly = useRef(false);
  const asking = useRef<AbortController | null>(null);
  const over = useRef(false);
  /** When this hearing started, and how many in a row ended at once with nothing heard: a mic that won't stay open is said, not retried forever. */
  const begun = useRef(0);
  const quickEnds = useRef(0);
  /** Jobs the person dropped: a later list from the model doesn't bring them back. */
  const dropped = useRef<string[]>([]);

  const all = () => [committed.current, heardText.current].filter(Boolean).join(" ").trim();
  const open = () => {
    if (openedRef.current) return;
    openedRef.current = true;
    setOpened(true);
  };

  const sink = (n: number) => (e: HearEvent) => {
    if (n !== gen.current || over.current) return;
    const at = performance.now();
    switch (e.type) {
      case "ready":
        lastChange.current = lastLoud.current = at;
        return setPhase("listening");
      case "partial": {
        if (e.text === heardText.current) return;
        open();
        const before = all();
        heardText.current = e.text;
        setHeard(settledSplit(before, all()));
        lastChange.current = at;
        setProblem((x) => (x?.kind === "silent" ? null : x));
        return;
      }
      case "level":
        open();
        sawLevel.current = true;
        level.current = e.value;
        if (loud(e.value)) lastLoud.current = at;
        return;
      case "final":
      case "end":
        // The helper stopped by itself (its time is up, or it ended a quiet recognition): its words are kept and it hears on.
        if (e.type === "final" && e.text) heardText.current = e.text;
        committed.current = all();
        heardText.current = "";
        setHeard({ settled: committed.current, live: "" });
        if (e.type !== "end") return;
        quickEnds.current = at - begun.current < 1500 && !committed.current ? quickEnds.current + 1 : 0;
        if (quickEnds.current >= 3) {
          hearing.current = null;
          setPhase("stopped");
          return setProblem({ kind: "stopping", text: "The microphone keeps stopping" });
        }
        void Promise.resolve().then(() => listen());
        return;
      case "error":
        if (e.code === "model") {
          let bytes = 0;
          try {
            bytes = (JSON.parse(e.message) as { bytes?: number }).bytes ?? 0;
          } catch {
            // Said in words, not numbers.
          }
          if (bytes) return (setOffer({ bytes }), setPhase("offer"));
          setPhase("stopped");
          return setNote({ text: e.message || "Voice couldn't start on this computer.", bad: true });
        }
        // No microphone, or the microphone refused to Friday: said in the well, with the system's settings one press away.
        if (e.code === "mic" || e.code === "mic-denied") {
          // Nothing more from this hearing: its end must not start it again over what is said here.
          gen.current++;
          hearing.current?.cancel();
          hearing.current = null;
          setPhase("stopped");
          return setProblem({ kind: "cant-hear", text: "Friday can't hear you", sub: refusedLine(e.code, e.message) });
        }
        // The system's engine refused (speech recognition off, a language it can't do on this computer): Whisper hears from here on.
        if (FALLS_BACK.has(e.code) && !whisperOnly.current) {
          whisperOnly.current = true;
          setNote({ text: refusedLine(e.code, e.message) });
          return void Promise.resolve().then(() => listen());
        }
        gen.current++;
        hearing.current?.cancel();
        hearing.current = null;
        setPhase("stopped");
        return setProblem({ kind: "cant-hear", text: "Friday can't hear you", sub: refusedLine(e.code, e.message) });
    }
  };

  const listen = useCallback(async () => {
    if (over.current) return;
    hearing.current?.cancel();
    hearing.current = null;
    const n = ++gen.current;
    heardText.current = "";
    level.current = 0;
    sawLevel.current = false;
    begun.current = performance.now();
    const h = await startHearing({ language: voicePrefs().language, words: live.current.p.words, whisperOnly: whisperOnly.current }, sink(n));
    if (n !== gen.current || over.current) return h.cancel();
    hearing.current = h;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** The jobs as they are now, changed by hand (a taker picked, a question answered, a job dropped). */
  const byHand = (next: TalkJob[], changed: string[] = []) => {
    setAnim((a) => ({ added: new Set(), changed: new Set(changed), gone: a.gone }));
    setJobs(next);
  };

  /** What you have said so far, split into jobs: the whole list back, nothing said. A newer split takes the place of one under way. */
  const ask = async (text: string) => {
    const { p: props } = live.current;
    asking.current?.abort();
    const ctl = new AbortController();
    asking.current = ctl;
    setSplitting(props.toolNow ? ENGINE_NAMES[props.toolNow] : "your coding tool");
    setProblem((x) => (x?.kind === "no-answer" ? null : x));
    let failed = "";
    let tool = props.toolNow ? ENGINE_NAMES[props.toolNow] : "Your coding tool";
    try {
      const r = await fetch("/api/talk/reply", {
        method: "POST",
        credentials: "same-origin",
        signal: ctl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          turns: [{ who: "you", text }],
          jobs: live.current.jobs,
          tool: props.toolNow,
          projects: props.projects.map((x) => ({ name: x.name, ...(x.branch ? { branch: x.branch } : {}) })),
          mates: props.mates.map((m) => ({ name: m.name, ...(m.role ? { lane: m.role.split("\n")[0] } : {}) })),
          tools: props.tools.map((t) => ENGINE_NAMES[t]),
          sessions: props.sessions,
          ...(props.thread ? { thread: props.thread } : {}),
        }),
      });
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || "");
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let got: { jobs: TalkJob[]; listed: boolean } | null = null;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buf += dec.decode(value, { stream: true });
        for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
          const chunk = buf.slice(0, i).replace(/^data: /, "");
          buf = buf.slice(i + 2);
          let e: { type?: string; name?: string; error?: string; jobs?: TalkJob[]; listed?: boolean };
          try {
            e = JSON.parse(chunk);
          } catch {
            continue;
          }
          if (e.type === "tool" && e.name) (tool = e.name), !ctl.signal.aborted && setSplitting(e.name);
          else if (e.type === "done") got = { jobs: e.jobs ?? [], listed: !!e.listed };
          else if (e.type === "error") failed = e.error || "x";
        }
      }
      if (ctl.signal.aborted) return;
      if (got?.listed) {
        // In a thread, a job leaves the agent here only for a taker you handed it to: before the takers are made real (a tool the
        // model chose by itself never reaches the box's fallbacks), and after (a fallback never moves one off this thread).
        const said = [text];
        const mine = props.thread ? keepInThread(got.jobs, props.thread, said) : got.jobs;
        const fixed = fixTakers(mine, { tools: props.tools.map((t) => ENGINE_NAMES[t]), defaultTool: props.toolNow ? ENGINE_NAMES[props.toolNow] : "", mates: props.mates, projects: props.projects.map((x) => x.name), defaultProject: props.project, ...(props.lead ? { lead: props.lead } : {}) });
        const next = props.thread ? keepInThread(fixed, props.thread, said) : fixed;
        // Matched to the rows as they are now (by id, else a like title): the person's own picks stay theirs.
        const m = mergeJobs(live.current.jobs, next, dropped.current);
        const kept = new Set(m.jobs.map((j) => j.id));
        const gone = live.current.jobs.filter((j) => j.id && !kept.has(j.id));
        setAnim({ added: new Set(m.added), changed: new Set(m.changed), gone });
        if (gone.length) setTimeout(() => setAnim((a) => ({ ...a, gone: a.gone.filter((g) => !gone.includes(g)) })), 280);
        setJobs(m.jobs);
      } else if (!got) failed ||= "x";
    } catch (e) {
      if (ctl.signal.aborted) return;
      failed = (e as Error).message || "x";
    }
    if (asking.current !== ctl) return;
    asking.current = null;
    setSplitting(null);
    if (failed) setProblem({ kind: "no-answer", text: `${tool} didn't answer`, ...(failed !== "x" ? { sub: failed } : {}) });
  };

  const stopAll = () => {
    over.current = true;
    gen.current++;
    hearing.current?.cancel();
    hearing.current = null;
    asking.current?.abort();
  };

  const end = useCallback(() => {
    stopAll();
    live.current.p.onEnd();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Started on open; let go on close.
  useEffect(() => {
    void listen();
    return stopAll;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The clock, whether you are talking now, the silence at the start, and the pause that splits what you have said so far into
  // jobs. The microphone stays open.
  useEffect(() => {
    const t = setInterval(() => {
      const at = performance.now();
      setNow(at - t0.current);
      if (over.current || !hearing.current) return;
      const said = all();
      const since = sawLevel.current ? at - lastLoud.current : at - lastChange.current;
      setVoice(openedRef.current && since < VOICE_MS);
      if (!said && openedRef.current && at - t0.current > SILENT_MS) setProblem((x) => x ?? { kind: "silent", text: "No words heard yet", sub: "Check the microphone is the one you're talking into." });
      if (!said || said === asked.current) return;
      const still = at - lastChange.current;
      const quiet = sawLevel.current ? at - lastLoud.current : still;
      if (turnOver({ heard: said, quietMs: quiet, stillMs: still })) {
        asked.current = said;
        setHeard({ settled: said, live: "" });
        void ask(said);
      }
    }, 100);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc ends the talk, from anywhere in the box (a pick panel or menu open takes its own Esc first).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      end();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [end]);

  const download = () => {
    setPhase("downloading");
    void startDownload().then(
      () => {
        const poll = setInterval(() => {
          void modelStatus().then((s) => {
            if (over.current) return clearInterval(poll);
            if (s.ready) return (clearInterval(poll), setOffer(null), setPhase("starting"), void listen());
            if (s.got === undefined) return (clearInterval(poll), setPhase("offer"), setNote({ text: s.error || "The download stopped. Try again.", bad: true }));
            setOffer({ bytes: s.bytes, got: s.got });
          }, () => {});
        }, 700);
      },
      (e: Error) => (setPhase("offer"), setNote({ text: e.message, bad: true })),
    );
  };

  const questions = jobs.filter((j) => j.ask).length;

  const startJobs = async () => {
    if (!jobs.length || starting || questions) return;
    setStarting(true);
    stopAll();
    let err: string | null = null;
    let said = "";
    if (p.thread && p.onSend) {
      // In a thread: its jobs to the agent here as one message first, then the others each as their own thread. What went is off
      // the list, so a try again never sends it twice.
      const plan = threadPlan(jobs, p.thread);
      if (plan.mine.length) err = await p.onSend(threadMessage(plan.mine));
      if (!err && plan.mine.length) setJobs(plan.others);
      if (!err && plan.others.length) err = await p.onStart(plan.others, (j) => setJobs((now) => now.filter((x) => x !== j && !(x.id && x.id === j.id))));
      said = plan.sent;
    } else {
      err = await p.onStart(jobs);
      said = `Started ${jobs.length === 1 ? "1 job" : `${jobs.length} jobs`}`;
    }
    setStarting(false);
    if (!err) {
      // One line that says what went, for a moment, then the talk closes.
      setDone(said);
      setTimeout(() => p.onEnd(), 1500);
      return;
    }
    over.current = false;
    setNote({ text: err, bad: true });
    setPhase("starting");
    void listen();
  };

  const tryAgain = () => {
    if (!problem) return;
    if (problem.kind === "no-answer") return void ask(asked.current || all());
    if (problem.kind === "stopping") {
      quickEnds.current = 0;
      setProblem(null);
      setPhase("starting");
      return void listen();
    }
    if (problem.kind === "cant-hear") void openMicSettings();
  };

  if (done)
    return (
      <div className="tk tk-sent" role="region" aria-label="Talk to Friday">
        <p className="tk-sent-line" role="status" aria-live="polite">
          <Icon name="check" size={14} />
          <span>{done}</span>
        </p>
      </div>
    );

  // The button: Start N jobs from the quick start box; in a thread, Send to <tool>, or Send and start N with jobs for others too.
  // While a question is open it waits for the answer.
  const plan = p.thread ? threadPlan(jobs, p.thread) : null;
  // In a thread, each job with where it goes (placeJobs): what the rows show, and what a change by hand starts from, so moving one
  // never shifts where the others go.
  const shown = p.thread ? placeJobs(jobs, p.thread) : jobs;
  const placed = () => (p.thread ? placeJobs(live.current.jobs, p.thread) : live.current.jobs);
  const move = (i: number, where: TalkWhere) => {
    const all = placed();
    const j = all[i];
    if (!j || !p.thread) return;
    byHand(all.map((x, k) => (k === i ? moveJob(x, where, p.thread!) : x)), j.id ? [j.id] : []);
  };
  const endLabel = starting ? (plan?.mine.length ? "Sending…" : "Starting…") : questions ? "Answer to start" : plan ? plan.label : jobs.length > 1 ? `Start ${jobs.length} jobs` : "Start jobs";
  const listening = phase === "listening" && opened;
  // The well's one state, in words: what the person reads at a glance and a screen reader hears when it changes.
  const well: { key: string; word: string; tail?: string } = problem
    ? { key: "problem", word: problem.text }
    : phase === "offer" || phase === "downloading"
      ? { key: "starting", word: phase === "downloading" ? `Downloading ${offer?.got && offer.bytes ? Math.round((offer.got / offer.bytes) * 100) : 0}%` : "Hearing needs a download" }
      : !opened || phase === "starting"
        ? { key: "starting", word: "Starting the mic" }
        : voice || !all()
          ? { key: "listening", word: "Listening" }
          : splitting
            ? { key: "splitting", word: "Splitting into jobs", tail: splitting }
            : { key: "paused", word: "Paused", tail: "keep talking any time" };
  const action = problem?.kind === "no-answer" || problem?.kind === "stopping" ? "Try again" : problem?.kind === "cant-hear" && canOpenMicSettings() ? "Open mic settings" : "";

  return (
    <div className="tk" role="region" aria-label="Talk to Friday">
      <div className={`tk-well is-${well.key}`}>
        <span className="tk-rec" aria-hidden="true" />
        <span className="tk-state" aria-live="polite">
          <b>{well.word}</b>
          {well.tail && <span className="tk-state-tail"> · {well.tail}</span>}
        </span>
        {!problem && <VoiceBars level={level} on={listening && well.key === "listening"} />}
        {problem ? (
          action ? (
            <button type="button" className="tk-well-act" onClick={tryAgain}>
              {action}
            </button>
          ) : null
        ) : (
          <span className="tk-time" aria-hidden="true">
            {opened ? clock(now) : ""}
          </span>
        )}
      </div>
      {problem?.sub && <p className="tk-problem-sub">{problem.sub}</p>}

      <div className="tk-said">
        <p className={`tk-words${heard.settled || heard.live ? "" : " empty"}`} aria-label="What you are saying">
          {heard.settled || heard.live ? (
            <>
              {heard.settled}
              {heard.settled && heard.live ? " " : ""}
              {heard.live && <span className="tk-live">{heard.live}</span>}
            </>
          ) : phase === "offer" || phase === "downloading" ? (
            "Hearing needs Friday's speech model on this computer."
          ) : (
            "Say what you want worked on, and who should take it."
          )}
        </p>
        {note && (
          <p className={`tk-msg${note.bad ? " bad" : ""}`} role={note.bad ? "alert" : "status"}>
            {note.text}
          </p>
        )}
        {(phase === "offer" || phase === "downloading") && offer && (
          <div className="tk-offer">
            <span>A one-time {mb(offer.bytes)} download, then it works offline.</span>
            <button type="button" className="btn small" disabled={phase === "downloading"} onClick={download}>
              {phase === "downloading" ? "Downloading…" : "Download"}
            </button>
          </div>
        )}
      </div>

      {jobs.length > 0 && (
        <p className="tk-count">
          <Icon name="check" size={13} />
          <span>
            {plan ? plan.count : jobs.length === 1 ? "1 job" : `${jobs.length} jobs`}
            {questions > 0 && <span className="tk-count-q"> · {questions === 1 ? "1 question" : `${questions} questions`}</span>}
          </span>
        </p>
      )}
      <ul className="tk-jobs" aria-label="Jobs so far">
        {shown.map((j, i) => {
          const tool = j.who.kind === "tool" ? ENGINE_TOOLS.find((t) => ENGINE_NAMES[t] === j.who.name) : undefined;
          const mate = j.who.kind === "mate" ? p.mates.find((m) => m.name === j.who.name) : undefined;
          const key = j.id ?? `${j.title}-${i}`;
          const whoQ = j.ask?.options.some((o) => o.pick.who || o.pick.split);
          return (
            <li key={key} className={`tk-job${j.id && anim.added.has(j.id) ? " fresh" : ""}${j.id && anim.changed.has(j.id) ? " changed" : ""}${j.ask ? " asking" : ""}`}>
              <div className="tk-job-row">
                <span className="tk-job-t" title={j.task || j.title}>
                  {j.title}
                </span>
                {p.thread && j.where && !j.ask && (
                  <button
                    type="button"
                    className={`tk-where is-${j.where}`}
                    title={j.where === "here" ? `In this thread: sent to ${p.thread.tool} here. Press for a new thread` : "A new thread of its own, beside this one. Press to keep it in this thread"}
                    aria-label={`${j.title}: ${j.where === "here" ? "in this thread" : "as a new thread"}. Change where it goes`}
                    onClick={() => move(i, j.where === "here" ? "new" : "here")}
                  >
                    <Icon name={j.where === "here" ? "message" : "gitFork"} size={12} />
                    <span>{j.where === "here" ? "Here" : "New thread"}</span>
                  </button>
                )}
                {j.ask ? (
                  <span className="tk-who tk-who-q">{whoQ ? "Who takes it?" : "Which one?"}</span>
                ) : (
                  <button
                    type="button"
                    className={`tk-who${tool || mate ? " has-mark" : ""}`}
                    title={`${j.who.name}${j.project ? ` · ${j.project}` : ""}`}
                    aria-label={`${j.title}: ${j.who.name}${j.project ? ` in ${j.project}` : ""}. Change who takes it`}
                    onClick={(e) =>
                      p.pickWho(
                        e.currentTarget,
                        j,
                        (who) => byHand(placed().map((x, k) => (k === i ? { ...x, who, project: who.kind === "mate" ? "" : x.project || p.project, ...(p.thread && x.where === "here" && (who.kind === "mate" || who.name !== p.thread.tool) ? { where: "new" as const } : {}), locked: true } : x)), j.id ? [j.id] : []),
                        p.thread ? (where) => move(i, where) : undefined,
                      )
                    }
                  >
                    {tool ? <EngineMark tool={tool} size={13} /> : mate ? <Face seed={mate.look ?? mate.name} size={16} /> : null}
                    <span>{j.who.name}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="tk-drop"
                  aria-label={`Drop ${j.title}`}
                  title="Drop this job"
                  onClick={() => {
                    dropped.current.push(j.id ?? "", `title:${j.title}`);
                    byHand(placed().filter((_, k) => k !== i));
                  }}
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
              {j.ask && (
                <div className="tk-q" role="group" aria-label={j.ask.q}>
                  <p>{j.ask.q}</p>
                  <div className="tk-q-o">
                    {j.ask.options.map((o, k) => (
                      <button key={k} type="button" onClick={() => j.id && byHand(applyPick(live.current.jobs, j.id, k, p.project), [j.id])}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {anim.gone.map((j) => (
          <li key={`gone-${j.id}`} className="tk-job gone" aria-hidden="true">
            <div className="tk-job-row">
              <span className="tk-job-t">{j.title}</span>
            </div>
          </li>
        ))}
      </ul>
      {p.picker}

      <div className="tk-end">
        <button type="button" className="tk-cancel" onClick={end} aria-label="Cancel the talk">
          <kbd>Esc</kbd> <span className="tk-cancel-w">to cancel</span>
        </button>
        <button type="button" className="tk-start" disabled={!jobs.length || starting || questions > 0} onClick={() => void startJobs()}>
          {endLabel}
        </button>
      </div>
    </div>
  );
}

/**
 * The well's voice bars: thin, rounded, rising and falling with the mic's level, each a little out of step with its neighbours, and
 * dots while you pause. Drawn straight onto the bars each frame (no render per frame), snapped to whole pixels. With reduced motion
 * they stay still.
 */
function VoiceBars({ level, on }: { level: { current: number }; on: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bars = [...(box.current?.children ?? [])] as HTMLElement[];
    const still = () => bars.forEach((b) => (b.style.height = "3px"));
    if (!on || matchMedia("(prefers-reduced-motion: reduce)").matches) return still();
    let smooth = 0;
    let raf = 0;
    const draw = (t: number) => {
      // Up at once, down slowly: speech reads as speech, not flicker.
      smooth = Math.max(level.current, smooth * 0.9);
      const amp = loud(smooth) ? Math.min(1, Math.sqrt(smooth / 0.5)) : 0;
      bars.forEach((b, i) => {
        const wave = 0.55 + 0.45 * Math.sin(t / 170 + i * 0.9) * Math.cos(t / 410 + i * 0.37);
        b.style.height = `${Math.max(3, Math.round(3 + amp * wave * 19))}px`;
      });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => (cancelAnimationFrame(raf), still());
  }, [on, level]);
  return (
    <span ref={box} className="tk-bars" aria-hidden="true">
      {Array.from({ length: BARS }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}
