// Candies, Dream Shards and Nap Island days. Expected numbers are the ones in nitoyon's
// pokesleep-tool tests (src/util/Exp.test.ts), where this table comes from.
const test = require("node:test");
const assert = require("node:assert");
const F = require("../formulas.cjs");
F.setGame(require("../gameData.json"));

const cost = (species, level, target, nature = "Bashful", expLeft) => {
  const r = F.levelUpCost({ species, level, nature }, target, expLeft);
  return [r.candy, r.shards];
};

test("candies and shards match pokesleep-tool", () => {
  assert.deepStrictEqual(cost("Ralts", 10, 30, "Timid"), [233, 19376]);
  assert.deepStrictEqual(cost("Ralts", 10, 50, "Timid"), [832, 138736]);
  assert.deepStrictEqual(cost("Ralts", 12, 30, "Relaxed"), [309, 26383]);
  assert.deepStrictEqual(cost("Ralts", 12, 50, "Relaxed"), [1165, 196946]);
  assert.deepStrictEqual(cost("Ralts", 12, 50), [975, 165252]);
  assert.deepStrictEqual(cost("Dratini", 14, 31), [395, 36283]);
  assert.deepStrictEqual(cost("Entei", 28, 35), [348, 44542]);
  assert.deepStrictEqual(cost("Darkrai", 26, 29), [126, 13283]);
});

test("the EXP the game says is left to the next level counts", () => {
  // 407 EXP from Lv. 12 to 13; 75 already earned leaves 332
  assert.deepStrictEqual(cost("Ralts", 12, 50, "Bashful", 332), [973, 165091]);
});

test("nothing to do, or a level the table doesn't know", () => {
  assert.strictEqual(F.levelUpCost({ species: "Ralts", level: 30 }, 30), null);
  assert.strictEqual(F.levelUpCost({ species: "Ralts", level: 30 }, F.TOP_LEVEL + 1), null);
});

test("Nap Island days", () => {
  assert.strictEqual(F.napDays(75, "Bashful"), 1);          // before a week: half
  assert.strictEqual(F.napDays(150 * 4, "Bashful"), 7);     // more than half a week: wait the week
  assert.strictEqual(F.napDays(1500, "Bashful"), 10);
  assert.strictEqual(F.napDays(600 * 10, "Bashful", true), 10); // with the ticket
  assert.ok(Math.abs(F.napDays(88.5 * 6.9, "Timid") - 6.9) < 1e-9); // EXP nature: 177 a day
  assert.strictEqual(F.napExpPerDay("Relaxed"), 150);      // a nature that lowers EXP doesn't lower naps
});

test("levels reached and next unlocks", () => {
  const p = { species: "Ralts", level: 12 };
  assert.strictEqual(F.levelWithExp(p, 406), 12);
  assert.strictEqual(F.levelWithExp(p, 407), 13);
  assert.deepStrictEqual(F.nextUnlocks({ level: 24 }).slice(0, 3), [25, 30, 50]);
});

test("Candy Boost: double EXP per candy, more Dream Shards each", () => {
  // pokesleep-tool's "unlimited" boost: 488 candies, 413,765 shards for Ralts 12 to 50
  const r = F.levelUpCost({ species: "Ralts", level: 12, nature: "Bashful" }, 50, 0, { exp: 2, shards: 5 });
  assert.deepStrictEqual([r.candy, r.shards], [488, 413765]);
});
