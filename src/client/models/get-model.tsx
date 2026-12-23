import { useEffect, useRef, useState } from "react";
import { EmptyState, SegmentedControl } from "@/components/affect";
import type { Download, HfQuant, HfRepo } from "../../runner/hf.js";
import type { LocalRow } from "../../runner/local-launch.js";
import { machineError } from "../GitHubConnect.js";
import { Icon } from "../icons.js";
import type { Identity } from "../storage.js";
import { MenuButton, Skeleton, SkeletonRows, type MenuItem } from "../ui.js";
import { gb1, Part, ram, Tile } from "./bits.js";
import { fitTone, fitWord, pickQuant, repoName, SIZES, type Size } from "./fit.js";
import type { LocalList } from "./local-list.js";
import { runnerCall } from "./local-list.js";
import { ModelMark } from "./model-mark.js";

/**
 * Get a model: Friday's own suggestions for coding (runner/hf.ts), or a search of Hugging Face, each with how it would run on this
 * computer. The size picked above is which of a model's files is offered; the figure beside each opens every one it has. Nothing is
 * asked of Hugging Face until a size other than the usual one is picked, a search is typed, or Get is pressed.
 */

type Rec = { repo: string; name: string; bytes: number; blurb: string; need: number; fit: "ok" | "tight" | "no" };
type Files = { quants?: HfQuant[]; error?: string; reading?: boolean };

/** What each repository holds, kept while the window is open: a size changed back is there at once. */
const filesOf = new Map<string, HfQuant[]>();

const SIZE_KEY = "friday.models.size";
const savedSize = (): Size => {
  try {
    const v = localStorage.getItem(SIZE_KEY) as Size;
    return SIZES.some((s) => s.value === v) ? v : "balanced";
  } catch {
    return "balanced";
  }
};

const keepSize = (v: Size) => {
  try {
    localStorage.setItem(SIZE_KEY, v);
  } catch {
    /* a preference */
  }
};

