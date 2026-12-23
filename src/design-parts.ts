/**
 * Components: making one, putting instances of it, and keeping those as the component is. The shapes are in design-model.ts
 * (DesignMain, DesignInstance, PartProp, PartOver); use-design.ts and designs.ts call syncParts after every edit.
 *
 * How it holds together:
 * - A component is any element with `main`. Its variants are elements of their own with `main.of`, and the same `part` on each element
 *   that is the same one there, so an override goes on meaning the same thing when an instance changes variant. A look is either.
 * - An instance is a real element with `instance`, and what is in it is real elements, each with the `part` (partOf) it stands for. The
 *   board, the code and the layers need to know nothing of components to draw one.
 * - syncParts runs after every edit. A change to a component is made again in its instances; a change inside an instance becomes one of
 *   its own (`over`), or a list of children of its own (`filled`).
 * - An instance inside a component is itself an instance in every instance of that one. What is in it belongs to the nearest instance
 *   around it, itself included, so its `part` says an element of its own component. What it has that the component's has not is found
 *   by comparing the two as they were, so a change to the component's reaches all but that.
 * - What is its own is tied to which element it is about, and not to where that is: a component's element that is moved, wrapped, put in a
 *   component of its own or let go of from one takes along what every instance changed on it (Drawing.turned). What a look has no element
 *   for waits in the instance (`over`, `kept`) until one has again.
 * - Where an instance stands (PLACE), whether it shows, its lock and its files are its own, and never the component's.
 *
 * All are plain functions from one design to the next, and answer the same object when there is nothing to do.
 */
import { addFrame, atomsOf, frameOf, nodeCount, partsOf, PLACED, patchStyle, remove, styleValue } from "./design-ops.js";
import {
  cleanMain, designId, findNode, framesOf, freshIds, MAX_OPTIONS, layerName, mapNode, partOf, pathTo, STATE_NAMES, textOf, walk,
  type DesignDoc, type DesignFrame, type DesignInstance, type DesignMain, type DesignSelection, type DNode, type PartOver, type PartProp, type PartValue, type StateName,
} from "./design-model.js";

type Style = Record<string, string>;
type Patch = Record<string, string | null>;

// ── The same or not ──

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k in x) if (x[k] !== undefined && !same(x[k], y[k])) return false;
  for (const k in y) if (y[k] !== undefined && x[k] === undefined) return false;
  return true;
}
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Three ways of one record: what `mine` has that `was` hadn't stays, and the rest is as `now` has it. `whole`: keys whose value is one thing. */
function three<T>(mine: T, was: T, now: T, whole: (key: string) => boolean = () => false): T {
  if (same(mine, was)) return now;
  if (same(was, now) || !plain(mine) || !(plain(was) || plain(now))) return mine;
  const [w, n] = [(was ?? {}) as Record<string, unknown>, (now ?? {}) as Record<string, unknown>];
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(n), ...Object.keys(mine)])) {
    const v = whole(k) ? (same(mine[k], w[k]) ? n[k] : mine[k]) : three(mine[k], w[k], n[k], whole);
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

// ── What is where ──

interface Info {
  /** Something in it, or it, is a component, an instance or stands for part of one. */
  marked: boolean;
  /** The looks the instances in it are of. */
  uses: ReadonlySet<string>;
  /** A component in it, or it. */
  main: boolean;
  /** Components that are inside another, or inside an instance: they are to have a frame of their own. */
  within: readonly string[];
}
const NONE: ReadonlySet<string> = new Set();
const infos = new WeakMap<DNode, Info>();
/** Kept by the element, which is never changed in place: an edit reads again only what is on the way to it. */
function info(n: DNode): Info {
  const had = infos.get(n);
  if (had) return had;
  let marked = !!(n.main || n.instance || n.part);
  let uses: ReadonlySet<string> = n.instance ? new Set([n.instance.main]) : NONE;
  let main = !!n.main;
  let within: readonly string[] = [];
  for (const c of n.children) {
    if (c.tag === "#text") continue;
    const i = info(c);
    marked ||= i.marked;
    main ||= i.main;
    if (i.main && (n.main || n.instance)) within = [...within, ...mainsIn(c)];
    else if (i.within.length) within = [...within, ...i.within];
    if (i.uses.size) uses = uses.size ? new Set([...uses, ...i.uses]) : i.uses;
  }
  const out = { marked, uses, main, within };
  infos.set(n, out);
  return out;
}
const mainsIn = (n: DNode): string[] => (n.tag === "#text" || !info(n).main ? [] : [...n.children.flatMap(mainsIn), ...(n.main ? [n.id] : [])]);
interface Index {
  looks: Map<string, { node: DNode; frame: DesignFrame | null }>;
  instances: Map<string, DNode>;
}
const indexes = new WeakMap<readonly DesignFrame[], Index>();
function indexOf(doc: Pick<DesignDoc, "frames">): Index {
  const had = indexes.get(doc.frames);
  if (had) return had;
  const out: Index = { looks: new Map(), instances: new Map() };
  const step = (n: DNode, frame: DesignFrame | null): void => {
    if (!info(n).marked) return;
    if (n.main) out.looks.set(n.id, { node: n, frame });
    if (n.instance) out.instances.set(n.id, n);
    for (const c of n.children) if (c.tag !== "#text") step(c, null);
  };
  for (const f of doc.frames) step(f.root, f);
  indexes.set(doc.frames, out);
  return out;
}
/** The component a look belongs to: itself, or the first one it is a variant of. */
const firstOf = (ix: Index, look: DNode): DNode => (look.main?.of && ix.looks.get(look.main.of)?.node) || look;

/** A component that is a frame of its own is as big as the frame, which is not in its styles: an instance has to be told. */
const sizes = new WeakMap<DNode, { w: number | null; h: number | null; node: DNode }>();
function sized(root: DNode, f: DesignFrame | null): DNode {
  if (!f || (f.w === null && f.h === null)) return root;
  const had = sizes.get(root);
  if (had && had.w === f.w && had.h === f.h) return had.node;
  const style = { ...(f.w !== null && !root.style.width ? { width: `${f.w}px` } : {}), ...(f.h !== null && !root.style.height ? { height: `${f.h}px` } : {}) };
  const node = Object.keys(style).length ? { ...root, style: { ...root.style, ...style } } : root;
  sizes.set(root, { w: f.w, h: f.h, node });
  return node;
}
/** The elements of a look by the part each is, those in an instance inside it left to that instance. */
const byParts = new WeakMap<DNode, Map<string, DNode>>();
function partsIn(look: DNode): Map<string, DNode> {
  const had = byParts.get(look);
  if (had) return had;
  const out = new Map<string, DNode>();
  const step = (n: DNode, top: boolean): void => {
    if (n.tag === "#text") return;
    if (!out.has(partOf(n))) out.set(partOf(n), n);
    if (top || !n.instance) for (const c of n.children) step(c, false);
  };
  step(look, true);
  byParts.set(look, out);
  return out;
}

// ── Styles ──

/** Where an element is and how it takes its room: its own, on an instance. */
function apart(style: Style): { look: Style; place: Style } {
  const look: Style = {};
  const place: Style = {};
  for (const [k, v] of Object.entries(style)) (PLACED.test(k) ? place : look)[k] = v;
  return { look, place };
}
const readable = (k: string, v: string | undefined) => v === undefined || atomsOf(k).length === 1 || !!partsOf(k, v);
/** What is said in `now` and wasn't in `was`, one longhand at a time, so that a side changed is that side and not the four of them. */
function styleChanges(was: Style, now: Style): Patch {
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((k) => was[k] !== now[k]);
  const out: Patch = {};
  const whole = keys.filter((k) => !readable(k, was[k]) || !readable(k, now[k]));
  for (const k of whole) out[k] = now[k] ?? null;
  const covered = new Set(whole.filter((k) => now[k] !== undefined).flatMap(atomsOf));
  for (const a of new Set(keys.filter((k) => !whole.includes(k)).flatMap(atomsOf))) {
    const to = styleValue(now, a);
    if (styleValue(was, a) !== to && !(to === null && covered.has(a))) out[a] = to;
  }
  return out;
}
/** One more thing an element has of its own, or one less when that is what its component has. */
function putStyle(own: Patch, changes: Patch, base: Style): Patch {
  const out = { ...own };
  for (const [k, v] of Object.entries(changes)) {
    // Said last, it is what counts; and a shorthand says its parts again.
    for (const had of Object.keys(out)) if (had === k || atomsOf(had).every((a) => atomsOf(k).includes(a))) delete out[had];
    if ((styleValue(base, k) ?? null) !== v || Object.keys(out).some((o) => atomsOf(o).includes(k))) out[k] = v;
  }
  return out;
}

// ── Keeping instances in step ──

const OWN_FIELDS = ["off", "fx", "motion"] as const;
const allText = (n: DNode) => n.children.every((c) => c.tag === "#text");
/** Not the one an instance's `over` is read by, whose three parts are each one thing. */
const wholeOver = (k: string) => k === "off" || k === "fx" || k === "motion" || k === "text" || k === "hidden";
/** An instance's own say, without what says nothing. */
function record(r: DesignInstance): DesignInstance {
  const over: Record<string, PartOver> = {};
  for (const [part, o] of Object.entries(r.over ?? {})) {
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined) continue;
      if (k === "states") {
        const states = Object.fromEntries(Object.entries(v as object).filter(([, p]) => p && Object.keys(p).length));
        if (Object.keys(states).length) next.states = states;
      } else if ((k !== "style" && k !== "attrs") || Object.keys(v as object).length) next[k] = v;
    }
    if (Object.keys(next).length) over[part] = next as PartOver;
  }
  const values = Object.fromEntries(Object.entries(r.values ?? {}).filter(([, v]) => v !== undefined));
  return { main: r.main, ...(Object.keys(values).length ? { values } : {}), ...(Object.keys(over).length ? { over } : {}), ...(r.filled?.length ? { filled: r.filled } : {}), ...(r.kept && Object.keys(r.kept).length ? { kept: r.kept } : {}) };
}
/** The words an element has: all there is in it, or the one piece of text beside its icon; none is "". null: more than one piece, between other elements. */
function saying(kids: readonly DNode[]): string | null {
  const words = kids.filter((c) => c.tag === "#text");
  return words.length === kids.length || words.length <= 1 ? words.map((c) => c.text ?? "").join("") : null;
}
/** What a setting says is said by an instance without one, as a change of its own. */
const SAYS = { text: "text", toggle: "hidden" } as const;
const says = (p: PartProp): (typeof SAYS)[keyof typeof SAYS] | undefined => SAYS[p.kind as keyof typeof SAYS];
/**
 * An instance's own say by the settings there are now: what one that is gone was worth is a change of its own, and a change of its own to
 * what is a setting by now is that setting's value. `late`: the change was made after the value, while there was no component.
 */
function bySettings(r: DesignInstance, was: readonly PartProp[], now: readonly PartProp[], late = false): DesignInstance {
  if (!r.values && !r.over) return r;
  let over = r.over;
  let values = r.values;
  const put = (part: string, key: "text" | "hidden", v: string | boolean | undefined) => void (over = { ...over, [part]: { ...over?.[part], [key]: v } });
  if (values && was !== now)
    for (const p of was) {
      const [key, v] = [says(p), values[p.id]];
      const is = now.find((q) => q.id === p.id && q.kind === p.kind);
      if (v === undefined || is === p) continue;
      if (key) for (const part of p.on ?? []) if (!is?.on?.includes(part)) put(part, key, key === "text" ? String(v) : !v);
      if (!is) values = { ...values, [p.id]: undefined as never };
    }
  if (over)
    for (const p of now) {
      const key = says(p);
      if (!key || !p.on?.length) continue;
      const said = over![p.on[0]!]?.[key];
      if (said === undefined || p.on.some((part) => over![part]?.[key] !== said)) continue;
      if (late || values?.[p.id] === undefined) values = { ...values, [p.id]: key === "text" ? said : !said };
      for (const part of p.on) put(part, key, undefined);
    }
  return over === r.over && values === r.values ? r : record({ ...r, ...(values ? { values } : {}), ...(over ? { over } : {}) });
}
/** What an instance inside another stands for: the one in the look that one is of, now and as it was. */
interface Nest {
  now: DNode;
  was: DNode | undefined;
  /** It shows, or not, by the instance around it. */
  hidden: boolean;
  /** The instance around it says which component it is, or did. */
  main?: string;
  mainWas?: string;
}

// ── The same element in another place ──

/**
 * An element of a component that became an instance (`nest`), or an instance in one that became plain elements (`free`), and what each
 * part in it goes by since; or what was put in an instance in it (`in`), and what was taken out of one (`out`).
 */
interface Turn {
  kind: "nest" | "free" | "in" | "out";
  part: string;
  /** The instance: in the look as it is now, or as it was. */
  one: DNode;
  /** The plain element it was made of. */
  from?: DNode;
  /** From the part it was, to the part it is. */
  to: Map<string, string>;
}
const NO_TURNS: readonly Turn[] = [];
/**
 * Which elements of a look are inside an instance in it now and weren't, and the other way round. They are the same ones by their ids,
 * and by their parts in a variant, whose parts are the ids of the first look.
 */
