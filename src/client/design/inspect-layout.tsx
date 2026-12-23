/**
 * Layout, in the right panel: how what is inside flows and lines up, how big it is, the space in and around it, what happens to what
 * sticks out, and how it stands in the row, column or grid it is in. What isn't set waits under the plus.
 */
import { memo, useCallback, useMemo, useState } from "react";
import { Columns2Icon, LayoutGridIcon, Rows2Icon, ShrinkIcon, SquareIcon, WrapTextIcon } from "lucide-react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import type { SelectOption } from "@/components/affect/select";
import { sizeTo } from "../../design-arrange.js";
import { isTextNode, type DesignDoc } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { AlignRows, plain } from "./inspect-align.js";
import { glyph, Sides, some, Tool, without } from "./inspect-bits.js";
import { readSnap, readSpill, SPILLED, writeSnap, type Snap, type Spill } from "./inspect-box.js";
import { parentFlow, useDesk, valOf, type Look, type Target } from "./inspect-desk.js";
import { AddMenu, ChoiceRow, NumberRow, NumField, Pair, Pick, PickRow, Row, Section, useLatest, type Choice } from "./inspect-fields.js";
import { GridPicker, GridRows, SpotRows, spreads, tracksOf } from "./inspect-grid.js";
import { LIMITS, LimitRows, SizeRow } from "./inspect-size.js";
import { flowOf, isPlaced, longhands, MARGIN, num, PADDING, patchFor, shared, writeColumns, type Flow, type Patch } from "./inspect-values.js";

// ── What kind of thing is selected ──

export interface Kind {
  /** Only words in it: a heading, a paragraph, a button's label. */
  words: boolean;
  /** Holds nothing and lays out nothing: a picture, a field, a line. */
  leaf: boolean;
  picture: boolean;
  drawing: boolean;
  /** Has words somewhere in it, or takes them. */
  typed: boolean;
  /** Reads as text rather than as a box around it. */
  text: boolean;
}
const LEAF = /^(img|input|textarea|select|hr|video|progress|meter|svg|path|circle|rect|line|polyline|polygon|ellipse|g)$/;
const DRAWN = /^(svg|path|circle|rect|line|polyline|polygon|ellipse|g)$/;
const hasWords = (n: Target["nodes"][number]): boolean => (n.tag === "#text" ? !!n.text?.trim() : n.children.some(hasWords));
export function kindOf(t: Target): Kind {
  const all = (fn: (n: Target["nodes"][number]) => boolean) => t.nodes.length > 0 && t.nodes.every(fn);
  const words = all(isTextNode);
  return {
    words,
    leaf: all((n) => LEAF.test(n.tag)),
    picture: all((n) => n.tag === "img"),
    drawing: all((n) => DRAWN.test(n.tag)),
    typed: t.nodes.some((n) => hasWords(n) || /^(input|textarea|select)$/.test(n.tag)),
    text: words && all((n) => n.tag !== "button" && !["background-color", "background-image", "padding-left", "border-top-style"].some((p) => longhands(n.style)[p])),
  };
}

/** Rows opened from a plus while they hold nothing yet. Another selection starts with none. */
export function useOpened(on: string): [(row: string) => boolean, (row: string, open: boolean) => void] {
  const [opened, setOpened] = useState<{ on: string; rows: readonly string[] }>({ on, rows: [] });
  const rows = opened.on === on ? opened.rows : [];
  return [
    (row) => rows.includes(row),
    useCallback(
      (row, open) =>
        setOpened((o) => {
          const had = o.on === on ? o.rows : [];
          return had.includes(row) === open ? o : { on, rows: open ? [...had, row] : had.filter((r) => r !== row) };
        }),
      [on],
    ),
  ];
}
export const targetKey = (t: Target): string => (t.whole && t.nodes.length < 2 ? (t.frame?.id ?? "") : t.nodes.map((n) => n.id).join());
/** One row of a plus: ticked when it is there; picking it puts it there or takes it away. */
export const addItem = (label: string, on: boolean, set: (on: boolean) => void, divider?: boolean): DropdownMenuItem => ({ label, checked: on, type: "checkbox", divider, onSelect: () => set(!on) });

// ── Flow ──

