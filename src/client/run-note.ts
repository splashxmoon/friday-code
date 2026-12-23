import { useEffect, useRef } from "react";
import type { TeammateView } from "../teammates.js";
import { mateStatus, useTeamNow } from "./Teammates.js";

/**
 * "Iris is checking … now" goes once the mate's run has ended, rather than staying beside its result (crew-39); and after a while
 * in any case, for a run that never showed as working.
 */
export function useRunNote(m: TeammateView | null | undefined, note: string, clear: () => void): void {
  useTeamNow();
  const working = !!m && mateStatus(m).state === "working";
  const saw = useRef(false);
  useEffect(() => {
    if (!note) return void (saw.current = false);
    if (working) saw.current = true;
    else if (saw.current) return clear();
    const t = setTimeout(clear, 120_000);
    return () => clearTimeout(t);
  }, [note, working]); // eslint-disable-line react-hooks/exhaustive-deps
}