function turnsOf(was: DNode, now: DNode): readonly Turn[] {
  const [a, b] = [partsIn(was), partsIn(now)];
  const out: Turn[] = [];
  const ids = (m: Map<string, DNode>, top: DNode) => new Map([...m].filter(([, n]) => n !== top).map(([part, n]) => [n.id, part]));
  let [idsA, idsB]: (Map<string, string> | null)[] = [null, null];
  const across = (one: DNode, other: Map<string, DNode>, others: Map<string, string>, mine: Map<string, DNode>): [string, string][] =>
    [...partsIn(one)].flatMap(([inner, y]) => {
      const there = y === one ? undefined : (others.get(y.id) ?? (other.has(y.id) ? y.id : undefined));
      return there !== undefined && !mine.has(there) ? [[inner, there]] : [];
    });
  for (const [part, one] of b)
    if (one.instance && one !== now && !a.get(part)?.instance) {
      const from = a.get(part);
      if (from && from !== was) out.push({ kind: "nest", part, one, from, to: new Map(across(one, a, (idsA ??= ids(a, was)), b).map(([inner, q]) => [q, inner])) });
    }
  for (const [part, one] of b)
    if (one.instance && one !== now && a.get(part)?.instance && a.get(part) !== one) {
      const went = across(one, a, (idsA ??= ids(a, was)), b);
      if (went.length) out.push({ kind: "in", part, one, to: new Map(went.map(([inner, q]) => [q, inner])) });
      const came = across(a.get(part)!, b, (idsB ??= ids(b, now)), a);
      if (came.length) out.push({ kind: "out", part, one: a.get(part)!, to: new Map(came) });
    }
  for (const [part, one] of a)
    if (one.instance && one !== was && !b.get(part)?.instance) {
      const to = new Map(across(one, b, (idsB ??= ids(b, now)), a));
      if (to.size || b.has(part)) out.push({ kind: "free", part, one, to });
    }
  return out.length ? out : NO_TURNS;
}
/** The elements in it by the parts they go by now, those in an instance in it left alone. */
function reparted(n: DNode, to: ReadonlyMap<string, string>): DNode {
  const step = (x: DNode): DNode => {
    if (x.tag === "#text") return x;
    const part = x.part && (to.get(x.part) ?? x.part);
    const kids = x.instance ? x.children : x.children.map(step);
    return part === x.part && kids.every((c, i) => c === x.children[i]) ? x : { ...x, ...(part ? { part } : {}), children: kids };
  };
  const kids = n.children.map(step);
  return kids.every((c, i) => c === n.children[i]) ? n : { ...n, children: kids };
}
/** An element of a look as one of an instance: each with its part, and the id of the one that stands for it in `like`. */
function standIn(n: DNode, like: DNode): DNode {
  const step = (x: DNode, twin: DNode | undefined): DNode => {
    const there = twin ? partsIn(twin) : undefined;
    const go = (y: DNode): DNode => {
      if (y.tag === "#text") return y;
      const part = partOf(y);
      const t = there?.get(part);
      const mine = t && t !== twin ? t : undefined;
      return y.instance ? { ...step(y, mine), part } : { ...y, id: mine?.id ?? y.id, part, children: y.children.map(go) };
    };
    return { ...x, id: twin?.id ?? x.id, children: x.children.map(go) };
  };
  return step(n, like);
}

// ── What waits for its element ──

/** What of an element is an instance's own and nobody else's: what was put in it, and what the instances in it changed. `m`: what it stood for. */
function ownOnly(x: DNode, m: DNode | undefined): { node: DNode; own: boolean } {
  let own = false;
  const theirs = m ? partsIn(m) : undefined;
  const step = (c: DNode): DNode => {
    if (c.tag === "#text" || !info(c).marked) return c;
    if (c.instance && c.part) {
      const r = ownOnly(c, theirs?.get(c.part));
      own ||= r.own;
      return r.node;
    }
    return c.instance ? c : { ...c, children: c.children.map(step) };
  };
  const children = x.children.map(step);
  if (!x.instance) return { node: { ...x, children }, own };
  const [r, like] = [x.instance, m?.instance];
  const ids = new Map(m ? [...partsIn(m)].map(([part, n]) => [n.id, part]) : []);
  const over = Object.fromEntries(Object.entries(r.over ?? {}).map(([part, o]) => [part, less(o, like?.over?.[part])]));
  const values = Object.fromEntries(Object.entries(r.values ?? {}).filter(([k, v]) => v !== like?.values?.[k]));
  const kept = Object.fromEntries(Object.entries(r.kept ?? {}).filter(([k, v]) => !same(v, like?.kept?.[k])));
  const filled = [...new Set((r.filled ?? []).flatMap((k) => (ids.has(k) && !like?.filled?.includes(k) ? [ids.get(k)!] : like?.filled?.includes(k) ? [] : [k])))];
  const rec = record({ main: r.main, over, values, kept, filled });
  const theirPlace = m ? apart(m.style).place : {};
  const style = Object.fromEntries(Object.entries(apart(x.style).place).filter(([k, v]) => theirPlace[k] !== v));
  const { name, locked, exports, ...rest } = x;
  const node: DNode = { ...rest, style, instance: rec, children, ...(name !== undefined && name !== m?.name ? { name } : {}), ...(locked && !m?.locked ? { locked } : {}), ...(exports && !same(exports, m?.exports) ? { exports } : {}) };
  own ||= Object.keys(rec).length > 1 || (!!like && like.main !== rec.main) || Object.keys(style).length > 0 || "name" in node || !!node.locked || !!node.exports;
  return { node, own };
}
/** `o` without what `m` says too. */
function less(o: PartOver, m: PartOver | undefined): PartOver {
  if (!m) return o;
  const step = (a: unknown, b: unknown, whole: boolean): unknown => {
    if (same(a, b)) return undefined;
    if (whole || !plain(a) || !plain(b)) return a;
    const out = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, step(v, b[k], false)] as const).filter(([, v]) => v !== undefined));
    return Object.keys(out).length ? out : undefined;
  };
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, step(v, (m as Record<string, unknown>)[k], wholeOver(k))]).filter(([, v]) => v !== undefined));
}
/** What stood there when nothing had been said of it yet: what is only an instance's own is put back over it. */
function blank(s: DNode): DNode {
  const kids = s.children.map((c) => (c.tag === "#text" || !info(c).uses.size ? c : blank(c)));
  if (!s.instance) return { ...s, children: kids };
  const { name: _, locked: _l, exports: _e, ...rest } = s;
  return { ...rest, style: {}, instance: { main: s.instance.main }, children: kids };
}

class Keeper {
  private was: Index;
  private now: Index;
  private done = new Map<string, DNode | null>();
  private open = new Set<string>();
  private looped = new Map<string, string>();
  /** The components being drawn, one in the other. */
  private drawing = new Set<string>();
  private alike = new Map<string, boolean>();
  private old: Map<string, DesignFrame>;
  /** Drawn as if nothing had been there before, to see whether what came with the edit is in step already. */
  private asIs = false;
  private turned = new Map<DNode, Map<DNode, readonly Turn[]>>();
  private selves = new Map<DNode, DNode>();
  constructor(before: Pick<DesignDoc, "frames">, private after: DesignDoc, private back = false) {
    this.old = new Map(before.frames.map((f) => [f.id, f]));
    this.was = indexOf(before);
    this.now = indexOf(after);
  }
  run(): DesignDoc {
    let changed = false;
    const frames = this.after.frames.map((f) => {
      const root = this.step(f.root, false);
      const was = this.renamed(f);
      // Both another than before: a version gone back to, which has the names it had.
      const name = was && root.name && root.name !== was.root.name && f.name === was.name ? root.name : f.name;
      if (root === f.root && name === f.name) return f;
      changed = true;
      return { ...f, name, root };
    });
    return changed ? { ...this.after, frames } : this.after;
  }

  /** A component that is a frame has one name, wherever it was changed: the frame as it was. */
  private renamed(f: DesignFrame): DesignFrame | undefined {
    const was = f.root.main && !f.root.main.of ? this.old.get(f.id) : undefined;
    return was?.root.id === f.root.id ? was : undefined;
  }

  /** A component or a variant with every instance in it in step; null when there is none, or it is inside itself. */
  look(id: string): DNode | null {
    const had = this.done.get(id);
    if (had !== undefined) return had;
    const at = this.now.looks.get(id);
    if (!at || this.open.has(id)) return null;
    this.open.add(id);
    const asIs = this.asIs;
    this.asIs = false;
    const { instance: _, ...rest } = at.node;
    const variant = !!at.node.main!.of;
    let node = this.kids(at.node.instance ? rest : at.node, variant);
    if (variant) node = oneEach(node);
    else if (node.part) node = without(node, "part");
    const f = at.frame && this.renamed(at.frame);
    if (f && node.name === f.root.name && at.frame!.name !== f.name && at.frame!.name.slice(0, 80) !== node.name) node = { ...node, name: at.frame!.name.slice(0, 80) };
    node = this.tied(node);
    this.asIs = asIs;
    this.open.delete(id);
    this.done.set(id, node);
    return node;
  }
  private sized(id: string): DNode | null {
    const node = this.look(id);
    return node && sized(node, this.now.looks.get(id)!.frame);
  }
  private before(id: string | undefined): DNode | undefined {
    const at = id ? this.was.looks.get(id) : undefined;
    return at && sized(at.node, at.frame);
  }
  /** A look is as it was, and so is what its settings are read from. */
  private still(id: string): boolean {
    let out = this.alike.get(id);
    if (out === undefined) {
      const to = this.sized(id);
      out = (to ?? undefined) === this.before(id) && (!to?.main?.of || (this.look(to.main.of) ?? undefined) === this.was.looks.get(to.main.of)?.node);
      this.alike.set(id, out);
    }
    return out;
  }
  /** The words, the showing and the choice of component that a component has are what its settings say until an instance says more. */
  private tied(n: DNode): DNode {
    if (!n.main?.props?.some((p) => p.on)) return n;
    const parts = partsIn(n);
    const props = n.main.props.map((p) => {
      const at = p.on?.map((id) => parts.get(id)).find((x) => x);
      if (!at) return p;
      const value = p.kind === "text" ? (saying(at.children) ?? p.value) : p.kind === "toggle" ? !at.hidden : p.kind === "swap" ? (at.instance?.main ?? p.value) : p.value;
      return value === p.value ? p : { ...p, value };
    });
    return props.every((p, i) => p === n.main!.props![i]) ? n : { ...n, main: { ...n.main, props } };
  }

  /** An element that stands for nothing: in a frame, in a component (`variant`: one whose elements keep their part), or put in an instance. */
  private step(n: DNode, variant: boolean): DNode {
    if (n.tag === "#text" || !info(n).marked) return n;
    let out = n;
    if (n.main) out = this.look(n.id) ?? n;
    else if (n.instance) out = this.instance(n, this.was.instances.get(n.id), null);
    else out = this.kids(n, variant);
    if (variant && !n.main) return n.part && !out.part ? { ...out, part: n.part } : out;
    return out.part && !out.main?.of ? without(out, "part") : out;
  }
  private kids(n: DNode, variant: boolean): DNode {
    const kids = n.children.map((c) => this.step(c, variant));
    return kids.every((c, i) => c === n.children[i]) ? n : { ...n, children: kids };
  }

