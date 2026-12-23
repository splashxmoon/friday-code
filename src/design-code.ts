/**
 * A design as code to read, copy or hand to a coding tool (design-model.ts holds the design itself). What is exported is what a
 * person would have written: a component with class names after its layers, one rule for what looks the same, states and motion as
 * real CSS, the project's own components and affectUI's by their import, and tokens by name. Every value is said once.
 */
import {
  affectInstall,
  BASE_CSS,
  escapeHtml,
  isStyleValue,
  isTextNode,
  layerName,
  STATE_NAMES,
  textOf,
  VOID,
  walk,
  type DesignAssets,
  type DesignDoc,
  type DesignFrame,
  type DesignMotion,
  type DesignToken,
  type DNode,
  type PartProp,
  type PartValue,
  type StateName,
} from "./design-model.js";
import { animsOf, IN_VIEW, IN_VIEW_JS, lentTo, partOfMotion, easeCss, restTiming, saysTransition, stateMove, timeCss, type Anim, type Frames, type Lent } from "./design-motion.js";
import { atomsOf, cssWords, nodeIn, partsOf, patchStyle, styleValue } from "./design-ops.js";
import { changedIn, slotsOf } from "./design-parts.js";
import { MARKER, withMarkers } from "./design-marker.js";
import { withoutOrigin } from "./design-pictures.js";
import { FX_RUNTIME } from "./client/design/fx-runtime.js";
import { makeStarter, STARTERS } from "./client/design/starters.js";

export type CodeKind = "react" | "html" | "tailwind";
type Style = Record<string, string>;
/** What a prop is given: words, true for the bare name, an element, or any other value as it is written in code. */
type Prop = string | true | { node: Out } | { code: string };

/** An element as it is about to be written, whatever it is written in. */
interface Out {
  n: DNode;
  tag: string;
  props: [string, Prop][];
  style: Style;
  states: Partial<Record<StateName, Style>>;
  motion?: DesignMotion;
  /** How it comes in after the one before it, when what it is in says so. */
  lent?: Lent | null;
  kids: Out[];
  /** Only on words. */
  text?: string;
  /** What a component that draws itself says, for whoever puts it in. */
  says?: string;
  part?: Part;
  /** It stands among words, or where words would, and not in a row, a stack or a grid. */
  inLine?: boolean;
  cls: string;
}
/** A component that is brought in rather than drawn. */
interface Part {
  tag: string;
  /** What is imported: "Card" for <Card.Header>. */
  name: string;
  as?: string;
  path: string;
  file?: string;
  install?: string;
}

// ── Names ──

const words = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
const kebab = (s: string) => words(s).join("-").toLowerCase().slice(0, 40).replace(/-+$/, "");
function pascal(s: string): string {
  const out = words(s)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("");
  return /^[A-Z]/.test(out) ? out.slice(0, 60) : out ? `Design${out}`.slice(0, 60) : "";
}
const ROLES: Record<string, string> = { button: "button", a: "link", img: "picture", picture: "picture", video: "video", canvas: "canvas", input: "field", textarea: "field", select: "field", svg: "icon", nav: "nav", header: "header", footer: "footer", main: "main", section: "section", article: "article", aside: "side", form: "form", ul: "list", ol: "list", li: "item", table: "table", tr: "row", td: "cell", th: "cell", label: "label", hr: "line", p: "text", strong: "strong", figure: "figure", figcaption: "caption" };
/** What an element with no name of its own is: a button with words in it is a "button", never its words. */
function role(n: DNode): string {
  if (/^h[1-6]$/.test(n.tag)) return "title";
  if (ROLES[n.tag]) return ROLES[n.tag]!;
  if (isTextNode(n)) return "text";
  return kebab(layerName({ ...n, name: undefined, from: undefined })) || "box";
}

// ── Components ──

const starters = new Map<string, DNode[]>();
/** How a free component looks before anyone changed it: what differs from that is what they changed. */
function drawnAs(slug: string): DNode[] {
  if (!starters.has(slug)) starters.set(slug, STARTERS.filter((s) => s.component?.slug === slug).map(makeStarter));
  return starters.get(slug)!;
}
const PLACES = /^(flex|flex-(grow|shrink|basis)|align-self|justify-self|place-self|order|grid-(area|row|column).*|margin.*|position|inset.*|top|right|bottom|left|z-index)$/;
/** The styles of a component that are about where it stands; how it looks is its own. */
const placing = (s: Style): Style => Object.fromEntries(Object.entries(s).filter(([k, v]) => PLACES.test(k) || (k === "width" && v.endsWith("%"))));
const HOLDS = /^(Card|Dialog|Modal|Sheet|Panel|Popover|Drawer|Container|Section|Box|Stack|Row|Column|Grid|Layout|Form|FormField|Alert|Callout|Link)$/;

