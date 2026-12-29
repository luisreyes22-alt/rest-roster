// Match Point (matchpoint.js), with made-up players
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
for (const f of ["sync.js", "matchpoint.js"]) require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"));
const M = globalThis.MatchPoint, S = globalThis.Sync, week = "2026-12-28", players = ["Ana", "Ben", "Cai"];
const score = (name, ...totals) => ({ name, power: totals[totals.length - 1], at: 0, days: Object.fromEntries(totals.map((n, i) => [S.addDays(week, i), n])) });
const past = (...rows) => rows.map((r, i) => ({ week: S.addDays(week, -7 * (rows.length - i)), winners: [players[r.indexOf(Math.max(...r))]], scores: Object.fromEntries(players.map((n, k) => [n, r[k]])) }));
const base = { me: "Ana", week, players, weeks: [], team: 0, step: null };

test("well ahead is a favorite, well behind is uphill, level is even", () => {
  const read = (a, b) => M.read({ ...base, scores: [score("Ana", a, 2 * a, 3 * a), score("Ben", b, 2 * b, 3 * b)] }).word;
  assert.strictEqual(read(200, 100), "favorite");
  assert.strictEqual(read(100, 200), "uphill");
  assert.strictEqual(read(100, 100), "even");
});
test("the same numbers always give the same answer", () => {
  const ask = { ...base, scores: [score("Ana", 90, 200), score("Ben", 100, 210)], team: 130, step: { gain: 5 } };
  assert.deepStrictEqual(M.read(ask), M.read(ask));
});
test("not spending is always one of the moves, and it comes first unless spending changes the week", () => {
  const read = (a, b, gain) => M.read({ ...base, scores: [score("Ana", a, 2 * a, 3 * a), score("Ben", b, 2 * b, 3 * b)], step: { gain } });
  for (const r of [read(200, 100, 50), read(100, 104, 60), read(100, 300, 5)]) {
    assert.ok(r.moves.some(m => m.key === "stay") && r.moves.length <= 3 && r.moves.filter(m => m.best).length === 1 && r.moves[0].best);
  }
  assert.strictEqual(read(200, 100, 50).moves[0].key, "stay");
  const close = read(100, 104, 60);
  assert.strictEqual(close.moves[0].key, "raise");
  assert.strictEqual(close.moves[0].help, "lot");
  assert.strictEqual(read(100, 300, 5).moves[0].key, "stay"); // far behind, a little more doesn't change it
});
test("a stronger team that costs nothing goes before one that costs candies and adds about the same", () => {
  const r = M.read({ ...base, scores: [score("Ana", 100, 200, 300), score("Ben", 115, 230, 345)], team: 180, step: { gain: 2 } });
  assert.deepStrictEqual(r.moves.map(m => m.key).sort(), ["raise", "stay", "team"]);
  assert.strictEqual(r.moves[0].key, "team");
});
test("on Monday the finished weeks speak; without them it waits for Tuesday", () => {
  const scores = [score("Ana", 10), score("Ben", 60)];
  assert.deepStrictEqual(M.read({ ...base, scores, team: 100 }), { wait: "tuesday" });
  assert.strictEqual(M.read({ ...base, scores, weeks: past([1400, 700, 700], [1400, 700, 700]) }).word, "favorite");
  assert.deepStrictEqual(M.read({ ...base, scores: [score("Ana", 10, 20)] }), { wait: "rivals" });
});
test("ranges hold what's already added, and close up as the week goes by", () => {
  const wide = n => { const at = (name, a) => score(name, ...Array.from({ length: n }, (_, i) => a * (i + 1))); return M.read({ ...base, scores: [at("Ana", 100), at("Ben", 90)] }); };
  const size = r => r.players[0].high - r.players[0].low;
  assert.ok(size(wide(2)) > size(wide(4)) && size(wide(4)) > size(wide(6)));
  for (const p of wide(6).players) assert.ok(p.low >= (p.name === "Ana" ? 600 : 540) && p.high >= p.low);
  const done = wide(7);
  assert.strictEqual(done.word, "favorite");
  assert.strictEqual(size(done), 0);
  assert.deepStrictEqual(done.moves.map(m => m.key), ["stay"]);
});
test("the record keeps the first answer of each week and says how it ended", () => {
  const answer = M.read({ ...base, scores: [score("Ana", 100, 200), score("Ben", 90, 180)] });
  const one = M.note([], week, answer);
  assert.strictEqual(M.note(one, week, answer), one);
  assert.strictEqual(M.note([], week, { wait: "tuesday" }).length, 0);
  assert.strictEqual(M.results(one, [], "Ana")[0].won, null);
  const [r] = M.results(one, [{ week, winners: ["Ana"], scores: { Ana: 700, Ben: 600 } }], "Ana");
  assert.ok(r.won && r.inRange && r.total === 700);
});
