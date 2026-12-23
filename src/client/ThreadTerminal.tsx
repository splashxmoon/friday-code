import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/affect/button";
import { runnableQueue } from "../held.js";
import { pendingFor, runOf, type SessionState } from "../session/projection.js";
import type { SessionEvent } from "../types.js";
import { agentNameFor } from "./agent-name.js";
import { onScreenDrop, screenApi } from "./remoteTerminal.js";
import { FindBar, themeFrom } from "./Terminal.js";
import { showTerminal, terminalShown } from "./thread-terminal.js";
import type { Send } from "./useSession.js";
import { onWoke } from "./wake.js";

/**
 * The thread's coding tool in its own terminal, in the chat's place (Arun, 2026-12-22). It opens once nothing else has the
 * conversation, so never during a turn: until then this says so, with the one button that stops the turn. Left for Chat, it is
 * closed once its tool is idle, which is how what was sent to the thread meanwhile gets its turn (engine/lane-terminal.ts).
 */
export default function ThreadTerminal({ sid, invite, lane, state, events, send, slot }: { sid: string; invite: string; lane: string; state: SessionState; events: SessionEvent[]; send: Send; /** Beside the switch, for the one line it may have to say. */ slot: HTMLElement | null }) {
  const open = !!state.terminals?.[lane];
  const online = !!state.engines[lane]?.online;
  const running = runOf(state, lane).status === "running";
  const name = agentNameFor(state, lane);
  const typed = new Set(events.flatMap((e) => (e.body.type === "instruction" && e.body.term !== undefined ? [e.seq] : [])));
  const waiting = runnableQueue(events, lane, pendingFor(state, lane)).filter((q) => !typed.has(q)).length;
  const [err, setErr] = useState("");
  const [n, again] = useState(0);
  const [stopping, setStopping] = useState(false);
  if (stopping && !running) setStopping(false);

  const ask = (on: boolean) =>
    fetch(`/api/sessions/${sid}/terminal?invite=${encodeURIComponent(invite)}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, open: on }) })
      .then((r) => r.json() as Promise<{ ok?: true; busy?: true; error?: string }>)
      .catch(() => ({ error: "Friday didn't answer." }) as { ok?: true; busy?: true; error?: string });

  // When it was last asked for, while nothing has come of it.
  const asked = useRef(0);
  // A key was pressed in it since: it closing is the person's /exit, however soon.
  const used = useRef(false);
  const wasOpen = useRef(open);
  const quit = events.findLast((e) => (e.lane ?? "main") === lane && e.body.type === "lane.terminal");
  const quitSeq = quit?.body.type === "lane.terminal" && quit.body.quit ? quit.seq : 0;
  const knew = useRef(quitSeq);
  const free = online && !running && !err;
  useEffect(() => {
    // It quit by itself (/exit): the chat again. Straight after it was asked for, that is it not starting, and said.
    if (quitSeq && quitSeq !== knew.current) {
      knew.current = quitSeq;
      wasOpen.current = open;
      if (!used.current && Date.now() - asked.current < 4_000) return setErr(`${name} closed as soon as it was opened.`);
      return showTerminal(sid, lane, false);
    }
    if (wasOpen.current && !open) asked.current = 0;
    wasOpen.current = open;
    // Asked for whenever nothing has the conversation: as the view is opened, and again after a turn it was given up for. One
    // already open is asked for too, once: it may be on its way out (Chat pressed during a turn there, then Terminal again).
    if (open ? asked.current : !free) return;
    let gone = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    asked.current = Date.now();
    used.current = false;
    void ask(true).then((r) => {
      if (gone || r.ok) return;
      // Something took the conversation first (a message let in, its tool still letting go): asked again in a moment.
      if (r.busy) retry = setTimeout(() => again((x) => x + 1), 700);
      else setErr(r.error ?? "It couldn't be opened.");
    });
    return () => void ((gone = true), clearTimeout(retry));
  }, [open, free, quitSeq, n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back to Chat: given back once its tool is idle. Only for that, not as the thread is put away: it stays open then, for a while,
  // and is closed by its runner when nobody has come back to it (lane-screen.ts).
  useEffect(() => () => void setTimeout(() => terminalShown(sid, lane) || void ask(false)), [sid, lane]); // eslint-disable-line react-hooks/exhaustive-deps

  if (open)
    return (
      <div className="tt" onKeyDownCapture={() => void (used.current = true)}>
        <Screen id={`screen:${sid}|${lane}`} label={`${name}'s terminal`} name={name} onBack={() => showTerminal(sid, lane, false)} />
        {/* A message waits for the turn there to end, or for what is half typed in it: said beside the switch, with the way to let it in. */}
        {slot && waiting > 0 && createPortal(
          <>
            <span role="status">{waiting === 1 ? "1 message waiting" : `${waiting} messages waiting`}{running ? " for this turn to end" : ""}</span>
            {!running && <Button size="sm" variant="ghost" onClick={() => void ask(false)}>Run now</Button>}
          </>,
          slot,
        )}
      </div>
    );
  const asks = running && !!state.approvals[lane]?.live;
  return (
    <div className="tt tt-wait" role="status">
      {err ? (
        <>
          <p>{err}</p>
          <span className="tt-acts">
            <Button size="sm" variant="secondary" onClick={() => setErr("")}>Try again</Button>
            <Button size="sm" variant="ghost" onClick={() => showTerminal(sid, lane, false)}>Back to chat</Button>
          </span>
        </>
      ) : running ? (
        <>
          <p>{asks ? `${name} is waiting for your answer in Chat. The terminal opens when this turn ends.` : "The terminal opens when this turn ends."}</p>
          <Button size="sm" variant="secondary" disabled={stopping} onClick={() => (setStopping(true), void send({ type: "run.pause", ...(lane !== "main" ? { lane } : {}) }).then((r) => r.ok || setStopping(false)))}>
            {stopping ? "Stopping…" : "Stop and open now"}
          </Button>
        </>
      ) : (
        <p>{online ? `Opening ${name}…` : `Waiting for ${name} to connect…`}</p>
      )}
    </div>
  );
}

