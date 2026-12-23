/**
 * The Design page: every design as a tile (Shelf.tsx), or the one that is open, its board in the middle and its panels either side.
 *
 * What the parts share is one store per design (use-design.ts). Each part is handed an editor of its own and drawn again only for
 * what it reads, so nothing here may read more of the design than it shows: a pointer moving over the board would draw it all.
 */
import { Activity, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowLeftIcon, CircleAlertIcon, CopyIcon, FolderIcon, FolderSearchIcon, HistoryIcon, LayersIcon, MessageSquareIcon, MoreHorizontalIcon, PanelLeftCloseIcon, PanelLeftIcon, PanelRightIcon, PencilIcon, Redo2Icon, RefreshCwIcon, SendIcon, Settings2Icon, Trash2Icon, Undo2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { Dialog } from "@/components/affect/dialog";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { EmptyState } from "@/components/affect/empty-state";
import { IconButton } from "@/components/affect/icon-button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/affect/resizable";
import { SegmentedControl } from "@/components/affect/segmented-control";
import { Loading, Skeleton } from "@/components/affect/skeleton";
import { Spinner } from "@/components/affect/spinner";
import { TextField } from "@/components/affect/text-field";
import { Tooltip } from "@/components/affect/tooltip";
import { Guard, GuardPanel } from "../guard.js";
import { recentProjects } from "../projects-api.js";
import type { Identity } from "../storage.js";
import { agoWords, ConfirmDialog, isTyping, uiZoom, type Confirmation } from "../ui.js";
import { WorkspaceCard } from "../Workspace.js";
import { fullness } from "../../design-ops.js";
import { framesOf } from "../../design-model.js";
import { Chat } from "./AskBox.js";
import { Board } from "./Board.js";
import { doIt, onCommand, onShowPanel, type NewCommand, type Panel } from "./commands.js";
import { Components } from "./Components.js";
import { Inspector } from "./Inspector.js";
import { Layers } from "./Layers.js";
import { Notes, NOTES_ON } from "./Notes.js";
import { askDelete, folderOf, Shelf } from "./Shelf.js";
import { Tokens, TOKENS_ON } from "./Tokens.js";
import type { PanelProps } from "./types.js";
import { EXPORT_ON, Exporting } from "./inspect-export.js";
import { UseInThread, type UseWhat } from "./UseInThread.js";
import { designApi, type DesignStore, designStore, editorFor, keepCopy, say, useDesign, useEditor, whyNot, withProject } from "./use-design.js";
import { Versions, VERSIONS_ON } from "./Versions.js";
import "./design.css";

/** The switch to your own app in the middle of the page. Off until that part is built (YourApp.tsx): on, everything for it is here. */
const YOUR_APP: boolean = false;
const YourApp = lazy(() => import("./YourApp.js").then((m) => ({ default: m.YourApp })));
const Toaster = lazy(() => import("@/components/affect-pro/toaster").then((m) => ({ default: m.Toaster })));

const icon = { size: 16, strokeWidth: 1.5 } as const;
const MAC = /Mac|iPhone|iPad/.test(typeof navigator === "undefined" ? "" : navigator.platform);
const mod = (key: string, shift = false) => (MAC ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`);

/** `id`: the design open, "new" to make one, or null for the shelf. */
export function DesignPage({ identity, id, onOpen, onSession }: { identity: Identity; id: string | null; onOpen: (id: string | null) => void; onSession: (sid: string, invite: string) => void }) {
  if (id && id !== "new") return <Editor key={id} identity={identity} id={id} onOpen={onOpen} onSession={onSession} />;
  return (
    <div className="page conns-page dz-page px-6! max-[640px]:px-4!">
      <div className="page-inner">{id === "new" ? <Making onOpen={onOpen} /> : <Shelf identity={identity} onOpen={onOpen} />}</div>
      <Suspense>
        <Toaster id="design" position="bottom-center" label="Design" />
      </Suspense>
    </div>
  );
}

let making: Promise<string> | null = null;
/** "New design" from the command palette: made, then opened in this address's place. */
function Making({ onOpen }: { onOpen: (id: string | null) => void }) {
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    let gone = false;
    // Kept outside the page: React may run this twice, and one press makes one design.
    making ??= designApi
      .make({})
      .then((d) => d.id)
      .finally(() => (making = null));
    making.then(
      (id) => !gone && open.current(id),
      (e: unknown) => {
        if (gone) return;
        say(whyNot(e), { tone: "bad" });
        open.current(null);
      },
    );
    return () => void (gone = true);
  }, []);
  return (
    <div className="dz-making">
      <Spinner size={18} label="Making a design" />
    </div>
  );
}

// ── The design that is open ──

type EditorProps = { onOpen: (id: string | null) => void; onSession: (sid: string, invite: string) => void };

function Editor({ identity, id, ...go }: EditorProps & { identity: Identity; id: string }) {
  // The same person for as long as the page is open: a new object for them must not open the design again.
  const store = useMemo(() => designStore(identity, id), [identity.id, id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => store.enter(), [store]);
  const phase = useDesign(store, (s) => s.phase);
  const name = useDesign(store, (s) => s.doc.name);
  useEffect(() => {
    if (name) document.title = `${name} · Friday`;
  }, [name]);
  return (
    <div className="page conns-page dz-page dz-page--open">
      <h1 className="sr-only">{name || "Design"}</h1>
      {phase === "ready" ? <Open store={store} {...go} /> : phase === "loading" ? <Wait /> : <NotOpen store={store} gone={phase === "gone"} onOpen={go.onOpen} />}
    </div>
  );
}

function Wait() {
  return (
    <Loading label="Opening the design" className="dz-open">
      <div className="dz-wait-side">
        {[62, 100, 48, 70, 58, 66, 40].map((w, i) => (
          <Skeleton key={i} width={`${w}%`} height={i === 1 ? 32 : 12} />
        ))}
      </div>
    </Loading>
  );
}

function NotOpen({ store, gone, onOpen }: { store: DesignStore; gone: boolean; onOpen: (id: string | null) => void }) {
  const why = useDesign(store, (s) => s.why);
  const left = useDesign(store, (s) => s.doc.frames.length);
  const [busy, setBusy] = useState(false);
  const back = (
    <Button variant="secondary" onClick={() => onOpen(null)}>
      All designs
    </Button>
  );
  const keep = () => {
    setBusy(true);
    void keepCopy(store.state).then(onOpen, (e: unknown) => (setBusy(false), say(whyNot(e), { tone: "bad" })));
  };
  return (
    <div className="dz-open dz-open--not">
      {gone ? (
        <EmptyState
          bare
          icon={<Trash2Icon {...icon} />}
          title="This design was deleted"
          text={left ? "What you had open can be kept as a new design." : undefined}
          action={
            <>
              {left > 0 && (
                <Button loading={busy} onClick={keep}>
                  Keep a copy
                </Button>
              )}
              {back}
            </>
          }
        />
      ) : (
        <EmptyState
          bare
          icon={<CircleAlertIcon {...icon} />}
          title="Couldn't open this design"
          text={<span role="alert">{why}</span>}
          action={
            <>
              <Button onClick={() => void store.open()}>Try again</Button>
              {back}
            </>
          }
        />
      )}
      <Said />
    </div>
  );
}

/** What is said once, over the board's foot and clear of its tools. */
const Said = memo(function Said() {
  return (
    <Suspense>
      <Toaster id="design" inline position="bottom-center" offset={68} label="Design" />
    </Suspense>
  );
});

// ── One part, with an editor of its own ──

const Part = memo(function Part({ store, of, what }: { store: DesignStore; of: ComponentType<PanelProps>; what: string }) {
  return (
    <Held store={store} what={what}>
      <Handed store={store} of={of} />
    </Held>
  );
});
function Handed({ store, of: Of }: { store: DesignStore; of: ComponentType<PanelProps> }) {
  const ed = useEditor(store);
  return <Of ed={ed} />;
}
/** A part that can't be drawn says so in its own place, and tries again with the next thing selected: the design and the rest go on. */
function Held({ store, what, children }: { store: DesignStore; what: string; children: ReactNode }) {
  const sel = useDesign(store, (s) => s.sel);
  return (
    <Guard where={what} reset={sel} fallback={(caught) => <GuardPanel caught={caught} title={`Couldn't show the ${what}`} />}>
      {children}
    </Guard>
  );
}

