import { container, propsOf } from "./fake-dom.js";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import {
  chooseLocale, createLocaleStore, currentLocale, formatDate, formatNumber, formatRelativeTime,
  loadLocale, localeChoice, LOCALE_STORAGE_KEY, plural, registerCatalog, resolveSystemLocale,
  t, tPlural, useT, type MessageCatalog, type MessageKey,
} from "../src/client/i18n/index.js";
import { zhCN } from "../src/client/i18n/zh-CN.js";
import { SECTIONS, sectionsMatching } from "../src/client/settings-sections.js";

function replace(ctx: TestContext, target: object, key: PropertyKey, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  ctx.after(() => {
    if (before) Object.defineProperty(target, key, before);
    else Reflect.deleteProperty(target, key);
  });
}

/** Give each test its own storage, system language and known dictionary, including when run by name. */
function page(ctx: TestContext, firstLanguage = "en-US") {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
  };
  const navigator = { languages: [firstLanguage], language: firstLanguage, userAgent: "test" };
  replace(ctx, globalThis, "localStorage", storage);
  replace(ctx, globalThis, "navigator", navigator);
  chooseLocale("system");
  registerCatalog("zh-CN", zhCN);
  return { storage, navigator };
}

test("system matching respects language order and falls back to English", () => {
  for (const tag of ["zh", "zh-CN", "zh-Hans-CN", "zh-SG"]) assert.equal(resolveSystemLocale([tag]), "zh-CN");
  assert.equal(resolveSystemLocale(["fr-FR", "zh-CN"]), "zh-CN");
  assert.equal(resolveSystemLocale(["en-US", "zh-CN"]), "en");
  for (const tags of [[], ["zh-Hant-TW"], ["ja-JP", "de-DE"]]) assert.equal(resolveSystemLocale(tags), "en");
});

test("typed English messages work with a partial Chinese catalog", (ctx) => {
  page(ctx);
  chooseLocale("en");
  assert.equal(t("settings.theme", "Theme"), "Theme");
  const partial: MessageCatalog = { "settings.theme": "主题" };
  registerCatalog("zh-CN", partial);
  chooseLocale("zh-CN");
  assert.equal(t("settings.theme", "Theme"), "主题");
  const key: MessageKey = "settings.appearance.language.loadError";
  assert.equal(t(key, "Couldn't load {language}.", { language: "简体中文" }), "Couldn't load 简体中文.");
  // @ts-expect-error Callers still have to register the key in keys.ts.
  t("settings.unregisteredTypo", "Typo");
  chooseLocale("system");
  assert.equal(localeChoice(), "system");
  assert.equal(localStorage.getItem(LOCALE_STORAGE_KEY), null);
});

test("a failed optional catalog keeps English usable and permits a deduplicated retry", async (ctx) => {
  const { storage } = page(ctx);
  replace(ctx, globalThis, "window", Object.assign(new EventTarget(), { localStorage: storage }));
  let attempts = 0;
  const store = createLocaleStore(async () => {
    if (++attempts === 1) throw new Error("temporary network failure");
    return { "settings.title": "设置" };
  });
  store.chooseLocale("zh-CN");
  await store.loadLocale();
  assert.equal(attempts, 1);
  assert.equal(store.getSnapshot().loadFailed, true);
  assert.equal(store.getSnapshot().catalog?.["settings.title"] ?? "Settings", "Settings");
  await Promise.all([store.loadLocale(), store.loadLocale()]);
  assert.equal(attempts, 2);
  assert.equal(store.getSnapshot().catalog?.["settings.title"], "设置");
  assert.equal(store.getSnapshot().loadFailed, false);
});

test("another window's language choice and storage clear update this window", async (ctx) => {
  const { storage } = page(ctx);
  const win = Object.assign(new EventTarget(), { localStorage: storage });
  replace(ctx, globalThis, "window", win);
  const store = createLocaleStore();
  const seen: string[] = [];
  store.subscribe(() => seen.push(store.getSnapshot().catalog?.["settings.title"] ?? "Settings"));
  storage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
  const change = (key: string | null) => win.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea: storage }));
  change("mpa.theme");
  win.dispatchEvent(Object.assign(new Event("storage"), { key: LOCALE_STORAGE_KEY, storageArea: {} }));
  assert.equal(store.getSnapshot().locale, "en");
  change(LOCALE_STORAGE_KEY);
  await store.loadLocale();
  assert.equal(document.documentElement.lang, "zh-CN");
  assert.equal(seen.at(-1), "设置");
  storage.clear();
  change(null);
  assert.equal(store.getSnapshot().choice, "system");
  assert.equal(document.documentElement.lang, "en");
  assert.equal(seen.at(-1), "Settings");
});

