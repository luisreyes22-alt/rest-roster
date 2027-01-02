// Box sync: what goes up, what comes down, and the first sign-in on a device.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "sync.js"), "utf8"));
const S = globalThis.Sync;

const a = { id: "a", species: "Pikachu", level: 10, subskills: { 10: { name: "Helping Bonus" } } };
const b = { id: "b", species: "Eevee", level: 20 };
const c = { id: "c", species: "Ralts", level: 5 };

test("field order doesn't matter, values do", () => {
  assert.strictEqual(S.canon({ x: 1, y: [2, { b: 1, a: 2 }] }), S.canon({ y: [2, { a: 2, b: 1 }], x: 1 }));
  assert.notStrictEqual(S.canon(a), S.canon({ ...a, level: 11 }));
});

test("only what changed goes up", () => {
  const first = S.diffRoster(new Map(), [a, b]);
  assert.deepStrictEqual(first.set.map(s => s.id), ["a", "b"]);
  assert.deepStrictEqual(first.remove, []);
  const again = S.diffRoster(first.next, [{ ...b }, { ...a }]);
  assert.deepStrictEqual([again.set.length, again.remove.length], [0, 0]);
  const edited = S.diffRoster(first.next, [{ ...a, level: 30 }, c]);
  assert.deepStrictEqual(edited.set.map(s => s.id), ["a", "c"]);
  assert.deepStrictEqual(edited.remove, ["b"]);
});

test("another device's changes come in, in place", () => {
  const out = S.applyRemote([a, b], [
    { type: "modified", id: "a", text: S.canon({ ...a, level: 40 }) },
    { type: "added", id: "c", text: S.canon(c) },
    { type: "removed", id: "b" },
    { type: "added", id: "x", text: "{broken" },
  ]);
  assert.deepStrictEqual(out.map(p => [p.id, p.level]), [["a", 40], ["c", 5]]);
});

test("first sign-in: upload, download or ask", () => {
  assert.strictEqual(S.firstStep(0, 5), "upload");
  assert.strictEqual(S.firstStep(5, 0), "download");
  assert.strictEqual(S.firstStep(0, 0), "download");
  assert.strictEqual(S.firstStep(5, 5), "ask");
});

test("joining keeps everyone; the account wins a tie", () => {
  const cloudA = { ...a, level: 50 };
  const joined = S.mergeRosters([cloudA, b], [a, c], "join");
  assert.deepStrictEqual(joined.map(p => [p.id, p.level]), [["a", 50], ["b", 20], ["c", 5]]);
  assert.deepStrictEqual(S.mergeRosters([cloudA], [a, c], "cloud").map(p => p.id), ["a"]);
  assert.deepStrictEqual(S.mergeRosters([cloudA], [a, c], "local").map(p => p.level), [10, 5]);
});

test("opening again after time apart: each side's changes win where only it changed", () => {
  const base = S.baseOf([a, b, c]);
  const local = [{ ...a, level: 11 }, b, { id: "d", species: "Snom", level: 1 }];        // a edited, c removed, d new here
  const remote = [a, { ...b, level: 99 }, c, { id: "e", species: "Mew", level: 1 }]      // b edited, e new there
    .map(p => ({ id: p.id, text: S.canon(p) }));
  const r = S.reconcile(base, local, remote);
  assert.deepStrictEqual(r.roster.map(p => [p.id, p.level]), [["a", 11], ["b", 99], ["d", 1], ["e", 1]]);
  assert.deepStrictEqual(r.set.map(s => s.id).sort(), ["a", "d"]);
  assert.deepStrictEqual(r.remove, ["c"]);
});

test("edited in both places: the account's wins; removed elsewhere stays removed", () => {
  const base = S.baseOf([a, b]);
  const r = S.reconcile(base, [{ ...a, level: 12 }, b], [{ id: "a", text: S.canon({ ...a, level: 13 }) }]);
  assert.deepStrictEqual(r.roster.map(p => [p.id, p.level]), [["a", 13]]);
  assert.deepStrictEqual([r.set.length, r.remove.length], [0, 0]);
});

test("Board weeks: from Monday to the next one at 4 a.m.", () => {
  const at = (d, h) => new Date(Date.UTC(2026, 11, d, h + 4)); // December 2026 in the group's time (UTC-4)
  const late = new Date(Date.UTC(2026, 11, 28, 7, 59, 59));
  assert.strictEqual(S.postingWeek(at(21, 0)), "2026-12-14");  // Monday at midnight: still last week
  assert.strictEqual(S.postingWeek(at(21, 4)), "2026-12-21");  // Monday 4 a.m.: the new week
  assert.strictEqual(S.postingWeek(at(21, 9)), "2026-12-21");  // Monday morning
  assert.strictEqual(S.postingWeek(at(20, 23)), "2026-12-14"); // the Sunday before: still last week
  assert.strictEqual(S.postingWeek(late), "2026-12-21");       // Monday 3:59 a.m.: last moment to post
  assert.strictEqual(S.postingWeek(at(28, 4)), "2026-12-28");  // Monday 4 a.m.: closed
  assert.strictEqual(+S.revealAt("2026-12-21"), +at(28, 4));
  assert.strictEqual(S.boardDay(late), "2026-12-27");          // and it counts as Sunday's number
  assert.strictEqual(S.groupDay(late), "2026-12-28");          // while the calendar says Monday
  assert.strictEqual(S.weekLabel("2026-12-21"), "Dec 21 – 27");
  assert.strictEqual(S.weekLabel("2026-12-28"), "Dec 28 – Jan 3");
});

