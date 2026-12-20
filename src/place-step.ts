import { ENGINE_NAMES, type EngineTool } from "./types.js";

/**
 * A linked thread being started on another of your computers, step by step (boat-pr80, 2026-12-19: "we need more better status
 * states too": the thread said "Making the worktree · 68s", its agent "Offline" and its row an empty circle while Friday was sending
 * the repo, cloning it and waiting on a sign-in there). One step at a time in the log (`place.step`), cleared once its agent attaches.
 */
export type PlaceStep = "setup" | "tool-signin" | "sending" | "cloning" | "github-signin" | "starting" | "failed";

export interface Placing {
  step: PlaceStep;
  /** The computer's id, and its name here. */
  machine: string;
  name: string;
  tool?: EngineTool;
  repo?: string;
  /** What is being sent, in bytes. */
  bytes?: number;
  /** Why it couldn't start there. */
  why?: string;
  /** When this step began. */
  at: number;
}

export type PlaceTone = "live" | "needs" | "failed";

/** Whether the person has something to do: a sign-in there. */
export const placeNeedsYou = (p: Pick<Placing, "step">): boolean => p.step === "tool-signin" || p.step === "github-signin";

const mb = (bytes: number) => (bytes >= 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** How long, in the same form as the other live lines: "12s", "2m 5s". */
export function placeSecs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** The thread's live line for the step: "Cloning edge on pr80-research · 12s". */
export function placeLine(p: Placing, now = Date.now()): { text: string; tone: PlaceTone } {
  const tool = p.tool ? ENGINE_NAMES[p.tool] : "its coding tool";
  const repo = p.repo || "the repo";
  const took = ` · ${placeSecs(now - p.at)}`;
  switch (p.step) {
    case "setup":
      return { text: `Setting up ${p.name}${took}`, tone: "live" };
    case "tool-signin":
      return { text: `Waiting for you: sign in to ${tool} on ${p.name}`, tone: "needs" };
    case "sending":
      return { text: `Sending ${repo} to ${p.name}${p.bytes ? ` · ${mb(p.bytes)}` : ""}${took}`, tone: "live" };
    case "cloning":
      return { text: `Cloning ${repo} on ${p.name}${took}`, tone: "live" };
    case "github-signin":
      return { text: `Waiting for you: sign in to GitHub on ${p.name}`, tone: "needs" };
    case "starting":
      return { text: `Starting ${tool} on ${p.name}${took}`, tone: "live" };
    case "failed":
      return { text: `Couldn't start on ${p.name}${p.why ? `: ${p.why}` : ""}`, tone: "failed" };
  }
}

/** The agent's word for the step, beside its name: "Setting up", "Waiting for you", "Couldn't start". */
export function placeWord(p: Pick<Placing, "step">): string {
  return p.step === "failed" ? "Couldn't start" : placeNeedsYou(p) ? "Waiting for you" : "Setting up";
}
