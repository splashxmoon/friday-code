import { useEffect, useSyncExternalStore } from "react";
import type { MythosAccess } from "../runner/mythos.js";
import { isLocal } from "./edition.js";
import { hostApi } from "./local.js";
import { registerGate, setGateOpen } from "./model-gates.js";
import type { Identity } from "./storage.js";

/**
 * Claude Mythos access as this computer last found it (runner/mythos.ts), for the pickers: the Mythos models are listed
 * only while it says yes. It is asked from the model menu: search "mythos", Check access (AgentModelPicker.tsx).
 */

let state: { access: MythosAccess | null; loaded: boolean; checking: boolean; error?: string } = { access: null, loaded: false, checking: false };
const subs = new Set<() => void>();
const set = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  setGateOpen("mythos", state.access?.state === "yes");
  for (const s of subs) s();
};

/** What is kept. `stale`: the setting is open, so a kept answer over a day old is asked again. */
export function loadMythos(identity: Identity, stale = false): Promise<void> {
  if (stale) set({ checking: true });
  return hostApi<{ access: MythosAccess | null }>(identity, `/api/runner/mythos${stale ? "?stale=1" : ""}`).then(
    (r) => set({ access: r.access, loaded: true, checking: false, error: undefined }),
    // No computer, or one on a Friday without this: not checked, never "no".
    () => set({ loaded: true, checking: false }),
  );
}

/** Ask now (Check access). */
export function checkMythos(identity: Identity): Promise<void> {
  set({ checking: true, error: undefined });
  return hostApi<{ access: MythosAccess | null }>(identity, "/api/runner/mythos.check", { method: "POST", body: "{}" }).then(
    (r) => set({ access: r.access, checking: false }),
    (e: Error) => set({ checking: false, error: e.message || "The check didn't run." }),
  );
}

// This computer's own answer: there is none to read on the hosted edition, which refused the question (403) on every page.
// Read again for a while when the computer's side isn't up yet, as Friday starts: read once, someone with access had no Mythos until
// a reload.
const read = (identity: Identity, tries = 6): Promise<void> =>
  hostApi<{ access: MythosAccess | null }>(identity, "/api/runner/mythos").then(
    (r) => void (state.checking || set({ access: r.access, loaded: true })),
    () => void (tries > 1 ? setTimeout(() => void read(identity, tries - 1), 3000) : set({ loaded: true })),
  );
registerGate("mythos", (identity) => void (isLocal() && read(identity)));

export function useMythos(identity?: Identity, stale = false) {
  const s = useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state);
  useEffect(() => {
    if (identity?.id && (stale || !state.loaded)) void loadMythos(identity, stale);
  }, [identity?.id, stale]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
