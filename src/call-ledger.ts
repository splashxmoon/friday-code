import type { Redis } from "ioredis";
import { looks, waitsOnAgent } from "./mesh-rules.js";
import type { MeshResult } from "./agent-mesh.js";

/**
 * One run for each call an agent makes to Friday, however many times it is asked for (2026-12-22).
 *
 * A call is asked again under the same id when the connection it was made on dropped: the runner's to the server (runner.ts meshAsk), as
 * its lane comes back. Here the second asking joins the run under way, or is given its answer. Without this a message was sent twice or
 * a thread started twice; or, not asked again, the agent was told it failed when it hadn't.
 *
 * Kept in this process, and for a call that changes something also in Redis where there is one: that it began is written before it
 * runs, and its answer after. So a call the server was restarted in the middle of isn't run a second time: the agent is told it may
 * have been done, and looks.
 */

/** How long an answer is kept for a second asking. */
const KEEP_MS = 10 * 60_000;
const KEEP_SECONDS = 15 * 60;
/** How long a call goes on with nobody waiting for its answer, for the lane to be back. */
const LEFT_MS = () => Number(process.env.FRIDAY_CALL_LEFT_MS) || 30_000;

export const MAYBE_DONE = "Friday restarted while it was doing this, so it may or may not have been done. Look before you do it again.";
/** Said to an ask whose lane went: its answer still comes. */
export const LEFT_ASKING = "The connection to Friday dropped while you waited. The answer reaches you as a message when it comes.";

interface Kept {
  answer: Promise<MeshResult>;
  stop: AbortController;
  waiting: number;
  done: boolean;
  name: string;
  left: ReturnType<typeof setTimeout> | null;
}

export class CallLedger {
  private calls = new Map<string, Kept>();

  /** `redis` and `prefix` as they stand when a call comes: the store's own. */
  constructor(private at: () => { redis: Pick<Redis, "set" | "get"> | null; prefix: string }) {}

  /**
   * The answer to call `key` (its lane and its id), run once. `leave` when nobody waits for it on this connection any more; `cancel`
   * when the agent called it off itself.
   */
  take(key: string, name: string, args: Record<string, unknown>, run: (signal: AbortSignal) => Promise<MeshResult>): { answer: Promise<MeshResult>; leave(): void; cancel(): void } {
    let k = this.calls.get(key);
    if (!k) {
      const stop = new AbortController();
      const mine: Kept = { stop, waiting: 0, done: false, name, left: null, answer: this.once(key, looks(name, args), () => run(stop.signal)) };
      this.calls.set(key, (k = mine));
      const over = () => {
        mine.done = true;
        if (mine.left) clearTimeout(mine.left);
        setTimeout(() => this.calls.get(key) === mine && this.calls.delete(key), KEEP_MS).unref();
      };
      mine.answer.then(over, over);
    }
    const call = k;
    call.waiting++;
    if (call.left) clearTimeout(call.left);
    call.left = null;
    let here = true;
    return {
      answer: call.answer,
      leave: () => {
        if (!here) return;
        here = false;
        call.waiting--;
        if (call.done || call.waiting) return;
        // An ask waits on somebody else, whose answer comes as a message once nobody waits: it stops now, or the answer is given to
        // a call nobody hears.
        if (waitsOnAgent(call.name)) return call.stop.abort(LEFT_ASKING);
        call.left = setTimeout(() => call.stop.abort(), LEFT_MS());
        call.left.unref?.();
      },
      cancel: () => call.stop.abort(),
    };
  }

  private async once(key: string, looking: boolean, run: () => Promise<MeshResult>): Promise<MeshResult> {
    const { redis, prefix } = this.at();
    if (!redis || looking) return run();
    const at = `${prefix}call:${key}`;
    // Redis away: the call still runs, once in this process.
    const first = await redis.set(at, "1", "EX", KEEP_SECONDS, "NX").catch(() => "OK");
    if (!first) {
      const said = await redis.get(at).catch(() => null);
      try {
        const r = said && said !== "1" ? (JSON.parse(said) as MeshResult) : null;
        if (r) return r;
      } catch {
        // Not readable: as good as not there.
      }
      return { output: MAYBE_DONE, isError: true };
    }
    const r = await run();
    // Pictures aren't kept: too big, and only a look makes one.
    const { content: _content, ...said } = r;
    const whole = JSON.stringify(said);
    await redis.set(at, whole.length < 200_000 ? whole : JSON.stringify({ output: r.output.slice(0, 50_000), ...(r.isError ? { isError: true } : {}) }), "EX", KEEP_SECONDS).catch(() => {});
    return r;
  }
}
