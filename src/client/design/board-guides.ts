/**
 * Guides, rulers and the lines pulled out of them, over the board. It runs in the board's frame, which is handed `boardGuides` as text
 * beside its own script (board-script.ts), so nothing from outside may be used in it but `o`.
 *
 * All of it is painted on canvases of the screen's own pixels: every line is whole at every zoom, and hundreds of them are one element.
 * They are painted again only when the view, a frame's box, what is selected or the guides themselves changed; a board at rest, and a
 * drag that changes none of these, cost one comparison.
 */
import type { bandsOf, DesignGuide, PulledLines } from "../../design-guides.js";
import type { BoardEdit, Box } from "./board-script.js";

export interface GuidedFrame {
  id: string;
  x: number;
  y: number;
  /** As laid out. */
  bw: number;
  bh: number;
  guides?: DesignGuide[];
  lines?: PulledLines;
}
/** Something a drag may land on. `edge`: for an edge only, not for a middle. Without a box it is not shown as it is met. */
export interface Snap {
  at: number;
  box?: Box;
  edge?: true;
}
export type LineEdit = Extract<BoardEdit, { op: "line" }>;
interface Host {
  over: HTMLElement;
  view: { x: number; y: number; z: number };
  frames: () => Iterable<GuidedFrame>;
  /** `rulers` false where nothing can be changed. */
  on: () => { guides: boolean; rulers: boolean; lines: PulledLines | null };
  bands: typeof bandsOf;
  need: () => void;
}

