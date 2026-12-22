// Threads an agent runs for the person, and their work brought together as one commit (Arun, 2026-12-12: "give as much like
// visual and confirmation stuff to the user so they are not lost"; the approved mock, thread-mock 9958d3a1a). Server side:
// thread-split.ts (what is pure), thread-combine.ts (the merging), app.ts (start_session, manage_threads, split.act).
//   SplitCard: a split.proposed event: the threads put to you (Start / Edit / Do it here), then the same card live as they work,
//     with the lines for each thread opened, folded once they're all done. Their work is brought in by the parent thread's agent
//     (group-run.ts, manage_threads bring_together), with no card or button of its own (Arun, 2026-12-16).
//   ManagedLine: a thread.managed event: a thread renamed or handed a note, with Open and, for a rename, Undo.
import { AgentModelPicker } from "./AgentModelPicker.js";
import { useAccountChoice } from "./Accounts.js";
import { leadOf } from "../orchestration.js";
import { lazy, Suspense, useContext, useMemo, useState, type ReactNode } from "react";
const SplitLiveCard = lazy(() => import("./group-strip.js").then((m) => ({ default: m.SplitLive })));
const BetweenAgents = lazy(() => import("./between-agents.js"));
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Checkbox,
  IconButton,
  TextField,
} from "@/components/affect";
import { MAIN_LANE, type EngineInfo, type EngineTool, type SessionEvent } from "../types.js";
import { modelNamed, toolNamed, toolOfModel } from "../thread-run.js";
import { useMachine } from "./local.js";
import type { Identity } from "./storage.js";
import type { SplitThread } from "../thread-split.js";
import { Icon } from "./icons.js";
import { ThreadsCtx, type ThreadsData } from "./threads-data.js";
import { PlacePill, spread, usePlaceOpts } from "./thread-places.js";
import type { Ctx } from "./activity/fold.js";
import "./thread-split.css";

const openSession = (sid: string, invite?: string) =>
  dispatchEvent(
    new CustomEvent("friday:open-session", {
      detail: { sid, ...(invite ? { invite } : {}) },
    }),
  );
const clock = (ts: number) =>
  new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

type Act = { action: string; [k: string]: unknown };
function useAct(ctx: Ctx) {
  const [busy, setBusy] = useState("");
  // Said on the card itself, where it was pressed: a session's notes go only to a screen reader.
  const [err, setErr] = useState("");
  const act = (cmd: Act) => {
    setBusy(cmd.action);
    setErr("");
    void ctx.send({ type: "split.act", ...cmd }).then((r) => {
      setBusy("");
      if (!r.ok) setErr(r.error ?? "That didn't go through.");
    });
  };
  const said = err ? (
    <p className="tsp-err" role="alert">
      {err}
    </p>
  ) : null;
  return { busy, act, said };
}

function Line({
  icon,
  children,
  time,
  actions,
}: {
  icon: string;
  children: ReactNode;
  time?: number;
  actions?: ReactNode;
}) {
  return (
    <div className="tsp-line">
      <Icon name={icon as never} size={14} />
      <span className="tsp-line-w">{children}</span>
      {time ? <span className="tsp-time">{clock(time)}</span> : null}
      {actions}
    </div>
  );
}

