/** Draws a picture with a look on it (design-pictures.ts), in this page: small and often while a slider is dragged, then once to be kept. */
import { hasTone, tonePixels, type PictureLook } from "../../design-pictures.js";

/** As big as Friday keeps one (use-design.ts), and what a drawing with no size of its own is drawn at. */
const MOST = 1600;
const open = new Map<string, Promise<HTMLImageElement>>();
/** The last few pictures, read once: a drag asks for the same one sixty times a second. */
function opened(url: string): Promise<HTMLImageElement> {
  const key = `${url.length}:${url.slice(0, 200)}:${url.slice(-80)}`;
  const had = open.get(key);
  if (had) return had;
  const img = new Image();
  img.src = url;
  const made = img.decode().then(() => img);
  open.set(key, made);
  made.catch(() => open.delete(key));
  if (open.size > 4) open.delete(open.keys().next().value!);
  return made;
}
export async function drawLook(url: string, l: PictureLook): Promise<HTMLCanvasElement> {
  const img = await opened(url);
  const [w0, h0] = [img.naturalWidth || 800, img.naturalHeight || 600];
  const by = Math.min(1, MOST / Math.max(w0, h0));
  const [w, h] = [Math.max(1, Math.round(w0 * by)), Math.max(1, Math.round(h0 * by))];
  const c = document.createElement("canvas");
  const across = l.turn % 2 === 1;
  c.width = across ? h : w;
  c.height = across ? w : h;
  const g = c.getContext("2d", { willReadFrequently: hasTone(l) });
  if (!g) throw new Error("That picture couldn't be drawn.");
  g.imageSmoothingQuality = "high";
  g.globalAlpha = l.shown / 100;
  g.translate(c.width / 2, c.height / 2);
  g.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  g.rotate((l.turn * Math.PI) / 2);
  g.drawImage(img, -w / 2, -h / 2, w, h);
  if (hasTone(l)) {
    const data = g.getImageData(0, 0, c.width, c.height);
    tonePixels(data.data, l);
    g.putImageData(data, 0, 0);
  }
  return c;
}
const blob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));
/** To be kept. A browser that can't write WebP answers with a PNG, which is big: a JPEG then, where nothing shows through. */
export async function keptLook(url: string, l: PictureLook): Promise<Blob> {
  const c = await drawLook(url, l);
  const webp = await blob(c, "image/webp", 0.9);
  if (webp?.type === "image/webp") return webp;
  const solid = /^data:image\/jpe?g/i.test(url) && l.shown === 100;
  const out = solid ? await blob(c, "image/jpeg", 0.9) : webp;
  if (!out) throw new Error("That picture couldn't be drawn.");
  return out;
}
/** For the board while a slider is dragged: as big as the real one, so nothing is laid out differently. */
export async function shownLook(url: string, l: PictureLook): Promise<string> {
  const c = await drawLook(url, l);
  return /^data:image\/jpe?g/i.test(url) && l.shown === 100 ? c.toDataURL("image/jpeg", 0.75) : c.toDataURL("image/webp", 0.75);
}
