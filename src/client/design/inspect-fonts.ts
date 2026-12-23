/**
 * Which fonts are really on this computer, and what one can do, read from its own file. The board fetches no fonts: a name it can't find
 * here is drawn as the next one in its list, which the panel then says.
 */
import { splitTop } from "./inspect-values.js";

/** The board carries this one with it, so it is always there (board.css). */
const CARRIED = "inter";
const CARRIED_FILE = "/fonts/inter-latin-400.ttf";
const GENERIC = /^(system-ui|-apple-system|blinkmacsystemfont|ui-(sans-serif|serif|monospace|rounded)|sans-serif|serif|monospace|cursive|fantasy|math|emoji|inherit|initial|unset)$/i;
const SAMPLE = "mmmMMMiiillWQ@#0Oagy&";

export const isGeneric = (family: string): boolean => GENERIC.test(family.trim());
/** "'Fira Code', monospace" as its names, without quotes. */
export const familiesOf = (list: string): string[] => splitTop(list, ",").map((f) => f.trim().replace(/^["']|["']$/g, "").trim()).filter(Boolean);

let pen: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
const known = new Map<string, boolean>();
/** In a page of its own: Friday's own page has fonts of its own loaded, which the board doesn't. */
function penOf(): CanvasRenderingContext2D | null {
  if (pen !== undefined) return pen;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
  document.body.append(frame);
  return (pen = frame.contentDocument?.createElement("canvas").getContext("2d", { willReadFrequently: true }) ?? null);
}
const wide = (font: string): number => {
  let w = widths.get(font);
  if (w === undefined) {
    pen!.font = `72px ${font}`;
    widths.set(font, (w = pen!.measureText(SAMPLE).width));
  }
  return w;
};
/** Whether a font is on this computer: words set in it come out another width than in what they would fall back on. */
export function isHere(family: string): boolean {
  const f = family.trim();
  const key = f.toLowerCase();
  if (isGeneric(f) || key === CARRIED) return true;
  let is = known.get(key);
  if (is === undefined) {
    if (!penOf()) return true;
    const name = `"${f.replace(/["\\]/g, "")}"`;
    // Three to fall back on, since a font can be the very one that a plain name stands for here.
    is = ["monospace", "serif", "sans-serif"].some((g) => wide(`${name}, ${g}`) !== wide(g));
    known.set(key, is);
  }
  return is;
}
/** The font a list comes out in here, and the first one named, when that one isn't here. null when all is as it says. */
export function missing(list: string): { name: string; as: string | null } | null {
  const all = familiesOf(list);
  if (!all.length || isHere(all[0]!)) return null;
  return { name: all[0]!, as: all.find((f) => isHere(f)) ?? null };
}

/** Names worth looking for: what comes with a Mac, Windows and Linux, and what designs use most. Only those that are here are offered. */
const COMMON =
  "Inter|SF Pro Display|SF Pro Text|SF Mono|New York|Helvetica Neue|Helvetica|Avenir Next|Avenir|Futura|Gill Sans|Optima|Didot|Baskerville|Hoefler Text|Palatino|American Typewriter|Menlo|Monaco|Courier New|Georgia|Times New Roman|Arial|Verdana|Trebuchet MS|Tahoma|Charter|Rockwell|Copperplate|Impact|Segoe UI|Segoe UI Variable|Calibri|Cambria|Candara|Constantia|Corbel|Consolas|Cascadia Code|Cascadia Mono|Bahnschrift|Franklin Gothic Medium|Aptos|Ubuntu|Ubuntu Mono|Cantarell|Noto Sans|Noto Serif|Noto Sans Mono|DejaVu Sans|DejaVu Serif|DejaVu Sans Mono|Liberation Sans|Liberation Serif|Liberation Mono|Adwaita Sans|Geist|Geist Mono|Roboto|Roboto Flex|Roboto Mono|Open Sans|Lato|Montserrat|Poppins|Manrope|DM Sans|DM Serif Display|DM Mono|Work Sans|IBM Plex Sans|IBM Plex Serif|IBM Plex Mono|Source Sans 3|Source Serif 4|Source Code Pro|Space Grotesk|Space Mono|Plus Jakarta Sans|Outfit|Sora|Figtree|Onest|Instrument Sans|Instrument Serif|Bricolage Grotesque|Playfair Display|Merriweather|Lora|Fraunces|EB Garamond|Cormorant Garamond|Crimson Pro|Newsreader|Literata|Raleway|Nunito|Rubik|Karla|Archivo|Public Sans|Barlow|Oswald|Bebas Neue|JetBrains Mono|Fira Code|Fira Sans|Fira Mono|Hack|Inconsolata".split("|");

interface FontFile {
  family: string;
  style: string;
  postscriptName?: string;
  blob(): Promise<Blob>;
}
type WithFonts = { queryLocalFonts?: () => Promise<FontFile[]> };
let files: FontFile[] | null = null;
let names: string[] | null = null;
/** Every family on this computer once the browser has given the list, those of COMMON that are here until then. */
export const hereNow = (): string[] => (names ??= COMMON.filter(isHere).sort((a, b) => a.localeCompare(b)));
export const canListAll = (): boolean => !files && typeof (globalThis as WithFonts).queryLocalFonts === "function";
export const hasList = (): boolean => !!files;
/** Asks the browser for all of them, which may ask the person. Only from a press. False when it doesn't give them. */
export async function listAll(): Promise<boolean> {
  try {
    const got = (await (globalThis as WithFonts).queryLocalFonts?.()) ?? [];
    if (!got.length) return false;
    files = got;
    names = [...new Set([CARRIED_NAME, ...got.map((f) => f.family)])].filter((f) => !f.startsWith(".")).sort((a, b) => a.localeCompare(b));
    for (const n of names) known.set(n.toLowerCase(), true);
    faces.clear();
    return true;
  } catch {
    return false;
  }
}
const CARRIED_NAME = "Inter";

// ── Drawn in Friday's own page ──

/** The board's Inter under a name of its own: Friday's page has none, and one on this computer may be another cut of it. */
const HERE_NAME = "Friday Design Inter";
let carried: Promise<unknown> | undefined;
/** A list of fonts for a sample in the panel, drawn as the board draws it. */
export function asDrawn(list: string): string {
  const all = familiesOf(list);
  if (!all.some((f) => f.toLowerCase() === CARRIED)) return list;
  if (typeof FontFace !== "undefined")
    carried ??= Promise.all(
      [["400", "100 500"], ["700", "600 900"]].map(([file, weight]) =>
        new FontFace(HERE_NAME, `url(/fonts/inter-latin-${file}.ttf)`, { weight: weight! }).load().then((f) => document.fonts.add(f)),
      ),
    ).catch(() => (carried = undefined));
  return all.map((f) => (f.toLowerCase() === CARRIED ? `"${HERE_NAME}"` : isGeneric(f) ? f : `"${f}"`)).join(", ");
}

/** How wide a letter is in a font, in its own size. */
export function advance(family: string, weight: number, letter: string): number {
  const p = penOf();
  if (!p) return 0.4;
  p.font = `${weight} 100px ${!family || isGeneric(family) ? family || "sans-serif" : `"${family.replace(/["\\]/g, "")}"`}`;
  return p.measureText(letter).width / 100;
}

