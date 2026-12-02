import { useSyncExternalStore } from "react";
import type { MessageCatalog, MessageKey } from "./keys.js";

/**
 * Lightweight, zero-dependency i18n scaffolding (Option A):
 * - English stays inline at every `t("key", "English fallback")` call and acts as the fallback.
 * - Non-English locales live in their own typed files (e.g. `zh-CN.ts`), lazy-loaded only when active so
 *   English users do not download the Chinese catalog.
 * - Plurals, dates, relative times, and numbers go through the standard `Intl` APIs.
 */

export type Locale = "en" | "zh-CN";
export type LocaleChoice = "system" | Locale;
export type { MessageCatalog, MessageKey };

export const SUPPORTED_LOCALES: readonly Locale[] = ["en", "zh-CN"];
export const LOCALE_STORAGE_KEY = "mpa.locale";

/** Native language labels (autonyms), so users can always recognize their own language. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  "zh-CN": "简体中文",
};

function browserLanguages(): readonly string[] {
  if (typeof window === "undefined" || typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];
}

/**
 * Match a list of BCP-47 tags (from `navigator.languages` / `navigator.language`) to a supported locale.
 * Simplified Chinese tags (`zh`, `zh-CN`, `zh-Hans`, `zh-SG`) resolve to `zh-CN`; everything else falls back to `en`.
 */
export function resolveSystemLocale(languages: readonly string[] = browserLanguages()): Locale {
  for (const raw of languages) {
    const tag = raw.trim().toLowerCase().replace(/_/g, "-");
    if (!tag) continue;
    if (tag === "en" || tag.startsWith("en-")) return "en";
    if (tag === "zh" || tag === "zh-cn" || tag === "zh-sg" || tag === "zh-hans" || tag.startsWith("zh-hans-")) {
      return "zh-CN";
    }
  }
  return "en";
}

function readChoice(): LocaleChoice | undefined {
  try {
    const value = localStorage.getItem(LOCALE_STORAGE_KEY);
    return value === "en" || value === "zh-CN" ? value : "system";
  } catch {
    return undefined;
  }
}

type CatalogLocale = Exclude<Locale, "en">;
const readCatalog = async (): Promise<MessageCatalog> => (await import("./zh-CN.js")).zhCN;

/** Each window owns its choice, loaded catalogs and React subscriptions. */
export function createLocaleStore(fetchCatalog: (locale: CatalogLocale) => Promise<MessageCatalog> = readCatalog) {
  const catalogs = new Map<Locale, MessageCatalog>();
  const loading = new Map<Locale, Promise<void>>();
  const failed = new Set<Locale>();
  const listeners = new Set<() => void>();
  let choice = readChoice() ?? "system";
  let memoryOnly = false;

  function readSnapshot() {
    const languages = browserLanguages();
    const systemLocale = resolveSystemLocale(languages);
    const locale = choice === "system" ? systemLocale : choice;
    return {
      choice,
      systemLocale,
      locale,
      formatLocale: choice === "system" && locale === "en" ? languages[0] : locale,
      catalog: catalogs.get(locale),
      loadFailed: failed.has(locale),
    };
  }
  let snapshot = readSnapshot();

  function publish() {
    const next = readSnapshot();
    if (typeof document !== "undefined") document.documentElement.lang = next.locale;
    if (
      next.choice === snapshot.choice && next.systemLocale === snapshot.systemLocale &&
      next.formatLocale === snapshot.formatLocale && next.catalog === snapshot.catalog && next.loadFailed === snapshot.loadFailed
    ) return;
    snapshot = next;
    listeners.forEach((fn) => fn());
    if (typeof window !== "undefined") window.dispatchEvent?.(new Event("friday:locale"));
  }

  function registerCatalog(locale: CatalogLocale, messages: MessageCatalog): void {
    catalogs.set(locale, messages);
    failed.delete(locale);
    publish();
  }

  async function loadLocale(locale = snapshot.locale): Promise<void> {
    if (locale === "en" || catalogs.has(locale)) return;
    const pending = loading.get(locale);
    if (pending) return pending;
    const task = Promise.resolve()
      .then(() => fetchCatalog(locale))
      .then(
        (messages) => { if (!catalogs.has(locale)) registerCatalog(locale, messages); },
        () => {
          // The inline English is usable. Let the picker retry without triggering BuildWatch's page reload.
          if (catalogs.has(locale)) return;
          failed.add(locale);
          publish();
        },
      )
      .finally(() => loading.delete(locale));
    loading.set(locale, task);
    return task;
  }

  function applyLocale(): void {
    if (!memoryOnly) choice = readChoice() ?? choice;
    publish();
    void loadLocale();
  }

  function chooseLocale(next: LocaleChoice): void {
    choice = next;
    try {
      if (next === "system") localStorage.removeItem(LOCALE_STORAGE_KEY);
      else localStorage.setItem(LOCALE_STORAGE_KEY, next);
      memoryOnly = false;
    } catch {
      memoryOnly = true; // A denied write must take precedence over a stale but still readable stored value.
    }
    applyLocale();
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (event) => {
      if (event.key !== LOCALE_STORAGE_KEY && event.key !== null) return;
      try {
        if (event.storageArea && event.storageArea !== window.localStorage) return;
      } catch {
        return; // The browser can deny access to the storage area itself.
      }
      memoryOnly = false;
      applyLocale();
    });
    window.addEventListener("languagechange", applyLocale);
    window.addEventListener("online", () => { if (snapshot.loadFailed) void loadLocale(); });
  }

  return {
    chooseLocale, applyLocale, loadLocale, registerCatalog,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const store = createLocaleStore();
export const { chooseLocale, applyLocale, loadLocale, registerCatalog } = store;
export const localeChoice = (): LocaleChoice => store.getSnapshot().choice;
export const currentLocale = (): Locale => store.getSnapshot().locale;

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const v = vars[key];
    return v === undefined ? match : String(v);
  });
}