test("Board: the most Drowsy Power wins, ties share, late numbers rewrite the week", () => {
  const board = { players: ["Ana", "Ben", "Cai"], weeks: [{ id: "old", winners: ["Ben"] }], shinyLog: [], shinyBaseCounts: {} };
  const meta = { island: "Amber Canyon", dishType: "Salads" };
  const one = S.closeWeek(board, "2026-12-21", meta, [{ name: "Ana", power: 900 }, { name: "Ben", power: 800 }]);
  assert.deepStrictEqual(one.weeks[1].winners, ["Ana"]);
  assert.strictEqual(one.weeks[1].island, "Amber Canyon");
  assert.strictEqual(S.closeWeek(one, "2026-12-21", meta, [{ name: "Ana", power: 900 }, { name: "Ben", power: 800 }]), one);
  const late = S.closeWeek(one, "2026-12-21", {}, [{ name: "Ana", power: 900 }, { name: "Ben", power: 800 }, { name: "Cai", power: 900 }]);
  assert.strictEqual(late.weeks.length, 2);
  assert.deepStrictEqual(late.weeks[1].winners, ["Ana", "Cai"]);
  assert.strictEqual(late.weeks[1].island, "Amber Canyon");
  assert.strictEqual(S.closeWeek(board, "2026-12-21", meta, []), board);
});

test("Board: joining keeps both Boards' weeks and shinies, the shared one winning", () => {
  const cloud = { players: ["Ana", "Ben"], weeks: [{ id: "w1", winners: ["Ana"] }], shinyLog: [{ id: "s1" }], shinyBaseCounts: { Ana: 3 } };
  const local = { players: ["Ben", "Cai"], weeks: [{ id: "w1", winners: ["Ben"] }, { id: "w2", winners: ["Ben"] }], shinyLog: [], shinyBaseCounts: { Ana: 1, Ben: 2 } };
  const m = S.mergeBoards(cloud, local);
  assert.deepStrictEqual(m.players, ["Ana", "Ben", "Cai"]);
  assert.deepStrictEqual(m.weeks.map(w => w.winners[0]), ["Ana", "Ben"]);
  assert.deepStrictEqual(m.shinyBaseCounts, { Ana: 3, Ben: 2 });
});

test("a season's recap: the champion and everyone's bests", () => {
  const mondays = ["2026-01-05", "2026-01-12", "2026-01-19", "2026-01-26", "2026-02-02", "2026-02-09"];
  const winners = [["Bo"], ["Ana"], ["Ana"], ["Ana", "Bo"], ["Bo"], ["Ana"]], islands = ["X", "X", "Y", "X", "Y", "Z"];
  const weeks = mondays.map((week, i) => ({ id: "week_" + week, week, dateLabel: S.weekLabel(week), island: islands[i], winners: winners[i] }));
  const board = { players: ["Bo", "Ana", "Cy"], weeks: [{ id: "old", dateLabel: "Dic 22-28", year: 2025, island: "X", winners: ["Cy"] }, ...weeks],
    shinyLog: [{ player: "Ana", species: "Eevee", date: "2025-12-29" }, { player: "Ana", species: "Eevee", date: "2025-12-28" }, { player: "Ana", species: "Eevee", date: "Oct 2" }, { player: "Bo", species: "Eevee", date: "2026-12-28" }] };
  const r = S.seasonRecap(board, 2026), [ana, bo, cy] = r.players;
  assert.deepStrictEqual([r.weeks, r.champions, r.island], [6, ["Ana"], { names: ["X"], count: 3 }]);
  assert.strictEqual(r.since, "2026-02-09"); // Bo had caught up the week before
  assert.deepStrictEqual([ana.name, ana.points, ana.wins, ana.shinies], ["Ana", 3.5, 4, 1]);
  assert.deepStrictEqual(ana.streak, { length: 3, from: "2026-01-12", to: "2026-01-26" });
  assert.deepStrictEqual(ana.islands, { names: ["X"], wins: 2, played: 3 });
  assert.deepStrictEqual(ana.months, { names: [0], wins: 3 });
  assert.deepStrictEqual([bo.points, bo.wins, bo.shinies], [2.5, 3, 0]);
  assert.deepStrictEqual([cy.points, cy.streak, cy.islands.names, cy.top], [0, null, [], null]);
  // The best week needs most weeks to have a number
  assert.strictEqual(ana.top, null);
  const scored = n => ({ ...board, weeks: board.weeks.map((w, i) => i && i <= n ? { ...w, scores: { Ana: 100 * i, Bo: 90 } } : w) });
  assert.strictEqual(S.seasonRecap(scored(3), 2026).players[0].top, null);
  assert.strictEqual(S.seasonRecap(scored(4), 2026).players[0].top.power, 400);
  assert.strictEqual(S.weekPower({ winnerRP: 500, scores: { Ana: 1 } }), 500);
  assert.strictEqual(S.seasonRecap(board, 2024), null);
});

