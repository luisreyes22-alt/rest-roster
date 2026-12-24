// The Board's reminders (every night at 9 p.m.): a push notification to everyone who
// turned them on, saying who's winning and their place. Runs in GitHub Actions (.github/workflows/board-reminder.yml) with the
// FIREBASE_SERVICE_ACCOUNT secret; no packages needed. DRY_RUN=yes only lists who would get it;
// TEST_TO=<name> sends tonight's reminder to that person only, right away.
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

process.env.TZ = process.env.TZ || "Etc/GMT+4"; // the group's time zone, as in sync.js
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "sync.js"), "utf8"));
const S = globalThis.Sync;

// GitHub starts scheduled runs hours late, so the workflow asks for several well before 9 p.m.: the first
// one close enough waits for the hour and sends; the rest see it was sent. Never after midnight, when
// the week may have closed. sentDay: the last day it went out. Returns { wait: ms } or { skip: why }.
const HOUR = 36e5, SEND_AT = 21, LONGEST_WAIT = 5.5 * HOUR;
const dayId = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function schedule(now, sentDay) {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), SEND_AT);
  if (sentDay === dayId(now)) return { skip: "already sent today" };
  if (at - now > LONGEST_WAIT) return { skip: now.getHours() < 6 ? "too late for last night" : "too early, a later run will send it" };
  return { wait: Math.max(0, at - now) };
}

// Who gets a reminder: everyone with it on, every night. It says who's winning and your place, and asks
// whether you updated today unless you did (local day of `now`); Sunday night is the last call: the week closes at 11:59 p.m.
const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const num = n => n.toLocaleString("en-US");
const ordinal = n => n + ([, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
function standing(name, scores) {
  const sorted = [...scores].sort((a, b) => b.power - a.power), me = scores.find(s => s.name === name);
  if (!sorted.length) return "Nobody has posted yet this week.";
  if (!me) return `${sorted[0].name} is winning this week with ${num(sorted[0].power)}. You haven't posted yet.`;
  const place = 1 + scores.filter(s => s.power > me.power).length;
  const tied = scores.filter(s => s !== me && s.power === me.power).map(s => s.name);
  if (place === 1) {
    if (tied.length) return `You're tied for 1st with ${tied.join(" and ")}.`;
    const next = sorted.find(s => s !== me);
    return next ? `You're winning this week, ${num(me.power - next.power)} ahead of ${next.name}.` : "You're winning this week.";
  }
  const leaders = sorted.filter(s => s.power === sorted[0].power).map(s => s.name);
  return `${leaders.join(" and ")} ${leaders.length > 1 ? "are" : "is"} winning this week; you're ${ordinal(place)}${tied.length ? " (tied)" : ""}.`;
}
function reminders(pushes, posted, scores, now = new Date()) {
  const today = dayOf(now), sunday = now.getDay() === 0;
  const fresh = new Set(posted.filter(p => p.at && dayOf(p.at) === today).map(p => p.name));
  return pushes.filter(p => p.token).map(p => ({
    uid: p.uid, token: p.token, name: p.name, ...(p.old ? { old: true } : {}),
    title: sunday ? "Last call for this week" : "This week on the Board",
    body: standing(p.name, scores) + (sunday ? " The week closes tonight at 11:59 p.m." : fresh.has(p.name) ? "" : " Did you update your Drowsy Power today?"),
  }));
}

// One entry per device with the reminder on. `old`: the single token kept before v89.
const perDevice = pushes => pushes.flatMap(({ token, tokens, ...p }) => [...new Set(tokens || [])].map(t => ({ ...p, token: t }))
  .concat(token && !(tokens || []).includes(token) ? [{ ...p, token, old: true }] : []));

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
  const project = sa.project_id;
  let auth = { Authorization: "Bearer " + await accessToken(sa) };
  const docs = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/boards/main`;
  const value = v => v.stringValue ?? (v.integerValue != null ? +v.integerValue : v.timestampValue ? Date.parse(v.timestampValue) : v.arrayValue ? (v.arrayValue.values || []).map(value) : null);
  const list = async p => {
    const r = await fetch(`${docs}/${p}?pageSize=300`, { headers: auth });
    if (!r.ok) throw new Error(`${p}: ${r.status}`); // better no message than a wrong one
    return ((await r.json()).documents || []).map(d => ({ uid: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, value(v)])) }));
  };
  // Only the scheduled runs wait and are counted; one started by hand sends right away
  const sentDoc = `${docs}/jobs/reminder`, scheduled = !!process.env.SCHEDULED;
  if (scheduled) {
    const r = await fetch(sentDoc, { headers: auth });
    if (!r.ok && r.status !== 404) throw new Error("last reminder " + r.status);
    const plan = schedule(new Date(), r.ok ? (await r.json()).fields?.day?.stringValue : null);
    if (plan.skip) return console.log("Not sending: " + plan.skip);
    console.log(`Waiting ${Math.round(plan.wait / 60000)} min for 9 p.m.`);
    await new Promise(ok => setTimeout(ok, plan.wait));
    auth = { Authorization: "Bearer " + await accessToken(sa) }; // the first one lasts an hour
  }
  const today = new Date(), week = S.postingWeek(today);
  const [pushes, posted, scores] = await Promise.all([list("push"), list(`weeks/${week}/posted`), list(`weeks/${week}/scores`)]);
  // TEST_TO=<name>: tonight's reminder, sent now to that person only
  const test = process.env.TEST_TO;
  const out = reminders(perDevice(test ? pushes.filter(p => p.name === test) : pushes), posted, scores);
  console.log(`Week ${week}: ${pushes.length} with the reminder on, ${posted.length} posted, ${out.length} to remind`);
  // Noted before sending: better to miss a night than to send it twice
  if (scheduled) {
    const r = await fetch(sentDoc, { method: "PATCH", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ fields: { day: { stringValue: dayId(today) } } }) });
    if (!r.ok) throw new Error("couldn't note it was sent: " + r.status);
  }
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
    if (r.status === 404 || /UNREGISTERED/.test(text)) {
      const write = m.old ? { update: { name: `${docs.split("/v1/")[1]}/push/${m.uid}`, fields: {} }, updateMask: { fieldPaths: ["token"] }, currentDocument: { exists: true } }
        : { transform: { document: `${docs.split("/v1/")[1]}/push/${m.uid}`, fieldTransforms: [{ fieldPath: "tokens", removeAllFromArray: { values: [{ stringValue: m.token }] } }] }, currentDocument: { exists: true } };
      const gone = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:commit`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ writes: [write] }) });
      if (!gone.ok) console.log(`Couldn't forget it: ${gone.status}`);
    }
  }
}

if (require.main === module) main().catch(e => { console.error(e.message || e); process.exit(1); });
module.exports = { reminders, schedule, perDevice };
