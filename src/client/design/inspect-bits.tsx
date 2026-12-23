/** What Position, Layout and Appearance share: the marks in their fields, four sides in two fields or four, nine places in one look. */
import { memo, useCallback, useMemo, useRef, type KeyboardEvent, type ReactNode } from "react";
import { MoveHorizontalIcon, MoveVerticalIcon, PanelBottomIcon, PanelLeftIcon, PanelRightIcon, PanelTopIcon } from "lucide-react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Tooltip } from "@/components/affect/tooltip";
import type { DNode, TokenKind } from "../../design-model.js";
import { readSides } from "./inspect-box.js";
import { oneVal, useDesk, valOf, type Desk, type Look, type Target } from "./inspect-desk.js";
import { Glyph, LengthField, Pair, Row } from "./inspect-fields.js";
import { INSET, longhands, MARGIN, PADDING, RADIUS, type Patch, type Styles, type TokenBook } from "./inspect-values.js";
import "./inspect-box.css";

// ── Values ──

/** The same list each time, so a field that takes one property holds still. */
export const ONE: Record<string, readonly string[]> = Object.fromEntries([...PADDING, ...MARGIN, ...RADIUS, ...INSET, "min-width", "min-height", "max-width", "max-height", "row-gap", "column-gap", "grid-auto-rows", "grid-auto-columns", "flex-basis"].map((p) => [p, [p]]));
/** Drawn again only when a value it was given is another one: `vals` is made new each time, its values are not. */
export function sameVals<P extends { vals: Look }>(a: P, b: P): boolean {
  const keys = Object.keys(b) as (keyof P)[];
  return keys.length === Object.keys(a).length && keys.every((k) => (k === "vals" ? Object.keys(b.vals).every((p) => a.vals[p] === b.vals[p]) : a[k] === b[k]));
}
export const some = (look: Look, props: readonly string[]): Look => Object.fromEntries(props.map((p) => [p, valOf(look, p)]));
/** One element's own sides differ, which is not several elements differing. */
export const differ = (vals: Look, props: readonly string[]) => {
  const v = props.map((p) => valOf(vals, p));
  return !v.some((x) => x.mixed) && v.some((x) => x.css !== v[0]!.css);
};
/** Taken off. In a state, what an element rests with has to be said to be gone: `bare` is how. */
export const without = (desk: Desk, bare: Styles) => (n: DNode): Patch => {
  const rest = desk.ed().state ? longhands(n.style) : null;
  return Object.fromEntries(Object.entries(bare).map(([k, v]) => [k, rest?.[k] ? v : null]));
};
export const NOT_MEASURED = "The board could not be measured. Try again in a moment.";

// ── Marks ──

export const mark = { size: 14, strokeWidth: 1.6 } as const;
export const glyph = { size: 16, strokeWidth: 1.6 } as const;
export const MARK = {
  h: <Glyph name="Left and right"><MoveHorizontalIcon {...mark} /></Glyph>,
  v: <Glyph name="Top and bottom"><MoveVerticalIcon {...mark} /></Glyph>,
  across: <Glyph name="Between columns"><MoveHorizontalIcon {...mark} /></Glyph>,
  down: <Glyph name="Between rows"><MoveVerticalIcon {...mark} /></Glyph>,
};
export const SIDES = [
  { name: "top", mark: <Glyph name="Top"><PanelTopIcon {...mark} /></Glyph> },
  { name: "right", mark: <Glyph name="Right"><PanelRightIcon {...mark} /></Glyph> },
  { name: "bottom", mark: <Glyph name="Bottom"><PanelBottomIcon {...mark} /></Glyph> },
  { name: "left", mark: <Glyph name="Left"><PanelLeftIcon {...mark} /></Glyph> },
] as const;
export const SPACE: readonly TokenKind[] = ["space"];
export const SIZE_KINDS: readonly TokenKind[] = ["size", "space"];
export const AUTO = ["auto"] as const;

/** A small button that is only a picture, with its name as a tip. `no`: why it can't, said in place of it doing nothing. */
export const Tool = memo(function Tool({ label, tip = label, icon, pressed, no, size = "md", onClick }: { label: string; /** Its name with its keys. */ tip?: string; icon: ReactNode; pressed?: boolean; no?: string | null; size?: "sm" | "md"; onClick: () => void }) {
  return (
    <Tooltip content={no ?? tip}>
      <IconButton size={size} title="" label={no ? `${label}. ${no}` : label} pressed={pressed} aria-disabled={!!no || undefined} icon={icon} onClick={() => no || onClick()} />
    </Tooltip>
  );
});

// ── Two fields, or four ──

