/**
 * The pace of a move, in a card of the right panel: a ready-made one by name, drawn as a curve that is pulled by its two handles, or a
 * spring by how stiff it is and how much it is held back; and a dot that goes at that pace, over and over.
 */
import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { SelectOption } from "@/components/affect/select";
import { EASE, easeCss, pointsOf, readSpring, springFor, springMs, springOf, writeSpring, type Timing } from "../../design-motion.js";
import { useDesk } from "./inspect-desk.js";
import { NumberRow, Pick, Row, useLatest } from "./inspect-fields.js";
import { num } from "./inspect-values.js";

const CALM = "(prefers-reduced-motion: reduce)";
/** Whether this computer asks for less motion, and follows it as it changes. */
export const useCalm = (): boolean =>
  useSyncExternalStore(
    (told) => {
      const m = matchMedia(CALM);
      m.addEventListener("change", told);
      return () => m.removeEventListener("change", told);
    },
    () => matchMedia(CALM).matches,
  );

const SPRINGY = "spring";
const PACES: SelectOption[] = [
  { value: EASE, label: "Quick start" },
  { value: "ease-out", label: "Slow end" },
  { value: "ease-in", label: "Slow start" },
  { value: "ease-in-out", label: "Gentle" },
  { value: "linear", label: "Even" },
  { value: "cubic-bezier(0.34, 1.56, 0.64, 1)", label: "A little past" },
  { value: SPRINGY, label: "Springy" },
];
const OWN = "own";
/** The keywords as the curves they stand for. */
const KEYWORDS: Record<string, readonly number[]> = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1] };
type Four = readonly [number, number, number, number];
const fourOf = (ease: string): Four | null => {
  const four = KEYWORDS[ease] ?? /^cubic-bezier\(([^()]+)\)$/.exec(ease)?.[1]!.split(",").map(Number);
  return four?.length === 4 ? (four as unknown as Four) : null;
};
/** The pace by its name, for a row. */
export const paceName = (ease: string): string => (readSpring(ease) ? "Springy" : (PACES.find((p) => p.value === ease)?.label ?? "Its own"));

/** What is drawn runs from a bit under where it starts to a bit past where it ends. */
const [LOW, HIGH] = [-0.4, 1.4];
const upTo = (v: number) => ((HIGH - v) / (HIGH - LOW)) * 100;
const keep = (n: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, n)) * 100) / 100;
function pathOf(ease: string): string {
  const four = fourOf(ease);
  if (four) return `M0 ${upTo(0)}C${four[0] * 100} ${upTo(four[1])} ${four[2] * 100} ${upTo(four[3])} 100 ${upTo(1)}`;
  const steps = Number(/^steps\((\d+)/.exec(ease)?.[1] ?? 0);
  const points = steps ? Array.from({ length: steps }, (_, i) => [{ at: i / steps, v: i / steps }, { at: (i + 1) / steps, v: i / steps }]).flat().concat({ at: 1, v: 1 }) : (pointsOf(easeCss(ease)) ?? []);
  return points.map((p, i) => `${i ? "L" : "M"}${num(p.at * 100, 2)} ${num(upTo(p.v), 2)}`).join("");
}

const Curve = memo(function Curve({ ease, save }: { ease: string; save: (ease: string, merge?: string) => void }) {
  const desk = useDesk();
  const box = useRef<HTMLDivElement>(null);
  const four = fourOf(ease);
  const now = useRef(four);
  now.current = four;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const put = (at: 0 | 1, x: number, y: number, merge?: string) => {
    const next = [...(now.current ?? [0, 0, 1, 1])] as [number, number, number, number];
    next[at * 2] = keep(x, 0, 1);
    next[at * 2 + 1] = keep(y, LOW, HIGH);
    now.current = next;
    save(`cubic-bezier(${next.join(", ")})`, merge);
  };
  const down = (e: ReactPointerEvent<HTMLElement>, at: 0 | 1) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stop.current?.();
    const el = e.currentTarget;
    el.focus();
    const r = box.current!.getBoundingClientRect();
    const grab = desk.grab();
    let [frame, last] = [0, { x: e.clientX, y: e.clientY }];
    let going = false;
    el.setPointerCapture?.(e.pointerId);
    const go = () => ((frame = 0), put(at, (last.x - r.left) / r.width, HIGH - ((last.y - r.top) / r.height) * (HIGH - LOW)));
    const move = (m: PointerEvent) => {
      if (!going && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 2) return;
      going = true;
      last = { x: m.clientX, y: m.clientY };
      frame ||= requestAnimationFrame(go);
    };
    const end = (back?: boolean) => {
      stop.current = null;
      if (frame) cancelAnimationFrame(frame), !back && go();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key, true);
      if (back) grab.back();
      else grab.end();
    };
    const up = () => end();
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== "Escape") return;
      k.preventDefault();
      k.stopPropagation();
      end(true);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key, true);
    stop.current = up;
  };
  const press = (e: KeyboardEvent, at: 0 | 1) => {
    const by = e.shiftKey ? 0.1 : 0.01;
    const [dx, dy] = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key] ?? [];
    if (dx === undefined || dy === undefined || !now.current) return;
    e.preventDefault();
    put(at, now.current[at * 2]! + dx, now.current[at * 2 + 1]! + dy, `pace${at}`);
  };
  return (
    <div className="dzi-pace">
      <div className="dzi-pace__in" ref={box}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="dzi-pace__edge" d={`M0 ${upTo(0)}H100M0 ${upTo(1)}H100`} />
          {four && <path className="dzi-pace__arm" d={`M0 ${upTo(0)}L${four[0] * 100} ${upTo(keep(four[1], LOW, HIGH))}M100 ${upTo(1)}L${four[2] * 100} ${upTo(keep(four[3], LOW, HIGH))}`} />}
          <path className="dzi-pace__line" d={pathOf(ease)} />
        </svg>
        {four &&
          ([0, 1] as const).map((at) => (
            <button
              key={at}
              type="button"
              className="dzi-pace__grip"
              aria-label={`${at ? "End" : "Start"} of the curve, ${Math.round(four[at * 2]! * 100)} across, ${Math.round(four[at * 2 + 1]! * 100)} up`}
              style={{ left: `${four[at * 2]! * 100}%`, top: `${upTo(keep(four[at * 2 + 1]!, LOW, HIGH))}%` } as CSSProperties}
              onPointerDown={(e) => down(e, at)}
              onKeyDown={(e) => press(e, at)}
            />
          ))}
      </div>
    </div>
  );
});
/** How far to either side of its way a pace goes, so the dot has the room for it: 0 to 1 when it goes past neither end. */
function reach(ease: string): [number, number] {
  const four = fourOf(ease);
  const all = four ? [four[1], four[3]] : (pointsOf(easeCss(ease)) ?? []).map((p) => p.v);
  return [Math.min(0, ...all), Math.max(1, ...all)];
}
/** Goes across at the pace, waits a moment at the end, and goes again. */
const Runner = memo(function Runner({ ease, ms }: { ease: string; ms: number }) {
  const dot = useRef<HTMLSpanElement>(null);
  const calm = useCalm();
  useEffect(() => {
    const el = dot.current;
    if (!el || calm) return;
    let run: Animation | undefined;
    let wait = 0;
    const long = Math.min(4000, Math.max(120, ms));
    const [lo, hi] = reach(ease);
    const at = (v: number) => `${num(((v - lo) / (hi - lo)) * 100, 1)}%`;
    el.style.left = at(0);
    const go = () => {
      try {
        run = el.animate({ left: [at(0), at(1)] }, { duration: long, easing: easeCss(ease), fill: "forwards" });
      } catch {
        return; // a pace this browser can't read
      }
      run.onfinish = () => (wait = window.setTimeout(go, 700));
    };
    wait = window.setTimeout(go, 120);
    return () => {
      window.clearTimeout(wait);
      if (run) run.onfinish = null;
      run?.cancel();
    };
  }, [ease, ms, calm]);
  return (
    <div className="dzi-pace__track" aria-hidden>
      <span>
        <span ref={dot} />
      </span>
    </div>
  );
});

