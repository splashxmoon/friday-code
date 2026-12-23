/**
 * What there is to put on the board: this design's own components, the project's, affectUI's, and plain shapes. A press picks one up and the next
 * press on the board sets it down; it can be dragged over; and from the keyboard Enter puts it in what is selected.
 *
 * affectUI's are drawn small from the very markup they put on the board, each in a shadow root of its own so the app's styles don't
 * reach it. The project's own can't be: nothing here runs its code. One of those goes on the board as a box that knows its file, and
 * the ask box offers to have it drawn (starters.ts).
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BoxIcon, CopyPlusIcon, EllipsisIcon, FolderIcon, HeadingIcon, ImageIcon, LayoutGridIcon, LocateIcon, MinusIcon, PencilIcon, PlusIcon, SearchIcon, ShapesIcon, StretchHorizontalIcon, StretchVerticalIcon, Trash2Icon, TypeIcon } from "lucide-react";
import { addFrame, insert, setFlags } from "../../design-ops.js";
import { designId, isTextNode, NOTHING, parentOf, pathTo, VOID, type DesignAssets, type DesignDoc, type DesignFrame, type DesignSelection, type DesignToken, type DNode } from "../../design-model.js";
import { componentsIn, instanceOf, wouldLoop } from "../../design-parts.js";
import { Button } from "@/components/affect/button";
import { Card, CardHeader } from "@/components/affect/card";
import { ContextMenu, type ContextMenuItem } from "@/components/affect/context-menu";
import { DropdownMenu } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { ScrollArea } from "@/components/affect/scroll-area";
import { Skeleton } from "@/components/affect/skeleton";
import { TextField } from "@/components/affect/text-field";
import { TreeView, type TreeNode, type TreePick } from "@/components/affect/tree-view";
import { Tooltip } from "@/components/affect/tooltip";
import { api } from "../api.js";
import { IS_MAC } from "../Shortcuts.js";
import type { Identity } from "../storage.js";
import { ConfirmDialog, type Confirmation } from "../ui.js";
import { NameField, passFrames } from "./Layers.js";
import { addLook, deletePart, goTo, makeOf, selOf } from "./left-parts.js";
import { coverHtml } from "./Shelf.js";
import { makeStarter, matches, projectBox, SHAPES, STARTERS, type Starter } from "./starters.js";
import type { DesignEditor, FoundComponent, PanelProps, Placing } from "./types.js";
import "./left.css";

const icon = { size: 16, strokeWidth: 1.5 } as const;
const SHAPE_ICONS: Record<string, ReactNode> = {
  stack: <StretchHorizontalIcon {...icon} />,
  row: <StretchVerticalIcon {...icon} />,
  grid: <LayoutGridIcon {...icon} />,
  text: <TypeIcon {...icon} />,
  heading: <HeadingIcon {...icon} />,
  picture: <ImageIcon {...icon} />,
  divider: <MinusIcon {...icon} />,
  icon: <ShapesIcon {...icon} />,
};
/** A folder's own name, whichever way its path leans. */
const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

// ── Putting it in ──

const holds = (n: DNode) => n.tag !== "#text" && n.tag !== "svg" && n.tag !== "select" && n.tag !== "textarea" && !VOID.has(n.tag) && !isTextNode(n);
/**
 * Where something added from the keyboard goes: last in what is selected, or right after it when it holds nothing. With nothing
 * selected, a frame of its own, as big as it is.
 */
export function addAt(doc: DesignDoc, sel: DesignSelection, node: DNode, label: string): { doc: DesignDoc; sel: DesignSelection } {
  const at = sel.nodes.at(-1);
  const frame = doc.frames.find((f) => (at ? pathTo(f.root, at).length > 0 : f.id === sel.frame));
  if (frame) {
    const on = at ? pathTo(frame.root, at).at(-1)! : frame.root;
    const parent = holds(on) ? on : parentOf(frame.root, on.id);
    if (parent) {
      const next = insert(doc, parent.id, [node], parent === on ? undefined : parent.children.indexOf(on) + 1);
      if (next !== doc) return { doc: next, sel: { frame: frame.id, nodes: [node.id] } };
    }
  }
  const made = addFrame(doc, { id: designId("f"), name: label, w: null, h: null, root: node });
  return { doc: made.doc, sel: { frame: made.frame.id, nodes: [] } };
}