test("Board seasons: a week counts for the year it ends in", () => {
  assert.strictEqual(S.seasonOf({ week: "2026-12-21" }), 2026);
  assert.strictEqual(S.seasonOf({ week: "2026-12-28" }), 2027);   // Dec 28 – Jan 3
  assert.strictEqual(S.seasonOf({ dateLabel: "Dic 29 - Ene 05", year: 2025 }), 2025);
  assert.strictEqual(S.seasonOf({ dateLabel: "Jun 01-07" }), null);
  assert.strictEqual(S.seasonNow(new Date(Date.UTC(2026, 11, 28, 7, 59))), 2026); // Sunday night, until 4 a.m.: last week of 2026
  assert.strictEqual(S.seasonNow(new Date(Date.UTC(2026, 11, 28, 8))), 2027);
  const board = { players: ["Ana"], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  assert.strictEqual(S.closeWeek(board, "2026-12-28", {}, [{ name: "Ana", power: 5 }]).weeks[0].year, 2027);
});

test("each first-sign-in choice says how many Pokémon it removes", () => {
  const cloud = [{ id: "a" }, { id: "b" }, { id: "c" }], local = [{ id: "a" }, { id: "d" }];
  assert.deepStrictEqual(S.choiceLosses(cloud, local), { join: 0, cloud: 1, local: 2 });
  assert.deepStrictEqual(S.choiceLosses([], local), { join: 0, cloud: 2, local: 0 });
});

test("removing a player takes them off the Board everywhere, and their wins go to the next best", () => {
  const board = { players: ["Ana", "Ben", "Cai"],
    weeks: [{ id: "w1", winners: ["Ana"], scores: { Ana: 900, Ben: 700, Cai: 800 } },
            { id: "w2", winners: ["Ana", "Ben"], scores: { Ana: 500, Ben: 500 } },
            { id: "old", winners: ["Ana"] }],
    shinyLog: [{ id: "s1", player: "Ana", species: "Eevee" }, { id: "s2", player: "Ben", species: "Pichu" }],
    shinyBaseCounts: { Ana: 3, Ben: 1 } };
  const out = S.removePlayer(board, "Ana");
  assert.deepStrictEqual(out.players, ["Ben", "Cai"]);
  assert.deepStrictEqual(out.weeks.map(w => w.winners), [["Cai"], ["Ben"], []]);
  assert.deepStrictEqual(out.weeks[0].scores, { Ben: 700, Cai: 800 });
  assert.deepStrictEqual(out.shinyLog.map(s => s.id), ["s2"]);
  assert.deepStrictEqual(out.shinyBaseCounts, { Ben: 1 });
  assert.ok(!JSON.stringify(out).includes("Ana"));
});

test("the gap to the next player up", () => {
  const scores = [{ name: "Ben", power: 700 }, { name: "Ana", power: 900 }, { name: "Cai", power: 200 }, { name: "Dee", power: 700 }];
  assert.strictEqual(S.gapAbove(scores, "Ana"), null);
  assert.deepStrictEqual({ ...S.gapAbove(scores, "Ben") }, { by: 200, names: ["Ana"] });
  assert.deepStrictEqual({ ...S.gapAbove(scores, "Cai") }, { by: 500, names: ["Ben", "Dee"] });
  assert.strictEqual(S.gapAbove(scores, "Eli"), null); // no number yet
});

test("an account that goes from several Pokémon to none was deleted; one removed by hand wasn't", () => {
  assert.strictEqual(S.accountEmptied(25, 0), true);
  assert.strictEqual(S.accountEmptied(1, 0), false);
  assert.strictEqual(S.accountEmptied(25, 1), false);
  assert.strictEqual(S.accountEmptied(0, 0), false);
});

const boardWith = (weeks, more) => ({ players: ["Ana", "Ben"], weeks, shinyLog: [], shinyBaseCounts: {}, ...more });
const anaWins = [{ name: "Ana", power: 5 }, { name: "Ben", power: 3 }];

test("the week closes at the group's 4 a.m. on any device's clock", () => {
  const { execFileSync } = require("node:child_process");
  const code = 'require("node:vm").runInThisContext(require("fs").readFileSync("sync.js","utf8"));const S=globalThis.Sync,t=new Date("2026-12-28T07:30:00Z");' +
    'console.log(S.postingWeek(t),S.revealAt("2026-12-21").toISOString(),S.weekLabel("2026-12-21"),S.seasonNow(t))';
  for (const TZ of ["Europe/Madrid", "Asia/Tokyo", "America/Los_Angeles", "Etc/GMT+4"])
    assert.strictEqual(execFileSync(process.execPath, ["-e", code], { cwd: require("node:path").join(__dirname, ".."), env: { ...process.env, TZ } }).toString().trim(),
      "2026-12-21 2026-12-28T08:00:00.000Z Dec 21 – 27 2026", TZ);
});
test("the Monday of a week typed by hand", () => {
  const monday = (dateLabel, year) => S.mondayOfWeek({ dateLabel, year });
  for (const l of ["Dec 14 - Dec 20", "Dec 14 to 20", "December 14–20", "Dic 14 al 20", "Dec 15 - Dec 21", "dec 14"]) assert.strictEqual(monday(l, 2026), "2026-12-14", l);
  assert.strictEqual(monday("Dic 29 - Ene 05", 2026), "2025-12-29");
  assert.strictEqual(monday("Dec 28 – Jan 3", 2027), "2026-12-28");
  assert.strictEqual(monday("Jun 01-07", 2026), "2026-06-01");
  for (const l of ["Week 3", "", "the 14th", "Foo 12"]) assert.strictEqual(monday(l, 2026), null, l);
  assert.strictEqual(monday("Dec 14", undefined), null);
  assert.strictEqual(S.seasonFor("Dec 21 - Dec 27", new Date("2026-12-28T15:00:00Z")), 2026); // logged once 2027 began
  assert.strictEqual(S.seasonFor("Dec 28 - Jan 3", new Date("2026-12-29T15:00:00Z")), 2027);
  assert.strictEqual(S.seasonFor("Week 3", new Date("2026-12-29T15:00:00Z")), 2027);
});
test("a week logged by hand isn't written again when it closes", () => {
  const b = boardWith([{ id: "week_123", dateLabel: "Dec 14 - 20", year: 2026, winners: ["Ben"] }]);
  assert.strictEqual(S.closeWeek(b, "2026-12-14", {}, anaWins), b);
  assert.strictEqual(S.closeWeek(b, "2026-12-21", {}, anaWins).weeks.length, 2);
  const joined = S.mergeBoards(S.closeWeek(boardWith([]), "2026-12-14", {}, anaWins), b);
  assert.deepStrictEqual(joined.weeks.map(w => w.id), ["week_2026-12-14"]);
});
test("a removed week stays removed, on every device, until it's undone", () => {
  const b = S.closeWeek(boardWith([]), "2026-12-14", {}, anaWins), out = S.removeWeek(b, "week_2026-12-14");
  assert.deepStrictEqual(out.weeks, []);
  assert.strictEqual(S.closeWeek(out, "2026-12-14", {}, anaWins), out);
  assert.deepStrictEqual(S.mergeBoards(out, b).weeks, []);
  assert.deepStrictEqual(S.restoreWeek(out, b, "week_2026-12-14"), b);
  // Of a week that was there twice, only the one removed goes
  const twice = boardWith([{ id: "hand", dateLabel: "Dec 14 - 20", year: 2026, winners: ["Ana"] }, ...b.weeks]);
  const one = S.removeWeek(twice, "hand");
  assert.deepStrictEqual(S.closeWeek(one, "2026-12-14", {}, [{ name: "Ben", power: 9 }]).weeks.map(w => w.winners), [["Ben"]]);
});
test("weeks go in by date, whatever order they arrive in", () => {
  let b = boardWith([{ id: "old1", dateLabel: "Dic 29 - Ene 05", year: 2025, winners: [] }, { id: "old2", dateLabel: "?", winners: [] }]);
  for (const w of ["2026-12-14", "2026-11-30", "2026-12-07"]) b = S.closeWeek(b, w, {}, anaWins);
  assert.deepStrictEqual(b.weeks.map(w => w.id), ["old1", "old2", "week_2026-11-30", "week_2026-12-07", "week_2026-12-14"]);
  const m = S.mergeBoards(b, boardWith([{ id: "h", dateLabel: "Dec 2 - 6", year: 2026, winners: ["Ben"] }, { id: "n", dateLabel: "Nov 16 - 22", year: 2026, winners: ["Ben"] }]));
  assert.deepStrictEqual(m.weeks.map(w => w.id), ["old1", "old2", "n", "week_2026-11-30", "week_2026-12-07", "week_2026-12-14"]);
});
test("coming back to the Board adds what was logged meanwhile and nothing others took out", () => {
  const both = boardWith([{ id: "w1", winners: ["Ana"] }, { id: "w2", winners: ["Ben"] }], { players: ["Ana", "Ben", "Gone"], shinyLog: [{ id: "s1", player: "Gone" }] });
  const known = S.boardIds(both);
  const cloud = { ...S.removePlayer(both, "Gone"), weeks: [both.weeks[0]] };
  const local = { ...both, weeks: [...both.weeks, { id: "w3", winners: ["Ben"] }], shinyLog: [...both.shinyLog, { id: "s2", player: "Ana" }] };
  const out = S.catchUp(cloud, local, known);
  assert.deepStrictEqual([out.players, out.weeks.map(w => w.id), out.shinyLog.map(s => s.id)], [["Ana", "Ben"], ["w1", "w3"], ["s2"]]);
  assert.deepStrictEqual(S.catchUp(both, S.removeWeek(both, "w1"), known).weeks.map(w => w.id), ["w2"]);
  assert.strictEqual(JSON.stringify(S.catchUp(both, both, known)), JSON.stringify(both));
});
test("the number a removed player won with goes too, unless it's someone else's in a tie", () => {
  const week = { id: "w", winnerRP: 900, closenessMargin: "by 5" };
  const [a, b] = S.removePlayer(boardWith([{ ...week, winners: ["Ana"], scores: { Ana: 900, Ben: 500 } }, { ...week, winners: ["Ana", "Ben"] }]), "Ana").weeks;
  assert.deepStrictEqual([a.winners, a.winnerRP, a.closenessMargin], [["Ben"], undefined, undefined]);
  assert.deepStrictEqual([b.winners, b.winnerRP], [["Ben"], 900]);
});

test("pace: what someone adds a day, and what they need to win", () => {
  const week = "2026-12-21", days = (d, power) => ({ ["2026-12-" + d]: power });
  const at = id => Date.parse(id + "T18:00:00Z");
  const ben = { name: "Ben", power: 800, days: { ...days(22, 300), ...days(24, 800) } }, ana = { name: "Ana", power: 600, days: days(23, 600) };
  assert.strictEqual(S.paceOf(ben, week), 200); // Thursday is the fourth day
  assert.strictEqual(S.paceOf({ name: "Old", power: 900, at: at("2026-12-23") }, week), 300); // no days kept: from its time
  assert.strictEqual(S.paceOf({ name: "Late", power: 700, at: at("2026-12-28") }, week), 100); // never past Sunday
  // Ben ends at 1400. Ana, at 600 on Wednesday, has four days for the other 800
  assert.deepStrictEqual({ ...S.chase([ben, ana], "Ana", week) }, { rival: "Ben", need: 200, pace: 200, left: 4, from: "2026-12-23", ahead: false });
  assert.deepStrictEqual({ ...S.chase([ben, ana], "Ben", week) }, { rival: "Ana", need: 200, pace: 200, left: 3, from: "2026-12-24", ahead: true });
  assert.strictEqual(S.chase([ben], "Ben", week), null); // nobody to chase
  assert.strictEqual(S.chase([ben, ana], "Cai", week), null); // no number yet
  assert.strictEqual(S.chase([ben, { ...ana, days: days(27, 600) }], "Ana", week), null); // Sunday: no days left
});
test("where someone would end on Sunday", () => {
  const week = "2026-12-21", ben = { name: "Ben", power: 800, days: { "2026-12-24": 800 } };
  assert.deepStrictEqual({ ...S.weekEnd(ben, week, 300) }, { left: 3, pace: 1400, goal: 1700 });
  assert.deepStrictEqual({ ...S.weekEnd(ben, week, 0) }, { left: 3, pace: 1400, goal: null });
  assert.deepStrictEqual({ ...S.weekEnd(undefined, week, 300) }, { left: 7, pace: null, goal: 2100 }); // no number yet: the whole week
  assert.strictEqual(S.weekEnd({ ...ben, days: { "2026-12-27": 800 } }, week, 300), null); // Sunday: nothing left to add
});
test("Monday's number alone gives no pace", () => {
  const week = "2026-12-21", on = (name, day, power) => ({ name, power, days: { ["2026-12-" + day]: power } }), ana = on("Ana", 21, 100), ben = on("Ben", 22, 600);
  assert.deepStrictEqual([S.hasPace(ana, week), S.hasPace(ben, week)], [false, true]);
  assert.strictEqual(S.chase([ana, ben], "Ana", week), null);
  assert.strictEqual(S.chase([ana, ben], "Ben", week).pace, 300);
  assert.deepStrictEqual({ ...S.weekEnd(ana, week, 300) }, { left: 6, pace: null, goal: 1900 }); // the team's estimate stays
});
test("the numbers of each day don't change how a week is closed", () => {
  const board = { players: ["Ana"], weeks: [], shinyLog: [] }, bare = [{ name: "Ana", power: 5 }];
  assert.deepStrictEqual(S.closeWeek(board, "2026-12-14", {}, bare.map(s => ({ ...s, at: 1, days: { "2026-12-15": 5 } }))), S.closeWeek(board, "2026-12-14", {}, bare));
});

test("two people changing the Board at once: both changes stay", () => {
  const base = boardWith([{ id: "w1", winners: ["Ana"] }, { id: "w2", winners: ["Ben"] }], { players: ["Ana", "Ben"], shinyLog: [{ id: "s1" }], shinyBaseCounts: { Ana: 1, Ben: 2 } });
  const server = { ...S.removeWeek(base, "w1"), shinyLog: [{ id: "s1" }, { id: "theirs" }], shinyBaseCounts: { Ana: 1, Ben: 5 } };
  const mine = { ...base, weeks: [...base.weeks.map(w => w.id === "w2" ? { ...w, note: "mine" } : w), { id: "w3", winners: ["Ana"] }], shinyLog: [{ id: "s1" }, { id: "mine" }], shinyBaseCounts: { Ana: 4, Ben: 2 } };
  const out = S.mergeChanges(base, mine, server);
  assert.deepStrictEqual(out.shinyLog.map(s => s.id), ["s1", "theirs", "mine"]);
  assert.deepStrictEqual(out.weeks.map(w => [w.id, w.note]), [["w2", "mine"], ["w3", undefined]]); // w1 was removed there
  assert.deepStrictEqual(out.shinyBaseCounts, { Ana: 4, Ben: 5 });
  assert.strictEqual(S.mergeChanges(base, out, out), out); // sending it twice changes nothing
  assert.strictEqual(S.mergeChanges(base, base, server), server);
});
test("removing a week and undoing it both reach the shared Board", () => {
  const base = boardWith([{ id: "w1", winners: ["Ana"] }, { id: "w2", winners: ["Ben"] }]), server = { ...base, shinyLog: [{ id: "new" }] };
  const mine = S.removeWeek(base, "w1"), out = S.mergeChanges(base, mine, server);
  assert.deepStrictEqual([out.weeks.map(w => w.id), out.shinyLog.length], [["w2"], 1]);
  const back = S.mergeChanges(out, S.restoreWeek(out, base, "w1"), out);
  assert.deepStrictEqual([back.weeks.map(w => w.id).sort(), back.removed], [["w1", "w2"], undefined]);
});
test("a device that opens with an empty or incomplete Board erases nothing", () => {
  const base = boardWith([{ id: "w1", winners: ["Ana"] }], { players: ["Ana"], shinyLog: [{ id: "s1" }] }), empty = { players: [], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  assert.strictEqual(S.mergeChanges(base, empty, base, false), base);
  assert.deepStrictEqual(S.mergeChanges(base, S.removeWeek(base, "w1"), base, false).weeks, []); // a real removal still counts
});

test("the Board's island and dish go into the Dream Team once, and what each person changes later stays", () => {
  const W = "2026-12-28", info = { island: "Cyan Beach", dishType: "Salads" }, old = { island: "Lapis Lakeside", dishType: "Salads" };
  const last = { week: "2026-12-21", island: "Lapis Lakeside", dishType: "Salads" };
  const first = S.fromBoard(info, old, last, W);
  assert.deepStrictEqual(first, { use: { island: "Cyan Beach" }, taken: { week: W, ...info } });
  assert.strictEqual(S.fromBoard(info, { ...info, island: "Amber Canyon" }, first.taken, W), null);        // their own island stays
  assert.deepStrictEqual(S.fromBoard({ ...info, dishType: "Curries & Stews" }, info, first.taken, W).use, { dishType: "Curries & Stews" });
  assert.strictEqual(S.fromBoard({}, old, last, W), null);                                                  // nobody has chosen yet
  assert.deepStrictEqual(S.fromBoard({ island: "Cyan Beach" }, old, last, W).taken, { week: W, island: "Cyan Beach" });
  // The first time (before v97): a week already filled in isn't changed, an empty one is
  assert.deepStrictEqual(S.fromBoard(info, old, undefined, W).use, {});
  assert.deepStrictEqual(S.fromBoard(info, { island: "", dishType: "" }, undefined, W).use, info);
});

// ── Shiny Log from the Box ──
const game = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "gameData.json"), "utf8"));
const lineOf = n => { while (game.species[n]?.evolvesFrom) n = game.species[n].evolvesFrom; return n; };
const logged = (id, player, species) => ({ id, player, species, date: "2026-12-01" });
const box = [{ id: "p1", species: "Vaporeon", isShiny: true }, { id: "p2", species: "Pikachu", isShiny: true }, { id: "p3", species: "Ralts" }];
const shinyBoard = more => ({ players: ["Ana", "Ben"], weeks: [], shinyLog: [], shinyBaseCounts: {}, ...more });
const waiting = b => S.matchLog(b, "Ana", box, lineOf).missing.map(p => p.id);

