import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/affect";
import { seesByName } from "../../own-vision.js";
import { machineError } from "../GitHubConnect.js";
import { Icon } from "../icons.js";
import { NoMachine, useMachine } from "../local.js";
import { openOutside } from "../openOutside.js";
import { OwnContext } from "../OwnContext.js";
import { groupOwn, type OwnGroup } from "../own-groups.js";
import { loadOwnModels, useAllOwnModels, type OwnChoice } from "../ownModelStore.js";
import { Button, Input } from "../settings-kit.js";
import { SetDialog } from "../settings/kit.js";
import type { Identity } from "../storage.js";
import { Check, MenuButton, Skeleton, Switch, useConfirm, type MenuItem } from "../ui.js";
import type { WorkspaceUsage } from "../workspace-types.js";
import { tokens } from "./activity.js";
import { Part, Tag, Tile } from "./bits.js";
import { runnerCall } from "./local-list.js";
import { cleanAddress, LOCAL_SERVERS, providerName, ProviderMark, PROVIDERS, startWith } from "./providers.js";
import { useOwnUse, type OwnUse } from "./use-by-model.js";

/**
 * The Models page's API keys tab: your own keys and servers, for Friday Code. One row per server, with its key's end, how much its
 * models used this month and whether it still takes the key; under it the models it offers, each switched on or off for the pickers.
 * Keys stay on this computer (runner/own-models.ts), which is also what reaches the model, so a whole key never comes back here.
 */

type Check = { of: string; at: number; models?: string[]; error?: string };
/** What each server last said, for a few minutes: the tab opened again doesn't ask every provider over. */
const said = new Map<string, Check>();
const FRESH_MS = 5 * 60_000;
const refused = (c?: Check) => !!c?.error && /accept the key/i.test(c.error);

/** What `claude setup-token` prints signs in to Claude Code only; said here at once, since Anthropic's own refusal is a bare 400. */
const signInToken = (key: string) => (/^sk-ant-oat/i.test(key.trim()) ? "That's a Claude Code sign-in token, not an API key: it only works inside Claude Code. Create an API key at console.anthropic.com and paste that." : "");

