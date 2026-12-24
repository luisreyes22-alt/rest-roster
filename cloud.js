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

  // true, false, or null when there's no internet to ask
  async function isAllowed(user) {
    try {
      return (await F.getDoc(F.doc(db, "allowed", (user.email || "").toLowerCase()))).exists();
    } catch (e) {
      return e && e.code === "unavailable" ? null : false;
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
    const snap = await F.getDocs(pokemonOf(user.uid));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = F.writeBatch(db);
      snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
    await F.deleteDoc(weekOf(user.uid));
    await Au.deleteUser(user);
    try { await F.terminate(db); await F.clearIndexedDbPersistence(db); } catch (e) { /* fine */ }
    db = null;
    return name;
  }
  // Takes this person off the shared Board before their account goes: their reminder address, the
  // numbers they posted each week, and their name and results in the Board itself. Returns the name.
  async function forgetOnBoard(user) {
    const name = await playerName(user);
    await F.deleteDoc(pushDoc(user));
    const weeks = await F.getDocs(F.collection(db, "boards", "main", "weeks"));
    for (let i = 0; i < weeks.docs.length; i += 200) {
      const batch = F.writeBatch(db);
      weeks.docs.slice(i, i + 200).forEach(w => {
        batch.delete(F.doc(w.ref, "posted", user.uid));
        batch.delete(F.doc(w.ref, "scores", user.uid));
      });
      await batch.commit();
    }
    const text = name ? await readBoard() : null;
    if (text) {
      const next = JSON.stringify(root.Sync.removePlayer(JSON.parse(text), name));
      if (next !== text) await F.setDoc(boardDoc(), { text: next, at: F.serverTimestamp() });
    }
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
  async function readBoard() {
    const d = await F.getDoc(boardDoc());
    return d.exists() ? d.data().text : null;
  }
  function writeBoard(text, onError) {
    F.setDoc(boardDoc(), { text, at: F.serverTimestamp() }).catch(onError);
  }
  // Each listener returns its own stop, so the Board can come and go
  function listenBoard(onText, onError) {
    return F.onSnapshot(boardDoc(), d => { if (d.exists() && !d.metadata.hasPendingWrites) onText(d.data().text); }, onError);
  }
  // One week: its island and dish, who has posted, this person's own number, and (when asked)
  // everyone's numbers
  function listenBoardWeek(user, week, revealed, on, onError) {
    const stops = [
      F.onSnapshot(boardWeek(week), d => on.meta(d.exists() ? d.data() : {}), onError),
      F.onSnapshot(F.collection(boardWeek(week), "posted"), s => on.posted(s.docs.map(d => ({ uid: d.id, name: d.data().name, at: d.data().at?.toMillis?.() || Date.now() }))), onError),
      F.onSnapshot(F.doc(boardWeek(week), "scores", user.uid), d => on.mine(d.exists() ? d.data().power : null), onError),
    ];
    if (revealed) stops.push(F.onSnapshot(F.collection(boardWeek(week), "scores"),
      s => on.scores(s.docs.map(d => ({ name: d.data().name, power: d.data().power }))), onError));
    return () => stops.forEach(s => s());
  }
  function postPower(user, week, name, power, revealAt) {
    const batch = F.writeBatch(db);
    batch.set(F.doc(boardWeek(week), "scores", user.uid), { name, power, revealAt: F.Timestamp.fromDate(revealAt), at: F.serverTimestamp() });
    batch.set(F.doc(boardWeek(week), "posted", user.uid), { name, at: F.serverTimestamp() });
    return batch.commit();
  }
  function setBoardWeek(week, meta, onError) {
    F.setDoc(boardWeek(week), meta, { merge: true }).catch(onError);
  }
  const currentUser = () => (auth && auth.currentUser) || null;

  // ── Board reminders ──
  // The public half of the project's web push key (Firebase → Project settings → Cloud Messaging).
  // Public by design, like CONFIG; the private half never leaves Firebase.
  const VAPID_KEY = "BIxbgaEbejcjNykXipEpCR4x5WgI_6E646TcAW3YD7YpTW3mm4Bd0SF6NXrQuI7B1NSHh16M1-P7fpyr3-VUC5k";
  const pushDoc = user => F.doc(db, "boards", "main", "push", user.uid);
  // "on", "off", or why it can't: "no-key", "unsupported" (iPhone outside the Home Screen, old browsers), "blocked"
  async function reminderState(user) {
    if (!VAPID_KEY) return "no-key";
    if (!("Notification" in root) || !("serviceWorker" in navigator) || !("PushManager" in root)) return "unsupported";
    if (Notification.permission === "denied") return "blocked";
    const d = await F.getDoc(pushDoc(user));
    return d.exists() ? "on" : "off";
  }
  async function pushToken() {
    const M = await import(SDK + "firebase-messaging.js");
    if (!(await M.isSupported())) throw new Error("unsupported");
    return M.getToken(M.getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: await navigator.serviceWorker.ready });
  }
  // Turning it on asks the phone for permission (must come from a tap)
  async function setReminder(user, name, on) {
    if (!on) return F.deleteDoc(pushDoc(user));
    if ((await Notification.requestPermission()) !== "granted") throw new Error("blocked");
    await F.setDoc(pushDoc(user), { name, token: await pushToken(), at: F.serverTimestamp() });
  }
  // Tokens can change; keep the saved one fresh while it's on
  async function refreshReminder(user, name) {
    if (!VAPID_KEY || Notification.permission !== "granted") return;
    const d = await F.getDoc(pushDoc(user));
    if (!d.exists()) return;
    const token = await pushToken();
    if (token !== d.data().token || name !== d.data().name) await F.setDoc(pushDoc(user), { name, token, at: F.serverTimestamp() });
  }

  root.Cloud = { ready: !!CONFIG, savedUser, signIn, isAllowed, readAll, write, writeWeek, keepAccount, listen, stop, signOut, deleteAccount,
    currentUser, playerName, readBoard, writeBoard, listenBoard, listenBoardWeek, postPower, setBoardWeek,
    reminderState, setReminder, refreshReminder };
})(typeof self !== "undefined" ? self : globalThis);
