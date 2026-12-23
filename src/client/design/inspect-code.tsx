/** The Code tab: what is selected as React, HTML or Tailwind. Written only while it is looked at, and a moment after the last change. */
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/affect/button";
import { CodeBlock } from "@/components/affect/code-block";
import { SegmentedControl, type SegmentOption } from "@/components/affect/segmented-control";
import { codeOf, type CodeKind } from "../../design-code.js";
import { layerName, type DesignAssets, type DesignDoc, type DNode } from "../../design-model.js";
import type { Target } from "./inspect-desk.js";
import { useDesk } from "./inspect-desk.js";

const KINDS: SegmentOption<CodeKind>[] = [
  { value: "react", label: "React" },
  { value: "html", label: "HTML" },
  { value: "tailwind", label: "Tailwind" },
];
const LANGUAGE: Record<CodeKind, string> = { react: "tsx", html: "html", tailwind: "tsx" };
/** More than this is coloured and laid out slower than anyone can read it; the whole of it is still what is copied. */
const MOST = 24_000;
/** The last one picked, for the next time the tab is opened. */
let kept: CodeKind = "react";

const write = (node: DNode, kind: CodeKind, name: string, doc: DesignDoc, assets: DesignAssets): string | null => {
  try {
    return codeOf(node, kind, { name, doc, assets });
  } catch {
    return null;
  }
};
export function CodePanel({ target, doc, assets }: { target: Target; doc: DesignDoc; assets: DesignAssets }) {
  const desk = useDesk();
  const [kind, setKind] = useState<CodeKind>(kept);
  const [now, setNow] = useState({ target, doc });
  const other = now.target.nodes.map((n) => n.id).join() !== target.nodes.map((n) => n.id).join();
  // Another element at once; a change to this one when the hand has stopped.
  if (other) setNow({ target, doc });
  useEffect(() => {
    if (now.target.nodes === target.nodes && now.doc.tokens === doc.tokens) return;
    const t = window.setTimeout(() => setNow({ target, doc }), 250);
    return () => window.clearTimeout(t);
  }, [target, doc, now]);
  const { nodes, whole, frame } = now.target;
  const tokens = now.doc.tokens;
  const code = useMemo(() => {
    const all = nodes.map((n) => write(n, kind, whole && frame ? frame.name : layerName(n), now.doc, assets));
    return all.includes(null) ? null : all.join("\n\n");
    // The code says nothing of the rest of the design.
  }, [nodes, kind, whole, frame?.name, tokens, assets]);
  const { shown, ended } = useMemo(() => {
    // A picture is in the page's own code, letter by letter: nobody reads those.
    const said = code && code.replace(/(data:image\/[\w+.-]+[;,])[^"')\s]{80,}/g, "$1…");
    return said && said.length > MOST ? { shown: said.slice(0, said.lastIndexOf("\n", MOST) + 1 || MOST), ended: false } : { shown: said, ended: true };
  }, [code]);
  const long = shown !== code;
  const copyAll = () => void navigator.clipboard.writeText(code!).then(() => desk.ed().say("Copied"), () => desk.ed().say("It could not be copied", { tone: "bad" }));
  return (
    <div className="dz-code">
      <SegmentedControl variant="tray" fullWidth aria-label="Kind of code" options={KINDS} value={kind} onChange={(k) => setKind((kept = k))} />
      {shown === null ? (
        <p className="dz-note">This could not be written as code. Change something and it is tried again.</p>
      ) : shown.trim() ? (
        <>
          <CodeBlock code={shown} language={LANGUAGE[kind]} copyable={!long} onCopy={() => desk.tell("Copied")} />
          {long && (
            <div className="dz-long">
              <p className="dz-note">{ended ? "The picture is shortened here." : "Shortened here."}</p>
              <Button size="sm" variant="secondary" onClick={copyAll}>
                Copy all of it
              </Button>
            </div>
          )}
        </>
      ) : (
        <p className="dz-note">There is no code to show yet.</p>
      )}
    </div>
  );
}
