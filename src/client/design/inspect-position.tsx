/**
 * Position, in the right panel: lined up with what is around it, where it is, how it is turned, and, once it is placed freely, what it
 * holds to. How it leans, tilts, scales and which point it turns about wait under the plus.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FlipHorizontal2Icon, FlipVertical2Icon, PinIcon, RotateCwIcon, RotateCwSquareIcon } from "lucide-react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import type { SelectOption } from "@/components/affect/select";
import { Tooltip } from "@/components/affect/tooltip";
import { nodeIn, setStyle } from "../../design-ops.js";
import { AUTO, glyph, mark, NOT_MEASURED, ONE, Pad, placeName, SIDES, some, SPACE, Tool, without, type Place } from "./inspect-bits.js";
import { flipChange, flipped, leanOf, DEPTH, depthOf, placeWhere, quarter, readMoves, readOrigin, sayScale, scaleOf, setDepth, setLean, setTilt, turnChange, turnOf, writeMoves, writeOrigin, type Move, type SizeKind } from "./inspect-box.js";
import { parentFlow, styleIn, useDesk, valOf, type Desk, type Look, type Target, type Val } from "./inspect-desk.js";
import { AddMenu, LengthField, NumberRow, NumField, Pair, Pick, PickRow, Row, Section, useLatest, type Plan } from "./inspect-fields.js";
import { ArrangeRow, inDrawing } from "./inspect-frame.js";
import { addItem, targetKey, useOpened, type Kind } from "./inspect-layout.js";
import { sizeKindOf } from "./inspect-size.js";
import { Opener } from "./inspect-stack.js";
import { INSET, isPlaced, longhands, parseLen, patchFor, pinChange, readPin, shared, shiftChange, splitTop, spotNow, type Axis, type Patch, type Pin, type Styles } from "./inspect-values.js";
import type { Measured } from "./types.js";

// ── Where it is ──

/** How long a held key or a drag goes on from where it started, and not from what the board has said meanwhile. */
const HELD = 700;
/**
 * X and Y, in what holds the element, whatever keeps it there. Typed, one placed freely moves by the edge it is held to, and one in
 * the flow is drawn that far from its place, with nothing around it moving.
 */
