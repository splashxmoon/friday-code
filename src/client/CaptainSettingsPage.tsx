/**
 * A Captain's settings, as a page under the Captain (Arun, 2026-12-04: "more customization for the captains setup ... what models,
 * tools etc go all out", then "go with your picks and build it all"; the mock at claude.ai/artifact/XfxJmMtHkrrrx8CTSBnz5f). The
 * Settings page's rail and cards (settings/kit.tsx), one section at a time. Every change saves as it's made, and every setting here
 * drives what the Captain and its crew do (captain-prefs.ts, read by managers.ts, managers-run.ts and the runner).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { COMMAND_CLASSES, CLASS_LABEL, type CommandClass } from "../command-class.js";
import { ALWAYS_ASKS, AT_ONCE_DEFAULT, AT_ONCE_MOST, BRANCH_PREFIX_DEFAULT, KEEP_OUT_MAX, PLAN_MAX_DEFAULT, PLAN_MAX_MOST, ROLES_MAX, RULES_MAX, TRIES_DEFAULT, cleanGlob, permsOf, toolOn, type AddReview, type AfterTries, type BringWhen, type CaptainPrefs, type CrewPick, type NearLimit, type PermLevel, type PlanSize, type RolePin, type StepWhen } from "../captain-prefs.js";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool } from "../types.js";
import { Breadcrumb, IconButton, Tooltip } from "@/components/affect";
import { EngineMark } from "./BrandMarks.js";
import { useEngineModelInfo } from "./EngineModelPill.js";
import { useMachine } from "./local.js";
import { Icon, type IconName } from "./icons.js";
import { api } from "./api.js";
import { Picker, useConfirm } from "./ui.js";
import { PageTitle, SetRow, SetSection } from "./settings/kit.js";
import { Button, Choice, Input, Switch } from "./settings-kit.js";
import { AUTONOMY_PICK, LookPicker, QUIET, RunsOn, SHIP_PICK, turnsWord } from "./ManagerWindow.js";
import type { ManagerView, ManagersApi } from "./Managers.js";
import "./captain-settings.css";

type Section = "general" | "captain" | "crew" | "roles" | "perms" | "checks" | "ship" | "limits" | "knows" | "remove";
const SECTIONS: { id: Section; label: string; icon: IconName; group: number }[] = [
  { id: "general", label: "General", icon: "settings", group: 0 },
  { id: "captain", label: "Captain", icon: "crown", group: 0 },
  { id: "crew", label: "Crew", icon: "users", group: 0 },
  { id: "roles", label: "Roles", icon: "user", group: 0 },
  { id: "perms", label: "Permissions", icon: "shield", group: 0 },
  { id: "checks", label: "Checks", icon: "check", group: 0 },
  { id: "ship", label: "Shipping", icon: "gitBranch", group: 0 },
  { id: "limits", label: "Limits", icon: "usage", group: 0 },
  { id: "knows", label: "What it knows", icon: "memory", group: 1 },
  { id: "remove", label: "Remove", icon: "trash", group: 1 },
];
const KEPT = "friday:captain-settings-section";

/** Roles the Captain plans with most, listed first when you pin one; any other name is a role of your own. */
const COMMON_ROLES = ["Software Engineer", "Frontend Engineer", "Backend Engineer", "Test Engineer", "Code Reviewer", "Architect", "QA Engineer", "Security Engineer", "DevOps Engineer", "Technical Writer", "Product Designer", "Performance Engineer", "Data Engineer", "Researcher"];

