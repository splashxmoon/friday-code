import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ENGINE_NAMES, ENGINE_TOOLS, TOOL_INFO, type EngineTool } from "../../types.js";
import { EmptyState } from "@/components/affect";
import { AccountCostForm } from "./plan-price.js";
import { ACCOUNT_TOOLS, AddAccount, SignInLine, standingOf, useAccountActions } from "../Accounts.js";
import { EngineMark } from "../BrandMarks.js";
import { Icon } from "../icons.js";
import { forecastOf, idOf, listPrice, readCosts, readHistory, saveCost, shortName, windowsOf, type Costs, type Win } from "../limitHistory.js";
import { hereApi, type LocalTool } from "../local.js";
import { openOutside } from "../openOutside.js";
import type { Identity } from "../storage.js";
import type { Read } from "../toolLimits.js";
import { MenuButton, Skeleton, type MenuItem } from "../ui.js";
import { Bar, Tag } from "./bits.js";
import { accountWins, creditWords, level, linesOf, planOf, planWords, resetAt, resetWords, roomiest, type LimitLine } from "./limit-rows.js";

/**
 * Every coding tool's limits, a tile per tool and account: its five hours and its week with what is left and when it starts over; a
 * tool that counts something else says so in the same place. What can be done to an account is in its tile's menu; asked there
 * (removing, renaming, a sign-in under way), it is answered at the tile's foot.
 */

/** What a window says when it is pointed at: its figures in full, and where the pace since the last readings ends. */
function windowTitle(w: Win, now: number): string {
  const f = forecastOf(w, readHistory()[idOf(w)] ?? [], now);
  const at = (ms: number) => new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  const pace = !f || w.used >= 100 || f.perHour === 0 ? "" : f.fullAt ? ` At this pace it runs out ${at(f.fullAt)}, before it resets.` : f.atReset !== null ? ` At this pace, ${100 - f.atReset}% left when it resets.` : "";
  return `${shortName(w)}: ${Math.round(w.used)}% used${w.resetsAt ? `, resets ${at(w.resetsAt * 1000)}` : ""}.${pace}`;
}

/** The five hours as a ring: what is left in the middle, in the one accent with room, amber and red only as it runs out. */
function Ring({ used, label }: { used: number; label: string }) {
  const left = Math.max(0, Math.round(100 - used));
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <svg className="mdp-ring" data-tone={level(used)} width="56" height="56" viewBox="0 0 56 56" role="img" aria-label={label}>
      <circle cx="28" cy="28" r={r} className="mdp-ring-track" />
      <circle cx="28" cy="28" r={r} className="mdp-ring-fill" strokeDasharray={`${(c * left) / 100} ${c}`} transform="rotate(-90 28 28)" />
      <text x="28" y="32" textAnchor="middle">{left}%</text>
    </svg>
  );
}

/** What is left of one account's own windows: its five hours as a ring, its week (or month, or allowance) as a bar under it. */
function Body({ line, now, out, back }: { line: LimitLine; now: number; out?: boolean; back?: number | null }) {
  // Out of usage with its windows still read as they were: the one that ran out is the five hours, unless the week is full too.
  const spent = (w: Win): Win => (out && !(line.week && line.week.used >= 100) ? { ...w, used: 100 } : w);
  const five = line.five ? spent(line.five) : null;
  const week = line.week;
  const fiveWhen = out && back ? resetWords(back / 1000, now) : five?.resetsAt ? resetWords(five.resetsAt, now) : "";
  const fiveLeft = five ? Math.max(0, Math.round(100 - five.used)) : 0;
  const weekLeft = week ? Math.max(0, Math.round(100 - week.used)) : 0;
  const weekWords = line.weekOf === "of the month" ? "left this month" : line.weekOf ? `${line.weekOf} left` : "left this week";
  return (
    <>
      {five && (
        <div className="mdp-tl-five" title={windowTitle(five, now)}>
          <Ring used={five.used} label={`${fiveLeft}% left of ${line.of ? `${line.of}, 5 hours` : "5 hours"}`} />
          <span>
            {/* What it counts when that is its own (Antigravity's Gemini models), then that it is five hours. */}
            <b>{line.of || "5 hours"}</b>
            <small>
              {line.of ? `5 hours${fiveWhen ? " · " : ""}` : ""}
              {fiveWhen && `${fiveLeft === 0 ? "back" : "resets"} ${/^\d/.test(fiveWhen) ? "in " : ""}${fiveWhen}`}
            </small>
          </span>
        </div>
      )}
      {week && (
        <div className="mdp-tl-week" title={windowTitle(week, now)}>
          <span className="mdp-tl-wt">
            <span>
              <b>{weekLeft}%</b> {weekWords}
            </span>
            {week.resetsAt ? <small>{resetAt(week.resetsAt, now)}</small> : null}
          </span>
          <Bar n={week.used} tone={level(week.used)} />
        </div>
      )}
    </>
  );
}

