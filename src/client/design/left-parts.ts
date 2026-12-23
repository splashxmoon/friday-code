/**
 * What the layers, the Components tab, the inspector and the keys all do with components: the rules are design-parts.ts, and here is
 * what is said, and what is selected after.
 */
import type { DesignDoc, DesignSelection, DNode } from "../../design-model.js";
import { framesOf, layerName, MAX_OPTIONS, partOf } from "../../design-model.js";
import { frameOf, group, nodeIn } from "../../design-ops.js";
import { anotherLook, changedIn, componentOf, detachPart, insideOf, instancesOf, makePart, partKind, removePart, resetPart } from "../../design-parts.js";
import type { Confirmation } from "../ui.js";
import { runCommand } from "./commands.js";
import type { DesignEditor } from "./types.js";

/** Selected in the design: an element, or the frame it is the whole of. */
export function selOf(doc: Pick<DesignDoc, "frames">, id: string): DesignSelection {
  const frame = frameOf(doc, id);
  return { frame: frame?.id ?? null, nodes: !frame || frame.root.id === id || frame.id === id ? [] : [id] };
}
/** The elements picked, a frame being its root. Words by themselves aren't one. */
export function pickedIn(doc: Pick<DesignDoc, "frames">, sel: DesignSelection): DNode[] {
  const ids = sel.nodes.length ? sel.nodes : framesOf(sel);
  return ids.map((id) => nodeIn(doc, id)).filter((n): n is DNode => !!n && n.tag !== "#text");
}
/** Whether what is picked can be made a component as it is. */
export function canMake(doc: Pick<DesignDoc, "frames">, sel: DesignSelection): boolean {
  const all = pickedIn(doc, sel);
  return all.length > 0 && all.every((n) => !partKind(n) && !insideOf(doc, n.id));
}
/** One component of all that is picked; of several frames, one each. */
export function makeOf(ed: DesignEditor): void {
  const { doc, sel } = ed;
  const all = pickedIn(doc, sel);
  if (!all.length) return ed.say("Select what to make a component of.");
  if (all.length === 1 && (all[0]!.main || partKind(all[0]!) === "variant")) return ed.say(`${layerName(all[0]!)} is a component already.`);
  if (!canMake(doc, sel)) return ed.say(all.some((n) => partKind(n) || insideOf(doc, n.id)) ? "It is part of an instance. Change its component, or detach it first." : "That can’t be a component.");
  if (all.length === 1) return ed.makePart(all[0]!.id);
  if (!sel.nodes.length) {
    const next = all.reduce((d, n) => makePart(d, n.id).doc, doc);
    return ed.edit("making components", () => next);
  }
  const held = group(doc, sel.nodes);
  const made = held.id ? makePart(held.doc, held.id) : { doc, id: null };
  if (made.id) ed.edit("making a component", () => made.doc, { select: selOf(made.doc, made.id) });
}

/** What there is to put back of what is picked: a whole instance, or an element of one. */
export function resetsOf(doc: Pick<DesignDoc, "frames">, sel: DesignSelection): { instance: string; part?: string }[] {
  return pickedIn(doc, sel).flatMap((n) => {
    if (n.instance) return componentOf(doc, n) && ownIn(doc, n) ? [{ instance: n.id }] : [];
    const at = n.part ? insideOf(doc, n.id) : null;
    return at?.source && at.instance.instance && componentOf(doc, at.instance) && ownPart(doc, at.instance, partOf(n)) ? [{ instance: at.instance.id, part: partOf(n) }] : [];
  });
}
/** Anything of its own, in it or in an instance in it. */
function ownIn(doc: Pick<DesignDoc, "frames">, n: DNode): boolean {
  if (n.instance && (changedIn(doc, n).length > 0 || (Object.keys(n.instance.values ?? {}).length > 0 && !n.part))) return true;
  return n.children.some((c) => c.tag !== "#text" && ownIn(doc, c));
}
function ownPart(doc: Pick<DesignDoc, "frames">, n: DNode, part: string): boolean {
  const bound = componentOf(doc, n)?.props.filter((p) => p.on?.includes(part)).map((p) => p.id) ?? [];
  return changedIn(doc, n).some((c) => c.part === part) || bound.some((id) => n.instance!.values?.[id] !== undefined);
}
export function resetOf(ed: DesignEditor): void {
  const all = resetsOf(ed.doc, ed.sel);
  if (all.length === 1) return ed.resetPart(all[0]!.instance, all[0]!.part);
  if (all.length) ed.edit("putting them back as their component is", (d) => all.reduce((x, r) => resetPart(x, r.instance, r.part), d));
}
export const instancesPicked = (doc: Pick<DesignDoc, "frames">, sel: DesignSelection): DNode[] => pickedIn(doc, sel).filter((n) => n.instance);
export function detachOf(ed: DesignEditor): void {
  const all = instancesPicked(ed.doc, ed.sel);
  if (all.length === 1) return ed.detachPart(all[0]!.id);
  if (all.length) ed.edit("detaching them from their component", (d) => all.reduce((x, n) => detachPart(x, n.id), d));
}
/** What an instance, or an element of one, is made from: where a change to it is a change to all. */
export function sourceOf(doc: Pick<DesignDoc, "frames">, sel: DesignSelection): DNode | null {
  const [n, more] = pickedIn(doc, sel);
  if (!n || more) return null;
  if (n.instance) return nodeIn(doc, n.instance.main);
  if (n.main?.of) return nodeIn(doc, n.main.of);
  const at = n.part ? insideOf(doc, n.id) : null;
  // One in an instance of another component inside this one stands in that component.
  return at?.source ? nodeIn(doc, at.source.id) : null;
}
/** Selects something and brings it into view. */
export function goTo(ed: DesignEditor, id: string): void {
  ed.select(selOf(ed.doc, id));
  // The board hears of the selection first.
  setTimeout(() => runCommand("fitSelection"), 60);
}
export function goToSource(ed: DesignEditor): void {
  const n = sourceOf(ed.doc, ed.sel);
  if (n) goTo(ed, n.id);
}

/** One more variant of a component, like the look it is made from, and selected. */
export function addLook(ed: DesignEditor, look: string): void {
  const made = anotherLook(ed.doc, look);
  if (made.id) return ed.edit("adding a variant", () => made.doc, { select: selOf(made.doc, made.id) });
  ed.say(`There are ${MAX_OPTIONS} to choose from, which is as many as there can be. Delete one, or add a second choice.`, { tone: "bad" });
}

export const howMany = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
/** Deleting a component: asked first when there are instances of it, which are let go of and stay as they look. */
export function deletePart(ed: () => DesignEditor, id: string, ask: (c: Confirmation) => void): void {
  const { doc } = ed();
  const n = nodeIn(doc, id);
  if (!n?.main) return;
  const set = componentOf(doc, n)!;
  const variant = set.node.id !== id;
  const all = instancesOf(doc, id).filter((x) => !variant || x.instance!.main === id);
  const go = () => ed().edit(variant ? "deleting a variant" : "deleting a component", (d) => removePart(d, id));
  if (!all.length) return go();
  const one = all.length === 1;
  ask({
    title: variant ? "Delete this variant?" : `Delete “${set.name}”?`,
    body: variant ? `${howMany(all.length, "instance")} of it ${one ? "goes" : "go"} back to the first one.` : `There ${one ? "is" : "are"} ${howMany(all.length, "instance")} of it. ${one ? "It keeps the look it has" : "They keep the look they have"}.`,
    action: "Delete",
    onConfirm: go,
  });
}
