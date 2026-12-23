/**
 * The layers list: the design, its frames and what is in each, as the kit's tree. Picking, renaming, hiding, locking, ordering and
 * moving into something else all happen here, and the board and the list light each other's hover.
 *
 * It lists the design as it is, not what a coding tool is still drawing: a row that can't be acted on yet would only be in the way.
 * A design of thousands stays quick: what a row says is worked out once per element (elements are never changed in place, so an
 * edit makes new rows only for what it touched), and the tree draws just the rows in view.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  ArrowDownToLineIcon, ArrowUpToLineIcon, BoxIcon, BringToFrontIcon, ClipboardPasteIcon, CodeXmlIcon, ComponentIcon, createLucideIcon, CopyIcon, CopyPlusIcon, DiamondIcon, EyeIcon, EyeOffIcon, FrameIcon, GroupIcon, HeadingIcon, ImageIcon,
  LayoutGridIcon, LinkIcon, LocateIcon, LockIcon, LockOpenIcon, MessageSquareIcon, MinusIcon, MoveIcon, PencilIcon, PlusIcon, RotateCcwIcon, ScissorsIcon, SearchIcon, SendIcon, SendToBackIcon, ShapesIcon, SquareArrowOutUpRightIcon,
  SquareDashedIcon, SquareIcon, StretchHorizontalIcon, StretchVerticalIcon, TextCursorInputIcon, Trash2Icon, TypeIcon, UngroupIcon, UnlinkIcon,
} from "lucide-react";
import { codeOf, type CodeKind } from "../../design-code.js";
import { addFrame, lift, move, setFlags, setFrame, shift } from "../../design-ops.js";
import { removeAll } from "../../design-parts.js";
import { designId, framesOf, isTextNode, layerName, mapNode, NOTHING, pathTo, textOf, VOID, type DesignDoc, type DesignFrame, type DesignSelection, type DNode, type FxKind } from "../../design-model.js";
import { Button } from "@/components/affect/button";
import { ContextMenu, type ContextMenuItem } from "@/components/affect/context-menu";
import { EmptyState } from "@/components/affect/empty-state";
import { IconButton } from "@/components/affect/icon-button";
import { ScrollArea } from "@/components/affect/scroll-area";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import { TreeView, type TreeNode, type TreePick } from "@/components/affect/tree-view";
import { IS_MAC, shortcut } from "../Shortcuts.js";
import { copyText } from "../work-kit.js";
import { runCommand, type BoardCommand } from "./commands.js";
import { keysOn } from "./keys.js";
import { onLayersAsk } from "./left-asks.js";
import { canMake, instancesPicked, resetsOf, selOf, sourceOf } from "./left-parts.js";
import { matches } from "./starters.js";
import type { DesignEditor, PanelProps } from "./types.js";
import "./left.css";

/** The top row, the design itself. Not a design id, so nothing in the design can have it. */
const TOP = "the-design";
const NO_HOVER = typeof matchMedia === "undefined" ? null : matchMedia("(hover: none)");
const icon = { size: 16, strokeWidth: 1.5 } as const;
/** One quiet wave: an element with a moving fill. */
export const WaveIcon = createLucideIcon("dz-wave", [["path", { d: "M2.5 13.5c1.6-5 3.2-5 4.8 0s3.2 5 4.8 0 3.2-5 4.8 0 3.2 5 4.8 0", key: "wave" }]]);

// ── What a row says ──

const FX_NAMES: Record<FxKind, string> = { water: "Water", dither: "Dither", grain: "Grain", glow: "Glow" };
const blank = (n: DNode) => n.tag === "#text" && !(n.text ?? "").trim();
/** Words with something set among them (a bold one, a link): a sentence, not a box. */
const mixed = (n: DNode) => n.tag !== "#text" && !isTextNode(n) && n.children.some((c) => c.tag === "#text" && !blank(c));
/** What the list calls an element: as everywhere else, but for words (themselves) and a box that is only its moving fill. */
export function rowName(n: DNode): string {
  if (n.tag === "#text" || (!n.name && !n.from && mixed(n))) {
    const t = textOf(n).trim().replace(/\s+/g, " ");
    return t.length > 40 ? `${t.slice(0, 39)}…` : t;
  }
  if (n.fx && !n.name && !n.from && !n.children.some((c) => !blank(c))) return FX_NAMES[n.fx.kind];
  return layerName(n);
}
function kindIcon(n: DNode): ReactNode {
  if (n.main) return <ComponentIcon {...icon} />;
  if (n.instance) return <DiamondIcon {...icon} />;
  if (n.slot) return <SquareDashedIcon {...icon} />;
  if (n.from) return <BoxIcon {...icon} />;
  if (n.tag === "svg") return <ShapesIcon {...icon} />;
  if (n.tag === "img" || n.tag === "picture" || n.tag === "video") return <ImageIcon {...icon} />;
  if (n.fx && !n.children.some((c) => !blank(c))) return <WaveIcon {...icon} />;
  if (/^h[1-6]$/.test(n.tag) && isTextNode(n)) return <HeadingIcon {...icon} />;
  if (n.tag === "a" && isTextNode(n)) return <LinkIcon {...icon} />;
  if (n.tag === "#text" || isTextNode(n) || mixed(n)) return <TypeIcon {...icon} />;
  if (n.tag === "input" || n.tag === "textarea" || n.tag === "select") return <TextCursorInputIcon {...icon} />;
  if (n.tag === "hr") return <MinusIcon {...icon} />;
  const d = n.style.display ?? "";
  if (d.includes("grid")) return <LayoutGridIcon {...icon} />;
  if (d.includes("flex")) return (n.style["flex-direction"] ?? "row").startsWith("column") ? <StretchHorizontalIcon {...icon} /> : <StretchVerticalIcon {...icon} />;
  return <SquareIcon {...icon} />;
}
/** What of an element is listed: nothing of a drawing or of what holds only its own words, and never the space between two tags. */
const listed = (n: DNode): DNode[] => (n.tag === "svg" || n.tag === "select" || VOID.has(n.tag) || isTextNode(n) ? [] : n.children.filter((c) => !blank(c)));
/** Whether something can be put in it. */
const holds = (n: DNode): boolean => n.tag !== "#text" && n.tag !== "svg" && n.tag !== "select" && n.tag !== "textarea" && !VOID.has(n.tag) && !isTextNode(n);

