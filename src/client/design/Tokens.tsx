/**
 * The left panel's Tokens tab: the design's own colours, sizes and type by kind, to add, name, change, order and take out, and under
 * them the picked project's, which are read from its files and stay as they are there.
 *
 * What a token holds is said once (design-model.ts tokensCss), so a change is on the board as it is typed or picked. The steps and
 * what counts as a name or a value are in left-tokens.ts.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  ALargeSmallIcon, ArrowDownIcon, ArrowUpIcon, CopyIcon, CopyPlusIcon, EllipsisIcon, MonitorIcon, MoveHorizontalIcon, PencilIcon, PlusIcon, RulerIcon, SearchIcon, SquareDashedIcon, SwatchBookIcon,
  Trash2Icon, TypeIcon, VariableIcon, BoldIcon, BlendIcon, CaseSensitiveIcon, SquareRoundCornerIcon, BetweenHorizontalStartIcon,
} from "lucide-react";
import type { DesignToken, TokenKind } from "../../design-model.js";
import { Button } from "@/components/affect/button";
import { ColorPickerPanel } from "@/components/affect/color-picker";
import { ContextMenu, type ContextMenuItem } from "@/components/affect/context-menu";
import { DropdownMenu } from "@/components/affect/dropdown-menu";
import { EmptyState } from "@/components/affect/empty-state";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { ScrollArea } from "@/components/affect/scroll-area";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import { shortcut } from "../Shortcuts.js";
import { ConfirmDialog, type Confirmation } from "../ui.js";
import { copyText } from "../work-kit.js";
import { Swatch } from "./inspect-color.js";
import { Field } from "./left-field.js";
import { useStyleList } from "./left-styles.js";
import { inStyle } from "./type-styles.js";
import { bookOf, readColor, resolveVars, showColor, toHex, tokenLabel, type TokenBook } from "./inspect-values.js";
import { addToken, byKind, changeToken, copyToken, cssOf, dropToken, freshName, KIND_ORDER, KINDS, placeToken, readName, readValue, sayValue, usesOf } from "./left-tokens.js";
import { matches } from "./starters.js";
import type { PanelProps } from "./types.js";
import "./left.css";

/** The left panel has a Tokens tab (DesignPage.tsx). */
export const TOKENS_ON: boolean = true;

const icon = { size: 16, strokeWidth: 1.5 } as const;
const KIND_ICONS: Record<TokenKind, ReactNode> = {
  color: <SwatchBookIcon {...icon} />,
  text: <ALargeSmallIcon {...icon} />,
  font: <TypeIcon {...icon} />,
  weight: <BoldIcon {...icon} />,
  leading: <BetweenHorizontalStartIcon {...icon} />,
  tracking: <CaseSensitiveIcon {...icon} />,
  space: <MoveHorizontalIcon {...icon} />,
  size: <RulerIcon {...icon} />,
  radius: <SquareRoundCornerIcon {...icon} />,
  shadow: <SquareDashedIcon {...icon} />,
  opacity: <BlendIcon {...icon} />,
  screen: <MonitorIcon {...icon} />,
  other: <VariableIcon {...icon} />,
};
/** A folder's own name, whichever way its path leans. */
const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
const rowOf = (home: Element | null | undefined, name: string) => home?.querySelector<HTMLElement>(`[data-token="${name}"] .dz-tok__open`);

