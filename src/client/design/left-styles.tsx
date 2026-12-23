/** The design's type styles in the Tokens tab, over the tokens by kind: each drawn in itself, to open, name, copy, order and take out. */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon, BookTypeIcon, CopyIcon, CopyPlusIcon, EllipsisIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import type { ContextMenuItem } from "@/components/affect/context-menu";
import { DropdownMenu } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { Tooltip } from "@/components/affect/tooltip";
import { shortcut } from "../Shortcuts.js";
import type { Confirmation } from "../ui.js";
import { copyText } from "../work-kit.js";
import type { TokenBook } from "./inspect-values.js";
import { cssOf } from "./left-tokens.js";
import { matches } from "./starters.js";
import type { PanelProps } from "./types.js";
import { StyleForm, StyleSample } from "./type-style-form.js";
import { addStyle, copyStyle, dropStyle, freshStyle, moveStyle, sayStyle, styleNamed, stylesIn, styleTokens, styleUses, type TypeStyle } from "./type-styles.js";

const icon = { size: 16, strokeWidth: 1.5 } as const;
/** What a new one says until it is changed. */
const FIRST = { "font-family": "Inter, sans-serif", "font-weight": "600", "font-size": "24px", "line-height": "1.2", "letter-spacing": "-0.01em", "text-transform": "none" } as const;

