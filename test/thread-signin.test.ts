import assert from "node:assert/strict";
import test from "node:test";
import type { UiCard } from "../src/gen-ui-model.js";
import { waitSignedIn, type SignInWaits } from "../src/thread-signin.js";
import type { MachineTool } from "../src/types.js";

const AT = { id: "0123456789abcdef", name: "pt-attacker" };
const claude = (loggedIn: boolean | null, path: string | null = "/usr/bin/claude"): MachineTool => ({ tool: "claude", name: "Claude Code", path, loggedIn, source: "cli" });
const rig = (answers: (MachineTool | undefined)[]) => {
  const cards: { id: string; card: UiCard }[] = [];
  const waits: SignInWaits = new Map();
  let n = 0;
  return { cards, waits, d: { toolThere: async () => answers[Math.min(n++, answers.length - 1)], waits, draw: async (id: string, card: UiCard) => void cards.push({ id, card }), everyMs: 5, limitMs: 400 } };
};

test("signed in already, or a computer that doesn't say: the thread goes ahead with no card", async () => {
  for (const a of [claude(true), claude(null), undefined]) {
    const r = rig([a]);
    assert.deepEqual(await waitSignedIn(r.d, AT, "claude", "Bug hunt"), { ok: true });
    assert.equal(r.cards.length, 0);
  }
});

test("not installed there: said, and no card to sign in with", async () => {
  const r = rig([claude(null, null)]);
  assert.deepEqual(await waitSignedIn(r.d, AT, "claude", "Bug hunt"), { ok: false, why: "Claude Code isn't installed on pt-attacker" });
  assert.equal(r.cards.length, 0);
});

test("signed out: a card waits on the person, and turns to signed in when the tool says so, the same card", async () => {
  const r = rig([claude(false), claude(false), claude(true)]);
  assert.deepEqual(await waitSignedIn(r.d, AT, "claude", "Bug hunt"), { ok: true });
  assert.deepEqual(r.cards.map((c) => c.card.signin?.state), ["waiting", "done"]);
  assert.equal(new Set(r.cards.map((c) => c.id)).size, 1, "one card, drawn again");
  assert.equal(r.cards[0]!.card.title, "pt-attacker is linked");
  assert.equal(r.cards[0]!.card.note, '"Bug hunt" starts on pt-attacker once you sign in.');
  assert.equal(r.cards[1]!.card.title, "Claude Code is signed in on pt-attacker");
  assert.equal(r.waits.size, 0, "nothing left waiting");
});

test("the person picks this computer instead, or never signs in: it runs here, saying why", async () => {
  const r = rig([claude(false)]);
  const going = waitSignedIn(r.d, AT, "claude", "Bug hunt");
  await new Promise((x) => setTimeout(x, 20));
  const key = [...r.waits.keys()][0]!;
  r.waits.get(key)!.choice = "here";
  assert.deepEqual(await going, { ok: false, why: "you chose this computer instead" });
  assert.equal(r.cards.at(-1)!.card.signin?.state, "here");

  const late = rig([claude(false)]);
  assert.deepEqual(await waitSignedIn(late.d, AT, "claude", "Bug hunt"), { ok: false, why: "Claude Code wasn't signed in on pt-attacker" });
  assert.equal(late.waits.size, 0);
});

test("the sign-in card reads the page and the device code a sign-in printed, never its local callback", async () => {
  const { signInFound } = await import("../src/client/GenUI.js");
  const out = "\x1b[1mWelcome to Codex\x1b[0m\r\nFollow these steps to sign in with ChatGPT using device code authorization:\r\n1. Open this link in your browser\r\n   \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m\r\n2. Enter this one-time code \x1b[2m(expires in 15 minutes)\x1b[0m\r\n   \x1b[94mR7QK-9XWZM\x1b[0m\r\n";
  assert.deepEqual(signInFound(out), { url: "https://auth.openai.com/codex/device", code: "R7QK-9XWZM" });
  assert.equal(signInFound("Starting local login server on http://localhost:1455.\nhttps://auth.openai.com/oauth/authorize?a=1&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455").url, "https://auth.openai.com/oauth/authorize?a=1&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455");
  assert.equal(signInFound("nothing yet").url, "");
});

test("a sign-in that wants its page's code pasted back is told apart from a device code", async () => {
  const { signInFound } = await import("../src/client/GenUI.js");
  const claude = "Browser didn't open? Use the url below to sign in:\r\n\r\nhttps://claude.ai/oauth/authorize?code=true&client_id=abc&redirect_uri=https%3A%2F%2Fconsole.anthropic.com%2Foauth%2Fcode%2Fcallback\r\n\r\nPaste code here if prompted > ";
  const f = signInFound(claude);
  assert.match(f.url, /^https:\/\/claude\.ai\/oauth\/authorize/);
  assert.equal(f.paste, true);
  const gh = "! First copy your one-time code: 4F2A-9C1B\nOpen https://github.com/login/device in your browser";
  assert.deepEqual(signInFound(gh), { url: "https://github.com/login/device", code: "4F2A-9C1B" });
});

