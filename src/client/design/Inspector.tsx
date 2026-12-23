/**
 * The right panel: what is selected and its file, and in three tabs how it looks (Design), what changes under the pointer and the
 * rest (States), and what it is as code (Code). With nothing selected, the design itself: its frames, its project and its colours.
 *
 * Quick on purpose. The board and a drag change the design many times a second, so each value is worked out once (useLook) and
 * kept as the same object while it holds the same, and a row is drawn again only when its own value does. Every change is one
 * ed.edit() on what is selected, and a drag is one step to undo (inspect-desk.tsx).
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { IconButton } from "@/components/affect/icon-button";
import { SegmentedControl, type SegmentOption } from "@/components/affect/segmented-control";
import { Tooltip } from "@/components/affect/tooltip";
import { UndoDotIcon } from "lucide-react";
import { framesOf } from "../../design-model.js";
import { CodePanel } from "./inspect-code.js";
import { COLOURS_ON, ColoursSection } from "./inspect-colours.js";
import { BookProvider, DeskProvider, STATE_LABEL, targetOf, useLook, useMakeDesk, type CssOf, type Look, type Target } from "./inspect-desk.js";
import { AppearanceSection } from "./inspect-appearance.js";
import { EffectsSection } from "./inspect-effects.js";
import { EXPORT_ON, ExportSection } from "./inspect-export.js";
import { FillSection } from "./inspect-fill.js";
import { FrameSection } from "./inspect-frame.js";
import { GuidesSection } from "./inspect-guides.js";
import { Head, Quick, TogetherSection } from "./inspect-head.js";
import { kindOf, LayoutSection, targetKey } from "./inspect-layout.js";
import { MotionSection } from "./inspect-motion.js";
import { OTHER_ON, OtherSection } from "./inspect-other.js";
import { NothingPanel } from "./inspect-page.js";
import { PositionSection } from "./inspect-position.js";
import { PROPS_ON, PropsSection } from "./inspect-props.js";
import { StatesPanel } from "./inspect-states.js";
import { StrokeSection } from "./inspect-stroke.js";
import { TypeSection } from "./inspect-type.js";
import { bookOf, type Styles } from "./inspect-values.js";
import type { DesignEditor, Measured, PanelProps } from "./types.js";
import "./inspector.css";

type Tab = "design" | "states" | "code";
const TABS: SegmentOption<Tab>[] = [
  { value: "design", label: "Design", controls: "dz-ins-panel" },
  { value: "states", label: "States", controls: "dz-ins-panel" },
  { value: "code", label: "Code", controls: "dz-ins-panel" },
];

/** The browser's own way of saying nothing, as the number it comes to: a gap of "normal" is none. */
function tidy(m: Measured): Styles {
  const css: Styles = { ...m.css };
  for (const k of ["row-gap", "column-gap", "letter-spacing"]) if (css[k] === "normal") css[k] = "0px";
  if (css["z-index"] === "auto") css["z-index"] = "0";
  // An inline element has no width of its own to give; its box does.
  if (!css.width || css.width === "auto") css.width = `${Math.round(m.w * 10) / 10}px`;
  if (!css.height || css.height === "auto") css.height = `${Math.round(m.h * 10) / 10}px`;
  return css;
}
/** How what is selected came out on the board: the page has the first of it; for several, the board is asked for them all. */
function useMeasured(ed: DesignEditor, t: Target): CssOf {
  const many = t.nodes.length > 1;
  const ids = targetKey(t);
  const [all, setAll] = useState<{ ids: string; css: Map<string, Styles> }>({ ids: "", css: new Map() });
  const { board, doc } = ed;
  useEffect(() => {
    if (!many || !board) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      board.measure(ids.split(",")).then(
        (found) => stale || setAll({ ids, css: new Map(found.map((m) => [m.id, tidy(m)])) }),
        () => {
          /* the rows show what the design says until the board answers again */
        },
      );
    }, 120);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [many, board, ids, doc.frames]);
  const m = ed.measured;
  const one = useMemo(() => (m ? tidy(m) : undefined), [m]);
  const first = t.nodes[0]?.id;
  const frame = t.whole ? t.frame?.id : undefined;
  return useCallback((id: string) => (many && all.ids === ids ? all.css.get(id) : undefined) ?? (m && id === first && (m.id === id || m.id === frame) ? one : undefined), [many, all, ids, m, one, first, frame]);
}

