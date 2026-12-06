/**
 * Settings › Checks & review (Arun, 2026-12-04, the Settings redesign): what happens after a run. Its own page now; these rows sat
 * at the foot of Coding tools. Checking finished work and a second agent's review (verdict.ts; Arun, 2026-12-02: "add cross agent
 * review not just codex"), then proof clips (proof-clips.ts; Arun, 2026-11-21: "i want this proof clips to be very advanced....
 * and can be toggled on or off"), each a card of rows. New check or proof settings go here as another card or row, so the page
 * stays one file to extend.
 */
import { useState } from "react";
import { Select } from "@/components/affect";
import { Switch, Choice } from "../settings-kit.js";
import { PROOF_CLIPS_DEFAULT, setProofClips, useProofClips, type ProofClips } from "../proof-clips.js";
import type { Identity } from "../storage.js";
import { ENGINE_NAMES, ENGINE_TOOLS, type EngineTool } from "../../types.js";
import { EngineMark } from "../BrandMarks.js";
import { SetRow, SetSection, Status } from "./kit.js";

/** The proof settings and a way to change them, with what failed to save. */
function useChecks(identity: Identity) {
  const p = useProofClips(identity) ?? PROOF_CLIPS_DEFAULT;
  const [err, setErr] = useState("");
  const put = (change: Partial<ProofClips>) => {
    setErr("");
    void setProofClips(identity, change).catch((e: Error) => setErr(e.message || "That didn't save."));
  };
  return { p, put, err };
}

/** Check finished work: on by default, in every coding session (verdict.ts; Arun, 2026-12-02). */
export function VerifyControl({ identity }: { identity: Identity }) {
  const { p, put } = useChecks(identity);
  return <Switch aria-label="Check finished work" checked={p.verify} onCheckedChange={(verify) => put({ verify })} />;
}

/** Who reads the change: Off, Auto (a different coding tool than the author), or always one tool, on your own sign-ins. */
export function ReviewControl({ identity }: { identity: Identity }) {
  const { p, put } = useChecks(identity);
  return (
    <Select
      className="set-select-review"
      aria-label="Second review by"
      value={p.review}
      onChange={(v) => put({ review: v as ProofClips["review"] })}
      options={[
        { value: "off", label: "Off" },
        { value: "auto", label: "Auto", description: "Another tool than the author's" },
        ...ENGINE_TOOLS.filter((t) => t !== "acp").map((t) => ({ value: t, label: ENGINE_NAMES[t], icon: <EngineMark tool={t} size={14} /> })),
      ]}
    />
  );
}

/** Web walks (spec 19; walk.ts): the check walks a changed page in a real browser, on by default. */
export function WalkControl({ identity }: { identity: Identity }) {
  const { p, put } = useChecks(identity);
  return <Switch aria-label="Walk the change in a browser" checked={p.walks} onCheckedChange={(walks) => put({ walks })} />;
}

export function RecordClipsControl({ identity }: { identity: Identity }) {
  const { p, put } = useChecks(identity);
  return <Switch aria-label="Record proof clips" checked={p.on} onCheckedChange={(on) => put({ on })} />;
}

export function ChecksSettings({ identity }: { identity: Identity }) {
  const { p, put, err } = useChecks(identity);
  return (
    <>
      <SetSection id="after-each-run" title="After each run">
        <SetRow
          label="Check finished work"
          setting="verify"
          help="After a run that changed files, Friday runs its checks and says Verified, Not proven or Failed under the reply. A failure goes back to the agent, up to 3 tries."
        >
          <Switch aria-label="Check finished work" checked={p.verify} onCheckedChange={(verify) => put({ verify })} />
        </SetRow>
        {p.verify && (
          <SetRow
            label="Second review by"
            setting="review"
            help="Another coding tool reads the change, read only, and real issues go back to the agent. It uses that tool's usage; docs-only changes are skipped. Auto picks one other than the tool that did the work."
          >
            <ReviewControl identity={identity} />
          </SetRow>
        )}
        {p.verify && (
          <SetRow
            label="Walk the change in a browser"
            setting="walks"
            help="When a run changes a page and the dev server can be found or started, Friday walks the change like a person would, records it, and fails the run if the page doesn't do what it should. One cheap model call plans it; about a minute of this computer runs it."
          >
            <WalkControl identity={identity} />
          </SetRow>
        )}
        {p.verify && p.walks && (
          <SetRow label="At a phone's width too" setting="walk-phone" help="After the laptop's width passes, the same walk at 390px.">
            <Switch aria-label="Walk at a phone's width too" checked={p.walkPhone} onCheckedChange={(walkPhone) => put({ walkPhone })} />
          </SetRow>
        )}
      </SetSection>
      <SetSection id="proof-clips" title="Proof clips" badge={<Status>IDE chats only</Status>}>
        <SetRow
          label="Record proof clips"
          setting="proof-clips"
          help="After a change to a page, a few seconds of the app: Friday goes to what changed, points it out and clicks it. Each IDE chat can have its own setting, in its menu. Coding sessions and Crew don't take proof; the preview check still takes its pictures."
        >
          <Switch aria-label="Record proof clips" checked={p.on} onCheckedChange={(on) => put({ on })} />
        </SetRow>
        {p.on && (
          <>
            {/* When (Arun, 2026-11-22: "an option where the user can either click to see the proof after the task was done…"). */}
            <SetRow
              label="When"
              setting="proof-when"
              help={
                p.auto
                  ? "After work nobody was watching, the tests it ran show in the chat and a clip is recorded, at most once every ten minutes in a session. Recording uses this computer, not your coding tools' usage."
                  : "Finished work offers Test it: press it to see the tests it ran and a clip of the page it changed. Work queued for later still comes with its clip."
              }
            >
              <Choice<"auto" | "ask">
                label="When to test"
                value={p.auto ? "auto" : "ask"}
                onChange={(v) => put({ auto: v === "auto" })}
                options={[
                  ["ask", "When I ask"],
                  ["auto", "Pre-approved"],
                ]}
              />
            </SetRow>
            <SetRow label="Before and after" setting="proof-before" help="Also records the page before the change.">
              <Switch aria-label="Before and after" checked={p.before} onCheckedChange={(before) => put({ before })} />
            </SetRow>
            <SetRow label="Add to pull requests" setting="proof-pr" help="The clip as a GIF in the description.">
              <Switch aria-label="In pull requests" checked={p.pr} onCheckedChange={(pr) => put({ pr })} />
            </SetRow>
            <SetRow label="Also at phone width" setting="proof-phone" help="A second clip at 390px.">
              <Switch aria-label="At a phone's width too" checked={p.phone} onCheckedChange={(phone) => put({ phone })} />
            </SetRow>
          </>
        )}
        {err && (
          <p role="alert" className="set-card-note set-row-sub-bad">
            {err}
          </p>
        )}
      </SetSection>
    </>
  );
}
