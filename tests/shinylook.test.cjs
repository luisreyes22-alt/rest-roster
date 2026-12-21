const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs"), path = require("node:path");
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "shinylook.js"), "utf-8"));
const L = globalThis.ShinyLook;

// Colors measured on real game pages (seen) and on PokéAPI's pictures (normal, shiny)
const espeonShiny = {
  seen: [0.003, 0.002, 0.002, 0.726, 0.133, 0.03, 0.105, 0, 0, 0, 0, 0, 0.184],
  normal: [0, 0, 0, 0, 0, 0, 0.858, 0.033, 0.06, 0.007, 0.006, 0.036, 0.107],
  shiny: [0, 0, 0, 0.881, 0.007, 0.003, 0.085, 0.013, 0.007, 0.001, 0, 0.003, 0.992],
};
const ampharos = {
  seen: [0.029, 0.951, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.02, 0.216],
  normal: [0.001, 0.951, 0, 0, 0, 0, 0.009, 0.006, 0, 0, 0, 0.032, 0.678],
  shiny: [0.007, 0, 0, 0, 0, 0, 0, 0.803, 0.032, 0, 0.002, 0.156, 0.025],
};
// The game's green is a step away from PokéAPI's: only nearby hues helping each other find it
const sceptileShiny = {
  seen: [0.029, 0.01, 0, 0, 0, 0.686, 0.269, 0, 0, 0, 0, 0.004, 0.436],
  normal: [0.003, 0.026, 0.004, 0.924, 0, 0, 0, 0, 0, 0, 0, 0.043, 0.999],
  shiny: [0.024, 0.045, 0, 0, 0, 0.071, 0.859, 0, 0, 0, 0, 0.001, 0.986],
};
// Grey: almost no colored pixels, so its colors say nothing
const aggron = {
  seen: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  normal: [0.607, 0, 0, 0, 0, 0, 0.238, 0, 0, 0, 0, 0.156, 0.011],
  shiny: [0.234, 0, 0, 0, 0, 0.604, 0.001, 0, 0, 0, 0, 0.161, 0.011],
};
const of = x => L.verdict(x.seen, x.normal, x.shiny);

test("a shiny's colors match its shiny picture", () => {
  assert.strictEqual(of(espeonShiny), true);
  assert.strictEqual(of(sceptileShiny), true);
});

test("a normal one's colors match its normal picture", () => {
  assert.strictEqual(of(ampharos), false);
});

test("it can't tell without color, nor when the shiny looks the same", () => {
  assert.strictEqual(of(aggron), null);
  assert.strictEqual(L.verdict(ampharos.seen, ampharos.normal, ampharos.normal), null);
  assert.strictEqual(L.verdict(null, ampharos.normal, ampharos.shiny), null);
});

test("hues counts colored pixels by hue and skips pale or see-through ones", () => {
  // 2x2: pure green, pure red, white (not colored), see-through red (not counted at all)
  const px = [0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 0];
  const h = L.hues(px, 2, 2, 0, 0, -1);
  assert.strictEqual(h[4], 0.5); // 120 degrees
  assert.strictEqual(h[0], 0.5); // 0 degrees
  assert.strictEqual(h[12], 2 / 3); // 2 of the 3 visible pixels are colored
});

test("average joins several readings and ignores missing ones", () => {
  assert.deepStrictEqual(L.average([[0.2, 0.4], null, [0.4, 0.6]]).map(x => +x.toFixed(3)), [0.3, 0.5]);
  assert.strictEqual(L.average([null]), null);
});
