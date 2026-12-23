/**
 * Effects, in the right panel, as one list with a picture of each: a style, a moving fill (water, dither, grain, glow), glass, shadows
 * around it, inside it and on its words, blur and the other filters on it and on what is behind it, noise and texture. Each can be
 * turned off, taken away and moved among its own kind, all of them copied to another element or kept as a style. The CSS each comes to
 * is in inspect-depth.ts.
 */
import "./inspect-effects.css";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/affect/button";
import type { DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { Select, type SelectOption } from "@/components/affect/select";
import { Switch } from "@/components/affect/switch";
import { ToggleGroup, type ToggleGroupItem } from "@/components/affect/toggle-group";
import type { DesignDoc, DesignFx, DesignOff, DesignToken, DNode, FxKind, StackItem, StackProp, StateName } from "../../design-model.js";
import { cssWords, insert, nodeIn, removeTokens, setFx, setStack, setStyle, setToken } from "../../design-ops.js";
import { cssList, stackOf, withStack } from "../../design-stack.js";
import { FX_LOOKS } from "./fx-runtime.js";
import { onEffects } from "./inspect-acts.js";
import { ColorField, Swatch } from "./inspect-color.js";
import {
  FADES, fadeCss, fadingBlur, fallOf, freshStyle, GLASS, GLASS_TINT, glassIn, INNER, isGrain, layersIn, lightOf, NOISE, readFade, readGrain, seeThrough, SHADOW_KINDS, STYLED, stylesIn, styleWorn, TEXTURE, withGlass, writeGlass, writeGrain,
  type EffectStyle, type Glass, type Grain, type Noise, type Texture,
} from "./inspect-depth.js";
import { useBook, useDesk, type Desk, type Target, type Val } from "./inspect-desk.js";
import { laidOver } from "./inspect-fills.js";
import { AddMenu, ChoiceRow, Entry, NumberRow, NumField, Pair, PickRow, Pick, Row, Section, useLatest, type Choice } from "./inspect-fields.js";
import type { Kind } from "./inspect-layout.js";
import { paintFx } from "./inspect-paint.js";
import { moved, Opener, StackRows, useStack, type Stack, type StackRow } from "./inspect-stack.js";
import { FILTERS, longhands, num, readColor, readDrop, readFilter, readShadow, resolveVars, sameShadow, shared, SHADOWS, toHex, tokenLabel, writeDrop, writeFilter, writeShadow, type Shadow, type TokenBook } from "./inspect-values.js";

// ── The four thumbnails ──

const KINDS: readonly { value: FxKind; label: string }[] = [
  { value: "water", label: "Water" },
  { value: "dither", label: "Dither" },
  { value: "grain", label: "Grain" },
  { value: "glow", label: "Glow" },
];
/** Pictures that move, all on one clock, about twenty times a second and only while they can be seen. */
const painters = new Map<HTMLCanvasElement, (t: number) => void>();
let frame = 0;
let last = 0;
let clock = 0;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function tick(now: number): void {
  frame = 0;
  if (!painters.size) return;
  if (now - last >= 50) {
    // A tab that was away goes on where it was.
    clock += Math.min(100, now - last) / 1000;
    last = now;
    for (const paint of painters.values()) paint(clock);
  }
  frame = requestAnimationFrame(tick);
}
const Thumb = memo(function Thumb({ fx, tiny }: { fx: DesignFx; tiny?: boolean }) {
  const book = useBook();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const paint = (t: number) => paintFx(el, fx, book, t);
    paint(clock);
    if (calm()) return;
    const seen = new IntersectionObserver((seenNow) => {
      if (!seenNow.at(-1)?.isIntersecting) return void painters.delete(el);
      painters.set(el, paint);
      frame ||= requestAnimationFrame(tick);
    });
    seen.observe(el);
    return () => {
      seen.disconnect();
      painters.delete(el);
    };
  }, [fx, book]);
  return <canvas ref={canvas} className={tiny ? "dzi-art" : "dz-fx-art"} data-kind={fx.kind} aria-hidden />;
});

/** What the three numbers of each kind really do. */
const FX_NUMBERS: Record<FxKind, readonly { key: "amount" | "scale" | "speed"; label: string }[]> = {
  water: [{ key: "amount", label: "Waves" }, { key: "scale", label: "Size" }, { key: "speed", label: "Speed" }],
  dither: [{ key: "amount", label: "Cover" }, { key: "scale", label: "Dots" }, { key: "speed", label: "Speed" }],
  grain: [{ key: "amount", label: "Strength" }, { key: "scale", label: "Size" }, { key: "speed", label: "Speed" }],
  glow: [{ key: "amount", label: "Strength" }, { key: "scale", label: "Size" }, { key: "speed", label: "Speed" }],
};
function FxCard({ all }: { all: readonly DesignFx[] }) {
  const desk = useDesk();
  const fx = all[0]!;
  const one = useShared(all, (f) => f.color);
  const two = useShared(all, (f) => f.color2 ?? "");
  const put = useCallback(
    (label: string, patch: Partial<DesignFx>, merge?: string) => {
      const ids = desk.target().nodes.map((n) => n.id);
      desk.edit(label, (doc) => ids.reduce((d, id) => ((was) => (was ? setFx(d, [id], { ...was, ...patch }) : d))(nodeIn(d, id)?.fx), doc), merge);
    },
    [desk],
  );
  const first = useCallback((v: string, merge?: string) => put("Effect colour", { color: v || FX_LOOKS[fx.kind].color }, merge && `fx1-${merge}`), [put, fx.kind]);
  const second = useCallback((v: string, merge?: string) => put("Effect colour", { color2: v && v !== "transparent" ? v : undefined }, merge && `fx2-${merge}`), [put]);
  return (
    <>
      <Row label="Colour">
        <ColorField label="Effect colour" val={one} save={first} />
      </Row>
      <Row label={fx.kind === "water" ? "Light" : "Second"}>
        <ColorField label="Second effect colour" val={two} save={second} />
      </Row>
      {FX_NUMBERS[fx.kind].map(({ key, label }) => (
        <NumberRow key={key} label={label} name={`Effect ${label.toLowerCase()}`} value={fx[key]} mixed={shared(all.map((f) => f[key])).mixed} save={(n, merge) => put(`Effect ${label.toLowerCase()}`, { [key]: n ?? 50 }, merge)} />
      ))}
    </>
  );
}
function useShared(all: readonly DesignFx[], read: (f: DesignFx) => string): Val {
  const { value, mixed } = shared(all.map(read));
  return useMemo(() => ({ css: value ?? "", set: mixed || !!value, mixed }), [value, mixed]);
}