// ── The split ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function SplitCard({ ev, ctx }: { ev: SessionEvent; ctx: Ctx }) {
  const d = useContext(ThreadsCtx);
  const b = ev.body.type === "split.proposed" ? ev.body : null;
  const answer = useMemo(
    () =>
      b
        ? ctx.events.find(
            (e) => e.body.type === "split.answered" && e.body.id === b.id,
          )
        : undefined,
    [ctx.events, b?.id],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return null;
  const said = answer?.body.type === "split.answered" ? answer.body : null;
  if (!said) return <Proposed id={b.id} threads={b.threads} agreements={b.agreements} ctx={ctx} lane={b.fromLane} />;
  if (said.answer === "dismissed") return null;
  if (said.answer === "here")
    return (
      <Line icon="check">
        You had {b.fromName} do it here instead of in{" "}
        {b.threads.length === 1 ? "a thread" : `${b.threads.length} threads`}
      </Line>
    );
  const started = ctx.events.flatMap((e) =>
    e.body.type === "thread.started" && e.body.split === b.id
      ? [{ ...e.body, ts: e.ts }]
      : [],
  );
  // Started by Friday while the person was Away (the project's "Start splits on their own while Away"): said once, so coming back
  // they know nobody pressed Start. The walk found the card simply gone (e2e/local-orchestration-away.spec.ts).
  // One live card for the split's threads (group-strip.tsx SplitLive), in place of a card per start and per update: one Friday started
  // while the person was away too, which drew the old Started and Update card per thread under its line.
  void started;
  void Live;
  // What passed between the group's threads, under the newest started split's card only (between-agents.tsx): one card a group.
  const newest = ctx.events.findLast((e) => e.body.type === "thread.started" && !!e.body.split);
  const between = newest?.body.type === "thread.started" && newest.body.split === b.id;
  const live = (
    <Suspense fallback={null}>
      <SplitLiveCard id={b.id} titles={(said.threads ?? b.threads).map((t) => t.title)} ctx={ctx} />
      {between && <BetweenAgents sid={ctx.sid} invite={ctx.invite} events={ctx.events} only={ctx.events.flatMap((e) => (e.body.type === "thread.started" && e.body.split === b.id ? [e.body.sid] : []))} />}
    </Suspense>
  );
  if (said.auto)
    return (
      <>
        <Line icon="moon" time={answer!.ts}>
          Friday started {b.threads.length === 1 ? "the thread" : `${b.threads.length} threads`} while you were away
        </Line>
        {live}
      </>
    );
  return live;
}

