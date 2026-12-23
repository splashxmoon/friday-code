/**
 * What an element becomes when it is saved: how big, under which name, as which files. The two that hold several pictures, a PDF and a
 * ZIP, are written here by hand. A PDF's pages are pictures of the frames: they look exactly as the board does, and their words can't
 * be picked out.
 */
import type { DesignExport, ExportType } from "../../design-model.js";

// ── How big ──

export const SCALES = [0.5, 1, 1.5, 2, 3, 4] as const;
export const STANDARD: DesignExport = { type: "png", scale: 2 };
type Size = Pick<DesignExport, "scale" | "width">;
export const sizeText = (s: Size): string => (s.width ? `${s.width}w` : `${s.scale}x`);
/** "2x", "2", "800w", "800 px": a small number is how many times, a large one how wide. */
export function readSize(typed: string): Size | null {
  const m = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(x|×|w|px|wide)?\s*$/i.exec(typed);
  if (!m) return null;
  const n = Number(m[1]!.replace(",", "."));
  const unit = m[2]?.toLowerCase();
  if (unit === "x" || unit === "×" || (!unit && n <= 8)) return n >= 0.25 && n <= 8 ? { scale: Math.round(n * 100) / 100 } : null;
  return n >= 16 && n <= 8000 ? { scale: 1, width: Math.round(n) } : null;
}
export const withSize = (x: DesignExport, s: Size): DesignExport => ({ type: x.type, scale: s.scale, ...(s.width ? { width: s.width } : {}), ...(x.name ? { name: x.name } : {}), ...(x.end ? { end: x.end } : {}) });
/** The board makes no picture larger than this (board-script.ts shot). */
export const mostTimes = (w: number, h: number): number => Math.min(8000 / w, 8000 / h, Math.sqrt(60_000_000 / (w * h)));
export const timesOf = (s: Size, w: number): number => (s.width ? s.width / w : s.scale);

/** Sets of sizes asked for together, each file named as it is there. */
export const SETS: readonly { label: string; says: string; list: readonly DesignExport[] }[] = [
  { label: "1x, 2x and 3x", says: "PNG", list: [{ type: "png", scale: 1 }, { type: "png", scale: 2 }, { type: "png", scale: 3 }] },
  { label: "iOS", says: "@2x and @3x", list: [{ type: "png", scale: 2, end: "@2x" }, { type: "png", scale: 3, end: "@3x" }] },
  { label: "Android", says: "mdpi to xxxhdpi", list: ([["mdpi", 1], ["hdpi", 1.5], ["xhdpi", 2], ["xxhdpi", 3], ["xxxhdpi", 4]] as const).map(([n, scale]) => ({ type: "png", scale, end: `-${n}` })) },
];

// ── What it is called ──

export const LABEL: Record<ExportType, string> = { png: "PNG", jpg: "JPG", webp: "WebP", avif: "AVIF", svg: "SVG", pdf: "PDF" };
/** A layer's name as a file's, on any system: no path, nothing Windows keeps for itself, no dot at the end. */
export function fileBase(name: string): string {
  const plain = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100).replace(/^\.+|[. ]+$/g, "");
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(plain) ? `${plain} file` : plain || "Design";
}
/** Every file's own name. Two of the same say their size, then a number; case is no difference, as on a Mac and Windows. */
export function fileNames(of: readonly { name: string; x: DesignExport }[]): string[] {
  const full = (o: { name: string; x: DesignExport }, more = "") => `${fileBase(o.x.name ?? o.name)}${o.x.end ?? ""}${more}.${o.x.type}`;
  const count = new Map<string, number>();
  for (const o of of) ((k) => count.set(k, (count.get(k) ?? 0) + 1))(full(o).toLowerCase());
  const used = new Set<string>();
  return of.map((o) => {
    const plain = o.x.type === "svg" || o.x.type === "pdf";
    const more = !plain && count.get(full(o).toLowerCase())! > 1 && !(o.x.scale === 1 && !o.x.width) ? (o.x.width ? `-${o.x.width}w` : `@${o.x.scale}x`) : "";
    let name = full(o, more);
    for (let i = 2; used.has(name.toLowerCase()); i++) name = full(o, `${more} ${i}`);
    used.add(name.toLowerCase());
    return name;
  });
}

