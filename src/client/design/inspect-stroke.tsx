/**
 * Stroke, in the right panel: the lines round a box, each with its colour, thickness, kind and where it sits, a side at a time when they
 * differ, or a gradient; and a drawing's own line, with its dashes, ends and corners. How each is made in CSS is inspect-lines.ts.
 */
import { memo, useCallback, useMemo } from "react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { SegmentedControl, type SegmentOption } from "@/components/affect/segmented-control";
import type { SelectOption } from "@/components/affect/select";
import { Switch } from "@/components/affect/switch";
import { designId } from "../../design-model.js";
import { ColorField } from "./inspect-color.js";
import { partOf, withPart } from "./inspect-colour-math.js";
import { oneVal, stackIn, useBook, useDesk, valOf, type Look, type Target, type Val } from "./inspect-desk.js";
import { AddMenu, Entry, LengthField, LengthRow, NumberRow, NumField, Pair, Pick, PickRow, Row, Section, useLatest, type Plan } from "./inspect-fields.js";
import { lineAt } from "./inspect-fills.js";
import { GradientCard, KIND_SAID, paintOf } from "./inspect-gradient.js";
import { addItem, targetKey, useOpened, type Kind } from "./inspect-layout.js";
import { canLine, dashed, dashesOf, drawingOf, halfIn, hasEnds, headOf, shapesOf, HEADS, lineless, lineOff, lineOn, onEdge, readDashes, relined, setHead, sit, writeDashes, type Dashes, type Head, type Sits } from "./inspect-lines.js";
import { Opener, StackRows, Strip } from "./inspect-stack.js";
import { BORDER_COLOR, BORDER_STYLE, BORDER_WIDTH, linedSides, lineWidth, readBlend, readColor, type Blend, type Patch, type Styles } from "./inspect-values.js";

const LINES: SelectOption[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
  { value: "double", label: "Double" },
];
const SITS: SegmentOption<Sits>[] = [
  { value: "inside", label: "Inside" },
  { value: "middle", label: "Middle" },
  { value: "outside", label: "Outside" },
];
const same4 = (props: readonly string[], v: string | null): Patch => Object.fromEntries(props.map((p) => [p, v]));

/** A line's colour and how much of it shows, side by side; taken away by its own button. */
const LinePaint = memo(function LinePaint({ label, name, val, ink, save, remove }: { label: string; name: string; val: Val; ink: string; save: (v: string, merge?: string) => void; remove?: () => void }) {
  const book = useBook();
  const shown = val.mixed || !readColor(val.css, book) ? null : partOf(val.css, book);
  // A drag down to nothing and back up has to find the colour it began with, which its own hex still says.
  const part = useLatest((n: number | null, merge?: string) => save(withPart(val.css, (n ?? 100) / 100, book), merge && `part-${merge}`));
  return (
    <StackRows
      still
      rows={[
        {
          label,
          name: label,
          remove,
          node: (
            <div className="dzp-line">
              <ColorField label={name} val={val} save={save} ink={ink} sees="line" />
              <span className="dzp-shown">{shown !== null && <NumField label={`${label} see-through`} value={Math.round(shown * 100)} unit="%" save={part} />}</span>
            </div>
          ),
        },
      ]}
    />
  );
});
const SitsRow = ({ label, value, pick, off }: { label: string; value: Sits; pick: (v: Sits) => void; off?: Sits[] }) => (
  <Row label="Sits">
    <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label={`Where the ${label} sits`} value={value} options={off ? SITS.filter((s) => !off.includes(s.value)) : SITS} onChange={pick} />
  </Row>
);

// ── Border ──