test("a week's shinies are each player's own, by date, Monday to Sunday", () => {
  const found = (id, player, date) => ({ id, player, species: "Shuckle", date });
  const b = shinyBoard({ shinyLog: [found("sun", "Ana", "2027-01-03"), found("mon", "Ana", "2026-12-28"), found("ben", "Ben", "2027-01-01"), found("before", "Ana", "2026-12-27"), found("after", "Ana", "2027-01-04"), found("none", "Ben", ""), found("typed", "Ben", "Jan 1")] });
  const ids = week => Object.fromEntries(Object.entries(S.weekShinies(b, week)).map(([n, l]) => [n, l.map(s => s.id)]));
  assert.deepStrictEqual(ids("2026-12-28"), { Ana: ["mon", "sun"], Ben: ["ben"] });
  assert.deepStrictEqual([ids("2026-11-02"), ids(null)], [{}, {}]);
  // A shiny from the Box goes in the week of its Date Met, when it's known
  const met = S.logShinies(shinyBoard(), "Ana", [{ ...box[0], metOn: "2026-10-05" }, box[1]], "2027-01-01");
  assert.deepStrictEqual(met.shinyLog.map(s => s.date), ["2026-10-05", "2027-01-01"]);
});

test("a shiny with the day it was logged counts for a week only once its player says it was found then", () => {
  const auto = (id, player, date, more) => ({ id: "shiny_box_" + id, player, species: "Shuckle", date, ...more });
  const b = shinyBoard({ shinyLog: [auto("a", "Ana", "2026-12-31"), auto("b", "Ana", "2027-01-01"), auto("c", "Ana", "2026-12-30"), auto("old", "Ana", "2026-12-20"), auto("ben", "Ben", "2027-01-01"), { ...logged("hand", "Ana", "Eevee"), date: "2026-12-29" }] });
  const ids = (x, week = "2026-12-28") => Object.fromEntries(Object.entries(S.weekShinies(x, week)).map(([n, l]) => [n, l.map(s => s.id)]));
  const asked = S.unsureShinies(b, "Ana").map(s => s.id);
  assert.deepStrictEqual([asked, ids(b), ids(b, "2026-12-14")], [["shiny_box_a", "shiny_box_b", "shiny_box_c"], { Ana: ["hand"] }, { Ana: ["shiny_box_old"] }]);
  const after = S.confirmDates(b, asked, ["shiny_box_b"], s => s.id === "shiny_box_c" ? "2026-10-05" : "");
  assert.deepStrictEqual(after.shinyLog.map(s => s.date), ["", "2027-01-01", "2026-10-05", "2026-12-20", "2027-01-01", "2026-12-29"]);
  assert.deepStrictEqual([S.unsureShinies(after, "Ana"), S.unsureShinies(after, "Ben").length, ids(after)], [[], 1, { Ana: ["hand", "shiny_box_b"] }]);
  // The Board's own cleaning keeps what isn't an object, and older versions do too
  assert.strictEqual(after.shinyLog[1].sure, true);
  // One typed by hand keeps its day when it's found in the Box
  const linked = S.relinkShinies(b, [{ entry: b.shinyLog[5], pokemon: { id: "e", species: "Eevee" } }]);
  assert.strictEqual(S.unsureShinies(linked, "Ana").length, 3);
});