/** What was last copied from the menu, whole. */
let copied: { html: string; text: string } | null = null;

/** Held where it was put, out of the flow of what is around it. */
const FREE = <span className="dz-layers__free" role="img" aria-label="Placed freely" title="Placed freely"><MoveIcon size={12} strokeWidth={1.75} /></span>;
const isFree = (n: DNode) => n.style.position === "absolute" || n.style.position === "fixed";

/** Rows by element, one lot for what shows and one for what is in something hidden. */
const rowsOf = [new WeakMap<DNode, TreeNode>(), new WeakMap<DNode, TreeNode>()] as const;
function rowOf(n: DNode, inHidden: boolean): TreeNode {
  const dim = inHidden || !!n.hidden;
  const had = rowsOf[dim ? 1 : 0].get(n);
  if (had) return had;
  const kids = listed(n).map((c) => rowOf(c, dim));
  const row: TreeNode = { id: n.id, label: rowName(n), icon: kindIcon(n), ...(dim ? { dim } : {}), ...(isFree(n) ? { meta: FREE } : {}), ...(kids.length ? { children: kids } : {}) };
  rowsOf[dim ? 1 : 0].set(n, row);
  return row;
}

/** What a row stands for. `node` of a frame's row is its root; the root itself has no row of its own. */
interface Spot {
  id: string;
  kind: "design" | "frame" | "node" | "words";
  frame?: DesignFrame;
  node?: DNode;
  /** The row above it in the tree. */
  up: string | null;
  depth: number;
}
/** Every row there could be, by id. */
function spotsOf(doc: DesignDoc): Map<string, Spot> {
  const out = new Map<string, Spot>([[TOP, { id: TOP, kind: "design", up: null, depth: 0 }]]);
  for (const frame of doc.frames) {
    out.set(frame.id, { id: frame.id, kind: "frame", frame, node: frame.root, up: TOP, depth: 1 });
    const go = (n: DNode, up: string, depth: number) => {
      for (const c of listed(n)) {
        if (out.has(c.id)) continue;
        out.set(c.id, { id: c.id, kind: c.tag === "#text" ? "words" : "node", frame, node: c, up, depth });
        go(c, c.id, depth + 1);
      }
    };
    go(frame.root, frame.id, 2);
  }
  return out;
}
/** The element a row is about on the board: loose words are their parent's. */
const elementOf = (s: Spot | undefined, spots: Map<string, Spot>): DNode | undefined => (s?.kind === "words" ? spots.get(s.up!)?.node : s?.node);
/** The rows a selection is. A frame's root is its frame. */
function rowsFor(sel: DesignSelection, doc: DesignDoc): string[] {
  if (!sel.frame) return [];
  if (!sel.nodes.length) return framesOf(sel).filter((id) => doc.frames.some((f) => f.id === id));
  return sel.nodes.map((id) => (doc.frames.find((f) => f.root.id === id)?.id ?? id));
}

// ── Actions ──

/** Loose words are changed where they are, and keep the space on either side that holds them off their neighbours. */
function setWords(doc: DesignDoc, id: string, words: string): DesignDoc {
  const frame = doc.frames.find((f) => pathTo(f.root, id).length);
  if (!frame) return doc;
  const put = (n: DNode): DNode => ({ ...n, text: `${/^\s*/.exec(n.text ?? "")![0]}${words}${/\s*$/.exec(n.text ?? "")![0]}` });
  return { ...doc, frames: doc.frames.map((f) => (f === frame ? { ...f, root: mapNode(f.root, id, put) } : f)) };
}
/** Frames in another place in the order, together and as they were among themselves. */
function reorder(doc: DesignDoc, ids: readonly string[], before: number): DesignDoc {
  const go = doc.frames.filter((f) => ids.includes(f.id));
  const next = [...doc.frames.slice(0, before).filter((f) => !go.includes(f)), ...go, ...doc.frames.slice(before).filter((f) => !go.includes(f))];
  return next.every((f, i) => f === doc.frames[i]) ? doc : { ...doc, frames: next };
}
/** Only the rows called something like it, in what they are in. The same rows when nothing is looked for. */
function found(rows: TreeNode[], q: string, open: string[]): TreeNode[] {
  return rows.flatMap((r) => {
    const kids = r.children ? found(r.children, q, open) : [];
    if (kids.length) open.push(r.id);
    if (!kids.length && !matches(q, r.label)) return [];
    const { children: _, ...rest } = r;
    return [kids.length ? { ...rest, children: kids } : rest];
  });
}
export function newFrame(ed: DesignEditor): void {
  const id = designId("f");
  ed.edit("adding a frame", (d) => addFrame(d, { id }).doc, { select: { frame: id, nodes: [] } });
}

// ── Dragging ──

interface Drop {
  /** Into this parent, before the child at `at`; a frame's row moves among the frames instead. */
  parent: string | null;
  at: number;
  /** The line: under which row (its index), how far in; or the row it goes into. */
  line?: { y: number; depth: number };
  into?: number;
}

export function Layers({ ed }: PanelProps) {
  const now = useRef(ed);
  now.current = ed;
  const { doc, sel, hover } = ed;
  const add = useCallback(() => newFrame(now.current), []);
  // Something is being drawn for it now, on the board: there is about to be one.
  if (!doc.frames.length && ed.shown.frames.length) return <div className="dz-layers" />;
  if (!doc.frames.length) {
    return (
      <div className="dz-layers dz-layers--empty">
        <EmptyState bare icon={<FrameIcon {...icon} />} title="No frames yet" action={<Button size="sm" variant="secondary" onClick={add}>Add a frame</Button>} />
      </div>
    );
  }
  return <LayerTree key={doc.id} now={now} doc={doc} sel={sel} hover={hover} />;
}

