/**
 * The rarer half of type, in one card off the Type section, under a live sample: Basics (how lines break and are cut, the space above
 * and below the letters, paragraphs, lists, the line under words), Details (capitals and figures of other shapes, columns, direction, an
 * edge, and all the font itself can do, read from its own file) and, for a variable font, Axes.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PilcrowLeftIcon, PilcrowRightIcon, SlidersHorizontalIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { SegmentedControl } from "@/components/affect/segmented-control";
import type { SelectOption } from "@/components/affect/select";
import { Tooltip } from "@/components/affect/tooltip";
import { isTextNode, textOf, walk } from "../../design-model.js";
import { ColorField } from "./inspect-color.js";
import { useBook, useDesk, valOf, type Look, type Target, type Val } from "./inspect-desk.js";
import { ChoiceRow, LengthField, NumberRow, PickRow, Row, useLatest, type Choice, type Plan } from "./inspect-fields.js";
import { advance, asDrawn, canListAll, familiesOf, hasList, isHere, listAll, partsFor, readTags, writeTags, type FontParts, type FontStyle } from "./inspect-fonts.js";
import { AxisRow, SwitchRow } from "./inspect-type-fields.js";
import { columnParts, cssWeights, featureOn, hasOwnRow, holdsBlocks, readCount, readRaised, readTrim, sampleOf, setBetween, setFeature, setRaised, setTrim, setVariant, TRIMS, VARIANTS, variantsIn, weightIn } from "./inspect-type-values.js";
import { Unseen } from "./inspect-stack.js";
import { flowOf, num, pxOf, resolveVars, type Patch, type Styles, type TokenBook } from "./inspect-values.js";
import "./inspect-type.css";

const P = { words: ["word-spacing"], indent: ["text-indent"], thick: ["text-decoration-thickness"], gap: ["text-underline-offset"], edge: ["-webkit-text-stroke-width"], between: ["row-gap"], columns: ["column-gap"], rule: ["column-rule-width"] } as const;
const AUTO = ["auto"] as const;
const THICK = ["auto", "from-font"] as const;
const NORMAL = ["normal"] as const;
const glyph = { size: 16, strokeWidth: 1.6 } as const;
const can = (p: string, v: string) => typeof CSS === "undefined" || CSS.supports(p, v);
const pickOf = (list: Record<string, string>): SelectOption[] => Object.entries(list).map(([value, label]) => ({ value, label }));
const WRAPS = pickOf({ wrap: "As they fit", balance: "Even lines", ...(can("text-wrap", "pretty") ? { pretty: "No word alone" } : {}), nowrap: "On one line" });
const HYPHENS = pickOf({ manual: "Only as typed", auto: "Where a word needs it", none: "Never" });
const TRIMMED: SelectOption[] = TRIMS.map(({ value, label }) => ({ value, label }));
const DRAWN = pickOf({ none: "None", solid: "Solid", double: "Double", dotted: "Dotted", dashed: "Dashed", wavy: "Wavy" });
const MARKS = pickOf({ none: "None", disc: "Dots", circle: "Rings", square: "Squares", decimal: "1, 2, 3", "decimal-leading-zero": "01, 02, 03", "lower-alpha": "a, b, c", "upper-alpha": "A, B, C", "lower-roman": "i, ii, iii", "upper-roman": "I, II, III" });
const SETS = pickOf({ "horizontal-tb": "Across", "vertical-rl": "Down, from the right", "vertical-lr": "Down, from the left", ...(can("writing-mode", "sideways-lr") ? { "sideways-lr": "Up, on its side" } : {}) });
const WAYS: readonly Choice[] = [
  { value: "ltr", label: "Left to right", icon: <PilcrowRightIcon {...glyph} /> },
  { value: "rtl", label: "Right to left", icon: <PilcrowLeftIcon {...glyph} /> },
];
/** What cutting put there is taken back; a box laid out its own way, or cut off on its own account, stays so. */
export const uncut = (now: Readonly<Record<string, string>>) => {
  const cut = "-webkit-line-clamp" in now;
  const hidden = (k: string) => (cut && now[k] === "hidden" ? { [k]: null } : {});
  return { "-webkit-line-clamp": null, "-webkit-box-orient": null, ...(now.display === "-webkit-box" ? { display: null } : {}), ...hidden("overflow-x"), ...hidden("overflow-y") };
};
/** What it is when nothing says: the board doesn't measure these. */
const or = (v: Val, css: string): Val => (v.css || v.mixed ? v : { ...v, css });
/** What the design says of these, as one style. */
const saidOf = (look: Look, props: readonly string[]): Styles => Object.fromEntries(props.flatMap((p) => ((v) => (v.css ? [[p, v.css]] : []))(valOf(look, p))));
const FEATURED = ["font-variant", ...VARIANTS, "font-feature-settings", "vertical-align"];