const PlaceRow = memo(function PlaceRow({ target, measured }: { target: Target; measured: Measured | null }) {
  const desk = useDesk();
  const { board, state } = desk.ed();
  const [found, setFound] = useState<ReadonlyMap<string, Measured>>(new Map());
  const one = target.nodes.length === 1;
  const ids = target.nodes.map((n) => n.id).join();
  const holders = [...new Set([...target.parents.values()].map((p) => p?.id ?? ""))].filter(Boolean).join();
  useEffect(() => {
    if (!board) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      board.measure([...(one ? [] : ids.split(",")), ...holders.split(",")].filter(Boolean)).then(
        (all) => stale || setFound(new Map(all.map((m) => [m.id, m]))),
        () => {
          /* the numbers stay as they are until the board answers again */
        },
      );
    }, 80);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [board, one, ids, holders, measured, target]);
  const spotOf = (n: Target["nodes"][number], now: Styles): { x: number; y: number; m: Measured } | null => {
    const m = one ? (measured?.id === n.id ? measured : null) : found.get(n.id);
    if (!m) return null;
    const px = (v: string | undefined) => parseLen(v ?? "")?.n ?? 0;
    const holder = found.get(target.parents.get(n.id)?.id ?? "");
    // One placed freely counts from what it is really placed in, which its own edges say.
    const from = isPlaced(m.css.position) ? { x: m.x - px(m.css.left), y: m.y - px(m.css.top) } : holder && { x: holder.x + px(holder.css["border-left-width"]), y: holder.y + px(holder.css["border-top-width"]) };
    return from ? { ...spotNow(now, m, from), m } : null;
  };
  const spots = target.nodes.map((n) => spotOf(n, styleIn(n, state)));
  const start = useRef<{ on: string; at: number; from: Map<string, { x: number; y: number; m: Measured; style: Styles }> } | null>(null);
  const save = useLatest((axis: "x" | "y", to: number | ((was: number) => number), merge?: string) => {
    const now = Date.now();
    const on = `${ids}:${state ?? ""}:${axis}`;
    if (!start.current || start.current.on !== on || now - start.current.at > HELD)
      start.current = { on, at: now, from: new Map(target.nodes.flatMap((n, i) => (spots[i] ? [[n.id, { ...spots[i]!, style: styleIn(n, state) }]] : []))) };
    const { from } = start.current;
    start.current.at = now;
    if (!from.size) return desk.ed().say(NOT_MEASURED, { tone: "bad" });
    const edges = axis === "x" ? (["left", "right"] as const) : (["top", "bottom"] as const);
    desk.change(
      axis.toUpperCase(),
      (n) => {
        const was = from.get(n.id);
        if (!was) return {};
        const by = Math.round(((typeof to === "number" ? to : to(was[axis])) - was[axis]) * 100) / 100;
        const back: Patch = { position: was.style.position ?? null, [edges[0]]: was.style[edges[0]] ?? null, [edges[1]]: was.style[edges[1]] ?? null };
        return { ...back, ...shiftChange(was.style, was.m.css, axis === "x" ? { dx: by, dy: 0 } : { dx: 0, dy: by }) };
      },
      { ids: [...from.keys()], merge },
    );
  });
  const known = spots.every(Boolean);
  const [x, y] = (["x", "y"] as const).map((k) => shared(spots.map((s) => (s ? Math.round(s[k] * 10) / 10 : 0))));
  const quiet = !target.nodes.some((n) => ((s) => (s.position ?? "static") !== "static")(styleIn(n, state)));
  const setX = useCallback((n: number | null, merge?: string) => save("x", n ?? 0, merge), [save]);
  const setY = useCallback((n: number | null, merge?: string) => save("y", n ?? 0, merge), [save]);
  const [eachX, eachY] = useMemo(() => [(by: (n: number) => number) => save("x", by), (by: (n: number) => number) => save("y", by)], [save]);
  return (
    <Row label="Place">
      <Pair>
        <NumField label="X" prefix="X" value={x!.value ?? 0} mixed={known && x!.mixed} quiet={quiet || !known} min={-FAR} max={FAR} save={setX} each={eachX} />
        <NumField label="Y" prefix="Y" value={y!.value ?? 0} mixed={known && y!.mixed} quiet={quiet || !known} min={-FAR} max={FAR} save={setY} each={eachY} />
      </Pair>
    </Row>
  );
});
const FAR = 100_000;


// ── In the flow, or placed freely ──

