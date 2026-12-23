/**
 * Motion, in the right panel: how something comes in, what it does under the pointer and as it is pressed, what it does over and over,
 * and how it changes from state to state. Each is a row that opens a card with all there is to it, and a button plays just that on the
 * board. What each comes to as CSS is worked out in design-motion.ts.
 */
import "./inspect-motion.css";
import { memo, useCallback, useMemo, type ReactNode } from "react";
import { PlayIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Switch } from "@/components/affect/switch";
import { ToggleGroup } from "@/components/affect/toggle-group";
import { Tooltip } from "@/components/affect/tooltip";
import { STATE_NAMES, type DesignMotion, type DNode } from "../../design-model.js";
import { easeCss, MOVES, moveOf, namedMove, partOfMotion, restTiming, saysTransition, type FullPart, type Move, type MotionLoop, type PartName, type Timing } from "../../design-motion.js";
import { nodeIn, setMotion } from "../../design-ops.js";
import { useDesk, useScrub, type Desk, type Target } from "./inspect-desk.js";
import { ChoiceRow, Entry, NumberRow, Pair, Row, Section, useLatest, type Choice } from "./inspect-fields.js";
import { PaceRows, paceFor, useCalm } from "./inspect-pace.js";
import { Opener } from "./inspect-stack.js";
import { CHANGES, NO_TRANSITION, readChanges, readTransition, writeChanges, writeTransition, type Layer } from "./inspect-transition.js";
import { num, shared } from "./inspect-values.js";
import { canPlay, playOf, type PlayPart } from "./motion-play.js";

/** Read from what it really does, so the words never say another number than the design. */
const share = (m: Move) => `${num(Math.abs(m.scale! - 1) * 100, 0)}%`;
const NAMES: Record<PartName, Record<string, string>> = {
  enter: { fade: "Fade in", rise: "Rise", pop: "Pop", slide: "Slide in", blur: "Come into focus" },
  hover: { lift: `Lift ${Math.abs(MOVES.hover.lift.y as number)} px`, grow: `Grow ${share(MOVES.hover.grow)}`, tilt: "Tilt", glow: "Glow" },
  press: { sink: "Sink", shrink: `Shrink ${share(MOVES.press.shrink)}`, bounce: "Bounce" },
  loop: { pulse: "Pulse", blink: "Blink", float: "Float", spin: "Spin", slide: "Slide by" },
};
const ROWS: Record<PartName, string> = { enter: "On appear", hover: "On hover", press: "On press", loop: "Repeats" };
/** A move in a few words: its name, or what it does. */
export function sayMove(name: PartName, m: Move): string {
  const known = namedMove(name, m);
  if (known) return NAMES[name][known]!;
  const does = [m.opacity !== undefined && "fades", (m.x || m.y) && "moves", m.scale !== undefined && "scales", m.rotate && "turns", m.blur && "blurs", m.glow && "glows"].filter(Boolean).join(", ");
  return does ? does[0]!.toUpperCase() + does.slice(1) : "None";
}
/** What the motion of an element does in a state, for the States tab. */
export const saysMotion = (m: DesignMotion | undefined, name: "hover" | "press"): string | undefined => ((p) => (p ? sayMove(name, p) : undefined))(partOfMotion(m, name));

// ── Changing it ──

const shownKids = (n: DNode) => n.children.filter((c) => c.tag !== "#text" && !c.hidden).length;
/** A part as it plays: under the pointer an element's own transition is what times it, unless the move says. */
function partNow(n: DNode, name: PartName): FullPart | null {
  const p = partOfMotion(n.motion, name);
  if (!p || name === "enter" || name === "loop" || !saysTransition(n.style)) return p;
  const [said, base] = [n.motion![name], readTransition(n.style)?.[0]];
  const own: Timing = typeof said === "object" ? said : {};
  return base ? { ...p, ms: own.ms ?? base.ms, delay: own.delay ?? base.delay, ease: own.ease ?? base.ease } : p;
}
/** A motion with one of its parts changed; the time is the motion's own while no other part shares it. */
function withPart(n: DNode, name: PartName, patch: MotionLoop): DesignMotion {
  const m: DesignMotion = n.motion ?? { ms: 240 };
  const was = m[name];
  const part: MotionLoop = { ...(typeof was === "string" ? (MOVES[name] as Record<string, MotionLoop>)[was] : was), ...patch };
  const next: DesignMotion = { ...m, [name]: part };
  const alone = (["enter", "hover", "press"] as const).every((k) => k === name || !m[k]);
  if (name !== "loop" && alone && !saysTransition(n.style) && part.ms !== undefined && part.ms >= 50 && part.ms <= 3000) (next.ms = part.ms), delete part.ms;
  if (name === "enter" && "delay" in patch) (next.delay = part.delay || undefined), delete part.delay;
  return next;
}
const everyone = (desk: Desk, label: string, fn: (n: DNode) => DesignMotion | null, merge?: string) =>
  desk.edit(label, (doc) => desk.target().nodes.reduce((d, { id }) => ((n) => (n ? setMotion(d, [id], fn(n)) : d))(nodeIn(d, id)), doc), merge);
