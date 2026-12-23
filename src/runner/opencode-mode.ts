/**
 * How OpenCode is held to Friday's mode, by its environment. It allows everything unless told otherwise, and is told it in two ways:
 *
 * - Version 1 (npm `opencode-ai`) reads OPENCODE_PERMISSION: Manual asks before a command or a fetch, Plan never edits. Its plan mode
 *   alone still runs bash. An agent's own rules come after ours, so a repo's file that gave its agent every command had them run unasked
 *   (1.19.6, found 2026-12-22). A helper's question never comes out of it, and its turn waited for good: a helper is told no instead,
 *   and the agent runs the command itself, asking.
 * - Version 2 (npm `@opencode/cli`, the same `opencode` command) no longer reads it: Manual and Plan ran every command unasked
 *   (2.6.7, found 2026-12-22). It takes its settings in OPENCODE_CONFIG_CONTENT, over every file of its own. Rules alone don't hold it:
 *   an agent's own rules and a yes it was given before come after them, and a plugin can change its answer. A policy is read after all
 *   three, so ours says a command never goes ahead by itself. A repo's files can set policies read before ours, and plugins that answer
 *   for the person.
 *
 * So in Manual and Plan the repo's OpenCode settings are left out, in both. The person's own stay. The switch that leaves them out has it
 * miss the project's AGENTS.md too, so those files are named to it one by one (projectRules).
 *
 * Which of the two this is, is looked up before it starts (tool-version.ts) and said by the program itself as it answers `initialize`:
 * one that wasn't started the way its version needs gets no instruction (openCodeUnheld).
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { modeRefusal, type EngineMode } from "../types.js";

/** TurnSpec.openCode: what it is started with depends on, besides the mode. */
export interface OpenCodeStart {
  /** The version found installed. */
  version: string | null;
  /** The OPENCODE_CONFIG_CONTENT it would have been started with anyway. */
  content?: string;
  /** The folder it runs in, for the project's instructions. */
  cwd?: string;
  /** The person has it read no CLAUDE.md. */
  noClaude?: boolean;
}

/** What `env`, the one it would be started with, and its folder say about how to start it. */
export function openCodeStart(version: string | null, cwd: string | undefined, env: NodeJS.ProcessEnv = {}): OpenCodeStart {
  const on = (k: string) => /^(1|true)$/i.test(env[k] ?? "");
  const content = env.OPENCODE_CONFIG_CONTENT;
  return { version, ...(content === undefined ? {} : { content }), ...(cwd ? { cwd } : {}), ...(on("OPENCODE_DISABLE_CLAUDE_CODE") || on("OPENCODE_DISABLE_CLAUDE_CODE_PROMPT") ? { noClaude: true } : {}) };
}

/** What Manual and Plan set for it, by name: a Docker sandbox passes these in (sandbox.ts), and nothing else of this computer's. */
export const OPENCODE_VARS = ["OPENCODE_PERMISSION", "OPENCODE_CONFIG_CONTENT", "OPENCODE_CONFIG_PROJECT_DISABLE", "OPENCODE_DISABLE_PROJECT_CONFIG"] as const;

const isTwo = (version: string | null | undefined) => Number(/^(\d+)\./.exec(version ?? "")?.[1] ?? 0) >= 2;
export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The person's own OPENCODE_CONFIG_CONTENT, which may have comments and trailing commas. One that can't be read is left out. */
export function readSettings(text: string | undefined): Record<string, unknown> {
  const plain = (text ?? "").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "$1").replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, "$1");
  try {
    const v: unknown = JSON.parse(plain);
    return isRecord(v) ? v : {};
  } catch {
    return {};
  }
}

/** `from` and the folders above it, up to and with `stop`; without one, all of them. */
function upTo(from: string, stop: string | undefined): string[] {
  const dirs = [path.resolve(from)];
  while (dirs.at(-1) !== stop && path.dirname(dirs.at(-1)!) !== dirs.at(-1)) dirs.push(path.dirname(dirs.at(-1)!));
  return dirs;
}

/**
 * The project's instruction files, as OpenCode finds them by itself, nearest first. Version 1 looks up to the top of the repo, for the
 * first of the names there is any of. Version 2 takes one from each folder, and in the person's home looks all the way up to it.
 */
export function projectRules(start: OpenCodeStart | undefined): string[] {
  if (!start?.cwd) return [];
  const names = ["AGENTS.md", ...(start.noClaude ? [] : ["CLAUDE.md"])];
  const repo = upTo(start.cwd, undefined).find((d) => existsSync(path.join(d, ".git")));
  if (isTwo(start.version)) {
    const all = upTo(start.cwd, undefined);
    const home = path.resolve(homedir());
    return upTo(start.cwd, all.includes(home) ? home : repo).flatMap((d) => names.map((n) => path.join(d, n)).filter((f) => existsSync(f)).slice(0, 1));
  }
  const dirs = upTo(start.cwd, repo);
  for (const n of [...names, "CONTEXT.md"]) {
    const found = dirs.map((d) => path.join(d, n)).filter((f) => existsSync(f));
    if (found.length) return found;
  }
  return [];
}

