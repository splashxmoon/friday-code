/**
 * Saving as files. In the Design tab: how what is selected is saved (DNode.exports), several ways if wanted, and Export. From its key:
 * all the design has to save, ticked as wanted, each as it is set up, all the same way, or as the pages of one PDF.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon, DownloadIcon, XIcon } from "lucide-react";
import { type DesignExport, type ExportType } from "../../design-model.js";
import { setExports } from "../../design-ops.js";
import { Button } from "@/components/affect/button";
import { Checkbox } from "@/components/affect/checkbox";
import { Dialog } from "@/components/affect/dialog";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { ScrollArea } from "@/components/affect/scroll-area";
import { Select, type SelectOption } from "@/components/affect/select";
import { onCommand } from "./commands.js";
import { fileNames, LABEL, mostTimes, readSize, SCALES, SETS, sizeText, STANDARD, timesOf, withSize } from "./export-files.js";
import { boxOf, canSvg, copyCode, copyPng, everyItem, type Item, make, makeBook, save, selectedItems } from "./export-work.js";
import type { Target } from "./inspect-desk.js";
import { AddMenu, Entry, FieldMenu, Section } from "./inspect-fields.js";
import { keysOn } from "./keys.js";
import type { DesignEditor, PanelProps } from "./types.js";
import { same } from "./use-design.js";
import "./inspect-export.css";

export const EXPORT_ON: boolean = true;

const small = { size: 14, strokeWidth: 1.6 } as const;
/** An SVG is offered for an icon or a drawing only: anything else would be a picture in an SVG's clothes. */
const typesFor = (svg: boolean, now?: ExportType): SelectOption[] => (["png", "jpg", "webp", ...(now === "avif" ? (["avif"] as const) : []), ...(svg || now === "svg" ? (["svg"] as const) : []), "pdf"] as const).map((t) => ({ value: t, label: LABEL[t] }));
const sized = (t: ExportType) => t !== "svg" && t !== "pdf";
/** The size to add next: the first of the usual ones it hasn't got in that type. */
const nextFor = (list: readonly DesignExport[]): DesignExport => {
  const type = list.at(-1)?.type ?? "png";
  if (!sized(type)) return STANDARD;
  const has = new Set(list.filter((x) => x.type === type && !x.width).map((x) => x.scale));
  return { type, scale: [2, 1, 3, 4, 0.5, 1.5].find((s) => !has.has(s)) ?? 2 };
};

