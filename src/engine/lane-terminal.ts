import { runOf } from "../session/projection.js";
import type { ActorRef, EventBody, SessionEvent } from "../types.js";
import type { SessionState } from "../session/projection.js";

/**
 * The session's side of a coding tool in its own terminal (runner/lane-screen.ts; Arun, 2026-12-22: "with the use of terminal....
 * i think that would be more reliable"). While it is open the conversation is the terminal's: the lane takes no turns, and what it
 * is sent waits in its queue. What the person does there comes from the runner as turns, each written here once, as theirs: their
 * message, the run, what the agent did, how it ended. So nothing that reads a thread needs to know where it was worked.
 */

/** A turn's end, as the hub has it (TurnEnd). */
export interface End {
  outcome: string;
  error?: string;
}

export interface LaneSide {
  lane: string;
  /** Its host, who alone works in its terminal: what is typed there is theirs. */
  person: ActorRef;
  state(): Promise<SessionState>;
  events(): Promise<SessionEvent[]>;
  /** As the lane's agent, or as `by`. */
  append(body: EventBody, by?: ActorRef): Promise<{ ok: boolean; seq?: number }>;
  send(m: unknown): void;
  /** The turn the lane is on, or that one is being put together. */
  busy(): boolean;
  /** Take a turn on as the lane's: settles as its runner says it ended, or as the runner goes. */
  take(id: string): Promise<End>;
  gone(): boolean;
  /** What a turn starting now would be given: its standing note, model and effort. */
  how(state: SessionState): Promise<{ system: string; model?: string; effort?: string }>;
  ask(query: string): Promise<string>;
  pump(): void;
}

/** Whether the lane's newest run was begun in its terminal. */
export function terminalRun(events: readonly SessionEvent[], lane: string): boolean {
  const last = events.findLast((e) => (e.lane ?? "main") === lane && e.body.type === "run.started");
  return last?.body.type === "run.started" && !!last.body.term;
}

export class LaneTerminal {
  /** The turn under way in the terminal, by its id. */
  private turn: string | null = null;
  /** A runner that can open one says once, as it attaches, that what a terminal left behind is told (runner settleScreen). */
  private settled = false;
  private work: Promise<unknown> = Promise.resolve();
  private asked = false;

  constructor(
    private d: LaneSide,
    /** Its runner can open its tool's terminal. */
    readonly can: boolean,
  ) {}

  get busy(): boolean {
    return !!this.turn;
  }

  /**
   * Whether the lane may take turns now. Not while its terminal is open: what waits is let in once the terminal is given back,
   * which it is asked for here. A turn cut off in the terminal by a restart is over, stopped: nobody typed it into the chat, so
   * nothing runs it again there.
   */
  async mayRun(state: SessionState, events: readonly SessionEvent[], waiting: boolean): Promise<boolean> {
    if (this.can && !this.settled) return false;
    if (state.terminals?.[this.d.lane]) {
      if (waiting && !this.asked) (this.asked = true), this.d.send({ kind: "screen", do: "leave", when: "idle" });
      return false;
    }
    if (!this.turn && runOf(state, this.d.lane).status === "running" && terminalRun(events, this.d.lane)) await this.d.append({ type: "run.pause" }, this.d.person);
    return !this.turn;
  }

  /** The person opens it. `busy`: a turn is under way, or something is waiting to be one, and it opens after. */
  async open(state: SessionState, waiting: boolean): Promise<{ ok: true } | { busy: true } | { error: string }> {
    const { lane } = this.d;
    if (!this.can) return { error: "That agent's own terminal can't be opened here." };
    if (state.terminals?.[lane]) return this.d.send({ kind: "screen", do: "stay" }), { ok: true };
    const status = runOf(state, lane).status;
    if (!this.settled || this.d.busy() || waiting || status === "running") return { busy: true };
    if (!(await this.d.append({ type: "lane.terminal", open: true }, this.d.person)).ok) return { error: "The session couldn't be written to." };
    this.asked = false;
    const how = await this.d.how(state);
    // A message that came in the same moment may have started a turn before the lane was held.
    let out: { ok?: true; error?: string } = this.d.busy() ? {} : { error: "This computer didn't answer." };
    if (out.error) {
      try {
        out = JSON.parse(await this.d.ask(JSON.stringify(how))) as typeof out;
      } catch {
        // As it is.
      }
    }
    if (out.ok) return { ok: true };
    await this.d.append({ type: "lane.terminal", open: false }, this.d.person);
    return out.error ? { error: out.error } : { busy: true };
  }

