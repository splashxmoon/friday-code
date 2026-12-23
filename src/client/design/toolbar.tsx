/** The tool bar at the board's foot: the tools, what can be put on the board, notes, playing, and how close it is seen. */
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { BoxIcon, FrameIcon, HandIcon, ImageIcon, KeyboardIcon, MessageSquareIcon, MinusIcon, MousePointer2Icon, PauseIcon, PlayIcon, PlusIcon, ScanIcon, ScanSearchIcon, SquareIcon, TypeIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Kbd } from "@/components/affect/kbd";
import { Popover } from "@/components/affect/popover";
import { Separator } from "@/components/affect/separator";
import { ToggleGroup } from "@/components/affect/toggle-group";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignFx, FxKind } from "../../design-model.js";
import { IS_MAC, shortcut } from "../Shortcuts.js";
import { keyGlyphs } from "./board-script.js";
import { sheetOf, showPanel, type BoardCommand } from "./commands.js";
import { FX_LOOKS } from "./fx-runtime.js";
import { paintFx } from "./inspect-paint.js";
import { bookOf } from "./inspect-values.js";
import { keysOn } from "./keys.js";
import { WaveIcon } from "./Layers.js";
import type { BoardTool } from "./types.js";

const icon = { size: 16, strokeWidth: 1.5, "aria-hidden": true } as const;

/** Frames of the sizes most things are designed at. Without a height it is as tall as what is in it. */
export const SIZES: { name: string; w: number; h: number | null }[] = [
  { name: "Phone", w: 390, h: 844 },
  { name: "Tablet", w: 768, h: 1024 },
  { name: "Desktop", w: 1440, h: 900 },
  { name: "Card", w: 360, h: null },
];
const sizeOf = (s: (typeof SIZES)[number]) => (s.h === null ? `${s.w} wide` : `${s.w} × ${s.h}`);

export interface ToolBarProps {
  tool: BoardTool;
  /** A component is in hand: no tool is. */
  placing: boolean;
  playing: boolean;
  zoom: number;
  /** Too narrow to change anything by hand. */
  readOnly: boolean;
  /** The effect on what is selected; null when none, undefined when nothing that takes one is. */
  fx: DesignFx | null | undefined;
  selected: boolean;
  onTool(t: BoardTool): void;
  onFrame(s: (typeof SIZES)[number]): void;
  onFx(fx: DesignFx | null): void;
  onPlaying(on: boolean): void;
  /** The zoom menu's, as the keys do them. */
  onCommand(c: BoardCommand): void;
  /** To this zoom: 1 is actual size. */
  onZoom(z: number): void;
  /** The shortcut list is open: from its button, or "?". */
  keysOpen: boolean;
  onKeys(open: boolean): void;
  /** The app's own shortcut list, from the board's. */
  onAllKeys(): void;
}

