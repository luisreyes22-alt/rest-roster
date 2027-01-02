// Opens the real app in a browser and uses it, with made-up Pokémon: npm run test:screens
// (the first time, npx playwright install chromium). GitHub runs it on every pull request; a screen that fails leaves
// its picture in screens-failed/. Nothing is loaded from the internet: pictures, icons and fonts are left out.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..", ".."), FAILED = path.join(ROOT, "screens-failed");
execFileSync(process.execPath, [path.join(ROOT, "scripts", "make-test-roster.cjs")], { cwd: ROOT, stdio: "ignore" });
const BOX = JSON.parse(fs.readFileSync(path.join(ROOT, "test-roster.json"), "utf8"));
const GAME = require("../../gameData.json");
const WEEK = { island: "Cyan Beach", meal: "salad", pot: 69, berries: ["", "", ""], bonus: "", dish: "", kept: {}, excluded: [], campUntil: 0, goal: "strength", recipeLevel: 30, areaBonus: { "Cyan Beach": 20 },
  have: { shards: 900000, candy: { Bulbasaur: 900, Squirtle: 900, Charmander: 900 } } };
const SIZES = { "phone, light": [375, 812, "light"], "small phone, dark": [320, 640, "dark"], "computer, light": [1440, 900, "light"], "computer, dark": [1440, 900, "dark"] };
// Each screen's address and what the tab says there
const SCREENS = { home: "DrowsyCraft · Pokémon Sleep companion", roster: "Box", add: "Add Pokémon", team: "Dream Team", missing: "Missing", compare: "Compare", seeds: "Seeds & Mints", nap: "Nap Island",
  events: "Events", board: "Board", plan: "Island plan", go: "Who can go", dishes: "Dishes" };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };

