/**
 * The card every colour in the right panel opens: the kit's square and sliders, the colour as it was beside how it is, a dropper, its
 * parts in the notation somebody thinks in, whether it can be read where it is, and the colours to hand: the project's, this page's and
 * the last ones used. What it writes is said in the notation that is picked, and a token stays a token.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { CheckIcon, PipetteIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { ColorPickerPanel } from "@/components/affect/color-picker";
import { IconButton } from "@/components/affect/icon-button";
import { Select } from "@/components/affect/select";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import { setToken } from "../../design-ops.js";
import { canPick, pickFromScreen } from "./inspect-acts.js";
import { AIMS, nearestPass, notationOf, partOf, PARTS, partsOf, pasted, ratio, saidParts, tokenName, withPart, worst, writeColor, writeParts, type Aim, type Notation, type Space } from "./inspect-colour-math.js";
import { useBook, useDesk } from "./inspect-desk.js";
import { Entry, NumField, useLatest } from "./inspect-fields.js";
import { groundOf, type Ground, type Sees } from "./inspect-ground.js";
import { colorsIn, readColor, readColorEntry, readVar, toHex, type TokenBook } from "./inspect-values.js";

// ── What this browser remembers ──

const HOW_KEY = "friday:design-notation";
const RECENT_KEY = "friday:design-recent-colours";
const MOST_RECENT = 18;
const NOTATIONS: { value: Notation; label: string }[] = [
  { value: "hex", label: "HEX" },
  { value: "rgb", label: "RGB" },
  { value: "hsl", label: "HSL" },
  { value: "hsb", label: "HSB" },
  { value: "oklch", label: "OKLCH" },
  { value: "css", label: "CSS" },
];
function kept(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* it is only asked again */
  }
}
function recentColours(): string[] {
  try {
    const v: unknown = JSON.parse(kept(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length < 120 && !!readColor(x)) : [];
  } catch {
    return [];
  }
}
function remember(css: string): void {
  const c = readColor(css);
  // A token has its own place, and nothing at all isn't a colour to go back to.
  if (!c || c.a === 0) return;
  const hex = toHex(c);
  keep(RECENT_KEY, JSON.stringify([css, ...recentColours().filter((x) => toHex(readColor(x)!) !== hex)].slice(0, MOST_RECENT)));
}
/** The notation a colour opens in: its own when it is written in one, otherwise the last one picked. */
const firstNotation = (css: string): Notation => {
  const own = notationOf(css);
  const last = NOTATIONS.find((n) => n.value === kept(HOW_KEY))?.value;
  return own && own !== "hex" ? own : (last ?? "hex");
};

// ── Colours to hand ──

interface Dab {
  use: string;
  label: string;
  hex: string;
}
const ACROSS = 9;
/** Colours in rows, one picked at a time: the arrow keys go through them. */
const Dabs = memo(function Dabs({ name, list, now, pick }: { name: string; list: readonly Dab[]; now: string; pick: (use: string, byKey: boolean) => void }) {
  const at = list.findIndex((d) => d.use === now);
  const press = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ACROSS, ArrowDown: ACROSS }[e.key];
    const to = e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : by ? i + by : -1;
    if (by === undefined && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (!list[to]) return;
    (e.currentTarget.closest("[role=radiogroup]")!.querySelectorAll("button")[to] as HTMLElement).focus();
    pick(list[to].use, true);
  };
  return (
    <div className="dzc-dabs" role="radiogroup" aria-label={name}>
      {list.map((d, i) => (
        <Tooltip key={d.use} content={d.label}>
          <button type="button" role="radio" aria-checked={i === at} aria-label={d.label} tabIndex={i === Math.max(0, at) ? 0 : -1} className="dzc-dab" style={{ "--dz-paint": d.hex } as CSSProperties} onClick={() => pick(d.use, false)} onKeyDown={(e) => press(e, i)} />
        </Tooltip>
      ))}
    </div>
  );
});
const Group = ({ title, end, children }: { title: string; end?: ReactNode; children?: ReactNode }) => (
  <div className="dzc-group">
    <div className="dzc-group__head">
      <span>{title}</span>
      {end}
    </div>
    {children}
  </div>
);
/** From this many on, a name is quicker than the eye. */
const SEARCHED = 10;
function Tokens({ book, css, pick, make }: { book: TokenBook; css: string; pick: (use: string, byKey: boolean) => void; make: (name: string) => string | null }) {
  const [find, setFind] = useState("");
  const [name, setName] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const list = useMemo<Dab[]>(() => {
    const t = find.trim().toLowerCase();
    return book.colors.filter((c) => !t || c.label.toLowerCase().includes(t) || c.hex.includes(t.replace(/^(?=[0-9a-f]{3,8}$)/, ""))).map((c) => ({ use: c.use, label: c.label, hex: c.hex }));
  }, [book, find]);
  const own = !!readVar(css) || book.colors.some((c) => c.use === css);
  const done = () => {
    const bad = make(name ?? "");
    if (bad) return setWrong(bad);
    setName(null);
    // What was typed in is gone: the focus goes to the token it made.
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus());
  };
  return (
    <div ref={box}>
      <Group
        title="Tokens"
        end={
          !own &&
          !!readColor(css, book) && (
            <Tooltip content="Make a token of this colour">
              <IconButton size="sm" title="" label="Make a token of this colour" aria-expanded={name !== null} icon={<PlusIcon size={14} strokeWidth={1.6} />} onClick={() => (setWrong(""), setName(name === null ? "" : null))} />
            </Tooltip>
          )
        }
      >
        {name !== null && (
          <div className="dzc-make">
            <TextField
              size="sm"
              autoFocus
              aria-label="Name of the token"
              placeholder="brand"
              value={name}
              error={wrong || undefined}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => (setWrong(""), setName(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault(), done();
                if (e.key === "Escape") e.preventDefault(), e.stopPropagation(), setName(null);
              }}
            />
            <Button size="sm" variant="secondary" disabled={!tokenName(name)} onClick={done}>
              Make
            </Button>
          </div>
        )}
        {book.colors.length >= SEARCHED && <TextField size="sm" aria-label="Find a token" placeholder="Find a token" value={find} spellCheck={false} autoComplete="off" onChange={(e) => setFind(e.target.value)} />}
        {list.length > 0 && <Dabs name="Tokens" list={list} now={css} pick={pick} />}
        {find && !list.length && <p className="dz-note">No token by that name</p>}
      </Group>
    </div>
  );
}

