import type { Does } from "../commands.js";
import { closeLayers, renameLayer } from "../left-asks.js";
import { detachOf, goToSource, makeOf, resetOf } from "../left-parts.js";
/**
 * Package C's commands that work by now. Naming one here turns on its key and lists it; what isn't here does nothing.
 * A function does it from anywhere on the page. null: a part that is on the page hears it with onCommand.
 */
export const DOES: Does = { rename: renameLayer, collapse: closeLayers, makePart: makeOf, resetPart: resetOf, detachPart: detachOf, goToPart: goToSource };
