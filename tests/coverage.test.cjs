const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../formulas.cjs");
const game = require("../gameData.json");
F.setGame(game);

const mon = (species, over = {}) => {
  const s = game.species[species];
  return { id: species, name: species, species, specialty: s.specialty, berry: s.berry, mainSkill: s.mainSkill, mainSkillLevel: 1, level: 60,
    frequency: `${Math.floor(s.baseFrequency / 60)} mins ${s.baseFrequency % 60} secs`, carryLimit: 20, nature: "Serious", subskills: {}, ingredients: {}, ...over };
};
const honey = { 30: "Honey", 60: "Honey" };
const find = (roster, kind, name) => F.coverage(roster, kind).find(r => r.name === name);

test("an empty Box is missing every ingredient and berry, each with someone to look for", () => {
  for (const [kind, list] of [["ingredients", game.ingredients], ["berries", game.berries]]) {
    const rows = F.coverage([], kind);
    assert.deepEqual(rows.map(r => r.name).sort(), list.map(x => x.name).sort());
    assert.ok(rows.every(r => r.state === "missing" && r.look.length && !r.raise));
  }
});

test("legendaries, event forms and Pokemon that still evolve are never suggested", () => {
  const all = ["ingredients", "berries"].flatMap(k => F.coverage([], k)).flatMap(r => r.look);
  assert.ok(all.every(s => !F.LEGENDARY.has(s) && !/Holiday|Halloween|Captain/.test(s) && !Object.values(game.species).some(x => x.evolvesFrom === s)));
});

test("a good Pokemon covers its ingredient, a low one only partly", () => {
  assert.equal(find([mon("Venusaur", { ingredients: honey })], "ingredients", "Honey").state, "good");
  const low = find([mon("Bulbasaur", { level: 5 })], "ingredients", "Honey");
  assert.equal(low.state, "weak");
  assert.deepEqual([low.raise.pokemon.species, low.raise.into], ["Bulbasaur", "Venusaur"]);
  assert.ok(low.raise.share > low.share);
});

test("a finished Pokemon isn't suggested for raising", () => {
  assert.equal(find([mon("Venusaur", { ingredients: honey })], "ingredients", "Honey").raise, null);
});

test("an ingredient still locked by level doesn't count today", () => {
  const at = level => find([mon("Whimsicott", { level, ingredients: { 30: "Glossy Avocado", 60: "Snoozy Tomato" } })], "ingredients", "Snoozy Tomato");
  assert.equal(at(59).state, "missing");
  assert.equal(at(59).raise.pokemon.species, "Whimsicott");
  assert.notEqual(at(60).state, "missing");
});

test("berries go by the species, weakest first", () => {
  const rows = F.coverage([mon("Raichu"), mon("Pichu", { level: 3 })], "berries");
  assert.equal(rows.at(-1).name, "Grepa");
  assert.equal(rows.at(-1).have[0].pokemon.species, "Raichu");
});
