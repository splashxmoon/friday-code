/**
 * The font, in the right panel: typed, or picked from those lately used, the design's own, the project's and those really on this
 * computer, each shown in itself. Walking the list tries each on the board; Escape puts back what was there. One that isn't here is
 * said so, with what the board draws in its place.
 */
import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { TextField } from "@/components/affect/text-field";
import { walk, type DesignDoc } from "../../design-model.js";
import { nodeIn, setStyle } from "../../design-ops.js";
import { useBook, useDesk } from "./inspect-desk.js";
import { Entry, Row } from "./inspect-fields.js";
import { asDrawn, canListAll, familiesOf, hereNow, isHere, listAll, missing } from "./inspect-fonts.js";
import { fontLabel, patchFor, readVar, resolveVars, tokenLabel, type TokenBook } from "./inspect-values.js";

/** What every computer has under a plain name. */
const FONTS: readonly { label: string; css: string }[] = [
  { label: "System", css: "system-ui, sans-serif" },
  { label: "Serif", css: "Georgia, serif" },
  { label: "Mono", css: "ui-monospace, Menlo, Consolas, monospace" },
];
const isFamily = (v: string) => !/^[\d.]/.test(v);
const quoted = (name: string) => (/[^\w-]|^\d/.test(name) ? `"${name}"` : name);
/** A font as typed: one of ours or the project's by name, or any name with something to fall back on. */
export function readFont(text: string, book: TokenBook): string | null {
  const t = text.trim();
  if (!t) return "";
  const l = t.toLowerCase();
  const own = FONTS.find((f) => f.label.toLowerCase() === l);
  if (own) return own.css;
  const token = book.list.find((k) => k.kind === "font" && isFamily(k.value) && (k.name.toLowerCase() === l || fontLabel(`var(${k.name})`, book).toLowerCase() === l));
  if (token) return `var(${token.name})`;
  if (/^var\(--[\w-]+\)$/.test(t)) return t;
  if (!/^[\p{L}\p{N}\s"',.&_-]+$/u.test(t) || (t.split('"').length - 1) % 2 || (t.split("'").length - 1) % 2) return null;
  return t.includes(",") || /^["']/.test(t) ? t : `${quoted(t)}, sans-serif`;
}

// ── Lately used ──

const KEPT = "friday:design-fonts";
/** The last few that were picked, newest first, as CSS. Kept on this computer. */
function recent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x && x.length < 300).slice(0, 5) : [];
  } catch {
    return [];
  }
}
function used(css: string) {
  // A token is the design's own and is listed there; in another design it would be nothing.
  if (!css || readVar(css)) return;
  try {
    localStorage.setItem(KEPT, JSON.stringify([css, ...recent().filter((x) => x !== css)].slice(0, 5)));
  } catch {
    /* only not remembered */
  }
}
/** The fonts the design itself says, the most said first. */
export function fontsIn(doc: DesignDoc): string[] {
  const said = new Map<string, number>();
  const put = (v: string | undefined) => v && !readVar(v) && !/^(inherit|initial|unset|revert)$/i.test(v) && said.set(v, (said.get(v) ?? 0) + 1);
  for (const f of doc.frames) walk(f.root, (n) => (put(n.style["font-family"]), Object.values(n.states ?? {}).forEach((s) => put(s?.["font-family"]))));
  return [...said].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([css]) => css);
}

// ── The list ──

interface Option {
  css: string;
  label: string;
  aside?: string;
  /** The first of its group. */
  head?: string;
}
const firstOf = (css: string, book: TokenBook) => familiesOf(resolveVars(css, book) ?? css)[0]?.toLowerCase();
export function optionsOf(book: TokenBook, text: string, names: readonly string[], lately: readonly string[], here: readonly string[]): Option[] {
  const q = text.trim().toLowerCase();
  const fits = (o: Option) => !q || o.label.toLowerCase().includes(q) || !!o.aside?.toLowerCase().includes(q);
  const group = (head: string, list: Option[]) => list.filter(fits).map((o, i) => (i ? o : { ...o, head }));
  const seen = new Set<string | undefined>();
  /** Each font once among those used: under the first head it belongs to. */
  const once = (list: readonly string[]) => list.filter((css) => ((f) => !seen.has(f) && !!seen.add(f))(firstOf(css, book))).map((css): Option => ({ css, label: fontLabel(css, book), ...(missing(resolveVars(css, book) ?? "") ? { aside: "Not here" } : {}) }));
  const project = book.list
    // The font of a type style goes with that style.
    .filter((t) => t.kind === "font" && isFamily(t.value) && !/\w--/.test(t.name))
    .map((t): Option => {
      const css = `var(${t.name})`;
      const away = missing(resolveVars(css, book) ?? "");
      return { css, label: fontLabel(css, book), aside: away ? "Not here" : tokenLabel(t.name) };
    });
  const all = [
    ...group("Recent", once(lately)),
    ...group("In this design", once(here)),
    ...group("Project", project),
    ...group("Always here", FONTS.map((f) => ({ css: f.css, label: f.label }))),
    ...group("On this computer", names.map((n) => ({ css: `${quoted(n)}, sans-serif`, label: n }))),
  ];
  if (all.length || !q) return all;
  const typed = readFont(text, book);
  return typed ? [{ css: typed, label: text.trim(), aside: "Not here" }] : [];
}

