// The Box in the cloud (Firebase), for people who sign in. Firebase itself (~1 MB) is loaded only
// then, so DrowsyCraft stays as quick as before for everyone else. What to send and what to take
// is decided in sync.js; this file only talks to Firebase. Plain script: window.Cloud.
(function (root) {
  "use strict";
  // The project's web settings. They're public by design (they name the project, they don't
  // unlock it): firestore.rules decides who can read and write.
  const CONFIG = {
    apiKey: "AIzaSyAsPAzOk76IYESwWt71Lk74X-oad-DPZF4",
    authDomain: "drowsycraft-eb517.firebaseapp.com",
    projectId: "drowsycraft-eb517",
    storageBucket: "drowsycraft-eb517.firebasestorage.app",
    messagingSenderId: "392035434119",
    appId: "1:392035434119:web:31bf016f56743787c74222",
  };
  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";

  let F = null, Au = null, app = null, auth = null, db = null;
  const unsubs = [];

  async function load() {
    if (!CONFIG) throw new Error("not-configured");
    if (!F) {
      const [A, auth_, store_] = await Promise.all([
        import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js")]);
      Au = auth_; F = store_;
      app = A.getApps().length ? A.getApp() : A.initializeApp(CONFIG);
      auth = Au.getAuth(app);
    }
    if (!db) {
      // Kept on the device too, so edits made without internet go up when it's back
      try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
      catch (e) { db = F.getFirestore(app); }
    }
  }

  // Document names can't hold every character a Pokémon's id may have
  const key = id => encodeURIComponent(id).replace(/\./g, "%2E");
  const pokemonOf = uid => F.collection(db, "users", uid, "pokemon");
  const weekOf = uid => F.doc(db, "users", uid, "settings", "week");

  // The person signed in on this device last time, once Firebase has had a look (null if none)
  async function savedUser() {
    await load();
    await auth.authStateReady();
    return auth.currentUser;
  }

  async function signIn() {
    await load();
    const provider = new Au.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return (await Au.signInWithPopup(auth, provider)).user;
  }

  // true, false, or null when there's no answer to trust: no internet, or Firebase failing for a while
  async function isAllowed(user) {
    try {
      const d = await F.getDoc(F.doc(db, "allowed", (user.email || "").toLowerCase()));
      return d.exists() || (d.metadata.fromCache ? null : false);
    } catch (e) {
      return e && e.code === "permission-denied" ? false : null;
    }
  }

  // week: its text, null if the account has none, undefined if it couldn't be read.
  // fromCache: no server answered, so an empty list doesn't mean the account is empty.
  // deleted: another device started deleting the cloud copy.
  async function readAll(user) {
    const snap = await F.getDocs(pokemonOf(user.uid));
    const week = await F.getDoc(weekOf(user.uid)).catch(() => undefined);
    return {
      pokemon: snap.docs.map(d => ({ id: d.data().id, text: d.data().text })).filter(p => p.id && p.text),
      week: week && (week.exists() ? week.data().text ?? null : null),
      fromCache: snap.metadata.fromCache,
      deleted: !!(week && week.exists() && week.data().deleted),
    };
  }

  // Not awaited: without internet, Firebase keeps them on the device and sends them later.
  // onSaved({set, remove}) comes once the account really has them.
  function write(user, set, remove, onError, onSaved) {
    const ops = set.map(s => ["set", s]).concat(remove.map(id => ["delete", id]));
    for (let i = 0; i < ops.length; i += 400) {
      const batch = F.writeBatch(db);
      const some = ops.slice(i, i + 400);
      for (const [kind, v] of some) {
        if (kind === "set") batch.set(F.doc(pokemonOf(user.uid), key(v.id)), { id: v.id, text: v.text, at: F.serverTimestamp() });
        else batch.delete(F.doc(pokemonOf(user.uid), key(v)));
      }
      batch.commit().then(() => onSaved && onSaved({ set: some.filter(o => o[0] === "set").map(o => o[1]), remove: some.filter(o => o[0] === "delete").map(o => o[1]) }))
        .catch(onError);
    }
  }
  function writeWeek(user, text, onError) {
    F.setDoc(weekOf(user.uid), { text, at: F.serverTimestamp() }).catch(onError);
  }

  // ── A photo of each week (photos.js) ── private like the Box: users/{uid}/weeks/{monday}
  const photosOf = uid => F.collection(db, "users", uid, "weeks");
  function writePhoto(user, monday, data) {
    return F.setDoc(F.doc(photosOf(user.uid), monday), { ...data, at: F.serverTimestamp() }, { merge: true });
  }
  // A finished week this device still had: what the account already has of it stays. Needs internet
  function addPhoto(user, monday, data) {
    const ref = F.doc(photosOf(user.uid), monday);
    return F.runTransaction(db, async t => { if (!(await t.get(ref)).exists()) t.set(ref, { ...data, at: F.serverTimestamp() }); });
  }
  async function readPhotos(user) {
    const found = (await F.getDocsFromServer(photosOf(user.uid))).docs.map(d => [d.id, root.Photos.unpack(d.data())]);
    return Object.fromEntries(found.filter(([, photo]) => photo));
  }

  // An account whose deletion never finished is used again
  function keepAccount(user, onError) {
    F.setDoc(weekOf(user.uid), { deleted: F.deleteField() }, { merge: true }).catch(onError);
  }

  // onPokemon(changes, {offline, saving}) with changes from other devices; onWeek(text);
  // onDeleted() when another device starts deleting the cloud copy
  function listen(user, onPokemon, onWeek, onDeleted, onError) {
    stop();
    unsubs.push(F.onSnapshot(pokemonOf(user.uid), { includeMetadataChanges: true }, snap => {
      const changes = snap.docChanges()
        .filter(c => !c.doc.metadata.hasPendingWrites)
        .map(c => ({ type: c.type, id: c.doc.data().id, text: c.doc.data().text }))
        .filter(c => c.id);
      onPokemon(changes, { offline: snap.metadata.fromCache, saving: snap.metadata.hasPendingWrites });
    }, onError));
    unsubs.push(F.onSnapshot(weekOf(user.uid), d => {
      if (!d.exists() || d.metadata.hasPendingWrites) return;
      if (d.data().deleted) onDeleted();
      else if (d.data().text) onWeek(d.data().text);
    }, onError));
  }
  function stop() { while (unsubs.length) unsubs.pop()(); }

  // Leaves the Box on this device; forgets the account's copy kept here
  async function signOut() {
    stop();
    if (!auth) return;
    if (auth.currentUser) await forgetReminder(auth.currentUser);
    await Au.signOut(auth);
    try { await F.terminate(db); await F.clearIndexedDbPersistence(db); } catch (e) { /* another tab still has it */ }
    db = null;
  }

  // Everything that can say no comes first: Google asks to sign in again (it only lets a recent
  // sign-in delete the account) and the server has to answer. onStart() marks the point of no return.
  async function deleteAccount(user, onStart) {
    const signedInAt = Date.parse((await user.getIdTokenResult()).authTime);
    if (!(Date.now() - signedInAt < 3 * 60000)) await Au.reauthenticateWithPopup(user, new Au.GoogleAuthProvider());
    await F.getDocFromServer(weekOf(user.uid));
    onStart();
    stop();
    // Tells the other devices this is a deletion, so they keep their Box
    await F.setDoc(weekOf(user.uid), { deleted: true }, { merge: true });
    const name = await forgetOnBoard(user);
    const docs = [...(await F.getDocs(pokemonOf(user.uid))).docs, ...(await F.getDocs(photosOf(user.uid))).docs];
    for (let i = 0; i < docs.length; i += 400) {
      const batch = F.writeBatch(db);
      docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
    await F.deleteDoc(weekOf(user.uid));
    await Au.deleteUser(user);
    try { await F.terminate(db); await F.clearIndexedDbPersistence(db); } catch (e) { /* fine */ }
    db = null;
    return name;
  }
  // Takes this person off the shared Board before their account goes: their reminder address, the
  // numbers and islands they posted each week, and their name and results in the Board itself. Returns the name.
  async function forgetOnBoard(user) {
    const name = await playerName(user), S = root.Sync;
    await F.deleteDoc(pushDoc(user));
    keepToken(null);
    if (!name) return null; // without a name they were never on the Board, and can't read it
    // Weeks nobody chose an island for weren't listed before v89, so the last ones go in by date too
    const listed = (await F.getDocs(F.collection(db, "boards", "main", "weeks"))).docs, weeks = new Set(listed.map(d => d.id));
    const placed = new Set(listed.filter(d => d.data().places?.[user.uid]).map(d => d.id));
    for (let i = 0; i < 26; i++) weeks.add(S.addDays(S.postingWeek(), -7 * i));
    const ids = [...weeks];
    for (let i = 0; i < ids.length; i += 150) {
      const batch = F.writeBatch(db);
      ids.slice(i, i + 150).forEach(w => {
        batch.delete(F.doc(boardWeek(w), "posted", user.uid));
        batch.delete(F.doc(boardWeek(w), "scores", user.uid));
        if (placed.has(w)) batch.set(boardWeek(w), { places: { [user.uid]: F.deleteField() } }, { merge: true });
      });
      await batch.commit();
    }
    await F.setDoc(totalsDoc(), { totals: { [user.uid]: F.deleteField() } }, { merge: true });
    await changeBoard(text => text && JSON.stringify(S.removePlayer(JSON.parse(text), name)));
    return name;
  }

  // ── The shared Board (boards/main) ──
  const boardDoc = () => F.doc(db, "boards", "main");
  const boardWeek = week => F.doc(db, "boards", "main", "weeks", week);
  // The name this person plays under, from their "allowed" document (null if it has none)
  async function playerName(user) {
    const d = await F.getDoc(F.doc(db, "allowed", (user.email || "").toLowerCase()));
    return d.exists() && typeof d.data().name === "string" ? d.data().name.trim() || null : null;
  }
  // The Board is one text, so it's only written on top of what the server has at that moment: change(text)
  // gets it (null if there's none) and returns the new one, or null to leave it. It's asked again if someone
  // writes in between. Needs internet: nothing waits on the device to be sent later. Returns the text that stays.
  function changeBoard(change) {
    return F.runTransaction(db, async t => {
      const d = await t.get(boardDoc()), text = d.exists() ? d.data().text : null, next = change(text);
      if (!next || next === text) return text;
      t.set(boardDoc(), { text: next, at: F.serverTimestamp() });
      return next;
    });
  }
  // Each listener returns its own stop, so the Board can come and go
  function listenBoard(onText, onError) {
    // Not what this device remembers, which may be older than what it already has
    return F.onSnapshot(boardDoc(), { includeMetadataChanges: true }, d => { if (d.exists() && !d.metadata.fromCache && !d.metadata.hasPendingWrites) onText(d.data().text); }, onError);
  }
  // ── Medals ── what each one's Box adds up to (medals.js), as text: {totals: {uid: {name, text}}}. It sits beside the weeks, under a
  // name no week has, because firestore.rules already lets the group read and write there
  const totalsDoc = () => boardWeek("totals");
  const shareTotals = (user, name, text) => F.setDoc(totalsDoc(), { totals: { [user.uid]: { name, text } } }, { merge: true });
  // onTotals({name: text})
  function listenTotals(onTotals, onError) {
    return F.onSnapshot(totalsDoc(), d => onTotals(Object.fromEntries(Object.values((d.exists() && d.data().totals) || {}).filter(t => t && t.name).map(t => [t.name, t.text]))), onError);
  }
  // One week: everyone's island and dish, who has posted, this person's own number, and (when asked)
  // everyone's numbers: on.scores(list, sure), sure being that they came from the server just now and not
  // from what this device remembers
  function listenBoardWeek(user, week, revealed, on, onError) {
    const stops = [
      F.onSnapshot(boardWeek(week), d => on.meta(d.exists() ? d.data() : {}), onError),
      F.onSnapshot(F.collection(boardWeek(week), "posted"), s => on.posted(s.docs.map(d => ({ uid: d.id, name: d.data().name, at: d.data().at?.toMillis?.() || Date.now() }))), onError),
      F.onSnapshot(F.doc(boardWeek(week), "scores", user.uid), d => on.mine(d.exists() ? d.data().power : null), onError),
    ];
    if (revealed) stops.push(F.onSnapshot(F.collection(boardWeek(week), "scores"), { includeMetadataChanges: true },
      s => on.scores(s.docs.map(d => ({ name: d.data().name, power: d.data().power, at: d.data().at?.toMillis?.() || Date.now(), days: d.data().days || {} })), !s.metadata.fromCache && !s.metadata.hasPendingWrites), onError));
    return () => stops.forEach(s => s());
  }
  // Finished weeks as the server has them: [{week, meta, scores}]
  function readPastWeeks(weeks) {
    return Promise.all(weeks.map(async week => {
      const [meta, scores] = await Promise.all([F.getDocFromServer(boardWeek(week)), F.getDocsFromServer(F.collection(boardWeek(week), "scores"))]);
      return { week, meta: meta.exists() ? meta.data() : {}, scores: scores.docs.map(d => ({ name: d.data().name, power: d.data().power })) };
    }));
  }
  // Each day keeps its last number, for the pace; merging leaves the other days as they were
  function postPower(user, week, name, power, revealAt) {
    const batch = F.writeBatch(db), day = window.Sync.boardDay(new Date());
    batch.set(F.doc(boardWeek(week), "scores", user.uid), { name, power, revealAt: F.Timestamp.fromDate(revealAt), at: F.serverTimestamp(), days: { [day]: power } }, { merge: true });
    batch.set(F.doc(boardWeek(week), "posted", user.uid), { name, at: F.serverTimestamp() });
    batch.set(boardWeek(week), {}, { merge: true }); // so the week is listed even if nobody chose its island
    return batch.commit();
  }
  // Everyone's island and dish that week, as the server has them
  function listenWeekInfo(week, onInfo, onError) {
    return F.onSnapshot(boardWeek(week), { includeMetadataChanges: true },
      d => { if (!d.metadata.fromCache && !d.metadata.hasPendingWrites) onInfo(d.exists() ? d.data() : {}); }, onError);
  }
  // Fills in this person's island if they haven't chosen it yet. Needs internet, so it can't change what they
  // chose meanwhile on another device. place: {name, island, bonus}
  function fillPlace(user, week, place) {
    return F.runTransaction(db, async t => {
      const d = await t.get(boardWeek(week)), has = d.exists() ? d.data() : {};
      if (place.island && !has.places?.[user.uid]?.island) t.set(boardWeek(week), { places: { [user.uid]: place } }, { merge: true });
    });
  }
  // This person's part of that week, for everyone to see: {name, island, bonus} or {name, dishType}. Only what it
  // brings is written: the rest of theirs, and everyone else's, stays
  function setPlace(user, week, place, onError) {
    F.setDoc(boardWeek(week), { places: { [user.uid]: place } }, { merge: true }).catch(onError);
  }
  const currentUser = () => (auth && auth.currentUser) || null;

  // ── Board reminders ──
  // The public half of the project's web push key (Firebase → Project settings → Cloud Messaging).
  // Public by design, like CONFIG; the private half never leaves Firebase.
  const VAPID_KEY = "BIxbgaEbejcjNykXipEpCR4x5WgI_6E646TcAW3YD7YpTW3mm4Bd0SF6NXrQuI7B1NSHh16M1-P7fpyr3-VUC5k";
  const pushDoc = user => F.doc(db, "boards", "main", "push", user.uid);
  // push/{uid} = {name, tokens: one per device with the reminder on}. Before v89 it was a single `token`,
  // which stays until the device it belongs to opens the Board. This device's own is kept here too.
  const TOKEN_KEY = "pks_push_token";
  const keptToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } };
  const keepToken = t => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* blocked */ } };
  const granted = () => "Notification" in root && Notification.permission === "granted";
  const tokensOf = d => d.exists() ? [...new Set([...(d.data().tokens || []), d.data().token].filter(Boolean))] : [];
  // Saves the list with `without` taken out and `add` put in; nothing is kept once no device is left
  async function saveTokens(user, d, name, without, add) {
    const data = d.exists() ? d.data() : {}, old = data.token && data.token !== without && data.token !== add ? data.token : null;
    const tokens = [...new Set([...(data.tokens || []).filter(t => t !== without), add].filter(Boolean))];
    if (!tokens.length && !old) return F.deleteDoc(pushDoc(user));
    await F.setDoc(pushDoc(user), { name: name || data.name || "", tokens, ...(old ? { token: old } : {}), at: F.serverTimestamp() });
  }
  // "on" or "off" on this device, or why it can't: "no-key", "unsupported" (iPhone outside the Home Screen, old browsers), "blocked"
  async function reminderState(user) {
    if (!VAPID_KEY) return "no-key";
    if (!("Notification" in root) || !("serviceWorker" in navigator) || !("PushManager" in root)) return "unsupported";
    if (Notification.permission === "denied") return "blocked";
    const tokens = tokensOf(await F.getDoc(pushDoc(user)));
    if (!tokens.length || !granted()) return "off";
    return tokens.includes(keptToken() || await pushToken()) ? "on" : "off";
  }
  async function pushToken() {
    const M = await import(SDK + "firebase-messaging.js");
    if (!(await M.isSupported())) throw new Error("unsupported");
    return M.getToken(M.getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: await navigator.serviceWorker.ready });
  }
  // Turning it on asks the phone for permission (must come from a tap). Only for this device.
  async function setReminder(user, name, on) {
    if (on && (await Notification.requestPermission()) !== "granted") throw new Error("blocked");
    const token = on ? await pushToken() : keptToken() || (granted() ? await pushToken() : null);
    await saveTokens(user, await F.getDoc(pushDoc(user)), name, token, on ? token : null);
    keepToken(on ? token : null);
  }
  // Tokens can change; keep this device's fresh while it's on here
  async function refreshReminder(user, name) {
    if (!VAPID_KEY || !granted()) return;
    const d = await F.getDoc(pushDoc(user)), tokens = tokensOf(d), before = keptToken();
    if (!tokens.length) return;
    const token = await pushToken();
    if (!tokens.includes(before) && !tokens.includes(token)) return; // it's on somewhere else, not here
    if (before && before !== token || !(d.data().tokens || []).includes(token) || name !== d.data().name) await saveTokens(user, d, name, before || token, token);
    keepToken(token);
  }
  // Signing out: this device stops getting them. It waits a few seconds for the server at most; without
  // internet the browser drops its address anyway, and the reminder forgets an address that fails.
  async function forgetReminder(user) {
    if (!granted()) return keepToken(null);
    const late = new Promise(ok => setTimeout(ok, 4000));
    const off = async () => { if (tokensOf(await F.getDoc(pushDoc(user))).length) await setReminder(user, null, false); };
    const drop = async () => { const r = await navigator.serviceWorker.getRegistration(), s = r && await r.pushManager.getSubscription(); if (s) await s.unsubscribe(); };
    await Promise.race([off().catch(() => {}), late]);
    await Promise.race([drop().catch(() => {}), late]);
    keepToken(null);
  }

  root.Cloud = { ready: !!CONFIG, savedUser, signIn, isAllowed, readAll, write, writeWeek, writePhoto, addPhoto, readPhotos, keepAccount, listen, stop, signOut, deleteAccount,
    currentUser, playerName, changeBoard, listenBoard, listenBoardWeek, readPastWeeks, postPower, listenWeekInfo, fillPlace, setPlace, shareTotals, listenTotals,
    reminderState, setReminder, refreshReminder };
})(typeof self !== "undefined" ? self : globalThis);
