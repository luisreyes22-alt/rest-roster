// What the Board's notifications share: the Board's data in Firestore and sending to people's devices, with the
// FIREBASE_SERVICE_ACCOUNT secret; no packages needed. Used by board-reminder.cjs and board-news.cjs.
// The logs on GitHub are public, so nothing here prints names, numbers or addresses.
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

process.env.TZ = process.env.TZ || "Etc/GMT+4"; // the group's time zone, as in sync.js
require("node:vm").runInThisContext(fs.readFileSync(path.join(__dirname, "..", "sync.js"), "utf8"));
const S = globalThis.Sync;

const num = n => n.toLocaleString("en-US");
const ordinal = n => n + ([, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");

// One entry per device with the notifications on. `old`: the single token kept before v89.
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

const value = v => v.stringValue ?? (v.integerValue != null ? +v.integerValue : v.timestampValue ? Date.parse(v.timestampValue) : v.arrayValue ? (v.arrayValue.values || []).map(value)
  : v.mapValue ? fieldsOf(v.mapValue) : v.doubleValue ?? null);
const fieldsOf = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, value(v)]));

// The Board in Firestore, paths from boards/main ("" is the Board itself)
function connect(sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "null")) {
  if (!sa) throw new Error("FIREBASE_SERVICE_ACCOUNT is missing");
  const root = `projects/${sa.project_id}/databases/(default)/documents`, api = "https://firestore.googleapis.com/v1/", main = `${root}/boards/main`;
  let token = null, until = 0;
  // A token lasts an hour, and a run may wait for longer
  async function call(url, options = {}) {
    if (Date.now() > until) { token = await accessToken(sa); until = Date.now() + 45 * 60000; }
    return fetch(url, { signal: AbortSignal.timeout(30000), ...options, headers: { Authorization: "Bearer " + token, ...(options.body ? { "Content-Type": "application/json" } : {}) } });
  }
  const urlOf = p => api + main + (p ? "/" + p : "");
  return {
    async list(p) {
      const r = await call(`${urlOf(p)}?pageSize=300`);
      if (!r.ok) throw new Error(`${p}: ${r.status}`); // better no message than a wrong one
      return ((await r.json()).documents || []).map(d => ({ uid: d.name.split("/").pop(), ...fieldsOf(d) }));
    },
    // {fields, at}: at is when it was last written, null if it doesn't exist
    async get(p) {
      const r = await call(urlOf(p));
      if (r.status === 404) return { fields: {}, at: null };
      if (!r.ok) throw new Error(`${p || "board"}: ${r.status}`);
      const d = await r.json();
      return { fields: fieldsOf(d), at: d.updateTime };
    },
    // Writes texts. With `at` (from get), only if nobody wrote it since: returns whether it was written
    async put(p, texts, at) {
      const update = { name: `${main}/${p}`, fields: Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, { stringValue: v }])) };
      const currentDocument = at === undefined ? undefined : at ? { updateTime: at } : { exists: false };
      const r = await call(`${api}${root}:commit`, { method: "POST", body: JSON.stringify({ writes: [{ update, currentDocument }] }) });
      if (r.ok) return true;
      const text = await r.text();
      if (at !== undefined && /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED/.test(text)) return false;
      throw new Error(`couldn't write ${p}: ${r.status}`);
    },
    // messages: [{uid, token, old, title, body, tag, ttl: seconds}]
    async send(messages) {
      let sent = 0;
      for (const m of messages) {
        const r = await call(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, { method: "POST",
          body: JSON.stringify({ message: { token: m.token, data: { title: m.title, body: m.body, url: "./#board", tag: m.tag }, webpush: { headers: { Urgency: "high", TTL: String(m.ttl) } } } }) });
        if (r.ok) { sent++; continue; }
        const text = await r.text(), gone = r.status === 404 || /UNREGISTERED/.test(text);
        console.log(`Couldn't send one: ${r.status}${gone ? ", that device no longer takes them" : ""}`);
        // The phone no longer takes them (app removed, permission taken back): forget that token
        if (!gone) continue;
        const document = `${main}/push/${m.uid}`, currentDocument = { exists: true };
        const write = m.old ? { update: { name: document, fields: {} }, updateMask: { fieldPaths: ["token"] }, currentDocument }
          : { transform: { document, fieldTransforms: [{ fieldPath: "tokens", removeAllFromArray: { values: [{ stringValue: m.token }] } }] }, currentDocument };
        const forget = await call(`${api}${root}:commit`, { method: "POST", body: JSON.stringify({ writes: [write] }) });
        if (!forget.ok) console.log(`Couldn't forget it: ${forget.status}`);
      }
      console.log(`Sent ${sent} of ${messages.length}`);
    },
  };
}
module.exports = { S, num, ordinal, perDevice, connect };