interface TileProps {
  tool: EngineTool;
  label: string;
  plan: string | null;
  email?: string | null | undefined;
  tags?: ReactNode;
  lines: LimitLine[];
  /** Said instead of figures: signed out, nothing read yet. */
  say?: ReactNode;
  now: number;
  out?: boolean;
  back?: number | null;
  menu: () => MenuItem[];
  below?: ReactNode;
}

/**
 * One account as a tile (Arun, 2026-12-22, drawing C: "i like this also give the time of the weekly reset too"): the tool and the
 * account, its five hours as a ring and its week as a bar with the day and time it starts over, and what it counts apart (a model's
 * own week) in a line each. What is asked about it (removing, renaming, a price) is answered at its foot.
 */
function AccountTile({ tool, label, plan, email, tags, lines, say, now, out, back, menu, below }: TileProps) {
  const name = ENGINE_NAMES[tool];
  const main = lines.find((l) => !l.of) ?? null;
  const apart = say ? [] : lines.filter((l) => l.of);
  // Everything it has is counted apart (Antigravity): the first of those is the tile's own.
  const own = main ?? (say ? null : (apart[0] ?? null));
  const rest = main ? apart : apart.slice(1);
  return (
    <div role="listitem" className="mdp-tl" aria-label={`${name}, ${label}`}>
      <div className="mdp-tl-head">
        <EngineMark tool={tool} size={18} />
        <b>{name}</b>
        <MenuButton className="icon-btn tiny" label={`${name}, ${label}: more`} icon="more" end width={260} items={menu} />
      </div>
      <div className="mdp-tl-acct" title={[label, plan, email].filter(Boolean).join(" · ")}>
        <span className="mdp-lim-name">{label}</span>
        {plan && <span className="mdp-tl-plan">· {plan}</span>}
        {tags}
      </div>
      {say || !own ? <div className="mdp-tl-say">{say ?? "No reading yet"}</div> : <Body line={own} now={now} {...(out && own === main ? { out, back: back ?? null } : {})} />}
      {rest.map((l) => {
        const w = l.week ?? l.five;
        if (!w) return null;
        return (
          <p key={l.of} role="group" className="mdp-tl-apart" aria-label={`${name}, ${label}: ${l.of}`} title={windowTitle(w, now)}>
            {l.of} <b>{Math.max(0, Math.round(100 - w.used))}%</b>
            {w.resetsAt ? <small> · {resetAt(w.resetsAt, now)}</small> : null}
          </p>
        );
      })}
      {below && <div className="mdp-tl-below">{below}</div>}
    </div>
  );
}

/** "$100 a month" in the menu, whose figure it is on hover. */
function priceItem(tool: EngineTool, plan: string | null, cost: number | undefined, edit: () => void): MenuItem {
  const list = listPrice(tool, plan);
  const usd = cost ?? list?.usd;
  return { label: "Plan price", icon: "card", sub: usd === undefined ? "Not known" : `$${usd % 1 ? usd.toFixed(2) : usd} a month${cost === undefined ? ", list price" : ""}`, onSelect: edit };
}

