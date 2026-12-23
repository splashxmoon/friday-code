/** Fields only Type has: a line height and a space between letters in the units people say them in, a font's real weights, and an axis as a slider. */
import { memo, useCallback, useId, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { Select, type SelectOption } from "@/components/affect/select";
import { Switch } from "@/components/affect/switch";
import type { TokenKind } from "../../design-model.js";
import { useBook, useDesk, useScrub, type Val } from "./inspect-desk.js";
import { Entry, FieldMenu, NumField, Row, tokenItems, useLatest } from "./inspect-fields.js";
import { facesOf, readTags } from "./inspect-fonts.js";
import { isSlanted, offAxis, sizeOf, tokenName, weightIn, type Way } from "./inspect-type-values.js";
import { num, resolveVars, tokenLabel } from "./inspect-values.js";
import { inStyle } from "./type-styles.js";

interface AmountProps {
  label: string;
  prop: string;
  way: Way;
  val: Val;
  /** The letters' own size, as the design has it. */
  size: string;
  prefix?: ReactNode;
  /** For its menu: what is reached for most, and the units it can be in. */
  usual: readonly { label: string; css: string }[];
  units: readonly { label: string; unit: string }[];
  kinds: readonly TokenKind[];
  id?: string;
}
/** What such a field does, for the field and for a label that is its handle. */
function useAmount(p: AmountProps) {
  const desk = useDesk();
  const book = useBook();
  const now = useRef({ ...p, book });
  now.current = { ...p, book };
  return useMemo(() => {
    const first = () => desk.target().nodes[0];
    const px = () => sizeOf(now.current.size, first() && desk.css(first()!.id)?.["font-size"], now.current.book);
    const css = () => (now.current.val.mixed ? (first()?.style[now.current.prop] ?? "") : now.current.val.css);
    const at = () => now.current.way.at(css(), px(), now.current.val.set, now.current.book);
    const save = (v: string, merge?: string) => desk.change(now.current.label, { [now.current.prop]: v || null }, { merge });
    return {
      px,
      css,
      at,
      save,
      read: (t: string) => now.current.way.read(t, css(), px(), now.current.val.set, now.current.book),
      nudge: (by: number, typed: string | null) => {
        const { way, book } = now.current;
        const from = typed ? way.at(typed, px(), true, book) : at();
        save(way.write({ n: from.n + by * way.step(from.unit), unit: from.unit }), `key-${now.current.prop}`);
      },
    };
  }, [desk]);
}
function useAmountScrub(p: AmountProps, f: ReturnType<typeof useAmount>, id: string) {
  const unit = useRef("");
  const book = useBook();
  return useScrub({
    from: () => ((a) => ((unit.current = a.unit), a.n))(f.at()),

    step: p.way.step(p.way.at(p.val.css, 16, p.val.set, book).unit),
    to: (n) => f.save(p.way.write({ n, unit: unit.current })),
    tap: () => document.getElementById(id)?.focus(),
  });
}
export const AmountField = memo(function AmountField(p: AmountProps) {
  const { label, val, way, prefix, usual, units, kinds, id: given } = p;
  const book = useBook();
  const own = useId();
  const id = given ?? own;
  const f = useAmount(p);
  const scrub = useAmountScrub(p, f, id);
  const token = val.mixed ? null : tokenName(val.css);
  const items = useCallback((): DropdownMenuItem[] => {
    const [css, px] = [f.css(), f.px()];
    const unit = way.at(css, px, val.set, book).unit;
    const said = way.show(css, px, val.set, book);
    return [
      ...usual.map((u): DropdownMenuItem => ({ label: u.label, checked: !val.mixed && said === way.show(u.css, px, true, book), onSelect: () => f.save(u.css) })),
      ...units.map((u, i): DropdownMenuItem => ({ label: u.label, divider: i === 0, checked: !val.mixed && said !== "Auto" && unit === u.unit, onSelect: () => f.save(way.as(css, px, val.set, u.unit, book)) })),
      ...tokenItems(book, kinds, css, (v) => f.save(v)),
    ];
  }, [f, way, val.set, val.mixed, book, usual, units, kinds]);
  return (
    <div className="dz-field" data-token={token ? "" : undefined}>
      <Entry
        id={id}
        label={token ? `${label}, ${tokenLabel(token)}` : label}
        text={val.mixed ? "" : way.show(val.css, f.px(), val.set, book)}
        quiet={!val.set}
        mixed={val.mixed}
        prefix={
          prefix && (
            <span className="dz-mark" {...scrub}>
              {prefix}
            </span>
          )
        }
        suffix={<FieldMenu label={`${label} choices`} items={items} />}
        read={f.read}
        save={f.save}
        nudge={f.nudge}
      />
    </div>
  );
});
export const AmountRow = memo(function AmountRow({ name, ...p }: AmountProps & { name: string }) {
  const id = useId();
  const scrub = useAmountScrub(p, useAmount(p), id);
  return (
    <Row label={name} scrub={scrub}>
      <AmountField {...p} id={id} />
    </Row>
  );
});

// ── Weight ──

/** The weights a font really has, by the names it gives them, its italics after them, and the design's own tokens for weight. */
export const FaceRow = memo(function FaceRow({ family, weight, slant, axes }: { family: string; weight: Val; slant: Val; axes: Val }) {
  const desk = useDesk();
  const book = useBook();
  // A part of its type style is shown as the cut it is, not by the name of that part.
  const token = ((t) => (t && !inStyle(book.list, t) ? t : null))(tokenName(weight.css));
  const italic = isSlanted(resolveVars(slant.css, book) ?? "");
  const n = weightIn(weight.css, book);
  const value = token ? weight.css : n === null ? "" : `${n}${italic ? "i" : ""}`;
  // Set by the font's own axis, which wins over any weight said here.
  const own = readTags(resolveVars(axes.css, book) ?? "").has("wght");
  const options = useMemo<SelectOption[]>(() => {
    const faces = facesOf(family || "Inter").map((f): SelectOption => ({ value: `${f.weight}${f.italic ? "i" : ""}`, label: f.label, ...(f.as ? { description: f.as } : {}) }));
    const tokens = book.list.filter((t) => t.kind === "weight" && !inStyle(book.list, t.name)).map((t): SelectOption => ({ value: `var(${t.name})`, label: `${tokenLabel(t.name)} · ${resolveVars(t.value, book) ?? t.value}` }));
    const all = [...faces, ...tokens];
    // What it has now is always there to be seen, also when the font has no such cut.
    if (value && !all.some((o) => o.value === value)) all.unshift({ value, label: token ? tokenLabel(token) : `${num(n!, 0)}${italic ? " italic" : ""}` });
    return all;
  }, [family, book, value, token, n, italic]);
  const pick = useLatest((v: string) => {
    const free = (now: Readonly<Record<string, string>>) => offAxis(now["font-variation-settings"], !!desk.ed().state);
    if (v.startsWith("var(")) return desk.change("Weight", (_, now) => ({ "font-weight": v, ...free(now) }));
    const to = v.endsWith("i");
    desk.change("Weight", (_, now) => ({ "font-weight": v.replace("i", ""), ...(to !== italic || slant.mixed ? { "font-style": to ? "italic" : "normal" } : {}), ...free(now) }));
  });
  const mixed = weight.mixed || slant.mixed;
  return (
    <Row label="Weight">
      <div className="dzt-weight" data-quiet={(!weight.set && !mixed) || undefined}>
        <Select size="sm" aria-label="Weight" options={options} value={mixed || own ? null : value} placeholder={mixed ? "Mixed" : own ? "By its axes" : "Choose"} onChange={pick} />
      </div>
    </Row>
  );
});

// ── In the card ──

/** An axis of the font: dragged, stepped with the arrow keys, or typed. A drag is one step to undo. */
export const AxisRow = memo(function AxisRow({ label, value, quiet, mixed, min, max, save }: { label: string; value: number; quiet: boolean; mixed: boolean; min: number; max: number; save: (n: number | null, merge?: string) => void }) {
  const desk = useDesk();
  const step = max - min <= 2 ? 0.01 : max - min <= 20 ? 0.1 : 1;
  const held = useRef<ReturnType<typeof desk.grab> | null>(null);
  const loose = () => {
    held.current?.end();
    held.current = null;
  };
  return (
    <div className="dzt-axis" data-quiet={quiet || undefined}>
      <span className="dz-lab" title={label}>{label}</span>
      <input
        type="range"
        className="dzt-slide"
        aria-label={`${label} slider`}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--dzt-at": `${((value - min) / (max - min || 1)) * 100}%` } as CSSProperties}
        onPointerDown={() => (held.current ??= desk.grab())}
        onPointerUp={loose}
        onPointerCancel={loose}
        onLostPointerCapture={loose}
        onBlur={loose}
        onChange={(e) => save(Number(e.target.value), `axis-${label}`)}
        onKeyDown={(e) => {
          // Nothing is typed in it, so undo is the design's here too; the page leaves the keys of any input to it.
          if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey) || e.altKey) return;
          e.preventDefault();
          loose();
          if (e.shiftKey) desk.ed().redo();
          else desk.ed().undo();
        }}
      />
      <NumField label={label} value={value} quiet={quiet} mixed={mixed} min={min} max={max} step={step} save={save} />
    </div>
  );
});
/** Something that is on or off, by a word or two. */
export const SwitchRow = memo(function SwitchRow({ label, on, mixed, flip }: { label: string; on: boolean; mixed?: boolean | undefined; flip: (on: boolean) => void }) {
  return (
    <label className="dzt-switch">
      <span>{label}</span>
      {mixed && <span className="dz-aside">Mixed</span>}
      <Switch size="sm" aria-label={label} checked={!mixed && on} onChange={(e) => flip(e.target.checked)} />
    </label>
  );
});
