/**
 * "Use in a thread": a frame, an element or the whole design, given to a thread's agent to build. It gets the code, the look by
 * name and a picture of it (threadMessage in design-code.ts), sent as any message to a thread is: one that is working takes it in
 * its stride. A thread that isn't there yet is started for it.
 */
import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { MessageSquareIcon, PlusIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { Dialog } from "@/components/affect/dialog";
import { Select } from "@/components/affect/select";
import { Skeleton } from "@/components/affect/skeleton";
import { Spinner } from "@/components/affect/spinner";
import { TextArea } from "@/components/affect/text-area";
import { TextField } from "@/components/affect/text-field";
import { TreeView, type TreeNode } from "@/components/affect/tree-view";
import { threadMessage } from "../../design-code.js";
import { type DesignDoc, designId, type DNode } from "../../design-model.js";
import { frameOf, nodeIn } from "../../design-ops.js";
import { type Attachment, ENGINE_NAMES, type EngineTool } from "../../types.js";
import { api, uploadFile } from "../api.js";
import { EngineMark } from "../BrandMarks.js";
import { recentProjects } from "../projects-api.js";
import { startSession } from "../start-session.js";
import { loadRecents, type RecentSession } from "../storage.js";
import { isTeamSid } from "../Teammates.js";
import { ThreadsCtx } from "../threads-data.js";
import { WorkspaceCard } from "../Workspace.js";
import { useToolPick } from "./AskBox.js";
import { rowName } from "./Layers.js";
import { folderOf } from "./Shelf.js";
import type { DesignEditor } from "./types.js";
import { smallPicture, whyNot } from "./use-design.js";

const icon = { size: 16, strokeWidth: 1.5 } as const;

/** Frames, or elements of them; neither for the whole design. */
export interface UseWhat {
  frames?: readonly string[];
  nodes?: readonly string[];
}

const ALL = "all";
/** The several that were selected. */
const PICKED = "picked";
const NEW = "new";
const FIND = "+find";
/** A message carries ten files: these pictures, and the words when they are too long for one. */
const MOST_PICTURES = 9;
/** What /instruct takes of a message, less a little: the rest would be cut off without a word. */
const MOST_WORDS = 7800;
/** A picture bigger than this is not looked at by every tool. */
const MOST_BYTES = 4_000_000;
/** The board draws one in a moment, or something is wrong with it. */
const SHOT_WAIT = 12_000;
const LATE = "late";
/** Past this many threads there is a box to find one with. */
const MANY = 7;

/** A folder's address without what two ways of writing it differ in. */
const place = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** The threads something can be sent to: the one this design was `last` sent to, then this project's, then the rest, a thread before those linked to it. */
export function threadsFor(recents: RecentSession[], folder: string | undefined, o: { gone?: ReadonlySet<string>; find?: string; last?: string | undefined } = {}): RecentSession[] {
  const planned = new Set(recents.flatMap((r) => r.planned ?? []));
  const words = (o.find ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const here = (r: RecentSession) => !!folder && !!r.repos?.some((p) => !!p.path && place(p.path) === place(folder));
  const named = (r: RecentSession) => `${r.alias ?? ""} ${r.title} ${r.repos?.map((p) => p.name).join(" ") ?? ""}`.toLowerCase();
  return recents
    .filter((r) => r.role !== "viewer" && !r.park && !planned.has(r.sid) && !o.gone?.has(r.sid) && (words.length ? words.every((w) => named(r).includes(w)) : !r.settledAt))
    .sort((a, b) => Number(b.sid === o.last) - Number(a.sid === o.last) || Number(here(b)) - Number(here(a)) || Number(!!a.parent) - Number(!!b.parent) || b.openedAt - a.openedAt);
}

/**
 * The message, or the same words as a file beside a short one: when they are too long to be a message, and for a `fresh` thread.
 * Friday reads the first message of a thread to see whether the work is big enough to share out among several (routing.ts), and all
 * that a design says of itself reads as a dozen jobs: the note is what should decide that.
 */
export function inWords(text: string, note: string, name: string, fresh = false): { text: string; file?: string } {
  if (!fresh && text.length <= MOST_WORDS) return { text };
  const say = `Build ${name} from the attached design. Read all of design.md first: it says how it is made.`;
  const said = note.trim();
  // The note is in the file as well, so one this long loses nothing.
  return { text: [said.length > MOST_WORDS - 400 ? `${said.slice(0, MOST_WORDS - 400)}…` : said, say].filter(Boolean).join("\n\n"), file: text };
}

const asUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(new Error("That picture couldn't be read."));
    r.readAsDataURL(b);
  });