/** Out of the flow, exactly where it was drawn, and as big. Its parent is made what it is placed from, which moves nothing. */
async function goFree(desk: Desk): Promise<void> {
  const { nodes, parents } = desk.target();
  const go = nodes.filter((n) => parents.get(n.id) && !isPlaced(longhands(n.style).position ?? desk.css(n.id)?.position));
  const ids = go.map((n) => n.id);
  const holders = [...new Set(ids.map((id) => parents.get(id)!.id))];
  if (!ids.length) return;
  const found = new Map(((await desk.ed().board?.measure([...ids, ...holders]).catch(() => [])) ?? []).map((m) => [m.id, m]));
  if ([...ids, ...holders].some((id) => !found.has(id))) return desk.ed().say(NOT_MEASURED, { tone: "bad" });
  const target = desk.target();
  desk.edit("Place freely", (doc) => {
    let d = doc;
    for (const n of go) {
      const one = nodeIn(d, n.id);
      if (!one) continue;
      const s = longhands(one.style);
      /** A size in proportion is of another box once it is out of the flow, so it is kept as it came out. */
      const kind = (axis: Axis): SizeKind => (s[axis]?.includes("%") || (s["flex-basis"] && !/^(auto|content)$/.test(s["flex-basis"])) ? "fill" : sizeKindOf(target, one, axis, desk, null));
      d = setStyle(d, [n.id], patchFor(one.style, placeWhere(s, found.get(n.id)!, found.get(parents.get(n.id)!.id)!, { width: kind("width"), height: kind("height") })));
    }
    for (const id of holders) if (/^(static|)$/.test(longhands(nodeIn(d, id)?.style ?? {}).position ?? "")) d = setStyle(d, [id], { position: "relative" });
    return d;
  });
}
const NOWHERE: Patch = { position: null, top: null, right: null, bottom: null, left: null, "z-index": null };
/** Taken out of the flow, an element is placed from the nearest positioned thing around it: its parent is made that, which moves nothing. */
function placeAs(desk: Desk, to: string): void {
  const { state } = desk.ed();
  if (to === "absolute" && !state && desk.target().nodes.some((n) => !isPlaced(longhands(n.style).position))) return void goFree(desk);
  desk.change("Position", (_, now) => {
    if (to === "static") return { ...NOWHERE, position: state ? "static" : null };
    // Its place in what holds it means something else once it is back in the flow: how far it is from its own.
    const back: Patch = isPlaced(now.position) && !isPlaced(to) ? { top: null, right: null, bottom: null, left: null } : {};
    return { ...back, position: to, ...(to === "sticky" && (back.top === null || !INSET.some((k) => now[k])) ? { top: "0" } : {}) };
  });
}
const POSITIONS: SelectOption[] = [
  { value: "static", label: "In the flow" },
  { value: "relative", label: "Moved a little" },
  { value: "absolute", label: "Placed freely" },
  { value: "sticky", label: "Sticks on scrolling" },
  { value: "fixed", label: "Stays on screen" },
];
const EdgesRow = memo(function EdgesRow({ vals, edges }: { vals: Look; edges: readonly number[] }) {
  return (
    <Row label="From">
      <div className="dz-pair">
        {edges.map((i) => (
          <LengthField key={i} label={`From the ${SIDES[i]!.name}`} props={ONE[INSET[i]!]!} val={valOf(vals, INSET[i]!)} prefix={SIDES[i]!.mark} words={AUTO} kinds={SPACE} />
        ))}
      </div>
    </Row>
  );
});

// ── What it holds to ──

