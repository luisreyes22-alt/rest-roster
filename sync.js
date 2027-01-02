// What to send to the cloud and what to take from it, with no Firebase in sight, so node --test
// covers it. Each Pokémon is one cloud document holding its JSON text, so the cloud never has to
// understand (or mangle) our fields. Plain script: window.Sync.
(function (root) {
  "use strict";

  // The same Pokémon always gives the same text, whatever order its fields were written in
  function canon(value) {
    if (Array.isArray(value)) return "[" + value.map(canon).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).filter(k => value[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ":" + canon(value[k])).join(",") + "}";
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  // last: Map id -> text, as the cloud has it. Returns what to write, what to delete, and the new map.
  function diffRoster(last, roster) {
    const next = new Map(), set = [], remove = [];
    for (const p of roster) {
      if (!p || !p.id || next.has(p.id)) continue;
      const text = canon(p);
      next.set(p.id, text);
      if (last.get(p.id) !== text) set.push({ id: p.id, text });
    }
    for (const id of last.keys()) if (!next.has(id)) remove.push(id);
    return { set, remove, next };
  }

  // changes: [{type: "added" | "modified" | "removed", id, text}] from another device.
  // Keeps the Box's order: changed ones stay in place, new ones go at the end.
  function applyRemote(roster, changes) {
    const removed = new Set(), byId = new Map();
    for (const c of changes) {
      if (c.type === "removed") { removed.add(c.id); byId.delete(c.id); }
      else {
        try { byId.set(c.id, JSON.parse(c.text)); removed.delete(c.id); } catch (e) { /* unreadable: skip it */ }
      }
    }
    const out = [];
    for (const p of roster) {
      if (removed.has(p.id)) continue;
      if (byId.has(p.id)) { out.push(byId.get(p.id)); byId.delete(p.id); } else out.push(p);
    }
    for (const p of byId.values()) out.push(p);
    return out;
  }

  // The first sign-in on a device that already has Pokémon, when the account has some too.
  // "join": everyone; when the same Pokémon differs, the account's wins.
  function mergeRosters(cloud, local, choice) {
    if (choice === "cloud") return cloud.slice();
    if (choice === "local") return local.slice();
    const inCloud = new Set(cloud.map(p => p.id));
    return cloud.concat(local.filter(p => !inCloud.has(p.id)));
  }

  // How many Pokémon each first-sign-in choice removes: from this device ("cloud") or from the account ("local")
  function choiceLosses(cloud, local) {
    const inCloud = new Set(cloud.map(p => p.id)), inLocal = new Set(local.map(p => p.id));
    return { join: 0, cloud: local.filter(p => !inCloud.has(p.id)).length, local: cloud.filter(p => !inLocal.has(p.id)).length };
  }

  // What the first sign-in on this device should do without asking
  function firstStep(cloudCount, localCount) {
    if (!localCount) return "download";
    if (!cloudCount) return "upload";
    return "ask";
  }

  // A short fingerprint of a Pokémon's text, to remember what was last synced without a second copy of the Box
  function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  }

  // A device that synced before opens again: what changed here goes up, what changed elsewhere
  // comes down. base: {id: hash} as of the last sync; remote: [{id, text}]. If the same Pokémon
  // changed in both places, the account's version wins.
  function reconcile(base, local, remote) {
    const remoteById = new Map(remote.map(r => [r.id, r.text]));
    const localById = new Map(local.map(p => [p.id, canon(p)]));
    const changes = [], set = [], remove = [];
    for (const [id, text] of localById) {
      const was = base[id], there = remoteById.get(id);
      const changedHere = was === undefined || hash(text) !== was;
      if (there === undefined) {
        if (was === undefined || changedHere) set.push({ id, text }); // new here, or edited here after being removed elsewhere
        else changes.push({ type: "removed", id });                  // removed on another device
      } else if (text !== there) {
        const changedThere = was === undefined || hash(there) !== was;
        if (changedHere && !changedThere) set.push({ id, text });
        else changes.push({ type: "modified", id, text: there });
      }
    }
    for (const [id, text] of remoteById) {
      if (localById.has(id)) continue;
      if (base[id] !== undefined && hash(text) === base[id]) remove.push(id); // removed here
      else changes.push({ type: "added", id, text });
    }
    return { roster: applyRemote(local, changes), set, remove };
  }

  // Going from several Pokémon to none at once means the cloud copy was deleted, not that someone
  // removed them one by one: the Box on this device must stay. `before`, `after`: how many the account had and has.
  const accountEmptied = (before, after) => before > 1 && after === 0;

  // The fingerprints to remember once the Box and the account agree
  function baseOf(roster) {
    const out = {};
    for (const p of roster) if (p && p.id) out[p.id] = hash(canon(p));
    return out;
  }

  // ── The shared Board ──
  // A Board week runs Monday to Sunday and closes the Monday after at 4 a.m., when the game's own day ends, so
  // the last number of Sunday night still counts: then the week is written with its winner and the next one
  // starts. That's 4 a.m. where the group plays (UTC-4), wherever each device is. firestore.rules takes numbers
  // for longer than that, so it doesn't change with this. Weeks are named by
  // their Monday, "YYYY-MM-DD", and dates here are kept in UTC so the device's clock can't move them.
  const GROUP_OFFSET = 4 * 36e5, DAY_ENDS = 4 * 36e5, pad = n => String(n).padStart(2, "0");
  const dayId = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const dayOf = id => { const [y, m, d] = id.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const addDays = (id, n) => { const d = dayOf(id); d.setUTCDate(d.getUTCDate() + n); return dayId(d); };
  const mondayOf = id => addDays(id, -((dayOf(id).getUTCDay() + 6) % 7));
  const groupDay = now => dayId(new Date(now.getTime() - GROUP_OFFSET));
  // The day a number counts for: until 4 a.m. it's still the day before
  const boardDay = now => groupDay(new Date(now.getTime() - DAY_ENDS));
  // The week people are posting for at this moment
  function postingWeek(now = new Date()) { return mondayOf(boardDay(now)); }
  function revealAt(week) { return new Date(+dayOf(addDays(week, 7)) + GROUP_OFFSET + DAY_ENDS); } // the Monday after, at 4 a.m.
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function weekLabel(week) {
    const a = dayOf(week), b = dayOf(addDays(week, 6));
    return `${MONTHS[a.getUTCMonth()]} ${a.getUTCDate()} – ${a.getUTCMonth() === b.getUTCMonth() ? "" : MONTHS[b.getUTCMonth()] + " "}${b.getUTCDate()}`;
  }
  // Each year is a season. A week counts for the year it ends in, so the week of Dec 28 is the
  // first of the new year. Weeks kept before DrowsyCraft carry their year; null if unknown.
  function seasonOf(w) {
    if (w.week) return dayOf(addDays(w.week, 6)).getUTCFullYear();
    return Number.isInteger(+w.year) && +w.year > 2000 ? +w.year : null;
  }
  const seasonNow = (now = new Date()) => dayOf(addDays(postingWeek(now), 6)).getUTCFullYear();

  // Weeks logged by hand only have what was typed, like "Jul 1 - Jul 7" or "Dic 29 - Ene 05". Their Monday,
  // or null if it can't be told. The middle of the week decides, so being a day off doesn't matter.
  const MONTH_OF = { jan: 0, ene: 0, feb: 1, mar: 2, apr: 3, abr: 3, may: 4, jun: 5, jul: 6, aug: 7, ago: 7, sep: 8, set: 8, oct: 9, nov: 10, dec: 11, dic: 11 };
  function typedMonday(label, year) {
    const m = /([a-z]{3})[a-z]*\.?\s*(\d{1,2})(?!\d)(?:[^a-z\d]+(?:to\s+|al?\s+)?(?:([a-z]{3})[a-z]*\.?\s*)?(\d{1,2})(?!\d))?/i.exec(label || "");
    const from = m && MONTH_OF[m[1].toLowerCase()], to = m && m[3] ? MONTH_OF[m[3].toLowerCase()] : from;
    if (from === undefined || from === null || to === undefined || !year) return null;
    const crosses = to < from || (from === 11 && +m[2] > 28 && !m[3]); // it ends in the year it counts for
    return mondayOf(addDays(dayId(new Date(Date.UTC(crosses ? year - 1 : year, from, +m[2]))), 3));
  }
  const mondayOfWeek = w => w.week || typedMonday(w.dateLabel, seasonOf(w));
  // The season of a week being logged by hand, when no year was typed: the last one it could be
  function seasonFor(label, now = new Date()) {
    const year = seasonNow(now), monday = typedMonday(label, year);
    return monday && monday > postingWeek(now) ? year - 1 : year;
  }
  // The winner's number: typed by hand, or the highest one posted
  const weekPower = w => +w.winnerRP || Math.max(0, ...Object.values(w.scores || {}));

  // ── A season's recap ──
  // {weeks, champions, since, island, players: [{name, points, wins, streak, islands, months, top, shinies}]}, the best
  // first, or null without weeks. Every player has their own bests; null or empty where there's nothing to say.
  //   since: the Monday from which the champion stayed alone in front to the end
  //   top: their highest winning number, only when most weeks have one; before v89 weeks were kept without it
  function seasonRecap(board, year) {
    const weeks = board.weeks.filter(w => seasonOf(w) === year && w.winners.length);
    if (!weeks.length) return null;
    const share = (w, p) => w.winners.includes(p) ? 1 / w.winners.length : 0;
    const total = (list, p) => Math.round(list.reduce((t, w) => t + share(w, p), 0) * 10) / 10;
    // The names with the highest count, and that count
    const most = (list, of) => {
      const counts = {};
      for (const w of list) { const k = of(w); if (k !== null && k !== undefined && k !== "") counts[k] = (counts[k] || 0) + 1; }
      const count = Math.max(0, ...Object.values(counts));
      return { names: Object.keys(counts).filter(k => counts[k] === count), count };
    };
    const monthOf = w => { const monday = mondayOfWeek(w); return monday && dayOf(addDays(monday, 3)).getUTCMonth(); };
    const known = weeks.filter(w => weekPower(w) > 0), names = [...new Set([...board.players, ...weeks.flatMap(w => w.winners)])];
    const players = names.map(name => {
      const won = weeks.filter(w => w.winners.includes(name));
      let run = [], streak = [];
      for (const w of weeks) { run = w.winners.includes(name) ? [...run, w] : []; if (run.length > streak.length) streak = run; }
      const played = i => weeks.filter(w => w.island === i).length, best = most(won, w => w.island), least = Math.min(...best.names.map(played));
      const numbers = known.length > weeks.length / 2 ? won.filter(w => weekPower(w) > 0).sort((a, b) => weekPower(b) - weekPower(a)) : [];
      const month = most(won, monthOf);
      return { name, points: total(weeks, name), wins: won.length,
        streak: streak.length > 1 ? { length: streak.length, from: mondayOfWeek(streak[0]), to: mondayOfWeek(streak[streak.length - 1]) } : null,
        // As many wins in fewer weeks there is better
        islands: { names: best.names.filter(i => played(i) === least), wins: best.count, played: best.count ? least : 0 },
        months: { names: month.names.map(Number).sort((a, b) => a - b), wins: month.count },
        top: numbers.length ? { power: weekPower(numbers[0]), island: numbers[0].island, dateLabel: numbers[0].dateLabel } : null,
        shinies: (board.shinyLog || []).filter(s => s.player === name && /^\d{4}-\d\d-\d\d$/.test(s.date || "") && seasonOf({ week: mondayOf(s.date) }) === year).length };
    }).sort((a, b) => b.points - a.points);
    const champions = players.filter(p => p.points === players[0].points).map(p => p.name);
    let since = null;
    if (champions.length === 1) for (let i = weeks.length; i > 0; i--) {
      const list = weeks.slice(0, i), mine = total(list, champions[0]);
      if (names.some(n => n !== champions[0] && total(list, n) >= mine)) break;
      since = weeks[i - 1];
    }
    return { weeks: weeks.length, champions, since: since && since !== weeks[0] ? mondayOfWeek(since) : null, island: most(weeks, w => w.island), players };
  }
  // Each player's points after each week, adding up, in the order the weeks were played. A tied week is shared
  function pointsByWeek(weeks, players) {
    const sum = Object.fromEntries(players.map(p => [p, 0]));
    return weeks.filter(w => w.winners.length).map(w => {
      for (const n of w.winners) if (n in sum) sum[n] += 1 / w.winners.length;
      return { week: w, points: Object.fromEntries(players.map(p => [p, Math.round(sum[p] * 10) / 10])) };
    });
  }
  // Puts a week where it goes by date, oldest first: streaks and History count on that order.
  // One without a date goes by its season, and what can't be told stays where it was.
  function insertWeek(weeks, week) {
    const monday = mondayOfWeek(week), season = seasonOf(week);
    const at = weeks.findIndex(w => {
      const other = mondayOfWeek(w);
      return monday && other ? other > monday : season && seasonOf(w) ? seasonOf(w) > season : false;
    });
    return at < 0 ? [...weeks, week] : [...weeks.slice(0, at), week, ...weeks.slice(at)];
  }
  // Whether the Board already has that Monday's week, logged by hand or not, or someone removed it
  const hasWeek = (board, monday) => board.weeks.some(w => mondayOfWeek(w) === monday) || (board.removed || []).includes("week_" + monday);
  // Taking a week out is remembered (`removed`), so neither its scores nor another device bring it back
  function removeWeek(board, id) {
    const gone = board.weeks.find(w => w.id === id);
    if (!gone) return board;
    const weeks = board.weeks.filter(w => w !== gone), monday = mondayOfWeek(gone);
    const marks = [id, ...(monday && !weeks.some(w => mondayOfWeek(w) === monday) ? ["week_" + monday] : [])];
    return { ...board, weeks, removed: [...new Set([...(board.removed || []), ...marks])] };
  }
  // ...and undoing it forgets that. `before`: the Board as it was
  function restoreWeek(board, before, id) {
    const gone = before.weeks.find(w => w.id === id);
    if (!gone || board.weeks.some(w => w.id === id)) return board;
    const marks = [id, "week_" + mondayOfWeek(gone)].filter(m => !(before.removed || []).includes(m));
    const { removed, ...rest } = board, left = (removed || []).filter(m => !marks.includes(m));
    return { ...rest, ...(left.length ? { removed: left } : {}), weeks: insertWeek(board.weeks, gone) };
  }

  // Everyone with the most Drowsy Power wins (a tie shares the week)
  function winnersOf(scores) {
    const top = Math.max(0, ...scores.map(s => s.power));
    return top > 0 ? scores.filter(s => s.power === top).map(s => s.name) : [];
  }
  // How far someone is from the closest number above theirs: { by, names }, or null if nobody is ahead
  function gapAbove(scores, name) {
    const me = scores.find(s => s.name === name), above = me ? scores.filter(s => s.power > me.power) : [];
    if (!above.length) return null;
    const next = Math.min(...above.map(s => s.power));
    return { by: next - me.power, names: above.filter(s => s.power === next).map(s => s.name) };
  }
  // ── Pace ──
  // scores: [{name, power, at, days}]; days: {"YYYY-MM-DD": the last number of that day}. Drowsy Power starts
  // from nothing on Monday, so a number divided by the days it took is what someone adds a day.
  const weekDays = week => [0, 1, 2, 3, 4, 5, 6].map(n => addDays(week, n));
  // Which day of the week someone's number is from, 1 to 7. Numbers from before v94 only have the time.
  function dayNumber(score, week) {
    const all = weekDays(week), known = all.filter(d => (score.days || {})[d] > 0);
    const day = known.length ? known[known.length - 1] : boardDay(new Date(score.at || Date.now()));
    return day < all[0] ? 1 : Math.min(7, all.filter(d => d <= day).length);
  }
  // Whose number is from an earlier day than the newest one, so they aren't compared as equals: {name: its day}
  function olderNumbers(scores, week) {
    const day = s => weekDays(week)[dayNumber(s, week) - 1], real = scores.filter(s => s.power > 0), newest = real.map(day).sort().pop();
    return Object.fromEntries(real.filter(s => day(s) < newest).map(s => [s.name, day(s)]));
  }
  const paceOf = (score, week) => score.power / dayNumber(score, week);
  // Monday's number says too little about the week: the day isn't over and the first meals are small
  const hasPace = (score, week) => dayNumber(score, week) > 1;
  // What someone needs to add a day, from their last number to Sunday, to end ahead of whoever would
  // finish highest among the rest at their own pace. null without a number, a rival or days left, or with only Monday's number.
  function chase(scores, name, week) {
    const real = scores.filter(s => s.power > 0), me = real.find(s => s.name === name), others = real.filter(s => s !== me);
    if (!me || !others.length) return null;
    const day = dayNumber(me, week), left = 7 - day;
    if (!left || !hasPace(me, week)) return null;
    const end = s => s.power + paceOf(s, week) * (7 - dayNumber(s, week));
    const rival = others.reduce((a, b) => end(b) > end(a) ? b : a);
    return { rival: rival.name, need: Math.max(0, (end(rival) - me.power) / left), pace: paceOf(me, week), left, from: weekDays(week)[day - 1], ahead: me.power >= Math.max(...others.map(s => s.power)) };
  }
  // Where someone would end on Sunday, from their last number: at their own pace, and adding `perDay` each day left.
  // Without a number yet, perDay counts for the whole week. null once there are no days left.
  function weekEnd(score, week, perDay) {
    const day = score && score.power > 0 ? dayNumber(score, week) : 0, left = 7 - day;
    if (!left) return null;
    const now = day ? score.power : 0;
    return { left, pace: day > 1 ? now + paceOf(score, week) * left : null, goal: perDay > 0 ? now + perDay * left : null };
  }
  // ── Where each one plays ──
  // Everyone chooses their own island, so a week's `places` hold {uid: {name, island, bonus, dishType}}: bonus is their area
  // bonus there in %, null until they type it. Returns {island, bonus}, or null if they haven't chosen.
  function placeOf(meta, name) {
    const p = Object.values((meta && meta.places) || {}).find(x => x && x.name === name && x.island);
    return p ? { island: p.island, bonus: p.bonus >= 0 && p.bonus !== null ? p.bonus : null } : null;
  }
  // What someone's Snorlax wants to eat that week: the game gives each player their own, so it's theirs too
  // (places.{uid}.dishType). "" if they haven't chosen. Before v124 the whole group shared the week's `dishType`,
  // which says nothing about any one of them.
  function dishOf(meta, name) {
    const p = Object.values((meta && meta.places) || {}).find(x => x && x.name === name && x.dishType);
    return p ? p.dishType : "";
  }
  // The kind of dish a finished week was won with; none if winners who tied had different ones
  function dishWonWith(meta, winners) {
    const own = Object.values((meta && meta.places) || {}).some(p => p && p.dishType);
    const all = [...new Set(winners.map(n => own ? dishOf(meta, n) : (meta && meta.dishType) || ""))];
    return { own, dish: all.length === 1 ? all[0] : "" };
  }
  // ── Fair score ──
  // Each number without its area bonus, to compare players on different islands. The bonus multiplies berries, dishes
  // and strength skills alike, so it divides the whole number. Only for reference: the week goes to the highest number.
  // Returns {name: {score, first}} for who has a number and a bonus; first needs someone to compare with.
  function fairScores(meta, scores) {
    const list = scores.map(s => ({ name: s.name, power: s.power, bonus: placeOf(meta, s.name)?.bonus ?? null }))
      .filter(s => s.power > 0 && s.bonus !== null).map(s => ({ name: s.name, score: Math.round(s.power / (1 + s.bonus / 100)) }));
    const top = Math.max(0, ...list.map(s => s.score));
    return Object.fromEntries(list.map(s => [s.name, { score: s.score, first: list.length > 1 && s.score === top }]));
  }
  // The island of someone's number in a finished week. Before v111 the whole group shared the week's `island`.
  function islandIn(meta, name) {
    const mine = placeOf(meta, name), anyone = Object.values((meta && meta.places) || {}).some(p => p && p.island);
    return mine ? mine.island : !anyone && (meta && meta.island) || "";
  }
  // The island a finished week was won on; none if winners who tied were on different ones
  function wonOn(meta, winners) {
    const all = [...new Set(winners.map(n => islandIn(meta, n)))];
    return all.length === 1 ? all[0] : "";
  }
  // ── Each player's island and dish in a finished week ──
  // Kept in History as text ({name: {island, bonus, dishType}}), since versions before v131 take out of a week what they
  // don't know unless it's a text or a number. "" if nobody had chosen anything.
  function placesText(meta, names) {
    const all = names.map(n => [n, { ...placeOf(meta, n), ...(dishOf(meta, n) ? { dishType: dishOf(meta, n) } : {}) }]).filter(([, p]) => p.island || p.dishType);
    return all.length ? canon(Object.fromEntries(all)) : "";
  }
  // The same, to read: {name: {island, bonus, dishType}}, or null for a week from before it was kept
  function weekPlaces(w) {
    try {
      const all = JSON.parse(w.places), text = v => typeof v === "string" ? v : "";
      return Object.fromEntries(Object.entries(all).filter(([, p]) => p).map(([n, p]) => [n, { island: text(p.island), bonus: p.bonus >= 0 && p.bonus !== null ? +p.bonus : null, dishType: text(p.dishType) }]));
    } catch (e) { return null; }
  }
  // The Board with a finished week written in (or rewritten when a late number came in).
  // Returns the same Board when nothing changes, so it isn't saved again; also when that week was
  // logged by hand (what the person wrote stays) or removed.
  function closeWeek(board, week, meta, scores) {
    const winners = winnersOf(scores);
    if (!winners.length) return board;
    const id = "week_" + week, old = board.weeks.find(w => w.id === id);
    if (!old && hasWeek(board, week)) return board;
    const won = dishWonWith(meta, winners), places = placesText(meta, scores.map(s => s.name));
    const entry = { ...(old || { note: "" }), id, week, year: seasonOf({ week }), dateLabel: weekLabel(week), island: wonOn(meta, winners) || (meta.places ? "" : old?.island) || "",
      dishType: won.dish || (won.own ? "" : old?.dishType) || "", winners, scores: Object.fromEntries(scores.map(s => [s.name, s.power])), ...(places ? { places } : {}) };
    if (old && canon(old) === canon(entry)) return board;
    const players = [...board.players, ...scores.map(s => s.name).filter(n => !board.players.includes(n))];
    const weeks = old ? board.weeks.map(w => w === old ? entry : w) : insertWeek(board.weeks, entry);
    return { ...board, players, weeks };
  }
  // The Board without one player: their name, wins, numbers, shinies and counts are gone. A week they
  // won with numbers for others goes to whoever had the most of the rest; the number they won with goes too.
  function removePlayer(board, name) {
    const weeks = (board.weeks || []).map(w => {
      const scores = w.scores ? Object.fromEntries(Object.entries(w.scores).filter(([n]) => n !== name)) : undefined;
      const winners = (w.winners || []).filter(n => n !== name);
      const rest = scores ? Object.entries(scores).map(([n, power]) => ({ name: n, power })) : [];
      const { [name]: gone, ...left } = weekPlaces(w) || {}, places = gone ? { places: Object.keys(left).length ? canon(left) : "" } : {};
      const { winnerRP, closenessMargin, ...others } = w;
      const kept = (w.winners || []).includes(name) && !winners.length ? others : w; // in a tie it's also the others' number
      return { ...kept, ...(scores ? { scores } : {}), ...places, winners: winners.length || !rest.length ? winners : winnersOf(rest) };
    });
    const { [name]: gone, ...shinyBaseCounts } = board.shinyBaseCounts || {};
    return { ...board, players: (board.players || []).filter(n => n !== name), weeks,
      shinyLog: (board.shinyLog || []).filter(s => s.player !== name), shinyBaseCounts };
  }

  // The first time a device joins the shared Board: everything from both, the shared one winning
  function mergeBoards(cloud, local) {
    const removed = [...new Set([...(cloud.removed || []), ...(local.removed || [])])];
    const base = cloud.weeks.filter(w => !removed.includes(w.id)), board = { weeks: base, removed };
    const news = local.weeks.filter(w => { const monday = mondayOfWeek(w);
      return !base.some(x => x.id === w.id) && !removed.includes(w.id) && !(monday && hasWeek(board, monday)); });
    const kept = list => (list || []).filter(s => !removed.includes(s.id)), shinies = kept(cloud.shinyLog);
    const { removed: marks, ...rest } = { ...cloud, ...local, ...cloud };
    return { ...rest, players: [...new Set([...cloud.players, ...local.players])],
      weeks: news.reduce(insertWeek, base), shinyLog: [...shinies, ...kept(local.shinyLog).filter(s => !shinies.some(x => x.id === s.id))],
      shinyBaseCounts: { ...(local.shinyBaseCounts || {}), ...(cloud.shinyBaseCounts || {}) }, ...(removed.length ? { removed } : {}) };
  }
  // Someone's changes to the Board put on top of the shared one as it is now, so what others wrote meanwhile
  // stays. base: the Board both last agreed on; mine: this device's; server: the shared one. If both changed
  // the same thing, the shared one wins. missingIsRemoved: what mine lacks was taken out here; when false (a
  // device opening again, whose copy may be incomplete) only weeks marked as removed are. Returns `server`
  // itself when there is nothing to add.
  function mergeChanges(base, mine, server, missingIsRemoved = true) {
    const same = (a, b) => canon(a) === canon(b), byId = list => new Map((list || []).map(x => [x.id, x]));
    const marks = b => b.removed || [], was = new Set(marks(base)), now = new Set(marks(mine));
    const undone = missingIsRemoved ? marks(base).filter(r => !now.has(r)) : [];
    const removed = [...new Set([...marks(server).filter(r => !undone.includes(r)), ...marks(mine).filter(r => !was.has(r))])];
    // What stays from the shared list, with what changed here; and what is new here
    const split = (from, own, theirs) => {
      const old = byId(from), here = byId(own), there = byId(theirs);
      const kept = (theirs || []).filter(x => !removed.includes(x.id) && !(missingIsRemoved && old.has(x.id) && !here.has(x.id)))
        .map(x => old.has(x.id) && here.has(x.id) && same(x, old.get(x.id)) ? here.get(x.id) : x);
      return { kept, added: (own || []).filter(x => !old.has(x.id) && !there.has(x.id) && !removed.includes(x.id)) };
    };
    const w = split(base.weeks, mine.weeks, server.weeks), s = split(base.shinyLog, mine.shinyLog, server.shinyLog);
    const weeks = w.added.reduce((list, x) => { const monday = mondayOfWeek(x);
      return monday && hasWeek({ weeks: list, removed }, monday) ? list : insertWeek(list, x); }, w.kept);
    const players = [...server.players.filter(p => !(missingIsRemoved && base.players.includes(p) && !mine.players.includes(p))),
      ...mine.players.filter(p => !base.players.includes(p) && !server.players.includes(p))];
    const counts = { ...(server.shinyBaseCounts || {}) };
    for (const [p, n] of Object.entries(mine.shinyBaseCounts || {})) if (!same(n, (base.shinyBaseCounts || {})[p])) counts[p] = n;
    if (missingIsRemoved) for (const p of Object.keys(base.shinyBaseCounts || {})) if (!(p in (mine.shinyBaseCounts || {}))) delete counts[p];
    const { removed: gone, ...rest } = server;
    const out = { ...rest, players, weeks, shinyLog: [...s.kept, ...s.added], shinyBaseCounts: counts, ...(removed.length ? { removed } : {}) };
    return same(out, server) ? server : out;
  }
  // What a Board holds, to tell later what was added on this device while it wasn't connected
  const boardIds = b => [...b.weeks.map(w => w.id), ...(b.shinyLog || []).map(s => s.id), ...(b.removed || []).map(r => "removed:" + r)];
  // Coming back to the shared Board: it wins, plus what this device added or removed since. `known`: boardIds
  // when both last agreed, so something others took out in the meantime isn't brought back.
  function catchUp(cloud, local, known) {
    const seen = new Set(known), weeks = local.weeks.filter(w => !seen.has(w.id)), shinyLog = (local.shinyLog || []).filter(s => !seen.has(s.id));
    const names = new Set([...weeks.flatMap(w => w.winners || []), ...shinyLog.map(s => s.player)]);
    return mergeBoards(cloud, { players: local.players.filter(p => names.has(p)), weeks, shinyLog,
      removed: (local.removed || []).filter(r => !seen.has("removed:" + r)) });
  }

  // Someone's island and kind of dish on the Board for this week go into their Dream Team too, each once: what they choose
  // for themselves afterwards stays until the Board changes. info: {island, dishType} on the Board now;
  // mine: {island, dishType} in their Dream Team; taken: {week, island, dishType} already looked at (none
  // before v97, when a week already filled in is left as it is). Returns {use, taken}, or null if nothing is new.
  function fromBoard(info, mine, taken, week) {
    const last = taken && taken.week === week ? taken : { week }, use = {}, now = { ...last };
    for (const k of ["island", "dishType"]) {
      if (!info[k] || info[k] === last[k]) continue;
      now[k] = info[k];
      if (info[k] !== mine[k] && (taken || !mine[k])) use[k] = info[k];
    }
    return canon(now) === canon(last) ? null : { use, taken: now };
  }

  // ── Shiny Log ──
  // A shiny logged from someone's Box gets its Pokémon's id, so no two devices log it twice and evolving it
  // doesn't make it new.
  const shinyId = pokemonId => "shiny_box_" + pokemonId;
  // From v98 to v144 a shiny logged from the Box got the day it was logged, which often isn't the day it was found.
  // So one dated since then has to be confirmed by its player (`sure`); typed by hand or read as Date Met, it already is.
  const LOGGED_ITSELF = "2026-12-27";
  const dateSure = s => !!s.date && (!!s.sure || !String(s.id).startsWith("shiny_box_") || s.date < LOGGED_ITSELF);
  const unsureShinies = (board, player) => (board.shinyLog || []).filter(s => s.player === player && s.date && !dateSure(s));
  // ids: the ones being answered about; found: those of them found on the day they have. The rest get their Date Met, if
  // metOf knows it, or stay in the log without a date.
  function confirmDates(board, ids, found, metOf = () => "") {
    return { ...board, shinyLog: board.shinyLog.map(s => !ids.includes(s.id) ? s : found.includes(s.id) ? { ...s, sure: true } : { ...s, date: metOf(s) || "", sure: !!metOf(s) }) };
  }
  // Who found which shinies in a week: {name: [entry]}, oldest first. It's read from the log by each one's date and
  // not copied into the week (one with a date nobody confirmed isn't counted), so correcting a date or taking a repeat out corrects its week too, closed or not.
  function weekShinies(board, week) {
    const last = week && addDays(week, 6), out = {};
    const found = !week ? [] : (board.shinyLog || []).filter(s => /^\d{4}-\d\d-\d\d$/.test(s.date || "") && dateSure(s) && s.date >= week && s.date <= last);
    for (const s of found.sort((a, b) => a.date.localeCompare(b.date))) (Object.hasOwn(out, s.player) ? out[s.player] : out[s.player] = []).push(s);
    return out;
  }
  // A player's log against the shinies in their Box, one by one: several of the same species are several. An entry
  // is its Pokémon's by id; after that Pokémon came back with another id (scanned again), by its mark (markOf: line,
  // nature and sub skills, kept in the entry), or else by species and then line, each entry standing for only one.
  // Two with different marks are never the same. Returns {logged, inBox, linked and pairs: [{entry, pokemon, sure}],
  // missing: in the Box and not in the log, extra: [{entry, repeat}]: in the log and not in the Box; repeat: the log
  // has others of its line and as many as the Box, so it's likely one of them again}.
  function matchLog(board, player, roster, lineOf, markOf = () => null) {
    const mine = (board.shinyLog || []).filter(s => s.player === player), box = roster.filter(p => p.isShiny), out = new Set(board.removed || []);
    const byId = new Map(box.map(p => [shinyId(p.id), p])), linked = mine.filter(s => byId.has(s.id)).map(entry => ({ entry, pokemon: byId.get(entry.id) }));
    const taken = new Set(linked.map(l => l.entry.id));
    let free = box.filter(p => !taken.has(shinyId(p.id))), left = mine.filter(s => !byId.has(s.id));
    left = [...left.filter(s => s.date), ...left.filter(s => !s.date)]; // one with its day is worth more than one without
    const pairs = [], differ = (s, p) => s.mark && markOf(p) && s.mark !== markOf(p);
    for (const [sure, is] of [[true, (s, p) => s.mark && s.mark === markOf(p)], [false, (s, p) => s.species === p.species && !differ(s, p)], [false, (s, p) => lineOf(s.species) === lineOf(p.species) && !differ(s, p)]])
      left = left.filter(entry => {
        const pokemon = free.find(p => is(entry, p));
        if (!pokemon) return true;
        pairs.push({ entry, pokemon, sure });
        free = free.filter(p => p !== pokemon);
        return false;
      });
    const all = [...linked, ...pairs];
    return { logged: mine.length, inBox: box.length, linked, pairs, missing: free.filter(p => !out.has(shinyId(p.id))),
      // Without a single shiny here this Box says nothing about the log
      extra: !box.length ? [] : left.filter(s => !s.keep).map(entry => ({ entry, repeat: all.some(l => lineOf(l.pokemon.species) === lineOf(entry.species) && !differ(entry, l.pokemon)) })) };
  }
  // Entries whose Pokémon has another id now go with it, keeping their day
  function relinkShinies(board, pairs, markOf = () => null) {
    return pairs.reduce((b, { entry, pokemon }) => {
      const id = shinyId(pokemon.id), at = b.shinyLog.findIndex(s => s.id === entry.id), mark = markOf(pokemon);
      if (at < 0 || b.shinyLog.some(s => s.id === id)) return b;
      const removed = [...new Set([...(b.removed || []).filter(r => r !== id), entry.id])];
      return { ...b, removed, shinyLog: b.shinyLog.map((s, i) => i === at ? { ...s, id, ...(mark ? { mark } : {}), ...(dateSure(s) ? { sure: true } : {}) } : s) };
    }, board);
  }
  // The log as its player left it after looking at matchLog. add, skip: Pokémon to log or not to offer again;
  // drop, keep: entries to take out or not to ask about again.
  function tidyLog(board, player, match, { add = [], skip = [], drop = [], keep = [] }, lineOf, markOf = () => null) {
    let b = relinkShinies(board, match.pairs, markOf);
    b = logShinies(b, player, add, "", skip, markOf);
    // A repeat that had its day gives it to the one that stays, when it's clear which one that is
    const day = new Map(), marks = new Map(match.linked.map(l => [l.entry.id, markOf(l.pokemon)]));
    for (const s of drop.filter(s => s.date && match.extra.some(x => x.repeat && x.entry.id === s.id))) {
      const could = match.linked.filter(l => !l.entry.date && !day.has(l.entry.id) && lineOf(l.pokemon.species) === lineOf(s.species) && (!s.mark || s.mark === markOf(l.pokemon)));
      if (could.length === 1) day.set(could[0].entry.id, { date: s.date, sure: dateSure(s) });
    }
    const kept = new Set(keep.map(s => s.id));
    b = { ...b, shinyLog: b.shinyLog.map(s => {
      const more = { ...(marks.get(s.id) && marks.get(s.id) !== s.mark ? { mark: marks.get(s.id) } : {}), ...(day.has(s.id) ? day.get(s.id) : {}), ...(kept.has(s.id) ? { keep: true } : {}) };
      return Object.keys(more).length ? { ...s, ...more } : s;
    }) };
    return drop.reduce((x, s) => removeShiny(x, s.id), b);
  }
  // One player's log as it was in `old`, with everything else as it is now
  function undoLog(board, old, player) {
    const of = b => (b.shinyLog || []).filter(s => s.player === player), touched = new Set([...of(board), ...of(old)].map(s => s.id));
    const before = new Set(old.removed || []), { removed, ...rest } = board;
    const marks = [...new Set([...before, ...(removed || []).filter(r => !touched.has(r))])];
    return { ...rest, ...(marks.length ? { removed: marks } : {}), shinyLog: [...board.shinyLog.filter(s => s.player !== player), ...of(old)], shinyBaseCounts: old.shinyBaseCounts };
  }
  // The Board with those Pokémon in the player's log. date: the day they were found, "" if it isn't known (a Date Met goes first);
  // then they come out of the count "before the log", which already had them. skip: ones not to offer again.
  function logShinies(board, player, list, date, skip = [], markOf = () => null) {
    const log = board.shinyLog || [], ids = new Set(list.map(p => shinyId(p.id)));
    const news = list.filter(p => !log.some(s => s.id === shinyId(p.id))).map(p => ({ id: shinyId(p.id), player, species: p.species, date: p.metOn || date, note: "", ...(p.metOn ? { sure: true } : {}), ...(markOf(p) ? { mark: markOf(p) } : {}) }));
    const { removed: before, ...rest } = board, had = (board.shinyBaseCounts || {})[player] || 0;
    const removed = [...new Set([...(before || []).filter(r => !ids.has(r)), ...skip.map(p => shinyId(p.id))])];
    return { ...rest, shinyLog: [...log, ...news], ...(removed.length ? { removed } : {}),
      ...(had && !date ? { shinyBaseCounts: { ...board.shinyBaseCounts, [player]: Math.max(0, had - news.length) } } : {}) };
  }
  // Out of the log, and remembered as removed so it doesn't come back from the Box or another device
  function removeShiny(board, id) {
    if (!(board.shinyLog || []).some(s => s.id === id)) return board;
    return { ...board, shinyLog: board.shinyLog.filter(s => s.id !== id), removed: [...new Set([...(board.removed || []), id])] };
  }
  function restoreShiny(board, entry) {
    if (board.shinyLog.some(s => s.id === entry.id)) return board;
    const { removed, ...rest } = board, left = (removed || []).filter(r => r !== entry.id);
    return { ...rest, ...(left.length ? { removed: left } : {}), shinyLog: [...board.shinyLog, entry] };
  }

  // ── Snorlax's rank ──
  // ranks: the strength each of an island's 35 ranks starts at (Basic, Great and Ultra 1 to 5, Master 1 to 20).
  // Returns {kind, number, name, next: {name, left}}; next is null at the top, and all of it without a number or island.
  const rankName = i => i < 15 ? [["Basic", "Great", "Ultra"][Math.floor(i / 5)], i % 5 + 1] : ["Master", i - 14];
  function rankOf(ranks, strength) {
    if (!ranks || !ranks.length || !(strength > 0)) return null;
    const i = ranks.filter(r => r <= strength).length - 1, [kind, number] = rankName(i);
    return { kind, number, name: `${kind} ${number}`, next: i + 1 < ranks.length ? { name: rankName(i + 1).join(" "), left: ranks[i + 1] - strength } : null };
  }

  root.Sync = { shinyId, weekShinies, unsureShinies, confirmDates, matchLog, relinkShinies, tidyLog, undoLog, logShinies, removeShiny, restoreShiny, rankOf,
    canon, hash, diffRoster, applyRemote, mergeRosters, choiceLosses, firstStep, reconcile, accountEmptied, baseOf,
    postingWeek, revealAt, weekLabel, winnersOf, gapAbove, placeOf, dishOf, fairScores, islandIn, weekPlaces, groupDay, boardDay, weekDays, paceOf, hasPace, olderNumbers, pointsByWeek, chase, weekEnd, closeWeek, hasWeek, insertWeek, removeWeek, restoreWeek, mondayOfWeek, seasonFor,
    mergeBoards, mergeChanges, boardIds, catchUp, fromBoard, removePlayer, addDays, seasonOf, seasonNow, seasonRecap, weekPower };
})(typeof self !== "undefined" ? self : globalThis);
