/**
 * Git on this computer, for the welcome's Get ready list (Arun, 2026-12-20: "my friend is having issues with github and stuff and
 * they are not that code savvy"). Windows has no git until someone installs it, and Claude Code on Windows needs it; a Mac has it
 * once Apple's command line tools are in. Found the way the coding tools find it (the PATH), plus Git for Windows' own folder,
 * since a git installed while Friday is open isn't on the PATH Friday started with.
 *
 * Installed the system's own way, never by Friday downloading anything: Apple's installer on a Mac (xcode-select --install opens
 * it), winget on Windows, the package manager on Linux, each in a window of its own the person watches (terminal.ts).
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export interface GitStatus {
  ok: boolean;
  version: string;
  /** Where it was found, when it isn't on the PATH Friday started with (a fresh Git for Windows). */
  path: string;
  /** What installing it does here, in a few plain words. */
  how: string;
}

const WIN_GIT = ["C:\\Program Files\\Git\\cmd\\git.exe", "C:\\Program Files (x86)\\Git\\cmd\\git.exe"];

/** The git to run: the PATH's, else Git for Windows' own folder (installed since Friday started). "" when there is none. */
export function gitCandidates(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform !== "win32") return ["git"];
  const local = env.LOCALAPPDATA ? [path.win32.join(env.LOCALAPPDATA, "Programs", "Git", "cmd", "git.exe")] : [];
  return ["git", ...WIN_GIT, ...local];
}

/** What installing git does on this system, in plain words, for the row's line. */
export function installHow(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return "Apple's installer adds it, with the other tools coding needs.";
  if (platform === "win32") return "Windows installs Git for Windows in a window you can watch.";
  return "Your system's package manager installs it in a terminal window.";
}

/** The command that installs git here, run in a window of its own; null on a Mac, where Apple's own installer is opened instead. */
export function installCommand(platform: NodeJS.Platform = process.platform): string[] | null {
  if (platform === "darwin") return null;
  if (platform === "win32") return ["winget", "install", "--id", "Git.Git", "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements"];
  return ["bash", "-lc", LINUX_INSTALL];
}

/** Linux's own package managers in turn; apt's list refreshed first, since a fresh system's is often empty or stale. */
export const LINUX_INSTALL =
  "if command -v apt-get >/dev/null; then sudo apt-get update && sudo apt-get install -y git; elif command -v dnf >/dev/null; then sudo dnf install -y git; elif command -v zypper >/dev/null; then sudo zypper install -y git; elif command -v pacman >/dev/null; then sudo pacman -S --noconfirm git; elif command -v apk >/dev/null; then sudo apk add git; else echo 'Install git with your package manager.'; fi";

/** Is winget here (Windows 10 before its App Installer update has none): without it the install window would only show an error. */
export const hasWinget = (): Promise<boolean> =>
  new Promise((resolve) => execFile("where", ["winget"], { timeout: 4000, windowsHide: true }, (err) => resolve(!err)));

/**
 * A git found outside the PATH Friday started with (Git for Windows installed while it was open) goes on Friday's own PATH, so the
 * coding tools it starts find it too (Claude Code on Windows finds its bash through git) without Friday being restarted.
 */
export function onPath(found: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): boolean {
  if (!found) return false;
  const dir = platform === "win32" ? path.win32.dirname(found) : path.dirname(found);
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const sep = platform === "win32" ? ";" : ":";
  const parts = (env[key] ?? "").split(sep).filter(Boolean);
  if (parts.some((p) => p.toLowerCase() === dir.toLowerCase())) return false;
  env[key] = [dir, ...parts].join(sep);
  return true;
}

const version = (bin: string): Promise<string> =>
  new Promise((resolve) => execFile(bin, ["--version"], { timeout: 4000, windowsHide: true }, (err, out) => resolve(err ? "" : String(out).trim())));

/**
 * Is git here, and which. On a Mac, /usr/bin/git is a stand-in until the command line tools are in: it answers --version with an
 * error (and offers the installer), so a version that reads back is the test, never the file being there.
 */
export async function gitStatus(platform: NodeJS.Platform = process.platform): Promise<GitStatus> {
  const how = installHow(platform);
  for (const bin of gitCandidates(platform)) {
    if (bin !== "git" && !existsSync(bin)) continue;
    const v = await version(bin);
    const m = /git version ([\w.]+)/.exec(v);
    if (m) {
      if (bin !== "git") onPath(bin, process.env, platform);
      return { ok: true, version: m[1]!, path: bin === "git" ? "" : bin, how };
    }
  }
  return { ok: false, version: "", path: "", how };
}
