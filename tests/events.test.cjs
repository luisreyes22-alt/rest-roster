// Good Sleep Days from the full moon, and the event list.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "events.js"), "utf8"));
const E = globalThis.SleepEvents, FILE = require("../events.json");
E.setEvents(FILE);

test("full moons of 2026, as Japan dates them", () => {
  const moons = E.goodSleepDays("2026-01-01", 13).map(g => g.moon);
  assert.deepStrictEqual(moons, ["2026-01-03", "2026-02-02", "2026-03-03", "2026-04-02", "2026-05-02", "2026-05-31", "2026-06-30",
    "2026-07-29", "2026-08-28", "2026-09-27", "2026-10-26", "2026-11-24", "2026-12-24"]);
});

test("December 2026: Dec 23 to 25, x2 on Thursday the 24th", () => {
  const [g] = E.goodSleepDays("2026-12-14", 1);
  assert.deepStrictEqual(g.nights, [
    { date: "2026-12-23", power: 1.5, exp: 2 }, { date: "2026-12-24", power: 2, exp: 3 }, { date: "2026-12-25", power: 1.5, exp: 2 }]);
});

test("the multiplier follows the weekday", () => {
  const power = moon => E.goodSleepDays("2026-01-01", 13).find(g => g.moon === moon).nights[1].power;
  assert.strictEqual(power("2026-10-26"), 4);   // Monday
  assert.strictEqual(power("2026-11-24"), 3);   // Tuesday
  assert.strictEqual(power("2026-07-29"), 2.5); // Wednesday
  assert.strictEqual(power("2026-08-28"), 2);   // Friday
});

test("a Good Sleep Day still shows on its last night", () => {
  assert.strictEqual(E.goodSleepDays("2026-12-25", 1)[0].moon, "2026-12-24");
  assert.strictEqual(E.goodSleepDays("2026-12-26", 1)[0].moon, "2027-01-22");
});

test("events running and coming", () => {
  assert.deepStrictEqual(E.runningOn("2026-12-21").map(e => e.id), ["holiday-2026"]);
  assert.deepStrictEqual(E.runningOn("2026-12-28").map(e => e.id), ["new-year-2027-1"]);
  assert.deepStrictEqual(E.runningOn("2027-01-11"), []);
  assert.deepStrictEqual(E.comingFrom("2026-12-14").map(e => e.id), ["holiday-2026", "new-year-2027-1", "new-year-2027-2", "new-moon-day-21"]);
});

test("the game's day starts at 4 a.m.", () => {
  assert.strictEqual(E.gameDay(new Date(2026, 11, 21, 3, 59).getTime()), "2026-12-20");
  assert.strictEqual(E.gameDay(new Date(2026, 11, 21, 4, 0).getTime()), "2026-12-21");
});

test("calendar file: next Good Sleep Days, all day, with a 6 p.m. reminder and stable ids", () => {
  const E = globalThis.SleepEvents;
  const ics = E.calendarFile("2026-12-14", 13, new Date(Date.UTC(2026, 11, 14)));
  const unfolded = ics.replace(/\r\n /g, "");
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(ics.split("\r\n").every(l => Buffer.byteLength(l) <= 75));
  assert.strictEqual((unfolded.match(/BEGIN:VEVENT/g) || []).length, 13);
  assert.ok(unfolded.includes("UID:good-sleep-day-2026-12-24@drowsycraft"));
  assert.ok(unfolded.includes("DTSTART;VALUE=DATE:20261223\r\nDTEND;VALUE=DATE:20261226"));
  assert.ok(unfolded.includes("TRIGGER:PT18H"));
  assert.ok(unfolded.includes("Thursday night: Drowsy Power x2\\, EXP x3"));
  const link = E.googleCalendarLink(E.goodSleepDays("2026-12-14", 1)[0]);
  assert.ok(link.startsWith("https://calendar.google.com/calendar/render?action=TEMPLATE&text=") && link.includes("&dates=20261223/20261226"));
});

test("an event's bonus counts in its week and on its islands", () => {
  const ids = day => E.weekEvents(day).map(e => e.id);
  assert.deepStrictEqual(ids("2026-12-24"), ["holiday-2026"]);
  assert.deepStrictEqual(ids("2026-12-30"), ["new-year-2027-1"]);
  assert.deepStrictEqual(ids("2026-12-20"), []);
  const [holiday] = E.weekEvents("2026-12-24"), [newYear] = E.weekEvents("2026-12-30");
  assert.ok(E.counts(holiday, "Greengrass Isle") && E.counts(holiday, "Greengrass Isle (Expert Mode)") && !E.counts(holiday, "Cyan Beach"));
  assert.ok(E.counts(newYear, "Cyan Beach"));
});

