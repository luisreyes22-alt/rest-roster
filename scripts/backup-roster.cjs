#!/usr/bin/env node
// Makes an app export the official roster (../drowsycraft-personal/roster.json) and backs it
// up to that folder's private GitHub repo. The scanner compares against the same file.
//
//   1. In the app: Roster > EXPORT
//   2. npm run backup              uses the newest pks-roster-*.json in Downloads
//      npm run backup -- <file>    uses a specific export
//   The scanner also runs this by itself when DrowsyCraft connects to it.
//      add --force to accept a roster with far fewer Pokemon than the last one

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const PERSONAL = process.env.DROWSYCRAFT_PERSONAL || path.join(ROOT, "..", "drowsycraft-personal");
const TARGET = path.join(PERSONAL, "roster.json");
const force = process.argv.includes("--force");
const stop = m => { console.error(m); process.exit(2); }; // 2: refused on purpose; 1: something failed
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: PERSONAL, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();

const given = process.argv.slice(2).find(a => !a.startsWith("--"));
let file = given && path.resolve(given);
if (!file) {
  const dir = path.join(os.homedir(), "Downloads");
  file = fs.readdirSync(dir).filter(f => /^pks-roster-.*\.json$/.test(f)).map(f => path.join(dir, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!file) stop("No export found in Downloads. In the app: Roster > EXPORT, then run this again.");
  if (!force && fs.existsSync(TARGET) && fs.statSync(file).mtimeMs < fs.statSync(TARGET).mtimeMs)
    stop(`The newest export (${path.basename(file)}) is older than your last backup. Export again from the app first.`);
}

const game = JSON.parse(fs.readFileSync(path.join(ROOT, "gameData.json"), "utf-8"));
let roster;
try { roster = JSON.parse(fs.readFileSync(file, "utf-8")); } catch { stop("That file isn't a valid roster export."); }
if (!Array.isArray(roster) || !roster.length) stop("That export is empty. Nothing was changed.");
if (new Set(roster.map(p => p.id)).size !== roster.length) stop("That export has duplicate ids. Nothing was changed.");
const bad = roster.filter(p => !game.species[p.species] || !p.specialty || !p.berry || !(p.level > 0));
if (bad.length) stop(`That export has ${bad.length} incomplete Pokemon (${bad.slice(0, 5).map(p => p.name).join(", ")}...). Nothing was changed.`);
const before = fs.existsSync(TARGET) ? JSON.parse(fs.readFileSync(TARGET, "utf-8")).length : 0;
if (roster.length < before * 0.9 && !force) stop(`That export has ${roster.length} Pokemon, but your last backup has ${before}. If that's right, add --force.`);

// Never push personal data to a public repo.
const repo = JSON.parse(run("gh", "repo", "view", "--json", "nameWithOwner,visibility"));
if (repo.visibility !== "PRIVATE") stop(`${repo.nameWithOwner} isn't private. Nothing was uploaded.`);

fs.writeFileSync(TARGET, JSON.stringify(roster, null, 2) + "\n");
run("git", "add", "roster.json");
if (run("git", "status", "--porcelain", "roster.json")) run("git", "commit", "-m", `Roster: ${roster.length} Pokemon`, "--", "roster.json");
run("git", "push");
console.log(`Backed up ${roster.length} Pokemon (was ${before}) from ${path.basename(file)} to ${repo.nameWithOwner} (private).`);