const FxPicker = memo(function FxPicker({ fx, mixed }: { fx?: DesignFx; mixed: boolean }) {
  const desk = useDesk();
  const items = useMemo<ToggleGroupItem<FxKind>[]>(
    () =>
      KINDS.map(({ value, label }) => ({
        value,
        ariaLabel: label,
        label: (
          <span className="dz-fx">
            <Thumb fx={fx?.kind === value ? fx : FX_LOOKS[value]} />
            <span>{label}</span>
          </span>
        ),
      })),
    [fx],
  );
  return (
    <div className="dz-fxs">
      <ToggleGroup
        type="single"
        aria-label="Moving fill"
        items={items}
        value={mixed ? null : (fx?.kind ?? null)}
        onChange={(kind) =>
          desk.edit(kind ? `${KINDS.find((k) => k.value === kind)!.label} effect` : "No effect", (doc) =>
            setFx(doc, desk.target().nodes.map((n) => n.id), kind ? FX_LOOKS[kind] : null),
          )
        }
      />
    </div>
  );
});

// ── Small pictures ──

/** The element as a small square, with the effect on it. */
const Art = ({ on, style }: { on?: string; style?: CSSProperties }) => (
  <span className="dzi-art" data-on={on} aria-hidden>
    <span style={style} />
  </span>
);
/** A shadow at a size that fits. */
function shadowArt(s: Shadow | null, book: TokenBook): ReactNode {
  const paint = s && readColor(s.color, book);
  if (!s || !paint) return <Swatch paint={null} />;
  const by = Math.min(0.5, 3 / Math.max(1, Math.abs(s.x), Math.abs(s.y), s.blur / 2));
  return <Art on={s.inset ? "inside" : "shadow"} style={{ boxShadow: `${s.inset ? "inset " : ""}${num(s.x * by, 1)}px ${num(s.y * by, 1)}px ${num(s.blur * by, 1)}px ${num(s.spread * by, 1)}px ${toHex({ ...paint, a: Math.min(1, paint.a * 2) })}` }} />;
}
const filterArt = (fn: string, n: number) => <Art on="filter" style={{ filter: fn === "blur" ? `blur(${Math.min(2.5, n / 6)}px)` : writeFilter(fn, n) }} />;

// ── Shadows ──

