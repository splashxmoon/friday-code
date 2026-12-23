"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";

/*
 * Tree View (Clean) – a nested list of folders and files, or any hierarchy, in a single self-contained file.
 * A chevron opens and closes a branch, which grows and shrinks in height; thin guides show which level a row is on.
 * One row can be selected (onSelect). Follows the WAI-ARIA tree pattern: one tab stop, ↑ ↓ move, → opens or goes to
 * the first child, ← closes or goes to the parent, Home / End, * opens every sibling, and typing a name jumps to it.
 * The open branches can be controlled (expanded + onExpandedChange) or left to the tree (defaultExpanded).
 * Clean style: quiet 28px rows, gray glyphs, a light-gray fill for the selected row.
 * The styles are injected below, so no extra files are needed.
 */

export type TreeNode = {
  /** Unique in the whole tree */
  id: string;
  /** The name – one line, long ones end in … with the full name on hover; also what typing jumps to */
  label: string;
  /** A glyph before the name, e.g. a folder or file icon (16px) */
  icon?: ReactNode;
  /** A glyph for while the branch is open, e.g. an open folder – falls back to icon */
  openIcon?: ReactNode;
  /** Quiet text at the end of the row, e.g. a count or a size */
  meta?: ReactNode;
  disabled?: boolean;
  /** Its children – any list (even an empty one) makes it a branch that opens and closes */
  children?: TreeNode[];
  /** Friday's addition to the kit's tree: content under the row, inside its item, e.g. a changed file's diff under its name
   *  (changes-tree.tsx). The tree's keys leave it alone: a press in it focuses it, not the row. */
  below?: ReactNode;
  /** Friday's addition: drawn quieter, e.g. a hidden layer */
  dim?: boolean;
};

/** Friday's addition: how a row was picked – with Shift, ⌘ or Ctrl held (it joins what is picked), and from the keyboard */
export type TreePick = { add: boolean; key: boolean };

export type TreeViewProps = {
  items: TreeNode[];
  /** Controlled: the ids of the open branches */
  expanded?: string[];
  /** Uncontrolled: the branches open at the start */
  defaultExpanded?: string[];
  onExpandedChange?: (expanded: string[]) => void;
  /** Controlled: the id of the selected row, or null for none */
  selected?: string | null;
  /** Uncontrolled: the row selected at the start */
  defaultSelected?: string | null;
  /** A row was picked – by a click, Enter or Space */
  onSelect?: (id: string, node: TreeNode, how: TreePick) => void;
  /** Thin vertical lines that show each level – on by default */
  guides?: boolean;
  /** Shown inside an open branch without children */
  emptyText?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;

  /* Friday's additions, for the Design page's layers (LICENSE.md): left out, the tree is the kit's own. */
  /** Several rows picked at once, in place of selected */
  selectedIds?: readonly string[];
  /** false: a press on a row only picks it, and its chevron, → and ← open and close it */
  rowOpens?: boolean;
  /** false: letters are left to the page's own shortcuts instead of jumping to a name */
  typeahead?: boolean;
  /** Only the rows in view of this scrolling element are drawn, for a tree of thousands: every row one height, no `below`, no guides */
  within?: RefObject<HTMLElement | null>;
  /** The row to scroll into view, once each time it changes */
  reveal?: string | null;
  /** The row that looks hovered, e.g. while the pointer is on what it stands for elsewhere */
  lit?: string | null;
  /** Drawn in place of a row's name, e.g. a field while it is renamed; null for the name */
  nameSlot?: (node: TreeNode) => ReactNode;
  /** Small controls at the end of a row; `on` while it is lit or the keyboard is on it. A press on them doesn't pick the row */
  actions?: (node: TreeNode, on: boolean) => ReactNode;
};

/** A node with what the tree works out about it once: its level, parent, place among its siblings */
type Entry = { node: TreeNode; id: string; n: number; depth: number; parent: string | null; pos: number; size: number; kids: Entry[] | null };

