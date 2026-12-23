// Agreements between linked threads (src/agreements.ts): the list folded from the group's root log, path matching, the brief block
// and the check's reply.
import assert from "node:assert/strict";
import test from "node:test";
import { AGREEMENT_CHECKS_PER_DAY, agreementCheckAllowed, agreementCheckKey, agreementsOf, agreementsText, CHECK_PATCH_CHARS, checkRequest, covers, diffPath, normPath, parseCheck, repoPath } from "../src/agreements.js";
import type { SessionEvent } from "../src/types.js";

const friday = { id: "friday", name: "Friday", kind: "system" as const };
const evs = (bodies: object[]): SessionEvent[] => bodies.map((body, i) => ({ seq: i + 1, ts: 1000 + i, actor: friday, body }) as unknown as SessionEvent);

const made = (id: string, terms = "Coupon is a string") => ({ type: "agreement.made", id, title: `T-${id}`, terms, files: ["web/checkout/"], between: ["t1", "t2"] });
const proposed = (id: string, extra: object = {}) => ({ type: "agreement.proposed", id, title: `T-${id}`, terms: `terms ${id}`, files: ["api/"], from: "t1", fromTitle: "Rates", to: ["t2", "t3"], ...extra });
const answer = (id: string, by: string, a: "accept" | "decline" = "accept", extra: object = {}) => ({ type: "agreement.answered", id, by, byTitle: by, answer: a, ...extra });

test("a made agreement is agreed at once, by Friday", () => {
  const l = agreementsOf(evs([made("a1")]));
  assert.equal(l.length, 1);
  assert.equal(l[0].status, "agreed");
  assert.equal(l[0].by, "friday");
  assert.deepEqual(l[0].between, ["t1", "t2"]);
});

test("a proposal waits on each thread it names until all accept", () => {
  let l = agreementsOf(evs([proposed("p1"), answer("p1", "t2")]));
  assert.equal(l[0].status, "proposed");
  assert.deepEqual(l[0].waitingOn, ["t3"]);
  assert.equal(l[0].by, "t1");
  l = agreementsOf(evs([proposed("p1"), answer("p1", "t2"), answer("p1", "t3")]));
  assert.equal(l[0].status, "agreed");
  assert.deepEqual(l[0].waitingOn, []);
});

test("the parent can answer for a thread", () => {
  const l = agreementsOf(evs([proposed("p1"), answer("p1", "t1", "accept", { forThread: "t2" }), answer("p1", "t3")]));
  assert.equal(l[0].status, "agreed");
});

test("a declined proposal is not shown", () => {
  assert.equal(agreementsOf(evs([proposed("p1"), answer("p1", "t2", "decline")])).length, 0);
});

test("a replacement keeps the old one changing until all accept, then only it remains", () => {
  const base = [made("a1", "old terms"), proposed("p2", { replaces: "a1", terms: "new terms" })];
  let l = agreementsOf(evs(base));
  const old = l.find((a) => a.id === "a1")!;
  assert.equal(old.status, "changing");
  assert.equal(old.pending, "p2");
  l = agreementsOf(evs([...base, answer("p2", "t2"), answer("p2", "t3")]));
  assert.deepEqual(l.map((a) => a.id), ["p2"]);
  assert.equal(l[0].status, "agreed");
  assert.equal(l[0].terms, "new terms");
});

test("a declined replacement leaves the old agreement agreed", () => {
  const l = agreementsOf(evs([made("a1"), proposed("p2", { replaces: "a1" }), answer("p2", "t2", "decline")]));
  assert.deepEqual(l.map((a) => [a.id, a.status]), [["a1", "agreed"]]);
  assert.equal(l[0].pending, undefined);
});

test("a broken agreement shows the file, and kept makes it agreed again", () => {
  const brk = { type: "agreement.broken", id: "a1", sid: "t2", title: "Picker", file: "web/checkout/Cart.tsx", why: "says Coupon expired" };
  let l = agreementsOf(evs([made("a1"), brk]));
  assert.equal(l[0].status, "broken");
  assert.deepEqual(l[0].broken, { sid: "t2", title: "Picker", file: "web/checkout/Cart.tsx", why: "says Coupon expired" });
  l = agreementsOf(evs([made("a1"), brk, { type: "agreement.kept", id: "a1", sid: "t2" }]));
  assert.equal(l[0].status, "agreed");
  assert.equal(l[0].broken, undefined);
});

