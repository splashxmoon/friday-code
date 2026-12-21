import type { HearEvent } from "../hear-pick.js";
import { LOUD } from "../talk.js";
import { modelStatus, Recorder, whisper } from "./voice.js";
import { cleanText, joinParts, RATE } from "./voice-text.js";

/**
 * Talk to Friday's ears in the page (Talk.tsx): what hears a turn, one at a time.
 *  - The desktop shell's hearing (window.fridayDesktop.hear, local/desktop-hear.ts): the Mac's or Windows' own dictation, live words.
 *  - For tests, the stand-in run by Friday's server (/api/talk/hear, only when E2E_HEAR is set there).
 *  - Otherwise, and whenever the system engine is missing or refused: Whisper in Friday (voice.ts), words after each pause.
 * Every one says the same things: ready, partial (all of the turn heard so far), level (0 to 1), final (the turn), error, end.
 */

export type HearSink = (e: HearEvent) => void;
export interface Hearing {
  engine: string;
  /** Ends the turn: the last words come as `final`, then `end`. */
  stop(): void;
  /** Ends it at once, nothing more said. */
  cancel(): void;
}
type Bridge = {
  status(): Promise<{ engine: string; why: string } | null>;
  start(o: { language: string; words: string[] }): Promise<{ ok: boolean; engine?: string; why?: string; error?: string }>;
  stop(how?: "cancel"): Promise<boolean>;
  onEvent(fn: (e: unknown) => void): () => void;
  settings?: () => Promise<boolean>;
};
const bridge = (): Bridge | undefined => (window as unknown as { fridayDesktop?: { hear?: Bridge } }).fridayDesktop?.hear;

/** Whether the system's microphone settings can be opened from here (the desktop app on a Mac or Windows). */
export const canOpenMicSettings = (): boolean => !!bridge()?.settings && /Mac|Win/.test(navigator.platform);
/** Opens them; false when it couldn't. */
export const openMicSettings = async (): Promise<boolean> => (await bridge()?.settings?.().catch(() => false)) ?? false;

let standIn: Promise<boolean> | null = null;
const hasStandIn = () => (standIn ??= fetch("/api/talk/hear", { method: "HEAD", credentials: "same-origin" }).then((r) => r.status === 204, () => false));

/** Which engine hears, and why: for the talk view's note and Settings › Voice. */
export async function hearStatus(): Promise<{ engine: string; why: string }> {
  const b = bridge();
  if (b) {
    const s = await b.status().catch(() => null);
    if (s) return s;
  }
  if (await hasStandIn()) return { engine: "stand-in", why: "A stand-in for tests." };
  return { engine: "whisper", why: b ? "Friday hears with its own Whisper model." : "In the browser, Friday hears with its own Whisper model." };
}

/** One turn's hearing. `whisperOnly`: the system engine was refused in this talk, so Whisper hears. */
export async function startHearing(o: { language: string; words: string[]; whisperOnly?: boolean }, sink: HearSink): Promise<Hearing> {
  const b = bridge();
  if (b && !o.whisperOnly) {
    let off: (() => void) | null = b.onEvent((raw) => {
      const e = raw as HearEvent;
      if (!e || typeof e !== "object") return;
      sink(e);
      if (e.type === "end") (off?.(), (off = null));
    });
    const r = await b.start({ language: o.language, words: o.words }).catch((e: Error) => ({ ok: false, error: e.message }) as { ok: false; error: string; engine?: string });
    if (r.ok) return { engine: r.engine ?? "system", stop: () => void b.stop(), cancel: () => (void b.stop("cancel"), off?.(), (off = null)) };
    off?.();
    off = null;
  }
  if (!o.whisperOnly && (await hasStandIn())) return standInHearing(o, sink);
  return whisperHearing(o, sink);
}

