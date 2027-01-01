const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

globalThis.Formulas = require("../formulas.cjs");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "dreamteam.js"), "utf-8"));
const { plan, makeContext, prepare, evaluate, bestFor } = globalThis.DreamTeam;
const game = require("../gameData.json");
globalThis.Formulas.setGame(game);

const WEEK = { island: "Cyan Beach", meal: "curry", pot: 60 };
const mon = (id, species, over = {}) => ({ id, name: id, species, specialty: game.species[species].specialty, berry: game.species[species].berry, mainSkill: game.species[species].mainSkill,
  mainSkillLevel: 3, level: 50, frequency: "40 mins 0 secs", carryLimit: 25, nature: "Serious", subskills: {}, ingredients: {}, ...over });
const day = (list, week = WEEK) => { const ctx = makeContext(game, week); return evaluate(list.map(p => prepare(p, ctx)), ctx, true); };
const roster = ["Raichu", "Ampharos", "Charizard", "Blastoise", "Gardevoir", "Golem", "Clefable", "Darkrai", "Mewtwo", "Latias", "Latios", "Dodrio"].map(s => mon(s.toLowerCase(), s));

test("berries that aren't favorites still count, at half the value", () => {
  const p = mon("r", "Raichu"); // Grepa
  const away = day([p]).parts[0].berries, home = day([p], { ...WEEK, island: "Old Gold Power Plant" }).parts[0].berries;
  assert.ok(away > 0);
  assert.ok(Math.abs(home / away - 2) < 0.01);
});

test("strength skills count by what they really add", () => {
  const low = day([mon("a", "Ampharos", { mainSkillLevel: 1 })]).skills, high = day([mon("a", "Ampharos", { mainSkillLevel: 7 })]).skills;
  assert.ok(Math.abs(high / low - 6858 / 880) < 0.01);
});

test("an energy healer makes teammates produce more; Bad Dreams tires them", () => {
  const worker = mon("d", "Dodrio");
  const alone = day([worker]).parts[0].berries;
  assert.ok(day([worker, mon("g", "Gardevoir", { mainSkillLevel: 6, frequency: "25 mins 0 secs" })]).parts[0].berries > alone);
  assert.ok(day([worker, mon("k", "Darkrai", { frequency: "20 mins 0 secs" })]).parts[0].berries < alone);
});

const speciesFor = ing => Object.keys(game.species).find(n => game.species[n].ingredient0[0].ingredient === ing && game.species[n].specialty === "Ingredients");
const cooks = [...new Set(["Soft Potato", "Greengrass Corn", "Tasty Mushroom", "Bean Sausage", "Honey", "Fiery Herb", "Pure Oil", "Fancy Egg"].map(speciesFor).filter(Boolean))].map(s => mon("cook-" + s, s, { frequency: "15 mins 0 secs", level: 25 }));
const everyone = [...roster, ...cooks];

test("every dish offered is the week's type and fits the pot, unless it says it needs a pot skill", () => {
  for (const sunday of [false, true]) {
    const { options } = plan(game, everyone, { ...WEEK, pot: 40, sunday });
    assert.ok(options.length > 0);
    for (const o of options) { const r = game.recipes.find(x => x.name === o.dish); assert.equal(r.type, "curry"); assert.ok(r.nrOfIngredients <= (sunday ? 80 : 40) || o.needsPotSkill); assert.ok(o.times <= 3); }
  }
});

test("Sunday's double pot never offers a smaller dish", () => {
  const biggest = sunday => Math.max(...plan(game, everyone, { ...WEEK, pot: 25, sunday }).options.filter(o => !o.needsPotSkill).map(o => o.value));
  assert.ok(biggest(true) >= biggest(false));
});

test("the dish decides the team: it can be made whenever any team could make it daily", () => {
  const { options } = plan(game, everyone, WEEK);
  const o = options[0], team = o.members.map(m => everyone.find(p => p.id === m.id));
  assert.ok(o.times >= 0.95);
  for (const n of o.needs) assert.ok(n.found >= n.need * o.times - 1e-6, n.name);
  assert.equal(team.length, 5);
});

