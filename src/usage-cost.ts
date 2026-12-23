import { priceFor, usdOf } from "./spend-price.js";
import type { UsageDay } from "./tool-usage.js";

/**
 * What each day's models come to at their list prices (spend-price.ts), for the Models page's "Would cost by API". Priced as it is
 * read, on the server, so the price tables stay out of the page's first load. A model with no known list price, or a turn whose
 * tool never said its model, is null: counted in tokens, never given a made-up figure.
 */
export function withCost(days: UsageDay[]): UsageDay[] {
  return days.map((d) =>
    d.models?.length
      ? {
          ...d,
          models: d.models.map((m) => {
            // One on this computer costs nothing by the token, and one on your own key is billed to it already: neither is a plan's.
            const price = m.model && !m.model.startsWith("own:") ? priceFor(m.tool, m.model, Date.parse(`${d.day}T12:00:00Z`)) : null;
            return { ...m, usd: price ? usdOf({ input: m.input - m.write, cacheWrite: m.write, cacheRead: m.cached, output: m.output, reasoning: 0 }, price) : null };
          }),
        }
      : d,
  );
}
