/**
 * Motion: what an element does as it comes in, under the pointer, as it is pressed, and over and over by itself; and all of it as CSS.
 *
 * The board (stateCss in design-model.ts) and the code that is copied out (design-code.ts) both write what is worked out here, so what
 * plays in one plays in the other. A move is said by a name ("rise") or by its own numbers; one that is the same as a name goes by it.
 */
import type { DNode, StateName } from "./design-model.js";

export type EnterMotion = "fade" | "rise" | "pop" | "slide" | "blur";
export type HoverMotion = "lift" | "grow" | "tilt" | "glow";
export type PressMotion = "sink" | "shrink" | "bounce";
export type LoopMotion = "pulse" | "blink" | "float" | "spin" | "slide";
/** What differs while it is on its way in, pointed at or pressed. What isn't said is as it is. */
export interface Move {
  /** 0 to 1. */
  opacity?: number;
  /** Pixels, or a share of itself: "-50%". */
  x?: number | string;
  y?: number | string;
  /** 1 is its own size. */
  scale?: number;
  /** Degrees. */
  rotate?: number;
  blur?: number;
  glow?: number;
}
export interface Timing {
  ms?: number;
  delay?: number;
  /** A CSS timing function, or "spring(180, 12)": its stiffness and its damping. */
  ease?: string;
}
export type MotionPart = Move & Timing;
export interface MotionLoop extends MotionPart {
  /** There and back again; otherwise it starts over. */
  back?: boolean;
  /** Without it, for ever. */
  times?: number;
}
export interface DesignMotion {
  enter?: EnterMotion | MotionPart;
  hover?: HoverMotion | MotionPart;
  press?: PressMotion | MotionPart;
  loop?: LoopMotion | MotionLoop;
  /** It comes in as it is scrolled into view, not at once. */
  view?: boolean;
  /** Not the element itself but what is in it comes in, one after another, so many milliseconds apart. */
  each?: number;
  /** How long, in milliseconds, and how long an entrance waits, for a move that doesn't say. */
  ms: number;
  delay?: number;
}

type Style = Record<string, string>;
export const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
export const MOVES: { enter: Record<EnterMotion, Move>; hover: Record<HoverMotion, Move>; press: Record<PressMotion, Move>; loop: Record<LoopMotion, MotionLoop & { ms: number }> } = {
  enter: { fade: { opacity: 0 }, rise: { opacity: 0, y: 16 }, pop: { opacity: 0, scale: 0.92 }, slide: { opacity: 0, x: -24 }, blur: { opacity: 0, blur: 12 } },
  hover: { lift: { y: -3 }, grow: { scale: 1.03 }, tilt: { scale: 1.02, rotate: -1.5 }, glow: { glow: 18 } },
  press: { sink: { y: 1 }, shrink: { scale: 0.97 }, bounce: { scale: 0.94 } },
  loop: {
    pulse: { scale: 1.05, ms: 900, ease: "ease-in-out", back: true },
    blink: { opacity: 0.4, ms: 900, ease: "ease-in-out", back: true },
    float: { y: -8, ms: 1800, ease: "ease-in-out", back: true },
    spin: { rotate: 360, ms: 1600, ease: "linear" },
    slide: { x: "-50%", ms: 12000, ease: "linear" },
  },
};
export type PartName = keyof typeof MOVES;

// ── Springs ──

