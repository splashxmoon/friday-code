/** Type, in the right panel: the words' colour with their weight and size beside it, and the rest of the type under it. */
import { memo, useCallback, useMemo, useState } from "react";
import {
  AlignCenterIcon, AlignJustifyIcon, AlignLeftIcon, AlignRightIcon, AlignVerticalJustifyCenterIcon, AlignVerticalJustifyEndIcon, AlignVerticalJustifyStartIcon, BoldIcon, CaseLowerIcon, CaseSensitiveIcon, CaseUpperIcon, ItalicIcon, MinusIcon, MoveHorizontalIcon,
  MoveVerticalIcon, SquareIcon, StrikethroughIcon, TypeIcon, UnderlineIcon,
} from "lucide-react";
import { Button } from "@/components/affect/button";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { TextArea } from "@/components/affect/text-area";
import { ToggleGroup, type ToggleGroupItem } from "@/components/affect/toggle-group";
import { textOf, type TokenKind } from "../../design-model.js";
import { setText } from "../../design-ops.js";
import { ColorRow } from "./inspect-color.js";
import { parentFlow, styleIn, useBook, useDesk, valOf, type Desk, type Look, type Target } from "./inspect-desk.js";
import { ChoiceRow, Glyph, LengthField, Pair, Row, Section, useLatest, type Choice } from "./inspect-fields.js";
import { FontRow } from "./inspect-font.js";
import { familiesOf, isHere } from "./inspect-fonts.js";
import { targetKey, useOpened, type Kind } from "./inspect-layout.js";
import { LettersButton } from "./inspect-letters.js";
import { Unseen } from "./inspect-stack.js";
import { AmountField, AmountRow, FaceRow } from "./inspect-type-fields.js";
import { StyleRow, StylesButton } from "./inspect-type-style.js";
import { downProp, hasRoom, holdOf, isSlanted, LINE, offAxis, readDown, SPACE, weightIn, type Hold } from "./inspect-type-values.js";
import { num, readSize, resolveVars, showLen, sizeChange, weightOf, type Patch, type Styles } from "./inspect-values.js";
import "./inspect-type.css";