const DesignPanel = memo(function DesignPanel({ ed, target, look, toRest }: { ed: DesignEditor; target: Target; look: Look; toRest: () => void }) {
  const kind = useMemo(() => kindOf(target), [target]);
  const { state } = ed;
  // As they are in the design now: their names, places and sizes aren't what the styles are kept by.
  const frames = target.whole ? ed.doc.frames.filter((f) => framesOf(ed.sel).includes(f.id)) : [];
  return (
    <>
      {state && (
        <div className="dz-on-state" role="status">
          <span>
            Changing how it looks: <b>{STATE_LABEL[state]}</b>
          </span>
          <Tooltip content="Back to rest">
            <IconButton size="sm" title="" label="Back to how it rests" icon={<UndoDotIcon size={16} strokeWidth={1.6} />} onClick={toRest} />
          </Tooltip>
        </div>
      )}
      {target.whole && target.frame && !state && <FrameSection frames={frames} measured={ed.measured?.id === target.frame.id || ed.measured?.id === target.frame.root.id ? ed.measured : null} />}
      {!state && <TogetherSection target={target} />}
      {!target.whole && <PositionSection look={look} target={target} kind={kind} />}
      <LayoutSection look={look} target={target} kind={kind} />
      {target.whole && frames.length === 1 && !state && <GuidesSection look={look} target={target} kind={kind} />}
      <AppearanceSection look={look} target={target} kind={kind} />
      <TypeSection look={look} target={target} kind={kind} />
      <FillSection look={look} target={target} kind={kind} assets={ed.assets} />
      <StrokeSection look={look} target={target} kind={kind} />
      <EffectsSection target={target} kind={kind} resting={!state} />
      {!state && !kind.drawing && <MotionSection target={target} />}
    </>
  );
}, (a, b) => a.look === b.look && a.target === b.target && a.toRest === b.toRest && a.ed.state === b.ed.state && a.ed.assets === b.ed.assets && a.ed.measured === b.ed.measured && (!a.target.whole || a.ed.doc.frames === b.ed.doc.frames));

export function Inspector({ ed }: PanelProps) {
  const { doc, sel, state } = ed;
  const [tab, setTab] = useState<Tab>("design");
  const frames = doc.frames;
  // Only a change to what is selected, or around it, makes another target.
  const was = useRef<Target | null>(null);
  const target = useMemo(() => (was.current = keep(was.current, targetOf({ ...doc, frames }, sel))), [frames, sel]);
  const book = bookOf(doc.tokens);
  const css = useMeasured(ed, target);
  const live = useRef<HTMLDivElement>(null);
  const tell = useCallback((text: string) => {
    if (!live.current) return;
    // Said again even when it is the same words as last time.
    live.current.textContent = "";
    requestAnimationFrame(() => live.current && (live.current.textContent = text));
  }, []);
  const desk = useMakeDesk(ed, target, css, tell);
  const look = useLook(target, state, css);
  const scroll = useRef<HTMLDivElement>(null);
  const on = targetKey(target);
  useEffect(() => void (scroll.current && (scroll.current.scrollTop = 0)), [on, tab]);
  const toRest = useCallback(() => desk.ed().setState(null), [desk]);
  const toDesign = useCallback(() => setTab("design"), []);
  const any = target.nodes.length > 0;
  /** The page leaves undo to a field that has the focus, for what is being typed. One with nothing half typed gives it back. */
  const undo = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const k = e.key.toLowerCase();
      const el = e.target;
      if (!(e.metaKey || e.ctrlKey) || e.altKey || (k !== "z" && k !== "y") || !(el instanceof HTMLInputElement) || el.dataset.saved !== el.value) return;
      e.preventDefault();
      e.stopPropagation();
      if (k === "y" || e.shiftKey) desk.ed().redo();
      else desk.ed().undo();
    },
    [desk],
  );
  return (
    <DeskProvider value={desk}>
      <BookProvider value={book}>
        <aside className="dz-ins" aria-label="What is selected" onKeyDownCapture={undo}>
          <Head target={target} doc={doc} say={ed.say} />
          {any && <Quick ed={ed} target={target} toDesign={toDesign} />}
          {any && (
            <div className="dz-ins-tabs">
              <SegmentedControl kind="tabs" variant="tray" fullWidth aria-label="What to show" options={TABS} value={tab} onChange={setTab} />
            </div>
          )}
          <div ref={scroll} className="dz-ins-body" {...(any ? { id: "dz-ins-panel", role: "tabpanel", "aria-label": TABS.find((t) => t.value === tab)!.label as string } : {})}>
            {!any ? (
              <NothingPanel doc={doc} drawing={ed.shown.frames.length > 0} />
            ) : tab === "design" ? (
              <>
                {PROPS_ON && !state && <PropsSection ed={ed} target={target} />}
                <DesignPanel ed={ed} target={target} look={look} toRest={toRest} />
                {OTHER_ON && <OtherSection look={look} target={target} kind={kindOf(target)} />}
                {COLOURS_ON && !state && <ColoursSection ed={ed} target={target} />}
                {EXPORT_ON && !state && <ExportSection ed={ed} target={target} />}
              </>
            ) : tab === "states" ? (
              <StatesPanel target={target} state={state} toDesign={toDesign} />
            ) : (
              <CodePanel target={target} doc={doc} assets={ed.assets} />
            )}
          </div>
          <div ref={live} className="dz-live" role="status" aria-live="polite" />
        </aside>
      </BookProvider>
    </DeskProvider>
  );
}
/** The same target as before when nothing in it is another: the same elements, under the same parents, in the same frame. */
function keep(was: Target | null, now: Target): Target {
  const same =
    was &&
    was.whole === now.whole &&
    was.nodes.length === now.nodes.length &&
    was.nodes.every((n, i) => n === now.nodes[i] && was.parents.get(n.id)?.style === now.parents.get(n.id)?.style) &&
    was.frame?.id === now.frame?.id &&
    was.frame?.w === now.frame?.w &&
    was.frame?.h === now.frame?.h &&
    was.frame?.name === now.frame?.name &&
    was.frame?.guides === now.frame?.guides &&
    was.frame?.lines === now.frame?.lines;
  return same ? was : now;
}
