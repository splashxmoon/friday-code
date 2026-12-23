import { useEffect, useRef } from "react";
import { hostApi } from "./local.js";
import type { Identity } from "./storage.js";

/** How long after the last change to what is picked the thread is made ready: a menu being gone through settles on one. */
const SETTLE_MS = 200;
/** How often one being typed for a long time is kept ready (local-api.ts READY_MS lets go of one nobody types in). */
const KEEP_MS = 60_000;

/**
 * The thread this box will start, made ready on this computer while its first message is typed: the coding tool is found, signed in and
 * started before Send, so the first word comes sooner (runner.ts ready; Arun, 2026-12-22: "maximum
 * performance and speed"). `picks`: what it will start with, null while there is nothing to make ready. Gives the id to make the thread under.
 */
export function useReadyAhead(identity: Identity, typing: boolean, text: string, picks: Record<string, unknown> | null): { take: () => string } {
  const id = useRef("");
  const last = useRef({ key: "", at: 0 });
  const live = useRef(0);
  const key = typing && picks ? JSON.stringify(picks) : "";
  const drop = () => {
    live.current++;
    last.current = { key: "", at: 0 };
    const sid = id.current;
    id.current = "";
    if (sid) void hostApi(identity, "/api/runner/ready.drop", { method: "POST", body: JSON.stringify({ sid }), keepalive: true }).catch(() => {});
  };
  useEffect(() => {
    if (!key) return void (last.current.key && drop());
    if (last.current.key === key && Date.now() - last.current.at < KEEP_MS) return;
    const t = setTimeout(() => {
      const mine = ++live.current;
      last.current = { key, at: Date.now() };
      hostApi<{ sid?: string }>(identity, "/api/runner/ready", { method: "POST", body: JSON.stringify({ ...picks, ...(id.current ? { sid: id.current } : {}) }) })
        .then((r) => {
          if (live.current === mine) id.current = r.sid ?? "";
          // Left, or sent, before the answer came.
          else if (r.sid && r.sid !== id.current) void hostApi(identity, "/api/runner/ready.drop", { method: "POST", body: JSON.stringify({ sid: r.sid }) }).catch(() => {});
        })
        .catch(() => {});
    }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [key, text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => drop(), []); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    take: () => {
      const sid = id.current;
      id.current = "";
      live.current++;
      last.current = { key: "", at: 0 };
      return sid;
    },
  };
}
