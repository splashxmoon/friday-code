/**
 * A component in the inspector, first in the Design tab. An instance: its settings, which variant it is, its slots, and the way back to
 * its component. A component or a variant: the settings themselves, and the variants. Something in a component: what of it is a setting.
 */
import { memo, useState, type ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon, CopyPlusIcon, EllipsisIcon, LocateIcon, MinusIcon, PencilIcon, RotateCcwIcon, Trash2Icon, UnlinkIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import type { SelectOption } from "@/components/affect/select";
import { Switch } from "@/components/affect/switch";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignDoc, DNode, PartProp, PartValue } from "../../design-model.js";
import { layerName, partOf, textOf, VOID } from "../../design-model.js";
import { nodeIn, setFlags, setText } from "../../design-ops.js";
import {
  addChoice, canBeSetting, changedIn, choiceInUse, componentOf, componentsIn, detachPart, insideOf, lookOf, markSlot, resetPart, setLook, setPartProps, setPartValue, setSetting, settingsOf, settingsOn, slotsOf, wouldLoop,
  type PartSet, type PartSetting,
} from "../../design-parts.js";
import { ConfirmDialog, type Confirmation } from "../ui.js";
import type { Target } from "./inspect-desk.js";
import { AddMenu, Entry, FieldMenu, Pick, Row, Section } from "./inspect-fields.js";
import { NameField } from "./Layers.js";
import { addLook, deletePart, goTo, goToSource, howMany, resetOf, resetsOf, selOf } from "./left-parts.js";
import type { DesignEditor } from "./types.js";
import "./left.css";

export const PROPS_ON: boolean = true;

const icon = { size: 16, strokeWidth: 1.5 } as const;
type Of = { ed: DesignEditor };

/** First in the Design tab, with a component or an instance selected, or something in one. */
export function PropsSection({ ed, target }: { ed: DesignEditor; target: Target }) {
  const { doc } = ed;
  const nodes = target.nodes.map((n) => nodeIn(doc, n.id)).filter((n): n is DNode => !!n);
  if (!nodes.length) return null;
  const [n, more] = nodes;
  const one = n && !more ? n : null;
  const inside = one && insideOf(doc, one.id);
  const look = one && !inside && !one.main ? lookOf(doc, one.id) : null;
  const home = look && look !== one ? componentOf(doc, look) : null;
  // An instance in a component is both: one of its own component, and part of the one it is in.
  if (nodes.every((x) => x.instance)) {
    return (
      <>
        <InstanceSection ed={ed} nodes={nodes} />
        {home && <PartSection key={one!.id} ed={ed} n={one!} set={home} />}
      </>
    );
  }
  if (!one) return null;
  const set = one.main && componentOf(doc, one);
  if (set) return <ComponentSection key={one.id} ed={ed} look={one} set={set} />;
  if (inside) return inside.source ? <InsideSection ed={ed} instance={inside.instance} /> : null;
  return home ? <PartSection key={one.id} ed={ed} n={one} set={home} /> : null;
}

function More({ label, items, small }: { label: string; items: () => DropdownMenuItem[]; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      className={small ? "dz-set__more" : undefined}
      align="end"
      width={212}
      aria-label={label}
      open={open}
      onOpenChange={setOpen}
      items={open ? items() : []}
      trigger={({ triggerProps }) => (
        <Tooltip content={label} disabled={open || small}>
          <IconButton size="sm" title="" label={label} icon={<EllipsisIcon size={small ? 14 : 16} strokeWidth={1.6} />} {...triggerProps} />
        </Tooltip>
      )}
    />
  );
}
const Heads = ({ children }: { children: ReactNode }) => <span className="dz-set__heads">{children}</span>;
/** A control with something small after it. */
const Set = ({ children, end }: { children: ReactNode; end?: ReactNode }) => (
  <div className="dz-set">
    {children}
    {end}
  </div>
);

// ── What a setting is changed with ──

function Control({ doc, prop, value, mixed, not, save }: { doc: DesignDoc; prop: PartProp; value: PartValue; mixed?: boolean; not?: string; save: (v: PartValue) => void }) {
  if (prop.kind === "toggle") {
    return (
      <span className="dz-set__switch">
        <Switch size="sm" aria-label={prop.name} checked={!mixed && value === true} onChange={(e) => save(e.target.checked)} />
        {mixed && <span className="dz-lab">Mixed</span>}
      </span>
    );
  }
  if (prop.kind === "text") return <Entry label={prop.name} text={String(value)} mixed={mixed} read={(t) => t} save={save} />;
  const options: SelectOption[] =
    prop.kind === "choice"
      ? (prop.options ?? []).map((o) => ({ value: o, label: o }))
      : componentsIn(doc).filter((c) => c.node.id === value || !not || !wouldLoop(doc, c.node.id, not)).map((c) => ({ value: c.node.id, label: c.name }));
  return <Pick label={prop.name} value={String(value)} mixed={mixed} options={options} pick={save} />;
}

