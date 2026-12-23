/**
 * Pictures, in the right panel: chosen, fitted, cropped, tiled, turned and adjusted, both an <img> and one behind an element.
 *
 * What CSS can't do (turning one in a fill, warmth, highlights) is drawn into a new picture that knows which one it was made from and how
 * (design-pictures.ts). While a slider is dragged only the board shows it, on this element; the picture is made and kept once, when the
 * hand has stopped, and that is one step to undo.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX, type ReactNode } from "react";
import { FlipHorizontal2Icon, FlipVertical2Icon, RotateCwSquareIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import type { SelectOption } from "@/components/affect/select";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignAssets, DesignDoc, DNode, StackItem, StateName } from "../../design-model.js";
import { cropTo } from "../../design-arrange.js";
import { nodeIn, setAttr } from "../../design-ops.js";
import { originOf, PLAIN_LOOK, readLook, turned, writeLook, type PictureLook, type Tone } from "../../design-pictures.js";
import { useDesk, valOf, type Desk, type Look, type Target } from "./inspect-desk.js";
import { Entry, NumberRow, NumField, Pair, PickRow, Row, useLatest } from "./inspect-fields.js";
import { withMore, type More } from "./inspect-fills.js";
import { Opener } from "./inspect-stack.js";
import { longhands, num, parseLen, splitTop } from "./inspect-values.js";
import { keptLook, shownLook } from "./picture-draw.js";

// ── Which picture ──

const refIn = (css: string): string | undefined => /asset:([a-z0-9]+)/i.exec(css)?.[1];
const inline = (css: string): string | undefined => /^(?:url\(\s*["']?)?(data:image\/[^"')]+)/i.exec(css)?.[1];
/** The address a picture is drawn from in the panel. */
export const drawn = (css: string, assets: DesignAssets): string | undefined => ((ref) => (ref ? assets[ref] : inline(css)))(refIn(css));

/** Picks a file and puts it where `use` says, on what was selected as it was picked, however long the picture takes. */
export function usePicture(use: (desk: Desk, ids: string[], ref: string, state: StateName | null) => void): { pick: () => void; busy: boolean; input: JSX.Element } {
  const desk = useDesk();
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  return {
    busy,
    pick: () => file.current?.click(),
    input: (
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml"
        hidden
        onChange={(e) => {
          const picked = e.target.files?.[0];
          // The same file picked twice is still a pick.
          e.target.value = "";
          if (!picked) return;
          const ids = desk.target().nodes.map((n) => n.id);
          const { state } = desk.ed();
          setBusy(true);
          desk
            .ed()
            .addAsset(picked)
            .then((ref) => use(desk, ids, ref, state))
            .catch((err: unknown) => desk.ed().say(err instanceof Error && err.message ? err.message : "That picture could not be added.", { tone: "bad" }))
            .finally(() => setBusy(false));
        }}
      />
    ),
  };
}

// ── Adjusted ──