// ── The panels' sizes ──

/** Wide enough to read a chat in, which is its first tab, and for its four tabs to be as wide as each other. */
const LEFT = { is: 348, min: 260, max: 520 };
const RIGHT = { is: 268, min: 250, max: 460 };
const BOARD_MIN = 320;
interface Panels {
  left: number;
  right: number;
  noLeft: boolean;
  noRight: boolean;
}
const PANELS_KEY = "friday.design.panels";
const within = (v: unknown, r: typeof LEFT) => (typeof v === "number" && Number.isFinite(v) ? Math.min(r.max, Math.max(r.min, v)) : r.is);
function keptPanels(): Panels {
  let v: Partial<Panels> = {};
  try {
    v = (JSON.parse(localStorage.getItem(PANELS_KEY) ?? "{}") as Partial<Panels> | null) ?? {};
  } catch {
    // As they first are.
  }
  // Kept before the chat was in the left panel: that width was for the layers alone.
  if ("chat" in v) v = { right: v.right, noLeft: v.noLeft, noRight: v.noRight } as Partial<Panels>;
  // 320 was where it began before its tabs were made one width: nobody's own choice.
  return { left: v.left === 320 ? LEFT.is : within(v.left, LEFT), right: within(v.right, RIGHT), noLeft: v.noLeft === true, noRight: v.noRight === true };
}
function keepPanels(p: Panels) {
  try {
    localStorage.setItem(PANELS_KEY, JSON.stringify(p));
  } catch {
    // Kept for this visit only.
  }
}

