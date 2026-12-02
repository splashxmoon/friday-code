import { Facts, SettingsGroup, SettingsRow } from "@/components/dass";
import { GitHubConnect } from "./GitHubConnect.js";
import { MachineBadge } from "./MachineBadge.js";
import { AutoUpdateRow } from "./tool-updates.js";
import { pickedMachine, useMachine } from "./local.js";
import { KeepAwakeRow } from "./KeepAwake.js";
import { ComputerUseRow } from "./ComputerUse.js";
import { ComputersSettings } from "./ComputersSettings.js";
import { isLocal } from "./edition.js";
import type { Identity } from "./storage.js";
import { useT } from "./i18n/index.js";

// ── This computer › Computer, and Coding tools ──────────────────────────
// One page until Arun asked for two (2026-11-04): the computer (where agents run, keeping it awake, your other computers, its
// GitHub login), and the coding tools on it (each one's sign-in, accounts and install, Other ACP agent).

/**
 * The coding tools on the computer Friday's agents run on: the same list the new-session page shows, here so somebody can sign
 * in to Codex or change account without starting a session to find it.
 */
export function CodingToolsSection({ identity }: { identity: Identity }) {
  const t = useT();
  const { state: machine, refresh } = useMachine(identity);
  return (
    <section className="flex flex-col gap-5">
      {(machine.mode === "local" || machine.mode === "linked") && (
        <div className="set-card">
          <AutoUpdateRow identity={identity} />
        </div>
      )}
      {/* Its own cards (design A, Arun 2026-12-02), so no card around them; the card stays while there's no computer to list. */}
      <div className={machine.mode === "local" || machine.mode === "linked" ? "set-computer cdt-page" : "set-card set-computer"}>
        <MachineBadge identity={identity} machine={machine} refresh={refresh} inline part="tools" />
      </div>
      <Facts className="px-0.5" items={[{ term: t("settings.codingTools.whatRuns", "What runs here"), detail: t("settings.codingTools.whatRuns.detail", "Your own coding tools, under your own logins. Friday never sees their keys or meters them.") }]} />
    </section>
  );
}

/**
 * The computer Friday's coding agents run on: this one (whether it is connected, keeping it awake), your other computers, and
 * GitHub, as titled groups of rows like every other Settings page (Arun, 2026-11-04: "design this better": a lone status strip,
 * three cards in three styles and a fact line on its own).
 */
export function ComputerSection({ identity, part = "this" }: { identity: Identity; /** Which tab (Arun, 2026-11-08: categories a user finds things by): this computer, your others, GitHub, or what agents may do here. */ part?: "this" | "others" | "github" | "permissions" }) {
  const t = useT();
  const { state: machine, refresh } = useMachine(identity);
  if (part === "others") return <section className="flex flex-col gap-5">{isLocal() && <ComputersSettings />}</section>;
  if (part === "github")
    return (
      <section className="flex flex-col gap-5">
        {machine.mode === "local" || machine.mode === "linked" ? (
          <SettingsGroup title={t("settings.github.group", "GitHub")} className="set-gh">
            <GitHubConnect identity={identity} compact row />
          </SettingsGroup>
        ) : (
          <Facts className="px-0.5" items={[{ term: t("settings.github.group", "GitHub"), detail: t("settings.github.connectFirst", "Connect this computer first: GitHub signs in through the computer your agents run on.") }]} />
        )}
        <Facts className="px-0.5" items={[{ term: t("settings.github.whatFor", "What it's for"), detail: t("settings.github.whatFor.detail", "Cloning your repos, pushing branches, and opening and reading pull requests, in Code Review and from sessions.") }]} />
      </section>
    );
  if (part === "permissions")
    return (
      <section className="flex flex-col gap-5">
        {machine.mode === "local" ? (
          // What always holds is a row of the group, not a loose line under it (Arun, 2026-11-16: "design better tooo").
          <SettingsGroup title={t("settings.permissions.group", "On this computer")}>
            <ComputerUseRow identity={identity} flush />
            <SettingsRow label={t("settings.permissions.whereWork", "Where agents work")} hint={t("settings.permissions.whereWork.hint", "Only in the folders you give them")} />
          </SettingsGroup>
        ) : (
          <>
            <Facts className="px-0.5" items={[{ term: t("settings.permissions.group", "On this computer"), detail: t("settings.permissions.remoteDetail", "Open Friday on the computer agents run on to choose what they may do there.") }]} />
            <Facts className="px-0.5" items={[{ term: t("settings.permissions.always", "Always"), detail: t("settings.permissions.always.detail", "Agents work in the folders you give them. What each session may do without asking is chosen in the box you start it from.") }]} />
          </>
        )}
      </section>
    );
  return (
    <section className="flex flex-col gap-5">
      {/* Its name, system and how it stays connected, its state or the one thing to do; then keeping it awake (desktop app only). */}
      <SettingsGroup title={t("settings.computer.group", "This computer")}>
        <MachineBadge identity={identity} machine={machine} refresh={refresh} inline part="computer" />
        <KeepAwakeRow row />
        {/* Computer use is under Agents › Permissions now: what agents may do, not what the computer is. */}
      </SettingsGroup>
      {/* Where new sessions start: this computer, or a machine of yours that stays on, so agents keep running when this one shuts. */}
      {/* Your phone is Settings › Phone now, a section of its own (2026-11-24). */}
      {/* Your other computers are their own tab (Computers › Other computers), and GitHub is under Connections. */}
      {!isLocal() && <Facts className="px-0.5" items={[{ term: "Friday's agent", detail: t("settings.computer.hostedDetail", "Works in folders this computer lends it, with the files, terminal and preview shown in the session.") }]} />}
    </section>
  );
}