test("dishes they can count on come first, biggest first", () => {
  const { options } = plan(game, everyone, WEEK), sure = options.filter(o => o.times >= 0.95 && !o.needsPotSkill);
  assert.deepEqual(options.slice(0, sure.length), sure);
  for (let i = 1; i < sure.length; i++) assert.ok(sure[i - 1].value >= sure[i].value);
});

const legends = o => o.members.map(m => m.id).filter(i => ["darkrai", "mewtwo", "latias", "latios"].includes(i));
test("one legendary per team, except Latias with Latios", () => {
  for (const o of plan(game, everyone, WEEK).options) { const l = legends(o).sort(); assert.ok(l.length <= 1 || l.join() === "latias,latios", l.join()); }
});

test("the one-legendary rule can't be turned off, not even by a week saved when it could", () => {
  const { LEGENDARY } = globalThis.Formulas, off = { ...WEEK, oneLegendary: false };
  const strong = roster.map(p => LEGENDARY.has(p.species) ? { ...p, level: 65, frequency: "20 mins 0 secs" } : p);
  const allowed = ids => { const l = ids.filter(i => LEGENDARY.has(strong.find(p => p.id === i).species)).sort(); return l.length <= 1 || l.join() === "latias,latios"; };
  const { islands } = globalThis.DreamTeam.eventIslands(game, strong, off, {});
  assert.ok(islands.length > 0);
  for (const i of islands) assert.ok(allowed(i.team), `${i.island}: ${i.team}`);
  for (const goal of ["strength", "dish"]) for (const o of plan(game, strong, { ...off, goal }).options) for (const t of o.teams) assert.ok(allowed(t.members.map(m => m.id)), t.kinds.join());
});

test("of the ones they kept that can't go together, the last one chosen stays and the team is still five", () => {
  const yours = kept => plan(game, everyone, { ...WEEK, goal: "strength", kept: { "": kept } }).options[0].teams.find(t => t.kinds.includes("yours"));
  const t = yours(["latias", "raichu", "darkrai"]);
  assert.deepStrictEqual(t.members.filter(m => m.locked).map(m => m.id).sort(), ["darkrai", "raichu"]);
  assert.equal(t.members.length, 5);
  assert.deepStrictEqual(legends(t), ["darkrai"]);
  assert.deepStrictEqual(legends(yours(["latias", "latios"])).sort(), ["latias", "latios"]);
});

test("a legendary with a favorite berry is preferred unless it's much worse", () => {
  const week = { ...WEEK, island: "Lapis Lakeside" }; // Mewtwo's Mago is a favorite; Darkrai's Wiki isn't
  const at = (darkrai, mewtwo) => plan(game, [...everyone.filter(p => !["darkrai", "mewtwo", "latias", "latios"].includes(p.id)), mon("darkrai", "Darkrai", darkrai), mon("mewtwo", "Mewtwo", mewtwo)], week).options;
  // A dish both can cook (only Darkrai makes some of them possible, and then it goes)
  const near = at({ frequency: "22 mins 0 secs", mainSkillLevel: 2 }, { frequency: "24 mins 0 secs", mainSkillLevel: 3 }).find(o => o.dish.includes("Corn Stew"));
  assert.ok(!legends(near).includes("darkrai"), legends(near).join());
  const far = at({ frequency: "3 mins 0 secs", mainSkillLevel: 7 }, { frequency: "90 mins 0 secs", mainSkillLevel: 1, level: 5 })[0];
  assert.ok(legends(far).includes("darkrai"));
});

test("pinned members stay, even a legendary without a favorite berry; left-out ones never appear", () => {
  const week = { ...WEEK, island: "Lapis Lakeside" }, { dish } = plan(game, everyone, week).options[0];
  const pinned = plan(game, everyone, { ...week, kept: { [dish]: ["darkrai"] } }).options[0];
  assert.ok(pinned.members.some(m => m.id === "darkrai" && m.locked));
  const gone = plan(game, everyone, WEEK).options[0].members[0].id;
  for (const o of plan(game, everyone, { ...WEEK, excluded: [gone] }).options) assert.ok(!o.members.some(m => m.id === gone));
});

