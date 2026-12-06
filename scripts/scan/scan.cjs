#!/usr/bin/env node
// Live Pokemon scanner. Reads Pokemon pages from the Phone Link window while you swipe,
// then writes a file for Roster > IMPORT once you approve the changes.
//
//   npm run scan                          then open http://localhost:5180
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
  const official = path.join(PERSONAL, "roster.json");
  if (fs.existsSync(official)) return official;
  const exports_ = fs.readdirSync(PERSONAL).filter(f => /^(pks-roster-.*|drowsycraft-complete-roster)\.json$/.test(f))
    .map(f => path.join(PERSONAL, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return exports_[0] || path.join(PERSONAL, "luis-roster.json");
}
const rosterFile = findRoster();
const roster = JSON.parse(fs.readFileSync(rosterFile, "utf-8"));

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
const DIR = path.join(PERSONAL, "scans", stamp);
const FRAMES = path.join(DIR, "frames");
// Stays the same across --resume, so ticks made on the page survive a restart.
const sessionOf = d => { try { return fs.readFileSync(path.join(d, "session.txt"), "utf-8"); } catch { return path.basename(d); } };
const SESSION = arg("resume") ? sessionOf(path.resolve(arg("resume"))) : stamp;
fs.mkdirSync(FRAMES, { recursive: true });
fs.writeFileSync(path.join(DIR, "session.txt"), SESSION);

// ── Scanned Pokemon ─────────────────────────────────────────────────────────
const cards = [];
let status = "starting", current = null, hint = null, child = null;

function vote(c) {
  const p = {}; c.conflicts = [];
  for (const f of P.FIELDS) {
    const counts = Object.entries(c.votes[f] || {}).sort((a, b) => b[1].n - a[1].n);
    if (!counts.length) continue;
    p[f] = counts[0][1].v;
    if (counts[1] && counts[1][1].n === counts[0][1].n) c.conflicts.push(f);
  }
  c.p = p;
}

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
  if (!p.name || !p.level || !p.rp) { hint = "Scroll down until the small thumbnail appears"; return drop(); }
  let c = cards.find(c => sameIndividual(c, p));
  if (!c) cards.push(c = { key: "c" + (cards.length + 1), votes: {}, reads: 0, p });
  c.reads++;
  for (const f of P.FIELDS) if (p[f] != null) { const v = (c.votes[f] ??= {}); (v[p[f]] ??= { v: p[f], n: 0 }).n++; }
  if (p.noEffect) c.noEffect = true;
  vote(c);
  if (!c.frame || P.missing(p).length <= c.frameMissing) {
    if (c.frame) fs.rm(path.join(FRAMES, c.frame), () => {});
    c.frame = r.frame; c.frameMissing = P.missing(p).length;
  } else drop();
  current = c.key; hint = null;
  clearTimeout(onRead.t); onRead.t = setTimeout(save, 500);
}

// A reviewed scan can carry ingredients (suggest.ing30 / ing60) for a Pokemon already owned.
function patchFor(c, owned) {
  const patch = P.patchFrom(c.p, owned), s = c.suggest || {};
  if (s.as !== "new" && (s.ing30 || s.ing60)) patch.ingredients = { ...owned.ingredients, ...(s.ing30 && { 30: s.ing30 }), ...(s.ing60 && { 60: s.ing60 }) };
  return patch;
}

function view(c) {
  const picked = roster.find(o => o.id === c.suggest?.as);
  const m = picked ? { kind: "owned", owned: picked } : c.suggest?.as === "new" ? { kind: "new" } : P.matchRoster(c.p, roster);
  if (c.noEffect) c.p.noEffect = true;
  const brief = p => ({ id: p.id, name: p.name, species: p.species, level: p.level, changes: P.changes(patchFor(c, p), p) });
  const miss = P.missing(c.p);
  const problems = [];
  if (miss.length) problems.push("missing " + miss.join(", "));
  if (c.conflicts.length) problems.push("unclear " + c.conflicts.join(", "));
  if (c.reads < 2) problems.push("seen only once");
  return { key: c.key, p: c.p, frame: c.frame, problems, kind: m.kind, suggest: c.suggest,
    options: m.kind === "owned" ? [brief(m.owned)] : (m.candidates || []).map(brief) };
}

