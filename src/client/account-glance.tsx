import type { ReactNode } from "react";
import { ENGINE_NAMES, type EngineTool } from "../types.js";
import { EngineMark } from "./BrandMarks.js";
import { accountViews, inUseAccount, RailRing, type AccountView } from "./gauge.js";
import type { Identity } from "./storage.js";
import { useToolLimits } from "./toolLimits.js";
import { UmLimits, type UmLevel } from "@/components/affect-pro/usage-meter";

/**
 * A coding tool's accounts, each with who it is, how much of its week and its 5 hours is used, and where it stands (Arun, 2026-11-17:
 * "adding support for multiple coding tool accounts and show their emails like click to reveal", design 1 of the mockups, then
 * "i need a mockup for in the usage page as well"): in the card over a rail ring (AccountGlance) and on the Usage page, where each
 * has its ring and its menu too (UsageAccounts).
 */

const band = (used: number) => (used >= 90 ? "red" : used >= 70 ? "orange" : "green");

/** One window as a bar: its name, the bar in its band, how much is used and when it starts over. */
function Bar({ name, row }: { name: string; row: AccountView["five"] }) {
  if (!row) return null;
  const used = row.used;
  return (
    <div className="acg-bar">
      <span className="acg-bar-name">{name}</span>
      <span className="acg-bar-track" aria-hidden="true">
        {used !== null && <i className={band(used)} style={{ width: `${Math.max(2, used)}%` }} />}
      </span>
      <span className="acg-bar-said">
        <span>{row.text ?? (used === null ? "—" : `${Math.round(used)}% used`)}</span>
        {row.resets && <span className="acg-bar-reset">{row.resets.replace(/^Resets in /, "in ")}</span>}
      </span>
    </div>
  );
}

/**
 * On the Usage page, an account's windows as the tool cards' limit tiles (Arun, 2026-12-18: "Restyle Accounts"): each window's
 * name, its used share in its band, when it starts over, and a thin bar, so an account reads like the cards over it.
 */
function Tiles({ v }: { v: AccountView }) {
  const lvl = (u: number): UmLevel => (u >= 90 ? "hot" : u >= 70 ? "warm" : "ok");
  const rows = [
    ["Week", v.week],
    ["5 hours", v.five],
    ...v.more.map((r) => [r.label.replace(/^(?:\S+ · )?Weekly · (.+)$/, "$1 week"), r] as const),
  ] as const;
  return (
    <UmLimits
      items={rows.flatMap(([label, r]) =>
        r && r.used !== null ? [{ key: label, label, value: r.used, level: lvl(r.used), ...(r.resets ? { when: r.resets.replace(/^Resets in /, "in ") } : {}), text: r.text ?? `${Math.round(r.used)}% used${r.resets ? `. ${r.resets}` : ""}` }] : [],
      )}
    />
  );
}

/** "Resets in 2h 05m" → "2h", for the ring's middle when a used-up 5 hours says when it's back. */

