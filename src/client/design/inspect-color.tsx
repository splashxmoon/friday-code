/**
 * A colour as a field: a swatch, the token's name with its hex beside it, and its card beside the panel (inspect-colour-card.tsx). It
 * can also be typed ("coral", "#F06A3C", "rgb(…)", "none"), and a token that is named stays one in the design, not only its hex.
 */
import { memo, useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { ColourCard } from "./inspect-colour-card.js";
import { useBook, useDesk, type Val } from "./inspect-desk.js";
import { Entry, Row, type Plan } from "./inspect-fields.js";
import type { Sees } from "./inspect-ground.js";
import { readColor, readColorEntry, showColor, toHex } from "./inspect-values.js";
import "./inspect-paint.css";

export const Swatch = ({ paint }: { paint: string | null }) => <span className="dz-swatch" data-none={paint ? undefined : ""} style={paint ? ({ "--dz-paint": paint } as CSSProperties) : undefined} />;

interface ColorProps {
  label: string;
  val: Val;
  save: (v: string, merge?: string) => void;
  /** The text's own colour, for a colour that is the same as it. */
  ink?: string;
  /** What stands at the field's end in place of the hex, and opens more rows: a text's weight and size. */
  end?: ReactNode;
  /** What it is the colour of, for its card to say whether it can be read. Without it nothing is said. */
  sees?: Sees;
}
export const ColorField = memo(function ColorField({ label, val, save, ink, end, sees }: ColorProps) {
  const book = useBook();
  const [open, setOpen] = useState(false);
  /** Opened from the keyboard, the card takes the focus; by a press on the field, the words in it keep it. */
  const [into, setInto] = useState(true);
  const field = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => {
    const said = showColor(val.css, book);
    const own = ink && /^currentcolor$/i.test(val.css) && readColor(ink, book);
    return own ? { ...said, paint: toHex(own) } : said;
  }, [val.css, ink, book]);
  const read = useCallback((t: string) => readColorEntry(t, book), [book]);
  /** How far left of the field the card stands: clear of the row's own label and the panel, on the board's side of both. */
  const [off, setOff] = useState(14);
  const show = useCallback((byKey: boolean, on = true) => {
    const at = (el?: Element | null) => el?.getBoundingClientRect().left ?? 0;
    // In a card already, clear of that one.
    const panel = field.current?.closest(".ui-popc") ?? field.current?.closest(".dz-ins");
    if (panel) setOff(Math.max(14, at(field.current) - at(panel) + 10));
    setInto(byKey);
    setOpen(on);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  // In a card, a press on the field only types in it: the picker comes from its swatch and takes the focus, so Escape shuts that first.
  const press = useCallback(() => field.current?.closest(".ui-popc") || show(false), [show]);
  return (
    <div className="dz-field dz-color" ref={field}>
      <Entry
        label={label}
        text={val.mixed ? "" : shown.text}
        quiet={!val.set}
        mixed={val.mixed}
        wrong="That is not a colour, so it was put back"
        prefix={
          <span className="dz-chip">
            <IconButton size="sm" title="" label={`Pick ${label.toLowerCase()}`} aria-haspopup="dialog" aria-expanded={open} icon={<Swatch paint={val.mixed ? null : shown.paint} />} onClick={() => show(true, !open)} />
          </span>
        }
        suffix={end ?? (!val.mixed && shown.aside ? <span className="dz-aside">{shown.aside}</span> : undefined)}
        read={read}
        save={save}
        onPress={press}
      />
      <Popover open={open} anchor={field} side="left" align="start" offset={off} width={264} focusOnOpen={into} aria-label={label} onClose={close}>
        {open && <ColourCard css={val.mixed ? "" : val.css} set={val.set && !val.mixed} sees={sees} save={save} />}
      </Popover>
    </div>
  );
});

const SEES: Record<string, Sees> = { color: "words", "background-color": "back", fill: "line", stroke: "line", "border-top-color": "line", "outline-color": "line" };
/** A row with a colour of what is selected. `props`: the same list each time. */
export const ColorRow = memo(function ColorRow({ label, name = label, props, val, ink, end, plan }: { label: string; name?: string; props: readonly string[]; val: Val; ink?: string; end?: ReactNode; plan?: Plan }) {
  const desk = useDesk();
  const save = useCallback((v: string, merge?: string) => desk.change(name, plan ? (_, now) => plan(v || null, now) : Object.fromEntries(props.map((p) => [p, v || null])), { merge: merge && `${props[0]}-${merge}` }), [desk, name, props, plan]);
  return (
    <Row label={label}>
      <ColorField label={name} val={val} save={save} ink={ink} end={end} sees={SEES[props[0]!]} />
    </Row>
  );
});