  /** One instance in step. `e` is it as it is now (none: it is new), `w` as it was before the edit, `nest` what it stands for in an instance around it. */
  instance(e: DNode | undefined, w: DNode | undefined, nest: Nest | null): DNode {
    if (this.asIs) w = undefined;
    else if (e && w && !nest && (this.back || (e !== w && e.children !== w.children)) && this.now.looks.has(e.instance!.main)) {
      // Gone back to by undo, or in step already where it was changed: nothing in it is a change made just now. (With just its record
      // changed, what is in it is still as it was.)
      this.asIs = true;
      const as = this.instance(e, undefined, null);
      this.asIs = false;
      if (as === e) return e;
    }
    let rec = e?.instance ?? nest!.now.instance!;
    const own = nest && e?.instance ? { was: nest.was ? (nest.was.instance ?? { main: nest.now.instance!.main }) : nest.now.instance!, now: nest.now.instance! } : null;
    const main = nest?.main ?? (own ? three(rec.main, nest!.mainWas ?? own.was.main, own.now.main) : rec.main);
    const there = this.sized(main);
    const home = there && this.loops(main);
    const props = there ? this.first(main) : [];
    const late = !!w?.instance && !!there && !this.was.looks.has(w.instance.main) && !nest;
    const settled = (r: DesignInstance) => (there && r.main === main ? bySettings(r, this.firstWas(w?.instance?.main === r.main ? r.main : undefined) ?? props, props, late) : r);
    rec = settled(rec);
    if (own) {
      const was = settled(own.was);
      const next = record({
        main,
        values: three(rec.values, was.values, own.now.values),
        over: three(rec.over, was.over, own.now.over, wholeOver),
        filled: this.filled(rec, was, own.now, nest!, there ?? nest!.now),
        kept: three(rec.kept, was.kept, own.now.kept, () => true),
      });
      if (!same(next, rec)) rec = next;
    }
    if (main !== rec.main) rec = { ...rec, main };
    // Its component gone, one in another instance goes on following the one there, which is all there is of it.
    const look = there ?? (nest && nest.now.instance!.main === main ? lone(nest.now, main) : null);
    if (!look || (home && this.drawing.has(home))) return this.orphan(e, w, nest, rec);
    if (e && e === w && rec === e.instance && (nest ? nest.now === nest.was && nest.hidden === !!e.hidden : !e.part) && [...info(e).uses].every((id) => this.still(id))) return e;
    // Its component is back: what is said of the variant itself goes by the first one's name.
    if (late && look.part && rec.over?.[look.id]) rec = record({ ...rec, over: { ...rec.over, [look.id]: undefined as never, [look.part]: { ...rec.over[look.part], ...rec.over[look.id] } } });
    const d = new Drawing(this, rec, look, there || !nest?.was ? this.before(w?.instance?.main) : lone(nest.was, main), props, w, nest);
    if (home) this.drawing.add(home);
    const out = d.draw(e);
    if (home) this.drawing.delete(home);
    return out;
  }
  /** Which places hold what is an instance's own: those the one it stands for has filled, and its own, each under the element there when that one is filled too. */
  private filled(rec: DesignInstance, was: DesignInstance, now: DesignInstance, nest: Nest, look: DNode): string[] | undefined {
    if (!rec.filled && !now.filled) return undefined;
    const before = nest.was ?? nest.now;
    const root = partOf(look);
    const parts = new Map([...partsIn(before)].map(([part, n]) => [n.id, n === before ? root : part]));
    // One said of the element there while it was in another instance, or in none, is said of what that one was.
    const elsewhere = (k: string): string => {
      if (k === root || partsIn(look).has(k) || this.asIs) return k;
      const at = pathOf({ frames: [...this.old.values()] }, k).at(-1);
      return !at ? k : at.instance && this.alikeWas(at.instance.main, look.id) ? root : partOf(at);
    };
    const mine = (rec.filled ?? []).flatMap((k) => (was.filled?.includes(k) ? [] : [parts.get(k) ?? elsewhere(k)]));
    const there = (part: string) => (part === root ? nest.now : partsIn(nest.now).get(part))?.id ?? part;
    return [...new Set([...(now.filled ?? []), ...mine.map((part) => (now.filled?.includes(part) ? there(part) : part))])];
  }
  /** What of a look is inside an instance in it now and wasn't, or the other way round. */
  turns(was: DNode, now: DNode): readonly Turn[] {
    const had = this.turned.get(was)?.get(now);
    if (had) return had;
    const out = info(was).uses.size || info(now).uses.size ? turnsOf(was, now) : NO_TURNS;
    this.turned.set(was, (this.turned.get(was) ?? new Map<DNode, readonly Turn[]>()).set(now, out));
    return out;
  }
  /** A variant as the first look it is by now: none of its elements stands for another. */
  itself(look: DNode): DNode {
    const step = (n: DNode): DNode => (n.tag === "#text" ? n : { ...without(n, "part"), children: n.instance ? n.children : n.children.map(step) });
    const had = this.selves.get(look);
    if (had) return had;
    const out = { ...step({ ...look, main: {} }), id: look.id };
    this.selves.set(look, out);
    return out;
  }
  /** Whether two looks were of one component. */
  alikeWas(a: string, b: string): boolean {
    const first = (id: string) => ((l) => (l ? firstOf(this.was, l.node).id : id))(this.was.looks.get(id));
    return a === b || first(a) === first(b);
  }
  /** What a component's own element is called in its instances' records, now and before the edit. */
  partOfLook(id: string): string | undefined {
    const n = this.look(id);
    return n ? partOf(n) : undefined;
  }
  partWas(id: string): string | undefined {
    const n = this.was.looks.get(id)?.node;
    return n && partOf(n);
  }
  /** The settings a look's component had before the edit. */
  firstWas(id: string | undefined): readonly PartProp[] | undefined {
    const at = id && !this.asIs ? this.was.looks.get(id)?.node : undefined;
    return at && (firstOf(this.was, at).main?.props ?? []);
  }
  /** The first look of a component that is inside itself, which is to be drawn only once in it; "" for any other. */
  private loops(id: string): string {
    let out = this.looped.get(id);
    if (out === undefined) {
      const first = firstOf(this.now, this.now.looks.get(id)!.node).id;
      out = [...this.now.looks.values()].some(({ node }) => firstOf(this.now, node).id === first && reaches(this.now, node, first)) ? first : "";
      this.looped.set(id, out);
    }
    return out;
  }
  /** A new one, to put anywhere. */
  fresh(main: string): DNode | null {
    const look = this.sized(main);
    return look && new Drawing(this, { main }, look, look, this.first(main), undefined, null).draw(undefined);
  }
  private first(id: string): readonly PartProp[] {
    return this.look(firstOf(this.now, this.now.looks.get(id)!.node).id)?.main?.props ?? [];
  }
  /** Its component is gone, or it is inside it: it stays as it is, and follows the one it stands for when it is in another instance. */
  private orphan(e: DNode | undefined, w: DNode | undefined, nest: Nest | null, rec: DesignInstance): DNode {
    if (nest && (!e || (nest.now !== nest.was && nest.now.instance!.main === rec.main))) return copyOf(nest.now, e, partOf(nest.now));
    // What is changed in it meanwhile is its own, for when its component is back. One gone back to says for itself what is.
    if (e && w && e !== w && !nest && !this.back && same(e.instance, w.instance) && !this.was.looks.has(rec.main)) {
      const like = lone(w, rec.main);
      rec = new Drawing(this, rec, like, like, [], w, null).changes(e);
    }
    const out = e!.instance === rec ? e! : { ...e!, instance: rec };
    const kids = out.children.map((c) => (c.tag === "#text" || !info(c).uses.size ? c : this.inOrphan(c)));
    return kids.every((c, i) => c === out.children[i]) ? out : { ...out, children: kids };
  }
  private inOrphan(n: DNode): DNode {
    if (n.instance) return ((x) => (n.part && !x.part ? { ...x, part: n.part } : x))(this.instance(n, this.was.instances.get(n.id), null));
    const kids = n.children.map((c) => (c.tag === "#text" || !info(c).uses.size ? c : this.inOrphan(c)));
    return kids.every((c, i) => c === n.children[i]) ? n : { ...n, children: kids };
  }
  /** What was put in a place of an instance: plain elements, and instances of their own. */
  own(n: DNode): DNode {
    return this.step(n, false);
  }
}

const without = (n: DNode, key: "part" | "instance" | "main" | "slot" | "hidden"): DNode => {
  const { [key]: _, ...rest } = n;
  return rest;
};
/** A variant's elements, each the only one there that is its part: a second one, or one from the first look put beside its like, is new. */
function oneEach(look: DNode): DNode {
  const seen = new Set<string>();
  const own: string[] = [];
  const step = (n: DNode, fn: (n: DNode) => DNode, top = true): DNode => {
    if (n.tag === "#text") return n;
    const out = fn(n);
    if (n.instance && !top) return out;
    const kids = n.children.map((c) => step(c, fn, false));
    return kids.every((c, i) => c === n.children[i]) ? out : { ...out, children: kids };
  };
  const once = step(look, (n) => {
    if (n.part && !seen.has(n.part)) return seen.add(n.part), n;
    own.push(n.id);
    return n.part ? without(n, "part") : n;
  });
  return own.some((id) => seen.has(id)) ? step(once, (n) => (!n.part && seen.has(n.id) ? { ...n, part: designId() } : n)) : once;
}
/** An instance as if it was the component it is of. */
const lones = new WeakMap<DNode, DNode>();
function lone(n: DNode, main: string): DNode {
  const had = lones.get(n);
  if (had?.id === main) return had;
  // Two that are one part, as one copied in it is while there is no component: the second is something of its own.
  const seen = new Set<string>([main, n.id]);
  const step = (x: DNode): DNode => {
    if (x.tag === "#text") return x;
    const part = seen.has(partOf(x)) ? undefined : x.part;
    seen.add(part ?? x.id);
    return { ...(part ? x : without(x, "part")), children: x.instance ? x.children : x.children.map(step) };
  };
  const out = { ...without(without({ ...n, id: main }, "instance"), "part"), children: n.children.map(step) };
  lones.set(n, out);
  return out;
}
/** A copy of an element of a component that no longer has one of its own to follow, in the elements that are there already. */
function copyOf(s: DNode, e: DNode | undefined, part: string): DNode {
  if (s.tag === "#text") return { ...s, id: e?.id ?? designId("t") };
  const left = [...(e?.children ?? [])];
  const kids = s.children.map((c) => {
    const i = left.findIndex((x) => (c.tag === "#text" ? x.tag === "#text" : x.part === partOf(c)));
    return copyOf(c, i < 0 ? undefined : left.splice(i, 1)[0], partOf(c));
  });
  const { main: _, slot: _s, ...rest } = s;
  const next: DNode = { ...rest, id: e?.id ?? designId(), part, children: kids };
  return e && same(next, e) ? e : next;
}

/** One instance: what is its own read off it, and then all of it drawn from its component again. */
class Drawing {
  private wasIn: Map<string, DNode> | null = null;
  private top: DNode | undefined;
  /** What in it stands for which part, wherever in it that is. */
  private places = new Map<string, DNode>();
  /** What was put in it, in a place that holds its own things. */
  private mine = new Set<string>();
  private taken = new Set<string>();
  /** Those that waited for their element, and are back. */
  private back = new Set<string>();
  constructor(
    private keeper: Keeper,
    private rec: DesignInstance,
    private look: DNode,
    private lookWas: DNode | undefined,
    private props: readonly PartProp[],
    private w: DNode | undefined,
    private nest: Nest | null,
  ) {}

  /** Whether an element of the look has a place in this one: what is new around it has none in a box that holds this one's own things. */
  private placed(part: string): boolean {
    const [own, nest] = [partsIn(this.look).get(part), this.nest?.now];
    const top = own ? this.look : nest;
    const path = top && (own ?? this.there(part)) ? pathTo(top, (own ?? this.there(part))!.id) : [];
    return path.slice(1).every((c, i) => {
      const p = i ? partOf(path[i]!) : partOf(this.look);
      if (!this.source(path[i]!, p).own) return true;
      return !!(i ? this.places.get(p) : this.top)?.children.some((x) => x.part === partOf(c) && !this.mine.has(x.id));
    });
  }

  /** What a box of an instance's own holds of its component's: what the component has there, and what it has in a box by now that this one has none of. */
  private held(x: DNode, kids: readonly DNode[]): DNode[] {
    const theirs = kids.filter((c) => c.tag !== "#text");
    const has = new Set(theirs.map(partOf));
    for (const c of x.children) {
      if (!c.part || has.has(c.part) || this.mine.has(c.id) || this.places.get(c.part) !== c) continue;
      const s = this.from(c.part);
      if (s && !this.placed(c.part)) has.add(c.part), theirs.push(s);
    }
    return theirs;
  }

  draw(e: DNode | undefined): DNode {
    let from = e;
    if (e) {
      this.rec = this.swapped(e);
      this.top = from = this.turned(this.first(e));
      this.sort(from);
      if (this.w && (e !== this.w || from !== e) && this.derive(from)) this.sort(from);
    }
    const out = this.root(from);
    const rec = this.waiting();
    return same(rec, out.instance) ? out : { ...out, instance: rec };
  }
  /** What it has of its own, and nothing drawn. */
  changes(e: DNode): DesignInstance {
    this.sort(e);
    this.derive(e);
    return this.rec;
  }

  // ── What it goes by ──