type ShadowKind = "box" | "text" | "drop";
type Change = (label: string, fn: (items: StackItem[]) => StackItem[], merge?: string) => void;
const OWN = "own";
const ON_WORDS: readonly { value: string; label: string }[] = [
  { value: "0 2px 8px rgb(0 0 0 / 0.25)", label: "Soft" },
  { value: "0 1px 1px rgb(0 0 0 / 0.4)", label: "Close" },
  { value: "0 0 12px rgb(59 130 246 / 0.7)", label: "Glow" },
];
/** Ready-made ones for a box or for words; the project's own by name; anything else is its own. */
function shadowOf(value: string, options: readonly SelectOption[]): SelectOption | undefined {
  return options.find((o) => o.value === value || (o.value !== OWN && !o.value.startsWith("var(") && sameShadow(o.value, value)));
}
const shadowOptions = (kind: ShadowKind, book: TokenBook, tokens = true): SelectOption[] => [
  ...(kind === "box" ? [...SHADOWS.map((s) => ({ value: s.css, label: s.label })), ...SHADOW_KINDS.map((s) => ({ value: s.layers.join(", "), label: s.label }))] : kind === "text" ? ON_WORDS : []),
  ...(kind === "drop" || !tokens ? [] : book.list.filter((t) => t.kind === "shadow").slice(0, 40).map((t) => ({ value: `var(${t.name})`, label: tokenLabel(t.name) }))),
  { value: OWN, label: "Its own" },
];
/** One shadow's settings. `split`: a layered one, or a token of several, becomes those, each a row of its own. */
function ShadowCard({ value, kind, tokens, save, split }: { value: string; kind: ShadowKind; tokens?: boolean; save: (fn: (was: string) => string, merge?: string) => void; split?: (values: string[]) => void }) {
  const book = useBook();
  const options = useMemo(() => shadowOptions(kind, book, tokens), [kind, book, tokens]);
  const read = (v: string) => (kind === "drop" ? readDrop(v, book) : readShadow(v, book));
  const s = read(value);
  const known = shadowOf(value, options);
  const put = useLatest((to: Partial<Shadow>, merge?: string) => save((v) => ((was) => (was ? (kind === "drop" ? writeDrop : writeShadow)({ ...was, ...to }) : v))(read(v)), merge));
  const one = (key: "blur" | "spread" | "x" | "y") => (n: number | null, merge?: string) => put({ [key]: n ?? 0 }, merge);
  const colour = useMemo<Val>(() => ({ css: s?.color ?? "", set: true, mixed: false }), [s?.color]);
  const paint = useCallback((v: string, merge?: string) => put({ color: v || "transparent" }, merge && `shadow-${merge}`), [put]);
  // A shadow right under it says nothing of where the light is: what was said last still counts.
  const last = useRef(0);
  const light = s ? lightOf(s) : { angle: 0, far: 0 };
  if (light.far) last.current = light.angle;
  const alpha = Math.round((readColor(s?.color ?? "", book)?.a ?? 1) * 100);
  return (
    <>
      {options.length > 1 && !s?.inset && (
        <Row label="Kind">
          <Select
            size="sm"
            aria-label="Kind of shadow"
            options={options}
            value={known?.value ?? OWN}
            onChange={(v) => {
              const layers = v.startsWith("var(") || v === OWN ? [] : cssList(v);
              if (layers.length > 1) return split?.(layers);
              if (v !== OWN) return save(() => v);
              // From the project's to its own: what that one is now, written out.
              const said = resolveVars(value, book);
              if (value.startsWith("var(") && said) split?.(cssList(said));
            }}
          />
        </Row>
      )}
      {s && !value.startsWith("var(") && (
        <>
          <Row label="Falls">
            <Pair>
              <NumField label="Shadow to the right" prefix="X" value={s.x} min={-500} max={500} save={one("x")} />
              <NumField label="Shadow down" prefix="Y" value={s.y} min={-500} max={500} save={one("y")} />
            </Pair>
          </Row>
          <Row label="Light">
            <Pair>
              <NumField label="Where the light is" value={last.current} unit="°" min={-360} max={360} step={5} prefix={<Sun angle={last.current} />} save={(n, merge) => ((last.current = (((n ?? 0) % 360) + 360) % 360), put(fallOf(n ?? 0, light.far || 8), merge))} />
              <NumField label="How far it falls" value={light.far} unit="px" max={500} save={(n, merge) => put(fallOf(last.current, n ?? 0), merge)} />
            </Pair>
          </Row>
          <NumberRow label="Softness" name="Shadow softness" value={s.blur} max={500} unit="px" save={one("blur")} />
          {kind === "box" && <NumberRow label="Size" name="Shadow size" value={s.spread} min={-500} max={500} unit="px" save={one("spread")} />}
          <Row label="Colour">
            <ColorField label="Shadow colour" val={colour} save={paint} />
          </Row>
          <NumberRow label="Strength" name="Shadow strength" value={alpha} unit="%" save={(n, merge) => put({ color: seeThrough(s.color, n ?? 100, book) }, merge)} />
          {kind === "box" && (
            <Row label="Inside">
              <Switch size="sm" aria-label="Shadow inside" checked={s.inset} onChange={(e) => put({ inset: e.target.checked })} />
            </Row>
          )}
        </>
      )}
    </>
  );
}
/** Where the light stands around the thing: a dial. */
const Sun = ({ angle }: { angle: number }) => (
  <span className="dzi-sun" style={{ rotate: `${angle}deg` }} aria-hidden>
    <span />
  </span>
);
/** What a shadow's row says of it: its name, or how far it falls and how soft it is. */
function sayShadow(value: string, s: Shadow | null, options: readonly SelectOption[]): string {
  const known = shadowOf(value, options);
  if (known && known.value !== OWN) return known.label;
  return s ? `${[s.x, s.y, s.blur, ...(s.spread ? [s.spread] : [])].map((n) => num(n, 1)).join(" ")}${s.inset ? " inside" : ""}` : "Made in code";
}
const isOff = (i: StackItem): StackItem => (i.off ? (({ off: _, ...on }) => on)(i) : { ...i, off: true });
const toggled = (change: Change, name: string, item: StackItem, i: number) => () => change(`${name} ${item.off ? "shown" : "hidden"}`, (list) => list.map((x, j) => (j === i ? isOff(x) : x)));
const gone = (change: Change, name: string, i: number) => () => change(`${name} removed`, (list) => list.filter((_, j) => j !== i));

/** `skip`: those that are glass, which has a row of its own. `fixed`: nothing is turned off here, in a state or in a style. */
function shadowRows(items: readonly StackItem[], change: Change, o: { kind: "box" | "text"; book: TokenBook; fixed?: boolean; tokens?: boolean; skip?: readonly [number, number] }): { row: StackRow; at: number }[] {
  const { kind, book } = o;
  const what = kind === "box" ? "Shadow" : "Text shadow";
  const options = shadowOptions(kind, book, o.tokens);
  const shown = items.flatMap((item, at) => (o.skip && at >= o.skip[0] && at < o.skip[1] ? [] : [{ item, at }]));
  return shown.map(({ item, at }, i) => {
    const s = readShadow(item.value, book);
    const name = i ? `${what} ${i + 1}` : what;
    const drawn = item.value.startsWith("var(") ? readShadow(cssList(resolveVars(item.value, book) ?? "")[0] ?? "", book) : s;
    return {
      at,
      row: {
        label: s?.inset ? "Inner" : i && !readShadow(shown[i - 1]!.item.value, book)?.inset ? "" : kind === "text" ? "On words" : what,
        name,
        off: item.off,
        hide: o.fixed ? undefined : toggled(change, name, item, at),
        remove: gone(change, name, at),
        node: (
          <Opener label={name} text={sayShadow(item.value, s, options)} art={shadowArt(drawn, book)}>
            {() => (
              <ShadowCard
                value={item.value}
                kind={kind}
                tokens={o.tokens}
                save={(fn, merge) => change(what, (list) => list.map((x, j) => (j === at ? { ...x, value: fn(x.value) } : x)), merge && `${kind}${at}-${merge}`)}
                split={(values) => change(what, (list) => [...list.slice(0, at), ...values.map((value) => ({ ...list[at]!, value })), ...list.slice(at + 1)])}
              />
            )}
          </Opener>
        ),
      },
    };
  });
}

// ── Filters ──