const X = { padding: [PADDING[3]!, PADDING[1]!], margin: [MARGIN[3]!, MARGIN[1]!] };
const Y = { padding: [PADDING[0]!, PADDING[2]!], margin: [MARGIN[0]!, MARGIN[2]!] };
const PADDED = [X.padding, Y.padding];
const SPREAD = [X.margin, Y.margin];
/** The menu's way to four fields and back. Back from four that differ, those shown as one are set as the first of them. */
export function useEach(name: string, label: string, apart: boolean, groups: readonly (readonly string[])[], open: boolean, setOpen: (open: boolean) => void): DropdownMenuItem[] {
  const desk = useDesk();
  return useMemo<DropdownMenuItem[]>(() => {
    const on = open || apart;
    const alike = (n: Target["nodes"][number], now: Styles): Patch => Object.fromEntries(groups.flatMap((g) => g.map((p) => [p, now[g[0]!] ?? desk.css(n.id)?.[g[0]!] ?? null])));
    return [{ label: name, checked: on, type: "checkbox", onSelect: () => (setOpen(!on), apart && desk.change(label, alike)) }];
  }, [name, label, apart, groups, open, setOpen, desk]);
}
const LIST = " | ";
const four = (min?: number, words?: readonly string[]) => (typed: string, book: TokenBook) => readSides(typed, book, { min, words, kinds: SPACE })?.join(LIST) ?? null;
const TAKES = { padding: four(0), margin: four(undefined, AUTO) };
/** One field of padding or margin. Any of them takes all four: "8 16", "1,2,3,4". */
const SideField = memo(function SideField({ what, label, name, props, val, prefix, more }: { what: "padding" | "margin"; label: string; name: string; props: readonly string[]; val: ReturnType<typeof valOf>; prefix: ReactNode; more: readonly DropdownMenuItem[] }) {
  const desk = useDesk();
  const put = useCallback(
    (v: string | null, merge?: string) => {
      const all = v?.split(LIST);
      const longs = what === "padding" ? PADDING : MARGIN;
      desk.change(label, all?.length === 4 ? Object.fromEntries(longs.map((p, i) => [p, all[i]!])) : Object.fromEntries(props.map((p) => [p, v])), { merge });
    },
    [desk, what, label, props],
  );
  return <LengthField label={name} props={props} val={val} prefix={prefix} kinds={SPACE} more={more} put={put} take={TAKES[what]} {...(what === "padding" ? { min: 0 } : { words: AUTO })} />;
});
/** Padding or margin: across and down, or its four sides once they differ or are asked for. */
export const Sides = memo(function Sides({ label, what, vals, open, setOpen }: { label: string; what: "padding" | "margin"; vals: Look; open: boolean; setOpen: (open: boolean) => void }) {
  const longs = what === "padding" ? PADDING : MARGIN;
  const apart = differ(vals, X[what]) || differ(vals, Y[what]);
  const more = useEach("Each side", label, apart, what === "padding" ? PADDED : SPREAD, open, setOpen);
  if (open || apart)
    return (
      <Row label={label}>
        <div className="dz-pair">
          {SIDES.map((s, i) => (
            <SideField key={s.name} what={what} label={label} name={`${label} ${s.name}`} props={ONE[longs[i]!]!} val={valOf(vals, longs[i]!)} prefix={s.mark} more={more} />
          ))}
        </div>
      </Row>
    );
  return (
    <Row label={label}>
      <Pair>
        <SideField what={what} label={label} name={`${label} left and right`} props={X[what]} val={oneVal(vals, X[what])} prefix={MARK.h} more={more} />
        <SideField what={what} label={label} name={`${label} top and bottom`} props={Y[what]} val={oneVal(vals, Y[what])} prefix={MARK.v} more={more} />
      </Pair>
    </Row>
  );
}, sameVals);

// ── Nine places ──

export type Place = "start" | "center" | "end";
export const PLACES: readonly Place[] = ["start", "center", "end"];
const ROWS_OF = ["Top", "Middle", "Bottom"];
const COLS_OF = ["left", "centre", "right"];
export const placeName = (x: Place, y: Place): string => (x === "center" && y === "center" ? "Centre" : `${ROWS_OF[PLACES.indexOf(y)]} ${COLS_OF[PLACES.indexOf(x)]}`);
/**
 * Nine places in one look, one stop of the Tab key: the arrow keys go from one to the next and pick it. `all`: spread along that way, so
 * the three on that line are one.
 */
export const Pad = memo(function Pad({ label, x, y, all, quiet, pick }: { label: string; x: Place | null; y: Place | null; all?: "x" | "y" | null; quiet?: boolean; pick: (x: Place, y: Place, merge?: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [cx, cy] = [x ? PLACES.indexOf(x) : all === "x" ? 1 : 0, y ? PLACES.indexOf(y) : all === "y" ? 1 : 0];
  const move = (e: KeyboardEvent) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    const cells = [...box.current!.querySelectorAll("button")];
    const i = Math.max(0, cells.indexOf(document.activeElement as HTMLButtonElement));
    const nx = Math.min(2, Math.max(0, (i % 3) + by[0]!));
    const ny = Math.min(2, Math.max(0, Math.floor(i / 3) + by[1]!));
    if (ny * 3 + nx === i) return;
    cells[ny * 3 + nx]?.focus();
    pick(PLACES[nx]!, PLACES[ny]!, "pad");
  };
  return (
    <div ref={box} className="dzb-pad" role="group" aria-label={label} data-quiet={quiet || undefined} onKeyDown={move}>
      {PLACES.flatMap((v, j) =>
        PLACES.map((h, i) => (
          <button
            key={v + h}
            type="button"
            className="dzb-cell"
            aria-label={placeName(h, v)}
            aria-pressed={(x === h || all === "x") && (y === v || all === "y")}
            tabIndex={i === cx && j === cy ? 0 : -1}
            onClick={() => pick(h, v)}
          >
            <span />
          </button>
        )),
      )}
    </div>
  );
});