const FLOWS: readonly Choice[] = [
  { value: "column", label: "Column", icon: <Rows2Icon {...glyph} /> },
  { value: "row", label: "Row", icon: <Columns2Icon {...glyph} /> },
  { value: "grid", label: "Grid", icon: <LayoutGridIcon {...glyph} /> },
  { value: "free", label: "Free", icon: <SquareIcon {...glyph} /> },
];
const GRID_ONLY: Patch = { "justify-items": null, "grid-template-columns": null, "grid-template-rows": null, "grid-auto-flow": null, "grid-auto-rows": null, "grid-auto-columns": null };
/** What makes an element flow this way, keeping it in its line of text if it was. */
function flowChange(to: Flow, display: string): Patch {
  const inline = display.startsWith("inline") ? "inline-" : "";
  if (to === "free") return { ...GRID_ONLY, display: inline ? "inline-block" : "block", "flex-direction": null, "flex-wrap": null, "align-items": null, "align-content": null, "justify-content": null, "row-gap": null, "column-gap": null };
  if (to === "grid") return { display: `${inline}grid`, "flex-direction": null, "flex-wrap": null, "justify-content": null, "align-content": null };
  return { ...GRID_ONLY, display: `${inline}flex`, "flex-direction": to };
}
const FlowRow = memo(function FlowRow({ value, quiet, wraps, columns, rows }: { value: string; quiet: boolean; wraps: boolean; columns: number; rows: number }) {
  const desk = useDesk();
  const pick = useCallback(
    (v: string) =>
      desk.change("Flow", (_, now) => {
        const to = flowChange(v as Flow, now.display ?? "");
        return v === "grid" && !now["grid-template-columns"] ? { ...to, "grid-template-columns": writeColumns(2) } : to;
      }),
    [desk],
  );
  // Only what is on several lines has lines to line up.
  const wrap = () => desk.change("Wrap", wraps ? without(desk, { "flex-wrap": "nowrap", "align-content": "normal" }) : { "flex-wrap": "wrap" });
  const end = value === "grid" ? <GridPicker columns={columns} rows={rows} /> : value === "row" || value === "column" ? <Tool label="Wrap onto more lines" pressed={wraps} icon={<WrapTextIcon {...glyph} />} onClick={wrap} /> : undefined;
  return <ChoiceRow label="Flow" value={value} quiet={quiet} choices={FLOWS} pick={pick} end={end} />;
});

// ── What sticks out ──

