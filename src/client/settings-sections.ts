import type { Icon } from "./icons.js";
import { currentLocale, t, type MessageKey } from "./i18n/index.js";

/**
 * Settings' sections, by name, and how a search or an old link finds one: what the app's start needs of Settings (App's routes,
 * the command palette), kept apart from the page itself so that loads only when Settings opens (Settings.tsx, lazy in App).
 *
 * Grouped by what somebody comes to change (Arun, 2026-11-08: "regroup tabs and add proper categories for users to find
 * everything quickly… think about this from a user stand point"): the app itself (General), how the agents work (Agents), the
 * machines they run on (Computers), the services Friday talks to (Connections), the team (Workspace), what leaves this computer
 * and the settings file (Privacy & data), and updates and help (Help). One thing a tab; nothing parked where it happened to fit.
 */
export type Group = "General" | "Agents" | "Computers" | "Connections" | "Workspace" | "Privacy & data" | "Help";

export interface SectionDef {
  id: string;
  label: string;
  group: Group;
  icon: Parameters<typeof Icon>[0]["name"];
  /** One sentence under the title: what this section is for. */
  blurb: string;
  /** What is in it, for the search box: a setting is found by what it does, not only by which section it is in. */
  keywords: string;
}

export const SECTIONS: SectionDef[] = [
  // ── General: you, and how Friday looks and talks to you ──
  // No Profile on your own computer: there is no account (Arun, 2026-10-26: "get rid of ... the profile page in settings").
  {
    id: "appearance",
    label: "Appearance",
    group: "General",
    icon: "sun",
    blurb: "How Friday looks on this device.",
    // Each thing on its page, by the word on it: a search for accent or layout found nothing (audit e2e, Arun 2026-11-04).
    keywords:
      "theme dark light mode color colour look system size zoom text font scale motion animation accent contrast layout session focus classic language locale",
  },
  // Backdrops behind the app (SettingsBackdrop.tsx), from this computer's own folder: the open-source edition's (the hosted one has none).
  {
    id: "backdrop",
    label: "Backdrop",
    group: "General",
    icon: "image",
    blurb: "What fills the window behind Friday: one of Friday's own, a picture or video of yours, or one an agent makes from a few words.",
    keywords: "backdrop background wallpaper image picture photo video shader canvas animated aurora dim blur",
  },
  {
    id: "notifications",
    label: "Notifications",
    group: "General",
    icon: "bell",
    blurb:
      "Only when something waits on you: a question, a finished run, a failure. Banners come while Friday's window is hidden; the chime, if you want it, either way.",
    keywords: "alerts away banner chime sound permission limit usage 80 five hour",
  },
  // Voice input (VoiceSettings.tsx): the open-source edition's for now (Settings.tsx hides it elsewhere).
  {
    id: "voice",
    label: "Voice",
    group: "General",
    icon: "mic",
    blurb: "Talk instead of typing, in any box where you tell an agent what to do.",
    keywords: "voice microphone mic talk speak speech dictate dictation transcribe whisper hold tap option alt space shortcut language send when you stop own key offline",
  },
  {
    id: "shortcuts",
    label: "Shortcuts",
    group: "General",
    icon: "keyboard",
    blurb: "Every key that does something.",
    keywords: "keyboard keys hotkeys command",
  },

  // ── Agents: which tools and models do the work, what they remember, what they may touch, and how much they have used ──
  {
    id: "coding-tools",
    label: "Coding tools",
    group: "Agents",
    icon: "code",
    blurb: "The coding tools on this computer, and the accounts each one uses.",
    keywords: "coding tools tool claude code codex cursor copilot opencode antigravity agy devin junie kiro droid amp muse pi sign in sign out install account accounts login acp other agent command fewer more editor vs code vscode remove download",
  },
  // One Models section in the hosted edition (UX audit F10, 2026-11-07): Friday's models and your own, in two groups
  // (Settings.tsx). "models", the old Friday's models section, opens it (settingsSection).
  {
    id: "own-models",
    label: "Models",
    group: "Agents",
    icon: "key",
    blurb: "Your own API keys, and models running on this computer, for Friday's agent.",
    keywords: "own model api key byok bring your own ollama lm studio local openai anthropic gemini groq deepseek mistral friday code",
  },
  {
    id: "memory",
    label: "Memory",
    group: "Agents",
    icon: "bulb",
    blurb: "What your agents learned in each repository.",
    keywords: "memory project lessons learned corrections checks brain remember forget",
  },
  // What agents may do on the computer beyond its folders: see the screen and use the mouse and keyboard (ComputerUse.tsx). It
  // sat under Computer, beside keeping it awake; it is a permission somebody comes looking for as one.
  {
    id: "permissions",
    label: "Permissions",
    group: "Agents",
    icon: "shield",
    blurb: "What agents may do on this computer beyond the folders you give them.",
    keywords: "permission permissions computer use screen mouse keyboard control click type allow access safety",
  },
  // Not a section: a row to the Usage page, so a search for usage, a budget or a limit finds it (audit REST-21, Arun 2026-11-04).
  // App.tsx opens the page for it.
  // The one Usage: the team's spend and credits are on that page too (UX audit F10, 2026-11-07).
  {
    id: "usage-limits",
    label: "Usage",
    group: "Agents",
    icon: "usage",
    blurb: "Your coding tools' limits, what your plans cost, and the tokens your agents used.",
    keywords: "usage limits limit budget spend cost price plan tokens credits 5-hour weekly alert reset heatmap busiest hours history daily",
  },

  // ── Computers: this one, and the others agents can run on ──
  // "Computer & coding tools" was one page; now the computer and the tools on it are two (Arun, 2026-11-04: "split up the coding
  // tools and computer in the settings into two seperate tabs"). Old links to "computer" land on the computer, "tools" on the tools.
  {
    id: "computer",
    label: "This computer",
    group: "Computers",
    icon: "server",
    blurb: "The computer your coding agents run on, and keeping it awake while they do.",
    keywords: "computer machine connect connected link folder runner keep awake sleep",
  },
  // The Friday iPhone app (PhoneSettings.tsx): a section of its own since 2026-11-24 (Arun: "create a new section in the settings page
  // specifically for phone"), was a group in This computer. The open-source edition's: the phone connects to this computer's Friday.
  // Arun's own build only for now (2026-11-25: "leave all of the phone stuff out for now… there is more work we need to do").
  // Your other computers (ComputersSettings.tsx): ones that help this one (linked, Computers.tsx) and ones that run on their own
  // (hosts, local/hosts.ts, spec 15), one page since 2026-11-26. Only on this computer's Friday.
  {
    id: "other-computers",
    label: "Other computers",
    group: "Computers",
    icon: "columns",
    blurb: "Run agents on your other machines, or keep a Friday running on one while this computer sleeps.",
    keywords: "other computers machine remote ssh tailscale wi-fi link pair add computer hub runs on server hosts host vm cloud box hetzner digitalocean aws linux mac mini always on keep running laptop closed sleep tunnel",
  },

  // ── Connections: the services Friday works with ──
  // Friday for Chrome (ChromeSettings.tsx, chrome-link.ts): your own Chrome, where crew mates work alongside you. This computer's
  // Friday only (Settings.tsx hides it elsewhere). In the open-source edition since v0.4.10.
  {
    id: "chrome",
    label: "Chrome",
    group: "Connections",
    icon: "globe",
    blurb: "Your crew mates in your own Chrome: ask about a page, share a tab for them to work in, take it back any time.",
    keywords: "chrome browser extension side panel tab share take back pair code load unpacked crew mate web page selection",
  },
  {
    id: "github",
    label: "GitHub",
    group: "Connections",
    icon: "gitPullRequest",
    blurb: "The GitHub login your agents clone, push and open pull requests with.",
    keywords: "github git login sign in pull request pr repos clone push token gh",
  },
  // Slack and Linear on your own computer (SettingsChannels.tsx, specs 08 and 11): in Arun's own build only, out of the open-source
  // edition (Arun, 2026-11-20: "remove the linear and slack integration too"; 2026-11-24: "no open source build yet").

  // ── Workspace: the team, and what it pays ──

  // ── Privacy & data: what leaves this computer, and the settings file ──
  {
    id: "privacy",
    label: "Privacy",
    group: "Privacy & data",
    icon: "eye",
    blurb: "What Friday sends about how it's used, and what it never sends.",
    keywords: "privacy analytics usage share telemetry anonymous data collect send tracking",
  },
  {
    id: "storage",
    label: "Storage",
    group: "Privacy & data",
    icon: "folder",
    blurb: "What Friday keeps on this computer, and clearing what's no longer needed.",
    // "screen" is Permissions' (screen recording): the agents' pictures are found as pictures here.
    keywords: "storage disk space size clean up free delete copies worktrees trash cache pictures gb full",
  },
  {
    id: "data",
    label: "Backup & reset",
    group: "Privacy & data",
    icon: "download",
    blurb: "Carry your settings to another computer, or start them over.",
    keywords: "export import backup reset restore file defaults start over",
  },

  // ── Help: staying current, and getting help ──
  {
    id: "updates",
    label: "Updates",
    group: "Help",
    icon: "refresh",
    blurb: "Which version you have, newer ones, and what each one changed.",
    keywords: "version update updates release notes what's new whats changelog desktop app restart download diagnostics log crash bug report",
  },
  {
    id: "help",
    label: "Help & feedback",
    group: "Help",
    icon: "help",
    blurb: "Set this computer up again, or tell us what's broken.",
    keywords: "help feedback bug report issue setup set up onboarding welcome",
  },
];
export const GROUPS: Group[] = ["General", "Agents", "Computers", "Connections", "Workspace", "Privacy & data", "Help"];

