/**
 * Every command of the Design page, once: what it does, its keys and where it is listed. The board's keys, its shortcut list and the
 * keys shown in menus are all read from here.
 *
 * One of NEW is only a name until the package that writes it says it works, in its own list (does/): until then its key is nobody's, and
 * it is listed nowhere. The board does what it knows (Board.tsx run); anything else goes out as `friday:design-command`, which the page
 * hears for the lists' own functions and any part of it with onCommand.
 */
import type { DesignEditor } from "./types.js";
import { DOES as CHAT } from "./does/chat.js";
import { DOES as HAND } from "./does/hand.js";
import { DOES as INSPECTOR } from "./does/inspector.js";
import { DOES as LEFT } from "./does/left.js";

const GROUPS = ["Tools", "Select", "Edit", "Text", "Arrange", "Components", "Chat and versions", "View"] as const;
interface Command {
  /** As the list says it. Commands that say the same are one row there. */
  does: string;
  in: (typeof GROUPS)[number];
  /** Written as boardKey does: "mod" is Cmd on a Mac and Ctrl elsewhere, "ctrl" a Mac's Control. */
  keys?: readonly string[];
  /** More keys off a Mac: Ctrl and Alt together are AltGr on many keyboards there, and type a letter. */
  pc?: readonly string[];
  /** Which of its keys the list shows, when not all of them; or one that isn't in the table, like the arrows together. */
  show?: readonly string[];
}

/** A key they have in common is the last one's: the eyedropper takes I from Picture once it works. */
const NOW = {
  select: { does: "Select", in: "Tools", keys: ["v"] },
  hand: { does: "Hand", in: "Tools", keys: ["h"] },
  /** The frame's own: a key held, not one pressed. */
  pan: { does: "Move about while held", in: "Tools", show: ["space"] },
  frame: { does: "Frame", in: "Tools", keys: ["f"] },
  box: { does: "Box", in: "Tools", keys: ["b"] },
  text: { does: "Text", in: "Tools", keys: ["t"] },
  image: { does: "Picture", in: "Tools", keys: ["i", "mod+shift+k"] },
  note: { does: "Note", in: "Tools", keys: ["c"] },

  all: { does: "Select all", in: "Select", keys: ["mod+a"] },
  in: { does: "Inside, or edit text", in: "Select", keys: ["enter"] },
  out: { does: "The one it is in", in: "Select", keys: ["shift+enter"] },
  next: { does: "Next and previous", in: "Select", keys: ["tab"] },
  previous: { does: "Next and previous", in: "Select", keys: ["shift+tab"] },
  escape: { does: "Up one level", in: "Select", keys: ["escape"] },

  undo: { does: "Undo", in: "Edit", keys: ["mod+z"] },
  redo: { does: "Redo", in: "Edit", keys: ["mod+shift+z", "mod+y"], show: ["mod+shift+z"] },
  duplicate: { does: "Duplicate", in: "Edit", keys: ["mod+d"] },
  delete: { does: "Delete", in: "Edit", keys: ["delete", "backspace"], show: ["backspace"] },
  copyLook: { does: "Copy properties", in: "Edit", keys: ["mod+alt+c"], pc: ["alt+shift+c"] },
  pasteLook: { does: "Paste properties", in: "Edit", keys: ["mod+alt+v"], pc: ["alt+shift+p"] },
  // Opacity, as Figma: 1 is 10%, 0 is all of it.
  opacity10: { does: "Opacity 10% to 90%", in: "Edit", keys: ["1"] },
  opacity20: { does: "Opacity 10% to 90%", in: "Edit", keys: ["2"], show: [] },
  opacity30: { does: "Opacity 10% to 90%", in: "Edit", keys: ["3"], show: [] },
  opacity40: { does: "Opacity 10% to 90%", in: "Edit", keys: ["4"], show: [] },
  opacity50: { does: "Opacity 10% to 90%", in: "Edit", keys: ["5"], show: [] },
  opacity60: { does: "Opacity 10% to 90%", in: "Edit", keys: ["6"], show: [] },
  opacity70: { does: "Opacity 10% to 90%", in: "Edit", keys: ["7"], show: [] },
  opacity80: { does: "Opacity 10% to 90%", in: "Edit", keys: ["8"], show: [] },
  opacity90: { does: "Opacity 10% to 90%", in: "Edit", keys: ["9"] },
  opacity100: { does: "Opacity 100%", in: "Edit", keys: ["0"] },
  // Figma's Cmd Shift H is the app's Home (keybindings/model.ts), so hiding is Shift H.
  hide: { does: "Hide or show", in: "Edit", keys: ["shift+h"] },
  lock: { does: "Lock or unlock", in: "Edit", keys: ["mod+shift+l"] },

  group: { does: "Group", in: "Arrange", keys: ["mod+g"] },
  ungroup: { does: "Ungroup", in: "Arrange", keys: ["mod+shift+g"] },
  forward: { does: "Bring forward", in: "Arrange", keys: ["mod+]"] },
  back: { does: "Send back", in: "Arrange", keys: ["mod+["] },
  toFront: { does: "Bring to front", in: "Arrange", keys: ["]", "mod+alt+]"], show: ["]"] },
  toBack: { does: "Send to back", in: "Arrange", keys: ["[", "mod+alt+["], show: ["["] },
  up: { does: "Move", in: "Arrange", keys: ["arrowup"], show: ["arrows"] },
  down: { does: "Move", in: "Arrange", keys: ["arrowdown"], show: [] },
  left: { does: "Move", in: "Arrange", keys: ["arrowleft"], show: [] },
  right: { does: "Move", in: "Arrange", keys: ["arrowright"], show: [] },
  up10: { does: "Move by 10", in: "Arrange", keys: ["shift+arrowup"], show: ["shift+arrows"] },
  down10: { does: "Move by 10", in: "Arrange", keys: ["shift+arrowdown"], show: [] },
  left10: { does: "Move by 10", in: "Arrange", keys: ["shift+arrowleft"], show: [] },
  right10: { does: "Move by 10", in: "Arrange", keys: ["shift+arrowright"], show: [] },

  /** The page's (DesignPage.tsx): the chat's box, from anywhere on the page. */
  chat: { does: "Write to the chat", in: "Chat and versions", keys: ["mod+l"] },

  zoomIn: { does: "Zoom in", in: "View", keys: ["mod+=", "mod+shift+="], show: ["mod+="] },
  zoomOut: { does: "Zoom out", in: "View", keys: ["mod+-"] },
  actual: { does: "Actual size", in: "View", keys: ["mod+0"] },
  // Cmd 1 and Cmd 2 are the app's own (keybindings/model.ts), so these are Figma's.
  fitAll: { does: "Fit everything", in: "View", keys: ["shift+1"] },
  fitSelection: { does: "Fit the selection", in: "View", keys: ["shift+2"] },
  menu: { does: "The menu", in: "View", keys: ["shift+f10"] },
  // The app's shortcut list is "?" too: on the board it is the board's own, which opens the app's.
  keys: { does: "This list", in: "View", keys: ["shift+?", "?"], show: ["shift+?"] },
} as const satisfies Record<string, Command>;

