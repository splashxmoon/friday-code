import { useSyncExternalStore } from "react";

/**
 * Back and Forward through the app's own pages, as a browser's history (Arun, 2026-12-22, in place of the Agents / IDE switch): App
 * keeps every page in the window's history (navigate's pushState), so these step through it and App's popstate shows the page.
 * Whether there is anywhere to go comes from the Navigation API, which the desktop app's Chromium has; without it (an older
 * browser) both stay pressable.
 */
interface NavLike {
  canGoBack?: boolean;
  canGoForward?: boolean;
  addEventListener?: (type: string, fn: () => void) => void;
  removeEventListener?: (type: string, fn: () => void) => void;
}
const nav = (): NavLike | undefined => (typeof window !== "undefined" ? ((window as unknown as { navigation?: NavLike }).navigation ?? undefined) : undefined);

export const goBack = (): void => history.back();
export const goForward = (): void => history.forward();

function subscribe(fn: () => void): () => void {
  const n = nav();
  n?.addEventListener?.("currententrychange", fn);
  addEventListener("popstate", fn);
  return () => {
    n?.removeEventListener?.("currententrychange", fn);
    removeEventListener("popstate", fn);
  };
}
const snapshot = (): string => {
  const n = nav();
  if (!n || n.canGoBack === undefined) return "11";
  return `${n.canGoBack ? 1 : 0}${n.canGoForward ? 1 : 0}`;
};

/** Whether Back and Forward have somewhere to go, kept current as the page changes. */
export function useNavHistory(): { canBack: boolean; canForward: boolean } {
  const s = useSyncExternalStore(subscribe, snapshot, () => "00");
  return { canBack: s[0] === "1", canForward: s[1] === "1" };
}
