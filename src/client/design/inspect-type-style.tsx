/** Type styles in the right panel: put one on what is selected, make one of it, change one everywhere, or let go of it. */
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon, BookTypeIcon, CheckIcon, PencilIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignDoc } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { styleIn, useBook, useDesk, valOf, type Look } from "./inspect-desk.js";
import { Row } from "./inspect-fields.js";
import { patchFor, type Styles } from "./inspect-values.js";
import { StyleForm, StyleSample } from "./type-style-form.js";
import { addStyle, dropStyle, freshStyle, letGo, lookFrom, matchStyle, putOn, sayStyle, strays, STYLE_PROPS, styleNamed, styleOn, stylesIn, type TypeStyle } from "./type-styles.js";

/** The style of what is selected, when all of it has the same. */
export function useStyleOn(look: Look): { style: TypeStyle; strays: boolean } | null {
  const book = useBook();
  return useMemo(() => {
    const now: Styles = Object.fromEntries(STYLE_PROPS.map((p) => [p, valOf(look, p).css]));
    const style = styleOn(now, stylesIn(book.list));
    return style && { style, strays: strays(now, style) };
  }, [look, book]);
}

function StylesCard({ on, off }: { on: TypeStyle | null; off: boolean }) {
  const desk = useDesk();
  const book = useBook();
  const [edit, setEdit] = useState<{ name: string; fresh?: true } | null>(null);
  const ed = { current: desk.ed() };
  const styles = stylesIn(book.list);
  const own = styles.filter((s) => s.own);
  const theirs = styles.filter((s) => !s.own);
  const lookNow = () => {
    const n = desk.target().nodes[0]!;
    return lookFrom(styleIn(n, desk.ed().state), desk.css(n.id) ?? {}, desk.ed().doc.tokens, book);
  };
  const wear = (s: TypeStyle) => desk.change("Type style", putOn(s));
  /** The style as `change` makes it, on everything selected: one step. */
  const wearing = (label: string, name: string, change: (doc: DesignDoc) => DesignDoc) => {
    const { state } = desk.ed();
    const ids = desk.target().nodes.map((n) => n.id);
    desk.edit(label, (doc) => {
      const next = change(doc);
      const s = styleNamed(next.tokens, name);
      if (!s) return doc;
      return ids.reduce((d, id) => {
        const n = nodeIn(d, id);
        return n ? setStyle(d, [id], patchFor(state ? (n.states?.[state] ?? {}) : n.style, putOn(s)), state) : d;
      }, next);
    });
  };
  const make = () => {
    const name = freshStyle(desk.ed().doc.tokens);
    const look = lookNow();
    wearing("New type style", name, (d) => addStyle(d, name, look));
    setEdit({ name, fresh: true });
  };
  const match = (s: TypeStyle) => {
    const look = lookNow();
    wearing(`the style ${s.label}`, s.name, (d) => matchStyle(d, s.name, look));
  };
  const s = edit && styleNamed(book.list, edit.name);
  if (edit && s)
    return (
      <div className="dzt-styles">
        <div className="dzt-back">
          <Tooltip content="All styles">
            <IconButton size="sm" title="" label="All styles" icon={<ArrowLeftIcon size={15} strokeWidth={1.7} />} onClick={() => setEdit(null)} />
          </Tooltip>
          <Button size="sm" variant="ghost" onClick={() => (desk.edit(`deleting ${s.label}`, (d) => dropStyle(d, s.name)), setEdit(null))}>
            Delete
          </Button>
        </div>
        <StyleForm key={edit.fresh ? "fresh" : "old"} ed={ed} name={s.name} book={book} fresh={!!edit.fresh} renamed={(name) => setEdit((was) => was && { ...was, name })} />
      </div>
    );
  const list = (name: string, all: readonly TypeStyle[]) =>
    all.length > 0 && (
      <div role="group" aria-label={name}>
        <div className="dzi-fonts__head">{name}</div>
        {all.map((s) => (
          <div key={s.name} className="dzt-style">
            <button type="button" aria-pressed={on?.name === s.name} aria-label={s.label} title={s.file} onClick={() => wear(s)}>
              <StyleSample style={s} book={book} text={s.label} />
              <span className="dz-aside">{sayStyle(s, book)}</span>
              {on?.name === s.name && <CheckIcon size={14} strokeWidth={1.8} aria-hidden />}
            </button>
            {s.own && (
              <Tooltip content="Change it everywhere">
                <IconButton size="sm" title="" label={`Change ${s.label}`} icon={<PencilIcon size={14} strokeWidth={1.6} />} onClick={() => setEdit({ name: s.name })} />
              </Tooltip>
            )}
          </div>
        ))}
      </div>
    );
  return (
    <div className="dzt-styles">
      {styles.length > 0 && (
        <div className="dzt-list">
          {list("In this design", own)}
          {list("Project", theirs)}
        </div>
      )}
      <div className="dzt-acts">
        {on && off && on.own && (
          <Button size="sm" variant="secondary" onClick={() => match(on)}>
            Make {on.label} like this
          </Button>
        )}
        {on && (
          <Button size="sm" variant="secondary" onClick={() => desk.change("Type style", (_, now) => letGo(now, on))}>
            Let go of {on.label}
          </Button>
        )}
        <Button size="sm" variant={styles.length ? "ghost" : "secondary"} onClick={make}>
          New style from this
        </Button>
      </div>
    </div>
  );
}

/** The card, off whatever opens it. */
function StylesPopover({ open, close, anchor, on, off }: { open: boolean; close: () => void; anchor: React.RefObject<HTMLElement | null>; on: TypeStyle | null; off: boolean }) {
  const at = anchor.current?.getBoundingClientRect().left ?? 0;
  const panel = anchor.current?.closest(".dz-ins")?.getBoundingClientRect().left ?? at;
  return (
    <Popover open={open} anchor={anchor} side="left" align="start" offset={Math.max(14, at - panel + 10)} width={264} focusOnOpen aria-label="Type styles" onClose={close}>
      {open && <StylesCard on={on} off={off} />}
    </Popover>
  );
}
/** Beside the section's name. */
export const StylesButton = memo(function StylesButton({ look }: { look: Look }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  const on = useStyleOn(look);
  const close = useCallback(() => setOpen(false), []);
  return (
    <span ref={at}>
      <Tooltip content="Type styles">
        <IconButton size="sm" title="" label="Type styles" aria-haspopup="dialog" aria-expanded={open} icon={<BookTypeIcon size={16} strokeWidth={1.6} />} onClick={() => setOpen(!open)} />
      </Tooltip>
      <StylesPopover open={open} close={close} anchor={at} on={on?.style ?? null} off={!!on?.strays} />
    </span>
  );
});
/** The style it has, when it has one: pressed, the style itself is changed or another put on. */
export function StyleRow({ look }: { look: Look }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLDivElement>(null);
  const on = useStyleOn(look);
  const close = useCallback(() => setOpen(false), []);
  if (!on) return null;
  return (
    <Row label="Style">
      <div ref={at}>
        <button type="button" className="dzi-open" aria-haspopup="dialog" aria-expanded={open} aria-label={`Type style, ${on.style.label}${on.strays ? ", changed here" : ""}`} onClick={() => setOpen(!open)}>
          <span className="dzt-name">{on.style.label}</span>
          {on.strays && <span className="dz-aside">Changed here</span>}
        </button>
      </div>
      <StylesPopover open={open} close={close} anchor={at} on={on.style} off={on.strays} />
    </Row>
  );
}
