/**
 * The right panel with nothing selected: the design itself. Its frames, its project, the page they lie on, and at a glance its colours,
 * its type, its effects and how many there are of each thing. A kind of type or an effect, pressed, selects all that has it.
 */
import { memo, useCallback, useMemo } from "react";
import { DownloadIcon, FolderIcon, FrameIcon } from "lucide-react";
import { Button } from "@/components/affect/button";
import { IconButton } from "@/components/affect/icon-button";
import { Switch } from "@/components/affect/switch";
import { Tooltip } from "@/components/affect/tooltip";
import type { DesignDoc } from "../../design-model.js";
import { setPage } from "../../design-guides.js";
import { setBoardView, useBoardView } from "./board-view.js";
import { runCommand } from "./commands.js";
import { Swatch, ColorField } from "./inspect-color.js";
import { useBook, useDesk, type Val } from "./inspect-desk.js";
import { Row, Section } from "./inspect-fields.js";
import { folderName } from "./inspect-frame.js";
import { LinesRow } from "./inspect-guides.js";
import { keysOn } from "./keys.js";
import { countSorts, everyNode, usedIn } from "./many.js";
import { colorsIn, fontLabel, readColor, resolveVars, toHex, weightOf, type Styles, type TokenBook } from "./inspect-values.js";
import "./inspect-page.css";

