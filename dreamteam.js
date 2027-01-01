// Dream Team: for the week's island and dish type, finds the five Pokemon that give Snorlax the most
// strength a day (week.goal "strength": what the Board is won with), or the biggest dishes the roster
// can cook and the best five for each. It counts pot size, the day, favorite berries, main skills,
// recipe levels and energy.
//
// Plain script (needs Formulas first), run inside dreamteam-worker.js so a 500-Pokemon
// search never freezes the page. Rules come from Neroli's Lab; whatever it doesn't publish
// is left out rather than guessed (see NOT_COUNTED).
(function (root) {
  "use strict";
  const F = root.Formulas;

  const TEAM_SIZE = 5, MEALS = 3, AWAKE_HOURS = 15.5;
  // Once the dish can be made daily, each extra one counts this many times its base strength
  // against berries and skills. A priority, not an estimate: real dishes are worth 1 to 3.58
  // times, depending on their level.
  const DISH_FIRST = 3;
  // Good Camp Ticket: the pot (Sunday's double and pot skills included), helping speed and Carry
  // Limit. The game shows frequencies and Carry Limits without it, so it's added here.
  const CAMP = { pot: 1.5, speed: 1.2, carry: 1.2 };
  const potRoom = week => Math.round(week.pot * (week.sunday ? 2 : 1) * (week.event && week.event.pot || 1) * (week.camp ? CAMP.pot : 1));
  // How much stronger a dish is at each recipe level, from 1 (Neroli's Lab, recipe-utils.ts)
  const RECIPE_LEVELS = [1, 1.02, 1.04, 1.06, 1.08, 1.09, 1.11, 1.13, 1.16, 1.18, 1.19, 1.21, 1.23, 1.24, 1.26, 1.28, 1.3, 1.31, 1.33, 1.35, 1.37, 1.4, 1.42, 1.45,
    1.47, 1.5, 1.52, 1.55, 1.58, 1.61, 1.64, 1.67, 1.7, 1.74, 1.77, 1.81, 1.84, 1.88, 1.92, 1.96, 2, 2.04, 2.08, 2.13, 2.17, 2.22, 2.27, 2.32, 2.37, 2.42, 2.48,
    2.53, 2.59, 2.65, 2.71, 2.77, 2.83, 2.9, 2.97, 3.03, 3.09, 3.15, 3.21, 3.27, 3.34, 3.39, 3.43, 3.48, 3.52, 3.58];
  const USUAL_LEVEL = 30; // for recipes whose level they haven't said
  const MENU = 5, RARELY = 1 / 7; // recipes a team cooks in its week at most, each at least once
  const levelOf = (week, name) => Math.max(1, Math.min(RECIPE_LEVELS.length, Math.round((week.recipeLevels || {})[name] || week.recipeLevel || USUAL_LEVEL)));
  const TYPICAL_PACE = 0.5; // between rested and a bit tired
  const MUST = 1e7; // outweighs everything else until the dish can be made daily
  // A legendary whose berry isn't a favorite must beat the alternative by more than this.
  const LEGENDARY_MARGIN = 0.15;
  const LEGENDARY = F.LEGENDARY;
  const NOT_COUNTED = new Set(["Versatile"]); // candies

  // Energy 80+ helps more than twice as fast as the frequency the game shows.
  const paceAt = e => e >= 80 ? 0.45 : e >= 60 ? 0.52 : e >= 40 ? 0.58 : e >= 1 ? 0.66 : 1;

  // ── Main skills ────────────────────────────────────────────────────────────
  // What one activation does, as plain numbers: berries (its own, and each teammate's), strength,
  // energy, helps, ingredients, pot room, Extra Tasty... Amounts by level are in gameData.json; the
  // rest (what teammates get, chances, conditions) is here. All of it is from Neroli's Lab.
  const MATE_BERRIES = [1, 2, 2, 3, 4, 5]; // Berry Burst and Disguise
  // By how many different species of its type are on the team (1 to 5), then by level: [own, teammates']
  const DRACO = [[[12, 21, 29, 38, 43, 48], [1, 1, 1, 1, 2, 3]], [[14, 24, 29, 39, 44, 50], [1, 1, 2, 2, 3, 4]], [[18, 29, 35, 42, 48, 55], [1, 1, 2, 3, 4, 4]],
    [[18, 30, 37, 45, 49, 55], [2, 2, 3, 4, 5, 5]], [[20, 33, 41, 49, 53, 58], [2, 2, 3, 4, 5, 5]]];
  const DRACO_LATIAS = [2, 4, 6, 8, 9, 10];
  const LUNAR = [[[5, 9, 13, 17, 21, 25], [1, 1, 1, 1, 1, 1]], [[7, 12, 17, 19, 24, 29], [1, 1, 1, 2, 2, 2]], [[9, 15, 18, 25, 27, 30], [1, 1, 2, 2, 3, 4]],
    [[12, 16, 20, 28, 28, 31], [1, 2, 3, 3, 5, 6]], [[14, 19, 24, 29, 30, 32], [2, 3, 4, 5, 7, 9]]];
  const MOONLIGHT_MATE = [6.3, 7.7, 10.1, 13, 17.2, 22.8]; // half the time
  const PLUS_PAIRED = { "Moomoo Milk": [6, 7, 9, 10, 12, 13, 14] }; // Toxtricity's; Plusle's are in gameData.json
  const DISGUISE = { chance: 0.185, times: 3 }; // once a day
  const ZONE_MOST = 24; // Psystrike's Mago bonus, in %, builds up over the week
  // Skills with their own list of ingredients; a plain Ingredient Draw uses the species' own
  const DRAWS = {
    "Hyper Cutter (Ingredient Draw S)": { of: ["Soft Potato", "Pure Oil", "Snoozy Tomato", "Greengrass Corn"], rate: 1.164 }, // 16.4% bring double
    "Super Luck (Ingredient Draw S)": { of: ["Tasty Mushroom", "Bean Sausage", "Greengrass Soybeans", "Rousing Coffee"], rate: 0.852 }, // the rest is Dream Shards
  };
  const COPIES = new Set(["Skill Copy", "Mimic (Skill Copy)", "Transform (Skill Copy)"]);
  const PLUS_MINUS = /^(Plus|Minus) \(/;
  // Metronome picks any of these, all equally likely
  const NOT_IN_METRONOME = new Set(["Metronome", ...COPIES, "Disguise (Berry Burst)", "Psystrike (Berry Zone)", "Bad Dreams (Charge Strength M)", "Skillful Help S"]);
  const METRONOME_DRAW = "Hawlucha"; // whose list its Ingredient Draw S uses
  // These change with who else is on the team
  const NEEDS_TEAM = name => /^(Draco Meteor|Lunar Blessing|Heal Pulse|Plus|Minus) \(|^Helper Boost$|^Metronome$/.test(name) || COPIES.has(name);
  const FX = ["strength", "berries", "mateBerries", "once", "zone", "energyAll", "energySelf", "energyOne", "helpsOne", "helpsAll", "skillHelps", "pot", "tasty", "drain"];

  // side: what the team adds: {kin: species of its type, latias, latios, pair: another Plus or Minus}
  function effect(ctx, name, wanted, species, side) {
    const { game } = ctx, skill = game.mainSkills[name], fx = { ings: null };
    for (const k of FX) fx[k] = 0;
    if (!skill) return fx;
    const l = Math.max(1, Math.min(wanted, skill.maxLevel)) - 1, kin = Math.min(5, Math.max(1, side.kin || 1)) - 1;
    const at = key => (skill.activations[key] ? skill.activations[key].valuesByLevel[l] || 0 : 0);
    const mean = skill.activations.mean;
    const add = (list, amount) => { fx.ings = fx.ings || new Float64Array(ctx.ingNames.length); for (const x of list) fx.ings[x] += amount / list.length; };
    const all = ctx.ingNames.map((_, x) => x), index = list => list.map(n => ctx.ingIndex[n]);
    if (name === "Metronome") {
      const names = Object.keys(game.mainSkills).filter(n => !NOT_IN_METRONOME.has(n));
      for (const n of names) {
        const one = effect(ctx, n, wanted, n === "Ingredient Draw S" ? METRONOME_DRAW : species, side);
        for (const k of FX) fx[k] += one[k] / names.length;
        if (one.ings) { fx.ings = fx.ings || new Float64Array(ctx.ingNames.length); one.ings.forEach((v, x) => { fx.ings[x] += v / names.length; }); }
      }
      return fx;
    }
    fx.strength = at("strength") || (mean && mean.unit === "strength" ? at("mean") : 0);
    if (name === "Berry Burst" || name === "Disguise (Berry Burst)") { fx.berries = at("berries"); fx.mateBerries = MATE_BERRIES[l]; fx.once = name === "Berry Burst" ? 0 : 1; }
    else if (/^Draco/.test(name)) { fx.berries = DRACO[kin][0][l] + (side.latias ? DRACO_LATIAS[l] : 0); fx.mateBerries = DRACO[kin][1][l]; }
    else if (/^Lunar/.test(name)) { fx.energyAll = at("energy"); fx.berries = LUNAR[kin][0][l]; fx.mateBerries = LUNAR[kin][1][l]; }
    else if (/Energy For Everyone S/.test(name)) fx.energyAll = at("energy");
    else if (/Charge Energy S/.test(name)) { fx.energySelf = at("energy"); if (/^Moonlight/.test(name)) fx.energyOne = MOONLIGHT_MATE[l] / 2; }
    else if (/^Heal Pulse/.test(name)) { fx.energyOne = 2 * at("energy"); fx.helpsOne = 2 * (at("soloHelps") + (side.latios ? at("pairedHelps") : 0)); } // two of them
    else if (/Energizing Cheer S/.test(name)) { fx.energyOne = at("energy"); fx.skillHelps = at("skillHelps"); }
    else if (name === "Extra Helpful S" || name === "Skillful Help S") fx.helpsOne = at("helps");
    else if (name === F.HELPER_BOOST_SKILL_NAME) fx.helpsAll = F.HELPER_BOOST_TABLE[Math.min(6, l + 1)][kin];
    else if (/Ingredient Draw S/.test(name)) {
      const draw = DRAWS[name] || { of: game.species[species].ingredient60.filter(i => i.amount > 0).map(i => i.ingredient), rate: 1 };
      if (draw.of.length) add(index(draw.of), at("ingredients") * draw.rate);
    } else if (/Ingredient Magnet S|Cooking Assist S/.test(name)) {
      add(all, at("ingredients") || at("solo"));
      if (side.pair && /^Plus/.test(name)) { const own = game.species[species].ingredient0[0].ingredient; add(index([own]), (PLUS_PAIRED[own] || skill.activations.paired.valuesByLevel)[l]); }
    } else if (/Cooking Power-Up S|Cooking Advance S/.test(name)) { fx.pot = at("potSize") || at("solo"); if (side.pair && /^Minus/.test(name)) fx.energyOne = at("paired"); }
    fx.tasty = at("critChance") || at("tastyChance");
    fx.zone = at("berryZone");
    if (/^Bad Dreams/.test(name)) fx.drain = 12;
    return fx;
  }

  const ALONE = {};
  // A member's skill inside a team. Only the skills that depend on it are worked out again.
  function skillIn(m, team, ctx) {
    if (!m.needsTeam) return m.fx;
    const kin = new Set(); let latias = 0, latios = 0, pair = 0;
    for (const o of team) {
      if (o.type === m.type) kin.add(o.species);
      if (o === m) continue;
      if (o.species === "Latias") latias = 1; else if (o.species === "Latios") latios = 1;
      if (o.plusMinus) pair = 1;
    }
    const side = { kin: kin.size, latias, latios, pair }, code = kin.size * 8 + latias * 4 + latios * 2 + pair;
    const of = (name, species) => {
      let known = m.skills.get(species);
      if (!known) m.skills.set(species, known = []);
      return known[code] || (known[code] = effect(ctx, name, m.skillLevel, species, side));
    };
    if (!COPIES.has(m.p.mainSkill)) return of(m.p.mainSkill, m.species);
    // Copies the main skill of one teammate, any of them; another copier's turns into Charge Strength S
    const others = team.filter(o => o !== m), list = others.length ? others.map(o => COPIES.has(o.p.mainSkill) ? of("Charge Strength S", "") : of(o.p.mainSkill, o.species)) : [of("Charge Strength S", "")];
    const fx = { ings: null };
    for (const k of FX) { fx[k] = 0; for (const o of list) fx[k] += o[k] / list.length; }
    for (const o of list) if (o.ings) { fx.ings = fx.ings || new Float64Array(ctx.ingNames.length); for (let x = 0; x < fx.ings.length; x++) fx.ings[x] += o.ings[x] / list.length; }
    return fx;
  }

  // ── Extra Tasty ────────────────────────────────────────────────────────────
  // Each activation raises the chance until an Extra Tasty dish comes out, up to 70% more. This follows
  // that chance meal by meal through a week, and says how much an average dish is multiplied by.
  const TASTY = { chance: 0.1, times: 2, sundayChance: 0.3, sundayTimes: 3, most: 70 };
  const tastyKnown = new Map();
  function tastyFactor(perMeal, points, sunday) { // perMeal: activations between meals; points: what each adds
    perMeal = Math.round(perMeal * 20) / 20; points = Math.round(points);
    if (!perMeal || !points) return sunday ? 1 + TASTY.sundayChance * (TASTY.sundayTimes - 1) : 1 + TASTY.chance * (TASTY.times - 1);
    const key = `${perMeal}|${points}`;
    if (!tastyKnown.has(key)) {
      const arrive = []; // how likely 0, 1, 2... activations are
      for (let k = 0, p = Math.exp(-perMeal); k < 12; k++) { arrive.push(p); p *= perMeal / (k + 1); }
      let now = new Float64Array(TASTY.most + 1); now[0] = 1;
      const meal = base => {
        const next = new Float64Array(TASTY.most + 1); let hit = 0;
        for (let b = 0; b <= TASTY.most; b++) if (now[b] > 1e-12) arrive.forEach((p, k) => {
          const to = Math.min(TASTY.most, b + k * points), chance = Math.min(1, base + to / 100), w = now[b] * p;
          hit += w * chance; next[to] += w * (1 - chance);
        });
        next[0] += hit; now = next;
        return hit;
      };
      let week = 0;
      for (let i = 0; i < 18; i++) week += meal(TASTY.chance) / 18; // Monday to Saturday
      let sun = 0;
      for (let i = 0; i < MEALS; i++) sun += meal(TASTY.sundayChance) / MEALS;
      tastyKnown.set(key, [1 + week * (TASTY.times - 1), 1 + sun * (TASTY.sundayTimes - 1)]);
    }
    return tastyKnown.get(key)[sunday ? 1 : 0];
  }
  // How often `n` or more activations come between two meals
  function atLeast(n, perMeal) { let p = Math.exp(-perMeal), less = 0; for (let k = 0; k < n; k++) { less += p; p *= perMeal / (k + 1); } return 1 - less; }

  // ── One Pokemon, prepared once per search ──────────────────────────────────
  // An event's rules that fit this species (events.js). Of two that give the same thing, the larger counts.
  function eventFor(event, sp, species) {
    const mine = ((event && event.rules) || []).filter(r => (!r.types || r.types.includes(sp.type)) && (!r.species || r.species.includes(species)) && (!r.specialties || r.specialties.includes(sp.specialty)));
    if (!mine.length) return null;
    const most = (key, none) => Math.max(none, ...mine.map(r => r[key] || none));
    return { ingredients: most("ingredients", 0), skill: most("skill", 1), skillLevels: most("skillLevels", 0), berry: most("berry", 1), carry: most("carry", 0),
      picked: mine.some(r => r.types || r.species || r.specialties) }; // for some helpers only, so it can change who goes
  }

  function prepare(p, ctx) {
    const { game, week } = ctx;
    const sp = game.species[p.species];
    if (!sp) return null;
    const berryInfo = game.berries.find(b => b.name === sp.berry);
    const rank = week.expert ? ctx.favorites.indexOf(sp.berry) : -1; // 0 = main favorite
    const favorite = ctx.favorites.includes(sp.berry);
    let perHour = 3600 / F.freqToSecs(p.frequency);
    const rules = week.expert;
    if (week.camp) perHour *= CAMP.speed;
    if (rules) perHour /= rank === 0 ? rules.mainFrequency : favorite ? 1 : rules.offFrequency;

    // Expert Mode's weekly bonus, for Pokemon with a favorite berry
    const bonus = rules && favorite ? week.bonus : null;
    const ev = eventFor(week.event, sp, p.species);
    const extraIngs = (bonus !== "ingredient" ? 0 : sp.specialty === "Ingredients" || sp.specialty === "All" ? 1.5 : 1) + (ev ? ev.ingredients : 0);
    const mods = F.natureMods(p.nature, p.minted);
    const nature = (!p.minted && game.natures[p.nature]) || {};
    const has = n => F.hasUnlockedSubskill(p, n);
    const ingChance = F.ingredientChance(p);
    const trigger = 1 + (has("Skill Trigger M") ? 0.36 : 0) + (has("Skill Trigger S") ? 0.18 : 0);

    const ings = new Float64Array(ctx.ingNames.length); // per ingredient help
    const slots = F.activeIngredientSlots(p);
    for (const s of slots) {
      const real = s.options.filter(o => o.amount > 0);
      for (const o of real) ings[ctx.ingIndex[o.ingredient]] += (o.amount + extraIngs) / real.length / slots.length;
    }

    const skill = game.mainSkills[p.mainSkill];
    const bonusLevel = (week.expert && rank === 0 ? 1 : 0) + (ev ? ev.skillLevels : 0);
    const level = Math.max(1, Math.min((p.mainSkillLevel || 1) + bonusLevel, skill ? skill.maxLevel : 1));
    const needsTeam = NEEDS_TEAM(p.mainSkill || "");
    const skilled = sp.specialty === "Skills" || sp.specialty === "All";
    let skillChance = (sp.skillPercent || 0) / 100 * trigger * mods.skill * (bonus === "skill" ? 1.25 : 1) * (ev ? ev.skill : 1);
    // It always activates after this many helps without doing it, so it does a little more often
    const sure = skilled ? Math.floor(144000 / sp.baseFrequency) : 78;
    if (skillChance > 0 && skillChance < 1) skillChance /= 1 - (1 - skillChance) ** (sure + 1);

    const drops = F.berriesPerDrop({ ...p, specialty: sp.specialty });
    const eachBerry = berryInfo ? F.berryValueAtLevel(berryInfo.value, p.level) * (bonus === "berry" ? 2.4 : favorite ? 2 : 1) * (ev ? ev.berry : 1) : 0;
    return {
      id: p.id, p, species: p.species, type: sp.type, berry: sp.berry, boosted: !!ev && ev.picked, legendary: LEGENDARY.has(p.species), favorite, perHour, ingChance, ings, eachBerry, drops, finds: ctx.ingNames.map((_, x) => x).filter(x => ings[x] > 0),
      needsTeam, plusMinus: PLUS_MINUS.test(p.mainSkill || ""), fx: needsTeam ? null : effect(ctx, p.mainSkill, level, p.species, ALONE),
      berryPerHelp: (1 - ingChance) * drops * eachBerry,
      itemsPerHelp: ingChance * ings.reduce((a, b) => a + b, 0) + (1 - ingChance) * drops,
      skillChance,
      storedSkills: skilled ? 2 : 1, // ready after a night
      carry: Math.ceil(((p.carryLimit || sp.carryLimitBase || 10) + (rules && rank === 0 ? rules.mainCarry : 0) + (ev ? ev.carry : 0)) * (week.camp ? CAMP.carry : 1)),
      helpingBonus: has("Helping Bonus"), erb: has("Energy Recovery Bonus"),
      // The game's frequency has its own Helping Speed in it but nobody's Helping Bonus; together they stop at 35%
      ownSpeed: 1 - (has("Helping Speed M") ? 0.14 : 0) - (has("Helping Speed S") ? 0.07 : 0),
      sleep: nature.buff === "Energy recovery" ? 1.2 : nature.nerf === "Energy recovery" ? 0.88 : 1,
      skillLevel: level, skills: new Map(), // what its skill does in each kind of team (skillIn)
    };
  }

  // Energy a dish gives back: 1 from 81 up, and one more for every 10 below, up to 9
  const mealEnergy = e => e >= 81 ? 1 : Math.min(9, 9 - Math.floor((e - 1) / 10));
  // Ready after a night: it can keep one or two activations, so not all of them count
  const stored = (mean, most) => most === 1 ? 1 - Math.exp(-mean) : 2 - Math.exp(-mean) * (2 + mean);

  // A day's helps for someone who helps once an hour at 0 energy: [awake, asleep]. gain: energy from
  // skills over the day. Remembered, since thousands of teams come down to the same few hundred days.
  const daysKnown = new Map();
  function helpHours(gain, erb, m, perMeal) {
    const steps = AWAKE_HOURS * 2, tenth = Math.max(-3000, Math.min(6000, Math.round(gain * 4)));
    const key = ((((tenth + 3000) * 6 + erb) * 3 + (m.sleep > 1 ? 2 : m.sleep < 1 ? 1 : 0)) * 2 + (m.erb ? 1 : 0)) * 32 + perMeal;
    let hours = daysKnown.get(key);
    if (hours) return hours;
    const most = m.erb ? 105 : 100, slept = 100 * m.sleep * (1 + 0.14 * erb), perStep = tenth / 4 / steps;
    let left = 0, awake = 0, asleep = 0;
    for (let round = 0; round < 3; round++) { // the next day starts with what this one left
      let energy = Math.max(left, Math.min(most, left + slept));
      awake = 0; asleep = 0;
      for (let step = 0; step < 48; step++) {
        const helps = 0.5 / paceAt(energy);
        if (step < steps) { awake += helps; energy += perStep; if (step === 11 || step === 23 || step === 30) energy += mealEnergy(energy) + perMeal; } else asleep += helps;
        energy = Math.max(0, Math.min(150, energy) - 3); // -6 an hour
      }
      left = energy;
    }
    daysKnown.set(key, hours = [awake, asleep]);
    return hours;
  }

  // ── A team's day ───────────────────────────────────────────────────────────
  function evaluate(team, ctx, detail) {
    const n = team.length, { week } = ctx;
    const helping = team.filter(m => m.helpingBonus).length;
    const erb = team.filter(m => m.erb).length;
    const fxs = team.map(m => skillIn(m, team, ctx));
    const pace = team.map(m => m.perHour * m.ownSpeed / Math.max(0.65, m.ownSpeed - 0.05 * helping));

    // Energy skills, first from a typical day's activations
    let toAll = 0, toOne = 0;
    const typical = team.map((m, i) => pace[i] * AWAKE_HOURS / TYPICAL_PACE * m.skillChance + Math.min(0.8 * m.storedSkills, 8 * pace[i] * m.skillChance));
    team.forEach((m, i) => { toAll += typical[i] * fxs[i].energyAll; toOne += typical[i] * fxs[i].energyOne / n; });

    const day = new Array(n), night = new Array(n);
    for (let i = 0; i < n; i++) {
      const m = team[i];
      let gain = (toAll + toOne + typical[i] * fxs[i].energySelf) * m.sleep;
      for (let j = 0; j < n; j++) if (j !== i && fxs[j].drain && m.type !== "Dark") gain -= typical[j] * fxs[j].drain;
      const h = helpHours(gain, erb, m, week.event && week.event.mealEnergy || 0);
      day[i] = pace[i] * h[0]; night[i] = pace[i] * h[1];
    }

    // Once full, a helper asleep brings only berries, and its skill can't activate
    const roomy = team.map((m, i) => Math.min(night[i], m.carry / m.itemsPerHelp));
    const procs = team.map((m, i) => day[i] * m.skillChance + stored(roomy[i] * m.skillChance, m.storedSkills));
    // Nuzzle: a teammate may activate its skill too
    fxs.forEach((fx, i) => { if (fx.skillHelps) { const k = procs[i]; team.forEach((m, j) => { procs[j] += k / n * (1 - (1 - m.skillChance) ** fx.skillHelps); }); } });
    const extra = new Array(n).fill(0);
    let pot = 0, potProcs = 0, tasty = 0, tastyProcs = 0, skills = 0, berries = 0, zone = 0;
    const supply = detail ? new Float64Array(ctx.ingNames.length) : ctx.supply.fill(0), parts = detail ? [] : null; // a new list for each of thousands of teams is slow
    for (let i = 0; i < n; i++) {
      const fx = fxs[i], k = procs[i];
      const helps = k * (fx.helpsAll + fx.helpsOne / n);
      if (helps) for (let j = 0; j < n; j++) extra[j] += helps;
      if (fx.pot) { pot += k * fx.pot * (week.camp ? CAMP.pot : 1); potProcs += k; }
      if (fx.tasty) { tasty += k * fx.tasty; tastyProcs += k; }
      zone += k * fx.zone;
    }
    // Psystrike's bonus grows all week: its average, or what there is by Sunday
    const mago = zone ? 1 + Math.min(ZONE_MOST, zone * (week.sunday ? 6.5 : 3)) / 100 : 1;
    const worthOf = m => m.eachBerry * (m.berry === "Mago" ? mago : 1);
    const allBerries = team.reduce((t, m) => t + worthOf(m), 0);
    for (let i = 0; i < n; i++) {
      const m = team[i], fx = fxs[i], k = procs[i], each = worthOf(m);
      const helps = day[i] + roomy[i] + extra[i];
      const ownBerries = (helps * (1 - m.ingChance) + night[i] - roomy[i]) * m.drops * each;
      let burst = fx.berries || fx.mateBerries ? k * (fx.berries * each + fx.mateBerries * (allBerries - each)) : 0;
      if (fx.once && k) burst *= 1 + (DISGUISE.times - 1) * (1 - (1 - DISGUISE.chance) ** k) / k * fx.once;
      const str = k * fx.strength;
      const made = detail ? new Float64Array(supply.length) : supply;
      const ingHelps = helps * m.ingChance;
      for (const x of m.finds) made[x] += ingHelps * m.ings[x];
      if (fx.ings) for (let x = 0; x < supply.length; x++) made[x] += k * fx.ings[x];
      if (detail) for (let x = 0; x < supply.length; x++) supply[x] += made[x];
      berries += ownBerries + burst; skills += str;
      if (detail) parts.push({ berries: ownBerries + burst, skill: str, made, procs: k, fx });
    }
    // How often the dish can be made from what they find. Sunday's pot is double, and a week's
    // finds can be saved for it.
    const dish = ctx.dish, room = potRoom(week);
    let times = 0, covered = 0;
    if (dish) for (const [x, need] of dish.needs) covered += Math.min(1, supply[x] * (week.sunday ? 7 / MEALS : 1) / need) / dish.needs.length;
    if (dish) {
      // Pot skills last until the next meal, so a dish that doesn't fit waits for enough of them
      times = dish.size <= room ? MEALS : pot ? MEALS * atLeast(Math.ceil((dish.size - room) / (pot / potProcs)), potProcs / MEALS) : 0;
      for (const [x, need] of dish.needs) times = Math.min(times, supply[x] * (week.sunday ? 7 : 1) / need);
    }
    const tastier = tastyFactor(tastyProcs / MEALS, tastyProcs ? tasty / tastyProcs : 0, week.sunday);
    const eventDish = week.event && week.event.dish || 1, forStrength = week.goal === "strength";
    // The day's meals: the chosen dish or the one that adds the most, then others with what's left
    let menu = null, total = 0;
    if (forStrength || detail) {
      const left = ctx.left, days = week.sunday ? 7 : 1;
      for (let x = 0; x < left.length; x++) left[x] = supply[x] * days;
      let meals = MEALS, strong = 0;
      menu = detail ? [] : null;
      let bigMeals = 0; // cooked in a pot made bigger by a skill
      // Over the week it can be a dish now and then; Sunday is three meals, so whole ones
      const canCook = d => {
        let t = d.size <= room ? meals : pot ? Math.min(meals, MEALS * atLeast(Math.ceil((d.size - room) / (pot / potProcs)), potProcs / MEALS) - bigMeals) : 0;
        for (const [x, need] of d.needs) t = Math.min(t, left[x] / need);
        return week.sunday ? Math.floor(t + 0.05) : t;
      };
      const cook = (d, t) => {
        for (const [x, need] of d.needs) left[x] -= t * need;
        meals -= t; strong += t * d.strong;
        if (d.size > room) bigMeals += t;
        if (menu) menu.push({ dish: d, times: t });
      };
      const first = dish ? canCook(dish) : 0;
      if (first > 0) cook(dish, first);
      for (let n = dish ? 1 : 0; n < MENU && meals > RARELY; n++) {
        let pick = null, often = 0, high = 0;
        for (const d of ctx.byStrength) {
          if (meals * d.strong <= high) break; // weaker ones can't add more
          const t = canCook(d);
          if (t >= RARELY && t * d.strong > high) { pick = d; often = t; high = t * d.strong; }
        }
        if (!pick) break;
        cook(pick, often);
      }
      total = berries + skills + strong * eventDish * tastier;
    }
    const cooked = dish ? times * dish.value * eventDish * tastier : 0;
    const worth = forStrength ? total : berries + skills + cooked * DISH_FIRST;
    const score = forStrength ? total : worth + MUST * (Math.min(1, times / (week.sunday ? MEALS : 1)) + covered / 5);
    return { score, worth, times, berries, skills, tastier, pot: pot / MEALS, parts, supply: detail && supply, total, menu };
  }

  // ── Search ─────────────────────────────────────────────────────────────────
  // The game's rule: one legendary (it calls them Special Pokemon) per team, except Latias with Latios
  function together(species) {
    const l = species.filter(s => LEGENDARY.has(s));
    return l.length < 2 || (l.length === 2 && l.includes("Latias") && l.includes("Latios"));
  }
  const legal = team => together(team.map(m => m.species));

  // Who they chose for a dish ("" for the strongest team). Of two that can't go together, the one chosen last stays.
  const keptFor = (week, dish, byId) => ((week.kept || {})[dish] || []).map(id => byId.get(id)).filter(Boolean)
    .reduceRight((team, m) => legal([m, ...team]) ? [m, ...team] : team, []).slice(0, TEAM_SIZE);

  function makeContext(game, week) {
    const island = game.islands[week.island];
    const ingNames = game.ingredients.map(i => i.name);
    const ingIndex = Object.fromEntries(ingNames.map((n, i) => [n, i]));
    const open = island.expert || island.weeklyBerries;
    const recipes = game.recipes.filter(r => r.type === week.meal && r.ingredients.length)
      .map(r => ({ name: r.name, size: r.nrOfIngredients, value: r.value, strong: r.value * RECIPE_LEVELS[levelOf(week, r.name) - 1], needs: r.ingredients.map(i => [ingIndex[i.ingredient], i.amount]) }))
      .sort((a, b) => b.value - a.value);
    return {
      game, week: { ...week, expert: island.expert ? island.expertRules : null }, ingNames, ingIndex, supply: new Float64Array(ingNames.length), dish: null,
      favorites: open ? (week.berries || []).filter(Boolean) : island.berries,
      recipes, byStrength: [...recipes].sort((a, b) => b.strong - a.strong), left: new Float64Array(ingNames.length),
    };
  }

  // What the search starts from: everyone prepared for this week, and what each does alone
  function lineUp(game, roster, week) {
    const base = makeContext(game, week);
    const all = roster.filter(p => !(week.excluded || []).includes(p.id)).map(p => prepare(p, base)).filter(Boolean);
    return { base, all, solo: new Map(all.map(m => [m, evaluate([m], base, true)])) };
  }

  // The same week without the event, to compare with it
  const withoutEvent = (game, roster, week) => week.event ? lineUp(game, roster, { ...week, event: null }) : null;

  // The event's own team and the best one without the event. Either may turn out better than the best one found so far.
  function eventTeams(ctx, all, solo, usual, found) {
    const others = [], byId = new Map(all.map(m => [m.id, m]));
    if (all.length > TEAM_SIZE) {
      if (all.some(m => m.boosted) && !all.every(m => m.boosted)) {
        const t = bestFor(ctx, all, [], solo, { quick: true, want: EVENT_TEAM });
        if (t.team.some(m => m.boosted)) others.push(["event", t]);
      }
      if (usual) {
        const t = bestFor({ ...usual.base, dish: ctx.dish }, usual.all, [], usual.solo);
        others.push(["usual", { ...t, team: t.team.map(m => byId.get(m.id)), locked: [], bench: found.bench, passed: null }]);
      }
    }
    const score = t => evaluate(t.team, ctx).score, fine = t => ctx.week.goal === "strength" || !t.team.some(m => m.legendary && !m.favorite);
    return { others, best: others.reduce((a, [, t]) => score(t) > score(a) + 0.5 && fine(t) ? { ...t, passed: a.passed } : a, found) };
  }

  const WANTED = 1e6; // each helper with the event's bonus, for the event's team: worth up to 10% of making the dish daily
  const MUCH_WORSE = 0.25; // another option this much weaker isn't worth showing
  const EVENT_TEAM = 2; // how many helpers with the event's bonus its own team tries to have
  // onBest gets the best team for each dish as soon as they're known; the other teams take longer
  function plan(game, roster, week, onBest) {
    F.setGame(game);
    if (week.goal === "strength") return strongest(game, roster, week, onBest);
    const { base, all, solo } = lineUp(game, roster, week);
    const room = potRoom(week);
    const extraRoom = Math.max(0, ...all.map(m => solo.get(m).parts[0].fx.pot)) * 2 * (week.camp ? CAMP.pot : 1);
    const reliable = o => o.times >= 0.95 && o.dish.size <= room;

    const options = [];
    let good = 0, tried = 0;
    for (const dish of base.recipes) {
      if (dish.size > room + extraRoom || good >= 3 || tried >= 24) continue;
      tried++;
      const found = bestFor({ ...base, dish }, all, [], solo);
      if (found.times < 0.3) continue;
      const option = { dish, ...found };
      if (reliable(option)) good++;
      options.push(option);
    }
    // Up to three they can count on, plus the biggest one that depends on luck or saving up
    let chosen = [...options.filter(reliable).slice(0, 3), ...options.filter(o => !reliable(o)).slice(0, 1)];
    if (!chosen.some(reliable)) chosen = options.slice(0, 4);
    if (!chosen.length && all.length) chosen = [{ dish: null, ...bestFor(base, all, [], solo) }];

    if (onBest) onBest({ options: chosen.map(o => {
      const d = { ...describe({ ...base, dish: o.dish }, o, room), kinds: ["best"], versusBest: 0 };
      return { ...d, teams: [d] };
    }) });

    const usual = withoutEvent(game, roster, week);
    const byId = new Map(all.map(m => [m.id, m]));
    return { options: chosen.map(o => {
      const ctx = { ...base, dish: o.dish }, teams = [];
      const add = (kind, found) => {
        const same = teams.find(t => t.found.team.length === found.team.length && t.found.team.every(m => found.team.includes(m)));
        if (same) same.kinds.push(kind); else teams.push({ kinds: [kind], found });
      };
      const { others, best } = eventTeams(ctx, all, solo, usual, o);
      // Someone else for the two who add the most: a different team, not the same one with a swap
      if (all.length > TEAM_SIZE + 2) {
        const without = m => evaluate(best.team.filter(x => x !== m), ctx).score;
        const key = new Set([...best.team].sort((a, b) => without(a) - without(b)).slice(0, 2));
        const t = bestFor(ctx, all, [], solo, { quick: true, allowed: m => !key.has(m) });
        if (t.team.length === TEAM_SIZE) others.push(["other", t]);
      }
      // week.kept = {dish name: ids they chose for it}. It adds their own team to that dish, and never
      // changes which dishes are offered or who cooks the others.
      const locked = keptFor(week, o.dish ? o.dish.name : "", byId);
      if (locked.length) teams.push({ kinds: ["yours"], found: bestFor(ctx, all.filter(m => !locked.includes(m)), locked, solo) });
      // Kept apart from "yours" even with the same members, so there is always a way back
      const yours = teams.splice(0);
      add("best", best);
      for (const [kind, t] of others) add(kind, t);
      const top = evaluate(best.team, ctx, true);
      const list = [...yours, ...teams].map(({ kinds, found }) => {
        const d = describe(ctx, { dish: o.dish, ...found }, room);
        const worse = top.worth ? evaluate(found.team, ctx).worth / top.worth - 1 : 0;
        return { ...d, kinds, worse, versusBest: top.total ? d.total / top.total - 1 : 0 };
      }).filter(t => t.kinds[0] !== "other" || (t.worse > -MUCH_WORSE && t.times >= top.times * 0.5));
      return { ...list[0], teams: list };
    }) };
  }

  // Every dish of one kind, the biggest first, each with the team Dream Team would give it this week. Unlike plan, it
  // leaves none out: a dish the pot can't hold or the Box can't supply comes with whoever gets closest to it.
  // onFound gets the ones known so far. Returns {of: how many there are, dishes}.
  function dishTeams(game, roster, week, onFound) {
    F.setGame(game);
    week = { ...week, goal: "dish", sunday: false };
    const { base, all, solo } = lineUp(game, roster, week), room = potRoom(week), of = base.recipes.length, dishes = [];
    if (!all.length) return { of, dishes };
    const usual = withoutEvent(game, roster, week);
    for (const dish of base.recipes) {
      const ctx = { ...base, dish }, { best } = eventTeams(ctx, all, solo, usual, bestFor(ctx, all, [], solo));
      dishes.push({ ...describe(ctx, { ...best, dish }, room, false), level: levelOf(week, dish.name), strong: dish.strong });
      if (onFound) onFound({ of, dishes: [...dishes] });
    }
    return { of, dishes };
  }

  // The five that give the most strength a day, whatever they cook, and other teams to compare with.
  // One option without a dish of its own, in the same shape as plan's.
  function strongest(game, roster, week, onBest) {
    const { base, all, solo } = lineUp(game, roster, week);
    if (!all.length) return { options: [] };
    const room = potRoom(week), byId = new Map(all.map(m => [m.id, m]));
    const total = team => evaluate(team, base).total;
    const found = bestFor(base, all, [], solo);
    if (onBest) { const d = { ...describe(base, { dish: null, ...found }, room), kinds: ["best"], versusBest: 0 }; onBest({ options: [{ ...d, teams: [d] }] }); }
    let { others, best } = eventTeams(base, all, solo, withoutEvent(game, roster, week), found);
    if (all.length > TEAM_SIZE) {
      // The team for the biggest dish they can count on, the same one plan gives it, to see what it gives up
      const dishWeek = { ...week, goal: "dish" }, big = lineUp(game, roster, dishWeek), usual = withoutEvent(game, roster, dishWeek);
      let tried = 0;
      for (const dish of big.base.recipes) {
        if (dish.size > room || tried++ >= 24) continue;
        const ctx = { ...big.base, dish };
        if (bestFor(ctx, big.all, [], big.solo, { quick: true }).times < 0.6) continue;
        const t = bestFor(ctx, big.all, [], big.solo);
        if (t.times < 0.95) continue;
        const { team } = eventTeams(ctx, big.all, big.solo, usual, t).best;
        others.push(["dish", { ...found, team: team.map(m => byId.get(m.id)), biggest: dish.name }]);
        break;
      }
      best = others.reduce((a, [, t]) => total(t.team) > total(a.team) + 0.5 ? t : a, best);
      if (all.length > TEAM_SIZE + 2) {
        const without = m => total(best.team.filter(x => x !== m));
        const key = new Set([...best.team].sort((a, b) => without(a) - without(b)).slice(0, 2));
        const t = bestFor(base, all, [], solo, { quick: true, allowed: m => !key.has(m) });
        if (t.team.length === TEAM_SIZE) others.push(["other", t]);
      }
    }
    const teams = [], top = total(best.team);
    const add = (kind, found) => {
      const same = teams.find(t => t.found.team.length === found.team.length && t.found.team.every(m => found.team.includes(m)));
      if (same) { same.kinds.push(kind); if (found.biggest) same.biggest = found.biggest; } else teams.push({ kinds: [kind], found, biggest: found.biggest });
    };
    add("best", best);
    for (const [kind, t] of others) add(kind, t);
    const locked = keptFor(week, "", byId);
    if (locked.length) teams.unshift({ kinds: ["yours"], found: bestFor(base, all.filter(m => !locked.includes(m)), locked, solo) });
    const list = teams.map(({ kinds, found, biggest }) => {
      // The biggest dish's team cooks that one first, whatever else would add more
      const dish = kinds[0] === "dish" ? base.recipes.find(d => d.name === biggest) : null;
      const d = { ...describe({ ...base, dish }, { dish, ...found }, room), dish: null, needs: [], needsPotSkill: false };
      return { ...d, kinds, biggest: d.menu.some(m => m.name === biggest) ? biggest : undefined, versusBest: top ? d.total / top - 1 : 0 };
    })
      .filter(t => t.kinds[0] !== "other" || t.versusBest > -MUCH_WORSE);
    return { options: [{ ...list[0], teams: list }] };
  }

  // Who to raise: what one more step (candies to the next unlock, a seed or a mint) on each Pokemon would add to the
  // strongest team, in strength a day. Someone off the team counts if the step gets them in. Returns {total, berries, skills, event, team, steps: [{kind, id, gain, team, ...}]}: the most strength for each candy first;
  // seeds and mints, the most strength first. onFound gets a first answer before the longer search.
  // week.boost: a Candy Boost (see Formulas.nextSteps). It halves the candies but takes far more Dream Shards, so
  // shards are what runs out: the most strength for each shard goes first, with one level per Pokemon.
  // Under 1% of the team's strength it's smaller than the estimate's own error, so it isn't offered
  const WORTH_IT = 0.01, LOOK_CLOSER = 10; // how many of each kind get a closer look
  const SHOWN = { candy: LOOK_CLOSER, main: 1, sub: 1, mint: 1 };
  function raises(game, roster, week, onFound) {
    F.setGame(game);
    const { base, all, solo } = lineUp(game, roster, { ...week, goal: "strength", sunday: false });
    if (all.length < TEAM_SIZE) return { total: 0, steps: [] };
    const { improve, seatIn } = swapper(base), now = improve(bestFor(base, all, [], solo).team, all), seat = m => seatIn(now.team, m);
    const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
    const steps = [];
    for (const m of all) for (const { options, ...step } of F.nextSteps(m.p, week.boost)) {
      const after = options.map(p => prepare(p, base));
      steps.push({ ...step, id: m.id, after, gain: mean(after.map(x => Math.max(0, seat(x).total - now.total))), joins: !now.team.includes(m) });
    }
    const worth = s => s.kind === "candy" ? s.gain / (week.boost ? s.shards : s.candy) : s.gain, enough = s => s.gain > now.total * WORTH_IT;
    const refine = (list, look) => list.map(s => {
      const found = s.after.map(x => look(x, all.map(y => y.id === x.id ? x : y))), gain = mean(found.map(f => Math.max(0, f.total - now.total)));
      return gain > s.gain || !s.team ? { ...s, gain: Math.max(gain, s.gain), team: found[0].team.map(m => m.id) } : s;
    }).sort((a, b) => worth(b) - worth(a));
    // The ones to show get the same search as the Dream Team, since a stronger member can change who goes with them
    const again = (x, pool) => { solo.set(x, evaluate([x], base, true)); return improve(bestFor(base, pool, [], solo).team, pool); };
    const { berries, skills } = evaluate(now.team, base), parts = { berries, skills, event: fromEvent(base, now.team, now.total) }; // as in eventIslands
    const answer = lists => ({ total: now.total, ...parts, team: now.team.map(m => m.id), steps: lists.flat().filter(enough).map(({ after, ...s }) => s) });
    const near = kind => {
      const list = steps.filter(s => s.kind === kind && s.gain > now.total * WORTH_IT / 3).sort((a, b) => worth(b) - worth(a)).slice(0, LOOK_CLOSER);
      const closer = refine(list, (x, pool) => improve(seat(x).team, pool)).filter((s, i, all) => all.findIndex(x => x.id === s.id) === i);
      return closer.slice(0, SHOWN[kind]);
    };
    const found = Object.keys(SHOWN).map(near);
    if (onFound) onFound(answer(found));
    return answer(found.map(list => refine(list, again)));
  }

  // How many other islands each of those steps helps on too, since candies and seeds can't be taken back: their
  // strongest team with the same dishes and pot, without this week's event. Adds {also, of} to each step.
  function raisesElsewhere(game, roster, week, steps) {
    F.setGame(game);
    const others = Object.keys(game.islands).filter(i => i !== week.island && !game.islands[i].expert && !game.islands[i].weeklyBerries);
    const also = steps.map(() => 0);
    for (const island of others) {
      const { base, all, solo } = lineUp(game, roster, { ...week, island, berries: [], bonus: "", event: null, goal: "strength", sunday: false });
      const { improve, seatIn } = swapper(base), now = improve(bestFor(base, all, [], solo, { quick: true }).team, all);
      steps.forEach((s, i) => {
        const m = all.find(x => x.id === s.id), step = m && F.nextSteps(m.p, week.boost).find(x => x.kind === s.kind && x.to === s.to);
        if (step && step.options.some(p => { const x = prepare(p, base); return improve(seatIn(now.team, x).team, all.map(y => y.id === x.id ? x : y)).total > now.total * (1 + WORTH_IT); })) also[i]++;
      });
    }
    return steps.map((s, i) => ({ ...s, also: also[i], of: others.length }));
  }

  // The long run: on each island whose favorites never change, the strongest team there is today, and who is worth
  // evolving and raising to Lv. 60. What Snorlax wants to eat changes every week, so each number is the average of the three
  // kinds of dish. No event, camp ticket or Sunday. Returns {of: how many islands, islands: [{island, total, teams: {meal: [ids]}, team: [ids]}],
  // builds: [{id, into, to, candy, evolve, needs, shards, gains: {island: strength a day}, share}]}, the most first: share is what
  // it adds on average over the islands, as a part of each one's strength. onFound gets each island's strength as it's known.
  const fixedIslands = game => Object.keys(game.islands).filter(i => !game.islands[i].expert && !game.islands[i].weeklyBerries);
  const PLAN_MEALS = ["curry", "salad", "dessert"], PLAN_LOOK = 5, SAME_LINE = 0.7;
  function islandPlan(game, roster, week, onFound) {
    F.setGame(game);
    const names = fixedIslands(game), islands = [];
    if (roster.length < TEAM_SIZE) return { islands, of: names.length, builds: [] };
    const later = roster.flatMap(p => !game.species[p.species] ? [] : F.lastForms(p.species)
      .filter(into => into !== p.species || (p.level || 1) < F.COVER_LEVEL).map(into => ({ id: p.id, into, p, after: F.evolved(p, F.COVER_LEVEL, into) })));
    const key = b => b.id + "|" + b.into, spots = [];
    for (const island of names) {
      const totals = {}, teams = {};
      for (const meal of PLAN_MEALS) {
        const { base, all, solo } = lineUp(game, roster, islandWeek(week, island, meal));
        const { improve, seatIn } = swapper(base), now = improve(bestFor(base, all, [], solo, { quick: true }).team, all);
        totals[meal] = now.total; teams[meal] = now.team.map(m => m.id);
        const gains = new Map(later.map(b => { const x = prepare(b.after, base); return [key(b), { x, gain: Math.max(0, seatIn(now.team, x).total - now.total) }]; }));
        spots.push({ island, all, now, improve, seatIn, gains });
      }
      const total = PLAN_MEALS.reduce((t, m) => t + totals[m], 0) / PLAN_MEALS.length;
      islands.push({ island, total, teams, team: teams[PLAN_MEALS.reduce((a, b) => totals[b] > totals[a] ? b : a)] });
      if (onFound) onFound({ islands: [...islands], of: names.length, builds: null });
    }
    const totalOf = Object.fromEntries(islands.map(i => [i.island, i.total]));
    const add = look => b => {
      const gains = {};
      for (const s of spots) gains[s.island] = (gains[s.island] || 0) + look(s, b) / PLAN_MEALS.length;
      return { ...b, gains, share: names.reduce((t, i) => t + gains[i] / totalOf[i], 0) / names.length };
    };
    const first = later.map(add((s, b) => s.gains.get(key(b)).gain));
    // A closer look at the ones that add the most on each island and overall: a stronger member can change who goes along
    const top = (by, n) => [...first].sort((a, b) => by(b) - by(a)).slice(0, n), close = new Set([...top(b => b.share, 2 * PLAN_LOOK), ...names.flatMap(i => top(b => b.gains[i], PLAN_LOOK))]);
    const list = found => found.filter(b => names.some(i => b.gains[i] > totalOf[i] * WORTH_IT)).sort((a, b) => b.share - a.share)
      .filter((b, i, all) => all.findIndex(x => x.id === b.id) === i) // of what one could become, the best
      .map(({ p, after, ...b }) => {
        const cost = F.levelUpCost(p, after.level) || { candy: 0, shards: 0 }, grow = F.evolveCost(p.species, b.into);
        return { ...b, line: F.candyOf(p.species), to: after.level, candy: cost.candy, shards: cost.shards, evolve: grow.candy, needs: grow.needs };
      })
      // Two of a line spend the same candies: the cheaper one, unless it does clearly less
      .filter((b, i, all) => !all.some(x => x.line === b.line && x.candy + x.evolve < b.candy + b.evolve && x.share > b.share * SAME_LINE))
      .map(({ line, ...b }) => b);
    if (onFound) onFound({ islands, of: names.length, builds: list([...close]) });
    const builds = list([...close].map(add((s, b) => { const { x, gain } = s.gains.get(key(b)); return Math.max(gain, s.improve(s.seatIn(s.now.team, x).team, s.all.map(y => y.id === x.id ? x : y)).total - s.now.total); })));
    return { islands, of: names.length, builds };
  }
  // A usual week on an island, with an event's bonus (SleepEvents.joinBonus) if there is one
  const islandWeek = (week, island, meal, event = null) => ({ pot: week.pot, recipeLevel: week.recipeLevel, recipeLevels: week.recipeLevels,
    island, meal, berries: [], bonus: "", event, excluded: [], goal: "strength", sunday: false });

  // How strong their best team is during an event on each of islandPlan's islands, the average of the three kinds of dish too.
  // bonuses: {island: the event's bonus there, or null}. Returns {of, islands: [{island, total, berries, skills, event, team: [ids]}]}:
  // berries, skills and event are the parts of total that come from each (the rest is dishes; the event's is inside them).
  function eventIslands(game, roster, week, bonuses, onFound) {
    F.setGame(game);
    const names = fixedIslands(game), islands = [];
    if (roster.length < TEAM_SIZE) return { islands, of: names.length };
    for (const island of names) {
      const found = PLAN_MEALS.map(meal => {
        const { base, all, solo } = lineUp(game, roster, islandWeek(week, island, meal, bonuses[island] || null));
        const best = swapper(base).improve(bestFor(base, all, [], solo, { quick: true }).team, all), { berries, skills } = evaluate(best.team, base);
        return { ...best, berries, skills, event: fromEvent(base, best.team, best.total) };
      }), mean = part => found.reduce((t, f) => t + f[part], 0) / found.length;
      islands.push({ island, total: mean("total"), berries: mean("berries"), skills: mean("skills"), event: mean("event"), team: found.reduce((a, b) => b.total > a.total ? b : a).team.map(m => m.id) });
      if (onFound) onFound({ islands: [...islands], of: names.length });
    }
    return { islands, of: names.length };
  }
  // What new Pokemon would bring to those teams: {id: {now, later}}, each {into, island, share} for the island where it
  // adds the most (share: as a part of that team's strength, averaged over the kinds of dish), or null under 1%.
  // now: as it is; later: evolved and at Lv. 60. Each one alone, without the other new ones.
  function newcomers(game, roster, week, list) {
    F.setGame(game);
    const ids = new Set(list.map(p => p.id)), box = roster.filter(p => !ids.has(p.id)), out = {}, tries = [];
    for (const p of list) if (game.species[p.species]) {
      out[p.id] = { now: null, later: null };
      tries.push({ id: p.id, when: "now", into: p.species, after: p });
      for (const into of F.lastForms(p.species)) tries.push({ id: p.id, when: "later", into, after: F.evolved(p, F.COVER_LEVEL, into) });
    }
    if (box.length < TEAM_SIZE) return out;
    for (const island of fixedIslands(game)) {
      const spots = PLAN_MEALS.map(meal => {
        const { base, all, solo } = lineUp(game, box, islandWeek(week, island, meal)), { improve, seatIn } = swapper(base);
        return { base, all, improve, seatIn, now: improve(bestFor(base, all, [], solo, { quick: true }).team, all) };
      }), total = spots.reduce((t, s) => t + s.now.total, 0);
      for (const t of tries) {
        const seats = spots.map(s => s.seatIn(s.now.team, prepare(t.after, s.base)));
        let gain = seats.reduce((g, seat, i) => g + Math.max(0, seat.total - spots[i].now.total), 0);
        if (gain > total * WORTH_IT / 3) gain = seats.reduce((g, seat, i) => g + Math.max(0, spots[i].improve(seat.team, spots[i].all).total - spots[i].now.total), 0);
        const share = gain / total, was = out[t.id][t.when];
        if (share > WORTH_IT && (!was || share > was.share)) out[t.id][t.when] = { into: t.into, island, share };
      }
    }
    return out;
  }

  // Who to send to Nap Island: those already on their strongest team on one of islandPlan's islands (the average of the kinds of
  // dish too), or who'd get on it at a level near enough. On it means with most
  // kinds of dish. goalsOf(p): the levels to look at, [level]. Returns [{id, uses: [islands
  // where it's on the team today], goals: [{to, share, joins: [islands where it'd be on it by then]}]}]: share is what that level
  // adds, as a part of each island's strength, averaged over all of them. Goals that add nothing are left out.
  function napPicks(game, roster, week, goalsOf) {
    F.setGame(game);
    const names = fixedIslands(game), out = new Map();
    if (roster.length < TEAM_SIZE) return [];
    const later = roster.filter(p => game.species[p.species]).flatMap(p => goalsOf(p).map(to => ({ id: p.id, to, after: F.changed(p, { level: to }), share: 0, joins: new Set() })));
    const uses = new Map(roster.map(p => [p.id, new Set()]));
    for (const island of names) {
      const spots = PLAN_MEALS.map(meal => {
        const { base, all, solo } = lineUp(game, roster, islandWeek(week, island, meal)), { improve, seatIn } = swapper(base);
        return { base, seatIn, now: improve(bestFor(base, all, [], solo, { quick: true }).team, all) };
      }), total = spots.reduce((t, s) => t + s.now.total, 0);
      for (const p of roster) if (spots.filter(s => s.now.team.some(m => m.id === p.id)).length > PLAN_MEALS.length / 2) uses.get(p.id).add(island);
      for (const l of later) {
        const gain = spots.reduce((t, s) => t + Math.max(0, s.seatIn(s.now.team, prepare(l.after, s.base)).total - s.now.total), 0) / total;
        l.share += gain / names.length;
        if (gain > WORTH_IT) l.joins.add(island);
      }
    }
    for (const { id, to, share, joins } of later) {
      const on = [...uses.get(id)];
      if (!(share > 0) || !on.length && !joins.size) continue;
      if (!out.has(id)) out.set(id, { id, uses: on, goals: [] });
      out.get(id).goals.push({ to, share, joins: [...joins] });
    }
    return [...out.values()];
  }

  // A team they chose themselves, as it is: nobody is changed, and one to five can be on it. Returns {ids, team: the same shape as plan's,
  // adds: {id: what the team would lose without it}, seats: [{out: id, or null for a free spot, options: [{id, strength: what the change
  // adds}], the best first}], steps: [{kind, id, gain, ...}] what one more step on each (Formulas.nextSteps) adds}, all in strength a day.
  function check(game, roster, week, ids) {
    F.setGame(game);
    const base = makeContext(game, { ...week, goal: "strength", excluded: [] }), known = new Map(roster.map(p => [p.id, p]));
    const all = roster.map(p => prepare(p, base)).filter(Boolean), byId = new Map(all.map(m => [m.id, m]));
    const team = [...new Set(ids)].map(id => byId.get(id)).filter(Boolean).slice(0, TEAM_SIZE), total = t => t.length ? evaluate(t, base).total : 0, now = total(team);
    const others = all.filter(m => !team.includes(m));
    const seat = (out, rest) => ({ out, options: others.map(m => [...rest, m]).filter(legal).map(t => ({ id: t[t.length - 1].id, strength: total(t) - now })).sort((a, b) => b.strength - a.strength) });
    const without = m => team.filter(x => x !== m);
    return {
      ids: team.map(m => m.id),
      team: team.length ? { ...describe(base, { dish: null, team, locked: [], bench: [], times: 0, passed: null }, potRoom(week), false), dish: null, kinds: ["mine"] } : null,
      adds: Object.fromEntries(team.map(m => [m.id, now - total(without(m))])),
      seats: [...team.map(m => seat(m.id, without(m))), ...(team.length < TEAM_SIZE ? [seat(null, team)] : [])],
      steps: team.flatMap(m => F.nextSteps(known.get(m.id)).map(({ options, ...s }) => ({ ...s, id: m.id,
        gain: options.reduce((t, p) => t + Math.max(0, total(team.map(x => x === m ? prepare(p, base) : x)) - now), 0) / options.length })))
        .filter(s => s.gain > now * WORTH_IT).sort((a, b) => b.gain - a.gain),
    };
  }

  // Changing one member at a time, by strength a day. Two of the same id are the same Pokemon before and after a step.
  function swapper(ctx) {
    const total = t => legal(t) ? evaluate(t, ctx).total : -1;
    return {
      improve(start, pool) {
        let team = [...start], high = total(team);
        for (let better = true; better;) {
          better = false;
          for (let i = 0; i < team.length; i++) for (const m of pool) {
            if (team.some(x => x.id === m.id)) continue;
            const t = [...team]; t[i] = m; const v = total(t);
            if (v > high + 0.5) { team = t; high = v; better = true; }
          }
        }
        return { team, total: high };
      },
      // In place of their older self, or of whoever is missed least
      seatIn(team, m) {
        const own = team.findIndex(x => x.id === m.id), tries = own >= 0 ? [own] : team.map((_, i) => i);
        return tries.map(i => { const t = [...team]; t[i] = m; return { team: t, total: total(t) }; }).reduce((a, b) => b.total > a.total ? b : a);
      },
    };
  }

  // quick: a lighter search, for the other teams. allowed: who may be on it. want: how many helpers with
  // the event's bonus it should have, as long as the dish can still be made.
  function bestFor(ctx, everyone, locked, solo, { quick = false, allowed: mayGo = null, want = 0 } = {}) {
    const { week, dish } = ctx, free = mayGo ? everyone.filter(mayGo) : everyone;
    const made = (m, x) => solo.get(m).parts[0].made[x], fxOf = m => solo.get(m).parts[0].fx;
    const top = (n, by) => [...free].sort((a, b) => by(b) - by(a)).slice(0, n);
    const needs = dish ? dish.needs : [];
    const forStrength = week.goal === "strength";
    // Without a dish to aim at: whoever could cook the strongest ones, in their pot or in one a skill makes bigger
    const room = potRoom(week), bigger = room + 2 * (week.camp ? CAMP.pot : 1) * (forStrength ? Math.max(0, ...free.map(m => fxOf(m).pot)) : 0);
    const aims = forStrength ? [...ctx.byStrength.filter(d => d.size <= room).slice(0, quick ? 8 : 14), ...ctx.byStrength.filter(d => d.size > room && d.size <= bigger).slice(0, quick ? 4 : 10)] : [];
    const wanted = [...new Set(aims.flatMap(d => d.needs.map(([x]) => x)))];
    const bench = [...new Set([
      ...top(26, m => solo.get(m).berries + solo.get(m).skills),
      ...needs.flatMap(([x]) => top(9, m => made(m, x))),
      ...wanted.flatMap(x => top(quick ? 3 : 5, m => made(m, x))),
      ...top(16, m => needs.reduce((t, [x, need]) => t + Math.min(1, made(m, x) / need), 0)),
      ...top(7, m => solo.get(m).parts[0].procs * (fxOf(m).energyAll * 5 + fxOf(m).energyOne)),
      ...top(5, m => solo.get(m).parts[0].procs * (fxOf(m).helpsAll * 5 + fxOf(m).helpsOne)),
      ...top(5, m => solo.get(m).pot),
      ...top(5, m => solo.get(m).parts[0].procs * fxOf(m).tasty),
      ...top(2, m => COPIES.has(m.p.mainSkill) ? solo.get(m).parts[0].procs : 0),
      ...(want ? [...top(12, m => m.boosted ? solo.get(m).worth + 1 : 0), ...top(8, m => m.boosted ? needs.reduce((t, [x, need]) => t + Math.min(1, made(m, x) / need), 0) + 1e-6 : 0)].filter(m => m.boosted) : []),
      ...top(3, m => m.helpingBonus ? m.perHour : 0),
      ...top(6, m => m.legendary && m.favorite ? solo.get(m).worth + 1 : 0),
    ])];

    function search(fixed, allowed) {
      const pool = bench.filter(m => !fixed.includes(m) && allowed(m));
      const score = team => legal(team) ? evaluate(team, ctx).score + (want ? Math.min(want, team.filter(m => m.boosted).length) * WANTED : 0) : -1;
      const fill = team => {
        team = [...team];
        while (team.length < TEAM_SIZE) {
          let best = null, high = -1;
          for (const m of pool) { if (team.includes(m)) continue; const v = score([...team, m]); if (v > high) { high = v; best = m; } }
          if (!best) break;
          team.push(best);
        }
        return team;
      };
      const climb = (team, from = pool) => {
        let now = score(team);
        for (let better = true; better;) {
          better = false;
          for (let i = fixed.length; i < team.length; i++) {
            let pick = null, high = now + 0.5;
            for (const m of from) { if (team.includes(m)) continue; const t = [...team]; t[i] = m; const v = score(t); if (v > high) { high = v; pick = m; } }
            if (pick) { team[i] = pick; now = high; better = true; }
          }
        }
        return { team, score: now };
      };
      const fillWithout = (team, out) => { const i = pool.indexOf(out); pool.splice(i, 1); const t = fill(team); pool.splice(i, 0, out); return climb(t); };
      // Start from the best cooks for this dish as well as from scratch: a dish counts for
      // nothing until every ingredient has someone, which one-at-a-time picking can't see.
      const cooksFor = needs => {
        const cooks = [...fixed];
        for (const [x] of [...needs].sort((a, b) => b[1] - a[1])) {
          if (cooks.length >= TEAM_SIZE) break;
          const m = [...pool].sort((a, b) => made(b, x) - made(a, x)).find(m => !cooks.includes(m) && legal([...cooks, m]));
          if (m) cooks.push(m);
        }
        return cooks;
      };
      // A dish that doesn't fit also needs whoever makes the pot bigger
      const opener = fixed.length < TEAM_SIZE && [...pool].sort((a, b) => solo.get(b).pot - solo.get(a).pot)[0];
      const starts = [fixed];
      for (const d of forStrength ? aims : [dish || { size: 0, needs }]) {
        const cooks = cooksFor(d.needs), tooBig = d.size > room && opener;
        if (!forStrength || !tooBig) starts.push(cooks);
        if (tooBig) starts.push([...fixed, opener, ...cooks.filter(m => m !== opener && !fixed.includes(m))].slice(0, TEAM_SIZE));
      }
      let best = starts.map(t => climb(fill(t))).reduce((a, b) => b.score > a.score ? b : a);
      // Some better teams need two changes at once, so retry with each pair removed
      const from = quick ? [] : best.team;
      for (let i = fixed.length; i < from.length; i++) for (let j = i + 1; j < from.length; j++) {
        const t = climb(fill(from.filter((_, k) => k !== i && k !== j)));
        if (t.score > best.score) best = t;
        // ...and with someone else in one of those two spots first
        for (const out of [from[i], from[j]]) {
          const m = fillWithout(from.filter((_, k) => k !== i && k !== j), out);
          if (m.score > best.score) best = m;
        }
      }
      // Nobody left off the bench would make it stronger either
      return forStrength && !quick ? climb([...best.team], free.filter(m => !fixed.includes(m) && allowed(m))) : best;
    }

    const any = search(locked, () => true);
    let best = any, passed = null;
    const outsider = any.team.find(m => m.legendary && !m.favorite && !locked.includes(m));
    if (outsider && !forStrength) { // for strength, the strongest is the strongest
      // Prefer a legendary with a favorite berry; failing that, none
      const choices = locked.length < TEAM_SIZE
        ? bench.filter(m => m.legendary && m.favorite && !locked.includes(m) && legal([...locked, m])).sort((a, b) => solo.get(b).worth - solo.get(a).worth).slice(0, 4)
            .map(m => search([...locked, m], x => !x.legendary || x.favorite)) : [];
      const preferred = choices.length ? choices.reduce((a, b) => b.score > a.score ? b : a) : null;
      const goal = evaluate(any.team, ctx), least = Math.min(goal.times, week.sunday ? MEALS : 1) * 0.95;
      const close = t => { if (!t) return false; const e = evaluate(t.team, ctx); return e.times >= least && e.worth >= goal.worth * (1 - LEGENDARY_MARGIN); };
      const none = close(preferred) ? null : search(locked, m => !m.legendary || m.favorite);
      best = close(preferred) ? preferred : close(none) ? none : any;
      if (best !== any) passed = outsider;
    }
    const full = evaluate(best.team, ctx);
    return { team: best.team, locked, bench, times: full.times, passed };
  }

  // How much of a team's strength a day is the event's: the same five on the same week without it
  function fromEvent(ctx, team, total) {
    if (!ctx.week.event) return 0;
    const usual = makeContext(ctx.game, { ...ctx.week, event: null }), same = team.map(m => prepare(m.p, usual));
    if (ctx.dish) usual.dish = usual.recipes.find(d => d.name === ctx.dish.name);
    return total - evaluate(same, usual, true).total;
  }

  function describe(ctx, { dish, team, locked, bench, times, passed }, room, withSwaps = true) {
    const full = evaluate(team, ctx, true);
    const span = ctx.week.sunday ? 7 : 1;
    const forStrength = ctx.week.goal === "strength";
    const menu = full.menu.map(({ dish: d, times: t }) => ({ name: d.name, times: t, size: d.size, level: levelOf(ctx.week, d.name), needsPotSkill: d.size > room }));
    // Where an ingredient counts: the dish's recipe, or everything they cook in a day
    const used = dish ? dish.needs : [];
    if (!dish) for (const { dish: d, times: t } of full.menu) for (const [x, need] of d.needs) { const u = used.find(u => u[0] === x); if (u) u[1] += need * t / span; else used.push([x, need * t / span]); }
    return {
      total: full.total, menu, event: fromEvent(ctx, team, full.total),
      dish: dish && dish.name, size: dish && dish.size, value: dish && dish.value, times, berries: full.berries, skills: full.skills,
      needsPotSkill: !!dish && dish.size > room,
      needs: dish ? dish.needs.map(([x, need]) => ({ name: ctx.ingNames[x], need, found: full.supply[x] * span })) : [],
      tired: team.length > 0 && !full.parts.some(p => p.fx.energyAll || p.fx.energyOne),
      passed: passed && { id: passed.id, berry: ctx.game.species[passed.species].berry },
      members: team.map((m, i) => ({
        id: m.id, locked: locked.includes(m), favorite: m.favorite, boosted: m.boosted, skillLevel: m.skillLevel, berries: full.parts[i].berries, skill: full.parts[i].skill, reasons: reasons(m, full.parts[i], ctx, used), finds: finds(full.parts[i], ctx, used), does: does(m, full.parts[i]), counted: !NOT_COUNTED.has(m.p.mainSkill),
        swaps: !withSwaps ? [] : bench.filter(x => !team.includes(x)).map(x => ({ x, team: team.map(y => y === m ? x : y) })).filter(o => legal(o.team))
          .map(o => ({ id: o.x.id, r: evaluate(o.team, ctx) })).sort((a, b) => b.r.score - a.r.score).slice(0, 5)
          .map(o => ({ id: o.id, times: o.r.times - full.times, strength: forStrength ? o.r.total - full.total : o.r.berries + o.r.skills - full.berries - full.skills })),
      })),
    };
  }

  const NOT_ONE_THING = /^Metronome$|Skill Copy/; // their activations do different things
  // The ingredients of theirs that count, most useful first: [[name, how many a day]]
  function finds(part, ctx, used) {
    const list = used.map(([x, need]) => [ctx.ingNames[x], part.made[x], part.made[x] / need]).filter(f => f[1] >= (ctx.dish ? 1 : 3)).sort((a, b) => b[2] - a[2]).slice(0, 2);
    return list.length && list[0][2] >= 0.15 ? list.map(([name, n]) => [name, Math.round(n)]) : [];
  }
  // What their main skill is for (the drawing the app puts on it) and how many times a day
  function does(m, { fx, procs }) {
    const name = m.p.mainSkill, kind = NOT_ONE_THING.test(name) ? "any" : fx.energyAll || fx.energyOne || fx.energySelf ? "energy" : fx.pot ? "pot" : fx.tasty ? "tasty" : fx.helpsAll || fx.helpsOne || fx.skillHelps ? "helps"
      : fx.berries || fx.mateBerries || fx.zone ? "berries" : fx.strength ? "strength" : /Ingredient/.test(name) ? "ingredients" : /Dream Shard/.test(name) ? "shards" : "other";
    return { kind, times: procs };
  }
  // What each member brings, most useful first, in plain words
  function reasons(m, part, ctx, used) {
    const out = [], { fx, procs: k } = part, whole = n => Math.round(n).toLocaleString("en-US");
    const often = k >= 1.5 ? `about ${Math.round(k)} times a day` : k >= 0.75 ? "about once a day" : "less than once a day";
    const found = finds(part, ctx, used);
    if (found.length) out.push(`Finds ${found.map(([name, n]) => `${whole(n)} ${name}`).join(" and ")} a day`);
    if (NOT_ONE_THING.test(m.p.mainSkill)) out.push(`${m.p.mainSkill.replace(/ \(.*/, "")} ${often}: counted as an average of what it can do`);
    else if (fx.energyAll || fx.energyOne) out.push(`Restores the team's energy ${often}`);
    else if (fx.pot) out.push(`Makes room in the pot ${often}`);
    else if (fx.tasty) out.push(`Extra Tasty chance +${Math.round(fx.tasty)}%, ${often}`);
    else if (fx.helpsAll || fx.helpsOne) out.push(`Extra helps ${often}`);
    if (part.skill > 0) out.push(`${m.p.mainSkill}: ${whole(part.skill)} strength a day`);
    out.push(`${whole(part.berries)} strength a day from ${m.favorite ? "favorite " : ""}berries`);
    return out.slice(0, 3);
  }

  root.DreamTeam = { RECIPE_LEVELS, USUAL_LEVEL, levelOf, potRoom, CAMP, plan, evaluate, prepare, makeContext, bestFor, tastyFactor, DISH_FIRST, dishTeams, raises, raisesElsewhere, islandPlan, eventIslands, newcomers, napPicks, check, together, TEAM_SIZE };
})(typeof self !== "undefined" ? self : globalThis);
