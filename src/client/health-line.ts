import type { Health } from "../diagnostics.js";
import { bytes } from "./SettingsStorage.js";
import { agoWords } from "./ui.js";
import { currentLocale, formatNumber, formatRelativeTime, t, tPlural } from "./i18n/index.js";

/**
 * Settings › Updates › Health in words (spec 13 Wave 4; Arun, 2026-11-24: "Go all out and fix these problems"): one row for each of
 * what the server reads (diagnostics.ts health), what it says now, and when it's off, how bad and the plain fix, a place to go or a
 * thing to press. Here rather than in the page, so a test reads every case without drawing it.
 */
export interface HealthRow {
  id: "save" | "disk" | "data" | "log" | "errors";
  label: string;
  /** What it says now. Empty while it is being measured (the page draws a placeholder). */
  text: string;
  /** Off: how bad (red when work could be lost, amber when it wants a look), and the badge's word. */
  off?: { tone: "danger" | "needs"; word: string };
  /** What to do about it: Settings › Storage, or a report with diagnostics. */
  fix?: { label: string; to: "storage" | "feedback" };
}

/** Under this much free, the disk is nearly full: Friday's saves, copies of repos and coding tools all need room. */
export const DISK_LOW = 5 * 1024 ** 3;
/** Over this, Friday's folder is worth a look in Storage (copies of repos left behind are most of a big one). */
export const DATA_BIG = 20 * 1024 ** 3;

const storage = (label = t("settings.health.openStorage", "Open Storage")) => ({ label, to: "storage" as const });
/** As Storage says a size, without a trailing ".0" ("15 MB", not "15.0 MB"). */
const size = (n: number) => bytes(n).replace(/\.0 /, " ");

function lastSeen(at: number): string {
  if (currentLocale() === "en") return agoWords(at);
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (minutes === 0) return t("settings.storage.justNow", "just now");
  if (minutes < 60) return formatRelativeTime(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? formatRelativeTime(-hours, "hour") : formatRelativeTime(-Math.floor(hours / 24), "day");
}

export function healthRows(h: Health): HealthRow[] {
  const rows: HealthRow[] = [];

  const f = h.save.failing;
  if (f) {
    const full = /disk is full|quota|space/i.test(f.reason);
    rows.push({
      id: "save",
      label: t("settings.health.row.saving", "Saving"),
      text: t("settings.health.saving.failing", "Can't save: {reason}. Friday keeps trying, and holds your changes until it can.", { reason: f.reason }),
      off: { tone: "danger", word: t("settings.health.saving.notSaving", "Not saving") },
      fix: full ? storage(t("settings.health.saving.freeSpace", "Free up space")) : { label: t("settings.help.sendFeedback", "Send feedback"), to: "feedback" },
    });
  } else
    rows.push({
      id: "save",
      label: t("settings.health.row.saving", "Saving"),
      text:
        h.save.savedAt === null
          ? h.save.pending
            ? t("settings.health.saving.first", "Saving your first changes.")
            : t("settings.health.saving.nothing", "Nothing to save yet.")
          : h.save.pending
            ? t("settings.health.saving.pending", "Last saved {when}. The newest change is saved in a moment.", { when: lastSeen(h.save.savedAt) })
            : t("settings.health.saving.ok", "Everything is saved. Last saved {when}.", { when: lastSeen(h.save.savedAt) }),
    });

  if (!h.disk) rows.push({ id: "disk", label: t("settings.health.row.disk", "Disk space"), text: t("settings.health.disk.unreadable", "Couldn't be read on this computer.") });
  else if (h.disk.free < DISK_LOW)
    rows.push({
      id: "disk",
      label: t("settings.health.row.disk", "Disk space"),
      text: t("settings.health.disk.low", "Disk nearly full: {free} free of {total}. Storage frees space.", { free: size(h.disk.free), total: size(h.disk.total) }),
      off: { tone: "needs", word: t("settings.health.disk.nearlyFull", "Nearly full") },
      fix: storage(),
    });
  else rows.push({ id: "disk", label: t("settings.health.row.disk", "Disk space"), text: t("settings.health.disk.ok", "{free} free of {total}.", { free: size(h.disk.free), total: size(h.disk.total) }) });

  const d = h.data;
  if (d.bytes === null)
    rows.push({
      id: "data",
      label: t("settings.health.row.data", "Data folder"),
      text: d.measuring ? "" : t("settings.health.data.notMeasured", "Not measured yet. Storage measures it."),
      ...(d.measuring ? {} : { fix: storage() }),
    });
  else if (d.bytes > DATA_BIG)
    rows.push({
      id: "data",
      label: t("settings.health.row.data", "Data folder"),
      text: t("settings.health.data.big", "{size} in Friday's folder. Storage frees space.", { size: size(d.bytes) }),
      off: { tone: "needs", word: t("settings.health.data.large", "Large") },
      fix: storage(),
    });
  else
    rows.push({
      id: "data",
      label: t("settings.health.row.data", "Data folder"),
      text: d.at
        ? t("settings.health.data.okAt", "{size}, measured {when}.", { size: size(d.bytes), when: lastSeen(d.at) })
        : t("settings.health.data.ok", "{size}.", { size: size(d.bytes) }),
    });

  rows.push({
    id: "log",
    label: t("settings.health.row.log", "Log size"),
    text: h.log.bytes
      ? t("settings.health.log.ok", "{size}, kept under {most}.", { size: size(h.log.bytes), most: size(h.log.most) })
      : t("settings.health.log.empty", "Nothing logged yet."),
  });

  const n = h.errors.week;
  rows.push(
    n
      ? {
          id: "errors",
          label: t("settings.health.row.errors", "Errors"),
          text: t("settings.health.errors.some", "{count} this week, the last {when}. Copy diagnostics below and send it with a report.", {
            count: formatNumber(n),
            when: lastSeen(h.errors.last ?? h.at),
          }),
          off: { tone: "needs", word: tPlural("settings.health.errors.badge", n, { one: "{count} error", other: "{count} errors" }) },
          fix: { label: t("settings.help.sendFeedback", "Send feedback"), to: "feedback" },
        }
      : { id: "errors", label: t("settings.health.row.errors", "Errors"), text: t("settings.health.errors.none", "None this week.") },
  );
  return rows;
}
