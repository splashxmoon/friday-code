import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUpIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, CircleDashedIcon, ExternalLinkIcon, HandIcon, XIcon } from "lucide-react";
import type { WorkflowRun, WorkflowRunStep, WorkflowStep } from "../team-workflow-model.js";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tip } from "@/components/dass/page-bits";
import { took } from "./workflow-canvas-bits.js";
import { SegmentedControl } from "./components/affect/segmented-control.js";
import { useNow } from "./shared-clock.js";

/**
 * The builder's left side and foot, after affectUI's AI Chat / Workflow Builder screen rebuilt in Friday's own parts (Arun,
 * 2026-12-18: "i want to work on the automation page.... like the canvas and the page design as well", then "Build A but also offer
 * manual control too"): one panel down the left with Describe (say it, Friday drafts the steps, as their assistant column does) and
 * Add and Templates (by hand, as before), and a run log under the canvas (their Logs and Output: the last run's steps, and what the
 * one picked came to). Our own code from their pictures, never theirs.
 */

export type SideTab = "describe" | "add" | "templates";
const TABS: { k: SideTab; name: string }[] = [
  { k: "describe", name: "Describe" },
  { k: "add", name: "Add" },
  { k: "templates", name: "Templates" },
];

/** The panel down the left: its tabs, a close, and the tab's own body. */
export function SidePanel({ tab, onTab, onClose, children }: { tab: SideTab; onTab: (t: SideTab) => void; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="wf-sidep" aria-label={tab === "describe" ? "Describe it" : tab === "add" ? "Add to the workflow" : "Templates"}>
      <div className="wf-sidep-head">
        <SegmentedControl aria-label="Build it" kind="tabs" variant="tray" size="sm" className="wf-sidep-tabs" value={tab} options={TABS.map((t) => ({ value: t.k, label: t.name }))} onChange={onTab} />
        <Tip label="Hide this panel">
          <Button variant="ghost" size="icon-xs" aria-label="Hide this panel" onClick={onClose}>
            <XIcon />
          </Button>
        </Tip>
      </div>
      <div className="wf-sidep-body">{children}</div>
    </aside>
  );
}

type Said = { id: number; who: "you" | "friday"; text: string; bad?: boolean };

/**
 * Describe it, and Friday drafts it: what you said and what it made, one after the other, the box at the foot. Each draft takes
 * the canvas's place (asked first when there are steps); the cards stay yours to change by hand.
 */