/** How wide the page is. Under 900 across the window, or with no room for both panels and a board, the panels are sheets. */
function useRoom() {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(() => ({ width: innerWidth - 52, narrow: innerWidth < 900 }));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const width = el.clientWidth;
      if (!width) return;
      const narrow = innerWidth < 900 || width < LEFT.min + RIGHT.min + BOARD_MIN + 2;
      setRoom((was) => (was.width === width && was.narrow === narrow ? was : { width, narrow }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, room] as const;
}

type Tab = "chat" | "layers" | "components" | "tokens";
const TABS: { id: Tab; label: string; of: ComponentType<PanelProps> }[] = [
  { id: "chat", label: "Chat", of: Chat },
  { id: "layers", label: "Layers", of: Layers },
  { id: "components", label: "Components", of: Components },
  ...(TOKENS_ON ? [{ id: "tokens" as const, label: "Tokens", of: Tokens }] : []),
];
const TAB_KEY = "friday.design.tab";
function keptTab(): Tab {
  try {
    return TABS.find((t) => t.id === localStorage.getItem(TAB_KEY))?.id ?? "chat";
  } catch {
    return "chat";
  }
}
/** What is shown in the inspector's place until it is closed. */
type Aside = "versions" | "notes";
const ASIDES: { id: Aside; label: string; of: ComponentType<PanelProps> }[] = [
  ...(VERSIONS_ON ? [{ id: "versions" as const, label: "Versions", of: Versions }] : []),
  ...(NOTES_ON ? [{ id: "notes" as const, label: "Notes", of: Notes }] : []),
];
type Sheet = "chat" | "layers" | "design" | Aside;
const SHEETS: { id: Sheet; label: string; icon: ReactNode }[] = [
  { id: "chat", label: "Chat", icon: <MessageSquareIcon {...icon} /> },
  { id: "layers", label: "Layers", icon: <LayersIcon {...icon} /> },
  { id: "design", label: "Design", icon: <Settings2Icon {...icon} /> },
];

function Open({ store, onOpen, onSession }: EditorProps & { store: DesignStore }) {
  const [root, { width, narrow }] = useRoom();
  const [panels, setPanels] = useState(keptPanels);
  /** Said anew when the sizes are set from here: the kit's panels read their size once for each id. */
  const [turn, setTurn] = useState(0);
  // With nothing on the board yet, asking for something is what comes first, whichever tab was open last.
  const [tab, setTab] = useState<Tab>(() => (store.state.doc.frames.length ? keptTab() : "chat"));
  const [aside, setAside] = useState<Aside | null>(null);
  const [view, setView] = useState<"board" | "app">("board");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [use, setUse] = useState<UseWhat | null>(null);
  const project = useProject(store);

  const latest = useRef(panels);
  latest.current = panels;
  useEffect(() => {
    const t = setTimeout(() => keepPanels(panels), 200);
    return () => clearTimeout(t);
  }, [panels]);
  // And on the way out: a side bar closed just before a reload, or before going to another page, stays closed.
  useEffect(() => {
    const flush = () => keepPanels(latest.current);
    addEventListener("pagehide", flush);
    return () => (removeEventListener("pagehide", flush), flush());
  }, []);
  const put = useCallback((patch: Partial<Panels> | ((p: Panels) => Partial<Panels>)) => {
    setPanels((p) => ({ ...p, ...(typeof patch === "function" ? patch(p) : patch) }));
    setTurn((n) => n + 1);
  }, []);
  /** All of them, together: whichever is open goes, and when none is they come back. */
  const togglePanels = useCallback(() => put((p) => (p.noLeft && p.noRight ? { noLeft: false, noRight: false } : { noLeft: true, noRight: true })), [put]);
  const pickTab = useCallback((t: Tab) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      // For this visit only.
    }
  }, []);

  const now = useRef({ narrow, view });
  now.current = { narrow, view };
  const pickProject = project.pick;
  const show = useCallback((panel: Panel) => {
    const { narrow } = now.current;
    const beside = ASIDES.find((a) => a.id === panel)?.id;
    if (panel === "design" || beside) {
      setAside(beside ?? null);
      return narrow ? setSheet(panel as Sheet) : put((p) => (p.noRight ? { noRight: false } : {}));
    }
    const t = TABS.find((t) => t.id === panel)?.id;
    if (!t) return;
    pickTab(t);
    if (narrow) setSheet(t === "chat" ? "chat" : "layers");
    else put((p) => (p.noLeft ? { noLeft: false } : {}));
  }, [put, pickTab]);
  const toChat = useCallback(() => {
    show("chat");
    // Once it is there: it may be coming back from being hidden.
    let tries = 0;
    const look = () => {
      const box = root.current?.querySelector<HTMLTextAreaElement>(".dz-chat textarea");
      if (box?.offsetParent && !box.closest("[inert]")) box.focus();
      else if (tries++ < 30) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, [show, root]);
  useEffect(() => {
    const editor = editorFor(store);
    const does = Object.entries(doIt()).flatMap(([name, fn]) => (fn ? [[name, () => fn(editor())] as const] : []));
    const own: Partial<Record<NewCommand | "chat", () => void>> = { chat: toChat, ...(VERSIONS_ON ? { versions: () => show("versions") } : {}) };
    const off = [onCommand({ ...own, ...Object.fromEntries(does) }), onShowPanel(show)];
    return () => off.forEach((fn) => fn());
  }, [store, show, toChat]);
  useEffect(() => {
    const ask = () => {
      const from = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      // Its menu is over the page and a sheet would be over the menu.
      setSheet(null);
      pickProject(from);
    };
    const useIt = (e: Event) => setUse(whatOf((e as CustomEvent<unknown>).detail, store));
    addEventListener("friday:design-project", ask);
    addEventListener("friday:design-use", useIt);
    return () => {
      removeEventListener("friday:design-project", ask);
      removeEventListener("friday:design-use", useIt);
    };
  }, [store, pickProject]);

  // On a phone the sheet covers the board: it goes when what comes next happens there.
  const placing = useDesign(store, (s) => s.placing);
  const asks = useDesign(store, (s) => s.asks.length);
  const asked = useRef(asks);
  useEffect(() => {
    if (placing) setSheet(null);
  }, [placing]);
  useEffect(() => {
    if (asks > asked.current) setSheet((s) => (s === "chat" ? null : s));
    asked.current = asks;
  }, [asks]);
  useEffect(() => {
    if (!narrow) setSheet(null);
  }, [narrow]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || !(MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) || behind(root.current)) return;
      const k = e.key.toLowerCase();
      if (k === "l" && !e.shiftKey) toChat();
      else if ((e.key === "\\" || e.code === "Backslash") && !e.shiftKey && !now.current.narrow) togglePanels();
      // Nothing to take back that can be seen while the app is in front of the board.
      else if (isTyping(e.target) || now.current.view !== "board") return;
      else if (k === "z") store.acts[e.shiftKey ? "redo" : "undo"]();
      else if (k === "y" && !MAC && !e.shiftKey) store.acts.redo();
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [store, togglePanels, toChat]);

  const first = <First store={store} project={project} narrow={narrow} onShow={show} onHide={togglePanels} onHideLeft={narrow ? undefined : () => put({ noLeft: true })} onOpen={onOpen} onSession={onSession} />;
  // In percent of the panels' own room (the hairlines between them take a pixel each), and never less than the board needs.
  const room = Math.max(1, width - 1);
  const spare = room - BOARD_MIN - (panels.noLeft ? 0 : panels.left) - (panels.noRight ? 0 : panels.right);
  // The left gives way first: the inspector's fields have nothing to spare.
  const left = Math.max(LEFT.min, panels.left + Math.min(0, spare));
  const right = Math.max(RIGHT.min, panels.right + Math.min(0, spare + panels.left - left));
  const pc = (px: number) => (px / room) * 100;
  const at = `${width}-${turn}`;
  const onLayout = (sizes: number[]) => {
    const [l = 0, , r = 0] = sizes.map((s) => (s / 100) * room);
    setPanels((p) => ({ ...p, left: l < 1 ? p.left : Math.round(l), right: r < 1 ? p.right : Math.round(r), noLeft: l < 1, noRight: r < 1 }));
  };
  const handle = (label: string, no: "noLeft" | "noRight", side: "left" | "right", is: number) => ({
    "aria-label": label,
    // Folded with Enter and set back with a double click by the page, which remembers the size to come back to.
    onKeyDownCapture: (e: ReactKeyboardEvent) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      put((p) => ({ [no]: !p[no] }));
    },
    onDoubleClick: () => put({ [side]: is, [no]: false }),
  });
  const shut = { overflow: "hidden" } as const;
  return (
    <div ref={root} className="dz-open" data-narrow={narrow || undefined}>
      {narrow && <div className="dz-top">{first}</div>}
      <ResizablePanelGroup className="dz-group" onLayout={onLayout} keyboardStep={2}>
        {!narrow && (
          <ResizablePanel key="left" id={`dz-left-${at}`} defaultSize={panels.noLeft ? 0 : pc(left)} minSize={pc(LEFT.min)} maxSize={pc(LEFT.max)} collapsible style={shut}>
            <aside className="dz-side dz-side--left" aria-label="Chat, layers and components">
              {first}
              <Left store={store} tab={tab} onTab={pickTab} shown={!panels.noLeft} />
            </aside>
          </ResizablePanel>
        )}
        {!narrow && <ResizableHandle key="handle-left" {...handle("Resize the left panel", "noLeft", "left", LEFT.is)} />}
        <ResizablePanel key="mid" id={`dz-mid-${at}`} minSize={narrow ? 0 : pc(BOARD_MIN)} style={shut}>
          <div className="dz-mid">
            {/* Hidden rather than gone while Your app is shown: it holds every frame as drawn, and a picture can still be taken of one. */}
            <div className="dz-mid__view" id="dz-view-board" {...(YOUR_APP ? { role: "tabpanel", "aria-label": "Board" } : {})} inert={view !== "board"} data-off={view !== "board" || undefined}>
              <Part store={store} of={Board} what="board" />
            </div>
            {YOUR_APP && view === "app" && (
              <div className="dz-mid__view" id="dz-view-app" role="tabpanel" aria-label="Your app">
                <Suspense fallback={<div className="dz-making"><Spinner size={18} label="Opening your app" /></div>}>
                  <Part store={store} of={YourApp} what="app" />
                </Suspense>
              </div>
            )}
            <Floats store={store} view={view} onView={setView} compact={(narrow ? width : room - (panels.noLeft ? 0 : left) - (panels.noRight ? 0 : right)) < 480} onUse={() => setUse(whatOf(null, store))} onLeft={!narrow && panels.noLeft ? () => put({ noLeft: false }) : undefined} onRight={!narrow && panels.noRight ? () => put({ noRight: false }) : undefined} />
            <Said />
          </div>
        </ResizablePanel>
        {!narrow && <ResizableHandle key="handle-right" {...handle("Resize the right panel", "noRight", "right", RIGHT.is)} />}
        {!narrow && (
          <ResizablePanel key="right" id={`dz-right-${at}`} defaultSize={panels.noRight ? 0 : pc(right)} minSize={pc(RIGHT.min)} maxSize={pc(RIGHT.max)} collapsible style={shut}>
            {/* The panel names itself (Inspector.tsx). */}
            <div className="dz-side">
              {aside ? <Beside store={store} what={aside} onClose={() => setAside(null)} /> : <Part store={store} of={Inspector} what="design panel" />}
            </div>
          </ResizablePanel>
        )}
      </ResizablePanelGroup>
      {narrow && <Foot store={store} sheet={sheet} onSheet={setSheet} />}
      {narrow && <Sheets store={store} sheet={sheet} tab={tab} onTab={pickTab} onClose={() => setSheet(null)} />}
      {project.menu}
      {EXPORT_ON && <Part store={store} of={Exporting} what="export" />}
      {use && <Use store={store} what={use} onClose={() => setUse(null)} onSession={onSession} />}
    </div>
  );
}

