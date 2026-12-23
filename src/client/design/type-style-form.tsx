/** What a type style says, to change: in the Type section's card and in the Tokens tab. Every element that has the style follows. */
import { useMemo } from "react";
import { Select, type SelectOption } from "@/components/affect/select";
import { readFont } from "./inspect-font.js";
import { asDrawn, facesOf, familiesOf, isHere } from "./inspect-fonts.js";
import { isSlanted, LINE, sampleOf, sizeOf, SPACE, weightIn } from "./inspect-type-values.js";
import { fontLabel, readEntry, resolveVars, showLen, type TokenBook } from "./inspect-values.js";
import { Field } from "./left-field.js";
import type { DesignEditor } from "./types.js";
import { changeStyle, renameStyle, styleName, styleNamed, styleTaken, type StyleProp, type TypeStyle } from "./type-styles.js";
import "./inspect-type.css";

const CASES: SelectOption[] = [
  { value: "none", label: "As typed" },
  { value: "uppercase", label: "Capitals" },
  { value: "capitalize", label: "Each Word" },
  { value: "lowercase", label: "Small letters" },
];
/** A style in itself, no bigger than a row has room for. */
export function StyleSample({ style, book, text, most = 20 }: { style: TypeStyle; book: TokenBook; text: string; most?: number }) {
  const at = (p: StyleProp) => resolveVars(style.parts[p] ?? "", book) || undefined;
  const px = sizeOf(style.parts["font-size"] ?? "", undefined, book);
  return (
    <span
      className="dzt-ag"
      style={{
        fontFamily: asDrawn(at("font-family") ?? "") || undefined,
        fontWeight: at("font-weight"),
        fontStyle: at("font-style"),
        fontSize: Math.min(most, Math.max(11, px)),
        letterSpacing: at("letter-spacing")?.replace(/^(-?[\d.]+)px$/, (_, n: string) => `${Number(n) / px}em`),
        textTransform: at("text-transform") as "none" | undefined,
      }}
    >
      {text}
    </span>
  );
}

export function StyleForm({ ed, name, book, fresh, renamed }: { ed: { current: DesignEditor }; name: string; book: TokenBook; fresh: boolean; renamed: (name: string) => void }) {
  const s = styleNamed(ed.current.doc.tokens, name);
  const family = familiesOf(resolveVars(s?.parts["font-family"] ?? "", book) ?? "").find(isHere) ?? "Inter";
  const weight = weightIn(s?.parts["font-weight"] ?? "400", book);
  const slant = isSlanted(s?.parts["font-style"] ?? "");
  const cut = weight === null ? "" : `${weight}${slant ? "i" : ""}`;
  const faces = useMemo(() => {
    const all = facesOf(family).map((f): SelectOption => ({ value: `${f.weight}${f.italic ? "i" : ""}`, label: f.label, ...(f.as ? { description: f.as } : {}) }));
    return cut && !all.some((o) => o.value === cut) ? [{ value: cut, label: cut.replace("i", " italic") }, ...all] : all;
  }, [family, cut]);
  if (!s) return null;
  const at = (p: StyleProp) => s.parts[p] ?? "";
  const px = sizeOf(at("font-size"), undefined, book);
  /** null when it was kept, else why it wasn't. */
  const put = (prop: StyleProp, v: string | null, what: string): string | null => {
    if (v === null || (!v && prop === "font-size")) return `That is not ${what}`;
    if (v === at(prop)) return null;
    if (changeStyle(ed.current.doc, name, prop, v) === ed.current.doc) return "It would go by itself";
    ed.current.edit(`the style ${s.label}`, (d) => changeStyle(d, name, prop, v));
    return null;
  };
  const call = (typed: string): string | null => {
    const to = styleName(typed);
    if (!to) return "Use letters or numbers";
    if (to === name) return null;
    if (styleTaken(ed.current.doc.tokens, to)) return "That name is taken";
    ed.current.edit(`naming ${typed.trim()}`, (d) => renameStyle(d, name, to));
    renamed(to);
    return null;
  };
  const wear = (v: string) =>
    ed.current.edit(`the style ${s.label}`, (d) => {
      const next = changeStyle(d, name, "font-weight", v.replace("i", ""));
      return v.endsWith("i") === slant ? next : changeStyle(next, name, "font-style", v.endsWith("i") ? "italic" : at("font-style") ? "normal" : "");
    });
  return (
    <div className="dzt-form">
      <div className="dzt-sample" aria-hidden="true">
        <StyleSample style={s} book={book} text={sampleOf("")} most={24} />
      </div>
      <Field label="Name" text={s.label} save={call} select={fresh} />
      <Field label="Font" text={at("font-family") ? fontLabel(at("font-family"), book) : ""} save={(t) => put("font-family", readFont(t, book), "a font")} />
      <div className="dz-pair">
        <Select size="sm" label="Weight" options={faces} value={cut || null} onChange={wear} />
        <Field label="Size" text={showLen(at("font-size"), book)} save={(t) => put("font-size", readEntry(t, book, { unit: "px", min: 1, kinds: ["text", "size"] }), "a size")} />
      </div>
      <div className="dz-pair">
        <Field label="Line height" text={at("line-height") ? LINE.show(at("line-height"), px, true, book) : ""} save={(t) => put("line-height", LINE.read(t, at("line-height"), px, true, book), "a line height")} />
        <Field label="Letters" text={at("letter-spacing") ? SPACE.show(at("letter-spacing"), px, true, book) : ""} save={(t) => put("letter-spacing", SPACE.read(t, at("letter-spacing") || "0", px, true, book), "a space")} />
      </div>
      <Select size="sm" label="Capitals" options={CASES} value={at("text-transform") || "none"} onChange={(v) => void put("text-transform", v, "a case")} />
    </div>
  );
}