const glyph = { size: 16, strokeWidth: 1.6 } as const;
const mark = { size: 14, strokeWidth: 1.6 } as const;
const P = { color: ["color"], size: ["font-size"] } as const;
const SIZES: readonly TokenKind[] = ["text", "size", "font"];
const LEADING: readonly TokenKind[] = ["leading"];
const TRACKING: readonly TokenKind[] = ["tracking"];
const COMMON = [11, 12, 13, 14, 16, 18, 20, 24, 32, 40, 48, 64, 72, 96] as const;
const LINES = [{ label: "Auto", css: "normal" }, ...["1", "1.2", "1.35", "1.5", "1.75"].map((v) => ({ label: v, css: v }))] as const;
const LINE_UNITS = [{ label: "As a multiple", unit: "" }, { label: "In pixels", unit: "px" }, { label: "In percent", unit: "%" }] as const;
const SPACES = [["-4%", "-0.04em"], ["-2%", "-0.02em"], ["-1%", "-0.01em"], ["0%", "0"], ["2%", "0.02em"], ["5%", "0.05em"], ["10%", "0.1em"]].map(([label, css]) => ({ label: label!, css: css! }));
const SPACE_UNITS = [{ label: "In percent", unit: "%" }, { label: "In pixels", unit: "px" }] as const;
const SIZE_MARK = <Glyph name="Letter size"><TypeIcon {...mark} /></Glyph>;
const LINE_MARK = <Glyph name="Line height"><MoveVerticalIcon {...mark} /></Glyph>;
const ALIGNS: readonly Choice[] = [
  { value: "left", label: "Left", icon: <AlignLeftIcon {...glyph} /> },
  { value: "center", label: "Centre", icon: <AlignCenterIcon {...glyph} /> },
  { value: "right", label: "Right", icon: <AlignRightIcon {...glyph} /> },
  { value: "justify", label: "Both edges", icon: <AlignJustifyIcon {...glyph} /> },
];
const DOWNS: readonly Choice[] = [
  { value: "start", label: "Top", icon: <AlignVerticalJustifyStartIcon {...glyph} /> },
  { value: "center", label: "Middle", icon: <AlignVerticalJustifyCenterIcon {...glyph} /> },
  { value: "end", label: "Bottom", icon: <AlignVerticalJustifyEndIcon {...glyph} /> },
];
const HOLDS: readonly Choice[] = [
  { value: "wide", label: "As wide as its words", icon: <MoveHorizontalIcon {...glyph} /> },
  { value: "tall", label: "As tall as its words", icon: <MoveVerticalIcon {...glyph} /> },
  { value: "fixed", label: "A fixed size", icon: <SquareIcon {...glyph} /> },
];
const CASES: readonly Choice[] = [
  { value: "none", label: "As typed", icon: <MinusIcon {...glyph} /> },
  { value: "uppercase", label: "Capitals", icon: <CaseUpperIcon {...glyph} /> },
  { value: "capitalize", label: "Each Word", icon: <CaseSensitiveIcon {...glyph} /> },
  { value: "lowercase", label: "Small letters", icon: <CaseLowerIcon {...glyph} /> },
];
type Mark = "bold" | "italic" | "underline" | "line-through";
const MARKS: ToggleGroupItem<Mark>[] = [
  { value: "bold", ariaLabel: "Bold", label: <Glyph name="Bold"><BoldIcon {...glyph} /></Glyph> },
  { value: "italic", ariaLabel: "Italic", label: <Glyph name="Italic"><ItalicIcon {...glyph} /></Glyph> },
  { value: "underline", ariaLabel: "Underlined", label: <Glyph name="Underlined"><UnderlineIcon {...glyph} /></Glyph> },
  { value: "line-through", ariaLabel: "Struck through", label: <Glyph name="Struck through"><StrikethroughIcon {...glyph} /></Glyph> },
];
/** The words themselves, for one element that holds nothing else. Kept while they are typed, so the caret stays where it is. */
const WordsRow = memo(function WordsRow({ id, text }: { id: string; text: string }) {
  const desk = useDesk();
  const [typed, setTyped] = useState<{ id: string; text: string } | null>(null);
  return (
    <Row label="Words">
      <TextArea
        aria-label="Words"
        minRows={1}
        maxRows={6}
        value={typed?.id === id ? typed.text : text}
        onFocus={() => setTyped({ id, text })}
        onBlur={() => setTyped(null)}
        onChange={(e) => {
          const words = e.target.value;
          setTyped({ id, text: words });
          desk.edit("Words", (doc) => setText(doc, id, words), "words");
        }}
      />
    </Row>
  );
});

/** "600 · 13" at the end of the words' colour: opens the rows of type under it. */
const TypeButton = memo(function TypeButton({ text, open, toggle }: { text: string; open: boolean; toggle: (open: boolean) => void }) {
  return (
    <span className="dz-named">
      <Button variant="ghost" size="sm" aria-label={`Type, ${text}`} aria-expanded={open} onClick={() => toggle(!open)}>
        {text}
      </Button>
    </span>
  );
});

export function TypeSection({ look, target, kind }: { look: Look; target: Target; kind: Kind }) {
  const [opened, open] = useOpened(targetKey(target));
  // Open for words. For a box it is what the words in it are given: one row, until it is asked for.
  const holds = useMemo(() => target.nodes.some((n) => /^(input|textarea|select)$/.test(n.tag) || n.children.some((c) => c.tag === "#text" && !!c.text?.trim())), [target]);
  const type = opened("type") !== holds;
  const setType = useCallback((o: boolean) => open("type", o !== holds), [open, holds]);
  if (kind.drawing || kind.picture) return null;
  return (
    <Section title="Type" add={<StylesButton look={look} />}>
      <TypeRows look={look} target={target} kind={kind} open={type} setOpen={setType} />
    </Section>
  );
}

