import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import os from "node:os";

/**
 * The computer the local models run on, for the Models page's memory card: what it is ("MacBook Pro", "Apple M4 Pro") and how much
 * of its memory is in use now. Only the machine's kind is read: never its name on the network, its serial number or its owner's.
 */

const run = (bin: string, args: string[], ms = 4000) => new Promise<string>((ok) => execFile(bin, args, { timeout: ms, windowsHide: true }, (e, out) => ok(e ? "" : String(out))));

export interface Machine {
  /** "MacBook Pro", or "" where the system doesn't say. */
  kind: string;
  /** "M4 Pro", "AMD Ryzen 9 7950X", or "". */
  chip: string;
  /** Whether models run on its graphics cores here (Apple silicon): what lets a small one be called fast. */
  gpu: boolean;
}

/** "Apple M4 Pro" → "M4 Pro"; "Intel(R) Core(TM) i7-1185G7 @ 3.00GHz" → "Intel Core i7-1185G7". */
export const chipName = (model: string) =>
  model
    .replace(/\((R|TM|C)\)/gi, "")
    .replace(/\s*(CPU\s*)?@.*$/, "")
    .replace(/\s+(\d+-Core Processor|w\/ .*|with .* Graphics)\s*$/i, "")
    .replace(/^Apple\s+/, "")
    .replace(/\s+/g, " ")
    .trim();

let machine: Promise<Machine> | null = null;
export function thisMachine(): Promise<Machine> {
  return (machine ??= (async () => {
    const chip = chipName(os.cpus()[0]?.model ?? "");
    const gpu = process.platform === "darwin" && process.arch === "arm64";
    let kind = "";
    // "mini" leaves the serial number and the hardware ids out of what it prints.
    if (process.platform === "darwin") kind = /^\s*Model Name:\s*(.+)$/m.exec(await run("/usr/sbin/system_profiler", ["SPHardwareDataType", "-detailLevel", "mini"]))?.[1]?.trim() ?? "";
    // A laptop's or a maker's own name for it; a board somebody put in a case themselves says "To Be Filled By O.E.M.".
    else if (process.platform === "linux") kind = (await readFile("/sys/devices/virtual/dmi/id/product_name", "utf8").catch(() => "")).trim();
    if (/filled by|default string|system product name|^\W*$/i.test(kind)) kind = "";
    return { kind: kind.slice(0, 60), chip: chip.slice(0, 60), gpu };
  })());
}

/**
 * Memory apps could have now, from macOS's own counts. os.freemem() there is only the pages holding nothing at all, a few hundred
 * megabytes on a computer with plenty to give: files kept in case they're read again, and memory an app said may be taken back,
 * are free to whoever asks (what Activity Monitor leaves out of "Memory Used").
 */
export function macAvailable(vmStat: string): number | null {
  const page = Number(/page size of (\d+) bytes/.exec(vmStat)?.[1]);
  const pages = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+)\\.`, "m").exec(vmStat)?.[1] ?? NaN);
  const got = pages("Pages free") + pages("File-backed pages") + pages("Pages purgeable");
  return page && Number.isFinite(got) ? got * page : null;
}

let last: { at: number; free: number } | null = null;
/** What isn't in use now, in bytes; asked again at most every few seconds. */
export async function availableMemory(): Promise<number> {
  if (last && Date.now() - last.at < 4000) return last.free;
  const total = os.totalmem();
  const mac = process.platform === "darwin" ? macAvailable(await run("/usr/bin/vm_stat", [], 2000)) : null;
  last = { at: Date.now(), free: Math.min(total, mac ?? os.freemem()) };
  return last.free;
}

/**
 * The memory bar's parts, which always add up to the whole. `models` is what the models Friday runs take, worked out from their
 * files and context (local-plan.ts). Their weights are read straight from the file, and a system may count those pages as free to
 * take back; where less is in use than the models take, that is what happened, and they are taken out of what's free instead.
 * `forModels`: what another model could still have: the free memory, within the share this computer gives models at all.
 */
export function memoryParts(p: { total: number; budget: number; available: number; models: number }): { apps: number; free: number; forModels: number } {
  const used = Math.max(0, p.total - p.available);
  const apps = used >= p.models ? used - p.models : used;
  const free = Math.max(0, p.total - apps - p.models);
  return { apps, free, forModels: Math.max(0, Math.min(free, p.budget - p.models)) };
}