// Several at once, each with its own browser storage
describe("screens", { concurrency: 4 }, () => {
let server, browser, address;
before(async () => {
  server = http.createServer((q, r) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(r);
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  address = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

// Opens the app as someone who already has a Box. signedIn: with the made-up group of cloud-stub.js.
// use(page) does the test; any error the app has on the way fails it.
async function open(t, { size = "phone, light", at = "#home", box = BOX, week = WEEK, signedIn = false, time = "2026-12-30T15:00:00-04:00" }, use) {
  const [width, height, colorScheme] = SIZES[size], errors = [];
  const context = await browser.newContext({ viewport: { width, height }, colorScheme, serviceWorkers: "block", timezoneId: "America/La_Paz", locale: "en-US", reducedMotion: "reduce" });
  try {
    await context.route("**/*", route => {
      const url = route.request().url(), react = /\/(react(?:-dom)?)\.production\.min\.js$/.exec(url);
      if (react) return route.fulfill({ path: path.join(ROOT, "node_modules", react[1], "umd", react[1] + ".production.min.js"), contentType: "text/javascript" });
      if (url === address + "cloud.js") return route.fulfill(signedIn ? { path: path.join(__dirname, "cloud-stub.js"), contentType: "text/javascript" } : { body: "window.Cloud = { ready: false };", contentType: "text/javascript" });
      return url.startsWith(address) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await page.clock.install({ time: new Date(time) }); // always the same day, whenever it runs
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.addInitScript(([box, week, signedIn]) => {
      if (localStorage.getItem("pks_roster_v2")) return;
      localStorage.setItem("pks_roster_v2", box); localStorage.setItem("pks_week_v1", week);
      if (signedIn) localStorage.setItem("pks_cloud", JSON.stringify({ uid: "u1", base: {} }));
    }, [JSON.stringify(box), JSON.stringify(week), signedIn]);
    await page.goto(address + at);
    await enter(page);
    try {
      await use(page);
      assert.deepStrictEqual(errors, []);
    } catch (e) {
      fs.mkdirSync(FAILED, { recursive: true });
      await page.screenshot({ path: path.join(FAILED, t.name.replace(/[^a-z0-9]+/gi, "-") + ".png") }).catch(() => {});
      throw e;
    }
  } finally { await context.close(); }
}
// The splash waits for a tap
async function enter(page) {
  await page.getByRole("button", { name: /Tap to continue|Toca para continuar/ }).click();
  await page.locator("main h1, main h2").first().waitFor();
}
const saved = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
// Nothing wider than the screen, and no screen that stopped working
async function looksRight(page) {
  assert.strictEqual(await page.getByText(/stopped working/).count(), 0, "it stopped working");
  const [wide, screen, who] = await page.evaluate(() => {
    const w = document.documentElement.clientWidth, out = [...document.querySelectorAll("main *")].find(e => e.getBoundingClientRect().right > w + 1 && !e.closest("[class*=scroll], .chips, svg") && getComputedStyle(e).position !== "absolute");
    return [document.documentElement.scrollWidth, w, out ? `${out.tagName}.${out.className} "${out.textContent.slice(0, 40)}"` : ""];
  });
  assert.ok(wide <= screen, `${wide - screen} px wider than the screen: ${who}`);
}

async function visitAll(page) {
  // The Board is only for those in a group or with weeks logged; for anyone else its address goes to Home
  const hasBoard = await page.evaluate(() => window.Cloud.ready);
  if (hasBoard) await page.getByRole("button", { name: "Open the Board" }).waitFor();
  for (const [screen, its] of Object.entries(SCREENS)) try {
    const title = screen === "board" && !hasBoard ? SCREENS.home : screen === "home" && hasBoard ? "My week" : its;
    await page.evaluate(to => { location.hash = to; }, screen);
    await page.waitForFunction(t => document.title.replace(/ · DrowsyCraft$/, "") === t, title, { timeout: 5000 });
    await page.locator("main h1:visible, main h2:visible").first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    await looksRight(page);
  } catch (e) { e.message = `${screen}: ${e.message}`; throw e; }
}

for (const size of Object.keys(SIZES)) for (const signedIn of [false, true])
  test(`every screen opens: ${size}${signedIn ? ", signed in" : ""}`, t => open(t, { size, signedIn }, visitAll));
test("in Spanish: every screen opens, with no English sentences left, and Settings turns it off", async t => {
  for (const size of ["phone, light", "small phone, dark"]) await open(t, { size, signedIn: true }, async page => {
    await page.evaluate(() => { location.hash = "settings"; });
    await page.getByRole("switch", { name: /En español/ }).click(); await enter(page);
    await page.getByRole("heading", { name: "Ajustes" }).first().waitFor();
    const left = new Set();
    for (const screen of Object.keys(SCREENS)) {
      await page.evaluate(to => { location.hash = to; }, screen);
      await page.locator("main h1:visible, main h2:visible").first().waitFor();
      await page.waitForTimeout(700);
      await looksRight(page);
      for (const m of await page.evaluate(() => [...window.Spanish.missing])) if (/\b(the|your|you|with|from|and|this|is|are|for|of|it|not|by)\b/i.test(m)) left.add(`${screen}: ${m}`);
    }
    assert.deepStrictEqual([...left], []);
    await page.evaluate(() => { location.hash = "settings"; });
    await page.getByRole("switch", { name: /En español/ }).click(); await enter(page);
    await page.getByRole("heading", { name: "Settings" }).first().waitFor();
  });
});
test("the splash waits for a tap, and Enter works too", t => open(t, {}, async page => {
  await page.reload();
  const splash = page.getByRole("button", { name: /Tap to continue/ });
  await splash.waitFor();
  await page.clock.runFor(10000);
  assert.strictEqual(await splash.count(), 1);
  await page.keyboard.press("Enter");
  await page.locator("main h1, main h2").first().waitFor();
}));
test("someone new, with an empty Box, can open every screen", t => open(t, { box: [], week: {} }, visitAll));

test("Nap Island: suggests who their teams use, whoever is on this week's apart, and Home says the same", async t => {
  await open(t, { at: "#nap" }, async page => {
    const rows = page.getByRole("list", { name: "Best for Nap Island" }).first().getByRole("button");
    await rows.first().waitFor();
    for (const text of await rows.allInnerTexts()) assert.match(text, /On your team on \d of 6 islands|Gets on your team at Lv\./);
    await page.getByText(/^On this week's team \(\d\)$/).click();
    await page.getByText("They'd leave it for the week.").waitFor();
    await looksRight(page);
    const { picks } = await saved(page, "pks_nap_v1"), team = (await saved(page, "pks_raise_v1"))[0].team, name = id => BOX.find(p => p.id === id).name;
    assert.ok(picks.length > 0);
    const first = (await rows.first().innerText()).match(/(\S.*) Lv\.\s\d+/)[1].trim();
    assert.ok(!team.map(name).includes(first));
    // Filters: who matches without being on a team shows too, only shiny ones here
    const shiny = BOX.filter(p => p.isShiny && p.level < 70).map(p => p.name), names = async () => (await page.locator("main li .seed").allInnerTexts()).map(t => t.match(/(\S.*) Lv\.\s\d+/)[1].trim());
    await page.getByRole("button", { name: "Shiny" }).click();
    await page.getByRole("list", { name: "Others" }).waitFor();
    assert.deepStrictEqual((await names()).sort(), shiny.sort());
    await page.getByRole("button", { name: "Shiny" }).click();
    // Early investments: only those who can evolve or are at a low level
    await page.getByRole("button", { name: "Early investments" }).click();
    await page.getByText("Looking at what each could become…").waitFor({ state: "detached" });
    const early = await names(), low = BOX.filter(p => p.level < 30 || GAME.species[p.species].remainingEvolutions > 0).map(p => p.name);
    assert.ok(early.length > 0 && early.every(n => low.includes(n)), early.join());
    await looksRight(page);
    await page.evaluate(() => { location.hash = "home"; });
    await page.getByText(`Send ${first} to Nap Island`).waitFor();
  });
});

test("Box: I used candies updates the Pokémon and what they have, and Undo gives it back", async t => {
  await open(t, { at: "#roster" }, async page => {
    const before = await saved(page, "pks_roster_v2"), one = before.find(p => p.species === "Venusaur");
    await page.getByLabel("Search your Box").fill(one.name);
    await page.locator(".tile").first().click();
    await page.getByRole("dialog").getByRole("button", { name: /I used candies/ }).click();
    await page.waitForFunction(({ id, level }) => JSON.parse(localStorage.getItem("pks_roster_v2")).find(p => p.id === id).level > level, one);
    const have = (await saved(page, "pks_week_v1")).have;
    assert.ok(have.candy.Bulbasaur < 900 && have.shards < 900000 && have.candy.Squirtle === 900);
    await page.getByRole("button", { name: "Undo" }).click();
    await page.waitForFunction(n => JSON.parse(localStorage.getItem("pks_week_v1")).have.shards === n, 900000);
    await page.waitForFunction(text => localStorage.getItem("pks_roster_v2") === text, JSON.stringify(before));
  });
});

test("Filters: pictures to tap in the Box; Cancel and Back change nothing, See N Pokémon does", async t => {
  await open(t, { at: "#roster" }, async page => {
    const tiles = page.locator(".tile"), sheet = page.getByRole("dialog", { name: "Filters" }), is = n => page.waitForFunction(n => document.querySelectorAll(".tile").length === n, n);
    const species = JSON.parse(fs.readFileSync(path.join(ROOT, "gameData.json"), "utf8")).species, type = p => species[p.species].type;
    const wet = BOX.filter(p => ["Water", "Fire"].includes(type(p)));
    const start = async () => { await page.getByRole("button", { name: /^Filters/ }).click(); await sheet.waitFor(); };
    const tap = name => sheet.getByRole("button", { name, exact: true }).click();
    assert.ok(wet.length > 1 && wet.length < BOX.length);
    // Two types: either one
    await start(); await tap("Water"); await tap("Fire");
    await sheet.getByRole("button", { name: `See ${wet.length} Pokémon`, exact: true }).waitFor();
    await tap("Cancel"); await sheet.waitFor({ state: "detached" });
    assert.strictEqual(await tiles.count(), BOX.length);
    await start(); await tap("Water"); await page.goBack(); await sheet.waitFor({ state: "detached" });
    assert.ok(page.url().endsWith("#roster") && await tiles.count() === BOX.length);
    await start(); await tap("Water"); await tap("Fire");
    await sheet.getByRole("button", { name: /^See \d+ Pokémon/ }).evaluate(b => { b.click(); b.click(); }); // a double tap closes it once
    await is(wet.length); await page.getByText(`${wet.length} of ${BOX.length} Pokémon`, { exact: true }).waitFor(); assert.ok(page.url().endsWith("#roster"));
    await looksRight(page);
    // Each one on has its way out
    await page.getByRole("button", { name: "Remove Fire" }).click(); await is(BOX.filter(p => type(p) === "Water").length);
    await page.getByRole("button", { name: "Clear all" }).click(); await is(BOX.length);
    // Sub skills: any, all of them, and only the unlocked ones
    const names = p => Object.entries(p.subskills || {}).filter(([, s]) => s?.name), has = (p, n, open) => names(p).some(([lv, s]) => s.name === n && (!open || p.level >= +lv));
    const [one, two] = BOX.map(p => names(p).map(([, s]) => s.name)).find(l => l.length > 1);
    await start(); await tap(one); await tap(two);
    const subs = sheet.getByRole("region", { name: "Sub Skills" }), hits = f => sheet.getByRole("button", { name: BOX.filter(f).length ? `See ${BOX.filter(f).length} Pokémon` : "Nobody matches", exact: true }).waitFor();
    await hits(p => has(p, one) || has(p, two));
    await subs.getByRole("switch", { name: "Must have all of these" }).click(); await hits(p => has(p, one) && has(p, two));
    await subs.getByRole("switch", { name: "Only if already unlocked" }).click(); await hits(p => has(p, one, true) && has(p, two, true));
    await tap("Reset"); await hits(() => true);
  });
});

test("Add: a Pokémon typed in gets a verdict and goes into the Box", async t => {
  await open(t, { at: "#add" }, async page => {
    await page.getByRole("button", { name: "Type it in" }).click();
    await page.locator("#species").fill("Feraligatr");
    await page.locator(".autocomplete-item").filter({ hasText: "Feraligatr" }).first().click();
    await page.getByLabel(/^Level/).fill("60");
    for (const [i, name] of ["Berry Finding S", "Helping Speed M", "Helping Bonus"].entries()) await page.locator(".sub-row select").nth(i).selectOption(name);
    await page.getByLabel(/^Nature/).first().selectOption("Adamant");
    await page.locator(".keep-it").getByText("Keep it", { exact: true }).waitFor();
    await looksRight(page);
    await page.getByRole("button", { name: "Save to my Box" }).click();
    await page.waitForFunction(n => JSON.parse(localStorage.getItem("pks_roster_v2")).length === n, BOX.length + 1);
    assert.ok((await saved(page, "pks_roster_v2")).some(p => p.species === "Feraligatr" && p.level === 60));
  });
});

test("Dream Team: finds a team of five and who to raise", async t => {
  await open(t, { at: "#team" }, async page => {
    const raise = page.locator('section[aria-label="Who to raise"]');
    await raise.locator("li").first().waitFor();
    const team = await saved(page, "pks_team_v1");
    assert.ok(JSON.stringify(team).includes(BOX[0].id.slice(0, 7)), "no team was found");
    await looksRight(page);
  });
});

test("Dream Team: the same five kept and best are one team, conditions are folded, and Who to raise is in both modes", async t => {
  await open(t, { at: "#team", signedIn: true }, async page => {
    const best = page.locator(".dt-team").first(), raise = page.getByRole("region", { name: "Who to raise" });
    await best.getByText("Strongest team", { exact: true }).waitFor();
    assert.strictEqual(await page.getByRole("group", { name: "Cooking day" }).isVisible(), false);
    await raise.locator("li").first().waitFor();
    assert.ok((await page.locator(".team-pick[aria-pressed=true] .faces").boundingBox()).y < 480, "the team starts too low");
    for (let i = 0; i < 5; i++) { for (const row of await page.locator(".member").all()) { if (await row.locator(".kept").count()) continue; if (await row.locator(".member-top").getAttribute("aria-expanded") === "false") await row.locator(".member-top").click(); break; } await page.locator(".member").getByRole("button", { name: /^Keep / }).first().click(); await page.waitForFunction(n => document.querySelectorAll(".kept").length === n && !document.querySelector(".dt-team[aria-busy=true]"), i + 1); }
    await best.getByText("You already use the best team").waitFor();
    assert.strictEqual(await page.locator(".team-pick", { hasText: "Strongest team" }).count(), 0);
    await page.getByRole("button", { name: "Biggest dish", exact: true }).click();
    await best.getByText("Best for this dish").waitFor();
    await raise.locator("li").first().waitFor();
    await looksRight(page);
  });
});

test("Dream Team: My team is put in by hand, analyzed, changed and undone, and stays", async t => {
  for (const size of ["phone, light", "small phone, dark", "computer, light"]) await open(t, { size, at: "#team" }, async page => {
    const team = async () => (await saved(page, "pks_week_v1")).mine, strong = async () => numbers(await page.locator(".team-sum .total").innerText())[0];
    const settled = () => page.waitForFunction(() => document.querySelector(".team-notes") && !document.querySelector(".dt-team[aria-busy=true]"));
    await page.getByRole("button", { name: "My team", exact: true }).click();
    await page.getByRole("button", { name: "Choose my team" }).click();
    const picker = page.getByRole("dialog"), rows = picker.locator(".picker-list button");
    for (let i = 0; i < 5; i++) { await rows.nth(i + 8).click(); await picker.getByText(`${i + 1} of 5`).waitFor(); }
    assert.ok(await rows.first().isDisabled(), "a sixth one could go in");
    await looksRight(page);
    await picker.getByRole("button", { name: "Done" }).click();
    await picker.waitFor({ state: "detached" });
    await settled();
    const five = await team(), before = await strong();
    assert.strictEqual(five.length, 5);
    await page.getByText(/than your strongest team/).waitFor();
    await looksRight(page);
    const change = page.getByRole("region", { name: "Changes that help" }).getByRole("listitem").first(), more = numbers(await change.locator(".change-text").innerText())[0];
    const was = await page.locator(".team-sum .total").innerText();
    await change.getByRole("button").click();
    await page.waitForFunction(was => { const now = document.querySelector(".team-sum .total"); return now && now.innerText !== was; }, was);
    await settled();
    assert.ok(Math.abs(await strong() - before - more) <= 1100, `${before} + ${more} is ${await strong()}`);
    await page.getByRole("button", { name: "Undo" }).click();
    const kept = first => page.waitForFunction(([five, first]) => { const now = JSON.parse(localStorage.getItem("pks_week_v1")).mine; return now.length === 5 && (now[0] === five[0]) === first && five.slice(1).every(id => now.includes(id)); }, [five, first]);
    await kept(true);
    await page.locator(".team-slots .slot").first().click(); // change one: the most strength first, and it closes
    await picker.locator(".picker-gain").first().waitFor();
    await rows.first().click();
    await picker.waitFor({ state: "detached" });
    await kept(false);
    await settled();
    await page.locator(".member-top").first().click();
    await page.getByText(/^Without /).waitFor();
    await looksRight(page);
    await page.getByRole("button", { name: "Strongest team", exact: true }).click(); // beside the recommended ones
    await page.locator(".team-pick", { hasText: "My team" }).waitFor();
    await page.getByRole("button", { name: "Use as my team" }).click();
    await page.getByText("You already use the best team").waitFor();
    await page.reload(); await enter(page);
    await page.getByText("You already use the best team").waitFor();
  });
});

test("in Spanish: My team has no English sentences", t => open(t, { at: "#team", week: { ...WEEK, goal: "mine", mine: BOX.slice(4, 9).map(p => p.id) } }, async page => {
  await page.evaluate(() => { localStorage.setItem("pks_lang", "es"); });
  await page.reload(); await enter(page);
  await page.getByText("Cambios que ayudan").waitFor();
  await page.locator(".member-top").first().click();
  await page.locator(".team-slots .slot").first().click();
  await page.locator(".picker-gain").first().waitFor();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await page.getByRole("button", { name: "Sacar a" }).first().click();
  await page.getByText("A quién añadir").waitFor();
  const left = (await page.evaluate(() => [...window.Spanish.missing])).filter(m => /\b(the|your|you|with|from|and|this|is|are|for|of|it|not|by|team|strength|change)\b/i.test(m));
  assert.deepStrictEqual(left, []);
}));

test("Dishes: each dish with its five, what they find, and back to the same place", async t => {
  await open(t, { at: "#dishes" }, async page => {
    const rows = page.locator(".dish-row"), count = type => JSON.parse(fs.readFileSync(path.join(ROOT, "gameData.json"), "utf8")).recipes.filter(r => r.type === type && r.ingredients.length).length;
    const all = n => page.waitForFunction(n => document.querySelectorAll(".dish-row").length === n && !document.querySelector("main [role=status]"), n);
    await page.getByRole("button", { name: "Fits my pot" }).click(); // only those that fit, until this is off
    await all(count("salad")); // what Snorlax wants to eat this week
    assert.strictEqual(await rows.first().locator(".face").count(), 5);
    await page.getByRole("button", { name: "Curries & Stews" }).click();
    await all(count("curry"));
    await rows.first().getByRole("button").first().click();
    await rows.first().getByText("This team finds").waitFor();
    await looksRight(page);
    await rows.first().getByRole("button", { name: /^Open / }).first().click();
    await page.getByRole("dialog").waitFor();
    await page.goBack();
    await rows.first().getByText("This team finds").waitFor();
    assert.strictEqual(await page.getByRole("button", { name: "Curries & Stews" }).getAttribute("aria-pressed"), "true");
    const strong = (await page.locator(".dish-often b").allInnerTexts()).map(t => +t.replace(/,/g, ""));
    assert.deepStrictEqual(strong, [...strong].sort((a, b) => b - a));
    await page.getByLabel("Search dishes").fill("apple");
    await page.waitForFunction(n => document.querySelectorAll(".dish-row").length < n, strong.length);
    await page.getByRole("button", { name: "Change them" }).click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click(); // straight to Change week, and out without changes
    await page.getByRole("button", { name: "Change week" }).waitFor();
  });
});

test("Board: post a number, turn notifications on, and the day's estimate is kept once", async t => {
  await open(t, { signedIn: true }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.locator("#my-power").waitFor();
    await looksRight(page);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("pks_week_v1")).estimates);
    const { estimates } = await saved(page, "pks_week_v1");
    assert.deepStrictEqual(Object.keys(estimates), ["2026-12-30"]);
    assert.ok(estimates["2026-12-30"].island === "Cyan Beach" && estimates["2026-12-30"].strength > 0 && estimates["2026-12-30"].bonus === 20);
    await page.locator("#my-power").fill("9500000");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sent.some(s => s[0] === "power"));
    assert.deepStrictEqual(await page.evaluate(() => window.__sent.filter(s => !["week", "photo", "totals"].includes(s[0]))), [["power", "2026-12-28", "Ana", 9500000]]);
    await page.evaluate(() => { location.hash = "#settings"; });
    await page.getByRole("switch", { name: "Notifications" }).click();
    await page.waitForFunction(() => window.__sent.some(s => s[0] === "bell" && s[1] === true));
    await page.waitForFunction(() => document.querySelector('[role=switch][aria-checked=true] .ph-bell-ringing'));
  });
});

test("Board: on Monday it gives no pace, and it opens on the last season with weeks", async t => {
  await open(t, { signedIn: true, time: "2026-12-28T19:45:00-04:00" }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.getByText("With your strongest team from now on").waitFor();
    await page.getByText(/Your pace shows from Tuesday/).waitFor();
    assert.strictEqual(await page.getByText("At your pace").count(), 0);
    assert.strictEqual(await page.getByText(/^About .* a day$/).count(), 0);
    await page.getByRole("button", { name: "Standings", exact: true }).click();
    assert.strictEqual(await page.getByRole("button", { name: "2026", exact: true }).getAttribute("aria-pressed"), "true");
    await looksRight(page);
  });
});

test("Island plan: the islands go in the order of the numbers they show", async t => {
  await open(t, { at: "#plan" }, async page => {
    const rows = page.locator(".island-row:not(.island-off)");
    await page.waitForFunction(() => document.querySelectorAll(".island-row > button:enabled").length === 6);
    // Only one island has its bonus typed, so they go by the strength without it
    const shown = async () => (await rows.allInnerTexts()).map(x => [...x.matchAll(/\d{1,3}(?:,\d{3})+/g)].map(n => +n[0].replace(/,/g, "")));
    const some = await shown();
    assert.deepStrictEqual(some.map(n => n[0]), some.map(n => n[0]).sort((a, b) => b - a));
    assert.strictEqual(some.filter(n => n.length > 1).length, 1);
    await page.getByText(/In order of strength without the bonus/).waitFor();
  });
});

const numbers = text => (text.match(/\d{1,3}(?:,\d{3})+/g) || []).map(n => +n.replace(/,/g, ""));
// The parts of a strength add up to the number shown
async function addsUp(card, total) {
  const parts = (await card.locator(".from-list b").allInnerTexts()).flatMap(numbers);
  assert.strictEqual(parts.length, 3);
  assert.strictEqual(parts.reduce((a, b) => a + b, 0), total);
}

test("One strength per island: Home, Events and Island plan say the same, and what it's made of", async t => {
  const areaBonus = Object.fromEntries(["Cyan Beach", "Taupe Hollow", "Snowdrop Tundra", "Lapis Lakeside", "Old Gold Power Plant", "Amber Canyon"].map((i, n) => [i, 10 + n * 9]));
  for (const size of ["phone, light", "small phone, dark"]) await open(t, { size, at: "#plan", week: { ...WEEK, areaBonus } }, async page => {
    await page.waitForFunction(() => document.querySelectorAll(".island-row > button:enabled").length === 6);
    const plan = [];
    for (const row of await page.locator(".island-row:not(.island-off)").all()) plan.push([await row.locator("b").first().innerText(), numbers(await row.innerText())[1]]);
    assert.deepStrictEqual(plan.map(p => p[1]), plan.map(p => p[1]).sort((a, b) => b - a)); // all typed: by the one with the bonus
    const [island, total] = plan[0], row = page.locator(".island-row").first();
    await row.locator("button").first().click();
    await addsUp(row, total);
    await row.getByText(`Of it, from your area bonus of ${areaBonus[island]}%`).waitFor();
    await looksRight(page);

    await page.evaluate(() => { location.hash = "home"; });
    // The week is on and they've chosen their island: it's folded until Sunday
    const home = page.locator(".home-go .go-fold > ul > li", { hasText: island }).first();
    await page.locator(".home-go .go-fold > summary").click();
    await home.getByText("the Board").waitFor(); // every bonus is typed, so there's a best one
    assert.strictEqual(numbers(await home.locator("summary").innerText())[0], total);
    await home.locator("summary").click();
    await addsUp(home, total);
    await looksRight(page);

    await page.evaluate(() => { location.hash = "events"; });
    const event = page.locator(".go-to", { hasText: island }).first();
    await event.waitFor();
    assert.strictEqual(numbers(await event.locator("summary").innerText())[0], total);
  });
});

test("With an area bonus missing, no island is called the best for the Board", async t => {
  await open(t, { time: "2027-01-03T12:00:00-04:00" }, async page => {
    await page.getByText("Best for the Board: not known yet.").waitFor(); // a Sunday, so where to go next is open
    assert.strictEqual(await page.locator(".home-go .tag", { hasText: "the Board" }).count(), 0);
    await page.getByRole("button", { name: "Type my area bonuses" }).click();
    await page.locator(".island-row").first().waitFor();
  });
});

test("What Snorlax wants to eat is each player's own: it stays, everyone sees it, and nobody else's changes it", async t => {
  const curries = { ...WEEK, meal: "curry" }, meal = page => saved(page, "pks_week_v1").then(w => w.meal);
  await open(t, { signedIn: true, week: curries }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.locator("#my-power").waitFor();
    const open = name => page.locator(".race").first().locator(".race-tap", { has: page.locator(".race-name", { hasText: new RegExp("^" + name) }) }).click(); // one at a time
    const row = name => page.locator(".race").first().locator("li").filter({ has: page.locator(".race-name", { hasText: new RegExp("^" + name) }) });
    await open("Ben");
    await row("Ben").getByText("Salads").waitFor();
    await open("Ana");
    await row("Ana").getByText("Dish not chosen yet").waitFor();
    await looksRight(page);
    assert.strictEqual(await meal(page), "curry"); // not Ben's, nor the one an older version wrote for the group
    await page.getByLabel("What your Snorlax wants to eat").selectOption("Desserts & Drinks");
    await row("Ana").getByText("Desserts & Drinks").waitFor();
    assert.strictEqual(await meal(page), "dessert");
    await page.evaluate(() => { location.hash = "team"; });
    await page.getByRole("button", { name: "Change week" }).click();
    await page.getByRole("button", { name: "Curries & Stews" }).click();
    await page.getByRole("button", { name: "Show my Dream Team" }).click();
    await page.evaluate(() => { location.hash = "board"; });
    await open("Ana");
    await row("Ana").getByText("Curries & Stews").waitFor();
    await open("Ben");
    await row("Ben").getByText("Salads").waitFor();
    await page.waitForTimeout(500);
    assert.strictEqual(await meal(page), "curry");
    assert.deepStrictEqual(await page.evaluate(() => window.__sent.filter(s => s[0] === "place").map(s => s[1])), [{ name: "Ana", dishType: "Desserts & Drinks" }, { name: "Ana", dishType: "Curries & Stews" }]);
  });
});

test("Dream Team and the Board: the same number, with the area bonus, and Greengrass has its own box to type it", async t => {
  await open(t, { signedIn: true, at: "#team" }, async page => {
    const card = page.locator(".team-sum");
    await card.getByText("Of it, from your area bonus of 20%").waitFor();
    const total = numbers(await card.locator(".total").innerText())[0];
    await addsUp(card, total);
    await page.evaluate(() => { location.hash = "board"; });
    const goal = page.getByRole("region", { name: "By Sunday" }).locator(".strength-tap");
    await goal.locator("summary").click();
    assert.strictEqual(numbers(await goal.locator("summary").innerText())[0], total);
    await addsUp(goal, total);
  });
  await open(t, { at: "#team", week: { ...WEEK, island: "Greengrass Isle", berries: ["Oran", "Grepa", "Leppa"] } }, async page => {
    const card = page.locator(".team-sum"), box = card.getByLabel("Your area bonus on Greengrass Isle, in %");
    await box.waitFor();
    const before = numbers(await card.locator(".total").innerText())[0];
    await box.fill("50");
    await box.press("Enter");
    await card.getByText("Of it, from your area bonus of 50%").waitFor();
    const after = numbers(await card.locator(".total").innerText())[0];
    assert.ok(Math.abs(after / before - 1.5) < 0.01, `${before} and then ${after}`);
    await addsUp(card, after);
  });
});

test("A Pokémon's page: how good it is, where it helps, and Remove at the end, asked about first", async t => {
  await open(t, { at: "#roster" }, async page => {
    const box = () => page.evaluate(() => localStorage.getItem("pks_roster_v2")), before = await box();
    await page.locator(".tile").first().click();
    const sheet = page.getByRole("dialog");
    await sheet.getByText("The strongest in your Box, by Power now").waitFor();
    await sheet.getByRole("heading", { name: "Where it helps you" }).waitFor();
    await sheet.getByRole("button", { name: "Remove from my Box" }).click();
    await sheet.getByRole("button", { name: "Cancel" }).click();
    assert.strictEqual(await box(), before);
    await sheet.getByRole("link", { name: /Island plan/ }).click();
    await page.waitForFunction(() => location.hash === "#plan");
    await page.goBack();
    await sheet.waitFor(); // back to the same Pokémon
  });
});

const photosOf = page => page.evaluate(() => JSON.parse(localStorage.getItem("pks_photos_v1") || "{}"));
test("Week photos: without an account they stay here, a new week starts another, and Settings saves them", async t => {
  await open(t, {}, async page => {
    await page.waitForFunction(() => { const p = JSON.parse(localStorage.getItem("pks_photos_v1") || "{}")["2026-12-28"]; return p && p.team; }, null, { timeout: 20000 });
    const first = (await photosOf(page))["2026-12-28"];
    assert.strictEqual(first.box.length, BOX.length);
    assert.strictEqual(first.team.ids.length, 5);
    await page.clock.setSystemTime(new Date("2027-01-04T09:00:00-04:00"));
    await page.reload();
    await enter(page);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("pks_photos_v1"))["2027-01-04"], null, { timeout: 20000 });
    assert.deepStrictEqual((await photosOf(page))["2026-12-28"], first);
    await page.evaluate(() => { location.hash = "#settings"; });
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save: Your weeks" }).click()]);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(await file.path(), "utf8")).map(w => w.week), ["2026-12-28", "2027-01-04"]);
  });
});
test("Week photos: with an account this week's goes up, and a finished one still here goes up and is let go", async t => {
  await open(t, { signedIn: true }, async page => {
    await page.evaluate(() => localStorage.setItem("pks_photos_v1", JSON.stringify({ "2026-12-21": { day: "2026-12-27", totals: {}, setup: {}, box: [], team: null } })));
    await page.waitForFunction(() => window.__sent.some(s => s[0] === "photo" && s[1] === "2026-12-28" && s[2].team), null, { timeout: 20000 });
    assert.ok(await page.evaluate(() => window.__sent.some(s => s[0] === "old photo" && s[1] === "2026-12-21")));
    await page.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem("pks_photos_v1"))).join() === "2026-12-28");
  });
});
test("Settings has what the Box's menu had; deleting the cloud copy is asked about", async t => {
  await open(t, { at: "#settings" }, async page => {
    for (const name of ["Save a copy", "Bring in a saved copy", "Dark theme", "Sounds"]) await page.getByText(name, { exact: true }).waitFor();
    await page.getByRole("link", { name: /^Privacy What/ }).waitFor();
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme), was = await theme();
    await page.getByRole("switch", { name: "Dark theme" }).click();
    await page.waitForFunction(was => document.documentElement.dataset.theme !== was, was); // it changes just after the tap, not in the same instant
  });
});