function filterRows(items: readonly StackItem[], change: Change, o: { behind: boolean; book: TokenBook; fixed?: boolean; skip?: readonly [number, number] }): { row: StackRow; at: number }[] {
  const { behind, book } = o;
  const prop = behind ? "behind" : "filter";
  return items.flatMap((item, at) => {
    if (o.skip && at >= o.skip[0] && at < o.skip[1]) return [];
    const f = readFilter(item.value, book);
    const of = f && FILTERS.find((x) => x.fn === f.fn)!;
    const drop = f ? null : readDrop(item.value, book);
    const what = of ? of.label : drop ? "Drop shadow" : "Filter";
    const again = items.slice(0, at).filter((x) => x.value.split("(")[0] === item.value.split("(")[0]).length;
    const name = `${behind ? `${what} behind` : what}${again ? ` ${again + 1}` : ""}`;
    const put = (fn: (v: string) => string, merge?: string) => change(name, (list) => list.map((x, j) => (j === at ? { ...x, value: fn(x.value) } : x)), merge && `${prop}${at}-${merge}`);
    const number = f && of && ((n: number | null, merge?: string) => put(() => writeFilter(f.fn, n ?? (of.unit === "%" && of.max > 100 ? 100 : 0)), merge));
    const row: StackRow = {
      label: behind ? "Behind" : what,
      name,
      off: item.off,
      hide: o.fixed ? undefined : toggled(change, name, item, at),
      remove: gone(change, name, at),
      node: number ? (
        <NumField
          label={name}
          value={f.n}
          unit={of.unit}
          min={of.min}
          max={of.max}
          save={number}
          prefix={
            <span className="dzi-with">
              {filterArt(f.fn, f.n)}
              {behind && what}
            </span>
          }
        />
      ) : drop ? (
        <Opener label={name} text={sayShadow("", drop, [])} art={shadowArt(drop, book)}>
          {() => <ShadowCard value={item.value} kind="drop" save={put} />}
        </Opener>
      ) : (
        <span className="dz-said">Made in code</span>
      ),
    };
    return [{ row, at }];
  });
}

// ── Glass ──

function GlassCard({ glass, tint, put }: { glass: Glass; tint: Val; put: (to: Partial<Glass>, merge?: string) => void }) {
  const desk = useDesk();
  const one = (key: keyof Glass, or: number) => (n: number | null, merge?: string) => put({ [key]: n ?? or }, merge && `${key}-${merge}`);
  const paint = useCallback((v: string, merge?: string) => desk.change("Glass tint", { "background-color": v || null }, { merge: merge && `tint-${merge}` }), [desk]);
  return (
    <>
      <NumberRow label="Frost" value={glass.frost} unit="px" max={200} save={one("frost", GLASS.frost)} />
      <Row label="Tint">
        <ColorField label="Tint" val={tint} save={paint} />
      </Row>
      <Row label="Light">
        <Pair>
          <NumField label="Where the light is" value={glass.angle} unit="°" min={-360} max={360} step={5} prefix={<Sun angle={glass.angle} />} save={(n, merge) => put({ angle: (((n ?? 0) % 360) + 360) % 360 }, merge && `angle-${merge}`)} />
          <NumField label="How strong the light is" value={glass.light} unit="%" save={one("light", GLASS.light)} />
        </Pair>
      </Row>
      <NumberRow label="Edge" value={glass.edge} unit="%" save={one("edge", GLASS.edge)} />
      <NumberRow label="Depth" value={glass.depth} unit="px" min={2} max={100} save={one("depth", GLASS.depth)} />
    </>
  );
}

// ── Noise and texture ──

const COLOURS: Choice[] = [
  { value: "one", label: "One" },
  { value: "two", label: "Two" },
  { value: "many", label: "Many" },
];
function GrainCard({ grain, put }: { grain: Grain; put: (label: string, to: Partial<Noise> & Partial<Omit<Texture, "kind">>, merge?: string) => void }) {
  const book = useBook();
  const one = (label: string, key: "size" | "density" | "opacity" | "rough", or: number) => (n: number | null, merge?: string) => put(label, { [key]: n ?? or }, merge && `${key}-${merge}`);
  // It is drawn by a picture of its own, which can't see the design's tokens: a colour goes in as what it is now.
  const paint = (key: "color" | "color2") => (v: string, merge?: string) => ((c) => c && put("Noise colour", { [key]: toHex({ ...c, a: 1 }) }, merge && `${key}-${merge}`))(readColor(v, book));
  if (grain.kind === "texture")
    return (
      <>
        <NumberRow label="Size" name="Texture size" value={grain.size} unit="px" min={0.5} max={40} step={0.5} save={one("Texture size", "size", TEXTURE.size)} />
        <NumberRow label="Rough" name="How rough it is" value={grain.rough} save={one("Roughness", "rough", TEXTURE.rough)} />
        <NumberRow label="Strength" name="Texture strength" value={grain.opacity} unit="%" save={one("Texture strength", "opacity", TEXTURE.opacity)} />
      </>
    );
  return (
    <>
      <ChoiceRow label="Colours" name="Noise colours" value={grain.kind} choices={COLOURS} pick={(v) => put("Noise colours", { kind: v as Noise["kind"] })} />
      {grain.kind !== "many" && (
        <Row label="Colour">
          <ColorField label="Noise colour" val={{ css: grain.color, set: true, mixed: false }} save={paint("color")} />
        </Row>
      )}
      {grain.kind === "two" && (
        <Row label="Second">
          <ColorField label="Second noise colour" val={{ css: grain.color2, set: true, mixed: false }} save={paint("color2")} />
        </Row>
      )}
      <NumberRow label="Size" name="Noise size" value={grain.size} unit="px" min={0.5} max={20} step={0.1} save={one("Noise size", "size", NOISE.size)} />
      <NumberRow label="Density" name="Noise density" value={grain.density} unit="%" save={one("Noise density", "density", NOISE.density)} />
      <NumberRow label="Strength" name="Noise strength" value={grain.opacity} unit="%" save={one("Noise strength", "opacity", NOISE.opacity)} />
    </>
  );
}
function grainRows(items: readonly StackItem[], change: Change): { row: StackRow; at: number }[] {
  const seen = { Noise: 0, Texture: 0 };
  return items.flatMap((item, at) => {
    const grain = readGrain(item.value);
    if (!grain) return [];
    const what = grain.kind === "texture" ? "Texture" : "Noise";
    const n = ++seen[what];
    const name = n > 1 ? `${what} ${n}` : what;
    const row: StackRow = {
      label: what,
      name,
      off: item.off,
      hide: toggled(change, name, item, at),
      remove: gone(change, name, at),
      node: (
        <Opener label={name} text={grain.kind === "texture" ? `${num(grain.size, 1)} px, ${num(grain.rough, 0)} rough` : `${COLOURS.find((c) => c.value === grain.kind)!.label} colour${grain.kind === "one" ? "" : "s"}, ${num(grain.density, 0)}%`} art={<Art on="fill" style={{ backgroundImage: writeGrain({ ...grain, opacity: Math.max(60, grain.opacity) }) }} />}>
          {() => <GrainCard grain={grain} put={(label, to, merge) => change(label, (list) => list.map((x, j) => (j === at ? { ...x, value: writeGrain({ ...(readGrain(x.value) ?? grain), ...to } as Grain) } : x)), merge && `grain${at}-${merge}`)} />}
        </Opener>
      ),
    };
    return [{ row, at }];
  });
}

