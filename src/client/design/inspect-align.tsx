/**
 * How what is inside lines up, in the right panel: nine places in one look, the space between beside them, and stretching or the
 * words' own line under the label. A space can be a number, a negative one that lets things overlap, or whatever is left over.
 */
import { memo, useCallback, useMemo, type ReactNode } from "react";
import { AArrowDownIcon, StretchHorizontalIcon, StretchVerticalIcon } from "lucide-react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import type { DesignDoc } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { mark, MARK, ONE, Pad, SPACE, Tool, type Place } from "./inspect-bits.js";
import { canOverlap, readOrder, readOverlap, setOrder, setOverlap } from "./inspect-box.js";
import { numberOf, oneVal, useBook, useDesk, valOf, type Look, type Target, type Val } from "./inspect-desk.js";
import { ChoiceRow, LengthField, type Choice } from "./inspect-fields.js";
import { longhands, patchFor, shared, writeLen, type Flow, type Patch } from "./inspect-values.js";
import { readSum } from "./many.js";

/** Which property lines things up across, and which up and down. */
export const axes = (flow: Flow) => (flow === "row" ? { x: "justify-content", y: "align-items" } : flow === "grid" ? { x: "justify-items", y: "align-items" } : { x: "align-items", y: "justify-content" });
/** start, center, end, stretch, baseline or a way of spreading, however it was written. */
export const plain = (v: string): string => {
  // Newer Chromes answer "flow-end" for what was written "flex-end".
  const s = v.replace(/^(safe|unsafe|first)\s+/, "").replace(/^(flex|flow)-/, "");
  return s === "left" || s === "self-start" ? "start" : s === "right" || s === "self-end" ? "end" : s;
};
export const said = (v: string, flow: Flow) => (flow === "grid" || v === "center" || v === "stretch" || v === "baseline" ? v : `flex-${v}`);
const SPREADS = ["between", "around", "evenly"] as const;
const spreadOf = (v: string): string | null => /^space-(between|around|evenly)$/.exec(v)?.[1] ?? null;
const turned = (p: Place): Place => (p === "start" ? "end" : p === "end" ? "start" : p);
export const GAPS = ["row-gap", "column-gap"] as const;

const Places = memo(function Places({ flow, x, y, back, quiet, mixed }: { flow: Flow; x: string; y: string; back: boolean; quiet: boolean; mixed: boolean }) {
  const desk = useDesk();
  const main = flow === "row" ? "x" : flow === "column" ? "y" : null;
  /** What the browser does with nothing said is the start, stretched or not. */
  const spot = (v: string, axis: "x" | "y"): Place | null => {
    const at = /^(center|end)$/.test(v) ? (v as Place) : /^(start|normal|stretch|baseline|)$/.test(v) ? "start" : null;
    return at && back && axis === main ? turned(at) : at;
  };
  const [px, py] = mixed ? [null, null] : [spot(x, "x"), spot(y, "y")];
  const spread = main && spreadOf(main === "x" ? x : y) ? main : null;
  const pick = useCallback(
    (h: Place, v: Place, merge?: string) => {
      const at = axes(flow);
      const to: Patch = {};
      // Spread along the way they flow, there is only the other way to choose. One that stays where it was keeps being stretched.
      if (h !== px && spread !== "x") to[at.x] = said(back && main === "x" ? turned(h) : h, flow);
      if (v !== py && spread !== "y") to[at.y] = said(back && main === "y" ? turned(v) : v, flow);
      if (Object.keys(to).length) desk.change("Align", to, { merge });
    },
    [desk, flow, px, py, spread, back, main],
  );
  return <Pad label="Where what is inside sits" x={px} y={py} all={spread} quiet={quiet} pick={pick} />;
});

