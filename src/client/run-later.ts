import { api } from "./api.js";
import type { Identity } from "./storage.js";
import { preferredAccount } from "./Accounts.js";
import type { EngineEffort, EngineMode, EngineTool, IssueRef, PrRef } from "../types.js";
import type { Issue, Pr } from "../github-issue.js";

/**
 * Run later, the page's side (src/later.ts): Today queues a task with the moment to start it; Friday starts it then, as a chat on
 * this computer, if it is running.
 */

/** What the box sends to queue a task. */
export interface LaterBody {
  folder: string;
  ask: string;
  tool: EngineTool;
  mode: EngineMode;
  fullAccess?: boolean;
  model?: string;
  /** The account picked in the box, effort, and the issue or pull request held there: the task runs as the box would have. */
  account?: string;
  effort?: EngineEffort;
  issue?: IssueRef;
  pr?: PrRef;
  title?: string;
  at: number;
}

/** What of the home box comes along when a task is queued from it. */
export interface LaterBox {
  account?: string;
  accounts?: Parameters<typeof preferredAccount>[1];
  effort?: EngineEffort | null;
  levels?: readonly EngineEffort[];
  issue?: Issue | null;
  pr?: Pr | null;
}

/** The person's own zone: times are stored in UTC and shown on this clock. */
export const zoneName = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export const queueLater = (identity: Identity, body: LaterBody) => api<{ task: { id: string } }>(identity, "/api/later", { method: "POST", body: JSON.stringify(body) });
export const cancelLater = (identity: Identity, id: string) => api(identity, `/api/later/${id}`, { method: "DELETE" });
export const runLaterNow = (identity: Identity, id: string) => api(identity, `/api/later/${id}/run`, { method: "POST", body: "{}" });
