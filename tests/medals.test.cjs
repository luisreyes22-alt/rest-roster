// The medals (medals.js), with made-up players and Pokémon
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
for (const f of ["sync.js", "medals.js"]) require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"));
const M = globalThis.Medals, GAME = require("../gameData.json"), types = [...new Set(Object.values(GAME.species).map(s => s.type))];
const mon = more => ({ species: "Charizard", level: 50, rp: 2000, mainSkill: "Ingredient Magnet S", mainSkillLevel: 1, subskills: {}, ...more });
const subs = (...names) => Object.fromEntries(names.map((name, i) => [[10, 25, 50, 75, 100][i], { name }]));
const board = { players: ["Ana", "Ben", "Cai"], shinyBaseCounts: { Cai: 3 },
  shinyLog: [["Ana", "Charizard"], ["Ana", "Vulpix"], ["Ben", "Charizard"], ["Ben", "Pidgey"], ["Ben", "???"]].map(([player, species], i) => ({ id: "s" + i, player, species })),
  weeks: [["Ana"], ["Ana"], ["Ben"], ["Ana", "Ben"]].map((winners, i) => ({ id: "w" + i, winners, scores: { Ana: 100 + i, Ben: 90 + i } })) };
const read = (boxes, more) => M.read({ board: { ...board, ...more }, boxes, types, typeOf: s => GAME.species[s]?.type });
const row = (r, key) => r.rows.find(x => x.key === key);

test("a Box's totals: RP and level from their line up, gold sub skills and the main skill's top level", () => {
  const top = GAME.mainSkills["Ingredient Magnet S"].maxLevel;
  const t = M.totals([mon({ subskills: subs("Helping Bonus", "Berry Finding S", "Sleep EXP Bonus"), isShiny: true }), mon({ level: 49, rp: 1999, subskills: subs("Helping Speed M"), mainSkillLevel: top }), mon({ species: "Pikachu", rp: "3100", subskills: { 10: null, 25: { name: "Dream Shard Bonus", locked: true } } })], GAME);
  assert.deepStrictEqual(t, { all: 3, species: 2, rp: 2, topRp: 3100, level: 2, gold: 2, gold3: 1, shinyGold: 1, skill: 1, types: { Fire: 2, Electric: 1 } });
  assert.deepStrictEqual(M.readTotals(JSON.stringify(t)), t);
});
test("only totals leave: no names, ids or species", () => {
  const text = JSON.stringify(M.totals([mon({ id: "secret-id", name: "Nickname" })], GAME));
  assert.doesNotMatch(text, /secret-id|Nickname|Charizard/);
});
test("totals that can't be read count as not shared", () => {
  for (const bad of [undefined, "", "{", "null", "[]", '{"all":"9"}', '{"all":0}']) assert.strictEqual(M.readTotals(bad), null);
  assert.deepStrictEqual(M.readTotals('{"all":5,"rp":-1,"types":{"Fire":2,"Ice":"x"}}'), { all: 5, types: { Fire: 2 } });
});
test("shiny medals come from the Shiny Log, with the ones from before it, and ties share them", () => {
  const r = read({});
  assert.deepStrictEqual([row(r, "shiny").values, row(r, "shiny").winners], [[2, 3, 3], ["Ben", "Cai"]]);
  assert.deepStrictEqual(row(r, "shiny-type-Fire").winners, ["Ana"]);
  assert.deepStrictEqual(row(r, "shiny-type-Ice").winners, []);
});
test("Box medals need two players who shared theirs", () => {
  const box = n => M.totals(Array.from({ length: n }, () => mon()), GAME);
  assert.deepStrictEqual(row(read({ Ana: box(4) }), "all").winners, []);
  const r = read({ Ana: box(4), Ben: box(6) });
  assert.deepStrictEqual([row(r, "all").values, row(r, "all").winners, r.missing], [[4, 6, null], ["Ben"], ["Cai"]]);
  assert.deepStrictEqual(row(r, "box-type-Fire").winners, ["Ben"]);
  assert.ok(r.players[1].medals.includes("box-type-Fire"));
});
test("Board medals: weeks won, the longest streak and the highest number", () => {
  const r = read({});
  assert.deepStrictEqual(["wins", "streak", "power"].map(k => row(r, k).values), [[3, 2, 0], [2, 2, 0], [103, 93, 0]]);
});
test("milestones: the step reached, what's next, and none of a Box that isn't shared", () => {
  const of = (n, key) => read({}, { shinyBaseCounts: { Cai: n } }).players[2].milestones.find(m => m.key === key);
  assert.deepStrictEqual([9, 10, 60, 100].map(n => { const m = of(n, "shiny"); return [m.tier, m.next]; }), [[0, 10], [1, 25], [3, 100], [4, null]]);
  assert.strictEqual(of(1, "all"), undefined);
  for (const steps of Object.values(M.STEPS)) assert.strictEqual(steps.length, M.TIERS.length);
});
