/**
 * A gradient's settings, in the card its row opens: its kind, a bar with every colour on it, the picked one's colour and place, which
 * way it goes or where its middle is, how it repeats and mixes, and ready-made ones. A press on the bar puts a colour there; Delete
 * takes the picked one away. While the card is open the same can be dragged on the board (inspect-handles.tsx).
 */
import { memo, useCallback, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { AlignHorizontalDistributeCenterIcon, ArrowLeftRightIcon, MinusIcon, PlusIcon, RotateCwIcon } from "lucide-react";
import { IconButton } from "@/components/affect/icon-button";
import { SegmentedControl, type SegmentOption } from "@/components/affect/segmented-control";
import { Switch } from "@/components/affect/switch";
import { Tooltip } from "@/components/affect/tooltip";
import { ColorField } from "./inspect-color.js";
import { useBook, useDesk, type Val } from "./inspect-desk.js";
import { NumField, NumberRow, Pair, PickRow, Row, useLatest } from "./inspect-fields.js";
import { alongAt, blendOf, endTo, evenly, farTo, meshOf, midTo, MOST_SPOTS, pointAt, READY, ringOf, SPACES, turnTo, writeSpot, type Dot, type Spot } from "./inspect-fills.js";
import { BoardHandles, type Handle } from "./inspect-handles.js";
import { blendAs, colorAt, moveStop, num, readColor, resolveVars, toHex, writeBlend, type Blend, type BlendKind, type Stop, type TokenBook } from "./inspect-values.js";

type Shape = BlendKind | "mesh";
const KINDS: SegmentOption<Shape>[] = [
  { value: "linear", label: "Straight" },
  { value: "radial", label: "Round" },
  { value: "conic", label: "Around" },
];
const WITH_MESH: SegmentOption<Shape>[] = [...KINDS, { value: "mesh", label: "Mesh" }];
export const KIND_SAID: Record<BlendKind, string> = { linear: "Straight", radial: "Round", conic: "Around" };
const icon = { size: 14, strokeWidth: 1.6 } as const;
/** Only the ways through colours that CSS has: a design's own words go no further than its own page. */
const through = (space: string) => (/^in [a-z\d-]+( (shorter|longer|increasing|decreasing) hue)?$/.test(space) ? space : "");
const solid = (color: string, book: TokenBook) => ((c) => (c ? toHex(c) : "transparent"))(readColor(color, book));
/** Along the bar a gradient is always straight and to the right, whatever it is on the board. */
const along = (stops: readonly Stop[], book: TokenBook, space = ""): string => `linear-gradient(90deg${through(space) && ` ${through(space)}`}, ${stops.map((s) => `${solid(s.color, book)} ${num(s.at, 1)}%`).join(", ")})`;
/** How it is painted in the app's own page: its colours as hexes, whatever a design wrote. */
export const paintOf = (b: Blend, book: TokenBook): string => writeBlend({ ...b, space: through(b.space), shape: "", stops: b.stops.map((s) => ({ ...s, color: solid(s.color, book) })) });
export const rawPaint = (css: string, book: TokenBook): string => resolveVars(css, book) ?? "transparent";
export const meshPaint = (spots: readonly Spot[], book: TokenBook): string => spots.map((s) => writeSpot({ ...s, color: solid(s.color, book) })).join(", ");

function ReadyMade({ now, pick }: { now: string; pick: (stops: Stop[]) => void }) {
  const at = READY.findIndex((r) => JSON.stringify(r.stops) === now);
  const press = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
    if (!by) return;
    e.preventDefault();
    const to = READY[i + by];
    if (!to) return;
    (e.currentTarget.closest("[role=radiogroup]")!.querySelectorAll("button")[i + by] as HTMLElement).focus();
    pick(to.stops);
  };
  return (
    <div className="dzc-group">
      <div className="dzc-group__head">
        <span>Ready-made</span>
      </div>
      <div className="dzc-dabs dzg-ready" role="radiogroup" aria-label="Ready-made">
        {READY.map((r, i) => (
          <Tooltip key={r.label} content={r.label}>
            <button type="button" role="radio" aria-checked={i === at} aria-label={r.label} tabIndex={i === Math.max(0, at) ? 0 : -1} className="dzc-dab" style={{ "--dz-paint": "transparent", backgroundImage: `${r.stops.length ? `linear-gradient(135deg, ${r.stops.map((s) => `${s.color} ${s.at}%`).join(", ")})` : ""}, repeating-conic-gradient(rgb(127 127 127 / .38) 0 25%, transparent 0 50%)`, backgroundSize: "auto, 8px 8px" } as CSSProperties} onClick={() => pick(r.stops)} onKeyDown={(e) => press(e, i)} />
          </Tooltip>
        ))}
      </div>
    </div>
  );
}
const SHAPES: SegmentOption<string>[] = [
  { value: "", label: "Oval" },
  { value: "circle", label: "Circle" },
];
const nothing = () => {};

