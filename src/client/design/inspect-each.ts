/**
 * "+10", "*2" or "50%" typed into a field: a sum that goes on from what is there, for each of several from its own number, in one step to
 * undo. A length knows its property. A plain number only knows how it is saved, so what saving one does to each element is looked at first.
 */
import { numberOf, parentFlow, type Change, type Desk } from "./inspect-desk.js";
import type { Plan } from "./inspect-fields.js";
import { readSum } from "./many.js";
import { parseLen, sizeChange, writeLen, type Axis, type Flow, type Len, type Patch, type Styles, type TokenBook } from "./inspect-values.js";

const held = (n: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, Math.round(n * 1000) / 1000));
const several = (desk: Desk) => desk.target().nodes.length > 1;

interface Of {
  label: string;
  props: readonly string[];
  unit: string;
  min?: number | undefined;
  max?: number | undefined;
  plan?: Plan | undefined;
  /** What each holds, where its property says more than this one length. */
  own?: ((now: Styles) => string) | undefined;
  /** Saved some other way, and the same for all of them: the number that shows, and how a new one is saved. */
  from?: (() => Len) | undefined;
  save?: ((v: string) => void) | undefined;
}
/** False when it isn't such a sum: then it is a value, read as any other. */
export function eachLength(desk: Desk, book: TokenBook, { label, props, unit, min, max, plan, own: read, from, save }: Of, typed: string): boolean {
  // A number counted in percent is one: "50%" is where it goes, and not half of it.
  const s = readSum(typed, { minus: min !== undefined && min >= 0, share: unit !== "%" && several(desk) });
  if (!s) return false;
  const sum = (own: Len): string => (s.unit && s.unit !== own.unit ? writeLen(own) : writeLen({ n: held(s.by(own.n), min, max), unit: own.unit }));
  if (from && save) return save(sum(from())), true;
  const next = (id: string, now: Styles, p: string): string => sum(read ? numberOf(read(now), book, unit) : numberOf(now[p] ?? "", book, unit, desk.css(id)?.[p]));
  // One with no limit has nothing to go on from.
  const none = (id: string, now: Styles, p: string) => !read && (now[p] ?? desk.css(id)?.[p]) === "none";
  desk.change(label, (n, now) => (plan ? plan(next(n.id, now, props[0]!), now) : Object.fromEntries(props.filter((p) => !none(n.id, now, p)).map((p) => [p, next(n.id, now, p)]))));
  return true;
}
/** A width or a height: one that fills or hugs goes on from how large it came out. `also`: what comes with a new one. */
export function eachSize(desk: Desk, book: TokenBook, axis: Axis, label: string, typed: string, also?: (now: Styles, axis: Axis, flow: Flow, to: string) => Patch): boolean {
  const s = readSum(typed, { minus: true, share: several(desk) });
  if (!s || (s.unit && s.unit !== "px")) return false;
  desk.change(label, (n, now) => {
    const own = numberOf(now[axis] ?? "", book, "px", desk.css(n.id)?.[axis]);
    const px = own.unit === "px" ? own : (parseLen(desk.css(n.id)?.[axis] ?? "") ?? own);
    if (!px.n) return {};
    const flow = parentFlow(desk.target(), n.id, desk.css);
    const to = writeLen({ n: held(s.by(px.n), 0), unit: px.unit });
    return { ...sizeChange(now, axis, flow, to), ...also?.(now, axis, flow, to) };
  });
  return true;
}

type Save = (n: number | null, merge?: string) => void;
/** What saving this number would do, without doing it. */
function would(desk: Desk, save: Save, n: number): { label: string; to: Change } | null {
  const { change, edit, stack } = desk;
  let got: { label: string; to: Change } | null = null;
  desk.change = (label, to) => void (got = { label, to });
  desk.edit = desk.stack = () => {};
  try {
    save(n);
  } finally {
    Object.assign(desk, { change, edit, stack });
  }
  return got;
}
const patchOf = (to: Change, n: Parameters<Extract<Change, (...a: never[]) => unknown>>[0], now: Styles): Patch => (typeof to === "function" ? to(n, now) : to);
export function eachNumber(desk: Desk, save: Save, o: { value: number; mixed?: boolean | undefined; unit: string; min: number; max: number; each?: ((by: (n: number) => number) => void) | undefined }, typed: string): boolean {
  const s = readSum(typed, { minus: o.min >= 0, share: o.unit !== "%" && several(desk) });
  if (!s) return false;
  if (o.each) return o.each((n) => held(s.by(n), o.min, o.max)), true;
  if (!o.mixed) return save(held(s.by(o.value), o.min, o.max)), true;
  // Two numbers saved say how the field counts, a percent of one or a turn in degrees; from that, what each one's own number is.
  const lo = Math.min(o.max, Math.max(o.min, 10));
  const hi = lo + 10 <= o.max ? lo + 10 : Math.max(o.min, lo - 10);
  const [a, b] = [would(desk, save, lo), would(desk, save, hi)];
  if (!a || !b || lo === hi) return false;
  const len = (v: string | null | undefined): Len | null => (v ? parseLen(v) : null);
  const own = new Map<string, number>();
  let missed = false;
  const each = (n: Parameters<typeof patchOf>[1], now: Styles): Patch => {
    const [pa, pb] = [patchOf(a.to, n, now), patchOf(b.to, n, now)];
    for (const k of Object.keys(pa)) {
      const [x, y, z] = [len(pa[k]), len(pb[k]), len(now[k] ?? desk.css(n.id)?.[k])];
      if (!x || !y || !z || x.n === y.n || x.unit !== y.unit || (z.unit !== x.unit && z.n)) continue;
      own.set(n.id, lo + ((z.n - x.n) * (hi - lo)) / (y.n - x.n));
      break;
    }
    const v = own.get(n.id);
    if (v === undefined) return (missed = true), {};
    return patchOf(would(desk, save, held(s.by(v), o.min, o.max))!.to, n, now);
  };
  const nodes = desk.target().nodes;
  desk.change(a.label, (n, now) => each(n, now));
  if (missed && own.size < nodes.length) desk.tell("Some have no number of their own to go on from");
  return true;
}