test("system language changes refresh the page while an explicit choice takes precedence", async (ctx) => {
  const { storage, navigator } = page(ctx);
  const win = Object.assign(new EventTarget(), { localStorage: storage });
  replace(ctx, globalThis, "window", win);
  const store = createLocaleStore();
  navigator.languages = ["zh-CN"];
  win.dispatchEvent(new Event("languagechange"));
  await store.loadLocale();
  assert.equal(store.getSnapshot().catalog?.["settings.title"], "设置");
  assert.equal(document.documentElement.lang, "zh-CN");
  store.chooseLocale("en");
  win.dispatchEvent(new Event("languagechange"));
  assert.equal(store.getSnapshot().systemLocale, "zh-CN");
  assert.equal(document.documentElement.lang, "en");
});

test("a denied storage write or removal never reverses the current tab's choice", async (ctx) => {
  const { storage } = page(ctx, "zh-CN");
  storage.setItem(LOCALE_STORAGE_KEY, "en");
  const denied = () => { throw new Error("storage denied"); };
  storage.setItem = denied;
  storage.removeItem = denied;
  chooseLocale("zh-CN");
  await loadLocale();
  assert.equal(localStorage.getItem(LOCALE_STORAGE_KEY), "en");
  assert.equal(localeChoice(), "zh-CN");
  assert.equal(t("settings.title", "Settings"), "设置");
  chooseLocale("system");
  assert.equal(localeChoice(), "system");
  assert.equal(currentLocale(), "zh-CN");
  storage.getItem = denied;
  chooseLocale("en");
  assert.equal(currentLocale(), "en");
});

test("Intl helpers format plurals, numbers, dates and relative times per locale", async (ctx) => {
  page(ctx);
  chooseLocale("en");
  const forms = { one: "{count} section found", other: "{count} sections found" };
  assert.equal(plural(1, forms), "1 section found");
  assert.equal(plural(3, forms), "3 sections found");
  assert.equal(formatNumber(12345), "12,345");
  assert.equal(formatRelativeTime(-4, "minute"), "4 minutes ago");
  chooseLocale("zh-CN");
  await loadLocale("zh-CN");
  assert.equal(tPlural("settings.search.found", 5, forms), "找到 5 个设置项");
  assert.equal(formatRelativeTime(-4, "minute"), "4分钟前");
});

test("System keeps English regional dates, clocks and number grouping", (ctx) => {
  const { navigator } = page(ctx, "en-GB");
  const at = Date.UTC(2026, 11, 1, 17, 45);
  const clock = { hour: "numeric", minute: "2-digit", timeZone: "UTC" } as const;
  const day = { month: "short", day: "numeric", timeZone: "UTC" } as const;
  assert.equal(currentLocale(), "en");
  assert.equal(formatDate(at, clock), "17:45");
  assert.equal(formatDate(at, day), "1 Dec");
  chooseLocale("en");
  assert.equal(formatDate(at, clock), new Intl.DateTimeFormat("en", clock).format(at));
  navigator.languages = ["en-IN"];
  chooseLocale("system");
  assert.equal(formatNumber(1234567), "12,34,567");
  assert.equal(tPlural("settings.search.found", 1234567, { other: "{count} sections" }), "12,34,567 sections");
});

test("Settings search finds sections in both English and Chinese", (ctx) => {
  page(ctx);
  const ids = (q: string) => sectionsMatching(SECTIONS, q).map((s) => s.id);
  assert.deepEqual(ids("language"), ["appearance", "voice"]);
  assert.ok(ids("load unpacked").includes("chrome"));
  chooseLocale("zh-CN");
  assert.ok(ids("语言").includes("appearance"));
  assert.ok(ids("外观").includes("appearance"));
  assert.ok(ids("废纸篓").includes("storage"));
  assert.ok(ids("浏览器扩展").includes("chrome"));
  assert.ok(ids("配对码").includes("chrome"));
  assert.deepEqual(ids("dark mode"), ["appearance"]);
});

