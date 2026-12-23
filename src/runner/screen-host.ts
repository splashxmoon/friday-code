import { randomUUID } from "node:crypto";
import type { Ask } from "../ask-parse.js";
import { claudeAnswerInput, claudeQuestions, NOBODY_ANSWERED } from "../live-question.js";
import type { EngineMode } from "../types.js";
import { askedItem, claude, SHELL_TOOLS, type AdapterOut } from "./adapters.js";
import type { ScreenHost, ScreenTurn } from "./lane-screen.js";

/**
 * What a lane's runner does for its tool while it is in its own terminal (lane-screen.ts): a turn there read by the chat's own
 * reader, and its questions put to the person as the chat's own cards, answered there or on the screen, whichever comes first.
 */
export interface ScreenDeps {
  key: string;
  mode(): EngineMode;
  log(line: string): void;
  send(m: unknown): void;
  forward(out: AdapterOut): void;
  /** Put a question to the person; `requestId` is how it is settled again. */
  put(ask: { scope: "commands" | "turn"; item: string; requestId: string; input: Record<string, unknown>; reply?: (yes: boolean) => void; answer?: (text: string | null) => void; questions?: Ask[] }): void;
  /** Take one back, answered on the screen: the id its card went out under, or null when it was only waiting its turn. */
  take(requestId: string): string | null;
  moved(id: string): void;
  over(): void;
  closed(quit: boolean): void;
}

/** How long the session gets to write a turn's start down before what follows goes anyway. */
const GO_MS = 10_000;

type Put = Parameters<ScreenDeps["put"]>[0];

interface Held {
  tool: string;
  input: string;
  put: Put;
  /** Leave it to the dialog on the screen. */
  drop(): void;
}

export function screenHost(d: ScreenDeps): ScreenHost & { go(id: string): void } {
  const waiting = new Map<string, () => void>();
  const asks = new Map<string, Held>();
  /** The steps begun and not finished, by the tool's id for each: which question a finished one answers. */
  const steps = new Map<string, { tool: string; input: string }>();
  let read: (line: string) => AdapterOut[] = () => [];
  const reader = () => claude.parser({ prompt: "", resumeId: null, mode: d.mode(), system: "" });
  /** The tokens of each of the turn's calls to the model, the last said for each. */
  let used = new Map<string, Record<string, number>>();
  let model = "";

  const settle = (requestId: string, approve: boolean) => {
    const a = asks.get(requestId);
    if (!a) return;
    asks.delete(requestId);
    a.drop();
    const card = d.take(requestId);
    if (card) d.send({ kind: "screen.answered", id: card, approve });
  };
  const settleAll = (approve: boolean) => [...asks.keys()].forEach((k) => settle(k, approve));

  return {
    key: d.key,
    log: d.log,
    send: d.send,
    go: (id) => (waiting.get(id)?.(), void waiting.delete(id)),
    begin(id: string, turn: ScreenTurn) {
      read = reader();
      steps.clear();
      used = new Map();
      return new Promise<void>((resolve) => {
        const t = setTimeout(resolve, GO_MS);
        waiting.set(id, () => (clearTimeout(t), resolve()));
        d.send({ kind: "screen.turn", id, key: turn.key, text: turn.text });
      });
    },
    say(line) {
      const m = JSON.parse(line) as { message?: { id?: string; model?: string; usage?: Record<string, number>; content?: unknown } };
      for (const b of Array.isArray(m.message?.content) ? (m.message.content as Record<string, unknown>[]) : []) {
        if (b?.type === "tool_use") steps.set(String(b.id), { tool: String(b.name), input: JSON.stringify(b.input ?? {}) });
        if (b?.type !== "tool_result") continue;
        const step = steps.get(String(b.tool_use_id));
        steps.delete(String(b.tool_use_id));
        const asked = step && [...asks].find(([, a]) => a.tool === step.tool && a.input === step.input);
        if (asked) settle(asked[0], b.is_error !== true);
      }
      if (m.message?.usage && m.message.id) used.set(m.message.id, m.message.usage), (model = m.message.model || model);
      for (const out of read(line)) d.forward(out);
    },
    over() {
      const n = (u: Record<string, number>, k: string) => Number(u[k]) || 0;
      const all = [...used.values()];
      const last = all.at(-1);
      const sum = (k: string) => all.reduce((s, u) => s + n(u, k), 0);
      if (last) {
        const cacheWrite = sum("cache_creation_input_tokens");
        const context = n(last, "input_tokens") + n(last, "cache_creation_input_tokens") + n(last, "cache_read_input_tokens");
        d.forward({ kind: "usage", input: sum("input_tokens") + cacheWrite, cached: sum("cache_read_input_tokens"), output: sum("output_tokens"), context, cacheWrite, ...(model ? { model } : {}) } as AdapterOut);
      }
      d.over();
    },
    ask: (e, signal) =>
      new Promise((resolve) => {
        const requestId = randomUUID();
        const tool = String(e.tool_name ?? "");
        const input = (e.tool_input && typeof e.tool_input === "object" ? e.tool_input : {}) as Record<string, unknown>;
        const decide = (decision: Record<string, unknown>) => (asks.delete(requestId), resolve({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision } }));
        // Full access asks nobody, here as in the chat. Only while it is still in the mode Friday started it in: the person can
        // change that at its keyboard, to be asked.
        const own = tool === "AskUserQuestion" || tool === "ExitPlanMode";
        if (d.mode() === "full" && !own && e.permission_mode === "acceptEdits") return decide({ behavior: "allow" });
        const questions = tool === "AskUserQuestion" ? claudeQuestions(input) : [];
        // Nothing Friday can show (a question with no words): on the screen alone.
        if (tool === "AskUserQuestion" && !questions.length) return resolve(null);
        const put = (p: Put) => (asks.set(requestId, { tool, input: JSON.stringify(input), put: p, drop: () => resolve(null) }), d.put(p));
        // Answered No on the screen, or the turn stopped there: Claude Code ends the hook that waits.
        signal.addEventListener("abort", () => settle(requestId, false));
        if (questions.length)
          return put({
            scope: "turn",
            item: questions[0]!.question,
            questions,
            requestId,
            input,
            answer: (text) => decide(text === null ? { behavior: "deny", message: NOBODY_ANSWERED } : { behavior: "allow", updatedInput: claudeAnswerInput(input, questions, text) }),
          });
        const { scope, item } = tool === "ExitPlanMode" ? { scope: "turn" as const, item: "carry out its plan" } : askedItem(tool, input);
        put({ scope, item: item || tool, requestId, input, reply: (yes) => decide(yes ? { behavior: "allow" } : { behavior: "deny", message: "The person said no to that. Don't try to get round it: do it another way, or ask them what they would rather." }) });
      }),
    asking: () => asks.size > 0,
    pressed() {
      // A command answered on the screen can run for minutes before its result says so. One question is up at a time there, the oldest;
      // the others' own results follow at once.
      const first = [...asks].find(([, a]) => SHELL_TOOLS.includes(a.tool) || a.tool.startsWith("mcp__"));
      if (first) settle(first[0], true);
    },
    settled: () => settleAll(false),
    again: () => {
      for (const [requestId, a] of asks) d.take(requestId), d.put(a.put);
    },
    moved: d.moved,
    closed(quit) {
      for (const [id, go] of waiting) go(), waiting.delete(id);
      settleAll(false);
      d.closed(quit);
    },
  };
}
