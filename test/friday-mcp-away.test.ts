import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { after, test } from "node:test";
import { keptListFile, openFridayMcp, type CallHow, type FridayMcp, type MeshAnswer } from "../src/runner/friday-mcp.js";

/**
 * Friday's helper when Friday is away, slow, back again, or cut off half way (2026-12-22). A tool that started while Friday was away
 * was given an empty list and never told of the real one, and a call made then failed at once.
 */
const dir = await mkdtemp(path.join(tmpdir(), "friday-away-"));
process.env.FRIDAY_STATE_DIR = path.join(dir, "state");
process.env.FRIDAY_MCP_COME_BACK_MS = "400";
after(() => rm(dir, { recursive: true, force: true }));

const QUICK = { FRIDAY_MCP_RETRY_MS: "60,60,60", FRIDAY_MCP_WATCH_MS: "80", FRIDAY_MCP_FIRST_MS: "300", FRIDAY_MCP_PATIENT_MS: "300", FRIDAY_MCP_AWAY_MS: "3000" };
const tool = (name: string) => ({ name, description: name, inputSchema: { type: "object" } });
const names = (r: { result: { tools: { name: string }[] } }) => r.result.tools.map((t) => t.name);
const until = async (ok: () => boolean, what: string, ms = 5000) => {
  for (const end = Date.now() + ms; !ok(); await new Promise((r) => setTimeout(r, 15))) if (Date.now() > end) assert.fail(`never: ${what}`);
};

