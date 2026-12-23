import { useEffect, useState } from "react";
import { MAIN_LANE } from "../types.js";
import type { Send } from "./useSession.js";

/**
 * A press of Send now, wherever it is offered: the step under way on `lane` is cut short and everything waiting goes at once
 * (engine/hub.ts). `sending` from the press itself, and `why` it couldn't, both said in the row it was pressed in, never in a pop-up.
 */
export function useSendNow(send: Send, lane: string) {
  const [sending, setSending] = useState(false);
  const [why, setWhy] = useState("");
  // The row goes when the agent has the message; one still here after a while can be pressed again.
  useEffect(() => {
    if (!sending) return;
    const t = window.setTimeout(() => setSending(false), 20_000);
    return () => window.clearTimeout(t);
  }, [sending]);
  const press = async () => {
    if (sending) return;
    setSending(true);
    setWhy("");
    const r = await send({ type: "run.interrupt", ...(lane !== MAIN_LANE ? { lane } : {}), quiet: true });
    if (r.ok) return;
    setSending(false);
    // The step ended meanwhile and the agent is reading it anyway: nothing failed, and the row goes by itself.
    if (!/isn't running|Nothing is queued/i.test(r.error ?? "")) setWhy(r.error ?? "It couldn't be sent now. It's still queued.");
  };
  return { sending, why, press };
}