/** How long it swings, in its own time: about as long as it takes to come to rest, and the same just before and after it stops swinging at all. */
const REST = 6;
const slow = (z: number) => (z <= 1 ? z : z - Math.sqrt(z * z - 1));
/** Where a spring let go at 0 is on its way to 1. `z`: how much it is held back; at 1 it no longer swings past. */
function sprung(z: number, u: number): number {
  if (Math.abs(z - 1) < 1e-4) return 1 - Math.exp(-u) * (1 + u);
  if (z < 1) {
    const d = Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * u) * (Math.cos(d * u) + (z / d) * Math.sin(d * u));
  }
  const r = Math.sqrt(z * z - 1);
  const [a, b] = [r - z, -r - z];
  return 1 - (a * Math.exp(b * u) - b * Math.exp(a * u)) / (a - b);
}
const held = (stiffness: number, damping: number) => Math.max(0.04, damping / (2 * Math.sqrt(stiffness)));
/** How long a spring takes to come to rest, in milliseconds. */
export const springMs = (stiffness: number, damping: number): number => Math.round((1000 * REST) / (Math.sqrt(stiffness) * slow(held(stiffness, damping))));
/** The spring that swings the same but takes this long. */
export function springFor(stiffness: number, damping: number, ms: number): { stiffness: number; damping: number } {
  const by = springMs(stiffness, damping) / Math.max(1, ms);
  return { stiffness: Math.round(stiffness * by * by * 10) / 10, damping: Math.round(damping * by * 100) / 100 };
}
const curves = new Map<string, string>();
/** A spring as linear(): as many points as it needs to look like one, and no more. */
export function springCss(stiffness: number, damping: number): string {
  const z = Math.round(held(stiffness, damping) * 1e4) / 1e4;
  const known = curves.get(String(z));
  if (known) return known;
  const end = REST / slow(z);
  const n = Math.min(600, Math.max(80, Math.round(end * 8)));
  const at = Array.from({ length: n + 1 }, (_, i) => (i === n ? 1 : sprung(z, (i / n) * end)));
  const keep = new Set([0, n]);
  const cut = (a: number, b: number) => {
    let [far, most] = [-1, 0.006];
    for (let i = a + 1; i < b; i++) {
      const off = Math.abs(at[i]! - (at[a]! + ((at[b]! - at[a]!) * (i - a)) / (b - a)));
      if (off > most) [far, most] = [i, off];
    }
    if (far > 0) keep.add(far), cut(a, far), cut(far, b);
  };
  cut(0, n);
  const css = `linear(${[...keep].sort((a, b) => a - b).map((i) => (i === 0 ? "0" : i === n ? "1" : `${round(at[i]!, 3)} ${round((i / n) * 100, 1)}%`)).join(", ")})`;
  if (curves.size > 200) curves.clear();
  curves.set(String(z), css);
  return css;
}
/** The points of a linear(), each with where in time it is; null when it isn't one. */
export function pointsOf(css: string): { at: number; v: number }[] | null {
  const inner = /^linear\(([\d\s.,%e+-]+)\)$/i.exec(css.trim())?.[1];
  const out = inner?.split(",").map((p) => {
    const [v, at] = p.trim().split(/\s+/);
    return { v: Number(v), at: at?.endsWith("%") ? parseFloat(at) / 100 : NaN };
  });
  if (!out || out.length < 2 || out.some((p) => !Number.isFinite(p.v))) return null;
  if (Number.isNaN(out[0]!.at)) out[0]!.at = 0;
  if (Number.isNaN(out.at(-1)!.at)) out.at(-1)!.at = 1;
  // Those that don't say stand evenly between those that do.
  for (let i = 1; i < out.length; i++) {
    if (!Number.isNaN(out[i]!.at)) continue;
    let j = i;
    while (Number.isNaN(out[j]!.at)) j++;
    out[i]!.at = out[i - 1]!.at + (out[j]!.at - out[i - 1]!.at) / (j - i + 1);
  }
  return out;
}
/** The spring a linear() was written from, or null: a style keeps only the curve, and how long it takes. */
export function springOf(css: string, ms: number): { stiffness: number; damping: number } | null {
  const points = pointsOf(css);
  if (!points || points.length < 5) return null;
  const off = (z: number) => points.reduce((sum, p) => sum + (p.at >= 1 ? 0 : (sprung(z, (p.at * REST) / slow(z)) - p.v) ** 2), 0) / points.length;
  let best = 0.04;
  for (let z = 0.04; z < 4; z *= 1.03) if (off(z) < off(best)) best = z;
  for (let step = best * 0.03; step > 1e-5; step /= 2) for (const z of [best - step, best + step]) if (z >= 0.04 && off(z) < off(best)) best = z;
  if (off(best) > 1e-4) return null;
  const w = (1000 * REST) / (Math.max(1, ms) * slow(best));
  return { stiffness: Math.round(w * w), damping: Math.round(2 * best * w * 10) / 10 };
}
export const readSpring = (ease: string): { stiffness: number; damping: number } | null => ((m) => (m ? { stiffness: Number(m[1]), damping: Number(m[2]) } : null))(/^spring\(\s*([\d.]+)[\s,]+([\d.]+)\s*\)$/i.exec(ease.trim()));
export const writeSpring = (stiffness: number, damping: number): string => `spring(${stiffness}, ${damping})`;
/** A pace as CSS has it. */
export const easeCss = (ease: string): string => ((s) => (s ? springCss(s.stiffness, s.damping) : ease))(readSpring(ease));