const PIN_X: SelectOption[] = [
  { value: "start", label: "Left" },
  { value: "end", label: "Right" },
  { value: "both", label: "Both sides" },
  { value: "middle", label: "Middle" },
  { value: "scale", label: "Scales" },
];
const PIN_Y: SelectOption[] = [{ value: "start", label: "Top" }, { value: "end", label: "Bottom" }, { value: "both", label: "Both ends" }, ...PIN_X.slice(3)];
/** A side pressed in the picture: held there too, let go, or, with nothing else to hold to, in the middle. */
export function pressPin(now: Pin | undefined, side: "start" | "end", both: boolean): Pin {
  const other = side === "start" ? "end" : "start";
  return now === side ? "middle" : now === "both" ? other : now === other && both ? "both" : side;
}
/** What one placed freely keeps as the thing around it changes size: a picture of the box to press, and the same in words. */
const PinRow = memo(function PinRow({ target, picture }: { target: Target; picture: boolean }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const of = (axis: Axis) => shared(target.nodes.map((n) => readPin(styleIn(n, state), axis)));
  const [x, y] = [of("width"), of("height")];
  const pick = (to: Partial<Record<Axis, Pin>>) => {
    if (target.nodes.some((n) => !pinChange({}, desk.css(n.id) ?? {}, "width", "start") || !pinChange({}, desk.css(n.id) ?? {}, "height", "start"))) return desk.ed().say(NOT_MEASURED, { tone: "bad" });
    desk.change("Holds to", (n, now) => Object.assign({}, ...(Object.entries(to) as [Axis, Pin][]).map(([axis, pin]) => pinChange(now, desk.css(n.id)!, axis, pin))) as Patch);
  };
  // A picture can't be stretched by its edges.
  const all = (list: SelectOption[]) => (picture ? list.filter((o) => o.value !== "both") : list);
  const side = (name: string, axis: Axis, at: "start" | "end") => {
    const now = axis === "width" ? x.value : y.value;
    return (
      <Tooltip content={`Hold to the ${name}`}>
        <button type="button" data-side={name} aria-label={`Hold to the ${name}`} aria-pressed={now === at || now === "both"} onClick={() => pick({ [axis]: pressPin(now, at, !picture) })} />
      </Tooltip>
    );
  };
  const middle = x.value === "middle" && y.value === "middle";
  return (
    <Row label="Holds to">
      <div className="dzb-holds">
        <div className="dzb-pin" role="group" aria-label="What it holds to">
          {side("top", "height", "start")}
          {side("left", "width", "start")}
          <Tooltip content="Hold to the middle">
            <button type="button" data-side="middle" aria-label="Hold to the middle" aria-pressed={middle} onClick={() => pick(middle ? { width: "start", height: "start" } : { width: "middle", height: "middle" })} />
          </Tooltip>
          {side("right", "width", "end")}
          {side("bottom", "height", "end")}
        </div>
        <div className="dzb-gaps">
          <Pick label="Holds to, across" value={x.value ?? ""} mixed={x.mixed} options={all(PIN_X)} pick={(v) => pick({ width: v as Pin })} />
          <Pick label="Holds to, down" value={y.value ?? ""} mixed={y.mixed} options={all(PIN_Y)} pick={(v) => pick({ height: v as Pin })} />
        </div>
      </div>
    </Row>
  );
});

// ── Turned and flipped ──

// Lucide names its two by the line they are drawn along: "vertical" is the one that shows left and right changing places.

const TURNED = ["rotate", "scale", "transform"] as const;
/** What `rotate` and `transform` say of all of them, one by one: two can be turned as far in different words. */
const each = <T,>(desk: Desk, fn: (s: Styles) => T) => shared(desk.target().nodes.map((n) => fn(styleIn(n, desk.ed().state))));
const TurnRow = memo(function TurnRow(_: { vals: Look }) {
  const desk = useDesk();
  /** In a state, nothing said is what it rests with: straight again has to be said. */
  const none = desk.ed().state ? "none" : null;
  const turn = each(desk, turnOf);
  const [across, down] = [each(desk, (s) => flipped(s, 0)), each(desk, (s) => flipped(s, 1))];
  const own = turn.value === null;
  const odd = each(desk, (s) => scaleOf(s.scale ?? "") === null).value ? "Its scale is written by hand" : null;
  const save = useCallback((n: number | null, merge?: string) => desk.change("Turn", (_, now) => turnChange(now, n ?? 0, none), { merge }), [desk, none]);
  const more = useCallback((by: (n: number) => number) => desk.change("Turn", (_, now) => ((t) => (t === null ? {} : turnChange(now, by(t), none)))(turnOf(now))), [desk, none]);
  return (
    <Row label="Turn">
      <div className="dzb-turn">
        <NumField label="Turn" value={Math.round((turn.value ?? 0) * 100) / 100} said={own && !turn.mixed ? "Own" : undefined} mixed={turn.mixed} quiet={!turn.mixed && !turn.value && !own} unit="°" min={-360} max={360} save={save} each={more} prefix={<RotateCwIcon {...mark} />} />
        <span>
          <Tool label="Flip across" pressed={!!across.value} no={odd} icon={<FlipVertical2Icon {...glyph} />} onClick={() => desk.change("Flip", (_, now) => flipChange(now, 0, none))} />
          <Tool label="Flip down" pressed={!!down.value} no={odd} icon={<FlipHorizontal2Icon {...glyph} />} onClick={() => desk.change("Flip", (_, now) => flipChange(now, 1, none))} />
          <Tool label="Turn by 90°" no={own && !turn.mixed ? "It is turned by hand" : null} icon={<RotateCwSquareIcon {...glyph} />} onClick={() => desk.change("Turn", (_, now) => ((t) => (t === null ? {} : turnChange(now, quarter(t), none)))(turnOf(now)))} />
        </span>
      </div>
    </Row>
  );
}, sameTurn);
function sameTurn(a: { vals: Look }, b: { vals: Look }) {
  return TURNED.every((p) => a.vals[p] === b.vals[p]);
}

