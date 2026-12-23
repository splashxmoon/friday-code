/**
 * What a coding tool writes when it is asked to design, read as it comes, and put on the board. The form asked for is
 * `<say>…</say>`, `<frame name w h [replace]>…</frame>` and `<edit node>…</edit>` with plain HTML in them (designs.ts); what comes is
 * whatever a model writes, so code fences, a forgotten closing tag, a page with its own <style>, or HTML in no frame at all are read
 * for what was meant. It is called again for every piece that arrives, several times a second on up to 200 KB: a part that is whole
 * is read once and kept, and what didn't change from one piece to the next stays the same object, which is what the board draws by.
 */
import { allIds, findNode, oneRoot, readHtml, readStyle, textOf, unescapeHtml, VOID, walk, type DesignDoc, type DesignFrame, type DNode, type StateName } from "./design-model.js";
import { addFrame, freeSpot, nodeIn, patchStyle, remove, replaceNode, sameNode, setText } from "./design-ops.js";

export interface AnswerFrame {
  /** The frame it replaces; without one it is new. */
  replace?: string;
  name: string;
  w: number | null;
  h: number | null;
  root: DNode | null;
  /** Its closing tag has come. */
  whole: boolean;
  /** Nothing in it is left open: all there is when a finished answer forgot the closing tag. */
  ended?: boolean;
}
export interface AnswerEdit {
  /** The element whose place it takes. */
  node: string;
  root: DNode | null;
  whole: boolean;
  ended?: boolean;
}
export interface DesignAnswer {
  /** What it said to the person, without any of the markup. */
  say: string;
  frames: AnswerFrame[];
  edits: AnswerEdit[];
}

// ── Taking the answer apart ──

interface Part {
  kind: "frame" | "edit" | "loose";
  attrs: Record<string, string>;
  html: string;
  css: string;
  whole: boolean;
  ended: boolean;
}
const TAG = /<(\/?)([a-zA-Z][\w:-]*)/y;
const PARTS = new Set(["say", "frame", "edit"]);
/** Content that is not tags; and what is left out with all of it. */
const RAW = new Set(["script", "style", "textarea", "title", "iframe", "noscript"]);
const SAME_LEVEL: Record<string, RegExp> = { li: /^li$/, option: /^option$/, tr: /^(tr|td|th)$/, td: /^t[dh]$/, th: /^t[dh]$/, dt: /^d[td]$/, dd: /^d[td]$/ };
/** HTML that starts a design when a model left the frame out, at the start of a line or styled. */
const STARTS = new Set("html head body main div section article header footer nav aside form button a ul ol table svg h1 h2 h3 p label span img figure input".split(" "));

/** Where a tag ends (past its ">"), or -1 while it is still being written. Quotes keep a ">" of their own. */
function tagEnd(text: string, at: number): { end: number; self: boolean } {
  let self = false;
  for (let i = at; i < text.length; i++) {
    const c = text[i]!;
    if (c === ">") return { end: i + 1, self };
    if (c === "=") {
      self = false;
      while (/\s/.test(text[i + 1] ?? "")) i++;
      const q = text[i + 1];
      if (q === '"' || q === "'") {
        const close = text.indexOf(q, i + 2);
        if (close < 0) return { end: -1, self };
        i = close;
      } else while (i + 1 < text.length && !/[\s>]/.test(text[i + 1]!)) i++;
    } else if (c === "/") self = true;
    else if (!/\s/.test(c)) self = false;
  }
  return { end: -1, self };
}
function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) out[m[1]!.toLowerCase()] ??= unescapeHtml(m[2] ?? m[3] ?? m[4] ?? "").trim();
  return out;
}
/** A <frame> or <edit> that is meant, and not one that is only spoken of ("the <frame> tag"). */
const meant = (name: string, a: Record<string, string>) => (name === "frame" ? ["name", "w", "h", "replace", "width", "height"].some((k) => k in a) : name === "edit" ? "node" in a || "data-d" in a : false);
const spoken = (tag: string) => tag.replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The HTML of one part, from just after its opening tag: up to its closing tag, the next part when it was never closed, or the end
 * of what has come, leaving out half a tag there. `loose` HTML has no closing tag to wait for, and ends where words start.
 */
