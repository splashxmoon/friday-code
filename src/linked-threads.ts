import type { MeshResult } from "./agent-mesh.js";
import type { Bus } from "./bus.js";
import { factsOf } from "./group-run.js";
import { groupOf } from "./groups.js";
import type { TaskState } from "./orchestration.js";
import type { SessionState } from "./session/projection.js";
import type { SessionStore } from "./session/store.js";
import { MAIN_LANE, type SessionEvent } from "./types.js";

/**
 * Linked threads as an agent asks about them: where each stands, from Friday's record and never from its words, and a wait for one or
 * all of them to end (manage_threads `wait`, `friday wait`; 2026-12-22). Read with the watcher's own eyes (group-run.ts factsOf), so an
 * agent, the strip and the sidebar never disagree.
 */
export interface ThreadRow {
  id: string;
  title: string;
  /** TaskState, or `waiting` for one that hasn't started, `proposed` for one the person hasn't pressed Start on. */
  state: TaskState | "waiting" | "proposed";
  /** Its last turn has ended: it is finished, stopped short, or waits on something. */
  ended: boolean;
  branch: string;
  files: string[];
  /** The start of what its agent last said. */
  last: string;
  /** Where in its log its last turn ended, and when anything last happened there. */
  end?: number;
  at?: number;
  /** Titles it waits on before it starts. */
  after?: string[];
}

/** Each state in the words the app uses. */
export const STATE_WORDS: Record<ThreadRow["state"], string> = {
  running: "working",
  done: "done, checked",
  "done-unchecked": "done, nothing checked it",
  "failed-check": "its checks failed",
  blocked: "waiting on the person",
  cut: "stopped short",
  idle: "ended",
  waiting: "not started yet",
  proposed: "waiting for the person to press Start",
};

const one = (t: string, n: number) => ((x) => (x.length > n ? `${x.slice(0, n - 1)}…` : x))(t.replace(/\s+/g, " ").trim());

/** A thread's row, from its own record. */
export function rowOf(id: string, title: string, state: SessionState, events: readonly SessionEvent[]): ThreadRow {
  const f = factsOf(id, title, state, events);
  const said = events.findLast((e) => (e.lane ?? MAIN_LANE) === f.lane && e.body.type === "agent.message" && !!e.body.text.trim());
  return {
    id,
    title,
    state: f.state,
    ended: f.state === "blocked" || (f.state !== "running" && f.endSeq !== undefined),
    ...(f.endSeq !== undefined ? { end: f.endSeq } : {}),
    at: f.lastAt,
    branch: state.engines[f.lane]?.branch ?? "",
    files: f.changed.slice(0, 200),
    last: said?.body.type === "agent.message" ? one(said.body.text, 300) : "",
  };
}

type Reads = Pick<SessionStore, "state" | "events">;

export async function threadRow(store: Reads, id: string): Promise<ThreadRow | null> {
  const [s, e] = await Promise.all([store.state(id).catch(() => null), store.events(id).catch(() => [] as SessionEvent[])]);
  return s ? rowOf(id, s.title, s, e) : null;
}

/** The threads linked to `sid`: the ones it started, and those of its split that wait on the person, on another thread or on room. */
export async function linkedRows(store: Reads, sid: string): Promise<ThreadRow[]> {
  const events = await store.events(sid);
  const answered = new Set(events.flatMap((e) => (e.body.type === "split.answered" ? [e.body.id] : [])));
  const none = { ended: false, branch: "", files: [], last: "" };
  const open = events.flatMap((e) => (e.body.type === "split.proposed" && !answered.has(e.body.id) ? e.body.threads : []));
  const started = await Promise.all(
    groupOf(events).tasks.map(async (t): Promise<ThreadRow | null> => {
      if (!t.sid) return { id: "", title: t.title, state: "waiting", ...none, ...(t.after.length ? { after: t.after } : {}) };
      const [s, e] = await Promise.all([store.state(t.sid).catch(() => null), store.events(t.sid).catch(() => [] as SessionEvent[])]);
      return s ? rowOf(t.sid, t.title, s, e) : null;
    }),
  );
  return [...started.filter((r): r is ThreadRow => !!r), ...open.map((t): ThreadRow => ({ id: "", title: t.title, state: "proposed", ...none }))];
}

export const rowLine = (r: ThreadRow): string => `- "${r.title}"${r.id ? ` [id ${r.id}]` : ""} · ${STATE_WORDS[r.state]}${r.after?.length ? `, after ${r.after.join(", ")}` : ""}${r.files.length ? ` · ${r.files.length} file${r.files.length === 1 ? "" : "s"}` : ""}${r.branch ? ` · on ${r.branch}` : ""}${r.ended && r.last ? `\n  It said: ${r.last}` : ""}`;