// ── A ZIP, for a browser with no picking a folder ──

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** Stored, not packed: what is in it is packed already. */
export function zipOf(files: readonly { name: string; bytes: Uint8Array }[], at = new Date()): Uint8Array<ArrayBuffer> {
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const day = (Math.max(0, at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let offset = 0;
  const head = (n: number, fill: (v: DataView) => void) => ((v) => (fill(v), new Uint8Array(v.buffer)))(new DataView(new ArrayBuffer(n)));
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const crc = crc32(f.bytes);
    // The same thirteen fields in both places, from the version it takes to open on. 0x800: the name is UTF-8.
    const common = (v: DataView, o: number) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 0x800, true);
      v.setUint16(o + 6, time, true);
      v.setUint16(o + 8, day, true);
      v.setUint32(o + 10, crc, true);
      v.setUint32(o + 14, f.bytes.length, true);
      v.setUint32(o + 18, f.bytes.length, true);
      v.setUint16(o + 22, name.length, true);
    };
    parts.push(head(30, (v) => (v.setUint32(0, 0x04034b50, true), common(v, 4))), name, f.bytes);
    index.push(head(46, (v) => (v.setUint32(0, 0x02014b50, true), v.setUint16(4, 20, true), common(v, 6), v.setUint32(42, offset, true))), name);
    offset += 30 + name.length + f.bytes.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0);
  return join([...parts, ...index, head(22, (v) => (v.setUint32(0, 0x06054b50, true), v.setUint16(8, files.length, true), v.setUint16(10, files.length, true), v.setUint32(12, size, true), v.setUint32(16, offset, true)))]);
}
function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) out.set(p, at), (at += p.length);
  return out;
}

// ── A PDF ──

export interface PdfPage {
  /** In CSS pixels, 96 to an inch: the page comes out the size it is on the board. */
  w: number;
  h: number;
  /** The picture on it. `flate`: packed RGB, three bytes a pixel; `jpeg`: the file as it is. */
  image: { width: number; height: number; as: "flate" | "jpeg"; bytes: Uint8Array };
}
/** No side of a page may be longer, in points. */
const LONGEST = 14_400;
export function pdfOf(title: string, pages: readonly PdfPage[]): Uint8Array<ArrayBuffer> {
  const text = (s: string) => new TextEncoder().encode(s);
  const parts: Uint8Array[] = [text("%PDF-1.4\n%"), Uint8Array.of(0xe2, 0xe3, 0xcf, 0xd3, 10)];
  const at: number[] = [];
  let length = parts.reduce((n, p) => n + p.length, 0);
  const add = (...p: Uint8Array[]) => p.forEach((x) => (parts.push(x), (length += x.length)));
  const object = (body: string, stream?: Uint8Array) => {
    at.push(length);
    add(text(`${at.length} 0 obj\n${body}`));
    if (stream) add(text("\nstream\n"), stream, text("\nendstream"));
    add(text("\nendobj\n"));
  };
  const short = (n: number) => String(Math.round(n * 1000) / 1000);
  // UTF-16 with its mark, in hex: any name, and nothing in it that could end the string.
  const name = `<FEFF${[...Array(title.length).keys()].map((i) => title.charCodeAt(i).toString(16).padStart(4, "0")).join("")}>`;
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}] >>`);
  object(`<< /Title ${name} /Producer (Friday) >>`);
  pages.forEach((p, i) => {
    const k = Math.min(0.75, LONGEST / p.w, LONGEST / p.h);
    const [w, h] = [short(p.w * k), short(p.h * k)];
    const draw = text(`q ${w} 0 0 ${h} 0 0 cm /P Do Q`);
    const { image } = p;
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /P ${6 + i * 3} 0 R >> >> /Contents ${5 + i * 3} 0 R >>`);
    object(`<< /Length ${draw.length} >>`, draw);
    object(`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${image.as === "flate" ? "FlateDecode" : "DCTDecode"} /Length ${image.bytes.length} >>`, image.bytes);
  });
  const start = length;
  add(text(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${at.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`));
  return join(parts);
}
