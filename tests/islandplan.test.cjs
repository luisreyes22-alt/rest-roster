// The long run: evolving, the plan for every island, what they can pay, and who can go.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const F = require("../formulas.cjs");
const game = require("../gameData.json");
F.setGame(game);
globalThis.Formulas = F;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "dreamteam.js"), "utf8"));
const D = globalThis.DreamTeam;

const secs = s => `${Math.floor(s / 60)} mins ${Math.round(s % 60)} secs`;
// As the game would show it: speed: the ribbon's, if any, besides its sub skills'
const mon = (id, species, level = 30, { sub = [], nature = "Serious", speed = 1, ...over } = {}) => {
  const s = game.species[species], names = [...sub, "Ingredient Finder S", "Skill Trigger S", "Inventory Up S", "Skill Trigger M", "Inventory Up L"].slice(0, 5);
  const open = names.filter((n, i) => [10, 25, 50, 70, 80][i] <= level);
  if (open.includes("Helping Speed M")) speed *= 0.86;
  return { id, name: id, species, level, specialty: s.specialty, berry: s.berry, mainSkill: s.mainSkill, mainSkillLevel: 1, carryLimit: s.carryLimitBase + (open.includes("Inventory Up S") ? 6 : 0), nature,
    frequency: secs(s.baseFrequency * (1 - 0.002 * (level - 1)) * speed), subskills: Object.fromEntries([10, 25, 50, 70, 80].map((l, i) => [l, { name: names[i] }])),
    ingredients: { 0: s.ingredient0[0].ingredient, 30: s.ingredient30[0].ingredient, 60: s.ingredient60[0].ingredient }, ...over };
};

test("evolving: the new species' speed and skill, one main skill level and 5 more Carry Limit each time", () => {
  const p = mon("a", "Bagon", 15), e = F.evolved(p, 15, "Salamence"), to = game.species.Salamence;
  assert.strictEqual(e.species, "Salamence");
  assert.strictEqual(e.mainSkillLevel, 3);
  assert.strictEqual(e.carryLimit, to.carryLimitBase + 10);
  assert.ok(Math.abs(F.freqToSecs(e.frequency) - to.baseFrequency * (1 - 0.002 * 14)) <= 2);
  assert.strictEqual(F.evolved(mon("b", "Eevee"), 60, "Espeon").mainSkill, game.species.Espeon.mainSkill);
  assert.strictEqual(p.species, "Bagon");
});

test("evolving takes away the speed a sleep ribbon gave it", () => {
  const plain = F.evolved(mon("a", "Bagon", 15), 60, "Salamence"), ribbon = F.evolved(mon("a", "Bagon", 15, { speed: 0.75 }), 60, "Salamence");
  assert.ok(Math.abs(F.freqToSecs(plain.frequency) - F.freqToSecs(ribbon.frequency)) <= 3);
  // With one evolution left, the same ribbon still gives a little
  const half = F.evolved(mon("a", "Bagon", 15, { speed: 0.75 }), 15, "Shelgon");
  assert.ok(Math.abs(F.freqToSecs(half.frequency) / (game.species.Shelgon.baseFrequency * (1 - 0.002 * 14)) - 0.88) < 0.01);
});

test("what evolving costs", () => {
  assert.deepStrictEqual(F.evolveCost("Bagon", "Salamence"), { candy: 140, needs: [] });
  assert.deepStrictEqual(F.evolveCost("Pichu", "Raichu"), { candy: 100, needs: ["50 hours of sleep together", "a Thunder Stone"] });
  assert.deepStrictEqual(F.evolveCost("Eevee", "Glaceon"), { candy: 80, needs: ["an Ice Stone"] });
  assert.strictEqual(F.evolveCost("Slowpoke", "Slowbro").candy, 40);
  assert.strictEqual(F.evolveCost("Slowpoke", "Slowking").candy, 80);
  assert.deepStrictEqual(F.evolveCost("Raichu", "Raichu"), { candy: 0, needs: [] });
  assert.strictEqual(F.evolveCost("Raichu", "Golem"), null);
  for (const s of Object.keys(game.species)) for (const into of F.lastForms(s)) assert.ok(F.evolveCost(s, into).candy >= (into === s ? 0 : 20), s);
});

test("a line shares its candies, event forms too", () => {
  assert.strictEqual(F.candyOf("Raichu"), "Pikachu");
  assert.strictEqual(F.candyOf("Pikachu (Halloween)"), "Pikachu");
  assert.strictEqual(F.candyOf("Vaporeon"), "Eevee");
  assert.strictEqual(F.candyOf("Clodsire"), "Wooper");
  assert.strictEqual(F.candyOf("Gourgeist (Jumbo Variety)"), "Pumpkaboo");
  for (const s of Object.keys(game.species)) assert.ok(game.species[F.candyOf(s)] || F.candyOf(s) === "Pumpkaboo", s);
});

