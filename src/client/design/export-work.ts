/** Exporting and copying: the board draws each picture, export-files.ts names and binds them, save-file.ts puts them where the person says. */
import { codeOf, type CodeKind } from "../../design-code.js";
import { framesOf, layerName, type DesignDoc, type DesignExport, type DesignFrame, type DNode } from "../../design-model.js";
import { saveBlob, saveInFolder } from "../save-file.js";
import { fileBase, fileNames, LABEL, mostTimes, pdfOf, type PdfPage, STANDARD, timesOf, zipOf } from "./export-files.js";
import type { DesignEditor, ShotType } from "./types.js";
import { whyNot } from "./use-design.js";

/** One thing that can be saved: a frame, or an element in it. */
export interface Item {
  frame: DesignFrame;
  /** The frame's root for a frame. */
  node: DNode;
  whole: boolean;
  name: string;
}
const wholeOf = (f: DesignFrame): Item => ({ frame: f, node: f.root, whole: true, name: f.name });
const inside = (f: DesignFrame, keep: (n: DNode) => boolean): Item[] => {
  const out: Item[] = [];
  const visit = (n: DNode) => {
    if (n !== f.root && n.tag !== "#text" && keep(n)) out.push({ frame: f, node: n, whole: false, name: layerName(n) });
    n.children.forEach(visit);
  };
  visit(f.root);
  return out;
};
/** What is selected, in the order it is in. Words on their own stand for the element they are in, as in the inspector. */
export function selectedItems({ doc, sel }: Pick<DesignEditor, "doc" | "sel">): Item[] {
  const frames = framesOf(sel);
  if (frames.length) return doc.frames.filter((f) => frames.includes(f.id)).map(wholeOf);
  const want = new Set(sel.nodes);
  if (!want.size) return [];
  return doc.frames.flatMap((f) => [...(want.has(f.root.id) || f.root.children.some((c) => c.tag === "#text" && want.has(c.id)) ? [wholeOf(f)] : []), ...inside(f, (n) => want.has(n.id) || n.children.some((c) => c.tag === "#text" && want.has(c.id)))]);
}
/** All that Export can offer: every frame, and each element that has settings of its own. */
export const everyItem = (doc: DesignDoc): Item[] => doc.frames.flatMap((f) => [wholeOf(f), ...inside(f, (n) => !!n.exports?.length)]);
export const canSvg = (i: Item) => i.node.tag === "svg" && !i.whole;

/** From a data URL without fetch, which a page's own rules may refuse. */
function blobOf(url: string): Blob {
  const comma = url.indexOf(",");
  const head = url.slice(5, comma);
  const type = head.split(";")[0]!;
  if (!head.endsWith("base64")) return new Blob([decodeURIComponent(url.slice(comma + 1))], { type });
  return new Blob([Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0))], { type });
}
const board = (ed: DesignEditor) => {
  if (!ed.board) throw new Error("The board isn't ready yet. Try again in a moment.");
  return ed.board;
};
const nodeOf = (i: Item) => (i.whole ? undefined : i.node.id);
async function sizeOf(ed: DesignEditor, i: Item): Promise<{ x: number; y: number; w: number; h: number }> {
  const [m] = await board(ed).measure([i.node.id]);
  const w = i.whole ? (i.frame.w ?? m?.w ?? 0) : (m?.w ?? 0);
  const h = i.whole ? (i.frame.h ?? m?.h ?? 0) : (m?.h ?? 0);
  if (!m || !w || !h) throw new Error("There is nothing to draw yet.");
  return { x: m.x, y: m.y, w, h };
}
export const boxOf = sizeOf;

