// The scanner's rules live in scanparse.js so the app can use them too.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..", "..");
globalThis.Formulas = require("../../formulas.cjs");
vm.runInThisContext(fs.readFileSync(path.join(ROOT, "scanparse.js"), "utf-8"), { filename: "scanparse.js" });
module.exports = globalThis.ScanParse;