  /** Back to the chat: at once, or once the turn under way in it is over. */
  close(): void {
    this.d.send({ kind: "screen", do: "leave", when: "chat" });
  }

  /** It is to start again with what was just picked (a model, an effort), once it is free. */
  again(): void {
    this.d.send({ kind: "screen", do: "leave", when: "idle" });
  }

  /** What the runner says of it. True when it was this class's to hear. */
  onRunner(m: { kind?: unknown; id?: unknown; key?: unknown; text?: unknown; quit?: unknown; approve?: unknown }): boolean {
    const later = (fn: () => Promise<unknown>) => void (this.work = this.work.then(fn).catch((e) => console.error("[engine] terminal:", e)));
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
    switch (m.kind) {
      case "screen.settled":
        later(async () => ((this.settled = true), this.d.pump()));
        return true;
      case "screen.opened":
        // Kept open through a dropped connection.
        later(async () => (await this.d.state()).terminals?.[this.d.lane] || (await this.d.append({ type: "lane.terminal", open: true }, this.d.person)));
        return true;
      case "screen.closed":
        this.asked = false;
        later(async () => (await this.d.state()).terminals?.[this.d.lane] && (await this.d.append({ type: "lane.terminal", open: false, ...(m.quit === true ? { quit: true as const } : {}) }, this.d.person)));
        return true;
      case "screen.turn":
        later(() => this.begin(str(m.id, 40), str(m.key, 100), str(m.text, 100_000)));
        return true;
      case "screen.answered":
        // Answered on its screen: said as any answer is, so the card, the sidebar and the phone let go of it.
        later(async () => {
          const r = await this.d.append({ type: "instruction", text: m.approve === true ? "Yes" : "No", interrupt: false, term: "", approval: { id: str(m.id, 40), approve: m.approve === true } }, this.d.person);
          if (r.ok && r.seq !== undefined) await this.d.append({ type: "instructions.delivered", seqs: [r.seq] });
        });
        return true;
      default:
        return false;
    }
  }

  private async begin(id: string, key: string, text: string): Promise<void> {
    const { d } = this;
    if (!id || this.turn || d.gone()) return;
    const [state, events] = await Promise.all([d.state(), d.events()]);
    const mine = (e: SessionEvent) => (e.lane ?? "main") === d.lane;
    // Said before a drop or a crash: the same turn, carried on.
    const before = key ? events.find((e) => mine(e) && e.body.type === "instruction" && e.body.term === key) : undefined;
    let seq = before?.seq;
    if (seq === undefined && text) {
      const r = await d.append({ type: "instruction", text, interrupt: false, term: key || id }, d.person);
      if (!r.ok) return;
      seq = r.seq;
    }
    const on = runOf(state, d.lane).status === "running" && terminalRun(events, d.lane);
    if (!on || !before) await d.append({ type: "run.started", causedBy: seq ?? 0, term: true });
    if (seq !== undefined && !before) await d.append({ type: "instructions.delivered", seqs: [seq], turn: id });
    if (d.gone()) return;
    this.turn = id;
    void d.take(id).then((end) => (this.work = this.work.then(() => this.end(end)).catch((e) => console.error("[engine] terminal:", e))));
    d.send({ kind: "screen.go", id });
  }

  private async end(end: End): Promise<void> {
    this.turn = null;
    // The connection went, not the turn: the runner back says how it is.
    if (this.d.gone() || runOf(await this.d.state(), this.d.lane).status !== "running") return;
    if (end.outcome === "stopped") await this.d.append({ type: "run.pause" }, this.d.person);
    else await this.d.append({ type: "run.ended", outcome: end.outcome === "error" ? "error" : "done", ...(end.outcome === "error" ? { error: (end.error ?? "The coding agent failed.").slice(0, 2000) } : {}) });
  }
}

