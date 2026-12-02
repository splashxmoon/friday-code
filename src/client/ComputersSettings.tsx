import { useEffect, useRef, useState, type ReactNode } from "react";
import { Picker, relTime } from "./ui.js";
import { CopyMark } from "./SettingsOutside.js";
import { SettingsGroup, SettingsRow } from "@/components/dass";
import { Button, Choice } from "./settings-kit.js";
import { call, versions, type LinkedComputer, type State } from "./Computers.js";
import { MachinesMap } from "./MachinesMap.js";
import { NearbyLink } from "./NearbyLink.js";
import { useHosts, type HostView } from "./hosts.js";
import { HostAdd, HostRow, useHostSetup } from "./HostsSettings.js";
import { currentLocale, t as translate, tPlural, useT, type MessageKey } from "./i18n/index.js";

// Settings › Computer › Your computers, apart from Computers.tsx: the new session's Runs on line and the Crew draw RunsOn and
// useComputers with the first screen, and this page (about 15 KB) only loads with Settings, or when Runs on › Add a computer… opens.

/** Settings › Computer › Your computers. */
/** How a computer is added (add-computer.ts): over SSH, with one command pasted there, or in its own Friday app. */
type AddHow = "nearby" | "ssh" | "command" | "app";
const ADD_HOW: [AddHow, MessageKey, string][] = [
  ["nearby", "settings.computers.how.nearby", "Nearby"],
  ["ssh", "settings.computers.how.ssh", "SSH"],
  ["command", "settings.computers.how.command", "Command"],
  ["app", "settings.computers.how.app", "Link"],
];

/** This computer, in a sentence: "this Mac", "this PC". */
const thisOne = (): string => (/Mac/i.test(navigator.platform) ? translate("settings.computers.thisMac", "this Mac") : /Win/i.test(navigator.platform) ? translate("settings.computers.thisPc", "this PC") : translate("settings.computers.thisComputer", "this computer"));

/**
 * The first thing Add a computer asks (Arun, 2026-11-26: "what is the difference between like the host and other computers??? can
 * we somehow combine them"): what the machine is for, said by what happens when this one sleeps. Help it lends its coding tools
 * to sessions started here (a linked computer); Run on its own is a Friday of its own there (a host, local/hosts.ts).
 */
function AddChoice({ value, onPick }: { value: "help" | "own" | null; onPick: (v: "help" | "own") => void }) {
  const t = useT();
  const me = thisOne();
  const card = (v: "help" | "own", title: string, hint: string, foot: string) => (
    <button type="button" role="radio" aria-checked={value === v} className={`computers-choice${value === v ? " on" : ""}`} onClick={() => onPick(v)}>
      <span className="computers-choice-mark" aria-hidden />
      <span className="computers-choice-text">
        <span className="computers-choice-title">{title}</span>
        <span className="computers-choice-hint">{hint}</span>
        <span className="computers-choice-foot">{foot}</span>
      </span>
    </button>
  );
  return (
    <div className="computers-choices" role="radiogroup" aria-label={t("settings.computers.purposeAria", "What it's for")}>
      {card("help", t("settings.computers.helpTitle", "Help {me}", { me }), t("settings.computers.helpHint", "Agents you start here run on its coding tools. Your sessions stay on {me}.", { me }), t("settings.computers.helpFoot", "Pauses when {me} sleeps", { me }))}
      {card("own", t("settings.computers.ownTitle", "Run on its own"), t("settings.computers.ownHint", "A Friday of its own runs there as a service. You open it here over SSH."), t("settings.computers.ownFoot", "Keeps going when {me} sleeps", { me }))}
    </div>
  );
}

