/**
 * A grid, in the right panel: its columns and rows, each a track that can be added, taken away, moved and sized; a small picker of so
 * many by so many; which way it fills; and, for something in one, which column and row it is in and how many it takes up.
 */
import { memo, useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDownIcon, ArrowRightIcon, PlusIcon, SquareStackIcon, TableIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import type { SelectOption } from "@/components/affect/select";
import { Tooltip } from "@/components/affect/tooltip";
import type { TokenKind } from "../../design-model.js";
import { glyph, ONE, SIZE_KINDS, Tool, without } from "./inspect-bits.js";
import { countTracks, readSpot, readTracks, sayTracks, trackAs, writeSpot, writeTracks, type Spot, type Track } from "./inspect-box.js";
import { styleIn, useDesk, valOf, type Look, type Target } from "./inspect-desk.js";
import { ChoiceRow, LengthField, NumField, Pair, Pick, Row, type Choice } from "./inspect-fields.js";
import { moved, Opener, StackRows } from "./inspect-stack.js";
import { num, parseLen, shared, splitTop } from "./inspect-values.js";

type Way = "columns" | "rows";
const PROP = { columns: "grid-template-columns", rows: "grid-template-rows" } as const;
const NAME = { columns: "Columns", rows: "Rows" } as const;
const ONE_OF = { columns: "column", rows: "row" } as const;
const MOST = 24;
/** A new column shares the width. A new row is as high as what is in it, since a page mostly has no height to share. */
export const FRESH: Record<Way, Track> = { columns: { kind: "share", n: 1 }, rows: { kind: "hug", css: "auto" } };

/** What the design says of the tracks: only that, since what the board measures counts those nobody set as well. */
const saidOf = (target: Target, state: Parameters<typeof styleIn>[1], way: Way) => shared(target.nodes.map((n) => styleIn(n, state)[PROP[way]] ?? ""));
export function tracksOf(target: Target, state: Parameters<typeof styleIn>[1], way: Way): { list: Track[] | null; mixed: boolean } {
  const css = saidOf(target, state, way);
  return css.mixed ? { list: [], mixed: true } : { list: readTracks(css.value ?? ""), mixed: false };
}
/** Whether a grid is all used up by its own tracks, so there is nothing left to spread out. */
export const spreads = (list: Track[] | null): boolean => !list?.some((t) => t.kind === "share" || ((t.kind === "range" || t.kind === "fits") && t.max.endsWith("fr")));

// ── One track ──

const KINDS: SelectOption[] = [
  { value: "share", label: "Share" },
  { value: "fixed", label: "Fixed" },
  { value: "hug", label: "Hug" },
  { value: "range", label: "Range" },
];
const FITS: SelectOption = { value: "fits", label: "As fits" };
const LEAST = ["auto", "min-content", "max-content"] as const;
/** The most a track may be can be a share too, which no other length can: "1fr". */
const readMost = (typed: string): string | null => (/^\s*[\d.]+\s*fr\s*$/i.test(typed) ? typed.replace(/\s/g, "").toLowerCase() : null);
const SIZES: readonly TokenKind[] = SIZE_KINDS;
const none: readonly string[] = [];

const TrackField = memo(function TrackField({ name, track, came, only, save }: { name: string; track: Track; came: string; only: boolean; save: (t: Track, merge?: string) => void }) {
  const len = (label: string, css: string, prefix: string | undefined, put: (v: string) => Track, most?: boolean) => (
    <LengthField label={`${name} ${label}`} props={none} val={{ css, set: true, mixed: false }} prefix={prefix} min={0} plain kinds={SIZES} words={LEAST} take={most ? readMost : undefined} put={(v, merge) => v && save(put(v), merge)} />
  );
  const kinds = useMemo(() => (only ? [...KINDS, FITS] : KINDS), [only]);
  return (
    <div className="dzb-track">
      <Pair>
        <Pick label={`${name} kind`} value={track.kind} options={kinds} pick={(k) => save(trackAs(track, k as Track["kind"], came))} />
        {track.kind === "share" ? (
          <NumField label={`${name} shares`} value={track.n} min={0.1} max={99} step={0.5} unit={came ? sayPx(came) : ""} save={(n, merge) => save({ ...track, n: n ?? 1 }, merge)} />
        ) : track.kind === "fixed" ? (
          len("size", track.css, undefined, (css) => ({ kind: "fixed", css }))
        ) : track.kind === "hug" ? (
          <span className="dzb-came">{came ? sayPx(came) : ""}</span>
        ) : (
          len("least", track.min, undefined, (min) => ({ ...track, min }))
        )}
      </Pair>
      {(track.kind === "range" || track.kind === "fits") && (
        <Pair>
          <span className="dzb-came">at most</span>
          {len("most", track.max, undefined, (max) => ({ ...track, max }), true)}
        </Pair>
      )}
    </div>
  );
});
const sayPx = (v: string) => ((l) => (l ? `${num(l.n, 0)}px` : ""))(parseLen(v));

/** Every track of one kind, in the card its row opens. */
function TracksCard({ way, target, flows }: { way: Way; target: Target; flows: string }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const { list } = tracksOf(target, state, way);
  const came = splitTop(desk.css(target.nodes[0]?.id ?? "")?.[PROP[way]] ?? "", " ").filter((v) => v !== "none");
  const one = ONE_OF[way];
  const put = (next: readonly Track[], merge?: string) => desk.change(NAME[way], { [PROP[way]]: writeTracks(next) }, { merge });
  const all = list ?? [];
  // With "as many as fit" among them, what was measured isn't one for one with what is listed.
  const plain = !all.some((t) => t.kind === "fits");
  // Those nobody listed come the way the grid fills up.
  const more = flows.startsWith("column") === (way === "columns");
  return (
    <div className="dzb-tracks">
      {!list && <p className="dz-note">Written by hand. Adding one starts again.</p>}
      <StackRows
        move={(from, to) => put(moved(all, from, to))}
        rows={all.map((t, i) => {
          const name = `${one[0]!.toUpperCase()}${one.slice(1)} ${i + 1}`;
          return {
            label: String(i + 1),
            name,
            remove: () => put(all.filter((_, j) => j !== i)),
            node: <TrackField name={name} track={t} came={plain ? (came[i] ?? "") : ""} only={all.length === 1} save={(next, merge) => put(all.map((x, j) => (j === i ? next : x)), merge && `track-${way}-${i}-${merge}`)} />,
          };
        })}
      />
      <Button size="sm" variant="secondary" icon={<PlusIcon size={14} strokeWidth={1.6} />} disabled={all.length >= MOST} onClick={() => put(countTracks(all, all.length + 1, FRESH[way]))}>
        Add a {one}
      </Button>
      {more && (
        <Row label="Others">
          <LengthField label={`Other ${way}`} props={ONE[`grid-auto-${way}`]!} val={{ css: shared(target.nodes.map((n) => styleIn(n, state)[`grid-auto-${way}`] ?? "auto")).value ?? "", set: target.nodes.some((n) => styleIn(n, state)[`grid-auto-${way}`]), mixed: shared(target.nodes.map((n) => styleIn(n, state)[`grid-auto-${way}`] ?? "auto")).mixed }} min={0} plain kinds={SIZES} words={LEAST} />
        </Row>
      )}
    </div>
  );
}

/** Drawn again as the board measures: its card says what each came to. */
function TrackRow({ way, target, flows }: { way: Way; target: Target; flows: string }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const { list, mixed } = tracksOf(target, state, way);
  const { save, each } = useMemo(() => {
    const put = (of: (was: number) => number | null, merge?: string) =>
      desk.change(
        NAME[way],
        (one, now) => {
          const was = readTracks(now[PROP[way]] ?? "") ?? [];
          const n = of(was.length);
          return n ? { [PROP[way]]: writeTracks(countTracks(was, n, FRESH[way])) } : without(desk, { [PROP[way]]: "none" })(one);
        },
        { merge },
      );
    return { save: (n: number | null, merge?: string) => put(() => n, merge), each: (by: (n: number) => number) => put((was) => Math.round(by(was))) };
  }, [desk, way]);
  return (
    <Row label={NAME[way]}>
      <div className="dzb-count">
        <NumField label={NAME[way]} value={list?.length ?? 0} said={list?.length ? undefined : list ? "Auto" : "Own"} quiet={!list?.length} mixed={mixed} max={MOST} save={save} each={each} />
        <Opener label={`Each ${ONE_OF[way]}`} text={mixed ? "Mixed" : sayTracks(list)} quiet={!list?.length}>
          {() => <TracksCard way={way} target={target} flows={flows} />}
        </Opener>
      </div>
    </Row>
  );
}

const FILLS: readonly Choice[] = [
  { value: "row", label: "Row by row", icon: <ArrowRightIcon {...glyph} /> },
  { value: "column", label: "Column by column", icon: <ArrowDownIcon {...glyph} /> },
];
export function GridRows({ target, look }: { target: Target; look: Look }) {
  const desk = useDesk();
  const flow = valOf(look, "grid-auto-flow");
  const flows = flow.css || "row";
  const [way, dense] = [flows.startsWith("column") ? "column" : "row", /\bdense\b/.test(flows)];
  const set = (to: string, packed: boolean) => {
    const v = [to === "row" && packed ? "" : to, packed ? "dense" : ""].filter(Boolean).join(" ");
    desk.change("Fills", v === "row" ? without(desk, { "grid-auto-flow": "row" }) : { "grid-auto-flow": v });
  };
  return (
    <>
      <TrackRow way="columns" target={target} flows={flows} />
      <TrackRow way="rows" target={target} flows={flows} />
      <ChoiceRow label="Fills" name="Which way it fills" value={flow.mixed ? "" : way} quiet={!flow.set} choices={FILLS} pick={(v) => set(v, dense)} end={<Tool label="Fill the holes" pressed={dense} icon={<SquareStackIcon {...glyph} />} onClick={() => set(way, !dense)} />} />
    </>
  );
}

// ── So many by so many ──

const ACROSS = 8;
const DOWN = 6;
/** A little grid to point at: this many columns by this many rows. The arrow keys go over it, Enter takes it. */
export const GridPicker = memo(function GridPicker({ columns, rows }: { columns: number; rows: number }) {
  const desk = useDesk();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<[number, number]>([2, 1]);
  const box = useRef<HTMLDivElement>(null);
  const show = () => (setAt([Math.min(ACROSS, columns || 1), Math.min(DOWN, rows || 1)]), setOpen(!open));
  const take = (c: number, r: number) => {
    setOpen(false);
    const now = (s: Record<string, string>, way: Way) => readTracks(s[PROP[way]] ?? "") ?? [];
    desk.change("Grid", (_, s) => ({
      [PROP.columns]: writeTracks(countTracks(now(s, "columns"), c, FRESH.columns)),
      [PROP.rows]: r > 1 || now(s, "rows").length ? writeTracks(countTracks(now(s, "rows"), r, FRESH.rows)) : null,
    }));
  };
  const move = (e: KeyboardEvent) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    const to: [number, number] = [Math.min(ACROSS, Math.max(1, at[0] + by[0]!)), Math.min(DOWN, Math.max(1, at[1] + by[1]!))];
    setAt(to);
    box.current?.querySelectorAll("button")[(to[1] - 1) * ACROSS + to[0] - 1]?.focus();
  };
  return (
    <span className="dz-pad-at">
      <Tooltip content="Columns by rows" disabled={open}>
        <IconButton size="md" title="" label="Pick columns by rows" aria-haspopup="dialog" aria-expanded={open} icon={<TableIcon {...glyph} />} onClick={show} />
      </Tooltip>
      <Popover open={open} onClose={() => setOpen(false)} side="bottom" align="end" width={208} aria-label="Columns by rows">
        {open && (
          <div className="dzb-picker">
            <div ref={box} role="group" aria-label="Columns by rows" onKeyDown={move}>
              {Array.from({ length: ACROSS * DOWN }, (_, i) => {
                const [c, r] = [(i % ACROSS) + 1, Math.floor(i / ACROSS) + 1];
                const here = c === at[0] && r === at[1];
                return <button key={i} type="button" autoFocus={here} tabIndex={here ? 0 : -1} aria-label={`${c} by ${r}`} data-on={(c <= at[0] && r <= at[1]) || undefined} onPointerEnter={() => setAt([c, r])} onClick={() => take(c, r)} />;
              })}
            </div>
            <span aria-hidden>
              {at[0]} × {at[1]}
            </span>
          </div>
        )}
      </Popover>
    </span>
  );
});

