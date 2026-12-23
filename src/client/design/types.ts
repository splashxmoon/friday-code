/**
 * What the parts of the Design page say to each other. The page (DesignPage.tsx) holds the design and its history; the board, the
 * panels and the ask box are handed the editor below, read from it and change the design only through edit().
 */
import type { ReactNode } from "react";
import type { DesignAsk, DesignAssets, DesignChange, DesignChat, DesignDoc, DesignSelection, DesignToken, DesignVersion, DNode, ExportType, PartProp, PartValue, StateName } from "../../design-model.js";
import type { EngineTool } from "../../types.js";
import type { Identity } from "../storage.js";
import type { Playing } from "./board-script.js";
import type { WorkAt } from "./working.js";

export type BoardTool = "select" | "hand" | "frame" | "box" | "text" | "image" | "note";
/** What clicking or dragging on the board next puts there, chosen in the Components list. */
export interface Placing {
  label: string;
  make: () => DNode;
}

/** What the board measured of one element: its box on the frame, in the design's own pixels, and its styles as they came out. */
export interface Measured {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** getComputedStyle, kebab-case: only the properties the inspector shows (MEASURED_PROPS). */
  css: Record<string, string>;
}
export const MEASURED_PROPS =
  "display position flex-direction flex-wrap justify-content align-items align-self flex-grow flex-shrink gap row-gap column-gap grid-template-columns grid-template-rows width height min-width min-height max-width max-height padding-top padding-right padding-bottom padding-left margin-top margin-right margin-bottom margin-left top right bottom left overflow z-index background-color background-image border-top-width border-right-width border-bottom-width border-left-width border-top-style border-right-style border-bottom-style border-left-style border-top-color border-right-color border-bottom-color border-left-color outline-width outline-style outline-color outline-offset background-size background-position background-repeat background-clip background-blend-mode text-shadow -webkit-text-stroke-width -webkit-text-stroke-color border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius box-shadow opacity filter backdrop-filter mix-blend-mode color font-family font-size font-weight font-style line-height letter-spacing text-align text-transform text-decoration-line white-space word-break text-overflow -webkit-line-clamp font-feature-settings font-variation-settings object-fit object-position cursor transform transform-origin translate rotate scale".split(
    " ",
  );

/** What the board can be asked to make: a PDF is made of its pictures. */
export type ShotType = Exclude<ExportType, "pdf">;
/** The board, for whoever needs it to do something (Board.tsx gives this through onReady). */
export interface BoardHandle {
  /**
   * A data URL of a frame, or of one element in it, as a picture: a PNG at 2x without `o`, whatever the zoom. Drawn from the design, not
   * from the screen. A type the board can't make is refused in words.
   */
  shot(frame: string, node?: string, o?: { scale?: number; type?: ShotType }): Promise<string>;
  /** Everything in view; or a frame, or the selection. `still`: only if the board is where it was last fitted, not moved since. */
  fit(what?: "all" | "selection" | { frame: string }, o?: { still?: boolean }): void;
  zoomTo(z: number): void;
  /** One element's picture (an asset's id) drawn as another meanwhile; null: as it is. */
  tryPicture?(id: string, asset: string, data: string | null): void;
  measure(ids: string[]): Promise<Measured[]>;
  /** Start typing in a text element. */
  type(node: string): void;
  focus(): void;
  /** Plays what an element does, just that and once; null stops it (motion-play.ts). */
  play?(play: Playing | null): void;
  /**
   * What is being placed, dragged over from the Components list, at a point of the page (clientX, clientY): shows where it would
   * land. null: it left the board. The list keeps the pointer all the way, so the board hears of a drag only through these two.
   */
  carry?(at: { x: number; y: number } | null): void;
  /** Lets go of it there, as a click there would place it. False when that point is not on the board. */
  drop?(x: number, y: number): boolean;
}

/** `look`: what is asked about as the board draws it, a data URL. `undone`: the answers in this chat that were taken back. */
export interface AskAlso {
  look?: string;
  undone?: string[];
}
export interface DesignEditor {
  identity: Identity;
  /** The design as saved plus every edit so far. */
  doc: DesignDoc;
  /** The design as the board draws it: `doc`, with whatever a coding tool is drawing right now laid over it. */
  shown: DesignDoc;
  /** Where a coding tool is at work on it right now, once it has begun to write. */
  work: WorkAt | null;
  assets: DesignAssets;
  /** Keeps a picture beside the design and answers its "asset:ID". Scales a big one down first. */
  addAsset(file: Blob): Promise<string>;
  /** Keeps a picture made from another of the design's (design-pictures.ts) and answers its "asset:ID". */
  addMade(file: Blob, from: string, look: string): Promise<string>;