test("the Box's shinies that aren't in the log are offered once", () => {
  assert.deepStrictEqual(waiting(shinyBoard()), ["p1", "p2"]);
  // Eevee typed by hand is this Vaporeon; Ben's Pikachu isn't Ana's
  assert.deepStrictEqual(waiting(shinyBoard({ shinyLog: [logged("s1", "Ana", "Eevee"), logged("s2", "Ben", "Pikachu")] })), ["p2"]);
  const b = S.logShinies(shinyBoard(), "Ana", [box[0]], "2026-12-27", [box[1]]);
  assert.deepStrictEqual(b.shinyLog.map(s => [s.id, s.player, s.species, s.date]), [["shiny_box_p1", "Ana", "Vaporeon", "2026-12-27"]]);
  assert.deepStrictEqual(waiting(b), []);
  assert.strictEqual(S.logShinies(b, "Ana", [box[0]], "").shinyLog.length, 1);
});

test("one line logged once by hand stands for only one in the Box", () => {
  const two = [{ id: "x", species: "Eevee", isShiny: true }, { id: "y", species: "Jolteon", isShiny: true }];
  assert.deepStrictEqual(S.matchLog(shinyBoard({ shinyLog: [logged("s1", "Ana", "Eevee")] }), "Ana", two, lineOf).missing.map(p => p.id), ["y"]);
});

