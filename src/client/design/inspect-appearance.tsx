/**
 * Appearance, in the right panel: how much of it shows and how it mixes with what is behind it, and its corners. Cutting it to a shape
 * and fading it out towards a side wait under the plus.
 */
import { memo, useCallback, type CSSProperties, type ReactNode } from "react";
import { EyeIcon, EyeOffIcon, ScanIcon } from "lucide-react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import type { SelectOption } from "@/components/affect/select";
import { isStyleValue, type TokenKind } from "../../design-model.js";
import { setFlags } from "../../design-ops.js";
import { differ, glyph, ONE, sameVals, some, Tool, useEach, without } from "./inspect-bits.js";
import { CORNER_KINDS, CORNER_SHAPES, cutAs, cutName, FADE, POLYGONS, readCut, readFade, writeCut, writeFade, type Cut, type Fade } from "./inspect-box.js";
import { fadesBehind } from "./inspect-depth.js";
import { oneVal, useBook, useDesk, valOf, type Look, type Target, type Val } from "./inspect-desk.js";
import { AddMenu, Entry, Glyph, LengthField, LengthRow, NumberRow, NumField, Pair, Pick, PickRow, Row, Section, useLatest } from "./inspect-fields.js";
import { addItem, targetKey, useOpened, type Kind } from "./inspect-layout.js";
import { Opener } from "./inspect-stack.js";
import { BLENDS, num, RADIUS, resolveVars, parseLen } from "./inspect-values.js";
import { keysOn } from "./keys.js";

const MIXES: SelectOption[] = [...BLENDS, { value: "plus-lighter", label: "Add light" }].map((b) => ({ ...b }));
const supports = (p: string, v: string): boolean => typeof CSS !== "undefined" && CSS.supports(p, v);

// ── Corners ──

/** One corner of a rounded square. */
const Corner = ({ turn }: { turn: number }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden style={{ rotate: `${turn}deg` }}>
    <path d="M2 12V6.5A4.5 4.5 0 0 1 6.5 2H12" />
  </svg>
);
const CORNERS = [
  { name: "top left", mark: <Glyph name="Top left"><Corner turn={0} /></Glyph> },
  { name: "top right", mark: <Glyph name="Top right"><Corner turn={90} /></Glyph> },
  { name: "bottom right", mark: <Glyph name="Bottom right"><Corner turn={180} /></Glyph> },
  { name: "bottom left", mark: <Glyph name="Bottom left"><Corner turn={270} /></Glyph> },
] as const;
const ROUND: readonly TokenKind[] = ["radius"];
const ROUNDED = [RADIUS];
const Radius = memo(function Radius({ vals, open, setOpen }: { vals: Look; open: boolean; setOpen: (open: boolean) => void }) {
  const apart = differ(vals, RADIUS);
  const more = useEach("Each corner", "Radius", apart, ROUNDED, open, setOpen);
  const one = !open && !apart;
  const tool = <Tool label="Each corner" pressed={!one} icon={<ScanIcon {...glyph} />} onClick={() => more[0]!.onSelect?.()} />;
  if (one) return <LengthRow label="Radius" props={RADIUS} val={oneVal(vals, RADIUS)} min={0} kinds={ROUND} more={more} full end={tool} />;
  return (
    <Row label="Radius">
      <div className="dz-choice dzb-top">
        <div className="dz-pair">
          {[0, 1, 3, 2].map((i) => (
            <LengthField key={i} label={`Radius ${CORNERS[i]!.name}`} props={ONE[RADIUS[i]!]!} val={valOf(vals, RADIUS[i]!)} prefix={CORNERS[i]!.mark} min={0} kinds={ROUND} more={more} />
          ))}
        </div>
        {tool}
      </div>
    </Row>
  );
}, sameVals);

// ── Cut to a shape, faded out ──