const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function CaptainSettingsPage({ m, a, onBack, onGone }: { m: ManagerView; a: ManagersApi; onBack: () => void; onGone: () => void }) {
  const [sec, setSec0] = useState<Section>(() => {
    try {
      const k = localStorage.getItem(KEPT) as Section | null;
      return k && SECTIONS.some((s) => s.id === k) ? k : "general";
    } catch {
      return "general";
    }
  });
  const setSec = (s: Section) => {
    setSec0(s);
    try {
      localStorage.setItem(KEPT, s);
    } catch {
      /* a private window: the first section next time */
    }
  };
  const p: CaptainPrefs = m.prefs ?? {};
  const set = (body: Record<string, unknown>) => void a.change(m.id, body);
  const setPrefs = (patch: Record<string, unknown>) => set({ prefs: patch });
  const [confirm, confirming] = useConfirm();
  const current = SECTIONS.find((s) => s.id === sec)!;

  const keepForNew = async () => {
    const r = await api<{ error?: string }>(a.identity, "/api/managers/defaults", { method: "POST", body: JSON.stringify({ from: m.id }) }).catch((e: Error) => ({ error: e.message }));
    dispatchEvent(new CustomEvent("friday:notice", { detail: r.error ? r.error : "New Captains will start with these settings" }));
  };

  return (
    <>
      <header className="cps-hd">
        <Tooltip content="Back" shortcut="⌘[">
          <IconButton className="cps-back" icon={<Icon name="arrowLeft" size={14} />} label="Back" size="sm" onClick={onBack} />
        </Tooltip>
        <Breadcrumb items={[{ label: "Captains", onClick: onBack }, { label: m.project.name, onClick: onBack }, { label: "Settings" }]} />
        <span className="cps-sp" />
        <Button variant="outline" size="sm" onClick={() => void keepForNew()} data-testid="cset-keep">
          Use for new Captains
        </Button>
      </header>
      <div className="page settings-page set-page cset" data-testid="captain-settings-page">
        <div className="set-shell">
          <nav className="set-nav" aria-label="Captain settings sections">
            <div className="set-nav-list">
              {[0, 1].map((g) => (
                <div key={g} className="set-nav-group" role="group" data-first={g === 0 || undefined}>
                  {SECTIONS.filter((s) => s.group === g).map((s) => (
                    <button key={s.id} type="button" className="set-nav-item" data-active={s.id === sec || undefined} aria-current={s.id === sec ? "page" : undefined} onClick={() => setSec(s.id)} data-sec={s.id}>
                      <Icon name={s.icon} size={16} />
                      <span className="set-nav-label">{s.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </nav>
          <div className="set-main">
            <PageTitle title={current.label} />
            {a.error && <p className="cset-err" role="alert">{a.error}</p>}
            <div className="set-page-body">
              {sec === "general" && <General m={m} set={set} />}
              {sec === "captain" && <CaptainSec m={m} a={a} p={p} set={set} setPrefs={setPrefs} />}
              {sec === "crew" && <Crew a={a} p={p} setPrefs={setPrefs} />}
              {sec === "roles" && <Roles a={a} p={p} setPrefs={setPrefs} />}
              {sec === "perms" && <Perms p={p} setPrefs={setPrefs} />}
              {sec === "checks" && <Checks a={a} m={m} p={p} set={set} setPrefs={setPrefs} />}
              {sec === "ship" && <Shipping m={m} p={p} set={set} setPrefs={setPrefs} />}
              {sec === "limits" && <Limits m={m} p={p} set={set} setPrefs={setPrefs} />}
              {sec === "knows" && <Knows m={m} set={set} confirm={confirm} />}
              {sec === "remove" && (
                <SetSection tone="danger">
                  <SetRow label={`Remove ${m.project.name}'s Captain`}>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => confirm({ title: `Remove ${m.project.name}'s Captain?`, body: "Its threads keep running. Its plans and what it learned go with it.", action: "Remove", onConfirm: () => void a.remove(m.id).then((ok) => ok && onGone()) })}
                    >
                      Remove
                    </Button>
                  </SetRow>
                </SetSection>
              )}
            </div>
          </div>
        </div>
      </div>
      {confirming}
    </>
  );
}

type Setters = { set: (body: Record<string, unknown>) => void; setPrefs: (patch: Record<string, unknown>) => void };

/* ── General ── */
function General({ m, set }: { m: ManagerView; set: Setters["set"] }) {
  return (
    <SetSection>
      <SetRow label="On">
        <Switch checked={m.on} onCheckedChange={(on) => set({ on })} aria-label="Captain on" />
      </SetRow>
      <SetRow label="On its own">
        <Picker label="On its own" value={(m.autonomy ?? "merge") as "ask" | "merge" | "run"} options={AUTONOMY_PICK.map((x) => ({ value: x.value, label: x.label, hint: x.hint }))} onChange={(autonomy) => set({ autonomy })} />
      </SetRow>
      <SetRow label="When a goal is done">
        <Picker label="When a goal is done" value={m.ship ?? "folder"} options={SHIP_PICK.map((x) => ({ value: x.value, label: x.label, hint: x.hint }))} onChange={(ship) => set({ ship })} />
      </SetRow>
      <SetRow label="Mascot" stack>
        <LookPicker value={m.look} onChange={(look) => set({ look })} size={22} />
      </SetRow>
    </SetSection>
  );
}

/* ── Captain: its own model, when it steps up, how it plans ── */
function CaptainSec({ m, a, p, set, setPrefs }: { m: ManagerView; a: ManagersApi; p: CaptainPrefs } & Setters) {
  const max = p.planMax ?? PLAN_MAX_DEFAULT;
  return (
    <SetSection>
      <SetRow label="Runs on" stack>
        <RunsOn identity={a.identity} tool={m.tool} model={m.model} stepUp={m.stepUp} onChange={(v) => set(v)} />
      </SetRow>
      <SetRow label="Steps up when">
        <Choice<StepWhen> label="Steps up when" value={p.stepWhen ?? "hard"} options={[["hard", "It's unsure"], ["fails", "A step fails"], ["never", "Never"]]} onChange={(stepWhen) => setPrefs({ stepWhen })} />
      </SetRow>
      <SetRow label="Plan size">
        <Choice<PlanSize> label="Plan size" value={p.planSize ?? "balanced"} options={[["big", "Few big steps"], ["balanced", "Balanced"], ["small", "Many small"]]} onChange={(planSize) => setPrefs({ planSize })} />
      </SetRow>
      <SetRow label="Most steps in a plan">
        <Picker label="Most steps in a plan" value={max} options={range(2, PLAN_MAX_MOST).map((n) => ({ value: n, label: String(n) }))} onChange={(planMax) => setPrefs({ planMax })} />
      </SetRow>
    </SetSection>
  );
}

/* ── Crew: which tools, on which models, how it picks, how many at once ── */
function Crew({ a, p, setPrefs }: { a: ManagersApi; p: CaptainPrefs; setPrefs: Setters["setPrefs"] }) {
  const { state } = useMachine(a.identity);
  const installed = state.tools.filter((f) => f.path && !f.unavailable).map((f) => f.tool as EngineTool).filter((t) => (ENGINE_TOOLS as readonly string[]).includes(t));
  const order = useMemo(() => {
    const listed = (p.order ?? []).filter((t) => installed.includes(t) || p.tools?.[t]);
    return [...listed, ...installed.filter((t) => !listed.includes(t))];
  }, [p.order, p.tools, installed.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const onCount = order.filter((t) => toolOn(p, t)).length;
  const byOrder = p.pick === "order";
  const move = (i: number, by: -1 | 1) => {
    const next = [...order];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setPrefs({ order: next });
  };
  return (
    <>
      <SetSection title="Tools it may use">
        {!order.length && <SetRow label="No coding tools on this computer yet" />}
        {order.map((t, i) => (
          <ToolRow
            key={t}
            a={a}
            tool={t}
            on={toolOn(p, t)}
            model={p.tools?.[t]?.model ?? ""}
            last={toolOn(p, t) && onCount <= 1}
            onToggle={(on) => setPrefs({ tools: { [t]: on ? { off: null } : { off: true } } })}
            onModel={(model) => setPrefs({ tools: { [t]: { model: model || null } } })}
            {...(byOrder ? { up: i > 0 ? () => move(i, -1) : undefined, down: i < order.length - 1 ? () => move(i, 1) : undefined } : {})}
          />
        ))}
      </SetSection>
      <SetSection title="How it picks">
        <SetRow label="Picks a tool by">
          <Choice<CrewPick> label="Picks a tool by" value={p.pick ?? "fit"} options={[["fit", "Best fit"], ["spread", "Spread out"], ["order", "Your order"]]} onChange={(pick) => setPrefs({ pick })} />
        </SetRow>
        <SetRow label="Agents at once">
          <Picker label="Agents at once" value={p.atOnce ?? AT_ONCE_DEFAULT} options={range(1, AT_ONCE_MOST).map((n) => ({ value: n, label: String(n) }))} onChange={(atOnce) => setPrefs({ atOnce })} />
        </SetRow>
        <SetRow label="Two tries on a hard step" help="Two agents on different tools try it, and a third picks the better one.">
          <Switch checked={p.twins !== false} onCheckedChange={(on) => setPrefs({ twins: on })} aria-label="Two tries on a hard step" />
        </SetRow>
        <SetRow label="Checks on another tool" help="A step that checks others' work runs on a different tool than the one that wrote it.">
          <Switch checked={p.crossReview !== false} onCheckedChange={(on) => setPrefs({ crossReview: on })} aria-label="Checks on another tool" />
        </SetRow>
        <SetRow label="Adds a review step">
          <Choice<AddReview> label="Adds a review step" value={p.addReview ?? "auto"} options={[["auto", "For bigger plans"], ["always", "Always"], ["never", "Never"]]} onChange={(addReview) => setPrefs({ addReview })} />
        </SetRow>
        <SetRow label="Near a usage limit">
          <Choice<NearLimit> label="Near a usage limit" value={p.nearLimit ?? "move"} options={[["move", "Move to another tool"], ["wait", "Wait for it"]]} onChange={(nearLimit) => setPrefs({ nearLimit })} />
        </SetRow>
      </SetSection>
    </>
  );
}

function ToolRow({ a, tool, on, model, last, onToggle, onModel, up, down }: { a: ManagersApi; tool: EngineTool; on: boolean; model: string; last: boolean; onToggle: (on: boolean) => void; onModel: (m: string) => void; up?: (() => void) | undefined; down?: (() => void) | undefined }) {
  const listed = useEngineModelInfo(tool, a.identity).filter((x) => x.id !== "auto");
  const models = model && !listed.some((x) => x.id === model) ? [{ id: model, label: model }, ...listed] : listed;
  return (
    <SetRow label={ENGINE_NAMES[tool] ?? tool} icon={<EngineMark tool={tool} size={18} />} setting={`tool-${tool}`}>
      <div className="cset-tool-ctl">
        {(up !== undefined || down !== undefined) && (
          <span className="cset-order">
            <IconButton size="sm" icon={<Icon name="arrowUp" size={13} />} label={`Move ${ENGINE_NAMES[tool]} up`} disabled={!up} onClick={() => up?.()} />
            <IconButton size="sm" icon={<Icon name="arrowDown" size={13} />} label={`Move ${ENGINE_NAMES[tool]} down`} disabled={!down} onClick={() => down?.()} />
          </span>
        )}
        <Picker label={`${ENGINE_NAMES[tool]}'s model`} disabled={!on} value={model} options={[{ value: "", label: "Its own pick" }, ...models.map((x) => ({ value: x.id, label: x.label }))]} onChange={onModel} />
        <Switch checked={on} disabled={last} title={last ? "The crew needs one tool at least" : undefined} onCheckedChange={onToggle} aria-label={`The crew may use ${ENGINE_NAMES[tool]}`} />
      </div>
    </SetRow>
  );
}

/* ── Roles: a role pinned to a tool and model, or one of your own; and what every agent is told ── */
function Roles({ a, p, setPrefs }: { a: ManagersApi; p: CaptainPrefs; setPrefs: Setters["setPrefs"] }) {
  const roles = p.roles ?? [];
  const save = (next: RolePin[]) => setPrefs({ roles: next.length ? next : null });
  const taken = new Set(roles.map((r) => r.name.toLowerCase()));
  const nextName = COMMON_ROLES.find((r) => !taken.has(r.toLowerCase())) ?? "My role";
  return (
    <>
      <SetSection title="Roles" action={roles.length < ROLES_MAX ? <Button variant="outline" size="sm" onClick={() => save([...roles, { name: nextName }])} data-testid="cset-add-role"><Icon name="plus" size={13} /> Add role</Button> : undefined}>
        {!roles.length && <SetRow label="The Captain picks every role's tool" />}
        {roles.map((r, i) => (
          <RoleRow key={`${i}:${r.name}`} a={a} r={r} onChange={(nr) => save(roles.map((x, j) => (j === i ? nr : x)))} onRemove={() => save(roles.filter((_, j) => j !== i))} />
        ))}
        <datalist id="cset-roles">
          {COMMON_ROLES.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </SetSection>
      <SetSection title="Every agent gets">
        <SetRow label="Project rules" stack>
          <SavedText value={p.rules ?? ""} max={RULES_MAX} rows={5} placeholder={"Use pnpm, never npm.\nEvery change needs a test."} label="Project rules" onSave={(v) => setPrefs({ rules: v || null })} />
        </SetRow>
      </SetSection>
    </>
  );
}

function RoleRow({ a, r, onChange, onRemove }: { a: ManagersApi; r: RolePin; onChange: (r: RolePin) => void; onRemove: () => void }) {
  const { state } = useMachine(a.identity);
  const tools = state.tools.filter((f) => f.path && !f.unavailable).map((f) => f.tool as EngineTool);
  const concrete = r.tool && r.tool !== "other" ? r.tool : null;
  const own = !COMMON_ROLES.some((x) => x.toLowerCase() === r.name.toLowerCase());
  const drop = <K extends keyof RolePin>(o: RolePin, k: K): RolePin => {
    const { [k]: _x, ...rest } = o;
    return rest as RolePin;
  };
  return (
    <div className="set-row2 cset-role" data-set-row="" data-testid="cset-role">
      <div className="cset-role-top">
        <SavedInput className="cset-role-name" value={r.name} list="cset-roles" label="Role" max={60} onSave={(name) => name && onChange({ ...r, name })} />
        <Picker
          label={`${r.name}'s tool`}
          value={r.tool ?? ""}
          options={[{ value: "", label: "Captain picks" }, { value: "other", label: "Another tool than the writer" }, ...tools.map((t) => ({ value: t, label: ENGINE_NAMES[t] ?? t, mark: <EngineMark tool={t} size={13} /> }))]}
          onChange={(tool) => onChange(tool ? drop({ ...r, tool: tool as EngineTool | "other" }, "model") : drop(drop(r, "tool"), "model"))}
        />
        {concrete ? <RoleModel a={a} tool={concrete} value={r.model ?? ""} onChange={(model) => onChange(model ? { ...r, model } : drop(r, "model"))} /> : null}
        <IconButton size="sm" icon={<Icon name="x" size={13} />} label={`Remove ${r.name}`} onClick={onRemove} />
      </div>
      {own && <SavedInput className="cset-role-brief" value={r.brief ?? ""} label={`What a ${r.name} does`} placeholder="What it does" max={300} onSave={(brief) => onChange(brief ? { ...r, brief } : drop(r, "brief"))} />}
    </div>
  );
}

function RoleModel({ a, tool, value, onChange }: { a: ManagersApi; tool: EngineTool; value: string; onChange: (m: string) => void }) {
  const listed = useEngineModelInfo(tool, a.identity).filter((x) => x.id !== "auto");
  return <Picker label="Model" value={value} options={[{ value: "", label: "Its own pick" }, ...listed.map((x) => ({ value: x.id, label: x.label }))]} onChange={onChange} />;
}

/* ── Permissions: what the crew may run, and what it never touches ── */
function Perms({ p, setPrefs }: { p: CaptainPrefs; setPrefs: Setters["setPrefs"] }) {
  const levels = permsOf(p);
  const globs = p.keepOut ?? [];
  const [glob, setGlob] = useState("");
  const add = () => {
    const g = cleanGlob(glob);
    if (!g || globs.includes(g)) return setGlob("");
    setPrefs({ keepOut: [...globs, g] });
    setGlob("");
  };
  return (
    <>
      <SetSection title="The crew may run">
        {COMMAND_CLASSES.map((k: CommandClass) => {
          const always = ALWAYS_ASKS.includes(k);
          const opts: [PermLevel, ReactNode][] = always ? [["ask", "Ask"], ["never", "Never"]] : [["allow", "Allow"], ["ask", "Ask"], ["never", "Never"]];
          return (
            <SetRow key={k} label={CLASS_LABEL[k].label} help={CLASS_LABEL[k].hint} setting={`perm-${k}`}>
              <Choice<PermLevel> label={CLASS_LABEL[k].label} value={levels[k]} options={opts} onChange={(v) => setPrefs({ perms: { [k]: v } })} />
            </SetRow>
          );
        })}
      </SetSection>
      <SetSection title="Never touch">
        {globs.length > 0 && (
          <div className="set-row2 cset-globs" data-set-row="">
            {globs.map((g) => (
              <span key={g} className="cset-glob">
                <code>{g}</code>
                <button type="button" aria-label={`Allow ${g} again`} onClick={() => setPrefs({ keepOut: globs.filter((x) => x !== g).length ? globs.filter((x) => x !== g) : null })}>
                  <Icon name="x" size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <SetRow label="Add a path" htmlFor="cset-glob" onSubmit={add}>
          <div className="cset-add">
            <Input id="cset-glob" value={glob} placeholder="infra/**" maxLength={200} onChange={(e) => setGlob(e.target.value)} disabled={globs.length >= KEEP_OUT_MAX} />
            <Button type="submit" variant="outline" size="sm" disabled={!cleanGlob(glob)}>
              Add
            </Button>
          </div>
        </SetRow>
      </SetSection>
    </>
  );
}

/* ── Checks: Settings › Checks unless set here ── */
function Checks({ a, m, p, set, setPrefs }: { a: ManagersApi; m: ManagerView; p: CaptainPrefs } & Setters) {
  const { state } = useMachine(a.identity);
  const tools = state.tools.filter((f) => f.path && !f.unavailable).map((f) => f.tool as EngineTool);
  const review = p.review ?? "";
  return (
    <SetSection>
      <SetRow label="Check finished steps">
        <Switch checked={m.checkWork !== false} onCheckedChange={(checkWork) => set({ checkWork })} aria-label="Check finished steps" />
      </SetRow>
      <SetRow label="Second review by">
        <Picker
          label="Second review by"
          value={review}
          options={[{ value: "", label: "As in Settings" }, { value: "off", label: "Off" }, { value: "auto", label: "Another tool" }, ...tools.map((t) => ({ value: t, label: ENGINE_NAMES[t] ?? t, mark: <EngineMark tool={t} size={13} /> }))]}
          onChange={(v) => setPrefs({ review: v || null })}
        />
      </SetRow>
      <SetRow label="Walk the change in a browser">
        <Choice<"" | "on" | "off"> label="Walk the change in a browser" value={p.walk === undefined ? "" : p.walk ? "on" : "off"} options={[["", "As in Settings"], ["on", "On"], ["off", "Off"]]} onChange={(v) => setPrefs({ walk: v === "" ? null : v === "on" })} />
      </SetRow>
      <SetRow label="Tries per step">
        <Choice<"1" | "2" | "3"> label="Tries per step" value={String(p.tries ?? TRIES_DEFAULT) as "1" | "2" | "3"} options={[["1", "1"], ["2", "2"], ["3", "3"]]} onChange={(v) => setPrefs({ tries: Number(v) })} />
      </SetRow>
      <SetRow label="After the last try">
        <Choice<AfterTries> label="After the last try" value={p.afterTries ?? "ask"} options={[["ask", "Ask me"], ["other", "Try another tool"], ["skip", "Skip the step"]]} onChange={(afterTries) => setPrefs({ afterTries })} />
      </SetRow>
    </SetSection>
  );
}

/* ── Shipping ── */
function Shipping({ m, p, setPrefs }: { m: ManagerView; p: CaptainPrefs } & Setters) {
  const ship = m.ship ?? "folder";
  return (
    <SetSection>
      <SetRow label="Branch names start with" htmlFor="cset-prefix">
        <SavedInput id="cset-prefix" className="cset-short" value={p.branchPrefix ?? BRANCH_PREFIX_DEFAULT} label="Branch names start with" max={40} onSave={(v) => setPrefs({ branchPrefix: v && v !== BRANCH_PREFIX_DEFAULT ? v : null })} />
      </SetRow>
      <SetRow label="Pull requests open as drafts">
        <Switch checked={!!p.draftPr} disabled={ship !== "pr"} title={ship !== "pr" ? "When a goal is done opens a pull request" : undefined} onCheckedChange={(draftPr) => setPrefs({ draftPr })} aria-label="Pull requests open as drafts" />
      </SetRow>
      <SetRow label="Pull requests go into" htmlFor="cset-base">
        <SavedInput id="cset-base" className="cset-short" value={p.base ?? ""} placeholder="The repo's default" label="Pull requests go into" max={100} onSave={(v) => setPrefs({ base: v || null })} />
      </SetRow>
      <SetRow label="Bring finished steps in">
        <Choice<BringWhen> label="Bring finished steps in" value={p.bring ?? "needed"} options={[["needed", "When the next step needs them"], ["each", "As each passes"]]} onChange={(bring) => setPrefs({ bring })} />
      </SetRow>
    </SetSection>
  );
}

/* ── Limits ── */
function Limits({ m, p, set, setPrefs }: { m: ManagerView; p: CaptainPrefs } & Setters) {
  const quiet = QUIET.find((q) => (q.q && m.quiet ? q.q.from === m.quiet.from && q.q.to === m.quiet.to : !q.q && !m.quiet))?.value ?? "none";
  const wakes = [...new Set([20, 40, 80, m.dailyWakes])].sort((x, y) => x - y);
  const day = [...new Set([0, 5, 10, 20, 50, p.usdDay ?? 0])].sort((x, y) => x - y);
  const goal = [...new Set([0, 2, 5, 10, 25, p.usdGoal ?? 0])].sort((x, y) => x - y);
  const days = p.days ?? [0, 1, 2, 3, 4, 5, 6];
  const today = m.spend && m.spend.day === new Date().toLocaleDateString("en-CA") ? m.spend.usd : 0;
  const toggleDay = (d: number) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
    if (!next.length) return;
    setPrefs({ days: next.length === 7 ? null : next });
  };
  return (
    <SetSection>
      <SetRow label="Captain turns a day">
        <Picker label="Captain turns a day" value={m.dailyWakes} options={wakes.map((n) => ({ value: n, label: String(n), text: turnsWord(n) }))} onChange={(dailyWakes) => set({ dailyWakes })} />
      </SetRow>
      <SetRow label="Spend a day" {...(today > 0 ? { meta: `Captain today ${usd(today)}` } : {})}>
        <Picker label="Spend a day" value={p.usdDay ?? 0} options={day.map((n) => ({ value: n, label: n ? usd(n) : "No cap" }))} onChange={(n) => setPrefs({ usdDay: n || null })} />
      </SetRow>
      <SetRow label="Spend a goal">
        <Picker label="Spend a goal" value={p.usdGoal ?? 0} options={goal.map((n) => ({ value: n, label: n ? usd(n) : "No cap" }))} onChange={(n) => setPrefs({ usdGoal: n || null })} />
      </SetRow>
      <SetRow label="Quiet hours">
        <Picker label="Quiet hours" value={quiet} options={QUIET.map((q) => ({ value: q.value, label: q.label }))} onChange={(v) => set({ quiet: QUIET.find((q) => q.value === v)?.q ?? null })} />
      </SetRow>
      <SetRow label="Works on">
        <div className="cset-days" role="group" aria-label="Works on">
          {DAYS.map((d, i) => (
            <button key={i} type="button" aria-pressed={days.includes(i)} aria-label={DAY_NAMES[i]} title={DAY_NAMES[i]} onClick={() => toggleDay(i)}>
              {d}
            </button>
          ))}
        </div>
      </SetRow>
    </SetSection>
  );
}

/* ── What it knows ── */
function Knows({ m, set, confirm }: { m: ManagerView; set: Setters["set"]; confirm: ReturnType<typeof useConfirm>[0] }) {
  const lines = [...(m.notes?.learned ?? []), ...(m.notes?.next ?? []).map((n) => n.text)];
  return (
    <SetSection
      action={
        lines.length ? (
          <Button variant="outline" size="sm" onClick={() => confirm({ title: "Forget everything it learned?", body: "Its notes on this project go. Plans and settings stay.", action: "Forget", onConfirm: () => set({ forget: "all" }) })}>
            Forget everything
          </Button>
        ) : undefined
      }
    >
      {!lines.length && <SetRow label="Nothing yet" />}
      {lines.map((l) => (
        <SetRow key={l} label={l} className="cset-note">
          <Button variant="ghost" size="sm" onClick={() => set({ forget: l })}>
            Forget
          </Button>
        </SetRow>
      ))}
    </SetSection>
  );
}

/* ── Small parts ── */
const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const usd = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(n % 1 ? 2 : 0)}`);

/** A text field that saves when you leave it or press Enter, and follows the saved value when it changes elsewhere. */
function SavedInput({ value, onSave, label, max, id, className, placeholder, list }: { value: string; onSave: (v: string) => void; label: string; max: number; id?: string; className?: string; placeholder?: string; list?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const save = () => {
    const t = v.trim();
    if (t !== value) onSave(t);
  };
  return (
    <Input
      {...(id ? { id } : {})}
      {...(className ? { className } : {})}
      {...(placeholder ? { placeholder } : {})}
      {...(list ? { list } : {})}
      aria-label={label}
      value={v}
      maxLength={max}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.preventDefault(), save(), (e.target as HTMLInputElement).blur());
        if (e.key === "Escape") setV(value);
      }}
    />
  );
}

function SavedText({ value, onSave, label, max, rows, placeholder }: { value: string; onSave: (v: string) => void; label: string; max: number; rows: number; placeholder: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <textarea className="cset-text" aria-label={label} rows={rows} maxLength={max} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() !== value && onSave(v.trim())} />;
}