const SIDE_NAMES = ["Top", "Right", "Bottom", "Left"];
const ONE_WIDTH = BORDER_WIDTH.map((p) => [p]);
const ALL_WIDE: Plan = (v, now) => lineWidth([0, 1, 2, 3], v, now);
const ONE_WIDE = BORDER_WIDTH.map((_, i): Plan => (v, now) => lineWidth([i], v, now));
const hasLine = (now: Styles, i: number) => !lineless(now[BORDER_STYLE[i]!]);
/** Only the sides that have a line: a kind of line on another would draw one there. */
const lined = (props: readonly string[], v: string | null, now: Styles): Patch => Object.fromEntries(linedSides(now).map((i) => [props[i]!, v]));
/** Every side as the first that has a line. */
const alike = (now: Styles): Patch => {
  const i = linedSides(now)[0]!;
  return Object.fromEntries([BORDER_WIDTH, BORDER_STYLE, BORDER_COLOR].flatMap((keys) => keys.map((k) => [k, now[keys[i]!] ?? null])));
};
const NO_BORDER: Patch = { ...same4(BORDER_WIDTH, null), ...same4(BORDER_STYLE, null), ...same4(BORDER_COLOR, null) };
interface BorderProps {
  look: Look;
  sides: readonly number[];
  ink: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Puts it on the edge or outside; without it, it has nowhere else to sit: in a state, or with an outline there already. */
  move?: (to: Sits) => void;
  /** It is a gradient. */
  blend: Blend | null;
  board: boolean;
  remove: () => void;
}
const BorderRows = memo(function BorderRows({ look, sides, ink, open, setOpen, move, blend, board, remove }: BorderProps) {
  const desk = useDesk();
  const book = useBook();
  // What the line is like, said by the sides that have one.
  const like = (props: readonly string[]) => oneVal(look, sides.length ? sides.map((i) => props[i]!) : props);
  const [width, color, line] = [oneVal(look, BORDER_WIDTH), like(BORDER_COLOR), like(BORDER_STYLE)];
  // One element's own sides differ, which is not several elements differing.
  const differ = (props: readonly string[], on: readonly number[]) => ((v) => !v.some((x) => x.mixed) && v.some((x) => x.css !== v[0]!.css))(on.map((i) => valOf(look, props[i]!)));
  const apart = differ(BORDER_WIDTH, [0, 1, 2, 3]) || differ(BORDER_COLOR, sides) || differ(BORDER_STYLE, sides);
  const each = open || apart;
  const more = useMemo<DropdownMenuItem[]>(() => [{ label: "Each side", checked: each, type: "checkbox", onSelect: () => (setOpen(!each), apart && desk.change("Border", (_, now) => alike(now))) }], [each, apart, setOpen, desk]);
  const style = useCallback((v: string) => desk.change("Border", (_, now) => lined(BORDER_STYLE, v, now)), [desk]);
  const paint = useCallback((v: string, merge?: string) => desk.change("Border colour", (_, now) => lined(BORDER_COLOR, v || null, now), { merge: merge && `border-color-${merge}` }), [desk]);
  const change = useLatest((fn: (b: Blend) => Blend, merge?: string) => desk.stack("Border gradient", "background", (list) => relined(list, fn), { merge }));
  if (blend)
    return (
      <>
        <StackRows
      still
          rows={[
            {
              label: "Border",
              name: "Border",
              remove,
              node: (
                <Opener label="Border" text={KIND_SAID[blend.kind]} art={<Strip paint={paintOf(blend, book)} />}>
                  {() => <GradientCard blend={blend} change={change} board={board ? "edge" : undefined} />}
                </Opener>
              ),
            },
          ]}
        />
        <LengthRow name="Thickness" label="Border width" props={BORDER_WIDTH} plan={ALL_WIDE} val={width} min={0} percent={false} />
      </>
    );
  if (!each)
    return (
      <>
        <LinePaint label="Border" name="Border colour" val={color} ink={ink} save={paint} remove={remove} />
        <Row label="Line">
          <Pair>
            <LengthField label="Border width" props={BORDER_WIDTH} plan={ALL_WIDE} val={width} min={0} percent={false} more={more} />
            <Pick label="Border line" value={line.css} mixed={line.mixed} options={LINES} pick={style} />
          </Pair>
        </Row>
        {move && <SitsRow label="border" value="inside" pick={move} />}
      </>
    );
  return (
    <>
      <PickRow row="Border" label="Border line" value={line.css} mixed={line.mixed} options={LINES} pick={style} />
      {SIDE_NAMES.map((side, i) => {
        const [w, c, l] = [valOf(look, BORDER_WIDTH[i]!), valOf(look, BORDER_COLOR[i]!), valOf(look, BORDER_STYLE[i]!)];
        const on = sides.includes(i);
        const kinds: DropdownMenuItem[] = [
          ...more,
          ...LINES.map((x, j) => ({ label: x.label as string, checked: on && !l.mixed && l.css === x.value, divider: j === 0, onSelect: () => desk.change("Border", (_, now) => ({ ...(hasLine(now, i) ? {} : lineWidth([i], "1px", now)), [BORDER_STYLE[i]!]: x.value })) })),
        ];
        return (
          <Row key={side} label={side}>
            <div className="dz-pair dzi-side">
              <SideColor side={side} i={i} val={on ? c : NO_LINE} ink={ink} />
              <LengthField label={`Border width ${side.toLowerCase()}`} props={ONE_WIDTH[i]!} plan={ONE_WIDE[i]} val={on ? w : NO_WIDTH} min={0} percent={false} more={kinds} />
            </div>
          </Row>
        );
      })}
    </>
  );
});
const NO_LINE: Val = { css: "transparent", set: false, mixed: false };
const NO_WIDTH: Val = { css: "0px", set: false, mixed: false };
const SideColor = memo(function SideColor({ side, i, val, ink }: { side: string; i: number; val: Val; ink: string }) {
  const desk = useDesk();
  // A side given a colour gets a line to see it by.
  const save = useCallback(
    (v: string, merge?: string) => desk.change("Border colour", (_, now) => ({ ...(v && !hasLine(now, i) ? lineWidth([i], "1px", now) : {}), [BORDER_COLOR[i]!]: v || null }), { merge: merge && `${BORDER_COLOR[i]}-${merge}` }),
    [desk, i],
  );
  return <ColorField label={`Border colour ${side.toLowerCase()}`} val={val} save={save} ink={ink} sees="line" />;
});