// ── Scaled, shifted, leaning, tilted ──

const ScaleRow = memo(function ScaleRow({ scale }: { scale: Val }) {
  const desk = useDesk();
  const none = desk.ed().state ? "none" : null;
  const s = scaleOf(scale.css);
  const put = (i: 0 | 1 | 2, to: (was: number) => number, merge?: string) =>
    desk.change(
      "Scale",
      (_, now) => {
        const was = scaleOf(now.scale ?? "") ?? [1, 1];
        // Flipped stays flipped.
        return { scale: sayScale(was.map((v, k) => (k > 1 || (i !== 2 && i !== k) ? v : (Math.sign(v) || 1) * (to(Math.abs(v) * 100) / 100)))) ?? none };
      },
      { merge },
    );
  const size = (i: 0 | 1 | 2) => (n: number | null, merge?: string) => put(i, () => n ?? 100, merge);
  const each = (i: 0 | 1 | 2) => (by: (n: number) => number) => put(i, by);
  const [w, h] = [Math.abs(s?.[0] ?? 1), Math.abs(s?.[1] ?? 1)];
  const [apart, setApart] = useState(false);
  const more: DropdownMenuItem[] = [{ label: "Across and down apart", type: "checkbox", checked: apart || w !== h, onSelect: () => (setApart(!(apart || w !== h)), w !== h && size(2)(w * 100)) }];
  if (!apart && w === h) return (
    <Row label="Scale">
      <NumField label="Scale" value={w * 100} said={s ? undefined : "Own"} mixed={scale.mixed} quiet={!scale.set} unit="%" max={1000} more={more} save={size(2)} each={each(2)} />
    </Row>
  );
  return (
    <Row label="Scale">
      <Pair>
        <NumField label="Scale across" value={w * 100} mixed={scale.mixed} prefix="W" unit="%" max={1000} more={more} save={size(0)} each={each(0)} />
        <NumField label="Scale down" value={h * 100} mixed={scale.mixed} prefix="H" unit="%" max={1000} more={more} save={size(1)} each={each(1)} />
      </Pair>
    </Row>
  );
});
const shiftOf = (v: string): string[] => (!v || v === "none" ? ["0px", "0px"] : ((w) => [w[0] ?? "0px", w[1] ?? "0px", ...w.slice(2)])(splitTop(v, " ")));
const TRANSLATE = ["translate"] as const;
const shifted = (i: 0 | 1, none: string | null): Plan => (v, now) => {
  const to = shiftOf(now.translate ?? "");
  to[i] = v ?? "0px";
  return { translate: to.every((x) => parseLen(x)?.n === 0) ? none : to.join(" ") };
};
const HALF = [(now: Styles) => shiftOf(now.translate ?? "")[0]!, (now: Styles) => shiftOf(now.translate ?? "")[1]!] as const;
const SHIFT = { rest: [shifted(0, null), shifted(1, null)], state: [shifted(0, "none"), shifted(1, "none")] } as const;
const ShiftRow = memo(function ShiftRow({ shift }: { shift: Val }) {
  const plan = SHIFT[useDesk().ed().state ? "state" : "rest"];
  const [x, y] = shiftOf(shift.css);
  const at = (css: string): Val => ({ css, set: shift.set, mixed: shift.mixed });
  return (
    <Row label="Shift">
      <Pair>
        <LengthField label="Shift across" props={TRANSLATE} plan={plan[0]} own={HALF[0]} val={at(x!)} prefix="X" />
        <LengthField label="Shift down" props={TRANSLATE} plan={plan[1]} own={HALF[1]} val={at(y!)} prefix="Y" />
      </Pair>
    </Row>
  );
});
/** Its lean and tilt, which CSS keeps in one list: only the part asked for is changed, the rest of it stays as it was written. */
const LeanRows = memo(function LeanRows({ lean, tilt }: { transform: Val; lean: boolean; tilt: boolean }) {
  const desk = useDesk();
  const none = desk.ed().state ? "none" : null;
  const list = (s: Styles) => readMoves(s.transform ?? "") ?? [];
  const of = (fn: Parameters<typeof leanOf>[1]) => each(desk, (s) => leanOf(list(s), fn));
  const put = (label: string, fn: (l: Move[], n: number) => Move[], usual = 0) => (n: number | null, merge?: string) =>
    desk.change(label, (_, now): Patch => (readMoves(now.transform ?? "") ? { transform: writeMoves(fn(list(now), n ?? usual)) ?? none } : {}), { merge });
  const more = (label: string, read: (l: Move[]) => number | null, fn: (l: Move[], n: number) => Move[]) => (by: (n: number) => number) =>
    desk.change(label, (_, now): Patch => {
      const l = readMoves(now.transform ?? "");
      const was = l && read(l);
      return l && was !== null ? { transform: writeMoves(fn(l, by(was))) ?? none } : {};
    });
  const field = (label: string, prefix: string, fn: "skewX" | "skewY" | "rotateX" | "rotateY") => {
    const v = of(fn);
    const most = fn.startsWith("skew") ? 85 : 180;
    const bend = (l: Move[], n: number) => (fn === "skewX" || fn === "skewY" ? setLean(l, fn, n) : setTilt(l, fn, n));
    return <NumField label={label} prefix={prefix} value={v.value ?? 0} mixed={v.mixed} quiet={!v.value} unit="°" min={-most} max={most} save={put(label, bend)} each={more(label, (l) => leanOf(l, fn), bend)} />;
  };
  const depth = each(desk, (s) => depthOf(list(s)));
  const tilted = !!of("rotateX").value || !!of("rotateY").value || of("rotateX").mixed || of("rotateY").mixed;
  return (
    <>
      {lean && (
        <Row label="Lean">
          <Pair>
            {field("Lean across", "X", "skewX")}
            {field("Lean down", "Y", "skewY")}
          </Pair>
        </Row>
      )}
      {tilt && (
        <>
          <Row label="Tilt">
            <Pair>
              {field("Tilt across", "X", "rotateY")}
              {field("Tilt down", "Y", "rotateX")}
            </Pair>
          </Row>
          {(tilted || depth.value) && <NumberRow label="Depth" value={depth.value ?? DEPTH} quiet={!depth.value} mixed={depth.mixed} unit="px" min={50} max={5000} step={10} save={put("Depth", (l, n) => setDepth(l, n), DEPTH)} each={more("Depth", depthOf, (l, n) => setDepth(l, n))} />}
        </>
      )}
    </>
  );
});