function save() { fs.writeFileSync(path.join(DIR, "scan.json"), JSON.stringify(cards.map(c => ({ ...c.p, reads: c.reads, frame: c.frame, noEffect: c.noEffect, suggest: c.suggest })), null, 2)); }

// Saved values count as their original number of reads, so one new misread can't outvote them.
function resume(dir) {
  for (const { reads, frame, noEffect, suggest, ...p } of JSON.parse(fs.readFileSync(path.join(dir, "scan.json"), "utf-8"))) {
    const c = { key: "c" + (cards.length + 1), votes: {}, reads, p, noEffect, suggest };
    for (const k of P.FIELDS) if (p[k] != null) c.votes[k] = { [p[k]]: { v: p[k], n: reads } };
    vote(c);
    // Keep resumed frames clear of the new session's own frame numbers.
    c.frame = String(90000 + cards.length).slice(-5) + ".jpg"; c.frameMissing = P.missing(p).length;
    try { fs.copyFileSync(path.join(dir, "frames", frame), path.join(FRAMES, c.frame)); } catch { c.frame = null; c.frameMissing = 99; }
    cards.push(c);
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
      const patch = patchFor(c, o), kin = game.species[o.species];
      out.push({ ...o, ...patch, specialty: kin.specialty, berry: kin.berry, _update: Object.keys(patch) });
      continue;
    }
    const sp = game.species[ch.species];
    if (!sp) throw new Error(`${c.p.name}: choose its species`);
    const miss = P.missing(c.p).filter(f => f !== "mainSkill");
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
  const file = path.join(DIR, "drowsycraft-import.json");
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
  fs.writeFileSync(path.join(PERSONAL, "drowsycraft-complete-roster.json"), JSON.stringify(all.map(({ _update, ...p }) => p), null, 2));
  return { file, count: out.length };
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
const speciesInfo = Object.fromEntries(Object.entries(game.species).map(([n, s]) => {
  const opts = k => [...new Set(s[k].filter(i => i.ingredient !== "Locked Ingredient").map(i => i.ingredient))];
  return [n, { skill: s.mainSkill, ing30: opts("ingredient30"), ing60: opts("ingredient60") }];
}));
const server = http.createServer((req, res) => {
  const send = (code, body, type = "application/json") => { res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(type === "application/json" ? JSON.stringify(body) : body); };
  const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
  if (!hosts.includes(req.headers.host)) return send(403, { error: "forbidden" });
  if (req.method === "GET") {
    if (req.url === "/") return send(200, fs.readFileSync(path.join(__dirname, "page.html")), "text/html; charset=utf-8");
    if (req.url === "/species") return send(200, speciesInfo);
    if (req.url === "/state") return send(200, { session: SESSION, status, hint, current, running: !!child, roster: path.basename(rosterFile), rosterDate: fs.statSync(rosterFile).mtime, rosterCount: roster.length, cards: cards.map(view) });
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
      if (req.url === "/save") return send(200, buildImport(JSON.parse(body)));
      send(404, {});
    } catch (e) { send(400, { error: e.message }); }
  });
});
server.on("error", e => { console.error(e.code === "EADDRINUSE" ? `The scanner is already running: http://localhost:${PORT}` : e.message); process.exit(1); });
server.listen(PORT, "127.0.0.1", () => {
  if (arg("resume")) { resume(path.resolve(arg("resume"))); status = "paused"; } else start();
  console.log(`Scanner ready: http://localhost:${PORT}\nComparing with ${rosterFile} (${roster.length} Pokemon)\nCtrl+C to quit.`);
});
process.on("exit", () => child?.kill());
process.on("SIGINT", () => { save(); process.exit(0); });
