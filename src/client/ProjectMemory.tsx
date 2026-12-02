import { useEffect, useState } from "react";
import type { BrainEntry, BrainKind, BrainRepo } from "../brain.js";
import { api } from "./api.js";
import { Icon } from "./icons.js";
import type { Identity } from "./storage.js";
import { relTime, useConfirm } from "./ui.js";
import { Choice, Switch } from "./settings-kit.js";
import { RuleForm, RuleHow, type RuleDraft } from "./RuleForm.js";
import { formatNumber, t as translate, tPlural, useT, type MessageKey } from "./i18n/index.js";

const KINDS: [BrainKind, string][] = [
  ["decision", "Decision"],
  ["pitfall", "Pitfall"],
  ["convention", "Convention"],
  ["fact", "Fact"],
];
/** Every kind's name, a correction's included: those come from runs, so they aren't among the kinds a person adds. */
const KIND_NAME: Record<BrainKind, string> = { correction: "Correction", decision: "Decision", pitfall: "Pitfall", convention: "Convention", fact: "Fact" };
const KIND_KEYS: Record<BrainKind, MessageKey> = { correction: "settings.memory.kind.correction", decision: "settings.memory.kind.decision", pitfall: "settings.memory.kind.pitfall", convention: "settings.memory.kind.convention", fact: "settings.memory.kind.fact" };
const kindLabel = (k: BrainKind) => translate(KIND_KEYS[k], KIND_NAME[k] ?? k);

/**
 * Project memory (brain.ts): what agents learned working on each repository, from every finished run and every save_lesson,
 * and what each agent starting there is briefed with. Here a person reads all of it and puts it right: edits a lesson, pins one
 * so it is never dropped, forgets one, or adds one (org memory, 2026-10-31: "a wrong or outdated memory corrected").
 */
