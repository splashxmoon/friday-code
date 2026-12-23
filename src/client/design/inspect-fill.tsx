/**
 * Fill, in the right panel: what is painted behind as a list, front first (colours, gradients, meshes, patterns and pictures), each with
 * how much of it shows and how it blends, hidden, moved or taken away; a picture's own rows; and a drawing's colours. The lines round it
 * are inspect-stroke.tsx's.
 */
import { memo, useCallback, useMemo, useState } from "react";
import { BlendIcon } from "lucide-react";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { SegmentedControl, type SegmentOption } from "@/components/affect/segmented-control";
import { Switch } from "@/components/affect/switch";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignAssets, StackItem, StateName } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { isPlain } from "../../design-stack.js";
import { ColorField, ColorRow } from "./inspect-color.js";
import { partOf } from "./inspect-colour-math.js";
import { isGrain } from "./inspect-depth.js";
import { restack, stackIn, useBook, useDesk, valOf, type Desk, type Look, type Target, type Val } from "./inspect-desk.js";
import { AddMenu, NumberRow, NumField, PickRow, Row, Section, useLatest } from "./inspect-fields.js";
import { canTurn, dressed, fade, fillsOf, firstGradient, laidOver, lineAt, moveFill, PATTERNS, putFill, shownOf, STARTS, withMore, writePattern, writeSpot, type Fill, type Pattern, type PatternKind, type Spot } from "./inspect-fills.js";
import { GradientCard, KIND_SAID, MeshCard, meshPaint, paintOf, rawPaint } from "./inspect-gradient.js";
import type { Kind } from "./inspect-layout.js";
import { BACK_FITS, drawn, FIT_AS, fitOf, ImageRows, PictureCard, picturesOf, useAdjust, usePicture } from "./inspect-picture.js";
import { Opener, StackRows, Strip, type StackRow } from "./inspect-stack.js";
import { BLENDS, BORDER_COLOR, readBlend, readColor, writeBlend, type Blend, type TokenBook } from "./inspect-values.js";

const BACK = ["background-color"] as const;
const FILL = ["fill"] as const;
const COLOR = ["color"] as const;

/** Makes a fill's layers again. */
type EditFill = (label: string, fn: (layers: StackItem[]) => StackItem[], merge?: string) => void;
const one = (edit: EditFill) => (label: string, fn: (i: StackItem) => StackItem, merge?: string) => edit(label, (list) => list.map(fn), merge);

/** A fill's picture changed for another, wherever that fill is in the list by now; one taken away meanwhile stays away. */
export function swapPicture(list: StackItem[], was: string, ref: string, at: number): StackItem[] {
  const i = list[at]?.value === was ? at : list.findIndex((x) => x.value === was);
  return i < 0 ? list : list.map((x, j) => (j === i ? { ...x, value: `url(${ref})` } : x));
}

// ── The ends of a row: how much shows, how it blends ──

