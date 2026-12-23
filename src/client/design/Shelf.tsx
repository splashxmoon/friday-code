/**
 * Every design there is, as tiles that show its first frame, and what to start from when there is none.
 *
 * A tile's picture is the frame's own markup, drawn small: read through cleanFrames again here whatever the server did, written by
 * writeHtml, and put in a shadow root of its own that nothing can press, tab to or run in.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BoxIcon, CircleAlertIcon, CopyIcon, FrameIcon, MonitorIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, SmartphoneIcon, Trash2Icon } from "lucide-react";
import { BASE_CSS, cleanFrames, noAddress, tokensCss, type DesignAssets, type DesignCard, type DesignDoc, type DesignFrame, type DesignFx, type DesignToken, type DNode, writeHtml } from "../../design-model.js";
import { addFrame, blankNode } from "../../design-ops.js";
import { PageHeader } from "@/components/dass";
import { Button } from "@/components/affect/button";
import { Card, CardHeader } from "@/components/affect/card";
import { ContextMenu } from "@/components/affect/context-menu";
import { DropdownMenu, type DropdownMenuItem } from "@/components/affect/dropdown-menu";
import { EmptyState } from "@/components/affect/empty-state";
import { IconButton } from "@/components/affect/icon-button";
import { Loading, Skeleton } from "@/components/affect/skeleton";
import { TextArea } from "@/components/affect/text-area";
import { Icon } from "../icons.js";
import { useNow } from "../shared-clock.js";
import type { Identity } from "../storage.js";
import { agoWords, ConfirmDialog, type Confirmation } from "../ui.js";
import { ToolMenu, useToolPick } from "./AskBox.js";
import { paintFx } from "./inspect-paint.js";
import { MARKER_CSS } from "../../design-marker.js";
import { bookOf } from "./inspect-values.js";
import { designApi, type DesignStore, designStore, forgetDesign, NotOk, renameDesign, same, say, whyNot } from "./use-design.js";

const icon = { size: 16, strokeWidth: 1.5 } as const;
/** A folder's own name, whichever way its path leans. */
export const folderOf = (path: string): string => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

// ── What to start from ──

const EMPTY = { id: "", name: "", frames: [], tokens: [], notes: [], uses: [], rev: 0, by: "", createdAt: 0, updatedAt: 0 } satisfies DesignDoc;
const START = {
  component: { label: "A component", icon: <BoxIcon {...icon} />, name: "Component", w: 320, h: null },
  screen: { label: "A screen", icon: <MonitorIcon {...icon} />, name: "Screen", w: 1280, h: 800 },
  phone: { label: "A phone screen", icon: <SmartphoneIcon {...icon} />, name: "Phone", w: 390, h: 844 },
} as const;
export type Start = keyof typeof START;
const startFrames = (s: Start): DesignFrame[] => {
  const { name, w, h } = START[s];
  return addFrame(EMPTY, { name, w, h, root: blankNode("frame") }).doc.frames;
};

// ── The list ──

/** As last read, so coming back from a design shows the shelf at once. */
let last: { who: string; cards: DesignCard[] } | null = null;
const LOOK_EVERY = 10_000;
/** The same cards where nothing about them changed, so their pictures aren't drawn again. */
const settle = (was: DesignCard[], now: DesignCard[]): DesignCard[] => {
  const by = new Map(was.map((c) => [c.id, c]));
  const next = now.map((c) => {
    const old = by.get(c.id);
    return old && old.updatedAt === c.updatedAt && same(old, c) ? old : c;
  });
  return next.length === was.length && next.every((c, i) => c === was[i]) ? was : next;
};

function useShelf(identity: Identity) {
  const [cards, setCards] = useState<DesignCard[] | null>(() => (last?.who === identity.id ? last.cards : null));
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const now = await designApi.list();
      const next = settle(last?.who === identity.id ? last.cards : [], now);
      last = { who: identity.id, cards: next };
      setCards(next);
      setError("");
    } catch (e) {
      setError(whyNot(e));
    }
  }, [identity.id]);
  useEffect(() => {
    // Another window, or a thread's agent, may add to it: looked at again while it is in view.
    const look = () => document.visibilityState !== "hidden" && void load();
    look();
    const every = setInterval(look, LOOK_EVERY);
    document.addEventListener("visibilitychange", look);
    addEventListener("focus", look);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", look);
      removeEventListener("focus", look);
    };
  }, [load]);
  return { cards, error, load };
}