test("keeping a whole team for one dish changes nothing else", () => {
  const free = plan(game, everyone, WEEK).options;
  const odd = everyone.filter(p => !free[0].members.some(m => m.id === p.id)).slice(-5).map(p => p.id);
  const kept = plan(game, everyone, { ...WEEK, kept: { [free[0].dish]: odd, "Not on the list": odd } }).options;
  assert.deepEqual(kept.map(o => o.dish), free.map(o => o.dish));
  assert.deepEqual(kept[0].members.map(m => m.id).sort(), [...odd].sort());
  assert.ok(kept[0].members.every(m => m.locked));
  assert.deepEqual(kept.slice(1), free.slice(1));
});

test("a short roster still gets an answer, on every island", () => {
  assert.equal(plan(game, roster.slice(0, 3), WEEK).options[0].members.length, 3);
  for (const island of Object.keys(game.islands)) assert.equal(plan(game, everyone, { ...WEEK, island, berries: ["Leppa", "Grepa", "Mago"] }).options[0].members.length, 5);
});

test("each Expert island uses its own rules", () => {
  const berry = n => game.species[n].berry;
  const at = (island, berries) => prepare(mon("b", "Blastoise"), makeContext(game, { ...WEEK, island, berries }));
  const base = at("Cyan Beach", []), C = "Cyan Beach (Expert Mode)", G = "Greengrass Isle (Expert Mode)", mine = berry("Blastoise");
  const speed = (island, berries) => Math.round(base.perHour / at(island, berries).perHour * 100) / 100;
  assert.deepEqual([speed(C, [mine, "Mago", "Wiki"]), speed(C, ["Pecha", mine, "Wiki"]), speed(C, ["Pecha", "Mago", "Wiki"])], [0.8, 1, 1.35]);
  assert.deepEqual([speed(G, [mine, "Mago", "Wiki"]), speed(G, ["Pecha", mine, "Wiki"]), speed(G, ["Pecha", "Mago", "Wiki"])], [0.9, 1, 1.15]);
  assert.equal(at(C, [mine, "Mago", "Wiki"]).carry - base.carry, 5);
});

test("Expert Mode's weekly bonus helps only Pokemon with a favorite berry", () => {
  const at = (species, bonus, island = "Greengrass Isle (Expert Mode)", fav = true) => prepare(mon("b", species), makeContext(game, { ...WEEK, island, bonus, berries: fav ? ["Mago", game.species[species].berry, "Wiki"] : ["Mago", "Wiki", "Grepa"] }));
  const perHelp = m => m.ings.reduce((a, b) => a + b, 0), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " vs " + b);
  const ing = Object.keys(game.species).find(n => game.species[n].specialty === "Ingredients" && !["Mago", "Wiki", "Grepa"].includes(game.species[n].berry));
  const other = Object.keys(game.species).find(n => game.species[n].specialty === "Berries" && !["Mago", "Wiki", "Grepa"].includes(game.species[n].berry));
  near(at(ing, "berry").eachBerry / at(ing, "").eachBerry, 1.2);
  { const r = at(ing, "skill").skillChance / at(ing, "").skillChance; assert.ok(r > 1.15 && r <= 1.25, r); } // a bit under 1.25: the sure activation comes less often
  near(perHelp(at(ing, "ingredient")) - perHelp(at(ing, "")), 1.5);
  near(perHelp(at(other, "ingredient")) - perHelp(at(other, "")), 1);
  for (const b of ["berry", "skill", "ingredient"]) for (const [x, y] of [[at(ing, b, undefined, false), at(ing, "", undefined, false)], [at(ing, b, "Cyan Beach"), at(ing, "", "Cyan Beach")]]) {
    near(x.eachBerry, y.eachBerry); near(x.skillChance, y.skillChance); near(perHelp(x), perHelp(y));
  }
});