// ── The point it turns about ──

const AT: Record<Place, string> = { start: "0%", center: "50%", end: "100%" };
const placeAt = (v: string): Place | null => (Object.keys(AT) as Place[]).find((k) => AT[k] === v || (k === "start" && v === "0")) ?? null;
const ORIGIN = ["transform-origin"] as const;
function PivotRow({ origin }: { origin: Val }) {
  const desk = useDesk();
  // What the board measures is in pixels of this size; only what was said is worth reading.
  const o = readOrigin(origin.set || desk.ed().state ? (each(desk, (s) => s["transform-origin"] ?? "").value ?? "") : "");
  const [x, y] = [placeAt(o.x), placeAt(o.y)];
  const put = (to: { x?: string; y?: string }, merge?: string) =>
    desk.change("Pivot", (_, now) => ({ "transform-origin": writeOrigin({ ...readOrigin(now["transform-origin"] ?? ""), ...to }) ?? (desk.ed().state ? "50% 50%" : null) }), { merge });
  /** Each of several goes on from its own point. */
  const plan = (axis: "x" | "y"): Plan => (v, now) => ({ "transform-origin": writeOrigin({ ...readOrigin(now["transform-origin"] ?? ""), [axis]: v ?? "50%" }) ?? (desk.ed().state ? "50% 50%" : null) });
  const field = (axis: "x" | "y"): ReactNode => <LengthField label={axis === "x" ? "Pivot across" : "Pivot down"} props={ORIGIN} prefix={axis.toUpperCase()} unit="%" plain val={{ css: o[axis], set: origin.set, mixed: origin.mixed }} plan={plan(axis)} own={(now) => readOrigin(now["transform-origin"] ?? "")[axis]} />;
  return (
    <Row label="Pivot">
      <Opener label="Pivot" text={origin.mixed ? "Mixed" : x && y ? placeName(x, y) : `${o.x} ${o.y}`} quiet={!origin.set}>
        {() => (
          <>
            <Row label="Place">
              <Pad label="The point it turns about" x={x} y={y} pick={(h, v, merge) => put({ x: AT[h], y: AT[v] }, merge)} />
            </Row>
            <Row label="Exactly">
              <Pair>
                {field("x")}
                {field("y")}
              </Pair>
            </Row>
          </>
        )}
      </Opener>
    </Row>
  );
}

