// The photo of each week (photos.js), with made-up Pokémon
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
for (const f of ["sync.js", "photos.js"]) require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"));
const P = globalThis.Photos, S = globalThis.Sync, now = new Date("2026-12-31T15:00:00-04:00");
const roster = [{ id: "a", species: "Pikachu", level: 30, mainSkillLevel: 3, isShiny: true }, { id: "b", species: "Eevee", level: 12 }];
const week = { island: "Cyan Beach", meal: "salad", berries: ["", "", ""], pot: 69, areaBonus: { "Cyan Beach": 20 }, estimates: { "2026-12-27": { strength: 1 }, "2026-12-29": { strength: 2 } } };
const team = { island: "Cyan Beach", meal: "salad", total: 1000.4, berries: 600, skills: 400, team: ["a", "b"] };
const take = more => P.take({ roster, week, team, events: ["new-year"], now, ...more });

test("a photo has the levels, the choices, the team and only that week's estimates", () => {
  const photo = take();
  assert.strictEqual(photo.day, "2026-12-31");
  assert.deepStrictEqual(photo.totals, { count: 2, levels: 42, skills: 4, shinies: 1 });
  assert.deepStrictEqual(Object.keys(photo.setup.estimates), ["2026-12-29"]);
  assert.strictEqual(photo.setup.area, 20);
  assert.deepStrictEqual(photo.team.ids, ["a", "b"]);
  assert.strictEqual(take({ roster: [] }), null);
});
test("a team worked out for another island or dish isn't this week's; one already known stays", () => {
  const first = P.put({}, "2026-12-28", take()), other = take({ week: { ...week, island: "Taupe Hollow" } });
  assert.strictEqual(other.team, null);
  assert.strictEqual(P.put(first, "2026-12-28", other)["2026-12-28"].team.total, 1000);
  assert.ok(!("team" in P.pack(other)), "nothing to send, so another device's stays");
});
test("a new week leaves the last one as it was, and only the oldest lose their rows", () => {
  let all = {};
  for (let i = 0; i < 10; i++) all = P.put(all, S.addDays("2026-12-28", 7 * i), take());
  const weeks = Object.keys(all).sort();
  assert.strictEqual(weeks.length, 10);
  assert.deepStrictEqual(weeks.map(w => !!all[w].box), [false, false, ...Array(P.WHOLE_KEPT).fill(true)]);
  assert.strictEqual(all[weeks[0]].totals.count, 2);
});
test("what goes to the account comes back the same, and the file has names", () => {
  const photo = take();
  assert.deepStrictEqual(P.unpack(P.pack(photo)), photo);
  assert.strictEqual(P.unpack({ text: "{" }), null);
  const [w] = P.toFile({ "2026-12-28": photo });
  assert.deepStrictEqual(w.team.species, ["Pikachu", "Eevee"]);
  assert.deepStrictEqual(w.box[0], { id: "a", species: "Pikachu", level: 30, mainSkillLevel: 3, isShiny: true });
});
