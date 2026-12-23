import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, readFile, rm, utimes, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { seesPictures } from "../src/design-sees.js";
import { designPrompt, pastOf } from "../src/designs.js";
import type { DesignDoc } from "../src/design-model.js";

// Pictures sent with an ask on the Design page reach the coding tool as pictures, and leave nothing behind (runner/ask.ts; design
// page gaps.md 5: a picture added in the chat was never seen by the tool).

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(30, 3)]);
const url = (kind: string, b: Buffer) => `data:image/${kind};base64,${b.toString("base64")}`;

/** A tool that writes down what it was handed, opens the files it was told of, and answers as Claude Code's stream-json. */
const FAKE = `#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
let input = ""; process.stdin.on("data", (d) => (input += d)); process.stdin.on("end", () => {
  const files = [...input.matchAll(/^- (.*picture-\\d+\\.\\w+)$/gm)].map((m) => ({ file: m[1], data: readFileSync(m[1]).toString("base64") }));
  writeFileSync(process.env.ASK_SAW, JSON.stringify({ args: process.argv.slice(2), input, cwd: process.cwd(), files }));
  if (input.includes("hang")) return setInterval(() => {}, 1000);
  if (input.includes("break")) { process.stderr.write("it broke"); process.exit(3); }
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Seen." }) + "\\n");
});
`;
async function setup(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), "friday-askpics-"));
  const was = { ...process.env };
  t.after(async () => {
    for (const k of Object.keys(process.env)) if (!(k in was)) delete process.env[k];
    Object.assign(process.env, was);
    await rm(dir, { recursive: true, force: true });
  });
  const bin = path.join(dir, "tool.mjs");
  await writeFile(bin, FAKE);
  await chmod(bin, 0o755);
  // Its own temp folder, so what is left behind is this test's alone.
  const tmp = path.join(dir, "tmp");
  await mkdir(tmp);
  Object.assign(process.env, { FRIDAY_CLAUDE_BIN: bin, FRIDAY_AMP_BIN: bin, ASK_SAW: path.join(dir, "saw.json"), TMPDIR: tmp, TEMP: tmp, TMP: tmp, FRIDAY_NO_TELEMETRY: "1" });
  const { askCli } = await import("../src/runner/ask.js");
  const { scratch } = await import("../src/runner/ask-folder.js");
  const saw = async () => JSON.parse(await readFile(path.join(dir, "saw.json"), "utf8")) as { args: string[]; input: string; cwd: string; files: { file: string; data: string }[] };
  const left = async () => (await readdir(scratch()).catch(() => [])).filter((n) => n.startsWith("pictures-"));
  return { dir, tmp, askCli, scratch, saw, left };
}
const ask = { system: "You draw.", prompt: "Like this" };

test("Claude Code is handed the pictures in its message, and the files are gone after", async (t) => {
  const { askCli, saw, left } = await setup(t);
  const r = await askCli({ ...ask, tool: "claude", lean: true, pictures: [url("png", PNG), url("jpeg", JPG)] });
  assert.deepEqual(r, { text: "Seen.", pictures: 2 });
  const { args, input } = await saw();
  assert.equal(args[args.indexOf("--input-format") + 1], "stream-json");
  const content = JSON.parse(input).message.content;
  assert.deepEqual(content.map((c: { type: string }) => c.type), ["text", "image", "image"]);
  assert.equal(content[0].text, "Like this", "with nothing about files it has no way to open");
  assert.deepEqual([content[1].source.media_type, content[1].source.data], ["image/png", PNG.toString("base64")]);
  assert.deepEqual([content[2].source.media_type, content[2].source.data], ["image/jpeg", JPG.toString("base64")]);
  assert.deepEqual(await left(), []);
});

test("without pictures an ask is as it was", async (t) => {
  const { askCli, saw } = await setup(t);
  assert.deepEqual(await askCli({ ...ask, tool: "claude", lean: true }), { text: "Seen." });
  const { args, input } = await saw();
  assert.deepEqual([args.includes("--input-format"), input], [false, "Like this"]);
});

test("a tool that opens files itself is told where they are, inside the folder it answers in", async (t) => {
  const { askCli, saw, left } = await setup(t);
  await askCli({ ...ask, tool: "amp", pictures: [url("png", PNG)] });
  const { files, cwd } = await saw();
  assert.deepEqual(files.map((f) => f.data), [PNG.toString("base64")]);
  assert.match(files[0]!.file.replace(/\\/g, "/"), new RegExp(`${path.basename(cwd)}/pictures-[^/]+/picture-1\\.png$`));
  assert.deepEqual(await left(), []);
});