test("the Good Camp Ticket makes the pot bigger and the helpers faster", () => {
  const { potRoom } = globalThis.DreamTeam;
  assert.equal(potRoom({ pot: 81 }), 81);
  assert.equal(potRoom({ pot: 81, camp: true }), 122); // what the game shows
  assert.equal(potRoom({ pot: 81, camp: true, sunday: true }), 243);
  const p = mon("r", "Raichu");
  const plain = prepare(p, makeContext(game, WEEK)), camp = prepare(p, makeContext(game, { ...WEEK, camp: true }));
  assert.ok(Math.abs(camp.perHour / plain.perHour - 1.2) < 1e-9);
  assert.equal(camp.carry, 30);
});

test("with the ticket, dishes that don't fit the normal pot can be planned", () => {
  const week = { ...WEEK, pot: 69 };
  const without = plan(game, roster, week).options, with_ = plan(game, roster, { ...week, camp: true }).options;
  assert.ok(without.every(o => o.size <= 69 || o.needsPotSkill));
  assert.ok(with_.every(o => o.size <= 104 || o.needsPotSkill));
  assert.ok(Math.max(...with_.map(o => o.value)) >= Math.max(...without.map(o => o.value)));
});

const HOLIDAY = { rules: [{ types: ["Ice"], ingredients: 1, skill: 1.25, skillLevels: 3 }] };
test("an event's bonus helps only the types it names", () => {
  const ice = mon("w", "Walrein", { mainSkillLevel: 2 }), other = mon("d", "Dodrio");
  const ctx = makeContext(game, WEEK), evCtx = makeContext(game, { ...WEEK, event: HOLIDAY });
  const [a, b] = [prepare(ice, ctx), prepare(ice, evCtx)];
  assert.ok(b.boosted && !a.boosted);
  assert.ok(b.skillChance / a.skillChance > 1.1 && b.skillChance / a.skillChance <= 1.25);
  assert.strictEqual(b.skillLevel, Math.min(5, game.mainSkills[ice.mainSkill].maxLevel));
  assert.ok(b.itemsPerHelp > a.itemsPerHelp);
  assert.deepStrictEqual({ ...prepare(other, evCtx), ings: null, p: null }, { ...prepare(other, ctx), ings: null, p: null });
});

test("events differ: everyone, a specialty or a species, and what they do to the pot and the dishes", () => {
  const as = (event, species = "Raichu") => prepare(mon("r", species, { mainSkillLevel: 1 }), makeContext(game, { ...WEEK, event }));
  const everyoneToo = as({ rules: [{ skillLevels: 1 }] });
  assert.ok(everyoneToo.skillLevel === 2 && !everyoneToo.boosted, "a bonus for everyone doesn't single anyone out");
  assert.ok(as({ rules: [{ specialties: [game.species.Raichu.specialty], berry: 1.5 }] }).boosted);
  assert.ok(!as({ rules: [{ species: ["Mewtwo"], berry: 1.5 }] }).boosted);
  const two = as({ rules: [{ skillLevels: 1 }, { types: ["Electric"], skillLevels: 3 }] });
  assert.strictEqual(two.skillLevel, 4, "of two bonuses of the same kind only the larger counts");
  assert.strictEqual(globalThis.DreamTeam.potRoom({ pot: 60, event: { pot: 2 }, sunday: true }), 240);
  const team = [mon("a", "Raichu")], dish = game.recipes.find(r => r.type === "curry");
  assert.ok(dish);
  assert.deepStrictEqual(day(team, { ...WEEK, event: { rules: [], dish: 1.25 } }).berries, day(team).berries);
});

test("Extra Tasty: the chance adds up until one comes out", () => {
  const { tastyFactor } = globalThis.DreamTeam, near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, a + " vs " + b);
  near(tastyFactor(0, 0, false), 1.1);  // 10% of the dishes, x2
  near(tastyFactor(0, 0, true), 1.6);   // 30% on Sunday, x3
  // About 4 activations a day of +10%. Counting each for one meal only would give 1.23
  assert.ok(tastyFactor(1.3, 10, false) > 1.33 && tastyFactor(1.3, 10, false) < 1.4, tastyFactor(1.3, 10, false));
  assert.ok(tastyFactor(1.3, 10, true) > 1.8);
});