  private bound(kind: PartProp["kind"], part: string): PartProp | undefined {
    return this.props.find((p) => p.kind === kind && p.on?.includes(part));
  }
  private value(kind: PartProp["kind"], part: string): PartValue | undefined {
    if (!this.rec.values) return undefined;
    const p = this.props.find((p) => p.kind === kind && p.on?.includes(part) && this.rec.values![p.id] !== undefined);
    return p && this.rec.values[p.id];
  }
  private was(part: string): DNode | undefined {
    return (this.lookWas && partsIn(this.lookWas).get(part)) ?? (this.nest?.was && partsIn(this.nest.was).get(part));
  }
  /** What stands for a part in the instance it stands for itself, that being the whole of it for its component's own element. */
  private there(part: string): DNode | undefined {
    if (!this.nest) return undefined;
    if (part === partOf(this.look)) return this.nest.now;
    const n = partsIn(this.nest.now).get(part);
    return n === this.nest.now ? undefined : n;
  }
  /** What a part is drawn from; undefined when the look has no such element. */
  private from(part: string): DNode | undefined {
    return partsIn(this.look).get(part) ?? this.there(part);
  }
  /** An element of it before the edit. */
  private before(id: string): DNode | undefined {
    if (!this.w) return undefined;
    return this.all().get(id);
  }
  private all(): Map<string, DNode> {
    if (!this.wasIn) {
      this.wasIn = new Map();
      walk(this.w!, (n) => void this.wasIn!.set(n.id, n));
    }
    return this.wasIn;
  }
  /**
   * What an element has in it: its component's, or, in an instance inside a component, what was put in that one there. `own`: what was put
   * in this very one instead; `key` is what `filled` says that by.
   */
  private source(s: DNode, part: string): { kids: DNode[]; own: boolean; key: string } {
    const there = this.there(part);
    const filled = this.rec.filled;
    if (there && this.nest!.now.instance?.filled?.includes(part)) return { kids: this.look.id === this.nest!.now.instance.main ? there.children : this.likeThere(there), own: !!filled?.includes(there.id), key: there.id };
    return { kids: s.children, own: !!filled && (filled.includes(part) || (!!there && filled.includes(there.id))), key: part };
  }
  /** What the one it stands for has in a box of its own, with what of that is its component's as this look has it: this one is another variant. */
  private likeThere(there: DNode): DNode[] {
    return there.children.map((c) => (c.tag === "#text" ? c : (partsIn(this.look).get(partOf(c)) ?? c)));
  }
  /** Which of the elements side by side stand for which part: one each, the one that was there before a copy of it. */
  private stand(kids: readonly DNode[]): Map<string, DNode> {
    const out = new Map<string, DNode>();
    for (const c of kids) {
      if (!c.part) continue;
      const had = out.get(c.part);
      if (!had || (!this.before(had.id) && this.before(c.id))) out.set(c.part, c);
    }
    return out;
  }
  /** Finds what each element in it stands for, and what stands for nothing. */
  private sort(e: DNode): void {
    this.places.clear();
    this.mine.clear();
    this.find(e, partOf(this.look), true);
  }
  private find(x: DNode, part: string, over: boolean): void {
    const s = this.from(part);
    const { kids, own } = s ? this.source(s, part) : { kids: [], own: !!this.rec.filled?.includes(part) };
    const theirs = own ? new Set(kids.map(partOf)) : null;
    const stand = this.stand(x.children);
    const had = own ? this.before(x.id)?.children : undefined;
    for (const c of x.children) {
      if (c.tag === "#text") continue;
      const p = c.part && stand.get(c.part) === c ? c.part : undefined;
      // One that the component has somewhere else by now goes there, unless it is here because somebody just put it here.
      if (theirs && !(p && (theirs.has(p) || (this.from(p) && (!over || !this.w || had?.some((b) => b.id === c.id)))))) {
        this.mine.add(c.id);
        continue;
      }
      if (!p) continue;
      const now = this.places.get(p);
      if (!now || (over && !this.before(now.id) && this.before(c.id))) this.places.set(p, c);
      if (!c.instance) this.find(c, p, over);
    }
  }
  /** The one that stands for a part, from wherever in the instance it was, or from what waits for it. */
  private take(part: string): DNode | undefined {
    if (this.taken.has(part)) return undefined;
    this.taken.add(part);
    const here = this.places.get(part);
    if (here) return here;
    const kept = this.rec.kept?.[part];
    if (!kept) return undefined;
    const one = freshIds({ ...kept, part });
    this.back.add(one.id);
    if (!one.instance) this.find(one, part, false);
    return one;
  }
  /** Its record, with what of it the look has no element for now, and without what has one again. */
  private waiting(): DesignInstance {
    const kept: Record<string, DNode> = Object.fromEntries(Object.entries(this.rec.kept ?? {}).filter(([part]) => !this.taken.has(part)));
    for (const [part, x] of this.places) {
      if (this.taken.has(part)) continue;
      const { node, own } = ownOnly(x, this.was(part));
      if (own || (!x.instance && this.rec.filled?.some((k) => k === part || k === this.there(part)?.id))) kept[part] = node;
    }
    return same(kept, this.rec.kept ?? {}) ? this.rec : record({ ...this.rec, kept });
  }

  // ── The same element in another place ──

  /** Another component in place of one, chosen before that was a setting. */
  private swapped(e: DNode): DesignInstance {
    let rec = this.rec;
    const had = this.w && this.keeper.firstWas(this.w.instance?.main);
    if (!had) return rec;
    for (const p of this.props) {
      if (p.kind !== "swap" || !p.on?.length || rec.values?.[p.id] !== undefined || had.some((q) => q.id === p.id)) continue;
      const [x, was] = [partsIn(e).get(p.on[0]!), this.was(p.on[0]!) ?? this.from(p.on[0]!)];
      if (x?.instance && x !== e && was?.instance && x.instance.main !== was.instance.main) rec = { ...rec, values: { ...rec.values, [p.id]: x.instance.main } };
    }
    return rec;
  }
  /** A variant whose component was gone is one of its own by now: its elements go by their own names from here, and not by those they had in the first look. */
  private first(e: DNode): DNode {
    const [was, now] = [this.lookWas, this.look];
    if (!this.w || !was?.main?.of || now.main?.of || was.id !== now.id) return e;
    const to = new Map([...partsIn(was)].filter(([part, n]) => part !== n.id).map(([part, n]) => [part, n.id]));
    if (was.part) to.set(was.part, was.id);
    if (!to.size) return e;
    const name = (k: string) => to.get(k) ?? k;
    const { over, filled, kept } = this.rec;
    const next: Record<string, PartOver> = {};
    for (const [k, o] of Object.entries(over ?? {})) next[name(k)] = { ...next[name(k)], ...o };
    this.rec = record({ ...this.rec, over: next, filled: filled?.map(name), ...(kept ? { kept: Object.fromEntries(Object.entries(kept).map(([k, x]) => [name(k), x.instance ? { ...x, part: name(k) } : { ...reparted(x, to), part: name(k) }])) } : {}) });
    this.stood(reparted(this.w, to));
    this.lookWas = this.keeper.itself(was);
    return reparted(e, to);
  }
  /** It as it would be had its component always been so: what is in an instance in it by now, or no longer in one, with all that was changed there. */
  private turned(e: DNode): DNode {
    if (!this.lookWas || this.lookWas === this.look || !this.w) return e;
    let out = e;
    const turns = this.keeper.turns(this.lookWas, this.look);
    for (const t of turns) if (t.kind === "in" || t.kind === "out") out = this.moved(out, t);
    for (const t of turns) {
      const x = partsIn(out).get(t.part);
      if (!x || x === out || t.kind === "in" || t.kind === "out") continue;
      const next = t.kind === "nest" ? this.nested(x, t) : this.freed(x, t);
      if (next !== x) out = mapNode(out, x.id, () => next);
    }
    // What was said of a component's words or showing in there is said by this one's setting for it.
    if (out !== e) this.rec = bySettings(this.rec, this.props, this.props);
    return out;
  }
  /** Elements put in an instance inside it, or taken out of one, with what was changed of them: that is said by the other one from here. */
  private moved(e: DNode, t: Turn): DNode {
    const x = partsIn(e).get(t.part);
    if (!x?.instance || x === e) return e;
    const into = t.kind === "in";
    const theirs = t.one.instance!;
    const [from, to] = into ? [this.rec, x.instance] : [x.instance, this.rec];
    const [over, there] = [{ ...from.over }, { ...to.over }];
    const [kept, waits] = [{ ...from.kept }, { ...to.kept }];
    let filled = from.filled ?? [];
    const has = [...(to.filled ?? [])];
    let [out, was] = [e, this.all().get(e.id) ?? this.w!];
    for (const [k, p] of t.to) {
      const words = into ? this.value("text", k) : undefined;
      const shows = into ? this.value("toggle", k) : undefined;
      const own = { ...(into ? over[k] : less(over[k] ?? {}, theirs.over?.[k])), ...(words !== undefined ? { text: String(words) } : {}), ...(shows !== undefined ? { hidden: !shows } : {}) };
      if (Object.keys(own).length) there[p] = { ...there[p], ...own };
      delete over[k];
      if (kept[k]) waits[p] = { ...kept[k]!, part: p };
      delete kept[k];
      if (filled.includes(k) && (into || !theirs.filled?.includes(k))) has.push(p);
      filled = filled.filter((f) => f !== k);
      const y = partsIn(into ? out : x).get(k);
      if (!y || y === e || y === x) continue;
      const carry = (tree: DNode): DNode => {
        const one = findNode(tree, y.id);
        if (!one || !findNode(tree, x.id)) return tree;
        const rest = mapNode(tree, y.id, () => null);
        const given = (n: DNode): DNode => ({ ...n, children: [...n.children, { ...one, part: p }] });
        return into ? mapNode(rest, x.id, given) : given(rest);
      };
      [out, was] = [carry(out), carry(was)];
    }
    const [left, given] = [record({ ...from, over, kept, filled }), record({ ...to, over: there, kept: waits, filled: [...new Set(has)] })];
    this.rec = into ? left : given;
    this.stood(was);
    return mapNode(out, x.id, (n) => ({ ...n, instance: into ? given : left }));
  }
  /** Has these be what was there before the edit. */
  private stood(n: DNode): void {
    const had = this.all();
    walk(n, (y) => void had.set(y.id, y));
  }
  /** Plain elements that are an instance in the component by now. */
  private nested(x: DNode, t: Turn): DNode {
    if (x.instance) return x;
    const root = this.keeper.partOfLook(t.one.instance!.main);
    if (!root) return x;
    const over = { ...this.rec.over };
    const inner: Record<string, PartOver> = {};
    const values = this.rec.values;
    for (const [q, p] of t.to) {
      for (const kind of ["text", "toggle"] as const) {
        const v = this.value(kind, q);
        if (values && v !== undefined) over[q] = { ...over[q], [SAYS[kind]]: kind === "text" ? String(v) : !v };
      }
      if (over[q]) inner[p] = over[q]!;
      delete over[q];
    }
    if (over[t.part]) {
      const { hidden, style, ...rest } = over[t.part]!;
      const look = Object.fromEntries(Object.entries(style ?? {}).filter(([k]) => !PLACED.test(k)));
      inner[root] = { ...rest, style: look };
      over[t.part] = { hidden };
    }
    const to = (k: string) => (k === t.part ? root : t.to.get(k));
    const filled = this.rec.filled ?? [];
    const kept = Object.entries(this.rec.kept ?? {});
    const now: DNode = { ...reparted(x, t.to), instance: record({ main: t.one.instance!.main, over: inner, filled: filled.flatMap((k) => to(k) ?? []), kept: Object.fromEntries(kept.flatMap(([k, v]) => (t.to.has(k) ? [[t.to.get(k)!, { ...v, part: t.to.get(k)! }]] : []))) }) };
    this.stood(reparted(standIn(t.from!, x), t.to));
    this.rec = record({ ...this.rec, over, filled: filled.filter((k) => to(k) === undefined), kept: Object.fromEntries(kept.filter(([k]) => !t.to.has(k))) });
    return now;
  }
  /** An instance that is plain elements in the component by now. Another component's, put there in its place, is its own from here. */
  private freed(x: DNode, t: Turn): DNode {
    if (!x.instance || !t.one.instance) return x;
    if (!this.keeper.alikeWas(x.instance.main, t.one.instance.main)) return without(x, "part");
    const root = this.keeper.partWas(t.one.instance.main) ?? t.one.instance.main;
    const props = this.keeper.firstWas(t.one.instance.main) ?? [];
    const [mine, theirs] = [bySettings(x.instance, props, []), bySettings(t.one.instance, props, [])];
    const plain = !!partsIn(this.look).get(t.part);
    const ids = new Map([...partsIn(t.one)].map(([part, n]) => [n.id, part]));
    const to = (k: string) => (k === root ? (plain ? t.part : undefined) : t.to.get(k));
    const over = { ...this.rec.over };
    for (const [k, o] of Object.entries(mine.over ?? {})) {
      const part = to(k);
      if (part) over[part] = { ...less(o, theirs.over?.[k]), ...over[part] };
    }
    const filled = (mine.filled ?? []).flatMap((k) => (theirs.filled?.includes(k) ? [] : (to(ids.get(k) ?? k) ?? [])));
    const kept = Object.fromEntries(Object.entries(mine.kept ?? {}).filter(([k, v]) => !same(v, theirs.kept?.[k])));
    this.rec = record({ ...this.rec, over, filled: [...new Set([...(this.rec.filled ?? []), ...filled])], kept: { ...kept, ...this.rec.kept } });
    this.stood({ ...reparted(standIn(without(t.one, "instance"), x), t.to), part: t.part });
    return reparted(without(x, "instance"), t.to);
  }

  // ── What is its own ──

