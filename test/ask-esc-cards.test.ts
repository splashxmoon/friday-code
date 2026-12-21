// Esc on a focused permission card, in the quick start panel (AskEscOff on): it never answers there, and it is left to the panel
// (no preventDefault, no stopPropagation) so the panel collapses. Elsewhere it is still Don't. ⌘↵ answers in both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { container, propsOf, type FakeElement } from "./fake-dom.js";
import "./feed-page.js";

// After the fake page: react-dom decides whether it has a page when it loads.
const { act, createElement: h } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AskEscOff } = await import("../src/client/activity/ask-esc.js");
const { MatePermission } = await import("../src/client/activity/mate-permission.js");
const { PermissionCard } = await import("../src/client/activity/permissions.js");
const { initialState } = await import("../src/session/projection.js");

const find = (n: FakeElement, cls: string): FakeElement | null => {
  if (n.className?.split(" ").includes(cls)) return n;
  for (const c of n.childNodes as FakeElement[]) {
    const f = c.nodeType === 1 ? find(c, cls) : null;
    if (f) return f;
  }
  return null;
};

const me = { id: "u1", name: "Ada", role: "owner" };
const ev = (scope: "commands" | "turn") => ({ seq: 5, ts: Date.now(), actor: { id: "runner", name: "Runner", kind: "agent" }, lane: "main", body: { type: "engine.approval", id: "a1", scope, items: scope === "commands" ? ["rm -rf build"] : [], tool: "claude" } });
/** Just enough session for a card that waits on you, on your own computer in Manual. */
const state = (team: boolean) => {
  const s = initialState("s1");
  return {
    ...s,
    approvals: { main: { id: "a1" } },
    engines: { main: { tool: "claude", hostId: me.id, hostName: "Ada", online: true, mode: "edits", cwd: "/x" } },
    driver: { id: me.id, name: "Ada" },
    members: { [me.id]: { id: me.id, name: "Ada", role: "owner" } },
    options: { ...s.options, ...(team ? { team: true } : {}) },
  };
};

/** Draws `card` with AskEscOff set or not, presses `key` on the card's own element, and says what happened. */
async function press(card: (sent: unknown[]) => unknown, cls: string, escOff: boolean, key: { key: string; metaKey?: boolean; ctrlKey?: boolean }) {
  const el = container();
  const root = createRoot(el as never);
  const sent: unknown[] = [];
  await act(async () => root.render(h(AskEscOff.Provider, { value: escOff }, card(sent) as never)));
  const node = find(el, cls);
  assert.ok(node, `the .${cls} card is drawn`);
  let prevented = false;
  let stopped = false;
  await act(async () => {
    (propsOf(node!).onKeyDown as (e: unknown) => void)({ ...key, target: node, currentTarget: node, preventDefault: () => (prevented = true), stopPropagation: () => (stopped = true) });
    await new Promise((r) => setTimeout(r, 10));
  });
  await act(async () => root.unmount());
  return { sent, prevented, stopped };
}

const mate = (sent: unknown[]) =>
  h(MatePermission, {
    ev: ev("commands") as never,
    ctx: { state: state(true), events: [], me, identity: { id: me.id, name: me.name }, sid: "s1", notify: () => {} } as never,
    who: "Sage",
    waiting: true,
    may: true,
    hostWait: null,
    busy: false,
    answer: async (yes: boolean) => void sent.push(yes),
  });
const own = (sent: unknown[]) =>
  h(PermissionCard, {
    ev: ev("turn") as never,
    ctx: { state: state(false), events: [], me, identity: { id: me.id, name: me.name }, sid: "s1", notify: () => {}, send: async (c: unknown) => (sent.push(c), { ok: true }) } as never,
  });

test("a crew mate's focused card: Esc in the panel answers nothing and is left to the panel; elsewhere it is Deny", async () => {
  const inPanel = await press(mate, "mp", true, { key: "Escape" });
  assert.deepEqual(inPanel.sent, [], "Esc in the panel answers nothing");
  assert.equal(inPanel.prevented || inPanel.stopped, false, "and is left to the panel, so it collapses");
  const elsewhere = await press(mate, "mp", false, { key: "Escape" });
  assert.deepEqual(elsewhere.sent, [false], "elsewhere Esc is Deny");
  const yes = await press(mate, "mp", true, { key: "Enter", metaKey: true, ctrlKey: true });
  assert.deepEqual(yes.sent, [true], "⌘↵ still answers in the panel");
});

test("a session's own focused card: Esc in the panel answers nothing and is left to the panel; elsewhere it is Don't", async () => {
  const inPanel = await press(own, "apv", true, { key: "Escape" });
  assert.deepEqual(inPanel.sent, [], "Esc in the panel answers nothing");
  assert.equal(inPanel.prevented || inPanel.stopped, false, "and is left to the panel, so it collapses");
  const elsewhere = await press(own, "apv", false, { key: "Escape" });
  assert.equal(elsewhere.sent.length, 1, "elsewhere Esc is Don't");
  assert.equal((elsewhere.sent[0] as { approve?: boolean; approval?: { approve: boolean } }).approve ?? (elsewhere.sent[0] as { approval?: { approve: boolean } }).approval?.approve, false);
});
