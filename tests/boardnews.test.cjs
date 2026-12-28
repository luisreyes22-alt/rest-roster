// The Board's news: someone passed you, and Monday's result
const test = require("node:test");
const assert = require("node:assert");
process.env.TZ = "Etc/GMT+4";
const { news, deliveries, finishedWeek, check } = require("../scripts/board-news.cjs");
const { waitWith } = require("../scripts/board-reminder.cjs");

const WEEK = "2026-12-14", at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const nums = o => Object.entries(o).map(([name, power]) => ({ name, power }));
const look = (last, o, now, finished = null) => news(last, now < at(21, 4) ? WEEK : "2026-12-21", nums(o), finished, now);
const texts = r => r.messages.map(m => [m.name, m.title, m.body]);

test("the first look only looks", () => {
  const r = look(null, { Ana: 5, Ben: 9 }, at(16, 10));
  assert.deepStrictEqual(r.messages, []);
  assert.deepStrictEqual(r.next.powers, { Ana: 5, Ben: 9 });
  // Not even a Monday's result: they've had it on the Board for hours
  assert.deepStrictEqual(look(null, {}, at(21, 10), { winners: ["Ana"], scores: { Ana: 5 } }).messages, []);
});

test("whoever is passed hears it, with their place and how far", () => {
  const first = look(null, { Ana: 4402290, Ben: 3203372 }, at(16, 10)).next;
  const r = look(first, { Ana: 4402290, Ben: 4500000 }, at(16, 11));
  assert.deepStrictEqual(texts(r), [["Ana", "Ben passed you", "You're 2nd now, 97,710 behind Ben."]]);
  // Nothing new, nothing said
  assert.deepStrictEqual(look(r.next, { Ana: 4402290, Ben: 4600000 }, at(16, 12)).messages, []);
});

test("two at once are one message, and a first number counts too", () => {
  const first = look(null, { Ana: 100, Ben: 90 }, at(16, 10)).next;
  const r = look(first, { Ana: 100, Ben: 150, Cai: 120 }, at(16, 11));
  assert.deepStrictEqual(texts(r), [["Ana", "Ben and Cai passed you", "You're 3rd now, 20 behind Cai."]]);
});

test("not a pass: correcting your own number down, tying, or having no number", () => {
  const first = look(null, { Ana: 100, Ben: 90 }, at(16, 10)).next;
  assert.deepStrictEqual(look(first, { Ana: 80, Ben: 90 }, at(16, 11)).messages, []);
  assert.deepStrictEqual(look(first, { Ana: 100, Ben: 100 }, at(16, 11)).messages, []);
  assert.deepStrictEqual(look(look(null, { Ben: 90 }, at(16, 10)).next, { Ben: 95, Cai: 99 }, at(16, 11)).messages.map(m => m.name), ["Ben"]);
});

test("once a day each, and again the next day", () => {
  let last = look(null, { Ana: 100, Ben: 90 }, at(16, 8)).next, r;
  r = look(last, { Ana: 100, Ben: 110 }, at(16, 9)); assert.strictEqual(r.messages.length, 1);
  r = look(r.next, { Ana: 120, Ben: 110 }, at(16, 10)); assert.deepStrictEqual(r.messages.map(m => m.name), ["Ben"]);
  r = look(r.next, { Ana: 120, Ben: 130 }, at(16, 11)); assert.strictEqual(r.messages.length, 0);
  r = look(r.next, { Ana: 140, Ben: 130 }, at(17, 8)); assert.deepStrictEqual(r.messages.map(m => m.name), ["Ben"]);
});

test("nobody is told at night, and it's said in the morning", () => {
  const last = look(null, { Ana: 100, Ben: 90 }, at(16, 20)).next;
  assert.strictEqual(look(last, { Ana: 100, Ben: 110 }, at(16, 21)), null);
  assert.strictEqual(look(last, { Ana: 100, Ben: 110 }, at(17, 6, 59)), null);
  assert.strictEqual(look(last, { Ana: 100, Ben: 110 }, at(17, 7)).messages.length, 1);
});

