/**
 * The right panel's rows and fields, each around one of the kit's controls: a label column and a control beside it. A field shows
 * what is really there (as set in the ink, as it only came out in a quieter one), takes a number, a unit, a sum or a token's name,
 * puts back what it can't read, and changes by dragging its label, with the arrow keys, or from its menu.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { SegmentedControl } from "@/components/affect/segmented-control";
import { Select, type SelectOption } from "@/components/affect/select";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import type { TokenKind } from "../../design-model.js";
import { offer, useFinding } from "./find.js";
import { eachLength, eachNumber } from "./inspect-each.js";
import { inUnit, numberOf, stepped, useBook, useDesk, useScrub, type Val } from "./inspect-desk.js";
import { inStyle } from "./type-styles.js";
import { num, readEntry, readNumber, readVar, showLen, stepOf, tokenLabel, type Patch, type Styles, type TokenBook } from "./inspect-values.js";

// ── Sections and rows ──

/** Sections folded away by name, kept in this browser: someone who never touches Motion closes it once. */
const FOLD_KEY = "friday:design-folded";
function foldedNow(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function keepFolded(title: string, folded: boolean): void {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify([...foldedNow().filter((t) => t !== title), ...(folded ? [title] : [])]));
  } catch {
    /* it folds, and is open again next time */
  }
}
/** A part of the panel under its name. The name folds it. `add` opens it too: what is added has to be seen. */
export function Section({ title, add, children }: { title: string; add?: ReactNode; children?: ReactNode }) {
  const id = useId();
  const [folded, setFolded] = useState(() => foldedNow().includes(title));
  const fold = (to: boolean) => (setFolded(to), keepFolded(title, to));
  const has = !!children;
  // Folded away its rows aren't drawn, but for as long as someone looks for one of them.
  const finding = useFinding();
  return (
    <section className="dz-sec" aria-labelledby={id} data-folded={(has && folded) || undefined}>
      <div className="dz-sec-head">
        <h3 id={id}>
          {has ? (
            <button type="button" className="dz-fold" aria-expanded={!folded} onClick={() => fold(!folded)}>
              {title}
              <ChevronDownIcon className="dz-fold__mark" size={12} strokeWidth={1.8} aria-hidden />
            </button>
          ) : (
            title
          )}
        </h3>
        {add && <span onClickCapture={() => folded && fold(false)}>{add}</span>}
      </div>
      {has && (!folded || finding) && (
        <div className="dz-rows" hidden={folded}>
          {children}
        </div>
      )}
    </section>
  );
}
/** `scrub`: the label is the handle that changes the number beside it. */
export function Row({ label, scrub, wide, children }: { label?: string; scrub?: ReturnType<typeof useScrub>; wide?: boolean; children: ReactNode }) {
  return (
    <div className="dz-row" data-wide={wide || undefined}>
      {!wide && (
        <span className="dz-lab" {...scrub}>
          {label}
        </span>
      )}
      <div className="dz-ctl">{children}</div>
    </div>
  );
}
export const Pair = ({ children }: { children: ReactNode }) => <div className="dz-pair">{children}</div>;

/** A function that is the same one each time and does what the latest one does. */
export function useLatest<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const now = useRef(fn);
  now.current = fn;
  return useCallback((...a: A) => now.current(...a), []);
}
/** The plus beside a section's name: what the section can also hold, ticked when it does. Unticking one takes it away. */
/** `asked`: what calls back when it is to open by itself, from a key. The same function each time. */
export const AddMenu = memo(function AddMenu({ label, items, asked }: { label: string; items: () => DropdownMenuItem[]; asked?: (open: () => void) => () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => asked?.(() => (box.current?.scrollIntoView({ block: "center" }), setOpen(true))), [asked]);
  const now = useRef(items);
  now.current = items;
  useEffect(() => offer(box.current!, { items: () => now.current(), open: () => setOpen(true) }), []);
  return (
    <span ref={box}>
      <DropdownMenu
        className="dz-add"
        align="end"
        width={212}
        aria-label={label}
        open={open}
        onOpenChange={setOpen}
        items={open ? items() : []}
        trigger={({ triggerProps }) => (
          <Tooltip content={label} disabled={open}>
            <IconButton size="sm" title="" label={label} icon={<PlusIcon size={16} strokeWidth={1.6} />} {...triggerProps} />
          </Tooltip>
        )}
      />
    </span>
  );
});

