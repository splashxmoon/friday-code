import { randomBytes } from "node:crypto";
import type { UiCard } from "./gen-ui-model.js";
import { ENGINE_NAMES, type EngineTool, type MachineTool } from "./types.js";

/** A thread waiting on a sign-in, by its card's key: the computer, the tool, and the person's "here instead". */
export type SignInWaits = Map<string, { machine: string; tool: EngineTool | "github"; choice?: "here" }>;

/**
 * Before a linked thread starts on a computer just set up: its coding tool signed in there (Arun, 2026-12-19: "if needed it can have a
 * gen UI prompt thing for me to click to sign into"). Signed in, or a computer that doesn't say, it goes ahead. Not installed, it
 * doesn't. Signed out, a card in the chat it was asked from says so, its button running the tool's own sign-in in a shell there (or
 * this computer instead), and the thread waits, up to `limitMs`, for the tool to say it is signed in.
 */
export async function waitSignedIn(
  d: {
    toolThere: (machine: string, tool: EngineTool) => Promise<MachineTool | undefined>;
    waits: SignInWaits;
    draw: (id: string, card: UiCard) => Promise<void>;
    everyMs?: number;
    limitMs?: number;
  },
  at: { id: string; name: string },
  tool: EngineTool,
  thread: string,
): Promise<{ ok: true } | { ok: false; why: string }> {
  const t0 = await d.toolThere(at.id, tool);
  if (!t0) return { ok: true };
  if (!t0.path) return { ok: false, why: `${ENGINE_NAMES[tool]} isn't installed on ${at.name}` };
  if (t0.loggedIn !== false) return { ok: true };
  const key = randomBytes(6).toString("base64url");
  const draw = (state: "waiting" | "done" | "here") =>
    d.draw(`signin-${key}`, {
      kind: "signin",
      title: state === "done" ? `${ENGINE_NAMES[tool]} is signed in on ${at.name}` : `${at.name} is linked`,
      note: state === "waiting" ? `"${thread}" starts on ${at.name} once you sign in.` : state === "done" ? `"${thread}" starts there now.` : `"${thread}" runs on this computer instead.`,
      signin: { key, machine: at.id, name: at.name, tool, toolName: ENGINE_NAMES[tool], state, thread },
    });
  d.waits.set(key, { machine: at.id, tool });
  await draw("waiting");
  const until = Date.now() + (d.limitMs ?? 45 * 60_000);
  try {
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, d.everyMs ?? 3000));
      if (d.waits.get(key)?.choice === "here") break;
      if ((await d.toolThere(at.id, tool).catch(() => undefined))?.loggedIn === true) {
        await draw("done");
        return { ok: true };
      }
    }
    const chose = d.waits.get(key)?.choice === "here";
    await draw("here");
    return { ok: false, why: chose ? "you chose this computer instead" : `${ENGINE_NAMES[tool]} wasn't signed in on ${at.name}` };
  } finally {
    d.waits.delete(key);
  }
}

/**
 * A linked computer that couldn't clone a repo from GitHub (Arun's private repo on box-node, 2026-12-19: "Write access to repository
 * not granted"), after Friday couldn't send it the repo itself (repo-seed.ts): the same card as a coding tool's sign-in, its button
 * running GitHub's own sign-in by code there (gh, then gh auth setup-git so plain git uses it too), and the thread waits for that
 * computer's Friday to say GitHub is signed in. Then the clone is tried once more.
 */
export async function waitGithubThere(
  d: {
    /** Whether that computer can get the repo now: the clone tried again (true once it worked). Not "is GitHub signed in": an
     *  account already signed in there that can't read the repo said yes at once, and the thread came back here (Arun, 2026-12-19). */
    canRead: (machine: string) => Promise<boolean | null>;
    /** An account is signed in there already, just not one that can read the repo: the card says so. */
    signedInThere?: boolean;
    waits: SignInWaits;
    draw: (id: string, card: UiCard) => Promise<void>;
    everyMs?: number;
    limitMs?: number;
  },
  at: { id: string; name: string },
  repo: string,
  thread: string,
): Promise<{ ok: true } | { ok: false; why: string }> {
  const key = randomBytes(6).toString("base64url");
  const draw = (state: "waiting" | "done" | "here") =>
    d.draw(`signin-${key}`, {
      kind: "signin",
      title: state === "done" ? `${at.name} can get ${repo}` : `${at.name} can't get ${repo}`,
      note: state === "waiting" ? `${d.signedInThere ? `The GitHub account signed in there can't read ${repo}. Sign in with one that can` : `Sign in to GitHub there with an account that can read ${repo}`}. "${thread}" starts on ${at.name} once you do.` : state === "done" ? `"${thread}" starts there now.` : `"${thread}" runs on this computer instead.`,
      signin: { key, machine: at.id, name: at.name, tool: "github", toolName: "GitHub", state, thread },
    });
  d.waits.set(key, { machine: at.id, tool: "github" });
  await draw("waiting");
  const until = Date.now() + (d.limitMs ?? 45 * 60_000);
  try {
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, d.everyMs ?? 3000));
      if (d.waits.get(key)?.choice === "here") break;
      if ((await d.canRead(at.id).catch(() => null)) === true) {
        await draw("done");
        return { ok: true };
      }
    }
    const chose = d.waits.get(key)?.choice === "here";
    await draw("here");
    return { ok: false, why: chose ? "you chose this computer instead" : `${at.name} still couldn't get ${repo} from GitHub` };
  } finally {
    d.waits.delete(key);
  }
}

/** A clone GitHub refused for want of a login that can read the repo, not a network or disk failure. */
export const cloneNeedsSignIn = (why: string): boolean =>
  /\b(401|403)\b|not granted|authentication failed|could not read username|terminal prompts disabled|repository not found|permission denied \(publickey\)|gh auth login/i.test(why);

/** The line a linked computer's shell runs for GitHub's sign-in by code: no keypress needed, and git set to use it. A GITHUB_TOKEN or
 *  GH_TOKEN in that shell's profile made gh refuse to sign in at all ("The value of the GITHUB_TOKEN environment variable is being used",
 *  box-node, 2026-12-19), so gh runs without them: the account signed in here is the one the clone tries next (workspace.ts cloneRepo). */
export const GH_SIGNIN_LINE =
  "command -v gh >/dev/null 2>&1 || { echo \"The GitHub CLI (gh) isn't installed on this computer. Install it from https://cli.github.com, then Start over.\"; exit 1; }; yes '' | env -u GITHUB_TOKEN -u GH_TOKEN BROWSER=true gh auth login --hostname github.com --git-protocol https --web --skip-ssh-key && env -u GITHUB_TOKEN -u GH_TOKEN gh auth setup-git; exit";
