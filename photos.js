// A photo of each week: how the Box, the Dream Team and the week's choices were the last time the app was opened in it,
// because all of those are written over as the player goes on. Private: on this device and in the player's own
// account, never on the Board. Plain data in and out, so it works in the page and in the tests: window.Photos.
(function (root) {
  "use strict";
  const WHOLE_KEPT = 8; // without an account, older weeks keep only their totals, so they can't fill the device

  // One row for each Pokémon; the rest of it is in the Box and hardly changes
  const rowOf = p => [p.id, p.species, +p.level || 1, +p.mainSkillLevel || 1, p.isShiny ? 1 : 0];
  const totalsOf = rows => ({ count: rows.length, levels: rows.reduce((t, r) => t + r[2], 0), skills: rows.reduce((t, r) => t + r[3], 0), shinies: rows.filter(r => r[4]).length });

  // week: the player's own week (pks_week_v1); team: {island, meal, total, berries, skills, event, team: ids}, or null
  // while it isn't known; events: ids of the ones that count. Returns {day, totals, setup, box, team}, or null without a Box.
  // The team's strength is without the area bonus, which is in setup.
  function take({ roster, week, team, events, now }) {
    if (!roster.length) return null;
    const S = root.Sync, days = S.weekDays(S.postingWeek(now)), rows = roster.map(rowOf), area = week.areaBonus?.[week.island];
    const estimates = Object.fromEntries(Object.entries(week.estimates || {}).filter(([d]) => days.includes(d)));
    return { day: S.boardDay(now), totals: totalsOf(rows),
      setup: { island: week.island || "", berries: (week.berries || []).filter(Boolean), bonus: week.bonus || "", meal: week.meal || "", pot: +week.pot || 0, area: area >= 0 ? area : null,
        campUntil: week.campUntil || 0, events: events || [], shards: week.have?.shards ?? null, kept: week.kept?.[week.dish || ""] || [], mine: week.mine || [], estimates },
      box: rows,
      team: team && team.island === week.island && team.meal === week.meal && team.team?.length
        ? { island: team.island, meal: team.meal, total: Math.round(team.total), berries: Math.round(team.berries), skills: Math.round(team.skills), event: Math.round(team.event || 0), ids: team.team } : null };
  }
  // The photos on this device with this week's in: {monday: photo}. A team already known stays until there's another
  function put(all, monday, photo) {
    const next = { ...all, [monday]: { ...photo, team: photo.team || all[monday]?.team || null } };
    const old = Object.keys(next).sort().slice(0, -WHOLE_KEPT);
    for (const w of old) if (next[w].box) { const { box, ...rest } = next[w]; next[w] = rest; }
    return next;
  }
  // As it goes to the account. The team goes apart, so a device that hasn't worked it out leaves what another one sent
  function pack(photo) {
    const { team, ...rest } = photo;
    return { text: JSON.stringify(rest), ...(team ? { team: JSON.stringify(team) } : {}) };
  }
  function unpack(data) {
    try { const team = data.team ? JSON.parse(data.team) : null; return data.text ? { ...JSON.parse(data.text), team } : null; } catch (e) { return null; }
  }
  // All of them for a file, oldest first, with names instead of rows
  function toFile(all) {
    return Object.keys(all).sort().map(week => {
      const { box, team, ...rest } = all[week], name = new Map((box || []).map(r => [r[0], r[1]]));
      return { week, ...rest, team: team && { ...team, species: team.ids.map(id => name.get(id) || "") },
        box: box ? box.map(([id, species, level, mainSkillLevel, shiny]) => ({ id, species, level, mainSkillLevel, isShiny: !!shiny })) : null };
    });
  }
  root.Photos = { take, put, pack, unpack, toFile, WHOLE_KEPT };
})(typeof self !== "undefined" ? self : globalThis);
