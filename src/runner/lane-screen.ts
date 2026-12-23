import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { claudeLine, claudeRecord, Tail } from "./screen-record.js";
import { ending, loadPty, watched, type Pty, type TermIn, type TermOut } from "./terminals.js";

/**
 * A thread's coding tool in its own terminal, in place of the chat (Arun, 2026-12-22: "with the use of terminal.... i think that
 * would be more reliable"): the same conversation, moved, never copied. One owner at a time. The process that ran the chat's turns
 * has gone before this one starts, and this one has gone before a turn runs in the chat again; what the thread is sent meanwhile
 * waits in its queue (engine/hub.ts).
 *
 * What happens here is told to the session as ordinary turns, read from the tool's own record (screen-record.ts), so the sidebar,
 * Details, linked threads and notifications read a turn here as they read any other.
 *
 * The process belongs to the runner, not to the page: a page only draws it. With nobody drawing it, a turn finishes, a question
 * waits, and an idle one is closed after a while and opened again on the same conversation when its thread is.
 */

export interface ScreenStart {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** The conversation, and the folder the tool keeps its own things in (screen-record.ts claudeRecord). */
  id: string;
  home: string;
}

export interface ScreenHost {
  key: string;
  log(line: string): void;
  send(m: unknown): void;
  /** Tell the session a turn begins, with the person's words; settled once it has it, so what follows lands after. */
  begin(id: string, turn: ScreenTurn): Promise<void>;
  /** A line of the turn under way, for the chat's reader. */
  say(line: string): void;
  /** Its turn is over: said just before its end is. */
  over(): void;
  /** Its question, put to the person in Friday too: what they answer, or null once it was answered here. */
  ask(e: Record<string, unknown>, signal: AbortSignal): Promise<Record<string, unknown> | null>;
  /** Whether it waits on an answer now. */
  asking(): boolean;
  /** Enter or a number pressed on its screen while it asks: that question is answered. */
  pressed(): void;
  /** Nothing it asked waits any more. */
  settled(): void;
  /** Put what still waits on an answer to the person again: the session lost sight of it with the connection. */
  again(): void;
  /** It is in another conversation now (/clear, /resume): the one to carry on from. */
  moved(id: string): void;
  /** The process has gone and its record is read to the end. `quit`: by itself (/exit), not because Friday closed it. */
  closed(quit: boolean): void;
}

export interface ScreenTurn {
  key: string;
  text: string;
}

interface View {
  data(d: string): void;
  exit(code: number): void;
}

/** Where reading got to, kept beside Friday's own state while a terminal is open: Friday killed outright reads on from here. */
interface Mark {
  id: string;
  file: string | null;
  at: number;
  turn?: ScreenTurn;
}

const KEEP = 512_000;
const POLL_MS = 250;
const ms = (name: string, or: number) => Number(process.env[name]) || or;
/** How long an idle one with nobody drawing it is kept: long enough to look at another thread and come back. */
const unseenMs = () => ms("FRIDAY_SCREEN_UNSEEN_MS", 120_000);
/** The same with something typed in its box and not sent, which closing it would lose. */
const DRAFT_MS = 30 * 60_000;

const markFile = (key: string) => path.join(process.env.FRIDAY_STATE_DIR || path.join(homedir(), ".friday"), "screens", `${createHash("sha1").update(key).digest("hex").slice(0, 20)}.json`);

/**
 * How a runner says its tool can be used in its own terminal (runner.ts caps): one word per process, so only a server in the same
 * process as the runner takes it, the one whose pages' terminal connection reaches the tool here (screenFor). A linked computer's
 * runner says its own, which means nothing here.
 */
export const SCREEN_CAP = `screen-${randomUUID().slice(0, 8)}`;

/** Every one open in this process, by `sid|lane`: what a page's terminal connection finds one by (screenIn). */
const open = new Map<string, LaneScreen>();
export const screenFor = (key: string): LaneScreen | undefined => open.get(key);

