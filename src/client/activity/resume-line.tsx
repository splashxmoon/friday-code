import { ClockIcon } from "lucide-react";
import { MAIN_LANE } from "../../types.js";
import { plainError } from "../../agent-state.js";
import { limitHit } from "../../limit-reset.js";
import { agentNameFor } from "../agent-name.js";
import type { Ctx, Ev } from "./fold.js";
import { Notice } from "./notices.js";
import { clockTime } from "./run-block.js";

/**
 * "Carries on by itself at 3 PM": worded from why the turn stopped. A usage limit resets, but a server error or a killed tool is
 * tried again, and the person can do it now (crew audit J-003: a 500 read "when its usage resets").
 */
export default function ResumeLine({ ev, ctx }: { ev: Ev<"resume.scheduled">; ctx: Ctx }) {
  const b = ev.body;
  const lane = ev.lane ?? MAIN_LANE;
  const name = agentNameFor(ctx.state, lane);
  const end = ctx.events.findLast((e) => e.seq < ev.seq && (e.lane ?? MAIN_LANE) === lane && e.body.type === "run.ended");
  const err = end?.body.type === "run.ended" && end.body.outcome === "error" && !limitHit(end.body.error) ? end.body.error : "";
  return (
    <Notice ev={ev} icon={ClockIcon} tone="control">
      {err ? (
        <>
          {name} stopped: {plainError(err)}. Friday tries it again at {clockTime(b.at)}.
          {/* Retry now is the turn's own, on its card: a second one here said it twice. */}
        </>
      ) : b.auto ? (
        `${name} carries on by itself at ${clockTime(b.at)}, when its usage resets: no other agent here could take it meanwhile.`
      ) : (
        `${ev.actor.name.split(/\s+/)[0]} set ${name} to carry on at ${clockTime(b.at)}, when its usage resets.`
      )}
    </Notice>
  );
}
