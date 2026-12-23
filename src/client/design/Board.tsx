/**
 * The board: the middle of the Design page. The design is drawn in a sandboxed frame with no network and no origin (board-script.ts),
 * which does what has to answer the hand at once; here it is told what to draw, and what it says was done becomes one edit.
 *
 * Nothing on this side follows the pointer. The frame says what a drag came to when it ends, and the zoom a few times a second.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowDownToLineIcon, ArrowUpToLineIcon, BringToFrontIcon, CheckIcon, CircleAlertIcon, ClipboardPasteIcon, CodeXmlIcon, Columns3Icon, ComponentIcon, CopyIcon, CopyPlusIcon, EyeIcon, EyeOffIcon, FrameIcon, Grid3x3Icon, GroupIcon, LayersIcon, LayoutGridIcon, LinkIcon, LocateIcon, LockIcon, LockOpenIcon, MagnetIcon, MessageSquareIcon, PaintbrushIcon, PencilIcon, PipetteIcon, ReplaceIcon, RotateCcwIcon, RulerIcon, ScanIcon, ScissorsIcon, SendIcon, SendToBackIcon, SquareArrowOutUpRightIcon, SquareStackIcon, Trash2Icon, UngroupIcon, UnlinkIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { ContextMenu, type ContextMenuItem } from "@/components/affect/context-menu";
import { EmptyState } from "@/components/affect/empty-state";
import { IconButton } from "@/components/affect/icon-button";
import { Popover } from "@/components/affect/popover";
import { TextField } from "@/components/affect/text-field";
import { Spinner } from "@/components/affect/spinner";
import { TextArea } from "@/components/affect/text-area";
import { Tooltip } from "@/components/affect/tooltip";
import { designId, framesOf, freshIds, isTextNode, layerName, okAttr, parentOf, textOf, tokensCss, VOID, type DesignDoc, type DesignNote, type DesignSelection, type DNode } from "../../design-model.js";
import { codeOf, type CodeKind } from "../../design-code.js";
import { setLines } from "../../design-guides.js";
import { addFrame, blankNode, duplicate, frameOf, group, insert, lift, move, nodeIn, remove, setFlags, setFrame, setFx, setStyle, setText, shift, ungroup } from "../../design-ops.js";
import { removeAll } from "../../design-parts.js";
import { asLink, canLink, cropTo, layAs, linkOf, nudgePatch, setLink, setRich, splitPlace, type Spots } from "../../design-arrange.js";
import { chord, parseShortcut } from "../keybindings/model.js";
import { getRules } from "../keybindings/runtime.js";
import { IS_MAC, shortcut } from "../Shortcuts.js";
import { isTyping, uiZoom } from "../ui.js";
import { copyText } from "../work-kit.js";
import { chooseClip, clipOf, freeName, boxNode, pasteFor, pasteIn, pasteOn, pictureNode, putDown, readClip, spotFor, wordsNode, type Clip, type Made, type Pasted } from "./board-put.js";
import { boardDocument, boardKey, drawingOf, readBoardMessage, type BoardAsk, type BoardEdit, type BoardState, type Footing, type FromBoard, type Landing, type ToBoard } from "./board-script.js";
import { setBoardView, useBoardView } from "./board-view.js";
import { BOARD_ONLY, boardDoes, keyFor, keysOf, onBoard, runCommand, type BoardCommand } from "./commands.js";
import { fitted, handEdit, inside, isMeasured, needs, outside, pickedIds, reorder, siblings, unlockAll } from "./hand.js";
import { keysOn } from "./keys.js";
import { ALIKE_NAMES, alike, alikeBy, copiedLook, PART_NAMES, partsOf, putLook, takeLook } from "./many.js";
import { canMake, instancesPicked, resetsOf, sourceOf } from "./left-parts.js";
import { SIZES, ToolBar } from "./toolbar.js";
import type { BoardHandle, BoardTool, DesignEditor, Measured, PanelProps } from "./types.js";
import { workOn } from "./AskBox.js";
import type { BoardWork } from "./working.js";
import { views } from "./views.js";
import "./board.css";

const icon = { size: 16, strokeWidth: 1.5 } as const;
/** In a window this narrow (a phone) there is no room for handles: it is looked at, picked from and asked about, and changed elsewhere. */
const PHONE = 640;
/** A frame that hasn't said it is there by now isn't coming. */
const WAIT = 10_000;

/** The digit pressed last, and on what: another at once makes it two, so 0 and 5 are 5%. */
let digit = { at: 0, on: "", n: 0 };
/** What was copied here last: for Paste in the menu where a browser won't let the clipboard be read. */
let lastClip: Clip | null = null;
/** The app's own "?" sent on from the board's shortcut list, which the board lets by this once. */
let passing = false;

let fonts: Promise<string> | undefined;
/** Friday's own Inter, written out: the frame loads nothing, and what is drawn in it should not look different on each computer. */
const fontCss = () =>
  (fonts ??= Promise.all(
    [400, 700].map(async (w) => {
      const r = await fetch(`/fonts/inter-latin-${w}.ttf`);
      if (!r.ok) throw new Error(String(r.status));
      return `@font-face { font-family: Inter; font-weight: ${w === 400 ? "100 500" : "600 900"}; src: url(${await dataUrl(await r.blob())}) format("truetype"); }`;
    }),
  ).then(
    (all) => all.join("\n"),
    // Asked for again the next time; until then it is the computer's own font.
    () => ((fonts = undefined), ""),
  ));
const dataUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(new Error("That couldn't be read."));
    r.readAsDataURL(b);
  });

export function Board({ ed }: PanelProps) {
  const [turn, setTurn] = useState(0);
  // Another design, or another try, is another frame: nothing of the last one is left in it.
  return <Opened key={`${ed.doc.id}:${turn}`} ed={ed} onAgain={() => setTurn((n) => n + 1)} />;
}

interface NoteCard {
  /** null while it is being written. */
  id: string | null;
  on: { frame: string; node: string | null; x: number; y: number };
  at: { x: number; y: number };
}

