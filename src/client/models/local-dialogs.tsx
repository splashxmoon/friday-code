import { useEffect, useRef, useState } from "react";
import type { LocalRow } from "../../runner/local-launch.js";
import type { StartOptions } from "../../runner/local-plan.js";
import { machineError } from "../GitHubConnect.js";
import { Button, Choice, Input } from "../settings-kit.js";
import { SetDialog } from "../settings/kit.js";
import type { Identity } from "../storage.js";
import { ctxWords, ram } from "./bits.js";
import { runnerCall } from "./local-list.js";

/** A model's log, the newest at the bottom, read as it grows. */
export function LogView({ identity, id }: { identity: Identity; id: string }) {
  const [lines, setLines] = useState<string[]>([]);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    let live = true;
    let total = 0;
    const look = async () => {
      const r = await runnerCall<{ lines: string[]; total: number }>(identity, "models.local.log", { id, after: total }).catch(() => null);
      if (!live || !r) return;
      if (r.total < total) setLines([]);
      total = r.total;
      if (r.lines.length) setLines((l) => [...l, ...r.lines].slice(-600));
    };
    void look();
    const t = setInterval(look, 1000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length]);
  return (
    <pre ref={box} className="lm-log" aria-label="Log" tabIndex={0}>
      {lines.join("\n") || "Nothing logged yet."}
    </pre>
  );
}

type OptionsInfo = { saved: StartOptions; suggested: { ctx: number; port: number; threads: number }; memory: number; budget: number; taken: number; trained?: number; warning?: string; most: number };
const CTX_CHOICES = [4096, 8192, 16_384, 32_768, 65_536, 131_072];

/** Start options: context (suggested, with what it costs and a plain warning), GPU layers, port, threads, flash attention, flags. */
export function StartOptionsDialog({ identity, row, onClose, onStart }: { identity: Identity; row: LocalRow; onClose: () => void; onStart: (r: LocalRow) => void }) {
  const [info, setInfo] = useState<OptionsInfo | null>(null);
  const [ctx, setCtx] = useState("");
  const [gpu, setGpu] = useState("");
  const [port, setPort] = useState("");
  const [threads, setThreads] = useState("");
  const [flash, setFlash] = useState<"auto" | "on" | "off">("auto");
  const [extra, setExtra] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const first = useRef(true);
  const ctxN = Number(ctx.replace(/[,\s]/g, "")) || 0;
  useEffect(() => {
    const t = setTimeout(
      () =>
        void runnerCall<OptionsInfo>(identity, "models.local.options", { id: row.id, ...(ctxN ? { ctx: ctxN } : {}) }).then((i) => {
          setInfo(i);
          if (first.current) {
            first.current = false;
            setCtx(String(i.saved.ctx ?? i.suggested.ctx));
            setGpu(i.saved.gpuLayers !== undefined ? String(i.saved.gpuLayers) : "");
            setPort(i.saved.port ? String(i.saved.port) : "");
            setThreads(i.saved.threads ? String(i.saved.threads) : "");
            setFlash(i.saved.flash ?? "auto");
            setExtra(i.saved.extra ?? "");
          }
        }, (e) => setError(machineError(e))),
      first.current ? 0 : 250,
    );
    return () => clearTimeout(t);
  }, [ctxN]); // eslint-disable-line react-hooks/exhaustive-deps
  const opts = (): StartOptions => ({ ...(ctxN ? { ctx: ctxN } : {}), ...(gpu !== "" ? { gpuLayers: Number(gpu) } : {}), ...(port ? { port: Number(port) } : {}), ...(threads ? { threads: Number(threads) } : {}), flash, ...(extra.trim() ? { extra: extra.trim() } : {}) });
  const save = async (andStart: boolean) => {
    setSaving(true);
    setError("");
    try {
      await runnerCall(identity, "models.local.options.save", { id: row.id, opts: opts() });
      if (andStart) {
        if (row.phase === "running" || row.phase === "starting") await runnerCall(identity, "models.local.stop", { id: row.id });
        onStart(row);
      }
      onClose();
    } catch (e) {
      setError(machineError(e));
    } finally {
      setSaving(false);
    }
  };
  const running = row.phase === "running" || row.phase === "starting";
  return (
    <SetDialog open onOpenChange={(o) => !o && onClose()} title={`Start options · ${row.name}`} sub="Kept for this model. Leave a field empty for Friday's choice.">
      <div className="lm-opts">
        <label className="lm-field">
          <span className="lm-label">Context size</span>
          <span className="lm-ctl">
            <Input inputMode="numeric" value={ctx} onChange={(e) => setCtx(e.target.value)} aria-label="Context size in tokens" className="lm-num" />
            <span className="lm-chips">
              {CTX_CHOICES.filter((c) => !info?.trained || c <= info.trained).map((c) => (
                <button key={c} type="button" className="lm-chip" data-on={ctxN === c || undefined} onClick={() => setCtx(String(c))}>
                  {ctxWords(c)}
                </button>
              ))}
            </span>
          </span>
          <span className={`lm-hint ${info?.warning ? "lm-warn" : ""}`} role="status">
            {info ? (info.warning ?? `About ${ram(info.memory)} of the ${ram(info.budget - info.taken)} this computer has for models. Suggested: ${ctxWords(info.suggested.ctx)}.`) : "Working out what fits…"}
          </span>
        </label>
        <label className="lm-field">
          <span className="lm-label">GPU layers</span>
          <Input inputMode="numeric" value={gpu} placeholder="Auto (all)" onChange={(e) => setGpu(e.target.value.replace(/\D/g, ""))} className="lm-num" />
        </label>
        <label className="lm-field">
          <span className="lm-label">Port</span>
          <Input inputMode="numeric" value={port} placeholder={info ? `Auto (${info.suggested.port})` : "Auto"} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} className="lm-num" />
        </label>
        <label className="lm-field">
          <span className="lm-label">Threads</span>
          <Input inputMode="numeric" value={threads} placeholder="Auto" onChange={(e) => setThreads(e.target.value.replace(/\D/g, ""))} className="lm-num" />
        </label>
        <div className="lm-field">
          <span className="lm-label">Flash attention</span>
          <Choice value={flash} options={[["auto", "Auto"], ["on", "On"], ["off", "Off"]] as const} onChange={setFlash} label="Flash attention" />
        </div>
        <label className="lm-field lm-wide">
          <span className="lm-label">Extra flags</span>
          <Input value={extra} placeholder="--cache-type-k q8_0 --temp 0.6" onChange={(e) => setExtra(e.target.value)} className="font-mono" spellCheck={false} />
        </label>
        {error && <p className="error small">{error}</p>}
        <div className="lm-actions">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="outline" disabled={saving} onClick={() => void save(false)}>
            Save
          </Button>
          <Button disabled={saving} onClick={() => void save(true)}>
            {running ? "Save and restart" : "Save and start"}
          </Button>
        </div>
      </div>
    </SetDialog>
  );
}

