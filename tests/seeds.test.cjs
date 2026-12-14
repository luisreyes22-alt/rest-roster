const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../formulas.cjs");
const game = require("../gameData.json");
F.setGame(game);

const max = s => game.mainSkills[game.species[s].mainSkill].maxLevel;
const mon = (species, over = {}) => ({ id: species, name: species, species, specialty: game.species[species].specialty, berry: game.species[species].berry, mainSkill: game.species[species].mainSkill,
  mainSkillLevel: 2, level: 50, frequency: "40 mins 0 secs", carryLimit: 25, nature: "Serious", subskills: {}, ingredients: {}, ...over });
const subs = o => Object.fromEntries(Object.entries(o).map(([k, name]) => [k, { name }]));

test("a main skill seed adds one level and stops at the highest", () => {
  const r = F.itemGain(mon("Raichu"), "main");
  assert.deepEqual([r.from, r.to, r.seeds], [2, 3, max("Raichu") - 2]);
  assert.ok(r.gain > 0 && r.full > r.gain);
  assert.equal(F.itemGain(mon("Raichu", { mainSkillLevel: max("Raichu") }), "main"), null);
});

test("levels that evolving gives for free don't take a seed", () => {
  const left = game.species.Pichu.remainingEvolutions;
  assert.equal(left, 2);
  assert.equal(F.itemGain(mon("Pichu", { mainSkillLevel: max("Pichu") - left }), "main"), null);
  assert.equal(F.itemGain(mon("Pichu", { mainSkillLevel: 1 }), "main").seeds, max("Pichu") - left - 1);
});

test("warns when a Skill Level Up is about to make the seed useless", () => {
  const p = mon("Raichu", { mainSkillLevel: max("Raichu") - 1, subskills: subs({ 70: "Skill Level Up M" }) });
  assert.equal(F.itemGain(p, "main").wait.slot, 70);
  assert.equal(F.itemGain({ ...p, mainSkillLevel: 1 }, "main").wait, undefined);
});

test("a sub skill seed only improves unlocked ones, and averages when the game picks", () => {
  const p = mon("Raichu", { subskills: subs({ 10: "Helping Speed S", 25: "Skill Trigger S", 70: "Ingredient Finder S" }) });
  const r = F.itemGain(p, "sub");
  assert.deepEqual(r.changes.map(c => c.to), ["Helping Speed M", "Skill Trigger M"]);
  assert.ok(Math.abs(r.gain - (r.changes[0].gain + r.changes[1].gain) / 2) < 1e-9);
  assert.equal(r.next.slot, 70);
  assert.equal(F.itemGain(mon("Raichu", { subskills: subs({ 70: "Helping Speed S" }) }), "sub"), null);
});

test("no sub skill can end up twice, and gold ones can't be improved", () => {
  assert.equal(F.itemGain(mon("Raichu", { subskills: subs({ 10: "Helping Speed S", 70: "Helping Speed M" }) }), "sub"), null);
  assert.equal(F.itemGain(mon("Raichu", { subskills: subs({ 10: "Helping Bonus", 25: "Berry Finding S" }) }), "sub"), null);
});

test("every improvement exists in the game data", () => {
  const names = new Set(Array.isArray(game.subskills) ? game.subskills.map(s => s.name) : Object.keys(game.subskills));
  for (const pair of Object.entries(F.SEED_UPGRADES)) for (const n of pair) assert.ok(names.has(n), n);
});

test("Skill Level Up S to M raises the main skill once", () => {
  const p = mon("Raichu", { subskills: subs({ 10: "Skill Level Up S" }) });
  assert.ok(Math.abs(F.itemGain(p, "sub").after - F.production(p, { skillLevel: 3 }).total) < 1e-9);
});

test("a mint is only for someone their Nature holds back", () => {
  const slow = "Timid";
  const fast = Object.keys(game.natures).find(n => game.natures[n].buff === "Speed of help" && !["Main skill chance", "Ingredient finding"].includes(game.natures[n].nerf));
  assert.ok(F.itemGain(mon("Raichu", { nature: slow }), "mint").gain > 0);
  assert.equal(F.itemGain(mon("Raichu", { nature: fast }), "mint"), null);
  assert.equal(F.itemGain(mon("Raichu", { nature: slow, minted: true }), "mint"), null);
});

test("the list skips weak Pokémon and starts with the biggest gain", () => {
  const team = Array.from({ length: 30 }, (_, i) => mon("Raichu", { id: "r" + i, level: 60 - i }));
  const r = F.rankItem(team, "main");
  assert.ok(r.length >= 10 && r.length < 15);
  assert.ok(r.every((x, i) => !i || r[i - 1].gain >= x.gain));
  assert.deepEqual(F.rankItem([], "sub"), []);
});
