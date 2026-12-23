/**
 * A frame's guides in the right panel: columns, rows and grids, front first, each with its settings in a card beside the panel, and the
 * lines pulled out of the rulers, typed. All of it is drawn over the board and is no part of the design (design-guides.ts).
 */
import { memo, useCallback, useMemo } from "react";
import { AlignCenterHorizontalIcon, AlignCenterVerticalIcon, AlignEndHorizontalIcon, AlignEndVerticalIcon, AlignStartHorizontalIcon, AlignStartVerticalIcon, Columns3Icon, EyeIcon, EyeOffIcon, Grid3x3Icon, MoveHorizontalIcon, MoveVerticalIcon, PlusIcon, Rows3Icon, XIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignFrame } from "../../design-model.js";
import { copyGuides, freshLine, guideSays, newGuide, READY_GUIDES, setGuides, setLines, type DesignGuide, type GuideFit, type GuideKind, type PulledLines } from "../../design-guides.js";
import { setBoardView, useBoardView } from "./board-view.js";
import { ColorField } from "./inspect-color.js";
import { useBook, useDesk, type Look, type Target, type Val } from "./inspect-desk.js";
import { AddMenu, ChoiceRow, NumberRow, NumField, Row, Section, type Choice } from "./inspect-fields.js";
import type { Kind } from "./inspect-layout.js";
import { keysOn } from "./keys.js";
import { moved, Opener, StackRows } from "./inspect-stack.js";
import { readColor, toHex } from "./inspect-values.js";
import "./inspect-guides.css";

const mark = { size: 14, strokeWidth: 1.6 } as const;
const ART: Record<GuideKind, typeof Grid3x3Icon> = { columns: Columns3Icon, rows: Rows3Icon, grid: Grid3x3Icon };
const NAME: Record<GuideKind, string> = { columns: "Columns", rows: "Rows", grid: "Grid" };
const HOW: readonly Choice[] = [
  { value: "number", label: "Number" },
  { value: "fit", label: "To fit" },
];
const ACROSS: readonly Choice[] = [
  { value: "stretch", label: "Stretch", icon: <MoveHorizontalIcon {...mark} /> },
  { value: "start", label: "Left", icon: <AlignStartVerticalIcon {...mark} /> },
  { value: "center", label: "Middle", icon: <AlignCenterVerticalIcon {...mark} /> },
  { value: "end", label: "Right", icon: <AlignEndVerticalIcon {...mark} /> },
];
const DOWN: readonly Choice[] = [
  { value: "stretch", label: "Stretch", icon: <MoveVerticalIcon {...mark} /> },
  { value: "start", label: "Top", icon: <AlignStartHorizontalIcon {...mark} /> },
  { value: "center", label: "Middle", icon: <AlignCenterHorizontalIcon {...mark} /> },
  { value: "end", label: "Bottom", icon: <AlignEndHorizontalIcon {...mark} /> },
];

/** One guide's settings. */
const GuideCard = memo(function GuideCard({ frame, at, guide: g, name }: { frame: string; at: number; guide: DesignGuide; name: string }) {
  const desk = useDesk();
  const book = useBook();
  const set = useCallback((to: Partial<DesignGuide>, merge?: string) => desk.edit("changing a guide", (doc) => setGuides(doc, frame, (now) => now.map((x, i) => (i === at ? { ...x, ...to } : x))), merge && `guide-${at}-${merge}`), [desk, frame, at]);
  const color = useMemo<Val>(() => ({ css: g.color, set: true, mixed: false }), [g.color]);
  const paint = useCallback(
    (v: string, merge?: string) => {
      const c = readColor(v, book);
      // How much of it shows has a field of its own; a colour picked half see-through says so there.
      if (c) set({ color: toHex({ ...c, a: 1 }), ...(c.a > 0 && c.a < 1 ? { show: Math.round(c.a * 100) } : {}) }, merge && "color");
    },
    [set, book],
  );
  const n = (key: "count" | "size" | "edge" | "gap" | "show", or: number) => (v: number | null, merge?: string) => set({ [key]: v ?? or }, merge);
  const rows = g.kind === "rows";
  return (
    <>
      {g.kind === "grid" ? (
        <NumberRow label="Size" name={`${name} size`} value={g.size} unit="px" min={1} max={4000} save={n("size", 8)} />
      ) : (
        <>
          <ChoiceRow label="How many" value={g.count === null ? "fit" : "number"} choices={HOW} pick={(v) => set({ count: v === "fit" ? null : 4 })} />
          {g.count !== null && <NumberRow label={NAME[g.kind]} name={`Number of ${g.kind}`} value={g.count} min={1} max={200} save={n("count", 1)} />}
          <ChoiceRow label="Stand" name={`Where the ${g.kind} stand`} value={g.fit} choices={rows ? DOWN : ACROSS} pick={(v) => set({ fit: v as GuideFit })} />
          {(g.fit !== "stretch" || g.count === null) && <NumberRow label={g.fit === "stretch" ? "At least" : rows ? "Height" : "Width"} name={rows ? "Row height" : "Column width"} value={g.size} unit="px" min={1} max={4000} save={n("size", 80)} />}
          {g.fit !== "center" && <NumberRow label={g.fit === "stretch" ? "Edges" : "Edge"} name="Kept clear at the edge" value={g.edge} unit="px" max={4000} save={n("edge", 0)} />}
          <NumberRow label="Gap" name={`Gap between ${g.kind}`} value={g.gap} unit="px" max={2000} save={n("gap", 0)} />
        </>
      )}
      <Row label="Colour">
        <ColorField label="Guide colour" val={color} save={paint} />
      </Row>
      <NumberRow label="Opacity" name="Guide opacity" value={g.show} unit="%" min={1} max={100} save={n("show", 10)} />
    </>
  );
});

