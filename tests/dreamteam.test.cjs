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

const WEEK = { island: "Cyan Beach", meal: "curry", pot: 60, oneLegendary: true };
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

test("a legendary with a favorite berry is preferred unless it's much worse", () => {
  const week = { ...WEEK, island: "Lapis Lakeside" }; // Mewtwo's Mago is a favorite; Darkrai's Wiki isn't
  const at = (darkrai, mewtwo) => plan(game, [...everyone.filter(p => !["darkrai", "mewtwo", "latias", "latios"].includes(p.id)), mon("darkrai", "Darkrai", darkrai), mon("mewtwo", "Mewtwo", mewtwo)], week).options[0];
  const near = at({ frequency: "22 mins 0 secs", mainSkillLevel: 2 }, { frequency: "24 mins 0 secs", mainSkillLevel: 3 });
  assert.ok(!legends(near).includes("darkrai"), legends(near).join());
  const far = at({ frequency: "3 mins 0 secs", mainSkillLevel: 7 }, { frequency: "90 mins 0 secs", mainSkillLevel: 1, level: 5 });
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
  near(at(ing, "skill").skillChance / at(ing, "").skillChance, 1.25);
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

test("an event's bonus helps only the types it names", () => {
  const event = { types: ["Ice"], ingredients: 1, skill: 1.25, skillLevels: 3 };
  const ice = mon("w", "Walrein", { mainSkillLevel: 2 }), other = mon("d", "Dodrio");
  const ctx = makeContext(game, WEEK), evCtx = makeContext(game, { ...WEEK, event });
  const [a, b] = [prepare(ice, ctx), prepare(ice, evCtx)];
  assert.ok(b.boosted && !a.boosted);
  assert.ok(Math.abs(b.skillChance / a.skillChance - 1.25) < 1e-9);
  assert.strictEqual(b.skillLevel, Math.min(5, game.mainSkills[ice.mainSkill].maxLevel));
  assert.ok(b.itemsPerHelp > a.itemsPerHelp);
  assert.deepStrictEqual({ ...prepare(other, evCtx), ings: null, p: null }, { ...prepare(other, ctx), ings: null, p: null });
});
