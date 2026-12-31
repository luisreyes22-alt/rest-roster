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
  const { hues, art } = L.average([{ hues: [0.2, 0.4], art: [10, 20] }, null, { hues: [0.4, 0.6], art: [20, 40] }]);
  assert.deepStrictEqual([hues.map(x => +x.toFixed(3)), art], [[0.3, 0.5], [15, 30]]);
  assert.strictEqual(L.average([null]), null);
});

// A made-up Pokémon: a white body with a cap, the only part that changes in the shiny
const paint = cap => {
  const p = new Uint8ClampedArray(L.AW * L.AH * 4);
  for (let y = 15; y < 50; y++) for (let x = 20; x < 50; x++) p.set([...(y < 28 ? cap : y < 32 ? [40, 60, 90] : [250, 250, 252]), 255], (y * L.AW + x) * 4);
  return p;
};
// The same on the game's page: moved a little, and tinted like a phone's night filter does
const onPage = (art, dx = 0, dy = 0, tint = [1, 1, 1]) => {
  const o = [];
  for (let y = 0; y < L.AH; y++) for (let x = 0; x < L.AW; x++) {
    const X = x - dx, Y = y - dy, i = (Y * L.AW + X) * 4, on = X >= 0 && Y >= 0 && X < L.AW && Y < L.AH && art[i + 3];
    o.push(...[254, 253, 238].map((v, q) => (on ? art[i + q] : v) * tint[q]));
  }
  return o;
};

test("a shiny that barely changes is told by the parts that do", () => {
  const normal = paint([110, 240, 250]), shiny = paint([175, 255, 240]);
  for (const [dx, dy, tint] of [[0, 0], [2, -1], [-2, 2, [1, 0.93, 0.8]]]) {
    assert.strictEqual(L.compare(onPage(shiny, dx, dy, tint), normal, shiny).shiny, true);
    assert.strictEqual(L.compare(onPage(normal, dx, dy, tint), normal, shiny).shiny, false);
  }
});

test("it says nothing when both pictures are alike, or when it's another Pokémon", () => {
  const normal = paint([110, 240, 250]);
  assert.strictEqual(L.compare(onPage(normal), normal, paint([111, 240, 250])).shiny, null);
  assert.strictEqual(L.compare(onPage(paint([110, 240, 250]).map((v, i) => i % 4 === 3 ? v : 255 - v)), normal, paint([175, 255, 240])).shiny, undefined);
});

test("a species' picture is found by its name", () => {
  const names = { "Quaxly": "quaxly", "Ninetales (Alolan Form)": "ninetales_alolan", "Eevee (Halloween)": "eevee_halloween", "Toxtricity (Low Key Form)": "toxtricity_low_key",
    "Pumpkaboo (Jumbo Variety)": "pumpkaboo_jumbo", "Farfetch'd": "farfetchd", "Mr. Mime": "mr_mime", "Mime Jr.": "mime_jr" };
  assert.deepStrictEqual(Object.keys(names).map(L.artName), Object.values(names));
});