export function TreeView({
  items,
  expanded: expandedProp,
  defaultExpanded,
  onExpandedChange,
  selected: selectedProp,
  defaultSelected = null,
  onSelect,
  guides = true,
  emptyText = "Empty",
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  className,
  selectedIds,
  rowOpens = true,
  typeahead = true,
  within,
  reveal = null,
  lit = null,
  nameSlot,
  actions,
}: TreeViewProps) {
  const uid = useId();
  const root = useRef<HTMLUListElement>(null);
  const els = useRef(new Map<string, HTMLLIElement>());

  // Gaps and repeated ids drop out – one id, one row (and no endless loop if a node holds itself)
  const { roots, byId } = useMemo(() => normalize(items), [items]);

  const [innerOpen, setInnerOpen] = useState<string[]>(() => (Array.isArray(defaultExpanded) ? defaultExpanded : []));
  const openList = expandedProp !== undefined ? (Array.isArray(expandedProp) ? expandedProp : []) : innerOpen;
  const open = useMemo(() => new Set(openList.map(String)), [openList]);

  const [innerSel, setInnerSel] = useState<string | null>(defaultSelected);
  const selected = selectedIds ? (selectedIds[0] ?? null) : selectedProp !== undefined ? selectedProp : innerSel;
  const picked = useMemo(() => (selectedIds ? new Set(selectedIds) : null), [selectedIds]);
  const isPicked = (id: string) => (picked ? picked.has(id) : id === selected);

  const [focused, setFocused] = useState<string | null>(null);
  /** The row the keyboard is on, for its `actions`: one only clicked doesn't keep them once the pointer has left */
  const [keyed, setKeyed] = useState<string | null>(null);
  // Branches that were open once keep their rows, so closing (and opening again) can animate
  const seen = useRef(new Set<string>());

  // The rows you can see, top to bottom
  const visible = useMemo(() => {
    const out: Entry[] = [];
    const walk = (list: Entry[]) => {
      for (const e of list) {
        out.push(e);
        if (e.kids && open.has(e.id)) walk(e.kids);
      }
    };
    walk(roots);
    return out;
  }, [roots, open]);
  const nav = visible.filter((e) => !e.node.disabled);

  const setOpen = (id: string, to: boolean) => {
    if (open.has(id) === to) return;
    const next = to ? [...openList, id] : openList.filter((x) => String(x) !== id);
    if (expandedProp === undefined) setInnerOpen(next);
    onExpandedChange?.(next);
  };
  const openMany = (ids: string[]) => {
    const add = ids.filter((id) => !open.has(id));
    if (!add.length) return;
    const next = [...openList, ...add];
    if (expandedProp === undefined) setInnerOpen(next);
    onExpandedChange?.(next);
  };
  const select = (e: Entry, ev: MouseEvent | KeyboardEvent) => {
    if (e.node.disabled) return;
    if (selectedProp === undefined && !selectedIds) setInnerSel(e.id);
    onSelect?.(e.id, e.node, { add: ev.shiftKey || ev.metaKey || ev.ctrlKey, key: ev.type === "keydown" });
  };
  /** The row to focus once it is drawn (only the rows in view are, with `within`) */
  const wanted = useRef<string | null>(null);
  const focusId = (id: string | undefined) => {
    if (!id) return;
    const el = els.current.get(id);
    if (el || !within) return el?.focus();
    wanted.current = id;
    setFocused(id);
  };
  useLayoutEffect(() => {
    const id = wanted.current;
    wanted.current = null;
    if (id) els.current.get(id)?.focus();
  }, [focused]);

  // One tab stop: the row last focused, else the selected one, else the first
  const stop = (nav.find((e) => e.id === focused) ?? nav.find((e) => e.id === selected) ?? nav[0])?.id;

  // With `within`: which rows are in view, a few more on each side, in steps of eight so a scroll seldom draws again
  const [win, setWin] = useState({ from: 0, to: 48 });
  /** The scrolling element is there and has a height (not in a folded panel or a hidden tab): only then can a row be scrolled to */
  const [seenBox, setSeenBox] = useState(false);
  const rowHeight = () => (root.current && parseFloat(getComputedStyle(root.current).getPropertyValue("--ui-tvc-h"))) || 28;
  // After the paint, not before it: the box is around the tree, so its ref is set after the tree's own layout effects have run
  useEffect(() => {
    const box = within?.current;
    if (!box) return;
    const look = () => {
      const el = root.current;
      setSeenBox(box.clientHeight > 0);
      if (!el || !box.clientHeight) return;
      const h = rowHeight();
      const above = box.getBoundingClientRect().top - el.getBoundingClientRect().top;
      const from = Math.max(0, Math.floor((above / h - 6) / 8) * 8);
      const to = Math.max(from + 8, Math.ceil(((above + box.clientHeight) / h + 6) / 8) * 8);
      setWin((w) => (w.from === from && w.to === to ? w : { from, to }));
    };
    look();
    box.addEventListener("scroll", look, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
    ro?.observe(box);
    // What is above the tree in the same box pushes it down as it grows
    if (root.current?.parentElement) ro?.observe(root.current.parentElement);
    return () => {
      box.removeEventListener("scroll", look);
      ro?.disconnect();
    };
  }, [within, visible.length]);

  // Brings the row asked for into view, once, as soon as its branch is open
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (reveal === revealed.current) return;
    if (reveal == null) {
      revealed.current = null;
      return;
    }
    const at = visible.findIndex((e) => e.id === reveal);
    if (at < 0) return;
    if (!within) {
      els.current.get(reveal)?.scrollIntoView({ block: "nearest" });
    } else {
      const box = within.current;
      if (!box?.clientHeight || !root.current) return;
      const h = rowHeight();
      const top = root.current.getBoundingClientRect().top - box.getBoundingClientRect().top + at * h;
      const under = top + h - box.clientHeight;
      // One that is cut off at an edge comes in by what is missing; one further away, to the middle
      if (top < 0 || under > 0) box.scrollTop += top < -h || under > h ? top - (box.clientHeight - h) / 2 : top < 0 ? top : under;
    }
    revealed.current = reveal;
  }, [reveal, visible, within, seenBox]);

  // A branch closed around the focused row (e.g. from outside): the focus moves up to the nearest row still shown
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active || !root.current?.contains(active) || active.getAttribute("role") !== "treeitem") return;
    let id: string | null | undefined = active.dataset.id;
    const shown = new Set(visible.map((e) => e.id));
    if (id && shown.has(id)) return;
    while (id && !shown.has(id)) id = byId.get(id)?.parent;
    if (id) focusId(id);
  }, [visible, byId]);

  // Typing a name jumps to the next row that starts with it
  const typed = useRef({ text: "", at: 0 });
  const typeAhead = (key: string, from: number) => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > 700 ? key : t.text + key;
    t.at = now;
    const q = t.text.toLocaleLowerCase();
    // The same letter again and again steps through the rows with that letter
    const same = [...q].every((c) => c === q[0]);
    const needle = same ? q[0] : q;
    const start = same ? from + 1 : from;
    for (let k = 0; k < nav.length; k++) {
      const e = nav[(start + k + nav.length) % nav.length];
      if (String(e.node.label ?? "").trimStart().toLocaleLowerCase().startsWith(needle)) return focusId(e.id);
    }
  };

  const onKeyDown = (ev: KeyboardEvent<HTMLUListElement>) => {
    const el = ev.target as HTMLElement;
    // Several can be picked: ⌘ or Ctrl with Space or Enter adds to them, as a press does
    const adds = !!selectedIds && !ev.altKey && (ev.key === " " || ev.key === "Enter");
    if (el.getAttribute("role") !== "treeitem" || ((ev.ctrlKey || ev.metaKey || ev.altKey) && !adds)) return;
    const e = byId.get(el.dataset.id ?? "");
    if (!e) return;
    const at = nav.indexOf(e);
    // In right-to-left pages → closes and ← opens
    const rtl = root.current ? getComputedStyle(root.current).direction === "rtl" : false;
    const inward = rtl ? "ArrowLeft" : "ArrowRight";
    const outward = rtl ? "ArrowRight" : "ArrowLeft";
    const isOpen = e.kids !== null && open.has(e.id);
    let done = true;
    switch (ev.key) {
      case "ArrowDown":
        focusId(nav[at + 1]?.id);
        break;
      case "ArrowUp":
        focusId(at > 0 ? nav[at - 1].id : undefined);
        break;
      case "Home":
        focusId(nav[0]?.id);
        break;
      case "End":
        focusId(nav[nav.length - 1]?.id);
        break;
      case inward:
        if (e.kids && !e.node.disabled) {
          if (!isOpen) setOpen(e.id, true);
          else focusId(e.kids.find((k) => !k.node.disabled)?.id);
        }
        break;
      case outward:
        if (isOpen) setOpen(e.id, false);
        else focusId(e.parent ?? undefined);
        break;
      case "Enter":
        select(e, ev);
        if (rowOpens && e.kids && !e.node.disabled) setOpen(e.id, !isOpen);
        break;
      case " ":
        select(e, ev);
        break;
      case "*": {
        const siblings = e.parent ? byId.get(e.parent)?.kids ?? [] : roots;
        openMany(siblings.filter((s) => s.kids && !s.node.disabled).map((s) => s.id));
        break;
      }
      default:
        if (typeahead && ev.key.length === 1 && /\S/.test(ev.key)) typeAhead(ev.key, at);
        else done = false;
    }
    if (done) ev.preventDefault();
  };

  /** One row's item: `place` is where it is in a tree that draws only the rows in view, where an open branch's rows follow it */
  const item = (e: Entry, place?: number): ReactNode => {
    const branch = e.kids !== null;
    const isOpen = branch && open.has(e.id);
    if (isOpen && place === undefined) seen.current.add(e.id);
    const disabled = !!e.node.disabled;
    const labelId = `${uid}-l${e.n}`;
    const metaId = `${uid}-m${e.n}`;
    const icon = isOpen && e.node.openIcon != null ? e.node.openIcon : e.node.icon;
    const slot = nameSlot?.(e.node) ?? null;
    const extra = slot == null ? (actions?.(e.node, e.id === lit || e.id === keyed) ?? null) : null;
    return (
      <li
        key={e.id}
        ref={(el) => {
          if (el) els.current.set(e.id, el);
          else els.current.delete(e.id);
        }}
        role="treeitem"
        className="ui-tvc__item"
        data-id={e.id}
        data-lit={(lit != null && e.id === lit) || undefined}
        data-dim={e.node.dim || undefined}
        style={place === undefined ? undefined : { ["--ui-tvc-i" as string]: place }}
        aria-level={e.depth + 1}
        aria-posinset={e.pos}
        aria-setsize={e.size}
        aria-expanded={branch ? isOpen : undefined}
        aria-selected={isPicked(e.id)}
        aria-disabled={disabled || undefined}
        aria-labelledby={slot == null ? labelId : undefined}
        aria-label={slot == null ? undefined : e.node.label}
        aria-describedby={e.node.meta != null ? metaId : undefined}
        tabIndex={e.id === stop ? 0 : -1}
        onFocus={(ev) => {
          if (ev.target !== ev.currentTarget) return;
          setFocused(e.id);
          if (actions) setKeyed(ev.currentTarget.matches(":focus-visible") ? e.id : null);
        }}
      >
        <div
          className="ui-tvc__row"
          style={{ ["--ui-tvc-d" as string]: e.depth }}
          // A disabled row takes no focus from a press – the focus stays where it was
          onMouseDown={disabled ? (ev) => ev.preventDefault() : undefined}
          onClick={(ev) => {
            if (disabled) return;
            select(e, ev);
            if (branch && rowOpens) setOpen(e.id, !isOpen);
          }}
        >
          <span
            className="ui-tvc__chev"
            aria-hidden="true"
            onClick={
              branch
                ? (ev) => {
                    // The chevron only opens and closes – it doesn't select
                    ev.stopPropagation();
                    if (!disabled) setOpen(e.id, !isOpen);
                  }
                : undefined
            }
          >
            {branch && <Chevron />}
          </span>
          {icon != null && (
            <span className="ui-tvc__icon" aria-hidden="true">
              {icon}
            </span>
          )}
          {slot != null ? (
            <span className="ui-tvc__slot" onClick={(ev) => ev.stopPropagation()}>
              {slot}
            </span>
          ) : (
            <span className="ui-tvc__label" id={labelId} dir="auto" title={e.node.label}>
              {e.node.label}
            </span>
          )}
          {e.node.meta != null && (
            <span className="ui-tvc__meta" id={metaId} dir="auto">
              {e.node.meta}
            </span>
          )}
          {extra != null && (
            <span className="ui-tvc__acts" onClick={(ev) => ev.stopPropagation()}>
              {extra}
            </span>
          )}
        </div>
        {place === undefined && e.node.below != null && (
          <div role="none" className="ui-tvc__below" tabIndex={-1}>
            {e.node.below}
          </div>
        )}
        {place === undefined && branch && (
          <div className="ui-tvc__fold" data-open={isOpen || undefined}>
            <ul role="group" className="ui-tvc__group" style={{ ["--ui-tvc-d" as string]: e.depth + 1 }}>
              {(isOpen || seen.current.has(e.id)) &&
                (e.kids!.length ? (
                  e.kids!.map((k) => item(k))
                ) : (
                  <li role="none" className="ui-tvc__empty" style={{ ["--ui-tvc-d" as string]: e.depth + 1 }}>
                    {emptyText}
                  </li>
                ))}
            </ul>
          </div>
        )}
      </li>
    );
  };
  /** The rows in view, with the one Tab goes to and the focused one wherever they are, so neither is lost to a scroll */
  const inView = () => visible.flatMap((e, i) => ((i >= win.from && i < win.to) || e.id === stop || e.id === focused ? [item(e, i)] : []));

  return (
    <ul
      ref={root}
      role="tree"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledby}
      aria-multiselectable={selectedIds ? true : undefined}
      className={["ui-tvc", className].filter(Boolean).join(" ")}
      data-guides={(guides && !within) || undefined}
      data-windowed={within ? "" : undefined}
      style={within ? { ["--ui-tvc-n" as string]: visible.length } : undefined}
      onKeyDown={onKeyDown}
      onBlur={actions ? (ev) => !ev.currentTarget.contains(ev.relatedTarget) && setKeyed(null) : undefined}
    >
      {/* React 19 hoists this into <head> once, no matter how many trees render */}
      <style href="ui-tree-view-clean" precedence="default">
        {css}
      </style>
      {within ? inView() : roots.map((e) => item(e))}
    </ul>
  );
}

