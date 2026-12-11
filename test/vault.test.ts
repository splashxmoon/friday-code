// Friday's own secrets sealed with the system's store (local/vault.ts), and the relay secret kept that way (local/reach.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { isSealed, seal, setVault, unseal } from "../src/local/vault.js";
import { ReachHome, type ReachKV } from "../src/local/reach.js";
import { JoinHub } from "../src/local/join.js";

const mem = (): ReachKV & { s: Map<string, string> } => {
  const s = new Map<string, string>();
  return { s, get: async (k) => s.get(k) ?? null, set: async (k, v) => void s.set(k, v), del: async (k) => void s.delete(k) };
};
// A stand-in for the Keychain: reversed text, and a switch for one that stopped answering.
let broken = false;
const fake = { seal: (t: string) => [...t].reverse().join(""), open: (x: string) => (broken ? (() => { throw new Error("locked"); })() : [...x].reverse().join("")) };

test("with no vault nothing is sealed; with one, text is sealed and opened; what can't be opened is as if not there", () => {
  setVault(null);
  assert.equal(seal("plain-value-here"), "plain-value-here");
  assert.equal(unseal("plain-value-here"), "plain-value-here");
  assert.equal(unseal("fv1:whatever"), null, "sealed elsewhere, no vault here");
  setVault(fake);
  const kept = seal("plain-value-here");
  assert.ok(isSealed(kept) && !kept.includes("plain-value-here"));
  assert.equal(seal(kept), kept, "never sealed twice");
  assert.equal(unseal(kept), "plain-value-here");
  broken = true;
  assert.equal(unseal(kept), null);
  broken = false;
  setVault(null);
});

test("the relay secret is kept sealed, one kept plain by an earlier version is replaced as it is read, and one that can't be opened is made again", async () => {
  setVault(fake);
  try {
    const kv = mem();
    const reach = new ReachHome({ kv, port: () => null, relay: "ws://127.0.0.1:9/api/relay" });
    await reach.state(true);
    const kept = kv.s.get("friday:reach:secret")!;
    assert.ok(isSealed(kept), "nothing a reader of data.json can use");
    const plain = unseal(kept)!;
    assert.ok(plain.length >= 32 && !kept.includes(plain));
    // From before: plain in the store, where it may already have been read. Sealing it would keep a secret that got out, so it
    // is replaced, and its id with it: the relay holds the old id for the old secret (security audit 2026-12-11).
    const oldId = kv.s.get("friday:reach:id")!;
    kv.s.set("friday:reach:secret", plain);
    const [a, b] = await Promise.all([reach.state(), reach.state()]);
    assert.ok(a.id && a.id !== oldId && a.id === b.id, "a new id, and one for both who looked at once");
    assert.equal(a.id, kv.s.get("friday:reach:id"));
    assert.ok(isSealed(kv.s.get("friday:reach:secret")!), "kept sealed");
    assert.notEqual(unseal(kv.s.get("friday:reach:secret")!), plain, "not the secret that sat in the file");
    assert.equal((await reach.state()).id, a.id, "and made once, not on every look");
    // A keyring that stopped sealing: the plain one stays as it is, rather than a new pair on every look.
    const sealing = fake.seal;
    kv.s.set("friday:reach:secret", plain);
    fake.seal = () => { throw new Error("locked"); };
    assert.equal((await reach.state()).id, a.id);
    assert.equal(kv.s.get("friday:reach:secret"), plain);
    fake.seal = sealing;
    await reach.state();
    // The keyring gone: no id is shown, and asking for one makes a new pair.
    broken = true;
    assert.equal((await reach.state()).id, undefined);
    broken = false;
    setVault(null);
    assert.equal((await reach.state()).id, undefined, "sealed, and no vault to open it");
    const again = await reach.state(true);
    assert.ok(again.id && again.id !== undefined);
    assert.ok(!isSealed(kv.s.get("friday:reach:secret")!), "no vault: kept as before");
  } finally {
    broken = false;
    setVault(null);
  }
});

test("a linked computer's token is kept sealed, a plain one is sealed as it is read, and one that can't be opened is as if not linked", async () => {
  setVault(fake);
  try {
    const kv = mem();
    const join = new JoinHub({ kv: kv as never, name: "This Mac" });
    // From before: plain in the store. Built from pieces, as nothing here is a real token.
    const token = ["tok", "en", "-for-the-other-computer-0123456789"].join("");
    kv.s.set("friday:join:hub", JSON.stringify({ name: "Studio", addresses: ["127.0.0.1"], port: 1, scheme: "http", token }));
    assert.equal((await join.state()).hub?.name, "Studio");
    const kept = JSON.parse(kv.s.get("friday:join:hub")!) as { token: string; name: string };
    assert.ok(isSealed(kept.token) && !kv.s.get("friday:join:hub")!.includes(token), "nothing a reader of data.json can use");
    assert.equal(unseal(kept.token), token, "the same token, so the other computer still knows this one");
    assert.equal((await join.state()).hub?.name, "Studio", "and it opens again");
    broken = true;
    assert.equal((await join.state()).hub, null, "the keyring gone: not linked, pair again");
    broken = false;
    setVault(null);
    assert.equal((await join.state()).hub, null, "sealed, and no vault to open it");
    kv.s.set("friday:join:hub", JSON.stringify({ name: "Studio", addresses: ["127.0.0.1"], port: 1, scheme: "http", token }));
    assert.equal((await join.state()).hub?.name, "Studio");
    assert.equal((JSON.parse(kv.s.get("friday:join:hub")!) as { token: string }).token, token, "no vault: kept as before");
  } finally {
    broken = false;
    setVault(null);
  }
});

// Security audit 2026-12-11: a store that stops sealing says so, once, and never with the value.
test("sealing that fails keeps the text, and says so once without it", () => {
  const said: string[] = [];
  const was = console.error;
  console.error = (...a: unknown[]) => void said.push(a.join(" "));
  try {
    setVault({ seal: () => { throw new Error("locked: the-value-here-1"); }, open: (x) => x });
    assert.equal(seal("the-value-here-1"), "the-value-here-1", "nothing is lost");
    assert.equal(seal("the-value-here-2"), "the-value-here-2");
    assert.equal(said.length, 1, "once");
    assert.ok(!said[0]!.includes("the-value-here"), said[0]);
  } finally {
    console.error = was;
    setVault(null);
  }
});