  /** What was changed inside it since `w`. Whether there was anything. */
  private derive(e: DNode): boolean {
    const over: Record<string, PartOver> = { ...this.rec.over };
    const values: Record<string, PartValue> = { ...this.rec.values };
    const filled = new Set(this.rec.filled);
    const put = <K extends keyof PartOver>(part: string, key: K, value: PartOver[K] | undefined) => void (over[part] = { ...over[part], [key]: value });
    const setValue = (p: PartProp, value: PartValue, base: PartValue) => {
      if (value === base) delete values[p.id];
      else values[p.id] = value;
    };
    const hide = (part: string, s: DNode, hidden: boolean) => {
      const p = this.bound("toggle", part);
      if (p) setValue(p, !hidden, !s.hidden);
      else put(part, "hidden", hidden === !!s.hidden ? undefined : hidden);
    };
    const inside = (kids: readonly DNode[]) => {
      for (const s of kids) {
        const part = partOf(s);
        const c = s.tag === "#text" ? undefined : this.places.get(part);
        const o = c && this.before(c.id);
        if (!c || !o || c === o) continue;
        if (!s.instance) step(c, o, s, part, false);
        else {
          if (!c.hidden !== !o.hidden) hide(part, s, !!c.hidden);
          const p = this.bound("swap", part);
          if (p && c.instance && o.instance && c.instance.main !== o.instance.main) setValue(p, c.instance.main, s.instance.main);
        }
      }
    };
    const step = (n: DNode, o: DNode, s: DNode, part: string, top: boolean): void => {
      const style = styleChanges(top ? apart(o.style).look : o.style, top ? apart(n.style).look : n.style);
      if (Object.keys(style).length) put(part, "style", putStyle(over[part]?.style ?? {}, style, top ? apart(s.style).look : s.style));
      for (const st of STATE_NAMES) {
        if (n.states?.[st] === o.states?.[st]) continue;
        const patch = styleChanges(o.states?.[st] ?? {}, n.states?.[st] ?? {});
        if (Object.keys(patch).length) put(part, "states", { ...over[part]?.states, [st]: putStyle(over[part]?.states?.[st] ?? {}, patch, s.states?.[st] ?? {}) });
      }
      for (const k of new Set([...Object.keys(n.attrs), ...Object.keys(o.attrs)])) {
        if (n.attrs[k] === o.attrs[k]) continue;
        const { [k]: _, ...attrs } = over[part]?.attrs ?? {};
        put(part, "attrs", n.attrs[k] === s.attrs[k] ? attrs : { ...attrs, [k]: n.attrs[k] ?? null });
      }
      for (const k of OWN_FIELDS) if (!same(n[k], o[k])) put(part, k, (same(n[k], s[k]) ? undefined : (n[k] ?? null)) as never);
      if (!top && !n.hidden !== !o.hidden) hide(part, s, !!n.hidden);
      const { kids, own, key } = this.source(s, part);
      if (own) return inside(this.held(n, kids));
      const ids = (x: DNode) => x.children.filter((c) => c.tag !== "#text").map((c) => c.id);
      // The same ones in the same order, and none that somebody let go of from its component.
      const still = same(ids(n), ids(o)) && !n.children.some((c, i) => c.tag !== "#text" && !c.part && o.children.some((b) => b.id === c.id && b.part));
      const [text, had, said] = [saying(n.children), saying(o.children), saying(kids)];
      // The one piece of text there is is changed where it is; put beside others by hand, it would be last.
      const spot = (list: readonly DNode[]) => ((i) => (i < 0 || list.every((c) => c.tag === "#text") ? null : i === list.length - 1 ? "last" : i))(list.findIndex((c) => c.tag === "#text"));
      const at = spot(n.children);
      if (still && text !== null && had !== null && said !== null && (text === had || at === null || at === (spot(kids) ?? "last"))) {
        if (text !== had) {
          const p = this.bound("text", part);
          if (p) setValue(p, text, said);
          else put(part, "text", text === said ? undefined : text);
        }
        return inside(kids);
      }
      const names = (list: readonly DNode[]) => list.map((c) => (c.tag === "#text" ? "#" : partOf(c)));
      const [hadThere, theirs] = [names(o.children), names(kids)];
      const stand = this.stand(n.children);
      const now = n.children.map((c) => (c.tag === "#text" ? "#" : c.part && stand.get(c.part) === c && (theirs.includes(c.part) || hadThere.includes(c.part)) ? c.part : `+${c.id}`));
      const words = (list: readonly DNode[]) => list.filter((c) => c.tag === "#text").map((c) => c.text ?? "");
      if (still || same(now, hadThere) || same(now, theirs)) {
        // Words between other elements can't be said one by one: what is in it is its own from here.
        if (!same(words(n.children), words(o.children)) && !same(words(n.children), words(kids))) filled.add(key);
      } else {
        const gone = hadThere.filter((p) => !now.includes(p));
        // One taken out is hidden here, and comes back with a press on its eye; a slot holds just what is put in it.
        if (!s.slot && !gone.includes("#") && same(now, hadThere.filter((p) => !gone.includes(p)))) for (const c of kids) c.tag !== "#text" && gone.includes(partOf(c)) && hide(partOf(c), c, true);
        else filled.add(key);
      }
      inside(kids);
    };
    step(e, this.before(e.id) ?? this.w!, this.look, partOf(this.look), true);
    const next = record({ ...this.rec, values, over, filled: [...filled] });
    if (same(next, this.rec)) return false;
    this.rec = next;
    return true;
  }

  // ── Drawn ──

