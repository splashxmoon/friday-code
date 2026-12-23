import { useEffect, useSyncExternalStore } from "react";
import { ownModelId, ownModelParts } from "../own-model-id.js";
import type { OwnModelView } from "../runner/own-models.js";
import { hostApi } from "./local.js";
import type { Identity } from "./storage.js";

/**
 * The models this person set up on their computer (runner/own-models.ts), as the pickers offer them: each with the id a
 * session stores (`own:<their id>:<its id>`). Read from the computer once and shared, so every picker agrees, and asked
 * again when the Models page changes them.
 */

export type OwnChoice = OwnModelView & { choice: string };

/** `on`: the ones the pickers offer; one switched off on the Models page keeps its name for the sessions already on it. */
let state: { models: OwnChoice[]; on: OwnChoice[]; loaded: boolean } = { models: [], on: [], loaded: false };
let at = 0;
let user = "";
let inflight: Promise<void> | null = null;
const subs = new Set<() => void>();
const set = (next: { models: OwnChoice[]; loaded: boolean }) => {
  state = { ...next, on: next.models.filter((m) => !m.off) };
  for (const s of subs) s();
};

export function loadOwnModels(identity: Identity, force = false): Promise<void> {
  if (!identity.id) return Promise.resolve();
  if (!force && user === identity.id && Date.now() - at < 60_000) return inflight ?? Promise.resolve();
  inflight ??= hostApi<{ models: OwnModelView[] }>(identity, "/api/runner/models.own.list")
    .then(
      (r) => set({ models: r.models.map((m) => ({ ...m, choice: ownModelId(identity.id, m.id) })), loaded: true }),
      // No computer, or one on an older Friday: no own models to offer, which is an answer.
      () => set({ models: user === identity.id ? state.models : [], loaded: true }),
    )
    .finally(() => {
      at = Date.now();
      user = identity.id;
      inflight = null;
    });
  return inflight;
}

/** The list, kept current; given who is asking, it is also read from their computer. */
export function useOwnModels(identity?: Identity): OwnChoice[] {
  const s = useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state);
  useEffect(() => {
    if (!identity?.id) return;
    void loadOwnModels(identity);
    // A local model started anywhere (the Models page, an agent, Ollama) is pickable within seconds, not after "Use in a
    // session" (Arun, 2026-12-19: "be able to pick instantly after a model is started running"): asked again as soon as the window
    // comes back to the front, and every few seconds while a picker is open (useOwnModelsLive). Not on a timer otherwise: an idle
    // page stays quiet (it asked every five seconds, 12 of an idle minute's 29 requests, 2026-12-20).
    const again = () => document.visibilityState === "visible" && Date.now() - at > 4000 && void loadOwnModels(identity, true);
    addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [identity?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return s.on;
}

/** Every one of them, those switched off too: whose use was whose (the Models page). */
export function useAllOwnModels(identity?: Identity): OwnChoice[] {
  useOwnModels(identity);
  return useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state).models;
}

/** While a picker is open: the list asked again now and every few seconds, one shared request however many ask. */
export function useOwnModelsLive(identity?: Identity): void {
  useEffect(() => {
    if (!identity?.id) return;
    const again = () => document.visibilityState === "visible" && Date.now() - at > 4000 && void loadOwnModels(identity, true);
    again();
    const t = setInterval(again, 5000);
    return () => clearInterval(t);
  }, [identity?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A local model the page sees running whose own model this store doesn't have yet: asked again now. */
export function ownModelsMissing(identity: Identity, ownIds: string[]): void {
  if (ownIds.some((id) => !state.models.some((m) => m.id === id))) void loadOwnModels(identity, true);
}

/** What an own model is called: its name when it is one of yours, and plainly an own model when it is somebody else's. */
export function ownName(id: string): string {
  return state.models.find((m) => m.choice === id)?.name ?? (ownModelParts(id) ? "Their own model" : "Own model");
}