// ── The section ──

type Bend = "scale" | "shift" | "lean" | "tilt" | "pivot";
export function PositionSection({ look, target, kind }: { look: Look; target: Target; kind: Kind }) {
  const desk = useDesk();
  const ed = desk.ed();
  const { state } = ed;
  const [opened, open] = useOpened(targetKey(target));
  const pos = valOf(look, "position");
  const set = (ps: readonly string[]) => ps.some((p) => valOf(look, p).set);
  const inner = inDrawing(target);
  const free = !pos.mixed && isPlaced(pos.css);
  const flow = shared(target.nodes.map((n) => parentFlow(target, n.id, desk.css))).value;
  const held = pos.mixed || (!!pos.css && pos.css !== "static");
  const said = (p: string) => ((v) => v.mixed || (!!v.css && v.css !== "none"))(valOf(look, p));
  const moves = target.nodes.map((n) => readMoves(styleIn(n, state).transform ?? ""));
  const odd = moves.some((m) => !m);
  const leans = moves.some((m) => m && (leanOf(m, "skewX") || leanOf(m, "skewY")));
  const tilts = moves.some((m) => m && (leanOf(m, "rotateX") || leanOf(m, "rotateY") || depthOf(m)));
  const shows = {
    // "relative" with nothing moved is only there for what is placed in it, and says nothing about this one.
    kind: opened("kind") || pos.mixed || /^(absolute|fixed|sticky)$/.test(pos.css) || (pos.css === "relative" && set([...INSET, "z-index"])),
    // A layer counts on what is out of its place, and on anything in a row, a column or a grid.
    layer: (held || (flow !== undefined && flow !== "free")) && (opened("layer") || set(["z-index"])),
    scale: opened("scale") || target.nodes.some((n) => ((s) => !s || s.slice(0, 2).some((v) => Math.abs(v) !== 1))(scaleOf(styleIn(n, state).scale ?? ""))),
    shift: opened("shift") || said("translate"),
    lean: !odd && (opened("lean") || leans),
    tilt: !odd && (opened("tilt") || tilts),
    pivot: opened("pivot") || valOf(look, "transform-origin").set,
  };
  // Left and top are its X and Y. What sticks says where it does, which is no place of its own.
  const four = opened("edges") || pos.css === "sticky";
  const edges = !held ? [] : four ? [0, 1, 2, 3] : [1, 2].filter((i) => ((v) => v.set && v.css !== "auto")(valOf(look, INSET[i]!)));
  const layer = valOf(look, "z-index");
  const setLayer = useCallback((n: number | null, merge?: string) => desk.change("Layer", n === null ? without(desk, { "z-index": "auto" }) : { "z-index": String(Math.round(n)) }, { merge }), [desk]);
  const place = useCallback((v: string) => placeAs(desk, v), [desk]);
  /** Taking one off in a state says it is straight there. */
  const bend = (label: string, row: Bend, off: (s: Styles) => Patch, divider?: boolean) => addItem(label, shows[row], (on) => (open(row, on), on || desk.change(label, (_, now) => off(now))), divider);
  const none = state ? "none" : null;
  const straight = (...fns: ("skewX" | "skewY" | "rotateX" | "rotateY")[]) => (s: Styles): Patch => {
    const list = fns.reduce((l, fn) => setLean(l, fn, 0), readMoves(s.transform ?? "") ?? []);
    return { transform: writeMoves(fns[0] === "rotateX" ? setDepth(list, null) : list) ?? none };
  };
  const items = useLatest((): DropdownMenuItem[] => [
    ...(inner ? [] : [addItem("Position", shows.kind, (on) => (open("kind", on), on || placeAs(desk, "static")))]),
    ...(held ? [addItem("Four edges", four, (on) => open("edges", on))] : []),
    ...(held || (flow && flow !== "free") ? [addItem("Layer", shows.layer, (on) => (open("layer", on), on || setLayer(null)))] : []),
    bend("Scale", "scale", (s) => ({ scale: sayScale((scaleOf(s.scale ?? "") ?? [1, 1]).map((v) => Math.sign(v) || 1)) ?? none }), true),
    bend("Shift", "shift", () => ({ translate: none })),
    { ...bend("Lean", "lean", straight("skewX", "skewY")), disabled: odd },
    { ...bend("Tilt", "tilt", straight("rotateX", "rotateY")), disabled: odd },
    bend("Pivot", "pivot", () => ({ "transform-origin": state ? "50% 50%" : null })),
  ]);
  return (
    <Section
      title="Position"
      add={
        <span className="dzb-heads">
          {!state && !inner && target.nodes.every((n) => target.parents.get(n.id)) && <Tool size="sm" label={free ? "Back in the flow" : "Place freely"} pressed={free} icon={<PinIcon size={14} strokeWidth={1.6} />} onClick={() => placeAs(desk, free ? "static" : "absolute")} />}
          <AddMenu label="Add to position" items={items} />
        </span>
      }
    >
      {!state && <ArrangeRow target={target} />}
      {!inner && <PlaceRow target={target} measured={ed.measured} />}
      <TurnRow vals={some(look, TURNED)} />
      {free && <PinRow target={target} picture={kind.picture} />}
      {shows.kind && <PickRow label="Position" value={pos.css || "static"} mixed={pos.mixed} options={POSITIONS} pick={place} />}
      {edges.length > 0 && <EdgesRow vals={look} edges={edges} />}
      {(shows.layer || (shows.kind && held)) && <NumberRow label="Layer" value={Number(layer.css) || 0} quiet={!layer.set} mixed={layer.mixed} min={-999} max={9999} save={setLayer} />}
      {shows.scale && <ScaleRow scale={valOf(look, "scale")} />}
      {shows.shift && <ShiftRow shift={valOf(look, "translate")} />}
      {(shows.lean || shows.tilt) && <LeanRows transform={valOf(look, "transform")} lean={shows.lean} tilt={shows.tilt} />}
      {shows.pivot && <PivotRow origin={valOf(look, "transform-origin")} />}
    </Section>
  );
}
