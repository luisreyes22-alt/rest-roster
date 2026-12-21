// The Board's reminders (Wednesday, Friday and Sunday at 9 p.m.): a push notification to everyone who
// turned them on and hasn't updated their Drowsy Power that day. Runs in GitHub Actions (.github/workflows/board-reminder.yml) with the
// FIREBASE_SERVICE_ACCOUNT secret; no packages needed. DRY_RUN=yes only lists who would get it;
// TEST_TO=<name> sends one test notification to that person.
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

process.env.TZ = process.env.TZ || "Etc/GMT+4"; // the group's time zone, as in sync.js
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "sync.js"), "utf8"));
const S = globalThis.Sync;

// Who gets a reminder: reminder on, and no number updated today (local day of `now`). Says how it's going.
// Wednesday and Friday nights ask for an update; Sunday night is the last call: the week closes at 11:59 p.m.
const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const num = n => n.toLocaleString("en-US");
function standing(name, scores) {
  const [top, second] = [...scores].sort((a, b) => b.power - a.power), me = scores.find(s => s.name === name);
  if (!top) return "Nobody has posted yet.";
  if (top.name === name) return second ? `You're ahead with ${num(top.power)}. ${second.name} has ${num(second.power)}.` : `You're ahead with ${num(top.power)}.`;
  return me ? `${top.name} leads with ${num(top.power)}; you have ${num(me.power)}.` : `${top.name} leads with ${num(top.power)}.`;
}
function reminders(pushes, posted, scores, now = new Date()) {
  const today = dayOf(now), sunday = now.getDay() === 0;
  const fresh = new Set(posted.filter(p => p.at && dayOf(p.at) === today).map(p => p.name));
  return pushes.filter(p => p.token && !fresh.has(p.name)).map(p => ({
    uid: p.uid, token: p.token, name: p.name,
    title: sunday ? "Post your Drowsy Power" : "How's the week going?",
    body: standing(p.name, scores) + (sunday ? " The week closes tonight at 11:59 p.m." : " Update yours to see where you stand."),
  }));
}

async function accessToken(sa) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", typ: "JWT" }), claims = b64({ iss: sa.client_email, aud: sa.token_uri, iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging" });
  const sig = crypto.createSign("RSA-SHA256").update(`${head}.${claims}`).sign(sa.private_key).toString("base64url");
  const r = await fetch(sa.token_uri, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claims}.${sig}` }) });
  if (!r.ok) throw new Error("token " + r.status + " " + await r.text());
  return (await r.json()).access_token;
}

async function main() {
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "null");
  if (!sa) throw new Error("FIREBASE_SERVICE_ACCOUNT is missing");
  const project = sa.project_id, token = await accessToken(sa), auth = { Authorization: "Bearer " + token };
  const docs = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/boards/main`;
  const list = async p => ((await (await fetch(`${docs}/${p}?pageSize=300`, { headers: auth })).json()).documents || [])
    .map(d => ({ uid: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue ?? (v.integerValue != null ? +v.integerValue : v.timestampValue ? Date.parse(v.timestampValue) : null)])) }));
  const week = S.postingWeek(new Date());
  const [pushes, posted, scores] = await Promise.all([list("push"), list(`weeks/${week}/posted`), list(`weeks/${week}/scores`)]);
  // TEST_TO=<name>: one test notification to that person only, posted or not
  const test = process.env.TEST_TO;
  const out = test ? pushes.filter(p => p.token && p.name === test).map(p => ({ uid: p.uid, token: p.token, name: p.name,
    title: "DrowsyCraft", body: "Test: your Sunday reminder works." })) : reminders(pushes, posted, scores);
  console.log(`Week ${week}: ${pushes.length} with the reminder on, ${posted.length} posted, ${out.length} to remind`);
  for (const m of out) {
    if (process.env.DRY_RUN) { console.log(`Would remind ${m.name}: ${m.body}`); continue; }
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
      method: "POST", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { token: m.token, data: { title: m.title, body: m.body, url: "./#board", tag: "board-" + week },
        webpush: { headers: { Urgency: "high", TTL: String(15 * 3600) } } } }),
    });
    if (r.ok) { console.log(`Reminded ${m.name}`); continue; }
    const text = await r.text();
    console.log(`Couldn't remind ${m.name}: ${r.status} ${text.slice(0, 200)}`);
    // The phone no longer takes them (app removed, permission taken back): forget that token
    if (r.status === 404 || /UNREGISTERED/.test(text)) await fetch(`${docs}/push/${m.uid}`, { method: "DELETE", headers: auth });
  }
}

if (require.main === module) main().catch(e => { console.error(e.message || e); process.exit(1); });
module.exports = { reminders };