/** Last in the Design tab: how what is selected is saved as files (DNode.exports, setExports), and Export. */
export function ExportSection({ ed }: { ed: DesignEditor; target: Target }) {
  const [busy, setBusy] = useState(false);
  const { doc, sel } = ed;
  const items = useMemo(() => selectedItems({ doc, sel }), [doc, sel]);
  if (!items.length) return null;
  const list = items[0]!.node.exports ?? [];
  const mixed = items.some((i) => !same(i.node.exports ?? [], list));
  const svg = items.every(canSvg);
  const set = (next: DesignExport[]) => ed.edit("export settings", (d) => setExports(d, items.map((i) => i.node.id), next));
  const add = () => ed.edit("export settings", (d) => (mixed ? items.reduce((x, i) => setExports(x, [i.node.id], [...(i.node.exports ?? []), nextFor(i.node.exports ?? [])]), d) : setExports(d, items.map((i) => i.node.id), [...list, nextFor(list)])));
  /** A set goes after what is there, without what is there already. */
  const addSet = (more: readonly DesignExport[]) => ed.edit("export settings", (d) => items.reduce((x, i) => ((now) => setExports(x, [i.node.id], [...now, ...more.filter((m) => !now.some((o) => same(o, m)))]))(i.node.exports ?? []), d));
  const ways = (): DropdownMenuItem[] => [{ label: "Another size", onSelect: add }, ...SETS.map((s, i) => ({ label: s.label, description: s.says, divider: !i, onSelect: () => addSet(s.list) }))];
  const put = (at: number, x: DesignExport) => set(list.map((o, i) => (i === at ? x : o)));
  const files = items.reduce((n, i) => n + (i.node.exports?.length ?? 0), 0);
  const go = async () => {
    setBusy(true);
    await save(ed, await make(ed, items.filter((i) => i.node.exports?.length)));
    setBusy(false);
  };
  return (
    <Section title="Export" add={list.length < 20 && <AddMenu label="Add a way to export" items={ways} />}>
      {mixed ? (
        <p className="dz-note">Mixed</p>
      ) : (
        list.length > 0 && (
          <ul className="dz-exports" aria-label="Ways to export">
            {list.map((x, i) => (
              <li key={i} className="dz-export dzx-way" data-plain={!sized(x.type) || undefined}>
                {sized(x.type) && (
                  <Entry
                    label={`Size of export ${i + 1}`}
                    text={sizeText(x)}
                    read={(typed) => ((s) => s && sizeText(s))(readSize(typed))}
                    save={(v) => ((s) => s && put(i, withSize(x, s)))(readSize(v))}
                    wrong="Say 2x for twice its size, or 800w for 800 pixels wide"
                    suffix={<FieldMenu label={`Sizes for export ${i + 1}`} items={() => [...SCALES.map((s) => ({ label: `${s}x`, checked: !x.width && x.scale === s, onSelect: () => put(i, withSize(x, { scale: s })) })), ...[400, 800, 1200, 1600].map((w, n) => ({ label: `${w} wide`, checked: x.width === w, divider: !n, onSelect: () => put(i, withSize(x, { scale: 1, width: w })) }))]} />}
                  />
                )}
                <Entry label={`Name ending of export ${i + 1}`} text={x.end ?? ""} placeholder="Ending" read={(t) => t.replace(/[\\/:*?"<>|]/g, "").trimEnd()} save={(end) => put(i, (({ end: _, ...rest }) => (end ? { ...rest, end } : rest))(x))} />
                <Select size="sm" aria-label={`Type of export ${i + 1}`} options={typesFor(svg, x.type)} value={x.type} onChange={(t) => put(i, { ...x, type: t as ExportType })} />
                <IconButton size="sm" title="" label={`Remove export ${i + 1}, ${sized(x.type) ? `${sizeText(x)} ` : ""}${LABEL[x.type]}`} icon={<XIcon {...small} />} onClick={() => set(list.filter((_, n) => n !== i))} />
              </li>
            ))}
          </ul>
        )
      )}
      {!mixed && list.length > 0 && items.length === 1 && <Preview ed={ed} item={items[0]!} list={list} />}
      <div className="dz-export__do">
        {files > 0 && <Button size="sm" variant="secondary" icon={<DownloadIcon {...small} />} loading={busy} onClick={() => void go()}>{files === 1 ? "Export" : `Export ${files} files`}</Button>}
        <DropdownMenu
          align="start"
          width={196}
          aria-label="Copy as"
          items={[
            { label: "PNG", ...((k) => (k ? { shortcut: k } : {}))(keysOn("copyPng")), onSelect: () => void copyPng(ed) },
            ...(svg && items.length === 1 ? [{ label: "SVG", onSelect: () => void copyCode(ed, "svg") }] : []),
            { label: "HTML", onSelect: () => void copyCode(ed, "html") },
            { label: "React", onSelect: () => void copyCode(ed, "react") },
            { label: "Tailwind", onSelect: () => void copyCode(ed, "tailwind") },
          ]}
          trigger={({ triggerProps }) => <Button {...triggerProps} size="sm" variant={files ? "ghost" : "secondary"} iconRight={<ChevronDownIcon {...small} />}>Copy as</Button>}
        />
      </div>
    </Section>
  );
}

/** Kept open from one element to the next, for as long as the app is. */
let shown = false;
/** A picture of what the first of them will be, and what each file is called. Drawn a moment after the last change, so a drag draws none. */
function Preview({ ed, item, list }: { ed: DesignEditor; item: Item; list: readonly DesignExport[] }) {
  const [open, setOpen] = useState(shown);
  const [pic, setPic] = useState<{ src: string; w: number; h: number } | null>(null);
  const now = useRef(ed);
  now.current = ed;
  const x = list[0]!;
  const { node, frame } = item;
  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(async () => {
      const { board } = now.current;
      try {
        if (!board) return;
        const box = await boxOf(now.current, item);
        // Twice what it is shown at, never more than it will be.
        const most = Math.min(sized(x.type) ? Math.min(timesOf(x, box.w), mostTimes(box.w, box.h)) : 2, 440 / box.w, 400 / box.h);
        const src = await board.shot(frame.id, item.whole ? undefined : node.id, { scale: Math.max(0.05, most), type: x.type === "jpg" || x.type === "webp" ? x.type : "png" });
        const times = sized(x.type) ? Math.min(timesOf(x, box.w), mostTimes(box.w, box.h)) : 1;
        if (!stale) setPic({ src, w: Math.round(box.w * times), h: Math.round(box.h * times) });
      } catch {
        if (!stale) setPic(null);
      }
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [open, node, frame.w, frame.h, x.type, x.scale, x.width]);
  const names = fileNames(list.map((x) => ({ name: item.name, x })));
  return (
    <div className="dzx-look">
      <Button size="sm" variant="ghost" aria-expanded={open} icon={<ChevronDownIcon {...small} style={{ transform: open ? undefined : "rotate(-90deg)" }} />} onClick={() => setOpen((shown = !open))}>
        Preview
      </Button>
      {open && (
        <div className="dzx-look__card">
          <div className="dzx-look__pic">{pic && <img src={pic.src} alt={`${names[0]}, as it will be`} />}</div>
          <ul>
            {names.map((n, i) => (
              <li key={n}>
                <span title={n}>{n}</span>
                {!i && pic && sized(x.type) && <span>{pic.w} × {pic.h}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ── All of it ──

const HOW: SelectOption[] = [
  { value: "own", label: "As each is set up" },
  { value: "png", label: "PNG" },
  { value: "jpg", label: "JPG" },
  { value: "webp", label: "WebP" },
  { value: "book", label: "One PDF" },
];
const TIMES: SelectOption[] = SCALES.map((s) => ({ value: String(s), label: `${s}x` }));
const summary = (i: Item) => (i.node.exports?.length ? i.node.exports : [STANDARD]).map((x) => (sized(x.type) ? `${LABEL[x.type]} ${sizeText(x)}` : LABEL[x.type])).join(", ");

/** Opened by the Export command: always on the page, so it is there whichever panel is. */
export function Exporting({ ed }: PanelProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => onCommand({ export: () => setOpen(true) }), []);
  return open ? <ExportDialog ed={ed} onClose={() => setOpen(false)} /> : null;
}
function ExportDialog({ ed, onClose }: { ed: DesignEditor; onClose: () => void }) {
  const { doc } = ed;
  /** Everything there is, and what is selected even when it has no settings yet. */
  const [picked] = useState(() => selectedItems(ed).map((i) => i.node.id));
  const all = useMemo(() => {
    const every = everyItem(doc);
    const has = new Set(every.map((i) => i.node.id));
    const more = selectedItems({ doc, sel: { frame: null, nodes: picked.filter((id) => !has.has(id)) } });
    return doc.frames.flatMap((f) => [...every, ...more].filter((i) => i.frame.id === f.id));
  }, [doc, picked]);
  const [on, setOn] = useState<ReadonlySet<string>>(() => {
    const set = all.filter((i) => i.node.exports?.length).map((i) => i.node.id);
    return new Set(picked.length ? picked : set.length ? set : all.filter((i) => i.whole).map((i) => i.node.id));
  });
  const [how, setHow] = useState("own");
  const [times, setTimes] = useState("2");
  const [busy, setBusy] = useState(false);
  const items = all.filter((i) => on.has(i.node.id));
  const files = how === "book" ? Math.min(1, items.length) : how === "own" ? items.reduce((n, i) => n + (i.node.exports?.length || 1), 0) : items.length;
  const toggle = (id: string, yes: boolean) => setOn((was) => ((next) => (yes ? next.add(id) : next.delete(id), next))(new Set(was)));
  const go = async () => {
    setBusy(true);
    const made = how === "book" ? await makeBook(ed, items) : await make(ed, items, how === "own" ? undefined : { type: how as ExportType, scale: Number(times) });
    const ok = await save(ed, made);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Export"
      width="min(480px, calc(100vw - 32px))"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!files} onClick={() => void go()}>{files > 1 ? `Export ${files} files` : "Export"}</Button>
        </>
      }
    >
      <div className="dz-exp">
        <div className="dz-exp__how">
          <Select size="sm" aria-label="Save as" options={HOW} value={how} onChange={setHow} />
          {how !== "own" && how !== "book" && <Select size="sm" aria-label="Size" options={TIMES} value={times} onChange={setTimes} />}
        </div>
        {all.length ? (
          <>
            {all.length > 1 && (
              <div className="dz-exp__all">
                <Checkbox checked={items.length === all.length} indeterminate={items.length > 0 && items.length < all.length} label="All" onChange={(e) => setOn(new Set(e.target.checked ? all.map((i) => i.node.id) : []))} />
              </div>
            )}
            <ScrollArea className="dz-exp__scroll" fade aria-label="What to export">
              <ul>
                {all.map((i) => (
                  <li key={i.node.id} data-in={!i.whole || undefined}>
                    <Checkbox checked={on.has(i.node.id)} label={i.name} onChange={(e) => toggle(i.node.id, e.target.checked)} />
                    <span className="dz-exp__as">{how === "own" ? summary(i) : ""}</span>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          </>
        ) : (
          <p className="dz-note">There is nothing on the board yet.</p>
        )}
      </div>
    </Dialog>
  );
}
