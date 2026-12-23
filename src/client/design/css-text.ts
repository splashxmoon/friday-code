/** An element's CSS as text, and back: what was typed goes through the design's own rules, line by line, before any of it is put on. */
import { isStyleProp, isStyleValue } from "../../design-model.js";
import { resolveVars, type Patch, type Styles, type TokenBook } from "./inspect-values.js";

/** What all of these have in common, as it is written on them. */
export function commonOf(all: readonly Styles[]): Styles {
  const [first = {}, ...rest] = all;
  return Object.fromEntries(Object.entries(first).filter(([k, v]) => rest.every((s) => s[k] === v)));
}
export const cssText = (s: Styles): string => Object.entries(s).map(([k, v]) => `${k}: ${v};`).join("\n");

/** Parted at the semicolons and line ends that are not in brackets or quotes. A line break in a value is a space. */
function partsIn(text: string): { css: string; line: number }[] {
  const out: { css: string; line: number }[] = [];
  let [css, line, from, deep] = ["", 1, 1, 0];
  let quote = "";
  const end = () => {
    if (css.trim()) out.push({ css: css.trim(), line: from });
    css = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (!css.trim()) from = line;
    if (c === "\n") line++;
    if (quote) {
      css += c;
      if (c === "\\") css += text[++i] ?? "";
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") (quote = c), (css += c);
    else if (c === ";" && deep <= 0) end();
    else {
      if (c === "(") deep++;
      if (c === ")") deep--;
      css += c === "\n" ? " " : c;
    }
  }
  end();
  return out;
}
export interface Typed {
  style: Styles;
  /** The first thing wrong, and where. */
  wrong: { line: number; why: string } | null;
}
export function readCss(typed: string, book: TokenBook, knows: (prop: string, value: string) => boolean): Typed {
  // Comments go, their line ends stay so a line is still the line it was. A rule pasted whole is what is in it.
  let text = typed.replace(/\r\n?/g, "\n").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const rule = /^([^{}]*)\{([^{}]*)\}\s*$/.exec(text);
  if (rule) text = rule[1]!.replace(/[^\n]/g, " ") + rule[2]!;
  const style: Styles = {};
  for (const { css, line } of partsIn(text)) {
    const no = (why: string): Typed => ({ style, wrong: { line, why } });
    const at = css.indexOf(":");
    if (at < 1) return no(`“${css.slice(0, 40)}” has no value`);
    const p = css.slice(0, at).trim();
    const prop = p.startsWith("--") ? p : p.toLowerCase();
    const value = css.slice(at + 1).replace(/\s*!important\s*$/i, "").trim();
    if (!value) return no(`${prop} has no value`);
    // Two on one line with no semicolon between them read as one value.
    if (/[\w)]\s+[a-z-]+\s*:\s/i.test(value) && !/["']/.test(value)) return no(`A semicolon is missing after ${prop}`);
    if (!isStyleProp(prop)) return no(`${prop.slice(0, 40)} can’t be set here`);
    if (!isStyleValue(value)) return no(`That value of ${prop} can’t be used here`);
    if (!prop.startsWith("--") && !knows(prop, "inherit")) return no(`There is no ${prop.slice(0, 40)} in CSS`);
    if (!prop.startsWith("--") && !knows(prop, resolveVars(value, book) ?? value)) return no(`The browser doesn’t know that value of ${prop}`);
    delete style[prop];
    style[prop] = value;
  }
  return { style, wrong: null };
}
/** What to take off and what to put on, to go from one to the other: what stays as it is isn't touched. */
export function changeTo(was: Styles, to: Styles): { off: Patch; on: Patch } {
  return {
    off: Object.fromEntries(Object.keys(was).filter((k) => to[k] !== was[k]).map((k) => [k, null])),
    on: Object.fromEntries(Object.entries(to).filter(([k, v]) => was[k] !== v)),
  };
}
