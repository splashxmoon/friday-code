import { Icon } from "./icons.js";
import { CodeCrewToggle } from "./WorkMode.js";
import { isLocal } from "./edition.js";
import { uiZoom } from "./ui.js";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { goBack, goForward, useNavHistory } from "./nav-history.js";

/**
 * The chat list's button, Search, Back and Forward, and Code or Crew, beside the Mac window's own buttons.
 *
 * The window has no title bar, so what would sit there lives on the page. Back and Forward step through the pages you went to, as a
 * browser's do (Arun, 2026-12-22, where the Agents / IDE switch was). The hosted edition's switch between Code and Crew shows
 * while the sidebar is open. Shown in the desktop app, on Mac and Windows alike (the styles key off its classes); elsewhere the
 * page has the browser's own.
 */
export function WindowNav({ open, onToggle, what = "sessions", working, needs, noList = false }: { open: boolean; /** A page with no thread list: no button to show or hide one. */ noList?: boolean; onToggle: () => void; what?: "sessions" | "agents"; working?: Iterable<string>; needs?: Iterable<string> }) {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const key = mac ? "⌘B" : "Ctrl+B";
  const find = mac ? "⌘⇧F" : "Ctrl+Shift+F";
  const { canBack, canForward } = useNavHistory();
  const navRef = useRef<HTMLDivElement>(null);
  // Code or Crew in the bar (hosted, in the app, the sidebar open): the session header after it starts further right (style.css).
  const place = !!window.fridayDesktop && open && !isLocal();
  useClearBand(navRef);
  return (
    <div ref={navRef} className={`win-nav${place ? " with-place" : ""}`} role="toolbar" aria-label="Window">
      {!noList && (
        <button type="button" className={`win-nav-panel ${open ? "on" : ""}`} aria-label={open ? `Hide ${what}` : `Show ${what}`} title={open ? `Hide ${what} (${key})` : `Show ${what} (${key})`} aria-pressed={open} onClick={onToggle}>
          <Icon name="sidebar" size={16} />
        </button>
      )}
      {/* Search beside the sidebar's button (Arun, 2026-10-24: "place this next to the side bar close and open button"), where it
          is in reach with the sidebar open or shut; back here for good after a day as the thread list's own line (2026-12-22). */}
      <button type="button" aria-label="Search" title={`Search (${find})`} onClick={() => window.dispatchEvent(new Event("friday:search"))}>
        <Icon name="search" size={16} />
      </button>
      <button type="button" className="win-nav-back" aria-label="Back" title="Back" disabled={!canBack} onClick={goBack}>
        <Icon name="arrowLeft" size={16} />
      </button>
      <button type="button" className="win-nav-forward" aria-label="Forward" title="Forward" disabled={!canForward} onClick={goForward}>
        <Icon name="arrowRight" size={16} />
      </button>
      {/* Both editions (Arun, 2026-11-04: "add this for production btw"); only while the sidebar is open, since it switches what
          the sidebar lists (Arun, 2026-11-08: "only appear when the side bar is open"). */}
      {/* Not in the open-source build, whose sidebar has Sessions and Agents in its rail (Sidebar.tsx OssRail). */}
      {place && <CodeCrewToggle className="in-bar" working={working} needs={needs} />}
    </div>
  );
}

/**
 * The band beside these buttons (#band-left: a session's tabs, a page's title) starts where they end, measured, never under them
 * (Arun, 2026-11-19: "fix this overlapp", a bar button over a session's first tab). Its own place is set for each state
 * of the window in style.css; this only pushes its contents along by what the buttons reach past it, and puts it back when they don't.
 */
function useClearBand(navRef: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const nav = navRef.current;
    const band = document.getElementById("band-left");
    if (!nav || !band) return;
    // The band is moved clear of the buttons (its left margin), never just padded: padding keeps the band's box, and so its drag
    // region, over them, and the Mac window lets a drag region win over a button whatever is drawn on top. Only a bar button's
    // icon, left of the band, took a click (Arun, 2026-11-24: "only the svg icon is clickable ... the whole button should be
    // clickable"). Where the band would start without the margin is worked out from where it is, so moving it never sets this off.
    const fit = () => {
      const z = uiZoom();
      const had = parseFloat(band.style.marginLeft) || 0;
      const n = nav.getBoundingClientRect();
      const b = band.getBoundingClientRect();
      const base = b.left - had * z;
      // Hidden (the web app), or not on the band's row: nothing to clear.
      const over = n.width && n.bottom > b.top && n.top < b.bottom ? n.right + 10 - base : 0;
      const m = over > 0 ? `${Math.ceil(over / z)}px` : "";
      if (band.style.marginLeft !== m) band.style.marginLeft = m;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(nav, { box: "border-box" });
    ro.observe(band, { box: "border-box" });
    addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      removeEventListener("resize", fit);
      band.style.removeProperty("margin-left");
    };
  }, [navRef]);
}
