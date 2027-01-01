const test = require("node:test");
const assert = require("node:assert");
const P = require("../scripts/scan/parse.cjs");
const game = require("../gameData.json");

// Positions as read from a real page, on a 1080-px-wide screen.
const screen = () => ({
  header: [{ t: "6,654" }, { t: "Lv.70 Sparky-S" }],
  lines: [
    { t: "Every 28 mins 26 secs", x: 468, y: 380 }, { t: "57", x: 468, y: 515 },
    { t: "Main Skill & Sub Skills", x: 107, y: 700 },
    { t: "Lunar Blessing", x: 276, y: 870 }, { t: "Lv.6", x: 902, y: 890 }, { t: "(Energy for Everyone S)", x: 276, y: 915 },
    { t: "Restores 11 Energy to each helper", x: 276, y: 1000 },
    { t: "Berry Finding S", x: 180, y: 1300 }, { t: "Sleep EXP Bonus", x: 660, y: 1300 },
    { t: "Inventory Up L", x: 180, y: 1470 }, { t: "Ingredient Finder M", x: 660, y: 1470 },
    { t: "O Lv. 80", x: 100, y: 1590 }, { t: "Skill Trigger M", x: 180, y: 1640 },
    { t: "Additional Stats", x: 107, y: 1827 }, { t: "Adamant", x: 200, y: 2010 },
  ],
});

test("scanner reads every field from a full page", () => {
  assert.deepStrictEqual(P.parseRead(screen(), game), {
    rp: 6654, level: 70, name: "Sparky-S", frequency: "28 mins 26 secs", carryLimit: 57,
    mainSkillLevel: 6, mainSkill: "Lunar Blessing (Energy For Everyone S)",
    sub10: "Berry Finding S", sub25: "Sleep EXP Bonus", sub50: "Inventory Up L", sub70: "Ingredient Finder M", sub80: "Skill Trigger M", nature: "Adamant",
  });
});

test("a missed subskill line leaves its slot empty instead of shifting the others", () => {
  const s = screen();
  s.lines = s.lines.filter(l => l.y !== 1300);
  const p = P.parseRead(s, game);
  assert.deepStrictEqual([p.sub10, p.sub25, p.sub50, p.sub80], [undefined, undefined, "Inventory Up L", "Skill Trigger M"]);
});

test("OCR typos are fixed, but S/M/L sizes are never guessed", () => {
  const subs = Object.keys(game.subskills);
  assert.equal(P.pick("lngredient Finder M", subs), "Ingredient Finder M");
  assert.equal(P.pick("Helping Speed", subs), null);
});

test("hours are folded into minutes", () => assert.equal(P.parseFrequency("Every 1 hr 10 mins 5 secs"), "70 mins 5 secs"));

const owned = { id: "a", name: "Cresselia", nature: "Jolly", level: 50, mainSkill: "Charge Strength S Range", ingredients: { 30: "Honey" },
  subskills: { 10: { name: "Skill Trigger M" }, 25: { name: "Helping Bonus" }, 50: { name: "Inventory Up S" }, 70: { name: "Helping Speed S" }, 80: { name: "Berry Finding S" } } };
const scan = { name: "Cresselia", nature: "Jolly", level: 51, mainSkill: "Charge Strength S", sub10: "Skill Trigger M", sub25: "Helping Bonus", sub50: "Inventory Up S", sub70: "Helping Speed M", sub80: "Berry Finding S" };

test("same-named Pokemon are told apart, and an upgraded subskill still matches", () => {
  const twin = { ...owned, id: "b", nature: "Bold", subskills: { 10: { name: "Inventory Up L" } } };
  assert.equal(P.matchRoster(scan, [twin, owned]).owned.id, "a");
});

test("indistinguishable twins ask instead of guessing; strangers are new", () => {
  assert.equal(P.matchRoster(scan, [owned, { ...owned, id: "b" }]).kind, "unsure");
  assert.equal(P.matchRoster({ ...scan, name: "Bob", nature: "Bold", sub10: "x", sub25: "x", sub50: "x", sub80: "x" }, [owned]).kind, "new");
});

