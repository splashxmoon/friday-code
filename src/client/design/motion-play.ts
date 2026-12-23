/**
 * Showing how one thing moves, once, on a board that is otherwise at rest: what the board has to play for it (board-script.ts), worked
 * out from the same words as the design's own rules, so what is shown here is what the design does.
 */
import { STATE_NAMES, type DNode, type StateName } from "../../design-model.js";
import { animsOf, frameName, lentTo, partOfMotion, restTiming, saysTransition, stateMove, timeCss, type Anim, type PartName } from "../../design-motion.js";
import { patchStyle } from "../../design-ops.js";
import type { Playing } from "./board-script.js";
import { readTransition } from "./inspect-transition.js";

/** One of its moves, or how it changes from state to state. */
export type PlayPart = PartName | "change";
/** The longest a thing that never ends is shown. */
const LONG = 6000;

const has = (n: DNode, s: StateName) => !!Object.keys(n.states?.[s] ?? {}).length || (s === "hover" ? !!n.motion?.hover : s === "pressed" && !!n.motion?.press);
/** Whether an element does anything there is to see. */
export const canPlay = (n: DNode): boolean => !!n.motion || STATE_NAMES.some((s) => has(n, s));

export function playOf(nodes: readonly DNode[], part?: PlayPart): Playing | null {
  const css: string[] = [];
  const on = new Set<string>();
  const steps: Playing["steps"] = [];
  let end = 0;
  const wants = (p: PlayPart) => !part || part === p;
  for (const n of nodes) {
    let t = 0;
    const runs = (id: string, anims: Anim[], extra = "") => {
      if (!anims.length && !extra) return;
      on.add(id);
      css.push(`.dz-world [data-d="${id}"][data-now] { ${anims.length ? `animation: ${anims.map((a) => `${frameName(a)} ${a.how}`).join(", ")} !important; ` : ""}${extra}}`);
    };
    const m = n.motion;
    const enter = wants("enter") ? partOfMotion(m, "enter") : null;
    const loop = wants("loop") ? partOfMotion(m, "loop") : null;
    if (enter && m?.each)
      for (const { node, lent } of lentTo(n) ?? []) {
        const own = lent ?? partOfMotion(node.motion, "enter");
        if (!own) continue;
        runs(node.id, animsOf(node.motion && !lent ? { ...node.motion, loop: undefined } : undefined, node.style, lent));
        t = Math.max(t, own.delay + own.ms);
      }
    else if (enter) t = enter.delay + enter.ms;
    let rounds = 0;
    if (loop) {
      const once = loop.ms * (loop.back ? 2 : 1);
      rounds = Math.min(loop.times ?? Infinity, Math.max(1, Math.min(3, Math.ceil(2400 / once))));
      t = Math.min(t + loop.delay + rounds * once, t + loop.delay + LONG);
    }
    const anims = m ? animsOf({ ...m, enter: enter ? m.enter : undefined, loop: loop ? m.loop : undefined }, n.style).map((a) => ({ ...a, how: a.how.replace("infinite", String(rounds * (loop?.back ? 2 : 1))) })) : [];

    // Its states, one after the other: pointed at, pressed, let go.
    const change = wants("change");
    const say = (state: string) => steps.push({ at: t, ids: [n.id], state });
    const between = saysTransition(n.style) ? (readTransition(n.style) ?? []) : [restTiming(m)];
    const rest = Math.max(0, ...between.map((x) => x.ms + x.delay));
    const time = (s: StateName) => ((p) => (p ? Math.max(rest, p.ms + p.delay) : rest))(s === "hover" || s === "pressed" ? partOfMotion(m, s === "hover" ? "hover" : "press") : null);
    const [hover, pressed] = [has(n, "hover") && (change || part === "hover"), has(n, "pressed") && (change || part === "press")];
    const other = !hover && !pressed && change ? (["focus", "disabled"] as const).find((s) => has(n, s)) : undefined;
    if (hover || pressed || other) {
      if (t) t += 250;
      if (hover || other) say(hover ? "hover" : other!), (t += time(hover ? "hover" : other!) + 350);
      if (pressed) say(hover ? "hover pressed" : "pressed"), (t += time("pressed") + 200);
      if (pressed && hover) say("hover"), (t += time("hover") + 150);
      say("");
      t += rest;
      const own = saysTransition(n.style) ? Object.entries(n.style).filter(([k]) => k.startsWith("transition")) : [["transition", `all ${timeCss(restTiming(m))}`]];
      runs(n.id, anims, own.map(([k, v]) => `${k}: ${v} !important; `).join(""));
      for (const s of ["hover", "pressed"] as const) {
        const its = Object.entries(patchStyle(stateMove(n, s), n.states?.[s] ?? {})).filter(([k]) => k.startsWith("transition"));
        if (its.length) css.push(`.dz-world [data-d="${n.id}"][data-now][data-force~="${s}"] { ${its.map(([k, v]) => `${k}: ${v} !important;`).join(" ")} }`);
      }
    } else runs(n.id, anims);
    end = Math.max(end, t);
  }
  return on.size ? { css: css.join("\n"), on: [...on], steps, ms: end + 120 } : null;
}