/** Versions or notes, in the inspector's place: its name, a way back, and what it holds. */
function Beside({ store, what, onClose }: { store: DesignStore; what: Aside; onClose: () => void }) {
  const { label, of } = ASIDES.find((a) => a.id === what)!;
  return (
    <aside className="dz-beside" aria-label={label}>
      <div className="dz-beside__head">
        <h2>{label}</h2>
        <Tooltip content="Close" side="bottom" align="end">
          <IconButton title="" label={`Close ${label.toLowerCase()}`} icon={<XIcon {...icon} />} onClick={onClose} />
        </Tooltip>
      </div>
      <Part store={store} of={of} what={label.toLowerCase()} />
    </aside>
  );
}

function Use({ store, ...rest }: { store: DesignStore; what: UseWhat; onClose: () => void; onSession: EditorProps["onSession"] }) {
  const ed = useEditor(store);
  return <UseInThread ed={ed} {...rest} />;
}
/** Something else has the keys: a dialog over the page, the app's own included. Not the page's own sheets, which its keys work under. */
const behind = (page: HTMLElement | null) => !!document.querySelector("dialog:modal") || [...document.querySelectorAll('[aria-modal="true"]')].some((d) => !page?.contains(d));
/** What to send: what the event names, else all that is selected, else the whole design. */
function whatOf(detail: unknown, store: DesignStore): UseWhat {
  const d = (detail && typeof detail === "object" ? detail : {}) as Record<string, unknown>;
  const ids = (...of: unknown[]) => of.flat().filter((x): x is string => typeof x === "string");
  const nodes = ids(d.node, d.nodes);
  if (nodes.length) return { nodes };
  const frames = ids(d.frame, d.frames);
  if (frames.length) return { frames };
  const { sel } = store.state;
  return sel.nodes.length ? { nodes: sel.nodes } : { frames: framesOf(sel) };
}