// ── Outline ──

const OUT = { width: ["outline-width"], gap: ["outline-offset"] } as const;
/** A line with no kind is drawn nowhere, so a width or a colour on one that had none gives it one. */
const outlined = (key: string, v: string | null, now: Styles): Patch => (v && lineless(now["outline-style"]) ? { "outline-style": "solid", "outline-width": now["outline-width"] ?? "2px", [key]: v } : { [key]: v });
/** One that stands on the edge goes on standing on it as it gets thicker. */
const OUT_WIDTH: Plan = (v, now) => ({ ...outlined("outline-width", v, now), ...(v && onEdge(now) ? { "outline-offset": halfIn(v) } : {}) });
const OutlineRows = memo(function OutlineRows({ color, width, line, gap, ink, inside, move, remove }: { color: Val; width: Val; line: Val; gap: Val; ink: string; inside: boolean; move: (to: Sits) => void; remove: () => void }) {
  const desk = useDesk();
  const style = useCallback((v: string) => desk.change("Outline", { "outline-style": v }), [desk]);
  const paint = useCallback((v: string, merge?: string) => desk.change("Outline colour", (_, now) => outlined("outline-color", v || null, now), { merge: merge && `outline-color-${merge}` }), [desk]);
  const middle = !gap.mixed && onEdge({ "outline-width": width.css, "outline-offset": gap.css });
  return (
    <>
      <LinePaint label="Outline" name="Outline colour" val={color} ink={ink} save={paint} remove={remove} />
      <Row label="Line">
        <Pair>
          <LengthField label="Outline width" props={OUT.width} plan={OUT_WIDTH} val={width} min={0} percent={false} />
          <Pick label="Outline line" value={line.css} mixed={line.mixed} options={LINES} pick={style} />
        </Pair>
      </Row>
      <SitsRow label="outline" value={middle ? "middle" : "outside"} off={inside ? undefined : ["inside"]} pick={move} />
      {!middle && <LengthRow name="Gap" label="Outline gap" props={OUT.gap} val={gap} percent={false} />}
    </>
  );
});

