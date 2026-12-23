/**
 * Colours, in the right panel: every colour in what is selected and in what it holds, most used first. Changing one here changes it
 * everywhere it is, in the states and in what is hidden too.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CrosshairIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignDoc, DNode } from "../../design-model.js";
import { ColorField } from "./inspect-color.js";
import { targetKey } from "./inspect-layout.js";
import { useBook, useDesk, type Target, type Val } from "./inspect-desk.js";
import { Section } from "./inspect-fields.js";
import { colorThere, recolor, usedColors, type TokenBook, type UsedColor } from "./inspect-values.js";
import type { DesignEditor } from "./types.js";

/** Package B: true once the section below is written. Until then Inspector.tsx leaves it out. */
export const COLOURS_ON: boolean = true;

const FEW = 8;
/** What is selected without what sits in another selected thing, so nothing is counted twice. */
function tops(nodes: readonly DNode[]): DNode[] {
  if (nodes.length < 2) return [...nodes];
  const within = new Set<string>();
  const down = (n: DNode) => n.children.forEach((c) => (within.add(c.id), down(c)));
  nodes.forEach(down);
  return nodes.filter((n) => !within.has(n.id));
}
/** The design with some of its elements made again. What holds none of them stays the same object. */
function remake(doc: DesignDoc, ids: ReadonlySet<string>, fn: (n: DNode) => DNode): DesignDoc {
  const visit = (n: DNode): DNode => {
    const children = n.children.map(visit);
    const held = children.some((c, i) => c !== n.children[i]) ? { ...n, children } : n;
    return ids.has(n.id) ? fn(held) : held;
  };
  const frames = doc.frames.map((f) => ((root) => (root === f.root ? f : { ...f, root }))(visit(f.root)));
  return frames.some((f, i) => f !== doc.frames[i]) ? { ...doc, frames } : doc;
}
const holds = (n: DNode) => n.children.some((c) => c.tag !== "#text");

export function ColoursSection({ target }: { ed: DesignEditor; target: Target }) {
  const book = useBook();
  const desk = useDesk();
  const on = targetKey(target);
  const [all, setAll] = useState("");
  const kept = useRef<{ on: string; book: TokenBook; list: UsedColor[] } | null>(null);
  /**
   * The change that comes next was made here: the list stays as it is, so the one being changed doesn't leave or move, and one dragged
   * across another colour doesn't take that along.
   */
  const mine = useRef(false);
  const list = useMemo((): UsedColor[] => {
    const roots = tops(target.nodes);
    if (roots.length < 2 && !roots.some(holds)) return (kept.current = null), [];
    const was = kept.current;
    if (mine.current && was?.on === on && was.book === book) {
      const first = new Map(was.list.map((u) => [[...u.places.keys()][0]!, null as DNode | null]));
      const find = (n: DNode) => (first.has(n.id) && first.set(n.id, n), n.children.forEach(find));
      roots.forEach(find);
      const list = was.list.map((u) => {
        const [id, at] = [...u.places][0]!;
        const n = first.get(id);
        const value = n ? colorThere(n, Math.min(...at), book) : "";
        return value === u.value ? u : { ...u, value };
      });
      if (list.every((u) => u.value)) return (kept.current = { on, book, list }), list;
    }
    const list = usedColors(roots, book);
    return (kept.current = { on, book, list }), list;
  }, [target, book, on]);
  useEffect(() => void (mine.current = false), [list]);
  const save = useCallback(
    (i: number, v: string, merge?: string) => {
      const used = kept.current?.list[i];
      if (!used || !v) return;
      const now = kept.current!.book;
      mine.current = true;
      desk.edit("Colour everywhere", (doc) => remake(doc, new Set(used.places.keys()), (n) => recolor(n, used.places.get(n.id)!, v, now)), merge && `used${i}-${merge}`);
    },
    [desk],
  );
  const pick = useCallback(
    (i: number) => {
      const used = kept.current?.list[i];
      const ed = desk.ed();
      const frame = desk.target().frame;
      if (!used || !frame) return;
      const nodes = [...used.places.keys()].filter((id) => id !== frame.root.id);
      ed.select({ frame: frame.id, nodes });
      desk.tell(`${used.places.size} selected`);
    },
    [desk],
  );
  if (!list.length) return null;
  const shown = all === on ? list : list.slice(0, FEW);
  return (
    <Section title="Colours in it">
      {shown.map((u, i) => (
        <UsedRow key={i} i={i} used={u} save={save} pick={pick} />
      ))}
      {shown.length < list.length && (
        <Button size="sm" variant="ghost" onClick={() => setAll(on)}>
          Show {list.length - shown.length} more
        </Button>
      )}
    </Section>
  );
}
const UsedRow = memo(function UsedRow({ i, used, save, pick }: { i: number; used: UsedColor; save: (i: number, v: string, merge?: string) => void; pick: (i: number) => void }) {
  const val = useMemo<Val>(() => ({ css: used.value, set: true, mixed: false }), [used.value]);
  const put = useCallback((v: string, merge?: string) => save(i, v, merge), [save, i]);
  const end = useMemo(() => (used.places.size > 1 ? <span className="dz-aside">{used.places.size} places</span> : undefined), [used.places]);
  return (
    <div className="dzp-used">
      <ColorField label={`Colour in it ${i + 1}`} val={val} save={put} end={end} />
      <Tooltip content="Select everything with it">
        <IconButton size="sm" title="" label={`Select everything with colour ${i + 1}`} icon={<CrosshairIcon size={14} strokeWidth={1.6} />} onClick={() => pick(i)} />
      </Tooltip>
    </div>
  );
});