export function ApiKeysTab({ identity, workspace }: { identity: Identity; workspace: WorkspaceUsage | null }) {
  const { state: machine } = useMachine(identity);
  const linked = machine.mode === "local" || machine.mode === "linked";
  const every = useAllOwnModels(machine.mode === "none" ? undefined : identity);
  // One Friday starts itself is on the tab beside this: here are the servers and keys a person added.
  const models = useMemo(() => every.filter((m) => !m.launch), [every]);
  const groups = useMemo(() => groupOwn(models), [models]);
  const [loaded, setLoaded] = useState(false);
  const use = useOwnUse();
  /** The server just added, opened with its whole list, so what to switch on is right there. */
  const [added, setAdded] = useState("");
  useEffect(() => {
    if (linked) void loadOwnModels(identity, true).then(() => setLoaded(true));
  }, [linked, identity.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (machine.mode === "none" && !models.length)
    return (
      <Part title="Your keys">
        <div className="mdp-card mdp-pad">
          <NoMachine />
        </div>
      </Part>
    );
  return (
    <div className="mdp-two">
      <Part title="Your keys" setting="own-models" id="own-models">
        <div className="mdp-card" role="list" aria-label="Your keys" aria-busy={(!loaded && !groups.length) || undefined}>
          {groups.map((g, i) => (
            <KeyRow key={g.baseUrl} identity={identity} g={g} use={use} total={every.length} first={i === 0} added={added === g.baseUrl} workspace={workspace} />
          ))}
          {!groups.length &&
            (loaded ? (
              <EmptyState bare icon={<Icon name="key" size={18} />} title="No keys yet" text="With one, Friday Code runs on that provider's models, billed to you by them." />
            ) : (
              <div className="mdp-tr mdp-key" aria-hidden>
                <Skeleton w={32} h={32} r={9} />
                <Skeleton w={110} />
              </div>
            ))}
        </div>
      </Part>
      <AddKey identity={identity} saved={models} onAdded={(baseUrl) => setAdded(baseUrl)} />
    </div>
  );
}

/** The most models kept on a computer (runner/own-models.ts MAX_OWN_MODELS). */
const MAX_OWN = 40;

function KeyRow({ identity, g, use, total, first, added, workspace }: { identity: Identity; g: OwnGroup<OwnChoice>; use: OwnUse; total: number; first: boolean; added: boolean; workspace: WorkspaceUsage | null }) {
  const lead = g.models.find((m) => m.hasKey) ?? g.models[0]!;
  const name = providerName(g.provider) ?? g.host;
  const keyed = g.keyed !== "none";
  const of = `${g.baseUrl}|${lead.keyEnd ?? lead.hasKey}`;
  const [check, setCheck] = useState<Check | null>(() => said.get(g.baseUrl) ?? null);
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(first || added);
  const [all, setAll] = useState(added);
  const [replacing, setReplacing] = useState(false);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState<OwnChoice | null>(null);
  const [ctx, setCtx] = useState<OwnChoice | null>(null);
  const [tested, setTested] = useState<Record<string, { text: string; bad?: boolean }>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState("");
  const [ask, confirmUI] = useConfirm();
  useEffect(() => {
    if (added) setOpen(true), setAll(true);
  }, [added]);

  // Asked for its list, which is also what says whether it still takes the key: as the tab opens, and again when the key changes.
  const look = async () => {
    setAsking(true);
    let next: Check;
    try {
      next = { of, at: Date.now(), models: (await runnerCall<{ models: string[] }>(identity, "models.own.discover", { baseUrl: g.baseUrl, id: lead.id })).models };
    } catch (e) {
      next = { of, at: Date.now(), error: machineError(e) };
    }
    said.set(g.baseUrl, next);
    setCheck(next);
    setAsking(false);
  };
  useEffect(() => {
    const had = said.get(g.baseUrl);
    if (!had || had.of !== of || Date.now() - had.at > FRESH_MS) void look();
    else setCheck(had);
  }, [of]); // eslint-disable-line react-hooks/exhaustive-deps

  const again = () => loadOwnModels(identity, true);
  const act = async (id: string, f: () => Promise<unknown>) => {
    setErr("");
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      await f();
      await again();
    } catch (e) {
      setErr(machineError(e));
    }
    setBusy((b) => ({ ...b, [id]: false }));
  };
  const flip = (model: string, on: boolean) => {
    const m = g.models.find((x) => x.model === model);
    if (m) return act(model, () => runnerCall(identity, "models.own.switch", { id: m.id, on }));
    if (total >= MAX_OWN) return setErr(`Friday keeps up to ${MAX_OWN} models: remove one first.`);
    return act(model, () => runnerCall(identity, "models.own.addMany", { provider: g.provider ?? "custom", baseUrl: g.baseUrl, models: [model], id: lead.id }));
  };
  const test = async (m: OwnChoice) => {
    setTested((t) => ({ ...t, [m.id]: { text: "Asking it…" } }));
    try {
      const r = await runnerCall<{ ms: number; reply: string }>(identity, "models.own.test", { id: m.id });
      setTested((t) => ({ ...t, [m.id]: { text: `Answered in ${(r.ms / 1000).toFixed(1)}s` } }));
    } catch (e) {
      setTested((t) => ({ ...t, [m.id]: { text: machineError(e), bad: true } }));
    }
  };
  // A default that pointed at a model now gone goes back to Friday's own, rather than to nothing.
  const undefault = async (gone: OwnChoice[]) => {
  };
  const removeModel = (m: OwnChoice) =>
    ask({
      title: `Remove ${m.name}?`,
      body: g.models.length === 1 ? `It is the last model on ${name}${keyed ? ", so its key comes off this computer too" : ""}. Sessions using it stop until you pick another model.` : "Sessions using it stop until you pick another model.",
      action: "Remove",
      onConfirm: () => act(m.model, async () => (await runnerCall(identity, "models.own.remove", { id: m.id }), await undefault([m]))),
    });
  const removeAll = () =>
    ask({
      title: `Remove ${name}?`,
      body: `${keyed ? "Its key comes" : "It comes"} off this computer, with its ${g.models.length === 1 ? "model" : `${g.models.length} models`}. Sessions using them stop until you pick another model.`,
      action: "Remove",
      onConfirm: () => act("*", async () => (await runnerCall(identity, "models.own.removeServer", { id: lead.id }), said.delete(g.baseUrl), await undefault(g.models))),
    });

  const on = g.models.filter((m) => !m.off).length;
  const month = g.models.reduce((n, m) => n + (use.get(m.id)?.month ?? 0), 0);
  const bad = refused(check ?? undefined);
  const keysAt = PROVIDERS.find((p) => p.id === g.provider)?.keys;
  const saved = new Map(g.models.map((m) => [m.model, m]));
  const rest = (check?.models ?? []).filter((m) => !saved.has(m));
  const words = filter.trim().toLowerCase();
  const has = (m: string) => !words || m.toLowerCase().includes(words) || !!saved.get(m)?.name.toLowerCase().includes(words);
  const shown = all ? [...g.models.map((m) => m.model), ...rest].filter(has) : g.models.map((m) => m.model);

  const status = bad ? null : asking && !check ? <Skeleton w={62} h={20} r={6} /> : check?.models ? <Tag tone="green">{keyed ? "Working" : "Running"}</Tag> : check?.error ? <Tag tone={/^(Couldn't reach|Nothing answered)/.test(check.error) ? "amber" : "grey"} title={check.error}>{/^(Couldn't reach|Nothing answered)/.test(check.error) ? "Not answering" : "Not checked"}</Tag> : null;
  return (
    <div role="listitem" className="mdp-item" aria-label={name} data-open={open || undefined}>
      <div className="mdp-tr mdp-key">
        <button type="button" className="mdp-key-open" aria-expanded={open} aria-label={`${name}'s models`} onClick={() => setOpen(!open)} />
        <Tile>
          <ProviderMark id={g.provider} />
        </Tile>
        <span className="mdp-nn" title={g.host}>
          <b>
            <span className="mdp-cut">{name}</span>
          </b>
          <small className={lead.keyEnd ? "mdp-mono" : ""}>{lead.keyEnd ?? (keyed ? "Key saved" : name === g.host ? "No key" : g.host)}</small>
        </span>
        {bad ? (
          <span className="mdp-key-bad" role="status" title={check!.error}>
            <b className="mdp-red">Key refused</b>
            <small>{check!.error!.replace(/^That server didn't accept the key:?\s*/i, "").replace(/^[“"]|[”"]?\.$/g, "")}</small>
          </span>
        ) : (
          <>
            <span className="mdp-key-n">
              {on === g.models.length ? `${on} model${on === 1 ? "" : "s"}` : `${on} of ${g.models.length} on`}
              <Icon name="chevronDown" size={12} className="mdp-chev" />
            </span>
            <span className="mdp-key-use">{month > 0 ? `${tokens(month)} tokens this month` : ""}</span>
          </>
        )}
        <span className="mdp-key-end" role="status">
          {bad ? (
            !replacing && (
              <button type="button" className="btn small" onClick={() => setReplacing(true)}>
                Replace key
              </button>
            )
          ) : (
            status
          )}
        </span>
        <MenuButton
          className="icon-btn tiny"
          label={`More for ${name}`}
          end
          width={220}
          items={() => [
            { label: keyed ? "Replace key…" : "Add a key…", icon: "key", onSelect: () => setReplacing(true) },
            { label: asking ? "Checking…" : "Check again", icon: "refresh", disabled: asking, onSelect: () => void look() },
            !!keysAt && { label: "Get a key", icon: "external", onSelect: () => openOutside(keysAt) },
            { label: keyed ? "Remove key…" : "Remove…", icon: "trash", danger: true, onSelect: removeAll },
          ]}
        />
      </div>
      {replacing && <ReplaceKey identity={identity} id={lead.id} name={name} onDone={async (did) => (setReplacing(false), did && (said.delete(g.baseUrl), await again(), await look()))} />}
      {err && (
        <p role="alert" className="mdp-err mdp-key-err">
          {err}
        </p>
      )}
      {open && (
        <div className="mdp-models" role="group" aria-label={`${name}'s models`}>
          {all && rest.length + g.models.length > 10 && (
            <label className="mdp-mrow mdp-mfind">
              <Icon name="search" size={14} />
              <input value={filter} placeholder={`Find one of ${rest.length + g.models.length}`} aria-label={`Find one of ${name}'s models`} spellCheck={false} onChange={(e) => setFilter(e.target.value)} />
            </label>
          )}
          <div className="mdp-mlist">
            {shown.map((model) => {
              const m = saved.get(model);
              const note = m && tested[m.id];
              return (
                <div key={model} className="mdp-mrow" data-off={(!m || m.off) || undefined}>
                  <span className="mdp-mname" title={m && m.name !== m.model ? `${m.name}: ${m.model}` : model}>
                    <span className="mdp-cut">{m?.name ?? model}</span>
                    {m && m.name !== m.model && <small className="mdp-cut">{m.model}</small>}
                  </span>
                  {note && (
                    <small role="status" className={note.bad ? "mdp-red mdp-cut" : "mdp-muted mdp-cut"} title={note.text}>
                      {note.text}
                    </small>
                  )}
                  {m && (
                    <MenuButton
                      className="icon-btn tiny mdp-mmore"
                      label={`More for ${m.name}`}
                      end
                      width={200}
                      items={(): MenuItem[] => [
                        { label: "Test it", icon: "play", title: "Asks it for a short reply", onSelect: () => void test(m) },
                        { label: "Edit…", icon: "pencil", onSelect: () => setEditing(m) },
                        m.local && { label: "Context…", icon: "sliders", onSelect: () => setCtx(m) },
                        { label: "Remove…", icon: "trash", danger: true, onSelect: () => removeModel(m) },
                      ]}
                    />
                  )}
                  <Switch on={!!m && !m.off} disabled={!!busy[model]} label={`${m?.name ?? model} in the model picker`} onChange={(v) => void flip(model, v)} />
                </div>
              );
            })}
            {!shown.length && <p className="mdp-none">No model has “{filter.trim()}” in its name.</p>}
          </div>
          {!all && rest.length > 0 && (
            <button type="button" className="mdp-mrow mdp-mall" onClick={() => setAll(true)}>
              Show all {rest.length + g.models.length}
            </button>
          )}
          {all && rest.length > 0 && (
            <button type="button" className="mdp-mrow mdp-mall" onClick={() => (setAll(false), setFilter(""))}>
              Show only yours
            </button>
          )}
        </div>
      )}
      {editing && <EditModel identity={identity} m={editing} onClose={() => setEditing(null)} onSaved={again} />}
      {ctx && (
        <SetDialog open onOpenChange={(o) => !o && setCtx(null)} title={`Context · ${ctx.name}`}>
          <OwnContext identity={identity} id={ctx.id} name={ctx.model} others={g.models.filter((o) => o.id !== ctx.id && o.local).map((o) => ({ id: o.id, name: o.name }))} />
        </SetDialog>
      )}
      {confirmUI}
    </div>
  );
}

/** A key as it is typed: hidden, with an eye to look at it, and never kept anywhere but in the box until it is sent to this computer. */
function KeyField({ value, onChange, label, placeholder, autoFocus, bad }: { value: string; onChange: (v: string) => void; label: string; placeholder: string; autoFocus?: boolean; bad?: boolean }) {
  const [seen, setSeen] = useState(false);
  return (
    <span className="mdp-field" data-bad={bad || undefined}>
      <input className="mdp-mono" type={seen ? "text" : "password"} autoComplete="off" spellCheck={false} autoFocus={autoFocus} aria-label={label} aria-invalid={bad || undefined} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <button type="button" aria-label={seen ? "Hide the key" : "Show the key"} aria-pressed={seen} data-on={seen || undefined} onClick={() => setSeen(!seen)}>
        <Icon name="eye" size={16} />
      </button>
    </span>
  );
}

function ReplaceKey({ identity, id, name, onDone }: { identity: Identity; id: string; name: string; onDone: (did: boolean) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    const token = signInToken(key);
    if (token) return setErr(token);
    setBusy(true);
    setErr("");
    try {
      await runnerCall(identity, "models.own.key", { id, apiKey: key.trim() });
      onDone(true);
    } catch (e) {
      setErr(machineError(e));
      setBusy(false);
    }
  };
  return (
    <form className="mdp-replace" onSubmit={(e) => (e.preventDefault(), key.trim() && !busy && void go())} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), onDone(false))}>
      <KeyField value={key} onChange={(v) => (setKey(v), setErr(""))} label={`New key for ${name}`} placeholder="Paste the new key" autoFocus bad={!!err} />
      <button type="button" className="btn ghost small" onClick={() => onDone(false)}>
        Cancel
      </button>
      <button type="submit" className="btn primary small" disabled={!key.trim() || busy}>
        {busy ? "Checking…" : "Replace"}
      </button>
      {err && (
        <p role="alert" className="mdp-err">
          {err}
        </p>
      )}
    </form>
  );
}