const NEW = {
  // Package A: the hand and the keys.
  rectangle: { does: "Rectangle", in: "Tools", keys: ["r"] },
  siblings: { does: "All beside these, not these", in: "Select", keys: ["mod+shift+a"] },
  pasteOver: { does: "Paste on top", in: "Edit", keys: ["mod+shift+v"] },
  pasteReplace: { does: "Paste in its place", in: "Edit", keys: ["mod+shift+r"] },
  unlockAll: { does: "Unlock everything", in: "Edit", keys: ["mod+alt+shift+l"], pc: ["alt+shift+l"] },
  copyReact: { does: "Copy as React", in: "Edit", keys: ["alt+r"] },
  copyTailwind: { does: "Copy as Tailwind", in: "Edit", keys: ["alt+t"] },
  bold: { does: "Bold", in: "Text", keys: ["mod+b"] },
  italic: { does: "Italic", in: "Text", keys: ["mod+i"] },
  underline: { does: "Underline", in: "Text", keys: ["mod+u"] },
  strike: { does: "Strike through", in: "Text", keys: ["mod+shift+x"] },
  // Figma's Cmd Shift U is the app's next waiting thread.
  link: { does: "Link", in: "Text" },
  textBigger: { does: "Bigger and smaller", in: "Text", keys: ["mod+shift+."] },
  textSmaller: { does: "Bigger and smaller", in: "Text", keys: ["mod+shift+,"] },
  textBolder: { does: "Heavier and lighter", in: "Text", keys: ["mod+alt+."], pc: ["alt+shift+."] },
  textLighter: { does: "Heavier and lighter", in: "Text", keys: ["mod+alt+,"], pc: ["alt+shift+,"] },
  textLeft: { does: "To the left, middle or right", in: "Text", keys: ["mod+alt+l"], pc: ["alt+shift+1"] },
  textCenter: { does: "To the left, middle or right", in: "Text", keys: ["mod+alt+t"], pc: ["alt+shift+2"] },
  textRight: { does: "To the left, middle or right", in: "Text", keys: ["mod+alt+r"], pc: ["alt+shift+3"] },
  wrapFrame: { does: "Put in a frame", in: "Arrange", keys: ["shift+f"] },
  wrapFlex: { does: "Put in a layout", in: "Arrange", keys: ["shift+a"] },
  unflex: { does: "Take the layout off", in: "Arrange", keys: ["alt+shift+a"] },
  alignTop: { does: "Line up top, left, bottom, right", in: "Arrange", keys: ["alt+w"] },
  alignLeft: { does: "Line up top, left, bottom, right", in: "Arrange", keys: ["alt+a"] },
  alignBottom: { does: "Line up top, left, bottom, right", in: "Arrange", keys: ["alt+s"] },
  alignRight: { does: "Line up top, left, bottom, right", in: "Arrange", keys: ["alt+d"] },
  alignCenter: { does: "Line up middles", in: "Arrange", keys: ["alt+h"] },
  alignMiddle: { does: "Line up middles", in: "Arrange", keys: ["alt+v"] },
  distributeRow: { does: "Space evenly", in: "Arrange", keys: ["ctrl+alt+h"], pc: ["alt+shift+h"] },
  distributeColumn: { does: "Space evenly", in: "Arrange", keys: ["ctrl+alt+v"], pc: ["alt+shift+v"] },
  taller: { does: "Resize", in: "Arrange", keys: ["mod+arrowdown"], show: ["mod+arrows"] },
  shorter: { does: "Resize", in: "Arrange", keys: ["mod+arrowup"], show: [] },
  wider: { does: "Resize", in: "Arrange", keys: ["mod+arrowright"], show: [] },
  narrower: { does: "Resize", in: "Arrange", keys: ["mod+arrowleft"], show: [] },
  taller10: { does: "Resize by 10", in: "Arrange", keys: ["mod+shift+arrowdown"], show: ["mod+shift+arrows"] },
  shorter10: { does: "Resize by 10", in: "Arrange", keys: ["mod+shift+arrowup"], show: [] },
  wider10: { does: "Resize by 10", in: "Arrange", keys: ["mod+shift+arrowright"], show: [] },
  narrower10: { does: "Resize by 10", in: "Arrange", keys: ["mod+shift+arrowleft"], show: [] },
  sizeFit: { does: "As big as what is in it", in: "Arrange", keys: ["mod+alt+shift+r"], pc: ["alt+shift+r"] },
  sizeFill: { does: "As big as there is room", in: "Arrange", keys: ["mod+alt+shift+f"], pc: ["alt+shift+f"] },
  pixelGrid: { does: "Pixel grid", in: "View", keys: ["mod+'"] },
  pixelSnap: { does: "Snap to pixels", in: "View", keys: ["mod+shift+'"] },
  guides: { does: "Guides", in: "View", keys: ["shift+g"] },
  rulers: { does: "Rulers", in: "View", keys: ["shift+r"] },

  // Package B: the inspector.
  eyedropper: { does: "Pick a colour", in: "Tools", keys: ["i"] },
  effects: { does: "Effects", in: "Tools", keys: ["s"] },
  selectAlike: { does: "Select alike", in: "Select", keys: ["mod+alt+a"], pc: ["alt+shift+e"] },
  findControl: { does: "Find a control", in: "View", keys: ["mod+alt+f"], pc: ["alt+shift+q"] },
  swapFill: { does: "Swap fill and border", in: "Edit", keys: ["shift+x"] },

  // Package C: the left side, components and tokens.
  rename: { does: "Rename", in: "Edit", keys: ["mod+r"] },
  collapse: { does: "Close all layers", in: "View", keys: ["alt+l"] },
  makePart: { does: "Make a component", in: "Components", keys: ["mod+alt+k"], pc: ["alt+shift+k"] },
  resetPart: { does: "Reset to its component", in: "Components" },
  detachPart: { does: "Detach from its component", in: "Components" },
  goToPart: { does: "Go to its component", in: "Components" },

  // Package D: the chat, versions and export.
  saveVersion: { does: "Keep a version", in: "Chat and versions", keys: ["mod+alt+s"], pc: ["alt+shift+s"] },
  versions: { does: "Versions", in: "Chat and versions" },
  copyPng: { does: "Copy as a picture", in: "Edit", keys: ["mod+shift+c"] },
  export: { does: "Export", in: "Edit", keys: ["mod+shift+e"] },
} as const satisfies Record<string, Command>;

