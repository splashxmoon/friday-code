/**
 * Handles over the board, on the selected element, while a card that needs them is open: a gradient's line and its colours, a mesh's
 * spots. They are drawn in the app's own page above the board's frame, which knows nothing of them, and follow it by asking where it is
 * each time the screen is drawn. All they do can be done in the card by the keyboard, so they are for the pointer only.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useFinding } from "./find.js";
import { useDesk } from "./inspect-desk.js";
import type { Dot } from "./inspect-fills.js";
import { parseLen } from "./inspect-values.js";
import { views } from "./views.js";

export interface Handle extends Dot {
  key: string;
  /** Its colour; without one it is a plain dot: a middle, an end that turns. */
  paint?: string;
  on?: boolean;
}
interface Spot {
  left: number;
  top: number;
  z: number;
  w: number;
  h: number;
}
/** Where the selected element is over the board. `edge`: with its border, for a line round it. null: turned, or not to be found. */
function spotNow(desk: ReturnType<typeof useDesk>, edge: boolean): Spot | null {
  const { doc, sel, measured: m } = desk.ed();
  const f = doc.frames.find((x) => x.id === sel.frame);
  const v = views.get(doc.id);
  if (!f || !v || !m || sel.nodes.length > 1 || (m.id !== sel.nodes[0] && m.id !== f.id && m.id !== f.root.id)) return null;
  // What is turned is measured by the box around it, where nothing would be in its place.
  if (["rotate", "scale", "transform"].some((k) => !/^(none|)$/.test(m.css[k] ?? ""))) return null;
  const side = (s: string) => (edge ? 0 : (parseLen(m.css[`border-${s}-width`] ?? "")?.n ?? 0));
  const [l, t] = [side("left"), side("top")];
  const whole = m.id === f.id;
  return { left: v.x + (f.x + (whole ? 0 : m.x) + l) * v.z, top: v.y + (f.y + (whole ? 0 : m.y) + t) * v.z, z: v.z, w: m.w - l - side("right"), h: m.h - t - side("bottom") };
}
interface Props {
  handles: (w: number, h: number) => readonly Handle[];
  /** Lines between places, and a ring round one. */
  lines?: (w: number, h: number) => readonly [Dot, Dot][];
  ring?: (w: number, h: number) => { at: Dot; r: number } | null;
  edge?: boolean;
  /** One is taken hold of: answers what each place it is dragged to does. */
  take: (key: string) => (to: Dot, w: number, h: number, even: boolean) => void;
}
/** None for a card only drawn to be looked through (find.ts): nobody has it open. */
export const BoardHandles = (p: Props) => (useFinding() ? null : <Handles {...p} />);
function Handles({ handles, lines, ring, edge = false, take }: Props) {
  const desk = useDesk();
  const [host] = useState(() => document.querySelector<HTMLElement>(".dz-board"));
  const [spot, setSpot] = useState<Spot | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const now = useRef({ spot, take });
  now.current = { spot, take };
  useLayoutEffect(() => {
    let frame = 0;
    const look = () => {
      const to = spotNow(desk, edge);
      const was = now.current.spot;
      if (JSON.stringify(to) !== JSON.stringify(was)) setSpot(to);
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [desk, edge]);
  useEffect(() => {
    if (!host) return;
    let stop: (() => void) | null = null;
    // Caught before the page hears of it: to the card beside the panel this is a press outside it, which would shut it.
    const down = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-handle]");
      if (!el || !box.current?.contains(el)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.button !== 0) return;
      const to = now.current.take(el.dataset.handle!);
      const grab = desk.grab();
      const { pointerId } = e;
      let last: PointerEvent | null = null;
      let frame = 0;
      const go = () => {
        frame = 0;
        const s = now.current.spot;
        if (!last || !s) return;
        const r = host.getBoundingClientRect();
        // The whole app can be zoomed: a pixel of the pointer isn't always one of the page.
        const by = r.width / (host.offsetWidth || r.width);
        to({ x: ((last.clientX - r.left) / by - s.left) / s.z, y: ((last.clientY - r.top) / by - s.top) / s.z }, s.w, s.h, last.shiftKey);
      };
      const move = (m: PointerEvent) => {
        if (m.pointerId !== pointerId || (!last && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 2)) return;
        last = m;
        frame ||= requestAnimationFrame(go);
      };
      const end = () => {
        stop = null;
        if (frame) cancelAnimationFrame(frame), go();
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true);
        window.removeEventListener("keydown", key, true);
        document.documentElement.classList.remove("dzh-going");
        grab.end();
      };
      const up = (u: PointerEvent) => u.pointerId === pointerId && end();
      const key = (k: KeyboardEvent) => {
        if (k.key !== "Escape") return;
        k.preventDefault();
        k.stopPropagation();
        cancelAnimationFrame(frame);
        frame = 0;
        grab.back();
        end();
      };
      document.documentElement.classList.add("dzh-going");
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
      window.addEventListener("keydown", key, true);
      stop = end;
    };
    // The press would also take the focus out of the card.
    const still = (e: MouseEvent) => {
      if (box.current?.contains(e.target as Node)) e.preventDefault(), e.stopPropagation();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("mousedown", still, true);
    return () => {
      stop?.();
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("mousedown", still, true);
    };
  }, [host, desk]);
  if (!host || !spot) return null;
  const { w, h, z } = spot;
  const round = ring?.(w, h);
  return createPortal(
    <div ref={box} className="dzh" aria-hidden="true" style={{ left: spot.left, top: spot.top }}>
      <svg className="dzh-lines" width="1" height="1">
        {[...(lines?.(w, h) ?? [])].flatMap(([a, b], i) => ["dzh-under", ""].map((c) => <line key={`${i}${c}`} className={c || undefined} x1={a.x * z} y1={a.y * z} x2={b.x * z} y2={b.y * z} />))}
        {round && ["dzh-under", ""].map((c) => <circle key={c} className={c || undefined} cx={round.at.x * z} cy={round.at.y * z} r={round.r * z} />)}
      </svg>
      {handles(w, h).map((d) => (
        <span key={d.key} data-handle={d.key} data-on={d.on || undefined} data-plain={d.paint ? undefined : ""} className="dzh-dot" style={{ left: d.x * z, top: d.y * z, "--dz-paint": d.paint } as CSSProperties} />
      ))}
    </div>,
    host,
  );
}
