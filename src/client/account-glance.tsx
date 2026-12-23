import { ENGINE_NAMES, type EngineTool } from "../types.js";
import { EngineMark } from "./BrandMarks.js";
import { accountViews, inUseAccount, RailRing, type AccountView } from "./gauge.js";
import type { Identity } from "./storage.js";
import { useToolLimits } from "./toolLimits.js";

/**
 * A coding tool's accounts, each with who it is, how much of its week and its 5 hours is used, and where it stands (Arun, 2026-11-17:
 * "adding support for multiple coding tool accounts and show their emails like click to reveal", design 1 of the mockups, then
 * "i need a mockup for in the usage page as well"): in the card over a rail ring. The Models page's Limits table has them all, with
 * their menus (models/limits-table.tsx).
 */

const band = (used: number) => (used >= 90 ? "red" : used >= 70 ? "orange" : "green");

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