/** What the font can do. undefined while it is read; null when its file can't be had. */
function useParts(family: string, turn: number): FontParts | null | undefined {
  const [got, setGot] = useState<{ on: string; parts: FontParts | null }>();
  const on = `${family}:${turn}`;
  useEffect(() => {
    let stale = false;
    void partsFor(family).then((parts) => stale || setGot({ on, parts }));
    return () => void (stale = true);
  }, [family, on]);
  return got?.on === on ? got.parts : undefined;
}

// ── The card ──

export function LettersButton({ look, target, words }: { look: Look; target: Target; words: boolean }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  const [off, setOff] = useState(14);
  const close = useCallback(() => setOpen(false), []);
  const show = (to: boolean) => {
    const left = (el?: Element | null) => el?.getBoundingClientRect().left ?? 0;
    const panel = at.current?.closest(".dz-ins");
    if (panel) setOff(Math.max(14, left(at.current) - left(panel) + 10));
    setOpen(to);
  };
  return (
    <span ref={at}>
      <Tooltip content="More type">
        <IconButton size="md" title="" label="More type" aria-haspopup="dialog" aria-expanded={open} icon={<SlidersHorizontalIcon size={15} strokeWidth={1.6} />} onClick={() => show(!open)} />
      </Tooltip>
      <Popover open={open} anchor={at} side="left" align="end" offset={off} width={296} focusOnOpen aria-label="More type" onClose={close}>
        {open && <Letters look={look} target={target} words={words} />}
      </Popover>
      <Unseen card="More type" open={(part) => ((lastTab = (part as Tab | undefined) ?? lastTab), show(true))}>
        {() => <Letters look={look} target={target} words={words} all />}
      </Unseen>
    </span>
  );
}

type Tab = "basics" | "details" | "axes";
/** The tab it was left on, for the next element. */
let lastTab: Tab = "basics";
/** `all`: every tab of it at once, for finding what is in them. */
function Letters({ look, target, words, all }: { look: Look; target: Target; words: boolean; all?: boolean }) {
  const book = useBook();
  const font = valOf(look, "font-family");
  const family = font.mixed ? "" : (familiesOf(resolveVars(font.css, book) ?? "").find(isHere) ?? "");
  const [turn, setTurn] = useState(0);
  const parts = useParts(family, turn);
  const [tab, setTab] = useState<Tab>(lastTab);
  const shaped = !!parts?.axes.length;
  const tabs = useMemo(() => [{ value: "basics" as Tab, label: "Basics" }, { value: "details" as Tab, label: "Details" }, ...(shaped ? [{ value: "axes" as Tab, label: "Axes" }] : [])], [shaped]);
  const on = tab === "axes" && !shaped ? "basics" : tab;
  const props = { look, target, words, family, parts: parts ?? null };
  const body = (t: Tab) => (t === "basics" ? <Basics {...props} /> : t === "axes" ? <Axes {...props} parts={parts!} /> : <Details {...props} again={() => setTurn(turn + 1)} read={parts !== undefined} />);
  if (all)
    return tabs.map((t) => (
      <div key={t.value} data-part={t.value}>
        {body(t.value)}
      </div>
    ));
  return (
    <div className="dzt-card">
      <Sample look={look} target={target} />
      <SegmentedControl kind="tabs" variant="tray" fullWidth aria-label="More type" options={tabs} value={on} onChange={(t) => setTab((lastTab = t))} />
      <div className="dz-rows dzt-body" role="tabpanel" aria-label={tabs.find((t) => t.value === on)!.label} key={on}>
        {body(on)}
      </div>
    </div>
  );
}
interface PartProps {
  look: Look;
  target: Target;
  words: boolean;
  family: string;
  parts: FontParts | null;
}