/**
 * The sections a search finds: those holding the most of its words. Every word used to be required, so "dark mode" found
 * nothing because no section said "mode"; now a section with more of the words wins, and one word is enough.
 */

const GROUP_KEYS: Record<Group, MessageKey> = {
  General: "settings.group.general",
  Agents: "settings.group.agents",
  Computers: "settings.group.computers",
  Connections: "settings.group.connections",
  Workspace: "settings.group.workspace",
  "Privacy & data": "settings.group.privacyData",
  Help: "settings.group.help",
};

const SECTION_KEYS: Record<string, { label: MessageKey; blurb: MessageKey; keywords: MessageKey }> = {
  appearance: { label: "settings.section.appearance.label", blurb: "settings.section.appearance.blurb", keywords: "settings.section.appearance.keywords" },
  backdrop: { label: "settings.section.backdrop.label", blurb: "settings.section.backdrop.blurb", keywords: "settings.section.backdrop.keywords" },
  notifications: { label: "settings.section.notifications.label", blurb: "settings.section.notifications.blurb", keywords: "settings.section.notifications.keywords" },
  voice: { label: "settings.section.voice.label", blurb: "settings.section.voice.blurb", keywords: "settings.section.voice.keywords" },
  shortcuts: { label: "settings.section.shortcuts.label", blurb: "settings.section.shortcuts.blurb", keywords: "settings.section.shortcuts.keywords" },
  "coding-tools": { label: "settings.section.codingTools.label", blurb: "settings.section.codingTools.blurb", keywords: "settings.section.codingTools.keywords" },
  "own-models": { label: "settings.section.ownModels.label", blurb: "settings.section.ownModels.blurb", keywords: "settings.section.ownModels.keywords" },
  memory: { label: "settings.section.memory.label", blurb: "settings.section.memory.blurb", keywords: "settings.section.memory.keywords" },
  permissions: { label: "settings.section.permissions.label", blurb: "settings.section.permissions.blurb", keywords: "settings.section.permissions.keywords" },
  "usage-limits": { label: "settings.section.usageLimits.label", blurb: "settings.section.usageLimits.blurb", keywords: "settings.section.usageLimits.keywords" },
  computer: { label: "settings.section.computer.label", blurb: "settings.section.computer.blurb", keywords: "settings.section.computer.keywords" },
  "other-computers": { label: "settings.section.otherComputers.label", blurb: "settings.section.otherComputers.blurb", keywords: "settings.section.otherComputers.keywords" },
  chrome: { label: "settings.section.chrome.label", blurb: "settings.section.chrome.blurb", keywords: "settings.section.chrome.keywords" },
  github: { label: "settings.section.github.label", blurb: "settings.section.github.blurb", keywords: "settings.section.github.keywords" },
  privacy: { label: "settings.section.privacy.label", blurb: "settings.section.privacy.blurb", keywords: "settings.section.privacy.keywords" },
  storage: { label: "settings.section.storage.label", blurb: "settings.section.storage.blurb", keywords: "settings.section.storage.keywords" },
  data: { label: "settings.section.data.label", blurb: "settings.section.data.blurb", keywords: "settings.section.data.keywords" },
  updates: { label: "settings.section.updates.label", blurb: "settings.section.updates.blurb", keywords: "settings.section.updates.keywords" },
  help: { label: "settings.section.help.label", blurb: "settings.section.help.blurb", keywords: "settings.section.help.keywords" },
};