function TypeRows({ look, target, kind, open, setOpen }: { look: Look; target: Target; kind: Kind; open: boolean; setOpen: (open: boolean) => void }) {
  const desk = useDesk();
  const book = useBook();
  const size = valOf(look, "font-size");
  const weight = valOf(look, "font-weight");
  const w = weightOf(resolveVars(weight.css, book) ?? weight.css);
  const short = weight.mixed || size.mixed ? "Mixed" : [w, showLen(size.css, book, 1)].filter(Boolean).join(" · ") || "Type";
  const button = useMemo(() => <TypeButton text={short} open={open} toggle={setOpen} />, [short, open, setOpen]);
  const lines = valOf(look, "text-decoration-line");
  const slant = valOf(look, "font-style");
  const bold = (weightIn(weight.css, book) ?? 400) >= 600;
  const italic = isSlanted(resolveVars(slant.css, book) ?? "");
  const on = useMemo<Mark[]>(() => [...(bold ? ["bold" as const] : []), ...(italic ? ["italic" as const] : []), ...(["underline", "line-through"] as const).filter((x) => lines.css.includes(x))], [bold, italic, lines.css]);
  const one = target.nodes.length === 1 && kind.words ? target.nodes[0]! : null;
  const setAlign = useCallback((v: string) => desk.change("Text align", { "text-align": v }), [desk]);
  const setCase = useCallback((v: string) => desk.change("Capitals", { "text-transform": v }), [desk]);
  const sizes = useMemo(() => COMMON.map((n): DropdownMenuItem => ({ label: String(n), checked: size.css === `${n}px`, onSelect: () => desk.change("Letter size", { "font-size": `${n}px` }) })), [desk, size.css]);
  const font = valOf(look, "font-family");
  const family = useMemo(() => (font.mixed ? "" : (familiesOf(resolveVars(font.css, book) ?? "").find(isHere) ?? "")), [font, book]);
  const align = valOf(look, "text-align");
  const back = valOf(look, "direction").css === "rtl";
  const cased = valOf(look, "text-transform");
  const setMarks = useLatest((next: Mark[]) => {
    const has = (m: Mark) => next.includes(m);
    if (has("bold") !== bold) desk.change("Bold", (_, now) => ({ "font-weight": has("bold") ? "700" : "400", ...offAxis(now["font-variation-settings"], !!desk.ed().state) }));
    else if (has("italic") !== italic) desk.change("Italic", { "font-style": has("italic") ? "italic" : "normal" });
    // A line over the words has no button here, and stays.
    else desk.change("Line", { "text-decoration-line": [...(/overline/.test(lines.css) ? ["overline"] : []), ...(["underline", "line-through"] as const).filter(has)].join(" ") || "none" });
  });
  const rows = (
    <>
      {one && <WordsRow id={one.id} text={textOf(one)} />}
      <StyleRow look={look} />
      <FontRow css={font.css} set={font.set} mixed={font.mixed} />
      <FaceRow family={family} weight={weight} slant={slant} axes={valOf(look, "font-variation-settings")} />
      <Row label="Size">
        <Pair>
          <LengthField label="Letter size" props={P.size} val={size} prefix={SIZE_MARK} min={1} kinds={SIZES} more={sizes} />
          <AmountField label="Line height" prop="line-height" way={LINE} val={valOf(look, "line-height")} size={size.css} prefix={LINE_MARK} usual={LINES} units={LINE_UNITS} kinds={LEADING} />
        </Pair>
      </Row>
      <AmountRow name="Letters" label="Space between letters" prop="letter-spacing" way={SPACE} val={valOf(look, "letter-spacing")} size={size.css} usual={SPACES} units={SPACE_UNITS} kinds={TRACKING} />
      <ChoiceRow label="Align" name="Text align" value={align.mixed ? "" : align.css === "start" ? (back ? "right" : "left") : align.css === "end" ? (back ? "left" : "right") : align.css} quiet={!align.set} choices={ALIGNS} pick={setAlign} />
      {kind.words && <DownRow look={look} target={target} />}
      {kind.words && !desk.ed().state && <HoldRow look={look} target={target} />}
      <ChoiceRow label="Capitals" value={cased.mixed ? "" : (resolveVars(cased.css, book) || "none")} quiet={!cased.set} choices={CASES} pick={setCase} />
      <Row label="Marks">
        <div className="dzi-styled">
          <ToggleGroup variant="tray" aria-label="Marks" className="dz-marks" items={MARKS} value={on} onChange={setMarks} />
          <LettersButton look={look} target={target} words={kind.words} />
        </div>
      </Row>
    </>
  );
  return (
    <>
      <ColorRow label="Text" name="Text colour" props={P.color} val={valOf(look, "color")} end={button} />
      {open ? (
        rows
      ) : (
        <Unseen card="Type" open={() => setOpen(true)}>
          {() => rows}
        </Unseen>
      )}
    </>
  );
}

