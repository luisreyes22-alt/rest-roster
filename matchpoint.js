// Match Point: how the week looks against the rest of the group, in words, and whether anything is worth spending on it.
// Plain math over what the Board already has. Each player's rest of the week is their usual day, give or take how little
// we know about it, and the week is played a few thousand times with those. No percentage is shown anywhere: it hasn't
// been checked against enough finished weeks. Works in the page and in the tests.
(function (root) {
  const S = root.Sync;
  const PLAYS = 4000, PAST = 4;          // times the rest of the week is played; finished weeks that say what's usual for someone
  const PAST_COUNTS = 2;                 // those weeks together count as much as two days of this one
  const LEAST_DOUBT = 0.12, DOUBT = 0.2; // how far off a usual day can be: with plenty of days, and what few days add
  const TEAM_DOUBT = 0.2;                // the Dream Team's own estimate
  const FAVORITE = 0.65, UPHILL = 0.35, SAME = 0.05, LITTLE = 0.12;

  // The same week and numbers always give the same answer
  function dice(seed) {
    let a = parseInt(S.hash(seed), 36) >>> 0 || 1;
    const next = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  }
  const lastDay = (score, week) => score && score.power > 0 ? 7 - (S.weekEnd(score, week, 1)?.left ?? 0) : 0;
  // What someone usually adds in a day: this week's pace and their last finished weeks. null when there's nothing to go by.
  function usualDay(name, score, week, weeks) {
    const past = weeks.filter(w => w.week < week && w.scores && w.scores[name] > 0).slice(-PAST).map(w => w.scores[name] / 7);
    const days = lastDay(score, week), seen = days > 1 ? days - 1 : 0; // Monday alone says too little
    const known = seen + (past.length ? PAST_COUNTS : 0);
    if (!known) return null;
    const usual = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0;
    return { rate: ((seen ? S.paceOf(score, week) * seen : 0) + usual * (known - seen)) / known, doubt: LEAST_DOUBT + DOUBT / known };
  }
  const wordFor = chance => chance >= FAVORITE ? "favorite" : chance <= UPHILL ? "uphill" : "even";
  const helpFor = more => more < SAME ? "same" : more < LITTLE ? "little" : "lot";
  const range = list => { const s = Float64Array.from(list).sort(); return [s[Math.floor(s.length * 0.1)], s[Math.floor(s.length * 0.9)]]; };

  // scores: this week's, as on the Board; weeks: the finished ones; team: what my strongest team adds a day, with my area
  // bonus, or 0; step: {gain a day, ...} of the best Pokémon to raise, or null.
  // Returns {word, players: [{name, low, high}], moves: [{key, word, help, best}], day, chance}, or {wait: why}.
  function read({ scores, me, week, weeks, team, step, players }) {
    const scoreOf = name => scores.find(s => s.name === name), rivals = players.filter(n => n !== me && (scoreOf(n)?.power > 0 || usualDay(n, null, week, weeks)));
    const mine = scoreOf(me), day = Math.max(0, ...scores.map(s => lastDay(s, week)));
    if (!rivals.length) return { wait: "rivals" };
    const left = s => 7 - lastDay(s, week), usual = usualDay(me, mine, week, weeks);
    if (!usual && !(team > 0)) return { wait: "me" };
    const others = rivals.map(name => ({ name, score: scoreOf(name), usual: usualDay(name, scoreOf(name), week, weeks) }));
    if (others.some(o => !o.usual)) return { wait: "tuesday" };
    const roll = dice(week + "|" + JSON.stringify(scores.map(s => [s.name, s.power]))), end = (score, rate, doubt, z) => (score?.power || 0) + Math.max(0, rate * (1 + doubt * z)) * left(score);
    const ends = others.map(() => []), luck = [], top = [];
    for (let i = 0; i < PLAYS; i++) {
      luck.push(roll());
      top.push(Math.max(...others.map((o, k) => { const e = end(o.score, o.usual.rate, o.usual.doubt, roll()); ends[k].push(e); return e; })));
    }
    // Every move meets the same luck, so what differs between them is the move
    const play = (rate, doubt) => { const list = luck.map(z => end(mine, rate, doubt, z)); return { list, chance: list.filter((e, i) => e >= top[i]).length / PLAYS }; };
    const stay = usual || { rate: team, doubt: TEAM_DOUBT }, now = play(stay.rate, stay.doubt), days = left(mine);
    const free = team > stay.rate * 1.03, best = free ? team : stay.rate, moves = [{ key: "stay", chance: now.chance }];
    if (days > 0 && free) moves.push({ key: "team", chance: play(team, stay.doubt).chance });
    if (days > 0 && step?.gain > 0) moves.push({ key: "raise", chance: play(best + step.gain, stay.doubt).chance });
    // Spending has to earn it: the first is the cheapest one that does about as well as the best
    const most = Math.max(...moves.map(m => m.chance)), pick = moves.find(m => most - m.chance < SAME);
    const rest = moves.filter(m => m !== pick).sort((a, b) => b.chance - a.chance);
    return { word: wordFor(now.chance), chance: now.chance, day, moves: [pick, ...rest].map(m => ({ key: m.key, best: m === pick, word: wordFor(m.chance), help: m.key === "stay" ? "" : helpFor(m.chance - now.chance) })),
      players: [{ name: me, range: range(now.list) }, ...others.map((o, k) => ({ name: o.name, range: range(ends[k]) }))].map(p => ({ name: p.name, low: p.range[0], high: p.range[1] })) };
  }

  // The record: the first answer of each week, kept to compare with how it ended. Returns the same list when nothing changes
  function note(record, week, answer) {
    if (!answer.word || record.some(r => r.week === week)) return record;
    const mine = answer.players[0];
    return [...record, { week, day: answer.day, word: answer.word, chance: Math.round(answer.chance * 100) / 100, low: Math.round(mine.low), high: Math.round(mine.high) }].slice(-60);
  }
  // Each week noted, newest first, with what happened: {week, word, won, total, inRange}. won is null until it's closed
  function results(record, weeks, me) {
    return [...record].reverse().map(r => {
      const w = weeks.find(x => x.week === r.week), total = w?.scores?.[me] || 0;
      return { ...r, won: w ? w.winners.includes(me) : null, total, inRange: total ? total >= r.low && total <= r.high : null };
    });
  }
  root.MatchPoint = { read, note, results, usualDay, wordFor };
})(typeof self !== "undefined" ? self : globalThis);
