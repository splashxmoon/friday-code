import type { Does } from "../commands.js";
import { canPick, effects, eyedropper, findControl, selectAlike, swapFill } from "../inspect-acts.js";
/**
 * Package B's commands that work by now. Naming one here turns on its key and lists it; what isn't here does nothing.
 * A function does it from anywhere on the page. null: a part that is on the page hears it with onCommand.
 */
export const DOES: Does = { effects, findControl, selectAlike, swapFill, ...(canPick() ? { eyedropper } : {}) };