const SPILLS: SelectOption[] = [
  { value: "visible", label: "Shows" },
  { value: "hidden", label: "Cut off" },
  { value: "down", label: "Scrolls down" },
  { value: "across", label: "Scrolls across" },
  { value: "both", label: "Scrolls both ways" },
];
const SNAPS: SelectOption[] = [
  { value: "none", label: "No" },
  { value: "proximity", label: "When near" },
  { value: "mandatory", label: "Always" },
];
const SNAP_AT: SelectOption[] = [
  { value: "start", label: "Start" },
  { value: "center", label: "Middle" },
  { value: "end", label: "End" },
];
const BARS: SelectOption[] = [
  { value: "auto", label: "Shown" },
  { value: "thin", label: "Thin" },
  { value: "none", label: "Hidden" },
];
const snapsTo = (n: Target["nodes"][number]): string | null => n.children.find((c) => c.tag !== "#text" && c.style["scroll-snap-align"])?.style["scroll-snap-align"] ?? null;
/** Where it stops is said by what is in it, each at its own edge. */
const snapKids = (doc: DesignDoc, id: string, at: string | null): DesignDoc => ((n) => (n ? setStyle(doc, n.children.filter((c) => c.tag !== "#text").map((c) => c.id), { "scroll-snap-align": at }) : doc))(nodeIn(doc, id));
function SpillRows({ look, target }: { look: Look; target: Target }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const [x, y, snap, bar] = [valOf(look, "overflow-x"), valOf(look, "overflow-y"), valOf(look, "scroll-snap-type"), valOf(look, "scrollbar-width")];
  const mixed = x.mixed || y.mixed;
  const spill = readSpill(x.css, y.css);
  const rolls = !mixed && /^(down|across|both)$/.test(spill);
  const pick = (v: string) => {
    const [a, b] = SPILLED[v as Spill];
    const loose: Patch = /^(down|across|both)$/.test(v) ? (snap.set && !snap.mixed ? { "scroll-snap-type": writeSnap(readSnap(snap.css), v as Spill) } : {}) : { "scroll-snap-type": null, "scrollbar-width": null };
    desk.edit("Overflow", (doc) =>
      target.nodes.reduce((d, { id }) => {
        const n = nodeIn(d, id);
        if (!n) return d;
        const rest = longhands(n.style);
        const to = { "overflow-x": a ?? (state && rest["overflow-x"] ? "visible" : null), "overflow-y": b ?? (state && rest["overflow-y"] ? "visible" : null) };
        const next = setStyle(d, [id], patchFor(state ? (n.states?.[state] ?? {}) : n.style, { ...to, ...loose }), state);
        // Nothing scrolls any more, so there is nothing for them to stop at.
        return !state && !a && snapsTo(n) ? snapKids(next, id, null) : next;
      }, doc),
    );
  };
  const at = shared(target.nodes.map((n) => snapsTo(n) ?? "start"));
  const setSnap = (to: Snap, where: string) =>
    desk.edit("Snap", (doc) =>
      target.nodes.reduce((d, { id }) => {
        const n = nodeIn(d, id);
        return n ? snapKids(setStyle(d, [id], patchFor(n.style, { "scroll-snap-type": writeSnap(to, spill) })), id, to === "none" ? null : where) : d;
      }, doc),
    );
  const now = readSnap(snap.css);
  return (
    <>
      <PickRow label="Overflow" value={mixed ? "" : spill} mixed={mixed} options={SPILLS} pick={pick} />
      {rolls && !state && (
        <>
          <Row label="Snaps">
            {now === "none" && !snap.mixed ? (
              <Pick label="Snaps" value="none" options={SNAPS} pick={(v) => setSnap(v as Snap, at.value ?? "start")} />
            ) : (
              <Pair>
                <Pick label="Snaps" value={now} mixed={snap.mixed} options={SNAPS} pick={(v) => setSnap(v as Snap, at.value ?? "start")} />
                <Pick label="Snaps to" value={at.value ?? ""} mixed={at.mixed} options={SNAP_AT} pick={(v) => setSnap(now, v)} />
              </Pair>
            )}
          </Row>
          <PickRow row="Bar" label="Scroll bar" value={bar.css || "auto"} mixed={bar.mixed} options={BARS} pick={(v) => desk.change("Scroll bar", { "scrollbar-width": v === "auto" ? null : v })} />
        </>
      )}
    </>
  );
}

// ── In a row, a column or a grid ──

const OWN = (across: boolean, words: boolean): SelectOption[] => [
  { value: "auto", label: "As the others" },
  { value: "start", label: across ? "Left" : "Top" },
  { value: "center", label: across ? "Centre" : "Middle" },
  { value: "end", label: across ? "Right" : "Bottom" },
  { value: "stretch", label: "Stretched" },
  ...(words ? [{ value: "baseline", label: "By the words" }] : []),
];
const OWN_X = OWN(true, false);
const OWN_Y = OWN(false, false);
const OWN_Y_WORDS = OWN(false, true);
const bare = (v: string) => (/^(normal|)$/.test(v) ? "auto" : plain(v));
const ItselfRow = memo(function ItselfRow({ flow, x, y, keep }: { flow: Flow; x: Look[string]; y: Look[string]; keep: () => void }) {
  const desk = useDesk();
  const pick = (prop: string) => (v: string) => (keep(), desk.change("Own alignment", v === "auto" ? without(desk, { [prop]: "auto" }) : { [prop]: flow === "grid" || v === "center" || v === "stretch" || v === "baseline" ? v : `flex-${v}` }));
  if (flow !== "grid") return <PickRow row="Itself" label="Its own alignment" value={bare(y.css)} mixed={y.mixed} options={flow === "column" ? OWN_X : OWN_Y_WORDS} pick={pick("align-self")} />;
  return (
    <Row label="Itself">
      <Pair>
        <Pick label="Its own alignment, across" value={bare(x.css)} mixed={x.mixed} options={OWN_X} pick={pick("justify-self")} />
        <Pick label="Its own alignment, down" value={bare(y.css)} mixed={y.mixed} options={OWN_Y} pick={pick("align-self")} />
      </Pair>
    </Row>
  );
});
const FlexRow = memo(function FlexRow({ grow, shrink, keep }: { grow: Look[string]; shrink: Look[string]; keep: () => void }) {
  const desk = useDesk();
  const save = (label: string, prop: string, usual: number) => (n: number | null, merge?: string) => (keep(), desk.change(label, n === null || n === usual ? without(desk, { [prop]: String(usual) }) : { [prop]: num(n) }, { merge }));
  const of = (css: string, usual: number) => ((n) => (css && Number.isFinite(n) ? n : usual))(Number(css));
  return (
    <Row label="Grow">
      <Pair>
        <NumField label="Grow" value={of(grow.css, 0)} quiet={!grow.set} mixed={grow.mixed} max={99} save={save("Grow", "flex-grow", 0)} />
        <NumField label="Shrink" prefix="Shrink" value={of(shrink.css, 1)} quiet={!shrink.set} mixed={shrink.mixed} max={99} save={save("Shrink", "flex-shrink", 1)} />
      </Pair>
    </Row>
  );
});

