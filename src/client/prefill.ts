/**
 * The message box in view. Code's chat column is kept, hidden, while Agents shows (and the other way round), so there can be two
 * boxes with this id: the one on screen is the one meant. With two threads or two agents side by side there are two on screen: the
 * one meant is the one in the pane the person is in (`from`, by default where the keyboard is: the box itself, or the button just
 * pressed). The first in the window was taken, so ↑, "Explain why…" and the focus after Stop landed in the other thread's box, and a
 * correction typed after Stop went to the other thread's agent (the 2026-12-10 sweep).
 */
export function visibleComposer(from: Element | null = document.activeElement): HTMLTextAreaElement | null {
  const SEL = 'textarea[id="composer-input"]';
  const shown = (el: HTMLTextAreaElement) => el.offsetParent !== null;
  // No page (the tests' stand-in DOM has no HTMLTextAreaElement): nothing is a box.
  if (typeof HTMLTextAreaElement === "undefined") return null;
  if (from instanceof HTMLTextAreaElement && from.matches(SEL) && shown(from)) return from;
  for (let at = from?.parentElement ?? null; at && at !== document.body; at = at.parentElement) {
    const own = [...at.querySelectorAll<HTMLTextAreaElement>(SEL)].filter(shown);
    if (own.length === 1) return own[0]!;
    if (own.length > 1) break;
  }
  const all = [...document.querySelectorAll<HTMLTextAreaElement>(SEL)];
  return all.find(shown) ?? all[0] ?? null;
}

/** Put words in the message box and leave the cursor at the end, for "Ask for changes". */
export function prefillComposer(text: string) {
  const el = visibleComposer();
  if (!el) return;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  // Emptied first as React sees it, so the words read as a change even when they are the ones the box last held before it was
  // cleared: otherwise React heard nothing, the box showed them and Send stayed off (2026-10-28 QA: Edit on a queued message).
  el.value = "";
  set?.call(el, text);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  el.setSelectionRange(text.length, text.length);
}
