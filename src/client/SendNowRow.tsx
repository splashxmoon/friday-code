import { cn } from "@/lib/utils";
import type { Send } from "./useSession.js";
import { useSendNow } from "./use-send-now.js";
import "./send-now-row.css";

/**
 * Under a person's message handed to the agent mid-step that it hasn't come to yet (steer-wait.ts): "Queued for the next step ·
 * Send now". Send now cuts the step under way short, as the box's own interrupt send does, and the agent reads it at once; the
 * row goes when it has (Arun, 2026-12-06: "can you also add a send now button under the text to send the message right now
 * instead of queuing as well"). `blocked`: why it can't be pressed now, said beside it (its tool offline, a question to answer,
 * somebody else driving). `cut`: pressed already, by anyone: it says so until the agent has it.
 */
export function SendNowRow({ send, lane, cut, blocked, mine, shortcut }: { send: Send; lane: string; cut: boolean; blocked: string | null; mine: boolean; shortcut: string }) {
  const { sending, why, press } = useSendNow(send, lane);
  const busy = sending || cut;
  const note = blocked ?? why;
  return (
    <div className={cn("delivery queued sn-row", mine && "justify-end")} data-testid="send-now-row" role="status">
      <span className="pulse-dot" /> {busy ? "Cutting this step short" : "Queued for the next step"}
      {!busy && (
        <>
          <span className="sn-sep" aria-hidden>
            ·
          </span>
          <button type="button" className="sn-btn" disabled={!!blocked} title={blocked ?? `Send it now, cutting the current step short (${shortcut} in the box)`} onClick={() => void press()}>
            Send now
          </button>
          {note && <span className="sn-why">{note}</span>}
        </>
      )}
    </div>
  );
}
