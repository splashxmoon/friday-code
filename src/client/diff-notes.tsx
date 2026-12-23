// Notes on the diff for the agent (the approved mock, Arun 2026-12-11): the card under a line (ThreadView) and the box for writing
// one (NoteDraft). Loaded with the first note, not with the session screen (Activity.tsx; client-bundle.test.ts's budget).
import { useState } from "react";
import { Badge as KitBadge } from "@/components/affect/badge";
import { Button as KitButton } from "@/components/affect/button";
import { TextArea as KitTextArea } from "@/components/affect/text-area";
import { cn } from "@/lib/utils";
import type { Thread } from "../session/projection.js";
import { MAIN_LANE } from "../types.js";
import { isLocal } from "./edition.js";
import { Icon } from "./icons.js";
import type { Send } from "./useSession.js";
import "./diff-notes.css";

/**
 * One remark and the conversation under it, as a card under its line (the approved mock, Arun 2026-12-11): who and which line, the
 * words, and Send to the agent, Edit (your own, until it is with the agent) and Resolve. Sent, it says the agent is on it; it closes
 * when the change lands. The thread belongs to the session, so everybody sees the same one.
 */
export function ThreadView({ thread, me, send, agent = "the agent", canSend = false, lane }: { thread: Thread; me: string; send?: Send; agent?: string; canSend?: boolean; lane?: string }) {
  const [box, setBox] = useState<"" | "reply" | "edit">("");
  /** A refusal from the server, shown here, never dropped. */
  const [failed, setFailed] = useState("");
  const mine = thread.by.id === me;
  const run = async (cmd: Record<string, unknown>) => {
    if (!send) return false;
    const r = await send(cmd);
    setFailed(r.ok ? "" : r.error || "That did not go through.");
    return r.ok;
  };
  const who = (id: string, name: string) => (id === me ? "You" : name);
  const where = thread.endLine && thread.endLine > thread.line ? `on lines ${thread.line}–${thread.endLine}` : `on line ${thread.line}`;
  const sendIt = () => void run({ type: "thread.send", id: thread.id, ...(lane && lane !== MAIN_LANE ? { lane } : {}) });

  if (box === "edit")
    return (
      <NoteDraft
        initial={thread.text}
        where={where}
        save="Save"
        onCancel={() => setBox("")}
        onSave={(text) => void run({ type: "thread.edit", id: thread.id, text: text.trim() }).then((ok) => ok && setBox(""))}
      />
    );
  return (
    <div className={cn("dnote", thread.resolved && "is-resolved")} data-testid="dnote">
      <div className="dnote-who">
        <span>
          <b>{who(thread.by.id, thread.by.name)}</b> {where}
        </span>
        {thread.resolved && (
          <KitBadge size="sm" icon={<Icon name="check" size={11} />}>
            {thread.auto ? "Closed by the change" : "Resolved"}
          </KitBadge>
        )}
        {!thread.resolved && thread.sent && (
          <KitBadge size="sm" tone="info" dot live>
            {agent === "the agent" ? "The agent is on it" : `${agent} is on it`}
          </KitBadge>
        )}
        {!thread.resolved && !thread.sent && thread.ask && <KitBadge size="sm">Question for {agent}</KitBadge>}
      </div>
      <p className="dnote-text">{thread.text}</p>
      {thread.replies.map((r) => (
        <div key={r.seq} className="dnote-reply">
          <div className="dnote-who">
            <b>{who(r.by.id, r.by.name)}</b>
          </div>
          <p className="dnote-text">{r.text}</p>
        </div>
      ))}
      {failed && <p className="diff-thread-failed">{failed}</p>}
      {send && !thread.resolved && box === "reply" && (
        <NoteDraft initial="" where="" save="Reply" onCancel={() => setBox("")} onSave={(text) => (setBox(""), void run({ type: "thread.reply", id: thread.id, text: text.trim() }))} />
      )}
      {send && !thread.resolved && box === "" && (
        <div className="dnote-acts">
          {canSend && !thread.sent && (
            <KitButton size="sm" variant="ghost" icon={<Icon name="send" size={13} />} onClick={sendIt} title={`Give this to ${agent} as a task. It closes when the change lands.`}>
              {thread.ask ? `Pass to ${agent}` : `Send to ${agent}`}
            </KitButton>
          )}
          {mine && !thread.sent && (
            <KitButton size="sm" variant="ghost" onClick={() => setBox("edit")}>
              Edit
            </KitButton>
          )}
          {/* On a shared session others answer under it; on your own there is nobody to reply to. */}
          {!isLocal() && (
            <KitButton size="sm" variant="ghost" onClick={() => setBox("reply")}>
              Reply
            </KitButton>
          )}
          <span className="dnote-sp" />
          <KitButton size="sm" variant="ghost" icon={<Icon name="check" size={13} />} onClick={() => void run({ type: "thread.resolve", id: thread.id })}>
            Resolve
          </KitButton>
        </div>
      )}
      {send && thread.resolved && (
        <div className="dnote-acts">
          <KitButton size="sm" variant="ghost" onClick={() => void run({ type: "thread.reopen", id: thread.id })}>
            Reopen
          </KitButton>
        </div>
      )}
    </div>
  );
}

