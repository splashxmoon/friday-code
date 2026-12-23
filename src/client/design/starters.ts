/**
 * What the Components list offers besides the project's own: affectUI's free components drawn as real markup in their clean look
 * (each knows its slug, so the code and the message to a thread say how to add the real one), three bigger pieces that are Friday's
 * own, and the plain shapes a design is built from. Each is written as HTML and read by the one reader there is (design-model.ts),
 * so a starter is made of exactly what a coding tool could have drawn: nothing loads, nothing runs, and every id is new each time.
 *
 * The sizes, corners and colours are the kit's (components/affect): 13 on 20 text, 32 high controls, a hairline as a shadow.
 */
import { designId, oneRoot, readHtml, textOf, type DNode } from "../../design-model.js";
import type { FoundComponent } from "./types.js";

export type StarterGroup = "affectui" | "bigger" | "shape";
export interface Starter {
  id: string;
  /** What the list and the layers call it. */
  label: string;
  /** Its name on a small tile, when the whole of it wouldn't fit. */
  short?: string;
  group: StarterGroup;
  /** affectUI's component: its name in code and its slug. */
  component?: { name: string; slug: string };
  /** Other words someone might look for it by. */
  words?: string;
  html: string;
}

// ── The kit's look, once ──

const FONT = "font-family: Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 13px; line-height: 20px";
const INK = "#1f1f1f";
/** Quiet text, still 4.5:1 on white and on the soft fills below. */
const MUTED = "#636363";
const FAINT = "#737373";
const EDGE = "0 0 0 1px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.05)";
const EDGE_HOVER = "0 0 0 1px rgba(0, 0, 0, 0.16), 0 1px 3px rgba(0, 0, 0, 0.07)";
const FLOAT = "0 0 0 1px rgba(0, 0, 0, 0.08), 0 12px 32px -8px rgba(0, 0, 0, 0.18)";
const RING = "outline: 2px solid #2f6bdf; outline-offset: 2px";
const PRESS = "transform: scale(0.97)";
const OFF = "opacity: 0.4; cursor: default";
const states = (hover: string, o: { pressed?: string; focus?: string; disabled?: string } = {}) =>
  `data-hover="${hover}" data-pressed="${o.pressed ?? PRESS}" data-focus="${o.focus ?? RING}" data-disabled="${o.disabled ?? OFF}"`;

/** An outline icon, 24 by 24, in the colour of the text around it. */
const icon = (paths: string, size = 16, style = "", name = "Icon") =>
  `<svg data-name="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex: none; display: block${style ? `; ${style}` : ""}">${paths}</svg>`;
const CHECK = '<path d="M20 6 9 17l-5-5"/>';
const PLUS = '<path d="M5 12h14"/><path d="M12 5v14"/>';
const CLOSE = '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>';
const DOWN = '<path d="m6 9 6 6 6-6"/>';
const RIGHT = '<path d="m9 18 6-6-6-6"/>';
const LEFT = '<path d="m15 18-6-6 6-6"/>';
const SEARCH = '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>';
const BELL = '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>';
const TRAY = '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>';
const STAR = '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>';

const BUTTON = "display: inline-flex; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; height: 32px; padding: 0 12px; border: 0; border-radius: 6px; font-weight: 500; white-space: nowrap; cursor: pointer";
const solid = (label: string, o: { name?: string; style?: string; bg?: string; hover?: string } = {}) =>
  `<button type="button"${o.name ? ` data-name="${o.name}"` : ""} style="${BUTTON}; background-color: ${o.bg ?? INK}; color: #ffffff; ${FONT}${o.style ? `; ${o.style}` : ""}" ${states(`background-color: ${o.hover ?? "#3a3a3a"}`)}>${label}</button>`;
