/** The chat's first row: its name, which opens the design's chats, and a new one. */
import { useRef, useState } from "react";
import { ChevronDownIcon, HistoryIcon, PencilIcon, SquarePenIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { Spinner } from "@/components/affect/spinner";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import { chatOf, NEW_CHAT, type DesignChat } from "../../design-model.js";
import { useNow } from "../shared-clock.js";
import { agoWords, ConfirmDialog, type Confirmation } from "../ui.js";
import type { DesignEditor, PanelProps } from "./types.js";

const icon = { size: 16, strokeWidth: 1.5 } as const;
const small = { size: 14, strokeWidth: 1.6 } as const;
/** Fewer are found by looking. */
const SEARCH_FROM = 7;

export function ChatHead({ ed }: PanelProps) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const name = ed.chats.find((c) => c.id === ed.chat)?.name ?? NEW_CHAT;
  const none = !ed.chats.length;
  /** It has said why when it didn't work; the dialog stays, to try again. */
  const done = async (kept: Promise<boolean>) => {
    if (!(await kept)) throw new Error("That didn't work. Try again.");
  };
  const ask = (c: Confirmation) => (setOpen(false), setConfirm(c));
  return (
    <div ref={row} className="dz-chathead">
      <Button className="dz-chathead__name" variant="ghost" disabled={none} aria-haspopup="dialog" aria-expanded={open} aria-label={`${name}. All chats`} iconRight={none ? undefined : <ChevronDownIcon {...small} />} onClick={() => setOpen((o) => !o)}>
        {name}
      </Button>
      <Tooltip content="All chats" side="bottom" disabled={open || none}>
        <IconButton title="" label="All chats" icon={<HistoryIcon {...icon} />} disabled={none} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} />
      </Tooltip>
      <Tooltip content="New chat" side="bottom" align="end">
        <IconButton title="" label="New chat" icon={<SquarePenIcon {...icon} />} onClick={() => (setOpen(false), ed.startChat(), row.current?.closest(".dz-chat")?.querySelector("textarea")?.focus())} />
      </Tooltip>
      <Popover open={open} onClose={() => setOpen(false)} anchor={row} side="bottom" align="start" offset={2} width="min(304px, calc(100vw - 24px))" aria-label="Chats" className="dz-chats">
        {open && (
          <Chats
            ed={ed}
            onPick={(c) => (ed.openChat(c.id), setOpen(false))}
            onRename={(c) => ask({ title: "Rename this chat", action: "Rename", danger: false, icon: "pencil", input: { label: "Name", value: c.name, maxLength: 80 }, onConfirm: (v) => done(ed.nameChat(c.id, v)) })}
            onDelete={(c) => ask({ title: `Delete “${c.name}”?`, body: "What was asked in it goes. The design stays as it is. This can't be undone.", action: "Delete", onConfirm: () => done(ed.removeChat(c.id)) })}
          />
        )}
      </Popover>
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

function Chats({ ed, onPick, onRename, onDelete }: { ed: DesignEditor; onPick: (c: DesignChat) => void; onRename: (c: DesignChat) => void; onDelete: (c: DesignChat) => void }) {
  const [find, setFind] = useState("");
  useNow(60_000);
  const words = find.trim().toLowerCase();
  // By what was asked in it too: a name is only its first words.
  const shown = !words ? ed.chats : ed.chats.filter((c) => c.name.toLowerCase().includes(words) || ed.asks.some((a) => chatOf(a) === c.id && a.text.toLowerCase().includes(words)));
  return (
    <>
      {ed.chats.length >= SEARCH_FROM && <TextField className="dz-chats__find" size="sm" type="search" aria-label="Search chats" placeholder="Search chats" value={find} onChange={(e) => setFind(e.target.value)} />}
      <ul className="dz-chats__list" aria-label="Chats">
        {shown.map((c) => (
          <li key={c.id} className="dz-chats__row" data-on={c.id === ed.chat || undefined}>
            <button type="button" className="dz-chats__open" aria-current={c.id === ed.chat || undefined} onClick={() => onPick(c)}>
              <span className="dz-chats__name">{c.name}</span>
              {ed.asks.some((a) => a.status === "working" && chatOf(a) === c.id) ? <Spinner size={12} label="Being drawn" /> : <span className="dz-chats__when">{agoWords(c.at)}</span>}
            </button>
            <span className="dz-chats__acts">
              <IconButton size="sm" label={`Rename ${c.name}`} title="Rename" icon={<PencilIcon {...small} />} onClick={() => onRename(c)} />
              <IconButton size="sm" label={`Delete ${c.name}`} title="Delete" icon={<Trash2Icon {...small} />} onClick={() => onDelete(c)} />
            </span>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="dz-chats__none">No chat has that in it.</p>}
    </>
  );
}
