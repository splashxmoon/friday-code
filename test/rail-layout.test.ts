// The rail's places (rail-layout.ts): one order, each on the rail or off it (no ⋯ since 2026-11-21). What was kept is made whole (the first
// version's lists and lines read too), Sessions is always shown, and the moves the panel and the right-click make.
import assert from "node:assert/strict";
import test from "node:test";
import { hiddenOf, moveInRail, normalizeRail, placeAt, RAIL_DEFAULT, setShown, shownOf, type RailPlace } from "../src/client/rail-layout.js";

/** Places after Deep Dive that only some builds have. */
const AFTER_DIVE: RailPlace[] = [];

test("kept layouts are made whole; the first version's are read; Sessions is shown", () => {
  assert.deepEqual(normalizeRail(null), RAIL_DEFAULT);
  assert.deepEqual(normalizeRail("junk"), RAIL_DEFAULT);
  assert.deepEqual(shownOf(RAIL_DEFAULT), ["sessions", "design", "agents", "automations", "review", "board", "customize", "deepdive", ...AFTER_DIVE, "models"]);
  assert.deepEqual(hiddenOf(RAIL_DEFAULT), [], "nothing off the rail: there is no ⋯");
  // The first version: the rail's list with lines and a place since gone, then the ⋯'s.
  const old = normalizeRail({ rail: ["today", "review", "sessions", "sep", "automations"], more: ["agents", "board"] });
  assert.deepEqual(shownOf(old), ["review", "sessions", "design", "automations", "board", "customize", "deepdive", ...AFTER_DIVE, "models"], "never kept: each after the place before it by default");
  assert.ok(old.hidden.includes("agents") && !old.hidden.includes("board"), "the Agent Board, once behind the ⋯, back on the rail");
  assert.equal(old.order.length, 9 + AFTER_DIVE.length, "every place once, none unknown");
  // Sessions can't be hidden; a place never kept goes where it goes by default.
  const kept = normalizeRail({ order: ["review", "sessions"], hidden: ["sessions", "review"] });
  assert.ok(!kept.hidden.includes("sessions"));
  assert.ok(kept.hidden.includes("review"));
  assert.ok(!kept.hidden.includes("board"), "the Agent Board, not kept, on the rail as by default");
  // Kept since the ⋯ went (v 2): switched off stays off.
  assert.ok(normalizeRail({ order: ["sessions", "board"], hidden: ["board"], v: 2 }).hidden.includes("board"));
  // MCP servers, Skills and Needs you kept from before Customize: gone, and Customize where it goes, on the rail.
  const before = normalizeRail({ order: ["sessions", "agents", "needs", "automations", "review", "board", "deepdive", "mcp", "skills"], hidden: ["board", "deepdive", "mcp", "skills"] });
  assert.deepEqual(shownOf(before), ["sessions", "design", "agents", "automations", "review", "board", "customize", "deepdive", ...AFTER_DIVE, "models"]);
  assert.deepEqual(hiddenOf(before), []);
  // Security left the app (Arun, 2026-12-11): a layout kept with it drops it.
  assert.ok(!shownOf(normalizeRail({ order: ["review", "sessions", "board"], hidden: [], v: 2 })).includes("security" as never));
  // Design came later (2026-12-22): right after the threads in a rail arranged before it, and where it was put since, or off, kept.
  assert.deepEqual(shownOf(normalizeRail({ order: ["automations", "agents", "sessions", "review", "board", "customize", "deepdive"], hidden: [], v: 2 })), ["automations", "agents", "sessions", "design", "review", "board", "customize", "deepdive", "models"]);
  const put = normalizeRail({ order: ["sessions", "agents", "automations", "review", "board", "customize", "deepdive", "design"], hidden: ["design"], v: 2 });
  assert.equal(put.order.at(-1), "design");
  assert.deepEqual(hiddenOf(put), ["design"]);
});

test("moves: a step among its neighbours, a drag to another's place, shown or not", () => {
  const l = RAIL_DEFAULT;
  assert.deepEqual(shownOf(moveInRail(l, "design", -1)).slice(0, 2), ["design", "sessions"]);
  assert.equal(moveInRail(l, "sessions", -1), l, "nothing above the first");
  // A step skips what's off the rail, and what this window doesn't offer.
  const noDive = (p: string) => p !== "deepdive";
  assert.deepEqual(shownOf(moveInRail(l, shownOf(l).at(-1)!, 1)), shownOf(l), "the last on the rail stays last");
  const both = setShown(setShown(l, "board", false), "deepdive", false);
  assert.deepEqual(hiddenOf(moveInRail(both, "board", 1, noDive), noDive), ["board"], "Deep Dive not offered here: nothing to pass");
  assert.deepEqual(shownOf(placeAt(l, "review", "sessions")), ["review", "sessions", "design", "agents", "automations", "board", "customize", "deepdive", ...AFTER_DIVE, "models"]);
  assert.deepEqual(shownOf(placeAt(l, "sessions", "automations")), ["design", "agents", "automations", "sessions", "review", "board", "customize", "deepdive", ...AFTER_DIVE, "models"]);
  const off = setShown(l, "review", false);
  assert.ok(hiddenOf(off).includes("review"));
  assert.ok(shownOf(setShown(off, "review", true)).includes("review"));
  assert.equal(setShown(l, "sessions", false), l);
});