test("main skills count for the whole team, as they do in the game", () => {
  const skill = name => Object.keys(game.species).find(n => game.species[n].mainSkill === name);
  const parts = (...list) => day(list.map((s, i) => mon("m" + i, s))).parts;
  // Berry Burst brings every teammate's berries too
  const burst = skill("Berry Burst"), fx = parts(burst, "Golem")[0].fx;
  assert.ok(fx.berries === 21 && fx.mateBerries === 2);
  // Metronome and copied skills do something now
  assert.ok(parts(skill("Metronome"))[0].skill > 0);
  assert.ok(parts("Ditto", "Raichu")[0].fx.strength === parts("Raichu")[0].fx.strength);
  // Latias and Latios, and Plus with Minus, do more together
  assert.ok(parts("Latios", "Latias")[0].fx.berries > parts("Latios", "Golem")[0].fx.berries);
  const minus = skill("Minus (Cooking Power-Up S)"), plus = skill("Plus (Ingredient Magnet S)");
  assert.ok(parts(minus, plus)[0].fx.energyOne > 0 && parts(minus, "Golem")[0].fx.energyOne === 0);
  // Honchkrow's list isn't the ingredients it finds by itself
  const lucky = parts("Honchkrow")[0].fx.ings;
  assert.ok(lucky[game.ingredients.findIndex(i => i.name === "Bean Sausage")] > 0 && lucky[game.ingredients.findIndex(i => i.name === "Fiery Herb")] === 0);
});

const ices = ["Walrein", "Abomasnow", "Glaceon", "Cetitan"].map(s => mon("ice-" + s, s));
test("each dish has other teams to choose from, all different and none better than the best", () => {
  const { options } = plan(game, [...everyone, ...ices], { ...WEEK, event: HOLIDAY });
  for (const o of options) {
    const { teams } = o, sets = teams.map(t => t.members.map(m => m.id).sort().join());
    assert.strictEqual(new Set(sets).size, sets.length, "no team twice");
    assert.ok(teams[0].kinds.includes("best") && teams[0].versusBest === 0);
    assert.deepStrictEqual(o.members.map(m => m.id), teams[0].members.map(m => m.id));
    const kinds = teams.flatMap(t => t.kinds);
    assert.ok(kinds.includes("event") && kinds.includes("usual"));
    assert.ok(teams.find(t => t.kinds.includes("event")).members.some(m => m.boosted));
    for (const t of teams) assert.strictEqual(t.members.length, 5);
  }
});

test("no event: no event team. And the best teams are ready before the others", () => {
  let first = null;
  const { options } = plan(game, everyone, WEEK, p => { first = p; });
  assert.ok(options.every(o => o.teams.every(t => !t.kinds.includes("event") && !t.kinds.includes("usual"))));
  assert.deepStrictEqual(first.options.map(o => o.dish), options.map(o => o.dish));
  assert.ok(first.options.every(o => o.teams.length === 1));
});

test("their own team comes first and the best one stays, to go back to", () => {
  const free = plan(game, everyone, WEEK).options[0], keep = everyone.filter(p => !free.members.some(m => m.id === p.id)).slice(0, 1).map(p => p.id);
  const [o] = plan(game, everyone, { ...WEEK, kept: { [free.dish]: keep } }).options;
  assert.ok(o.teams[0].kinds[0] === "yours" && o.teams[0].members.some(m => m.id === keep[0] && m.locked));
  assert.deepStrictEqual(o.teams[1].members.map(m => m.id), free.members.map(m => m.id));
});