// ── A style ──

const Said = ({ children }: { children: ReactNode }) => <span className="dz-said">{children}</span>;
/** Its name, and what is in it: changed here, it changes wherever the style is worn. */
function StyleCard({ style, apart }: { style: EffectStyle; apart: () => void }) {
  const desk = useDesk();
  const book = useBook();
  const parts = STYLED.flatMap(({ prop }) => ((t) => (t ? [{ prop, t }] : []))(style.parts[prop]));
  const rename = (to: string) =>
    desk.edit("Style renamed", (doc) => {
      const next = parts.map(({ prop, t }) => ({ t, name: `${to}${STYLED.find((s) => s.prop === prop)!.end}` }));
      return next.some((x) => x.name !== x.t.name && doc.tokens.some((t) => t.name === x.name)) ? doc : next.reduce((d, { t, name }) => setToken(d, { ...t, name }, t.name), doc);
    });
  const read = (typed: string) => ((v) => (v ? `--${v}` : null))(typed.trim().toLowerCase().replace(/^-+/, "").replace(/[^a-z0-9-]+/g, "-").replace(/-+$/, ""));
  const rows = parts.flatMap(({ prop, t }) => {
    const items = (prop === "box-shadow" ? cssList(t.value) : cssWords(t.value)).map((value) => ({ value }));
    const change: Change = (label, fn, merge) =>
      desk.edit(`Style: ${label.toLowerCase()}`, (doc) => {
        const now = doc.tokens.find((x) => x.name === t.name);
        const next = now && fn((prop === "box-shadow" ? cssList(now.value) : cssWords(now.value)).map((value) => ({ value })));
        return next?.length ? setToken(doc, { ...now!, value: next.map((x) => x.value).join(prop === "box-shadow" ? ", " : " ") }, now!.name) : doc;
      }, merge && `style-${t.name}-${merge}`);
    const made = prop === "box-shadow" ? shadowRows(items, change, { kind: "box", book, fixed: true, tokens: false }) : filterRows(items, change, { behind: prop === "backdrop-filter", book, fixed: true });
    return made.map(({ row }) => (made.length > 1 ? row : { ...row, remove: undefined }));
  });
  return (
    <>
      <Row label="Name">
        <Entry label="Style name" text={tokenLabel(style.name)} read={read} save={(v) => v && rename(v)} wrong="That can't be its name, so it was put back" />
      </Row>
      <div className="dzi-effects">
        <StackRows rows={rows} />
      </div>
      <div className="dzi-foot">
        <Button variant="secondary" size="sm" onClick={apart}>
          Take apart
        </Button>
      </div>
    </>
  );
}
const swaps = (doc: DesignDoc, ids: readonly string[], fn: (n: DNode) => { style: Record<string, string | null>; off?: DesignOff }) => setStack(doc, ids, fn);
const without = (off: DesignOff | undefined, props: readonly StackProp[]): DesignOff | undefined => off && Object.fromEntries(Object.entries(off).filter(([k]) => !props.includes(k as StackProp)));
const STYLE_PROPS = STYLED.map((s) => s.prop);
const wear = (doc: DesignDoc, ids: readonly string[], parts: Partial<Record<StackProp, { name: string }>>) =>
  swaps(doc, ids, (n) => ({ style: Object.fromEntries(STYLE_PROPS.map((p) => [p, parts[p] ? `var(${parts[p]!.name})` : null])), off: without(n.off, STYLE_PROPS) }));
/** What the first of them has on becomes a style, and all of them wear it. */
function makeStyle(desk: Desk): void {
  const ids = desk.target().nodes.map((n) => n.id);
  desk.edit("Effect style", (doc) => {
    const n = nodeIn(doc, ids[0]!);
    if (!n) return doc;
    const name = freshStyle(doc);
    const made: Partial<Record<StackProp, DesignToken>> = {};
    for (const { prop, end, kind } of STYLED) if (n.style[prop] && n.style[prop] !== "none") made[prop] = { name: `${name}${end}`, value: n.style[prop]!, kind };
    return Object.keys(made).length ? wear(Object.values(made).reduce((d, t) => setToken(d, t), doc), ids, made) : doc;
  });
}

// ── Copied from one to another ──

