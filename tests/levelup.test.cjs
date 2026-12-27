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

test("Candy Boost: how far its candies go in the days it's on", () => {
  const p = { species: "Ralts", level: 12, nature: "Bashful", frequency: "80 mins 0 secs", mainSkillLevel: 1, subskills: {}, ingredients: {} };
  const candy = boost => F.nextSteps(p, boost).filter(s => s.kind === "candy");
  const full = { exp: 2, shards: 5, perDay: 500, days: 1 };
  assert.deepStrictEqual(candy(full).map(s => s.to), [25, 30, 50]); // 488 of the day's 500 candies
  const to50 = candy(full)[2], plain = F.levelUpCost(p, 50);
  assert.deepStrictEqual([to50.candy, to50.shards, to50.days, to50.plain], [488, 413765, 1, { candy: plain.candy, shards: plain.shards }]);
  assert.strictEqual(to50.options[0].level, 50);
  // Too few candies for the next unlock: the last level they reach
  const short = candy({ exp: 2, shards: 4, perDay: 50, days: 1 }), cost = to => F.levelUpCost(p, to, 0, { exp: 2, shards: 4 }).candy;
  assert.ok(short.length === 1 && short[0].to < 25 && cost(short[0].to) <= 50 && cost(short[0].to + 1) > 50);
  assert.deepStrictEqual(candy().map(s => [s.to, s.plain]), [[25, undefined]]);
});

test("looking through the Box: the best at Lv. 60 first, each with its next step", () => {
  const mon = (id, species, level, extra) => ({ id, species, level, nature: "Bashful", frequency: "60 mins 0 secs", mainSkill: "Charge Energy S", mainSkillLevel: 1, subskills: {}, ingredients: {}, ...extra });
  const box = [mon("a", "Torchic", 20), mon("b", "Blaziken", 12), mon("c", "Blaziken", 48), mon("d", "Blaziken", F.TOP_LEVEL), mon("e", "Blaziken", 30, { mainSkillLevel: 4 })];
  const order = F.raiseOrder(box), id = list => list.map(s => s.id);
  assert.deepStrictEqual(id(order).sort(), ["a", "b", "c", "e"]); // nothing left to raise at the top level
  assert.deepStrictEqual([order[0].id, order[3].id], ["e", "a"]);
  for (const s of order) {
    assert.strictEqual(s.to, F.nextUnlocks(s.pokemon)[0]);
    assert.strictEqual(s.candy, F.levelUpCost(s.pokemon, s.to).candy);
    assert.ok(s.gain > 0 && Math.abs(s.before + s.gain - F.production(s.pokemon, { level: s.to }).total) < 1e-6);
  }
  const boosted = F.raiseOrder(box, { exp: 2, shards: 5, perDay: 500, days: 1 });
  assert.ok(boosted.length === 4 && boosted.every(s => s.candy <= 500 && s.plain.candy > s.candy));
});

test("candies this week: the next unlock that adds the most Power per candy", () => {
  const sub = (n10, n25, n50) => ({ 10: { name: n10 }, 25: { name: n25 }, 50: { name: n50 }, 70: { name: "Inventory Up S" }, 80: { name: "Inventory Up S" } });
  const roster = [
    { id: "t0", species: "Venusaur", specialty: "Ingredients", berry: "Durin", mainSkill: "Ingredient Magnet S", mainSkillLevel: 3, level: 45, nature: "Timid",
      subskills: sub("Inventory Up L", "Energy Recovery Bonus", "Dream Shard Bonus"), ingredients: { 30: "Honey" } },
    { id: "t1", species: "Pikachu", specialty: "Berries", berry: "Grepa", mainSkill: "Charge Strength S", mainSkillLevel: 4, level: 22, nature: "Jolly",
      subskills: sub("Research EXP Bonus", "Helping Speed S", "Ingredient Finder S"), ingredients: {} },
    { id: "t2", species: "Aggron", specialty: "Ingredients", berry: "Belue", mainSkill: "Charge Energy S", mainSkillLevel: 2, level: 47, nature: "Impish",
      subskills: sub("Helping Speed S", "Ingredient Finder S", "Berry Finding S"), ingredients: {} },
  ];
  const steps = F.bestCandySteps(roster);
  assert.ok(steps.length > 0);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i - 1].perCandy >= steps[i].perCandy);
  for (const s of steps) {
    assert.strictEqual(s.to, F.nextUnlocks(s.pokemon)[0]);
    assert.strictEqual(s.candy, F.levelUpCost(s.pokemon, s.to).candy);
    assert.ok(s.gain > 0);
  }
  const first = steps[0].pokemon.id;
  assert.ok(!F.bestCandySteps(roster, new Set([first])).some(s => s.pokemon.id === first));
});

test("Nap Island stay: days so far and the day the full week is done", () => {
  assert.deepStrictEqual(F.napStay("2026-12-19", "2026-12-20"), { days: 1, readyOn: "2026-12-26", ready: false });
  assert.deepStrictEqual(F.napStay("2026-12-19", "2026-12-26"), { days: 7, readyOn: "2026-12-26", ready: true });
  assert.deepStrictEqual(F.napStay("2026-12-01", "2026-12-20"), { days: 7, readyOn: "2026-12-08", ready: true });
  assert.strictEqual(F.napStay("2026-12-21", "2026-12-20").days, 0);
});

test("a Pokemon after a step: its new sub skills, frequency, main skill and carry limit", () => {
  const p = { id: "x", species: "Raichu", level: 48, nature: "Timid", mainSkill: "Charge Strength S", mainSkillLevel: 2, carryLimit: 20, frequency: "40 mins 0 secs",
    subskills: { 10: { name: "Helping Speed S" }, 25: { name: "Inventory Up S" }, 50: { name: "Skill Level Up M" } } };
  const up = F.changed(p, { level: 50 }), near = (a, b) => assert.ok(Math.abs(F.freqToSecs(a) - b) <= 1, `${a} vs ${b}`);
  assert.deepStrictEqual([up.level, up.mainSkillLevel, up.carryLimit], [50, 4, 20]);
  near(up.frequency, 2400 * (1 - 0.002 * 49) / (1 - 0.002 * 47));
  near(F.changed(p, { sub: { slot: 10, to: "Helping Speed M" } }).frequency, 2400 * 0.86 / 0.93);
  assert.strictEqual(F.changed(p, { sub: { slot: 25, to: "Inventory Up M" } }).carryLimit, 26);
  near(F.changed(p, { minted: true }).frequency, 2400 / 1.075); // Timid helps slower; a mint takes that away
  assert.strictEqual(F.changed(p, { skillLevel: 3 }).mainSkillLevel, 3);
  assert.strictEqual(p.subskills[10].name, "Helping Speed S");
  const steps = F.nextSteps(p);
  assert.deepStrictEqual(steps.map(s => [s.kind, s.options.length]), [["candy", 1], ["main", 1], ["sub", 2], ["mint", 1]]);
  assert.strictEqual(steps[0].to, 50);
});