test("updates list real changes and leave unreadable fields alone", () => {
  const patch = P.patchFrom(scan, owned);
  assert.ok(!("mainSkill" in patch) && !("ingredients" in patch));
  assert.deepStrictEqual(P.changes(patch, owned).map(c => c.field), ["Lv.70 subskill", "level"]);
});

test("a clipped level label still reads", () => {
  const p = P.parseRead({ header: [{ t: "7,611" }, { t: "v. 59 Mister T." }], lines: [] }, game);
  assert.deepStrictEqual([p.level, p.name], [59, "Mister T."]);
});

test("real-scan regressions: 'Lv.l', Lax, split names, changed nature effect", () => {
  const s = screen();
  s.header = [{ t: "3,601", x: 360, y: 196 }, { t: "HB -D", x: 500, y: 372 }, { t: "Lv.60 Nick", x: 82, y: 371 }];
  s.lines.find(l => l.t === "Lv.6").t = "Lv.l";
  s.lines.find(l => l.t === "Adamant").t = "Lax";
  s.lines.push({ t: "no effect", x: 700, y: 2030 });
  const p = P.parseRead(s, game);
  assert.deepStrictEqual([p.name, p.level, p.mainSkillLevel, p.nature, p.noEffect], ["Nick HB -D", 60, 1, "Lax", true]);
});

test("a different main skill rules out look-alikes; same name and skill survives subskill fixes", () => {
  assert.equal(P.matchRoster({ ...scan, name: "Bob", mainSkill: "Metronome" }, [owned]).kind, "new");
  assert.equal(P.matchRoster({ ...scan, sub10: "x", sub25: "x", sub50: "x" }, [owned]).owned?.id, "a");
});

