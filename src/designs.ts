import { createHash } from "node:crypto";
import type http from "node:http";
import type { Redis } from "ioredis";
import { OUTAGE } from "./agent-mesh.js";
import type { Blobs } from "./blobs.js";
import { readAnswer } from "./design-answer.js";
import { pageOf } from "./design-guides.js";
import {
  chatName,
  chatOf,
  chatsOf,
  cleanFrames,
  cleanNotes,
  cleanTokens,
  cleanUses,
  designId,
  escapeHtml,
  findNode,
  FIRST_CHAT,
  isDesignId,
  layerName,
  MAX_ASSET_BYTES,
  MAX_DESIGN_BYTES,
  MAX_FRAMES,
  MAX_NODES,
  pathTo,
  walk,
  writeHtml,
  writeStyle,
  type AskDoing,
  type DesignAsk,
  type DesignAssets,
  type DesignCard,
  type DesignChange,
  type DesignChat,
  type DesignDoc,
  type DesignFrame,
  type DesignToken,
  type DesignVersion,
  type DNode,
  type TokenKind,
  type VersionWhy,
} from "./design-model.js";
import { syncParts, unlooped } from "./design-parts.js";
import { originOf } from "./design-pictures.js";
import { json, readBody, readJson, str } from "./http-util.js";
import type { Account } from "./identity-types.js";
import { clockUntil, limitHit, planLimitHit, policyFlagged, signedOut } from "./limit-reset.js";
import type { DesignScan, ScanComponent } from "./runner/design-scan.js";
import { ENGINE_NAMES, ENGINE_TOOLS, toolList, type EngineTool } from "./types.js";

/**
 * Designs, kept (the Design page; Arun, 2026-12-22: "a design tab page kinda like figma but you can design components and send it to
 * sessions … go all out"). docs/superpowers/specs/2026-12-22-design-page-design.md is the whole of it.
 *
 * Here: saving, so that two windows, or a person and a thread's agent, can work on one design and neither loses anything (a save
 * names the rev it was made from, checked and written in one step); its pictures; and asking the person's own coding tool to
 * draw. The tool only writes an answer, streamed to the page as it comes. The page puts it on the board (design-answer.ts), so it
 * is one step to undo. An ask runs on with nobody looking and is kept, to be put on when the design is next opened.
 */

/** Said to the person as it is, with the status it is answered with. */
export class DesignError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** The newest asks keep the whole of what was written. An older one keeps what the chat shows of it (shortAnswer), so no chat loses a line. */
const ANSWERS_WHOLE = 40;
/** What a design's chats may hold. At the most, the next is refused in words: nothing is let go of without being asked. */
export const MAX_CHATS = 200;
export const MAX_ASKS = 1000;
/** Pictures one ask may bring. */
export const MAX_ASK_PICTURES = 6;
/** Versions kept by themselves: the oldest go first. Those the person named or saved stay until they are deleted. */
export const AUTO_VERSIONS = 60;
export const MAX_VERSIONS = 100;
/** All of one design's pictures together, as they are kept; and, apart from them, all that its asks were sent with. */
const MAX_PICTURES = 24_000_000;
const MAX_REFS = 60_000_000;
/** A picture nothing uses is only let go to make room, and never one taken off the board a moment ago: undo may want it back. */
const PICTURE_REST = 60 * 60_000;
/** An adjusted one can be made again from the one it was. */
const MADE_REST = 10 * 60_000;
const MAX_COVER = 200_000;
/** More than any model writes in one answer. */
const MAX_ANSWER = 1_000_000;
/** How often a running ask says it is alive, and how long it is believed. */
const BEAT_MS = 4000;
const BUSY_MS = 15_000;

/**
 * Checks the rev and writes the design, its card and its new rev, in one step: 1 written, 0 somebody saved first, -1 it is gone.
 * An empty base is a new design.
 */
const SAVE_LUA = `
local at = redis.call("hget", KEYS[1], ARGV[1])
if ARGV[2] == "" then
  if at then return 0 end
elseif not at then
  return -1
elseif at ~= ARGV[2] then
  return 0
end
redis.call("hset", KEYS[1], ARGV[1], ARGV[3])
redis.call("set", KEYS[2], ARGV[4])
redis.call("hset", KEYS[3], ARGV[1], ARGV[5])
return 1
`;
const DROP_LUA = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

type Saved = { ok: true; design: DesignDoc } | { ok: false; theirs: DesignDoc | null };
/** What a page or an agent may send of a design; the rest is Friday's to say. */
export type DesignInput = { page?: unknown; name?: unknown; folder?: unknown; frames?: unknown; tokens?: unknown; notes?: unknown; uses?: unknown };
/** An ask without what it wrote: what is polled. */
export type AskBrief = Omit<DesignAsk, "answer">;

