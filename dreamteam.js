// Dream Team: estimates how much strength a team gives Snorlax in a day - berries, main
// skills and cooking together - and searches the roster for the best five.
//
// Plain script (needs Formulas first), run inside dreamteam-worker.js so a 500-Pokemon
// search never freezes the page. Rules come from Neroli's Lab; whatever it doesn't publish
// is left out rather than guessed (see NOT_COUNTED).
(function (root) {
  "use strict";
  const F = root.Formulas;

  const TEAM_SIZE = 5, MEALS = 3, AWAKE_HOURS = 15.5;
  const WEEKLY_CRIT = 1.1714; // average Extra Tasty multiplier over a week
  const LEGENDARY = new Set(["Raikou", "Entei", "Suicune", "Latias", "Latios", "Cresselia", "Darkrai", "Mew", "Mewtwo"]);
  const NOT_COUNTED = new Set(["Metronome", "Skill Copy", "Mimic (Skill Copy)", "Transform (Skill Copy)", "Versatile"]);

  // Energy 80+ helps more than twice as fast as the frequency the game shows.
  const paceAt = e => e >= 80 ? 0.45 : e >= 60 ? 0.52 : e >= 40 ? 0.58 : e >= 1 ? 0.66 : 1;

  // ── One Pokemon, prepared once per search ──────────────────────────────────
  function prepare(p, ctx) {
    const { game, week } = ctx;
    const sp = game.species[p.species];
    if (!sp) return null;
    const berryInfo = game.berries.find(b => b.name === sp.berry);
    const rank = week.expert ? ctx.favorites.indexOf(sp.berry) : -1; // 0 = main favorite
    const favorite = ctx.favorites.includes(sp.berry);
    let perHour = 3600 / F.freqToSecs(p.frequency);
    if (week.expert) perHour *= rank === 0 ? 1 / 0.9 : favorite ? 1 : 1 / 1.15;

    const mods = F.natureMods(p.nature, p.minted);
    const nature = (!p.minted && game.natures[p.nature]) || {};
    const has = n => F.hasUnlockedSubskill(p, n);
    const ingChance = F.ingredientChance(p);
    const trigger = 1 + (has("Skill Trigger M") ? 0.36 : 0) + (has("Skill Trigger S") ? 0.18 : 0);

    const ings = new Float64Array(ctx.ingNames.length); // per ingredient help
    const slots = F.activeIngredientSlots(p);
    for (const s of slots) {
      const real = s.options.filter(o => o.amount > 0);
      for (const o of real) ings[ctx.ingIndex[o.ingredient]] += o.amount / real.length / slots.length;
    }

    const skill = game.mainSkills[p.mainSkill];
    const bonusLevel = week.expert && rank === 0 ? 1 : 0;
    const level = Math.max(1, Math.min((p.mainSkillLevel || 1) + bonusLevel, skill ? skill.maxLevel : 1));
    const at = (key, l = level) => (skill && skill.activations[key] ? skill.activations[key].valuesByLevel[l - 1] || 0 : 0);
    const name = p.mainSkill || "";
    const fx = { strength: at("strength") || at("mean") * (skill && skill.activations.mean && skill.activations.mean.unit === "strength" ? 1 : 0),
      berries: 0, pairedBerries: 0, energyAll: 0, energySelf: 0, energyOne: 0, helpsOne: 0, helperBoost: 0, random: 0, own: 0, pot: 0, tasty: 0, drain: 0 };
    if (/Berry Burst/.test(name)) { fx.berries = at("berries") || at("solo"); fx.pairedBerries = at("paired"); }
    if (/Energy For Everyone S/.test(name)) { fx.energyAll = at("energy"); fx.berries = at("selfBerries"); }
    else if (/Charge Energy S/.test(name)) fx.energySelf = at("energy");
    else if (/Energizing Cheer S/.test(name)) { fx.energyOne = at("energy"); fx.helpsOne = at("soloHelps"); }
    if (name === "Extra Helpful S") fx.helpsOne = at("helps");
    if (name === F.HELPER_BOOST_SKILL_NAME) fx.helperBoost = level;
    if (/Ingredient Draw S/.test(name)) fx.own = at("ingredients");
    else if (/Ingredient Magnet S|Cooking Assist S/.test(name)) fx.random = at("ingredients") || at("solo");
    if (/Cooking Power-Up S|Cooking Advance S/.test(name)) fx.pot = at("potSize") || at("solo");
    fx.tasty = at("critChance") || at("tastyChance");
    if (/^Bad Dreams/.test(name)) fx.drain = 12;

    const pool = [...new Set([...sp.ingredient0, ...sp.ingredient30, ...sp.ingredient60].filter(i => i.amount > 0).map(i => i.ingredient))];
    const drops = F.berriesPerDrop({ ...p, specialty: sp.specialty });
    const eachBerry = berryInfo ? F.berryValueAtLevel(berryInfo.value, p.level) * (favorite ? 2 : 1) : 0;
    return {
      id: p.id, p, species: p.species, type: sp.type, legendary: LEGENDARY.has(p.species), favorite, perHour, ingChance, ings, fx, eachBerry,
      berryPerHelp: (1 - ingChance) * drops * eachBerry,
      itemsPerHelp: ingChance * ings.reduce((a, b) => a + b, 0) + (1 - ingChance) * drops,
      skillChance: (sp.skillPercent || 0) / 100 * trigger * mods.skill,
      storedSkills: sp.specialty === "Skills" || sp.specialty === "All" ? 2 : 1, // ready after a night
      carry: p.carryLimit || sp.carryLimitBase || 10,
      helpingBonus: has("Helping Bonus"), erb: has("Energy Recovery Bonus"),
      sleep: nature.buff === "Energy recovery" ? 1.2 : nature.nerf === "Energy recovery" ? 0.88 : 1,
      pool: pool.map(n => ctx.ingIndex[n]), skillLevel: level,
    };
  }

  // ── A team's day ───────────────────────────────────────────────────────────
  function evaluate(team, ctx, detail) {
    const n = team.length;
    const speed = 1 / (1 - 0.05 * team.filter(m => m.helpingBonus).length);
    const erb = team.filter(m => m.erb).length;
    const paired = team.some(m => m.species === "Latias") && team.some(m => m.species === "Latios");

    // Energy skills, first from a typical day's activations
    let toAll = 0, toOne = 0;
    const typical = team.map(m => m.perHour * speed * AWAKE_HOURS / 0.52 * m.skillChance);
    team.forEach((m, i) => { toAll += typical[i] * m.fx.energyAll; toOne += typical[i] * m.fx.energyOne / TEAM_SIZE; });

    const day = new Array(n), night = new Array(n);
    for (let i = 0; i < n; i++) {
      const m = team[i];
      let gain = toAll + toOne + typical[i] * m.fx.energySelf;
      for (let j = 0; j < n; j++) if (j !== i && team[j].fx.drain && m.type !== "Dark") gain -= typical[j] * team[j].fx.drain;
      let energy = Math.min(erb ? 105 : 100, 100 * m.sleep * (1 + 0.14 * erb)), awake = 0, asleep = 0;
      for (let t = 0; t < 24; t += 0.5) {
        const helps = m.perHour * speed * 0.5 / paceAt(energy);
        if (t < AWAKE_HOURS) { awake += helps; energy += gain / (AWAKE_HOURS * 2); } else asleep += helps;
        energy = Math.max(0, Math.min(150, energy - 3)); // -6 an hour
      }
      day[i] = awake; night[i] = asleep;
    }

    const procs = team.map((m, i) => day[i] * m.skillChance + Math.min(night[i] * m.skillChance, m.storedSkills));
    const extra = new Array(n).fill(0);
    let pot = 0, tasty = 0, skills = 0, berries = 0;
    const supply = new Float64Array(ctx.ingNames.length), parts = detail ? [] : null;
    for (let i = 0; i < n; i++) {
      const { fx } = team[i], k = procs[i];
      if (fx.helpsOne) for (let j = 0; j < n; j++) extra[j] += k * fx.helpsOne / TEAM_SIZE;
      if (fx.helperBoost) {
        const mates = new Set(team.filter(m => m.type === team[i].type).map(m => m.species)).size;
        const table = F.HELPER_BOOST_TABLE[Math.min(6, fx.helperBoost)];
        for (let j = 0; j < n; j++) extra[j] += k * table[Math.min(5, Math.max(1, mates)) - 1];
      }
      pot += k * fx.pot; tasty += k * fx.tasty;
    }
    for (let i = 0; i < n; i++) {
      const m = team[i], { fx } = m, k = procs[i];
      const ownBerries = (day[i] + night[i] + extra[i]) * m.berryPerHelp;
      const burst = k * (paired && fx.pairedBerries ? fx.pairedBerries : fx.berries) * m.eachBerry;
      const str = k * fx.strength;
      // Overnight, finds beyond the carry limit turn into berries only
      const kept = Math.min(1, m.carry / Math.max(1e-9, night[i] * m.itemsPerHelp));
      const ingHelps = (day[i] + night[i] * kept + extra[i]) * m.ingChance;
      const made = detail ? new Float64Array(supply.length) : supply;
      for (let x = 0; x < supply.length; x++) if (m.ings[x]) made[x] += ingHelps * m.ings[x];
      if (fx.random) for (let x = 0; x < supply.length; x++) made[x] += k * fx.random / supply.length;
      if (fx.own) for (const x of m.pool) made[x] += k * fx.own / m.pool.length;
      if (detail) for (let x = 0; x < supply.length; x++) supply[x] += made[x];
      berries += ownBerries + burst; skills += str;
      if (detail) parts.push({ berries: ownBerries + burst, skill: str, made, procs: k });
    }
    const food = cook(supply, ctx, ctx.week.pot + pot / MEALS, detail);
    const cooking = food.value * (WEEKLY_CRIT + tasty / 100 / MEALS);
    return { total: berries + skills + cooking, berries, skills, cooking, dishes: food.dishes, parts, supply };
  }

  // Cooks three meals a day from what the team finds (stock in the bag isn't known).
  function cook(supply, ctx, pot, detail) {
    const fits = ctx.recipes.filter(r => r.size <= pot);
    const tryFrom = first => {
      const left = Float64Array.from(supply), dishes = [];
      let meals = MEALS, value = 0, used = 0;
      const make = r => {
        let times = meals;
        for (const [x, need] of r.needs) times = Math.min(times, left[x] / need);
        if (times < 0.1) return;
        for (const [x, need] of r.needs) left[x] -= need * times;
        meals -= times; value += times * r.value; used += times * r.size;
        if (detail) dishes.push({ name: r.name, times });
      };
      if (first) make(first);
      for (const r of fits) { if (meals < 0.05) break; if (r !== first) make(r); }
      // Spare ingredients go in as filler, worth their own strength
      let spare = 0, worth = 0;
      for (let x = 0; x < left.length; x++) { spare += left[x]; worth += left[x] * ctx.ingValues[x]; }
      if (spare > 0) value += worth * Math.min(1, Math.max(0, pot * MEALS - used) / spare);
      return { value, dishes };
    };
    if (ctx.week.dish) return tryFrom(fits.find(r => r.name === ctx.week.dish));
    let best = tryFrom(null);
    for (let i = 1; i < fits.length && i < 10; i++) { const t = tryFrom(fits[i]); if (t.value > best.value) best = t; }
    return best;
  }

  // ── Search ─────────────────────────────────────────────────────────────────
  function legal(team, week) {
    if (!week.oneLegendary) return true;
    const l = team.filter(m => m.legendary).map(m => m.species);
    return l.length < 2 || (l.length === 2 && l.includes("Latias") && l.includes("Latios"));
  }

  function makeContext(game, week) {
    const island = game.islands[week.island];
    const levelBonus = RECIPE_LEVEL[Math.max(1, Math.min(week.recipeLevel || 1, RECIPE_LEVEL.length)) - 1];
    const ingNames = game.ingredients.map(i => i.name);
    const ingIndex = Object.fromEntries(ingNames.map((n, i) => [n, i]));
    const open = island.expert || island.weeklyBerries;
    return {
      game, week: { ...week, expert: !!island.expert }, ingNames, ingIndex, ingValues: game.ingredients.map(i => i.value),
      favorites: open ? (week.berries || []).filter(Boolean) : island.berries,
      // recipe.value already includes the recipe's own bonus
      recipes: game.recipes.filter(r => r.type === week.meal && r.ingredients.length)
        .map(r => ({ name: r.name, size: r.nrOfIngredients, value: r.value * levelBonus, needs: r.ingredients.map(i => [ingIndex[i.ingredient], i.amount]) }))
        .sort((a, b) => b.value - a.value),
    };
  }

  function plan(game, roster, week) {
    F.setGame(game);
    const ctx = makeContext(game, week);
    const all = roster.filter(p => !(week.excluded || []).includes(p.id)).map(p => prepare(p, ctx)).filter(Boolean);
    const locked = (week.locked || []).map(id => all.find(m => m.id === id)).filter(Boolean).slice(0, TEAM_SIZE);
    const isLocked = new Set(locked.map(m => m.id));
    const free = all.filter(m => !isLocked.has(m.id));
    const score = team => legal(team, week) ? evaluate(team, ctx).total : -1;

    // Shortlist: the strongest, the best cooks (overall and per ingredient) and the best support
    const solo = new Map(free.map(m => [m, evaluate([m], ctx, true)]));
    const top = (n, by) => [...free].sort((a, b) => by(b) - by(a)).slice(0, n);
    const made = (m, x) => solo.get(m).parts[0].made[x];
    const short = new Set([
      ...top(40, m => solo.get(m).berries + solo.get(m).skills),
      ...top(14, m => ctx.ingValues.reduce((s, v, x) => s + v * made(m, x), 0)),
      ...top(8, m => solo.get(m).parts[0].procs * (m.fx.energyAll * 5 + m.fx.energyOne)),
      ...top(6, m => solo.get(m).parts[0].procs * (m.fx.helperBoost * 5 + m.fx.helpsOne)),
      ...top(5, m => solo.get(m).parts[0].procs * (m.fx.tasty + m.fx.pot)),
      ...top(4, m => m.helpingBonus ? m.perHour : 0),
      ...ctx.ingNames.flatMap((_, x) => top(4, m => made(m, x))),
    ]);
    const bench = [...short];

    const fill = start => {
      const team = [...start];
      while (team.length < TEAM_SIZE) {
        let best = null, bestScore = -1;
        for (const m of bench) { if (team.includes(m)) continue; const s = score([...team, m]); if (s > bestScore) { bestScore = s; best = m; } }
        if (!best) break;
        team.push(best);
      }
      return team;
    };
    const climb = team => {
      let current = score(team);
      for (let improved = true; improved;) {
        improved = false;
        for (let i = locked.length; i < team.length; i++) {
          let pick = null, best = current + 0.5;
          for (const m of bench) { if (team.includes(m)) continue; const t = [...team]; t[i] = m; const s = score(t); if (s > best) { best = s; pick = m; } }
          if (pick) { team[i] = pick; current = best; improved = true; }
        }
      }
      return { team, total: current };
    };
    // Several starting points, so one early choice can't decide the whole team
    const starts = [locked];
    if (locked.length < TEAM_SIZE) {
      for (const r of ctx.recipes.filter(r => r.size <= week.pot).slice(0, 5)) {
        const team = [...locked];
        for (const [x] of r.needs) { if (team.length >= TEAM_SIZE) break; const m = [...bench].sort((a, b) => made(b, x) - made(a, x)).find(m => !team.includes(m) && legal([...team, m], week)); if (m) team.push(m); }
        starts.push(team);
      }
    }
    let best = { team: [], total: -1 };
    for (const s of starts) { const t = climb(fill(s)); if (t.total > best.total) best = t; }
    // Try replacing two at once among the strongest
    const strong = top(26, m => solo.get(m).total);
    for (let round = 0, again = true; again && round < 2; round++) {
      again = false;
      for (let i = locked.length; i < best.team.length; i++) for (let j = i + 1; j < best.team.length; j++)
        for (let a = 0; a < strong.length; a++) { if (best.team.includes(strong[a])) continue; for (let b = a + 1; b < strong.length; b++) {
          if (best.team.includes(strong[b])) continue;
          const t = [...best.team]; t[i] = strong[a]; t[j] = strong[b];
          const s = score(t); if (s > best.total + 0.5) { best = climb(t); again = true; }
        } }
    }

    const team = best.team, full = evaluate(team, ctx, true);
    const members = team.map((m, i) => {
      const without = team.filter(x => x !== m);
      return { id: m.id, locked: isLocked.has(m.id), impact: Math.max(0, full.total - evaluate(without, ctx).total), reasons: reasons(m, full.parts[i], ctx),
        counted: !NOT_COUNTED.has(m.p.mainSkill),
        swaps: bench.filter(x => !team.includes(x)).map(x => ({ id: x.id, total: score(team.map(y => y === m ? x : y)) })).filter(x => x.total >= 0)
          .sort((a, b) => b.total - a.total).slice(0, 5).map(x => ({ id: x.id, change: x.total - full.total })) };
    });
    const tired = team.length > 0 && !team.some(m => m.fx.energyAll || m.fx.energyOne);
    return { total: full.total, berries: full.berries, skills: full.skills, cooking: full.cooking, members, tired,
      dishes: full.dishes.map(d => ({ ...d, perWeek: Math.round(d.times * 7) })).filter(d => d.perWeek > 0) };
  }

  // What each member brings, biggest first, in plain words
  function reasons(m, part, ctx) {
    const out = [];
    const ingWorth = ctx.ingValues.reduce((s, v, x) => s + v * part.made[x], 0);
    const k = part.procs, often = k >= 1.5 ? `about ${Math.round(k)} times a day` : k >= 0.75 ? "about once a day" : "less than once a day";
    out.push([part.berries, `${Math.round(part.berries).toLocaleString("en-US")} from berries${m.favorite ? " (favorite, worth double)" : ""}`]);
    if (part.skill > 0) out.push([part.skill, `${m.p.mainSkill}: ${Math.round(part.skill).toLocaleString("en-US")}, ${often}`]);
    const best = [...part.made].map((v, x) => [v, ctx.ingNames[x]]).sort((a, b) => b[0] - a[0]).filter(i => i[0] >= 1).slice(0, 2);
    if (best.length) out.push([ingWorth * 1.5, `Finds ${best.map(([v, n]) => `${Math.round(v)} ${n}`).join(" and ")} a day`]);
    const { fx } = m;
    if (fx.energyAll || fx.energyOne) out.push([1e9, `Restores the team's energy ${often}`]);
    else if (fx.helperBoost || fx.helpsOne) out.push([1e8, `${m.p.mainSkill}: extra helps ${often}`]);
    else if (fx.tasty || fx.pot) out.push([1e8, `${m.p.mainSkill}: better cooking ${often}`]);
    return out.sort((a, b) => b[0] - a[0]).slice(0, 2).map(x => x[1]);
  }

  // Strength multiplier by recipe level (Neroli's Lab)
  const RECIPE_LEVEL = [1,1.02,1.04,1.06,1.08,1.09,1.11,1.13,1.16,1.18,1.19,1.21,1.23,1.24,1.26,1.28,1.3,1.31,1.33,1.35,1.37,1.4,1.42,1.45,1.47,1.5,1.52,1.55,1.58,1.61,1.64,1.67,1.7,1.74,1.77,1.81,1.84,1.88,1.92,1.96,2,2.04,2.08,2.13,2.17,2.22,2.27,2.32,2.37,2.42,2.48,2.53,2.59,2.65,2.71,2.77,2.83,2.9,2.97,3.03,3.09,3.15,3.21,3.27,3.34,3.39,3.43,3.48,3.52,3.58];

  root.DreamTeam = { plan, evaluate, prepare, makeContext, LEGENDARY, RECIPE_LEVEL };
})(typeof self !== "undefined" ? self : globalThis);
