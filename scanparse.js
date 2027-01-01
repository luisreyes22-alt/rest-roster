(function (root) {
"use strict";
const F = root.Formulas;

// Pure logic for the Pokemon scanner: OCR lines -> Pokemon fields -> roster match.
// Coordinates are in a 1080-px-wide phone screen; y is each line's vertical centre.

const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// Exact match after normalizing, else a unique best within 2 edits. The trailing size
// letter must agree: "Helping Speed S" vs "M" is a different subskill, not a typo.
function pick(text, options) {
  const t = norm(text);
  if (t.length < 3) return null;
  const exact = options.find(o => norm(o) === t);
  if (exact) return exact;
  const r = options.map(o => [distance(t, norm(o)), o])
    .filter(([, o]) => !/ [SML]$/.test(o) || norm(o).slice(-1) === t.slice(-1))
    .sort((a, b) => a[0] - b[0]);
  return r[0] && r[0][0] <= (t.length > 8 ? 2 : 1) && (!r[1] || r[1][0] > r[0][0]) ? r[0][1] : null;
}

function parseFrequency(t) {
  const m = t.match(/Every\s+(?:(\d+)\s*h\w*\s*)?(?:(\d+)\s*min\w*\s*)?(?:(\d+)\s*sec\w*)?/i);
  if (!m || !(m[1] || m[2] || m[3])) return null;
  // The app's freqToSecs only understands "X mins Y secs", so fold hours into minutes.
  return `${(+m[1] || 0) * 60 + (+m[2] || 0)} mins ${+m[3] || 0} secs`;
}

function parseSkill(text, game) {
  const t = norm(text);
  return Object.keys(game.mainSkills).filter(k => t.startsWith(norm(k))).sort((a, b) => norm(b).length - norm(a).length)[0] || null;
}

// Fallback when OCR drops the "Lv." label: the amounts in the description give the level.
function levelFromText(text, skill, game) {
  const nums = new Set((text.replace(/(\d),(\d{3})/g, "$1$2").match(/\d+/g) || []).map(Number));
  const hits = new Set();
  for (const n of [skill, skill + " Range"])
    for (const a of Object.values(game.mainSkills[n]?.activations || {}))
      a.valuesByLevel.forEach((v, i) => { if (nums.has(v) && a.valuesByLevel.indexOf(v) === a.valuesByLevel.lastIndexOf(v)) hits.add(i + 1); });
  return hits.size === 1 ? [...hits][0] : null;
}

const FIELDS = ["name", "level", "rp", "frequency", "carryLimit", "mainSkill", "mainSkillLevel", "nature", "sub10", "sub25", "sub50", "sub70", "sub80"];
const OPTIONAL = ["metOn"]; // further down the page: read when someone scrolls to it, never missed
const ING_FIELDS = ["ing30", "ing60"]; // read from their pictures; a scan is still good without them

// ── Date Met ──
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const LAUNCH = "2023-06-01"; // nobody met a Pokemon before the game came out
// "2024/07/20", "Jul 20, 2024", "20 July 2024" or "07/20/2024" -> "2024-07-20"; null if it isn't a day that can be
function parseDay(text, today = new Date(Date.now() + 864e5).toISOString().slice(0, 10)) {
  const t = String(text || ""), month = w => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;
  let m, y, mo, d;
  if ((m = t.match(/(?:^|\D)(20\d\d)\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})(?!\d)/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = t.match(/([A-Za-z]{3,9})\.?\s*(\d{1,2})\s*[,.]?\s*(20\d\d)(?!\d)/)) && month(m[1])) [y, mo, d] = [+m[3], month(m[1]), +m[2]];
  else if ((m = t.match(/(?:^|\D)(\d{1,2})\s*([A-Za-z]{3,9})\.?\s*[,.]?\s*(20\d\d)(?!\d)/)) && month(m[2])) [y, mo, d] = [+m[3], month(m[2]), +m[1]];
  else if ((m = t.match(/(?:^|\D)(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(20\d\d)(?!\d)/))) [y, mo, d] = +m[1] > 12 ? [+m[3], +m[2], +m[1]] : [+m[3], +m[1], +m[2]];
  else return null;
  const day = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, real = new Date(day + "T12:00:00Z");
  return !isNaN(real) && real.toISOString().slice(0, 10) === day && day >= LAUNCH && day <= today ? day : null;
}
// The "Date Met" label, wherever it is on the screen
const metLabel = lines => lines.find(l => { const t = norm(l.t).slice(0, 7); return t.length > 5 && distance(t, "datemet") <= 1; }) || null;
// Where to look closer: the label, or the date itself
const metSpot = lines => metLabel(lines) || lines.find(l => parseDay(l.t)) || null;
// Its day: in the same line, to its right, or right below
function metOn(lines, today) {
  const at = metLabel(lines);
  // White letters on a colored label often aren't read. The page has no other dates, so one alone is it
  if (!at) { const days = [...new Set(lines.map(l => parseDay(l.t, today)).filter(Boolean))]; return days.length === 1 ? days[0] : null; }
  const row = lines.filter(l => l !== at && Math.abs(l.y - at.y) < 35 && l.x > at.x).sort((a, b) => a.x - b.x);
  const below = lines.filter(l => l.y >= at.y + 35 && l.y < at.y + 130).sort((a, b) => a.y - b.y || a.x - b.x);
  return parseDay([at, ...row].map(l => l.t).join(" "), today) || below.map(l => parseDay(l.t, today)).find(Boolean) || null;
}

function parseRead({ lines, header }, game) {
  const p = {};
  // Scrolled to the top: there's no thumbnail card, so the header crop is unrelated text.
  if (lines.some(l => /^(Specialty|Ribbon|EXP to go)$/i.test(l.t))) return p;
  // The level and name share a row but OCR may split them; rejoin left to right.
  const at = header.find(l => /^\W*[LIlv][v.]*\s*\d{1,3}(\s|$)/i.test(l.t));
  const row = at && at.y != null ? header.filter(l => Math.abs(l.y - at.y) < 50).sort((a, b) => a.x - b.x) : [];
  const texts = row.length > 1 ? [...header.filter(l => !row.includes(l)), { t: row.map(l => l.t).join(" ") }] : header;
  for (const { t } of texts) {
    let m;
    if ((m = t.match(/^(?:R?P\s*)?(\d{1,2}[,.]\d{3}|\d{2,4})$/))) p.rp = +m[1].replace(/\D/g, "");
    else if ((m = t.match(/^\D{0,5}(\d{1,3})\s+(\S.*)$/))) { p.level = +m[1]; p.name = m[2].trim(); }
    else if ((m = t.match(/^Lv\.?\s*(\d{1,3})$/i))) p.level = +m[1];
    else if (p.level && !p.name && /[a-z]/i.test(t)) p.name = t.trim();
  }
  // Backup: the full-screen read sometimes catches what the enlarged header misses (e.g. "2,114").
  for (const { t, x, y } of lines.filter(l => l.x < 620 && l.y > 150 && l.y < 320)) {
    let m;
    if (!p.rp && (m = t.match(/^(?:\D{0,3}\s)?(?:R?P\s*)?(\d{1,2}[,.]\d{3}|\d{3,4})$/))) p.rp = +m[1].replace(/\D/g, "");
    else if (!p.level && (m = t.match(/^Lv\.?\s*(\d{1,3})$/i))) p.level = +m[1];
    else if (!p.name && y > 235 && x > 310 && !/^Lv/i.test(t)) p.name = t.trim();
  }
  const heading = re => lines.find(l => re.test(l.t) && l.x < 300);
  const main = heading(/Skill\s*&\s*Sub/i), extra = heading(/ditional Stats/i);
  // "Every 1 hr" and "10 mins 31 secs" can come as separate pieces of one row
  const every = lines.find(l => /Every\b/.test(l.t));
  if (every) p.frequency = parseFrequency(lines.filter(l => l === every || (Math.abs(l.y - every.y) < 30 && l.x > every.x)).sort((a, b) => a.x - b.x).map(l => l.t).join(" "));
  if (main) {
    const freq = lines.find(l => /Every\b/.test(l.t));
    const carry = lines.find(l => /^\d{1,3}$/.test(l.t) && l.x > 400 && l.x < 700 && l.y < main.y && l.y > (freq ? freq.y + 60 : main.y - 250));
    if (carry) p.carryLimit = +carry.t;
    const box = lines.filter(l => l.x > 240 && l.y > main.y + 60 && l.y < (extra ? extra.y - 560 : main.y + 480)).sort((a, b) => a.y - b.y);
    const lv = box.map(l => l.t.match(/Lv\.?\s*(\d|[lI|])$/)).find(Boolean);
    if (lv) p.mainSkillLevel = +lv[1] || 1; // OCR reads "Lv.1" as "Lv.l"
    p.mainSkill = parseSkill(box.filter(l => l.x < 700).map(l => l.t.replace(/\s*Lv\.?\s*[\dlI|]+$/, "")).join(" "), game);
    if (!p.mainSkillLevel && p.mainSkill) p.mainSkillLevel = levelFromText(box.map(l => l.t).join(" "), p.mainSkill, game);
  }
  if (extra) {
    // Rows sit at fixed distances above "Additional Stats", so a missed line can't
    // shift the other subskills into the wrong slot.
    const slots = [["80", null], ["50", "70"], ["10", "25"]];
    for (const l of lines) {
      if (l.y >= extra.y) { const n = l.x < 540 && pick(l.t, Object.keys(game.natures)); if (n) p.nature = n; if (/no effect/i.test(l.t)) p.noEffect = true; continue; }
      const row = Math.round((extra.y - l.y - 187) / 170);
      if (row < 0 || row > 2 || Math.abs(extra.y - l.y - 187 - row * 170) > 50) continue;
      const slot = slots[row][l.x < 540 ? 0 : 1], s = slot && pick(l.t, Object.keys(game.subskills));
      if (s) p["sub" + slot] = s;
    }
  }
  p.metOn = metOn(lines);
  // "No effect" on a nature that normally has one means a mint was used.
  if (!(p.noEffect && game.natures[p.nature]?.buff)) delete p.noEffect;
  for (const k of Object.keys(p)) if (p[k] == null) delete p[k];
  return p;
}

// Mew and Darkrai start with empty subskill slots ("—") that players fill in later. They're told
// apart by main skill or name, or by the species someone chose.
const emptySlots = (p, species) => /^(Mew|Darkrai)$/.test(species || "") || /^(Versatile|Bad Dreams)/.test(p.mainSkill || "") || /^(mew|darkrai)$/.test(norm(p.name));
const missing = (p, species) => FIELDS.filter(f => p[f] == null && !(f.startsWith("sub") && emptySlots(p, species)));
const subsOf = p => [10, 25, 50, 70, 80].map(s => p["sub" + s] || p.subskills?.[s]?.name || null);

// Same skill, allowing for "Charge Strength S" vs the game data's "... S Range" and the like.
function sameSkill(a, b) { const x = norm(a), y = norm(b); return x.includes(y) || y.includes(x); }

// Nature + subskills + nickname + main skill identify an individual even after it levels up.
function similarity(scan, owned) {
  const a = subsOf(scan), b = subsOf(owned);
  let s = a.reduce((n, x, i) => n + (x && x === b[i] ? 2 : 0), 0);
  if (scan.nature && scan.nature === owned.nature) s += 2;
  const x = norm(scan.name), y = norm(owned.name);
  if (x && (x === y || (x.length > 4 && distance(x, y) <= 1) || (y.length > 4 && x.startsWith(y)))) s += 4;
  const named = s > 0 && (x === y || (x.length > 4 && distance(x, y) <= 1) || (y.length > 4 && x.startsWith(y)));
  if (x && x === y) s += 1;
  if (scan.mainSkill && owned.mainSkill) s += sameSkill(scan.mainSkill, owned.mainSkill) ? 2 : -4;
  return { s, sure: named || a.filter((v, i) => v && v === b[i]).length >= 4 };
}

function matchRoster(scan, roster) {
  // Levels never go down, so a lower-level scan can't be an owned Pokemon.
  const ranked = roster.filter(p => !(scan.level < p.level)).map(p => ({ p, ...similarity(scan, p) })).sort((a, b) => b.s - a.s);
  const [best, second] = ranked;
  if (!best || best.s < 7) return { kind: "new" };
  if (best.s >= 10 && best.sure && (!second || best.s - second.s >= 3)) return { kind: "owned", owned: best.p };
  return { kind: "unsure", candidates: ranked.filter(r => r.s >= 7).slice(0, 5).map(r => r.p) };
}

function patchFrom(scan, owned) {
  const patch = { subskills: {} };
  for (const f of ["level", "rp", "frequency", "carryLimit", "mainSkillLevel", "nature"]) if (scan[f] != null) patch[f] = scan[f];
  if (scan.noEffect) patch.minted = true;
  if (scan.metOn) patch.metOn = scan.metOn;
  // OCR can't tell "Charge Strength S" from the game data's "... S Range" variant.
  if (scan.mainSkill && !(owned && norm(owned.mainSkill).startsWith(norm(scan.mainSkill)))) patch.mainSkill = scan.mainSkill;
  for (const s of [10, 25, 50, 70, 80]) {
    if (scan["sub" + s]) patch.subskills[s] = { name: scan["sub" + s], locked: scan.level < s };
    else if (owned?.subskills?.[s]) patch.subskills[s] = owned.subskills[s];
  }
  return patch;
}

function changes(patch, owned) {
  const out = [];
  for (const [k, v] of Object.entries(patch)) {
    if (k === "subskills") { for (const s of Object.keys(v)) if (v[s].name !== owned.subskills?.[s]?.name) out.push({ field: "Lv." + s + " subskill", from: owned.subskills?.[s]?.name ?? null, to: v[s].name }); }
    else if (k === "ingredients") { for (const s of Object.keys(v)) if (v[s] !== (owned.ingredients?.[s] || undefined)) out.push({ field: "Lv." + s + " ingredient", from: owned.ingredients?.[s] || null, to: v[s] }); }
    else if (String(owned[k] ?? "") !== String(v)) out.push({ field: k, from: owned[k] ?? null, to: v });
  }
  return out;
}

// Everything a species can become, however many steps away.
const descendants = (name, game) => Object.keys(game.species).filter(n => game.species[n].evolvesFrom === name).flatMap(n => [n, ...descendants(n, game)]);

// Do the scan's frequency, RP and main skill fit this species? All three follow from the
// species, level, nature and subskills, so a wrong species almost never fits.
function fitsSpecies(scan, name, rolls, game) {
  const sp = game.species[name];
  if (scan.mainSkill && !sameSkill(scan.mainSkill, sp.mainSkill)) return false;
  const p = { ...patchFrom(scan, null), species: name, specialty: sp.specialty, mainSkill: sp.mainSkill };
  const has = n => F.hasUnlockedSubskill(p, n);
  const nature = (!scan.noEffect && game.natures[scan.nature]) || {};
  const pace = (1 - 0.002 * (scan.level - 1)) * (nature.buff === "Speed of help" ? 0.9 : nature.nerf === "Speed of help" ? 1.075 : 1)
    * (1 - (has("Helping Speed M") ? 0.14 : 0) - (has("Helping Speed S") ? 0.07 : 0));
  // Sleep ribbons speed up Pokemon that can still evolve
  const ribbons = [[1], [1, 0.95, 0.88], [1, 0.89, 0.75]][Math.min(sp.remainingEvolutions, 2)];
  const shown = F.freqToSecs(scan.frequency) / (sp.baseFrequency * pace);
  if (!ribbons.some(r => Math.abs(shown / r - 1) < 0.004)) return false;
  // RP depends on which ingredients it has, so try them all where that isn't known
  const options = (slot, at) => {
    if (scan.level < at) return [undefined];
    const all = [...new Set(sp["ingredient" + slot].filter(o => o.amount > 0).map(o => o.ingredient))];
    return all.includes(rolls?.[slot]) ? [rolls[slot]] : all.length ? all : [undefined];
  };
  for (const a of options(0, 0)) for (const b of options(30, 30)) for (const c of options(60, 60)) {
    const rp = F.production({ ...p, ingredients: { 0: a, 30: b, 60: c } }, { fullRP: true }).total;
    if (Math.abs(rp / scan.rp - 1) < 0.005) return true;
  }
  return false;
}

// The species an owned Pokemon has evolved into, judging by its scan: [] if it hasn't, and
// several if they can't be told apart.
function evolvedInto(scan, owned, game) {
  if (missing(scan).some(f => f !== "mainSkill") || !game.species[owned.species]) return [];
  F.setGame(game);
  const later = descendants(owned.species, game);
  if (!later.length || fitsSpecies(scan, owned.species, owned.ingredients, game)) return [];
  return later.filter(n => fitsSpecies(scan, n, owned.ingredients, game));
}

// The Lv. 30 and 60 ingredients after a scan: what it saw, if that species can have it; else what was there.
const canHave = (name, slot, ingredient, game) => !!game.species[name]?.["ingredient" + slot].some(o => o.ingredient === ingredient && o.amount > 0);
function ingredientsOf(scan, name, before, game) {
  const out = { ...before };
  for (const slot of [30, 60]) if (scan["ing" + slot] && canHave(name, slot, scan["ing" + slot], game)) out[slot] = scan["ing" + slot];
  return out;
}

// What changes along with the species. Ingredients stay when the new species can have them.
function evolutionPatch(owned, name, game) {
  const sp = game.species[name], patch = { species: name, specialty: sp.specialty, berry: sp.berry, mainSkill: sp.mainSkill };
  if (owned.ingredients) patch.ingredients = Object.fromEntries(Object.entries(owned.ingredients).filter(([s, i]) => sp["ingredient" + s]?.some(o => o.ingredient === i)));
  if (owned.name === owned.species) patch.name = name; // no nickname: the game renames it
  return patch;
}

// Species a scan fits, for one that isn't in the roster yet.
function guessSpecies(scan, game) {
  if (missing(scan).some(f => f !== "mainSkill")) return [];
  F.setGame(game);
  const named = Object.keys(game.species).find(n => norm(n) === norm(scan.name));
  let fits = Object.keys(game.species).filter(n => fitsSpecies(scan, n, { 30: scan.ing30, 60: scan.ing60 }, game));
  // Its ingredients can settle which one it is
  const carries = fits.filter(n => [30, 60].every(s => !scan["ing" + s] || canHave(n, s, scan["ing" + s], game)));
  if (carries.length) fits = carries;
  // A main skill only one species has gives it away
  if (!fits.length && scan.mainSkill) { const own = Object.keys(game.species).filter(n => game.species[n].mainSkill === scan.mainSkill); if (own.length === 1) fits = own; }
  return named && (fits.includes(named) || !fits.length) ? [named] : fits;
}

// The species an owned Pokemon should have after a scan, if not the one it was saved with.
// [] when that one is right, several when they can't be told apart.
function speciesNow(scan, owned, game) {
  const into = evolvedInto(scan, owned, game);
  // Ingredients it could never have mean it was saved as the wrong species
  if (!into.length && [30, 60].some(s => scan["ing" + s] && !canHave(owned.species, s, scan["ing" + s], game))) return guessSpecies(scan, game).filter(n => n !== owned.species);
  return into;
}

// Changes a scan makes to an owned Pokemon, evolution included.
function ownedPatch(scan, owned, game) {
  const into = speciesNow(scan, owned, game);
  const patch = { ...patchFrom(scan, owned), ...(into.length === 1 ? evolutionPatch(owned, into[0], game) : {}) };
  if (scan.ing30 || scan.ing60) patch.ingredients = ingredientsOf(scan, patch.species || owned.species, patch.ingredients || owned.ingredients, game);
  return patch;
}

// "Lv. 25 Momo" is sometimes read as "Lv. 2" and "5 Momo", or "! Momo". A level under 10 that fits no species with
// its RP and frequency, next to a name with something in front, is looked for among the ten it can be.
function fixLevel(scan, game) {
  const m = scan.level < 10 && String(scan.name || "").match(/^[^\p{L}\p{N}]*(\d?)[^\p{L}\p{N}]*\s+(\S.*)$/u);
  if (!m || missing(scan).some(f => f !== "mainSkill")) return scan;
  F.setGame(game);
  const fits = level => Object.keys(game.species).some(n => fitsSpecies({ ...scan, level }, n, { 30: scan.ing30, 60: scan.ing60 }, game));
  if (fits(scan.level)) return scan;
  const could = (m[1] ? [+m[1]] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).map(d => scan.level * 10 + d).filter(fits);
  return could.length === 1 ? { ...scan, level: could[0], name: m[2] } : scan;
}

// The same Pokemon seen again, even if its name was misread once.
function sameScan(a, b) {
  const subs = SUB_FIELDS.filter(s => a[s] && b[s]);
  // Same RP, nature and five subskills: one of the two levels was misread
  if (a.rp === b.rp && a.nature && a.nature === b.nature && subs.length === 5 && subs.every(s => a[s] === b[s])) return true;
  if (a.rp === b.rp && a.nature && a.nature === b.nature && a.level === b.level && subs.filter(s => a[s] === b[s]).length >= 3) return true;
  if (norm(a.name) !== norm(b.name) || (a.rp !== b.rp && a.nature !== b.nature)) return false;
  return subs.length ? subs.every(s => a[s] === b[s]) : a.rp === b.rp;
}
// The one in the list that a scrolled-down screen shows, going by the little card on top. Two alike: null.
function byCard(card, list, of = x => x) {
  const same = list.filter(x => { const p = of(x); return +p.level === card.level && +p.rp === card.rp && distance(norm(p.name), norm(card.name)) <= 1; });
  return same.length === 1 ? same[0] : null;
}
// Someone whose Date Met was seen but not the rest of the page: who in the Box it is
function matchCard(card, roster) {
  const sure = byCard(card, roster);
  if (sure) return { kind: "owned", owned: sure };
  return { kind: "unsure", candidates: roster.filter(p => p.level <= card.level && distance(norm(p.name), norm(card.name)) <= 1).slice(0, 8) };
}
// ── The whole Box ──
// Copies of one Pokemon saved twice can't be told apart, and here it doesn't matter which one stays:
// each scan takes one, the closest, and only what no scan took is left over. rows: [{ p, candidates }],
// the unsure ones. taken: ids that others are already. Returns Map row -> owned.
function settleTwins(rows, taken) {
  const used = new Set(taken), out = new Map();
  const who = p => JSON.stringify([norm(p.name), p.species, p.nature || null, subsOf(p)]);
  for (const r of rows) {
    const left = r.candidates.filter(c => !used.has(c.id));
    const off = c => Math.abs(c.level - r.p.level) * 1e5 + Math.abs((c.rp || 0) - r.p.rp);
    const near = left.slice().sort((a, b) => off(a) - off(b));
    const looks = c => c.nature === r.p.nature && subsOf(r.p).every((s, i) => s === subsOf(c)[i]) && norm(c.name) === norm(r.p.name);
    const same = near.filter(looks);
    if (!same.length || same.some(c => who(c) !== who(same[0]))) continue;
    out.set(r, same[0]); used.add(same[0].id);
  }
  return out;
}
// What a scan of the whole Box says is no longer there. rows: every one found, as { p, owned, isNew, candidates }:
// owned (who it is) or isNew once that's decided. One still undecided may be any that looks like it, so those stay.
function leftOut(rows, roster) {
  const seen = new Set(rows.filter(r => r.owned).map(r => r.owned.id)), unclear = new Set();
  for (const r of rows) {
    if (r.owned || r.isNew) continue;
    for (const o of roster) if (!seen.has(o.id) && ((r.candidates || []).some(c => c.id === o.id) || distance(norm(o.name), norm(r.p.name)) <= 1 || +o.rp === r.p.rp)) unclear.add(o.id);
  }
  const rest = roster.filter(o => !seen.has(o.id));
  return { gone: rest.filter(o => !unclear.has(o.id)), unclear: rest.filter(o => unclear.has(o.id)) };
}

const SUB_FIELDS = ["sub10", "sub25", "sub50", "sub70", "sub80"];

const api = { fixLevel, settleTwins, leftOut, OPTIONAL, parseDay, metSpot, metOn, byCard, matchCard, speciesNow, descendants, ING_FIELDS, ingredientsOf, guessSpecies, ownedPatch, sameScan, evolvedInto, evolutionPatch, norm, distance, pick, parseFrequency, parseRead, missing, emptySlots, matchRoster, patchFrom, changes, FIELDS };

root.ScanParse = api;
})(typeof self !== "undefined" ? self : globalThis);
