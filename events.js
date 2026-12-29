// Good Sleep Days (full moon) and the game's events. Plain script, like dishart.js:
// window.SleepEvents in the app, required by the tests through vm.
//
// Full moons are worked out here (Meeus, "Astronomical Algorithms", ch. 49), so they need no
// internet and never run out. The game dates them in Japan time. A Good Sleep Day is 3 nights:
// the one before, the full moon and the one after.
//
// Other events are in events.json, typed in by hand from the official news. The app reads that file
// again each time it opens, so a new event needs no new version. Days are game days (4 a.m. to 4 a.m.)
// and `end` is the day it ends at 4 a.m. Only what changes a team goes in `bonus`; the rest is in
// `notes`, and `candyBoost` is what candies give. A bonus is data, not code:
//   islands    where it counts; leave it out for every island (Expert Mode is its own island)
//   favorite   a berry that is one of Snorlax's favorites during the event
//   rules      [{ types, species, specialties (who; leave out for everyone),
//                 ingredients: +1, skill: x1.25, skillLevels: +3, berry: x1.5, carry: +8 }]
//   pot: x2, dish: x1.25 (strength of dishes), mealEnergy: +5
// `extras` is what the event gives that doesn't change a team, as the app shows it, a drawing and a number each:
//   [{ kind: "shards" | "candy" | "power" | "exp" | "gift" | "pokemon", value: "x2", text: "Dream Shards from research" }]
//   The main ones go here, short; `notes` has everything in full, folded under them.
// `appear` is who shows up more on each island: {"Amber Canyon": ["Sandshrew", ...]}, every island where someone does.
// An event whose bonus changes from week to week goes in as one entry per week. The words people
// read (bonusText) and what Dream Team does (dreamteam.js) both come from this.
(function (root) {
  "use strict";
  const DAY = 864e5, JST = 9 * 36e5, rad = Math.PI / 180;

  function fullMoonAt(k) { // k: lunations since 2000-01-06; the full moon is at k + .5
    k += 0.5;
    const T = k / 1236.85;
    const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4;
    const E = 1 - 0.002516 * T - 0.0000074 * T * T;
    const M = (2.5534 + 29.1053567 * k - 0.0000014 * T * T) * rad;
    const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T * T) * rad;
    const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T) * rad;
    const O = (124.7746 - 1.56375588 * k + 0.0020672 * T * T) * rad;
    const s = Math.sin;
    const fix = -0.40614 * s(Mp) + 0.17302 * E * s(M) + 0.01614 * s(2 * Mp) + 0.01043 * s(2 * F) + 0.00734 * E * s(Mp - M)
      - 0.00515 * E * s(Mp + M) + 0.00209 * E * E * s(2 * M) - 0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M)
      - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(O);
    return (jde + fix - 2440587.5) * DAY; // ms (TT, a minute off UTC at most)
  }

  // The full moon night's Drowsy Power by weekday (Sunday = 0): Monday x4, Tuesday x3, Wednesday x2.5
  const MOON_POWER = [2, 4, 3, 2.5, 2, 2, 2];
  const iso = ms => new Date(ms).toISOString().slice(0, 10);
  // The Good Sleep Days from this date on (YYYY-MM-DD, game days). Each: {start, moon, end, nights}
  function goodSleepDays(from, count = 3) {
    const out = [], since = Date.parse(from);
    let k = Math.floor((since - Date.UTC(2000, 0, 6)) / (29.530588861 * DAY)) - 1;
    while (out.length < count) {
      const moonMs = fullMoonAt(k++), moon = iso(moonMs + JST), m = Date.parse(moon);
      if (m + DAY < since) continue; // its last night is already over
      const weekday = new Date(m).getUTCDay();
      const nights = [-1, 0, 1].map(d => ({ date: iso(m + d * DAY), power: d ? 1.5 : MOON_POWER[weekday], exp: d ? 2 : 3 }));
      out.push({ start: nights[0].date, moon, end: nights[2].date, nights });
    }
    return out;
  }

  const EVENTS = []; // what events.json says, once the app has read it (setEvents)
  // Someone types events.json, so each event is checked before it's used: one that can't be read is left
  // out, and a bonus this version doesn't understand in full isn't counted (its notes still show).
  const isDay = d => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && iso(Date.parse(d)) === d;
  const isText = t => typeof t === "string" && !!t.trim(), texts = a => Array.isArray(a) && a.length > 0 && a.every(isText);
  const isObject = o => !!o && typeof o === "object" && !Array.isArray(o);
  const from = (min, max, whole) => n => typeof n === "number" && n >= min && n <= max && (!whole || Number.isInteger(n));
  const fits = (o, checks) => isObject(o) && Object.keys(o).length > 0 && Object.entries(o).every(([k, v]) => Object.keys(checks).includes(k) && checks[k](v));
  const GIVES = { ingredients: from(1, 10, true), skill: from(1, 5), skillLevels: from(1, 10, true), berry: from(1, 5), carry: from(1, 50, true) };
  const RULE = { types: texts, species: texts, specialties: texts, ...GIVES };
  const BONUS = { islands: texts, favorite: isText, pot: from(1, 5), dish: from(1, 5), mealEnergy: from(1, 50, true),
    rules: a => Array.isArray(a) && a.length > 0 && a.every(r => fits(r, RULE) && Object.keys(GIVES).some(k => k in r)) };
  // The rest of what an event gives, for the app to show as a drawing and a number: {kind, value: "x2", text: "Dream Shards"}
  const EXTRAS = ["shards", "candy", "power", "exp", "gift", "pokemon"], isExtra = x => isObject(x) && EXTRAS.includes(x.kind) && isText(x.value) && x.value.length <= 8 && isText(x.text) && x.text.length <= 60;
  const CANDY = { exp: from(1, 10), shards: from(1, 20), perDay: from(1, 5000, true) };
  function readEvents(data) {
    if (!isObject(data) || !Array.isArray(data.events)) return null;
    const seen = new Set();
    return data.events.filter(e => {
      const good = isObject(e) && isText(e.id) && !seen.has(e.id) && isText(e.name) && isDay(e.start) && isDay(e.end) && e.start < e.end;
      if (good) seen.add(e.id);
      return good;
    }).map(e => ({
      id: e.id, name: e.name, start: e.start, end: e.end,
      ...(typeof e.link === "string" && e.link.startsWith("https://www.pokemonsleep.net/") ? { link: e.link } : {}),
      ...(fits(e.bonus, BONUS) ? { bonus: e.bonus } : {}),
      ...(fits(e.candyBoost, CANDY) && Object.keys(CANDY).every(k => k in e.candyBoost) ? { candyBoost: e.candyBoost } : {}),
      ...(isObject(e.appear) && Object.keys(e.appear).length && Object.values(e.appear).every(texts) ? { appear: e.appear } : {}),
      ...(Array.isArray(e.extras) && e.extras.some(isExtra) ? { extras: e.extras.filter(isExtra).map(({ kind, value, text }) => ({ kind, value, text })) } : {}),
      notes: Array.isArray(e.notes) ? e.notes.filter(isText) : [],
    }));
  }
  // Takes in what events.json says. Returns whether anything changed; a file that can't be read changes nothing.
  function setEvents(data) {
    const list = readEvents(data);
    if (!list || !list.length && data.events.length || JSON.stringify(list) === JSON.stringify(EVENTS)) return false;
    EVENTS.splice(0, EVENTS.length, ...list);
    return true;
  }
  // Events running on a game day, or still to come from it
  const runningOn = (day, list = EVENTS) => list.filter(e => e.start <= day && day < e.end);
  const comingFrom = (day, list = EVENTS) => list.filter(e => day < e.end).sort((a, b) => a.start.localeCompare(b.start));
  // The two Candy Boosts the game has had, from the official news: Holiday 2026 (Dec 21) and Meal Prep Week Vol. 1.
  // The news says each one may change, so an event's own numbers go first.
  const BOOSTS = { mini: { exp: 2, shards: 4, perDay: 50 }, full: { exp: 2, shards: 5, perDay: 500 } };
  // The Candy Boost that is on, or starts within a week: {kind, event, on, days (left), exp, shards, perDay}
  function candyBoost(day, list = EVENTS) {
    const event = comingFrom(day, list).find(e => e.candyBoost && Date.parse(e.start) - Date.parse(day) <= 7 * DAY);
    if (!event) return null;
    const on = event.start <= day, days = Math.round((Date.parse(event.end) - Date.parse(on ? day : event.start)) / DAY);
    return { kind: event.candyBoost.perDay < 200 ? "mini" : "full", event, on, days, ...event.candyBoost };
  }
  // ── What an event does to a team ──
  const counts = (e, island) => !!e.bonus && (!e.bonus.islands || !island || e.bonus.islands.includes(island));
  // The events with a bonus in this game week (Monday to Monday), whatever the island
  function weekEvents(day, list = EVENTS) {
    const d = Date.parse(day), monday = d - ((new Date(d).getUTCDay() + 6) % 7) * DAY;
    return list.filter(e => e.bonus && e.start < iso(monday + 7 * DAY) && e.end > iso(monday) && e.end > day);
  }
  // One bonus out of several events: of two that give the same thing the game uses the larger,
  // which dreamteam.js does for the rules of each helper
  function joinBonus(events) {
    if (!events.length) return null;
    const most = (key, none) => Math.max(none, ...events.map(e => e.bonus[key] || none));
    return { rules: events.flatMap(e => e.bonus.rules || []), pot: most("pot", 1), dish: most("dish", 1), mealEnergy: most("mealEnergy", 0) };
  }
  // ── Where to go ──
  // islands: [{island, total}], what their best team gives a day on each. Returns every island worth naming,
  // [{island, total (missing when it isn't known), appear: [species], picks}], the picks first. picks:
  //   "board"    the strongest
  //   "event"    the most of the event's Pokemon without giving up more than NEAR of that strength; if none of those
  //              has any, the strongest that does
  //   "variety"  the most of the event's Pokemon, whatever the strength
  const NEAR = 0.1, PICKS = ["event", "board", "variety"];
  // fair: false when their strengths can't be compared yet (an area bonus is missing), so none is called the best for the Board.
  function whereToGo(event, islands, fair = true) {
    const appear = event.appear || {}, known = new Set(islands.map(i => i.island));
    const all = [...islands, ...Object.keys(appear).filter(i => !known.has(i)).map(island => ({ island }))].map(i => ({ ...i, appear: appear[i.island] || [], picks: [] }));
    const strong = i => i.total || 0, count = i => i.appear.length, first = (list, by) => [...list].sort(by)[0];
    const board = first(all.filter(strong), (a, b) => strong(b) - strong(a));
    const most = (a, b) => count(b) - count(a) || strong(b) - strong(a);
    const some = all.filter(count), near = board ? some.filter(i => strong(i) >= strong(board) * (1 - NEAR)) : [];
    const picks = { board, variety: first(some, most), event: near.length ? first(near, most) : first(some.filter(strong), (a, b) => strong(b) - strong(a)) };
    for (const kind of PICKS) if (picks[kind] && (fair || kind !== "board")) picks[kind].picks.push(kind);
    const place = i => i.picks.length ? PICKS.indexOf(i.picks[0]) : PICKS.length;
    return all.sort((a, b) => place(a) - place(b) || strong(b) - strong(a) || count(b) - count(a));
  }
  // The event to choose an island for: the one that is on, or from the day before, when people think about where to go
  // next, the one about to start. With none on, the next within a week.
  function eventToPlan(day, list = EVENTS) {
    const coming = comingFrom(day, list).filter(e => e.appear || e.bonus), within = n => coming.filter(e => Date.parse(e.start) - Date.parse(day) <= n * DAY);
    return within(1).pop() || within(7)[0] || null;
  }
  const listed = a => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0];
  function who(r) {
    if (r.species) return listed(r.species);
    if (r.types) return `${listed(r.types)}-type helpers`;
    return r.specialties ? `${listed(r.specialties)} helpers` : "All helpers";
  }
  // "Ice-type helpers: +1 ingredient each time, main skill x1.25 as often and 3 levels higher"
  function bonusText(bonus) {
    const lines = (bonus.rules || []).map(r => {
      const levels = r.skillLevels && `${r.skillLevels} level${r.skillLevels > 1 ? "s" : ""} higher`;
      const what = [r.ingredients && `+${r.ingredients} ingredient${r.ingredients > 1 ? "s" : ""} each time`,
        r.skill ? `main skill x${r.skill} as often${levels ? ` and ${levels}` : ""}` : levels && `main skill ${levels}`,
        r.berry && `berries x${r.berry}`, r.carry && `Carry Limit +${r.carry}`].filter(Boolean);
      return `${who(r)}: ${what.join(", ")}`;
    });
    if (bonus.pot) lines.push(`Pot x${bonus.pot}`);
    if (bonus.dish) lines.push(`Dishes x${bonus.dish} strength`);
    if (bonus.mealEnergy) lines.push(`Dishes give ${bonus.mealEnergy} more energy`);
    return lines.join(". ");
  }

  // The same in pieces, for a drawing and a number each: [{who, types, gives: [{kind, value, text}]}]
  function bonusParts(bonus) {
    const parts = (bonus.rules || []).map(r => ({ who: who(r), types: r.types || [], gives: [
      r.ingredients && { kind: "ingredients", value: `+${r.ingredients}`, text: `ingredient${r.ingredients > 1 ? "s" : ""} each time` },
      r.skill && { kind: "skill", value: `x${r.skill}`, text: "main skill chance" },
      r.skillLevels && { kind: "levels", value: `+${r.skillLevels}`, text: `main skill level${r.skillLevels > 1 ? "s" : ""}` },
      r.berry && { kind: "berries", value: `x${r.berry}`, text: "berries" }, r.carry && { kind: "carry", value: `+${r.carry}`, text: "Carry Limit" }].filter(Boolean) }));
    const all = [bonus.pot && { kind: "pot", value: `x${bonus.pot}`, text: "pot" }, bonus.dish && { kind: "dish", value: `x${bonus.dish}`, text: "strength of dishes" },
      bonus.mealEnergy && { kind: "energy", value: `+${bonus.mealEnergy}`, text: "energy from dishes" }].filter(Boolean);
    return all.length ? [...parts, { who: "", types: [], gives: all }] : parts;
  }

  // Today as the game counts it: a day starts at 4 a.m. here
  const gameDay = (now = Date.now()) => { const d = new Date(now - 4 * 36e5); return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };

  // ── Good Sleep Days for a calendar app ──
  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const compact = date => date.replace(/-/g, "");
  const dayAfter = date => iso(Date.parse(date) + DAY);
  function calendarText(g) {
    const moonDay = WEEKDAYS[new Date(Date.parse(g.moon)).getUTCDay()];
    return {
      title: `Good Sleep Day: full moon x${g.nights[1].power} (Pokémon Sleep)`,
      details: g.nights.map(n => `${WEEKDAYS[new Date(Date.parse(n.date)).getUTCDay()]} night: Drowsy Power x${n.power}, EXP x${n.exp}`).join("\n")
        + `\nThe full moon is on ${moonDay}. Bring your Dream Team, and the Pokémon you want to level up.`,
    };
  }
  // An .ics file with the next Good Sleep Days, each with a reminder at 6 p.m. on its first night.
  // Their ids stay the same, so adding the file again updates them instead of doubling them.
  function calendarFile(from, count = 13, stamp = new Date()) {
    const esc = s => s.replace(/\\/g, "\\\\").replace(/[,;]/g, m => "\\" + m).replace(/\n/g, "\\n");
    const now = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DrowsyCraft//Good Sleep Days//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Good Sleep Days"];
    for (const g of goodSleepDays(from, count)) {
      const { title, details } = calendarText(g);
      lines.push("BEGIN:VEVENT", `UID:good-sleep-day-${g.moon}@drowsycraft`, `DTSTAMP:${now}`,
        `DTSTART;VALUE=DATE:${compact(g.start)}`, `DTEND;VALUE=DATE:${compact(dayAfter(g.end))}`,
        `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(details)}`, "TRANSP:TRANSPARENT",
        "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(title)}`, "TRIGGER:PT18H", "END:VALARM", "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    // Lines longer than 75 bytes go on as indented ones, as calendar apps expect
    return lines.map(l => l.match(/.{1,70}/g).join("\r\n ")).join("\r\n") + "\r\n";
  }
  // One Good Sleep Day in Google Calendar (Android phones open it in the app)
  function googleCalendarLink(g) {
    const { title, details } = calendarText(g);
    return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(title)
      + "&dates=" + compact(g.start) + "/" + compact(dayAfter(g.end)) + "&details=" + encodeURIComponent(details);
  }

  root.SleepEvents = { fullMoonAt, goodSleepDays, EVENTS, readEvents, setEvents, counts, weekEvents, joinBonus, whereToGo, eventToPlan, bonusText, bonusParts, listed, runningOn, comingFrom, BOOSTS, candyBoost, gameDay, MOON_POWER, calendarFile, googleCalendarLink };
})(typeof self !== "undefined" ? self : globalThis);