/** The tree itself, drawn again only when the design, the selection or the hover changes, not at each step of a zoom. */
const LayerTree = memo(function LayerTree({ now, doc, sel, hover }: { now: { current: DesignEditor }; doc: DesignDoc; sel: DesignSelection; hover: string | null }) {
  const scroller = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  /** Opened or closed by hand (or to show the selection); every other branch is as it starts. */
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [naming, setNaming] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const looking = q.trim();

  const spots = useMemo(() => spotsOf(doc), [doc]);
  const whole = useMemo<TreeNode[]>(
    () => [{
      id: TOP,
      label: doc.name || "Design",
      icon: <BoxIcon {...icon} />,
      meta: `${doc.frames.length} ${doc.frames.length === 1 ? "frame" : "frames"}`,
      children: doc.frames.map((f) => {
        const root = rowOf(f.root, false);
        return { id: f.id, label: f.name || "Frame", icon: f.root.main || f.root.instance ? kindIcon(f.root) : <FrameIcon {...icon} />, ...(root.dim ? { dim: true } : {}), ...(root.children ? { children: root.children } : {}) };
      }),
    }],
    [doc.name, doc.frames],
  );
  const [items, hits] = useMemo<[TreeNode[], ReadonlySet<string> | null]>(() => {
    if (!looking) return [whole, null];
    const open: string[] = [];
    const rows = found(whole[0]!.children ?? [], looking, open);
    return [rows.length ? [{ ...whole[0]!, meta: undefined, children: rows }] : [], new Set([TOP, ...open])];
  }, [whole, looking]);
  /** The design starts open, and its first frame; another opens as something in it is picked, or by hand. */
  const opens = useCallback((s: Spot) => hits?.has(s.id) ?? turned.get(s.id) ?? (s.kind === "design" || s.id === doc.frames[0]?.id), [hits, turned, doc.frames]);
  const { expanded, shown } = useMemo(() => {
    const expanded: string[] = [];
    const shown: Spot[] = [];
    const go = (rows: readonly TreeNode[]) => {
      for (const r of rows) {
        const s = spots.get(r.id);
        if (!s) continue;
        shown.push(s);
        if (r.children && opens(s)) {
          expanded.push(r.id);
          go(r.children);
        }
      }
    };
    go(items);
    return { expanded, shown };
  }, [items, spots, opens]);
  const turn = useCallback((ids: Iterable<string>, open: boolean) => {
    setTurned((was) => {
      const next = new Map(was);
      let changed = false;
      for (const id of ids) if (next.get(id) !== open) next.set(id, open), (changed = true);
      return changed ? next : was;
    });
  }, []);
  const onExpandedChange = useCallback(
    (next: string[]) => {
      const to = new Set(next);
      const was = new Set(expanded);
      turn(next.filter((id) => !was.has(id)), true);
      turn(expanded.filter((id) => !to.has(id)), false);
    },
    [expanded, turn],
  );

  // What is picked opens the tree to it and comes into view; so does moving it somewhere else.
  const picked = useMemo(() => rowsFor(sel, doc), [sel, doc]);
  const above = useMemo(() => {
    const ids: string[] = [];
    for (const id of picked) for (let up = spots.get(id)?.up; up; up = spots.get(up)?.up) if (!ids.includes(up)) ids.push(up);
    return ids.join(" ");
  }, [picked, spots]);
  const first = picked[0] ?? null;
  useEffect(() => {
    if (above) turn(above.split(" "), true);
  }, [above, first, turn]);

  // The board's hover lights its row, or the nearest one above it that shows.
  const lit = useMemo(() => {
    if (over) return over;
    if (!hover) return null;
    const isOpen = new Set(expanded);
    let at: string | null = doc.frames.find((f) => f.root.id === hover)?.id ?? (spots.has(hover) ? hover : null);
    for (let up = at && spots.get(at)?.up; up; up = spots.get(up)?.up ?? null) if (!isOpen.has(up)) at = up;
    return at === TOP ? null : at;
  }, [over, hover, doc.frames, spots, expanded]);

  /** The latest of everything a handler needs, so handlers stay the same ones from draw to draw. */
  const live = useRef({ spots, shown, picked, expanded, still: !!looking });
  live.current = { spots, shown, picked, expanded, still: !!looking };

  const hovers = useCallback((id: string | null) => {
    setOver(id);
    const { spots } = live.current;
    now.current.setHover((id && elementOf(spots.get(id), spots)?.id) || null);
  }, [now]);
  // Left behind (another tab, a folded panel), it lets go of the board's hover.
  useEffect(() => () => hovers(null), [hovers]);

  /** The selection that picking a row makes. */
  const selectionOf = useCallback((id: string): DesignSelection => {
    const { spots } = live.current;
    const s = spots.get(id);
    if (!s?.frame) return NOTHING;
    if (s.kind === "frame") return { frame: s.frame.id, nodes: [] };
    if (s.kind === "words") return selectionOf(s.up!);
    return { frame: s.frame.id, nodes: [s.id] };
  }, []);
  /** Shift was down as a row was pressed, and the row the last press without it was on. */
  const shifted = useRef(false);
  const from = useRef<string | null>(null);
  const pick = useCallback((id: string, _row: TreeNode, how: TreePick) => {
    const ed = now.current;
    const { spots, shown, picked } = live.current;
    const one = selectionOf(id);
    const within = (a: string, b: string) => {
      for (let up: string | null | undefined = spots.get(a)?.up; up; up = spots.get(up)?.up) if (up === b) return true;
      return false;
    };
    const kind = spots.get(id)?.kind;
    const start = from.current !== null && picked.includes(from.current) ? from.current : (picked.at(-1) ?? null);
    if (!shifted.current || !how.add) from.current = id;
    if (!how.add || !one.frame || !start || (kind === "frame") !== (spots.get(start)?.kind === "frame")) return ed.select(one);
    let rows: string[];
    if (shifted.current) {
      // Shift: every row from there to here.
      const [a, b] = [start, id].map((x) => shown.findIndex((s) => s.id === x)).sort((x, y) => x - y) as [number, number];
      if (a < 0) return ed.select(one);
      rows = shown.slice(a, b + 1).filter((s) => s.kind === (kind === "frame" ? "frame" : "node")).map((s) => s.id);
      // Of something and what is in it, what holds the other; but for the row pressed, which is always one.
      rows = rows.filter((x) => !within(id, x) && !within(start, x));
      const all = new Set(rows);
      const held = (x: string) => {
        for (let up = spots.get(x)?.up; up; up = spots.get(up)?.up) if (all.has(up)) return true;
        return false;
      };
      rows = rows.filter((x) => !held(x));
    } else {
      // ⌘ or Ctrl: this one too, or no longer. Never something together with what is in it: the two can't be moved or taken away as two things.
      const it = one.nodes[0] ?? one.frame;
      rows = picked.includes(it) ? picked.filter((x) => x !== it) : [...picked.filter((x) => !within(x, it) && !within(it, x)), it];
    }
    if (!rows.length) return ed.select(NOTHING);
    if (kind === "frame") return ed.select({ frame: rows.includes(id) ? id : rows.at(-1)!, nodes: [], ...(rows.length > 1 ? { frames: rows } : {}) });
    ed.select({ frame: spots.get(rows.includes(ed.sel.nodes[0]!) ? ed.sel.nodes[0]! : rows[0]!)?.frame?.id ?? one.frame, nodes: rows });
  }, [now, selectionOf]);

  const focusRow = useCallback((id: string) => {
    requestAnimationFrame(() => wrap.current?.querySelector<HTMLElement>(`[role="treeitem"][data-id="${id}"]`)?.focus({ preventScroll: true }));
  }, []);
  const rename = useCallback((id: string, to: string | null, byKey: boolean) => {
    setNaming(null);
    if (byKey) focusRow(id);
    const s = live.current.spots.get(id);
    if (to === null || !s) return;
    const name = to.trim().replace(/\s+/g, " ").slice(0, 80);
    const ed = now.current;
    if (s.kind === "design") {
      if (name && name !== ed.doc.name) ed.edit("renaming the design", (d) => ({ ...d, name }));
    } else if (s.kind === "frame") {
      if (name && name !== s.frame!.name) ed.edit("renaming", (d) => setFrame(d, id, { name }));
    } else if (s.kind === "words") {
      if (to.trim() && to.trim() !== s.node!.text?.trim()) ed.edit("changing words", (d) => setWords(d, id, to.trim()));
    } else if (name !== rowName(s.node!)) {
      // Emptied, it goes back to being called what it is.
      ed.edit("renaming", (d) => setFlags(d, [id], { name }));
    }
  }, [now, focusRow]);

  // Asked for by a key, from anywhere on the page.
  useEffect(() => onLayersAsk((a) => {
    if (a.t === "close") return setQ(""), setTurned(new Map([...live.current.spots.keys()].map((id) => [id, id === TOP])));
    const { spots } = live.current;
    const id = spots.has(a.id) ? a.id : now.current.doc.frames.find((f) => f.root.id === a.id || pathTo(f.root, a.id).length)?.id;
    if (!id) return;
    setQ("");
    const up: string[] = [];
    for (let x = spots.get(id)?.up; x; x = spots.get(x)?.up) up.push(x);
    turn(up, true);
    setNaming(id);
  }), [now, turn]);

  /** The rows an action is for: all that is picked when the row is one of them, else that row alone. */
  const about = useCallback((id: string): Spot[] => {
    const { spots, picked } = live.current;
    const own = spots.get(id)?.kind === "words" ? id : null;
    return (own ? [own] : picked.includes(id) ? picked : [id]).map((x) => spots.get(x)).filter((s): s is Spot => !!s);
  }, []);
  /** The elements to hide, lock, group: a frame is its root. */
  const flag = useCallback((rows: Spot[], patch: { hidden?: boolean; locked?: boolean }) => {
    const label = patch.hidden !== undefined ? (patch.hidden ? "hiding" : "showing") : patch.locked ? "locking" : "unlocking";
    now.current.edit(label, (d) => setFlags(d, rows.flatMap((s) => (s.node ? [s.node.id] : [])), patch));
  }, [now]);
  const erase = useCallback((rows: Spot[]) => {
    const { spots } = live.current;
    const frame = rows[0]?.frame;
    if (!frame) return;
    const sel: DesignSelection = { frame: frame.id, nodes: rows[0]!.kind === "frame" ? [] : rows.map((s) => s.id), ...(rows[0]!.kind === "frame" && rows.length > 1 ? { frames: rows.map((s) => s.id) } : {}) };
    const next = rows.length === 1 && rows[0]!.up !== TOP && rows[0]!.kind !== "words" && spots.has(rows[0]!.up!) ? selectionOf(rows[0]!.up!) : NOTHING;
    now.current.edit("deleting", (d) => removeAll(d, sel), { select: next });
  }, [now, selectionOf]);
  const step = useCallback((rows: Spot[], by: -1 | 1) => {
    if (rows[0]?.kind === "frame") {
      const ids = rows.map((s) => s.id);
      now.current.edit("reordering", (d) => {
        const all = d.frames.flatMap((f, i) => (ids.includes(f.id) ? [i] : []));
        return by < 0 ? (all[0]! > 0 ? reorder(d, ids, all[0]! - 1) : d) : all.at(-1)! < d.frames.length - 1 ? reorder(d, ids, all.at(-1)! + 2) : d;
      });
    } else if (rows[0]?.node) {
      now.current.edit("reordering", (d) => shift(d, rows.map((s) => s.id), by));
    }
  }, [now]);

  /** Cut, copy and paste are the board's, which hears them on a row as well: from the menu it is told of them here, and the clipboard is written and read around it. */
  const clip = useCallback((what: "cut" | "copy" | "paste", id: string) => {
    const at = (type: string, held: DataTransfer) => {
      const row = wrap.current?.querySelector<HTMLElement>(`[role="treeitem"][data-id="${id}"]`);
      row?.focus({ preventScroll: true });
      const e = new ClipboardEvent(type, { clipboardData: held, bubbles: true, cancelable: true });
      row?.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const go = async () => {
      const held = new DataTransfer();
      if (what !== "paste") {
        if (!at(what, held)) return;
        const [html, text] = [held.getData("text/html"), held.getData("text/plain")];
        copied = { html, text };
        const put = (type: string, s: string) => ({ [type]: new Blob([s], { type }) });
        return navigator.clipboard.write([new ClipboardItem({ ...put("text/html", html), ...put("text/plain", text) })]).catch(() => now.current.say("It couldn’t be copied: the clipboard was refused.", { tone: "bad" }));
      }
      try {
        // Whole where the browser allows it: it would otherwise take out what Friday wrote in it.
        const items = await (navigator.clipboard.read as (o?: object) => Promise<ClipboardItem[]>).call(navigator.clipboard, { unsanitized: ["text/html"] });
        for (const item of items) {
          for (const type of item.types) {
            const b = await item.getType(type);
            if (type.startsWith("text/")) held.setData(type, await b.text());
            else if (type.startsWith("image/") && !item.types.includes("text/html")) held.items.add(new File([b], "Picture", { type }));
          }
        }
        if (copied && held.getData("text/plain") === copied.text) held.setData("text/html", copied.html);
      } catch {
        return now.current.say(`Press ${shortcut("⌘V")} to paste.`);
      }
      at("paste", held);
    };
    // Once the menu is gone, and has given the focus back.
    setTimeout(() => void go(), 30);
  }, [now]);
  const menu = useCallback((target: HTMLElement): ContextMenuItem[] => {
    const ed = now.current;
    const id = target.closest<HTMLElement>("[data-id]")?.dataset.id ?? TOP;
    const rows = about(id);
    const s = rows[0];
    if (!s) return [];
    if (s.kind === "design") {
      return [
        { label: "Add a frame", icon: <PlusIcon {...icon} />, onSelect: () => newFrame(ed) },
        { label: "Rename", icon: <PencilIcon {...icon} />, onSelect: () => setNaming(TOP) },
      ];
    }
    if (s.kind === "words") {
      return [
        { label: "Change words", icon: <PencilIcon {...icon} />, onSelect: () => setNaming(id) },
        { label: "Delete", icon: <Trash2Icon {...icon} />, danger: true, divider: true, onSelect: () => erase(rows) },
      ];
    }
    const { doc } = ed;
    // Of the rows it is about: the one it opened on is picked only once it is open.
    const ids = rows.map((r) => r.id);
    const sel: DesignSelection = s.kind === "frame" ? { frame: s.id, nodes: [], ...(ids.length > 1 ? { frames: ids } : {}) } : { frame: s.frame!.id, nodes: ids };
    const act = (label: string, cmd: BoardCommand, glyph: ReactNode, more: Partial<ContextMenuItem> = {}): ContextMenuItem => ({ label, shortcut: keysOn(cmd), icon: glyph, onSelect: () => runCommand(cmd), ...more });
    const one = rows.length === 1 ? s : null;
    const node = s.kind === "node";
    const hidden = rows.every((r) => r.node!.hidden);
    const locked = rows.every((r) => r.node!.locked);
    const code = (label: string, kind: CodeKind): ContextMenuItem => ({ label, onSelect: () => copyText(codeOf(s.node!, kind, { name: node ? layerName(s.node!) : s.frame!.name, doc, assets: ed.assets }), "Code copied") });
    const source = sourceOf(doc, sel);
    const resets = resetsOf(doc, sel).length > 0;
    const parts: ContextMenuItem[] = [
      ...(canMake(doc, sel) ? [act(rows.length > 1 && !node ? "Make components" : "Make a component", "makePart", <ComponentIcon {...icon} />)] : []),
      ...(source ? [act("Go to its component", "goToPart", <LocateIcon {...icon} />)] : []),
      ...(resets ? [act("Reset to its component", "resetPart", <RotateCcwIcon {...icon} />)] : []),
      ...(instancesPicked(doc, sel).length ? [act("Detach from its component", "detachPart", <UnlinkIcon {...icon} />)] : []),
    ];
    if (parts[0]) parts[0].divider = true;
    return [
      { label: "Ask for a change", icon: <MessageSquareIcon {...icon} />, shortcut: keysOn("chat"), onSelect: () => setTimeout(() => runCommand("chat"), 30) },
      ...(one ? [{ label: "Rename", icon: <PencilIcon {...icon} />, shortcut: "F2", onSelect: () => setNaming(id) }] : []),
      { label: "Cut", icon: <ScissorsIcon {...icon} />, shortcut: shortcut("⌘X"), divider: true, onSelect: () => clip("cut", id) },
      { label: "Copy", icon: <CopyIcon {...icon} />, shortcut: shortcut("⌘C"), onSelect: () => clip("copy", id) },
      { label: "Paste", icon: <ClipboardPasteIcon {...icon} />, shortcut: shortcut("⌘V"), onSelect: () => clip("paste", id) },
      act("Duplicate", "duplicate", <CopyPlusIcon {...icon} />),
      ...parts,
      ...(node
        ? [
            ...(rows.every((r) => r.up === s.up) ? [act("Group", "group", <GroupIcon {...icon} />, { divider: true })] : []),
            ...(one && holds(s.node!) && s.node!.children.length ? [act("Ungroup", "ungroup", <UngroupIcon {...icon} />)] : []),
            act("Bring to front", "toFront", <BringToFrontIcon {...icon} />, { divider: true }),
            act("Bring forward", "forward", <ArrowUpToLineIcon {...icon} />),
            act("Send back", "back", <ArrowDownToLineIcon {...icon} />),
            act("Send to back", "toBack", <SendToBackIcon {...icon} />),
            ...(one
              ? [{
                  label: "Make its own frame",
                  icon: <SquareArrowOutUpRightIcon {...icon} />,
                  onSelect: () => {
                    const made = lift(now.current.doc, s.id);
                    if (!made.frame) return;
                    now.current.edit("adding a frame", () => made.doc, { select: { frame: made.frame, nodes: [] } });
                    setTimeout(() => runCommand("fitAll"), 60);
                  },
                }]
              : []),
          ]
        : []),
      ...(one
        ? [
            { label: "Copy code", icon: <CodeXmlIcon {...icon} />, divider: true, submenu: [code("React", "react"), code("HTML", "html"), code("Tailwind", "tailwind")] },
          ]
        : []),
      { label: "Use in a thread", icon: <SendIcon {...icon} />, divider: !one, onSelect: () => void dispatchEvent(new CustomEvent("friday:design-use", { detail: node ? { nodes: rows.map((r) => r.id) } : { frames: rows.map((r) => r.frame!.id) } })) },
      { label: hidden ? "Show" : "Hide", icon: hidden ? <EyeIcon {...icon} /> : <EyeOffIcon {...icon} />, shortcut: keysOn("hide"), divider: true, onSelect: () => flag(rows, { hidden: !hidden }) },
      { label: locked ? "Unlock" : "Lock", icon: locked ? <LockOpenIcon {...icon} /> : <LockIcon {...icon} />, shortcut: keysOn("lock"), onSelect: () => flag(rows, { locked: !locked }) },
      { label: "Delete", icon: <Trash2Icon {...icon} />, danger: true, divider: true, shortcut: IS_MAC ? "⌫" : "Del", onSelect: () => erase(rows) },
    ];
  }, [now, about, erase, flag, clip]);
  /** The menu is about the row it opened on, so that row is picked, as a press would. */
  const onMenu = useCallback((open: boolean, target: HTMLElement | null) => {
    const id = open ? target?.closest<HTMLElement>("[data-id]")?.dataset.id : undefined;
    if (id && !live.current.picked.includes(id)) now.current.select(selectionOf(id));
  }, [now, selectionOf]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const row = e.target as HTMLElement;
    shifted.current = e.shiftKey;
    if (row.getAttribute("role") !== "treeitem") return;
    const id = row.dataset.id!;
    const s = spots.get(id);
    let mine = true;
    if (e.key === "F2" && !e.metaKey && !e.ctrlKey && !e.altKey) setNaming(id);
    else if ((e.key === "Delete" || e.key === "Backspace") && !e.altKey && s?.frame) {
      // The row above takes the focus, or the one below when it was the first.
      const at = shown.findIndex((x) => x.id === id);
      erase(about(id));
      focusRow(shown[at - 1]?.id ?? TOP);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && s?.frame && s.kind !== "words") {
      step(about(id), e.key === "ArrowUp" ? -1 : 1);
      focusRow(id);
    } else mine = false;
    if (mine) e.preventDefault();
    // What the tree took (arrows, Space, Enter) is not also the board's: an arrow there nudges, Space is the hand.
    if (mine || e.defaultPrevented) e.stopPropagation();
  };

  const onPointerDown = useDrag({ now, live, wrap, scroller, line, turn, hovers, selectionOf });

  const actions = useCallback((row: TreeNode, on: boolean): ReactNode => {
    const s = live.current.spots.get(row.id);
    const n = s?.kind === "frame" || s?.kind === "node" ? s.node! : null;
    // With a finger there is no hovering: the row picked has them.
    if (!on && NO_HOVER?.matches && live.current.picked.includes(row.id)) on = true;
    if (!n || !(on || n.hidden || n.locked)) return null;
    const act = (label: string, glyph: ReactNode, patch: { hidden?: boolean; locked?: boolean }) => (
      <Tooltip content={label} side="top">
        <IconButton size="sm" label={`${label} ${row.label}`} title="" icon={glyph} tabIndex={on ? 0 : -1} onClick={() => flag([s!], patch)} />
      </Tooltip>
    );
    return (
      <>
        {(on || n.locked) && act(n.locked ? "Unlock" : "Lock", n.locked ? <LockIcon {...icon} size={14} /> : <LockOpenIcon {...icon} size={14} />, { locked: !n.locked })}
        {(on || n.hidden) && act(n.hidden ? "Show" : "Hide", n.hidden ? <EyeOffIcon {...icon} size={14} /> : <EyeIcon {...icon} size={14} />, { hidden: !n.hidden })}
      </>
    );
    // The rows' flags are in `items`, which draws the tree again when one changes.
  }, [flag]);
  const nameSlot = useCallback((row: TreeNode): ReactNode => {
    if (row.id !== naming) return null;
    const s = live.current.spots.get(row.id);
    const from = s?.kind === "design" ? now.current.doc.name : s?.kind === "frame" ? s.frame!.name : s?.kind === "words" ? (s.node!.text ?? "").trim() : row.label;
    return <NameField key={row.id} from={from} onDone={(to, byKey) => rename(row.id, to, byKey)} />;
  }, [naming, now, rename]);

  return (
    <ContextMenu items={menu} aria-label="Layer" onOpenChange={onMenu}>
      <div
        ref={wrap}
        className="dz-layers"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => ((shifted.current = e.shiftKey), onPointerDown(e))}
        onPointerOver={(e) => {
          if (e.pointerType === "touch") return;
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id ?? null;
          if (id !== over) hovers(id);
        }}
        onPointerLeave={() => over && hovers(null)}
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("[data-id], button, input")) now.current.select(NOTHING);
        }}
        onDoubleClick={(e) => {
          const el = e.target as HTMLElement;
          const id = el.closest(".ui-tvc__row") && !el.closest(".ui-tvc__chev, button, input") ? el.closest<HTMLElement>("[data-id]")?.dataset.id : undefined;
          if (id) setNaming(id);
        }}
      >
        <TextField
          className="dz-parts__find"
          size="sm"
          aria-label="Search layers"
          placeholder="Search"
          prefix={<SearchIcon size={14} strokeWidth={1.75} />}
          clearable
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
            if (e.nativeEvent.isComposing) return;
            // Down goes to what was found; Escape, with nothing to clear, to the list.
            const rows = e.key === "ArrowDown" || e.key === "Enter" || (e.key === "Escape" && !q) ? wrap.current?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]') : null;
            if (rows) e.preventDefault(), rows.focus();
          }}
        />
        <ScrollArea className="dz-layers__scroll" viewportRef={scroller}>
          <div className="dz-layers__in">
            <TreeView
              aria-label="Layers"
              items={items}
              expanded={expanded}
              onExpandedChange={onExpandedChange}
              selectedIds={picked}
              onSelect={pick}
              rowOpens={false}
              typeahead={false}
              within={scroller}
              reveal={first}
              lit={lit}
              nameSlot={nameSlot}
              actions={actions}
            />
            {looking && !items.length && <p className="dz-parts__none" role="status">Nothing called “{looking}”</p>}
            <div ref={line} className="dz-drop" hidden aria-hidden="true" />
          </div>
        </ScrollArea>
      </div>
    </ContextMenu>
  );
});