/** Anything there are no fields for can still be written as CSS: what the browser doesn't know is put back. */
function Written({ label, prop, css, save }: { label: string; prop: string; css: string; save: (v: string) => void }) {
  const book = useBook();
  const read = useCallback((t: string) => ((v) => (!v ? "" : isStyleValue(v) && supports(prop, resolveVars(v, book) ?? v) ? v : null))(t.trim().replace(/;$/, "")), [prop, book]);
  return (
    <Row label="CSS">
      <div className="dz-field">
        <Entry label={label} text={css} read={read} save={save} wrong="That is not a shape the browser knows, so it was put back" />
      </div>
    </Row>
  );
}
const CUTS: SelectOption[] = [{ value: "circle", label: "Circle" }, { value: "ellipse", label: "Oval" }, { value: "inset", label: "Box" }, ...POLYGONS.map(({ value, label }) => ({ value, label }))];
const cutSaid = (css: string): string => ((c) => (!c ? "By hand" : (CUTS.find((o) => o.value === cutName(c))?.label ?? "Its own shape")))(readCut(css));
const SIDE_NAMES = ["top", "right", "bottom", "left"];
/** A small square with the same done to it. */
const Art = ({ style }: { style: CSSProperties }) => (
  <span className="dzb-art" aria-hidden>
    <span style={style} />
  </span>
);
function CutRow({ val }: { val: Val }) {
  const desk = useDesk();
  const none = { "clip-path": "none" };
  const set = (css: string, merge?: string) => desk.change("Cut to a shape", css ? { "clip-path": css } : without(desk, none), { merge });
  const c = readCut(val.css);
  const field = (label: string, prefix: ReactNode, value: number, to: (n: number) => Cut) => <NumField label={label} prefix={prefix} value={value} unit="%" min={-100} max={200} save={(n, merge) => set(writeCut(to(n ?? 0)), merge)} />;
  return (
    <Row label="Cut to">
      <Opener label="Cut to a shape" text={val.mixed ? "Mixed" : cutSaid(val.css)} art={val.mixed || !c ? undefined : <Art style={{ clipPath: val.css }} />}>
        {() => (
          <>
            <PickRow label="Shape" value={c ? cutName(c) : ""} mixed={val.mixed} placeholder="By hand" options={c && cutName(c) === "own" ? [...CUTS, { value: "own", label: "Its own shape" }] : CUTS} pick={(v) => v !== "own" && set(writeCut(cutAs(v)))} />
            {c?.kind === "circle" && <Row label="Size">{field("Circle size", undefined, c.r, (n) => ({ ...c, r: Math.max(0, n) }))}</Row>}
            {c?.kind === "ellipse" && (
              <Row label="Size">
                <Pair>
                  {field("Oval width", "W", c.rx, (n) => ({ ...c, rx: Math.max(0, n) }))}
                  {field("Oval height", "H", c.ry, (n) => ({ ...c, ry: Math.max(0, n) }))}
                </Pair>
              </Row>
            )}
            {(c?.kind === "circle" || c?.kind === "ellipse") && (
              <Row label="Middle">
                <Pair>
                  {field("Middle across", "X", c.x, (x) => ({ ...c, x }))}
                  {field("Middle down", "Y", c.y, (y) => ({ ...c, y }))}
                </Pair>
              </Row>
            )}
            {c?.kind === "inset" && (
              <>
                <Row label="Cut off">
                  <div className="dz-pair">
                    {c.sides.map((s, i) => (
                      <LengthField key={i} label={`Cut off the ${SIDE_NAMES[i]}`} props={CLIP} prefix={SIDE_NAMES[i]![0]!.toUpperCase()} unit="%" plain val={{ css: s, set: true, mixed: false }} put={(v, merge) => set(writeCut({ ...c, sides: c.sides.map((x, j) => (j === i ? (v ?? "0") : x)) }), merge)} />
                    ))}
                  </div>
                </Row>
                <Row label="Radius">
                  <LengthField label="Radius of the cut" props={CLIP} min={0} plain val={{ css: c.round || "0", set: !!c.round, mixed: false }} put={(v, merge) => set(writeCut({ ...c, round: v ?? "" }), merge)} />
                </Row>
              </>
            )}
            {!val.mixed && (!c || c.kind === "polygon") && <Written label="Shape as CSS" prop="clip-path" css={val.css} save={set} />}
          </>
        )}
      </Opener>
    </Row>
  );
}
const CLIP = ["clip-path"] as const;
const FADES: SelectOption[] = [
  { value: "top", label: "Top" },
  { value: "right", label: "Right" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
  { value: "edges", label: "All round" },
];
function FadeRow({ val }: { val: Val }) {
  const desk = useDesk();
  const f = readFade(val.css);
  const set = (css: string, merge?: string) => desk.change("Fade out", css ? { "mask-image": css } : without(desk, { "mask-image": "none" }), { merge });
  const put = (to: Partial<Fade>, merge?: string) => set(writeFade({ ...(f ?? FADE), ...to }), merge);
  const text = val.mixed ? "Mixed" : !f ? "By hand" : FADES.find((o) => o.value === f.side)!.label;
  return (
    <Row label="Fades">
      <Opener label="Fade out" text={text} art={val.mixed || !f ? undefined : <Art style={{ maskImage: val.css }} />}>
        {() => (
          <>
            <PickRow label="Towards" value={f?.side ?? ""} mixed={val.mixed} placeholder="By hand" options={FADES} pick={(v) => put({ side: v as Fade["side"] })} />
            {f && (
              <>
                <NumberRow label="Starts" name="Where it starts" value={f.from} unit="%" save={(n, merge) => put({ from: n ?? 0, to: Math.max(n ?? 0, f.to) }, merge)} />
                <NumberRow label="Ends" name="Where it ends" value={f.to} unit="%" save={(n, merge) => put({ to: n ?? 100, from: Math.min(n ?? 100, f.from) }, merge)} />
                <NumberRow label="Leaves" name="How much is left" value={f.least} unit="%" max={99} save={(n, merge) => put({ least: n ?? 0 }, merge)} />
              </>
            )}
            {!val.mixed && !f && <Written label="Fade as CSS" prop="mask-image" css={val.css} save={set} />}
          </>
        )}
      </Opener>
    </Row>
  );
}

// ── The section ──

export function AppearanceSection({ look, target, kind }: { look: Look; target: Target; kind: Kind }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const [opened, open] = useOpened(targetKey(target));
  const opacity = valOf(look, "opacity");
  const blend = valOf(look, "mix-blend-mode");
  const setOpacity = useCallback((n: number | null, merge?: string) => desk.change("Opacity", { opacity: n === null || (n === 100 && !desk.ed().state) ? null : num(n / 100, 3) }, { merge }), [desk]);
  const setBlend = useCallback((v: string) => desk.change("Blend", { "mix-blend-mode": v === "normal" && !desk.ed().state ? null : v }), [desk]);
  const corners = useCallback((o: boolean) => open("corners", o), [open]);

  const shape = oneVal(look, CORNER_SHAPES);
  const shaped = CORNER_SHAPES.some((p) => valOf(look, p).set);
  const rounded = RADIUS.some((p) => ((v) => v.mixed || (!!v.css && parseLen(v.css)?.n !== 0))(valOf(look, p)));
  const setShape = useCallback((v: string) => desk.change("Corners", v === "round" ? without(desk, ROUND_ALL) : Object.fromEntries(CORNER_SHAPES.map((p) => [p, v]))), [desk]);

  const [cut, fade] = [valOf(look, "clip-path"), valOf(look, "mask-image")];
  const on = (v: Val) => v.mixed || (!!v.css && v.css !== "none");
  const behind = !fade.mixed && target.nodes.every(fadesBehind);
  const items = useLatest((): DropdownMenuItem[] => [
    addItem("Cut to a shape", on(cut), (x) => desk.change("Cut to a shape", x ? { "clip-path": writeCut(cutAs("circle")) } : without(desk, { "clip-path": "none" }))),
    ...(behind ? [] : [addItem("Fade out", on(fade), (x) => desk.change("Fade out", x ? { "mask-image": writeFade(FADE) } : without(desk, { "mask-image": "none" })))]),
  ]);

  // At rest an element is left out, as from the layers list. In a state it only can't be seen: what is around it would jump.
  const seen = valOf(look, "visibility");
  const gone = state ? seen.css === "hidden" : target.nodes.every((n) => n.hidden);
  const hide = () => {
    if (state) return desk.change(gone ? "Show" : "Hide", gone ? without(desk, { visibility: "visible" }) : { visibility: "hidden" });
    const ids = target.nodes.map((n) => n.id);
    desk.edit(gone ? "Show" : "Hide", (doc) => setFlags(doc, ids, { hidden: !gone }));
  };
  const key = state ? undefined : keysOn("hide");
  return (
    <Section
      title="Appearance"
      add={
        <span className="dzb-heads">
          {!target.whole && <Tool size="sm" label={gone ? "Show" : "Hide"} tip={key && `${gone ? "Show" : "Hide"}  ${key}`} pressed={gone} icon={gone ? <EyeOffIcon size={14} strokeWidth={1.6} /> : <EyeIcon size={14} strokeWidth={1.6} />} onClick={hide} />}
          <AddMenu label="Add to appearance" items={items} />
        </span>
      }
    >
      <NumberRow
        label="Opacity"
        value={opacity.css.endsWith("%") ? parseFloat(opacity.css) : Math.round((parseFloat(opacity.css) || (opacity.css ? 0 : 1)) * 1000) / 10}
        quiet={!opacity.set}
        mixed={opacity.mixed}
        unit="%"
        save={setOpacity}
        end={<Pick label="Blend" value={blend.css || "normal"} mixed={blend.mixed} options={MIXES} pick={setBlend} />}
      />
      {!kind.drawing && <Radius vals={some(look, RADIUS)} open={opened("corners")} setOpen={corners} />}
      {!kind.drawing && (shaped || (rounded && SHAPES_ON())) && <PickRow label="Corners" value={shape.css || "round"} mixed={shape.mixed} options={KINDS} pick={setShape} />}
      {on(cut) && <CutRow val={cut} />}
      {on(fade) && !behind && <FadeRow val={fade} />}
    </Section>
  );
}
const KINDS: SelectOption[] = CORNER_KINDS.map((k) => ({ ...k }));
const ROUND_ALL = Object.fromEntries(CORNER_SHAPES.map((p) => [p, "round"]));
/** Where the browser only knows round corners there is nothing to choose, and the radius is all there is. */
const SHAPES_ON = (): boolean => supports("corner-top-left-shape", "squircle");