const linesSay = (l: PulledLines): string => [l.x.length && `${l.x.length} down`, l.y.length && `${l.y.length} across`].filter(Boolean).join(", ");
/** Lines pulled out of the rulers, on a frame or (`null`) on the page: where each stands, typed, taken away or added. */
export function LinesRow({ on, lines, room }: { on: string | null; lines: PulledLines; room: { w: number; h: number } }) {
  const desk = useDesk();
  const put = (label: string, axis: "x" | "y", fn: (now: number[]) => number[], merge?: string) => desk.edit(label, (doc) => setLines(doc, on, (l) => ({ ...l, [axis]: fn(l[axis]) })), merge);
  return (
    <Row label="Lines">
      <Opener label="Lines" text={linesSay(lines)}>
        {() => (
          <>
            {(["x", "y"] as const).map((axis) => (
              <div key={axis} className="dzg-lines" role="group" aria-label={axis === "x" ? "Lines down" : "Lines across"}>
                <span className="dz-lab">{axis === "x" ? "Down" : "Across"}</span>
                <div className="dzg-lines__all">
                  {lines[axis].map((at, i) => (
                    <div key={i} className="dzg-line">
                      <NumField
                        label={`Line ${axis === "x" ? "down" : "across"} ${i + 1}`}
                        prefix={axis.toUpperCase()}
                        value={at}
                        unit="px"
                        min={-1e5}
                        max={1e5}
                        save={(n, merge) => put(n === null ? "taking a line off" : "moving a line", axis, (now) => (n === null ? now.filter((x) => x !== at) : now.map((x) => (x === at ? n : x))), merge && `line-${axis}`)}
                      />
                      <Tooltip content="Remove">
                        <IconButton size="sm" title="" label={`Remove line ${axis === "x" ? "down" : "across"} ${i + 1}`} icon={<XIcon {...mark} />} onClick={() => put("taking a line off", axis, (now) => now.filter((x) => x !== at))} />
                      </Tooltip>
                    </div>
                  ))}
                  <Button size="sm" variant="ghost" icon={<PlusIcon {...mark} />} onClick={() => (setBoardView({ rulers: true }), put("adding a line", axis, (now) => [...now, freshLine(now, axis === "x" ? room.w : room.h)]))}>
                    Add a line
                  </Button>
                </div>
              </div>
            ))}
          </>
        )}
      </Opener>
    </Row>
  );
}

/** The eye beside a section's name: all of them on the board, or none. */
export function ShowGuides() {
  const on = useBoardView().guides;
  const keys = keysOn("guides");
  return (
    <Tooltip content={`${on ? "Hide" : "Show"} guides${keys ? `  ${keys}` : ""}`}>
      <IconButton size="sm" title="" label={on ? "Hide all guides" : "Show all guides"} icon={on ? <EyeIcon {...mark} /> : <EyeOffIcon {...mark} />} onClick={() => setBoardView({ guides: !on })} />
    </Tooltip>
  );
}

