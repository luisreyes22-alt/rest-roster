// The Board's reminders: who gets one, and what it says
const test = require("node:test");
const assert = require("node:assert");
process.env.TZ = "Etc/GMT+4";
const { reminders, schedule, perDevice } = require("../scripts/board-reminder.cjs");

const pushes = [{ uid: "a", name: "Ana", token: "t1" }, { uid: "b", name: "Ben", token: "t2" }, { uid: "c", name: "Cai", token: "t3" }, { uid: "d", name: "Dee", token: "" }];
const wed = new Date(2026, 11, 16, 21), sun = new Date(2026, 11, 20, 21);
const scores = [{ name: "Ana", power: 4402290 }, { name: "Ben", power: 3203372 }];

test("everyone with it on gets one; who updated today isn't asked again", () => {
  const posted = [{ name: "Ana", at: +new Date(2026, 11, 16, 8) }, { name: "Ben", at: +new Date(2026, 11, 15, 22) }];
  const out = reminders(pushes, posted, scores, wed);
  assert.deepStrictEqual(out.map(m => m.name), ["Ana", "Ben", "Cai"]);
  assert.strictEqual(out[0].body, "You're winning this week, 1,198,918 ahead of Ben.");
  assert.match(out[1].body, /Did you update your Drowsy Power today\?$/);
});

test("every night it says who's winning and your place", () => {
  const three = [...scores, { name: "Cai", power: 1000 }];
  const out = Object.fromEntries(reminders(pushes, [], three, wed).map(m => [m.name, m]));
  assert.strictEqual(out.Ana.title, "This week on the Board");
  assert.strictEqual(out.Ana.body, "You're winning this week, 1,198,918 ahead of Ben. Did you update your Drowsy Power today?");
  assert.strictEqual(out.Ben.body, "Ana is winning this week; you're 2nd. Did you update your Drowsy Power today?");
  assert.strictEqual(out.Cai.body, "Ana is winning this week; you're 3rd. Did you update your Drowsy Power today?");
  const [cai] = reminders(pushes.slice(2), [], scores, wed);
  assert.strictEqual(cai.body, "Ana is winning this week with 4,402,290. You haven't posted yet. Did you update your Drowsy Power today?");
});

test("ties", () => {
  const tied = [{ name: "Ana", power: 5 }, { name: "Ben", power: 5 }, { name: "Cai", power: 3 }];
  const out = Object.fromEntries(reminders(pushes, [], tied, wed).map(m => [m.name, m.body]));
  assert.match(out.Ana, /^You're tied for 1st with Ben./);
  assert.match(out.Cai, /^Ana and Ben are winning this week; you're 3rd./);
});

test("Sunday is the last call", () => {
  const [m] = reminders(pushes, [], [], sun);
  assert.strictEqual(m.title, "Last call for this week");
  assert.strictEqual(m.body, "Nobody has posted yet this week. The week closes tonight at 11:59 p.m.");
});

test("a scheduled run waits for 9 p.m., sends once a day and never after midnight", () => {
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m), min = 60000;
  assert.match(schedule(at(20, 13, 17), null).skip, /too early/);
  assert.deepStrictEqual(schedule(at(20, 17, 17), "2026-12-19"), { wait: 223 * min });
  assert.deepStrictEqual(schedule(at(20, 21, 40), "2026-12-19"), { wait: 0 });
  assert.match(schedule(at(20, 23, 17), "2026-12-20").skip, /already sent/);
  assert.match(schedule(at(21, 2, 35), "2026-12-19").skip, /too late/);
});
test("however late GitHub is, up to 9 hours, one run sends between 9 p.m. and midnight", () => {
  const starts = [[13, 17], [15, 17], [17, 17], [19, 17], [20, 37]];
  for (let late = 0; late <= 9 * 60; late += 10) {
    let sent = null, free = 0; const times = [];
    for (const [h, m] of starts) {
      const now = Math.max(+new Date(2026, 11, 20, h, m + late), free), plan = schedule(new Date(now), sent);
      if (plan.skip) continue;
      free = now + plan.wait; times.push(new Date(free)); sent = "2026-12-20";
    }
    assert.strictEqual(times.length, 1, late + " min late");
    assert.ok(times[0].getDate() === 20 && times[0].getHours() >= 21, late + " min late: " + times[0]);
  }
});

test("every device with it on gets one, once", () => {
  const out = perDevice([{ uid: "a", name: "Ana", tokens: ["phone", "pc"], token: "phone" }, { uid: "b", name: "Ben", token: "before" }, { uid: "c", name: "Cai", tokens: [], token: "x" }, { uid: "d", name: "Dee" }]);
  assert.deepStrictEqual(out.map(p => [p.name, p.token, !!p.old]), [["Ana", "phone", false], ["Ana", "pc", false], ["Ben", "before", true], ["Cai", "x", true]]);
});