export function DescribeChat({ draft, label, examples, busyWord }: { draft: (text: string) => Promise<string>; /** The box's name, for screen readers and tests. */ label: string; /** Ways to start, as [title, what it says]: picked, the box gets the words to change or send. */ examples: [string, string][]; busyWord: string }) {
  const [log, setLog] = useState<Said[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const n = useRef(0);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [log.length, busy]);
  const go = async () => {
    const t = text.trim();
    if (t.length < 8 || busy) return;
    setLog((l) => [...l, { id: ++n.current, who: "you", text: t }]);
    setText("");
    setBusy(true);
    try {
      const said = await draft(t);
      setLog((l) => [...l, { id: ++n.current, who: "friday", text: said }]);
    } catch (e) {
      setLog((l) => [...l, { id: ++n.current, who: "friday", text: (e as Error).message, bad: true }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wf-chat">
      <div className="wf-chat-log" role="log" aria-live="polite">
        {!log.length && !busy && (
          <div className="wf-chat-empty">
            <p className="wf-chat-lead">Say what it should do, and Friday draws the cards.</p>
            <p className="wf-chat-hint">Say what starts it, who does each step, what checks the work, and what happens at the end. Every card stays yours to change by hand, or build it yourself from Add.</p>
            <p className="wf-chat-k">Start from one of these</p>
            <ul className="wf-chat-exs">
              {examples.map(([title, words]) => (
                <li key={title}>
                  <button type="button" className="wf-chat-ex" onClick={() => (setText(words), requestAnimationFrame(() => box.current?.focus()))}>
                    <span className="wf-chat-ex-title">{title}</span>
                    <span className="wf-chat-ex-words">{words}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {log.map((m) => (
          <div key={m.id} className={cn("wf-chat-msg", m.who, m.bad && "bad")} role={m.bad ? "alert" : undefined}>
            {m.text}
          </div>
        ))}
        {busy && (
          <div className="wf-chat-msg friday busy" role="status">
            <span className="spinner" aria-hidden="true" /> {busyWord}
          </div>
        )}
        <div ref={end} />
      </div>
      <form className="wf-chat-box" onSubmit={(e) => (e.preventDefault(), void go())}>
        <Textarea
          ref={box}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), void go())}
          placeholder={log.length ? "Change something, like “add a check after step 1”…" : "What should it do?"}
          aria-label={label}
          rows={2}
          maxLength={2000}
          disabled={busy}
          className="wf-chat-input"
        />
        <Tip label="Draft it">
          <Button type="submit" size="icon-sm" className="wf-chat-send" aria-label="Draft it" disabled={busy || text.trim().length < 8}>
            <ArrowUpIcon />
          </Button>
        </Tip>
      </form>
      <p className="wf-chat-keys" aria-hidden="true">
        <kbd>Enter</kbd> drafts it · <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line
      </p>
    </div>
  );
}

// ── the run log ──────────────────────────────────────────────────────

/** Time since `from`, counting up each second while it shows: "0:07", "2:41", "1:02:05". */
export function Elapsed({ from }: { from: number }) {
  const now = useNow(1000);
  const s = Math.max(0, Math.floor((now - from) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return <span className="wf-elapsed">{h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`}</span>;
}

/** A clock time, today's as "3:41 PM", another day's with its date: "Dec 17, 3:41 PM". */
function clockTime(at: number): string {
  const d = new Date(at);
  const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${t}`;
}

/** What started a run, said as how: "By hand", "Every weekday at 09:00", "Webhook". */
function startedBy(trigger: string): string {
  const t = trigger.trim();
  return /^run now$/i.test(t) ? "By hand" : t ? t[0]!.toUpperCase() + t.slice(1) : "";
}

const ended = (s: WorkflowRunStep) => s.status === "done" || s.status === "blocked" || s.status === "cancelled";
const failed = (s: WorkflowRunStep) => s.status === "blocked" || (s.status === "done" && s.kind === "check" && !!s.verdict && !s.verdict.pass);

function StepMark({ s }: { s: WorkflowRunStep }) {
  if (s.status === "claimed" || s.status === "review") return s.kind === "approve" ? <HandIcon className="wf-log-ic ask" aria-label="Waits for you" /> : <span className="wf-log-spin" aria-label="Running" />;
  if (failed(s)) return <XIcon className="wf-log-ic fail" aria-label="Failed" />;
  if (s.status === "done") return <CheckIcon className="wf-log-ic pass" aria-label="Done" />;
  if (s.status === "cancelled") return <CircleDashedIcon className="wf-log-ic" aria-label="Skipped" />;
  return <CircleDashedIcon className="wf-log-ic" aria-label="Not yet" />;
}

/** How a run stands, in a few words: "Running step 2", "Done in 2.4s", "Failed at step 2", "Waits for your OK". */
export function runWords(r: WorkflowRun): string {
  const at = r.steps.findIndex((s) => s.status === "claimed" || s.status === "review");
  if (r.status === "asking") return "Waits for your OK";
  if (r.status === "running") return at >= 0 ? `Running step ${at + 1}` : "Running";
  if (r.status === "waiting") return "Waiting to start";
  if (r.status === "failed") return ((i) => (i >= 0 ? `Failed at step ${i + 1}` : "Failed"))(r.steps.findIndex(failed));
  if (r.status === "stopped") return "Stopped";
  if (r.status === "skipped") return "Skipped";
  return r.ended ? `Done in ${took(r.ended - r.at)}` : "Done";
}

/**
 * Under the canvas: the run shown, step by step with each one's time, and what the one picked came to, with the way to its session.
 * Its head says how it stands and how and when it started; the step picked says who did it, which try, how long, and what came back.
 * Folded to its head line when put away (remembered), and gone until there is a run.
 */
export function RunDock({ run, steps, open, onToggle, onOpen, toolOf }: { run: WorkflowRun; steps: WorkflowStep[]; open: boolean; onToggle: () => void; /** The run's session, when it can be opened. */ onOpen?: () => void; /** A step's setup in a few words ("Full access · sonnet"), from the builder. */ toolOf?: (s: WorkflowStep) => string }) {
  const rows = useMemo(() => run.steps.filter((s) => steps.some((x) => x.id === s.step) || run.steps.length === 1), [run.steps, steps]);
  const auto = rows.find((s) => s.status === "claimed" || s.status === "review")?.step ?? rows.find((s) => failed(s))?.step ?? rows.filter((s) => ended(s)).at(-1)?.step ?? rows[0]?.step ?? "";
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    setPick(null);
  }, [run.id]);
  const cur = rows.find((s) => s.step === (pick ?? auto)) ?? null;
  const n = cur ? steps.findIndex((x) => x.id === cur.step) + 1 : 0;
  const def = cur ? steps.find((x) => x.id === cur.step) : undefined;
  const going = run.status === "running" || run.status === "asking" || run.status === "waiting";
  const busy = !!cur && (cur.status === "claimed" || cur.status === "review");
  const words = cur?.verdict
    ? `${cur.verdict.pass ? (cur.kind === "approve" ? "OK'd" : "Passed") : cur.kind === "approve" ? "Said no" : "Didn't pass"}${cur.verdict.why ? `: ${cur.verdict.why}` : ""}`
    : cur?.report?.trim() || (cur && !ended(cur) ? (cur.status === "open" ? "It hasn't started yet: it goes when the steps before it are through." : cur.kind === "approve" ? "Waiting for your OK." : "Working on it now. What it comes to shows here when it's through.") : run.result?.trim() || run.note || (steps.length === 1 && run.sid && run.status === "done" ? "Its answer is in the run's session: Open the session shows it." : "Nothing came back from this step."));
  const tone = run.status === "failed" ? "fail" : run.status === "done" ? "pass" : going ? "run" : "";
  const doneN = rows.filter((s) => s.status === "done" && !failed(s)).length;
  const how = startedBy(run.trigger);
  return (
    <section className={cn("wf-dock", open && "open")} aria-label="The last run">
      <button type="button" className="wf-dock-head" aria-expanded={open} onClick={onToggle}>
        {open ? <ChevronDownIcon className="size-3.5" aria-hidden="true" /> : <ChevronUpIcon className="size-3.5" aria-hidden="true" />}
        <span className="wf-dock-title">{going ? "This run" : "Last run"}</span>
        <span className="wf-dock-state" data-tone={tone || undefined}>
          {runWords(run)}
          {going && (
            <>
              {" · "}
              <Elapsed from={run.at} />
            </>
          )}
        </span>
        <span className="wf-dock-count">
          {doneN} of {rows.length} {rows.length === 1 ? "step" : "steps"} through
        </span>
        <span className="wf-dock-when" title={new Date(run.at).toLocaleString()}>
          {how ? `${how} · ` : ""}
          {clockTime(run.at)}
        </span>
      </button>
      {open && (
        <div className="wf-dock-body">
          <ol className="wf-log" aria-label="Its steps">
            {rows.map((s) => {
              const i = steps.findIndex((x) => x.id === s.step);
              const on = s.status === "claimed" || s.status === "review";
              return (
                <li key={s.step}>
                  <button type="button" className={cn("wf-log-row", cur?.step === s.step && "on")} aria-pressed={cur?.step === s.step} onClick={() => setPick(s.step)}>
                    <StepMark s={s} />
                    <span className="wf-log-n">{i >= 0 ? i + 1 : ""}</span>
                    <span className="wf-log-name">{s.kind === "approve" ? "Your OK" : s.name || `Step ${i + 1}`}</span>
                    {s.again ? <span className="wf-log-again">try {s.again + 1}</span> : null}
                    <span className="wf-log-time">{s.took !== undefined ? took(s.took) : on && s.since ? <Elapsed from={s.since} /> : ""}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="wf-out" aria-live={busy ? "off" : "polite"}>
            <div className="wf-out-head">
              <div className="wf-out-who">
                <span className="wf-out-title">{cur ? (cur.kind === "approve" ? "Your OK" : cur.name || `Step ${n}`) : "The run"}</span>
                <span className="wf-out-facts">
                  {[
                    n ? `Step ${n} of ${steps.length}` : "",
                    cur?.kind === "check" ? "A check" : cur?.kind === "approve" ? "Waits for you" : "",
                    def && toolOf ? toolOf(def) : "",
                    cur?.again ? `Try ${cur.again + 1}` : "",
                    cur?.took !== undefined ? `Took ${took(cur.took)}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              {onOpen && run.sid && (
                <Button variant="outline" size="sm" className="h-7 shrink-0 border-[var(--border)] bg-[var(--bg)] px-2.5 text-[12px] shadow-none" onClick={onOpen}>
                  <ExternalLinkIcon /> Open the session
                </Button>
              )}
            </div>
            {def?.does?.trim() && cur?.kind !== "approve" && (
              <p className="wf-out-ask">
                <span className="wf-out-k">{cur?.kind === "check" ? "Checks that" : "Asked to"}</span>
                {def.does.trim()}
              </p>
            )}
            <p className={cn("wf-out-text", cur && failed(cur) && "fail", busy && "busy")}>{words}</p>
            {run.input?.trim() && (
              <p className="wf-out-input">
                <span className="wf-out-k">The run was given</span>
                {run.input.trim()}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