const LOOKS: readonly StackProp[] = ["box-shadow", "text-shadow", "filter", "backdrop-filter"];
let copied: { style: Record<string, string | null>; off: DesignOff; grain: StackItem[]; fx?: DesignFx } | null = null;
const hasEffects = (n: DNode): boolean => !!n.fx || LOOKS.some((p) => (n.style[p] && n.style[p] !== "none") || n.off?.[p]?.length) || !!stackOf(n, "background")?.some((x) => isGrain(x.value));
function copyEffects(desk: Desk): boolean {
  const n = desk.target().nodes[0];
  if (!n || !hasEffects(n)) return false;
  copied = {
    style: Object.fromEntries(LOOKS.map((p) => [p, n.style[p] ?? null])),
    off: Object.fromEntries(LOOKS.flatMap((p) => (n.off?.[p] ? [[p, n.off[p]]] : []))),
    grain: (stackOf(n, "background") ?? []).filter((x) => isGrain(x.value)),
    ...(n.fx ? { fx: n.fx } : {}),
  };
  desk.tell("Effects copied");
  return true;
}
function pasteEffects(desk: Desk): boolean {
  const from = copied;
  if (!from) return false;
  const { nodes } = desk.target();
  const ids = nodes.map((n) => n.id);
  const holds = nodes.filter((n) => !NO_FX.test(n.tag)).map((n) => n.id);
  desk.edit("Effects pasted", (doc) => {
    const next = setFx(swaps(doc, ids, (n) => ({ style: from.style, off: { ...without(n.off, LOOKS), ...from.off } })), holds, from.fx ?? null);
    return holds.reduce((d, id) => {
      const list = stackOf(nodeIn(d, id)!, "background");
      return !list || (!from.grain.length && !list.some((x) => isGrain(x.value))) ? d : restackAll(d, id, { background: laidOver(list.filter((x) => !isGrain(x.value)), from.grain) });
    }, next);
  });
  return true;
}

// ── The list ──

const DROP = "drop-shadow(0 4px 8px rgb(0 0 0 / 0.25))";
/** They hold nothing a fill could sit behind, and take no picture of their own. */
const NO_FX = /^(img|input|textarea|select|video|svg|path|circle|rect|line|polyline|polygon|ellipse|g|hr)$/;
/** Several elements whose lists differ: said so, and one from the plus replaces them all. */
const mixedRow = (label: string, name: string, remove: () => void, said = "Mixed"): StackRow => ({ label, name, remove, node: <Said>{said}</Said> });
const joined = (list: { row: StackRow; at: number }[], on: (from: number, to: number) => void) => ({ rows: list.map((x) => x.row), move: (from: number, to: number) => on(list[from]!.at, list[to]!.at) });

