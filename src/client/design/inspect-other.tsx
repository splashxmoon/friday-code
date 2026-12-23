/**
 * Other styles, last of the element's own sections: those it has that no other section shows, by their CSS names, and a way to add one.
 * What is typed goes through the design's own rules, and has to be something the browser knows.
 */
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { BracesIcon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { TextArea } from "@/components/affect/text-area";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import { isStyleProp, isStyleValue, type StateName } from "../../design-model.js";
import { setStyle } from "../../design-ops.js";
import { changeTo, commonOf, cssText, readCss } from "./css-text.js";
import { isOurs } from "./inspect-box.js";
import { useBook, useDesk, type Look, type Target } from "./inspect-desk.js";
import { Entry, Section } from "./inspect-fields.js";
import { targetKey, type Kind } from "./inspect-layout.js";
import { longhands, resolveVars, type Styles, type TokenBook } from "./inspect-values.js";
import "./inspect-other.css";

/** Package B: true once the section below is written. Until then Inspector.tsx leaves it out. */
export const OTHER_ON: boolean = true;

/** What the other sections show, or keep for themselves. */
const SHOWN = new RegExp(
  `^(${[
    "display|position|top|right|bottom|left|z-index|flex-direction|flex-wrap|flex-grow|flex-shrink|flex-basis|justify-(content|items|self)|align-(items|self|content)|(row-|column-)?gap|grid-template-columns",
    "(min-|max-)?(width|height)|(padding|margin)-(top|right|bottom|left)|overflow(-[xy])?|border-(top|right|bottom|left)-.*|outline-(width|style|color|offset)|box-shadow|text-shadow|opacity|(backdrop-)?filter|mix-blend-mode|rotate|scale|translate",
    "object-position|stroke-(dasharray|linecap|linejoin|miterlimit|opacity)|vector-effect|marker-(start|end)",
    "background-(color|image|size|position|repeat|attachment|origin|clip|blend-mode)|color|fill|stroke|stroke-width|object-fit",
    "font-(family|size|weight|style|feature-settings|variation-settings)|line-height|letter-spacing|word-spacing|text-(align|transform|indent|wrap|underline-offset|decoration-(line|style|color|thickness))|list-style-(type|position)",
    "grid-(template-rows|auto-(flow|rows|columns)|(column|row)-(start|end))|order|aspect-ratio|scroll-snap-type|scrollbar-width|transform-origin|corner-.*-shape|clip-path|mask-image",
    "text-box(-trim|-edge)?|hyphens|text-decoration-skip-ink|font-variant(-caps|-numeric|-ligatures|-position)?|font-kerning|columns|column-(count|rule(-width|-style|-color)?)|direction|writing-mode|text-orientation|--marker-color",
    "-webkit-(line-clamp|box-orient|text-stroke-width|text-stroke-color|text-fill-color|backdrop-filter)",
  ].join("|")})$`,
);
/** A style as typed: "cursor: pointer", or a value for one that is already named. null when it isn't one. */
export function readStyle(prop: string, value: string, book: TokenBook, knows: (prop: string, value: string) => boolean): Styles | null {
  const p = prop.trim().toLowerCase();
  const v = value.trim().replace(/;$/, "").replace(/\s*!important$/i, "").trim();
  if (!v || !isStyleProp(p) || !isStyleValue(v)) return null;
  // A token's value is what counts, not that any var() is let through.
  return p.startsWith("--") || knows(p, resolveVars(v, book) ?? v) ? longhands({ [p]: v }) : null;
}
const knows = (p: string, v: string) => typeof CSS === "undefined" || CSS.supports(p, v);
const WRONG = "That is not a style the browser knows, so it was put back";

export function OtherSection({ target }: { look: Look; target: Target; kind: Kind }) {
  const desk = useDesk();
  const { state } = desk.ed();
  const [adding, setAdding] = useState<string | null>(null);
  const on = targetKey(target) + (state ?? "");
  const rows = useMemo(() => {
    const own = target.nodes.map((n) => longhands((state ? n.states?.[state] : n.style) ?? {}));
    const names = [...new Set(own.flatMap((s) => Object.keys(s)))].filter((p) => !SHOWN.test(p) && !(p === "transform" && own.every((s) => isOurs(s[p] ?? ""))) && (!!state || !/^transition(-|$)/.test(p)));
    return names.map((p) => ({ p, css: own[0]![p] ?? "", mixed: own.some((s) => s[p] !== own[0]![p]) }));
  }, [target, state]);
  if (!target.nodes.length) return null;
  return (
    <Section
      title="Other styles"
      add={
        <span className="dzo-head">
          <AllCss key={on} target={target} state={state} />
        <Tooltip content="Add a style">
          <IconButton size="sm" title="" label="Add a style" icon={<PlusIcon size={16} strokeWidth={1.6} />} onClick={() => setAdding(on)} />
        </Tooltip>
        </span>
      }
    >
      {(rows.length > 0 || adding === on) && (
        <>
          {rows.map((r) => (
            <OtherRow key={r.p} {...r} />
          ))}
          {adding === on && <NewRow done={() => setAdding(null)} />}
        </>
      )}
    </Section>
  );
}
/** All of what is on the element as text: read, changed, or pasted from code, and put on together when every line of it is good. */
function AllCss({ target, state }: { target: Target; state: StateName | null }) {
  const desk = useDesk();
  const book = useBook();
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  const at = useRef<HTMLSpanElement>(null);
  const [off, setOff] = useState(14);
  const show = () => {
    const left = (el?: Element | null) => el?.getBoundingClientRect().left ?? 0;
    // Clear of the panel, as every card of it stands.
    setOff(Math.max(14, left(at.current) - left(at.current?.closest(".dz-ins")) + 10));
    setText(cssText(now()));
  };
  const now = () => commonOf(desk.target().nodes.map((n) => (state ? n.states?.[state] : n.style) ?? {}));
  const close = () => (setText(null), setWrong(""));
  const put = () => {
    const read = readCss(text ?? "", book, knows);
    if (read.wrong) return setWrong(`Line ${read.wrong.line}: ${read.wrong.why}.`);
    const { off, on } = changeTo(now(), read.style);
    const ids = desk.target().nodes.map((n) => n.id);
    if (Object.keys(off).length || Object.keys(on).length) desk.edit("changing its CSS", (d) => setStyle(setStyle(d, ids, off, state), ids, on, state));
    close();
  };
  const many = target.nodes.length > 1;
  return (
    <span ref={at}>
      <Tooltip content="Edit all its CSS" disabled={text !== null}>
        <IconButton size="sm" title="" label="Edit all its CSS" aria-haspopup="dialog" aria-expanded={text !== null} icon={<BracesIcon size={14} strokeWidth={1.6} />} onClick={() => (text === null ? show() : close())} />
      </Tooltip>
      <Popover open={text !== null} anchor={at} side="left" align="start" offset={off} width={320} focusOnOpen aria-label="All its CSS" onClose={close}>
        {text !== null && (
          <div className="dzo-css">
            <TextArea aria-label={many ? "The CSS they have in common" : "All its CSS"} minRows={8} maxRows={22} spellCheck={false} placeholder="color: #111;" value={text} aria-invalid={!!wrong || undefined} onChange={(e) => (setText(e.target.value), setWrong(""))} onSubmitShortcut={put} />
            <div className="dzo-css__do">
              <span role="status" data-wrong={wrong ? "" : undefined}>{wrong || (many ? "What they have in common" : "")}</span>
              <Button size="sm" onClick={put}>
                Put on
              </Button>
            </div>
          </div>
        )}
      </Popover>
    </span>
  );
}
const OtherRow = memo(function OtherRow({ p, css, mixed }: { p: string; css: string; mixed: boolean }) {
  const desk = useDesk();
  const book = useBook();
  const read = useCallback((t: string) => (t.trim() ? (readStyle(p, t, book, knows) ? t.trim() : null) : ""), [p, book]);
  const save = useCallback((v: string) => desk.change(p, v ? readStyle(p, v, book, knows)! : { [p]: null }), [desk, p, book]);
  return (
    <div className="dzi-other">
      <span title={p}>{p}</span>
      <Entry label={p} text={mixed ? "" : css} mixed={mixed} read={read} save={save} wrong={WRONG} />
      <IconButton size="sm" title="" label={`Remove ${p}`} icon={<XIcon size={14} strokeWidth={1.6} />} onClick={() => desk.change(p, { [p]: null })} />
    </div>
  );
});
/** A name, then a value; or both at once, as they are copied from code. */
function NewRow({ done }: { done: () => void }) {
  const desk = useDesk();
  const book = useBook();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [bad, setBad] = useState(false);
  const second = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const put = (p: string, v: string) => {
    const patch = readStyle(p, v, book, knows);
    if (!patch) return setBad(true), desk.tell("That is not a style the browser knows");
    desk.change(p.trim().toLowerCase(), patch);
    done();
  };
  const both = (t: string) => {
    const [, p, v] = /^\s*([\w-]+)\s*:\s*([\s\S]*)$/.exec(t) ?? [];
    if (p === undefined) return setName(t);
    setName(p);
    setValue(v!);
    second.current?.focus();
  };
  return (
    <div
      ref={row}
      className="dzi-other"
      data-new=""
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation(), done();
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement) || e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (name.trim() && value.trim()) put(name, value);
        else second.current?.focus();
      }}
      onBlur={(e) => !row.current?.contains(e.relatedTarget as Node | null) && !name.trim() && !value.trim() && done()}
    >
      <TextField size="sm" autoFocus aria-label="Style name" placeholder="cursor" spellCheck={false} value={name} onChange={(e) => (setBad(false), both(e.target.value))} />
      <TextField ref={second} size="sm" aria-label="Style value" placeholder="pointer" spellCheck={false} aria-invalid={bad || undefined} value={value} onChange={(e) => (setBad(false), setValue(e.target.value))} />
      <IconButton size="sm" title="" label="Never mind" icon={<XIcon size={14} strokeWidth={1.6} />} onClick={done} />
    </div>
  );
}