test("Add: what's left to fill in shows beside Save, which stays in view", async t => {
  await open(t, { at: "#add" }, async page => {
    await page.getByRole("button", { name: "Type it in" }).click();
    const bar = page.locator(".save-bar"), box = await bar.boundingBox(), high = page.viewportSize().height;
    assert.ok(box.y + box.height <= high, "Save is out of view");
    await bar.getByText(/^5 left: species/).waitFor();
    assert.strictEqual(await page.locator(".need").count(), 5);
  });
});

test("A mint is asked about first: Cancel changes nothing, yes takes the Nature's effects away", async t => {
  await open(t, { at: "#roster" }, async page => {
    const text = await page.evaluate(() => localStorage.getItem("pks_roster_v2")), one = JSON.parse(text).find(p => p.species === "Blastoise");
    const now = () => page.evaluate(() => localStorage.getItem("pks_roster_v2"));
    await page.getByLabel("Search your Box").fill(one.name);
    await page.locator(".tile").first().click();
    const ask = page.getByRole("button", { name: "I used a mint on it" });
    await ask.click();
    await page.getByText(`Did you use a mint on ${one.name}?`).waitFor();
    assert.strictEqual(await now(), text);
    await page.getByRole("button", { name: "Cancel", exact: true }).last().click();
    assert.strictEqual(await now(), text);
    await ask.click();
    await page.getByRole("button", { name: "Yes, I used it" }).click();
    await page.waitForFunction(id => JSON.parse(localStorage.getItem("pks_roster_v2")).find(p => p.id === id).minted, one.id);
  });
});