const outlined = (label: string, o: { name?: string; style?: string } = {}) =>
  `<button type="button"${o.name ? ` data-name="${o.name}"` : ""} style="${BUTTON}; background-color: #ffffff; color: ${INK}; box-shadow: ${EDGE}; ${FONT}${o.style ? `; ${o.style}` : ""}" ${states(`box-shadow: ${EDGE_HOVER}`)}>${label}</button>`;
const bare = (label: string, glyph: string, o: { size?: number; style?: string; on?: string } = {}) =>
  `<button type="button" aria-label="${label}" data-name="${label}" style="display: inline-flex; align-items: center; justify-content: center; flex: none; box-sizing: border-box; width: ${o.size ?? 28}px; height: ${o.size ?? 28}px; padding: 0; border: 0; border-radius: 6px; background-color: transparent; color: ${MUTED}; cursor: pointer${o.style ? `; ${o.style}` : ""}" ${states(`background-color: rgba(0, 0, 0, 0.05); color: ${INK}`)}>${icon(glyph)}</button>`;

const FIELD = `box-sizing: border-box; width: 100%; padding: 0 10px; border: 0; border-radius: 7px; outline: none; background-color: #ffffff; color: ${INK}; box-shadow: ${EDGE}; ${FONT}`;
const FIELD_STATES = `data-hover="box-shadow: ${EDGE_HOVER}" data-focus="box-shadow: 0 0 0 2px #2f6bdf" data-disabled="opacity: 0.55; cursor: not-allowed"`;
const field = (label: string, input: string, hint = "") =>
  `<label data-name="${label}" style="display: flex; flex-direction: column; gap: 6px; width: 100%; color: ${INK}; ${FONT}"><span style="font-weight: 500">${label}</span>${input}${hint ? `<span style="color: ${MUTED}; font-size: 12px; line-height: 16px">${hint}</span>` : ""}</label>`;
const input = (type: string, placeholder: string) => `<input type="${type}" placeholder="${placeholder}" data-name="Field" style="${FIELD}; height: 32px" ${FIELD_STATES}>`;

const toggle = (label: string) =>
  `<button type="button" role="switch" aria-checked="true" aria-label="${label}" data-name="Switch" style="display: inline-flex; align-items: center; justify-content: flex-end; flex: none; box-sizing: border-box; width: 32px; height: 20px; padding: 2px; border: 0; border-radius: 999px; background-color: ${INK}; cursor: pointer" ${states("background-color: #3a3a3a", { pressed: "opacity: 0.85" })}><span data-name="Thumb" style="display: block; width: 16px; height: 16px; border-radius: 999px; background-color: #ffffff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18)"></span></button>`;
const SURFACE = `background-color: #ffffff; color: ${INK}; box-shadow: ${EDGE}; ${FONT}`;
const title = (text: string) => `<strong style="font-weight: 500">${text}</strong>`;
const quiet = (text: string, style = "") => `<span style="color: ${MUTED}${style ? `; ${style}` : ""}">${text}</span>`;

const tray = (label: string, on: boolean) =>
  `<button type="button" role="radio" aria-checked="${on}" style="display: inline-flex; align-items: center; justify-content: center; height: 28px; padding: 0 10px; border: 0; border-radius: 6px; font-weight: 500; white-space: nowrap; cursor: pointer; ${on ? `background-color: #ffffff; color: ${INK}; box-shadow: ${EDGE}` : `background-color: transparent; color: ${MUTED}`}; ${FONT}" ${states(`color: ${INK}`)}>${label}</button>`;
const tab = (label: string, on: boolean) =>
  `<button type="button" role="tab" aria-selected="${on}" style="display: inline-flex; align-items: center; height: 36px; padding: 0 2px; border: 0; background-color: transparent; font-weight: 500; white-space: nowrap; cursor: pointer; color: ${on ? INK : MUTED}; box-shadow: ${on ? `inset 0 -2px 0 ${INK}` : "none"}; ${FONT}" ${states(`color: ${INK}`, { pressed: "opacity: 0.7" })}>${label}</button>`;