/** One picture of a frame or an element, small enough for a tool to look at; null when it couldn't be taken, "late" when it never came. */
async function shoot(ed: DesignEditor, id: string): Promise<string | null> {
  const f = frameOf(ed.doc, id);
  if (!f || !ed.board) return null;
  let late: ReturnType<typeof setTimeout> | undefined;
  try {
    const url = await Promise.race([
      ed.board.shot(f.id, id === f.id ? undefined : id),
      new Promise<string>((ok) => (late = setTimeout(() => ok(LATE), SHOT_WAIT))),
    ]);
    if (url === LATE) return LATE;
    if (!/^data:image\//.test(url)) return null;
    if (url.length * 0.75 <= MOST_BYTES) return url;
    return await asUrl(await smallPicture(await (await fetch(url)).blob()));
  } catch {
    return null;
  } finally {
    clearTimeout(late);
  }
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const nameOf = (doc: DesignDoc, id: string) => {
  const f = frameOf(doc, id);
  const n = f && nodeIn(doc, id);
  return !f || !n ? "" : f.id === id || f.root.id === id ? f.name || "Frame" : rowName(n);
};

/** The ids of what is asked for, in the design's own order: a frame's root is the frame, and what is in another of them goes with it. */
export function askedOf(doc: DesignDoc, what: UseWhat | undefined): string[] {
  const nodes = new Set(what?.nodes);
  const frames = new Set(what?.frames);
  const out: string[] = [];
  const look = (n: DNode) => {
    if (nodes.has(n.id)) out.push(n.id);
    else n.children.forEach(look);
  };
  for (const f of doc.frames) {
    if (frames.has(f.id) || nodes.has(f.root.id)) out.push(f.id);
    else if (nodes.size) look(f.root);
  }
  return out;
}
/** What several are called together: "Times and Button", "3 frames". */
export function namesOf(doc: DesignDoc, ids: readonly string[]): string {
  const names = ids.map((id) => nameOf(doc, id));
  if (ids.length < 2) return names[0] ?? "";
  if (ids.length === 2 && names[0] && names[1] && names[0] !== names[1] && names.join("").length <= 40) return names.join(" and ");
  const frames = ids.filter((id) => doc.frames.some((f) => f.id === id)).length;
  return frames === ids.length ? count(frames, "frame") : frames ? count(ids.length, "part") : count(ids.length, "element");
}

/** What was written and not sent, for each design: a press beside the dialog is no reason to lose it. */
const notes = new Map<string, string>();

export function UseInThread({ ed, what, onClose, onSession }: { ed: DesignEditor; what?: UseWhat; onClose: () => void; onSession?: (sid: string, invite: string) => void }) {
  const { doc, identity } = ed;
  const now = useRef(ed);
  now.current = ed;
  const threads = useContext(ThreadsCtx);

  // ── What is sent ──
  // Another window can take some of it out while this is open.
  const askedFor = useMemo(() => askedOf(doc, what), [doc.frames, what]); // eslint-disable-line react-hooks/exhaustive-deps
  const every = askedFor.length === doc.frames.length && askedFor.every((id, i) => id === doc.frames[i]!.id);
  const asked = !askedFor.length || (every && askedFor.length > 1) ? ALL : askedFor.length > 1 ? PICKED : askedFor[0]!;
  const [part, setPart] = useState<string | null>(null);
  const picked = part === null || part === PICKED ? asked : part === ALL || nodeIn(doc, part) ? part : ALL;
  const ids = useMemo(() => (picked === ALL ? doc.frames.map((f) => f.id) : picked === PICKED ? askedFor : [picked]), [picked, askedFor, doc.frames]);
  const name = picked === ALL ? doc.name : picked === PICKED ? namesOf(doc, ids) : /^(frame \d+|default)$/i.test(nameOf(doc, picked)) ? doc.name : nameOf(doc, picked);
  const parts = [
    { value: ALL, label: doc.frames.length === 1 ? "The frame" : `All ${count(doc.frames.length, "frame")}` },
    ...(asked !== ALL && !doc.frames.some((f) => f.id === asked) ? [{ value: asked, label: namesOf(doc, askedFor) || "Element" }] : []),
    ...doc.frames.map((f) => ({ value: f.id, label: f.name || "Frame" })),
  ];

  // ── Its pictures ──
  const [shots, setShots] = useState<Record<string, string | null>>({});
  const taking = useRef(new Map<string, Promise<string | null>>());
  const take = (id: string) => {
    let p = taking.current.get(id);
    if (!p) {
      // One at a time: each is the whole of a frame, drawn at twice its size.
      const before = [...taking.current.values()].at(-1) ?? Promise.resolve(null);
      // After one that never came, the rest are not each waited for as long.
      p = before.then((was) => (was === LATE ? LATE : shoot(now.current, id)));
      taking.current.set(id, p);
      void p.then((url) => alive.current && setShots((s) => ({ ...s, [id]: url === LATE ? null : url })));
    }
    return p;
  };
  const wanted = ids.slice(0, MOST_PICTURES).join();
  const ready = !!ed.board;
  useEffect(() => {
    if (ready) for (const id of wanted.split(",").filter(Boolean)) void take(id);
  }, [wanted, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Where it goes ──
  const [find, setFind] = useState("");
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const recents = threads?.recents ?? NO_RECENTS;
  // Your crew's own rooms are in the list too, and are not threads.
  const all = useMemo(() => (recents.length ? recents : loadRecents()).filter((r) => !isTeamSid(r.sid)), [recents]);
  const away = useMemo(() => new Set([...gone, ...(threads?.attention.gone ?? [])]), [gone, threads?.attention.gone]);
  const last = [...doc.uses].sort((a, b) => b.at - a.at)[0]?.sid;
  const open = useMemo(() => threadsFor(all, doc.folder, { gone: away, last }), [all, doc.folder, away, last]);
  const found = useMemo(() => (find.trim() ? threadsFor(all, doc.folder, { gone: away, find, last }) : open).slice(0, 60), [all, doc.folder, away, find, last, open]);
  const [chosen, setChosen] = useState<string | null>(null);
  const to = chosen === NEW || (chosen && found.some((r) => r.sid === chosen)) ? chosen : (found[0]?.sid ?? NEW);
  const thread = found.find((r) => r.sid === to) ?? null;
  const rows: TreeNode[] = [
    ...found.map((r) => {
      const at = threads?.attention;
      const tool = at?.crews.get(r.sid)?.agents[0]?.tool ?? at?.working.get(r.sid)?.tool;
      return { id: r.sid, label: r.alias || r.title || "Thread", icon: tool ? <EngineMark tool={tool} size={16} /> : <MessageSquareIcon {...icon} />, meta: at ? (at.working.has(r.sid) ? "Working" : "Ready") : undefined };
    }),
    { id: NEW, label: "New thread", icon: <PlusIcon {...icon} /> },
  ];

  // ── A new one: where, and with what ──
  const of = useToolPick(identity);
  const [folder, setFolder] = useState<string | null>(null);
  const [tool, setTool] = useState<EngineTool | null>(null);
  const [finding, setFinding] = useState(false);
  const projects = useMemo(() => {
    const out = recentProjects(20);
    for (const p of [folder, doc.folder]) if (p && !out.some((x) => x.path === p)) out.unshift({ name: folderOf(p), path: p });
    return out;
  }, [folder, doc.folder]);
  const path = folder ?? doc.folder ?? projects[0]?.path ?? "";
  const engine = tool && of.usable.some((t) => t.tool === tool) ? tool : of.tool;

  // ── Sending it ──
  const [note, setNote] = useState(() => notes.get(doc.id) ?? "");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const alive = useRef(true);
  const sending = useRef(false);
  /** The thread started for this and the files it already has: trying again carries on from them. */
  const made = useRef<{ at: string; sid: string; invite: string; title: string } | null>(null);
  const sent = useRef(new Map<string, Attachment>());
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const write = (v: string) => {
    setNote(v);
    setWrong("");
    notes.set(doc.id, v);
  };
  const nowhere = to === NEW && (!path || !engine);
  const send = async () => {
    // A second press before the button has had time to go quiet.
    if (sending.current || nowhere || !ids.length) return;
    sending.current = true;
    setBusy(true);
    setWrong("");
    try {
      const pictures = (await Promise.all(ids.slice(0, MOST_PICTURES).map(async (id) => ({ id, url: await (now.current.board ? take(id) : null) })))).flatMap((p) => (p.url && p.url !== LATE ? [{ id: p.id, url: p.url }] : []));
      const missed = Math.min(ids.length, MOST_PICTURES) - pictures.length;
      let at: { sid: string; invite: string; title: string };
      if (thread) at = { sid: thread.sid, invite: thread.invite, title: thread.alias || thread.title || "Thread" };
      else {
        const spot = `${engine} ${path}`;
        if (made.current?.at !== spot) {
          const s = await startSession(identity, { path, tool: engine as EngineTool, text: "", title: `Build ${name}` });
          made.current = { at: spot, ...s };
          threads?.remember({ ...s, role: "owner", openedAt: Date.now(), repos: [{ name: folderOf(path), path, live: true }] });
        }
        at = made.current;
      }
      const put = async (key: string, file: { url: string; mediaType: string; filename: string }) => {
        const had = sent.current.get(`${at.sid} ${key}`);
        if (had) return had;
        const a = await uploadFile(at.sid, at.invite, identity.id, file);
        sent.current.set(`${at.sid} ${key}`, a);
        return a;
      };
      const { doc } = now.current;
      const words = inWords(threadMessage(doc, ids, { note, pictures: pictures.length }), note, name, !thread || made.current?.sid === at.sid);
      const attachments: Attachment[] = [];
      let lost = missed;
      const called = new Map<string, number>();
      for (const [i, p] of pictures.entries()) {
        const base = slug(nameOf(doc, p.id)) || `design-${i + 1}`;
        const again = (called.get(base) ?? 0) + 1;
        called.set(base, again);
        const webp = p.url.startsWith("data:image/webp");
        try {
          attachments.push(await put(p.id, { url: p.url, mediaType: webp ? "image/webp" : "image/png", filename: `${base}${again > 1 ? `-${again}` : ""}.${webp ? "webp" : "png"}` }));
        } catch (e) {
          // Its thread being gone is said as that, below; a picture that wouldn't go is not worth the rest.
          if (isGone(e)) throw e;
          lost++;
        }
      }
      if (words.file) attachments.push(await put(`words ${words.file.length} ${note}`, { url: await asUrl(new Blob([words.file], { type: "text/markdown" })), mediaType: "text/markdown", filename: "design.md" }));
      await api(identity, `/api/sessions/${encodeURIComponent(at.sid)}/instruct?invite=${encodeURIComponent(at.invite)}`, { method: "POST", body: JSON.stringify({ text: words.text, ...(attachments.length ? { attachments } : {}) }) });
      notes.delete(doc.id);
      const e = now.current;
      e.edit("using it in a thread", (d) => ({ ...d, uses: [...d.uses, { id: designId("u"), sid: at.sid, invite: at.invite, title: at.title, frames: [...new Set(ids.map((id) => frameOf(d, id)?.id).filter((x): x is string => !!x))], at: Date.now() }].slice(-50) }));
      const without = !lost ? "" : pictures.length > lost - missed ? `, without ${lost === 1 ? "one of its pictures" : `${lost} of its pictures`}` : ", without a picture";
      e.say(`Sent to ${at.title}${without}`, { tone: lost ? undefined : "ok", ...(onSession ? { action: { label: "Open", run: () => onSession(at.sid, at.invite) } } : {}) });
      if (alive.current) onClose();
    } catch (e) {
      const lostThread = thread && isGone(e);
      const say = lostThread ? "That thread is gone. Pick another." : whyNot(e);
      if (!alive.current) return now.current.say(`Not sent. ${say}`, { tone: "bad" });
      if (lostThread) {
        setGone((g) => new Set(g).add(thread.sid));
        setChosen(null);
      } else if (made.current && isGone(e)) made.current = null;
      setWrong(say);
    } finally {
      sending.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const box = useRef<HTMLTextAreaElement>(null);
  const spot = useRef<HTMLSpanElement>(null);
  const shown = ids.slice(0, MOST_PICTURES);
  const failed = shown.length > 0 && shown.every((id) => shots[id] === null);
  return (
    <>
      <Dialog
        className="dz-send"
        open={!finding}
        onOpenChange={(on) => !on && onClose()}
        width={448}
        title={`Use ${name} in`}
        initialFocus={box}
        footer={
          <div className="dz-send__foot">
            <span>{to === NEW && !path ? "Pick a folder first" : failed ? `${picked === PICKED ? "Their" : "Its"} code, without a picture` : `${picked === PICKED ? "Their" : "Its"} code and ${shown.length === 1 ? "picture" : "pictures"}`}</span>
            <Button loading={busy} disabled={nowhere || !ids.length} onClick={() => void send()}>
              Send
            </Button>
          </div>
        }
      >
        <div className="dz-send__in">
          <Pictures ids={shown} shots={shots} waiting={ready} name={(id) => nameOf(doc, id)} more={ids.length - shown.length}>
            {parts.length > 2 && <Select size="sm" className="dz-send__part" aria-label="What to send" value={picked} options={parts} disabled={busy} onChange={setPart} />}
          </Pictures>
          {open.length > MANY && <TextField size="sm" type="search" aria-label="Find a thread" placeholder="Find a thread" prefix={<SearchIcon size={14} strokeWidth={1.75} />} value={find} clearable onChange={(e) => (setFind(e.target.value), setChosen(null))} />}
          <div className="dz-send__threads" aria-disabled={busy || undefined}>
            <TreeView aria-label="Threads" items={rows} selected={to} onSelect={(id) => !busy && (setChosen(id), setWrong(""))} />
          </div>
          {to === NEW && (
            <div className="dz-send__new">
              {projects.length ? (
                <Select
                  size="sm"
                  aria-label="Project"
                  value={path}
                  disabled={busy}
                  options={[...projects.map((p) => ({ value: p.path, label: p.name })), { value: FIND, label: "Find a folder" }]}
                  onChange={(v) => (v === FIND ? setFinding(true) : setFolder(v))}
                />
              ) : (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setFinding(true)}>
                  Find a folder
                </Button>
              )}
              {of.usable.length ? (
                <Select size="sm" aria-label="Coding tool" value={engine} disabled={busy} options={of.usable.map((t) => ({ value: t.tool, label: t.name || ENGINE_NAMES[t.tool], icon: <EngineMark tool={t.tool} size={14} /> }))} onChange={(v) => setTool(v as EngineTool)} />
              ) : of.tools ? (
                <Button size="sm" variant="secondary" onClick={() => (onClose(), dispatchEvent(new CustomEvent("friday:settings", { detail: { tab: "tools" } })))}>
                  Add a coding tool
                </Button>
              ) : (
                <Spinner size={16} label="Looking for your coding tools" />
              )}
            </div>
          )}
          <TextArea
            ref={box}
            aria-label="Note"
            placeholder="Where it goes, or what it is for"
            minRows={2}
            maxRows={6}
            maxLength={4000}
            readOnly={busy}
            value={note}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void send();
            }}
          />
          {wrong && (
            <p className="dz-send__wrong" role="alert">
              {wrong}
            </p>
          )}
        </div>
      </Dialog>
      <span ref={spot} className="dz-spot dz-spot--mid" />
      {finding && (
        <WorkspaceCard
          identity={identity}
          tool={(engine || "claude") as EngineTool}
          trigger={spot.current}
          only="repos"
          plain
          prefer="below"
          keepRecent={false}
          onPick={(p) => p && setFolder(p.folder.path)}
          onClose={() => setFinding(false)}
        />
      )}
    </>
  );
}
const NO_RECENTS: RecentSession[] = [];
const slug = (s: string) => s.normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 60);
/** The thread it was for was deleted, or left. */
const isGone = (e: unknown) => /was deleted|not a member|were removed|Invalid invite/i.test(e instanceof Error ? e.message : "");

/** What is being sent, as it will be seen: each frame's picture, side by side. */
function Pictures({ ids, shots, waiting, name, more, children }: { ids: string[]; shots: Record<string, string | null>; waiting: boolean; name: (id: string) => string; more: number; children?: ReactNode }) {
  const good = ids.filter((id) => shots[id] !== null);
  return (
    <div className="dz-send__what">
      {good.length > 0 && waiting && (
        <div className="dz-send__pics" data-one={good.length === 1 || undefined}>
          {good.map((id) => (shots[id] ? <img key={id} src={shots[id]} alt={name(id) || "Frame"} /> : <Skeleton key={id} className="dz-send__wait" width={good.length === 1 ? "60%" : 96} height="100%" />))}
          {more > 0 && <span className="dz-send__more">{more} more</span>}
        </div>
      )}
      {children}
    </div>
  );
}
