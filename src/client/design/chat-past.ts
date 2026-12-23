/** What the chat works out about its answers and about what it is asked: whether one was undone, and how what is selected looks. */
import type { DesignAsk, DesignChange, DesignDoc, DesignSelection } from "../../design-model.js";
import type { DesignEditor } from "./types.js";
import { carry, drawnOnly, takeBack } from "./use-design.js";

/**
 * Nothing of an answer is on the board, and all of it could go back: it was undone, by its own Undo, by undo or by going back to a
 * version. An answer worked on since is neither this nor undoable.
 */
const wasUndone = (doc: DesignDoc, c: DesignChange): boolean => ((x) => !!takeBack(doc, { from: x.to, to: x.from }))(drawnOnly(doc, c));
/** Worked out again only when something the answer changed is another object by now: a long chat costs an edit nothing. */
const known = new WeakMap<DesignChange, { on: unknown[]; undone: boolean }>();
export function isUndone(doc: DesignDoc, c: DesignChange | undefined): boolean {
  if (!c) return false;
  const its = new Set([...c.from.frames, ...c.to.frames].map((f) => f.id));
  const on: unknown[] = [doc.name, doc.folder, doc.tokens, doc.notes, ...doc.frames.filter((f) => its.has(f.id))];
  const had = known.get(c);
  if (had && had.on.length === on.length && on.every((x, i) => x === had.on[i])) return had.undone;
  const undone = wasUndone(doc, c);
  known.set(c, { on, undone });
  return undone;
}
/** Puts an answer that was undone on the board again: one step, as undoing it was. */
export function putBack(ed: DesignEditor, a: DesignAsk): void {
  const c = ed.changes.get(a.id);
  if (c) ed.edit("an answer put back", (d) => (isUndone(d, c) ? ((x) => carry(d, x.from, x.to))(d.name === c.from.name ? c : drawnOnly(d, c)) : d));
}

/** The longest side of the picture a tool is shown of what is selected: enough to read 12px words, at about a thousand tokens. */
const LOOK_SIDE = 1100;
/** What is asked about as the board draws it, or nothing when there is nothing drawn. It is never a reason not to ask. */
export async function lookOf(ed: DesignEditor, about: DesignSelection): Promise<string | undefined> {
  const { board, doc } = ed;
  const frame = doc.frames.find((f) => f.id === about.frame);
  if (!board || !frame || !frame.root.children.length) return undefined;
  const node = about.nodes[0];
  const [at] = await board.measure([node ?? frame.root.id]);
  if (!at?.w || !at.h) return undefined;
  return board.shot(frame.id, node, { scale: Math.max(0.1, Math.min(2, LOOK_SIDE / Math.max(at.w, at.h))), type: "webp" }).catch(() => board.shot(frame.id, node, { scale: Math.max(0.1, Math.min(1, LOOK_SIDE / Math.max(at.w, at.h))) }));
}