// ── Keeping only what can be ──

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places || 0;
const within = (v: unknown, lo: number, hi: number, places = 2): number | undefined => (typeof v === "number" && Number.isFinite(v) ? round(Math.min(hi, Math.max(lo, v)), places) : undefined);
export function cleanEase(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length > 2000) return undefined;
  const t = v.trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
  if (/^(linear|ease|ease-in|ease-out|ease-in-out)$/.test(t) || /^steps\(\d{1,3}(, (start|end|jump-(start|end|none|both)))?\)$/.test(t)) return t;
  const spring = readSpring(t);
  if (spring) return writeSpring(within(spring.stiffness, 1, 2000, 1)!, within(spring.damping, 0.1, 200)!);
  const four = /^cubic-bezier\(([^()]+)\)$/.exec(t)?.[1]!.split(", ").map(Number);
  if (four?.length === 4 && four.every(Number.isFinite)) return `cubic-bezier(${four.map((n, i) => round(Math.min(i % 2 ? 4 : 1, Math.max(i % 2 ? -3 : 0, n)), 3)).join(", ")})`;
  const points = pointsOf(t);
  return points && points.length <= 100 ? t : undefined;
}
/** Pixels, or a share of itself. */
function far(v: unknown): number | string | undefined {
  if (typeof v === "string") {
    const [, n, unit] = /^(-?\d*\.?\d+)(px|%)?$/.exec(v.trim()) ?? [];
    if (n === undefined) return undefined;
    return unit === "%" ? ((x) => (x ? `${x}%` : undefined))(within(Number(n), -1000, 1000)) : far(Number(n));
  }
  return within(v, -5000, 5000) || undefined;
}
function cleanMove(m: Move): Move {
  const not = <T,>(v: T | undefined, plain: T) => (v === plain ? undefined : v);
  const all: Move = { opacity: within(m.opacity, 0, 1), x: far(m.x), y: far(m.y), scale: not(within(m.scale, 0, 20, 4), 1), rotate: not(within(m.rotate, -3600, 3600), 0), blur: not(within(m.blur, 0, 200), 0), glow: not(within(m.glow, 0, 200), 0) };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
}
/** The longest one of these takes: a loop may be a slow drift. */
export const MAX_MS = 120_000;
function cleanTiming(t: Timing): Timing {
  const ease = cleanEase(t.ease);
  const spring = ease ? readSpring(ease) : null;
  const ms = within(t.ms, 10, MAX_MS, 0) ?? (spring ? Math.max(10, springMs(spring.stiffness, spring.damping)) : undefined);
  return { ...(ms !== undefined ? { ms } : {}), ...(t.delay ? { delay: within(t.delay, 0, 20_000, 0) } : {}), ...(ease ? { ease } : {}) };
}
const sameAs = (a: object, b: object): boolean => ((x, y) => x.length === Object.keys(y).length && x.every(([k, v]) => (y as Record<string, unknown>)[k] === v))(Object.entries(a), b);
/** The name of a move, or its numbers; undefined when it moves nothing. */
function cleanPart(name: PartName, v: unknown): string | MotionLoop | undefined {
  const named = MOVES[name] as Record<string, MotionLoop>;
  if (typeof v === "string") return Object.hasOwn(named, v) ? v : undefined;
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  // A name with a time of its own: {"kind":"rise","ms":400}.
  const p = { ...((k) => (typeof k === "string" && Object.hasOwn(named, k) ? named[k] : {}))((v as { kind?: unknown }).kind), ...(v as MotionLoop) };
  const move = cleanMove(p);
  if (!Object.keys(move).length) return undefined;
  const timing = cleanTiming(p);
  const times = within(p.times, 1, 1000, 0);
  const out: MotionLoop = { ...move, ...timing, ...(name === "loop" ? { ms: timing.ms ?? 1200, ...(p.back === true ? { back: true } : {}), ...(times ? { times } : {}) } : {}) };
  return Object.keys(named).find((k) => sameAs(named[k]!, out)) ?? out;
}
export function cleanMotion(v: unknown): DesignMotion | undefined {
  const m = v as Partial<DesignMotion> | undefined;
  if (!m || typeof m !== "object") return undefined;
  const [enter, hover, press, loop] = (["enter", "hover", "press", "loop"] as const).map((k) => cleanPart(k, m[k]));
  if (!enter && !hover && !press && !loop) return undefined;
  const [ms, delay, each] = [within(m.ms, 50, 3000, 0) ?? 240, within(m.delay, 0, 5000, 0), within(m.each, 0, 5000, 0)];
  return { ...(enter ? { enter } : {}), ...(hover ? { hover } : {}), ...(press ? { press } : {}), ...(loop ? { loop } : {}), ...(enter && m.view === true ? { view: true } : {}), ...(enter && each ? { each } : {}), ms, ...(delay ? { delay } : {}) } as DesignMotion;
}