test("Opened by itself, the app starts on the Board, and who has none on Home; a link still goes to its screen", async t => {
  const at = (page, hash) => page.waitForFunction(h => location.hash === h, hash);
  await open(t, { at: "", signedIn: true }, async page => {
    await page.getByLabel("Your Drowsy Power today").waitFor();
    await at(page, "#board");
    // Where things are is said once
    await page.getByRole("button", { name: "Got it" }).click();
    await page.getByRole("button", { name: "See what to do this week" }).click();
    await at(page, "#home");
    await page.getByRole("heading", { name: "My week" }).waitFor();
    await page.getByRole("button", { name: "DrowsyCraft, go to the Board" }).click();
    await at(page, "#board");
    assert.strictEqual(await page.getByRole("button", { name: "Got it" }).count(), 0);
    await page.reload(); await enter(page);
    assert.strictEqual(await page.getByRole("button", { name: "Got it" }).count(), 0);
  });
  await open(t, { at: "" }, page => at(page, "#home"));
  await open(t, { at: "#home", signedIn: true }, async page => { await page.getByRole("button", { name: "Open the Board" }).waitFor(); await at(page, "#home"); });
});

test("A phone's bar has the Board; Menu has the rest, and Back closes it", async t => {
  for (const size of ["phone, light", "small phone, dark"]) await open(t, { size, signedIn: true }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).waitFor();
    const sheet = page.getByRole("dialog", { name: "Menu" }), more = page.getByRole("button", { name: "Menu", exact: true });
    const title = its => page.waitForFunction(t => document.title.startsWith(t), its);
    await more.click();
    await sheet.getByRole("link", { name: "Missing" }).waitFor();
    assert.strictEqual(await sheet.getByRole("link", { name: "Board" }).count(), 0);
    // Every screen there has its own drawing and says what it's for
    assert.strictEqual(await sheet.locator("a small:not(:empty)").count(), await sheet.getByRole("link").count());
    const art = await sheet.locator("a .screen-art, a .bar-art").evaluateAll(all => all.map(e => e.style.backgroundPosition));
    assert.strictEqual(art.length, await sheet.getByRole("link").count());
    assert.strictEqual(new Set(art).size, art.length);
    await page.goBack();
    await sheet.waitFor({ state: "detached" });
    await more.click();
    await sheet.getByRole("link", { name: "Seeds & Mints" }).click();
    await title("Seeds & Mints");
    await looksRight(page);
    await page.goBack();
    await title("My week"); // one step, not two
    await page.locator(".app-nav .tabs").getByRole("link", { name: "Board" }).click();
    await title("Board");
    await page.getByLabel("Your Drowsy Power today").waitFor();
  });
});

