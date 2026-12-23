/**
 * The top of the right panel: what is selected in plain words, a field that finds any control by its name or a word like it, and the
 * few things most done to it. For several, a section to change what they are called and what they say, all at once.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ComponentIcon, LayoutPanelLeftIcon, PaintbrushIcon, PipetteIcon, SearchIcon, SquareStackIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import { isTextNode, textOf, type DesignDoc } from "../../design-model.js";
import { setFlags } from "../../design-ops.js";
import { runCommand } from "./commands.js";
import { FIND_ID, findIn, goToSpot, setFinding, spotsIn, type Spot } from "./find.js";
import { useDesk, type Target } from "./inspect-desk.js";
import { Entry, FieldMenu, Row, Section } from "./inspect-fields.js";
import { folderName } from "./inspect-frame.js";
import { keysOn } from "./keys.js";
import { rowName } from "./Layers.js";
import { canMake, makeOf } from "./left-parts.js";
import { ALIKE_NAMES, alike, alikeBy, callThem, copiedLook, numberThem, onCopied, PART_NAMES, partsOf, putLook, saysOf, sayWords, takeLook, type Part } from "./many.js";
import type { DesignEditor } from "./types.js";
import "./inspect-head.css";

/** What is selected, and the file it stands for: pressed, the file's path is copied. */
export function Head({ target, doc, say }: { target: Target; doc: DesignDoc; say: DesignEditor["say"] }) {
  const { nodes, whole, frame } = target;
  const one = nodes.length === 1 ? nodes[0]! : null;
  const name = !nodes.length ? doc.name || "Design" : nodes.length > 1 ? `${nodes.length} selected` : whole ? frame!.name : rowName(one!);
  const from = one?.from;
  const file = from?.file;
  const kind = from?.from === "affectui" ? "affectUI" : !nodes.length ? "" : whole ? (one ? "Frame" : `${nodes.length} frames`) : saysOf(nodes);
  return (
    <div className="dz-ins-head">
      <h2>{name}</h2>
      {file ? (
        <Tooltip content={file}>
          <Button size="sm" variant="ghost" aria-label={`Copy the path of ${file}`} onClick={() => void navigator.clipboard.writeText(file).then(() => say("Path copied"), () => say("It could not be copied", { tone: "bad" }))}>
            {folderName(file)}
          </Button>
        </Tooltip>
      ) : (
        <span className="dzq-kind">{kind.toLowerCase() === name.toLowerCase() ? "" : kind}</span>
      )}
    </div>
  );
}

// ── Finding a control ──