// ── Whether it can be read ──

function Reads({ css, sees, fix }: { css: string; sees: Sees; fix: (v: string) => void }) {
  const desk = useDesk();
  const book = useBook();
  const [ground, setGround] = useState<Ground | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  useEffect(() => {
    let on = true;
    void groundOf(desk, sees).then((g) => on && setGround(g));
    return () => void (on = false);
  }, [desk, sees]);
  const c = readColor(css, book);
  if (!ground || !c || c.a === 0) return null;
  if (ground.picture) return <p className="dzc-reads dz-note">On a picture, so its contrast isn’t known</p>;
  const { value, need } = AIMS.find((a) => a.value === (aim ?? ground.aim))!;
  const now = worst(c, ground.others, ground.under, ground.flip);
  const ok = now >= need;
  const better = ok ? null : nearestPass(c, ground.others, ground.under, need, ground.flip);
  return (
    <div className="dzc-reads" role="group" aria-label="Contrast" data-ok={ok || undefined}>
      <Tooltip content={ground.flip ? "Contrast with the words on it" : "Contrast with what is behind it"}>
        <span className="dzc-ratio" aria-label={`Contrast ${ratio(now)} to 1, ${ok ? "passes" : "does not pass"}`}>
          {ok ? <CheckIcon size={13} strokeWidth={2} aria-hidden /> : <TriangleAlertIcon size={13} strokeWidth={1.8} aria-hidden />}
          {ratio(now)}
        </span>
      </Tooltip>
      <Select size="sm" aria-label="What it has to pass" options={AIMS.map(({ value, label }) => ({ value, label }))} value={value} onChange={(v) => setAim(v as Aim)} />
      <Tooltip content={ok ? "It passes already" : better ? "Move it just enough to pass" : "No shade of it passes"}>
        <Button size="sm" variant="secondary" aria-disabled={!better || undefined} disabled={!better} onClick={() => better && fix(toHex(better))}>
          Fix
        </Button>
      </Tooltip>
    </div>
  );
}

// ── The card ──

