import { useState, type ReactNode } from "react";
import { EmptyState } from "@/components/affect";
import type { Download } from "../../runner/hf.js";
import type { LocalRow } from "../../runner/local-launch.js";
import { ownModelId } from "../../own-model-id.js";
import { machineError } from "../GitHubConnect.js";
import { Icon } from "../icons.js";
import { NoMachine, useMachine } from "../local.js";
import { setPendingModel } from "../localModelStore.js";
import { openOutside } from "../openOutside.js";
import { OwnContext } from "../OwnContext.js";
import { loadOwnModels, useAllOwnModels } from "../ownModelStore.js";
import { showInLabel } from "../picture-actions.js";
import { SetDialog } from "../settings/kit.js";
import type { Identity } from "../storage.js";
import { MenuButton, Skeleton, SkeletonRows, useConfirm, type MenuItem } from "../ui.js";
import { ctxWords, gb, gb1, Part, ram, Tag, Tile } from "./bits.js";
import { modelName, repoName, timeLeft } from "./fit.js";
import { GetModel } from "./get-model.js";
import { LogView, StartOptionsDialog } from "./local-dialogs.js";
import { runnerCall, useLocalList, type LocalList } from "./local-list.js";
import { ModelMark } from "./model-mark.js";
import { lastUsed, useOwnUse } from "./use-by-model.js";

/**
 * The Models page's On this computer tab: its memory and what the models take of it; every model file here, every model Ollama has
 * and every server Friday didn't start, each with Start or Stop, how it's doing and its menu; what is downloading; and more to get.
 * The runner does the work (runner/local-launch.ts, runner/hf.ts).
 */

export function ThisComputerTab({ identity }: { identity: Identity }) {
  const { state: machine } = useMachine(identity);
  const on = machine.mode === "local" || machine.mode === "linked";
  const { list, error, load } = useLocalList(identity, on);
  if (machine.mode === "none")
    return (
      <Part title="Memory">
        <div className="mdp-card mdp-pad">
          <NoMachine />
        </div>
      </Part>
    );
  if (!list && error)
    return (
      <Part title="Memory">
        <div className="mdp-card">
          <EmptyState
            bare
            icon={<Icon name="monitor" size={18} />}
            title="Couldn't read this computer's models"
            text={<span role="alert">{error}</span>}
            action={
              <button type="button" className="btn small" onClick={() => void load(true)}>
                Try again
              </button>
            }
          />
        </div>
      </Part>
    );
  return (
    <>
      <Memory list={list} />
      <YourModels identity={identity} list={list} load={load} />
      {list && <GetModel identity={identity} list={list} onChange={() => void load(true)} />}
    </>
  );
}

/** A model Friday is running, whose memory is known: Ollama and other servers keep theirs to themselves, so they are under apps. */
const holding = (r: LocalRow) => (r.phase === "running" || r.phase === "starting") && r.kind === "file" && !r.outside && !!r.memory;

function Memory({ list }: { list: LocalList | null }) {
  const m = list?.memory;
  const what = list?.machine;
  const laptop = /book|laptop|thinkpad/i.test(what?.kind ?? "");
  const mine = (list?.rows ?? []).filter(holding);
  const share = (n: number) => `${(n / (m?.total || 1)) * 100}%`;
  return (
    <Part title="Memory">
      <div className="mdp-card mdp-pad mdp-mem" aria-busy={!m || undefined}>
        <div className="mdp-mem-head">
          <Tile>
            <Icon name={laptop ? "laptop" : "monitor"} size={17} />
          </Tile>
          <span className="mdp-nn">
            <b>{m ? what?.kind || "This computer" : <Skeleton w={110} />}</b>
            <small>{m ? [what?.chip, `${ram(m.total)} memory`].filter(Boolean).join(" · ") : <Skeleton w={150} />}</small>
          </span>
          <span className="mdp-grow" />
          {m && (
            <span className="mdp-mem-big" title={`Of the ${ram(m.budget)} models can have here`}>
              {ram(m.forModels)}
              <small>free for models</small>
            </span>
          )}
        </div>
        <div className="mdp-mem-bar" aria-hidden>
          {m && (
            <>
              <i data-part="apps" style={{ width: share(m.apps) }} />
              {mine.map((r) => (
                <i key={r.id} data-part="model" style={{ width: share(r.memory!) }} />
              ))}
            </>
          )}
          <i data-part="free" />
        </div>
        <ul className="mdp-legend" aria-label="What is using the memory">
          {m ? (
            <>
              <li data-part="apps">Apps and system {ram(m.apps)}</li>
              {mine.map((r) => (
                <li key={r.id} data-part="model" title={r.name}>
                  <span className="mdp-cut">{modelName(r.name)}</span> {ram(r.memory!)}
                </li>
              ))}
              <li data-part="free">Free {ram(m.free)}</li>
            </>
          ) : (
            <li>
              <Skeleton w={260} />
            </li>
          )}
        </ul>
      </div>
    </Part>
  );
}

