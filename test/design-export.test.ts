// What an export is called, how big it is, and the two files written by hand: a ZIP and a PDF that other programs open.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { deflateSync, inflateSync } from "node:zlib";
import { crc32, fileBase, fileNames, mostTimes, pdfOf, readSize, sizeText, timesOf, withSize, zipOf } from "../src/client/design/export-files.js";
import { cleanExports, type DesignExport } from "../src/design-model.js";

test("a size is so many times, or so many pixels wide", () => {
  assert.deepEqual(["2x", "1.5×", "3", "0,5x", ".5"].map(readSize), [{ scale: 2 }, { scale: 1.5 }, { scale: 3 }, { scale: 0.5 }, { scale: 0.5 }]);
  assert.deepEqual(["800w", "640 px", "1200", "300 wide"].map((s) => readSize(s)?.width), [800, 640, 1200, 300]);
  assert.deepEqual(["", "9x", "0", "9000w", "10w", "big", "2y", "-2x"].map(readSize), Array(8).fill(null));
  const x: DesignExport = { type: "jpg", scale: 1, width: 800, name: "hero" };
  assert.equal(sizeText(x), "800w");
  assert.deepEqual(withSize(x, { scale: 3 }), { type: "jpg", scale: 3, name: "hero" });
  assert.equal(timesOf(x, 400), 2);
  assert.equal(mostTimes(1000, 4000), 2);
  assert.deepEqual(cleanExports([{ type: "png", scale: 2, width: 99999 }, { type: "png", scale: 99, width: "4" }, { type: "exe", scale: 1 }]), [{ type: "png", scale: 2, width: 8000 }, { type: "png", scale: 8 }]);
});

test("a file's name holds on any system, and no two are the same", () => {
  assert.deepEqual(["Card / Large", "a:b*c?.", "  ", "..", "con", "Héllo “x”", 'say "hi"'].map(fileBase), ["Card Large", "a b c", "Design", "Design", "con file", "Héllo “x”", "say hi"]);
  const png = (scale: number, more: Partial<DesignExport> = {}): DesignExport => ({ type: "png", scale, ...more });
  assert.deepEqual(
    fileNames([
      { name: "Button", x: png(1) },
      { name: "Button", x: png(2) },
      { name: "button", x: png(2) },
      { name: "Button", x: png(1, { width: 800 }) },
      { name: "Button", x: { type: "pdf", scale: 2 } },
      { name: "Card", x: png(3) },
      { name: "Card", x: png(3, { name: "hero" }) },
    ]),
    ["Button.png", "Button@2x.png", "button@2x 2.png", "Button-800w.png", "Button.pdf", "Card.png", "hero.png"],
  );
});

test("a ZIP another program opens", (t) => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const files = [{ name: "Button.png", bytes: Uint8Array.of(1, 2, 3) }, { name: "Käse “é”.txt", bytes: new TextEncoder().encode("hello") }];
  const zip = zipOf(files, new Date(2026, 11, 22, 13, 30, 10));
  const v = new DataView(zip.buffer);
  assert.deepEqual([v.getUint32(0, true), v.getUint32(zip.length - 22, true), v.getUint16(zip.length - 12, true)], [0x04034b50, 0x06054b50, 2]);
  if (process.platform === "win32") return t.skip("no unzip here");
  const dir = mkdtempSync(path.join(tmpdir(), "dz-zip-"));
  try {
    writeFileSync(path.join(dir, "a.zip"), zip);
    const out = execFileSync("python3", ["-I", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; [print(i.filename, len(z.read(i)), i.date_time) for i in z.infolist()]", path.join(dir, "a.zip")], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    assert.equal(out, "Button.png 3 (2026, 12, 22, 13, 30, 10)\nKäse “é”.txt 5 (2026, 12, 22, 13, 30, 10)\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a PDF: a page for each picture at the size it is on the board, and every object where the table says", () => {
  const rgb = Uint8Array.from({ length: 2 * 2 * 3 }, (_, i) => i * 20);
  const pdf = Buffer.from(pdfOf("Card (1) \\ “é”", [
    { w: 400, h: 300, image: { width: 2, height: 2, as: "flate", bytes: deflateSync(rgb) } },
    { w: 100, h: 40_000, image: { width: 1, height: 1, as: "jpeg", bytes: Uint8Array.of(255, 216, 255) } },
  ]));
  const text = pdf.toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4\n") && text.endsWith("%%EOF\n"));
  assert.match(text, /\/Count 2 \/Kids \[4 0 R 7 0 R\]/);
  assert.match(text, /\/MediaBox \[0 0 300 225\]/);
  assert.match(text, /\/MediaBox \[0 0 36 14400\]/, "no longer than a page may be");
  const start = Number(/startxref\n(\d+)/.exec(text)![1]);
  const rows = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(rows.length, 9);
  rows.forEach((at, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, at), `object ${i + 1}`));
  const image = rows[5]!;
  const from = text.indexOf("stream\n", image) + 7;
  const length = Number(/\/Length (\d+)/.exec(text.slice(image))![1]);
  assert.deepEqual(new Uint8Array(inflateSync(pdf.subarray(from, from + length))), rgb);
  assert.match(text, /\/Title <FEFF00430061/);
});
