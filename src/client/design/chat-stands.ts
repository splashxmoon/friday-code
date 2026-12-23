/**
 * How each answer stands on the board by now: it can be undone on its own, it was undone, or neither. Said by the chat and by the
 * list of versions.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { isUndone } from "./chat-past.js";
import type { DesignEditor } from "./types.js";

export type Stand = "can" | "undone" | "";
/** How long the design has to be left alone before its answers are held against it again. */
const STILL = 250;
const NONE: ReadonlyMap<string, Stand> = new Map();

/**
 * For the rows of a list that are in sight (its children with a `data-ask`), once the hand has been still: an answer is held against the
 * whole of a frame, too much to do for each at every step of a slider. `rows`: says something else when there are other rows. `soon`: something is about to
 * change it from here, so the next look doesn't wait.
 */
export function useStands(ed: DesignEditor, list: RefObject<HTMLElement | null>, view: RefObject<HTMLElement | null>, rows: string): { stands: ReadonlyMap<string, Stand>; soon: () => void } {
  const now = useRef(ed);
  now.current = ed;
  const [stands, setStands] = useState(NONE);
  const inView = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pressed = useRef(false);
  const look = useCallback((ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const ed = now.current;
      const ids = ed.asks.flatMap((a) => (inView.current.has(a.id) && a.status !== "working" ? [a.id] : []));
      ed.learnAsks(ids);
      const all = ids.map((id): [string, Stand] => [id, isUndone(ed.doc, ed.changes.get(id)) ? "undone" : ed.canUndoAsk(id) ? "can" : ""]);
      setStands((was) => (all.every(([id, x]) => (was.get(id) ?? "") === x) ? was : new Map([...was, ...all])));
    }, ms);
  }, []);
  useEffect(() => {
    look(pressed.current ? 0 : STILL);
    pressed.current = false;
  }, [ed.doc, look]);
  // An answer that just came, or what an older one changed: there is nothing to wait for.
  useEffect(() => look(0), [ed.changes, look]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!list.current) return;
    const io = new IntersectionObserver(
      (seen) => {
        for (const x of seen) {
          const id = (x.target as HTMLElement).dataset.ask;
          if (id) x.isIntersecting ? inView.current.add(id) : inView.current.delete(id);
        }
        if (seen.some((x) => x.isIntersecting)) look(0);
      },
      { root: view.current, rootMargin: "200px 0px" },
    );
    for (const row of list.current.children) io.observe(row);
    return () => io.disconnect();
  }, [rows, look, list, view]);
  return { stands, soon: useCallback(() => void (pressed.current = true), []) };
}
