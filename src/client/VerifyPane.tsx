/**
 * Watch it verify (verdict.ts; the proof-everywhere mock's fifth frame): a run's check in the side panel. Its stages down the side
 * (Read its claims, Scoped the change, Ran the tests, Build…), each with its state and time; beside them the one picked. Friday's
 * runner hands a command's output back when it ends, so a stage under way shows its clock, and its output as soon as it lands: the
 * panel redraws on every event the check keeps.
 *
 * Redrawn 2026-12-02 from Arun's screenshots of a real run ("this gives me nothing really idk what im looking at", "better design for
 * this too", "also buggy"): the tests stage leads with what failed, test by test (test-failures.ts), the whole output folded under
 * it with long lines cut; the review stage lists each issue as its own item, the extra areas as path and what, what it looked at as
 * chips; the scope stage's files scroll inside the pane under a sticky count, by folder when there are many.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { MAIN_LANE, type SessionEvent } from "../types.js";
import type { SessionState } from "../session/projection.js";
import { claimWords } from "../claims.js";
import { agentNameFor } from "./agent-name.js";
import { blockingIssues, checkCounts, chipsOf, extraParts, issueLine, followRun, ladderOf, linesOf, MAX_TRIES, stageLabel, took, verdictOf, verdictWords, type StageKey, type VerdictBody, type VerifyCheck, type VerifyFile, type VerifyStage } from "../verdict.js";
import { checkStateOf, fixFirstText } from "../check-state.js";
import { clock, consoleText, failedStep, networkText, walkSlug, type WalkWidth } from "../walk.js";
import { WalkPlayer } from "./WalkPlayer.js";
import { SegmentedControl } from "./components/affect/segmented-control.js";
import { CodeBlock } from "./components/affect/code-block.js";
import { failLine, lastLines, type TestFailure } from "../test-failures.js";
import { EngineMark } from "./BrandMarks.js";
import { Icon } from "./icons.js";
import { Badge } from "./components/affect/badge.js";
import { FileChip, IssueItem } from "./IssueItem.js";
import { failuresOfCheck, Since, VMark, stageMark, verdictLine } from "./EvidenceCard.js";
import { useVerify } from "./verify-open.js";
import { ReviewerSetting, ReviewWith } from "./ReviewWith.js";
import type { Identity } from "./storage.js";
import "./verify.css";

const at = (ts: number, secs = false) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(secs ? { second: "2-digit" } : {}) });
const num = (n: number) => n.toLocaleString("en-US");

/** What the person asked for in this chain of tries: the last thing a person told the lane before its first run. */
function askOf(events: readonly SessionEvent[], lane: string, before: number): string {
  const e = events.findLast((x) => x.seq < before && (x.lane ?? MAIN_LANE) === lane && x.body.type === "instruction" && x.actor.kind === "human");
  return e?.body.type === "instruction" ? e.body.text.trim().split("\n")[0]!.slice(0, 80) : "";
}

/** Whoever may steer the lane gets a way to send it words (Workbench: straight to the agent, or as a suggestion), else null. */
export type Steer = (lane: string) => ((text: string) => void) | null;
/** Who reviews, picked here (ReviewWith.tsx): for the session's owner on this computer. */
export type Pick = { invite: string; identity: Identity; onError?: ((msg: string) => void) | undefined };

