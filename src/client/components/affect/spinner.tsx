"use client";

import type { ComponentPropsWithRef } from "react";

/*
 * Spinner – a single self-contained file, clean style.
 * A small arc turning on a faint ring, drawn in the text color (currentColor), for something that works right now:
 * a run, a check, a connect. With `label` it is announced as a status; without it stays silent next to text that
 * already says what happens. Size it with `size`, color it with `color` on it or any parent.
 * The styles are injected below, so no extra files are needed.
 */

export type SpinnerProps = Omit<ComponentPropsWithRef<"span">, "children"> & {
  /** Width and height in px */
  size?: number;
  /** Announced to screen readers as a status – leave it out when text next to it already says what happens */
  label?: string;
};

/** Friday's one spinner (Arun, 2026-12-10, the status-marks sheet): the working comet of style.css's "One spinner everywhere". */
export function Spinner({ size = 14, label, className, style, ...rest }: SpinnerProps) {
  return (
    <span
      {...rest}
      className={["spinner ui-spnc", className].filter(Boolean).join(" ")}
      style={{ display: "inline-block", flex: "none", width: size, height: size, ...style }}
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}
