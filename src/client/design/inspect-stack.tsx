/**
 * A list in the right panel: an element's fills, shadows or filters, front first, a row each. Each can be turned off, taken away, and
 * moved by the handle at its start, with the pointer or with the arrow keys. What a row holds is its own section's business.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { EyeIcon, EyeOffIcon, GripVerticalIcon, XIcon } from "lucide-react";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { Tooltip } from "@/components/affect/tooltip";
import type { StackItem, StackProp, StateName } from "../../design-model.js";
import { holds, useFinding } from "./find.js";
import { stackIn, useDesk, type Target } from "./inspect-desk.js";
import { useLatest } from "./inspect-fields.js";

export interface Stack {
  /** What the first element has, which is what all of them have unless `mixed`. */
  items: readonly StackItem[];
  mixed: boolean;
  /** Written in a way that can't be taken apart: it can only be put out of the way. */
  odd: boolean;
}
const NOTHING: Stack = { items: [], mixed: false, odd: false };
export function useStack(target: Target, state: StateName | null, prop: StackProp): Stack {
  const was = useRef<Stack>(NOTHING);
  return useMemo(() => {
    const all = target.nodes.map((n) => stackIn(n, state, prop));
    const first = JSON.stringify(all[0] ?? null);
    const next: Stack = { items: all[0] ?? [], mixed: all.some((x) => JSON.stringify(x) !== first), odd: all.some((x) => !x) };
    const old = was.current;
    // The same object while it holds the same, so its rows hold still.
    return old.mixed === next.mixed && old.odd === next.odd && JSON.stringify(old.items) === JSON.stringify(next.items) ? old : (was.current = next);
  }, [target, state, prop]);
}
export const moved = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const out = [...list];
  const [one] = out.splice(from, 1);
  if (one !== undefined) out.splice(to, 0, one);
  return out;
};

