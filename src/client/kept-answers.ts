import { useState } from "react";

/**
 * Answers picked or typed in a question card, kept per ask while Friday runs, so looking at another thread and back finds them
 * still there (the app pass, thread-4). In memory only: a quit forgets them. Cleared when the answer goes.
 */
const kept = new Map<string, unknown>();
const MAX = 60;

export function keepAnswer(key: string, value: unknown): void {
  kept.delete(key);
  kept.set(key, value);
  while (kept.size > MAX) kept.delete(kept.keys().next().value!);
}
export function keptAnswer<T>(key: string): T | undefined {
  return kept.get(key) as T | undefined;
}
/** Everything kept under this ask (its picks, its words). */
export function forgetAnswers(prefix: string): void {
  for (const k of [...kept.keys()]) if (k.startsWith(prefix)) kept.delete(k);
}

/** useState, kept under `key` when one is given. */
export function useKept<T>(key: string | undefined, init: () => T): [T, (next: T | ((x: T) => T)) => void] {
  const [v, setV] = useState<T>(() => (key && kept.has(key) ? (kept.get(key) as T) : init()));
  const set = (next: T | ((x: T) => T)) =>
    setV((x) => {
      const n = typeof next === "function" ? (next as (x: T) => T)(x) : next;
      if (key) keepAnswer(key, n);
      return n;
    });
  return [v, set];
}