function Finder({ toDesign }: { toDesign: () => void }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [spots, setSpots] = useState<Spot[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const found = useMemo(() => findIn(spots, text), [spots, text]);
  const on = Math.min(at, found.length - 1);
  const open = !!text.trim();
  // The folded rows are drawn first, then the panel is read once for this search.
  useEffect(() => {
    if (!open) return setSpots([]);
    toDesign();
    setFinding(true);
    const t = requestAnimationFrame(() => {
      const panel = box.current?.closest(".dz-ins")?.querySelector(".dz-ins-body");
      if (panel) setSpots(spotsIn(panel));
    });
    return () => cancelAnimationFrame(t);
  }, [open, toDesign]);
  useEffect(() => () => setFinding(false), []);
  /** Return pressed before the panel was read, as after a paste: gone to as soon as it has been. */
  const soon = useRef(false);
  useEffect(() => {
    if (!soon.current || !spots.length) return;
    soon.current = false;
    if (found[0]) go(found[0]);
  });
  const close = useCallback(() => (setText(""), setAt(0), setFinding(false)), []);
  const go = (s: Spot) => {
    setText("");
    setAt(0);
    goToSpot(s);
  };
  const press = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by && found.length) {
      e.preventDefault();
      setAt((on + by + found.length) % found.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (found[on]) go(found[on]);
      else soon.current = open && !spots.length;
    } else if (e.key === "Escape" && text) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  return (
    <div className="dzq-find" ref={box}>
      <TextField
        id={FIND_ID}
        size="sm"
        aria-label="Find a control"
        placeholder="Find"
        role="combobox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={found[on] ? `${id}-${on}` : undefined}
        autoComplete="off"
        spellCheck={false}
        prefix={<SearchIcon size={13} strokeWidth={1.7} aria-hidden />}
        style={{ minWidth: 0 }}
        value={text}
        onChange={(e) => ((soon.current = false), setText(e.target.value), setAt(0))}
        onKeyDown={press}
      />
      <Popover open={open} anchor={box} side="bottom" align="start" offset={6} width={244} focusOnOpen={false} aria-label="Controls found" onClose={close}>
        {open && (
          <div id={id} role="listbox" aria-label="Controls" className="dzq-found">
            {found.map((s, i) => (
              <div key={`${s.where}${s.label}${i}`} id={`${id}-${i}`} role="option" aria-selected={i === on} data-on={i === on || undefined} onPointerMove={() => i !== on && setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => go(s)}>
                <span>{s.add ? `Add ${s.label.toLowerCase()}` : s.label}</span>
                {s.where && <span>{s.where}</span>}
              </div>
            ))}
            {!found.length && spots.length > 0 && <p>Nothing by that name here</p>}
          </div>
        )}
      </Popover>
    </div>
  );
}

// ── The few things most done ──

const icon = { size: 15, strokeWidth: 1.6 } as const;
const Act = ({ label, keys, off, icon, go }: { label: string; keys?: string | undefined; off?: string | false; icon: ReactNode; go: () => void }) => (
  <Tooltip content={off || (keys ? `${label}  ${keys}` : label)}>
    <IconButton size="sm" title="" label={off ? `${label}. ${off}` : label} aria-disabled={!!off || undefined} icon={icon} onClick={() => off || go()} />
  </Tooltip>
);
function Menu({ label, off, icon, items }: { label: string; off?: string | false; icon: ReactNode; items: () => DropdownMenuItem[] }) {
  const [open, setOpen] = useState(false);
  if (off) return <Act label={label} off={off} icon={icon} go={() => {}} />;
  return (
    <DropdownMenu
      align="end"
      width={204}
      aria-label={label}
      open={open}
      onOpenChange={setOpen}
      items={open ? items() : []}
      trigger={({ triggerProps }) => (
        <Tooltip content={label} disabled={open}>
          <IconButton size="sm" title="" label={label} icon={icon} {...triggerProps} />
        </Tooltip>
      )}
    />
  );
}
/** What was copied here with Copy properties: the same object until another look is. */
function useCopied() {
  const [now, set] = useState(copiedLook);
  useEffect(() => (set(copiedLook()), onCopied(() => set(copiedLook()))), []);
  return now;
}
export function Quick({ ed, target, toDesign }: { ed: DesignEditor; target: Target; toDesign: () => void }) {
  const desk = useDesk();
  const look = useCopied();
  const { nodes, whole } = target;
  const ids = () => desk.target().nodes.map((n) => n.id);
  const paste = (parts: Part[] | null) => ((c) => c && desk.ed().edit("pasting a look", (d) => putLook(d, ids(), c, parts, desk.ed().state)))(copiedLook());
  const pasteItems = (): DropdownMenuItem[] => [
    { label: "All of it", shortcut: keysOn("pasteLook"), onSelect: () => paste(null) },
    ...partsOf(copiedLook()!).map((p, i) => ({ label: PART_NAMES[p], divider: i === 0, onSelect: () => paste([p]) })),
  ];
  const alikeItems = (): DropdownMenuItem[] => {
    const { doc } = desk.ed();
    const mine = ids();
    const by = alikeBy(doc, mine);
    return by.map((b) => {
      const all = alike(doc, mine, b);
      return { label: ALIKE_NAMES[b], description: all.length > mine.length ? `${all.length} in all` : "None but this", disabled: all.length <= mine.length, divider: b === "all", ...(b === "all" ? { shortcut: keysOn("selectAlike") } : {}), onSelect: () => desk.ed().select({ frame: desk.target().frame?.id ?? null, nodes: all }) };
    });
  };
  return (
    <div className="dzq">
      <Finder toDesign={toDesign} />
      <div className="dzq-acts" role="group" aria-label="Quick actions">
        {!whole && <Act label="Put in a layout" keys={keysOn("wrapFlex")} icon={<LayoutPanelLeftIcon {...icon} />} go={() => runCommand("wrapFlex")} />}
        <Act label="Make a component" keys={keysOn("makePart")} off={!canMake(ed.doc, ed.sel) && "It is one, or part of one"} icon={<ComponentIcon {...icon} />} go={() => makeOf(desk.ed())} />
        <Act label="Copy its look" keys={keysOn("copyLook")} off={nodes.length > 1 && "Pick just one to copy its look"} icon={<PipetteIcon {...icon} />} go={() => (takeLook(desk.target().nodes[0]!, desk.ed().state), desk.tell("Look copied"))} />
        <Menu label="Paste a look" off={!look && "Copy a look first"} icon={<PaintbrushIcon {...icon} />} items={pasteItems} />
        {!whole && <Menu label="Select alike" icon={<SquareStackIcon {...icon} />} items={alikeItems} />}
      </div>
    </div>
  );
}

// ── Several, by name and by what they say ──

const some = (t: string) => t.trim().slice(0, 4000) || null;
const CLIP = 60;
export function TogetherSection({ target }: { target: Target }) {
  const desk = useDesk();
  const { nodes, whole } = target;
  if (whole || nodes.length < 2) return null;
  const ids = nodes.map((n) => n.id);
  const names = nodes.map((n) => n.name ?? "");
  const words = nodes.every(isTextNode) ? nodes.map(textOf) : null;
  const name = (v: string, label = "Rename") => desk.edit(label, (d) => (v ? callThem(d, ids, v) : setFlags(d, ids, { name: "" })));
  const items = (): DropdownMenuItem[] => [
    { label: "Number them", description: "Or type # where the number goes", onSelect: () => desk.edit("Rename", (d) => numberThem(d, ids, rowName)) },
    { label: "Take their names off", disabled: names.every((n) => !n), onSelect: () => name("") },
  ];
  const mixed = (all: readonly string[]) => all.some((x) => x !== all[0]);
  return (
    <Section title="All of them">
      <Row label="Name">
        <div className="dz-field">
          <Entry label="Name of all of them" text={mixed(names) ? "" : names[0]!} mixed={mixed(names)} placeholder="Name them" read={some} save={(v) => name(v)} suffix={<FieldMenu label="Ways to name them" items={items} />} />
        </div>
      </Row>
      {words && (
        <Row label="Words">
          <div className="dz-field">
            <Entry label="Words of all of them" text={mixed(words) ? "" : words[0]!.slice(0, CLIP)} mixed={mixed(words)} read={some} save={(v) => desk.edit("changing words", (d) => sayWords(d, ids, v))} wrong="They have to say something, so their words were put back" />
          </div>
        </Row>
      )}
    </Section>
  );
}