const say = (n: DNode | undefined) => (n ? textOf(n).replace(/\s+/g, " ").trim() : "");
function find(n: DNode, ok: (n: DNode) => boolean): DNode | undefined {
  let hit: DNode | undefined;
  walk(n, (x) => (hit ? false : ok(x) ? void (hit = x) : undefined));
  return hit;
}
function all(n: DNode, ok: (n: DNode) => boolean): DNode[] {
  const out: DNode[] = [];
  walk(n, (x) => void (ok(x) && out.push(x)));
  return out;
}
const said = (n: DNode) => all(n, isTextNode).map(say).filter(Boolean);
/** Plain data as it is written in code. */
const literal = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(literal).join(", ")}]` : v && typeof v === "object" ? `{ ${Object.entries(v).map(([k, x]) => `${k}: ${literal(x)}`).join(", ")} }` : typeof v === "string" ? quoted(v) : String(v);
const code = (v: unknown): { code: string } => ({ code: literal(v) });
interface Use {
  props?: [string, Prop | undefined | false | ""][];
  /** What goes between its tags; without it, nothing does. */
  kids?: DNode[];
  /** Its own attributes that are already said by the props. */
  drop?: string[];
}
const options = (n: DNode, on: string): Use["props"] => {
  const list = all(n, (x) => x.tag === "button");
  const value = (x: DNode) => kebab(say(x)) || "option";
  return [["options", code(list.map((x) => ({ value: value(x), label: say(x) })))], ["defaultValue", ((x) => x && value(x))(list.find((x) => x.attrs[on] === "true"))]];
};
const field = (n: DNode): Use => {
  const at = find(n, (x) => x.tag === "input" || x.tag === "textarea");
  const [label, hint] = said(n);
  const type = at?.attrs.type;
  return { props: [["label", label], ["hint", hint], ["type", type !== "text" && type], ["placeholder", at?.attrs.placeholder], ["defaultValue", at?.attrs.value], ["disabled", !!at && "disabled" in at.attrs]] };
};
const tick = (n: DNode): Use => ({ props: [["label", say(n)], ["defaultChecked", !!find(n, (x) => x.attrs["aria-checked"] === "true")]], drop: ["role", "aria-checked", "aria-label"] });
/** How each of affectUI's components is written, from its picture. One that isn't here is written with nothing but what it says. */
const AFFECT: Record<string, (n: DNode) => Use> = {
  button: (n) => ({ props: [["variant", /^(secondary|ghost|destructive)/i.exec(n.name ?? "")?.[1]!.toLowerCase()]], kids: n.children, drop: n.attrs.type === "button" ? ["type"] : [] }),
  "icon-button": (n) => ({ props: [["label", n.attrs["aria-label"] || say(n) || "Button"], ["variant", "secondary"], ["icon", ((x) => x && { node: plan({ ...x, style: {} }, { parts: null }) })(find(n, (x) => x.tag === "svg"))]], drop: ["aria-label", "type"] }),
  "text-field": field,
  "text-area": field,
  select: (n) => {
    const now = say(find(n, (x) => x.tag === "button"));
    return { props: [["label", said(n).find((t) => t !== now)], ["options", code([{ value: kebab(now) || "one", label: now }])], ["defaultValue", kebab(now) || "one"]] };
  },
  checkbox: tick,
  switch: tick,
  "segmented-control": (n) => ({ props: [...(n.attrs.role === "tablist" ? ([["kind", "tabs"], ["variant", "underline"]] as [string, Prop][]) : []), ...options(n, n.attrs.role === "tablist" ? "aria-selected" : "aria-checked")!], drop: ["role"] }),
  badge: (n) => ({ props: [["dot", n.children.some((c) => c.tag !== "#text" && !textOf(c) && c.tag !== "svg")]], kids: [{ ...n, tag: "#text", text: say(n), children: [] }] }),
  avatar: (n) => ({ props: [["name", n.attrs["aria-label"] || say(n)]], drop: ["role", "aria-label"] }),
  card: (n) => ({ kids: n.children }),
  breadcrumb: (n) => ({ props: [["items", code(all(n, (x) => x.tag === "a" || "aria-current" in x.attrs).map((x) => ({ label: say(x), ...(x.attrs.href ? { href: x.attrs.href } : {}) })))]] }),
  "empty-state": (n) => {
    const [title, text] = said(n);
    return { props: [["title", title], ["text", text]] };
  },
};

interface Parts {
  /** By what they are called in the code. */
  taken: Map<string, Part>;
  own: string;
}
function partFor(n: DNode, parts: Parts): Part {
  const from = n.from!;
  const [head = "", ...rest] = from.name.split(".");
  const plain = /^[A-Za-z_$][\w$]*$/;
  // What a file calls it is what is imported; a small letter would be read as an HTML tag, so it gets a name of its own here.
  const name = plain.test(head) ? head : pascal(head) || "Part";
  const called = rest.length || !/^[a-z]/.test(name) ? name : pascal(name);
  const path =
    from.from === "affectui"
      ? `@/components/ui/${from.slug}-clean`
      : from.file
        ? `@/${from.file.replace(/^(.*\/)?src\/|^\.\//, "").replace(/\.[cm]?[jt]sx?$/, "").replace(/\/index$/, "")}`
        : `@/components/${name}`;
  let as = called === parts.own ? `Ui${called}` : called;
  for (let i = 2; parts.taken.has(as) && (parts.taken.get(as)!.path !== path || parts.taken.get(as)!.name !== name); i++) as = `${called}${i}`;
  const part: Part = { tag: [as, ...rest.map((r) => (plain.test(r) ? r : pascal(r) || "Part"))].join("."), name, path, ...(as === name ? {} : { as }), ...(from.file ? { file: from.file } : {}), ...(from.slug ? { install: affectInstall(from.slug) } : {}) };
  if (!parts.taken.has(as)) parts.taken.set(as, part);
  return { ...part };
}

/** The elements that can be disabled. */
const FORM = new Set(["button", "input", "select", "textarea", "fieldset", "option", "optgroup"]);
/** What passes down to what is in an element, as far as it goes here. */
const PASSED = ["color", "font-family", "font-size", "font-weight", "font-style", "line-height"];
/** Elements a browser gives nothing of its own of these, so what is around them comes through. */
const PLAIN = /^(div|span|p|label|section|article|header|footer|nav|main|aside|form|ul|ol|li|dl|dt|dd|figure|figcaption|a|svg|g)$/;
/**
 * Styles without those an element has from around it anyway: a font said on a card needn't be said again on everything in it.
 * `inside` is what it passes on. What changes with a state of an element is still said on what is in it, or it would change along.
 */
function ownStyle(n: DNode, around: Style, reset: boolean): { style: Style; inside: Style } {
  const inside = { ...around };
  const drop = new Set<string>();
  for (const k of PASSED) {
    const v = n.style[k];
    const given = n.tag === "a" && k === "color";
    if (v !== undefined && v === around[k] && !n.style.font && !/[\d.]e[mx]\b|%/.test(v) && (PLAIN.test(n.tag) ? !given : reset && k !== "color" && FORM.has(n.tag))) drop.add(k);
    if (v !== undefined) inside[k] = v;
    else if (n.style.font || !PLAIN.test(n.tag) || given) delete inside[k];
    if (STATE_NAMES.some((s) => n.states?.[s]?.[k] !== undefined || n.states?.[s]?.font !== undefined)) delete inside[k];
  }
  return { style: drop.size ? Object.fromEntries(Object.entries(n.style).filter(([k]) => !drop.has(k))) : n.style, inside };
}

/**
 * The tree as it is written. `parts`: null draws a component as the markup it is, for a page that can't bring one in. `look`: a
 * project's component is written with how it was drawn too, for a coding tool that can read the component and see what differs.
 */
function plan(n: DNode, o: { parts: Parts | null; look?: boolean; reset?: boolean }, around: Style = {}): Out {
  if (n.tag === "#text") return { n, tag: "#text", props: [], style: {}, states: {}, kids: [], text: n.text ?? "", cls: "" };
  if (n.fx?.off) n = (({ fx: _, ...rest }) => rest)(n);
  const shown = (list: DNode[], inside: Style = {}) => {
    const kids: Out[] = [];
    for (const c of list) {
      const had = kids.at(-1);
      // Two pieces of text beside each other are one: on lines of their own a space would come between them.
      if (c.tag === "#text" && had?.text !== undefined) had.text += c.text ?? "";
      else if (!c.hidden) kids.push(plan(c, o, inside));
    }
    return kids;
  };
  const props = (drop: string[] = []): [string, Prop][] => Object.entries(n.attrs).filter(([k]) => !drop.includes(k));
  // A canvas goes behind what is in an element, and a component's insides can't be reached: with an effect it is drawn.
  if (!n.from || !o.parts || n.fx) {
    const { style, inside } = ownStyle(n, around, !!o.reset);
    const kids = shown(n.children, inside);
    if (!/flex|grid/.test(n.style.display ?? "")) for (const k of kids) k.inLine = true;
    lend(n, kids);
    return { n, tag: n.tag, props: [...props(), ...(n.fx ? ([["data-fx", JSON.stringify(n.fx)]] as [string, Prop][]) : []), ...inView(n)], style, states: n.states ?? {}, ...(n.motion ? { motion: n.motion } : {}), kids, cls: "" };
  }
  const part = partFor(n, o.parts);
  const out: Out = { n, tag: part.tag, props: [], style: placing(n.style), states: {}, ...(n.motion ? { motion: n.motion } : {}), kids: [], cls: "", part };
  if (n.from.from === "affectui") {
    const slug = n.from.slug!;
    const use = AFFECT[slug]?.(n) ?? {};
    out.props = [...(use.props ?? []).flatMap(([k, v]): [string, Prop][] => (v ? [[k, v]] : [])), ...props([...(use.drop ?? []), "role", "aria-hidden"])];
    if (use.kids) out.kids = shown(use.kids);
    else if (!use.props) out.says = said(n).join(" · ");
    // What was changed on it, against the look it came with: the nearest of them when it comes in several.
    const changed = drawnAs(slug).map((was) => {
      const style = Object.fromEntries(Object.entries(n.style).filter(([k, v]) => was.style[k] !== v));
      const states = Object.fromEntries(STATE_NAMES.flatMap((s) => (n.states?.[s] && JSON.stringify(n.states[s]) !== JSON.stringify(was.states?.[s]) ? [[s, n.states[s]!]] : [])));
      return { style, states };
    });
    const least = changed.sort((a, b) => Object.keys(a.style).length - Object.keys(b.style).length)[0];
    if (least) Object.assign(out, least);
    return out;
  }
  // Before anything has read the project's component it is a box with its name and file on it, which it doesn't say itself.
  const file = n.from.file?.split("/").pop() ?? "";
  const undrawn = textOf(n) === `${n.from.name}${file}`;
  out.props = props(n.attrs.type === "button" && n.tag === "button" ? ["type"] : []);
  const simple = n.children.every((c) => c.tag === "#text" || c.tag === "svg" || isTextNode(c));
  if (undrawn) return out;
  if (o.look) Object.assign(out, { style: n.style, states: n.states ?? {} });
  if (isTextNode(n) || (simple && n.children.length < 4) || HOLDS.test(n.from.name) || find(n, (x) => x !== n && !!x.from)) out.kids = shown(n.children);
  else out.says = said(n).join(" · ");
  lend(n, out.kids);
  return out;
}
/** Those in it that come in one after another, each with its turn. */
function lend(n: DNode, kids: Out[]): void {
  const turns = new Map(lentTo(n)?.map((t) => [t.node.id, t.lent]));
  if (turns.size) for (const k of kids) if (k.text === undefined) k.lent = turns.get(k.n.id) ?? null;
}
/** What waits until it is seen says so, for the script that holds it back. */
const inView = (n: DNode): [string, Prop][] => (n.motion?.view && n.motion.enter ? [["data-in-view", n.motion.each ? "each" : ""]] : []);

// ── CSS ──

const BOXES = ["padding", "margin", "border-radius", "border-width", "border-style", "border-color", "inset", "gap", "overflow"];
/** Four sides said one by one as the one line they make, when nothing else says anything of them. */
export function tidyStyle(style: Style): Style {
  let out = style;
  const join = (into: string, value: (parts: string[]) => string | null) => {
    const names = into === "border" ? ["border-width", "border-style", "border-color"] : atomsOf(into);
    if (!names.every((k) => Object.hasOwn(out, k))) return;
    const near = Object.keys(out).filter((k) => k !== into && !names.includes(k) && atomsOf(k).some((a) => atomsOf(into).includes(a)));
    const v = near.length || Object.hasOwn(out, into) ? null : value(names.map((k) => out[k]!));
    if (v === null) return;
    let put = false;
    out = Object.fromEntries(Object.entries(out).flatMap(([k, x]) => (!names.includes(k) ? [[k, x]] : put ? [] : ((put = true), [[into, v]]))));
  };
  for (const b of BOXES)
    join(b, (p) => {
      if (p.some((v) => /[\s/!]/.test(v.replace(/\([^)]*\)/g, "")))) return null;
      const [t, r, bo = t, l = r] = p as [string, string, string?, string?];
      if (p.length === 2) return t === r ? t : `${t} ${r}`;
      return t === r && r === bo && bo === l ? t : t === bo && r === l ? `${t} ${r}` : r === l ? `${t} ${r} ${bo}` : `${t} ${r} ${bo} ${l}`;
    });
  join("border", (p) => (p.some((v) => /\s/.test(v.replace(/\([^)]*\)/g, ""))) ? null : p.join(" ")));
  // A row is what flex is without being told.
  if (out["flex-direction"] !== "row" || !/flex/.test(out.display ?? "")) return out;
  const { "flex-direction": _, ...rest } = out;
  return rest;
}
const pseudo = (s: StateName, tag: string) => (s === "hover" ? ":hover" : s === "pressed" ? ":active" : s === "focus" ? ":focus-visible" : FORM.has(tag) ? ":disabled" : '[aria-disabled="true"]');
/** A state's own styles with what the motion does in it: what was set by hand wins. */
function stateStyle(o: Out, s: StateName): Style {
  return tidyStyle(patchStyle(stateMove(o.n, s), o.states[s] ?? {}));
}
/** What changes between its states, and so what moves there; null when nothing does, or when the design says it itself. */
function transition(o: Out): { props: string[]; time: string; timing: ReturnType<typeof restTiming> } | null {
  if (saysTransition(o.style)) return null;
  const props = [...new Set(STATE_NAMES.flatMap((s) => Object.keys(stateStyle(o, s))))].filter((p) => !/^(cursor|pointer-events|outline.*|text-decoration.*|display|transition.*)$/.test(p));
  const timing = restTiming(o.motion);
  return props.length ? { props: props.length > 4 ? ["all"] : props, time: timeCss(timing), timing } : null;
}
/** What an element runs by itself. What its own style says it runs is instead of that. */
const plays = (o: Out, lent: Lent | null = null): Anim[] => (o.style.animation || o.style["animation-name"] ? [] : animsOf(o.motion, o.n.style, lent));
/** What repeats is on top of what a state does, so in a state those styles have to say that they count. */
const over = (o: Out, st: Style): Set<string> => ((to) => new Set(Object.keys(st).filter((k) => to && k in to)))(o.motion?.loop && plays(o).at(-1)?.frames.to);
/** What asks to be calm when somebody asked for less motion. */
const restless = (o: Out, t: unknown): boolean => !!t || !!plays(o).length || [o.style, ...Object.values(o.states)].some((s) => Object.keys(s ?? {}).some((k) => /^(transition|animation)/.test(k)));
/** The children that take turns, by where each is among what it is in: a moving fill puts its canvas before them. */
const turnsOf = (o: Out): { at: number; kid: Out; anims: Anim[] }[] => o.kids.filter((k) => k.text === undefined).flatMap((kid, i) => (kid.lent ? [{ at: i + (o.n.fx ? 2 : 1), kid, anims: plays(kid, kid.lent) }] : [])).filter((t) => t.anims.length);
const flatten = (o: Out): Out[] => (o.text !== undefined ? [] : [o, ...o.props.flatMap(([, v]) => (typeof v === "object" && "node" in v ? flatten(v.node) : [])), ...o.kids.flatMap(flatten)]);