export function ComputerRemovalConfirm({ computer, teammates, sessions, onCancel, onRemove }: {
  computer: string;
  teammates: { name: string }[];
  sessions: number;
  onCancel: () => void;
  onRemove: (moveTeammates: boolean) => void;
}) {
  const t = useT();
  const n = teammates.length;
  const sentences: string[] = [];
  if (n) {
    const names = new Intl.ListFormat(currentLocale()).format(teammates.map((member) => member.name));
    sentences.push(tPlural("settings.computers.remove.teammates", n, {
      one: "{names} works on {computer}.", other: "{names} work on {computer}.",
    }, { names, computer }));
  }
  if (sessions) sentences.push(tPlural("settings.computers.remove.sessions", sessions, {
    one: "{count} session's agent runs on {computer}.", other: "{count} sessions' agents run on {computer}.",
  }, { computer }));
  sentences.push(n ? tPlural("settings.computers.remove.moveOrLeave", n, {
    one: "Move it to this computer, or leave it offline until {computer} is added again.",
    other: "Move them to this computer, or leave them offline until {computer} is added again.",
  }, { computer }) : t("settings.computers.remove.sessionsOffline", "They stay offline until {computer} is added again.", { computer }));
  return (
    <div className="computers-remove">
      <p className="small">{sentences.join(" ")}</p>
      <div className="computers-remove-row">
        <button type="button" className="link-btn small" onClick={onCancel}>{t("settings.themeMaker.cancel", "Cancel")}</button>
        <button type="button" className="btn small" onClick={() => onRemove(false)}>
          {n ? tPlural("settings.computers.remove.leave", n, { one: "Remove, leave it", other: "Remove, leave them" }) : t("settings.computers.remove", "Remove")}
        </button>
        {n > 0 && <button type="button" className="btn small primary" onClick={() => onRemove(true)}>{t("settings.computers.moveAndRemove", "Move here and remove")}</button>}
      </div>
    </div>
  );
}

