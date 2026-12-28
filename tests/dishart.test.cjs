// Every dish and ingredient in the game data must have a drawing.
const { test } = require("node:test");
const assert = require("node:assert/strict");
require("node:vm").runInThisContext(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "dishart.js"), "utf-8"));
const Art = globalThis.DishArt;
const game = require("../gameData.json");

test("every ingredient has its own drawing", () => {
  for (const i of game.ingredients) assert.ok(Art.INGREDIENTS[i.name], i.name);
});

test("every dish gets a clean drawing, and any new one still would", () => {
  const all = [...game.recipes, { name: "Something New", type: "dessert", ingredients: [{ ingredient: "New Thing", amount: 3 }] }, { name: "Mixed Curry", type: "curry", ingredients: [] }];
  for (const r of all) {
    const svg = Art.dish(r);
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"), r.name);
    assert.ok(!/NaN|undefined|null/.test(svg), r.name);
  }
});

test("dishes look like what their name says", () => {
  const shape = name => Art.shapeOf(game.recipes.find(r => r.name.includes(name)));
  assert.equal(shape("Curry Udon"), "noodles");
  assert.equal(shape("Apple Juice"), "glass");
  assert.equal(shape("Macarons"), "macarons");
  assert.equal(shape("Teatime"), "scones");
  assert.equal(shape("Caesar Salad"), "salad");
});

test("every island has its own scene, Expert Mode has a mark, and a new one still gets one", () => {
  for (const name of Object.keys(game.islands)) assert.ok(Art.ISLANDS[name.replace(/ \(Expert Mode\)$/, "")], name);
  const all = [...Object.keys(game.islands), "Somewhere New"].map(Art.island);
  assert.equal(new Set(all).size, all.length);
  for (const svg of [...all, Art.trophy()]) assert.ok(svg.startsWith("<svg") && !/NaN|undefined|null/.test(svg));
});