export function GetModel({ identity, list, onChange }: { identity: Identity; list: LocalList; onChange: () => void }) {
  const [size, setSize] = useState<Size>(savedSize);
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; repos: HfRepo[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const [files, setFiles] = useState<Record<string, Files>>(() => Object.fromEntries([...filesOf].map(([r, quants]) => [r, { quants }])));
  /** A file picked from a model's own list, over the size above. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  /** What Get said for a row, and which rows are asking. */
  const [said, setSaid] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void runnerCall<{ models: Rec[] }>(identity, "models.local.recommended", {}).then((r) => setRecs(r.models), () => setRecs([]));
  }, [identity.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const read = async (repo: string): Promise<HfQuant[]> => {
    const had = filesOf.get(repo);
    if (had) return had;
    setFiles((f) => ({ ...f, [repo]: { reading: true } }));
    try {
      const { quants } = await runnerCall<{ quants: HfQuant[] }>(identity, "models.local.hf.files", { repo });
      filesOf.set(repo, quants);
      setFiles((f) => ({ ...f, [repo]: { quants } }));
      return quants;
    } catch (e) {
      setFiles((f) => ({ ...f, [repo]: { error: machineError(e) } }));
      throw e;
    }
  };

  // Typed, then looked for once the typing stops; the last search asked is the one shown.
  const asked = useRef("");
  const search = async (words: string) => {
    asked.current = words;
    if (!words) return setFound(null), setSearching(false), setError("");
    setSearching(true);
    setError("");
    try {
      const { repos } = await runnerCall<{ repos: HfRepo[] }>(identity, "models.local.hf.search", { q: words });
      if (asked.current === words) setFound({ q: words, repos }), setAll(false);
    } catch (e) {
      if (asked.current === words) setError(machineError(e));
    }
    if (asked.current === words) setSearching(false);
  };
  useEffect(() => {
    const words = q.trim();
    if (words === asked.current) return;
    const t = setTimeout(() => void search(words), words ? 500 : 0);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const repos = found ? (all ? found.repos : found.repos.slice(0, 8)) : [];
  // The files behind the rows on show: for a search always, for the suggestions only once their usual size isn't the one wanted.
  const wanted = found ? repos.map((r) => r.id) : size === "balanced" ? [] : (recs ?? []).map((r) => r.repo);
  useEffect(() => {
    for (const r of wanted) if (!files[r]) void read(r).catch(() => {});
  }, [wanted.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const get = async (repo: string) => {
    setSaid((s) => ({ ...s, [repo]: "" }));
    setAsking((a) => ({ ...a, [repo]: true }));
    try {
      const quants = await read(repo);
      const f = quants.find((x) => x.file === picked[repo]) ?? pickQuant(quants, size);
      if (!f) throw new Error("There's no model file here that Friday can run.");
      await runnerCall(identity, "models.local.hf.download", { repo, file: f.file });
      onChange();
    } catch (e) {
      setSaid((s) => ({ ...s, [repo]: machineError(e) }));
    }
    setAsking((a) => ({ ...a, [repo]: false }));
  };

  const row = (repo: string, name: string, sub: string, usual?: Rec) => (
    <GetRow
      key={repo}
      repo={repo}
      name={name}
      sub={sub}
      usual={size === "balanced" && !picked[repo] ? usual : undefined}
      files={files[repo]}
      file={picked[repo]}
      size={size}
      list={list}
      asking={!!asking[repo]}
      said={said[repo] ?? ""}
      onOpen={() => void read(repo).catch(() => {})}
      onPick={(f) => setPicked((p) => ({ ...p, [repo]: f }))}
      onGet={() => void get(repo)}
    />
  );
  return (
    <Part
      title="Get a model"
      className="mdp-get"
      end={
        <>
          <form className="mdp-field mdp-search" role="search" onSubmit={(e) => (e.preventDefault(), void search(q.trim()))}>
            <Icon name="search" size={15} />
            <input value={q} placeholder="Search Hugging Face" aria-label="Search Hugging Face" title="Only what you type here is sent" spellCheck={false} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && q && (e.preventDefault(), e.stopPropagation(), setQ(""))} />
            {q && (
              <button type="button" aria-label="Clear the search" onClick={() => setQ("")}>
                <Icon name="x" size={13} />
              </button>
            )}
          </form>
          <SegmentedControl variant="tray" size="sm" aria-label="Size" value={size} options={SIZES.map((s) => ({ value: s.value, label: s.label }))} onChange={(v) => (setSize(v as Size), setPicked({}), keepSize(v as Size))} />
        </>
      }
    >
      <div className="mdp-card" role="list" aria-label={found ? `Models matching ${found.q}` : "Suggested for coding"} aria-busy={searching || undefined}>
        {error ? (
          <EmptyState
            bare
            icon={<Icon name="search" size={18} />}
            title="The search didn't go through"
            text={<span role="alert">{error}</span>}
            action={
              <button type="button" className="btn small" onClick={() => void search(q.trim())}>
                Try again
              </button>
            }
          />
        ) : searching && !found ? (
          <SkeletonRows rows={4} />
        ) : found ? (
          found.repos.length ? (
            <>
              {repos.map((r) => row(r.id, repoName(r.id), `${r.id.split("/")[0]} · ${r.downloads.toLocaleString("en-US")} downloads`))}
              {found.repos.length > repos.length && (
                <button type="button" className="mdp-add" onClick={() => setAll(true)}>
                  Show {found.repos.length - repos.length} more
                </button>
              )}
            </>
          ) : (
            <p className="mdp-none">No models that run here match “{found.q}”.</p>
          )
        ) : recs === null ? (
          <SkeletonRows rows={6} />
        ) : (
          recs.map((r) => row(r.repo, r.name, r.blurb, r))
        )}
      </div>
      <p className="mdp-note">
        <u aria-hidden /> {ram(list.memory.budget)} of this computer's memory can go to models
      </p>
    </Part>
  );
}

const plain = (s: string) => s.toLowerCase().replace(/gguf$/, "").replace(/[^a-z0-9]/g, "");
/** Whether a model here came from this repository, by its file's name: a download's keeps the repository's. */
const here = (rows: LocalRow[], repo: string) => rows.some((r) => r.kind === "file" && plain((r.path ?? r.name).split(/[\\/]/).pop()!.replace(/\.gguf$/i, "")).startsWith(plain(repo.split("/").pop()!)));

function GetRow({ repo, name, sub, usual, files, file, size, list, asking, said, onOpen, onPick, onGet }: { repo: string; name: string; sub: string; /** A suggestion at its usual size, known without asking Hugging Face. */ usual?: Rec | undefined; files?: Files | undefined; file?: string | undefined; size: Size; list: LocalList; asking: boolean; said: string; onOpen: () => void; onPick: (file: string) => void; onGet: () => void }) {
  const quant = files?.quants?.find((q) => q.file === file) ?? (files?.quants ? pickQuant(files.quants, size) : undefined);
  const at = usual ?? quant;
  const { budget, total } = list.memory;
  const word = at ? fitWord(at, budget, !!list.machine?.gpu) : null;
  const down = list.downloads.find((d: Download) => d.repo === repo && d.phase === "downloading");
  const have = quant ? quant.have || (!files?.quants?.some((q) => q.have) && here(list.rows, repo)) : here(list.rows, repo);
  const err = said || (!usual ? files?.error : "");
  const choices = (): MenuItem[] =>
    files?.quants
      ? [
          { heading: "Smaller is quicker, larger is closer to the full model" },
          ...files.quants.map((q) => ({ label: gb1(q.bytes), title: q.name, sub: `${q.quant ?? "One size"} · ${fitWord(q, budget, !!list.machine?.gpu)}${q.have ? " · on this computer" : ""}`, checked: q.file === quant?.file, onSelect: () => onPick(q.file) })),
        ]
      : [{ heading: files?.error ? files.error : "Reading its sizes…" }];
  return (
    <div role="listitem" className="mdp-tr mdp-fit" aria-label={name}>
      <Tile>
        <ModelMark name={repo} />
      </Tile>
      <span className="mdp-nn" title={repo}>
        <b>{name}</b>
        {err ? <small className="mdp-red" role="alert" title={err}>{err}</small> : <small>{sub}</small>}
      </span>
      {at ? (
        <span className="mdp-fit-bar" title={`Takes about ${ram(at.need)} of memory at an 8k context`}>
          <i data-tone={fitTone(word!)} style={{ width: `${Math.min(100, (at.need / total) * 100)}%` }} />
          <u style={{ left: `${(budget / total) * 100}%` }} />
        </span>
      ) : (
        <span className="mdp-fit-bar" />
      )}
      <span className="mdp-fit-size">
        {at || files?.error ? (
          <MenuButton className="mdp-pick" label={`${name}: sizes`} width={260} maxHeight={340} onOpenChange={(o) => o && !files?.quants && onOpen()} items={choices}>
            <span>{at ? gb1(at.bytes) : "Sizes"}</span>
            <Icon name="chevronDown" size={12} />
          </MenuButton>
        ) : (
          <Skeleton w={52} />
        )}
      </span>
      <span className="mdp-fit-word" data-tone={word ? fitTone(word) : undefined}>
        {word && (
          <>
            <i aria-hidden />
            {word}
          </>
        )}
      </span>
      {have ? (
        <span className="mdp-got" title="On this computer already">
          <Icon name="check" size={14} /> Here
        </span>
      ) : (
        <button type="button" className="btn small" disabled={!!down || asking || word === "Won't fit"} title={word === "Won't fit" ? `It needs about ${ram(at!.need)}; ${ram(budget)} can go to models here` : undefined} aria-label={`Get ${name}`} onClick={onGet}>
          {down ? (
            `${down.total ? Math.floor((down.done / down.total) * 100) : 0}%`
          ) : (
            <>
              <Icon name="download" size={14} /> Get
            </>
          )}
        </button>
      )}
    </div>
  );
}
