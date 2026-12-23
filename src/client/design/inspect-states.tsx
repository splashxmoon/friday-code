/**
 * The States tab: how the thing rests, and what changes under the pointer, as it is pressed, when it has the focus and when it can't
 * be used. Picking one shows it on the board and turns the Design tab to it.
 */
import { memo, useMemo } from "react";
import { RotateCcwIcon, XIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { ToggleGroup, type ToggleGroupItem } from "@/components/affect/toggle-group";
import { Tooltip } from "@/components/affect/tooltip";
import type { DNode, StateName } from "../../design-model.js";
import { cssList } from "../../design-stack.js";
import { Swatch } from "./inspect-color.js";
import { STATE_LABEL, useBook, useDesk, type Target } from "./inspect-desk.js";
import { Section } from "./inspect-fields.js";
import { saysMotion } from "./inspect-motion.js";
import { changesOf, FILTERS, fontLabel, longhands, nameOf, num, readColor, readFilter, readVar, sameShadow, SHADOWS, showColor, showLen, splitTop, statesFor, tokenLabel, weightOf, type Styles, type TokenBook } from "./inspect-values.js";

const WHEN: Record<StateName, string> = { hover: "Under the pointer", pressed: "While pressed", focus: "With the focus", disabled: "When disabled" };
const motionOf = (n: DNode, s: StateName): string | undefined =>
  s === "hover" ? saysMotion(n.motion, "hover") : s === "pressed" ? saysMotion(n.motion, "press") : undefined;
function summary(nodes: readonly DNode[], s: StateName): string {
  const said = new Set<string>();
  for (const n of nodes) {
    for (const c of changesOf(n.states?.[s])) said.add(c);
    const m = motionOf(n, s);
    if (m) said.add(m);
  }
  const all = [...said];
  return all.length > 3 ? `${all.slice(0, 3).join(", ")} and ${all.length - 3} more` : all.join(", ") || "Same as rest";
}
/** One changed value, as a person reads it. */
function sayValue(prop: string, v: string, book: TokenBook): { text: string; paint?: string | null } {
  if (/color$|^fill$|^stroke$/.test(prop) && (readColor(v, book) || /^currentcolor$/i.test(v))) {
    const c = showColor(v, book);
    return { text: c.text, paint: c.paint };
  }
  if (prop === "font-family") return { text: fontLabel(v, book) };
  if (prop === "font-weight") return { text: weightOf(v) };
  if (prop === "opacity") return { text: v.endsWith("%") ? v : `${Math.round(parseFloat(v) * 100)}%` };
  const list = /^(box-shadow|text-shadow|background-image)$/.test(prop) ? cssList(v) : /filter$/.test(prop) ? splitTop(v, " ") : [];
  if (list.length > 1) return { text: `${list.length} ${/shadow/.test(prop) ? "shadows" : /filter/.test(prop) ? "filters" : "fills"}` };
  if (prop === "background-image") return { text: v === "none" ? "None" : /gradient\(/i.test(v) ? "Gradient" : "Picture" };
  if (/filter$/.test(prop) && v !== "none") {
    const f = readFilter(v, book);
    const of = f && FILTERS.find((x) => x.fn === f.fn)!;
    return { text: f && of ? `${of.label} ${num(f.n, 1)}${of.unit}` : /^drop-shadow/i.test(v) ? "Drop shadow" : "Its own" };
  }
  if (prop === "box-shadow") return { text: v === "none" ? "None" : (SHADOWS.find((s) => sameShadow(s.css, v))?.label ?? (readVar(v) ? tokenLabel(readVar(v)!.name) : "Its own")) };
  return { text: showLen(v, book) };
}

export const StatesPanel = memo(
  function StatesPanel({ target, state, toDesign }: { target: Target; state: StateName | null; toDesign: () => void }) {
    const desk = useDesk();
    const book = useBook();
    const { nodes } = target;
    const states = statesFor(nodes);
    const items: ToggleGroupItem<StateName | "rest">[] = (["rest", ...states] as const).map((s) => ({
      value: s,
      ariaLabel: s === "rest" ? "Rest, how it looks on its own" : `${STATE_LABEL[s]}, ${summary(nodes, s)}`,
      label: (
        <span className="dz-state">
          <span>{s === "rest" ? "Rest" : STATE_LABEL[s]}</span>
          <span>{s === "rest" ? "" : summary(nodes, s)}</span>
        </span>
      ),
    }));
    const changed = useMemo(() => (state ? rowsOf(nodes, state) : []), [nodes, state]);
    const clear = (props: readonly string[], label: string) => desk.change(label, Object.fromEntries(props.map((p) => [p, null])));
    return (
      <>
        <div className="dz-states">
          <ToggleGroup
            type="single"
            aria-label="States"
            items={items}
            value={state ?? "rest"}
            // Pressed again, the picked one stays picked: there is always a state.
            onChange={(v) => v && desk.ed().setState(v === "rest" ? null : v)}
          />
        </div>
        {state && (
          <Section
            title={WHEN[state]}
            add={
              changed.length > 0 && (
                <Tooltip content="Same as rest again">
                  <IconButton size="sm" title="" label={`Reset ${STATE_LABEL[state].toLowerCase()}`} icon={<RotateCcwIcon size={15} strokeWidth={1.6} />} onClick={() => clear(changed.flatMap((c) => c.props), "Reset")} />
                </Tooltip>
              )
            }
          >
            {changed.length > 0 && (
              <ul className="dz-changes">
                {changed.map((c) => {
                  const v = c.mixed ? { text: "Mixed" } : sayValue(c.props[0]!, c.css, book);
                  return (
                    <li key={c.name}>
                      <span>{c.name}</span>
                      <span>
                        {v.paint !== undefined && <Swatch paint={v.paint} />}
                        <span>{v.text}</span>
                      </span>
                      <IconButton
                        size="sm"
                        title=""
                        label={`Take back ${c.name.toLowerCase()}`}
                        icon={<XIcon size={14} strokeWidth={1.6} />}
                        onClick={(e) => {
                          // The row goes with its button: the focus stays in the list.
                          const next = e.currentTarget.closest("li")?.nextElementSibling ?? e.currentTarget.closest("li")?.previousElementSibling;
                          next?.querySelector("button")?.focus();
                          clear(c.props, c.name);
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            <Button size="md" variant="secondary" onClick={toDesign}>
              {changed.length ? "Change it in Design" : "Give it a look in Design"}
            </Button>
          </Section>
        )}
      </>
    );
  },
  (a, b) => a.state === b.state && a.toDesign === b.toDesign && a.target.nodes.length === b.target.nodes.length && a.target.nodes.every((n, i) => n === b.target.nodes[i]),
);

/** What a state changes, sides and corners that say the same as one row. */
function rowsOf(nodes: readonly DNode[], state: StateName): { name: string; props: string[]; css: string; mixed: boolean }[] {
  const out = new Map<string, { name: string; props: string[]; css: string; mixed: boolean }>();
  const seen = new Map<string, number>();
  for (const n of nodes) {
    const st: Styles = longhands(n.states?.[state] ?? {});
    for (const [p, css] of Object.entries(st)) {
      const name = nameOf(p);
      const row = out.get(name);
      seen.set(p, (seen.get(p) ?? 0) + 1);
      if (!row) out.set(name, { name, props: [p], css, mixed: false });
      else {
        if (!row.props.includes(p)) row.props.push(p);
        if (row.css !== css) row.mixed = true;
      }
    }
  }
  // Something only some of them change is not the same for all.
  for (const row of out.values()) if (row.props.some((p) => seen.get(p) !== nodes.length)) row.mixed = nodes.length > 1 || row.mixed;
  return [...out.values()];
}
