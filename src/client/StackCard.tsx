import { useEffect, useRef, useState } from "react";
import { MAIN_LANE } from "../types.js";
import type { AskLane } from "./Activity.js";
import { Icon } from "./icons.js";
import { MenuButton } from "./ui.js";
import { mergeStackPart, moveStackPart, stackCounts, type StackPlan } from "../stack-plan.js";
import "./stack-card.css";

/** What the agent is asked to do with the parts as they stand on the card: a branch for each, each based on the one before, and their pull requests. */
export function makeStackText(plan: StackPlan): string {
  const parts = plan.parts.map((p, i) => `${i + 1}. ${p.title}${p.why ? `: ${p.why}` : ""}\n   Files: ${p.files.join(", ")}`).join("\n");
  return `Make this stack of pull requests\n\nMake a branch for each part below, in this order: the first based on the main branch, each next one on the branch before it, each holding only its own files' changes. Push each branch and open its pull request against the branch before it. Leave my own branch and its files as they are.\n\n${parts}`;
}

/** The agent's proposal to split a big change as a card (Arun, 2026-11-19, wave 3: "Stacked PRs: split a big change into a stack of small PRs, each based on the last, kept rebased for you"): the parts in the order they merge, each with its files, which can be moved or merged, then Make the stack. */
export function StackCard({ plan: first }: { plan: StackPlan }) {
  const [plan, setPlan] = useState(first);
  const [open, setOpen] = useState<number | null>(null);
  const [asked, setAsked] = useState("");
  const card = useRef<HTMLDivElement>(null);
  const sig = JSON.stringify(first);
  // The same card, drawn again with a proposal that has changed: start from it.
  const was = useRef(sig);
  useEffect(() => {
    if (was.current === sig) return;
    was.current = sig;
    setPlan(first);
    setOpen(null);
    setAsked("");
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const planKey = JSON.stringify(plan);
  const move = (i: number, by: -1 | 1) => setPlan((p) => moveStackPart(p, i, by));
  const merge = (i: number, w: -1 | 1) => {
    setPlan((p) => mergeStackPart(p, i, w));
    setOpen(null);
  };
  const edited = planKey !== JSON.stringify(first);
  // To this card's own session and lane only (Activity's friday:ask-lane), as the parts stand on the card.
  const make = () => {
    setAsked("…");
    const row = card.current?.closest<HTMLElement>("[data-feed-sid]");
    const sid = row?.dataset.feedSid ?? "";
    const done = (r: { ok: boolean; error?: string }) => setAsked(r.ok ? "Asked for the stack" : r.error || "That didn't send");
    const ask: AskLane = { lane: row?.dataset.lane || MAIN_LANE, text: makeStackText(plan), reply: done, ...(sid ? { sid } : {}) };
    window.dispatchEvent(new CustomEvent("friday:ask-lane", { detail: ask }));
    if (!ask.handled) setAsked("Open the chat to send that");
  };
  const openFile = (path: string) => window.dispatchEvent(new CustomEvent("friday:open-file", { detail: { path }, cancelable: true }));
  const two = plan.parts.length >= 2;
  const sent = asked === "Asked for the stack";
  return (
    <div ref={card} className="stk-card" role="group" aria-label="Stack of pull requests">
      <div className="stk-head">
        <span className="stk-mark" aria-hidden="true"><Icon name="gitPullRequest" size={14} /></span>
        <b>Stack of pull requests</b>
        <span className="stk-counts"><i aria-hidden="true">·</i>{stackCounts(plan)}</span>
      </div>
      <p className="stk-lead">The first part is based on the main branch, each next one on the part before it.</p>
      <ol className="stk-parts" aria-label="Parts, in the order they merge">
        {plan.parts.map((p, i) => (
          <li key={`${i}:${p.title}`} className="stk-part">
            <span className="stk-n" aria-hidden="true">{i + 1}</span>
            <div className="stk-body">
              <div className="stk-title">{p.title}</div>
              {p.why && <div className="stk-why">{p.why}</div>}
              <button type="button" className="stk-files" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                {p.files.length} file{p.files.length === 1 ? "" : "s"}
                <Icon name="chevronRight" size={11} className="stk-car" />
              </button>
              {open === i && (
                <div className="stk-list" role="group" aria-label={`Files in part ${i + 1}`}>
                  {p.files.map((f) => (
                    <button key={f} type="button" className="stk-file" title={`Open ${f}`} onClick={() => openFile(f)}>{f}</button>
                  ))}
                </div>
              )}
            </div>
            {!sent && (
              <div className="stk-tools">
                <button type="button" className="stk-tool" aria-label={`Move part ${i + 1} up`} title="Earlier: closer to the main branch" disabled={i === 0} onClick={() => move(i, -1)}>
                  <Icon name="arrowUp" size={12} />
                </button>
                <button type="button" className="stk-tool" aria-label={`Move part ${i + 1} down`} title="Later" disabled={i === plan.parts.length - 1} onClick={() => move(i, 1)}>
                  <Icon name="arrowDown" size={12} />
                </button>
                <MenuButton
                  end
                  compact
                  label={`More for part ${i + 1}`}
                  className="stk-tool"
                  items={() => [
                    i > 0 && { label: "Merge into the part above", icon: "gitMerge", onSelect: () => merge(i, -1) },
                    i < plan.parts.length - 1 && { label: "Merge into the part below", icon: "gitMerge", onSelect: () => merge(i, 1) },
                  ]}
                />
              </div>
            )}
          </li>
        ))}
      </ol>
      {!two && <p className="stk-note">A stack needs two parts. Split it further, or open one pull request.</p>}
      <div className="stk-acts">
        {asked && <span className="stk-said" role="status">{asked}</span>}
        {edited && !sent && (
          <button type="button" className="stk-btn plain" onClick={() => (setPlan(first), setOpen(null))}>
            Start over
          </button>
        )}
        <button type="button" className="stk-btn on" disabled={!two || asked === "…" || sent} onClick={make} title="Ask the agent to make a branch for each part and open the pull requests">
          Make the stack
        </button>
      </div>
    </div>
  );
}