/** A name for a control that is only a picture, on a segment of the kit's Segmented Control. */
export const Glyph = ({ name, children }: { name: string; children: ReactNode }) => (
  <Tooltip content={name}>
    <span className="dz-glyph">{children}</span>
  </Tooltip>
);

// ── Typing into a field ──

interface EntryProps {
  id?: string;
  label: string;
  /** What it shows while nobody types in it. */
  text: string;
  quiet?: boolean;
  mixed?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  /** What was typed as a value; null when it isn't one. */
  read: (typed: string) => string | null;
  /** "" when it was emptied. */
  save: (value: string) => void;
  /** Arrow keys: what is typed now (or null) moved by so many steps. Answers what to show. */
  nudge?: (by: number, typed: string | null) => void;
  /** The field itself was pressed, for one that opens something. */
  onPress?: () => void;
  /** Said when what was typed is put back. */
  wrong?: string;
  placeholder?: string;
  /** A sum on what is there ("+10", "*2"), done by itself for each; false when what was typed isn't one. */
  each?: (typed: string) => boolean;
}
/** The kit's Text Field, holding what is typed until Enter or until it is left. */
export const Entry = memo(function Entry({ id, label, text, quiet, mixed, prefix, suffix, read, save, nudge, onPress, wrong = "That is not a value it can have, so it was put back", placeholder, each }: EntryProps) {
  const desk = useDesk();
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  /** What it was opened on: a draft never lands on something picked meanwhile. */
  const on = useRef("");
  const fresh = useRef(false);
  useEffect(() => {
    if (!bad) return;
    const t = window.setTimeout(() => setBad(false), 900);
    return () => window.clearTimeout(t);
  }, [bad]);
  const key = () => desk.target().nodes.map((n) => n.id).join() + (desk.target().frame?.id ?? "");
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft.trim() === text || (mixed && !draft.trim()) || on.current !== key() || each?.(draft)) return;
    const value = read(draft);
    if (value === null) {
      setBad(true);
      desk.tell(wrong);
    } else save(value);
  };
  return (
    <TextField
      ref={input}
      id={id}
      size="sm"
      className={quiet || mixed ? "dz-in dz-quiet" : "dz-in"}
      aria-label={label}
      value={draft ?? text}
      placeholder={mixed ? "Mixed" : placeholder}
      prefix={prefix}
      suffix={suffix}
      error={bad || undefined}
      dir="ltr"
      data-saved={text}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      // The kit keeps 6em for the value beside a prefix; two of these stand side by side in 170px.
      style={{ minWidth: 0, flex: "1 1 0" }}
      onChange={(e) => (setBad(false), setDraft(e.target.value))}
      onFocus={() => (on.current = key())}
      onBlur={commit}
      onPointerDown={() => (fresh.current = document.activeElement !== input.current)}
      onClick={(e) => {
        // A first click picks all of it, ready to be typed over; dragging over part of it still picks that part.
        const el = e.currentTarget;
        if (fresh.current && el.selectionStart === el.selectionEnd) el.select();
        fresh.current = false;
        onPress?.();
      }}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          const el = e.currentTarget;
          requestAnimationFrame(() => document.activeElement === el && el.select());
        } else if (e.key === "Escape") {
          if (draft === null) return;
          e.preventDefault();
          e.stopPropagation();
          setDraft(null);
          setBad(false);
        } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && nudge && !e.altKey && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          setDraft(null);
          nudge((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1), draft === null || !draft.trim() ? null : read(draft));
        }
      }}
    />
  );
});

const stay = (e: SyntheticEvent) => e.stopPropagation();
/** The menu at a field's end. With `text` (a token's name) that is what opens it; otherwise an arrow that shows as the field is used. */
export const FieldMenu = memo(function FieldMenu({ label, text, items }: { label: string; text?: string; items: () => DropdownMenuItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    // The menu is drawn elsewhere on the page but its presses still come up through here, to a field that would take the focus and
    // shut it before the press was a click.
    <span className={text ? "dz-named" : "dz-more"} data-open={open || undefined} onPointerDown={stay} onMouseDown={stay}>
      <DropdownMenu
        align="end"
        width={196}
        open={open}
        onOpenChange={setOpen}
        aria-label={label}
        items={open ? items() : []}
        trigger={({ triggerProps }) =>
          text ? (
            <Button variant="ghost" size="sm" aria-label={`${label}, ${text}`} {...triggerProps}>
              {text}
            </Button>
          ) : (
            <IconButton size="sm" title="" label={label} icon={<ChevronDownIcon size={14} strokeWidth={1.75} />} {...triggerProps} />
          )
        }
      />
    </span>
  );
});

