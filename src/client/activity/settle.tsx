import { Component, type RefObject, useEffect, useState } from "react";
import { followsEnd } from "../components/ai-elements/conversation.js";

interface Props {
  /** The turn, as drawn. */
  box: RefObject<HTMLElement | null>;
  settled: boolean;
  /** The answer's own mark (data-said) while it still stood among what was said on the way: logged a while before the turn's end. */
  answer: string;
  /** Something in what would fold is being read: the fold is to open where it is. */
  onHold: () => void;
}
/** What was read, by its mark, and where it stood in the window; `end`: the feed was following its end, and the answer was there. */
type Place = { mark: string; top: number; end: boolean };

/** How long a turn's last words may be its answer before the turn says so by ending. */
const LANDING_MS = 400;

/** Whether this message turned up here within the last moment: false for one that was there from the start, and once the moment is over. */
export function useFresh(m: { seq: number; ts: number } | undefined): boolean {
  const seq = m?.seq;
  // A turn's block is drawn anew with its first message: whether that one is fresh is its own clock's to say.
  const [known, setKnown] = useState(() => (m && Date.now() - m.ts < LANDING_MS ? undefined : seq));
  useEffect(() => {
    if (seq === known) return;
    const t = setTimeout(() => setKnown(seq), LANDING_MS);
    return () => clearTimeout(t);
  }, [seq, known]);
  return seq !== undefined && seq !== known;
}

const scrollerOf = (el: Element | null) => el?.closest<HTMLElement>("[data-scroll-root]") ?? null;

/**
 * A quiet turn settling without a jump (Arun, 2026-12-22). As it ends, its name goes, its steps and what it said on the way fold under
 * one line, and its answer takes its place under that. The answer's words are already at their final left edge, size and width while
 * they stream (quiet-chat.css), so nothing moves sideways and no line breaks anew; only their height on the page changes, in one draw:
 *
 * - Followed at its end, the feed stays at its end, and the answer glides the few lines it moves by, once.
 * - Scrolled up, what is being read stays exactly where it is. When that is something about to fold, the fold opens instead.
 *
 * A class, for the one moment React gives between the old page and the new (getSnapshotBeforeUpdate).
 */
export class Settle extends Component<Props> {
  private held: Place | null = null;

  override getSnapshotBeforeUpdate(prev: Props): Place | null {
    if (prev.settled || !this.props.settled) return null;
    const box = this.props.box.current;
    const sc = scrollerOf(box);
    if (!box || !sc) return null;
    const view = sc.getBoundingClientRect();
    const seen = (el: Element) => ((r) => r.height > 0 && r.bottom > view.top + 8 && r.top < view.bottom - 8)(el.getBoundingClientRect());
    const answer = box.querySelector(".rsp-answer") ?? (this.props.answer ? box.querySelector(`[data-said="${this.props.answer}"]`) : null);
    if (followsEnd(sc)) return answer ? { mark: ".rsp-answer", top: answer.getBoundingClientRect().top, end: true } : { mark: "", top: 0, end: true };
    // The first of its parts in view: what the person is on.
    const el = [...box.querySelectorAll("[data-said], .rl, .rsp-answer")].find((x) => !x.parentElement?.closest(".rl") && seen(x));
    if (!el) return null;
    const said = el === answer ? undefined : (el as HTMLElement).dataset.said;
    return { mark: said ? `[data-said="${said}"]` : el.matches(".rl") ? ".rl" : ".rsp-answer", top: el.getBoundingClientRect().top, end: false };
  }

  override componentDidUpdate(_prev: Props, _state: unknown, was: Place | null) {
    const box = this.props.box.current;
    const sc = scrollerOf(box);
    if (!box || !sc) return;
    if (this.held) {
      // Drawn again with the fold open: what was read is in it, back to its place in the window.
      const place = this.held;
      this.held = null;
      return this.keep(box, sc, place);
    }
    if (!was) return;
    if (!was.end) {
      const el = box.querySelector(was.mark);
      if (el && !el.closest("[inert]")) return this.keep(box, sc, was);
      this.held = was;
      return this.props.onHold();
    }
    sc.scrollTop = sc.scrollHeight;
    const answer = was.mark ? box.querySelector<HTMLElement>(was.mark) : null;
    const by = answer ? was.top - answer.getBoundingClientRect().top : 0;
    if (!answer || Math.abs(by) < 2 || Math.abs(by) > sc.clientHeight || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    answer.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.22, 1, .36, 1)" });
  }

  private keep(box: HTMLElement, sc: HTMLElement, was: Place) {
    const el = box.querySelector(was.mark);
    if (el) sc.scrollTop += el.getBoundingClientRect().top - was.top;
  }

  override render() {
    return null;
  }
}