// ── Something in a grid ──

const LINE = { columns: ["grid-column-start", "grid-column-end"], rows: ["grid-row-start", "grid-row-end"] } as const;
/** Which column (or row) it is in and how many it takes up. */
const SpotRow = memo(function SpotRow({ way, target }: { way: Way; target: Target }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const [a, b] = LINE[way];
  const spots = target.nodes.map((n) => ((s) => readSpot(s[a] ?? "", s[b] ?? ""))(styleIn(n, state)));
  const [start, span] = [shared(spots.map((s) => (s ? s.start : "own"))), shared(spots.map((s) => (s ? s.span : "own")))];
  const one = ONE_OF[way];
  const name = NAME[way].slice(0, -1);
  const put = useCallback(
    (to: (s: Spot) => Spot, merge?: string) =>
      desk.change(
        name,
        (_, now) => writeSpot(to(readSpot(now[a] ?? "", now[b] ?? "") ?? { start: null, span: 1 }), one, state ? "auto" : null),
        { merge },
      ),
    [desk, name, one, a, b, state],
  );
  const all = span.value === "all";
  const more = useMemo<DropdownMenuItem[]>(() => [{ label: way === "columns" ? "Right across" : "All the way down", type: "checkbox", checked: all, onSelect: () => put(() => (all ? { start: null, span: 1 } : { start: 1, span: "all" })) }], [way, all, put]);
  const said = (v: unknown, bare: string) => (v === "own" ? "Own" : v === null ? "Auto" : v === "all" ? bare : undefined);
  return (
    <Row label={name}>
      <Pair>
        <NumField label={name} prefix="At" value={typeof start.value === "number" ? start.value : 0} said={said(start.value ?? null, "")} mixed={start.mixed} quiet={typeof start.value !== "number"} max={99} save={(n, merge) => put((s) => ({ start: n || null, span: s.span === "all" ? 1 : s.span }), merge && `at-${way}`)} each={(by) => put((s) => (s.start ? { ...s, start: Math.round(by(s.start)) || null } : s))} />
        <NumField label={`${name}s it takes up`} prefix="Span" value={typeof span.value === "number" ? span.value : 1} said={said(span.value ?? 1, "All")} mixed={span.mixed} quiet={span.value === 1} min={1} max={99} more={more} save={(n, merge) => put((s) => ({ start: s.span === "all" ? null : s.start, span: n ?? 1 }), merge && `span-${way}`)} each={(by) => put((s) => (s.span === "all" ? s : { ...s, span: Math.max(1, Math.round(by(s.span))) }))} />
      </Pair>
    </Row>
  );
});
export const SpotRows = ({ target }: { target: Target }) => (
  <>
    <SpotRow way="columns" target={target} />
    <SpotRow way="rows" target={target} />
  </>
);