export function ProjectMemory({ identity }: { identity: Identity }) {
  const t = useT();
  // `mayToggle`: whether this person may turn learning off or on for the workspace (its admins and owners); absent on your own computer, where it is yours.
  const [state, setState] = useState<{ enabled: boolean; repos: BrainRepo[]; mayToggle?: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [entries, setEntries] = useState<BrainEntry[] | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [draft, setDraft] = useState<{ text: string; kind: BrainKind }>({ text: "", kind: "decision" });
  /** A rule being written (`new`) or put right (its entry's id), on the open repo (rules.ts). */
  const [rule, setRule] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [ask, confirmUI] = useConfirm();
  const load = () => void api<{ enabled: boolean; repos: BrainRepo[]; mayToggle?: boolean }>(identity, "/api/brain").then(setState, (e: Error) => setError(e.message));
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  const q = (repo: string, more = "") => `repo=${encodeURIComponent(repo)}${more}`;
  const loadRepo = (repo: string) => void api<{ entries: BrainEntry[] }>(identity, `/api/brain/entries?${q(repo)}`).then((r) => setEntries(r.entries), (e: Error) => setError(e.message));
  useEffect(() => (open ? loadRepo(open) : setEntries(null)), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
      if (open) loadRepo(open);
      load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  if (!state) return null;
  // Pinned first, then mistakes agents were corrected for, then what agents were told most, then the newest; retired ones apart.
  const sorted = [...(entries ?? [])].filter((e) => !e.retired).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || Number(b.kind === "correction") - Number(a.kind === "correction") || b.uses - a.uses || b.at - a.at);
  const retired = (entries ?? []).filter((e) => e.retired).sort((a, b) => b.retired!.at - a.retired!.at);
  const check = (repo: string, e: BrainEntry, take: boolean) => void act(() => api(identity, `/api/brain/check?${q(repo, `&id=${e.id}`)}`, { method: "POST", body: JSON.stringify({ take }) }));
  const putRule = (repo: string, id: string | null, r: RuleDraft) => void act(() => api(identity, `/api/brain/rule?${q(repo, id ? `&id=${id}` : "")}`, { method: "POST", body: JSON.stringify(r) })).then((ok) => ok && setRule(null));
  return (
    <div className="settings-block set-card mem-card brain-card">
      {confirmUI}
      <div className="set-row">
        <div>
          {/* Its title with how many lessons it holds, as the kit's memory panel counts its memories. */}
          <div className="set-label">
            {t("settings.memory.title", "Project memory")}
            {state.repos.length > 0 && <span className="mem-count">{state.repos.reduce((n, r) => n + r.count, 0)}</span>}
          </div>
          <div className={`muted small${state.enabled ? "" : " mem-off"}`}>
            {state.enabled
              ? t("settings.memory.onHint", "What agents learned working on each repository: decisions, pitfalls and their fixes, conventions. Every agent starting on one, in any tool, is told what bears on its task. Agents add to it as they work; put anything wrong right here.")
              : t("settings.memory.offHint", "Agents learn nothing from their runs, and nobody is briefed. What is listed is kept until you delete it.")}
            {state.mayToggle === false && t("settings.memory.adminOnly", " Only admins and owners turn learning off or on.")}
          </div>
        </div>
        <Switch aria-label={t("settings.memory.toggleAria", "Learn from every run")} checked={state.enabled} disabled={state.mayToggle === false} onCheckedChange={(on) => void act(() => api(identity, "/api/brain/settings", { method: "POST", body: JSON.stringify({ enabled: on }) }))} />
      </div>
      {state.repos.length === 0 ? (
        <p className="mem-empty">{t("settings.memory.empty", "Nothing learned yet. It fills in as agents finish work in a repository.")}</p>
      ) : (
        <div className="brain-repos">
          {state.repos.map((r) => (
            <div key={r.key} className="brain-repo">
              <button type="button" className="brain-repo-head" aria-expanded={open === r.key} onClick={() => setOpen(open === r.key ? null : r.key)}>
                <Icon name={open === r.key ? "chevronDown" : "chevronRight"} size={13} />
                <span className="brain-repo-name">{r.name}</span>
                <span className="muted small">
                  {tPlural("settings.memory.lessons", r.count, { one: "{count} lesson", other: "{count} lessons" })}{r.sessions ? tPlural("settings.memory.fromSessions", r.sessions, { one: " · from {count} session", other: " · from {count} sessions" }) : ""} · {relTime(r.at) === "now" ? t("settings.memory.justNow", "just now") : t("settings.memory.ago", "{time} ago", { time: relTime(r.at) })}
                </span>
              </button>
              {open === r.key && (
                <div className="brain-entries">
                  {sorted.map((e) => (
                    <div key={e.id} className="mem-row brain-row">
                      <span className={`brain-kind k-${e.kind}`}>{kindLabel(e.kind)}</span>
                      {editing?.id === e.id ? (
                        <form
                          className="brain-edit"
                          onSubmit={(ev) => {
                            ev.preventDefault();
                            void act(() => api(identity, `/api/brain/entry?${q(r.key, `&id=${e.id}`)}`, { method: "PATCH", body: JSON.stringify({ text: editing.text }) })).then((ok) => ok && setEditing(null));
                          }}
                        >
                          <input autoFocus value={editing.text} maxLength={400} aria-label={t("settings.memory.lessonAria", "The lesson")} onChange={(ev) => setEditing({ id: e.id, text: ev.target.value })} onKeyDown={(ev) => ev.key === "Escape" && setEditing(null)} />
                          <button type="submit" className="btn primary small">{t("settings.account.save", "Save")}</button>
                        </form>
                      ) : (
                        <div className="mem-text">{e.text}</div>
                      )}
                      <div className="mem-meta">
                        {e.from.tool === "person" ? t("settings.memory.addedBy", "Added by {name}", { name: e.from.name }) : t("settings.memory.learnedBy", "Learned by {name}", { name: e.from.name })}
                        {e.from.title ? t("settings.memory.inTitle", " in “{title}”", { title: e.from.title }) : ""}
                        {e.from.surface ? ` (${e.from.surface === "code" ? "Code" : "Agents"})` : ""} · {relTime(e.at) === "now" ? t("settings.memory.justNow", "just now") : t("settings.memory.ago", "{time} ago", { time: relTime(e.at) })}
                        {e.uses ? tPlural("settings.memory.toldTimes", e.uses, { one: " · told {count} time", other: " · told {count} times" }) : ""}
                      </div>
                      {e.kind === "correction" &&
                        (rule === e.id && e.check?.how && e.check.how !== "command" ? (
                          <RuleForm start={{ text: e.text, how: e.check.how, pattern: e.check.pattern ?? "", ...(e.check.only ? { only: e.check.only } : {}), ...(e.check.except ? { except: e.check.except } : {}) }} onCancel={() => setRule(null)} onSave={(d) => putRule(r.key, e.id, d)} />
                        ) : (
                          <Proof e={e} onCheck={(take) => check(r.key, e, take)} onEdit={() => setRule(e.id)} />
                        ))}
                      <span className="brain-acts">
                        <button type="button" className={`icon-btn tiny${e.pinned ? " on" : ""}`} aria-pressed={!!e.pinned} aria-label={e.pinned ? t("settings.memory.unpin", "Unpin") : t("settings.memory.pin", "Pin: never dropped")} title={e.pinned ? t("settings.memory.pinnedTitle", "Pinned: never dropped") : t("settings.memory.pin", "Pin: never dropped")} onClick={() => void act(() => api(identity, `/api/brain/entry?${q(r.key, `&id=${e.id}`)}`, { method: "PATCH", body: JSON.stringify({ pinned: !e.pinned }) }))}>
                          <Icon name="flag" size={13} />
                        </button>
                        <button type="button" className="icon-btn tiny" aria-label={t("settings.memory.edit", "Edit")} title={t("settings.memory.edit", "Edit")} onClick={() => setEditing({ id: e.id, text: e.text })}>
                          <Icon name="pencil" size={13} />
                        </button>
                        <button type="button" className="icon-btn tiny" aria-label={t("settings.memory.forget", "Forget this")} title={t("settings.memory.forget", "Forget this")} onClick={() => ask({ title: t("settings.memory.forgetTitle", "Forget this lesson?"), body: e.text.slice(0, 140), action: t("settings.memory.forgetAction", "Forget lesson"), onConfirm: () => void act(() => api(identity, `/api/brain/entry?${q(r.key, `&id=${e.id}`)}`, { method: "DELETE" })) })}>
                          <Icon name="x" size={13} />
                        </button>
                      </span>
                    </div>
                  ))}
                  {retired.length > 0 && (
                    <details className="brain-retired">
                      <summary>
                        {tPlural("settings.memory.retiredSummary", retired.length, { one: "{count} retired: out of agents' briefings", other: "{count} retired: out of agents' briefings" })}
                      </summary>
                      {retired.map((e) => (
                        <div key={e.id} className="mem-row brain-row">
                          <span className={`brain-kind k-${e.kind}`}>{kindLabel(e.kind)}</span>
                          <div className="mem-text">{e.text}</div>
                          <div className="mem-meta">
                            {e.retired!.why} · {relTime(e.retired!.at) === "now" ? t("settings.memory.justNow", "just now") : t("settings.memory.ago", "{time} ago", { time: relTime(e.retired!.at) })}
                          </div>
                          <span className="brain-acts">
                            <button type="button" className="btn ghost small" onClick={() => void act(() => api(identity, `/api/brain/entry?${q(r.key, `&id=${e.id}`)}`, { method: "PATCH", body: JSON.stringify({ restore: true }) }))}>
                              {t("settings.memory.bringBack", "Bring back")}
                            </button>
                          </span>
                        </div>
                      ))}
                    </details>
                  )}
                  {/* A rule every change here is checked for (rules.ts), written by hand. */}
                  {rule === "new" ? (
                    <RuleForm start={{ text: "", how: "lines", pattern: "" }} onCancel={() => setRule(null)} onSave={(d) => putRule(r.key, null, d)} saveWord={t("settings.memory.addRuleSave", "Add the rule")} />
                  ) : (
                    <button type="button" className="btn ghost small brain-add-rule" onClick={() => setRule("new")}>
                      <Icon name="plus" size={13} /> {t("settings.memory.addRuleBtn", "Add a rule every change is checked for")}
                    </button>
                  )}
                  <form
                    className="mem-add brain-add"
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      const t = draft.text.trim();
                      if (!t) return;
                      void act(() => api(identity, `/api/brain/entries?${q(r.key)}`, { method: "POST", body: JSON.stringify(draft) })).then((ok) => ok && setDraft({ ...draft, text: "" }));
                    }}
                  >
                    <input value={draft.text} maxLength={400} placeholder={t("settings.memory.addPlaceholder", "Something every agent on {repo} should know…", { repo: r.name })} aria-label={t("settings.memory.addAria", "A lesson to add")} onChange={(ev) => setDraft({ ...draft, text: ev.target.value })} />
                    <Choice<BrainKind> label={t("settings.memory.kindAria", "What kind of lesson")} value={draft.kind} onChange={(kind) => setDraft({ ...draft, kind })} options={KINDS.map(([k]) => [k, kindLabel(k)] as const)} />
                    <button type="submit" className="btn primary small" disabled={!draft.text.trim()}>
                      {t("settings.memory.addBtn", "Add")}
                    </button>
                  </form>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="form-error set-note" role="alert">
        {error}
      </p>
    </div>
  );
}

/**
 * Whether a correction is holding: how often the mistake was corrected, how often agents have been told since without it coming
 * back, and the check behind it when there is one (how often it ran and caught it), with the one thing to do about it.
 */
function Proof({ e, onCheck, onEdit }: { e: BrainEntry; onCheck: (take: boolean) => void; onEdit: () => void }) {
  const t = useT();
  const seen = e.seen ?? 1;
  const since = Math.max(0, e.uses - (e.usesAtSeen ?? 0));
  const c = e.check;
  // A rule read off the change (rules.ts): how it is checked, how often it caught something, and its own few things to do.
  if (c?.how && c.how !== "command" && c.pattern) {
    return (
      <div className="brain-proof">
        <span>
          {c.state === "added" ? t("settings.memory.rule.added", "Every change is checked") : c.state === "declined" ? t("settings.memory.rule.declined", "Not checked") : t("settings.memory.rule.proposed", "Offered as a rule")}: <RuleHow check={{ how: c.how, pattern: c.pattern, ...(c.only ? { only: c.only } : {}), ...(c.except ? { except: c.except } : {}) }} />
          {c.state === "added" && c.runs ? t("settings.memory.rule.stats", " · {runs} changes checked, caught {caught}", { runs: formatNumber(c.runs), caught: formatNumber(c.caught ?? 0) }) : ""}
        </span>
        {c.state === "proposed" && (
          <button type="button" className="btn primary small" onClick={() => onCheck(true)}>
            {t("settings.memory.rule.keep", "Keep it")}
          </button>
        )}
        <button type="button" className="btn ghost small" onClick={onEdit}>
          {t("settings.memory.edit", "Edit")}
        </button>
        {c.state === "added" ? (
          <button type="button" className="btn ghost small" onClick={() => onCheck(false)}>
            {t("settings.memory.rule.turnOff", "Turn off")}
          </button>
        ) : c.state === "declined" ? (
          <button type="button" className="btn ghost small" onClick={() => onCheck(true)}>
            {t("settings.memory.rule.turnOn", "Turn on")}
          </button>
        ) : (
          <button type="button" className="btn ghost small" onClick={() => onCheck(false)}>
            {t("settings.memory.rule.no", "No")}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="brain-proof">
      <span>
        {tPlural("settings.memory.proof.corrected", seen, { one: "Corrected once", other: "Corrected {count} times" })}
        {since ? tPlural("settings.memory.proof.since", since, { one: " · agents told {count} time since, not back yet", other: " · agents told {count} times since, not back yet" }) : ""}
      </span>
      {c?.state === "added" && (
        <>
          <span>
            {t("settings.memory.proof.runs", "Friday runs")} <code>{c.command}</code>{c.runs ? t("settings.memory.proof.runsStats", " · ran {runs} times, caught it {caught}", { runs: formatNumber(c.runs), caught: formatNumber(c.caught ?? 0) }) : ""}
          </span>
          <button type="button" className="btn ghost small" onClick={() => onCheck(false)}>
            {t("settings.memory.proof.stop", "Stop running it")}
          </button>
        </>
      )}
      {c?.state === "proposed" && (
        <>
          <span>
            {t("settings.memory.proof.cameBack", "It came back after agents were told: add as a check?")} <code>{c.command}</code>
          </span>
          <button type="button" className="btn primary small" onClick={() => onCheck(true)}>
            {t("settings.memory.proof.addCheck", "Add the check")}
          </button>
          <button type="button" className="btn ghost small" onClick={() => onCheck(false)}>
            {t("settings.memory.rule.no", "No")}
          </button>
        </>
      )}
      {(c?.state === "suggested" || c?.state === "declined") && (
        <>
          <span>
            {c.state === "declined" ? t("settings.memory.proof.declined", "Check not wanted") : t("settings.memory.proof.suggested", "A check could catch it")}: <code>{c.command}</code>
          </span>
          <button type="button" className="btn ghost small" onClick={() => onCheck(true)}>
            {t("settings.memory.proof.addIt", "Add it")}
          </button>
        </>
      )}
    </div>
  );
}