/** Shows it on the board, once what was just changed has got there. */
const show = (desk: Desk, part?: PlayPart, wait = 0) => {
  const go = () => {
    const { board, playing } = desk.ed();
    const play = playOf(desk.target().nodes, part);
    if (play && (!wait || !playing)) board?.play?.(play);
  };
  if (wait) window.setTimeout(go, wait);
  else go();
};
/** What is picked by name is shown at once. */
const SOON = 140;

// ── One move's card ──

/** Pixels, or a share of itself: "12", "-50%". */
const FarField = memo(function FarField({ label, mark, value, mixed, save }: { label: string; mark: string; value: number | string; mixed: boolean; save: (v: number | string | undefined, merge?: string) => void }) {
  const [n, unit] = typeof value === "string" ? [parseFloat(value), "%"] : [value, ""];
  const as = (to: number, u: string) => (u ? `${num(to, 1)}%` : Math.round(to * 100) / 100);
  const scrub = useScrub({ from: () => n, step: 1, min: -5000, max: 5000, to: (to) => save(as(to, unit)) });
  const read = useCallback((t: string) => (/^\s*-?\d*\.?\d+\s*(px|%)?\s*$/i.test(t) ? t.trim().replace(/\s|px/gi, "") : null), []);
  const put = useLatest((v: string) => save(!v ? undefined : v.endsWith("%") ? v : Number(v)));
  const nudge = useLatest((by: number, typed: string | null) => ((t) => save(as(parseFloat(t) + by, t.endsWith("%") ? "%" : ""), `far-${mark}`))(typed ?? `${n}${unit}`));
  return (
    <div className="dz-field">
      <Entry
        label={label}
        text={mixed ? "" : `${num(n, 1)}${unit}`}
        quiet={!n}
        mixed={mixed}
        prefix={
          <span className="dz-mark" {...scrub}>
            {mark}
          </span>
        }
        read={read}
        save={put}
        nudge={nudge}
      />
    </div>
  );
});

const PlayRow = ({ name, part, end }: { name: string; part: PlayPart; end?: ReactNode }) => {
  const desk = useDesk();
  const calm = useCalm();
  return (
    <div className="dzi-play">
      <Tooltip content="Your computer asks for less motion" disabled={!calm}>
        <Button variant="secondary" size="sm" disabled={calm} aria-label={`Play ${name.toLowerCase()}`} icon={<PlayIcon size={13} strokeWidth={1.75} />} onClick={() => show(desk, part)}>
          Play
        </Button>
      </Tooltip>
      {end}
    </div>
  );
};

