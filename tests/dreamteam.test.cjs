const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

globalThis.Formulas = require("../formulas.cjs");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "dreamteam.js"), "utf-8"));
const { plan, makeContext, prepare, evaluate } = globalThis.DreamTeam;
const game = require("../gameData.json");
globalThis.Formulas.setGame(game);

const WEEK = { island: "Cyan Beach", meal: "curry", pot: 60, recipeLevel: 1, oneLegendary: true };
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

test("only dishes of the week's type that fit the pot are cooked", () => {
  const p = plan(game, roster, { ...WEEK, meal: "salad", pot: 25 });
  for (const d of p.dishes) { const r = game.recipes.find(x => x.name === d.name); assert.equal(r.type, "salad"); assert.ok(r.nrOfIngredients <= 60); }
  assert.ok(p.dishes.reduce((s, d) => s + d.times, 0) <= 3.001);
});

test("a recipe's value isn't given its bonus twice", () => {
  const r = game.recipes.find(x => x.type === "curry" && x.bonusPercent > 0);
  assert.equal(makeContext(game, WEEK).recipes.find(x => x.name === r.name).value, r.value);
});

test("one legendary per team, except Latias with Latios, unless turned off", () => {
  const legends = list => list.members.map(m => m.id).filter(i => ["darkrai", "mewtwo", "latias", "latios"].includes(i)).sort();
  const one = legends(plan(game, roster, WEEK));
  assert.ok(one.length <= 1 || one.join() === "latias,latios", one.join());
  const strong = ["Darkrai", "Mewtwo"].map(s => mon(s.toLowerCase(), s, { frequency: "10 mins 0 secs" }));
  assert.deepEqual(legends(plan(game, [...roster.filter(p => !["darkrai", "mewtwo"].includes(p.id)), ...strong], { ...WEEK, oneLegendary: false })).filter(x => !x.startsWith("lat")), ["darkrai", "mewtwo"]);
});

test("pinned members stay, left-out ones never appear, and the rest is the best found", () => {
  const free = plan(game, roster, WEEK);
  const weakest = roster.find(p => !free.members.some(m => m.id === p.id) && !["latias", "latios", "mewtwo", "darkrai"].includes(p.id)).id;
  const pinned = plan(game, roster, { ...WEEK, locked: [weakest] });
  assert.ok(pinned.members.some(m => m.id === weakest && m.locked));
  assert.ok(pinned.total <= free.total + 1);
  const gone = free.members[0].id;
  assert.ok(!plan(game, roster, { ...WEEK, excluded: [gone] }).members.some(m => m.id === gone));
});

test("on a small roster the search matches trying every team", () => {
  const ctx = makeContext(game, WEEK), all = roster.map(p => prepare(p, ctx)), legal = t => { const l = t.filter(m => m.legendary).map(m => m.species); return l.length < 2 || (l.length === 2 && l.includes("Latias") && l.includes("Latios")); };
  let best = 0;
  const go = (i, t) => { if (t.length === 5) { if (legal(t)) best = Math.max(best, evaluate(t, ctx).total); return; } for (let j = i; j < all.length; j++) go(j + 1, [...t, all[j]]); };
  go(0, []);
  assert.ok(plan(game, roster, WEEK).total >= best * 0.999);
});

test("a short roster still gets an answer, on every island", () => {
  assert.equal(plan(game, roster.slice(0, 3), WEEK).members.length, 3);
  for (const island of Object.keys(game.islands)) assert.equal(plan(game, roster, { ...WEEK, island, berries: ["Leppa", "Grepa", "Mago"] }).members.length, 5);
});
