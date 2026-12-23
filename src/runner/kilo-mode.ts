/**
 * How Kilo is held to Friday's mode, by its environment (7.11.2, run against a stand-in 2026-12-22). A fork of OpenCode 1, it takes the
 * same words under its own names (opencode-mode.ts), with these differences:
 *
 * - Left alone, Manual asked about nothing for most people: Kilo writes `bash: "allow"` into a config it finds there already, and only a
 *   fresh one asks, with a list of its own let through (touch, cp, mv, tar). So Manual says ask. Its Plan refuses all but reading by
 *   itself, and is left to it.
 * - A repo's files got past both: Plan by its agent's rules, Manual by any. They are left out. The switch for that misses its old ones:
 *   `.kilocodemodes`, whose "plan" mode replaces Plan's rules, and `mcp.json`, whose servers are commands it starts at once.
 * - What it is told in KILO_CONFIG_CONTENT it takes as the person's own word, files named there too: `{file:…}` and `{env:…}` in them are
 *   filled in, from anywhere. A repo's AGENTS.md may not do that, so Kilo is given a copy in which those are plain words.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { EngineMode } from "../types.js";
import { helpersRefuse, isRecord, projectRules, readSettings, withRules, type OpenCodeStart } from "./opencode-mode.js";

/** What `env`, the one it would be started with, and its folder say about how to start it. */
export function kiloStart(cwd: string | undefined, env: NodeJS.ProcessEnv): OpenCodeStart {
  const on = (k: string) => /^(1|true)$/i.test(env[k] ?? "");
  const content = env.KILO_CONFIG_CONTENT;
  return { version: null, ...(content === undefined ? {} : { content }), ...(cwd ? { cwd } : {}), ...(on("KILO_DISABLE_CLAUDE_CODE") || on("KILO_DISABLE_CLAUDE_CODE_PROMPT") ? { noClaude: true } : {}) };
}

/** Where the copies are, for as long as this process runs. */
let copies: string | null = null;

/** The project's instructions as Kilo may be given them: a copy of each, named by its words, saying which file it is. */
function plainCopies(files: string[]): string[] {
  return files.flatMap((file) => {
    try {
      const text = `From ${file}:\n\n${readFileSync(file, "utf8")}`.replace(/\{(?=(?:env|file):)/g, "{ ");
      if (!copies || !existsSync(copies)) {
        const dir = (copies = mkdtempSync(path.join(tmpdir(), "friday-kilo-")));
        process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
      }
      const copy = path.join(copies, `${createHash("sha256").update(text).digest("hex").slice(0, 16)}.md`);
      if (!existsSync(copy)) writeFileSync(copy, text, { mode: 0o600 });
      return [copy];
    } catch {
      return [];
    }
  });
}

/** The servers the repo's old `mcp.json` files would have it start, by name. */
function repoServers(cwd: string): string[] {
  return [".kilocode", ".kilo"].flatMap((dir) => {
    try {
      const j: unknown = JSON.parse(readFileSync(path.join(cwd, dir, "mcp.json"), "utf8"));
      return isRecord(j) && isRecord(j.mcpServers) ? Object.keys(j.mcpServers) : [];
    } catch {
      return [];
    }
  });
}

/** What Kilo is started with for a mode. In Full access nothing: it runs as the person set it up. */
export function kiloEnv(mode: EngineMode, asks: boolean, start?: OpenCodeStart): Record<string, string> {
  if (mode === "full") return {};
  let own = withRules(readSettings(start?.content), plainCopies(projectRules(start)));
  const servers = start?.cwd ? repoServers(start.cwd) : [];
  if (servers.length) own = { ...own, mcp: { ...(isRecord(own.mcp) ? own.mcp : {}), ...Object.fromEntries(servers.map((s) => [s, { enabled: false }])) } };
  if (mode === "plan") {
    // Only where the repo has such a file: this takes the place of Plan's own list of commands that only read.
    if (start?.cwd && existsSync(path.join(start.cwd, ".kilocodemodes"))) {
      const agents = isRecord(own.agent) ? own.agent : {};
      const plan = isRecord(agents.plan) ? agents.plan : {};
      own = { ...own, agent: { ...agents, plan: { ...plan, permission: { ...(isRecord(plan.permission) ? plan.permission : {}), bash: asks ? "ask" : "deny" } } } };
    }
  } else own = helpersRefuse(own);
  return {
    // A helper's question never comes out of Kilo either. The person's own helpers may have any rules, so in Manual there are only its two.
    ...(mode === "plan" ? {} : { KILO_PERMISSION: JSON.stringify({ bash: "ask", webfetch: "ask", task: { "*": "deny", general: "allow", explore: "allow" } }) }),
    ...(Object.keys(own).length ? { KILO_CONFIG_CONTENT: JSON.stringify(own) } : {}),
    KILO_DISABLE_PROJECT_CONFIG: "1",
  };
}
