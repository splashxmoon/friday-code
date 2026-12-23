// tough-6: a thread tab keeps its place when a send moves its openedAt.
import assert from "node:assert/strict";
import test from "node:test";

test("a tab's place is where it was first seen", async () => {
  const { tabPlace } = await import("../src/client/threads.js");
  assert.equal(tabPlace("t-a", 100), 100);
  assert.equal(tabPlace("t-b", 200), 200);
  // t-a sent a message: its openedAt is now the newest, its place is not.
  assert.equal(tabPlace("t-a", 900), 100);
  const order = [{ sid: "t-a", openedAt: 900 }, { sid: "t-b", openedAt: 200 }].sort((x, y) => tabPlace(x.sid, x.openedAt) - tabPlace(y.sid, y.openedAt));
  assert.deepEqual(order.map((x) => x.sid), ["t-a", "t-b"]);
});
