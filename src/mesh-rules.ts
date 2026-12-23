import type { EngineMode } from "./types.js";

/**
 * What an agent's calls to Friday do, and what Plan holds back, for both ways in: the `friday` MCP tools and the `friday` command
 * (docs/superpowers/specs/2026-12-22-friday-command-and-skill-design.md). One place, asked by AgentMesh.callOne, so neither way can do
 * what the other may not.
 */

/** Tools that only look: run again as often as they are asked, and nothing is written down about them (call-ledger.ts). */
const LOOKS = new Set([
  "list_agents", "check_messages", "read_notes", "list_tasks", "list_agreements", "list_sessions", "read_session", "search_sessions", "search_lessons", "list_memory", "list_skills",
  "read_artifact", "list_artifacts", "preview_screenshot", "wait_for_agent",
]);
const LOOKING: Record<string, readonly string[]> = {
  manage_threads: ["list", "check", "wait"],
  manage_automation: ["list", "runs"],
  manage_machines: ["list", "ssh_check"],
};
/** Whether a call only looks at how things stand. Anything not known to is taken to change something. */
export const looks = (name: string, args: Record<string, unknown>): boolean => LOOKS.has(name) || !!LOOKING[name]?.includes(String(args.action ?? ""));

/** Calls that wait on another agent, whose answer reaches the asker as a message once nobody waits any more. */
const WAITS = new Set(["ask_agent", "ask_session", "wait_for_agent"]);
export const waitsOnAgent = (name: string): boolean => WAITS.has(name);

/** What Plan holds back of manage_threads: whatever changes a thread that isn't its own words. Settling answers Friday's own question. */
const PLAN_HOLDS: Record<string, string> = {
  rename: "rename a thread",
  rename_branch: "rename a branch",
  hand_off: "hand work to a thread",
  stop: "stop a thread",
  close: "close a thread",
  bring_together: "bring threads together",
};

/** Why an agent in Plan may not make this call; null when it may. Proposing threads is a plan: the person presses Start. */
export function planHolds(mode: EngineMode | undefined, name: string, args: Record<string, unknown>): string | null {
  if (mode !== "plan" || name !== "manage_threads") return null;
  const what = PLAN_HOLDS[String(args.action ?? "")];
  return what ? `You're in Plan, so you can't ${what}: list, check and wait are yours. Say in your plan what you'd do, and the person takes it from there.` : null;
}