export type NewCommand = keyof typeof NEW;
export const NEW_NAMES = Object.keys(NEW) as NewCommand[];
export type BoardCommand = keyof typeof NOW | NewCommand;
export type Does = Partial<Record<NewCommand, ((ed: DesignEditor) => void) | null>>;
/** What the lists do themselves, for the page to do (DesignPage.tsx). */
export const doIt = (): Does => ({ ...HAND, ...INSPECTOR, ...LEFT, ...CHAT });

/** Those that work, by name. `does`: the packages' lists, said by a test. */
export function commandsOf(does: readonly NewCommand[] = Object.keys(doIt()) as NewCommand[]): [BoardCommand, Command][] {
  return [...(Object.entries(NOW) as [BoardCommand, Command][]), ...does.map((n): [BoardCommand, Command] => [n, NEW[n]])];
}
const keysIn = (c: Command, mac: boolean): readonly string[] => (mac ? (c.keys ?? []) : [...(c.pc ?? []), ...(c.keys ?? [])]);
/** What each key does. The board's frame and the page read the same table, so a key means one thing wherever the focus is. */
export const keysOf = (mac: boolean, all = commandsOf()): Readonly<Record<string, BoardCommand>> => Object.fromEntries(all.flatMap(([name, c]) => keysIn(c, mac).map((k) => [k, name])));

