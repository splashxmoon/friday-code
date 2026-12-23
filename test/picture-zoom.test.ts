import assert from "node:assert/strict";
import test from "node:test";
import { mouseWheel } from "../src/client/LightboxView.js";

// Arun, 2026-12-22: "image click zoom doesnt work... with mouse". A mouse's wheel zooms the picture; a trackpad's two fingers
// still move a zoomed one about.
test("a mouse wheel zooms, a trackpad's scroll doesn't", () => {
  assert.equal(mouseWheel({ deltaX: 0, deltaY: 100, deltaMode: 0, wheelDeltaY: -120 }), true, "Chromium, a wheel notch");
  assert.equal(mouseWheel({ deltaX: 0, deltaY: 300, deltaMode: 0, wheelDeltaY: -360 }), true, "macOS, a notch sped up");
  assert.equal(mouseWheel({ deltaX: 0, deltaY: 3, deltaMode: 1 }), true, "Firefox gives lines");
  assert.equal(mouseWheel({ deltaX: 0, deltaY: 12, deltaMode: 0, wheelDeltaY: -36 }), false, "a trackpad's scroll");
  assert.equal(mouseWheel({ deltaX: 2, deltaY: 12, deltaMode: 0, wheelDeltaY: -36 }), false, "a sideways trackpad scroll");
  assert.equal(mouseWheel({ deltaX: 0, deltaY: 40, deltaMode: 0 }), false, "nothing to tell it by: left to move it");
  assert.equal(mouseWheel({ deltaX: 0, deltaY: 0, deltaMode: 0, wheelDeltaY: 0 }), false);
});
