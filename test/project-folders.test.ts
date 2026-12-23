// Project folders as the sidebar's cards read them: two repos called "web" in different folders are two cards, their names then
// saying which folder each is in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assignHues, keyFolder, ownFolder, parentWord, repoGroupsOf, repoKeyer, sameNameWord, tileHues } from "../src/client/project-folders.js";
import type { RecentSession } from "../src/client/storage.js";

let t = 0;
const row = (sid: string, name: string, path?: string, extra: Partial<RecentSession> = {}): RecentSession => ({ sid, title: sid, invite: "i", role: "owner", openedAt: ++t, repos: [{ name, live: false, ...(path ? { path } : {}) }], ...extra });

test("repo cards: one folder by a name keeps the name as its key; two folders by one name are two cards", () => {
  const one = [row("a", "shop", "/code/shop"), row("b", "shop", "/code/shop"), row("c", "shop", "/Users/a/.friday/worktrees/shop-1a2b3c4d")];
  const g1 = repoGroupsOf(one);
  assert.deepEqual(g1.map((g) => [g.key, g.chats.map((c) => c.sid)]), [["shop", ["a", "b", "c"]]]);
  assert.equal(g1[0]!.folder, "/code/shop");

  const two = [row("w1", "web", "/code/acme/web"), row("w2", "web", "/code/acme/web"), row("w3", "web", "/code/side-project/web"), row("w4", "web", "/Users/a/.friday/worktrees/web-1a2b3c4d"), row("w5", "web")];
  const g2 = repoGroupsOf(two);
  // The busiest folder keeps the name (its place and fold kept); the other gets its own card; copies and folderless go with the busiest.
  assert.deepEqual(
    g2.map((g) => [g.key, g.name, g.folder, g.chats.map((c) => c.sid)]),
    [
      ["web", "web", "/code/acme/web", ["w1", "w2", "w4", "w5"]],
      ["web@@/code/side-project/web", "web", "/code/side-project/web", ["w3"]],
    ],
  );
  // The key comes from every thread, so a card filed from a subset (Needs you away) keeps the same key.
  const keyOf = repoKeyer(two);
  assert.equal(keyOf(two[2]!.repos![0]!), "web@@/code/side-project/web");
  assert.deepEqual(repoGroupsOf([two[2]!], keyOf).map((g) => g.key), ["web@@/code/side-project/web"]);
});

test("same name, the parent folder said faint, only then", () => {
  assert.equal(parentWord("/code/acme/web/"), "acme");
  const word = sameNameWord([
    { name: "web", folder: "/code/acme/web" },
    { name: "Web", folder: "/code/side-project/web" },
    { name: "todo-app", folder: "/code/todo-app" },
    { name: "Notes site" },
  ]);
  assert.equal(word({ name: "web", folder: "/code/acme/web" }), "acme");
  assert.equal(word({ name: "web", folder: "/code/side-project/web" }), "side-project");
  assert.equal(word({ name: "todo-app", folder: "/code/todo-app" }), "");
  assert.equal(word({ name: "Notes site" }), "");
  // One project shown twice (its folder the same) is not two.
  assert.equal(sameNameWord([{ name: "web", folder: "/a/web" }, { name: "web", folder: "/a/web/" }])({ name: "web", folder: "/a/web" }), "");
});

test("ownFolder: a folder Friday made is a project's own folder; Friday's copies and crew homes never", () => {
  assert.equal(ownFolder([row("m", "notes-site", "/Users/a/Friday/Projects/notes-site", {})]), "/Users/a/Friday/Projects/notes-site");
  assert.equal(ownFolder([row("c", "web", "/Users/a/.friday/worktrees/web-1"), row("d", "web", "/Users/a/Friday/teammates/Ivy")]), undefined);
  assert.equal(ownFolder([row("c", "web", "/Users/a/.friday/worktrees/web-1"), row("e", "web", "/code/web")]), "/code/web");
});

test("tiles: two projects with one letter never share a colour, the same one whatever their order; the rest keep their own", () => {
  const names = ["harbor", "harbor-api", "harbor-ios", "hello", "hub", "fieldnotes", "website"];
  const moved = tileHues(names);
  assert.ok(moved.size > 0, "some two of them share a letter and a hue by name");
  assert.ok(!moved.has("fieldnotes") && !moved.has("website") && !moved.has("harbor"), "only the later of a pair moves");
  assert.deepEqual([...tileHues([...names].reverse())].sort(), [...moved].sort());
  assert.equal(tileHues(["harbor", "harbor"]).size, 0, "one project twice is one project");
  // More of one letter than there are colours: the last ones share, and nothing goes round for ever.
  assert.ok(tileHues(Array.from({ length: 9 }, (_, i) => `h${i}`)).size < 9);
});

test("tiles: a project keeps the colour it was given when another arrives or goes, and a second one by its name has its own", () => {
  const alone = assignHues(["harbor-api"]);
  const both = assignHues(["harbor", "harbor-api"], alone);
  assert.equal(both.get("harborapi"), alone.get("harborapi"), "harbor-api keeps its colour when harbor arrives");
  assert.notEqual(both.get("harbor"), both.get("harborapi"), "and harbor, the newcomer, takes another");
  assert.equal(assignHues(["harbor-api"], both).get("harborapi"), alone.get("harborapi"), "and keeps it when harbor goes");
  // Two "web"s: the second card's key names its folder, and its tile is keyed on it.
  const key = repoKeyer([{ repos: [{ name: "web", path: "/code/acme/web" }] }, { repos: [{ name: "web", path: "/code/acme/web" }] }, { repos: [{ name: "web", path: "/code/globex/web" }] }] as never)({ name: "web", path: "/code/globex/web" } as never);
  assert.equal(keyFolder(key), "/code/globex/web");
  assert.equal(keyFolder("web"), undefined);
  const webs = assignHues(["web", { name: "web", folder: keyFolder(key) }]);
  assert.equal(webs.size, 2);
  assert.notEqual(webs.get("web"), webs.get("web@/code/globex/web"), "two webs, two colours");
  // The other web becomes the busier: the name alone is now its card's, and each keeps the colour it had, remembered by its folder.
  const kept = new Map([["web@/code/acme/web", 0], ["web@/code/globex/web", 3]]);
  const swapped = assignHues([{ name: "web", at: "/code/globex/web" }, { name: "web", folder: "/code/acme/web", at: "/code/acme/web" }], kept);
  assert.deepEqual([swapped.get("web"), swapped.get("web@/code/acme/web")], [3, 0]);
});