export function groupLabel(g: Group): string {
  return t(GROUP_KEYS[g], g);
}

export function sectionLabel(s: Pick<SectionDef, "id" | "label">): string {
  const k = SECTION_KEYS[s.id];
  return k ? t(k.label, s.label) : s.label;
}

export function sectionBlurb(s: Pick<SectionDef, "id" | "blurb">): string {
  const k = SECTION_KEYS[s.id];
  return k ? t(k.blurb, s.blurb) : s.blurb;
}

export function sectionKeywords(s: Pick<SectionDef, "id" | "keywords">): string {
  const k = SECTION_KEYS[s.id];
  return k && currentLocale() !== "en" ? `${s.keywords} ${t(k.keywords, "")}` : s.keywords;
}

export function sectionsMatching<
  T extends { id?: string; label: string; group: string; blurb: string; keywords: string },
>(list: T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  // A word is found where a word of the section's starts with it: "mic" finds "microphone", and "phone" doesn't (the open-source
  // edition, with no phone row, listed Voice for it). CJK queries match by substring since words are not space-separated.
  const starts = (text: string, w: string) =>
    /\p{Script=Han}/u.test(w)
      ? text.includes(w)
      : new RegExp(`(?:^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(text);
  const scored = list.map((s) => {
    const k = s.id ? SECTION_KEYS[s.id] : undefined;
    const localized =
      k && currentLocale() !== "en"
        ? ` ${t(k.label, "")} ${t(k.blurb, "")} ${t(k.keywords, "")} ${GROUP_KEYS[s.group as Group] ? t(GROUP_KEYS[s.group as Group], "") : ""}`
        : "";
    const text = `${s.label} ${s.group} ${s.blurb} ${s.keywords}${localized}`.toLowerCase();
    return { s, n: words.filter((w) => starts(text, w)).length };
  });
  const best = Math.max(...scored.map((x) => x.n));
  return best ? scored.filter((x) => x.n === best).map((x) => x.s) : [];
}

/** A section by any name it has had: the old tab names keep working for links and for openSettings("account"). */
export function settingsSection(id: string | null | undefined): string {
  const aliases: Record<string, string> = {
    account: "appearance",
    team: "members",
    people: "members",
    machine: "computer",
    computers: "other-computers",
    // Hosts are machines that run on their own, in Other computers (2026-11-26).
    hosts: "other-computers",
    tools: "coding-tools",
    about: "updates",
    feedback: "help",
    analytics: "privacy",
    // One Models (UX audit F10): the old section's name opens the new.
  };
  const s = aliases[id ?? ""] ?? id ?? "";
  return SECTIONS.some((x) => x.id === s) ? s : "appearance";
}
