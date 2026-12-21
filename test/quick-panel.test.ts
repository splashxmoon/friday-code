import assert from "node:assert/strict";
import test from "node:test";
import { PANEL, addTab, canAdd, closeTab, dockAfterDrag, expire, liveState, settle, onNews, openWithAction, panelBounds, shortTitle, shown, shownRoute, tabsInView, tabTitle, toggleAction, type SideTab } from "../src/quick-panel.js";

// Quick panel: the pure rules for where the panel sits, which tabs it has, and what ⌘⇧Space does.

const wa = { x: 0, y: 38, width: 1512, height: 944 };
const tab = (sid: string, over: Partial<SideTab> = {}): SideTab => ({ sid, invite: `inv-${sid}`, title: sid, state: "working", from: "box", touched: 0, ...over });
const HOUR = 3_600_000;

test("dropping the panel near a side docks it there, anywhere else it floats where it was", () => {
  assert.equal(dockAfterDrag({ x: 10, y: 200, width: 400, height: 500 }, wa, 1).edge, "left");
  assert.equal(dockAfterDrag({ x: 1100, y: 200, width: 400, height: 500 }, wa, 1).edge, "right");
  assert.deepEqual(dockAfterDrag({ x: 500, y: 200, width: 400, height: 500 }, wa, 2), { display: 2, edge: null, x: 500, y: 200, width: 400, height: 500 });
});

test("a docked panel fills the side of the work area, with its width kept between the limits", () => {
  const spot = { display: 1, edge: "right" as const, x: 0, y: 0, width: 400, height: 500 };
  assert.deepEqual(panelBounds(spot, { id: 1, workArea: wa }), { x: 1112, y: 38, width: 400, height: 944 });
  assert.deepEqual(panelBounds({ ...spot, edge: "left" }, { id: 1, workArea: wa }), { x: 0, y: 38, width: 400, height: 944 });
  assert.equal(panelBounds({ ...spot, width: 900 }, { id: 1, workArea: wa }).width, PANEL.maxW);
  assert.equal(panelBounds({ ...spot, width: 100 }, { id: 1, workArea: wa }).width, PANEL.minW);
  assert.deepEqual(panelBounds(null, { id: 1, workArea: wa }), { x: 1112, y: 38, width: 400, height: 944 });
});

test("a saved spot from a display that is gone, or a smaller one, still lands fully on screen", () => {
  const gone = { display: 2, edge: null, x: 3000, y: 100, width: 500, height: 600 };
  assert.deepEqual(panelBounds(gone, { id: 1, workArea: wa }), { x: 1112, y: 38, width: 400, height: 944 });
  const off = panelBounds({ display: 1, edge: null, x: 1400, y: 900, width: 400, height: 200 }, { id: 1, workArea: wa });
  assert.equal(off.x, 1112);
  assert.equal(off.height, PANEL.minH);
  assert.equal(off.y, 38 + 944 - PANEL.minH);
  const small = { x: 0, y: 25, width: 300, height: 250 };
  const b = panelBounds({ display: 1, edge: null, x: 100, y: 100, width: 500, height: 600 }, { id: 1, workArea: small });
  assert.ok(b.x >= small.x && b.x + b.width <= small.x + small.width);
  assert.ok(b.y >= small.y && b.y + b.height <= small.y + small.height);
});

test("a full list makes room by dropping the oldest done tab, or refuses", () => {
  const eight = Array.from({ length: 8 }, (_, i) => tab(`t${i}`, { touched: i }));
  const withDone = eight.map((t) => (t.sid === "t3" || t.sid === "t5" ? { ...t, state: "done" as const } : t));
  const r = addTab(withDone, tab("new"));
  assert.equal(r.refused, undefined);
  assert.equal(r.tabs.length, 8);
  assert.ok(!r.tabs.some((t) => t.sid === "t3"));
  assert.ok(r.tabs.some((t) => t.sid === "t5"));
  assert.equal(r.tabs[r.tabs.length - 1]!.sid, "new");
  const full = addTab(eight, tab("new"));
  assert.equal(full.refused, "full");
  assert.deepEqual(full.tabs, eight);
});

test("adding a tab that exists updates it in place", () => {
  const list = [tab("a"), tab("b")];
  const r = addTab(list, tab("a", { title: "renamed", state: "needs" }));
  assert.equal(r.tabs.length, 2);
  assert.equal(r.tabs[0]!.title, "renamed");
  assert.equal(r.tabs[0]!.state, "needs");
});

test("closed tabs do not count against the limit", () => {
  const eight = Array.from({ length: 8 }, (_, i) => tab(`t${i}`));
  const list = closeTab(eight, "t0");
  assert.equal(shown(list).length, 7);
  assert.equal(addTab(list, tab("new")).refused, undefined);
});