test("newest first", () => {
  assert.deepEqual(agreementsOf(evs([made("a1"), made("a2")])).map((a) => a.id), ["a2", "a1"]);
});

test("normPath: slashes, ./ and roots", () => {
  assert.equal(normPath("./web\\checkout\\Cart.tsx"), "web/checkout/Cart.tsx");
  assert.equal(normPath("/w/t1/web/a.ts", ["/w/t1"]), "web/a.ts");
  assert.equal(normPath("/w/t1/web/a.ts", ["/other", "/w/t1/"]), "web/a.ts");
  assert.equal(normPath("C:\\w\\t1\\web\\a.ts", ["C:\\w\\t1"]), "web/a.ts");
});

test("covers: an exact file, or under a folder ending in a slash", () => {
  assert.equal(covers({ files: ["web/checkout/"] }, "web/checkout/Cart.tsx"), true);
  assert.equal(covers({ files: ["web/checkout/"] }, "web/checkouts.ts"), false);
  assert.equal(covers({ files: ["api/a.ts"] }, "api/a.ts"), true);
  assert.equal(covers({ files: ["api/a.ts"] }, "api/a.tsx"), false);
  assert.equal(covers({ files: ["web/checkout/"] }, "./web\\checkout\\Cart.tsx"), true);
});

test("parseCheck reads KEPT or BROKEN with a reason, else null", () => {
  assert.deepEqual(parseCheck("KEPT"), { kept: true, why: "" });
  assert.deepEqual(parseCheck("BROKEN: says Coupon expired"), { kept: false, why: "says Coupon expired" });
  assert.deepEqual(parseCheck("BROKEN: x\nmore"), { kept: false, why: "x" });
  assert.equal(parseCheck("maybe"), null);
  assert.equal(parseCheck(""), null);
});

test("agreementsText is empty with none, and lists agreed and changing ones", () => {
  assert.equal(agreementsText([]), "");
  const l = agreementsOf(evs([made("a1", "Coupon is a string"), made("a2"), proposed("p3", { replaces: "a2" })]));
  const t = agreementsText(l);
  assert.match(t, /^Agreements in this group \(keep to them; to change one, propose_agreement with replaces\):/);
  assert.ok(t.includes("T-a1") && t.includes("Coupon is a string"));
  assert.ok(!t.includes("terms p3"), "a proposal is not yet an agreement");
});

test("checkRequest carries the terms and the patches", () => {
  const [a] = agreementsOf(evs([made("a1", "Coupon is a string")]));
  const r = checkRequest(a, [{ path: "web/checkout/Cart.tsx", patch: "+coupon: number" }]);
  assert.ok(r && r.includes("Coupon is a string") && r.includes("web/checkout/Cart.tsx") && r.includes("+coupon: number") && r.includes("KEPT") && r.includes("BROKEN"));
});

test("checkRequest keeps the patches under its cap: smallest first, the one that doesn't fit cut short; none when most would be cut", () => {
  const [a] = agreementsOf(evs([made("a1")]));
  const small = { path: "web/checkout/a.ts", patch: "+small" };
  const mid = { path: "web/checkout/b.ts", patch: "x".repeat(CHECK_PATCH_CHARS - 100) };
  const big = { path: "web/checkout/c.ts", patch: "y".repeat(5_000) };
  const r = checkRequest(a, [big, mid, small])!;
  assert.ok(r, "most of it fits: checked");
  assert.ok(r.indexOf("web/checkout/a.ts") < r.indexOf("web/checkout/c.ts") && r.indexOf("web/checkout/c.ts") < r.indexOf("web/checkout/b.ts"), "smallest file first");
  assert.ok(r.includes("y".repeat(5_000)), "a file that fits is sent whole");
  assert.match(r, /x\n\(cut short\)/, "the largest, which doesn't fit, is cut short and marked");
  assert.ok(r.length < CHECK_PATCH_CHARS + 1_000, "the patch text stays under the cap");
  // One patch three times the cap: two thirds of it would go, so no check (no verdict).
  assert.equal(checkRequest(a, [{ path: "web/checkout/huge.ts", patch: "z".repeat(CHECK_PATCH_CHARS * 3) }]), null);
});

