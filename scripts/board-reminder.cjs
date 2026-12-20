// The Board's Sunday reminder: a push notification to everyone who turned it on and hasn't posted
// this week's Drowsy Power. Runs in GitHub Actions (.github/workflows/board-reminder.yml) with the
// FIREBASE_SERVICE_ACCOUNT secret; no packages needed. DRY_RUN=yes only lists who would get it;
// TEST_TO=<name> sends one test notification to that person.
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

process.env.TZ = process.env.TZ || "Etc/GMT+4"; // the group's time zone, as in sync.js
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "sync.js"), "utf8"));
const S = globalThis.Sync;

// Who gets a reminder: reminder on, and no number posted this week. Also says who's ahead.
function reminders(pushes, posted, scores) {
  const done = new Set(posted.map(p => p.name));
  const top = [...scores].sort((a, b) => b.power - a.power)[0];
  return pushes.filter(p => p.token && !done.has(p.name)).map(p => ({
    uid: p.uid, token: p.token, name: p.name,
    title: "Post your Drowsy Power",
    body: top && top.name !== p.name
      ? `${top.name} is ahead with ${top.power.toLocaleString("en-US")}. The week closes Monday at noon.`
      : "The week closes Monday at noon.",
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
    .map(d => ({ uid: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue ?? (v.integerValue != null ? +v.integerValue : null)])) }));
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