/**
 * Translate a message key with inline English fallback.
 * Example: `t("settings.theme", "Theme")`.
 */
export function t<K extends MessageKey>(key: K, fallback: string, vars?: Record<string, string | number>): string {
  const template = store.getSnapshot().catalog?.[key] ?? fallback;
  return interpolate(template, vars);
}

/** Format a number using `Intl.NumberFormat` for the active locale. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions, locale = store.getSnapshot().formatLocale): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

/** Format a date or timestamp using `Intl.DateTimeFormat` for the active locale. */
export function formatDate(value: Date | number, options?: Intl.DateTimeFormatOptions, locale = store.getSnapshot().formatLocale): string {
  return new Intl.DateTimeFormat(locale, options).format(value);
}

/** Format a relative time offset (e.g. `-4, "minute"`) using `Intl.RelativeTimeFormat` for the active locale. */
export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  options?: Intl.RelativeTimeFormatOptions,
  locale = store.getSnapshot().formatLocale,
): string {
  return new Intl.RelativeTimeFormat(locale, options).format(value, unit);
}

export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** Pick the plural form for `count` via `Intl.PluralRules` and format `{count}` via `Intl.NumberFormat`. */
export function plural(count: number, forms: PluralForms, locale?: Locale): string {
  const rule = new Intl.PluralRules(locale ?? currentLocale()).select(count);
  const template = forms[rule] ?? forms.other;
  return interpolate(template, { count: formatNumber(count, undefined, locale) });
}

/**
 * Translate a pluralized message using `Intl.PluralRules` and `Intl.NumberFormat`.
 * English selects from `fallback`; translated locales use the catalog entry (with `{count}` formatted via `Intl`).
 */
export function tPlural<K extends MessageKey>(
  key: K,
  count: number,
  fallback: PluralForms,
  vars?: Record<string, string | number>,
): string {
  const translated = store.getSnapshot().catalog?.[key];
  const template = translated ?? fallback[new Intl.PluralRules("en").select(count)] ?? fallback.other;
  return interpolate(template, { ...vars, count: formatNumber(count) });
}

/** React hook returning the active locale state and setter; re-renders automatically on language change. */
export function useLocale(): {
  choice: LocaleChoice;
  locale: Locale;
  systemLocale: Locale;
  loadFailed: boolean;
  setLocale: (choice: LocaleChoice) => void;
} {
  const { choice, locale, systemLocale, loadFailed } = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { choice, locale, systemLocale, loadFailed, setLocale: chooseLocale };
}

/** React hook returning `t` bound to live locale updates (triggers re-render when locale or catalog loads). */
export function useT(): typeof t {
  useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return t;
}
