// Pure scoring / team-building formulas, shared between the browser app (loaded as a
// plain <script> before app.jsx, exposing window.Formulas) and node --test (via
// require("./formulas.cjs")). Kept dependency-free (no React, no DOM) so it can be
// tested in isolation - this is the "critical path" module called out in the roadmap
// before any build-step work: freezes score-rounding behavior so it can't drift silently.
//
// NOTE: this file is byte-identical to formulas.js at the repo root (and public/formulas.js
// for the Vite scaffold). It only exists under .cjs so require() works unambiguously now that
// package.json sets "type": "module" for Vite - .js files there default to ESM, which node's
// CommonJS require() can't load synchronously. Browsers don't care about the extension, only
// the content, so formulas.js stays the one actually served. If you edit the logic here, copy
// the same change into formulas.js and public/formulas.js (or just re-run: cp formulas.cjs
// formulas.js && cp formulas.cjs public/formulas.js).
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Formulas = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Set once by the app after gameData.json loads. Every function below reads
  // through this rather than taking GAME as a parameter, matching the app's existing
  // "load once, read everywhere" pattern (see app.jsx's module-level GAME global).
  let GAME = null;
  function setGame(data) { GAME = data; }
  function getGame() { return GAME; }

  const TIER_SCORES  = { S: 5, A: 4, B: 3, C: 2, D: 1 };
  const SLOT_WEIGHTS = { 10: 1.5, 25: 1.25, 50: 1.0, 70: 0.75, 80: 0.5 };
  const SLOT_LEVELS  = [10, 25, 50, 70, 80];

  const getTier = n => (GAME?.subskills?.[n]?.tier) || "C";

  // A subskill slot is locked purely by the pokemon's CURRENT level. This is derived
  // at read time, never trusted from storage: the stored `locked` flag (still written
  // for backward compatibility) goes stale the moment a pokemon levels past a threshold.
  const isSubskillLocked = (pokemonLevel, slotLevel) => (parseInt(pokemonLevel) || 0) < slotLevel;

  // Whether a pokemon currently has a specific subskill unlocked (level-gated).
  function hasUnlockedSubskill(p, name) {
    return Object.entries(p.subskills || {}).some(
      ([slot, entry]) => entry?.name === name && !isSubskillLocked(p.level, parseInt(slot))
    );
  }

  function scoreSubskills(subskills, pokemonLevel) {
    let s = 0;
    for (const [slot, entry] of Object.entries(subskills || {})) {
      if (!entry || !entry.name) continue;
      if (isSubskillLocked(pokemonLevel, parseInt(slot))) continue;
      s += TIER_SCORES[getTier(entry.name)] * (SLOT_WEIGHTS[parseInt(slot)] || 1);
    }
    return Math.round(s * 10) / 10;
  }

  function freqToSecs(f) {
    if (typeof f === "number") return f;
    const m = String(f).match(/(\d+)\s*min[s]?\s*(\d+)?\s*sec[s]?/);
    if (m) return parseInt(m[1]) * 60 + (parseInt(m[2]) || 0);
    return 9999;
  }

  // Main skill contribution: relative curve value at the Pokemon's current skill
  // level, normalized against a baseline of 1.5 (a mid-tier lvl-1 skill) so it nudges
  // the score without overwhelming subskills/frequency.
  function scoreMainSkill(p) {
    const skillData = GAME?.mainSkills?.[p.mainSkill];
    if (!skillData) return 0;
    const lvl = Math.max(1, Math.min(p.mainSkillLevel || 1, skillData.maxLevel));
    const curveValue = skillData.relativeCurve[lvl - 1] || skillData.relativeCurve[0];
    return Math.round(((curveValue / 1.5) * 3) * 10) / 10; // scaled to ~0-7 range
  }

  // Nature modifiers, taken from nerolis-lab common/src/types/nature/nature.ts (not
  // guessed): +speed natures help at a x1.1 rate, -speed at x0.925 (the real game is
  // asymmetric), skill-chance natures are x1.2 / x0.8, ingredient-finding x1.2 / x0.8.
  // The energy/EXP axes aren't part of this score model, so natures touching only
  // those stay neutral here.
  //
  // `speed` is exposed for reference/UI display only - it must NOT be multiplied into
  // any helps/hour calculation. The frequency the player enters (p.frequency) is read
  // directly off the Pokemon's in-game info screen, which already reflects nature and
  // subskills (verified: a neutral nature like Serious shows unchanged speed because its
  // equal buff/nerf cancel out - that only means anything if nature is already applied
  // to what's displayed). Multiplying mods.speed into rate math on top of that
  // double-counts the nature bonus. Only mods.skill (main-skill chance) and mods.ing
  // (ingredient-finding) are separate stats not baked into the displayed frequency.
  // A mint cancels the nature's effect in-game while keeping its name.
  function natureMods(natureName, minted) {
    const n = (!minted && GAME?.natures?.[natureName]) || {};
    return {
      speed: n.buff === "Speed of help" ? 1.1 : n.nerf === "Speed of help" ? 0.925 : 1,
      skill: n.buff === "Main skill chance" ? 1.2 : n.nerf === "Main skill chance" ? 0.8 : 1,
      ing:   n.buff === "Ingredient finding" ? 1.2 : n.nerf === "Ingredient finding" ? 0.8 : 1,
    };
  }

  // Works out what importing a roster file would do. Scanner files list every Pokemon in
  // full, with _update naming the fields to change when it's already owned ([] = none), so
  // the same file fills an empty roster without reverting edits in an existing one.
  function planImport(roster, entries) {
    const owned = new Map(roster.map(p => [p.id, p]));
    const fields = p => p._update || Object.keys(p);
    const strip = ({ _update, _ownedOnly, ...p }) => p;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const changed = entries.filter(p => owned.has(p.id) && fields(p).some(k => !same(p[k], owned.get(p.id)[k])));
    const news = entries.filter(p => !owned.has(p.id) && !p._ownedOnly).map(strip); // _ownedOnly: a file that only completes what's there
    const patches = new Map(changed.map(p => [p.id, Object.fromEntries(fields(p).map(k => [k, p[k]]))]));
    return { news, changed, apply: (list, update) => [...list.map(p => update && patches.has(p.id) ? { ...p, ...patches.get(p.id) } : p), ...news] };
  }

  function totalScore(p) {
    const mods = natureMods(p.nature, p.minted);
    return scoreSubskills(p.subskills, p.level) * 2
         + (3600 / freqToSecs(p.frequency))
         + scoreMainSkill(p) * mods.skill;
  }

  // ── Team Builder v2: skill function classification ─────────────────────────
  // The raw main-skill score (scoreMainSkill) rates a skill by its GROWTH CURVE,
  // which made Charge Strength M Lv.7 (curve 7.79, steepest in the game) the "best"
  // skill in the game even though it contributes nothing to cooking. For team
  // building the skill's FUNCTION matters: what does firing it actually do for the
  // dish-first goal? Each of the 36 main skills in gameData maps to one function
  // class; the class weight scales the curve score on the team-context skill axis.
  // Weights are tuning constants - dish-first priority order agreed with Luis
  // (see docs/ROADMAP.md #2).
  const SKILL_FUNCTION_WEIGHTS = {
    cooking:  1.0,   // directly fills the pot: ingredients, pot size, extra-tasty
    sustain:  0.7,   // keeps the team helping: energy recovery/healing
    helper:   0.6,   // instant extra helps (berries+ingredients mixed)
    copy:     0.4,   // copies/randomizes another skill - sometimes cooking, sometimes not
    strength: 0.25,  // Snorlax strength only - real, but bottom of the dish-first order
    neutral:  0.1,   // shards/EXP/etc - no team value for this goal
  };
  const SKILL_FUNCTIONS = {
    "Ingredient Magnet S": "cooking",
    "Plus (Ingredient Magnet S)": "cooking",
    "Present (Ingredient Magnet S)": "cooking",
    "Ingredient Draw S": "cooking",
    "Hyper Cutter (Ingredient Draw S)": "cooking",
    "Super Luck (Ingredient Draw S)": "cooking",
    "Cooking Power-Up S": "cooking",
    "Minus (Cooking Power-Up S)": "cooking",
    "Cooking Assist S": "cooking",
    "Bulk Up (Cooking Assist S)": "cooking",
    "Tasty Chance S": "cooking",
    "Mystical Fire (Cooking Advance S)": "cooking",
    "Energy For Everyone S": "sustain",
    "Berry Juice (Energy For Everyone S)": "sustain",
    "Lunar Blessing (Energy For Everyone S)": "sustain",
    "Energizing Cheer S": "sustain",
    "Heal Pulse (Energizing Cheer S)": "sustain",
    "Nuzzle (Energizing Cheer S)": "sustain",
    "Charge Energy S": "sustain",
    "Moonlight (Charge Energy S)": "sustain",
    "Extra Helpful S": "helper",
    "Skillful Help S": "helper",
    "Helper Boost": "helper",
    "Metronome": "copy",
    "Skill Copy": "copy",
    "Mimic (Skill Copy)": "copy",
    "Transform (Skill Copy)": "copy",
    "Versatile": "copy",
    "Charge Strength S": "strength",
    "Charge Strength S Range": "strength",
    "Charge Strength M": "strength",
    "Bad Dreams (Charge Strength M)": "strength",
    "Stockpile (Charge Strength S)": "strength",
    "Berry Burst": "strength",
    "Disguise (Berry Burst)": "strength",
    "Draco Meteor (Berry Burst)": "strength",
    "Psystrike (Berry Zone)": "strength",
    "Dream Shard Magnet S": "neutral",
    "Dream Shard Magnet S Range": "neutral",
    "Aura Sphere (Dream Shard Magnet S)": "neutral",
  };
  function skillFunction(skillName) { return SKILL_FUNCTIONS[skillName] || "neutral"; }

  // Skill Trigger S/M subskill bonuses: community-established (Neroli's Lab
  // common/src/types/subskill/subskills.ts SKILL_TRIGGER_S/M.amount), same additive
  // shape as INGREDIENT_FINDER_BONUS - M +36%, S +18%, stacking additively.
  const SKILL_TRIGGER_BONUS = { "Skill Trigger M": 0.36, "Skill Trigger S": 0.18 };

  // Expected main-skill activations/hour: species base skillPercent x nature x
  // (1 + Skill Trigger subskill bonuses), applied per help. Mirrors Neroli's Lab
  // calculateSkillPercentage - deliberately NOT modeling the "pity proc" mechanic
  // (a guaranteed trigger every N helps for skill specialists), which would raise
  // this estimate further for low-skillPercent skill mons; treat this as a
  // conservative floor for team building, not the exact expected value.
  function skillActivationRate(p) {
    const sp = GAME.species[p.species];
    if (!sp) return 0;
    const mods = natureMods(p.nature, p.minted);
    const helpsPerHour = 3600 / freqToSecs(p.frequency);
    let triggerBonus = 0;
    for (const [slot, entry] of Object.entries(p.subskills || {})) {
      if (!entry || !entry.name || isSubskillLocked(p.level, parseInt(slot))) continue;
      triggerBonus += SKILL_TRIGGER_BONUS[entry.name] || 0;
    }
    const skillChance = ((sp.skillPercent || 0) / 100) * (1 + triggerBonus) * mods.skill;
    return helpsPerHour * skillChance;
  }

  // Function-weighted skill value for team building, in real per-hour units:
  // activations/hour (skillActivationRate) x the skill's curve-normalized
  // per-activation value (scoreMainSkill) x how much that function matters for
  // the dish-first goal. A skill that fires often on a fast, high-skillPercent
  // mon now genuinely outranks the same skill on a slow, low-skillPercent one -
  // previously this only compared curve position, so two mons with the identical
  // main skill scored identically regardless of how often either actually fired.
  function cookingSkillScore(p) {
    const w = SKILL_FUNCTION_WEIGHTS[skillFunction(p.mainSkill)];
    return Math.round(skillActivationRate(p) * scoreMainSkill(p) * w * 10) / 10;
  }

  // ── Team Builder v2: ingredient production-rate model ──────────────────────
  // Ingredient Finder subskill bonuses: community-established multipliers used by
  // Neroli's Lab and every public calculator (M +36%, S +18%, stacking additively).
  const INGREDIENT_FINDER_BONUS = { "Ingredient Finder M": 0.36, "Ingredient Finder S": 0.18 };

  // A pokemon's unlocked ingredient slots as expectation-friendly option lists.
  // Base slot is always active; Lv.30/Lv.60 slots only once reached. A known roll
  // narrows the slot to that one option (its amounts still come from species data);
  // unknown rolls keep every option the species can roll there, each equally likely.
  function activeIngredientSlots(p) {
    const sp = GAME.species[p.species];
    if (!sp) return [];
    const lvl = parseInt(p.level) || 0;
    const slots = [{ options: sp.ingredient0 }];
    if (lvl >= 30) {
      const known = p.ingredients?.["30"];
      slots.push({ options: known ? sp.ingredient30.filter(i => i.ingredient === known) : sp.ingredient30 });
    }
    if (lvl >= 60) {
      const known = p.ingredients?.["60"];
      slots.push({ options: known ? sp.ingredient60.filter(i => i.ingredient === known) : sp.ingredient60 });
    }
    return slots.filter(s => s.options.length > 0);
  }

  // Estimated units/hour of NEEDED ingredients this pokemon produces for a recipe.
  // Model (an estimate, not a simulation): each help procs ingredients with chance
  // ingredientPercent x nature x (1 + Ingredient Finder bonuses); a proc draws one
  // unlocked slot uniformly and yields that slot's amount of that slot's ingredient.
  // Frequency is the mon's measured in-game value, so BOTH Helping Speed subskills
  // AND nature's speed effect are already baked in - do not reapply mods.speed here
  // (see natureMods' comment for why).
  // With no neededSet, rates ALL ingredient production (general throughput).
  //
  // Chance a help proc is an INGREDIENT proc rather than a berry proc - the two are
  // mutually exclusive per help (Neroli's Lab calculateIngredientPercentage): species
  // base% x nature x (1 + Ingredient Finder subskill bonuses).
  function ingredientChance(p) {
    const sp = GAME.species[p.species];
    if (!sp) return 0;
    const mods = natureMods(p.nature, p.minted);
    let finderBonus = 0;
    for (const [slot, entry] of Object.entries(p.subskills || {})) {
      if (!entry || !entry.name || isSubskillLocked(p.level, parseInt(slot))) continue;
      finderBonus += INGREDIENT_FINDER_BONUS[entry.name] || 0;
    }
    return ((sp.ingredientPercent || 0) / 100) * mods.ing * (1 + finderBonus);
  }

  function ingredientRate(p, neededSet) {
    const sp = GAME.species[p.species];
    if (!sp) return 0;
    const helpsPerHour = 3600 / freqToSecs(p.frequency);
    const ingChance = ingredientChance(p);
    const slots = activeIngredientSlots(p);
    if (slots.length === 0) return 0;
    // Expected needed-units per ingredient proc: uniform slot pick, then uniform
    // option pick within an unknown slot.
    let expectedPerProc = 0;
    for (const slot of slots) {
      let slotExpect = 0;
      for (const opt of slot.options) {
        if (!neededSet || neededSet.has(opt.ingredient)) slotExpect += opt.amount;
      }
      expectedPerProc += (slotExpect / slot.options.length) / slots.length;
    }
    return Math.round(helpsPerHour * ingChance * expectedPerProc * 100) / 100;
  }

  // Level-gated ingredient pool for a specific pokemon. Slot 1 is always the species'
  // base ingredient (never stored - derived, like subskill locks). Slots 2/3 only exist
  // once the pokemon reaches Lv.30/Lv.60; when the individual's actual roll for a slot
  // is known (p.ingredients["30"]/["60"]) only that ingredient counts, otherwise every
  // option the species can roll there is assumed possible.
  function individualIngredientPool(p) {
    const sp = GAME.species[p.species];
    if (!sp) return new Set();
    const pool = new Set(sp.ingredient0.map(i => i.ingredient));
    const lvl = parseInt(p.level) || 0;
    if (lvl >= 30) {
      const chosen = p.ingredients?.["30"];
      (chosen ? [chosen] : sp.ingredient30.map(i => i.ingredient)).forEach(i => pool.add(i));
    }
    if (lvl >= 60) {
      const chosen = p.ingredients?.["60"];
      (chosen ? [chosen] : sp.ingredient60.map(i => i.ingredient)).forEach(i => pool.add(i));
    }
    return pool;
  }

  function expertBerryTier(p, expertSettings) {
    if (!expertSettings) return "none";
    if (p.berry === expertSettings.mainBerry) return "main";
    if (expertSettings.subBerries.includes(p.berry)) return "sub";
    return "none";
  }

  const EXPERT_BONUS_LABELS = { ingredient: "Ingredients", berry: "Berries", skill: "Skills" };

  // ── Team Builder v3: Helper Boost team synergy ──────────────────────────────
  // Raikou/Entei/Suicune's shared main skill: each activation instantly grants
  // the whole team a burst of free helps, scaling with the skill level AND how
  // many OTHER team members share the carrier's type (Electric/Fire/Water
  // respectively - any Pokemon of that type counts, not just legendaries).
  // Table sourced from Serebii's Helper Boost page - indexed [skillLevel][matchCount-1].
  const HELPER_BOOST_SKILL_NAME = "Helper Boost";
  const HELPER_BOOST_TABLE = {
    1: [2, 2, 3, 4, 6],
    2: [3, 3, 4, 5, 7],
    3: [3, 3, 5, 6, 8],
    4: [4, 4, 6, 7, 9],
    5: [4, 5, 7, 8, 10],
    6: [5, 6, 8, 9, 11],
  };
  function helperBoostHelpsPerActivation(carrier, team) {
    const carrierType = GAME.species[carrier.species]?.type;
    const matchCount = team.filter(m => GAME.species[m.species]?.type === carrierType).length;
    const lvl = Math.min(6, Math.max(1, carrier.mainSkillLevel || 1));
    const idx = Math.min(5, Math.max(1, matchCount)) - 1;
    return { carrierType, matchCount, helpsPerActivation: HELPER_BOOST_TABLE[lvl][idx] };
  }

  // ── Team Builder v2: berry production-rate model ────────────────────────────
  // Berry Finding S: flat +1 berry per help (Neroli's Lab subskills.ts
  // BERRY_FINDING_S.amount), on top of the specialty-driven base count.
  const BERRY_FINDING_S_BONUS = 1;

  // Berries per help proc: Berries/All specialties find 2, everyone else finds 1
  // (Neroli's Lab calculateNrOfBerriesPerDrop), +1 more with Berry Finding S.
  function berriesPerDrop(p) {
    let n = (p.specialty === "Berries" || p.specialty === "All") ? 2 : 1;
    for (const [slot, entry] of Object.entries(p.subskills || {})) {
      if (!entry || !entry.name || isSubskillLocked(p.level, parseInt(slot))) continue;
      if (entry.name === "Berry Finding S") n += BERRY_FINDING_S_BONUS;
    }
    return n;
  }

  // A single berry's Snorlax-strength value at a given helper level. Berries do
  // NOT have a fixed value - they scale with the producing Pokemon's level via
  // whichever is larger of a linear or a compounding curve (Neroli's Lab
  // rp-utils/rp.ts berryFactor - not guessed, this is the exact in-game formula).
  function berryValueAtLevel(baseValue, level) {
    const lvl = parseInt(level) || 1;
    return Math.max(baseValue + lvl - 1, Math.round(Math.pow(1.025, lvl - 1) * baseValue));
  }

  // Real Snorlax-strength units/hour this pokemon contributes via its OWN berry
  // (favorite-berry doubling is layered on top by the caller, since "favorite"
  // depends on the island/week, not the pokemon). A help proc is either an
  // ingredient proc or a berry proc, never both (see ingredientChance) - so berry
  // throughput scales with (1 - ingredientChance), not with helpsPerHour alone.
  function berryRate(p) {
    const sp = GAME.species[p.species];
    const berryData = GAME?.berries?.find(b => b.name === p.berry);
    if (!sp || !berryData) return 0;
    const helpsPerHour = 3600 / freqToSecs(p.frequency);
    const berryChance = 1 - ingredientChance(p);
    const value = berryValueAtLevel(berryData.value, p.level) * berriesPerDrop(p);
    return Math.round(helpsPerHour * berryChance * value * 100) / 100;
  }

  // ── Team Builder v2 (see docs/ROADMAP.md #2, agreed 2026-07-08) ─────────────
  // No reserved specialty slots. Each candidate is scored on four weighted axes
  // (dish production > cooking-support skills > berry match > meta tier, plus a
  // small "base quality" background term), and 5 picks are made greedily with
  // MARGINAL dish value: every pick decrements the recipe's remaining ingredient
  // demand, so a redundant producer of already-covered ingredients loses value and
  // coverage wins. Any specialty can take any seat.
  //
  // All tuning lives here. Axis raw ranges differ (dish ~0-2.5 units/hr; skills
  // ~0-2 real activations/hr x curve value x function weight - skills fire rarely,
  // most mons sit under 0.5; berry ~35-270 real Snorlax-strength units/hr, up to
  // ~540 for a maxed favorite-berry specialist; base ~0-45; meta 0-4), so the
  // weights both scale and rank:
  // ── Production power (Compare) ─────────────────────────────────────────────
  // The game's own RP formula (Neroli's Lab rp.ts), which reproduces the RP shown in-game.
  // Compare uses it WITHOUT the bonuses for subskills that don't help a team (Sleep EXP,
  // Research EXP, Dream Shard, Inventory), since those inflate RP by up to 22% each.
  const ING_GROWTH = [1,1.003,1.007,1.011,1.016,1.021,1.027,1.033,1.039,1.046,1.053,1.061,1.069,1.077,1.085,1.094,1.104,1.114,1.124,1.134,1.145,1.156,1.168,1.18,1.192,1.205,1.218,1.231,1.245,1.259,1.274,1.288,1.303,1.319,1.335,1.351,1.368,1.385,1.402,1.42,1.439,1.457,1.477,1.496,1.517,1.537,1.558,1.58,1.602,1.625,1.648,1.671,1.696,1.72,1.745,1.771,1.798,1.824,1.852,1.88,1.927,1.975,2.024,2.075,2.127,2.18,2.235,2.29,2.348,2.406]; // by level, from 1
  const TEAM_SUBSKILLS = { "Helping Bonus": 0.221, "Energy Recovery Bonus": 0.221 };
  const OTHER_SUBSKILLS = { "Sleep EXP Bonus": 0.221, "Research EXP Bonus": 0.221, "Dream Shard Bonus": 0.221, "Inventory Up S": 0.071, "Inventory Up M": 0.139, "Inventory Up L": 0.181 };
  const floorTo = (x, d) => Math.floor(x * 10 ** d + 1e-7) / 10 ** d;

  // How much faster a sleep ribbon makes it, by evolutions left: without one, then with each of the two that change it
  const ribbonSpeeds = left => left > 1 ? [1, 0.89, 0.75] : left === 1 ? [1, 0.95, 0.88] : [1, 1, 1];
  const ribbonStep = (actual, left) => left > 0 ? Math.max(0, ribbonSpeeds(left).findIndex(r => Math.abs(r - actual) < 0.02)) : 0;

  // opts: level / skillLevel / minted / subskills override the Pokemon's own; fullRP adds OTHER_SUBSKILLS back.
  function production(p, opts = {}) {
    const sp = GAME?.species?.[p.species];
    if (!sp) return null;
    const level = opts.level || p.level || 1;
    const nat = ((opts.minted ?? p.minted) ? null : GAME.natures?.[p.nature]) || {};
    const mod = (n, stat, up, down) => n.buff === stat ? up : n.nerf === stat ? down : 1;
    const subsAt = (lv, from = p.subskills) => SLOT_LEVELS.filter(s => s <= lv).map(s => from?.[s]?.name).filter(Boolean);
    const subs = subsAt(level, opts.subskills);
    const sumOf = (names, table) => names.reduce((t, n) => t + (table[n] || 0), 0);
    const pace = (lv, n, names) => (1 - 0.002 * (lv - 1)) * mod(n, "Speed of help", 0.9, 1.075)
      * Math.max(0.65, 1 - sumOf(names, { "Helping Speed M": 0.14, "Helping Speed S": 0.07 }));

    // Sleep ribbons speed up Pokemon that can still evolve; infer it from the shown frequency.
    const ribbon = ribbonSpeeds(sp.remainingEvolutions)[ribbonStep(freqToSecs(p.frequency) / (sp.baseFrequency * pace(p.level || 1, (p.minted ? null : GAME.natures?.[p.nature]) || {}, subsAt(p.level || 1))), sp.remainingEvolutions)];
    const help = 5 * floorTo(3600 / (sp.baseFrequency * floorTo(pace(level, nat, subs) * ribbon, 4)), 2);
    const ingChance = floorTo(sp.ingredientPercent / 100 * mod(nat, "Ingredient finding", 1.2, 0.8) * (1 + sumOf(subs, INGREDIENT_FINDER_BONUS)), 4);
    const skillChance = floorTo(sp.skillPercent / 100 * (1 + sumOf(subs, SKILL_TRIGGER_BONUS)) * mod(nat, "Main skill chance", 1.2, 0.8), 4);

    // Each unlocked ingredient slot counts equally; an unknown roll counts as the average option.
    const worth = i => i.amount * (GAME.ingredients.find(x => x.name === i.ingredient)?.value || 0);
    const slotWorth = (options, rolled) => {
      const real = options.filter(o => o.amount > 0), hit = real.find(o => o.ingredient === rolled);
      return hit ? worth(hit) : real.length ? real.reduce((t, o) => t + worth(o), 0) / real.length : 0;
    };
    const slots = [slotWorth(sp.ingredient0, p.ingredients?.[0])];
    if (level >= 30) slots.push(slotWorth(sp.ingredient30, p.ingredients?.[30]));
    if (level >= 60) slots.push(slotWorth(sp.ingredient60, p.ingredients?.[60]));
    const ingWorth = Math.floor(slots.reduce((t, v) => t + v, 0) / slots.length);

    const berryBase = GAME.berries.find(b => b.name === sp.berry)?.value || 0;
    const berryWorth = berriesPerDrop({ ...p, level }) * Math.max(berryBase + level - 1, Math.round(1.025 ** (level - 1) * berryBase));
    const skill = GAME.mainSkills?.[p.mainSkill] || GAME.mainSkills?.[sp.mainSkill];
    const skillLevel = Math.max(1, Math.min(opts.skillLevel || p.mainSkillLevel || 1, skill?.maxLevel || 1));

    const bonus = floorTo(mod(nat, "Energy recovery", 1.08, 0.92) * (1 + sumOf(subs, TEAM_SUBSKILLS) + (opts.fullRP ? sumOf(subs, OTHER_SUBSKILLS) : 0)), 2);
    const part = x => floorTo(x, 2) * bonus;
    const out = {
      berries: part(help * (1 - ingChance) * berryWorth),
      ingredients: part(help * ingChance * ingWorth * ING_GROWTH[Math.min(level, ING_GROWTH.length) - 1]),
      skill: part(help * skillChance * (skill?.RP?.[skillLevel - 1] || 0)),
    };
    return { ...out, total: out.berries + out.ingredients + out.skill, level, skillLevel };
  }

  // Ranks candidates by production. target "now", or a level everyone is projected to with
  // their main skill maxed, so the one with more invested already doesn't win by default.
  function rankProduction(list, target) {
    const opts = p => target === "now" ? {} : { level: Math.max(p.level, target), skillLevel: 99 };
    return list.map(p => {
      const power = production(p, opts(p)) || { berries: 0, ingredients: 0, skill: 0, total: 0 };
      const mint = p.minted ? null : production(p, { ...opts(p), minted: true });
      return { pokemon: p, power, mintTotal: mint && mint.total > power.total ? mint.total : null };
    }).sort((a, b) => b.power.total - a.power.total);
  }

  // ── Seeds and mints ────────────────────────────────────────────────────────
  // What a Sub Skill Seed turns each sub skill into. The seed picks at random among the unlocked
  // ones it can improve, and skips those whose better version the Pokemon already has.
  const SEED_UPGRADES = { "Helping Speed S": "Helping Speed M", "Ingredient Finder S": "Ingredient Finder M", "Skill Trigger S": "Skill Trigger M",
    "Skill Level Up S": "Skill Level Up M", "Inventory Up S": "Inventory Up M", "Inventory Up M": "Inventory Up L" };

  // What one seed or mint would add to a Pokemon's Power, or null if it can't use it or gains nothing.
  // item: "main", "sub" or "mint"
  function itemGain(p, item) {
    const sp = GAME?.species?.[p.species], now = production(p);
    if (!now) return null;
    const result = (after, more) => after.total > now.total ? { pokemon: p, before: now.total, after: after.total, gain: after.total - now.total, ...more } : null;
    const skill = GAME.mainSkills?.[p.mainSkill] || GAME.mainSkills?.[sp.mainSkill], max = skill?.maxLevel || 1;

    if (item === "mint") return p.minted || !p.nature ? null : result(production(p, { minted: true }));
    if (item === "main") {
      // Evolving raises the main skill one level each time, so those levels don't need a seed
      const seeds = max - (sp.remainingEvolutions || 0) - now.skillLevel;
      if (seeds < 1) return null;
      // Same for a Skill Level Up still to unlock, if there won't be room for both
      const free = SLOT_LEVELS.map(s => ({ slot: s, name: p.subskills?.[s]?.name })).find(s => s.slot > p.level && /^Skill Level Up/.test(s.name || ""));
      const wait = free && seeds <= (free.name.endsWith("M") ? 2 : 1) ? free : undefined;
      return result(production(p, { skillLevel: now.skillLevel + 1 }), { from: now.skillLevel, to: now.skillLevel + 1, seeds, wait,
        full: production(p, { skillLevel: now.skillLevel + seeds }).total - now.total });
    }
    const names = SLOT_LEVELS.map(s => p.subskills?.[s]?.name);
    const able = SLOT_LEVELS.filter(s => { const next = SEED_UPGRADES[p.subskills?.[s]?.name]; return next && !names.includes(next); });
    const open = able.filter(s => s <= p.level);
    if (!open.length) return null;
    const changes = open.map(s => {
      const from = p.subskills[s].name, to = SEED_UPGRADES[from];
      const after = production(p, { subskills: { ...p.subskills, [s]: { name: to } }, skillLevel: Math.min(max, now.skillLevel + (from === "Skill Level Up S" ? 1 : 0)) });
      return { slot: s, from, to, gain: after.total - now.total };
    });
    const gain = changes.reduce((t, c) => t + c.gain, 0) / changes.length; // what to expect on average
    const next = able.find(s => s > p.level); // once it unlocks, it could take the seed instead
    return result({ total: now.total + gain }, { changes, next: next && { slot: next, name: p.subskills[next].name } });
  }

  // Where an item helps most. Only Pokemon that end up among the strongest quarter of their
  // specialty (at least ten) are offered: a big jump on someone who never plays is wasted.
  function rankItem(roster, item) {
    const power = new Map(roster.map(p => [p, production(p)?.total || 0]));
    const bar = {};
    for (const kind of new Set(roster.map(p => p.specialty))) {
      const all = roster.filter(p => p.specialty === kind).map(p => power.get(p)).sort((a, b) => b - a);
      bar[kind] = all[Math.min(all.length, Math.max(10, Math.ceil(all.length / 4))) - 1];
    }
    return roster.map(p => itemGain(p, item)).filter(r => r && r.after >= bar[r.pokemon.specialty]).sort((a, b) => b.gain - a.gain);
  }

  const TEAM_AXIS_WEIGHTS = {
    dish:   12,   // units/hr of needed ingredients (marginal vs remaining demand)
    skills: 8,    // function-weighted activations/hr x per-activation value (cookingSkillScore)
    // Berry axis gets two weights, not one: berry strength/hour is now real Snorlax-
    // strength units (35-540), which would swamp every other axis at a single
    // "tiebreak-sized" weight. When a recipe is selected, dish-first stays the
    // agreed priority (docs/ROADMAP.md #2) and berries are a minor nudge; with no
    // recipe selected (general roster building, or a berry-focused week), berries
    // are the point and get to actually dominate. See axisBreakdown for the switch.
    berryWhenDish:   0.03,
    berryWhenNoDish: 0.15,
    base:   0.15, // general quality floor: subskills + helps/hr keep seats sane when other axes tie
    meta:   0.4,  // community tier (GAME.metaTiers, optional) - light tiebreak only
  };
  // Nominal daytime helping hours a pick "contributes" before the next cook - only
  // used to decay remaining demand between greedy picks (bigger = fewer mons needed
  // per ingredient before it counts as covered).
  const DEMAND_WINDOW_HOURS = 8;
  // Repeated same-function skills (e.g. two Energy For Everyone) are worth less
  // each time: multiplier applied once per already-picked mon sharing the function.
  const SKILL_STACK_DECAY = 0.6;
  const META_TIER_SCORES = { S: 4, A: 3, B: 2, C: 1 };

  // Per-ingredient expected units/hour, same model as ingredientRate but broken out
  // by ingredient so buildTeam can track marginal coverage per recipe line.
  function ingredientRatesByName(p) {
    const sp = GAME.species[p.species];
    if (!sp) return {};
    const helpsPerHour = 3600 / freqToSecs(p.frequency);
    const ingChance = ingredientChance(p);
    const slots = activeIngredientSlots(p);
    const rates = {};
    for (const slot of slots) {
      for (const opt of slot.options) {
        const perHour = helpsPerHour * ingChance * (opt.amount / slot.options.length) / slots.length;
        rates[opt.ingredient] = (rates[opt.ingredient] || 0) + perHour;
      }
    }
    return rates;
  }

  function buildTeam(roster, islandName, recipeName, expertSettings) {
    const island = GAME.islands[islandName];
    const acceptsAll = island.berries.includes("all");
    const berryMatch = p => acceptsAll || island.berries.includes(p.berry);

    const recipe = recipeName ? GAME.recipes.find(r => r.name === recipeName) : null;
    const requiredIngredients = recipe ? new Set(recipe.ingredients.map(i => i.ingredient)) : null;

    const isExpert = island.expert && expertSettings;

    // Regular Greengrass Isle also draws 3 favorite berries each week (1 main + 2
    // sub, same draw shape as Expert Mode) but with NO random bonus category and NO
    // help-frequency change - a favorite berry just doubles its own base value/
    // strength when produced. Distinct from isExpert: it never touches expertFreqMult.
    const isWeeklyFavorite = !!(island.weeklyBerries && expertSettings && expertSettings.favoriteBerries);

    // Expert-mode favored berries change help frequency (main 0.9x / sub 1.0x /
    // none 1.15x), which scales BOTH dish production and general output.
    function expertFreqMult(p) {
      if (!isExpert) return 1;
      const tier = expertBerryTier(p, expertSettings);
      return tier === "main" ? 1/0.9 : tier === "sub" ? 1 : 1/1.15;
    }

    // Fixed-berry islands (Cyan Beach, Taupe Hollow, etc.) never rotate their 3-berry
    // list - that list IS the standing favorite set (community-confirmed: only
    // Greengrass draws a genuinely new favorite set each week), so any accepted berry
    // there gets the same universal favorite-berry doubling Greengrass/Expert give.
    const isFixedFavoriteIsland = !acceptsAll && !island.weeklyBerries;

    // Real Snorlax-strength units/hour from this pokemon's own berry. The universal
    // "favorite berry doubles its value" rule (community-confirmed) applies to EVERY
    // favorite tier alike - main, sub, fixed-island, or weekly-drawn - so main/sub
    // are differentiated only by expertFreqMult (frequency) and the bonus-specialty
    // nudge below, not by value.
    function berryAxis(p) {
      if (isExpert) {
        const tier = expertBerryTier(p, expertSettings);
        if (tier === "none") return 0;
        let rate = berryRate(p) * expertFreqMult(p) * 2;
        // This week's random bonus category rewards favored-berry members of that
        // specialty further. The community hasn't published the exact magnitude for
        // this bonus, so this multiplier is an estimate (unlike the rest of this
        // axis, which is sourced) - light nudge only, not load-bearing.
        if (expertSettings.randomBonus === p.specialty.toLowerCase().replace(/s$/, "")) rate *= 1.25;
        return rate;
      }
      if (!berryMatch(p)) return 0;
      const rate = berryRate(p);
      const weeklyFavoriteMatch = isWeeklyFavorite && expertSettings.favoriteBerries.includes(p.berry);
      return (isFixedFavoriteIsland || weeklyFavoriteMatch) ? rate * 2 : rate;
    }

    function metaAxis(p) {
      const tier = GAME.metaTiers?.[p.species];
      return META_TIER_SCORES[tier] || 0;
    }

    // General quality floor: subskills + output tempo only. The main skill is
    // deliberately NOT included here - it already has its own axis, and counting it
    // twice let a steep strength curve leak back in through the base term.
    function baseAxis(p) {
      return scoreSubskills(p.subskills, p.level) * 2
           + (3600 / freqToSecs(p.frequency)) * expertFreqMult(p);
    }

    // Remaining demand per recipe ingredient, decremented after each pick so the
    // next candidate is valued against what's still missing (greedy-marginal).
    const originalDemand = {};
    const remainingDemand = {};
    if (recipe) recipe.ingredients.forEach(i => { originalDemand[i.ingredient] = i.amount; remainingDemand[i.ingredient] = i.amount; });

    function dishAxis(p, rates) {
      if (!recipe) {
        // No specific dish: reward general ingredient throughput at half strength so
        // island/berry context still matters on a plain build.
        return ingredientRate(p) * expertFreqMult(p) * 0.5;
      }
      let v = 0;
      for (const [ing, rate] of Object.entries(rates)) {
        if (!(ing in remainingDemand)) continue;
        v += rate * (remainingDemand[ing] / originalDemand[ing]);
      }
      return v * expertFreqMult(p);
    }

    const skillFnCounts = {}; // picked-so-far count per skill function, for stacking decay

    function skillsAxis(p) {
      const fn = skillFunction(p.mainSkill);
      const decay = Math.pow(SKILL_STACK_DECAY, skillFnCounts[fn] || 0);
      return cookingSkillScore(p) * decay;
    }

    // Rates depend only on the pokemon (not the recipe or picks) - compute once per
    // build. Matters most for bestAchievableDish, which runs buildTeam per recipe.
    const ratesById = new Map(roster.map(p => [p.id, ingredientRatesByName(p)]));

    function axisBreakdown(p) {
      const rates = ratesById.get(p.id);
      const dish = dishAxis(p, rates) * TEAM_AXIS_WEIGHTS.dish;
      const skills = skillsAxis(p) * TEAM_AXIS_WEIGHTS.skills;
      const berry = berryAxis(p) * (recipe ? TEAM_AXIS_WEIGHTS.berryWhenDish : TEAM_AXIS_WEIGHTS.berryWhenNoDish);
      const base = baseAxis(p) * TEAM_AXIS_WEIGHTS.base;
      const meta = metaAxis(p) * TEAM_AXIS_WEIGHTS.meta;
      return { dish, skills, berry, base, meta, total: dish + skills + berry + base + meta, rates };
    }

    function roleFor(p, b) {
      const top = Math.max(b.dish, b.skills, b.berry);
      if (top <= 0.5) return "Best available";
      if (b.dish === top) return recipe ? "Dish engine" : "Ingredients";
      if (b.skills === top) return "Cooking support";
      if (isExpert) {
        const tier = expertBerryTier(p, expertSettings);
        if (tier === "main") return "Berries (main favorite)";
        if (tier === "sub") return "Berries (sub favorite)";
      }
      if (isWeeklyFavorite && expertSettings.favoriteBerries.includes(p.berry)) return "Berries (favorite)";
      return "Berries (island)";
    }

    function reasonFor(p, b) {
      const parts = [];
      if (b.dish > 0.5) {
        const needed = recipe
          ? Object.entries(b.rates).filter(([ing]) => ing in remainingDemand).map(([ing, r]) => `${ing} ~${Math.round(r*10)/10}/hr`).join(", ")
          : `~${ingredientRate(p)}/hr total ingredients`;
        parts.push(`dish +${Math.round(b.dish*10)/10} (${needed})`);
      }
      if (b.skills > 0.5) parts.push(`skills +${Math.round(b.skills*10)/10} (${p.mainSkill} · ${skillFunction(p.mainSkill)})`);
      if (b.berry > 0.5) parts.push(`berry +${Math.round(b.berry*10)/10}`);
      if (b.meta > 0.5) parts.push(`meta +${Math.round(b.meta*10)/10}`);
      return parts.length ? parts.join(" · ") : "Best remaining overall quality";
    }

    const team = [];
    const used = new Set();

    // A needed ingredient with NO producer on the team yet makes the dish
    // literally uncookable, no matter how large every other axis gets - that's
    // categorically worse than any amount of berry/skill value, so it can't be
    // left to plain score comparison (a real-unit berry axis can otherwise be
    // large enough to outscore a weak-but-sole ingredient producer; see the
    // 2026-07-18 bugfix in docs/ROADMAP.md). While any required ingredient is
    // still at its full original demand (nobody picked so far produces any of
    // it), each pick is restricted to candidates who can supply one of those
    // - guaranteeing every producible ingredient gets covered before the
    // normal marginal-value ranking optimizes the remaining seats.
    while (team.length < 5) {
      let candidatePool = roster.filter(p => !used.has(p.id));
      if (recipe) {
        const uncovered = Object.keys(remainingDemand).filter(ing => remainingDemand[ing] === originalDemand[ing]);
        if (uncovered.length > 0) {
          const coverageCandidates = candidatePool.filter(p => {
            const rates = ratesById.get(p.id);
            return uncovered.some(ing => (rates[ing] || 0) > 0);
          });
          if (coverageCandidates.length > 0) candidatePool = coverageCandidates;
        }
      }
      let best = null, bestBreakdown = null;
      for (const p of candidatePool) {
        const b = axisBreakdown(p);
        if (!best || b.total > bestBreakdown.total) { best = p; bestBreakdown = b; }
      }
      if (!best) break;
      used.add(best.id);
      team.push({ ...best, role: roleFor(best, bestBreakdown), pickReason: reasonFor(best, bestBreakdown) });
      // Marginal updates: this pick's expected production eats remaining demand,
      // and its skill function makes repeats of the same function worth less.
      if (recipe) {
        for (const [ing, rate] of Object.entries(bestBreakdown.rates)) {
          if (ing in remainingDemand) {
            remainingDemand[ing] = Math.max(0, remainingDemand[ing] - rate * expertFreqMult(best) * DEMAND_WINDOW_HOURS);
          }
        }
      }
      const fn = skillFunction(best.mainSkill);
      skillFnCounts[fn] = (skillFnCounts[fn] || 0) + 1;
    }

    // ── Team Builder v3: Helper Boost synergy bonus + swap-improvement pass ────
    // Helper Boost's value depends on OTHER teammates' types, which the greedy
    // loop above can't see while picking (it only knows what's already been
    // picked, not what comes after). A bounded local search fixes this: it
    // re-evaluates whole 5-member sets (reusing the exact same dish/skills/berry
    // math, just replayed against a fresh local demand/decay state instead of
    // the greedy loop's live one) and keeps any single-seat swap that raises the
    // team's total. This is the only place synergy actually influences WHICH
    // Pokemon get picked - Bad Dreams/Lunar Blessing/Helping Bonus are surfaced
    // as strategy tips instead (see below), not scored, since their real-game
    // magnitude needs an energy model this codebase doesn't have yet.
    //
    // The extra helps/hour Helper Boost grants are distributed evenly across the
    // team (the game doesn't publish which teammate "gets" which help, so this
    // is a documented assumption) and converted into each member's own
    // dish/skills/berry axis scale by growing it in proportion to how much that
    // member's OWN helps/hour would increase - this avoids inventing a
    // cross-unit conversion constant between "extra helps" and axis points.
    function helperBoostAxisBonus(members) {
      const carriers = members.filter(p => p.mainSkill === HELPER_BOOST_SKILL_NAME);
      if (carriers.length === 0) return 0;
      let totalExtraHelpsPerHour = 0;
      for (const carrier of carriers) {
        const { helpsPerActivation } = helperBoostHelpsPerActivation(carrier, members);
        totalExtraHelpsPerHour += skillActivationRate(carrier) * helpsPerActivation;
      }
      if (totalExtraHelpsPerHour <= 0) return 0;
      const perMemberExtra = totalExtraHelpsPerHour / members.length;
      let bonus = 0;
      for (const p of members) {
        const ownHelpsPerHour = 3600 / freqToSecs(p.frequency);
        if (ownHelpsPerHour <= 0) continue;
        const growthRatio = perMemberExtra / ownHelpsPerHour;
        const genericDish = (recipe ? ingredientRate(p, requiredIngredients) : ingredientRate(p)) * expertFreqMult(p) * TEAM_AXIS_WEIGHTS.dish * 0.5;
        const genericBerry = berryAxis(p) * (recipe ? TEAM_AXIS_WEIGHTS.berryWhenDish : TEAM_AXIS_WEIGHTS.berryWhenNoDish);
        const genericSkills = cookingSkillScore(p) * TEAM_AXIS_WEIGHTS.skills;
        bonus += (genericDish + genericBerry + genericSkills) * growthRatio;
      }
      return bonus;
    }

    // Evaluates an arbitrary 5-member set from scratch (its own local demand/
    // decay state - never touches the greedy loop's live remainingDemand/
    // skillFnCounts) so candidate swaps can be compared on equal footing.
    function evaluateTeamSet(members) {
      const localDemand = {};
      if (recipe) recipe.ingredients.forEach(i => { localDemand[i.ingredient] = originalDemand[i.ingredient]; });
      const localSkillFnCounts = {};
      let total = 0;
      for (const p of members) {
        const rates = ratesById.get(p.id);
        let dish;
        if (!recipe) {
          dish = ingredientRate(p) * expertFreqMult(p) * 0.5;
        } else {
          let v = 0;
          for (const [ing, rate] of Object.entries(rates)) {
            if (!(ing in localDemand)) continue;
            v += rate * (localDemand[ing] / originalDemand[ing]);
          }
          dish = v * expertFreqMult(p);
        }
        const fn = skillFunction(p.mainSkill);
        const decay = Math.pow(SKILL_STACK_DECAY, localSkillFnCounts[fn] || 0);
        const skills = cookingSkillScore(p) * decay;
        const berry = berryAxis(p) * (recipe ? TEAM_AXIS_WEIGHTS.berryWhenDish : TEAM_AXIS_WEIGHTS.berryWhenNoDish);
        const base = baseAxis(p) * TEAM_AXIS_WEIGHTS.base;
        const meta = metaAxis(p) * TEAM_AXIS_WEIGHTS.meta;
        total += dish * TEAM_AXIS_WEIGHTS.dish + skills * TEAM_AXIS_WEIGHTS.skills + berry + base + meta;
        if (recipe) {
          for (const [ing, rate] of Object.entries(rates)) {
            if (ing in localDemand) localDemand[ing] = Math.max(0, localDemand[ing] - rate * expertFreqMult(p) * DEMAND_WINDOW_HOURS);
          }
        }
        localSkillFnCounts[fn] = (localSkillFnCounts[fn] || 0) + 1;
      }
      return total + helperBoostAxisBonus(members);
    }

    // How many required ingredients this member set covers (at least one
    // producer each) - used to stop the swap pass from undoing the coverage
    // guarantee above by trading away a weak sole producer for a higher-
    // scoring but ingredient-irrelevant pick (e.g. a strong berry specialist).
    function coveredIngredientCount(members) {
      if (!requiredIngredients) return 0;
      let count = 0;
      for (const ing of requiredIngredients) {
        if (members.some(p => (ratesById.get(p.id)[ing] || 0) > 0)) count++;
      }
      return count;
    }

    // The swap pass only exists to find Helper Boost synergy the greedy loop
    // can't see - skip it entirely when nothing on the roster even has the
    // skill (the common case). On a 150+ roster this pass is O(passes x 5 x
    // roster) team evaluations; bestAchievableDish calls buildTeam once per
    // recipe, so this guard keeps that responsive for the far more common
    // no-legendary roster.
    const MAX_SWAP_PASSES = 2;
    const SWAP_IMPROVEMENT_EPSILON = 0.01;
    const hasHelperBoostCandidate = roster.some(p => p.mainSkill === HELPER_BOOST_SKILL_NAME);
    let currentTotal = evaluateTeamSet(team);
    let currentCoverage = coveredIngredientCount(team);
    for (let pass = 0; hasHelperBoostCandidate && pass < MAX_SWAP_PASSES; pass++) {
      let improved = false;
      for (let i = 0; i < team.length; i++) {
        const incumbentId = team[i].id;
        let bestCandidate = null, bestTotal = currentTotal;
        for (const p of roster) {
          if (p.id === incumbentId || used.has(p.id)) continue;
          const trial = team.slice();
          trial[i] = p;
          // Never let a Helper Boost swap regress ingredient coverage - a
          // higher team score is not worth making the dish uncookable.
          if (recipe && coveredIngredientCount(trial) < currentCoverage) continue;
          const trialTotal = evaluateTeamSet(trial);
          if (trialTotal > bestTotal + SWAP_IMPROVEMENT_EPSILON) { bestTotal = trialTotal; bestCandidate = p; }
        }
        if (bestCandidate) {
          used.delete(incumbentId);
          used.add(bestCandidate.id);
          team[i] = bestCandidate;
          currentTotal = bestTotal;
          currentCoverage = coveredIngredientCount(team);
          improved = true;
        }
      }
      if (!improved) break;
    }

    // Recompute role/reason labels and replay remainingDemand/skillFnCounts for
    // the FINAL (possibly swapped) team, in final order - a swap can move which
    // member "owns" a given marginal-dish contribution.
    Object.keys(remainingDemand).forEach(ing => { remainingDemand[ing] = originalDemand[ing]; });
    Object.keys(skillFnCounts).forEach(k => delete skillFnCounts[k]);
    for (let i = 0; i < team.length; i++) {
      const p = team[i];
      const b = axisBreakdown(p);
      team[i] = { ...p, role: roleFor(p, b), pickReason: reasonFor(p, b) };
      if (recipe) {
        for (const [ing, rate] of Object.entries(b.rates)) {
          if (ing in remainingDemand) remainingDemand[ing] = Math.max(0, remainingDemand[ing] - rate * expertFreqMult(p) * DEMAND_WINDOW_HOURS);
        }
      }
      const fn = skillFunction(p.mainSkill);
      skillFnCounts[fn] = (skillFnCounts[fn] || 0) + 1;
    }

    // Analysis
    const specialties = team.reduce((acc,p) => { acc[p.specialty]=(acc[p.specialty]||0)+1; return acc; }, {});
    const warnings = [];
    if (roster.length < 5) warnings.push(`You only have ${roster.length} Pokémon in the roster`);
    // The rate model assumes helps keep flowing; in the real game helpers slow down
    // at low energy, so an all-producer team with no energy skill overestimates
    // its own output. Flag it rather than model it.
    const hasSustain = team.some(p => skillFunction(p.mainSkill) === "sustain");
    if (!hasSustain) warnings.push("No energy-recovery skill on the team — real production will run below these estimates as energy drains");

    // ── Legendary/team-synergy strategy tips ────────────────────────────────
    // Distinct from `warnings` (things actively hurting the estimate): these
    // surface team-composition context the score can't fully express. Only
    // Helper Boost is quantified (sourced HELPER_BOOST_TABLE, and it already
    // shaped which Pokemon got picked above) - Bad Dreams' energy drain and
    // Lunar Blessing's berry/energy bonus are flagged qualitatively, not
    // scored, since neither has a sourced formula in this model yet (needs the
    // energy model - audit item B in docs/AUDIT_TEAM_BUILDER_2026-07-17.md).
    const tips = [];
    team.filter(p => p.mainSkill === HELPER_BOOST_SKILL_NAME).forEach(carrier => {
      const { carrierType, matchCount, helpsPerActivation } = helperBoostHelpsPerActivation(carrier, team);
      const nextTier = matchCount < 5 ? HELPER_BOOST_TABLE[Math.min(6, Math.max(1, carrier.mainSkillLevel || 1))][matchCount] : null;
      let tip = `${carrier.name || carrier.species}'s Helper Boost has ${matchCount} ${carrierType}-type teammate${matchCount === 1 ? "" : "s"} on this team, granting ~${helpsPerActivation} free helps per activation.`;
      if (nextTier) tip += ` One more ${carrierType}-type teammate would raise that to ~${nextTier}.`;
      tips.push(tip);
    });
    const badDreamsCarrier = team.find(p => p.mainSkill === "Bad Dreams (Charge Strength M)");
    if (badDreamsCarrier) {
      const nonDarkCount = team.filter(p => p.id !== badDreamsCarrier.id && GAME.species[p.species]?.type !== "Dark").length;
      if (nonDarkCount > 0) {
        tips.push(`${badDreamsCarrier.name || badDreamsCarrier.species}'s Bad Dreams drains 12 energy from each of its ${nonDarkCount} non-Dark teammate${nonDarkCount === 1 ? "" : "s"} every activation - their real output will run below these estimates as they tire faster (not quantified here - no energy model yet).`);
      }
    }
    const lunarCarrier = team.find(p => p.mainSkill === "Lunar Blessing (Energy For Everyone S)");
    if (lunarCarrier) {
      tips.push(`${lunarCarrier.name || lunarCarrier.species}'s Lunar Blessing keeps the whole team's energy topped up and skims bonus berries from teammates' finds - pairs well with fast producers that have no sustain skill of their own.`);
    }
    const helpingBonusHolders = team.filter(p => hasUnlockedSubskill(p, "Helping Bonus"));
    if (helpingBonusHolders.length > 0) {
      tips.push(`${helpingBonusHolders.length} team member${helpingBonusHolders.length === 1 ? " has" : "s have"} Helping Bonus, shaving ~5% off the whole team's helping frequency each (stacks, inside each member's own 35% subskill speed cap) - a free tempo boost on top of these estimates.`);
    }

    let matches, mainMatches, subMatches, favoriteMatches;
    if (isExpert) {
      mainMatches = team.filter(p => expertBerryTier(p, expertSettings) === "main").length;
      subMatches = team.filter(p => expertBerryTier(p, expertSettings) === "sub").length;
      matches = mainMatches + subMatches;
      if (mainMatches === 0) warnings.push("No team member has this week's main favorite berry — missing the frequency and skill-level bonus");
      const bonusKey = expertSettings.randomBonus;
      const bonusSpecialty = bonusKey === "ingredient" ? "Ingredients" : bonusKey === "berry" ? "Berries" : "Skills";
      const hasBonusSynergy = team.some(p => p.specialty === bonusSpecialty && expertBerryTier(p, expertSettings) !== "none");
      if (!hasBonusSynergy) warnings.push(`This week's ${EXPERT_BONUS_LABELS[bonusKey]} bonus needs a favored-berry ${bonusSpecialty} specialist to pay off - none made the team`);
    } else if (isWeeklyFavorite) {
      favoriteMatches = team.filter(p => expertSettings.favoriteBerries.includes(p.berry)).length;
      matches = team.filter(berryMatch).length;
      if (favoriteMatches === 0) warnings.push("No team member carries one of this week's 3 favorite berries — missing the double-strength berry bonus");
    } else {
      matches = team.filter(berryMatch).length;
      if (matches < 2) warnings.push("Few Pokémon matching the island berries — low Drowsy Power");
    }

    let missingIngredients = [];
    let coveragePct = null;
    if (requiredIngredients) {
      const covered = new Set();
      team.forEach(p => individualIngredientPool(p).forEach(ing => { if (requiredIngredients.has(ing)) covered.add(ing); }));
      missingIngredients = [...requiredIngredients].filter(ing => !covered.has(ing));
      if (missingIngredients.length > 0) {
        warnings.push(`No team member produces: ${missingIngredients.join(", ")}`);
      }
      // Expected demand coverage over the demand window: how much of the recipe's
      // total ingredient amounts the team's combined production is estimated to
      // supply. remainingDemand was decremented pick-by-pick above, so this falls
      // out of the greedy bookkeeping for free.
      const totalDemand = Object.values(originalDemand).reduce((a,b)=>a+b, 0);
      const totalRemaining = Object.values(remainingDemand).reduce((a,b)=>a+b, 0);
      coveragePct = totalDemand > 0 ? Math.round((1 - totalRemaining / totalDemand) * 100) : null;
      if (coveragePct !== null && coveragePct < 60 && missingIngredients.length === 0) {
        warnings.push(`Team covers only ~${coveragePct}% of this dish's ingredient amounts — expect to fill the gap from stock`);
      }
    }

    return { team, specialties, matches, mainMatches, subMatches, favoriteMatches, isExpert, isWeeklyFavorite, expertSettings, warnings, tips, recipe, missingIngredients, coveragePct };
  }

  // Best-achievable-dish: instead of the player guessing which dish to select,
  // evaluate every recipe (optionally one meal type) as
  //   achievable = recipe value x (1 + bonus%) x expected coverage
  // and return them ranked. A 5000-value dish the roster can only 40%-supply loses
  // to a 3500-value dish it fully covers - which is the honest answer to "what's
  // the highest dish we can actually cook".
  //
  // `potSize` (optional): recipes need at least `nrOfIngredients` total ingredient
  // slots in the pot to cook at all - without a cap, a big-recipe/big-bonus dish can
  // rank #1 even if the player's pot can't physically hold it yet. Omit to rank
  // every recipe regardless of pot size (unchanged default behavior).
  //
  // `fullValueAtMaxLevel` (on each ranked entry): gameData's `recipe.valueMax` is
  // the dish's value once fully leveled - this app has no per-recipe level tracking
  // (no leveling UI exists yet), so ranking still uses the conservative `fullValue`
  // (level-1 value) rather than guessing the player's actual recipe level. The maxed
  // figure is exposed alongside it so the UI can show the ceiling without asserting
  // a specific number as the truth.
  function bestAchievableDish(roster, islandName, expertSettings, mealType, potSize) {
    const recipes = GAME.recipes
      .filter(r => !mealType || r.type === mealType)
      .filter(r => !potSize || r.nrOfIngredients <= potSize);
    const ranked = recipes.map(recipe => {
      const result = buildTeam(roster, islandName, recipe.name, expertSettings);
      const bonusMult = 1 + (recipe.bonusPercent || 0) / 100;
      const fullValue = recipe.value * bonusMult;
      const fullValueAtMaxLevel = recipe.valueMax != null ? Math.round(recipe.valueMax * bonusMult) : null;
      const achievable = Math.round(fullValue * (result.coveragePct || 0) / 100);
      return { recipe, result, achievable, fullValue: Math.round(fullValue), fullValueAtMaxLevel };
    });
    ranked.sort((a, b) => b.achievable - a.achievable);
    return ranked;
  }

  // â”€â”€ Levelling up: candies and Nap Island â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Total EXP to reach each level (index = level) and Dream Shards per candy, from nitoyon's
  // pokesleep-tool (MIT, src/util/Exp.ts). It ends at Lv. 70, the highest level it knows.
  const EXP_TO_LEVEL = [0, 0, 54, 125, 233, 361, 525, 727, 971, 1245, 1560, 1905, 2281, 2688, 3107,
    3536, 3976, 4430, 4899, 5382, 5879, 6394, 6931, 7489, 8068, 8668, 9290, 9933, 10598, 11284, 11992, 12721, 13469, 14235, 15020, 15823, 16644, 17483, 18340,
    19215, 20108, 21018, 21946, 22891, 23854, 24834, 25831, 26846, 27878, 28927, 29993, 31355, 32917, 34664, 36610, 38805, 41084, 43488, 46021, 48687, 51493,
    54358, 57280, 60257, 63286, 66363, 69458, 72574, 75718, 78907, 82162];
  const SHARDS_PER_CANDY = [0, 0, 14, 18, 22, 27, 30, 34, 39, 44, 48, 50, 52, 53, 56, 59, 62, 66, 68, 71, 74, 78, 81, 85, 88, 92, 95, 100, 105, 111, 117, 122, 126, 130, 136, 143, 151,
    160, 167, 174, 184, 192, 201, 211, 221, 227, 236, 250, 264, 279, 295, 309, 323, 338, 356, 372, 391, 437, 486, 538, 593, 651, 698, 750, 804, 866, 932, 1004, 1084, 1173, 1272];
  const TOP_LEVEL = EXP_TO_LEVEL.length - 1;
  // Pokemon that need more EXP than the rest (pseudo-legendaries, legendaries, mythicals)
  const EXP_HEAVY = { Dratini: 1.5, Dragonair: 1.5, Dragonite: 1.5, Larvitar: 1.5, Pupitar: 1.5, Tyranitar: 1.5, Bagon: 1.5, Shelgon: 1.5, Salamence: 1.5,
    Mewtwo: 1.8, Raikou: 1.8, Entei: 1.8, Suicune: 1.8, Latias: 1.8, Latios: 1.8, Cresselia: 1.8, Mew: 2.2, Darkrai: 2.2 };
  const expEffect = nature => { const n = GAME && GAME.natures && GAME.natures[nature]; return !n ? 0 : n.buff === "EXP gains" ? 1 : n.nerf === "EXP gains" ? -1 : 0; };
  function expBetween(species, from, to) {
    const rate = EXP_HEAVY[species] || 1;
    return Math.round(EXP_TO_LEVEL[to] * rate) - Math.round(EXP_TO_LEVEL[from] * rate);
  }
  // EXP one candy gives at this level
  function candyExp(level, nature) {
    const e = expEffect(nature), [up, normal, down] = level < 25 ? [47, 40, 33] : level < 30 ? [41, 35, 29] : [30, 25, 21];
    return e > 0 ? up : e < 0 ? down : normal;
  }
  // Candies and Dream Shards from its level to `target`. expLeft: the "EXP to next level" the game shows (optional).
  // boost: an event's Candy Boost, {exp, shards} multipliers.
  function levelUpCost(p, target, expLeft, boost) {
    const from = Math.max(1, Math.round(p.level || 1));
    if (!(target > from) || target > TOP_LEVEL) return null;
    let carry = expLeft > 0 ? Math.max(0, expBetween(p.species, from, from + 1) - expLeft) : 0;
    const exp = expBetween(p.species, from, target) - carry;
    let candy = 0, shards = 0;
    for (let lv = from; lv < target; lv++) {
      const need = expBetween(p.species, lv, lv + 1) - carry, each = candyExp(lv, p.nature) * (boost ? boost.exp : 1), n = Math.max(0, Math.ceil(need / each));
      candy += n; shards += SHARDS_PER_CANDY[lv + 1] * n * (boost ? boost.shards : 1); carry = each * n - need;
    }
    return { exp, candy, shards };
  }
  // Nap Island: 150 EXP a day, a little more with an EXP nature; a Relaxing Nap Ticket makes it 600.
  // Picked up before its 7 days are over, it gets half.
  const NAP_EXP = 150, NAP_TICKET = 4;
  function napExpPerDay(nature, ticket) { return NAP_EXP * (expEffect(nature) > 0 ? 1.18 : 1) * (ticket ? NAP_TICKET : 1); }
  function napDays(exp, nature, ticket) {
    const day = napExpPerDay(nature, ticket), week = day * 7;
    if (exp <= 0) return 0;
    if (exp < week / 2) return exp * 2 / day;
    if (exp <= week) return 7;
    return exp / day;
  }
  // A stay on Nap Island that started on game day `since` ("YYYY-MM-DD"): the days so far, the day it has
  // the full week, and whether that day has come (back early, it only gets half)
  function napStay(since, today) {
    const day = 864e5, days = Math.max(0, Math.round((Date.parse(today) - Date.parse(since)) / day));
    return { days: Math.min(days, 7), readyOn: new Date(Date.parse(since) + 7 * day).toISOString().slice(0, 10), ready: days >= 7 };
  }
  // The level reached with this much EXP from where it is now
  function levelWithExp(p, exp) {
    let lv = Math.max(1, Math.round(p.level || 1));
    while (lv < TOP_LEVEL && expBetween(p.species, p.level, lv + 1) <= exp) lv++;
    return lv;
  }
  // The levels to look at for a week on Nap Island: its next unlock, if a few weeks there reach it, and where one week leaves
  // it, without and with a ticket
  const NAP_WEEKS = 8;
  function napGoals(p) {
    const from = p.level || 1, week = ticket => napExpPerDay(p.nature, ticket) * 7, next = nextUnlocks(p)[0];
    const near = next && expBetween(p.species, from, next) <= week(false) * NAP_WEEKS ? [next] : [Math.min(TOP_LEVEL, from + 1)];
    return [...new Set([...near, levelWithExp(p, week(false)), levelWithExp(p, week(true))])].filter(l => l > from && l <= TOP_LEVEL);
  }
  // Which of DreamTeam.napPicks to send, the most first: what a week there adds to their teams. A goal further than a week counts
  // for the part of the way it covers. busy: ids on this week's team, last, since nobody can be on both. Adds {pokemon, to, share,
  // joins, way: the part of the way to that level (1: reached), level: where the week leaves it, busy}
  function napOrder(roster, picks, ticket, busy = new Set()) {
    const byId = new Map(roster.map(p => [p.id, p]));
    return picks.filter(x => byId.has(x.id)).map(x => {
      const p = byId.get(x.id), exp = napExpPerDay(p.nature, ticket) * 7;
      const best = x.goals.map(g => ({ ...g, way: Math.min(1, exp / expBetween(p.species, p.level || 1, g.to)) })).sort((a, b) => b.share * b.way - a.share * a.way || a.to - b.to)[0];
      return { ...best, pokemon: p, uses: x.uses, level: levelWithExp(p, exp), busy: busy.has(p.id) };
    }).sort((a, b) => a.busy - b.busy || b.share * b.way - a.share * a.way);
  }
  // An early investment: it can still evolve, or it's at a low level (and so at a low RP)
  const EARLY_LEVEL = 30;
  const isEarly = p => !!GAME.species[p.species] && ((p.level || 1) < EARLY_LEVEL || GAME.species[p.species].remainingEvolutions > 0);
  // Everyone who can still level up, by the Power they'd have at Lv. 60 (or their own level) as the best they can evolve into,
  // the most first: [{pokemon, into, at, power}]
  function futureOrder(roster) {
    return roster.filter(p => GAME.species[p.species] && (p.level || 1) < TOP_LEVEL).map(p => {
      const best = lastForms(p.species).map(into => { const x = evolved(p, COVER_LEVEL, into); return { into, at: x.level, power: production(x)?.total || 0 }; }).sort((a, b) => b.power - a.power)[0];
      return { pokemon: p, ...best };
    }).filter(r => r.power > 0).sort((a, b) => b.power - a.power);
  }
  // The next levels that unlock something: a sub skill or an ingredient
  function nextUnlocks(p) {
    return [...new Set([...SLOT_LEVELS, 30, 60])].filter(l => l > p.level && l <= TOP_LEVEL).sort((a, b) => a - b);
  }
  // Who gets the most from candies this week: among the strongest of the Box, the next unlock
  // that adds the most Power for each candy it costs. skip: ids already given another job.
  function bestCandySteps(roster, skip = new Set(), strongest = 20) {
    const now = p => production(p)?.total || 0;
    return roster.filter(p => p.level < TOP_LEVEL && !skip.has(p.id))
      .sort((a, b) => now(b) - now(a)).slice(0, strongest)
      .map(p => {
        const to = nextUnlocks(p)[0], cost = to && levelUpCost(p, to);
        if (!cost || !cost.candy) return null;
        const before = now(p), gain = (production(p, { level: to })?.total || before) - before;
        return gain > 0 ? { pokemon: p, to, candy: cost.candy, shards: cost.shards, gain, perCandy: gain / cost.candy } : null;
      })
      .filter(Boolean).sort((a, b) => b.perCandy - a.perCandy);
  }

  // ── What the Box covers (Missing) ───────────────────────────────────────────
  // Per ingredient or berry: who brings the most today, measured against a really good one: the best
  // species for it at Lv. 60, with a nature and sub skill that help. Everything comes from the Box as it is now.
  const COVER_LEVEL = 60, WELL_COVERED = 0.5, WORTH_RAISING = 1.25;
  // Legendaries only come at certain times, so nobody is told to go and find one
  const LEGENDARY = new Set(["Raikou", "Entei", "Suicune", "Latias", "Latios", "Cresselia", "Darkrai", "Mew", "Mewtwo"]);
  const evolvesTo = name => Object.keys(GAME.species).filter(n => GAME.species[n].evolvesFrom === name);
  const lineAfter = name => evolvesTo(name).flatMap(n => [n, ...lineAfter(n)]);
  const secsText = s => `${Math.floor(s / 60)} mins ${Math.round(s % 60)} secs`;

  // The same Pokemon as it would be after one change: {level}, {skillLevel}, {sub: {slot, to}} (a Sub Skill Seed)
  // or {minted: true}. Unlike production's options it's a whole Pokemon, so the Dream Team can use it: the sub
  // skills it unlocks also raise its main skill or its carry limit, and its frequency follows.
  const MORE_SKILL = { "Skill Level Up S": 1, "Skill Level Up M": 2 }, MORE_CARRY = { "Inventory Up S": 6, "Inventory Up M": 12, "Inventory Up L": 18 };
  function changed(p, { level, skillLevel, sub, minted }) {
    const subs = sub ? { ...p.subskills, [sub.slot]: { ...p.subskills[sub.slot], name: sub.to } } : p.subskills;
    const names = (from, lv) => SLOT_LEVELS.filter(s => s <= lv).map(s => from?.[s]?.name);
    const before = names(p.subskills, p.level || 1), after = names(subs, level || p.level || 1);
    const more = table => after.reduce((t, n) => t + (table[n] || 0), 0) - before.reduce((t, n) => t + (table[n] || 0), 0);
    const pace = list => Math.max(0.65, 1 - list.reduce((t, n) => t + ({ "Helping Speed M": 0.14, "Helping Speed S": 0.07 }[n] || 0), 0));
    const sp = GAME.species[p.species], max = GAME.mainSkills?.[p.mainSkill]?.maxLevel || 1, nature = !p.minted && GAME.natures?.[p.nature];
    const calm = !minted || !nature ? 1 : nature.buff === "Speed of help" ? 1 / 0.9 : nature.nerf === "Speed of help" ? 1 / 1.075 : 1;
    const secs = freqToSecs(p.frequency) * pace(after) / pace(before) * (1 - 0.002 * ((level || p.level || 1) - 1)) / (1 - 0.002 * ((p.level || 1) - 1)) * calm;
    return { ...p, subskills: subs, level: level || p.level, minted: minted || p.minted, frequency: secsText(secs),
      mainSkillLevel: Math.min(max, (skillLevel || p.mainSkillLevel || 1) + more(MORE_SKILL)), carryLimit: (p.carryLimit || sp.carryLimitBase || 10) + more(MORE_CARRY) };
  }
  // The same Pokemon raised to a level and evolved into `into`. Each evolution raises its main skill one level and
  // its Carry Limit by 5 more than the species' own; the speed a sleep ribbon gave it goes with the evolutions left.
  // Its measured frequency keeps its nature. The main skill, berry and specialty are the new species'.
  function evolved(p, level, into = p.species) {
    const up = changed(p, { level: Math.max(p.level || 1, level) }), from = GAME.species[p.species], sp = GAME.species[into];
    if (into === p.species) return { ...up, berry: sp.berry, specialty: sp.specialty };
    const left = from.remainingEvolutions, nature = (!p.minted && GAME.natures?.[p.nature]) || {};
    const speed = Math.max(0.65, 1 - SLOT_LEVELS.filter(s => s <= up.level).reduce((t, s) => t + ({ "Helping Speed M": 0.14, "Helping Speed S": 0.07 }[p.subskills?.[s]?.name] || 0), 0));
    const plain = from.baseFrequency * (1 - 0.002 * (up.level - 1)) * speed * (nature.buff === "Speed of help" ? 0.9 : nature.nerf === "Speed of help" ? 1.075 : 1);
    const secs = freqToSecs(up.frequency), step = ribbonStep(secs / plain, left), times = left - sp.remainingEvolutions;
    const max = GAME.mainSkills?.[sp.mainSkill]?.maxLevel || 1;
    return { ...up, species: into, berry: sp.berry, specialty: sp.specialty, mainSkill: sp.mainSkill,
      frequency: secsText(secs / ribbonSpeeds(left)[step] * ribbonSpeeds(sp.remainingEvolutions)[step] * sp.baseFrequency / from.baseFrequency),
      mainSkillLevel: Math.min(max, (up.mainSkillLevel || 1) + times), carryLimit: up.carryLimit - from.carryLimitBase + sp.carryLimitBase + 5 * times };
  }
  // The Pokemon after something done to it in the game: {level}, {into} (evolved), {skillLevel}, {sub} or {minted}. The
  // rest follows: frequency, Carry Limit, main skill, the sub skills it unlocks, and its RP, by the game's own formula.
  // One without a nickname takes the new species' name.
  function done(p, change) {
    const next = change.into ? evolved(p, p.level, change.into) : changed(p, change), level = next.level || 1;
    next.subskills = Object.fromEntries(Object.entries(next.subskills || {}).map(([s, x]) => [s, x && "locked" in x ? { ...x, locked: +s > level } : x]));
    if (change.into && p.name === p.species) next.name = change.into;
    const rp = p.rp > 0 && production(next, { fullRP: true });
    return rp ? { ...next, rp: Math.round(rp.total) } : next;
  }
  // What it can end up as: every last evolution of its line from here, or itself
  const lastForms = species => { const next = evolvesTo(species); return next.length ? next.flatMap(lastForms) : [species]; };

  // Candies for each evolution (Bulbapedia, "Candy (Sleep)"; checked against RankedBoost's list): 40 for the first and 80
  // for the second, unless it's here. The key is who evolves.
  const EVOLVE_CANDY = { Dragonair: 100, Pupitar: 100, Shelgon: 100, Pichu: 20, Cleffa: 20, Igglybuff: 20, Togepi: 20, Wynaut: 20, Bonsly: 20,
    Vulpix: 80, "Vulpix (Alolan Form)": 80, Growlithe: 80, "Growlithe (Hisuian Form)": 80, Onix: 80, Eevee: 80, Murkrow: 80, Misdreavus: 80, Sneasel: 80, Riolu: 80,
    Munna: 80, Happiny: 80, Cottonee: 80, Tyrunt: 80, "Pumpkaboo (Small Variety)": 80, "Pumpkaboo (Medium Variety)": 80, "Pumpkaboo (Large Variety)": 80,
    "Pumpkaboo (Jumbo Variety)": 80, Toxel: 80, Snom: 80, Cetoddle: 80 };
  // What an evolution asks for besides candies and a level. The key is who it becomes.
  const EVOLVE_NEEDS = {
    ...Object.fromEntries(Object.entries({ "Thunder Stone": ["Raichu", "Magnezone", "Jolteon", "Vikavolt"], "Fire Stone": ["Ninetales", "Arcanine", "Arcanine (Hisuian Form)", "Flareon"],
      "Water Stone": ["Vaporeon"], "Leaf Stone": ["Victreebel", "Leafeon"], "Ice Stone": ["Ninetales (Alolan Form)", "Glaceon", "Cetitan"], "Moon Stone": ["Clefable", "Wigglytuff", "Musharna"],
      "Shiny Stone": ["Togekiss"], "Dusk Stone": ["Honchkrow", "Mismagius"], "Dawn Stone": ["Gallade"], "Sun Stone": ["Whimsicott"], "Oval Stone": ["Chansey"], "Razor Claw": ["Weavile"],
      "Linking Cord": ["Golem", "Gengar", "Gourgeist (Small Variety)", "Gourgeist (Medium Variety)", "Gourgeist (Large Variety)", "Gourgeist (Jumbo Variety)"] })
      .flatMap(([item, list]) => list.map(n => [n, `a${/^[AEIOU]/.test(item) ? "n" : ""} ${item}`]))),
    Steelix: "a Linking Cord and a Metal Coat", Slowking: "a Linking Cord and a King's Rock",
    ...Object.fromEntries(["Pikachu", "Clefairy", "Jigglypuff", "Togetic"].map(n => [n, "50 hours of sleep together"])),
    ...Object.fromEntries(["Espeon", "Umbreon", "Sylveon", "Lucario", "Blissey", "Pawmot", "Frosmoth"].map(n => [n, "150 hours of sleep together"])),
  };
  // {candy, needs} to take `species` to `into`, every evolution on the way included
  function evolveCost(species, into) {
    let candy = 0; const needs = [];
    for (let at = into; at !== species; at = GAME.species[at].evolvesFrom) {
      const from = GAME.species[at] && GAME.species[at].evolvesFrom;
      if (!from) return null;
      candy += into === "Slowking" && at === into ? 80 : EVOLVE_CANDY[from] || (GAME.species[from].evolvesFrom ? 80 : 40);
      if (EVOLVE_NEEDS[at]) needs.unshift(EVOLVE_NEEDS[at]);
    }
    return { candy, needs };
  }
  // Its line's first species; event forms are in the line of their usual one
  function firstOf(species) {
    let name = (species || "").replace(/ \((Holiday|Halloween|Captain)\)$/, "");
    while (GAME?.species?.[name]?.evolvesFrom) name = GAME.species[name].evolvesFrom;
    return name;
  }
  // Whose candies it uses, by the game's name for them (Bulbapedia and WikiDex, "Candy (Sleep)"): the line's first species, not
  // counting most babies, and regional forms and sizes share them
  const BABY_CANDY = { Pichu: "Pikachu", Cleffa: "Clefairy", Igglybuff: "Jigglypuff", Bonsly: "Sudowoodo", "Mime Jr.": "Mr. Mime", Wynaut: "Wobbuffet", Happiny: "Chansey" };
  const candyOf = species => { const first = firstOf(species).replace(/ \((Alolan Form|Paldean Form|Hisuian Form|\w+ Variety)\)$/, ""); return BABY_CANDY[first] || first; };
  // The highest level these candies and shards reach, the same level if none
  function levelWithin(p, candy, shards, boost) {
    let lv = p.level || 1;
    for (let c; lv < TOP_LEVEL && (c = levelUpCost(p, lv + 1, 0, boost)) && c.candy <= candy && c.shards <= shards;) lv++;
    return lv;
  }

  // ── Who can go ─────────────────────────────────────────────────────────────
  // What a Pokemon gives as it will be at Lv. 60 (or its own level) as `into`. main: what its specialty is for, where the
  // better one can't be behind at all; rest: everything else, where ALMOST as good will do, since a Pokemon that finds
  // more ingredients always finds fewer berries.
  const ALMOST = 0.8;
  const TEAM_SKILLS = Object.keys({ ...TEAM_SUBSKILLS, "Sleep EXP Bonus": 1, "Dream Shard Bonus": 1, "Research EXP Bonus": 1 });
  function worthKeeping(p, into) {
    const x = evolved(p, COVER_LEVEL, into), { berries, ingredients, skill, total } = production(x), special = x.specialty;
    const finds = Object.fromEntries(Object.entries(ingredientRatesByName(x)).map(([n, v]) => ["finds " + n, v]));
    const jobs = { Berries: { berries }, Ingredients: finds, Skills: { skill }, All: { berries, skill, ...finds } };
    const nature = (!p.minted && GAME.natures?.[p.nature]) || {}, has = {};
    for (const s of SLOT_LEVELS.filter(s => s <= TOP_LEVEL)) { const n = p.subskills?.[s]?.name; if (TEAM_SKILLS.includes(n)) has[n] = 1; }
    if (nature.buff === "EXP gains") has.exp = 1;
    return { main: { ...jobs[special], ...has, total, level: p.level || 1, grown: 9 - GAME.species[p.species].remainingEvolutions }, rest: { berries, ingredients, skill, carry: x.carryLimit } };
  }
  // Those another Pokemon of the same line can replace in everything above, whatever they evolve into.
  // stay: ids never to list. They can still be the better one. Returns {list: [{pokemon, better, more}], unknown}, the
  // weakest first: more, how much more Power the better one ends up with; unknown, how many lack something needed to judge them.
  function canGo(roster, stay = new Set()) {
    const lines = new Map(); let unknown = 0;
    for (const p of roster) {
      const sp = GAME.species[p.species];
      if (!sp) continue;
      const slots = SLOT_LEVELS.every(s => p.subskills?.[s]?.name);
      if (!(freqToSecs(p.frequency) > 0) || !p.ingredients?.[30] || !p.ingredients?.[60] || !slots || !p.nature) { unknown++; continue; }
      const key = firstOf(p.species), ends = lastForms(p.species);
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push({ p, ends: Object.fromEntries(ends.map(e => [e, worthKeeping(p, e)])) });
    }
    const beats = (a, b) => { // a is at least as good as b in everything
      let more = false;
      for (const end in b.ends) {
        const x = a.ends[end], y = b.ends[end];
        if (!x) return false;
        for (const k in y.main) if ((x.main[k] || 0) < y.main[k] - 1e-9) return false;
        for (const k in y.rest) if (x.rest[k] < y.rest[k] * ALMOST) return false;
        if (x.main.total > y.main.total + 1e-9) more = true;
      }
      return more || String(a.p.id) < String(b.p.id); // of two alike, one stays
    };
    const list = [];
    for (const all of lines.values()) for (const b of all) {
      if (stay.has(b.p.id) || b.p.isShiny || LEGENDARY.has(b.p.species) || /\((Holiday|Halloween|Captain)\)/.test(b.p.species)) continue;
      const better = all.filter(a => a !== b && beats(a, b));
      if (better.length) list.push({ pokemon: b.p, all: better });
    }
    // The better one shown is always one that stays
    const going = new Set(list.map(x => x.pokemon.id));
    const power = (p, into) => production(evolved(p, COVER_LEVEL, into))?.total || 1;
    return { unknown, list: list.map(({ pokemon, all }) => {
      const better = all.map(x => x.p).filter(p => !going.has(p.id)).sort((a, b) => (b.level || 0) - (a.level || 0))[0];
      return better && { pokemon, better, more: Math.min(...lastForms(pokemon.species).map(e => power(better, e) / power(pokemon, e) - 1)), power: Math.max(...lastForms(pokemon.species).map(e => power(pokemon, e))) };
    }).filter(Boolean).sort((a, b) => a.power - b.power) };
  }
  // How a new Pokemon compares with those of its line in the Box, once evolved and at Lv. 60 (each at its best form):
  // {place, of, better: canGo's answer if another replaces it, instead: those it replaces}
  function newcomer(roster, p) {
    const line = roster.filter(x => x.id !== p.id && GAME.species[x.species] && firstOf(x.species) === firstOf(p.species));
    const best = x => Math.max(...lastForms(x.species).map(e => production(evolved(x, COVER_LEVEL, e))?.total || 0)), mine = best(p);
    const before = new Set(canGo(line).list.map(x => x.pokemon.id)), { list } = canGo([...line, p]);
    return { place: 1 + line.filter(x => best(x) > mine).length, of: line.length + 1, better: list.find(x => x.pokemon.id === p.id) || null,
      instead: list.filter(x => x.better.id === p.id && !before.has(x.pokemon.id)).map(x => x.pokemon) };
  }
  // Every change that could be made to a Pokemon now, one step each: {kind, options} where options are what may
  // come out (a Sub Skill Seed picks at random), or null for none. kind: "candy", "main", "sub" or "mint".
  // boost: a Candy Boost, {exp, shards, perDay, days}. Candies then go as far as any unlock its days allow, or
  // to the last level they do, and also say what they'd cost without it: {plain: {candy, shards}, days}.
  function nextSteps(p, boost) {
    const sp = GAME.species[p.species], out = [];
    if (!sp) return out;
    const cost = to => levelUpCost(p, to, 0, boost), inTime = to => cost(to).candy <= boost.perDay * boost.days;
    let goals = nextUnlocks(p).slice(0, boost ? undefined : 1);
    if (boost) {
      goals = goals.filter(inTime);
      let last = p.level || 1;
      while (!goals.length && last < TOP_LEVEL && inTime(last + 1)) last++;
      if (last > (p.level || 1)) goals = [last];
    }
    for (const to of goals) {
      const { candy, shards } = cost(to), plain = boost && levelUpCost(p, to);
      if (candy) out.push({ kind: "candy", to, candy, shards, ...(boost ? { plain: { candy: plain.candy, shards: plain.shards }, days: Math.ceil(candy / boost.perDay) } : {}), options: [changed(p, { level: to })] });
    }
    for (const kind of ["main", "sub", "mint"]) {
      const r = seedable(p, kind);
      if (r) out.push({ kind, ...r.what, options: r.changes.map(c => changed(p, c)) });
    }
    return out;
  }
  // Everyone who can take candies, for looking through the Box: the best at Lv. 60 first, since that's who ends up
  // worth them, each with its next step (or the one a boost pays best) and the Power it adds: [{pokemon, at60, gain, before, ...step}]
  function raiseOrder(roster, boost) {
    const power = (p, level) => production(p, { level })?.total || 0;
    return roster.map(p => {
      const before = power(p, p.level || 1);
      const steps = nextSteps(p, boost).filter(s => s.kind === "candy").map(({ options, ...s }) => ({ ...s, gain: power(p, s.to) - before })).filter(s => s.gain > 0);
      const best = steps.sort((a, b) => b.gain / b.shards - a.gain / a.shards)[0];
      return best && before > 0 ? { ...best, id: p.id, pokemon: p, before, at60: power(p, 60) } : null;
    }).filter(Boolean).sort((a, b) => b.at60 - a.at60);
  }
  // Whether an item can be used on it, and what may come out, with the same limits as itemGain
  function seedable(p, item) {
    if (item === "mint") return p.minted || !p.nature || !GAME.natures?.[p.nature]?.buff ? null : { changes: [{ minted: true }] };
    const names = SLOT_LEVELS.map(s => p.subskills?.[s]?.name);
    if (item === "main") {
      const from = p.mainSkillLevel || 1, max = GAME.mainSkills?.[p.mainSkill]?.maxLevel || 1;
      return max - (GAME.species[p.species].remainingEvolutions || 0) - from < 1 ? null : { what: { from, to: from + 1 }, changes: [{ skillLevel: from + 1 }] };
    }
    const open = SLOT_LEVELS.filter(s => s <= p.level && SEED_UPGRADES[p.subskills?.[s]?.name] && !names.includes(SEED_UPGRADES[p.subskills[s].name]));
    return open.length ? { what: { subs: open.map(s => ({ from: p.subskills[s].name, to: SEED_UPGRADES[p.subskills[s].name] })) }, changes: open.map(s => ({ sub: { slot: s, to: SEED_UPGRADES[p.subskills[s].name] } })) } : null;
  }

  function coverage(roster, kind) {
    const berries = kind === "berries";
    const names = (berries ? GAME.berries : GAME.ingredients).map(x => x.name);
    const ratesOf = p => berries ? { [p.berry]: berryRate(p) } : ingredientRatesByName(p);
    const helps = berries ? "Berry Finding S" : "Ingredient Finder M";
    const nature = berries ? undefined : Object.keys(GAME.natures).find(n => GAME.natures[n].buff === "Ingredient finding");
    // What a really good one of each fully evolved species brings
    const ideal = {};
    for (const [species, sp] of Object.entries(GAME.species)) {
      if (LEGENDARY.has(species) || /\((Holiday|Halloween|Captain)\)/.test(species) || evolvesTo(species).length) continue;
      const good = { species, nature, subskills: { 10: { name: helps } }, berry: sp.berry, specialty: sp.specialty, level: COVER_LEVEL, frequency: secsText(sp.baseFrequency * (1 - 0.002 * (COVER_LEVEL - 1))) };
      const can = slot => new Set(sp["ingredient" + slot].filter(o => o.amount > 0).map(o => o.ingredient));
      const known = berries ? [sp.berry] : new Set([...can(0), ...can(30), ...can(60)]);
      for (const name of known) {
        const ingredients = Object.fromEntries([30, 60].filter(s => can(s).has(name)).map(s => [s, name]));
        const rate = ratesOf({ ...good, ingredients })[name] || 0;
        if (rate > 0) (ideal[name] = ideal[name] || []).push({ species, rate });
      }
    }
    const mons = roster.filter(p => GAME.species[p.species] && freqToSecs(p.frequency) > 0).map(p => ({
      pokemon: p, now: ratesOf(berries ? { ...p, berry: GAME.species[p.species].berry } : p),
      later: (p.level || 1) >= COVER_LEVEL && !evolvesTo(p.species).length ? []
        : [p.species, ...lineAfter(p.species)].filter(n => !evolvesTo(n).length)
          .map(into => ({ into, rates: ratesOf(evolved(p, COVER_LEVEL, into)) })),
    }));
    return names.filter(n => ideal[n]).map(name => {
      const look = ideal[name].sort((a, b) => b.rate - a.rate), top = look[0].rate;
      const have = mons.filter(m => m.now[name] > 0).map(m => ({ pokemon: m.pokemon, rate: m.now[name], share: m.now[name] / top })).sort((a, b) => b.rate - a.rate);
      const share = have[0]?.share || 0;
      const raise = mons.flatMap(m => m.later.map(l => ({ pokemon: m.pokemon, into: l.into, rate: l.rates[name] || 0, share: (l.rates[name] || 0) / top })))
        .filter(r => r.share >= Math.max(WELL_COVERED / 2, share * WORTH_RAISING)).sort((a, b) => b.rate - a.rate)[0] || null;
      return { name, share, state: !have.length ? "missing" : share < WELL_COVERED ? "weak" : "good", have, raise, look: look.slice(0, 3).map(l => l.species) };
    }).sort((a, b) => a.share - b.share);
  }

  return {
    setGame, getGame,
    TIER_SCORES, SLOT_WEIGHTS, SLOT_LEVELS,
    getTier, isSubskillLocked, hasUnlockedSubskill, scoreSubskills, freqToSecs, scoreMainSkill, natureMods, totalScore, planImport, production, rankProduction, itemGain, rankItem, SEED_UPGRADES,
    SKILL_FUNCTIONS, SKILL_FUNCTION_WEIGHTS, skillFunction, SKILL_TRIGGER_BONUS, skillActivationRate, cookingSkillScore,
    INGREDIENT_FINDER_BONUS, activeIngredientSlots, ingredientChance, ingredientRate, ingredientRatesByName,
    BERRY_FINDING_S_BONUS, berriesPerDrop, berryValueAtLevel, berryRate,
    HELPER_BOOST_SKILL_NAME, HELPER_BOOST_TABLE,
    individualIngredientPool, expertBerryTier, buildTeam, bestAchievableDish, EXPERT_BONUS_LABELS,
    TOP_LEVEL, EXP_HEAVY, expBetween, candyExp, levelUpCost, napExpPerDay, napDays, napStay, napGoals, napOrder, isEarly, EARLY_LEVEL, futureOrder, levelWithExp, nextUnlocks, bestCandySteps, changed, nextSteps, raiseOrder, evolved, done, newcomer, seedable, lastForms, evolveCost, candyOf, levelWithin, canGo,
    COVER_LEVEL, LEGENDARY, coverage,
  };
});