test("the level their candies and shards reach", () => {
  const p = mon("a", "Raichu", 30), cost = F.levelUpCost(p, 40);
  assert.strictEqual(F.levelWithin(p, cost.candy, cost.shards), 40);
  assert.strictEqual(F.levelWithin(p, cost.candy - 1, cost.shards), 39);
  assert.strictEqual(F.levelWithin(p, cost.candy, cost.shards - 1), 39);
  assert.strictEqual(F.levelWithin(p, 0, 1e9), 30);
});

test("who can go: only what another of the same line does better in everything that matters", () => {
  const good = mon("good", "Raichu", 50, { sub: ["Berry Finding S", "Helping Speed M", "Inventory Up S"] }), weak = mon("weak", "Raichu", 20), ids = (list, stay) => F.canGo(list, stay).list.map(x => x.pokemon.id);
  const r = F.canGo([weak, good, mon("other", "Pinsir", 10)]);
  assert.deepStrictEqual(r.list.map(x => [x.pokemon.id, x.better.id]), [["weak", "good"]]);
  assert.ok(r.list[0].more > 0);
  // Never: shinies, event forms, legendaries, those on a team, or with a higher level or a team sub skill of its own
  assert.deepStrictEqual(ids([{ ...weak, isShiny: true }, good]), []);
  assert.deepStrictEqual(ids([mon("h", "Pikachu (Halloween)", 10), good]), []);
  assert.deepStrictEqual(ids([mon("x", "Entei", 10), mon("y", "Entei", 50, { sub: ["Helping Speed M", "Inventory Up S"] })]), []);
  assert.deepStrictEqual(ids([weak, good], new Set(["weak"])), []);
  assert.deepStrictEqual(ids([mon("w", "Raichu", 55), good]), []);
  assert.deepStrictEqual(ids([mon("w", "Raichu", 20, { sub: ["Helping Bonus"] }), good]), []);
  // One that still evolves needs someone as good at everything it could become
  assert.deepStrictEqual(ids([mon("e", "Eevee", 10), mon("v", "Vaporeon", 50, { sub: ["Helping Speed M", "Inventory Up S"] })]), []);
  assert.deepStrictEqual(ids([mon("e", "Eevee", 10), mon("f", "Eevee", 12, { mainSkillLevel: 2 })]), ["e"]);
});

test("who can go: of two alike one stays, and the better one named always stays", () => {
  const same = F.canGo([mon("a", "Raichu", 30), mon("b", "Raichu", 30)]).list;
  assert.strictEqual(same.length, 1);
  const r = F.canGo([mon("a", "Raichu", 10), mon("b", "Raichu", 20), mon("c", "Raichu", 30, { sub: ["Helping Speed M", "Inventory Up S"] })]).list;
  assert.deepStrictEqual(r.map(x => x.better.id), ["c", "c"]);
  assert.strictEqual(F.canGo([mon("a", "Raichu", 10, { ingredients: {} }), mon("c", "Raichu", 30, { sub: ["Helping Speed M", "Inventory Up S"] })]).unknown, 1);
});

test("an event's islands: the same strength as the plan without a bonus, and as Dream Team with it", () => {
  const box = [mon("a", "Raichu", 50), mon("b", "Blastoise", 48), mon("c", "Feraligatr", 45), mon("d", "Pinsir", 50), mon("e", "Gengar", 40), mon("f", "Bagon", 12), mon("h", "Clefable", 60)];
  const week = { pot: 60 }, island = "Cyan Beach", steps = [];
  const bonus = { rules: [{ skill: 1.25, skillLevels: 1 }], pot: 1, dish: 1.25, mealEnergy: 0 };
  const plain = D.islandPlan(game, box, week).islands, r = D.eventIslands(game, box, week, { [island]: bonus }, x => steps.push(x.islands.length));
  assert.deepStrictEqual(steps, plain.map((_, i) => i + 1));
  for (const i of r.islands) if (i.island !== island) assert.strictEqual(i.total, plain.find(x => x.island === i.island).total);
  const mine = r.islands.find(i => i.island === island), whole = ["curry", "salad", "dessert"].reduce((t, meal) =>
    t + Math.max(...D.plan(game, box, { ...week, island, meal, event: bonus, goal: "strength" }).options[0].teams.map(x => x.total)), 0) / 3;
  assert.ok(mine.total > plain.find(x => x.island === island).total);
  assert.ok(Math.abs(mine.total - whole) < whole * 0.005, `${mine.total} vs ${whole}`);
  // The parts it shows never add up to more than the whole, and only the island with the event has some from it
  for (const i of r.islands) {
    assert.ok(i.berries > 0 && i.berries + i.skills <= i.total + 1e-6, i.island);
    if (i.island === island) assert.ok(i.event > 0 && i.event < i.total); else assert.strictEqual(i.event, 0);
  }
  assert.deepStrictEqual(D.eventIslands(game, box.slice(0, 4), week, {}).islands, []);
});

