/**
 * What the design can be gone back to: each version with a small picture, what made it and when. One is looked at large before it is gone
 * back to, and what the design is by then is kept as a version first (use-design.ts restore), so nothing is lost by it.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, HistoryIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import type { DesignFrame, DesignVersion, DNode } from "../../design-model.js";
import { nodeCount } from "../../design-ops.js";
import type { ListedVersion, VersionDoc } from "../../designs.js";
import { Button } from "@/components/affect/button";
import { ContextMenu } from "@/components/affect/context-menu";
import { Dialog } from "@/components/affect/dialog";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { EmptyState } from "@/components/affect/empty-state";
import { IconButton } from "@/components/affect/icon-button";
import { ScrollArea } from "@/components/affect/scroll-area";
import { Skeleton } from "@/components/affect/skeleton";
import { Tooltip } from "@/components/affect/tooltip";
import { useNow } from "../shared-clock.js";
import { agoWords, ConfirmDialog, type Confirmation } from "../ui.js";
import { useStands } from "./chat-stands.js";
import { fitSheet, sheetHtml } from "./Shelf.js";
import type { DesignEditor, PanelProps } from "./types.js";
import { designApi, whyNot } from "./use-design.js";

export const VERSIONS_ON: boolean = true;

const icon = { size: 16, strokeWidth: 1.5 } as const;
const small = { size: 14, strokeWidth: 1.6 } as const;

/** What a version is called: what the person called it, or what made it. */
export function versionName(v: Pick<DesignVersion, "why" | "name" | "text">): string {
  if (v.name) return v.name;
  if (v.why === "answer") return v.text || "An answer";
  if (v.why === "before") return v.text ? `Before “${v.text}”` : "Before an answer";
  return v.why === "back" ? "Before going back" : "Kept version";
}
/** The design as it was when this was asked, or undefined when it isn't kept. */
export const versionBefore = (versions: readonly ListedVersion[] | null, ask: string): ListedVersion | undefined => versions?.find((v) => (v.why === "before" && v.ask === ask) || v.before?.includes(ask));

const BUSY = "Stop what is being drawn first.";
const drawing = (ed: DesignEditor) => ed.asks.some((a) => a.status === "working");
/** Goes back, and says where what was there is. */
export async function goBack(ed: DesignEditor, v: DesignVersion): Promise<boolean> {
  if (drawing(ed)) return ed.say(BUSY, { tone: "bad" }), false;
  const ok = await ed.restoreVersion(v.id);
  if (ok) ed.say("Gone back. What you had is kept in Versions.", { tone: "ok" });
  return ok;
}

// ── What is in one ──

/** Read once each: a version never changes. By design and version, the last few, and none once the panel is shut: each is a whole design. */
const read = new Map<string, Promise<VersionDoc>>();
const MOST = 20;
function contents(design: string, version: string): Promise<VersionDoc> {
  const key = `${design}:${version}`;
  const had = read.get(key);
  if (had) return had;
  const p = designApi.version(design, version).then((r) => r.design);
  p.catch(() => read.delete(key));
  read.set(key, p);
  if (read.size > MOST) read.delete(read.keys().next().value!);
  return p;
}
/** A small picture is drawn of what fits in it: past this many elements the rest of the frames say nothing more. */
const SMALL = 1200;
export function few(frames: readonly DesignFrame[]): DesignFrame[] {
  let left = SMALL;
  return frames.flatMap((f, i) => {
    const n = nodeCount({ frames: [f] });
    if (n > left && i) return [];
    // The first is always there, its foot left off when it alone is too much.
    const root = n > left ? cut(f.root, { n: left }) : f.root;
    left -= n;
    return [root === f.root ? f : { ...f, root }];
  });
}
/** As many elements as `left` has, from the top. */
function cut(n: DNode, left: { n: number }): DNode {
  left.n--;
  const children: DNode[] = [];
  for (const c of n.children) {
    if (left.n <= 0) break;
    children.push(cut(c, left));
  }
  return { ...n, children };
}