export function ColourCard({ css, set, sees, save }: { css: string; set: boolean; sees?: Sees; save: (v: string, merge?: string) => void }) {
  const desk = useDesk();
  const book = useBook();
  /** How it was as the card opened, and whether anybody had said so. */
  const [was] = useState({ css, set });
  // Read as the card opens: one that moved while a colour is being picked would be missed.
  const [there] = useState<Dab[]>(() => {
    const own = new Set(book.colors.map((c) => c.hex));
    return colorsIn(desk.ed().doc.frames.map((f) => f.root), book, 60)
      .filter((c) => !c.value.includes("var(") && !own.has(c.hex))
      .slice(0, 27)
      .map((c) => ({ use: c.value, label: c.label, hex: c.hex }));
  });
  const [recent] = useState<Dab[]>(() => recentColours().map((v) => ({ use: v, label: v, hex: toHex(readColor(v)!) })));
  const [how, setHow] = useState<Notation>(() => firstNotation(css));
  const turn = useRef(0);
  const c = readColor(css, book);
  const solid = c && c.a > 0 ? c : null;
  /** What was last written here and what it was meant to be: a colour rounded on its way through a notation doesn't move its own handle. */
  const sent = useRef<{ css: string; hex: string; how?: Space; parts?: number[] }>({ css: "", hex: "" });
  const mine = sent.current.css === css;
  // From nothing, the square starts at white: dragging about in a colour nobody can see looks broken.
  const hex = mine ? sent.current.hex : solid ? toHex(solid) : "#ffffff";

  const put = useLatest((v: string, merge: string | null, meant?: string, parts?: { how: Space; parts: number[] }) => {
    const read = readColor(v, book);
    sent.current = { css: v, hex: meant ?? (read ? toHex(read) : hex), ...parts };
    save(v, merge ?? undefined);
  });
  const now = useRef(css);
  now.current = css;
  // What was settled on goes among the last ones as the card shuts, not every colour a drag went over.
  useEffect(() => () => void (now.current !== was.css && !now.current.includes("var(") && remember(now.current)), [was]);

  const slid = (to: string) => {
    const next = readColor(to)!;
    // Only the see-through slider moved: a token stays the token, only less of it.
    const only = c && solid && next.r === c.r && next.g === c.g && next.b === c.b;
    put(only ? withPart(css, next.a / (readVar(css) || css.includes("var(") ? base(css, book) : 1), book) : writeColor(next, how), `pick${turn.current}`, to);
  };
  const pick = useLatest((use: string, byKey: boolean) => put(use, byKey ? `dab${turn.current}` : (turn.current++, null)));
  const a = Math.round(partOf(css, book) * 100);
  const see = useLatest((n: number | null, merge?: string) => put(solid || c ? withPart(css, (n ?? 100) / 100, book) : "transparent", merge ?? null));
  const read = useCallback((t: string) => readColorEntry(pasted(t), book), [book]);
  /** A plain hex keeps how much of it shows: only one that says so changes that. */
  const typed = useLatest((v: string) => put(v && a < 100 && !v.includes("(") && (readColor(v)?.a ?? 0) === 1 ? withPart(v, a / 100, book) : v, null));
  const make = useLatest((name: string): string | null => {
    const token = tokenName(name);
    if (!token) return "A name";
    if (desk.ed().doc.tokens.some((t) => t.name === token)) return "That name is taken";
    const grab = desk.grab();
    desk.edit("New token", (doc) => setToken(doc, { name: token, value: css, kind: "color" }));
    put(`var(${token})`, null, hex);
    grab.end();
    desk.tell(`${token} made`);
    return null;
  });
  const paste = (e: ClipboardEvent) => {
    // In a field it is that field's to read.
    if ((e.target as Element).closest("input")) return;
    const v = readColorEntry(pasted(e.clipboardData.getData("text")), book);
    if (!v) return;
    e.preventDefault();
    turn.current++;
    put(v, null);
  };
  const paint = (v: string) => ({ "--dz-paint": ((x) => (x ? toHex(x) : "transparent"))(readColor(v, book)) }) as CSSProperties;
  return (
    <div className="dzc" onPaste={paste}>
      <ColorPickerPanel
        className="dz-picker"
        alpha
        value={hex}
        onValueChange={slid}
        // Each press is a drag of its own, and one step to undo.
        onPointerDownCapture={() => {
          turn.current++;
          const grab = desk.grab();
          const end = (e: Event) => {
            // The window's own blur, not a field's on its way up.
            if (e.type === "blur" && e.target !== window) return;
            for (const e of ["pointerup", "pointercancel", "blur"]) window.removeEventListener(e, end, true);
            // After the click that follows, which is part of the same press.
            window.setTimeout(grab.end);
          };
          for (const e of ["pointerup", "pointercancel", "blur"]) window.addEventListener(e, end, true);
        }}
      />
      <div className="dzc-line">
        <span className="dzc-both">
          <Tooltip content="As it was">
            <button type="button" aria-label="Back to the colour it was" className="dzc-half" style={paint(was.css)} onClick={() => (turn.current++, put(was.set ? was.css : "", null, was.css && readColor(was.css, book) ? toHex(readColor(was.css, book)!) : undefined))} />
          </Tooltip>
          <span className="dzc-half" style={paint(css)} />
        </span>
        <Select size="sm" aria-label="How the colour is written" options={NOTATIONS} value={how} onChange={(v) => (setHow(v as Notation), keep(HOW_KEY, v))} />
        {canPick() && (
          <Tooltip content="From the screen">
            <IconButton size="sm" title="" label="From the screen" icon={<PipetteIcon size={14} strokeWidth={1.6} />} onClick={() => void pickFromScreen().then((x) => x && (turn.current++, put(writeColor(readColor(x)!, how), null, x)))} />
          </Tooltip>
        )}
      </div>
      <Parts css={css} how={how} a={a} read={read} typed={typed} see={see} put={put} sent={sent.current} />
      {sees && <Reads css={css} sees={sees} fix={(v) => (turn.current++, put(writeColor(readColor(v)!, how), null, v))} />}
      <Tokens book={book} css={css} pick={pick} make={make} />
      {there.length > 0 && (
        <Group title="On this page">
          <Dabs name="On this page" list={there} now={css} pick={pick} />
        </Group>
      )}
      {recent.length > 0 && (
        <Group title="Recent">
          <Dabs name="Recent" list={recent} now={css} pick={pick} />
        </Group>
      )}
    </div>
  );
}
/** How much the token itself lets through. */
const base = (css: string, book: TokenBook): number => ((c, part) => (c && part ? Math.max(0.01, c.a / part) : 1))(readColor(css, book), partOf(css, book));