const MOST_FRAMES = 60;
const FEW = 8;
const HEADED: Record<string, string> = { h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", h4: "Heading 4", h5: "Heading 5", h6: "Heading 6" };
const WEIGHTS: Record<string, string> = { 100: "Thin", 200: "Extra light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };
/** "Inter Semibold 24". What it doesn't say it has from the browser. */
function sayType(s: Styles, tag: string, book: TokenBook): string {
  const size = s["font-size"] ? (resolveVars(s["font-size"], book) ?? s["font-size"]).replace(/px$/, "") : "";
  const weight = s["font-weight"] ? (WEIGHTS[weightOf(resolveVars(s["font-weight"], book) ?? "")] ?? "") : "";
  const said = [s["font-family"] ? fontLabel(s["font-family"], book) : "", weight, size].filter(Boolean).join(" ");
  // A number alone would say nothing of what it is.
  return [HEADED[tag], said === size && size ? `Size ${size}` : said].filter(Boolean).join(", ") || "Plain text";
}
const EFFECT: readonly [string, (v: string) => string][] = [
  ["box-shadow", (v) => (/\binset\b/.test(v) ? "Inner shadow" : "Shadow")],
  ["text-shadow", () => "Text shadow"],
  ["filter", (v) => (/drop-shadow/.test(v) ? "Drop shadow" : /blur\(([^)]*)\)/.test(v) ? `Blur ${/blur\(([^)]*)\)/.exec(v)![1]}` : "Filter")],
  ["backdrop-filter", () => "Blur behind"],
  ["opacity", (v) => `Opacity ${Math.round((v.endsWith("%") ? parseFloat(v) : Number(v) * 100) || 0)}%`],
  ["mix-blend-mode", (v) => `Blend, ${v.replace(/-/g, " ")}`],
  ["mask-image", () => "Fade or mask"],
  ["clip-path", () => "Cut to a shape"],
];
function sayEffect(s: Styles, fx: boolean): string {
  const all = EFFECT.flatMap(([p, say]) => (s[p] && !/^(none|normal|1|100%)$/.test(s[p]!) ? [say(s[p]!)] : []));
  if (fx) all.unshift("Moving effect");
  const said = all.join(", ") || "Effect";
  return said[0] + said.slice(1).toLowerCase();
}

const PageSection = memo(function PageSection({ page }: { page: DesignDoc["page"] }) {
  const desk = useDesk();
  const book = useBook();
  const { guides, rulers } = useBoardView();
  const val = useMemo<Val>(() => ({ css: page?.color ?? "", set: !!page?.color, mixed: false }), [page?.color]);
  const save = useCallback(
    (v: string, merge?: string) => {
      const c = v ? readColor(v, book) : null;
      if (!v || c) desk.edit("Page colour", (doc) => setPage(doc, { color: c ? toHex({ ...c, a: 1 }) : undefined }), merge && `page-${merge}`);
    },
    [desk, book],
  );
  return (
    <Section title="Page">
      <Row label="Colour">
        <ColorField label="Page colour" val={val} save={save} end={page?.color ? undefined : <span className="dz-aside">As the app</span>} />
      </Row>
      {(["guides", "rulers"] as const).map((k) => (
        <Row key={k} label={k === "guides" ? "Guides" : "Rulers"}>
          <div className="dzp-switch">
            <Switch size="sm" aria-label={k === "guides" ? "Show guides" : "Show rulers"} checked={k === "guides" ? guides : rulers} onChange={(e) => setBoardView({ [k]: e.target.checked })} />
            {keysOn(k) && <span className="dz-aside">{keysOn(k)}</span>}
          </div>
        </Row>
      ))}
      {page?.lines && <LinesRow on={null} lines={page.lines} room={{ w: 800, h: 800 }} />}
    </Section>
  );
});

/** `drawing` while the first frames are being drawn and none is in the design yet. */
export const NothingPanel = memo(function NothingPanel({ doc, drawing }: { doc: DesignDoc; drawing: boolean }) {
  const desk = useDesk();
  const book = useBook();
  const { frames } = doc;
  const colors = useMemo(() => colorsIn(frames.map((f) => f.root), book, 42), [frames, book]);
  const type = useMemo(() => usedIn(doc, "type"), [frames, book]);
  const effects = useMemo(() => usedIn(doc, "effects"), [frames, book]);
  const sorts = useMemo(() => countSorts(everyNode(doc)), [frames]);
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => desk.ed().say(`${text} copied`), () => desk.ed().say("It could not be copied", { tone: "bad" }));
  const pick = (id: string) => {
    desk.ed().select({ frame: id, nodes: [] });
    desk.ed().board?.fit({ frame: id });
  };
  const uses = (title: string, all: typeof type, say: (u: (typeof type)[number]) => string) =>
    all.length > 0 && (
      <Section title={title}>
        <ul className="dz-frames">
          {all.slice(0, FEW).map((u) => (
            <li key={u.key}>
              <Button size="md" variant="ghost" aria-label={`Select all ${u.ids.length} with ${say(u)}`} onClick={() => desk.ed().select({ frame: null, nodes: u.ids })}>
                {say(u)}
              </Button>
              <span>{u.ids.length}</span>
            </li>
          ))}
        </ul>
        {all.length > FEW && <p className="dz-note">And {all.length - FEW} more, used less.</p>}
      </Section>
    );
  return (
    <>
      <PageSection page={doc.page} />
      <Section title="Frames">
        {frames.length ? (
          <ul className="dz-frames">
            {frames.slice(0, MOST_FRAMES).map((f) => (
              <li key={f.id}>
                <Button size="md" variant="ghost" icon={<FrameIcon size={16} strokeWidth={1.5} />} onClick={() => pick(f.id)}>
                  {f.name}
                </Button>
                <span>{f.w || f.h ? `${f.w ?? "Hug"} × ${f.h ?? "Hug"}` : "Hug"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dz-note">{drawing ? "Being drawn." : "None yet. Draw one on the board, or ask for one."}</p>
        )}
        {frames.length > MOST_FRAMES && <p className="dz-note">And {frames.length - MOST_FRAMES} more in the layers list.</p>}
      </Section>
      <Section title="Project">
        <div className="dz-project">
          {doc.folder && (
            <Tooltip content={doc.folder}>
              <span tabIndex={0} className="dz-folder">
                <FolderIcon size={16} strokeWidth={1.5} aria-hidden />
                <span>{folderName(doc.folder)}</span>
              </span>
            </Tooltip>
          )}
          <Button size="md" variant="secondary" onClick={() => window.dispatchEvent(new CustomEvent("friday:design-project"))}>
            {doc.folder ? "Change" : "Pick a project"}
          </Button>
        </div>
        {!doc.folder && <p className="dz-note">Its colours and components can then be used here.</p>}
      </Section>
      {colors.length > 0 && (
        <Section title="Colours">
          <div className="dz-swatches" role="group" aria-label="Colours in this design">
            {colors.map((c) => (
              <Tooltip key={c.value} content={c.label === c.hex.toUpperCase() ? c.label : `${c.label}, ${c.hex.toUpperCase()}`}>
                <IconButton size="sm" title="" label={`Copy ${c.label}`} icon={<Swatch paint={c.hex} />} onClick={() => copy(c.value)} />
              </Tooltip>
            ))}
          </div>
        </Section>
      )}
      {uses("Type", type, (u) => sayType(u.s, u.n.tag, book))}
      {uses("Effects", effects, (u) => sayEffect(u.s, !!u.n.fx))}
      {sorts.length > 0 && (
        <Section title="What is in it">
          <dl className="dzp-count">
            {sorts.map((s) => (
              <div key={s.sort}>
                <dt>{s.sort[0]!.toUpperCase() + s.sort.slice(1)}</dt>
                <dd>{s.n}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {frames.length > 0 && (
        <Section title="Export">
          <Button size="sm" variant="secondary" style={{ width: "100%" }} icon={<DownloadIcon size={14} strokeWidth={1.6} />} onClick={() => runCommand("export")}>
            Export all
          </Button>
        </Section>
      )}
    </>
  );
}, (a, b) => a.drawing === b.drawing && a.doc.frames === b.doc.frames && a.doc.folder === b.doc.folder && a.doc.name === b.doc.name && a.doc.page === b.doc.page && a.doc.tokens === b.doc.tokens);