export function boardGuides(o: Host) {
  const { view } = o;
  /** How deep a ruler is. */
  const DEEP = 20;
  const canvas = (cls: string, first = false) => {
    const el = document.createElement("canvas");
    el.className = cls;
    el.setAttribute("aria-hidden", "true");
    if (first) o.over.prepend(el);
    else o.over.append(el);
    return el;
  };
  const under = canvas("dz-guides", true);
  const top = canvas("dz-rule");
  const side = canvas("dz-rule");
  const corner = document.createElement("div");
  corner.className = "dz-rule";
  const said = document.createElement("div");
  said.className = "dz-at";
  o.over.append(corner, said);
  /** Counted up when something the comparison below can't see has changed. */
  let turn = 0;
  let wasUnder = "";
  let wasRule = "";
  /** The line in hand: which it was, and where it would be now (null: let go here, it is gone). */
  let held: { axis: "x" | "y"; from: { frame: string | null; at: number } | null; to: { frame: string | null; at: number } | null } | null = null;
  let hot: { axis: "x" | "y"; frame: string | null; at: number } | null = null;
  let colors: { line: string; muted: string; back: string; soft: string; edge: string; font: string } | null = null;
  const look = () => {
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(`--dz-${n}`).trim();
    return (colors ??= { line: v("line") || "#2f6bdf", muted: v("muted") || "#777", back: v("back") || "#fff", soft: v("soft") || "rgb(47 107 223 / .16)", edge: v("edge") || "rgb(127 127 127 / .3)", font: v("font") || "system-ui" });
  };
  const byId = (id: string | null) => (id === null ? null : ([...o.frames()].find((f) => f.id === id) ?? null));
  /** A canvas as big as it is shown, in the screen's own pixels, wiped. */
  const fresh = (el: HTMLCanvasElement, w: number, h: number) => {
    const k = devicePixelRatio || 1;
    const [pw, ph] = [Math.round(w * k), Math.round(h * k)];
    if (el.width !== pw || el.height !== ph) {
      el.width = pw;
      el.height = ph;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    }
    const g = el.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);
    return { g, k };
  };
  const shown = (el: HTMLElement, on: boolean) => ((el.style.display = on ? "block" : "none"), on);

  function paintUnder(is: ReturnType<Host["on"]>) {
    const { g, k } = fresh(under, innerWidth, innerHeight);
    const X = (n: number) => Math.round((n * view.z + view.x) * k);
    const Y = (n: number) => Math.round((n * view.z + view.y) * k);
    const [W, H] = [under.width, under.height];
    const hair = Math.max(1, Math.round(k));
    for (const f of o.frames()) {
      const [l, t, r, b] = [X(f.x), Y(f.y), X(f.x + f.bw), Y(f.y + f.bh)];
      if (r <= 0 || b <= 0 || l >= W || t >= H) continue;
      if (is.guides)
        // The first of the list is in front.
        for (const guide of [...(f.guides ?? [])].reverse()) {
          if (guide.off) continue;
          g.fillStyle = guide.color;
          g.globalAlpha = guide.show / 100;
          if (guide.kind === "grid") {
            const step = guide.size;
            if (step * view.z < 4) continue;
            const from = (at: number, view: number) => Math.max(1, Math.ceil((-view / o.view.z - at) / step));
            for (let i = from(f.x, view.x), x = 0; i * step < f.bw && (x = X(f.x + i * step)) < W; i++) g.fillRect(x, Math.max(0, t), hair, Math.min(H, b) - Math.max(0, t));
            for (let i = from(f.y, view.y), y = 0; i * step < f.bh && (y = Y(f.y + i * step)) < H; i++) g.fillRect(Math.max(0, l), y, Math.min(W, r) - Math.max(0, l), hair);
          } else {
            const down = guide.kind === "columns";
            for (const [at, wide] of o.bands(guide, down ? f.bw : f.bh)) {
              // Cut at the frame's own edge: a guide too wide for it says so by not all being there.
              const [p, q] = down ? [Math.max(l, X(f.x + at)), Math.min(r, X(f.x + at + wide))] : [Math.max(t, Y(f.y + at)), Math.min(b, Y(f.y + at + wide))];
              if (q <= p) continue;
              if (down) g.fillRect(p, Math.max(0, t), q - p, Math.min(H, b) - Math.max(0, t));
              else g.fillRect(Math.max(0, l), p, Math.min(W, r) - Math.max(0, l), q - p);
            }
          }
        }
      g.globalAlpha = 1;
    }
    if (!is.rulers) return;
    g.fillStyle = look().line;
    const line = (axis: "x" | "y", f: GuidedFrame | null, at: number, bold: boolean) => {
      const thick = bold ? hair * 2 : hair;
      g.globalAlpha = bold ? 1 : 0.75;
      if (axis === "x") g.fillRect(X((f?.x ?? 0) + at), f ? Y(f.y) : 0, thick, f ? Y(f.y + f.bh) - Y(f.y) : H);
      else g.fillRect(f ? X(f.x) : 0, Y((f?.y ?? 0) + at), f ? X(f.x + f.bw) - X(f.x) : W, thick);
    };
    const all = (id: string | null, f: GuidedFrame | null, lines: PulledLines | null | undefined) => {
      for (const axis of ["x", "y"] as const)
        for (const at of lines?.[axis] ?? []) {
          if (held?.axis === axis && held.from?.frame === id && held.from.at === at) continue;
          line(axis, f, at, hot?.axis === axis && hot.frame === id && hot.at === at);
        }
    };
    all(null, null, is.lines);
    for (const f of o.frames()) all(f.id, f, f.lines);
    if (held?.to) line(held.axis, byId(held.to.frame), held.to.at, true);
    g.globalAlpha = 1;
  }

  const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000];
  function paintRule(el: HTMLCanvasElement, axis: "x" | "y", zero: number, on: [number, number] | null) {
    const long = axis === "x" ? innerWidth : innerHeight;
    const { g, k } = fresh(el, axis === "x" ? long : DEEP, axis === "x" ? DEEP : long);
    const c = look();
    const off = view[axis];
    const at = (n: number) => Math.round(((zero + n) * view.z + off) * k);
    const hair = Math.max(1, Math.round(k));
    const deep = Math.round(DEEP * k);
    /** Along the ruler and in from its outer edge, whichever way it runs. */
    const box = (a: number, len: number, from: number, to: number) => (axis === "x" ? g.fillRect(a, from, len, to - from) : g.fillRect(from, a, to - from, len));
    g.fillStyle = c.back;
    box(0, Math.round(long * k), 0, deep);
    if (on) {
      g.fillStyle = c.soft;
      box(at(on[0]), Math.max(hair, at(on[1]) - at(on[0])), 0, deep);
    }
    g.fillStyle = c.edge;
    box(0, Math.round(long * k), deep - hair, deep);
    g.font = `${9.5 * k}px ${c.font}`;
    g.textBaseline = "middle";
    const words = (n: number, color: string, end = false) => {
      const text = String(Math.round(n * 10) / 10);
      g.fillStyle = color;
      g.save();
      if (axis === "x") g.translate(at(n) + (end ? -4 : 4) * k, 8.5 * k);
      else {
        g.translate(8.5 * k, at(n) + (end ? 4 : -4) * k);
        g.rotate(-Math.PI / 2);
      }
      g.textAlign = end ? "right" : "left";
      g.fillText(text, 0, 0);
      g.restore();
    };
    const step = STEPS.find((s) => s * view.z >= 56) ?? 100_000;
    const small = [10, 5, 2].map((n) => step / n).find((s) => s * view.z >= 5 && (s >= 1 || view.z >= 6)) ?? step;
    const first = Math.floor((-off / view.z - zero) / small) * small;
    const wide = (n: number) => (String(Math.round(n)).length * 6 + 10) / view.z;
    /** Room for a number of the selection's own: it is said rather than the ruler's. */
    const taken = (n: number) => !!on && (axis === "x" ? (n + wide(n) > on[0] - wide(on[0]) && n < on[0]) || (n + wide(n) > on[1] && n < on[1] + wide(on[1])) || (n >= on[0] && n < on[1]) : (n - wide(n) < on[1] + wide(on[1]) && n > on[1]) || (n - wide(n) < on[0] && n > on[0] - wide(on[0])) || (n > on[0] && n <= on[1]));
    for (let i = 0, n = first; at(n) < long * k && i < 2000; i++, n = first + i * small) {
      const big = Math.abs(n / step - Math.round(n / step)) < 1e-6;
      g.fillStyle = big ? c.muted : c.edge;
      box(at(n), hair, deep - (big ? 7 : 4) * k, deep);
      if (big && !taken(n)) words(n, c.muted);
    }
    if (!on) return;
    g.fillStyle = c.line;
    for (const n of on) box(at(n), hair, 0, deep);
    // Before its first edge and after its last, so both have room however small it is.
    if (axis === "x") words(on[0], c.line, true), words(on[1], c.line);
    else words(on[0], c.line), words(on[1], c.line, true);
  }

  /** Called at every painted frame. `sel`: around what is selected; `zero`: the frame it is in, from whose corner is counted. */
  function paint(sel: Box | null, zero: string | null) {
    const is = o.on();
    let has = is.rulers && !!(held || is.lines);
    let key = `${turn},${view.x},${view.y},${view.z},${innerWidth},${innerHeight},${devicePixelRatio},${is.guides},${is.rulers}`;
    const where = key;
    for (const f of o.frames()) {
      if (!(is.guides && f.guides) && !(is.rulers && f.lines) && held?.to?.frame !== f.id) continue;
      has = true;
      key += `|${f.id},${f.x},${f.y},${f.bw},${f.bh}`;
    }
    if (held) key += `|${held.to?.frame},${held.to?.at}`;
    if (key !== wasUnder) {
      wasUnder = key;
      if (shown(under, has)) paintUnder(is);
    }
    const from = is.rulers ? byId(zero) : null;
    const rule = is.rulers ? `${where}|${from?.x},${from?.y}|${sel?.x},${sel?.y},${sel?.w},${sel?.h}` : "";
    if (rule === wasRule) return;
    wasRule = rule;
    for (const el of [top, side, corner]) shown(el, is.rulers);
    if (!is.rulers) return;
    const [x, y] = [from?.x ?? 0, from?.y ?? 0];
    paintRule(top, "x", x, sel && [sel.x - x, sel.x + sel.w - x]);
    paintRule(side, "y", y, sel && [sel.y - y, sel.y + sel.h - y]);
  }

  /** What there is to take hold of at a point: a ruler, to pull a line out of, or a line. */
  function hit(x: number, y: number, near = 4): { axis: "x" | "y"; line: { frame: string | null; at: number } | null } | "corner" | null {
    const is = o.on();
    if (!is.rulers) return null;
    if (x < DEEP && y < DEEP) return "corner";
    if (x < DEEP || y < DEEP) return { axis: x < DEEP ? "x" : "y", line: null };
    let best: { axis: "x" | "y"; line: { frame: string | null; at: number }; far: number } | null = null;
    const look = (frame: GuidedFrame | null, lines: PulledLines | null | undefined) => {
      if (!lines) return;
      for (const axis of ["x", "y"] as const) {
        const across = axis === "x" ? y : x;
        const start = frame ? (axis === "x" ? frame.y : frame.x) * view.z + (axis === "x" ? view.y : view.x) : -Infinity;
        if (frame && (across < start - near || across > start + (axis === "x" ? frame.bh : frame.bw) * view.z + near)) continue;
        for (const at of lines[axis]) {
          const far = Math.abs(((frame?.[axis] ?? 0) + at) * view.z + view[axis] - (axis === "x" ? x : y));
          if (far <= near && (!best || far < best.far)) best = { axis, line: { frame: frame?.id ?? null, at }, far };
        }
      }
    };
    look(null, is.lines);
    for (const f of o.frames()) look(f, f.lines);
    return best as { axis: "x" | "y"; line: { frame: string | null; at: number } } | null;
  }
  /** The cursor for what is there. `near`: under nought where something else is in front of the lines. */
  const hover = (x: number, y: number, near: number): string | null => {
    const at = hit(x, y, near);
    const line = at && at !== "corner" && at.line ? { axis: at.axis, ...at.line } : null;
    if (JSON.stringify(line) !== JSON.stringify(hot)) (hot = line), turn++, o.need();
    return !at || at === "corner" ? null : at.axis === "x" ? "ew-resize" : "ns-resize";
  };

  /** A line following the pointer. `near`: what it may land on in the frame under it. */
  function pull(axis: "x" | "y", from: { frame: string | null; at: number } | null, ask: { snapped: (n: number) => number; near: (frame: string) => Snap[] }) {
    held = { axis, from, to: from };
    const kept = new Map<string, Snap[]>();
    return {
      step(x: number, y: number, free: boolean) {
        const [wx, wy] = [(x - view.x) / view.z, (y - view.y) / view.z];
        // Back over its ruler, or off the board, it is let go of.
        const gone = (axis === "x" ? x < DEEP : y < DEEP) || x < 0 || y < 0 || x > innerWidth || y > innerHeight;
        const f = [...o.frames()].reverse().find((f) => wx >= f.x && wy >= f.y && wx <= f.x + f.bw && wy <= f.y + f.bh);
        let at = ask.snapped((axis === "x" ? wx : wy) - (f?.[axis] ?? 0));
        if (f && !free) {
          if (!kept.has(f.id)) kept.set(f.id, ask.near(f.id));
          let best = 6 / view.z;
          const to = axis === "x" ? wx : wy;
          for (const s of kept.get(f.id)!) if (Math.abs(s.at - to) < best) (best = Math.abs(s.at - to)), (at = Math.round((s.at - f[axis]) * 100) / 100);
        }
        held!.to = gone ? null : { frame: f?.id ?? null, at };
        said.textContent = gone ? "Take away" : `${axis.toUpperCase()} ${at}`;
        said.style.display = "block";
        const w = said.offsetWidth;
        said.style.transform = `translate(${Math.round(Math.min(innerWidth - w - 4, Math.max(DEEP + 4, x + 12)))}px, ${Math.round(Math.min(innerHeight - 24, Math.max(DEEP + 4, y + 14)))}px)`;
      },
      /** What it came to, or null when that is nothing. */
      end(): LineEdit | null {
        said.style.display = "none";
        const was = held!;
        if (!was.from && !was.to) return drop(), null;
        if (was.from && was.to && was.from.frame === was.to.frame && was.from.at === was.to.at) return drop(), null;
        return { op: "line", axis, from: was.from, to: was.to };
      },
      cancel: () => ((said.style.display = "none"), drop()),
    };
  }
  /** The page has said what the lines are now. */
  function drop() {
    if (!held && !hot) return;
    held = hot = null;
    stale();
  }
  function stale() {
    turn++;
    o.need();
  }

  /** What things dragged in a frame land on: its columns, rows and grid that show, and its lines. */
  function snaps(id: string | null): { x: Snap[]; y: Snap[] } {
    const is = o.on();
    const f = byId(id);
    const out: { x: Snap[]; y: Snap[] } = { x: [], y: [] };
    if (is.rulers) for (const axis of ["x", "y"] as const) for (const at of is.lines?.[axis] ?? []) out[axis].push({ at });
    if (!f) return out;
    const box = { x: f.x, y: f.y, w: f.bw, h: f.bh };
    if (is.rulers) for (const axis of ["x", "y"] as const) for (const at of f.lines?.[axis] ?? []) out[axis].push({ at: f[axis] + at, box });
    if (!is.guides) return out;
    for (const guide of f.guides ?? []) {
      if (guide.off) continue;
      if (guide.kind === "grid") {
        if (guide.size * view.z < 4) continue;
        for (const [axis, long] of [["x", f.bw], ["y", f.bh]] as const) for (let i = 0; i * guide.size <= long && i < 4000; i++) out[axis].push({ at: f[axis] + i * guide.size, edge: true });
      } else {
        const [axis, long] = guide.kind === "columns" ? (["x", f.bw] as const) : (["y", f.bh] as const);
        for (const [at, wide] of o.bands(guide, long)) out[axis].push({ at: f[axis] + at, box, edge: true }, { at: f[axis] + at + wide, box, edge: true });
      }
    }
    return out;
  }

  return { paint, hit, hover, pull, drop, snaps, stale, again: () => ((colors = null), stale()) };
}
