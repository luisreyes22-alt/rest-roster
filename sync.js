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
  // A Board week runs Monday to Sunday. Everyone can post their Drowsy Power until Sunday at 11:59 p.m.:
  // at midnight the week is written with its winner and the next one starts. Dates are the
  // device's own (the group plays in one time zone), as "YYYY-MM-DD" for the week's Monday.
  const HOUR = 36e5, pad = n => String(n).padStart(2, "0");
  const localDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayOf = id => { const [y, m, d] = id.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (id, n) => { const d = dayOf(id); d.setDate(d.getDate() + n); return localDay(d); };
  // The week people are posting for at this moment
  function postingWeek(now = new Date()) {
    const d = new Date(now.getTime());
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return localDay(d);
  }
  function revealAt(week) { return dayOf(addDays(week, 7)); } // the Monday after, at 0:00
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function weekLabel(week) {
    const a = dayOf(week), b = dayOf(addDays(week, 6));
    return `${MONTHS[a.getMonth()]} ${a.getDate()} – ${a.getMonth() === b.getMonth() ? "" : MONTHS[b.getMonth()] + " "}${b.getDate()}`;
  }
  // Each year is a season. A week counts for the year it ends in, so the week of Dec 28 is the
  // first of the new year. Weeks kept before DrowsyCraft carry their year; null if unknown.
  function seasonOf(w) {
    if (w.week) return dayOf(addDays(w.week, 6)).getFullYear();
    return Number.isInteger(+w.year) && +w.year > 2000 ? +w.year : null;
  }
  const seasonNow = (now = new Date()) => dayOf(addDays(postingWeek(now), 6)).getFullYear();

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
  // The Board with a finished week written in (or rewritten when a late number came in).
  // Returns the same Board when nothing changes, so it isn't saved again.
  function closeWeek(board, week, meta, scores) {
    const winners = winnersOf(scores);
    if (!winners.length) return board;
    const id = "week_" + week, old = board.weeks.find(w => w.id === id);
    const entry = { ...(old || { note: "" }), id, week, year: seasonOf({ week }), dateLabel: weekLabel(week), island: meta.island || old?.island || "",
      dishType: meta.dishType || old?.dishType || "", winners, scores: Object.fromEntries(scores.map(s => [s.name, s.power])) };
    if (old && canon(old) === canon(entry)) return board;
    const players = [...board.players, ...scores.map(s => s.name).filter(n => !board.players.includes(n))];
    const weeks = old ? board.weeks.map(w => w === old ? entry : w) : [...board.weeks, entry];
    return { ...board, players, weeks };
  }
  // The Board without one player: their name, wins, numbers, shinies and counts are gone. A week they
  // won with numbers for others goes to whoever had the most of the rest.
  function removePlayer(board, name) {
    const weeks = (board.weeks || []).map(w => {
      const scores = w.scores ? Object.fromEntries(Object.entries(w.scores).filter(([n]) => n !== name)) : undefined;
      const winners = (w.winners || []).filter(n => n !== name);
      const rest = scores ? Object.entries(scores).map(([n, power]) => ({ name: n, power })) : [];
      return { ...w, ...(scores ? { scores } : {}), winners: winners.length || !rest.length ? winners : winnersOf(rest) };
    });
    const { [name]: gone, ...shinyBaseCounts } = board.shinyBaseCounts || {};
    return { ...board, players: (board.players || []).filter(n => n !== name), weeks,
      shinyLog: (board.shinyLog || []).filter(s => s.player !== name), shinyBaseCounts };
  }

  // The first time a device joins the shared Board: everything from both, the shared one winning
  function mergeBoards(cloud, local) {
    const union = (a, b) => [...a, ...b.filter(x => !a.some(y => y.id === x.id))];
    return { ...local, ...cloud, players: [...new Set([...cloud.players, ...local.players])],
      weeks: union(cloud.weeks, local.weeks), shinyLog: union(cloud.shinyLog || [], local.shinyLog || []),
      shinyBaseCounts: { ...(local.shinyBaseCounts || {}), ...(cloud.shinyBaseCounts || {}) } };
  }

  root.Sync = { canon, hash, diffRoster, applyRemote, mergeRosters, choiceLosses, firstStep, reconcile, accountEmptied, baseOf,
    postingWeek, revealAt, weekLabel, winnersOf, gapAbove, closeWeek, mergeBoards, removePlayer, addDays, seasonOf, seasonNow };
})(typeof self !== "undefined" ? self : globalThis);
