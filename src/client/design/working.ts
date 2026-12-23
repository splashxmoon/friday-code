/**
 * What a coding tool is doing to a design this moment, from what it has written so far: the lines the chat says of it (AskBox.tsx)
 * and where the board marks it (Board.tsx). Only what is known: a file it opened, a frame it finished, the piece it is writing.
 */
import type { DesignAnswer } from "../../design-answer.js";
import { findNode, type DesignAsk, type DesignDoc, type DNode } from "../../design-model.js";

/** Where on the board it is at work: `on`, the frame or element being made or changed; `part`, the piece of it being written. */
export interface WorkAt {
  on: string | null;
  part: string | null;
}
export interface BoardWork extends WorkAt {
  words: string;
}

const real = (n: DNode) => n.tag !== "#text" || !!n.text?.trim();
/** The piece last begun in something still being written: the last of what it holds, all the way in, short of the words themselves. */
export function writing(root: DNode): DNode {
  let at = root;
  for (;;) {
    const next = at.children.findLast(real);
    if (!next || next.tag === "#text") return at;
    // Inside a drawing or a line of words, the whole of it is the piece.
    if (at !== root && (at.tag === "svg" || at.children.some((c) => c.tag === "#text" && c.text!.trim()))) return at;
    at = next;
  }
}
/** How many elements there are in it, words not counted: "14 layers". */
export function layersIn(root: DNode): number {
  return root.tag === "#text" ? 0 : 1 + root.children.reduce((n, c) => n + layersIn(c), 0);
}

/**
 * Where the answer is, on the design with as much of it as has come laid over (`doc`, `drawn`). An edit shows once it is whole, so
 * until then it is the element it is about.
 */
export function workAt(a: DesignAnswer, doc: DesignDoc, drawn: { frames: string[]; nodes: string[] }): WorkAt | null {
  const f = a.frames.at(-1);
  const e = a.edits.at(-1);
  if (f && (!f.whole || !e || e.whole)) {
    const id = drawn.frames.at(-1);
    const frame = id ? doc.frames.find((x) => x.id === id) : undefined;
    if (frame) return { on: frame.id, part: f.whole || !f.root ? null : ((n) => (n === frame.root ? null : n.id))(writing(frame.root)) };
  }
  if (!e) return null;
  const id = e.whole ? drawn.nodes.at(-1) : e.node;
  if (!id) return null;
  const frame = doc.frames.find((x) => x.id === id || x.root.id === id);
  if (frame) return { on: frame.id, part: null };
  return doc.frames.some((x) => findNode(x.root, id)) ? { on: id, part: null } : null;
}
/** Before it has written anything: what it was asked about, while that is still there. */
export function askedAbout(a: DesignAsk, doc: DesignDoc): WorkAt {
  if (a.node && doc.frames.some((f) => f.root.id !== a.node && findNode(f.root, a.node!))) return { on: a.node, part: null };
  return { on: doc.frames.some((f) => f.id === a.frame) ? a.frame! : null, part: null };
}

const PAST: Record<string, string> = { Reading: "Read", Searching: "Searched", Listing: "Listed", Looking: "Looked", Running: "Ran", Opening: "Opened", Fetching: "Fetched", Checking: "Checked", Using: "Used", Finding: "Found", Calling: "Called", Loading: "Loaded" };
/** A step that is over: "Reading Button.tsx" is "Read Button.tsx". One whose word isn't known stays as it was said. */
export const over = (step: string): string => step.replace(/^[A-Z][a-z]+/, (w) => PAST[w] ?? w);

/** How long, as a clock that doesn't jump about as it counts: "0:07", "12:40". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