const SHOWN_IN_SAMPLE =
  "font-weight font-style letter-spacing word-spacing text-transform text-decoration-line text-decoration-style text-decoration-color text-decoration-thickness text-underline-offset text-decoration-skip-ink font-kerning font-variant font-variant-caps font-variant-numeric font-variant-ligatures font-variant-position font-feature-settings font-variation-settings direction -webkit-text-stroke-width".split(" ");
/** A line of the words as they are drawn, in ink that can be read whatever colour they have on the board. */
const Sample = memo(function Sample({ look, target }: { look: Look; target: Target }) {
  const book = useBook();
  const first = target.nodes[0];
  const text = useMemo(() => {
    // The words of one thing in it and of the next don't run together.
    const said: string[] = [];
    if (first) walk(first, (n) => void (n.tag === "#text" && n.text && said.push(n.text)));
    return sampleOf(said.join(first && isTextNode(first) ? "" : " "));
  }, [first]);
  const size = pxOf(valOf(look, "font-size").css, book) || 16;
  const style = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of SHOWN_IN_SAMPLE) {
      const v = resolveVars(valOf(look, p).css, book);
      // Said in pixels it is in proportion to the letters there, not here.
      if (v) out[p.replace(/^-webkit/, "Webkit").replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v.replace(/^(-?[\d.]+)px$/, (_, n: string) => `${num(Number(n) / size, 4)}em`);
    }
    const font = resolveVars(valOf(look, "font-family").css, book);
    if (font) out.fontFamily = asDrawn(font);
    return out as CSSProperties;
  }, [look, book, size]);
  return (
    <div className="dzt-sample" aria-hidden="true">
      <span style={style}>{text}</span>
    </div>
  );
});

// ── Basics ──

