import { useCallback, useEffect, useState } from "react";
import type { Download } from "../../runner/hf.js";
import type { Engines, LocalMemory, LocalRow } from "../../runner/local-launch.js";
import type { Machine } from "../../runner/this-machine.js";
import { machineError } from "../GitHubConnect.js";
import { hostApi } from "../local.js";
import { ownModelsMissing } from "../ownModelStore.js";
import type { Identity } from "../storage.js";

/** The models on this computer as its runner lists them (local-launch.ts), for the tab of theirs and the Usage tab's default. */
export type LocalList = { rows: LocalRow[]; engines: Engines; memory: LocalMemory; machine?: Machine; dirs: string[]; downloads: Download[] };

export const runnerCall = <T,>(identity: Identity, method: string, body?: unknown) => hostApi<T>(identity, `/api/runner/${method}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });

/** The last list read in this window: a tab opened again shows it at once and reads behind it. */
const kept: { user: string; list: LocalList | null } = { user: "", list: null };

export function useLocalList(identity: Identity, on: boolean): { list: LocalList | null; error: string; load: (fresh?: boolean) => Promise<void> } {
  const [list, setList] = useState<LocalList | null>(() => (kept.user === identity.id ? kept.list : null));
  const [error, setError] = useState("");
  const load = useCallback(
    async (fresh = false) => {
      try {
        const got = await runnerCall<LocalList>(identity, "models.local.list", { fresh });
        kept.user = identity.id;
        kept.list = got;
        setList(got);
        ownModelsMissing(identity, got.rows.filter((r) => r.phase === "running" && r.ownId).map((r) => r.ownId!));
        setError("");
      } catch (e) {
        setError(machineError(e));
      }
    },
    [identity.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Every second and a half while something is starting, downloading or installing; every ten seconds otherwise.
  const moving = !!list && (list.rows.some((r) => r.phase === "starting") || list.downloads.some((d) => d.phase === "downloading") || list.engines.installing?.phase === "running");
  useEffect(() => {
    if (on) void load(true);
  }, [on, load]);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => document.visibilityState === "visible" && void load(), moving ? 1500 : 10_000);
    return () => clearInterval(t);
  }, [on, moving, load]);
  return { list, error, load };
}