// ── An instance ──

function InstanceSection({ ed, nodes }: Of & { nodes: DNode[] }) {
  const { doc } = ed;
  const sets = nodes.map((n) => componentOf(doc, n));
  const set = sets.every((s) => s && s.node.id === sets[0]?.node.id) ? sets[0]! : null;
  const one = nodes.length === 1 ? nodes[0]! : null;
  const detach = () => (one ? ed.detachPart(one.id) : ed.edit("detaching them from their component", (d) => nodes.reduce((x, n) => detachPart(x, n.id), d)));
  if (!set) {
    return (
      <Section title={one ? "Its component isn’t here" : "Instances"}>
        <Row wide>
          <Button size="sm" variant="secondary" className="dz-wide" onClick={detach}>Detach</Button>
        </Row>
      </Section>
    );
  }
  const all = nodes.map((n) => settingsOf(doc, n));
  const change = (prop: string, value: PartValue | null) => (one ? ed.setPartValue(one.id, prop, value) : ed.edit("a setting", (d) => nodes.reduce((x, n) => setPartValue(x, n.id, prop, value), d)));
  const slots = one ? slotsOf(doc, one) : [];
  const reset = resetsOf(doc, ed.sel).length > 0;
  const menu = (): DropdownMenuItem[] => {
    const parts = one ? changedIn(doc, one) : [];
    return [
      ...(one ? [{ label: "Go to its component", icon: <LocateIcon {...icon} />, onSelect: () => goToSource(ed) }] : []),
      ...(one && parts.length > 1
        ? [{ label: "Reset one thing", icon: <RotateCcwIcon {...icon} />, submenu: parts.map((p) => ({ label: p.node === one ? set.name : layerName(p.node), onSelect: () => ed.resetPart(one.id, p.part) })) }]
        : []),
      { label: "Reset all", icon: <RotateCcwIcon {...icon} />, disabled: !reset, onSelect: () => resetOf(ed) },
      { label: "Detach", icon: <UnlinkIcon {...icon} />, onSelect: detach },
    ];
  };
  return (
    <Section title={set.name} add={<Heads><More label="More for its component" items={menu} /></Heads>}>
      {set.props.length + slots.length > 0 && (
        <>
          {set.props.map((prop, i) => {
            const mine = all.map((s) => s[i]).filter((s): s is PartSetting => !!s);
            if (!mine.length) return null;
            const mixed = mine.some((s) => s.value !== mine[0]!.value);
            return (
              <Row key={prop.id} label={prop.name}>
                <Set end={mine.some((s) => s.own) && <Back name={prop.name} onClick={() => change(prop.id, null)} />}>
                  <Control doc={doc} prop={prop} value={mine[0]!.value} mixed={mixed} not={one ? lookOf(doc, one.id)?.id : undefined} save={(v) => change(prop.id, v)} />
                </Set>
              </Row>
            );
          })}
          {slots.map((s) => {
            const has = s.node.children.filter((c) => c.tag !== "#text" || c.text?.trim()).length;
            return (
              <Row key={s.part} label={s.name}>
                <Set end={s.filled && <Back name={s.name} onClick={() => ed.resetPart(one!.id, s.part)} />}>
                  <Button size="sm" variant="secondary" className="dz-wide" aria-label={`Select what is in ${s.name}`} onClick={() => ed.select(selOf(doc, s.node.id))}>{has ? howMany(has, "layer") : "Empty"}</Button>
                </Set>
              </Row>
            );
          })}
        </>
      )}
    </Section>
  );
}
const Back = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <Tooltip content="Reset">
    <IconButton size="sm" title="" label={`Reset ${name}`} icon={<RotateCcwIcon size={14} strokeWidth={1.75} />} onClick={onClick} />
  </Tooltip>
);

/** An element of an instance. */
function InsideSection({ ed, instance }: Of & { instance: DNode }) {
  const set = componentOf(ed.doc, instance);
  if (!set) return null;
  const items = (): DropdownMenuItem[] => [
    { label: "Go to it in the component", icon: <LocateIcon {...icon} />, onSelect: () => goToSource(ed) },
    { label: "Reset", icon: <RotateCcwIcon {...icon} />, disabled: !resetsOf(ed.doc, ed.sel).length, onSelect: () => resetOf(ed) },
    { label: `Select the ${set.name}`, icon: <ArrowUpIcon {...icon} />, onSelect: () => ed.select(selOf(ed.doc, instance.id)) },
  ];
  return <Section title={`In ${set.name}`} add={<Heads><More label="More for its component" items={items} /></Heads>} />;
}