export class LaneScreen {
  private pty: Pty | null = null;
  private tree: ReturnType<typeof watched> | undefined;
  private out = "";
  private views = new Set<View>();
  private tail: Tail | null;
  private id: string;
  /** The turn under way in it. */
  private turn: (ScreenTurn & { id: string; error?: string; errorAt?: number }) | null = null;
  private command: ScreenTurn | null = null;
  /** The tool said its turn ended (its Stop hook), which its record says a moment later. */
  private stopped = 0;
  /** Characters typed in its box since the last Enter: words closing it would lose. */
  private typed = 0;
  private enterAt = 0;
  private printedAt = Date.now();
  private unseenSince = Date.now();
  private lookedAt = Date.now();
  private want = { idle: false, chat: false };
  /** The session can't be told anything now (its connection dropped, or its runner is stopping): the record is left unread, for after. */
  private quiet = false;
  /** Its conversation has nothing said in it yet, so there is nothing to carry on from. */
  private blank: boolean;
  private reading: Promise<void> = Promise.resolve();
  private poll: ReturnType<typeof setInterval> | null = null;
  private exited: Promise<number>;
  private gone!: (code: number) => void;
  private shutting: Promise<void> | null = null;
  private stops: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private host: ScreenHost,
    private start: ScreenStart,
    mark?: { file: string; at: number },
  ) {
    this.id = start.id;
    this.exited = new Promise((r) => (this.gone = r));
    // What it holds already is in the chat. A conversation not begun yet has no record: its hook says where, or it is found (tick).
    const file = mark?.file ?? claudeRecord(start.home, start.id);
    this.tail = file ? new Tail(file, mark?.at ?? sizeOf(file)) : null;
    this.blank = !file;
  }

  /** Open to be drawn. The process starts with the first page to draw it, at that page's size; none in a while, it is let go. */
  open(): void {
    open.set(this.host.key, this);
    this.save();
    this.poll = setInterval(() => this.tick(), POLL_MS);
  }

  get busy(): boolean {
    return !!this.turn;
  }

  /** The connection to the session dropped: the tool goes on, and what it does is told once `tell` is called. */
  hush(): void {
    this.quiet = true;
  }

  /** Told again: the turn it is on, if any, what it waits on, and then what happened meanwhile. */
  tell(): void {
    const t = this.turn;
    if (t) this.reading = this.reading.then(async () => (await this.host.begin(t.id, t), this.host.again()));
    this.quiet = false;
  }

  /** Its question for the person (its PermissionRequest hook): after the turn it belongs to has been told, which its record has a moment later. */
  async ask(e: Record<string, unknown>, signal: AbortSignal): Promise<Record<string, unknown> | null> {
    for (let i = 0; i < 50 && !signal.aborted && !this.shutting; i++) {
      this.read();
      await this.reading;
      if (this.turn) return this.host.ask(e, signal);
      await new Promise((r) => setTimeout(r, 100));
    }
    // On its screen alone.
    return null;
  }

  // ── the page ──────────────────────────────────────────────────────

  async attach(view: View, cols: number, rows: number): Promise<{ replay: string; write(d: string): void; resize(c: number, r: number): void; leave(): void } | { error: string }> {
    if (this.shutting) return { error: "It's closing. Open it again in a moment." };
    if (!this.pty) {
      const spawn = await loadPty(() => {});
      if (!spawn) return { error: "This computer's terminal module couldn't be loaded, so the tool's own terminal can't open here. The chat works as before." };
      // Another page's, meanwhile.
      if (!this.pty && !this.shutting) {
        try {
          this.run(spawn(this.start.file, this.start.args, { name: "xterm-256color", cols, rows, cwd: this.start.cwd, env: { ...this.start.env, TERM: "xterm-256color", COLORTERM: "truecolor" }, useConpty: true }));
        } catch (e) {
          void this.close();
          return { error: (e as Error).message };
        }
      }
    }
    const pty = this.pty;
    if (!pty) return { error: "It closed while it was opening." };
    this.views.add(view);
    const size = (c: number, r: number) => {
      try {
        pty.resize(Math.max(20, c), Math.max(5, r));
      } catch {
        // It went between the resize and the message.
      }
    };
    if (this.out) size(cols, rows);
    return {
      replay: this.out,
      write: (d) => {
        this.noteTyped(d);
        pty.write(d);
      },
      resize: size,
      leave: () => {
        if (this.views.delete(view) && !this.views.size) this.unseenSince = Date.now();
      },
    };
  }

  private run(pty: Pty): void {
    this.pty = pty;
    if (pty.pid) this.tree = watched(pty.pid, () => pty.kill());
    // Said once in the log, and how long its first output took: a pane left blank (2026-12-22) had no trace of either.
    const began = Date.now();
    this.host.log(`its terminal opened (${this.start.args.includes("--resume") ? "resuming" : "new"})`);
    let first = true;
    pty.onData((d) => {
      if (first) (first = false), this.host.log(`it drew its first screen in ${Date.now() - began}ms`);
      this.out = (this.out + d).slice(-KEEP);
      this.printedAt = Date.now();
      for (const v of this.views) v.data(d);
    });
    pty.onExit(({ exitCode }) => {
      this.gone(exitCode);
      const quit = !this.shutting;
      for (const v of this.views) v.exit(exitCode);
      if (quit) this.host.log(`it closed by itself (${exitCode})${this.out ? "" : ", before drawing anything"}`);
      void this.close(quit);
    });
  }

  /** What was typed, for whether anything unsent would be lost: only its length, never the words. */
  private noteTyped(d: string): void {
    // Arrows, focus and mouse reports; the marks around a paste.
    const keys = d.replace(/\x1b\[[0-9;?<]*[ -/]*[@-~]|\x1bO./g, "");
    if (this.host.asking() && /^[\r1-9]$/.test(keys)) this.host.pressed();
    for (const c of keys) {
      if (c === "\r") (this.typed = 0), (this.enterAt = Date.now());
      else if (c === "\x15" || c === "\x03") this.typed = 0;
      else if (c === "\x7f" || c === "\b") this.typed = Math.max(0, this.typed - 1);
      else if (c >= " ") this.typed++;
    }
  }

  // ── the tool ──────────────────────────────────────────────────────

  /** One of its hooks (screen-args.ts EVENTS), other than its question, which is `ask` on the host. */
  onHook(e: Record<string, unknown>): void {
    const s = (k: string) => (typeof e[k] === "string" ? (e[k] as string) : "");
    if (s("hook_event_name") === "Stop") return void (this.stopped = Date.now());
    if (s("hook_event_name") !== "SessionStart" || !s("session_id") || !s("transcript_path")) return;
    const [id, file] = [s("session_id"), s("transcript_path")];
    if (id === this.id && this.tail?.file === file) return;
    // The old conversation is read to its end first. /resume picks one with a past, which is not this thread's to tell again.
    this.read();
    this.reading = this.reading.then(async () => {
      if (id !== this.id) await this.finish("done");
      const old = this.start.id === id || s("source") === "resume";
      if (id !== this.id) this.blank = !old;
      if (this.tail?.file !== file) this.tail = new Tail(file, old ? sizeOf(file) : 0);
      this.id = id;
      if (!this.blank) this.host.moved(id);
      this.save();
    });
  }

  private tick(): void {
    if (this.quiet) return;
    this.read();
    const now = Date.now();
    this.reading = this.reading.then(async () => {
      // Its record normally says the turn ended. Said by its hook alone, or its last word the API's error: over a moment later.
      if (this.turn && this.stopped && now - this.stopped > 1500) await this.finish(this.turn.error ? "error" : "done");
      else if (this.turn?.errorAt && now - this.turn.errorAt > 5000) await this.finish("error");
      if (!this.turn) this.stopped = 0;
    });
    if (this.shutting) return;
    if (!this.tail && this.pty && now - this.lookedAt > 2000) {
      this.lookedAt = now;
      const file = claudeRecord(this.start.home, this.id);
      if (file) (this.tail = new Tail(file, 0)), this.save();
    }
    if (this.turn || this.host.asking()) return;
    // Nothing on its way: a message just sent is in its record within half a second, and a command of the person's own prints.
    const still = now - this.enterAt > 2000 && now - this.printedAt > 1000;
    const unseen = !this.views.size && now - this.unseenSince > (this.typed ? DRAFT_MS : unseenMs());
    if ((this.want.chat && still) || (this.want.idle && still && !this.typed) || unseen) void this.close();
  }

  private read(): void {
    const tail = this.tail;
    if (!tail || this.quiet) return;
    const lines = tail.read();
    if (lines.length) this.reading = this.reading.then(async () => {
      for (const l of lines) {
        await this.line(l.text).catch((e: Error) => this.host.log(`a line of its record couldn't be read: ${e.message}`));
        if (this.tail === tail) this.save(l.end);
      }
    });
  }

  private async line(text: string): Promise<void> {
    const it = claudeLine(text);
    if (it.kind === "skip") return;
    if (it.kind === "command") return void (this.command = { key: it.key, text: it.text });
    if (it.kind === "prompt") {
      // Written while it worked and taken up now: a turn of its own.
      await this.finish("done");
      return this.begin(it);
    }
    if (it.kind === "ended") return this.finish(this.turn?.error ? "error" : "done");
    if (it.kind === "stopped") return this.finish("stopped");
    // It works with no message just sent: a command of its own (/review), or a background task of an earlier turn that came back.
    if (!this.turn) await this.begin(this.command ?? { key: "", text: "" });
    this.command = null;
    if (it.kind === "failed") return void ((this.turn!.error = it.error), (this.turn!.errorAt = Date.now()));
    delete this.turn!.error;
    delete this.turn!.errorAt;
    this.stopped = 0;
    this.host.say(text);
  }

  private async begin(turn: ScreenTurn): Promise<void> {
    this.command = null;
    this.stopped = 0;
    const id = randomUUID().slice(0, 8);
    this.turn = { id, key: turn.key, text: turn.text };
    this.blank = false;
    this.host.moved(this.id);
    this.save();
    await this.host.begin(id, turn);
  }

  private async finish(outcome: "done" | "stopped" | "error"): Promise<void> {
    const t = this.turn;
    if (!t) return;
    this.host.settled();
    this.host.over();
    this.turn = null;
    this.stopped = 0;
    for (const s of this.stops.splice(0)) clearTimeout(s);
    this.host.send({ kind: "turn.end", id: t.id, outcome, ...(outcome === "error" && t.error ? { error: t.error } : {}) });
    this.save();
  }

  /** Stop, pressed in Friday: Esc, as at its keyboard. Once more if it didn't take, then Ctrl-C. */
  stop(): void {
    const t = this.turn;
    const pty = this.pty;
    if (!t || !pty) return;
    pty.write("\x1b");
    this.stops.push(...([[4000, "\x1b"], [8000, "\x03"]] as const).map(([after, key]) => setTimeout(() => this.turn === t && this.pty === pty && pty.write(key), after)));
  }

  /**
   * Give the conversation back. "chat": the person went back to the chat, once the turn under way is over. "idle": something waits
   * for the agent, or it is to start again with another model, and words typed in its box and not sent keep it until they are sent or
   * cleared.
   */
  leave(when: "chat" | "idle"): void {
    this.want[when] = true;
    this.tick();
  }

  /** Back in its terminal before it was given back: it stays, but for what is waiting on it still. */
  stay(): void {
    this.want.chat = false;
  }

  /** End it now, and settle once the process is gone and its record read to the end. */
  close(quit = false): Promise<void> {
    return (this.shutting ??= (async () => {
      const pty = this.pty;
      if (pty && !quit) {
        ending(this.tree);
        try {
          pty.kill();
        } catch {
          // Gone already.
        }
        const hard = setTimeout(() => this.tree?.all.signal("SIGKILL"), 5000);
        await Promise.race([this.exited, new Promise((r) => setTimeout(r, 8000))]);
        clearTimeout(hard);
      }
      if (quit) this.tree?.off();
      if (this.poll) clearInterval(this.poll);
      for (const s of this.stops.splice(0)) clearTimeout(s);
      if (!this.quiet) {
        // Lines are still written as it exits (seen: three more after its last answer).
        this.read();
        this.reading = this.reading.then(() => this.finish("stopped"));
        await this.reading;
        // Cleared, or never spoken in: the next turn begins a conversation rather than look for this one.
        if (this.blank) this.host.moved("");
        rmSync(markFile(this.host.key), { force: true });
      }
      if (open.get(this.host.key) === this) open.delete(this.host.key);
      this.host.closed(quit);
    })());
  }

  private save(at = this.tail?.at ?? 0): void {
    const t = this.turn;
    const mark: Mark = { id: this.id, file: this.tail?.file ?? null, at, ...(t ? { turn: { key: t.key, text: t.text } } : {}) };
    try {
      mkdirSync(path.dirname(markFile(this.host.key)), { recursive: true, mode: 0o700 });
      writeFileSync(markFile(this.host.key), JSON.stringify(mark), { mode: 0o600 });
    } catch {
      // Only a crash would miss it.
    }
  }

  /**
   * This thread's terminal went without being able to say so (Friday killed, or closed with it open): what its record got since is
   * told, and a turn cut short ends as stopped.
   */
  static async recover(host: ScreenHost): Promise<void> {
    await open.get(host.key)?.close();
    let mark: Mark;
    try {
      mark = JSON.parse(readFileSync(markFile(host.key), "utf8")) as Mark;
    } catch {
      return;
    }
    // Nothing since: nothing to tell, and the session already reads the turn it was on as stopped (engine/hub.ts).
    if (!mark.file || !new Tail(mark.file, mark.at).read().some((l) => claudeLine(l.text).kind !== "skip")) return rmSync(markFile(host.key), { force: true });
    const s = new LaneScreen(host, { file: "", args: [], cwd: "", env: {}, id: mark.id, home: "" }, { file: mark.file, at: mark.at });
    if (mark.turn) await s.begin(mark.turn);
    await s.close();
  }
}