test("Both bars have their drawings, which change at night, and sounds off looks different", async t => {
  await open(t, { signedIn: true }, async page => {
    const art = page.locator(".app-nav .tabs .bar-art");
    assert.strictEqual(await art.count(), 5);
    assert.strictEqual(await page.locator("header .bar-art").count(), 2);
    const row = () => art.first().evaluate(e => getComputedStyle(e).backgroundPositionY), day = await row();
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    assert.notStrictEqual(await row(), day);
    const sounds = page.getByRole("switch", { name: "Sounds" }).first(), off = () => sounds.locator(".bar-art[data-off]").count(), before = await off();
    await sounds.click();
    await page.waitForFunction(n => document.querySelectorAll("header .bar-art[data-off]").length !== n, before);
  });
});

test("The screens in Menu open with their own drawing", async t => {
  const seen = new Set();
  for (const at of ["events", "plan", "dishes", "missing", "compare", "seeds", "go", "nap", "settings"]) await open(t, { at: "#" + at }, async page => {
    const art = page.locator(".page-head[data-art] .screen-art");
    seen.add(await art.evaluate(e => e.style.backgroundPosition));
    const [words, pic] = await Promise.all([page.locator(".page-head[data-art] h1").evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; }), art.evaluate(e => e.getBoundingClientRect().left)]);
    assert.ok(words <= pic + 16, `${at}: the title runs into the drawing`);
  });
  assert.strictEqual(seen.size, 9);
});