test("an existing Settings search updates when the Chinese catalog arrives", async (ctx) => {
  page(ctx);
  const { edition, setEdition } = await import("../src/client/edition.js");
  const previousEdition = edition();
  setEdition("local");
  ctx.after(() => setEdition(previousEdition));
  const { SettingsPage } = await import("../src/client/Settings.js");
  const { TooltipProvider } = await import("../src/client/components/ui/tooltip.js");
  const el = container();
  const prototype = Object.getPrototypeOf(el);
  replace(ctx, prototype, "scrollTo", () => {});
  replace(ctx, prototype, "querySelector", () => null);
  replace(ctx, prototype, "querySelectorAll", () => []);
  replace(ctx, document, "querySelector", () => null);
  replace(ctx, document, "querySelectorAll", () => []);
  replace(ctx, globalThis, "getComputedStyle", () => ({ paddingTop: "0" }));
  replace(ctx, globalThis, "fetch", async () => Response.json({}));
  registerCatalog("zh-CN", {});
  chooseLocale("zh-CN");
  const root = createRoot(el as never);
  try {
    await act(async () => root.render(createElement(TooltipProvider, null, createElement(SettingsPage, {
      identity: { id: "local", name: "Test" }, workspace: null, section: "shortcuts", onSection() {}, onRename() {},
    }))));
    const input = el.all().find((node) => node.getAttribute("aria-label") === "Search settings")!;
    const typeQuery = propsOf(input).onChange as (e: { target: { value: string } }) => void;
    await act(() => typeQuery({ target: { value: "废纸篓" } }));
    const matches = () => el.all("dass-row").map((node) => node.textContent);
    assert.deepEqual(matches(), []);
    await act(() => registerCatalog("zh-CN", zhCN));
    assert.deepEqual(matches(), ["存储"]);
  } finally {
    await act(() => root.unmount());
  }
});

test("importing a language and undoing a reset notify already-mounted labels", async (ctx) => {
  page(ctx);
  const { exportPrefs, importPrefs, resetPrefs } = await import("../src/client/prefs.js");
  replace(ctx, globalThis, "matchMedia", () => ({ matches: false, addEventListener() {} }));
  replace(ctx, document.documentElement.style, Symbol.iterator, function* () {});
  function Title() { return useT()("settings.title", "Settings"); }
  const el = container();
  const root = createRoot(el as never);
  try {
    await act(() => root.render(createElement(Title)));
    await act(() => chooseLocale("zh-CN"));
    const backup = JSON.stringify(exportPrefs());
    assert.equal(el.textContent, "设置");
    const english = JSON.stringify({ app: "friday", version: 1, prefs: { [LOCALE_STORAGE_KEY]: "en" } });
    await act(() => { assert.equal(importPrefs(english), 1); });
    assert.equal(el.textContent, "Settings");
    await act(() => { importPrefs(backup); });
    await act(() => resetPrefs());
    assert.equal(localeChoice(), "system");
    assert.equal(el.textContent, "Settings");
    await act(() => { importPrefs(backup); });
    assert.equal(el.textContent, "设置");
    assert.equal(document.documentElement.lang, "zh-CN");
  } finally {
    await act(() => root.unmount());
  }
});

test("computer removal explains the affected teammates, sessions and actions in the chosen language", async (ctx) => {
  page(ctx);
  const { ComputerRemovalConfirm } = await import("../src/client/ComputersSettings.js");
  const dialog = (names: string[], sessions: number) => renderToStaticMarkup(createElement(ComputerRemovalConfirm, {
    computer: "Studio", teammates: names.map((name) => ({ name })), sessions, onCancel() {}, onRemove() {},
  }));
  assert.match(dialog(["Maya"], 1), /Maya works on Studio/);
  assert.match(dialog(["Maya", "Lin"], 2), /Maya and Lin work on Studio/);
  chooseLocale("zh-CN");
  const busy = dialog(["Maya", "Lin"], 2);
  for (const text of ["Maya和Lin 正在 Studio 上工作", "2 个会话的智能体", "移除并让队友离线", "移至本机并移除", "取消"]) assert.ok(busy.includes(text), text);
  const sessionsOnly = dialog([], 1);
  assert.match(sessionsOnly, /重新添加 Studio 之前，这些会话的智能体将保持离线/);
  assert.doesNotMatch(sessionsOnly, /移至本机并移除/);
  assert.match(sessionsOnly, />移除<\/button>/);
  assert.match(dialog(["Maya"], 0), /Maya 正在 Studio 上工作/);
});

test("health keeps compact English times and localizes Chinese saves, measurements and errors", async (ctx) => {
  page(ctx);
  const { healthRows } = await import("../src/client/health-line.js");
  const now = Date.now();
  const h = {
    at: now, save: { savedAt: now - 4 * 60_000, pending: false }, disk: null,
    data: { bytes: 100, at: now - 2 * 3_600_000, measuring: false },
    errors: { week: 1, last: now - 2 * 86_400_000 }, log: { bytes: 0, most: 0 },
  };
  const text = (id: string) => healthRows(h).find((r) => r.id === id)!.text;
  assert.match(text("save"), /4m ago/);
  assert.match(text("data"), /2h ago/);
  assert.match(text("errors"), /2d ago/);
  chooseLocale("zh-CN");
  assert.match(text("save"), /4分钟前/);
  assert.match(text("data"), /2小时前/);
  assert.match(text("errors"), /2天前/);
  h.save.savedAt = now;
  assert.match(text("save"), /刚刚/);
});