function Picture({ ed, id, large }: { ed: DesignEditor; id: string; large?: boolean }) {
  const host = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(!!large);
  const [doc, setDoc] = useState<VersionDoc | null>(null);
  const [why, setWhy] = useState("");
  const design = ed.doc.id;
  useEffect(() => {
    const el = host.current?.parentElement;
    if (!el || large) return;
    // Emptied again once it is well out of sight: a long list would else hold a whole design for each row passed.
    const io = new IntersectionObserver((seen) => setNear(seen.at(-1)!.isIntersecting), { root: el.closest(".ui-sac__viewport"), rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [large]);
  useEffect(() => {
    setDoc(null);
    if (!near) return;
    let on = true;
    setWhy("");
    contents(design, id).then((d) => on && setDoc(d), (e) => on && setWhy(whyNot(e)));
    return () => void (on = false);
  }, [near, design, id]);
  const now = useRef(ed);
  now.current = ed;
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    if (!doc) return void el.shadowRoot?.replaceChildren();
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    root.innerHTML = doc.frames.length ? sheetHtml({ frames: large ? doc.frames : few(doc.frames), tokens: doc.tokens, assets: now.current.assets }) : "";
    const fit = () => fitSheet(el, large ? 24 : 4);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const all = root.querySelector(".all");
    if (all) for (const f of all.children) ro.observe(f);
    return () => ro.disconnect();
  }, [doc, large]);
  return (
    <span className="dz-ver__pic" data-large={large || undefined}>
      <span ref={host} className="dz-ver__draw" aria-hidden="true" inert />
      {!doc && !why && <Skeleton height="100%" radius="0" className="dz-ver__wait" />}
      {large && why && <span className="dz-ver__why" role="alert">{why}</span>}
      {large && doc && !doc.frames.length && <span className="dz-ver__why">Nothing was on the board.</span>}
    </span>
  );
}

// ── The list ──

/** One to be given a name as soon as the list is there (keepOne). */
let toName = "";
const NAME = "friday:design-name-version";
/** Keeps the design as it is now, from anywhere on the page, and offers to name it. */
export async function keepOne(ed: DesignEditor, show: () => void): Promise<void> {
  if (!(await ed.saveVersion())) return;
  const kept = ed.versions?.[0]?.id ?? "";
  ed.say("Version kept.", { tone: "ok", action: { label: "Name it", run: () => ((toName = kept), show(), dispatchEvent(new CustomEvent(NAME))) } });
}

export function Versions({ ed }: PanelProps) {
  const { versions } = ed;
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [keeping, setKeeping] = useState(false);
  const now = useRef(ed);
  now.current = ed;
  const load = useCallback(async () => {
    setFailed(false);
    await now.current.loadVersions();
    if (!now.current.versions) setFailed(true);
  }, []);
  useEffect(() => void load(), [load]);
  useEffect(() => () => read.clear(), []);
  const list = useRef<HTMLUListElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const { stands } = useStands(ed, list, view, `${versions?.length} ${versions?.[0]?.id}`);
  const undone = (v: DesignVersion) => v.why === "answer" && stands.get(v.ask ?? "") === "undone";

  const name = useCallback((v: DesignVersion) => {
    setConfirm({
      title: v.name ? "Rename this version" : "Name this version",
      action: v.name ? "Rename" : "Name it",
      danger: false,
      icon: "pencil",
      input: { label: "Name", value: v.name ?? "", maxLength: 120 },
      onConfirm: async (to) => {
        if (!(await now.current.nameVersion(v.id, to.trim()))) throw new Error("That didn't work. Try again.");
      },
    });
  }, []);
  useEffect(() => {
    const look = () => {
      const v = toName && now.current.versions?.find((x) => x.id === toName);
      if (!v) return;
      toName = "";
      name(v);
    };
    look();
    addEventListener(NAME, look);
    return () => removeEventListener(NAME, look);
  }, [versions, name]);
  const items = useCallback((v: DesignVersion): DropdownMenuItem[] => [
    { label: "Go back to this", icon: <HistoryIcon {...icon} />, onSelect: () => void goBack(now.current, v) },
    { label: v.name ? "Rename" : "Name it", icon: <PencilIcon {...icon} />, onSelect: () => name(v) },
    {
      label: "Delete",
      icon: <Trash2Icon {...icon} />,
      danger: true,
      divider: true,
      onSelect: () =>
        setConfirm({
          title: "Delete this version?",
          body: `“${versionName(v)}” goes. The design stays as it is. This can't be undone.`,
          action: "Delete",
          onConfirm: async () => {
            if (!(await now.current.removeVersion(v.id))) throw new Error("That didn't work. Try again.");
          },
        }),
    },
  ], [name]);

  const keep = async () => {
    setKeeping(true);
    await keepOne(now.current, () => {});
    setKeeping(false);
  };
  const at = versions?.findIndex((v) => v.id === open) ?? -1;
  return (
    <div className="dz-vers">
      <div className="dz-vers__keep">
        <Button size="sm" variant="secondary" icon={<PlusIcon {...small} />} loading={keeping} onClick={() => void keep()}>Keep a version</Button>
      </div>
      {versions === null ? (
        failed ? (
          <EmptyState bare title="Couldn't read the versions" action={<Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>} />
        ) : (
          <div className="dz-vers__list" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} height="56px" radius="var(--r-md)" />)}</div>
        )
      ) : versions.length ? (
        <ScrollArea className="dz-vers__scroll" viewportRef={view} fade aria-label="Versions">
          <ContextMenu aria-label="Version" items={(t) => ((v) => (v ? items(v) : []))(versions.find((v) => v.id === t.closest<HTMLElement>("[data-version]")?.dataset.version))}>
            <ul ref={list} className="dz-vers__list">{versions.map((v) => <Row key={v.id} ed={ed} v={v} undone={undone(v)} items={items} onOpen={setOpen} />)}</ul>
          </ContextMenu>
        </ScrollArea>
      ) : (
        <EmptyState bare icon={<HistoryIcon {...icon} />} title="No versions yet" text="One is kept by itself before and after each answer." />
      )}
      {versions && at >= 0 && <Look ed={ed} versions={versions} at={at} undone={undone(versions[at]!)} onAt={(i) => setOpen(versions[i]!.id)} onClose={() => setOpen(null)} />}
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