function AddKey({ identity, saved, onAdded }: { identity: Identity; saved: OwnChoice[]; onAdded: (baseUrl: string) => void }) {
  const [id, setId] = useState("openai");
  const [address, setAddress] = useState("");
  const [key, setKey] = useState("");
  /** Asked for only when the server doesn't list its models itself. */
  const [model, setModel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [local, setLocal] = useState<string[]>([]);
  const p = PROVIDERS.find((x) => x.id === id)!;
  const custom = id === "custom";
  const base = custom ? address : p.baseUrl;
  const there = saved.filter((m) => m.baseUrl === cleanAddress(base));
  const server = LOCAL_SERVERS.find((s) => s.baseUrl === cleanAddress(address));
  useEffect(() => {
    if (custom) void runnerCall<{ servers: { provider: string }[] }>(identity, "models.own.detect").then((r) => setLocal(r.servers.map((s) => s.provider)), () => {});
  }, [custom]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (next: string) => {
    if (next === id) return;
    setId(next);
    setKey("");
    setErr("");
    setModel(null);
  };
  const list = useRef<HTMLDivElement>(null);
  const move = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" ? 2 : e.key === "ArrowUp" ? -2 : 0;
    if (!step) return;
    e.preventDefault();
    const at = PROVIDERS.findIndex((x) => x.id === id);
    const to = Math.max(0, Math.min(PROVIDERS.length - 1, at + step));
    pick(PROVIDERS[to]!.id);
    list.current?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  };

  const ready = !!base.trim() && (custom || !!key.trim()) && (model === null || !!model.trim());
  const go = async () => {
    const token = signInToken(key);
    if (token) return setErr(token);
    setBusy(true);
    setErr("");
    const apiKey = key.trim();
    const provider = custom ? (server?.id ?? "custom") : id;
    try {
      // A server saved already takes the new key in place of its old one, for every model there.
      if (there.length && apiKey) await runnerCall(identity, "models.own.key", { id: there[0]!.id, apiKey });
      else if (there.length) throw new Error(`${providerName(provider) ?? "That server"} is in your keys already.`);
      else if (model?.trim()) await runnerCall(identity, "models.own.save", { provider, baseUrl: base, model: model.trim(), name: "", ...(apiKey ? { apiKey } : {}) });
      else {
        const { models } = await runnerCall<{ models: string[] }>(identity, "models.own.discover", { baseUrl: base, apiKey }).catch((e: Error) => {
          // It answered but has no list: the model is named by hand.
          if (/type the model's name/i.test(e.message)) return { models: [] as string[] };
          throw e;
        });
        if (!models.length) {
          setModel("");
          setBusy(false);
          return;
        }
        await runnerCall(identity, "models.own.addMany", { provider, baseUrl: base, models: startWith(models, p.picks), ...(apiKey ? { apiKey } : {}) });
      }
      said.delete(cleanAddress(base));
      await loadOwnModels(identity, true);
      onAdded(cleanAddress(base));
      setKey("");
      setAddress("");
      setModel(null);
    } catch (e) {
      setErr(machineError(e));
    }
    setBusy(false);
  };

  return (
    <section className="mdp-addkey" aria-label="Add a key">
      <form className="mdp-card mdp-pad" onSubmit={(e) => (e.preventDefault(), ready && !busy && void go())}>
        <h2>Add a key</h2>
        <div ref={list} className="mdp-tiles" role="radiogroup" aria-label="Provider" onKeyDown={move}>
          {PROVIDERS.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={x.id === id} tabIndex={x.id === id ? 0 : -1} onClick={() => pick(x.id)}>
              <ProviderMark id={x.id} />
              <span className="mdp-cut">{x.name}</span>
            </button>
          ))}
        </div>
        {custom && (
          <>
            <div className="mdp-lab">
              <label htmlFor="mdp-address">Address</label>
              <span className="mdp-chips">
                {LOCAL_SERVERS.map((s) => (
                  <button key={s.id} type="button" data-on={server?.id === s.id || undefined} title={local.includes(s.id) ? `${s.name} is running on this computer` : s.baseUrl} onClick={() => (setAddress(s.baseUrl), setErr(""), setModel(null))}>
                    {local.includes(s.id) && <i aria-label="Running" />}
                    {s.name}
                  </button>
                ))}
              </span>
            </div>
            <span className="mdp-field">
              <input id="mdp-address" value={address} placeholder="https://api.example.com/v1" spellCheck={false} onChange={(e) => (setAddress(e.target.value), setErr(""), setModel(null))} />
            </span>
          </>
        )}
        <div className="mdp-lab">
          <span>
            API key{custom && <small> if it asks for one</small>}
          </span>
          {p.keys && (
            <a href={p.keys} target="_blank" rel="noreferrer">
              Get a key <Icon name="external" size={12} />
            </a>
          )}
        </div>
        <KeyField value={key} onChange={(v) => (setKey(v), setErr(""))} label="API key" placeholder={custom ? "Optional" : `Paste your ${p.name} key`} bad={!!err && /key/i.test(err)} />
        {model !== null && (
          <>
            <div className="mdp-lab">
              <label htmlFor="mdp-model">Model</label>
            </div>
            <span className="mdp-field">
              <input id="mdp-model" autoFocus value={model} placeholder="The model's name" spellCheck={false} onChange={(e) => setModel(e.target.value)} />
            </span>
          </>
        )}
        {err ? (
          <p role="alert" className="mdp-hint mdp-red">
            {err}
          </p>
        ) : (
          <p className="mdp-hint">{model !== null ? "This server doesn't list its models. Type the one to use." : there.length && key.trim() ? `Takes the place of your ${providerName(there[0]!.provider) ?? "saved"} key.` : "Stays on this computer."}</p>
        )}
        <button type="submit" className="btn primary mdp-go" disabled={!ready || busy}>
          {busy ? "Checking…" : model !== null ? "Add" : there.length && key.trim() ? "Check and replace" : "Check and add"}
        </button>
      </form>
    </section>
  );
}

