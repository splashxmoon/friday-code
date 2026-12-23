import { lazy, Suspense, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { SegmentedControl } from "@/components/affect/segmented-control";
import { codeThread, driverLane } from "../orchestration.js";
import type { SessionState } from "../session/projection.js";
import { TERMINAL_VIEW } from "../terminal-view.js";
import type { SessionEvent } from "../types.js";
import { isLocal } from "./edition.js";
import type { Send } from "./useSession.js";
import "./thread-terminal.css";

/**
 * Chat or Terminal, at the top right of a coding thread (Arun, 2026-12-22: "with the use of terminal.... i think that would be
 * more reliable", then "Add the switch"): one conversation, two views. Chat is the thread as it always was; Terminal is the tool's
 * own interface in the chat's place, on the same conversation (runner/lane-screen.ts). Here is only the switch and which view each
 * thread was left in; the terminal itself, and xterm with it, loads as it is first opened (ThreadTerminal.tsx).
 */
const Pane = lazy(() => import("./ThreadTerminal.js"));

const KEY = "friday.thread-terminal";
/** The threads left in Terminal, as `sid|lane`, the newest last. Kept in this browser; past two hundred the oldest go back to Chat. */
let inTerminal: readonly string[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
})();
const watchers = new Set<() => void>();
export function showTerminal(sid: string, lane: string, on: boolean): void {
  const key = `${sid}|${lane}`;
  if (inTerminal.includes(key) === on) return;
  inTerminal = [...inTerminal.filter((k) => k !== key), ...(on ? [key] : [])].slice(-200);
  try {
    localStorage.setItem(KEY, JSON.stringify(inTerminal));
  } catch {
    // Private browsing: kept for as long as the page is open.
  }
  watchers.forEach((f) => f());
}
export const terminalShown = (sid: string, lane: string) => inTerminal.includes(`${sid}|${lane}`);

/** The lane whose own terminal this person can open here: the thread's driver, its tool running in this Friday, on this computer. */
export function terminalLane(state: SessionState, me: string): string | null {
  const lane = driverLane(state);
  const e = state.engines[lane];
  return TERMINAL_VIEW && isLocal() && codeThread(state) && e?.screen && e.hostId === me ? lane : null;
}

export function ChatOrTerminal({ off, sid, invite, state, events, me, send, children }: { /** Looking at the past. */ off: boolean; sid: string; invite: string; state: SessionState; events: SessionEvent[]; me: string; send: Send; children: ReactNode }) {
  const lane = off ? null : terminalLane(state, me);
  const shown = useSyncExternalStore((f) => (watchers.add(f), () => void watchers.delete(f)), () => !!lane && terminalShown(sid, lane));
  // Once drawn, the chat stays as it is behind the terminal (its draft, its attachments, its place): not drawn at all until then.
  const drawn = useRef(false);
  if (!shown) drawn.current = true;
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // The chat keeps its place here whether or not there is a switch: drawn anew as one came, it would lose what was being typed.
  return (
    <>
      {lane && <div className="tt-bar">
        <span ref={setSlot} className="tt-say" />
        <SegmentedControl<"chat" | "terminal">
          aria-label="View"
          size="sm"
          variant="tray"
          value={shown ? "terminal" : "chat"}
          onChange={(v) => showTerminal(sid, lane, v === "terminal")}
          options={[{ value: "chat", label: "Chat" }, { value: "terminal", label: "Terminal" }]}
        />
      </div>}
      {lane && shown && (
        <Suspense fallback={<div className="tt" />}>
          <Pane key={`${sid}|${lane}`} sid={sid} invite={invite} lane={lane} state={state} events={events} send={send} slot={slot} />
        </Suspense>
      )}
      {drawn.current && <div className="tt-chat" hidden={shown}>{children}</div>}
    </>
  );
}
