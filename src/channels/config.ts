import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { hasVault, isSealed, seal, unseal } from "../local/vault.js";
import { ownSecret } from "../secrets.js";

/**
 * What Slack and Linear need kept on this computer: their tokens, and what the person picked (which Linear team works in which
 * folder). One file beside Friday's data, this person's alone (0600), as the coding tools' MCP connections are
 * (runner/connections.ts). Nothing of it goes to the page but whether each is connected and what to show.
 */

export interface LinearConfig {
  clientId: string;
  clientSecret?: string;
  access?: string;
  refresh?: string;
  expires?: number;
  /** The app's own user in the Linear workspace, and the workspace. */
  app?: { id: string; name: string; org: string; urlKey: string; /** The workspace's id, which Linear's webhooks name it by. */ orgId?: string };
  /** The person at this computer, in Linear: only their asks run straight away. */
  me?: { id: string; name: string };
  /** A Linear team's folder on this computer, by team id: picked once, kept. */
  teams?: Record<string, string>;
  /** Those teams' names, for Settings. */
  teamNames?: Record<string, string>;
  /** When it was connected: sessions older than this are left alone. */
  since?: number;
  /** Sessions waiting for "which project": the ask and the folders offered, kept so a restart doesn't strand them. */
  choosing?: Record<string, { ask: string; folders: string[]; after: string }>;
  /** Signed in with Friday's own Linear app (builtin-apps.ts), not one of the person's. */
  builtIn?: boolean;
}

export interface SlackConfig {
  /** xoxb-: the bot's token. */
  bot: string;
  /** xapp-: the app-level token Socket Mode connects with. Empty for Friday's own app, which comes through Friday's relay. */
  app: string;
  /** Added with Friday's own Slack app (Add to Slack, spec 11): its events come through Friday's relay, not Socket Mode. */
  via?: "friday";
  team?: { id: string; name: string; url?: string };
  botUser?: string;
  /** The person at this computer, in Slack. */
  me?: { id: string; name: string };
  /** A channel's folder on this computer, by channel id. */
  channels?: Record<string, string>;
  /** Each channel's own way of running its asks ("this channel uses Codex", "plan first in this channel"): an ask's own words win. */
  runs?: Record<string, { tool?: string; model?: string; mode?: "plan" | "edits" | "full" }>;
  channelNames?: Record<string, string>;
  /** "Needs you" DMs from every thread, not only Slack's (spec 08: off unless turned on). */
  dms?: boolean;
  /** The Slack app's id, for links to its own pages (spec 11: the App-Level Tokens page, opened for the person). */
  appId?: string;
  /** When Friday last heard from Slack (ms): asks after it, while Friday was closed, are found when it's back (spec 11). */
  lastSeen?: number;
  /** Asks waiting for "which project", by "channel:thread", kept so a restart doesn't strand them. */
  choosing?: Record<string, { text: string; title: string; by: { id: string; name: string; me: boolean }; channel: string; thread: string; asked?: string; mate?: { id: string; name: string }; /** Asked in Friday's side pane: its status line and title follow the work. */ pane?: boolean; /** A race: the tools racing. */ race?: { tool: string; model?: string }[]; tool?: string; model?: string; mode?: "plan" | "edits" | "full"; /** The projects offered, for the menu's answer (it carries a number, Slack's limit on a choice's value being short). */ choices?: string[] }>;
}

export interface ChannelsFile {
  linear?: LinearConfig;
  slack?: SlackConfig;
  /** This computer's id and secret on Friday's Slack relay (src/slack-relay.ts), made the first time Add to Slack is pressed. */
  slackRelay?: { id: string; secret: string };
  /** This computer's id and secret on Friday's Linear wake-up relay (src/linear-relay.ts), made when Linear is first connected. */
  linearRelay?: { id: string; secret: string };
}

