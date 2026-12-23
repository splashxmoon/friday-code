// Chat Composer (affectUI Pro, rebuilt by hand from its public preview, clean style): the prompt box of an agent, with add menu, approval mode, model, voice input, folder and connected apps.
"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";

/*
 * One self-contained file. A white writing card sits on a faint tray: the message field grows with the text, and the toolbar under
 * it holds the plus (add menu), the approval mode, the model, the mic and Send. The tray's row below holds "Work in a folder" and
 * "Connect apps". Every menu morphs out of the corner next to its button, opens toward the side with more room, stays inside the
 * window, and a hover fill glides between its rows. While recording, the heard words appear gray in the field and turn dark once
 * confirmed, and a dotted trace scrolls next to Discard and Use. Styles are injected below.
 */

export type ChatModel = { id: string; name: string; icon?: ReactNode };
export type ChatApp = { id: string; name: string; logo?: ReactNode };
/** Friday extra: one approval / working mode in the mode menu (Request approval, Plan, Auto…) */
export type ChatMode = { id: string; name: string; description?: string; icon?: ReactNode; tone?: "alert" };
/** Friday extra: one row of the add (+) menu */
export type ChatAddItem = {
  id: string;
  name: string;
  description?: string;
  icon?: ReactNode;
  /** Shown as a checkbox row (stays open when toggled) */
  checked?: boolean;
  /** Title of the group the row is in */
  section?: string;
  onSelect?: () => void;
};

export type ChatComposerProps = {
  placeholder?: string;
  models?: ChatModel[];
  loadMs?: number;
  dictation?: string;
  onSend?: (message: string, details: { model: string }) => void;
  onModelChange?: (model: ChatModel) => void;
  onAttach?: () => void;
  onRequestApproval?: () => void;
  folders?: string[];
  folder?: string;
  onFolderChange?: (folder: string | null) => void;
  apps?: ChatApp[];
  connectedApps?: string[];
  onAppsChange?: (connected: string[]) => void;
  className?: string;

  /* Friday extras: not in the affectUI docs, needed by Friday's composer. */
  /** The text, controlled */
  value?: string;
  onValueChange?: (value: string) => void;
  /** Id of the chosen model, controlled (otherwise the first is chosen) */
  model?: string;
  /** Replaces the built-in model list, e.g. a <ModelPicker side="top" align="end" /> carrying thinking and effort */
  modelPicker?: ReactNode;
  /** The modes in the mode menu; defaults to the three approval modes */
  modes?: ChatMode[];
  mode?: string;
  defaultMode?: string;
  onModeChange?: (mode: ChatMode) => void;
  /** Line at the top of the mode menu; left out when empty */
  modesLabel?: string;
  /** Rows of the add (+) menu; an empty list makes + call onAttach directly */
  addItems?: ChatAddItem[];
  /** A run is going: Send turns into Stop while the field is empty */
  busy?: boolean;
  onStop?: () => void;
  /** false leaves the mic out */
  voice?: boolean;
  /** Recording, controlled – with it, `dictation` is the live transcript */
  recording?: boolean;
  onRecordingChange?: (recording: boolean, outcome: "start" | "use" | "discard") => void;
  /** Above the field inside the card, e.g. attachment chips */
  header?: ReactNode;
  /** After the mode button in the toolbar, for other small controls */
  tools?: ReactNode;
  disabled?: boolean;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLTextAreaElement>;
  inputId?: string;
};

/* ── icons (drawn for this file) ─────────────────────────────────────────── */
const sv = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const IPlus = () => (<svg {...sv} width="19" height="19"><path d="M12 5v14M5 12h14" /></svg>);
const IMic = () => (<svg {...sv} width="19" height="19"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>);
const IUp = () => (<svg {...sv} width="19" height="19" strokeWidth={2}><path d="M12 19V5M6 11l6-6 6 6" /></svg>);
const IStop = () => (<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><rect x="7.5" y="7.5" width="9" height="9" rx="1.6" fill="currentColor" /></svg>);
const IX = () => (<svg {...sv} width="19" height="19"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>);
const ICheck = ({ w = 2 }: { w?: number }) => (<svg {...sv} width="16" height="16" strokeWidth={w}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>);
const IChevron = () => (<svg {...sv} width="16" height="16" strokeWidth={1.5}><path d="m7 10 5 5 5-5" /></svg>);
const IHand = () => (<svg {...sv} width="19" height="19"><path d="M18 11V6.5a1.75 1.75 0 0 0-3.5 0M14.5 10V4.75a1.75 1.75 0 0 0-3.5 0V10M11 10.5V6.25a1.75 1.75 0 0 0-3.5 0V14" /><path d="M18 8.5a1.75 1.75 0 0 1 3.5 0V14a8 8 0 0 1-8 8h-1.6c-2.6 0-4.2-.8-5.6-2.2L3 16.5a1.75 1.75 0 0 1 2.5-2.5l2 2" /></svg>);
const ICircleCheck = () => (<svg {...sv} width="19" height="19"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.2 2.4 2.4 4.6-4.8" /></svg>);
const IShield = () => (<svg {...sv} width="19" height="19"><path d="M12 3 19 6v5.5c0 4.6-3 7.9-7 9.5-4-1.6-7-4.9-7-9.5V6l7-3Z" /><path d="M12 8.5v4M12 15.8v.1" /></svg>);
const IClip = () => (<svg {...sv} width="16" height="16"><path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" /></svg>);
const IFolderLine = () => (<svg {...sv} width="16" height="16"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z" /><path d="M3.5 10h17" /></svg>);
const IFolder = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M1.5 3.6c0-.6.5-1.1 1.1-1.1h3.3c.3 0 .6.1.8.4l1 1.1h5.7c.6 0 1.1.5 1.1 1.1v1H1.5V3.6Z" fill="#1E8BEF" />
    <rect x="1.5" y="5.2" width="13" height="8.3" rx="1.4" fill="#3FB0FA" />
  </svg>
);
const ISpark = () => (<svg {...sv} width="16" height="16"><path d="M12 4c.4 3.6 2.4 5.6 6 6-3.6.4-5.6 2.4-6 6-.4-3.6-2.4-5.6-6-6 3.6-.4 5.6-2.4 6-6Z" /><path d="M18.5 3v3M17 4.5h3" /></svg>);
const IBurst = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" stroke="#D97757" strokeWidth="1.5" strokeLinecap="round">
    {[0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5].map((a) => (<path key={a} d="M8 1.6v12.8" transform={`rotate(${a} 8 8)`} />))}
  </svg>
);
const IKnot = () => (<svg {...sv} width="16" height="16" strokeWidth={1.4}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v8.5l7.4 4.2M12 12l-7.4 4.2" /></svg>);
const LGmail = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="none" strokeWidth="2.2" strokeLinejoin="round">
    <path d="M2 13V4.5" stroke="#4285F4" /><path d="M14 13V4.5" stroke="#34A853" /><path d="M2 4.5 8 9l6-4.5" stroke="#EA4335" />
  </svg>
);
const LSlack = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" strokeWidth="2.6" strokeLinecap="round">
    <path d="M6 2.5v5" stroke="#36C5F0" /><path d="M8.5 6h5" stroke="#2EB67D" /><path d="M10 8.5v5" stroke="#ECB22E" /><path d="M2.5 10h5" stroke="#E01E5A" />
  </svg>
);
const LClickUp = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m3 7 5-4.5L13 7" stroke="#FD71AF" /><path d="M3 11.5c3 3 7 3 10 0" stroke="#7B68EE" />
  </svg>
);