// ── The project's own ──

interface Scan {
  components: FoundComponent[];
}
type Found = { state: "loading" } | { state: "failed"; why: string } | { state: "ready"; components: FoundComponent[] };
/** What each folder was last found to have, so the list is there at once when this is opened again. */
const scans = new Map<string, FoundComponent[]>();

function useProject(identity: Identity, folder: string | undefined): { found: Found; again: () => void } {
  const [found, setFound] = useState<Found>({ state: "loading" });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!folder) return;
    const key = `${identity.id}:${folder}`;
    const had = scans.get(key);
    setFound(had ? { state: "ready", components: had } : { state: "loading" });
    let live = true;
    api<Scan>(identity, `/api/design/scan?folder=${encodeURIComponent(folder)}${turn ? "&fresh=1" : ""}`).then(
      (r) => {
        const components = Array.isArray(r.components) ? r.components : [];
        scans.set(key, components);
        if (live) setFound({ state: "ready", components });
      },
      // With a list already there, a look that failed takes nothing away.
      (e: Error) => live && !had && setFound({ state: "failed", why: e.message || "Couldn't read that project." }),
    );
    return () => void (live = false);
  }, [identity, folder, turn]);
  return { found, again: useCallback(() => setTurn((t) => t + 1), []) };
}

const idOf = (c: FoundComponent) => `c:${c.file}#${c.name}`;
/** The project's components as a tree, by the folder they are in; one folder needs no heading. */
function treeOf(components: FoundComponent[]): { items: TreeNode[]; groups: string[]; byId: Map<string, FoundComponent> } {
  const byId = new Map<string, FoundComponent>();
  const groups = new Map<string, FoundComponent[]>();
  const names = new Map<string, number>();
  for (const c of components) {
    if (byId.has(idOf(c))) continue;
    byId.set(idOf(c), c);
    groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
    names.set(c.name, (names.get(c.name) ?? 0) + 1);
  }
  // Two of one name are told apart by their files.
  const row = (c: FoundComponent): TreeNode => ({ id: idOf(c), label: c.name, icon: <BoxIcon {...icon} />, ...(names.get(c.name)! > 1 ? { meta: baseName(c.file) } : {}) });
  if (groups.size < 2) return { items: components.length ? [...byId.values()].map(row) : [], groups: [], byId };
  const items = [...groups].map(([g, list]) => ({ id: `g:${g}`, label: g || "Other", icon: <FolderIcon {...icon} />, meta: String(list.length), children: list.map(row) }));
  return { items, groups: items.map((i) => i.id), byId };
}
/** One of the design's own, in the list. */
const PART = "p:";
/** Up to this many, every folder starts open. */
const FEW = 14;

