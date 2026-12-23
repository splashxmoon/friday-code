import { execFile } from "node:child_process";
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { cleanTokens, type DesignToken, type TokenKind } from "../design-model.js";

/**
 * What a project already has to design with (designs.ts, the Design page): its own CSS variables, a Tailwind config's colours,
 * token files, and the components it exports. Read with no model and nothing installed, on the computer the project is on, so
 * only names, values and paths leave it.
 *
 * Bounded three ways (files, bytes, and three seconds in all): a scan that runs out answers with what it has. Light values are
 * the ones kept, since a name can stand for one value on the board: a dark theme's block is left out whole.
 */

export interface ScanComponent {
  name: string;
  /** From the project's folder, with forward slashes. */
  file: string;
  /** The folder it is in, for grouping: "ui", "cards". */
  group: string;
}
export interface DesignScan {
  tokens: DesignToken[];
  components: ScanComponent[];
  /** "Next.js", "Vue"; "" when package.json names none Friday knows. */
  framework: string;
  tailwind: boolean;
}

const SCAN_MS = 3000;
const MAX_LISTED = 40_000;
const MAX_CSS = 160;
const MAX_CODE = 2500;
const MAX_FILE = 600_000;
/** A whole app's styles in one file is common enough, and its theme sits at the top. */
const MAX_STYLE = 3_000_000;
const MAX_TOTAL = 30_000_000;
const MAX_TOKENS = 400;
const MAX_COMPONENTS = 1000;

const SKIP = new Set(["node_modules", ".git", "dist", "build", "out", ".next", ".nuxt", ".output", ".svelte-kit", ".venv", "venv", "__pycache__", "target", ".turbo", ".cache", "coverage", "vendor", ".friday", ".vercel", "storybook-static", "bower_components", "Pods", "DerivedData", "test-results", "playwright-report"]);
const STYLE = /\.(css|scss|pcss|postcss)$/i;
const CODE = /\.(tsx|jsx|vue|svelte|js)$/i;
const TAILWIND = /(^|\/)tailwind\.config\.(js|cjs|mjs|ts|cts|mts)$/i;
const TOKENS = /(^|\/)(?:[\w.-]*\.)?(?:design[-_.]?)?tokens?\.json$|(^|\/)(?:design-)?tokens\/(?:[^/]+\/){0,3}[^/]+\.json$/i;
const TESTS = /\.(test|spec|stories|story|cy|e2e|bench|fixture|mock)\.\w+$|(^|\/)(__tests__|__mocks__|__fixtures__|__generated__|tests?|e2e|cypress|playwright|stories|\.storybook|fixtures|mocks)\//i;

const slash = (p: string) => p.replace(/\\/g, "/");

// ── Finding the files ──

