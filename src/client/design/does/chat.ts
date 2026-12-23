import { showPanel, type Does } from "../commands.js";
/**
 * Package D's commands that work by now. Naming one here turns on its key and lists it; what isn't here does nothing.
 * A function does it from anywhere on the page. null: a part that is on the page hears it with onCommand.
 */
export const DOES: Does = {
  // Read when they are wanted: the board's frame and its tests read this table too, and need none of the panels.
  saveVersion: (ed) => void import("../Versions.js").then((m) => m.keepOne(ed, () => showPanel("versions"))),
  versions: null,
  copyPng: (ed) => void import("../export-work.js").then((m) => m.copyPng(ed)),
  export: null,
};