test("old shinies come out of the count before the log, new ones don't", () => {
  const b = shinyBoard({ shinyBaseCounts: { Ana: 5, Ben: 2 } });
  assert.deepStrictEqual(S.logShinies(b, "Ana", box.slice(0, 2), "").shinyBaseCounts, { Ana: 3, Ben: 2 });
  assert.deepStrictEqual(S.logShinies(b, "Ana", box.slice(0, 2), "2026-12-27").shinyBaseCounts, { Ana: 5, Ben: 2 });
});

test("a shiny taken out of the log stays out, on every device, until it's undone", () => {
  const b = S.logShinies(shinyBoard(), "Ana", box.slice(0, 2), ""), entry = b.shinyLog[0], out = S.removeShiny(b, entry.id);
  assert.deepStrictEqual([out.shinyLog.length, waiting(out)], [1, []]);
  assert.strictEqual(S.mergeBoards(out, b).shinyLog.length, 1);
  assert.strictEqual(S.mergeChanges(b, b, out).shinyLog.length, 1);
  assert.strictEqual(S.mergeChanges(b, out, b).shinyLog.length, 1);
  const back = S.restoreShiny(out, entry);
  assert.deepStrictEqual([back.shinyLog.length, back.removed], [2, undefined]);
  assert.strictEqual(S.mergeChanges(out, back, out).shinyLog.length, 2);
});

test("two devices logging the same Pokémon keep one", () => {
  const base = shinyBoard(), one = S.logShinies(base, "Ana", [box[0]], "2026-12-27"), other = S.logShinies(base, "Ana", [box[0]], "2026-12-28");
  assert.deepStrictEqual(S.mergeChanges(base, other, one).shinyLog.map(s => s.date), ["2026-12-27"]);
});

