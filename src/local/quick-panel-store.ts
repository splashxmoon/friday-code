import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expire, type PanelSpot, type SideTab, type TabState } from "../quick-panel.js";

/** What the quick start panel keeps between runs: its tabs (closed ones too, they remember the ask), the open tab, the pin, and where it sits on each display. */
export type SideStore = { tabs: SideTab[]; active: string | null; pinned: boolean; spots: Record<string, PanelSpot> };

const STATES: TabState[] = ["working", "needs", "done", "failed"];
const file = (dir: string) => path.join(dir, "quick-panel.json");
const fresh = (): SideStore => ({ tabs: [], active: null, pinned: true, spots: {} });
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const rec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One tab from the file, or null when it is not a usable tab. */
function cleanTab(v: unknown): SideTab | null {
  if (!rec(v)) return null;
  const sid = text(v.sid, 80);
  if (!sid || !STATES.includes(v.state as TabState)) return null;
  const t: SideTab = { sid, invite: text(v.invite, 2000), title: text(v.title, 120), state: v.state as TabState, from: v.from === "elsewhere" ? "elsewhere" : "box", touched: num(v.touched) ? v.touched : 0 };
  if (typeof v.lane === "string") t.lane = v.lane.slice(0, 200);
  if (typeof v.mate === "string") t.mate = v.mate.slice(0, 200);
  if (typeof v.closedOn === "string") t.closedOn = v.closedOn.slice(0, 2000);
  return t;
}

/** One saved spot from the file, or null when it is not a usable spot. */
function cleanSpot(v: unknown): PanelSpot | null {
  if (!rec(v) || !num(v.display) || !num(v.x) || !num(v.y) || !num(v.width) || !num(v.height)) return null;
  if (v.edge !== "left" && v.edge !== "right" && v.edge !== null) return null;
  return { display: v.display, edge: v.edge, x: v.x, y: v.y, width: v.width, height: v.height };
}

/** Reads the panel's saved state. A missing, corrupt or old file gives an empty panel, never an error. Old done tabs are dropped. */
export function loadSide(dir: string, now: number): SideStore {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file(dir), "utf8"));
  } catch {
    return fresh();
  }
  if (!rec(raw)) return fresh();
  const tabs = expire(Array.isArray(raw.tabs) ? raw.tabs.map(cleanTab).filter((t): t is SideTab => t !== null) : [], now);
  const spots: Record<string, PanelSpot> = {};
  if (rec(raw.spots)) for (const [k, v] of Object.entries(raw.spots)) {
    const s = cleanSpot(v);
    if (s) spots[k] = s;
  }
  const active = typeof raw.active === "string" && tabs.some((t) => t.sid === raw.active && t.closedOn === undefined) ? raw.active : null;
  return { tabs, active, pinned: typeof raw.pinned === "boolean" ? raw.pinned : true, spots };
}

/** Writes the panel's state. A failed write is ignored: the panel keeps working, it just forgets next run. */
export function saveSide(dir: string, s: SideStore): void {
  try {
    writeFileSync(file(dir), JSON.stringify(s));
  } catch {}
}
