// Sounds are off until turned on, and remember the choice.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

test("off by default, remembered when turned on", () => {
  const saved = {};
  globalThis.localStorage = { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
  require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "sounds.js"), "utf8"));
  const S = globalThis.Sound;
  assert.strictEqual(S.isOn(), false);
  S.play("save"); // nothing happens while off, and no error without a speaker
  S.setOn(true);
  assert.strictEqual(saved.pks_sound, "on");
  assert.deepStrictEqual(Object.keys(S.NOTES).sort(), ["done", "moon", "save", "tab"]);
  delete globalThis.localStorage;
});