export interface StackRow {
  /** In the label column. */
  label: string;
  /** For a screen reader and the buttons: "Shadow 2". */
  name: string;
  off?: boolean;
  /** The first and last row it can change places with; without it, all of them. */
  among?: readonly [number, number];
  /** Without these it has no such button. */
  hide?: () => void;
  remove?: () => void;
  node: ReactNode;
}
/** `move`: from one place to another, counted as they are listed. Without it they stay where they are. `bare`: no labels, all the room for what each holds. `still`: its buttons are always there, so nothing makes way for them as a row is pointed at. */
export function StackRows({ rows, move, bare, still }: { rows: readonly StackRow[]; move?: (from: number, to: number) => void; bare?: boolean; still?: boolean }) {
  const desk = useDesk();
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; h: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  /** The handle keeps the focus as its row moves, though another row's handle is what stands there next. */
  const follow = useRef<number | null>(null);
  useEffect(() => {
    if (follow.current === null) return;
    box.current?.querySelectorAll<HTMLElement>(".dzi-grip button")[follow.current]?.focus();
    follow.current = null;
  });
  const range = (i: number) => rows[i]!.among ?? ([0, rows.length - 1] as const);
  const movable = (i: number) => !!move && range(i)[1] > range(i)[0];
  const down = (e: ReactPointerEvent<HTMLElement>, from: number) => {
    if (e.button !== 0 || !movable(from)) return;
    e.preventDefault();
    const el = e.currentTarget;
    const id = e.pointerId;
    const tops = [...box.current!.children].map((r) => r.getBoundingClientRect());
    const y = e.clientY;
    const [lo, hi] = range(from);
    let to = from;
    let going = false;
    el.setPointerCapture?.(id);
    const go = (m: PointerEvent) => {
      const dy = m.clientY - y;
      if (!going && Math.abs(dy) < 3) return;
      going = true;
      const at = tops[from]!.top + tops[from]!.height / 2 + dy;
      to = tops.reduce((n, r, i) => (i === from || i < lo || i > hi ? n : n + (at > r.top + r.height / 2 ? 1 : 0)), lo);
      const step = tops[lo + 1]!.top - tops[lo]!.top;
      setDrag({ from, to, dy: Math.min(tops[hi]!.top - tops[from]!.top, Math.max(tops[lo]!.top - tops[from]!.top, dy)), h: step });
    };
    const end = (keep: boolean) => {
      stop.current = null;
      el.removeEventListener("pointermove", go);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", off);
      window.removeEventListener("keydown", key, true);
      if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
      setDrag(null);
      if (keep && going && to !== from) move!(from, to);
    };
    const up = () => end(true);
    const off = () => end(false);
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== "Escape") return;
      k.preventDefault();
      k.stopPropagation();
      end(false);
    };
    el.addEventListener("pointermove", go);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", off);
    window.addEventListener("keydown", key, true);
    stop.current = off;
  };
  const press = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const [lo, hi] = range(i);
    if (to < lo || to > hi) return;
    follow.current = to;
    move!(i, to);
    desk.tell(`${rows[i]!.name}, ${to - lo + 1} of ${hi - lo + 1}`);
  };
  /** The row goes with its button: the focus stays in the list. */
  const away = (i: number, remove: () => void) => {
    const next = box.current?.children[i + 1] ?? box.current?.children[i - 1];
    next?.querySelector<HTMLElement>(".dz-ctl button, .dz-ctl input")?.focus();
    remove();
  };
  if (!rows.length) return null;
  return (
    <div ref={box} className="dzi-stack" data-bare={bare || undefined} data-still={still || undefined} data-moving={drag ? "" : undefined}>
      {rows.map((r, i) => {
        const by = !drag ? 0 : i === drag.from ? drag.dy : i > drag.from && i <= drag.to ? -drag.h : i < drag.from && i >= drag.to ? drag.h : 0;
        return (
          <div key={i} className="dz-row dzi-item" role="group" aria-label={r.name} data-off={r.off || undefined} data-held={drag?.from === i || undefined} style={by ? ({ transform: `translateY(${by}px)` } as CSSProperties) : undefined}>
            {movable(i) && (
              <span className="dzi-grip" onPointerDown={(e) => down(e, i)}>
                <IconButton size="sm" title="" label={`Move ${r.name.toLowerCase()}, ${i - range(i)[0] + 1} of ${range(i)[1] - range(i)[0] + 1}`} icon={<GripVerticalIcon size={12} strokeWidth={1.6} />} onKeyDown={(e) => press(e, i)} />
              </span>
            )}
            {!bare && <span className="dz-lab">{r.label}</span>}
            <div className="dz-ctl dzi-held">
              <div className="dzi-main">{r.node}</div>
              {r.hide && (
                <span className="dzi-act" data-on={r.off || undefined}>
                  <Tooltip content={r.off ? "Show" : "Hide"}>
                    <IconButton size="sm" title="" label={`${r.off ? "Show" : "Hide"} ${r.name.toLowerCase()}`} icon={r.off ? <EyeOffIcon size={14} strokeWidth={1.6} /> : <EyeIcon size={14} strokeWidth={1.6} />} onClick={r.hide} />
                  </Tooltip>
                </span>
              )}
              {r.remove && (
                <span className="dzi-act">
                  <Tooltip content="Remove">
                    <IconButton size="sm" title="" label={`Remove ${r.name.toLowerCase()}`} icon={<XIcon size={14} strokeWidth={1.6} />} onClick={() => away(i, r.remove!)} />
                  </Tooltip>
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** What a card holds, drawn unseen for as long as someone looks for a control, so that what is in it is found too. */
export function Unseen({ card, open, children }: { card: string; open: (part?: string) => void; children: () => ReactNode }) {
  const finding = useFinding();
  const at = useRef<HTMLDivElement>(null);
  const show = useLatest(open);
  useEffect(() => (finding ? holds(at.current!, show) : undefined), [finding, show]);
  return finding ? (
    <div ref={at} hidden className="dz-unseen" data-card={card}>
      {children()}
    </div>
  ) : null;
}
/** What stands for one in its row: a picture of it and what it is, and its settings in a card beside the panel. */
export const Opener = memo(function Opener({ label, text, art, quiet, children }: { label: string; text: string; art?: ReactNode; quiet?: boolean; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLDivElement>(null);
  const [off, setOff] = useState(14);
  const close = useCallback(() => setOpen(false), []);
  const show = (to: boolean) => {
    const left = (el?: Element | null) => el?.getBoundingClientRect().left ?? 0;
    // Clear of the row's own label and the panel, as a colour's card stands. In a card already, just beside it.
    const panel = at.current?.closest(".ui-popc") ? null : at.current?.closest(".dz-ins");
    if (panel) setOff(Math.max(14, left(at.current) - left(panel) + 10));
    setOpen(to);
  };
  return (
    <div className="dz-field" ref={at}>
      <button type="button" className="dzi-open" data-quiet={quiet || undefined} aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}, ${text}`} onClick={() => show(!open)}>
        {art}
        <span>{text}</span>
      </button>
      <Popover open={open} anchor={at} side="left" align="start" offset={off} width={272} focusOnOpen aria-label={label} onClose={close}>
        {open && <div className="dz-rows dzi-card">{children()}</div>}
      </Popover>
      <Unseen card={label} open={() => show(true)}>
        {children}
      </Unseen>
    </div>
  );
});
/** A strip of a fill. Only what the design's own rules let through is painted, with its tokens written out. */
export const Strip = ({ paint }: { paint: string }) => <span className="dz-swatch" style={{ "--dz-fill": paint } as CSSProperties} data-fill="" />;
