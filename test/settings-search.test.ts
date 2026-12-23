// Settings v2 (Arun, 2026-12-09, HQ design/settings-v2.html: "Go for it"): short pages in four groups, the search that finds
// single settings (settings/registry.tsx, from the 12-04 redesign), and every old section name landing on the page that holds it now.
import assert from "node:assert/strict";
import test from "node:test";

const ids = async (q: string) => {
  const { MODELS_PAGE, SECTIONS } = await import("../src/client/settings-sections.js");
  const { settingsMatching } = await import("../src/client/settings/registry.js");
  return settingsMatching(q, [...SECTIONS, MODELS_PAGE]).map((s) => s.id);
};

test("short pages in four groups, About set apart; Usage is not one of them", async () => {
  const { SECTIONS, GROUPS } = await import("../src/client/settings-sections.js");
  const mine = SECTIONS.filter((s) => s.group !== "Workspace").map((s) => s.label);
  assert.deepEqual(mine.filter((l) => l !== "Profile"), ["Appearance", "Notifications", "Voice", "Keyboard", "Coding tools", "Beside you", "Checks & review", "Memory", "Permissions & safety", "Git & GitHub", "Apps", "Devices", "Storage & data", "About"]);
  assert.deepEqual(GROUPS, ["You", "Agents", "Connect", "This computer", "Workspace", "About"]);
  assert.equal(SECTIONS.at(-1)!.id, "about");
  assert.ok(!SECTIONS.some((s) => /usage/i.test(s.label)), "Usage is a link from Storage & data");
  assert.ok(!SECTIONS.some((s) => s.id === "models"), "Models is a page of its own, off the rail (2026-12-22)");
  // A group's pages sit together, in the order the groups are listed.
  const order = SECTIONS.map((s) => GROUPS.indexOf(s.group));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("search finds single settings by their own words, and their page's", async () => {
  const sound = await ids("sound");
  assert.deepEqual(sound.slice(0, 2).sort(), ["chime", "done-sound"], "both sounds");
  assert.deepEqual(await ids("dark mode"), ["theme"]);
  assert.ok((await ids("accent")).includes("accent"));
  assert.deepEqual(await ids("reduce motion"), ["reduce-motion"]);
  assert.ok((await ids("keep awake")).includes("keep-awake"));
  assert.equal((await ids("GitHub"))[0], "github");
  assert.ok((await ids("export")).includes("backup"));
  assert.ok((await ids("api key")).includes("own-models"));
  assert.ok((await ids("budget")).includes("usage-limits"));
  assert.ok((await ids("mouse")).includes("computer-use"));
  assert.deepEqual(await ids("zzqx"), []);
  assert.deepEqual(await ids("  "), []);
  // Mods are gone from every edition (Arun, 2026-11-20).
  assert.deepEqual(await ids("mods"), []);
  // This computer's settings aren't found where there is no computer of yours: the hosted edition's search runs without it.
  // The open-source edition is the local one: its search has them (the test's page starts as the hosted edition).
  (await import("../src/client/edition.js")).setEdition("local");
  assert.ok((await ids("ssh")).includes("other-computers"));
  assert.ok((await ids("proof")).includes("proof-clips"));
  assert.ok((await ids("wallpaper")).includes("backdrop"));
  assert.ok((await ids("co-author")).includes("coauthor"));
  assert.ok((await ids("protected")).includes("protected-paths"));
});

test("every setting in the search has a page that exists, and an id of its own on it", async () => {
  const { SECTIONS } = await import("../src/client/settings-sections.js");
  const { SETTINGS } = await import("../src/client/settings/registry.js");
  const { modelsTabOf } = await import("../src/client/models/tabs.js");
  // Those on the Models page each name the tab they open.
  for (const s of SETTINGS) assert.ok(s.page === "models" ? modelsTabOf(s.id) : SECTIONS.some((p) => p.id === s.page), `${s.id} on ${s.page}`);
  const seen = new Map<string, string>();
  for (const s of SETTINGS) {
    // The hosted and the open-source privacy rows share one id, each only in its own edition.
    if (seen.has(s.id) && s.id !== "share-usage") assert.fail(`${s.id} twice`);
    seen.set(s.id, s.page);
  }
});

test("old links land on the page that holds them now", async () => {
  const { settingsSection, ANCHORS } = await import("../src/client/settings-sections.js");
  const to: Record<string, string> = {
    general: "appearance",
    appearance: "appearance",
    backdrop: "appearance",
    notifications: "notifications",
    voice: "voice",
    shortcuts: "keyboard",
    "coding-tools": "tools",
    tools: "tools",
    memory: "memory",
    agents: "safety",
    permissions: "safety",
    computer: "devices",
    machine: "devices",
    phone: "devices",
    "other-computers": "devices",
    computers: "devices",
    hosts: "devices",
    chrome: "connections",
    github: "git",
    channels: "connections",
    privacy: "data",
    analytics: "data",
    storage: "data",
    data: "data",
    updates: "about",
    about: "about",
    help: "about",
    feedback: "about",
  };
  for (const [old, page] of Object.entries(to)) assert.equal(settingsSection(old), page, old);
  for (const old of Object.keys(ANCHORS)) assert.ok(settingsSection(old) !== "", old);
  // An unknown name opens the first page.
  assert.equal(settingsSection("nonsense"), "appearance");
});
