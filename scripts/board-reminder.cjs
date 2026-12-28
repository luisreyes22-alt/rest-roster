// The Board's reminders (every night at 9 p.m.): a push notification to everyone who
// turned them on, saying who's winning and their place. Runs in GitHub Actions (.github/workflows/board-reminder.yml) with the
// FIREBASE_SERVICE_ACCOUNT secret; no packages needed. DRY_RUN=yes only lists who would get it;
// TEST_TO=<name> sends tonight's reminder to that person only, right away.
"use strict";
const { S, num, ordinal, perDevice, connect } = require("./board-push.cjs");
const { check } = require("./board-news.cjs");

// GitHub starts scheduled runs hours late, so the workflow asks for several well before 9 p.m.: the first
// one close enough waits for the hour and sends; the rest see it was sent. Never after midnight:
// that's too late to be reminded. sentDay: the last day it went out. Returns { wait: ms } or { skip: why }.
const HOUR = 36e5, SEND_AT = 21, LONGEST_WAIT = 5.5 * HOUR;
const dayId = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function schedule(now, sentDay) {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), SEND_AT);
  if (sentDay === dayId(now)) return { skip: "already sent today" };
  if (at - now > LONGEST_WAIT) return { skip: now.getHours() < 6 ? "too late for last night" : "too early, a later run will send it" };
  return { wait: Math.max(0, at - now) };
}

// Who gets a reminder: everyone with it on, every night. It says who's winning and your place, and asks
// whether you updated today unless you did (local day of `now`); Sunday night is the last call: the week closes Monday at 4 a.m.
const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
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
    body: standing(p.name, scores) + (sunday ? " The week closes tonight at 4 a.m." : fresh.has(p.name) ? "" : " Did you update your Drowsy Power today?"),
  }));
}

// Meanwhile it looks for news every few minutes; if that fails, the reminder still goes out on time
const LOOK_EVERY = 5 * 60000;
async function waitWith(ms, look, every = LOOK_EVERY) {
  const end = Date.now() + ms;
  while (end - Date.now() > every) {
    try { await look(); } catch (e) { console.log("Couldn't look for news: " + (e.message || e)); }
    await new Promise(ok => setTimeout(ok, Math.max(0, Math.min(every, end - Date.now()))));
  }
  await new Promise(ok => setTimeout(ok, Math.max(0, end - Date.now())));
}

async function main() {
  const db = connect();
  // Only the scheduled runs wait and are counted; one started by hand sends right away
  const scheduled = !!process.env.SCHEDULED;
  if (scheduled) {
    const plan = schedule(new Date(), (await db.get("jobs/reminder")).fields.day);
    if (plan.skip) return console.log("Not sending: " + plan.skip);
    console.log(`Waiting ${Math.round(plan.wait / 60000)} min for 9 p.m.`);
    await waitWith(plan.wait, () => check(db));
  }
  const today = new Date(), week = S.postingWeek(today);
  const [pushes, posted, scores] = await Promise.all([db.list("push"), db.list(`weeks/${week}/posted`), db.list(`weeks/${week}/scores`)]);
  // TEST_TO=<name>: tonight's reminder, sent now to that person only
  const test = process.env.TEST_TO;
  const out = reminders(perDevice(test ? pushes.filter(p => p.name === test) : pushes), posted, scores);
  console.log(`Week ${week}: ${pushes.length} with the reminder on, ${posted.length} posted, ${out.length} to remind`);
  // Noted before sending: better to miss a night than to send it twice
  if (scheduled) await db.put("jobs/reminder", { day: dayId(today) });
  if (process.env.DRY_RUN) return console.log(`Would remind ${out.length}`);
  await db.send(out.map(m => ({ ...m, tag: "board-" + week, ttl: 15 * 3600 })));
}

if (require.main === module) main().catch(e => { console.error(e.message || e); process.exit(1); });
module.exports = { reminders, schedule, perDevice, waitWith };