/**
 * The values in each part that are secrets (security audit 2026-12-11). They are kept sealed with the system's store when there is
 * one (local/vault.ts), so a program that reads the file, or a copy of it on another computer, gets nothing it can use; the rest
 * of the file stays as it reads. And the secret shield is told each by its value (secrets.ts ownSecret), as the relay secrets
 * and Linear's client secret have no shape it would know.
 */
const SECRETS: { [K in keyof ChannelsFile]-?: readonly string[] } = {
  linear: ["clientSecret", "access", "refresh"],
  slack: ["bot", "app"],
  slackRelay: ["secret"],
  linearRelay: ["secret"],
};
const PARTS = Object.keys(SECRETS) as (keyof ChannelsFile)[];
type Part = Record<string, unknown>;

export class ChannelsConfig {
  private cache: ChannelsFile | null = null;
  /**
   * Parts whose secrets couldn't be opened (the keyring gone, Friday started without one beside a desktop app that sealed them), as
   * the file has them. They read as not there, so each shows as needing connecting again, and they are written back as they were
   * until connected again or removed: a start without the vault never wipes what the desktop app kept.
   */
  private lost: Partial<Record<keyof ChannelsFile, unknown>> = {};

  constructor(readonly file: string) {}

  read(): ChannelsFile {
    if (this.cache) return this.cache;
    let kept: ChannelsFile;
    try {
      kept = existsSync(this.file) ? (JSON.parse(readFileSync(this.file, "utf8")) as ChannelsFile) : {};
    } catch {
      kept = {};
    }
    const out: Record<string, unknown> = kept && typeof kept === "object" && !Array.isArray(kept) ? { ...kept } : {};
    this.lost = {};
    for (const part of PARTS) {
      const raw = out[part];
      if (!raw || typeof raw !== "object") continue;
      const plain: Part = { ...(raw as Part) };
      let opened = true;
      for (const f of SECRETS[part]) {
        const v = plain[f];
        if (typeof v !== "string" || !v) continue;
        const p = unseal(v);
        if (p === null) {
          opened = false;
          break;
        }
        plain[f] = p;
        ownSecret(p);
      }
      if (opened) out[part] = plain;
      else {
        this.lost[part] = raw;
        delete out[part];
      }
    }
    this.cache = out as ChannelsFile;
    return this.cache;
  }

  /**
   * Sealed now, as Friday starts with a vault, if any secret in the file is still plain (kept by an earlier version). Otherwise it
   * stayed plain until something next wrote the file, which for a set-up connection can be weeks (security audit 2026-12-11).
   */
  sealKept(): void {
    if (!hasVault() || !existsSync(this.file)) return;
    let raw: Record<string, Record<string, unknown> | undefined>;
    try {
      raw = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      return;
    }
    const plain = PARTS.some((part) => SECRETS[part].some((f) => { const v = raw?.[part]?.[f]; return typeof v === "string" && !!v && !isSealed(v); }));
    if (plain) this.write(this.read());
  }

  write(next: ChannelsFile): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const out: Record<string, unknown> = { ...next };
    for (const part of PARTS) {
      const cur = out[part];
      if (!cur || typeof cur !== "object") {
        if (this.lost[part] !== undefined) out[part] = this.lost[part];
        continue;
      }
      // Set again: what couldn't be opened is replaced. Sealed here, so one kept plain by an earlier version is sealed by this write.
      delete this.lost[part];
      const sealed: Part = { ...(cur as Part) };
      for (const f of SECRETS[part]) {
        const v = sealed[f];
        if (typeof v !== "string" || !v) continue;
        ownSecret(v);
        sealed[f] = seal(v);
      }
      out[part] = sealed;
    }
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(out, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
    if (process.platform !== "win32") chmodSync(this.file, 0o600);
    this.cache = next;
  }

  patch<K extends keyof ChannelsFile>(key: K, v: ChannelsFile[K] | null): void {
    const cur = { ...this.read() };
    if (v === null) {
      delete cur[key];
      // Removed by the person: what couldn't be opened goes with it.
      delete this.lost[key];
    } else cur[key] = v;
    this.write(cur);
  }
}
