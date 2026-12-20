// Between agents in the chat (Arun, 2026-12-19: "instead of these things in the details side panel we can just have the ... already
// existing agent to agent card communication but more detailed", then "add info about the machines ... im talking about the folded
// line"): one card under the split's live card, folded to a line in the talk card's shape: "Between agents", each linked thread with
// the computer it runs on, "1 broken" in red when an agreement is. Opened: the agreements with their terms, the files each thread
// holds, and the latest of what they said and did to each other, each with its thread's computer and time, then Open per thread.
// Read only. The server's side is group-run.ts betweenOf, read through the group's view.
import { useState } from "react";
import { Card } from "@/components/affect/card";
import type { Agreement } from "../agreements.js";
import type { BetweenView, GroupView } from "../group-run.js";
import type { SessionEvent } from "../types.js";
import { useComputers } from "./Computers.js";
import { useGroup } from "./group-strip.js";
import { Icon } from "./icons.js";
import { useNow } from "./presence.js";
import { openSession } from "./projects-api.js";
import "./between-agents.css";

/** Latest's lines shown before Show all. */
const LATEST_SHOWN = 4;
/** Threads named in the folded line before "+N". */
const LINE_THREADS = 3;

/** A short time since: 40s, 3m, 2h, 4d. */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** The card's order: what needs fixing first, then what is changing, what waits on an answer, what stands; newest first in each. */
const RANK: Record<Agreement["status"], number> = { broken: 0, changing: 1, proposed: 2, agreed: 3 };
export const panelOrder = (list: readonly Agreement[]) => [...list].sort((x, y) => RANK[x.status] - RANK[y.status] || y.seq - x.seq);

/** A thread's computer as its chip says it: its name there, "linked" for another of yours; null when the runner never said. */
export interface Place {
  name: string;
  linked: boolean;
  online: boolean;
}

/**
 * Each thread's computer: its name (EngineInfo.machine), and whether it is another of yours (online while it is linked now). This
 * computer is always online. A linked one with no name of its own takes the label it paired with.
 */
export function placesOf(where: BetweenView["where"], linkedNow: readonly { id: string; label: string }[] | null): Record<string, Place> {
  const out: Record<string, Place> = {};
  for (const [sid, w] of Object.entries(where ?? {})) {
    const link = w.computer ? linkedNow?.find((c) => c.id === w.computer) : undefined;
    const name = w.machine || link?.label || (w.computer ? "Another computer" : "");
    if (!name) continue;
    out[sid] = { name, linked: !!w.computer, online: !w.computer || !!link };
  }
  return out;
}

/** Whether the threads run on more than one computer: the chips say which only then needs no saying; one is still shown. */
const computersIn = (places: Record<string, Place>) => new Set(Object.values(places).map((p) => p.name)).size;

function Chip({ place }: { place: Place | undefined }) {
  if (!place) return null;
  const words = place.linked ? `${place.name} · linked` : place.name;
  return (
    <span className="ba-pc" title={place.linked ? (place.online ? `${place.name}, another of your computers` : `${place.name} isn't connected now`) : `${place.name}, this computer`}>
      <i className={place.online ? "is-on" : undefined} aria-hidden="true" />
      {words}
    </span>
  );
}

/** The linked threads the line names: the group's started ones, in its order. */
const threadsOf = (view: GroupView) => view.tasks.flatMap((t) => (t.sid ? [{ sid: t.sid, title: view.between?.names[t.sid] ?? t.title, invite: t.invite }] : []));

