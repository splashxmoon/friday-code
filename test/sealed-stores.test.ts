// Security audit 2026-12-11: the keys Friday keeps in its own files (connections.json, channels.json, models.json, github.json)
// are sealed with the system's store when there is one (local/vault.ts), each value on its own so the files still read as JSON.
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { isSealed, setVault } from "../src/local/vault.js";
import { hideSecrets } from "../src/secrets.js";

// Friday's folder and the home it sits in, this test's own, set before the stores are loaded.
const home = await mkdtemp(path.join(tmpdir(), "friday-sealed-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.FRIDAY_STATE_DIR = path.join(home, ".friday");
process.env.CODEX_HOME = path.join(home, ".codex");
const C = await import("../src/runner/connections.js");
const { ChannelsConfig } = await import("../src/channels/config.js");
const M = await import("../src/runner/own-models.js");
const G = await import("../src/runner/github.js");

// A stand-in for the Keychain: reversed text, and a switch for one that stopped answering.
let broken = false;
const fake = { seal: (t: string) => [...t].reverse().join(""), open: (x: string) => (broken ? (() => { throw new Error("locked"); })() : [...x].reverse().join("")) };
// Built from pieces, so this file holds nothing a secret scanner would flag.
const v = (name: string) => `${name}-` + "k9Xw2".repeat(5);
const stub = async () => ({ ok: true, at: Date.now(), tools: 1, names: ["one"] });

test("MCP servers: env, headers and a sign-in's tokens are sealed in the file, read plain, sealed from a plain file on the next write, and absent without the vault", async () => {
  const file = path.join(process.env.FRIDAY_STATE_DIR!, "connections.json");
  const envKey = v("env");
  const header = v("header");
  const access = v("access");
  const refresh = v("refresh");
  const client = v("client");
  setVault(fake);
  try {
    const a = await C.addConnection({ name: "stdio-one", transport: "stdio", command: "node", args: ["x.js"], env: { API_TOKEN: envKey }, needs: [] }, stub);
    const b = await C.addConnection({ name: "remote-one", transport: "http", url: "https://r.example/mcp", headers: { Authorization: `Bearer ${header}` }, needs: [] }, stub);
    assert.equal(a.env!.API_TOKEN, envKey, "what comes back is plain");
    let text = await readFile(file, "utf8");
    for (const s of [envKey, header]) assert.ok(!text.includes(s), "no plain key in the file");
    let j = JSON.parse(text);
    assert.ok(isSealed(j.servers[0].env.API_TOKEN) && isSealed(j.servers[1].headers.Authorization));
    assert.equal(j.servers[0].name, "stdio-one", "the rest reads as it did");
    let s = await C.readStore();
    assert.equal(s.servers[0]!.env!.API_TOKEN, envKey);
    assert.equal(s.servers[1]!.headers!.Authorization, `Bearer ${header}`);
    assert.equal((await C.mountedServers("codex")).find((m) => m.name === "remote-one")!.headers!.Authorization, `Bearer ${header}`, "a tool is handed the plain value");

    // From before: a plain file, a sign-in among it. The next write seals all of it.
    j.servers[0].env.API_TOKEN = envKey;
    j.servers[1].headers.Authorization = `Bearer ${header}`;
    j.servers[1].oauth = { clientId: "c1", clientSecret: client, authMethod: "client_secret_post", tokenEndpoint: "https://r.example/token", resource: "https://r.example/mcp", accessToken: access, refreshToken: refresh };
    await writeFile(file, JSON.stringify(j));
    s = await C.readStore();
    assert.equal(s.servers[1]!.oauth!.accessToken, access, "a plain file reads as before");
    await C.updateConnection(a.id, { enabled: false });
    text = await readFile(file, "utf8");
    for (const x of [envKey, header, access, refresh, client]) assert.ok(!text.includes(x), "sealed by the first write after");
    j = JSON.parse(text);
    assert.ok(isSealed(j.servers[1].oauth.accessToken) && isSealed(j.servers[1].oauth.refreshToken) && isSealed(j.servers[1].oauth.clientSecret));
    assert.equal(j.servers[1].oauth.clientId, "c1");
    s = await C.readStore();
    assert.deepEqual([s.servers[1]!.oauth!.accessToken, s.servers[1]!.oauth!.refreshToken, s.servers[1]!.oauth!.clientSecret], [access, refresh, client]);
    assert.equal(C.viewOf(s.servers[1]!).signedIn, true);

    // The vault gone: keys read as empty and the sign-in as not there, nothing throws, and the file is not set aside.
    for (const gone of ["locked", "none"]) {
      if (gone === "locked") broken = true;
      else setVault(null);
      s = await C.readStore();
      assert.equal(s.servers.length, 2);
      assert.equal(s.servers[0]!.env!.API_TOKEN, "");
      assert.equal(s.servers[1]!.headers!.Authorization, "");
      assert.equal(s.servers[1]!.oauth, undefined);
      assert.equal(C.viewOf(s.servers[1]!).signedIn, undefined, "it shows as needing signing in again");
      assert.deepEqual(C.viewOf(s.servers[0]!).envKeys, ["API_TOKEN"], "and which key it needs");
      // A write meanwhile keeps what couldn't be opened as it was.
      await C.updateConnection(a.id, { enabled: gone === "none" });
      broken = false;
    }
    setVault(fake);
    s = await C.readStore();
    assert.equal(s.servers[0]!.env!.API_TOKEN, envKey, "back with the vault");
    assert.equal(s.servers[1]!.oauth!.refreshToken, refresh);
    assert.equal(s.servers[0]!.enabled, true, "and the change made without it was kept");
    // A new key given without the vault takes the place of the one that couldn't be opened.
    setVault(null);
    const fresh = v("fresh");
    await C.updateConnection(a.id, { env: { API_TOKEN: fresh } });
    assert.equal((await C.readStore()).servers[0]!.env!.API_TOKEN, fresh);
    assert.equal((await C.readStore()).servers[1]!.oauth, undefined);
  } finally {
    broken = false;
    setVault(null);
  }
});

test("Slack and Linear: tokens and relay secrets are sealed in the file, read plain, known to the shield, sealed from a plain file on the next write, and absent without the vault", async () => {
  const file = path.join(home, "channels.json");
  const bot = "xo" + "xb-" + "1234567890-" + "AbCdEfGh".repeat(3);
  const app = "xa" + "pp-" + "1-A0-" + "AbCdEfGh".repeat(3);
  const relay = v("relay");
  const linRelay = v("linrelay");
  const access = v("linaccess");
  const refresh = v("linrefresh");
  const client = v("linclient");
  const all = [bot, app, relay, linRelay, access, refresh, client];
  setVault(fake);
  try {
    // From before: plain.
    await writeFile(file, JSON.stringify({ slack: { bot, app, team: { id: "T1", name: "Team" } }, slackRelay: { id: "r1", secret: relay }, linear: { clientId: "lc", clientSecret: client, access, refresh, teams: { t1: "/code/app" } } }));
    let cfg = new ChannelsConfig(file);
    assert.equal(cfg.read().slack!.bot, bot, "a plain file reads as before");
    assert.equal(hideSecrets(`relay is ${relay} and ${client}`).hidden, 2, "the shield knows them by their values once read");
    cfg.patch("linearRelay", { id: "l1", secret: linRelay });
    assert.ok(hideSecrets(`it is ${linRelay}`).hidden >= 1, "and one just written");
    const text = await readFile(file, "utf8");
    for (const s of all) assert.ok(!text.includes(s), "no plain secret in the file after the first write");
    const j = JSON.parse(text);
    assert.ok(isSealed(j.slack.bot) && isSealed(j.slack.app) && isSealed(j.slackRelay.secret) && isSealed(j.linearRelay.secret) && isSealed(j.linear.access) && isSealed(j.linear.refresh) && isSealed(j.linear.clientSecret));
    assert.deepEqual([j.slack.team.name, j.slackRelay.id, j.linear.clientId, j.linear.teams.t1], ["Team", "r1", "lc", "/code/app"], "the rest reads as it did");
    assert.equal(cfg.read().linearRelay!.secret, linRelay, "what the app holds is plain");
    cfg = new ChannelsConfig(file);
    const got = cfg.read();
    assert.deepEqual([got.slack!.bot, got.slack!.app, got.slackRelay!.secret, got.linearRelay!.secret, got.linear!.access, got.linear!.refresh, got.linear!.clientSecret], all);

    // The vault gone: each reads as not connected, nothing throws, and a write keeps what couldn't be opened.
    setVault(null);
    cfg = new ChannelsConfig(file);
    assert.deepEqual(cfg.read(), {});
    const made = v("newrelay");
    cfg.patch("slackRelay", { id: "r2", secret: made });
    const after = JSON.parse(await readFile(file, "utf8"));
    assert.equal(after.slackRelay.secret, made, "no vault: kept as before");
    assert.equal(after.slack.bot, j.slack.bot, "still there, sealed, for when the vault is back");
    assert.equal(after.linear.access, j.linear.access);
    cfg.patch("linear", null);
    assert.equal(JSON.parse(await readFile(file, "utf8")).linear, undefined, "removed by the person: gone");
    setVault(fake);
    assert.equal(new ChannelsConfig(file).read().slack!.bot, bot);
    broken = true;
    assert.equal(new ChannelsConfig(file).read().slack, undefined, "a keyring that stopped answering: not connected, and no throw");
  } finally {
    broken = false;
    setVault(null);
  }
});

test("your own models: a key is sealed in the file, used plain, sealed from a plain file on the next write, and absent without the vault", async () => {
  const file = path.join(home, ".friday", "models.json");
  const key = v("modelkey");
  setVault(fake);
  try {
    const { model } = await M.saveOwnModel({ baseUrl: "https://llm.example/v1", model: "big-one", apiKey: key });
    assert.equal(model.hasKey, true);
    let text = await readFile(file, "utf8");
    assert.ok(!text.includes(key));
    const j = JSON.parse(text);
    assert.ok(isSealed(j.models[0].apiKey));
    assert.equal(j.models[0].model, "big-one");
    assert.equal((await M.ownModelById(model.id))!.apiKey, key);

    // From before: plain. Read as it is, and sealed by the next save.
    await writeFile(file, JSON.stringify({ models: [{ ...j.models[0], apiKey: key }] }));
    assert.equal((await M.ownModelById(model.id))!.apiKey, key);
    await M.saveOwnModel({ id: model.id, name: "Big" });
    text = await readFile(file, "utf8");
    assert.ok(!text.includes(key) && isSealed(JSON.parse(text).models[0].apiKey));
    assert.equal((await M.ownModelById(model.id))!.apiKey, key);

    // The vault gone: the model is there without its key, and a save keeps the sealed key while it stays at its address.
    setVault(null);
    assert.equal((await M.ownModelById(model.id))!.apiKey, undefined);
    assert.equal((await M.listOwnModels()).models[0]!.hasKey, false, "it shows as needing its key again");
    await M.saveOwnModel({ id: model.id, name: "Bigger" });
    setVault(fake);
    assert.equal((await M.ownModelById(model.id))!.apiKey, key);
    // Moved to another address without the vault: the key that couldn't be opened doesn't go along.
    setVault(null);
    await M.saveOwnModel({ id: model.id, baseUrl: "https://other.example/v1" });
    setVault(fake);
    assert.equal((await M.ownModelById(model.id))!.apiKey, undefined);
  } finally {
    setVault(null);
  }
});

test("the GitHub login Friday saved: its token is sealed in the file, read plain, sealed as a plain one is first read, and absent without the vault", async () => {
  const file = path.join(home, ".friday", "github.json");
  const token = "gh" + "o_" + "Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78";
  setVault(fake);
  try {
    await G.writeSaved({ login: "ann", token });
    assert.ok(!(await readFile(file, "utf8")).includes(token));
    assert.equal((await G.readSaved())!.token, token);
    // From before: plain.
    await writeFile(file, JSON.stringify({ login: "ann", token }));
    assert.equal((await G.readSaved())!.token, token);
    const kept = JSON.parse(await readFile(file, "utf8"));
    assert.ok(isSealed(kept.token) && kept.login === "ann", "sealed on its first read");
    broken = true;
    assert.deepEqual(await G.readSaved(), { login: "ann" });
    broken = false;
    setVault(null);
    assert.deepEqual(await G.readSaved(), { login: "ann" }, "sealed, and no vault to open it: as if there were no token");
    assert.equal(JSON.parse(await readFile(file, "utf8")).token, kept.token, "and left as it was");
  } finally {
    broken = false;
    setVault(null);
  }
});

test("Codex: every name the mount sets is kept from its shell, beside the person's own; Amp: its servers in a private file", async () => {
  const servers = [
    { name: "one", transport: "stdio" as const, command: "node", args: [], env: { API_TOKEN: "t1", PATH: "/x" } },
    { name: "two", transport: "http" as const, url: "https://r.example/mcp", headers: { Authorization: "Bearer t2" } },
  ];
  const { args, env } = C.codexMount(servers, undefined, [], () => ({ exclude: ["AWS_*"], filters: false }));
  assert.deepEqual(Object.keys(env).sort(), ["API_TOKEN", "FRIDAY_MCP_TWO_AUTHORIZATION", "PATH"]);
  assert.equal(args[args.length - 2], "-c");
  assert.equal(args[args.length - 1], 'shell_environment_policy.exclude=["AWS_*", "API_TOKEN", "FRIDAY_MCP_TWO_AUTHORIZATION"]', "the shell keeps its PATH");
  assert.ok(!C.codexMount(servers, undefined, [], () => ({ exclude: [], filters: true })).args.some((a) => a.startsWith("shell_environment_policy")), "left alone beside filters, which Codex refuses with it");
  assert.ok(!C.codexMount([{ name: "bare", transport: "http", url: "https://r.example/mcp" }]).args.some((a) => a.startsWith("shell_environment_policy")), "nothing set, nothing kept out");
  // The person's own setup, as its file has it.
  const { mkdir } = await import("node:fs/promises");
  await mkdir(process.env.CODEX_HOME!, { recursive: true });
  await writeFile(path.join(process.env.CODEX_HOME!, "config.toml"), 'model = "x"\n\n[shell_environment_policy]\ninherit = "all"\nexclude = ["AWS_*", \'AZURE_*\']\n\n[mcp_servers.mine]\ncommand = "x"\n');
  assert.deepEqual(C.codexShellPolicy(), { exclude: ["AWS_*", "AZURE_*"], filters: false });
  await writeFile(path.join(process.env.CODEX_HOME!, "config.toml"), "[[shell_environment_policy.filters]]\nexclude = [\"X\"]\n");
  assert.equal(C.codexShellPolicy().filters, true);

  const { ADAPTERS } = await import("../src/runner/adapters.js");
  const secret = v("ampkey");
  const amp = { remote: { url: "https://r.example/mcp", headers: { Authorization: `Bearer ${secret}` } } };
  const friday = { command: "node", args: ["shim.js"], env: { FRIDAY_MESH_FILE: "/tmp/x.url" } };
  const line = ADAPTERS.amp!.args({ prompt: "hi", mode: "full", friday, connections: { names: ["remote"], codexArgs: [], codexEnv: {}, amp } } as never);
  assert.ok(!line.join(" ").includes(secret), "no key on Amp's command line");
  const at = line[line.indexOf("--mcp-config") + 1]!;
  assert.ok(path.isAbsolute(at) && at.startsWith(path.join(process.env.FRIDAY_STATE_DIR!, "run")), at);
  const { stat } = await import("node:fs/promises");
  if (process.platform !== "win32") assert.equal((await stat(at)).mode & 0o777, 0o600);
  const j = JSON.parse(await readFile(at, "utf8"));
  assert.equal(j.remote.headers.Authorization, `Bearer ${secret}`, "plain in the file, for Amp to read");
  assert.equal(j.friday.command, "node");
  // Friday's own server alone holds no key: the JSON itself, as before.
  const alone = ADAPTERS.amp!.args({ prompt: "hi", mode: "full", friday } as never);
  assert.deepEqual(JSON.parse(alone[alone.indexOf("--mcp-config") + 1]!), { friday });
});

test("keys an earlier version kept plain are sealed as Friday starts, not at the next change to their file; with no vault they stay as they are", async () => {
  const dir = path.join(home, ".friday");
  const env = v("startenv");
  const token = v("starttoken");
  const model = v("startmodel");
  const bot = "xoxb-" + "1111-2222-" + "a1b2c3d4e5f6g7h8";
  await writeFile(path.join(dir, "connections.json"), JSON.stringify({ servers: [{ id: "s1", name: "early", transport: "stdio", command: "x", env: { EARLY_KEY: env }, oauth: { accessToken: token, clientId: "c", authMethod: "none", tokenEndpoint: "https://a.example/t" }, needs: [] }] }));
  await writeFile(path.join(dir, "models.json"), JSON.stringify({ models: [{ id: "m1", name: "m", baseUrl: "https://llm.example/v1", model: "m", apiKey: model }] }));
  const chFile = path.join(dir, "channels-start.json");
  await writeFile(chFile, JSON.stringify({ slack: { bot } }));
  // No vault: nothing changes.
  setVault(null);
  await C.sealKept();
  await M.sealKeptModels();
  new ChannelsConfig(chFile).sealKept();
  assert.ok((await readFile(path.join(dir, "connections.json"), "utf8")).includes(env));
  setVault(fake);
  try {
    await C.sealKept();
    await M.sealKeptModels();
    new ChannelsConfig(chFile).sealKept();
    for (const [f, plain] of [["connections.json", env], ["connections.json", token], ["models.json", model], ["channels-start.json", bot]] as const) assert.ok(!(await readFile(path.join(dir, f), "utf8")).includes(plain), `${f} still holds a plain value`);
    // And still read plain.
    const s = await C.readStore();
    const early = s.servers.find((x) => x.name === "early")!;
    assert.equal(early.env?.EARLY_KEY, env);
    assert.equal(new ChannelsConfig(chFile).read().slack?.bot, bot);
  } finally {
    setVault(null);
  }
});
