/** Which version of a coding tool is installed: what decides whether it takes Friday's Stop hook, and how OpenCode is held to a mode. */
import { execFile } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { childEnv, launcher } from "./adapters.js";
import { openCodeHeard } from "./opencode-mode.js";
import { versionIn } from "./tool-updates.js";

/** Where a tool says its version in the path it is installed at (its folder, its npm package), and what to ask it with otherwise. */
export interface VersionAt {
  folder: RegExp;
  pkg: RegExp;
  env?: Record<string, string>;
}

const versions = new Map<string, Promise<string | null>>();
/** Which version this is, looked up at most once a minute: not known now may be known at the next start, and an update changes it. */
export async function toolVersion(bin: string, at: VersionAt): Promise<string | null> {
  if (!versions.has(bin)) versions.set(bin, versionOf(bin, at).catch(() => null));
  const v = await versions.get(bin)!;
  setTimeout(() => versions.delete(bin), 60_000).unref();
  return v;
}

/** Read from where it is installed when that says it, else asked of it once. */
async function versionOf(bin: string, at: VersionAt): Promise<string | null> {
  const real = await realpath(bin).catch(() => bin);
  const named = at.folder.exec(real)?.[1];
  if (named) return named;
  const pkg = at.pkg.exec(real)?.[1];
  if (pkg) {
    const v = await readFile(path.join(pkg, "package.json"), "utf8").then((t) => versionIn(String((JSON.parse(t) as { version?: unknown }).version ?? "")), () => null);
    if (v) return v;
  }
  const how = await launcher(bin);
  return new Promise((resolve) => {
    const p = execFile(how.command, [...how.prefix, "--version"], { timeout: 4000, env: { ...childEnv(), ...how.env, ...at.env }, windowsHide: true, shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(how.command) }, (err, out) => resolve(err ? null : versionIn(String(out))));
    p.stdin?.on("error", () => {}).end();
  });
}

const OPENCODE: VersionAt = { folder: /[\\/]opencode[\\/](\d+\.\d+\.\d+)(?:[\\/]|$)/, pkg: /^(.*[\\/](?:opencode-ai|@opencode[\\/]cli))[\\/]/ };
/**
 * OpenCode's version, which says how it is held to Manual and Plan (opencode-mode.ts). One that has since said it is another (updated
 * a moment ago) is looked up again. With no `bin` (in a sandbox, where the program is the image's) it is what the last one said.
 */
export async function openCodeVersion(bin: string | undefined): Promise<string | null> {
  const heard = openCodeHeard();
  if (!bin) return heard;
  const v = await toolVersion(bin, OPENCODE);
  if (!heard || heard === v) return v ?? heard;
  versions.delete(bin);
  return (await toolVersion(bin, OPENCODE)) ?? heard;
}
