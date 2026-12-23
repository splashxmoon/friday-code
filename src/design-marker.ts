/**
 * The colour of a list's marks. CSS says it on `::marker`, which no element's own style can reach, so a design keeps it as a variable on
 * the element (it comes down to the items of a list by itself), and what is made of the design says it as CSS does.
 */
export const MARKER = "--marker-color";
/** What draws it on the board. Where nobody said, the variable is no colour, and the marks are drawn as the words are. */
export const MARKER_CSS = ` :where(*)::marker { color: var(${MARKER}); }`;

/** Rules with it said on the marks themselves, right after the rule it came from. */
export const withMarkers = <R extends { on: string[]; style: Record<string, string> }>(rules: readonly R[]): R[] =>
  rules.flatMap((r) => {
    const { [MARKER]: color, ...style } = r.style;
    if (color === undefined) return [r];
    return [...(Object.keys(style).length ? [{ ...r, style }] : []), { ...r, on: r.on.flatMap((s) => [`${s}::marker`, `${s} ::marker`]), style: { color } }];
  });