test("the plan covers every island whose berries don't change, and builds only what helps", () => {
  const box = [mon("a", "Raichu", 50), mon("b", "Blastoise", 48), mon("c", "Feraligatr", 45), mon("d", "Pinsir", 50), mon("e", "Gengar", 40), mon("f", "Bagon", 12), mon("g", "Eevee", 10), mon("h", "Clefable", 60)];
  const before = JSON.stringify(box), week = { pot: 60 }, steps = [], r = D.islandPlan(game, box, week, a => steps.push(a));
  assert.strictEqual(JSON.stringify(box), before);
  const fixed = Object.keys(game.islands).filter(i => !game.islands[i].expert && !game.islands[i].weeklyBerries);
  assert.deepStrictEqual(r.islands.map(i => i.island), fixed);
  assert.strictEqual(steps.length, fixed.length + 1);
  assert.ok(r.builds.length > 0 && new Set(r.builds.map(b => b.id)).size === r.builds.length);
  for (const b of r.builds) {
    const p = box.find(p => p.id === b.id);
    assert.ok(F.lastForms(p.species).includes(b.into) && b.to >= 60 && fixed.some(i => b.gains[i] > 0));
    assert.strictEqual(b.evolve, F.evolveCost(p.species, b.into).candy);
    assert.strictEqual(b.candy, F.levelUpCost(p, 60).candy);
  }
  assert.ok(!r.builds.some(b => b.id === "h")); // nothing left to do
  // One island, checked against the whole search with that Pokemon already built
  const top = r.builds[0], island = fixed.reduce((a, i) => top.gains[i] > top.gains[a] ? i : a), best = list => ["curry", "salad", "dessert"].reduce((t, meal) =>
    t + Math.max(...D.plan(game, list, { ...week, island, meal, goal: "strength" }).options[0].teams.map(x => x.total)), 0) / 3;
  const now = best(box), then = best(box.map(p => p.id === top.id ? F.evolved(p, 60, top.into) : p));
  assert.ok(Math.abs(r.islands.find(i => i.island === island).total - now) < now * 0.005);
  assert.ok(Math.abs(then - now - top.gains[island]) < now * 0.01, `${top.gains[island]} vs ${then - now}`);
  assert.deepStrictEqual(D.islandPlan(game, box.slice(0, 4), week).builds, []);
});

test("done: what they did in the game changes everything that depends on it", () => {
  const p = { ...mon("a", "Raichu", 24, { sub: ["Skill Trigger S", "Helping Speed M", "Skill Level Up S"] }), rp: 1000 }, before = JSON.stringify(p);
  const up = F.done(p, { level: 50 });
  assert.strictEqual(JSON.stringify(p), before);
  assert.strictEqual(up.level, 50);
  assert.strictEqual(up.mainSkillLevel, 2); // unlocked at Lv. 50
  assert.ok(Math.abs(F.freqToSecs(up.frequency) - game.species.Raichu.baseFrequency * (1 - 0.002 * 49) * 0.86) <= 2);
  assert.strictEqual(up.rp, Math.round(F.production(up, { fullRP: true }).total));
  assert.strictEqual(F.done({ ...p, rp: 0 }, { level: 50 }).rp, 0); // one without RP stays without it
  assert.strictEqual(F.done(p, { minted: true }).minted, true);
  assert.strictEqual(F.done({ ...p, subskills: { 25: { name: "Helping Speed M", locked: true } } }, { level: 25 }).subskills[25].locked, false);
  // The nickname stays; the species' own name follows it
  assert.strictEqual(F.done(mon("x", "Eevee"), { into: "Espeon" }).name, "x");
  assert.strictEqual(F.done(mon("x", "Eevee", 30, { name: "Eevee" }), { into: "Espeon" }).name, "Espeon");
});