const page = (n: string, on = false) =>
  `<button type="button"${on ? ' aria-current="page"' : ""} aria-label="Page ${n}" style="display: inline-flex; align-items: center; justify-content: center; min-width: 28px; height: 28px; padding: 0 7px; border: 0; border-radius: 6px; cursor: pointer; ${on ? `background-color: rgba(0, 0, 0, 0.06); color: ${INK}; font-weight: 500` : `background-color: transparent; color: ${MUTED}`}; ${FONT}" ${states(`background-color: rgba(0, 0, 0, 0.05); color: ${INK}`)}>${n}</button>`;
const step = (label: string, done: boolean) =>
  `<li data-name="${label}" style="display: flex; align-items: center; gap: 10px; min-height: 32px; padding: 0 10px">${
    done
      ? `<span data-name="Done" style="display: inline-flex; align-items: center; justify-content: center; flex: none; width: 16px; height: 16px; border-radius: 999px; background-color: #2f6bdf; color: #ffffff">${icon(CHECK, 10, "", "Tick")}</span>${quiet(label)}`
      : `<span data-name="To do" style="display: block; flex: none; box-sizing: border-box; width: 16px; height: 16px; border-radius: 999px; border: 1.5px solid rgba(0, 0, 0, 0.24)"></span><span>${label}</span>`
  }</li>`;
const bone = (w: string, h: number, r = 6) => `<span data-name="Line" style="display: block; width: ${w}; height: ${h}px; border-radius: ${r}px; background-color: #ececea"></span>`;
const perk = (text: string) => `<li style="display: flex; align-items: center; gap: 8px">${icon(CHECK, 16, "color: #2f6bdf", "Tick")}<span>${text}</span></li>`;
const place = (label: string, on = false) =>
  `<a href="#" style="display: inline-flex; align-items: center; height: 28px; padding: 0 10px; border-radius: 6px; text-decoration: none; font-weight: 500; ${on ? `background-color: rgba(0, 0, 0, 0.06); color: ${INK}` : `color: ${MUTED}`}" data-hover="color: ${INK}" data-focus="${RING}">${label}</a>`;

const SHORT: Record<string, string> = { "button-secondary": "Secondary", "segmented-control": "Segmented", "progress-tracker": "Progress" };
const affect = (id: string, label: string, name: string, slug: string, html: string, words = ""): Starter => ({ id, label, ...(SHORT[id] ? { short: SHORT[id] } : {}), group: "affectui", component: { name, slug }, html, ...(words ? { words } : {}) });