test("news: working never adds, needs and done do, a shown tab is updated", () => {
  assert.deepEqual(onNews([], { sid: "x", invite: "i", title: "X", state: "working" }, 5), []);
  const added = onNews([], { sid: "x", invite: "i", title: "X", state: "needs", ask: "q1", lane: "ops" }, 5);
  assert.equal(added.length, 1);
  assert.equal(added[0]!.from, "elsewhere");
  assert.equal(added[0]!.state, "needs");
  assert.equal(added[0]!.touched, 5);
  assert.equal(onNews([], { sid: "y", invite: "i", title: "Y", state: "done" }, 5)[0]!.state, "done");
  const upd = onNews([tab("a", { from: "box" })], { sid: "a", invite: "i", title: "New title", state: "done" }, 99);
  assert.equal(upd[0]!.state, "done");
  assert.equal(upd[0]!.title, "New title");
  assert.equal(upd[0]!.touched, 99);
  assert.equal(upd[0]!.from, "box");
});

test("a tab closed while waiting stays closed for the same ask and returns for a new one", () => {
  const closed = closeTab([tab("a", { state: "needs" })], "a", "ask1");
  const same = onNews(closed, { sid: "a", invite: "i", title: "a", state: "needs", ask: "ask1" }, 10);
  assert.equal(shown(same).length, 0);
  const next = onNews(closed, { sid: "a", invite: "i", title: "a", state: "needs", ask: "ask2" }, 10);
  assert.equal(shown(next).length, 1);
  assert.equal(next[0]!.state, "needs");
  assert.equal(next.length, 1);
});

test("a tab closed while done stays closed on done, and returns on a needs with an ask", () => {
  const closed = closeTab([tab("a", { state: "done" })], "a");
  assert.equal(shown(onNews(closed, { sid: "a", invite: "i", title: "a", state: "done" }, 10)).length, 0);
  assert.equal(shown(onNews(closed, { sid: "a", invite: "i", title: "a", state: "working" }, 10)).length, 0);
  assert.equal(shown(onNews(closed, { sid: "a", invite: "i", title: "a", state: "needs", ask: "q" }, 10)).length, 1);
});

test("done tabs untouched for a day close; waiting ones stay", () => {
  const now = 100 * HOUR;
  const list = [tab("old", { state: "done", touched: now - 25 * HOUR }), tab("fresh", { state: "done", touched: now - 23 * HOUR }), tab("wait", { state: "needs", touched: now - 48 * HOUR })];
  assert.deepEqual(expire(list, now).map((t) => t.sid), ["fresh", "wait"]);
  const rec = closeTab([tab("c", { touched: now - 25 * HOUR })], "c");
  assert.equal(expire(rec, now).length, 0);
});

test("the shortcut shows the box or panel, then focuses, then collapses", () => {
  assert.equal(toggleAction({ visible: false, focused: false, hasTabs: false }), "show-box");
  assert.equal(toggleAction({ visible: false, focused: false, hasTabs: true }), "show-panel");
  assert.equal(toggleAction({ visible: true, focused: false, hasTabs: true }), "focus");
  assert.equal(toggleAction({ visible: true, focused: true, hasTabs: true }), "collapse");
});

test("an empty tab title is filled from the needs-you item, then your list, then attention; A thread only when none has one", () => {
  const t = tab("s1", { title: "" });
  assert.equal(tabTitle(t, { need: "Fix the cart", recent: { title: "Old name" }, attention: "Att" }), "Fix the cart");
  assert.equal(tabTitle(t, { recent: { title: "Old name", alias: "Mine" }, attention: "Att" }), "Mine");
  assert.equal(tabTitle(t, { recent: { title: "Old name" } }), "Old name");
  assert.equal(tabTitle(t, { recent: { title: " " }, attention: "Att" }), "Att");
  assert.equal(tabTitle(t, {}), "A thread");
  assert.equal(tabTitle(tab("s2", { title: "  Own title " }), { need: "Other" }), "Own title");
});

test("a tab's title is cut to 18 characters with an ellipsis", () => {
  assert.equal(shortTitle("Fix the cart"), "Fix the cart");
  assert.equal(shortTitle("Fix the cart total rounding cents"), "Fix the cart total…");
  assert.equal(shortTitle("Fix the cart total rounding cents").length, 19);
  assert.equal(shortTitle("Add a dark mode    toggle"), "Add a dark mode…");
});

test("the tabs that fit stay in order, and the open one is always among them", () => {
  const tabs = ["a", "b", "c", "d", "e"].map((s) => tab(s));
  assert.deepEqual(tabsInView(tabs, "b", 3).shown.map((t) => t.sid), ["a", "b", "c"]);
  assert.deepEqual(tabsInView(tabs, "b", 3).more.map((t) => t.sid), ["d", "e"]);
  assert.deepEqual(tabsInView(tabs, "e", 3).shown.map((t) => t.sid), ["a", "b", "e"]);
  assert.deepEqual(tabsInView(tabs, "e", 3).more.map((t) => t.sid), ["c", "d"]);
  assert.deepEqual(tabsInView(tabs, null, 9).more, []);
  assert.deepEqual(tabsInView(tabs, "c", 0).shown.map((t) => t.sid), ["c"]);
});