export function ComputersSettings({ adding = false, onDone }: { /** Opened from Runs on › Add a computer: only the adding, started at once. */ adding?: boolean; onDone?: () => void } = {}) {
  const t = useT();
  const [state, setState] = useState<State | null>(null);
  const [link, setLink] = useState<{ link: string; until: number; unix?: string; windows?: string } | null>(null);
  /** Adding one: how, the host typed or picked, the hosts in ~/.ssh/config, and how setting it up went. */
  const [how, setHow] = useState<AddHow | null>(null);
  const [host, setHost] = useState("");
  const [hosts, setHosts] = useState<string[]>([]);
  const [setting, setSetting] = useState<{ busy: boolean; said?: string; ok?: boolean }>({ busy: false });
  const [shell, setShell] = useState<"unix" | "windows">(() => (/Win/.test(navigator.platform) ? "windows" : "unix"));
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [typing, setTyping] = useState(false);
  /** The machines that run on their own (hosts), and the one being set up there. */
  const hostsNow = useHosts(5_000);
  const setup = useHostSetup(hostsNow.reload);
  /** Add a computer in Settings asks what it's for first (AddChoice), when hosts can be added here; the dialog only links. */
  const [choosing, setChoosing] = useState(false);
  const [pick, setPick] = useState<"help" | "own" | null>(null);
  const [hostSaid, setHostSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const read = () => void call<State>("/api/computers").then(setState, () => {});
  useEffect(() => {
    read();
    const t = setInterval(read, 5_000);
    return () => clearInterval(t);
  }, []);
  /** Remove asked of one that has teammates or sessions on it: what runs there, to move or leave (2026-11-04 linking test). */
  const [removing, setRemoving] = useState<{ id: string; name: string; teammates: { id: string; name: string }[]; sessions: number } | null>(null);
  /** One being called something else, and what is typed. */
  const [naming, setNaming] = useState<{ id: string; name: string } | null>(null);
  /** The one that linked while adding was open: the panel says so and offers Done, not Cancel. */
  const [linked, setLinked] = useState("");
  // A computer paired with the link on screen: it has done its work. Linked anew, or one paired again in its old row's place.
  const ids = (state?.computers ?? []).map((c) => c.id).join(" ");
  const [had, setHad] = useState<string | null>(null);
  useEffect(() => {
    if (had !== null && state) {
      const fresh = state.computers.find((c) => !had.split(" ").includes(c.id));
      if (fresh) (setLink(null), how && setLinked(fresh.name));
    }
    setHad(ids);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!link) return;
    const t = setTimeout(() => setLink(null), Math.max(0, link.until - Date.now()));
    return () => clearTimeout(t);
  }, [link]);
  // Opened to add one (RunsOn): straight to its first way, as Settings' Add a computer button does, once the list is read.
  const started = useRef(false);
  const addNow = useRef<(way: AddHow) => void>(() => {});
  useEffect(() => {
    if (!adding || !state || started.current) return;
    started.current = true;
    addNow.current("nearby");
  }, [adding, state]);
  if (!state) return null;

  // A code for the way picked: one command to paste there, or the link its Friday app takes. Over SSH makes its own when it runs.
  const add = async (way: AddHow) => {
    setHow(way);
    setError("");
    setSetting({ busy: false });
    setLink(null);
    setLinked("");
    // Nearby (NearbyLink) makes its code when Link is pressed, as Over SSH does when it runs: one made for another way stops now.
    if (way === "nearby") return void call("/api/computers/code", { method: "DELETE" }).catch(() => {});
    // Over SSH makes its own code when it runs: one made for another way stops working now.
    if (way === "ssh") void call("/api/computers/code", { method: "DELETE" }).catch(() => {});
    if (way === "ssh") return void call<{ hosts: string[] }>("/api/computers/hosts").then((r) => (setHosts(r.hosts), setHost((h) => h || r.hosts[0] || "")), () => {});
    try {
      const r = await call<{ link?: string; until?: number; unix?: string; windows?: string; error?: string }>(way === "command" ? "/api/computers/add" : "/api/computers/code", { method: "POST", ...(way === "command" ? { body: JSON.stringify({ how: "command" }) } : {}) });
      if (r.error || !r.link) return setError(r.error ?? "Couldn't make a link.");
      setLink({ link: r.link, until: r.until ?? Date.now() + 600_000, ...(r.unix ? { unix: r.unix, windows: r.windows ?? r.unix } : {}) });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  addNow.current = (way) => void add(way);
  const overSsh = async () => {
    setSetting({ busy: true, said: `Setting up ${host}: installing Friday there and starting it. This can take a few minutes.` });
    try {
      const r = await call<{ ok: boolean; how?: string; warn?: string; error?: string; linked?: string }>("/api/computers/add", { method: "POST", body: JSON.stringify({ how: "ssh", host }) });
      // Set up and linked (add-computer.ts waits for it), or why it wasn't: set up but can't reach this one is a failure too.
      const service = r.how === "launchd" || r.how === "systemd" ? " as a service that comes back after a restart" : "";
      setSetting(r.ok ? { busy: false, ok: true, said: `${host} is set up${service} and linked${r.linked ? ` as ${r.linked}` : ""}.${r.warn ? ` ${r.warn}` : ""}` } : { busy: false, ok: false, said: r.error ?? "It didn't finish." });
      read();
    } catch (e) {
      setSetting({ busy: false, ok: false, said: (e as Error).message });
    }
  };
  // Cancel, with nothing set up or handed over: the code made for it stops working, and the way in it opened closes again, phone
  // access untouched (audit REST-1). Done, after a command or an SSH set-up, keeps it: the other computer may still be linking.
  const finished = setting.ok || !!linked || (!!link && how !== "app");
  const done = () => {
    if (!finished && !setting.busy) void call("/api/computers/code", { method: "DELETE" }).catch(() => {});
    setHow(null);
    setLink(null);
    setLinked("");
    setSetting({ busy: false });
    setChoosing(false);
    setPick(null);
    setup.clear();
    onDone?.();
  };
  const startAdding = () => {
    setHostSaid(null);
    if (!hostsNow.canAdd) return void add("nearby");
    setChoosing(true);
    setPick(null);
  };
  const choose = (v: "help" | "own") => {
    setPick(v);
    if (v === "help") return void add("nearby");
    // Run on its own sets itself up over SSH: a code made for linking stops working now.
    if (how && how !== "ssh") void call("/api/computers/code", { method: "DELETE" }).catch(() => {});
    setHow(null);
    setLink(null);
  };
  const updateHost = (h: HostView) => {
    setChoosing(true);
    setPick("own");
    setHow(null);
    void setup.start(h);
  };
  // Removed at once when nothing runs there; otherwise what does is said first, with its teammates offered a move to this one.
  const remove = async (c: Pick<LinkedComputer, "id" | "name">, move?: boolean) => {
    if (move === undefined) {
      const uses = await call<{ teammates: { id: string; name: string }[]; sessions: number }>(`/api/computers/${c.id}/uses`).catch(() => ({ teammates: [], sessions: 0 }));
      if (uses.teammates.length || uses.sessions) return setRemoving({ id: c.id, name: c.name, ...uses });
    }
    setRemoving(null);
    setState(await call<State>(`/api/computers/${c.id}${move ? "?move=teammates" : ""}`, { method: "DELETE" }).catch(() => state));
  };
  const rename = async () => {
    if (!naming) return;
    const name = naming.name.trim();
    setNaming(null);
    if (name) setState(await call<State>(`/api/computers/${naming.id}`, { method: "PATCH", body: JSON.stringify({ name }) }).catch((e: Error) => (setError(e.message), state)));
  };
  const join = async (link = paste.trim()) => {
    setBusy(true);
    setError("");
    try {
      const r = await call<State["joined"]>("/api/computers/join", { method: "POST", body: JSON.stringify({ link }) });
      if (r?.error) setError(r.error);
      else (setPaste(""), setTyping(false));
      read();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // One press: the link from the clipboard, where Copy link on the other computer put it. A clipboard that can't be read, or
  // holds something else, opens a field to paste it into (`typing`, with the hooks above).
  const fromClipboard = async () => {
    const text = await navigator.clipboard?.readText().catch(() => "");
    if (text?.trim().startsWith("friday://computer")) return void join(text.trim());
    setTyping(true);
  };
  const leave = async () => {
    await call("/api/computers/join", { method: "DELETE" }).catch(() => {});
    read();
  };
  const hub = state.joined?.hub ?? null;

  return (
    // One group of Settings › Computer: your others, and this one used from another's (Arun, 2026-11-04: "design this better").
    <Group adding={adding}>
      {!adding && !choosing && (
        <SettingsRow label={t("settings.computers.otherMachines", "Other machines")} hint={hostsNow.canAdd ? t("settings.computers.hintWithHosts", "Lend {me} their coding tools, or keep a Friday running on one.", { me: thisOne() }) : t("settings.computers.hintLocal", "Run agents on your other computers over Wi-Fi or Tailscale.")}>
          {!how && (
            <Button type="button" variant="outline" size="sm" onClick={startAdding}>
              {t("settings.computers.addBtn", "Add a computer")}
            </Button>
          )}
        </SettingsRow>
      )}
      {/* The map of them: what each has now and how it links to this one (spec 09 step 1), the ones on their own too. */}
      {!adding && !how && !choosing && <MachinesMap state={state} hosts={hostsNow.canAdd ? hostsNow.hosts : []} />}
      {/* What it's for first, then how: Help this Mac links it (three ways, add-computer.ts), Run on its own sets up a host. */}
      {choosing && (
        <div className="computers-add">
          <div className="computers-add-head">
            <span className="computers-add-title">{t("settings.computers.addBtn", "Add a computer")}</span>
            <button type="button" className="link-btn small" onClick={done}>
              {finished || setup.job?.done ? t("settings.computers.done", "Done") : t("settings.themeMaker.cancel", "Cancel")}
            </button>
          </div>
          <AddChoice value={pick} onPick={choose} />
          {pick === "own" && <HostAdd setup={setup} ssh={hostsNow.ssh} hosts={hostsNow.hosts} onDone={done} />}
        </div>
      )}
      {how && (
        <div className="computers-add">
          <div className="computers-add-head">
            <Choice label={t("settings.computers.howAria", "How it links")} value={how} options={ADD_HOW.map(([v, k, fb]) => [v, t(k, fb)] as const)} onChange={(w) => void add(w)} className="computers-add-how" full={adding} />
            {/* In the dialog its close button is the way out (Computers.tsx AddComputer); in Settings, this, or the choice's above. */}
            {!adding && !choosing && (
              <button type="button" className="link-btn small" onClick={done}>
                {finished ? t("settings.computers.done", "Done") : t("settings.themeMaker.cancel", "Cancel")}
              </button>
            )}
          </div>
          {linked && !setting.said && <p className="small computers-said ok">{t("settings.computers.linkedNotice", "{name} is linked. It's in the list below.", { name: linked })}</p>}
          {how === "nearby" && <NearbyLink />}
          {how === "ssh" && (
            <div className="computers-add-body">
              <p className="muted small">{t("settings.computers.sshHint", "For an always-on Mac or Linux machine. Friday signs in with your own SSH, installs itself there and keeps running as a service. It needs Node.js 22 and git.")}</p>
              <div className="computers-add-row">
                {hosts.length > 0 && <Picker className="computers-host-pick" value={hosts.includes(host) ? host : ""} label="A host from your SSH config" placeholder={t("settings.computers.sshHosts", "Your SSH hosts")} onChange={(h) => setHost(h)} options={hosts.map((h) => ({ value: h, label: h }))} />}
                <input className="input computers-host" value={host} placeholder={t("settings.computers.sshPlaceholder", "user@machine or an alias")} spellCheck={false} aria-label="The machine, as ssh takes it" onChange={(e) => setHost(e.target.value)} onKeyDown={(e) => e.key === "Enter" && host.trim() && !setting.busy && void overSsh()} />
                <button type="button" className="btn small primary" disabled={!host.trim() || setting.busy} onClick={() => void overSsh()}>
                  {setting.busy ? t("settings.computers.settingUp", "Setting up…") : t("settings.computers.setItUp", "Set it up")}
                </button>
              </div>
              {setting.said && <p className={`small computers-said${setting.ok === false ? " bad" : setting.ok ? " ok" : ""}`}>{setting.said}</p>}
            </div>
          )}
          {how === "command" && link?.unix && (
            <div className="computers-add-body">
              <p className="muted small">{t("settings.computers.cmdHint", "Paste this in a terminal on the other machine. It runs Friday there with nothing to open, and stays linked while it runs. It needs Node.js 22.")}</p>
              <div className="computers-link-row">
                <Choice label={t("settings.computers.osAria", "The other machine's system")} value={shell} options={[["unix", "Mac or Linux"], ["windows", "Windows"]]} onChange={setShell} className="computers-shell" />
              </div>
              <div className="computers-link-row">
                <code className="computers-link-text" title={shell === "unix" ? link.unix : link.windows}>
                  {shell === "unix" ? link.unix : link.windows}
                </code>
                <CopyMark text={(shell === "unix" ? link.unix : link.windows) ?? ""} label="the command" />
              </div>
              <span className="muted small computers-foot">{t("settings.computers.cmdFoot", "Works once, for ten minutes. To keep it after a restart, use SSH.")}</span>
            </div>
          )}
          {how === "app" && link && (
            <div className="computers-add-body">
              <p className="muted small">{t("settings.computers.appHint", "On the other computer, open Friday › Settings › Other computers, and paste this under “Use this computer from another Friday”.")}</p>
              <div className="computers-link-row">
                <code className="computers-link-text" title={link.link}>
                  {link.link}
                </code>
                <CopyMark text={link.link} label="the link" />
              </div>
              <span className="muted small computers-foot">{t("settings.computers.appFoot", "Works once, for ten minutes. It carries this computer's certificate, which the other one checks.")}</span>
            </div>
          )}
        </div>
      )}
      {hostSaid && !adding && <p className={`small computers-said${hostSaid.bad ? " bad" : " ok"}`}>{hostSaid.text}</p>}
      {!adding && !choosing && (state.computers.length > 0 || (hostsNow.canAdd && hostsNow.hosts.length > 0)) && (
        <ul className="computers-list" aria-label="Your other computers">
          {state.computers.map((c) => (
            <li key={c.id}>
              <span className={`computers-dot ${c.connected ? "on" : ""}`} aria-hidden />
              <span className="computers-who">
                {naming?.id === c.id ? (
                  <input className="input computers-rename" autoFocus value={naming.name} maxLength={60} aria-label={`A name for ${c.name}`} onChange={(e) => setNaming({ id: c.id, name: e.target.value })} onBlur={() => void rename()} onKeyDown={(e) => (e.key === "Enter" ? void rename() : e.key === "Escape" ? setNaming(null) : undefined)} />
                ) : (
                  <span className="computers-name" title={c.name}>
                    {c.name}
                  </span>
                )}
                {/* What tells it from another of the same name, and when it was last here (2026-11-04 linking test). */}
                <span className="muted small computers-detail" title={versions(c.version, state.version)}>
                  {[c.detail, c.connected ? "" : c.problem ? "" : `last seen ${relTime(c.seen) === "now" ? "just now" : `${relTime(c.seen)} ago`}`, c.version && c.version !== state.version ? versions(c.version, state.version) : ""].filter(Boolean).join(" · ")}
                </span>
              </span>
              {/* Its coding tools are on the map above; only what stops it is said here. */}
              <span className={`small computers-tools${c.problem ? " bad" : " muted"}`} title={c.problem ?? ""}>
                {c.connected ? "" : (c.problem ?? t("settings.computers.notConnected", "Not connected"))}
              </span>
              {hostsNow.canAdd && <span className="computers-kind">{t("settings.computers.helps", "Helps {me}", { me: thisOne() })}</span>}
              <button type="button" className="link-btn small" onClick={() => setNaming({ id: c.id, name: c.name })} aria-label={`Rename ${c.name}`}>
                {t("settings.computers.rename", "Rename")}
              </button>
              <button type="button" className="link-btn small" onClick={() => void remove(c)} aria-label={t("settings.computers.remove.named", "Remove {computer}", { computer: c.name })}>
                {t("settings.computers.remove", "Remove")}
              </button>
            </li>
          ))}
          {hostsNow.canAdd && hostsNow.hosts.map((h) => <HostRow key={h.id} h={h} reload={hostsNow.reload} onUpdate={updateHost} onSaid={(text, bad) => setHostSaid({ text, bad })} />)}
        </ul>
      )}
      {/* What runs there, said before it goes: its teammates moved here, or left offline as its, back if it is added again. */}
      {removing && (
        <ComputerRemovalConfirm computer={removing.name} teammates={removing.teammates} sessions={removing.sessions}
          onCancel={() => setRemoving(null)} onRemove={(move) => void remove(removing, move)} />
      )}
      {!adding && !choosing && <div className="computers-join">
        <SettingsRow
          label={hub ? t("settings.computers.usedFrom", "Used from {name}", { name: hub.name }) : t("settings.computers.useFromAnother", "Use this computer from another Friday")}
          hint={
              hub ? (
                <span className="computers-status">
                  <span className={`computers-dot ${hub.connected ? "on" : ""}`} aria-hidden />
                  <span>
                    {hub.connected ? `Linked${hub.address ? ` at ${hub.address}` : ""}${hub.version ? ` · ${versions(hub.version, state.joined?.version)}` : ""}. Its agents can run here.` : hub.problem ? hub.problem.said : t("settings.computers.reconnecting", "Reconnecting…")}
                    {/* Why it can't link, and when it last tried: "Reconnecting…" used to say neither, for good (2026-11-04 linking test). */}
                    {!hub.connected && hub.tried ? ` Last tried ${relTime(hub.tried) === "now" ? "just now" : `${relTime(hub.tried)} ago`}.` : ""}
                  </span>
                </span>
              ) : (
                t("settings.computers.pasteHint", "Paste the link from Add a computer on your main computer.")
              )
          }
        >
          {hub ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void (hub.problem?.repair ? leave().then(() => setTyping(true)) : leave())}>
              {hub.problem?.repair ? t("settings.computers.pairAgain", "Pair again") : t("settings.computers.stop", "Stop")}
            </Button>
          ) : (
            !typing && (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void fromClipboard()}>
                {busy ? t("settings.computers.connecting", "Connecting…") : t("settings.computers.pasteLink", "Paste link")}
              </Button>
            )
          )}
        </SettingsRow>
        {!hub && typing && (
          <div className="computers-paste">
            <input className="input" autoFocus placeholder="friday://computer?…" value={paste} onChange={(e) => setPaste(e.target.value)} onKeyDown={(e) => (e.key === "Enter" && paste.trim() ? void join() : e.key === "Escape" ? setTyping(false) : undefined)} aria-label="Link from the other computer" spellCheck={false} />
            <button type="button" className="btn small primary" disabled={!paste.trim() || busy} onClick={() => void join()}>
              {busy ? t("settings.computers.connecting", "Connecting…") : t("settings.computers.connect", "Connect")}
            </button>
          </div>
        )}
      </div>}
      {/* Said once: a removal there is already the line under "Used from". */}
      {(error || state.error || (state.joined?.error && state.joined.error !== hub?.problem?.said)) && <p className="phone-error small">{error || (state.joined?.error !== hub?.problem?.said ? state.joined?.error : "") || state.error}</p>}
    </Group>
  );
}

/** Settings' group, or, adding from Runs on, just its contents inside the dialog that has its own title. */
function Group({ adding, children }: { adding: boolean; children: ReactNode }) {
  const t = useT();
  return adding ? <div className="computers-set computers-adding">{children}</div> : <SettingsGroup title={t("settings.computers.group", "Your computers")} className="computers-set">{children}</SettingsGroup>;
}