/** Claude Code's or Codex's accounts: switching, signing in, renaming and removing (Accounts.tsx useAccountActions). */
function ToolAccounts({ identity, tool, read, now, roomy, costs, onCost, onChanged, adder }: { identity: Identity; tool: LocalTool; read: Read; now: number; roomy: string | null; costs: Costs; onCost: (key: keyof Costs, usd: number | null) => void; onChanged: () => void; adder: (add: () => void) => void }) {
  const a = useAccountActions(identity, tool, onChanged);
  const t = tool.tool;
  const [pricing, setPricing] = useState("");
  adder(() => a.setAdding(true));
  const limits = read && read !== "none" ? read : null;
  const views = limits?.accounts?.[t as "claude" | "codex"] ?? [];
  // The one new sessions use on top (Arun, 2026-11-17: "make sure the inuse one is on top").
  const rows = [...a.rows].sort((x, y) => Number(a.many && y.id === a.pick.id) - Number(a.many && x.id === a.pick.id));
  return (
    <>
      {rows.map((row) => {
        const label = row.id === "default" && !a.many ? "Main" : row.label;
        const v = views.find((x) => x.id === row.id);
        const s = a.signing.get(row.id);
        const st = standingOf(row, s, a.name, now);
        // Not signed in, or a sign-in under way or failed: no limits from before, which were another sign-in's or none.
        const ready = st.kind === "ok" || st.kind === "out" || st.kind === "same";
        const wins = !ready ? [] : v ? accountWins(t, v, now) : row.id === "default" ? windowsOf(limits, now).filter((w) => w.tool === t) : [];
        const lines = linesOf(wins);
        const plan = !ready ? null : v?.plan ? planWords(t, v.plan) : row.id === "default" ? planOf(t, limits) : null;
        const outUntil = v?.outUntil ?? row.outUntil ?? null;
        const out = ready && (!!v?.out || !!row.out) && !(outUntil && outUntil <= now);
        const key: keyof Costs = row.id === "default" ? t : `${t}:${row.id}`;
        const claudeSaid = t === "claude" && row.id === "default" ? (limits?.claudeWindows ?? []).filter((w) => w.kind !== "overage") : [];
        const say = s ? (
          <SignInLine s={s} name={a.name} onCancel={() => a.cancelSignIn(row.id)} onRetry={() => void a.signIn(row.id)} />
        ) : !ready ? (
          <>
            <span>{st.badge}</span>
            <button type="button" className="btn small" disabled={a.busy === row.id} onClick={() => void a.signIn(row.id)}>
              {row.email ? "Sign in again" : "Sign in"}
            </button>
          </>
        ) : lines.length ? undefined : out ? (
          <span className="mdp-red">Out of usage{outUntil ? ` · back ${/^\d/.test(resetWords(outUntil / 1000, now)) ? "in " : ""}${resetWords(outUntil / 1000, now)}` : ""}</span>
        ) : read === null ? (
          <Skeleton w={120} />
        ) : claudeSaid.length ? (
          claudeSaid.some((w) => w.status === "rejected") ? (
            <span className="mdp-red">Out of usage for now</span>
          ) : (
            "Under its limit, no figure given"
          )
        ) : t === "claude" && limits?.claudeWhy && !/didn't answer in time/.test(limits.claudeWhy) ? (
          limits.claudeWhy
        ) : (
          v?.why ?? "Shows after its next turn"
        );
        const confirming = a.confirm === row.id;
        const renaming = a.renaming?.id === row.id;
        const err = a.err && a.errOn === row.id ? a.err : "";
        const below =
          confirming || renaming || err || pricing === row.id ? (
            <>
              {confirming && (
                <p className="acct-confirm">
                  <span className="acct-confirm-text">{row.id === "default" ? `Signs ${a.name} out on this computer, for everything that uses it, not just Friday.` : `Signs ${row.label} out and takes it off this computer. Its conversations stay.`}</span>
                  <span className="acct-confirm-acts">
                    <button type="button" className="btn ghost small" onClick={() => a.setConfirm("")}>
                      Keep
                    </button>
                    <button type="button" className="btn destructive small" disabled={a.busy === row.id} onClick={() => void (row.id === "default" ? a.signOut(row.id) : a.remove(row.id))}>
                      {row.id === "default" ? "Sign out" : "Remove"}
                    </button>
                  </span>
                </p>
              )}
              {renaming && (
                <form className="mdp-inline" onSubmit={(e) => (e.preventDefault(), a.rename(row.id, a.renaming!.label))}>
                  <input className="mdp-input" autoFocus value={a.renaming!.label} maxLength={40} aria-label={`New name for ${row.label}`} onChange={(e) => a.setRenaming({ id: row.id, label: e.target.value })} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), a.setRenaming(null))} />
                  <button type="button" className="btn ghost small" onClick={() => a.setRenaming(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn primary small">
                    Rename
                  </button>
                </form>
              )}
              {pricing === row.id && <AccountCostForm name={`${a.name}${a.many ? `, ${label}` : ""}`} cost={costs[key]} list={listPrice(t, v?.plan ?? (row.id === "default" ? planOf(t, limits) : null))} onDone={(usd) => (usd !== undefined && onCost(key, usd), setPricing(""))} />}
              {err && (
                <p role="alert" className="mdp-err">
                  {err}
                </p>
              )}
            </>
          ) : undefined;
        return (
          <AccountTile
            key={row.id}
            tool={t}
            label={label}
            plan={plan}
            email={v?.email ?? row.email ?? (row.id === "default" ? (tool.email ?? limits?.emails?.[t]) : undefined)}
            tags={
              <>
                {a.many && row.id === a.pick.id && <Tag tone="blue" title="New sessions start on this account">In use</Tag>}
                {roomy === `${t}:${row.id}` && <Tag tone="grey" title="The most left of its fullest limit">Most room</Tag>}
                {st.kind === "same" && <Tag tone="amber" title={st.note}>{st.badge}</Tag>}
              </>
            }
            lines={lines}
            say={say}
            now={now}
            {...(out ? { out, back: outUntil } : {})}
            menu={() => [...a.menu(row)().filter(Boolean).slice(0, -1), ready && priceItem(t, v?.plan ?? plan, costs[key], () => setPricing(row.id)), a.menu(row)().at(-1)] as MenuItem[]}
            below={below}
          />
        );
      })}
      {a.adding && (
        <div role="listitem" className="mdp-tl mdp-tl-wide" aria-label={`Add a ${a.name} account`}>
          <AddAccount identity={identity} tool={t} taken={a.rows.map((r) => r.label)} onCancel={() => a.setAdding(false)} onAdded={a.onAdded} />
        </div>
      )}
      {a.err && !a.rows.some((r) => r.id === a.errOn) && (
        <div role="listitem" className="mdp-tl mdp-tl-wide">
          <p role="alert" className="mdp-err">
            {a.err}
          </p>
        </div>
      )}
    </>
  );
}