// ── A drawing's line ──

const STROKE_WIDTH = ["stroke-width"] as const;
const ENDS: SegmentOption<string>[] = [
  { value: "butt", label: "Flat" },
  { value: "round", label: "Round" },
  { value: "square", label: "Square" },
];
const JOINS: SegmentOption<string>[] = [
  { value: "miter", label: "Sharp" },
  { value: "round", label: "Round" },
  { value: "bevel", label: "Cut" },
];
const DASHES: SelectOption[] = [
  { value: "none", label: "None" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
  { value: "own", label: "Pattern" },
];
const NO_HEAD: SelectOption = { value: "none", label: "Nothing" };
const HEAD_OPTIONS: SelectOption[] = [NO_HEAD, ...HEADS.map((h) => ({ ...h }))];
const asPattern = (t: string): string | null => (t.trim() ? ((l) => (l?.length ? writeDashes(l) : null))(readDashes(t)) : "");
const heldNumber = (v: Val, or: number) => ((n) => (Number.isFinite(n) ? n : or))(parseFloat(v.css));
function DrawnLine({ look, target, ink, remove }: { look: Look; target: Target; ink: string; remove: () => void }) {
  const desk = useDesk();
  const { doc, state } = desk.ed();
  const [color, width, dash, cap, join, limit, shown] = ["stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-opacity"].map((p) => valOf(look, p)) as [Val, Val, Val, Val, Val, Val, Val];
  // The one of these a shape doesn't take from the drawing around it.
  const shapes = target.nodes.flatMap(shapesOf);
  const stays = shapes.map((n) => (n.style["vector-effect"] ?? n.attrs["vector-effect"]) === "non-scaling-stroke");
  const thick = heldNumber(width, 1);
  const kind = dashesOf(dash.css, cap.css);
  const list = readDashes(dash.css) ?? [];
  const [on = 0, off = on] = list;
  const paint = useCallback((v: string, merge?: string) => desk.change("Line colour", { stroke: v || null }, { merge: merge && `stroke-${merge}` }), [desk]);
  const pattern = useCallback((v: string) => desk.change("Dashes", { "stroke-dasharray": v || null }), [desk]);
  const dashes = (a: number, b: number, merge?: string) => desk.change("Dashes", { "stroke-dasharray": writeDashes([a, b]) }, { merge });
  const heads = !state && target.nodes.every((n) => hasEnds(n) && drawingOf(doc, n.id));
  const head = (end: "start" | "end") => ((v) => (v.mixed ? null : headOf(v.css)))(valOf(look, `marker-${end}`));
  const setEnd = (end: "start" | "end", to: string) => desk.edit(end === "start" ? "Line start" : "Line end", (d) => target.nodes.reduce((x, n) => setHead(x, n.id, end, to === "none" ? "" : (to as Head), () => designId("n")), d));
  const [ends, corners] = [cap.css || "butt", join.css || "miter"];
  const said = [ENDS.find((e) => e.value === ends)?.label, [head("start"), head("end")].some(Boolean) ? "arrows" : null].filter(Boolean).join(", ");
  return (
    <>
      <StackRows
      still
        rows={[
          {
            label: "Line",
            name: "Line",
            remove,
            node: (
              <div className="dzp-line">
                <ColorField label="Line colour" val={color} save={paint} ink={ink} sees="line" />
                <span className="dzp-shown">
                  <NumField label="Line see-through" value={Math.round(heldNumber(shown, 1) * (/%/.test(shown.css) ? 1 : 100))} mixed={shown.mixed} unit="%" save={(n, merge) => desk.change("Line see-through", { "stroke-opacity": n === null || n >= 100 ? null : String(n / 100) }, { merge })} />
                </span>
              </div>
            ),
          },
        ]}
      />
      <LengthRow name="Thickness" label="Line thickness" props={STROKE_WIDTH} val={width} unit="" min={0} />
      <PickRow label="Dashes" value={dash.mixed ? "" : kind} mixed={dash.mixed} options={DASHES} pick={(v) => desk.change("Dashes", dashed(v as Dashes, thick))} />
      {!dash.mixed && (kind === "dashed" || kind === "dotted") && (
        <Row label="">
          <Pair>
            {kind === "dashed" ? <NumField label="Dash" value={on} prefix="—" max={1000} save={(n, merge) => dashes(n ?? thick * 4, off, merge)} /> : <span className="dz-said">Each dot</span>}
            <NumField label="Gap" value={off} prefix="↔" max={1000} save={(n, merge) => dashes(on, n ?? thick * 3, merge)} />
          </Pair>
        </Row>
      )}
      {!dash.mixed && kind === "own" && (
        <Row label="">
          <div className="dz-field">
            <Entry label="Pattern of dashes and gaps" text={dash.css} read={asPattern} save={pattern} wrong="Dashes and gaps are numbers, so it was put back" />
          </div>
        </Row>
      )}
      <Row label="Shape">
        <Opener label="Ends and corners" text={said}>
          {() => (
            <>
              <Row label="Ends">
                <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label="Ends of the line" value={cap.mixed ? "" : ends} options={ENDS} onChange={(v) => desk.change("Line ends", { "stroke-linecap": v })} />
              </Row>
              <Row label="Corners">
                <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label="Corners of the line" value={join.mixed ? "" : corners} options={JOINS} onChange={(v) => desk.change("Line corners", { "stroke-linejoin": v })} />
              </Row>
              {corners === "miter" && !join.mixed && <NumberRow label="Sharp to" name="How sharp a corner may be before it is cut" value={heldNumber(limit, 4)} quiet={!limit.set} mixed={limit.mixed} min={1} max={100} save={(n, merge) => desk.change("Line corners", { "stroke-miterlimit": n === null ? null : String(n) }, { merge })} />}
              {heads && (
                <>
                  <PickRow row="Starts" label="At the start of the line" value={head("start") ?? ""} mixed={head("start") === null} options={head("start") === "" ? NONE_FIRST : HEAD_OPTIONS} pick={(v) => setEnd("start", v)} placeholder="Nothing" />
                  <PickRow row="Stops" label="At the end of the line" value={head("end") ?? ""} mixed={head("end") === null} options={head("end") === "" ? NONE_FIRST : HEAD_OPTIONS} pick={(v) => setEnd("end", v)} placeholder="Nothing" />
                </>
              )}
              {!state && <Row label="As scaled">
                <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label="Thickness as it is scaled" value={stays.every(Boolean) ? "stays" : stays.some(Boolean) ? "" : "grows"} options={SCALED} onChange={(v) => desk.change("Line thickness", { "vector-effect": v === "stays" ? "non-scaling-stroke" : null }, { ids: shapes.map((n) => n.id) })} />
              </Row>}
            </>
          )}
        </Opener>
      </Row>
    </>
  );
}
const NONE_FIRST: SelectOption[] = HEAD_OPTIONS.filter((o) => o !== NO_HEAD);
const SCALED: SegmentOption<string>[] = [
  { value: "grows", label: "Grows too" },
  { value: "stays", label: "Stays" },
];

// ── The section ──

export function StrokeSection({ look, target, kind }: { look: Look; target: Target; kind: Kind }) {
  const desk = useDesk();
  const book = useBook();
  const { state } = desk.ed();
  const [opened, open] = useOpened(targetKey(target));
  const each = useCallback((o: boolean) => open("border-each", o), [open]);
  const sides = [0, 1, 2, 3].filter((i) => ((w) => w.mixed || (parseFloat(w.css) > 0 && !lineless(valOf(look, BORDER_STYLE[i]!).css)))(valOf(look, BORDER_WIDTH[i]!)));
  const outline = valOf(look, "outline-style");
  const stroke = valOf(look, "stroke");
  const stacks = kind.drawing ? [] : target.nodes.map((n) => stackIn(n, state, "background"));
  const lines = stacks.map((s) => (s && lineAt(s) >= 0 ? s[lineAt(s)]!.value : ""));
  const gradient = lines.length > 0 && lines.every((l) => l && l === lines[0]) ? readBlend(lines[0]!) : null;
  const shows = {
    border: sides.length > 0 || opened("border"),
    outline: opened("outline") || outline.mixed || (!lineless(outline.css) && (outline.set || valOf(look, "outline-width").set)),
    stroke: stroke.css !== "" && stroke.css !== "none",
  };
  const all = (label: string, fn: (doc: Parameters<typeof lineOn>[0], id: string) => Parameters<typeof lineOn>[0]) => desk.edit(label, (doc) => target.nodes.reduce((d, n) => fn(d, n.id), doc));
  const border = (yes: boolean) => {
    open("border", yes);
    const line = book.colors.find((c) => c.label === "border" || c.label === "line")?.use ?? "#8888884d";
    if (!yes && lines.some(Boolean)) all("Border removed", (d, id) => lineOff(d, id, state, true));
    else desk.change(yes ? "Border" : "Border removed", yes ? { ...same4(BORDER_WIDTH, "1px"), ...same4(BORDER_STYLE, "solid"), ...same4(BORDER_COLOR, line) } : NO_BORDER);
  };
  const ring = (yes: boolean) => {
    open("outline", yes);
    desk.change(yes ? "Outline" : "Outline removed", yes ? { "outline-width": "2px", "outline-style": "solid", "outline-color": "#2f6bdf", "outline-offset": "2px" } : { "outline-width": null, "outline-style": null, "outline-color": null, "outline-offset": null });
  };
  const drawn = (yes: boolean) => desk.change(yes ? "Line" : "Line removed", yes ? { stroke: "currentColor", "stroke-width": "1.5" } : { stroke: "none", "stroke-width": null });
  const items = useLatest((): DropdownMenuItem[] => {
    if (kind.drawing) return [addItem("Line", shows.stroke, drawn)];
    const can = stacks.some((s) => canLine(s, book));
    return [
      addItem("Border", shows.border, border),
      ...(kind.picture
        ? []
        : [{ ...addItem("Gradient border", !!gradient, (yes) => (open("border", true), all(yes ? "Gradient border" : "Border", (d, id) => (yes ? lineOn(d, id, state, book) : lineOff(d, id, state, false))))), ...(can || gradient ? {} : { disabled: true, description: "Needs a solid fill to sit round" }) }]),
      addItem("Outline", shows.outline, ring),
    ];
  });
  const ink = valOf(look, "color").css;
  const moveBorder = useLatest((to: Sits) => {
    if (to === "inside") return;
    open("border", false);
    desk.change("Border", (_, now) => sit(now, "border", to));
  });
  const moveOutline = useLatest((to: Sits) => {
    if (to === "inside") open("outline", false);
    desk.change("Outline", (_, now) => sit({ "outline-width": valOf(look, "outline-width").css, "outline-style": outline.css, ...now }, "outline", to));
  });
  const drop = useLatest(() => border(false));
  const dropRing = useLatest(() => ring(false));
  return (
    <Section title="Stroke" add={<AddMenu label="Add a stroke" items={items} />}>
      {kind.drawing && shows.stroke && <DrawnLine look={look} target={target} ink={ink} remove={() => drawn(false)} />}
      {!kind.drawing && shows.border && <BorderRows look={look} sides={sides} ink={ink} open={opened("border-each")} setOpen={each} move={state || shows.outline ? undefined : moveBorder} blend={gradient} board={target.nodes.length === 1} remove={drop} />}
      {!kind.drawing && shows.outline && <OutlineRows ink={ink} color={valOf(look, "outline-color")} width={valOf(look, "outline-width")} line={outline} gap={valOf(look, "outline-offset")} inside={!state && !shows.border} move={moveOutline} remove={dropRing} />}
    </Section>
  );
}
