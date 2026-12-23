import test from "node:test";
import assert from "node:assert/strict";
import { cleanFrames, findNode, NOTHING, partOf, pathTo, textOf, walk, type DesignDoc, type DNode } from "../src/design-model.js";
import { atomsOf, duplicate, group, insert, lift, mergeDocs, move, nodeCount, nodeIn, remove, setAttr, setFlags, setFrame, setStyle, setText, shift, styleValue, ungroup } from "../src/design-ops.js";
import { anotherLook, canBeSetting, componentOf, componentsIn, detachPart, insideOf, instanceOf, loopIn, makePart, markSlot, removeAll, removePart, resetPart, setLook, setPartValue, setSetting, settingsOf, syncParts, unlooped } from "../src/design-parts.js";
import { NO_HISTORY, record, same, stepBack, stepOn } from "../src/client/design/use-design.js";
import { clipOf, holdsThings, pasteIn, readClip } from "../src/client/design/board-put.js";

/**
 * Edits at random, by the thousand, to designs with components in components: a reviewer's way of finding what nobody thought of. The
 * same seeds each time, so what fails here fails again. After each edit, what has to hold whatever was done:
 * nothing an instance has of its own is lost, a change to a component is in all its instances, no id is there twice, no component is in
 * itself, drawing it again changes nothing, saving and opening it changes nothing, and undo gives back exactly what was there.
 *
 * RUNS=5000 SEED=0 node scripts/test.mjs test/design-parts-random.test.ts   for longer than the suite has time for.
 */
const RUNS = Number(process.env.RUNS ?? 700);
const SEED = Number(process.env.SEED ?? 0);
const STEPS = 60;