test("skill level falls back to the description, and the top of a page is ignored", () => {
  const s = screen();
  s.lines = s.lines.filter(l => !/^Lv\.6$|^\(Energy|^Restores/.test(l.t));
  s.lines.find(l => l.t === "Lunar Blessing").t = "Charge Strength S";
  s.lines.push({ t: "anywhere from 542 to 2,166.", x: 276, y: 1000 });
  assert.equal(P.parseRead(s, game).mainSkillLevel, 4);
  assert.deepStrictEqual(P.parseRead({ header: s.header, lines: [{ t: "Specialty", x: 700, y: 160 }] }, game), {});
});

test("a minted nature is recorded as an update", () => {
  assert.equal(P.patchFrom({ ...scan, noEffect: true }, owned).minted, true);
  assert.ok(!("minted" in P.patchFrom(scan, owned)));
});

test("a lower-level scan never overwrites an owned Pokemon", () => {
  assert.equal(P.matchRoster({ ...scan, level: 15 }, [owned]).kind, "new");
});

test("names may start with a digit, and a missed RP falls back to the full-screen read", () => {
  const p = P.parseRead({ header: [{ t: "Lv.54 9Lives", x: 83, y: 380 }], lines: [{ t: "V RP 2,114", x: 229, y: 206 }] }, game);
  assert.deepStrictEqual([p.name, p.level, p.rp], ["9Lives", 54, 2114]);
});

test("a scan that only fits an evolution is recognized as one", () => {
  const g = require("../gameData.json"), P = require("../scripts/scan/parse.cjs");
  const scan = { name: "Fluff", level: 40, rp: 1692, frequency: "36 mins 52 secs", carryLimit: 25, mainSkill: "Charge Energy S", mainSkillLevel: 3, nature: "Hardy",
    sub10: "Skill Trigger M", sub25: "Inventory Up S", sub50: "Helping Speed S", sub70: "Ingredient Finder S", sub80: "Sleep EXP Bonus" };
  const owned = { id: "x", name: "Fluff", species: "Cottonee", ingredients: { 30: "Glossy Avocado", 60: "Snoozy Tomato" } };
  assert.deepEqual(P.evolvedInto(scan, owned, g), ["Whimsicott"]);
  assert.deepEqual(P.evolvedInto(scan, { ...owned, species: "Whimsicott" }, g), []);
  assert.deepEqual(P.evolvedInto({ ...scan, rp: 1200 }, owned, g), [], "RP has to agree too");
  const patch = P.evolutionPatch(owned, "Whimsicott", g);
  assert.equal(patch.species, "Whimsicott");
  assert.deepEqual(patch.ingredients, owned.ingredients);
  assert.equal(patch.name, undefined);
  assert.equal(P.evolutionPatch({ ...owned, name: "Cottonee" }, "Whimsicott", g).name, "Whimsicott");
});

test("a frequency split into pieces is read whole", () => {
  const s = screen();
  s.lines[0] = { t: "Every 1 hr", x: 468, y: 380 };
  s.lines.splice(1, 0, { t: "10 mins 31 secs", x: 690, y: 384 });
  assert.equal(P.parseRead(s, game).frequency, "70 mins 31 secs");
});

test("the species of a new Pokemon is worked out from its numbers", () => {
  const scan = { name: "Fluff", level: 40, rp: 1692, frequency: "36 mins 52 secs", carryLimit: 25, mainSkill: "Charge Energy S", mainSkillLevel: 3, nature: "Hardy",
    sub10: "Skill Trigger M", sub25: "Inventory Up S", sub50: "Helping Speed S", sub70: "Ingredient Finder S", sub80: "Sleep EXP Bonus" };
  assert.ok(P.guessSpecies(scan, game).includes("Whimsicott"));
  assert.deepEqual(P.guessSpecies({ ...scan, nature: undefined }, game), [], "not from an incomplete scan");
});

test("a misread name doesn't make the same Pokemon count twice", () => {
  const a = { name: "Pinto", level: 30, rp: 900, nature: "Bold", sub10: "Skill Trigger M", sub25: "Inventory Up S", sub50: "Helping Speed S" };
  assert.ok(P.sameScan(a, { ...a, name: "Pimto" }));
  assert.ok(!P.sameScan(a, { ...a, rp: 901, nature: "Calm" }));
});

test("Mew and Darkrai can have empty subskill slots; nobody else can", () => {
  const scan = { name: "Nick", level: 20, rp: 1000, frequency: "45 mins 0 secs", carryLimit: 28, mainSkillLevel: 1, nature: "Bashful", sub10: "Helping Bonus" };
  assert.deepEqual(P.missing({ ...scan, mainSkill: "Bad Dreams (Charge Strength M)" }), []);
  assert.deepEqual(P.missing({ ...scan, mainSkill: "Versatile" }), []);
  assert.deepEqual(P.missing(scan, "Darkrai"), ["mainSkill"], "chosen by hand when the skill wasn't read");
  assert.equal(P.missing({ ...scan, mainSkill: "Charge Energy S" }, "Arcanine").length, 4);
  assert.deepEqual(P.guessSpecies({ ...scan, mainSkill: "Versatile" }, game), ["Mew"]);
  assert.deepEqual(P.guessSpecies({ ...scan, mainSkill: "Bad Dreams (Charge Strength M)" }, game), ["Darkrai"]);
});

test("Hisuian Growlithe isn't taken for the regular one, and evolves into its own Arcanine", () => {
  const F = require("../formulas.cjs");
  const sub = { sub10: "Skill Trigger M", sub25: "Inventory Up S", sub50: "Helping Speed S", sub70: "Ingredient Finder S", sub80: "Sleep EXP Bonus" };
  const at = (species, secs) => {
    const p = { species, specialty: "Skills", mainSkill: "Skillful Help S", mainSkillLevel: 2, level: 11, nature: "Hardy", frequency: `${Math.floor(secs / 60)} mins ${secs % 60} secs`, subskills: { 10: { name: sub.sub10 } }, ingredients: {} };
    F.setGame(game);
    return { name: species.split(" ")[0], level: 11, rp: Math.floor(F.production(p, { fullRP: true }).total), frequency: p.frequency, carryLimit: 12, mainSkill: p.mainSkill, mainSkillLevel: 2, nature: "Hardy", ...sub };
  };
  assert.deepEqual(P.guessSpecies(at("Growlithe (Hisuian Form)", 4312), game), ["Growlithe (Hisuian Form)"]);
  assert.deepEqual(P.evolvedInto(at("Arcanine (Hisuian Form)", 2548), { id: "x", name: "Growlithe", species: "Growlithe (Hisuian Form)" }, game), ["Arcanine (Hisuian Form)"]);
});

test("Snom, Frosmoth and the holiday Riolu are told apart in a scan", () => {
  const F = require("../formulas.cjs");
  const sub = { sub10: "Skill Trigger M", sub25: "Inventory Up S", sub50: "Helping Speed S", sub70: "Ingredient Finder S", sub80: "Sleep EXP Bonus" };
  const at = (species, secs) => {
    const s = game.species[species];
    const p = { species, specialty: "Skills", mainSkill: s.mainSkill, mainSkillLevel: 2, level: 11, nature: "Hardy", frequency: `${Math.floor(secs / 60)} mins ${secs % 60} secs`, subskills: { 10: { name: sub.sub10 } }, ingredients: {} };
    F.setGame(game);
    return { name: species.split(" ")[0], level: 11, rp: Math.floor(F.production(p, { fullRP: true }).total), frequency: p.frequency, carryLimit: s.carryLimitBase, mainSkill: p.mainSkill, mainSkillLevel: 2, nature: "Hardy", ...sub };
  };
  // Lv. 11: base frequency x 0.98
  assert.deepEqual(P.guessSpecies(at("Snom", 5684), game), ["Snom"]);
  assert.deepEqual(P.guessSpecies(at("Frosmoth", 3038), game), ["Frosmoth"]);
  assert.deepEqual(P.guessSpecies(at("Riolu (Holiday)", 2842), game), ["Riolu (Holiday)"]);
  assert.deepEqual(P.evolvedInto(at("Frosmoth", 3038), { id: "x", name: "Snom", species: "Snom" }, game), ["Frosmoth"]);
});

test("the ingredients seen in a scan are saved, and only those the species can have", () => {
  const pikachu = game.species.Pikachu, can = s => pikachu["ingredient" + s].find(o => o.amount > 0).ingredient;
  const never = game.ingredients.find(i => !pikachu.ingredient30.some(o => o.ingredient === i.name)).name;
  assert.deepEqual(P.ingredientsOf({ ing30: can(30), ing60: can(60) }, "Pikachu", {}, game), { 30: can(30), 60: can(60) });
  assert.deepEqual(P.ingredientsOf({ ing30: never }, "Pikachu", { 30: can(30) }, game), { 30: can(30) });
  assert.deepEqual(P.ingredientsOf({}, "Pikachu", { 60: can(60) }, game), { 60: can(60) });
});

test("scanning again fills in missing ingredients", () => {
  const ing = game.species.Pikachu.ingredient60.find(o => o.amount > 0).ingredient;
  const owned = { id: "a", name: "Pika", species: "Pikachu", level: 20, rp: 500, nature: "Hardy", mainSkill: game.species.Pikachu.mainSkill, subskills: {}, ingredients: {} };
  const patch = P.ownedPatch({ name: "Pika", level: 20, rp: 500, nature: "Hardy", ing60: ing }, owned, game);
  assert.deepEqual(P.changes(patch, owned), [{ field: "Lv.60 ingredient", from: null, to: ing }]);
  assert.ok(!("ingredients" in P.ownedPatch({ name: "Pika", level: 20, rp: 500, nature: "Hardy" }, owned, game)));
});

test("a bubble that isn't clear is left unread", () => {
  require("node:vm").runInThisContext(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "scanreader.js"), "utf-8"));
  const { ingredientAt } = globalThis.ScanReader, fill = (r, g, b) => { const d = new Uint8ClampedArray(160 * 160 * 4); for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; } return d; };
  assert.equal(ingredientAt(fill(254, 251, 226), 160, 160, 80, 80), null);
  assert.equal(ingredientAt(fill(60, 90, 200), 160, 160, 80, 80), null);
  assert.equal(ingredientAt(fill(0, 0, 0), 160, 160, 80, 10), null); // off the picture
});