function readPart(text: string, from: number, kind: Part["kind"]): { html: string; css: string; end: number; whole: boolean; ended: boolean } {
  const open: string[] = [];
  const html: string[] = [];
  const css: string[] = [];
  let i = from;
  let kept = from;
  let drew = false;
  const cut = (to: number, next: number) => (html.push(text.slice(kept, to)), (kept = next));
  const out = (end: number, whole: boolean, half = false) => ({ html: html.join(""), css: css.join("\n"), end, whole, ended: drew && !half && !open.length });
  for (;;) {
    const lt = text.indexOf("<", i);
    if (kind === "loose" && !open.length) {
      const words = text.slice(i, lt < 0 ? undefined : lt).search(/\S/);
      if (words >= 0) return cut(i, i), out(i + words, drew);
    }
    if (lt < 0) return cut(text.length, text.length), out(text.length, kind === "loose" && drew && !open.length);
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      if (end < 0) return cut(lt, lt), out(text.length, false, true);
      i = end + 3;
      continue;
    }
    TAG.lastIndex = lt;
    const m = TAG.exec(text);
    if (!m) {
      // "<" at the very end may be a tag starting; "<!" and "<?" are passed over; any other is only a sign.
      if (lt >= text.length - 1 || /^<\/?$/.test(text.slice(lt))) return cut(lt, lt), out(text.length, false, true);
      const bang = text[lt + 1] === "!" || text[lt + 1] === "?" ? text.indexOf(">", lt) : lt;
      if (bang < 0) return cut(lt, lt), out(text.length, false, true);
      i = bang + 1;
      continue;
    }
    const name = m[2]!.toLowerCase();
    const { end, self } = tagEnd(text, TAG.lastIndex);
    if (end < 0) return cut(lt, lt), out(text.length, false, true);
    i = end;
    const at = open.lastIndexOf(name);
    if (m[1]) {
      if (!PARTS.has(name)) {
        if (at >= 0) open.length = at;
        continue;
      }
      if (at >= 0) {
        // The end of one that was only spoken of.
        open.length = at;
        cut(lt, end);
        html.push(spoken(text.slice(lt, end)));
        continue;
      }
      cut(lt, end);
      if (name === kind) return out(end, true);
      continue;
    }
    if (PARTS.has(name)) {
      const quoted = open.some((t) => t === "pre" || t === "code" || t === "textarea");
      if (!quoted && (meant(name, attrsOf(text.slice(TAG.lastIndex, end - 1))) || (name === "say" && !open.length))) return cut(lt, lt), out(lt, true);
      if (!self) open.push(name);
      cut(lt, end);
      html.push(spoken(text.slice(lt, end)));
      continue;
    }
    const svg = open.includes("svg") || name === "svg";
    if (RAW.has(name) && !(svg && name === "title")) {
      if (self) {
        cut(lt, end);
        continue;
      }
      const close = new RegExp(`</${name}\\s*>`, "gi");
      close.lastIndex = end;
      const stop = close.exec(text);
      if (name === "textarea") {
        drew = true;
        if (!stop) return cut(text.length, text.length), out(text.length, false, true);
        i = close.lastIndex;
        continue;
      }
      cut(lt, stop ? close.lastIndex : text.length);
      if (name === "style") css.push(text.slice(end, stop?.index));
      if (!stop) return out(text.length, false, true);
      i = close.lastIndex;
      continue;
    }
    drew = true;
    if (VOID.has(name)) continue;
    if (self) {
      // "<div/>" is left open by a browser, and means an empty one to whoever wrote it.
      if (!svg) cut(end, end), html.push(`</${m[2]}>`);
      continue;
    }
    if (SAME_LEVEL[name]?.test(open.at(-1) ?? "")) open.pop();
    // The page's own wrappers hold nothing up: a model often stops before closing them.
    if (name !== "html" && name !== "body" && name !== "head") open.push(name);
  }
}
/** The words of what was said: tags for looks go, entities are read, and half a tag at the end is left out. */
function plain(text: string, whole: boolean): string {
  const cut = whole ? text : text.replace(/<\/?([a-zA-Z][^<>]*)?$|&[#\w]{0,8}$/, "");
  return unescapeHtml(
    cut
      .replace(/<!--[\s\S]*?(-->|$)/g, "")
      .replace(/<(think|thinking)>[\s\S]*?(<\/\1>|$)/gi, "")
      .replace(/<br\s*\/?>|<\/(p|li|div|h\d)>/gi, "\n")
      .replace(/<\/?(b|i|em|strong|p|code|span|ul|ol|li|a|div|small|u|h\d|say|answer|response|design|output|result)(\s[^<>]*)?\/?>|<\/(frame|edit)\s*>/gi, ""),
  )
    .replace(/[ \t\r\f]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
function takeApart(raw: string): { say: string; parts: Part[] } {
  let text = raw;
  if (text.includes("`"))
    text = text
      .replace(/^[ \t]*```[\w-]*[ \t]*\r?$/gm, "")
      .replace(/```[a-z]*[ \t]*(?=<)|(?<=>)[ \t]*```/g, "")
      .replace(/(^|\n)[ \t]*`{1,2}$/, "$1");
  const parts: Part[] = [];
  const said: string[] = [];
  const around: string[] = [];
  const css: string[] = [];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf("<", i);
    if (lt < 0) {
      around.push(text.slice(i));
      break;
    }
    if (lt > i) around.push(text.slice(i, lt));
    TAG.lastIndex = lt;
    const m = TAG.exec(text);
    if (!m) {
      const bang = text.startsWith("<!--", lt) ? text.indexOf("-->", lt) + 2 : text[lt + 1] === "!" ? text.indexOf(">", lt) : lt;
      if (bang < lt) break;
      if (bang === lt) around.push(lt === text.length - 1 ? "" : "&lt;");
      i = bang + 1;
      continue;
    }
    const name = m[2]!.toLowerCase();
    const { end, self } = tagEnd(text, TAG.lastIndex);
    if (end < 0) break;
    const tag = text.slice(lt, end);
    i = end;
    if (m[1]) continue;
    if (name === "say") {
      const after = text.slice(end);
      // To its closing tag, or to the first part when it was never closed.
      const stop = /<\/say\s*>|<(?:frame|edit)\s+[\w-]+\s*=/i.exec(after);
      said.push(plain(stop ? after.slice(0, stop.index) : after, !!stop));
      i = stop ? end + stop.index : text.length;
      continue;
    }
    if (name === "style") {
      const stop = /<\/style\s*>/i.exec(text.slice(end));
      css.push(text.slice(end, stop ? end + stop.index : undefined));
      i = stop ? end + stop.index : text.length;
      continue;
    }
    if (name === "script" || name === "think" || name === "thinking") {
      const stop = text.slice(end).search(new RegExp(`</${name}\\s*>`, "i"));
      i = stop < 0 ? text.length : end + stop;
      continue;
    }
    const attrs = name === "frame" || name === "edit" ? attrsOf(text.slice(TAG.lastIndex, end - 1)) : {};
    if (meant(name, attrs) || (name === "frame" && !self && /^\s*(<|$)/.test(text.slice(end, end + 200)))) {
      if (self) {
        parts.push({ kind: name as "frame" | "edit", attrs, html: "", css: "", whole: true, ended: true });
        continue;
      }
      const r = readPart(text, end, name as "frame" | "edit");
      parts.push({ kind: name as "frame" | "edit", attrs, html: r.html, css: r.css, whole: r.whole, ended: r.ended });
      i = r.end;
      continue;
    }
    if (STARTS.has(name) && (/(^|[\n>])\s*$/.test(text.slice(Math.max(0, lt - 200), lt)) || /\sstyle\s*=/.test(tag))) {
      const r = readPart(text, lt, "loose");
      parts.push({ kind: "loose", attrs: {}, html: r.html, css: r.css, whole: r.whole, ended: r.ended });
      i = Math.max(r.end, end);
      continue;
    }
    around.push(PARTS.has(name) || STARTS.has(name) ? spoken(tag) : tag);
  }
  // HTML in no frame is the design only when there is no other; it is one frame however many pieces it came in.
  const framed = parts.filter((p) => p.kind !== "loose");
  const loose = parts.filter((p) => p.kind === "loose");
  const all = framed.length || !loose.length ? framed : [{ ...loose[0]!, html: loose.map((p) => p.html).join(""), css: loose.map((p) => p.css).join("\n"), whole: loose.at(-1)!.whole, ended: loose.at(-1)!.ended }];
  if (css.length) for (const p of all) p.css = `${css.join("\n")}\n${p.css}`;
  return { say: said.length ? said.filter(Boolean).join("\n") : plain(around.join(""), true), parts: all };
}

// ── Its own <style>, written into the elements: a design has no classes ──

interface Simple {
  tag?: string;
  id?: string;
  classes: string[];
  attrs: [string, string | null][];
  place: ((i: number, n: number) => boolean)[];
}
interface Rule {
  /** From the element up; `child`: the next one is its parent, not just somewhere above it. */
  chain: { is: Simple; child: boolean }[];
  state: StateName | null;
  page: boolean;
  star: boolean;
  weight: number;
  style: Record<string, string>;
  strong: Record<string, string>;
}
interface Sheet {
  rules: Rule[];
  keyframes: Set<string>;
}
const STATES: Record<string, StateName> = { hover: "hover", active: "pressed", "focus-visible": "focus", focus: "focus", disabled: "disabled" };

function readSelector(text: string): Omit<Rule, "style" | "strong"> | null {
  const s = text.trim().replace(/:not\(\s*(?::disabled|\[disabled\]|\[aria-disabled[^\]]*\])\s*\)|:enabled|:any-link|:link/gi, "");
  if (!s || s.includes("\\") || /[+~|]/.test(s.replace(/\[[^\]]*\]|\([^)]*\)/g, ""))) return null;
  if (/^(:root|html|body|:host|html\s+body)$/i.test(s)) return { chain: [], state: null, page: true, star: false, weight: 1 };
  let state: StateName | null = null;
  let weight = 0;
  const chain: Rule["chain"] = [];
  let child = false;
  for (const word of s.replace(/\s*>\s*/g, " > ").split(/\s+(?![^[(]*[\])])/)) {
    if (word === ">") {
      child = true;
      continue;
    }
    if (/^(html|body|:root)$/i.test(word) && !chain.length) continue;
    const is: Simple = { classes: [], attrs: [], place: [] };
    let rest = word;
    const tag = /^([a-zA-Z][\w-]*|\*)/.exec(rest);
    if (tag) {
      if (tag[1] !== "*") (is.tag = tag[1]!.toLowerCase()), (weight += 1);
      rest = rest.slice(tag[1]!.length);
    }
    if (state) return null; // A state on something above it can't be kept: a design's states are the element's own.
    while (rest) {
      const m = /^(?:([.#])([\w-]+)|\[\s*([\w-]+)\s*(?:=\s*["']?([^"'\]]*)["']?\s*)?\]|:([\w-]+)(?:\(([^)]*)\))?)/.exec(rest);
      if (!m) return null;
      rest = rest.slice(m[0].length);
      weight += m[1] === "#" ? 10_000 : 100;
      if (m[1] === ".") is.classes.push(m[2]!);
      else if (m[1] === "#") is.id = m[2]!;
      else if (m[3]) is.attrs.push([m[3].toLowerCase(), m[4] ?? null]);
      else {
        const p = m[5]!.toLowerCase();
        const arg = (m[6] ?? "").replace(/\s+/g, "").toLowerCase();
        const nth = /^(?:(odd)|(even)|([+-]?\d*)n([+-]\d+)?|(\d+))$/.exec(arg);
        if (STATES[p]) state = STATES[p]!;
        else if (p === "first-child") is.place.push((i) => i === 0);
        else if (p === "last-child") is.place.push((i, n) => i === n - 1);
        else if (p === "not" && (arg === ":first-child" || arg === ":last-child")) is.place.push(arg === ":first-child" ? (i) => i > 0 : (i, n) => i < n - 1);
        else if (p === "nth-child" && nth) {
          const step = nth[1] || nth[2] ? 2 : nth[3] !== undefined ? (nth[3] === "" || nth[3] === "+" ? 1 : nth[3] === "-" ? -1 : Number(nth[3])) : 0;
          const first = nth[1] ? 1 : nth[2] ? 0 : Number(nth[4] ?? nth[5] ?? 0);
          is.place.push((i) => (step ? (i + 1 - first) % step === 0 && (i + 1 - first) / step >= 0 : i + 1 === first));
        } else return null;
      }
    }
    chain.unshift({ is, child });
    child = false;
  }
  if (!chain.length) return null;
  const self = chain[0]!.is;
  return { chain, state, page: false, star: chain.length === 1 && !self.tag && !self.id && !self.classes.length && !self.attrs.length && !self.place.length, weight };
}
/** The end of the block that opens at `at` (its "{"), or -1 while it is still being written. */
function blockEnd(css: string, at: number): number {
  let depth = 0;
  for (let i = at; i < css.length; i++) {
    const c = css[i]!;
    if (c === '"' || c === "'") {
      const close = css.indexOf(c, i + 1);
      if (close < 0) return -1;
      i = close;
    } else if (c === "{") depth++;
    else if (c === "}" && !--depth) return i;
  }
  return -1;
}
function readSheet(css: string): Sheet {
  const out: Sheet = { rules: [], keyframes: new Set() };
  const block = (text: string, over: string[] | null) => {
    let own = "";
    let i = 0;
    while (i < text.length) {
      const brace = text.indexOf("{", i);
      const semi = text.indexOf(";", i);
      if (semi >= 0 && (brace < 0 || semi < brace)) {
        // Inside url(data:…;base64,…) a semicolon is only a letter: the declarations are read as one text further down.
        own += text.slice(i, semi + 1);
        i = semi + 1;
        continue;
      }
      if (brace < 0) {
        own += text.slice(i);
        break;
      }
      const end = blockEnd(text, brace);
      if (end < 0) break;
      const head = text.slice(i, brace).trim();
      const body = text.slice(brace + 1, end);
      i = end + 1;
      const at = /^@(-\w+-)?([\w-]+)\s*(.*)$/s.exec(head);
      if (at) {
        if (at[2] === "keyframes") out.keyframes.add(at[3]!.trim());
        // What is true of every screen a design is drawn for is read; a size, dark or print is another design.
        else if (at[2] === "layer" || at[2] === "supports" || (at[2] === "media" && /hover|pointer|^\s*(screen|all)\s*$/.test(at[3]!) && !/none|print|width|height|prefers/.test(at[3]!))) block(body, over);
        continue;
      }
      const names = head.split(/,(?![^(]*\))/).map((s) => s.trim());
      block(body, over ? over.flatMap((o) => names.map((s) => (s.includes("&") ? s.replaceAll("&", o) : `${o} ${s}`))) : names);
    }
    const style = own.trim() && over ? readStyle(own) : {};
    if (!Object.keys(style).length) return;
    const strong: Record<string, string> = {};
    for (const [k, v] of Object.entries(style)) {
      if (!/!\s*important\s*$/i.test(v)) continue;
      strong[k] = v.replace(/\s*!\s*important\s*$/i, "");
      delete style[k];
    }
    for (const s of over!) {
      const sel = readSelector(s);
      if (sel) out.rules.push({ ...sel, style, strong });
    }
  };
  block(css.replace(/\/\*[\s\S]*?(\*\/|$)/g, ""), null);
  // The order they were written in stays between two of the same weight.
  out.rules = out.rules.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => a.weight - b.weight || i - j).map(([r]) => r);
  return out;
}

const INHERITED = /^(--|color$|font|line-height$|letter-spacing$|text-align$|-webkit-font-smoothing$)/;
/** Tags the board leaves with a margin or padding of the browser's own (BASE_CSS): only for these does `* { margin: 0 }` say anything. */
const HAS_MARGIN = new Set(["hr", "menu"]);
const HAS_PADDING = new Set("ul ol button input select textarea fieldset legend td th menu".split(" "));
const CONTROL = new Set(["button", "input", "select", "textarea"]);
const only = (s: Record<string, string>, ok: (k: string) => boolean) => Object.fromEntries(Object.entries(s).filter(([k]) => ok(k)));

/** Writes a sheet into the elements it finds, in place (they were only just read), and takes their classes off. */
function writeIn(nodes: DNode[], css: string): void {
  const sheet = css.trim() ? readSheet(css) : null;
  const page = sheet?.rules.filter((r) => r.page) ?? [];
  const star = sheet?.rules.filter((r) => r.star && !r.state) ?? [];
  const rest = sheet?.rules.filter((r) => !r.page && !(r.star && !r.state)) ?? [];
  const known = new Map<string, Rule[]>();
  for (const r of rest) {
    const s = r.chain[0]!.is;
    const key = s.id ? `#${s.id}` : s.classes.length ? `.${s.classes[0]}` : (s.tag ?? "*");
    known.set(key, [...(known.get(key) ?? []), r]);
  }
  const rank = new Map(rest.map((r, i) => [r, i]));
  const classes = (n: DNode) => (n.attrs.class ?? n.attrs.className ?? "").split(/\s+/).filter(Boolean);
  const above: { n: DNode; own: string[]; i: number; of: number }[] = [];
  const fits = (s: Simple, at: (typeof above)[number]) =>
    (!s.tag || s.tag === at.n.tag.toLowerCase()) &&
    (!s.id || s.id === at.n.attrs.id) &&
    s.classes.every((c) => at.own.includes(c)) &&
    s.attrs.every(([k, v]) => (v === null ? k in at.n.attrs : at.n.attrs[k] === v)) &&
    s.place.every((ok) => ok(at.i, at.of));
  const matches = (r: Rule, up = above.length - 1, link = 0): boolean => {
    if (!fits(r.chain[link]!.is, above[up]!)) return false;
    if (link === r.chain.length - 1) return true;
    if (r.chain[link]!.child) return up > 0 && matches(r, up - 1, link + 1);
    for (let u = up - 1; u >= 0; u--) if (matches(r, u, link + 1)) return true;
    return false;
  };
  const step = (n: DNode, i: number, of: number, top: boolean) => {
    if (n.tag === "#text") return;
    const own = classes(n);
    above.push({ n, own, i, of });
    if (sheet) {
      const tag = n.tag.toLowerCase();
      const hits = [...new Set([`#${n.attrs.id}`, ...own.map((c) => `.${c}`), tag, "*"].flatMap((k) => known.get(k) ?? []))].filter((r) => matches(r)).sort((a, b) => rank.get(a)! - rank.get(b)!);
      let style: Record<string, string> = {};
      const last: Record<string, string>[] = [];
      let sized = "";
      if (top) for (const r of page) style = patchStyle(style, only({ ...r.style, ...r.strong }, (k) => INHERITED.test(k)));
      for (const r of star) {
        const all = { ...r.style, ...r.strong };
        sized = all["box-sizing"] ?? sized;
        style = patchStyle(style, only(all, (k) => (k === "box-sizing" ? false : k.startsWith("margin") ? HAS_MARGIN.has(tag) : k.startsWith("padding") ? HAS_PADDING.has(tag) : INHERITED.test(k) ? top || CONTROL.has(tag) : true)));
      }
      const states: Partial<Record<StateName, Record<string, string>>> = {};
      for (const r of hits) {
        if (r.state) states[r.state] = patchStyle(states[r.state] ?? {}, { ...r.style, ...r.strong });
        else {
          style = patchStyle(style, r.style);
          if (Object.keys(r.strong).length) last.push(r.strong);
        }
      }
      style = patchStyle(style, n.style);
      for (const s of last) style = patchStyle(style, s);
      const keys = Object.keys(style);
      if (sized && sized !== "border-box" && !style["box-sizing"] && keys.some((k) => /^(min-|max-)?(width|height)$|^flex/.test(k)) && keys.some((k) => /^(padding|border(-(top|right|bottom|left|width))?$)/.test(k))) style = { "box-sizing": sized, ...style };
      // Its keyframes stay behind, so the animation would be a name for nothing.
      const moves = style.animation ?? style["animation-name"];
      if (moves && [...sheet.keyframes].some((k) => moves.split(/[\s,]+/).includes(k))) style = only(style, (k) => !k.startsWith("animation"));
      n.style = style;
      for (const s of Object.keys(states) as StateName[]) (n.states ??= {})[s] = patchStyle(states[s]!, n.states[s] ?? {});
    }
    n.children.forEach((c, j) => step(c, j, n.children.length, false));
    above.pop();
    delete n.attrs.class;
    delete n.attrs.className;
  };
  const tops = nodes.filter((n) => n.tag !== "#text");
  tops.forEach((n, i) => step(n, i, tops.length, true));
}

// ── Reading ──

/** Boxes put around several elements because a frame has one root: what is in them keeps its own place, so its ids do too. */
const BOXES = new WeakSet<DNode>();
interface Kept {
  root: DNode | null;
  /** The marks in it, and whether each was one the tool may use: with other ids known it would read differently. */
  marks: [string, boolean][];
}
const wholes = new Map<string, Kept>();
const MOST_KEPT = 32;

function rootOf(p: Part, ids: ReadonlySet<string>): DNode | null {
  const key = `${p.css}\u0000${p.html}`;
  const had = p.whole ? wholes.get(key) : undefined;
  if (had && had.marks.every(([id, ok]) => ids.has(id) === ok)) {
    // To the back: the ones not asked for lately go first.
    wholes.delete(key);
    wholes.set(key, had);
    return had.root;
  }
  // Still being written: half an entity, or a space that may turn out to be only between two tags, waits for the next piece.
  const nodes = readHtml(p.whole ? p.html : p.html.replace(/&[#\w]{0,8}$/, "").trimEnd(), ids);
  if (p.css || /\sclass(Name)?\s*=/.test(p.html)) writeIn(nodes, p.css);
  const root = oneRoot(nodes);
  if (root && !nodes.includes(root)) BOXES.add(root);
  if (p.whole) {
    wholes.set(key, { root, marks: [...p.html.matchAll(/data-d\s*=\s*["']?([a-z0-9]+)/gi)].map((m) => [m[1]!, ids.has(m[1]!)]) });
    if (wholes.size > MOST_KEPT) wholes.delete(wholes.keys().next().value!);
  }
  return root;
}
const size = (v: string | undefined): number | null => {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(px)?\s*$/i.exec(v ?? "");
  return m ? Math.max(8, Math.min(20_000, Math.round(Number(m[1]) * 100) / 100)) : null;
};
/** Reads an answer, whole or half written. `ids`: the ids the tool was given and may use again. */
export function readAnswer(text: string, ids: ReadonlySet<string>): DesignAnswer {
  const { say, parts } = takeApart(text);
  const out: DesignAnswer = { say, frames: [], edits: [] };
  for (const p of parts) {
    const { whole, ended } = p;
    if (p.kind === "edit") {
      out.edits.push({ node: p.attrs.node || p.attrs["data-d"] || "", root: rootOf(p, ids), whole, ended });
      continue;
    }
    const replace = p.attrs.replace?.slice(0, 120);
    out.frames.push({ ...(replace ? { replace } : {}), name: (p.attrs.name || p.attrs["data-name"] || "").slice(0, 120), w: size(p.attrs.w ?? p.attrs.width), h: size(p.attrs.h ?? p.attrs.height), root: rootOf(p, ids), whole, ended });
  }
  return out;
}

// ── Putting it on ──

/** Two 32-bit halves of a running hash, for an id that is the same whenever the same thing is written in the same place. */
type Seed = readonly [number, number];
const mix = ([a, b]: Seed, n: number): Seed => {
  let x = Math.imul(a ^ n, 2654435761);
  let y = Math.imul(b ^ n, 1597334677);
  x = Math.imul(x ^ (x >>> 15), 2246822507) ^ y;
  y = Math.imul(y ^ (y >>> 13), 3266489909) ^ x;
  return [x >>> 0, y >>> 0];
};
const seedOf = (text: string): Seed => [...text].reduce<Seed>((s, c) => mix(s, c.codePointAt(0)!), [0x9e3779b9, 0x85ebca6b]);
const idOf = (s: Seed, prefix: string) => prefix + s[0].toString(36).padStart(7, "0") + s[1].toString(36).padStart(7, "0");

/** What was drawn last for each ask, so that the next piece of the answer gives the same objects for what is the same. */
const drawn = new Map<string, Map<string, DNode | DesignFrame>>();
function lastDrawn(askId: string): Map<string, DNode | DesignFrame> {
  const had = drawn.get(askId) ?? new Map<string, DNode | DesignFrame>();
  drawn.delete(askId);
  drawn.set(askId, had);
  if (drawn.size > 6) drawn.delete(drawn.keys().next().value!);
  return had;
}
/** `next`, made of the parts of `was` that are the same. */
function share(was: DNode | undefined, next: DNode): DNode {
  if (!was || was === next || was.id !== next.id) return next;
  const kids = next.children.map((c, i) => share(was.children[i], c));
  const alike = kids.length === was.children.length && kids.every((k, i) => k === was.children[i]);
  if (alike && sameNode({ ...was, children: [] }, { ...next, children: [] })) return was;
  return kids.every((k, i) => k === next.children[i]) ? next : { ...next, children: kids };
}
/** A tree as it goes on the board: an id it was given and may keep stays, every other comes from where it is in the answer. */
function settle(root: DNode, seed: Seed, may: ReadonlySet<string>, used: Set<string>, top?: string): DNode {
  const step = (n: DNode, at: Seed, forced?: string): DNode => {
    let id = forced ?? (may.has(n.id) && !used.has(n.id) ? n.id : "");
    for (let s = mix(at, n.tag === "#text" ? 1 : 0); !id || (used.has(id) && id !== forced); s = mix(s, 7)) id = idOf(s, n.tag === "#text" ? "t" : "n");
    used.add(id);
    return { ...n, id, children: n.children.map((c, i) => step(c, mix(at, i + 11))) };
  };
  // A box round several: what is in it is numbered as it was before the second one came and the box was needed.
  if (BOXES.has(root)) {
    const box = { ...root, children: [] };
    const outer = step(box, mix(seed, 3), top);
    return { ...outer, children: root.children.map((c, i) => step(c, mix(seed, i + 11))) };
  }
  return step(root, mix(seed, 11), top);
}
const idsIn = (n: DNode): Set<string> => {
  const out = new Set<string>();
  walk(n, (x) => void out.add(x.id));
  return out;
};
/** The frame an answer means: by its id, its root's, or its name when only one has it. */
function frameMeant(doc: DesignDoc, said: string): DesignFrame | null {
  const by = doc.frames.find((f) => f.id === said || f.root.id === said);
  if (by) return by;
  const called = doc.frames.filter((f) => f.name.toLowerCase() === said.toLowerCase());
  return called.length === 1 ? called[0]! : null;
}
/** Only words in an edit: they are the element's new words, and the element stays what it was. */
const wordsOnly = (root: DNode) => BOXES.has(root) && root.children.every((c) => c.tag === "#text");

/**
 * Puts an answer on a design. With `partial`, what is still being written shows too: a frame as far as it goes, an edit only
 * once it is whole. Without it, only what was finished goes on (a forgotten closing tag is no matter when nothing else is open).
 * Applying the same answer to the same design twice gives the same ids, so a live drawing doesn't flicker; a design that has the
 * answer's frames already keeps them as they are now. An edit with nothing in it takes the element out. `tall`: how tall the board
 * drew each frame, so new ones can go in rows (freeSpot). `note`: what could not be put on, in a sentence for the person, or nothing.
 */
export function applyAnswer(doc: DesignDoc, a: DesignAnswer, o: { askId: string; partial?: boolean; tall?: ReadonlyMap<string, number> }): { doc: DesignDoc; frames: string[]; nodes: string[]; note: string } {
  const seed = seedOf(o.askId);
  const last = lastDrawn(o.askId);
  const frames: string[] = [];
  const nodes: string[] = [];
  let next = doc;
  let gone = 0;

  for (const [i, e] of a.edits.entries()) {
    if (!e.whole && (o.partial || !e.ended)) continue;
    const to = (e.node && nodeIn(next, e.node)) || frameMeant(next, e.node)?.root;
    if (!to) {
      gone++;
      continue;
    }
    if (!e.root) {
      next = remove(next, { frame: null, nodes: [to.id] });
      continue;
    }
    if (wordsOnly(e.root)) {
      next = put(to, nodeIn(setText(next, to.id, textOf(e.root).trim()), to.id) ?? to, mix(seed, 1000 + i), `e${i}`, nodes);
      continue;
    }
    next = put(to, e.root, mix(seed, 1000 + i), `e${i}`, nodes);
  }

  for (const [i, f] of a.frames.entries()) {
    if (!f.whole && !f.ended && !o.partial) continue;
    const at = mix(seed, 5000 + i);
    const target = f.replace ? frameMeant(next, f.replace) : null;
    if (target) {
      if (!f.root) continue;
      next = put(target.root, f.root, at, `f${i}`, []);
      const now = next.frames.find((x) => x.id === target.id)!;
      const sized = { ...now, name: f.name || now.name, w: f.w ?? now.w, h: f.h ?? now.h };
      if (sized.name !== now.name || sized.w !== now.w || sized.h !== now.h) next = { ...next, frames: next.frames.map((x) => (x === now ? sized : x)) };
      frames.push(target.id);
      continue;
    }
    // An element named where a frame was asked for: it is that element's place it takes.
    const inner = f.replace && nodeIn(next, f.replace);
    if (inner) {
      if (f.root) next = put(inner, f.root, at, `f${i}`, nodes);
      continue;
    }
    if (!f.root && !(o.partial && f.w)) continue;
    const id = idOf(mix(at, 2), "f");
    frames.push(id);
    if (next.frames.some((x) => x.id === id)) continue;
    // Nothing in it yet: an empty frame shows where it is coming.
    const blank: DNode = { id: "", tag: "div", attrs: {}, style: {}, children: [] };
    BOXES.add(blank);
    const root = share((last.get(`f${i}`) as DesignFrame | undefined)?.root, settle(f.root ?? blank, at, new Set(), allIds(next)));
    const made = addFrame(next, { id, name: f.name || root.name || "", w: f.w, h: f.h, root, ...(f.w && o.tall ? freeSpot(next, f.w, o.tall) : {}) });
    const was = last.get(`f${i}`) as DesignFrame | undefined;
    const frame = was && was.root === made.frame.root && (["id", "name", "x", "y", "w", "h"] as const).every((k) => was[k] === made.frame[k]) ? was : made.frame;
    last.set(`f${i}`, frame);
    next = { ...made.doc, frames: made.doc.frames.map((x) => (x === made.frame ? frame : x)) };
  }
  return { doc: next, frames, nodes, note: gone ? (gone === 1 ? "One change was for something that is no longer on the board." : `${gone} changes were for things that are no longer on the board.`) : "" };

  /** One element's place taken by what the answer drew, which keeps the element's id and any in it that were used again. */
  function put(to: DNode, root: DNode, at: Seed, key: string, into: string[]): DesignDoc {
    const may = idsIn(to);
    const used = allIds(next);
    for (const id of may) used.delete(id);
    // Unless the element itself is further in, wrapped in something new: then it is the wrapping that is new.
    const wrapped = root.id !== to.id && !!findNode(root, to.id);
    const tree = share(last.get(key) as DNode | undefined, settle(root, at, may, used, wrapped ? undefined : to.id));
    last.set(key, tree);
    into.push(tree.id);
    return sameNode(tree, to) ? next : replaceNode(next, to.id, tree);
  }
}
