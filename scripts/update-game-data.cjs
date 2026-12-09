#!/usr/bin/env node
// Refreshes gameData.json from Neroli's Lab (species, skills, natures, recipes, ingredients, berries).
// Hand-made data is left alone: subskills, islands, dishTypes, metaTiers.
//
//   git clone --depth 1 https://github.com/nerolis-lab/nerolis-lab <folder outside this repo>
//   npm install                                  (once, for esbuild)
//   node scripts/update-game-data.cjs <folder>   add --dry to only list the changes

const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const src = process.argv[2];
const dry = process.argv.includes("--dry");
const entry = src && path.join(path.resolve(src), "common", "src", "index.ts");
if (!entry || !fs.existsSync(entry)) { console.error("Usage: node scripts/update-game-data.cjs <nerolis-lab folder> [--dry]"); process.exit(1); }

async function load() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nerolis-"));
  const outfile = path.join(dir, "data.cjs");
  // Their data package only uses uuid for simulations, so it doesn't need installing.
  const stubUuid = { name: "stub-uuid", setup(b) {
    b.onResolve({ filter: /^uuid$/ }, () => ({ path: "uuid", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const v4 = () => ''" }));
  } };
  try {
    await require("esbuild").build({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", outfile,
      tsconfigRaw: "{}", plugins: [stubUuid], external: ["vitest", "vimic"], logLevel: "error" });
    return require(outfile);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const title = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const SPECIALTY = { berry: "Berries", ingredient: "Ingredients", skill: "Skills", all: "All" };
const ings = list => list.map(({ amount, ingredient }) => ({ amount, ingredient: ingredient.longName }));

// Neroli's Lab shares one name between a fixed-value skill and its "anywhere from X to Y"
// twin. Rosters store the twin as "... Range", so keep that name.
const skillName = s => s.name + (s.activations.mean && s.activations.low && s.activations.high ? " Range" : "");

// Existing entries keep their order (readable diffs) and any extra hand-added fields.
function mergeMap(old, fresh) {
  const out = {};
  for (const k of [...Object.keys(old).filter(k => fresh[k] || old[k].manual), // manual: added by hand before Neroli's Lab had it
    ...Object.keys(fresh).filter(k => !old[k])]) { out[k] = { ...old[k], ...fresh[k] }; if (fresh[k]) delete out[k].manual; }
  return out;
}
const byName = list => Object.fromEntries(list.map(x => [x.name, x]));

(async () => {
  const api = await load();
  const file = path.join(ROOT, "gameData.json");
  const old = JSON.parse(fs.readFileSync(file, "utf-8"));

  const skills = {};
  for (const s of api.MAINSKILLS) {
    const name = skillName(s);
    if (skills[name]) continue; // per-type variants of one skill
    const activations = {};
    for (const [k, a] of Object.entries(s.activations))
      activations[k] = { unit: a.unit, valuesByLevel: Array.from({ length: s.maxLevel }, (_, i) => a.amount({ skillLevel: i + 1 })) };
    const values = Object.values(activations)[0]?.valuesByLevel || [];
    // Skills with no amount that grows (Metronome, Versatile) use their RP curve instead.
    const curve = new Set(values).size > 1 ? values : s.RP;
    // Upstream only has placeholder numbers (1, 2, 3...) for Mew's skill; keep the app's.
    if (name === "Versatile" && s.RP[1] / s.RP[0] === 2) { skills[name] = old.mainSkills[name]; continue; }
    skills[name] = { description: s.description({ skillLevel: 1 }), maxLevel: s.maxLevel, RP: s.RP, valuesByLevel: values,
      relativeCurve: curve.map(v => Math.round((v / curve[0]) * 100) / 100), activations };
  }

  const species = {};
  for (const p of api.COMPLETE_POKEDEX) {
    if (species[p.displayName]) throw new Error("Duplicate species " + p.displayName);
    species[p.displayName] = {
      specialty: SPECIALTY[p.specialty], berry: title(p.berry.name), mainSkill: skillName(p.skill), type: title(p.berry.type),
      pokedexNumber: p.pokedexNumber, baseFrequency: p.frequency, ingredientPercent: p.ingredientPercentage, skillPercent: p.skillPercentage,
      carryLimitBase: p.carrySize, evolvesFrom: p.evolvesFrom ? api.COMPLETE_POKEDEX.find(x => x.name === p.evolvesFrom).displayName : null,
      remainingEvolutions: p.remainingEvolutions, sleepType: old.species[p.displayName]?.sleepType || null, ...(p.shinyLocked ? { shinyLocked: true } : {}), ingredient0: ings(p.ingredient0), ingredient30: ings(p.ingredient30), ingredient60: ings(p.ingredient60),
    };
  }
  const recipes = api.RECIPES.map(r => ({ name: r.displayName, type: r.type, value: r.value, valueMax: r.valueMax, bonusPercent: r.bonus, nrOfIngredients: r.nrOfIngredients, ingredients: ings(r.ingredients) }));
  const ingredients = api.ingredient.INGREDIENTS.map(i => ({ name: i.longName, value: i.value, taxedValue: i.taxedValue }));
  const berries = api.berry.BERRIES.map(b => ({ name: title(b.name), value: b.value, type: title(b.type) }));

  const STAT = { speed: "Speed of help", ingredient: "Ingredient finding", skill: "Main skill chance", energy: "Energy recovery", exp: "EXP gains" };
  const natures = Object.fromEntries(Object.values(api.nature?.NATURES || api.nature).filter(n => n?.positiveModifier)
    .map(n => [n.name, { buff: STAT[n.positiveModifier] || null, nerf: STAT[n.negativeModifier] || null }]));
  if (Object.keys(natures).length !== 25) throw new Error("Expected 25 natures");

  const list = (o, f) => Object.values(mergeMap(byName(o), byName(f)));
  const next = { ...old, meta: { ...old.meta, updated: new Date().toISOString().slice(0, 10) },
    natures: mergeMap(old.natures, natures), species: mergeMap(old.species, species), mainSkills: mergeMap(old.mainSkills, skills),
    recipes: list(old.recipes, recipes), ingredients: list(old.ingredients, ingredients), berries: list(old.berries, berries) };

  // Anything that vanished could break a saved roster, so stop and let a person decide.
  const problems = [];
  for (const k of ["species", "mainSkills", "recipes", "ingredients", "berries"]) {
    const names = x => Array.isArray(x) ? x.map(i => i.name) : Object.keys(x);
    const a = names(old[k]), b = names(next[k]);
    console.log(`${k}: ${a.length} -> ${b.length}`, b.filter(n => !a.includes(n)).join(", "));
    for (const n of a) if (!b.includes(n)) problems.push(`${k}: "${n}" is gone`);
  }
  for (const i of api.ISLANDS) {
    const b = i.berries.map(x => title(x.name)).sort().join();
    if (!old.islands[i.name]) problems.push(`new island "${i.name}" - add it to gameData.json by hand`);
    else if (b && b !== [...old.islands[i.name].berries].sort().join()) problems.push(`${i.name} berries changed to ${b}`);
  }
  for (const i of api.EXPERT_ISLANDS || []) if (!old.islands[i.name]) problems.push(`new island "${i.name}" - add it to gameData.json by hand`);
  const known = new Set([...next.ingredients.map(i => i.name), "Locked Ingredient"]);
  for (const [n, s] of Object.entries(next.species)) {
    if (!s.sleepType) console.warn(`${n} has no sleep type: add it to gameData.json by hand (Neroli's Lab doesn't have it)`);
    if (!next.mainSkills[s.mainSkill]) problems.push(`${n}: unknown skill ${s.mainSkill}`);
    if (!next.berries.some(b => b.name === s.berry)) problems.push(`${n}: unknown berry ${s.berry}`);
    for (const k of ["ingredient0", "ingredient30", "ingredient60"]) for (const i of s[k]) if (!known.has(i.ingredient)) problems.push(`${n}: unknown ingredient ${i.ingredient}`);
  }
  for (const [n, s] of Object.entries(next.mainSkills)) if (!s.relativeCurve.length || s.relativeCurve.some(v => !Number.isFinite(v))) problems.push(`${n}: bad skill curve`);
  if (problems.length) { console.error("\nNothing written:\n  " + problems.join("\n  ")); process.exit(1); }

  // Standard forms use their dex number as the sprite id; special forms fall back to an initial
  // unless someone adds an id by hand.
  const spriteFile = path.join(ROOT, "species-sprite-ids.json");
  const sprites = JSON.parse(fs.readFileSync(spriteFile, "utf-8"));
  for (const [n, s] of Object.entries(next.species)) if (!sprites[n]) { if (n.includes("(")) console.log("No sprite for", n); else sprites[n] = s.pokedexNumber; }

  if (dry) return console.log("\nDry run: nothing written.");
  for (const dir of [ROOT, path.join(ROOT, "public")]) {
    fs.writeFileSync(path.join(dir, "gameData.json"), JSON.stringify(next, null, 2) + os.EOL);
    fs.writeFileSync(path.join(dir, "species-sprite-ids.json"), JSON.stringify(sprites));
  }
  console.log("\nWrote gameData.json and species-sprite-ids.json. Now bump CACHE_NAME in sw.js and run the tests.");
})().catch(e => { console.error(e); process.exit(1); });
