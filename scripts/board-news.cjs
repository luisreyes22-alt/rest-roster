// The Board's news, for everyone with its notifications on: someone passed you, and on Monday who won the week.
// Runs in GitHub Actions (.github/workflows/board-news.yml) several times an hour, or as often as GitHub gets to it,
// and while the nightly reminder waits for 9 p.m. What was last seen is kept in boards/main/jobs/news.
// DRY_RUN=yes only says how many would go out.
"use strict";
const { S, num, ordinal, perDevice, connect } = require("./board-push.cjs");

const FROM = 7, TO = 21; // nobody is woken up, and at 9 p.m. the reminder already says everyone's place
const and = names => names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

// Who was passed since the last look: someone who was level or behind went up and is now ahead. before: {name: power}.
function passed(before, scores) {
  return scores.filter(me => before[me.name] > 0).map(me => ({ me,
    by: scores.filter(s => s !== me && s.power > me.power && s.power > (before[s.name] || 0) && (before[s.name] || 0) <= before[me.name]).sort((a, b) => b.power - a.power) }))
    .filter(p => p.by.length);
}
function passedText({ me, by }, scores) {
  const place = 1 + scores.filter(s => s.power > me.power).length, gap = S.gapAbove(scores, me.name);
  return { title: `${and(by.map(s => s.name))} passed you`,
    body: `You're ${ordinal(place)} now, ${num(gap.by)} behind ${and(gap.names)}.` };
}
// A finished week as the Board keeps it: {winners, scores: {name: power}, island}
function resultText(name, week) {
  const { winners, scores, island } = week, top = S.weekPower(week);
  const all = Object.entries(scores || {}).map(([n, power]) => ({ name: n, power })), me = all.find(s => s.name === name);
  const where = island ? ` on ${island}` : "", withPower = top ? ` with ${num(top)}` : "";
  const rest = all.filter(s => !winners.includes(s.name)).sort((a, b) => b.power - a.power)[0];
  if (winners.includes(name)) {
    const others = winners.filter(n => n !== name);
    return others.length ? { title: "You shared the week!", body: `You and ${and(others)} tied${withPower}${where}.` }
      : { title: "You won the week!", body: `You finished${withPower || " first"}${where}${rest ? `, ${num(top - rest.power)} ahead of ${rest.name}` : ""}.` };
  }
  return { title: `${and(winners)} won the week`, body: `${winners.length > 1 ? "They tied" : "They finished"}${withPower || " first"}${where}.`
    + (me && me.power > 0 ? ` You were ${ordinal(1 + all.filter(s => s.power > me.power).length)}, ${num(top - me.power)} behind.` : "") };
}

// What to tell and what to remember. last: what the previous look left, null the first time, when it only looks.
// {week, powers: {name: power}, told: {name: day}, closed: week, winners}. finished: last week as the Board keeps it,
// or null. Returns {messages: [{name, title, body, tag}], next}, or null outside the hours.
function news(last, week, scores, finished, now) {
  const hour = now.getHours();
  if (hour < FROM || hour >= TO) return null;
  const today = S.boardDay(now), before = S.addDays(week, -7), messages = [];
  const next = { week, powers: Object.fromEntries(scores.map(s => [s.name, s.power])), told: last && last.week === week ? { ...last.told } : {},
    closed: last ? last.closed || "" : before, winners: last ? last.winners || [] : (finished || {}).winners || [] };
  if (last && last.week === week) for (const p of passed(last.powers, scores)) {
    if (next.told[p.me.name] === today) continue; // once a day each
    next.told[p.me.name] = today;
    messages.push({ name: p.me.name, tag: "board-passed", ...passedText(p, scores) });
  }
  // Monday's result. A number that arrives late can still change who won until that day ends.
  if (last && now.getDay() === 1 && finished && finished.winners.length) {
    const again = next.closed === before;
    if (!again || S.canon([...next.winners].sort()) !== S.canon([...finished.winners].sort())) {
      next.closed = before; next.winners = finished.winners;
      messages.push({ everyone: true, tag: "board-result", of: name => { const t = resultText(name, finished); return again ? { ...t, body: `A late number changed last week. ${t.body}` } : t; } });
    }
  }
  return { messages, next };
}
// One for each device of whoever it's for
function deliveries(messages, pushes) {
  return messages.flatMap(({ name, everyone, of, ...m }) => perDevice(pushes).filter(p => p.token && (everyone || p.name === name)).map(p => ({ ...p, ...m, ...(of ? of(p.name) : {}), ttl: 12 * 3600 })));
}

// How the Board has last week, or would once someone opens it: logged by hand or removed there counts
function finishedWeek(text, week, meta, scores) {
  const board = S.closeWeek({ players: [], weeks: [], shinyLog: [], ...JSON.parse(text || "{}") }, week, meta, scores);
  return board.weeks.find(w => S.mondayOfWeek(w) === week) || null;
}
async function check(db, now = new Date(), dry = false) {
  if (now.getHours() < FROM || now.getHours() >= TO) return console.log("Not at this hour");
  const week = S.postingWeek(now), before = S.addDays(week, -7), monday = now.getDay() === 1;
  const [kept, scores, finished] = await Promise.all([db.get("jobs/news"), db.list(`weeks/${week}/scores`),
    monday ? Promise.all([db.get(""), db.get(`weeks/${before}`), db.list(`weeks/${before}/scores`)]).then(([b, m, s]) => finishedWeek(b.fields.text, before, m.fields, s)) : null]);
  const last = kept.fields.state ? JSON.parse(kept.fields.state) : null, found = news(last, week, scores, finished, now);
  if (last && S.canon(last) === S.canon(found.next)) return console.log("Nothing new");
  const out = found.messages.length ? deliveries(found.messages, await db.list("push")) : [];
  if (dry) return console.log(`Would send ${out.length}`);
  // Noted before sending, and only by whoever gets there first: better to miss one than to send it twice
  if (!await db.put("jobs/news", { state: JSON.stringify(found.next) }, kept.at)) return console.log("Another run got there first");
  if (out.length) await db.send(out); else console.log("Noted, nobody to tell");
}

if (require.main === module) (async () => check(connect(), new Date(), !!process.env.DRY_RUN))().catch(e => { console.error(e.message || e); process.exit(1); });
module.exports = { news, passed, deliveries, finishedWeek, check };