let seed = 1;
const rnd = (max: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % max;
let n = 0;
const words = (t: string): DNode => ({ id: `t${++n}x`.padEnd(5, "x"), tag: "#text", text: t, attrs: {}, style: {}, children: [] });
const el = (id: string, style: Record<string, string>, ...children: (DNode | string)[]): DNode => ({ id, tag: "div", attrs: {}, style, children: children.map((c) => (typeof c === "string" ? words(c) : c)) });
const start = (): DesignDoc => ({
  id: "dtest", name: "T", rev: 1, by: "Ann", createdAt: 1, updatedAt: 1, tokens: [], notes: [], uses: [],
  frames: [
    el("root1", {}, el("plan1", { color: "grey" }, "P")),
    el("root2", {}, el("btnxx", { padding: "8px 12px", background: "red", color: "white" }, el("icoxx", { height: "8px" }), el("labxx", {}, "Save"))),
    el("root3", { padding: "4px" }, el("titlx", {}, "Card"), el("bodyx", { display: "flex" }, el("phxxx", {}, "ph"))),
  ].map((root, i) => ({ id: `f${i}fr`, name: `Frame ${i + 1}`, x: i * 500, y: 0, w: 360, h: null, root })),
});

interface Row { n: DNode; path: DNode[]; frame: string }
const rowsOf = (doc: DesignDoc): Row[] => {
  const out: Row[] = [];
  for (const f of doc.frames) {
    const go = (x: DNode, path: DNode[]) => {
      if (x.tag === "#text") return;
      const here = [...path, x];
      out.push({ n: x, path: here, frame: f.id });
      x.children.forEach((c) => go(c, here));
    };
    go(f.root, []);
  }
  return out;
};
const pathOf = (doc: DesignDoc, id: string) => doc.frames.map((f) => pathTo(f.root, id)).find((p) => p.length) ?? [];
const inInstance = (r: Row) => r.path.slice(0, -1).some((x) => x.instance);
const inMain = (r: Row) => !inInstance(r) && r.path.some((x) => x.main);
/** The elements that stand for something in an instance's own component, those of an instance in it left out. */
function directs(top: DNode): DNode[] {
  const out: DNode[] = [];
  const go = (x: DNode, first: boolean) => {
    if (x.tag === "#text") return;
    if (!first) out.push(x);
    if (first || !x.instance) x.children.forEach((c) => go(c, false));
  };
  go(top, true);
  return out;
}
/** How it is drawn, and nothing of what Friday keeps about it. */
const look = (x: DNode): unknown => (x.tag === "#text" ? x.text : { t: x.tag, s: x.style, st: x.states, a: x.attrs, h: !!x.hidden, c: x.children.map(look) });
const drawn = (x: DNode) => JSON.stringify(look(x));
const unnamed = (x: unknown) => JSON.stringify(x, (k, v: unknown) => (k === "name" ? undefined : v));
const reopened = (doc: DesignDoc): DesignDoc => ({ ...doc, frames: cleanFrames(JSON.parse(JSON.stringify(doc.frames))) });
/** Where two differ first, for the message. */
function diff(a: unknown, b: unknown, at = ""): string {
  if (same(a, b)) return "";
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return `${at}: ${JSON.stringify(a)?.slice(0, 160)} | ${JSON.stringify(b)?.slice(0, 160)}`;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`);
    if (d) return d;
  }
  return `${at} order`;
}
const read = (x: DNode, what: string): string | null =>
  what === "text" ? textOf(x) : what === "hidden" ? String(!!x.hidden) : what.startsWith("@") ? (x.attrs[what.slice(1)] ?? null) : what.startsWith("hover:") ? styleValue(x.states?.hover ?? {}, what.slice(6)) : styleValue(x.style, what);
/** Something changed in an instance: which element, by the parts on the way to it, and what it was made. */
interface Own { top: string; chain: string[]; what: string; value: string; /** The element it was last seen on: what it goes by changes. */ on: string }
function chainOf(path: DNode[]): Pick<Own, "top" | "chain"> | null {
  const first = path.findIndex((x) => x.instance);
  if (first < 0 || path.slice(first + 1).some((x) => !x.part)) return null;
  return { top: path[first]!.id, chain: path.slice(first + 1).flatMap((x, i, l) => (x.instance || i === l.length - 1 ? [x.part!] : [])) };
}
/** undefined: the instance is gone, or is one no more. null: it has no such element now. */
function ownAt(doc: DesignDoc, o: Pick<Own, "top" | "chain">): DNode | null | undefined {
  let at = nodeIn(doc, o.top);
  if (!at?.instance) return undefined;
  for (const part of o.chain) {
    const next: DNode | undefined = directs(at).find((x) => x.part === part);
    if (!next) return null;
    at = next;
  }
  return at;
}

const fails = new Map<string, { n: number; first: string }>();
const fail = (kind: string, why: string) => void (fails.get(kind) ? fails.get(kind)!.n++ : fails.set(kind, { n: 1, first: why }));

/** What holds of any design at any time. */
function sound(doc: DesignDoc, why: () => string): DesignDoc {
  const ids = new Set<string>();
  for (const f of doc.frames) walk(f.root, (x) => (ids.has(x.id) ? fail("an id is there twice", `${why()} ${x.id}`) : void ids.add(x.id)));
  const loop = loopIn(doc);
  if (loop) fail("a component is in itself", `${why()} ${loop}`);
  const again = syncParts({ ...doc, frames: [...doc.frames] }, doc);
  if (again !== doc) fail("not settled", why() + diff(doc.frames, again.frames));
  const anew = syncParts({ ...doc, frames: [] }, doc);
  // Whether an instance's own is locked or saved as a file isn't its component's to say.
  if (anew !== doc && unnamed(anew.frames) !== unnamed(doc.frames)) ((d) => /locked|exports/.test(d) || fail("drawn from nothing it is another", why() + d))(diff(doc.frames, anew.frames));
  const open = reopened(doc);
  if (!same(open.frames, doc.frames)) fail("saved and opened it is another", why() + diff(doc.frames, open.frames));
  return open;
}

interface Edit {
  to: DesignDoc;
  /** What happened, for the message. */
  op: string;
  /** Changes to a component: which, on what part of it, and what it is there now. */
  main?: { look: string; part: string; what: string; value: string };
  own?: Own[];
  /** What was said in this instance is as it is now said, or back to its component's. */
  forget?: (o: Own, at: DNode | null | undefined) => boolean;
  /** Nothing looks otherwise by it. */
  looks?: boolean;
  /** What went, which is why the frames it was in look otherwise. */
  gone?: readonly DNode[];
  inside?: boolean;
  /** Words given to an instance by a setting. */
  gave?: string;
  /** Only in another place, or in another component: whatever an instance showed of its own it shows still. */
  shows?: boolean;
  after?: (next: DesignDoc) => void;
}

/** One edit at random. null: it comes to nothing. `v` is a value nothing has yet. */
async function edit(doc: DesignDoc, v: string, step: number, past: readonly DesignDoc[], quiet = false): Promise<Edit | null> {
  const rows = rowsOf(doc);
  const small = rows.length < 220;
  const pick = (ok: (r: Row) => boolean = () => true) => ((l) => (l.length ? l[rnd(l.length)]! : null))(rows.filter(ok));
  const looks = componentsIn(doc).flatMap((c) => c.looks);
  const main = looks.length ? looks[rnd(looks.length)]! : null;
  const isRoot = (id: string) => doc.frames.some((f) => f.root.id === id);
  // Mostly something in an instance or in a component.
  const want = rnd(3);
  const x = (want === 0 ? pick(inInstance) : want === 1 ? pick(inMain) : null) ?? pick()!;
  const instance = inInstance(x) || !!x.n.instance;
  const component = inMain(x) ? x.path.findLast((p) => p.main)! : null;
  const has = (top: DNode, at: DNode | null | undefined) => !!at && !!findNode(top, at.id);
  const said = (what: string, value: string | null): Own[] => ((c) => (c && value !== null && (c.chain.length || what !== "hidden") ? [{ ...c, what, value, on: x.n.id }] : []))(instance ? chainOf(x.path) : null);
  const onMain = (what: string, value: string | null) => (component && !x.n.instance && value !== null ? { main: { look: component.id, part: partOf(x.n), what, value } } : {});
  const plain = x.n.children.every((c) => c.tag === "#text");
  const nothing = null;
  const ops: [string, number, () => Edit | null | Promise<Edit | null>][] = [
    ["style", 6, () => {
      const [prop, value] = ([["color", v], ["padding", `${rnd(900)}.${step}px`], ["padding-left", `${rnd(900)}.${step}px`], ["border", `1px solid ${v}`], ["border-color", v], ["background", v], ["background-color", v], ["font-size", `${rnd(900)}.${step}px`], ["border-top-width", `${rnd(900)}.${step}px`]] as const)[rnd(9)]!;
      const state = rnd(4) ? null : ("hover" as const);
      const to = setStyle(doc, [x.n.id], { [prop]: value }, state);
      const now = nodeIn(to, x.n.id)!;
      const all = atomsOf(prop).map((a) => (state ? `hover:${a}` : a));
      const one = all[rnd(all.length)]!;
      return { to, op: `${prop}: ${value}${state ? " hover" : ""}`, own: all.flatMap((a) => said(a, read(now, a))), ...onMain(one, read(now, one)) };
    }],
    ["text", 4, () => (plain ? { to: setText(doc, x.n.id, v), op: "text", own: said("text", v), ...onMain("text", v) } : nothing)],
    ["attr", 1, () => ({ to: setAttr(doc, x.n.id, "title", v), op: "attr", own: said("@title", v), ...onMain("@title", v) })],
    ["hide", 2, () => ({ to: setFlags(doc, [x.n.id], { hidden: !x.n.hidden }), op: "hide", own: said("hidden", String(!x.n.hidden)) })],
    ["add", 3, () => {
      if (!small || x.n.children.some((c) => c.tag === "#text")) return nothing;
      const id = `q${v.replace(/\W/g, "")}`;
      return { to: insert(doc, x.n.id, [el(id, { color: v }, v)], rnd(3)), op: "add", after: (d) => void (nodeIn(d, id) || fail("put in and gone at once", id)) };
    }],
    ["take", 2, () => (isRoot(x.n.id) ? nothing : { to: rnd(2) ? removeAll(doc, { frame: x.frame, nodes: [x.n.id] }) : remove(doc, { frame: x.frame, nodes: [x.n.id] }), op: "take", forget: (_, at) => has(x.n, at) })],
    ["move", 3, () => {
      const y = component && rnd(2) ? pick((r) => r.path.includes(component) && !inInstance(r)) : pick();
      if (!y || isRoot(x.n.id) || y.n.children.some((c) => c.tag === "#text")) return nothing;
      const within = !!component && !x.n.main && y.path.findLast((p) => p.main) === component && y.path.every((p) => !p.instance || p === y.n);
      return { to: move(doc, [x.n.id], y.n.id, rnd(3)), op: `move into ${y.n.id}`, forget: (_, at) => !component && has(x.n, at), ...(within ? { shows: true } : {}) };
    }],
    ["shift", 1, () => ({ to: shift(doc, [x.n.id], rnd(2) ? 1 : -1), op: "shift", shows: !!component })],
    ["group", 1, () => (isRoot(x.n.id) || x.n.main ? nothing : { to: group(doc, [x.n.id]).doc, op: "group", forget: (_, at) => instance && has(x.n, at), shows: !!component })],
    ["ungroup", 1, () => (x.n.main || x.n.instance ? nothing : { to: ungroup(doc, x.n.id).doc, op: "ungroup", forget: (_, at) => instance && has(x.n, at) })],
    ["make", 2, () => ({ to: makePart(doc, x.n.id).doc, op: component ? "make in a component" : "make", looks: true, shows: true })],
    ["place", 5, () => {
      if (!main || !small || x.n.children.some((c) => c.tag === "#text")) return nothing;
      const one = instanceOf(doc, main.id, x.n.id);
      if (!one) return nothing;
      return { to: insert(doc, x.n.id, [one], rnd(3)), op: `place ${main.id}`, after: (d) => void ((got) => got?.instance && !instance && drawn(got) !== drawn(one) && fail("one just placed looks otherwise", diff(look(one), look(got))))(nodeIn(d, one.id)) };
    }],
    ["variant", 1, () => {
      if (!main || !small) return nothing;
      const r = anotherLook(doc, main.id);
      return { to: r.doc, op: "variant", looks: true, shows: true, after: (d) => void (([a, b]) => a && b && !same((look(a) as { c: unknown }).c, (look(b) as { c: unknown }).c) && fail("a new variant isn't like what it was made from", diff(look(b), look(a))))([nodeIn(d, r.id!), nodeIn(d, main.id)]) };
    }],
    ["setting", 2, () => {
      const kinds = canBeSetting(doc, x.n.id);
      const kind = kinds[rnd(kinds.length || 1)];
      return kind ? { to: setSetting(doc, x.n.id, kind, rnd(4) > 0), op: `setting ${kind}`, looks: true, shows: true } : nothing;
    }],
    ["value", 3, () => {
      const y = pick((r) => !!r.n.instance && settingsOf(doc, r.n).length > 0);
      if (!y) return nothing;
      const all = settingsOf(doc, y.n);
      const { prop, value } = all[rnd(all.length)]!;
      const to = prop.kind === "text" ? v : prop.kind === "toggle" ? !value : prop.kind === "choice" ? prop.options![rnd(prop.options!.length)]! : looks[rnd(looks.length)]!.id;
      return { to: setPartValue(doc, y.n.id, prop.id, rnd(5) ? to : null), op: `value ${prop.kind} ${String(to)} on ${y.n.id}`, ...(prop.kind === "text" ? { gave: v } : {}), forget: (_, at) => prop.kind !== "choice" && (!at || has(y.n, at)) };
    }],
    ["reset", 1, () => {
      const y = pick((r) => !!r.n.instance);
      if (!y) return nothing;
      const part = rnd(2) ? Object.keys(y.n.instance!.over ?? {})[0] : undefined;
      return { to: resetPart(doc, y.n.id, part), op: `reset ${y.n.id} ${part ?? "all"}`, forget: (o, at) => !at || has(y.n, at) || JSON.stringify(y.n.instance).includes(o.value) };
    }],
    ["detach", 1, () => {
      const y = pick((r) => !!r.n.instance);
      return y && { to: detachPart(doc, y.n.id), op: `detach ${y.n.id}`, looks: true, shows: true };
    }],
    ["delete", 1, () => {
      if (!main || rnd(2)) return nothing;
      const whole = !main.main!.of;
      return { to: removePart(doc, main.id), op: `delete ${main.id}${whole ? "" : " (variant)"}`, ...(whole ? { looks: true, shows: true, gone: componentOf(doc, main)!.looks } : {}) };
    }],
    ["slot", 2, () => ({ to: markSlot(doc, x.n.id, rnd(3) ? "Slot" : null), op: "slot", looks: true, shows: true })],
    ["duplicate", 1, () => {
      if (!small) return nothing;
      const r = duplicate(doc, { frame: x.frame, nodes: isRoot(x.n.id) ? [] : [x.n.id] });
      return {
        to: r.doc, op: "duplicate",
        after: (d) => {
          const [was, got] = [nodeIn(d, x.n.id), nodeIn(d, r.sel.nodes[0] ?? r.doc.frames.find((f) => f.id === r.sel.frame)!.root.id)];
          if (was && got && !inInstance(x) && !x.n.main && drawn(was) !== drawn(got)) fail("a duplicate looks otherwise", diff(look(was), look(got)));
        },
      };
    }],
    ["paste", 2, async () => {
      if (!small || quiet) return nothing;
      const clip = clipOf(doc, { frame: x.frame, nodes: isRoot(x.n.id) ? [] : [x.n.id] }, {});
      const got = await readClip(clip!.html, {}, async () => "");
      const y = pick((r) => !r.path.some((p) => p.instance || p.main) && holdsThings(r.n));
      const made = pasteIn(doc, got, y ? ({ frame: y.frame, parent: y.n.id, index: 0, free: null } as never) : null, { x: 0, y: 0 });
      return made && {
        to: made.doc, op: "paste",
        after: (d) => {
          const now = nodeIn(d, made.sel.nodes[0] ?? d.frames.find((f) => f.id === made.sel.frame)!.root.id);
          if (now && x.n.style.position !== "absolute" && drawn(now) !== drawn(x.n)) fail("a pasted copy looks otherwise", diff(look(x.n), look(now)));
        },
      };
    }],
    ["version", 1, () => {
      if (!past.length || rnd(2)) return nothing;
      const old = past[rnd(past.length)]!;
      return { to: old, op: "version", forget: () => true, after: (d) => void (same(d.frames, old.frames) || fail("a version gone back to is another", diff(old.frames, d.frames))) };
    }],
    ["name a variant", 1, () => {
      const p = main && componentOf(doc, main)!.props.find((q) => q.kind === "choice");
      return p ? { to: setLook(doc, main.id, p.id, `L${rnd(5)}`), op: "name a variant", looks: true, shows: true } : nothing;
    }],
    ["frame", 1, () => ({ to: setFrame(doc, doc.frames[rnd(doc.frames.length)]!.id, rnd(2) ? { w: 100 + rnd(300) } : { name: v }), op: "frame" })],
    ["lift", 1, () => (small ? { to: lift(doc, x.n.id).doc, op: "lift" } : nothing)],
  ];
  let w = rnd(ops.reduce((a, o) => a + o[1], 0));
  const [, , go] = ops.find((o) => (w -= o[1]) < 0)!;
  const e = await go();
  return e && e.to !== doc && e.to.frames.length ? { ...e, op: `${e.op} on ${x.n.id}`, inside: instance } : null;
}

test("whatever is done to components and instances, nothing of either is lost", async (t) => {
  const from = performance.now();
  let edits = 0;
  for (let run = SEED; run < SEED + RUNS; run++) {
    seed = run * 7919 + 1;
    let doc = start();
    let hist = NO_HISTORY;
    const past = [doc];
    let own: Own[] = [];
    /** Every value given to something in an instance. */
    const given = new Set<string>();
    const log: string[] = [];
    for (let i = 0; i < STEPS; i++) {
      const e = await edit(doc, `v${run}s${i}`, i, past);
      if (!e) continue;
      const why = () => `run ${run} step ${i}: ${e.op}, after ${log.slice(-4).join("; ")} :: `;
      const at = performance.now();
      let next: DesignDoc;
      try {
        next = syncParts(doc, e.to);
      } catch (err) {
        fail(`threw: ${String(err)}`, why());
        continue;
      }
      if (performance.now() - at > 500) fail("slow", why());
      // The page refuses both.
      if (loopIn(next) || nodeCount(next) > 3000) continue;
      edits++;
      const open = sound(next, why);
      if (e.looks) for (const { root } of doc.frames) ((now) => now && !now.instance === !root.instance && drawn(now) !== drawn(root) && !e.gone?.some((x) => findNode(root, x.id)) && fail("what changes no look changed one", why() + diff(look(root), look(now))))(nodeIn(next, root.id));
      const mark = (x: { top: string; chain: string[]; what: string }) => JSON.stringify([x.top, x.chain, x.what]);
      const over = new Set((e.own ?? []).map(mark));
      const had = own.filter((o) => !over.has(mark(o)) && !e.own?.some((x) => x.on === o.on && x.what === o.what) && !e.forget?.(o, ownAt(doc, o)));
      for (const o of e.own ?? []) given.add(o.value);
      if (e.gave) given.add(e.gave);
      // In an instance, whether or not something else is around it that has no part.
      if (e.inside) given.add(`v${run}s${i}`);
      own = [...had, ...(e.own ?? [])].filter((o) => {
        const now = ownAt(next, o);
        // As its component has it is nothing of its own.
        if (now && e.own?.includes(o) && ((s) => s && read(s, o.what) === o.value)(insideOf(next, now.id)?.source)) return false;
        // It has no such element for now, which it still remembers; or it is no instance any more.
        if (!now) return now === null;
        const got = read(now, o.what);
        o.on = now.id;
        // One that holds an instance as well says that one's words too.
        if (got === o.value || (o.what === "text" && got?.includes(o.value))) return true;
        // Two of one part, while there is no component to say which is which.
        if (!nodeIn(next, nodeIn(next, o.top)!.instance!.main)) return false;
        fail(`an instance's own ${o.what === "text" ? "words" : o.what === "hidden" ? "showing" : o.what[0] === "@" ? "attribute" : "style"} lost`, `${why()}${o.top} ${o.chain.join(">")} ${o.what} was ${o.value}, is ${got}`);
        return false;
      });
      // Wherever what an instance changed is by now, it shows it.
      if (e.shows)
        for (const r of rowsOf(doc)) {
          if (!r.n.instance || inInstance(r) || r.path.some((p) => p.main)) continue;
          const now = nodeIn(next, r.n.id);
          if (!now) continue;
          // Or it waits, for its component to have it in a place that is not this one's own again.
          const [was, is] = [drawn(r.n), drawn(now) + JSON.stringify(now.instance?.kept)];
          for (const [value] of was.matchAll(/v\d+s\d+/g)) if (given.has(value) && !new RegExp(`${value}(?!\\d)`).test(is)) { fail("what an instance showed of its own it shows no more", `${why()}${r.n.id} ${value}`); break; }
        }
      if (e.main) {
        const m = e.main;
        for (const f of next.frames) walk(f.root, (x) => {
          if (x.instance?.main !== m.look) return;
          const theirs = nodeIn(next, m.look)!;
          const there = m.part === partOf(theirs) ? x : directs(x).find((d) => d.part === m.part);
          // What was put in a place of an instance is all its own.
          if (!there || (m.what === "text" && x.instance.filled?.length)) return;
          const got = read(there, m.what);
          if (got === m.value || given.has(String(got)) || (m.what === "text" && [...given].some((g) => got?.includes(g)))) return;
          if (got && (JSON.stringify(x.instance.over) ?? "").includes(got)) return;
          fail("a change to a component isn't in an instance", `${why()}${there.id} ${m.what} is ${got}, not ${m.value}`);
        });
      }
      e.after?.(next);
      hist = record(hist, { label: "x", at: i * 5000, before: doc, after: next, selBefore: NOTHING, selAfter: NOTHING });
      log.push(e.op);
      doc = next;
      past.push(doc);
      if (rnd(6) === 0) {
        let [h, d] = [hist, doc];
        const steps = 1 + rnd(4);
        let c = 0;
        for (; c < steps; c++) {
          const r = stepBack(h, d);
          if (!r) break;
          const there = syncParts(d, r.doc, true);
          if (!same(there.frames, h.past.at(-1)!.before.frames)) fail("undo isn't what was there", why() + diff(h.past.at(-1)!.before.frames, there.frames));
          [h, d] = [r.h, there];
        }
        for (; c > 0; c--) ((r) => ([h, d] = [r.h, syncParts(d, r.doc, true)]))(stepOn(h, d)!);
        if (!same(d.frames, doc.frames)) fail("redo isn't what was there", why() + diff(doc.frames, d.frames));
      }
      if (rnd(8) === 0) doc = open;
    }
  }
  t.diagnostic(`${RUNS} designs, ${edits} edits, ${Math.round(performance.now() - from)} ms`);
  assert.equal(fails.size, 0, [...fails].map(([k, f]) => `${f.n} × ${k}\n   ${f.first.slice(0, 900)}`).join("\n"));
});

