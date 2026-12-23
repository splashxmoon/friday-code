/**
 * A file's unsaved text, kept while Friday is open: another thread, or its panel or tab closed, took it without a word (the
 * 2026-12-22 desktop pass). Closing or reloading the window asks first while there is any.
 */
const kept = new Map<string, string>();
const at = (sid: string, path: string, lane = "") => `${sid}\n${lane}\n${path}`;
const hold = (e: BeforeUnloadEvent) => (e.preventDefault(), (e.returnValue = ""));

export const draftOf = (sid: string, path: string, lane?: string) => kept.get(at(sid, path, lane));

/** A session's own, by path: the Files panel's. */
export const draftsOf = (sid: string): Record<string, string> => Object.fromEntries([...kept].flatMap(([k, v]) => (k.startsWith(at(sid, "")) ? [[k.slice(at(sid, "").length), v]] : [])));

export function keepDraft(sid: string, path: string, text: string | undefined, lane?: string): void {
  if (text === undefined) kept.delete(at(sid, path, lane));
  else kept.set(at(sid, path, lane), text);
  if (kept.size) addEventListener("beforeunload", hold);
  else removeEventListener("beforeunload", hold);
}