/** Every file git knows here and doesn't ignore; outside git, every file walked, with the root .gitignore's plain names left out. */
async function listFiles(root: string, until: number): Promise<string[]> {
  const left = () => until - Date.now();
  const out = await new Promise<string>((ok) => execFile("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, maxBuffer: 32 * 1024 * 1024, timeout: Math.max(200, left() - 800), windowsHide: true }, (e, text) => ok(e ? "" : String(text))));
  if (out) {
    const files: string[] = [];
    for (const f of out.split("\0")) {
      if (!f) continue;
      const rel = slash(f);
      if (!rel.split("/").some((s) => SKIP.has(s))) files.push(rel);
      if (files.length >= MAX_LISTED) break;
    }
    return files;
  }
  const ignored = new Set(
    (await readFile(path.join(root, ".gitignore"), "utf8").catch(() => ""))
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^\/|\/$/g, ""))
      .filter((l) => l && !/[#!*?[\]/\\]/.test(l)),
  );
  const files: string[] = [];
  // Nearest the top first, so a folder too big to finish still gives what sits in plain sight.
  let level = [""];
  while (level.length && files.length < MAX_LISTED && left() > 500) {
    const next: string[] = [];
    for (let i = 0; i < level.length && files.length < MAX_LISTED && left() > 500; i += 32) {
      await Promise.all(
        level.slice(i, i + 32).map(async (dir) => {
          for (const e of await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => [])) {
            if (SKIP.has(e.name) || ignored.has(e.name)) continue;
            const rel = dir ? `${dir}/${e.name}` : e.name;
            if (e.isDirectory()) next.push(rel);
            else if (e.isFile()) files.push(rel);
          }
        }),
      );
    }
    level = next;
  }
  return files;
}

/** Reads files a few at a time, in their order, until the time or the bytes run out. */
async function readAll(root: string, files: string[], budget: { bytes: number }, until: number, max = MAX_FILE): Promise<{ file: string; text: string }[]> {
  const out: { file: string; text: string }[] = [];
  for (let i = 0; i < files.length && Date.now() < until && budget.bytes > 0; i += 48) {
    const got = await Promise.all(
      files.slice(i, i + 48).map(async (file) => {
        const full = path.join(root, file);
        // Never through a link, which can lead out of the folder.
        const s = await lstat(full).catch(() => null);
        if (!s?.isFile() || !s.size || s.size > max) return null;
        // A byte-order mark, as Windows editors leave one, is not part of the first selector.
        const text = (await readFile(full, "utf8").catch(() => "")).replace(/^\uFEFF/, "");
        return text ? { file, text } : null;
      }),
    );
    for (const g of got) {
      if (!g) continue;
      budget.bytes -= g.text.length;
      out.push(g);
    }
  }
  return out;
}

const depthOf = (f: string) => f.split("/").length;
/** The stylesheets most likely to hold the theme first: by their name, then by how near the top they are. */
function byTheme(a: string, b: string): number {
  const rank = (f: string) => {
    const name = f.slice(f.lastIndexOf("/") + 1).toLowerCase();
    if (/^_?(global|globals|theme|themes|tokens?|variables|vars|colou?rs|design-tokens|root)\b/.test(name)) return 0;
    if (/^_?(app|index|main|style|styles|base|tailwind|input)\b/.test(name)) return 1;
    return /\.module\./.test(name) ? 3 : 2;
  };
  return rank(a) - rank(b) || depthOf(a) - depthOf(b) || (a < b ? -1 : 1);
}

// ── CSS variables ──

type Theme = "light" | "root" | "weak" | null;
/** Commas outside brackets split a list of selectors; the ones in :is(…) don't. */
function splitTop(s: string, on: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
    else if (c === on && !depth) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  out.push(s.slice(from));
  return out;
}

/** ".light", ".theme-light", "[data-theme=light]"; not ".btn-light" or ".highlight". */
const LIGHT = /[.#](?:(?:theme|mode|is|scheme|color)[-_])?light(?:[-_](?:theme|mode|scheme|ui))?(?![\w-])|\[[\w-]*(?:theme|mode|scheme|appearance)[\w-]*\s*[~|^$*]?=\s*["']?light["']?\s*\]/gi;
/** What a rule's selector (or at-rule) says about the variables in it: the theme's own, light's, only sometimes so, or not ours. */
function themeOf(prelude: string): Theme | "through" {
  const p = prelude.trim();
  if (p.startsWith("@")) {
    if (/^@theme\b/i.test(p)) return "root";
    if (/^@layer\b/i.test(p)) return "through";
    if (/^@media\b/i.test(p)) return /prefers-color-scheme\s*:\s*dark/i.test(p) ? null : /prefers-color-scheme\s*:\s*light/i.test(p) ? "light" : /^@media\s+(screen|all)\s*$/i.test(p) ? "through" : "weak";
    return /^@supports\b/i.test(p) ? "weak" : null;
  }
  let best: Theme = null;
  for (const part of splitTop(p, ",")) {
    const s = part.trim().replace(/:where\(([^()]*)\)|:is\(([^()]*)\)/g, "$1$2");
    const without = s.replace(/:not\([^()]*\)/g, "");
    if (/dark|night|dim\b|contrast/i.test(without)) continue;
    // ":root", "html", ":host", "body" and the same with a light theme's class or attribute on them, or that class alone.
    const bare = without.replace(LIGHT, "").trim();
    // ":root:not(.dark)" is light's own, over a root that is dark until told otherwise.
    const light = bare !== without.trim() || /:not\([^()]*(?:dark|night)[^()]*\)/i.test(s);
    if (!/^(:root|html|:host|body|\*|&)?(\[(?:data-)?(?:theme|mode|color-scheme|color-mode)\])?$/i.test(bare) || (!bare && !light)) continue;
    if (bare === "&" && !light) continue;
    if (light) return "light";
    best = "root";
  }
  return best;
}

interface Found {
  value: string;
  file: string;
  /** Which of two values stands: light's own over the root's, the root's over one that is only sometimes so. */
  weight: number;
  /** In an "@theme inline" block: Tailwind's name for a variable that is already here under its own. */
  inline: boolean;
}
/** One stylesheet's own variables, read as a browser reads them: strings, comments and nesting kept straight. */
function readVars(text: string, file: string, into: Map<string, Found>): void {
  const scss = /\.scss$/i.test(file);
  const sassVars = new Map<string, string>();
  const stack: { theme: Theme | "through"; inline: boolean }[] = [];
  const mine = new Set<string>();
  let buf = "";
  let depth = 0;
  const declare = () => {
    const at = buf.indexOf(":");
    const name = at > 0 ? buf.slice(0, at).trim() : "";
    if (scss && name.startsWith("$") && !stack.length) sassVars.set(name, buf.slice(at + 1).replace(/!default|!global/g, "").trim());
    if (!name.startsWith("--") || !/^--[\w-]{1,80}$/.test(name) || name.startsWith("--tw-")) return;
    let weight = 0;
    for (const s of stack) {
      if (s.theme === null) return;
      if (s.theme !== "through") weight = s.theme === "light" ? 3 : s.theme === "weak" ? 1 : Math.max(weight, 2);
      if (weight === 1) break;
    }
    if (!weight) return;
    // A weak at-rule still has to hold a rule for the root: "@media (min-width: …) { :root { … } }", not "{ .card { … } }".
    if (weight === 1 && !stack.some((s) => s.theme === "root" || s.theme === "light")) return;
    let value = buf.slice(at + 1).replace(/!important\s*$/i, "").replace(/\s+/g, " ").trim();
    if (scss) value = value.replace(/#\{\s*(\$[\w-]+)\s*\}/g, (all, v: string) => sassVars.get(v) ?? all);
    if (!value || value === "initial" || value === "unset" || value === "inherit") return;
    const was = into.get(name);
    // The same file's later rule wins, as it does in a browser; another file's only when it is surer of being the theme's.
    if (was && (weight < was.weight || (weight === was.weight && !mine.has(name)))) return;
    mine.add(name);
    into.set(name, { value, file, weight, inline: stack.some((s) => s.inline) });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 1;
      buf += " ";
    } else if (scss && c === "/" && text[i + 1] === "/" && !depth) {
      const end = text.indexOf("\n", i);
      if (end < 0) break;
      i = end;
      buf += " ";
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      buf += text.slice(i, j + 1);
      i = j;
    } else if (c === "(" || (c === "#" && text[i + 1] === "{")) {
      if (c === "#") {
        // "#{$x}": Sass's own braces are part of the value, not a rule.
        const end = text.indexOf("}", i);
        if (end < 0) break;
        buf += text.slice(i, end + 1);
        i = end;
      } else {
        depth++;
        buf += c;
      }
    } else if (c === ")") {
      depth = Math.max(0, depth - 1);
      buf += c;
    } else if (depth) buf += c;
    else if (c === "{") {
      stack.push({ theme: themeOf(buf), inline: /^\s*@theme\b[^{]*\binline\b/i.test(buf) });
      buf = "";
    } else if (c === "}") {
      declare();
      stack.pop();
      buf = "";
    } else if (c === ";") {
      declare();
      buf = "";
    } else buf += c;
  }
}

/** A value with every var() in it answered, or null when one leads nowhere (or round in a circle). */
export function resolveVars(value: string, get: (name: string) => string | undefined, seen: readonly string[] = []): string | null {
  let out = "";
  let i = 0;
  for (;;) {
    const at = value.slice(i).search(/\bvar\(/i);
    if (at < 0) return (out + value.slice(i)).trim();
    const start = i + at;
    out += value.slice(i, start);
    let depth = 0;
    let end = start + 3;
    for (; end < value.length; end++) {
      if (value[end] === "(") depth++;
      else if (value[end] === ")" && !--depth) break;
    }
    if (end >= value.length) return null;
    const inner = value.slice(start + 4, end);
    const comma = splitTop(inner, ",")[0]!.length;
    const name = inner.slice(0, comma).trim();
    const own = seen.includes(name) || seen.length > 12 ? undefined : get(name);
    let got = own === undefined ? null : resolveVars(own, get, [...seen, name]);
    if (got === null && comma < inner.length) got = resolveVars(inner.slice(comma + 1).trim(), get, seen);
    if (got === null) return null;
    out += got;
    i = end + 1;
    if (out.length > 4000) return null;
  }
}

/** light-dark(a, b) is a, wherever it sits in a value. */
function lightOnly(value: string): string {
  const at = value.search(/\blight-dark\(/i);
  if (at < 0) return value;
  let depth = 0;
  for (let end = at + 10; end < value.length; end++) {
    if (value[end] === "(") depth++;
    else if (value[end] === ")" && !--depth) return lightOnly(value.slice(0, at) + splitTop(value.slice(at + 11, end), ",")[0]!.trim() + value.slice(end + 1));
  }
  return value;
}

const CHANNELS = /^-?[\d.]+(?:deg)?[ ,]+[\d.]+%[ ,]+[\d.]+%(?:\s*\/\s*[\d.]+%?)?$/;
const RGB_CHANNELS = /^(\d{1,3})[ ,]+(\d{1,3})[ ,]+(\d{1,3})$/;
/** Colours kept as bare numbers, for `hsl(var(--x))` (shadcn's way, Tailwind 3): written as the colour, so the board can draw it. */
function asColor(name: string, value: string): string {
  if (CHANNELS.test(value)) return `hsl(${value})`;
  const rgb = RGB_CHANNELS.exec(value);
  if (rgb && rgb.slice(1).every((n) => Number(n) <= 255) && !/space|radius|shadow|size|font|ease|duration|z-?index/i.test(name)) return `rgb(${rgb[1]} ${rgb[2]} ${rgb[3]})`;
  return value;
}

const NAMED = new Set("white black transparent currentcolor red green blue yellow orange purple pink gray grey silver maroon navy teal olive lime aqua fuchsia cyan magenta brown gold indigo violet coral salmon tomato crimson khaki beige ivory tan orchid plum turquoise lavender snow".split(" "));
/** One call from end to end, "rgb(…)"; not a shadow that starts and ends with one. */
function isCall(v: string, names: RegExp): boolean {
  if (!names.test(v)) return false;
  let depth = 0;
  for (let i = v.indexOf("("); i < v.length; i++) {
    if (v[i] === "(") depth++;
    else if (v[i] === ")" && !--depth) return i === v.length - 1;
  }
  return false;
}
const isColor = (v: string) => /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(v) || NAMED.has(v.toLowerCase()) || isCall(v, /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i);
const isLength = (v: string) => /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|vw|vh|vmin|vmax|ch|ex|pt|dvh|svh|lvh|cqw|cqi)?$/i.test(v) || isCall(v, /^(?:calc|min|max|clamp)\(/i);
/** What a variable is for, from what it holds first and what it is called second. */
export function kindOf(name: string, value: string): TokenKind {
  const n = name.toLowerCase();
  const v = value.trim();
  if (isColor(v)) return "color";
  if (/gradient\(|^url\(/i.test(v)) return "other";
  if (/shadow|elevation/.test(n) && (v === "none" || /\d/.test(v))) return "shadow";
  if (/(?:-?\d*\.?\d+(?:px|rem|em)?\s+){2,4}(?:#|rgb|hsl|okl|color|black)/i.test(v)) return "shadow";
  if (isLength(v)) {
    if (/radius|radii|rounded|corner/.test(n)) return "radius";
    if (/font-?weight|weight|line-?height|leading|opacity|z-?index|ratio|scale|duration|delay/.test(n) && !/px|em$/i.test(v)) return "other";
    if (/spac|gap|pad|gutter|inset|margin/.test(n) && !/letter|word/.test(n)) return "space";
    // A bare number is no length, except nought.
    return /^-?[\d.]+$/.test(v) && Number(v) !== 0 ? "other" : "size";
  }
  if (/radius|rounded/.test(n) && v.split(/[\s/]+/).every(isLength)) return "radius";
  if (/font|typeface|family/.test(n) && !/weight|size|style|feature|variation|smooth/.test(n) && /[a-z]/i.test(v)) return "font";
  if (/,/.test(v) && /\b(?:sans-serif|serif|monospace|system-ui)\b/i.test(v)) return "font";
  return "other";
}

// ── A Tailwind config's colours ──

/** The colours an object of a config spells out: nested names and plain strings. A call, a spread or a variable is passed over. */
export function tailwindColors(text: string): { name: string; value: string }[] {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s,{])\/\/[^\n]*/g, "$1");
  const out: { name: string; value: string }[] = [];
  const read = (from: number, trail: string[]): number => {
    let i = from;
    while (i < src.length && out.length < 500) {
      const rest = src.slice(i, i + 400);
      const gap = /^[\s,]+/.exec(rest);
      if (gap) {
        i += gap[0].length;
        continue;
      }
      if (src[i] === "}") return i + 1;
      const key = /^(?:(['"`])((?:(?!\1).){1,60})\1|([A-Za-z_$][\w$]*|\d+))\s*:\s*/.exec(rest);
      if (key) {
        const name = key[2] ?? key[3]!;
        i += key[0].length;
        const names = name === "DEFAULT" ? trail : [...trail, name];
        const str = /^(['"`])((?:(?!\1)[^\\\n]){1,200})\1\s*(?=[,}\n\r]|$)/.exec(src.slice(i, i + 260));
        if (str) {
          i += str[0].length;
          if (names.length && !str[2]!.includes("${")) out.push({ name: `--color-${names.join("-").replace(/[^\w-]+/g, "-")}`, value: str[2]! });
          continue;
        }
        if (src[i] === "{" && trail.length < 5) {
          i = read(i + 1, names);
          continue;
        }
      }
      // Anything else (`...colors`, `colors.gray`, `withOpacity(…)`): to the comma or the end of this object.
      let depth = 0;
      for (; i < src.length; i++) {
        const c = src[i]!;
        if (c === "'" || c === '"' || c === "`") {
          const end = src.indexOf(c, i + 1);
          if (end < 0) return src.length;
          i = end;
        } else if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") {
          if (!depth) break;
          depth--;
        } else if (c === "," && !depth) break;
      }
      if (src[i] !== "," && src[i] !== "}") i++;
    }
    return i;
  };
  for (const m of src.matchAll(/(?:^|[\s,{])(?:colors|['"]colors['"])\s*:\s*\{/g)) read(m.index + m[0].length, []);
  return out;
}

// ── Token files ──

/** A W3C (or Style Dictionary) token file's values, by the names CSS would give them. */
export function jsonTokens(text: string): { name: string; value: string }[] {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return [];
  }
  const flat = new Map<string, { value: unknown; type: string }>();
  const walk = (v: unknown, trail: string[], type: string) => {
    if (!v || typeof v !== "object" || Array.isArray(v) || trail.length > 8 || flat.size > 800) return;
    const o = v as Record<string, unknown>;
    const own = typeof o.$type === "string" ? o.$type : typeof o.type === "string" && ("value" in o || "$value" in o) ? o.type : type;
    const value = "$value" in o ? o.$value : "value" in o && (typeof o.value !== "object" || "type" in o) ? o.value : undefined;
    if (value !== undefined && trail.length) return void flat.set(trail.join("."), { value, type: own.toLowerCase() });
    for (const [k, x] of Object.entries(o)) if (!k.startsWith("$") && !/^dark$|night/i.test(k)) walk(x, [...trail, k], own);
  };
  walk(doc, [], "");
  const say = (value: unknown, type: string, hops = 0): string | null => {
    if (hops > 12) return null;
    if (typeof value === "string") {
      const alias = /^\{([^{}]+)\}$/.exec(value.trim());
      if (!alias) return /\{[^{}]+\}/.test(value) ? null : value.trim();
      const to = flat.get(alias[1]!.replace(/\.\$?value$/, ""));
      return to ? say(to.value, to.type || type, hops + 1) : null;
    }
    if (typeof value === "number") return /dimension|spac|size|radius|border|width/.test(type) && value !== 0 ? `${value}px` : String(value);
    if (Array.isArray(value)) {
      const parts = value.map((x) => say(x, type, hops + 1));
      if (parts.some((p) => p === null) || !parts.length) return null;
      return /cubicbezier/.test(type) ? `cubic-bezier(${parts.join(", ")})` : type.includes("font") ? parts.map((p) => (/[\s]/.test(p!) && !/^["']/.test(p!) ? `"${p}"` : p)).join(", ") : parts.join(", ");
    }
    if (!value || typeof value !== "object") return null;
    const o = value as Record<string, unknown>;
    if (typeof o.hex === "string") return o.hex;
    if (typeof o.value === "number" && typeof o.unit === "string") return `${o.value}${o.unit}`;
    if (Array.isArray(o.components) && typeof o.colorSpace === "string") {
      const c = o.components.map(String).join(" ");
      const alpha = typeof o.alpha === "number" && o.alpha < 1 ? ` / ${o.alpha}` : "";
      if (o.colorSpace === "hsl") return `hsl(${o.components.map((x, i) => (i ? `${x}%` : String(x))).join(" ")}${alpha})`;
      return /^(oklch|oklab|lab|lch)$/.test(o.colorSpace) ? `${o.colorSpace}(${c}${alpha})` : /^[\w-]+$/.test(o.colorSpace) ? `color(${o.colorSpace} ${c}${alpha})` : null;
    }
    if ("offsetX" in o && "color" in o) {
      const parts = [o.offsetX, o.offsetY, o.blur ?? 0, o.spread ?? 0].map((x) => say(x, "dimension", hops + 1));
      const color = say(o.color, "color", hops + 1);
      return parts.some((p) => p === null) || !color ? null : `${o.inset === true ? "inset " : ""}${parts.join(" ")} ${color}`;
    }
    return null;
  };
  const out: { name: string; value: string }[] = [];
  for (const [key, t] of flat) {
    const value = say(t.value, `${t.type} ${key}`.toLowerCase());
    const name = `--${key
      .replace(/([a-z\d])([A-Z])/g, "$1-$2")
      .replace(/[^\w]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()}`;
    if (value && name.length > 2) out.push({ name, value });
  }
  return out;
}

// ── Components ──

const pascal = (s: string) =>
  s
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("");
const isName = (s: string) => /^[A-Z][A-Za-z0-9]{0,60}$/.test(s) && (/[a-z]/.test(s) || s.length === 1);
/** Drawn by nobody: a provider or a context wraps, and "App" is the whole of it. */
const NOT_ONE = /(?:Provider|Context|Boundary|Styles|Schema|Config|Variants|Props)$|^(?:App|Main|Index|Page|Layout|Root|RootLayout|Document)$/;
/** What a const may be given to be a component: a function of any kind, a wrapped one, a styled tag, or another component's part. */
const MAKES = /^(?:async\s+)?(?:function\b|\(|<[^>]*>\s*\(|[A-Za-z_$][\w$]*\s*=>|(?:React\s*\.\s*)?(?:forwardRef|memo|lazy)\b|observer\s*\(|styled\b|motion\s*[.(]|with[A-Z]\w*\s*\(|[A-Z]\w*(?:\.\w+)+\s*(?:;|$|\n|as\b)|chakra\b|tw\s*[.(])/;

/** The components a React file exports, by the names they are imported under. */
export function exportsOf(text: string, file: string): string[] {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/[^\r\n]*/gm, "");
  if (!/<[A-Za-z>]|createElement\s*\(|\bstyled\b|\w+Primitive\./.test(src)) return [];
  const names = new Set<string>();
  const add = (n: string) => void (isName(n) && !NOT_ONE.test(n) && names.add(n));
  /** A name this file gives to a component. */
  const isOne = (n: string): boolean => {
    if (new RegExp(`\\b(?:function|class)\\s+${n}\\b`).test(src)) return true;
    const at = new RegExp(`\\b(?:const|let|var)\\s+${n}\\b\\s*(?::[^=]*?(?:=>[^=]*?)?)?=\\s*(?!=|>)`).exec(src);
    return !!at && MAKES.test(src.slice(at.index + at[0].length, at.index + at[0].length + 200));
  };
  for (const m of src.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class)\s+([A-Z]\w*)/g)) add(m[1]!);
  for (const m of src.matchAll(/\bexport\s+(?:const|let|var)\s+([A-Z]\w*)/g)) if (isOne(m[1]!)) add(m[1]!);
  // `export { Button, Root as Dialog }`; not `export { X } from "./x"`, which is found in its own file.
  for (const m of src.matchAll(/\bexport\s*\{([^}]*)\}\s*(from\b)?/g)) {
    if (m[2]) continue;
    for (const part of m[1]!.split(",")) {
      const [, own, as] = /^\s*(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part) ?? [];
      if (!own || /^\s*type\s/.test(part) || !isOne(own)) continue;
      add(as && as !== "default" ? as : own);
    }
  }
  const dflt = /\bexport\s+default\s+(?!async\b|function\b|class\b)([\s\S]{0,200})/.exec(src)?.[1];
  if (dflt) {
    // `export default Card`, `export default memo(Card)`, `connect(…)(Card)`; one with no name goes by its file's.
    const named = /^(?:[\w.$]+(?:\([^()]*\))?\(\s*)*([A-Z]\w*)\s*[,);\r\n]/.exec(`${dflt}\n`)?.[1];
    if (named && isOne(named)) add(named);
    else if (/^(?:\(|[a-z_$][\w$]*\s*=>|(?:React\.)?(?:memo|forwardRef)\s*\()/.test(dflt)) add(fileName(file));
  } else if (/\bexport\s+default\s+(?:async\s+)?(?:function|class)\s*(?:\(|extends\b)/.test(src)) add(fileName(file));
  return [...names];
}

/** What a file's one component goes by: its own name, or its folder's when it is only "index". */
function fileName(file: string): string {
  const parts = file.split("/");
  const base = parts.at(-1)!.replace(/\.[^.]+$/, "");
  return pascal(/^index$/i.test(base) ? (parts.at(-2) ?? "") : base);
}
/** The folder that says what kind of thing it is: not "src", nor one that only repeats the component's own name. */
function groupOf(file: string, name: string): string {
  const dirs = file.split("/").slice(0, -1);
  const own = (d: string) => pascal(d).toLowerCase() === name.toLowerCase() || pascal(d).toLowerCase() === fileName(file).toLowerCase();
  for (let i = dirs.length - 1; i >= 0; i--) if (!/^(src|lib|app|source|index|client|packages|apps)$/i.test(dirs[i]!) && !own(dirs[i]!)) return dirs[i]!;
  return "components";
}
/** A framework's own pages, layouts and entry files: whole screens, not something to put on a board. */
const ROUTE = /(^|\/)app\/(?:.*\/)?(page|layout|loading|error|not-found|template|default|global-error|route)\.\w+$|(^|\/)(pages|layouts|routes)\/|(^|\/)(main|entry[-.][\w-]+|app|error)\.(tsx|jsx|js|vue|svelte)$|^(?:.*\/)?src\/index\.\w+$|^index\.\w+$|(^|\/)\+\w+(?:[.@]\w+)*\.svelte$/i;
const isRoute = (f: string) => ROUTE.test(f) && !/(^|\/)components?\//i.test(f);
/** The shared pieces first ("ui", a "components" folder), then the rest: what is worth reusing sits there. */
const near = (f: string) => (/(^|\/)(ui|primitives|design-system|elements|atoms)\//i.test(f) ? 0 : /(^|\/)components?\//i.test(f) ? 1 : 2);

function componentsIn(file: string, text: string): string[] {
  if (/\.(vue|svelte)$/i.test(file)) {
    const n = fileName(file);
    return isName(n) && !NOT_ONE.test(n) ? [n] : [];
  }
  return exportsOf(text, file);
}

const FRAMEWORKS: [string, string][] = [
  ["next", "Next.js"],
  ["nuxt", "Nuxt"],
  ["@sveltejs/kit", "SvelteKit"],
  ["@remix-run/react", "Remix"],
  ["@react-router/dev", "React Router"],
  ["astro", "Astro"],
  ["gatsby", "Gatsby"],
  ["expo", "Expo"],
  ["react-native", "React Native"],
  ["@angular/core", "Angular"],
  ["solid-js", "Solid"],
  ["vue", "Vue"],
  ["svelte", "Svelte"],
  ["preact", "Preact"],
  ["react", "React"],
];

/** Reads a project's tokens and components. `ms`: how long it may take in all. */
export async function scanDesign(folder: string, o: { ms?: number } = {}): Promise<DesignScan> {
  const root = path.resolve(folder);
  if (!(await stat(root).then((s) => s.isDirectory(), () => false))) throw new Error(`There's no folder at ${root}.`);
  const until = Date.now() + (o.ms ?? SCAN_MS);
  const files = await listFiles(root, until);
  const budget = { bytes: MAX_TOTAL };

  // The small files that say the most first, so running out of time costs components, never the theme.
  const packages = files.filter((f) => /(^|\/)package\.json$/.test(f)).sort((a, b) => depthOf(a) - depthOf(b)).slice(0, 60);
  const configs = files.filter((f) => TAILWIND.test(f)).slice(0, 12);
  const styles = files.filter((f) => STYLE.test(f) && !/\.min\.css$/i.test(f) && !TESTS.test(f)).sort(byTheme).slice(0, MAX_CSS);
  const json = files.filter((f) => TOKENS.test(f) && !TESTS.test(f) && !/dark|night/i.test(f)).sort((a, b) => depthOf(a) - depthOf(b)).slice(0, 40);

  const deps = new Set<string>();
  /** The one the project is built on: its own package's, before that of an app inside it. */
  let framework = "";
  for (const { text } of await readAll(root, packages, budget, until)) {
    try {
      const p = JSON.parse(text) as { dependencies?: object; devDependencies?: object; peerDependencies?: object };
      const own = new Set([p.dependencies, p.devDependencies, p.peerDependencies].flatMap((d) => (d && typeof d === "object" ? Object.keys(d) : [])));
      framework ||= FRAMEWORKS.find(([d]) => own.has(d))?.[1] ?? "";
      for (const k of own) deps.add(k);
    } catch {
      // Not a package.json anyone could install from.
    }
  }

  const vars = new Map<string, Found>();
  let tailwind = configs.length > 0 || deps.has("tailwindcss");
  for (const { file, text } of await readAll(root, styles, budget, until, MAX_STYLE)) {
    tailwind ||= /@import\s+["']tailwindcss|@tailwind\s+(?:base|utilities)/.test(text);
    readVars(text, file, vars);
  }
  const get = (n: string) => vars.get(n)?.value;
  const tokens = new Map<string, DesignToken>();
  const add = (name: string, raw: string, file: string) => {
    if (tokens.has(name)) return;
    const resolved = resolveVars(raw, get, [name]);
    if (!resolved) return;
    const value = asColor(name, lightOnly(resolved));
    tokens.set(name, { name, value, kind: kindOf(name, value), file });
  };
  for (const [name, v] of vars) {
    // "@theme inline { --color-card: var(--card) }": the same thing twice, and --card is the one the page itself can use.
    const to = v.inline ? /^var\(\s*(--[\w-]+)\s*\)$/.exec(v.value)?.[1] : undefined;
    if (to && vars.has(to)) continue;
    add(name, v.value, v.file);
  }
  for (const { file, text } of await readAll(root, configs, budget, until))
    for (const c of tailwindColors(text)) {
      const value = c.value.replace(/\s*\/\s*<alpha-value>/, "");
      // hsl(var(--primary)): a class for a variable that is already here.
      const to = /var\(\s*(--[\w-]+)/.exec(value)?.[1];
      if (to && vars.has(to)) continue;
      add(c.name, value, file);
    }
  for (const { file, text } of await readAll(root, json, budget, until)) for (const t of jsonTokens(text)) add(t.name, t.value, file);

  const code = files
    .filter((f) => CODE.test(f) && !TESTS.test(f) && !isRoute(f) && !/\.config\.\w+$|\.d\.\w+$|\.min\.js$/i.test(f) && (!/\.js$/i.test(f) || /(^|\/)components?\//i.test(f)))
    .sort((a, b) => near(a) - near(b) || depthOf(a) - depthOf(b) || (a < b ? -1 : 1))
    .slice(0, MAX_CODE);
  const components: ScanComponent[] = [];
  for (let i = 0; i < code.length && Date.now() < until && budget.bytes > 0 && components.length < MAX_COMPONENTS; i += 96)
    for (const { file, text } of await readAll(root, code.slice(i, i + 96), budget, until)) for (const name of componentsIn(file, text)) components.push({ name, file, group: groupOf(file, name) });

  return {
    tokens: cleanTokens([...tokens.values()]).slice(0, MAX_TOKENS),
    components: components.slice(0, MAX_COMPONENTS),
    framework,
    tailwind,
  };
}
