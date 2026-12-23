// pages-5: a card's time is when its work last moved, not a tool attaching again as Friday opens.
import assert from "node:assert/strict";
import test from "node:test";
import { boardCards } from "../src/board.js";
import { project } from "../src/session/projection.js";
import type { SessionEvent } from "../src/types.js";

const ev = (seq: number, ts: number, body: unknown): SessionEvent => ({ seq, ts, actor: { id: "u1", name: "Ada", kind: "human" }, body }) as SessionEvent;

test("reattaching at launch leaves the card's time where the work ended", () => {
  const events = [
    ev(1, 1000, { type: "session.created", title: "T", ownerId: "u1", options: {} }),
    ev(2, 2000, { type: "instruction", text: "Do it", interrupt: false }),
    ev(3, 3000, { type: "run.started", causedBy: 2 }),
    ev(4, 5000, { type: "run.ended", outcome: "done" }),
    ev(5, 900_000, { type: "engine.attached", engine: { tool: "claude", hostId: "u1", hostName: "Ada", cwd: "/x", mode: "full", online: true } }),
  ];
  const cards = boardCards(project("s", events), events, "u1");
  assert.ok(cards.length > 0);
  assert.equal(cards[0]!.at, 5000);
});