/** The card itself, given the group's view and, when any thread runs on another computer, the ones linked now. */
export function BetweenCard({ view, linkedNow }: { view: GroupView; linkedNow: readonly { id: string; label: string }[] | null }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const now = useNow(open ? 10_000 : 60_000);
  const b = view.between;
  if (!b) return null;
  const places = placesOf(b.where, linkedNow);
  const threads = threadsOf(view);
  const shown = threads.slice(0, LINE_THREADS);
  const broken = b.agreements.filter((a) => a.status === "broken").length;
  const many = computersIn(places);
  const latest = all ? b.latest : b.latest.slice(0, LATEST_SHOWN);
  const label = `${Object.values(places).some((p) => p.linked) ? "Between machines" : "Between agents"}: ${threads.map((t) => (places[t.sid] ? `${t.title} on ${places[t.sid]!.name}` : t.title)).join(", ")}${broken ? `, ${broken} broken` : ""}`;
  const nameOf = (sid: string) => b.names[sid] ?? sid;
  return (
    <Card as="section" className="ba-card" data-open={open ? "true" : undefined} aria-label="Between agents">
      <button type="button" className="ba-head" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}>
        <span className="ba-kind">{Object.values(places).some((p) => p.linked) ? "Between machines" : "Between agents"}</span>
        <span className="ba-threads">
          {shown.map((t, i) => (
            <span key={t.sid} className="ba-side">
              {i > 0 && (
                <span className="ba-arrow" aria-hidden="true">
                  ↔
                </span>
              )}
              <span className="ba-name">{t.title}</span>
              <Chip place={places[t.sid]} />
            </span>
          ))}
          {threads.length > shown.length && <span className="ba-more-n">+{threads.length - shown.length}</span>}
        </span>
        {broken > 0 && (
          <span className="ba-broken">
            <i aria-hidden="true" />
            {broken} broken
          </span>
        )}
        {open && many > 1 && <span className="ba-meta">{many} computers</span>}
        <span className={`ba-chev${open ? " is-open" : ""}`} aria-hidden="true">
          <Icon name="chevronRight" size={12} />
        </span>
      </button>
      {open && (
        <div className="ba-body">
          <ul className="ba-list">
            {panelOrder(b.agreements).map((a) => (
              <li key={a.id} className="ba-ev">
                <i className={`ba-dot is-${a.status}`} aria-hidden="true" />
                <div className="ba-main">
                  <div className="ba-l1">
                    <b>{a.title}</b> <span className={`ba-word is-${a.status}`}>{a.status}</span>
                    {a.by === "friday" ? <span className="ba-by">by Friday at the split</span> : <span className="ba-by">by {nameOf(a.by)}</span>}
                    {a.by !== "friday" && <Chip place={places[a.by]} />}
                  </div>
                  {a.broken ? <p className="ba-sub">{a.broken.why} · being fixed</p> : null}
                  <div className="ba-terms">{a.terms}</div>
                </div>
              </li>
            ))}
            {b.holds.map((h) => (
              <li key={`h${h.path}|${h.title}`} className="ba-ev" title={h.why ? `${h.title}: ${h.why}` : undefined}>
                <i className="ba-dot" aria-hidden="true" />
                <div className="ba-main">
                  <div className="ba-l1">
                    <b>{h.title}</b>
                    {h.sid && <Chip place={places[h.sid]} />} holds <code className="ba-path">{h.path}</code>
                  </div>
                </div>
              </li>
            ))}
            {latest.map((l, i) => (
              <li key={`l${l.at}|${i}`} className="ba-ev">
                <i className="ba-dot is-line" aria-hidden="true" />
                <div className="ba-main">
                  <div className="ba-l1">
                    <span className="ba-text">{l.text}</span>
                    {l.sid && <Chip place={places[l.sid]} />}
                  </div>
                </div>
                <time className="ba-time" dateTime={new Date(l.at).toISOString()} title={new Date(l.at).toLocaleString()}>
                  {ago(now - l.at)}
                </time>
              </li>
            ))}
          </ul>
          {!all && b.latest.length > LATEST_SHOWN && (
            <button type="button" className="ba-all" onClick={() => setAll(true)}>
              Show all {b.latest.length}
            </button>
          )}
          {threads.length > 0 && (
            <div className="ba-foot">
              {threads.map((t) => (
                <button key={t.sid} type="button" className="ba-open" onClick={() => openSession(t.sid, t.invite ?? "")}>
                  Open {t.title}
                  <Icon name="arrowUpRight" size={12} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** Asks for the computers linked now only while a thread runs on one, so the card on a single computer asks for nothing. */
function WithLinked({ view }: { view: GroupView }) {
  const linked = useComputers(15_000);
  return <BetweenCard view={view} linkedNow={linked.read ? linked : null} />;
}

/** The card for this thread's group, in the chat: nothing when nothing passed between its threads. */
/**
 * The group's view cut to some of its threads: under a split's live card, that split's own (Arun, 2026-12-19, an older linked thread
 * on the Mac shown under the boat VM's split). What passed between them with it: agreements one of them is in, their lines, their holds.
 */
export function onlyThreads(view: GroupView, only: readonly string[] | undefined): GroupView {
  const b = view.between;
  if (!only || !b) return view;
  const ids = new Set(only);
  const names = new Set(only.map((x) => b.names[x]).filter(Boolean));
  return {
    ...view,
    tasks: view.tasks.filter((t) => !!t.sid && ids.has(t.sid)),
    between: {
      ...b,
      agreements: b.agreements.filter((a) => a.between.some((x) => ids.has(x) || names.has(x))),
      latest: b.latest.filter((l) => !!l.sid && ids.has(l.sid)),
      holds: b.holds.filter((h) => !!h.sid && ids.has(h.sid)),
    },
  };
}

/** Nothing has passed between them yet: no agreement, no line, nothing held. The card waits until something has. */
export const nothingBetween = (view: GroupView): boolean => !view.between || (!view.between.agreements.length && !view.between.latest.length && !view.between.holds.length);

export default function BetweenAgents({ sid, invite, events, only }: { sid: string; invite: string; events: readonly SessionEvent[]; /** These threads only (a split's). */ only?: readonly string[] }) {
  const view = onlyThreads(useGroup(sid, invite, events), only);
  if (!view.between || nothingBetween(view)) return null;
  return Object.values(view.between.where ?? {}).some((w) => w.computer) ? <WithLinked view={view} /> : <BetweenCard view={view} linkedNow={null} />;
}
