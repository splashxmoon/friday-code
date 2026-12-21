import { EngineMark } from "./BrandMarks.js";
import { MARK_LIGHT } from "./friday-mark.js";
import "./whats-new-cover.css";

/**
 * A release's cover at the top of the What's new sheet, drawn as its release page has it (Arun, 2026-12-21: "make sure the cover
 * image is what appears.... on load"): Friday's mark, the release's few big words, a line under them. Drawn, not a picture, so it is
 * sharp at any size and loads with nothing; sized by the sheet's width. Loaded only when the sheet opens.
 */
export function Cover({ lines, line, version }: { lines: string[]; line: string; version: string }) {
  return (
    <div className="wnc">
      <span className="wnc-brand">
        {/* The dark petals in either theme: the cover's ground is always light. */}
        <svg viewBox="0 0 100 100" fill="currentColor" className="wnc-logo" aria-hidden="true">
          <path d={MARK_LIGHT} />
        </svg>
        Friday
      </span>
      <span className="wnc-ver">{version}</span>
      <div className="wnc-main">
        <strong>
          {lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </strong>
        <span className="wnc-line">{line}</span>
      </div>
      <EngineMark tool="claude" className="wnc-mark" />
    </div>
  );
}