test("agreement checks count per group per day, apart from other calls, up to the cap", async () => {
  const day = new Date("2026-12-19T10:00:00Z");
  assert.equal(agreementCheckKey("P", day), "agreement-checks:P:2026-12-19");
  const counts = new Map<string, number>();
  const incr = async (k: string) => (counts.set(k, (counts.get(k) ?? 0) + 1), counts.get(k)!);
  for (let i = 0; i < AGREEMENT_CHECKS_PER_DAY; i++) assert.equal(await agreementCheckAllowed(incr, "P", day), true);
  assert.equal(AGREEMENT_CHECKS_PER_DAY, 30);
  assert.equal(await agreementCheckAllowed(incr, "P", day), false, "the 31st that day is refused");
  assert.equal(await agreementCheckAllowed(incr, "Q", day), true, "another group has its own count");
  assert.equal(await agreementCheckAllowed(incr, "P", new Date("2026-12-20T01:00:00Z")), true, "a new day starts again");
  // A larger group has six a thread; the first one refused in a day is said, once.
  const spent: number[] = [];
  for (let i = 0; i < 15 * 6; i++) assert.equal(await agreementCheckAllowed(incr, "Big", day, 15, (most) => spent.push(most)), true);
  for (let i = 0; i < 3; i++) assert.equal(await agreementCheckAllowed(incr, "Big", day, 15, (most) => spent.push(most)), false);
  assert.deepEqual(spent, [90]);
  assert.equal(await agreementCheckAllowed(async () => { throw new Error("down"); }, "P", day), false, "a counter that fails counts as spent");
});

test("multi-repo paths: another repo's file is named under its folder's name; the thread's own stay as they were", () => {
  assert.equal(diffPath({ path: "src/x.ts", repo: "/w/api" }, ["/w/web"]), "api/src/x.ts");
  assert.equal(diffPath({ path: "src/x.ts", repo: "C:\\w\\api\\" }, []), "api/src/x.ts");
  assert.equal(diffPath({ path: "src/x.ts" }, ["/w/web"]), "src/x.ts");
  assert.equal(diffPath({ path: "x.ts", repo: "/w/web/packages/lib" }, ["/w/web"]), "packages/lib/x.ts", "a repo inside the thread's own folder: where it sits there");
  assert.equal(repoPath("/w/api/src/x.ts", ["/w/web"], ["/w/api"]), "api/src/x.ts");
  assert.equal(repoPath("/w/web/src/y.ts", ["/w/web"], ["/w/api"]), "src/y.ts");
  assert.equal(repoPath("./src/y.ts", ["/w/web"], ["/w/api"]), "src/y.ts");
  assert.equal(repoPath("/elsewhere/z.ts", ["/w/web"], ["/w/api"]), "/elsewhere/z.ts", "outside every repo: left as it is, for the caller to refuse");
});

test("a decline after a proposal was agreed changes nothing", () => {
  const l = agreementsOf(evs([proposed("p1"), answer("p1", "t2"), answer("p1", "t3"), answer("p1", "t3", "decline")]));
  assert.equal(l.length, 1);
  assert.equal(l[0].status, "agreed");
});

test("the fold copies the event's files and threads: changing an agreement never changes the log", () => {
  const log = evs([made("a1"), proposed("p1")]);
  const l = agreementsOf(log);
  for (const a of l) a.files.push("changed/"), a.between.push("x");
  const again = agreementsOf(log);
  assert.deepEqual(again.find((a) => a.id === "a1")!.files, ["web/checkout/"]);
  assert.deepEqual(again.find((a) => a.id === "a1")!.between, ["t1", "t2"]);
  assert.deepEqual(again.find((a) => a.id === "p1")!.files, ["api/"]);
});

test("agreementsText names the threads through titleOf", () => {
  const t = agreementsText(agreementsOf(evs([made("a1")])), (s) => ({ t1: "Rates", t2: "Picker" })[s] ?? s);
  assert.ok(t.includes("(Rates, Picker)"));
});

test("agreementsText keeps a broken agreement, saying where it broke", () => {
  const brk = { type: "agreement.broken", id: "a1", sid: "t2", title: "Picker", file: "web/checkout/Cart.tsx", why: "x" };
  const t = agreementsText(agreementsOf(evs([made("a1"), brk])));
  assert.ok(t.includes('- "T-a1" (broken in web/checkout/Cart.tsx) (t1, t2): Coupon is a string'));
});