function Opened({ ed, onAgain }: PanelProps & { onAgain: () => void }) {
  const now = useRef(ed);
  now.current = ed;
  const host = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<"opening" | "open" | "failed">("opening");
  const [readOnly, setReadOnly] = useState(false);
  const [card, setCard] = useState<NoteCard | null>(null);
  /** The elements being made a link, and where under them that is asked. */
  const [linking, setLinking] = useState<{ ids: string[]; at: { x: number; y: number } } | null>(null);
  const [adding, setAdding] = useState(0);
  const [keysOpen, setKeysOpen] = useState(false);
  const [pixels, setPixels] = useState(readPixels);
  /** It was said that part of a selection doesn't move with the rest: once is enough. */
  const toldStay = useRef(false);
  const seen = useBoardView();
  const live = useRef({ readOnly, card, pixels, seen, work: null as BoardWork | null });
  // Read here so this is drawn again when any of them changes: what the frame is told is worked out from them below.
  const { shown, assets, sel, hover, tool, placing, state, playing, zoom, asks } = ed;
  const drawing = asks.find((a) => a.status === "working" && !a.waiting);
  const work = useMemo(() => (drawing ? workOn(drawing, ed.doc, shown, ed.work) : null), [drawing, ed.doc, shown, ed.work]);
  live.current = { readOnly, card, pixels, seen, work };

  // ── Telling the frame ──

  const link = useRef({
    up: false,
    /** What the frame has been told, to tell it only what is new. */
    shown: null as DesignDoc | null,
    placed: false,
    tokens: null as string | null,
    fonts: "",
    assets: {} as Record<string, string>,
    sel: "",
    hover: null as string | null,
    rest: "",
    heard: 0,
    waiting: [] as ToBoard[],
    asked: 0,
    answers: new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void; timer: number }>(),
    feet: {} as Record<string, Footing>,
  });
  const post = useCallback((m: ToBoard) => {
    const l = link.current;
    if (l.up) frame.current?.contentWindow?.postMessage({ dz: 1, ...m }, "*");
    else l.waiting.push(m);
  }, []);
  const look = useCallback(() => {
    const el = host.current;
    // Said when the frame opens, whatever changed before that.
    if (!el || !link.current.up) return;
    const css = getComputedStyle(el);
    const v = (name: string) => css.getPropertyValue(name).trim();
    post({ t: "look", look: { dark: document.documentElement.classList.contains("dark"), line: v("--dz-line"), acc: v("--acc"), soft: v("--acc-soft"), muted: v("--text-muted"), dot: v("--dz-dot"), back: v("--card"), edge: v("--border-strong") || v("--border"), font: css.fontFamily } });
  }, [post]);
  /** Everything the frame hasn't heard yet. Cheap when that is nothing, so it is asked after anything. */
  const sync = useCallback(() => {
    const l = link.current;
    if (!l.up) return;
    const { shown, assets, sel, hover, tool, placing, state, playing } = now.current;
    const tokens = shown.tokens === l.shown?.tokens && l.tokens !== null ? l.tokens : tokensCss(shown.tokens);
    if (tokens !== l.tokens) post({ t: "css", tokens: (l.tokens = tokens), fonts: l.fonts });
    if (assets !== l.assets) {
      const fresh = Object.fromEntries(Object.entries(assets).filter(([k, v]) => l.assets[k] !== v));
      l.assets = assets;
      if (Object.keys(fresh).length) post({ t: "assets", assets: fresh });
    }
    const drawing = drawingOf(l.shown, shown);
    const notes = shown.notes;
    l.shown = shown;
    if (drawing) {
      const first = !l.placed && drawing.frames.length > 0;
      l.placed ||= first;
      post({ t: "draw", ...drawing, ...(first ? { view: views.get(shown.id) ?? null } : {}) });
    }
    const rest: Omit<BoardState, "sel" | "hover" | "heard"> = {
      tool: tool === "image" ? "select" : tool,
      placing: placing?.label ?? null,
      state,
      playing,
      notes: notes.flatMap((n, i) => (n.done ? [] : [{ id: n.id, n: i + 1, frame: n.frame, ...(n.node ? { node: n.node } : {}), x: n.x, y: n.y, text: n.text }])),
      note: live.current.card?.id ?? null,
      readOnly: live.current.readOnly,
      loose: !live.current.pixels.snap,
      grid: live.current.pixels.grid,
      ...live.current.seen,
      page: shown.page ?? null,
      work: live.current.work,
    };
    const restText = JSON.stringify(rest);
    const selText = JSON.stringify(sel);
    if (restText === l.rest && selText === l.sel && hover === l.hover) return;
    Object.assign(l, { rest: restText, sel: selText, hover });
    post({ t: "state", state: { ...rest, sel, hover, heard: l.heard } });
  }, [post]);
  useEffect(sync, [sync, shown, assets, sel, hover, tool, placing, state, playing, readOnly, card, pixels, seen, phase, work]);

  const ask = useCallback(
    <T,>(what: BoardAsk, wait = 15_000) =>
      new Promise<T>((ok, no) => {
        const l = link.current;
        const id = ++l.asked;
        const timer = window.setTimeout(() => {
          l.answers.delete(id);
          no(new Error("The board took too long to answer."));
        }, wait);
        l.answers.set(id, { ok: ok as (v: unknown) => void, no, timer });
        post({ t: "ask", id, ask: what });
      }),
    [post],
  );

  /** Things to do once the board has measured what they are about, one after the other: a key pressed again counts from what the last one made. */
  const line = useRef(Promise.resolve());
  const measured = useCallback(
    (ids: () => string[], then: (at: Spots) => void) => {
      line.current = line.current.then(async () => {
        try {
          sync();
          const all = await ask<unknown>({ what: "measure", ids: ids() });
          then(new Map((Array.isArray(all) ? (all as (Measured | null)[]) : []).flatMap((m) => (m ? [[m.id, m] as const] : []))));
          sync();
        } catch (err) {
          now.current.say(err instanceof Error && err.message ? err.message : "That didn't work.", { tone: "bad" });
        }
      });
    },
    [ask, sync],
  );

  // ── Changing the design ──

  /** Where what is selected begins, as the frame's window has it. */
  const corner = () => {
    const { doc, sel, measured } = now.current;
    const f = doc.frames.find((x) => x.id === sel.frame);
    const v = views.get(doc.id);
    if (!f || !v) return null;
    const m = sel.nodes.length && measured?.id === sel.nodes[0] ? measured : { x: 0, y: 0 };
    return { x: v.x + (f.x + m.x) * v.z, y: v.y + (f.y + m.y) * v.z };
  };
  /** The middle of what is in view, on the board's own ground. */
  const middle = () => {
    const v = views.get(now.current.doc.id) ?? { x: 0, y: 0, z: 1 };
    const el = frame.current;
    return { x: ((el?.clientWidth ?? 0) / 2 - v.x) / v.z - 60, y: ((el?.clientHeight ?? 0) / 2 - v.y) / v.z - 40 };
  };
  /** Words being typed into something just put down: until there are some, it isn't one more step to undo. */
  const fresh = useRef<{ id: string; again: (doc: DesignDoc, text: string) => Made } | null>(null);
  const put = useCallback((label: string, made: Made) => now.current.edit(label, () => made.doc, { select: made.sel }), []);
  const type = useCallback(
    (id: string, o: { fresh?: boolean } = {}) => {
      frame.current?.focus();
      post({ t: "type", id, ...(o.fresh ? { fresh: true } : {}) });
    },
    [post],
  );

  const edit = useCallback(
    (e: BoardEdit) => {
      const ed = now.current;
      const { doc } = ed;
      if (live.current.readOnly) return;
      switch (e.op) {
        case "move": {
          const to = frameOf(doc, e.parent)?.id;
          if (!to) return;
          if (!e.copy) return ed.edit("moving", (d) => move(d, e.ids, e.parent, e.index), { select: { frame: to, nodes: e.ids } });
          const twins = e.ids.flatMap((id) => nodeIn(doc, id) ?? []).map(freshIds);
          return ed.edit("duplicating", (d) => insert(d, e.parent, twins, e.index), { select: { frame: to, nodes: twins.map((n) => n.id) } });
        }
        case "style":
          return ed.edit(e.label, (d) => e.patches.reduce((x, p) => setStyle(x, [p.id], p.patch, ed.state), d));
        case "frames": {
          if (!e.copy) return ed.edit(e.label, (d) => e.patches.reduce((x, p) => setFrame(x, p.id, p.patch), d));
          let next = doc;
          const made: string[] = [];
          for (const { id, patch } of e.patches) {
            const f = doc.frames.find((x) => x.id === id);
            if (!f) continue;
            const one = addFrame(next, { ...f, id: undefined, ...patch, name: freeName(next, `${f.name} copy`), root: freshIds(f.root) });
            next = one.doc;
            made.push(one.frame.id);
          }
          return made.length ? put("duplicating", { doc: next, sel: { frame: made[0]!, nodes: [], ...(made.length > 1 ? { frames: made } : {}) } }) : undefined;
        }
        case "free": {
          const up = nodeIn(doc, e.parent);
          const to = frameOf(doc, e.parent)?.id;
          if (!up || !to) return;
          const steady = (d: DesignDoc) => (e.hold ? setStyle(d, [e.parent], { position: "relative" }) : d);
          const ids = e.patches.map((p) => p.id);
          const lay = (d: DesignDoc) => e.patches.reduce((x, p) => layAs(x, p.id, p.patch, ed.state), d);
          if (!e.copy) return ed.edit("moving", (d) => ((next) => (next === d ? d : steady(lay(next))))(move(d, ids, e.parent, up.children.length)), { select: { frame: to, nodes: ids } });
          const laid = lay(doc);
          const twins = ids.flatMap((id) => ((n) => (n ? [freshIds(n)] : []))(nodeIn(laid, id)));
          const after = up.children.findLastIndex((c) => ids.includes(c.id));
          const next = insert(doc, e.parent, twins, after < 0 ? undefined : after + 1);
          return next === doc ? undefined : put("duplicating", { doc: steady(next), sel: { frame: to, nodes: twins.map((n) => n.id) } });
        }
        case "crop": {
          const to = frameOf(doc, e.id)?.id;
          const { rest, own } = splitPlace(nodeIn(doc, e.id), e.box, ed.state);
          const made = cropTo(doc, e.id, rest, e.pic);
          return to && put("cropping", { doc: ed.state ? setStyle(made.doc, [made.id], own, ed.state) : made.doc, sel: { frame: to, nodes: [made.id] } });
        }
        case "line": {
          const { axis, from, to } = e;
          return ed.edit(!from ? "adding a line" : to ? "moving a line" : "taking a line off", (d) => {
            const less = from ? setLines(d, from.frame, (l) => ({ ...l, [axis]: l[axis].filter((n) => n !== from.at) })) : d;
            return to ? setLines(less, to.frame, (l) => ({ ...l, [axis]: [...l[axis], to.at] })) : less;
          });
        }
        case "fit":
          return ed.edit("resizing", (d) => fitted(d, ed.sel, e.how, e.axis, ed.state));
        case "name":
          return ed.edit("renaming", (d) => setFrame(d, e.id, { name: e.name }));
        case "rich": {
          const was = fresh.current;
          fresh.current = null;
          return ed.edit(was?.id === e.id && ed.undoes === ADDING ? ADDING : "changing words", (d) => setRich(d, e.id, e.kids));
        }
        case "text": {
          const was = fresh.current;
          fresh.current = null;
          if (!nodeIn(doc, e.id)) return;
          const words = !!e.text.trim();
          if (!e.fresh || was?.id !== e.id || (words && ed.undoes !== ADDING)) return ed.edit("changing words", (d) => setText(d, e.id, e.text));
          // Left empty after something else changed the design: only this goes, and what else changed stays.
          if (ed.undoes !== ADDING) return ed.edit("deleting", (d) => ((f) => remove(d, f ? { frame: f.id, nodes: [] } : { frame: null, nodes: [e.id] }))(d.frames.find((f) => f.root.id === e.id)));
          // Put down and typed in one go is one step; put down and left empty was nothing.
          ed.undo();
          if (words) put(ADDING, was.again(now.current.doc, e.text));
          return;
        }
        case "out": {
          let next = doc;
          const made: string[] = [];
          for (const { id, box } of e.items) {
            const one = lift(next, id);
            if (!one.frame) continue;
            next = setFrame(one.doc, one.frame, { x: Math.round(box.x), y: Math.round(box.y), w: Math.ceil(box.w) });
            made.push(one.frame);
          }
          if (!made.length) return;
          return put(e.copy ? "duplicating" : "moving", { doc: e.copy ? next : remove(next, { frame: null, nodes: e.items.map((x) => x.id) }), sel: { frame: made[0]!, nodes: [], ...(made.length > 1 ? { frames: made } : {}) } });
        }
        case "place": {
          const { box, drawn } = e;
          const w = Math.max(1, Math.round(box.w));
          const h = Math.max(1, Math.round(box.h));
          const { tool, placing } = ed;
          ed.setTool("select");
          if (placing) return put(`adding ${placing.label}`, putDown(doc, [placing.make()], e.at, box, placing.label));
          if (tool === "frame") {
            const made = addFrame(doc, { x: Math.round(box.x), y: Math.round(box.y), ...(drawn ? { w, h } : {}) });
            return put("adding a frame", { doc: made.doc, sel: { frame: made.frame.id, nodes: [] } });
          }
          if (tool === "box") return put("adding a box", putDown(doc, [drawn ? boxNode(w, h) : blankNode("box")], e.at, box, "Box"));
          if (tool !== "text") return;
          const node = wordsNode("");
          if (drawn && w > 24) node.style = { ...node.style, width: `${w}px` };
          const words = (text: string): DNode => ({ ...wordsNode(text), id: node.id, style: { ...wordsNode(text).style, ...node.style } });
          const again = (d: DesignDoc, text: string) => putDown(d, [text ? words(text) : node], e.at, box, "Text");
          fresh.current = { id: node.id, again };
          put(ADDING, again(doc, ""));
          sync();
          return type(node.id, { fresh: true });
        }
        case "note":
          ed.setTool("select");
          return;
      }
    },
    [put, type, sync],
  );

  const run = useCallback(
    (cmd: BoardCommand | "tidy") => {
      if (cmd !== "tidy" && !boardDoes(cmd)) return runCommand(cmd);
      const ed = now.current;
      const { doc, sel } = ed;
      const l = link.current;
      const root = doc.frames.find((f) => f.id === sel.frame)?.root;
      const only = sel.nodes.length === 1 ? nodeIn(doc, sel.nodes[0]!) : null;
      const inner = (n: DNode) => n.children.filter((c) => c.tag !== "#text" && !c.hidden);
      const go = (n: DNode | undefined | null) => n && sel.frame && ed.select({ frame: sel.frame, nodes: root?.id === n.id ? [] : [n.id] });
      const step = /^(up|down|left|right)(10)?$/.exec(cmd);
      if (step) return live.current.readOnly ? undefined : nudge(step[1] as Way, step[2] ? 10 : 1);
      switch (cmd) {
        case "select":
        case "hand":
          return ed.setTool(cmd);
        case "frame":
        case "box":
        case "text":
        case "image":
        case "note":
          return live.current.readOnly ? undefined : ed.setTool(cmd);
        case "rectangle":
          return live.current.readOnly ? undefined : ed.setTool("box");
        case "escape":
          if (ed.placing || ed.tool !== "select") return ed.setTool("select");
          // Up one at a time, and off the frame last.
          return ed.select(outside(doc, sel));
        case "in": {
          if (ed.placing || !/^(select|hand)$/.test(ed.tool)) return putHere();
          const at = only ?? (sel.nodes.length || sel.frames ? null : root);
          const words = at && (isTextNode(at) || at.children.some((c) => c.tag === "#text" && c.text?.trim()));
          const kids = words ? null : inside(doc, sel);
          if (kids) return ed.select(kids);
          if (at && !live.current.readOnly && at.tag !== "svg" && !VOID.has(at.tag)) type(at.id);
          return;
        }
        case "out":
          return ed.select(outside(doc, sel));
        case "next":
        case "previous": {
          const by = cmd === "next" ? 1 : -1;
          if (!sel.nodes.length) {
            const at = doc.frames.findIndex((f) => f.id === sel.frame);
            const next = doc.frames[(at + by + doc.frames.length) % doc.frames.length];
            return next && ed.select({ frame: next.id, nodes: [] });
          }
          const all = root ? inner(parentOf(root, sel.nodes[0]!) ?? root) : [];
          const at = all.findIndex((n) => n.id === sel.nodes.at(by === 1 ? -1 : 0));
          return go(all[(at + by + all.length) % all.length]);
        }
        case "siblings": {
          const rest = siblings(doc, sel);
          return rest ? ed.select(rest) : undefined;
        }
        case "copyReact":
        case "copyTailwind": {
          const all = pickedIds(doc, sel).flatMap((id) => nodeIn(doc, id) ?? []);
          const named = (n: DNode) => doc.frames.find((f) => f.root === n)?.name ?? layerName(n);
          return all.length ? copyText(all.map((n) => codeOf(n, cmd === "copyReact" ? "react" : "tailwind", { name: named(n), doc, assets: ed.assets })).join("\n\n"), "Code copied") : undefined;
        }
        case "all": {
          if (!root) return doc.frames.length ? ed.select({ frame: doc.frames[0]!.id, nodes: [], ...(doc.frames.length > 1 ? { frames: doc.frames.map((f) => f.id) } : {}) }) : undefined;
          const up = root && (sel.nodes.length ? parentOf(root, sel.nodes[0]!) : root);
          const all = up ? inner(up).filter((n) => !n.locked) : [];
          return all.length ? ed.select({ frame: sel.frame, nodes: all.map((n) => n.id) }) : undefined;
        }
        case "actual":
          return post({ t: "zoom", z: 1 });
        case "zoomIn":
        case "zoomOut":
          return post({ t: "zoom", z: nextZoom(ed.zoom, cmd === "zoomIn") });
        case "fitAll":
          return post({ t: "fit", to: "all" });
        case "fitSelection":
          return post({ t: "fit", to: "selection" });
        case "keys":
          return setKeysOpen((o) => !o);
      }
      if (live.current.readOnly) return;
      const fade = /^opacity(\d+)$/.exec(cmd);
      /** What the selection is: its elements, or the frames' roots. */
      const ids = pickedIds(doc, sel);
      if (fade) {
        if (!ids.length) return;
        const on = ids.join();
        const n = (Number(fade[1]) / 10) % 10;
        const two = digit.on === on && Date.now() - digit.at < 500;
        const to = two ? digit.n * 10 + n : n * 10 || 100;
        digit = { at: two ? 0 : Date.now(), on, n };
        return ed.edit("changing opacity", (d) => setStyle(d, ids, { opacity: to >= 100 ? null : String(to / 100) }, ed.state), { merge: `opacity:${on}` });
      }
      if (isMeasured(cmd)) return byHand(cmd);
      switch (cmd) {
        case "undo":
          return ed.undo();
        case "redo":
          return ed.redo();
        case "delete":
          if (!sel.frame) return;
          return ed.edit("deleting", (d) => removeAll(d, sel));
        case "duplicate":
          return sel.frame ? put("duplicating", duplicate(doc, sel)) : undefined;
        case "group": {
          const made = group(doc, sel.nodes);
          if (made.id) put("grouping", { doc: made.doc, sel: { frame: sel.frame, nodes: [made.id] } });
          else if (sel.nodes.length > 1) ed.say("Only things side by side in one box can be grouped.");
          return;
        }
        case "ungroup": {
          if (!only) return;
          const made = ungroup(doc, only.id);
          if (made.doc !== doc) put("ungrouping", { doc: made.doc, sel: { frame: sel.frame, nodes: made.ids } });
          return;
        }
        case "forward":
        case "back":
          return ed.edit("reordering", (d) => reorder(d, sel, cmd === "forward" ? 1 : -1, false));
        case "toFront":
        case "toBack":
          return ed.edit("reordering", (d) => reorder(d, sel, cmd === "toFront" ? 1 : -1, true));
        case "sizeFit":
        case "sizeFill":
          return ids.length ? ed.edit("resizing", (d) => fitted(d, sel, cmd === "sizeFit" ? "fit" : "fill", "both", ed.state)) : undefined;
        case "link": {
          const on = ids.filter((id) => ((n) => !!n && canLink(n))(nodeIn(doc, id)));
          if (!on.length) return;
          return measured(() => [on[0]!], (all) => {
            const m = all.get(on[0]!);
            const f = frameOf(now.current.doc, on[0]!);
            const v = views.get(doc.id);
            if (m && f && v) setLinking({ ids: on, at: { x: (f.x + m.x + m.w / 2) * v.z + v.x, y: (f.y + m.y + m.h) * v.z + v.y } });
          });
        }
        case "pixelGrid":
        case "pixelSnap":
          return setPixels((was) => {
            const next = cmd === "pixelGrid" ? { ...was, grid: !was.grid } : { ...was, snap: !was.snap };
            keepPixels(next);
            return next;
          });
        case "guides":
          return setBoardView({ guides: !live.current.seen.guides });
        case "rulers":
          return setBoardView({ rulers: !live.current.seen.rulers });
        case "unlockAll":
          return ed.edit("unlocking", unlockAll);
        case "pasteOver":
        case "pasteReplace":
          return void pasteRef.current(cmd === "pasteOver" ? "over" : "place");
        case "hide":
        case "lock": {
          const on = ids.flatMap((id) => nodeIn(doc, id) ?? []);
          if (!on.length) return;
          const flag = cmd === "hide" ? "hidden" : "locked";
          const off = on.every((n) => n[flag]);
          return ed.edit(cmd === "hide" ? (off ? "showing" : "hiding") : off ? "unlocking" : "locking", (d) => setFlags(d, ids, { [flag]: !off }));
        }
        case "copyLook": {
          const from = ids[0] ? nodeIn(doc, ids[0]) : null;
          // As it looks in the state being designed.
          if (from) takeLook(from, ed.state);
          return;
        }
        case "pasteLook": {
          if (!ids.length) return;
          const look = copiedLook();
          if (!look) return ed.say(`Copy properties first, with ${shortcut("⌘⌥C")}.`);
          return ed.edit("pasting properties", (d) => putLook(d, ids, look, null, ed.state));
        }
      }

      /** What is in hand, put down without a pointer: where a paste would go; a note, on what is selected. */
      function putHere() {
        if (live.current.readOnly) return;
        if (ed.placing || ed.tool !== "note") return edit({ op: "place", at: ed.tool === "frame" ? null : spotFor(doc, sel), box: { ...middle(), w: 0, h: 0 }, drawn: false });
        const f = doc.frames.find((x) => x.id === sel.frame) ?? doc.frames[0];
        if (!f) return;
        ed.setTool("select");
        setCard({ id: null, on: { frame: f.id, node: only?.id ?? null, x: 0, y: 0 }, at: corner() ?? { x: 24, y: 24 } });
      }
      /** A key that goes by where things came out on the board. */
      function byHand(what: BoardCommand | "tidy") {
        if (!ids.length) return;
        measured(() => needs(now.current.doc, sel), (at) => {
          const made = handEdit(what, now.current.doc, sel, at, now.current.state);
          if (!made) return;
          if ("why" in made) return now.current.say(made.why);
          now.current.edit(made.label, () => made.doc, { ...(made.merge ? { merge: made.merge } : {}), ...(made.select ? { select: made.select } : {}) });
        });
      }
      type Way = "up" | "down" | "left" | "right";
      /** Along the row or column it is in, one place; by its own left and top when it is placed by them; a frame over the ground. */
      function nudge(way: Way, by: number) {
        const dx = way === "left" ? -by : way === "right" ? by : 0;
        const dy = way === "up" ? -by : way === "down" ? by : 0;
        if (!sel.nodes.length) {
          const on = framesOf(sel);
          if (on.length) ed.edit("moving", (d) => d.frames.filter((f) => on.includes(f.id) && !f.root.locked).reduce((x, f) => setFrame(x, f.id, { x: f.x + dx, y: f.y + dy }), d), { merge: `nudge:${on.join()}` });
          return;
        }
        const free = sel.nodes.filter((id) => l.feet[id]?.free);
        const key = { merge: `nudge:${sel.nodes.join()}` };
        if (free.length) {
          return ed.edit("moving", (d) => free.reduce((x, id) => ((n) => (n ? setStyle(x, [id], nudgePatch(ed.state ? { ...n.style, ...n.states?.[ed.state] } : n.style, l.feet[id]!, dx, dy), ed.state) : x))(nodeIn(x, id)), d), key);
        }
        const foot = l.feet[sel.nodes[0]!];
        if (!foot || (foot.axis === "row" && dy) || (foot.axis === "column" && dx)) return;
        ed.edit("moving", (d) => shift(d, sel.nodes, (dx + dy > 0) !== foot.back ? 1 : -1), key);
      }
    },
    [post, put, type, edit, measured],
  );

  // Asked for from a menu or a panel elsewhere on the page.
  useEffect(() => onBoard((name) => run(name)), [run]);

  // ── The clipboard ──

  const pasteRef = useRef<(how: "over" | "place") => Promise<void>>(async () => {});
  const copy = useCallback((cut: boolean, into?: DataTransfer | null) => {
    const ed = now.current;
    const clip = clipOf(ed.doc, ed.sel, ed.assets);
    if (!clip) return false;
    lastClip = clip;
    const write = (d: DataTransfer) => (d.setData("text/html", `<meta charset="utf-8">${clip.html}`), d.setData("text/plain", clip.text));
    if (into) write(into);
    else writeOut(clip, write).catch(() => ed.say("It couldn't be copied: the clipboard was refused.", { tone: "bad" }));
    if (cut && !live.current.readOnly) ed.edit("cutting", (d) => remove(d, ed.sel));
    return true;
  }, []);

  /** Pictures and HTML take a moment: what was selected when they were pasted is where they go. */
  const paste = useCallback(
    async (from: { html: string; text: string; files: File[] }, at?: { land: Landing | null; on: { x: number; y: number } } | "over" | "place") => {
      if (live.current.readOnly) return;
      const ed = now.current;
      const { sel } = ed;
      const how = typeof at === "string" && sel.frame ? at : null;
      const drop = typeof at === "object" ? at : null;
      const spotIn = (doc: DesignDoc, not?: ReadonlySet<string>) => (drop ? drop.land : spotFor(doc, sel, not));
      const on = drop?.on ?? middle();
      /** On top of what is selected, or in its place, rather than beside it. */
      const instead = (got: Pasted) =>
        measured(() => needs(now.current.doc, sel), (at) => {
          const made = how === "place" ? pasteFor(now.current.doc, got, sel) : pasteOn(now.current.doc, got, sel, at);
          if (made) put(how === "place" ? "pasting in its place" : "pasting on top", made);
          else ed.say("That can't go there.");
        });
      const what = from.files.length ? null : chooseClip(from.html, from.text);
      try {
        if (from.files.length) {
          setAdding((n) => n + 1);
          try {
            const nodes: DNode[] = [];
            for (const f of from.files) nodes.push(await pictureOf(ed, f));
            if (how) return instead({ nodes, frames: [] });
            const doc = now.current.doc;
            put(nodes.length > 1 ? "adding pictures" : "adding a picture", putDown(doc, nodes, spotIn(doc), on, nodes.length > 1 ? "Pictures" : "Picture"));
          } finally {
            setAdding((n) => n - 1);
          }
          return;
        }
        if (!what) return;
        if ("text" in what) {
          if (how) return instead({ nodes: [wordsNode(what.text)], frames: [] });
          const doc = now.current.doc;
          return put("pasting", putDown(doc, [wordsNode(what.text)], spotIn(doc), on, "Text"));
        }
        setAdding((n) => n + 1);
        try {
          const got = await readClip(what.html, now.current.assets, async (url) => ed.addAsset(await (await fetch(url)).blob()));
          if (how && got.nodes.length + got.frames.length) return instead(got);
          const doc = now.current.doc;
          const made = pasteIn(doc, got, spotIn(doc, new Set(got.nodes.map((n) => n.id))), on);
          if (made) put("pasting", made);
          else ed.say("There was nothing in that to put on the board.");
        } finally {
          setAdding((n) => n - 1);
        }
      } catch (err) {
        ed.say(err instanceof Error && err.message ? err.message : "That couldn't be added.", { tone: "bad" });
      }
    },
    [put, measured],
  );
  /** From the menu, where no paste event brings the clipboard along. */
  const pasteAsked = useCallback(async (how?: "over" | "place") => {
    try {
      const got = { html: "", text: "", files: [] as File[] };
      for (const item of await navigator.clipboard.read()) {
        for (const t of item.types) {
          const b = await item.getType(t);
          if (t === "text/html") got.html = await b.text();
          else if (t === "text/plain") got.text = await b.text();
          else if (t.startsWith("image/") && !got.files.length) got.files.push(new File([b], "Picture", { type: t }));
        }
      }
      if (got.html) got.files = [];
      // A browser takes Friday's marks out of what it reads this way; what was copied here is still here whole.
      if (lastClip && got.text === lastClip.text) got.html = lastClip.html;
      await paste(got, how);
    } catch {
      if (lastClip) await paste({ ...lastClip, files: [] }, how);
      else now.current.say(`Press ${shortcut("⌘V")} to paste.`);
    }
  }, [paste]);
  pasteRef.current = pasteAsked;

  // ── Hearing the frame ──

  /** A point of the frame as the window has it: Interface size scales the page, and what is in the frame with it. */
  const onScreen = (x: number, y: number) => {
    const r = frame.current!.getBoundingClientRect();
    const z = uiZoom();
    return { x: r.left + x * z, y: r.top + y * z };
  };
  /** What was under the pointer when the menu was asked for, the nearest first; `list`: that is all the menu is to say. */
  const under = useRef<{ ids: string[]; list: boolean }>({ ids: [], list: false });
  /** The kit's menu opens for a right click where the pointer was, and for a key at what has the focus, on its first row. */
  const openMenu = (x: number, y: number, keyed: boolean) => {
    const el = spot.current;
    if (!el) return;
    if (!keyed) {
      const at = onScreen(x, y);
      return void el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
    }
    Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
  };
  const hear = useCallback(
    (m: FromBoard) => {
      const l = link.current;
      const ed = now.current;
      switch (m.t) {
        case "ready": {
          // Said again when the frame was loaded anew: it knows nothing.
          Object.assign(l, { up: true, shown: null, placed: false, tokens: null, assets: {}, sel: "", hover: null, rest: "", heard: 0 });
          setPhase("open");
          look();
          sync();
          for (const w of l.waiting.splice(0)) post(w);
          void fontCss().then((css) => {
            if (!css || !link.current.up) return;
            link.current.fonts = css;
            post({ t: "css", tokens: link.current.tokens ?? "", fonts: css });
          });
          return;
        }
        case "press":
          // The page hears no press in the frame: anything open over it closes as it would for one.
          return void host.current?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
        case "pick":
          l.heard = m.n;
          l.sel = JSON.stringify(m.sel);
          ed.select(m.sel);
          return sync();
        case "hover":
          l.heard = m.n;
          l.hover = m.id;
          return ed.setHover(m.id);
        case "view":
          views.set(ed.doc.id, { x: m.x, y: m.y, z: m.z });
          setLinking(null);
          return ed.onZoom(m.z);
        case "measured":
          l.feet = m.feet;
          return ed.onMeasured(m.m);
        case "key":
          return run(m.cmd);
        case "appKey":
          return void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, code: m.code, metaKey: m.meta, ctrlKey: m.ctrl, shiftKey: m.shift, altKey: m.alt, bubbles: true, cancelable: true }));
        case "edit":
          if (m.edit.op === "note") {
            const { frame, node, x, y } = m.edit;
            setCard({ id: null, on: { frame, node, x, y }, at: { x: m.edit.at.x, y: m.edit.at.y } });
          }
          edit(m.edit);
          sync();
          return post({ t: "settled" });
        case "menu":
          under.current = { ids: m.under, list: m.list };
          return openMenu(m.x, m.y, m.keyed);
        case "openNote": {
          const n = ed.doc.notes.find((x) => x.id === m.id);
          if (n) setCard({ id: n.id, on: { frame: n.frame, node: n.node ?? null, x: n.x, y: n.y }, at: { x: m.x, y: m.y } });
          return;
        }
        case "noteAt":
          return setCard((c) => (c?.id ? { ...c, at: { x: m.x, y: m.y } } : c));
        case "clip":
          return void copy(m.cut);
        case "lost":
          return ed.say("What you were typing in was taken out.", { tone: "bad", action: { label: "Copy your words", run: () => void copyText(m.text, "Copied") } });
        case "stayed":
          if (!toldStay.current) ed.say(m.placed ? "Some stayed where they are: their box lays them out." : "Some stayed where they are: they are placed by hand.");
          toldStay.current = true;
          return;
        case "paste":
          return void paste(m);
        case "files":
          return void paste({ html: m.html, text: m.text, files: m.files }, { land: m.at, on: { x: m.x, y: m.y } });
        case "answer": {
          const a = l.answers.get(m.id);
          if (!a) return;
          l.answers.delete(m.id);
          clearTimeout(a.timer);
          return m.error === undefined ? a.ok(m.value) : a.no(new Error(m.error));
        }
      }
    },
    [look, sync, post, run, edit, copy, paste],
  );
  const hearNow = useRef(hear);
  hearNow.current = hear;
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = readBoardMessage(e.data);
      if (m) hearNow.current(m);
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);

  // ── What the rest of the page may ask of it ──

  const { setBoard } = ed;
  useEffect(() => {
    const at = (x: number, y: number) => {
      const r = frame.current?.getBoundingClientRect();
      if (!r || x < r.left || y < r.top || x > r.right || y > r.bottom) return null;
      const z = uiZoom();
      return { x: (x - r.left) / z, y: (y - r.top) / z };
    };
    let over = false;
    const handle: BoardHandle = {
      async shot(frameId, node, o = {}) {
        const { scale, type = "png" } = o;
        const url = await ask<unknown>({ what: "shot", frame: frameId, ...(node ? { node } : {}), ...(scale ? { scale: Math.min(8, Math.max(0.1, scale)) } : {}), type }, 30_000);
        // An SVG is words, any other type its bytes: nothing but what was asked for comes out of the frame.
        const is = type === "svg" ? /^data:image\/svg\+xml;charset=utf-8,[\w%.!~*'()-]+$/ : new RegExp(`^data:image/${type === "jpg" ? "jpeg" : type};base64,[A-Za-z0-9+/=]+$`);
        if (typeof url !== "string" || !is.test(url)) throw new Error("The picture couldn't be drawn.");
        return url;
      },
      fit: (what = "all", o) => post({ t: "fit", to: what, ...(o?.still ? { still: true } : {}) }),
      zoomTo: (z) => post({ t: "zoom", z }),
      tryPicture: (id, asset, data) => post({ t: "try", id, asset, data }),
      async measure(ids) {
        const all = await ask<unknown>({ what: "measure", ids });
        return Array.isArray(all) ? all.filter((m): m is Measured => !!m && typeof m === "object" && ids.includes((m as Measured).id)) : [];
      },
      type: (node) => type(node),
      focus: () => frame.current?.focus(),
      play: (play) => post({ t: "play", play }),
      carry(p) {
        const to = p && at(p.x, p.y);
        if (to || over) post({ t: "carry", at: to });
        over = !!to;
      },
      drop(x, y) {
        const to = at(x, y);
        over = false;
        if (!to || live.current.readOnly) return false;
        post({ t: "drop", ...to });
        return true;
      },
    };
    setBoard(handle);
    const l = link.current;
    return () => {
      setBoard(null);
      for (const a of l.answers.values()) (clearTimeout(a.timer), a.no(new Error("The board was closed.")));
      l.answers.clear();
      now.current.onMeasured(null);
    };
  }, [setBoard, ask, post, type]);

  // ── The window around it ──

  useEffect(() => {
    if (phase !== "opening") return;
    const t = setTimeout(() => setPhase("failed"), WAIT);
    return () => clearTimeout(t);
  }, [phase]);
  useLayoutEffect(() => {
    const el = host.current!;
    const read = () => {
      const w = el.clientWidth;
      if (!w) return;
      setReadOnly(innerWidth < PHONE);
      // Between two open panels in a small window the tools stand closer, so that they all fit.
      if (w < 380) el.dataset.tight = "most";
      else if (w < 470) el.dataset.tight = "";
      else delete el.dataset.tight;
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    // The theme, or a colour of it: the frame is told again in the colours it now has.
    const mo = new MutationObserver(look);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [look]);
  useEffect(() => {
    if (!readOnly) return;
    if (now.current.placing || !/^(select|hand)$/.test(now.current.tool)) now.current.setTool("select");
  }, [readOnly]);

  // The picture tool is the file chooser, and then the picture is in hand to be put down.
  useEffect(() => {
    if (tool !== "image") return;
    now.current.setTool("select");
    chooser.current?.click();
  }, [tool]);
  const chosen = async (f: File | undefined) => {
    if (!f) return;
    setAdding((n) => n + 1);
    try {
      const node = await pictureOf(now.current, f);
      now.current.setPlacing({ label: "picture", make: () => freshIds(node) });
    } catch (err) {
      now.current.say(err instanceof Error && err.message ? err.message : "That picture couldn't be added.", { tone: "bad" });
    } finally {
      setAdding((n) => n - 1);
    }
  };

  // The board's keys, when the focus is on the page around it rather than in the frame.
  useEffect(() => {
    /** On nothing in particular, on the board, or on a layer (the list keeps its own keys): a key alone is the board's. */
    const loose = (t: EventTarget | null) => t === document.body || t === document.documentElement || (t instanceof Element && ((!!host.current?.contains(t) && !t.closest("[popover]")) || !!t.closest('.dz-layers [role="treeitem"]')));
    /** On a button of the page, left there by the press before: a letter picks a tool and Escape lets go, as they do on the board. */
    const near = (t: EventTarget | null) => t instanceof HTMLButtonElement && !t.matches('[role="combobox"], [aria-haspopup]') && !!t.closest(".dz-page");
    const off = (e: Event) => e.defaultPrevented || !host.current || !!host.current.closest("[inert]") || !host.current.clientWidth || isTyping(e.target) || (e.target instanceof Element && !!e.target.closest("[role=menu], [role=dialog], dialog, .xterm, .cm-editor")) || !!document.querySelector("dialog:modal, .overlay .modal");
    /** "?" is the app's shortcut list as well, which hears it on the window too: on the board it is the board's list, and only that. */
    const early = (e: KeyboardEvent) => {
      if (passing || e.isComposing || off(e) || !loose(e.target) || KEYS[boardKey(e, IS_MAC)] !== "keys") return;
      e.preventDefault();
      e.stopPropagation();
      run("keys");
    };
    const down = (e: KeyboardEvent) => {
      if (passing || e.isComposing || e.target === spot.current) return;
      // The zoom menu stays open to be used again, and the keys it shows are its own.
      if (e.target instanceof Element && e.target.closest('[role="menu"][aria-label="Zoom"]') && !e.defaultPrevented) {
        const zoom = /^(mod\+(0|=|-|shift\+=)|shift\+[12])$/.exec(boardKey(e, IS_MAC))?.[0];
        return zoom ? (e.preventDefault(), run(KEYS[zoom]!)) : undefined;
      }
      if (off(e)) return;
      const alone = loose(e.target);
      if (e.key === " " && alone && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        return e.repeat ? undefined : post({ t: "hold", on: true });
      }
      const name = boardKey(e, IS_MAC);
      const cmd = KEYS[name];
      if (!cmd) return;
      if (!/\b(mod|alt)\+/.test(name) && !alone && !(near(e.target) && /^([a-z0-9[\]]|escape|shift\+[a-z12])$/.test(name))) return;
      if (BOARD_ONLY.has(cmd) && (!now.current.sel.frame || !(e.target instanceof Element && host.current!.contains(e.target)))) return;
      // A button or a layer keeps the keys that press it or leave it.
      if (e.target instanceof Element && e.target.matches('button, [role="treeitem"]') && /^(shift\+)?(enter|tab|arrow.*)$/.test(name)) return;
      if ((cmd === "next" || cmd === "previous") && !now.current.sel.frame) return;
      e.preventDefault();
      if (cmd === "menu") {
        const at = corner() ?? { x: host.current!.clientWidth / 2, y: host.current!.clientHeight / 3 };
        under.current = { ids: [], list: false };
        return openMenu(Math.max(8, at.x + 12), Math.max(8, at.y + 26), true);
      }
      run(cmd);
    };
    const up = (e: KeyboardEvent) => e.key === " " && post({ t: "hold", on: false });
    // Gone to another window with the space bar down, its letting go is never heard. Into the board, it is.
    const away = () => setTimeout(() => document.activeElement !== frame.current && post({ t: "hold", on: false }));
    const clip = (e: ClipboardEvent) => {
      if (off(e) || !(loose(e.target) || near(e.target)) || !getSelection()?.isCollapsed) return;
      if (copy(e.type === "cut", e.clipboardData)) e.preventDefault();
    };
    const pasted = (e: ClipboardEvent) => {
      if (off(e) || !(loose(e.target) || near(e.target))) return;
      e.preventDefault();
      const d = e.clipboardData;
      void paste({ html: d?.getData("text/html") ?? "", text: d?.getData("text/plain") ?? "", files: [...(d?.files ?? [])].filter((f) => f.type.startsWith("image/")) });
    };
    addEventListener("keydown", early, true);
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", away);
    document.addEventListener("copy", clip);
    document.addEventListener("cut", clip);
    document.addEventListener("paste", pasted);
    return () => {
      removeEventListener("keydown", early, true);
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("blur", away);
      document.removeEventListener("copy", clip);
      document.removeEventListener("cut", clip);
      document.removeEventListener("paste", pasted);
    };
  }, [run, post, copy, paste]); // eslint-disable-line react-hooks/exhaustive-deps

  // Played, the design answers to the pointer, and its frame isn't always told that the pointer has left it.
  useEffect(() => {
    if (!playing) return;
    const over = (e: Event) => void (e.target !== frame.current && post({ t: "away" }));
    addEventListener("pointerover", over, true);
    return () => removeEventListener("pointerover", over, true);
  }, [playing, post]);

  // ── The menu ──

  const items = (): ContextMenuItem[] => {
    const ed = now.current;
    const { doc, sel } = ed;
    const on = sel.nodes.flatMap((id) => nodeIn(doc, id) ?? []);
    const whole = doc.frames.find((f) => f.id === sel.frame);
    const layers = under.current.ids.flatMap((id) => {
      const f = doc.frames.find((x) => x.root.id === id) ?? frameOf(doc, id);
      const n = nodeIn(doc, id);
      if (!f || !n) return [];
      const top = f.root === n;
      return [{ label: top ? f.name : layerName(n), type: "radio" as const, checked: top ? framesOf(sel).includes(f.id) : sel.nodes.includes(id), onSelect: () => ed.select({ frame: f.id, nodes: top ? [] : [id] }) }];
    });
    if (under.current.list) return layers;
    const pasteItem: ContextMenuItem = { label: "Paste", shortcut: shortcut("⌘V"), icon: <ClipboardPasteIcon {...icon} />, onSelect: () => void pasteAsked() };
    if (!whole) {
      return [
        ...(readOnly ? [] : [pasteItem]),
        { label: "Fit everything", shortcut: keysOn("fitAll"), icon: <ScanIcon {...icon} />, onSelect: () => run("fitAll") },
        { label: "Pixel grid", type: "checkbox", checked: live.current.pixels.grid, shortcut: keysOn("pixelGrid"), icon: <Grid3x3Icon {...icon} />, onSelect: () => run("pixelGrid") },
        ...(live.current.readOnly ? [] : [{ label: "Snap to pixels", type: "checkbox" as const, checked: live.current.pixels.snap, shortcut: keysOn("pixelSnap"), icon: <MagnetIcon {...icon} />, onSelect: () => run("pixelSnap") }]),
        ...(readOnly
          ? []
          : [
              { label: "Guides", type: "checkbox" as const, checked: live.current.seen.guides, shortcut: keysOn("guides"), icon: <Columns3Icon {...icon} />, onSelect: () => run("guides") },
              { label: "Rulers", type: "checkbox" as const, checked: live.current.seen.rulers, shortcut: keysOn("rulers"), icon: <RulerIcon {...icon} />, onSelect: () => run("rulers") },
            ]),
        ...(readOnly ? [] : SIZES.map((s, i): ContextMenuItem => ({ label: `Add a ${s.name.toLowerCase()} frame`, icon: <FrameIcon {...icon} />, divider: !i, onSelect: () => newFrame(s) }))),
      ];
    }
    const one = on.length === 1 ? on[0]! : null;
    const root = sel.nodes.length ? one : sel.frames ? null : whole.root;
    const all = sel.nodes.length ? on : pickedIds(doc, sel).flatMap((id) => nodeIn(doc, id) ?? []);
    const words = (n: DNode) => n.tag !== "svg" && !VOID.has(n.tag) && (isTextNode(n) || n.children.some((c) => c.tag === "#text" && c.text?.trim()) || (n.tag !== "div" && !n.children.length));
    const hidden = all.length > 0 && all.every((n) => n.hidden);
    const locked = all.length > 0 && all.every((n) => n.locked);
    const code = (label: string, kind: CodeKind): ContextMenuItem => ({
      label,
      onSelect: () => copyText(codeOf(root!, kind, { name: sel.nodes.length ? layerName(root!) : whole.name, doc, assets: ed.assets }), "Code copied"),
    });
    const change: ContextMenuItem[] = readOnly
      ? []
      : [
          ...(root && words(root) ? [{ label: "Edit text", shortcut: "↵", icon: <PencilIcon {...icon} />, onSelect: () => later(() => type(root.id)) }] : []),
          ...(all.some(canLink) ? [{ label: linkOf(all.find(canLink)!) ? "Change the link" : "Make it a link", icon: <LinkIcon {...icon} />, onSelect: () => later(() => run("link")) }] : []),
          { label: "Cut", shortcut: shortcut("⌘X"), icon: <ScissorsIcon {...icon} />, onSelect: () => void copy(true) },
        ];
    const act = (label: string, cmd: BoardCommand, glyph: ContextMenuItem["icon"], more: Partial<ContextMenuItem> = {}): ContextMenuItem => ({ label, shortcut: keysOn(cmd), icon: glyph, onSelect: () => run(cmd), ...more });
    // A component's own actions, those there are for what is selected: as in the list of layers.
    const parts: ContextMenuItem[] = [
      ...(!readOnly && canMake(doc, sel) ? [act(all.length > 1 && !sel.nodes.length ? "Make components" : "Make a component", "makePart", <ComponentIcon {...icon} />)] : []),
      ...(sourceOf(doc, sel) ? [act("Go to its component", "goToPart", <LocateIcon {...icon} />)] : []),
      ...(!readOnly && resetsOf(doc, sel).length ? [act("Reset to its component", "resetPart", <RotateCcwIcon {...icon} />)] : []),
      ...(!readOnly && instancesPicked(doc, sel).length ? [act("Detach from its component", "detachPart", <UnlinkIcon {...icon} />)] : []),
    ];
    if (parts[0]) parts[0].divider = true;
    return [
      { label: "Ask for a change", shortcut: keysOn("chat"), icon: <MessageSquareIcon {...icon} />, onSelect: () => later(() => run("chat")) },
      ...change,
      { label: "Copy", shortcut: shortcut("⌘C"), icon: <CopyIcon {...icon} />, onSelect: () => void copy(false) },
      ...(readOnly ? [] : [pasteItem, act("Paste in its place", "pasteReplace", <ReplaceIcon {...icon} />), act("Duplicate", "duplicate", <CopyPlusIcon {...icon} />)]),
      ...(readOnly || !(one || (!sel.nodes.length && !sel.frames)) ? [] : [act("Copy properties", "copyLook", <PipetteIcon {...icon} />)]),
      ...(readOnly ? [] : [act("Paste properties", "pasteLook", <PaintbrushIcon {...icon} />, { disabled: !copiedLook() })]),
      ...((look) => (readOnly || !look ? [] : [{ label: "Paste only", icon: <PaintbrushIcon {...icon} />, submenu: partsOf(look).map((p) => ({ label: PART_NAMES[p], onSelect: () => now.current.edit("pasting a look", (d) => putLook(d, all.map((n) => n.id), look, [p], now.current.state)) })) }]))(copiedLook()),
      ...parts,
      ...(on.length ? [{ label: "Select alike", icon: <SquareStackIcon {...icon} />, divider: true, submenu: alikeBy(doc, sel.nodes).map((by) => ((found) => ({ label: ALIKE_NAMES[by], ...(by === "all" ? { shortcut: keysOn("selectAlike"), divider: true } : {}), disabled: found.length <= sel.nodes.length, onSelect: () => now.current.select({ frame: sel.frame, nodes: found }) }))(alike(doc, sel.nodes, by))) }] : []),
      ...(layers.length > 1 ? [{ label: "Select layer", icon: <LayersIcon {...icon} />, divider: !on.length, submenu: layers }] : []),
      ...(!readOnly
        ? [
            ...(on.length ? [act("Group", "group", <GroupIcon {...icon} />, { divider: true })] : []),
            ...(one?.children.some((c) => c.tag !== "#text") && one.tag !== "svg" ? [act("Ungroup", "ungroup", <UngroupIcon {...icon} />)] : []),
            ...(all.length > 1 ? [{ label: "Tidy up", icon: <LayoutGridIcon {...icon} />, onSelect: () => run("tidy") }] : []),
            act("Bring to front", "toFront", <BringToFrontIcon {...icon} />, { divider: true }),
            act("Bring forward", "forward", <ArrowUpToLineIcon {...icon} />),
            act("Send back", "back", <ArrowDownToLineIcon {...icon} />),
            act("Send to back", "toBack", <SendToBackIcon {...icon} />),
            ...(one
              ? [{
                  label: "Make its own frame",
                  icon: <SquareArrowOutUpRightIcon {...icon} />,
                  onSelect: () => {
                    const made = lift(now.current.doc, one.id);
                    if (!made.frame) return;
                    put("adding a frame", { doc: made.doc, sel: { frame: made.frame, nodes: [] } });
                    post({ t: "fit", to: "all" });
                  },
                }]
              : []),
          ]
        : []),
      ...(root ? [{ label: "Copy code", icon: <CodeXmlIcon {...icon} />, divider: true, submenu: [code("React", "react"), code("HTML", "html"), code("Tailwind", "tailwind")] }] : []),
      ...(all.length ? [{ label: "Use in a thread", icon: <SendIcon {...icon} />, divider: !root, onSelect: () => void dispatchEvent(new CustomEvent("friday:design-use")) }] : []),
      ...(readOnly
        ? []
        : [
            ...(all.length
              ? [
                  act(hidden ? "Show" : "Hide", "hide", hidden ? <EyeIcon {...icon} /> : <EyeOffIcon {...icon} />, { divider: true }),
                  act(locked ? "Unlock" : "Lock", "lock", locked ? <LockOpenIcon {...icon} /> : <LockIcon {...icon} />),
                ]
              : []),
            { label: "Delete", shortcut: IS_MAC ? "⌫" : "Del", icon: <Trash2Icon {...icon} />, danger: true, divider: !all.length, onSelect: () => run("delete") },
          ]),
    ];
  };
  const newFrame = useCallback(
    (s: (typeof SIZES)[number]) => {
      const { doc } = now.current;
      const root = blankNode("frame");
      const made = addFrame(doc, { name: freeName(doc, s.name), w: s.w, h: s.h, root: s.h === null ? { ...root, style: { ...root.style, "min-height": "160px" } } : root });
      put("adding a frame", { doc: made.doc, sel: { frame: made.frame.id, nodes: [] } });
      sync();
      post({ t: "fit", to: made.doc.frames.length > 1 ? "all" : { frame: made.frame.id } });
    },
    [put, sync, post],
  );

  // ── Notes ──

  const saveNote = (text: string) => {
    const c = card;
    setCard(null);
    if (!c) return;
    const words = text.trim().slice(0, 4000);
    if (c.id) return ed.edit(words ? "changing a note" : "deleting a note", (d) => ({ ...d, notes: words ? d.notes.map((n) => (n.id === c.id && n.text !== words ? { ...n, text: words } : n)) : d.notes.filter((n) => n.id !== c.id) }));
    if (!words) return;
    const note: DesignNote = { id: designId("n"), frame: c.on.frame, ...(c.on.node ? { node: c.on.node } : {}), x: c.on.x, y: c.on.y, text: words, by: ed.identity.name, at: Date.now() };
    ed.edit("adding a note", (d) => ({ ...d, notes: [...d.notes, note] }));
  };

  // ── Drawing this side ──

  const doc = useMemo(() => boardDocument({ mac: IS_MAC, app: [...new Set([...getRules().map((r) => r.shortcut), CHAT].map((s) => chord(s, IS_MAC)))], dark: document.documentElement.classList.contains("dark") }), []);
  const picked = sel.nodes.flatMap((id) => nodeIn(shown, id) ?? []);
  const takesFx = picked.length ? picked.filter((n) => n.tag !== "svg" && !VOID.has(n.tag)) : sel.frame && !sel.nodes.length ? [shown.frames.find((f) => f.id === sel.frame)?.root].filter((n): n is DNode => !!n) : [];
  const fxNow = takesFx.length ? (takesFx.every((n) => n.fx?.kind === takesFx[0]!.fx?.kind) ? (takesFx[0]!.fx ?? null) : null) : undefined;
  const said = placing || !/^(select|hand|image)$/.test(tool) ? `Click on the board to put the ${placing?.label ?? tool} down, or press Enter.` : picked.length > 1 ? `${picked.length} selected` : picked[0] ? `${layerName(picked[0])} selected` : sel.frames ? `${sel.frames.length} frames selected` : sel.frame ? `${shown.frames.find((f) => f.id === sel.frame)?.name ?? "Frame"} selected` : "";
  const setTool = useCallback((t: BoardTool) => (now.current.setTool(t), t !== "image" && frame.current?.focus()), []);
  const setPlaying = useCallback((on: boolean) => now.current.setPlaying(on), []);
  const zoomTo = useCallback((z: number) => post({ t: "zoom", z }), [post]);
  /** The app's own shortcut list, from the board's: its key, as the person has it, said once past the board. */
  const allKeys = useCallback(() => {
    setKeysOpen(false);
    const s = getRules().findLast((r) => r.command === "shortcuts.open")?.shortcut;
    if (!s) return;
    later(() => {
      passing = true;
      try {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: s.key, metaKey: s.metaKey || (s.modKey && IS_MAC), ctrlKey: s.ctrlKey || (s.modKey && !IS_MAC), shiftKey: s.shiftKey, altKey: s.altKey, bubbles: true, cancelable: true }));
      } finally {
        passing = false;
      }
    });
  }, []);
  const giveFx = useCallback((fx: Parameters<typeof setFx>[2]) => {
    const { sel, doc } = now.current;
    const ids = pickedIds(doc, sel);
    now.current.edit(fx ? "adding an effect" : "taking an effect off", (d) => setFx(d, ids, fx));
  }, []);
  const none = phase === "open" && !shown.frames.length && !adding && !asks.some((a) => a.status === "working");
  return (
    <div ref={host} className="dz-board" data-rulers={(seen.rulers && !readOnly) || undefined}>
      <iframe ref={frame} className="dz-board__frame" data-off={phase !== "open" || undefined} title="The board" name={doc} src="/api/frame" sandbox="allow-scripts" referrerPolicy="no-referrer" />
      <ContextMenu items={items} aria-label="What is selected" width={232} menuClassName="dz-board__menu">
        <div ref={spot} className="dz-board__spot" />
      </ContextMenu>
      {phase === "opening" && <div className="dz-board__over dz-board__wait"><Spinner size={18} label="Opening the board" /></div>}
      {phase === "failed" && (
        <div className="dz-board__over">
          <EmptyState bare icon={<CircleAlertIcon {...icon} />} title="The board didn't open" text="Check that Friday is still running, then try again." action={<Button size="sm" variant="secondary" onClick={onAgain}>Try again</Button>} />
        </div>
      )}
      {none && (
        <div className="dz-board__over dz-board__none">
          <EmptyState
            bare
            icon={<FrameIcon {...icon} />}
            title="Nothing here yet"
            text={readOnly ? "Ask for something to be designed." : "Ask for something to be designed, or start with a frame."}
            action={readOnly ? undefined : <>{SIZES.map((s) => <Button key={s.name} size="sm" variant="secondary" onClick={() => newFrame(s)}>{s.name}</Button>)}</>}
          />
        </div>
      )}
      {phase !== "failed" && <div className="dz-board__foot">
        {adding > 0 && <p className="dz-board__adding" role="status"><Spinner size={14} />Adding it</p>}
        <ToolBar tool={tool} placing={!!placing} playing={playing} zoom={zoom} readOnly={readOnly} fx={fxNow} selected={!!sel.frame} onTool={setTool} onFrame={newFrame} onFx={giveFx} onPlaying={setPlaying} onCommand={run} onZoom={zoomTo} keysOpen={keysOpen} onKeys={setKeysOpen} onAllKeys={allKeys} />
      </div>}
      {linking && (
        <LinkCard
          key={linking.ids.join()}
          at={linking.at}
          now={linking.ids.map((id) => ((n) => (n ? linkOf(n) : ""))(nodeIn(shown, id))).find(Boolean) ?? ""}
          onSave={(to) => (setLinking(null), ed.edit(to ? "adding a link" : "taking a link off", (d) => setLink(d, linking.ids, to)), frame.current?.focus())}
          onClose={() => (setLinking(null), frame.current?.focus())}
        />
      )}
      {card && <Note key={card.id ?? "new"} card={card} note={shown.notes.find((n) => n.id === card.id)} readOnly={readOnly} onSave={saveNote} onClose={() => setCard(null)} onDone={() => (setCard(null), ed.edit("finishing a note", (d) => ({ ...d, notes: d.notes.map((n) => (n.id === card.id ? { ...n, done: true } : n)) })))} onDelete={() => (setCard(null), ed.edit("deleting a note", (d) => ({ ...d, notes: d.notes.filter((n) => n.id !== card.id) })))} />}
      <input ref={chooser} type="file" accept="image/*" hidden aria-label="Picture to add" onChange={(e) => (void chosen(e.target.files?.[0]), (e.target.value = ""))} />
      <span className="dz-board__said" role="status">{said}</span>
    </div>
  );
}