/**
 * Writing a note on the diff (the approved mock, Arun 2026-12-11): who and which line, the box, then Cancel, Add note (kept, sent
 * later with the others) and Send (to the agent now). ⌘↵ sends when there is an agent to send to, else adds. Edit and Reply use it
 * with one button.
 */
export function NoteDraft({ initial, where, agent, save, onSave, onCancel, onText }: { initial: string; where: string; agent?: string; save?: string; onSave: (text: string, now: boolean) => void; onCancel: () => void; /** Each change, for a note stretched to a range to keep what was typed. */ onText?: (text: string) => void }) {
  const [text, setText] = useState(initial);
  const ok = !!text.trim();
  const sends = !!agent && !save;
  return (
    <div className="dnote is-draft" data-testid="dnote-draft">
      {where && (
        <div className="dnote-who">
          <span>
            <b>You</b> {where}
          </span>
        </div>
      )}
      <KitTextArea
        autoFocus
        minRows={2}
        value={text}
        aria-label={save === "Reply" ? "Reply" : "Note"}
        placeholder={save === "Reply" ? "Reply" : "What should change here?"}
        onChange={(e) => {
          setText(e.target.value);
          onText?.(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ok) (e.preventDefault(), onSave(text, sends));
          if (e.key === "Escape") onCancel();
        }}
      />
      <div className="dnote-acts">
        <span className="dnote-hint">{sends ? "⌘↵ sends" : ""}</span>
        <span className="dnote-sp" />
        <KitButton size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </KitButton>
        <KitButton size="sm" variant={sends ? "secondary" : "primary"} disabled={!ok} onClick={() => onSave(text, false)} data-testid="dnote-add">
          {save ?? "Add note"}
        </KitButton>
        {sends && (
          <KitButton size="sm" variant="primary" icon={<Icon name="send" size={13} />} disabled={!ok} onClick={() => onSave(text, true)} data-testid="dnote-send">
            Send
          </KitButton>
        )}
      </div>
    </div>
  );
}

/** Notes kept for later, sent together as one message, above the files. One sends from its own card, so this shows for two or more. */
export function NotesBar({ count, agent, instruct, sending, onSend }: { count: number; agent: string; instruct: boolean; sending: boolean; onSend: () => void }) {
  return (
    <div className="dnote-bar">
      <Icon name="message" size={14} />
      <span>
        {count} notes for {agent}
      </span>
      <span className="dnote-sp" />
      <KitButton size="sm" variant="primary" icon={<Icon name="send" size={13} />} loading={sending} onClick={onSend} data-testid="dnote-send-all">
        {instruct ? (count === 2 ? "Send both" : `Send all ${count}`) : "Suggest to driver"}
      </KitButton>
    </div>
  );
}