const frames = (n: number) => (n === 1 ? "1 frame" : `${n} frames`);
const when = (at: number) => new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const Row = memo(
  function Row({ ed, v, undone, items, onOpen }: { ed: DesignEditor; v: DesignVersion; undone: boolean; items: (v: DesignVersion) => DropdownMenuItem[]; onOpen: (id: string) => void }) {
    const name = versionName(v);
    return (
      <li className="dz-ver" data-version={v.id} data-ask={v.why === "answer" ? v.ask : undefined}>
        <button type="button" className="dz-ver__open" aria-label={`Look at ${name}`} onClick={() => onOpen(v.id)}>
          <Picture ed={ed} id={v.id} />
          <span className="dz-ver__words">
            <span className="dz-ver__name">{name}</span>
            <Sub v={v} undone={undone} />
          </span>
        </button>
        <DropdownMenu align="end" items={items(v)} trigger={({ triggerProps }) => <IconButton {...triggerProps} size="sm" title="" icon={<MoreHorizontalIcon {...small} />} label={`More for ${name}`} />} />
      </li>
    );
  },
  (a, b) => a.undone === b.undone && (a.v === b.v || JSON.stringify(a.v) === JSON.stringify(b.v)),
);
/** What made it, where its name doesn't say, and how long ago. */
function Sub({ v, undone }: { v: DesignVersion; undone: boolean }) {
  useNow(60_000);
  const made = v.why === "answer" ? (undone ? "Answer, undone" : "Answer") : v.name && v.why === "before" ? "Before an answer" : v.name && v.why === "back" ? "Before going back" : v.why === "saved" ? "Kept by you" : "";
  return <span className="dz-ver__sub" title={when(v.at)}>{[made, agoWords(v.at)].filter(Boolean).join(" · ")}</span>;
}

/** One large, with the ones before and after it an arrow away. */
function Look({ ed, versions, at, undone, onAt, onClose }: { ed: DesignEditor; versions: DesignVersion[]; at: number; undone: boolean; onAt: (i: number) => void; onClose: () => void }) {
  const v = versions[at]!;
  const [busy, setBusy] = useState(false);
  const step = (by: number) => versions[at + by] && onAt(at + by);
  const back = async () => {
    setBusy(true);
    const ok = await goBack(ed, v);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={versionName(v)}
      description={`${when(v.at)} · ${frames(v.frames)}${undone ? " · Undone" : ""}`}
      width="min(960px, calc(100vw - 32px))"
      footer={
        <div className="dz-look__foot">
          <Tooltip content="Newer" side="top"><IconButton title="" label="Newer version" icon={<ChevronLeftIcon {...icon} />} disabled={!at} onClick={() => step(-1)} /></Tooltip>
          <Tooltip content="Older" side="top"><IconButton title="" label="Older version" icon={<ChevronRightIcon {...icon} />} disabled={at === versions.length - 1} onClick={() => step(1)} /></Tooltip>
          <span />
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button loading={busy} onClick={() => void back()}>Go back to this</Button>
        </div>
      }
    >
      <div
        className="dz-look"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") step(-1);
          else if (e.key === "ArrowRight") step(1);
        }}
      >
        <Picture key={v.id} ed={ed} id={v.id} large />
      </div>
    </Dialog>
  );
}
