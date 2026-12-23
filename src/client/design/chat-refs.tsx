/**
 * Pictures for the coding tool to look at (AskBox.tsx): added, pasted or dropped in the chat, shown small by the box until they are
 * sent and with the ask after. They are never on the board, unless one is put there.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { FrameIcon, Maximize2Icon, XIcon } from "lucide-react";
import { designId, type DNode } from "../../design-model.js";
import { ContextMenu, type ContextMenuItem } from "@/components/affect/context-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Spinner } from "@/components/affect/spinner";
import { Lightbox } from "../Lightbox.js";
import { addAt } from "./Components.js";
import type { DesignEditor } from "./types.js";

/** As many as an ask takes (designs.ts MAX_ASK_PICTURES). */
export const MAX_REFS = 6;
const small = { size: 14, strokeWidth: 1.6 } as const;

export interface Ref {
  key: string;
  name: string;
  /** The design's name for it, once it is kept. */
  id?: string;
}
/** What is by the box of each chat: kept, as its words are, while another chat or tab is open. */
const held = new Map<string, Ref[]>();

export interface Refs {
  list: Ref[];
  /** Still on their way in. */
  busy: boolean;
  add(files: File[]): void;
  /** Ones the design has already, before those there: an ask taken back. */
  put(ids: readonly string[]): void;
  remove(key: string): void;
  clear(): void;
}
export function useRefs(ed: DesignEditor, chat: string): Refs {
  const now = useRef(ed);
  now.current = ed;
  const [, draw] = useState(0);
  const at = useRef(chat);
  at.current = chat;
  const alive = useRef(true);
  useEffect(() => ((alive.current = true), () => void (alive.current = false)), []);
  const set = useCallback((of: string, fn: (l: Ref[]) => Ref[]) => {
    held.set(of, fn(held.get(of) ?? []));
    if (alive.current) draw((n) => n + 1);
  }, []);
  const add = useCallback((files: File[]) => {
    const of = at.current;
    const pictures = files.filter((f) => f.type.startsWith("image/"));
    const { say, addPicture } = now.current;
    if (pictures.length < files.length) say("Only pictures can be added here.", { tone: "bad" });
    const room = MAX_REFS - (held.get(of)?.length ?? 0);
    if (pictures.length > room) say(`An ask takes ${MAX_REFS} pictures at most.`, { tone: "bad" });
    for (const f of pictures.slice(0, Math.max(0, room))) {
      const key = designId();
      set(of, (l) => [...l, { key, name: f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Picture" }]);
      addPicture(f).then(
        // The same picture twice is one.
        (id) => set(of, (l) => (l.some((r) => r.id === id) ? l.filter((r) => r.key !== key) : l.map((r) => (r.key === key ? { ...r, id } : r)))),
        (e: Error) => (set(of, (l) => l.filter((r) => r.key !== key)), say(e.message || "That picture couldn't be added.", { tone: "bad" })),
      );
    }
  }, [set]);
  const put = useCallback((ids: readonly string[]) => {
    const here = held.get(at.current) ?? [];
    const all = [...ids.filter((id) => !here.some((r) => r.id === id)).map((id) => ({ key: id, id, name: "Picture" })), ...here];
    if (all.length > MAX_REFS) now.current.say(`An ask takes ${MAX_REFS} pictures at most, so ${all.length === MAX_REFS + 1 ? "one was" : `${all.length - MAX_REFS} were`} left out.`, { tone: "bad" });
    set(at.current, () => all.slice(0, MAX_REFS));
  }, [set]);
  const remove = useCallback((key: string) => set(at.current, (l) => l.filter((r) => r.key !== key)), [set]);
  const clear = useCallback(() => set(at.current, () => []), [set]);
  const list = held.get(chat) ?? [];
  return { list, busy: list.some((r) => !r.id), add, put, remove, clear };
}

/** Puts a picture on the board, in what is selected or in a frame of its own: one step. */
export async function pictureOnBoard(ed: () => DesignEditor, file: Blob, label: string): Promise<void> {
  try {
    const src = await ed().addAsset(file);
    const { doc, sel, edit } = ed();
    const node: DNode = { id: designId(), tag: "img", name: label, attrs: { src, alt: "" }, style: { display: "block", width: "320px", "max-width": "100%", height: "auto", "border-radius": "8px" }, children: [] };
    const made = addAt(doc, sel, node, label);
    edit("adding a picture", () => made.doc, { select: made.sel });
  } catch (e) {
    ed().say((e as Error).message || "That picture couldn't be added.", { tone: "bad" });
  }
}

/** Small pictures in a row: opened large on a press, with the rest beside them. `onRemove`: they are still by the box. */
export function RefRow({ ed, refs, onRemove }: { ed: () => DesignEditor; refs: readonly Ref[]; onRemove?: (r: Ref) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const row = useRef<HTMLUListElement>(null);
  const there = refs.filter((r) => r.id);
  const url = (r: Ref) => ed().pictureAt(r.id!);
  const toBoard = async (r: Ref) => {
    const file = await fetch(url(r), { credentials: "same-origin" }).then((x) => (x.ok ? x.blob() : null), () => null);
    if (file) await pictureOnBoard(ed, file, r.name);
    else ed().say("That picture isn't here any more.", { tone: "bad" });
  };
  const items = (target: HTMLElement): ContextMenuItem[] => {
    const r = refs.find((x) => x.key === target.closest<HTMLElement>("[data-ref]")?.dataset.ref);
    if (!r?.id) return [];
    return [
      { label: "Open", icon: <Maximize2Icon {...small} />, onSelect: () => setOpen(there.indexOf(r)) },
      { label: "Put on the board", icon: <FrameIcon {...small} />, onSelect: () => void toBoard(r) },
      ...(onRemove ? [{ label: "Remove", icon: <XIcon {...small} />, onSelect: () => onRemove(r) }] : []),
    ];
  };
  const drop = (r: Ref, i: number) => {
    onRemove!(r);
    // The keyboard goes on from the next one, or back to the box.
    requestAnimationFrame(() => (row.current?.querySelectorAll<HTMLElement>(".dz-ref__open")[Math.min(i, refs.length - 2)] ?? row.current?.closest(".dz-chat")?.querySelector("textarea") ?? document.querySelector<HTMLElement>(".dz-ask textarea"))?.focus());
  };
  return (
    <>
      <ContextMenu items={items} aria-label="Picture">
        <ul ref={row} className="dz-refs" aria-label="Pictures to look at">
          {refs.map((r, i) => (
            <li key={r.key} className="dz-ref" data-ref={r.key}>
              {r.id ? (
                <button type="button" className="dz-ref__open" aria-label={`Open ${r.name}`} onClick={() => setOpen(there.indexOf(r))}>
                  <img src={url(r)} alt="" draggable={false} />
                </button>
              ) : (
                <span className="dz-ref__open"><Spinner size={14} label={`Adding ${r.name}`} /></span>
              )}
              {onRemove && <IconButton className="dz-ref__drop" size="sm" label={`Remove ${r.name}`} title="" icon={<XIcon size={11} strokeWidth={2.2} />} onClick={() => drop(r, i)} />}
            </li>
          ))}
        </ul>
      </ContextMenu>
      {open !== null && there[open] && <Lightbox items={there.map((r) => ({ src: url(r), alt: r.name }))} start={open} onClose={() => setOpen(null)} />}
    </>
  );
}
