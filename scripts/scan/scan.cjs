#!/usr/bin/env node
// Live Pokemon scanner. Reads Pokemon pages from the Phone Link window while you swipe,
// then writes a file for Roster > IMPORT once you approve the changes.
//
//   npm run scan                          then open http://localhost:5180 and press Start
//   (or open "DrowsyCraft Scanner" from the Desktop: see install-shortcut.ps1)
//   npm run scan -- --roster <file>       compare against a specific roster export
//   npm run scan -- --resume <folder>     continue an earlier scan (a folder in scans/)
//   npm run scan -- --replay <folder>     test with saved frames instead of the phone
//
// Roster and scans live in ../drowsycraft-personal (or DROWSYCRAFT_PERSONAL), never in the repo.

const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const P = require("./parse.cjs");

const ROOT = path.join(__dirname, "..", "..");
const PERSONAL = process.env.DROWSYCRAFT_PERSONAL || path.join(ROOT, "..", "drowsycraft-personal");
const PORT = 5180;
const arg = n => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : null; };

const game = JSON.parse(fs.readFileSync(path.join(ROOT, "gameData.json"), "utf-8"));

// The backed-up roster (npm run backup) is the source of truth; the rest are fallbacks.
function findRoster() {
  if (arg("roster")) return path.resolve(arg("roster"));
  // Whichever is newer: the backup, or what DrowsyCraft last sent when it connected.
  const official = ["roster.json", "app-roster.json"].map(f => path.join(PERSONAL, f)).filter(f => fs.existsSync(f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (official) return official;
  const exports_ = fs.readdirSync(PERSONAL).filter(f => /^(pks-roster-.*|drowsycraft-complete-roster)\.json$/.test(f))
    .map(f => path.join(PERSONAL, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return exports_[0] || path.join(PERSONAL, "luis-roster.json");
}
const SCANS = path.join(PERSONAL, "scans");
const sessionOf = d => { try { return fs.readFileSync(path.join(d, "session.txt"), "utf-8"); } catch { return path.basename(d); } };
let rosterFile, roster = [], DIR = null, FRAMES = null, SESSION = null, importFile = null;

// ── Scanned Pokemon ─────────────────────────────────────────────────────────
const cards = [];
let status = "ready", current = null, hint = null, child = null, nextKey = 1;

// Saves the scan in progress, then starts an empty one or continues the one in fromDir.
function openSession(fromDir) {
  closeSession();
  cards.length = 0; nextKey = 1; current = hint = importFile = null;
  link.delivery = link.result = null;
  rosterFile = findRoster();
  roster = JSON.parse(fs.readFileSync(rosterFile, "utf-8"));
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  for (let n = 1; !DIR || fs.existsSync(DIR); n++) DIR = path.join(SCANS, n === 1 ? stamp : stamp + "-" + n);
  FRAMES = path.join(DIR, "frames");
  // Stays the same when continued, so ticks on the page and new Pokemon's ids don't change.
  SESSION = fromDir ? sessionOf(fromDir) : path.basename(DIR);
  fs.mkdirSync(FRAMES, { recursive: true });
  fs.writeFileSync(path.join(DIR, "session.txt"), SESSION);
  if (fromDir) resume(fromDir);
  status = cards.length ? "paused" : "ready";
}

// ── DrowsyCraft connection ──────────────────────────────────────────────────
// The app, open in a browser on this computer, sends its roster here and collects approved
// scans. Only its own site may: browsers always state the real origin of a page's requests.
const APP_ORIGINS = ["https://luisreyes22-alt.github.io", process.env.DROWSYCRAFT_APP_ORIGIN].filter(Boolean);
const link = { seen: 0, delivery: null, result: null };

// ── Automatic backup ────────────────────────────────────────────────────────
// Saves the roster DrowsyCraft sends to the private GitHub repo (scripts/backup-roster.cjs,
// which refuses a public repo or a roster that lost many Pokemon).
const backup = { state: null, text: "", at: null, saved: null, next: null, timer: null };

// Waits for a pause in the edits, so a burst of them makes one backup.
function backupSoon(text) {
  if (text === backup.saved || text === backup.next) return;
  backup.next = text;
  clearTimeout(backup.timer);
  backup.timer = setTimeout(backUp, 10000);
}

function startBackup(options) {
  return spawn(process.execPath, [path.join(ROOT, "scripts", "backup-roster.cjs"), path.join(PERSONAL, "app-roster.json")],
    { windowsHide: true, ...options, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" } });
}

function backUp() {
  clearTimeout(backup.timer);
  if (backup.state === "running" || !backup.next) return;
  const text = backup.next, count = roster.length;
  backup.next = null; backup.state = "running";
  const me = startBackup({ timeout: 90000 });
  let err = "";
  me.stderr.on("data", d => { err += d; });
  me.stdout.resume();
  const finish = code => {
    if (backup.state !== "running") return;
    backup.state = code === 0 ? "ok" : "error"; backup.at = Date.now();
    if (code === 0) backup.saved = text;
    else console.error("Backup failed:", err.trim());
    backup.text = code === 0 ? `${count} Pokémon` : code === 2 ? err.trim() : "Check your internet connection. It tries again the next time DrowsyCraft connects.";
    if (backup.next) backup.timer = setTimeout(backUp, 10000); // edited meanwhile
  };
  me.on("error", () => finish(1));
  me.on("close", finish);
}

// Closing the scanner mustn't lose a backup that was still waiting.
function backUpOnClose() { if (backup.next) { backup.next = null; startBackup({ detached: true, stdio: "ignore" }).unref(); } }

const appCalls = {
  connect({ roster: list }) {
    link.seen = Date.now();
    // An empty roster has nothing to compare with, so keep ours: the app then receives all of it.
    if (Array.isArray(list) && list.length && list.every(p => p && p.id && p.species)) {
      rosterFile = path.join(PERSONAL, "app-roster.json");
      roster = list;
      const text = JSON.stringify(list, null, 2);
      fs.writeFileSync(rosterFile, text);
      backupSoon(text);
    }
    return { count: roster.length };
  },
  poll({ have }) {
    link.seen = Date.now();
    const d = link.delivery;
    // Lets the app know its roster has a copy off this computer, so it doesn't ask for one
    const backedUp = backup.state === "ok" && !backup.next ? backup.at : null;
    return { ...(!d ? { id: null } : d.id === have ? { id: d.id } : d), backedUp };
  },
  done({ id, accepted, news, updated }) {
    if (link.delivery && link.delivery.id === id) { link.delivery = null; link.result = { accepted: !!accepted, news: +news || 0, updated: +updated || 0 }; }
    return {};
  },
  bye() { link.seen = 0; link.delivery = null; backUp(); return {}; },
};

function fromApp(req, res, send) {
  const origin = req.headers.origin, call = Object.hasOwn(appCalls, req.url.slice(5)) && appCalls[req.url.slice(5)];
  if (!APP_ORIGINS.includes(origin)) return send(403, { error: "forbidden" });
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Private-Network": "true" });
    return res.end();
  }
  if (req.method !== "POST" || !call) return send(404, {});
  const parts = []; let size = 0;
  req.on("data", d => { parts.push(d); if ((size += d.length) > 8e6) req.destroy(); });
  req.on("end", () => { try { send(200, call(JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"))); } catch (e) { send(400, { error: e.message }); } });
}

function closeSession() {
  stop();
  if (!DIR) return;
  clearTimeout(onRead.t);
  if (cards.length) save();
  else try { fs.rmSync(DIR, { recursive: true, force: true }); } catch { /* the reader may still hold it */ }
  DIR = null;
}

// Earlier scans, newest first. Continuing a scan copies it, so only its latest copy is listed.
function earlierScans() {
  if (!fs.existsSync(SCANS)) return [];
  const seen = new Set([SESSION]), out = [];
  for (const name of fs.readdirSync(SCANS).sort().reverse()) {
    const dir = path.join(SCANS, name), file = path.join(dir, "scan.json");
    try {
      const id = sessionOf(dir), list = JSON.parse(fs.readFileSync(file, "utf-8"));
      if (dir === DIR || seen.has(id) || !list.length) continue;
      seen.add(id);
      out.push({ name, count: list.length, date: fs.statSync(file).mtime, sample: list.slice(0, 3).map(p => p.name) });
      if (out.length === 12) break;
    } catch { /* not a scan */ }
  }
  return out;
}

function vote(c) {
  const p = {}; c.conflicts = [];
  for (const f of READ) {
    const counts = Object.entries(c.votes[f] || {}).sort((a, b) => b[1].n - a[1].n);
    if (!counts.length) continue;
    p[f] = counts[0][1].v;
    if (counts[1] && counts[1][1].n === counts[0][1].n) c.conflicts.push(f);
  }
  c.p = p;
}

const READ = [...P.FIELDS, ...P.ING_FIELDS, ...P.OPTIONAL];
const SUBS = [10, 25, 50, 70, 80].map(s => "sub" + s);
function sameIndividual(c, p) {
  const known = SUBS.filter(s => c.p[s] && p[s]);
  const off = P.distance(P.norm(c.p.name), P.norm(p.name));
  if (off > 1 || (off === 1 && (known.length < 5 || c.p.rp !== p.rp))) return false;
  // Event Pokemon can share a name and every subskill, so RP or nature must agree too.
  if (c.p.rp !== p.rp && c.p.nature !== p.nature) return false;
  return known.length ? known.every(s => c.p[s] === p[s]) : c.p.rp === p.rp;
}

function onRead(r) {
  const p = P.parseRead({ lines: [].concat(r.lines || []), header: [].concat(r.header || []) }, game);
  const drop = () => fs.rm(path.join(FRAMES, r.frame), () => {});
  for (const f of P.ING_FIELDS) { const n = r[f] && P.nameOf(r[f]); if (n) p[f] = n; }
  if (!p.name || !p.level || !p.rp) { hint = "Scroll down until the small thumbnail appears"; return drop(); }
  let c = cards.find(c => sameIndividual(c, p));
  if (!c) cards.push(c = { key: "c" + nextKey++, votes: {}, reads: 0, p });
  c.reads++;
  for (const f of READ) if (p[f] != null) { const v = (c.votes[f] ??= {}); (v[p[f]] ??= { v: p[f], n: 0 }).n++; }
  if (p.noEffect) c.noEffect = true;
  vote(c);
  if (!c.frame || P.missing(p).length <= c.frameMissing) {
    if (c.frame) fs.rm(path.join(FRAMES, c.frame), () => {});
    c.frame = r.frame; c.frameMissing = P.missing(p).length;
  } else drop();
  current = c.key; hint = null;
  clearTimeout(onRead.t); onRead.t = setTimeout(save, 500);
}

// Remembered, since the page asks for every card several times a second.
function evolutionOf(c, owned) {
  const key = JSON.stringify([c.p, c.noEffect, owned.id, owned.species, owned.ingredients]);
  if (c.evolution?.key !== key) c.evolution = { key, into: P.speciesNow({ ...c.p, noEffect: c.noEffect }, owned, game) };
  return c.evolution.into;
}

// A reviewed scan can carry ingredients (suggest.ing30 / ing60) for a Pokemon already owned.
function patchFor(c, owned) {
  const patch = P.patchFrom(c.p, owned), s = c.suggest || {}, evolved = evolutionOf(c, owned);
  if (evolved.length === 1) { const { mainSkill, ...rest } = P.evolutionPatch(owned, evolved[0], game); Object.assign(patch, rest, { mainSkill }); owned = { ...owned, ...rest }; }
  const seen = { ing30: c.p.ing30, ing60: c.p.ing60, ...(s.as !== "new" && { ...(s.ing30 && { ing30: s.ing30 }), ...(s.ing60 && { ing60: s.ing60 }) }) };
  if (seen.ing30 || seen.ing60) patch.ingredients = P.ingredientsOf(seen, owned.species, owned.ingredients, game);
  return patch;
}

function view(c) {
  const picked = roster.find(o => o.id === c.suggest?.as);
  const m = picked ? { kind: "owned", owned: picked } : c.suggest?.as === "new" ? { kind: "new" } : P.matchRoster(c.p, roster);
  if (c.noEffect) c.p.noEffect = true;
  const brief = p => ({ id: p.id, name: p.name, species: p.species, level: p.level, shiny: !!p.isShiny, changes: P.changes(patchFor(c, p), p).filter(h => !["specialty", "berry"].includes(h.field))
    .map(h => h.field === "species" ? { ...h, evolved: P.descendants(h.from, game).includes(h.to) } : h) });
  const miss = P.missing(c.p, m.owned?.species);
  const problems = [];
  if (miss.length) problems.push("missing " + miss.join(", "));
  if (c.conflicts.length) problems.push("unclear " + c.conflicts.join(", "));
  if (c.reads < 2) problems.push("seen only once");
  const unclear = m.kind === "owned" ? evolutionOf(c, m.owned) : [];
  if (unclear.length > 1) problems.push(`may now be ${unclear.join(" or ")}: send it, then set the species in DrowsyCraft`);
  // Its numbers and ingredients usually fit only one species
  const key = JSON.stringify([c.p, c.noEffect]);
  if (m.kind === "new" && c.guess?.key !== key) c.guess = { key, fits: P.guessSpecies({ ...c.p, noEffect: c.noEffect }, game) };
  const suggest = m.kind === "new" && !c.suggest?.species && c.guess.fits.length === 1 ? { ...c.suggest, species: c.guess.fits[0] } : c.suggest;
  return { key: c.key, p: c.p, frame: c.frame, problems, kind: m.kind, suggest,
    options: m.kind === "owned" ? [brief(m.owned)] : (m.candidates || []).map(brief) };
}

function save() { fs.writeFileSync(path.join(DIR, "scan.json"), JSON.stringify(cards.map(c => ({ ...c.p, key: c.key, reads: c.reads, frame: c.frame, noEffect: c.noEffect, suggest: c.suggest })), null, 2)); }

// Saved values count as their original number of reads, so one new misread can't outvote them.
function resume(dir) {
  for (const { key, reads, frame, noEffect, suggest, ...p } of JSON.parse(fs.readFileSync(path.join(dir, "scan.json"), "utf-8"))) {
    const c = { key: key || "c" + (cards.length + 1), votes: {}, reads, p, noEffect, suggest };
    for (const k of READ) if (p[k] != null) c.votes[k] = { [p[k]]: { v: p[k], n: reads } };
    vote(c);
    // Keep resumed frames clear of the new session's own frame numbers.
    c.frame = String(90000 + cards.length).slice(-5) + ".jpg"; c.frameMissing = P.missing(p).length;
    try { fs.copyFileSync(path.join(dir, "frames", frame), path.join(FRAMES, c.frame)); } catch { c.frame = null; c.frameMissing = 99; }
    cards.push(c);
    nextKey = Math.max(nextKey, +c.key.slice(1) + 1);
  }
  save();
}

// ── Import file ─────────────────────────────────────────────────────────────
function buildImport(choices) {
  const out = [], used = new Set();
  for (const ch of choices) {
    const c = cards.find(c => c.key === ch.key);
    if (!c) throw new Error("Unknown scan " + ch.key);
    if (c.noEffect) c.p.noEffect = true;
    if (ch.as !== "new") {
      const o = roster.find(p => p.id === ch.as);
      if (!o) throw new Error(`${c.p.name}: pick who this is`);
      if (used.has(o.id)) throw new Error(`Two scans are assigned to ${o.name}`);
      used.add(o.id);
      const patch = patchFor(c, o), kin = game.species[patch.species || o.species];
      // Ticked in the page when its colors looked shiny (shinylook.js)
      if (ch.isShiny === true && !o.isShiny) patch.isShiny = true;
      out.push({ ...o, ...patch, specialty: kin.specialty, berry: kin.berry, _update: Object.keys(patch) });
      continue;
    }
    const sp = game.species[ch.species];
    if (!sp) throw new Error(`${c.p.name}: choose its species`);
    const miss = P.missing(c.p, ch.species).filter(f => f !== "mainSkill");
    if (miss.length) throw new Error(`${c.p.name}: missing ${miss.join(", ")} - show it again`);
    const ingredients = {};
    for (const s of ["30", "60"]) {
      if (!ch["ing" + s]) continue;
      if (!sp["ingredient" + s].some(i => i.ingredient === ch["ing" + s])) throw new Error(`${c.p.name}: ${ch["ing" + s]} isn't a Lv.${s} option for ${ch.species}`);
      ingredients[s] = ch["ing" + s];
    }
    out.push({ id: `scan_${SESSION}_${c.key}_${ch.species.replace(/[^a-zA-Z0-9]/g, "")}`, name: ch.name || c.p.name, species: ch.species,
      specialty: sp.specialty, berry: sp.berry, ...P.patchFrom(c.p, null), mainSkill: sp.mainSkill, isShiny: !!ch.isShiny, ingredients });
  }
  if (!out.length) throw new Error("Nothing selected");
  // The rest of the roster goes in too, for devices that don't have it yet (see planImport).
  const all = [...roster.filter(p => !out.some(o => o.id === p.id)).map(p => ({ ...p, _update: [] })), ...out];
  const file = importFile = path.join(DIR, "drowsycraft-import.json");
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
  fs.writeFileSync(path.join(PERSONAL, "drowsycraft-complete-roster.json"), JSON.stringify(all.map(({ _update, ...p }) => p), null, 2));
  return { file, count: out.length, all };
}

// ── Capture process ─────────────────────────────────────────────────────────
function start() {
  if (child) return;
  const a = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "capture.ps1"), "-Out", FRAMES];
  if (arg("replay") && !start.replayed) { a.push("-Replay", path.resolve(arg("replay"))); start.replayed = true; }
  const me = child = spawn("powershell.exe", a, { windowsHide: true });
  let buf = "", err = "";
  me.stdout.setEncoding("utf8");
  me.stdout.on("data", d => {
    if (child !== me) return; // paused, or a different scan was opened
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const m = JSON.parse(line);
        if (m.type === "read") onRead(m); else if (m.type === "status") status = m.status;
      } catch (e) { console.error("Skipped a bad line from the reader:", e.message); }
    }
  });
  me.stderr.on("data", d => { err += d; });
  me.on("exit", code => { if (child === me) { child = null; status = code ? "error: " + (err.trim().split("\n")[0] || "reader stopped") : "paused"; } });
}
function stop() { const c = child; child = null; status = "paused"; current = null; c?.kill(); }

// ── Local page (this computer only) ─────────────────────────────────────────
const spriteIds = JSON.parse(fs.readFileSync(path.join(ROOT, "species-sprite-ids.json"), "utf-8"));
const speciesInfo = Object.fromEntries(Object.entries(game.species).map(([n, s]) => {
  const opts = k => [...new Set(s[k].filter(i => i.ingredient !== "Locked Ingredient").map(i => i.ingredient))];
  return [n, { skill: s.mainSkill, ing30: opts("ingredient30"), ing60: opts("ingredient60"), sprite: spriteIds[n] }];
}));
const server = http.createServer((req, res) => {
  const send = (code, body, type = "application/json") => { res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(type === "application/json" ? JSON.stringify(body) : body); };
  const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
  if (!hosts.includes(req.headers.host)) return send(403, { error: "forbidden" });
  if (req.url.startsWith("/app/")) return fromApp(req, res, send);
  if (req.method === "GET") {
    if (req.url === "/") return send(200, fs.readFileSync(path.join(__dirname, "page.html")), "text/html; charset=utf-8");
    if (req.url === "/icon.png") return send(200, fs.readFileSync(path.join(ROOT, "icon-192.png")), "image/png");
    if (req.url === "/shinylook.js") return send(200, fs.readFileSync(path.join(ROOT, "shinylook.js")), "text/javascript; charset=utf-8");
    if (req.url === "/scans") return send(200, earlierScans());
    if (req.url === "/species") return send(200, speciesInfo);
    if (req.url === "/state") return send(200, { app: { connected: Date.now() - link.seen < 75000, waiting: !!link.delivery, result: link.result }, backup: backup.state && { state: backup.state, text: backup.text, at: backup.at }, session: SESSION, status, hint, current, running: !!child, roster: path.basename(rosterFile), rosterDate: fs.statSync(rosterFile).mtime, rosterCount: roster.length, cards: cards.map(view) });
    const m = req.url.match(/^\/frame\/(\d{5}\.jpg)$/);
    if (m) return fs.readFile(path.join(FRAMES, m[1]), (e, b) => e ? send(404, {}) : send(200, b, "image/jpeg"));
    return send(404, {});
  }
  if (req.method !== "POST" || !hosts.map(h => "http://" + h).includes(req.headers.origin)) return send(403, { error: "forbidden" });
  let body = "";
  req.on("data", d => { body += d; if (body.length > 1e6) req.destroy(); });
  req.on("end", () => {
    try {
      if (req.url === "/start") { start(); return send(200, {}); }
      if (req.url === "/stop") { stop(); return send(200, {}); }
      if (req.url === "/new") { openSession(); return send(200, {}); }
      if (req.url === "/open") {
        const scan = earlierScans().find(s => s.name === JSON.parse(body).name);
        if (!scan) throw new Error("That scan is no longer there");
        openSession(path.join(SCANS, scan.name));
        return send(200, {});
      }
      if (req.url === "/remove") {
        const i = cards.findIndex(c => c.key === JSON.parse(body).key);
        if (i >= 0) { cards.splice(i, 1); current = null; save(); if (!cards.length && !child) status = "ready"; }
        return send(200, {});
      }
      if (req.url === "/reveal") {
        if (importFile) spawn("explorer.exe", ["/select," + importFile], { detached: true, stdio: "ignore", windowsVerbatimArguments: false });
        return send(200, {});
      }
      if (req.url === "/quit") { closeSession(); backUpOnClose(); send(200, {}); return setTimeout(() => process.exit(0), 150); }
      if (req.url === "/save") { const { file, count } = buildImport(JSON.parse(body)); return send(200, { file, count }); }
      if (req.url === "/send") {
        const { all, count } = buildImport(JSON.parse(body));
        link.delivery = { id: String(Date.now()), entries: all }; link.result = null;
        return send(200, { count });
      }
      send(404, {});
    } catch (e) { send(400, { error: e.message }); }
  });
});
server.on("error", e => { console.error(e.code === "EADDRINUSE" ? `The scanner is already running: http://localhost:${PORT}` : e.message); process.exit(1); });
server.listen(PORT, "127.0.0.1", () => {
  openSession(arg("resume") && path.resolve(arg("resume")));
  if (arg("replay")) start();
  console.log(`Scanner ready: http://localhost:${PORT}\nComparing with ${rosterFile} (${roster.length} Pokemon)\nCtrl+C to quit.`);
});
process.on("exit", () => child?.kill());
process.on("SIGINT", () => { closeSession(); backUpOnClose(); process.exit(0); });