export function Shelf({ identity, onOpen }: { identity: Identity; onOpen: (id: string) => void }) {
  const { cards, error, load } = useShelf(identity);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const making = useRef(false);
  /** One press, one design: a double click must not make two. */
  const make = async (what: string, from: Parameters<typeof designApi.make>[0], first?: DesignStore["first"]) => {
    if (making.current) return false;
    making.current = true;
    setBusy(what);
    try {
      const d = await designApi.make(from);
      if (first) designStore(identity, d.id).first = first;
      onOpen(d.id);
      return true;
    } catch (e) {
      say(whyNot(e), { tone: "bad" });
      return false;
    } finally {
      making.current = false;
      setBusy("");
    }
  };

  const actions = (c: DesignCard): DropdownMenuItem[] => [
    {
      label: "Rename",
      icon: <PencilIcon {...icon} />,
      onSelect: () =>
        setConfirm({
          title: "Rename design",
          action: "Rename",
          danger: false,
          icon: "pencil",
          input: { label: "Name", value: c.name, maxLength: 120 },
          onConfirm: async (value) => {
            const name = value.trim();
            if (!name || name === c.name) return;
            await renameDesign(c.id, name).catch((e: unknown) => Promise.reject(new Error(whyNot(e))));
            await load();
          },
        }),
    },
    {
      label: "Duplicate",
      icon: <CopyIcon {...icon} />,
      onSelect: () =>
        void designApi.copy(c.id).then(
          () => load(),
          (e: unknown) => say(whyNot(e), { tone: "bad" }),
        ),
    },
    {
      label: "Delete",
      icon: <Trash2Icon {...icon} />,
      danger: true,
      divider: true,
      onSelect: () => setConfirm(askDelete(c, load)),
    },
  ];
  const menuFor = (target: HTMLElement) => {
    const c = cards?.find((x) => x.id === target.closest<HTMLElement>("[data-design]")?.dataset.design);
    return c ? actions(c) : [];
  };

  const newDesign = (
    <Button icon={<PlusIcon {...icon} />} loading={busy === "new"} onClick={() => void make("new", {})}>
      New design
    </Button>
  );
  return (
    <>
      <PageHeader title="Design" actions={cards?.length ? newDesign : undefined} />
      {cards === null ? (
        error ? (
          <Failed why={error} onRetry={load} />
        ) : (
          <Loading label="Loading your designs" className="dz-shelf">
            {[0, 1, 2].map((i) => (
              <div key={i} className="dz-wait">
                <Skeleton height="auto" radius="var(--r-lg)" className="dz-wait__pic" />
                <Skeleton width="55%" />
              </div>
            ))}
          </Loading>
        )
      ) : cards.length ? (
        <ContextMenu aria-label="Design" items={menuFor}>
          <ul className="dz-shelf" aria-label="Designs">
            {cards.map((c) => (
              <Tile key={c.id} card={c} onOpen={onOpen} actions={actions} />
            ))}
          </ul>
        </ContextMenu>
      ) : (
        <Nothing identity={identity} busy={busy} onNew={newDesign} onStart={(s) => void make(s, { frames: startFrames(s) })} onAsk={(first) => make("ask", { name: nameFrom(first.text) }, first)} />
      )}
      {confirm && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

/** Asked before a design goes, from the shelf and from the design itself. */
export const askDelete = (c: { id: string; name: string }, then: () => unknown): Confirmation => ({
  title: `Delete “${c.name}”?`,
  body: "Its frames and pictures go with it. This can't be undone.",
  action: "Delete",
  danger: true,
  onConfirm: async () => {
    await designApi.remove(c.id).catch((e: unknown) => {
      // Deleted in another window already is deleted.
      if (!(e instanceof NotOk && e.status === 404)) throw new Error(whyNot(e));
    });
    forgetDesign(c.id);
    if (last) last = { ...last, cards: last.cards.filter((x) => x.id !== c.id) };
    await then();
  },
});

/** What was described, short enough to be its name until it is given one. */
const nameFrom = (text: string): string => {
  const line = text.trim().split(/\n/)[0]!.replace(/^(please\s+)?(design|draw|make|create|build)\s+(me\s+)?(an?\s+|the\s+)?/i, "").replace(/[.!?,;:\s]+$/, "") || text.trim();
  const short = line.length > 40 ? `${line.slice(0, 40).replace(/\s+\S*$/, "")}…` : line;
  return short.charAt(0).toUpperCase() + short.slice(1);
};

function Failed({ why, onRetry }: { why: string; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <EmptyState
      icon={<CircleAlertIcon {...icon} />}
      title="Couldn't read your designs"
      text={<span role="alert">{why}</span>}
      action={
        <Button variant="secondary" loading={busy} onClick={() => (setBusy(true), void onRetry().finally(() => setBusy(false)))}>
          Try again
        </Button>
      }
    />
  );
}

// ── A tile ──

const Tile = memo(
  function Tile({ card, onOpen, actions }: { card: DesignCard; onOpen: (id: string) => void; actions: (c: DesignCard) => DropdownMenuItem[] }) {
    return (
      <Card as="li" interactive className="dz-card" data-design={card.id}>
        <Cover card={card} />
        <CardHeader
          title={
            <button type="button" onClick={() => onOpen(card.id)}>
              {card.name}
            </button>
          }
          description={<About card={card} />}
          action={
            <DropdownMenu
              align="end"
              items={actions(card)}
              trigger={({ triggerProps }) => <IconButton {...triggerProps} size="sm" title="" icon={<MoreHorizontalIcon {...icon} />} label={`More for ${card.name}`} />}
            />
          }
        />
      </Card>
    );
  },
  // The menu's actions are the same whatever draw they came from.
  (a, b) => a.card === b.card && a.onOpen === b.onOpen,
);

/** Its project and how long ago it changed, told by the minute: the tile itself is only drawn again when the design changes. */
function About({ card }: { card: DesignCard }) {
  useNow(60_000);
  return [card.folder && folderOf(card.folder), agoWords(card.updatedAt)].filter(Boolean).join(" · ");
}

/** A picture that isn't there any more, in place of an address nothing can load. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** The board's frame has a rule of its own against loading anything; here an SVG's picture or mask would fetch from the address in it,
 *  even one spelled with backslashes. */
const local = ([k, v]: [string, string]) => (/href$/i.test(k) ? /^\s*(#|data:image\/|asset:)/i.test(v) : noAddress(v) && !(v.includes("\\") && v.includes("(")));
/** A moving fill held still, since a shelf of them all moving would be a lot of work to look at, and nothing with an address. */
const still = (n: DNode, paint: (fx: DesignFx) => string): DNode => ({
  ...n,
  attrs: Object.fromEntries(Object.entries(n.attrs).filter(local)),
  ...(n.fx && !n.fx.off ? { style: { ...n.style, "background-image": paint(n.fx), "background-size": "100% 100%", ...(n.fx.kind === "dither" ? { "image-rendering": "pixelated" } : {}) } } : {}),
  children: n.children.map((c) => still(c, paint)),
});
const flat = (fx: DesignFx) => `linear-gradient(${fx.color}, ${fx.color})`;
/** One picture of a moving fill, as the CSS that shows it. */
function painter(tokens: DesignToken[]): (fx: DesignFx) => string {
  const done = new Map<string, string>();
  return (fx) => {
    const key = JSON.stringify(fx);
    if (!done.has(key)) {
      const c = document.createElement("canvas");
      paintFx(c, fx, bookOf(tokens), 0);
      done.set(key, `url(${c.toDataURL()})`);
    }
    return done.get(key)!;
  };
}
/** One frame as inert markup with nothing in it that runs or loads. */
export function coverHtml(card: Pick<DesignCard, "cover" | "tokens" | "assets">, paint: (fx: DesignFx) => string = flat): string {
  const f = cleanFrames([card.cover])[0];
  if (!f) return "";
  const missing = [...JSON.stringify(f.root).matchAll(/asset:([a-z0-9]+)/g)].map((m) => [m[1]!, BLANK]);
  const size = `${f.w === null ? "" : `width:${f.w}px;`}${f.h === null ? "" : `height:${f.h}px;overflow:hidden;background:#fff;`}`;
  return (
    `<style>:host{all:initial;contain:strict}${tokensCss(card.tokens).replace(/^:root/, ":host")}${BASE_CSS}${MARKER_CSS}` +
    `.f{position:absolute;left:50%;top:0;display:grid;grid-template:minmax(100%,auto)/minmax(0,1fr);width:max-content;max-width:2400px;transform-origin:0 0;visibility:hidden;color:#000;color-scheme:light;font:16px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}.f>*{min-width:0}</style>` +
    `<div class="f" style="${size}">${writeHtml(still(f.root, paint), { visible: true, assets: { ...(Object.fromEntries(missing) as DesignAssets), ...card.assets } })}</div>`
  );
}

/** Several frames as they lie on the board, inert as a cover is. Each is marked `.f`; whoever shows it fits them (fitSheet). */
export function sheetHtml(of: { frames: readonly DesignFrame[]; tokens: DesignToken[]; assets?: DesignAssets }, paint: (fx: DesignFx) => string = painter(of.tokens)): string {
  const one = of.frames.map((f) => coverHtml({ cover: f, tokens: of.tokens, ...(of.assets ? { assets: of.assets } : {}) }, paint).replace(/^<style>[\s\S]*?<\/style>/, "").replace('<div class="f" style="', `<div class="f" style="left:${Number(f.x) || 0}px;top:${Number(f.y) || 0}px;visibility:visible;`));
  return `<style>:host{all:initial;contain:strict;overflow:hidden}${tokensCss(of.tokens).replace(/^:root/, ":host")}${BASE_CSS}${MARKER_CSS}.all{position:absolute;left:0;top:0;transform-origin:0 0;visibility:hidden}.f{position:absolute;display:grid;grid-template:minmax(100%,auto)/minmax(0,1fr);width:max-content;max-width:2400px;color:#000;color-scheme:light;font:16px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}.f>*{min-width:0}</style><div class="all">${one.join("")}</div>`;
}
/** Puts all of a sheet's frames in the middle of what it is drawn in, as large as fits and never larger than they are. */
export function fitSheet(el: HTMLElement, pad = 0): void {
  const all = el.shadowRoot?.querySelector<HTMLElement>(".all");
  const frames = [...(all?.children ?? [])] as HTMLElement[];
  const [W, H] = [el.clientWidth - 2 * pad, el.clientHeight - 2 * pad];
  if (!all || !frames.length || W <= 0 || H <= 0) return;
  const x = Math.min(...frames.map((f) => f.offsetLeft));
  const y = Math.min(...frames.map((f) => f.offsetTop));
  const w = Math.max(...frames.map((f) => f.offsetLeft + f.offsetWidth)) - x;
  const h = Math.max(...frames.map((f) => f.offsetTop + f.offsetHeight)) - y;
  if (!w || !h) return;
  const by = Math.min(1, W / w, H / h);
  all.style.transform = `translate(${pad + (W - w * by) / 2 - x * by}px, ${pad + (H - h * by) / 2 - y * by}px) scale(${by})`;
  all.style.visibility = "visible";
}

const Cover = memo(function Cover({ card }: { card: DesignCard }) {
  const host = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  // Drawn when it is about to be seen, not a hundred at once.
  useEffect(() => {
    const el = host.current;
    if (!el || near) return;
    const io = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || !near) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    root.innerHTML = coverHtml(card, painter(card.tokens));
    const f = root.querySelector<HTMLElement>(".f");
    if (!f) return;
    const fit = () => {
      const [W, H, w, h] = [el.clientWidth, el.clientHeight, f.offsetWidth, f.offsetHeight];
      if (!W || !w || !h) return;
      // Whole when it can be; a tall screen is shown wide enough to read as one, its foot out of sight.
      const by = Math.min(1, (W - 40) / w, Math.max((H - 32) / h, (W * 0.46) / w));
      const top = h * by > H - 32 ? 16 : (H - h * by) / 2;
      f.style.transform = `translate(${(-w * by) / 2}px, ${top}px) scale(${by})`;
      f.style.visibility = "visible";
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(f);
    return () => ro.disconnect();
  }, [card, near]);
  return (
    <span className="dz-card__pic">
      {card.cover ? <span ref={host} className="dz-card__draw" aria-hidden="true" inert /> : <FrameIcon {...icon} aria-hidden="true" />}
    </span>
  );
});

// ── Nothing yet ──

function Nothing({ identity, busy, onNew, onStart, onAsk }: { identity: Identity; busy: string; onNew: ReactNode; onStart: (s: Start) => void; onAsk: (first: NonNullable<DesignStore["first"]>) => Promise<boolean> }) {
  const of = useToolPick(identity);
  const { tool, model, account } = of;
  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false);
  const go = async () => {
    if (!text.trim() || !tool || asking) return;
    setAsking(true);
    if (!(await onAsk({ text: text.trim(), tool, ...(model ? { model } : {}), ...(account ? { account } : {}) }))) setAsking(false);
  };
  return (
    <div className="dz-nothing">
      <EmptyState bare icon={<Icon name="design" size={16} />} title="Nothing designed yet" text="Design a component or a screen, then use it in any thread." action={onNew} />
      <div className="dz-start" role="group" aria-label="Start from">
        {(Object.keys(START) as Start[]).map((s) => (
          <Button key={s} variant="secondary" size="lg" icon={START[s].icon} loading={busy === s} onClick={() => onStart(s)}>
            {START[s].label}
          </Button>
        ))}
      </div>
      <div className="dz-describe">
        <TextArea
          aria-label="Describe one"
          placeholder="Or describe one: a booking card with a photo, three times and a price"
          minRows={3}
          maxRows={8}
          maxLength={8000}
          value={text}
          disabled={asking}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void go();
          }}
        />
        <div className="dz-describe__foot">
          {tool ? (
            <ToolMenu of={of} />
          ) : of.tools ? (
            <Button size="sm" variant="ghost" onClick={() => dispatchEvent(new CustomEvent("friday:settings", { detail: { tab: "tools" } }))}>
              Add a coding tool to describe one
            </Button>
          ) : (
            <span />
          )}
          <Button loading={asking} disabled={!text.trim() || !tool} onClick={() => void go()}>
            Design it
          </Button>
        </div>
      </div>
    </div>
  );
}
