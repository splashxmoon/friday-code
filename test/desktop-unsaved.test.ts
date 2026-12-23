import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { unsavedWork } from "../src/local/desktop-unsaved.js";

// The window over unsaved work (the 2026-12-22 desktop pass): close and reload did nothing and said nothing, and quit took the work.
class Win extends EventEmitter {
  holds = true;
  closed = false;
  reloads = 0;
  webContents = Object.assign(new EventEmitter(), {
    reload: () => void (this.unload() && this.reloads++),
    executeJavaScript: async () => this.holds,
  });
  /** As Electron does: the page is asked, and what it holds is let go only by a prevented will-prevent-unload. */
  unload(): boolean {
    if (!this.holds) return true;
    let go = false;
    this.webContents.emit("will-prevent-unload", { preventDefault: () => (go = true) });
    return go;
  }
  close() {
    let stopped = false;
    this.emit("close", { preventDefault: () => (stopped = true), get defaultPrevented() { return stopped; } });
    if (!stopped && this.unload()) this.closed = true;
  }
  isDestroyed = () => this.closed;
  isMinimized = () => false;
  restore() {}
  show() {}
  focus() {}
}
const setup = (answer: number, going = false) => {
  const asked: string[] = [];
  const u = unsavedWork({ ask: async (_w, o) => (asked.push(o.message), { response: answer }), going: () => going });
  const w = new Win();
  u.watch(w as never);
  return { u, w, asked };
};
const settle = () => new Promise((r) => setTimeout(r, 5));

test("close and reload ask; Leave carries on with the one that was pressed, Keep editing stays", async () => {
  const stay = setup(0);
  stay.w.close();
  stay.w.webContents.reload();
  await settle();
  assert.deepEqual(stay.asked, ["Leave without saving?"], "asked once while the question is up");
  assert.equal(stay.w.closed, false);
  stay.w.webContents.reload();
  await settle();
  assert.equal(stay.asked.length, 2, "asked again the next time");
  assert.equal(stay.w.reloads, 0);
  const close = setup(1);
  close.w.close();
  await settle();
  assert.equal(close.w.closed, true);
  const reload = setup(1);
  reload.w.webContents.reload();
  await settle();
  assert.deepEqual([reload.w.reloads, reload.w.closed], [1, false]);
});

test("a window hidden to the tray isn't a close, and an update or a shutdown isn't held", async () => {
  const { u, asked } = setup(1);
  const w = new Win();
  w.on("close", (e: { preventDefault(): void }) => e.preventDefault());
  u.watch(w as never);
  w.close();
  w.webContents.reload();
  await settle();
  assert.deepEqual([w.closed, w.reloads, asked.length], [false, 1, 1]);
  const going = setup(0, true);
  going.w.close();
  assert.deepEqual([going.w.closed, going.asked.length], [true, 0]);
});

test("quitting asks for the windows that hold something, and stops at a no", async () => {
  const no = setup(0);
  assert.equal(await no.u.mayQuit([no.w as never]), false);
  const yes = setup(1);
  assert.equal(await yes.u.mayQuit([yes.w as never]), true);
  yes.w.holds = false;
  assert.equal(await yes.u.mayQuit([yes.w as never]), true);
  assert.equal(yes.asked.length, 1, "nothing unsaved, nothing asked");
});
