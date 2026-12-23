/** A frame's size by name: a button that says what it is now, and in a card all the screens, papers and pictures there are, searched. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CheckIcon } from "lucide-react";
import { TextField } from "@/components/affect/text-field";
import { Opener } from "./inspect-stack.js";
import { screenOf, screensFor, sizeIn } from "./screens.js";

/** What was picked for a frame last, for two that are of one size: a slide and a large screen. */
const picked = new Map<string, string>();
const says = (w: number | null, h: number | null, id: string): string => {
  if (w === null && h === null) return "As big as what is in it";
  const s = screenOf(w, h, picked.get(id));
  return s ? (s.turned ? `${s.screen.name}, on its side` : s.screen.name) : "Its own size";
};

interface Row {
  label: string;
  aside: string;
  head?: string;
  on: boolean;
  w: number | null;
  h: number | null;
}
function ScreenList({ id, w, h, pick }: { id: string; w: number | null; h: number | null; pick: (w: number | null, h: number | null) => void }) {
  const [text, setText] = useState("");
  const rows = useMemo<Row[]>(() => {
    const now = screenOf(w, h, picked.get(id));
    let of = "";
    const typed = sizeIn(text);
    const found = screensFor(text).map((s): Row => ({ label: s.name, aside: `${s.w} × ${s.h}`, on: !!now && !now.turned && now.screen === s, w: s.w, h: s.h, ...(s.of !== of ? { head: (of = s.of) } : {}) }));
    return [
      ...(text.trim() ? [] : [{ label: "As big as what is in it", aside: "", on: w === null && h === null, w: null, h: null }]),
      ...(typed && !found.length ? [{ label: "This size", aside: `${typed.w} × ${typed.h}`, on: false, w: typed.w, h: typed.h }] : []),
      ...found,
    ];
  }, [text, w, h, id]);
  const [at, setAt] = useState(() => Math.max(0, rows.findIndex((r) => r.on)));
  const on = Math.min(at, rows.length - 1);
  const list = useRef<HTMLDivElement>(null);
  const own = useId();
  useEffect(() => void list.current?.querySelector(`[data-i="${on}"]`)?.scrollIntoView({ block: "nearest" }), [on]);
  const go = (r: Row) => {
    if (r.w) picked.set(id, r.label);
    pick(r.w, r.h);
  };
  const press = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (by) e.preventDefault(), setAt(Math.max(0, Math.min(rows.length - 1, on + by)));
    else if (e.key === "Enter" && rows[on] && !e.nativeEvent.isComposing) e.preventDefault(), go(rows[on]);
  };
  return (
    <div className="dzi-fonts">
      <TextField size="sm" aria-label="Search sizes" placeholder="Search, or type 390 x 844" role="combobox" aria-expanded aria-controls={own} aria-activedescendant={rows[on] ? `${own}-${on}` : undefined} value={text} onChange={(e) => (setText(e.target.value), setAt(0))} onKeyDown={press} />
      <div ref={list} id={own} role="listbox" aria-label="Sizes" className="dzi-fonts__list">
        {rows.map((r, i) => (
          <div key={r.label + r.aside} role="presentation">
            {r.head && <div className="dzi-fonts__head" role="presentation">{r.head}</div>}
            <div id={`${own}-${i}`} data-i={i} role="option" aria-selected={r.on} aria-label={`${r.label} ${r.aside}`.trim()} data-on={i === on || undefined} className="dzi-fonts__one dzp-size" onPointerMove={() => i !== on && setAt(i)} onClick={() => go(r)}>
              <span>{r.label}</span>
              {r.aside && <span className="dz-aside">{r.aside}</span>}
              {r.on && <CheckIcon size={14} strokeWidth={1.8} aria-hidden />}
            </div>
          </div>
        ))}
        {!rows.length && <p className="dzi-fonts__none">No size by that name</p>}
      </div>
    </div>
  );
}
export const ScreenPick = ({ id, w, h, mixed, pick }: { id: string; w: number | null; h: number | null; mixed?: boolean; pick: (w: number | null, h: number | null) => void }) => (
  <Opener label="Screen" text={mixed ? "Mixed" : says(w, h, id)} quiet={!!mixed}>
    {() => <ScreenList id={id} w={w} h={h} pick={pick} />}
  </Opener>
);