const STARTS: Choice[] = [
  { value: "now", label: "At once" },
  { value: "view", label: "In view" },
];
const TOGETHER: Choice[] = [
  { value: "all", label: "Together" },
  { value: "each", label: "In turn" },
];
const HOW_OFTEN: Choice[] = [
  { value: "ever", label: "For ever" },
  { value: "times", label: "A few" },
];
function PartCard({ name, nodes }: { name: PartName; nodes: readonly DNode[] }) {
  const desk = useDesk();
  const row = ROWS[name];
  const all = nodes.map((n) => partNow(n, name));
  const any = all.some(Boolean);
  const of = <T,>(read: (p: FullPart | null) => T) => shared(all.map(read));
  const known = of((p) => (p ? (namedMove(name, p) ?? "own") : "none"));
  const put = useLatest((label: string, patch: MotionLoop, merge?: string) => everyone(desk, `${row}: ${label.toLowerCase()}`, (n) => withPart(n, name, patch), merge && `${name}-${merge}`));
  const items = useMemo(() => [{ value: "none", label: "None" }, ...Object.entries(NAMES[name]).map(([value, label]) => ({ value, label }))], [name]);
  const pick = (v: string | null) => {
    if (v === known.value || (!v && known.value === "none")) return;
    everyone(desk, row, (n) => {
      if (!v || v === "none") return n.motion ? { ...n.motion, [name]: undefined, ...(name === "enter" ? { view: undefined, each: undefined, delay: undefined } : {}) } : null;
      // The time and the pace stay as they were set; only the move is another. What repeats has a pace that suits it.
      const was = n.motion?.[name];
      const kept = name !== "loop" && typeof was === "object" ? Object.fromEntries((["ms", "delay", "ease"] as const).flatMap((k) => (was[k] === undefined ? [] : [[k, was[k]]]))) : {};
      return { ...(n.motion ?? { ms: 240 }), [name]: { ...(MOVES[name] as Record<string, MotionLoop>)[v], ...kept } };
    });
    if (v && v !== "none") show(desk, name, SOON);
  };
  const timed = useLatest((label: string, t: Timing, merge?: string) => (put(label, t, merge), merge || show(desk, name, SOON)));
  const number = (label: string, key: "opacity" | "scale" | "rotate" | "blur" | "glow", o: { unit: string; min?: number; max: number; by?: number; plain: number; step?: number }) => {
    const { value, mixed } = of((p) => (p?.[key] === undefined ? undefined : Math.round(p[key]! * (o.by ?? 1) * 100) / 100));
    return <NumberRow label={label} value={value ?? o.plain} quiet={value === undefined && !mixed} mixed={mixed} unit={o.unit} min={o.min} max={o.max} step={o.step} save={(n, merge) => put(label, { [key]: n === null ? undefined : n / (o.by ?? 1) }, merge)} />;
  };
  const [x, y, ms, delay, ease, back, times] = [of((p) => p?.x ?? 0), of((p) => p?.y ?? 0), of((p) => p?.ms ?? 240), of((p) => p?.delay ?? 0), of((p) => p?.ease ?? "linear"), of((p) => !!p?.back), of((p) => p?.times ?? 0)];
  const [view, each] = [shared(nodes.map((n) => !!n.motion?.view)), shared(nodes.map((n) => n.motion?.each ?? 0))];
  const whole = (label: string, patch: Partial<DesignMotion>, merge?: string) => everyone(desk, `${row}: ${label.toLowerCase()}`, (n) => (n.motion ? { ...n.motion, ...patch } : null), merge && `${name}-${merge}`);
  const long = name === "loop" ? 60_000 : 10_000;
  return (
    <>
      <div className="dzi-moves">
        <ToggleGroup type="single" size="sm" aria-label={name === "enter" ? "Starts from" : row} items={items} value={known.mixed ? null : (known.value ?? null)} onChange={pick} />
      </div>
      {any && (
        <>
          <Row label="Moves">
            <Pair>
              <FarField label="Moves across" mark="X" value={x.value ?? 0} mixed={x.mixed} save={(v, merge) => put("Moves across", { x: v }, merge)} />
              <FarField label="Moves down" mark="Y" value={y.value ?? 0} mixed={y.mixed} save={(v, merge) => put("Moves down", { y: v }, merge)} />
            </Pair>
          </Row>
          {number("Scale", "scale", { unit: "%", max: 1000, by: 100, plain: 100 })}
          {number("Turn", "rotate", { unit: "°", min: -3600, max: 3600, plain: 0 })}
          {number("Opacity", "opacity", { unit: "%", max: 100, by: 100, plain: 100 })}
          {number("Blur", "blur", { unit: "px", max: 200, plain: 0 })}
          {(name === "hover" || all.some((p) => p?.glow)) && number("Glow", "glow", { unit: "px", max: 200, plain: 0 })}
          <hr className="dzi-rule" />
          <NumberRow label={name === "loop" ? "Every" : "Takes"} name={name === "loop" ? "How often" : "How long it takes"} value={ms.value ?? 240} mixed={ms.mixed} unit="ms" min={10} max={long} step={10} save={(n, merge) => put("How long", n === null ? { ms: undefined } : paceFor(ease.value ?? "", n), merge)} />
          <NumberRow label="Waits" name="Wait before it starts" value={delay.value ?? 0} mixed={delay.mixed} unit="ms" max={5000} step={10} save={(n, merge) => put("Wait", { delay: n || undefined }, merge)} />
          <PaceRows ms={ms.value ?? 240} ease={ease.value ?? "linear"} mixed={ease.mixed} put={timed} />
          {name === "enter" && (
            <>
              <ChoiceRow label="Starts" value={view.mixed ? "" : view.value ? "view" : "now"} choices={STARTS} pick={(v) => whole("Starts", { view: v === "view" || undefined })} />
              {nodes.every((n) => shownKids(n) > 1) && <ChoiceRow label="Comes" name="Comes in" value={each.mixed ? "" : each.value ? "each" : "all"} choices={TOGETHER} pick={(v) => (whole("One by one", { each: v === "each" ? 60 : undefined }), show(desk, name, SOON))} />}
              {(each.mixed || !!each.value) && <NumberRow label="Gap" name="Gap between them" value={each.value ?? 60} mixed={each.mixed} unit="ms" min={5} max={5000} step={5} save={(n, merge) => whole("Gap", { each: n ?? 60 }, merge)} />}
            </>
          )}
          {name === "loop" && (
            <>
              <ChoiceRow label="Goes on" value={times.mixed ? "" : times.value ? "times" : "ever"} choices={HOW_OFTEN} pick={(v) => put("Goes on", { times: v === "times" ? 3 : undefined })} />
              {(times.mixed || !!times.value) && <NumberRow label="Times" value={times.value ?? 3} mixed={times.mixed} min={1} max={1000} save={(n, merge) => put("Times", { times: n ?? 3 }, merge)} />}
              <Row label="And back">
                <Switch size="sm" aria-label="Back and forth" checked={!!back.value} onChange={(e) => put("Back and forth", { back: e.target.checked || undefined })} />
              </Row>
            </>
          )}
          <PlayRow name={row} part={name} />
        </>
      )}
    </>
  );
}