  private root(e: DNode | undefined): DNode {
    const { look: s, nest } = this;
    const mine = e && apart(e.style).place;
    let place = mine ?? {};
    let shown: Partial<DNode> = e ? { hidden: e.hidden, locked: e.locked, exports: e.exports, slot: e.slot } : {};
    let name = !e ? s.name : e.name !== undefined && this.lookWas && e.name === this.lookWas.name ? s.name : e.name;
    if (nest) {
      const [was, now] = [nest.was ?? nest.now, nest.now];
      const theirs = apart(now.style).place;
      place = mine ? three(mine, apart(was.style).place, theirs) : theirs;
      shown = { hidden: nest.hidden, locked: e ? three(!!e.locked, !!was.locked, !!now.locked) : now.locked, exports: e ? three(e.exports, was.exports, now.exports) : now.exports };
      // One that goes by its component's name goes by the other's once it is swapped.
      const plain = now.instance && now.name === this.keeper.look(now.instance.main)?.name;
      name = !e || e.name === was.name || (plain && e.name === this.lookWas?.name) ? (plain ? s.name : now.name) : e.name;
    }
    // What is placed in it by hand is placed from it.
    if (!place.position && s.style.position && s.style.position !== "static") place = { position: "relative", ...place };
    return this.put(e, s, partOf(s), apart(s.style).look, { ...shown, name, instance: this.rec, part: nest ? partOf(nest.now) : e?.part }, place);
  }
  private element(s: DNode, e: DNode | undefined): DNode {
    const part = partOf(s);
    const own = this.rec.over?.[part];
    const show = this.value("toggle", part);
    const hidden = typeof show === "boolean" ? !show : (own?.hidden ?? !!s.hidden);
    const back = !!e && this.back.has(e.id);
    if (s.instance) {
      const main = this.value("swap", part);
      const swap = this.bound("swap", part);
      const mainWas = swap && this.w?.instance?.values?.[swap.id];
      const kept = e?.instance ? e : undefined;
      // In an instance that is itself inside one, what it follows is the one there, which may have changes of its own.
      const there = this.there(part);
      const now = there?.instance ? there : s;
      const was = back ? blank(now) : ((this.nest?.was && partsIn(this.nest.was).get(part)) ?? this.was(part));
      const out = this.keeper.instance(kept, kept && this.before(kept.id), { now, was, hidden, ...(typeof main === "string" && main ? { main } : {}), ...(typeof mainWas === "string" && mainWas ? { mainWas } : {}) });
      return out.part === part ? out : { ...out, part };
    }
    const was = this.was(part);
    const keep = <K extends "name" | "locked" | "exports">(k: K): DNode[K] => (!e || back ? s[k] : was && same(e[k], was[k]) ? s[k] : e[k]);
    return this.put(e, s, part, s.style, { hidden, locked: keep("locked"), exports: keep("exports"), name: keep("name"), part });
  }
  private put(e: DNode | undefined, s: DNode, part: string, base: Style, more: Partial<DNode>, place: Style = {}): DNode {
    const own = this.rec.over?.[part];
    let style = own?.style ? patchStyle(base, own.style) : base;
    if (Object.keys(place).length) style = { ...style, ...place };
    let attrs = s.attrs;
    if (own?.attrs) attrs = Object.fromEntries(Object.entries({ ...s.attrs, ...own.attrs }).filter((x): x is [string, string] => x[1] !== null));
    let states = s.states;
    if (own?.states) {
      const next: Partial<Record<StateName, Style>> = {};
      for (const st of STATE_NAMES) {
        const to = patchStyle(s.states?.[st] ?? {}, own.states[st] ?? {});
        if (Object.keys(to).length) next[st] = to;
      }
      states = Object.keys(next).length ? next : undefined;
    }
    const field = <K extends (typeof OWN_FIELDS)[number]>(k: K): DNode[K] => ((own?.[k] !== undefined ? own[k] : s[k]) ?? undefined) as DNode[K];
    const next: Omit<DNode, "id"> = {
      tag: s.tag, name: more.name, attrs, style, states, fx: field("fx"), motion: field("motion"), from: s.from,
      hidden: more.hidden || undefined, locked: more.locked || undefined, instance: more.instance, part: more.part, slot: more.slot, off: field("off"), exports: more.exports, children: this.inside(s, e, part),
    };
    const out: DNode = { id: e?.id ?? designId(), tag: s.tag, attrs, style, children: next.children };
    let changed = !e || !!e.main;
    for (const k of KEYS) {
      const kept = e && k !== "children" && same(e[k], next[k]);
      if (!kept && (k !== "children" || e?.children !== next.children)) changed = true;
      if (next[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = kept ? e[k] : next[k];
    }
    return changed ? out : e!;
  }
  private inside(s: DNode, e: DNode | undefined, part: string): DNode[] {
    const had = e?.children ?? [];
    const keep = (kids: DNode[]) => (kids.length === had.length && kids.every((c, i) => c === had[i]) ? had : kids);
    const words = had.filter((c) => c.tag === "#text");
    const text = (to: string, i: number): DNode => (words[i] ? (words[i]!.text === to ? words[i]! : { ...words[i]!, text: to }) : { id: designId("t"), tag: "#text", text: to, attrs: {}, style: {}, children: [] });
    const { kids, own } = this.source(s, part);
    if (own && e) {
      const theirs = new Map(this.held(e, kids).map((c) => [partOf(c), c]));
      return keep(
        had.flatMap((c) => {
          if (c.tag === "#text") return [c];
          if (this.mine.has(c.id)) return [this.keeper.own(c)];
          const sc = c.part ? theirs.get(c.part) : undefined;
          if (!sc) return [];
          theirs.delete(c.part!);
          return [this.element(sc, this.take(c.part!) ?? c)];
        }),
      );
    }
    // What its words are, there being one piece of them.
    const said = saying(kids) === null ? undefined : (this.value("text", part) ?? this.rec.over?.[part]?.text);
    if (typeof said === "string" && kids.every((c) => c.tag === "#text")) return keep(said ? [text(said, 0)] : []);
    let i = 0;
    const drawn = kids.flatMap((c) => (c.tag !== "#text" ? [this.element(c, this.take(partOf(c)))] : typeof said !== "string" ? [text(c.text ?? "", i++)] : said ? [text(said, i++)] : []));
    // Its component has only other things there by now: its own words are beside them.
    return keep(typeof said === "string" && said && !kids.some((c) => c.tag === "#text") ? [...drawn, text(said, 0)] : drawn);
  }
}
const KEYS = ["tag", "name", "attrs", "style", "states", "fx", "motion", "from", "hidden", "locked", "instance", "part", "slot", "off", "exports", "children"] as const;

/**
 * After every edit, from here, from another window or from a thread's agent: instances made as their components are, and what was changed
 * inside an instance kept as its own. `before`: the design as it was, whose instances were in step. An instance whose component is gone
 * stays as it is. `back`: a step was taken back or done again, and what instances say of themselves is as it was with it.
 */
export function syncParts(before: DesignDoc, after: DesignDoc, back = false): DesignDoc {
  if (before.frames === after.frames || !after.frames.some((f) => info(f.root).marked)) return after;
  let now = after;
  // One put inside another goes to a frame of its own, the innermost first, with an instance where it was.
  for (const f of after.frames) for (const id of info(f.root).within) now = outside(now, id, indexOf(before));
  return new Keeper(before, now, back).run();
}

// ── Asking ──

/** What an element is to the components of a design. "in": it is inside an instance, and stands for something in its component. */
export type PartKind = "component" | "variant" | "instance" | "in";
export const partKind = (n: DNode): PartKind | null => (n.main ? (n.main.of ? "variant" : "component") : n.instance ? "instance" : n.part ? "in" : null);

/** One component of a design. */
export interface PartSet {
  /** The element: the first look. */
  node: DNode;
  name: string;
  props: readonly PartProp[];
  /** The component and its variants, the component first. */
  looks: DNode[];
}
const sets = new WeakMap<readonly DesignFrame[], PartSet[]>();
/** Every component, in the order the design has them. A variant whose component is gone is one by itself. */
export function componentsIn(doc: Pick<DesignDoc, "frames">): readonly PartSet[] {
  const had = sets.get(doc.frames);
  if (had) return had;
  const ix = indexOf(doc);
  const out = new Map<string, PartSet>();
  for (const { node } of ix.looks.values()) if (firstOf(ix, node) === node) out.set(node.id, { node, name: layerName(node), props: node.main!.props ?? [], looks: [node] });
  for (const { node } of ix.looks.values()) if (firstOf(ix, node) !== node) out.get(firstOf(ix, node).id)?.looks.push(node);
  const list = [...out.values()];
  sets.set(doc.frames, list);
  return list;
}
/** The component of an instance, of a variant, or of a component's own element; null when it has none, or that is gone. */
export function componentOf(doc: Pick<DesignDoc, "frames">, n: DNode): PartSet | null {
  const ix = indexOf(doc);
  const look = ix.looks.get(n.main ? n.id : (n.instance?.main ?? ""))?.node;
  return (look && componentsIn(doc).find((c) => c.node === firstOf(ix, look))) ?? null;
}
/** Every instance in the design of a component, in whichever look, by its id. */
export function instancesOf(doc: Pick<DesignDoc, "frames">, main: string): DNode[] {
  const set = componentsIn(doc).find((c) => c.looks.some((l) => l.id === main));
  const looks = new Set(set?.looks.map((l) => l.id));
  return [...indexOf(doc).instances.values()].filter((n) => looks.has(n.instance!.main));
}

/** One setting as an instance (or the component itself) has it now. */
export interface PartSetting {
  prop: PartProp;
  value: PartValue;
  /** The instance's own, and not what its component says. */
  own: boolean;
}
const choicesOf = (set: Pick<PartSet, "props" | "node">, look: DNode): Record<string, PartValue> => ({
  ...Object.fromEntries(set.props.filter((p) => p.kind === "choice").map((p) => [p.id, p.value])),
  ...set.node.main?.is,
  ...look.main?.is,
});
/** An instance's settings, in the component's order. Those of a component or a variant say how it is drawn itself. */
export function settingsOf(doc: Pick<DesignDoc, "frames">, n: DNode): PartSetting[] {
  const set = componentOf(doc, n);
  if (!set) return [];
  const look = n.main ? n : indexOf(doc).looks.get(n.instance!.main)!.node;
  const first = choicesOf(set, set.node);
  const now = choicesOf(set, look);
  const parts = partsIn(look);
  // Words that are another component's by now are said by that one, and not by this setting.
  const theirs = (p: PartProp) => p.kind === "text" && !!p.on?.length && p.on.every((id) => parts.get(id)?.instance && parts.get(id) !== look);
  return set.props.filter((p) => n.main || !theirs(p)).map((prop) => {
    if (prop.kind === "choice") return { prop, value: now[prop.id] ?? prop.value, own: !!n.instance && now[prop.id] !== first[prop.id] };
    const said = n.instance?.values?.[prop.id];
    if (said !== undefined) return { prop, value: said, own: true };
    const at = prop.on?.map((id) => parts.get(id)).find((x) => x);
    const value = !at ? prop.value : prop.kind === "text" ? (saying(at.children) ?? prop.value) : prop.kind === "toggle" ? !at.hidden : (at.instance?.main ?? prop.value);
    return { prop, value, own: false };
  });
}
/** The places in a look, or in an instance's, where each instance may put its own things; `filled`: this instance has. */
export function slotsOf(doc: Pick<DesignDoc, "frames">, n: DNode): { name: string; part: string; node: DNode; filled: boolean }[] {
  const look = n.main ? n : indexOf(doc).looks.get(n.instance?.main ?? "")?.node;
  if (!look) return [];
  const mine = n.main ? partsIn(look) : partsIn(n);
  const own = new Set(n.instance ? changedIn(doc, n).map((c) => c.part) : []);
  const has = (part: string) => !!n.instance?.filled?.some((p) => p === part || (own.has(part) && !partsIn(look).has(p)));
  return [...partsIn(look)].flatMap(([part, s]) => {
    const node = s === look ? n : mine.get(part);
    return s.slot && node ? [{ name: s.slot, part, node, filled: has(part) }] : [];
  });
}
/** The instance an element is inside of, the nearest one, with its place in the component's own tree; null when it is in none. */
export function insideOf(doc: Pick<DesignDoc, "frames">, id: string): { instance: DNode; source: DNode | null } | null {
  const f = doc.frames.find((x) => pathTo(x.root, id).length);
  const path = f ? pathTo(f.root, id) : [];
  const at = path.slice(0, -1).findLastIndex((n) => n.instance);
  if (at < 0) return null;
  const instance = path[at]!;
  const n = path.at(-1)!;
  // Put in there by hand, it stands for nothing.
  const source = path.slice(at + 1).every((x) => x.part) ? (sourceOf(doc, instance)?.get(partOf(n)) ?? null) : null;
  return { instance, source };
}
/** What the elements of an instance follow, by part: its component's, or, inside another instance, those of the one it stands for there. */
function sourceOf(doc: Pick<DesignDoc, "frames">, instance: DNode): Map<string, DNode> | null {
  const look = indexOf(doc).looks.get(instance.instance!.main)?.node;
  const there = standsFor(doc, instance);
  if (!look && !there) return null;
  return new Map([...(look ? partsIn(look) : []), ...(there?.instance?.main === instance.instance!.main ? partsIn(there) : [])]);
}
/** What an instance inside another instance stands for in that one's component. */
function standsFor(doc: Pick<DesignDoc, "frames">, n: DNode): DNode | null {
  return n.part ? (insideOf(doc, n.id)?.source ?? null) : null;
}
/** What an instance has that its component doesn't, by part. The instance itself is under its component's id. */
export function changedIn(doc: Pick<DesignDoc, "frames">, n: DNode): { part: string; node: DNode }[] {
  if (!n.instance) return [];
  const mine = partsIn(n);
  const top = indexOf(doc).looks.get(n.instance.main)?.node;
  const there = standsFor(doc, n);
  const theirs = there?.instance;
  // A place the one it stands for has filled too is under the element there.
  const ids = new Map(there ? [...partsIn(there)].map(([part, x]) => [x.id, x === there && top ? partOf(top) : part]) : []);
  const parts = new Set([...Object.keys(n.instance.over ?? {}).filter((p) => !same(n.instance!.over![p], theirs?.over?.[p])), ...(n.instance.filled ?? []).filter((p) => !theirs?.filled?.includes(p)).map((p) => ids.get(p) ?? p)]);
  return [...parts].flatMap((part) => {
    const node = top && part === partOf(top) ? n : mine.get(part);
    return node ? [{ part, node }] : [];
  });
}

/** Which components are drawn in one, each by its first look: through instances in it, and in those. */
function reaches(ix: Index, from: DNode, to: string, seen = new Set<string>()): boolean {
  for (const id of info(from).uses) {
    const look = ix.looks.get(id)?.node;
    if (!look) continue;
    const first = firstOf(ix, look).id;
    if (first === to) return true;
    if (seen.has(look.id)) continue;
    seen.add(look.id);
    if (reaches(ix, look, to, seen)) return true;
  }
  return false;
}
/** Whether an instance of `main` put in `into` would be inside itself. */
export function wouldLoop(doc: Pick<DesignDoc, "frames">, main: string, into: string): boolean {
  const ix = indexOf(doc);
  const look = ix.looks.get(main)?.node;
  if (!look) return false;
  const first = firstOf(ix, look).id;
  const f = doc.frames.find((x) => x.id === into || pathTo(x.root, into).length);
  const path = f ? (f.id === into ? [f.root] : pathTo(f.root, into)) : [];
  return path.some((n) => !!n.main && ((home) => home === first || componentsIn(doc).find((c) => c.node.id === first)!.looks.some((l) => reaches(ix, l, home)))(firstOf(ix, n).id));
}
/** The name of a component that is inside itself, for an edit to be refused by; null when none is. */
export function loopIn(doc: Pick<DesignDoc, "frames">): string | null {
  if (!doc.frames.some((f) => info(f.root).uses.size)) return null;
  const ix = indexOf(doc);
  for (const { node } of ix.looks.values()) if (info(node).uses.size && reaches(ix, node, firstOf(ix, node).id)) return layerName(firstOf(ix, node));
  return null;
}

/**
 * How many elements a design has once its instances are drawn, told without drawing them: what is far too much is refused before it is
 * made. One that holds things of its own counts as it is now.
 */
export function drawnCount(doc: Pick<DesignDoc, "frames">): number {
  const ix = indexOf(doc);
  const looks = new Map<string, number>();
  const count = (n: DNode, top = false): number => {
    if (n.tag === "#text") return 1;
    if (!info(n).uses.size) return nodeCount({ frames: [{ root: n } as DesignFrame] });
    if (n.instance && !top && !n.instance.filled) {
      const id = n.instance.main;
      const look = ix.looks.get(id)?.node;
      if (look) {
        if (!looks.has(id)) looks.set(id, 0), looks.set(id, count(look, true));
        return looks.get(id)!;
      }
    }
    return n.children.reduce((a, c) => a + count(c), 1);
  };
  return doc.frames.reduce((a, f) => a + count(f.root), 0);
}

// ── Doing ──

const swapNode = (doc: DesignDoc, id: string, fn: (n: DNode) => DNode | null): DesignDoc => ({ ...doc, frames: doc.frames.map((f) => ((root) => (root === f.root ? f : { ...f, root }))(mapNode(f.root, id, fn))) });
const pathOf = (doc: Pick<DesignDoc, "frames">, id: string): DNode[] => {
  for (const f of doc.frames) {
    const path = pathTo(f.root, f.id === id ? f.root.id : id);
    if (path.length) return path;
  }
  return [];
};
const widthOf = (f: DesignFrame) => f.w ?? 360;
/** To the right of a frame, past whatever stands there. */
function rightOf(doc: DesignDoc, f: DesignFrame, w: number, h: number): { x: number; y: number } {
  let x = f.x + widthOf(f) + 80;
  for (let again = true; again; ) {
    again = false;
    for (const o of doc.frames) {
      if (o.x >= x + w + 40 || o.x + widthOf(o) + 40 <= x || o.y >= f.y + h + 40 || o.y + (o.h ?? 480) + 40 <= f.y) continue;
      x = o.x + widthOf(o) + 80;
      again = true;
    }
  }
  return { x, y: f.y };
}

/**
 * An element made a component where it is. id: null when it can't be one (it is inside an instance, or one already). One that is inside
 * another component goes to a frame of its own, and an instance of it takes its place.
 */
export function makePart(doc: DesignDoc, id: string): { doc: DesignDoc; id: string | null } {
  const path = pathOf(doc, id);
  const n = path.at(-1);
  const f = doc.frames.find((x) => x.root === path[0]);
  if (!n || !f || n.tag === "#text" || n.main || path.some((x) => x.instance)) return { doc, id: null };
  const name = n.name ?? (n === f.root ? f.name : layerName(n));
  if (path.some((x) => x.main)) return ownFrame(doc, path, name);
  const { part: _, slot: _s, ...rest } = n;
  return { doc: swapNode(doc, n.id, () => ({ ...rest, name, main: {} })), id: n.id };
}
/**
 * An element inside a component made one itself, in a frame of its own beside that one. The new one is a copy, and what was there stays
 * and is the instance of it: it is what every instance of the outer component has changes to. A setting about something in it goes along.
 */
function ownFrame(doc: DesignDoc, path: readonly DNode[], name: string): { doc: DesignDoc; id: string } {
  const n = path.at(-1)!;
  const home = path.slice(0, -1).findLast((x) => x.main)!;
  const set = componentOf(doc, home)!;
  const copy = freshIds(n);
  // What each element is called in the component it was in, and what it is in its own.
  const to = new Map<string, string>();
  const pair = (x: DNode, c: DNode, top: boolean): DNode => {
    if (x.tag === "#text") return x;
    if (!top) to.set(partOf(x), c.id);
    return { ...x, ...(top ? {} : { part: c.id }), children: x.instance && !top ? x.children : x.children.map((k, i) => pair(k, c.children[i]!, false)) };
  };
  const plain = (x: DNode, top: boolean): DNode => (x.tag === "#text" ? x : { ...without(x, "part"), children: x.instance && !top ? x.children : x.children.map((k) => plain(k, false)) });
  const at = pair(n, copy, true);
  const { slot: _, hidden: _h, locked: _l, ...rest } = plain(copy, true);
  const { look, place } = apart(copy.style);
  const others = set.looks.filter((l) => l !== home).map(partsIn);
  const moved = (p: PartProp) => p.kind !== "choice" && !!p.on?.some((q) => to.has(q));
  const props = set.props.filter(moved).map((p) => ({ ...p, on: p.on!.flatMap((q) => to.get(q) ?? []) }));
  const left = set.props.flatMap((p) => {
    if (!moved(p)) return [p];
    const on = p.on!.filter((q) => !to.has(q) || others.some((l) => l.has(q)));
    return on.length ? [{ ...p, on }] : [];
  });
  let next = swapNode(doc, n.id, () => ({ ...without(at, "main"), name, instance: { main: copy.id } }));
  if (props.length) next = swapNode(next, set.node.id, (x) => ({ ...x, main: { ...(x.main!.is ? { is: x.main!.is } : {}), ...(left.length ? { props: left } : {}) } }));
  const f = next.frames.find((x) => pathTo(x.root, n.id).length)!;
  const root: DNode = { ...rest, name, main: { ...copy.main, ...(props.length ? { props: [...(copy.main?.props ?? []), ...props] } : {}) }, style: place.position ? { position: "relative", ...look } : look };
  return { doc: addFrame(next, { name, w: null, h: null, root, ...rightOf(next, f, 360, 480) }).doc, id: copy.id };
}
/** A component that came to be inside another, or inside an instance, in a frame of its own beside that one, and an instance of it where it was. */
function outside(doc: DesignDoc, id: string, was: Index): DesignDoc {
  const path = pathOf(doc, id);
  const n = path.at(-1);
  const f = doc.frames.find((x) => x.root === path[0]);
  if (!n?.main || !f || path.length < 2) return doc;
  // Made one where it is, by an agent or another window: as makePart would have.
  if (!n.main.of && !was.looks.has(id) && !path.slice(0, -1).some((x) => x.instance) && ![...indexOf(doc).instances.values()].some((x) => x.instance!.main === id) && path.slice(0, -1).some((x) => x.main))
    return ownFrame(doc, path, layerName(n)).doc;
  const { part, slot, hidden, ...rest } = n;
  const { look, place } = apart(n.style);
  const gone = swapNode(doc, n.id, () => null);
  const root = { ...rest, ...(n.main.of && part ? { part } : {}), style: place.position ? { position: "relative", ...look } : look };
  const made = addFrame(gone, { name: layerName(n), w: null, h: null, root, ...rightOf(gone, f, 360, 480) }).doc;
  const one = new Keeper(made, made).fresh(n.id);
  if (!one) return doc;
  const at: DNode = { ...one, style: { ...one.style, ...place }, ...(part && !n.main.of ? { part } : {}), ...(slot ? { slot } : {}), ...(hidden ? { hidden } : {}) };
  const parent = path.at(-2)!;
  const i = parent.children.indexOf(n);
  // A setting of the component it was in goes on being about the same thing.
  const follow = (x: DNode): DNode => (x.main?.props?.some((q) => q.on?.includes(n.id)) ? { ...x, main: { ...x.main, props: x.main.props.map((q) => (q.on?.includes(n.id) ? { ...q, on: q.on.map((o) => (o === n.id ? at.id : o)) } : q)) } } : x);
  const back = swapNode(made, parent.id, (x) => ({ ...x, children: [...x.children.slice(0, i), at, ...x.children.slice(i)] }));
  return path.slice(0, -1).reduce((d, x) => (x.main?.props ? swapNode(d, x.id, follow) : d), back);
}
/** A new instance of a component or of one of its variants, to put anywhere as any element is (Placing.make, insert). null: there is no such component, or `into` is inside it. */
export function instanceOf(doc: DesignDoc, main: string, into?: string): DNode | null {
  if (!indexOf(doc).looks.has(main) || (into && wouldLoop(doc, main, into))) return null;
  return new Keeper(doc, doc).fresh(main);
}
/** What a look's own frame is called: the component, and what sets this one apart from the first. */
function frameName(set: PartSet, is: Record<string, PartValue>, first = choicesOf(set, set.node)): string {
  return [set.name, ...set.props.filter((p) => p.kind === "choice" && is[p.id] !== first[p.id]).map((p) => is[p.id])].join(", ");
}
/** Another look of a component, beside it: a copy that goes by the first one's settings, for these choices. The one there is already, when there is one for them. */
export function addVariant(doc: DesignDoc, main: string, is: Record<string, PartValue>): { doc: DesignDoc; id: string | null } {
  const ix = indexOf(doc);
  const at = ix.looks.get(main);
  const f = at && frameOf(doc, main);
  if (!at || !f) return { doc, id: null };
  const set = componentOf(doc, at.node)!;
  const all: Record<string, PartValue> = { ...choicesOf(set, at.node), ...Object.fromEntries(Object.entries(is).map(([k, v]) => [k, typeof v === "string" ? choiceName(v) : v])) };
  for (const k of Object.keys(all)) if (!set.props.some((p) => p.kind === "choice" && p.id === k)) delete all[k];
  const had = set.looks.find((l) => same(choicesOf(set, l), all));
  if (had) return { doc, id: had.id };
  if (set.props.some((p) => p.kind === "choice" && !p.options?.includes(all[p.id] as string) && isFull(set, p.id))) return { doc, id: null };
  // A copy, each element of it with the part it is in the first one.
  const marked = (n: DNode, top: boolean): DNode => (n.tag === "#text" ? n : { ...n, part: partOf(n), children: n.instance && !top ? n.children : n.children.map((c) => marked(c, false)) });
  const { main: _, slot: _s, hidden: _h, ...copy } = marked(at.node, true);
  // New ids all through, which must not reach what the parts say.
  const parts = (n: DNode, from: DNode): DNode => ({ ...n, ...(from.part ? { part: from.part } : {}), children: n.children.map((c, i) => parts(c, from.children[i]!)) });
  const node = parts(freshIds(copy), copy);
  const { look, place } = apart(node.style);
  const first = set.node;
  const props = set.props.map((p) => (p.kind === "choice" && typeof all[p.id] === "string" && !p.options?.includes(all[p.id] as string) ? { ...p, options: [...(p.options ?? []), all[p.id] as string] } : p));
  const based = swapNode(doc, first.id, (n) => ({ ...n, main: cleanMain({ ...n.main, props, is: choicesOf(set, first) })! }));
  const alone = at.frame !== null;
  const spot = rightOf(doc, f, alone ? widthOf(f) : 360, f.h ?? 480);
  const made = addFrame(based, {
    name: frameName(set, all),
    w: alone ? f.w : null,
    h: alone ? f.h : null,
    root: { ...node, name: set.name, style: alone ? node.style : place.position ? { position: "relative", ...look } : look, main: { of: first.id, is: all } },
    ...spot,
  });
  return { doc: made.doc, id: made.frame.root.id };
}

const eachNode = (doc: DesignDoc, fn: (n: DNode) => DNode): DesignDoc => {
  const step = (n: DNode): DNode => {
    if (n.tag === "#text" || !info(n).marked) return n;
    const kids = n.children.map(step);
    return fn(kids.every((c, i) => c === n.children[i]) ? n : { ...n, children: kids });
  };
  const frames = doc.frames.map((f) => ((root) => (root === f.root ? f : { ...f, root }))(step(f.root)));
  return frames.every((f, i) => f === doc.frames[i]) ? doc : { ...doc, frames };
};
/** Whether a component's looks differ by a choice: it can't be taken away while they do. */
export function choiceInUse(doc: Pick<DesignDoc, "frames">, main: string, prop: string, option?: string): boolean {
  const at = indexOf(doc).looks.get(main)?.node;
  const set = at && componentOf(doc, at);
  if (!set) return false;
  const all = new Set(set.looks.map((l) => choicesOf(set, l)[prop]));
  return option === undefined ? all.size > 1 : all.has(option);
}
/** With a variant whose component is gone as a component of its own: its elements by their own names, in its instances too. */
function grounded(doc: DesignDoc, look: string): DesignDoc {
  const set = ((at) => at && componentOf(doc, at))(indexOf(doc).looks.get(look)?.node);
  if (!set?.node.main?.of) return doc;
  const { is } = set.node.main;
  return syncParts(doc, eachNode(doc, (n) => (n.id === set.node.id ? { ...n, main: { ...(set.props.length ? { props: [...set.props] } : {}), ...(set.props.length && is ? { is } : {}) } } : n)));
}
/**
 * A component's settings, as they should all be. An instance's value for one that is gone is a change of its own from then; a choice's option that was given
 * another name keeps its variant; and what a variant is the look for stays, whatever is said. What one is until an instance says otherwise
 * is what the component shows.
 */
export function setPartProps(was: DesignDoc, main: string, props: readonly PartProp[]): DesignDoc {
  const doc = props.length ? grounded(was, main) : was;
  const at = indexOf(doc).looks.get(main)?.node;
  const set = at && componentOf(doc, at);
  if (!set) return doc;
  const first = set.node;
  const old = new Map(set.props.map((p) => [p.id, p]));
  const list = [...props];
  for (const p of set.props) if (p.kind === "choice" && !list.some((q) => q.id === p.id && q.kind === "choice") && choiceInUse(doc, first.id, p.id)) list.push(p);
  const renamed = new Map<string, Map<PartValue, string>>();
  const next = (cleanMain({ props: list })?.props ?? []).map((p) => {
    const was = old.get(p.id);
    if (p.kind !== "choice" || was?.kind !== "choice") return p;
    const [a, b] = [was.options ?? [], p.options ?? []];
    const now = new Map<PartValue, string>();
    if (a.length === b.length) a.forEach((o, i) => !b.includes(o) && !a.includes(b[i]!) && now.set(o, b[i]!));
    renamed.set(p.id, now);
    const kept = a.filter((o) => !b.includes(o) && !now.has(o) && choiceInUse(doc, first.id, p.id, o));
    return kept.length ? { ...p, options: [...b, ...kept] } : p;
  });
  if (same(next, set.props)) return was;
  const ids = new Set(next.map((p) => p.id));
  const looks = new Set(set.looks.map((l) => l.id));
  const isOf = (l: DNode) => Object.fromEntries(Object.entries(choicesOf(set, l)).filter(([k]) => ids.has(k)).map(([k, v]) => [k, renamed.get(k)?.get(v) ?? v]));
  // What was said of what it is by default is made so in the component, which the setting then goes by.
  const said = next.filter((p) => p.on?.length && old.has(p.id) && old.get(p.id)!.value !== p.value);
  const toLook = (l: DNode): DNode => {
    let out = l;
    for (const p of said) {
      const target = partsIn(l);
      for (const part of p.on!) {
        const n = target.get(part);
        const from = set.node === l ? n : partsIn(first).get(part);
        if (!n || !from) continue;
        const [mine, theirs] = [n, from].map((x) => (p.kind === "text" ? textOf(x) : p.kind === "toggle" ? !x.hidden : x.instance?.main));
        if (mine !== theirs) continue;
        const put = (x: DNode): DNode => {
          if (p.kind === "text") return { ...x, children: retext(x, String(p.value)) };
          if (p.kind === "toggle") return p.value ? without(x, "hidden") : { ...x, hidden: true };
          return x.instance && typeof p.value === "string" && p.value ? { ...x, instance: { main: p.value } } : x;
        };
        out = mapNode(out, n.id, put);
      }
    }
    return out;
  };
  return eachNode(doc, (n) => {
    if (n.main && looks.has(n.id)) {
      const l = toLook(n);
      const is = isOf(set.looks.find((x) => x.id === n.id)!);
      return { ...l, main: n.id === first.id ? { ...(next.length ? { props: next } : {}), ...(Object.keys(is).length ? { is } : {}) } : { of: first.id, is } };
    }
    // What an instance's setting said stays said, as a change of its own when there is no such setting any more.
    if (n.instance && looks.has(n.instance.main)) {
      const rec = bySettings(n.instance, set.props, next);
      if (rec !== n.instance) return { ...n, instance: rec };
    }
    return n;
  });
}
/** Words in place of what an element has, in the piece of text there is. */
const retext = (n: DNode, text: string): DNode[] => (text ? [{ ...(n.children.find((c) => c.tag === "#text") ?? { id: designId("t"), tag: "#text", attrs: {}, style: {}, children: [] }), text }] : []);
/** One of an instance's own values; null: as the component has it. A choice makes it an instance of the variant that is the look for it, the nearest there is. */
export function setPartValue(doc: DesignDoc, instance: string, prop: string, value: PartValue | null): DesignDoc {
  const n = indexOf(doc).instances.get(instance);
  const set = n && componentOf(doc, n);
  const p = set?.props.find((x) => x.id === prop);
  if (!n || !set || !p) return doc;
  const put = (rec: DesignInstance) => (same(rec, n.instance) ? doc : swapNode(doc, n.id, (x) => ({ ...x, instance: rec })));
  if (p.kind === "choice") {
    const look = lookFor(doc, n, prop, value);
    return look ? put({ ...n.instance!, main: look.id }) : doc;
  }
  if (p.kind === "swap" && typeof value === "string" && value && !indexOf(doc).looks.has(value)) return doc;
  const { [prop]: _, ...values } = n.instance!.values ?? {};
  const base = settingsOf(doc, { ...n, instance: { ...n.instance!, values } }).find((s) => s.prop.id === prop)!.value;
  const key = says(p);
  const over = key && n.instance!.over ? Object.fromEntries(Object.entries(n.instance!.over).map(([part, o]) => [part, p.on?.includes(part) ? { ...o, [key]: undefined } : o])) : n.instance!.over;
  return put(record({ ...n.instance!, ...(over ? { over } : {}), values: value === null || value === base ? values : { ...values, [prop]: value } }));
}
/** The variant an instance would be of with a choice made; null when there is none for it. */
export function lookFor(doc: Pick<DesignDoc, "frames">, n: DNode, prop: string, value: PartValue | null): DNode | null {
  const set = componentOf(doc, n);
  const look = set?.looks.find((l) => l.id === (n.instance?.main ?? n.id));
  if (!set || !look) return null;
  const want: Record<string, PartValue> = { ...choicesOf(set, look), [prop]: value ?? choicesOf(set, set.node)[prop]! };
  const fit = (l: DNode) => ((is) => (is[prop] === want[prop] ? Object.keys(want).filter((k) => is[k] === want[k]).length : -1))(choicesOf(set, l));
  const best = set.looks.reduce((a, b) => (fit(b) > fit(a) ? b : a));
  return fit(best) < 0 ? null : best;
}
/**
 * An instance as its component is: all of it, or one element of it by its part. Where it is, whether it shows and which variant it is
 * stay. One inside another instance goes back to how that one's component has it.
 */
export function resetPart(doc: DesignDoc, instance: string, part?: string): DesignDoc {
  const top = indexOf(doc).instances.get(instance);
  if (!top) return doc;
  const back = (n: DNode, all: boolean): DNode => {
    const rec = n.instance!;
    const there = standsFor(doc, n)?.instance;
    const like = there?.main === rec.main ? there : undefined;
    if (all) return { ...n, instance: record({ ...like, main: rec.main }) };
    const { [part!]: _, ...over } = rec.over ?? {};
    const theirs = like?.over?.[part!];
    const twin = partsIn(n).get(part!);
    const [stands, home] = [standsFor(doc, n), indexOf(doc).looks.get(rec.main)?.node];
    const mine = new Set([part!, ...(stands && home && part === partOf(home) ? [stands.id] : twin ? [partsIn(stands ?? twin).get(part!)?.id ?? part!] : [])]);
    const filled = [...(rec.filled ?? []).filter((p) => !mine.has(p)), ...(like?.filled ?? []).filter((p) => mine.has(p))];
    const bound = componentOf(doc, n)?.props.filter((p) => p.on?.includes(part!)).map((p) => p.id) ?? [];
    const values = Object.fromEntries(Object.entries({ ...rec.values }).filter(([k]) => !bound.includes(k)).concat(Object.entries({ ...like?.values }).filter(([k]) => bound.includes(k))));
    const { [part!]: _k, ...kept } = rec.kept ?? {};
    return { ...n, instance: record({ main: rec.main, values, over: { ...over, ...(theirs ? { [part!]: theirs } : {}) }, filled, kept }) };
  };
  const deep = (n: DNode, first: boolean): DNode => {
    if (n.tag === "#text" || !info(n).uses.size) return n;
    const kids = part === undefined || first ? n.children.map((c) => (part === undefined ? deep(c, false) : c)) : n.children;
    const now = kids.every((c, i) => c === n.children[i]) ? n : { ...n, children: kids };
    return now.instance ? back(now, part === undefined) : now;
  };
  const next = deep(top, true);
  return same(next, top) ? doc : swapNode(doc, top.id, () => next);
}
/** An instance's elements as plain ones, looking as they do. One in an instance is let go of with those around it. */
export function detachPart(doc: DesignDoc, instance: string): DesignDoc {
  const path = pathOf(doc, instance);
  const at = path.at(-1);
  if (!at?.instance) return doc;
  let last = path.length - 1;
  // What was put in a slot of an instance is no part of it, and is let go of alone.
  while (path[last]!.part && path.slice(0, last).some((n) => n.instance)) last = path.slice(0, last).findLastIndex((n) => n.instance);
  const ids = new Set(path.slice(last).flatMap((n) => (n.instance ? [n.id] : [])));
  return eachNode(doc, (n) => (ids.has(n.id) ? plainOf(n) : n));
}
/** An instance without its component. The instances in it stay instances. */
function plainOf(n: DNode): DNode {
  const strip = (x: DNode): DNode => (x.tag === "#text" || !info(x).marked ? x : { ...without(x, "part"), children: x.instance ? x.children : x.children.map(strip) });
  return { ...without(n, "instance"), children: n.children.map(strip) };
}
/** A component, or one variant, deleted. Its instances stay as they look, each by itself; those of a variant are the component's again. */
export function removePart(doc: DesignDoc, main: string): DesignDoc {
  const at = indexOf(doc).looks.get(main)?.node;
  const set = at && componentOf(doc, at);
  if (!set) return doc;
  const all = set.node.id === at.id;
  const gone = new Set(all ? set.looks.map((l) => l.id) : [at.id]);
  const ix = indexOf(doc);
  const free = eachNode(doc, (n) => {
    if (!n.instance) return n;
    // An instance that was given it in place of another, by a setting, is asked no more.
    const values = n.instance.values && Object.fromEntries(Object.entries(n.instance.values).flatMap(([k, v]) => (typeof v === "string" && gone.has(v) ? (all ? [] : [[k, set.node.id]]) : [[k, v]])));
    const one = values && !same(values, n.instance.values) ? { ...n, instance: record({ ...n.instance, values }) } : n;
    if (!gone.has(n.instance.main)) return one;
    if (!all) return { ...one, instance: { ...one.instance!, main: set.node.id } };
    const source = ix.instances.has(n.id) ? insideOf(doc, n.id)?.source : null;
    // One inside another instance goes by what is there in that one's component, which lets go of it too; or it was put there instead of that.
    return !source ? plainOf(one) : source.instance && !gone.has(source.instance.main) ? without(plainOf(one), "part") : one;
  });
  const frames = free.frames.filter((f) => gone.has(f.root.id)).map((f) => f.id);
  const rest = frames.length ? remove(free, { frame: frames[0]!, nodes: [], ...(frames.length > 1 ? { frames } : {}) }) : free;
  const nodes = [...gone].filter((id) => rest.frames.some((f) => f.root.id !== id && pathTo(f.root, id).length));
  return nodes.length ? remove(rest, { frame: frameOf(rest, nodes[0]!)!.id, nodes }) : rest;
}
/** What is selected, deleted: a component or a variant among it as removePart does, so that its instances are never left without one. */
export function removeAll(doc: DesignDoc, sel: DesignSelection): DesignDoc {
  const roots = sel.nodes.length ? sel.nodes : framesOf(sel);
  const gone = roots.flatMap((id) => ((n) => (n && n.tag !== "#text" ? mainsIn(n) : []))(pathOf(doc, id).at(-1)));
  const rest = gone.reduce((d, id) => (indexOf(d).looks.has(id) ? removePart(d, id) : d), doc);
  const nodes = sel.nodes.filter((id) => pathOf(rest, id).length);
  const frames = framesOf(sel).filter((id) => rest.frames.some((f) => f.id === id));
  if (sel.nodes.length) return nodes.length ? remove(rest, { ...sel, nodes }) : rest;
  return frames.length ? remove(rest, { frame: frames[0]!, nodes: [], ...(frames.length > 1 ? { frames } : {}) }) : rest;
}
/** Marks a box of a component as a place for each instance's own things, or (null) takes that off. */
export function markSlot(doc: DesignDoc, id: string, name: string | null): DesignDoc {
  const path = pathOf(doc, id);
  const n = path.at(-1);
  const called = name?.trim().slice(0, 80);
  if (!n || n.tag === "#text" || n.main || !path.some((x) => x.main) || path.some((x) => x.instance) || (n.slot ?? "") === (called ?? "")) return doc;
  return swapNode(doc, n.id, (x) => (called ? { ...x, slot: called } : without(x, "slot")));
}

// ── Settings of a component, made from what is in it ──

/**
 * A design with no component inside itself, whatever was put in what: two windows may each have put one of two in the other, and what
 * came of both is let go of there, as it looks.
 */
export function unlooped(doc: DesignDoc): DesignDoc {
  let out = doc;
  for (let i = 0; i < 50 && loopIn(out); i++) {
    const ix = indexOf(out);
    const uses = [...ix.instances.values()].find((n) => {
      const home = lookOf(out, n.id);
      const look = ix.looks.get(n.instance!.main)?.node;
      const first = home && firstOf(ix, home).id;
      return look && first && (firstOf(ix, look).id === first || componentsIn(out).find((c) => c.node === firstOf(ix, look))!.looks.some((l) => reaches(ix, l, first)));
    });
    if (!uses) break;
    out = syncParts(out, detachPart(out, uses.id));
  }
  return out;
}
/** The component or variant an element is of: itself, or the one it is in. null inside an instance, whose elements are its component's. */
export function lookOf(doc: Pick<DesignDoc, "frames">, id: string): DNode | null {
  const path = pathOf(doc, id);
  if (path.slice(0, -1).some((n) => n.instance)) return null;
  return path.findLast((n) => n.main) ?? null;
}
/** The settings that act on an element of a component. */
export function settingsOn(doc: Pick<DesignDoc, "frames">, id: string): PartProp[] {
  const look = lookOf(doc, id);
  const n = pathOf(doc, id).at(-1);
  const set = look && componentOf(doc, look);
  return (n && set?.props.filter((p) => p.on?.includes(partOf(n)))) || [];
}
/** What of an element can be a setting: its words, when they are all there is in it; whether it shows; which component an instance is of. */
export function canBeSetting(doc: Pick<DesignDoc, "frames">, id: string): Exclude<PartProp["kind"], "choice">[] {
  const look = lookOf(doc, id);
  const n = pathOf(doc, id).at(-1);
  if (!look || !n || n.tag === "#text") return [];
  return [...(n.children.length && allText(n) ? (["text"] as const) : []), ...(n !== look ? (["toggle"] as const) : []), ...(n !== look && n.instance ? (["swap"] as const) : [])];
}
const freeName = (props: readonly PartProp[], name: string): string => {
  let out = name;
  for (let i = 2; props.some((p) => p.name === out); i++) out = `${name} ${i}`;
  return out;
};
/** Makes something of an element a setting of its component, for each instance to have its own way, or no longer one. */
export function setSetting(was: DesignDoc, id: string, kind: Exclude<PartProp["kind"], "choice">, on: boolean): DesignDoc {
  const doc = on ? grounded(was, lookOf(was, id)?.id ?? "") : was;
  const look = lookOf(doc, id);
  const n = pathOf(doc, id).at(-1);
  const set = look && componentOf(doc, look);
  if (!set || !n || !canBeSetting(doc, id).includes(kind)) return was;
  const part = partOf(n);
  const is = (p: PartProp) => p.kind === kind && !!p.on?.includes(part);
  if (set.props.some(is) === on) return was;
  if (!on) return setPartProps(doc, set.node.id, set.props.filter((p) => !is(p)));
  const name = freeName(set.props, (kind === "text" ? (n.name ?? "Text") : layerName(n)).slice(0, 60));
  const value = kind === "text" ? textOf(n) : kind === "toggle" ? !n.hidden : n.instance!.main;
  return setPartProps(doc, set.node.id, [...set.props, { id: designId("p"), name, kind, value, on: [part] }]);
}
/** What a component or a variant is the look for: one of its choices. A name no look has yet is a new one, and one that no look has any more goes. The same design when there is a look for it already. */
/** A choice's name as it is saved. */
const choiceName = (s: string): string => s.replace(/\s+/g, " ").trim().slice(0, 80).trim();
/** Whether a choice has as many to choose from as one can have. `but`: a look whose own is given up. */
const isFull = (set: PartSet, prop: string, but?: DNode): boolean => new Set(set.looks.filter((l) => l !== but).map((l) => choicesOf(set, l)[prop])).size >= MAX_OPTIONS;
export function setLook(doc: DesignDoc, look: string, prop: string, value: string): DesignDoc {
  const at = indexOf(doc).looks.get(look)?.node;
  const set = at && componentOf(doc, at);
  const p = set?.props.find((x) => x.id === prop && x.kind === "choice");
  const said = choiceName(value);
  if (!set || !p || !said || (!p.options?.includes(said) && isFull(set, prop, at))) return doc;
  const is = new Map(set.looks.map((l) => [l.id, l === at ? { ...choicesOf(set, l), [prop]: said } : choicesOf(set, l)]));
  if (set.looks.some((l) => l !== at && same(is.get(l.id), is.get(at.id)))) return doc;
  const used = new Set([...is.values()].map((x) => x[prop]));
  const options = [...new Set([...(p.options ?? []), said])].filter((o) => used.has(o));
  const props = set.props.map((x) => (x === p ? { ...x, options, value: is.get(set.node.id)![prop]! } : x));
  const next = eachNode(doc, (n) => (!is.has(n.id) ? n : { ...n, main: n.id === set.node.id ? { props, is: is.get(n.id)! } : { of: set.node.id, is: is.get(n.id)! } }));
  // Their frames go by it too, but for one that was given a name.
  const called = new Map(set.looks.filter((l) => l !== set.node).map((l) => [l.id, [frameName(set, choicesOf(set, l)), frameName(set, is.get(l.id)!, is.get(set.node.id))]]));
  return { ...next, frames: next.frames.map((f) => (called.get(f.root.id)?.[0] === f.name ? { ...f, name: called.get(f.root.id)![1]! } : f)) };
}
/** A choice a component didn't have, which all its looks are the first of. */
export function addChoice(doc: DesignDoc, main: string, name = "Variant"): DesignDoc {
  const at = indexOf(doc).looks.get(main)?.node;
  const set = at && componentOf(doc, at);
  if (!set) return doc;
  const p: PartProp = { id: designId("p"), name: freeName(set.props, name), kind: "choice", value: "Default", options: ["Default"] };
  return setPartProps(doc, set.node.id, [...set.props, p]);
}
/** One more variant, like the look it is made from, with a name of its own for the first choice there is. id: null when there are as many as there can be. */
export function anotherLook(doc: DesignDoc, look: string): { doc: DesignDoc; id: string | null } {
  const at = indexOf(doc).looks.get(look)?.node;
  if (!at) return { doc, id: null };
  const set0 = componentOf(doc, at)!;
  const ready = set0.props.some((p) => p.kind === "choice") ? doc : addChoice(doc, set0.node.id);
  const p = componentOf(ready, indexOf(ready).looks.get(look)!.node)!.props.find((x) => x.kind === "choice")!;
  let i = 2;
  while (p.options!.includes(`${p.name} ${i}`)) i++;
  return addVariant(ready, look, { [p.id]: `${p.name} ${i}` });
}