/** The project's tokens of these kinds, as rows of a field's menu. */
export function tokenItems(book: TokenBook, kinds: readonly TokenKind[], now: string, pick: (value: string) => void, fits?: (value: string) => boolean): DropdownMenuItem[] {
  const held = readVar(now)?.name;
  return book.list
    // A part of a type style goes with that style, which is put on as a whole.
    .filter((t) => kinds.includes(t.kind) && (!fits || fits(t.value)) && !inStyle(book.list, t.name))
    .slice(0, 80)
    .map((t, i) => ({ label: [showLen(t.value, book).slice(0, 18), tokenLabel(t.name)].filter(Boolean).join(" · "), checked: t.name === held, divider: i === 0, onSelect: () => pick(`var(${t.name})`) }));
}

/** What a value sets when it is more than the property itself. Made once, outside a component, so a row holds still. */
export type Plan = (v: string | null, now: Styles) => Patch;
interface LengthProps {
  /** Said while it is empty. */
  placeholder?: string;
  /** Named for a screen reader, and in the history: "Gap". */
  label: string;
  props: readonly string[];
  val: Val;
  prefix?: ReactNode;
  unit?: string;
  min?: number;
  max?: number;
  words?: readonly string[];
  percent?: boolean;
  kinds?: readonly TokenKind[];
  plan?: Plan;
  /** More for its menu. Without it, and with no tokens to offer, there is no menu. */
  more?: readonly DropdownMenuItem[];
  /** Wide enough to say the token's name beside its value. */
  full?: boolean;
  /** In a popover: the kit's menus are drawn outside one, and pressing them would close it. */
  plain?: boolean;
  id?: string;
  /** What is done with a value when it is more than a change to these elements' own styles; null when it was emptied. */
  put?: (v: string | null, merge?: string) => void;
  /** Read before anything else is tried: "8 16" for four sides. null: it is nothing of that kind. */
  take?: (typed: string, book: TokenBook) => string | null;
  /** What each of several holds, where its property says more than this one length: its half of "8px 4px". */
  own?: (now: Styles) => string;
  /** A sum typed over several, for one whose own number is kept in more than its styles. false: it is read as any other. */
  each?: (typed: string) => boolean;
}
/** What a length field does with a value: used by the field, and by a row whose label is its handle. */
function useLength({ label, props, val, unit = "px", min, max, plan, put }: Pick<LengthProps, "label" | "props" | "val" | "unit" | "min" | "max" | "plan" | "put">) {
  const desk = useDesk();
  const book = useBook();
  const now = useRef({ label, props, val, unit, min, max, plan, put, book });
  now.current = { label, props, val, unit, min, max, plan, put, book };
  return useMemo(() => {
    const save = (v: string, merge?: string) => {
      const { label, props, plan, put } = now.current;
      if (put) return put(v || null, merge);
      desk.change(label, plan ? (_, s) => plan(v || null, s) : Object.fromEntries(props.map((p) => [p, v || null])), { merge });
    };
    const start = () => {
      const { val, props, unit, book } = now.current;
      const first = desk.target().nodes[0];
      const measured = first && desk.css(first.id)?.[props[0]!];
      return numberOf(val.mixed ? (first?.style[props[0]!] ?? "") : val.css, book, unit, measured);
    };
    return {
      save,
      start,
      nudge: (by: number, typed: string | null) => {
        const { min, max, book, unit } = now.current;
        save(writeStep(typed ? numberOf(typed, book, unit) : start(), by, min, max), `key-${now.current.props[0]}`);
      },
    };
  }, [desk]);
}
export const writeStep = (from: ReturnType<typeof numberOf>, by: number, min?: number, max?: number) => {
  const l = stepped(from, by, min, max);
  return inUnit(l.n, l.unit);
};
/** The handle for a length: spread on its label or on the mark inside the field. */
function useLengthScrub(p: Pick<LengthProps, "label" | "props" | "val" | "unit" | "min" | "max" | "plan" | "put">, tap?: () => void) {
  const f = useLength(p);
  const unit = useRef("px");
  return useScrub({
    from: () => {
      const l = f.start();
      unit.current = l.unit;
      return l.n;
    },
    step: stepOf(numberOf(p.val.css, useBook(), p.unit ?? "px").unit),
    min: p.min,
    max: p.max,
    to: (n) => f.save(inUnit(n, unit.current)),
    tap,
  });
}