const nameOf = (v: unknown, or: string) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 120) : "") || or;
function parse<T>(raw: string | null | undefined): T | null {
  try {
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** How often each variable is used in some frames, by name. */
export function tokensUsed(frames: readonly DesignFrame[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of frames)
    walk(f.root, (n) => {
      for (const s of [n.style, ...Object.values(n.states ?? {})]) for (const v of Object.values(s ?? {})) for (const m of v.matchAll(/var\(\s*(--[\w-]+)/g)) out.set(m[1]!, (out.get(m[1]!) ?? 0) + 1);
    });
  return out;
}
const assetsIn = (text: string) => new Set([...text.matchAll(/\basset:([a-z0-9]+)/g)].map((m) => m[1]!));

/** What a chat shows of an answer, in the form the answer came in: what was said, and which frames and parts it drew, with nothing in them. */
export function shortAnswer(answer: string): string {
  const a = readAnswer(answer, new Set());
  const at = (o: Record<string, string | number | null | undefined>) =>
    Object.entries(o)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => ` ${k}="${escapeHtml(String(v)).replace(/"/g, "&quot;")}"`)
      .join("");
  const done = <T extends { whole: boolean; ended?: boolean }>(l: T[]) => l.filter((p) => p.whole || p.ended).slice(0, 60);
  return [
    a.say ? `<say>${escapeHtml(a.say)}</say>` : "",
    ...done(a.frames).map((f) => `<frame${at({ name: f.name, w: f.w, h: f.h, replace: f.replace })}>${f.root ? "<div></div>" : ""}</frame>`),
    ...done(a.edits).map((e) => `<edit${at({ node: e.node })}>${e.root ? `<${e.root.tag === "#text" ? "span" : e.root.tag}${at({ "data-name": layerName(e.root) })}></${e.root.tag === "#text" ? "span" : e.root.tag}>` : ""}</edit>`),
  ].join("");
}
/** A version as it is kept: with the file it is in, the pictures it shows, and whether what its answer changed is kept beside it. */
type KeptVersion = DesignVersion & { file: string; assets: string[]; change?: true; before?: string[] };
/** A version as the page is told of it. `before`: the asks it is the design from before, having been the same as this one when they were asked. */
export type ListedVersion = DesignVersion & { before?: string[] };
/** What a version has in it. */
export type VersionDoc = Pick<DesignDoc, "name" | "frames" | "tokens" | "notes" | "page">;

/** More elements than a design holds: said, rather than the end of it quietly left out by cleanFrames. */
function tooMany(frames: unknown): boolean {
  if (!Array.isArray(frames)) return false;
  let n = 0;
  const stack: unknown[] = frames.map((f) => (f as { root?: unknown } | null)?.root);
  while (stack.length && n <= MAX_NODES) {
    const x = stack.pop() as { children?: unknown } | null | undefined;
    if (!x || typeof x !== "object") continue;
    n++;
    if (Array.isArray(x.children)) for (const c of x.children) stack.push(c);
  }
  return n > MAX_NODES || frames.length > MAX_FRAMES;
}
const TOO_BIG = "This design is too big to save. Take out a frame, or start another design for part of it.";

/** A design as the shelf shows it: its first frame that is small enough to send for a picture this size. */
function cardOf(d: DesignDoc): DesignCard {
  const cover = d.frames.find((f) => JSON.stringify(f).length <= MAX_COVER) ?? null;
  const used = cover ? tokensUsed([cover]) : new Map();
  return { id: d.id, name: d.name, ...(d.folder ? { folder: d.folder } : {}), frames: d.frames.length, cover, tokens: d.tokens.filter((t) => used.has(t.name)), updatedAt: d.updatedAt };
}

export class Designs {
  /** The asks running in this process: how to stop one, and what it has written so far. */
  private live = new Map<string, { ac: AbortController; text: string; doing?: AskDoing }>();
  private running = new Set<Promise<unknown>>();

  /**
   * `files`: where the pictures go, beside the uploads (blobs.ts). Not in Redis with the rest: on this computer that is one file,
   * written whole a moment after anything changes.
   */
  constructor(
    private redis: Redis,
    private prefix: string,
    private files: Blobs,
  ) {}
  private get revs() {
    return `${this.prefix}design-revs`;
  }
  private get cards() {
    return `${this.prefix}designs`;
  }
  private docKey = (id: string) => `${this.prefix}design:${id}`;
  /** Each picture's time and size, by its id. The picture is in a file of its own (fileKey). */
  private assetsKey = (id: string) => `${this.prefix}design-assets:${id}`;
  private fileKey = (id: string, asset = "") => `design-${id}${asset ? `/${asset}` : ""}`;
  private asksKey = (id: string) => `${this.prefix}design-asks:${id}`;
  private answersKey = (id: string) => `${this.prefix}design-answers:${id}`;
  private appliedKey = (id: string) => `${this.prefix}design-applied:${id}`;
  /** Chats the person named, or made: the rest of what a chat is comes from its asks. */
  private chatsKey = (id: string) => `${this.prefix}design-chats:${id}`;
  /** Pictures asks were sent with, as assetsKey has those on the board. */
  private refsKey = (id: string) => `${this.prefix}design-refs:${id}`;
  private versionsKey = (id: string) => `${this.prefix}design-versions:${id}`;
  private busyKey = (id: string) => `${this.prefix}design-busy:${id}`;
  private stopKey = (ask: string) => `${this.prefix}design-stop:${ask}`;

  // ── Designs ──

  /** Every design in a line each, newest first. */
  async all(): Promise<DesignCard[]> {
    return Object.values(await this.redis.hgetall(this.cards))
      .flatMap((raw) => parse<DesignCard>(raw) ?? [])
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
  /** The shelf: newest first, with the covers, and the pictures they show, while there is room for them. */
  async list(): Promise<DesignCard[]> {
    const all = await this.all();
    let room = 4_000_000;
    let covers = 6_000_000;
    for (const c of all) {
      const cover = c.cover ? JSON.stringify(c.cover) : "";
      if ((covers -= cover.length) < 0) c.cover = null;
      const ids = c.cover && room > 0 ? [...assetsIn(cover)].slice(0, 12) : [];
      if (!ids.length) continue;
      const assets = await this.assets(c.id, ids);
      const size = Object.values(assets).reduce((n, a) => n + a.length, 0);
      if (size > room) continue;
      room -= size;
      c.assets = assets;
    }
    return all;
  }
  /** The design, held to today's rules: one saved before a value was refused opens without that value, and is saved so next time. */
  async get(id: string): Promise<DesignDoc | null> {
    const d = await this.asSaved(id);
    return d && { ...(({ page: _, ...rest }) => rest)(d), ...pageOf(d), frames: cleanFrames(d.frames), tokens: cleanTokens(d.tokens) };
  }
  private async asSaved(id: string): Promise<DesignDoc | null> {
    return parse<DesignDoc>(await this.redis.get(this.docKey(id)));
  }
  /** Its rev, or null when there is no such design. */
  async rev(id: string): Promise<number | null> {
    const at = await this.redis.hget(this.revs, id);
    return at === null ? null : Number(at);
  }
  private async write(d: DesignDoc, base: string): Promise<1 | 0 | -1> {
    const text = JSON.stringify(d);
    if (Buffer.byteLength(text) > MAX_DESIGN_BYTES) throw new DesignError(TOO_BIG, 413);
    return Number(await this.redis.eval(SAVE_LUA, 3, this.revs, this.docKey(d.id), this.cards, d.id, base, String(d.rev), text, JSON.stringify(cardOf(d)))) as 1 | 0 | -1;
  }
  async create(from: DesignInput, by: string): Promise<DesignDoc> {
    if (tooMany(from.frames)) throw new DesignError(TOO_BIG, 413);
    const now = Date.now();
    const folder = str(from.folder, 600);
    const d: DesignDoc = { id: designId("d"), name: nameOf(from.name, "Untitled"), ...(folder ? { folder } : {}), frames: cleanFrames(from.frames), tokens: cleanTokens(from.tokens), notes: cleanNotes(from.notes), uses: [], ...pageOf(from), rev: 1, by, createdAt: now, updatedAt: now };
    if ((await this.write(d, "")) !== 1) throw new DesignError("Couldn't make the design. Try again.", 500);
    return d;
  }
  /** Saves over rev `base`. Somebody saved first: theirs, for the page to put the two together and save again. */
  async save(id: string, base: number, from: DesignInput): Promise<Saved> {
    const cur = await this.asSaved(id);
    if (!cur || cur.rev !== base) return { ok: false, theirs: cur && (await this.get(id)) };
    if (tooMany(from.frames)) throw new DesignError(TOO_BIG, 413);
    const folder = str(from.folder, 600);
    const d: DesignDoc = {
      id,
      name: nameOf(from.name, cur.name),
      ...(folder ? { folder } : {}),
      frames: cleanFrames(from.frames),
      tokens: cleanTokens(from.tokens),
      notes: cleanNotes(from.notes),
      uses: cleanUses(from.uses),
      ...pageOf(from),
      rev: base + 1,
      by: cur.by,
      createdAt: cur.createdAt,
      updatedAt: Date.now(),
    };
    const r = await this.write(d, String(base));
    return r === 1 ? { ok: true, design: d } : { ok: false, theirs: r === 0 ? await this.get(id) : null };
  }
  /** Reads, changes and saves, again on the newest whenever somebody saved in between: how a thread's agent changes a design. */
  async change(id: string, fn: (d: DesignDoc) => DesignDoc | Promise<DesignDoc>): Promise<DesignDoc | null> {
    for (let i = 0; i < 6; i++) {
      const cur = await this.get(id);
      if (!cur) return null;
      const to = await fn(cur);
      if (to === cur) return cur;
      const next = unlooped(syncParts(cur, to));
      const r = await this.save(id, cur.rev, next);
      if (r.ok) return r.design;
      if (!r.theirs) return null;
      await new Promise((ok) => setTimeout(ok, 20 + Math.random() * 60 * i));
    }
    throw new DesignError("Somebody is changing this design right now. Try again in a moment.", 409);
  }
  async remove(id: string): Promise<boolean> {
    const had = await this.redis.hdel(this.revs, id);
    for (const a of await this.briefs(id)) if (a.status === "working") await this.end(a.id);
    await this.redis.hdel(this.cards, id);
    await this.redis.del(this.docKey(id), this.assetsKey(id), this.asksKey(id), this.answersKey(id), this.appliedKey(id), this.busyKey(id), this.chatsKey(id), this.refsKey(id), this.versionsKey(id));
    if (isDesignId(id)) await this.files.removeAll?.(this.fileKey(id)).catch(() => {});
    return had > 0;
  }
  /** A copy with its pictures and notes; not where it was used, nor what was asked. */
  async duplicate(id: string, by: string): Promise<DesignDoc | null> {
    const d = await this.get(id);
    if (!d) return null;
    const copy = await this.create({ ...d, name: `${d.name.slice(0, 115)} copy` }, by);
    const drawn = await this.assets(id, [...assetsIn(JSON.stringify(d.frames))]);
    // An adjusted picture goes with the one it was made from, so it can still be put back there.
    const from = Object.values(drawn).flatMap((v) => originOf(v)?.from ?? []);
    for (const [k, v] of Object.entries({ ...(await this.assets(id, from)), ...drawn })) await this.putAsset(copy.id, k, v);
    return copy;
  }

  // ── Pictures ──

  /** Its pictures by id: all of them, or the ones named. */
  async assets(id: string, only?: string[]): Promise<DesignAssets> {
    const kept = new Set(await this.redis.hkeys(this.assetsKey(id)));
    const ids = only ? only.filter((a) => kept.has(a)) : [...kept];
    const all = await Promise.all(ids.map(async (a) => [a, (await this.files.get(this.fileKey(id, a)).catch(() => null))?.toString("latin1") ?? ""] as const));
    return Object.fromEntries(all.filter(([, v]) => v));
  }
  private async putAsset(id: string, asset: string, url: string, key = this.assetsKey(id)): Promise<void> {
    await this.files.put(this.fileKey(id, asset), Buffer.from(url, "latin1"), "text/plain").catch((e: Error) => {
      console.error("[design] a picture couldn't be written:", e.message);
      throw new DesignError("That picture couldn't be kept. Try again.", 500);
    });
    const from = originOf(url)?.from;
    await this.redis.hset(key, asset, `${Date.now()} ${url.length}${from ? ` ${from}` : ""}`);
  }
  /** Keeps a picture and answers its id, the same one for the same picture. */
  async addAsset(id: string, data: unknown): Promise<string> {
    const used = async () => new Set([...assetsIn(`${(await this.redis.get(this.docKey(id))) ?? ""}${(await this.redis.hvals(this.answersKey(id))).join("")}`), ...(await this.kept(id)).flatMap((v) => v.assets)]);
    return this.keepPicture(id, cleanPicture(data), "a", this.assetsKey(id), MAX_PICTURES, used, "This design holds as many pictures as it can. Use a smaller one, or start another design for it.");
  }
  /**
   * Keeps a picture for an ask, for the coding tool to look at (DesignAsk.pictures). It is never on the board, nor sent with the design:
   * the page shows it from its own address.
   */
  async addPicture(id: string, data: unknown): Promise<string> {
    const url = cleanPicture(data);
    // A drawing is made a picture by the page: what a tool is shown is one it can read.
    if (/^data:image\/svg/i.test(url)) throw new DesignError("Use a PNG, JPEG, WebP or GIF for this.");
    const used = async () => new Set((await this.briefs(id)).flatMap((a) => a.pictures ?? []));
    return this.keepPicture(id, url, "r", this.refsKey(id), MAX_REFS, used, "This design's chats hold as many pictures as they can. Delete a chat you're done with to make room.");
  }
  /** Pictures asks were sent with, as data URLs, in the order asked for; one that is gone is left out. */
  async pictures(id: string, ids: readonly string[]): Promise<{ id: string; url: string }[]> {
    const kept = new Set(await this.redis.hkeys(this.refsKey(id)));
    const all = await Promise.all(ids.filter((a) => kept.has(a)).map(async (a) => ({ id: a, url: (await this.files.get(this.fileKey(id, a)).catch(() => null))?.toString("latin1") ?? "" })));
    return all.filter((p) => p.url);
  }
  private async keepPicture(id: string, url: string, letter: "a" | "r", key: string, most: number, inUse: () => Promise<Set<string>>, full: string): Promise<string> {
    const asset = `${letter}${createHash("sha256").update(url).digest("hex").slice(0, 20)}`;
    if ((await this.rev(id)) === null) throw new DesignError(GONE, 404);
    const kept = Object.entries(await this.redis.hgetall(key)).map(([a, v]) => ({ a, at: Number(v.split(" ")[0]), size: Number(v.split(" ")[1]), from: v.split(" ")[2] }));
    if (kept.some((k) => k.a === asset)) return asset;
    let size = kept.reduce((n, k) => n + k.size, 0) + url.length;
    if (size > most) {
      const used = await inUse();
      // What an adjusted one was made from is in use with it. One nobody uses is a slider that went on: made again from that in a moment.
      for (const k of kept) if (k.from && used.has(k.a)) used.add(k.from);
      const mine = originOf(url)?.from;
      if (mine) used.add(mine);
      const old = kept.filter((k) => !used.has(k.a) && Date.now() - k.at > (k.from ? MADE_REST : PICTURE_REST)).sort((x, y) => Number(!x.from) - Number(!y.from) || x.at - y.at);
      for (const k of old) {
        if (size <= most) break;
        await this.redis.hdel(key, k.a);
        await this.files.removeAll?.(this.fileKey(id, k.a)).catch(() => {});
        size -= k.size;
      }
      if (size > most) throw new DesignError(full, 413);
    }
    await this.putAsset(id, asset, url, key);
    return asset;
  }
  /** A tree with the pictures written into it kept beside the design instead, so its text stays small to save, send and read. */
  async adopt(id: string, root: DNode): Promise<DNode> {
    const keep = async (v: string): Promise<string> => {
      if (v.length < 2000 || !/data:image\//i.test(v)) return v;
      const whole = /^\s*data:image\//i.test(v) ? v.trim() : null;
      if (whole) return this.addAsset(id, whole).then((a) => `asset:${a}`, () => v);
      let out = v;
      for (const m of v.matchAll(/url\(\s*(["']?)(data:image\/[^"')]+)\1\s*\)/gi)) {
        const a = await this.addAsset(id, m[2]!).catch(() => "");
        if (a) out = out.replace(m[0], () => `url(asset:${a})`);
      }
      return out;
    };
    /** Every text in it: a hover's picture and one in a fill that is turned off as much as one that shows. */
    const each = async <T,>(v: T): Promise<T> => {
      if (typeof v === "string") return (await keep(v)) as T;
      if (!v || typeof v !== "object") return v;
      const out = (Array.isArray(v) ? [] : {}) as Record<string, unknown>;
      for (const [k, x] of Object.entries(v)) out[k] = await each(x);
      return out as T;
    };
    const step = async (n: DNode): Promise<DNode> => {
      const children: DNode[] = [];
      for (const c of n.children) children.push(await step(c));
      return { ...n, attrs: await each(n.attrs), style: await each(n.style), ...(n.states ? { states: await each(n.states) } : {}), ...(n.off ? { off: await each(n.off) } : {}), children };
    };
    return step(root);
  }

  // ── Asking ──

  /** What was asked, the last one last, without what came of it. One a restart cut off is said as failed. */
  async briefs(id: string): Promise<AskBrief[]> {
    const all = Object.values(await this.redis.hgetall(this.asksKey(id)))
      .flatMap((raw) => parse<AskBrief>(raw) ?? [])
      .sort((a, b) => a.at - b.at);
    if (!all.some((a) => a.status === "working" && !this.live.has(a.id))) return all;
    const busy = await this.redis.get(this.busyKey(id));
    return Promise.all(
      all.map(async (a) => {
        if (a.status !== "working" || a.id === busy || this.live.has(a.id)) return a;
        // One that ended between the two looks above has said how by now: it does that before it gives its turn back.
        const now = parse<AskBrief>(await this.redis.hget(this.asksKey(id), a.id));
        if (!now || now.status !== "working") return now ?? a;
        const cut: AskBrief = { ...a, status: "failed", error: CUT_OFF };
        await this.redis.hset(this.asksKey(id), a.id, JSON.stringify(cut));
        return cut;
      }),
    );
  }
  /** What was asked and what was written, the last one last. One still being written comes as far as it is this moment. */
  async asks(id: string): Promise<DesignAsk[]> {
    const [briefs, answers] = await Promise.all([this.briefs(id), this.redis.hgetall(this.answersKey(id))]);
    return briefs.map((a) => {
      const l = this.live.get(a.id);
      return { ...a, answer: l?.text ?? answers[a.id] ?? "", ...(l?.doing ? { doing: l.doing } : {}) };
    });
  }
  /** Something the tool did on the way, said by the computer it runs on: kept while it runs, for every window. Answers all of it. */
  does(ask: string, d: unknown): AskDoing | null {
    const l = this.live.get(ask);
    const said = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 160) : "");
    const step = said((d as { step?: unknown } | null)?.step);
    const thought = said((d as { thought?: unknown } | null)?.thought);
    if (!l || (!step && !thought)) return null;
    const steps = l.doing?.steps ?? [];
    // The same file opened twice over is one step; a tool that never stops looking keeps its last hundred.
    l.doing = step ? { steps: steps.at(-1) === step ? steps : [...steps, step].slice(-100) } : { steps, thought };
    return l.doing;
  }
  /** One of them. */
  async getAsk(id: string, ask: string): Promise<DesignAsk | null> {
    const a = (await this.briefs(id)).find((x) => x.id === ask);
    return a ? { ...a, answer: this.live.get(ask)?.text ?? (await this.redis.hget(this.answersKey(id), ask)) ?? "" } : null;
  }
  private async keepAsk(id: string, { answer, ...a }: DesignAsk, fresh = false): Promise<void> {
    // Deleted while it was being drawn, or its chat was: nothing of it comes back.
    if ((await this.rev(id)) === null || (!fresh && !(await this.redis.hexists(this.asksKey(id), a.id)))) return;
    await this.redis.hset(this.answersKey(id), a.id, answer);
    await this.redis.hset(this.asksKey(id), a.id, JSON.stringify(a));
  }
  /** Takes the design's one turn for this ask, or answers false: another is being drawn. */
  async begin(id: string, ask: DesignAsk): Promise<boolean> {
    const before = await this.briefs(id);
    if (before.length >= MAX_ASKS) throw new DesignError(`This design's chats hold ${MAX_ASKS} asks, which is the most. Delete a chat you're done with to make room.`, 413);
    if (!before.some((a) => chatOf(a) === chatOf(ask)) && new Set(before.map(chatOf)).size >= MAX_CHATS) throw new DesignError(`This design has ${MAX_CHATS} chats, which is the most. Delete one you're done with to make room.`, 413);
    if ((await this.redis.set(this.busyKey(id), ask.id, "PX", BUSY_MS, "NX")) !== "OK") return false;
    await this.keepAsk(id, ask, true);
    await this.shorten(id, before.slice(0, Math.max(0, before.length + 1 - ANSWERS_WHOLE)));
    return true;
  }
  /** What older asks wrote, cut to what the chat shows. One not yet on the board is left whole: it still has to go there. */
  private async shorten(id: string, old: AskBrief[]): Promise<void> {
    for (const a of old as (AskBrief & { short?: true })[]) {
      if (a.short || a.status === "working" || (a.status === "done" && !a.applied)) continue;
      const answer = (await this.redis.hget(this.answersKey(id), a.id)) ?? "";
      let short = "";
      try {
        short = shortAnswer(answer);
      } catch {
        // What can't be read said nothing in the chat either.
      }
      if (short.length < answer.length) await this.redis.hset(this.answersKey(id), a.id, short);
      await this.redis.hset(this.asksKey(id), a.id, JSON.stringify({ ...a, short: true }));
    }
  }

  // ── Chats ──

  /** The design's chats, the last one asked in first. A chat is there from its first ask, or from being named; `asks`: read already. */
  async chats(id: string, asks?: readonly AskBrief[]): Promise<DesignChat[]> {
    const [all, kept] = await Promise.all([asks ?? this.briefs(id), this.redis.hgetall(this.chatsKey(id))]);
    return chatsOf(all, Object.entries(kept).flatMap(([chat, raw]) => ((v) => (v ? [{ id: chat, name: v.name, at: v.at }] : []))(parse<{ name: string; at: number }>(raw))));
  }
  /** Named by the person; an empty name goes back to what it was first asked. */
  async nameChat(id: string, chat: string, name: unknown): Promise<void> {
    if ((await this.rev(id)) === null) throw new DesignError(GONE, 404);
    const words = nameOf(name, "").slice(0, 80);
    if (!words) return void (await this.redis.hdel(this.chatsKey(id), chat));
    if ((await this.redis.hlen(this.chatsKey(id))) >= MAX_CHATS && !(await this.redis.hexists(this.chatsKey(id), chat))) throw new DesignError(`This design has ${MAX_CHATS} chats, which is the most. Delete one you're done with to make room.`, 413);
    await this.redis.hset(this.chatsKey(id), chat, JSON.stringify({ name: words, at: Date.now() }));
  }
  /** A chat and all that was asked in it, gone; what is being drawn for it is stopped. The design, and its versions, stay as they are. */
  async removeChat(id: string, chat: string): Promise<void> {
    const all = await this.briefs(id);
    const its = all.filter((a) => chatOf(a) === chat);
    await this.redis.hdel(this.chatsKey(id), chat);
    if (!its.length) return;
    const ids = its.map((a) => a.id);
    await this.redis.hdel(this.asksKey(id), ...ids);
    for (const a of its) if (a.status === "working") await this.end(a.id);
    await this.redis.hdel(this.answersKey(id), ...ids);
    await this.redis.hdel(this.appliedKey(id), ...ids);
    const others = new Set(all.filter((a) => chatOf(a) !== chat).flatMap((a) => a.pictures ?? []));
    const gone = [...new Set(its.flatMap((a) => a.pictures ?? []))].filter((p) => !others.has(p));
    if (gone.length) await this.redis.hdel(this.refsKey(id), ...gone);
    for (const p of gone) await this.files.removeAll?.(this.fileKey(id, p)).catch(() => {});
  }

  // ── Versions ──

  private async kept(id: string): Promise<KeptVersion[]> {
    return Object.values(await this.redis.hgetall(this.versionsKey(id)))
      .flatMap((raw) => parse<KeptVersion>(raw) ?? [])
      .sort((a, b) => b.at - a.at);
  }
  /** What can be gone back to, newest first. */
  async versions(id: string): Promise<ListedVersion[]> {
    return (await this.kept(id)).map(({ file: _f, assets: _a, change: _c, ...v }) => v);
  }
  /**
   * The design as it is saved now, kept. One kept by itself (`before`, `back`) that is just what the newest version is makes no other:
   * that one is what the ask is gone back to.
   * `change`: what an answer changed, for taking back that alone.
   */
  async keepVersion(id: string, o: { why: VersionWhy; name?: unknown; ask?: Pick<DesignAsk, "id" | "text">; change?: DesignChange }): Promise<DesignVersion | null> {
    const d = await this.get(id);
    if (!d) throw new DesignError(GONE, 404);
    const all = await this.kept(id);
    const text = JSON.stringify({ name: d.name, frames: d.frames, tokens: d.tokens, notes: d.notes, ...pageOf(d) } satisfies VersionDoc);
    const file = `v${createHash("sha256").update(text).digest("hex").slice(0, 20)}`;
    const newest = all[0];
    if (o.why === "before" && o.ask && newest?.file === file) {
      const said = { ...newest, before: [...(newest.before ?? []), o.ask.id].slice(-50) };
      await this.redis.hset(this.versionsKey(id), newest.id, JSON.stringify(said));
      return newest;
    }
    if (o.why === "back" && (newest?.file === file || !d.frames.length)) return newest ?? null;
    const named = (v: DesignVersion) => v.why === "saved" || !!v.name;
    const name = nameOf(o.name, "");
    if (o.why === "saved" && all.filter(named).length >= MAX_VERSIONS) throw new DesignError(`This design has ${MAX_VERSIONS} versions you kept, which is the most. Delete one to make room.`, 413);
    const change = o.change && JSON.stringify(o.change);
    const v: KeptVersion = { id: designId("v"), at: Math.max(Date.now(), (newest?.at ?? 0) + 1), why: o.why, ...(name ? { name } : {}), ...(o.ask ? { ask: o.ask.id, text: chatName(o.ask.text) } : {}), frames: d.frames.length, file, assets: [...assetsIn(text + (change ?? ""))], ...(change ? { change: true as const } : {}) };
    await this.files.put(this.fileKey(id, file), Buffer.from(text, "utf8"), "application/json");
    if (change) await this.files.put(this.fileKey(id, `c${v.id}`), Buffer.from(change, "utf8"), "application/json");
    await this.redis.hset(this.versionsKey(id), v.id, JSON.stringify(v));
    await this.dropVersions(id, all.filter((x) => !named(x)).slice(AUTO_VERSIONS - (named(v) ? 0 : 1)));
    return (({ file: _f, assets: _a, change: _c, ...out }) => out)(v);
  }
  private async dropVersions(id: string, gone: KeptVersion[]): Promise<void> {
    if (!gone.length) return;
    await this.redis.hdel(this.versionsKey(id), ...gone.map((v) => v.id));
    const used = new Set((await this.kept(id)).map((v) => v.file));
    for (const v of gone) {
      if (!used.has(v.file)) await this.files.removeAll?.(this.fileKey(id, v.file)).catch(() => {});
      if (v.change) await this.files.removeAll?.(this.fileKey(id, `c${v.id}`)).catch(() => {});
    }
  }
  /** A version and what is in it, or null when it isn't there. */
  async version(id: string, version: string): Promise<{ version: DesignVersion; design: VersionDoc } | null> {
    const v = (await this.kept(id)).find((x) => x.id === version);
    const d = v && parse<VersionDoc>((await this.files.get(this.fileKey(id, v.file)).catch(() => null))?.toString("utf8"));
    if (!v || !d) return null;
    const { file: _f, assets: _a, change: _c, ...version_ } = v;
    return { version: version_, design: { name: nameOf(d.name, "Untitled"), frames: cleanFrames(d.frames), tokens: cleanTokens(d.tokens), notes: cleanNotes(d.notes), ...pageOf(d) } };
  }
  async nameVersion(id: string, version: string, name: unknown): Promise<boolean> {
    const raw = parse<KeptVersion>(await this.redis.hget(this.versionsKey(id), version));
    if (!raw) return false;
    const { name: _, ...rest } = raw;
    const words = nameOf(name, "");
    await this.redis.hset(this.versionsKey(id), version, JSON.stringify({ ...rest, ...(words ? { name: words } : {}) }));
    return true;
  }
  async removeVersion(id: string, version: string): Promise<boolean> {
    const v = (await this.kept(id)).find((x) => x.id === version);
    if (v) await this.dropVersions(id, [v]);
    return !!v;
  }
  /** What these answers changed, by ask, for those that still have it. */
  async changes(id: string, asks: readonly string[]): Promise<Record<string, DesignChange>> {
    const out: Record<string, DesignChange> = {};
    for (const v of await this.kept(id)) {
      if (!v.change || !v.ask || !asks.includes(v.ask) || out[v.ask]) continue;
      const c = cleanChange(parse((await this.files.get(this.fileKey(id, `c${v.id}`)).catch(() => null))?.toString("utf8")));
      if (c) out[v.ask] = c;
    }
    return out;
  }
  /**
   * Runs an ask that has begun, to its end: `go` asks the tool, `hear` is told each piece as it is written. Answers how it ended,
   * already kept, and never throws.
   */
  run(id: string, ask: DesignAsk, go: (onText: (piece: string) => void, signal: AbortSignal) => Promise<{ text: string }>, hear?: (piece: string) => void, o: { words?: (e: Error, ms: number) => string; beatMs?: number } = {}): Promise<DesignAsk> {
    const p = this.runNow(id, ask, go, hear, o).finally(() => this.running.delete(p));
    this.running.add(p);
    return p;
  }
  private async runNow(id: string, ask: DesignAsk, go: (onText: (piece: string) => void, signal: AbortSignal) => Promise<{ text: string }>, hear: ((piece: string) => void) | undefined, o: { words?: (e: Error, ms: number) => string; beatMs?: number }): Promise<DesignAsk> {
    const ac = new AbortController();
    const now: { ac: AbortController; text: string; doing?: AskDoing } = { ac, text: "" };
    this.live.set(ask.id, now);
    const from = Date.now();
    let answer = "";
    let kept = 0;
    let over = false;
    // Alive, for whoever else reads this design; what is written so far, in case Friday closes; and a Stop pressed elsewhere.
    const beat = setInterval(() => {
      void (async () => {
        if (await this.redis.get(this.stopKey(ask.id))) return ac.abort("stopped");
        if (over) return;
        void this.redis.set(this.busyKey(id), ask.id, "PX", BUSY_MS).catch(() => {});
        if (answer.length > kept) {
          kept = answer.length;
          if ((await this.redis.hexists(this.asksKey(id), ask.id)) && !over) await this.redis.hset(this.answersKey(id), ask.id, answer);
        }
      })().catch(() => {});
    }, o.beatMs ?? BEAT_MS);
    beat.unref?.();
    // Stop is at once, whether or not the computer it runs on has ended the tool yet.
    const stopped = new Promise<never>((_, no) => ac.signal.addEventListener("abort", () => no(new Error("Stopped.")), { once: true }));
    stopped.catch(() => {});
    let end: DesignAsk;
    try {
      const onText = (piece: string) => {
        if (over || ac.signal.aborted || !piece || answer.length >= MAX_ANSWER) return;
        now.text = answer += piece;
        try {
          hear?.(piece);
        } catch {
          // Whoever was listening went away; the ask carries on.
        }
      };
      const r = await Promise.race([go(onText, ac.signal), stopped]);
      answer = wholeOf(answer, r.text).slice(0, MAX_ANSWER);
      end = answer.trim() ? { ...ask, status: "done", answer } : { ...ask, status: "failed", answer, error: "Nothing came back. Ask again, or word it another way." };
    } catch (e) {
      if (ac.signal.aborted && ac.signal.reason !== "closing") end = { ...ask, status: "stopped", answer };
      else end = { ...ask, status: "failed", answer, error: ac.signal.aborted ? CUT_OFF : e instanceof DesignError ? e.message : (o.words?.(e as Error, Date.now() - from) ?? (e as Error).message.slice(0, 300)) };
    }
    over = true;
    end.took = Date.now() - from;
    clearInterval(beat);
    // Its turn is given back last: until then the next ask would find this one still "working".
    await this.keepAsk(id, end).catch((e: Error) => console.error("[design] an ask couldn't be kept:", e.message));
    await this.redis.eval(DROP_LUA, 1, this.busyKey(id), ask.id).catch(() => {});
    await this.redis.del(this.stopKey(ask.id)).catch(() => {});
    this.live.delete(ask.id);
    return end;
  }
  /** Stops an ask, here or on whichever server runs it. */
  async stop(id: string, ask: string): Promise<DesignAsk | null> {
    const a = await this.getAsk(id, ask);
    if (a?.status !== "working") return a;
    await this.end(ask);
    return { ...a, status: "stopped" };
  }
  private async end(ask: string): Promise<void> {
    const here = this.live.get(ask);
    if (here) here.ac.abort("stopped");
    else await this.redis.set(this.stopKey(ask), "1", "EX", 60);
  }
  /**
   * The page has put it on the board. `first`: nobody had before, so two windows open at once don't both keep what they drew.
   * `change`: what it changed there, saved by now. The design with it on is a version, and that is how it is taken back alone.
   */
  async applied(id: string, ask: string, change?: DesignChange): Promise<{ first: boolean } | null> {
    const raw = parse<AskBrief>(await this.redis.hget(this.asksKey(id), ask));
    if (!raw) return null;
    if (raw.status === "working") throw new DesignError("It is still being drawn.", 409);
    const first = (await this.redis.hsetnx(this.appliedKey(id), ask, "1")) === 1;
    if (!raw.applied) await this.redis.hset(this.asksKey(id), ask, JSON.stringify({ ...raw, applied: true }));
    if (change && !(await this.kept(id)).some((v) => v.why === "answer" && v.ask === ask)) await this.keepVersion(id, { why: "answer", ask: raw, change });
    return { first };
  }
  /** Friday is closing: what is being drawn is kept as far as it got, and said as cut off. */
  async close(): Promise<void> {
    for (const l of this.live.values()) l.ac.abort("closing");
    await Promise.allSettled([...this.running]);
  }
}
const NO_VERSION = "That version isn't here any more.";
const GONE = "This design isn't here any more.";
const CUT_OFF = "It stopped when Friday closed. Ask again.";

/**
 * The whole answer, from the pieces and from the tool's own last word: a tool that said something, read a file and went on gives
 * only its last message as its answer, and the frames may be in an earlier one.
 */
export function wholeOf(pieces: string, last: string): string {
  const drawn = (s: string) => (s.match(/<(?:frame|edit)\b/gi) ?? []).length;
  if (!last.trim()) return pieces;
  return drawn(pieces) > drawn(last) || (drawn(pieces) === drawn(last) && /<say>/i.test(pieces) && !/<say>/i.test(last)) ? pieces : last;
}

// ── Pictures, made safe ──

const RASTER: Record<string, (b: Buffer) => boolean> = {
  png: (b) => b.readUInt32BE(0) === 0x89504e47,
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: (b) => b.toString("latin1", 0, 4) === "GIF8",
  webp: (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
};
const BAD_PICTURE = "That isn't a picture Friday can use. Use a PNG, JPEG, WebP, GIF or SVG.";
/** A picture's data URL as it may be kept: the right kind, not too big, and an SVG without anything that runs or loads. */
export function cleanPicture(data: unknown): string {
  if (typeof data !== "string") throw new DesignError(BAD_PICTURE);
  const comma = data.indexOf(",");
  const head = /^\s*data:image\/(png|jpe?g|webp|gif|svg\+xml)((?:;[\w=.-]+)*)$/i.exec(comma > 0 && comma < 240 ? data.slice(0, comma) : "");
  if (!head) throw new DesignError(BAD_PICTURE);
  const kind = head[1]!.toLowerCase().replace("jpg", "jpeg");
  const base64 = /;base64$/i.test(head[2]!);
  const rest = data.slice(comma + 1);
  if (rest.length > MAX_ASSET_BYTES * 3) throw new DesignError(TOO_BIG_PICTURE, 413);
  let body: Buffer;
  try {
    body = base64 ? Buffer.from(rest, "base64") : Buffer.from(decodeURIComponent(rest), "utf8");
  } catch {
    // An SVG written into an address by hand often leaves its "%" as it is.
    body = Buffer.from(rest, "utf8");
  }
  if (body.length > MAX_ASSET_BYTES) throw new DesignError(TOO_BIG_PICTURE, 413);
  if (kind === "svg+xml") {
    const svg = scrubSvg(body.toString("utf8"));
    if (!svg) throw new DesignError("That SVG couldn't be read. Save it again from where you drew it, or use a PNG.");
    return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
  }
  if (!base64 || body.length < 12 || !RASTER[kind]!(body)) throw new DesignError(BAD_PICTURE);
  const made = originOf(data);
  return `data:image/${kind};${made ? `from=${made.from};look=${made.look};` : ""}base64,${body.toString("base64")}`;
}
const TOO_BIG_PICTURE = "That picture is too big. The most is 3 MB.";

const SVG_DROP = new Set(["script", "foreignobject", "iframe", "object", "embed", "audio", "video", "canvas", "handler", "listener"]);
const OWN_ADDRESS = /^\s*(?:#|data:image\/(?:png|jpe?g|webp|gif);base64,)/i;
/** A letter written as its number is the letter to whatever reads the picture, so it is one here before anything is looked for. */
const plain = (s: string) =>
  s.replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));?/gi, (all, hex?: string, dec?: string) => {
    const n = hex ? parseInt(hex, 16) : Number(dec);
    return n >= 32 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) && !`&<>"'`.includes(String.fromCodePoint(n)) ? String.fromCodePoint(n) : all;
  });
const cssSafe = (css: string) => css.replace(/\\/g, "").replace(/@import[^;]*;?/gi, "").replace(/(?:-webkit-)?(?:image-set|image|src)\([^)]*\)/gi, "none").replace(/url\(\s*(["']?)(?!\s*(?:#|data:image\/(?:png|jpe?g|webp|gif)))[^)]*\)/gi, "none");
/**
 * An SVG with only what draws: no script, no handler, no page inside it, no address but its own parts and pictures written into
 * it. Read as strictly as a browser reads one in an <img>; what doesn't read is refused (null) rather than guessed at.
 */
export function scrubSvg(text: string): string | null {
  // What comes before it goes with it: the XML line, and a doctype that could define things.
  const start = text.search(/<(?:svg:)?svg[\s>]/i);
  if (start < 0) return null;
  const src = text.slice(start);
  let out = "";
  let i = 0;
  let depth = 0;
  /** Inside something left out: its tag, and how many of the same are open in it. */
  let skip: { tag: string; n: number } | null = null;
  let style = false;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    const words = src.slice(i, lt < 0 ? undefined : lt);
    if (!skip) out += style ? cssSafe(plain(words)) : words;
    if (lt < 0) break;
    i = lt;
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i);
      if (end < 0) return null;
      i = end + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", i)) {
      const end = src.indexOf("]]>", i);
      if (end < 0) return null;
      const body = src.slice(i + 9, end);
      if (!skip) out += (style ? cssSafe(body) : body).replace(/&/g, "&amp;").replace(/</g, "&lt;");
      i = end + 3;
      continue;
    }
    if (src[i + 1] === "!" || src[i + 1] === "?") {
      const end = src.indexOf(">", i);
      if (end < 0) return null;
      i = end + 1;
      continue;
    }
    const close = /^<\/([A-Za-z][\w:.-]*)\s*>/.exec(src.slice(i, i + 120));
    if (close) {
      i += close[0].length;
      const tag = close[1]!.replace(/^.*:/, "").toLowerCase();
      if (skip) {
        if (tag === skip.tag && !--skip.n) skip = null;
        continue;
      }
      if (tag === "style") style = false;
      out += close[0];
      if (!--depth) return out;
      continue;
    }
    const open = /^<([A-Za-z][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/.exec(src.slice(i));
    if (!open) return null;
    i += open[0].length;
    const tag = open[1]!.replace(/^.*:/, "").toLowerCase();
    const self = open[3] === "/";
    if (skip) {
      if (tag === skip.tag && !self) skip.n++;
      continue;
    }
    const attrs = [...open[2]!.matchAll(/\s+([A-Za-z_][\w:.-]*)\s*=\s*("[^"]*"|'[^']*')/g)].map((m) => [m[1]!, plain(m[2]!.slice(1, -1))] as const);
    const moves = attrs.find(([k]) => k.toLowerCase() === "attributename")?.[1] ?? "";
    if (SVG_DROP.has(tag) || /^on|href|src/i.test(moves)) {
      if (!self) skip = { tag, n: 1 };
      continue;
    }
    const kept = attrs.filter(([k, v]) => !/^on/i.test(k) && !/javascript\s*:/i.test(v) && (!/^(?:.*:)?(?:href|src)$/i.test(k) || OWN_ADDRESS.test(v))).map(([k, v]) => ` ${k}="${(/[(\\]/.test(v) ? cssSafe(v) : v).replace(/"/g, "&quot;")}"`);
    if (!depth && !attrs.some(([k]) => k === "xmlns") && open[1]!.toLowerCase() === "svg") kept.unshift(' xmlns="http://www.w3.org/2000/svg"');
    out += `<${open[1]}${kept.join("")}${self ? "/" : ""}>`;
    if (self) {
      if (!depth) return out;
      continue;
    }
    depth++;
    if (tag === "style") style = true;
  }
  // The end came before its closing tag did.
  return null;
}

// ── What a coding tool is asked ──

export const DESIGN_SYSTEM = `You are a designer. Your reply is drawn on a live design board as you write it, as real HTML. This is not a coding task: write no plan and no files, change nothing, ask nothing back. If something is unclear, pick what a good designer would.

Reply in exactly this form, with nothing around it and no code fences:
<say>One or two short plain sentences on what you made.</say>
then one or more of:
<edit node="ID">the element, written again whole</edit>  changes something that is there. ID is its data-d.
<frame name="Sold out" w="320">one root element</frame>  adds a frame: a new component, state or screen. Give h only when the height is fixed, like a phone screen (w="390" h="844"). replace="FRAME_ID" redraws a frame that is there.

Change only what was asked, with the smallest edit that does it. Something new, or another version or state of something, is a new frame.

The HTML:
- Every style is inline, in style="…". No class, no <style>, no <script>. Lay out with flex and grid, sizes in px.
- Keep data-d as given on elements you keep. New elements have none.
- data-name="Price" on each part that matters.
- States are CSS in their own attributes: data-hover="background: #d95a2e" data-pressed="…" data-focus="…" data-disabled="…". Everything that can be pressed is a <button> or <a> with data-hover, data-pressed and data-focus.
- Motion, where it helps: data-motion='{"enter":"rise","hover":"lift","press":"sink","ms":240,"delay":0}'. enter: fade, rise, pop, slide, blur. hover: lift, grow, tilt, glow. press: sink, shrink, bounce. Leave out what it doesn't have. Any of them can be its own move: {"y":24,"opacity":0,"scale":0.9,"rotate":-4,"blur":6,"ms":500,"ease":"spring(180, 12)"}. "loop" repeats: pulse, float, spin, slide. "view":true waits until it is scrolled to, "each":80 brings in what it holds one by one.
- A moving fill behind an element, only when it is asked for or clearly fits: data-fx='{"kind":"water","color":"#0f6b78","color2":"#ffbf86","amount":50,"scale":50,"speed":40}'. kind: water, dither, grain, glow. Numbers 0 to 100.
- One of the project's own components: draw it as it looks, with data-component='{"name":"Button","from":"project","file":"src/ui/button.tsx"}'.
- Use the project's tokens, as var(--name), wherever one fits.
- Load nothing from an address. Draw pictures and icons with CSS or inline <svg>. Keep any src="asset:…" as it is.

What good looks like: real words and believable details, never lorem ipsum. One clear thing to look at first. Spacing and sizes from a small set. Text at least 4.5:1 against what is behind it (3:1 at 24px and up). It should look made for this one product: no stock gradients, no emoji for icons.`;

const MAX_PROMPT = 100_000;
/** What a frame may take of the prompt when it is only there to be looked at. */
const LOOK = 16_000;
const BOARD = 32_000;
const TOKENS_SAID = 80;
const COMPONENTS_SAID = 60;
const ROOM: Partial<Record<TokenKind, number>> = { color: 40, font: 6, radius: 8, space: 12, shadow: 6, size: 8 };

/** The tokens worth telling: the ones the design uses first, then some of each kind, so forty greys don't leave out the radius. */
export function pickTokens(tokens: readonly DesignToken[], frames: readonly DesignFrame[], most = TOKENS_SAID): DesignToken[] {
  const used = tokensUsed(frames);
  const first = tokens.filter((t) => used.has(t.name)).sort((a, b) => used.get(b.name)! - used.get(a.name)!);
  const rest = tokens.filter((t) => !used.has(t.name));
  const left = { ...ROOM };
  const some = rest.filter((t) => (left[t.kind] ?? 0) > 0 && left[t.kind]!-- > 0);
  return [...new Set([...first, ...some, ...rest.filter((t) => t.kind !== "other")])].filter((t) => t.value.length <= 200).slice(0, most);
}
/** The components worth telling: those named in the ask and those on the board first, then the shared ones, as the scan has them. */
export function pickComponents(all: readonly ScanComponent[], text: string, frames: readonly DesignFrame[], most = COMPONENTS_SAID): ScanComponent[] {
  const on = new Set<string>();
  for (const f of frames) walk(f.root, (n) => void (n.from?.from === "project" && on.add(n.from.name)));
  const said = text.toLowerCase().replace(/[\s_-]+/g, "");
  const first = (c: ScanComponent) => on.has(c.name) || (c.name.length > 3 && said.includes(c.name.toLowerCase()));
  return [...all.filter(first), ...all.filter((c) => !first(c))].slice(0, most);
}

const sizeOf = (f: DesignFrame) => `${f.w ?? "auto"} x ${f.h ?? "auto"}`;
/** Markup for the tool, without the insides of any picture written into it. */
export const marked = (n: DNode): string => writeHtml(n, { marks: true }).replace(/(data:image\/[\w.+-]+)[^"')\s]{300,}/g, "$1,left-out");
/** Asked for something beside what is selected: it needs the frame it is a version of. */
const BESIDE = /\b(?:frames?|states?|versions?|variants?|variations?|screens?|another|copy|pages?|phone|mobile|desktop|tablet|loading|empty|errors?|dark|sold out|whole)\b/i;

export interface PromptInput {
  ask: Pick<DesignAsk, "text" | "frame" | "node">;
  doc: Pick<DesignDoc, "frames" | "tokens" | "notes">;
  components?: readonly ScanComponent[];
  /** The tool is in the project's folder and can read it. */
  folder?: boolean;
  /** What was asked before in this chat, the last one last. */
  before?: readonly Asked[];
  /** Those of them the person took back. */
  undone?: ReadonlySet<string>;
  /** What is selected comes as a picture too, the first one. */
  look?: boolean;
  /** Pictures of the person's that come along. `again`: they came with something asked before. */
  refs?: number;
  again?: boolean;
}
type Asked = Pick<DesignAsk, "text" | "answer"> & Partial<Pick<DesignAsk, "id" | "status">>;

/** What the chat's past may take of the prompt: some six hundred tokens, however long the chat is. */
const PAST = 2400;
/** So many of the newest are told with what came of them; those before in a few words each, as far as there is room. */
const PAST_WHOLE = 6;
const clip = (s: string, n: number) => ((t) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t))(s.replace(/\s+/g, " ").trim());
/** What this chat was about so far, for "a bit more", "as before" and "no, the other one". What is on the board says the rest. */
export function pastOf(before: readonly Asked[], undone: ReadonlySet<string> = new Set()): string {
  const out: string[] = [];
  let room = PAST;
  let left = before.length;
  for (const a of [...before].reverse()) {
    const near = before.length - left < PAST_WHOLE;
    const fate = a.id && undone.has(a.id) ? "the person undid it" : a.status === "stopped" ? "stopped before it was finished" : a.status === "failed" ? "it failed, nothing came of it" : "";
    const line = near ? `- "${clip(a.text, 240)}": ${fate || cameOf(a.answer) || "done"}` : `- "${clip(a.text, 70)}"${fate ? ` (${fate})` : ""}`;
    if (line.length > room) break;
    room -= line.length + 1;
    left--;
    out.unshift(line);
  }
  return out.length ? `Asked before in this chat, the last one last${left ? ` (${left} older left out)` : ""}. It is done; the board above is how it is now:\n${out.join("\n")}` : "";
}
/** What an answer did and said, short. */
function cameOf(answer: string): string {
  const a = readAnswer(answer, new Set());
  const names = [...a.frames.filter((f) => f.whole || f.ended).map((f) => `${f.replace ? "redrew" : "drew"} ${f.name || "a frame"}`), ...a.edits.filter((e) => e.whole || e.ended).map((e) => (e.root ? `changed ${layerName(e.root)}` : "took one out"))];
  return [clip(names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", "), 160), a.say ? `you said "${clip(a.say, 160)}"` : ""].filter(Boolean).join("; ");
}
/** What the pictures that come with it are, in the order they come. */
function picturesSaid({ look, refs = 0, again }: Pick<PromptInput, "look" | "refs" | "again">): string {
  if (!look && !refs) return "";
  const first = look ? 2 : 1;
  const which = refs === 1 ? `Picture ${first} is` : `Pictures ${first} to ${first + refs - 1} are`;
  return [
    look ? "Picture 1 is what is selected, as it looks now." : "",
    refs ? `${which} for reference, from the person${again ? ", sent with something asked before" : ""}: take from ${refs === 1 ? "it" : "them"} what the words above ask for. ${refs === 1 ? "It isn't" : "They aren't"} on the board and can't be used in it.` : "",
    refs ? "If you can't see a picture, say so first in <say>." : "",
  ].filter(Boolean).join(" ");
}
/** What the tool is told of the design: only as much as this ask needs, so changing one button costs a button. */
export function designPrompt({ ask, doc, components = [], folder = false, before = [], undone, look, refs, again }: PromptInput): string {
  const frame = doc.frames.find((f) => f.id === ask.frame) ?? doc.frames.find((f) => ask.node && findNode(f.root, ask.node)) ?? null;
  const node = frame && ask.node ? findNode(frame.root, ask.node) : null;
  const shown = picturesSaid({ ...(look ? { look } : {}), ...(refs ? { refs } : {}), ...(again ? { again } : {}) });
  const parts = [ask.text.trim(), ...(shown ? [shown] : [])];
  const label = (f: DesignFrame) => `"${f.name}" (frame ${f.id}, ${sizeOf(f)})`;
  let whole: DesignFrame[] = [];
  if (frame && node && node !== frame.root) {
    const above = pathTo(frame.root, node.id).slice(0, -1);
    const around = above
      .filter((_, i) => i === 0 || i >= above.length - 2)
      .map((n) => `<${n.tag}${Object.keys(n.style).length ? ` style="${writeStyle(n.style).slice(0, 400).replace(/"/g, "'")}"` : ""}>`)
      .join(" ");
    parts.push(`Selected: "${layerName(node)}", in ${label(frame)}, inside ${around}\n${marked(node)}`);
    const html = BESIDE.test(ask.text) ? marked(frame.root) : "";
    if (html && html.length <= LOOK) parts.push(`The whole of that frame, to work from:\n${html}`);
    whole = [frame];
  } else if (frame) {
    parts.push(`Selected: ${label(frame)}\n${marked(frame.root)}`);
    whole = [frame];
  } else if (doc.frames.length) {
    // Nothing selected: the board is what it is about, the frames named in the ask first.
    const said = ask.text.toLowerCase();
    let room = BOARD;
    for (const f of [...doc.frames].sort((a, b) => Number(said.includes(b.name.toLowerCase())) - Number(said.includes(a.name.toLowerCase())))) {
      const html = marked(f.root);
      if (html.length > room) continue;
      room -= html.length;
      whole.push(f);
    }
    if (whole.length) parts.push(`On the board:\n${whole.map((f) => `${label(f)}\n${marked(f.root)}`).join("\n")}`);
  } else parts.push("The board is empty.");
  const others = doc.frames.filter((f) => !whole.includes(f));
  if (others.length) parts.push(`Other frames, not shown: ${others.slice(0, 40).map(label).join(", ")}${others.length > 40 ? ` and ${others.length - 40} more` : ""}`);
  if (/\b(?:notes?|comments?|feedback)\b/i.test(ask.text)) {
    const notes = doc.notes.filter((n) => !n.done && (!frame || n.frame === frame.id)).slice(0, 20);
    if (notes.length) parts.push(`Notes left on it:\n${notes.map((n) => `- ${n.node ? `on ${n.node}` : `on frame ${n.frame}`}: ${n.text.replace(/\s+/g, " ").slice(0, 400)}`).join("\n")}`);
  }
  const tokens = pickTokens(doc.tokens, doc.frames);
  if (tokens.length) parts.push(`The project's tokens:\n${tokens.map((t) => `${t.name}: ${t.value}`).join("\n")}`);
  const comps = pickComponents(components, ask.text, doc.frames);
  if (comps.length) parts.push(`The project's components:\n${comps.map((c) => `${c.name} ${c.file}`).join("\n")}`);
  if (folder) parts.push("You are in the project's folder. If you draw one of its components, you may open its file to see how it looks; a file or two at most.");
  const past = pastOf(before, undone);
  if (past) parts.push(past);
  const out = parts.join("\n\n");
  if (out.length > MAX_PROMPT) throw new DesignError("That is too much to send at once. Select a smaller part and ask about that.", 413);
  return out;
}

/** Why a coding tool couldn't draw, and what to do, in words anyone can act on. `clock`: this server's clock is the person's own. */
export function askWords(tool: EngineTool, error: string, o: { late?: boolean; clock?: boolean } = {}): string {
  const name = ENGINE_NAMES[tool] ?? "The coding tool";
  const e = error.replace(/\s+/g, " ").trim();
  if (o.late || /didn't answer in time/i.test(e)) return `${name} took too long. Ask for less at once, or pick a faster model.`;
  if (/(?:computer|machine) isn't connected|computer .*went away/i.test(e)) return "Your computer isn't connected right now. Open Friday there, then ask again.";
  if (/^there's no folder at/i.test(e)) return "The project's folder isn't there any more. Pick the project again, then ask.";
  if (/unknown request/i.test(e)) return "Update the Friday app on your computer, then ask again.";
  if (/\b(?:not|isn't) installed\b|\bcouldn't find\b.*\binstall|\bENOENT\b|\bcommand not found\b/i.test(e)) return `${name} isn't installed on this computer. Install it from Settings › Coding tools, or pick another tool.`;
  if (policyFlagged(e) || /safeguards flagged/i.test(e)) return `${name}'s safety checks stopped this one. Word it another way, or pick another tool.`;
  if (signedOut(e) || /isn't (?:signed|logged) in|\bnot (?:logged|signed) in\b|\bplease (?:run \/)?log ?in\b|\bunauthori[sz]ed\b|\bauthentication (?:failed|required)\b/i.test(e)) return `${name} isn't signed in on this computer. Sign in from Settings › Coding tools, then ask again.`;
  if (/credit balance is too low|out of credits|insufficient[_ ](?:quota|funds|credits?)|payment required/i.test(e)) return `${name} is out of credits. Top it up, or pick another tool.`;
  const plan = planLimitHit(e);
  if (plan?.resetsAt && o.clock) return `${name} is out of usage until ${clockUntil(plan.resetsAt)}. Pick another tool, or ask again then.`;
  if (plan) return `${name} is out of usage for now. Pick another tool, or ask again later.`;
  if (limitHit(e)) return `${name} is busy right now. Ask again in a minute.`;
  if (/prompt is too long|context (?:length|window)|too many tokens|maximum context/i.test(e)) return "That is too much for this model at once. Select a smaller part and ask about that.";
  if (/\bmodel\b.{0,60}\b(?:not found|doesn't exist|does not exist|not available|not supported|unavailable|invalid|unknown)\b|\b(?:unknown|invalid|unsupported) model\b/i.test(e)) return `${name} can't use that model. Pick another one.`;
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|network|offline|unable to connect|connection (?:error|refused|closed)|couldn't reach/i.test(e)) return `${name} couldn't reach its service. Check your connection, then ask again.`;
  if (OUTAGE.test(e)) return `${name}'s service is having trouble. Ask again in a few minutes.`;
  if (!e || /exited with code/i.test(e)) return `${name} stopped before it finished. Ask again.`;
  return `${name} couldn't finish: ${e.length > 180 ? `${e.slice(0, 179)}…` : e}`;
}

// ── Routes ──

/** A call to the computer a person's projects and coding tools are on; `progress` hears it as it goes, `signal` ends it. */
export type DesignHost = (method: string, params: Record<string, unknown>, ms: number, o?: { progress?: (value: unknown) => void; signal?: AbortSignal }) => Promise<unknown>;
export interface DesignDeps {
  context: (req: http.IncomingMessage) => Promise<{ me: Account; t: { designs: Designs } } | null>;
  host: (userId: string) => DesignHost;
  /** Friday runs on the person's own computer. */
  local: boolean;
}

/** As long as a tool may draw for: a few screens at once are minutes of writing. */
const ASK_MS = 10 * 60_000;
const SCAN_FRESH = 60_000;
/** Projects read lately, by person and folder: the panel, the ask and the next ask all want the same one. */
const scans = new Map<string, { at: number; scan: Promise<DesignScan> }>();
/** A project's tokens and components, read on the computer it is on and made safe here. `within`: how old an answer will do. */
export function scanFor(host: DesignHost, who: string, folder: string, within = SCAN_FRESH): Promise<DesignScan> {
  const key = `${who}\n${folder}`;
  const kept = scans.get(key);
  if (kept && Date.now() - kept.at < within) return kept.scan;
  const scan = host("design.scan", { path: folder }, 20_000).then((v) => {
    const s = ((v as { scan?: Partial<DesignScan> } | null)?.scan ?? {}) as Partial<DesignScan>;
    const words = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/[\r\n]+/g, " ").slice(0, max) : "");
    return {
      tokens: cleanTokens(s.tokens),
      components: (Array.isArray(s.components) ? s.components : []).slice(0, 1000).flatMap((c) => (c && /^[A-Z]\w{0,80}$/.test(c.name) && words(c.file, 400) ? [{ name: c.name, file: words(c.file, 400), group: words(c.group, 80) || "components" }] : [])),
      framework: words(s.framework, 40),
      tailwind: s.tailwind === true,
    };
  });
  scans.set(key, { at: Date.now(), scan });
  // One that failed isn't kept: the next look reads again.
  scan.catch(() => scans.get(key)?.scan === scan && scans.delete(key));
  if (scans.size > 30) scans.delete(scans.keys().next().value!);
  return scan;
}

/** What an answer changed, as a page sent it: made safe as a design is. */
function cleanChange(v: unknown): DesignChange | undefined {
  const c = v as { from?: DesignInput; to?: DesignInput } | null | undefined;
  if (!c || typeof c !== "object" || !c.from || !c.to) return undefined;
  const side = (d: DesignInput): DesignDoc => ({ id: "", name: nameOf(d.name, "Untitled"), ...(str(d.folder, 600) ? { folder: str(d.folder, 600) } : {}), frames: cleanFrames(d.frames), tokens: cleanTokens(d.tokens), notes: cleanNotes(d.notes), uses: [], ...pageOf(d), rev: 0, by: "", createdAt: 0, updatedAt: 0 });
  return { from: side(c.from), to: side(c.to) };
}
/** A JSON body bigger than readJson reads, up to `max`; a bigger one is refused in words. */
async function readBig(req: http.IncomingMessage, max: number, words: string): Promise<Record<string, unknown>> {
  const size = Number(req.headers["content-length"]);
  if (size > max) {
    // Read to its end and let go, when that is not far: answered halfway, a browser reports a lost connection and not these words.
    if (size < 40_000_000) for await (const _ of req) void _;
    throw new DesignError(words, 413);
  }
  const raw = await readBody(req, max).catch(() => {
    throw new DesignError(words, 413);
  });
  const v = parse<unknown>(raw.toString("utf8"));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new DesignError("That didn't arrive whole. Try again.");
  return v as Record<string, unknown>;
}

/** /api/design and under it. False when the request isn't one of them. */
export async function designRoutes(d: DesignDeps, req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
  if (url.pathname !== "/api/design" && !url.pathname.startsWith("/api/design/")) return false;
  const ctx = await d.context(req);
  if (!ctx) return json(res, 401, { error: "Sign in first." }), true;
  try {
    await answer(d, ctx.me, ctx.t.designs, req, res, url);
  } catch (e) {
    if (res.headersSent) throw e;
    if (!(e instanceof DesignError)) throw e;
    // The rest of a body too big to read is still coming.
    if (e.status === 413 && !req.readableEnded) res.setHeader("Connection", "close");
    json(res, e.status, { error: e.message });
  }
  return true;
}

async function answer(d: DesignDeps, me: Account, designs: Designs, req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  const is = (method: string, rest: string) => req.method === method && url.pathname === `/api/design${rest}`;
  if (is("GET", "")) return json(res, 200, { designs: await designs.list() });
  if (is("POST", "")) return json(res, 201, { design: await designs.create(await readBig(req, MAX_DESIGN_BYTES + 1_000_000, TOO_BIG), me.id) });
  if (is("GET", "/scan")) {
    const folder = str(url.searchParams.get("folder"), 600);
    if (!folder) throw new DesignError("Which folder?");
    try {
      return json(res, 200, await scanFor(d.host(me.id), me.id, folder, url.searchParams.get("fresh") === "1" ? 0 : SCAN_FRESH));
    } catch (e) {
      const m = (e as Error).message;
      throw new DesignError(/there's no folder/i.test(m) ? "That folder isn't there any more. Pick the project again." : /isn't connected/i.test(m) ? "Your computer isn't connected right now. Open Friday there, then try again." : /unknown request/i.test(m) ? "Update the Friday app on your computer, then try again." : /pick the project/i.test(m) ? m : "Couldn't read that project. Try again.");
    }
  }
  const [, id = "", what = "", ask = "", tail = ""] = /^\/api\/design\/([a-z0-9]+)(?:\/(rev|duplicate|asset|ask|chat|version|picture|changes)(?:\/([a-z0-9]+)(?:\/(applied))?)?)?$/.exec(url.pathname) ?? [];
  if (!isDesignId(id)) throw new DesignError("Not found", 404);
  if (!what) {
    if (req.method === "GET") {
      const design = await designs.get(id);
      if (!design) throw new DesignError(GONE, 404);
      const [asks, assets] = await Promise.all([designs.asks(id), designs.assets(id)]);
      return json(res, 200, { design, asks, assets, chats: await designs.chats(id, asks) });
    }
    if (req.method === "PUT") {
      const b = await readBig(req, MAX_DESIGN_BYTES + 1_000_000, TOO_BIG);
      if (!b.design || typeof b.design !== "object" || !Array.isArray((b.design as DesignInput).frames) || !Number.isInteger(b.base)) throw new DesignError("That didn't arrive whole. Try again.");
      const r = await designs.save(id, b.base as number, b.design as DesignInput);
      if (r.ok) return json(res, 200, { design: r.design });
      if (!r.theirs) throw new DesignError(GONE, 404);
      return json(res, 409, { error: "It was changed somewhere else at the same time.", design: r.theirs });
    }
    if (req.method === "DELETE") {
      if (!(await designs.remove(id))) throw new DesignError(GONE, 404);
      return json(res, 200, { ok: true });
    }
  }
  const rev = await designs.rev(id);
  if (rev === null) throw new DesignError(GONE, 404);
  if (what === "rev" && !ask && req.method === "GET") {
    const asks = await designs.briefs(id);
    return json(res, 200, { rev, asks: asks.slice(-8), chats: await designs.chats(id, asks) });
  }
  if (what === "duplicate" && !ask && req.method === "POST") {
    const design = await designs.duplicate(id, me.id);
    if (!design) throw new DesignError(GONE, 404);
    return json(res, 201, { design });
  }
  if (what === "asset" && !ask && req.method === "POST") return json(res, 201, { id: await designs.addAsset(id, (await readBig(req, Math.ceil(MAX_ASSET_BYTES * 1.4) + 10_000, TOO_BIG_PICTURE)).data) });
  if (what === "ask" && !ask && req.method === "POST") return draw(d, me, designs, id, await readBig(req, Math.ceil(MAX_ASSET_BYTES * 1.4) + 100_000, TOO_BIG_PICTURE), res);
  if (what === "ask" && ask && !tail && req.method === "GET") {
    const a = await designs.getAsk(id, ask);
    if (!a) throw new DesignError("That isn't here any more.", 404);
    return json(res, 200, { ask: a });
  }
  if (what === "ask" && ask && !tail && req.method === "DELETE") {
    const a = await designs.stop(id, ask);
    if (!a) throw new DesignError("That isn't here any more.", 404);
    return json(res, 200, { ok: true, ask: a });
  }
  if (what === "ask" && tail === "applied" && req.method === "POST") {
    const r = await designs.applied(id, ask, cleanChange((await readBig(req, 2 * MAX_DESIGN_BYTES, TOO_BIG)).change));
    if (!r) throw new DesignError("That isn't here any more.", 404);
    return json(res, 200, { ok: true, ...r });
  }
  if (what === "changes" && !ask && req.method === "GET") return json(res, 200, { changes: await designs.changes(id, (url.searchParams.get("asks") ?? "").split(",").filter(isDesignId).slice(0, 20)) });
  if (what === "picture" && !tail) {
    if (!ask && req.method === "POST") return json(res, 201, { id: await designs.addPicture(id, (await readBig(req, Math.ceil(MAX_ASSET_BYTES * 1.4) + 10_000, TOO_BIG_PICTURE)).data) });
    if (ask && req.method === "GET") {
      const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.*)$/s.exec((await designs.pictures(id, [ask]))[0]?.url ?? "");
      if (!m) throw new DesignError("That picture isn't here any more.", 404);
      res.writeHead(200, { "Content-Type": m[1]!, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=31536000, immutable" });
      return void res.end(Buffer.from(m[2]!, "base64"));
    }
  }
  if (what === "chat" && !tail) {
    if (!ask && req.method === "GET") return json(res, 200, { chats: await designs.chats(id) });
    if (ask && isDesignId(ask) && req.method === "PUT") await designs.nameChat(id, ask, (await readJson(req)).name);
    else if (ask && isDesignId(ask) && req.method === "DELETE") await designs.removeChat(id, ask);
    else throw new DesignError("Not found", 404);
    return json(res, 200, { chats: await designs.chats(id) });
  }
  if (what === "version" && !tail) {
    if (!ask && req.method === "GET") return json(res, 200, { versions: await designs.versions(id) });
    if (!ask && req.method === "POST") {
      const b = await readJson(req);
      await designs.keepVersion(id, b.why === "back" ? { why: "back" } : { why: "saved", name: b.name });
      return json(res, 201, { versions: await designs.versions(id) });
    }
    if (ask && req.method === "GET") {
      const v = await designs.version(id, ask);
      if (!v) throw new DesignError(NO_VERSION, 404);
      return json(res, 200, v);
    }
    if (ask && (req.method === "PUT" || req.method === "DELETE")) {
      if (!(req.method === "PUT" ? await designs.nameVersion(id, ask, (await readJson(req)).name) : await designs.removeVersion(id, ask))) throw new DesignError(NO_VERSION, 404);
      return json(res, 200, { versions: await designs.versions(id) });
    }
  }
  throw new DesignError("Not found", 404);
}

const OF_PICTURES = /\b(?:pictures?|images?|photos?|screenshots?|references?|sketch(?:es)?|mock-?ups?)\b/i;
/**
 * One ask, streamed as lines of JSON: {t:"start", ask}, {t:"text", text} for each piece, then {t:"done", ask} or, when it failed or
 * was stopped (ask.status says which), {t:"failed", ask}. It runs on with nobody reading, and is kept.
 */
async function draw(d: DesignDeps, me: Account, designs: Designs, id: string, b: Record<string, unknown>, res: http.ServerResponse): Promise<void> {
  const text = str(b.text, 8000);
  const tool = str(b.tool, 20) as EngineTool;
  const model = str(b.model, 60);
  // Which of the tool's accounts on the computer (the picker's Account row); the runner checks it is one of them.
  const account = str(b.account, 40);
  if (!text) throw new DesignError("Say what you want designed.");
  if (!ENGINE_TOOLS.includes(tool)) throw new DesignError(`Pick ${toolList()}.`);
  // It goes on the tool's command line: never something it could read as a flag.
  if (model && !/^[A-Za-z0-9][\w.:/@+[\]-]*$/.test(model)) throw new DesignError("Pick a model from the list.");
  if (account && !/^[A-Za-z0-9_-]+$/.test(account)) throw new DesignError("Pick an account from the list.");
  const doc = await designs.get(id);
  if (!doc) throw new DesignError(GONE, 404);
  const node = isDesignId(b.node) ? b.node : "";
  const frame = doc.frames.find((f) => (node ? findNode(f.root, node) : f.id === b.frame)) ?? doc.frames.find((f) => f.id === b.frame);
  const chat = isDesignId(b.chat) ? b.chat : FIRST_CHAT;
  const sent = Array.isArray(b.pictures) ? [...new Set(b.pictures.filter(isDesignId))] : [];
  if (sent.length > MAX_ASK_PICTURES) throw new DesignError(`Send ${MAX_ASK_PICTURES} pictures at most.`);
  const pictures = (await designs.pictures(id, sent)).map((p) => p.id);
  if (pictures.length < sent.length) throw new DesignError("A picture you added isn't here any more. Add it again.");
  // What this chat came to, however long ago: another chat's is nothing to this one.
  const before = (await designs.asks(id)).filter((a) => a.status !== "working" && chatOf(a) === chat);
  const undone = new Set(Array.isArray(b.undone) ? b.undone.filter(isDesignId) : []);
  // What is selected as it looks: for this ask only, so it is kept nowhere.
  const look = typeof b.look === "string" && b.look ? cleanPicture(b.look) : "";
  // "More like the screenshot", with none sent this time, is about the ones sent last.
  const again = !pictures.length && OF_PICTURES.test(text) ? (before.findLast((a) => a.pictures?.length)?.pictures ?? []) : [];
  const ask: DesignAsk = { id: designId("q"), ...(chat === FIRST_CHAT ? {} : { chat }), text, tool, ...(pictures.length ? { pictures } : {}), ...(model && model !== "auto" ? { model } : {}), ...(account ? { account } : {}), ...(frame ? { frame: frame.id, ...(node && findNode(frame.root, node) ? { node } : {}) } : {}), status: "working", answer: "", at: Date.now() };
  if (!(await designs.begin(id, ask))) throw new DesignError("Something is being drawn already. Wait for it, or stop it first.", 409);
  // What the person did by hand since the last version, so it can be gone back to whatever comes of this.
  await designs.keepVersion(id, { why: "before", ask }).catch((e: Error) => console.error("[design] a version couldn't be kept:", e.message));

  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" });
  let here = true;
  res.on("close", () => (here = false));
  res.on("error", () => (here = false));
  const send = (line: unknown) => void (here && !res.writableEnded && res.write(`${JSON.stringify(line)}\n`));
  send({ t: "start", ask });
  // A model can think for minutes before its first word; something on the line keeps what is in between from giving up on it.
  const quiet = setInterval(() => send({ t: "text", text: "" }), 20_000);
  quiet.unref?.();

  const host = d.host(me.id);
  const go = async (onText: (piece: string) => void, signal: AbortSignal) => {
    // The project as it is now. One that has gone, or can't be read, is no reason not to draw: it draws without it.
    const scan = doc.folder ? await scanFor(host, me.id, doc.folder, 10 * SCAN_FRESH).catch(() => null) : null;
    // Asked before the page had put the project's tokens on it: put there first, since the board draws only what the design holds.
    const own = scan?.tokens.length && !doc.tokens.length ? await designs.change(id, (now) => (now.tokens.length ? now : { ...now, tokens: scan.tokens })).catch(() => null) : null;
    const refs = (await designs.pictures(id, pictures.length ? pictures : again)).map((p) => p.url);
    const seen = [...(look && !/^data:image\/svg/i.test(look) ? [look] : []), ...refs];
    const prompt = designPrompt({ ask, doc: { ...doc, tokens: own?.tokens ?? doc.tokens }, components: scan?.components ?? [], folder: !!scan, before, undone, look: seen.length > refs.length, refs: refs.length, again: !pictures.length });
    const progress = (v: unknown) => {
      const { text: piece, does } = (v ?? {}) as { text?: unknown; does?: unknown };
      if (typeof piece === "string" && piece) onText(piece);
      const doing = does ? designs.does(ask.id, does) : null;
      if (doing) send({ t: "doing", doing });
    };
    // With no project there is nothing to read, so the tool answers from the prompt alone and brings none of its own kit.
    const params = { tool, system: DESIGN_SYSTEM, prompt, ...(ask.model ? { model: ask.model } : {}), ...(ask.account ? { account: ask.account } : {}), ...(scan ? { cwd: doc.folder } : { lean: true }), ...(seen.length ? { pictures: seen } : {}), timeoutMs: ASK_MS };
    const r = (await host("ask", params, ASK_MS + 15_000, { progress, signal })) as { text?: unknown; pictures?: unknown } | null;
    // A Friday on the computer from before it could hand pictures over answers as if there were none.
    if (pictures.length && r?.pictures !== seen.length) throw new DesignError("The pictures didn't reach the tool. Update the Friday app on your computer, then ask again.");
    return { text: typeof r?.text === "string" ? r.text : "" };
  };
  const words = (e: Error, ms: number) => askWords(tool, e.message, { late: ms >= ASK_MS - 1000, clock: d.local });
  // Not waited for here: the page may go, and Friday closing must not wait ten minutes on it.
  void designs.run(id, ask, go, (piece) => send({ t: "text", text: piece }), { words }).then((end) => {
    clearInterval(quiet);
    send({ t: end.status === "done" ? "done" : "failed", ask: end });
    if (!res.writableEnded) res.end();
  });
}
