/** Every note on the design: those still to do as the board numbers them, and under them those that are done, which the board no longer shows. */
import { memo, useCallback, useMemo, useRef } from "react";
import { CheckIcon, MessageSquareIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { layerName, type DesignDoc, type DesignNote } from "../../design-model.js";
import { nodeIn } from "../../design-ops.js";
import { EmptyState } from "@/components/affect/empty-state";
import { IconButton } from "@/components/affect/icon-button";
import { ScrollArea } from "@/components/affect/scroll-area";
import { Tooltip } from "@/components/affect/tooltip";
import { useNow } from "../shared-clock.js";
import { agoWords } from "../ui.js";
import type { PanelProps } from "./types.js";

export const NOTES_ON: boolean = true;

const icon = { size: 16, strokeWidth: 1.5 } as const;
const small = { size: 14, strokeWidth: 1.6 } as const;

/** What it is on, as the layers list calls it. */
function onWhat(doc: DesignDoc, n: DesignNote): string {
  const frame = doc.frames.find((f) => f.id === n.frame);
  const node = n.node && frame ? nodeIn({ ...doc, frames: [frame] }, n.node) : undefined;
  return node && node !== frame?.root ? layerName(node) : (frame?.name ?? "");
}
export function Notes({ ed }: PanelProps) {
  const { doc } = ed;
  const all = useMemo(() => doc.notes.map((note, i) => ({ note, n: i + 1, on: onWhat(doc, note) })), [doc]);
  const now = useRef(ed);
  now.current = ed;
  const go = useCallback((n: DesignNote) => {
    const e = now.current;
    e.select({ frame: n.frame, nodes: n.node ? [n.node] : [] });
    // Once the board has it selected.
    requestAnimationFrame(() => e.board?.fit("selection"));
  }, []);
  const done = useCallback((n: DesignNote, yes: boolean) => now.current.edit(yes ? "finishing a note" : "opening a note again", (d) => ({ ...d, notes: d.notes.map((x) => (x.id === n.id ? (({ done: _, ...rest }) => (yes ? { ...rest, done: true } : rest))(x) : x)) })), []);
  const remove = useCallback((n: DesignNote) => now.current.edit("deleting a note", (d) => ({ ...d, notes: d.notes.filter((x) => x.id !== n.id) })), []);
  if (!all.length) return <EmptyState bare icon={<MessageSquareIcon {...icon} />} title="No notes yet" text="Press C, then what the note is about." />;
  const [open, over] = [all.filter((x) => !x.note.done), all.filter((x) => x.note.done)];
  const row = (x: (typeof all)[number]) => <Row key={x.note.id} {...x} by={x.note.by === ed.identity.name ? "" : x.note.by} onGo={go} onDone={done} onRemove={remove} />;
  return (
    <ScrollArea className="dz-notes" fade aria-label="Notes">
      {open.length > 0 && <ul aria-label="To do">{open.map(row)}</ul>}
      {over.length > 0 && (
        <>
          <h3 id="dz-notes-done">Done</h3>
          <ul aria-labelledby="dz-notes-done">{over.map(row)}</ul>
        </>
      )}
    </ScrollArea>
  );
}
type Act = (n: DesignNote) => void;
const Row = memo(function Row({ note, n, on, by, onGo, onDone, onRemove }: { note: DesignNote; n: number; on: string; by: string; onGo: Act; onDone: (n: DesignNote, yes: boolean) => void; onRemove: Act }) {
  useNow(60_000);
  const about = `note ${n}`;
  return (
    <li className="dz-memo" data-done={note.done || undefined}>
      <button type="button" className="dz-memo__go" aria-label={`Go to ${about}: ${note.text}`} onClick={() => onGo(note)}>
        <span className="dz-memo__n" aria-hidden="true">{note.done ? <CheckIcon size={12} strokeWidth={2} /> : n}</span>
        <span className="dz-memo__words">
          <span className="dz-memo__text">{note.text}</span>
          <span className="dz-memo__sub">{[on, by, agoWords(note.at)].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
      <span className="dz-memo__do">
        <Tooltip content={note.done ? "Open again" : "Done"} side="top">
          <IconButton size="sm" title="" label={note.done ? `Open ${about} again` : `Finish ${about}`} icon={note.done ? <RotateCcwIcon {...small} /> : <CheckIcon {...small} />} onClick={() => onDone(note, !note.done)} />
        </Tooltip>
        <Tooltip content="Delete" side="top">
          <IconButton size="sm" title="" label={`Delete ${about}`} icon={<Trash2Icon {...small} />} onClick={() => onRemove(note)} />
        </Tooltip>
      </span>
    </li>
  );
});