type Put = (v: string, merge: string | null, meant?: string, parts?: { how: Space; parts: number[] }) => void;
/** The colour's parts, a field each, and how much of it shows. */
function Parts({ css, how, a, read, typed, see, put, sent }: { css: string; how: Notation; a: number; read: (t: string) => string | null; typed: (v: string) => void; see: (n: number | null, merge?: string) => void; put: Put; sent: { css: string; how?: Space; parts?: number[] } }) {
  const book = useBook();
  const id = useId();
  const c = readColor(css, book) ?? { r: 255, g: 255, b: 255, a: 1 };
  const alpha = <NumField label="See-through" value={a} prefix="A" unit="%" save={see} />;
  if (how === "css" || how === "hex")
    return (
      <div className="dzc-parts" data-how={how}>
        <div className="dz-field">
          <Entry id={id} label={how === "css" ? "CSS colour" : "Hex colour"} text={how === "css" ? css : css ? toHex({ ...c, a: 1 }).slice(1).toUpperCase() : ""} prefix={how === "hex" ? <span className="dz-mark">#</span> : undefined} wrong="That is not a colour, so it was put back" read={read} save={typed} />
        </div>
        {how === "hex" && alpha}
      </div>
    );
  const parts = sent.css === css && sent.how === how && sent.parts ? sent.parts : (saidParts(css, how) ?? partsOf(c, how));
  return (
    <div className="dzc-parts" data-how={how}>
      {PARTS[how].map((p, i) => (
        <NumField
          key={`${how}${p.mark}`}
          label={p.name}
          prefix={p.mark}
          value={parts[i]!}
          max={p.max}
          step={p.step}
          save={(n, merge) => {
            const next = parts.map((x, j) => (j === i ? Math.min(p.max, Math.max(0, n ?? 0)) : x));
            put(writeParts(next, c.a, how), merge ?? null, undefined, { how, parts: next });
          }}
        />
      ))}
      {alpha}
    </div>
  );
}