interface Rule {
  on: string[];
  style: Style;
}
interface Sheet {
  rules: Rule[];
  keyframes: Map<string, Frames>;
  /** Classes that move, for people who asked for less of it. */
  moving: string[];
}
/**
 * Gives every element that has styles a class, and writes their rules. Elements of one name that look the same share a class;
 * ones that look the same under other names share the rule. `roots`: the outermost of each, and what it is called.
 */
function classes(roots: { out: Out; name: string }[], prefix: string): Sheet {
  const list = roots.flatMap((r) => flatten(r.out));
  const top = new Map(roots.map((r) => [r.out, r.name]));
  const keyOf = (o: Out) => JSON.stringify([Object.entries(o.style), STATE_NAMES.map((s) => o.states[s] && Object.entries(o.states[s]!)), o.motion, turnsOf(o).map((t) => [t.at, t.anims])]);
  const alike = new Map<string, Out[]>();
  for (const o of list) {
    if (!Object.keys(o.style).length && !o.motion && !Object.keys(o.states).length) continue;
    const key = keyOf(o);
    if (!alike.has(key)) alike.set(key, []);
    alike.get(key)!.push(o);
  }
  const base = (o: Out) => top.get(o) ?? ((o.n.name && kebab(o.n.name)) || (o.part ? kebab(o.part.name) : role(o.n)));
  const full = (b: string) => (!prefix || b === prefix || b.startsWith(`${prefix}-`) ? b : `${prefix}-${b}`);
  const taken = new Set<string>();
  const sheet: Sheet = { rules: [], keyframes: new Map(), moving: [] };
  const run = (anims: Anim[]) => anims.map((a) => `${framed(sheet.keyframes, prefix, a)} ${a.how}`).join(", ");
  for (const same of alike.values()) {
    const one = same[0]!;
    const names = new Set(same.map(base));
    // Ten rows with ten names and one look are ten of one thing.
    const kind = names.size > 3 && same.every((o) => role(o.n) === role(one.n)) ? role(one.n) : null;
    const made = new Map<string, string>();
    for (const o of same) {
      const b = kind ?? base(o);
      let c = made.get(b);
      if (!c) {
        c = full(b);
        for (let i = 2; taken.has(c); i++) c = `${full(b)}-${i}`;
        taken.add(c);
        made.set(b, c);
      }
      o.cls = c;
    }
    const on = [...made.values()].map((c) => `.${c}`);
    const style: Style = { ...tidyStyle(one.style) };
    const t = transition(one);
    if (t) {
      style.transition = `${t.props.length === 1 ? `${t.props[0]} ` : ""}${t.time}`;
      if (t.props.length > 1) style["transition-property"] = t.props.join(", ");
    }
    const anims = plays(one);
    if (anims.length) style.animation = run(anims);
    if (restless(one, t)) sheet.moving.push(...on);
    if (Object.keys(style).length) sheet.rules.push({ on, style });
    for (const s of STATE_NAMES) {
      const st = stateStyle(one, s);
      const top = over(one, st);
      for (const k of top) st[k] += " !important";
      if (Object.keys(st).length) sheet.rules.push({ on: [...new Set(same.map((o) => `.${o.cls}${pseudo(s, o.n.tag)}`))], style: st });
    }
    // One rule for all of them and only their turns apart, when they come in alike; otherwise each has its own.
    const turns = turnsOf(one);
    if (!turns.length) continue;
    const each = ` > ${one.n.fx ? ":not(canvas)" : "*"}`;
    const alike = turns.every((t) => t.anims.length === 1 && t.anims[0]!.name === turns[0]!.anims[0]!.name && t.anims[0]!.plain) && turns.length === one.kids.filter((k) => k.text === undefined).length;
    if (alike) sheet.rules.push({ on: on.map((c) => c + each), style: { animation: run(turns[0]!.anims) } });
    for (const t of alike ? turns.slice(1) : turns) sheet.rules.push({ on: on.map((c) => `${c} > :nth-child(${t.at})`), style: alike ? { "animation-delay": `${t.kid.lent!.delay}ms` } : { animation: run(t.anims) } });
    sheet.moving.push(...(alike ? on.map((c) => c + each) : turns.flatMap((t) => on.map((c) => `${c} > :nth-child(${t.at})`))));
  }
  return sheet;
}
/** The name of an animation's frames in the code: after its move, and a number when another of that name moves differently. */
function framed(all: Map<string, Frames>, prefix: string, a: Anim): string {
  const base = `${prefix || "design"}-${a.name}`;
  let name = base;
  for (let i = 2; all.has(name) && JSON.stringify(all.get(name)) !== JSON.stringify(a.frames); i++) name = `${base}-${i}`;
  all.set(name, a.frames);
  return name;
}
function writeCss(sheet: Sheet, value: (v: string) => string, lean = false): string {
  const body = (s: Style) => Object.entries(s).map(([k, v]) => `${k}: ${value(v)};`);
  const out = withMarkers(sheet.rules).map((r) => (lean ? `${r.on.join(", ")} { ${body(r.style).join(" ")} }` : `${r.on.join(",\n")} {\n${body(r.style).map((l) => `  ${l}`).join("\n")}\n}`));
  for (const [name, frames] of sheet.keyframes) {
    const at = (["from", "to"] as const).flatMap((k) => (frames[k] ? [[k, body(frames[k]!)] as const] : []));
    out.push(lean ? `@keyframes ${name} { ${at.map(([k, b]) => `${k} { ${b.join(" ")} }`).join(" ")} }` : `@keyframes ${name} {\n${at.map(([k, b]) => `  ${k} {\n${b.map((l) => `    ${l}`).join("\n")}\n  }`).join("\n")}\n}`);
  }
  if (sheet.moving.length) out.push(lean ? `@media (prefers-reduced-motion: reduce) { ${sheet.moving.join(", ")} { animation: none; transition: none; } }` : `@media (prefers-reduced-motion: reduce) {\n  ${sheet.moving.join(",\n  ")} {\n    animation: none;\n    transition: none;\n  }\n}`);
  return out.join(lean ? "\n" : "\n\n");
}

// ── Markup ──

