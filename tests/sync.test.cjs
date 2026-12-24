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

test("Board weeks: Monday to Sunday 11:59 p.m.", () => {
  const at = (d, h) => new Date(2026, 11, d, h);              // December 2026, the device's own clock
  const late = new Date(2026, 11, 27, 23, 59, 59);
  assert.strictEqual(S.postingWeek(at(21, 0)), "2026-12-21");  // Monday at midnight: the new week
  assert.strictEqual(S.postingWeek(at(21, 9)), "2026-12-21");  // Monday morning
  assert.strictEqual(S.postingWeek(at(20, 23)), "2026-12-14"); // the Sunday before: still last week
  assert.strictEqual(S.postingWeek(late), "2026-12-21");       // Sunday 11:59 p.m.: last moment to post
  assert.strictEqual(S.postingWeek(at(28, 0)), "2026-12-28");  // Monday 0:00: closed
  assert.strictEqual(+S.revealAt("2026-12-21"), +at(28, 0));
  assert.strictEqual(S.weekLabel("2026-12-21"), "Dec 21 – 27");
  assert.strictEqual(S.weekLabel("2026-12-28"), "Dec 28 – Jan 3");
});

test("Board: the most Drowsy Power wins, ties share, late numbers rewrite the week", () => {
  const board = { players: ["Ana", "Ben", "Cai"], weeks: [{ id: "old", winners: ["Ben"] }], shinyLog: [], shinyBaseCounts: {} };
  const meta = { island: "Amber Canyon", dishType: "Salads" };
  const one = S.closeWeek(board, "2026-12-21", meta, [{ name: "Ana", power: 900 }, { name: "Ben", power: 800 }]);
  assert.deepStrictEqual(one.weeks[1].winners, ["Ana"]);
  assert.strictEqual(one.weeks[1].island, "Amber Canyon");
  assert.strictEqual(S.closeWeek(one, "2026-12-21", meta, [{ name: "Ana", power: 900 }, { name: "Ben", power: 800 }]), one);
  const late = S.closeWeek(one, "2026-12-21", {}, [{ name: "Ana", power: 900 }, { name: "Ben", power: 800 }, { name: "Cai", power: 900 }]);
  assert.strictEqual(late.weeks.length, 2);
  assert.deepStrictEqual(late.weeks[1].winners, ["Ana", "Cai"]);
  assert.strictEqual(late.weeks[1].island, "Amber Canyon");
  assert.strictEqual(S.closeWeek(board, "2026-12-21", meta, []), board);
});

test("Board: joining keeps both Boards' weeks and shinies, the shared one winning", () => {
  const cloud = { players: ["Ana", "Ben"], weeks: [{ id: "w1", winners: ["Ana"] }], shinyLog: [{ id: "s1" }], shinyBaseCounts: { Ana: 3 } };
  const local = { players: ["Ben", "Cai"], weeks: [{ id: "w1", winners: ["Ben"] }, { id: "w2", winners: ["Ben"] }], shinyLog: [], shinyBaseCounts: { Ana: 1, Ben: 2 } };
  const m = S.mergeBoards(cloud, local);
  assert.deepStrictEqual(m.players, ["Ana", "Ben", "Cai"]);
  assert.deepStrictEqual(m.weeks.map(w => w.winners[0]), ["Ana", "Ben"]);
  assert.deepStrictEqual(m.shinyBaseCounts, { Ana: 3, Ben: 2 });
});

test("Board seasons: a week counts for the year it ends in", () => {
  assert.strictEqual(S.seasonOf({ week: "2026-12-21" }), 2026);
  assert.strictEqual(S.seasonOf({ week: "2026-12-28" }), 2027);   // Dec 28 – Jan 3
  assert.strictEqual(S.seasonOf({ dateLabel: "Dic 29 - Ene 05", year: 2025 }), 2025);
  assert.strictEqual(S.seasonOf({ dateLabel: "Jun 01-07" }), null);
  assert.strictEqual(S.seasonNow(new Date(2026, 11, 27, 23, 59)), 2026); // Sunday night: last week of 2026
  assert.strictEqual(S.seasonNow(new Date(2026, 11, 28, 0)), 2027);
  const board = { players: ["Ana"], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  assert.strictEqual(S.closeWeek(board, "2026-12-28", {}, [{ name: "Ana", power: 5 }]).weeks[0].year, 2027);
});

test("each first-sign-in choice says how many Pokémon it removes", () => {
  const cloud = [{ id: "a" }, { id: "b" }, { id: "c" }], local = [{ id: "a" }, { id: "d" }];
  assert.deepStrictEqual(S.choiceLosses(cloud, local), { join: 0, cloud: 1, local: 2 });
  assert.deepStrictEqual(S.choiceLosses([], local), { join: 0, cloud: 2, local: 0 });
});

test("removing a player takes them off the Board everywhere, and their wins go to the next best", () => {
  const board = { players: ["Ana", "Ben", "Cai"],
    weeks: [{ id: "w1", winners: ["Ana"], scores: { Ana: 900, Ben: 700, Cai: 800 } },
            { id: "w2", winners: ["Ana", "Ben"], scores: { Ana: 500, Ben: 500 } },
            { id: "old", winners: ["Ana"] }],
    shinyLog: [{ id: "s1", player: "Ana", species: "Eevee" }, { id: "s2", player: "Ben", species: "Pichu" }],
    shinyBaseCounts: { Ana: 3, Ben: 1 } };
  const out = S.removePlayer(board, "Ana");
  assert.deepStrictEqual(out.players, ["Ben", "Cai"]);
  assert.deepStrictEqual(out.weeks.map(w => w.winners), [["Cai"], ["Ben"], []]);
  assert.deepStrictEqual(out.weeks[0].scores, { Ben: 700, Cai: 800 });
  assert.deepStrictEqual(out.shinyLog.map(s => s.id), ["s2"]);
  assert.deepStrictEqual(out.shinyBaseCounts, { Ben: 1 });
  assert.ok(!JSON.stringify(out).includes("Ana"));
});

test("the gap to the next player up", () => {
  const scores = [{ name: "Ben", power: 700 }, { name: "Ana", power: 900 }, { name: "Cai", power: 200 }, { name: "Dee", power: 700 }];
  assert.strictEqual(S.gapAbove(scores, "Ana"), null);
  assert.deepStrictEqual({ ...S.gapAbove(scores, "Ben") }, { by: 200, names: ["Ana"] });
  assert.deepStrictEqual({ ...S.gapAbove(scores, "Cai") }, { by: 500, names: ["Ben", "Dee"] });
  assert.strictEqual(S.gapAbove(scores, "Eli"), null); // no number yet
});

test("an account that goes from several Pokémon to none was deleted; one removed by hand wasn't", () => {
  assert.strictEqual(S.accountEmptied(25, 0), true);
  assert.strictEqual(S.accountEmptied(1, 0), false);
  assert.strictEqual(S.accountEmptied(25, 1), false);
  assert.strictEqual(S.accountEmptied(0, 0), false);
});