export const LengthField = memo(function LengthField(p: LengthProps) {
  const { label, props, val, prefix, unit = "px", min, max, words, percent, kinds, plan, put, more, full, plain, id: given, take, own: ownOf, each: eachOwn } = p;
  const desk = useDesk();
  const book = useBook();
  const own = useId();
  const id = given ?? own;
  const f = useLength(p);
  const scrub = useLengthScrub(p, () => document.getElementById(id)?.focus());
  const read = useCallback((t: string) => take?.(t, book) ?? readEntry(t, book, { unit, min, max, words, percent, kinds }), [book, unit, min, max, words, percent, kinds, take]);
  const token = val.mixed ? null : readVar(val.css);
  const css = val.css;
  const items = useCallback(() => [...(more ?? []), ...(kinds ? tokenItems(book, kinds, css, (v) => f.save(v)) : [])].map((x, i) => (i === 0 ? { ...x, divider: false } : x)), [more, kinds, book, css, f]);
  // What is saved another way, and is the same for all of them, goes on from the number that shows.
  const each = useLatest((t: string) => eachOwn?.(t) || eachLength(desk, book, { label, props, unit, min, max, plan, own: ownOf, ...(put && !val.mixed ? { from: f.start, save: f.save } : {}) }, t));
  const menu = !plain && (!!more?.length || (!!kinds && book.list.some((t) => kinds.includes(t.kind))));
  const name = token && full ? tokenLabel(token.name) : undefined;
  return (
    <div className="dz-field" data-token={token ? "" : undefined}>
      <Entry
        id={id}
        label={token ? `${label}, ${tokenLabel(token.name)}` : label}
        text={val.mixed ? "" : showLen(val.css, book, val.set ? 3 : 1)}
        quiet={!val.set}
        mixed={val.mixed}
        placeholder={p.placeholder}
        prefix={
          prefix && (
            <span className="dz-mark" {...scrub}>
              {prefix}
            </span>
          )
        }
        suffix={menu ? <FieldMenu label={`${label} choices`} text={name} items={items} /> : name ? <span className="dz-aside">{name}</span> : undefined}
        read={read}
        save={f.save}
        nudge={f.nudge}
        each={each}
      />
    </div>
  );
});

/** A row with one length field, changed by dragging its label. */
export const LengthRow = memo(function LengthRow({ name, end, ...p }: LengthProps & { name?: string; end?: ReactNode }) {
  const id = useId();
  const scrub = useLengthScrub(p, () => document.getElementById(id)?.focus());
  return (
    <Row label={name ?? p.label} scrub={scrub}>
      {end ? (
        <div className="dz-choice">
          <LengthField {...p} id={id} />
          {end}
        </div>
      ) : (
        <LengthField {...p} id={id} />
      )}
    </Row>
  );
});

// ── Choices ──

