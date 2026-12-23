import { useEffect, useRef, type RefObject } from "react";

/**
 * The thread list's scrollbar, and its ends that fade only where there is more (sidebar-cards.css .sb-thumb, .sb-threads). The system's
 * own bar, with a mouse plugged in or on Windows, took 11px from every name in a list 260 wide; this one lies over the list's margin
 * and takes none, seen while the pointer is on the list or it scrolls. Both are set on the elements, never by drawing the list again.
 * The scroller's one child is what it watches, so a fold or a new thread moves them too.
 */
export function ListThumb({ of }: { of: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = of.current;
    const thumb = bar.current;
    if (!box || !thumb) return;
    let frame = 0;
    let still: ReturnType<typeof setTimeout> | undefined;
    const place = () => {
      frame = 0;
      const { scrollTop: at, clientHeight: h, scrollHeight: all, offsetTop: top, offsetLeft: left, offsetWidth: w } = box;
      const rest = all - h;
      box.toggleAttribute("data-past", at > 1);
      box.toggleAttribute("data-over", rest - at > 1);
      thumb.hidden = rest < 2;
      if (rest < 2) return;
      const len = Math.max(28, (h * h) / all);
      thumb.style.height = `${len}px`;
      thumb.style.transform = `translate(${left + w - 6}px, ${top + (at / rest) * (h - len)}px)`; // its bar is the 3px at its right (.sb-thumb::after)
    };
    const scrolled = () => {
      frame ||= requestAnimationFrame(place);
      thumb.setAttribute("data-on", "");
      clearTimeout(still);
      still = setTimeout(() => thumb.removeAttribute("data-on"), 900);
    };
    thumb.onpointerdown = (e) => {
      e.preventDefault();
      const from = e.clientY;
      const at = box.scrollTop;
      const per = (box.scrollHeight - box.clientHeight) / (box.clientHeight - thumb.offsetHeight);
      thumb.setPointerCapture(e.pointerId);
      thumb.setAttribute("data-held", "");
      thumb.onpointermove = (m) => void (box.scrollTop = at + (m.clientY - from) * per);
    };
    thumb.onlostpointercapture = () => ((thumb.onpointermove = null), thumb.removeAttribute("data-held"));
    // The wheel over the bar scrolls the list, as a system bar's does: it lies beside the list, not in it, so the wheel never reached it.
    thumb.onwheel = (e) => {
      e.preventDefault();
      box.scrollBy({ top: e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.clientHeight : 1), left: 0 });
    };
    const seen = new ResizeObserver(place);
    seen.observe(box);
    if (box.firstElementChild) seen.observe(box.firstElementChild);
    box.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      seen.disconnect();
      box.removeEventListener("scroll", scrolled);
      cancelAnimationFrame(frame);
      clearTimeout(still);
    };
  }, [of]);
  return <div ref={bar} className="sb-thumb" aria-hidden="true" hidden />;
}