export function Tokens({ ed }: PanelProps) {
  const now = useRef(ed);
  now.current = ed;
  const home = useRef<HTMLDivElement>(null);
  const { doc } = ed;
  const [q, setQ] = useState("");
  /** The one whose card is open, and whether its name is to be typed first. */
  const [open, setOpen] = useState<{ name: string; fresh?: true } | null>(null);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  /** The row to take the focus once it is drawn. */
  const then = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (then.current) rowOf(home.current, then.current)?.focus();
    then.current = null;
  });

  const book = bookOf(doc.tokens);
  const [own, theirs] = useMemo(() => {
    // What a type style is made of is listed as that style.
    const loose = doc.tokens.filter((t) => !inStyle(doc.tokens, t.name));
    const seen = q.trim() ? loose.filter((t) => matches(q, tokenLabel(t.name), t.value, KINDS[t.kind].title)) : loose;
    return [byKind(seen.filter((t) => t.own)), byKind(seen.filter((t) => !t.own))];
  }, [doc.tokens, q]);
  const styles = useStyleList(now, book, q, setConfirm);
  const mine = doc.tokens.filter((t) => t.own);
  const found = doc.tokens.length > mine.length;

  const add = useCallback((kind: TokenKind) => {
    const ed = now.current;
    const name = freshName(ed.doc.tokens, KINDS[kind].name);
    setQ("");
    ed.edit(`adding ${KINDS[kind].one}`, (d) => addToken(d, kind, name));
    setOpen({ name, fresh: true });
  }, []);
  const act = useMemo(() => {
    const label = (t: DesignToken) => tokenLabel(t.name);
    const move = (t: DesignToken, by: 1 | -1) => {
      const ed = now.current;
      const list = ed.doc.tokens.filter((x) => x.own && x.kind === t.kind);
      const to = list[list.findIndex((x) => x.name === t.name) + by];
      if (!to) return;
      then.current = t.name;
      ed.edit(`moving ${label(t)}`, (d) => placeToken(d, t.name, to.name, by > 0));
    };
    const drop = (t: DesignToken) => {
      const ed = now.current;
      const list = ed.doc.tokens.filter((x) => x.own && x.kind === t.kind);
      const i = list.findIndex((x) => x.name === t.name);
      const go = () => {
        then.current = (list[i + 1] ?? list[i - 1])?.name ?? null;
        setOpen(null);
        now.current.edit(`deleting ${label(t)}`, (d) => dropToken(d, t.name));
      };
      const uses = usesOf(ed.doc, t.name);
      if (!uses) return go();
      setConfirm({ title: `Delete “${label(t)}”?`, body: `${uses === 1 ? "1 thing uses" : `${uses} things use`} it. ${uses === 1 ? "It keeps" : "They keep"} the look ${uses === 1 ? "it has" : "they have"}.`, action: "Delete", onConfirm: go });
    };
    const twin = (t: DesignToken) => {
      const made = copyToken(now.current.doc, t.name);
      now.current.edit(`copying ${label(t)}`, (d) => copyToken(d, t.name).doc);
      setOpen({ name: made.name, fresh: true });
    };
    const place = (name: string, by: string, after: boolean) => {
      then.current = name;
      now.current.edit(`moving ${tokenLabel(name)}`, (d) => placeToken(d, name, by, after));
    };
    return { move, drop, twin, place, open: (name: string) => setOpen((was) => (was?.name === name ? null : { name })), close: () => setOpen(null) };
  }, []);
  /** One row's menu, from its button, a right click, or the menu key. */
  const menuOf = useCallback(
    (name: string | undefined): ContextMenuItem[] => {
      const { tokens } = now.current.doc;
      const t = tokens.find((x) => x.name === name);
      if (!t) return [];
      const copy: ContextMenuItem[] = [
        { label: "Duplicate", icon: <CopyPlusIcon {...icon} />, onSelect: () => act.twin(t) },
        { label: "Copy variable", icon: <CopyIcon {...icon} />, onSelect: () => copyText(`var(${t.name})`, "Variable copied") },
      ];
      if (!t.own) return copy;
      const list = tokens.filter((x) => x.own && x.kind === t.kind);
      const i = list.indexOf(t);
      return [
        { label: "Edit", icon: <PencilIcon {...icon} />, onSelect: () => setOpen({ name: t.name }) },
        ...copy,
        ...(list.length > 1
          ? [
              { label: "Move up", icon: <ArrowUpIcon {...icon} />, shortcut: shortcut("⌥↑"), divider: true, disabled: i === 0, onSelect: () => act.move(t, -1) },
              { label: "Move down", icon: <ArrowDownIcon {...icon} />, shortcut: shortcut("⌥↓"), disabled: i === list.length - 1, onSelect: () => act.move(t, 1) },
            ]
          : []),
        { label: "Delete", icon: <Trash2Icon {...icon} />, danger: true, divider: true, onSelect: () => act.drop(t) },
      ];
    },
    [act],
  );
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const t = doc.tokens.find((x) => x.name === (e.target as HTMLElement).closest<HTMLElement>("[data-token]")?.dataset.token);
    if (!t?.own || e.defaultPrevented || !(e.target as HTMLElement).matches(".dz-tok__open") || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) act.move(t, e.key === "ArrowUp" ? -1 : 1);
    else if (!e.altKey && (e.key === "Delete" || e.key === "Backspace")) act.drop(t);
    else if (!e.altKey && e.key === "F2") setOpen({ name: t.name, fresh: true });
    else if (!e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const all = [...(home.current?.querySelectorAll<HTMLElement>(".dz-tok__open") ?? [])];
      all[all.indexOf(e.target as HTMLElement) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const kinds = [{ ...styles.adding, onSelect: () => (setQ(""), styles.adding.onSelect()) }, ...KIND_ORDER.map((k, i) => ({ label: KINDS[k].title, icon: KIND_ICONS[k], divider: i === 0, onSelect: () => add(k) }))];
  const sheet = (list: DesignToken[]) => () => copyText(cssOf(list), "CSS copied");
  const adding = (trigger: Parameters<typeof DropdownMenu>[0]["trigger"]) => <DropdownMenu align="end" aria-label="Add a token" width={196} items={kinds} trigger={trigger} />;
  return (
    <div className="dz-parts dz-toks" ref={home} onKeyDown={onKeyDown}>
      {!doc.tokens.length ? (
        <div className="dz-toks__empty">
          <EmptyState bare icon={<SwatchBookIcon {...icon} />} title="No tokens yet" action={adding(({ triggerProps }) => <Button size="sm" variant="secondary" {...triggerProps}>Add a token</Button>)} />
        </div>
      ) : (
        <>
      <div className="dz-toks__bar">
        <TextField
          size="sm"
          aria-label="Search tokens"
          placeholder="Search"
          prefix={<SearchIcon size={14} strokeWidth={1.75} />}
          clearable
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {adding(({ open, triggerProps }) => (
          <Tooltip content="Add a token" disabled={open}>
            <IconButton title="" label="Add a token" icon={<PlusIcon size={16} strokeWidth={1.6} />} {...triggerProps} />
          </Tooltip>
        ))}
          <DropdownMenu
            align="end"
            aria-label="More"
            items={[
              ...(mine.length ? [{ label: "Copy as CSS", icon: <CopyIcon {...icon} />, onSelect: sheet(mine) }] : []),
              ...(found ? [{ label: mine.length ? "Copy the project’s as CSS" : "Copy as CSS", icon: <CopyIcon {...icon} />, onSelect: sheet(doc.tokens.filter((t) => !t.own)) }] : []),
            ]}
            trigger={({ open, triggerProps }) => (
              <Tooltip content="More" disabled={open}>
                <IconButton title="" label="More" icon={<EllipsisIcon size={16} strokeWidth={1.6} />} {...triggerProps} />
              </Tooltip>
            )}
          />
      </div>
        <ScrollArea className="dz-parts__scroll">
          <ContextMenu aria-label="Token" items={(el) => ((style) => (style ? styles.menu(style) : menuOf(el.closest<HTMLElement>("[data-token]")?.dataset.token)))(el.closest<HTMLElement>("[data-style]")?.dataset.style)}>
            <div className="dz-parts__in">
              {styles.own}
              {own.map(([kind, list]) => (
                <section key={kind} className="dz-parts__group" aria-label={KINDS[kind].title}>
                  <div className="dz-toks__head">
                    <h3 className="dz-parts__head">{KINDS[kind].title}</h3>
                    <Tooltip content={`Add ${KINDS[kind].one}`}>
                      <IconButton size="sm" title="" label={`Add ${KINDS[kind].one}`} icon={<PlusIcon size={14} strokeWidth={1.75} />} onClick={() => add(kind)} />
                    </Tooltip>
                  </div>
                  <OwnList list={list} still={!!q.trim()} place={act.place}>
                    {(t) => (
                      <>
                        <button type="button" className="dz-tok__open" aria-haspopup="dialog" aria-expanded={open?.name === t.name} onClick={() => act.open(t.name)}>
                          <Look t={t} book={book} />
                        </button>
                        <RowMenu name={t.name} items={menuOf} />
                        <Popover open={open?.name === t.name} side="right" align="start" offset={10} width={248} aria-label={tokenLabel(t.name)} onClose={act.close}>
                          {open?.name === t.name && <Card t={t} book={book} ed={now} fresh={!!open.fresh} renamed={(name) => setOpen((was) => (was?.name === t.name ? { name } : was))} />}
                        </Popover>
                      </>
                    )}
                  </OwnList>
                </section>
              ))}
              {(theirs.length > 0 || styles.theirs) && (
                <section className="dz-parts__group" aria-label={doc.folder ? `In ${baseName(doc.folder)}` : "From the project"}>
                  <h3 className="dz-parts__head dz-toks__of">{doc.folder ? `In ${baseName(doc.folder)}` : "From the project"}</h3>
                  {styles.theirs}
                  {theirs.map(([kind, list]) => (
                    <div key={kind} className="dz-toks__kind">
                      <h4>{KINDS[kind].title}</h4>
                      <ul className="dz-toks__list" aria-label={KINDS[kind].title}>
                        {list.map((t) => (
                          <li key={t.name} className="dz-tok" data-token={t.name}>
                            <span className="dz-tok__open" title={t.file ? `${t.value}\n${t.file}` : t.value}><Look t={t} book={book} /></span>
                            <RowMenu name={t.name} items={menuOf} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
              )}
              {!own.length && !theirs.length && !styles.any && <p className="dz-parts__none" role="status">Nothing called “{q.trim()}”</p>}
            </div>
          </ContextMenu>
        </ScrollArea>
        </>
      )}
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

const RowMenu = memo(function RowMenu({ name, items }: { name: string; items: (name: string) => ContextMenuItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      className="dz-tok__more"
      align="end"
      aria-label={tokenLabel(name)}
      open={open}
      onOpenChange={setOpen}
      items={open ? items(name) : []}
      trigger={({ triggerProps }) => <IconButton size="sm" title="" label={`More for ${tokenLabel(name)}`} icon={<EllipsisIcon size={14} strokeWidth={1.75} />} {...triggerProps} />}
    />
  );
});

/** What it looks like, what it is called and what it holds. */
const Look = memo(function Look({ t, book }: { t: DesignToken; book: TokenBook }) {
  const real = resolveVars(t.value, book) ?? t.value;
  const color = t.kind === "color" || (t.kind === "other" && readColor(t.value, book)) ? showColor(t.value, book) : null;
  return (
    <>
      <span className="dz-tok__mark" aria-hidden="true">
        {color ? (
          <Swatch paint={color.paint} />
        ) : t.kind === "font" || t.kind === "weight" ? (
          <span className="dz-tok__ag" style={(t.kind === "font" ? { fontFamily: real } : { fontWeight: real }) as CSSProperties}>Ag</span>
        ) : t.kind === "shadow" ? (
          <span className="dz-tok__shade" style={{ boxShadow: real }} />
        ) : (
          KIND_ICONS[t.kind]
        )}
      </span>
      <span className="dz-tok__name">{tokenLabel(t.name)}</span>
      <span className="dz-tok__value">{color ? color.text : sayValue(t.value)}</span>
    </>
  );
});

/** The design's own of one kind, which can be dragged into another order. While a search leaves some out, the order stays as it is. */
function OwnList({ list, still, place, children }: { list: DesignToken[]; still: boolean; place: (name: string, by: string, after: boolean) => void; children: (t: DesignToken) => ReactNode }) {
  const home = useRef<HTMLUListElement>(null);
  const line = useRef<HTMLLIElement>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    const el = (down.target as HTMLElement).closest<HTMLElement>(".dz-tok__open")?.closest<HTMLElement>("[data-token]");
    const ul = home.current;
    if (!el || !ul || still || list.length < 2 || down.button !== 0 || down.pointerType === "touch") return;
    const rows = [...ul.querySelectorAll<HTMLElement>("[data-token]")];
    let to: { by: string; after: boolean } | null = null;
    let on = false;
    const onMove = (e: PointerEvent) => {
      if (!on) {
        if (Math.abs(e.clientY - down.clientY) < 5) return;
        on = true;
        ul.dataset.dragging = "";
        el.dataset.held = "";
      }
      const boxes = rows.map((r) => r.getBoundingClientRect());
      const i = boxes.findIndex((b) => e.clientY < b.top + b.height / 2);
      const at = i < 0 ? rows.length : i;
      to = at < rows.length ? { by: rows[at]!.dataset.token!, after: false } : { by: rows.at(-1)!.dataset.token!, after: true };
      const y = (at < rows.length ? boxes[at]!.top : boxes.at(-1)!.bottom) - ul.getBoundingClientRect().top;
      if (line.current) {
        line.current.hidden = false;
        line.current.style.transform = `translateY(${y - 1}px)`;
      }
    };
    const end = () => {
      stop.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      for (const x of ["pointercancel", "blur"]) window.removeEventListener(x, end);
      window.removeEventListener("keydown", onKey, true);
      delete ul.dataset.dragging;
      delete el.dataset.held;
      if (line.current) line.current.hidden = true;
    };
    const onUp = () => {
      const was = on;
      end();
      if (!was) return;
      // The click that follows is the drag's, not a press on the row.
      const swallow = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      if (to) place(el.dataset.token!, to.by, to.after);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !on) return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    for (const x of ["pointercancel", "blur"]) window.addEventListener(x, end);
    window.addEventListener("keydown", onKey, true);
    stop.current = end;
  };
  return (
    <ul className="dz-toks__list" ref={home} onPointerDown={onPointerDown}>
      {/* By place, not by name: a row that is renamed is still that row, and its card stays open. */}
      {list.map((t, i) => <li key={i} className="dz-tok" data-token={t.name}>{children(t)}</li>)}
      <li ref={line} className="dz-toks__line" role="presentation" hidden />
    </ul>
  );
}

// ── Its card ──

/** What it is called and what it holds; a colour can be picked as well. */
function Card({ t, book, ed, fresh, renamed }: { t: DesignToken; book: TokenBook; ed: { current: PanelProps["ed"] }; fresh: boolean; renamed: (name: string) => void }) {
  const label = tokenLabel(t.name);
  const kind = KINDS[t.kind];
  /** Each press in the picker is a drag of its own, and one step to undo. */
  const turn = useRef(0);
  const change = (to: { name?: string; value?: string }, merge?: string): boolean => {
    const { doc, edit } = ed.current;
    if (changeToken(doc, t.name, to) === doc) return false;
    edit(to.name ? `naming ${tokenLabel(to.name)}` : `the token ${label}`, (d) => changeToken(d, t.name, to), merge ? { merge: `token-${t.name}-${merge}` } : undefined);
    return true;
  };
  const name = (typed: string): string | null => {
    const to = readName(typed);
    if (!to) return "Use letters or numbers";
    // The prefix isn't shown, so what is typed without it means the same one.
    const next = /^--(color|colour|clr)-/.exec(t.name)?.[0];
    const full = next && !typed.trim().startsWith("--") && !to.startsWith(next) ? next + to.slice(2) : to;
    if (full === t.name) return null;
    if (ed.current.doc.tokens.some((x) => x.name === full)) return "That name is taken";
    if (change({ name: full })) renamed(full);
    return null;
  };
  const value = (typed: string): string | null => {
    const to = readValue(typed, t.kind, book);
    if (to === null) return `That is not ${kind.one}`;
    if (to === t.value) return null;
    return change({ value: to }) ? null : "It would go by itself";
  };
  const c = t.kind === "color" ? readColor(t.value, book) : null;
  return (
    <div className="dz-tok__card">
      <Field label="Name" text={label} save={name} select={fresh} />
      <Field label="Value" text={t.kind === "color" ? showColor(t.value, book).text : sayValue(t.value)} save={value} />
      {t.kind === "color" && (
        <ColorPickerPanel className="dz-picker" alpha value={c && c.a > 0 ? toHex(c) : "#ffffff"} onValueChange={(hex) => change({ value: hex }, `pick${turn.current}`)} onPointerDownCapture={() => void turn.current++} />
      )}
    </div>
  );
}
