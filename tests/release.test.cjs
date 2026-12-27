// What has to match before a version is published.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { problem, versionOf, keptFiles } = require("../scripts/check-release.cjs");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r\n/g, "\n");
const sw = v => `const CACHE_NAME = "sleep-optimizer-v${v}";\nconst ASSETS = [\n  "./",\n  "./app.js",\n  "./events.json",\n  "https://example.com/x.js"\n];`;

test("a change to the app's files needs a new version", () => {
  assert.match(problem(["app.js", "docs/ROADMAP.md"], sw(7), sw(7)), /still v7.*app\.js.*v8/);
  assert.match(problem(["sw.js"], sw(7), sw(6)), /v8/); // going back doesn't count
  assert.strictEqual(problem(["app.js", "sw.js"], sw(7), sw(8)), null);
  assert.strictEqual(problem(["events.json", "docs/ROADMAP.md", "tests/a.test.cjs"], sw(7), sw(7)), null);
});

test("sw.js: its version is the one the roadmap calls live, and every file it keeps exists", () => {
  const text = read("sw.js"), files = keptFiles(text);
  assert.ok(files.length > 20 && files.includes("app.js"));
  assert.deepStrictEqual(files.filter(f => !fs.existsSync(path.join(__dirname, "..", f))), []);
  assert.match(read("docs/ROADMAP.md"), new RegExp(`\\*\\*Live\\*\\*: v${versionOf(text)} `));
});

test("formulas.cjs is a copy of formulas.js", () => {
  assert.ok(read("formulas.cjs") === read("formulas.js"), "copy formulas.js over formulas.cjs");
});