test("To do: a raise says its Dream Shards, and how far they get with what they have", async t => {
  await open(t, { week: { ...WEEK, have: { shards: 3000, candy: {} } } }, async page => {
    const todo = page.locator(".home-todo li", { hasText: / candies/ });
    await todo.getByText(/ Dream Shards$/).waitFor();
    await todo.getByText(/^You have 3,000 Dream Shards: (enough for Lv\.|not enough for a level yet)/).waitFor();
    await looksRight(page);
  });
});

test("Shiny Log: each player's list is folded until their name is tapped", async t => {
  for (const size of ["phone, light", "small phone, dark"]) await open(t, { size, signedIn: true }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.locator("#my-power").waitFor();
    await page.getByRole("button", { name: "Shiny Log" }).click();
    const list = page.locator(".player-shinies", { hasText: "Ben" }), one = list.getByRole("button", { name: "Gastly" });
    await list.getByText("4 shinies").waitFor();
    assert.strictEqual(await one.isVisible(), false);
    await list.locator("summary").click();
    await one.click();
    await list.getByText("Gastly, found on").waitFor();
    await looksRight(page);
    await list.locator("summary").click();
    assert.strictEqual(await one.isVisible(), false);
  });
});

test("Shiny Log: repeats are found against the Box, and several are dated or removed at once", async t => {
  const box = BOX.map((p, i) => ({ ...p, isShiny: i < 3 })), entry = (id, species, date = "") => ({ id, player: "Ana", species, date, note: "" });
  const log = [...box.slice(0, 2).map(p => entry("shiny_box_" + p.id, p.species)), entry("shiny_box_old", box[0].species), entry("shiny_box_gone", "Smeargle", "2026-12-05")];
  for (const size of ["phone, light", "small phone, dark", "computer, light"]) await open(t, { size, signedIn: true, box }, async page => {
    await page.evaluate(log => localStorage.setItem("test_shinies", JSON.stringify(log)), log);
    await page.reload();
    await enter(page);
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.locator("#my-power").waitFor();
    await page.getByRole("button", { name: "Shiny Log" }).click();
    const card = page.locator(".log-and-box"), mine = page.locator(".player-shinies", { hasText: "Ana" });
    await card.getByText("4 in your log, 3 shiny in your Box.").waitFor();
    assert.deepStrictEqual(await card.locator(".leaves").evaluateAll(all => all.map(e => e.getAttribute("aria-pressed"))), ["false", "true"]);
    await looksRight(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/a-${size.replace(/\W+/g, "-")}.png`, fullPage: true });
    await card.getByRole("button", { name: "Add 1 · Take out 1" }).click();
    await card.waitFor({ state: "detached" });
    await mine.getByText("4 shinies").waitFor();
    await mine.locator("summary").click();
    await mine.getByRole("button", { name: "Select several" }).click();
    await mine.getByRole("button", { name: /Smeargle/ }).click();
    await mine.locator(".shiny-tile").nth(1).click();
    await mine.getByText("2 selected").waitFor();
    await looksRight(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/b-${size.replace(/\W+/g, "-")}.png`, fullPage: true });
    await mine.getByRole("button", { name: "Remove" }).click();
    await mine.getByRole("button", { name: "Tap again to remove" }).click();
    await mine.getByText("2 shinies").waitFor();
    await page.getByRole("button", { name: "Undo" }).click();
    await mine.getByText("4 shinies").waitFor();
  });
});

test("Medals: who leads each count, a player's own from History too, and only totals sent to the group", async t => {
  for (const size of ["phone, light", "small phone, dark", "computer, light"]) await open(t, { size, signedIn: true }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.locator("#my-power").waitFor();
    await page.getByRole("button", { name: "Medals", exact: true }).click();
    const cell = (table, text, n) => page.locator(`table[aria-label="${table}"]`).locator("tr", { hasText: text }).locator("td").nth(n);
    await page.getByText(/^Cai will show up here/).waitFor();
    assert.match(await cell("Shiny medals", "Master Shiny Hunter", 1).innerText(), /\b4\s+has the medal/);
    assert.match(await cell("Box medals", "Most Pokémon", 1).innerText(), /\b210\s+has the medal/);
    assert.match(await cell("Box medals", "Most Pokémon", 0).innerText(), new RegExp("(^|\\s)" + BOX.length + "$"));
    assert.match(await cell("Box medals", "Most Pokémon", 2).innerText(), /–$/);
    await page.getByRole("button", { name: "All Pokémon" }).click();
    assert.match(await cell("Medals by type", "Fire", 1).innerText(), /\b40\s+has the medal/);
    await looksRight(page);
    assert.deepStrictEqual(await page.locator(".medal-scroll").evaluateAll(all => all.filter(e => e.scrollWidth > e.clientWidth).length), 0);
    assert.deepStrictEqual(await page.locator(".board-tabs .chip").evaluateAll(all => all.filter(e => e.scrollWidth > e.clientWidth).length), 0);
    await page.getByRole("button", { name: "Standings", exact: true }).click();
    assert.strictEqual(await page.locator(".medal-players").count(), 0); // only in Medals
    await page.getByRole("button", { name: "Medals", exact: true }).click();
    await page.locator(".medal-players").getByRole("button", { name: /Ben/ }).click();
    const profile = page.getByRole("dialog", { name: "Ben's medals" });
    await profile.getByText("Master Shiny Hunter").waitFor();
    await profile.getByText("6 to go for Bronze").first().waitFor();
    await looksRight(page);
    await page.goBack();
    await profile.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Shiny Log" }).click();
    await page.getByText("Shinies by type").click();
    await page.getByRole("table", { name: "Shinies by type" }).getByText("Ghost").waitFor();
    await looksRight(page);
    await page.clock.runFor(5000);
    const sent = (await page.evaluate(() => window.__sent)).filter(s => s[0] === "totals");
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(JSON.parse(sent[0][2]).all, BOX.length);
    assert.ok(!BOX.some(p => sent[0][2].includes(p.id) || sent[0][2].includes(p.species)));
  });
});
test("in Spanish: Medals and a player's profile have no English sentences", t => open(t, { signedIn: true }, async page => {
  await page.evaluate(() => localStorage.setItem("pks_lang", "es"));
  await page.reload(); await enter(page);
  await page.evaluate(() => { location.hash = "board"; });
  await page.getByRole("button", { name: "Medallas", exact: true }).click();
  await page.locator(".medal-players button").nth(1).click();
  await page.getByRole("heading", { name: "Logros" }).waitFor();
  await page.waitForTimeout(500);
  const left = (await page.evaluate(() => [...window.Spanish.missing])).filter(m => /medal|master|most|shin|total|milestone|to go|tied|\b(the|with|weeks|or)\b/i.test(m));
  assert.deepStrictEqual(left, []);
}));

test("Match Point: hidden until its link is opened; in words, with not spending among the moves, and no percentage", async t => {
  for (const size of ["phone, light", "small phone, dark"]) await open(t, { size, signedIn: true }, async page => {
    const card = page.getByRole("region", { name: "Match Point" }), board = () => page.getByRole("button", { name: "Open the Board" }).click();
    await board();
    await page.locator("#my-power").waitFor();
    assert.strictEqual(await card.count(), 0);
    await page.goto(address + "?again#matchpoint");
    await enter(page);
    if (!await page.locator("#my-power").count()) await board();
    await card.getByText(/^(Favorite|Even|Uphill)$/).first().waitFor();
    await card.getByText("Don't spend anything").waitFor();
    assert.doesNotMatch(await card.innerText(), /%/);
    const moves = await card.locator(".match-moves > li").count();
    assert.ok(moves >= 1 && moves <= 3, `${moves} moves`);
    assert.strictEqual((await saved(page, "pks_match_v1")).length, 1);
    await looksRight(page);
    await card.getByText("How it has done").click();
    await card.getByRole("button", { name: "Hide Match Point here" }).click();
    await card.waitFor({ state: "detached" });
  });
});