test("two windows at work on components and their instances: what either did is in both, or both are kept", async (t) => {
  let [joined, beside, edits] = [0, 0, 0];
  for (let run = SEED; run < SEED + Math.ceil(RUNS / 3); run++) {
    seed = run * 104729 + 7;
    let doc = start();
    doc = syncParts(doc, makePart(doc, "btnxx").doc);
    for (const into of ["root1", "root3"]) doc = syncParts(doc, insert(doc, into, [instanceOf(doc, "btnxx", into)!]));
    const own = async (d: DesignDoc, i: number): Promise<{ doc: DesignDoc; e: Edit | null }> => {
      const e = await edit(d, `v${run}s${i}`, i, [], true);
      return e ? { doc: syncParts(d, e.to), e } : { doc: d, e };
    };
    for (let i = 0; i < 6; i++) doc = (await own(doc, i)).doc;
    if (loopIn(doc)) continue;
    for (let i = 10; i < 30; i += 2) {
      const [a, b] = [await own(doc, i), await own(doc, i + 1)];
      if (!a.e || !b.e || loopIn(a.doc) || loopIn(b.doc) || nodeCount(a.doc) + nodeCount(b.doc) > 3000) continue;
      edits++;
      const merged = mergeDocs(doc, a.doc, b.doc);
      const next = unlooped(syncParts(a.doc, merged));
      const why = () => `run ${run} step ${i}: ${a.e!.op} | ${b.e!.op} :: `;
      sound(next, why);
      if (merged.frames.some((f) => / \(other copy\)$/.test(f.name))) beside++;
      else joined++;
      // Every value either of them put somewhere is somewhere.
      const text = JSON.stringify(next.frames);
      for (const [side, other, k] of [[a, b, i], [b, a, i + 1]] as const) {
        const v = `v${run}s${k}`;
        if (!JSON.stringify(side.doc.frames).includes(v) || text.includes(v)) continue;
        // Unless the other took away what it was on.
        if (/^(take|delete|reset|text|version|value|move|detach|lift|ungroup)/.test(other.e!.op)) continue;
        fail("what one window did is gone", why() + v);
      }
      doc = loopIn(next) ? doc : reopened(next);
    }
  }
  t.diagnostic(`${edits} pairs, ${joined} made one, ${beside} kept side by side`);
  assert.equal(fails.size, 0, [...fails].map(([k, f]) => `${f.n} × ${k}\n   ${f.first.slice(0, 900)}`).join("\n"));
});