function FontList({ css, pick }: { css: string; pick: (css: string) => void }) {
  const book = useBook();
  const desk = useDesk();
  const [text, setText] = useState("");
  const [names, setNames] = useState(hereNow);
  const [more, setMore] = useState(canListAll);
  const [lately] = useState(recent);
  const [here] = useState(() => fontsIn(desk.ed().doc));
  const q = useDeferredValue(text);
  const options = useMemo(() => optionsOf(book, q, names, lately, here), [book, q, names, lately, here]);
  const now = firstOf(css, book);
  /** The one it has: the first that is the same, as a font can be in the list more than once. */
  const has = useMemo(() => {
    const exact = options.findIndex((o) => o.css === css);
    return exact >= 0 || readVar(css) ? exact : options.findIndex((o) => !readVar(o.css) && firstOf(o.css, book) === now);
  }, [options, css, now, book]);
  const [at, setAt] = useState(() => Math.max(0, has));
  const on = Math.min(at, options.length - 1);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  /** The person is going through the list, with the pointer or the keys. Before that nothing is tried on. */
  const [walked, setWalked] = useState(false);
  const picked = walked ? options[on]?.css : undefined;
  useEffect(() => {
    if (!picked) return;
    const { state } = desk.ed();
    const ids = desk.target().nodes.map((n) => n.id);
    // Not each one that is only passed over.
    const t = window.setTimeout(
      () =>
        desk.ed().preview((doc) =>
          ids.reduce((d, id) => {
            const n = nodeIn(d, id);
            return n ? setStyle(d, [id], patchFor(state ? (n.states?.[state] ?? {}) : n.style, { "font-family": picked }), state) : d;
          }, doc),
        ),
      70,
    );
    return () => window.clearTimeout(t);
  }, [picked, desk]);
  const leave = useCallback(() => (setWalked(false), desk.ed().preview(null)), [desk]);
  useEffect(() => () => desk.ed().preview(null), [desk]);
  useEffect(() => void list.current?.querySelector(`[data-i="${on}"]`)?.scrollIntoView({ block: "nearest" }), [on, names]);
  const press = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (by) {
      e.preventDefault();
      setAt(Math.max(0, Math.min(options.length - 1, on + by)));
      setWalked(true);
    } else if (e.key === "Enter" && options[on] && !e.nativeEvent.isComposing) {
      e.preventDefault();
      pick(options[on].css);
    }
  };
  return (
    <div className="dzi-fonts">
      <TextField
        size="sm"
        aria-label="Search fonts"
        placeholder="Search fonts"
        role="combobox"
        aria-expanded
        aria-controls={id}
        aria-activedescendant={options[on] ? `${id}-${on}` : undefined}
        value={text}
        onChange={(e) => (setText(e.target.value), setAt(0), leave())}
        onKeyDown={press}
      />
      <div ref={list} id={id} role="listbox" aria-label="Fonts" className="dzi-fonts__list" onPointerLeave={leave}>
        {options.map((o, i) => (
          <div key={`${o.css}${i}`} role="presentation">
            {o.head && <div className="dzi-fonts__head" role="presentation">{o.head}</div>}
            <div
              id={`${id}-${i}`}
              data-i={i}
              role="option"
              aria-selected={i === has}
              aria-label={o.label}
              data-on={i === on || undefined}
              className="dzi-fonts__one"
              onPointerMove={(e) => (e.movementX || e.movementY) && (i !== on || !walked) && (setAt(i), setWalked(true))}
              onClick={() => pick(o.css)}
            >
              <span style={{ fontFamily: asDrawn(resolveVars(o.css, book) ?? "") || undefined }}>{o.label}</span>
              {o.aside && <span className="dz-aside">{o.aside}</span>}
              {i === has && <CheckIcon size={14} strokeWidth={1.8} aria-hidden />}
            </div>
          </div>
        ))}
        {!options.length && <p className="dzi-fonts__none">No font of that name</p>}
      </div>
      {more && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void listAll().then((ok) => {
              setMore(false);
              if (ok) setNames(hereNow());
              else desk.ed().say("The list of fonts wasn't given. A font can still be typed by its name.");
            })
          }
        >
          Show every font on this computer
        </Button>
      )}
    </div>
  );
}

export const FontRow = memo(function FontRow({ css, set, mixed }: { css: string; set: boolean; mixed: boolean }) {
  const desk = useDesk();
  const book = useBook();
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const [off, setOff] = useState(14);
  const save = useCallback((v: string) => (used(v), desk.change("Font", { "font-family": v || null })), [desk]);
  const read = useCallback((t: string) => readFont(t, book), [book]);
  const show = useCallback(() => {
    const left = (el?: Element | null) => el?.getBoundingClientRect().left ?? 0;
    const panel = field.current?.closest(".dz-ins");
    if (panel) setOff(Math.max(14, left(field.current) - left(panel) + 10));
    setOpen((o) => !o);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const away = useMemo(() => (mixed || !css ? null : missing(resolveVars(css, book) ?? "")), [css, mixed, book]);
  const button = useMemo(
    () => <IconButton size="sm" title="" label="Fonts" aria-haspopup="dialog" aria-expanded={open} icon={<ChevronDownIcon size={14} strokeWidth={1.75} />} onClick={show} />,
    [open, show],
  );
  return (
    <Row label="Font">
      <div className="dz-field" ref={field}>
        <Entry label="Font" text={mixed ? "" : fontLabel(css, book)} quiet={!set} mixed={mixed} read={read} save={save} suffix={button} />
        <Popover open={open} anchor={field} side="left" align="start" offset={off} width={264} focusOnOpen aria-label="Fonts" onClose={close}>
          {open && <FontList css={mixed ? "" : css} pick={(v) => (desk.ed().preview(null), save(v), close())} />}
        </Popover>
      </div>
      {away && (
        <p className="dzi-note" role="status">
          {away.name} is not on this computer.{away.as && !/^(inherit|initial|unset)$/i.test(away.as) ? ` It shows as ${isHere(away.as) ? fontLabel(quoted(away.as), book) : away.as}.` : ""}
        </p>
      )}
    </Row>
  );
});
