(function (root) {
"use strict";

// Keeps saved and imported data from breaking the app. Pure logic, tested in tests/safedata.test.cjs.
// Entries that are already fine come back as the same object, so nothing looks edited.

const MAX_LEVEL = 100;
const isObject = v => !!v && typeof v === "object" && !Array.isArray(v);
const isText = v => typeof v === "string" && v.trim() !== "";
const isNumber = v => v !== "" && v != null && typeof v !== "object" && Number.isFinite(Number(v));
const DAY = 24 * 60 * 60 * 1000;

// Fixes the parts every screen relies on. Returns null if there's no Pokemon to recover.
function shape(p) {
  if (!isObject(p) || !isText(p.species)) return null;
  const fix = {};
  if (!isText(p.name)) fix.name = isNumber(p.name) ? String(p.name) : p.species;
  if (!isNumber(p.level)) fix.level = 0;
  for (const k of ["rp", "carryLimit", "mainSkillLevel"]) if (p[k] != null && !isNumber(p[k])) fix[k] = 0;
  for (const k of ["nature", "frequency", "specialty", "berry", "mainSkill"]) if (p[k] != null && typeof p[k] !== "string") fix[k] = "";
  if (p.metOn && !/^\d{4}-\d\d-\d\d$/.test(p.metOn)) fix.metOn = "";
  if (p.subskills != null) {
    const bad = v => v != null && !(isObject(v) && (v.name == null || typeof v.name === "string"));
    if (!isObject(p.subskills)) fix.subskills = {};
    else if (Object.values(p.subskills).some(bad)) fix.subskills = Object.fromEntries(Object.entries(p.subskills).filter(([, v]) => !bad(v)));
  }
  if (p.ingredients != null) {
    const bad = v => v != null && typeof v !== "string";
    if (!isObject(p.ingredients)) fix.ingredients = {};
    else if (Object.values(p.ingredients).some(bad)) fix.ingredients = Object.fromEntries(Object.entries(p.ingredients).filter(([, v]) => !bad(v)));
  }
  return Object.keys(fix).length ? { ...p, ...fix } : p;
}

// Every entry needs its own id: edits and removals go by it.
function withIds(list) {
  const seen = new Set();
  return list.map((p, i) => {
    let id = isText(p.id) || typeof p.id === "number" ? p.id : `${p.species}_fixed_${i}`;
    for (let n = 2; seen.has(id); n++) id = `${p.id || p.species}_${n}`;
    seen.add(id);
    return id === p.id ? p : { ...p, id };
  });
}

// Reads what's saved on the device. `damaged` means something couldn't be recovered from the text.
function readRoster(text) {
  if (text == null) return { list: [], damaged: false };
  let data;
  try { data = JSON.parse(text); } catch { return { list: [], damaged: true }; }
  if (!Array.isArray(data)) return { list: [], damaged: true };
  const list = data.map(shape).filter(Boolean);
  return { list: withIds(list), damaged: list.length < data.length };
}

// Checks entries from a file or the scanner against the game's data.
function checkEntries(entries, game) {
  const reasons = {}, valid = [], ids = new Set();
  for (const raw of entries) {
    const r = problem(raw, game, ids);
    if (r) { reasons[r] = (reasons[r] || 0) + 1; continue; }
    const p = shape(raw), sp = game.species[p.species], fix = {};
    if (!p.specialty) fix.specialty = sp.specialty;
    if (!p.berry) fix.berry = sp.berry;
    if (!(isText(p.id) || typeof p.id === "number")) fix.id = `import_${p.species}_${p.name}_${ids.size}`.replace(/\s+/g, "");
    ids.add(fix.id || p.id);
    valid.push(Object.keys(fix).length ? { ...p, ...fix } : p);
  }
  return { valid, reasons };
}

function problem(p, game, ids) {
  const known = (table, key) => typeof key === "string" && Object.hasOwn(table, key);
  if (!isObject(p)) return "not a Pokémon";
  if (!known(game.species, p.species)) return "unknown species";
  if (!known(game.mainSkills, p.mainSkill)) return "unknown main skill";
  if (!isNumber(p.level) || +p.level < 1 || +p.level > MAX_LEVEL) return "impossible level";
  if (p.rp != null && (!isNumber(p.rp) || +p.rp < 0)) return "bad RP";
  if (p.nature && !known(game.natures, p.nature)) return "unknown nature";
  for (const e of Object.values(isObject(p.subskills) ? p.subskills : {})) if (e && e.name && !known(game.subskills, e.name)) return "unknown subskill";
  for (const i of Object.values(isObject(p.ingredients) ? p.ingredients : {})) if (i && !game.ingredients.some(x => x.name === i)) return "unknown ingredient";
  if (p.id != null && ids.has(p.id)) return "repeated in the file";
  return null;
}

// A Board that every Board screen can show, or null if this isn't one.
function cleanBoard(data, empty) {
  if (!isObject(data) || !Array.isArray(data.weeks)) return null;
  if (data.players != null && !Array.isArray(data.players)) return null;
  const plain = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v == null || typeof v !== "object"));
  const players = (data.players || empty.players).filter(isText);
  if (!players.length && (data.players || []).length) return null;
  const weeks = data.weeks.filter(isObject).map((w, i) => ({ ...plain(w), id: w.id != null && typeof w.id !== "object" ? w.id : `week_fixed_${i}`,
    winners: Array.isArray(w.winners) ? w.winners.filter(isText) : [],
    ...(isObject(w.scores) ? { scores: Object.fromEntries(Object.entries(w.scores).filter(([, v]) => isNumber(v)).map(([k, v]) => [k, +v])) } : {}) }));
  const shinyLog = (Array.isArray(data.shinyLog) ? data.shinyLog : []).filter(s => isObject(s) && isText(s.species))
    .map((s, i) => ({ ...plain(s), id: s.id != null && typeof s.id !== "object" ? s.id : `shiny_fixed_${i}` }));
  const shinyBaseCounts = Object.fromEntries(Object.entries(isObject(data.shinyBaseCounts) ? data.shinyBaseCounts : {}).filter(([, v]) => isNumber(v)).map(([k, v]) => [k, +v]));
  const removed = (Array.isArray(data.removed) ? data.removed : []).filter(isText); // weeks taken out (sync.js)
  return { ...empty, players, weeks, shinyLog, shinyBaseCounts, ...(removed.length ? { removed } : {}) };
}

// Remind people to keep a copy outside this device: the first time once there's something to lose,
// then every two weeks if the roster changed since the last copy.
function needsBackup({ count, savedAt, changedAt, snoozedUntil }, now) {
  if (count < 10 || (snoozedUntil || 0) > now) return false;
  if (!savedAt) return true;
  return (changedAt || 0) > savedAt && now - savedAt > 14 * DAY;
}

// Today's restore point is kept, so a bad day can't replace yesterday's good copy right away.
const needsRestorePoint = (point, now) => !point || !(now - point.at < DAY) || point.at > now;

const api = { MAX_LEVEL, shape, readRoster, checkEntries, cleanBoard, needsBackup, needsRestorePoint };
root.SafeData = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