export function Components({ ed }: PanelProps) {
  const now = useRef(ed);
  now.current = ed;
  const { identity, placing } = ed;
  const folder = ed.doc.folder;
  const [q, setQ] = useState("");
  const { found, again } = useProject(identity, folder);
  const scroller = useRef<HTMLDivElement>(null);
  /** Which row or tile what is being placed came from. */
  const [held, setHeld] = useState<{ key: string; placing: Placing } | null>(null);
  const on = held && held.placing === placing ? held.key : null;

  const [naming, setNaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const parts = useMemo(() => componentsIn(ed.doc).filter((c) => matches(q, c.name, "component")), [ed.doc, q]);

  const own = useMemo(() => {
    const all = found.state === "ready" ? found.components : [];
    return treeOf(q.trim() ? all.filter((c) => matches(q, c.name, c.group, baseName(c.file))) : all);
  }, [found, q]);
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const expanded = useMemo(() => own.groups.filter((g) => q.trim() || (turned.get(g) ?? own.byId.size <= FEW)), [own, q, turned]);
  const starters = useMemo(() => STARTERS.filter((s) => matches(q, s.label, s.component?.name, s.words)), [q]);
  const shapes = useMemo(() => SHAPES.filter((s) => matches(q, s.label, s.words)), [q]);

  /** What a row or a tile puts down. */
  const placingOf = useCallback(
    (key: string): Placing | null => {
      if (key.startsWith(PART)) {
        const id = key.slice(PART.length);
        const first = instanceOf(now.current.doc, id);
        return first && { label: first.name ?? "component", make: () => instanceOf(now.current.doc, id) ?? first };
      }
      const c = own.byId.get(key);
      if (c) return { label: c.name, make: () => projectBox(c) };
      const s = STARTERS.find((x) => x.id === key) ?? SHAPES.find((x) => x.id === key);
      return s ? { label: s.label, make: () => makeStarter(s) } : null;
    },
    [own],
  );
  const hold = useCallback((key: string, p: Placing) => {
    setHeld({ key, placing: p });
    now.current.setPlacing(p);
  }, []);
  const pick = useCallback(
    (key: string, byKey: boolean) => {
      const ed = now.current;
      const p = placingOf(key);
      if (!p) return;
      if (byKey) {
        // With the component itself picked, or something in it, a new one goes beside it and not into it.
        const at = ed.sel.nodes.at(-1) ?? ed.sel.frame;
        const loops = key.startsWith(PART) && !!at && wouldLoop(ed.doc, key.slice(PART.length), at);
        const made = addAt(ed.doc, loops ? NOTHING : ed.sel, p.make(), p.label);
        ed.edit(`adding ${p.label}`, () => made.doc, { select: made.sel });
        ed.setPlacing(null);
      } else if (held?.key === key && held.placing === ed.placing) ed.setPlacing(null);
      else hold(key, p);
    },
    [placingOf, hold, held],
  );
  const onPick = useCallback((key: string, _row: TreeNode, how: TreePick) => {
    if (key.startsWith("c:")) return pick(key, how.key);
    setTurned((was) => new Map(was).set(key, !(was.get(key) ?? own.byId.size <= FEW)));
  }, [pick, own]);

  const rename = useCallback((id: string, to: string | null) => {
    setNaming(null);
    const name = to?.trim().replace(/\s+/g, " ").slice(0, 80);
    if (name) now.current.edit("renaming", (d) => setFlags(d, [id], { name }));
    requestAnimationFrame(() => scroller.current?.querySelector<HTMLElement>(`[data-place="${PART}${id}"] .dz-tile__name button`)?.focus());
  }, []);
  const erase = useCallback((id: string) => deletePart(() => now.current, id, setConfirm), []);
  const menuOf = useCallback((key: string | undefined): ContextMenuItem[] => {
    if (!key?.startsWith(PART)) return [];
    const id = key.slice(PART.length);
    return [
      { label: "Go to it", icon: <LocateIcon {...icon} />, onSelect: () => goTo(now.current, id) },
      { label: "Rename", icon: <PencilIcon {...icon} />, shortcut: "F2", onSelect: () => setNaming(id) },
      {
        label: "Add a variant",
        icon: <CopyPlusIcon {...icon} />,
        onSelect: () => addLook(now.current, id),
      },
      { label: "Delete", icon: <Trash2Icon {...icon} />, danger: true, divider: true, shortcut: IS_MAC ? "⌫" : "Del", onSelect: () => erase(id) },
    ];
  }, [erase]);

  const { onPointerDown, ghost } = useCarry(now, placingOf, hold);
  const nothing = !!q.trim() && !parts.length && !own.byId.size && !starters.length && !shapes.length;

  return (
    <div
      className="dz-parts"
      onPointerDown={onPointerDown}
      // Twice is Enter: in what is selected. (The first press picked it up and the second put it back.)
      onDoubleClick={(e) => {
        const el = (e.target as HTMLElement).closest(".ui-tvc__chev, .dz-tile__more, input") ? null : (e.target as HTMLElement).closest<HTMLElement>("[data-place], .ui-tvc__item");
        const key = el?.dataset.place ?? el?.dataset.id;
        if (key) pick(key, true);
      }}
      onKeyDown={(e: KeyboardEvent) => {
        const mine = e.target instanceof HTMLButtonElement && e.target.closest(".dz-tile__name") ? e.target.closest<HTMLElement>(`[data-place^="${PART}"]`)?.dataset.place!.slice(PART.length) : undefined;
        if (mine && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "F2" || e.key === "Delete" || e.key === "Backspace")) {
          e.preventDefault();
          e.stopPropagation();
          return e.key === "F2" ? setNaming(mine) : erase(mine);
        }
        if (e.key !== "Escape" || e.defaultPrevented || !now.current.placing) return;
        e.preventDefault();
        e.stopPropagation();
        now.current.setPlacing(null);
      }}
    >
      <TextField
        className="dz-parts__find"
        size="sm"
        aria-label="Search components"
        placeholder="Search"
        prefix={<SearchIcon size={14} strokeWidth={1.75} />}
        clearable
        autoComplete="off"
        spellCheck={false}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ScrollArea className="dz-parts__scroll" viewportRef={scroller}>
        <ContextMenu aria-label="Component" items={(el) => menuOf(el.closest<HTMLElement>("[data-place]")?.dataset.place)}>
        <div className="dz-parts__in">
          {(parts.length > 0 || !q.trim()) && (
            <Section
              title="In this design"
              add={parts.length > 0 && (
                <Tooltip content="Make a component">
                  <IconButton size="sm" title="" label="Make a component" icon={<PlusIcon size={14} strokeWidth={1.75} />} onClick={() => makeOf(now.current)} />
                </Tooltip>
              )}
            >
              {parts.length ? (
                <ul className="dz-tiles">
                  {parts.map((c) => (
                    <PartTile key={c.node.id} id={c.node.id} name={c.name} root={c.node} frame={ed.doc.frames.find((f) => f.root === c.node)} tokens={ed.doc.tokens} assets={ed.assets} on={on === PART + c.node.id} naming={naming === c.node.id} onPick={pick} onName={rename} menu={menuOf} />
                  ))}
                </ul>
              ) : (
                <div className="dz-parts__say">
                  <Button size="sm" variant="secondary" onClick={() => makeOf(now.current)}>Make a component</Button>
                </div>
              )}
            </Section>
          )}
          {(!q.trim() || own.byId.size > 0) && (
            <Section title={folder ? `In ${baseName(folder)}` : "Your project"}>
              {!folder ? (
                <div className="dz-parts__say">
                  <p>Its own components show here.</p>
                  <Button size="sm" variant="secondary" onClick={() => dispatchEvent(new CustomEvent("friday:design-project"))}>Pick a project</Button>
                </div>
              ) : found.state === "loading" ? (
                <div className="dz-parts__wait" role="status" aria-label="Looking through the project">
                  {[62, 84, 48].map((w) => <Skeleton key={w} width={w} height={10} line={28} />)}
                </div>
              ) : found.state === "failed" ? (
                <div className="dz-parts__say" role="alert">
                  <p>{found.why}</p>
                  <Button size="sm" variant="secondary" onClick={again}>Try again</Button>
                </div>
              ) : !own.byId.size ? (
                <div className="dz-parts__say"><p>No components in it yet.</p></div>
              ) : (
                <TreeView
                  aria-label="Components in the project"
                  items={own.items}
                  expanded={expanded}
                  onExpandedChange={(next) => setTurned(new Map(own.groups.map((g) => [g, next.includes(g)])))}
                  selectedIds={on ? [on] : NONE}
                  onSelect={onPick}
                  rowOpens={false}
                  within={scroller}
                />
              )}
            </Section>
          )}
          {starters.length > 0 && (
            <Section title="affectUI">
              <ul className="dz-tiles">
                {starters.map((s) => <Tile key={s.id} s={s} on={on === s.id} onPick={pick} />)}
              </ul>
            </Section>
          )}
          {shapes.length > 0 && (
            <Section title="Shapes">
              <ul className="dz-tiles dz-tiles--shapes">
                {shapes.map((s) => <Tile key={s.id} s={s} on={on === s.id} onPick={pick} />)}
              </ul>
            </Section>
          )}
          {nothing && <p className="dz-parts__none" role="status">Nothing called “{q.trim()}”</p>}
        </div>
        </ContextMenu>
      </ScrollArea>
      {ghost}
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}
const NONE: readonly string[] = [];

function Section({ title, add, children }: { title: string; add?: ReactNode; children: ReactNode }) {
  return (
    <section className="dz-parts__group" aria-label={title}>
      {add ? <div className="dz-toks__head"><h3 className="dz-parts__head">{title}</h3>{add}</div> : <h3 className="dz-parts__head">{title}</h3>}
      {children}
    </section>
  );
}

/** One starter or shape. Its name is the button and covers the tile, as the kit's Card has it. */
const Tile = memo(function Tile({ s, on, onPick }: { s: Starter; on: boolean; onPick: (key: string, byKey: boolean) => void }) {
  return (
    <Card as="li" interactive selected={on} className="dz-tile" data-place={s.id} data-kind={s.group}>
      {s.group === "shape" ? <span className="dz-tile__icon" aria-hidden="true">{SHAPE_ICONS[s.id]}</span> : <Preview s={s} />}
      <CardHeader
        titleAs="h4"
        className="dz-tile__name"
        // A press by hand has a count; one from the keyboard, or a screen reader's, has none.
        title={<button type="button" aria-pressed={on} aria-label={s.label} onClick={(e) => onPick(s.id, e.detail === 0)}>{s.short ?? s.label}</button>}
      />
    </Card>
  );
});

/** One of the design's own components, as it looks now. */
const PartTile = memo(function PartTile({ id, name, root, frame, tokens, assets, on, naming, onPick, onName, menu }: {
  id: string;
  name: string;
  root: DNode;
  frame: DesignFrame | undefined;
  tokens: DesignToken[];
  assets: DesignAssets | undefined;
  on: boolean;
  naming: boolean;
  onPick: (key: string, byKey: boolean) => void;
  onName: (id: string, to: string | null) => void;
  menu: (key: string) => ContextMenuItem[];
}) {
  const key = PART + id;
  const [open, setOpen] = useState(false);
  const html = useMemo(() => coverHtml({ cover: { id: "cover", name, x: 0, y: 0, w: frame?.w ?? null, h: frame?.h ?? null, root }, tokens, assets: assets ?? {} }), [name, frame?.w, frame?.h, root, tokens, assets]);
  return (
    <Card as="li" interactive={!naming} selected={on} className="dz-tile" data-place={key} data-kind="own">
      <Drawn html={html} box=".f" />
      <CardHeader
        titleAs="h4"
        className="dz-tile__name"
        title={naming ? <NameField from={name} onDone={(to) => onName(id, to)} /> : <button type="button" aria-pressed={on} title={name} onClick={(e) => onPick(key, e.detail === 0)}>{name}</button>}
      />
      <DropdownMenu
        className="dz-tile__more"
        align="end"
        aria-label={name}
        open={open}
        onOpenChange={setOpen}
        items={open ? menu(key) : []}
        trigger={({ triggerProps }) => <IconButton size="sm" title="" label={`More for ${name}`} icon={<EllipsisIcon size={14} strokeWidth={1.75} />} {...triggerProps} />}
      />
    </Card>
  );
});

/** The starter itself, drawn once and scaled to fit. Its markup is this app's own (starters.ts), and nothing in it can be reached. */
const Preview = memo(function Preview({ s }: { s: Starter }) {
  const html = `<style>:host{all:initial;contain:strict}#fit{position:absolute;left:50%;top:50%;width:max-content;visibility:hidden}</style><div id="fit">${s.html}</div>`;
  return <Drawn html={html} box="#fit" most={s.group === "bigger" ? 1 : 0.92} />;
});
/** Markup in a shadow root of its own, its `box` as big as there is room for. */
const Drawn = memo(function Drawn({ html, box, most = 1 }: { html: string; box: string; most?: number }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    root.innerHTML = html;
    const inner = root.querySelector<HTMLElement>(box);
    if (!inner) return;
    const own = inner.getAttribute("style") ?? "";
    const fit = () => {
      if (!el.clientWidth || !inner.offsetWidth) return;
      const by = Math.min(most, (el.clientWidth - 16) / inner.offsetWidth, (el.clientHeight - 16) / inner.offsetHeight);
      inner.style.cssText = `${own};left:50%;top:50%;transform-origin:50% 50%;transform:translate(-50%,-50%) scale(${by});visibility:visible`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [html, box, most]);
  return <span ref={host} className="dz-tile__view" aria-hidden="true" inert />;
});

/**
 * Dragging one over to the board, with the mouse or a pen. The list keeps the pointer the whole way (the board is a frame of its own
 * and would hear nothing), tells the board where it is, and carries the name along. Nothing is drawn again as it moves.
 */
function useCarry(now: { current: DesignEditor }, placingOf: (key: string) => Placing | null, hold: (key: string, p: Placing) => void) {
  const [label, setLabel] = useState<string | null>(null);
  const tag = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const put = () => {
    if (tag.current) tag.current.style.transform = `translate(${at.current.x + 12}px, ${at.current.y + 14}px)`;
  };
  useLayoutEffect(put, [label]);
  const onPointerDown = useCallback((down: ReactPointerEvent<HTMLElement>) => {
    const el = (down.target as HTMLElement).closest<HTMLElement>("[data-place], .ui-tvc__item");
    const key = el?.dataset.place ?? el?.dataset.id;
    if (!key || down.button !== 0 || down.ctrlKey || down.pointerType === "touch" || (down.target as HTMLElement).closest(".ui-tvc__chev, .dz-tile__more, input")) return;
    const home = down.currentTarget;
    let p: Placing | null = null;
    stop.current?.();
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      at.current = { x: e.clientX, y: e.clientY };
      if (!p) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5) return;
        p = placingOf(key);
        if (!p) return end();
        hold(key, p);
        setLabel(p.label);
        passFrames(true);
        try {
          home.setPointerCapture(e.pointerId);
        } catch { /* the pointer is already up */ }
      }
      put();
      now.current.board?.carry?.(at.current);
    };
    const end = () => {
      stop.current = null;
      passFrames(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", onKey, true);
      setLabel(null);
    };
    const cancel = () => {
      const was = p;
      end();
      if (!was) return;
      now.current.board?.carry?.(null);
      now.current.setPlacing(null);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      const was = p;
      end();
      if (!was) return;
      const swallow = (c: MouseEvent) => c.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      const { board } = now.current;
      // Let go over this list, it is put back. A board that can't be dropped on keeps it for the next press.
      const box = home.getBoundingClientRect();
      const back = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
      if (!back && board?.drop?.(e.clientX, e.clientY)) return;
      board?.carry?.(null);
      if (back || board?.drop) now.current.setPlacing(null);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !p) return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", onKey, true);
    stop.current = cancel;
  }, [now, placingOf, hold]);
  const ghost = label === null ? null : createPortal(<div ref={tag} className="dz-ghost" aria-hidden="true">{label}</div>, document.body);
  return { onPointerDown, ghost };
}
