// Box sync: what goes up, what comes down, and the first sign-in on a device.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "sync.js"), "utf8"));
const S = globalThis.Sync;

const a = { id: "a", species: "Pikachu", level: 10, subskills: { 10: { name: "Helping Bonus" } } };
const b = { id: "b", species: "Eevee", level: 20 };
const c = { id: "c", species: "Ralts", level: 5 };

test("field order doesn't matter, values do", () => {
  assert.strictEqual(S.canon({ x: 1, y: [2, { b: 1, a: 2 }] }), S.canon({ y: [2, { a: 2, b: 1 }], x: 1 }));
  assert.notStrictEqual(S.canon(a), S.canon({ ...a, level: 11 }));
});

test("only what changed goes up", () => {
  const first = S.diffRoster(new Map(), [a, b]);
  assert.deepStrictEqual(first.set.map(s => s.id), ["a", "b"]);
  assert.deepStrictEqual(first.remove, []);
  const again = S.diffRoster(first.next, [{ ...b }, { ...a }]);
  assert.deepStrictEqual([again.set.length, again.remove.length], [0, 0]);
  const edited = S.diffRoster(first.next, [{ ...a, level: 30 }, c]);
  assert.deepStrictEqual(edited.set.map(s => s.id), ["a", "c"]);
  assert.deepStrictEqual(edited.remove, ["b"]);
});

test("another device's changes come in, in place", () => {
  const out = S.applyRemote([a, b], [
    { type: "modified", id: "a", text: S.canon({ ...a, level: 40 }) },
    { type: "added", id: "c", text: S.canon(c) },
    { type: "removed", id: "b" },
    { type: "added", id: "x", text: "{broken" },
  ]);
  assert.deepStrictEqual(out.map(p => [p.id, p.level]), [["a", 40], ["c", 5]]);
});

test("first sign-in: upload, download or ask", () => {
  assert.strictEqual(S.firstStep(0, 5), "upload");
  assert.strictEqual(S.firstStep(5, 0), "download");
  assert.strictEqual(S.firstStep(0, 0), "download");
  assert.strictEqual(S.firstStep(5, 5), "ask");
});

test("joining keeps everyone; the account wins a tie", () => {
  const cloudA = { ...a, level: 50 };
  const joined = S.mergeRosters([cloudA, b], [a, c], "join");
  assert.deepStrictEqual(joined.map(p => [p.id, p.level]), [["a", 50], ["b", 20], ["c", 5]]);
  assert.deepStrictEqual(S.mergeRosters([cloudA], [a, c], "cloud").map(p => p.id), ["a"]);
  assert.deepStrictEqual(S.mergeRosters([cloudA], [a, c], "local").map(p => p.level), [10, 5]);
});

test("opening again after time apart: each side's changes win where only it changed", () => {
  const base = S.baseOf([a, b, c]);
  const local = [{ ...a, level: 11 }, b, { id: "d", species: "Snom", level: 1 }];        // a edited, c removed, d new here
  const remote = [a, { ...b, level: 99 }, c, { id: "e", species: "Mew", level: 1 }]      // b edited, e new there
    .map(p => ({ id: p.id, text: S.canon(p) }));
  const r = S.reconcile(base, local, remote);
  assert.deepStrictEqual(r.roster.map(p => [p.id, p.level]), [["a", 11], ["b", 99], ["d", 1], ["e", 1]]);
  assert.deepStrictEqual(r.set.map(s => s.id).sort(), ["a", "d"]);
  assert.deepStrictEqual(r.remove, ["c"]);
});

test("edited in both places: the account's wins; removed elsewhere stays removed", () => {
  const base = S.baseOf([a, b]);
  const r = S.reconcile(base, [{ ...a, level: 12 }, b], [{ id: "a", text: S.canon({ ...a, level: 13 }) }]);
  assert.deepStrictEqual(r.roster.map(p => [p.id, p.level]), [["a", 13]]);
  assert.deepStrictEqual([r.set.length, r.remove.length], [0, 0]);
});
