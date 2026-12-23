/** The right panel for what isn't one element: a frame's own size, and several things to line up. */
import { memo, useCallback, useRef, type ReactNode } from "react";
import {
  AlignCenterHorizontalIcon, AlignCenterVerticalIcon, AlignEndHorizontalIcon, AlignEndVerticalIcon, AlignHorizontalSpaceAroundIcon, AlignStartHorizontalIcon, AlignStartVerticalIcon, AlignVerticalSpaceAroundIcon, ArrowLeftRightIcon, LayoutGridIcon, MonitorSmartphoneIcon, ScanIcon,
} from "lucide-react";
import { Button } from "@/components/affect/button";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignFrame } from "../../design-model.js";
import { setFrame } from "../../design-ops.js";
import { tidyUp } from "../../design-arrange.js";
import { runCommand, type BoardCommand } from "./commands.js";
import { needs } from "./hand.js";
import { NOT_MEASURED } from "./inspect-bits.js";
import { numberOf, parentFlow, stepped, useBook, useDesk, useScrub, type Desk, type Target } from "./inspect-desk.js";
import { Entry, FieldMenu, NumField, Pair, Row, Section } from "./inspect-fields.js";
import { ScreenPick } from "./inspect-screen.js";
import { alignBoxes, isPlaced, longhands, num, parseLen, readEntry, readSize, shiftChange, spreadBoxes, type AlignTo, type Box, type Flow, type Patch, type Styles } from "./inspect-values.js";
import { keysOn } from "./keys.js";
import { numbered, readSum } from "./many.js";
import { atWidths } from "./screens.js";
import type { Measured } from "./types.js";
import "./inspect-page.css";

// ── A frame ──

const LEAST = 8;
const MOST = 20_000;

type Side = "w" | "h";
/** Each of the frames changed in one step, by what it is now. */
type Put = (label: string, fn: (f: DesignFrame) => Partial<Pick<DesignFrame, "name" | "x" | "y" | Side>>, merge?: string) => void;
const alikeIn = <T,>(all: readonly DesignFrame[], of: (f: DesignFrame) => T): boolean => all.every((f) => of(f) === of(all[0]!));