interface ListProps {
  state: StateName | null;
  shadows: Stack;
  words: Stack;
  filters: Stack;
  behind: Stack;
  /** Its fills, for the noise and the texture among them. */
  fills: Stack;
  fxs: string;
  worn: EffectStyle | null;
  tint: string;
  /** What its blur behind fades to, when it is an element that can. */
  fade: string | null;
}
const EffectList = memo(function EffectList({ state, shadows, words, filters, behind, fills, fxs, worn, tint, fade }: ListProps) {
  const desk = useDesk();
  const book = useBook();
  const fixed = !!state;
  const changer = (prop: StackProp): Change => (label, fn, merge) => desk.stack(label, prop, fn, { merge });
  const groups: { rows: StackRow[]; move?: (from: number, to: number) => void }[] = [];

  const styled = (p: StackProp) => !!worn?.parts[p];
  if (worn) {
    const first = worn.parts["box-shadow"] && readShadow(cssList(resolveVars(worn.parts["box-shadow"].value, book) ?? "")[0] ?? "", book);
    const f = readFilter(cssWords((worn.parts.filter ?? worn.parts["backdrop-filter"])?.value ?? "")[0] ?? "", book);
    const apart = () => {
      const { nodes } = desk.target();
      desk.edit("Style taken apart", (doc) => swaps(doc, nodes.map((n) => n.id), (n) => ({ style: Object.fromEntries(STYLE_PROPS.flatMap((p) => (worn.parts[p] ? [[p, worn.parts[p]!.value]] : []))), off: n.off })));
    };
    groups.push({
      rows: [
        {
          label: "Style",
          name: "Style",
          remove: () => desk.change("Style removed", Object.fromEntries(STYLE_PROPS.flatMap((p) => (worn.parts[p] ? [[p, null]] : [])))),
          node: (
            <Opener label="Style" text={tokenLabel(worn.name)} art={first ? shadowArt(first, book) : f ? filterArt(f.fn, f.n) : <Swatch paint={null} />}>
              {() => <StyleCard style={worn} apart={apart} />}
            </Opener>
          ),
        },
      ],
    });
  }
  const all = JSON.parse(fxs) as DesignFx[];
  if (all.length) {
    const fx = all[0]!;
    const flip = () => desk.edit(fx.off ? "Moving fill shown" : "Moving fill hidden", (doc) => desk.target().nodes.reduce((d, { id }) => ((was) => (was ? setFx(d, [id], { ...was, off: !fx.off || undefined }) : d))(nodeIn(d, id)?.fx), doc));
    const name = KINDS.find((k) => k.value === fx.kind)!.label;
    groups.push({
      rows: [
        {
          label: "Moving",
          name: "Moving fill",
          off: fx.off,
          hide: flip,
          remove: () => desk.edit("No effect", (doc) => setFx(doc, desk.target().nodes.map((n) => n.id), null)),
          node: (
            <Opener label="Moving" text={name} art={<Thumb fx={fx} tiny />}>
              {() => <FxCard all={all} />}
            </Opener>
          ),
        },
      ],
    });
  }
  const glass = !fixed && !shadows.mixed && !behind.mixed && !behind.odd ? glassIn(shadows.items, behind.items, book) : null;
  if (glass) {
    /** On each of them its own glass, which stands where it stands there. */
    const on = (label: string, to: (g: Glass, off: boolean) => { glass: Glass; off: boolean } | null, merge?: string) =>
      desk.edit(label, (doc) =>
        desk.target().nodes.reduce((d, { id }) => {
          const n = nodeIn(d, id);
          const [s, b] = n ? [stackOf(n, "box-shadow") ?? [], stackOf(n, "backdrop-filter") ?? []] : [[], []];
          const at = glassIn(s, b, book);
          if (!at) return d;
          const next = to(at.glass, at.off);
          const css = next && writeGlass(next.glass);
          return restackAll(d, id, { "box-shadow": withGlass(s, at.shadow, css?.shadows ?? null, next?.off), "backdrop-filter": withGlass(b, at.behind, css?.behind ?? null, next?.off) });
        }, doc), merge);
    groups.push({
      rows: [
        {
          label: "Glass",
          name: "Glass",
          off: glass.off,
          hide: () => on(glass.off ? "Glass shown" : "Glass hidden", (g, off) => ({ glass: g, off: !off })),
          remove: () => on("Glass removed", () => null),
          node: (
            <Opener label="Glass" text={`${num(glass.glass.frost, 1)} px frost`} art={<Art on="glass" />}>
              {() => <GlassCard glass={glass.glass} tint={{ css: tint, set: !!tint, mixed: false }} put={(to, merge) => on("Glass", (g, off) => ({ glass: { ...g, ...to }, off }), merge && `glass-${merge}`)} />}
            </Opener>
          ),
        },
      ],
    });
  }
  const shadow = (prop: "box-shadow" | "text-shadow", stack: Stack) => {
    const what = prop === "box-shadow" ? "Shadow" : "Text shadow";
    const change = changer(prop);
    if (stack.mixed) return groups.push({ rows: [mixedRow(prop === "box-shadow" ? what : "On words", what, () => change(`${what} removed`, () => []))] });
    if (!stack.items.length) return;
    groups.push(joined(shadowRows(stack.items, change, { kind: prop === "box-shadow" ? "box" : "text", book, fixed, skip: prop === "box-shadow" && glass ? [glass.shadow, glass.shadow + 3] : undefined }), (from, to) => change(`${what}s moved`, (list) => moved(list, from, to))));
  };
  if (!styled("box-shadow")) shadow("box-shadow", shadows);
  shadow("text-shadow", words);
  const filter = (prop: "filter" | "backdrop-filter", stack: Stack) => {
    const isBehind = prop === "backdrop-filter";
    const [label, name] = isBehind ? ["Behind", "Filters behind"] : ["Filters", "Filters"];
    const change = changer(prop);
    if (stack.mixed || stack.odd) return groups.push({ rows: [mixedRow(label, name, () => desk.change(name, { [prop]: state ? "none" : null }), stack.mixed ? "Mixed" : "Made in code")] });
    if (stack.items.length) groups.push(joined(filterRows(stack.items, change, { behind: isBehind, book, fixed, skip: isBehind && glass ? [glass.behind, glass.behind + 2] : undefined }), (from, to) => change(`${name} moved`, (list) => moved(list, from, to))));
  };
  if (!styled("filter")) filter("filter", filters);
  if (!styled("backdrop-filter")) filter("backdrop-filter", behind);
  if (fade !== null) groups.push({ rows: [{ label: "Fades", name: "How the blur fades", node: <Pick label="How the blur fades" value={fade} options={FADES} pick={(v) => desk.change("Fade", { "mask-image": fadeCss(v) })} /> }] });
  if (!fixed) {
    const change = changer("background");
    if (fills.items.some((x) => isGrain(x.value))) groups.push(fills.mixed ? { rows: [mixedRow("Noise", "Noise", () => change("Noise removed", (list) => list.filter((x) => !isGrain(x.value))))] } : joined(grainRows(fills.items, change), (from, to) => change("Noise moved", (list) => moved(list, from, to))));
  }

  const rows: StackRow[] = [];
  const from: { start: number; move?: (from: number, to: number) => void }[] = [];
  for (const g of groups) {
    const start = rows.length;
    const among = [start, start + (g.move ? g.rows.length : 1) - 1] as const;
    for (const r of g.rows) rows.push({ ...r, among }), from.push({ start, move: g.move });
  }
  const keys = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || !/^[cv]$/i.test(e.key) || (e.target as Element).closest("input, textarea, [role=dialog]") || state) return;
    if (!(e.key.toLowerCase() === "c" ? copyEffects(desk) : pasteEffects(desk))) return;
    e.preventDefault();
    e.stopPropagation();
  };
  if (!rows.length) return null;
  return (
    <div className="dzi-effects" onKeyDown={keys}>
      <StackRows rows={rows} move={(a, b) => ((g) => g.move?.(a - g.start, b - g.start))(from[a]!)} />
    </div>
  );
});
/** Several of an element's lists at once, as one change. */
const restackAll = (doc: DesignDoc, id: string, lists: Partial<Record<StackProp, StackItem[]>>): DesignDoc =>
  Object.entries(lists).reduce((d, [prop, items]) => setStack(d, [id], (n) => withStack(n, prop as StackProp, items!)), doc);

// ── The section ──