const STRONG = { ...WEEK, goal: "strength" };
test("for strength, no team is stronger than the first, and the biggest dish's says what it gives up", () => {
  const [o] = plan(game, everyone, STRONG).options;
  assert.ok(o.kinds.includes("best") && o.versusBest === 0 && o.members.length === 5);
  for (const t of o.teams) assert.ok(t.versusBest <= 1e-9, t.kinds.join());
  const dishes = plan(game, everyone, WEEK).options, row = o.teams.find(t => t.kinds.includes("dish")), ids = t => t.members.map(m => m.id).sort();
  assert.equal(row.biggest, dishes[0].dish);
  assert.deepStrictEqual(ids(row), ids(dishes[0])); // the same team "Biggest dish" gives it
  for (const d of dishes) for (const t of d.teams) assert.ok(day(t.members.map(m => everyone.find(p => p.id === m.id)), STRONG).total <= o.total + 1);
});

test("nobody in the Box makes the strongest team stronger, even when the pot needs a skill", () => {
  const { LEGENDARY } = globalThis.Formulas, legal = team => team.filter(p => LEGENDARY.has(p.species)).length < 2;
  const box = [...everyone, mon("pot", "Flareon", { mainSkillLevel: 6, frequency: "20 mins 0 secs" })];
  for (const pot of [21, 60]) {
    const week = { ...STRONG, pot }, [o] = plan(game, box, week).options, team = o.members.map(m => box.find(p => p.id === m.id));
    for (const i of team.keys()) for (const p of box) {
      const other = team.map((q, j) => j === i ? p : q);
      if (!team.includes(p) && legal(other)) assert.ok(day(other, week).total <= o.total + 1, `pot ${pot}: ${p.name} for ${team[i].name}`);
    }
  }
});

test("a day's menu never takes more meals or ingredients than there are", () => {
  for (const sunday of [false, true]) {
    const [o] = plan(game, everyone, { ...STRONG, sunday }).options;
    const r = day(o.members.map(m => everyone.find(p => p.id === m.id)), { ...STRONG, sunday });
    assert.ok(r.menu.length > 0 && r.menu.length <= 5);
    assert.ok(r.menu.reduce((t, d) => t + d.times, 0) <= 3 + 1e-9);
    if (sunday) assert.ok(r.menu.every(d => Number.isInteger(d.times)), "whole meals on Sunday");
    r.supply.forEach((found, x) => {
      const needs = r.menu.map(d => (d.dish.needs.find(n => n[0] === x) || [0, 0])[1]), used = r.menu.reduce((t, d, i) => t + d.times * needs[i], 0);
      assert.ok(used <= found * (sunday ? 7 : 1) + 0.05 * Math.max(0, ...needs) + 1e-6); // almost enough counts as enough
    });
  }
});

test("recipe levels: a dish's own, then the usual one, up to the game's most", () => {
  const { RECIPE_LEVELS, USUAL_LEVEL, levelOf } = globalThis.DreamTeam;
  assert.equal(RECIPE_LEVELS.length, 70);
  for (const r of game.recipes) assert.ok(Math.abs(r.value * RECIPE_LEVELS[69] / r.valueMax - 1) < 0.001, r.name);
  assert.equal(levelOf({}, "A"), USUAL_LEVEL);
  assert.equal(levelOf({ recipeLevel: 45, recipeLevels: { A: 12 } }, "A"), 12);
  assert.equal(levelOf({ recipeLevel: 99 }, "B"), 70);
  const total = recipeLevel => plan(game, everyone, { ...STRONG, recipeLevel }).options[0].total;
  assert.ok(total(60) > total(10));
});

test("for strength, their own team is kept under no dish", () => {
  const free = plan(game, everyone, STRONG).options[0], one = everyone.find(p => !free.members.some(m => m.id === p.id)).id;
  const [o] = plan(game, everyone, { ...STRONG, kept: { "": [one] } }).options;
  assert.ok(o.kinds[0] === "yours" && o.members.some(m => m.id === one && m.locked));
  assert.ok(o.teams.some(t => t.kinds.includes("best")));
});

