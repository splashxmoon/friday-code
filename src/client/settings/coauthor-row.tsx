/** Settings › Agents › Git: Friday as a co-author on the commits made through it (../../coauthor.ts). */
import { useEffect, useState } from "react";
import { Switch } from "../settings-kit.js";
import { SetRow } from "./kit.js";

export function CoauthorRow() {
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void fetch("/api/coauthor", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<{ on: boolean }>) : null))
      .then((s) => live && s && setOn(s.on))
      .catch(() => {});
    return () => void (live = false);
  }, []);
  const change = (v: boolean) => {
    setOn(v);
    setFailed(false);
    // Back as it was when it didn't save, and saying so (settings-7: it went back without a word).
    const back = () => (setOn(!v), setFailed(true));
    void fetch("/api/coauthor", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: v }) })
      .then((r) => (r.ok ? null : back()))
      .catch(back);
  };
  return (
    <SetRow label="Add Friday as co-author" setting="coauthor" sub={failed ? <span className="set-unsaved-sub" role="alert">Didn't save. Try again.</span> : undefined} help="Commits made through Friday end with a Co-authored-by line, so Friday shows among the repo's contributors on GitHub.">
      <Switch aria-label="Add Friday as co-author" checked={!!on} disabled={on === null} onCheckedChange={change} />
    </SetRow>
  );
}
