import type { Redis } from "ioredis";
import { signInvite } from "./auth.js";
import type { Bus } from "./bus.js";
import { GroupWatch, ownFiles, type GroupDeps } from "./group-run.js";
import type { GroupTask } from "./groups.js";
import { handoffBrief } from "./handoff.js";
import { driverLane, pickHelper } from "./orchestration.js";
import type { SessionCore } from "./session/core.js";
import { laneName } from "./session/core.js";
import { runOf, type SessionState } from "./session/projection.js";
import type { SessionStore } from "./session/store.js";
import type { Sleeps } from "./sleep.js";
import type { SplitThread } from "./thread-split.js";
import { ENGINE_NAMES, ENGINE_TOOLS, MAIN_LANE, type ActorRef, type EngineTool } from "./types.js";
import { titleFromMessage } from "./workspace-model.js";
import { checkCommands, rehearse } from "./thread-combine.js";
import { gateOnLoad, overloaded } from "./check-queue.js";

/**
 * Groups of linked threads, wired to the app (spec 31 phase 3): the watcher's deps, and the person's say over a group (core.group:
 * the budget, an answer to an escalation, the project's Away switch, a linked thread in place of a second agent, an old thread's extra
 * agent moved out). In its own file so app.ts gives it one line.
 */

type Ask = { tool?: EngineTool; folder: string; work: boolean; shared?: boolean };
export interface GroupWireDeps {
  store: SessionStore;
  bus: Pick<Bus, "wake">;
  core: SessionCore;
  redis: Redis;
  prefix: string;
  secret: string;
  teammates: { away(): Promise<unknown> } | null;
  /** The person's computer, asked as Deep Dive asks it (app.ts diveHost): its coding tools. */
  host: (userId: string) => (method: string, params: unknown, ms?: number) => Promise<unknown>;
  outOf: (t: EngineTool) => boolean;
  /** app.ts openThread: a thread of a split opened under its parent, in a copy of its own; its sid. `wait`: once its coding tool is up. */
  openThread(sid: string, lane: string, t: SplitThread, ask: Ask, split: string, brief?: string, wait?: boolean): Promise<string>;
  /** app.ts reopenThread: a thread's coding tool that never started, started again on the same session. */
  reopenThread(sid: string, child: string, t: SplitThread, ask: Ask): void;
  opening: NonNullable<GroupDeps["opening"]>;
  /** app.ts closeLinked: a linked thread closed from the split's card, once nothing would be lost. */
  closeLinked?(parent: string, child: string, by: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Agents asleep on linked threads (sleep.ts). */
  sleepers?: Sleeps["heard"];
  /** A folder's repository, the same for its worktrees: the project a switch is kept for. */
  commonDir(cwd: string): Promise<string>;
  friday: ActorRef;
  /** app.ts: whether a change keeps an agreement, on the cheapest model under the day's cap (GroupDeps.checkAgreement). */
  checkAgreement?: (sid: string, request: string) => Promise<string | null>;
}

const ownerOf = (s: SessionState) => ({ id: s.ownerId, name: s.members[s.ownerId]?.name ?? "" });

export function groupWatch(d: GroupWireDeps): GroupWatch {
  const env = (k: string) => Number(process.env[k]) || undefined;
  /** Hold work back while the computer is overloaded: off only under the test runner, which sets FRIDAY_NO_LOAD_GATE (testEnv). */
  const loadGate = process.env.FRIDAY_NO_LOAD_GATE !== "1";
  const projectKey = async (sid: string) => {
    const e = (await d.store.state(sid)).engines[MAIN_LANE];
    const cwd = e?.copyOf || e?.cwd;
    return cwd ? await d.commonDir(cwd) : "";
  };
  const autoKey = (k: string) => `${d.prefix}group-auto:${k}`;
  const shipKey = (k: string) => `${d.prefix}group-ship:${k}`;
  /** A group's task as the split asked for it, for app.ts openThread. */
  const askedAs = (t: GroupTask, tool?: EngineTool): [SplitThread, Ask] => {
    const on = tool ?? t.tool ?? t.asked?.tool;
    return [
      { title: t.title, task: t.task, does: t.does, ...(t.after.length ? { after: t.after } : {}), ...(t.owns.length ? { owns: t.owns } : {}), ...(!tool && t.ask ? t.ask : {}), ...(t.computer ? { computer: t.computer } : {}) },
      { folder: t.asked?.folder ?? "", work: !!t.asked?.work, ...(on ? { tool: on as EngineTool } : {}), ...(t.shared ? { shared: true } : {}) },
    ];
  };
  const groups = new GroupWatch({
    ...(d.sleepers ? { sleepers: d.sleepers } : {}),
    state: (sid) => d.store.state(sid),
    events: (sid) => d.store.events(sid),
    ...(d.checkAgreement ? { checkAgreement: d.checkAgreement } : {}),
    gone: async (sid) => (await d.store.buried(sid)) || !(await d.store.exists(sid)),
    append: (sid, body, lane) => d.store.append(sid, d.friday, body, lane ? { lane } : {}),
    instruct: async (sid, lane, text, o) => {
      const r = await d.store.append(sid, d.friday, { type: "instruction", text, interrupt: false, ...(o?.agreement ? { agreement: true as const } : {}) }, { lane });
      if (r.ok) void d.bus.wake(sid, lane);
      return r.ok;
    },
    // Another tool for it is the person's own press, answered once it is up; a split's thread starts behind its session.
    open: async (parent, t, o) => d.openThread(parent, driverLane(await d.store.state(parent)), ...askedAs(t, o.tool), t.split, o.brief, !!o.tool),
    opening: d.opening,
    reopen: (parent, sid, t) => d.reopenThread(parent, sid, ...askedAs(t)),
    stop: async (sid) => {
      const st = await d.store.state(sid);
      if (runOf(st, driverLane(st)).status === "running") await d.core.handle(sid, ownerOf(st), { type: "run.pause", ...(driverLane(st) !== MAIN_LANE ? { lane: driverLane(st) } : {}) });
    },
    away: async () => !!(await d.teammates?.away().catch(() => null)),
    autoOn: async (parent) => {
      const k = await projectKey(parent).catch(() => "");
      return !!k && (await d.redis.get(autoKey(k))) === "1";
    },
    setAuto: async (parent, on) => {
      const k = await projectKey(parent);
      if (!k) throw new Error("This thread has no project folder to keep the switch for.");
      if (on) await d.redis.set(autoKey(k), "1");
      else await d.redis.del(autoKey(k));
    },
    shipOn: async (parent) => {
      const k = await projectKey(parent).catch(() => "");
      return !!k && (await d.redis.get(shipKey(k))) === "1";
    },
    setShip: async (parent, on) => {
      const k = await projectKey(parent);
      if (!k) throw new Error("This thread has no project folder to keep the switch for.");
      if (on) await d.redis.set(shipKey(k), "1");
      else await d.redis.del(shipKey(k));
    },
    startSplit: async (parent, id) => !!(await d.core.split?.act(parent, d.friday, { type: "split.act", action: "start", id }))?.ok,
    otherTool: async (parent, not) => {
      const st = await d.store.state(parent);
      const listed = ((await d.host(st.ownerId)("tools", {}, 30_000).catch(() => null)) as { tools?: { tool: EngineTool; path: string | null; loggedIn: boolean | null; unavailable?: string }[] } | null)?.tools ?? [];
      const pick = pickHelper(listed.filter((t) => t.tool !== not), not, undefined, d.outOf);
      return pick?.tool ?? null;
    },
    // The running merged branch: the finished threads merged off the parent's own folder, kept on friday/<branch>-together, not checked
    // (thread-combine.ts rehearse; the parent's agent checks what Bring together lands).
    rehearse: async (parent, threads, agreements) => {
      const target = (await d.store.state(parent)).engines[MAIN_LANE]?.cwd;
      return target ? rehearse(target, threads, null, agreements) : { ok: false, note: "No folder" };
    },
    bring: async (parent, sids, split) => d.core.split?.act(parent, d.friday, { type: "split.act", action: "bring", sids, auto: true, ...(split ? { id: split } : {}) }),
    combining: async (parent) => (await d.core.split?.live?.(parent)) ?? null,
    // As the card over the box does it, in the owner's name: the clash waiting is the last one on the card.
    settleClash: async (parent, keep) => {
      const view = (await d.store.events(parent)).findLast((e) => e.body.type === "split.combine");
      const c = view?.body.type === "split.combine" ? view.body.view.conflicts.at(-1) : undefined;
      if (!c || c.settled) return { ok: false, error: "Nothing here is waiting on a settled file." };
      const s = await d.store.state(parent);
      const r = await d.core.split?.act(parent, { ...ownerOf(s), kind: "human" }, { type: "split.act", action: "settle", file: c.file, keep });
      return r?.ok ? { ok: true } : { ok: false, error: r?.error ?? "It couldn't be settled from here." };
    },
    // The computer's own load, which a test run isn't testing: under `npm test` (scripts/test-group.mjs testEnv) a busy machine held a
    // split's threads back and app-tools.test.ts failed on the load average alone.
    busy: loadGate ? overloaded : () => false,
    checkCommands: async (parent) => {
      const target = (await d.store.state(parent)).engines[MAIN_LANE]?.cwd;
      return target ? checkCommands(target) : [];
    },
    keep: {
      add: async (sid) => void (await d.redis.sadd(`${d.prefix}groups-known`, sid)),
      drop: async (sid) => void (await d.redis.srem(`${d.prefix}groups-known`, sid)),
      all: async () => (await d.redis.smembers(`${d.prefix}groups-known`)).slice(0, 500),
    },
    waits: { quiet: env("FRIDAY_GROUP_QUIET_MS"), noChange: env("FRIDAY_GROUP_NOCHANGE_MS"), batch: env("FRIDAY_GROUP_BATCH_MS"), tick: env("FRIDAY_GROUP_TICK_MS"), claim: env("FRIDAY_GROUP_CLAIM_MS"), start: env("FRIDAY_GROUP_START_MS"), recall: env("FRIDAY_GROUP_RECALL_MS") },
  });
  groups.start();
  // Heavy checks on this computer wait for an overload to ease before a second one starts (check-queue.ts).
  if (loadGate) gateOnLoad();

  d.core.group = {
    act: async (sid, actor, cmd) => {
      const here = await d.store.state(sid);
      const isOwner = here.ownerId === actor.id;
      switch (cmd.action) {
        case "budget":
          if (!cmd.usd) return { ok: false, error: "Say the budget in dollars." };
          await groups.setBudget(sid, cmd.usd);
          return { ok: true };
        case "auto":
          if (!isOwner) return { ok: false, error: "Only the thread's owner can change this." };
          try {
            await groups.setAuto(sid, cmd.on === true);
          } catch (e) {
            return { ok: false, error: (e as Error).message };
          }
          return { ok: true };
        case "ship":
          if (!isOwner) return { ok: false, error: "Only the thread's owner can change this." };
          try {
            await groups.setShip(sid, cmd.on === true);
          } catch (e) {
            return { ok: false, error: (e as Error).message };
          }
          return { ok: true };
        case "answer": {
          const choice = String(cmd.choice);
          if (!["tool", "takeover", "raise", "stop", "dismiss", "decide", "go", "ours", "theirs", "both"].includes(choice)) return { ok: false, error: "Pick one of its answers." };
          const r = await groups.answer(sid, String(cmd.id ?? ""), choice as "tool", { ...(cmd.usd ? { usd: cmd.usd } : {}) });
          return r.ok ? { ok: true, ...(r.sid ? { sid: r.sid, invite: signInvite(d.secret, r.sid, "owner") } : {}) } : r;
        }
        case "link":
        case "move": {
          // One agent per thread (Arun, 2026-12-14: "keep it one agent per thread"): another agent opens as a linked thread filed
          // under this one, and an old thread's extra agent moves out to one, with what it had done as its brief.
          if (here.options.parent) return { ok: false, error: "This is a linked thread already, so it doesn't open linked threads of its own. Open one from the thread it came from." };
          if (here.options.team || here.options.work) return { ok: false, error: "Linked threads are for coding threads." };
          const lane = cmd.action === "move" ? String(cmd.lane ?? "") : driverLane(here);
          if (cmd.action === "move" && (lane === MAIN_LANE || !here.lanes.some((l) => l.id === lane))) return { ok: false, error: "That agent isn't one this thread can move out." };
          const engine = here.engines[lane] ?? here.engines[MAIN_LANE];
          const tool = (cmd.action === "move" ? here.engines[lane]?.tool : (ENGINE_TOOLS as string[]).includes(String(cmd.tool)) ? (cmd.tool as EngineTool) : undefined) ?? undefined;
          if (!tool) return { ok: false, error: cmd.action === "move" ? "That agent has no coding tool to carry on with." : "Pick a coding tool." };
          const folder = engine?.copyOf || engine?.cwd || "";
          const name = cmd.action === "move" ? laneName(here, lane) : ENGINE_NAMES[tool];
          const brief = cmd.action === "move" ? (cmd.task?.trim() ? `${cmd.task.trim()}\n\n` : "") + (handoffBrief(await d.store.events(sid), lane, here.lastSeq + 1) || "") : (cmd.task ?? "");
          // Named for its task when it has one, as any thread is; with none, "<tool> beside <parent>" until the person's first message
          // names it and its branch (core.ts instruct, nameFromFirst).
          const task = cmd.action === "link" ? titleFromMessage(cmd.task ?? "") : "";
          const title = cmd.action === "move" ? `${name} from ${here.title}`.slice(0, 80) : cmd.title?.trim().slice(0, 80) || task || `${name} beside ${here.title}`.slice(0, 80);
          try {
            // Its model and account when the dialog named them (design B, Arun 2026-12-14), checked in openThread as a split's are.
            const run = { ...(cmd.action === "link" && (cmd.model || cmd.account) ? { tool, ...(cmd.model ? { model: cmd.model } : {}), ...(cmd.account ? { account: cmd.account } : {}) } : {}), ...(cmd.action === "link" && cmd.computer && /^[\w.:@-]{1,120}$/.test(cmd.computer) ? { computer: cmd.computer } : {}) };
            const child = await d.openThread(sid, driverLane(here), { title, task: brief, does: "", ...run }, { tool, folder, work: false, ...(cmd.shared && cmd.action === "link" ? { shared: true } : {}) }, "", brief.trim() ? `${brief}\n\n(Started by ${laneName(here, driverLane(here))} from "${here.title}". You are a linked thread of it, in your own copy of the code.)` : "");
            if (cmd.action === "move") await d.core.handle(sid, ownerOf(here), { type: "lane.remove", laneId: lane });
            else if (!task) await d.store.append(child, d.friday, { type: "session.updated", options: { nameFromFirst: true } });
            return { ok: true, sid: child, invite: signInvite(d.secret, child, "owner") };
          } catch (e) {
            return { ok: false, error: (e as Error).message };
          }
        }
        case "note": {
          // Said to a linked thread from its ⋯ on the split's card: an instruction from the person, to its driver.
          const child = String(cmd.sid ?? "");
          const text = String(cmd.text ?? "").trim().slice(0, 6000);
          const kid = child ? await d.store.state(child).catch(() => null) : null;
          if (!kid || kid.options.parent !== sid) return { ok: false, error: "That isn't a linked thread of this one." };
          if (!text) return { ok: false, error: "Say what to tell it." };
          const r = await d.store.append(child, actor, { type: "instruction", text, interrupt: false, attachments: [] }, { lane: driverLane(kid) });
          if (!r.ok) return { ok: false, error: "It couldn't be reached. Open it to see why." };
          void d.bus.wake(child, driverLane(kid));
          return { ok: true };
        }
        case "close": {
          if (!d.closeLinked) return { ok: false, error: "Closing threads isn't here." };
          const r = await d.closeLinked(sid, String(cmd.sid ?? ""), actor.name || "You");
          if (r.ok) groups.schedule(sid, 200);
          return r;
        }
        case "retool": {
          const tool = (ENGINE_TOOLS as string[]).includes(String(cmd.tool)) ? (cmd.tool as EngineTool) : null;
          if (!tool) return { ok: false, error: "Pick a coding tool." };
          const r = await groups.retool(sid, String(cmd.sid ?? ""), tool);
          return r.ok ? { ok: true, sid: r.sid, invite: signInvite(d.secret, r.sid, "owner") } : r;
        }
        case "adopt":
        case "unlink": {
          // A link is its own small record (the research's "what Friday should take"): the child's parent (options.parent) and the
          // parent's thread.started / thread.unlinked. It only groups threads; it never touches git.
          const child = String(cmd.sid ?? "");
          const kid = child ? await d.store.state(child).catch(() => null) : null;
          if (!kid || child === sid) return { ok: false, error: "That thread isn't here." };
          if (kid.ownerId !== here.ownerId) return { ok: false, error: "Only your own threads can be linked." };
          if (cmd.action === "adopt") {
            if (here.options.parent) return { ok: false, error: "That thread is itself a linked thread: link to the thread it came from." };
            if ((await d.store.events(child)).some((e) => e.body.type === "thread.started")) return { ok: false, error: `"${kid.title}" has linked threads of its own, so it can't be one.` };
            if (kid.options.parent) return { ok: false, error: `"${kid.title}" is already linked to another thread. Unlink it there first.` };
            await d.store.append(child, d.friday, { type: "session.updated", options: { parent: sid } });
            await d.store.append(sid, d.friday, { type: "thread.started", sid: child, title: kid.title, tool: kid.engines[driverLane(kid)]?.tool ?? "", invite: signInvite(d.secret, child, "owner"), fromName: "You" });
          } else {
            if (kid.options.parent !== sid) return { ok: false, error: `"${kid.title}" isn't linked to this thread.` };
            await d.store.append(child, d.friday, { type: "session.updated", options: { parent: "" } });
            await d.store.append(sid, d.friday, { type: "thread.unlinked", sid: child, title: kid.title });
          }
          groups.schedule(sid, 200);
          return { ok: true };
        }
        case "commit": {
          // A linked thread in the parent's own worktree commits only the files it changed itself, with its own message: history stays
          // per thread, and each can be taken back alone (Arun's go, 2026-12-14).
          const child = String(cmd.sid ?? sid);
          const kid = await d.store.state(child).catch(() => null);
          if (!kid) return { ok: false, error: "That thread isn't here." };
          const lane = driverLane(kid);
          const cwd = kid.engines[lane]?.cwd ?? "";
          const mine = ownFiles(kid, lane);
          if (!mine.length) return { ok: false, error: `"${kid.title}" has no changes of its own to commit.` };
          const r = await d.core.handle(child, ownerOf(kid), { type: "folder.commit", message: `${kid.title}\n\nFrom the linked thread "${kid.title}" (${mine.length} file${mine.length === 1 ? "" : "s"}).`, only: mine, ...(lane !== MAIN_LANE ? { lane } : {}) });
          void cwd;
          return r.ok ? { ok: true } : { ok: false, error: r.error };
        }
      }
      return { ok: false, error: "Unknown action." };
    },
  };
  return groups;
}