export const STARTERS: readonly Starter[] = [
  affect("button", "Button", "Button", "button", solid("Save changes"), "primary action"),
  affect("button-secondary", "Secondary button", "Button", "button", outlined("Cancel"), "outline"),
  affect(
    "icon-button",
    "Icon button",
    "IconButton",
    "icon-button",
    `<button type="button" aria-label="Add" style="display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 6px; background-color: #ffffff; color: ${MUTED}; box-shadow: ${EDGE}; cursor: pointer" ${states(`box-shadow: ${EDGE_HOVER}; color: ${INK}`, { pressed: "transform: scale(0.94)" })}>${icon(PLUS)}</button>`,
  ),
  affect("text-field", "Text field", "TextField", "text-field", field("Email", input("email", "you@example.com"), "Only used to sign in.").replace("width: 100%", "width: 280px"), "input form"),
  affect(
    "text-area",
    "Text area",
    "TextArea",
    "text-area",
    field("Message", `<textarea rows="3" placeholder="What can we help with?" data-name="Field" style="${FIELD}; display: block; height: 84px; padding: 7px 10px; border-radius: 8px; resize: none" ${FIELD_STATES}></textarea>`).replace("width: 100%", "width: 280px"),
    "input form comment",
  ),
  affect(
    "select",
    "Select",
    "Select",
    "select",
    `<div style="display: flex; flex-direction: column; gap: 6px; width: 240px; color: ${INK}; ${FONT}"><span style="font-weight: 500">How often</span><button type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="How often: Every month" data-name="Choice" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; box-sizing: border-box; width: 100%; height: 32px; padding: 0 8px 0 10px; border: 0; border-radius: 7px; background-color: #ffffff; color: ${INK}; box-shadow: ${EDGE}; text-align: start; cursor: pointer; ${FONT}" ${states(`box-shadow: ${EDGE_HOVER}`, { pressed: "background-color: #fafafa" })}><span>Every month</span>${icon(DOWN, 16, `color: ${MUTED}`)}</button></div>`,
    "dropdown menu choice",
  ),
  affect(
    "checkbox",
    "Checkbox",
    "Checkbox",
    "checkbox",
    `<div style="display: flex; align-items: flex-start; gap: 10px; color: ${INK}; ${FONT}"><button type="button" role="checkbox" aria-checked="true" aria-label="Email me receipts" data-name="Box" style="display: inline-flex; align-items: center; justify-content: center; flex: none; box-sizing: border-box; width: 16px; height: 16px; margin: 2px 0 0; padding: 0; border: 0; border-radius: 4.5px; background-color: ${INK}; color: #ffffff; cursor: pointer" ${states("background-color: #3a3a3a", { pressed: "transform: scale(0.9)" })}>${icon(CHECK, 12, "", "Tick").replace('stroke-width="1.75"', 'stroke-width="2.5"')}</button><span>Email me receipts</span></div>`,
    "tick form",
  ),
  affect("switch", "Switch", "Switch", "switch", `<div style="display: flex; align-items: center; gap: 10px; color: ${INK}; ${FONT}">${toggle("Weekly summary")}<span>Weekly summary</span></div>`, "toggle on off"),
  affect(
    "segmented-control",
    "Segmented control",
    "SegmentedControl",
    "segmented-control",
    `<div role="radiogroup" aria-label="Range" style="display: inline-flex; align-items: center; padding: 2px; border-radius: 8px; background-color: rgba(0, 0, 0, 0.05)">${tray("Day", false)}${tray("Week", true)}${tray("Month", false)}</div>`,
    "toggle options",
  ),
  affect(
    "tabs",
    "Tabs",
    "SegmentedControl",
    "segmented-control",
    `<div role="tablist" aria-label="Sections" style="display: flex; align-items: center; gap: 18px; width: 280px; box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.08)">${tab("Overview", true)}${tab("Activity", false)}${tab("Files", false)}</div>`,
    "underline",
  ),
  affect(
    "badge",
    "Badge",
    "Badge",
    "badge",
    `<span style="display: inline-flex; align-items: center; gap: 5px; box-sizing: border-box; height: 20px; padding: 0 7px 0 5px; border-radius: 5px; background-color: #e3f5e9; color: #1b6a36; ${FONT}; font-size: 12px; font-weight: 500; line-height: 16px; white-space: nowrap"><span data-name="Dot" style="display: block; width: 6px; height: 6px; border-radius: 999px; background-color: #2c9a53"></span><span>Paid</span></span>`,
    "tag status label",
  ),
  affect(
    "avatar",
    "Avatar",
    "Avatar",
    "avatar",
    `<span role="img" aria-label="Maya Kern" style="display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 999px; background-color: #e1ebfa; color: #2f5588; ${FONT}; font-size: 14px; font-weight: 500; line-height: 1">MK</span>`,
    "person initials face",
  ),
  affect(
    "card",
    "Card",
    "Card",
    "card",
    `<article style="display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; width: 320px; padding: 16px; border-radius: 10px; ${SURFACE}" data-hover="box-shadow: ${EDGE_HOVER}"><div data-name="Heading" style="display: flex; flex-direction: column; gap: 2px">${title("Harbour refit")}${quiet("Four people, due on 12 March")}</div><p style="margin: 0">The new berths are in. Lighting and signs are left, then the last inspection.</p><div data-name="Actions" style="display: flex; align-items: center; justify-content: space-between; gap: 8px">${quiet("Updated today", "font-size: 12px; line-height: 16px")}${outlined("Open", { name: "Open", style: "height: 28px; padding: 0 10px" })}</div></article>`,
    "panel box",
  ),
  affect(
    "dialog",
    "Dialog",
    "Dialog",
    "dialog",
    `<section role="dialog" aria-label="Remove this project?" style="display: flex; flex-direction: column; gap: 20px; box-sizing: border-box; width: 400px; padding: 20px; border-radius: 14px; background-color: #ffffff; color: ${INK}; box-shadow: ${FLOAT}; ${FONT}"><div data-name="Words" style="display: flex; flex-direction: column; gap: 6px"><h2 style="margin: 0; font-size: 15px; font-weight: 500; line-height: 24px">Remove this project?</h2><p style="margin: 0; color: ${MUTED}">Its files stay on your computer. You can add it back at any time.</p></div><div data-name="Actions" style="display: flex; justify-content: flex-end; gap: 8px">${outlined("Keep it", { name: "Keep it" })}${solid("Remove", { name: "Remove", bg: "#b9301c", hover: "#9f2816" })}</div></section>`,
    "modal alert confirm",
  ),
  affect(
    "popover",
    "Popover",
    "Popover",
    "popover",
    `<div role="dialog" aria-label="Share" style="display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; width: 280px; padding: 14px; border-radius: 12px; background-color: #ffffff; color: ${INK}; box-shadow: ${FLOAT}; ${FONT}"><div data-name="Heading" style="display: flex; flex-direction: column; gap: 2px">${title("Share")}${quiet("Anyone you invite can comment.", "font-size: 12px; line-height: 16px")}</div><div data-name="Row" style="display: flex; align-items: center; justify-content: space-between; gap: 12px"><span>Anyone with the link</span>${toggle("Anyone with the link")}</div>${solid("Copy link", { name: "Copy link" })}</div>`,
    "menu float",
  ),
  affect(
    "tooltip",
    "Tooltip",
    "Tooltip",
    "tooltip",
    `<span role="tooltip" style="display: inline-flex; align-items: baseline; gap: 6px; padding: 4px 8px; border-radius: 6px; background-color: #26262a; color: #fcfcfc; box-shadow: 0 4px 12px -4px rgba(0, 0, 0, 0.24); ${FONT}; font-size: 12px; font-weight: 500; line-height: 16px; white-space: nowrap"><span>Search</span><span style="color: #b9b9bf">/</span></span>`,
    "hint label",
  ),
  affect(
    "empty-state",
    "Empty state",
    "EmptyState",
    "empty-state",
    `<div style="display: flex; flex-direction: column; align-items: center; box-sizing: border-box; width: 360px; padding: 40px 24px 44px; border-radius: 12px; background-color: #fafafa; color: ${INK}; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.06); text-align: center; ${FONT}"><span data-name="Mark" style="display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px; border-radius: 11px; background-color: rgba(0, 0, 0, 0.05); color: ${MUTED}">${icon(TRAY, 18)}</span><p style="margin: 16px 0 0; font-weight: 500">No invoices yet</p><p style="margin: 4px 0 18px; color: ${MUTED}">The first one shows here once you send it.</p>${outlined("New invoice", { name: "New invoice" })}</div>`,
    "nothing blank",
  ),
  affect(
    "notification",
    "Notification",
    "NotificationStack",
    "notification-stack",
    `<div role="status" style="display: flex; align-items: flex-start; gap: 12px; box-sizing: border-box; width: 360px; padding: 12px 12px 14px 14px; border-radius: 10px; ${SURFACE}"><span data-name="Mark" style="display: inline-flex; align-items: center; justify-content: center; flex: none; width: 32px; height: 32px; border-radius: 8px; background-color: #e8effc; color: #2f6bdf">${icon(BELL)}</span><div data-name="Words" style="display: flex; flex-direction: column; flex: 1; gap: 2px; min-width: 0">${title("Your order is on its way")}${quiet("It should arrive on Thursday.")}</div>${bare("Dismiss", CLOSE)}</div>`,
    "toast alert message",
  ),
  affect(
    "pagination",
    "Pagination",
    "Pagination",
    "pagination",
    `<nav aria-label="Pages" style="display: inline-flex; align-items: center; gap: 2px; ${FONT}">${bare("Previous page", LEFT)}${page("1")}${page("2", true)}${page("3")}<span style="padding: 0 4px; color: ${MUTED}">…</span>${page("12")}${bare("Next page", RIGHT)}</nav>`,
    "pages next previous",
  ),
  affect(
    "breadcrumb",
    "Breadcrumb",
    "Breadcrumb",
    "breadcrumb",
    `<nav aria-label="Where you are" style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; color: ${MUTED}; ${FONT}">${["Projects", "Harbour"].map((t) => `<a href="#" style="border-radius: 4px; color: ${MUTED}; text-decoration: none" data-hover="color: ${INK}" data-focus="${RING}">${t}</a>${icon(RIGHT, 12)}`).join("")}<span aria-current="page" style="font-weight: 500; color: ${INK}">Lighting</span></nav>`,
    "path trail",
  ),
  affect(
    "progress-tracker",
    "Progress tracker",
    "ProgressTracker",
    "progress-tracker",
    `<section aria-label="Getting started" style="display: flex; flex-direction: column; box-sizing: border-box; width: 300px; padding: 14px 6px 6px; border-radius: 10px; ${SURFACE}"><div data-name="Heading" style="display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 0 10px"><strong style="font-size: 15px; font-weight: 500; line-height: 24px">Getting started</strong>${quiet("2 of 4", "font-size: 12px; line-height: 16px")}</div><div data-name="Bar" style="height: 4px; margin: 10px 10px 8px; border-radius: 2px; background-color: rgba(0, 0, 0, 0.06); overflow: hidden"><span data-name="Done" style="display: block; width: 50%; height: 100%; border-radius: 2px; background-color: #2f6bdf"></span></div><ul data-name="Steps" style="display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none">${step("Make an account", true)}${step("Invite your team", true)}${step("Add a project", false)}${step("Send your first report", false)}</ul></section>`,
    "steps checklist onboarding",
  ),
  affect(
    "skeleton",
    "Skeleton",
    "Skeleton",
    "skeleton",
    `<div aria-hidden="true" style="display: flex; flex-direction: column; gap: 14px; box-sizing: border-box; width: 280px; padding: 16px; border-radius: 10px; background-color: #ffffff; box-shadow: ${EDGE}">${bone("100%", 96, 8)}<div data-name="Lines" style="display: flex; flex-direction: column; gap: 10px">${bone("70%", 12)}${bone("100%", 10)}${bone("45%", 10)}</div></div>`,
    "loading placeholder",
  ),
  {
    id: "sign-in",
    label: "Sign-in form",
    group: "bigger",
    words: "login password account",
    html: `<form style="display: flex; flex-direction: column; gap: 20px; box-sizing: border-box; width: 360px; padding: 28px; border-radius: 14px; ${SURFACE}"><div data-name="Heading" style="display: flex; flex-direction: column; gap: 4px"><h2 style="margin: 0; font-size: 20px; font-weight: 600; line-height: 28px; letter-spacing: -0.01em">Welcome back</h2><p style="margin: 0; color: ${MUTED}">Sign in to see your bookings.</p></div>${field("Email", input("email", "you@example.com"))}<div data-name="Password row" style="display: flex; flex-direction: column; gap: 8px">${field("Password", input("password", "Your password"))}<a href="#" style="align-self: flex-end; border-radius: 4px; color: #2759bd; text-decoration: none" data-hover="text-decoration: underline" data-focus="${RING}">Forgot it?</a></div>${solid("Sign in", { name: "Sign in", style: "width: 100%; height: 36px" })}<p style="margin: 0; text-align: center; color: ${MUTED}">New here? <a href="#" style="border-radius: 4px; color: #2759bd; text-decoration: none" data-hover="text-decoration: underline" data-focus="${RING}">Make an account</a></p></form>`,
  },
  {
    id: "pricing-card",
    label: "Pricing card",
    group: "bigger",
    words: "plan price buy",
    html: `<article style="display: flex; flex-direction: column; gap: 20px; box-sizing: border-box; width: 300px; padding: 24px; border-radius: 14px; ${SURFACE}" data-hover="box-shadow: ${EDGE_HOVER}"><div data-name="Heading" style="display: flex; flex-direction: column; gap: 4px"><h3 style="margin: 0; font-size: 15px; font-weight: 600; line-height: 24px">Studio</h3><p style="margin: 0; color: ${MUTED}">For small teams with a few clients.</p></div><div data-name="Price" style="display: flex; align-items: baseline; gap: 6px"><span style="font-size: 32px; font-weight: 600; line-height: 40px; letter-spacing: -0.02em">$24</span>${quiet("a month")}</div>${solid("Choose Studio", { name: "Choose Studio", style: "width: 100%; height: 36px" })}<ul data-name="What you get" style="display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none">${perk("10 projects")}${perk("5 people")}${perk("Files kept for a year")}</ul></article>`,
  },
  {
    id: "app-bar",
    label: "App top bar",
    group: "bigger",
    words: "header navigation menu",
    html: `<header style="display: flex; align-items: center; gap: 24px; box-sizing: border-box; width: 960px; height: 56px; padding: 0 16px; background-color: #ffffff; color: ${INK}; box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.08); ${FONT}"><div data-name="Brand" style="display: flex; align-items: center; gap: 8px"><span data-name="Mark" style="display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; background-color: #2f6bdf; color: #ffffff">${icon(STAR, 14)}</span><strong style="font-size: 14px; font-weight: 600">Harbour</strong></div><nav aria-label="Main" data-name="Places" style="display: flex; align-items: center; gap: 2px">${place("Berths", true)}${place("Bookings")}${place("Guests")}</nav><div data-name="Tools" style="display: flex; align-items: center; gap: 8px; margin-left: auto"><label data-name="Search" style="position: relative; display: flex; align-items: center; width: 200px; color: ${MUTED}">${icon(SEARCH, 16, "position: absolute; left: 10px")}<input type="search" placeholder="Search" aria-label="Search" data-name="Field" style="${FIELD}; height: 32px; padding: 0 10px 0 32px" ${FIELD_STATES}></label>${bare("Notifications", BELL, { size: 32 })}<span role="img" aria-label="Maya Kern" data-name="Avatar" style="display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 999px; background-color: #e1ebfa; color: #2f5588; font-size: 11px; font-weight: 500; line-height: 1">MK</span></div></header>`,
  },
];

