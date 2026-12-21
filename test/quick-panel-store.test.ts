import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PANEL, type SideTab } from "../src/quick-panel.js";
import { loadSide, saveSide, type SideStore } from "../src/local/quick-panel-store.js";

// Quick panel store: the tabs and panel spot kept in quick-panel.json survive a restart, and a bad file never crashes.

const dir = () => mkdtempSync(path.join(tmpdir(), "qp-store-"));
const tab = (sid: string, over: Partial<SideTab> = {}): SideTab => ({ sid, invite: `inv-${sid}`, title: sid, state: "working", from: "box", touched: 1000, ...over });
const empty: SideStore = { tabs: [], active: null, pinned: true, spots: {} };

test("tabs, active, pinned and spots round trip, closed records included", () => {
  const d = dir();
  const s: SideStore = {
    tabs: [tab("a", { lane: "l", mate: "m", state: "needs" }), tab("b", { closedOn: "ask-1" })],
    active: "a",
    pinned: false,
    spots: { "1": { display: 1, edge: "right", x: 10, y: 20, width: 400, height: 500 } },
  };
  saveSide(d, s);
  assert.deepEqual(loadSide(d, 2000), s);
});

test("a missing file starts empty", () => {
  assert.deepEqual(loadSide(dir(), 0), empty);
});

test("a corrupt file starts empty", () => {
  const d = dir();
  writeFileSync(path.join(d, "quick-panel.json"), "{nope");
  assert.deepEqual(loadSide(d, 0), empty);
  writeFileSync(path.join(d, "quick-panel.json"), "null");
  assert.deepEqual(loadSide(d, 0), empty);
  writeFileSync(path.join(d, "quick-panel.json"), JSON.stringify({ tabs: "x", spots: 5 }));
  assert.deepEqual(loadSide(d, 0), empty);
});

test("a tab without a sid, or with an unknown state, is dropped", () => {
  const d = dir();
  writeFileSync(path.join(d, "quick-panel.json"), JSON.stringify({ tabs: [tab("ok"), { ...tab("x"), sid: "" }, { invite: "i", title: "t", state: "working" }, tab("bad", { state: "weird" as never }), null], active: null, pinned: true, spots: {} }));
  assert.deepEqual(loadSide(d, 2000).tabs.map((t) => t.sid), ["ok"]);
});

test("loading expires old done tabs and old closed records", () => {
  const d = dir();
  saveSide(d, { ...empty, tabs: [tab("old", { state: "done" }), tab("gone", { closedOn: "closed" }), tab("fresh", { state: "done", touched: PANEL.doneTtl }), tab("busy")] });
  assert.deepEqual(loadSide(d, PANEL.doneTtl + 2000).tabs.map((t) => t.sid), ["fresh", "busy"]);
});

test("active pointing at a dropped or closed tab becomes null", () => {
  const d = dir();
  saveSide(d, { ...empty, tabs: [tab("old", { state: "done" }), tab("c", { closedOn: "closed" })], active: "old" });
  assert.equal(loadSide(d, PANEL.doneTtl + 2000).active, null);
  saveSide(d, { ...empty, tabs: [tab("c", { closedOn: "closed" })], active: "c" });
  assert.equal(loadSide(d, 2000).active, null);
});

test("long text is capped and bad spots are dropped", () => {
  const d = dir();
  writeFileSync(
    path.join(d, "quick-panel.json"),
    JSON.stringify({
      tabs: [tab("s".repeat(200), { title: "t".repeat(500), invite: "i".repeat(5000) })],
      active: null,
      pinned: true,
      spots: { "1": { display: 1, edge: "up", x: 0, y: 0, width: 400, height: 400 }, "2": { display: 2, edge: null, x: 5, y: 6, width: 400, height: 400 }, "3": "x" },
    }),
  );
  const s = loadSide(d, 2000);
  assert.equal(s.tabs[0]!.sid.length, 80);
  assert.equal(s.tabs[0]!.title.length, 120);
  assert.equal(s.tabs[0]!.invite.length, 2000);
  assert.deepEqual(Object.keys(s.spots), ["2"]);
});