/** The space between, in one way. With `spread`, the property that shares out what is left over, it can be that too. */
const Gap = memo(function Gap({ label, props, spread, val, prefix, under, full }: { label: string; props: readonly string[]; spread: string | null; val: Val; prefix: ReactNode; under: boolean; full?: boolean }) {
  const desk = useDesk();
  const book = useBook();
  const put = useCallback(
    (v: string | null, merge?: string) => {
      const ids = desk.target().nodes.map((n) => n.id);
      const { state } = desk.ed();
      const word = v === "auto" ? "between" : SPREADS.find((w) => w === v);
      const patch: Patch = word ? { [spread!]: `space-${word}` } : { ...Object.fromEntries(props.map((p) => [p, v?.startsWith("-") ? null : v])), ...(spread && val.css && SPREADS.includes(val.css as "between") ? { [spread]: null } : {}) };
      const pulled = !!v?.startsWith("-");
      if (state || !(pulled || desk.target().nodes.some((n) => readOverlap(n) !== null))) return desk.change("Space between", patch, { merge });
      desk.edit("Space between", (doc: DesignDoc) => ids.reduce((d, id) => ((n) => (n ? setOverlap(setStyle(d, [id], patchFor(n.style, patch)), id, pulled ? v : null) : d))(nodeIn(d, id)), doc), merge);
    },
    [desk, props, spread, val.css],
  );
  /** Those that overlap by different much go on from how far each does. */
  const each = useCallback(
    (typed: string) => {
      const s = val.mixed && !desk.ed().state && desk.target().nodes.some((n) => readOverlap(n) !== null) && readSum(typed, { share: true });
      if (!s) return false;
      const to = new Map(desk.target().nodes.map((n) => [n.id, ((l) => writeLen({ n: Math.round(s.by(l.n) * 1000) / 1000, unit: l.unit || "px" }))(numberOf(readOverlap(n) ?? longhands(n.style)[props[0]!] ?? "", book, "px", desk.css(n.id)?.[props[0]!]))]));
      desk.edit("Space between", (doc: DesignDoc) =>
        [...to].reduce((d, [id, v]) => ((n, pulled) => (n ? setOverlap(setStyle(d, [id], patchFor(n.style, Object.fromEntries(props.map((p) => [p, pulled ? null : v])))), id, pulled ? v : null) : d))(nodeIn(d, id), v.startsWith("-")), doc),
      );
      return true;
    },
    [desk, book, props, val.mixed],
  );
  const more = useMemo<DropdownMenuItem[]>(() => {
    if (!spread) return [];
    const now = SPREADS.find((w) => w === val.css);
    return [
      { label: "A set space", checked: !now, onSelect: () => now && put("8px") },
      ...SPREADS.map((w) => ({ label: `Space ${w}`, checked: now === w, onSelect: () => put(w) })),
    ];
  }, [spread, val.css, put]);
  // A word needs the arrow's room, and dragging has no number to change.
  return <LengthField label={label} props={props} val={val} prefix={SPREADS.includes(val.css as "between") ? undefined : prefix} min={under ? undefined : 0} words={spread ? WORDS : undefined} kinds={SPACE} more={more} put={put} each={each} full={full} />;
});
const WORDS = [...SPREADS, "auto"] as const;

const ORDERS: readonly Choice[] = [
  { value: "first", label: "First" },
  { value: "last", label: "Last" },
];
const OnTop = memo(function OnTop({ value }: { value: string }) {
  const desk = useDesk();
  const pick = useCallback((v: string) => desk.edit("On top", (doc) => desk.target().nodes.reduce((d, n) => setOrder(d, n.id, v as "first"), doc)), [desk]);
  return <ChoiceRow label="On top" name="Which is drawn on top" value={value} choices={ORDERS} pick={pick} />;
});