// ── From state to state ──

const NOW = { prop: "all" } as const;
const layersOf = (n: DNode): Layer[] | null => (saysTransition(n.style) ? readTransition(n.style) : [{ ...NOW, ...restTiming(n.motion) }]);
const hasStates = (n: DNode) => !!n.motion?.hover || !!n.motion?.press || STATE_NAMES.some((s) => Object.keys(n.states?.[s] ?? {}).length);
const uneven = (l: readonly Layer[]) => l.some((x) => x.ms !== l[0]!.ms || x.delay !== l[0]!.delay || x.ease !== l[0]!.ease);
function sayChange(layers: Layer[] | null): string {
  if (!layers) return "Made in code";
  if (!layers.length || !layers.some((l) => l.ms || l.delay)) return "At once";
  const { on, rest } = readChanges(layers.map((l) => l.prop));
  const what = layers.some((l) => l.prop === "all") ? "All" : [...on.map((v) => CHANGES.find((c) => c.value === v)!.label), ...rest].join(", ");
  return `${what}, ${uneven(layers) ? "several paces" : `${num(layers[0]!.ms)} ms`}`;
}
function ChangeCard({ nodes }: { nodes: readonly DNode[] }) {
  const desk = useDesk();
  const all = nodes.map((n) => layersOf(n));
  const first = all[0]?.[0] ?? { ...NOW, ms: 0, delay: 0, ease: "ease" };
  const props = shared(all.map((l) => (!l || !l.length || l.some((x) => x.prop === "all") ? "all" : l.map((x) => x.prop).join())));
  const { on, rest } = readChanges(props.value === "all" ? [] : (props.value ?? "").split(",").filter(Boolean));
  const of = <T,>(read: (l: Layer) => T) => ((s) => ({ ...s, mixed: s.mixed || all.some((l) => !!l && l.length > 1 && uneven(l) && l.some((x) => read(x) !== read(l[0]!))) }))(shared(all.map((l) => read(l?.[0] ?? first))));
  const put = useLatest((label: string, to: Timing & { props?: readonly string[] }, merge?: string) =>
    desk.change(label, (n) => {
      const was = layersOf(nodeIn(desk.ed().doc, n.id) ?? n) ?? [];
      const now = was[0] ?? { ...NOW, ms: 0, delay: 0, ease: "ease" };
      return writeTransition(to.props ?? was.map((l) => l.prop), { ms: to.ms ?? now.ms, delay: to.delay ?? now.delay, ease: easeCss(to.ease ?? now.ease) });
    }, { merge: merge && `change-${merge}` }),
  );
  const [ms, delay, ease] = [of((l) => l.ms), of((l) => l.delay), of((l) => l.ease)];
  return (
    <>
      <div className="dzi-moves">
        <ToggleGroup
          type="multiple"
          size="sm"
          aria-label="What moves as it changes"
          items={[{ value: "all", label: "All" }, ...CHANGES]}
          value={props.mixed ? [] : props.value === "all" ? ["all"] : on}
          onChange={(v) => {
            const next = v.filter((x) => x !== "all");
            const everything = !next.length || (v.includes("all") && props.value !== "all");
            put("What moves", { props: everything ? ["all"] : writeChanges(next, rest) });
          }}
        />
      </div>
      <NumberRow label="Takes" name="How long a change takes" value={ms.value ?? 0} mixed={ms.mixed} unit="ms" max={10_000} step={10} save={(n, merge) => put("How long a change takes", { ms: n ?? 160 }, merge)} />
      <NumberRow label="Waits" name="Wait before it changes" value={delay.value ?? 0} mixed={delay.mixed} unit="ms" min={-5000} max={5000} step={10} save={(n, merge) => put("Wait before a change", { delay: n ?? 0 }, merge)} />
      <PaceRows ms={ms.value ?? 160} ease={ease.value ?? "ease"} mixed={ease.mixed} put={put} />
      <PlayRow
        name="changes"
        part="change"
        end={
          nodes.some((n) => saysTransition(n.style)) && (
            <Tooltip content="Back to how it goes by itself">
              <IconButton size="sm" title="" label="Reset changes" icon={<RotateCcwIcon size={14} strokeWidth={1.6} />} onClick={() => desk.change("Changes reset", NO_TRANSITION)} />
            </Tooltip>
          )
        }
      />
    </>
  );
}

