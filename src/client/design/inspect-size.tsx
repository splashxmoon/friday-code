/**
 * How big it is, in the right panel: width and height, each saying whether it is a size of its own, as big as what is in it, or all
 * the room there is; the two held together in one shape; and the least and the most they may come to.
 */
import { memo, useCallback, useId, useMemo, useRef } from "react";
import { LockIcon, UnlockIcon } from "lucide-react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import type { DNode, StateName } from "../../design-model.js";
import { AUTO, mark, NOT_MEASURED, ONE, sameVals, SIZE_KINDS, some, Tool, without } from "./inspect-bits.js";
import { readRatio, sizedBy, writeRatio, type SizeKind } from "./inspect-box.js";
import { inUnit, NO_VAL, numberOf, parentFlow, styleIn, useBook, useDesk, useScrub, valOf, type Desk, type Look, type Target, type Val } from "./inspect-desk.js";
import { eachSize } from "./inspect-each.js";
import { Entry, FieldMenu, LengthField, Pair, Row, tokenItems, writeStep } from "./inspect-fields.js";
import { INSET, longhands, parseLen, readEntry, readSize, shared, showLen, sizeChange, stepOf, type Axis, type Flow, type Patch, type Styles } from "./inspect-values.js";

const WORD: Record<SizeKind, string> = { fixed: "Fixed", hug: "Hug", fill: "Fill" };
export const LIMITS = ["min-width", "min-height", "max-width", "max-height"] as const;
type Limit = (typeof LIMITS)[number];

/** How one element is sized where it stands, said or not. */
export function sizeKindOf(target: Target, n: DNode, axis: Axis, desk: Desk, state: StateName | null): SizeKind {
  const s = styleIn(n, state);
  const css = desk.css(n.id) ?? {};
  const flow = parentFlow(target, n.id, desk.css);
  const up = target.parents.get(n.id);
  const cross = flow === "grid" && axis === "width" ? "justify" : "align";
  const edges = axis === "width" ? [INSET[3]!, INSET[1]!] : [INSET[0]!, INSET[2]!];
  const own = s[`${cross}-self`];
  return sizedBy(readSize(s, axis, flow), axis, {
    flow,
    position: s.position ?? css.position ?? "",
    display: s.display ?? css.display ?? "",
    align: own && own !== "auto" ? own : up ? (longhands(up.style)[`${cross}-items`] ?? "") : "",
    picture: /^(img|video|canvas|svg|input|select|textarea|button)$/.test(n.tag),
    stretched: edges.every((k) => s[k] && s[k] !== "auto"),
  });
}
/** How they are sized, and what that came to. */
function sizesOf(target: Target, look: Look, desk: Desk, axis: Axis): { kind: SizeKind | null; came: string } {
  const val = valOf(look, `size-${axis}`);
  const came = target.nodes.map((n) => desk.css(n.id)?.[axis] ?? "");
  const one = shared(target.nodes.map((n) => sizeKindOf(target, n, axis, desk, desk.ed().state)));
  // A size of its own is shown as it was written; any other as the board drew it.
  return { kind: one.value ?? null, came: one.value === "fixed" && !val.mixed ? val.css : shared(came).mixed ? "" : (came[0] ?? "") };
}
/** What comes with a new width or height when the two are held in one shape. */
export function heldTo(s: Styles, axis: Axis, flow: Flow, to: string): Patch {
  const ratio = readRatio(s["aspect-ratio"] ?? "");
  const l = parseLen(to);
  if (!ratio || l?.unit !== "px") return {};
  const other: Axis = axis === "width" ? "height" : "width";
  const own = parseLen(readSize(s, other, flow) ?? "");
  // A height that says nothing follows by itself; a width would go on filling its place.
  if (axis === "width" ? own?.unit !== "px" : own && own.unit !== "px") return {};
  return sizeChange(s, other, flow, inUnit(Math.round(axis === "width" ? l.n / ratio : l.n * ratio), "px"));
}