test("who to raise: each step's gain is what the whole search finds with that Pokemon changed", () => {
  const F = globalThis.Formulas, sub = name => ({ name });
  const box = [
    mon("a", "Raichu", { level: 48, subskills: { 10: sub("Helping Speed S"), 25: sub("Skill Trigger M"), 50: sub("Berry Finding S") } }), mon("b", "Blastoise", { level: 57 }), mon("c", "Feraligatr", { level: 45, mainSkillLevel: 2 }),
    mon("d", "Pinsir", { level: 58 }), mon("e", "Gengar", { level: 49 }), mon("f", "Wigglytuff", { level: 29 }), mon("g", "Vaporeon", { level: 40 }), mon("h", "Clefable", { level: 24 }),
  ];
  const week = { ...WEEK, goal: "strength" }, best = list => Math.max(...plan(game, list, week).options[0].teams.map(t => t.total));
  const before = JSON.stringify(box), r = globalThis.DreamTeam.raises(game, box, week), now = best(box);
  // What the total is made of, as the Board shows it: the same parts as the Dream Team's own
  assert.ok(r.berries > 0 && r.berries + r.skills <= r.total + 1e-6);
  assert.strictEqual(r.event, 0); // no event this week
  assert.strictEqual(JSON.stringify(box), before);
  assert.ok(Math.abs(r.total - now) < 1 && r.steps.length > 0);
  let same = 0;
  for (const s of r.steps) {
    const { options } = F.nextSteps(box.find(p => p.id === s.id)).find(x => x.kind === s.kind);
    const gain = options.reduce((t, o) => t + best(box.map(p => p.id === s.id ? o : p)) - now, 0) / options.length;
    // The whole search also tries the biggest dish's team, so once in a while it finds a little more
    assert.ok(s.gain < gain + now * 0.002, `${s.kind} ${s.id}: ${s.gain} vs ${gain}`);
    if (Math.abs(s.gain - gain) < now * 0.002) same++;
    assert.ok(s.gain > r.total * 0.01 && s.team.length === 5);
  }
  assert.ok(same >= r.steps.length - 1);
  const candy = r.steps.filter(s => s.kind === "candy").map(s => s.gain / s.candy);
  assert.deepStrictEqual(candy, [...candy].sort((a, b) => b - a));
  const more = globalThis.DreamTeam.raisesElsewhere(game, box, week, r.steps);
  assert.ok(more.every(s => s.of >= 5 && s.also >= 0 && s.also <= s.of));
  assert.deepStrictEqual(globalThis.DreamTeam.raises(game, box.slice(0, 4), week).steps, []);
  // The quick answer that comes first is never above the final one
  let quick = null;
  globalThis.DreamTeam.raises(game, box, week, a => { quick = a; });
  assert.ok(quick.total === r.total && quick.steps.length > 0 && quick.steps.every(q => { const s = r.steps.find(s => s.id === q.id && s.kind === q.kind); return s && s.gain >= q.gain - 1e-6; }));
  // With a Candy Boost: one level each, within its days, the most for each Dream Shard first
  const boost = { exp: 2, shards: 5, perDay: 500, days: 2 }, b = globalThis.DreamTeam.raises(game, box, { ...week, boost }), fed = b.steps.filter(s => s.kind === "candy");
  assert.ok(Math.abs(b.total - now) < 1 && fed.length > 0 && new Set(fed.map(s => s.id)).size === fed.length);
  const rate = fed.map(s => s.gain / s.shards);
  assert.deepStrictEqual(rate, [...rate].sort((x, y) => y - x));
  for (const s of fed) {
    const o = F.nextSteps(box.find(p => p.id === s.id), boost).find(x => x.kind === "candy" && x.to === s.to).options[0];
    assert.ok(s.candy <= 1000 && s.plain.candy > s.candy && s.shards > s.plain.shards);
    assert.ok(s.gain < best(box.map(p => p.id === s.id ? o : p)) - now + now * 0.002);
  }
  assert.ok(globalThis.DreamTeam.raisesElsewhere(game, box, { ...week, boost }, b.steps).every(s => s.also <= s.of));
});