/** `mesh`: makes a mesh of it, where one can be. `board`: whether it can be dragged there, and if it reaches under the border. */
export const GradientCard = memo(function GradientCard({ blend, change, mesh, board }: { blend: Blend; change: (fn: (b: Blend) => Blend, merge?: string) => void; mesh?: (spots: Spot[]) => void; board?: "inside" | "edge" }) {
  const desk = useDesk();
  const book = useBook();
  const bar = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(0);
  const { stops, kind } = blend;
  const at = Math.min(picked, stops.length - 1);
  const stop = stops[at]!;
  const val = useMemo<Val>(() => ({ css: stop.color, set: true, mixed: false }), [stop.color]);
  const focus = (i: number) => requestAnimationFrame(() => bar.current?.querySelectorAll<HTMLElement>("[role=slider]")[i]?.focus());
  const paint = useCallback((v: string, merge?: string) => change((b) => ({ ...b, stops: b.stops.map((s, j) => (j === at ? { ...s, color: v || "transparent" } : s)) }), merge && `stop${at}-${merge}`), [change, at]);
  /** Moved past another, it is still the one that is picked. */
  const place = useLatest((i: number, to: number, merge?: string): number => {
    const next = moveStop(stops, i, to);
    change((b) => ({ ...b, stops: moveStop(b.stops, i, to).stops }), merge);
    setPicked(next.i);
    return next.i;
  });
  const take = (i: number) => {
    if (stops.length < 3) return;
    change((b) => ({ ...b, stops: b.stops.filter((_, j) => j !== i) }));
    const next = Math.min(i, stops.length - 2);
    setPicked(next);
    focus(next);
  };
  const where = (x: number): number => {
    const r = bar.current!.getBoundingClientRect();
    return Math.min(100, Math.max(0, Math.round(((x - r.left) / r.width) * 100)));
  };
  const drag = (e: ReactPointerEvent<HTMLElement>, from: number) => {
    const el = bar.current!;
    const id = e.pointerId;
    const grab = desk.grab();
    let i = from;
    let frame = 0;
    let x = e.clientX;
    el.setPointerCapture?.(id);
    const go = () => ((frame = 0), (i = place(i, where(x))));
    const move = (m: PointerEvent) => {
      // A finger that only rests on one doesn't move it.
      if (!frame && x === e.clientX && Math.abs(m.clientX - x) < 2) return;
      x = m.clientX;
      frame ||= requestAnimationFrame(go);
    };
    const end = () => {
      if (frame) cancelAnimationFrame(frame), go();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
      grab.end();
      focus(i);
    };
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== "Escape") return;
      k.preventDefault();
      k.stopPropagation();
      cancelAnimationFrame(frame);
      frame = 0;
      grab.back();
      end();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const on = (e.target as Element).closest<HTMLElement>("[role=slider]");
    if (on) {
      const i = Number(on.dataset.i);
      setPicked(i);
      on.focus();
      return drag(e, i);
    }
    const to = where(e.clientX);
    const i = stops.filter((s) => s.at <= to).length;
    const color = colorAt(stops, to, book);
    change((b) => ({ ...b, stops: [...b.stops.slice(0, i), { color, at: to }, ...b.stops.slice(i)] }));
    setPicked(i);
    focus(i);
  };
  const press = (e: KeyboardEvent, i: number) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    const to = by ? stops[i]!.at + by * (e.shiftKey ? 10 : 1) : e.key === "Home" ? 0 : e.key === "End" ? 100 : null;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      return take(i);
    }
    if (to === null) return;
    e.preventDefault();
    const now = place(i, Math.min(100, Math.max(0, to)), "stop-key");
    if (now !== i) focus(now);
  };
  const turn = useCallback((n: number | null, merge?: string) => change((b) => ({ ...b, angle: n ?? (b.kind === "linear" ? 180 : 0) }), merge), [change]);
  const across = useCallback((n: number | null, merge?: string) => change((b) => ({ ...b, x: n ?? 50 }), merge), [change]);
  const downTo = useCallback((n: number | null, merge?: string) => change((b) => ({ ...b, y: n ?? 50 }), merge), [change]);
  const setAt = useCallback((n: number | null, merge?: string) => void place(at, n ?? 0, merge), [place, at]);

  const last = stops.length - 1;
  const dots = (w: number, h: number): Handle[] => {
    const list = stops.flatMap((s, i): Handle[] => ((p) => (p ? [{ ...p, key: `s${i}`, paint: solid(s.color, book), on: i === at }] : []))(pointAt(blend, s.at, w, h)));
    return kind === "linear" ? list : [...list, { x: (blend.x / 100) * w, y: (blend.y / 100) * h, key: "mid" }];
  };
  const lines = (w: number, h: number): [Dot, Dot][] => ((a, b) => (kind === "conic" || !a || !b ? [] : [[a, b]]))(kind === "radial" ? { x: (blend.x / 100) * w, y: (blend.y / 100) * h } : pointAt(blend, stops[0]!.at, w, h), pointAt(blend, stops[last]!.at, w, h));
  /** From how it was as it was taken hold of, so a drag back to where it began ends as it began. */
  const hold = (key: string) => {
    const was = blend;
    if (key === "mid") return (to: Dot, w: number, h: number) => change(() => midTo(was, to, w, h));
    let i = Number(key.slice(1));
    setPicked(i);
    if (kind === "linear" && (i === 0 || i === last)) return (to: Dot, w: number, h: number, even: boolean) => change(() => endTo(was, i ? "end" : "start", to, w, h, even));
    if (kind === "radial" && i === last) return (to: Dot, w: number, h: number) => change(() => farTo(was, to, w, h));
    if (kind === "conic" && i === 0) return (to: Dot, w: number, h: number, even: boolean) => change(() => turnTo(was, to, w, h, even));
    return (to: Dot, w: number, h: number) => {
      const next = moveStop(was.stops, Number(key.slice(1)), alongAt(was, to, w, h));
      if (next.i !== i) setPicked((i = next.i));
      change(() => ({ ...was, stops: next.stops }));
    };
  };
  return (
    <>
      <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label="Kind of gradient" value={kind as Shape} options={mesh ? WITH_MESH : KINDS} onChange={(k) => (k === "mesh" ? mesh?.(meshOf(blend)) : change((b) => blendAs(b, k)))} />
      <div ref={bar} className="dzi-bar" role="group" aria-label="Colours along the gradient" style={{ "--dz-fill": along(stops, book, blend.space) } as CSSProperties} onPointerDown={down}>
        {stops.map((s, i) => (
          <span
            key={i}
            role="slider"
            tabIndex={i === at ? 0 : -1}
            data-i={i}
            data-on={i === at || undefined}
            className="dzi-stop"
            aria-label={`Colour ${i + 1} of ${stops.length}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(s.at)}
            aria-valuetext={`${num(s.at, 1)}%`}
            style={{ left: `${Math.min(100, Math.max(0, s.at))}%`, "--dz-paint": solid(s.color, book) } as CSSProperties}
            onFocus={() => setPicked(i)}
            onKeyDown={(e) => press(e, i)}
          />
        ))}
      </div>
      <Row label="Colour">
        <ColorField label={`Gradient colour ${at + 1}`} val={val} save={paint} />
      </Row>
      <Row label="At">
        <div className="dzi-held">
          <div className="dzi-main">
            <NumField label="Place on the gradient" value={stop.at} unit="%" save={setAt} />
          </div>
          <Tooltip content="Take this colour out">
            <IconButton size="sm" title="" label="Take this colour out" aria-disabled={stops.length < 3 || undefined} disabled={stops.length < 3} icon={<MinusIcon {...icon} />} onClick={() => take(at)} />
          </Tooltip>
          <Tooltip content="Turn the colours round">
            <IconButton size="sm" title="" label="Turn the colours round" icon={<ArrowLeftRightIcon {...icon} />} onClick={() => (setPicked(last - at), change((b) => ({ ...b, stops: [...b.stops].reverse().map((s) => ({ ...s, at: Math.round((100 - s.at) * 10) / 10 })) })))} />
          </Tooltip>
          <Tooltip content="Spread evenly">
            <IconButton size="sm" title="" label="Spread the colours evenly" icon={<AlignHorizontalDistributeCenterIcon {...icon} />} onClick={() => change((b) => ({ ...b, stops: evenly(b.stops) }))} />
          </Tooltip>
        </div>
      </Row>
      {kind !== "radial" && (
        <Row label="Angle">
          <div className="dzi-held">
            <div className="dzi-main">
              <NumField label="Gradient angle" value={blend.angle} unit="°" min={-360} max={360} save={turn} />
            </div>
            <Tooltip content="Turn by 90°">
              <IconButton size="sm" title="" label="Turn the gradient by 90°" icon={<RotateCwIcon {...icon} />} onClick={() => change((b) => ({ ...b, angle: (b.angle + 90) % 360 }))} />
            </Tooltip>
          </div>
        </Row>
      )}
      {kind !== "linear" && (
        <Row label="Middle">
          <Pair>
            <NumField label="Middle across" value={blend.x} prefix="X" unit="%" min={-100} max={200} save={across} />
            <NumField label="Middle down" value={blend.y} prefix="Y" unit="%" min={-100} max={200} save={downTo} />
          </Pair>
        </Row>
      )}
      {kind === "radial" && (
        <Row label="Shape">
          <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label="Shape of the gradient" value={blend.shape === "ellipse" ? "" : blend.shape} options={SHAPES} onChange={(shape) => change((b) => ({ ...b, shape }))} />
        </Row>
      )}
      <PickRow row="Mixed in" label="Colours mixed in" value={blend.space} options={SPACES} pick={(space) => change((b) => ({ ...b, space }))} />
      <Row label="Repeat">
        <Switch size="sm" aria-label="Repeat the gradient" checked={blend.repeat} onChange={(e) => ((repeat) => change((b) => ({ ...b, repeat, ...(repeat && b.stops.at(-1)!.at >= 100 ? { stops: b.stops.map((s) => ({ ...s, at: Math.round(s.at * 2.5) / 10 })) } : {}) })))(e.target.checked)} />
      </Row>
      <ReadyMade now={JSON.stringify(stops)} pick={(to) => (setPicked(0), change((b) => ({ ...b, stops: to })))} />
      {board && <BoardHandles handles={dots} lines={lines} ring={(w, h) => (kind === "conic" ? { at: { x: (blend.x / 100) * w, y: (blend.y / 100) * h }, r: ringOf(w, h) } : null)} edge={board === "edge"} take={hold} />}
    </>
  );
});

/** A mesh's settings: its spots on a small picture of it, dragged or moved by the arrow keys, and the picked one's colour, place and reach. */
export function MeshCard({ spots, change, blend, board }: { spots: readonly Spot[]; change: (fn: (s: readonly Spot[]) => readonly Spot[], merge?: string) => void; blend: (b: Blend) => void; board?: boolean }) {
  const desk = useDesk();
  const book = useBook();
  const pad = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, spots.length - 1);
  const spot = spots[at]!;
  const val = useMemo<Val>(() => ({ css: spot.color, set: true, mixed: false }), [spot.color]);
  const put = useLatest((i: number, to: Partial<Spot>, merge?: string) => change((list) => list.map((s, j) => (j === i ? { ...s, ...to } : s)), merge));
  const paint = useCallback((v: string, merge?: string) => put(at, { color: v || "#ffffff" }, merge && `spot${at}-${merge}`), [put, at]);
  const within = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
  const focus = (i: number) => requestAnimationFrame(() => pad.current?.querySelectorAll<HTMLElement>("[data-spot]")[i]?.focus());
  const add = () => {
    change((list) => [...list, { x: 50, y: 50, far: 50, color: spot.color }]);
    setPicked(spots.length);
    focus(spots.length);
  };
  const away = (i: number) => {
    if (spots.length < 3) return;
    change((list) => list.filter((_, j) => j !== i));
    const next = Math.min(i, spots.length - 2);
    setPicked(next);
    focus(next);
  };
  const down = (e: ReactPointerEvent<HTMLElement>, i: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.focus();
    setPicked(i);
    el.setPointerCapture?.(e.pointerId);
    const grab = desk.grab();
    let frame = 0;
    let m: PointerEvent = e.nativeEvent;
    const go = () => {
      frame = 0;
      const r = pad.current!.getBoundingClientRect();
      put(i, { x: within(((m.clientX - r.left) / r.width) * 100), y: within(((m.clientY - r.top) / r.height) * 100) });
    };
    const move = (n: PointerEvent) => {
      if (m === e.nativeEvent && Math.hypot(n.clientX - m.clientX, n.clientY - m.clientY) < 2) return;
      m = n;
      frame ||= requestAnimationFrame(go);
    };
    const end = () => {
      if (frame) cancelAnimationFrame(frame), go();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      grab.end();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
  const press = (e: KeyboardEvent, i: number) => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (e.key === "Delete" || e.key === "Backspace") e.preventDefault(), away(i);
    if (!by) return;
    e.preventDefault();
    const n = e.shiftKey ? 10 : 1;
    put(i, { x: within(spots[i]!.x + by[0] * n), y: within(spots[i]!.y + by[1] * n) }, `spot-key${i}`);
  };
  return (
    <>
      <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label="Kind of gradient" value={"mesh" as Shape} options={WITH_MESH} onChange={(k) => k !== "mesh" && blend(blendOf(spots, k))} />
      <div ref={pad} className="dzg-pad" role="group" aria-label="Colours of the mesh" style={{ "--dz-fill": meshPaint(spots, book) } as CSSProperties}>
        {spots.map((s, i) => (
          <button key={i} type="button" data-spot data-on={i === at || undefined} aria-pressed={i === at} aria-label={`Colour ${i + 1} of ${spots.length}, ${num(s.x, 0)}% across, ${num(s.y, 0)}% down`} tabIndex={i === at ? 0 : -1} className="dzg-spot" style={{ left: `${within(s.x)}%`, top: `${within(s.y)}%`, "--dz-paint": solid(s.color, book) } as CSSProperties} onFocus={() => setPicked(i)} onPointerDown={(e) => down(e, i)} onKeyDown={(e) => (e.key === "Tab" ? nothing() : press(e, i))} />
        ))}
      </div>
      <Row label="Colour">
        <div className="dzi-held">
          <div className="dzi-main">
            <ColorField label={`Mesh colour ${at + 1}`} val={val} save={paint} />
          </div>
          <Tooltip content="Take this colour out">
            <IconButton size="sm" title="" label="Take this colour out" aria-disabled={spots.length < 3 || undefined} disabled={spots.length < 3} icon={<MinusIcon {...icon} />} onClick={() => away(at)} />
          </Tooltip>
          <Tooltip content="Add a colour">
            <IconButton size="sm" title="" label="Add a colour" aria-disabled={spots.length >= MOST_SPOTS || undefined} disabled={spots.length >= MOST_SPOTS} icon={<PlusIcon {...icon} />} onClick={add} />
          </Tooltip>
        </div>
      </Row>
      <Row label="Place">
        <Pair>
          <NumField label="Colour across" value={spot.x} prefix="X" unit="%" min={-50} max={150} save={(n, merge) => put(at, { x: n ?? 50 }, merge)} />
          <NumField label="Colour down" value={spot.y} prefix="Y" unit="%" min={-50} max={150} save={(n, merge) => put(at, { y: n ?? 50 }, merge)} />
        </Pair>
      </Row>
      <NumberRow label="Reach" name="How far the colour reaches" value={spot.far} unit="%" min={1} max={200} save={(n, merge) => put(at, { far: n ?? 65 }, merge)} />
      {board && <BoardHandles handles={(w, h) => spots.map((s, i) => ({ key: `s${i}`, x: (s.x / 100) * w, y: (s.y / 100) * h, paint: solid(s.color, book), on: i === at }))} take={(key) => ((i) => (setPicked(i), (to: Dot, w: number, h: number) => put(i, { x: Math.round((to.x / w) * 1000) / 10, y: Math.round((to.y / h) * 1000) / 10 })))(Number(key.slice(1)))} />}
    </>
  );
}