test("the files go when it fails and when it is stopped, and those a crash left behind go a day later", async (t) => {
  const { scratch, askCli, left, tmp, dir } = await setup(t);
  await assert.rejects(askCli({ ...ask, prompt: "break", tool: "claude", pictures: [url("png", PNG)] }));
  assert.deepEqual(await left(), []);
  const stop = new AbortController();
  const going = askCli({ ...ask, prompt: "hang", tool: "claude", pictures: [url("png", PNG)] }, undefined, stop.signal);
  await rm(path.join(dir, "saw.json"), { force: true });
  for (let i = 0; i < 300 && !existsSync(path.join(dir, "saw.json")); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await left()).length, 1, "there while it runs");
  stop.abort();
  await assert.rejects(going, /Stopped/);
  assert.deepEqual(await left(), []);
  const old = path.join(scratch(), "pictures-old");
  const fresh = path.join(scratch(), "pictures-now");
  await mkdir(old);
  await mkdir(fresh);
  await utimes(old, new Date(0), new Date(0));
  await askCli({ ...ask, tool: "claude", pictures: [url("png", PNG)] });
  assert.deepEqual(await left(), ["pictures-now"], "another ask's, going on now, is left alone");
});

test("only pictures, and only so many", async (t) => {
  const { askCli, left } = await setup(t);
  for (const bad of ["data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,aGk=", "../../etc/passwd", "data:image/png;base64,no spaces here"]) await assert.rejects(askCli({ ...ask, tool: "claude", pictures: [bad] }), /couldn't be read/);
  await assert.rejects(askCli({ ...ask, tool: "claude", pictures: Array(9).fill(url("png", PNG)) }), /at most/);
  assert.deepEqual(await left(), []);
});

test("which models only read words", () => {
  for (const m of ["", "auto", "opus", "claude-opus-5-5", "gpt-6.2-sol", "gemini-3-pro", "router/anthropic/claude-sonnet-5", "moonshot/kimi-k2.5", "glm-4.6v", "zai/glm-4.5v-air", "qwen3-vl-32b", "llama-3.2-90b-vision", "high", "anything-new"]) assert.equal(seesPictures(m), true, m);
  for (const m of ["deepseek-chat", "router/deepseek/deepseek-v3.2", "gpt-oss-120b", "glm-4.6", "zai/glm-5", "qwen3-coder", "qwen2.5-coder:32b", "kimi-k2", "llama-3.3-70b", "devstral-small", "grok-code-fast-1", "o3-mini"]) assert.equal(seesPictures(m), false, m);
});

const doc: DesignDoc = { id: "d1", name: "x", frames: [], tokens: [], notes: [], uses: [], rev: 1, by: "", createdAt: 0, updatedAt: 0 };
test("the tool is told which picture is which", () => {
  const say = (o: object) => designPrompt({ ask: { text: "Like this" }, doc, ...o });
  assert.doesNotMatch(say({}), /[Pp]icture/);
  assert.match(say({ look: true }), /^Like this\n\nPicture 1 is what is selected, as it looks now\.\n\n/);
  assert.match(say({ look: true, refs: 2 }), /Pictures 2 to 3 are for reference/);
  assert.match(say({ refs: 1 }), /Picture 1 is for reference.*If you can't see a picture, say so first in <say>/);
  assert.match(say({ refs: 1, again: true }), /sent with something asked before/);
});

test("the chat's past, short however long it is: the newest with what came of them, and what was undone or came to nothing", () => {
  const drew = (name: string) => `<say>Here it is.</say><frame name="${name}" w="300"><div></div></frame>`;
  assert.equal(pastOf([]), "");
  const p = pastOf([{ id: "a", text: "A card", answer: drew("Card") }, { id: "b", text: "Make\nit red", answer: '<edit node="n1"><button data-name="Buy"></button></edit>' }, { id: "c", text: "Bigger", answer: "", status: "failed" }, { id: "d", text: "Wider", answer: drew("Card"), status: "stopped" }], new Set(["b"]));
  assert.match(p, /- "A card": drew Card; you said "Here it is\."\n- "Make it red": the person undid it\n- "Bigger": it failed, nothing came of it\n- "Wider": stopped before it was finished$/);
  const many = pastOf(Array.from({ length: 400 }, (_, i) => ({ id: `q${i}`, text: `Ask ${i} ${"word ".repeat(100)}`, answer: drew(`Frame ${i}`) })));
  assert.ok(many.length < 2700, `${many.length}`);
  assert.match(many, /Ask 399/);
  assert.match(many, /\d+ older left out/);
});