/** `found`: words typed into the search, or none. */
export function useStyleList(now: { current: PanelProps["ed"] }, book: TokenBook, found: string, ask: (c: Confirmation) => void) {
  const [open, setOpen] = useState<{ name: string; fresh?: true } | null>(null);
  const { doc } = now.current;
  const styles = useMemo(() => stylesIn(doc.tokens).filter((s) => !found.trim() || matches(found, s.label, s.name, sayStyle(s, book), "Type styles")), [doc.tokens, found, book]);
  const home = useRef<HTMLUListElement>(null);
  const then = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (then.current) home.current?.querySelector<HTMLElement>(`[data-style="${then.current}"] .dz-tok__open`)?.focus();
    then.current = null;
  });
  const act = useMemo(() => {
    const own = () => stylesIn(now.current.doc.tokens).filter((s) => s.own);
    return {
      add() {
        const name = freshStyle(now.current.doc.tokens);
        now.current.edit("adding a type style", (d) => addStyle(d, name, FIRST));
        setOpen({ name, fresh: true });
      },
      move(s: TypeStyle, by: 1 | -1) {
        const list = own();
        const to = list[list.findIndex((x) => x.name === s.name) + by];
        if (!to) return;
        then.current = s.name;
        now.current.edit(`moving ${s.label}`, (d) => moveStyle(d, s.name, to.name, by > 0));
      },
      drop(s: TypeStyle) {
        const list = own();
        const i = list.findIndex((x) => x.name === s.name);
        const go = () => {
          then.current = (list[i + 1] ?? list[i - 1])?.name ?? null;
          setOpen(null);
          now.current.edit(`deleting ${s.label}`, (d) => dropStyle(d, s.name));
        };
        const uses = styleUses(now.current.doc, s.name);
        if (!uses) return go();
        ask({ title: `Delete “${s.label}”?`, body: `${uses === 1 ? "1 thing uses" : `${uses} things use`} it. ${uses === 1 ? "It keeps" : "They keep"} the look ${uses === 1 ? "it has" : "they have"}.`, action: "Delete", onConfirm: go });
      },
      twin(s: TypeStyle) {
        const made = copyStyle(now.current.doc, s.name);
        now.current.edit(`copying ${s.label}`, (d) => copyStyle(d, s.name).doc);
        setOpen({ name: made.name, fresh: true });
      },
    };
  }, [now, ask]);
  const menu = useCallback(
    (name: string | undefined): ContextMenuItem[] => {
      const { tokens } = now.current.doc;
      const s = name && styleNamed(tokens, name);
      if (!s) return [];
      const copy: ContextMenuItem[] = [
        { label: "Duplicate", icon: <CopyPlusIcon {...icon} />, onSelect: () => act.twin(s) },
        { label: "Copy as CSS", icon: <CopyIcon {...icon} />, onSelect: () => copyText(cssOf(styleTokens(tokens, s.name)), "CSS copied") },
      ];
      if (!s.own) return copy;
      const list = stylesIn(tokens).filter((x) => x.own);
      const i = list.indexOf(s);
      return [
        { label: "Edit", icon: <PencilIcon {...icon} />, onSelect: () => setOpen({ name: s.name }) },
        ...copy,
        ...(list.length > 1
          ? [
              { label: "Move up", icon: <ArrowUpIcon {...icon} />, shortcut: shortcut("⌥↑"), divider: true, disabled: i === 0, onSelect: () => act.move(s, -1) },
              { label: "Move down", icon: <ArrowDownIcon {...icon} />, shortcut: shortcut("⌥↓"), disabled: i === list.length - 1, onSelect: () => act.move(s, 1) },
            ]
          : []),
        { label: "Delete", icon: <Trash2Icon {...icon} />, danger: true, divider: true, onSelect: () => act.drop(s) },
      ];
    },
    [now, act],
  );
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const el = e.target as HTMLElement;
    const s = styleNamed(doc.tokens, el.closest<HTMLElement>("[data-style]")?.dataset.style ?? "");
    if (!s?.own || !el.matches(".dz-tok__open") || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) act.move(s, e.key === "ArrowUp" ? -1 : 1);
    else if (!e.altKey && (e.key === "Delete" || e.key === "Backspace")) act.drop(s);
    else if (!e.altKey && e.key === "F2") setOpen({ name: s.name, fresh: true });
    else if (!e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const all = [...(el.closest(".dz-toks")?.querySelectorAll<HTMLElement>(".dz-tok__open") ?? [])];
      all[all.indexOf(el) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const row = (s: TypeStyle, i: number): ReactNode => {
    const look = (
      <>
        <StyleSample style={s} book={book} text={s.label} most={18} />
        <span className="dz-tok__value">{sayStyle(s, book)}</span>
      </>
    );
    return (
      <li key={s.own ? i : s.name} className="dz-tok dzt-tok" data-style={s.name}>
        {s.own ? (
          <button type="button" className="dz-tok__open" aria-haspopup="dialog" aria-expanded={open?.name === s.name} aria-label={`${s.label}, ${sayStyle(s, book)}`} onClick={() => setOpen((was) => (was?.name === s.name ? null : { name: s.name }))}>
            {look}
          </button>
        ) : (
          <span className="dz-tok__open" title={s.file}>{look}</span>
        )}
        <StyleMenu label={s.label} items={() => menu(s.name)} />
        {s.own && (
          <Popover open={open?.name === s.name} side="right" align="start" offset={10} width={264} aria-label={s.label} onClose={() => setOpen(null)}>
            {open?.name === s.name && <StyleForm ed={now} name={s.name} book={book} fresh={!!open.fresh} renamed={(name) => setOpen((was) => (was?.name === s.name ? { name } : was))} />}
          </Popover>
        )}
      </li>
    );
  };
  const own = styles.filter((s) => s.own);
  const theirs = styles.filter((s) => !s.own);
  return {
    menu,
    any: styles.length > 0,
    /** For the menu that adds a token. */
    adding: { label: "Type style", icon: <BookTypeIcon {...icon} />, onSelect: act.add },
    own: own.length > 0 && (
      <section className="dz-parts__group" aria-label="Type styles" onKeyDown={onKeyDown}>
        <div className="dz-toks__head">
          <h3 className="dz-parts__head">Type styles</h3>
          <Tooltip content="Add a type style">
            <IconButton size="sm" title="" label="Add a type style" icon={<PlusIcon size={14} strokeWidth={1.75} />} onClick={act.add} />
          </Tooltip>
        </div>
        <ul className="dz-toks__list" ref={home}>{own.map(row)}</ul>
      </section>
    ),
    theirs: theirs.length > 0 && (
      <div className="dz-toks__kind">
        <h4>Type styles</h4>
        <ul className="dz-toks__list" aria-label="Type styles">{theirs.map(row)}</ul>
      </div>
    ),
  };
}

function StyleMenu({ label, items }: { label: string; items: () => ContextMenuItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      className="dz-tok__more"
      align="end"
      aria-label={label}
      open={open}
      onOpenChange={setOpen}
      items={open ? items() : []}
      trigger={({ triggerProps }) => <IconButton size="sm" title="" label={`More for ${label}`} icon={<EllipsisIcon size={14} strokeWidth={1.75} />} {...triggerProps} />}
    />
  );
}