const SHOWN = 8;

function YourModels({ identity, list, load }: { identity: Identity; list: LocalList | null; load: (fresh?: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [logOpen, setLogOpen] = useState("");
  const [optsFor, setOptsFor] = useState<LocalRow | null>(null);
  const [ctxFor, setCtxFor] = useState<LocalRow | null>(null);
  const [all, setAll] = useState(false);
  const [ask, confirmUI] = useConfirm();
  const own = useAllOwnModels(identity);
  const use = useOwnUse();

  const act = async (id: string, f: () => Promise<unknown>) => {
    setBusy((b) => ({ ...b, [id]: true }));
    setFailed((r) => ({ ...r, [id]: "" }));
    try {
      await f();
    } catch (e) {
      setFailed((r) => ({ ...r, [id]: machineError(e) }));
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
      await load();
      void loadOwnModels(identity, true);
    }
  };
  const second = (r: LocalRow, body: string) => void ask({ title: `${r.name} is already running`, body: `${body} A second copy takes as much memory again.`, action: "Start a second copy", danger: false, icon: "play", onConfirm: () => void start(r, true) });
  const start = (r: LocalRow, force = false): Promise<void> =>
    // A file another server runs: asked first here, rather than refused by the computer.
    r.outside && !force
      ? Promise.resolve(second(r, `It's running on port ${r.port}, started outside Friday.`))
      : act(r.id, async () => {
          try {
            await runnerCall(identity, "models.local.start", { id: r.id, force });
          } catch (e) {
            if (!force && /started outside Friday/.test((e as Error).message)) return second(r, (e as Error).message.replace(/ Use that one, or start a second copy\.$/, ""));
            throw e;
          }
        });
  const stop = (r: LocalRow) => act(r.id, () => runnerCall(identity, "models.local.stop", { id: r.id }));
  const useIt = (r: LocalRow) =>
    act(r.id, async () => {
      const { ownId } = await runnerCall<{ ownId: string }>(identity, "models.local.use", { id: r.id, start: r.phase !== "running" });
      await loadOwnModels(identity, true);
      setPendingModel(ownModelId(identity.id, ownId));
      dispatchEvent(new CustomEvent("friday:use-model", { detail: { choice: ownModelId(identity.id, ownId), name: r.name } }));
    });
  const remove = (r: LocalRow) =>
    ask({
      title: `Delete ${r.name}?`,
      body: `Deletes ${r.format === "mlx" ? `its folder` : r.path?.split(/[\\/]/).pop()} (${gb(r.bytes ?? 0)}) from this computer. It can't be undone; you'd download it again to use it.`,
      action: r.format === "mlx" ? "Delete model" : "Delete file",
      onConfirm: () => act(r.id, () => runnerCall(identity, "models.local.remove", { id: r.id })),
    });
  const install = (engine: "llama" | "mlx") =>
    ask({
      title: engine === "mlx" ? "Install MLX LM?" : "Install llama.cpp?",
      body: `Friday runs \`brew install ${engine === "mlx" ? "mlx-lm" : "llama.cpp"}\` with Homebrew. It takes a minute or two.`,
      action: "Install",
      danger: false,
      icon: "download",
      onConfirm: () => act("engine", () => runnerCall(identity, "models.local.engine.install", { engine })),
    });

  const rows = list?.rows ?? [];
  const eng = list?.engines;
  // A finished download is one of the models: only one under way, stopped or failed has a row of its own.
  const downloads = (list?.downloads ?? []).filter((d) => d.phase !== "done");
  const shown = all ? rows : rows.slice(0, SHOWN);
  const disk = rows.filter((r) => r.kind !== "outside").reduce((n, r) => n + (r.bytes ?? 0), 0);
  const twice = new Set(rows.map((r) => modelName(r.name)).filter((n, i, a) => a.indexOf(n) !== i));

  const menu = (r: LocalRow): MenuItem[] => {
    const live = r.phase === "running" || r.phase === "starting";
    return [
      { label: r.phase === "running" ? "Use in a session" : "Start and use in a session", icon: "message", onSelect: () => void useIt(r) },
      r.kind !== "outside" && { label: r.isDefault ? "Default on this computer" : "Make it the default", icon: "star", checked: !!r.isDefault, onSelect: () => void act(r.id, () => runnerCall(identity, "models.local.default", { id: r.isDefault ? "" : r.id })) },
      // A file another server runs: a copy of Friday's own beside it, asked first (start() says it runs already).
      r.kind === "file" && !!r.outside && { label: "Start a copy in Friday…", icon: "play", onSelect: () => void start(r) },
      r.kind === "file" && r.format !== "mlx" && { label: "Start options…", icon: "sliders", onSelect: () => setOptsFor(r) },
      !!r.ownId && { label: "When its context fills…", icon: "memory", onSelect: () => setCtxFor(r) },
      r.kind === "file" && { label: showInLabel(), icon: "folderOpen", onSelect: () => void runnerCall(identity, "models.local.reveal", { id: r.id }).catch((e) => setFailed((x) => ({ ...x, [r.id]: machineError(e) }))) },
      r.logLines > 0 && { label: logOpen === r.id ? "Hide log" : "Log", icon: "terminal", onSelect: () => setLogOpen(logOpen === r.id ? "" : r.id) },
      r.kind === "file" && { label: r.format === "mlx" ? "Delete model…" : "Delete file…", icon: "trash", danger: true, disabled: live, ...(live ? { title: "Stop it first" } : {}), onSelect: () => remove(r) },
    ];
  };

  /** An engine that isn't installed: llama.cpp for the GGUF files, MLX LM for the MLX models on a Mac with Apple silicon. */
  const engineCard = (engine: "llama" | "mlx") => {
    if (!eng) return null;
    const how = engine === "mlx" ? eng.mlxInstall! : eng.install;
    const going = eng.installing?.engine === engine ? eng.installing : null;
    return (
      <div role="listitem" className="mdp-item">
        <div className="mdp-tr mdp-lm">
          <Tile>
            <Icon name="terminal" size={16} />
          </Tile>
          <span className="mdp-nn mdp-nn-wide">
            <b>{engine === "mlx" ? "MLX LM isn't installed" : "llama.cpp isn't installed"}</b>
            <small>
              {going?.phase === "running" ? "Installing with Homebrew…" : going?.phase === "failed" ? <span className="mdp-red">Homebrew didn't finish. Its output is below.</span> : how.how === "manual" && how.command ? <>Run <code>{how.command}</code></> : engine === "mlx" ? "It runs the MLX models on this Mac." : "It runs the model files on this computer."}
              {failed.engine && <span className="mdp-red"> {failed.engine}</span>}
            </small>
          </span>
          {how.how === "brew" ? (
            <button type="button" className="btn small" disabled={eng.installing?.phase === "running" || !!busy.engine} onClick={() => install(engine)} aria-label={engine === "mlx" ? "Install MLX LM" : "Install llama.cpp"}>
              {going?.phase === "failed" ? "Try again" : "Install"}
            </button>
          ) : (
            <button type="button" className="btn small" onClick={() => openOutside(how.url)}>
              {engine === "mlx" ? "Get it" : "Releases"} <Icon name="external" size={12} />
            </button>
          )}
        </div>
        {going && going.phase !== "done" && <pre className="lm-log">{going.log.slice(-12).join("\n")}</pre>}
      </div>
    );
  };

  const row = (r: LocalRow) => {
    const live = r.phase === "running" || r.phase === "starting";
    const facts = [r.bytes ? gb1(r.bytes) : "", twice.has(modelName(r.name)) ? r.quant : "", r.kind === "file" ? (r.ctx ? `${ctxWords(r.ctx)} context` : "") : r.from].filter(Boolean).join(" · ");
    const last = r.ownId ? use.get(r.ownId)?.last : undefined;
    const err = failed[r.id] || (r.phase === "failed" ? r.note : "");
    let status: ReactNode = null;
    if (r.phase === "running")
      status = (
        <>
          <b data-tone="green">Running</b>
          <small title={r.note}>{[r.note?.startsWith("Restarted") ? "Restarted after a crash" : "", r.kind !== "outside" && !r.outside && r.memory ? `Using about ${ram(r.memory)}` : "", r.outside || r.kind === "outside" ? "Started outside Friday" : "", r.port ? `port ${r.port}` : ""].filter(Boolean).join(" · ")}</small>
        </>
      );
    else if (r.phase === "starting")
      status = (
        <>
          <b data-tone="blue">Starting{r.progress ? ` ${r.progress}%` : "…"}</b>
          <small title={r.note}>{r.note?.startsWith("Restarted") ? "Restarting after a crash" : "Loading it into memory"}</small>
        </>
      );
    else if (last) status = <small>Used {lastUsed(last)}</small>;
    if (err)
      status = (
        <>
          <b data-tone="red">{r.phase === "failed" ? "Didn't start" : "That didn't work"}</b>
          <small title={err}>{err}</small>
        </>
      );
    const noEngine = r.kind === "file" && (r.format === "mlx" ? !eng?.mlx : !eng?.llama);
    return (
      <div key={r.id} role="listitem" className="mdp-item" data-phase={r.phase} aria-label={r.name}>
        <div className="mdp-tr mdp-lm">
          <Tile>
            <ModelMark name={`${r.name} ${r.arch ?? ""}`} />
          </Tile>
          <span className="mdp-nn" title={r.path ?? r.name}>
            <b>
              <span className="mdp-cut">{modelName(r.name)}</span>
              {r.format === "mlx" && <Tag tone="grey">MLX</Tag>}
              {r.isDefault && <Tag tone="grey">Default</Tag>}
            </b>
            <small>{facts}</small>
          </span>
          <span className="mdp-stt" role="status" data-err={!!err || undefined} aria-label={`${r.name}: ${err ? "failed" : r.phase}`}>
            {status}
          </span>
          {r.phase === "running" && (r.outside || r.kind === "outside") ? (
            <button type="button" className="btn small" disabled={!!busy[r.id]} onClick={() => void useIt(r)} aria-label={`Use ${r.name}`}>
              Use it
            </button>
          ) : live ? (
            <button type="button" className="btn small" disabled={!!busy[r.id]} onClick={() => void stop(r)} aria-label={`Stop ${r.name}`}>
              <Icon name="stop" size={13} /> Stop
            </button>
          ) : (
            <button type="button" className="btn small" disabled={!!busy[r.id] || noEngine} title={noEngine ? (r.format === "mlx" ? "Install MLX LM first" : "Install llama.cpp first") : undefined} onClick={() => void start(r)} aria-label={`Start ${r.name}`}>
              <Icon name="play" size={13} /> {r.phase === "failed" ? "Try again" : "Start"}
            </button>
          )}
          <MenuButton className="icon-btn tiny" label={`More for ${r.name}`} items={() => menu(r)} end width={250} />
        </div>
        {logOpen === r.id && <LogView identity={identity} id={r.id} />}
      </div>
    );
  };

  return (
    <Part
      title="Your models"
      setting="local-models"
      id="local-models"
      near={
        <>
          {disk > 0 && <span className="mdp-q">{gb(disk)} on disk</span>}
          {list && (
            <button type="button" className="mdp-ghost" title="Look for models again" aria-label="Look for models again" onClick={() => void load(true)}>
              <Icon name="refresh" size={14} />
            </button>
          )}
        </>
      }
    >
      <div className="mdp-card" role="list" aria-label="Your models" aria-busy={!list || undefined}>
        {eng && !eng.llama && engineCard("llama")}
        {eng?.mlxInstall && !eng.mlx && rows.some((r) => r.format === "mlx") && engineCard("mlx")}
        {!list && <SkeletonRows rows={3} />}
        {downloads.map((d) => (
          <DownloadRow key={d.id} identity={identity} d={d} onChange={() => void load(true)} />
        ))}
        {shown.map(row)}
        {rows.length > shown.length && (
          <button type="button" className="mdp-add" onClick={() => setAll(true)}>
            Show {rows.length - shown.length} more
          </button>
        )}
        {list && !rows.length && !downloads.length && <EmptyState bare icon={<Icon name="box" size={18} />} title="No models here yet" text="Get one below. Models you have in LM Studio, Ollama or the Hugging Face folder show here by themselves." />}
      </div>
      {optsFor && <StartOptionsDialog identity={identity} row={optsFor} onClose={() => setOptsFor(null)} onStart={(r) => void start(r)} />}
      {ctxFor && (
        <SetDialog open onOpenChange={(o) => !o && setCtxFor(null)} title={`Context · ${ctxFor.name}`}>
          <OwnContext identity={identity} id={ctxFor.ownId!} name={own.find((m) => m.id === ctxFor.ownId)?.model ?? ctxFor.name} others={own.filter((o) => o.id !== ctxFor.ownId && o.local).map((o) => ({ id: o.id, name: o.name }))} />
        </SetDialog>
      )}
      {confirmUI}
    </Part>
  );
}

function DownloadRow({ identity, d, onChange }: { identity: Identity; d: Download; onChange: () => void }) {
  const [err, setErr] = useState("");
  const pct = d.total ? Math.min(100, Math.floor((d.done / d.total) * 100)) : 0;
  const go = (m: string, body: unknown) => void runnerCall(identity, m, body).then(() => (setErr(""), onChange()), (e) => (setErr(machineError(e)), onChange()));
  const why = err || (d.phase === "failed" ? d.error || "The download stopped." : "");
  const name = repoName(d.repo);
  const left = timeLeft(d.done, d.total, d.speed);
  return (
    <div role="listitem" className="mdp-item" data-phase={d.phase} aria-label={`${name}, downloading`}>
      <div className="mdp-tr mdp-lm">
        <Tile>
          <ModelMark name={d.repo} />
        </Tile>
        <span className="mdp-nn" title={d.name}>
          <b>
            <span className="mdp-cut">{name}</span>
          </b>
          <small>
            {gb1(d.done)} of {gb1(d.total)}
          </small>
        </span>
        <span className="mdp-dl">
          <span className="mdp-pbar" data-off={d.phase !== "downloading" || undefined} role="progressbar" aria-label={`${name} download`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${Math.max(1, pct)}%` }} />
          </span>
          {why ? (
            <small className="mdp-red" role="alert" title={why}>{why}</small>
          ) : (
            <small>{d.phase === "paused" ? `Stopped at ${pct}%` : [d.speed ? `${gb(d.speed)} a second` : "Starting…", left, d.parts ? `part ${d.part} of ${d.parts}` : ""].filter(Boolean).join(" · ")}</small>
          )}
        </span>
        {d.phase === "downloading" ? (
          <>
            <button type="button" className="btn small" aria-label={`Cancel ${name}`} onClick={() => go("models.local.hf.cancel", { id: d.id })}>
              Cancel
            </button>
            {/* The other rows' menu button's room, so the buttons stand in one line. */}
            <span className="mdp-menu-room" aria-hidden />
          </>
        ) : (
          <>
            <button type="button" className="btn small" aria-label={`Resume ${name}`} onClick={() => go("models.local.hf.download", { repo: d.repo, file: d.file })}>
              Resume
            </button>
            <button type="button" className="icon-btn tiny" title="Discard what was downloaded" aria-label={`Discard ${name}`} onClick={() => go("models.local.hf.discard", { id: d.id })}>
              <Icon name="x" size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
