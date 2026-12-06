#!/usr/bin/env node
// Regenerates luis-roster.json (the Roster > IMPORT file) from the raw
// screenshot-extraction logs. Run from anywhere:
//
//   node scripts/build-roster.cjs
//
// Inputs:  screenshots/_extraction-progress.json        (batch 1, 2026-07-04)
//          screenshots/_extraction-progress-batch2.json (batch 2, 2026-07-06)
//          gameData.json                                (validation + species facts)
// Output:  luis-roster.json (personal data, outside the repo)
//
// Paths other than gameData.json are relative to ../drowsycraft-personal.
//
// The entry order across both batches is what fixes each pokemon's id
// ("luis_<index>_<Species>"), so never reorder or delete entries in the
// extraction files - correct them in place. Ids are how the app's import
// dedup recognizes already-imported pokemon.

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
// Personal data lives outside the repo so it can never be pushed.
// Override the location with the DROWSYCRAFT_PERSONAL env var.
const PERSONAL = process.env.DROWSYCRAFT_PERSONAL || path.join(ROOT, "..", "drowsycraft-personal");
const read = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8"));

const batch1 = read(PERSONAL, "screenshots/_extraction-progress.json").entries;
const batch2 = read(PERSONAL, "screenshots/_extraction-progress-batch2.json").entries;
const game = read(ROOT, "gameData.json");

const allEntries = [...batch1, ...batch2];
let bad = 0;

for (const e of allEntries) {
  if (!game.species[e.species]) { console.error(`BAD SPECIES   ${e.nickname}: ${e.species}`); bad++; continue; }
  if (!game.mainSkills[e.mainSkill]) { console.error(`BAD SKILL     ${e.nickname}: ${e.mainSkill}`); bad++; }
  for (const ss of Object.values(e.subskills || {})) {
    if (ss.name && !game.subskills[ss.name]) { console.error(`BAD SUBSKILL  ${e.nickname}: ${ss.name}`); bad++; }
  }
}
if (bad > 0) {
  console.error(`\n${bad} bad reference(s) - fix the extraction files first. Nothing written.`);
  process.exit(1);
}

const roster = allEntries.map((e, i) => {
  const sp = game.species[e.species];
  const subskills = {};
  for (const [slot, ss] of Object.entries(e.subskills || {})) {
    if (ss.name) subskills[slot] = { name: ss.name, locked: !!ss.locked };
  }
  return {
    id: "luis_" + i + "_" + e.species.replace(/[^a-zA-Z0-9]/g, ""),
    name: e.nickname,
    species: e.species,
    specialty: sp.specialty,
    berry: sp.berry,
    mainSkill: e.mainSkill,
    mainSkillLevel: e.mainSkillLevel || 1,
    level: e.level,
    rp: e.rp || 0,
    frequency: e.frequency,
    carryLimit: e.carryLimit || sp.carryLimitBase,
    nature: String(e.nature).includes("unknown") ? "" : e.nature,
    isShiny: !!e.isShiny,
    subskills
  };
});

fs.writeFileSync(path.join(PERSONAL, "luis-roster.json"), JSON.stringify(roster, null, 2));

const spread = roster.reduce((a, p) => { a[p.specialty] = (a[p.specialty] || 0) + 1; return a; }, {});
console.log(`Wrote ${roster.length} pokemon to luis-roster.json`);
console.log(`Shinies: ${roster.filter(p => p.isShiny).length}`);
console.log(`Specialty spread: ${JSON.stringify(spread)}`);
const noNature = roster.filter(p => !p.nature).map(p => p.name);
if (noNature.length) console.log(`Missing nature (fix in-app): ${noNature.join(", ")}`);