function helper(spec: FridayMcp, env: Record<string, string> = {}) {
  const child = spawn(spec.command, spec.args, { env: { ...process.env, ...spec.env, ...QUICK, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  const waiting = new Map<number, (m: any) => void>();
  const heard: string[] = [];
  createInterface({ input: child.stdout! }).on("line", (l) => {
    const m = JSON.parse(l);
    if (m.id === undefined) heard.push(m.method);
    else waiting.get(m.id)?.(m);
  });
  let n = 0;
  const send = (m: unknown) => child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", ...(m as object) })}\n`);
  return {
    child: child as ChildProcess,
    heard,
    last: () => n,
    note: (method: string, params: unknown) => send({ method, params }),
    ask: (method: string, params: unknown = {}) =>
      new Promise<any>((resolve) => {
        const id = ++n;
        waiting.set(id, resolve);
        send({ id, method, params });
      }),
    close: () => child.kill(),
  };
}

/** The runner's way in, with a door in front of it that can be shut, or cut a connection half way. */
async function behindADoor(spec: FridayMcp) {
  const real = new URL(await readFile(spec.env.FRIDAY_MESH_FILE!, "utf8"));
  const door = { cutAfterAsk: 0, cutAnswer: 0, seen: 0 };
  const server = net.createServer((c) => {
    const up = net.connect(Number(real.port), "127.0.0.1");
    for (const s of [c, up]) s.on("error", () => {});
    c.on("close", () => up.destroy());
    up.on("close", () => c.destroy());
    c.on("data", (d) => {
      up.write(d);
      if (!String(d).includes("/call")) return;
      door.seen++;
      // Read by the runner, and the connection goes before any answer.
      if (door.cutAfterAsk > 0) setTimeout(() => (door.cutAfterAsk--, c.destroy()), 60);
    });
    up.on("data", (d) => {
      // The answer was on its way: headers through, the body lost.
      if (door.cutAnswer > 0 && String(d).includes("output")) return void (door.cutAnswer--, c.destroy());
      c.write(d);
    });
  });
  const port = await new Promise<number>((r) => server.listen(0, "127.0.0.1", () => r((server.address() as net.AddressInfo).port)));
  const file = path.join(dir, `door-${port}.url`);
  await writeFile(file, `http://127.0.0.1:${port}${real.pathname}`);
  return {
    door,
    spec: { ...spec, env: { ...spec.env, FRIDAY_MESH_FILE: file } },
    file,
    shut: () => new Promise<void>((r) => server.close(() => r())),
    open: () => new Promise<void>((r) => server.listen(port, "127.0.0.1", () => r())),
  };
}

test("a tool that starts while Friday is away is told when its tools arrive, and then lists them", async () => {
  let away = true;
  const o = await openFridayMcp({ tools: async (): Promise<MeshAnswer> => (away ? { away: true } : { tools: [tool("ask_agent"), tool("read_session")], instructions: "You are one of several agents." }), call: async () => ({ output: "" }) }, process.execPath);
  const h = helper(o.spec);
  try {
    await h.ask("initialize");
    assert.deepEqual(names(await h.ask("tools/list")), [], "nothing to give yet, and it doesn't hold the tool up for good");
    away = false;
    await until(() => h.heard.includes("notifications/tools/list_changed"), "the tool is told");
    assert.deepEqual(names(await h.ask("tools/list")), ["ask_agent", "read_session"]);
  } finally {
    h.close();
    o.close();
  }
});

test("a tool that starts while Friday is slow waits the moment it takes, and gets the real list and instructions first time", async () => {
  const o = await openFridayMcp(
    {
      tools: async () => {
        await new Promise((r) => setTimeout(r, 450));
        return { tools: [tool("ask_agent")], instructions: "Talk to the others." };
      },
      call: async () => ({ output: "" }),
    },
    process.execPath,
  );
  const h = helper(o.spec);
  try {
    assert.equal((await h.ask("initialize")).result.instructions, "Talk to the others.");
    assert.deepEqual(names(await h.ask("tools/list")), ["ask_agent"]);
    assert.deepEqual(h.heard, [], "it was never told anything else");
  } finally {
    h.close();
    o.close();
  }
});

test("a tool that never asks again still starts with the list Friday last had, and hears when the live one differs", async () => {
  let now: MeshAnswer = { tools: [tool("ask_agent")], instructions: "As it was." };
  const o = await openFridayMcp({ tools: async () => now, call: async () => ({ output: "" }) }, process.execPath);
  const kept = keptListFile(o.urlFile);
  await until(() => existsSync(kept), "the runner keeps its list as it opens, before any tool starts");
  now = { away: true };
  const h = helper(o.spec);
  try {
    assert.equal((await h.ask("initialize")).result.instructions, "As it was.");
    assert.deepEqual(names(await h.ask("tools/list")), ["ask_agent"]);
    now = { tools: [tool("ask_agent"), tool("manage_threads")] };
    await until(() => h.heard.length === 1, "told of the live one");
    assert.deepEqual(names(await h.ask("tools/list")), ["ask_agent", "manage_threads"]);
  } finally {
    h.close();
    o.close();
  }
  assert.equal(existsSync(kept), false, "and it goes with the runner's way in");
});

test("any list that changes is told, not only a lone agent's, and one that doesn't is not", async () => {
  let now: MeshAnswer = { tools: [tool("a")], instructions: "You are one of several agents." };
  const o = await openFridayMcp({ tools: async () => now, call: async () => ({ output: "" }) }, process.execPath);
  const h = helper(o.spec);
  try {
    await h.ask("initialize");
    await h.ask("tools/list");
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(h.heard, []);
    now = { tools: [tool("a"), tool("b")] };
    await until(() => h.heard.length === 1, "told once");
    // Friday away for a while after that takes nothing from the tool.
    now = { away: true };
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(names(await h.ask("tools/list")), ["a", "b"]);
    assert.equal(h.heard.length, 1);
  } finally {
    h.close();
    o.close();
  }
});

test("a call made while Friday is away waits for it, and is done once", async () => {
  const done: string[] = [];
  const o = await openFridayMcp({ tools: async () => ({ tools: [tool("message_session")] }), call: async (_n, a) => (done.push(String(a.text)), { output: "Sent." }) }, process.execPath);
  const d = await behindADoor(o.spec);
  await d.shut();
  const h = helper(d.spec);
  try {
    const said = h.ask("tools/call", { name: "message_session", arguments: { text: "one" } });
    await new Promise((r) => setTimeout(r, 700));
    assert.deepEqual(done, []);
    await d.open();
    assert.deepEqual((await said).result, { content: [{ type: "text", text: "Sent." }] });
    assert.deepEqual(done, ["one"]);
  } finally {
    h.close();
    await d.shut();
    o.close();
  }
});

test("a call whose connection drops half way, or whose answer is lost on the way, finds its answer and is done once", async () => {
  const done: { id: string; text: string }[] = [];
  const o = await openFridayMcp(
    {
      tools: async () => ({ tools: [tool("message_session")] }),
      call: async (_n, a, _s, how: CallHow) => {
        done.push({ id: how.id, text: String(a.text) });
        await new Promise((r) => setTimeout(r, 250));
        return { output: `Sent ${String(a.text)}.` };
      },
    },
    process.execPath,
  );
  const d = await behindADoor(o.spec);
  const h = helper(d.spec);
  try {
    d.door.cutAfterAsk = 1;
    assert.equal((await h.ask("tools/call", { name: "message_session", arguments: { text: "half way" } })).result.content[0].text, "Sent half way.");
    assert.equal(d.door.seen, 2, "asked twice");
    d.door.cutAnswer = 1;
    assert.equal((await h.ask("tools/call", { name: "message_session", arguments: { text: "at the end" } })).result.content[0].text, "Sent at the end.");
    assert.equal(d.door.seen, 4, "asked twice again");
    assert.deepEqual(done.map((x) => x.text), ["half way", "at the end"], "each done once");
    assert.notEqual(done[0]!.id, done[1]!.id);
  } finally {
    h.close();
    await d.shut();
    o.close();
  }
});

test("given up, it says whether anything may have been done", async () => {
  const o = await openFridayMcp({ tools: async () => ({ tools: [tool("message_session")] }), call: () => new Promise(() => {}) }, process.execPath);
  const d = await behindADoor(o.spec);
  const h = helper(d.spec, { FRIDAY_MCP_AWAY_MS: "600" });
  try {
    d.door.cutAfterAsk = 1;
    const maybe = h.ask("tools/call", { name: "message_session", arguments: {} });
    await until(() => d.door.seen === 1 && d.door.cutAfterAsk === 0, "cut once");
    await d.shut();
    const a = (await maybe).result;
    assert.equal(a.isError, true);
    assert.match(a.content[0].text, /may have been done: look before you do it again/);
    const never = (await h.ask("tools/call", { name: "message_session", arguments: {} })).result;
    assert.match(never.content[0].text, /couldn't be reached, so nothing was done/);
  } finally {
    h.close();
    o.close();
  }
});

test("what Friday says no to is never asked again", async () => {
  let n = 0;
  const o = await openFridayMcp({ tools: async () => ({ tools: [tool("x")] }), call: async () => (n++, { output: "No.", isError: true }) }, process.execPath);
  const h = helper(o.spec);
  try {
    assert.deepEqual((await h.ask("tools/call", { name: "x", arguments: {} })).result, { content: [{ type: "text", text: "No." }], isError: true });
    assert.equal(n, 1);
    // Its way in closed (the lane ended): said at once, not waited on.
    o.close();
    const at = Date.now();
    assert.match((await h.ask("tools/call", { name: "x", arguments: {} })).result.content[0].text, /has ended, so nothing was done/);
    assert.ok(Date.now() - at < 1500);
  } finally {
    h.close();
    o.close();
  }
});

test("a call the tool cancels stops at once; one whose connection never comes back stops after a moment", async () => {
  const [stopped, begun]: [string[], string[]] = [[], []];
  const o = await openFridayMcp(
    {
      tools: async () => ({ tools: [tool("ask_agent")] }),
      call: (_n, a, signal) => new Promise((r) => (begun.push(String(a.q)), signal).addEventListener("abort", () => (stopped.push(String(a.q)), r({ output: "Stopped.", isError: true })), { once: true })),
    },
    process.execPath,
  );
  const h = helper(o.spec);
  // Long, so a call stopped by the cancel is never mistaken for one stopped for its connection being gone.
  process.env.FRIDAY_MCP_COME_BACK_MS = "20000";
  try {
    void h.ask("tools/call", { name: "ask_agent", arguments: { q: "cancelled" } });
    await until(() => begun.includes("cancelled"), "begun");
    h.note("notifications/cancelled", { requestId: h.last() });
    await until(() => stopped.includes("cancelled"), "stopped by the cancel");
    process.env.FRIDAY_MCP_COME_BACK_MS = "400";
    void h.ask("tools/call", { name: "ask_agent", arguments: { q: "killed" } });
    await until(() => begun.includes("killed"), "begun");
    h.child.kill("SIGKILL");
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(!stopped.includes("killed"), "a drop is given a moment to come back");
    await until(() => stopped.includes("killed"), "and then it stops");
  } finally {
    process.env.FRIDAY_MCP_COME_BACK_MS = "400";
    h.close();
    o.close();
  }
});

test("the helper ends with its tool: its input closed, or the tool killed while something else holds the pipe", async () => {
  const o = await openFridayMcp({ tools: async () => ({ tools: [tool("x")] }), call: async () => ({ output: "" }) }, process.execPath);
  try {
    const h = helper(o.spec);
    await h.ask("initialize");
    const gone = new Promise((r) => h.child.on("exit", r));
    h.child.stdin!.end();
    assert.equal(await Promise.race([gone, new Promise((r) => setTimeout(() => r("still here"), 3000))]), 0);

    if (process.platform === "win32") return;
    // A tool killed outright, its helper's pipes held open by another child of it.
    const wrapper = path.join(dir, "tool.mjs");
    await writeFile(
      wrapper,
      `import { spawn } from "node:child_process";
const c = spawn(process.execPath, ${JSON.stringify(o.spec.args)}, { stdio: ["inherit", "ignore", "ignore"], env: process.env });
console.log(c.pid);
setInterval(() => {}, 1000);`,
    );
    const t = spawn(process.execPath, [wrapper], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...o.spec.env, FRIDAY_MCP_PARENT_MS: "200" } });
    const pid = Number(await new Promise<string>((r) => t.stdout!.once("data", (d) => r(String(d)))));
    const alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(alive(), "there while its tool is");
    t.kill("SIGKILL");
    await until(() => !alive(), "gone after it", 8000);
  } finally {
    o.close();
  }
});