// Each Pokémon's mark here is what its id starts with, so "a" and "a2" are the same one scanned twice
const markOf = p => p.id[0], shiny = (id, species) => ({ id, species, isShiny: true });
const match = (b, box) => S.matchLog(b, "Ana", box, lineOf, markOf);
test("several shinies of one species are several, and each keeps its place in the log", () => {
  const two = [shiny("a", "Eevee"), shiny("b", "Eevee")], b = S.logShinies(shinyBoard(), "Ana", two, "", [], markOf), m = match(b, two);
  assert.deepStrictEqual([b.shinyLog.length, m.linked.length, m.missing.length, m.extra.length], [2, 2, 0, 0]);
  // A third one, with another mark, is new even though its species is in the log
  assert.deepStrictEqual(match(b, [...two, shiny("c", "Eevee")]).missing.map(p => p.id), ["c"]);
  assert.deepStrictEqual(match(b, [two[0], shiny("c", "Eevee")]).missing.map(p => p.id), ["c"]);
});

test("a shiny scanned again under another id goes with its own entry, by its mark", () => {
  const b = ["a", "b"].reduce((x, id, i) => S.logShinies(x, "Ana", [shiny(id, "Eevee")], "2026-12-0" + (i + 1), [], markOf), shinyBoard());
  const m = match(b, [shiny("b2", "Jolteon"), shiny("a2", "Eevee")]);
  assert.deepStrictEqual(m.pairs.map(x => [x.entry.id, x.pokemon.id, x.sure]), [["shiny_box_a", "a2", true], ["shiny_box_b", "b2", true]]);
  const after = S.relinkShinies(b, m.pairs, markOf);
  assert.deepStrictEqual(after.shinyLog.map(s => [s.id, s.date]), [["shiny_box_a2", "2026-12-01"], ["shiny_box_b2", "2026-12-02"]]);
  assert.strictEqual(S.mergeChanges(b, after, b).shinyLog.length, 2);
  assert.strictEqual(S.mergeChanges(b, b, after).shinyLog.length, 2);
});

test("repeats in the log are told from shinies that left the Box, and taken out with an undo", () => {
  const old = { id: "shiny_box_a", player: "Ana", species: "Eevee", date: "2026-12-01", note: "" };
  const b = shinyBoard({ shinyLog: [old, logged("shiny_box_z", "Ana", "Ralts"), logged("shiny_box_a2", "Ana", "Eevee"), logged("s9", "Ben", "Eevee")].map(s => s.id === "shiny_box_a2" ? { ...s, date: "" } : s), removed: ["week_1"] });
  const box2 = [shiny("a2", "Eevee"), shiny("p", "Pikachu")], m = match(b, box2);
  assert.deepStrictEqual(m.extra.map(x => [x.entry.id, x.repeat]).sort(), [["shiny_box_a", true], ["shiny_box_z", false]]);
  const after = S.tidyLog(b, "Ana", m, { add: m.missing, drop: [old], keep: [m.extra.find(x => !x.repeat).entry] }, lineOf, markOf);
  // The repeat's day goes to the one that stays; the one kept isn't asked about again
  assert.strictEqual(after.shinyLog.find(s => s.id === "shiny_box_a2").date, "2026-12-01");
  assert.deepStrictEqual([match(after, box2).logged, match(after, box2).missing.length, match(after, box2).extra.length], [3, 0, 0]);
  const back = S.undoLog(after, b, "Ana"), list = x => x.shinyLog.map(s => S.canon(s)).sort();
  assert.deepStrictEqual([list(back), back.removed], [list(b), b.removed]);
  // A Box with no shinies says nothing about the log
  assert.deepStrictEqual(match(b, []).extra, []);
});

// ── Snorlax's rank ──
test("every island has its 35 ranks, each higher than the one before", () => {
  for (const [name, i] of Object.entries(game.islands)) {
    assert.strictEqual(i.ranks.length, 35, name);
    assert.ok(i.ranks.every((r, n) => n === 0 ? r === 0 : r > i.ranks[n - 1]), name);
  }
});

test("a number becomes the rank it reaches on that island", () => {
  const at = (island, n) => S.rankOf(game.islands[island].ranks, n);
  assert.strictEqual(at("Greengrass Isle", 253168).name, "Master 2");
  assert.deepStrictEqual(at("Greengrass Isle", 253169), { kind: "Master", number: 3, name: "Master 3", next: { name: "Master 4", left: 33652 } });
  assert.strictEqual(at("Amber Canyon", 253169).name, "Great 1");
  assert.strictEqual(at("Snowdrop Tundra", 1).name, "Basic 1");
  assert.strictEqual(at("Taupe Hollow", 174869).name, "Ultra 1");
  assert.deepStrictEqual([at("Cyan Beach", 9e6).name, at("Cyan Beach", 9e6).next], ["Master 20", null]);
  assert.strictEqual(at("Cyan Beach", 0), null);
  assert.strictEqual(S.rankOf(undefined, 5), null);
});

