/**
 * A Captain's setup as one step form (Arun, 2026-12-11: "these two need to be completely redesigned like a step form", then "more
 * attention to detail and better logic for users ... use affectUI components"; approved mock: Friday Work HQ/design/captain-step-
 * form/v2). New Captain and Set up the line are the same form: a project first for a new one, then Intake, Crew, Checks, Shipping,
 * Limits and Review, one question a screen, Back and Continue at the foot, and "How it will run" beside it filling in as you go.
 *
 * Every choice is the same setting Captain settings keeps and saves as it is made, so closing loses nothing: a new Captain closed
 * before its last step stays off as a draft and opens on its steps again (CaptainsPage). Each step opens on the recommended choice,
 * and "Use recommended for the rest" goes straight to Review. Only what will work is offered: issues and pull requests need the
 * project on GitHub, tools are the ones on this computer, and the checks name the project's own test command.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Card, Checkbox, DropdownMenu, IconButton, NumberInput, SegmentedControl, Switch, TextArea, TextField, type DropdownMenuItem } from "@/components/affect";
import { atOnceOf, prefixOf, toolOn, twinsOn, AT_ONCE_MOST, BRANCH_PREFIX_DEFAULT, type AfterTries, type CaptainPrefs, type CrewPick } from "../captain-prefs.js";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool } from "../types.js";
import { EngineMark } from "./BrandMarks.js";
import { BlobFace } from "./teammate-face.js";
import { useMachine } from "./local.js";
import { Icon, type IconName } from "./icons.js";
import { Picker } from "./ui.js";
import { eng } from "./eng/eng-api.js";
import { QUIET, RunsOn, SHIP_PICK } from "./ManagerWindow.js";
import type { ManagerView, ManagersApi } from "./Managers.js";
import "./line-setup.css";

type Step = "intake" | "crew" | "checks" | "ship" | "limits" | "review";
const STEPS: { id: Step | "project"; label: string; icon: IconName }[] = [
  { id: "project", label: "Project", icon: "folder" },
  { id: "intake", label: "Intake", icon: "download" },
  { id: "crew", label: "Crew", icon: "users" },
  { id: "checks", label: "Checks", icon: "shield" },
  { id: "ship", label: "Shipping", icon: "gitPullRequest" },
  { id: "limits", label: "Limits", icon: "usage" },
  { id: "review", label: "Review", icon: "eye" },
];
const TITLE: Record<Step, string> = {
  intake: "Where does its work come from?",
  crew: "Who does the work?",
  checks: "What gets checked before it ships?",
  ship: "When a task is done",
  limits: "When and how much",
  review: "Ready to go",
};
const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const PICK: { value: CrewPick; label: string }[] = [{ value: "fit", label: "Best fit" }, { value: "spread", label: "Spread out" }, { value: "order", label: "My order" }];
const AFTER: { value: AfterTries; label: string }[] = [{ value: "ask", label: "Ask me" }, { value: "other", label: "Try another tool" }, { value: "skip", label: "Skip it" }];
const SHIP_ICON: Record<string, IconName> = { folder: "folder", branch: "gitBranch", push: "arrowUp", pr: "gitPullRequest" };
const usd = (n: number) => `$${n % 1 ? n.toFixed(2) : n}`;

/** Whether the project is a git repo, its GitHub repo and its test command, read once a folder (eng.facts): what Intake, Checks and
 * Shipping offer follows them. null: not known (the read failed). */
type Ways = { git: boolean; repo: string; test: string } | null;
const waysCache = new Map<string, Promise<Ways>>();
function waysOf(folder: string): Promise<Ways> {
  if (!folder) return Promise.resolve(null);
  if (!waysCache.has(folder))
    waysCache.set(
      folder,
      eng<{ git?: boolean; repo?: string; test?: string }>("eng.facts", { cwd: folder }).then(
        (w) => ({ git: !!w.git, repo: /^[\w.-]+\/[\w.-]+$/.test(w.repo ?? "") ? w.repo! : "", test: w.test ?? "" }),
        () => null,
      ),
    );
  return waysCache.get(folder)!;
}
function useWays(folder: string): Ways | undefined {
  const [w, setW] = useState<Ways | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void waysOf(folder).then((x) => live && setW(x));
    return () => void (live = false);
  }, [folder]);
  return w;
}