/** `ms` and `ease`: as they are. `put`: changes either or both; a spring takes the time it takes. */
export const PaceRows = memo(function PaceRows({ ms, ease, mixed, put }: { ms: number; ease: string; mixed?: boolean; put: (label: string, to: Timing, merge?: string) => void }) {
  // A style keeps only the curve of a spring: what it was is read back out of it.
  const spring = useMemo(() => readSpring(ease) ?? springOf(ease, ms), [ease, ms]);
  const value = mixed ? "" : spring ? SPRINGY : (PACES.find((p) => p.value === ease)?.value ?? OWN);
  const options = useMemo(() => (value === OWN ? [...PACES, { value: OWN, label: "Its own" }] : PACES), [value]);
  const pick = useLatest((v: string) => {
    if (v === SPRINGY) put("Pace", { ease: writeSpring(180, 12), ms: springMs(180, 12) });
    else if (v !== OWN) put("Pace", { ease: v });
  });
  const draw = useLatest((to: string, merge?: string) => put("Pace", { ease: to }, merge));
  const bend = (key: "stiffness" | "damping") => (n: number | null, merge?: string) => {
    if (!spring) return;
    const next = { ...spring, [key]: n ?? (key === "stiffness" ? 180 : 12) };
    put(key === "stiffness" ? "Stiffness" : "Damping", { ease: writeSpring(next.stiffness, next.damping), ms: springMs(next.stiffness, next.damping) }, merge);
  };
  return (
    <>
      <Row label="Pace">
        <Pick label="Pace" value={value} mixed={mixed} options={options} pick={pick} />
      </Row>
      {!mixed && (
        <Row wide>
          <Curve ease={ease} save={draw} />
          <Runner ease={ease} ms={ms} />
        </Row>
      )}
      {!mixed && spring && (
        <>
          <NumberRow label="Stiffness" value={spring.stiffness} min={1} max={2000} step={5} save={bend("stiffness")} />
          <NumberRow label="Damping" value={spring.damping} min={1} max={200} save={bend("damping")} />
        </>
      )}
    </>
  );
});
/** What a longer or shorter time makes of a pace: a spring swings as it did, only slower or quicker. */
export function paceFor(ease: string, ms: number): Timing {
  const s = readSpring(ease);
  if (!s) return { ms };
  const next = springFor(s.stiffness, s.damping, ms);
  return { ms, ease: writeSpring(next.stiffness, next.damping) };
}
