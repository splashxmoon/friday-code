/**
 * Saving a file the person exports, saying only what happened: a link's download can't tell a Save from a Cancel, so the
 * page said "Saved" either way (settings-16, start-27). The save panel's own picker can, where the browser has it.
 */
interface Handle {
  name: string;
  createWritable: () => Promise<{ write: (d: Blob) => Promise<void>; close: () => Promise<void>; abort?: () => Promise<void> }>;
}
interface Folder {
  name: string;
  getFileHandle: (name: string, o?: { create?: boolean }) => Promise<Handle>;
  removeEntry?: (name: string) => Promise<void>;
}
type Picker = (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<Handle>;
type FolderPicker = (o: { id?: string; mode: "readwrite" }) => Promise<Folder>;
const pickers = globalThis as { showSaveFilePicker?: Picker; showDirectoryPicker?: FolderPicker };

export type SaveResult = "saved" | "cancelled" | "downloaded" | "failed" | "full";
/** `late`: making it took longer than a press counts for, so the save panel needs another one. */
const why = (e: unknown): "cancelled" | "failed" | "full" | "late" => ((n) => (n === "AbortError" ? "cancelled" : n === "SecurityError" ? "late" : n === "QuotaExceededError" ? "full" : "failed"))((e as Error)?.name);

async function put(h: Handle, blob: Blob): Promise<void> {
  const w = await h.createWritable();
  try {
    await w.write(blob);
    await w.close();
  } catch (e) {
    // What was written of it goes, and a file that was there before stays as it was.
    await w.abort?.().catch(() => {});
    throw e;
  }
}
function download(name: string, blob: Blob): "downloaded" {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  return "downloaded";
}

/** One file. `as`: what it was called in the end, which the person may have changed. */
export async function saveBlob(name: string, blob: Blob, description: string): Promise<{ result: SaveResult | "late"; as: string }> {
  const pick = pickers.showSaveFilePicker;
  if (typeof pick !== "function") return { result: download(name, blob), as: name };
  try {
    const h = await pick({ suggestedName: name, types: [{ description, accept: { [blob.type.split(";")[0]!]: [name.slice(name.lastIndexOf("."))] } }] });
    await put(h, blob);
    return { result: "saved", as: h.name || name };
  } catch (e) {
    return { result: why(e), as: name };
  }
}
/** Several, into a folder the person picks; one that is there already keeps its file, and the new one gets a number. Null where there is no picking a folder. */
export async function saveInFolder(files: readonly { name: string; blob: Blob }[]): Promise<{ result: Exclude<SaveResult, "downloaded"> | "late"; folder: string; saved: number } | null> {
  const pick = pickers.showDirectoryPicker;
  if (typeof pick !== "function") return null;
  let folder = "";
  let saved = 0;
  try {
    const dir = await pick({ id: "friday-export", mode: "readwrite" });
    folder = dir.name;
    for (const f of files) {
      const dot = f.name.lastIndexOf(".");
      const [base, end] = [f.name.slice(0, dot), f.name.slice(dot)];
      let as = f.name;
      const there = (n: string) => dir.getFileHandle(n).then(() => true, (e: unknown) => (e as Error)?.name !== "NotFoundError");
      for (let i = 2; await there(as); i++) as = `${base} ${i}${end}`;
      const h = await dir.getFileHandle(as, { create: true });
      try {
        await put(h, f.blob);
      } catch (e) {
        // Made just now for this, and empty: it isn't left behind.
        await dir.removeEntry?.(as).catch(() => {});
        throw e;
      }
      saved++;
    }
    return { result: "saved", folder, saved };
  } catch (e) {
    const said = why(e);
    return { result: folder && said !== "full" ? "failed" : said, folder, saved };
  }
}

export async function saveJson(name: string, text: string): Promise<SaveResult> {
  const { result } = await saveBlob(name, new Blob([text], { type: "application/json" }), "JSON");
  return result === "late" ? "failed" : result;
}

/** What to say after it: nothing for a cancel. */
export function savedWords(name: string, r: SaveResult): { ok: boolean; text: string } | null {
  if (r === "cancelled") return null;
  if (r === "full") return { ok: false, text: `Couldn't save ${name}: the disk is full.` };
  if (r === "failed") return { ok: false, text: `Couldn't save ${name}.` };
  return { ok: true, text: r === "saved" ? `Saved ${name}.` : `Downloading ${name}.` };
}
