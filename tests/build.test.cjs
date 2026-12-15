// app.js is what phones run: it must be app.jsx as it is now.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

let build = null;
try { build = require("../scripts/build-app.cjs").build; } catch (e) { /* esbuild not installed: npm install */ }

test("app.js is up to date with app.jsx (npm run build:app)", { skip: !build && "esbuild isn't installed" }, () => {
  const built = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(built === build().replace(/\r\n/g, "\n"), "app.js is older than app.jsx: run npm run build:app");
});