/** A frame's width or height: a number of pixels, or Hug for as big as what is in it. `came`: how large each came out, for one that hugs. */
const FrameSide = memo(function FrameSide({ side, value, mixed, came, put }: { side: Side; value: number | null; mixed: boolean; came: (f: DesignFrame, side: Side) => number; put: Put }) {
  const desk = useDesk();
  const book = useBook();
  const label = side === "w" ? "Frame width" : "Frame height";
  const save = useCallback((n: number | null, merge?: string) => put(label, () => ({ [side]: n }), merge && `${side}-${merge}`), [put, side, label]);
  const from = useCallback(() => {
    const { frame } = desk.target();
    return frame ? came(frame, side) : 400;
  }, [desk, came, side]);
  const scrub = useScrub({ from, step: 1, min: LEAST, max: MOST, to: (n) => save(n), tap: () => document.getElementById(`dz-frame-${side}`)?.focus() });
  const read = useCallback((t: string) => readEntry(t, book, { min: LEAST, max: MOST, percent: false, words: ["hug"] }), [book]);
  const set = useCallback((v: string) => (v === "hug" || !v ? save(null) : save(Math.round(numberOf(v, book, "px").n))), [save, book]);
  const each = useCallback(
    (t: string) => {
      const sum = readSum(t, { minus: true, share: true });
      if (sum) put(label, (f) => ({ [side]: Math.min(MOST, Math.max(LEAST, Math.round(sum.by(came(f, side))))) }));
      return !!sum;
    },
    [put, came, side, label],
  );
  const nudge = useCallback((by: number, typed: string | null) => save(stepped(typed && typed !== "hug" ? numberOf(typed, book, "px") : { n: from(), unit: "px" }, by, LEAST, MOST).n, "key"), [save, book, from]);
  const items = useCallback(
    (): DropdownMenuItem[] => [
      { label: "Hug", description: "As big as what is in it", checked: !mixed && value === null, onSelect: () => save(null) },
      { label: "Fixed", description: "A size of its own", checked: !mixed && value !== null, onSelect: () => put(label, (f) => ({ [side]: came(f, side) })) },
    ],
    [value, mixed, save, put, came, side, label],
  );
  return (
    <div className="dz-field">
      <Entry
        id={`dz-frame-${side}`}
        label={label}
        text={mixed ? "" : value === null ? "Hug" : num(value)}
        mixed={mixed}
        prefix={
          <span className="dz-mark" {...scrub}>
            {side.toUpperCase()}
          </span>
        }
        suffix={<FieldMenu label={`${label} choices`} items={items} />}
        read={read}
        save={set}
        nudge={nudge}
        each={each}
      />
    </div>
  );
});
/** As large as what is in it: it hugs what is laid out in it; round things placed by hand, a size of its own that takes them all in. */
async function fit(desk: Desk, frames: readonly DesignFrame[]): Promise<void> {
  const to = new Map<string, { w: number | null; h: number | null }>();
  for (const f of frames) {
    const kids = f.root.children.filter((c) => c.tag !== "#text" && !c.hidden);
    if (!kids.length || kids.some((c) => !isPlaced(longhands(c.style).position))) {
      to.set(f.id, { w: null, h: null });
      continue;
    }
    const found = (await desk.ed().board?.measure([f.root.id, ...kids.map((c) => c.id)]).catch(() => [])) ?? [];
    const root = found.find((m) => m.id === f.root.id || m.id === f.id);
    const all = found.filter((m) => m !== root);
    if (!root || !all.length) return desk.ed().say("The board could not be measured. Try again in a moment.", { tone: "bad" });
    to.set(f.id, { w: Math.max(LEAST, Math.ceil(Math.max(...all.map((m) => m.x + m.w)) - root.x)), h: Math.max(LEAST, Math.ceil(Math.max(...all.map((m) => m.y + m.h)) - root.y)) });
  }
  desk.edit("Frame size", (doc) => [...to].reduce((d, [id, size]) => setFrame(d, id, size), doc));
}
/** The frame that is selected, or all of several: a sum in a field goes on from each one's own number. */
export const FrameSection = memo(function FrameSection({ frames, measured }: { frames: readonly DesignFrame[]; measured: Measured | null }) {
  const desk = useDesk();
  const now = useRef(frames);
  now.current = frames;
  const put = useCallback<Put>((label, fn, merge) => desk.edit(label, (doc) => now.current.reduce((d, { id }) => ((f) => (f ? setFrame(d, id, fn(f)) : d))(d.frames.find((f) => f.id === id)), doc), merge), [desk]);
  const size = useRef(measured);
  size.current = measured;
  const came = useCallback((f: DesignFrame, side: Side): number => Math.round(f[side] ?? (now.current.length === 1 ? size.current?.[side] : undefined) ?? (parseFloat(desk.css(f.root.id)?.[side === "w" ? "width" : "height"] ?? "") || 400)), [desk]);
  const one = frames.length === 1;
  const { id, name, x, y, w, h } = frames[0]!;
  const same = { name: alikeIn(frames, (f) => f.name), x: alikeIn(frames, (f) => f.x), y: alikeIn(frames, (f) => f.y), w: alikeIn(frames, (f) => f.w), h: alikeIn(frames, (f) => f.h) };
  const place = (axis: "x" | "y") => ({
    value: { x, y }[axis],
    mixed: !same[axis],
    min: -1_000_000,
    max: 1_000_000,
    save: (n: number | null, merge?: string) => put("Frame place", () => ({ [axis]: n ?? 0 }), merge),
    // Where frames are isn't a style, so what each goes on from is said here.
    each: (by: (n: number) => number) => put("Frame place", (f) => ({ [axis]: Math.round(by(f[axis])) })),
  });
  const rename = (v: string) => desk.edit("Rename", (doc) => now.current.reduce((d, f, i) => setFrame(d, f.id, { name: one ? v : numbered(v, i) }), doc));
  const beside = () => {
    const ed = desk.ed();
    const made = atWidths(ed.doc, id, measured ?? undefined);
    if (!made.frames.length) return;
    ed.edit("showing it at other widths", () => made.doc, { select: { frame: made.frames[0]!, nodes: [], ...(made.frames.length > 1 ? { frames: made.frames } : {}) } });
    // The board hears of them first.
    setTimeout(() => runCommand("fitAll"), 80);
  };
  return (
    <Section title={one ? "Frame" : "Frames"}>
      {!one && <ArrangeFrames count={frames.length} />}
      <Row label="Name">
        <div className="dz-field">
          <Entry label="Frame name" text={same.name ? name : ""} mixed={!same.name} read={named} save={rename} wrong="A frame needs a name, so its own was put back" />
        </div>
      </Row>
      <Row label="Screen">
        <div className="dzp-side">
          <ScreenPick id={id} w={w} h={h} mixed={!same.w || !same.h} pick={(w, h) => put("Frame size", () => ({ w, h }))} />
          <Tooltip content="Fit to what is in it">
            <IconButton size="sm" title="" label="Fit to what is in it" icon={<ScanIcon {...tiny} />} onClick={() => void fit(desk, now.current)} />
          </Tooltip>
        </div>
      </Row>
      <Row label="Size">
        <div className="dzp-side">
          <Pair>
            <FrameSide side="w" value={w} mixed={!same.w} came={came} put={put} />
            <FrameSide side="h" value={h} mixed={!same.h} came={came} put={put} />
          </Pair>
          <Tooltip content="Swap width and height">
            <IconButton size="sm" title="" label="Swap width and height" icon={<ArrowLeftRightIcon {...tiny} />} onClick={() => put("Frame size", (f) => ({ w: came(f, "h"), h: came(f, "w") }))} />
          </Tooltip>
        </div>
      </Row>
      <Row label="Place">
        <div className="dzp-side" data-bare="">
          <Pair>
            <NumField label="Frame X" prefix="X" {...place("x")} />
            <NumField label="Frame Y" prefix="Y" {...place("y")} />
          </Pair>
        </div>
      </Row>
      {one && (
        <Button size="sm" variant="secondary" style={{ width: "100%" }} icon={<MonitorSmartphoneIcon {...tiny} />} onClick={beside}>
          Show at phone, tablet and desktop
        </Button>
      )}
    </Section>
  );
}, (a, b) => a.frames.length === b.frames.length && a.frames.every((f, i) => ((o) => f === o || (f.id === o.id && f.name === o.name && f.x === o.x && f.y === o.y && f.w === o.w && f.h === o.h))(b.frames[i]!)) && a.measured?.w === b.measured?.w && a.measured?.h === b.measured?.h);
const tiny = { size: 14, strokeWidth: 1.6 } as const;
const named = (t: string) => t.trim().slice(0, 120) || null;