const JSX_NAMES: Record<string, string> = Object.fromEntries(
  "accessKey allowFullScreen autoCapitalize autoComplete autoCorrect autoFocus autoPlay cellPadding cellSpacing charSet classID colSpan contentEditable contextMenu controlsList crossOrigin dateTime encType enterKeyHint fetchPriority formEncType formMethod formNoValidate formTarget frameBorder hrefLang httpEquiv inputMode itemID itemProp itemRef itemScope itemType keyParams keyType marginHeight marginWidth maxLength mediaGroup minLength noModule noValidate playsInline popoverTarget popoverTargetAction radioGroup readOnly referrerPolicy rowSpan spellCheck srcDoc srcLang srcSet tabIndex useMap"
    .split(" ")
    .map((n) => [n.toLowerCase(), n]),
);
Object.assign(JSX_NAMES, { class: "className", classname: "className", for: "htmlFor", htmlfor: "htmlFor", "accept-charset": "acceptCharset", "http-equiv": "httpEquiv" });
const BOOLEAN = new Set("allowfullscreen async autofocus autoplay checked controls default defaultchecked defer disabled formnovalidate hidden inert ismap itemscope loop multiple muted nomodule novalidate open playsinline readonly required reversed selected".split(" "));
const NUMBER = new Set("colspan rowspan cols rows size span start tabindex maxlength minlength".split(" "));
function jsxName(name: string): string {
  const l = name.toLowerCase();
  if (/^(data|aria)-/.test(l)) return l;
  if (JSX_NAMES[l]) return JSX_NAMES[l]!;
  return name.replace(/[-:]([a-zA-Z])/g, (_, c: string) => c.toUpperCase());
}
/** A string as code: what can't be seen in it (a space that doesn't break) is written so that it can. */
const quoted = (s: string) => JSON.stringify(s).replace(/[\u00a0\u2028\u2029\u200b-\u200f\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const commented = (s: string) => s.replace(/\*\//g, "* /").replace(/-->/g, "-- >");

interface Writer {
  jsx: boolean;
  /** As few characters as it can be read with, for a coding tool. */
  lean: boolean;
  /** Inside something whose line breaks show: nothing is put on a line of its own. */
  flat?: boolean;
  value: (v: string) => string;
  /** The class an element gets. */
  cls: (o: Out) => string;
}
function attribute(name: string, v: Prop, tag: string, w: Writer, depth = 0): string {
  const own = /^[A-Z]/.test(tag);
  if (v === true) return ` ${name}`;
  if (typeof v === "object" && "code" in v) return ` ${name}={${v.code}}`;
  if (typeof v === "object") {
    const drawn = write(v.node, w, depth + 2);
    const pad = "  ".repeat(depth + 1);
    return drawn.includes("\n") ? ` ${name}={\n${pad}  ${drawn}\n${pad}}` : ` ${name}={${drawn}}`;
  }
  const l = name.toLowerCase();
  const value = w.value(v);
  // In HTML a boolean is on by being there, whatever it is given.
  if (BOOLEAN.has(l)) return ` ${w.jsx ? jsxName(name) : name}`;
  if (!w.jsx) return value === "" ? ` ${name}` : value.includes('"') && !value.includes("'") ? ` ${name}='${escapeHtml(value)}'` : ` ${name}="${escapeHtml(value).replace(/"/g, "&quot;")}"`;
  const n = own && !/^(class|for)$/.test(l) && !/-/.test(name) && !JSX_NAMES[l] ? name : jsxName(name);
  if (NUMBER.has(l) && /^-?\d+$/.test(value)) return ` ${n}={${Number(value)}}`;
  if (/[&\n\r\u00a0\u2028\u2029]/.test(value) || (value.includes('"') && value.includes("'"))) return ` ${n}={${quoted(value)}}`;
  return value.includes('"') ? ` ${n}='${value}'` : ` ${n}="${value}"`;
}
function attributes(o: Out, w: Writer, depth: number): string[] {
  const cls = [w.cls(o), o.part ? "" : (o.n.attrs.class ?? "")].filter(Boolean).join(" ");
  const list: string[] = cls ? [attribute("class", cls, o.tag, { ...w, value: (v) => v })] : [];
  const button = /^(button|submit|reset|checkbox|radio|hidden|image)$/.test(o.n.attrs.type ?? "");
  for (const [name, v] of o.props) {
    let k = name;
    const l = name.toLowerCase();
    // JSX has no name with a dot in it, and "class" is said above.
    if (l === "class" || (w.jsx && !/^[a-zA-Z_][\w-]*(:[a-zA-Z_][\w-]*)?$/.test(name))) continue;
    // React keeps a field at `value` and a box at `checked`; a picture of one only says how it starts.
    if (w.jsx && !o.part && o.tag === "input" && l === "value" && !button) k = "defaultValue";
    if (w.jsx && !o.part && l === "checked") k = "defaultChecked";
    if (w.jsx && o.tag === "option" && l === "selected") continue;
    list.push(attribute(k, v, o.tag, w, depth));
  }
  if (w.jsx && o.tag === "textarea" && textOf(o.n)) list.push(` defaultValue={${quoted(textOf(o.n))}}`);
  if (w.jsx && o.tag === "select") {
    const on = find(o.n, (x) => x.tag === "option" && "selected" in x.attrs);
    if (on) list.push(attribute("defaultValue", on.attrs.value ?? say(on), o.tag, w));
  }
  return list;
}
/** Words in markup. In JSX a brace or an arrow is code, and a break or a run of spaces would be lost, so those are given as a string. */
function wording(t: string, w: Writer): string {
  if (!w.jsx) return escapeHtml(t).replace(/\u00a0/g, "&nbsp;");
  if (/[{}<>\n\r\t\u2028\u2029]| {2}|&[#\w]+;/.test(t)) return `{${quoted(t)}}`;
  return t.replace(/\u00a0/g, "&nbsp;");
}
const INLINE = new Set("a abbr b br button code em i img input kbd label mark q s select small span strong sub sup svg textarea time u".split(" "));
/** SVG that holds nothing closes itself. */
const SHAPE = /^(path|circle|rect|line|polyline|polygon|ellipse|use|stop|image|animate|animateTransform|animateMotion)$/;
const WIDE = 100;
function write(o: Out, w: Writer, depth: number): string {
  if (o.text !== undefined) return wording(o.text, w);
  const pad = "  ".repeat(depth);
  const at = attributes(o, w, depth);
  let head = `<${o.tag}${at.join("")}`;
  const broken = !w.lean && at.length > 1 && (pad.length + head.length > 120 || head.includes("\n"));
  if (broken) head = `<${o.tag}\n${at.map((a) => `${pad}  ${a.slice(1)}`).join("\n")}\n${pad}`;
  const own = !!o.part;
  if (o.says) {
    const s = commented(o.says).slice(0, 200);
    return w.jsx ? `${head}>{/* ${s} */}</${o.tag}>` : `${head}><!-- ${s} --></${o.tag}>`;
  }
  if (!o.kids.length || (w.jsx && o.tag === "textarea")) {
    if (w.jsx || own) return `${head}${broken ? "/>" : " />"}`;
    return VOID.has(o.tag) ? `${head}>` : SHAPE.test(o.tag) ? `${head}/>` : `${head}></${o.tag}>`;
  }
  const kept = !!w.flat || o.tag === "pre" || o.tag === "textarea" || /^(pre|break-spaces)/.test(o.n.style["white-space"] ?? "");
  const kids = o.kids.map((k) => write(k, kept ? { ...w, flat: true } : w, depth + 1));
  const text = o.kids.some((k) => k.text !== undefined);
  // HTML leaves out a break right after <pre>, so one that is meant is written twice.
  const line = `${head}>${!w.jsx && /^(pre|textarea)$/.test(o.tag) && kids[0]!.startsWith("\n") ? "\n" : ""}${kids.join("")}</${o.tag}>`;
  const long = kids.some((k) => k.includes("\n")) || pad.length + line.length > WIDE;
  if (o.kids.length === 1 && text) return broken && w.jsx && !kept && kids[0] === kids[0]!.trim() ? `${head}>\n${pad}  ${kids[0]}\n${pad}</${o.tag}>` : line;
  if (kept || (text && !long)) return line;
  // In HTML a break between two pieces of a line of words shows as a space; laid out by flex or grid, or as blocks, it doesn't.
  if (!w.jsx && !/flex|grid/.test(o.n.style.display ?? "") && o.kids.some((k) => k.text !== undefined || INLINE.has(k.tag))) return line;
  const inner = kids.flatMap((k, i) => {
    const t = o.kids[i]!.text;
    if (t === undefined || k.startsWith("{") || !w.jsx) return [k.trim() ? (t === undefined ? k : k.trim()) : ""].filter(Boolean);
    // A line's own ends are dropped in JSX, so a space there is said.
    return [t === t.trim() ? k : `{${quoted(t)}}`];
  });
  return `${head}>\n${inner.map((k) => `${pad}  ${k}`).join("\n")}\n${pad}</${o.tag}>`;
}

// ── Pictures and tokens ──

const kindOf = (data: string | undefined) => (/^data:image\/(\w+)/.exec(data ?? "")?.[1] ?? "png").replace("jpeg", "jpg").replace(/^svg$/, "svg");
/** A design's own pictures by where they would be: in the page itself for one that stands alone, otherwise a file beside the app. */
const pictures = (assets: DesignAssets | undefined, inside: boolean) => (v: string) => (v.includes("asset:") ? v.replace(/asset:([a-z0-9]+)/g, (_, id: string) => (inside && assets?.[id] && withoutOrigin(assets[id]!)) || `/pictures/${id}.${kindOf(assets?.[id])}`) : v);
/** The tokens some text names, and the ones those are made of. */
function tokensIn(text: string, tokens: readonly DesignToken[]): DesignToken[] {
  const by = new Map(tokens.map((t) => [t.name, t]));
  const out = new Map<string, DesignToken>();
  const look = (s: string) => {
    for (const m of s.matchAll(/var\(\s*(--[\w-]+)/g)) {
      const t = by.get(m[1]!);
      if (!t || out.has(t.name) || !isStyleValue(t.value)) continue;
      out.set(t.name, t);
      look(t.value);
    }
  };
  look(text);
  return [...out.values()];
}
const moves = (n: DNode) => !!find(n, (x) => !!x.fx && !x.fx.off && !x.hidden);
const waits = (n: DNode) => !!find(n, (x) => !!inView(x).length && !x.hidden);

// ── Tailwind ──

const NAMED: Record<string, Record<string, string>> = {
  display: { flex: "flex", "inline-flex": "inline-flex", grid: "grid", "inline-grid": "inline-grid", block: "block", "inline-block": "inline-block", inline: "inline", none: "hidden", contents: "contents", "flow-root": "flow-root", table: "table" },
  "flex-direction": { row: "flex-row", column: "flex-col", "row-reverse": "flex-row-reverse", "column-reverse": "flex-col-reverse" },
  "flex-wrap": { wrap: "flex-wrap", nowrap: "flex-nowrap", "wrap-reverse": "flex-wrap-reverse" },
  "justify-content": { "flex-start": "justify-start", "flex-end": "justify-end", center: "justify-center", "space-between": "justify-between", "space-around": "justify-around", "space-evenly": "justify-evenly", stretch: "justify-stretch", normal: "justify-normal" },
  "align-items": { "flex-start": "items-start", "flex-end": "items-end", center: "items-center", stretch: "items-stretch", baseline: "items-baseline" },
  "align-self": { auto: "self-auto", "flex-start": "self-start", "flex-end": "self-end", center: "self-center", stretch: "self-stretch", baseline: "self-baseline" },
  "align-content": { "flex-start": "content-start", "flex-end": "content-end", center: "content-center", "space-between": "content-between", "space-around": "content-around", stretch: "content-stretch" },
  "justify-items": { start: "justify-items-start", end: "justify-items-end", center: "justify-items-center", stretch: "justify-items-stretch" },
  "justify-self": { auto: "justify-self-auto", start: "justify-self-start", end: "justify-self-end", center: "justify-self-center", stretch: "justify-self-stretch" },
  position: { static: "static", relative: "relative", absolute: "absolute", fixed: "fixed", sticky: "sticky" },
  "text-align": { left: "text-left", center: "text-center", right: "text-right", justify: "text-justify", start: "text-start", end: "text-end" },
  "text-transform": { uppercase: "uppercase", lowercase: "lowercase", capitalize: "capitalize", none: "normal-case" },
  "font-style": { italic: "italic", normal: "not-italic" },
  "text-decoration": { underline: "underline", "line-through": "line-through", overline: "overline", none: "no-underline" },
  "text-decoration-line": { underline: "underline", "line-through": "line-through", overline: "overline", none: "no-underline" },
  "text-overflow": { ellipsis: "text-ellipsis", clip: "text-clip" },
  "white-space": { normal: "whitespace-normal", nowrap: "whitespace-nowrap", pre: "whitespace-pre", "pre-line": "whitespace-pre-line", "pre-wrap": "whitespace-pre-wrap", "break-spaces": "whitespace-break-spaces" },
  "object-fit": { cover: "object-cover", contain: "object-contain", fill: "object-fill", none: "object-none", "scale-down": "object-scale-down" },
  "pointer-events": { none: "pointer-events-none", auto: "pointer-events-auto" },
  "user-select": { none: "select-none", text: "select-text", all: "select-all", auto: "select-auto" },
  "list-style": { none: "list-none", disc: "list-disc", decimal: "list-decimal" },
  "list-style-type": { none: "list-none", disc: "list-disc", decimal: "list-decimal" },
  "border-style": { solid: "border-solid", dashed: "border-dashed", dotted: "border-dotted", double: "border-double", none: "border-none", hidden: "border-hidden" },
  "font-weight": { 100: "font-thin", 200: "font-extralight", 300: "font-light", 400: "font-normal", normal: "font-normal", 500: "font-medium", 600: "font-semibold", 700: "font-bold", bold: "font-bold", 800: "font-extrabold", 900: "font-black" },
  visibility: { hidden: "invisible", visible: "visible", collapse: "collapse" },
  "vertical-align": { middle: "align-middle", top: "align-top", bottom: "align-bottom", baseline: "align-baseline" },
  "box-sizing": { "content-box": "box-content", "border-box": "box-border" },
  outline: { none: "outline-none" },
  "box-shadow": { none: "shadow-none" },
  resize: { none: "resize-none", vertical: "resize-y", horizontal: "resize-x", both: "resize" },
};
for (const axis of ["", "-x", "-y"]) NAMED[`overflow${axis}`] = Object.fromEntries(["auto", "hidden", "clip", "visible", "scroll"].map((v) => [v, `overflow${axis}-${v}`]));
/** Font sizes on the scale, with the line height that comes with each, in pixels. */
const TEXT: Record<number, [string, number]> = { 12: ["xs", 16], 14: ["sm", 20], 16: ["base", 24], 18: ["lg", 28], 20: ["xl", 28], 24: ["2xl", 32], 30: ["3xl", 36], 36: ["4xl", 40], 48: ["5xl", 48], 60: ["6xl", 60], 72: ["7xl", 72], 96: ["8xl", 96], 128: ["9xl", 128] };
const LEADING: Record<string, string> = { "1": "none", "1.25": "tight", "1.375": "snug", "1.5": "normal", "1.625": "relaxed", "2": "loose" };
const TRACKING: Record<string, string> = { "-0.05em": "tighter", "-0.025em": "tight", "0em": "normal", "0": "normal", "0.025em": "wide", "0.05em": "wider", "0.1em": "widest" };
const RADIUS: Record<number, string> = { 0: "none", 2: "xs", 4: "sm", 6: "md", 8: "lg", 12: "xl", 16: "2xl", 24: "3xl", 32: "4xl" };
const SPACED: Record<string, string> = { "row-gap": "gap-y", "column-gap": "gap-x", top: "top", right: "right", bottom: "bottom", left: "left", width: "w", height: "h", "min-width": "min-w", "min-height": "min-h", "max-width": "max-w", "max-height": "max-h", "flex-basis": "basis" };
const SIDE = { top: "t", right: "r", bottom: "b", left: "l" } as const;

/** Pixels, from pixels or rem at the browser's usual 16; null for anything else. */
const pixels = (v: string): number | null => {
  const m = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem)?$/.exec(v);
  return m && (m[2] || Number(m[1]) === 0) ? Number(m[1]) * (m[2] === "rem" ? 16 : 1) : null;
};
/** A value in a class name: no spaces, and an underscore that is one says so (not in a name or an address, which are left as they are). */
const inClass = (v: string) =>
  v
    .replace(/"/g, "'")
    .replace(/,\s+/g, ",")
    .replace(/url\((?:'[^']*'|[^)']*)\)|var\(\s*--[\w-]+|\s+|_/g, (m) => (m === "_" ? "\\_" : /^\s+$/.test(m) ? "_" : m.replace(/\s/g, m.startsWith("url") ? "%20" : "")));
const bracket = (v: string) => `[${inClass(v)}]`;
/** A distance: a step of the scale when it is one (every 2px, and 1px), and what it is otherwise. */
function spaced(prefix: string, v: string): string {
  const n = pixels(v);
  if (v === "auto") return `${prefix}-auto`;
  if (n !== null) {
    const a = Math.abs(n);
    const step = a === 1 ? "px" : a % 2 === 0 ? String(a / 4) : null;
    if (step) return `${n < 0 ? "-" : ""}${prefix}-${step}`;
  }
  return `${prefix}-${bracket(v)}`;
}
function sized(prefix: string, v: string): string {
  const cross = /^(min-|max-)?w$/.test(prefix) ? "vw" : "vh";
  const known: Record<string, string> = { "100%": "full", [`100${cross}`]: "screen", "100dvh": "dvh", "fit-content": "fit", "min-content": "min", "max-content": "max", "50%": "1/2", "25%": "1/4", "75%": "3/4", ...(prefix.startsWith("max-") ? { none: "none" } : {}) };
  if (prefix === "basis") for (const k of [`100${cross}`, "100dvh", "fit-content", "min-content", "max-content"]) delete known[k];
  if (cross === "vw") delete known["100dvh"];
  return known[v] ? `${prefix}-${known[v]}` : spaced(prefix, v);
}
function colored(prefix: string, v: string): string {
  const c = v.toLowerCase();
  if (/^(#fff|#ffffff|white)$/.test(c)) return `${prefix}-white`;
  if (/^(#000|#000000|black)$/.test(c)) return `${prefix}-black`;
  if (c === "transparent") return `${prefix}-transparent`;
  if (c === "currentcolor") return `${prefix}-current`;
  return `${prefix}-[${prefix === "text" && /^var\(/.test(c) ? "color:" : ""}${inClass(v)}]`;
}
function type(size: string | undefined, line: string | undefined): string[] {
  const px = size === undefined ? null : pixels(size);
  const step = px === null ? undefined : TEXT[px];
  const at = line === undefined ? null : pixels(line);
  const ratio = line !== undefined && /^[\d.]+$/.test(line) ? Number(line) : null;
  const lead = line === undefined ? "" : at !== null && at !== 0 && at % 2 === 0 ? String(at / 4) : bracket(line);
  if (size === undefined) return [`leading-${(ratio !== null && LEADING[String(ratio)]) || lead}`];
  if (line === undefined) return [`text-${/^var\(/.test(size) ? `[length:${inClass(size)}]` : bracket(size)}`];
  // The scale's sizes bring a line height along: only when it is that one is the size alone the same.
  if (step && px !== null && (at === step[1] || (ratio !== null && Math.abs(ratio * px - step[1]) < 0.01))) return [`text-${step[0]}`];
  return [`text-${step ? step[0] : /^var\(/.test(size) ? `[length:${inClass(size)}]` : bracket(size)}/${lead}`];
}
/** One element's styles as Tailwind v4 classes. `rest`: how it is at rest, where what Tailwind's own reset does needs no class. */
export function tailwindOf(from: Style, rest = true, tokens: readonly DesignToken[] = []): string[] {
  const style = tidyStyle(from);
  const out: string[] = [];
  const zero = (v: string) => pixels(v) === 0;
  const sides = (prefix: "p" | "m", v: string) => {
    const w = cssWords(v);
    if (w.length > 4 || w.includes(",") || w.includes("/")) return [`${prefix}-${bracket(v)}`];
    const [t, r = t, b = t, l = r] = w as [string, string?, string?, string?];
    if (t === r && r === b && b === l) return rest && zero(t) ? [] : [spaced(prefix, t)];
    const both = t === b && r === l;
    const list: [string, string][] = both ? [["x", r!], ["y", t]] : r === l ? [["x", r!], ["t", t], ["b", b!]] : [["t", t], ["r", r!], ["b", b!], ["l", l!]];
    return list.filter(([, x]) => !(rest && zero(x))).map(([s, x]) => spaced(`${prefix}${s}`, x));
  };
  const line = (side: "" | "t" | "r" | "b" | "l", what: "width" | "color", v: string) => {
    const prefix = side ? `border-${side}` : "border";
    if (what === "color") return [colored(prefix, v)];
    const n = pixels(v);
    if (n === 0 && rest) return [];
    return [n === 1 ? prefix : n !== null && Number.isInteger(n) ? `${prefix}-${n}` : `${prefix}-${/^var\(/.test(v) ? `[length:${inClass(v)}]` : bracket(v)}`];
  };
  const entries = Object.entries(style).flatMap(([k, v]): [string, string][] => {
    // Taken apart where each part has a class of its own.
    if (/^border(-(top|right|bottom|left))?$/.test(k) && /^(0|0px|none)$/.test(v)) return rest ? [] : [[`${k}-width`, "0"]];
    if (/^border(-(top|right|bottom|left))?$/.test(k) || k === "flex-flow") return Object.entries(partsOf(k, v) ?? { [k]: v }).filter(([p, x]) => !(p.endsWith("-color") && x === "currentcolor")) as [string, string][];
    if (k === "background") {
      const parts = partsOf(k, v);
      const only = parts && Object.keys(parts).length === 1 ? parts["background-color"] : undefined;
      // A var() alone is a colour only when it is known for one.
      return only && !(/^var\(/.test(only) && tokens.find((t) => only.includes(`${t.name})`))?.kind !== "color") ? [["background-color", only]] : [[k, v]];
    }
    return [[k, v]];
  });
  const now = Object.fromEntries(entries);
  for (const [k, v] of entries) {
    const named = NAMED[k]?.[v];
    const corner = /^border-(top|bottom)-(left|right)-radius$/.exec(k);
    const edge = /^border-(?:(top|right|bottom|left)-)?(width|color|style)$/.exec(k);
    const one = /^(padding|margin)-(top|right|bottom|left)$/.exec(k);
    if (/!\s*important$|^(inherit|initial|unset|revert|revert-layer)$/i.test(v)) out.push(`[${k}:${inClass(v)}]`);
    else if (rest && ((k === "box-sizing" && v === "border-box") || (k === "border-style" && v === "solid") || (k === "background-color" && v === "transparent"))) continue;
    else if (named) out.push(named);
    else if (k === "font-size" || k === "line-height") {
      if (k === "font-size" || !now["font-size"]) out.push(...type(now["font-size"], now["line-height"]));
    } else if (k === "padding" || k === "margin") out.push(...sides(k === "padding" ? "p" : "m", v));
    else if (one) out.push(...(rest && zero(v) ? [] : [spaced(`${one[1]![0]}${SIDE[one[2] as keyof typeof SIDE]}`, v)]));
    else if ((k === "width" || k === "height") && now.width !== undefined && now.width === now.height) k === "width" && out.push(sized("size", v).replace(/^size-screen$/, `size-${bracket(v)}`));
    else if (k === "gap") out.push(...((w) => (w.length === 2 ? [spaced("gap-y", w[0]!), spaced("gap-x", w[1]!)] : [spaced("gap", v)]))(cssWords(v)));
    else if (k === "inset" && cssWords(v).length === 1) out.push(spaced("inset", v));
    else if (SPACED[k]) out.push(sized(SPACED[k]!, v));
    else if (k === "color") out.push(colored("text", v));
    else if (k === MARKER) out.push(`marker:${colored("text", v)}`);
    else if (k === "background-color") out.push(colored("bg", v));
    else if (k === "border-radius" || corner) {
      const n = pixels(v);
      const prefix = corner ? `rounded-${corner[1]![0]}${corner[2]![0]}` : "rounded";
      out.push(`${prefix}-${n !== null && n >= 999 ? "full" : ((n !== null && RADIUS[n]) || bracket(v))}`);
    } else if (edge && edge[2] !== "style" && cssWords(v).length === 1) out.push(...line(edge[1] ? SIDE[edge[1] as keyof typeof SIDE] : "", edge[2] as "width" | "color", v));
    else if (edge && edge[2] === "style" && edge[1] && v === "solid" && rest) continue;
    else if (k === "box-shadow") out.push(`shadow-${bracket(v)}`);
    else if (k === "opacity" && /^(0|1|0?\.\d+)$/.test(v)) out.push(Number.isInteger(Math.round(Number(v) * 10_000) / 100) ? `opacity-${Math.round(Number(v) * 100)}` : `opacity-${bracket(v)}`);
    else if (k === "z-index" && /^-?\d+$/.test(v)) out.push(v.startsWith("-") ? `-z-${v.slice(1)}` : `z-${v}`);
    else if (k === "order" && /^\d+$/.test(v)) out.push(`order-${v}`);
    else if (k === "letter-spacing") out.push(`tracking-${TRACKING[v] ?? bracket(v)}`);
    else if (k === "font-weight") out.push(/^\d+$/.test(v) ? `font-${bracket(v)}` : `[font-weight:${inClass(v)}]`);
    else if (k === "flex") out.push(/^(1|1 1 0%|1 1 0)$/.test(v) ? "flex-1" : v === "none" || v === "0 0 auto" ? "flex-none" : v === "auto" || v === "1 1 auto" ? "flex-auto" : `flex-${bracket(v)}`);
    else if (k === "flex-grow" || k === "flex-shrink") out.push(/^\d+$/.test(v) ? `${k.slice(5)}${v === "1" ? "" : `-${v}`}` : `[${k}:${inClass(v)}]`);
    else if (k === "aspect-ratio") out.push(v === "1" || /^1 ?\/ ?1$/.test(v) ? "aspect-square" : `aspect-${bracket(v.replace(/\s*\/\s*/, "/"))}`);
    else if (k === "cursor" && /^[a-z-]+$/.test(v)) out.push(`cursor-${v}`);
    else if (k === "grid-template-columns" || k === "grid-template-rows") {
      const n = /^repeat\((\d+),\s*minmax\(0(?:px)?,\s*1fr\)\)$/.exec(v)?.[1];
      out.push(`grid-${k.endsWith("columns") ? "cols" : "rows"}-${n ?? (v === "none" ? "none" : bracket(v))}`);
    } else if (k === "grid-column" || k === "grid-row") {
      const n = /^span (\d+)(?: \/ span \1)?$/.exec(v)?.[1];
      const at = k === "grid-column" ? "col" : "row";
      out.push(n ? `${at}-span-${n}` : /^1 ?\/ ?-1$/.test(v) ? `${at}-span-full` : `${at}-${bracket(v)}`);
    } else out.push(`[${k}:${inClass(v)}]`);
  }
  return out;
}
/** What Tailwind's reset takes from an element that the design left to the browser, and so has to be said. */
function unreset(o: Out): Style {
  if (o.part) return {};
  const out: Style = {};
  const said = new Set(Object.keys(o.style).flatMap(atomsOf));
  const or = (prop: string, value: string) => void (atomsOf(prop).some((a) => said.has(a)) || (out[prop] = value));
  const h = /^h([1-6])$/.exec(o.tag);
  const type = o.n.attrs.type ?? "text";
  const lined = said.has("border-top-width");
  const off = "disabled" in o.n.attrs;
  // A browser rounds a control only while nobody has given it a border or a fill.
  const round = (v: string) => lined || said.has("background-color") || said.has("background-image") || or("border-radius", v);
  if (h) or("font-size", ["2em", "1.5em", "1.17em", "1em", "0.83em", "0.67em"][Number(h[1]) - 1]!), or("font-weight", "700");
  else if (o.tag === "a" && "href" in o.n.attrs) or("color", "#0000ee"), or("text-decoration-line", "underline");
  else if (o.tag === "ul" || o.tag === "ol") or("list-style-type", o.tag === "ul" ? "disc" : "decimal"), or("padding-left", "40px");
  else if (o.tag === "hr") or("margin", "8px auto"), or("border", "1px inset");
  else if (o.tag === "table") or("border-collapse", "separate"), or("border-spacing", "2px");
  else if (o.tag === "td" || o.tag === "th") or("padding", "1px");
  else if (o.tag === "button") round("3px"), or("padding", lined ? "1px 6px" : "2px 7px"), or("border", "1px solid #767676"), or("background-color", "buttonface"), or("color", off ? "rgba(16, 16, 16, 0.3)" : "buttontext");
  else if (o.tag === "textarea" || o.tag === "select" || (o.tag === "input" && !/^(checkbox|radio|range|color|file|image|hidden|button|submit|reset)$/.test(type))) round("2px"), or("padding", o.tag === "select" ? "0" : o.tag === "input" ? (lined ? "1px 2px" : "2px 3px") : "2px"), or("border", "1px solid #767676"), or("background-color", "field"), or("color", off ? "rgb(84, 84, 84)" : "fieldtext");
  else if (o.inLine && /^(img|svg|video|canvas)$/.test(o.tag)) or("display", "inline"), or("vertical-align", "baseline");
  return out;
}
const VARIANT: Record<StateName, string> = { hover: "hover", pressed: "active", focus: "focus-visible", disabled: "disabled" };
function tailwindClass(o: Out, tokens: readonly DesignToken[], frames: Map<string, Frames>): string {
  const out = tailwindOf({ ...unreset(o), ...o.style }, true, tokens);
  if (!o.part) {
    // A line is the one thing the reset gives a border, and a hint in a field is paler there than a browser's.
    if (o.tag === "hr" && pixels(styleValue(tidyStyle(o.style), "border-top-width") ?? "") === 0) out.push("border-0");
    if ("placeholder" in o.n.attrs) out.push("placeholder:text-[#757575]");
  }
  const t = transition(o);
  if (t) out.push(t.props[0] === "all" ? "transition-all" : `transition-[${t.props.join(",")}]`, `duration-${t.timing.ms}`, `ease-${bracket(easeCss(t.timing.ease).replace(/,\s/g, ","))}`, ...(t.timing.delay ? [`delay-${t.timing.delay}`] : []));
  const anims = plays(o, o.lent);
  if (anims.length) out.push(`animate-${bracket(anims.map((a) => `${framed(frames, "", a)} ${a.how.replace(/,\s/g, ",")}`).join(","))}`);
  for (const s of STATE_NAMES) {
    const v = s === "disabled" && !FORM.has(o.n.tag) ? "aria-disabled" : VARIANT[s];
    const st = stateStyle(o, s);
    const top = over(o, st);
    const on = (part: Style, mark: string) => out.push(...tailwindOf(part, false, tokens).map((c) => `${v}:${c}${mark}`));
    on(Object.fromEntries(Object.entries(st).filter(([k]) => !top.has(k))), "");
    if (top.size) on(Object.fromEntries(Object.entries(st).filter(([k]) => top.has(k))), "!");
  }
  const said = (what: RegExp) => [o.style, ...Object.values(o.states)].some((x) => Object.keys(x ?? {}).some((k) => what.test(k)));
  if (t || said(/^transition/)) out.push("motion-reduce:transition-none");
  if (anims.length || said(/^animation/)) out.push("motion-reduce:animate-none");
  return out.join(" ");
}

// ── Whole files ──

/** The letters a design is drawn in where it says nothing of its own (board-script.ts). */
const LETTERS = "16px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
/** Whether it would look different in a project that has no reset at all. */
const leans = (out: Out) =>
  flatten(out).some((o) => {
    if (o.part) return false;
    if (/^(h[1-6]|p|ul|ol|dl|dd|figure|blockquote|pre)$/.test(o.tag)) return !("margin" in o.style);
    if (/^(button|input|select|textarea)$/.test(o.tag)) return true;
    return !o.style["box-sizing"] && ("width" in o.style || "height" in o.style) && Object.keys(o.style).some((k) => /^(padding|border($|-(width|top|right|bottom|left)$))/.test(k));
  });
const FX_FILE = `// design-fx.ts\n// @ts-nocheck\n${FX_RUNTIME}\nexport {};`;
/** A component's file: what it brings in, and what it draws. */
function component(name: string, out: Out, parts: Parts, w: Writer, o: { css: boolean; fx: boolean; view: boolean }): string {
  const used = [...parts.taken.values()];
  const head = [
    `// ${name}.tsx`,
    ...[...new Set(used.flatMap((p) => p.install ?? []))].map((i) => `// ${i}`),
    ...(o.fx || o.view ? ['"use client";', 'import { useEffect } from "react";'] : []),
    ...used.map((p) => `import { ${p.name}${p.as ? ` as ${p.as}` : ""} } from "${p.path}";`),
    ...(o.css ? [`import "./${name}.css";`] : []),
  ];
  const drawn = write(out, w, 2);
  const body = out.text !== undefined ? `<>${drawn}</>` : drawn;
  const effect = [...(o.fx ? ["  useEffect(() => {", '    void import("./design-fx").then(() => (window as any).__designFx.start(document));', "  }, []);"] : []), ...(o.view ? ["  // What comes in once it is in view waits for it here.", "  useEffect(() => {", IN_VIEW.replace(/^(?=.)/gm, "    "), "  }, []);"] : [])];
  return `${head.join("\n")}\n\nexport function ${name}() {\n${effect.length ? `${effect.join("\n")}\n` : ""}  return (\n    ${body}\n  );\n}`;
}
/** The tokens it uses that are in no file of the project yet, so their names mean something there. */
function toldTokens(text: string, tokens: readonly DesignToken[]): string {
  const own = tokensIn(text, tokens).filter((t) => !t.file);
  return own.length ? `:root {\n${own.map((t) => `  ${t.name}: ${t.value};`).join("\n")}\n}` : "";
}
/** One element and what is in it, as code. `name`: the React component's name. */
export function codeOf(node: DNode, kind: CodeKind, o: { name?: string; doc: Pick<DesignDoc, "tokens">; assets?: DesignAssets }): string {
  const called = pascal(o.name ?? "") || pascal(node.name ?? node.from?.name ?? (node.tag === "#text" ? "Text" : role(node))) || "Design";
  const prefix = kebab(called);
  const [fx, view] = [moves(node), waits(node)];
  if (kind === "html") {
    const out = plan(node, { parts: null, reset: true });
    const value = pictures(o.assets, true);
    const sheet = classes([{ out, name: prefix }], prefix);
    const css = writeCss(sheet, value);
    const body = write(out, { jsx: false, lean: false, value, cls: (x) => x.cls }, 0);
    const tokens = tokensIn(css + body, o.doc.tokens).map((t) => `  ${t.name}: ${t.value};`);
    const rules = [`${BASE_CSS.replace(/\} :/g, "}\n:")}\nbody { font: ${LETTERS}; color: #000; }`, tokens.length ? `:root {\n${tokens.join("\n")}\n}` : "", css].filter(Boolean).join("\n\n");
    const run = fx ? `\n<script>\n${FX_RUNTIME}\nwindow.__designFx.start(document.body);\n</script>` : "";
    const wait = view ? `\n<script>\n// What comes in once it is in view waits for it.\n${IN_VIEW_JS}\n</script>` : "";
    return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(o.name?.trim() || layerName(node))}</title>\n<style>\n${rules}\n</style>\n</head>\n<body>\n${body}${run}${wait}\n</body>\n</html>`;
  }
  // The code of a component itself is an example of it: a Button that draws a Button would never end.
  const itself = !!node.from && !node.fx && pascal(node.from.name.split(".")[0]!) === called;
  const name = itself ? `${called}Example` : called;
  const parts: Parts = { taken: new Map(), own: name };
  const out = plan(node, { parts, reset: kind === "tailwind" });
  const value = pictures(o.assets, false);
  if (kind === "tailwind") {
    const frames = new Map<string, Frames>();
    const file = component(name, out, parts, { jsx: true, lean: false, value, cls: (x) => value(tailwindClass(x, o.doc.tokens, frames)) }, { css: false, fx, view });
    const css = [toldTokens(file, o.doc.tokens), writeCss({ rules: [], keyframes: frames, moving: [] }, value)].filter(Boolean).join("\n\n");
    return [file, css && `/* Beside @import "tailwindcss" in your CSS */\n${css}`, fx && FX_FILE].filter(Boolean).join("\n\n");
  }
  const drawn = writeCss(classes([{ out, name: prefix }], prefix), value);
  const css = [toldTokens(drawn + JSON.stringify(write(out, { jsx: true, lean: false, value, cls: () => "" }, 0)), o.doc.tokens), drawn].filter(Boolean).join("\n\n");
  return [component(name, out, parts, { jsx: true, lean: false, value, cls: (x) => x.cls }, { css: !!css, fx, view }), css && `/* ${name}.css */\n${leans(out) ? "/* Drawn with border-box sizes, no default margins, and controls in the text's own font. */\n" : ""}${css}`, fx && FX_FILE].filter(Boolean).join("\n\n");
}

// ── To a thread ──

const listed = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
/** Names said once each: "Slot (3)". */
const counted = (names: string[]) => [...new Set(names)].map((n) => ((c) => (c > 1 ? `${n} (${c})` : n))(names.filter((x) => x === n).length));
/** A fence longer than any in what it holds. */
const fenced = (lang: string, text: string) => {
  const mark = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${mark}${lang}\n${text}\n${mark}`;
};
const across = (f: DesignFrame) => (f.w && f.h ? `${f.w} × ${f.h}` : f.w ? `${f.w} wide` : f.h ? `${f.h} high` : "");
/** Looks of a component sent beside the frames, for one component and for all of them. */
const LOOKS = 8;
const ALL_LOOKS = 24;
interface Made {
  name: string;
  first: DNode;
  /** Its variants, and which choices each is for: "Size Large". */
  looks: { node: DNode; is: string }[];
}
/** The design's own components that `roots` use, however deep one is in another, by the id of each and of each variant. */
function madeOf(doc: DesignDoc, roots: DNode[]): Map<string, Made> {
  const out = new Map<string, Made>();
  if (!doc.frames.some((f) => find(f.root, (n) => !!n.main))) return out;
  const mains = new Map(doc.frames.flatMap((f) => all(f.root, (n) => !!n.main)).map((n) => [n.id, n]));
  const line = [...roots];
  for (let n = line.pop(); n; n = line.pop()) {
    for (const x of all(n, (x) => !!x.instance || !!x.main)) {
      const at = mains.get(x.instance?.main ?? x.id);
      const first = at?.main?.of ? mains.get(at.main.of) : at;
      if (!first || out.has(first.id)) continue;
      const props = first.main?.props ?? [];
      const looks = [...mains.values()].filter((v) => v.main!.of === first.id).map((v) => ({ node: v, is: props.flatMap((p) => (p.kind === "choice" && v.main!.is?.[p.id] !== undefined ? [`${p.name} ${v.main!.is[p.id]}`] : [])).join(", ") || layerName(v) }));
      const made = { name: layerName(first), first, looks };
      for (const id of [first.id, ...looks.map((l) => l.node.id)]) out.set(id, made);
      line.push(first, ...looks.map((l) => l.node));
    }
  }
  return out;
}
/** A component's settings and slots, for whoever is to give them props. */
function asks(doc: DesignDoc, m: Made): string {
  const unless = (p: PartProp) => `${worth(doc, p, p.value)} unless said`;
  const props = (m.first.main?.props ?? []).map((p) => `${p.name}: ${p.kind === "choice" ? (p.options ?? []).join(" or ") : p.kind === "toggle" ? "on or off" : p.kind === "swap" ? "which component" : "words"}, ${unless(p)}`);
  const slots = slotsOf(doc, m.first).map((s) => `${s.name}: a slot, for whatever is put in it`);
  return props.length || slots.length ? `${m.name} (${[...props, ...slots].join("; ")})` : m.name;
}
/** What a setting is worth, in words. */
const worth = (doc: DesignDoc, p: PartProp, v: PartValue): string => (typeof v === "boolean" ? (v ? "on" : "off") : p.kind === "swap" ? ((n) => (n ? layerName(n) : "none"))(nodeIn(doc, v)) : p.kind === "choice" ? v : JSON.stringify(v));
/** "Button, Size Large, Label "Book a spot"": which component an element is one of, and what this one sets. */
function isOne(doc: DesignDoc, n: DNode, made: Map<string, Made>): string {
  const m = made.get(n.instance?.main ?? n.id);
  if (!m) return "";
  const props = m.first.main?.props ?? [];
  const look = m.looks.find((l) => l.node.id === (n.instance?.main ?? n.id));
  if (!n.instance) return [m.name, look?.is ?? "the component"].join(", ");
  const own = props.flatMap((p) => ((v) => (v === undefined || (p.kind === "choice" && look) ? [] : [`${p.name} ${worth(doc, p, v)}`]))(n.instance!.values?.[p.id]));
  // Something it has of its own that no setting says: in code it is a class or a style given to this one, not a change to the component.
  return [m.name, ...(look ? [look.is] : []), ...own, ...(changedIn(doc, n).length ? ["changed here"] : [])].join(", ");
}

/**
 * The message a thread gets with a design: what to build, the real markup, its states, effects, tokens and components. `frames`: the
 * frames sent, or single elements by their id. What several frames share is written once, and so is every value.
 */
export function threadMessage(doc: DesignDoc, frames: string[], o: { note: string; pictures: number }): string {
  const sent = [...new Set(frames)].flatMap((id) => {
    const f = doc.frames.find((x) => x.id === id);
    const n = f ? f.root : nodeIn(doc, id);
    return n ? [{ name: f?.name ?? layerName(n), size: f ? across(f) : "", node: n, frame: !!f }] : [];
  });
  const note = o.note.trim();
  if (!sent.length) return note;
  // "Default" or "Frame 2" says what a frame is among the others, not what is to be built.
  const telling = (n: string | undefined) => (n && !/^(frame( \d+)?|default|design( \d+)?|untitled.*|new design)$/i.test(n.trim()) ? pascal(n) : "");
  const whole = telling(doc.name);
  // Several elements are each what is to be built, and the design is only where they are.
  const pieces = sent.length > 1 && !sent.every((s) => s.frame);
  const name = (sent.length === 1 && telling(sent[0]!.name)) || whole || telling(sent[0]!.node.name) || pascal(sent[0]!.name) || "Design";
  const parts: Parts = { taken: new Map(), own: "" };
  const prefix = kebab(name);
  // The design's own components: each look of one is sent once, unless it is in what is sent already.
  const made = madeOf(doc, sent.map((s) => s.node));
  const there = new Set(sent.flatMap((s) => all(s.node, () => true).map((n) => n.id)));
  const comps = [...new Set(made.values())];
  const more = comps.flatMap((m) => [{ node: m.first, is: "the component" }, ...m.looks].filter((l) => !there.has(l.node.id)).slice(0, LOOKS).map((l) => ({ name: `${m.name}, ${l.is}`, size: "", node: l.node })));
  const looks = more.slice(0, ALL_LOOKS);
  const drawn = [...sent, ...looks].map((s, i) => ({ ...s, out: plan(s.node, { parts, look: true, reset: true }), called: i ? kebab(`${name} ${s.name}`) : prefix }));
  if (made.size) for (const o of drawn.flatMap((d) => flatten(d.out))) if (o.n.instance || o.n.main) ((is) => is && o.props.push(["data-is", is]))(isOne(doc, o.n, made));
  // A picture is attached to be looked at; its bytes in the words would only be paid for.
  const value = (v: string) => v.replace(/data:image\/(?!svg\+xml,%3Csvg%20data-grain)[^"')\s]{200,}/g, "asset:picture");
  const sheet = classes(drawn.map((d) => ({ out: d.out, name: d.called })), prefix);
  // The reset is said in words below, so nobody needs it on every element.
  for (const r of sheet.rules) if (r.style["box-sizing"] === "border-box") delete r.style["box-sizing"];
  sheet.rules = sheet.rules.filter((r) => Object.keys(r.style).length);
  const css = writeCss(sheet, value, true);
  const w: Writer = { jsx: false, lean: true, value, cls: (x) => x.cls };
  const markup = drawn.map((d) => (drawn.length > 1 || d.size ? `<!-- ${commented([d.name, d.size].filter(Boolean).join(", "))} -->\n` : "") + write(d.out, w, 0)).join("\n\n");
  const text = `${markup}\n${css}`;
  // The project has these: their names are enough. One it doesn't have yet comes with its value.
  const named = new Map<string, string[]>();
  for (const t of tokensIn(css + markup, doc.tokens)) named.set(t.file ?? "", [...(named.get(t.file ?? "") ?? []), t.file ? t.name : `${t.name} (${t.value})`]);
  const lettered = sent.every((s) => ["font-family", "font-size", "line-height"].every((k) => styleValue(s.node.style, k) !== null || "font" in s.node.style));
  const used = [...parts.taken.values()];
  const shot = o.pictures > 1 ? "the attached pictures" : "the attached picture";
  return [
    note,
    `Build ${pieces ? listed(counted(sent.map((s) => s.name))) : name} from ${whole && (pieces || whole !== name) ? `the design "${doc.name.trim()}"` : "this design"}${pieces ? `. These are ${sent.length} parts of it, each a thing of its own` : sent.length > 1 ? `. Its frames are ${listed(sent.map((s) => s.name))}: one component in its states and sizes, unless they are plainly separate things` : ""}. Match it exactly, in this project's own way of writing components and styles.`,
    fenced("html", markup),
    css && fenced("css", css),
    `It is drawn with border-box sizes, no default margins, and controls in the text's own font${lettered ? "" : ", in 16px/1.5 Inter where nothing else is said"}.`,
    named.size > 0 && `Tokens, by name: ${[...named].map(([file, names]) => `${names.join(", ")}${file ? ` from ${file}` : ""}`).join("; ")}.`,
    used.length && `Components: ${used.map((p) => (p.install ? `<${p.as ?? p.name}> is added with \`${p.install}\` and imported from ${p.path}` : p.file ? `<${p.as ?? p.name}> is ${p.file}` : `<${p.as ?? p.name}> is the project's own`)).join("; ")}. Use them, don't rebuild them; where one looks different from its styles here, it is meant to.`,
    comps.length > 0 && `Made as components in the design, so each is one component in code: ${comps.map((m) => asks(doc, m)).join(". ")}. data-is says which component an element is one of and what it sets: it is for you to read, not to build.`,
    /asset:[a-z0-9]/.test(text) && "asset:… stands for a picture on the design board: use the project's own, or a placeholder of that size.",
    sent.some((s) => moves(s.node)) && `data-fx is a moving fill behind an element. This script draws it; run it once, then \`window.__designFx.start(document)\`:\n${fenced("js", FX_RUNTIME)}`,
    sent.some((s) => waits(s.node)) && `data-in-view marks what comes in once it is scrolled into view ("each": what is in it, one by one). This holds it back until then; do the same in the project's own way:\n${fenced("js", IN_VIEW_JS)}`,
    o.pictures > 0
      ? `When it is built, open it, take a picture, compare it with ${shot} and fix what differs. Then say what is still different, if anything.`
      : "When it is built, open it, take a picture and check it against the markup, states too. Then say what is still different, if anything.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