test("keep it?: how a new one compares with its line", () => {
  const old = mon("old", "Raichu", 20), good = mon("good", "Raichu", 50, { mainSkillLevel: 3 });
  assert.deepStrictEqual(F.newcomer([mon("z", "Pinsir")], old), { place: 1, of: 1, better: null, instead: [] });
  const worse = F.newcomer([good], old);
  assert.deepStrictEqual([worse.place, worse.of, worse.better.better.id], [2, 2, "good"]);
  const better = F.newcomer([old], good);
  assert.deepStrictEqual([better.place, better.better, better.instead.map(x => x.id)], [1, null, ["old"]]);
  assert.strictEqual(F.newcomer([mon("w", "Wooper")], mon("c", "Clodsire")).of, 1); // the same candies, but another line
});

test("keep it?: what new ones would bring to the teams is what the plan finds with them in", () => {
  const box = [mon("a", "Raichu", 30), mon("b", "Blastoise", 28), mon("c", "Feraligatr", 25), mon("d", "Pinsir", 30), mon("e", "Gengar", 30)];
  const star = mon("star", "Raichu", 60, { mainSkillLevel: 6, sub: ["Berry Finding S", "Helping Speed M"] }), baby = mon("baby", "Bagon", 10), week = { pot: 60 };
  const r = D.newcomers(game, box, week, [star, baby]), sum = list => Object.fromEntries(D.islandPlan(game, list, week).islands.map(i => [i.island, i.total]));
  const now = sum(box), then = sum([...box, star]);
  assert.ok(r.star.now && Math.abs(then[r.star.now.island] / now[r.star.now.island] - 1 - r.star.now.share) < 0.01);
  assert.ok(r.baby.later && r.baby.later.into === "Salamence" && !(r.baby.now && r.baby.now.share > r.baby.later.share));
  assert.deepStrictEqual(D.newcomers(game, [...box, star], week, [star]).star.now, r.star.now); // itself in the Box doesn't count
  assert.deepStrictEqual(D.newcomers(game, box.slice(0, 3), week, [star]), { star: { now: null, later: null } });
});

test("Nap Island: those on their teams, not whoever gains the most Power by itself", () => {
  const strong = ["Raichu", "Charizard", "Blastoise", "Venusaur", "Ampharos", "Gengar", "Tyranitar", "Dragonite", "Lucario", "Typhlosion", "Feraligatr", "Meganium"];
  const box = [...strong.map((s, i) => mon("s" + i, s, 48 + i % 2, { sub: ["Berry Finding S", "Helping Speed M"] })), mon("low", "Dedenne", 29), mon("lower", "Pichu", 9)];
  const picks = D.napPicks(game, box, { pot: 69, recipeLevel: 30 }, F.napGoals), order = F.napOrder(box, picks, false);
  assert.ok(order.length > 0);
  assert.ok(!order.some(r => ["low", "lower"].includes(r.pokemon.id)), "one that no team uses isn't there");
  assert.ok(order.every(r => r.uses.length || r.joins.length) && order.every(r => r.share > 0 && r.way > 0 && r.way <= 1));
  // On this week's team: last, whatever it gains
  const first = order[0].pokemon.id, again = F.napOrder(box, picks, false, new Set([first]));
  assert.strictEqual(again.at(-1).pokemon.id, first);
  assert.strictEqual(again.at(-1).busy, true);
  assert.deepStrictEqual(D.napPicks(game, box.slice(0, 4), { pot: 69 }, F.napGoals), []);
});

test("Nap Island: the levels to look at", () => {
  assert.deepStrictEqual(F.napGoals(mon("a", "Raichu", 48)), [50, 49, 51]); // the next unlock, then where a week leaves it, without and with a ticket
  assert.deepStrictEqual(F.napGoals(mon("a", "Raichu", 51)), [52, 53]);  // Lv. 60 is too far
  assert.deepStrictEqual(F.napGoals(mon("a", "Raichu", F.TOP_LEVEL)), []);
});

test("Nap Island: early investments, by what they become", () => {
  assert.ok(F.isEarly(mon("a", "Pichu", 9)) && F.isEarly(mon("a", "Pikachu", 45)) && F.isEarly(mon("a", "Raichu", 29)));
  assert.ok(!F.isEarly(mon("a", "Raichu", 30)));
  const box = [mon("weak", "Pichu", 9), mon("baby", "Larvitar", 5), mon("top", "Raichu", F.TOP_LEVEL)], order = F.futureOrder(box);
  assert.deepStrictEqual(order.map(r => [r.pokemon.id, r.into, r.at]).sort(), [["baby", "Tyranitar", 60], ["weak", "Raichu", 60]]);
  assert.ok(order[0].power >= order[1].power);
  assert.strictEqual(F.futureOrder([mon("a", "Raichu", 65)])[0].at, 65);
});