const KEYS = keysOf(IS_MAC);
/** Heard while words are typed on the board too, as the app's own keys are. */
const CHAT = parseShortcut(keyFor("chat", IS_MAC)!)!;

/** The step new words are, which is taken back and made again with the words in it. */
const ADDING = "adding text";

/** The lines between pixels, and landing on them: this person's way of working, not the design's. */
const PIXELS_KEY = "friday.design.pixels";
function readPixels(): { grid: boolean; snap: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(PIXELS_KEY) ?? "{}") as { grid?: unknown; snap?: unknown } | null;
    return { grid: v?.grid !== false, snap: v?.snap !== false };
  } catch {
    return { grid: true, snap: true };
  }
}
function keepPixels(p: { grid: boolean; snap: boolean }): void {
  try {
    localStorage.setItem(PIXELS_KEY, JSON.stringify(p));
  } catch {
    // Kept for as long as the page is open.
  }
}

/** A menu gives the focus back as it closes; what needs the focus next waits for that. */
const later = (fn: () => void) => void setTimeout(fn, 30);

const ZOOMS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8, 16];
const nextZoom = (z: number, up: boolean) => (up ? ZOOMS.find((x) => x > z * 1.01) : ZOOMS.findLast((x) => x < z * 0.99)) ?? z;