/**
 * The chat, the layers and the rest, one at a time; the others keep what was open in them and do no work. `shown`: the panel is.
 * `without`: on a phone the chat has a sheet of its own.
 */
const Left = memo(function Left({ store, tab, onTab, shown = true, without }: { store: DesignStore; tab: Tab; onTab: (t: Tab) => void; shown?: boolean; without?: Tab }) {
  const tabs = TABS.filter((t) => t.id !== without);
  const on = tabs.some((t) => t.id === tab) ? tab : tabs[0]!.id;
  const [seen, setSeen] = useState<Tab[]>([on]);
  if (!seen.includes(on)) setSeen([...seen, on]);
  const chat = useChatNews(store, on === "chat" && shown);
  return (
    <>
      <div className="dz-tabs">
        <SegmentedControl
          kind="tabs"
          variant="tray"
          fullWidth
          aria-label="Left panel"
          value={on}
          onChange={onTab}
          options={tabs.map((t) => ({ value: t.id, label: t.id === "chat" && on !== "chat" && chat ? <span className="dz-tabs__news">{t.label}{chat === "drawing" ? <Spinner size={12} label="Being drawn" /> : <span className="dz-tabs__dot"><span className="sr-only">New answer</span></span>}</span> : t.label, controls: `dz-tab-${t.id}` }))}
        />
      </div>
      {tabs.map((t) => seen.includes(t.id) && (
        <Activity key={t.id} mode={t.id === on ? "visible" : "hidden"}>
          <div className="dz-tab" id={`dz-tab-${t.id}`} role="tabpanel" aria-label={t.label}>
            <Part store={store} of={t.of} what={t.label.toLowerCase()} />
          </div>
        </Activity>
      ))}
    </>
  );
});
/** What goes on in the chat while something else is open: a design being drawn, or an answer that came since the chat was last in sight. */
function useChatNews(store: DesignStore, inSight: boolean): "drawing" | "answer" | null {
  const drawing = useDesign(store, (s) => s.asks.some((a) => a.status === "working"));
  const ended = useDesign(store, (s) => s.asks.filter((a) => a.status !== "working").length);
  const [seen, setSeen] = useState(ended);
  if (seen !== ended && (inSight || ended < seen)) setSeen(ended);
  return drawing ? "drawing" : ended > seen && !inSight ? "answer" : null;
}

