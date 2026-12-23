import { realpathSync } from "node:fs";
import path from "node:path";

/**
 * Where a path really is, for what is about to be deleted there (guardrails.ts): each part walked in order as the system walks it, so
 * a link leads where it leads and a `..` after it climbs from there. The last part isn't followed unless it ends in a slash:
 * deleting a link takes the link away, not what it points to. What isn't there yet is itself.
 */
export function realPlace(p: string): string {
  const s = p.replace(/\\/g, "/");
  const root = /^(?:[A-Za-z]:)?\//.exec(s)?.[0];
  if (!root) return p;
  const parts = s.slice(root.length).split("/");
  let at = root;
  parts.forEach((part, i) => {
    if (!part || part === ".") return;
    if (part === "..") return void (at = path.dirname(at));
    const next = path.join(at, part);
    if (i === parts.length - 1) return void (at = next);
    try {
      at = realpathSync.native(next);
    } catch {
      at = next;
    }
  });
  return at.replace(/\\/g, "/");
}