export const ToolBar = memo(function ToolBar({ tool, placing, playing, zoom, readOnly, fx, selected, onTool, onFrame, onFx, onPlaying, onCommand, onZoom, keysOpen, onKeys, onAllKeys }: ToolBarProps) {
  const [fxOpen, setFxOpen] = useState(false);
  const held = placing ? null : tool;
  const pick = (t: Exclude<BoardTool, "image">, label: string, glyph: ReactNode) => (
    <Tool label={label} shortcut={keysOn(t)} icon={glyph} on={held === t} onClick={() => onTool(held === t ? "select" : t)} />
  );
  const zooms: DropdownMenuItem[] = [
    { label: "Zoom in", shortcut: keysOn("zoomIn"), icon: <PlusIcon {...icon} />, keepOpen: true, onSelect: () => onCommand("zoomIn") },
    { label: "Zoom out", shortcut: keysOn("zoomOut"), icon: <MinusIcon {...icon} />, keepOpen: true, onSelect: () => onCommand("zoomOut") },
    { label: "Zoom to 50%", icon: <span className="dz-bar__one" aria-hidden="true">1:2</span>, onSelect: () => onZoom(0.5) },
    { label: "Actual size", shortcut: keysOn("actual"), icon: <span className="dz-bar__one" aria-hidden="true">1:1</span>, onSelect: () => onCommand("actual") },
    { label: "Zoom to 200%", icon: <span className="dz-bar__one" aria-hidden="true">2:1</span>, onSelect: () => onZoom(2) },
    { label: "Fit everything", shortcut: keysOn("fitAll"), icon: <ScanIcon {...icon} />, divider: true, onSelect: () => onCommand("fitAll") },
    { label: "Fit the selection", shortcut: keysOn("fitSelection"), icon: <ScanSearchIcon {...icon} />, disabled: !selected, onSelect: () => onCommand("fitSelection") },
  ];
  return (
    <div className="dz-bar" role="toolbar" aria-label="Tools" onKeyDown={roam}>
      {!readOnly && (
        <>
          <Tool label="Select" shortcut={keysOn("select")} icon={<MousePointer2Icon {...icon} />} on={held === "select"} onClick={() => onTool("select")} />
          {pick("hand", "Hand", <HandIcon {...icon} />)}
          <DropdownMenu
            side="top"
            title="Add a frame"
            width={216}
            items={[
              { label: "Draw one", shortcut: keysOn("frame"), icon: <FrameIcon {...icon} />, onSelect: () => onTool("frame") },
              ...SIZES.map((s, i) => ({ label: s.name, description: sizeOf(s), divider: !i, onSelect: () => onFrame(s) })),
            ]}
            trigger={({ open, triggerProps }) => <Tool label="Frame" shortcut={keysOn("frame")} icon={<FrameIcon {...icon} />} on={held === "frame"} quiet={open} {...triggerProps} />}
          />
          {pick("box", "Box", <SquareIcon {...icon} />)}
          {pick("text", "Text", <TypeIcon {...icon} />)}
          <Tool label="Picture" shortcut={keysOn("image")} icon={<ImageIcon {...icon} />} on={held === "image"} onClick={() => onTool("image")} />
          <Tool label="Component" icon={<BoxIcon {...icon} />} on={placing} onClick={() => showPanel("components")} />
          <span className="dz-bar__at">
            <Tool label="Effect" icon={<WaveIcon {...icon} />} quiet={fxOpen} aria-haspopup="dialog" aria-expanded={fxOpen} onClick={() => setFxOpen((o) => !o)} />
            <Popover open={fxOpen} onClose={() => setFxOpen(false)} side="top" align="center" offset={12} title="Effect" description={fx === undefined ? "Pick an element on the board first." : undefined} width={284} className="dz-fxpop">
              <Effects fx={fx} onPick={(k) => onFx(k ? FX_LOOKS[k] : null)} />
            </Popover>
          </span>
          <Separator orientation="vertical" className="dz-bar__line" />
          {pick("note", "Note", <MessageSquareIcon {...icon} />)}
        </>
      )}
      <Tool label={playing ? "Stop playing" : "Play hovers and entrances"} icon={playing ? <PauseIcon {...icon} /> : <PlayIcon {...icon} />} onClick={() => onPlaying(!playing)} />
      <DropdownMenu
        side="top"
        align="end"
        aria-label="Zoom"
        width={216}
        items={zooms}
        trigger={({ open, triggerProps }) => (
          <Tooltip content="Zoom" disabled={open}>
            <Button variant="ghost" aria-label={`Zoom, ${percent(zoom)}`} className="dz-bar__zoom" {...triggerProps}><span>{percent(zoom)}</span></Button>
          </Tooltip>
        )}
      />
      <span className="dz-bar__at">
        <Tool label="Keyboard shortcuts" shortcut={keysOn("keys")} icon={<KeyboardIcon {...icon} />} quiet={keysOpen} aria-haspopup="dialog" aria-expanded={keysOpen} onClick={() => onKeys(!keysOpen)} />
        <Popover open={keysOpen} onClose={() => onKeys(false)} side="top" align="end" offset={12} title="Keyboard shortcuts" width={520} className="dz-keys">
          <Keys onAll={onAllKeys} />
        </Popover>
      </span>
    </div>
  );
});