function Basics({ look, target, words }: PartProps) {
  const desk = useDesk();
  const inState = !!desk.ed().state;
  const wrap = valOf(look, "text-wrap");
  const clamp = valOf(look, "-webkit-line-clamp");
  const drawn = valOf(look, "text-decoration-line");
  const style = valOf(look, "text-decoration-style");
  const mark = valOf(look, "list-style-type");
  const hyphens = valOf(look, "hyphens");
  const display = valOf(look, "display").css;
  const flow = flowOf(display, valOf(look, "flex-direction").css);
  const listed = target.nodes.every((n) => /^(ul|ol|li)$/.test(n.tag));
  const own = target.nodes.every((n) => /^(p|div|span|h[1-6])$/.test(n.tag)) && words;
  const item = display === "list-item";
  const marked = listed ? mark.css !== "none" : item && own;
  const blocks = target.nodes.every((n) => holdsBlocks(n.children.filter((c) => c.tag !== "#text" || c.text?.trim()).map((c) => c.tag), flow));
  const trims = ["text-box", "text-box-trim", "text-box-edge"].map((p) => valOf(look, p));
  const setWrap = useCallback((v: string) => desk.change("Lines", (_, now) => ({ "text-wrap": v, ...(now["white-space"] === "nowrap" ? { "white-space": null } : {}) })), [desk]);
  const setHyphens = useCallback((v: string) => desk.change("Hyphens", { hyphens: v === "manual" && !desk.ed().state ? null : v }), [desk]);
  const setTrimmed = useCallback((v: string) => desk.change("Trim", (_, now) => setTrim(now, v, !!desk.ed().state)), [desk]);
  const cut = useCallback((n: number | null, merge?: string) => desk.change("Cut after", n ? { display: "-webkit-box", "-webkit-box-orient": "vertical", "-webkit-line-clamp": String(n), "overflow-x": "hidden", "overflow-y": "hidden" } : (_, now) => uncut(now), { merge }), [desk]);
  const none = drawn.css === "none" || drawn.css === "";
  // One picked where nothing is drawn draws it, under the words.
  const setStyle = useCallback(
    (v: string) =>
      desk.change("Line", (n, now) => {
        const lines = now["text-decoration-line"] ?? desk.css(n.id)?.["text-decoration-line"] ?? "none";
        return v === "none" ? { "text-decoration-line": "none", "text-decoration-style": null } : { "text-decoration-style": v, ...(/^(none|)$/.test(lines) ? { "text-decoration-line": "underline" } : {}) };
      }),
    [desk],
  );
  const paint = useCallback((v: string, merge?: string) => desk.change("Line colour", { "text-decoration-color": v || null }, { merge: merge && `line-${merge}` }), [desk]);
  const dye = useCallback((v: string, merge?: string) => desk.change("Mark colour", { "--marker-color": v || null }, { merge: merge && `mark-${merge}` }), [desk]);
  const skip = useLatest((on: boolean) => desk.change("Line", { "text-decoration-skip-ink": on ? (inState ? "auto" : null) : "none" }));
  // A list says it for its items; words on their own become an item, marked inside so nothing around them moves.
  const setMark = useCallback(
    (v: string) => desk.change("List", listed ? { "list-style-type": v } : v === "none" ? { display: null, "list-style-type": null, "list-style-position": null } : { display: "list-item", "list-style-type": v, "list-style-position": "inside" }),
    [desk, listed],
  );
  const apart = useCallback<Plan>((v, now) => setBetween(now, v, flow), [flow]);
  const ink = valOf(look, "color").css;
  const between = (label: string) => (
    <Row label={label}>
      <LengthField label={label === "Between" ? "Between items" : "Between paragraphs"} props={P.between} val={flow === "free" ? { css: "0px", set: false, mixed: false } : valOf(look, "row-gap")} min={0} plan={apart} plain />
    </Row>
  );
  return (
    <>
      <PickRow row="Lines" label="How lines break" value={/nowrap/.test(wrap.css) || (!wrap.css && /nowrap|^pre$/.test(valOf(look, "white-space").css)) ? "nowrap" : wrap.css || "wrap"} mixed={wrap.mixed} options={WRAPS} pick={setWrap} />
      <PickRow label="Hyphens" value={hyphens.css || "manual"} mixed={hyphens.mixed} options={HYPHENS} pick={setHyphens} />
      {words && display !== "inline" && <NumberRow label="Cut after" name="Lines before it is cut" value={Number(clamp.css) || 0} quiet={!clamp.set} mixed={clamp.mixed} unit="lines" max={99} save={cut} />}
      {can("text-box-trim", "trim-both") && !/flex|grid/.test(display) && <PickRow label="Trim" value={readTrim(saidOf(look, ["text-box", "text-box-trim", "text-box-edge"]))} mixed={trims.some((t) => t.mixed)} options={TRIMMED} placeholder="Its own" pick={setTrimmed} />}
      <Row label="First line">
        <LengthField label="First line moved in" props={P.indent} val={or(valOf(look, "text-indent"), "0px")} plain />
      </Row>
      <Row label="Words">
        <LengthField label="Space between words" props={P.words} val={or(valOf(look, "word-spacing"), "0px")} plain />
      </Row>
      {blocks && !listed && between("Paragraphs")}
      {(listed || own || mark.set) && (
        <Group name="List">
          <PickRow label="List" value={!listed && !item && !mark.set ? "none" : mark.css || "disc"} mixed={mark.mixed} options={MARKS} pick={setMark} />
          {marked && (
            <Row label="Colour">
              <ColorField label="Mark colour" val={or(valOf(look, "--marker-color"), "currentcolor")} save={dye} ink={ink} />
            </Row>
          )}
          {listed && blocks && between("Between")}
        </Group>
      )}
      <Group name="Line">
        <PickRow label="Line" value={none ? "none" : style.css || "solid"} mixed={style.mixed || drawn.mixed} options={DRAWN} pick={setStyle} />
        {!drawn.mixed && !none && (
          <>
            <Row label="Colour">
              <ColorField label="Line colour" val={or(valOf(look, "text-decoration-color"), "currentcolor")} save={paint} ink={ink} />
            </Row>
            <Row label="Thickness">
              <LengthField label="Line thickness" props={P.thick} val={or(valOf(look, "text-decoration-thickness"), "auto")} min={0} words={THICK} plain />
            </Row>
            {drawn.css.includes("underline") && (
              <>
                <Row label="Gap">
                  <LengthField label="Gap under the words" props={P.gap} val={or(valOf(look, "text-underline-offset"), "auto")} words={AUTO} plain />
                </Row>
                <SwitchRow label="Skip the tails" on={valOf(look, "text-decoration-skip-ink").css !== "none"} mixed={valOf(look, "text-decoration-skip-ink").mixed} flip={skip} />
              </>
            )}
          </>
        )}
      </Group>
    </>
  );
}
/** Rows that belong together, a hairline above them. */
const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="dzt-group" role="group" aria-label={name}>
    {children}
  </div>
);