function Proposed({
  id,
  threads,
  agreements,
  ctx,
  lane,
}: {
  id: string;
  threads: SplitThread[];
  /** The shapes its threads share, drafted with it: agreed when Start is pressed. */
  agreements?: { title: string }[] | undefined;
  ctx: Ctx;
  /** The agent that asked: each thread runs on its tool, model and account unless one was named. */
  lane: string;
}) {
  const { busy, act, said } = useAct(ctx);
  const [edit, setEdit] = useState<SplitThread[] | null>(null);
  // What each runs on, as picked on the card (RunChip): over the agent's, sent with Start.
  const [runs, setRuns] = useState<Record<number, Run>>({});
  // Which computer each runs on, picked here (thread-places.tsx): "here", a linked computer's id, or none for Friday to place it.
  const places = usePlaceOpts();
  const [where, setWhere] = useState<Record<number, string | undefined>>({});
  const rows = (edit ?? threads).map((t, i) => ((r) => (i in where ? { ...r, ...(where[i] ? { computer: where[i] } : { computer: undefined }) } : r))(runs[i] ? { ...withoutRun(t), ...runs[i] } : t));
  // "Same as this thread" is the tool driving it now: the one that proposed the split, unless the person switched tools since.
  const parent = ctx.state.engines[leadOf(ctx.state, lane)] ?? ctx.state.engines[MAIN_LANE];
  // In this thread's own worktree rather than a copy each (Arun's go, 2026-12-14): Friday keeps them apart file by file.
  const [shared, setShared] = useState(false);
  const n = rows.filter((t) => t.title.trim()).length;
  const set = (i: number, k: "title" | "does", v: string) =>
    setEdit(rows.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  return (
    <Card
      as="section"
      className="tsp-card"
      aria-label={
        threads.length === 1
          ? "Open a thread"
          : `Split into ${threads.length} threads`
      }
    >
      <CardHeader
        icon={<Icon name="gitBranch" size={16} />}
        action={
          <IconButton
            size="sm"
            icon={<Icon name="x" size={14} />}
            label="Dismiss"
            title=""
            disabled={!!busy}
            onClick={() => act({ action: "dismiss", id })}
          />
        }
        titleAs="h4"
        title={
          threads.length === 1
            ? "Open a thread"
            : `Split into ${threads.length} threads`
        }
      />
      <CardContent>
        <ol className="tsp-rows">
          {rows.map((t, i) => (
            <li key={i} className={edit ? "is-edit" : undefined}>
              <span className="tsp-n">{i + 1}</span>
              {edit ? (
                <>
                  <TextField
                    className="tsp-in-name"
                    aria-label={`Thread ${i + 1} name`}
                    value={t.title}
                    onChange={(e) => set(i, "title", e.target.value)}
                  />
                  <TextField
                    className="tsp-in-does"
                    aria-label={`Thread ${i + 1} does`}
                    value={t.does}
                    onChange={(e) => set(i, "does", e.target.value)}
                  />
                </>
              ) : (
                <>
                  <span className="tsp-name">{t.title}</span>
                  <span className="tsp-does">{t.does}</span>
                </>
              )}
              <span className="tsp-pills">
                <RunChip t={t} parent={parent} identity={ctx.identity} onSet={(r) => setRuns({ ...runs, [i]: r })} />
                {places && (
                  <PlacePill
                    opts={places}
                    picked={t.computer}
                    title={t.title || `Thread ${i + 1}`}
                    onPick={(id) => setWhere({ ...where, [i]: id })}
                    {...(rows.length > 1 ? { onSpread: () => setWhere(Object.fromEntries(spread(places, rows.length).map((id, k) => [k, id]))) } : {})}
                  />
                )}
              </span>
              {/* What it waits on and the files it owns (the group's task list), one quiet line under its name. */}
              {!edit && (t.after?.length || t.owns?.length) ? (
                <span className="tsp-plan-meta">
                  {t.after?.length ? <span>After {t.after.join(", ")}</span> : null}
                  {t.owns?.length ? (
                    <span>
                      {t.owns.slice(0, 4).map((f, k) => (
                        <code key={k}>{k ? `, ${f}` : f}</code>
                      ))}
                      {t.owns.length > 4 ? ` +${t.owns.length - 4}` : ""}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
        {agreements?.length ? (
          <p className="tsp-drafted">
            {agreements.length === 1 ? "1 agreement" : `${agreements.length} agreements`} drafted:{" "}
            {agreements.map((a, k) => (
              <span key={k}>
                {k ? ", " : ""}
                <span className="tsp-drafted-name">{a.title}</span>
              </span>
            ))}
          </p>
        ) : null}
        <label className="tsp-shared">
          <Checkbox checked={shared} onChange={(e) => setShared(e.target.checked)} label="Same worktree as this thread" />
        </label>
        {said}
      </CardContent>
      <CardFooter className="tsp-acts">
        <Button
          variant="ghost"
          size="sm"
          disabled={!!busy}
          onClick={() => act({ action: "here", id })}
        >
          Do it here instead
        </Button>
        {/* One more thread, written here (Arun's orchestration controls, 2026-12-19): up to four, as a split holds. */}
        {rows.length < 4 && (
          <Button variant="ghost" size="sm" icon={<Icon name="plus" size={13} />} disabled={!!busy} onClick={() => setEdit([...rows, { title: "", task: "", does: "" }])}>
            Add a thread
          </Button>
        )}
        {edit ? (
          <Button variant="secondary" size="sm" onClick={() => setEdit(null)}>
            Cancel
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setEdit(threads)}
          >
            Edit
          </Button>
        )}
        <Button
          size="sm"
          disabled={!!busy || !n}
          onClick={() =>
            act({
              action: "start",
              id,
              ...(edit || Object.keys(runs).length || Object.keys(where).length ? { threads: rows.filter((t) => t.title.trim()).map((t) => (t.task.trim() ? t : { ...t, task: t.does || t.title })) } : {}),
              ...(shared ? { shared: true } : {}),
            })
          }
        >
          {busy === "start"
            ? "Starting…"
            : `Start ${n === 1 ? "the thread" : `${n} threads`}`}
        </Button>
      </CardFooter>
    </Card>
  );
}

/**
 * Where a split's threads were started: a line each, Open beside it. Their live state, the budget and Bring together are the group
 * strip's, over the box (group-strip.tsx, spec 31 phase 3), so the chat doesn't say them twice.
 */
function Live({
  threads,
  d,
}: {
  threads: { sid: string; title: string; invite: string; ts: number }[];
  d: ThreadsData | null;
}) {
  const titleOf = (sid: string, fallback: string) => d?.recents.find((r) => r.sid === sid)?.alias || d?.recents.find((r) => r.sid === sid)?.title || fallback;
  if (!threads.length) return null;
  return (
    <div className="tsp-lines">
      {threads.map((t) => (
        <Line
          key={t.sid}
          icon="gitBranch"
          time={t.ts}
          actions={
            <Button variant="ghost" size="sm" onClick={() => openSession(t.sid, t.invite)}>
              Open
            </Button>
          }
        >
          Opened linked thread <b>{titleOf(t.sid, t.title)}</b>
        </Line>
      ))}
    </div>
  );
}

// ── A thread managed by an agent ───────────────────────────────────────────────────────────────────────────────────────────

export function ManagedLine({ ev, ctx }: { ev: SessionEvent; ctx: Ctx }) {
  const d = useContext(ThreadsCtx);
  const { busy, act, said } = useAct(ctx);
  const b = ev.body.type === "thread.managed" ? ev.body : null;
  if (!b) return null;
  const invite = d?.recents.find((r) => r.sid === b.sid)?.invite;
  const open = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => openSession(b.sid, invite)}
    >
      Open
    </Button>
  );
  // The newest rename of this thread is the one Undo takes back.
  const latest = !ctx.events.some(
    (e) =>
      e.seq > ev.seq &&
      e.body.type === "thread.managed" &&
      e.body.sid === b.sid &&
      e.body.action === "renamed",
  );
  if (b.action === "renamed")
    return (
      <>
        <Line
          icon="pencil"
          time={ev.ts}
          actions={
            <>
              {latest && b.was && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!!busy}
                  onClick={() => act({ action: "unrename", sid: b.sid })}
                >
                  Undo
                </Button>
              )}
              {open}
            </>
          }
        >
          {b.fromName} renamed <b>{b.was}</b> to <b>{b.title}</b>
        </Line>
        {said}
      </>
    );
  // Closed: the thread is gone, so there is nothing to open; its branch stays in the repository. Closes made together are one card,
  // a row each (Arun, 2026-12-15, mock A), drawn where the first of them is.
  if (b.action === "closed") {
    const run = closedRun(ctx.events, ev.seq);
    if (!run.length) return null;
    return <ClosedCard rows={run} ts={ev.ts} fromName={b.fromName} />;
  }
  if (b.action === "stopped")
    return (
      <Line icon="pause" time={ev.ts} actions={open}>
        {b.fromName} stopped <b>{b.title}</b>
      </Line>
    );
  return (
    <Line icon="send" time={ev.ts} actions={open}>
      {b.fromName} handed <b>{b.title}</b> a note
    </Line>
  );
}

/** A linked thread closed, as its row says it: its name, where its work went, and the branch it left. */
export interface ClosedRow {
  sid: string;
  title: string;
  /** brought: merged in by a Bring together (its commit); none: it changed nothing; in: its work was in the branch already. */
  how: "brought" | "none" | "in";
  sha?: string;
  branch?: string;
}

/** Closes this far apart, or with the person's own words between, are told apart. */
const CLOSE_RUN_MS = 3 * 60_000;

/**
 * The closes made together with the one at `seq`, when it is the first of them (else none: the first one draws them all): each with
 * how its work came in, from the log itself (the Bring together that took it in, or its last update's files).
 */
export function closedRun(events: readonly SessionEvent[], seq: number): ClosedRow[] {
  const isClose = (e: SessionEvent) => e.body.type === "thread.managed" && e.body.action === "closed";
  const at = events.findIndex((e) => e.seq === seq);
  if (at < 0 || !isClose(events[at]!)) return [];
  // Not the first: an earlier close belongs with this one.
  for (let i = at - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.actor.kind === "human" || events[at]!.ts - e.ts > CLOSE_RUN_MS) break;
    if (isClose(e)) return [];
  }
  const run: SessionEvent[] = [events[at]!];
  for (let i = at + 1; i < events.length; i++) {
    const e = events[i]!;
    if (e.actor.kind === "human" || e.ts - run.at(-1)!.ts > CLOSE_RUN_MS) break;
    if (isClose(e)) run.push(e);
  }
  return run.flatMap((e): ClosedRow[] => {
    if (e.body.type !== "thread.managed") return [];
    const sid = e.body.sid;
    const landed = events.findLast((x) => x.seq < e.seq && x.body.type === "split.combine" && x.body.view.state === "done" && x.body.view.steps.some((s) => s.thread?.sid === sid));
    const upd = events.findLast((x) => x.seq < e.seq && x.body.type === "group.update" && x.body.sid === sid);
    const branch = e.body.note?.match(/its branch (\S+) stays/)?.[1];
    const sha = landed?.body.type === "split.combine" ? landed.body.view.sha : undefined;
    const how: ClosedRow["how"] = landed ? "brought" : upd?.body.type === "group.update" && upd.body.files === 0 ? "none" : "in";
    return [{ sid, title: e.body.title, how, ...(sha ? { sha: sha.slice(0, 7) } : {}), ...(branch ? { branch } : {}) }];
  });
}

const CLOSED_BADGE: Record<ClosedRow["how"], { text: string; tone: "success" | "neutral" }> = {
  brought: { text: "Brought in", tone: "success" },
  in: { text: "In your branch", tone: "success" },
  none: { text: "No changes", tone: "neutral" },
};

/** One card for linked threads closed together: a row each, its commit or branch, and where its work went. */
function ClosedCard({ rows, ts, fromName }: { rows: ClosedRow[]; ts: number; fromName: string }) {
  const one = rows.length === 1 ? rows[0]! : null;
  const anyIn = rows.some((r) => r.how !== "none");
  // One thread's badge already says where its work went.
  // Brought in by one commit: its sha once, in the head, not the same seven letters on every row.
  const shas = [...new Set(rows.map((r) => r.sha).filter(Boolean))];
  const shared = !one && shas.length === 1 && rows.every((r) => r.sha) ? shas[0]! : null;
  const line = one ? "" : rows.every((r) => r.how === "none") ? "nothing to bring in" : shared ? shared : anyIn ? "their work is in this thread" : "";
  return (
    <Card as="section" className="tsp-card tsp-closed" data-none={rows.every((r) => r.how === "none") ? "" : undefined} aria-label={one ? `Closed ${one.title}` : `Closed ${rows.length} linked threads`}>
      <CardHeader
        icon={<Icon name={rows.every((r) => r.how === "none") ? "x" : "check"} size={13} />}
        titleAs="h4"
        title={
          <span className="tsp-head">
            <span className="tsp-closed-title">{one ? `Closed ${one.title}` : `Closed ${rows.length} linked threads`}</span>
            {line && (
              <span className="tsp-of" title={shared ? `Brought in as commit ${shared}` : undefined}>
                {shared ? <span className="tsp-mono">{shared}</span> : line}
              </span>
            )}
          </span>
        }
        action={
          <span className="tsp-closed-end">
            {one && (one.sha || one.branch) && <span className="tsp-muted tsp-mono" title={one.branch ? `Its branch ${one.branch} stays in the repository` : undefined}>{one.sha ?? one.branch}</span>}
            {one && <Badge tone={CLOSED_BADGE[one.how].tone}>{CLOSED_BADGE[one.how].text}</Badge>}
            <span className="tsp-time" title={`Closed by ${fromName}`}>{clock(ts)}</span>
          </span>
        }
      />
      {/* One thread: the head says it all, on one line; several: a row each. */}
      {!one && (
      <CardContent>
        <ul className="tsp-rows tsp-closed-rows">
          {rows.map((r) => {
            const badge = CLOSED_BADGE[r.how];
            return (
              <li key={r.sid} aria-label={`${r.title}: ${badge.text}`}>
                <span className="tsp-closed-x" aria-hidden="true">
                  <Icon name="x" size={9} />
                </span>
                <span className="tsp-name tsp-closed-name">{r.title}</span>
                <span className="tsp-does" />
                {!shared && (r.sha || r.branch) && (
                  <span className="tsp-muted tsp-mono" title={r.branch ? `Its branch ${r.branch} stays in the repository` : undefined}>
                    {r.sha ?? r.branch}
                  </span>
                )}
                <Badge tone={badge.tone}>{badge.text}</Badge>
              </li>
            );
          })}
        </ul>
      </CardContent>
      )}
    </Card>
  );
}

// ── What a thread runs on ──────────────────────────────────────────────────────────────────────────────────────────────────

type Run = Pick<SplitThread, "tool" | "model" | "account">;
const withoutRun = ({ tool: _t, model: _m, account: _a, ...rest }: SplitThread): SplitThread => rest;

/**
 * A thread's tool, model and account on the plan card (Arun, 2026-12-14: "open up threads with certain models and accounts based on
 * the prompt"): what the agent set from the person's words, or the agent's own. The new thread page's own picker (AgentModelPicker),
 * coding tools only (Arun, 2026-12-19: "completely redesign this... use the normal model picker for this.... like the new thread model
 * picker"): its own two-pane panel was a second design of the same choice. Checked again when it starts.
 */
function RunChip({ t, parent, identity, onSet }: { t: SplitThread; parent: EngineInfo | undefined; identity: Identity; onSet: (r: Run) => void }) {
  const { state: machine } = useMachine(identity);
  const own = parent?.tool;
  const tool = toolNamed(t.tool) ?? (t.tool ? null : toolOfModel(t.model)) ?? own ?? "claude";
  const model = t.model ? (modelNamed(tool, t.model)?.id ?? t.model) : tool === own ? (parent?.model ?? "") : "";
  const toolState = (x: EngineTool) => {
    const f = machine.tools.find((m) => m.tool === x);
    return {
      disabled: !!f && (!f.path || !!f.unavailable),
      absent: !!f && !f.path,
      ready: !!f?.path && !f.unavailable && f.loggedIn !== false,
      hint: f ? (f.path ? (f.unavailable ? "not here yet" : f.loggedIn === false ? "sign in" : "ready") : "not installed") : machine.mode === "checking" ? "…" : "connect",
    };
  };
  const local = machine.tools.find((x) => x.tool === tool);
  const rows = local?.accounts ?? [];
  // The account as the picker everywhere has it (Accounts.tsx useAccountChoice): the one named, however it was named (its label in
  // any case, its id, its email), else the asking agent's, else the one new threads start on. An account the list didn't hold by
  // that exact id or label left the picker with no account row at all (Arun, 2026-12-21: "wont let me switch accounts!!!").
  const said = (t.account ?? "").trim().toLowerCase();
  const named = said ? rows.find((a) => a.label.toLowerCase() === said || a.id.toLowerCase() === said || (a.email ?? "").toLowerCase() === said)?.id : undefined;
  const parents = tool === own ? rows.find((a) => a.id === parent?.account?.id)?.id : undefined;
  const keep = { ...(t.tool || t.model ? { tool } : {}), ...(t.model ? { model: t.model } : {}) };
  const accounts = useAccountChoice(identity, local, named ?? parents ?? "", (id) => onSet({ ...keep, account: rows.find((a) => a.id === id)?.label ?? id }));
  return (
    <span className="tsp-model" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <AgentModelPicker
        engine={tool}
        onEngine={(x) => x && x !== tool && onSet({ tool: x })}
        model={model}
        onModel={(id) => onSet({ tool, model: id, ...(t.account ? { account: t.account } : {}) })}
        fridayModelId=""
        onFridayModel={() => {}}
        fridayName="Friday Code"
        plan="free"
        identity={identity}
        toolState={toolState}
        toolsOnly
        {...(machine.machine?.name ? { machineName: machine.machine.name } : {})}
        accounts={accounts}
      />
    </span>
  );
}