export const defaultModels: ChatModel[] = [
  { id: "auto", name: "Auto", icon: <ISpark /> },
  { id: "claude-opus", name: "Claude Opus 5.5", icon: <IBurst /> },
  { id: "claude-sonnet", name: "Claude Sonnet 5.5", icon: <IBurst /> },
  { id: "claude-haiku", name: "Claude Haiku 5.5", icon: <IBurst /> },
  { id: "gpt-5", name: "GPT-5", icon: <IKnot /> },
  { id: "gpt-5-mini", name: "GPT-5 mini", icon: <IKnot /> },
];
export const defaultFolders = ["Q3 Campaign", "Brand assets", "Hiring", "Research"];
export const defaultApps: ChatApp[] = [
  { id: "gmail", name: "Gmail", logo: <LGmail /> },
  { id: "slack", name: "Slack", logo: <LSlack /> },
  { id: "clickup", name: "ClickUp", logo: <LClickUp /> },
];
export const defaultModes: ChatMode[] = [
  { id: "request", name: "Request approval", description: "Always ask before editing outside files or using the internet", icon: <IHand /> },
  { id: "approve", name: "Approve for me", description: "Only ask for potentially unsafe actions", icon: <ICircleCheck /> },
  { id: "full", name: "Full access", description: "Unrestricted access to the internet and all files on your computer", icon: <IShield />, tone: "alert" },
];

const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function setRef<T>(ref: Ref<T> | undefined, v: T | null) {
  if (typeof ref === "function") ref(v);
  else if (ref) (ref as { current: T | null }).current = v;
}

/* ── one menu: positioning, morph, gliding fill, keyboard ─────────────────── */
type Row = { id: string; name: string; desc?: string; icon?: ReactNode; tone?: "alert"; checked?: boolean; section?: string; role: "option" | "menuitem" | "menuitemcheckbox" };

type MenuProps = {
  open: boolean;
  root: RefObject<HTMLDivElement | null>;
  anchor: RefObject<HTMLElement | null>;
  /** full width of the composer, above or below it */
  inline?: boolean;
  align: "start" | "end";
  width: number;
  kind: "menu" | "listbox";
  label: string;
  head?: string;
  stacked?: boolean;
  rows: Row[];
  start: number;
  onPick: (i: number) => void;
  onClose: (how: "escape" | "tab" | "outside" | "pick") => void;
};

