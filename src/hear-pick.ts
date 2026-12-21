/**
 * Which engine hears a talk (Talk to Friday, src/talk.ts): the system's own dictation where there is one, nothing downloaded, and
 * Friday's Whisper otherwise. Pure, so each platform's pick is checked on its own (test/talk.test.ts); the desktop shell
 * (local/desktop-hear.ts) gives it what it found on this computer.
 *
 *  - Mac: the friday-hear helper (hear/hear.swift, Apple's speech recognition, on this Mac only), packed beside the app.
 *  - Windows: hear.ps1 in Windows PowerShell (System.Speech, offline).
 *  - Linux, and anywhere the system engine is missing or was refused: Whisper in Friday (voice-engine.ts's model).
 *  - Tests: a stand-in that prints the same lines (E2E_HEAR).
 */

export type HearEngine = "mac" | "windows" | "whisper" | "stand-in";

export interface HearFound {
  platform: string;
  /** E2E_HEAR: a script that prints the helper's lines. */
  standIn?: string;
  /** The Mac helper's path, when this build has it. */
  macHelper?: string | null;
  /** hear.ps1's path, and Windows PowerShell's, when there. */
  winScript?: string | null;
  powershell?: string | null;
  /** Why the system engine failed last time it was tried (a helper's error), if it did: Whisper until the app restarts. */
  refused?: string;
}

export function pickHearEngine(f: HearFound): { engine: HearEngine; why: string } {
  if (f.standIn) return { engine: "stand-in", why: "A stand-in for tests." };
  if (f.refused) return { engine: "whisper", why: f.refused };
  if (f.platform === "darwin") return f.macHelper ? { engine: "mac", why: "The Mac's own speech recognition, on this Mac only." } : { engine: "whisper", why: "This build of Friday has no Mac speech helper, so it hears with its own Whisper model." };
  if (f.platform === "win32") {
    if (f.winScript && f.powershell) return { engine: "windows", why: "Windows' own speech recognition, offline." };
    return { engine: "whisper", why: "Windows PowerShell isn't here, so Friday hears with its own Whisper model." };
  }
  return { engine: "whisper", why: "Linux has no built-in dictation, so Friday hears with its own Whisper model." };
}

/** What a helper's error code means, for Settings and the talk view. */
export function refusedLine(code: string, message = ""): string {
  switch (code) {
    case "denied":
      return "Speech recognition is off for Friday in System Settings, so Friday hears with its own Whisper model.";
    case "mic-denied":
      return "The microphone is off for Friday in System Settings.";
    case "language":
      return "The system's speech engine doesn't have this language, so Friday hears with its own Whisper model.";
    case "on-device":
      return "This Mac can't recognise this language on the Mac itself, so Friday hears with its own Whisper model rather than send audio away.";
    case "no-engine":
      return "Windows has no speech engine for this language, so Friday hears with its own Whisper model.";
    case "mic":
      return "No microphone found. Connect one and try again.";
    default:
      return message ? `The system's speech engine stopped: ${message}` : "The system's speech engine stopped.";
  }
}

/** Errors after which the system engine is not tried again until the app restarts: Whisper hears instead. */
export const FALLS_BACK = new Set(["denied", "language", "on-device", "no-engine", "start"]);

const LOCALES: Record<string, string> = { en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE", it: "it-IT", pt: "pt-BR", nl: "nl-NL", ja: "ja-JP", zh: "zh-CN", ko: "ko-KR", hi: "hi-IN", ru: "ru-RU", pl: "pl-PL", sv: "sv-SE", tr: "tr-TR", uk: "uk-UA", ar: "ar-SA", da: "da-DK", fi: "fi-FI", nb: "nb-NO" };
/** Settings' language ("en") as the system engines name it ("en-US"); one already named fully stays. */
export const localeFor = (language: string): string => (/^[a-z]{2,3}-[A-Z]{2}$/.test(language) ? language : (LOCALES[language] ?? "en-US"));

/** One line from a helper: what it heard, how loud, or what went wrong; null for anything else. */
export type HearEvent =
  | { type: "ready" }
  | { type: "partial"; text: string }
  | { type: "final"; text: string }
  | { type: "level"; value: number }
  | { type: "error"; code: string; message: string }
  | { type: "end" };

export function parseHearLine(raw: string): HearEvent | null {
  const s = raw.trim();
  if (!s.startsWith("{")) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(s) as Record<string, unknown>;
  } catch {
    return null;
  }
  const text = typeof o.text === "string" ? o.text.replace(/\s+/g, " ").trim().slice(0, 8000) : "";
  switch (o.type) {
    case "ready":
      return { type: "ready" };
    case "partial":
    case "final":
      return { type: o.type, text };
    case "level": {
      const v = Number(o.value);
      return Number.isFinite(v) ? { type: "level", value: Math.max(0, Math.min(1, v)) } : null;
    }
    case "error":
      return { type: "error", code: typeof o.code === "string" ? o.code.slice(0, 40) : "error", message: typeof o.message === "string" ? o.message.slice(0, 400) : "" };
    default:
      return null;
  }
}
