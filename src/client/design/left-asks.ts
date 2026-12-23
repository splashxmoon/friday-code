import { showPanel } from "./commands.js";
import type { DesignEditor } from "./types.js";

/** What the layers list is asked for from elsewhere: it may be behind another tab, and does it once it is in front. */
type Ask = { t: "rename"; id: string } | { t: "close" };
let ask: Ask | null = null;
const EVENT = "friday:design-layers";
const send = (a: Ask) => {
  ask = a;
  showPanel("layers");
  dispatchEvent(new Event(EVENT));
};
/** Hears them until what it answers is called, one that came before it was there too. */
export function onLayersAsk(fn: (a: Ask) => void): () => void {
  const hear = () => {
    const a = ask;
    ask = null;
    if (a) fn(a);
  };
  hear();
  addEventListener(EVENT, hear);
  return () => removeEventListener(EVENT, hear);
}
/** The name of what is picked, changed where it is listed: the last one of several. */
export function renameLayer(ed: DesignEditor): void {
  const id = ed.sel.nodes.at(-1) ?? ed.sel.frame;
  if (id) send({ t: "rename", id });
}
export const closeLayers = (): void => send({ t: "close" });