/** One grey dot, stretched: a picture's place until there is a picture, as a real <img> with nothing to load. */
const GREY = "data:image/gif;base64,R0lGODlhAQABAIAAAOTk4QAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==";
const EMPTY = "box-sizing: border-box; min-width: 200px; min-height: 80px; padding: 16px; border-radius: 10px; background-color: #f1f1ef";
const shape = (id: string, label: string, html: string, words = ""): Starter => ({ id, label, group: "shape", html, ...(words ? { words } : {}) });

export const SHAPES: readonly Starter[] = [
  shape("stack", "Stack", `<div style="display: flex; flex-direction: column; gap: 12px; ${EMPTY}"></div>`, "column box container"),
  shape("row", "Row", `<div style="display: flex; flex-direction: row; align-items: center; gap: 12px; ${EMPTY}"></div>`, "box container"),
  shape("grid", "Grid", `<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; ${EMPTY}"></div>`, "columns container"),
  shape("text", "Text", `<p style="margin: 0; color: ${INK}; ${FONT}; font-size: 15px; line-height: 24px">Write something here</p>`, "words paragraph"),
  shape("heading", "Heading", `<h2 style="margin: 0; color: ${INK}; ${FONT}; font-size: 24px; font-weight: 600; line-height: 32px; letter-spacing: -0.01em">A clear heading</h2>`, "title words"),
  shape("picture", "Picture", `<img alt="" src="${GREY}" style="display: block; width: 240px; height: 160px; border-radius: 10px; object-fit: cover">`, "image photo"),
  shape("divider", "Divider", `<hr style="align-self: stretch; min-width: 160px; height: 1px; margin: 0; border: 0; background-color: rgba(0, 0, 0, 0.12)">`, "line separator"),
  shape("icon", "Icon", icon(STAR, 24, `color: ${INK}`), "symbol star"),
];