test("an event says what it does from its own rules", () => {
  const text = Object.fromEntries(E.EVENTS.filter(e => e.bonus).map(e => [e.id, E.bonusText(e.bonus)]));
  assert.strictEqual(text["holiday-2026"], "Ice-type helpers: +1 ingredient each time, main skill x1.25 as often and 3 levels higher");
  assert.strictEqual(text["new-year-2027-1"], "All helpers: main skill x1.25 as often and 1 level higher");
  assert.strictEqual(text["new-year-2027-2"], "Dishes x1.25 strength");
  assert.strictEqual(E.bonusText({ pot: 2, rules: [{ types: ["Ghost", "Dark"], berry: 1.5, carry: 8 }] }), "Ghost and Dark-type helpers: berries x1.5, Carry Limit +8. Pot x2");
});

test("two events in one week join into one bonus, the larger of each kind", () => {
  const j = E.joinBonus([{ bonus: { pot: 1.5, rules: [{ skill: 1.25 }] } }, { bonus: { pot: 2, dish: 1.25 } }]);
  assert.deepStrictEqual(j, { rules: [{ skill: 1.25 }], pot: 2, dish: 1.25, mealEnergy: 0 });
  assert.strictEqual(E.joinBonus([]), null);
});

test("every event names real islands, types and berries", () => {
  const game = require("../gameData.json"), types = new Set(Object.values(game.species).map(s => s.type)), berries = new Set(game.berries.map(b => b.name)), specialties = new Set(Object.values(game.species).map(s => s.specialty));
  for (const { id, start, end, bonus, appear } of E.EVENTS) {
    for (const [i, list] of Object.entries(appear || {})) {
      assert.ok(game.islands[i], `${id}: ${i}`);
      assert.strictEqual(new Set(list).size, list.length, `${id}: ${i}`);
      for (const s of list) assert.ok(game.species[s], `${id}: ${s}`);
    }
    assert.ok(start < end, id);
    for (const i of bonus?.islands || []) assert.ok(game.islands[i], `${id}: ${i}`);
    if (bonus?.favorite) assert.ok(berries.has(bonus.favorite), id);
    for (const r of bonus?.rules || []) { for (const t of r.types || []) assert.ok(types.has(t), `${id}: ${t}`); for (const s of r.species || []) assert.ok(game.species[s], `${id}: ${s}`); for (const s of r.specialties || []) assert.ok(specialties.has(s), `${id}: ${s}`); }
  }
});

test("events.json: the app takes in every event as it's typed", () => {
  assert.deepStrictEqual(E.readEvents(FILE), FILE.events);
});

test("an event typed wrong can't break the app or count a wrong bonus", () => {
  const ok = { id: "a", name: "A", start: "2027-02-01", end: "2027-02-08", bonus: { dish: 1.25 }, notes: ["Hi"] };
  const read = (...events) => E.readEvents({ events });
  assert.deepStrictEqual(read(ok, { ...ok }, null, { ...ok, id: "b", end: "2027-02-30" }, { ...ok, id: "c", end: "2027-01-01" }), [ok]);
  for (const bonus of [{ dish: "1.25" }, { dish: 125 }, { rules: [] }, { rules: [{ types: "Ice", skill: 1.25 }] }, { rules: [{ types: ["Ice"] }] }, { dish: 1.25, newThing: 2 }, { toString: 1 }])
    assert.deepStrictEqual(read({ ...ok, bonus }), [{ id: "a", name: "A", start: ok.start, end: ok.end, notes: ["Hi"] }], JSON.stringify(bonus));
  for (const appear of [[], {}, { "Cyan Beach": [] }, { "Cyan Beach": "Shuckle" }, { "Cyan Beach": [1] }]) assert.strictEqual("appear" in read({ ...ok, appear })[0], false, JSON.stringify(appear));
  assert.strictEqual("link" in read({ ...ok, link: "javascript:alert(1)" })[0], false);
  assert.deepStrictEqual(read({ ...ok, notes: undefined })[0].notes, []);
  const before = JSON.stringify(E.EVENTS);
  for (const bad of [null, [], {}, { events: "x" }, { events: [{ id: "x" }] }]) assert.strictEqual(E.setEvents(bad), false);
  assert.strictEqual(JSON.stringify(E.EVENTS), before);
  assert.strictEqual(E.setEvents(FILE), false); // the same again: nothing to redraw
});