test("each member says what they find and what their main skill does, as in their sentences", () => {
  const members = plan(game, roster, { ...WEEK, goal: "strength" }).options[0].teams.flatMap(t => t.members), kinds = new Set();
  for (const m of members) {
    kinds.add(m.does.kind); assert.ok(m.does.times >= 0);
    for (const [name, n] of m.finds) assert.ok(n > 0 && m.reasons[0].startsWith("Finds ") && m.reasons[0].includes(`${n.toLocaleString("en-US")} ${name}`));
  }
  assert.ok(members.some(m => m.finds.length) && kinds.has("strength"));
});

test("Dishes: every dish of a kind comes with a team, the same one Dream Team gives it, and how often that team makes it", () => {
  const rules = [{ types: ["Water"], ingredients: 1, skill: 1.5 }];
  for (const event of [null, { rules }]) {
    const week = { ...WEEK, pot: 40, goal: "dish", event }, seen = [];
    const { of, dishes } = globalThis.DreamTeam.dishTeams(game, everyone, week, f => seen.push(f.dishes.length));
    assert.deepStrictEqual(dishes.map(d => d.dish).sort(), game.recipes.filter(r => r.type === "curry" && r.ingredients.length).map(r => r.name).sort());
    assert.ok(of === dishes.length && seen.length === of && seen.every((n, i) => n === i + 1));
    const ctx = makeContext(game, week);
    for (const d of dishes) {
      assert.equal(d.members.length, 5, d.dish);
      const team = d.members.map(m => prepare(everyone.find(p => p.id === m.id), ctx));
      assert.ok(Math.abs(evaluate(team, { ...ctx, dish: ctx.recipes.find(r => r.name === d.dish) }, true).times - d.times) < 1e-9, d.dish);
    }
    assert.ok(dishes.some(d => d.size > 40)); // the ones the pot can't hold are there too
    for (const o of plan(game, everyone, week).options) {
      const best = o.teams.find(t => t.kinds.includes("best")), mine = dishes.find(d => d.dish === o.dish);
      assert.deepStrictEqual(mine.members.map(m => m.id).sort(), best.members.map(m => m.id).sort(), o.dish);
      assert.equal(mine.times, best.times);
    }
  }
});

test("a team they chose is checked as it is: same strength as the day's, and each change adds what it says", () => {
  const { check, together } = globalThis.DreamTeam, ids = ["raichu", "golem", "clefable", "dodrio", "mewtwo"], week = { ...WEEK, excluded: ["golem"] };
  const c = check(game, everyone, week, ids), strength = ids => day(ids.map(id => everyone.find(p => p.id === id)), { ...WEEK, goal: "strength" }).total;
  assert.deepStrictEqual([...c.team.members.map(m => m.id)], ids); // also who is left out of the recommended ones
  assert.ok(Math.abs(c.team.total - strength(ids)) < 1e-6);
  assert.ok(Math.abs(c.adds.golem - (c.team.total - strength(ids.filter(id => id !== "golem")))) < 1e-6);
  const seat = c.seats.find(s => s.out === "golem"), best = seat.options[0];
  assert.ok(Math.abs(strength(ids.map(id => id === "golem" ? best.id : id)) - c.team.total - best.strength) < 1e-6);
  assert.ok(!seat.options.some(o => ["darkrai", "latias", "latios"].includes(o.id)), "two legendaries on a team");
  assert.ok(c.seats.find(s => s.out === "mewtwo").options.some(o => o.id === "darkrai"));
  assert.ok(together(["Latias", "Latios", "Golem"]) && !together(["Latias", "Mewtwo"]));
  assert.ok(c.steps.length > 0 && c.steps.every(s => ids.includes(s.id) && s.gain > 0));
});

test("a team they chose can have fewer than five, and someone who is gone from the Box is left out", () => {
  const { check } = globalThis.DreamTeam, c = check(game, everyone, WEEK, ["raichu", "gone", "raichu"]);
  assert.deepStrictEqual([...c.ids], ["raichu"]);
  assert.equal(c.seats.find(s => s.out === null).options.length, everyone.length - 1);
  const none = check(game, everyone, WEEK, []);
  assert.equal(none.team, null);
  assert.equal(none.seats.length, 1);
});
