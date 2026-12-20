// The Board's Sunday reminder: who gets one
const test = require("node:test");
const assert = require("node:assert");
const { reminders } = require("../scripts/board-reminder.cjs");

test("reminders go only to who turned them on and hasn't posted, naming who's ahead", () => {
  const pushes = [{ uid: "a", name: "Ana", token: "t1" }, { uid: "b", name: "Ben", token: "t2" }, { uid: "c", name: "Cai", token: "" }];
  const out = reminders(pushes, [{ name: "Ana" }], [{ name: "Ana", power: 4402290 }]);
  assert.deepStrictEqual(out.map(m => m.name), ["Ben"]);
  assert.match(out[0].body, /^Ana is ahead with 4,402,290\./);
  assert.strictEqual(reminders(pushes, [], [])[0].body, "The week closes Monday at noon.");
});
