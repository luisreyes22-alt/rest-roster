// Phones keep the app's files until CACHE_NAME in sw.js changes, so a change published without a new
// version never reaches them. Compares this copy with another commit:
//   node scripts/check-release.cjs origin/main
// GitHub runs it on every pull request (.github/workflows/tests.yml).
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const ALWAYS_FRESH = new Set(["events.json"]); // the app asks for it again each time it opens

const versionOf = sw => +(/CACHE_NAME = "sleep-optimizer-v(\d+)"/.exec(sw) || [])[1] || 0;
// The app's own files that sw.js keeps on the phone
const keptFiles = sw => [...sw.slice(sw.indexOf("ASSETS"), sw.indexOf("];")).matchAll(/"\.\/([^"]+)"/g)].map(m => m[1]);

// What's wrong with publishing these changed files, or null. before, after: sw.js in each version
function problem(changed, before, after) {
  const kept = new Set([...keptFiles(before), ...keptFiles(after), "sw.js"].filter(f => !ALWAYS_FRESH.has(f)));
  const files = changed.filter(f => kept.has(f));
  if (!files.length || versionOf(after) > versionOf(before)) return null;
  return `CACHE_NAME in sw.js is still v${versionOf(after)}, so phones would keep the old ${files.join(", ")}. Raise it to v${versionOf(before) + 1}.`;
}

if (require.main === module) {
  const base = process.argv[2] || "origin/main";
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  const changed = git("diff", "--name-only", base).split("\n").filter(Boolean);
  const wrong = problem(changed, git("show", `${base}:sw.js`), fs.readFileSync(path.join(root, "sw.js"), "utf8"));
  if (wrong) { console.error(wrong); process.exit(1); }
  console.log(`${changed.length} files changed: nothing to fix before publishing.`);
}
module.exports = { problem, versionOf, keptFiles };