test("another tab can be added unless eight are open and none is done; one already open always can", () => {
  const eight = Array.from({ length: 8 }, (_, i) => tab(`t${i}`));
  assert.equal(canAdd(eight.slice(0, 7)), true);
  assert.equal(canAdd(eight), false);
  assert.equal(canAdd(eight, "t3"), true);
  assert.equal(canAdd(eight.map((t, i) => (i === 2 ? { ...t, state: "done" as const } : t))), true);
  assert.equal(canAdd([...eight, tab("gone", { closedOn: "closed" })]), false);
});

test("a start from the corner window: Fix it shows the box whatever the window holds, a quiet one never shows the window", () => {
  for (const shape of ["box", "panel"] as const) for (const visible of [true, false]) assert.equal(openWithAction({ quiet: false, visible, shape }), "box");
  // Hidden, with tabs or without: started out of sight, the window left as it is.
  assert.equal(openWithAction({ quiet: true, visible: false, shape: "panel" }), "out-of-sight");
  assert.equal(openWithAction({ quiet: true, visible: false, shape: "box" }), "out-of-sight");
  // The panel on screen: still out of sight, its tab added; only while you type in the box is it offered in the corner window.
  assert.equal(openWithAction({ quiet: true, visible: true, shape: "panel" }), "out-of-sight");
  assert.equal(openWithAction({ quiet: true, visible: true, shape: "box" }), "corner");
});

test("what main says on a show reaches a drawn box, starts a quiet fix out of sight under the panel, and is otherwise kept for the box", () => {
  const fix = { text: "Fix the build", go: true };
  const quiet = { ...fix, quiet: true };
  assert.equal(shownRoute(fix, { listening: true, shape: "panel" }), "box");
  assert.equal(shownRoute(quiet, { listening: true, shape: "panel" }), "box");
  // No box drawn yet (the panel is, or the page is still loading): Fix it waits for the box main is having drawn.
  assert.equal(shownRoute(fix, { listening: false, shape: "panel" }), "keep");
  assert.equal(shownRoute(fix, { listening: false, shape: "box" }), "keep");
  assert.equal(shownRoute(null, { listening: false, shape: "panel" }), "keep");
  // A quiet one with the panel drawn: no box is coming, so one is drawn out of sight to start it.
  assert.equal(shownRoute(quiet, { listening: false, shape: "panel" }), "out-of-sight");
  assert.equal(shownRoute(quiet, { listening: false, shape: "box" }), "keep");
  assert.equal(shownRoute({ ...quiet, text: "" }, { listening: false, shape: "panel" }), "keep");
});

test("a tab's dot follows the live read: an answered ask works again, a reply to a done thread works, an error is red", () => {
  const none = { needs: false, working: false, failed: false };
  assert.equal(liveState("needs", { ...none, working: true }), "working", "answered, the agent carries on: working, not amber");
  assert.equal(liveState("done", { ...none, working: true }), "working", "a reply to a done thread: working, not green");
  assert.equal(liveState("done", { ...none, failed: true }), "failed", "a run that hit an error: red, not green");
  assert.equal(liveState("working", { ...none, needs: true, working: true }), "needs", "something waiting on you comes first");
  assert.equal(liveState("done", none), "done", "nothing live: the stored state");
  assert.equal(liveState("needs", none), "needs");
  assert.equal(liveState("working", { ...none, done: true }), "done", "a run too quick to be seen working: done once its agents say so");
  assert.equal(liveState("done", { ...none, working: true, done: true }), "working");
});

test("a working tab the live read finds finished is stored finished, so it expires and makes room like any done tab", () => {
  const tab = (sid: string, state: SideTab["state"], touched = 1): SideTab => ({ sid, invite: "", title: sid, state, from: "box", touched });
  const eight = Array.from({ length: 8 }, (_, i) => tab(`s${i}`, "working"));
  assert.equal(canAdd(eight), false, "eight stuck working tabs refuse a ninth start");
  const settled = settle(eight, "s3", "done", 500);
  assert.deepEqual(settled.find((t) => t.sid === "s3"), { ...eight[3], state: "done", touched: 500 }, "done, its 24 hours start now");
  assert.equal(canAdd(settled), true, "one finished: a ninth start takes its place");
  assert.equal(expire(settled, 500 + PANEL.doneTtl + 1).length, 7, "and it closes after 24 hours");
  assert.equal(settle(eight, "s3", "failed", 500).find((t) => t.sid === "s3")?.state, "failed");
  // Only a stored "working" is settled: a live read never undoes an ask or moves a finished tab.
  const others = [tab("n", "needs"), tab("d", "done"), tab("f", "failed")];
  for (const t of others) assert.equal(settle(others, t.sid, "done", 500), others, `${t.state} stays as stored`);
  assert.equal(settle(eight, "s3", "working", 500), eight, "a live working changes nothing");
  assert.equal(settle(eight, "nope", "done", 500), eight, "an unknown thread changes nothing");
});