const SizeField = memo(function SizeField({ axis, val, kind, came, limits, limit }: { axis: Axis; val: Val; kind: SizeKind | null; came: string; limits: string; limit: (p: Limit, on: boolean) => void }) {
  const desk = useDesk();
  const book = useBook();
  const id = useId();
  const label = axis === "width" ? "Width" : "Height";
  const now = useRef({ came, kind });
  now.current = { came, kind };
  const f = useMemo(() => {
    const save = (to: string, merge?: string) =>
      desk.change(
        label,
        (n, s) => {
          const flow = parentFlow(desk.target(), n.id, desk.css);
          return { ...sizeChange(s, axis, flow, to), ...heldTo(s, axis, flow, to) };
        },
        { merge },
      );
    const start = () => {
      const first = desk.target().nodes[0];
      return numberOf(now.current.came, book, "px", first && desk.css(first.id)?.[axis]);
    };
    return {
      save,
      start,
      nudge: (by: number, typed: string | null) => save(writeStep(typed && typed !== "fill" && typed !== "hug" ? numberOf(typed, book, "px") : start(), by, 0), `key-${axis}`),
      each: (t: string) => eachSize(desk, book, axis, label, t, heldTo),
      read: (t: string) => readEntry(t, book, { unit: "px", min: 0, words: ["fill", "hug", "auto"], kinds: SIZE_KINDS }),
    };
  }, [desk, book, axis, label]);
  const items = useCallback((): DropdownMenuItem[] => {
    const { kind } = now.current;
    const bound = (p: Limit, name: string, divider?: boolean): DropdownMenuItem => ((on) => ({ label: name, type: "checkbox", checked: on, divider, onSelect: () => limit(p, !on) }))(limits.includes(p));
    return [
      { label: "Fixed", description: "A size of its own", checked: kind === "fixed", onSelect: () => ((l) => f.save(inUnit(Math.round(l.n), l.unit)))(f.start()) },
      { label: "Hug", description: "As big as what is in it", checked: kind === "hug", onSelect: () => f.save("hug") },
      { label: "Fill", description: "All the room there is", checked: kind === "fill", onSelect: () => f.save("fill") },
      bound(`min-${axis}`, `Least ${axis}`, true),
      bound(`max-${axis}`, `Most ${axis}`),
      ...tokenItems(book, ["size"], val.css, (v) => f.save(v)),
    ];
  }, [f, book, axis, val.css, limits, limit]);
  const unit = useRef("px");
  const scrub = useScrub({
    from: () => {
      const l = f.start();
      unit.current = l.unit;
      return l.n;
    },
    step: stepOf(numberOf(came, book, "px").unit),
    min: 0,
    to: (n) => f.save(inUnit(n, unit.current)),
    tap: () => document.getElementById(id)?.focus(),
  });
  return (
    <div className="dz-field dzb-size">
      <Entry
        id={id}
        label={label}
        text={came ? showLen(came, book, kind === "fixed" && val.set ? 2 : 0) : ""}
        quiet={!val.set || kind !== "fixed"}
        mixed={!came}
        prefix={
          <span className="dz-mark" {...scrub}>
            {axis === "width" ? "W" : "H"}
          </span>
        }
        suffix={<FieldMenu label={`${label} choices`} text={came && kind ? WORD[kind] : undefined} items={items} />}
        read={f.read}
        save={f.save}
        nudge={f.nudge}
        each={f.each}
      />
    </div>
  );
});

/** Holds width and height in the shape they have now: a new one brings the other along. */
const Lock = memo(function Lock({ val }: { val: Val }) {
  const desk = useDesk();
  const on = !val.mixed && !!readRatio(val.css);
  return (
    <Tool
      size="sm"
      label={on ? "Let its shape go" : "Keep its shape"}
      pressed={on}
      icon={on ? <LockIcon {...mark} /> : <UnlockIcon {...mark} />}
      onClick={() => {
        if (on) return desk.change("Shape", without(desk, { "aspect-ratio": "auto" }));
        const size = (id: string) => ["width", "height"].map((k) => parseLen(desk.css(id)?.[k] ?? "")?.n ?? 0) as [number, number];
        if (desk.target().nodes.some((n) => size(n.id).some((x) => !x))) return desk.ed().say(NOT_MEASURED, { tone: "bad" });
        desk.change("Shape", (n) => ({ "aspect-ratio": writeRatio(...size(n.id)) }));
      }}
    />
  );
});

export function SizeRow({ look, target, limits, limit }: { look: Look; target: Target; limits: string; limit: (p: Limit, on: boolean) => void }) {
  const desk = useDesk();
  const [w, h] = [sizesOf(target, look, desk, "width"), sizesOf(target, look, desk, "height")];
  return (
    <div className="dz-row">
      <div className="dzb-side">
        <span className="dz-lab">Size</span>
        <Lock val={valOf(look, "aspect-ratio")} />
      </div>
      <div className="dz-ctl">
        <Pair>
          <SizeField axis="width" val={valOf(look, "size-width")} {...w} limits={limits} limit={limit} />
          <SizeField axis="height" val={valOf(look, "size-height")} {...h} limits={limits} limit={limit} />
        </Pair>
      </div>
    </div>
  );
}

// ── The least and the most ──

const NONE = ["none"] as const;
/** A limit nobody set is no limit: the browser's "auto", "none" or 0 says nothing worth reading. */
const blankLimit = (v: Val): Val => (v.set || v.mixed ? v : NO_VAL);
const Limits = memo(function Limits({ vals, least, most }: { vals: Look; least: boolean; most: boolean }) {
  const field = (p: Limit, name: string) => <LengthField label={name} props={ONE[p]!} val={blankLimit(valOf(vals, p))} prefix={p.endsWith("width") ? "W" : "H"} min={0} placeholder="None" words={p.startsWith("min") ? AUTO : NONE} kinds={SIZE_KINDS} />;
  return (
    <>
      {least && (
        <Row label="At least">
          <Pair>
            {field("min-width", "Smallest width")}
            {field("min-height", "Smallest height")}
          </Pair>
        </Row>
      )}
      {most && (
        <Row label="At most">
          <Pair>
            {field("max-width", "Largest width")}
            {field("max-height", "Largest height")}
          </Pair>
        </Row>
      )}
    </>
  );
}, sameVals);
/** `shown`: which of them have something to show, or were asked for. */
export const LimitRows = ({ look, shown }: { look: Look; shown: string }) => <Limits vals={some(look, LIMITS)} least={shown.includes("min-")} most={shown.includes("max-")} />;