/** A saved model's name, id, address and whether it reads pictures. A key goes only to the address it was saved for. */
function EditModel({ identity, m, onClose, onSaved }: { identity: Identity; m: OwnChoice; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(m.name === m.model ? "" : m.name);
  const [model, setModel] = useState(m.model);
  const [baseUrl, setBaseUrl] = useState(m.baseUrl);
  const [key, setKey] = useState("");
  const [vision, setVision] = useState(m.vision);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const moved = m.hasKey && cleanAddress(baseUrl) !== m.baseUrl;
  const save = async () => {
    const token = signInToken(key);
    if (token) return setErr(token);
    setBusy(true);
    setErr("");
    try {
      await runnerCall(identity, "models.own.save", { id: m.id, provider: m.provider ?? "custom", baseUrl, model, name, ...(key.trim() ? { apiKey: key.trim() } : {}), ...(vision !== undefined ? { vision } : {}) });
      await onSaved();
      onClose();
    } catch (e) {
      setErr(machineError(e));
      setBusy(false);
    }
  };
  return (
    <SetDialog open onOpenChange={(o) => !o && onClose()} title={`Edit ${m.name}`}>
      <form className="mdp-edit" onSubmit={(e) => (e.preventDefault(), void save())}>
        <label>
          <span>Name</span>
          <Input value={name} placeholder={model || m.model} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span>Model</span>
          <Input value={model} spellCheck={false} onChange={(e) => setModel(e.target.value)} />
        </label>
        <label>
          <span>Address</span>
          <Input value={baseUrl} spellCheck={false} onChange={(e) => setBaseUrl(e.target.value)} />
        </label>
        {moved && (
          <label>
            <span>API key for the new address</span>
            <Input type="password" autoComplete="off" value={key} placeholder="The saved one goes only to its own address" onChange={(e) => setKey(e.target.value)} />
          </label>
        )}
        {/* Pictures attached to a message go to it only when it can read them: a picture sent to one that can't fails the step. */}
        <label className="mdp-edit-check">
          <Check checked={vision ?? m.sees ?? seesByName(model)} onChange={setVision} />
          <span>Can see images</span>
        </label>
        {err && (
          <p role="alert" className="mdp-err">
            {err}
          </p>
        )}
        <div className="mdp-edit-acts">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !model.trim() || !baseUrl.trim()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </SetDialog>
  );
}