/** A page: the picture at twice its size, on white, packed without loss unless that comes out very big. */
async function pageOf(ed: DesignEditor, i: Item): Promise<PdfPage> {
  const { w, h } = await sizeOf(ed, i);
  const img = await createImageBitmap(blobOf(await board(ed).shot(i.frame.id, nodeOf(i), { scale: 2, type: "png" })));
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: img.width, height: img.height });
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, img.width, img.height);
  g.drawImage(img, 0, 0);
  const { width, height } = img;
  img.close();
  // A strip at a time: the whole of a very large frame is hundreds of megabytes, twice over.
  const pack = new CompressionStream("deflate");
  const all = new Response(pack.readable).arrayBuffer();
  const into = pack.writable.getWriter();
  for (let y = 0; y < height; y += 256) {
    const { data } = g.getImageData(0, y, width, Math.min(256, height - y));
    const rgb = new Uint8Array((data.length / 4) * 3);
    for (let a = 0, b = 0; a < data.length; a += 4) (rgb[b++] = data[a]!), (rgb[b++] = data[a + 1]!), (rgb[b++] = data[a + 2]!);
    await into.write(rgb);
  }
  await into.close();
  const packed = new Uint8Array(await all);
  if (packed.length < 3_000_000) return { w, h, image: { width, height, as: "flate", bytes: packed } };
  const jpeg = new Uint8Array(await blobOf(canvas.toDataURL("image/jpeg", 0.94)).arrayBuffer());
  return { w, h, image: jpeg.length < packed.length ? { width, height, as: "jpeg", bytes: jpeg } : { width, height, as: "flate", bytes: packed } };
}

export interface Made {
  files: { name: string; blob: Blob }[];
  /** Said after: what couldn't be made, or came out smaller than asked. */
  bad: string[];
  less: string[];
}
const pdfBlob = (title: string, pages: PdfPage[]) => new Blob([pdfOf(title, pages)], { type: "application/pdf" });
/** Each with each of its settings, or the one given for all; one that can't be made holds none of the others up. */
export async function make(ed: DesignEditor, items: readonly Item[], as?: DesignExport): Promise<Made> {
  const jobs = items.flatMap((i) => (as ? [as] : i.node.exports?.length ? i.node.exports : [STANDARD]).map((x) => ({ i, x, name: i.name })));
  const names = fileNames(jobs);
  const out: Made = { files: [], bad: [], less: [] };
  for (const [n, { i, x }] of jobs.entries()) {
    try {
      let blob: Blob;
      if (x.type === "pdf") blob = pdfBlob(i.name, [await pageOf(ed, i)]);
      else {
        const { w, h } = x.type === "svg" ? { w: 1, h: 1 } : await sizeOf(ed, i);
        const asked = x.type === "svg" ? 1 : timesOf(x, w);
        blob = blobOf(await board(ed).shot(i.frame.id, nodeOf(i), { scale: Math.max(0.1, asked), type: x.type as ShotType }));
        const most = mostTimes(w, h);
        if (x.type !== "svg" && asked > most * 1.01) out.less.push(`${names[n]} is ${Math.floor(most * 10) / 10}x, the largest it can be.`);
      }
      out.files.push({ name: names[n]!, blob });
    } catch (e) {
      out.bad.push(`${names[n]}: ${whyNot(e)}`);
    }
  }
  return out;
}
/** One PDF, a page for each. */
export async function makeBook(ed: DesignEditor, items: readonly Item[]): Promise<Made> {
  const out: Made = { files: [], bad: [], less: [] };
  const pages: PdfPage[] = [];
  for (const i of items) {
    try {
      pages.push(await pageOf(ed, i));
    } catch (e) {
      out.bad.push(`${i.name}: ${whyNot(e)}`);
    }
  }
  const title = items.length === 1 ? items[0]!.name : ed.doc.name;
  if (pages.length) out.files.push({ name: `${fileBase(title)}.pdf`, blob: pdfBlob(title, pages) });
  return out;
}

