/**
 * Whether guides and rulers are shown: this person's way of working, not the design's, so it is kept here and never in the design. The
 * board, the panel and the menus all read it.
 */
import { useSyncExternalStore } from "react";

export interface BoardView {
  guides: boolean;
  /** The rulers, and the lines pulled out of them. */
  rulers: boolean;
}
const KEY = "friday.design.guides";
function read(): BoardView {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<BoardView> | null;
    return { guides: v?.guides !== false, rulers: v?.rulers === true };
  } catch {
    return { guides: true, rulers: false };
  }
}
let now: BoardView | null = null;
const heard = new Set<() => void>();
export const boardView = (): BoardView => (now ??= read());
export function setBoardView(patch: Partial<BoardView>): void {
  const was = boardView();
  const next = { ...was, ...patch };
  if (next.guides === was.guides && next.rulers === was.rulers) return;
  now = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Kept for as long as the page is open.
  }
  for (const fn of heard) fn();
}
const listen = (fn: () => void) => (heard.add(fn), () => void heard.delete(fn));
export const useBoardView = (): BoardView => useSyncExternalStore(listen, boardView);