/** Esc leaves, unless a menu or dialog open takes it first. */
function useEsc(on: (() => void) | undefined) {
  const ref = useRef(on);
  ref.current = on;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !ref.current) return;
      if (document.querySelector("[role=dialog], [role=menu], [data-state=open][data-radix-popper-content-wrapper]")) return;
      ref.current();
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
}

/** Enter continues, except in a text box, on a button or link (which Enter presses itself), or with a menu open. */
function useEnter(on: (() => void) | undefined) {
  const ref = useRef(on);
  ref.current = on;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.defaultPrevented || e.isComposing || e.shiftKey || e.metaKey || e.ctrlKey || !ref.current) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, button, a, [contenteditable=true], [role=menu], [role=listbox]")) return;
      e.preventDefault();
      ref.current();
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
}

/** The form's frame: the top bar, the steps across, the question, the line beside it, and Back / Continue at the foot. */
function Frame(o: {
  heading: ReactNode;
  at: number;
  steps: typeof STEPS;
  done: (i: number) => boolean;
  go?: ((i: number) => void) | undefined;
  title: string;
  titleRef?: React.Ref<HTMLHeadingElement>;
  saved?: boolean;
  onClose: () => void;
  extra?: ReactNode;
  side?: ReactNode;
  foot: ReactNode;
  children: ReactNode;
  testid: string;
}) {
  return (
    <div className="lsf" data-testid={o.testid}>
      <header className="lsf-top">
        <h1 className="lsf-heading">{o.heading}</h1>
        <span className="lsf-sp" />
        {o.saved && (
          <span className="lsf-saved">
            <Icon name="check" size={12} />
            Saved
          </span>
        )}
        {o.extra}
        <IconButton icon={<Icon name="x" size={15} />} label="Close" size="sm" onClick={o.onClose} data-testid="lsf-close" />
      </header>
      <ol className="lsf-prog" aria-label="Steps">
        {o.steps.map((s, i) => {
          const state = i === o.at ? "on" : o.done(i) ? "done" : "todo";
          const can = !!o.go && i !== o.at && s.id !== "project" && (state === "done" || i < o.at);
          return (
            <li key={s.id} className="lsf-seg" data-state={state}>
              <button type="button" disabled={!can} aria-current={i === o.at ? "step" : undefined} onClick={() => can && o.go?.(i)} data-step={s.id}>
                <i aria-hidden />
                <span className="lsf-seg-t">
                  {state === "done" && <Icon name="check" size={11} />}
                  {s.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className={`lsf-main${o.side ? "" : " solo"}`}>
        <div className="lsf-form">
          <p className="lsf-step">
            Step {o.at + 1} of {o.steps.length}
          </p>
          <h2 className="lsf-title" ref={o.titleRef} tabIndex={-1}>
            {o.title}
          </h2>
          {o.children}
          {/* The buttons sit under the step itself, not in a bar at the page's foot (Arun, 2026-12-11). */}
          <div className="lsf-actions">{o.foot}</div>
        </div>
        {o.side && <aside className="lsf-side">{o.side}</aside>}
      </div>
    </div>
  );
}

/** A big choice: an icon, its name, a badge in the corner; the picked one ringed. */
function Pick({ icon, title, on, badge, off, onPick, testid }: { icon: IconName; title: string; on: boolean; badge?: ReactNode; off?: string | undefined; onPick: () => void; testid?: string }) {
  return (
    <Card interactive={!off} selected={on} className={`lsf-pick${on ? " on" : ""}${off ? " off" : ""}`}>
      <span className="lsf-ic" aria-hidden>
        <Icon name={icon} size={16} />
      </span>
      {/* The kit's way: the title is the button, stretched over the card. */}
      <button type="button" className="lsf-hit" aria-pressed={on} disabled={!!off} title={off} onClick={onPick} {...(testid ? { "data-testid": testid } : {})}>
        {title}
      </button>
      {(badge || off) && <span className="lsf-badge">{off ? <Badge size="sm">{off}</Badge> : badge}</span>}
    </Card>
  );
}

const Label = ({ children, icon }: { children: ReactNode; icon?: IconName }) => (
  <div className="lsf-label">
    {icon && <Icon name={icon} size={14} />}
    {children}
  </div>
);

/** A project the form can give a Captain (CaptainsPage's projectsOf). */
export type FreeProject = { name: string; folder: string; projectId?: string; running: number; word?: string };

/**
 * New Captain's first step: which project. Each row says where it lives (on GitHub, or only on this computer) and whether it is
 * busy now; projects that already have a Captain are listed greyed, so a missing one is never a mystery. Continue makes the
 * Captain (off, as a draft) and goes on to Intake.
 */
export function NewCaptainPick({ list, taken, adding, onPick, where, other, onCancel }: {
  list: FreeProject[];
  taken: string[];
  adding: string | null;
  onPick: (x: FreeProject) => void;
  where: (x: FreeProject) => DropdownMenuItem[];
  other: (() => void) | undefined;
  onCancel: () => void;
}) {
  useEsc(onCancel);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<FreeProject | null>(list[0] ?? null);
  const shown = list.filter((x) => !q || x.name.toLowerCase().includes(q.toLowerCase()));
  const go = () => pick && (pick.folder ? onPick(pick) : undefined);
  useEnter(pick?.folder ? go : undefined);
  return (
    <Frame
      testid="new-captain"
      heading="New Captain"
      at={0}
      steps={STEPS}
      done={() => false}
      title="Which project gets a Captain?"
      onClose={onCancel}
      foot={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <span className="lsf-sp" />
          {pick && !pick.folder ? (
            <DropdownMenu align="end" title="Where it lives" items={where(pick)} trigger={({ triggerProps }) => <Button {...triggerProps} variant="primary">Choose its folder</Button>} />
          ) : (
            <Button variant="primary" onClick={go} disabled={!pick} loading={!!adding} data-testid="lsf-next">
              Continue
            </Button>
          )}
        </>
      }
    >
      {list.length + taken.length > 6 && (
        <TextField size="md" placeholder="Search projects" prefix={<Icon name="search" size={14} />} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" className="lsf-search" />
      )}
      <div className="lsf-list" role="radiogroup" aria-label="Projects">
        {shown.map((x) => (
          <ProjectRow key={x.folder || x.projectId || x.name} x={x} on={pick === x} onPick={() => setPick(x)} onGo={() => (setPick(x), x.folder && onPick(x))} />
        ))}
        {taken
          .filter((n) => !q || n.toLowerCase().includes(q.toLowerCase()))
          .map((n) => (
            <Card key={`taken:${n}`} className="lsf-c lsf-taken">
              <div className="lsf-row">
                <span className="lsf-av" aria-hidden>
                  <Icon name="folder" size={15} />
                </span>
                <b>{n}</b>
                <span className="lsf-end">
                  <Badge size="sm" tone="info">Has a Captain</Badge>
                </span>
              </div>
            </Card>
          ))}
        {other && (
          <Card interactive className="lsf-c lsf-more">
            <div className="lsf-row">
              <span className="lsf-av" aria-hidden>
                <Icon name="folderPlus" size={15} />
              </span>
              <button type="button" className="lsf-hit" onClick={other} disabled={!!adding}>
                Another folder…
              </button>
            </div>
          </Card>
        )}
        {!list.length && !other && <p className="lsf-none">Every project has a Captain.</p>}
      </div>
    </Frame>
  );
}

function ProjectRow({ x, on, onPick, onGo }: { x: FreeProject; on: boolean; onPick: () => void; onGo: () => void }) {
  const w = useWays(x.folder);
  return (
    <Card interactive selected={on} className={`lsf-c${on ? " on" : ""}`}>
      <div className="lsf-row">
        <span className="lsf-av" aria-hidden>
          <Icon name="folder" size={15} />
        </span>
        <button type="button" className="lsf-hit" role="radio" aria-checked={on} onClick={onPick} onDoubleClick={onGo}>
          {x.name}
          {x.word && <span className="lsf-word">{x.word}</span>}
        </button>
        <span className="lsf-end">
          {x.running > 0 && (
            <Badge size="sm" tone="success" live>
              {x.running} running
            </Badge>
          )}
          {!x.folder ? <Badge size="sm">No folder yet</Badge> : w === undefined ? null : w?.repo ? <Badge size="sm" icon={<Icon name="gitPullRequest" size={11} />}>{w.repo}</Badge> : <Badge size="sm">{w && !w.git ? "Not a git repo" : "Only on this computer"}</Badge>}
        </span>
      </div>
    </Card>
  );
}

export default function LineSetupPage({ m, a, onBack, onDone, fresh }: {
  m: ManagerView;
  a: ManagersApi;
  onBack: () => void;
  onDone: () => void;
  /** A Captain just made from New Captain, still off: Discard removes it; closing keeps it as a draft. */
  /** onCancel: Discard. onRepick: Back from its first step, to pick another project (the draft goes, nothing was set yet). */
  fresh?: { onCancel: () => void; onRepick: () => void } | undefined;
}) {
  const steps = fresh ? STEPS : STEPS.slice(1);
  const lineSteps = STEPS.slice(1).map((s) => s.id as Step);
  const [step, setStep] = useState<Step>("intake");
  const [seen, setSeen] = useState<Set<Step>>(() => new Set(["intake"]));
  const idx = lineSteps.indexOf(step);
  const at = idx + (fresh ? 1 : 0);
  const go = (s: Step) => (setStep(s), setSeen((x) => new Set(x).add(s)));
  const p: CaptainPrefs = m.prefs ?? {};
  const [saved, setSaved] = useState(false);
  const set = (body: Record<string, unknown>) => void a.change(m.id, body).then((ok) => ok && setSaved(true));
  const setPrefs = (patch: Record<string, unknown>) => set({ prefs: patch });
  const setIntake = (patch: { issues?: "own" | "nod" | undefined; label?: string | undefined }) =>
    ((it) => setPrefs({ intake: Object.values(it).some(Boolean) ? JSON.parse(JSON.stringify(it)) : null }))({ ...(p.intake ?? {}), ...patch });
  const ways = useWays(m.project.folder);
  const onGithub = !!ways?.repo;
  const { state } = useMachine(a.identity);
  const installed = useMemo(() => state.tools.filter((f) => f.path && !f.unavailable).map((f) => f.tool as EngineTool).filter((t) => (ENGINE_TOOLS as readonly string[]).includes(t)), [state.tools]);
  const [first, setFirst] = useState("");
  const [busy, setBusy] = useState(false);

  const ship = m.ship ?? "folder";
  // Known not to be on GitHub (a git repo with no GitHub remote): what needs GitHub is offered greyed. Not known (not read yet, or
  // the read failed) offers everything; a setting already chosen is never changed behind the person's back.
  const offHub = !!ways && !ways.repo;
  const noGit = !!ways && !ways.git;
  // What the recommended way out is: a pull request on GitHub, a branch in a repo that isn't, and the folder itself with no git.
  const bestShip = noGit ? "folder" : offHub ? "branch" : "pr";

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await a.change(m.id, { prefs: { lineSetup: Date.now() }, ...(m.on ? {} : { on: true }) });
    if (ok && first.trim()) await a.queue(m.id, first.trim());
    setBusy(false);
    if (!ok) return;
    dispatchEvent(new CustomEvent("friday:notice", { detail: fresh ? `${m.project.name} has a Captain` : `${m.project.name}'s line is set up` }));
    onDone();
  };
  const next = () => (step === "review" ? void finish() : go(lineSteps[idx + 1]!));
  // The recommended choices for the steps not seen yet, then Review: what the badges say is what this sets.
  const recommended = () => {
    const body: Record<string, unknown> = {};
    const prefs: Record<string, unknown> = {};
    if (!seen.has("intake") || step === "intake") if (onGithub && !p.intake?.issues) prefs.intake = { issues: "nod" };
    if (!seen.has("ship") || step === "ship") {
      if (ways) body.ship = bestShip;
      if (onGithub) prefs.draftPr = true;
    }
    if (Object.keys(prefs).length) body.prefs = prefs;
    if (Object.keys(body).length) set(body);
    go("review");
  };
  useEnter(next);
  useEsc(onBack);

  // A new step starts at its title, for the keyboard and a screen reader.
  const title = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) return void (firstRender.current = false);
    title.current?.focus({ preventScroll: true });
  }, [step]);

  const tools = installed.filter((t) => toolOn(p, t));
  const reviewOn = p.review !== "off";
  const reviewer = p.review && p.review !== "auto" && p.review !== "off" ? (p.review as EngineTool) : null;
  const quiet = QUIET.find((q) => (q.q && m.quiet ? q.q.from === m.quiet.from && q.q.to === m.quiet.to : !q.q && !m.quiet)) ?? QUIET[0]!;
  const days = p.days ?? [0, 1, 2, 3, 4, 5, 6];

  const words = {
    intake: ["What you hand it", p.intake?.issues && `issues${p.intake.label ? ` labelled ${p.intake.label}` : ""}${p.intake.issues === "nod" ? " after your OK" : ""}`].filter(Boolean).join(", "),
    crew: `${tools.map((t) => ENGINE_NAMES[t] ?? t).join(" + ") || "No tools yet"}, up to ${atOnceOf(p)} at once`,
    checks: [reviewOn ? (reviewer ? `${ENGINE_NAMES[reviewer] ?? reviewer} reviews` : tools.length > 1 ? "Another tool reviews" : "Reviewed") : "", m.checkWork !== false ? (ways?.test ? "tests run" : "checks run") : "", (m.autonomy ?? "merge") === "ask" ? "plan first" : ""].filter(Boolean).join(", ") || "Nothing checked",
    ship: `${SHIP_PICK.find((x) => x.value === ship)?.label ?? "Leave in my folder"}${ship === "pr" && p.draftPr ? " as drafts" : ""}`,
    limits: [p.usdDay ? `${usd(p.usdDay)} a day` : "No spend cap", days.length < 7 ? (days.join() === "1,2,3,4,5" ? "weekdays" : `${days.length} days a week`) : "", quiet.q ? quiet.label.replace(/^Quiet/, "quiet") : ""].filter(Boolean).join(", "),
  };
  const side = step !== "review" && (
    <Card className="lsf-line">
      <h3>How it will run</h3>
      {(["intake", "crew", "checks", "ship", "limits"] as Step[]).map((s, i) => (
        <div key={s} className="lsf-st" data-state={s === step ? "now" : i < idx ? "set" : "todo"}>
          <span className="lsf-dot" aria-hidden>{i < idx && <Icon name="check" size={12} />}</span>
          <div>
            <b>{STEPS.find((x) => x.id === s)!.label}</b>
            <em>{words[s as keyof typeof words]}</em>
          </div>
        </div>
      ))}
    </Card>
  );

  return (
    <Frame
      testid="line-setup"
      heading={
        <>
          {fresh ? "New Captain" : "Set up the line"}
          <span className="lsf-proj">/ {m.project.name}</span>
        </>
      }
      at={at}
      steps={steps}
      done={(i) => (fresh && i === 0) || (i < at && seen.has(steps[i]!.id as Step))}
      go={(i) => go(steps[i]!.id as Step)}
      title={TITLE[step]}
      titleRef={title}
      saved={saved}
      onClose={onBack}
      extra={
        fresh && (
          <Button variant="ghost" size="sm" onClick={fresh.onCancel} data-testid="lsu-cancel">
            Discard
          </Button>
        )
      }
      side={side || undefined}
      foot={
        <>
          {/* Leaving: a new Captain is kept as a draft (Finish later); the line's changes are already saved (Close). */}
          <Button variant="ghost" onClick={onBack}>
            {fresh ? "Finish later" : "Close"}
          </Button>
          <span className="lsf-sp" />
          {step !== "review" && (
            <Button variant="ghost" onClick={recommended} data-testid="lsu-recommended">
              Use recommended for the rest
            </Button>
          )}
          {/* Back: the step before. A new Captain's first step goes back to its project; the line's first step has nothing before it. */}
          {(idx > 0 || fresh) && (
            <Button variant="secondary" icon={<Icon name="arrowLeft" size={14} />} onClick={() => (idx > 0 ? go(lineSteps[idx - 1]!) : fresh!.onRepick())} disabled={busy} data-testid="lsu-back">
              Back
            </Button>
          )}
          <Button variant="primary" onClick={next} loading={busy} data-testid={step === "review" ? "lsu-done" : "lsu-next"}>
            {step !== "review" ? "Continue" : fresh ? "Create Captain" : m.on ? "Save" : "Turn on the line"}
          </Button>
        </>
      }
    >
      {a.error && <p className="lsf-err" role="alert">{a.error}</p>}

      {step === "intake" && (
        <>
          <Card className="lsf-c">
            <div className="lsf-row">
              <span className="lsf-av" aria-hidden><Icon name="message" size={15} /></span>
              <b>Tasks you hand it</b>
              <span className="lsf-end"><Badge size="sm">Always on</Badge></span>
            </div>
          </Card>
          <Label icon="gitPullRequest">{onGithub ? `New GitHub issues on ${ways!.repo}` : "New GitHub issues"}</Label>
          <div className="lsf-grid c3">
            <Pick icon="x" title="Leave them" on={!p.intake?.issues} onPick={() => setIntake({ issues: undefined })} />
            <Pick icon="hand" title="Wait for my OK" on={p.intake?.issues === "nod"} off={offHub && !p.intake?.issues ? (noGit ? "Not a git repo" : "Not on GitHub") : undefined} badge={<Badge size="sm" tone="success">Recommended</Badge>} onPick={() => setIntake({ issues: "nod" })} testid="lsf-issues-nod" />
            <Pick icon="zap" title="Start on their own" on={p.intake?.issues === "own"} off={offHub && !p.intake?.issues ? (noGit ? "Not a git repo" : "Not on GitHub") : undefined} badge={<Badge size="sm">Collaborators only</Badge>} onPick={() => setIntake({ issues: "own" })} />
          </div>
          {p.intake?.issues && (
            <>
              <Label>Only with the label</Label>
              <LabelBox value={p.intake.label ?? ""} onSave={(label) => setIntake({ label: label || undefined })} />
            </>
          )}
        </>
      )}

      {step === "crew" && (
        <>
          {!installed.length ? (
            <Card className="lsf-c">
              <div className="lsf-row"><b>No coding tools on this computer yet</b></div>
            </Card>
          ) : (
            <div className="lsf-grid c2">
              {installed.map((t) => {
                const on = toolOn(p, t);
                const last = on && tools.length <= 1;
                return (
                  <Card key={t} className={`lsf-c${on ? "" : " dim"}`}>
                    <label className="lsf-row">
                      <EngineMark tool={t} size={18} />
                      <b>{ENGINE_NAMES[t] ?? t}</b>
                      <span className="lsf-end" title={last ? "Leave one tool on for the crew" : undefined}>
                        <Switch size="sm" checked={on} disabled={last} onChange={(e) => setPrefs({ tools: { [t]: e.currentTarget.checked ? { off: null } : { off: true } } })} aria-label={`${ENGINE_NAMES[t] ?? t} for the crew`} />
                      </span>
                    </label>
                  </Card>
                );
              })}
            </div>
          )}
          <div className="lsf-pair">
            <div>
              <Label>Working at once</Label>
              <NumberInput value={atOnceOf(p)} min={1} max={AT_ONCE_MOST} onValueChange={(n) => n && setPrefs({ atOnce: n })} aria-label="Working at once" className="lsf-num" />
            </div>
            <div>
              <Label>Plans with</Label>
              <RunsOn identity={a.identity} tool={m.tool} model={m.model} stepUp={m.stepUp} onChange={(v) => set(v)} />
            </div>
          </div>
          {tools.length > 1 && (
            <>
              <Label>How it picks a tool for each step</Label>
              <SegmentedControl<CrewPick> variant="tray" value={p.pick ?? "fit"} options={PICK} onChange={(pick) => setPrefs({ pick })} aria-label="How it picks a tool" />
            </>
          )}
          <Label>When a step keeps failing</Label>
          <SegmentedControl<AfterTries> variant="tray" value={p.afterTries ?? "ask"} options={tools.length > 1 ? AFTER : AFTER.filter((x) => x.value !== "other")} onChange={(afterTries) => setPrefs({ afterTries })} aria-label="When a step keeps failing" />
          <StationCrew m={m} a={a} installed={installed} />
        </>
      )}

      {step === "checks" && (
        <>
          <div className="lsf-grid">
            <Checkbox
              variant="card"
              checked={reviewOn}
              onChange={(e) => setPrefs({ review: e.currentTarget.checked ? null : "off" })}
              label={tools.length > 1 || reviewer ? "Another tool reviews each change" : "Each change is reviewed"}
              description={reviewer ? `${ENGINE_NAMES[reviewer] ?? reviewer} reviews every change` : tools.length === 2 ? `${ENGINE_NAMES[tools[1]!] ?? tools[1]} reviews ${ENGINE_NAMES[tools[0]!] ?? tools[0]}'s work, and the other way round` : undefined}
            />
            <Checkbox
              variant="card"
              checked={m.checkWork !== false}
              onChange={(e) => set({ checkWork: e.currentTarget.checked })}
              label={ways?.test ? "Run the project's tests when a goal is done" : "Run the project's checks when a goal is done"}
              description={ways?.test ? <code>{ways.test}</code> : ways === null || (ways && !ways.test) ? "No test command found yet. Its type checks and lint run if it has them." : undefined}
            />
            <Checkbox variant="card" checked={(m.autonomy ?? "merge") === "ask"} onChange={(e) => set({ autonomy: e.currentTarget.checked ? "ask" : "merge" })} label="Show me the plan before it starts" />
            {tools.length > 1 && <Checkbox variant="card" checked={twinsOn(p)} onChange={(e) => setPrefs({ twins: e.currentTarget.checked })} label="Two tools try a hard step, and the better one is kept" />}
          </div>
          {(p.lessons?.length ?? 0) > 0 && (
            <>
              <Label>Learned from Check</Label>
              <Card className="lsf-sum">
                {p.lessons!.map((l) => (
                  <div key={l} className="lsf-row">
                    <span className="lsf-txt">{l}</span>
                    <span className="lsf-end">
                      <IconButton size="sm" icon={<Icon name="x" size={13} />} label="Take this rule off" onClick={() => setPrefs({ lessons: p.lessons!.filter((x) => x !== l) })} />
                    </span>
                  </div>
                ))}
              </Card>
            </>
          )}
        </>
      )}

      {step === "ship" && (
        <>
          <div className="lsf-grid c2">
            {SHIP_PICK.map((x) => (
              <Pick
                key={x.value}
                icon={SHIP_ICON[x.value]!}
                title={x.label}
                on={ship === x.value}
                off={ship === x.value ? undefined : x.value !== "folder" && noGit ? "Needs git" : (x.value === "pr" || x.value === "push") && offHub ? "Needs GitHub" : undefined}
                badge={x.value === bestShip ? <Badge size="sm" tone="success">Recommended</Badge> : undefined}
                onPick={() => set({ ship: x.value })}
                testid={`lsf-ship-${x.value}`}
              />
            ))}
          </div>
          {ship !== "folder" && (
            <>
              <Label>{ship === "pr" ? "Pull requests" : "Branches"}</Label>
              <Card className="lsf-sum">
                {ship === "pr" && (
                  <label className="lsf-row">
                    <b>Open as drafts</b>
                    <span className="lsf-end">
                      <Switch size="sm" checked={!!p.draftPr} onChange={(e) => setPrefs({ draftPr: e.currentTarget.checked })} aria-label="Open as drafts" />
                    </span>
                  </label>
                )}
                <div className="lsf-row">
                  <b>Branch names start with</b>
                  <span className="lsf-end">
                    <PrefixBox value={prefixOf(p)} onSave={(v) => setPrefs({ branchPrefix: v && v !== BRANCH_PREFIX_DEFAULT ? v : null })} />
                  </span>
                </div>
              </Card>
            </>
          )}
          <div className="lsf-note">
            <Icon name="shield" size={14} />
            {ship === "folder" ? "Nothing is committed. You look first." : "Pushing always asks you first. It never merges."}
          </div>
        </>
      )}

      {step === "limits" && (
        <>
          <Label>Spend a day</Label>
          <SegmentedControl<string>
            variant="tray"
            value={String(p.usdDay ?? 0)}
            options={[...new Set([0, 10, 20, 50, p.usdDay ?? 0])].sort((x, y) => x - y).map((n) => ({ value: String(n), label: n ? usd(n) : "No cap" }))}
            onChange={(v) => setPrefs({ usdDay: Number(v) || null })}
            aria-label="Spend a day"
          />
          <Label>Works on</Label>
          <div className="lsf-days" role="group" aria-label="Works on">
            {DAYS.map((d, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={days.includes(i)}
                aria-label={DAY_NAMES[i]}
                title={DAY_NAMES[i]}
                onClick={() => {
                  const nextDays = days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort();
                  if (nextDays.length) setPrefs({ days: nextDays.length === 7 ? null : nextDays });
                }}
              >
                {d}
              </button>
            ))}
          </div>
          <Label>Quiet hours</Label>
          <SegmentedControl<string> variant="tray" value={quiet.value} options={QUIET.map((q) => ({ value: q.value, label: q.q ? q.label.replace(/^Quiet /, "") : "None" }))} onChange={(v) => set({ quiet: QUIET.find((q) => q.value === v)?.q ?? null })} aria-label="Quiet hours" />
        </>
      )}

      {step === "review" && (
        <>
          <Card className="lsf-sum">
            {(["intake", "crew", "checks", "ship", "limits"] as const).map((s) => {
              const st = STEPS.find((x) => x.id === s)!;
              return (
                <div key={s} className="lsf-row">
                  <span className="lsf-k">
                    <Icon name={st.icon} size={14} />
                    {st.label}
                  </span>
                  <span className="lsf-txt">{words[s]}</span>
                  <span className="lsf-end">
                    <Button size="sm" variant="ghost" onClick={() => go(s)}>
                      Edit
                    </Button>
                  </span>
                </div>
              );
            })}
          </Card>
          <Label>First task</Label>
          <TextArea minRows={2} placeholder="What should it do first?" value={first} onChange={(e) => setFirst(e.target.value)} aria-label="First task" data-testid="lsf-first" />
        </>
      )}
    </Frame>
  );
}

/** The issue label Intake takes, saved when the box is left or Enter is pressed. */
function LabelBox({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const save = () => v.trim() !== value && onSave(v.trim());
  return (
    <TextField size="md" value={v} placeholder="Any label" aria-label="Only with the label" className="lsf-label-box" clearable onClear={() => (setV(""), onSave(""))} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
  );
}

/** What branches start with, saved as it is left: Captain settings keeps the same one. */
function PrefixBox({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const save = () => v.trim() !== value && onSave(v.trim());
  return <TextField size="sm" value={v} aria-label="Branch names start with" className="lsf-prefix" onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />;
}

const crewOf = (m: ManagerView, station: "build" | "check") => (m.prefs?.crew?.[station] ?? []).map((id) => m.agents?.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => !!x);

/**
 * Who works Build and Check (wave 2), when the person wants to name them: with none, the Captain picks a crew mate for each step,
 * as it always has. Folded under the crew's choices, one line a station.
 */
function StationCrew({ m, a, installed }: { m: ManagerView; a: ManagersApi; installed: readonly EngineTool[] }) {
  const [busy, setBusy] = useState(false);
  const rows = (["build", "check"] as const).map((station) => {
    const crew = crewOf(m, station);
    const ids = m.prefs?.crew?.[station] ?? [];
    const bench = (m.agents ?? []).filter((x) => x.saved && !ids.includes(x.id));
    const setIds = (next: string[]) => void a.change(m.id, { prefs: { crew: { [station]: next } } });
    const add = async (v: string) => {
      if (busy || !v) return;
      if (v.startsWith("new:")) {
        setBusy(true);
        await a.hire(m.id, { tool: v.slice(4), station });
        setBusy(false);
      } else setIds([...ids, v]);
    };
    const name = station === "build" ? "Build" : "Check";
    return (
      <div key={station} className="lsf-row">
        <span className="lsf-k">{name}</span>
        <span className="lsf-mates">
          {crew.length ? (
            crew.map((x) => (
              <span key={x.id} className="lsf-mate">
                <BlobFace seed={x.look} size={18} />
                {x.name}
                <IconButton size="sm" icon={<Icon name="x" size={12} />} label={`Take ${x.name} off ${name}`} onClick={() => setIds(ids.filter((y) => y !== x.id))} />
              </span>
            ))
          ) : (
            <span className="lsf-txt">The Captain picks for each step</span>
          )}
        </span>
        <span className="lsf-end">
          <Picker
            label={`Add to ${name}`}
            value=""
            placeholder="Add"
            disabled={busy || crew.length >= 6}
            options={[
              ...bench.map((x) => ({ value: x.id, label: `${x.name} · ${ENGINE_NAMES[x.tool] ?? x.tool}`, mark: <BlobFace seed={x.look} size={14} /> })),
              ...installed.map((t) => ({ value: `new:${t}`, label: `Someone new on ${ENGINE_NAMES[t] ?? t}`, mark: <EngineMark tool={t} size={13} /> })),
            ]}
            onChange={(v) => void add(v)}
          />
        </span>
      </div>
    );
  });
  return (
    <>
      <Label>Crew by station</Label>
      <Card className="lsf-sum">{rows}</Card>
    </>
  );
}
