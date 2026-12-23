import { IS_MAC, shortcut } from "../Shortcuts.js";
import { keyGlyphs } from "./board-script.js";
import { keyFor, type BoardCommand } from "./commands.js";

/** A command's key, as this keyboard names it: what a menu or a tip shows beside it. */
export const keysOn = (cmd: BoardCommand): string | undefined => ((k) => k && shortcut(keyGlyphs(k, IS_MAC)))(keyFor(cmd, IS_MAC));