export function LimitsTable({ identity, read, now, onTools }: { identity: Identity; read: Read; now: number; /** To the coding tools' own page, where one is set up. */ onTools: () => void }) {
  const limits = read && read !== "none" ? read : null;
  const [tools, setTools] = useState<LocalTool[] | null>(null);
  const look = useCallback(() => void hereApi<{ tools: LocalTool[] }>(identity, "/api/runner/tools").then((r) => setTools(r.tools ?? []), () => setTools((t) => t ?? [])), [identity]);
  useEffect(look, [look]);
  const [costs, setCosts] = useState(readCosts);
  const onCost = (key: keyof Costs, usd: number | null) => setCosts(saveCost(key, usd));
  const [pricing, setPricing] = useState<EngineTool | "">("");
  const adders = useRef<Partial<Record<EngineTool, () => void>>>({});
  const wins = useMemo(() => windowsOf(limits, now), [limits, now]);

  const mine = (tools ?? []).filter((t) => ACCOUNT_TOOLS.includes(t.tool) && !!t.path);
  const others = ENGINE_TOOLS.filter((t) => !mine.some((m) => m.tool === t) && (wins.some((w) => w.tool === t) || planOf(t, limits)));
  const roomy = roomiest([
    ...mine.flatMap((m) => {
      const accts = limits?.accounts?.[m.tool as "claude" | "codex"];
      return accts?.length ? accts.map((a) => ({ key: `${m.tool}:${a.id}`, wins: accountWins(m.tool, a, now), out: !!a.out && !(a.outUntil && a.outUntil <= now) })) : [{ key: `${m.tool}:default`, wins: wins.filter((w) => w.tool === m.tool), out: false }];
    }),
    ...others.map((t) => ({ key: `${t}:default`, wins: wins.filter((w) => w.tool === t), out: false })),
  ]);

  if (read === "none")
    return <EmptyState icon={<Icon name="plug" size={18} />} title="No computer connected" text="The limits of the coding tools on it show here." />;
  const waiting = tools === null || (read === null && !mine.length);
  if (!waiting && !mine.length && !others.length)
    return (
      <EmptyState
        icon={<Icon name="code" size={18} />}
        title="No coding tools with limits yet"
        action={
          <button type="button" className="btn small" onClick={onTools}>
            Set up a coding tool
          </button>
        }
      />
    );
  const add = (t: EngineTool) => adders.current[t]?.();
  return (
    <div className="mdp-tls" role="list" aria-label="Limits by tool and account" aria-busy={waiting || undefined}>
      {waiting ? (
        [0, 1, 2, 3].map((i) => (
          <div key={i} className="mdp-tl" aria-hidden>
            <span className="mdp-tl-head">
              <Skeleton w={18} h={18} r={5} />
              <Skeleton w={90} />
            </span>
            <Skeleton w={110} />
            <span className="mdp-tl-five">
              <Skeleton w={56} h={56} r={28} />
              <Skeleton w={90} />
            </span>
            <Skeleton w="80%" />
          </div>
        ))
      ) : (
        <>
          {mine.map((t) => (
            <ToolAccounts key={t.tool} identity={identity} tool={t} read={read} now={now} roomy={roomy} costs={costs} onCost={onCost} onChanged={look} adder={(f) => (adders.current[t.tool] = f)} />
          ))}
          {others.map((t) => {
            const plan = planOf(t, limits);
            const url = TOOL_INFO[t].usage;
            const allowance = limits?.tools?.[t];
            return (
              <AccountTile
                key={t}
                tool={t}
                label="Main"
                plan={plan}
                email={limits?.emails?.[t]}
                tags={roomy === `${t}:default` ? <Tag tone="grey" title="The most left of its fullest limit">Most room</Tag> : undefined}
                lines={linesOf(wins.filter((w) => w.tool === t))}
                {...(wins.some((w) => w.tool === t) ? {} : { say: allowance?.balanceUsd !== undefined ? creditWords(allowance.balanceUsd) : (allowance?.why ?? "No limits reported on this plan") })}
                now={now}
                menu={() => [{ heading: limits?.emails?.[t] ? `${ENGINE_NAMES[t]} · ${limits.emails[t]}` : ENGINE_NAMES[t] }, priceItem(t, plan, costs[t], () => setPricing(t)), !!url && { label: `Usage on ${new URL(url).hostname.replace(/^www\./, "")}`, icon: "external", onSelect: () => openOutside(url) }]}
                below={pricing === t ? <AccountCostForm name={ENGINE_NAMES[t]} cost={costs[t]} list={listPrice(t, plan)} onDone={(usd) => (usd !== undefined && onCost(t, usd), setPricing(""))} /> : undefined}
              />
            );
          })}
          {mine.length === 1 ? (
            <button type="button" className="mdp-tl mdp-tl-add" onClick={() => add(mine[0]!.tool)}>
              <Icon name="plus" size={15} /> Add an account
            </button>
          ) : mine.length > 1 ? (
            <MenuButton className="mdp-tl mdp-tl-add" label="Add an account" width={220} items={() => mine.map((t) => ({ label: ENGINE_NAMES[t.tool], mark: <EngineMark tool={t.tool} size={15} />, onSelect: () => add(t.tool) }))}>
              <Icon name="plus" size={15} /> Add an account
            </MenuButton>
          ) : null}
        </>
      )}
    </div>
  );
}