/** The terminal itself, drawn from this Friday's own process, whichever window it is in. */
function Screen({ id, label, name, onBack }: { id: string; label: string; name: string; onBack: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  // Nothing on it yet: said, rather than a blank pane. "slow" once it has had long enough to draw its first screen (Arun,
  // 2026-12-22: "terminal is broken as well", a pane left empty with no word of why).
  const [blank, setBlank] = useState<"opening" | "slow" | null>("opening");
  const [round, setRound] = useState(0);
  const termRef = useRef<import("@xterm/xterm").Terminal | null>(null);
  const [finding, setFinding] = useState(false);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const api = screenApi();
    let dead = false;
    const stop: (() => void)[] = [];
    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      if (dead) return;
      const theme = () => themeFrom(el, "var(--bg)");
      const term = new Terminal({
        fontFamily: '"Geist Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
        fontSize: 13,
        cursorBlink: true,
        scrollback: 10_000,
        scrollSensitivity: 3,
        fastScrollSensitivity: 12,
        // Grey and colour the tool chose for a dark screen stay readable on a light one.
        minimumContrastRatio: 4.5,
        theme: theme(),
        linkHandler: { activate: (_e, uri) => void (/^https?:/i.test(uri) && window.open(uri, "_blank", "noopener")) },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(el);
      fit.fit();
      term.textarea?.setAttribute("aria-label", label);
      termRef.current = term;
      stop.push(() => ((termRef.current = null), term.dispose()));
      const scrollable = () => (el.dataset.scrollable = term.buffer.active.type === "normal" && term.buffer.active.length > term.rows ? "1" : "0");
      scrollable();
      for (const d of [term.buffer.onBufferChange(scrollable), term.onWriteParsed(scrollable), term.onResize(scrollable)]) stop.push(() => d.dispose());
      const mac = /Mac/.test(navigator.platform);
      term.attachCustomKeyEventHandler((e) => {
        if (e.type === "keydown" && e.key.toLowerCase() === "f" && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && e.shiftKey)) {
          e.preventDefault();
          setFinding(true);
          return false;
        }
        // ⇧↵ is a new line, as in Friday's own box: a terminal sends it as ↵ unless told (what Claude Code's /terminal-setup does).
        if (e.key === "Enter" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          if (e.type === "keydown") api.write(id, "\x1b\r");
          return false;
        }
        return true;
      });
      term.onData((d) => api.write(id, d));
      const size = () => {
        if (!el.clientWidth) return;
        fit.fit();
        api.resize(id, term.cols, term.rows);
      };
      const ro = new ResizeObserver(size);
      ro.observe(el);
      stop.push(() => ro.disconnect());
      stop.push(onWoke(() => (size(), term.refresh(0, term.rows - 1))));
      const watch = new MutationObserver(() => (term.options.theme = theme()));
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
      stop.push(() => watch.disconnect());

      // What it already showed comes first, then what it prints from here on; the same after a drop (sleep, Friday restarting).
      let drawn = false;
      const early: string[] = [];
      let shown = false;
      const show = () => void (shown || ((shown = true), clearTimeout(slow), setBlank(null)));
      const slow = setTimeout(() => shown || setBlank("slow"), 12_000);
      stop.push(() => clearTimeout(slow));
      stop.push(api.onData((which, d) => which === id && d && void (show(), drawn ? term.write(d) : early.push(d))));
      let retry: ReturnType<typeof setTimeout> | undefined;
      const attach = async () => {
        drawn = false;
        early.length = 0;
        const r = await api.start({ id, cols: term.cols, rows: term.rows });
        if (dead) return;
        if (!r.ok) return void (setLost(true), (retry = setTimeout(() => void attach(), 1_500)));
        setLost(false);
        term.reset();
        if (r.replay) (term.write(r.replay), show());
        for (const d of early) term.write(d);
        drawn = true;
        size();
      };
      stop.push(onScreenDrop(() => (setLost(true), clearTimeout(retry), (retry = setTimeout(() => void attach(), 500)))));
      stop.push(() => clearTimeout(retry));
      await attach();
      if (!dead) term.focus();
    })();
    return () => {
      dead = true;
      for (const f of stop) f();
      // This page isn't drawing it any more. The tool itself goes on: its runner closes it once nobody has it open.
      api.kill(id);
    };
  }, [id, label, round]);
  return (
    <>
      {blank && !lost && (
        <div className="tt-blank" role="status">
          {blank === "opening" ? (
            <p>Opening {name}…</p>
          ) : (
            <>
              <p>{name} hasn't drawn anything yet.</p>
              <span className="tt-acts">
                <Button size="sm" variant="secondary" onClick={() => (setBlank("opening"), setRound((x) => x + 1))}>Try again</Button>
                <Button size="sm" variant="ghost" onClick={onBack}>Back to chat</Button>
              </span>
            </>
          )}
        </div>
      )}
      {finding && <FindBar term={termRef} onClose={() => (setFinding(false), termRef.current?.focus())} />}
      {lost && <p className="error small term-shell-err" role="status">Reconnecting to the terminal…</p>}
      <div ref={host} className="tt-host" />
    </>
  );
}
