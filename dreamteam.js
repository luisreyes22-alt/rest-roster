// Dream Team: for the week's island and dish type, finds the biggest dishes the roster can cook
// and the best five Pokemon for each, counting pot size, the day, favorite berries, main skills
// and energy.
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
  const potRoom = week => Math.round(week.pot * (week.sunday ? 2 : 1) * (week.camp ? CAMP.pot : 1));
  const MUST = 1e7; // outweighs everything else until the dish can be made daily
  // A legendary whose berry isn't a favorite must beat the alternative by more than this.
  const LEGENDARY_MARGIN = 0.15;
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
    const rules = week.expert;
    if (week.camp) perHour *= CAMP.speed;
    if (rules) perHour /= rank === 0 ? rules.mainFrequency : favorite ? 1 : rules.offFrequency;

    // Expert Mode's weekly bonus, for Pokemon with a favorite berry
    const bonus = rules && favorite ? week.bonus : null;
    // An event's bonus (events.js), for the types it names or for everyone
    const ev = week.event && (!week.event.types || week.event.types.includes(sp.type)) ? week.event : null;
    const extraIngs = (bonus !== "ingredient" ? 0 : sp.specialty === "Ingredients" || sp.specialty === "All" ? 1.5 : 1) + (ev && ev.ingredients || 0);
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
    const bonusLevel = (week.expert && rank === 0 ? 1 : 0) + (ev && ev.skillLevels || 0);
    const level = Math.max(1, Math.min((p.mainSkillLevel || 1) + bonusLevel, skill ? skill.maxLevel : 1));
    const at = (key, l = level) => (skill && skill.activations[key] ? skill.activations[key].valuesByLevel[l - 1] || 0 : 0);
    const name = p.mainSkill || "";
    const fx = { strength: at("strength") || at("mean") * (skill && skill.activations.mean && skill.activations.mean.unit === "strength" ? 1 : 0),
      berries: 0, pairedBerries: 0, energyAll: 0, energySelf: 0, energyOne: 0, helpsOne: 0, helperBoost: 0, random: 0, own: 0, pot: 0, tasty: 0, drain: 0 };
    if (/Berry Burst/.test(name)) { fx.berries = at("berries") || at("solo"); fx.pairedBerries = at("paired"); }
    if (/Energy For Everyone S/.test(name)) { fx.energyAll = at("energy"); fx.berries = at("selfBerries"); }
    else if (/Charge Energy S/.test(name)) fx.energySelf = at("energy");
    else if (/Energizing Cheer S/.test(name)) { fx.energyOne = at("energy"); fx.helpsOne = at("soloHelps"); }
    if (name === "Extra Helpful S" || name === "Skillful Help S") fx.helpsOne = at("helps");
    if (name === F.HELPER_BOOST_SKILL_NAME) fx.helperBoost = level;
    if (/Ingredient Draw S/.test(name)) fx.own = at("ingredients");
    else if (/Ingredient Magnet S|Cooking Assist S/.test(name)) fx.random = at("ingredients") || at("solo");
    if (/Cooking Power-Up S|Cooking Advance S/.test(name)) fx.pot = at("potSize") || at("solo");
    fx.tasty = at("critChance") || at("tastyChance");
    if (/^Bad Dreams/.test(name)) fx.drain = 12;

    const pool = [...new Set([...sp.ingredient0, ...sp.ingredient30, ...sp.ingredient60].filter(i => i.amount > 0).map(i => i.ingredient))];
    const drops = F.berriesPerDrop({ ...p, specialty: sp.specialty });
    const eachBerry = berryInfo ? F.berryValueAtLevel(berryInfo.value, p.level) * (bonus === "berry" ? 2.4 : favorite ? 2 : 1) * (ev && ev.berry || 1) : 0;
    return {
      id: p.id, p, species: p.species, type: sp.type, boosted: !!ev, legendary: LEGENDARY.has(p.species), favorite, perHour, ingChance, ings, fx, eachBerry,
      berryPerHelp: (1 - ingChance) * drops * eachBerry,
      itemsPerHelp: ingChance * ings.reduce((a, b) => a + b, 0) + (1 - ingChance) * drops,
      skillChance: (sp.skillPercent || 0) / 100 * trigger * mods.skill * (bonus === "skill" ? 1.25 : 1) * (ev && ev.skill || 1),
      storedSkills: sp.specialty === "Skills" || sp.specialty === "All" ? 2 : 1, // ready after a night
      carry: Math.ceil(((p.carryLimit || sp.carryLimitBase || 10) + (rules && rank === 0 ? rules.mainCarry : 0)) * (week.camp ? CAMP.carry : 1)),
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
      pot += k * fx.pot * (ctx.week.camp ? CAMP.pot : 1); tasty += k * fx.tasty;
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
    // How often the dish can be made from what they find. Sunday's pot is double, and a week's
    // finds can be saved for it.
    const dish = ctx.dish, room = potRoom(ctx.week);
    let times = 0, covered = 0;
    if (dish) for (const [x, need] of dish.needs) covered += Math.min(1, supply[x] * (ctx.week.sunday ? 7 / MEALS : 1) / need) / dish.needs.length;
    if (dish && dish.size <= room + pot / MEALS + 1e-9) {
      times = MEALS;
      for (const [x, need] of dish.needs) times = Math.min(times, supply[x] * (ctx.week.sunday ? 7 : 1) / need);
    }
    const worth = berries + skills + (dish ? times * dish.value * DISH_FIRST * (1 + tasty / 100 / MEALS) : 0);
    const score = worth + MUST * (Math.min(1, times / (ctx.week.sunday ? MEALS : 1)) + covered / 5);
    return { score, worth, times, berries, skills, pot: pot / MEALS, parts, supply };
  }

  // ── Search ─────────────────────────────────────────────────────────────────
  function legal(team, week) {
    if (!week.oneLegendary) return true;
    const l = team.filter(m => m.legendary).map(m => m.species);
    return l.length < 2 || (l.length === 2 && l.includes("Latias") && l.includes("Latios"));
  }

  function makeContext(game, week) {
    const island = game.islands[week.island];
    const ingNames = game.ingredients.map(i => i.name);
    const ingIndex = Object.fromEntries(ingNames.map((n, i) => [n, i]));
    const open = island.expert || island.weeklyBerries;
    return {
      game, week: { ...week, expert: island.expert ? island.expertRules : null }, ingNames, ingIndex, ingValues: game.ingredients.map(i => i.value), dish: null,
      favorites: open ? (week.berries || []).filter(Boolean) : island.berries,
      recipes: game.recipes.filter(r => r.type === week.meal && r.ingredients.length)
        .map(r => ({ name: r.name, size: r.nrOfIngredients, value: r.value, needs: r.ingredients.map(i => [ingIndex[i.ingredient], i.amount]) }))
        .sort((a, b) => b.value - a.value),
    };
  }

  function plan(game, roster, week) {
    F.setGame(game);
    const base = makeContext(game, week);
    const all = roster.filter(p => !(week.excluded || []).includes(p.id)).map(p => prepare(p, base)).filter(Boolean);
    const solo = new Map(all.map(m => [m, evaluate([m], base, true)]));
    const room = potRoom(week);
    const extraRoom = Math.max(0, ...all.map(m => solo.get(m).pot));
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
    // week.kept = {dish name: ids they chose for it}. Applied last, so it changes that dish's
    // team but never which dishes are offered or who cooks the others.
    chosen = chosen.map(o => {
      const locked = ((week.kept || {})[o.dish ? o.dish.name : ""] || []).map(id => all.find(m => m.id === id)).filter(Boolean).slice(0, TEAM_SIZE);
      return locked.length ? { dish: o.dish, ...bestFor({ ...base, dish: o.dish }, all.filter(m => !locked.includes(m)), locked, solo) } : o;
    });
    return { options: chosen.map(o => describe({ ...base, dish: o.dish }, o, room)) };
  }

  function bestFor(ctx, free, locked, solo) {
    const { week, dish } = ctx;
    const made = (m, x) => solo.get(m).parts[0].made[x];
    const top = (n, by) => [...free].sort((a, b) => by(b) - by(a)).slice(0, n);
    const needs = dish ? dish.needs : [];
    const bench = [...new Set([
      ...top(26, m => solo.get(m).berries + solo.get(m).skills),
      ...needs.flatMap(([x]) => top(9, m => made(m, x))),
      ...top(16, m => needs.reduce((t, [x, need]) => t + Math.min(1, made(m, x) / need), 0)),
      ...top(7, m => solo.get(m).parts[0].procs * (m.fx.energyAll * 5 + m.fx.energyOne)),
      ...top(5, m => solo.get(m).parts[0].procs * (m.fx.helperBoost * 5 + m.fx.helpsOne)),
      ...top(5, m => solo.get(m).pot),
      ...top(3, m => solo.get(m).parts[0].procs * m.fx.tasty),
      ...top(3, m => m.helpingBonus ? m.perHour : 0),
      ...top(6, m => m.legendary && m.favorite ? solo.get(m).worth + 1 : 0),
    ])];

    function search(fixed, allowed) {
      const pool = bench.filter(m => !fixed.includes(m) && allowed(m));
      const score = team => legal(team, week) ? evaluate(team, ctx).score : -1;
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
      const climb = team => {
        let now = score(team);
        for (let better = true; better;) {
          better = false;
          for (let i = fixed.length; i < team.length; i++) {
            let pick = null, high = now + 0.5;
            for (const m of pool) { if (team.includes(m)) continue; const t = [...team]; t[i] = m; const v = score(t); if (v > high) { high = v; pick = m; } }
            if (pick) { team[i] = pick; now = high; better = true; }
          }
        }
        return { team, score: now };
      };
      const fillWithout = (team, out) => { const i = pool.indexOf(out); pool.splice(i, 1); const t = fill(team); pool.splice(i, 0, out); return climb(t); };
      // Start from the best cooks for this dish as well as from scratch: a dish counts for
      // nothing until every ingredient has someone, which one-at-a-time picking can't see.
      const cooks = [...fixed];
      for (const [x] of [...needs].sort((a, b) => b[1] - a[1])) {
        if (cooks.length >= TEAM_SIZE) break;
        const m = [...pool].sort((a, b) => made(b, x) - made(a, x)).find(m => !cooks.includes(m) && legal([...cooks, m], week));
        if (m) cooks.push(m);
      }
      const starts = [fixed, cooks];
      const opener = dish && dish.size > potRoom(week) && [...pool].sort((a, b) => solo.get(b).pot - solo.get(a).pot)[0];
      if (opener && fixed.length < TEAM_SIZE) starts.push([...fixed, opener, ...cooks.filter(m => m !== opener && !fixed.includes(m))].slice(0, TEAM_SIZE));
      let best = starts.map(t => climb(fill(t))).reduce((a, b) => b.score > a.score ? b : a);
      // Some better teams need two changes at once, so retry with each pair removed
      const from = best.team;
      for (let i = fixed.length; i < from.length; i++) for (let j = i + 1; j < from.length; j++) {
        const t = climb(fill(from.filter((_, k) => k !== i && k !== j)));
        if (t.score > best.score) best = t;
        // ...and with someone else in one of those two spots first
        for (const out of [from[i], from[j]]) {
          const m = fillWithout(from.filter((_, k) => k !== i && k !== j), out);
          if (m.score > best.score) best = m;
        }
      }
      return best;
    }

    const any = search(locked, () => true);
    let best = any, passed = null;
    const outsider = any.team.find(m => m.legendary && !m.favorite && !locked.includes(m));
    if (outsider) {
      // Prefer a legendary with a favorite berry; failing that, none
      const choices = locked.length < TEAM_SIZE
        ? bench.filter(m => m.legendary && m.favorite && !locked.includes(m) && legal([...locked, m], week)).sort((a, b) => solo.get(b).worth - solo.get(a).worth).slice(0, 4)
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

  function describe(ctx, { dish, team, locked, bench, times, passed }, room) {
    const full = evaluate(team, ctx, true);
    const span = ctx.week.sunday ? 7 : 1;
    return {
      dish: dish && dish.name, size: dish && dish.size, value: dish && dish.value, times, berries: full.berries, skills: full.skills,
      needsPotSkill: !!dish && dish.size > room,
      needs: dish ? dish.needs.map(([x, need]) => ({ name: ctx.ingNames[x], need, found: full.supply[x] * span })) : [],
      tired: team.length > 0 && !team.some(m => m.fx.energyAll || m.fx.energyOne),
      passed: passed && { id: passed.id, berry: ctx.game.species[passed.species].berry },
      members: team.map((m, i) => ({
        id: m.id, locked: locked.includes(m), favorite: m.favorite, berries: full.parts[i].berries, skill: full.parts[i].skill, reasons: reasons(m, full.parts[i], ctx), counted: !NOT_COUNTED.has(m.p.mainSkill),
        swaps: bench.filter(x => !team.includes(x)).map(x => ({ x, team: team.map(y => y === m ? x : y) })).filter(o => legal(o.team, ctx.week))
          .map(o => ({ id: o.x.id, r: evaluate(o.team, ctx) })).sort((a, b) => b.r.score - a.r.score).slice(0, 5)
          .map(o => ({ id: o.id, times: o.r.times - full.times, strength: o.r.berries + o.r.skills - full.berries - full.skills })),
      })),
    };
  }

  // What each member brings, most useful first, in plain words
  function reasons(m, part, ctx) {
    const out = [], { fx } = m, k = part.procs, whole = n => Math.round(n).toLocaleString("en-US");
    const often = k >= 1.5 ? `about ${Math.round(k)} times a day` : k >= 0.75 ? "about once a day" : "less than once a day";
    if (ctx.dish) {
      const finds = ctx.dish.needs.map(([x, need]) => [part.made[x], ctx.ingNames[x], part.made[x] / need]).filter(f => f[0] >= 1).sort((a, b) => b[2] - a[2]).slice(0, 2);
      if (finds.length && finds[0][2] >= 0.15) out.push(`Finds ${finds.map(f => `${whole(f[0])} ${f[1]}`).join(" and ")} a day`);
    }
    if (fx.energyAll || fx.energyOne) out.push(`Restores the team's energy ${often}`);
    else if (fx.pot) out.push(`Makes room in the pot ${often}`);
    else if (fx.tasty) out.push(`Raises the Extra Tasty chance ${often}`);
    else if (fx.helperBoost || fx.helpsOne) out.push(`Extra helps ${often}`);
    if (part.skill > 0) out.push(`${m.p.mainSkill}: ${whole(part.skill)} strength a day`);
    out.push(`${whole(part.berries)} strength a day from ${m.favorite ? "favorite " : ""}berries`);
    return out.slice(0, 3);
  }

  root.DreamTeam = { potRoom, CAMP, plan, evaluate, prepare, makeContext, bestFor, DISH_FIRST };
})(typeof self !== "undefined" ? self : globalThis);