/** A data URL as a file. Read here: the page's own rules may not let it be fetched. */
function fileOf(url: string): Blob {
  const comma = url.indexOf(",");
  const head = url.slice(5, comma);
  const body = url.slice(comma + 1);
  const bytes = /;base64$/i.test(head) ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(body));
  return new Blob([bytes], { type: head.split(";")[0] });
}
/** How long a hand has to rest before what it did is kept. */
const REST = 400;
/** A hand that rests in the middle of a drag isn't done: nothing is kept until it lets go, so a drag is one picture and one step. */
let pressed = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (pressed = true), true);
  for (const end of ["pointerup", "pointercancel", "blur"]) window.addEventListener(end, () => (pressed = false), true);
}
export interface Adjusting {
  look: PictureLook;
  /** "gif": it moves, and drawn anew it wouldn't. "no": there is no picture here to draw. */
  can: "yes" | "gif" | "no";
  set(to: Partial<PictureLook> | ((l: PictureLook) => PictureLook)): void;
}
interface At {
  src: string;
  el: string;
  /** Puts another picture where this one was. */
  swap: (was: string, ref: string) => void;
}
interface Job {
  look: PictureLook;
  /** What it is made from. */
  base: { from: string | undefined; url: string | undefined };
  at: At;
  timer: number;
}
/** `src`: the picture as the design says it, `asset:ID` somewhere in it. `el`: the element that shows it. */
export function useAdjust(src: string, el: string, assets: DesignAssets, swap: At["swap"]): Adjusting {
  const desk = useDesk();
  const [draft, setDraft] = useState<PictureLook | null>(null);
  const data = drawn(src, assets);
  const now = useMemo(() => {
    const made = data ? originOf(data) : null;
    // One whose original is gone is a picture like any other.
    return made && assets[made.from] ? { from: made.from, url: assets[made.from]!, look: readLook(made.look) } : { from: refIn(src), url: data, look: PLAIN_LOOK };
  }, [data, assets, src]);
  const job = useRef<Job | null>(null);
  const line = useRef(Promise.resolve());
  const painting = useRef<{ again: boolean } | null>(null);

  const keep = useCallback(() => {
    const j = job.current;
    if (!j) return;
    window.clearTimeout(j.timer);
    job.current = null;
    const { board } = desk.ed();
    line.current = line.current.then(async () => {
      const ed = desk.ed();
      const was = refIn(j.at.src);
      try {
        const look = writeLook(j.look);
        const { url = "" } = j.base;
        const from = j.base.from ?? (await ed.addAsset(fileOf(url))).replace("asset:", "");
        const ref = look ? await ed.addMade(await keptLook(url, j.look), from, look) : `asset:${from}`;
        j.at.swap(j.at.src, ref);
        // What was begun meanwhile goes on from this one.
        if (job.current?.at.src === j.at.src) job.current.at = { ...job.current.at, src: j.at.src.replace(/asset:[a-z0-9]+|data:image\/[^"')]+/i, ref) };
      } catch (err) {
        ed.say(err instanceof Error && err.message ? err.message : "That picture could not be changed.", { tone: "bad" });
      }
      if (!job.current) setDraft(null);
      // After the board has the new one, so the old one doesn't flash up between.
      if (was) window.setTimeout(() => job.current || board?.tryPicture?.(j.at.el, was, null), 300);
    });
  }, [desk]);
  const paint = useCallback(() => {
    if (painting.current) return void (painting.current.again = true);
    const j = job.current;
    const was = j && refIn(j.at.src);
    const url = j?.base.url;
    if (!j || !was || !url) return;
    const mine = (painting.current = { again: false });
    void shownLook(url, j.look)
      .then((to) => job.current && desk.ed().board?.tryPicture?.(j.at.el, was, to))
      .catch(() => {})
      .finally(() => {
        painting.current = null;
        if (mine.again) paint();
      });
  }, [desk]);
  // Another picture, or the card shut: what was done to this one is kept at once.
  useEffect(() => () => keep(), [el, keep]);
  return {
    look: draft ?? now.look,
    can: !data ? "no" : /^data:image\/gif/i.test(now.url ?? "") ? "gif" : "yes",
    set: useLatest((to) => {
      const j = (job.current ??= { look: draft ?? now.look, base: now, at: { src, el, swap }, timer: 0 });
      j.look = typeof to === "function" ? to(j.look) : { ...j.look, ...to };
      window.clearTimeout(j.timer);
      const rest = () => (pressed ? (j.timer = window.setTimeout(rest, REST)) : keep());
      j.timer = window.setTimeout(rest, REST);
      setDraft(j.look);
      paint();
    }),
  };
}

const TONES: readonly { key: Tone; label: string }[] = [
  { key: "exposure", label: "Exposure" },
  { key: "contrast", label: "Contrast" },
  { key: "saturation", label: "Saturation" },
  { key: "warmth", label: "Warmth" },
  { key: "tint", label: "Tint" },
  { key: "highlights", label: "Highlights" },
  { key: "shadows", label: "Shadows" },
];
const Tuned = memo(function Tuned({ label, value, save }: { label: string; value: number; save: (n: number) => void }) {
  return (
    <Row label={label}>
      <div className="dzp-tone">
        <input type="range" className="dzp-range" aria-label={`${label}, slider`} min={-100} max={100} value={value} style={{ "--from": `${Math.min(50, 50 + value / 2)}%`, "--to": `${Math.max(50, 50 + value / 2)}%` } as CSSProperties} onChange={(e) => save(Number(e.target.value))} onDoubleClick={() => save(0)} />
        <NumField label={label} value={value} min={-100} max={100} save={(n) => save(n ?? 0)} />
      </div>
    </Row>
  );
});
export function Tones({ adjust }: { adjust: Adjusting }) {
  const { look, can, set } = adjust;
  if (can !== "yes") return <p className="dz-note">{can === "gif" ? "A moving picture can’t be adjusted" : "Choose a picture first"}</p>;
  const any = TONES.some((t) => look[t.key] !== 0);
  return (
    <>
      {TONES.map((t) => (
        <Tuned key={t.key} label={t.label} value={look[t.key]} save={(n) => set({ [t.key]: n })} />
      ))}
      <Button size="sm" variant="ghost" disabled={!any} onClick={() => set(Object.fromEntries(TONES.map((t) => [t.key, 0])))}>
        As it came
      </Button>
    </>
  );
}
const icon = { size: 14, strokeWidth: 1.6 } as const;
export function Turns({ adjust }: { adjust: Adjusting }) {
  const { can, set, look } = adjust;
  if (can !== "yes") return null;
  return (
    <span className="dzp-turns">
      <Tooltip content="Turn by 90°">
        <IconButton size="sm" title="" label="Turn the picture" icon={<RotateCwSquareIcon {...icon} />} onClick={() => set(turned)} />
      </Tooltip>
      <Tooltip content="Flip left to right">
        <IconButton size="sm" title="" label="Flip the picture left to right" aria-pressed={look.flipX} icon={<FlipHorizontal2Icon {...icon} />} onClick={() => set((l) => ({ ...l, flipX: !l.flipX }))} />
      </Tooltip>
      <Tooltip content="Flip top to bottom">
        <IconButton size="sm" title="" label="Flip the picture top to bottom" aria-pressed={look.flipY} icon={<FlipVertical2Icon {...icon} />} onClick={() => set((l) => ({ ...l, flipY: !l.flipY }))} />
      </Tooltip>
    </span>
  );
}
export function PictureRow({ thumb, has, use, end }: { thumb?: string; has: boolean; use: Parameters<typeof usePicture>[0]; end?: ReactNode }) {
  const { pick, busy, input } = usePicture(use);
  return (
    <Row label="Picture">
      <div className="dz-picture dzp-picture">
        {thumb && <img className="dz-thumb" src={thumb} alt="" />}
        <Button size="md" variant="secondary" loading={busy} onClick={pick}>
          {has ? "Change" : "Choose"}
        </Button>
        {end}
        {input}
      </div>
    </Row>
  );
}

// ── Where it is in its box ──

const PLACES: Record<string, number> = { left: 0, top: 0, center: 50, right: 100, bottom: 100 };
/** "center", "20% 40%" as two percents; null when it is said in lengths. */
export function placeOf(v: string): { x: number; y: number } | null {
  const words = splitTop(v.toLowerCase() || "0% 0%", " ");
  if (words.length > 2) return null;
  const n = (w: string): number | null => PLACES[w] ?? ((l) => (l && (l.unit === "%" || l.n === 0) ? l.n : null))(parseLen(w));
  const other = /^(top|bottom)$/.test(words[0]!) || /^(left|right)$/.test(words[1] ?? "");
  const [a, b] = other ? [words[1] ?? "center", words[0]!] : [words[0]!, words[1] ?? "center"];
  const [x, y] = [n(a), n(b)];
  return x === null || y === null ? null : { x, y };
}
function PlaceRow({ place, save }: { place: { x: number; y: number }; save: (p: { x: number; y: number }, merge?: string) => void }) {
  return (
    <Row label="Place">
      <Pair>
        <NumField label="Picture across" value={place.x} prefix="X" unit="%" min={-200} max={300} save={(n, merge) => save({ ...place, x: n ?? 50 }, merge)} />
        <NumField label="Picture down" value={place.y} prefix="Y" unit="%" min={-200} max={300} save={(n, merge) => save({ ...place, y: n ?? 50 }, merge)} />
      </Pair>
    </Row>
  );
}
const asPlace = (p: { x: number; y: number }) => `${num(p.x, 1)}% ${num(p.y, 1)}%`;

// ── Behind an element ──

export type Fit = "cover" | "contain" | "stretch" | "crop" | "tile" | "own";
/** How a picture sits in its box, as its fill keeps it. */
export const FIT_AS: Record<Fit, More> = {
  cover: { size: "cover", position: "center", repeat: "no-repeat" },
  contain: { size: "contain", position: "center", repeat: "no-repeat" },
  stretch: { size: "100% 100%", repeat: "no-repeat" },
  crop: { size: "150% auto", position: "center", repeat: "no-repeat" },
  tile: { size: "80px auto" },
  own: { position: "center", repeat: "no-repeat" },
};
const FITS: SelectOption[] = [
  { value: "cover", label: "Fill the box" },
  { value: "contain", label: "Show all of it" },
];
export const BACK_FITS: SelectOption[] = [...FITS, { value: "crop", label: "Crop" }, { value: "tile", label: "Tile" }, { value: "stretch", label: "Stretch" }, { value: "own", label: "Its own size" }];
const IMG_FITS: SelectOption[] = [...FITS, { value: "stretch", label: "Stretch" }, { value: "none", label: "Its own size" }];
const wide = (size: string | undefined, unit: string): number | null => ((l) => (l && l.unit === unit ? l.n : null))(parseLen(/^(\S+)( auto)?$/.exec(size ?? "")?.[1] ?? ""));
export function fitOf(more: More | undefined): Fit {
  const size = more?.size ?? "";
  if (size === "cover" || size === "contain") return size;
  if (size === "100% 100%") return "stretch";
  if (more?.repeat !== "no-repeat") return "tile";
  return wide(size, "%") !== null ? "crop" : "own";
}
export type EditFill = (label: string, fn: (i: StackItem) => StackItem, merge?: string) => void;
export function PictureCard({ item, edit, use, thumb, adjust }: { item: StackItem; edit: EditFill; use: Parameters<typeof usePicture>[0]; thumb?: string; adjust: Adjusting }) {
  const fit = fitOf(item.more);
  const place = placeOf(item.more?.position ?? "");
  const [across, zoom] = [wide(item.more?.size, "px"), wide(item.more?.size, "%")];
  return (
    <>
      <PictureRow has thumb={thumb} use={use} end={<Turns adjust={adjust} />} />
      <PickRow label="Fit" value={fit} options={BACK_FITS} pick={(v) => edit("Picture fit", (i) => withMore(i, { size: "", position: "", repeat: "", ...FIT_AS[v as Fit] }))} />
      {fit === "crop" && <NumberRow label="Zoom" name="Picture zoom" value={zoom ?? 100} unit="%" min={1} max={2000} save={(n, merge) => edit("Picture zoom", (i) => withMore(i, { size: `${num(n ?? 100, 1)}% auto` }), merge)} />}
      {fit === "tile" && (across !== null || !item.more?.size) && <NumberRow label="Tile" name="Tile size" value={across ?? 0} quiet={across === null} unit="px" min={1} max={4000} save={(n, merge) => edit("Tile size", (i) => withMore(i, { size: n ? `${num(n, 1)}px auto` : "" }), merge)} />}
      {fit !== "stretch" && place && <PlaceRow place={place} save={(p, merge) => edit("Picture place", (i) => withMore(i, { position: asPlace(p) }), merge)} />}
      <hr className="dzp-rule" />
      <Tones adjust={adjust} />
    </>
  );
}

// ── An <img> ──

/** A picture seen through a smaller window (cropTo): the box, and the <img> placed in it. */
export function windowed(box: DNode | null | undefined): { box: DNode; img: DNode } | null {
  const img = box?.children.length === 1 ? box.children[0]! : null;
  if (!box || img?.tag !== "img" || longhands(img.style).position !== "absolute" || !/^(hidden|clip)$/.test(longhands(box.style)["overflow-x"] ?? "")) return null;
  return ["left", "top", "width", "height"].every((k) => parseLen(img.style[k] ?? "")?.unit === "%" || img.style[k] === "0") ? { box, img } : null;
}
export interface Shown {
  /** The <img> elements. */
  imgs: DNode[];
  /** What each is seen through, when it is cropped. Only for one. */
  box: DNode | null;
}
/** The pictures of what is selected; null when it is anything else. */
export function picturesOf(t: Target): Shown | null {
  const one = t.nodes.length === 1 ? t.nodes[0]! : null;
  const seen = windowed(one) ?? (one?.tag === "img" ? windowed(t.parents.get(one.id)) : null);
  if (seen) return { imgs: [seen.img], box: seen.box };
  return t.nodes.length && t.nodes.every((n) => n.tag === "img") ? { imgs: t.nodes, box: null } : null;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Cuts {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** How much of each side of a picture its window hides, in percent, and back. `pic`: the picture in parts of the window. */
export const cutsOf = (p: Rect): Cuts => ({ left: (-p.x / p.w) * 100, right: ((p.x + p.w - 1) / p.w) * 100, top: (-p.y / p.h) * 100, bottom: ((p.y + p.h - 1) / p.h) * 100 });
export const picOf = (c: Cuts): Rect => {
  const [w, h] = [1 - (c.left + c.right) / 100, 1 - (c.top + c.bottom) / 100];
  return { x: -c.left / 100 / w, y: -c.top / 100 / h, w: 1 / w, h: 1 / h };
};
const parentOf = (doc: DesignDoc, id: string): { frame: string; node: DNode } | null => {
  for (const f of doc.frames) {
    const find = (n: DNode): DNode | undefined => (n.children.some((c) => c.id === id) ? n : n.children.map(find).find(Boolean));
    const node = find(f.root);
    if (node) return { frame: f.id, node };
  }
  return null;
};
function CropCard({ shown, src, fit, place }: { shown: Shown; src: string | undefined; fit: string; place: { x: number; y: number } }) {
  const desk = useDesk();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [img] = shown.imgs;
  useEffect(() => {
    let on = true;
    const el = new Image();
    if (src) (el.src = src), el.decode().then(() => on && setSize({ w: el.naturalWidth, h: el.naturalHeight }), () => {});
    return () => void (on = false);
  }, [src]);
  const css = desk.css(desk.target().nodes[0]?.id ?? "");
  const [cw, ch] = [parseFloat(css?.width ?? ""), parseFloat(css?.height ?? "")];
  const part = (k: string) => (parseLen(img!.style[k] ?? "")?.n ?? 0) / 100;
  if (!size || !cw || !ch) return null;
  let pic: Rect;
  let [w, h] = [cw, ch];
  if (shown.box) {
    pic = { x: part("left"), y: part("top"), w: part("width"), h: part("height") };
    // The <img> itself is selected, not its window.
    if (desk.target().nodes[0]?.id === img!.id) [w, h] = [cw / pic.w, ch / pic.h];
  } else {
    const [kx, ky] = [cw / size.w, ch / size.h];
    const k = fit === "cover" ? Math.max(kx, ky) : fit === "contain" ? Math.min(kx, ky) : fit === "none" ? 1 : 0;
    const [pw, ph] = k ? [size.w * k, size.h * k] : [cw, ch];
    pic = { x: ((cw - pw) * place.x) / 100 / cw, y: ((ch - ph) * place.y) / 100 / ch, w: pw / cw, h: ph / ch };
  }
  if (!pic.w || !pic.h) return null;
  const cuts = cutsOf(pic);
  const save = (side: keyof Cuts, against: keyof Cuts) => (n: number | null, merge?: string) => {
    const next = { ...cuts, [side]: Math.min(n ?? 0, 95 - cuts[against]) };
    const to = picOf(next);
    const box = { width: `${num((w * pic.w) / to.w, 0)}px`, height: `${num((h * pic.h) / to.h, 0)}px` };
    desk.edit("Crop", (doc) => cropTo(doc, shown.box?.id ?? img!.id, box, to).doc, merge && `crop-${side}`);
    if (shown.box) return;
    // It has a window round it now, and that is what has a size and a place.
    const made = parentOf(desk.ed().doc, img!.id);
    if (made) desk.ed().select({ frame: made.frame, nodes: [made.node.id] });
  };
  const field = (side: keyof Cuts, against: keyof Cuts, mark: string) => <NumField label={`Cut from the ${side}`} value={Math.round(cuts[side] * 10) / 10} prefix={mark} unit="%" min={-200} max={95} save={save(side, against)} />;
  return (
    <>
      <Row label="Across">
        <Pair>
          {field("left", "right", "L")}
          {field("right", "left", "R")}
        </Pair>
      </Row>
      <Row label="Down">
        <Pair>
          {field("top", "bottom", "T")}
          {field("bottom", "top", "B")}
        </Pair>
      </Row>
    </>
  );
}
const same = (t: string) => t.trim();
const AltRow = memo(function AltRow({ id, alt }: { id: string; alt: string }) {
  const desk = useDesk();
  const save = useCallback((v: string) => desk.edit("Description", (doc) => setAttr(doc, id, "alt", v)), [desk, id]);
  return (
    <Row label="Shows">
      <div className="dz-field">
        <Entry label="What the picture shows, for people who can't see it" text={alt} placeholder="Say what it shows" read={same} save={save} />
      </div>
    </Row>
  );
});
export function ImageRows({ shown, look, assets }: { shown: Shown; look: Look; assets: DesignAssets }) {
  const desk = useDesk();
  const { imgs, box } = shown;
  const first = imgs[0]!;
  const ids = imgs.map((n) => n.id);
  const src = first.attrs.src ?? "";
  const alike = imgs.every((n) => (n.attrs.src ?? "") === src);
  const thumb = alike ? drawn(src, assets) : undefined;
  const swap = (was: string, ref: string) => desk.edit("Picture adjusted", (doc) => ids.reduce((d, id) => (nodeIn(d, id)?.attrs.src === was ? setAttr(d, id, "src", ref) : d), doc));
  const adjust = useAdjust(alike ? src : "", first.id, assets, swap);
  const use = (_: Desk, __: string[], ref: string) => desk.edit("Picture", (doc) => ids.reduce((d, id) => setAttr(d, id, "src", ref), doc));
  const fit = valOf(look, "object-fit");
  const at = valOf(look, "object-position");
  const place = at.mixed ? null : placeOf(at.css || "50% 50%");
  const toned = TONES.some((t) => adjust.look[t.key] !== 0);
  return (
    <>
      <PictureRow has={!!src} thumb={thumb} use={use} end={<Turns adjust={adjust} />} />
      {!box && <PickRow label="Fit" value={fit.css === "fill" || !fit.css ? "stretch" : fit.css} mixed={fit.mixed} options={IMG_FITS} pick={(v) => desk.change("Picture fit", { "object-fit": v === "stretch" ? "fill" : v })} />}
      {!box && place && /^(cover|contain|none)$/.test(fit.css) && <PlaceRow place={place} save={(p, merge) => desk.change("Picture place", { "object-position": asPlace(p) }, { merge: merge && `object-${merge}` })} />}
      {imgs.length === 1 && thumb && !desk.ed().state && (
        <Row label="Crop">
          <Opener label="Crop" text={box ? "Cropped" : "Whole"} quiet={!box}>
            {() => <CropCard shown={shown} src={thumb} fit={fit.css} place={place ?? { x: 50, y: 50 }} />}
          </Opener>
        </Row>
      )}
      {thumb && (
        <Row label="Adjust">
          <Opener label="Adjust" text={toned ? "Adjusted" : "As it came"} quiet={!toned}>
            {() => <Tones adjust={adjust} />}
          </Opener>
        </Row>
      )}
      {imgs.length === 1 && <AltRow id={first.id} alt={first.attrs.alt ?? ""} />}
    </>
  );
}