function normalize(items: TreeNode[]) {
  const byId = new Map<string, Entry>();
  let n = 0;
  const walk = (list: unknown, depth: number, parent: string | null): Entry[] => {
    const out: Entry[] = [];
    for (const node of Array.isArray(list) ? (list as TreeNode[]) : []) {
      if (!node || node.id == null) continue;
      const id = String(node.id);
      if (byId.has(id)) continue;
      const e: Entry = { node, id, n: n++, depth, parent, pos: 0, size: 0, kids: null };
      byId.set(id, e);
      out.push(e);
    }
    out.forEach((e, i) => {
      e.pos = i + 1;
      e.size = out.length;
      e.kids = Array.isArray(e.node.children) ? walk(e.node.children, depth + 1, e.id) : null;
    });
    return out;
  };
  return { roots: walk(items, 0, null), byId };
}

/* Chevron – Hugeicons Free (MIT, © Hugeicons, hugeicons.com), ArrowRight01 */
const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9 6c0 0 6 4.42 6 6s-6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ---------- Styles ---------- */

const css = /* css */ `
/* Colors and motion as variables – override them on .ui-tvc (see Theming in the docs) */
.ui-tvc {
  --ui-tvc-ink: var(--aui-ink, rgba(0, 0, 0, 0.88));
  --ui-tvc-icon: var(--aui-muted, rgba(0, 0, 0, 0.447));
  --ui-tvc-meta: var(--aui-muted, rgba(0, 0, 0, 0.45));
  --ui-tvc-faint: var(--aui-placeholder, rgba(0, 0, 0, 0.27));
  --ui-tvc-wash: rgba(0, 0, 0, 0.03);
  --ui-tvc-fill: rgba(0, 0, 0, 0.06);
  --ui-tvc-guide: rgba(0, 0, 0, 0.07);
  --ui-tvc-guide-on: rgba(0, 0, 0, 0.2);
  --ui-tvc-focus: var(--aui-focus, rgba(0, 96, 226, 0.7));
  --ui-tvc-ease: var(--aui-ease, cubic-bezier(0.25, 0.9, 0.3, 1));
  /* Sizes: 28px rows, 16px per level */
  --ui-tvc-h: 28px;
  --ui-tvc-pad: 6px;
  --ui-tvc-indent: 16px;
  --ui-tvc-chev: 16px;
  --ui-tvc-r: var(--aui-radius, 6px);

  display: block;
  box-sizing: border-box;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  font-family: var(--aui-font, "Inter", "InterVariable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  font-size: 13px;
  font-weight: 400;
  line-height: 20px;
  color: var(--ui-tvc-ink);
  -webkit-font-smoothing: antialiased;
}
.ui-tvc *, .ui-tvc *::before, .ui-tvc *::after { box-sizing: border-box; }
.ui-tvc__group { position: relative; min-height: 0; margin: 0; padding: 0; list-style: none; overflow: hidden; }
.ui-tvc__item { display: block; margin: 0; padding: 0; }
.ui-tvc__below { min-width: 0; outline: none; }

/* A row: chevron, glyph, name, meta – one fixed height; deeper levels indent (at most to 45% of the width) */
.ui-tvc__row {
  display: flex;
  align-items: center;
  gap: 4px;
  height: var(--ui-tvc-h);
  padding-inline: calc(var(--ui-tvc-pad) + min(var(--ui-tvc-d, 0) * var(--ui-tvc-indent), 45%)) var(--ui-tvc-pad);
  overflow: hidden;
  border-radius: var(--ui-tvc-r);
  cursor: pointer;
  -webkit-user-select: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 90ms ease;
}
.ui-tvc__item[aria-selected="true"] > .ui-tvc__row { background: var(--ui-tvc-fill); }
@media (hover: hover) {
  .ui-tvc__item:not([aria-selected="true"]):not([aria-disabled="true"]) > .ui-tvc__row:hover { background: var(--ui-tvc-wash); }
  .ui-tvc__row:hover .ui-tvc__chev { color: var(--ui-tvc-meta); }
}
.ui-tvc__item[aria-disabled="true"] > .ui-tvc__row { opacity: 0.4; cursor: not-allowed; }

/* Friday's additions: a row lit from outside, a quieter one, a field in place of the name, controls at the end, and a tree that
   draws only the rows in view, each at its own place in the height of them all */
.ui-tvc__item[data-lit]:not([aria-selected="true"]) > .ui-tvc__row { background: var(--ui-tvc-wash); }
.ui-tvc__item[data-dim] > .ui-tvc__row :is(.ui-tvc__label, .ui-tvc__icon) { opacity: 0.5; }
.ui-tvc__slot { flex: 1 1 auto; min-width: 0; cursor: auto; }
.ui-tvc__acts { display: flex; flex: none; align-items: center; gap: 2px; margin-inline-start: 4px; }
.ui-tvc[data-windowed] { position: relative; height: calc(var(--ui-tvc-n) * var(--ui-tvc-h)); }
.ui-tvc[data-windowed] > .ui-tvc__item { position: absolute; top: calc(var(--ui-tvc-i) * var(--ui-tvc-h)); inset-inline: 0; }

/* The ring sits on the row, inside it – never around the open branch below */
.ui-tvc__item:focus { outline: none; }
.ui-tvc__item:focus-visible > .ui-tvc__row { outline: 2px solid var(--ui-tvc-focus); outline-offset: -2px; }

.ui-tvc__chev {
  display: grid;
  flex: none;
  place-items: center;
  width: var(--ui-tvc-chev);
  height: var(--ui-tvc-chev);
  color: var(--ui-tvc-faint);
  transition: transform 200ms var(--ui-tvc-ease), color 90ms ease;
}
.ui-tvc__chev svg { display: block; }
.ui-tvc__chev:dir(rtl) svg { transform: scaleX(-1); }
.ui-tvc__item[aria-expanded="true"] > .ui-tvc__row > .ui-tvc__chev { transform: rotate(90deg); }
.ui-tvc__item[aria-expanded="true"] > .ui-tvc__row > .ui-tvc__chev:dir(rtl) { transform: rotate(-90deg); }

.ui-tvc__icon { display: grid; flex: none; place-items: center; width: 16px; height: 16px; margin-inline-end: 4px; overflow: hidden; color: var(--ui-tvc-icon); }
.ui-tvc__icon svg, .ui-tvc__icon img { display: block; width: 100%; height: 100%; object-fit: contain; }
.ui-tvc__item[aria-selected="true"] > .ui-tvc__row .ui-tvc__icon { color: var(--ui-tvc-ink); }

/* Long names end in … – the full name on hover */
.ui-tvc__label { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ui-tvc__meta {
  flex: none;
  max-width: 45%;
  margin-inline-start: 8px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 12px;
  line-height: 16px;
  color: var(--ui-tvc-meta);
  font-variant-numeric: tabular-nums;
}

/* A branch grows and shrinks in height; closed, its rows are hidden from the keyboard and screen readers too */
.ui-tvc__fold {
  display: grid;
  grid-template-rows: 0fr;
  visibility: hidden;
  transition: grid-template-rows 220ms var(--ui-tvc-ease), visibility 0s linear 220ms;
}
.ui-tvc__fold[data-open] { grid-template-rows: 1fr; visibility: visible; transition: grid-template-rows 220ms var(--ui-tvc-ease), visibility 0s; }

/* Guides: a thin line under each open branch's chevron – darker where the selected row is */
.ui-tvc[data-guides] .ui-tvc__group::before {
  content: "";
  position: absolute;
  top: 2px;
  bottom: 2px;
  inset-inline-start: calc(var(--ui-tvc-pad) + min((var(--ui-tvc-d) - 1) * var(--ui-tvc-indent), 45%) + var(--ui-tvc-chev) / 2 - 0.5px);
  width: 1px;
  background: var(--ui-tvc-guide);
  pointer-events: none;
  transition: background-color 160ms ease;
}
.ui-tvc[data-guides] .ui-tvc__group:has(> .ui-tvc__item[aria-selected="true"])::before { background: var(--ui-tvc-guide-on); }

.ui-tvc__empty {
  display: flex;
  align-items: center;
  height: var(--ui-tvc-h);
  padding-inline: calc(var(--ui-tvc-pad) + min(var(--ui-tvc-d, 0) * var(--ui-tvc-indent), 45%) + var(--ui-tvc-chev) + 4px) var(--ui-tvc-pad);
  font-size: 12px;
  color: var(--ui-tvc-faint);
  white-space: nowrap;
}

/* Touch screens: rows at least 36px tall */
@media (pointer: coarse) {
  .ui-tvc { --ui-tvc-h: 36px; --ui-tvc-indent: 18px; }
}
@media (prefers-reduced-motion: reduce) {
  .ui-tvc__row, .ui-tvc__chev, .ui-tvc__fold, .ui-tvc__fold[data-open], .ui-tvc[data-guides] .ui-tvc__group::before { transition: none; }
}

/* Dark mode: follows a .dark class or data-theme="dark" on any ancestor, e.g. <html> */
:where(.dark, [data-theme="dark"]) .ui-tvc {
  --ui-tvc-ink: var(--aui-ink, rgba(255, 255, 255, 0.9));
  --ui-tvc-icon: var(--aui-muted, rgba(255, 255, 255, 0.46));
  --ui-tvc-meta: var(--aui-muted, rgba(255, 255, 255, 0.45));
  --ui-tvc-faint: var(--aui-placeholder, rgba(255, 255, 255, 0.28));
  --ui-tvc-wash: rgba(255, 255, 255, 0.04);
  --ui-tvc-fill: rgba(255, 255, 255, 0.08);
  --ui-tvc-guide: rgba(255, 255, 255, 0.08);
  --ui-tvc-guide-on: rgba(255, 255, 255, 0.24);
  --ui-tvc-focus: var(--aui-focus, rgba(77, 141, 255, 0.8));
}
`;