test("Monday says who won, once; a late number that changes it is said too", () => {
  const last = look(null, { Ana: 100, Ben: 90 }, at(20, 20)).next, won = { winners: ["Ana"], scores: { Ana: 4000100, Ben: 90 }, island: "Cyan Beach" };
  const r = look(last, {}, at(21, 7), won), pushes = [{ uid: "a", name: "Ana", tokens: ["1", "2"] }, { uid: "b", name: "Ben", tokens: ["3"] }, { uid: "c", name: "Cai", tokens: ["4"] }];
  assert.deepStrictEqual(deliveries(r.messages, pushes).map(m => [m.token, m.title, m.body]), [
    ["1", "You won the week!", "You finished with 4,000,100 on Cyan Beach, 4,000,010 ahead of Ben."],
    ["2", "You won the week!", "You finished with 4,000,100 on Cyan Beach, 4,000,010 ahead of Ben."],
    ["3", "Ana won the week", "They finished with 4,000,100 on Cyan Beach. You were 2nd, 4,000,010 behind."],
    ["4", "Ana won the week", "They finished with 4,000,100 on Cyan Beach."]]);
  assert.deepStrictEqual(look(r.next, {}, at(21, 8), won).messages, []);
  const late = look(r.next, {}, at(21, 9), { winners: ["Ben"], scores: { Ana: 4000100, Ben: 5000000 } });
  assert.match(deliveries(late.messages, pushes)[2].body, /^A late number changed last week\. You finished with 5,000,000, 999,900 ahead of Ana\.$/);
  const tie = look(last, {}, at(21, 7), { winners: ["Ana", "Ben"], scores: { Ana: 5, Ben: 5 } });
  assert.deepStrictEqual(deliveries(tie.messages, pushes).map(m => m.body), ["You and Ben tied with 5.", "You and Ben tied with 5.", "You and Ana tied with 5.", "They tied with 5."]);
  assert.deepStrictEqual(look(last, {}, at(21, 7), null).messages, []);
});

test("last week is the one the Board has: logged by hand and removed count", () => {
  const scores = nums({ Ana: 5, Ben: 9 }), meta = { places: { u: { name: "Ben", island: "Cyan Beach", bonus: 5 } } };
  const w = finishedWeek(undefined, WEEK, meta, scores);
  assert.deepStrictEqual([w.winners, w.island], [["Ben"], "Cyan Beach"]);
  const byHand = { players: ["Ana"], shinyLog: [], weeks: [{ id: "x", week: WEEK, dateLabel: "", winners: ["Ana"], island: "" }] };
  assert.deepStrictEqual(finishedWeek(JSON.stringify(byHand), WEEK, meta, scores).winners, ["Ana"]);
  assert.strictEqual(finishedWeek(JSON.stringify({ ...byHand, weeks: [], removed: ["week_" + WEEK] }), WEEK, meta, scores), null);
  assert.strictEqual(finishedWeek(undefined, WEEK, {}, []), null);
});

test("two runs at once send it once, and a dry run writes nothing", async () => {
  const sent = [], log = console.log;
  const start = { state: JSON.stringify(look(null, { Ana: 100, Ben: 90 }, at(16, 10)).next) };
  const store = { fields: start, at: "1" };
  const db = { get: async () => ({ ...store }), list: async p => p === "push" ? [{ uid: "a", name: "Ana", tokens: ["1"] }] : nums({ Ana: 100, Ben: 110 }),
    put: async (p, fields, at) => { if (at !== store.at) return false; store.fields = fields; store.at += "1"; return true; }, send: async m => sent.push(...m) };
  console.log = () => {};
  try {
    await check(db, at(16, 11), true); assert.deepStrictEqual([sent.length, store.fields], [0, start]);
    await Promise.all([check(db, at(16, 11)), check(db, at(16, 11))]);
    await check(db, at(16, 12));
  } finally { console.log = log; }
  assert.deepStrictEqual(sent.map(m => [m.token, m.title, m.ttl > 0]), [["1", "Ben passed you", true]]);
});

test("looking for news never holds the 9 p.m. reminder", async () => {
  let looks = 0; const log = console.log, from = Date.now();
  console.log = () => {};
  try { await waitWith(100, async () => { looks++; throw new Error("no internet"); }, 30); } finally { console.log = log; }
  assert.ok(looks >= 2 && Date.now() - from >= 98 && Date.now() - from < 400);
});
