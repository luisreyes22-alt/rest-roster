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

test("each player on the Board has four faces of their own, and who has none gets nothing", () => {
  const all = Object.keys(Art.PLAYERS).flatMap(n => Art.MOODS.map(m => Art.playerFace(n, m)));
  assert.equal(new Set(all).size, Object.keys(Art.PLAYERS).length * 4);
  for (const at of all) assert.match(at, /^[\d.]+% [\d.]+%$/);
  for (const name of ["Ana", "constructor", ""]) assert.equal(Art.playerFace(name, "mid"), "");
});

test("first is happy, last cries, and nobody cries in second or without a number", () => {
  const moods = places => places.map(p => Art.moodOf(p, places));
  assert.deepEqual(moods([1, 2, 3]), ["first", "mid", "last"]);
  assert.deepEqual(moods([1, 2, 0]), ["first", "mid", "mid"]); // someone hasn't posted
  assert.deepEqual(moods([1, 1, 3]), ["first", "first", "last"]);
  assert.deepEqual(moods([1, 2, 2]), ["first", "mid", "mid"]);
  assert.deepEqual(moods([1, 2, 3, 4]), ["first", "mid", "mid", "last"]);
  assert.deepEqual(moods([0, 0, 0]), ["mid", "mid", "mid"]);
});

test("every dish of the game has its own look, made of pieces that exist", () => {
  const drawings = new Set();
  for (const r of game.recipes) {
    const look = Art.lookOf(r);
    for (const piece of look.pieces) assert.ok(Art.PIECES[piece], `${r.name}: ${piece}`);
    drawings.add(Art.dish(r));
  }
  assert.equal(drawings.size, game.recipes.length);
});

test("a new dish is drawn from its main ingredients", () => {
  const look = Art.lookOf({ name: "Something New", type: "curry", ingredients: [{ ingredient: "Fancy Egg", amount: 3 }, { ingredient: "Snoozy Tomato", amount: 9 }] });
  assert.deepEqual([...look.pieces], ["tomato", "egg"]);
});

test("every dish has the address of its picture in the game, and no two share it", () => {
  const urls = game.recipes.map(r => Art.pictureUrl(r.name));
  for (const url of urls) assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/nerolis-lab\/nerolis-lab\/[0-9a-f]{40}\/frontend\/public\/images\/recipe\/[a-z]+\.png$/);
  assert.equal(new Set(urls).size, urls.length);
  assert.deepEqual(Object.values(Art.MIXED).map(n => Art.pictureUrl(n).split("/").pop()), ["mixedcurry.png", "mixedsalad.png", "mixedjuice.png"]);
  assert.match(Art.pictureUrl("Clodsire Éclair"), /clodsireeclair\.png$/);
});