test("History: a square for each week opens how it ended, Back closes it, and removing one takes two taps", async t => {
  await open(t, { signedIn: true }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.getByRole("button", { name: "Standings", exact: true }).click();
    const cards = page.locator(".week-card"), squares = page.locator(".map-year button");
    await squares.first().waitFor();
    assert.strictEqual(await cards.first().isVisible(), false); // folded
    await page.getByText("Every week, one by one").click();
    await cards.first().waitFor();
    assert.strictEqual(await squares.count(), await cards.count());
    const summary = page.getByRole("dialog");
    await squares.last().click(); // the week that just closed, with each one's island and dish
    await summary.getByText("Ben won the week!").waitFor();
    assert.deepStrictEqual(await summary.locator(".race-value").evaluateAll(all => all.map(e => e.firstChild.textContent)), ["20,300,000", "18,400,000", "12,200,000"]);
    assert.strictEqual(await summary.getByText("Cyan Beach +20%").count(), 3);
    assert.deepStrictEqual([await summary.getByText("Salads").count(), await summary.getByText("Dish not noted").count()], [1, 2]);
    await page.goBack();
    await summary.waitFor({ state: "detached" });
    await squares.first().click(); // from before it was kept: what's known of the whole week
    await summary.locator(".champion").getByText("Cyan Beach").waitFor();
    await summary.getByRole("button", { name: "Remove this week" }).click();
    await summary.getByRole("button", { name: "Tap again to remove" }).click();
    await summary.waitFor({ state: "detached" });
    assert.strictEqual(await squares.count(), 2);
    await page.getByRole("button", { name: "Undo" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".map-year button").length === 3);
    assert.strictEqual(await summary.count(), 0);
    await cards.first().getByRole("button", { name: /^Remove the week of/ }).waitFor();
    await looksRight(page);
  });
});

test("Board: the three fit on a phone without scrolling, with the season's points; a part is remembered and Back returns to This week", async t => {
  await open(t, { signedIn: true }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.getByRole("button", { name: "Got it" }).click();
    const part = name => page.waitForFunction(n => document.querySelector(".board-tabs [aria-pressed=true]")?.textContent.trim() === n, name);
    await page.locator(".race").first().locator("[data-first]").waitFor();
    const last = await page.locator(".race").first().locator("li").last().boundingBox(), bar = await page.locator(".app-nav .tabs").boundingBox();
    assert.ok(last.y + last.height <= bar.y, `the last player ends at ${last.y + last.height}, under the bar at ${bar.y}`);
    await page.getByRole("button", { name: "2026 season: Ben 3, Ana 0, Cai 0" }).click();
    await part("Standings");
    await page.getByRole("img", { name: "Ana: 0 points. Ben: 3 points. Cai: 0 points" }).waitFor();
    await looksRight(page);
    await page.getByRole("button", { name: "Shiny Log" }).click();
    await page.goBack();
    await part("This week");
    await page.getByRole("button", { name: "Standings", exact: true }).click();
    await page.locator(".app-nav .tabs").getByRole("link", { name: "Box" }).click();
    await page.waitForFunction(() => location.hash === "#roster");
    await page.locator(".app-nav .tabs").getByRole("link", { name: "Board" }).click();
    await part("Standings");
    await page.goBack(); // to the Box, then the Board's Standings, then This week
    await page.waitForFunction(() => location.hash === "#roster");
    await page.goBack();
    await part("Standings");
    await page.getByRole("button", { name: "This week", exact: true }).click();
    await part("This week");
    assert.strictEqual(await page.evaluate(() => location.hash), "#board");
  });
});

test("Shinies of the week: on the Board beside each player, and in the week opened from History", async t => {
  const entry = (id, player, species, date) => ({ id, player, species, date, note: "" });
  const log = [entry("w1", "Ana", "Shuckle", "2026-12-29"), ...["Eevee", "Pichu", "Ralts", "Gastly", "Togepi", "Slowpoke"].map((s, i) => entry("m" + i, "Cai", s, "2026-12-30")), entry("o1", "Ben", "Togepi", "2026-12-23"), entry("o2", "Dan", "Ditto", "2026-12-24")];
  for (const size of ["phone, light", "small phone, dark", "computer, light", "computer, dark"]) await open(t, { size, signedIn: true }, async page => {
    await page.evaluate(log => localStorage.setItem("test_shinies", JSON.stringify(log)), log);
    await page.reload();
    await enter(page);
    await page.getByRole("button", { name: "Open the Board" }).click();
    const week = page.locator(".card", { has: page.locator("#my-power") }), row = name => week.locator(".race > li").nth(["Ben", "Ana", "Cai"].indexOf(name)); // highest number first
    await row("Ana").getByRole("img", { name: "Shinies: Shuckle", exact: true }).waitFor();
    assert.strictEqual(await row("Cai").locator(".week-shinies > span").count(), 6);
    assert.strictEqual(await row("Ben").locator(".week-shinies").count(), 0);
    await looksRight(page);
    if (process.env.SHOTS) await week.screenshot({ path: `${process.env.SHOTS}/board-${size.replace(/\W+/g, "-")}.png` });
    await page.getByRole("button", { name: "Standings", exact: true }).click();
    await page.locator(".map-year button").last().click();
    const summary = page.getByRole("dialog");
    await summary.locator(".race > li").first().getByRole("img", { name: "Shinies: Togepi" }).waitFor();
    await summary.locator(".other-shinies").getByText("Dan").waitFor(); // found one and posted no number
    assert.strictEqual(await summary.locator(".week-shinies").count(), 2);
    await looksRight(page);
    if (process.env.SHOTS) await summary.screenshot({ path: `${process.env.SHOTS}/week-${size.replace(/\W+/g, "-")}.png` });
  });
});

