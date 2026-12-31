// The players' medals: one for whoever leads each count (most shinies, most Flying types…), and milestones each one reaches on
// their own. The Shiny Log and the weeks are already on the Board; of each Box only totals are shared (totals), never which
// Pokémon are in it. Plain data in and out, so it works in the page and in the tests: window.Medals.
(function (root) {
  "use strict";
  const RP = 2000, LEVEL = 50;
  const isCount = n => Number.isInteger(n) && n >= 0;

  // What a Box adds up to, for the group. A sub skill counts even if its level hasn't come yet, as the game shows it
  function totals(roster, game) {
    const count = test => roster.filter(test).length, types = {};
    const gold = p => Object.values(p.subskills || {}).filter(s => s && game.subskills[s.name]?.rarity === "gold").length;
    for (const p of roster) { const t = game.species[p.species]?.type; if (t) types[t] = (types[t] || 0) + 1; }
    return { all: roster.length, species: new Set(roster.map(p => p.species)).size, rp: count(p => +p.rp >= RP), topRp: Math.max(0, ...roster.map(p => Math.round(+p.rp) || 0)),
      level: count(p => +p.level >= LEVEL), gold: count(p => gold(p) > 0), gold3: count(p => gold(p) >= 3), shinyGold: count(p => p.isShiny && gold(p) > 0),
      skill: count(p => +p.mainSkillLevel >= (game.mainSkills[p.mainSkill]?.maxLevel || Infinity)), types };
  }
  // Someone's totals as they came from the cloud: only counts, or null
  function readTotals(text) {
    let d; try { d = JSON.parse(text); } catch (e) { return null; }
    if (!d || typeof d !== "object" || !isCount(d.all) || !d.all) return null;
    const counts = o => Object.fromEntries(Object.entries(o || {}).filter(([, n]) => isCount(n)));
    return { ...counts(d), types: counts(typeof d.types === "object" ? d.types : {}) };
  }

  // Every count that has a medal. of(player) is the number, or null when it isn't known. types: the game's, in order
  const typed = (kind, types) => types.map(type => ({ key: `${kind}-${type}`, kind, type, of: p => kind === "shiny-type" ? p.shinyTypes[type] || 0 : p.box && (p.box.types[type] || 0) }));
  const box = key => p => p.box ? p.box[key] ?? null : null;
  const counts = types => [
    { key: "shiny", kind: "shiny", of: p => p.shinies },
    { key: "shiny-species", kind: "shiny", of: p => p.shinySpecies },
    { key: "shiny-gold", kind: "shiny", of: box("shinyGold") },
    ...typed("shiny-type", types),
    ...["all", "species", "rp", "topRp", "level", "gold", "gold3", "skill"].map(key => ({ key, kind: "box", of: box(key) })),
    ...typed("box-type", types),
    { key: "wins", kind: "board", of: p => p.wins },
    { key: "streak", kind: "board", of: p => p.streak },
    { key: "power", kind: "board", of: p => p.power },
  ];
  // What each one reaches on their own, bronze, silver, gold and master
  const TIERS = ["Bronze", "Silver", "Gold", "Master"];
  const STEPS = { shiny: [10, 25, 50, 100], "shiny-types": [5, 10, 15, 18], all: [100, 200, 350, 500], species: [50, 100, 150, 200], rp: [10, 25, 50, 100], level: [10, 25, 50, 100], gold: [25, 50, 100, 200], wins: [10, 25, 50, 100] };

  // board: the shared one; boxes: {name: totals}; typeOf: the type of a species, as the Shiny Log has it written.
  // Returns {players: [{name, …counts, medals: [keys], milestones: [{key, value, tier (0 for none yet), next}]}], rows: [{key, kind,
  // type, values, winners}], missing: who hasn't shared their totals}. A medal needs two players to compare and a number above zero;
  // whoever ties gets it too.
  function read({ board, boxes, types, typeOf }) {
    const S = root.Sync, log = board.shinyLog || [], weeks = board.weeks || [];
    const players = board.players.map(name => {
      const mine = log.filter(s => s.player === name), shinyTypes = {};
      for (const s of mine) { const t = typeOf(s.species); if (t) shinyTypes[t] = (shinyTypes[t] || 0) + 1; }
      let streak = 0, run = 0;
      for (const w of weeks) { run = w.winners.includes(name) ? run + 1 : 0; streak = Math.max(streak, run); }
      return { name, box: Object.hasOwn(boxes, name) ? boxes[name] : null, shinies: mine.length + (+(board.shinyBaseCounts || {})[name] || 0), shinySpecies: new Set(mine.map(s => s.species)).size, shinyTypes,
        wins: weeks.filter(w => w.winners.includes(name)).length, streak,
        power: Math.max(0, ...weeks.map(w => +(w.scores || {})[name] || (w.winners.length === 1 && w.winners[0] === name && S.weekPower(w)) || 0)) };
    });
    const rows = counts(types).map(({ of, ...row }) => {
      const values = players.map(of), known = values.filter(v => v !== null), top = Math.max(0, ...known);
      return { ...row, values, winners: known.length > 1 && top > 0 ? players.filter((p, i) => values[i] === top).map(p => p.name) : [] };
    });
    const valueOf = (key, p, i) => key === "shiny-types" ? types.filter(t => p.shinyTypes[t]).length : rows.find(r => r.key === key).values[i];
    return { rows, missing: players.filter(p => !p.box).map(p => p.name),
      players: players.map((p, i) => ({ ...p, medals: rows.filter(r => r.winners.includes(p.name)).map(r => r.key),
        milestones: Object.entries(STEPS).map(([key, steps]) => ({ key, value: valueOf(key, p, i), steps })).filter(m => m.value !== null)
          .map(({ steps, ...m }) => { const tier = steps.filter(n => m.value >= n).length; return { ...m, tier, next: steps[tier] ?? null }; }) })) };
  }
  root.Medals = { totals, readTotals, read, TIERS, STEPS, RP, LEVEL };
})(typeof self !== "undefined" ? self : globalThis);