export function VerifyPane({ sid, state, events, steer, pick, invite }: { sid: string; state: SessionState; events: readonly SessionEvent[]; steer?: Steer | undefined; pick?: Pick | undefined; invite?: string | undefined }) {
  const open = useVerify(sid);
  // Where the log stood as it was opened: a run checked after that on its lane (the try a send-back made, the next run) is shown in
  // its place as it lands (followRun), live, with no reload (Arun, 2026-12-05: "make sure the check is dynamic").
  const mark = useMemo(() => events.at(-1)?.seq ?? 0, [open?.lane, open?.run, open?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = open ? followRun(events, open.lane, open.run, mark) : 0;
  const v = useMemo(() => (open ? verdictOf(events, open.lane, run) : null), [events.length, open?.lane, run]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !v) return <div className="vfp vfp-empty">Nothing being checked here.</div>;
  // A stage asked for again (the card's "+2 more") picks it again, over what was picked here; a newer run followed is drawn afresh.
  return <VerifyBody key={`${open.lane}:${run}:${open.stage ?? ""}:${open.at ?? 0}`} v={v} lane={open.lane} first={run === open.run ? (open.stage ?? null) : null} sid={sid} state={state} events={events} steer={steer} pick={pick} invite={invite ?? pick?.invite} />;
}

type Tab = "proof" | "walk" | "output" | "runs";
/** What the Proof tab shows beside its list: a check by kind, the walk at a width (and the step to seek to), the review, or the claim. */
type Shown = { kind: "check"; key: StageKey } | { kind: "walk"; width: WalkWidth; step?: number; at?: number } | { kind: "review" } | { kind: "claim" };

/**
 * The Check panel (spec 19 mock, frame 6): the ask and the verdict over four tabs. Proof leads with the evidence: the steps down the
 * side (the tests, the build, each width walked with its steps numbered, the review) and beside them the picked one: the walk's video
 * large with what it expected and saw, its console and its network, or a check's output in plain words. Walk is the walk as YAML,
 * Output every command's output, Runs the tries. The internal stages (claims, scope) are gone; a claim shows only when nothing backed it.
 */
/**
 * The panel's verdict: the chat card's own line (EvidenceCard verdictLine), the stage under way picked the way the card picks it, so
 * the two never say different things about one run (the card said "Needs you" while this said "Failed", 2026-12-05).
 */
export const panelVerdict = (v: VerdictBody) => verdictLine(v, v.stages.find((s) => s.state === "running" && s.key !== "claims" && s.key !== "scope"));

const issuesWord = (n: number) => (n ? `${n} ${n === 1 ? "issue" : "issues"}` : "no issues");

/** A check's row: its name, as the mock has it ("Tests"), with its counts at the right. */
const ROW_NAME: Record<VerifyCheck["kind"], string> = { tests: "Tests", build: "Build", lint: "Lint", types: "Types" };
/** "24 pass, 2 fail", "passes", "couldn't run": a check's row, at the right. */
export function rowCounts(c: VerifyCheck): string {
  if (!c.ran) return "couldn't run";
  if (c.kind !== "tests") return c.ok ? "passes" : "fails";
  const failed = c.ok ? 0 : c.failed || failuresOfCheck(c).length || c.failing?.length || 0;
  const parts = [c.passed !== undefined && `${c.passed} pass`, failed > 0 && `${failed} fail`].filter(Boolean);
  return parts.length ? parts.join(", ") : c.ok ? "pass" : "fail";
}

function VerifyBody({ v, lane, first, sid, state, events, steer, pick: chooser, invite }: { v: VerdictBody; lane: string; first: StageKey | null; sid: string; state: SessionState; events: readonly SessionEvent[]; steer?: Steer | undefined; pick?: Pick | undefined; invite?: string | undefined }) {
  const name = agentNameFor(state, lane);
  const ask = askOf(events, lane, v.root);
  const line = panelVerdict(v);
  const walks = v.walks ?? [];
  const failedWalk = walks.find((x) => x.ok === false);
  const failedCheck = v.checks.find((c) => c.ran && !c.ok);
  const unbacked = v.claim && !v.claim.backed ? v.claim : null;
  const firstShown = (): Shown => {
    if (first === "review") return { kind: "review" };
    if (first === "walk" && walks.length) return { kind: "walk", width: (failedWalk ?? walks[0]!).width };
    if (first && first !== "claims" && first !== "scope" && first !== "walk") return { kind: "check", key: first };
    if (failedCheck) return { kind: "check", key: failedCheck.kind };
    if (walks.some((x) => x.video)) return { kind: "walk", width: (failedWalk ?? walks.find((x) => x.video)!).width };
    const live = v.stages.find((s) => s.state === "running" && s.key !== "claims" && s.key !== "scope");
    if (live?.key === "review") return { kind: "review" };
    if (live && live.key !== "walk") return { kind: "check", key: live.key };
    if (unbacked) return { kind: "claim" };
    const c = v.checks.at(-1);
    return c ? { kind: "check", key: c.kind } : v.review ? { kind: "review" } : { kind: "claim" };
  };
  const [tab, setTab] = useState<Tab>("proof");
  const [shown, setShown] = useState<Shown>(firstShown);
  const [onStep, setOnStep] = useState<{ n: number; width: WalkWidth } | null>(null);
  const [walking, setWalking] = useState("");
  const runEnd = events.find((e) => e.seq === v.run);
  const stages = v.stages.filter((s) => s.key !== "claims" && s.key !== "scope");
  const checkStage = (k: StageKey) => v.stages.find((s) => s.key === k);
  const walkStage = checkStage("walk");
  const reviewStage = checkStage("review");
  const steerIt = steer?.(lane) ?? null;
  // The scope as the reviewer found it: the areas changed past the ask, or that it doesn't do what was asked.
  const extraN = v.review && !v.review.skipped ? (v.review.extra ?? []).length : 0;
  const past = extraN ? `${extraN} ${extraN === 1 ? "area" : "areas"} past the ask` : v.review && !v.review.skipped && v.review.matchesAsk === false ? "not what was asked" : "";
  const fix = steerIt && !v.sent && (v.phase === "needs" || v.phase === "failed") ? ((st) => (st.phase === "failed" ? () => steerIt(fixFirstText(st)) : null))(checkStateOf(events, lane, v.run)) : null;
  const walkAgain = invite && chooser && v.walk?.yaml && v.phase !== "checking" && walkStage?.state !== "running";
  const doWalk = async () => {
    setWalking("Walking…");
    try {
      const r = await fetch(`/api/sessions/${encodeURIComponent(sid)}/proof/walk?${new URLSearchParams({ invite: invite! })}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, run: v.run }) });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "It couldn't be walked again.");
      setWalking("");
    } catch (e) {
      setWalking("");
      chooser?.onError?.((e as Error).message);
    }
  };
  const tabs: { value: Tab; label: string }[] = [{ value: "proof", label: "Proof" }, ...(v.walk?.yaml ? [{ value: "walk" as const, label: "Walk" }] : []), { value: "output", label: "Output" }, { value: "runs", label: "Runs" }];
  const isOn = (x: Shown) => JSON.stringify({ ...shown, step: undefined, at: undefined }) === JSON.stringify({ ...x, step: undefined, at: undefined });
  return (
    <div className="vfp" aria-label="The check">
      <header className="vfp-top">
        <div className="vfp-titles">
          {/* Where it stands first, as a mark and its word (Arun, 2026-12-05: the side panels on affectUI, mock Q3gqzArAzw9fwjF6SjZtQ8). */}
          <div className={`vfp-verdict ${line.tone}`}>
            <span className={`vfp-mark ${line.tone}`} aria-hidden="true">
              {line.tone === "live" ? <span className="vf-spin" /> : <Icon name={line.tone === "pass" ? "check" : line.tone === "fail" ? "x" : "help"} size={11} />}
            </span>
            <span className="vfp-verdict-word">{line.word}</span>
          </div>
          <h4>{ask || "The work"}</h4>
          <p>
            {[name, `try ${v.try} of ${MAX_TRIES}`, v.where, v.commit, runEnd ? at(runEnd.ts) : ""].filter(Boolean).join(" · ")}
          </p>
          {chooser && (
            <div className="vfp-pickers">
              <ReviewerSetting identity={chooser.identity} sid={sid} invite={chooser.invite} lane={lane} onError={chooser.onError} />
              {v.phase === "checking" && !v.stages.some((s) => s.key === "review") && <ReviewWith sid={sid} invite={chooser.invite} lane={lane} v={v} onError={chooser.onError} />}
            </div>
          )}
        </div>
      </header>
      <div className="vfp-tabs">
        <SegmentedControl<Tab> variant="tray" kind="tabs" size="sm" aria-label="The check's views" value={tab} onChange={setTab} options={tabs} />
      </div>
      {tab === "proof" && (
        <div className="vfp-body">
          <ol className="vfp-stages" aria-label="Steps">
            {unbacked && (
              <li>
                <button type="button" className={`vfp-stage${isOn({ kind: "claim" }) ? " on" : ""}`} onClick={() => setShown({ kind: "claim" })}>
                  <VMark m="warn" />
                  <span>Said {claimWords(unbacked.kind)}, none ran</span>
                  <span className="vf-side" />
                </button>
              </li>
            )}
            {stages
              .filter((s) => s.key !== "walk" && s.key !== "review")
              .map((s) => {
                const c = v.checks.findLast((x) => x.kind === s.key);
                return (
                  <li key={s.key}>
                    <button type="button" className={`vfp-stage${isOn({ kind: "check", key: s.key }) ? " on" : ""}`} aria-current={isOn({ kind: "check", key: s.key })} onClick={() => setShown({ kind: "check", key: s.key })}>
                      <VMark m={stageMark(s)} />
                      <span className={s.state === "waiting" ? "vfp-wait" : s.state === "running" ? "vf-live" : ""}>{s.key in ROW_NAME ? ROW_NAME[s.key as VerifyCheck["kind"]] : stageLabel(s)}</span>
                      <span className="vf-side">{s.state === "running" && s.at ? <Since at={s.at} /> : c && s.state !== "waiting" ? rowCounts(c) : ""}</span>
                    </button>
                  </li>
                );
              })}
            <li>
              <button type="button" className={`vfp-stage${isOn({ kind: "review" }) ? " on" : ""}`} onClick={() => setShown({ kind: "review" })}>
                <VMark m={reviewStage ? stageMark(reviewStage) : "wait"} />
                <span className={!reviewStage || reviewStage.state === "skipped" ? "vfp-wait" : reviewStage.state === "running" ? "vf-live" : ""}>{reviewStage && v.review?.name && reviewStage.state !== "skipped" ? `Review by ${v.review.name}` : "Not reviewed"}</span>
                <span className="vf-side">{reviewStage?.state === "running" && reviewStage.at ? <Since at={reviewStage.at} /> : v.review && !v.review.skipped && reviewStage?.state !== "running" ? issuesWord((v.review.issues ?? []).length) : ""}</span>
              </button>
            </li>
            {past && (
              <li>
                <button type="button" className="vfp-stage" onClick={() => setShown({ kind: "review" })}>
                  <VMark m="warn" />
                  <span>Scope</span>
                  <span className="vf-side">{past}</span>
                </button>
              </li>
            )}
            {walks.map((x) => (
              <li key={x.width} className="vfp-walk">
                <button type="button" className={`vfp-stage${isOn({ kind: "walk", width: x.width }) ? " on" : ""}`} disabled={x.ok === null} onClick={() => setShown({ kind: "walk", width: x.width })}>
                  <VMark m={x.ok === true ? "ok" : x.ok === false ? "bad" : "wait"} />
                  <span>
                    {x.ok === null ? `Couldn't walk ${v.walk?.label ?? "the page"}` : `Walked ${v.walk?.label ?? "the page"}`} · {x.width}
                    {x.ok === null && x.why ? <small className="vfp-sub">{x.why}</small> : null}
                  </span>
                  <span className="vf-side">{took(x.ms)}</span>
                </button>
                {x.ok !== null && (
                  <ol className="vfp-steps">
                    {x.steps.map((st) => (
                      <li key={st.n}>
                        <button
                          type="button"
                          className={`vfp-step${st.state === "failed" ? " bad" : ""}${onStep?.n === st.n && onStep.width === x.width && shown.kind === "walk" ? " on" : ""}`}
                          disabled={st.state === "skipped"}
                          onClick={() => setShown({ kind: "walk", width: x.width, step: st.n, at: Date.now() })}
                        >
                          <span>
                            {st.n} · {st.title.replace(/^Typed (.+) into .+$/, "Typed $1")}
                          </span>
                          <span className="vf-side">{st.state === "skipped" ? "–" : clock(st.atMs)}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
            {walkStage && walkStage.state === "running" && (
              <li>
                <div className="vfp-stage">
                  <VMark m="live" />
                  <span className="vf-live">{walkStage.note ?? "Walking the page"}</span>
                  <span className="vf-side">{walkStage.at ? <Since at={walkStage.at} /> : ""}</span>
                </div>
              </li>
            )}
            {!walks.length && v.walk?.why && walkStage?.state !== "running" && (
              <li>
                <div className="vfp-stage dim">
                  <VMark m="wait" />
                  <span className="vfp-wait">No walk: {v.walk.why.replace(/^./, (c) => c.toLowerCase())}</span>
                  <span className="vf-side" />
                </div>
              </li>
            )}
            {failedWalk && failedWalk.width === "desktop" && !walks.some((x) => x.width === "phone") && (
              <li>
                <div className="vfp-stage dim">
                  <VMark m="wait" />
                  <span className="vfp-wait">Phone width: after desktop passes</span>
                  <span className="vf-side" />
                </div>
              </li>
            )}
          </ol>
          <div className="vfp-main" key={JSON.stringify({ ...shown, step: undefined, at: undefined })}>
            {shown.kind === "walk" && invite ? (
              <WalkSection v={v} sid={sid} invite={invite} width={shown.width} seek={shown.step !== undefined ? { n: shown.step, at: shown.at ?? 0 } : undefined} onStep={(n, width) => setOnStep({ n, width })} />
            ) : shown.kind === "review" ? (
              <ReviewSection v={v} lane={lane} author={name} at={reviewStage?.at} send={v.sent || v.phase === "checking" ? null : steerIt} again={chooser && <ReviewWith sid={sid} invite={chooser.invite} lane={lane} v={v} onError={chooser.onError} />} />
            ) : shown.kind === "claim" ? (
              <div className="vfp-detail">
                {v.claim ? (
                  <div className="vf-row">
                    <VMark m={v.claim.backed ? "ok" : "warn"} />
                    <span className="vf-what">
                      “{v.claim.words}”
                      <small>{v.claim.backed ? "A command in its turn backs it." : `Nothing in its turn ran ${claimWords(v.claim.kind).replace(/ pass(es)?$| check$/, "")}.`}</small>
                    </span>
                  </div>
                ) : (
                  <p className="vfp-quiet">Nothing to show yet.</p>
                )}
              </div>
            ) : shown.kind === "check" ? (
              <CheckSection v={v} shown={checkStage(shown.key) ?? { key: shown.key, state: "waiting" }} check={v.checks.findLast((c) => c.kind === shown.key)} name={name} lane={lane} />
            ) : null}
          </div>
        </div>
      )}
      {tab === "walk" && v.walk?.yaml && (
        <div className="vfp-pad">
          <p className="vfp-says">{WALK_SOURCE[v.walk.source ?? "plan"]} It runs again as written on the next try.</p>
          <CodeBlock code={v.walk.yaml} language="yaml" filename={`.friday/walks/${walkSlug(v.walk.name ?? "walk")}.yaml`} />
        </div>
      )}
      {tab === "output" && (
        <div className="vfp-pad vfp-outs">
          {v.checks.length === 0 && !walks.length && <p className="vfp-quiet">Nothing has printed anything yet.</p>}
          {v.checks.map((c, i) => (
            <section key={i} className="vfp-sec" aria-label={c.command}>
              <h5 className="vfp-h">
                <code>{c.command}</code> <span>{checkCounts(c)}</span>
              </h5>
              <Output text={c.tail} empty="(it printed nothing)" />
            </section>
          ))}
          {walks
            .filter((x) => x.console.length || x.network.length)
            .map((x) => (
              <section key={x.width} className="vfp-sec" aria-label={`The ${x.width} walk's console and network`}>
                <h5 className="vfp-h">
                  Walk · {x.width} <span>{`${x.console.length} console · ${x.network.length} network`}</span>
                </h5>
                <pre className="vfp-term">{[...x.console.map((c) => `[${clock(c.atMs)}] console  ${consoleText(c)}`), ...x.network.map((n) => `[${clock(n.atMs)}] network  ${networkText(n)}`)].join("\n")}</pre>
              </section>
            ))}
          <ScopeSection v={v} />
        </div>
      )}
      {tab === "runs" && <RunsSection v={v} events={events} lane={lane} name={name} />}
      {/* What to do about it, at the panel's foot: walk it again, another reviewer, Fix it. */}
      {(walkAgain || fix || (chooser && v.phase !== "checking" && shown.kind !== "review")) && (
        <footer className="vfp-foot vfp-acts">
          {chooser && v.phase !== "checking" && shown.kind !== "review" && <ReviewWith sid={sid} invite={chooser.invite} lane={lane} v={v} onError={chooser.onError} />}
          {walkAgain && (
            <button type="button" className="btn small" disabled={!!walking} onClick={() => void doWalk()}>
              <Icon name="refresh" size={13} />
              {walking || "Walk again"}
            </button>
          )}
          <span className="vfp-foot-gap" />
          {fix && (
            <button type="button" className="btn small primary" onClick={fix}>
              Fix it
            </button>
          )}
        </footer>
      )}
    </div>
  );
}

const WALK_SOURCE: Record<string, string> = {
  plan: "Friday wrote this walk from what you asked, what the agent said and the change.",
  e2e: "Friday wrote this walk from the project's own e2e test for this page.",
  diff: "Friday wrote this walk from the words the change added to the page.",
  template: "Nothing better was there to go on, so this walk only opens the page.",
  kept: "A walk kept in the repo.",
  "done-when": "Friday wrote this walk from what you said done means.",
};

/** The walk at one width, large: the video and timeline, then what it expected and saw, the console and the network, as three cards. */
function WalkSection({ v, sid, invite, width, seek, onStep }: { v: VerdictBody; sid: string; invite: string; width: WalkWidth; seek?: { n: number; at: number } | undefined; onStep: (n: number, width: WalkWidth) => void }) {
  const walks = v.walks ?? [];
  const w = walks.find((x) => x.width === width) ?? walks[0];
  if (!w) return null;
  const fail = failedStep(w);
  const step = (seek ? w.steps.find((s) => s.n === seek.n) : undefined) ?? fail;
  return (
    <div className="vfp-walkview">
      <WalkPlayer sid={sid} invite={invite} walks={walks} width={w.width} big seek={seek ? { ms: step?.atMs ?? 0, at: seek.at } : undefined} onStep={onStep} />
      <div className="vfp-cards">
        <section className={`vfp-card${step?.state === "failed" ? " bad" : ""}`}>
          <h5>{step ? (step.kind === "expect" ? "Expected" : `Step ${step.n}`) : "Steps"}</h5>
          {step ? (
            <>
              <p>{step.expected ? `“${step.expected}”${step.kind === "expect" && !/^No /.test(step.title) ? " within 5s" : ""}` : step.title}</p>
              {step.saw && (
                <>
                  <h5>Saw</h5>
                  <p>“{step.saw}”</p>
                </>
              )}
            </>
          ) : (
            <p>{w.steps.filter((s) => s.state === "ok").length} of {w.steps.length} passed</p>
          )}
        </section>
        <section className={`vfp-card${w.console.length ? " bad" : ""}`}>
          <h5>
            Console · {w.console.length} {w.console.length === 1 ? "error" : "errors"}
          </h5>
          {w.console.length ? w.console.slice(0, 3).map((c, i) => (
            <p key={i} className="mono">
              {c.text}
              {c.where && <small>{c.where}</small>}
            </p>
          )) : <p className="quiet">Nothing logged as an error.</p>}
        </section>
        <section className={`vfp-card${w.network.length ? " bad" : ""}`}>
          <h5>Network · {w.network.length} failed</h5>
          {w.network.length ? w.network.slice(0, 3).map((n, i) => (
            <p key={i} className="mono">
              {n.method} {n.url} → {n.status || "failed"}
              {n.body && <small>{n.body}</small>}
            </p>
          )) : <p className="quiet">Every request answered.</p>}
        </section>
      </div>
    </div>
  );
}

/** The tries of this chain, oldest first: each one's verdict and why, and what went back. */
function RunsSection({ v, events, lane, name }: { v: VerdictBody; events: readonly SessionEvent[]; lane: string; name: string }) {
  const tries = [...ladderOf(events, lane, v), { v, at: events.findLast((e) => e.body.type === "proof.verdict" && e.body.run === v.run)?.ts ?? Date.now() }];
  return (
    <ol className="vfp-runs" aria-label="Tries">
      {tries.map(({ v: t, at: ts }) => {
        const words = verdictWords(t);
        return (
          <li key={t.run} className="vfp-run">
            <VMark m={words.tone === "pass" ? "ok" : words.tone === "fail" ? "bad" : words.tone === "live" ? "live" : "warn"} />
            <span>
              <b>Try {t.try}</b> · {words.text}
              {t.why ? <small>{t.why}</small> : null}
              {t.sent ? <small>Sent back to {name}{(t.walks ?? []).some((x) => x.ok === false && x.frame) ? " with the frame" : ""}</small> : null}
            </span>
            <span className="vf-side">{at(ts)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * What a check was and what it shows, in plain words, at the top of its stage (Arun, 2026-12-02, on the tests stage: "as a user
 * this doesnt even give me any info or anything"): who ran what, and what that means for the change.
 */
export function checkSays(c: VerifyCheck, name: string): string {
  const cmd = c.command;
  const ranBy = c.by === "agent" ? `${name} ran ${cmd} itself in its turn; Friday didn't rerun it.` : "";
  if (!c.ran) return `${c.kind === "tests" ? "The tests" : cmd} couldn't run${c.why ? `: ${c.why}` : ""}, so this proves nothing either way.`;
  if (c.kind === "tests") {
    if (c.ok) {
      const n = c.passed !== undefined ? `${num(c.passed)} passed` : "they passed";
      return c.by === "agent" ? `${name} ran ${cmd} itself in its turn: ${n}. Friday didn't rerun it.` : `Friday ran the project's tests (${cmd}): ${n}, so the change didn't break them.`;
    }
    const bad = c.failed ?? c.failing?.length;
    const total = bad !== undefined && c.passed !== undefined ? bad + c.passed : undefined;
    const lead = bad ? `${num(bad)}${total ? ` of ${num(total)}` : ""} ${bad === 1 && !total ? "test" : "tests"} failed` : "The tests failed";
    return `${lead}: ${bad === 1 ? "the one" : "the ones"} below.${c.by === "agent" ? ` ${ranBy}` : ` Friday ran ${cmd}.`}`;
  }
  const what = c.kind === "build" ? (c.ok ? `It builds: ${cmd} finished without errors.` : `It doesn't build: ${cmd} stopped with errors.`) : c.kind === "types" ? (c.ok ? `The types check: ${cmd} found no errors.` : `The types don't check: ${cmd} found errors.`) : c.ok ? `The linter is happy: ${cmd} found nothing.` : `The linter found problems: ${cmd} failed.`;
  return c.by === "agent" ? `${what} ${ranBy}` : what;
}

/** A check's stage: what it shows in plain words, its counts and where it ran, what failed test by test, then the output folded. */
function CheckSection({ v, shown, check, name, lane }: { v: VerdictBody; shown: VerifyStage; check: VerifyCheck | undefined; name: string; lane: string }) {
  const files = v.files.length + (v.more ?? 0);
  const fails = check && check.kind === "tests" && check.ran && !check.ok ? failuresOfCheck(check) : [];
  const names = fails.length ? [] : check && !check.ok ? (check.failing ?? []) : [];
  const [full, setFull] = useState(false);
  const summary = check ? checkCounts(check) : "";
  return (
    <>
      <div className="vfp-head">
        {summary && <span className={`vfp-sum${check && check.ran && !check.ok ? " bad" : ""}`}>{summary}</span>}
        <b>{check?.command ?? shown.note ?? ""}</b>
        <span className="vfp-meta">
          <span>{check?.by === "agent" ? `Run by ${name} in its turn` : v.where}</span>
          {v.commit && (
            <span>
              commit {v.commit}
              {files ? ` + ${num(files)} changed ${files === 1 ? "file" : "files"}` : ""}
            </span>
          )}
          {shown.at && <span>started {at(shown.at, true)}</span>}
          {check?.exit !== undefined && <span>exit {check.exit}</span>}
        </span>
      </div>
      {check && <p className="vfp-says">{checkSays(check, name)}</p>}
      {!check ? (
        <pre className="vfp-term" aria-label="Output">
          {shown.state === "running" ? `Running ${shown.note ?? ""}…\nIts output shows here as soon as it ends.` : shown.state === "skipped" ? `Nothing to run: ${shown.note ?? ""}.` : "Not run yet."}
        </pre>
      ) : fails.length || names.length ? (
        <>
          <section className="vfp-sec" aria-label="Failing">
            <h5 className="vfp-h">
              Failing <span>{Math.max(check.failed ?? 0, fails.length || names.length)}</span>
            </h5>
            {fails.map((f, i) => (
              <FailureBlock key={i} f={f} lane={lane} />
            ))}
            {names.map((n) => (
              <div key={n} className="vfp-fail">
                <div className="vfp-fname">{n}</div>
              </div>
            ))}
            {(check.failed ?? 0) > fails.length + names.length && <p className="vfp-quiet vfp-left">{num((check.failed ?? 0) - fails.length - names.length)} more in the output</p>}
          </section>
          <section className="vfp-sec">
            <button type="button" className="vfp-fold" aria-expanded={full} onClick={() => setFull(!full)}>
              <Icon name="chevronRight" size={12} className="vfp-fold-i" />
              Output
            </button>
            {full && <Output text={check.tail} />}
          </section>
        </>
      ) : (
        <section className="vfp-sec">
          <button type="button" className="vfp-fold" aria-expanded={full} onClick={() => setFull(!full)}>
            <Icon name="chevronRight" size={12} className="vfp-fold-i" />
            Output
          </button>
          {full && <Output text={check.tail} empty="(it printed nothing)" />}
        </section>
      )}
    </>
  );
}

/** One failing test: its name, where, what it expected and got as two lines, and the lines of output around it. */
function FailureBlock({ f, lane }: { f: TestFailure; lane: string }) {
  return (
    <div className="vfp-fail">
      <div className="vfp-fail-top">
        <span className="vfp-fname">{f.name}</span>
        {f.file && <FileChip path={f.file} line={f.line} lane={lane} />}
      </div>
      {f.expected !== undefined && (
        <div className="vfp-diff" aria-label="Expected and got">
          <div className="vfp-exp">
            expected <code>{f.expected}</code>
          </div>
          <div className="vfp-got">
            got <code>{f.got}</code>
          </div>
        </div>
      )}
      {f.excerpt && <Lines text={f.excerpt} className="vfp-ex" />}
    </div>
  );
}

/** Lines of output, the ones that say something failed marked. */
function Lines({ text, className, label }: { text: string; className: string; label?: string }) {
  const lines = text.split("\n");
  return (
    <pre className={className} aria-label={label}>
      {lines.map((l, i) => (
        // A line a block, so a marked one is marked across; an empty one keeps its height.
        <span key={i} className={failLine(l) ? "vfp-hl" : undefined}>
          {l || " "}
        </span>
      ))}
    </pre>
  );
}

/** The output as kept: colours off, long lines cut, its last 80 lines, scrolled to the first line that says something failed. */
function Output({ text, empty }: { text: string; empty?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => lastLines(text, 80), [text]);
  useLayoutEffect(() => {
    const box = ref.current;
    const hit = box?.querySelector<HTMLElement>(".vfp-hl");
    if (box && hit) box.scrollTop = Math.max(0, hit.offsetTop - 24);
  }, [shown]);
  return (
    <div className="vfp-out" ref={ref}>
      <Lines text={shown || empty || ""} className="vfp-term" label="Output" />
    </div>
  );
}

/** The scope: every file it changed, scrolling inside the pane under a sticky count; by top folder when there are many. */
function ScopeSection({ v }: { v: VerdictBody }) {
  const n = v.files.length + (v.more ?? 0);
  const lines = v.lines ?? v.files.reduce((a, f) => ({ add: a.add + f.add, del: a.del + f.del }), { add: 0, del: 0 });
  const groups = useMemo(() => {
    if (v.files.length <= 20) return null;
    const by = new Map<string, VerifyFile[]>();
    for (const f of v.files) {
      const top = f.path.includes("/") ? `${f.path.split("/")[0]}/` : "(top level)";
      by.set(top, [...(by.get(top) ?? []), f]);
    }
    return [...by.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [v.files]);
  const row = (f: VerifyFile, base = "") => (
    <li key={f.path}>
      <code title={f.path}>{base && f.path.startsWith(base) ? f.path.slice(base.length) : f.path}</code>
      <span className="vfp-add">+{num(f.add)}</span>
      <span className="vfp-del">−{num(f.del)}</span>
    </li>
  );
  return (
    <div className="vfp-scope">
      <div className="vfp-sticky">
        <span>
          {num(n)} {n === 1 ? "file" : "files"}
        </span>
        <span className="vfp-add">+{num(lines.add)}</span>
        <span className="vfp-del">−{num(lines.del)}</span>
        {v.commit && <span className="vfp-quiet0">on {v.commit}</span>}
      </div>
      {groups ? (
        groups.map(([top, fs]) => (
          <section key={top} className="vfp-group">
            <h5 className="vfp-gh">
              <span>{top}</span>
              <span className="vfp-gn">{fs.length}</span>
            </h5>
            <ul className="vfp-files">{fs.map((f) => row(f, top.endsWith("/") ? top : ""))}</ul>
          </section>
        ))
      ) : (
        <ul className="vfp-files">{v.files.map((f) => row(f))}</ul>
      )}
      {v.more ? <p className="vfp-quiet vfp-left">{num(v.more)} more not listed</p> : null}
    </div>
  );
}

/** The review, whole: who read it and what it thinks, each issue, what it changed past the ask, what it looked at, what it didn't. */
function ReviewSection({ v, lane, author, at: started, send, again }: { v: VerdictBody; lane: string; author: string; at?: number | undefined; send: ((text: string) => void) | null; again?: React.ReactNode }) {
  const r = v.review;
  const [sent, setSent] = useState(false);
  if (!r?.verdict)
    return (
      <div className="vfp-detail">
        <p className="vfp-quiet">{r?.skipped ?? (r?.name ? `${r.name} is reading the change…` : "Finding another agent to review it…")}</p>
        {r?.skipped && again && <div className="vfp-act">{again}</div>}
        {!r?.skipped && started && (
          <p className="vfp-quiet">
            <Since at={started} />
          </p>
        )}
      </div>
    );
  const real = blockingIssues(r);
  const issues = [...real, ...(r.issues ?? []).filter((i) => !real.includes(i))];
  const extra = (r.extra ?? []).map(extraParts);
  const looked = chipsOf(r.looked);
  const notJudged = linesOf(r.notJudged);
  const scopeOk = r.matchesAsk !== false && !extra.length;
  const who = r.name ?? "Another agent";
  return (
    <div className="vfp-review">
      <div className="vfp-rhead">
        <div className="vfp-rwho">
          {r.tool && <EngineMark tool={r.tool} size={15} />}
          <span>{who}</span>
          <Badge tone={r.verdict === "right" ? "success" : real.length ? "danger" : "warning"} size="sm">
            {r.verdict === "right" ? "Looks right" : "Has issues"}
          </Badge>
          <span className="vf-side">{took(r.ms)}</span>
        </div>
        {r.summary && <p className="vfp-rsum">{r.summary}</p>}
        {again && <div className="vfp-again">{again}</div>}
      </div>
      {issues.length > 0 && (
        <section className="vfp-sec" aria-label="Issues">
          <h5 className="vfp-h">
            Issues <span>{issues.length}</span>
          </h5>
          <div className="vfp-issues">
            {issues.map((i, k) => (
              <IssueItem key={k} issue={i} lane={lane} open />
            ))}
          </div>
          {send && issues.length > 0 && (
            <div className="vfp-act">
              <button
                type="button"
                className="btn small"
                disabled={sent}
                onClick={() => {
                  send(`${who} reviewed your change and found:\n${issues.map((i) => `- ${issueLine(i)}`).join("\n")}\n\nFix these, run the checks again, and say where it stands. Change only what fixes them.`);
                  setSent(true);
                }}
              >
                <Icon name={sent ? "check" : "send"} size={13} />
                {sent ? `Sent to ${author}` : `Send the issues back to ${author}`}
              </button>
            </div>
          )}
        </section>
      )}
      <section className="vfp-sec" aria-label="Scope">
        {scopeOk ? (
          <div className="vfp-line">
            <VMark m="ok" />
            Checked it against what you asked
          </div>
        ) : (
          <>
            <h5 className="vfp-h">
              Changed more than you asked {extra.length > 0 && <span>{extra.length}</span>}
            </h5>
            <ul className="vfp-extra">
              {extra.map((x, k) => (
                <li key={k}>
                  {x.paths.length > 0 && (
                    <span className="vfp-xpaths">
                      {x.paths.map((p) => (
                        <code key={p}>{p}</code>
                      ))}
                    </span>
                  )}
                  <span className="vfp-xwhat">{x.what}</span>
                </li>
              ))}
              {!extra.length && <li className="vfp-xwhat">It doesn't quite do what was asked.</li>}
            </ul>
          </>
        )}
      </section>
      {looked.length > 0 && (
        <section className="vfp-sec" aria-label="Looked at">
          <h5 className="vfp-h">Looked at</h5>
          <div className="vfp-chips">
            {looked.map((c) => (
              <span key={c} className="vfp-chip" title={c}>
                {c}
              </span>
            ))}
          </div>
        </section>
      )}
      {notJudged.length > 0 && (
        <section className="vfp-sec" aria-label="Didn't judge">
          <h5 className="vfp-h">Didn't judge</h5>
          <ul className="vfp-bul">
            {notJudged.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