const Guides = memo(function Guides({ frame, others, room }: { frame: DesignFrame; others: readonly { id: string; name: string }[]; room: { w: number; h: number } }) {
  const desk = useDesk();
  const { id } = frame;
  const guides = frame.guides ?? [];
  const change = (label: string, fn: (now: DesignGuide[]) => DesignGuide[]) => desk.edit(label, (doc) => setGuides(doc, id, fn));
  const add = (g: DesignGuide) => (setBoardView({ guides: true }), change("adding a guide", (now) => [...now, g]));
  const line = (axis: "x" | "y") => (setBoardView({ rulers: true }), desk.edit("adding a line", (doc) => setLines(doc, id, (l) => ({ ...l, [axis]: [...l[axis], freshLine(l[axis], axis === "x" ? room.w : room.h)] }))));
  const copy = (to: readonly string[]) => desk.edit("copying the guides", (doc) => copyGuides(doc, id, to));
  const items = (): DropdownMenuItem[] => [
    ...(["columns", "rows", "grid"] as const).map((kind) => ((Art) => ({ label: NAME[kind], icon: <Art size={16} strokeWidth={1.6} />, onSelect: () => add(newGuide(kind)) }))(ART[kind])),
    ...READY_GUIDES.map((r, i) => ({ label: r.label, divider: i === 0, onSelect: () => add(r.guide()) })),
    { label: "Line down", divider: true, onSelect: () => line("x") },
    { label: "Line across", onSelect: () => line("y") },
    ...(guides.length && others.length
      ? [{ label: "Copy to", divider: true, submenu: [...(others.length > 1 ? [{ label: "Every frame", onSelect: () => copy(others.map((o) => o.id)) }] : []), ...others.slice(0, 40).map((o, i) => ({ label: o.name, divider: i === 0 && others.length > 1, onSelect: () => copy([o.id]) }))] }]
      : []),
  ];
  // Front first, as every list in the panel: the last is drawn over the others.
  const last = guides.length - 1;
  return (
    <Section
      title="Guides"
      add={
        <span className="dzg-head">
          {(guides.length > 0 || frame.lines) && <ShowGuides />}
          <AddMenu label="Add a guide" items={items} />
        </span>
      }
    >
      {guides.length || frame.lines ? (
        <>
          <StackRows
            rows={[...guides].reverse().map((g, r) => {
              const i = last - r;
              const name = guides.filter((x) => x.kind === g.kind).length > 1 ? `${NAME[g.kind]} ${r + 1}` : NAME[g.kind];
              const Art = ART[g.kind];
              return {
                label: NAME[g.kind],
                name,
                off: !!g.off,
                hide: () => change(g.off ? "showing a guide" : "hiding a guide", (now) => now.map((x, k) => (k === i ? (({ off, ...x }) => (off ? x : { ...x, off: true as const }))(x) : x))),
                remove: () => change("removing a guide", (now) => now.filter((_, k) => k !== i)),
                node: (
                  <Opener label={name} text={guideSays(g)} art={<Art {...mark} color={g.color} className="dzg-art" aria-hidden />}>
                    {() => <GuideCard frame={id} at={i} guide={g} name={name} />}
                  </Opener>
                ),
              };
            })}
            move={(from, to) => change("moving a guide", (now) => moved([...now].reverse(), from, to).reverse())}
          />
          {frame.lines && <LinesRow on={id} lines={frame.lines} room={room} />}
        </>
      ) : null}
    </Section>
  );
}, (a, b) => a.frame.id === b.frame.id && a.frame.guides === b.frame.guides && a.frame.lines === b.frame.lines && a.room.w === b.room.w && a.room.h === b.room.h && a.others.length === b.others.length && a.others.every((o, i) => o.id === b.others[i]!.id && o.name === b.others[i]!.name));

export function GuidesSection({ target }: { look: Look; target: Target; kind: Kind }) {
  const desk = useDesk();
  const frame = target.frame;
  if (!frame) return null;
  const m = desk.css(frame.root.id);
  const side = (given: number | null, css?: string) => given ?? (parseFloat(css ?? "") || 400);
  const others = desk.ed().doc.frames.filter((f) => f.id !== frame.id).map((f) => ({ id: f.id, name: f.name }));
  return <Guides frame={frame} others={others} room={{ w: side(frame.w, m?.width), h: side(frame.h, m?.height) }} />;
}
