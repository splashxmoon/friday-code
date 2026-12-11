import type { Icon } from "./icons.js";

/**
 * Settings' pages, by name, and how an old link finds one: what the app's start needs of Settings (App's routes, the command
 * palette), kept apart from the page itself so that loads only when Settings opens (Settings.tsx, lazy in App).
 *
 * Eight pages where there were 21 (Arun, 2026-12-04, approving the redesign mock: "your mockups of settings ... is good"): what
 * Friday looks like and tells you (General), the coding tools and models (Coding tools), what agents remember and may do
 * (Agents), what happens after a run (Checks & review), the services Friday talks to (Connections), this computer, your phone and
 * your other computers (Devices), what is kept and what leaves (Storage & data), and About, set apart. The hosted edition adds
 * its team pages under Workspace. Search finds single settings (settings/registry.tsx), not pages.
 */
export type Group = "You" | "Agents" | "Connect" | "This computer" | "Workspace" | "About";

export interface SectionDef {
  id: string;
  label: string;
  group: Group;
  icon: Parameters<typeof Icon>[0]["name"];
  /** What is on it, for the command palette and an old-style page search. */
  keywords: string;
  /** Only on this computer's Friday; `desktop`: only in the desktop app. */
  local?: boolean;
  desktop?: boolean;
  /** A long page: links to its parts under its title. */
  jump?: boolean;
}

/**
 * Settings v2 (Arun, 2026-12-09, approving HQ design/settings-v2.html: "Go for it"): short pages, one topic each, in four groups
 * named for what you'd look for (You, Agents, Connect, This computer), and About set apart. Today's pages had grown by code:
 * "Memory & access" held permissions, usage, git, safety, an experiment and memory. Nothing was removed; every old name still
 * opens the page its settings are on now (ALIASES).
 */
export const SECTIONS: SectionDef[] = [
  { id: "appearance", label: "Appearance", group: "You", icon: "sun", keywords: "appearance theme dark light accent size font contrast motion layout backdrop colour color themes" },
  { id: "notifications", label: "Notifications", group: "You", icon: "bell", keywords: "notifications alerts chime sound phone slack brief away" },
  { id: "voice", label: "Voice", group: "You", icon: "mic", keywords: "voice microphone speech dictation whisper language", local: true },
  { id: "keyboard", label: "Keyboard", group: "You", icon: "keyboard", keywords: "shortcuts keyboard keys hotkeys" },
  { id: "tools", label: "Coding tools", group: "Agents", icon: "code", keywords: "coding tools claude code codex cursor accounts install update editor ide" },
  { id: "models", label: "Models", group: "Agents", icon: "box", keywords: "models default model own api key local ollama llama byok openai" },
  { id: "beside", label: "Beside you", group: "Agents", icon: "eye", keywords: "beside you notice failed commands stack traces editor selections quiet hours pause", local: true, desktop: true },
  { id: "checks", label: "Checks & review", group: "Agents", icon: "check", keywords: "checks verify review second proof clips record pull request", local: true },
  { id: "memory", label: "Memory", group: "Agents", icon: "memory", keywords: "memory lessons learned brain" },
  { id: "safety", label: "Permissions & safety", group: "Agents", icon: "shield", keywords: "permissions screen computer use protected paths own accounts what went out freehand experimental" },
  { id: "git", label: "Git & GitHub", group: "Connect", icon: "commit", jump: true, keywords: "github git commit co-author coauthor pull request /friday comments ticket ci fixer" },
  { id: "connections", label: "Apps", group: "Connect", icon: "plug", keywords: "apps connections chrome browser extension slack linear integration" },
  { id: "devices", label: "Devices", group: "This computer", icon: "server", jump: true, keywords: "this computer keep awake sleep phone iphone pair other computers remote ssh host tailscale" },
  { id: "data", label: "Storage & data", group: "This computer", icon: "folder", keywords: "storage disk clean up trash privacy anonymous usage limits costs tokens backup export import reset" },
  { id: "about", label: "About", group: "About", icon: "help", keywords: "version update release notes what's new health diagnostics log help feedback setup star github" },
];
export const GROUPS: Group[] = ["You", "Agents", "Connect", "This computer", "Workspace", "About"];

/**
 * The pages a search finds by their own words: those holding the most of its words. Settings' own search finds single settings
 * (settings/registry.tsx); this is for the palette and tests.
 */
export function sectionsMatching<T extends { label: string; group: string; keywords: string }>(list: T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const starts = (text: string, w: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(text);
  const scored = list.map((s) => {
    const text = `${s.label} ${s.group} ${s.keywords}`.toLowerCase();
    return { s, n: words.filter((w) => starts(text, w)).length };
  });
  const best = Math.max(...scored.map((x) => x.n));
  return best ? scored.filter((x) => x.n === best).map((x) => x.s) : [];
}

/**
 * Every name a page has had, to the page it is on now: the 21 old sections (and the older tab names before them) keep working
 * in links, the palette and openSettings("voice"). ANCHORS says which card on that page the old name was, to scroll to.
 */
const ALIASES: Record<string, string> = {
  account: "appearance",
  general: "appearance",
  backdrop: "appearance",
  shortcuts: "keyboard",
  "coding-tools": "tools",
  editor: "tools",
  "own-models": "models",
  agents: "safety",
  permissions: "safety",
  experimental: "safety",
  usage: "data",
  proof: "checks",
  "proof-clips": "checks",
  review: "checks",
  computer: "devices",
  machine: "devices",
  phone: "devices",
  "other-computers": "devices",
  computers: "devices",
  hosts: "devices",
  github: "git",
  coauthor: "git",
  chrome: "connections",
  channels: "connections",
  slack: "connections",
  linear: "connections",
  apps: "connections",
  privacy: "data",
  analytics: "data",
  storage: "data",
  backup: "data",
  updates: "about",
  help: "about",
  feedback: "about",
  integrations: "connections",
};

/** The card on its page an old section name was: its heading carries id `set-<anchor>`. */
export const ANCHORS: Record<string, string> = {
  backdrop: "backdrop",
  "coding-tools": "on-this-computer",
  editor: "editor",
  "own-models": "models",
  proof: "proof-clips",
  "proof-clips": "proof-clips",
  computer: "this-computer",
  machine: "this-computer",
  phone: "phone",
  "other-computers": "other-computers",
  computers: "other-computers",
  hosts: "other-computers",
  github: "github",
  coauthor: "github",
  privacy: "privacy",
  analytics: "privacy",
  storage: "storage",
  backup: "backup",
  updates: "about",
  help: "help",
  feedback: "help",
};

/** A page by any name it has had. */
export function settingsSection(id: string | null | undefined): string {
  const s = ALIASES[id ?? ""] ?? id ?? "";
  return SECTIONS.some((x) => x.id === s) ? s : "appearance";
}
