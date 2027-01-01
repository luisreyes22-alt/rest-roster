// Stands in for cloud.js in the screen tests: a signed-in made-up player and a group, with nothing leaving the page.
// What the app sends is kept in window.__sent.
(function () {
  const S = () => window.Sync, user = { uid: "u1", email: "ana@example.com" }, names = ["Ana", "Ben", "Cai"], sent = window.__sent = [];
  const soon = f => { const t = setTimeout(f, 20); return () => clearTimeout(t); }, note = (...a) => { sent.push(a); return Promise.resolve(); };
  const now = () => S().postingWeek(new Date()), powers = [9200000, 10150000, 6100000];
  const scoresOf = week => names.map((name, i) => ({ name, power: week === now() ? powers[i] : powers[i] * 2, at: Date.now(), days: { [S().boardDay(new Date())]: powers[i] } }));
  const places = Object.fromEntries(names.map((name, i) => ["u" + (i + 1), { name, island: "Cyan Beach", bonus: 20, ...(i === 1 ? { dishType: "Salads" } : {}) }]));
  const board = () => ({ players: names, shinyLog: ["Eevee", "Pichu", "Ralts", "Gastly"].map((species, i) => ({ id: "s" + i, player: names[1], species, date: "2026-12-0" + (i + 1), note: "" })).concat(JSON.parse(localStorage.getItem("test_shinies") || "[]")), shinyBaseCounts: {}, weeks: [3, 2, 1].map(k => {
    const week = S().addDays(now(), -7 * k), scores = scoresOf(week);
    return { id: "week_" + week, week, year: S().seasonOf({ week }), dateLabel: S().weekLabel(week), island: "Cyan Beach", dishType: "", winners: S().winnersOf(scores), scores: Object.fromEntries(scores.map(s => [s.name, s.power])), note: "" };
  }) });
  // `shared` is what an older version wrote for the whole group: nobody's own dish
  const shared = "Desserts & Drinks", heard = new Set();
  const hear = (tell, first = () => {}) => { const stop = soon(() => { tell(); first(); }); heard.add(tell); return () => { stop(); heard.delete(tell); }; };
  let bell = "off", saved = JSON.stringify(board());
  window.Cloud = { ready: true, currentUser: () => user, savedUser: async () => user, signIn: async () => user, signOut: async () => {}, isAllowed: async () => true,
    readAll: async () => ({ pokemon: JSON.parse(localStorage.getItem("pks_roster_v2")).map(p => ({ id: p.id, text: S().canon(p) })), week: localStorage.getItem("pks_week_v1"), fromCache: false, deleted: false }),
    listen: (u, on) => { soon(() => on([], { offline: false, saving: false })); }, stop() {}, keepAccount() {}, write: (u, set, remove, failed, ok) => ok && ok({ set, remove }), writeWeek: (u, text) => { note("week", text); },
    writePhoto: (u, monday, data) => note("photo", monday, data), addPhoto: (u, monday, data) => note("old photo", monday, data), readPhotos: async () => ({}),
    playerName: async () => "Ana", changeBoard: async change => saved = change(saved) || saved, listenBoard: () => () => {}, readPastWeeks: async () => [],
    listenBoardWeek: (u, week, all, on) => hear(() => on.meta({ places: { ...places }, dishType: shared }), () => { on.posted([]); on.mine(powers[0]); on.scores(scoresOf(week), true); }),
    listenWeekInfo: (week, on) => hear(() => on({ places: { ...places }, dishType: shared })), fillPlace: (u, week, place) => note("fill", place),
    setPlace: (u, week, place) => { note("place", place); places[u.uid] = { ...places[u.uid], ...place }; heard.forEach(f => f()); },
    shareTotals: (u, name, text) => note("totals", name, text),
    listenTotals: on => soon(() => on({ Ben: JSON.stringify({ all: 210, species: 90, rp: 3, topRp: 2400, level: 4, gold: 12, gold3: 1, shinyGold: 2, skill: 5, types: { Fire: 40, Flying: 12 } }) })),
    postPower: (u, week, name, power) => note("power", week, name, power),
    reminderState: async () => bell, refreshReminder: async () => {}, setReminder: (u, name, on) => { bell = on ? "on" : "off"; return note("bell", on); } };
})();
