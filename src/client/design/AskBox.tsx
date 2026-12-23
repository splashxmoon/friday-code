/**
 * Asking a coding tool to design: the chat that is open, from top to bottom, and the box at its foot.
 *
 * What a tool writes shows on the board as it comes; here it is told in a line ("Drawing Sold out", then "Added Sold out"), read
 * from the answer itself, with the tool's own words under it. One is drawn at a time for a design, so another waits its turn
 * (use-design.ts keeps the line, with what was selected as each was sent).
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { CheckIcon, ClockIcon, FrameIcon, HistoryIcon, ImageIcon, ImagePlusIcon, MousePointer2Icon, SquareIcon, TriangleAlertIcon, Undo2Icon, XIcon } from "lucide-react";
import { readAnswer } from "../../design-answer.js";
import { chatOf, NOTHING, pathTo, type DesignAsk, type DesignDoc, type DesignSelection, type DNode } from "../../design-model.js";
import { seesPictures } from "../../design-sees.js";
import { modelLabel } from "../../model-label.js";
import { runClock } from "../../step-words.js";
import { ENGINE_NAMES, type EngineTool } from "../../types.js";
import { Badge } from "@/components/affect/badge";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { ScrollArea } from "@/components/affect/scroll-area";
import { Spinner } from "@/components/affect/spinner";
import { Tooltip } from "@/components/affect/tooltip";
import { ChatComposer, type ChatAddItem } from "@/components/affect-pro/chat-composer";
import { preferredAccount, useAccountChoice } from "../Accounts.js";
import { AgentModelPicker, type ToolState } from "../AgentModelPicker.js";
import { EngineMark } from "../BrandMarks.js";
import { hostApi, type LocalTool } from "../local.js";
import { useGates } from "../model-gates.js";
import type { Identity } from "../storage.js";
import { ChatHead } from "./Chats.js";
import { isUndone, lookOf, putBack } from "./chat-past.js";
import { goBack, versionBefore } from "./Versions.js";
import { useStands } from "./chat-stands.js";
import { pictureOnBoard, RefRow, useRefs, type Ref } from "./chat-refs.js";
import { newFrame, rowName } from "./Layers.js";
import { drawAsk, isUndrawn } from "./starters.js";
import type { DesignEditor, PanelProps } from "./types.js";
import { askedAbout, clock, layersIn, over, type BoardWork, type WorkAt } from "./working.js";
import "./chat.css";

const small = { size: 14, strokeWidth: 1.75 } as const;

// ── Which tool, which model ──

/** A tool as the computer lists it (/api/runner/tools): with its accounts, for one with more than one. */
type ToolRow = Pick<LocalTool, "tool" | "name" | "path" | "loggedIn" | "unavailable" | "accounts">;
const ORDER: EngineTool[] = ["claude", "codex", "cursor", "devin", "opencode"];
const TOOL_KEY = "friday.design.tool";
const MODEL_KEY = "friday.design.model";
/** The account picked for each tool, for one with more than one on the computer (Arun, 2026-12-22: "add account support"). */
const ACCOUNT_KEY = "friday.design.account";
/** While there is no tool to ask, how often to look for one: it may be installed or signed in to any moment, in Settings or a terminal. */
const LOOK_AGAIN = 6000;
const keep = {
  get(key: string): string {
    try {
      return localStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  },
  set(key: string, v: string) {
    try {
      localStorage.setItem(key, v);
    } catch { /* private window: this visit only */ }
  },
};
const modelsKept = (key = MODEL_KEY): Record<string, string> => {
  try {
    const v: unknown = JSON.parse(keep.get(key) || "{}");
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
};
export interface ToolPick {
  identity: Identity;
  /** null while it is still being looked up. */
  tools: ToolRow[] | null;
  /** Why the tools couldn't be looked up; "" when they could. */
  why: string;
  usable: ToolRow[];
  /** "" while there is none to ask. */
  tool: EngineTool | "";
  /** "" for the tool's own default. */
  model: string;
  /**
   * The account it runs as: the one picked here while the tool still has it, else the one new sessions start on (Accounts.tsx
   * preferredAccount). "" for a tool with one account.
   */
  account: string;
  /** The one picked here, "" when none is: what the picker's Account row shows as chosen. */
  pickedAccount: string;
  setAccount(id: string): void;
  pick(tool: EngineTool, model?: string): void;
  look(): void;
}
/** The person's own coding tools, and the one (with its model) they last asked to design. */
export function useToolPick(identity: Identity): ToolPick {
  const [tools, setTools] = useState<ToolRow[] | null>(null);
  const [why, setWhy] = useState("");
  const [want, setWant] = useState(() => keep.get(TOOL_KEY));
  const [models, setModels] = useState(() => modelsKept());
  const [accounts, setAccounts] = useState(() => modelsKept(ACCOUNT_KEY));
  useGates(identity);
  const alive = useRef(true);
  const look = useCallback(() => {
    hostApi<{ tools: ToolRow[] }>(identity, "/api/runner/tools").then(
      (r) => alive.current && (setTools(r.tools ?? []), setWhy("")),
      (e: Error) => alive.current && (setTools((was) => was ?? []), setWhy(e.message || "Friday couldn't be reached.")),
    );
  }, [identity]);
  useEffect(() => {
    alive.current = true;
    look();
    return () => void (alive.current = false);
  }, [look]);
  const usable = useMemo(() => {
    const at = (t: ToolRow) => (ORDER.indexOf(t.tool) + 99) % 99;
    return (tools ?? []).filter((t) => t.path && t.loggedIn !== false && !t.unavailable).sort((a, b) => at(a) - at(b));
  }, [tools]);
  const none = tools !== null && !usable.length;
  useEffect(() => {
    if (!none) return;
    const t = setInterval(() => document.visibilityState !== "hidden" && look(), LOOK_AGAIN);
    return () => clearInterval(t);
  }, [none, look]);
  const tool = usable.find((t) => t.tool === want)?.tool ?? usable[0]?.tool ?? "";
  const model = (tool && models[tool]) || "";
  const rows = usable.find((t) => t.tool === tool)?.accounts;
  const pickedAccount = (tool && rows?.some((a) => a.id === accounts[tool]) && accounts[tool]) || "";
  const account = !tool || !rows || rows.length < 2 ? "" : pickedAccount || preferredAccount(tool, rows);
  const setAccount = useCallback((id: string) => {
    if (!tool) return;
    const next = { ...modelsKept(ACCOUNT_KEY), [tool]: id };
    setAccounts(next);
    keep.set(ACCOUNT_KEY, JSON.stringify(next));
  }, [tool]);
  const pick = useCallback((t: EngineTool, m?: string) => {
    setWant(t);
    keep.set(TOOL_KEY, t);
    if (m === undefined) return;
    const next = { ...modelsKept(), [t]: m };
    setModels(next);
    keep.set(MODEL_KEY, JSON.stringify(next));
  }, []);
  return { identity, tools, why, usable, tool, model, account, pickedAccount, setAccount, pick, look };
}

/**
 * The tool and its model, picked with the same picker a coding thread has (Arun, 2026-12-22: "use the same model picker we use in
 * the coding sessions for the design sessions too"): each tool with where it stands on this computer, and its models beside it.
 */
export function ToolMenu({ of }: { of: ToolPick }) {
  const { tool, model, tools, pick, identity } = of;
  // Which of its accounts, for a tool with more than one here: the same Account row a coding thread's picker has.
  const row = tools?.find((x) => x.tool === tool);
  const accounts = useAccountChoice(identity, row && tool ? ({ source: null, ...row } as LocalTool) : undefined, of.pickedAccount, of.setAccount);
  if (!tool) return null;
  const toolState = (t: EngineTool): ToolState => {
    const r = tools?.find((x) => x.tool === t);
    const ready = !!r?.path && !r.unavailable && r.loggedIn !== false;
    return { disabled: !ready, ready, absent: !r?.path, hint: !r?.path ? "not installed" : r.unavailable ? "not here yet" : r.loggedIn === false ? "sign in" : "ready" };
  };
  return (
    <span className="dz-ask__tool">
      <AgentModelPicker
        engine={tool}
        onEngine={(t, m) => t && pick(t, m)}
        model={model}
        onModel={(id) => pick(tool, id)}
        fridayModelId=""
        onFridayModel={() => {}}
        fridayName="Friday Code"
        plan="free"
        identity={identity}
        toolState={toolState}
        accounts={accounts}
        toolsOnly
      />
    </span>
  );
}

// ── What came of it ──

const nameIn = (doc: DesignDoc, id: string | undefined, or = "it"): string => {
  if (!id) return or;
  for (const f of doc.frames) {
    if (f.id === id || f.root.id === id) return f.name || "Frame";
    const n = pathTo(f.root, id).at(-1);
    if (n) return rowName(n);
  }
  return or;
};
const things = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const NO_IDS: ReadonlySet<string> = new Set();
/** Read once for each answer, and not again until it changes: the page draws this often while an answer is being written. */
const reads = new WeakMap<DesignAsk, Outcome>();
interface Outcome {
  say: string;
  did: string;
  doing: string;
  /** What is finished of it so far, a line for each, and how much is in it. */
  made: { words: string; of: string }[];
  /** How far what is being written has got: "14 layers". */
  far: string;
}
export function outcome(a: DesignAsk, doc: DesignDoc): Outcome {
  const had = reads.get(a);
  if (had) return had;
  let out: Outcome = { say: "", did: "", doing: "Thinking", made: [], far: "" };
  try {
    const r = readAnswer(a.answer, NO_IDS);
    const named = (f: { name: string; replace?: string }) => f.name || nameIn(doc, f.replace, "a frame");
    // What was put on the board: all that was finished, and a closing tag forgotten at the very end is no matter.
    const there = (p: { whole: boolean; ended?: boolean }) => p.whole || (a.status !== "working" && !!p.ended);
    const whole = r.frames.filter((f) => there(f) && f.root);
    const fresh = whole.filter((f) => !f.replace);
    const again = whole.filter((f) => f.replace);
    const edits = r.edits.filter((e) => there(e) && e.root);
    const gone = r.edits.filter((e) => there(e) && !e.root);
    const did = [
      fresh.length ? `added ${fresh.length > 3 ? things(fresh.length, "frame", "frames") : list(fresh.map(named))}` : "",
      again.length ? `redrew ${again.length > 3 ? things(again.length, "frame", "frames") : list(again.map(named))}` : "",
      edits.length ? `changed ${edits.length === 1 ? nameIn(doc, edits[0]!.node, rowName(edits[0]!.root!)) : things(edits.length, "element", "elements")}` : "",
      gone.length ? `took out ${things(gone.length, "element", "elements")}` : "",
    ].filter(Boolean).join(", ");
    const frame = r.frames.at(-1);
    const edit = r.edits.at(-1);
    const doing = frame && !frame.whole ? `${frame.replace ? "Redrawing" : "Drawing"} ${named(frame)}` : edit && !edit.whole ? `Changing ${nameIn(doc, edit.node)}` : whole.length || r.edits.length ? "Finishing" : "Thinking";
    const size = (root: DNode | null) => (root ? things(layersIn(root), "layer", "layers") : "");
    const made = [
      ...r.edits.filter(there).map((e) => (e.root ? { words: `Changed ${nameIn(doc, e.node, rowName(e.root))}`, of: size(e.root) } : { words: `Took out ${nameIn(doc, e.node, "an element")}`, of: "" })),
      ...whole.map((f) => ({ words: `${f.replace ? "Redrew" : "Drew"} ${named(f)}`, of: size(f.root) })),
    ];
    const far = frame && !frame.whole ? size(frame.root) : edit && !edit.whole ? size(edit.root) : "";
    out = { say: r.say.trim(), did: did && did[0]!.toUpperCase() + did.slice(1), doing, made, far };
  } catch { /* an answer that can't be read says nothing of itself */ }
  reads.set(a, out);
  return out;
}

/** The same, for the board: where to mark it, and the few words there ("Drawing Sold out · Heading"). */
export function workOn(a: DesignAsk, doc: DesignDoc, shown: DesignDoc, at: WorkAt | null): BoardWork {
  const { doing } = outcome(a, doc);
  if (doing === "Thinking") {
    const step = a.doing?.thought ? "" : a.doing?.steps.at(-1);
    return { ...askedAbout(a, doc), words: step || `${ENGINE_NAMES[a.tool as EngineTool] ?? "The tool"} is thinking` };
  }
  const part = at?.part ? nameIn(shown, at.part, "") : "";
  return { ...(at ?? askedAbout(a, doc)), words: part ? `${doing} · ${part}` : doing };
}

// ── What is asked about ──

/** Said of what is selected: its name for the chip, what the tool is shown, and words for the ask when that isn't enough. */
interface Subject {
  chip: string | null;
  about: DesignSelection;
  naming: string;
}
/**
 * A tool is shown one element, or a frame, or the whole design. With several selected that is the nearest one all of them are in,
 * and the ask names them: "Make these blue (Times and Button)".
 */
export function subjectOf(doc: DesignDoc, sel: DesignSelection): Subject {
  const frame = doc.frames.find((f) => f.id === sel.frame);
  if (!frame) return { chip: null, about: NOTHING, naming: "" };
  const picked = sel.nodes.flatMap((id) => {
    const f = [frame, ...doc.frames].find((f) => pathTo(f.root, id).length);
    return f ? [{ f, path: pathTo(f.root, id) }] : [];
  });
  const name = (p: (typeof picked)[number]) => (p.path.length === 1 ? p.f.name || "Frame" : rowName(p.path.at(-1)!));
  if (!picked.length) return { chip: frame.name || "Frame", about: { frame: frame.id, nodes: [] }, naming: "" };
  const first = picked[0]!;
  if (picked.length === 1) return { chip: name(first), about: { frame: first.f.id, nodes: first.path.length === 1 ? [] : [first.path.at(-1)!.id] }, naming: "" };
  const apart = picked.some((p) => p.f !== first.f);
  const shared = apart ? [] : first.path.filter((n, i) => picked.every((p) => p.path[i] === n && i < p.path.length - 1));
  const names = picked.slice(0, 6).map((p) => (apart ? `${name(p)} in ${p.f.name || "Frame"}` : name(p)));
  return {
    chip: `${name(first)} and ${picked.length - 1} more`,
    about: apart ? NOTHING : { frame: first.f.id, nodes: shared.length > 1 ? [shared.at(-1)!.id] : [] },
    naming: ` (${list(picked.length > 6 ? [...names, `${picked.length - 6} more`] : names)})`,
  };
}

// ── The box ──

/** What was being typed in each chat: kept while another tab or chat is open, its page is closed or its panel folded. */
const drafts = new Map<string, string>();
/** Asks taken back before they were drawn: they came to nothing, so nothing is said of them. */
const takenBack = new Set<string>();

const IDEAS: [string, string][] = [
  ["A sign-in form", "A sign-in form with email, password and a link for a forgotten one"],
  ["A pricing page", "A pricing page with three plans, the middle one standing out"],
  ["A phone home screen", "The home screen of a phone app for booking a table, with a search and today's places"],
];

export function Chat({ ed }: PanelProps) {
  const now = useRef(ed);
  now.current = ed;
  const { doc, sel, asks, identity } = ed;
  const id = `${doc.id}:${ed.chat}`;
  const of = useToolPick(identity);
  const pickRef = useRef(of);
  pickRef.current = of;
  const field = useRef<HTMLTextAreaElement>(null);
  const refs = useRefs(ed, id);
  // Known by the model's name, before anything is sent: the tool's own pick sees.
  const blind = !!of.tool && !seesPictures(of.model);
  const [text, setText] = useState(() => drafts.get(id) ?? "");
  const [wrong, setWrong] = useState("");
  const write = useCallback((v: string) => {
    setText(v);
    setWrong("");
    drafts.set(id, v);
  }, [id]);
  // Another chat in the same box: its own words.
  const was = useRef(id);
  if (was.current !== id) {
    was.current = id;
    setText(drafts.get(id) ?? "");
    setWrong("");
  }

  const turns = useMemo(() => asks.filter((a) => chatOf(a) === ed.chat && !takenBack.has(a.id)), [asks, ed.chat]);
  const working = turns.find((a) => a.status === "working" && !a.waiting) ?? null;

  /** Asks about what is selected, or about what `on` says, and leaves what is selected alone. */
  const send = useCallback((words: string, { on, pictures = [] }: { on?: DesignSelection; pictures?: readonly string[] } = {}): boolean => {
    const { about, naming } = on ? { about: on, naming: "" } : subjectOf(now.current.doc, now.current.sel);
    const said = words.trim() && words.trim() + naming;
    const { tool, model, account, tools } = pickRef.current;
    if (!said) return false;
    if (!tool) {
      setWrong(tools ? "There is no coding tool to ask yet." : "Still looking for your coding tools. Try again in a moment.");
      return false;
    }
    setWrong("");
    const ed = now.current;
    const here = ed.sel;
    const other = here.frame !== about.frame || here.nodes.join() !== about.nodes.join();
    const sees = seesPictures(model);
    const chat = ed.chat;
    // As it is when its turn comes: what waits in the line is asked about what those before it left.
    const also = async () => {
      const ed = now.current;
      const look = sees ? await lookOf(ed, about).catch(() => undefined) : undefined;
      const undone = ed.asks.filter((a) => chatOf(a) === chat && isUndone(ed.doc, ed.changes.get(a.id))).map((a) => a.id);
      return { ...(look ? { look } : {}), ...(undone.length ? { undone } : {}) };
    };
    if (other) ed.select(about);
    void ed.ask(said, { tool, also, ...(sees && pictures.length ? { pictures: [...pictures] } : {}), ...(model && model !== "auto" ? { model } : {}), ...(account ? { account } : {}) });
    if (other) ed.select(here);
    return true;
  }, []);
  const sendBox = (words: string) => {
    if (refs.busy && !blind) return setWrong("A picture is still being added. Send it in a moment.");
    if (!send(words, { pictures: refs.list.flatMap((r) => r.id ?? []) })) return;
    write("");
    // One that couldn't go stays by the box, for a tool that can look at it.
    if (!blind) refs.clear();
  };
  const takeBack = (a: DesignAsk) => {
    takenBack.add(a.id);
    ed.stopAsk(a.id);
    // Nothing written is lost: its words go before what is in the box by now.
    const here = (drafts.get(id) ?? "").trim();
    fill(here ? `${a.text}\n\n${here}` : a.text);
    if (a.pictures?.length) refs.put(a.pictures);
  };

  const again = useCallback((a: DesignAsk) => {
    const { doc } = now.current;
    const frame = doc.frames.find((f) => f.id === a.frame);
    const node = frame && a.node && pathTo(frame.root, a.node).length ? a.node : null;
    const { tool, model } = pickRef.current;
    if (a.pictures?.length && tool && !seesPictures(model)) now.current.say(`${modelLabel(tool, model)} can't look at pictures, so only your words were sent.`);
    send(a.text, { on: frame ? { frame: frame.id, nodes: node ? [node] : [] } : NOTHING, ...(a.pictures ? { pictures: a.pictures } : {}) });
  }, [send]);
  const fill = (words: string) => {
    write(words);
    requestAnimationFrame(() => {
      const el = field.current;
      el?.focus();
      el?.setSelectionRange(words.length, words.length);
    });
  };

  // ── Pictures ──
  const file = useRef<HTMLInputElement>(null);
  const onBoard = useRef<HTMLInputElement>(null);
  const addItems = useMemo<ChatAddItem[]>(
    () => [
      { id: "look", name: "Picture to look at", icon: <ImagePlusIcon size={16} strokeWidth={1.5} />, onSelect: () => file.current?.click() },
      { id: "picture", name: "Picture on the board", icon: <ImageIcon size={16} strokeWidth={1.5} />, onSelect: () => onBoard.current?.click() },
      { id: "frame", name: "Frame", icon: <FrameIcon size={16} strokeWidth={1.5} />, onSelect: () => newFrame(now.current) },
    ],
    [],
  );
  const edNow = useCallback(() => now.current, []);
  const toBoard = (list: File[]) => void list.reduce((before, f) => before.then(() => pictureOnBoard(edNow, f, f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Picture")), Promise.resolve());
  const [over, setOver] = useState(false);
  const files = (e: DragEvent) => e.dataTransfer.types.includes("Files");

  const { chip, about } = useMemo(() => subjectOf(doc, sel), [doc, sel]);
  // A project's component on the board as a box, alone in what is selected. On its own there, the box is its frame.
  const frame = doc.frames.find((f) => f.id === about.frame);
  const box = frame && sel.nodes.length < 2 ? (about.nodes[0] ? (pathTo(frame.root, about.nodes[0]).at(-1) ?? null) : frame.root) : null;
  const undrawn = box && isUndrawn(box) && !asks.some((a) => a.status === "working" && a.frame === about.frame && a.node === about.nodes[0]) ? box : null;
  const empty = !doc.frames.length && !turns.length && !text && !refs.list.length;
  const { tools, usable } = of;

  return (
    <div
      className="dz-chat"
      data-over={over || undefined}
      onDragOver={(e) => {
        if (!files(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={(e) => void (!e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false))}
      onDrop={(e) => {
        if (!files(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        refs.add([...e.dataTransfer.files]);
        field.current?.focus();
      }}
      onPaste={(e) => {
        const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
        // Words copied from a document bring a picture of themselves along: the words are what is meant.
        if (!files.length || e.clipboardData.getData("text/plain").trim()) return;
        e.preventDefault();
        refs.add(files);
      }}
    >
      <ChatHead ed={ed} />
      <Turns key={ed.chat} ed={ed} asks={turns} onStop={text && working ? () => now.current.stopAsk(working.id) : undefined} onAgain={again} onTakeBack={takeBack} />
      <div className="dz-ask">
      {wrong && <p className="dz-ask__wrong" role="alert">{wrong}</p>}
      {tools && !usable.length ? (
        <NoTool of={of} />
      ) : (
        <>
          {empty && (
            <div className="dz-ask__ideas">
              {IDEAS.map(([label, words]) => <Button key={label} size="sm" variant="secondary" onClick={() => fill(words)}>{label}</Button>)}
            </div>
          )}
          {undrawn && (
            <div className="dz-ask__ideas">
              <Button size="sm" variant="secondary" onClick={() => send(drawAsk(undrawn), { on: about })}>Draw it as it looks</Button>
            </div>
          )}
          {blind && refs.list.length > 0 && (
            <p className="dz-ask__blind" role="status">
              {modelLabel(of.tool as EngineTool, of.model)} can't look at pictures. Only your words will be sent.
            </p>
          )}
          <ChatComposer
            className="dz-ask__box"
            placeholder={refs.list.length ? `Say what to take from ${refs.list.length === 1 ? "it" : "them"}` : chip || doc.frames.length ? "Describe a change" : "What do you want to design?"}
            value={text}
            onValueChange={write}
            onSend={sendBox}
            busy={!!working}
            onStop={() => working && now.current.stopAsk(working.id)}
            models={NONE}
            modes={NONE}
            folders={NONE}
            apps={NONE}
            voice={false}
            addItems={addItems}
            inputRef={field}
            header={
              chip || refs.list.length ? (
                <div className="dz-ask__with" data-blind={blind || undefined}>
                  {chip && <Chip name={chip} onDrop={() => (now.current.select(NOTHING), field.current?.focus())} />}
                  {refs.list.length > 0 && <RefRow ed={edNow} refs={refs.list} onRemove={(r) => refs.remove(r.key)} />}
                </div>
              ) : undefined
            }
            tools={<ToolMenu of={of} />}
          />
          {([[file, "Pictures to look at", refs.add], [onBoard, "Pictures for the board", toBoard]] as const).map(([ref, label, add]) => (
            <input
              key={label}
              ref={ref}
              type="file"
              accept="image/*"
              multiple
              hidden
              aria-label={label}
              onChange={(e) => {
                add([...(e.target.files ?? [])]);
                // The same file can be picked again.
                e.target.value = "";
              }}
            />
          ))}
        </>
      )}
      </div>
    </div>
  );
}
const NONE: never[] = [];

const Tip = ({ label, children }: { label: string; children: React.ReactElement }) => <Tooltip content={label} side="top">{children}</Tooltip>;

/** What is asked about. Dropped, it is the whole design. */
const Chip = memo(function Chip({ name, onDrop }: { name: string; onDrop: () => void }) {
  return (
    <span className="dz-about">
      <Badge tone="info" size="md" icon={<MousePointer2Icon size={12} strokeWidth={1.75} />} aria-label={`About ${name}`}>{name}</Badge>
      <Tip label="Ask about the whole design"><IconButton size="sm" label={`Ask about the whole design, not only ${name}`} title="" icon={<XIcon size={12} strokeWidth={1.75} />} onClick={onDrop} /></Tip>
    </span>
  );
});

function NoTool({ of }: { of: ToolPick }) {
  const here = (of.tools ?? []).filter((t) => t.path && !t.unavailable);
  return (
    <div className="dz-ask__none">
      <p>{of.why ? "Friday couldn't see your coding tools." : here.length ? `Sign in to ${here[0]!.name || ENGINE_NAMES[here[0]!.tool]} to design by asking.` : "Add a coding tool, such as Claude Code or Codex, to design by asking."}</p>
      {of.why ? (
        <Button size="sm" variant="secondary" onClick={of.look}>Try again</Button>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => dispatchEvent(new CustomEvent("friday:settings", { detail: { tab: "tools" } }))}>Open Settings</Button>
      )}
    </div>
  );
}

/** All that was asked in this chat and what came of it, the last at the foot, which stays in sight unless it was scrolled away from. */
function Turns({ ed, asks, onStop, onAgain, onTakeBack }: { ed: PanelProps["ed"]; asks: DesignAsk[]; onStop?: (() => void) | undefined; onAgain: (a: DesignAsk) => void; onTakeBack: (a: DesignAsk) => void }) {
  const view = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const foot = useRef(true);
  const last = asks.at(-1);
  const latest = useRef(ed);
  latest.current = ed;
  const edNow = useCallback(() => latest.current, []);
  const before = useCallback((a: DesignAsk) => ((v) => void (v && goBack(latest.current, v)))(versionBefore(latest.current.versions, a.id)), []);
  const drawing = asks.some((a) => a.status === "working");
  useEffect(() => {
    if (!latest.current.versions) void latest.current.loadVersions();
  }, []);
  // One line for all the design's chats: what waits, in the order it is drawn.
  const line = ed.asks.filter((a) => a.waiting);
  const { stands, soon } = useStands(ed, list, view, `${asks.length} ${last?.id}`);
  const undo = useCallback((a: DesignAsk) => (soon(), latest.current.undoAsk(a.id)), [soon]);
  const back = useCallback((a: DesignAsk) => (soon(), putBack(latest.current, a)), [soon]);
  // A new one is what is wanted, wherever the list was.
  useLayoutEffect(() => {
    foot.current = true;
    if (view.current) view.current.scrollTop = view.current.scrollHeight;
  }, [last?.id]);
  useEffect(() => {
    const el = view.current;
    if (!el || !list.current) return;
    const stay = () => void (foot.current && (el.scrollTop = el.scrollHeight));
    const seen = new ResizeObserver(stay);
    seen.observe(el);
    seen.observe(list.current);
    return () => seen.disconnect();
  }, []);
  return (
    <ScrollArea className="dz-turns" viewportRef={view} fade aria-label="What was asked" onScroll={(e) => void (foot.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 24)}>
      <ol ref={list}>
        {asks.map((a) => (
          <li key={a.id} data-ask={a.id}>
            <Turn a={a} live={a === last} onStop={a.status === "working" ? onStop : undefined} onAgain={a.status === "failed" || a.status === "stopped" ? onAgain : undefined} onTakeBack={a.waiting ? onTakeBack : undefined} onUndo={stands.get(a.id) === "can" ? undo : undefined} onPutBack={stands.get(a.id) === "undone" ? back : undefined} onBefore={!drawing && a.applied && versionBefore(ed.versions, a.id) ? before : undefined} ahead={a.waiting ? line.indexOf(a) : 0} ed={edNow} />
          </li>
        ))}
      </ol>
    </ScrollArea>
  );
}

/** The steps it shows as finished; those before them are a number. */
const STEPS = 4;
/**
 * A design being drawn, as it goes: which tool and model, how long it has been at it, what it has finished, and what it is on now with
 * how far that has got (Arun, 2026-12-22: "the chat status of the agents working need to have more info and detail").
 */
function Working({ a, live, doc, onStop }: { a: DesignAsk; live: boolean; doc: DesignDoc; onStop: (() => void) | undefined }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const { doing, made, far } = outcome(a, doc);
  const { steps = [], thought = "" } = a.doing ?? {};
  const thinking = doing === "Thinking";
  // The last thing it opened is what it is on, until it thinks on or writes.
  const on = thinking && steps.length && !thought ? steps.at(-1)! : "";
  const past = [...(on ? steps.slice(0, -1) : steps).map((s) => ({ words: over(s), of: "" })), ...made];
  const about = a.node ? nameIn(doc, a.node, "") : (doc.frames.find((f) => f.id === a.frame)?.name ?? "");
  const now = on || (thinking && about ? `Thinking about ${about}` : doing);
  const more = thinking ? (on ? "" : thought) : far && `${far} so far`;
  const engine = a.tool as EngineTool;
  return (
    <div className="dz-work">
      <div className="dz-work__who">
        <EngineMark tool={engine} size={14} />
        <span className="dz-work__tool">{ENGINE_NAMES[engine] ?? "The tool"}</span>
        {a.model && <span className="dz-work__model">{modelLabel(engine, a.model)}</span>}
        <time className="dz-work__time" aria-hidden="true">{clock(Date.now() - a.at)}</time>
        {onStop && <Button size="sm" variant="ghost" onClick={onStop}>Stop</Button>}
      </div>
      <ul className="dz-work__steps">
        {past.length > STEPS && <li className="dz-work__earlier">{things(past.length - STEPS, "earlier step", "earlier steps")}</li>}
        {past.slice(-STEPS).map((s, i) => (
          <li key={Math.max(0, past.length - STEPS) + i}>
            <CheckIcon {...small} aria-hidden="true" />
            <span className="dz-work__words" title={s.words}>{s.words}</span>
            {s.of && <span className="dz-work__of">{s.of}</span>}
          </li>
        ))}
        <li className="dz-work__now">
          <Spinner size={14} />
          <span className="dz-turn__did" role={live ? "status" : undefined}>{now}</span>
          {more && <span className="dz-work__more">{more}</span>}
        </li>
      </ul>
    </div>
  );
}

type Act = ((a: DesignAsk) => void) | undefined;
const Turn = memo(function Turn({ a, live, onStop, onAgain, onTakeBack, onUndo, onPutBack, onBefore, ahead, ed }: { a: DesignAsk; live: boolean; onStop: (() => void) | undefined; onAgain: Act; onTakeBack: Act; onUndo: Act; onPutBack: Act; onBefore: Act; ahead: number; ed: () => DesignEditor }) {
  const { say, did } = outcome(a, ed().doc);
  const busy = a.status === "working";
  const bad = a.status === "failed";
  const undone = !!onPutBack;
  const refs = useMemo<Ref[]>(() => (a.pictures ?? []).map((id) => ({ key: id, id, name: "Picture" })), [a.pictures]);
  const said = undone ? "Undone" : a.waiting ? `Waits its turn${ahead ? `, after ${ahead === 1 ? "one other" : `${ahead} others`}` : ""}` : bad ? a.error || "It stopped before it finished." : a.status === "stopped" ? (did ? `${did}, then stopped` : "Stopped") : did || (say ? "" : "Nothing changed");
  return (
    <div className="dz-turn" data-status={undone ? "undone" : a.waiting ? "waiting" : a.status}>
      {refs.length > 0 && <RefRow ed={ed} refs={refs} />}
      <p className="dz-turn__ask">{a.text}</p>
      {busy && !a.waiting && <Working a={a} live={live} doc={ed().doc} onStop={onStop} />}
      {said && !(busy && !a.waiting) && (
        <div className="dz-turn__row">
          {undone ? <Undo2Icon {...small} aria-hidden="true" /> : a.waiting ? <ClockIcon {...small} aria-hidden="true" /> : bad ? <TriangleAlertIcon {...small} aria-hidden="true" /> : a.status === "stopped" ? <SquareIcon {...small} aria-hidden="true" /> : <CheckIcon {...small} aria-hidden="true" />}
          <span className="dz-turn__did" role={live ? "status" : undefined}>{said}</span>
          {a.took !== undefined && a.took >= 1000 && a.status === "done" && !undone && <span className="dz-turn__took" title="How long it took">{runClock(a.took)}</span>}
          {onTakeBack && <Tip label="Take it back"><IconButton size="sm" label={`Take back: ${a.text}`} title="" icon={<XIcon {...small} />} onClick={() => onTakeBack(a)} /></Tip>}
          {onAgain && <Button size="sm" variant="ghost" onClick={() => onAgain(a)}>Try again</Button>}
          {onBefore && !undone && <Tip label="Go back to before this"><IconButton size="sm" className="dz-turn__before" label={`Go back to before: ${a.text}`} title="" icon={<HistoryIcon {...small} />} onClick={() => onBefore(a)} /></Tip>}
          {onUndo && <Button size="sm" variant="ghost" className="dz-turn__undo" aria-label={`Undo: ${a.text}`} onClick={() => onUndo(a)}>Undo</Button>}
          {onPutBack && <Button size="sm" variant="ghost" className="dz-turn__undo" aria-label={`Put back: ${a.text}`} onClick={() => onPutBack(a)}>Put back</Button>}
        </div>
      )}
      {say && !busy && !bad && !undone && <p className="dz-turn__say">{say}</p>}
    </div>
  );
});