export function EffectsSection({ target, kind, resting }: { target: Target; kind: Kind; resting: boolean }) {
  const desk = useDesk();
  const book = useBook();
  const { state, doc } = desk.ed();
  const { nodes } = target;
  const shadows = useStack(target, state, "box-shadow");
  const words = useStack(target, state, "text-shadow");
  const filters = useStack(target, state, "filter");
  const behind = useStack(target, state, "backdrop-filter");
  const fills = useStack(target, state, "background");
  const styles = useMemo(() => stylesIn(doc.tokens), [doc.tokens]);
  const wearing = shared(nodes.map((n) => (resting ? (styleWorn(n.style, styles)?.name ?? "") : "")));
  const worn = wearing.value ? styles.find((s) => s.name === wearing.value)! : null;
  /** Something can be drawn in it, or behind what it holds. */
  const holds = resting && !kind.drawing && !nodes.some((n) => NO_FX.test(n.tag));
  const empty = resting && !kind.drawing && nodes.every((n) => !n.children.length);
  const items = useLatest((): DropdownMenuItem[] => {
    // On several that differ, what is picked takes the place of all they had.
    const put = (label: string, prop: StackProp, stack: Stack, value: string, end?: boolean) => () => desk.stack(label, prop, (list) => (stack.mixed ? [{ value }] : end ? [...list, { value }] : [{ value }, ...list]));
    const filter = (prop: "filter" | "backdrop-filter", stack: Stack): DropdownMenuItem[] => [
      ...FILTERS.filter((f) => f.fn !== "blur").map((f) => ({ label: f.label, onSelect: put(prop === "filter" ? f.label : `${f.label} behind`, prop, stack, writeFilter(f.fn, f.start), true) })),
      ...(prop === "filter" ? [{ label: "Drop shadow", onSelect: put("Drop shadow", prop, stack, DROP, true) }] : []),
    ];
    const ids = nodes.map((n) => n.id);
    const grain = (label: string, g: Grain) => () => desk.stack(label, "background", (list) => laidOver(list, [{ value: writeGrain(g) }]));
    const glass = () =>
      desk.edit("Glass", (doc) =>
        ids.reduce((d, id) => {
          const n = nodeIn(d, id);
          if (!n) return d;
          const [s, b] = [stackOf(n, "box-shadow") ?? [], stackOf(n, "backdrop-filter") ?? []];
          if (glassIn(s, b, book)) return d;
          const css = writeGlass(GLASS);
          const fill = longhands(n.style)["background-color"];
          // Nothing shows through a solid fill: it becomes the tint.
          const tint = fill && fill !== "transparent" ? ((c) => (c && c.a > 0.5 ? seeThrough(fill, 20, book) : fill))(readColor(fill, book)) : GLASS_TINT;
          return setStyle(restackAll(d, id, { "box-shadow": withGlass(s, -1, css.shadows), "backdrop-filter": withGlass(b, -1, css.behind) }), [id], { "background-color": tint });
        }, doc),
      );
    // Over what is in a box the blur is an element of its own; a box with nothing in it fades by itself.
    const fading = () => {
      if (empty) return desk.change("Fading blur", (_, now) => ({ "backdrop-filter": now["backdrop-filter"] && now["backdrop-filter"] !== "none" ? now["backdrop-filter"]! : "blur(12px)", "mask-image": fadeCss("to top") }));
      const { doc, sel, edit } = desk.ed();
      const next = ids.reduce((d, id) => ((n) => (n ? setStyle(insert(d, id, [fadingBlur("fade1")]), [id], /^(relative|absolute|fixed|sticky)$/.test(n.style.position ?? "") ? {} : { position: "relative" }) : d))(nodeIn(d, id)), doc);
      // What is worked on next is the layer itself.
      const made = ids.flatMap((id) => (nodeIn(next, id)!.children.length > nodeIn(doc, id)!.children.length ? [nodeIn(next, id)!.children.at(-1)!.id] : []));
      edit("Fading blur", () => next, made.length ? { select: { frame: sel.frame, nodes: made } } : undefined);
    };
    const some = nodes.some(hasEffects);
    const keepable = !worn && nodes[0] && STYLED.some(({ prop }) => ((v) => v && v !== "none")(nodes[0]!.style[prop]));
    return [
      { label: "Shadow", onSelect: put("Shadow", "box-shadow", shadows, SHADOWS[1]!.css) },
      { label: "Inner shadow", onSelect: put("Inner shadow", "box-shadow", shadows, INNER) },
      ...(kind.typed ? [{ label: "Shadow on words", onSelect: put("Text shadow", "text-shadow", words, "0 1px 2px rgb(0 0 0 / 0.3)") }] : []),
      { label: "Blur", divider: true, onSelect: put("Blur", "filter", filters, writeFilter("blur", 8), true) },
      { label: "Blur behind", onSelect: put("Blur behind", "backdrop-filter", behind, writeFilter("blur", 12), true) },
      ...(holds || empty ? [{ label: "Fading blur", onSelect: fading }] : []),
      ...(holds ? [{ label: "Glass", onSelect: glass }, { label: "Noise", divider: true, onSelect: grain("Noise", NOISE) }, { label: "Texture", onSelect: grain("Texture", TEXTURE) }] : []),
      { label: "Filter", divider: true, submenu: filter("filter", filters) },
      { label: "Filter what is behind", submenu: filter("backdrop-filter", behind) },
      ...(resting && (styles.length || keepable)
        ? [
            {
              label: "Style",
              divider: true,
              submenu: [
                ...styles.map((s) => ({ label: tokenLabel(s.name), checked: worn?.name === s.name, onSelect: () => desk.edit("Effect style", (doc) => wear(doc, ids, s.parts)) })),
                ...(keepable ? [{ label: "New from these", divider: !!styles.length, onSelect: () => makeStyle(desk) }] : []),
              ],
            },
          ]
        : []),
      ...(resting && some ? [{ label: "Copy effects", divider: true, onSelect: () => void copyEffects(desk) }] : []),
      ...(resting && copied ? [{ label: "Paste effects", divider: !some, onSelect: () => void pasteEffects(desk) }] : []),
    ];
  });
  const kinds = shared(nodes.map((n) => n.fx?.kind));
  const fx = kinds.mixed ? undefined : nodes[0]?.fx;
  const fxs = JSON.stringify(holds && fx ? nodes.flatMap((n) => n.fx ?? []) : []);
  const first = nodes[0] && longhands(nodes[0].style);
  const fades = shared(nodes.map((n) => readFade(longhands(n.style)["mask-image"])));
  const fade = empty && !behind.mixed && !behind.odd && behind.items.some((x) => readFilter(x.value)?.fn === "blur") && !fades.mixed ? (fades.value ?? null) : null;
  return (
    <Section title="Effects" add={<AddMenu label="Add an effect" items={items} asked={onEffects} />}>
      {holds && <FxPicker fx={fx} mixed={kinds.mixed} />}
      <EffectList state={state} shadows={shadows} words={words} filters={filters} behind={behind} fills={fills} fxs={fxs} worn={worn} tint={first?.["background-color"] ?? ""} fade={fade} />
    </Section>
  );
}