/** What the design says of an element over how it came out. */
const allOf = (desk: Desk, n: Target["nodes"][number]): Styles => ({ ...desk.css(n.id), ...styleIn(n, desk.ed().state) });
/** Where the words stand in a box that is taller than they are. */
function DownRow({ look, target }: { look: Look; target: Target }) {
  const desk = useDesk();
  const all = target.nodes.map((n) => allOf(desk, n));
  const at = all.map((now) => readDown(now[downProp(now)] ?? ""));
  const set = target.nodes.some((n) => ((own) => own[downProp(allOf(desk, n))] !== undefined)(styleIn(n, desk.ed().state)));
  // `look` is what tells it that something was measured or changed.
  void look;
  const pick = useCallback(
    (v: string) =>
      desk.change("Words up or down", (n) => {
        const prop = downProp(allOf(desk, n));
        return { [prop]: prop === "align-content" && v === "start" && !desk.ed().state ? null : v };
      }),
    [desk],
  );
  if (target.nodes.some((n, i) => all[i]!.display === "inline" || (!all[i]!["align-content"]?.match(/^(center|end|flex-end)$/) && !hasRoom(desk.css(n.id) ?? {})))) return null;
  return <ChoiceRow label="Down" name="Words up or down" value={at.every((x) => x === at[0]) ? at[0]! : ""} quiet={!set} choices={DOWNS} pick={pick} />;
}

/** How the box takes its words: as wide, as tall, or a size of its own. */
function HoldRow({ look, target }: { look: Look; target: Target }) {
  const desk = useDesk();
  void look;
  const holds = target.nodes.map((n): Hold => {
    const own = styleIn(n, null);
    const flow = parentFlow(target, n.id, desk.css);
    const p = target.parents.get(n.id);
    return holdOf({
      display: own.display ?? desk.css(n.id)?.display ?? "",
      w: readSize(own, "width", flow) ?? "",
      h: readSize(own, "height", flow) ?? "",
      flow,
      placed: /^(absolute|fixed)$/.test(own.position ?? ""),
      lines: own["align-self"] && own["align-self"] !== "auto" ? own["align-self"] : ((p && styleIn(p, null)["align-items"]) ?? ""),
    });
  });
  const pick = useCallback(
    (v: string) =>
      desk.change("How the box takes its words", (n, now) => {
        const flow = parentFlow(desk.target(), n.id, desk.css);
        const css = desk.css(n.id) ?? {};
        const px = (k: string) => `${num(Math.ceil((parseFloat(css[k] ?? "") || 0) * 10) / 10, 1)}px`;
        const inline = (now.display ?? css.display) === "inline";
        const w = readSize(now, "width", flow);
        const patch: Patch = inline && v !== "wide" ? { display: "inline-block" } : {};
        if (v === "wide") return inline ? {} : { ...sizeChange(now, "height", flow, ""), ...sizeChange(now, "width", flow, "hug") };
        // A width it has already is kept: only one that goes by the words is made to stay as it is now.
        const keep = !inline && !!w && w !== "hug";
        return { ...patch, ...sizeChange(now, "height", flow, v === "fixed" ? px("height") : ""), ...(keep ? {} : sizeChange(now, "width", flow, px("width"))) };
      }),
    [desk],
  );
  return <ChoiceRow label="Box" name="How the box takes its words" value={holds.every((h) => h === holds[0]) ? holds[0]! : ""} quiet={target.nodes.every((n) => !n.style.width && !n.style.height)} choices={HOLDS} pick={pick} />;
}