// ── What it comes to ──

/** One of its moves in full: its numbers, and the time it takes with nothing left unsaid. */
export type FullPart = MotionLoop & Required<Timing>;
export function partOfMotion(m: DesignMotion | undefined, name: PartName): FullPart | null {
  const said = m?.[name];
  if (!m || !said) return null;
  const p: MotionLoop = typeof said === "string" ? (MOVES[name] as Record<string, MotionLoop>)[said]! : said;
  return { ...p, ms: p.ms ?? m.ms, delay: p.delay ?? (name === "enter" ? (m.delay ?? 0) : 0), ease: p.ease ?? EASE };
}
export const moveOf = ({ opacity, x, y, scale, rotate, blur, glow }: Move): Move => cleanMove({ opacity, x, y, scale, rotate, blur, glow });
/** The name a move goes by, whatever time it takes. */
export const namedMove = (name: PartName, m: Move): string | undefined => Object.entries(MOVES[name]).find(([, v]) => sameAs(moveOf(v), moveOf(m)))?.[0];

const parts = (v: string | undefined): string[] => (!v || v === "none" ? [] : /[(,]/.test(v) ? ["?"] : v.trim().split(/\s+/));
const px = (v: number | string | undefined) => (v === undefined || v === 0 ? "0" : typeof v === "number" ? `${v}px` : v);
const plus = (own: string | undefined, by: number | string | undefined): string => {
  if (!own || /^0(px|%)?$/.test(own)) return px(by);
  if (by === undefined) return own;
  return typeof by === "number" && /^-?[\d.]+px$/.test(own) ? px(round(parseFloat(own) + by)) : `calc(${own} + ${px(by)})`;
};
/** A move as styles, on top of where the element is moved, turned and sized to already. */
export function moveCss(m: Move, own: Style = {}): Style {
  const out: Style = {};
  if (m.opacity !== undefined) out.opacity = String(m.opacity);
  if (m.x || m.y) {
    const [x, y] = ((t) => (t[0] === "?" || t.length > 2 ? [] : t))(parts(own.translate));
    out.translate = `${plus(x, m.x)} ${plus(y, m.y)}`;
  }
  if (m.scale !== undefined) out.scale = ((s) => (s.length && s.every((v) => /^[\d.]+%?$/.test(v)) ? s.map((v) => round((v.endsWith("%") ? parseFloat(v) / 100 : Number(v)) * m.scale!, 4)).join(" ") : String(m.scale)))(parts(own.scale));
  if (m.rotate) out.rotate = ((r) => (r?.length === 1 && /^-?[\d.]+deg$/.test(r[0]!) ? `${round(parseFloat(r[0]!) + m.rotate!)}deg` : `${m.rotate}deg`))(parts(own.rotate));
  if (m.blur || m.glow)
    out.filter = [own.filter && own.filter !== "none" ? own.filter : "", m.blur ? `blur(${m.blur}px)` : "", m.glow ? `brightness(1.08) drop-shadow(0 0 ${m.glow}px color-mix(in srgb, currentColor 35%, transparent))` : ""].filter(Boolean).join(" ");
  return out;
}

export interface Frames {
  from?: Style;
  to?: Style;
}
export interface Anim {
  frames: Frames;
  /** What to call it: the name of its move while it is just that, or what it is for. */
  name: string;
  /** It is exactly the move of that name. */
  plain: boolean;
  /** All that comes after its name in the CSS. */
  how: string;
}
/** What comes in with something it is in, and when. */
export type Lent = FullPart;
/** The children of something whose children come in one after another, each with its turn. One that comes in in its own way does that. */
export function lentTo(n: Pick<DNode, "motion" | "style" | "children">): { node: DNode; lent: Lent | null }[] | null {
  const p = n.motion?.each ? partOfMotion(n.motion, "enter") : null;
  if (!p) return null;
  return n.children.filter((c) => c.tag !== "#text" && !c.hidden).map((node, i) => ({ node, lent: node.motion?.enter && !node.motion.each ? null : { ...p, delay: p.delay + i * n.motion!.each! } }));
}
const time = (p: Required<Timing>) => `${p.ms}ms ${easeCss(p.ease)}${p.delay ? ` ${p.delay}ms` : ""}`;
/** The animations an element runs by itself, in order: how it comes in, and what repeats once it has. */
export function animsOf(m: DesignMotion | undefined, own: Style, lent?: Lent | null): Anim[] {
  const enter = (m?.each ? null : partOfMotion(m, "enter")) ?? lent ?? null;
  const loop = partOfMotion(m, "loop");
  const made = (name: PartName, p: FullPart, side: "from" | "to", how: string): Anim => {
    const css = moveCss(p, own);
    const kind = namedMove(name, p);
    const plain = !!kind && JSON.stringify(css) === JSON.stringify(moveCss((MOVES[name] as Record<string, Move>)[kind]!));
    // "slide" is a way to come in and a way to go on.
    return { frames: { [side]: css }, name: plain ? (name === "loop" && kind === "slide" ? "slide-by" : kind) : name, plain, how };
  };
  return [
    ...(enter ? [made("enter", enter, "from", `${time(enter)} both`)] : []),
    ...(loop ? [made("loop", loop, "to", `${time({ ...loop, delay: loop.delay + (enter ? enter.delay + enter.ms : 0) })} ${loop.times ? loop.times * (loop.back ? 2 : 1) : "infinite"}${loop.back ? " alternate" : ""}`)] : []),
  ];
}
export const framesCss = (name: string, f: Frames): string => `@keyframes ${name} { ${(["from", "to"] as const).flatMap((k) => (f[k] ? [`${k} { ${Object.entries(f[k]!).map(([p, v]) => `${p}: ${v};`).join(" ")} }`] : [])).join(" ")} }`;
/** A name for frames that are nobody else's: the board has every frame's rules on one page. */
export function frameName(a: Anim): string {
  if (a.plain) return `design-${a.name}`;
  let h = 5381;
  for (const c of JSON.stringify(a.frames)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `design-${a.name}-${h.toString(36)}`;
}

/** How a change of state goes when no style of the element's own says: as the move under the pointer does, or the press. */
export const restTiming = (m: DesignMotion | undefined): Required<Timing> => partOfMotion(m, "hover") ?? partOfMotion(m, "press") ?? { ms: m?.ms ?? 160, delay: 0, ease: EASE };
export const timeCss = (t: Required<Timing>): string => time(t);
/** The element says itself how it changes. */
export const saysTransition = (s: Style): boolean => "transition" in s || "transition-duration" in s;
/** What its motion does in a state: the move, and its own time where that is another than the element's. */
export function stateMove(n: Pick<DNode, "motion" | "style">, s: StateName): Style {
  const name = s === "hover" ? "hover" : s === "pressed" ? "press" : null;
  const p = name && partOfMotion(n.motion, name);
  if (!p) return {};
  const said = n.motion![name];
  const rest = saysTransition(n.style) ? null : restTiming(n.motion);
  const own = typeof said === "object" ? said : {};
  const differs = (k: "ms" | "delay" | "ease") => (rest ? p[k] !== rest[k] : own[k] !== undefined);
  return {
    ...moveCss(p, n.style),
    ...(differs("ms") ? { "transition-duration": `${p.ms}ms` } : {}),
    ...(differs("ease") ? { "transition-timing-function": easeCss(p.ease) } : {}),
    ...(differs("delay") ? { "transition-delay": `${p.delay}ms` } : {}),
  };
}

/**
 * Holds back what comes in only once it is in view, for code that is copied out: as the body of a function with `document` in reach, that
 * answers how to stop. Without it, or for someone who asked for less motion, everything is simply there.
 */
export const IN_VIEW = `const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const waiting = calm ? [] : [...document.querySelectorAll<HTMLElement>("[data-in-view]")];
const hold = (el: HTMLElement, on: boolean) => {
  const moving = el.dataset.inView === "each" ? ([...el.children] as HTMLElement[]) : [el];
  for (const x of moving) Object.assign(x.style, on ? { animation: "none", visibility: "hidden" } : { animation: "", visibility: "" });
};
const seen = new IntersectionObserver(
  (all) => {
    for (const { target, isIntersecting, intersectionRatio, boundingClientRect } of all) {
      if (!isIntersecting || (intersectionRatio < 0.2 && boundingClientRect.height < innerHeight)) continue;
      hold(target as HTMLElement, false);
      seen.unobserve(target);
    }
  },
  { threshold: [0, 0.2] },
);
for (const el of waiting) hold(el, true), seen.observe(el);
return () => {
  seen.disconnect();
  for (const el of waiting) hold(el, false);
};`;
/** The same for a page with no types and nothing to stop. */
export const IN_VIEW_JS = `(() => {\n${IN_VIEW.replace(/<HTMLElement>|: HTMLElement|: boolean| as HTMLElement(\[\])?/g, "").replace(/\(\[\.\.\.el\.children\]\)/, "[...el.children]").split("\nreturn ")[0]!.replace(/^(?=.)/gm, "  ")}\n})();`;