export function AccountRow({ tool, v, inUse, page = false, end, act, below }: { tool: EngineTool; v: AccountView & { /** Something to know that isn't a limit (the same login as another): amber, never out of usage. */ warn?: string }; inUse: boolean; page?: boolean; end?: ReactNode; /** Under its name and email: a press of its own (Use for new sessions), kept out of the bars' way. */ act?: ReactNode; /** Across the row under its bars: its confirm, rename or error, in the row it is about. */ below?: ReactNode }) {
  const five = v.off ? null : v.out ? 100 : (v.five?.used ?? null);
  return (
    <li className={`acg-acct${page ? " page" : ""}`} aria-label={`${v.label} account`}>
      {page && (five !== null || v.week?.used != null ? <RailRing tool={tool} outer={five ?? v.week!.used!} inner={five !== null ? (v.week?.used ?? null) : null} /> : <span className="acg-ring-none" aria-hidden="true" />)}
      <div className="acg-who">
        <div className="acg-top">
          {/* The one new sessions use: a green dot before its name (Arun, 2026-11-17: "instead of the in use tag … a green dot"). */}
          {inUse && <span className="acg-dot" title="New sessions use this account" aria-label="In use" role="img" />}
          <b>{v.label}</b>
          {/* Its plan and where it stands, at the right of its name (Arun, 2026-11-17: "move the tags over to the right side"). */}
          <span className="acg-tags">
            {v.plan && <span className="acg-tag">{v.plan}</span>}
            {v.out && <span className={`acg-tag out${v.off ? " off" : ""}`}>{v.out}</span>}
            {v.warn && <span className="acg-tag warn">{v.warn}</span>}
          </span>
        </div>
        {/* Its email as it is ("get rid of the hidden thing… and its logic for the emails too"). */}
        {v.email && <span className="acg-mail" title={v.email}>{v.email}</span>}
        {act}
      </div>
      <div className="acg-bars">
        {page ? (
          !v.off && <Tiles v={v} />
        ) : (
          <>
            <Bar name="Weekly" row={v.week} />
            <Bar name="5-hour" row={v.five} />
          </>
        )}
        {!v.week && !v.five && !v.out && <span className="acg-none">No reading yet: its limits show after its next turn.</span>}
        {v.off && <span className="acg-none">Its limits show once it's signed in.</span>}
      </div>
      {end}
      {below && <div className="acg-below">{below}</div>}
    </li>
  );
}

/**
 * One account in the card over a rail ring (Arun, 2026-12-20: "BUILD B but proirtize the 5 hour"): its ring as the rail draws it,
 * who it is, and on the right the 5 hours first, how much is used and when it's back, with the week quieter under it. One row each,
 * so three accounts sit in the card without scrolling.
 */
function GlanceRow({ tool, v, inUse }: { tool: EngineTool; v: AccountView; inUse: boolean }) {
  const five = v.off ? null : v.out ? 100 : (v.five?.used ?? null);
  const week = v.off ? null : (v.week?.used ?? null);
  const when = (r: AccountView["five"]) => r?.resets?.replace(/^Resets in /, "") ?? "";
  const pct = (n: number) => `${Math.round(n)}%`;
  return (
    <li className="agl-row" aria-label={`${v.label} account`}>
      {five !== null || week !== null ? <RailRing tool={tool} outer={five ?? week!} inner={five !== null ? week : null} /> : <span className="acg-ring-none" aria-hidden="true" />}
      <span className="agl-who">
        <span className="agl-name">
          {inUse && <span className="acg-dot" title="New sessions use this account" aria-label="In use" role="img" />}
          <b>{v.label}</b>
        </span>
        {v.email && <span className="agl-mail" title={v.email}>{v.email}</span>}
      </span>
      <span className="agl-nums">
        {v.off || (v.out && five === 100 && !v.five) ? (
          <span className={`acg-tag ${v.off ? "" : "out"}`}>{v.out || "Signed out"}</span>
        ) : five !== null ? (
          <>
            <span className={`agl-five ${band(five)}`} title={`5 hours: ${pct(five)} used${v.five?.resets ? `. ${v.five.resets}` : ""}`}>
              <b>{pct(five)}</b>
              {when(v.five) && <span className="agl-when">{when(v.five)}</span>}
            </span>
            {week !== null && <span className="agl-week" title={`Week: ${pct(week)} used${v.week?.resets ? `. ${v.week.resets}` : ""}`}>Week {pct(week)}</span>}
          </>
        ) : week !== null ? (
          <span className="agl-week">Week {pct(week)}</span>
        ) : (
          <span className="agl-week">No reading yet</span>
        )}
      </span>
    </li>
  );
}

/** The card over a rail ring, for a tool with more than one account: a row each, the one in use first and marked. */
export function AccountGlance({ tool, identity }: { tool: EngineTool; identity: Identity }) {
  const read = useToolLimits(identity);
  const views = accountViews(read, tool);
  const kept = read && read !== "none" && (tool === "claude" || tool === "codex") ? read.accounts?.[tool]?.find((a) => a.preferred)?.id : undefined;
  const using = inUseAccount(tool, views.map((v) => v.id), kept);
  // The plan once in the head when every account shares it ("Team" on each row said the same thing three times).
  const plans = [...new Set(views.map((v) => v.plan).filter(Boolean))];
  const shared = plans.length === 1 && views.every((v) => v.plan) ? plans[0] : "";
  return (
    <div className="ag agl">
      <div className="acg-head">
        <EngineMark tool={tool} size={14} />
        <b>{ENGINE_NAMES[tool]}</b>
        <span className="acg-n">
          {views.length} accounts{shared ? ` · ${shared}` : ""}
        </span>
        <span className="agl-col">5 hours</span>
      </div>
      <ul className="agl-list">
        {/* The one in use first (Arun, 2026-11-17: "make sure the inuse one is on top"). */}
        {[...views].sort((x, y) => Number(y.id === using) - Number(x.id === using)).map((v) => (
          <GlanceRow key={v.id} tool={tool} v={shared ? v : { ...v, label: v.plan ? `${v.label} · ${v.plan}` : v.label }} inUse={v.id === using} />
        ))}
      </ul>
    </div>
  );
}