// ── Lining up ──

const glyph = { size: 16, strokeWidth: 1.6 } as const;
const ALIGN: readonly { to: AlignTo; cmd: BoardCommand; label: string; icon: ReactNode }[] = [
  { to: "left", cmd: "alignLeft", label: "Line up on the left", icon: <AlignStartVerticalIcon {...glyph} /> },
  { to: "center", cmd: "alignCenter", label: "Line up in the centre", icon: <AlignCenterVerticalIcon {...glyph} /> },
  { to: "right", cmd: "alignRight", label: "Line up on the right", icon: <AlignEndVerticalIcon {...glyph} /> },
  { to: "top", cmd: "alignTop", label: "Line up at the top", icon: <AlignStartHorizontalIcon {...glyph} /> },
  { to: "middle", cmd: "alignMiddle", label: "Line up in the middle", icon: <AlignCenterHorizontalIcon {...glyph} /> },
  { to: "bottom", cmd: "alignBottom", label: "Line up at the bottom", icon: <AlignEndHorizontalIcon {...glyph} /> },
];
type Axis = "x" | "y";
const SPREAD: readonly { axis: Axis; cmd: BoardCommand; label: string; icon: ReactNode }[] = [
  { axis: "x", cmd: "distributeRow", label: "Same space across", icon: <AlignHorizontalSpaceAroundIcon {...glyph} /> },
  { axis: "y", cmd: "distributeColumn", label: "Same space down", icon: <AlignVerticalSpaceAroundIcon {...glyph} /> },
];
const wayOf = (to: AlignTo): Axis => (to === "left" || to === "center" || to === "right" ? "x" : "y");
const END: Record<AlignTo, "start" | "center" | "end"> = { left: "start", center: "center", right: "end", top: "start", middle: "center", bottom: "end" };
/** Lined up by what lays it out: against its row or column, in its grid's cell, or in the width of the page. */
function flowAlign(s: Styles, flow: Flow, to: AlignTo): Patch {
  const at = END[to];
  const axis = wayOf(to) === "x" ? "width" : "height";
  // Filling the room, there is nowhere to go to: it becomes as big as what is in it.
  const fills = readSize(s, axis, flow) === "fill" || (flow === "free" && !s.width);
  const size: Patch = fills ? (flow === "free" ? { width: "fit-content" } : { [axis]: null }) : {};
  if (flow === "grid") return { ...size, [axis === "width" ? "justify-self" : "align-self"]: at };
  if (flow !== "free") return { ...size, "align-self": at === "center" ? at : `flex-${at}` };
  return { ...size, "margin-left": at === "start" ? null : "auto", "margin-right": at === "end" ? null : "auto" };
}
/** One of the buttons. `no`: why it can't, said in place of it doing nothing. */
function Way({ label, icon, cmd, no, go }: { label: string; icon: ReactNode; cmd?: BoardCommand; no?: string | null; go: () => void }) {
  const key = cmd && keysOn(cmd);
  return (
    <Tooltip content={no ?? (key ? `${label}  ${key}` : label)}>
      <IconButton size="md" title="" label={no ? `${label}. ${no}` : label} aria-disabled={!!no || undefined} icon={icon} onClick={() => no || go()} />
    </Tooltip>
  );
}
/** In rows and columns with the same space between, as they mostly stand already. */
async function tidy(desk: Desk): Promise<void> {
  const { board, doc, sel, state, say } = desk.ed();
  const found = (await board?.measure(needs(doc, sel)).catch(() => [])) ?? [];
  if (!found.length) return say(NOT_MEASURED, { tone: "bad" });
  desk.edit("Tidy up", (doc) => tidyUp(doc, sel, new Map(found.map((m) => [m.id, m])), state));
}
/** The same row for several whole frames, which stand on the board and are moved there. */
function ArrangeFrames({ count }: { count: number }) {
  const desk = useDesk();
  return (
    <div className="dz-arrange" role="group" aria-label="Line up and spread out" data-many>
      {ALIGN.map((a) => (
        <Way key={a.cmd} {...a} go={() => runCommand(a.cmd)} />
      ))}
      {count > 2 && SPREAD.map((s) => <Way key={s.cmd} {...s} go={() => runCommand(s.cmd)} />)}
      <Way label="Tidy up" icon={<LayoutGridIcon {...glyph} />} go={() => void tidy(desk)} />
    </div>
  );
}
/**
 * Lines up and spreads out what is selected: things placed by hand with each other, or one with what holds it; things in the flow by what
 * lays them out. Where a button has nothing it could do, it says why. Measured as it is pressed, so it is never a drag behind.
 */