test("where to go: for the event, for the Board and for variety", () => {
  const appear = { A: ["Shuckle"], B: ["Shuckle", "Drampa"], C: ["Shuckle", "Drampa", "Noibat"], G: ["Shuckle", "Drampa", "Noibat", "Tyrunt"] };
  const picks = (event, totals) => Object.fromEntries(E.whereToGo(event, Object.entries(totals).map(([island, total]) => ({ island, total }))).filter(i => i.picks.length).map(i => [i.island, i.picks]));
  // C is too weak, and nobody knows how strong they are on G
  assert.deepStrictEqual(picks({ appear }, { A: 95, B: 91, C: 80, D: 100 }), { B: ["event"], D: ["board"], G: ["variety"] });
  // With an area bonus missing they can't be compared: none is called the best for the Board
  assert.deepStrictEqual(E.whereToGo({ appear }, [{ island: "A", total: 95 }, { island: "D", total: 100 }], false).flatMap(i => i.picks).includes("board"), false);
  // One island can be the best for several things
  assert.deepStrictEqual(picks({ appear: { A: ["Shuckle"] } }, { A: 100, D: 90 }), { A: ["event", "board", "variety"] });
  // Nobody appears near the strongest: the strongest island where someone does
  assert.deepStrictEqual(picks({ appear }, { A: 50, B: 40, D: 100 }), { A: ["event"], D: ["board"], G: ["variety"] });
  // Without the list there's only the Board, and without a Box only the variety
  assert.deepStrictEqual(picks({}, { A: 50, D: 100 }), { D: ["board"] });
  assert.deepStrictEqual(picks({ appear }, {}), { G: ["variety"] });
  assert.deepStrictEqual(E.whereToGo({ appear }, [{ island: "A", total: 95 }, { island: "D", total: 100 }]).map(i => [i.island, i.appear.length]), [["A", 1], ["D", 0], ["G", 4], ["C", 3], ["B", 2]]);
});

test("the event to choose an island for: the next one from the day before", () => {
  const plan = day => E.eventToPlan(day)?.id;
  assert.deepStrictEqual(["2026-12-13", "2026-12-14", "2026-12-26", "2026-12-27", "2026-12-28", "2027-01-02", "2027-01-03", "2027-01-10", "2027-01-11"].map(plan),
    [undefined, "holiday-2026", "holiday-2026", "new-year-2027-1", "new-year-2027-1", "new-year-2027-1", "new-year-2027-2", "new-year-2027-2", undefined]);
  // One that changes nothing about the islands isn't it
  assert.strictEqual(E.eventToPlan("2027-02-01", [{ id: "x", name: "X", start: "2027-02-01", end: "2027-02-08", notes: [] }]), null);
});

test("the Candy Boost that is on or about to start, with its own numbers", () => {
  const boost = (perDay, start, end) => ({ id: start, name: "Made-up Week", start, end, candyBoost: { exp: 2, shards: 4, perDay }, notes: [] });
  const list = [boost(500, "2027-03-08", "2027-03-15"), boost(60, "2027-02-01", "2027-02-08")];
  const at = day => { const b = E.candyBoost(day, list); return b && [b.kind, b.on, b.days, b.perDay]; };
  assert.deepStrictEqual(at("2027-01-24"), null);
  assert.deepStrictEqual(at("2027-01-25"), ["mini", false, 7, 60]);
  assert.deepStrictEqual(at("2027-02-07"), ["mini", true, 1, 60]);
  assert.deepStrictEqual(at("2027-02-08"), null);
  assert.deepStrictEqual(at("2027-03-10"), ["full", true, 5, 500]);
});

test("what an event gives comes in pieces, a number each, and wrong ones are left out", () => {
  const values = bonus => E.bonusParts(bonus).map(p => [p.who, ...p.gives.map(g => `${g.kind} ${g.value}`)]);
  assert.deepStrictEqual(values({ rules: [{ types: ["Ice"], ingredients: 1, skill: 1.25, skillLevels: 3 }] }), [["Ice-type helpers", "ingredients +1", "skill x1.25", "levels +3"]]);
  assert.deepStrictEqual(values({ pot: 2, dish: 1.25, mealEnergy: 5, rules: [{ berry: 1.5, carry: 8 }] }), [["All helpers", "berries x1.5", "carry +8"], ["", "pot x2", "dish x1.25", "energy +5"]]);
  const good = { kind: "shards", value: "x2", text: "Dream Shards" }, read = extras => E.readEvents({ events: [{ id: "a", name: "A", start: "2027-02-01", end: "2027-02-08", notes: [], extras }] })[0];
  assert.deepStrictEqual(read([good, { ...good, kind: "x" }, { ...good, value: 2 }, null]).extras, [good]);
  for (const bad of ["x", [], [{ kind: "shards" }]]) assert.strictEqual("extras" in read(bad), false);
});
