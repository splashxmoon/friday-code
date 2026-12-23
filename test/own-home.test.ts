// A Friday with a home of its own writes nothing outside it (src/own-home.ts). On 2026-12-22 one of these tests had written over the
// person's real ~/.agents/skills/friday-backdrop/SKILL.md: startLocal was given a folder in the temp folder, and the skill went to
// homedir()'s all the same.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { fridayHome, personHome, useFridayHome } from "../src/own-home.js";

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Every file under a folder, relative to it. */
async function filesIn(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const at = path.join(d, e.name);
      if (e.isDirectory()) await walk(at);
      else out.push(path.relative(dir, at).split(path.sep).join("/"));
    }
  };
  await walk(dir);
  return out.sort();
}

test("which home Friday writes the person's files in: theirs for ~/.friday, its own for any other", async (t) => {
  const real = path.join(path.sep, "home", "ada");
  assert.equal(personHome(path.join(real, ".friday"), real, {}), real);
  // A test's, or a second copy's: inside the folder it was given.
  assert.equal(personHome(path.join(path.sep, "tmp", "friday-x"), real, {}), path.join(path.sep, "tmp", "friday-x"));
  assert.equal(personHome(path.join(path.sep, "tmp", "spec-1", ".friday"), real, {}), path.join(path.sep, "tmp", "spec-1"));
  assert.equal(personHome(path.join(real, "friday-dev"), real, {}), path.join(real, "friday-dev"), "in the person's home, and still not theirs to write");
  // Kept running as a service with its data elsewhere (a linked computer): that computer's Friday, unless it has one already.
  const box = await mkdtemp(path.join(tmpdir(), "friday-box-"));
  t.after(() => rm(box, { recursive: true, force: true }));
  const data = path.join(box, ".friday-linked", "data");
  assert.equal(personHome(data, box, { FRIDAY_SERVICE: "1" }), box);
  await mkdir(path.join(box, ".friday"), { recursive: true });
  await writeFile(path.join(box, ".friday", "secret"), "x");
  assert.equal(personHome(data, box, { FRIDAY_SERVICE: "1" }), data);
});

test("the folder startLocal was given is the one everything in the process asks for, over FRIDAY_HOME", () => {
  const was = process.env.FRIDAY_HOME;
  try {
    delete process.env.FRIDAY_HOME;
    assert.equal(fridayHome(), path.join(homedir(), ".friday"));
    process.env.FRIDAY_HOME = path.join(path.sep, "a");
    assert.equal(fridayHome(), path.resolve(path.sep, "a"));
    useFridayHome(path.join(path.sep, "b"));
    assert.equal(fridayHome(), path.resolve(path.sep, "b"));
    useFridayHome(null);
    assert.equal(fridayHome(), path.resolve(path.sep, "a"));
  } finally {
    useFridayHome(null);
    if (was === undefined) delete process.env.FRIDAY_HOME;
    else process.env.FRIDAY_HOME = was;
  }
});

test("a Friday started on a home of its own, its helper opened for Cursor too, leaves the real home as it was", { timeout: 120_000 }, async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "friday-own-home-"));
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 5 }));
  const real = path.join(base, "real");
  const own = path.join(base, "own");
  // The person's: a skill Friday wrote for them, theirs to keep.
  const skill = path.join(real, ".agents", "skills", "friday-backdrop", "SKILL.md");
  await mkdir(path.dirname(skill), { recursive: true });
  await writeFile(skill, "<!-- Friday writes this file. Take this line out to keep your own changes. -->\nThe real one.\n");
  const before = await filesIn(real);
  const script = path.join(base, "start.mts");
  await writeFile(
    script,
    `import { startLocal } from ${JSON.stringify(pathToFileURL(path.join(ROOT, "src", "local", "start.ts")).href)};
import { ensureCursorEntry, openFridayMcp } from ${JSON.stringify(pathToFileURL(path.join(ROOT, "src", "runner", "friday-mcp.ts")).href)};
const friday = await startLocal({ home: ${JSON.stringify(own)}, port: 0 });
const f = await openFridayMcp({ tools: async () => ({ tools: [] }), call: async () => ({ output: "" }) }, process.execPath);
await ensureCursorEntry(f.spec);
await fetch(friday.url + "/api/version", { headers: { "x-friday-key": friday.key } });
await new Promise((r) => setTimeout(r, 1500));
f.close();
await friday.close();
process.exit(0);
`,
  );
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: real, USERPROFILE: real, FRIDAY_NO_TELEMETRY: "1", FRIDAY_NO_TOOL_UPDATES: "1" };
  for (const k of ["FRIDAY_HOME", "FRIDAY_STATE_DIR", "FRIDAY_SERVICE", "XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME"]) delete env[k];
  await run(process.execPath, ["--import", "tsx", script], { cwd: ROOT, env, timeout: 100_000 });
  assert.deepEqual(await filesIn(real), before, "nothing new in the real home");
  assert.match(await readFile(skill, "utf8"), /The real one\./, "and its skill as it was");
  // What it writes for the person's other programs is in its own.
  const mine = await filesIn(own);
  assert.ok(mine.includes(".agents/skills/friday-backdrop/SKILL.md"), mine.join("\n"));
  assert.ok(mine.includes(".cursor/mcp.json"));
  assert.match(await readFile(path.join(own, ".agents", "skills", "friday-backdrop", "SKILL.md"), "utf8"), new RegExp(own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});
