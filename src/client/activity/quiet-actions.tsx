import { useRef, useState } from "react";
import { MessageActions } from "@/components/affect/message-actions";
import { QuoteGlyph } from "@/components/agents/streaming-response";
import { Icon } from "../icons.js";
import { MenuButton, type MenuItem } from "../ui.js";

type Vote = "up" | "down" | null;

/** The kit's own thumb (message-actions.tsx), for its two rows of the menu. */
const Thumb = ({ down }: { down?: boolean }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true" style={down ? { transform: "rotate(180deg)" } : undefined}>
    <path d="M4.5 7v6.5H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h1.5Zm1 6.5h5.95a1.5 1.5 0 0 0 1.47-1.2l.86-4.3A1.5 1.5 0 0 0 12.31 6.2H9.5l.42-2.08A1.4 1.4 0 0 0 7.3 3.1L5.5 6.8v6.7Z" />
  </svg>
);

/**
 * What can be done with a coding thread's finished turn (Arun, 2026-12-22: "I don't want too much bs going on"): Copy, Rewind and a
 * "…" menu with the rest, on a line of its own that is always there and shows when the turn is pointed at or focused, so nothing moves.
 * A thumb already pressed stays in sight, and where there is no pointer to hover with the newest turn's menu does (quiet-chat.css).
 * Loaded beside the session screen, not in it (run-block.tsx): its line is kept from the start, and nothing in it shows at rest.
 */
export function QuietActions({ heading, text, onCopy, onRewind, onQuote, vote, onVote, onReason, items, newest }: {
  /** Who wrote it and when: the menu's first line, as the turn itself says neither. */
  heading: string;
  /** Its answer, to copy; none, no Copy. */
  text?: string | undefined;
  onCopy: () => void;
  onRewind?: (() => void) | undefined;
  /** The answer into the message box as a quote. Given something in its row of the feed. */
  onQuote?: ((from: HTMLElement) => void) | undefined;
  /** Your own thumb on the answer. */
  vote: Vote;
  onVote?: ((v: Vote) => void) | undefined;
  /** Why it fell short, picked under a thumbs down. */
  onReason: (why: string) => void;
  /** The rest of the menu. */
  items: () => MenuItem[];
  newest: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Bad response pressed in the menu goes on to its reasons here, under the row.
  const [why, setWhy] = useState(false);
  const press = (v: "up" | "down") => {
    const next = vote === v ? null : v;
    setWhy(next === "down");
    onVote!(next);
  };
  const menu = (): MenuItem[] => [
    { heading },
    !!onQuote && { label: "Quote", mark: <QuoteGlyph className="size-4" />, onSelect: () => row.current && onQuote(row.current) },
    !!onVote && { label: "Good response", mark: <Thumb />, checked: vote === "up", multi: true, onSelect: () => press("up") },
    !!onVote && { label: "Bad response", mark: <Thumb down />, checked: vote === "down", multi: true, onSelect: () => press("down") },
    ...items(),
  ];
  return (
    <div ref={row} className="rsp-actions rsp-quiet-acts" role="group" aria-label="Response actions" data-vote={vote ?? undefined} data-open={open ? "" : undefined} data-newest={newest ? "" : undefined}>
      {text !== undefined && (
        <MessageActions key={vote ?? "none"} text={text} actions={vote ? ["copy", "feedback"] : ["copy"]} defaultVote={vote} defaultPanel={why && vote === "down"} quiet={false} label="Copy and rate" className="rsp-mac" onCopy={onCopy} onFeedback={(kind, reason) => (reason ? onReason(reason) : onVote?.(kind))} />
      )}
      {onRewind && (
        <button type="button" className="qa-btn" aria-label="Undo this answer's changes" title="Undo this answer's changes: the files go back to before it" onClick={onRewind}>
          <Icon name="rewindTo" size={14} />
        </button>
      )}
      <MenuButton className="qa-btn qa-more" label="More" items={menu} onOpenChange={setOpen}>
        <Icon name="more" size={14} />
      </MenuButton>
    </div>
  );
}