/** A new copy of a starter, named, ready to be placed: every id in it is new. */
export function makeStarter(s: Starter): DNode {
  const root = oneRoot(readHtml(s.html));
  if (!root) throw new Error(`${s.label} has nothing in it`);
  // Words are listed by what they say; everything else by what it is.
  if (s.id !== "text" && s.id !== "heading") root.name = s.label;
  if (s.component) root.from = { name: s.component.name, from: "affectui", slug: s.component.slug };
  // Put in a stack it keeps its own size (the inspector's "Hug"): a badge as wide as the card it is in is no badge.
  if (s.group === "affectui" && !root.style.width) root.style.width = "fit-content";
  return root;
}

// ── The project's own components ──

const plain = (tag: string, style: Record<string, string>, text: string): DNode => ({ id: designId(), tag, attrs: {}, style, children: [{ id: designId("t"), tag: "#text", text, attrs: {}, style: {}, children: [] }] });
const fileName = (file: string) => file.replace(/\\/g, "/").split("/").pop() ?? file;

/**
 * A component of the project's own, before anything has read it: a labelled box that knows its file, so a thread is told to use
 * the real one. isUndrawn says it is still that, for "Draw it as it looks".
 */
export function projectBox(c: Pick<FoundComponent, "name" | "file">): DNode {
  return {
    id: designId(),
    tag: "div",
    name: c.name,
    attrs: {},
    style: { display: "flex", "flex-direction": "column", "align-items": "center", "justify-content": "center", gap: "2px", "box-sizing": "border-box", "min-width": "200px", "min-height": "88px", padding: "16px", border: "1px dashed #b9b9b4", "border-radius": "10px", "background-color": "#f7f7f5", color: INK, "font-family": "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", "font-size": "13px", "line-height": "20px", "text-align": "center" },
    from: { name: c.name, from: "project", file: c.file.replace(/\\/g, "/") },
    children: [plain("span", { "font-weight": "500" }, c.name), plain("span", { color: FAINT, "font-size": "12px", "line-height": "16px" }, fileName(c.file))],
  };
}
/** Still the box projectBox made: its name and its file are all it says. */
export function isUndrawn(n: DNode): boolean {
  return n.from?.from === "project" && n.children.length === 2 && textOf(n.children[0]!) === n.from.name && textOf(n.children[1]!) === fileName(n.from.file ?? "");
}
/** What the coding tool is asked for, with that box selected. */
export function drawAsk(n: DNode): string {
  return `Draw ${n.from!.name} as it looks in the project${n.from!.file ? `: read ${n.from!.file} and the styles it uses` : ""}. Put it in place of this box, with real words in it.`;
}

/** Whether something answers a search: every word of it is in its name or in the words it goes by. */
export function matches(q: string, ...said: (string | undefined)[]): boolean {
  const hay = said.filter(Boolean).join(" ").toLocaleLowerCase();
  return q.toLocaleLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
