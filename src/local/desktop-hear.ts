import { ipcMain, shell, type WebContents } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FALLS_BACK, localeFor, pickHearEngine, refusedLine, type HearEngine, type HearEvent } from "../hear-pick.js";
import { runHear, type HearRun } from "../hear-run.js";

/**
 * Talk to Friday's ears, in the desktop shell (src/talk.ts, hear-pick.ts): the page can't reach the system's dictation, so the shell
 * runs it. On a Mac the friday-hear helper (Resources/hear), on Windows hear.ps1 in Windows PowerShell; the page hears what they
 * hear through the preload's `hear` (preload.ts), one hearing per window at a time. Anywhere else, or when the system engine is
 * refused, the page hears with Friday's own Whisper model instead (talk-hear.ts), so this says "whisper" and runs nothing.
 */

const plat = () => `${process.platform === "win32" ? "win" : process.platform === "darwin" ? "mac" : "linux"}-${process.arch}`;
/** Resources/hear in the app, else a build beside the source (npm run desktop). */
function found(file: string): string | null {
  const res = (process as { resourcesPath?: string }).resourcesPath;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const tries = [res && path.join(res, "hear", file), path.join(here, "..", "..", "build", "hear", plat(), file), path.join(here, "..", "build", "hear", plat(), file)].filter((x): x is string => !!x);
  return tries.find((t) => existsSync(t)) ?? null;
}
/** Windows PowerShell, the one every Windows has (never pwsh, which may not be there). */
function powershell(): string | null {
  const root = process.env.SystemRoot || process.env.windir || "C:\\Windows";
  const p = path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return existsSync(p) ? p : null;
}

/** Why the system engine was refused, once it was: Whisper hears until the app restarts (the person may change the setting). */
let refused = "";

export function hearEngine(): { engine: HearEngine; why: string } {
  return pickHearEngine({ platform: process.platform, standIn: process.env.E2E_HEAR, macHelper: process.platform === "darwin" ? found("friday-hear") : null, winScript: process.platform === "win32" ? found("hear.ps1") : null, powershell: process.platform === "win32" ? powershell() : null, refused });
}

/** The command that runs the engine picked, or null for Whisper (the page's own). */
function commandFor(engine: HearEngine): { cmd: string; args: string[]; env?: NodeJS.ProcessEnv } | null {
  // Electron runs the stand-in as plain Node.
  if (engine === "stand-in") return { cmd: process.execPath, args: [process.env.E2E_HEAR!], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } };
  if (engine === "mac") return { cmd: found("friday-hear")!, args: [] };
  if (engine === "windows") return { cmd: powershell()!, args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", found("hear.ps1")!] };
  return null;
}

export function registerHear(deps: { trusted: (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => boolean }): void {
  const runs = new Map<WebContents, HearRun>();
  ipcMain.handle("friday:hear-status", (e) => (deps.trusted(e) ? hearEngine() : null));
  ipcMain.handle("friday:hear-start", (e, o: { language?: unknown; words?: unknown }) => {
    if (!deps.trusted(e)) return { ok: false, error: "Not allowed." };
    const wc = e.sender;
    runs.get(wc)?.kill();
    runs.delete(wc);
    const pick = hearEngine();
    const how = commandFor(pick.engine);
    if (!how) return { ok: false, engine: pick.engine, why: pick.why };
    const words = Array.isArray(o?.words) ? o.words.filter((w): w is string => typeof w === "string").map((w) => w.slice(0, 60)).slice(0, 100) : [];
    const language = localeFor(typeof o?.language === "string" ? o.language.slice(0, 12) : "en");
    const send = (ev: HearEvent) => {
      if (ev.type === "error" && FALLS_BACK.has(ev.code)) refused = refusedLine(ev.code, ev.message);
      if (!wc.isDestroyed()) wc.send("friday:hear-event", ev);
    };
    const run = runHear(how.cmd, how.args, { language, words }, (ev) => {
      send(ev);
      if (ev.type === "end" && runs.get(wc) === run) runs.delete(wc);
    }, how.env);
    runs.set(wc, run);
    // The window gone: its hearing with it.
    wc.once("destroyed", () => (runs.get(wc) === run && run.kill(), runs.delete(wc)));
    return { ok: true, engine: pick.engine };
  });
  ipcMain.handle("friday:hear-stop", (e, how: unknown) => {
    if (!deps.trusted(e)) return false;
    const run = runs.get(e.sender);
    if (!run) return false;
    if (how === "cancel") run.kill();
    else run.stop();
    return true;
  });
  // "Friday can't hear you": the system's own microphone privacy page, on the Mac and Windows (Linux has none to open).
  ipcMain.handle("friday:hear-settings", async (e) => {
    if (!deps.trusted(e)) return false;
    const url = process.platform === "darwin" ? "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone" : process.platform === "win32" ? "ms-settings:privacy-microphone" : "";
    if (!url) return false;
    await shell.openExternal(url).catch(() => undefined);
    return true;
  });
}
