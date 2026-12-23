import type { ReactNode } from "react";

/** The Models page's small pieces, shared by its three tabs: a section's heading line, a card, a mark's tile, a bar. */

/** A section: its heading with what goes beside it (`near`) and at its right end (`end`), over its card. */
export function Part({ title, label, near, end, id, setting, className, children }: { title?: string; /** Its name to a screen reader, where the heading isn't its words. */ label?: string; near?: ReactNode; end?: ReactNode; id?: string; /** What a Settings search result points at (settings/registry.tsx). */ setting?: string; className?: string; children: ReactNode }) {
  return (
    <section className={`mdp-sec${className ? ` ${className}` : ""}`} aria-label={label ?? title} {...(id ? { id } : {})} {...(setting ? { "data-setting": setting } : {})}>
      <div className="mdp-head">
        {title && <h2>{title}</h2>}
        {near}
        <span className="mdp-grow" />
        {end}
      </div>
      {children}
    </section>
  );
}

export const Tile = ({ children }: { children: ReactNode }) => (
  <span className="mdp-tile" aria-hidden>
    {children}
  </span>
);

/** `n` of a hundred, in a tone. Its words are its row's own: decoration to a screen reader. */
export function Bar({ n, tone, color }: { n: number; tone?: "ok" | "warm" | "hot"; color?: string }) {
  return (
    <span className="mdp-bar" aria-hidden>
      <i data-tone={tone} style={{ width: `${n > 0 ? Math.max(1.5, Math.min(100, n)) : 0}%`, ...(color ? { background: color } : {}) }} />
    </span>
  );
}

export function Tag({ tone, dot, title, children }: { tone: "blue" | "green" | "amber" | "red" | "grey"; dot?: boolean; title?: string | undefined; children: ReactNode }) {
  return (
    <span className="mdp-tag" data-tone={tone} title={title}>
      {dot && <i aria-hidden />}
      {children}
    </span>
  );
}

/** "4.7 GB", "19 GB", "640 MB": as a person says a size. */
export const gb = (n: number) => (n >= 9.95e9 ? `${Math.round(n / 1e9)} GB` : n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(n > 0 ? 1 : 0, Math.round(n / 1e6))} MB`);
/** A file's, always to a tenth, so a column of them lines up. */
export const gb1 = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : gb(n));
/** Memory, as the computer's maker counts it: 48 GB is 48 times 2^30. */
export const ram = (n: number) => {
  const g = n / 2 ** 30;
  return g >= 9.95 ? `${Math.round(g)} GB` : g >= 1 ? `${g.toFixed(1).replace(/\.0$/, "")} GB` : `${Math.max(n > 0 ? 1 : 0, Math.round(n / 2 ** 20))} MB`;
};
/** A context window: "64k". */
export const ctxWords = (n: number) => (n >= 1024 && n % 1024 === 0 ? `${n / 1024}k` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US"));
/** "Dec 22", for a day's key. */
export const dayWords = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