export function AlignRows({ look, target, flow, wraps, tracked }: { look: Look; target: Target; flow: Flow; wraps: boolean; /** Whether the grid's own tracks leave room to spread out in, across and down. */ tracked: { across: boolean; down: boolean } }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const at = axes(flow);
  const [vx, vy] = [valOf(look, at.x), valOf(look, at.y)];
  const [x, y] = [plain(vx.css), plain(vy.css)];
  const cross = flow === "column" ? "x" : "y";
  const loose = (v: string) => /^(normal|stretch|)$/.test(v);
  const stretched = flow === "grid" ? loose(x) && loose(y) : loose(cross === "x" ? x : y);
  const both = flow === "grid" || wraps;
  const back = !valOf(look, "flex-direction").mixed && valOf(look, "flex-direction").css.endsWith("-reverse") && flow !== "grid";

  const pulls = useMemo(() => (flow === "grid" || state ? null : shared(target.nodes.map((n) => readOverlap(n) ?? ""))), [target, flow, state]);
  const under = useMemo(() => !both && !state && target.nodes.every(canOverlap), [target, both, state]);
  const order = useMemo(() => shared(target.nodes.map((n) => readOrder(n) ?? "")), [target]);
  const over = !!pulls && (pulls.mixed || !!pulls.value);
  /** A gap as its field shows it: how much, how far under each other, or how what is left is shared out. */
  const gap = (val: Val, spread: string | null): Val => {
    const way = spread ? valOf(look, spread) : null;
    const word = way && !way.mixed ? spreadOf(way.css) : null;
    return word ? { css: word, set: way!.set, mixed: false } : over ? { css: pulls!.value ?? "", set: true, mixed: pulls!.mixed } : val;
  };
  // Along the way they flow what is left over is the row's; the other way it is what is left between its lines.
  const [across, down] = flow === "grid" ? [tracked.across ? "justify-content" : null, tracked.down ? "align-content" : null] : flow === "row" ? ["justify-content", "align-content"] : ["align-content", "justify-content"];
  const one = flow === "column" ? "down" : "across";
  const [ga, gd] = [useSame(gap(both ? valOf(look, "column-gap") : single(look, flow), one === "across" || both ? across : down)), useSame(gap(both ? valOf(look, "row-gap") : NONE, down))];
  const setCross = (v: string, off: boolean) => {
    const to = off ? "start" : v;
    desk.change("Align", flow === "grid" && v === "stretch" ? { [at.x]: said(to, flow), [at.y]: said(to, flow) } : { [at[cross]]: said(to, flow) });
  };
  const line = flow !== "column" && y === "baseline";
  return (
    <>
      <div className="dz-row">
        <div className="dzb-under">
          <span className="dz-lab">Align</span>
          <span>
            <Tool size="sm" label="Stretch to fill" pressed={stretched && !vx.mixed && !vy.mixed} icon={flow === "column" ? <StretchHorizontalIcon {...mark} /> : <StretchVerticalIcon {...mark} />} onClick={() => setCross("stretch", stretched)} />
            {flow !== "column" && <Tool size="sm" label="Line up by the words" pressed={line} icon={<AArrowDownIcon {...mark} />} onClick={() => setCross("baseline", line)} />}
          </span>
        </div>
        <div className="dzb-align">
          <Places flow={flow} x={x} y={y} back={back} quiet={!vx.set && !vy.set} mixed={vx.mixed || vy.mixed} />
          <div className="dzb-gaps">
            {both ? (
              <>
                <Gap label="Between columns" props={ONE["column-gap"]!} spread={across} val={ga} prefix={MARK.across} under={false} />
                <Gap label="Between rows" props={ONE["row-gap"]!} spread={down} val={gd} prefix={MARK.down} under={false} />
              </>
            ) : (
              <Gap label="Space between" props={GAPS} spread={one === "across" ? across : down} val={ga} prefix={one === "across" ? MARK.across : MARK.down} under={under} />
            )}
          </div>
        </div>
      </div>
      {(over || order.value === "first") && <OnTop value={order.mixed ? "" : (order.value ?? "")} />}
    </>
  );
}
const NONE: Val = { css: "", set: false, mixed: false };
/** With one line there is one space that shows, whatever the other says. */
const single = (look: Look, flow: Flow): Val => {
  const v = valOf(look, flow === "column" ? "row-gap" : "column-gap");
  return v.css || v.mixed ? v : oneVal(look, GAPS);
};
/** The same object while it holds the same, so its field holds still. */
function useSame(v: Val): Val {
  return useMemo(() => v, [v.css, v.set, v.mixed]); // eslint-disable-line react-hooks/exhaustive-deps
}