/** The person's own settings with the project's instructions named after theirs. */
export function withRules(own: Record<string, unknown>, rules: string[]): Record<string, unknown> {
  return rules.length ? { ...own, instructions: [...listOf(own.instructions), ...rules] } : own;
}

/** Version 1's settings: its own two helpers run no command and fetch nothing. */
export function helpersRefuse(own: Record<string, unknown>): Record<string, unknown> {
  const agents = isRecord(own.agent) ? own.agent : {};
  const refuse = (name: string) => {
    const a = isRecord(agents[name]) ? agents[name] : {};
    return { ...a, permission: { ...(isRecord(a.permission) ? a.permission : {}), bash: "deny", webfetch: "deny" } };
  };
  return { ...own, agent: { ...agents, general: refuse("general"), explore: refuse("explore") } };
}

/** Version 2's settings for a mode, the person's own under them: the last rule, and the last policy, is the one that counts. */
function settings(mode: EngineMode, asks: boolean, start?: OpenCodeStart): string {
  const own = withRules(readSettings(start?.content), projectRules(start));
  const agents = isRecord(own.agents) ? own.agents : {};
  const rules = ["shell", "webfetch"].map((action) => ({ action, resource: "*", effect: "ask" }));
  const held = (name: string) => {
    const a = isRecord(agents[name]) ? agents[name] : {};
    return { ...a, permissions: [...listOf(a.permissions), ...rules] };
  };
  const never = (action: string, resource: string) => ({ action, resource, effect: "deny" });
  return JSON.stringify({
    ...own,
    permissions: [...listOf(own.permissions), ...rules],
    agents: { ...agents, build: held("build"), plan: held("plan") },
    policies: [
      ...listOf(own.policies),
      never("experimental.tool.auto", "shell:*"),
      never("experimental.tool.auto", "webfetch:*"),
      ...(mode === "plan" ? [never("tool.use", "edit:*")] : []),
      // With nobody to ask, a command is refused by the policy, and it goes on without: a "no" to its question ends the whole turn.
      ...(asks ? [] : [never("tool.use", "shell:*")]),
    ],
  });
}

/** What OpenCode is started with for a mode. In Full access nothing: it runs as the person set it up. */
export function openCodeEnv(mode: EngineMode, asks: boolean, start?: OpenCodeStart): Record<string, string> {
  if (mode === "full") return {};
  if (!isTwo(start?.version))
    return {
      OPENCODE_PERMISSION: JSON.stringify(mode === "plan" ? { edit: "deny", bash: "ask", webfetch: "ask" } : { bash: "ask", webfetch: "ask" }),
      OPENCODE_CONFIG_CONTENT: JSON.stringify(helpersRefuse(withRules(readSettings(start?.content), projectRules(start)))),
      OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    };
  // The project's files are left out by both its names: 2.6 has a new one, and still reads the old.
  return { OPENCODE_CONFIG_CONTENT: settings(mode, asks, start), OPENCODE_CONFIG_PROJECT_DISABLE: "1", OPENCODE_DISABLE_PROJECT_CONFIG: "1" };
}

/** The version the last OpenCode here said it is, for when the look-up can't tell (in a sandbox, the image's own). */
let heard: string | null = null;
export const openCodeHeard = () => heard;

/**
 * An OpenCode's answer to `initialize`, as its version. A test build has no number of its own ("0.0.0-next-…", "local"), and is known
 * for a version 2 by what only that says it can do: taken for the first 2, which can't be held.
 */
export function hearOpenCode(init: any): string | null {
  const said = typeof init?.agentInfo?.version === "string" ? init.agentInfo.version : "";
  const two = isTwo(said) || (!(parseInt(said, 10) > 0) && !!init?.agentCapabilities?._meta?.["opencode/child-session-updates"]);
  const version = two && !isTwo(said) ? "2.0.0" : said;
  if (version && init?.agentInfo?.name === "OpenCode") heard = version;
  return version || null;
}

/** Why the OpenCode that answered can't be given a turn in `mode`, started as `start` says; null when it is held as it should be. */
export function openCodeUnheld(mode: EngineMode, start: OpenCodeStart | undefined, init: unknown): string | null {
  const version = hearOpenCode(init);
  if (mode === "full") return null;
  return (
    modeRefusal("opencode", mode, version) ??
    (isTwo(version) === isTwo(start?.version) ? null : `This is OpenCode ${version ?? "of a version it doesn't say"}, and it was started as another version, which would have let commands run without asking. Nothing was run. Send it again.`)
  );
}
