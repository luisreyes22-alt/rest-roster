const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const game = require("../gameData.json");

// package.json says "module", so load it the way the browser does
const box = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "safedata.js"), "utf-8"), { self: box });
const S = box.SafeData;
const plain = v => JSON.parse(JSON.stringify(v)); // values made in another context

const mon = extra => ({
  id: "a1", name: "Invented", species: "Pikachu", specialty: "Berries", berry: "Grepa", mainSkill: "Charge Strength S (Range)", mainSkillLevel: 2,
  level: 30, rp: 900, frequency: "45 mins 0 secs", carryLimit: 17, nature: "Adamant", subskills: { 10: { name: "Helping Speed S" } }, ingredients: { 30: "Fancy Apple" }, ...extra,
});
mon.skill = game.species.Pikachu.mainSkill;
const good = extra => mon({ mainSkill: mon.skill, ...extra });
const check = (...list) => plain(S.checkEntries(list, game));

test("a healthy roster is read exactly as saved", () => {
  const text = JSON.stringify([good(), good({ id: "a2" })]);
  const r = S.readRoster(text);
  assert.strictEqual(r.damaged, false);
  assert.strictEqual(JSON.stringify(r.list), text);
});

test("nothing saved yet is empty, not damaged", () => {
  assert.deepStrictEqual(plain(S.readRoster(null)), { list: [], damaged: false });
  assert.deepStrictEqual(plain(S.readRoster("[]")), { list: [], damaged: false });
});

test("a cut-off or wrong kind of save is reported as damaged", () => {
  const text = JSON.stringify([good(), good({ id: "a2" })]);
  for (const bad of [text.slice(0, 200), "", "{}", "null", '"hello"']) assert.strictEqual(S.readRoster(bad).damaged, true, bad);
});

test("one unreadable entry doesn't take the others with it", () => {
  const r = S.readRoster(JSON.stringify([good(), null, { name: "no species" }, good({ id: "a2" })]));
  assert.strictEqual(r.list.length, 2);
  assert.strictEqual(r.damaged, true);
});

test("a missing or broken name becomes the species, so searching can't crash", () => {
  const { name, ...nameless } = good();
  const r = S.readRoster(JSON.stringify([nameless, good({ id: "b", name: { a: 1 } }), good({ id: "c", name: 25 })]));
  assert.deepStrictEqual(plain(r.list.map(p => p.name)), ["Pikachu", "Pikachu", "25"]);
  assert.strictEqual(r.damaged, false);
});

test("repeated and missing ids become unique", () => {
  const { id, ...noId } = good();
  const ids = S.readRoster(JSON.stringify([good(), good(), noId, noId])).list.map(p => p.id);
  assert.strictEqual(new Set(ids).size, 4);
  assert.strictEqual(ids[0], "a1");
});

test("broken subskills and ingredients are dropped, good ones stay", () => {
  const [p] = S.readRoster(JSON.stringify([good({ subskills: { 10: { name: "Helping Speed S" }, 25: "x", 50: null }, ingredients: { 30: { x: 1 }, 60: "Honey" } })])).list;
  assert.deepStrictEqual(plain(p.subskills), { 10: { name: "Helping Speed S" }, 50: null });
  assert.deepStrictEqual(plain(p.ingredients), { 60: "Honey" });
});

test("importing your own export changes nothing", () => {
  const list = [good(), good({ id: "a2", _update: ["level"] })];
  const r = S.checkEntries(list, game);
  assert.deepStrictEqual(plain(r.reasons), {});
  r.valid.forEach((p, i) => assert.strictEqual(p, list[i]));
});

test("imports with impossible values are refused, with the reason", () => {
  const cases = { "impossible level": { level: 9999 }, "unknown nature": { nature: "Nonsense" }, "unknown species": { species: "Missingno" }, "unknown main skill": { mainSkill: "toString" },
    "bad RP": { rp: "lots" }, "unknown subskill": { subskills: { 10: { name: "Nope" } } }, "unknown ingredient": { ingredients: { 30: "Nope" } } };
  for (const [reason, extra] of Object.entries(cases)) assert.deepStrictEqual(check(good(extra)), { valid: [], reasons: { [reason]: 1 } });
  assert.strictEqual(check(good({ level: 0 })).valid.length, 0);
  assert.strictEqual(check(good({ species: "constructor" })).valid.length, 0);
  assert.strictEqual(check(null, "x", 3).reasons["not a Pokémon"], 3);
});

test("imports with gaps are completed, and repeats are refused", () => {
  const { specialty, berry, name, id, ...p } = good();
  const r = check(p, p, good(), good());
  assert.strictEqual(r.valid.length, 3);
  assert.deepStrictEqual(r.reasons, { "repeated in the file": 1 });
  assert.strictEqual(new Set(r.valid.map(x => x.id)).size, 3);
  assert.strictEqual(r.valid[0].berry, game.species.Pikachu.berry);
  assert.strictEqual(r.valid[0].name, "Pikachu");
});

test("boards keep good weeks and refuse other files", () => {
  const empty = { players: ["A", "B"], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  const week = { id: "w1", dateLabel: "Jul 1", winners: ["A"], winnerRP: 1000 };
  assert.deepStrictEqual(plain(S.cleanBoard({ players: ["A", "B"], weeks: [week], shinyLog: [], shinyBaseCounts: { A: 2 } }, empty)),
    { players: ["A", "B"], weeks: [week], shinyLog: [], shinyBaseCounts: { A: 2 } });
  assert.strictEqual(S.cleanBoard([], empty), null);
  assert.strictEqual(S.cleanBoard({ weeks: [], players: [{}] }, empty), null);
  const fixed = S.cleanBoard({ weeks: [{ dateLabel: { a: 1 } }, null] }, empty);
  assert.deepStrictEqual(plain(fixed.weeks), [{ id: "week_fixed_0", winners: [] }]);
});

test("the backup reminder only shows when there's something new to lose", () => {
  const day = 864e5, now = 100 * day;
  const ask = o => S.needsBackup({ count: 50, ...o }, now);
  assert.strictEqual(ask({}), true);
  assert.strictEqual(ask({ count: 9 }), false);
  assert.strictEqual(ask({ snoozedUntil: now + 1 }), false);
  assert.strictEqual(ask({ savedAt: now - 20 * day, changedAt: now - day }), true);
  assert.strictEqual(ask({ savedAt: now - 20 * day, changedAt: now - 30 * day }), false);
  assert.strictEqual(ask({ savedAt: now - 2 * day, changedAt: now - day }), false);
});

test("the restore point is renewed once a day", () => {
  assert.strictEqual(S.needsRestorePoint(null, 5e9), true);
  assert.strictEqual(S.needsRestorePoint({ at: 5e9 - 1000 }, 5e9), false);
  assert.strictEqual(S.needsRestorePoint({ at: 5e9 - 25 * 36e5 }, 5e9), true);
});

test("a Board with no players yet is fine; one whose players are all broken isn't", () => {
  const empty = { players: [], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  assert.deepStrictEqual(S.cleanBoard({ weeks: [] }, empty).players, []);
  assert.strictEqual(S.cleanBoard({ weeks: [], players: [7] }, empty), null);
});