// ── Over the board ──

/** What an undo would undo, after the word: "Undo moving". */
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const Floats = memo(function Floats({ store, view, compact, onView, onUse, onLeft, onRight }: { store: DesignStore; view: "board" | "app"; /** No room for the button's words. */ compact: boolean; onView: (v: "board" | "app") => void; onUse: () => void; onLeft?: (() => void) | undefined; onRight?: (() => void) | undefined }) {
  const undoes = useDesign(store, (s) => s.undoes);
  const redoes = useDesign(store, (s) => s.redoes);
  const none = useDesign(store, (s) => !s.doc.frames.length);
  const undo = undoes ? `Undo ${lower(undoes)}` : "Undo";
  const redo = redoes ? `Redo ${lower(redoes)}` : "Redo";
  return (
    <div className="dz-floats">
      <div className="dz-floats__side">
        {onLeft && (
          <Tooltip content="Show the left panel" side="bottom" align="start">
            <IconButton title="" variant="secondary" label="Show the left panel" icon={<PanelLeftIcon {...icon} />} onClick={onLeft} />
          </Tooltip>
        )}
        {YOUR_APP && (
          <SegmentedControl
            kind="tabs"
            variant="tray"
            aria-label="What is in the middle"
            value={view}
            onChange={onView}
            options={[
              { value: "board", label: "Board", controls: "dz-view-board" },
              { value: "app", label: "Your app", controls: "dz-view-app" },
            ]}
          />
        )}
      </div>
      <div className="dz-floats__side">
        {view === "board" && (
          <>
            <Tooltip content={undo} shortcut={mod("Z")} side="bottom">
              <IconButton title="" label={undo} icon={<Undo2Icon {...icon} />} aria-disabled={!undoes || undefined} onClick={() => store.acts.undo()} />
            </Tooltip>
            <Tooltip content={redo} shortcut={MAC ? mod("Z", true) : "Ctrl+Y"} side="bottom">
              <IconButton title="" label={redo} icon={<Redo2Icon {...icon} />} aria-disabled={!redoes || undefined} onClick={() => store.acts.redo()} />
            </Tooltip>
            {compact ? (
              <Tooltip content="Use in a thread" side="bottom" align="end">
                <IconButton title="" variant="primary" label="Use in a thread" icon={<SendIcon {...icon} />} disabled={none} onClick={onUse} />
              </Tooltip>
            ) : (
              <Button icon={<SendIcon {...icon} />} disabled={none} onClick={onUse}>
                Use in a thread
              </Button>
            )}
          </>
        )}
        {onRight && (
          <Tooltip content="Show the right panel" side="bottom" align="end">
            <IconButton title="" variant="secondary" label="Show the right panel" icon={<PanelRightIcon {...icon} />} onClick={onRight} />
          </Tooltip>
        )}
      </div>
    </div>
  );
});

// ── On a phone ──

const Foot = memo(function Foot({ store, sheet, onSheet }: { store: DesignStore; sheet: Sheet | null; onSheet: (s: Sheet) => void }) {
  const drawing = useDesign(store, (s) => s.asks.some((a) => a.status === "working"));
  return (
    <div className="dz-foot" role="toolbar" aria-label="Panels">
      {SHEETS.map((s) => (
        <Button key={s.id} variant="ghost" size="lg" aria-haspopup="dialog" aria-expanded={sheet === s.id} icon={s.id === "chat" && drawing ? <Spinner size={14} label="Being drawn" /> : s.icon} onClick={() => onSheet(s.id)}>
          {s.label}
        </Button>
      ))}
    </div>
  );
});

/**
 * The panels as sheets. Kept inside the page rather than over the whole window: a modal dialog leaves everything outside it out of
 * reach, and the menus in the panels open outside it.
 */
function Sheets({ store, sheet, tab, onTab, onClose }: { store: DesignStore; sheet: Sheet | null; tab: Tab; onTab: (t: Tab) => void; onClose: () => void }) {
  // Still drawn while it slides away.
  const last = useRef<Sheet>("chat");
  if (sheet) last.current = sheet;
  const what = last.current;
  const beside = ASIDES.find((a) => a.id === what);
  return (
    <Dialog contained open={sheet !== null} onOpenChange={(on) => !on && onClose()} title={beside?.label ?? (what === "layers" ? TABS.find((t) => t.id === tab && t.id !== "chat")?.label : undefined) ?? SHEETS.find((s) => s.id === what)!.label} className="dz-sheet">
      <div className="dz-sheet__in" data-what={what}>
        {what === "layers" ? <Left store={store} tab={tab} onTab={onTab} without="chat" /> : <Part store={store} of={what === "chat" ? Chat : (beside?.of ?? Inspector)} what={what === "design" ? "design panel" : what} />}
      </div>
    </Dialog>
  );
}

// ── The first row ──

type Project = ReturnType<typeof useProject>;