// ── The section ──

const PARTS: readonly PartName[] = ["enter", "hover", "press", "loop"];
const PlayAll = memo(function PlayAll() {
  const desk = useDesk();
  const calm = useCalm();
  return (
    <Tooltip content={calm ? "Your computer asks for less motion" : "Play"}>
      <IconButton size="sm" title="" label="Play its motion" disabled={calm} icon={<PlayIcon size={14} strokeWidth={1.7} />} onClick={() => show(desk)} />
    </Tooltip>
  );
});
/** All that the section shows of an element, so that anything else changed about it leaves the section as it is. */
const seen = (n: DNode) => [n.id, hasStates(n), shownKids(n) > 1, ...Object.entries(n.style).flatMap(([k, v]) => (k.startsWith("transition") ? [k, v] : []))].join();

export const MotionSection = memo(
  function MotionSection({ target }: { target: Target }) {
    const { nodes } = target;
    const changes = nodes.some((n) => hasStates(n) || saysTransition(n.style));
    const change = shared(nodes.map((n) => sayChange(layersOf(n))));
    return (
      <Section title="Motion" add={nodes.some(canPlay) && <PlayAll />}>
        {PARTS.map((name) => {
          const text = shared(nodes.map((n) => ((p) => (p ? sayMove(name, p) : "None"))(partOfMotion(n.motion, name))));
          return (
            <Row key={name} label={ROWS[name]}>
              <Opener label={ROWS[name]} text={text.mixed ? "Mixed" : (text.value ?? "None")} quiet={text.mixed || text.value === "None"}>
                {() => <PartCard name={name} nodes={nodes} />}
              </Opener>
            </Row>
          );
        })}
        {changes && (
          <Row label="Changes">
            <Opener label="Changes" text={change.mixed ? "Mixed" : (change.value ?? "")} quiet={!nodes.some((n) => saysTransition(n.style))}>
              {() => <ChangeCard nodes={nodes} />}
            </Opener>
          </Row>
        )}
      </Section>
    );
  },
  (x, y) => x.target.nodes.length === y.target.nodes.length && x.target.nodes.every((n, i) => ((m) => n === m || (n.motion === m.motion && seen(n) === seen(m)))(y.target.nodes[i]!)),
);
