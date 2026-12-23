import { useState } from "react";

/** What a plan costs, set by its owner over its list price: a line under its row. Empty goes back to the list price. */
export function AccountCostForm({ name, cost, list, onDone }: { name: string; cost: number | undefined; list: { usd: number; tier: string } | null; /** The figure, null for none of their own, undefined when nothing was changed. */ onDone: (usd: number | null | undefined) => void }) {
  const [text, setText] = useState(cost !== undefined ? String(cost) : "");
  const n = Number(text.replace(/[$,\s]/g, ""));
  const bad = text.trim() !== "" && (!Number.isFinite(n) || n < 0);
  return (
    <form className="mdp-inline" onSubmit={(e) => (e.preventDefault(), !bad && onDone(text.trim() === "" ? null : n))}>
      <label className="mdp-price">
        <span>$</span>
        <input autoFocus inputMode="decimal" aria-label={`What you pay for ${name} a month`} aria-invalid={bad || undefined} value={text} placeholder={list ? String(list.usd) : "0"} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), onDone(undefined))} />
        <span>a month</span>
      </label>
      {list && <small className="mdp-muted">{list.tier} list price ${list.usd}</small>}
      <button type="button" className="btn ghost small" onClick={() => onDone(undefined)}>
        Cancel
      </button>
      <button type="submit" className="btn primary small" disabled={bad}>
        Save
      </button>
    </form>
  );
}