/** While something is dragged from this panel the pointer passes over frames as over anything else: the board is one, and would take it. */
export const passFrames = (on: boolean) => document.documentElement.toggleAttribute("data-dz-drag", on);

/** A row's name while it is changed: Enter or leaving it keeps what is there, Escape doesn't. */
export function NameField({ from, onDone }: { from: string; onDone: (to: string | null, byKey: boolean) => void }) {
  const [text, setText] = useState(from);
  const done = useRef(false);
  const end = (to: string | null, byKey: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(to, byKey);
  };
  return (
    <TextField
      size="sm"
      className="dz-rename"
      aria-label="Name"
      autoFocus
      autoComplete="off"
      spellCheck={false}
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => end(text, false)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // Typing is the field's alone, not the tree's or the board's; the app's own shortcuts still work.
        if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") e.preventDefault(), end(text, true);
        else if (e.key === "Escape") e.preventDefault(), end(null, true);
      }}
    />
  );
}

/**
 * Dragging rows, with the mouse or a pen (a finger scrolls, and holds for the menu): a line shows where they would go, a ring what
 * they would go into. Nothing is drawn again while the pointer moves, only the line's own style.
 */
function useDrag({ now, live, wrap, scroller, line, turn, hovers, selectionOf }: {
  now: { current: DesignEditor };
  /** still: only some rows are listed, so there is no saying where between them something would go. */
  live: { current: { spots: Map<string, Spot>; shown: Spot[]; picked: string[]; expanded: string[]; still: boolean } };
  wrap: { current: HTMLDivElement | null };
  scroller: { current: HTMLDivElement | null };
  line: { current: HTMLDivElement | null };
  turn: (ids: Iterable<string>, open: boolean) => void;
  hovers: (id: string | null) => void;
  selectionOf: (id: string) => DesignSelection;
}) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback((down: ReactPointerEvent) => {
    const el = down.target as HTMLElement;
    const id = el.closest(".ui-tvc__row") ? el.closest<HTMLElement>("[data-id]")?.dataset.id : undefined;
    if (!id || live.current.still || down.button !== 0 || down.ctrlKey || down.pointerType === "touch" || el.closest("button, input, .ui-tvc__chev")) return;
    const start = live.current.spots.get(id);
    if (!start?.frame || start.kind === "words" || start.node!.locked) return;
    stop.current?.();
    let moving: Spot[] | null = null;
    let drop: Drop | null = null;
    let at = { x: down.clientX, y: down.clientY };
    let raf = 0;
    let wait: { id: string; since: number } | null = null;
    /** Since when it has been held at an edge. */
    let edge = 0;

    const tree = () => wrap.current!.querySelector<HTMLElement>(".ui-tvc")!;
    const show = (d: Drop | null, h: number) => {
      const mark = line.current;
      if (!mark) return;
      mark.hidden = !d || (!d.line && d.into === undefined);
      if (!d || mark.hidden) return;
      const css = getComputedStyle(tree());
      const px = (v: string, or: number) => parseFloat(css.getPropertyValue(v)) || or;
      mark.dataset.into = d.into === undefined ? "" : "yes";
      const inset = d.line ? px("--ui-tvc-pad", 6) + d.line.depth * px("--ui-tvc-indent", 16) + px("--ui-tvc-chev", 16) : 0;
      mark.style.insetInlineStart = `${inset}px`;
      mark.style.transform = `translateY(${(d.into ?? d.line!.y) * h - (d.line ? 1 : 0)}px)`;
      mark.style.height = d.line ? "" : `${h}px`;
    };
    /** Where what is moving would go, for where the pointer is. */
    const find = (rows: Spot[]): { drop: Drop | null; h: number } => {
      const { shown, spots, expanded } = live.current;
      const box = tree().getBoundingClientRect();
      const h = box.height / Math.max(1, shown.length);
      const y = (at.y - box.top) / h;
      const i = Math.min(shown.length - 1, Math.max(0, Math.floor(y)));
      const part = Math.min(1, Math.max(0, y - i));
      const on = shown[i];
      if (!on) return { drop: null, h };
      const frames = now.current.doc.frames;
      if (rows[0]!.kind === "frame") {
        // Among the frames: before or after the one the pointer is in, whichever half of its rows it is on.
        const k = on.frame ? frames.indexOf(frames.find((f) => f.id === on.frame!.id)!) : 0;
        const from = shown.findIndex((s) => s.id === frames[k]?.id);
        const to = k + 1 < frames.length ? shown.findIndex((s) => s.id === frames[k + 1]!.id) : shown.length;
        if (k < 0 || from < 0) return { drop: null, h };
        const after = on.kind !== "design" && y > (from + to) / 2;
        return { drop: { parent: null, at: after ? k + 1 : k, line: { y: after ? to : from, depth: 1 } }, h };
      }
      const lost = new Set(rows.map((s) => s.id));
      const inside = (s: Spot) => {
        for (let up: string | null = s.id; up; up = spots.get(up)?.up ?? null) if (lost.has(up)) return true;
        return false;
      };
      if (on.kind === "design") return { drop: null, h };
      const open = expanded.includes(on.id);
      const into = on.kind !== "words" && holds(on.node!) && !inside(on);
      const kids = (s: Spot) => s.node!.children;
      if (into && (on.kind === "frame" || (part >= 0.25 && part <= 0.75))) {
        // Low on an open one, it goes first, where the line can say so; otherwise last.
        if (open && part > 0.75) return { drop: { parent: on.node!.id, at: 0, line: { y: i + 1, depth: on.depth + 1 } }, h };
        return { drop: { parent: on.node!.id, at: kids(on).length, into: i }, h };
      }
      if (on.kind === "frame") return { drop: null, h };
      if (into && open && part > 0.75) return { drop: { parent: on.node!.id, at: 0, line: { y: i + 1, depth: on.depth + 1 } }, h };
      const before = part < 0.5;
      let beside = on;
      if (!before) {
        // Under the last row of something: how far left the pointer is says how far out it goes.
        const css = getComputedStyle(tree());
        const step = parseFloat(css.getPropertyValue("--ui-tvc-indent")) || 16;
        const deep = Math.floor((at.x - box.left - (parseFloat(css.getPropertyValue("--ui-tvc-pad")) || 6)) / step) - 1;
        while (beside.depth > 2 && deep < beside.depth) {
          const up = spots.get(beside.up!)!;
          const last = listed(up.node!).at(-1);
          if (last?.id !== beside.id || up.kind !== "node") break;
          beside = up;
        }
      }
      const parent = spots.get(beside.up!);
      if (!parent?.node || inside(parent)) return { drop: null, h };
      const k = kids(parent).findIndex((c) => c.id === beside.id);
      if (k < 0) return { drop: null, h };
      return { drop: { parent: parent.node.id, at: before ? k : k + 1, line: { y: before ? i : i + 1, depth: beside.depth } }, h };
    };
    const look = () => {
      raf = 0;
      if (!moving) return;
      const { drop: d, h } = find(moving);
      drop = d;
      show(d, h);
      // Held over a closed one, it opens.
      const on = d?.into === undefined ? undefined : live.current.shown[d.into];
      if (on && !live.current.expanded.includes(on.id) && listed(on.node!).length) {
        if (wait?.id !== on.id) wait = { id: on.id, since: performance.now() };
        else if (performance.now() - wait.since > 650) turn([on.id], true), (wait = null);
      } else wait = null;
      // Near an edge, the list scrolls, and faster the longer it is held there: a long one is crossed in a few seconds.
      const box = scroller.current;
      if (box) {
        const r = box.getBoundingClientRect();
        const by = at.y < r.top + 28 ? at.y - r.top - 28 : at.y > r.bottom - 28 ? at.y - r.bottom + 28 : 0;
        const was = box.scrollTop;
        if (!by) edge = 0;
        else {
          edge ||= performance.now();
          box.scrollTop += Math.max(-12, Math.min(12, by / 3)) * Math.min(10, 1 + Math.max(0, performance.now() - edge - 600) / 300);
        }
        if (box.scrollTop !== was || wait) raf = requestAnimationFrame(look);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      at = { x: e.clientX, y: e.clientY };
      if (!moving) {
        if (Math.hypot(at.x - down.clientX, at.y - down.clientY) < 5) return;
        const { picked, spots } = live.current;
        // Everything picked goes along, when it is one of them; a locked one stays where it is.
        moving = (picked.includes(id) ? picked : [id]).map((x) => spots.get(x)).filter((s): s is Spot => !!s && s.kind === start.kind && !s.node!.locked);
        if (!moving.length) return end();
        // What is dragged is what is picked, so it is plain which rows go along.
        if (!picked.includes(id)) now.current.select(selectionOf(id));
        wrap.current?.setAttribute("data-dragging", "");
        passFrames(true);
        try {
          wrap.current?.setPointerCapture(e.pointerId);
        } catch { /* the pointer is already up */ }
        hovers(null);
      }
      raf ||= requestAnimationFrame(look);
    };
    const end = () => {
      stop.current = null;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", onKey, true);
      wrap.current?.removeAttribute("data-dragging");
      passFrames(false);
      if (line.current) line.current.hidden = true;
      moving = null;
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (!moving) return end();
      // Where it is let go, not where the last frame drawn had it.
      at = { x: e.clientX, y: e.clientY };
      const rows = moving;
      drop = find(rows).drop;
      end();
      // The press that ends a drag is not a click on the row it ends over.
      const swallow = (c: MouseEvent) => c.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      if (!drop) return;
      const { parent, at: to } = drop;
      const ed = now.current;
      if (!parent) return ed.edit("reordering", (d) => reorder(d, rows.map((s) => s.id), to));
      const frame = ed.doc.frames.find((f) => pathTo(f.root, parent).length);
      const ids = rows.map((s) => s.id);
      const same = frame && pathTo(frame.root, parent).at(-1)!.children;
      const k = ids.length === 1 ? (same?.findIndex((c) => c.id === ids[0]) ?? -1) : -1;
      // Put back where it was: nothing to undo.
      if (!frame || (k >= 0 && (to === k || to === k + 1))) return;
      turn([frame.root.id === parent ? frame.id : parent], true);
      ed.edit("moving", (d) => move(d, ids, parent, to), { select: { frame: frame.id, nodes: ids } });
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !moving) return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
    window.addEventListener("keydown", onKey, true);
    stop.current = end;
  }, [now, live, wrap, scroller, line, turn, hovers, selectionOf]);
}