function Menu({ open, root, anchor, inline, align, width, kind, label, head, stacked, rows, start, onPick, onClose }: MenuProps) {
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const [phase, setPhase] = useState<"closed" | "placing" | "open">("closed");
  const [place, setPlace] = useState<{ top: number; left: number; w: number; maxH: number; up: boolean; from: string }>({ top: 0, left: 0, w: width, maxH: 400, up: true, from: "inset(0 round 6px)" });
  const [act, setAct] = useState(start);
  const [showFill, setShowFill] = useState(false);
  const [glide, setGlide] = useState(false);

  useLayoutEffect(() => {
    if (!open) {
      setPhase((p) => (p === "closed" ? p : "closed"));
      return;
    }
    const r = root.current, a = anchor.current, pn = panel.current;
    if (!r || !a || !pn) return;
    const rr = r.getBoundingClientRect();
    const body = r.querySelector<HTMLElement>(".ui-ccc__body");
    const ar = (inline && body ? body : a).getBoundingClientRect();
    const tr = a.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const gap = inline ? 6 : 0;
    const w = Math.min(inline ? ar.width : width, vw - 16);
    pn.style.maxHeight = "none";
    const h = pn.scrollHeight;
    const above = ar.top - gap - 8, below = vh - ar.bottom - gap - 8;
    const up = above >= h || above >= below;
    const maxH = Math.max(80, Math.min(h, up ? above : below));
    let left = inline ? ar.left - rr.left : align === "start" ? tr.left - rr.left : tr.right - rr.left - w;
    left = Math.max(8 - rr.left, Math.min(left, vw - 8 - rr.left - w));
    const top = up ? ar.top - rr.top - gap - maxH : ar.bottom - rr.top + gap;
    // the morph starts as a button-sized rect in the menu's corner nearest the button
    const tx = tr.left - rr.left - left;
    const fl = Math.max(0, Math.min(w - tr.width, tx)), fr = Math.max(0, w - fl - tr.width);
    const ft = up ? Math.max(0, maxH - tr.height) : 0, fb = up ? 0 : Math.max(0, maxH - tr.height);
    pn.style.maxHeight = "";
    setPlace({ top, left, w, maxH, up, from: `inset(${ft}px ${fr}px ${fb}px ${fl}px round 6px)` });
    setAct(start);
    setShowFill(false);
    setGlide(false);
    setPhase("placing");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== "placing") return;
    const raf = requestAnimationFrame(() => {
      setPhase("open");
      panel.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  // The fill rides under the highlighted row.
  useLayoutEffect(() => {
    const pn = panel.current, f = fill.current;
    if (!pn || !f) return;
    const el = pn.querySelector<HTMLElement>(`[data-i="${act}"]`);
    if (!el) return;
    f.style.transform = `translateY(${el.offsetTop}px)`;
    f.style.height = `${el.offsetHeight}px`;
    if (showFill) {
      const t = el.offsetTop, b = t + el.offsetHeight;
      if (t < pn.scrollTop) pn.scrollTop = t - 4;
      else if (b > pn.scrollTop + pn.clientHeight) pn.scrollTop = b - pn.clientHeight + 4;
    }
  }, [act, showFill, phase]);

  useEffect(() => {
    if (!showFill || glide) return;
    const raf = requestAnimationFrame(() => setGlide(true));
    return () => cancelAnimationFrame(raf);
  }, [showFill, glide]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose("outside");
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [open, onClose, anchor]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = rows.length - 1;
    const go = (i: number) => {
      e.preventDefault();
      setAct(i);
      setShowFill(true);
    };
    if (e.key === "ArrowDown") go(act >= last ? 0 : act + 1);
    else if (e.key === "ArrowUp") go(act <= 0 ? last : act - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(last);
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onPick(act);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose("escape");
    } else if (e.key === "Tab") onClose("tab");
  };

  // group rows by section, keeping their indexes
  const groups: { title?: string; items: { row: Row; i: number }[] }[] = [];
  rows.forEach((row, i) => {
    const g = groups[groups.length - 1];
    if (g && g.title === row.section) g.items.push({ row, i });
    else groups.push({ title: row.section, items: [{ row, i }] });
  });

  return (
    <div
      ref={box}
      className="ui-ccc__menu"
      data-open={phase === "open" ? "" : undefined}
      data-inline={inline ? "" : undefined}
      data-up={place.up ? "" : undefined}
      inert={!open}
      style={{ top: place.top, left: place.left, width: place.w, ["--from" as string]: place.from }}
    >
      <div
        ref={panel}
        className="ui-ccc__menu-panel"
        role={kind}
        tabIndex={-1}
        aria-label={label}
        aria-activedescendant={rows.length ? `${uid}-${act}` : undefined}
        style={{ maxHeight: place.maxH }}
        onKeyDown={onKey}
        onPointerLeave={() => setShowFill(false)}
      >
        <span ref={fill} className="ui-ccc__menu-fill" aria-hidden="true" data-on={showFill ? "" : undefined} data-glide={glide ? "" : undefined} />
        {head && (
          <div className="ui-ccc__menu-head ui-ccc__menu-fade">
            <span>{head}</span>
          </div>
        )}
        {groups.map((g, gi) => (
          <div key={gi} className="ui-ccc__menu-section ui-ccc__menu-fade" role="group" aria-label={g.title}>
            {g.title && (
              <div className="ui-ccc__menu-title" aria-hidden="true">
                {g.title}
              </div>
            )}
            {g.items.map(({ row, i }) => (
              <div
                key={row.id}
                id={`${uid}-${i}`}
                data-i={i}
                className="ui-ccc__option"
                role={row.role}
                aria-selected={row.role === "option" ? !!row.checked : undefined}
                aria-checked={row.role === "menuitemcheckbox" ? !!row.checked : undefined}
                data-checked={row.checked ? "" : undefined}
                data-tone={row.tone}
                data-stacked={stacked ? "" : undefined}
                onPointerMove={() => {
                  if (act !== i || !showFill) {
                    setAct(i);
                    setShowFill(true);
                  }
                }}
                onClick={() => onPick(i)}
              >
                {row.icon && (
                  <span className="ui-ccc__option-logo" aria-hidden="true">
                    {row.icon}
                  </span>
                )}
                <span className="ui-ccc__option-text">
                  <span className="ui-ccc__option-name" title={row.name} dir="auto">
                    {row.name}
                  </span>
                  {row.desc && (
                    <span className="ui-ccc__option-desc" dir="auto">
                      {row.desc}
                    </span>
                  )}
                </span>
                <span className="ui-ccc__option-check" aria-hidden="true">
                  <ICheck />
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── the composer ─────────────────────────────────────────────────────────── */
type MenuId = "add" | "mode" | "model" | "folder" | "apps" | null;

export function ChatComposer({
  placeholder = "Start by typing...",
  models = defaultModels,
  loadMs: _loadMs = 1300,
  dictation = "Draft a short update for the team on where the launch stands",
  onSend,
  onModelChange,
  onAttach,
  onRequestApproval,
  folders = defaultFolders,
  folder: folderProp,
  onFolderChange,
  apps = defaultApps,
  connectedApps = ["gmail"],
  onAppsChange,
  className,
  value,
  onValueChange,
  model: modelProp,
  modelPicker,
  modes = defaultModes,
  mode: modeProp,
  defaultMode,
  onModeChange,
  modesLabel,
  addItems,
  busy = false,
  onStop,
  voice = true,
  recording: recordingProp,
  onRecordingChange,
  header,
  tools,
  disabled = false,
  autoFocus,
  inputRef,
  inputId,
}: ChatComposerProps) {
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const draft = useRef<HTMLDivElement>(null);
  const addBtn = useRef<HTMLButtonElement>(null);
  const modeBtn = useRef<HTMLButtonElement>(null);
  const modelBtn = useRef<HTMLButtonElement>(null);
  const folderBtn = useRef<HTMLButtonElement>(null);
  const appsBtn = useRef<HTMLButtonElement>(null);

  const [inner, setInner] = useState("");
  const text = value ?? inner;
  const setText = (v: string) => {
    if (value === undefined) setInner(v);
    onValueChange?.(v);
  };

  const [menu, setMenu] = useState<MenuId>(null);
  const [innerModel, setInnerModel] = useState(models[0]?.id ?? "");
  const modelId = modelProp ?? innerModel;
  const model = models.find((m) => m.id === modelId) ?? models[0];
  const [innerMode, setInnerMode] = useState(defaultMode ?? modes[0]?.id ?? "");
  const modeId = modeProp ?? innerMode;
  const mode = modes.find((m) => m.id === modeId) ?? modes[0];
  const [modeMorph, setModeMorph] = useState(0);
  const [modelMorph, setModelMorph] = useState(0);
  const [innerFolder, setInnerFolder] = useState<string | null>(folderProp ?? null);
  useEffect(() => setInnerFolder(folderProp ?? null), [folderProp]);
  const [connected, setConnected] = useState<string[]>(connectedApps);
  const [announce, setAnnounce] = useState("");

  // recording
  const [innerRec, setInnerRec] = useState(false);
  const rec = recordingProp ?? innerRec;
  const [demoWords, setDemoWords] = useState(0);
  const [trace, setTrace] = useState<number[]>(() => Array.from({ length: 16 }, () => 2));
  const words = dictation.split(/\s+/).filter(Boolean);
  const heardWords = recordingProp !== undefined ? words : words.slice(0, demoWords);
  const settled = Math.max(0, heardWords.length - 3);
  const confirmed = heardWords.slice(0, settled).join(" ");
  const pending = heardWords.slice(settled).join(" ");
  const heard = heardWords.join(" ");

  useEffect(() => {
    if (!rec) return;
    setDemoWords(0);
    const wt = recordingProp === undefined ? window.setInterval(() => setDemoWords((n) => n + 1), 260) : 0;
    const tt = window.setInterval(() => setTrace((t) => [...t.slice(1), Math.random() < 0.35 ? 2 : 4 + Math.round(Math.random() * 12)]), 110);
    return () => {
      window.clearInterval(wt);
      window.clearInterval(tt);
      setTrace(Array.from({ length: 16 }, () => 2));
    };
  }, [rec, recordingProp]);

  // the field grows with its text (and with the heard words); the mirror measures, so the height can glide
  useLayoutEffect(() => {
    const ta = field.current, mirror = draft.current;
    if (!ta || !mirror) return;
    const need = Math.max(40, mirror.scrollHeight);
    ta.style.height = `${Math.min(need, 240)}px`;
    ta.style.overflowY = need > 240 ? "auto" : "hidden";
  }, [text, heard, rec]);

  const say = (s: string) => {
    setAnnounce("");
    requestAnimationFrame(() => setAnnounce(s));
  };

  const focusField = () => field.current?.focus();

  const menuNow = useRef<MenuId>(null);
  menuNow.current = menu;
  const closeMenu = useCallback((how: "escape" | "tab" | "outside" | "pick") => {
    const m = menuNow.current;
    if (how !== "outside" && m) ({ add: addBtn, mode: modeBtn, model: modelBtn, folder: folderBtn, apps: appsBtn })[m].current?.focus();
    setMenu(null);
  }, []);

  const toggle = (id: Exclude<MenuId, null>) => setMenu((m) => (m === id ? null : id));

  const send = () => {
    const msg = text.trim();
    if (!msg || disabled) return;
    onSend?.(msg, { model: model?.id ?? "" });
    if (value === undefined) setInner("");
  };

  const startRec = () => {
    if (recordingProp === undefined) setInnerRec(true);
    onRecordingChange?.(true, "start");
    focusField();
  };
  const endRec = (use: boolean) => {
    if (use && heard) setText(text && !/\s$/.test(text) ? `${text} ${heard}` : text + heard);
    if (recordingProp === undefined) setInnerRec(false);
    onRecordingChange?.(false, use ? "use" : "discard");
    focusField();
  };

  // rows of each menu
  const folderFlow = () => {
    setMenu(null);
    requestAnimationFrame(() => setMenu("folder"));
  };
  const add: ChatAddItem[] =
    addItems ??
    [
      { id: "files", name: "Files and folders", icon: <IClip />, section: "Add" },
      ...(folders.length ? [{ id: "folder", name: "Work in a folder", icon: <IFolderLine />, section: "Add" }] : []),
    ];
  const addRows: Row[] = add.map((a) => ({ id: a.id, name: a.name, desc: a.description, icon: a.icon, section: a.section, checked: a.checked, role: a.checked !== undefined ? "menuitemcheckbox" : "menuitem" }));
  const modeRows: Row[] = modes.map((m) => ({ id: m.id, name: m.name, desc: m.description, icon: m.icon, tone: m.tone, checked: m.id === mode?.id, role: "option" }));
  const modelRows: Row[] = models.map((m) => ({ id: m.id, name: m.name, icon: m.icon, checked: m.id === model?.id, role: "option" }));
  const folderRows: Row[] = folders.map((f) => ({ id: f, name: f, icon: <IFolderLine />, checked: f === innerFolder, section: "Work in a folder", role: "option" }));
  const appRows: Row[] = apps.map((a) => ({ id: a.id, name: a.name, icon: a.logo, checked: connected.includes(a.id), section: "Apps", role: "menuitemcheckbox" }));

  const pickAdd = (i: number) => {
    const a = add[i];
    if (!a) return;
    if (a.checked !== undefined) {
      a.onSelect?.();
      return;
    }
    if (!addItems && a.id === "folder") return folderFlow();
    closeMenu("pick");
    if (a.onSelect) a.onSelect();
    else if (a.id === "files") onAttach?.();
  };
  const pickMode = (i: number) => {
    const m = modes[i];
    closeMenu("pick");
    if (!m || m.id === mode?.id) return;
    if (modeProp === undefined) setInnerMode(m.id);
    setModeMorph((n) => n + 1);
    onModeChange?.(m);
    say(m.name);
  };
  const pickModel = (i: number) => {
    const m = models[i];
    closeMenu("pick");
    if (!m || m.id === model?.id) return;
    if (modelProp === undefined) setInnerModel(m.id);
    setModelMorph((n) => n + 1);
    onModelChange?.(m);
    say(`${m.name} selected`);
  };
  const pickFolder = (i: number) => {
    const f = folders[i];
    closeMenu("pick");
    if (f === undefined) return;
    const next = f === innerFolder ? null : f;
    setInnerFolder(next);
    onFolderChange?.(next);
    say(next ? `Working in ${next}` : "No folder");
  };
  const pickApp = (i: number) => {
    const a = apps[i];
    if (!a) return;
    const on = connected.includes(a.id);
    const next = on ? connected.filter((x) => x !== a.id) : [...connected, a.id];
    setConnected(next);
    onAppsChange?.(next);
    say(`${a.name} ${on ? "disconnected" : "connected"}`);
  };

  const onTrigger = (id: Exclude<MenuId, null>) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      // already open (the panel takes focus a frame after opening): hand the keys to it
      if (menuNow.current === id) root.current?.querySelector<HTMLElement>(".ui-ccc__menu[data-open] .ui-ccc__menu-panel")?.focus();
      else setMenu(id);
    }
  };

  const onFieldKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" && rec) {
      e.preventDefault();
      endRec(false);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (rec) endRec(true);
      else send();
    }
  };

  const showStop = busy && !text.trim();
  const canSend = !!text.trim() && !disabled;
  const showFoot = folders.length > 0 || apps.length > 0;
  const plusOpensMenu = add.length > 0;

  return (
    <div
      ref={root}
      className={["ui-ccc", className].filter(Boolean).join(" ")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && rec && !e.defaultPrevented) {
          e.preventDefault();
          endRec(false);
        }
      }}
    >
      <style href="ui-chat-composer-clean" precedence="default">
        {css}
      </style>
      <section
        className="ui-ccc__body"
        data-recording={rec}
        data-foot={showFoot ? "" : undefined}
        aria-label="Message composer"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("button, a, input, textarea, [role=menu], [role=listbox], .ui-ccc__custom")) focusField();
        }}
      >
        <div className="ui-ccc__write">
          {header && <div className="ui-ccc__header">{header}</div>}
          <div className="ui-ccc__field">
            <textarea
              ref={(el) => {
                field.current = el;
                setRef(inputRef, el);
              }}
              id={inputId}
              className="ui-ccc__message"
              rows={2}
              value={text}
              placeholder={rec ? "" : placeholder}
              aria-label="Message"
              spellCheck={false}
              dir="auto"
              disabled={disabled}
              autoFocus={autoFocus}
              onChange={(e) => setText(e.currentTarget.value)}
              onKeyDown={onFieldKey}
            />
            <div ref={draft} className="ui-ccc__draft" aria-hidden="true" dir="auto">
              <span className="ui-ccc__ghost">{text}</span>
              {rec && (
                <>
                  {text && !/\s$/.test(text) && heard ? " " : ""}
                  {confirmed && <span className="ui-ccc__confirmed">{confirmed} </span>}
                  <span className="ui-ccc__heard">{pending}</span>
                </>
              )}
              {"\u200b"}
            </div>
          </div>

          <div className="ui-ccc__tools">
            <div className="ui-ccc__group">
              <button
                ref={addBtn}
                type="button"
                className="ui-ccc__icon-btn"
                aria-label="Add"
                aria-haspopup={plusOpensMenu ? "menu" : undefined}
                aria-expanded={plusOpensMenu ? menu === "add" : undefined}
                data-open={menu === "add" ? "" : undefined}
                disabled={disabled}
                onClick={() => (plusOpensMenu ? toggle("add") : onAttach?.())}
                onKeyDown={plusOpensMenu ? onTrigger("add") : undefined}
              >
                <IPlus />
              </button>
              {mode && (
                <button
                  ref={modeBtn}
                  type="button"
                  className="ui-ccc__approval"
                  aria-haspopup="listbox"
                  aria-expanded={menu === "mode"}
                  data-open={menu === "mode" ? "" : undefined}
                  data-tone={mode.tone}
                  onClick={() => {
                    if (menu !== "mode") onRequestApproval?.();
                    toggle("mode");
                  }}
                  onKeyDown={onTrigger("mode")}
                >
                  <span key={modeMorph} className="ui-ccc__approval-face" data-morph={modeMorph ? "" : undefined}>
                    {mode.icon && (
                      <span className="ui-ccc__approval-icon" aria-hidden="true">
                        {mode.icon}
                      </span>
                    )}
                    <span className="ui-ccc__approval-text">{mode.name}</span>
                  </span>
                </button>
              )}
              {tools && <div className="ui-ccc__custom">{tools}</div>}
            </div>

            <div className="ui-ccc__swap" data-recording={rec ? "" : undefined}>
              <div className="ui-ccc__group ui-ccc__group--end" inert={rec}>
                {modelPicker ? (
                  <div className="ui-ccc__custom">{modelPicker}</div>
                ) : (
                  model && (
                    <button
                      ref={modelBtn}
                      type="button"
                      className="ui-ccc__model"
                      aria-haspopup="listbox"
                      aria-expanded={menu === "model"}
                      aria-label={`Model: ${model.name}`}
                      data-open={menu === "model" ? "" : undefined}
                      onClick={() => toggle("model")}
                      onKeyDown={onTrigger("model")}
                    >
                      <span key={modelMorph} className="ui-ccc__model-face" data-morph={modelMorph ? "" : undefined}>
                        <span className="ui-ccc__model-name" title={model.name} dir="auto">
                          {model.name}
                        </span>
                      </span>
                      <span className="ui-ccc__chevron" aria-hidden="true">
                        <IChevron />
                      </span>
                    </button>
                  )
                )}
                {voice && (
                  <button type="button" className="ui-ccc__icon-btn" aria-label="Voice input" disabled={disabled} onClick={startRec}>
                    <IMic />
                  </button>
                )}
                {showStop ? (
                  <button type="button" className="ui-ccc__send" data-stop="" aria-label="Stop" onClick={() => onStop?.()}>
                    <IStop />
                  </button>
                ) : (
                  <button type="button" className="ui-ccc__send" aria-label="Send message" disabled={!canSend} onClick={send}>
                    <IUp />
                  </button>
                )}
              </div>
              <div className="ui-ccc__group ui-ccc__group--end ui-ccc__group--voice" inert={!rec}>
                <span className="ui-ccc__trace" aria-hidden="true">
                  {trace.map((h, i) => (
                    <span key={i} style={{ height: h }} />
                  ))}
                </span>
                <button type="button" className="ui-ccc__button" aria-label="Discard recording" onClick={() => endRec(false)}>
                  <IX />
                </button>
                <button type="button" className="ui-ccc__send" aria-label="Use recording" onClick={() => endRec(true)}>
                  <ICheck w={2} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {showFoot && (
          <div className="ui-ccc__foot">
            {folders.length > 0 ? (
              <button
                ref={folderBtn}
                type="button"
                className="ui-ccc__row ui-ccc__row--folder"
                aria-haspopup="listbox"
                aria-expanded={menu === "folder"}
                data-open={menu === "folder" ? "" : undefined}
                data-set={innerFolder ? "" : undefined}
                title={innerFolder ?? undefined}
                onClick={() => toggle("folder")}
                onKeyDown={onTrigger("folder")}
              >
                <span className="ui-ccc__folder" aria-hidden="true">
                  <IFolder />
                </span>
                <span className="ui-ccc__row-label" dir="auto">
                  {innerFolder ?? "Work in a folder"}
                </span>
              </button>
            ) : (
              <span />
            )}
            {apps.length > 0 && (
              <button
                ref={appsBtn}
                type="button"
                className="ui-ccc__row ui-ccc__row--apps"
                aria-haspopup="menu"
                aria-expanded={menu === "apps"}
                data-open={menu === "apps" ? "" : undefined}
                onClick={() => toggle("apps")}
                onKeyDown={onTrigger("apps")}
              >
                Connect apps
                <span className="ui-ccc__logos" aria-hidden="true">
                  {apps.slice(0, 3).map((a) => (
                    <span key={a.id} className="ui-ccc__logo">
                      {a.logo}
                    </span>
                  ))}
                </span>
              </button>
            )}
          </div>
        )}

        {plusOpensMenu && (
          <Menu open={menu === "add"} root={root} anchor={addBtn} inline align="start" width={560} kind="menu" label="Add to the chat" rows={addRows} start={0} onPick={pickAdd} onClose={closeMenu} />
        )}
        {mode && (
          <Menu
            open={menu === "mode"}
            root={root}
            anchor={modeBtn}
            align="start"
            width={modes.some((m) => m.description) ? 468 : 260}
            kind="listbox"
            label={modesLabel || "Mode"}
            head={modesLabel}
            stacked
            rows={modeRows}
            start={Math.max(0, modes.findIndex((m) => m.id === mode.id))}
            onPick={pickMode}
            onClose={closeMenu}
          />
        )}
        {!modelPicker && model && (
          <Menu open={menu === "model"} root={root} anchor={modelBtn} align="end" width={260} kind="listbox" label="Model" stacked rows={modelRows} start={Math.max(0, models.findIndex((m) => m.id === model.id))} onPick={pickModel} onClose={closeMenu} />
        )}
        {folders.length > 0 && (
          <Menu open={menu === "folder"} root={root} anchor={folderBtn} align="start" width={260} kind="listbox" label="Work in a folder" stacked rows={folderRows} start={Math.max(0, innerFolder ? folders.indexOf(innerFolder) : 0)} onPick={pickFolder} onClose={closeMenu} />
        )}
        {apps.length > 0 && (
          <Menu open={menu === "apps"} root={root} anchor={appsBtn} align="end" width={260} kind="menu" label="Apps" stacked rows={appRows} start={0} onPick={pickApp} onClose={closeMenu} />
        )}
      </section>
      <p className="ui-ccc__sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}

export default ChatComposer;

const css = `
.ui-ccc {
  --ccc-ink: var(--aui-ink, rgba(0, 0, 0, .88));
  --ccc-muted: var(--aui-muted, rgba(0, 0, 0, .61));
  --ccc-dim: color-mix(in srgb, var(--ccc-ink) 51%, transparent);
  --ccc-faint: color-mix(in srgb, var(--ccc-ink) 36%, transparent);
  --ccc-ghost: color-mix(in srgb, var(--ccc-ink) 30%, transparent);
  --ccc-hover: color-mix(in srgb, var(--ccc-ink) 3.5%, transparent);
  --ccc-fill: color-mix(in srgb, var(--ccc-ink) 6.5%, transparent);
  --ccc-blue: var(--aui-blue, rgba(0, 96, 226, .77));
  --ccc-red: var(--aui-red, rgb(196, 50, 10));
  --ccc-ease: var(--aui-ease, cubic-bezier(.22, 1, .36, 1));
  position: relative;
  font-family: var(--aui-font, inherit);
  font-size: 13px;
  line-height: 20px;
  color: var(--ccc-muted);
  -webkit-font-smoothing: antialiased;
}
:where(.ui-ccc), :where(.ui-ccc) *, :where(.ui-ccc) *::before, :where(.ui-ccc) *::after { box-sizing: border-box; }
:where(.ui-ccc) :where(button) { font: inherit; color: inherit; background: none; border: 0; margin: 0; padding: 0; cursor: pointer; }
:where(.ui-ccc) :where(button:disabled) { cursor: default; }
.ui-ccc__body {
  position: relative; display: block; border-radius: var(--aui-radius-lg, 16px);
  background: var(--aui-code, rgb(245, 245, 245));
  box-shadow: var(--aui-shadow-card, 0 0 0 var(--hair) rgba(0, 0, 0, .06), 0 1px 1px -1px rgba(0, 0, 0, .1), 0 1px 2px rgba(0, 0, 0, .05));
}
.ui-ccc__body:not([data-foot]) { background: var(--aui-surface, #fff); }
.ui-ccc__write {
  position: relative; padding: 14px 10px 10px; border-radius: var(--aui-radius-lg, 16px); background: var(--aui-surface, #fff);
  box-shadow: 0 0 0 var(--hair) color-mix(in srgb, var(--ccc-ink) 7%, transparent), 0 1px 2px rgba(0, 0, 0, .04);
}
.ui-ccc__body:not([data-foot]) .ui-ccc__write { box-shadow: none; }
.ui-ccc__header { padding: 0 4px 10px; }
.ui-ccc__field { position: relative; padding: 0 4px; }
.ui-ccc__message {
  display: block; width: 100%; height: 40px; min-height: 40px; margin: 0; padding: 0; border: 0; outline: 0; resize: none; overflow: hidden;
  background: transparent; font: inherit; font-size: 13px; line-height: 20px; color: var(--ccc-ink);
  transition: height .26s var(--ccc-ease);
}
.ui-ccc__message::placeholder { color: var(--ccc-faint); }
.ui-ccc__draft { position: absolute; top: 0; left: 4px; right: 4px; pointer-events: none; white-space: pre-wrap; overflow-wrap: break-word; color: var(--ccc-ink); }
.ui-ccc__ghost { color: transparent; }
.ui-ccc__confirmed { color: var(--ccc-ink); transition: color .3s; }
.ui-ccc__heard { color: var(--ccc-ghost); }
.ui-ccc__body[data-recording="true"] .ui-ccc__message { caret-color: transparent; }
.ui-ccc__tools { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 28px; margin-top: 14px; }
.ui-ccc__group { display: flex; align-items: center; gap: 4px; min-width: 0; }
.ui-ccc__custom { display: flex; align-items: center; gap: 4px; min-width: 0; }
.ui-ccc__icon-btn, .ui-ccc__send, .ui-ccc__button {
  display: grid; place-items: center; flex: none; width: 28px; height: 28px; border-radius: var(--aui-radius, 8px);
  transition: background-color .16s, color .16s, transform .16s var(--ccc-ease);
}
.ui-ccc__icon-btn { color: color-mix(in srgb, var(--ccc-ink) 51%, transparent); }
.ui-ccc__icon-btn:hover:not(:disabled), .ui-ccc__icon-btn[data-open] { background: var(--ccc-hover); color: var(--ccc-ink); }
.ui-ccc__icon-btn:disabled { opacity: .5; }
.ui-ccc button:active:not(:disabled) { transform: scale(.96); }
.ui-ccc button:focus-visible { outline: 2px solid color-mix(in srgb, var(--ccc-blue) 92%, transparent); outline-offset: 2px; }
.ui-ccc__approval, .ui-ccc__model {
  position: relative; display: flex; align-items: center; height: 28px; min-width: 0; border-radius: var(--aui-radius, 8px);
  transition: background-color .2s, color .16s, transform .16s var(--ccc-ease);
}
.ui-ccc__approval { padding: 0 10px 0 8px; color: var(--ccc-dim); }
.ui-ccc__approval:hover, .ui-ccc__approval[data-open], .ui-ccc__model:hover, .ui-ccc__model[data-open] { background: var(--ccc-hover); }
.ui-ccc__approval:hover, .ui-ccc__approval[data-open] { color: var(--ccc-ink); }
.ui-ccc__approval[data-tone="alert"] { color: var(--ccc-red); }
.ui-ccc__approval-face, .ui-ccc__model-face { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ui-ccc__approval-face[data-morph], .ui-ccc__model-face[data-morph] { animation: ui-ccc-morph-in .46s var(--ccc-ease) both; }
.ui-ccc__approval-face[data-morph] .ui-ccc__approval-icon { animation: ui-ccc-logo-in .52s var(--ccc-ease) both; }
.ui-ccc__approval-icon { display: grid; place-items: center; width: 16px; height: 16px; flex: none; color: color-mix(in srgb, currentColor 100%, transparent); }
.ui-ccc__approval-icon svg { width: 16px; height: 16px; }
.ui-ccc__approval-text, .ui-ccc__model-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-ccc__model { gap: 4px; padding: 0 6px 0 8px; color: var(--ccc-ink); }
.ui-ccc__chevron { display: grid; place-items: center; width: 16px; height: 16px; flex: none; color: var(--ccc-dim); transition: transform .3s var(--ccc-ease); }
.ui-ccc__model[data-open] .ui-ccc__chevron { transform: rotate(180deg); }
.ui-ccc__send { margin-left: 2px; color: var(--aui-surface, #fcfcfc); background: var(--ccc-ink); transition: background-color .2s, color .2s, transform .16s var(--ccc-ease); }
.ui-ccc__send:disabled { background: color-mix(in srgb, var(--ccc-ink) 6.5%, transparent); color: color-mix(in srgb, var(--ccc-ink) 30%, transparent); }
.ui-ccc__button { color: var(--ccc-ink); background: var(--aui-surface, #fff); box-shadow: 0 0 0 var(--hair) color-mix(in srgb, var(--ccc-ink) 11%, transparent), 0 1px 1px -1px rgba(0, 0, 0, .1), 0 1px 2px rgba(0, 0, 0, .05); }
.ui-ccc__button:hover { background: color-mix(in srgb, var(--ccc-ink) 2%, var(--aui-surface, #fff)); }
.ui-ccc__swap { display: grid; flex: none; justify-items: end; }
.ui-ccc__swap > .ui-ccc__group { grid-area: 1 / 1; transition: opacity .22s ease-out, transform .32s var(--ccc-ease); }
.ui-ccc__group--voice { gap: 6px; opacity: 0; transform: translateY(6px); }
.ui-ccc__swap[data-recording] > .ui-ccc__group:not(.ui-ccc__group--voice) { opacity: 0; transform: translateY(-6px); }
.ui-ccc__swap[data-recording] > .ui-ccc__group--voice { opacity: 1; transform: none; }
.ui-ccc__trace { display: flex; align-items: center; gap: 3px; height: 20px; margin-right: 6px; }
.ui-ccc__trace > span { display: block; width: 2px; min-height: 2px; border-radius: 1px; background: var(--ccc-blue); transition: height .11s ease-out; }
.ui-ccc__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 36px; padding: 0 6px; }
.ui-ccc__row {
  display: flex; align-items: center; gap: 7px; height: 26px; min-width: 0; padding: 0 8px 0 7px; border-radius: var(--aui-radius, 8px);
  font-size: 12px; line-height: 16px; color: var(--ccc-dim); transition: background-color .16s, color .16s, transform .16s var(--ccc-ease);
}
.ui-ccc__row:hover, .ui-ccc__row[data-open] { background: var(--ccc-hover); color: var(--ccc-ink); }
.ui-ccc__row--folder[data-set] { color: var(--ccc-ink); }
.ui-ccc__row--apps { gap: 10px; margin-left: auto; flex: none; }
.ui-ccc__folder { display: block; width: 16px; height: 16px; flex: none; }
.ui-ccc__row-label { min-width: 0; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-ccc__logos { display: flex; align-items: center; gap: 6px; }
.ui-ccc__logo { display: grid; place-items: center; width: 13px; height: 13px; }
.ui-ccc__logo svg { width: 13px; height: 13px; }

.ui-ccc__menu { position: absolute; z-index: 60; visibility: hidden; transition: visibility 0s linear .3s; }
.ui-ccc__menu[data-open] { visibility: visible; transition: none; }
.ui-ccc__menu-panel {
  position: relative; display: flex; flex-direction: column; padding: 4px; overflow-y: auto; overscroll-behavior: contain; outline: none;
  background: var(--aui-overlay, #fff); color: var(--ccc-muted); border-radius: var(--aui-radius-lg, 10px);
  box-shadow: var(--aui-shadow-popover, 0 0 0 var(--hair) rgba(0, 0, 0, .08), 0 12px 28px -10px rgba(0, 0, 0, .16), 0 1px 2px rgba(0, 0, 0, .05));
  clip-path: var(--from); transition: clip-path .26s cubic-bezier(.4, 0, .2, 1);
  scrollbar-width: thin;
}
.ui-ccc__menu[data-inline] .ui-ccc__menu-panel {
  border-radius: var(--aui-radius-lg, 16px);
  box-shadow: var(--aui-shadow-card, 0 0 0 var(--hair) rgba(0, 0, 0, .06), 0 1px 1px -1px rgba(0, 0, 0, .1), 0 1px 2px rgba(0, 0, 0, .05));
}
.ui-ccc__menu[data-open] .ui-ccc__menu-panel { clip-path: inset(-40px round 10px); transition: clip-path .38s cubic-bezier(.32, .72, 0, 1); }
.ui-ccc__menu-fade { opacity: 0; transition: opacity .12s ease-in; }
.ui-ccc__menu[data-open] .ui-ccc__menu-fade { opacity: 1; transition: opacity .22s ease-out .1s; }
.ui-ccc__menu-fill {
  position: absolute; left: 4px; right: 4px; top: 0; border-radius: var(--aui-radius-sm, 6px); background: var(--ccc-fill);
  opacity: 0; pointer-events: none; transition: opacity .12s ease-in;
}
.ui-ccc__menu-fill[data-on] { opacity: 1; transition: opacity .16s ease-out; }
.ui-ccc__menu-fill[data-on][data-glide] { transition: opacity .16s ease-out, transform .2s var(--ccc-ease), height .2s var(--ccc-ease); }
.ui-ccc__menu-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 6px 8px 4px; font-size: 12px; line-height: 16px; color: var(--ccc-faint); }
.ui-ccc__menu-section { display: flex; flex-direction: column; }
.ui-ccc__menu-section + .ui-ccc__menu-section { margin-top: 4px; }
.ui-ccc__menu-title { padding: 6px 8px 2px; font-size: 12px; line-height: 16px; color: var(--ccc-dim); }
.ui-ccc__option { position: relative; display: flex; align-items: flex-start; gap: 10px; padding: 6px 8px; border-radius: var(--aui-radius-sm, 6px); cursor: pointer; }
.ui-ccc__option-logo { display: grid; place-items: center; width: 16px; height: 16px; margin-top: 2px; flex: none; color: color-mix(in srgb, var(--ccc-ink) 51%, transparent); }
.ui-ccc__option-logo svg { width: 16px; height: 16px; }
.ui-ccc__option-text { display: flex; align-items: baseline; gap: 8px; flex: 1; min-width: 0; }
.ui-ccc__option[data-stacked] .ui-ccc__option-text { flex-direction: column; align-items: stretch; gap: 0; }
.ui-ccc__option-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ccc-ink); }
.ui-ccc__option-desc { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ccc-faint); }
.ui-ccc__option[data-stacked] .ui-ccc__option-desc { font-size: 12px; line-height: 16px; white-space: normal; }
.ui-ccc__option[data-tone="alert"] .ui-ccc__option-name, .ui-ccc__option[data-tone="alert"] .ui-ccc__option-logo { color: var(--ccc-red); }
.ui-ccc__option-check {
  display: block; width: 16px; height: 16px; margin-top: 2px; flex: none; color: var(--ccc-ink); opacity: 0; transform: scale(.6);
  transition: opacity .16s ease-out, transform .26s cubic-bezier(.34, 1.5, .64, 1);
}
.ui-ccc__option[data-checked] .ui-ccc__option-check { opacity: 1; transform: none; }
.ui-ccc__sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
@keyframes ui-ccc-morph-in { from { transform: translateY(30%); filter: blur(3px); opacity: 0; } to { transform: none; filter: none; opacity: 1; } }
@keyframes ui-ccc-logo-in { from { transform: scale(.6) rotate(-12deg); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .ui-ccc *, .ui-ccc *::before, .ui-ccc *::after { transition: none !important; animation: none !important; }
}
`;