function sizeOf(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

// ── the page's side of it, over the terminal connection (terminals.ts) ──

/** The ids a page draws a thread's tool by, apart from its own shells'. */
const PREFIX = "screen:";
export const isScreenId = (id: unknown): id is string => typeof id === "string" && id.startsWith(PREFIX);

type Hold = { write(d: string): void; resize(c: number, r: number): void; leave(): void };

/** One page connection's threads' terminals: drawn and typed into, and let go of with the connection. Never ended by it. */
export class ScreenViews {
  private held = new Map<string, Hold>();
  constructor(private send: (m: TermOut) => void) {}

  handle(m: Exclude<TermIn, { op: "drop" }>): void {
    const key = `${m.owner} ${m.id}`;
    const h = this.held.get(key);
    if (m.op === "start") return void this.start(m, key);
    if (m.op === "write") h?.write(m.data);
    else if (m.op === "resize") h?.resize(Number(m.cols) || 80, Number(m.rows) || 24);
    else if (m.op === "kill") h?.leave(), this.held.delete(key);
  }

  /** A connection gone, or every one. */
  drop(owner?: string): void {
    for (const [k, h] of this.held) if (owner === undefined || k.startsWith(`${owner} `)) h.leave(), this.held.delete(k);
  }

  private async start(m: Extract<TermIn, { op: "start" }>, key: string): Promise<void> {
    const reply = (result: Extract<TermOut, { op: "started" }>["result"]) => this.send({ kind: "term", op: "started", owner: m.owner, req: m.req, result });
    this.held.get(key)?.leave();
    this.held.delete(key);
    const s = screenFor(m.id.slice(PREFIX.length));
    if (!s) return reply({ ok: false, error: "That thread's terminal isn't open." });
    // Until the page has the screen as it was, what is printed meanwhile waits its turn.
    let live = false;
    const early: string[] = [];
    const data = (d: string) => (live ? this.send({ kind: "term", op: "data", owner: m.owner, id: m.id, data: d }) : void early.push(d));
    const r = await s.attach({ data, exit: (code) => (this.held.delete(key), this.send({ kind: "term", op: "exit", owner: m.owner, id: m.id, code })) }, Number(m.cols) || 80, Number(m.rows) || 24);
    if ("error" in r) return reply({ ok: false, error: r.error });
    this.held.set(key, r);
    reply({ ok: true, shell: "", cwd: "", resumed: true, replay: r.replay });
    live = true;
    for (const d of early) data(d);
  }
}