test("fair score: each number without its area bonus, only for who typed one", () => {
  const places = { u1: { name: "Ana", island: "Taupe Hollow", bonus: 55 }, u2: { name: "Ben", island: "Amber Canyon", bonus: 0 }, u3: { name: "Cai", island: "Cyan Beach", bonus: null } };
  const scores = [{ name: "Ana", power: 1550000 }, { name: "Ben", power: 1200000 }, { name: "Cai", power: 9000000 }];
  assert.deepStrictEqual(S.fairScores({ places }, scores), { Ana: { score: 1000000, first: false }, Ben: { score: 1200000, first: true } });
  assert.deepStrictEqual(S.fairScores({ places }, scores.slice(0, 1)), { Ana: { score: 1000000, first: false } });
  assert.deepStrictEqual(S.fairScores({}, scores), {});
});
test("everyone's own island and area bonus, and the winner's goes into History", () => {
  const places = { u1: { name: "Ana", island: "Taupe Hollow", bonus: 55 }, u2: { name: "Ben", island: "Amber Canyon", bonus: null }, u3: { name: "Cai", island: "", bonus: 0 } };
  assert.deepStrictEqual(S.placeOf({ places }, "Ana"), { island: "Taupe Hollow", bonus: 55 });
  assert.deepStrictEqual(S.placeOf({ places }, "Ben"), { island: "Amber Canyon", bonus: null });
  assert.strictEqual(S.placeOf({ places }, "Cai"), null);
  assert.strictEqual(S.placeOf({ island: "Cyan Beach" }, "Ana"), null); // the group's old island isn't known to be theirs
  const board = { players: [], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  const won = (meta, ...powers) => S.closeWeek(board, "2026-12-28", meta, powers.map((power, i) => ({ name: ["Ana", "Ben", "Cai"][i], power }))).weeks[0].island;
  assert.strictEqual(won({ island: "Cyan Beach", places }, 5, 9), "Amber Canyon");
  assert.strictEqual(won({ island: "Cyan Beach", places }, 9, 9), "");      // a tie on two islands
  assert.strictEqual(won({ island: "Cyan Beach", places }, 1, 2, 3), "");   // the winner never chose
  assert.strictEqual(won({ island: "Cyan Beach" }, 5, 9), "Cyan Beach");    // before v111
});
test("a finished week keeps each player's number, island and dish, also through an older version", () => {
  require("../safedata.js");
  const { cleanBoard } = globalThis.SafeData, empty = { players: [], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  const places = { u1: { name: "Ana", island: "Taupe Hollow", bonus: 55, dishType: "Salads" }, u2: { name: "Ben", dishType: "Curries & Stews" }, u4: { name: "Dan", island: "Cyan Beach", bonus: 0 } };
  const scores = [{ name: "Ana", power: 9 }, { name: "Ben", power: 5 }, { name: "Cai", power: 1 }];
  const kept = { Ana: { island: "Taupe Hollow", bonus: 55, dishType: "Salads" }, Ben: { island: "", bonus: null, dishType: "Curries & Stews" } }; // Dan never posted
  const board = S.closeWeek(empty, "2026-12-28", { places }, scores);
  assert.deepStrictEqual(board.weeks[0].scores, { Ana: 9, Ben: 5, Cai: 1 });
  assert.deepStrictEqual(S.weekPlaces(board.weeks[0]), kept);
  assert.deepStrictEqual(S.weekPlaces(cleanBoard(JSON.parse(JSON.stringify(board)), empty).weeks[0]), kept);
  assert.strictEqual(S.closeWeek(board, "2026-12-28", { places }, scores), board);
  assert.deepStrictEqual(S.weekPlaces(S.closeWeek(board, "2026-12-28", {}, scores).weeks[0]), kept); // the week's places not read yet
  assert.deepStrictEqual(Object.keys(S.weekPlaces(S.removePlayer(board, "Ana").weeks[0])), ["Ben"]);
  // Closed by a version that didn't keep them: they come in when this one opens
  const { places: _, ...older } = board.weeks[0];
  assert.deepStrictEqual(S.closeWeek({ ...board, weeks: [older] }, "2026-12-28", { places }, scores).weeks, board.weeks);
  for (const w of [older, { places: "" }, { places: "{" }, { places: "null" }]) assert.strictEqual(S.weekPlaces(w), null);
});
test("everyone's own kind of dish: another player's, or the group's old one, is never theirs", () => {
  const places = { u1: { name: "Ana", island: "Taupe Hollow", bonus: 55, dishType: "Curries & Stews" }, u2: { name: "Ben", dishType: "Salads" }, u3: { name: "Cai", island: "Cyan Beach", bonus: 0 } };
  const meta = { dishType: "Desserts & Drinks", places };
  assert.deepStrictEqual(["Ana", "Ben", "Cai", "Dan"].map(n => S.dishOf(meta, n)), ["Curries & Stews", "Salads", "", ""]);
  assert.strictEqual(S.dishOf({ dishType: "Salads" }, "Ana"), "");
  assert.strictEqual(S.placeOf(meta, "Ben"), null); // a dish without an island isn't a place yet
  const board = { players: [], weeks: [], shinyLog: [], shinyBaseCounts: {} };
  const close = (b, meta, ...powers) => S.closeWeek(b, "2026-12-28", meta, powers.map((power, i) => ({ name: ["Ana", "Ben", "Cai"][i], power })));
  const won = (meta, ...powers) => close(board, meta, ...powers).weeks[0].dishType;
  assert.strictEqual(won(meta, 9, 5), "Curries & Stews");
  assert.strictEqual(won(meta, 9, 9), "");                         // a tie with two kinds
  assert.strictEqual(won(meta, 1, 2, 3), "");                      // the winner never chose
  assert.strictEqual(won({ dishType: "Salads" }, 9, 5), "Salads"); // before v124
  assert.strictEqual(close(close(board, meta, 9, 5), meta, 9, 5, 10).weeks[0].dishType, ""); // a late number changes who won
});

test("a number from an earlier day than the newest one is told apart", () => {
  const week = "2026-12-28", at = (name, days) => ({ name, power: 5, at: Date.parse("2026-12-30T20:00:00-04:00"), days });
  const wed = { "2026-12-29": 3, "2026-12-30": 5 }, tue = { "2026-12-29": 5 };
  assert.deepStrictEqual(Sync.olderNumbers([at("Ana", wed), at("Ben", tue), { name: "Cai", power: 0 }], week), { Ben: "2026-12-29" });
  assert.deepStrictEqual(Sync.olderNumbers([at("Ana", tue), at("Ben", tue)], week), {}); // nobody has a newer one
  assert.deepStrictEqual(Sync.olderNumbers([], week), {});
});

test("a season's points add up week by week, and a tie is shared", () => {
  const weeks = [["Ana"], [], ["Ana", "Ben"], ["Ana", "Ben", "Cai"]].map((winners, id) => ({ id, winners }));
  assert.deepStrictEqual(Sync.pointsByWeek(weeks, ["Ana", "Ben", "Cai"]).map(s => [s.week.id, s.points]),
    [[0, { Ana: 1, Ben: 0, Cai: 0 }], [2, { Ana: 1.5, Ben: 0.5, Cai: 0 }], [3, { Ana: 1.8, Ben: 0.8, Cai: 0.3 }]]);
});