test("ingredients it could never have reveal a wrong species", () => {
  const F = require("../formulas.cjs"); F.setGame(game);
  const sp = game.species.Glaceon, ing = s => sp["ingredient" + s].find(o => o.amount > 0 && !game.species.Salamence["ingredient" + s].some(x => x.ingredient === o.ingredient)).ingredient;
  const real = { species: "Glaceon", specialty: sp.specialty, mainSkill: sp.mainSkill, mainSkillLevel: 4, level: 60, nature: "Hardy", frequency: secs(sp.baseFrequency * (1 - 0.002 * 59)), carryLimit: 20,
    subskills: { 10: { name: "Helping Bonus" }, 25: { name: "Skill Trigger M" }, 50: { name: "Inventory Up S" }, 70: { name: "Skill Trigger S" }, 80: { name: "Inventory Up M" } }, ingredients: { 30: ing(30), 60: ing(60) } };
  const rp = Math.round(F.production(real, { fullRP: true }).total);
  const scan = { name: "Frosty", level: 60, rp, frequency: real.frequency, carryLimit: 20, mainSkill: sp.mainSkill, mainSkillLevel: 4, nature: "Hardy", ing30: ing(30), ing60: ing(60),
    ...Object.fromEntries(Object.entries(real.subskills).map(([k, v]) => ["sub" + k, v.name])) };
  const patch = P.ownedPatch(scan, { ...real, id: "a", name: "Frosty", rp, species: "Salamence", ingredients: {} }, game);
  assert.equal(patch.species, "Glaceon");
  assert.equal(patch.berry, sp.berry);
  assert.deepEqual(patch.ingredients, { 30: ing(30), 60: ing(60) });
});
function secs(n) { n = Math.floor(n); return `${Math.floor(n / 60)} mins ${n % 60} secs`; }