import { cloneNeedsSignIn, GH_SIGNIN_LINE, waitGithubThere } from "../src/thread-signin.js";

test("GitHub on a linked computer: a card for GitHub, done once that computer says it is signed in, then gone from the waits", async () => {
  const cards: { id: string; card: UiCard }[] = [];
  const waits: SignInWaits = new Map();
  const said = [false, false, true];
  let n = 0;
  const r = await waitGithubThere({ canRead: async () => said[Math.min(n++, said.length - 1)]!, waits, draw: async (id, card) => void cards.push({ id, card }), everyMs: 5, limitMs: 400 }, AT, "edge", "Bug hunt");
  assert.deepEqual(r, { ok: true });
  assert.equal(cards.length, 2);
  assert.equal(cards[0]!.id, cards[1]!.id);
  assert.equal(cards[0]!.card.signin?.tool, "github");
  assert.equal(cards[0]!.card.signin?.state, "waiting");
  assert.match(cards[0]!.card.note ?? "", /can read edge/);
  assert.match(cards[1]!.card.title ?? "", /can get edge/);
  assert.equal(cards[1]!.card.signin?.state, "done");
  assert.equal(waits.size, 0);
});

test("GitHub on a linked computer: the person picks this computer, or it never signs in", async () => {
  const cards: { id: string; card: UiCard }[] = [];
  const waits: SignInWaits = new Map();
  const d = { canRead: async () => false, waits, draw: async (id: string, card: UiCard) => {
    cards.push({ id, card });
    const k = card.signin?.key;
    if (k && card.signin?.state === "waiting") waits.get(k)!.choice = "here";
  }, everyMs: 5, limitMs: 400 };
  assert.deepEqual(await waitGithubThere(d, AT, "edge", "Bug hunt"), { ok: false, why: "you chose this computer instead" });
  const never = await waitGithubThere({ canRead: async () => null, waits, draw: async () => {}, everyMs: 5, limitMs: 40 }, AT, "edge", "Bug hunt");
  assert.deepEqual(never, { ok: false, why: "pt-attacker still couldn't get edge from GitHub" });
});

test("GitHub on a linked computer: an account signed in there that can't read the repo is said, and the card waits for the repo, not a login", async () => {
  const cards: { id: string; card: UiCard }[] = [];
  let tries = 0;
  const r = await waitGithubThere({ canRead: async () => ++tries >= 3, signedInThere: true, waits: new Map(), draw: async (id, card) => void cards.push({ id, card }), everyMs: 5, limitMs: 400 }, AT, "edge", "Bug hunt");
  assert.deepEqual(r, { ok: true });
  assert.equal(tries, 3, "not done while the signed-in account still can't read it");
  assert.match(cards[0]!.card.note ?? "", /The GitHub account signed in there can't read edge\. Sign in with one that can/);
});

test("the GitHub sign-in line: gh runs without a token in the environment, and the echoed install page is never the sign-in page", async () => {
  assert.match(GH_SIGNIN_LINE, /env -u GITHUB_TOKEN -u GH_TOKEN BROWSER=true gh auth login/);
  assert.match(GH_SIGNIN_LINE, /env -u GITHUB_TOKEN -u GH_TOKEN gh auth setup-git/);
  const { signInFound } = await import("../src/client/GenUI.js");
  const echoed = `command -v gh || { echo "Install it from https://cli.github.com, then Start over."; exit 1; }; yes '' | env -u GITHUB_TOKEN gh auth login\n`;
  assert.equal(signInFound(echoed).url, "");
  assert.deepEqual(signInFound(echoed + "! First copy your one-time code: 4F2A-9C1B\nOpen this URL to continue in your web browser: https://github.com/login/device\n"), { url: "https://github.com/login/device", code: "4F2A-9C1B" });
});

test("a clone refused for want of a login is told from one that failed otherwise", () => {
  for (const why of [
    "Couldn't clone splashxmoon/edge. It couldn't reach GitHub: check the connection and try again. (remote: Write access to repository not granted. fatal: unable to access 'https://github.com/splashxmoon/edge.git/': The requested URL returned error: 403)",
    "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    "remote: Repository not found.",
    "git@github.com: Permission denied (publickey).",
  ])
    assert.equal(cloneNeedsSignIn(why), true, why);
  for (const why of ["fatal: unable to access: Could not resolve host: github.com", "No space left on device", "/home/x/Friday/edge already exists and isn't a clone of acme/edge"]) assert.equal(cloneNeedsSignIn(why), false, why);
  assert.match(GH_SIGNIN_LINE, /gh auth login .*--web/);
  assert.match(GH_SIGNIN_LINE, /gh auth setup-git/);
});