// ── Details ──

const FIGURES = pickOf({ usual: "The font’s own", "lining-nums": "Lining", "oldstyle-nums": "Old style" });
const WIDTHS = pickOf({ usual: "The font’s own", "proportional-nums": "Each its own", "tabular-nums": "All the same" });
const FRACTIONS = pickOf({ usual: "As typed", "diagonal-fractions": "Slanted", "stacked-fractions": "Stacked" });
const RAISED = pickOf({ none: "None", super: "Raised", sub: "Lowered" });

function Details({ look, target, words, family, parts, read, again }: PartProps & { read: boolean; again: () => void }) {
  const desk = useDesk();
  const book = useBook();
  const now = useMemo(() => saidOf(look, FEATURED), [look]);
  const mixed = FEATURED.some((p) => valOf(look, p).mixed);
  const has = variantsIn(now);
  const tags = useMemo(() => new Set(parts?.features.map((f) => f.tag)), [parts]);
  const word = (list: readonly SelectOption[]) => list.find((o) => has.has(o.value))?.value;
  const put = useLatest((label: string, make: (now: Styles, inState: boolean) => Patch) => desk.change(label, (_, now) => make(now, !!desk.ed().state)));
  const caps = useMemo(
    () =>
      pickOf({
        usual: "None", "small-caps": "For small letters", "all-small-caps": "For all letters",
        ...(tags.has("pcap") || has.has("petite-caps") ? { "petite-caps": "Petite" } : {}),
        ...(tags.has("unic") || has.has("unicase") ? { unicase: "One case" } : {}),
        ...(tags.has("titl") || has.has("titling-caps") ? { "titling-caps": "Titling" } : {}),
      }),
    [tags, now], // eslint-disable-line react-hooks/exhaustive-deps
  );
  /** A row for one group of words: there when the font can do it, or the design says it. */
  const row = (label: string, name: string, of: string, options: SelectOption[], offered: boolean) => {
    const is = word(options);
    const list = parts && !is ? options.filter((o) => o.value === "usual" || (CAN[o.value] ?? []).some((t) => tags.has(t))) : options;
    return (offered || is) && <PickRow row={label} label={name} value={is ?? "usual"} mixed={mixed} options={list} pick={(v) => put(name, (now, s) => setVariant(now, of, v === "usual" ? null : v, s))} />;
  };
  const display = valOf(look, "display").css;
  const byFont = tags.has("sups") || tags.has("subs");
  const raised = readRaised(now);
  const features = parts?.features.filter((f) => !hasOwnRow(f.tag)) ?? [];
  const spaced = /[1-9]/.test(resolveVars(valOf(look, "letter-spacing").css, book) ?? "");
  const kerning = valOf(look, "font-kerning");
  const mode = valOf(look, "writing-mode");
  const way = valOf(look, "direction");
  const edge = valOf(look, "-webkit-text-stroke-width");
  const ink = valOf(look, "color").css;
  const rim = useCallback((v: string, merge?: string) => desk.change("Edge colour", (_, now) => ({ "-webkit-text-stroke-color": v || null, ...(v && !parseFloat(now["-webkit-text-stroke-width"] ?? "") ? { "-webkit-text-stroke-width": "1px" } : {}) }), { merge: merge && `edge-${merge}` }), [desk]);
  const setWay = useCallback((v: string) => desk.change("Direction", { direction: v === "ltr" && !desk.ed().state ? null : v }), [desk]);
  const setMode = useCallback((v: string) => desk.change("Set", v === "horizontal-tb" && !desk.ed().state ? { "writing-mode": null, "text-orientation": null } : { "writing-mode": v }), [desk]);
  // A quote mark that starts the words stands out to the left of them, as far as it is wide in this font.
  const quote = words && target.nodes.every((n) => /^\s*["'“‘«„‚‹]/.test(textOf(n)));
  const indent = valOf(look, "text-indent");
  const hang = useLatest((on: boolean) =>
    desk.change("Quote", (n, now) => ({ "text-indent": on ? `${num(-advance(family, weightIn(now["font-weight"] ?? desk.css(n.id)?.["font-weight"] ?? "400", book) ?? 400, textOf(n).trim()[0]!), 3)}em` : desk.ed().state ? "0" : null })),
  );
  return (
    <>
      <PickRow row="Small caps" label="Small capitals" value={word(caps) ?? "usual"} mixed={mixed} options={caps} pick={(v) => put("Small capitals", (now, s) => setVariant(now, "small-caps", v === "usual" ? null : v, s))} />
      {row("Figures", "Figures", "lining-nums", FIGURES, tags.has("onum") || tags.has("lnum"))}
      {row("Widths", "Figure widths", "tabular-nums", WIDTHS, tags.has("tnum") || tags.has("pnum"))}
      {row("Fractions", "Fractions", "diagonal-fractions", FRACTIONS, tags.has("frac") || tags.has("afrc"))}
      {(byFont || display === "inline" || raised !== "none") && <PickRow label="Raised" value={raised} mixed={mixed || valOf(look, "vertical-align").mixed} options={RAISED} pick={(v) => put("Raised", (now, s) => setRaised(now, v, byFont, s))} />}
      {read && (
        <Group name={`What ${family || "the font"} can do`}>
          {(!parts || parts.kerning) && <SwitchRow label="Kerning" on={kerning.css !== "none"} mixed={kerning.mixed} flip={(on) => put("Kerning", (_, s) => ({ "font-kerning": on ? (s ? "auto" : null) : "none" }))} />}
          {features.map((f) => (
            <SwitchRow key={f.tag} label={f.label} on={featureOn(now, f.tag, f.usual)} mixed={mixed} flip={(on) => put(f.label, (now, s) => setFeature(now, f.tag, f.usual, on, s))} />
          ))}
          {spaced && tags.has("liga") && featureOn(now, "liga", true) && <p className="dzi-note">Spaced letters don’t join.</p>}
          {!parts && !!family && isHere(family) && !hasList() && canListAll() && (
            <Button size="sm" variant="ghost" onClick={() => void listAll().then((ok) => (ok ? again() : desk.ed().say("The font could not be read.")))}>
              Read what {family} can do
            </Button>
          )}
        </Group>
      )}
      <Group name="Page">
        {!/flex|grid|^inline$/.test(display) && <Columns look={look} ink={ink} />}
        {quote && <SwitchRow label="Quote outside" on={/^-/.test(indent.css)} mixed={indent.mixed} flip={hang} />}
        <ChoiceRow label="Direction" value={way.mixed ? "" : way.css || "ltr"} quiet={!way.set} choices={WAYS} pick={setWay} />
        {display !== "inline" && <PickRow label="Set" value={mode.css || "horizontal-tb"} mixed={mode.mixed} options={SETS} pick={setMode} />}
        {/^vertical/.test(mode.css) && <SwitchRow label="Letters upright" on={valOf(look, "text-orientation").css === "upright"} mixed={valOf(look, "text-orientation").mixed} flip={(on) => put("Letters upright", (_, s) => ({ "text-orientation": on ? "upright" : s ? "mixed" : null }))} />}
        <Row label="Edge">
          <div className="dz-pair dzi-side">
            <ColorField label="Edge colour" val={valOf(look, "-webkit-text-stroke-color")} save={rim} ink={ink} />
            <LengthField label="Edge width" props={P.edge} val={edge} min={0} percent={false} plain />
          </div>
        </Row>
      </Group>
    </>
  );
}
const CAN: Record<string, readonly string[]> = { "lining-nums": ["lnum"], "oldstyle-nums": ["onum"], "proportional-nums": ["pnum"], "tabular-nums": ["tnum"], "diagonal-fractions": ["frac"], "stacked-fractions": ["afrc"] };

const COLUMNS = ["columns", "column-count", "column-rule", "column-rule-width", "column-rule-color"];
const whole: Plan = (v, now) => ({ ...columnParts(now), "column-rule-width": v, ...(v && parseFloat(v) ? { "column-rule-style": now["column-rule-style"] ?? columnParts(now)["column-rule-style"] ?? "solid" } : { "column-rule-style": null, "column-rule-color": null }) });
/** Words set in columns, with the space and the line between them once there are two. */
function Columns({ look, ink }: { look: Look; ink: string }) {
  const desk = useDesk();
  const now = saidOf(look, COLUMNS);
  const count = readCount(now);
  const said = { ...now, ...columnParts(now) };
  const set = useCallback((n: number | null, merge?: string) => desk.change("Columns", (_, now) => ({ ...columnParts(now), "column-count": n && n > 1 ? String(Math.round(n)) : null, ...(n && n > 1 ? {} : { "column-rule-width": null, "column-rule-style": null, "column-rule-color": null }) }), { merge }), [desk]);
  const dye = useCallback((v: string, merge?: string) => desk.change("Column line", (_, now) => ({ ...columnParts(now), "column-rule-color": v || null, "column-rule-style": now["column-rule-style"] ?? "solid", "column-rule-width": now["column-rule-width"] ?? "1px" }), { merge: merge && `rule-${merge}` }), [desk]);
  const val = (p: string, css: string): Val => ({ css: said[p] ?? css, set: !!said[p], mixed: valOf(look, p).mixed });
  return (
    <>
      <NumberRow label="Columns" value={count} quiet={count === 1} mixed={valOf(look, "column-count").mixed} min={1} max={12} save={set} />
      {count > 1 && (
        <>
          <Row label="Apart">
            <LengthField label="Between columns" props={P.columns} val={valOf(look, "column-gap").set ? valOf(look, "column-gap") : { css: "normal", set: false, mixed: false }} min={0} words={NORMAL} plain />
          </Row>
          <Row label="Line">
            <div className="dz-pair dzi-side">
              <ColorField label="Column line colour" val={val("column-rule-color", "currentcolor")} save={dye} ink={ink} />
              <LengthField label="Column line width" props={P.rule} val={val("column-rule-width", "0px")} min={0} percent={false} plan={whole} plain />
            </div>
          </Row>
        </>
      )}
    </>
  );
}

// ── Axes ──

const weightNow = (v: Val, book: TokenBook, usual: number) => weightIn(v.css, book) ?? usual;
function Axes({ look, parts }: PartProps & { parts: FontParts }) {
  const desk = useDesk();
  const book = useBook();
  const [variation, weight] = [valOf(look, "font-variation-settings"), valOf(look, "font-weight")];
  const at = readTags(resolveVars(variation.css === "normal" ? "" : variation.css, book) ?? "");
  const is = (a: FontParts["axes"][number]) => (cssWeights(a) ? weightNow(weight, book, a.usual) : (at.get(a.tag) ?? a.usual));
  const write = (now: Styles, to: ReadonlyMap<string, number>): Patch => {
    const next = readTags(now["font-variation-settings"] ?? "");
    const patch: Patch = {};
    for (const a of parts.axes) {
      const n = to.get(a.tag);
      if (n === undefined) continue;
      // Weight has a property of its own, which every other weight of the page goes by.
      if (cssWeights(a)) next.delete("wght"), (patch["font-weight"] = num(n, 0));
      else if (n === a.usual) next.delete(a.tag);
      else next.set(a.tag, n);
    }
    return { ...patch, "font-variation-settings": writeTags(next) ?? (desk.ed().state ? "normal" : null) };
  };
  const slide = (a: FontParts["axes"][number]) => (n: number | null, merge?: string) =>
    desk.change(cssWeights(a) ? "Weight" : "Font shape", (_, now) => (cssWeights(a) && n === null ? { "font-weight": null } : write(now, new Map([[a.tag, n ?? a.usual]]))), { merge });
  const named = useMemo(() => parts.named.map((s, i): SelectOption => ({ value: String(i), label: s.label })), [parts]);
  const here = parts.named.findIndex((s) => parts.axes.every((a) => Math.abs((s.at[a.tag] ?? a.usual) - is(a)) < 0.01));
  const wear = useLatest((v: string) => ((s: FontStyle | undefined) => s && desk.change("Named style", (_, now) => write(now, new Map(Object.entries(s.at)))))(parts.named[Number(v)]));
  return (
    <>
      {named.length > 0 && <PickRow label="Named" value={here < 0 ? "" : String(here)} mixed={variation.mixed || weight.mixed} options={named} placeholder="Its own" pick={wear} />}
      {parts.axes.map((a) => (
        <AxisRow key={a.tag} label={a.label} value={is(a)} quiet={cssWeights(a) ? !weight.set : !at.has(a.tag)} mixed={cssWeights(a) ? weight.mixed : variation.mixed} min={a.min} max={a.max} save={slide(a)} />
      ))}
    </>
  );
}