/** A picture kept with the design, as an element as wide as it is, up to a size that can be worked with. */
async function pictureOf(ed: DesignEditor, f: File): Promise<DNode> {
  const wide = await createImageBitmap(f).then((b) => (b.close(), b.width), () => 320);
  return pictureNode(await ed.addAsset(f), f.name, Math.min(480, wide));
}

/**
 * Onto the clipboard with every mark in it. A copy event of the page's own does that; the newer way takes out what it doesn't know,
 * and is for a browser that won't let the first happen.
 */
async function writeOut(clip: Clip, write: (d: DataTransfer) => void): Promise<void> {
  let done = false;
  const on = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    write(e.clipboardData);
    done = true;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  addEventListener("copy", on, true);
  try {
    document.execCommand("copy");
  } finally {
    removeEventListener("copy", on, true);
  }
  if (done) return;
  await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([clip.html], { type: "text/html" }), "text/plain": new Blob([clip.text], { type: "text/plain" }) })]);
}

/** Where what is selected leads, asked beside it. */
function LinkCard({ at, now, onSave, onClose }: { at: { x: number; y: number }; now: string; onSave: (to: string) => void; onClose: () => void }) {
  const spot = useRef<HTMLSpanElement>(null);
  const [to, setTo] = useState(now);
  const [up, setUp] = useState(false);
  useEffect(() => setUp(true), []);
  const bad = !!to.trim() && !okAttr("href", asLink(to));
  return (
    <span ref={spot} className="dz-board__note" style={{ left: at.x, top: at.y } as CSSProperties}>
      <Popover open={up} onClose={onClose} anchor={spot} side="bottom" align="center" offset={10} width={280} focusOnOpen aria-label="Link">
        <form className="dz-board__link" onSubmit={(e) => (e.preventDefault(), bad || onSave(to))}>
          <TextField size="sm" aria-label="Where it leads" placeholder="https://" value={to} error={bad ? "That address can't be used" : undefined} onChange={(e) => setTo(e.target.value)} />
          {now && <Tooltip content="Take the link off"><IconButton title="" size="sm" label="Take the link off" icon={<UnlinkIcon size={14} strokeWidth={1.6} />} onClick={() => onSave("")} /></Tooltip>}
          <Button size="sm" type="submit" disabled={bad || !to.trim() || to.trim() === now}>{now ? "Save" : "Add"}</Button>
        </form>
      </Popover>
    </span>
  );
}