// ── The weights it really has ──

export interface Face {
  weight: number;
  italic: boolean;
  /** As the font calls it: "Demi Bold Italic". */
  label: string;
  /** What is drawn here in its place, where the board hasn't got it. */
  as?: string;
}
const WEIGHT_NAMES: Record<number, string> = { 100: "Thin", 200: "Extra light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };
const SAID_WEIGHT: readonly [RegExp, number][] = [
  [/^(thin|hairline|w1)$/, 100],
  [/^((extra|ultra)(light|thin)|w2)$/, 200],
  [/^(light|w3)$/, 300],
  [/^(|regular|book|roman|normal|plain|w4)$/, 400],
  [/^(medium|w5)$/, 500],
  [/^((semi|demi)(bold)?|w6)$/, 600],
  [/^(bold|w7)$/, 700],
  [/^((extra|ultra)bold|heavy|w8)$/, 800],
  [/^(black|ultra|(extra|ultra)black|w9)$/, 900],
];
/** "SemiBold Italic" as a weight and a slant; null for a cut that is more than that (Condensed, Display). */
export function readFace(style: string): Face | null {
  const l = style.toLowerCase();
  const italic = /italic|oblique/.test(l);
  const bare = l.replace(/italic|oblique/g, "").replace(/[\s_-]+/g, "");
  const weight = SAID_WEIGHT.find(([re]) => re.test(bare))?.[1];
  return weight === undefined ? null : { weight, italic, label: style.trim().replace(/([a-z])([A-Z])/g, "$1 $2") || "Regular" };
}
/** Uprights by weight, then the italics. One of each: a family can list the same cut twice. */
export function sortFaces(list: readonly Face[]): Face[] {
  const by = new Map(list.map((f) => [`${f.weight}${f.italic}`, f] as const));
  return [...by.values()].sort((a, b) => Number(a.italic) - Number(b.italic) || a.weight - b.weight);
}
/** Weights that come out the same stand for one cut: the one most likely to be it. */
export function cutsOf(drawn: readonly string[]): number[] {
  const groups: number[][] = [];
  drawn.forEach((d, i) => (i && d === drawn[i - 1] ? groups.at(-1)!.push((i + 1) * 100) : groups.push([(i + 1) * 100])));
  return groups.map((g) => [400, 700, 300, 600, 500, 800, 900, 200, 100].find((w) => g.includes(w))!);
}
const withItalics = (weights: readonly number[]): Face[] =>
  [false, true].flatMap((italic) => weights.map((weight) => ({ weight, italic, label: italic ? (weight === 400 ? "Italic" : `${WEIGHT_NAMES[weight]} italic`) : WEIGHT_NAMES[weight]! })));
/** Inter whole, as a project has it; the board carries two cuts of it, and says so of the others. */
const INTER: Face[] = withItalics([100, 200, 300, 400, 500, 600, 700, 800, 900]).map((f) => (f.weight === 400 || f.weight === 700 ? f : { ...f, as: `Shown here as ${f.weight < 550 ? "Regular" : "Bold"}` }));
const faces = new Map<string, Face[]>();
/** The weights a font has: by the names of its files once the browser has given them, else by which ones come out different. */
export function facesOf(family: string): Face[] {
  const key = family.toLowerCase();
  if (key === CARRIED) return INTER;
  const kept = faces.get(key);
  if (kept) return kept;
  const own = sortFaces((files ?? []).flatMap((f) => (f.family.toLowerCase() === key ? (readFace(f.style) ?? []) : [])));
  let out = own;
  if (!own.length) {
    const p = penOf();
    if (!p) return withItalics([400, 700]);
    const name = isGeneric(family) ? family : `"${family.replace(/["\\]/g, "")}"`;
    const drawn = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((w) => {
      p.clearRect(0, 0, 220, 56);
      p.font = `${w}00 40px ${name}`;
      p.fillText("Rag05&", 2, 42);
      let hash = 0;
      const px = p.getImageData(0, 0, 220, 56).data;
      for (let i = 3; i < px.length; i += 4) hash = (Math.imul(hash, 31) + px[i]!) | 0;
      return String(hash);
    });
    out = withItalics(cutsOf(drawn));
  }
  faces.set(key, out);
  return out;
}

// ── What a font can do, from its own file ──

export interface FontFeature {
  tag: string;
  label: string;
  /** On unless it is turned off. */
  usual: boolean;
}
export interface FontAxis {
  tag: string;
  label: string;
  min: number;
  max: number;
  usual: number;
}
/** A look the font's maker named: "Condensed Bold", by where it stands on each axis. */
export interface FontStyle {
  label: string;
  at: Record<string, number>;
}
export interface FontParts {
  features: FontFeature[];
  axes: FontAxis[];
  named: FontStyle[];
  /** It says how some letters stand closer. */
  kerning: boolean;
}
const FEATURES: Record<string, string> = {
  liga: "Ligatures", dlig: "Discretionary ligatures", hlig: "Historical ligatures", clig: "Contextual ligatures", calt: "Contextual alternates", swsh: "Swashes", cswh: "Contextual swashes", salt: "Stylistic alternates", titl: "Titling capitals", smcp: "Small capitals", c2sc: "Capitals to small", pcap: "Petite capitals", c2pc: "Capitals to petite", case: "Case-sensitive forms", cpsp: "Capital spacing",
  onum: "Old style figures", lnum: "Lining figures", tnum: "Tabular figures", pnum: "Proportional figures", zero: "Slashed zero", frac: "Fractions", afrc: "Stacked fractions", ordn: "Ordinals", sups: "Superscript", subs: "Subscript", sinf: "Scientific inferiors", hist: "Historical forms", unic: "Unicase", ornm: "Ornaments", nalt: "Letters in circles", mgrk: "Mathematical Greek", rand: "Random shapes",
  jp78: "JIS 1978 forms", jp83: "JIS 1983 forms", jp90: "JIS 1990 forms", jp04: "JIS 2004 forms", trad: "Traditional forms", smpl: "Simplified forms", expt: "Expert forms", nlck: "NLC kanji forms", ruby: "Ruby forms", hkna: "Horizontal kana", vkna: "Vertical kana", pkna: "Proportional kana",
  fwid: "Full widths", hwid: "Half widths", twid: "Third widths", qwid: "Quarter widths", pwid: "Proportional widths", palt: "Proportional alternates", halt: "Alternate half widths", dtls: "Dotless forms", ssty: "Script style",
};
/** What a script needs to be written at all, or what works by itself: nobody turns these on by hand. */
const BY_ITSELF = /^(aalt|ccmp|locl|mark|mkmk|kern|rlig|rclt|rvrn|init|medi|med2|fina|fin2|fin3|isol|abv[fms]|blw[fms]|pre[fs]|pst[fs]|rkrf|rphf|half|haln|nukt|akhn|cjct|cfar|[lvt]jmo|numr|dnom|size|curs|dist|opbd|lfbd|rtbd|falt|jalt|vert|vrt2|vrtr|vkrn|valt|vhal|vpal|ltra|ltrm|rtla|rtlm|stch|flac|chws|vchw|jstf)$/;
const USUAL = new Set(["liga", "clig", "calt"]);
const AXES: Record<string, string> = { wght: "Weight", wdth: "Width", slnt: "Slant", ital: "Italic", opsz: "Optical size", GRAD: "Grade", SOFT: "Softness", WONK: "Wonk", CASL: "Casual", MONO: "Mono", CRSV: "Cursive" };
type Read = (from: number, length: number) => Promise<DataView>;

/** Reads what a font's letters can turn into (GSUB) and how they stand (GPOS), its axes and named looks (fvar), and the names it gives them. Takes only the parts it needs. */
export async function partsOf(read: Read, size: number): Promise<FontParts> {
  const tag = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  let head = await read(0, 16);
  let base = 0;
  // Several in one file: the first of them.
  if (tag(head, 0) === "ttcf") head = await read((base = head.getUint32(12)), 12);
  const count = head.getUint16(4);
  if (count > 200) throw new Error("not a font");
  const dir = await read(base + 12, count * 16);
  const tables = new Map<string, { at: number; length: number }>();
  for (let i = 0; i < count; i++) tables.set(tag(dir, i * 16), { at: dir.getUint32(i * 16 + 8), length: dir.getUint32(i * 16 + 12) });
  const table = async (name: string, most = 4_000_000): Promise<DataView | null> => {
    const t = tables.get(name);
    return t && t.at + t.length <= size && t.length ? read(t.at, Math.min(t.length, most)) : null;
  };
  const said = await table("name").then((v) => (v ? namesIn(v) : () => ""));
  const out: FontParts = { features: [], axes: [], named: [], kerning: tables.has("kern") };
  const seen = new Map<string, string>();
  for (const from of ["GSUB", "GPOS"]) {
    const sub = await table(from);
    if (!sub) continue;
    const list = sub.getUint16(6);
    for (let i = 0, n = sub.getUint16(list); i < n; i++) {
      const name = tag(sub, list + 2 + i * 6);
      if (name === "kern") out.kerning = true;
      if (seen.has(name) || BY_ITSELF.test(name)) continue;
      // One of the font's own making has only its tag for a name.
      let label = FEATURES[name] ?? name.trim();
      const [, kind, no] = /^(ss|cv)(\d\d)$/.exec(name) ?? [];
      if (kind) {
        const at = list + sub.getUint16(list + 2 + i * 6 + 4);
        const params = sub.getUint16(at);
        const own = params && at + params + 4 <= sub.byteLength ? said(sub.getUint16(at + params + 2)) : "";
        label = own || `${kind === "ss" ? "Stylistic set" : "Character variant"} ${Number(no)}`;
      }
      if (label) seen.set(name, label);
    }
  }
  out.features = [...seen].map(([tag, label]) => ({ tag, label: label.slice(0, 40), usual: USUAL.has(tag) })).sort((a, b) => order(a.tag) - order(b.tag) || a.tag.localeCompare(b.tag));
  const axes = await table("fvar", 100_000);
  if (axes) {
    const [at, n, each] = [axes.getUint16(4), axes.getUint16(8), axes.getUint16(10)];
    const tags: string[] = [];
    for (let i = 0; i < Math.min(n, 64); i++) {
      const a = at + i * each;
      const name = tag(axes, a);
      tags.push(name);
      const [min, usual, max] = [4, 8, 12].map((o) => Math.round((axes.getInt32(a + o) / 65536) * 100) / 100) as [number, number, number];
      // One marked hidden is not for people.
      if (max > min && !(axes.getUint16(a + 16) & 1)) out.axes.push({ tag: name, label: (AXES[name] ?? (said(axes.getUint16(a + 18)) || name)).slice(0, 40), min, max, usual });
    }
    const [looks, step] = [axes.getUint16(12), axes.getUint16(14)];
    for (let i = 0; i < Math.min(looks, 200); i++) {
      const a = at + n * each + i * step;
      if (a + 4 + tags.length * 4 > axes.byteLength) break;
      const label = said(axes.getUint16(a)).slice(0, 40);
      const where = Object.fromEntries(tags.flatMap((t, j) => (out.axes.some((x) => x.tag === t) ? [[t, Math.round((axes.getInt32(a + 4 + j * 4) / 65536) * 100) / 100]] : [])));
      // Two that differ only along an axis nobody is shown are one.
      if (label && !out.named.some((x) => JSON.stringify(x.at) === JSON.stringify(where))) out.named.push({ label, at: where });
    }
  }
  return out;
}
const ORDER = Object.keys(FEATURES);
const order = (tag: string) => ((i) => (i < 0 ? (tag.startsWith("ss") ? 100 : 101) : i))(ORDER.indexOf(tag));
/** The font's own names by number, in English where it has that. */
function namesIn(v: DataView): (id: number) => string {
  const at = v.getUint16(4);
  return (id) => {
    let found = "";
    for (let i = 0, n = v.getUint16(2); i < n; i++) {
      const r = 6 + i * 12;
      const [platform, , language, name, length, from] = [0, 2, 4, 6, 8, 10].map((o) => v.getUint16(r + o)) as [number, number, number, number, number, number];
      if (name !== id || at + from + length > v.byteLength) continue;
      let s = "";
      if (platform === 1) {
        // An old Mac font has only these, a byte a letter.
        for (let j = 0; j < length; j++) s += String.fromCharCode(v.getUint8(at + from + j));
        if (!found && language === 0 && /^[ -~]+$/.test(s)) found = s;
        continue;
      }
      if (platform !== 3 && platform !== 0) continue;
      for (let j = 0; j + 1 < length; j += 2) s += String.fromCharCode(v.getUint16(at + from + j));
      if (language === 0x409 || !found) found = s.replace(/[\u0000-\u001f]/g, "").trim();
    }
    return found;
  };
}

const parts = new Map<string, Promise<FontParts | null>>();
/** null when its file can't be had: the browser hasn't given the list, or it isn't here. */
export function partsFor(family: string): Promise<FontParts | null> {
  const key = family.toLowerCase();
  const kept = parts.get(key);
  if (kept) return kept;
  const file = files?.find((f) => f.family.toLowerCase() === key && /^(regular|book|roman|normal)$/i.test(f.style)) ?? files?.find((f) => f.family.toLowerCase() === key);
  if (!file && key !== CARRIED) return Promise.resolve(null);
  const got = (key === CARRIED ? fetch(CARRIED_FILE).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("no file")))) : file!.blob())
    .then((blob) => partsOf(async (from, length) => new DataView(await blob.slice(from, from + length).arrayBuffer()), blob.size))
    .catch(() => null);
  parts.set(key, got);
  return got;
}

// ── As a style says them ──

/** `"ss01" 1, "liga" 0` as numbers by their tags. */
export function readTags(v: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of v.matchAll(/["']([ -~]{4})["']\s*(on|off|[+-]?[\d.]+)?/g)) out.set(m[1]!, m[2] === "off" ? 0 : m[2] === undefined || m[2] === "on" ? 1 : Number(m[2]));
  return out;
}
/** null when nothing is left to say. */
export const writeTags = (tags: ReadonlyMap<string, number>): string | null => [...tags].map(([k, n]) => `"${k}" ${n}`).join(", ") || null;