  sel: DesignSelection;
  select(sel: DesignSelection): void;
  /** What the pointer is over, in the board or the layers list, so each can show it. */
  hover: string | null;
  setHover(id: string | null): void;
  tool: BoardTool;
  setTool(t: BoardTool): void;
  placing: Placing | null;
  setPlacing(p: Placing | null): void;
  /** The state being designed: the board shows it on the selection, and the inspector's changes go to it. null: how it rests. */
  state: StateName | null;
  setState(s: StateName | null): void;
  /** Entrances play, and what is pointed at or pressed looks it. Otherwise the design keeps still while it is worked on; its moving fills always move. */
  playing: boolean;
  setPlaying(on: boolean): void;
  zoom: number;
  /** The board says its zoom as it changes. */
  onZoom(z: number): void;

  /**
   * One step of history. `merge`: edits with the same key within a second are one step (dragging a slider). A function that
   * answers the same object changes nothing. `select`: what is selected after.
   */
  edit(label: string, fn: (doc: DesignDoc) => DesignDoc, o?: { merge?: string; select?: DesignSelection }): void;
  /** Tried on: the board draws the design through `fn` until it is null again. Nothing is changed, kept or put in the history. */
  preview(fn: ((doc: DesignDoc) => DesignDoc) | null): void;
  undo(): void;
  redo(): void;
  /** What undo and redo would do, for their tooltips; null when there is nothing. */
  undoes: string | null;
  redoes: string | null;

  board: BoardHandle | null;
  setBoard(b: BoardHandle | null): void;
  /** The first selected element (or the frame) as the board draws it; null while nothing is selected. */
  measured: Measured | null;
  onMeasured(m: Measured | null): void;

  /** Puts these tokens in place of all there are. To change, name or take out one, edit() with setToken or removeTokens (design-ops.ts). */
  setTokens(tokens: DesignToken[], label?: string): void;

  // Components (design-parts.ts has what each comes to).
  makePart(id: string): void;
  /** Takes an instance in hand: where the board is clicked next, it goes. */
  placePart(main: string): void;
  addVariant(main: string, is: Record<string, PartValue>): void;
  setPartProps(main: string, props: PartProp[]): void;
  setPartValue(instance: string, prop: string, value: PartValue | null): void;
  resetPart(instance: string, part?: string): void;
  detachPart(instance: string): void;

  /** Every ask on the design, the last one last, of whichever chat (chatOf). */
  asks: DesignAsk[];
  /**
   * Asks a coding tool to design, in the chat that is open; what it writes shows on the board as it comes. `pictures`: ids from
   * addPicture, for the tool to look at. `also`: what goes along with it, worked out when its turn comes, since the board may have changed
   * while it waited.
   */
  ask(text: string, o: { tool: EngineTool; model?: string; account?: string; pictures?: string[]; also?: () => Promise<AskAlso> }): Promise<void>;
  stopAsk(id: string): void;
  /** Keeps a picture for an ask and answers its id. It is not put on the board (addAsset is for that). */
  addPicture(file: Blob): Promise<string>;
  /** Where the page can show such a picture from. */
  pictureAt(id: string): string;

  /** The chat that is open. A new one is in `chats` from its first ask, or once it is named. */
  chat: string;
  /** This design's chats, the last one asked in first. */
  chats: DesignChat[];
  startChat(): void;
  openChat(id: string): void;
  /** An empty name goes back to what was first asked. Answers whether it was kept; when not, it has said why. */
  nameChat(id: string, name: string): Promise<boolean>;
  /** All that was asked in it goes; the design stays as it is. Asked first by whoever calls it. */
  removeChat(id: string): Promise<boolean>;

  /** What answers changed, by ask, as far as it is known here. Read it to hear when canUndoAsk may say something else. */
  changes: ReadonlyMap<string, DesignChange>;
  /** Whether what an answer changed can be taken back on its own: nothing of it has been changed since. */
  canUndoAsk(id: string): boolean;
  /** Finds out what these answers changed, for those `changes` lacks: older ones, and those of other chats. */
  learnAsks(ids: readonly string[]): void;
  /** Takes back what an answer changed and nothing else. One step, so it can be undone. */
  undoAsk(id: string): void;

  /** What can be gone back to, newest first; null until loadVersions has read them. */
  versions: DesignVersion[] | null;
  loadVersions(): Promise<void>;
  /** The design as it is now, kept under a name or its time. */
  saveVersion(name?: string): Promise<boolean>;
  nameVersion(id: string, name: string): Promise<boolean>;
  /** The design as it was then. What it is now is kept as a version first, and this is one step, so it can be undone too. */
  restoreVersion(id: string): Promise<boolean>;
  removeVersion(id: string): Promise<boolean>;

  /** Something said once, in the app's own toast. */
  say(text: string, o?: { tone?: "ok" | "bad"; action?: { label: string; run: () => void } }): void;
}

/** One project component, found in its folder (runner/design-scan.ts). */
export interface FoundComponent {
  name: string;
  file: string;
  /** The folder it is in, for grouping: "ui", "cards". */
  group: string;
}
export interface PanelProps {
  ed: DesignEditor;
}
export interface SlotProps extends PanelProps {
  children?: ReactNode;
}