const First = memo(function First({ store, project, narrow, onShow, onHide, onHideLeft, onOpen, onSession }: EditorProps & { store: DesignStore; project: Project; narrow: boolean; onShow: (p: Panel) => void; onHide: () => void; /** The left panel's own close, beside its name (Arun, 2026-12-22: "a proper side bar close button for the left panel"). */ onHideLeft?: (() => void) | undefined }) {
  const name = useDesign(store, (s) => s.doc.name);
  const uses = useDesign(store, (s) => s.doc.uses);
  const [naming, setNaming] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [copying, setCopying] = useState(false);
  const more = useRef<HTMLButtonElement>(null);

  const rename = (to: string) => {
    setNaming(false);
    const next = to.trim().slice(0, 120);
    if (next && next !== name) store.acts.edit("renaming the design", (d) => ({ ...d, name: next }));
  };
  const duplicate = async () => {
    if (copying) return;
    setCopying(true);
    try {
      await store.save();
      const d = await designApi.copy(store.id);
      say(`This is ${d.name}`, { tone: "ok" });
      onOpen(d.id);
    } catch (e) {
      say(whyNot(e), { tone: "bad" });
    } finally {
      setCopying(false);
    }
  };
  const seen = new Set<string>();
  const threads = [...uses].sort((a, b) => b.at - a.at).filter((u) => !seen.has(u.sid) && seen.add(u.sid)).slice(0, 12);
  const items: DropdownMenuItem[] = [
    { label: "Rename", icon: <PencilIcon {...icon} />, onSelect: () => setNaming(true) },
    { label: "Project", icon: <FolderIcon {...icon} />, submenu: project.items(() => more.current) },
    ...(threads.length ? [{ label: "Used in", icon: <SendIcon {...icon} />, submenu: threads.map((u) => ({ label: u.title || "Thread", description: agoWords(u.at), onSelect: () => onSession(u.sid, u.invite) })) }] : []),
    ...ASIDES.map((a) => ({ label: a.label, icon: a.id === "versions" ? <HistoryIcon {...icon} /> : <MessageSquareIcon {...icon} />, onSelect: () => onShow(a.id) })),
    { label: "Duplicate", icon: <CopyIcon {...icon} />, disabled: copying, onSelect: () => void duplicate() },
    ...(narrow ? [] : [{ label: "Hide panels", icon: <PanelLeftIcon {...icon} />, shortcut: mod("\\"), divider: true, onSelect: onHide }]),
    { label: "Delete", icon: <Trash2Icon {...icon} />, danger: true, divider: true, onSelect: () => setConfirm(askDelete({ id: store.id, name }, () => onOpen(null))) },
  ];
  return (
    <div className="dz-first">
      <Tooltip content="All designs" side="bottom" align="start">
        <IconButton title="" label="All designs" icon={<ArrowLeftIcon {...icon} />} onClick={() => onOpen(null)} />
      </Tooltip>
      {naming ? (
        <Name value={name} onDone={rename} onCancel={() => setNaming(false)} />
      ) : (
        <Button className="dz-first__name" variant="ghost" aria-label={`${name}. Rename`} onClick={() => setNaming(true)}>
          <span>{name}</span>
        </Button>
      )}
      <Standing store={store} reading={project.reading} />
      <DropdownMenu align="end" width={232} items={items} trigger={({ triggerProps }) => <IconButton ref={more} {...triggerProps} title="" label="More" icon={<MoreHorizontalIcon {...icon} />} />} />
      {onHideLeft && (
        <Tooltip content="Hide the left panel" side="bottom" align="end">
          <IconButton title="" label="Hide the left panel" icon={<PanelLeftCloseIcon {...icon} />} onClick={onHideLeft} />
        </Tooltip>
      )}
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
});

function Name({ value, onDone, onCancel }: { value: string; onDone: (v: string) => void; onCancel: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  useEffect(() => {
    // After the menu it may have been picked from has given the focus back.
    const t = requestAnimationFrame(() => (field.current?.focus(), field.current?.select()));
    return () => cancelAnimationFrame(t);
  }, []);
  const end = (how: () => void) => {
    if (over.current) return;
    over.current = true;
    how();
  };
  return (
    <TextField
      ref={field}
      className="dz-first__field"
      size="sm"
      aria-label="Name"
      defaultValue={value}
      maxLength={120}
      onBlur={(e) => {
        const v = e.currentTarget.value;
        end(() => onDone(v));
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        const v = e.currentTarget.value;
        if (e.key === "Enter") end(() => onDone(v));
        else if (e.key === "Escape") end(onCancel);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}

/** Nothing while all is well: only that it is slow, that it couldn't be saved, that a project is being read, or that it is nearly full. */
function Standing({ store, reading }: { store: DesignStore; reading: boolean }) {
  const saved = useDesign(store, (s) => s.saved);
  const why = useDesign(store, (s) => s.why);
  useEffect(() => {
    if (saved === "refused" && why) say(why, { tone: "bad" });
  }, [saved, why]);
  // Said before there is no room left, not when it is too late: once over the page, and here for as long as it is so.
  const near = useDesign(store, (s) => fullness(s.doc, s.bytes)?.why ?? "");
  const full = !!near;
  useEffect(() => {
    if (full && store.state.saved !== "refused") say(fullness(store.state.doc, store.state.bytes)?.why ?? "");
  }, [full, store]);
  const bad = saved === "retrying" || saved === "refused";
  const text = saved === "slow" ? "Saving" : bad ? "Not saved" : reading ? "Reading colours" : full ? "Nearly full" : "";
  const more = saved === "retrying" ? "Friday can't be reached. It is tried again until it is saved." : saved === "refused" ? why : text === "Nearly full" ? near : "";
  return (
    <span className="dz-first__state" role="status" data-bad={bad || undefined}>
      {text && (
        <Tooltip content={more} side="bottom">
          <span tabIndex={more ? 0 : undefined}>
            {text}
            {more && <span className="sr-only">. {more}</span>}
          </span>
        </Tooltip>
      )}
    </span>
  );
}

// ── The project it is for ──

/** Picking the project whose colours and components the design uses: the menu's rows, and the menu any part can ask for. */
function useProject(store: DesignStore) {
  const [reading, setReading] = useState(false);
  const [asking, setAsking] = useState<{ from: HTMLElement | null; finding: boolean } | null>(null);
  const turn = useRef(0);
  const shut = useRef<{ from: HTMLElement | null; at: number }>({ from: null, at: 0 });

  const set = useCallback(
    async (folder: string | undefined, again = false) => {
      const mine = ++turn.current;
      if (!folder) return (setReading(false), store.acts.edit("taking the project off", (d) => withProject(d, undefined, [])));
      setReading(true);
      let why = "";
      const tokens = await designApi.scan(folder, again).then(
        (s) => s.tokens,
        (e: unknown) => ((why = whyNot(e)), []),
      );
      // Another was picked while this one was read.
      if (mine !== turn.current) return;
      setReading(false);
      if (why && again) return say(why, { tone: "bad" });
      store.acts.edit("picking the project", (d) => withProject(d, folder, tokens));
      if (why) say(`Couldn't read the colours in ${folderOf(folder)}. ${why}`, { tone: "bad" });
      else if (again) say(tokens.length ? "Colours and sizes read again" : "No colours or sizes found in it", { tone: "ok" });
    },
    [store],
  );
  const pick = useCallback((from: HTMLElement | null) => {
    // A press on what opened it has just shut it: that press was to shut it.
    if (from && from === shut.current.from && performance.now() - shut.current.at < 300) return;
    setAsking({ from, finding: false });
  }, []);
  const items = useCallback(
    (from: () => HTMLElement | null): DropdownMenuItem[] => {
      const folder = store.state.doc.folder;
      const recent = recentProjects(8);
      const all = folder && !recent.some((p) => p.path === folder) ? [{ name: folderOf(folder), path: folder }, ...recent] : recent;
      return [
        ...all.map((p) => ({ label: p.name, checked: p.path === folder, onSelect: () => void (p.path !== folder && set(p.path)) })),
        { label: "Find a folder", icon: <FolderSearchIcon {...icon} />, divider: all.length > 0, onSelect: () => setAsking({ from: from(), finding: true }) },
        ...(folder
          ? [
              { label: "Read its colours again", icon: <RefreshCwIcon {...icon} />, onSelect: () => void set(folder, true) },
              { label: "No project", icon: <XIcon {...icon} />, onSelect: () => void set(undefined) },
            ]
          : []),
      ];
    },
    [store, set],
  );
  const menu = asking && (
    <Asked
      key={asking.finding ? "find" : "pick"}
      store={store}
      asking={asking}
      items={items(() => asking.from)}
      onPick={(path) => void set(path)}
      onClose={() => {
        shut.current = { from: asking.from, at: performance.now() };
        // Finding a folder is asked for from this same menu, as it closes.
        setAsking((a) => (a === asking ? null : a));
      }}
    />
  );
  return useMemo(() => ({ reading, pick, items, menu }), [reading, pick, items, asking]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The menu, or the folder finder, beside whatever asked for it. */
function Asked({ store, asking, items, onPick, onClose }: { store: DesignStore; asking: { from: HTMLElement | null; finding: boolean }; items: DropdownMenuItem[]; onPick: (path: string) => void; onClose: () => void }) {
  const spot = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  // Where it was as it asked: a sheet it was in has gone by the time the menu is up.
  const [place] = useState(() => {
    const r = asking.from?.getBoundingClientRect();
    const z = uiZoom();
    return r?.width ? { left: r.left / z, top: r.top / z, width: r.width / z, height: r.height / z } : { left: innerWidth / z / 2 - 110, top: innerHeight / z / 3, width: 220, height: 0 };
  });
  useEffect(() => setOpen(true), []);
  const back = () => {
    onClose();
    requestAnimationFrame(() => document.activeElement === document.body && asking.from?.isConnected && asking.from.focus({ preventScroll: true }));
  };
  return (
    <span ref={spot} className="dz-spot" style={place}>
      {asking.finding ? (
        open && <WorkspaceCard identity={store.identity} tool="claude" trigger={spot.current} only="repos" plain prefer="below" keepRecent={false} onPick={(p) => p && onPick(p.folder.path)} onClose={back} />
      ) : (
        <DropdownMenu open={open} onOpenChange={(on) => !on && back()} title="Project" width={232} items={items} trigger={() => <span className="dz-spot__at" />} />
      )}
    </span>
  );
}