/** The board's keys, by what they do: read from the table the keys are (commands.ts), so the list says what the keys do. */
function Keys({ onAll }: { onAll: () => void }) {
  const chip = (name: string) => <Kbd key={name}>{shortcut(keyGlyphs(name, IS_MAC))}</Kbd>;
  return (
    <>
      <div className="dz-keys__all">
        {sheetOf(IS_MAC).map((g) => (
          <section key={g.title} className="dz-keys__group" aria-label={g.title}>
            <h3 className="dz-keys__title">{g.title}</h3>
            <ul className="dz-keys__list">
              {g.rows.map((r) => {
                const { keys } = r;
                return (
                  <li key={r.does} className="dz-keys__row">
                    <span className="dz-keys__does">{r.does}</span>
                    <span className="dz-keys__keys">{r.span ? <>{chip(keys[0]!)}<span className="dz-keys__to" aria-hidden="true">–</span>{chip(keys.at(-1)!)}</> : keys.map(chip)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <div className="dz-keys__foot">
        <Button size="sm" variant="ghost" onClick={onAll}>All shortcuts</Button>
      </div>
    </>
  );
}
const percent = (z: number) => `${Math.round(z * 100)}%`;

function Tool({ label, shortcut: key, icon: glyph, on, quiet, ...rest }: { label: string; shortcut?: string; icon: ReactNode; on?: boolean; quiet?: boolean; onClick?: (e?: { detail?: number }) => void } & Record<string, unknown>) {
  return (
    <Tooltip content={label} shortcut={key} disabled={quiet} offset={10}>
      <IconButton title="" label={label} icon={glyph} variant={on ? "primary" : "ghost"} aria-pressed={on || !("aria-haspopup" in rest) ? on : undefined} {...rest} />
    </Tooltip>
  );
}

/** One Tab stop would hide the tools from a keyboard that doesn't know a tool bar's arrows, so every button keeps its own; the arrows work too. */
function roam(e: React.KeyboardEvent<HTMLElement>) {
  if (!/^(Arrow(Left|Right)|Home|End)$/.test(e.key) || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("[popover]")) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")].filter((b) => !b.closest("[popover]") && b.getClientRects().length);
  const at = all.indexOf(e.target as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  e.stopPropagation();
  const to = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length;
  all[to]!.focus();
}

const KINDS: { value: FxKind; label: string }[] = [
  { value: "water", label: "Water" },
  { value: "dither", label: "Dither" },
  { value: "grain", label: "Grain" },
  { value: "glow", label: "Glow" },
];
/** The four, as pictures: pressing the one it has takes it off. */
function Effects({ fx, onPick }: { fx: DesignFx | null | undefined; onPick: (k: FxKind | null) => void }) {
  return (
    <div className="dz-fxpop__all">
      <ToggleGroup
        type="single"
        aria-label="Effect"
        disabled={fx === undefined}
        value={fx?.kind ?? null}
        onChange={(k: FxKind | null) => onPick(k)}
        items={KINDS.map(({ value, label }) => ({ value, ariaLabel: label, label: <span className="dz-fxpop__one"><Still fx={fx?.kind === value ? fx : FX_LOOKS[value]} /><span>{label}</span></span> }))}
      />
    </div>
  );
}
const NO_TOKENS = bookOf([]);
function Still({ fx }: { fx: DesignFx }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paintFx(canvas.current, fx, NO_TOKENS, 1.4);
  }, [fx]);
  return <canvas ref={canvas} className="dz-fxpop__art" data-kind={fx.kind} aria-hidden="true" />;
}