const count = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
/** Puts them where the person says, and says where that was. True when they are somewhere. */
export async function save(ed: DesignEditor, made: Made): Promise<boolean> {
  const { files } = made;
  const more = [...made.less, ...made.bad].slice(0, 3).join(" ");
  const said = (text: string, tone: "ok" | "bad" = "ok") => ed.say([text, more].filter(Boolean).join(" "), { tone: made.bad.length ? "bad" : tone });
  if (!files.length) return ed.say(more || "There is nothing to export.", { tone: "bad" }), false;
  // The press is used up by a long drawing: one more, and it is saved without being drawn again.
  const late = () => (ed.say(files.length === 1 ? `${files[0]!.name} is ready.` : `${count(files.length)} are ready.`, { action: { label: "Save", run: () => void save(ed, made) } }), false);
  if (files.length === 1) {
    const [f] = files;
    const { result, as } = await saveBlob(f!.name, f!.blob, LABEL[f!.name.split(".").pop() as keyof typeof LABEL] ?? "File");
    if (result === "late") return late();
    if (result === "cancelled") return false;
    if (result === "failed" || result === "full") return said(`Couldn't save ${as}${result === "full" ? ": the disk is full" : ""}.`, "bad"), false;
    said(result === "saved" ? `Saved ${as}.` : `${as} went to your downloads.`);
    return true;
  }
  const put = await saveInFolder(files);
  if (put) {
    if (put.result === "late") return late();
    if (put.result === "cancelled") return false;
    const full = put.result === "full";
    if (full || put.result === "failed") return said(put.saved ? `Saved ${put.saved} of ${count(files.length)} in ${put.folder}. ${full ? "The disk is full." : "The rest couldn't be written."}` : `Couldn't save in ${put.folder || "that folder"}${full ? ": the disk is full" : ""}.`, "bad"), false;
    said(`Saved ${count(put.saved)} in ${put.folder}.`);
    return true;
  }
  const name = `${fileBase(ed.doc.name)}.zip`;
  const zip = zipOf(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.blob.arrayBuffer()) }))));
  await saveBlob(name, new Blob([zip], { type: "application/zip" }), "ZIP");
  said(`${name} went to your downloads, with ${count(files.length)} in it.`);
  return true;
}

// ── Copying ──

/** What is selected as one picture at twice its size: several as they lie beside each other. */
async function pictureOf(ed: DesignEditor, items: readonly Item[]): Promise<Blob> {
  if (items.length === 1) return blobOf(await board(ed).shot(items[0]!.frame.id, nodeOf(items[0]!), { scale: 2, type: "png" }));
  const at = await Promise.all(items.map((i) => sizeOf(ed, i)));
  const [x, y] = [Math.min(...at.map((b) => b.x)), Math.min(...at.map((b) => b.y))];
  const [w, h] = [Math.max(...at.map((b) => b.x + b.w)) - x, Math.max(...at.map((b) => b.y + b.h)) - y];
  const k = Math.min(2, mostTimes(w, h));
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: Math.round(w * k), height: Math.round(h * k) });
  const g = canvas.getContext("2d")!;
  for (const [n, i] of items.entries()) {
    const img = await createImageBitmap(blobOf(await board(ed).shot(i.frame.id, nodeOf(i), { scale: Math.max(0.1, k), type: "png" })));
    const b = at[n]!;
    g.drawImage(img, (b.x - x) * k, (b.y - y) * k, b.w * k, b.h * k);
    img.close();
  }
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("The picture couldn't be drawn."))), "image/png"));
}
export async function copyPng(ed: DesignEditor): Promise<void> {
  const items = selectedItems(ed);
  if (!items.length) return ed.say("Select something to copy first.");
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return ed.say("This browser can't copy pictures.", { tone: "bad" });
  let why: unknown;
  // Made at once and handed a promise, so the press still counts as the person's own (picture-actions.ts).
  const drawn = pictureOf(ed, items);
  drawn.catch((e: unknown) => (why = e));
  await navigator.clipboard.write([new ClipboardItem({ "image/png": drawn })]).then(
    () => ed.say("Copied as a picture", { tone: "ok" }),
    () => ed.say(why ? whyNot(why) : "It couldn't be copied: the clipboard was refused.", { tone: "bad" }),
  );
}
const CODE: Record<CodeKind, string> = { html: "HTML", react: "React", tailwind: "Tailwind" };
export async function copyCode(ed: DesignEditor, kind: CodeKind | "svg"): Promise<void> {
  try {
    const items = selectedItems(ed);
    const text = kind === "svg" ? await blobOf(await board(ed).shot(items[0]!.frame.id, nodeOf(items[0]!), { scale: 1, type: "svg" })).text() : items.map((i) => codeOf(i.node, kind, { name: i.name, doc: ed.doc, assets: ed.assets })).join("\n\n");
    await navigator.clipboard.writeText(text);
    ed.say(`Copied as ${kind === "svg" ? "SVG" : CODE[kind]}`, { tone: "ok" });
  } catch (e) {
    ed.say(e instanceof DOMException ? "It couldn't be copied: the clipboard was refused." : whyNot(e), { tone: "bad" });
  }
}