function Shown({ name, value, save }: { name: string; value: number | null; save: (n: number, merge?: string) => void }) {
  return (
    <span className="dzp-shown">
      {value !== null && <NumField label={`${name} see-through`} value={Math.round(value * 100)} unit="%" save={(n, merge) => save((n ?? 100) / 100, merge)} />}
    </span>
  );
}
const Mixes = memo(function Mixes({ name, value, pick }: { name: string; value: string; pick: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const said = BLENDS.find((b) => b.value === value)?.label ?? value;
  const on = value !== "normal";
  return (
    <DropdownMenu
      align="end"
      width={168}
      aria-label={`How ${name.toLowerCase()} blends`}
      open={open}
      onOpenChange={setOpen}
      items={open ? BLENDS.map((b): DropdownMenuItem => ({ label: b.label, checked: b.value === value, onSelect: () => pick(b.value) })) : []}
      trigger={({ triggerProps }) => (
        <Tooltip content={on ? `Blend: ${said}` : "Blend"} disabled={open}>
          <IconButton size="sm" title="" label={`Blend of ${name.toLowerCase()}, ${said}`} data-on={on || undefined} icon={<BlendIcon size={14} strokeWidth={1.6} />} {...triggerProps} />
        </Tooltip>
      )}
    />
  );
});

// ── Cards ──

const OnWords = ({ item, edit }: { item: StackItem; edit: EditFill }) => (
  <Row label="On words">
    <Switch size="sm" aria-label="Only on the words" checked={item.more?.clip === "text"} onChange={(e) => ((clip) => one(edit)("On words", (i) => withMore(i, { clip })))(e.target.checked ? "text" : "")} />
  </Row>
);
const DOTS: SegmentOption<string>[] = [
  { value: "0", label: "In rows" },
  { value: "45", label: "Staggered" },
];
const KINDS = PATTERNS.map((p) => ({ ...p }));
function PatternCard({ pattern: p, change }: { pattern: Pattern; change: (to: Partial<Pattern>, merge?: string) => void }) {
  const color = useMemo<Val>(() => ({ css: p.color, set: true, mixed: false }), [p.color]);
  const back = useMemo<Val>(() => ({ css: p.back, set: true, mixed: false }), [p.back]);
  const put = useLatest(change);
  const paint = useCallback((v: string, merge?: string) => put({ color: v || "transparent" }, merge && `pattern-${merge}`), [put]);
  const between = useCallback((v: string, merge?: string) => put({ back: v || "transparent" }, merge && `between-${merge}`), [put]);
  return (
    <>
      <PickRow row="Kind" label="Kind of pattern" value={p.kind} options={KINDS} pick={(kind) => put({ kind: kind as PatternKind, ...STARTS[kind as PatternKind] })} />
      <NumberRow label={canTurn(p.kind) ? "Thickness" : "Size"} name="Size of the marks" value={p.size} unit="px" min={0.5} max={400} save={(n, merge) => put({ size: n ?? STARTS[p.kind].size }, merge)} />
      {p.kind !== "checks" && <NumberRow label="Between" name="Room between the marks" value={p.gap} unit="px" min={p.kind === "lines" || p.kind === "grid" ? 1 : 0} max={400} save={(n, merge) => put({ gap: n ?? STARTS[p.kind].gap }, merge)} />}
      {canTurn(p.kind) && <NumberRow label="Turn" name="Turn of the pattern" value={p.turn} unit="°" min={-360} max={360} save={(n, merge) => put({ turn: n ?? 0 }, merge)} />}
      {p.kind === "dots" && (
        <Row label="Stand">
          <SegmentedControl variant="tray" fullWidth className="dzp-tight" aria-label="How the dots stand" value={String(p.turn)} options={DOTS} onChange={(v) => put({ turn: Number(v) })} />
        </Row>
      )}
      <Row label="Marks">
        <ColorField label="Colour of the marks" val={color} save={paint} />
      </Row>
      <Row label="Behind">
        <ColorField label="Colour behind the marks" val={back} save={between} />
      </Row>
    </>
  );
}

// ── A row ──

interface FillProps {
  fill: Fill;
  name: string;
  edit: EditFill;
  assets: DesignAssets;
  typed: boolean;
  /** Can be dragged on the board: one element, and not hidden. */
  board: boolean;
  /** Swaps this fill's picture wherever it is by now, in what was selected as that was asked for. */
  swap: (was: string, ref: string, ids: string[], state: StateName | null) => void;
}
const layered = (f: Fill, book: TokenBook): string => (f.pattern ? writePattern(f.pattern) : [f.item]).map((l) => `${rawPaint(l.value, book)} ${l.more?.position ?? "0% 0%"}${l.more?.size ? ` / ${l.more.size}` : ""}`).join(", ");
/** What a gradient, mesh or pattern row holds. One component for the three, so its card stays open as one is made another. */
function DrawnFill({ fill, name, edit, typed, board }: FillProps) {
  const book = useBook();
  const { item, spots, pattern } = fill;
  const blend = fill.kind === "Gradient" ? readBlend(item.value) : null;
  const change = useLatest((fn: (b: Blend) => Blend, merge?: string) => one(edit)("Gradient", (i) => ((b) => (b ? { ...i, value: writeBlend(fn(b)) } : i))(readBlend(i.value)), merge));
  const toMesh = useLatest((to: readonly Spot[], merge?: string) => edit("Mesh", () => dressed(to.map((s) => ({ value: writeSpot(s) })), item), merge));
  if (!blend && !spots && !pattern)
    return (
      <span className="dz-said">
        <Strip paint={rawPaint(item.value, book)} />
        Made in code
      </span>
    );
  const own = !!(item.more?.size || item.more?.position);
  return (
    <Opener label={name} text={blend ? KIND_SAID[blend.kind] : pattern ? PATTERNS.find((p) => p.value === pattern.kind)!.label : `${spots!.length} colours`} art={<Strip paint={blend ? paintOf(blend, book) : spots ? meshPaint(spots, book) : layered(fill, book)} />}>
      {() => (
        <>
          {blend && <GradientCard blend={blend} change={change} mesh={own ? undefined : toMesh} board={board && !own ? (item.more?.origin === "border-box" ? "edge" : "inside") : undefined} />}
          {spots && <MeshCard spots={spots} change={(fn, merge) => toMesh(fn(spots), merge)} blend={(b) => edit("Gradient", () => dressed([{ value: writeBlend(b) }], item))} board={board} />}
          {pattern && <PatternCard pattern={pattern} change={(to, merge) => edit("Pattern", () => dressed(writePattern({ ...pattern, ...to }), item), merge)} />}
          {typed && <OnWords item={item} edit={edit} />}
        </>
      )}
    </Opener>
  );
}
function PictureFill({ fill, name, edit, assets, typed, swap }: FillProps) {
  const desk = useDesk();
  const { item } = fill;
  const ids = desk.target().nodes.map((n) => n.id);
  const { state } = desk.ed();
  const adjust = useAdjust(item.value, ids[0] ?? "", assets, (was, ref) => swap(was, ref, ids, state));
  const pic = drawn(item.value, assets);
  // The one shown as the file was picked: by the time it is ready this card may be another element's.
  const use = (_: Desk, ids: string[], ref: string, state: StateName | null) => swap(item.value, ref, ids, state);
  return (
    <>
      <Opener label={name} text={BACK_FITS.find((f) => f.value === fitOf(item.more))!.label as string} art={pic ? <img className="dz-swatch dzi-tiny" src={pic} alt="" /> : undefined}>
        {() => (
          <>
            <PictureCard item={item} edit={one(edit)} use={use} thumb={pic} adjust={adjust} />
            {typed && <OnWords item={item} edit={edit} />}
          </>
        )}
      </Opener>
      <Shown name={name} value={adjust.can === "yes" ? adjust.look.shown / 100 : null} save={(n) => adjust.set({ shown: Math.round(n * 100) })} />
    </>
  );
}
/** A colour among the fills, by its place in the list. */
const FillColor = memo(function FillColor({ label, css, save }: { label: string; css: string; save: (v: string, merge?: string) => void }) {
  const val = useMemo<Val>(() => ({ css, set: true, mixed: false }), [css]);
  return <ColorField label={label} val={val} save={save} sees="back" />;
});

function FillRows({ target, back, always, kind, assets, state }: { target: Target; back: Val; always: boolean; kind: Kind; assets: DesignAssets; state: StateName | null }) {
  const desk = useDesk();
  const book = useBook();
  const read = target.nodes.map((n) => stackIn(n, state, "background"));
  const all = read.map((x) => x ?? []);
  const items = all[0] ?? [];
  const line = lineAt(items) >= 0;
  /** The last fill, when it is a plain colour, is `background-color`: the row that is always there. */
  const baseOf = (x: readonly StackItem[]): number => (x.length && isPlain(x.at(-1)!.value) && !x.at(-1)!.more ? x.length - 1 : -1);
  const over = (x: readonly StackItem[]) => JSON.stringify(baseOf(x) < 0 ? x : x.slice(0, -1));
  const mixed = all.some((x) => over(x) !== over(items));
  const same = all.every((x) => JSON.stringify(x) === JSON.stringify(items));
  const base = baseOf(items);
  const fills = fillsOf(items);
  const shut = base >= 0 && items[base]!.off && same;
  const change = (label: string, fn: (items: StackItem[]) => StackItem[], merge?: string) => desk.stack(label, "background", fn, { merge });
  const at = (i: number): EditFill => (label, fn, merge) => change(label, (list) => ((f) => (f ? putFill(list, i, fn(list.slice(f.from, f.from + f.count))) : list))(fillsOf(list)[i]), merge);
  const setBase = useLatest((v: string, merge?: string) => {
    const key = merge && `background-color-${merge}`;
    if (shut) at(fills.length - 1)("Colour", (l) => l.map((i) => ({ ...i, value: v || "transparent" })), key);
    else desk.change("Colour", { "background-color": v || null }, { merge: key });
  });
  /** The last of them gone, a gradient line would fill the box: it is a plain one of its first colour then. */
  const drop = (label: string, i: number) =>
    fills.length > 1 || !line
      ? change(label, (list) => putFill(list, i, []))
      : desk.edit(label, (doc) =>
          target.nodes.reduce((d, { id }) => {
            const n = nodeIn(d, id);
            const first = n && readBlend(stackIn(n, state, "background")?.at(-1)?.value ?? "")?.stops[0]?.color;
            return n ? setStyle(restack(d, id, state, "background", []), [id], Object.fromEntries(BORDER_COLOR.map((p) => [p, first ?? null])), state ?? undefined) : d;
          }, doc),
        );
  const swap = useLatest((was: string, ref: string, ids: string[], state: StateName | null) => desk.stack("Picture", "background", (list) => swapPicture(list, was, ref, list.findIndex((x) => x.value === was)), { ids, state }));
  const counted = new Map<string, number>();
  // The one at the back is just "Colour", as it is on its own.
  if (base >= 0) counted.set("Colour", 1);
  // Noise and texture are drawn as pictures, and are rows of Effects.
  const listed = fills.flatMap((f, i) => (isGrain(f.item.value) ? [] : [i]));
  const seen = listed.filter((i) => !fills[i]!.item.off).length;
  const rows: StackRow[] = (mixed ? [] : listed).map((i) => {
    const fill = fills[i]!;
    const { item, kind: what } = fill;
    const isBase = fill.from === base;
    const n = isBase ? 1 : (counted.get(what) ?? 0) + 1;
    if (!isBase) counted.set(what, n);
    const name = n > 1 ? `${what} ${n}` : what;
    const edit = at(i);
    const props: FillProps = { fill, name, edit, assets, typed: kind.typed, board: target.nodes.length === 1 && !item.off, swap };
    // The one at the back can differ between several: its colour is mixed then, and there is no one number for how much shows.
    const css = isBase && !shut ? (back.mixed ? null : { ...item, value: back.css }) : item;
    const save = (n: number, merge?: string) => {
      const key = merge && `shown${i}-${merge}`;
      if (isBase && css) setBase(fade({ ...fill, item: css }, n, book)[0]!.value, key);
      else edit(`${name} see-through`, (l) => fade({ ...fill, item: l[0]! }, n, book), key);
    };
    return {
      label: what,
      name,
      off: item.off,
      hide:
        state || (isBase && !same) || (line && !item.off && seen === 1)
          ? undefined
          : () => edit(item.off ? `${name} shown` : `${name} hidden`, (l) => l.map((x) => (item.off ? (({ off: _, ...on }) => on)(x) : { ...x, off: true as const }))),
      remove: () => drop(`${name} removed`, i),
      node: (
        <div className="dzp-fill" data-alone={(isBase && listed.length === 1) || undefined}>
          {what === "Picture" ? (
            <PictureFill {...props} />
          ) : (
            <>
              {isBase && !shut ? (
                <ColorField label="Colour" val={back} save={setBase} sees="back" />
              ) : what === "Colour" ? (
                <FillColor label={name} css={item.value} save={(v, merge) => edit(name, (l) => l.map((x) => ({ ...x, value: v || "transparent" })), merge && `fill${i}-${merge}`)} />
              ) : (
                <DrawnFill {...props} />
              )}
              <Shown name={name} value={css && shownOf({ ...fill, item: css }, book)} save={save} />
            </>
          )}
          {!(isBase && listed.length === 1) && <span className="dzp-mixes">{!isBase && <Mixes name={name} value={item.more?.["blend-mode"] ?? "normal"} pick={(v) => one(edit)("Blend", (x) => withMore(x, { "blend-mode": v === "normal" ? "" : v }))} />}</span>}
        </div>
      ),
    };
  });
  // Written as one thing that can't be taken apart: a colour or anything else added takes its place, so it is said first.
  if (read.some((x) => !x)) return <StackRows rows={[{ label: "Fill", name: "Fill", remove: () => change("Fill removed", () => []), node: <span className="dz-said">Made in code</span> }]} />;
  return (
    <>
      {mixed && (
        <Row label="Fills">
          <span className="dz-said">Mixed</span>
        </Row>
      )}
      <StackRows bare still rows={rows} move={same ? (from, to) => change("Fills moved", (list) => moveFill(list, listed[from]!, listed[to]!)) : undefined} />
      {(base < 0 || mixed) && !line && (always || base >= 0) && <ColorRow label="Colour" props={BACK} val={back} />}
    </>
  );
}

// ── The section ──

const FIRST_MESH: Spot[] = [
  { x: 14, y: 18, far: 60, color: "#ffb199" },
  { x: 84, y: 14, far: 60, color: "#a7b8ff" },
  { x: 80, y: 86, far: 62, color: "#ffd6a5" },
  { x: 18, y: 84, far: 62, color: "#c9a7ff" },
];
export function FillSection({ look, target, kind, assets }: { look: Look; target: Target; kind: Kind; assets: DesignAssets }) {
  const desk = useDesk();
  const book = useBook();
  const { state } = desk.ed();
  const back = valOf(look, "background-color");
  const shown = useMemo(() => picturesOf(target), [target]);
  // Words on their own rarely have a colour behind them.
  const always = !kind.text || back.set;
  /** In front of what is there; behind the gradient line round the box, when there is one, nothing may reach under the border. */
  const add = usePicture((desk, ids, ref, state) => desk.edit("Picture", (doc) => ids.reduce((d, id) => ((n) => (n ? restack(d, id, state, "background", laidOver(stackIn(n, state, "background") ?? [], [{ value: `url(${ref})`, more: FIT_AS.cover }])) : d))(nodeIn(d, id)), doc)));
  const front = (label: string, make: (list: readonly StackItem[]) => StackItem[]): DropdownMenuItem => ({ label, onSelect: () => desk.stack(label, "background", (list) => laidOver(list, make(list))) });
  const under = (list: readonly StackItem[]) => list.findLast((i) => isPlain(i.value))?.value;
  const dark = (css: string | undefined) => ((c) => !!c && partOf(css!, book) > 0.5 && c.r * 0.3 + c.g * 0.6 + c.b * 0.1 < 110)(css ? readColor(css, book) : null);
  const items = useLatest((): DropdownMenuItem[] => [
    // Over nothing it is the colour itself; over something, a shade of it.
    front("Colour", (list) => [{ value: list.length ? "#00000033" : "#d9d9d9" }]),
    front("Gradient", (list) => [{ value: writeBlend(firstGradient(under(list), book)) }]),
    front("Mesh", () => FIRST_MESH.map((s) => ({ value: writeSpot(s) }))),
    front("Pattern", (list) => writePattern({ kind: "dots", ...STARTS.dots, color: dark(under(list)) ? "#ffffff40" : "#00000040", back: "transparent" })),
    { label: "Picture", onSelect: add.pick },
  ]);
  const painted = !kind.drawing && !kind.picture;
  return (
    <Section title="Fill" add={painted ? <AddMenu label="Add to fill" items={items} /> : undefined}>
      {shown && <ImageRows shown={shown} look={look} assets={assets} />}
      {kind.drawing && (
        <>
          <ColorRow label="Colour" props={COLOR} val={valOf(look, "color")} />
          <ColorRow label="Inside" name="Colour inside" props={FILL} val={valOf(look, "fill")} ink={valOf(look, "color").css} />
        </>
      )}
      {painted && <FillRows target={target} back={back} always={always} kind={kind} assets={assets} state={state} />}
      {painted && add.input}
    </Section>
  );
}