test("the PC scanner names ingredients from the measurements it takes", () => {
  const { nameOf } = require("../scripts/scan/parse.cjs");
  assert.equal(nameOf(Array(90).fill(0)), null);
  // The look of a Honey jar as it is stored, so it has to come back as Honey
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "scanreader.js"), "utf-8");
  const look = k => Array.from(atob(src.match(new RegExp(`\\n    "?${k}"?: "([^"]+)"`))[1]), c => (c.charCodeAt(0) - 128) / 200);
  const mean = look("mean"), honey = look("Honey");
  assert.equal(nameOf(mean.map((m, i) => (m + honey[i] * 0.7) * 800)), "Honey");
});

test("Date Met is read wherever it shows, and only a day that can be", () => {
  const day = (t, now = "2026-12-31") => P.parseDay(t, now);
  for (const t of ["2024/07/20", "Jul 20, 2024", "20 July 2024", "07/20/2024", "20/07/2024", "Date Met 2024 / 7 / 20"]) assert.equal(day(t), "2024-07-20", t);
  for (const t of ["2024/02/30", "2019/07/20", "2027/01/05", "12,024", "Lv. 20"]) assert.equal(day(t), null, t);
  const s = screen(), at = (...more) => P.parseRead({ ...s, lines: [...s.lines, ...more] }, game).metOn;
  assert.equal(at(), undefined);
  assert.equal(at({ t: "Date Met", x: 100, y: 2160 }, { t: "2024/07/20", x: 470, y: 2163 }), "2024-07-20");
  assert.equal(at({ t: "Dale Met", x: 100, y: 2160 }, { t: "2024/07/20", x: 100, y: 2230 }), "2024-07-20");
  assert.equal(at({ t: "2024/07/20", x: 470, y: 2163 }), "2024-07-20", "its label can be missed");
  assert.equal(at({ t: "2024/07/20", x: 470, y: 2163 }, { t: "2025/07/20", x: 470, y: 2263 }), undefined, "two dates: neither");
});