test("Shinies with the day they were logged: their player says which are right, and a new one asks", async t => {
  const auto = (i, player, species) => ({ id: "shiny_box_" + player + i, player, species, date: "2026-12-29", note: "" });
  const kinds = ["Squirtle", "Ampharos", "Quaxly", "Combusken", "Togepi", "Igglybuff", "Blaziken", "Magnezone", "Shuckle"];
  const log = [...kinds.map((s, i) => auto(i, "Ana", s)), ...Array.from({ length: 16 }, (_, i) => auto(i, "Ben", kinds[i % 9]))];
  const box = BOX.map(p => ({ ...p, isShiny: false }));
  for (const size of ["phone, light", "small phone, dark", "computer, light"]) await open(t, { size, signedIn: true, box }, async page => {
    await page.evaluate(log => localStorage.setItem("test_shinies", JSON.stringify(log)), log);
    await page.reload();
    await enter(page);
    await page.getByRole("button", { name: "Open the Board" }).click();
    const card = page.locator(".shiny-dates"), shown = page.locator(".week-shinies > span");
    await card.getByText("Which ones did you find that day?").waitFor();
    await page.locator("#my-power").waitFor();
    assert.deepStrictEqual([await card.locator(".shiny-tile").count(), await shown.count()], [9, 0]); // only their own, and nobody's until they answer
    await card.getByRole("button", { name: /Shuckle/ }).click();
    await looksRight(page);
    await card.getByRole("button", { name: "1 right · 8 without a date" }).click();
    await card.waitFor({ state: "detached" });
    await page.getByRole("img", { name: "Shinies: Shuckle", exact: true }).waitFor();
    assert.strictEqual(await shown.count(), 1);
    await page.getByRole("button", { name: "Undo" }).click();
    await card.waitFor();
    await card.getByRole("button", { name: /Shuckle/ }).click();
    await card.getByRole("button", { name: "1 right · 8 without a date" }).click();
    await card.waitFor({ state: "detached" });
    // Marked shiny in the Box, it asks
    for (const [who, answer] of [[box[0], "No, another day"], [box[1], "Yes, today"]]) {
      await page.evaluate(() => { location.hash = "board"; });
      await page.locator("#my-power").waitFor();
      await page.evaluate(() => { location.hash = "roster"; });
      await page.getByRole("searchbox").first().fill(who.name);
      await page.locator("main").getByText(who.name, { exact: true }).first().click();
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      const shiny = page.getByRole("checkbox", { name: "It's shiny" }), more = page.locator("summary", { hasText: "More details" });
      await more.waitFor();
      if (!await shiny.isVisible()) await more.click();
      await shiny.check();
      await page.getByRole("button", { name: "Save changes" }).click();
      const ask = page.getByRole("dialog", { name: `Did you find ${who.species} today?` });
      await ask.waitFor();
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ask-${size.replace(/\W+/g, "-")}.png` });
      await ask.getByRole("button", { name: answer }).click();
      await ask.waitFor({ state: "detached" });
    }
    await page.evaluate(() => { location.hash = "board"; });
    await page.getByRole("img", { name: `Shinies: Shuckle, ${box[1].species}`, exact: true }).waitFor();
    assert.deepStrictEqual([await card.count(), await shown.count()], [0, 2]);
  });
});

test("Seeds: the warning, the best for the team apart, and ten more at a time", async t => {
  const box = Array.from({ length: 3 }, (_, k) => BOX.map(p => ({ ...p, id: p.id + "-" + k }))).flat();
  await open(t, { at: "#seeds", box }, async page => {
    const rows = page.locator(".seed-list > li");
    await page.getByText("It can't be undone.").waitFor();
    await page.getByRole("heading", { name: "For your team" }).waitFor();
    assert.strictEqual(await rows.count(), 10);
    await page.getByRole("button", { name: /^Show \d+ more$/ }).click();
    assert.ok(await rows.count() > 10 && await rows.count() <= 20);
    assert.match(await rows.first().innerText(), /\+\d+% Power/);
    await looksRight(page);
  });
});

test("Who can go: one button to compare, and Keep can be undone", async t => {
  const weak = BOX.slice(0, 14).map(p => ({ ...p, id: p.id + "z", name: p.species, level: Math.max(5, p.level - 15), isShiny: false, mainSkillLevel: 1, subSkills: {} }));
  await open(t, { at: "#go", box: [...BOX, ...weak] }, async page => {
    const cards = page.locator(".go");
    await cards.first().waitFor({ timeout: 90000 });
    const n = await cards.count();
    await cards.first().locator("summary").click();
    await cards.first().getByRole("button", { name: /^Keep / }).click();
    await page.waitForFunction(n => document.querySelectorAll(".go").length === n - 1, n);
    assert.strictEqual((await saved(page, "pks_week_v1")).keep.length, 1);
    await page.getByRole("button", { name: "Undo" }).click();
    await page.waitForFunction(n => document.querySelectorAll(".go").length === n, n);
    await looksRight(page);
    await cards.first().getByRole("button", { name: /^Compare / }).click();
    await page.getByRole("button", { name: "Now", exact: true, pressed: true }).waitFor(); // the same measure that put them here
    await looksRight(page);
  });
});

test("Compare: a species opens its copies, to choose one by one", async t => {
  const twin = { ...BOX[0], id: "twin", level: 12 };
  await open(t, { at: "#compare", box: [...BOX, twin] }, async page => {
    await page.locator(".dex-pick").first().click();
    const copies = page.locator(".dex-copies");
    assert.strictEqual(await page.locator(".compare-picked .chip").count(), 0);
    await copies.getByRole("button", { name: "Choose all 2" }).click();
    await page.getByRole("table").waitFor();
    await looksRight(page);
  });
});

test("Board: each player's Pokémon has the face for their place, and who has none keeps the medal", async t => {
  for (const size of Object.keys(SIZES)) await open(t, { size, signedIn: true }, async page => {
    const faces = async list => { await list.locator(".player-face").first().waitFor(); return list.locator("li").evaluateAll(all => all.map(li => li.querySelector(".player-face")?.dataset.mood || "medal")); };
    await page.evaluate(() => { Object.assign(window.DishArt.PLAYERS, { Ana: "Drowzee", Ben: "Indeedee", Cai: "Whismur" }); location.hash = "board"; });
    await page.locator(".race").first().locator("[data-first]").waitFor(); // the numbers come after the names
    assert.deepStrictEqual(await faces(page.locator(".race").first()), ["first", "mid", "last"]);
    assert.deepStrictEqual(await page.locator(".race").first().locator(".medal").allInnerTexts(), ["1", "2", "3"]);
    assert.deepStrictEqual(await faces(page.locator(".race").nth(1)), ["party", "mid", "last"]); // last week, with its winner celebrating
    const points = page.locator(".week-chart .chart-face"); // and so has the end of each line in the week's chart, without touching
    await points.first().waitFor();
    assert.deepStrictEqual([await points.count(), await page.locator(".week-chart circle").count(), await points.locator("[data-mood=first]").count()], [3, 3, 1]);
    const tops = (await points.evaluateAll(all => all.map(e => e.getBoundingClientRect()).map(r => [r.top, r.bottom]))).sort((a, b) => a[0] - b[0]);
    assert.ok(tops.every(([t], i) => !i || t >= tops[i - 1][1]), JSON.stringify(tops));
    await looksRight(page);
    await page.evaluate(() => { delete window.DishArt.PLAYERS.Ana; location.hash = "home"; });
    assert.deepStrictEqual(await faces(page.locator(".home-board .race")), ["first", "medal", "last"]);
    await looksRight(page);
  });
});

test("Home: going up a place on the Board is said once", async t => {
  await open(t, { signedIn: true }, async page => {
    const up = page.getByText("You moved up to 2nd"), first = page.locator(".home-board .race");
    await first.waitFor();
    assert.strictEqual(await up.count(), 0); // the first time there's nothing to compare with
    await page.evaluate(() => { const p = JSON.parse(localStorage.getItem("pks_place")); localStorage.setItem("pks_place", JSON.stringify({ ...p, place: 3 })); });
    await page.reload(); await enter(page); await up.waitFor();
    await page.reload(); await enter(page); await first.waitFor();
    assert.strictEqual(await up.count(), 0);
  });
});

test("Events: four weeks with today marked, and each bar goes to its event", async t => {
  for (const size of ["phone, light", "small phone, dark"]) await open(t, { size, at: "#events" }, async page => {
    const calendar = page.getByRole("region", { name: "The next four weeks" });
    assert.strictEqual(await calendar.locator(".cal-day").count(), 28);
    assert.match(await calendar.locator("[data-today]").innerText(), /30/);
    await calendar.getByRole("button", { name: "Good Sleep Day" }).click();
    await page.waitForFunction(() => document.activeElement.id === "event-moon");
    await looksRight(page);
  });
});

test("Mondays: Home and the Board open with who won the week; on other days they don't", async t => {
  await open(t, { signedIn: true, time: "2026-12-28T09:00:00-04:00" }, async page => {
    const winner = page.getByRole("region", { name: "Last week's winner" });
    await winner.getByText("Ben won the week!").waitFor();
    await looksRight(page);
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.locator("#my-power").waitFor();
    await winner.getByText("Ben won the week!").waitFor();
  });
  await open(t, { signedIn: true, time: "2026-12-29T09:00:00-04:00" }, async page => {
    await page.getByRole("button", { name: "Open the Board" }).click();
    await page.getByText("Last week", { exact: true }).waitFor();
    assert.strictEqual(await page.locator(".champion").count(), 0);
  });
});
});