/** Which of `rows` is meant by `want`: an id, a title, or a part of one only it has. */
export function pickRow(rows: readonly ThreadRow[], want: string): ThreadRow | null {
  const low = want.trim().toLowerCase();
  if (!low) return null;
  const part = rows.filter((r) => r.title.toLowerCase().includes(low));
  return rows.find((r) => r.id === want.trim()) ?? rows.find((r) => r.title.toLowerCase() === low) ?? (part.length === 1 ? part[0]! : null);
}

/** What a wait that ran out of time says. */
export const WAIT_AGAIN = "Wait again, or end your turn: Friday wakes you when they need you.";
/** Under the two minutes a coding tool gives a command by default, so the wait ends before the tool ends it. */
export const WAIT_MAX_MS = 110_000;
export const WAIT_MS = 90_000;

/**
 * Wait until one of the linked threads ends (one this agent hasn't been told of), or all of them, or the time is up. `told` is what
 * earlier waits already said, by thread: a thread that ended between two waits is told by the next, and never twice.
 */
export async function waitThreads(
  d: { store: Reads; bus: Pick<Bus, "subscribe"> },
  sid: string,
  o: { want: string[]; all: boolean; ms: number; told: Map<string, string>; signal?: AbortSignal },
): Promise<MeshResult> {
  const first = await linkedRows(d.store, sid);
  if (!first.length) return { output: "This thread has no linked threads to wait for. Start some first.", isError: true };
  const picked = o.want.map((w) => pickRow(first, w));
  const missing = o.want.filter((_, i) => !picked[i]);
  if (missing.length) return { output: `There's no linked thread ${missing.map((m) => `"${m}"`).join(", ")}. There are: ${first.map((r) => `"${r.title}"`).join(", ")}.`, isError: true };
  const names = new Set((picked as ThreadRow[]).map((r) => r.title));
  // By title and not id: one that waits on another has no id until it starts.
  const mine = async () => (await linkedRows(d.store, sid)).filter((r) => !names.size || names.has(r.title));
  // Ended again after more work is a new end: told by its last words and state, which that work changes.
  const mark = (r: ThreadRow) => `${r.state}|${r.last}`;
  const met = (rows: ThreadRow[]) => rows.every((r) => r.ended) || (!o.all && rows.some((r) => r.ended && o.told.get(r.id) !== mark(r)));

  let rows = await mine();
  let gone = false;
  if (!met(rows)) {
    rows = await new Promise<ThreadRow[]>((resolve) => {
      let over = false;
      let again: ReturnType<typeof setTimeout> | null = null;
      const heard = new Map<string, () => Promise<void>>();
      const finish = (r: ThreadRow[]) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        if (again) clearTimeout(again);
        clearInterval(slow);
        o.signal?.removeEventListener("abort", stop);
        for (const off of heard.values()) void off().catch(() => {});
        resolve(r);
      };
      const look = async () => {
        again = null;
        const now = await mine().catch(() => rows);
        if (over) return;
        if (met(now)) return finish(now);
        rows = now;
        await listen(now);
      };
      // An end is written with what follows it (its checks, its last words): looked at once those are in.
      const soon = () => (again ??= setTimeout(() => void look(), 250));
      const listen = async (now: ThreadRow[]) => {
        for (const at of [sid, ...now.map((r) => r.id)]) {
          if (!at || heard.has(at) || over) continue;
          heard.set(at, async () => {});
          const off = await d.bus.subscribe(at, (m) => m.kind === "event" && /^(run\.|thread\.|split\.|group\.|proof\.verdict|repo\.checked|instructions\.)/.test(m.event.body.type) && soon()).catch(() => null);
          if (!off) heard.delete(at);
          else if (over) void off().catch(() => {});
          else heard.set(at, off);
        }
      };
      const stop = () => ((gone = true), finish(rows));
      const timer = setTimeout(() => void mine().then(finish, () => finish(rows)), Math.min(WAIT_MAX_MS, Math.max(1000, o.ms)));
      // The bus says when; this is for a word of it that was lost.
      const slow = setInterval(soon, 10_000);
      if (o.signal?.aborted) return stop();
      o.signal?.addEventListener("abort", stop, { once: true });
      void listen(rows).then(look);
    });
  }
  const ended = rows.filter((r) => r.ended);
  const going = rows.filter((r) => !r.ended);
  const untold = ended.filter((r) => o.told.get(r.id) !== mark(r));
  // Every one has ended and been told: said again, whole, rather than an empty answer.
  const news = o.all || (!going.length && !untold.length) ? ended : untold;
  if (!gone) for (const r of ended) o.told.set(r.id, mark(r));
  const done = o.all ? !going.length : news.length > 0 || !going.length;
  const say = [
    news.length ? `Ended:\n${news.map(rowLine).join("\n")}` : "",
    going.length ? `${done ? "Still going" : "None has ended yet. Still going"}:\n${going.map(rowLine).join("\n")}` : rows.length === 1 ? "It has ended." : `All ${rows.length} have ended.`,
    done ? "" : WAIT_AGAIN,
  ];
  return { output: say.filter(Boolean).join("\n\n"), data: { done, ended: news, going } };
}