/** A note, being written or read, beside its mark. */
function Note({ card, note, readOnly, onSave, onClose, onDone, onDelete }: { card: NoteCard; note?: DesignNote; readOnly: boolean; onSave: (text: string) => void; onClose: () => void; onDone: () => void; onDelete: () => void }) {
  const at = useRef<HTMLSpanElement>(null);
  const [text, setText] = useState(note?.text ?? "");
  const [up, setUp] = useState(false);
  useEffect(() => setUp(true), []);
  // The card follows its mark as the board moves: the kit places it again on a scroll, and this is one.
  useLayoutEffect(() => void dispatchEvent(new Event("scroll")), [card.at.x, card.at.y]);
  // However it is closed, what was written is kept.
  const close = () => (text.trim() && text.trim() !== (note?.text ?? "") ? onSave(text) : onClose());
  return (
    <span ref={at} className="dz-board__note" style={{ left: card.at.x, top: card.at.y } as CSSProperties}>
      {!card.id && <span className="dz-board__pin" aria-hidden="true" />}
      <Popover open={up} onClose={close} anchor={at} side="right" align="start" offset={14} width={264} aria-label={note ? `Note from ${note.by}` : "New note"}>
        <TextArea aria-label="Note" placeholder="What should change here?" minRows={2} maxRows={8} maxLength={4000} value={text} readOnly={readOnly && !!note} onChange={(e) => setText(e.target.value)} onSubmitShortcut={() => onSave(text)} />
        <div className="dz-board__noterow">
          {note && <span className="dz-board__by">{note.by}</span>}
          {note && <Tooltip content="Delete"><IconButton title="" size="sm" label="Delete the note" icon={<Trash2Icon size={14} strokeWidth={1.6} />} onClick={onDelete} /></Tooltip>}
          {note && text.trim() === note.text ? <Button size="sm" variant="secondary" icon={<CheckIcon size={14} strokeWidth={1.75} />} onClick={onDone}>Done</Button> : <Button size="sm" disabled={!text.trim()} onClick={() => onSave(text)}>{note ? "Save" : "Add"}</Button>}
        </div>
      </Popover>
    </span>
  );
}