// ── A component ──

const lookName = (doc: DesignDoc, look: DNode) => settingsOf(doc, look).filter((s) => s.prop.kind === "choice").map((s) => s.value).join(", ");

function ComponentSection({ ed, look, set }: Of & { look: DNode; set: PartSet }) {
  const { doc } = ed;
  const [naming, setNaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const first = set.node === look;
  const words = settingsOn(doc, look.id).some((p) => p.kind === "text");
  const variant = () => addLook(ed, look.id);
  const adds = (): DropdownMenuItem[] => [
    { label: "Variant", onSelect: variant },
    { label: "Choice", onSelect: () => ed.edit("adding a setting", (d) => addChoice(d, set.node.id, "Choice")) },
    ...(canBeSetting(doc, look.id).includes("text") ? [{ label: "Text", type: "checkbox" as const, checked: words, onSelect: () => ed.edit("a component's settings", (d) => setSetting(d, look.id, "text", !words)) }] : []),
  ];
  const more = (): DropdownMenuItem[] => [
    ...(first ? [] : [{ label: "Go to its component", icon: <LocateIcon {...icon} />, onSelect: () => goToSource(ed) }]),
    { label: "Add a variant", icon: <CopyPlusIcon {...icon} />, onSelect: variant },
    { label: first ? "Delete the component" : "Delete the variant", icon: <Trash2Icon {...icon} />, danger: true, divider: true, onSelect: () => deletePart(() => ed, look.id, setConfirm) },
  ];
  const put = (props: readonly PartProp[]) => ed.setPartProps(set.node.id, [...props]);
  const menu = (p: PartProp, i: number) => (): DropdownMenuItem[] => {
    const to = (by: number) => {
      const next = [...set.props];
      next.splice(i + by, 0, ...next.splice(i, 1));
      put(next);
    };
    return [
      { label: "Rename", icon: <PencilIcon {...icon} />, onSelect: () => setNaming(p.id) },
      { label: "Move up", icon: <ArrowUpIcon {...icon} />, disabled: !i, onSelect: () => to(-1) },
      { label: "Move down", icon: <ArrowDownIcon {...icon} />, disabled: i === set.props.length - 1, onSelect: () => to(1) },
      // While its variants differ by it, it is what tells them apart.
      { label: "Delete", icon: <Trash2Icon {...icon} />, danger: true, divider: true, disabled: p.kind === "choice" && choiceInUse(doc, set.node.id, p.id), onSelect: () => put(set.props.filter((x) => x !== p)) },
    ];
  };
  const change = (p: PartProp, v: PartValue) => {
    if (first) return put(set.props.map((x) => (x.id === p.id ? { ...x, value: v } : x)));
    const at = nodesOn(look, p);
    ed.edit("a component's settings", (d) => at.reduce((x, n) => (p.kind === "text" ? setText(x, n.id, String(v)) : p.kind === "toggle" ? setFlags(x, [n.id], { hidden: !v }) : setSwap(x, n.id, String(v))), d));
  };
  return (
    <Section title={set.name} add={<Heads><AddMenu label="Add to the component" items={adds} /><More label="More for the component" items={more} /></Heads>}>
      {set.props.length > 0 && (
        <>
          {settingsOf(doc, look).map(({ prop, value }, i) => {
            const lost = prop.kind !== "choice" && !nodesOn(look, prop).length;
            if (naming === prop.id) {
              const name = (to: string | null) => {
                setNaming(null);
                const said = to?.trim();
                if (said && said !== prop.name) put(set.props.map((x) => (x.id === prop.id ? { ...x, name: said } : x)));
              };
              return <Row key={prop.id} wide><NameField from={prop.name} onDone={name} /></Row>;
            }
            return (
              <Row key={prop.id} label={prop.name}>
                <Set end={<More small label={`More for ${prop.name}`} items={menu(prop, i)} />}>
                  {prop.kind === "choice" ? (
                    <ChoiceName ed={ed} look={look} prop={prop} value={String(value)} />
                  ) : lost ? (
                    <span className="dz-set__none">Not used</span>
                  ) : (
                    <Control doc={doc} prop={prop} value={value} not={look.id} save={(v) => change(prop, v)} />
                  )}
                </Set>
              </Row>
            );
          })}
          {set.looks.length > 1 && (
            <ul className="dz-looks" aria-label="Variants">
              {set.looks.map((l) => (
                <li key={l.id}>
                  <Button size="sm" variant="ghost" className="dz-wide" aria-current={l === look || undefined} onClick={() => goTo(ed, l.id)}>{lookName(doc, l) || layerName(l)}</Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </Section>
  );
}
/** What a component's look is the one for: typed, or one of those there are. */
const ChoiceName = memo(function ChoiceName({ ed, look, prop, value }: Of & { look: DNode; prop: PartProp; value: string }) {
  const save = (v: string) => ed.edit("naming a variant", (d) => setLook(d, look.id, prop.id, v));
  const free = (v: string) => v === value || setLook(ed.doc, look.id, prop.id, v) !== ed.doc;
  const others = (prop.options ?? []).filter((o) => o !== value && free(o));
  return (
    <Entry
      label={prop.name}
      text={value}
      read={(t) => (t.trim() && free(t.trim()) ? t.trim() : null)}
      save={save}
      wrong="There is a variant for that already, so it was put back"
      suffix={others.length ? <FieldMenu label={`Choose ${prop.name}`} items={() => others.map((o) => ({ label: o, onSelect: () => save(o) }))} /> : undefined}
    />
  );
});
function nodesOn(look: DNode, p: PartProp): DNode[] {
  const out: DNode[] = [];
  const step = (n: DNode, top: boolean) => {
    if (n.tag === "#text") return;
    if (p.on?.includes(partOf(n)) && (p.kind !== "text" || n.children.every((c) => c.tag === "#text"))) out.push(n);
    if (top || !n.instance) for (const c of n.children) step(c, false);
  };
  step(look, true);
  return out;
}
/** Another component in place of the one an instance is of. */
function setSwap(doc: DesignDoc, id: string, main: string): DesignDoc {
  const n = nodeIn(doc, id);
  if (!n?.instance || n.instance.main === main) return doc;
  const put = (x: DNode): DNode => (x === n ? { ...x, instance: { main } } : x.children.length ? { ...x, children: x.children.map(put) } : x);
  return { ...doc, frames: doc.frames.map((f) => ({ ...f, root: put(f.root) })) };
}

// ── Something in a component ──

const KIND = { text: "Text", toggle: "Shown", swap: "Swap" } as const;
function PartSection({ ed, n, set }: Of & { n: DNode; set: PartSet }) {
  const { doc } = ed;
  const mine = settingsOn(doc, n.id);
  const can = canBeSetting(doc, n.id);
  const holds = !n.instance && !VOID.has(n.tag) && n.tag !== "svg" && !(n.children.length && textOf(n).trim() && n.children.every((c) => c.tag === "#text"));
  const has = (kind: string) => mine.some((p) => p.kind === kind);
  const items = (): DropdownMenuItem[] => [
    ...can.map((kind) => ({ label: { text: "Its text", toggle: "Whether it shows", swap: "Which component" }[kind], type: "checkbox" as const, checked: has(kind), onSelect: () => ed.edit("a component's settings", (d) => setSetting(d, n.id, kind, !has(kind))) })),
    ...(holds ? [{ label: "A slot", type: "checkbox" as const, checked: !!n.slot, divider: can.length > 0, onSelect: () => ed.edit("a slot", (d) => markSlot(d, n.id, n.slot ? null : (n.name ?? "Content"))) }] : []),
  ];
  const off = (name: string, onClick: () => void) => (
    <Tooltip content="Take away">
      <IconButton size="sm" title="" label={`Take away ${name}`} icon={<MinusIcon size={14} strokeWidth={1.75} />} onClick={onClick} />
    </Tooltip>
  );
  return (
    <Section title={`In ${set.name}`} add={<Heads><AddMenu label="Let each instance change" items={items} /></Heads>}>
      {(mine.length > 0 || n.slot) && (
        <>
          {mine.map((p) => (
            <Row key={p.id} label={KIND[p.kind as keyof typeof KIND]}>
              <Set end={off(p.name, () => ed.edit("a component's settings", (d) => setPartProps(d, set.node.id, set.props.filter((x) => x.id !== p.id))))}>
                <Entry label={`${KIND[p.kind as keyof typeof KIND]} setting`} text={p.name} read={(t) => t.trim() || null} save={(name) => ed.setPartProps(set.node.id, set.props.map((x) => (x.id === p.id ? { ...x, name } : x)))} />
              </Set>
            </Row>
          ))}
          {n.slot && (
            <Row label="Slot">
              <Set end={off(n.slot, () => ed.edit("a slot", (d) => markSlot(d, n.id, null)))}>
                <Entry label="Slot name" text={n.slot} read={(t) => t.trim() || null} save={(name) => ed.edit("a slot", (d) => markSlot(d, n.id, name))} />
              </Set>
            </Row>
          )}
        </>
      )}
    </Section>
  );
}