// ── The section ──

export function LayoutSection({ look, target, kind }: { look: Look; target: Target; kind: Kind }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const [opened, open] = useOpened(targetKey(target));
  const display = valOf(look, "display");
  const dir = valOf(look, "flex-direction");
  const mixedFlow = display.mixed || (display.css.includes("flex") && dir.mixed);
  const flow = flowOf(display.css, dir.css);
  const lays = !mixedFlow && flow !== "free";
  // Words and pictures lay nothing out: Flow would be a row that does nothing.
  const flows = !kind.leaf && (!kind.words || lays);
  const set = (ps: readonly string[]) => ps.some((p) => valOf(look, p).set);
  const [cols, rows] = [tracksOf(target, state, "columns"), tracksOf(target, state, "rows")];
  const wrap = valOf(look, "flex-wrap");
  const wraps = !wrap.mixed && wrap.css.startsWith("wrap") && flow !== "grid";
  /** What each is laid out by, when it is the same for all of them and none is placed by hand. */
  const inFlow = target.whole || valOf(look, "position").mixed || isPlaced(valOf(look, "position").css) ? undefined : shared(target.nodes.map((n) => parentFlow(target, n.id, desk.css))).value;
  const flexed = inFlow === "row" || inFlow === "column";
  // A frame's own box fills the frame ("min-height: 100%", blankNode): how it works, and no limit anyone set.
  const limitOn = (p: string) => valOf(look, p).mixed || (valOf(look, p).set && !(p.startsWith("min-") && valOf(look, p).css === "0") && !(target.whole && p === "min-height" && valOf(look, p).css === "100%"));
  const limited = LIMITS.filter((p) => opened(p) || limitOn(p));
  const fills = (axis: "size-width" | "size-height") => valOf(look, axis).css === "fill";
  const [along, over] = inFlow === "row" ? (["size-width", "size-height"] as const) : (["size-height", "size-width"] as const);
  const flex = [valOf(look, "flex-grow"), valOf(look, "flex-shrink")] as const;
  const shows = {
    // None at all is mostly a reset, and nothing to show a row for.
    margin: opened("margin") || MARGIN.some((p) => ((v) => v.mixed || (v.set && !/^0(px)?$/.test(v.css)))(valOf(look, p))),
    padding: !(kind.drawing || kind.picture) || set(PADDING) || opened("padding"),
    itself: (flexed || inFlow === "grid") && (opened("itself") || ((v) => v.set && bare(v.css) !== "auto" && !(bare(v.css) === "stretch" && fills(over)))(valOf(look, "align-self")) || (inFlow === "grid" && valOf(look, "justify-self").set)),
    // Filling the room says it grows already, unless by more or less than others.
    flex: flexed && (opened("flex") || (set(["flex-grow", "flex-shrink"]) && !(fills(along) && flex.every((v) => v.css === "1")))),
    order: (flexed || inFlow === "grid") && (opened("order") || set(["order"])),
    spill: !kind.leaf && (!kind.words || set(OVER) || opened("spill")),
  };
  const sized = !target.whole && !(kind.drawing && !target.nodes.every((n) => n.tag === "svg"));
  const toggle = (label: string, row: keyof typeof shows, off: Record<string, string>, divider?: boolean) => addItem(label, shows[row], (on) => (open(row, on), on || desk.change(label, without(desk, off))), divider);
  const items = useLatest((): DropdownMenuItem[] => [
    toggle("Space around", "margin", Object.fromEntries(MARGIN.map((p) => [p, "0"]))),
    addItem("Smallest and largest", limited.length > 0, (on) => (LIMITS.forEach((p) => open(p, on)), on || desk.change("Smallest and largest", without(desk, NO_LIMIT)))),
    ...(kind.words && !kind.leaf ? [toggle("Overflow", "spill", { "overflow-x": "visible", "overflow-y": "visible" })] : []),
    ...(inFlow && inFlow !== "free" ? [toggle("Its own alignment", "itself", { "align-self": "auto", "justify-self": "auto" }, true)] : []),
    ...(flexed ? [toggle("Grow and shrink", "flex", { "flex-grow": "0", "flex-shrink": "1", "flex-basis": "auto" })] : []),
    ...(inFlow && inFlow !== "free" ? [toggle("Order", "order", { order: "0" })] : []),
  ]);
  const wide = useCallback((o: boolean) => open("padding-each", o), [open]);
  const wideMargin = useCallback((o: boolean) => open("margin-each", o), [open]);
  const limit = useCallback((p: string, on: boolean) => (open(p, on), on || desk.change("Limit", without(desk, { [p]: NO_LIMIT[p as "min-width"] }))), [open, desk]);
  /** A row being worked stays, whatever is put in it. */
  const keep = useMemo(() => ({ flex: () => open("flex", true), itself: () => open("itself", true), order: () => open("order", true) }), [open]);
  const order = valOf(look, "order");
  const setOrder = useCallback((n: number | null, merge?: string) => (keep.order(), desk.change("Order", n ? { order: String(Math.round(n)) } : without(desk, { order: "0" }), { merge })), [desk, keep]);
  const fit = () => desk.edit("Size to what is in it", (doc) => sizeTo(doc, target.whole && target.frame ? [target.frame.id] : target.nodes.map((n) => n.id), "fit", "both", state));
  const tracked = useMemo(() => ({ across: spreads(cols.list), down: spreads(rows.list) }), [cols.list, rows.list]);
  return (
    <Section
      title="Layout"
      add={
        <span className="dzb-heads">
          {!kind.leaf && (sized || !state) && <Tool size="sm" label="Size to what is in it" icon={<ShrinkIcon size={14} strokeWidth={1.6} />} onClick={fit} />}
          <AddMenu label="Add to layout" items={items} />
        </span>
      }
    >
      {flows && <FlowRow value={mixedFlow ? "" : flow} quiet={!display.set} wraps={wraps} columns={cols.list?.length ?? 0} rows={rows.list?.length ?? 0} />}
      {flows && lays && <AlignRows look={look} target={target} flow={flow} wraps={wraps} tracked={tracked} />}
      {flows && lays && flow === "grid" && <GridRows target={target} look={look} />}
      {sized && <SizeRow look={look} target={target} limits={limited.join()} limit={limit} />}
      {limited.length > 0 && <LimitRows look={look} shown={limited.join()} />}
      {inFlow === "grid" && <SpotRows target={target} />}
      {shows.itself && <ItselfRow flow={inFlow!} x={valOf(look, "justify-self")} y={valOf(look, "align-self")} keep={keep.itself} />}
      {shows.flex && <FlexRow grow={flex[0]} shrink={flex[1]} keep={keep.flex} />}
      {shows.order && <NumberRow label="Order" value={Number(order.css) || 0} quiet={!order.set} mixed={order.mixed} min={-99} max={99} save={setOrder} />}
      {shows.padding && <Sides label="Padding" what="padding" vals={some(look, PADDING)} open={opened("padding-each")} setOpen={wide} />}
      {shows.margin && <Sides label="Around" what="margin" vals={some(look, MARGIN)} open={opened("margin-each")} setOpen={wideMargin} />}
      {shows.spill && <SpillRows look={look} target={target} />}
    </Section>
  );
}
const OVER = ["overflow-x", "overflow-y"] as const;
const NO_LIMIT = { "min-width": "auto", "min-height": "auto", "max-width": "none", "max-height": "none" };
