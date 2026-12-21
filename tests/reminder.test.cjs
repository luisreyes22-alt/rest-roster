// The Board's reminders: who gets one, and what it says
const test = require("node:test");
const assert = require("node:assert");
process.env.TZ = "Etc/GMT+4";
const { reminders } = require("../scripts/board-reminder.cjs");

const pushes = [{ uid: "a", name: "Ana", token: "t1" }, { uid: "b", name: "Ben", token: "t2" }, { uid: "c", name: "Cai", token: "t3" }, { uid: "d", name: "Dee", token: "" }];
const wed = new Date(2026, 11, 16, 21), sun = new Date(2026, 11, 20, 21);
const scores = [{ name: "Ana", power: 4402290 }, { name: "Ben", power: 3203372 }];

test("no reminder for who updated today, nor for who has none on", () => {
  const posted = [{ name: "Ana", at: +new Date(2026, 11, 16, 8) }, { name: "Ben", at: +new Date(2026, 11, 15, 22) }];
  assert.deepStrictEqual(reminders(pushes, posted, scores, wed).map(m => m.name), ["Ben", "Cai"]);
});

test("midweek it asks for an update and says how it's going", () => {
  const out = Object.fromEntries(reminders(pushes, [], scores, wed).map(m => [m.name, m]));
  assert.strictEqual(out.Ana.title, "How's the week going?");
  assert.strictEqual(out.Ana.body, "You're ahead with 4,402,290. Ben has 3,203,372. Update yours to see where you stand.");
  assert.strictEqual(out.Ben.body, "Ana leads with 4,402,290; you have 3,203,372. Update yours to see where you stand.");
  assert.strictEqual(out.Cai.body, "Ana leads with 4,402,290. Update yours to see where you stand.");
});

test("Sunday is the last call", () => {
  const [m] = reminders(pushes, [], [], sun);
  assert.strictEqual(m.title, "Post your Drowsy Power");
  assert.strictEqual(m.body, "Nobody has posted yet. The week closes tonight at 11:59 p.m.");
});