export interface Choice {
  value: string;
  label: string;
  icon?: ReactNode;
}
/** Two to five choices in a row, as pictures or short words. A value none of them is shows none picked. */
export const ChoiceRow = memo(function ChoiceRow({ label, name = label, value, quiet, choices, pick, end }: { label: string; name?: string; value: string; quiet?: boolean; choices: readonly Choice[]; pick: (value: string) => void; end?: ReactNode }) {
  const options = useMemo(() => choices.map((c) => ({ value: c.value, ariaLabel: c.label, label: c.icon ? <Glyph name={c.label}>{c.icon}</Glyph> : c.label })), [choices]);
  return (
    <Row label={label}>
      <div className="dz-choice" data-quiet={quiet || undefined}>
        <SegmentedControl variant="tray" fullWidth aria-label={name} value={value} options={options} onChange={pick} />
        {end}
      </div>
    </Row>
  );
});
/** One of a list, in the kit's Select. What it holds now is always in the list, even when it is none of ours. */
export const Pick = memo(function Pick({ label, value, mixed, options, pick, placeholder }: { label: string; value: string; mixed?: boolean; options: readonly SelectOption[]; pick: (value: string) => void; placeholder?: string }) {
  const all = useMemo<SelectOption[]>(() => (mixed || !value || options.some((o) => o.value === value) ? [...options] : [{ value, label: value[0]!.toUpperCase() + value.slice(1) }, ...options]), [options, value, mixed]);
  return <Select size="sm" aria-label={label} options={all} value={mixed ? null : value} placeholder={mixed ? "Mixed" : (placeholder ?? "Choose")} onChange={pick} />;
});
export const PickRow = memo(function PickRow({ row, ...p }: { row?: string } & Parameters<typeof Pick>[0]) {
  return (
    <Row label={row ?? p.label}>
      <Pick {...p} />
    </Row>
  );
});

interface NumProps {
  label: string;
  value: number;
  /** Nobody set it: it only came out so. */
  quiet?: boolean;
  mixed?: boolean;
  unit?: string;
  prefix?: ReactNode;
  min?: number;
  max?: number;
  step?: number;
  /** null: it was emptied. */
  save: (n: number | null, merge?: string) => void;
  id?: string;
  more?: readonly DropdownMenuItem[];
  /** Shown in place of the number, for one there is no number for: "Auto". */
  said?: string;
  /** A sum on what is there, for a number that isn't a style: each of several is changed from its own. Styles need none. */
  each?: (by: (n: number) => number) => void;
}
/** A plain number with limits: typed, as a sum too, stepped with the arrow keys, or dragged by its mark. */
export const NumField = memo(function NumField({ label, value, quiet, mixed, unit = "", prefix, min = 0, max = 100, step = 1, save, id, more, said, each: eachOwn }: NumProps) {
  const own = useId();
  const at = id ?? own;
  const scrub = useScrub({ from: () => value, step, min, max, to: (n) => save(n), tap: () => document.getElementById(at)?.focus() });
  const read = useCallback((t: string) => ((n) => (n === null ? null : String(n)))(readNumber(t, unit, min, max)), [unit, min, max]);
  const put = useLatest((v: string) => save(v === "" ? null : Number(v)));
  // What a held key has got to, before what it changed has come back round.
  const nudge = useLatest((by: number, typed: string | null) => save(Math.min(max, Math.max(min, Math.round(((typed ? Number(typed) : value) + by * step) * 1000) / 1000)), `num-${label}`));
  const items = useCallback(() => [...(more ?? [])], [more]);
  const desk = useDesk();
  const each = useLatest((t: string) => eachNumber(desk, save, { value, mixed, unit, min, max, each: eachOwn }, t));
  return (
    <div className="dz-field">
      <Entry
        id={at}
        label={label}
        text={mixed ? "" : (said ?? num(value, 2))}
        quiet={quiet}
        mixed={mixed}
        prefix={
          prefix && (
            <span className="dz-mark" {...scrub}>
              {prefix}
            </span>
          )
        }
        suffix={
          more?.length ? (
            <>
              {unit && <span className="dz-aside dzi-unit">{unit}</span>}
              <FieldMenu label={`${label} choices`} items={items} />
            </>
          ) : unit ? (
            <span className="dz-aside dzi-unit">{unit}</span>
          ) : undefined
        }
        read={read}
        save={put}
        nudge={nudge}
        each={each}
      />
    </div>
  );
});
/** A row with one plain number, also changed by dragging its label. `name`: what it is called where the label alone says too little. */
export const NumberRow = memo(function NumberRow({ label, name = label, end, ...p }: Omit<NumProps, "label" | "id"> & { label: string; name?: string; end?: ReactNode }) {
  const id = useId();
  const scrub = useScrub({ from: () => p.value, step: p.step ?? 1, min: p.min ?? 0, max: p.max ?? 100, to: (n) => p.save(n), tap: () => document.getElementById(id)?.focus() });
  return (
    <Row label={label} scrub={scrub}>
      {end ? (
        <Pair>
          <NumField {...p} label={name} id={id} />
          {end}
        </Pair>
      ) : (
        <NumField {...p} label={name} id={id} />
      )}
    </Row>
  );
});