export function ArrangeRow({ target }: { target: Target }) {
  const desk = useDesk();
  const { nodes } = target;
  if (target.whole || !nodes.length || inDrawing(target)) return null;
  const placed = nodes.map((n) => isPlaced(longhands(n.style).position ?? desk.css(n.id)?.position));
  const free = placed.every(Boolean);
  const flows = new Set(nodes.map((n) => parentFlow(target, n.id, desk.css)));
  const flow = [...flows][0]!;
  const inline = flow === "free" && /^inline/.test(longhands(nodes[0]!.style).display ?? desk.css(nodes[0]!.id)?.display ?? "");
  const why = (way: Axis): string | null =>
    free ? null
    : placed.some(Boolean) ? "Some of these are in the flow and some are placed freely"
    : flows.size > 1 ? "These are laid out in different ways"
    : inline ? "It stands in a line of text"
    : flow === "column" && way === "y" ? "Its column decides how far down it is"
    : flow === "row" && way === "x" ? "Its row decides how far across it is"
    : flow === "free" && way === "y" ? "What is above it decides how far down it is"
    : null;
  const arrange = async (label: string, how: (boxes: Box[], around: Box | null) => Map<string, { dx: number; dy: number }>) => {
    const ids = nodes.map((n) => n.id);
    const holder = nodes.length === 1 ? target.parents.get(ids[0]!)?.id : undefined;
    const state = desk.ed().state;
    try {
      const found = (await desk.ed().board?.measure(holder ? [...ids, holder] : ids)) ?? [];
      const css = new Map(found.map((m) => [m.id, m.css]));
      const mine = found.filter((m) => ids.includes(m.id));
      if (mine.length < ids.length) throw new Error("not measured");
      const moves = how(mine, holder ? inside(mine[0]!) : null);
      const go = ids.filter((id) => moves.has(id));
      if (go.length) desk.change(label, (n, now) => shiftChange(now, css.get(n.id) ?? {}, moves.get(n.id)!), { ids: go, state });
    } catch {
      desk.ed().say(NOT_MEASURED, { tone: "bad" });
    }
  };
  const line = (a: (typeof ALIGN)[number]) => {
    if (!free) return desk.change(a.label, (n, now) => flowAlign(now, parentFlow(desk.target(), n.id, desk.css), a.to));
    void arrange(a.label, (boxes, around) => alignBoxes(boxes, a.to, around));
  };
  const spreadBy = (axis: Axis) => (free ? null : placed.some(Boolean) ? why(axis) : "The space between these is set on what holds them");
  return (
    <div className="dz-arrange" role="group" aria-label="Line up and spread out" data-many={nodes.length > 1 || undefined}>
      {ALIGN.map((a) => (
        <Way key={a.cmd} {...a} no={why(wayOf(a.to))} go={() => line(a)} />
      ))}
      {nodes.length > 2 && SPREAD.map((s) => <Way key={s.cmd} {...s} no={spreadBy(s.axis)} go={() => void arrange(s.label, (b) => spreadBoxes(b, s.axis))} />)}
      {nodes.length > 1 && <Way label="Tidy up" icon={<LayoutGridIcon {...glyph} />} no={spreadBy("x")} go={() => void tidy(desk)} />}
    </div>
  );
}
/** Part of a drawing, which has no box of its own to lay out. */
export const inDrawing = (t: Target): boolean => t.nodes.some((n) => IN_DRAWING.test(n.tag));
const IN_DRAWING = /^(path|circle|rect|line|polyline|polygon|ellipse|g)$/;
/** What one placed freely has to move in, from its own edges: the padding box of what it is really placed in. */
function inside(m: Measured): Box {
  const px = (k: string) => parseLen(m.css[k] ?? "")?.n ?? 0;
  const [l, t] = [px("left"), px("top")];
  return { id: "", x: m.x - l, y: m.y - t, w: l + m.w + px("right"), h: t + m.h + px("bottom") };
}

/** The folder's own name, on any computer. */
export const folderName = (path: string): string => path.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) || path;
