// Good Sleep Days (full moon) and the game's events. Plain script, like dishart.js:
// window.SleepEvents in the app, required by the tests through vm.
//
// Full moons are worked out here (Meeus, "Astronomical Algorithms", ch. 49), so they need no
// internet and never run out. The game dates them in Japan time. A Good Sleep Day is 3 nights:
// the one before, the full moon and the one after.
//
// Other events are typed in by hand from the official news. Only what changes a team goes in
// `bonus`; the rest is in `notes`. Every event has its own rules, so a bonus is data, not code:
//   islands    where it counts; leave it out for every island (Expert Mode is its own island)
//   favorite   a berry that is one of Snorlax's favorites during the event
//   rules      [{ types, species, specialties (who; leave out for everyone),
//                 ingredients: +1, skill: x1.25, skillLevels: +3, berry: x1.5, carry: +8 }]
//   pot: x2, dish: x1.25 (strength of dishes), mealEnergy: +5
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

  const EVENTS = [
    {
      id: "holiday-2026", name: "Holiday 2026", start: "2026-12-21", end: "2026-12-28", // game days; ends at 4 a.m.
      link: "https://www.pokemonsleep.net/en/news/343734363633303739343036323036393830/",
      bonus: { islands: ["Greengrass Isle", "Greengrass Isle (Expert Mode)"], favorite: "Rawst",
        rules: [{ types: ["Ice"], ingredients: 1, skill: 1.25, skillLevels: 3 }] },
      candyBoost: { exp: 2, shards: 5, perDay: 500 },
      notes: [
        "Dream Shards from research x2, x3 on Dec 25 and Dec 27. Shards from skills x2.",
        "Snom and Frosmoth appear from Dec 21, 3 p.m. Riolu in a red hat, and holiday Pikachu, Eevee and Spheal, appear more.",
        "Candy Boost: candies give double EXP for 5 times the Dream Shards, up to 500 a day.",
        "Dream Gifts on Dec 24 and 25. 1,225 Sleep Points from Dec 25 to Jan 12.",
      ],
    },
    {
      id: "new-year-2027-1", name: "New Year 2027, week 1", start: "2026-12-28", end: "2027-01-04",
      link: "https://www.pokemonsleep.net/en/news/343732313738363533353437393836393438/",
      bonus: { rules: [{ skill: 1.25, skillLevels: 1 }] },
      notes: [
        "Candies from the first sleep research of the day x1.5.",
        "Jan 1: Drowsy Power x3 and sleep EXP x2. Jan 2 and 3: both x1.5.",
      ],
    },
    {
      id: "new-year-2027-2", name: "New Year 2027, week 2", start: "2027-01-04", end: "2027-01-11",
      link: "https://www.pokemonsleep.net/en/news/343732313738363533353437393836393438/",
      bonus: { dish: 1.25 },
      notes: ["Dream Shards from sleep research x1.5.", "The Candy Cram-o-matic is open."],
    },
  ];
  // Events running on a game day, or still to come from it
  const runningOn = (day, list = EVENTS) => list.filter(e => e.start <= day && day < e.end);
  const comingFrom = (day, list = EVENTS) => list.filter(e => day < e.end).sort((a, b) => a.start.localeCompare(b.start));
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

  root.SleepEvents = { fullMoonAt, goodSleepDays, EVENTS, counts, weekEvents, joinBonus, bonusText, listed, runningOn, comingFrom, gameDay, MOON_POWER, calendarFile, googleCalendarLink };
})(typeof self !== "undefined" ? self : globalThis);