test("a Date Met goes to the one on the card, and never to one of two alike", () => {
  const card = { name: "Fluff", level: 40, rp: 1692 }, a = { id: "a", ...card, species: "Whimsicott" };
  assert.equal(P.matchCard(card, [a, { ...a, id: "b", rp: 1500 }]).owned.id, "a");
  assert.deepEqual(P.matchCard(card, [a, { ...a, id: "b" }]).candidates.map(p => p.id), ["a", "b"]);
  assert.deepEqual(P.matchCard(card, [{ ...a, name: "Bob" }]), { kind: "unsure", candidates: [] });
  const patch = P.ownedPatch({ metOn: "2024-07-20" }, a, game);
  assert.deepEqual(P.changes(patch, a), [{ field: "metOn", from: null, to: "2024-07-20" }]);
});

test("the whole Box: who no scan took is left out, and whoever a doubtful scan could be stays", () => {
  const box = [{ id: "a", name: "Fluff", rp: 1692 }, { id: "b", name: "Pinto", rp: 2114 }, { id: "c", name: "Momo", rp: 934 }, { id: "d", name: "Nick", rp: 500 }, { id: "e", name: "Bob", rp: 700 }];
  const rows = [{ p: { name: "Fluff", rp: 1700 }, owned: box[0] }, { p: { name: "Zed", rp: 10 }, isNew: true }, { p: { name: "Pimto", rp: 2200 } }, { p: { name: "X", rp: 1 }, candidates: [box[3]] }];
  const { gone, unclear } = P.leftOut(rows, box);
  assert.deepEqual([gone.map(p => p.id), unclear.map(p => p.id)], [["c", "e"], ["b", "d"]]);
});

test("the whole Box: each scan takes one of the copies, the closest, and different ones still ask", () => {
  const twin = (id, level, nature = "Jolly") => ({ ...owned, id, level, rp: level * 10, nature, species: "Cresselia" });
  const s = { ...scan, level: 50, rp: 500, sub70: "Helping Speed S" }, [a, b, c] = [twin("a", 40), twin("b", 50), twin("c", 50, "Bold")];
  const row = { p: s, candidates: [a, b] };
  assert.equal(P.settleTwins([row], []).get(row).id, "b");
  assert.equal(P.settleTwins([row], ["b"]).get(row).id, "a");
  const other = { p: { ...s, nature: "Calm" }, candidates: [a, b, c] };
  assert.equal(P.settleTwins([other], []).size, 0);
});

test("two of the same species in a row are two: the words of their cards tell them apart", () => {
  const { sameCard } = globalThis.ScanReader, card = new Uint8Array(64 * 24).fill(250), next = card.slice(), noisy = card.map((v, i) => v - i % 9);
  for (let i = 0; i < 6; i++) next[300 + i] = 120; // one digit of the RP
  assert.equal(sameCard(card, noisy), true);
  assert.equal(sameCard(card, next), false);
  assert.equal(sameCard(card, null), false);
});

test("a level cut in two is put back together, and the Pokemon doesn't count twice", () => {
  const scan = { name: "Fluff", level: 40, rp: 1692, frequency: "36 mins 52 secs", carryLimit: 25, mainSkill: "Charge Energy S", mainSkillLevel: 3, nature: "Hardy",
    sub10: "Skill Trigger M", sub25: "Inventory Up S", sub50: "Helping Speed S", sub70: "Ingredient Finder S", sub80: "Sleep EXP Bonus" };
  for (const name of ["0 Fluff", "'0 Fluff", "! Fluff"]) {
    const cut = { ...scan, level: 4, name }, fixed = P.fixLevel(cut, game);
    assert.deepEqual([fixed.level, fixed.name], [40, "Fluff"], name);
    assert.ok(P.sameScan(scan, cut), "even if it couldn't be put back");
  }
  assert.equal(P.fixLevel(scan, game), scan);
  assert.equal(P.fixLevel({ ...scan, level: 4, name: "7 Fluff" }, game).level, 4, "47 doesn't fit either");
});