/** The test stand-in, through the server: its lines as a stream. */
function standInHearing(o: { language: string; words: string[] }, sink: HearSink): Hearing {
  const ctl = new AbortController();
  let ended = false;
  const end = () => void (ended || ((ended = true), sink({ type: "end" })));
  void (async () => {
    try {
      const r = await fetch(`/api/talk/hear?language=${encodeURIComponent(o.language)}&words=${encodeURIComponent(o.words.join("\n"))}`, { credentials: "same-origin", signal: ctl.signal });
      const reader = r.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = chunk.replace(/^data: /, "");
          try {
            const e = JSON.parse(data) as HearEvent;
            if (e.type === "end") end();
            else sink(e);
          } catch {
            // Not a line of ours.
          }
        }
      }
    } catch {
      // Cancelled.
    }
    end();
  })();
  return {
    engine: "stand-in",
    stop: () => void fetch("/api/talk/hear/stop", { method: "POST", credentials: "same-origin" }).catch(() => {}),
    cancel: () => (ctl.abort(), end()),
  };
}

/** Whisper hears 30 seconds at a time: a longer turn is heard in windows this long. */
const WINDOW = 28 * RATE;
/** A live pass on the turn so far, this often, while the voice is going. */
const LIVE_MS = 700;

/** Whisper in Friday: live passes while you speak, the whole turn on stop. */
async function whisperHearing(o: { language: string; words: string[] }, sink: HearSink): Promise<Hearing> {
  let over = false;
  let rec: Recorder | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  const prompt = o.words.slice(0, 40).join(", ");
  const done = () => {
    if (over) return;
    over = true;
    clearInterval(timer);
    rec?.close();
    sink({ type: "end" });
  };
  const fail = (code: string, message: string) => (sink({ type: "error", code, message }), done(), { engine: "whisper", stop: () => {}, cancel: () => {} });
  let s: Awaited<ReturnType<typeof modelStatus>>;
  try {
    s = await modelStatus();
  } catch (e) {
    return fail("model", (e as Error).message);
  }
  // The model isn't on this computer yet: the talk view offers its download.
  if (!s.ready) return fail("model", JSON.stringify({ bytes: s.bytes, got: s.got ?? null }));
  const loaded = whisper.load(s);
  loaded.catch(() => {});
  try {
    rec = await Recorder.open((rms) => sink({ type: "level", value: Math.min(1, rms * 4) }));
  } catch (e) {
    const name = (e as { name?: string }).name ?? "";
    return fail(name === "NotFoundError" ? "mic" : "mic-denied", (e as Error).message);
  }
  sink({ type: "ready" });
  let lastPass = 0;
  const t0 = performance.now();
  /** The turn's words, window by window. */
  const hear = async (r: Recorder, from: number, to: number): Promise<string> => (r.spoke(from, to) ? cleanText(await whisper.transcribe(r.slice(from, to), o.language, prompt)) : "");
  timer = setInterval(() => {
    const r = rec;
    if (!r || over || whisper.busy) return;
    const now = performance.now() - t0;
    // Only while the voice is going: in a pause the words stay as they are, so the turn can end.
    if (now - lastPass < LIVE_MS || !r.spoke(Math.max(0, r.length - Math.round(RATE * 0.8)))) return;
    lastPass = now;
    const from = Math.max(0, r.length - WINDOW);
    void loaded.then(() => hear(r, from, r.length)).then((t) => !over && t && sink({ type: "partial", text: t }), () => {});
  }, 100);
  return {
    engine: "whisper",
    stop: () => {
      const r = rec;
      if (!r || over) return;
      clearInterval(timer);
      r.close();
      void (async () => {
        try {
          await loaded;
          const parts: string[] = [];
          for (let from = 0; from < r.length; from += WINDOW) parts.push(await hear(r, from, Math.min(r.length, from + WINDOW)));
          if (!over) sink({ type: "final", text: joinParts(parts) });
        } catch (e) {
          if (!over) sink({ type: "error", code: "whisper", message: (e as Error).message });
        }
        done();
      })();
    },
    cancel: done,
  };
}

/** Whether a level is a voice: the pause that ends a turn is counted under it. */
export const loud = (v: number): boolean => v >= LOUD;