export interface KeyRow {
  does: string;
  cmds: BoardCommand[];
  /** The keys it shows, as the table writes them. */
  keys: string[];
  /** The first and the last, as a range. */
  span?: true;
}
/** The shortcut list: what has a key, by what it does. */
export function sheetOf(mac: boolean, all = commandsOf()): { title: string; rows: KeyRow[] }[] {
  const table = keysOf(mac, all);
  return GROUPS.flatMap((title) => {
    const rows = new Map<string, KeyRow>();
    for (const [name, c] of all) {
      if (c.in !== title) continue;
      const row = rows.get(c.does) ?? { does: c.does, cmds: [], keys: [] };
      row.cmds.push(name);
      // Off a Mac, the way in that every keyboard has.
      const shown = c.show ?? (!mac && c.pc ? c.pc : (c.keys ?? []));
      row.keys.push(...shown.filter((k) => (table[k] ?? name) === name));
      if (name === "opacity10") row.span = true;
      rows.set(c.does, row);
    }
    const listed = [...rows.values()].filter((r) => r.keys.length);
    return listed.length ? [{ title, rows: listed }] : [];
  });
}
/** The key a menu shows beside a command, as the table writes it, or undefined when it has none. */
export function keyFor(name: BoardCommand, mac: boolean, all = commandsOf()): string | undefined {
  return sheetOf(mac, all).flatMap((g) => g.rows).find((r) => r.cmds.includes(name))?.keys.find((k) => keysOf(mac, all)[k] === name);
}

/** Only with something selected and the focus on the board: anywhere else these are the app's (its sidebar, its details). */
export const BOARD_ONLY: ReadonlySet<string> = new Set<BoardCommand>(["bold", "italic"]);
/** Those Board.tsx does itself. Any other goes out as an event. */
export const boardDoes = (name: BoardCommand): boolean => (name in NOW && name !== "chat") || HAND[name as NewCommand] === null;

const EVENT = "friday:design-command";
/** Does a command from anywhere on the page: a menu, a button, a key. One the board does itself is done by Board.tsx, which hears this too. */
export const runCommand = (name: BoardCommand): void => void dispatchEvent(new CustomEvent(EVENT, { detail: name }));
/** For the board: those it does itself. */
export function onBoard(fn: (name: BoardCommand) => void): () => void {
  const hear = (e: Event) => ((name) => boardDoes(name) && fn(name))((e as CustomEvent<BoardCommand>).detail);
  addEventListener(EVENT, hear);
  return () => removeEventListener(EVENT, hear);
}
const PANEL = "friday:design-show";
export type Panel = "chat" | "layers" | "components" | "tokens" | "design" | "versions" | "notes";
/** Opens a panel, or a tab of one, from anywhere on the page: brought back when it is hidden, a sheet on a phone. */
export const showPanel = (panel: Panel): void => void dispatchEvent(new CustomEvent(PANEL, { detail: panel }));
export function onShowPanel(fn: (panel: Panel) => void): () => void {
  const hear = (e: Event) => fn((e as CustomEvent<Panel>).detail);
  addEventListener(PANEL, hear);
  return () => removeEventListener(PANEL, hear);
}
/** Hears commands until what it answers is called: `useEffect(() => onCommand({ rename: () => … }), [])`. */
export function onCommand(on: Partial<Record<BoardCommand, () => void>>): () => void {
  const hear = (e: Event) => on[(e as CustomEvent<BoardCommand>).detail]?.();
  addEventListener(EVENT, hear);
  return () => removeEventListener(EVENT, hear);
}
