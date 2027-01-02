const { useState, useEffect, useRef } = React;

// Pure scoring/team-building formulas live in formulas.js (loaded as a plain <script>
// before this file - see index.html) so they can be covered by node --test without a
// build step. This app only wires them to GAME/UI; never redefine them here.
const { SLOT_LEVELS, isSubskillLocked,
  freqToSecs, rankProduction } = window.Formulas;
// What a Pokémon produces now, or at a level with its main skill maxed (Compare and Roster
// share this). Cached per entry: sorting ~500 Pokémon asks for each one many times, and
// roster edits always create new objects.
const POTENTIAL_LEVEL = 60;
const powerCache = { now: new WeakMap(), [POTENTIAL_LEVEL]: new WeakMap() };
function powerOf(p, target = "now") {
  const cache = powerCache[target];
  if (!cache.has(p)) {
    if (!GAME) return rankProduction([p], target)[0].power;
    cache.set(p, rankProduction([p], target)[0].power);
  }
  return cache.get(p);
}
const VIEWS = { HOME:"home", ADD:"add", COMPARE:"compare", ROSTER:"roster", MISSING:"missing", TEAM:"team", BOARD:"board", SEEDS:"seeds", NAP:"nap", EVENTS:"events", PLAN:"plan", GO:"go", DISHES:"dishes", SETTINGS:"settings" };
// What the browser tab says on each screen (Home keeps the full name)
const SCREEN_TITLES = { roster:"Box", add:"Add Pokémon", team:"Dream Team", missing:"Missing", compare:"Compare", seeds:"Seeds & Mints", nap:"Nap Island", events:"Events", board:"Board", plan:"Island plan", go:"Who can go", dishes:"Dishes", settings:"Settings" };

// Region boundaries by National Pokédex number. Regional forms (Alolan/Paldean/etc.) keep
// their base species' dex number in gameData, so they naturally sit with their home region.
const REGIONS = [
  { name: "Kanto",  min: 1,   max: 151 },
  { name: "Johto",  min: 152, max: 251 },
  { name: "Hoenn",  min: 252, max: 386 },
  { name: "Sinnoh", min: 387, max: 493 },
  { name: "Unova",  min: 494, max: 649 },
  { name: "Kalos",  min: 650, max: 721 },
  { name: "Alola",  min: 722, max: 809 },
  { name: "Galar",  min: 810, max: 905 },
  { name: "Paldea", min: 906, max: 99999 },
];
function viewFromAddress() {
  if (window.location.hash === "#matchpoint") { store.set(MATCH_ON, "1"); return VIEWS.BOARD; } // turns the trial on, on this device
  if (!window.location.hash) return VIEWS.BOARD; // the app opens on the Board; App() sends whoever has none to Home
  return knownView(window.location.hash.slice(1));
}
// Old links and history can name a screen that's gone: the Pokédex is now What you're missing
function knownView(v) {
  if (v === "pokedex") return VIEWS.MISSING;
  return Object.values(VIEWS).includes(v) ? v : VIEWS.HOME;
}
function regionFor(dexNo) {
  return REGIONS.find(r => dexNo >= r.min && dexNo <= r.max)?.name || "Other";
}

// ── Scanner connection ───────────────────────────────────────────────────────
// Talks to DrowsyCraft Scanner when it's running on this same computer (scripts/scan).
// Always POST, so the service worker never caches a reply.
const CAN_SCAN = /Windows NT/.test(navigator.userAgent);
async function askScanner(call, body, timeout = 5000) {
  const r = await fetch("http://127.0.0.1:5180/app/" + call, {method:"POST", body:JSON.stringify(body || {}), signal:AbortSignal.timeout(timeout)});
  if (!r.ok) throw new Error("scanner " + r.status);
  return r.json();
}

// ── Global game data (loaded async) ──────────────────────────────────────────
let GAME = null;
let SPRITE_IDS = null;
const SPECIALTY_COLOR = { Berries:"var(--specialty-berries)", Ingredients:"var(--specialty-ingredients)", Skills:"var(--specialty-skills)", All:"var(--specialty-all)" };
function spriteUrl(species, isShiny) {
  const id = SPRITE_IDS?.[species];
  if (!id) return null;
  const shinyPart = isShiny ? "shiny/" : "";
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/${shinyPart}${id}.png`;
}

let _idCounter = 0;
const makeId = n => `${n}_${Date.now()}_${++_idCounter}`;

// ── UI atoms ──────────────────────────────────────────────────────────────────
// Our own Poké-themed icons, in the same single-color style as the Phosphor ones.
function Ball({x, y, r}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 10})`}>
      <path d="M-9.9-1.4A10 10 0 0 1 9.9-1.4H4.4A4.6 4.6 0 0 0-4.4-1.4Z"/>
      <path d="M-9.9 1.4A10 10 0 0 0 9.9 1.4H4.4A4.6 4.6 0 0 1-4.4 1.4Z" opacity=".55"/>
      <circle r="2.7"/>
    </g>
  );
}
const POKE_ICONS = {
  // Poké Ball with a plus
  "poke-add": <g><Ball x={9.5} y={14.5} r={9}/><circle cx="18" cy="6" r="6.6" fill="var(--icon-bg, var(--surface))"/><path d="M16.7 1h2.6v3.7H23v2.6h-3.7V11h-2.6V7.3H13V4.7h3.7z"/></g>,
  // Two Poké Balls facing off
  "poke-compare": <g><Ball x={5.6} y={17} r={5.4}/><Ball x={18.4} y={7} r={5.4}/><path d="M11 1 3.5 9.2h3.6L5.6 13l7.2-7.6H9.2zM18.4 11.6 11.2 19h3.5L13 23l7.6-8.4h-3.6z" opacity=".85" transform="translate(0 -.4)"/></g>,
  // A little house with a Poké Ball window
  "poke-home": <g><path d="M10.700 2.200a2 2 0 0 1 2.600 0l9 7.700a1.500 1.500 0 0 1-1 2.600H20V20a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 20v-7.500H2.700a1.500 1.500 0 0 1-1-2.600z"/><circle cx="12" cy="13.600" r="5" fill="var(--icon-bg, var(--surface))"/><Ball x={12} y={13.600} r={4.200}/></g>,
  // A party list
  "poke-roster": <g><Ball x={5} y={4.6} r={3.6}/><Ball x={5} y={12} r={3.6}/><Ball x={5} y={19.4} r={3.6}/><rect x="11" y="3.1" width="12" height="3" rx="1.5"/><rect x="11" y="10.5" width="12" height="3" rx="1.5"/><rect x="11" y="17.9" width="12" height="3" rx="1.5"/></g>,
  // A Poké Ball under a magnifying glass
  "poke-search": <g><path fillRule="evenodd" d="M10 1a9 9 0 0 1 7.300 14.200l5 5a1.500 1.500 0 0 1-2.100 2.100l-5-5A9 9 0 1 1 10 1zm0 2.400a6.600 6.600 0 1 0 0 13.200 6.600 6.600 0 0 0 0-13.200z"/><Ball x={10} y={10} r={5}/></g>,
  // A Poké Ball asleep in the moon
  "poke-dream": <g><path d="M11.500 1.500A10.700 10.700 0 1 0 22.600 14.600 8.700 8.700 0 0 1 11.500 1.500z"/><Ball x={17} y={8} r={5.800}/></g>,
  // A dragon's face, for its type: Phosphor has none
  "dragon": <path fillRule="evenodd" d="M4.500 1.500 9.600 6.600h4.800l5.100-5.100-.3 7.300 2.300 3.700-4.700 2-1.500 6.500L12 23l-3.300-2-1.500-6.500-4.700-2 2.300-3.700zM7.600 10.400l1 2.400 2.500.4zM16.400 10.400l-1 2.400-2.500.4z"/>,
  // A wrapped candy: Phosphor has none
  "candy": <g><circle cx="12" cy="12" r="5.600"/><path d="M7.200 7.800 2.300 6.200a.9.900 0 0 0-1.100 1.200L2.600 11 .9 13.700a.9.900 0 0 0 .8 1.400l4.600.2A7 7 0 0 1 7.200 7.800zM16.800 16.200l4.900 1.600a.9.900 0 0 0 1.100-1.200L21.400 13l1.700-2.700a.9.900 0 0 0-.8-1.400l-4.600-.2a7 7 0 0 1-.9 7.500z"/></g>,
  // Drawn as a line: filled in, a small one looks like a dot
  "search": <path d="M10.500 2a8.500 8.500 0 0 1 6.700 13.700l4.400 4.400a1.400 1.400 0 0 1-2 2l-4.400-4.400A8.500 8.500 0 1 1 10.500 2zm0 2.800a5.700 5.700 0 1 0 0 11.400 5.700 5.700 0 0 0 0-11.400z" fillRule="evenodd"/>,
  // Trophy with a Poké Ball
  "poke-trophy": <g><path fillRule="evenodd" d="M5.500 1.500h13v2H22v3a5 5 0 0 1-4.300 5 6.500 6.500 0 0 1-4.200 3.300v3.700H17a1 1 0 0 1 1 1v3H6v-3a1 1 0 0 1 1-1h3.500v-3.700a6.500 6.500 0 0 1-4.200-3.300A5 5 0 0 1 2 6.500v-3h3.500zm-1.700 3.700v1.300a3.200 3.200 0 0 0 1.700 2.800V5.200zm16.400 0h-1.700v4.100a3.200 3.200 0 0 0 1.700-2.800z"/><circle cx="12" cy="7.600" r="4.900" fill="var(--icon-bg, var(--surface))"/><Ball x={12} y={7.600} r={4.200}/></g>,
};

// Opens the game on Android, or its App Store page on iPhone (it has no link that opens it there).
// Nothing on a computer, where the game can't run.
const GAME_LINK = (() => {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return {href: "intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=jp.pokemon.pokemonsleep;S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Djp.pokemon.pokemonsleep;end", label: "Open Pokémon Sleep"};
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return {href: "https://apps.apple.com/app/id1579464667", label: "Pokémon Sleep in the App Store"};
  // On a computer the game can't run, so Home shows no button for it
  return null;
})();

function Icon({name, size, style}) {
  if (POKE_ICONS[name]) return <svg viewBox="0 0 24 24" width={size||16} height={size||16} fill="currentColor" aria-hidden="true" style={{flexShrink:0,...style}}>{POKE_ICONS[name]}</svg>;
  return <i className={`ph-fill ph-${name}`} style={{fontSize:size||16,lineHeight:1,...style}} aria-hidden="true"/>;
}

// Snorlax's rank as the game counts it: a ball per tier (Poké, Great, Ultra, Master) and its number. Our own drawings.
function RankBall({kind, size}) {
  const mark = {
    Great: <path d="M3.2 6.600 7.400 9.600 9.700 3.300A9.200 9.200 0 0 0 3.200 6.600zM20.800 6.600 16.600 9.600 14.300 3.300A9.200 9.200 0 0 1 20.800 6.600z" fill="var(--ball-red)"/>,
    Ultra: <path d="M6.200 4.700 9 3.300V11H6.200zM17.800 4.700 15 3.300V11H17.800z" fill="var(--ball-yellow)"/>,
    Master: <g><circle cx="6.300" cy="7.600" r="2.300" fill="var(--ball-pink)"/><circle cx="17.700" cy="7.600" r="2.300" fill="var(--ball-pink)"/><path d="M9.700 8.500V4.700L12 7l2.300-2.300v3.800" fill="none" stroke="var(--ball-white)" strokeWidth="1.300"/></g>,
  }[kind];
  return (
    <svg viewBox="0 0 24 24" width={size || 20} height={size || 20} aria-hidden="true" style={{flexShrink:0}}>
      <circle cx="12" cy="12" r="10" fill="var(--ball-white)"/>
      <path d="M2 12a10 10 0 0 1 20 0z" fill={`var(--ball-${{Basic: "red", Great: "blue", Ultra: "black", Master: "purple"}[kind]})`}/>
      {mark}
      <path d="M2 12h20" stroke="var(--ball-line)" strokeWidth="1.800"/>
      <circle cx="12" cy="12" r="10" fill="none" stroke="var(--ball-line)" strokeWidth="1.400"/>
      <circle cx="12" cy="12" r="3" fill="var(--ball-white)" stroke="var(--ball-line)" strokeWidth="1.600"/>
    </svg>
  );
}
// short: only the ball and its number, where a name doesn't fit. Nothing without an island or a number.
const rankOn = (island, power) => window.Sync.rankOf(GAME?.islands?.[island]?.ranks, power);
function Rank({island, power, short}) {
  const r = rankOn(island, power);
  return r && (
    <span className="rank" title={r.name} {...(short ? {role: "img", "aria-label": r.name} : {})}>
      <RankBall kind={r.kind} size={short ? 18 : 20}/>{short ? r.number : r.name}
    </span>
  );
}

// Event forms (Holiday, Halloween, Captain) share their regular picture, so they get their own background
const isEventForm = species => /\((Holiday|Halloween|Captain)\)/.test(species || "");

function PokemonSprite({species, size, isShiny}) {
  const [broken, setBroken] = useState(false), [loaded, setLoaded] = useState(false);
  const url = spriteUrl(species, isShiny);
  const s = size || 40;
  if (!url || broken) {
    return (
      <div style={{width:s,height:s,borderRadius:"50%",background:"var(--surface-alt)",
        border:"1px solid var(--border)",display:"flex",alignItems:"center",justifyContent:"center",
        flexShrink:0,fontSize:s*0.4,fontWeight:700,color:"var(--text-muted)",position:"relative"}}>
        {species?.[0] || "?"}
        {isShiny && <Icon name="sparkle" size={s*0.32} style={{position:"absolute",top:-2,right:-2,color:"var(--gold-icon)"}}/>}
      </div>
    );
  }
  return (
    <div className={isEventForm(species) ? "event-form" : undefined} title={isEventForm(species) ? "Event Pokémon" : undefined}
      style={{width:s,height:s,borderRadius:"50%",background:"var(--behind-mon)",
      border:isShiny?"2px solid var(--gold-line)":"none",flexShrink:0,position:"relative"}}>
      {!loaded && <span aria-hidden="true" style={{position:"absolute",inset:0,display:"grid",placeItems:"center",fontSize:s*0.4,fontWeight:700,color:"var(--text-primary)"}}>{species?.[0]}</span>}
      <img src={url} alt="" loading="lazy" decoding="async" onError={()=>setBroken(true)} onLoad={e=>{ const img = e.currentTarget; (img.decode ? img.decode() : Promise.resolve()).catch(()=>{}).then(()=>setLoaded(true)); }}
        style={{position:"relative",width:"100%",height:"100%",objectFit:"contain",borderRadius:"50%",display:"block"}}/>
      {isShiny && <Icon name="sparkle" size={Math.max(14, s*0.32)} style={{position:"absolute",top:-5,right:-5,color:"var(--gold-line)",
        filter:"drop-shadow(0 0 1px var(--on-gold))"}}/>}
    </div>
  );
}

// Sub skills look like the game's: gold, blue or white, with a tag while locked
function SubskillChip({name, locked}) {
  const kind = GAME?.subskills?.[name]?.rarity || "white";
  return (
    <div className={`sub ${kind}${locked ? " locked" : ""}`}>
      <b>{name}</b>
    </div>
  );
}

function RadarBar({label, value, max, color}) {
  return (
    <div style={{marginBottom:10}}>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:3,fontSize:14,fontWeight:700}}>
        <span>{label}</span>
        <span style={{color}}>{value.toLocaleString()}</span>
      </div>
      <div style={{height:8,background:"var(--surface-alt)",borderRadius:8}}>
        <div style={{height:"100%",width:`${Math.min(100,(value/max)*100)}%`,background:color,borderRadius:8}}/>
      </div>
    </div>
  );
}

// Title of a screen. onBack adds the way back, for screens that aren't in the menu.
// A link to another screen: a plain click stays in the app; Ctrl, Shift or middle click opens it in a new tab
function ScreenLink({to, onGo, children, ...rest}) {
  return (
    <a href={"#" + to} {...rest} onClick={e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return; e.preventDefault(); onGo(to); }}>
      {children}
    </a>
  );
}

// The owner's drawings, one for each screen that isn't in the phone's bar, all in menu-art.webp: three to a row, in this order
const SCREEN_ART = ["events", "plan", "dishes", "missing", "compare", "seeds", "go", "nap", "settings"];
const hasArt = view => SCREEN_ART.includes(view);
function ScreenArt({of}) {
  const at = SCREEN_ART.indexOf(of);
  return <i className="screen-art" aria-hidden="true" style={{backgroundPosition: `${at % 3 * 50}% ${Math.floor(at / 3) * 50}%`}}/>;
}
// The owner's drawings for both bars, all in bar-art.webp: in this order, by day above and at night below
const BAR_ART = ["home", "roster", "add", "team", "board", "sound", "theme", "more"];
const BarArt = ({of, off}) => <i className="bar-art" aria-hidden="true" data-off={off || undefined} style={{backgroundPositionX: `${BAR_ART.indexOf(of) / (BAR_ART.length - 1) * 100}%`}}/>;
// inner: a page the sidebar doesn't list, so a computer needs its Back too. art: the screen whose drawing goes beside the title
function PageHead({title, children, onBack, inner, right, art}) {
  return (
    <div className="page-head" data-art={art}>
      {onBack && <button className="back" data-inner={inner || undefined} onClick={onBack}><Icon name="caret-left" size={16}/> Back</button>}
      <div style={{flex:1,minWidth:0}}>
        <h1 className="display">{title}</h1>
        {children && <div className="hint" style={{fontSize:14}}>{children}</div>}
      </div>
      {right}
      {art && <ScreenArt of={art}/>}
    </div>
  );
}

// ── Saved data ───────────────────────────────────────────────────────────────
// Storage can be full, blocked or damaged: nothing here may throw. The rules are in safedata.js.
const ROSTER_KEY = "pks_roster_v2", BOARD_KEY = "pks_board_v1";
const DAMAGED = { [ROSTER_KEY]: "pks_roster_damaged", [BOARD_KEY]: "pks_board_damaged" }; // what couldn't be read, kept as it was
const RESTORE_KEY = "pks_roster_restore"; // {at, list}: the roster as it opened on the last day it was used
const CHANGED_KEY = "pks_roster_changed", BACKUP_KEY = "pks_backup"; // when it last changed; {at, snoozedUntil}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  json(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* blocked */ } },
};

function openRoster() {
  const text = store.get(ROSTER_KEY);
  const { list, damaged } = window.SafeData.readRoster(text);
  if (damaged) store.set(DAMAGED[ROSTER_KEY], text);
  // While something is still to be brought back, the good copy stays as it is
  else if (list.length && store.get(DAMAGED[ROSTER_KEY]) === null && window.SafeData.needsRestorePoint(store.json(RESTORE_KEY), Date.now())) store.set(RESTORE_KEY, JSON.stringify({at: Date.now(), list}));
  return list;
}

function readBoard(text) {
  try { return window.SafeData.cleanBoard(JSON.parse(text), EMPTY_BOARD); } catch { return null; }
}
function openBoard() {
  const text = store.get(BOARD_KEY);
  if (text === null) return EMPTY_BOARD;
  const board = readBoard(text);
  if (!board) store.set(DAMAGED[BOARD_KEY], text);
  return board || EMPTY_BOARD;
}

// Saves a value whenever it changes and takes in changes made in another tab.
// Returns whether the last save failed.
function useSaved(key, value, setValue, read) {
  const [failed, setFailed] = useState(false);
  const last = useRef();
  if (last.current === undefined) last.current = store.get(key);
  const opening = useRef(true);
  useEffect(() => {
    // What was just read isn't written back: if it was damaged, the original must survive
    if (opening.current) { opening.current = false; return; }
    const text = JSON.stringify(value);
    if (text === last.current) return;
    let ok = store.set(key, text);
    if (!ok) { store.remove(RESTORE_KEY); ok = store.set(key, text); } // the restore point can make room
    if (ok) last.current = text;
    setFailed(!ok);
  }, [value]);
  useEffect(() => {
    const pull = () => {
      const text = store.get(key);
      if (text === null || text === last.current) return;
      const other = read(text);
      if (!other) return;
      last.current = text;
      setValue(other);
    };
    const onStorage = e => { if (e.key === key) pull(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", pull);
    document.addEventListener("visibilitychange", pull);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", pull); document.removeEventListener("visibilitychange", pull); };
  }, []);
  return failed;
}

// ── The Box in the cloud ──────────────────────────────────────────────────────
// For people who sign in with Google (only those added in Firebase). The Box on this device stays
// the one the app uses; this keeps the account's copy the same, both ways. What to send and take
// is in sync.js, the Firebase part in cloud.js. pks_cloud: {uid, base}, base being what both last
// agreed on, so a device that was away knows which side changed what.
const CLOUD_KEY = "pks_cloud", BEFORE_SYNC_KEY = "pks_roster_before_sync";
function useCloud(roster, setRoster, notify, onForgotten) {
  const S = window.Sync, C = window.Cloud;
  const [cloud, setCloud] = useState(() => ({status: store.json(CLOUD_KEY)?.uid ? "starting" : "off", user: null, ask: null}));
  // {user, last, base}: Maps id -> text. last is what the account has once everything sent arrives; base is
  // what it's known to have, and the only one remembered, so a change that never arrived is sent again.
  const live = useRef(null);
  const retry = useRef(0);
  const rosterNow = useRef(roster);
  rosterNow.current = roster;
  const lastWeek = useRef(null);
  const patch = p => setCloud(c => ({...c, ...p}));
  const failed = e => { console.warn("Sync:", e); patch({status: "error"}); };

  function remember(user, last) {
    const base = {};
    for (const [id, text] of last) base[id] = S.hash(text);
    store.set(CLOUD_KEY, JSON.stringify({uid: user.uid, base}));
  }
  function send(user, set, remove) {
    if (!set.length && !remove.length) return;
    C.write(user, set, remove, failed, saved => {
      const L = live.current;
      if (!L?.base || L.user !== user) return;
      for (const s of saved.set) L.base.set(s.id, s.text);
      for (const id of saved.remove) L.base.delete(id);
      remember(user, L.base);
    });
  }
  // The cloud copy was deleted from another device or tab: this Box stays, and stops syncing. Without
  // signing out of Google, which every tab shares: the one deleting still needs it.
  function keepOnlyHere() {
    if (!live.current && !store.json(CLOUD_KEY)?.uid) return;
    live.current = null; store.remove(CLOUD_KEY);
    C.stop();
    patch({status: "off", user: null, ask: null});
    notify("The cloud copy was deleted, so sync is off. Your Box stays on this device.");
  }
  function goLive(user, last, base) {
    live.current = {user, last, base};
    remember(user, base);
    patch({status: "synced", user: {name: user.displayName, email: user.email}, ask: null});
    C.listen(user, (changes, {offline, saving}) => {
      if (changes.length) {
        const L = live.current;
        if (!L?.last) return;
        const had = L.last.size;
        for (const m of [L.last, L.base]) for (const ch of changes) ch.type === "removed" ? m.delete(ch.id) : m.set(ch.id, ch.text);
        if (S.accountEmptied(had, L.last.size)) return keepOnlyHere();
        setRoster(prev => S.applyRemote(prev, changes));
        remember(user, L.base);
      }
      patch({status: offline ? "offline" : saving ? "saving" : "synced"});
    }, text => {
      if (text === store.get(WEEK_KEY)) return;
      lastWeek.current = text;
      store.set(WEEK_KEY, text);
      window.dispatchEvent(new Event("pks-week-arrived"));
    }, keepOnlyHere, failed);
  }
  function uploadWeek(user, text) {
    if (text == null || text === lastWeek.current) return;
    lastWeek.current = text;
    C.writeWeek(user, text, failed);
  }

  async function begin(user) {
    const saved = store.json(CLOUD_KEY);
    const allowed = await C.isAllowed(user);
    if (allowed === false || (allowed === null && saved?.uid !== user.uid)) {
      await C.signOut(); store.remove(CLOUD_KEY);
      patch({status: "off", user: null, refused: allowed === false ? (user.email || "This account") : null});
      if (allowed !== false) notify("Sync needs internet the first time", null, true);
      return;
    }
    const remote = await C.readAll(user);
    const known = saved?.uid === user.uid ? Object.keys(saved.base || {}).length : 0;
    if (known && remote.fromCache && !remote.pokemon.length) {
      // Nobody answered and Firebase kept no copy here: that isn't an empty account. Try again later.
      patch({status: "offline", user: {name: user.displayName, email: user.email}});
      clearTimeout(retry.current);
      retry.current = setTimeout(() => { if (store.json(CLOUD_KEY)?.uid === user.uid) begin(user).catch(failed); }, 30000);
      return;
    }
    if (known && (remote.deleted || S.accountEmptied(known, remote.pokemon.length))) return keepOnlyHere();
    if (remote.deleted) C.keepAccount(user, failed);
    const cloudMap = new Map(remote.pokemon.map(p => [p.id, p.text]));
    if (remote.week) { lastWeek.current = remote.week; if (remote.week !== store.get(WEEK_KEY)) { store.set(WEEK_KEY, remote.week); window.dispatchEvent(new Event("pks-week-arrived")); } }
    else if (remote.week === null) uploadWeek(user, store.get(WEEK_KEY)); // undefined: couldn't be read, so leave it alone
    if (saved?.uid === user.uid) {
      const r = S.reconcile(saved.base || {}, rosterNow.current, remote.pokemon);
      const base = new Map(cloudMap);
      send(user, r.set, r.remove);
      for (const s of r.set) cloudMap.set(s.id, s.text);
      for (const id of r.remove) cloudMap.delete(id);
      setRoster(r.roster);
      return goLive(user, cloudMap, base);
    }
    const local = rosterNow.current;
    const step = S.firstStep(remote.deleted ? 0 : remote.pokemon.length, local.length); // what a deletion left behind doesn't count
    const cloudList = remote.pokemon.map(p => { try { return JSON.parse(p.text); } catch { return null; } }).filter(Boolean);
    if (step === "ask") { live.current = {user, cloudMap, cloudList}; return patch({status: "ask", user: {name: user.displayName, email: user.email}, ask: {cloud: cloudList.length, local: local.length, losses: S.choiceLosses(cloudList, local)}}); }
    const list = step === "upload" ? local : remote.deleted ? [] : cloudList;
    finish(user, cloudMap, list);
    notify(step === "upload" ? `Synced: your ${list.length} Pokémon are in your account too` : `Synced: ${list.length} Pokémon brought from your account`);
  }
  // Makes the account hold `list` and this device too, then keeps them together
  function finish(user, cloudMap, list) {
    const d = S.diffRoster(cloudMap, list);
    send(user, d.set, d.remove);
    setRoster(list);
    goLive(user, d.next, new Map(cloudMap));
  }
  function choose(choice) {
    const {user, cloudMap, cloudList} = live.current, before = rosterNow.current, ask = cloud.ask;
    store.set(BEFORE_SYNC_KEY, JSON.stringify({at: Date.now(), list: before}));
    const list = S.mergeRosters(cloudList, before, choice);
    finish(user, cloudMap, list);
    notify(`Synced: ${list.length} Pokémon here and in your account`, () => undoChoice(user, cloudList, before, ask));
  }
  // Puts both back as they were before choosing, and asks again
  function undoChoice(user, cloudList, before, ask) {
    const L = live.current;
    if (!L?.last) return;
    C.stop();
    const d = S.diffRoster(L.last, cloudList);
    send(user, d.set, d.remove);
    live.current = {user, cloudMap: d.next, cloudList};
    store.remove(CLOUD_KEY);
    setRoster(before);
    patch({status: "ask", ask});
  }

  // Signed in on this device before: carry on without asking
  useEffect(() => {
    if (!C.ready || !store.json(CLOUD_KEY)?.uid) return;
    C.savedUser().then(u => u ? begin(u) : (store.remove(CLOUD_KEY), patch({status: "off"}))).catch(failed);
    return () => { clearTimeout(retry.current); C.stop(); };
  }, []);
  useEffect(() => {
    const onWeek = () => live.current?.last && uploadWeek(live.current.user, store.get(WEEK_KEY));
    window.addEventListener("pks-week-saved", onWeek);
    return () => window.removeEventListener("pks-week-saved", onWeek);
  }, []);

  // Every change to the Box goes up, only what changed
  useEffect(() => {
    const L = live.current;
    if (!L?.last) return;
    const d = S.diffRoster(L.last, roster);
    if (!d.set.length && !d.remove.length) return;
    send(L.user, d.set, d.remove);
    L.last = d.next;
  }, [roster]);

  async function signIn() {
    patch({status: "starting", refused: null});
    try { await begin(await C.signIn()); }
    catch (e) {
      patch({status: "off"});
      if (e?.code !== "auth/popup-closed-by-user" && e?.code !== "auth/cancelled-popup-request") notify("Couldn't sign in. Try again in a moment.", null, true);
    }
  }
  async function signOut() {
    live.current = null; store.remove(CLOUD_KEY);
    patch({status: "starting", user: null, ask: null}); // it may wait a moment to turn off the reminders here
    await C.signOut().catch(() => {});
    patch({status: "off"});
    notify("Sync is off. Your Box stays on this device.");
  }
  async function deleteAccount() {
    // Asked first in the Box's Options menu
    const user = live.current?.user;
    if (!user) return notify("Couldn't delete it. Try again with internet.", null, true);
    let started = false;
    try {
      // From the first thing deleted, this device forgets it was synced: whatever happens next, the Box stays
      const name = await C.deleteAccount(user, () => { started = true; live.current = null; store.remove(CLOUD_KEY); });
      store.remove(BOARD_LINK_KEY); store.remove(BOARD_KNOWN_KEY); store.remove(BOARD_BASE_KEY);
      if (name) onForgotten(name);
      patch({status: "off", user: null});
      notify(name ? "Cloud copy deleted, and you're off the Board. Your Box stays on this device." : "Cloud copy deleted. Your Box stays on this device.");
    }
    catch (e) {
      console.warn("Sync:", e);
      if (!started) return notify(e?.code === "auth/popup-closed-by-user" || e?.code === "auth/cancelled-popup-request" ? "Nothing was deleted." : e?.code === "auth/popup-blocked" ? "Nothing was deleted: your browser blocked Google's window. Allow it and try again." : "Nothing was deleted. Try again with internet.", null, true);
      patch({status: "off", user: null});
      notify("Some of it couldn't be deleted. Sign in and delete it again. Your Box stays on this device.", null, true);
    }
  }
  const dismissRefused = () => patch({refused: null});
  return {...cloud, ready: C.ready, signIn, signOut, deleteAccount, choose, dismissRefused};
}

// ── A photo of each week ──
// How the Box, the team and the week were, one for each Board week (photos.js): private, and with nothing to do. With an account
// they go to users/{uid}/weeks/{monday}, and here only this week's stays; without one they're kept on this device.
const PHOTOS_KEY = "pks_photos_v1", PHOTO_WAIT = 3000;
const keptPhotos = () => { const all = store.json(PHOTOS_KEY); return all && typeof all === "object" && !Array.isArray(all) ? all : {}; };
const dropPhoto = monday => { const {[monday]: gone, ...rest} = keptPhotos(); store.set(PHOTOS_KEY, JSON.stringify(rest)); };
function useWeekPhotos(roster, cloud, ready) {
  const [week, setWeek] = useState(openWeek), [team, setTeam] = useState(null), sent = useRef("");
  useEffect(() => {
    const take = () => setWeek(openWeek()), found = e => setTeam(e.detail);
    window.addEventListener("pks-week-saved", take); window.addEventListener("pks-week-arrived", take); window.addEventListener("pks-team-found", found);
    return () => { window.removeEventListener("pks-week-saved", take); window.removeEventListener("pks-week-arrived", take); window.removeEventListener("pks-team-found", found); };
  }, []);
  // Not while the account is being read or they're choosing which Box to keep: this one may not be the one that stays
  const synced = ["synced", "saving", "offline"].includes(cloud.status), settled = synced || cloud.status === "off";
  useEffect(() => {
    if (!ready || !settled) return;
    const timer = setTimeout(() => {
      const S = window.Sync, P = window.Photos, C = window.Cloud, now = new Date(), monday = S.postingWeek(now);
      const photo = P.take({roster, week, team, events: weekEvents(week.island).here.filter(e => !eventOff(week, e.id)).map(e => e.id), now});
      if (!photo) return;
      const all = P.put(keptPhotos(), monday, photo), text = JSON.stringify(all);
      if (text !== store.get(PHOTOS_KEY)) store.set(PHOTOS_KEY, text); // with no room left it isn't kept: the Box goes first
      const user = synced && C.currentUser();
      if (!user) return;
      const failed = e => console.warn("Week photo:", e), mark = user.uid + monday + S.hash(JSON.stringify(all[monday]));
      if (mark !== sent.current) { sent.current = mark; C.writePhoto(user, monday, P.pack(all[monday])).catch(e => { sent.current = ""; failed(e); }); }
      for (const old of Object.keys(all)) if (old !== monday) C.addPhoto(user, old, P.pack(all[old])).then(() => dropPhoto(old)).catch(failed);
    }, PHOTO_WAIT);
    return () => clearTimeout(timer);
  }, [roster, week, team, ready, settled, synced]);
}

// ── The shared Board ──
// For people signed in to sync: the Board lives in the cloud (boards/main) for the whole group,
// mirrored in the same place on the device as before. The first time a device joins, the Board it
// had and the shared one are put together. After that only what changed here goes up, on top of what
// the server has then (Sync.mergeChanges), so nobody's entry is written over; without internet it
// waits on this device. pks_board_base is the Board as both last agreed, to know what changed.
// Returns null until it's connected, then {user, name, broken}: without a name they aren't on the
// Board, and broken is a shared Board that can't be read, which is never written over.
const BOARD_LINK_KEY = "pks_board_shared", BOARD_BASE_KEY = "pks_board_base", BOARD_KNOWN_KEY = "pks_board_known"; // known: only the ids, before v95
function useSharedBoard(cloud, board, setBoard) {
  const C = window.Cloud, S = window.Sync;
  const live = ["synced", "saving", "offline"].includes(cloud.status);
  const user = live && C ? C.currentUser() : null, uid = user ? user.uid : null;
  const [shared, setShared] = useState(null);
  const [tries, setTries] = useState(0);
  const base = useRef(null), push = useRef(null), boardNow = useRef(board);
  boardNow.current = board;
  const warn = e => console.warn("Board:", e), same = (a, b) => S.canon(a) === S.canon(b);
  useEffect(() => {
    if (!uid) { setShared(null); return; }
    let stop = null, gone = false, broken = false, joined = false, busy = false, waiting = false, name, timer;
    const again = () => { if (!gone) setTries(n => n + 1); };
    const later = f => { clearTimeout(timer); timer = setTimeout(f, 30000); }; // likely no internet
    base.current = readBoard(store.get(BOARD_BASE_KEY));
    // The shared Board as it is now. from: what this device had when that was asked; anything newer here stays
    const take = (b, from) => {
      base.current = b;
      setBoard(now => { const next = same(now, from) ? b : S.mergeChanges(from, now, b); return same(next, now) ? now : next; });
    };
    const listen = () => { stop = stop || C.listenBoard(t => {
      const b = readBoard(t);
      if (!b) { broken = true; return setShared({user, name, broken}); }
      if (broken) return again(); // it can be read again: connect from the start
      if (!same(b, base.current)) take(b, base.current);
    }, warn); };
    async function send() {
      if (gone || broken) return;
      if (busy) { waiting = true; return; }
      busy = true; waiting = false;
      const mine = boardNow.current, from = base.current;
      try {
        let unread = false;
        const text = await C.changeBoard(t => {
          const remote = t ? readBoard(t) : null;
          unread = !!t && !remote;
          if (unread) return null;
          let next = !remote ? mine : from ? S.mergeChanges(from, mine, remote, joined)
            : store.json(BOARD_KNOWN_KEY) || store.get(BOARD_LINK_KEY) === uid ? S.catchUp(remote, mine, store.json(BOARD_KNOWN_KEY) || []) : S.mergeBoards(remote, mine);
          if (!next.players.includes(name)) next = {...next, players: [...next.players, name]};
          return remote && same(next, remote) ? null : JSON.stringify(next);
        });
        if (gone) return;
        clearTimeout(timer);
        broken = unread;
        if (!broken) { take(readBoard(text), mine); joined = true; store.set(BOARD_LINK_KEY, uid); }
        listen();
        setShared({user, name, broken});
      } catch (e) { warn(e); if (!gone) later(send); }
      busy = false;
      if (waiting) send();
    }
    push.current = send;
    (async () => {
      try {
        name = await C.playerName(user);
        if (gone) return;
        if (!name) return setShared({user, name: null});
        if (base.current) setShared({user, name, broken}); // it was on the Board before: usable without internet
        send();
      } catch (e) { warn(e); if (!gone) later(again); }
    })();
    const online = () => { if (name) send(); else again(); };
    window.addEventListener("online", online);
    return () => { gone = true; push.current = null; clearTimeout(timer); window.removeEventListener("online", online); if (stop) stop(); };
  }, [uid, tries]);
  useEffect(() => {
    if (!shared || !shared.name || shared.broken || !base.current) return;
    if (!same(board, base.current)) { if (push.current) push.current(); return; }
    // Remembered once this device has kept that same Board
    if (same(readBoard(store.get(BOARD_KEY)), board) && store.set(BOARD_BASE_KEY, JSON.stringify(base.current))) store.remove(BOARD_KNOWN_KEY);
  }, [board, shared]);
  return shared;
}

// This week's island and dish are chosen once, and they're each person's own: theirs on the Board go into their Dream
// Team (Sync.fromBoard). Chosen in the Dream Team, the island fills in the Board if it isn't there yet, and the dish
// always goes to it: the game gives each player one kind for the week, so there's nothing else to try. Returns
// {info, fill}; info is {island, dishType}, theirs on the Board, null until the server has answered.
const placeOn = (name, island) => { const bonus = openWeek().areaBonus?.[island]; return {name, island, bonus: bonus >= 0 ? bonus : null}; };
function useGroupWeek(shared) {
  const S = window.Sync, C = window.Cloud, on = !!(shared && shared.name);
  const [week, setWeek] = useState(() => S.postingWeek()), [meta, setMeta] = useState(null);
  const place = on && S.placeOf(meta, shared.name), info = meta && {island: place?.island || "", dishType: S.dishOf(meta, shared.name)};
  const warn = e => console.warn("Board:", e);
  useEffect(() => { const t = setInterval(() => setWeek(S.postingWeek()), 60000); return () => clearInterval(t); }, []);
  useEffect(() => { setMeta(null); return on ? C.listenWeekInfo(week, setMeta, warn) : undefined; }, [on, week]);
  useEffect(() => {
    if (!info) return;
    const mine = openWeek(), found = S.fromBoard({island: GAME.islands[info.island] ? info.island : "", dishType: DISH_TYPE_TO_KEY[info.dishType] ? info.dishType : ""},
      {island: mine.island, dishType: dishTypeOf(mine.meal)}, mine.fromBoard || (place ? {week} : undefined), week); // an island they chose on the Board always goes in
    if (!found) return;
    store.set(WEEK_KEY, JSON.stringify({...withPatch(mine, groupPatch(found.use)), fromBoard: found.taken}));
    window.dispatchEvent(new Event("pks-week-arrived")); // the Dream Team, if it's open
    window.dispatchEvent(new Event("pks-week-saved")); // and their other devices
  }, [meta, week]);
  // An area bonus typed on this device, on any screen, shows on the Board too. One that arrives from their other
  // devices was already sent by them.
  const bonuses = useRef(null);
  useEffect(() => {
    const now = () => openWeek().areaBonus || {}, arrived = () => { bonuses.current = now(); };
    const saved = () => {
      const before = bonuses.current, next = bonuses.current = now();
      if (place && next[place.island] !== before[place.island]) C.setPlace(shared.user, week, placeOn(shared.name, place.island), warn);
    };
    arrived();
    window.addEventListener("pks-week-arrived", arrived); window.addEventListener("pks-week-saved", saved);
    return () => { window.removeEventListener("pks-week-arrived", arrived); window.removeEventListener("pks-week-saved", saved); };
  }, [place?.island, week, shared]);
  const fill = ({island, dishType}) => {
    if (!on) return;
    C.fillPlace(shared.user, week, placeOn(shared.name, island)).catch(warn);
    if (dishType) C.setPlace(shared.user, week, {name: shared.name, dishType}, warn);
  };
  return {info, fill};
}

function downloadFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], {type:"application/json"}));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // phones may read it late
}
const today = () => new Date().toISOString().slice(0, 10);

const NOTICE_TONES = {
  warn: ["var(--warn-bg)", "var(--warn)", "warning"],
  info: ["var(--info-bg)", "var(--info)", "floppy-disk"],
};
// A message that stays until it's dealt with. actions: [label, onClick, detail], the first is
// the main one; with details or more than two, each goes on its own row.
function Notice({tone, title, children, actions, compact, icon: ownIcon}) {
  const [bg, line, toneIcon] = NOTICE_TONES[tone], icon = ownIcon || toneIcon;
  // Compact: a smaller box whose buttons sit under the words, for reminders that shouldn't cover a screen
  if (compact) return (
    <section role="status" style={{background:bg,border:`1px solid ${line}`,borderRadius:"var(--radius-control)",padding:"10px 14px",marginBottom:14,display:"flex",gap:10,alignItems:"flex-start"}}>
      <Icon name={icon} size={20} style={{color:line,marginTop:2}}/>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:15,fontWeight:700}}>{title}</div>
        <div style={{fontSize:14,lineHeight:1.4}}>{children}</div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>
          {actions.map(([label, onClick], i) => (
            <button key={label} className={i ? "btn quiet" : "btn"} onClick={onClick} style={{minHeight:44,padding:"8px 16px",fontSize:14}}>{label}</button>
          ))}
        </div>
      </div>
    </section>
  );
  return (
    <section role={tone === "warn" ? "alert" : "status"} style={{background:bg,border:`1px solid ${line}`,borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:16}}>
      <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
        <Icon name={icon} size={20} style={{color:line,marginTop:1}}/>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:15,fontWeight:700}}>{title}</div>
          <div style={{fontSize:14,lineHeight:1.45,marginTop:2}}>{children}</div>
        </div>
      </div>
      {actions.length > 0 && <div className={actions.length > 2 || actions.some(a => a[2]) ? "notice-actions rows" : "notice-actions"}>
        {actions.map(([label, onClick, detail], i) => (
          <button key={label} className={i ? "btn quiet" : "btn"} onClick={onClick}><span>{label}{detail && <small>{detail}</small>}</span></button>
        ))}
      </div>}
    </section>
  );
}

// Shows a way out instead of a blank page when a screen fails.
class ErrorGuard extends React.Component {
  constructor(props) { super(props); this.state = {failed: false}; }
  static getDerivedStateFromError() { return {failed: true}; }
  componentDidCatch(error) { console.error(error); }
  render() {
    if (!this.state.failed) return this.props.children;
    const text = store.get(ROSTER_KEY);
    return (
      <div style={this.props.whole ? {padding:20,maxWidth:560,margin:"10vh auto 0"} : undefined}>
        <Notice tone="warn" title={this.props.whole ? "DrowsyCraft stopped working" : "This screen stopped working"}
          actions={[["Reload DrowsyCraft", () => window.location.reload()], ...(text ? [["Save a copy of my Box", () => downloadFile(`pks-roster-${today()}.json`, text)]] : [])]}>
          {text ? "Your saved Pokémon are still on this device." : "Reloading usually fixes it."}{this.props.whole ? "" : " You can also keep using the other screens."}
        </Notice>
      </div>
    );
  }
}

// Stars that fly out once, for the few moments worth it. Only decoration: with reduced motion they don't show
const Sparks = () => <span className="sparks" aria-hidden="true">{[0,1,2,3,4,5,6,7].map(i => <Icon key={i} name="sparkle" size={i % 2 ? 16 : 24}/>)}</span>;
// A new shiny, for a moment in the middle of the screen
function ShinyMoment({species, onEnd}) {
  useEffect(() => { const t = setTimeout(onEnd, 1900); return () => clearTimeout(t); }, []);
  return <div className="shiny-moment" aria-hidden="true"><span><Sparks/><PokemonSprite species={species} size={150} isShiny/></span></div>;
}
// A shiny that just came into the Box may be from another day. Closing it leaves the question on the Board.
function FoundToday({entries, onConfirm, onClose}) {
  if (!entries.length) return null;
  const ids = entries.map(s => s.id), one = entries.length === 1;
  const answer = found => () => { onClose(); onConfirm(ids, found); };
  return (
    <Ask title={one ? `Did you find ${entries[0].species} today?` : "Did you find them today?"} onClose={onClose}
      actions={[[one ? "Yes, today" : "Yes, all of them", answer(ids)], [one ? "No, another day" : "No, none of them", answer([])], ...(one ? [] : [["Only some", onClose]])]}>
      {one ? "If you did, it shows on the Board with this week's." : `${window.SleepEvents.listed(entries.map(s => s.species))}. The ones you found today show on the Board with this week's.`}
    </Ask>
  );
}
// Says what just happened, above the tab bar. bad: something went wrong.
function Toast({msg, onUndo, bad}) {
  return (
    <div className="toast" role={bad ? "alert" : "status"} data-bad={bad || undefined}>
      <Icon name={bad ? "warning" : "check-circle"} size={20}/>
      <span>{msg}</span>
      {onUndo && <button onClick={onUndo}>Undo</button>}
    </div>
  );
}

// The ingredients a Pokémon finds, in the game's three bubbles. Tapping one of the last two
// corrects it, where onUpdateIngredient is supplied (read-only in Compare and Dream Team).
function IngredientBubbles({pokemon, speciesData, onUpdateIngredient}) {
  const [editing, setEditing] = useState(null);
  const level = parseInt(pokemon.level) || 0;
  const slots = [["0", 0], ["30", 30], ["60", 60]].map(([key, at]) => {
    const options = speciesData["ingredient" + key];
    const name = key === "0" ? options[0]?.ingredient : pokemon.ingredients?.[key] || "";
    return {key, at, options, name, amount: options.find(o => o.ingredient === name)?.amount, locked: level < at};
  });
  const edited = slots.find(s => s.key === editing);
  return (
    <div className="ing-parts">
      <div className="bubbles">
        {slots.map(s => {
          const inside = (
            <React.Fragment>
              {s.locked && <span className="locked-tag"><Icon name="lock" size={10}/> Lv. {s.at}</span>}
              {s.name ? <IngredientIcon name={s.name} size={30}/> : <span style={{fontSize:20,fontWeight:800,color:"var(--text-muted)"}}>?</span>}
              {s.amount > 0 && <span className="count">×{s.amount}</span>}
            </React.Fragment>
          );
          const label = `${s.at ? `Lv. ${s.at} ingredient: ` : ""}${s.name || "not filled in"}`;
          return (
            <span key={s.key} className="bubble-item">
              {onUpdateIngredient && s.at
                ? <button className="bubble" aria-label={`${label}. Change`} aria-expanded={editing === s.key} onClick={()=>setEditing(e => e === s.key ? null : s.key)}>{inside}</button>
                : <span className="bubble" role="img" aria-label={label}>{inside}</span>}
              <span className="bubble-name" aria-hidden="true">{s.name || "Not filled in"}</span>
            </span>
          );
        })}
      </div>
      {edited && (
        <div className="ing-edit" role="group" aria-label={`Lv. ${edited.at} ingredient`}>
          <div className="hint" style={{marginBottom:6}}>Lv. {edited.at} ingredient</div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {[...new Set(edited.options.filter(o => o.amount > 0).map(o => o.ingredient)), ""].map(ing => (
              <button key={ing} className="chip" aria-pressed={edited.name === ing} onClick={()=>{ onUpdateIngredient(pokemon.id, edited.key, ing); setEditing(null); }}
                style={{display:"inline-flex",alignItems:"center",gap:6}}>{ing && <IngredientIcon name={ing} size={18}/>}{ing || "I don't know"}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Nature effects, worded and marked like the game's
function NatureEffects({nature, minted}) {
  const n = GAME?.natures?.[nature] || {};
  if (minted) return <div>A mint was used: no effect</div>;
  if (!n.buff && !n.nerf) return <div>{nature ? "This Nature has no effect" : ""}</div>;
  return (
    <div style={{display:"grid",gap:4}}>
      {n.buff && <div>{n.buff} <span className="up" role="img" aria-label="up">▲▲</span></div>}
      {n.nerf && <div>{n.nerf} <span className="down" role="img" aria-label="down">▼▼</span></div>}
    </div>
  );
}

// Lists say who first and then the level, which never leaves "Lv." at the end of a line
const NameLv = ({p}) => <React.Fragment>{p.name} <span className="lv" style={{whiteSpace:"nowrap"}}>Lv. {p.level}</span></React.Fragment>;
// "Pikachu (Halloween)": its name and its form, so a small space doesn't cut the part that tells them apart
const nameParts = name => /^(.+?) \((.+)\)$/.exec(name)?.slice(1) || [name];

// Everything about one Pokémon, in the order the game shows it. `power` is ours and goes first,
// since it's what people open DrowsyCraft for.
function PokemonStats({pokemon, power, barMax, atLevel, mintTotal, onUpdateIngredient, folded}) {
  const speciesData = GAME?.species?.[pokemon.species];
  const timed = freqToSecs(pokemon.frequency) > 0 && /[1-9]/.test(String(pokemon.frequency));
  const stats = (
    <React.Fragment>
      <div style={{height:14}}/>
      {pokemon.berry && <div className="row"><span className="tag">Berries</span><span style={{display:"flex",alignItems:"center",gap:10}}><span className="bubble"><BerryIcon name={pokemon.berry} size={38}/></span>{pokemon.berry}</span></div>}
      {speciesData && <div className="row ing"><span className="tag">Ingredients</span><IngredientBubbles pokemon={pokemon} speciesData={speciesData} onUpdateIngredient={onUpdateIngredient}/></div>}
      <div className="row"><span className="tag">Frequency</span><span>{timed ? `Every ${pokemon.frequency}` : "Not filled in"}</span></div>
      <div className="row"><span className="tag">Carry Limit</span><span>{pokemon.carryLimit || "Not filled in"}</span></div>
      <h3 className="bar">Main Skill & Sub Skills</h3>
      <div className="skill">
        <span><Icon name="lightning" size={26}/></span>
        <span>{pokemon.mainSkill}<span style={{whiteSpace:"nowrap"}}>Lv. {pokemon.mainSkillLevel || 1}</span></span>
      </div>
      <ul className="subs">
        {SLOT_LEVELS.filter(lv => pokemon.subskills?.[lv]?.name).map(lv => {
          const locked = isSubskillLocked(pokemon.level, lv);
          return <li key={lv}><span>{locked && <Icon name="lock" size={13}/>}Lv. {lv}{locked && <span className="sr-only">, still locked</span>}</span><SubskillChip name={pokemon.subskills[lv].name} locked={locked}/></li>;
        })}
      </ul>
      <h3 className="bar" style={{marginBottom:24}}>Additional Stats</h3>
      <div className="nature">
        <div><span className="tag">Nature</span>{pokemon.nature || "Not filled in"}</div>
        <NatureEffects nature={pokemon.nature} minted={pokemon.minted}/>
      </div>
      {pokemon.metOn && <div className="row" style={{marginTop:14}}><span className="tag">Date Met</span><span>{fullDay(pokemon.metOn)}</span></div>}
    </React.Fragment>
  );
  return (
    <div className="mon-stats">
      {!folded && <React.Fragment><div style={{display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:10,marginBottom:10}}>
        <span style={{fontSize:16,fontWeight:800}}>Power{atLevel ? ` at Lv. ${atLevel}` : ""}</span>
        <b style={{fontSize:24,color:"var(--text-primary)"}}>{Math.round(power.total).toLocaleString()}</b>
      </div>
      <RadarBar label="Berries"     value={Math.round(power.berries)}     max={barMax} color="var(--specialty-berries)"/>
      <RadarBar label="Ingredients" value={Math.round(power.ingredients)} max={barMax} color="var(--specialty-ingredients)"/>
      <RadarBar label={`Main Skill (Lv. ${power.skillLevel || 1})`} value={Math.round(power.skill)} max={barMax} color="var(--specialty-skills)"/></React.Fragment>}
      {mintTotal >= power.total * 1.03 && (
        <div style={{display:"flex",alignItems:"center",gap:6,fontSize:14,fontWeight:700,color:"var(--gain)"}}>
          <Icon name="leaf" size={15}/> With a mint: {Math.round(mintTotal).toLocaleString()} (+{Math.round((mintTotal / power.total - 1) * 100)}%)
        </div>
      )}
      {folded ? <details><summary>See its skills and stats</summary>{stats}</details> : stats}
    </div>
  );
}

// The name card on top of a Pokémon, like the one that follows you down the page in the game
function MonHead({pokemon, right, size, ...button}) {
  const Tag = button.onClick ? "button" : "div";
  return (
    <Tag className="mon-head" {...button}>
      <PokemonSprite species={pokemon.species} size={size || 52} isShiny={pokemon.isShiny}/>
      <span style={{flex:1,minWidth:0}}>
        <span className="rp"><svg viewBox="-10 -10 20 20" width="15" height="15" fill="currentColor" aria-hidden="true"><Ball x={0} y={0} r={10}/></svg> RP <b>{(+pokemon.rp || 0).toLocaleString()}</b></span>
        <span className="who" style={{display:"block"}}><span className="lv">Lv. {pokemon.level}</span> {pokemon.name}</span>
        <span className="hint" style={{display:"block"}}>{pokemon.name !== pokemon.species && `${pokemon.species} · `}<span style={{color:SPECIALTY_COLOR[pokemon.specialty],fontWeight:700}}>{pokemon.specialty === "All" ? "All-rounder" : pokemon.specialty}</span></span>
      </span>
      {right}
    </Tag>
  );
}

// One of the compared, under the table that has the numbers: who it is, what its mint would do, and its details folded
function PokemonCard({pokemon, rank, tied, power, mintTotal, onAddToRoster, inRoster}) {
  const first = rank === 0 || tied;
  return (
    <div className="card" style={first ? {border:"2px solid var(--gold-line)"} : undefined}>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
        <span className={first ? "tag first" : "tag"}>{first && <Icon name="crown" size={14}/>}{tied ? "Tied for #1" : rank === 0 ? "#1 Best choice" : `#${rank + 1}`}</span>
      </div>
      <MonHead pokemon={pokemon}/>
      <div style={{marginTop:10}}>
        <PokemonStats pokemon={pokemon} power={power} mintTotal={mintTotal} folded/>
        {!inRoster && <button className="btn wide" style={{marginTop:14}} onClick={()=>onAddToRoster(pokemon)}><Icon name="plus" size={16}/> Save to my Box</button>}
      </div>
    </div>
  );
}

// For what opens over the screen: the page behind stays still, the focus goes in and comes back, and Escape closes it.
// Gives the onKeyDown that keeps the focus inside.
function useOverScreen(frame, onClose) {
  useEffect(() => {
    const before = document.activeElement, scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    frame.current?.focus();
    return () => { document.body.style.overflow = scroll; before?.focus?.({preventScroll: true}); };
  }, []);
  return e => {
    if (e.key === "Escape") onClose();
    if (e.key !== "Tab") return;
    const all = [...frame.current.querySelectorAll("a[href], button:not(:disabled), input")], first = all[0], last = all[all.length - 1], on = document.activeElement;
    if (e.shiftKey && (on === first || on === frame.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && on === last) { e.preventDefault(); first.focus(); }
  };
}

// The phone's Back button closes what opens over the screen, so every way out goes through the history.
// Gives the way out: once, as a double tap would leave the screen too. first: what to do before leaving
function useBackCloses(onClose) {
  const close = useRef(), left = useRef(false); close.current = onClose;
  useEffect(() => {
    const at = window.scrollY, state = window.history.state || {};
    window.history.pushState({...state, deep: (state.deep || 0) + 1}, "");
    const onPop = () => { close.current(); setTimeout(() => window.scrollTo(0, at), 0); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return first => { if (left.current) return; left.current = true; if (first) first(); window.history.back(); };
}

// A question over the screen, in the app's own look. actions: [label, onClick], the first is the main one.
// onClose: Escape or a tap outside.
function Ask({title, children, details, actions, onClose}) {
  const frame = useRef(), onKey = useOverScreen(frame, onClose);
  return (
    <div className="ask" onClick={e=>{ if (e.target === e.currentTarget) onClose(); }}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={onKey}>
        <h2 className="card-title">{title}</h2>
        <p>{children}</p>
        {details}
        {actions.map(([label, onClick], i) => <button key={label} className={i ? "btn quiet wide" : "btn wide"} onClick={onClick}>{label}</button>)}
      </div>
    </div>
  );
}

// What each screen in Menu is for
const MENU_WORDS = {
  home: "What to do now, and your team", events: "Full moons and what's on in the game", plan: "Your best team on each island",
  dishes: "The best team for each dish", missing: "Who to raise or look for next", nap: "Who is there, and who to send",
  compare: "See several side by side", seeds: "Who gets the most from them", go: "Who you can let go",
  settings: "Language, sounds and copies",
};
// On a phone, every screen that isn't in the tab bar, in the sidebar's own groups, saying what each is for. go: closes it and opens the screen
function MenuSheet({groups, view, go, onClose}) {
  const frame = useRef(), onKey = useOverScreen(frame, onClose);
  return (
    <div className="ask more-sheet" onClick={e=>{ if (e.target === e.currentTarget) onClose(); }}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label="Menu" tabIndex={-1} onKeyDown={onKey}>
        {groups.map(([title, list]) => (
          <section key={title} aria-label={title}>
            <h2>{title}</h2>
            {list.map(n => (
              <ScreenLink key={n.id} to={n.id} onGo={go} aria-label={n.label} aria-current={view === n.id ? "page" : undefined}>
                {hasArt(n.id) ? <ScreenArt of={n.id}/> : BAR_ART.includes(n.id) ? <BarArt of={n.id}/> : <Icon name={n.icon} size={24}/>}
                <span><b>{n.label}</b><small>{MENU_WORDS[n.id]}</small></span><Icon name="caret-right" size={14}/>
              </ScreenLink>
            ))}
          </section>
        ))}
        <div className="more-foot"><button className="btn quiet wide" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

// Before saying a mint was used: what changes, side by side
function MintAsk({pokemon: p, change, onYes, onClose}) {
  const next = window.Formulas.done(p, change), nature = GAME.natures?.[p.nature] || {}, power = x => Math.round(powerOf(x).total).toLocaleString();
  const rows = [["Nature effects", [nature.buff && `▲ ${nature.buff}`, nature.nerf && `▼ ${nature.nerf}`].filter(Boolean).join(", ") || "None", "None"],
    ["Power", power(p), power(next)], ...(p.frequency !== next.frequency ? [["Frequency", p.frequency, next.frequency]] : [])];
  return (
    <Ask title={`Did you use a mint on ${p.name}?`} onClose={onClose} actions={[["Yes, I used it", onYes], ["Cancel", onClose]]}
      details={<table className="change-table"><thead><tr><td/><th scope="col">Now</th><th scope="col">After</th></tr></thead>
        <tbody>{rows.map(([name, a, b]) => <tr key={name}><th scope="row">{name}</th><td>{a}</td><td><b>{b}</b></td></tr>)}</tbody></table>}>
      Say yes only if you already did it in the game. A mint can't be taken back there.
    </Ask>
  );
}

// A screen with nothing to show yet: our character, a sentence and the way on
function Empty({title, children, action, onAction, other}) {
  return (
    <div className="card empty">
      <img src="./icon-192.png" alt="" width={104} height={104}/>
      {title && <h2>{title}</h2>}
      <p>{children}</p>
      {action && <button className="btn wide" onClick={onAction}>{action}</button>}
      {other && <button className="btn quiet wide" style={{marginTop:10}} onClick={other[1]}>{other[0]}</button>}
    </div>
  );
}
// Whether there's room for two columns
function useWide(from = 1100) {
  const ask = React.useMemo(() => window.matchMedia(`(min-width: ${from}px)`), [from]), [wide, setWide] = useState(ask.matches);
  useEffect(() => { const see = () => setWide(ask.matches); ask.addEventListener("change", see); return () => ask.removeEventListener("change", see); }, [ask]);
  return wide;
}
// Removing takes two taps
function RemoveButton({onRemove, what = "Remove", ...rest}) {
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3000); return () => clearTimeout(t); }, [sure]);
  return <button {...rest} data-sure={sure || undefined} aria-label={sure ? "Tap again to remove" : what} onClick={()=>sure ? onRemove() : setSure(true)}><Icon name="trash" size={18}/> {sure ? "Remove?" : "Remove"}</button>;
}

// ── Levelling up ─────────────────────────────────────────────────────────────
// What a level unlocks, in the game's words
const unlockName = lv => [SLOT_LEVELS.includes(lv) && "Sub Skill", (lv === 30 || lv === 60) && "Ingredient"].filter(Boolean).join(" + ");
const dayCount = d => d <= 0 ? "now" : d < 1 ? "less than a day" : d > 6.99 && d <= 7 ? "1 week" : Math.ceil(d) === 1 ? "1 day" : `${Math.ceil(d)} days`;

// Candies, Dream Shards and Nap Island days to reach a level. Shown on a Pokémon's sheet.
// Dream Shards and candies they typed (What I can pay), and a price taken from them, never below zero: {have, candy, shards},
// where candy and shards are what was really taken. Nothing is taken from what they haven't typed.
function spendFrom(have, species, price) {
  const line = window.Formulas.candyOf(species), mine = have.candy?.[line];
  const candy = mine >= 0 ? Math.min(mine, price.candy || 0) : 0, shards = have.shards >= 0 ? Math.min(have.shards, price.shards || 0) : 0;
  return {candy, shards, have: {...have, ...(shards ? {shards: have.shards - shards} : {}), ...(candy ? {candy: {...have.candy, [line]: mine - candy}} : {})}};
}
const takenText = t => [t.candy > 0 && `${shortNumber(t.candy)} candies`, t.shards > 0 && `${shortNumber(t.shards)} Dream Shards`].filter(Boolean).join(" and ");

// On its page: what was done to it in the game, one tap each. onDone(pokemon, change, words, price)
function WhatChanged({pokemon: p, onDone}) {
  const F = window.Formulas, sp = GAME.species[p.species];
  if (!sp) return null;
  const evolutions = Object.keys(GAME.species).filter(n => GAME.species[n].evolvesFrom === p.species);
  const main = F.seedable(p, "main"), sub = F.seedable(p, "sub"), mint = F.seedable(p, "mint");
  const buttons = [
    ...evolutions.map(into => [evolutions.length > 2 ? `It's ${into} now` : `It evolved into ${into}`, {into}, `evolved into ${into}`, {candy: F.evolveCost(p.species, into).candy}]),
    ...(main ? [[`Main Skill Seed: now level ${main.what.to}`, main.changes[0], `has its Main Skill at level ${main.what.to}`]] : []),
    ...(sub ? sub.changes.map((c, i) => [`Sub Skill Seed: ${sub.what.subs[i].from} is ${sub.what.subs[i].to.slice(-1)} now`, c, `has ${sub.what.subs[i].to}`]) : []),
    ...(mint ? [["I used a mint on it", mint.changes[0], "has no Nature effects now"]] : []),
  ];
  if (!buttons.length) return null;
  return (
    <div>
      <h3 className="bar">Did it change?</h3>
      <p className="hint" style={{fontSize:14,marginBottom:10}}>Tap what you did in the game and its page updates by itself.</p>
      {(main || sub || mint) && <p className="heads-up"><Icon name="warning" size={18}/><span>In the game, a seed or a mint can't be undone.</span></p>}
      <div style={{display:"grid",gridTemplateColumns:`repeat(${evolutions.length > 2 ? 2 : 1}, minmax(0, 1fr))`,gap:8}}>
        {buttons.map(([label, change, words, price]) => <button key={label} className="btn quiet wide" style={{fontSize:15}} onClick={()=>onDone(p, change, words, price)}>{label}</button>)}
      </div>
    </div>
  );
}

function LevelUp({pokemon, onDone}) {
  const F = window.Formulas;
  const unlocks = F.nextUnlocks(pokemon);
  const [target, setTarget] = useState(unlocks[0] || "");
  const [left, setLeft] = useState("");
  const [week] = useWeek();
  if (pokemon.level >= F.TOP_LEVEL) return null;
  const goal = Math.round(+target);
  const cost = F.levelUpCost(pokemon, goal, +left);
  const boostEvent = window.SleepEvents.runningOn(window.SleepEvents.gameDay()).find(e => e.candyBoost);
  const boosted = boostEvent && F.levelUpCost(pokemon, goal, +left, boostEvent.candyBoost);
  // With candies typed, the ones used can come off; it may also have grown by sleeping, which costs nothing
  const pays = [cost && ["I used candies", cost], boosted && ["I used the Candy Boost", boosted]].filter(Boolean)
    .map(([label, price]) => ({label, price, takes: takenText(spendFrom(week.have || {}, pokemon.species, price))})).filter(x => x.takes);
  const reached = price => onDone(pokemon, {level: goal}, `is Lv. ${goal} now`, price);
  // Power at that level, against now: why you'd level up at all
  const gain = (() => {
    if (!(goal > pokemon.level && goal <= F.TOP_LEVEL)) return null;
    const before = powerOf(pokemon).total, after = F.production(pokemon, {level: goal})?.total;
    return before > 0 && after ? {before, after} : null;
  })();
  return (
    <div>
      <h3 className="bar">Level up</h3>
      {unlocks.length > 0 && (
        <div className="chips" role="group" aria-label="Level to reach">
          {unlocks.slice(0, 4).map(lv => <button key={lv} className="chip" aria-pressed={goal === lv} onClick={()=>setTarget(lv)}>Lv. {lv} · {unlockName(lv)}</button>)}
        </div>
      )}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
        <div className="field" style={{margin:0}}>
          <label htmlFor="lv-goal">Up to level</label>
          <input id="lv-goal" type="number" inputMode="numeric" min={pokemon.level + 1} max={F.TOP_LEVEL} value={target} onChange={e=>setTarget(e.target.value)}/>
        </div>
        <div className="field" style={{margin:0}}>
          <label htmlFor="lv-left">EXP to next level</label>
          <input id="lv-left" type="number" inputMode="numeric" min={1} placeholder="Optional" value={left} onChange={e=>setLeft(e.target.value)}/>
        </div>
      </div>
      {cost ? (
        <div style={{marginTop:12}}>
          {gain && <div className="row"><span className="tag">Power</span><span><b style={{fontSize:18}}>{Math.round(gain.after).toLocaleString()}</b>{gain.after > gain.before && <span style={{color:"var(--gain)",fontWeight:800}}> +{Math.max(1, Math.round((gain.after - gain.before) / gain.before * 100))}%</span>}</span></div>}
          <div className="row"><span className="tag">Candies</span><b style={{fontSize:18}}>{cost.candy.toLocaleString()}</b></div>
          <div className="row"><span className="tag">Dream Shards</span><span>{cost.shards.toLocaleString()}</span></div>
          {boosted && <div className="row"><span className="tag">Candy Boost</span><span>{boosted.candy.toLocaleString()} candies and {boosted.shards.toLocaleString()} Dream Shards during {boostEvent.name}</span></div>}
          <div className="row"><span className="tag">Nap Island</span><span>{dayCount(F.napDays(cost.exp, pokemon.nature))}, or {dayCount(F.napDays(cost.exp, pokemon.nature, true))} with a Relaxing Nap Ticket</span></div>
          <p className="hint" style={{fontSize:13,marginTop:4}}>
            {cost.exp.toLocaleString()} EXP. Each candy gives {F.candyExp(pokemon.level, pokemon.nature)} EXP now{pokemon.level < 25 ? ", less from Lv. 25 and again from Lv. 30" : pokemon.level < 30 ? ", less from Lv. 30" : ""}{left ? "." : `. Counted from the start of Lv. ${pokemon.level}: type the EXP the game shows for the exact number.`}
          </p>
          {onDone && (
            <div style={{display:"grid",gap:8,marginTop:12}}>
              {pays.map(x => <button key={x.label} className={pays.length > 1 ? "btn quiet wide" : "btn wide"} onClick={()=>reached(x.price)}><span>{x.label}: it's Lv.{"\u00a0"}{goal}<small style={{display:"block",fontSize:13,fontWeight:600}}>Takes {x.takes} off yours</small></span></button>)}
              <button className={pays.length ? "btn quiet wide" : "btn wide"} onClick={()=>reached()}>{pays.length ? `It grew by sleeping: it's Lv.\u00a0${goal}` : `It's Lv. ${goal} now`}</button>
            </div>
          )}
        </div>
      ) : <p className="hint" style={{marginTop:10}}>Choose a level from {pokemon.level + 1} to {F.TOP_LEVEL}.</p>}
    </div>
  );
}

// Who gains the most Power from this much EXP (Nap Island, a Good Sleep Day)
function expGains(roster, expOf) {
  const F = window.Formulas;
  return roster.filter(p => p.level < F.TOP_LEVEL).map(p => {
    const to = F.levelWithExp(p, expOf(p));
    const before = powerOf(p).total, after = to > p.level ? (F.production(p, {level: to})?.total || before) : before;
    const unlock = F.nextUnlocks(p).filter(l => l <= to).pop();
    return {pokemon: p, to, gain: after - before, before, unlock};
  }).filter(r => r.gain > 0).sort((a, b) => b.gain - a.gain);
}
const gainPct = r => Math.max(1, Math.round(r.gain / r.before * 100));
// "Best choice" only when the first one gains enough to matter
const BEST_FROM = 3;
function ExpGainList({ranked, count = 8, most = count, label, onOpen}) {
  const [all, setAll] = useState(false), shown = ranked.slice(0, all ? most : count), left = Math.min(ranked.length, most) - shown.length;
  return (
    <React.Fragment>
    <ol aria-label={label} style={{listStyle:"none",display:"grid",gap:10}}>
      {shown.map((r, i) => {
        const best = i === 0 && gainPct(r) >= BEST_FROM;
        return (
        <li key={r.pokemon.id}>
          <button className="seed" data-best={best || undefined} onClick={()=>onOpen(r.pokemon.id)}>
            <PokemonSprite species={r.pokemon.species} size={best ? 68 : 52} isShiny={r.pokemon.isShiny}/>
            <span style={{flex:1,minWidth:0}}>
              {best && <span className="tag best" style={{marginBottom:4}}><Icon name="trend-up" size={14}/>Best choice</span>}
              <span style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"baseline"}}>
                <span style={{minWidth:0,fontSize:17,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={r.pokemon}/></span>
                <span style={{whiteSpace:"nowrap",textAlign:"right",fontSize:17,fontWeight:800,color:"var(--gain)"}}>+{shortNumber(r.gain)} Power</span>
              </span>
              <span style={{display:"flex",flexWrap:"wrap",columnGap:10,fontSize:13,color:"var(--text-secondary)"}}>
                <span style={{whiteSpace:"nowrap"}}>Reaches Lv. {r.to}</span>
                <span style={{marginLeft:"auto",whiteSpace:"nowrap"}}>{gainPct(r)}% more</span>
              </span>
              {r.unlock && <span style={{display:"block",fontSize:14,marginTop:5}}>Unlocks its Lv. {r.unlock} {unlockName(r.unlock)}</span>}
            </span>
          </button>
        </li>
        );
      })}
    </ol>
    {left > 0 && <button className="btn quiet wide" style={{marginTop:10,fontSize:14}} onClick={()=>setAll(true)}>Show {left} more</button>}
    </React.Fragment>
  );
}

// "On your team on 3 of 6 islands", or where it would get on it by the level it's going for
const napUse = r => r.uses.length ? `On your team on ${r.uses.length} of ${Object.keys(GAME.islands).filter(inPlan).length} islands` : r.busy ? "On your team only this week" : `Gets on your team at Lv. ${r.to}`;
const napWay = r => r.way >= 1 ? `Back at Lv. ${r.level}` : `${Math.max(1, Math.floor(r.way * 100))}% of the way to Lv. ${r.to}`;
// What the level gives their teams, as an average over the islands: under half a percent isn't worth a number
const napGives = r => r.share >= 0.005 ? `+${(r.share * 100).toFixed(1)}% strength at Lv. ${r.to}` : "";
const NAP_SHOWN = 5;
// Those no team uses today: who could one day (builds, from Island plan) or, without one, how strong they'd be.
// rows: [{pokemon, into, at, share, islands}] or [{pokemon, into, at, power}]
function NapFutureList({rows, label, ticket, onOpen}) {
  const [count, setCount] = useState(NAP_SHOWN), F = window.Formulas;
  return (
    <React.Fragment>
      <ol aria-label={label} style={{listStyle:"none",display:"grid",gap:10}}>
        {rows.slice(0, count).map(r => {
          const p = r.pokemon, level = F.levelWithExp(p, F.napExpPerDay(p.nature, ticket) * NAP_WEEK), what = `${r.into !== p.species ? `as ${r.into} ` : ""}at Lv. ${r.at}`;
          return (
            <li key={p.id}>
              <button className="seed" onClick={()=>onOpen(p.id)}>
                <PokemonSprite species={p.species} size={52} isShiny={p.isShiny}/>
                <span style={{flex:1,minWidth:0}}>
                  <span style={{display:"block",fontSize:17,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={p}/></span>
                  {r.islands && <span className="helps">{r.islands.map(n => <span key={n}><IslandPicture name={n} size={24} named/></span>)}</span>}
                  {r.share > 0 ? <span style={{display:"block",fontSize:14,fontWeight:800,color:"var(--gain)"}}>{`+${Math.max(0.1, r.share * 100).toFixed(1)}% strength ${what}`}</span>
                    : <span style={{display:"block",fontSize:14,fontWeight:700}}>{`${shortNumber(r.power)} Power ${what}`}</span>}
                  <span style={{display:"block",fontSize:14}}>{level > p.level ? `Back at Lv. ${level}` : "Less than a level in a week"}</span>
                </span>
                <Icon name="caret-right" size={14}/>
              </button>
            </li>
          );
        })}
      </ol>
      {rows.length > count && <button className="btn quiet wide" style={{marginTop:10,fontSize:14}} onClick={()=>setCount(c => c + 10)}>Show more ({shortNumber(rows.length - count)} left)</button>}
    </React.Fragment>
  );
}
function NapPickList({picks, onOpen}) {
  const [all, setAll] = useState(false), shown = picks.slice(0, all ? undefined : NAP_SHOWN);
  return (
    <React.Fragment>
      <ol aria-label="Best for Nap Island" style={{listStyle:"none",display:"grid",gap:10}}>
        {shown.map((r, i) => {
          const best = i === 0 && !r.busy, islands = r.uses.length || r.busy ? r.uses : r.joins, unlock = window.Formulas.nextUnlocks(r.pokemon)[0];
          return (
            <li key={r.pokemon.id}>
              <button className="seed" data-best={best || undefined} onClick={()=>onOpen(r.pokemon.id)}>
                <PokemonSprite species={r.pokemon.species} size={best ? 68 : 52} isShiny={r.pokemon.isShiny}/>
                <span style={{flex:1,minWidth:0}}>
                  {best && <span className="tag best" style={{marginBottom:4}}><Icon name="trend-up" size={14}/>Best choice</span>}
                  <span style={{display:"block",fontSize:17,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={r.pokemon}/></span>
                  <span style={{display:"block",fontSize:14,fontWeight:700}}>{napUse(r)}</span>
                  <span className="helps">{islands.map(n => <span key={n}><IslandPicture name={n} size={24} named/></span>)}</span>
                  <span style={{display:"block",fontSize:14,marginTop:5}}>{napWay(r)}{unlock <= r.to ? `: its ${unlockName(unlock)}` : ""}</span>
                  {napGives(r) && <span style={{display:"block",fontSize:14,fontWeight:800,color:"var(--gain)"}}>{napGives(r)}</span>}
                </span>
                <Icon name="caret-right" size={14}/>
              </button>
            </li>
          );
        })}
      </ol>
      {picks.length > shown.length && <button className="btn quiet wide" style={{marginTop:10,fontSize:14}} onClick={()=>setAll(true)}>Show {picks.length - shown.length} more</button>}
    </React.Fragment>
  );
}

// ── Events and Good Sleep Days ───────────────────────────────────────────────
// Dates are game days, "YYYY-MM-DD" (events.js)
const fullDay = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", {timeZone: "UTC", month: "short", day: "numeric", year: "numeric"});
const dayLabel = (d, long) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", {timeZone: "UTC", weekday: long ? "long" : "short", month: "short", day: "numeric"});
const daysUntil = (d, today) => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
const whenLabel = (start, end, today) => {
  const n = daysUntil(start, today);
  return today >= start && today <= end ? "Now" : n === 1 ? "Tomorrow" : `In ${n} days`;
};
// What to tell on Home: a Good Sleep Day or an event within a week
// except: the id of an event Home already shows
function eventNews(today = window.SleepEvents.gameDay(), except) {
  const E = window.SleepEvents, [g] = E.goodSleepDays(today, 1);
  const out = [];
  if (daysUntil(g.start, today) <= 7) out.push({icon: "moon", text: `Good Sleep Day ${dayLabel(g.start)} – ${dayLabel(g.end)} · full moon x${g.nights[1].power}`});
  for (const e of E.comingFrom(today)) if (e.id !== except && daysUntil(e.start, today) <= 7) out.push({icon: "calendar-star", text: e.start <= today ? `${e.name} is on now` : `${e.name} starts ${dayLabel(e.start)}`});
  return out;
}

// Sleep EXP for a helper on the team: about its sleep score each night (100 here), more or less with its Nature
const SLEEP_EXP = 100;
const sleepExpRate = nature => { const n = GAME.natures[nature] || {}; return n.buff === "EXP gains" ? 1.18 : n.nerf === "EXP gains" ? 0.82 : 1; };
let eventsIncense = null; // null: not chosen yet, so the page picks

// The next 13 Good Sleep Days (about a year) as a file the phone's calendar opens
function addMoonsToCalendar() {
  const text = window.SleepEvents.calendarFile(window.SleepEvents.gameDay());
  const url = URL.createObjectURL(new Blob([text], {type: "text/calendar"}));
  const a = document.createElement("a");
  a.href = url; a.download = "good-sleep-days.ics"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// How strong their best team is on each island during an event (DreamTeam.eventIslands), kept on this device until the
// Box, the pot, the recipe levels or the bonus change. {islands, of, partial}, null until something is known, or false.
const EVENT_ISLANDS_KEY = "pks_event_islands_v1", EVENT_ISLANDS_KEPT = 4;
const keptEventIslands = () => { const list = store.json(EVENT_ISLANDS_KEY); return Array.isArray(list) ? list : []; };
// This is the strength of an island everywhere in the app. e: an event to plan for, or null for this week.
function useEventIslands(e, today, roster, week) {
  const E = window.SleepEvents, ready = roster.length >= 5;
  const events = E.weekEvents(!e || today > e.start ? today : e.start);
  const bonuses = Object.fromEntries(Object.keys(GAME.islands).map(i => [i, E.joinBonus(events.filter(x => E.counts(x, i)))]));
  const ask = JSON.stringify({pot: week.pot, recipeLevel: week.recipeLevel, recipeLevels: week.recipeLevels, bonuses, parts: true}); // parts: since v120 the answer says what the strength is made of
  const key = React.useMemo(() => ready ? window.Sync.hash(ask + GAME.meta.updated + JSON.stringify(roster)) : "", [ask, roster, ready]);
  const [answer, setAnswer] = useState(null);
  const kept = React.useMemo(() => keptEventIslands().find(a => a.key === key), [key]);
  const now = answer && answer.key === key ? answer : kept, known = !!now && !now.partial;
  useEffect(() => {
    if (!key || known) return;
    const worker = new Worker("./dreamteam-worker.js"), {bonuses, ...week} = JSON.parse(ask);
    worker.onmessage = ({data}) => {
      const next = {key, partial: data.partial, ...(data.error ? {error: true} : data.found)};
      if (!data.partial) { worker.terminate(); if (!data.error) store.set(EVENT_ISLANDS_KEY, JSON.stringify([next, ...keptEventIslands().filter(a => a.key !== key)].slice(0, EVENT_ISLANDS_KEPT))); }
      setAnswer(next);
    };
    worker.onerror = () => setAnswer({key, error: true});
    worker.postMessage({game: GAME});
    worker.postMessage({eventIslands: bonuses, roster, week});
    return () => stopWorker(worker);
  }, [key, known]);
  return !ready || now?.error ? false : now || null;
}
// The islands Island plan has: the others change their favorite berries every week
const inPlan = island => !!GAME.islands[island] && !GAME.islands[island].expert && !GAME.islands[island].weeklyBerries;
// Strength always counts their area bonus on that island, when they've typed it: 1.9 with a bonus of 90%
const areaOf = (week, island) => week.areaBonus?.[island] >= 0 ? week.areaBonus[island] : null;
const withArea = (week, island) => 1 + (areaOf(week, island) || 0) / 100;
// "393,000 strength a day", always with the same drawing
const StrengthADay = ({n, when = "a day", about}) => <span className="strength"><Icon name="barbell" size={16}/><span><b>{about ? "About " : ""}{roughly(n)}</b> <span className="unit">strength {when}</span></span></span>;
// Parts rounded like their total (three figures), so what's seen adds up: the ones cut the most get what's missing
function partsOf(total, parts) {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(total)) - 2), whole = parts.map(n => Math.floor(n / unit));
  let left = Math.round(total / unit) - whole.reduce((a, b) => a + b, 0);
  parts.map((n, i) => [n / unit - whole[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { whole[i]++; left--; } });
  return whole.map((n, i) => n * unit || parts[i]);
}
// What a strength is made of. total, berries, skills and event come without the area bonus; every number shown has it.
function StrengthParts({total, berries, skills, event, eventName, bonus, island, onPlan}) {
  const by = 1 + (bonus || 0) / 100, more = n => `${n < 0 ? "−" : "+"}${roughly(Math.abs(n))}`, round = n => Number(n.toPrecision(3));
  const from = [["berries", berries, "var(--specialty-berries)"], ["skills", skills, "var(--specialty-skills)"], ["dishes", total - berries - skills, "var(--from-dishes)"]].filter(([, n]) => n >= 1);
  const shown = partsOf(total * by, from.map(([, n]) => n * by));
  return (
    <div className="strength-parts">
      <div className="from-bar" aria-hidden="true">{from.map(([name, n, color]) => <span key={name} style={{flex:`${n} 0 0`,background:color}}/>)}</div>
      <ul className="from-list">{from.map(([name, , color], i) => <li key={name}><b>{roughly(shown[i])}</b><i style={{background:color}}/>from {name}</li>)}</ul>
      <ul className="strength-of">
        {Math.abs(event) >= total * 0.001 && <li><span>Of it, from {eventName || "this week's event"}</span><b>{more(event * by)}</b></li>}
        {bonus > 0 && <li><span>Of it, from your area bonus of {bonus}%</span><b>{more(round(total * by) - round(total))}</b></li>}
        {bonus === null && <li><span>Your area bonus{island ? ` on ${island}` : ""}</span>{onPlan ? <button className="link" onClick={onPlan}>Type it</button> : <span>Not typed</span>}</li>}
      </ul>
    </div>
  );
}
// "142,000 strength a day" that says what it's made of when tapped. parts: as in StrengthParts; an answer kept from before v120
// has none, so it's only the number. note: small print under it
function StrengthTap({parts, note, ...rest}) {
  const number = <span><StrengthADay n={parts.total * (1 + (rest.bonus || 0) / 100)}/>{note && <span className="hint">{note}</span>}</span>;
  if (!(parts.berries >= 0)) return number;
  return (
    <details className="strength-tap" data-note={!!note || undefined}>
      <summary>{number}<Icon name="caret-down" size={14}/></summary>
      <StrengthParts total={parts.total} berries={parts.berries} skills={parts.skills} event={parts.event} {...rest}/>
    </details>
  );
}
const PICK_NAMES = {event: "the event", board: "the Board", variety: "variety"};
// Which island to choose for an event: the best for it, for the Board and for variety, then the rest (SleepEvents.whereToGo).
// found: what useEventIslands says; working: not known yet; strong: the islands with a strength; area: whether area bonuses count
function useWhereToGo(e, today, roster) {
  const [week] = useWeek();
  const found = useEventIslands(e, today, roster, week), working = found === null || !!found && found.partial;
  // Counted only when they typed it for every island: with some missing, those would look weaker than they are
  const names = Object.keys(GAME.islands).filter(inPlan);
  const area = names.every(i => week.areaBonus?.[i] >= 0);
  // plain: without the bonus, to compare; shown: the island's strength, the same number as in Island plan
  const strong = !found || working ? [] : found.islands.map(i => ({...i, plain: i.total, shown: i.total * withArea(week, i.island), bonus: areaOf(week, i.island), total: i.total * (area ? withArea(week, i.island) : 1)}));
  const during = window.SleepEvents.weekEvents(today > e.start ? today : e.start).map(x => x.name).join(" and ");
  return {found, working, names, area, strong, during, missing: names.filter(i => areaOf(week, i) === null).length, list: window.SleepEvents.whereToGo(e, strong, area)};
}
function WhereToGo({e, today, roster, onPlan, folded}) {
  const mine = openWeek().island;
  const E = window.SleepEvents, F = window.Formulas;
  const {found, working, area, strong, during, missing: untyped, list} = useWhereToGo(e, today, roster), picks = list.filter(i => i.picks.length), rest = list.filter(i => !i.picks.length);
  const board = list.find(i => i.picks.includes("board")); // only with every area bonus typed
  const byId = new Map(roster.map(p => [p.id, p])), lines = new Set(roster.map(p => F.candyOf(p.species)));
  const row = i => {
    const less = i.total && board && board !== i ? Math.round((1 - i.total / board.total) * 100) : 0;
    const missing = [...new Set(i.appear.map(F.candyOf))].filter(s => !lines.has(s));
    return (
      <li key={i.island} className="go-to" data-pick={i.picks.length > 0 || undefined} data-mine={i.island === mine || undefined}>
        <details>
          <summary>
            <IslandPicture name={i.island} size={52}/>
            <span style={{flex:1,minWidth:0}}>
              {i.island === mine && <span className="tag mine"><Icon name="map-pin" size={14}/>Your island</span>}
              {i.picks.length > 0 && <span className="tag"><Icon name="medal" size={14}/>Best for {E.listed(i.picks.map(k => PICK_NAMES[k]))}</span>}
              <b>{i.island}</b>
              {i.total > 0 && <StrengthADay n={i.shown}/>}
              <span className="hint">{[i.total && bonusWords(i.bonus), less > 0 && `${less}% less than ${board.island}`, e.appear && (i.appear.length ? `${i.appear.length} event Pokémon` : "No event Pokémon")].filter(Boolean).join(" · ")}</span>
            </span>
            <Icon name="caret-down" size={14}/>
          </summary>
          <div className="go-to-more">
            {i.appear.length > 0 && <React.Fragment>
              <p>{countText(i.appear.length, "event Pokémon", "event Pokémon")} appear more here.</p>
              {roster.length > 0 && missing.length > 0 && <p><b>Not in your Box yet:</b> {E.listed(missing)}{missing.length > 1 ? " and their evolutions" : " or its evolutions"}.</p>}
            </React.Fragment>}
            {i.team && <React.Fragment><h5>Your strongest team here</h5><TeamFaces members={i.team.map(id => ({id}))} byId={byId} size={42}/><StrengthParts {...i} total={i.plain} eventName={during}/></React.Fragment>}
            {!i.total && !working && roster.length >= 5 && <p>Its favorite berries change every week, so its strength can't be compared before you see them in the game.</p>}
          </div>
        </details>
      </li>
    );
  };
  if (!list.length && !working) return null;
  const body = (
    <React.Fragment>
      {found === false && <p className="hint">{roster.length < 5 ? "Add at least five Pokémon to see where your team is strongest too." : "Your strength on each island couldn't be worked out. Reload the app and try again."}</p>}
      {working ? <p role="status" className="hint">Working out your team on each island{found ? ` (${found.islands.length} of ${found.of})` : ""}…</p> : <React.Fragment>
        <ul style={{...listStyle, marginTop:8}}>{picks.map(row)}</ul>
        {strong.length > 0 && !area && <React.Fragment>
          <BonusesMissing n={untyped} onPlan={onPlan}/>
        </React.Fragment>}
      </React.Fragment>}
      {!working && (rest.length > 0 || strong.length > 0) && (
        <details style={{marginTop:6}}>
          <summary>{rest.length > 0 ? "Other islands" : "How the islands are chosen"}</summary>
          {rest.length > 0 && <ul style={listStyle}>{rest.map(row)}</ul>}
          {strong.length > 0 && <p className="hint" style={{fontSize:14,marginTop:10}}>
            {e.appear ? "For the event: the most event Pokémon without losing over 10% of your strength. " : ""}Strength is an estimate with this event's bonus and your area bonus, on an average of curries, salads and desserts. Your Dream Team's is for this week's own dish.
          </p>}
        </details>
      )}
    </React.Fragment>
  );
  return folded ? (
    <details className="go-fold">
      <summary><span>Where to go</span>{!working && picks.map(i => <IslandPicture key={i.island} name={i.island} size={30} named/>)}<Icon name="caret-down" size={14}/></summary>
      {body}
    </details>
  ) : <div style={{marginTop:14}}><h4 className="card-title">Where to go</h4>{body}</div>;
}

const bonusWords = bonus => bonus === null ? "No area bonus typed" : `With your +${bonus}%`;
// Which island is best for the Board depends on the bonus of each: it isn't said until they're all typed
const BonusesMissing = ({n, onPlan}) => (
  <div className="bonus-missing">
    <p><b>Best for the Board: not known yet.</b> It depends on your area bonuses, and {n} {n > 1 ? "islands don't" : "island doesn't"} have one typed.</p>
    <button className="btn quiet" onClick={onPlan}>Type my area bonuses</button>
  </div>
);
// Once the week has started and they've chosen, where to go is settled: folded from Monday, open again on Sunday
const goSettled = (week, today) => !!GAME.islands[week.island] && new Date(today + "T12:00:00Z").getUTCDay() !== 0;
// The same three islands in short, for Home. News: what else is on or about to start
function HomeEvents({e, today, roster, onGo}) {
  const news = eventNews(today, e?.id);
  if (!e && !news.length) return null;
  return (
    <section className="card home-go">
      <h2 className="card-title" style={{marginBottom:0}}>Events</h2>
      {e && <p style={{fontSize:14,color:"var(--text-secondary)"}}>{e.name}, {e.start <= today ? "on now" : `from ${dayLabel(e.start)}`}</p>}
      {e && <HomeWhereToGo e={e} today={today} roster={roster} onGo={onGo}/>}
      {news.map(n => <HomeRow key={n.text} icon={n.icon} onClick={()=>onGo(VIEWS.EVENTS)}>{n.text}</HomeRow>)}
      <HomeRow icon="calendar-star" onClick={()=>onGo(VIEWS.EVENTS)}>See all events</HomeRow>
    </section>
  );
}
function HomeWhereToGo({e, today, roster, onGo}) {
  const E = window.SleepEvents, {working, list, strong, area, during, missing} = useWhereToGo(e, today, roster), picks = list.filter(i => i.picks.length);
  const note = i => [i.total && bonusWords(i.bonus), e.appear && (i.appear.length ? `${i.appear.length} event Pokémon` : "No event Pokémon")].filter(Boolean).join(" · ");
  const settled = goSettled(openWeek(), today);
  if (!list.length && !working) return null;
  const body = (
    <React.Fragment>
      {working ? <p role="status" className="hint" style={{margin:"8px 0"}}>Working out your team on each island…</p> : <ul>
        {picks.map(i => (
          <li key={i.island}>
            <IslandPicture name={i.island} size={64}/>
            <span className="tag"><Icon name="check-circle" size={14}/>For {E.listed(i.picks.map(k => PICK_NAMES[k]))}</span>
            <b>{i.island}</b>
            {i.total > 0 ? <StrengthTap parts={{...i, total: i.plain}} note={note(i)} eventName={during} bonus={i.bonus} island={i.island} onPlan={()=>onGo(VIEWS.PLAN)}/> : <span className="hint">{note(i)}</span>}
          </li>
        ))}
      </ul>}
      {!working && strong.length > 0 && !area && <BonusesMissing n={missing} onPlan={()=>onGo(VIEWS.PLAN)}/>}
    </React.Fragment>
  );
  return settled ? (
    <details className="go-fold">
      <summary><span>Where to go</span>{!working && picks.map(i => <IslandPicture key={i.island} name={i.island} size={30} named/>)}<Icon name="caret-down" size={14}/></summary>
      {body}
    </details>
  ) : <React.Fragment><h3 className="home-sub">Where to go</h3>{body}</React.Fragment>;
}

// What an event gives, each as a drawing and a number
const GIVES_ICON = {ingredients: "carrot", skill: "lightning", levels: "trend-up", berries: "cherries", carry: "backpack", pot: "cooking-pot", dish: "bowl-food", energy: "battery-charging", shards: "diamond", candy: "candy", power: "moon-stars", exp: "arrow-fat-lines-up", gift: "gift", pokemon: "paw-print"};
const Gives = ({list}) => <ul className="gives">{list.map(g => <li key={g.kind + g.text} data-kind={g.kind}><span><Icon name={GIVES_ICON[g.kind]} size={20}/></span><span><b>{g.value}</b><small>{g.text}</small></span></li>)}</ul>;
function EventBonus({bonus}) {
  return (
    <div className="event-bonus">
      {window.SleepEvents.bonusParts(bonus).map(part => (
        <div key={part.who}>
          {part.who && <h4>{part.types.map(t => <TypeIcon key={t} type={t} size={22}/>)}{part.who}</h4>}
          <Gives list={part.gives}/>
        </div>
      ))}
      <p className="place">{(bonus.islands || []).map(i => <IslandPicture key={i} name={i} size={24}/>)}<span>Counted in your Dream Team{bonus.islands ? ` on ${window.SleepEvents.listed(bonus.islands)}` : ""}</span></p>
    </div>
  );
}
const eventExtras = e => [...(e.extras || []), ...(e.candyBoost ? [{kind: "candy", value: `x${e.candyBoost.exp}`, text: `EXP from candies, for x${e.candyBoost.shards} Dream Shards, up to ${e.candyBoost.perDay} a day`}] : [])];

// The one way to say what a night's x3 is, wherever it comes up
const POWER_SAYS = "A night's Drowsy Power is Snorlax's strength times your sleep score, and this multiplies that night's. Snorlax's own strength, your number on the Board, stays the same.";
// Who appears more in an event: once each, with the islands where it does
function EventMons({e, roster}) {
  const F = window.Formulas, lines = new Set(roster.map(p => F.candyOf(p.species))), at = new Map();
  for (const [island, list] of Object.entries(e.appear || {})) for (const s of list) at.set(s, [...(at.get(s) || []), island]);
  if (!at.size) return null;
  const mons = [...at].sort((a, b) => b[1].length - a[1].length), fresh = mons.filter(([s]) => roster.length && !lines.has(F.candyOf(s))).length;
  return (
    <details className="event-mons">
      <summary>{mons.length} Pokémon appear more{fresh > 0 ? `, ${fresh} not in your Box` : ""}</summary>
      <ul>{mons.map(([s, islands]) => (
        <li key={s} data-new={roster.length && !lines.has(F.candyOf(s)) || undefined}><PokemonSprite species={s} size={40}/><span><b>{s}</b><span className="on" role="img" aria-label={`On ${window.SleepEvents.listed(islands)}`}>{islands.map(i => <IslandPicture key={i} name={i} size={18}/>)}</span></span></li>))}</ul>
      {fresh > 0 && <p className="hint">The ones with a purple edge aren't in your Box yet, nor their evolutions.</p>}
    </details>
  );
}
// Four weeks from this Monday: each event as a bar under its days, the full moon's nights, and today
function EventCalendar({events, moons, today}) {
  const add = window.Sync.addDays, monday = window.Sync.mondayOfWeek({week: today}) && (() => { const d = new Date(today + "T00:00:00Z"); return add(today, -((d.getUTCDay() + 6) % 7)); })();
  const things = [...events.map(e => ({id: e.id, name: e.name, from: e.start, to: add(e.end, -1)})), ...moons.map(m => ({id: "moon", name: "Good Sleep Day", from: m.start, to: m.end, moon: true}))];
  const see = id => { const el = document.getElementById("event-" + id); el?.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}); el?.focus({preventScroll: true}); };
  return (
    <section className="card calendar" aria-label="The next four weeks">
      <div className="cal-days" aria-hidden="true">{[...(window.Spanish.on ? "LMXJVSD" : "MTWTFSS")].map((d, i) => <span key={i}>{d}</span>)}</div>
      {[0, 1, 2, 3].map(k => {
        const days = Array.from({length: 7}, (_, i) => add(monday, k * 7 + i)), here = things.filter(t => t.from <= days[6] && t.to >= days[0]).sort((a, b) => !!a.moon - !!b.moon || a.from.localeCompare(b.from));
        return (
          <div key={k} className="cal-week">
            {days.map((d, i) => <span key={d} className="cal-day" data-today={d === today || undefined} data-past={d < today || undefined} style={{gridColumn: i + 1}}><span className="sr-only">{dayLabel(d)}{d === today ? ", today" : ""}</span><span aria-hidden="true">{+d.slice(8) === 1 || k + i === 0 ? dayLabel(d).replace(/^\w+, /, "") : +d.slice(8)}</span></span>)}
            {here.map((t, r) => <button key={t.id + t.from} className="cal-bar" data-moon={t.moon || undefined} onClick={()=>see(t.id)} data-open={(t.from < days[0] ? "l" : "") + (t.to > days[6] ? "r" : "")}
              style={{gridRow: r + 2, gridColumn: `${Math.max(1, days.indexOf(t.from) + 1)} / ${t.to > days[6] ? 8 : days.indexOf(t.to) + 2}`}}>{t.moon && <Icon name="moon-stars" size={14}/>}<span>{t.name}</span></button>)}
          </div>
        );
      })}
    </section>
  );
}
function EventCard({e, today, roster, onGo}) {
  const last = new Date(Date.parse(e.end) - 864e5).toISOString().slice(0, 10), extras = eventExtras(e);
  const news = e.link && <a className="btn quiet wide" href={e.link} target="_blank" rel="noopener" style={{marginTop:12,textDecoration:"none",fontSize:14}}>Read the official news</a>;
  return (
    <section id={"event-" + e.id} tabIndex={-1} className="card event-card">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:10}}>
        <h3 style={{fontSize:17,fontWeight:800}}>{e.name}</h3>
        <span className="tag"><Icon name="calendar-blank" size={14}/>{whenLabel(e.start, last, today)}</span>
      </div>
      <p style={{display:"flex",alignItems:"center",gap:6,fontSize:14,fontWeight:600,color:"var(--text-secondary)",marginTop:2}}>
        <Icon name="calendar-star" size={16}/> {dayLabel(e.start)} – {dayLabel(last)}</p>
      {e.bonus && <EventBonus bonus={e.bonus}/>}
      {extras.length > 0 && <React.Fragment><h4 className="event-also">{e.bonus ? "Also" : "What it gives"}</h4><Gives list={extras}/>
        {extras.some(x => x.kind === "power") && <p className="hint" style={{fontSize:14,marginTop:6}}>{POWER_SAYS}</p>}</React.Fragment>}
      {(e.appear || e.bonus) && <WhereToGo e={e} today={today} roster={roster} onPlan={()=>onGo(VIEWS.PLAN)} folded={daysUntil(e.start, today) > 1}/>}
      {e.appear && <EventMons e={e} roster={roster}/>}
      {/* Everything it says, folded: what matters most is already above. Without that, it's all there is to show */}
      {e.notes.length === 0 ? news : e.bonus || extras.length ? (
        <details style={{marginTop:6}}>
          <summary>Everything about it</summary>
          <ul className="event-notes">{e.notes.map(n => <li key={n}>{n}</li>)}</ul>{news}
        </details>
      ) : <React.Fragment><ul className="event-notes" style={{marginTop:8}}>{e.notes.map(n => <li key={n}>{n}</li>)}</ul>{news}</React.Fragment>}
    </section>
  );
}

function EventsView({roster, onBack, onGo, onOpen}) {
  const E = window.SleepEvents, today = E.gameDay();
  const [gsd, after] = E.goodSleepDays(today, 2);
  const events = E.comingFrom(today);
  // By date: events on now or starting before the full moon come first
  const early = events.filter(e => e.start <= gsd.start), later = events.filter(e => e.start > gsd.start);
  const moonBonus = events.find(e => e.bonus && e.start <= gsd.moon && e.end > gsd.moon);
  const nightsExp = gsd.nights.reduce((a, n) => a + n.exp, 0);
  const gains = withIncense => expGains(roster, p => SLEEP_EXP * nightsExp * sleepExpRate(p.nature) * (withIncense ? 2 : 1));
  const plain = React.useMemo(() => gains(false), [roster, nightsExp]);
  // Without incense it may be less than a level for most: then the page opens with incense
  const weak = !plain.length || gainPct(plain[0]) < BEST_FROM;
  const [chosen, setIncenseState] = useState(eventsIncense);
  const incense = chosen === null ? weak : chosen;
  const setIncense = v => { eventsIncense = v; setIncenseState(v); };
  const withIncense = React.useMemo(() => gains(true), [roster, nightsExp]);
  const ranked = incense ? withIncense : plain;
  const exp = SLEEP_EXP * nightsExp;
  return (
    <div className="narrow work">
      <PageHead art={VIEWS.EVENTS} title="Events" onBack={onBack}>Full moons and what's on in the game</PageHead>
      <EventCalendar events={events} moons={[gsd, after]} today={today}/>

      <div className="work-cols">
      <div>
        {[...early, ...later].map(e => <EventCard key={e.id} e={e} today={today} roster={roster} onGo={onGo}/>)}
        {events.length === 0 && <Empty title="No events announced yet">When the game announces one, it shows here with what it changes for your team.</Empty>}
        <a className="btn quiet wide" href="https://www.pokemonsleep.net/en/news/" target="_blank" rel="noopener" style={{textDecoration:"none",fontSize:14,marginBottom:16}}>Official Pokémon Sleep news</a>
      </div>
      <div>
      <section id="event-moon" tabIndex={-1} className="card">
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:10}}>
          <h2 style={{fontSize:19,fontWeight:800}}>Good Sleep Day</h2>
          <span className="tag"><Icon name="calendar-blank" size={14}/>{whenLabel(gsd.start, gsd.end, today)}</span>
        </div>
        <p style={{margin:"2px 0 10px"}}>Full moon {dayLabel(gsd.moon)}: three nights with more Power and EXP.</p>
        <div style={{display:"grid",gap:6}}>
          {gsd.nights.map(n => (
            <div key={n.date} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 12px",borderRadius:"var(--radius-control)",
              background:n.date === gsd.moon ? "var(--info-bg)" : "var(--surface-alt)",fontWeight:n.date === gsd.moon ? 800 : 600}}>
              <Icon name={n.date === gsd.moon ? "moon-stars" : "moon"} size={18}/>
              <span style={{flex:1,whiteSpace:"nowrap"}}>{dayLabel(n.date)}</span>
              <span style={{textAlign:"right"}}>Power x{n.power}<span style={{display:"block",fontSize:13,fontWeight:600,color:"var(--text-secondary)"}}>EXP x{n.exp}</span></span>
            </div>
          ))}
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}>
          <button className="btn quiet" style={{flex:"1 1 auto",padding:"10px 8px",fontSize:14,whiteSpace:"nowrap"}} onClick={addMoonsToCalendar} aria-label="Add a full year of full moons to my calendar">
            <Icon name="calendar-plus" size={18}/> Add full year</button>
          <a className="btn quiet" style={{flex:"1 1 auto",padding:"10px 8px",fontSize:14,whiteSpace:"nowrap",textDecoration:"none"}} aria-label="Add this full moon to Google Calendar" href={E.googleCalendarLink(gsd)} target="_blank" rel="noopener">
            <Icon name="google-logo" size={18}/> Google Calendar</a>
        </div>
        <details style={{marginTop:10}}>
          <summary>How it works</summary>
          <p className="hint" style={{fontSize:14,marginTop:6}}>{POWER_SAYS} The full moon night is x4 on a Monday, x3 on a Tuesday, x2.5 on a Wednesday and x2 on other days. Next one: {dayLabel(after.moon)} (x{after.nights[1].power}).</p>
          <p className="hint" style={{fontSize:14,marginTop:6}}>Your calendar reminds you at 6 p.m. on the first night. Adding the year again updates it instead of doubling it.</p>
        </details>
      </section>

      <h2 className="bar" style={{marginTop:20}}>Your team for the full moon</h2>
      <div className="card">
        <h3 style={{fontSize:16,fontWeight:800}}>For Drowsy Power: your Dream Team</h3>
        <p style={{margin:"4px 0 12px"}}>The bonus multiplies Snorlax's strength, so your strongest team is still the best.</p>
        {moonBonus && (
          <p className="moon-bonus"><Icon name="calendar-star" size={18}/><span><b>{moonBonus.name}</b> is on that night, and your Dream Team counts its bonus{moonBonus.bonus.islands ? ` on ${E.listed(moonBonus.bonus.islands)}` : ""}.</span></p>
        )}
        <button className="btn quiet wide" onClick={()=>onGo(VIEWS.TEAM)}>See my Dream Team</button>
      </div>
      <div className="card" style={{marginTop:12}}>
        <h3 style={{fontSize:16,fontWeight:800}}>For EXP: who to bring</h3>
        <p style={{margin:"4px 0 10px"}}>Helpers on your team get {nightsExp}x the usual sleep EXP over the three nights: about {(exp * (incense ? 2 : 1)).toLocaleString()} with a sleep score of 100{incense ? ", with Growth Incense every night" : ""}.</p>
        <div className="chips seg" role="group" aria-label="Growth Incense">
          <button className="chip" aria-pressed={!incense} onClick={()=>setIncense(false)}>No incense</button>
          <button className="chip" aria-pressed={incense} onClick={()=>setIncense(true)}>Growth Incense</button>
        </div>
        {!roster.length ? <p className="hint">Add your Pokémon to see who gains the most.</p>
          : !incense && weak ? <p className="hint" style={{fontSize:14}}>About {exp.toLocaleString()} EXP is less than one level for most of them. Growth Incense doubles it.</p>
          : <ExpGainList ranked={ranked} count={3} most={6} label="Best for the full moon's EXP" onOpen={onOpen}/>}
        <p className="hint" style={{fontSize:13,marginTop:8}}>Swapping them in costs strength on those nights. Bring them if leveling matters more to you this week.</p>
      </div>

      </div>
      </div>
    </div>
  );
}

// Nap Island: who of those on their teams gets the most from a week there, and who is there now
const NAP_WEEK = 7;
let napTicket = null, napEarly = false, napLook = null; // kept while going to a Pokémon and back
// Who is on Nap Island, kept with the week (pks_week_v1) so it syncs between devices like it:
// [{id, since: game day "YYYY-MM-DD", ticket}]
const napStays = () => (openWeek().nap || []);
function useNapStays() {
  const [week, save] = useWeek();
  return [week.nap || [], nap => save({nap})];
}
// The week as it's saved, for the screens that only read or change a part of it: [week, save(patch)]
function useWeek() {
  const [week, setWeek] = useState(openWeek);
  useEffect(() => {
    const take = () => setWeek(openWeek());
    window.addEventListener("pks-week-arrived", take);
    return () => window.removeEventListener("pks-week-arrived", take);
  }, []);
  return [week, patch => {
    store.set(WEEK_KEY, JSON.stringify({...(store.json(WEEK_KEY) || {}), ...patch}));
    window.dispatchEvent(new Event("pks-week-saved")); // the cloud copy follows (useCloud)
    setWeek(openWeek());
  }];
}

function NapStayCard({stay, pokemon, today, onBack, onOpen}) {
  const F = window.Formulas, s = F.napStay(stay.since, today);
  const to = F.levelWithExp(pokemon, F.napExpPerDay(pokemon.nature, stay.ticket) * NAP_WEEK);
  const second = [to > pokemon.level && `About Lv. ${to} when it's back`, stay.ticket && "with a ticket"].filter(Boolean).join(" · ");
  return (
    <div className="nap-stay" data-ready={s.ready || undefined}>
      <div style={{display:"flex",alignItems:"center",gap:12}}>
        <button onClick={()=>onOpen(pokemon.id)} aria-label={`Open ${pokemon.name}`} style={{border:"none",background:"none",padding:0}}>
          <PokemonSprite species={pokemon.species} size={52} isShiny={pokemon.isShiny}/>
        </button>
        <span style={{flex:1,minWidth:0}}>
          <span style={{display:"block",fontSize:16,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={pokemon}/></span>
          <span style={{display:"block",fontSize:14,fontWeight:700}}>{s.ready ? "The full week is done: bring it back" : `Day ${s.days} of 7 · back ${dayLabel(s.readyOn)}`}</span>
          {second && <span className="hint" style={{display:"block"}}>{second[0].toUpperCase() + second.slice(1)}</span>}
          <span aria-hidden="true" style={{display:"block",height:6,borderRadius:3,background:"var(--surface)",marginTop:6}}>
            <span style={{display:"block",height:"100%",width:`${s.days / 7 * 100}%`,borderRadius:3,background:"var(--info)"}}/>
          </span>
        </span>
      </div>
      <button className={s.ready ? "btn wide" : "btn quiet wide"} style={{marginTop:10}} onClick={onBack}>It's back</button>
    </div>
  );
}

function NapIslandView({roster, onBack, onGoAdd, onOpen, notify}) {
  const F = window.Formulas, today = window.SleepEvents.gameDay();
    const setTicket = t => { napTicket = t; setTicketState(t); };
  const [stays, setStays] = useNapStays();
  const [ticket, setTicketState] = useState(napTicket ?? !!stays[0]?.ticket); // until chosen, as the one who is there now went
  const here = stays.map(s => ({stay: s, pokemon: roster.find(p => p.id === s.id)})).filter(x => x.pokemon);
  const away = new Set(here.map(x => x.pokemon.id));
  const [week] = useWeek(), boost = window.SleepEvents.candyBoost(today), raises = useRaises(roster, week, false, boost?.on ? boostPlan(boost.kind, today) : undefined); // the same as Home, so it's worked out once
  const found = useNapPicks(roster, raises === null);
  // Without teams to look at (under five Pokémon), who gains the most Power
  const plain = React.useMemo(() => found === false ? expGains(roster, p => F.napExpPerDay(p.nature, ticket) * NAP_WEEK) : [], [roster, ticket, found]).filter(r => !away.has(r.pokemon.id));
  const picks = React.useMemo(() => found ? F.napOrder(roster, found, ticket, thisWeeksTeam(week, raises)) : [], [roster, found, ticket, week, raises]).filter(r => !away.has(r.pokemon.id));
  // The filters work on both lists. Early investments only looks among those with a way to go
  const [early, setEarlyState] = useState(napEarly), [look, setLookState] = useState(napLook || NO_LOOK);
  const setEarly = v => { napEarly = v; setEarlyState(v); }, setLook = patch => { napLook = {...look, ...patch}; setLookState(napLook); };
  const looking = !!look.text.trim() || lookCount(look) > 0, fits = r => fitsLook(r.pokemon, look);
  const pool = roster.filter(p => p.level < F.TOP_LEVEL && !away.has(p.id) && (!early || F.isEarly(p)));
  const plan = useIslandPlan(roster, !early || found === null), planning = early && plan !== false && !plan?.builds;
  const builds = early && plan && plan.builds ? plan.builds.map(b => ({pokemon: pool.find(p => p.id === b.id), into: b.into, at: b.to, share: b.share, islands: plan.islands.filter(i => b.gains[i.island] / i.total >= 0.01).map(i => i.island)}))
    .filter(b => b.pokemon && fits(b)).sort((a, b) => b.share - a.share) : [];
  const future = React.useMemo(() => early || looking ? F.futureOrder(pool) : [], [roster, stays, early, looking]);
  const listed = new Set((early ? builds : picks).map(r => r.pokemon.id)), others = future.filter(r => !listed.has(r.pokemon.id) && fits(r));
  const listKey = JSON.stringify([ticket, early, look]);
  const free = picks.filter(r => !r.busy), busy = picks.filter(r => r.busy), freeHere = free.filter(fits), busyHere = busy.filter(fits), ranked = found === false ? plain : free;
  const [picking, setPicking] = useState(false);
  const [pick, setPick] = useState({id: "", since: today});
  const choices = React.useMemo(() => {
    const top = ranked.slice(0, 8).map(r => r.pokemon), topIds = new Set(top.map(p => p.id));
    return {top, rest: roster.filter(p => !topIds.has(p.id) && !away.has(p.id)).sort((a, b) => (a.name || "").localeCompare(b.name || ""))};
  }, [ranked, roster, stays]);
  function send() {
    if (!pick.id) return;
    setStays([...stays.filter(s => s.id !== pick.id), {id: pick.id, since: pick.since > today ? today : pick.since, ticket}]);
    setPick({id: "", since: today}); setPicking(false);
  }
  function back(x) {
    const before = stays;
    setStays(stays.filter(s => s !== x.stay));
    notify(`${x.pokemon.name} is back. Update its level.`, () => setStays(before));
    onOpen(x.pokemon.id);
  }
  if (roster.length === 0) return (
    <div className="narrow">
      <PageHead art={VIEWS.NAP} title="Nap Island" onBack={onBack}/>
      <Empty title="Nobody to send yet" action="Add Pokémon" onAction={onGoAdd}>Add the Pokémon you have in the game, then see here who to send to Nap Island.</Empty>
    </div>
  );
  const ago = daysUntil(today, pick.since);
  return (
    <div className="narrow nap-page">
      <PageHead art={VIEWS.NAP} title="Nap Island" onBack={onBack}>Who is there, and who to send</PageHead>

      <div className="chips seg" role="group" aria-label="Relaxing Nap Ticket">
        <button className="chip" aria-pressed={!ticket} onClick={()=>setTicket(false)}>No ticket</button>
        <button className="chip" aria-pressed={ticket} onClick={()=>setTicket(true)}>With a ticket</button>
      </div>

      <div className="nap-cols">
      <div>
      <h2 className="bar">On Nap Island now</h2>
      <section className="card" style={{marginBottom:16}}>
        {here.length > 0 && <div style={{display:"grid",gap:8}}>
          {here.map(x => <NapStayCard key={x.pokemon.id} stay={x.stay} pokemon={x.pokemon} today={today} onBack={()=>back(x)} onOpen={onOpen}/>)}
        </div>}
        {picking ? (
          <div style={{marginTop:here.length ? 12 : 0}}>
            <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
              <div className="field" style={{flex:"2 1 180px",marginBottom:8}}>
                <label htmlFor="nap-who">{here.length ? "Who else did you send?" : "Who did you send?"}</label>
                <select id="nap-who" value={pick.id} onChange={e=>setPick({...pick, id: e.target.value})}>
                  <option value="">Choose a Pokémon</option>
                  {choices.top.length > 0 && <optgroup label="Best for Nap Island">
                    {choices.top.map(p => <option key={p.id} value={p.id}>{p.name} · Lv. {p.level}</option>)}
                  </optgroup>}
                  <optgroup label="Everyone else">
                    {choices.rest.map(p => <option key={p.id} value={p.id}>{p.name} · Lv. {p.level}</option>)}
                  </optgroup>
                </select>
              </div>
              <div className="field" style={{flex:"1 1 120px",marginBottom:8}}>
                <label htmlFor="nap-since">Sent on</label>
                <input id="nap-since" type="date" value={pick.since} max={today} aria-describedby="nap-since-text" onChange={e=>setPick({...pick, since: e.target.value || today})}/>
                <span id="nap-since-text" className="hint" style={{display:"block",marginTop:5}}>{dayLabel(pick.since)} · {ago <= 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`}</span>
              </div>
            </div>
            <p className="hint" style={{marginBottom:10}}>{ticket ? "With a Relaxing Nap Ticket." : "No ticket."} Change it at the top.</p>
            <div style={{display:"flex",gap:8}}>
              <button className="btn" style={{flex:1}} disabled={!pick.id} onClick={send}>Save</button>
              <button className="btn quiet" onClick={()=>setPicking(false)}>Cancel</button>
            </div>
          </div>
        ) : here.length ? (
          <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>setPicking(true)}>I sent someone else too</button>
        ) : (
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}>
            <span className="hint" style={{fontSize:15}}>Nobody yet.</span>
            <button className="btn quiet" onClick={()=>setPicking(true)}><Icon name="island" size={18}/> I sent one</button>
          </div>
        )}
      </section>
      </div>

      <div>
        <h2 className="bar">Who to send</h2>
        <p className="hint" style={{fontSize:14,margin:"0 2px 14px"}}>
          A week there {ticket ? "with a Relaxing Nap Ticket " : ""}gives {(150 * NAP_WEEK * (ticket ? 4 : 1)).toLocaleString()} EXP, whatever its level. Bring it back after 7 days: before that it gets half.
        </p>
        <div className="chips fit seg" role="group" aria-label="Who to look for">
          <button className="chip" aria-pressed={!early} onClick={()=>setEarly(false)}>For your teams</button>
          <button className="chip" aria-pressed={early} onClick={()=>setEarly(true)}>Early investments</button>
        </div>
        <div style={{display:"flex",gap:8,marginBottom:10}}>
          <input type="search" value={look.text} onChange={e=>setLook({text: e.target.value})} aria-label="Search who to send" placeholder="Name or species" style={{flex:1,minWidth:0}}/>
          <FilterButton look={look} pool={pool} onChange={setLook}/>
        </div>
        <QuickFilters look={look} shiny={pool.some(p => p.isShiny)} onChange={setLook}/>
        {early ? <React.Fragment>
          <p className="hint" style={{fontSize:14,margin:"0 2px 14px"}}>{`Those that can still evolve or are under Lv. ${F.EARLY_LEVEL}, by what they'd add to your teams once evolved and at Lv. 60.`}</p>
          {planning && <p role="status" className="hint" style={{fontSize:14,margin:"0 2px"}}>Looking at what each could become…</p>}
          {builds.length > 0 && <NapFutureList key={listKey} rows={builds} label="Early investments" ticket={ticket} onOpen={onOpen}/>}
        </React.Fragment>
          : found === null ? <p role="status" className="hint" style={{fontSize:14,margin:"0 2px"}}>Looking at your teams on every island…</p>
          : found === false ? <ExpGainList ranked={plain.filter(fits)} label="Best for Nap Island" onOpen={onOpen}/>
          : <React.Fragment>
            <p className="hint" style={{fontSize:14,margin:"0 2px 14px"}}>Only those on your strongest teams, or about to be. Who's on Nap Island can't be on your team.</p>
            <NapPickList key={listKey} picks={freeHere} onOpen={onOpen}/>
            {!looking && free.length === 0 && busy.length > 0 && <p className="card">Everyone worth sending is on this week's team.</p>}
            {busyHere.length > 0 && <details style={{marginTop:14}}>
              <summary>On this week's team ({busyHere.length})</summary>
              <p className="hint" style={{fontSize:14,margin:"6px 2px 10px"}}>They'd leave it for the week. Better when you change islands.</p>
              <NapPickList key={listKey} picks={busyHere} onOpen={onOpen}/>
            </details>}
            {!looking && picks.length === 0 && <p className="card">Nobody on your teams gains strength from a week there.</p>}
          </React.Fragment>}
        {others.length > 0 && !planning && found !== null && (early || found) && <React.Fragment>
          <h3 style={{fontSize:15,margin:"18px 2px 4px"}}>{looking ? "Others that match" : "Others with a future"}</h3>
          <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{early ? "They wouldn't change your strongest teams much. The strongest at Lv. 60 go first." : "Your strongest teams don't use them. The strongest at Lv. 60 go first."}</p>
          <NapFutureList key={listKey} rows={others} label="Others" ticket={ticket} onOpen={onOpen}/>
        </React.Fragment>}
        {looking && !planning && found !== null && !pool.some(p => fitsLook(p, look)) && <p className="card">Nobody in your Box matches, or they can't go any higher.</p>}
        {early && !looking && !planning && !builds.length && !others.length && <p className="card">Nobody in your Box can still evolve or is under Lv. 30.</p>}
        {!early && !looking && found === false && ranked.length === 0 && <div className="card" style={{textAlign:"center"}}>Everyone is at the highest level we can count.</div>}
      </div>
      </div>
    </div>
  );
}

// One Pokémon over the whole screen, opened from the Box. `list` is what the arrows go through.
// Whether its numbers are any good, in words: its place in the Box by Power now, and in what it's made for
const PART_OF = {Berries: "berries", Ingredients: "ingredients", Skills: "skill"};
function boxPlace(roster, p) {
  const mine = powerOf(p), part = PART_OF[p.specialty], place = (list, of) => list.filter(x => x.id !== p.id && of(powerOf(x)) > of(mine)).length + 1;
  const kind = part ? roster.filter(x => x.specialty === p.specialty) : [];
  return {of: roster.length, place: place(roster, x => x.total), kind: kind.length, kindPlace: part && place(kind, x => x[part])};
}
function Verdict({pokemon: p, roster}) {
  const x = React.useMemo(() => boxPlace(roster, p), [roster, p]);
  if (x.of < 5) return null;
  const top = x.place / x.of, first = x.place === 1 ? "The strongest in your Box" : x.place <= 10 || top <= 0.1 ? `Number ${x.place} of your ${x.of.toLocaleString()}`
    : top <= 0.5 ? "In the stronger half of your Box" : "In the weaker half of your Box";
  const sp = GAME.species[p.species], gives = p.specialty === "Berries" ? `${sp?.berry} berries` : p.specialty === "Ingredients" ? sp?.ingredient0?.[0]?.ingredient : p.specialty === "Skills" ? p.mainSkill : "";
  return (
    <p className="verdict" data-top={x.place <= 10 && top <= 0.5 || undefined}>
      <Icon name={x.place <= 10 && top <= 0.5 ? "medal" : "scales"} size={24}/>
      <span><b>{first}, by Power now</b>
        {x.kind > 1 && gives && <small>{x.kindPlace === 1 ? "Your best" : `Number ${x.kindPlace}`} of {x.kind} {p.specialty === "Skills" ? "Skills specialists" : `for ${p.specialty}`}. It's here for its {gives}.</small>}</span>
    </p>
  );
}
// Where it's used, from what the other screens already worked out (nothing new is worked out here)
function WhereItHelps({pokemon: p, roster, onGo}) {
  const [week] = useWeek(), raises = useRaises(roster, week, true), plan = useIslandPlan(roster, true);
  const dishes = useDishTeams(roster, week, week.meal, true);
  const islands = (plan?.islands || []).filter(x => x.island !== week.island && Object.values(x.teams || {[0]: x.team}).some(t => t.includes(p.id))).map(x => x.island);
  const cooks = (dishes?.dishes || []).filter(d => d.members?.some(m => m.id === p.id)).map(d => d.name), build = plan?.builds?.find(b => b.id === p.id);
  const some = (list, n = 3) => list.slice(0, n).join(", ") + (list.length > n ? ` and ${list.length - n} more` : "");
  const rows = [
    raises?.team && [VIEWS.TEAM, "poke-dream", raises.team.includes(p.id) ? "In your strongest team this week" : "Not in your strongest team this week", week.island, raises.team.includes(p.id)],
    plan?.islands?.length && [VIEWS.PLAN, "map-trifold", islands.length ? `In your team on ${countText(islands.length, "other island")}` : "Not in your team on any other island", some(islands), islands.length > 0],
    build && [VIEWS.PLAN, "trend-up", `Worth building${build.into !== p.species ? ` into ${build.into}` : ""}`, `At Lv. ${build.to} it would make some teams stronger`, true],
    cooks.length > 0 && [VIEWS.DISHES, "cooking-pot", `Helps cook ${countText(cooks.length, "dish", "dishes")}`, some(cooks), true],
  ].filter(Boolean);
  if (roster.length < 5) return null;
  return (
    <section aria-label="Where it helps you">
      <h3 className="bar">Where it helps you</h3>
      <div className="helps">
        {rows.map(([to, icon, title, text, yes]) => (
          <ScreenLink key={title} to={to} onGo={onGo} data-yes={yes || undefined}><Icon name={icon} size={22}/><span><b>{title}</b>{text && <small>{text}</small>}</span><Icon name="caret-right" size={16}/></ScreenLink>
        ))}
        {!raises?.team && <ScreenLink to={VIEWS.TEAM} onGo={onGo}><Icon name="poke-dream" size={22}/><span><b>See your Dream Team</b><small>Open it to know if it's in this week's team</small></span><Icon name="caret-right" size={16}/></ScreenLink>}
        {!plan?.islands?.length && <ScreenLink to={VIEWS.PLAN} onGo={onGo}><Icon name="map-trifold" size={22}/><span><b>See your Island plan</b><small>Open it to know which islands it helps on</small></span><Icon name="caret-right" size={16}/></ScreenLink>}
      </div>
    </section>
  );
}

function PokemonSheet({pokemon, list, roster, onGo, atLevel, onShow, onClose, onEdit, onRemove, onUpdateIngredient, onDone}) {
  const frame = useRef(), body = useRef();
  const power = powerOf(pokemon, atLevel || "now");
  const at = list.findIndex(p => p.id === pokemon.id);
  const step = by => { const next = list[at + by]; if (next) onShow(next.id); };
  const [removing, setRemoving] = useState(false), trash = useRef();
  const keepIt = () => { setRemoving(false); setTimeout(() => trash.current?.focus()); };
  useEffect(() => { body.current?.scrollTo(0, 0); setRemoving(false); }, [pokemon.id]);
  useEffect(() => {
    const before = document.activeElement, scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    frame.current?.focus();
    return () => { document.body.style.overflow = scroll; before?.focus?.({preventScroll: true}); };
  }, []);
  const onKey = e => {
    if (e.key === "Escape") removing ? keepIt() : onClose();
    if (removing || /^(INPUT|SELECT)$/.test(e.target.tagName)) { if (e.key !== "Tab") return; }
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
    if (e.key === "Tab") {
      // Keep the focus inside
      const all = [...frame.current.querySelectorAll("a[href], button:not(:disabled), input, summary, select")], first = all[0], last = all[all.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === frame.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  return (
    <div className="sheet" onClick={e=>{ if (e.target === e.currentTarget) onClose(); }}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label={pokemon.name} tabIndex={-1} onKeyDown={onKey} style={{outline:"none"}}>
        <div ref={body} className="sheet-body">
          <div key={pokemon.id} className="sheet-cols in">
          <div>
            <MonHead pokemon={pokemon} size={64}/>
            <Verdict pokemon={pokemon} roster={roster}/>
            <PokemonStats pokemon={pokemon} power={power} atLevel={atLevel > pokemon.level ? atLevel : null} barMax={Math.max(1, power.berries, power.ingredients, power.skill)} onUpdateIngredient={onUpdateIngredient}/>
          </div>
          <div>
            <WhereItHelps pokemon={pokemon} roster={roster} onGo={onGo}/>
            <LevelUp key={pokemon.species + pokemon.level} pokemon={pokemon} onDone={onDone}/>
            <WhatChanged pokemon={pokemon} onDone={onDone}/>
            <div className="sheet-last"><button ref={trash} className="btn danger" onClick={()=>setRemoving(true)}><Icon name="trash" size={18}/> Remove from my Box</button></div>
          </div>
          </div>
        </div>
        {removing ? (
          <div className="sheet-foot" data-sure role="group" aria-label={`Remove ${pokemon.name}?`}>
            <b>Remove {pokemon.name}?</b>
            <button className="btn quiet" autoFocus onClick={keepIt}>Cancel</button>
            <button className="btn danger solid" onClick={()=>onRemove(pokemon.id)}><Icon name="trash" size={18}/> Remove</button>
          </div>
        ) : (
        <div className="sheet-foot">
          <button className="back" onClick={onClose}><Icon name="caret-left" size={16}/> Back</button>
          <span style={{flex:1,display:"flex",justifyContent:"center",gap:8}}>
            <button aria-label="Previous Pokémon" disabled={at <= 0} onClick={()=>step(-1)} style={{padding:"8px 12px",opacity:at <= 0 ? 0.5 : 1}}><Icon name="caret-left" size={18}/></button>
            <button aria-label="Next Pokémon" disabled={at < 0 || at >= list.length - 1} onClick={()=>step(1)} style={{padding:"8px 12px",opacity:at >= list.length - 1 ? 0.5 : 1}}><Icon name="caret-right" size={18}/></button>
          </span>
          <button onClick={()=>onEdit(pokemon)}><Icon name="pencil-simple" size={16}/> Edit</button>
        </div>
        )}
      </div>
    </div>
  );
}

// ── Species Autocomplete ──────────────────────────────────────────────────────
function SpeciesInput({value, onSelect, id = "species", need}) {
  const [text, setText] = useState(value || "");
  const [open, setOpen] = useState(false);
  useEffect(() => setText(value || ""), [value]);

  // Any part of the name works. The one typed goes first, then names starting with it, and event forms after the usual one
  const q = plainText(text.trim());
  const matches = q && GAME
    ? Object.keys(GAME.species).filter(s => plainText(s).includes(q))
        .sort((a, b) => (plainText(b) === q) - (plainText(a) === q) || plainText(b).startsWith(q) - plainText(a).startsWith(q) || dexNumber(a) - dexNumber(b) || a.length - b.length).slice(0, 12)
    : [];
  const choose = s => { onSelect(s); setText(s); setOpen(false); };

  return (
    <div className="field" style={{position:"relative"}} onBlur={e=>{ if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); if (value) setText(value); } }}>
      <label htmlFor={id}>Pokémon{need}</label>
      <div style={{position:"relative"}}>
        <span style={{position:"absolute",left:8,top:"50%",transform:"translateY(-50%)",display:"grid"}}>
          {GAME?.species?.[value] && text === value ? <PokemonSprite species={value} size={32}/> : <Icon name="search" size={18} style={{color:"var(--text-muted)",margin:"0 6px"}}/>}
        </span>
        <input id={id} value={text} placeholder="Type its name, e.g. Pikachu" autoComplete="off" style={{paddingLeft:48}}
          onChange={e => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          onKeyDown={e => { if (e.key === "Enter" && open && matches.length) { e.preventDefault(); choose(matches[0]); } if (e.key === "Escape") setOpen(false); }}/>
      </div>
      {open && q && text !== value && (
        <div className="autocomplete-list">
          {matches.map(s => (
            <button type="button" key={s} className="autocomplete-item" onClick={() => choose(s)}>
              <PokemonSprite species={s} size={36}/>
              <span><b>{s}</b><span className="hint" style={{display:"block"}}>{GAME.species[s].specialty === "All" ? "All-rounder" : GAME.species[s].specialty}</span></span>
            </button>
          ))}
          {matches.length === 0 && <div style={{padding:14}} className="hint">No Pokémon with that name. Check the spelling.</div>}
        </div>
      )}
    </div>
  );
}

// ── Data Entry Form ───────────────────────────────────────────────────────────
const EMPTY_FORM = {
  species: "", name: "", level: "", rp: "", freqMins: "", freqSecs: "",
  carryLimit: "", nature: "", mainSkill: "", mainSkillLevel: "1",
  sub10: "", sub25: "", sub50: "", sub70: "", sub80: "",
  ing30: "", ing60: "", metOn: "", isShiny: false, minted: false
};

const RECORD_STEPS = [
  ["eye", "Open a Pokémon", "Scroll until Frequency is right below its small picture. Two ingredients should show beside it"],
  ["record", "Record the screen", "Start your phone's recorder and swipe through your Pokémon, a second on each one"],
  ["video-camera", "Choose the video", "Stop recording and pick it here. Screenshots work too, several at once"],
  ["calendar-blank", "Want its Date Met too?", "While you record, scroll down until you see it and stay a second"],
];

// How the scan is going, for the bar at the top. It's kept outside React's state because it changes
// several times a second and a Box of 500 shouldn't be drawn again each time.
const scanNow = {
  state: null, // {busy, part, count, phase} | {done: how many} | {failed: true}
  listeners: new Set(),
  set(s) {
    if (s?.done && !scanNow.state?.done) window.Sound.play("done");
    scanNow.state = s; scanNow.listeners.forEach(f => f());
  },
  listen(f) { scanNow.listeners.add(f); return () => scanNow.listeners.delete(f); },
};

// Follows the user to every screen while a recording is read, and takes them back to it.
function ScanBar({onOpen}) {
  const s = React.useSyncExternalStore(scanNow.listen, () => scanNow.state);
  if (!s) return null;
  const percent = s.busy ? Math.round(s.part * 100) : 100;
  const text = s.failed ? "The scan couldn't start" : s.busy ? (s.phase === "loading" ? "Getting the scan ready…" : `Reading your recording… ${s.count} found`)
    : s.done ? `${s.done} Pokémon found` : "No Pokémon found";
  return (
    <button className="scan-bar" onClick={onOpen} aria-label={`${text}${s.busy ? `, ${percent}%` : ""}. Open the scan`}>
      <span className="scan-bar-text"><span>{s.done > 0 && !s.busy && <Icon name="check" size={15} style={{verticalAlign:"-2px",marginRight:4}}/>}{text}</span><span>{s.busy ? `${percent}%` : s.done ? "Review" : "Open"}</span></span>
      {s.busy && <span className="scan-bar-track"><span style={{width: `${percent}%`}}/></span>}
    </button>
  );
}

// Reads a recording or screenshots on this device and lets the user approve what was found.
function RecordingScan({roster, onApply, onSaveCopy}) {
  const [work, setWork] = useState(null);     // {part, found, phase} while reading
  const [result, setResult] = useState(null); // {found, problems, pages}
  const [picks, setPicks] = useState({});     // key -> {on, as, species, isShiny}
  const [looks, setLooks] = useState({});     // "scan|key|species" -> whether its colors look shiny (true/false/null)
  const [error, setError] = useState("");
  const [whole, setWhole] = useState(false);  // the recording has the whole Box: what isn't in it goes
  const [stay, setStay] = useState({});       // id -> true: it isn't in the recording, but it stays
  const [asking, setAsking] = useState(false);
  const abort = useRef(null), input = useRef(null);
  useEffect(() => () => { abort.current?.abort(); scanNow.set(null); }, []);
  useEffect(() => {
    scanNow.set(work ? {busy: true, part: work.part, count: work.found.length, phase: work.phase} : result ? {done: result.found.length} : error ? {failed: true} : null);
  }, [work, result, error]);

  // Reloading or closing would lose it, so the browser asks first
  const atRisk = !!work || !!result?.found.length;
  useEffect(() => {
    if (!atRisk) return;
    const ask = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [atRisk]);

  async function start(files) {
    if (!files.length) return;
    const before = result; // another recording adds to what the first ones found
    const ctrl = abort.current = new AbortController();
    setError(""); setResult(null); if (!before) { setPicks({}); setStay({}); } setWork({part: 0, found: [], phase: "loading"});
    // Keeps the screen on. The phone lets go of it when another app opens, so ask again on return.
    let lock = null;
    const stayOn = async () => { if (!document.hidden) try { lock = await navigator.wakeLock?.request("screen"); } catch { /* not essential */ } };
    await stayOn();
    document.addEventListener("visibilitychange", stayOn);
    try {
      const r = await window.ScanReader.scanFiles(files, {into: before?.found, game: GAME, signal: ctrl.signal, onProgress: setWork});
      if (abort.current === ctrl) setResult({...r, problems: [...(before?.problems || []), ...r.problems], at: before?.at || Date.now()});
    } catch (e) {
      console.error(e);
      if (before) setResult(before);
      setError("The reader couldn't start. The first time, it needs an internet connection.");
    }
    document.removeEventListener("visibilitychange", stayOn);
    lock?.release?.().catch(() => {});
    setWork(null);
  }

  // What each Pokémon found is, unless the user says otherwise
  const P = window.ScanParse;
  const cards = React.useMemo(() => { const list = (result ? result.found : []).map(c => {
    const m = c.dateOnly ? P.matchCard(c.p, roster) : P.matchRoster(c.p, roster);
    const options = m.kind === "owned" ? [m.owned] : m.candidates || [];
    return {...c, kind: m.kind, options, guesses: m.kind === "owned" || c.dateOnly ? [] : P.guessSpecies(c.p, GAME)};
  }).filter(c => !c.dateOnly || c.options.length);
    // Two copies of one Pokémon are no question when the whole Box is there: the extra one goes
    if (whole) P.settleTwins(list.filter(c => c.kind === "unsure" && !c.dateOnly).map(c => ({c, p: c.p, candidates: c.options})), list.filter(c => c.kind === "owned").map(c => c.options[0].id))
      .forEach((owned, {c}) => { c.kind = "owned"; c.options = [owned]; });
    return list;
  }, [result, roster, whole]);
  const strangers = result ? result.found.filter(c => c.dateOnly && !cards.some(x => x.key === c.key)) : [];
  const patchOf = (c, owned) => P.ownedPatch(c.dateOnly ? {metOn: c.p.metOn} : c.p, owned, GAME);
  const pickOf = c => {
    const x = {as: c.kind === "owned" ? c.options[0].id : c.kind === "new" ? "new" : "", species: c.guesses.length === 1 ? c.guesses[0] : "", ...picks[c.key]};
    const owned = roster.find(p => p.id === x.as);
    x.owned = owned;
    // Its colors decide Shiny until the user ticks or unticks it
    const patch = owned && patchOf(c, owned);
    x.now = owned ? patch.species || owned.species : x.species; // evolved, its picture is the new one's
    x.lookKey = `${result?.at}|${c.key}|${x.now}`;
    x.looks = looks[x.lookKey] === true;
    x.isShiny = picks[c.key]?.isShiny ?? x.looks;
    x.markShiny = !!owned && !owned.isShiny && x.looks && x.isShiny;
    x.missing = P.missing(c.p, x.species).filter(f => f !== "mainSkill");
    x.empty = P.emptySlots(c.p, x.species) ? P.FIELDS.filter(f => f.startsWith("sub") && !c.p[f]) : [];
    x.changes = owned ? P.changes(patch, owned).filter(h => !["specialty", "berry"].includes(h.field))
      .concat(x.markShiny ? [{field: "isShiny", from: "no", to: true}] : []) : [];
    x.ready = owned ? x.changes.length > 0 : x.as === "new" && !!GAME.species[x.species] && !x.missing.length;
    x.on = x.ready && (picks[c.key]?.on ?? true);
    return x;
  };
  const set = (c, patch) => setPicks(s => ({...s, [c.key]: {...s[c.key], ...patch}}));
  const shinyCheck = (c, x) => (
    <label className="check">
      <input type="checkbox" checked={x.owned ? x.markShiny : x.isShiny} onChange={e=>set(c, {isShiny: e.target.checked})}/>
      <Icon name="sparkle" size={17} style={{color:"var(--gold-icon)"}}/>
      <span>{x.owned ? "Mark it shiny" : "It's shiny"}{x.looks && <span className="hint">Looks shiny from its colors</span>}</span>
    </label>
  );
  const rows = cards.map(c => ({c, x: pickOf(c)}));
  const chosen = rows.filter(r => r.x.on);
  const {gone: absent, unclear} = whole && result ? P.leftOut(rows.map(({c, x}) => ({p: c.p, owned: x.owned, isNew: x.as === "new" && x.on, candidates: c.options})), roster) : {gone: [], unclear: []};
  const gone = absent.filter(p => !stay[p.id]), total = roster.length - gone.length + chosen.filter(r => !r.x.owned).length;
  // One that looks shiny stays in view even unticked, so it can be ticked again
  const same = rows.filter(r => r.x.owned && !r.x.changes.length && !(r.x.looks && !r.x.owned.isShiny));
  const shown = rows.filter(r => !same.includes(r));
  // Ask the game's pictures whether each one's colors look shiny (shinylook.js)
  const lookFor = rows.filter(({c, x}) => c.colors && !(x.lookKey in looks) && GAME.species[x.now]);
  useEffect(() => {
    let live = true;
    for (const {c, x} of lookFor) window.ShinyLook?.looksShiny(c.colors, x.now, SPRITE_IDS?.[x.now])
      .then(v => { if (live) setLooks(s => x.lookKey in s ? s : {...s, [x.lookKey]: v}); });
    return () => { live = false; };
  }, [lookFor.map(r => r.x.lookKey).join()]);
  const FIELD = {level: "Level", rp: "RP", frequency: "Frequency", nature: "Nature", name: "Name", species: "Species", carryLimit: "Carry Limit", mainSkill: "Main Skill", mainSkillLevel: "Main Skill level", minted: "Mint used", isShiny: "Shiny", metOn: "Date Met"};
  const ingredientsSeen = (c, x) => Object.entries(P.ingredientsOf(c.p, x.species, {}, GAME));
  const nice = f => FIELD[f] || f.replace(/^sub(\d\d)$/, "Lv. $1 Sub Skill");
  const value = v => v === true ? "yes" : /^\d{4}-\d\d-\d\d$/.test(v) ? fullDay(v) : typeof v === "number" ? v.toLocaleString() : String(v ?? "empty");

  // A new one, as it would go into the Box
  const entryOf = (c, x, i, stamp) => {
    const sp = GAME.species[x.species];
    return {id: `scan_${stamp}_${i}_${x.species.replace(/[^a-zA-Z0-9]/g, "")}`, name: c.p.name, species: x.species, specialty: sp.specialty, berry: sp.berry,
      ...P.patchFrom(c.p, null), mainSkill: sp.mainSkill, isShiny: !!x.isShiny, ingredients: P.ingredientsOf(c.p, x.species, {}, GAME)};
  };
  const arrivals = new Map(rows.filter(r => r.x.as === "new" && r.x.ready).map(({c, x}, i) => [c.key, entryOf(c, x, i, result?.at)]));
  const teams = useNewcomers(roster, [...arrivals.values()]), withOthers = React.useMemo(() => [...roster, ...arrivals.values()], [roster, JSON.stringify([...arrivals.values()])]);

  function apply() {
    const taken = new Set(), stamp = Date.now();
    const entries = chosen.map(({c, x}, i) => {
      if (x.owned) {
        if (taken.has(x.owned.id)) return null;
        taken.add(x.owned.id);
        const patch = {...patchOf(c, x.owned), ...(x.markShiny && {isShiny: true})};
        return {...x.owned, ...patch, _update: Object.keys(patch)};
      }
      return entryOf(c, x, i, stamp);
    }).filter(Boolean);
    if (gone.length) onSaveCopy();
    onApply(entries, gone.map(p => p.id));
    setResult(null); setPicks({}); setStay({}); setAsking(false); setWhole(false);
  }

  const wholeCheck = roster.length > 0 && (
    <label className="check">
      <input type="checkbox" checked={whole} onChange={e=>setWhole(e.target.checked)}/>
      <Icon name="package" size={17}/>
      <span>This is my whole Box<span className="hint">Those that aren't in the recording leave your Box. You see who before anything is removed</span></span>
    </label>
  );
  const picker = <input ref={input} type="file" accept="video/*,image/*" multiple style={{display:"none"}} onChange={e=>{ const f = [...e.target.files]; e.target.value = ""; start(f); }}/>;

  if (work) return (
    <div className="card scan-card" role="status" aria-live="polite">
      <div className="display" style={{fontSize:17,fontWeight:700}}>{work.phase === "loading" ? "Getting ready…" : `Reading… ${work.found.length} found`}</div>
      <div style={{fontSize:14,color:"var(--text-secondary)",margin:"2px 0 10px"}}>{work.phase === "loading" ? "The first time, it downloads a few MB." : work.found.length ? work.found.slice(-3).join(", ") : "Looking for Pokémon"}</div>
      <div role="progressbar" aria-label="Reading" aria-valuenow={Math.round(work.part*100)} aria-valuemin={0} aria-valuemax={100} style={{height:8,borderRadius:8,background:"var(--surface-alt)",overflow:"hidden"}}>
        <div style={{width:`${work.part*100}%`,height:"100%",background:"var(--info)"}}/>
      </div>
      <div style={{fontSize:14,color:"var(--text-secondary)",marginTop:8}}>You can look at other screens meanwhile. If you open another app, it continues when you come back.</div>
      {work.phase === "reading" && <button className="btn quiet wide" style={{marginTop:8}} onClick={()=>abort.current?.abort()}>Stop and use what it found</button>}
    </div>
  );

  if (result) return (
    <div>
      <div className="card scan-card">
        <div className="display" style={{fontSize:17,fontWeight:700}}>{cards.length ? `${cards.length} Pokémon found` : "No Pokémon found"}</div>
        <div style={{fontSize:14,color:"var(--text-secondary)",lineHeight:1.5}}>
          {cards.length ? [chosen.length && `${chosen.length} to save`, same.length && `${same.length} already up to date`].filter(Boolean).join(" · ")
            : "Each one needs its Frequency, subskills and Nature on screen at the same time, with its small picture at the top."}
          {strangers.length > 0 && <div>Saw the Date Met of {strangers.map(c => c.p.name).join(", ")}, but not the rest of the page. Record it all to add it.</div>}
          {result.problems.length > 0 && <div style={{color:"var(--warn)"}}>Couldn't open: {result.problems.join(", ")}</div>}
        </div>
        {!cards.length && <button className="btn wide" style={{marginTop:12}} onClick={()=>setResult(null)}>Try again</button>}
      </div>
      {shown.map(({c, x}) => (
        <div key={c.key} className="card scan-card" style={x.on ? {borderColor:"var(--accent)"} : undefined}>
          <div style={{display:"flex",gap:12,alignItems:"flex-start"}}>
            <input type="checkbox" checked={x.on} disabled={!x.ready} aria-label={`Save ${c.p.name}`} onChange={e=>set(c, {on: e.target.checked})} style={{width:20,height:20,flexShrink:0,marginTop:2}}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:15,fontWeight:700}}>{c.p.name} <span style={{fontWeight:400,color:"var(--text-secondary)"}}>Lv. {c.p.level} · RP {c.p.rp.toLocaleString()}</span></div>
              <div className="scan-pics">
                <img src={c.picture} alt={`${c.p.name} in the recording`}/>
                {(x.owned || GAME.species[x.species]) && <PokemonSprite species={x.owned ? x.owned.species : x.species} size={56} isShiny={x.owned ? x.owned.isShiny || x.markShiny : x.isShiny}/>}
              </div>
              {x.owned && x.changes.map(h => <div key={h.field} style={{fontSize:14}}>{h.field !== "species" ? nice(h.field) : P.descendants(h.from, GAME).includes(h.to) ? "Evolved" : "Species corrected"}: <s style={{color:"var(--text-secondary)"}}>{value(h.from)}</s> → <b>{value(h.to)}</b></div>)}
              {x.as === "new" && x.species && !P.emptySlots(c.p, x.species) && (
                <div style={{fontSize:14,color:"var(--text-secondary)",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:4}}>
                  {ingredientsSeen(c, x).map(([lv, n]) => <span key={lv} style={{display:"inline-flex",alignItems:"center",gap:4}}><IngredientIcon name={n} size={24}/>Lv. {lv} {n}</span>)}
                  {ingredientsSeen(c, x).length < 2 && <span>Some ingredients weren't visible. You can fill them in later.</span>}
                </div>
              )}
              {x.as === "new" && c.p.metOn && <div style={{fontSize:14,color:"var(--text-secondary)"}}>Date Met: {fullDay(c.p.metOn)}</div>}
              {x.as === "new" && x.empty.length > 0 && <div style={{fontSize:14,color:"var(--text-secondary)"}}>Empty slots: {x.empty.map(nice).join(", ")}</div>}
              {x.as === "new" && x.missing.length > 0 && <div style={{fontSize:14,color:"var(--warn)"}}>Couldn't read: {x.missing.map(nice).join(", ")}. Record it again to add it.</div>}
              {c.kind !== "owned" && (
                <div style={{display:"grid",gap:8,marginTop:6}}>
                  {c.kind === "unsure" && (
                    <select aria-label="Who is this?" value={x.as} onChange={e=>set(c, {as: e.target.value})}>
                      <option value="">Who is this?</option>
                      {c.options.map(o => <option key={o.id} value={o.id}>{o.name} ({o.species}, Lv. {o.level})</option>)}
                      {!c.dateOnly && <option value="new">A new Pokémon</option>}
                    </select>
                  )}
                  {x.as === "new" && (
                    <React.Fragment>
                      <select aria-label="Species" value={x.species} onChange={e=>set(c, {species: e.target.value})}>
                        <option value="">New: choose its species</option>
                        {c.guesses.length > 0 && <optgroup label="Most likely">{c.guesses.map(n => <option key={n} value={n}>New {n}</option>)}</optgroup>}
                        <optgroup label="All species">{Object.keys(GAME.species).filter(n => !c.guesses.includes(n)).sort().map(n => <option key={n} value={n}>{n}</option>)}</optgroup>
                      </select>
                      {shinyCheck(c, x)}
                    </React.Fragment>
                  )}
                </div>
              )}
              {x.owned && !x.owned.isShiny && x.looks && <div style={{marginTop:6}}>{shinyCheck(c, x)}</div>}
              {arrivals.has(c.key) && roster.length > 0 && arrivals.size <= MANY_NEW && <KeepIt pokemon={arrivals.get(c.key)} roster={withOthers} teams={teams && teams[arrivals.get(c.key).id]}/>}
            </div>
          </div>
        </div>
      ))}
      {cards.length > 0 && (whole ? (
        <section className="card scan-card" aria-label="Not in the recording">
          <h2 className="card-title">{absent.length ? `${absent.length} not in the recording` : "Everyone is in the recording"}</h2>
          <p style={{fontSize:14,margin:"0 0 8px"}}>{`Your Box goes from ${roster.length} to ${total} Pokémon. Check that the game shows the same number.`}</p>
          {(result.stopped || result.problems.length > 0) && <p style={{fontSize:14,color:"var(--warn)",margin:"0 0 8px"}}>The reading didn't finish, so some may be missing here.</p>}
          {unclear.length > 0 && <p style={{fontSize:14,margin:"0 0 8px"}}>{`These stay, because someone above still has to be decided: ${unclear.map(p => p.name).join(", ")}`}</p>}
          {absent.length > 0 && (
            <details open={absent.length <= 12}>
              <summary>See who leaves. Untick one to keep it</summary>
              {absent.map(p => (
                <label key={p.id} className="check">
                  <input type="checkbox" checked={!stay[p.id]} onChange={e=>setStay({...stay, [p.id]: !e.target.checked})}/>
                  <PokemonSprite species={p.species} size={32} isShiny={p.isShiny}/>
                  <span><NameLv p={p}/><span className="hint">{p.name !== p.species && `${p.species} · `}RP {(+p.rp || 0).toLocaleString()}</span></span>
                </label>
              ))}
            </details>
          )}
          {picker}
          <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>input.current.click()}><Icon name="video-camera" size={17}/> Add another recording</button>
          {wholeCheck}
        </section>
      ) : wholeCheck && <div className="card scan-card">{wholeCheck}</div>)}
      {asking && (
        <Ask title={gone.length === 1 ? "Remove 1 Pokémon from your Box?" : `Remove ${gone.length} Pokémon from your Box?`} onClose={()=>setAsking(false)}
          actions={[["Yes, remove them", apply], ["Cancel", ()=>setAsking(false)]]}
          details={gone.length > roster.length / 2 && <p style={{color:"var(--warn)"}}>That's more than half of your Box.</p>}>
          {`Your Box goes from ${roster.length} to ${total} Pokémon. A copy of it as it is now goes to your downloads first.`}
        </Ask>
      )}
      {cards.length > 0 && (
        <div className="scan-card">
          {gone.length > 0 ? <button className="btn wide" onClick={()=>setAsking(true)}>{chosen.length ? `Save ${chosen.length} and remove ${gone.length}` : `Remove ${gone.length}`}</button>
            : chosen.length > 0 && <button className="btn wide" onClick={apply}>Save {chosen.length} to my Box</button>}
          <button className="btn quiet wide" style={{marginTop:8}} onClick={()=>setResult(null)}>{chosen.length || gone.length ? "Discard" : "Done"}</button>
        </div>
      )}
    </div>
  );

  return (
    <div className="card scan-card">
      <div className="display" style={{fontSize:17,fontWeight:700,marginBottom:8}}>From a screen recording</div>
      <Steps list={RECORD_STEPS}/>
      {wholeCheck && <div style={{marginTop:14}}>{wholeCheck}</div>}
      {picker}
      <button className="btn wide" style={{marginTop:12}} onClick={()=>input.current.click()}><Icon name="video-camera" size={17}/> Choose files</button>
      <div style={{fontSize:14,color:"var(--text-secondary)",marginTop:8}}>It's read on this device. Nothing is uploaded.</div>
      {error && <div role="alert" style={{fontSize:14,color:"var(--warn)",marginTop:8}}>{error}</div>}
    </div>
  );
}

const SCAN_STEPS = [
  ["device-mobile", "Mirror your phone", "On this computer, with Phone Link"],
  ["plugs-connected", "Connect the scanner", "Open DrowsyCraft Scanner from your Desktop, then connect it here"],
  ["paper-plane-tilt", "Scan and send", "Press Start, swipe through your Pokémon, then press Send. You approve what's added here"],
];
// Steps with a drawing each: [icon, title, text]
const Steps = ({list}) => <ol className="how">{list.map(([icon, title, text]) => <li key={title}><span><Icon name={icon} size={24}/></span><div><b>{title}</b><p>{text}</p></div></li>)}</ol>;

function ScanTab({panel, scanning, onConnect, roster, onApply, onSaveCopy}) {
  // On a computer the live scanner comes first; on a wide screen both ways sit side by side
  return (
    <div>
      {panel}
      <div className={CAN_SCAN ? "scan-cols" : undefined}>
        {CAN_SCAN && (
          <div className="card scan-card">
            <div className="display" style={{fontSize:17,fontWeight:700,marginBottom:8}}>Live, with Phone Link</div>
            <Steps list={SCAN_STEPS}/>
            {!scanning && (
              <button className="btn quiet wide" style={{marginTop:12}} onClick={onConnect}>
                <Icon name="device-mobile" size={17}/> Connect scanner
              </button>
            )}
          </div>
        )}
        <div><RecordingScan roster={roster} onApply={onApply} onSaveCopy={onSaveCopy}/></div>
      </div>
    </div>
  );
}

function AddView({onSave, onCompareAdd, onUndo, editTarget, onDoneEdit, roster, onApplyScan, onSaveCopy, scanning, scanPanel, onScan, tab, setTab}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [toast, setToast] = useState("");
  const [sessionCount, setSessionCount] = useState(0);
  const [lastSavedId, setLastSavedId] = useState(null);
  const isEdit = !!editTarget;

  useEffect(() => {
    if (editTarget) {
      const fs = freqToSecs(editTarget.frequency);
      setForm({
        species: editTarget.species || "",
        name: editTarget.name || "",
        level: String(editTarget.level || ""),
        rp: String(editTarget.rp || ""),
        freqMins: String(Math.floor(fs / 60)),
        freqSecs: String(fs % 60),
        carryLimit: String(editTarget.carryLimit || ""),
        nature: editTarget.nature || "",
        mainSkill: editTarget.mainSkill || "",
        mainSkillLevel: String(editTarget.mainSkillLevel || "1"),
        sub10: editTarget.subskills?.[10]?.name || "",
        sub25: editTarget.subskills?.[25]?.name || "",
        sub50: editTarget.subskills?.[50]?.name || "",
        sub70: editTarget.subskills?.[70]?.name || "",
        sub80: editTarget.subskills?.[80]?.name || "",
        ing30: editTarget.ingredients?.["30"] || "",
        ing60: editTarget.ingredients?.["60"] || "",
        metOn: editTarget.metOn || "",
        isShiny: !!editTarget.isShiny,
        minted: !!editTarget.minted,
      });
    }
  }, [editTarget]);

  function set(k, v) { setForm(prev => ({...prev, [k]: v})); }
  function showToast(m) { setToast(m); setTimeout(()=>setToast(""), 2200); }

  const speciesData = GAME?.species?.[form.species];
  const natureData  = form.minted ? null : GAME?.natures?.[form.nature];
  const level = parseInt(form.level) || 0;
  const subskillNames = GAME ? Object.keys(GAME.subskills) : [];

  const chosen = [form.sub10, form.sub25, form.sub50, form.sub70, form.sub80].filter(Boolean);

  function buildPokemon() {
    const subskills = {};
    [["sub10",10],["sub25",25],["sub50",50],["sub70",70],["sub80",80]].forEach(([k, lv]) => {
      if (form[k]) subskills[lv] = { name: form[k], locked: level < lv };
    });
    const ingredients = {};
    if (form.ing30) ingredients["30"] = form.ing30;
    if (form.ing60) ingredients["60"] = form.ing60;
    return {
      id: editTarget?.id || makeId(form.name || form.species),
      name: form.name || form.species,
      species: form.species,
      specialty: speciesData?.specialty || "?",
      berry: speciesData?.berry || "?",
      mainSkill: form.mainSkill || speciesData?.mainSkill || "?",
      mainSkillLevel: parseInt(form.mainSkillLevel) || 1,
      level,
      rp: parseInt(form.rp) || 0,
      frequency: `${parseInt(form.freqMins)||0} mins ${parseInt(form.freqSecs)||0} secs`,
      carryLimit: parseInt(form.carryLimit) || 0,
      nature: form.nature,
      subskills,
      ingredients,
      ...(form.metOn && {metOn: form.metOn}),
      isShiny: !!form.isShiny,
      minted: !!form.minted
    };
  }

  const missing = []; // [the field, how to call it]
  if (!form.species) missing.push(["species", "species"]);
  const maxLevel = window.SafeData.MAX_LEVEL;
  const levelBad = !!form.level && !(level >= 1 && level <= maxLevel);
  if (!(level >= 1 && level <= maxLevel)) missing.push(["level", form.level ? `a level from 1 to ${maxLevel}` : "level"]);
  if (!form.nature) missing.push(["nature", "Nature"]);
  const slotsCanBeEmpty = window.ScanParse.emptySlots({}, form.species);
  if (!form.sub10 && !slotsCanBeEmpty) missing.push(["sub10", "Lv. 10 Sub Skill"]);
  if (!form.sub25 && !slotsCanBeEmpty) missing.push(["sub25", "Lv. 25 Sub Skill"]);
  const valid = missing.length === 0;
  const need = key => missing.some(([k]) => k === key) && <em className="need" aria-hidden="true">Needed</em>;

  // While they decide whether to keep a new one
  const fresh = !isEdit && tab === "manual" && valid ? {...buildPokemon(), id: "new"} : null;
  const teams = useNewcomers(roster, fresh ? [fresh] : []);

  function handleSave() {
    if (!valid) return;
    const p = buildPokemon();
    const logged = onSave(p);
    setLastSavedId(p.id);
    setSessionCount(c => c + 1);
    if (isEdit) { onDoneEdit(); showToast("Pokémon updated"); }
    else { setForm(EMPTY_FORM); showToast(logged ? "Saved to your Box and the Shiny Log" : "Saved to your Box"); }
  }

  function handleUndo() {
    if (!lastSavedId) return;
    onUndo(lastSavedId);
    setLastSavedId(null);
    setSessionCount(c => Math.max(0, c - 1));
    showToast("Last save undone");
  }

  function handleAddCompare() {
    if (!valid) return;
    onCompareAdd(buildPokemon());
    setForm(EMPTY_FORM);
    showToast("Added to comparison");
  }

  const subChoices = [["gold", "Gold"], ["blue", "Blue"], ["white", "White"]].map(([kind, label]) =>
    [label, subskillNames.filter(s => GAME.subskills[s].rarity === kind).sort()]);
  const natureText = n => { const x = GAME.natures[n]; return x.buff ? `${n}: ${x.buff} ▲, ${x.nerf} ▼` : `${n}: no effect`; };

  // A plain function, not a component: a component made here would be new on every letter typed, and its dropdown would close
  const subSelect = (slotKey, slotLevel) => {
    const locked = level > 0 && level < slotLevel;
    return (
      <label key={slotKey} className="field sub-row">
        <span>Lv. {slotLevel} {locked && <Icon name="lock" size={13}/>}{need(slotKey)}</span>
        <select value={form[slotKey]} onChange={e=>set(slotKey, e.target.value)}>
          <option value="">Choose</option>
          {subChoices.map(([label, names]) => (
            <optgroup key={label} label={label}>
              {names.map(s => <option key={s} value={s} disabled={chosen.includes(s) && form[slotKey] !== s}>{s}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
    );
  };
  const number = (key, label, example, extra, error) => (
    <label className="field">{label}{need(key)}
      <input type="number" inputMode="numeric" min="0" value={form[key]} placeholder={`e.g. ${example}`} onChange={e=>set(key, e.target.value)}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${key}-error` : undefined} {...extra}/>
      {error && <span id={`${key}-error`} className="field-error">{error}</span>}
    </label>
  );
  const check = (key, label, icon, note) => (
    <label className="check">
      <input type="checkbox" checked={form[key]} onChange={e=>set(key, e.target.checked)}/>
      <Icon name={icon} size={17} style={{color:"var(--text-secondary)"}}/>
      <span>{label}{note && <span className="hint">{note}</span>}</span>
    </label>
  );
  const maxSkill = GAME?.mainSkills?.[form.mainSkill]?.maxLevel || 8;

  return (
    <div className={isEdit || tab === "manual" || CAN_SCAN ? "narrow add-page" : "narrow"}>
      {toast && <Toast msg={toast}/>}
      <PageHead title={isEdit ? `Edit ${editTarget.name}` : "Add Pokémon"} inner={isEdit} onBack={isEdit ? onDoneEdit : undefined}/>

      {!isEdit && (
        <div role="group" aria-label="How to add" className="chips seg add-tabs" style={{marginBottom:16}}>
          {[["scan", "Scan my screen", "device-mobile"], ["manual", "Type it in", "pencil-simple"]].map(([id, label, icon]) => (
            <button key={id} className="chip" aria-pressed={tab===id} onClick={()=>setTab(id)}><Icon name={icon} size={17}/> {label}</button>
          ))}
        </div>
      )}
      {!isEdit && <div hidden={tab !== "scan"}><ScanTab roster={roster} onApply={onApplyScan} onSaveCopy={onSaveCopy} panel={scanPanel} scanning={scanning} onConnect={onScan}/></div>}

      {(isEdit || tab === "manual") && (
      <React.Fragment>

      {!isEdit && sessionCount > 0 && (
        <div role="status" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:"8px 14px",background:"var(--info-bg)",borderRadius:"var(--radius-control)",marginBottom:16,fontSize:14,fontWeight:700,color:"var(--info)"}}>
          <span>{sessionCount} saved to your Box</span>
          {lastSavedId && <button onClick={handleUndo} className="chip" style={{padding:"4px 14px"}}>Undo the last one</button>}
        </div>
      )}

      <section className="card">
        {!isEdit && <p className="hint" style={{fontSize:14,marginBottom:12}}>Open the Pokémon in the game and copy what you see. It's in the same order.</p>}
        <div className="add-cols">
        <div>
        <SpeciesInput value={form.species} need={need("species")}
          onSelect={s => {
            const sp = GAME?.species?.[s] || {};
            // Editing usually means it evolved: keep its real numbers, and the ingredients the new species can have
            if (isEdit) return setForm(prev => {
              const keep = (ing, slot) => !sp[slot] || sp[slot].some(o => o.ingredient === ing) ? ing : "";
              const timed = +prev.freqMins || +prev.freqSecs;
              return {...prev, species: s, mainSkill: sp.mainSkill || prev.mainSkill,
                ing30: keep(prev.ing30, "ingredient30"), ing60: keep(prev.ing60, "ingredient60"),
                freqMins: timed || !sp.baseFrequency ? prev.freqMins : String(Math.floor(sp.baseFrequency / 60)),
                freqSecs: timed || !sp.baseFrequency ? prev.freqSecs : String(sp.baseFrequency % 60),
                carryLimit: prev.carryLimit || String(sp.carryLimitBase || "")};
            });
            setForm(prev => ({...prev, species: s,
              ing30: "", ing60: "", // rolled ingredients are species-specific
              mainSkill: sp.mainSkill || "",
              freqMins: sp.baseFrequency ? String(Math.floor(sp.baseFrequency / 60)) : prev.freqMins,
              freqSecs: sp.baseFrequency ? String(sp.baseFrequency % 60) : prev.freqSecs,
              carryLimit: sp.carryLimitBase ? String(sp.carryLimitBase) : prev.carryLimit}));
          }}/>
        <label className="field">Nickname (optional)
          <input value={form.name} placeholder="The name you gave it" onChange={e=>set("name", e.target.value)}/>
        </label>
        <div className="pair">
          {number("level", "Level", "27", {min: 1, max: maxLevel}, levelBad && `Level goes from 1 to ${maxLevel}`)}
          {number("rp", "RP (optional)", "1427")}
        </div>
        {speciesData && (
          <div className="pair">
            {[["ing30",30,"ingredient30"],["ing60",60,"ingredient60"]].map(([key, slotLevel, gameKey]) => (
              <label key={key} className="field">Lv. {slotLevel} ingredient
                <select value={form[key]} onChange={e=>set(key, e.target.value)} style={{fontSize:15}}>
                  <option value="">I don't know</option>
                  {[...new Set(speciesData[gameKey].filter(i => i.amount > 0).map(i=>i.ingredient))].map(n => <option key={n} value={n}>{n}</option>)}
                  {form[key] && !speciesData[gameKey].some(i => i.amount > 0 && i.ingredient === form[key]) && <option value={form[key]}>{form[key]}</option>}
                </select>
              </label>
            ))}
          </div>
        )}

        </div>
        <div>
        <h2 className="bar" style={{marginTop:8}}>Main Skill & Sub Skills</h2>
        <label className="field">{form.mainSkill ? `${form.mainSkill} level` : "Main Skill level"}
          <select value={form.mainSkillLevel} onChange={e=>set("mainSkillLevel", e.target.value)}>
            {Array.from({length: Math.max(maxSkill, +form.mainSkillLevel || 1)}, (_, i) => <option key={i} value={i + 1}>Lv. {i + 1}</option>)}
          </select>
        </label>
        <p className="hint" style={{marginBottom:10}}>{slotsCanBeEmpty ? "Sub Skills: leave a slot on Choose if it's empty in the game." : "Sub Skills: Lv. 10 and Lv. 25 are needed. The game shows the locked ones too."}</p>
        <div>
          {[["sub10",10],["sub25",25],["sub50",50],["sub70",70],["sub80",80]].map(([k, lv]) => subSelect(k, lv))}
        </div>

        </div>
        <div>
        <h2 className="bar add-stats">Nature and more</h2>
        <label className="field">Nature{need("nature")}
          <select value={form.nature} onChange={e=>set("nature", e.target.value)}>
            <option value="">Choose</option>
            {GAME && Object.keys(GAME.natures).sort().map(n => <option key={n} value={n}>{natureText(n)}</option>)}
          </select>
          {(form.nature || form.minted) && <span className="nature-now"><NatureEffects nature={form.nature} minted={form.minted}/></span>}
        </label>

        <details open={isEdit || undefined} style={{borderTop:"1px solid var(--border)"}}>
          <summary>More details (optional)</summary>
          <p className="hint" style={{marginBottom:12}}>Frequency and Carry Limit start with the usual numbers for this Pokémon. Copy the real ones from the game for a more exact Power.</p>
          <div className="pair">
            {number("freqMins", "Frequency: mins", "38")}
            {number("freqSecs", "Frequency: secs", "2", {max: 59})}
          </div>
          {number("carryLimit", "Carry Limit", "19")}
          <label className="field">Main Skill
            <select value={form.mainSkill} onChange={e=>set("mainSkill", e.target.value)}>
              <option value="">Choose</option>
              {GAME && Object.keys(GAME.mainSkills).sort().map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <span className="hint" style={{display:"block",marginTop:6,fontWeight:500}}>Filled in for you. Change it only if the game shows another one.</span>
          </label>
          <label className="field">Date Met
            <input type="date" min="2023-06-01" max={today()} value={form.metOn} onChange={e=>set("metOn", e.target.value)}/>
            <span className="hint" style={{display:"block",marginTop:6,fontWeight:500}}>Optional. Scan fills it in if your recording shows it.</span>
          </label>
          {check("isShiny", "It's shiny", "sparkle")}
          {check("minted", "I used a mint on it", "leaf", "Its Nature has no effect.")}
        </details>

        </div>
        </div>
        {fresh && roster.length > 0 && <div style={{margin:"12px 0"}}><KeepIt pokemon={fresh} roster={roster} teams={teams && teams.new}/></div>}
        {!isEdit && <button className="btn quiet wide" onClick={handleAddCompare} disabled={!valid}>Compare it without saving</button>}
      </section>
      <div className="save-bar">
        <p role="status">{valid ? "Everything needed is in" : `${missing.length} left: ${missing.map(([, words]) => words).join(", ")}`}</p>
        <button className="btn" onClick={handleSave} disabled={!valid}>{isEdit ? "Save changes" : "Save to my Box"}</button>
      </div>
      </React.Fragment>
      )}
    </div>
  );
}

// ── Compare View ──────────────────────────────────────────────────────────────
const COMPARE_LEVELS = [50, 60, 70];
const PICKER_LIMIT = 30;
const plainText = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// How Compare lists repeated species. Groups come from DEX_FACETS.
const COMPARE_VIEW_KEY = "pks_compare_view";
const dexNumber = sp => GAME.species[sp]?.pokedexNumber || 9999;
const COMPARE_SORTS = {
  copies: { label: "Most copies", cmp: (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]) },
  power:  { label: "Highest Power", cmp: (a, b) => b[2] - a[2] },
  name:   { label: "A to Z", cmp: (a, b) => a[0].localeCompare(b[0]) },
  dex:    { label: "Pokédex number", cmp: (a, b) => dexNumber(a[0]) - dexNumber(b[0]) || a[0].localeCompare(b[0]) },
};
const COMPARE_GROUPS = ["region", "specialty", "type", "sleep", "skill"];

// Chooses Compare candidates from the roster: any Pokémon by search, or every copy of a
// species owned more than once with one tap.
function ComparePicker({roster, compared, onChange, onDone, search, setSearch}) {
  const picked = new Set(compared.map(p => p.id));
  const bar = useRef(), stuck = useStuck(bar);
  const [opened, setOpened] = useState(null); // the species whose copies are being chosen
  const query = plainText(search.trim());
  const matches = query
    ? roster.filter(p => plainText(p.name).includes(query) || plainText(p.species).includes(query))
        .sort((a,b) => powerOf(b).total - powerOf(a).total)
    : [];
  const bySpecies = {};
  roster.forEach(p => { (bySpecies[p.species] = bySpecies[p.species] || []).push(p); });
  const [view, setView] = useState(() => {
    try { const v = localStorage.getItem(COMPARE_VIEW_KEY); return COMPARE_SORTS[v] || COMPARE_GROUPS.includes(v) ? v : "copies"; } catch { return "copies"; }
  });
  const chooseView = v => { setView(v); try { localStorage.setItem(COMPARE_VIEW_KEY, v); } catch { /* private window */ } };
  const facet = COMPARE_SORTS[view] ? null : DEX_FACETS[view];
  // [species, copies, power of the best copy]
  const repeated = Object.entries(bySpecies).filter(([sp, list]) => list.length > 1 && GAME.species[sp])
    .map(([sp, list]) => [sp, list, Math.max(...list.map(p => powerOf(p).total))])
    .sort((COMPARE_SORTS[view] || COMPARE_SORTS.dex).cmp);
  const groups = facet ? dexValues(facet).map(v => [v, repeated.filter(([sp]) => facet.of(GAME.species[sp]).includes(v))]).filter(g => g[1].length) : [["", repeated]];
  // With nothing repeated, the strongest are a place to start
  const strongest = !query && repeated.length === 0 ? [...roster].sort((a,b) => powerOf(b).total - powerOf(a).total).slice(0, 8) : [];

  const pickRow = p => {
    const on = picked.has(p.id);
    return (
      <button key={p.id} aria-pressed={on}
        onClick={()=>onChange(on ? compared.filter(c => c.id !== p.id) : [...compared, p])}
        style={{width:"100%",display:"flex",alignItems:"center",gap:10,padding:"8px 12px",marginBottom:6,textAlign:"left",
          background:on?"var(--accent-soft)":"var(--surface)",border:`1px solid ${on?"var(--accent)":"var(--border)"}`,
          borderRadius:"var(--radius-control)",color:"var(--text-primary)"}}>
        <PokemonSprite species={p.species} size={32} isShiny={p.isShiny}/>
        <span style={{flex:1,minWidth:0}}>
          <span style={{display:"block",fontSize:14,fontWeight:600,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{p.name}</span>
          <span style={{display:"block",fontSize:13,color:"var(--text-secondary)"}}>{p.name !== p.species && `${p.species} · `}Lv.{"\u00a0"}{p.level} · Power {Math.round(powerOf(p).total).toLocaleString()}</span>
        </span>
        <Icon name={on?"check-circle":"plus-circle"} size={20} style={{color:on?"var(--accent-strong)":"var(--text-muted)"}}/>
      </button>
    );
  };

  return (
    <div>
      <div ref={bar} className="box-search" data-stuck={stuck || undefined}>
        <div><Icon name="search" size={18}/>
        <input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search your Box" placeholder="Search by name or species"/></div>
      </div>
      {query && matches.length === 0 && (
        <div style={{fontSize:14,color:"var(--text-secondary)",padding:"8px 0 16px"}}>No Pokémon in your Box match "{search.trim()}".</div>
      )}
      {query && matches.slice(0, PICKER_LIMIT).map(pickRow)}
      {query && matches.length > PICKER_LIMIT && (
        <div style={{fontSize:14,color:"var(--text-muted)",padding:"4px 0 12px"}}>Showing {PICKER_LIMIT} of {matches.length}. Type more to narrow it down.</div>
      )}

      {strongest.length > 0 && (
        <React.Fragment>
          <h2 style={{fontSize:14,fontWeight:700,margin:"4px 0 10px"}}>Your strongest</h2>
          {strongest.map(pickRow)}
        </React.Fragment>
      )}

      {!query && repeated.length > 0 && (
        <React.Fragment>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:"6px 12px",flexWrap:"wrap",margin:"4px 0 12px"}}>
            <div style={{fontSize:14,fontWeight:700}}>{repeated.length} repeated</div>
            <select aria-label="Show species by" value={view} onChange={e=>chooseView(e.target.value)} style={{width:"auto",flex:"0 1 190px",padding:"9px 10px",fontSize:14}}>
              <optgroup label="Sort">{Object.entries(COMPARE_SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</optgroup>
              <optgroup label="Group">{COMPARE_GROUPS.map(k => <option key={k} value={k}>By {DEX_FACETS[k].label.toLowerCase()}</option>)}</optgroup>
            </select>
          </div>
          {groups.map(([group, entries]) => (
          <div key={group} style={{marginBottom:group?20:0}}>
          {group && (
            <h2 style={{fontSize:14,fontWeight:700,display:"flex",alignItems:"center",gap:7,margin:"0 0 10px"}}>
              {view === "type" && <BerryIcon name={GAME.species[entries[0][0]].berry} size={20}/>}
              {view === "specialty" && group === "All" ? "All-rounder" : group}
              <span style={{fontWeight:400,color:"var(--text-secondary)"}}>{entries.length}</span>
            </h2>
          )}
          <div className="dex-grid">
            {entries.map(([species, list]) => (
              <React.Fragment key={species}>
                <button className="dex-pick" aria-label={`Your ${list.length} ${species}`} aria-expanded={opened === species} onClick={()=>setOpened(o => o === species ? null : species)}>
                  <PokemonSprite species={species} size={44}/>
                  <span>{species}</span>
                  <b>{list.length}</b>
                </button>
                {opened === species && (
                  <div className="dex-copies" role="group" aria-label={`Your ${list.length} ${species}`}>
                    {[...list].sort((a, b) => powerOf(b).total - powerOf(a).total).map(pickRow)}
                    <div>
                      {list.some(p => !picked.has(p.id)) && <button className="btn quiet small" onClick={()=>onChange([...compared.filter(c => !list.some(p => p.id === c.id)), ...list])}>Choose all {list.length}</button>}
                      {onDone && compared.length > 1 && <button className="btn small" onClick={onDone}>Compare {compared.length}</button>}
                    </div>
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
          </div>
          ))}
        </React.Fragment>
      )}
    </div>
  );
}

// How to tell apart Pokémon with the same name: by level and, if that's the same too, by RP
function tellApart(p, list) {
  const twins = list.filter(o => o.id !== p.id && o.name === p.name && o.level === p.level);
  return `Lv.\u00a0${p.level}${twins.length ? ` · RP\u00a0${(p.rp || 0).toLocaleString()}` : ""}`;
}

// The ones chosen, each removable, as chips
function ComparePicked({compared, onChange, children}) {
  return (
    <div className="chips compare-picked" role="group" aria-label="Being compared">
      {compared.map(p => (
        <button key={p.id} className="chip" onClick={()=>onChange(compared.filter(c => c.id !== p.id))}
          aria-label={`Remove ${p.name}, ${tellApart(p, compared)}, from the comparison`}>
          <PokemonSprite species={p.species} size={26} isShiny={p.isShiny}/>
          <span>{p.name} <span className="lv">{tellApart(p, compared)}</span></span> <Icon name="x-circle" size={16}/>
        </button>
      ))}
      {children}
    </div>
  );
}

let compareAt = null; // "now" when another screen compared them as they are today
function CompareView({compared, roster, onChange, onAddToRoster, rosterIds, onClear, onGoAdd, onBack}) {
  const [adding, setAdding] = useState(false);
  // Kept here so the search survives going from picking to results
  const [search, setSearch] = useState("");
  const pickerOpen = adding && compared.length > 0;
  const highest = Math.max(1, ...compared.map(p => p.level || 1));
  const levels = COMPARE_LEVELS.filter(lv => lv >= highest);
  const [chosen, setTarget] = useState(compareAt);
  useEffect(() => { compareAt = null; }, []);
  const target = chosen === "now" || levels.includes(chosen) ? chosen : (levels[0] || "now");
  if (compared.length < 2 && roster.length > 0) {
    const counts = {};
    roster.forEach(p => { counts[p.species] = (counts[p.species] || 0) + 1; });
    const repeats = Object.entries(counts).some(([sp, n]) => n > 1 && GAME.species[sp]);
    return (
      <div className="narrow compare-pick">
        <PageHead art={VIEWS.COMPARE} title="Compare" onBack={onBack}>{repeats ? "Tap one you have several of and choose which, or search for any." : "Search for the Pokémon you want to compare."}</PageHead>
        {compared.length === 1 && (
          <React.Fragment>
            <ComparePicked compared={compared} onChange={onChange}/>
            <p className="hint" style={{fontSize:14,margin:"0 2px 12px"}}>Pick at least one more to compare.</p>
          </React.Fragment>
        )}
        {/* Searching keeps the picker open when results show; a species tile goes straight to them */}
        <ComparePicker roster={roster} compared={compared} search={search} setSearch={setSearch}
          onChange={list => { onChange(list); setAdding(true); }} onDone={()=>setAdding(false)}/>
        <div style={{textAlign:"center",marginTop:20}}>
          <button className="btn quiet" onClick={onGoAdd} style={{fontSize:14}}>Compare one that isn't in my Box</button>
        </div>
      </div>
    );
  }

  if (compared.length === 0) return (
    <div className="narrow">
      <PageHead art={VIEWS.COMPARE} title="Compare" onBack={onBack}/>
      <Empty title="Nothing to compare yet" action="Add Pokémon" onAction={onGoAdd}>Add the Pokémon you have in the game, then see here which one to raise.</Empty>
    </div>
  );

  const ranked = window.Formulas.rankProduction(compared, target);
  const [first, second] = ranked;
  const nameOf = r => `${r.pokemon.name} ${tellApart(r.pokemon, compared)}`;
  const lead = second && second.power.total > 0 ? first.power.total / second.power.total - 1 : null;
  // Within half a percent is a tie: no winner to pick
  const tiedWithFirst = r => first.power.total > 0 && Math.round((first.power.total / Math.max(1, r.power.total) - 1) * 100) === 0;
  const tied = lead !== null && tiedWithFirst(second);
  // Someone who would overtake the leader once minted (the leader may be minted too)
  const bestMinted = [...ranked].sort((a,b) => (b.mintTotal || b.power.total) - (a.mintTotal || a.power.total))[0];
  const when = target === "now" ? "right now" : `at Lv. ${target}`;
  const mintGain = bestMinted.mintTotal ? Math.round((bestMinted.mintTotal / first.power.total - 1) * 100) : 0;
  const COLS = [["total", "Power"], ["berries", "Berries"], ["ingredients", "Ingredients"], ["skill", "Main Skill"]];
  const top = Object.fromEntries(COLS.map(([k]) => [k, Math.max(...ranked.map(r => Math.round(r.power[k])))]));
  return (
    <div className="compare-page">
      <PageHead art={VIEWS.COMPARE} title="Compare" onBack={onBack}/>
      <ComparePicked compared={compared} onChange={list => { onChange(list); if (list.length === 0) setAdding(false); }}>
        <button className="chip" onClick={()=>setAdding(a => !a)} aria-expanded={pickerOpen} aria-pressed={pickerOpen}>
          <Icon name={pickerOpen ? "check-circle" : "plus-circle"} size={16}/> {pickerOpen ? "Done" : "Add"}
        </button>
        <button className="chip" onClick={onClear}><Icon name="arrow-counter-clockwise" size={16}/> Start over</button>
      </ComparePicked>
      {pickerOpen && (
        <div style={{background:"var(--surface-alt)",borderRadius:"var(--radius-control)",padding:14,marginBottom:16}}>
          <ComparePicker roster={roster} compared={compared} onChange={onChange} onDone={()=>setAdding(false)} search={search} setSearch={setSearch}/>
        </div>
      )}
      <div className="chips seg" role="group" aria-label="Compare at">
        {["now", ...levels].map(t => (
          <button key={t} className="chip" onClick={()=>setTarget(t)} aria-pressed={t===target}>{t === "now" ? "Now" : `Lv. ${t}`}</button>
        ))}
      </div>
      <div style={{background:"var(--champion)",border:"1px solid var(--gold-line)",borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:16}}>
        <div style={{fontSize:13,color:"var(--text-secondary)",marginBottom:2}}>Best {when}</div>
        <div style={{fontSize:16,fontWeight:600,color:"var(--text-primary)"}}>{tied ? `${nameOf(first)} and ${nameOf(second)}` : nameOf(first)}</div>
        {lead !== null && (
          <div style={{fontSize:14,color:"var(--text-secondary)",marginTop:2}}>
            {tied ? "Tied: less than 1% apart, so either one is as good" : `${Math.round(lead * 100)}% ahead of ${nameOf(second)}`}
          </div>
        )}
        {mintGain >= 3 && (
          <div style={{display:"flex",alignItems:"center",gap:5,fontSize:14,color:"var(--gain)",marginTop:4}}>
            <Icon name="leaf" size={13}/> {bestMinted === first
              ? `A mint would add ${mintGain}% more`
              : `With a mint, ${nameOf(bestMinted)} would be ${mintGain}% better`}
          </div>
        )}
      </div>
      <div className="card" style={{marginBottom:16,padding:"8px 10px",overflowX:"auto"}}>
        <table className="board-table compare-table">
          <thead><tr><th scope="col">Pokémon</th>{COLS.map(([k, label]) => <th key={k} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            {ranked.map(r => (
              <tr key={r.pokemon.id}>
                <th scope="row"><button onClick={()=>document.getElementById(`cmp-${r.pokemon.id}`)?.scrollIntoView({behavior:"smooth",block:"start"})}><span>{r.pokemon.name}</span><small>{tellApart(r.pokemon, compared)}</small></button></th>
                {COLS.map(([k]) => <td key={k} data-top={ranked.length > 1 && Math.round(r.power[k]) === top[k]}>{Math.round(r.power[k]).toLocaleString()}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-grid">
      {ranked.map((r, i) => (
        <div key={r.pokemon.id} id={`cmp-${r.pokemon.id}`} style={{scrollMarginTop:80}}>
          <PokemonCard pokemon={r.pokemon} rank={i} tied={i > 0 && tiedWithFirst(r) || (i === 0 && tied)} power={r.power} mintTotal={r.mintTotal}
            onAddToRoster={onAddToRoster} inRoster={rosterIds.has(r.pokemon.id)}/>
        </div>
      ))}
      </div>
      <div className="hint" style={{marginTop:14}}>
        Power adds up berries, ingredients and Main Skill with the game's own RP formula, leaving out bonuses that don't help your team.{target !== "now" && " At a higher level, it counts the Sub Skills unlocked by then and a maxed Main Skill, without evolving."}
      </div>
    </div>
  );
}

// ── Roster View ───────────────────────────────────────────────────────────────
const ROSTER_SORTS = {
  score:    { label: "Power (now)",          cmp: (a,b) => powerOf(b).total - powerOf(a).total },
  potential:{ label: `Power at Lv. ${POTENTIAL_LEVEL}`, target: POTENTIAL_LEVEL, cmp: (a,b) => powerOf(b, POTENTIAL_LEVEL).total - powerOf(a, POTENTIAL_LEVEL).total },
  rpDesc:   { label: "RP (highest first)",   cmp: (a,b) => (b.rp||0) - (a.rp||0) },
  rpAsc:    { label: "RP (lowest first)",    cmp: (a,b) => (a.rp||0) - (b.rp||0) },
  nameAsc:  { label: "Name (A-Z)",           cmp: (a,b) => a.name.localeCompare(b.name) },
  nameDesc: { label: "Name (Z-A)",           cmp: (a,b) => b.name.localeCompare(a.name) },
  dex:      { label: "Pokédex number",       cmp: (a,b) => (GAME?.species?.[a.species]?.pokedexNumber||9999) - (GAME?.species?.[b.species]?.pokedexNumber||9999) },
  levelDesc:{ label: "Level (highest first)",cmp: (a,b) => (b.level||0) - (a.level||0) },
  specialty:{ label: "Specialty",            cmp: (a,b) => (a.specialty||"").localeCompare(b.specialty||"") },
};

// ── Seeds and mints ──────────────────────────────────────────────────────────
// Who gets the most from a seed or mint. The math is rankItem in formulas.js.
const SEED_ITEMS = {
  main: { label: "Main Skill Seed", does: "Raises the Main Skill one level. It can't go past its highest level.", check: "Main Skill level", none: "Nobody strong in your Box needs one: their Main Skills are as high as a seed should take them." },
  sub: { label: "Sub Skill Seed", does: "Improves one Sub Skill that's already unlocked, like Helping Speed S to M. If it can improve several, the game picks one at random.", check: "Sub Skills", none: "Nobody strong in your Box has an unlocked Sub Skill that a seed can improve." },
  mint: { label: "Mint", does: "Removes everything its Nature does, good and bad.", check: "Nature", none: "Nobody strong in your Box is held back by their Nature." },
};
const NATURE_WORDS = { "Speed of help": "helps at normal speed", "Ingredient finding": "finds ingredients normally", "Main skill chance": "uses its Main Skill normally", "Energy recovery": "recovers energy normally" };

function seedReasons(item, r) {
  const p = r.pokemon, plus = n => `${n < 0 ? "−" : "+"}${shortNumber(Math.abs(n))}`;
  if (item === "main") return [
    `${p.mainSkill} Lv.\u00a0${r.from}\u00a0→\u00a0${r.to}`,
    r.seeds > 1 && `It can take ${r.seeds} seeds: ${plus(r.full)} in all.`,
    r.wait && `Wait if you plan to reach Lv. ${r.wait.slot}: ${r.wait.name} raises it for free.`,
  ].filter(Boolean);
  if (item === "sub") return [
    ...r.changes.map(c => `${c.from}\u00a0→\u00a0${c.to.slice(-1)}${r.changes.length > 1 ? ` (${Math.round(c.gain) ? plus(c.gain) : "no extra Power"})` : ""}`),
    r.changes.length > 1 && `The game picks one of them. ${plus(r.gain)} is the average.`,
    r.next && `Use it before Lv. ${r.next.slot}: from there it could go to ${r.next.name} instead.`,
  ].filter(Boolean);
  const n = GAME.natures[p.nature] || {};
  return [`${p.nature} Nature: ${NATURE_WORDS[n.nerf] || "goes back to normal"}${NATURE_WORDS[n.buff] ? `, but loses its bonus to ${n.buff.toLowerCase().replace("main skill", "Main Skill")}` : ""}`];
}

let seedsShown = {item: "main", all: false}; // so Back from a Pokémon returns to the same list
const SEEDS_SHOWN = 10;
function SeedsView({roster, onBack, onGoAdd, onOpen}) {
  const [{item, all}, setShown] = useState(seedsShown);
  const show = next => { seedsShown = next; setShown(next); };
  const ranked = React.useMemo(() => window.Formulas.rankItem(roster, item), [roster, item]);
  const {label, does, check, none} = SEED_ITEMS[item];
  // The best one is who adds the most to this week's team, the same answer as Home's. The rest go by their own Power
  const [week] = useWeek(), boost = window.SleepEvents.candyBoost(window.SleepEvents.gameDay()), raises = useRaises(roster, week, false, boost?.on ? boostPlan(boost.kind) : undefined);
  const step = raises && raises.steps?.find(s => s.kind === item), first = step && roster.find(p => p.id === step.id), waiting = raises === null || !!raises?.partial;
  const list = ranked.filter(r => r.pokemon.id !== first?.id), count = all || SEEDS_SHOWN, shown = list.slice(0, count), more = Math.min(SEEDS_SHOWN, list.length - shown.length);
  if (roster.length === 0) return (
    <div className="narrow">
      <PageHead art={VIEWS.SEEDS} title="Seeds & Mints" onBack={onBack}/>
      <Empty title="Nobody to use them on yet" action="Add Pokémon" onAction={onGoAdd}>Add the Pokémon you have in the game, then see here who gets the most from a seed or a mint.</Empty>
    </div>
  );
  return (
    <div className="narrow seeds-page">
      <PageHead art={VIEWS.SEEDS} title="Seeds & Mints" onBack={onBack}>Who gets the most from them</PageHead>
      <div className="chips fit seg" role="group" aria-label="What you have">
        {Object.entries(SEED_ITEMS).map(([k, v]) => <button key={k} className="chip" aria-pressed={item === k} onClick={()=>show({item: k, all: false})}>{v.label}</button>)}
      </div>
      <p className="hint" style={{fontSize:14,margin:"0 2px 14px"}}>{does}
      </p>
      <p className="heads-up"><Icon name="warning" size={20}/><span><b>It can't be undone.</b> Check its {check} in the game before you use it.</span></p>
      <h2 className="bar">For your team</h2>
      {first ? (
        <button className="seed" data-best onClick={()=>onOpen(first.id)}>
          <PokemonSprite species={first.species} size={68} isShiny={first.isShiny}/>
          <span style={{flex:1,minWidth:0}}>
            <span className="tag best" style={{marginBottom:4}}><Icon name="trend-up" size={14}/>Best choice</span>
            <span style={{display:"block",fontSize:17,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={first}/></span>
            <span style={{display:"block",fontSize:16,fontWeight:800,color:"var(--gain)"}}><Icon name="barbell" size={15} style={{verticalAlign:"-2px"}}/> {stepGain(step, withArea(week, week.island))}</span>
            <span style={{display:"block",fontSize:14,marginTop:4}}>{stepTitle(step)}</span>
          </span>
        </button>
      ) : <p className="hint" role="status" style={{fontSize:14}}>{waiting ? "Seeing who adds the most to this week's team…" : raises === false ? "Finish this week's choices in Dream Team to see who helps it the most." : "Nobody would make this week's team stronger with one. Keep it, or see who gains the most Power below."}</p>}
      <h2 className="bar">By their own Power</h2>
      {ranked.length === 0 && <div className="card" style={{textAlign:"center"}}>{none}</div>}
      <ol className="seed-list" aria-label={`Best for a ${label}`}>
        {shown.map(r => (
          <li key={r.pokemon.id}>
            <button className="seed" onClick={()=>onOpen(r.pokemon.id)}>
              <PokemonSprite species={r.pokemon.species} size={52} isShiny={r.pokemon.isShiny}/>
              <span style={{flex:1,minWidth:0}}>
                <span style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"baseline"}}>
                  <span style={{minWidth:0,fontSize:17,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={r.pokemon}/></span>
                  <span style={{whiteSpace:"nowrap",textAlign:"right",fontSize:17,fontWeight:800,color:"var(--gain)"}}>+{Math.max(1, Math.round(r.gain / r.before * 100))}% Power</span>
                </span>
                <span style={{display:"flex",flexWrap:"wrap",columnGap:10,fontSize:13,color:"var(--text-secondary)"}}>
                  <span style={{whiteSpace:"nowrap",minWidth:0,maxWidth:"100%",overflow:"hidden",textOverflow:"ellipsis"}}>{r.pokemon.name !== r.pokemon.species && `${r.pokemon.species} · `}<span style={{color:SPECIALTY_COLOR[r.pokemon.specialty],fontWeight:700}}>{r.pokemon.specialty === "All" ? "All-rounder" : r.pokemon.specialty}</span></span>
                </span>
                {seedReasons(item, r).map((t, n) => <span key={t} style={{display:"block",fontSize:14,lineHeight:1.4,marginTop:n ? 1 : 5,color:n ? "var(--text-secondary)" : "var(--text-primary)"}}>{t}</span>)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {more > 0 && <button className="btn quiet wide" style={{marginTop:12}} onClick={()=>show({item, all: count + SEEDS_SHOWN})}>Show {more} more</button>}
      <p className="hint" style={{margin:"18px 2px 0",fontSize:14}}>Only Pokémon among your strongest of their specialty are shown, at the level they have today.</p>
    </div>
  );
}

// Fields that get re-entered/corrected after initial import and commonly go stale:
// level, nature, the two required subskill slots, and the level-gated ingredient
// rolls (only "missing" once the pokemon is actually old enough to have rolled them).
// Drives both the Bulk Edit table's red-cell highlighting and its default
// "missing anything" filter.
// The game shows the Lv. 30 and 60 ingredients even while locked, so any Pokémon should have both
const missesIngredients = p => !!GAME.species[p.species] && !window.ScanParse.emptySlots({}, p.species) && !(p.ingredients?.["30"] && p.ingredients?.["60"]);
function pokemonMissingFields(p) {
  const missing = [];
  const level = parseInt(p.level) || 0;
  if (!level) missing.push("level");
  if (!p.nature) missing.push("nature");
  if (window.ScanParse.emptySlots({}, p.species)) return missing; // their slots can really be empty
  if (!p.subskills?.[10]?.name) missing.push("sub10");
  if (!p.subskills?.[25]?.name) missing.push("sub25");
  if (level >= 30 && !p.ingredients?.["30"]) missing.push("ing30");
  if (level >= 60 && !p.ingredients?.["60"]) missing.push("ing60");
  return missing;
}

const BULK_EDIT_COLUMNS = ["Pokémon","Level","Nature","Lv. 10 Sub Skill","Lv. 25 Sub Skill","Lv. 30 ingredient","Lv. 60 ingredient"];

const BulkName = ({as: Tag = "span", ...rest}) => <Tag {...rest}/>;
function BulkEditRow({pokemon, onUpdateField}) {
  const speciesData = GAME?.species?.[pokemon.species];
  const missing = pokemonMissingFields(pokemon);
  const level = parseInt(pokemon.level) || 0;
  const subskillNames = GAME ? Object.keys(GAME.subskills) : [];
  const [open, setOpen] = useState(false), narrow = !useWide(1360); // where the columns don't fit, each one opens when tapped
  // Its label shows on a phone, where each Pokémon is a card and there are no column titles
  const cell = (field, column, children) => (
    <td data-missing={missing.includes(field) || undefined}><span className="bulk-label" aria-hidden="true">{BULK_EDIT_COLUMNS[column]}</span>{children}</td>
  );
  const select = (field, column, value, names) => (
    <select value={value || ""} aria-label={`${pokemon.name}: ${BULK_EDIT_COLUMNS[column]}`} onChange={e=>onUpdateField(pokemon.id, field, e.target.value)}>
      <option value="">Choose</option>
      {names.map(n => <option key={n} value={n}>{n}</option>)}
    </select>
  );
  const ingredient = (slot, column) => cell("ing" + slot, column, speciesData && level >= slot ? (
    <span className="bulk-ingredient">
      <IngredientIcon name={pokemon.ingredients?.[slot]} size={20}/>
      {select("ing" + slot, column, pokemon.ingredients?.[slot], [...new Set(speciesData["ingredient" + slot].map(i=>i.ingredient))])}
    </span>
  ) : <span className="bulk-locked"><Icon name="lock" size={14}/> Lv. {slot}</span>);

  return (
    <tr data-open={open || undefined}>
      <th scope="row">
        <BulkName className="bulk-name" {...(narrow ? {as: "button", "aria-expanded": open, onClick: () => setOpen(v => !v)} : {})}>
          <PokemonSprite species={pokemon.species} size={36} isShiny={pokemon.isShiny}/>
          <span>{pokemon.name}<small>{narrow ? [`Lv. ${pokemon.level || "?"}`, pokemon.nature || "No Nature", missing.length > 0 && countText(missing.length, "thing") + " missing"].filter(Boolean).join(" · ") : pokemon.name !== pokemon.species && pokemon.species}</small></span>
          {narrow && <Icon name={open ? "caret-up" : "caret-down"} size={16}/>}
        </BulkName>
      </th>
      {cell("level", 1, <input type="number" inputMode="numeric" value={pokemon.level||""} aria-label={`${pokemon.name}: Level`} onChange={e=>onUpdateField(pokemon.id,"level",e.target.value)}/>)}
      {cell("nature", 2, select("nature", 2, pokemon.nature, GAME ? Object.keys(GAME.natures) : []))}
      {cell("sub10", 3, select("sub10", 3, pokemon.subskills?.[10]?.name, subskillNames))}
      {cell("sub25", 4, select("sub25", 4, pokemon.subskills?.[25]?.name, subskillNames))}
      {ingredient(30, 5)}
      {ingredient(60, 6)}
    </tr>
  );
}

// Spreadsheet-style bulk editor: every row stays inline-editable with no expand/collapse,
// so correcting many Pokémon (missing ingredients after a mass import, a leveling pass,
// etc.) is a straight tab-through instead of open-card -> edit -> collapse -> repeat.
function BulkEditTable({roster, onUpdateField}) {
  const [search, setSearch] = useState("");
  const [missingOnly, setMissingOnly] = useState(() => roster.some(p => pokemonMissingFields(p).length > 0)); // nothing missing: everyone, instead of an empty screen

  const q = search.trim().toLowerCase();
  const rows = roster
    .filter(p => !q || p.name.toLowerCase().includes(q) || p.species.toLowerCase().includes(q))
    .filter(p => !missingOnly || pokemonMissingFields(p).length > 0)
    .sort((a,b) => pokemonMissingFields(b).length - pokemonMissingFields(a).length || a.name.localeCompare(b.name));

  return (
    <div>
      <div style={{display:"flex",gap:10,marginBottom:12,flexWrap:"wrap",alignItems:"center"}}>
        <div style={{flex:"1 1 200px",position:"relative"}}>
          <Icon name="search" size={18} style={{position:"absolute",left:14,top:14,color:"var(--text-muted)"}}/>
          <input value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search by name or species"
            placeholder="Search by name or species" style={{paddingLeft:40}}/>
        </div>
        <label style={{display:"flex",alignItems:"center",gap:10,minHeight:44,margin:0,color:"var(--text-primary)",cursor:"pointer"}}>
          <input type="checkbox" checked={missingOnly} onChange={e=>setMissingOnly(e.target.checked)}/>
          Only those with something missing
        </label>
      </div>

      <div style={{fontSize:14,color:"var(--text-secondary)",marginBottom:10}}>
        {missingOnly ? `${rows.length} with something missing` : `${rows.length} Pokémon`}
      </div>

      {rows.length === 0 ? (
        <div style={{textAlign:"center",padding:"40px 20px",color:"var(--text-secondary)",fontSize:14}}>
          {missingOnly
            ? "Nothing is missing: every Pokémon has its level, Nature, Sub Skills and ingredients."
            : `No Pokémon match "${search}"`}
        </div>
      ) : (
        <div className="card bulk">
          <table>
            <thead><tr>{BULK_EDIT_COLUMNS.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map(p => <BulkEditRow key={p.id} pokemon={p} onUpdateField={onUpdateField}/>)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const listNames = list => list.slice(0, 6).map(p => p.name).join(", ") + (list.length > 6 ? ` and ${list.length - 6} more` : "");

function ScannerPanel({status, plan, onAccept, onDiscard, onClose}) {
  const total = plan ? plan.news.length + plan.changed.length : 0;
  return (
    <section aria-label="Scanner" aria-live="polite" style={{background:plan?"var(--info-bg)":"var(--surface-alt)",border:`1px solid ${plan?"var(--info)":"var(--border)"}`,
      borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:16,display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
      <Icon name={status === "on" ? "check-circle" : "search"} size={22} style={{color:status === "on" ? "var(--info)" : "var(--text-muted)"}}/>
      <div style={{flex:1,minWidth:200}}>
        <div style={{fontSize:15,fontWeight:700}}>
          {plan ? (total ? "The scanner sent your Pokémon" : "Your Box already has all of it")
            : status === "on" ? "Scanner connected" : "Looking for the scanner…"}
        </div>
        <div style={{fontSize:14,color:"var(--text-secondary)",marginTop:2,lineHeight:1.5}}>
          {plan ? (
            <React.Fragment>
              {plan.news.length > 0 && <div><b>{plan.news.length} new:</b> {listNames(plan.news)}</div>}
              {plan.changed.length > 0 && <div><b>{plan.changed.length} updated:</b> {listNames(plan.changed)}</div>}
              {plan.rejected > 0 && <div style={{color:"var(--warn)"}}>{plan.rejected} can't be added: this app doesn't know their data yet.</div>}
            </React.Fragment>
          ) : status === "on" ? "Scan your Pokémon, then press Send to DrowsyCraft in the scanner."
            : "Open DrowsyCraft Scanner from your Desktop. If the browser asks to access apps or devices on this computer, choose Allow."}
        </div>
      </div>
      <div className="notice-actions" style={{marginTop:0}}>
        {plan && total > 0 && <button className="btn" onClick={onAccept}>Add to my Box</button>}
        {plan ? <button className="btn quiet" onClick={onDiscard}>{total > 0 ? "Discard" : "OK"}</button>
          : <button className="btn quiet" onClick={onClose}>{status === "on" ? "Disconnect" : "Cancel"}</button>}
      </div>
    </section>
  );
}

// ── Filters ──────────────────────────────────────────────────────────────────
// The Box and Who to raise look for Pokémon the way the game's own search does: any of what's chosen in a group, and
// every group at once. `of` gives the value(s) a Pokémon has; with `unlocked`, only the ones its level already opened.
const typeOf = p => GAME.species[p.species]?.type;
const LOOK_FOR = {
  type:       {title: "Types", of: p => [typeOf(p)]},
  specialty:  {title: "Specialty", of: p => [p.specialty]},
  berry:      {title: "Berries", of: p => [p.berry || GAME.species[p.species]?.berry]},
  ingredient: {title: "Ingredients", of: (p, unlocked) => [p.ingredients?.[0] || GAME.species[p.species]?.ingredient0?.[0]?.ingredient, ...[30, 60].map(lv => (!unlocked || p.level >= lv) && p.ingredients?.[lv])], many: true},
  skill:      {title: "Main Skill", of: p => [mainSkillGroup(p.mainSkill)]},
  sub:        {title: "Sub Skills", of: (p, unlocked) => SLOT_LEVELS.map(lv => (!unlocked || !isSubskillLocked(p.level, lv)) && p.subskills?.[lv]?.name), many: true},
};
const NO_LOOK = {text: "", shiny: false, unlocked: [], every: [], ...Object.fromEntries(Object.keys(LOOK_FOR).map(k => [k, []]))};
const toggled = (list, v) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];
const lookCount = look => Object.keys(LOOK_FOR).reduce((n, k) => n + look[k].length, look.shiny ? 1 : 0);
function fitsLook(p, look) {
  const q = plainText(look.text.trim());
  return (!q || plainText(p.name).includes(q) || plainText(p.species).includes(q)) && (!look.shiny || p.isShiny) && Object.entries(LOOK_FOR).every(([k, f]) => {
    if (!look[k].length) return true;
    const has = f.of(p, look.unlocked.includes(k));
    return look.every.includes(k) ? look[k].every(v => has.includes(v)) : look[k].some(v => has.includes(v));
  });
}

const TYPE_ICONS = {Normal: "paw-print", Fire: "fire", Water: "drop", Electric: "lightning", Grass: "leaf", Ice: "snowflake", Fighting: "hand-fist", Poison: "flask", Ground: "mountains",
  Flying: "feather", Psychic: "spiral", Bug: "bug", Rock: "sketch-logo", Ghost: "ghost", Dragon: "dragon", Dark: "moon", Steel: "nut", Fairy: "butterfly"};
const TypeIcon = ({type, size = 20}) => <span className="type-dot" aria-hidden="true" style={{width:size,height:size,background:`var(--type-${type.toLowerCase()})`}}><Icon name={TYPE_ICONS[type]} size={Math.round(size * .6)}/></span>;
// In the game's order, the one people know by heart; a new one goes last
const LOOK_ORDER = {
  ingredient: ["Large Leek", "Tasty Mushroom", "Fancy Egg", "Soft Potato", "Fancy Apple", "Fiery Herb", "Bean Sausage", "Moomoo Milk", "Honey", "Pure Oil", "Warming Ginger", "Snoozy Tomato", "Soothing Cacao", "Slowpoke Tail", "Greengrass Soybeans", "Greengrass Corn", "Rousing Coffee", "Plump Pumpkin", "Glossy Avocado"],
  skill: ["Charge Strength S", "Charge Strength M", "Dream Shard Magnet S", "Energizing Cheer S", "Charge Energy S", "Energy For Everyone S", "Extra Helpful S", "Ingredient Magnet S", "Cooking Power-Up S", "Metronome", "Tasty Chance S", "Helper Boost", "Berry Burst", "Skill Copy", "Ingredient Draw S"],
};
const inOrder = (k, names) => { const at = v => (LOOK_ORDER[k].indexOf(v) + 1) || 99; return [...names].sort((a, b) => at(a) - at(b) || a.localeCompare(b)); };
const specialtyName = s => s === "All" ? "All three" : s;
const lookIcon = {type: (v, size) => <TypeIcon type={v} size={size}/>, berry: (v, size) => <BerryIcon name={v} size={size}/>, ingredient: (v, size) => <IngredientIcon name={v} size={size}/>};

// The window with every filter. Nothing changes behind it until OK. `pool` is who they'd be looking among.
// What can be asked for, as pictures to tap. draft: what's chosen so far; setDraft: as React's own
function FilterPicks({draft, setDraft, pool}) {
  const owned = React.useMemo(() => Object.fromEntries(Object.entries(LOOK_FOR).map(([k, f]) => [k, new Set(pool.flatMap(p => f.of(p)))])), [pool]);
  const flip = (k, v) => setDraft(d => ({...d, [k]: toggled(d[k], v)}));
  // One they have nobody for stays in its place, but can't be chosen
  const pick = (k, v) => ({"aria-pressed": draft[k].includes(v), disabled: !owned[k].has(v) && !draft[k].includes(v), onClick: () => flip(k, v)});
  const group = (k, className, children) => (
    <section aria-label={LOOK_FOR[k].title}>
      <h3 className="filter-title">{LOOK_FOR[k].title}</h3>
      <div className={className}>{children}</div>
      {LOOK_FOR[k].many && [["unlocked", "Only if already unlocked"], ["every", "Must have all of these"]].map(([option, label]) => (
        <button key={option} className="camp" role="switch" aria-checked={draft[option].includes(k)} onClick={()=>flip(option, k)}><b style={{flex:1}}>{label}</b><span className="knob"/></button>
      ))}
    </section>
  );
  const pictures = (k, names) => names.map(v => (
    <button key={v} className="filter-pick" {...pick(k, v)}>
      <span className={k === "type" ? "filter-pic" : "filter-pic bubble"}>{lookIcon[k](v, k === "type" ? 44 : 38)}<Icon name="check-fat" size={28}/></span><span>{v}</span>
    </button>
  ));
  const skills = inOrder("skill", new Set([...owned.skill, ...draft.skill].filter(Boolean)));
  const subs = ["gold", "blue", "white"].flatMap(r => Object.keys(GAME.subskills).filter(n => GAME.subskills[n].rarity === r).sort());
  return (
    <React.Fragment>
      {group("type", "filter-types", pictures("type", Object.keys(TYPE_ICONS)))}
      {group("specialty", "filter-pills", ["Berries", "Ingredients", "Skills", ...(owned.specialty.has("All") || draft.specialty.includes("All") ? ["All"] : [])].map(v => (
        <button key={v} data-kind={v} {...pick("specialty", v)}>{draft.specialty.includes(v) && <Icon name="check-fat" size={15}/>}{!draft.specialty.includes(v) && <Icon name={SPECIALTY_ICON[v]} size={16}/>}{specialtyName(v)}</button>)))}
      {(draft.shiny || pool.some(p => p.isShiny)) && (
        <section aria-label="Looks">
          <button className="camp" role="switch" aria-checked={draft.shiny} onClick={()=>setDraft(d => ({...d, shiny: !d.shiny}))}><Icon name="sparkle" size={20} style={{color:"var(--gold-icon)"}}/><b style={{flex:1}}>Only shiny</b><span className="knob"/></button>
        </section>
      )}
      {group("berry", "filter-grid", pictures("berry", Object.keys(TYPE_ICONS).map(t => GAME.berries.find(b => b.type === t).name)))}
      {group("ingredient", "filter-grid", pictures("ingredient", inOrder("ingredient", GAME.ingredients.map(i => i.name))))}
      {group("skill", "filter-checks", skills.map(v => <label key={v} className="check"><input type="checkbox" checked={draft.skill.includes(v)} onChange={()=>flip("skill", v)}/><span>{v}</span></label>))}
      {group("sub", "filter-checks", subs.map(v => <button key={v} className={"sub " + GAME.subskills[v].rarity} {...pick("sub", v)}><span>{v}</span>{draft.sub.includes(v) && <Icon name="check-fat" size={20}/>}</button>))}
    </React.Fragment>
  );
}
// On a computer: at the side of the Box, which changes as they're tapped
function FilterSide({look, pool, onChange, onClose}) {
  return (
    <aside className="filter-side card" aria-label="Filters">
      <div className="filters-head">
        <h2>Filters</h2>
        <button disabled={!lookCount(look) && !look.unlocked.length && !look.every.length} onClick={()=>onChange({...NO_LOOK, text: look.text})}>Reset</button>
        <button className="icon-only" aria-label="Close the filters" onClick={onClose}><Icon name="x" size={18}/></button>
      </div>
      <div className="filters-body"><FilterPicks draft={look} setDraft={next=>onChange(typeof next === "function" ? next(look) : next)} pool={pool}/></div>
    </aside>
  );
}
function FilterSheet({look, pool, onDone, onClose}) {
  const frame = useRef(), [draft, setDraft] = useState(look), after = useRef(null);
  const out = useBackCloses(() => { if (after.current) onDone(after.current); onClose(); }), leave = next => out(() => { after.current = next || null; });
  const onKey = useOverScreen(frame, () => leave());
  const hits = pool.filter(p => fitsLook(p, draft)).length;
  return (
    <div className="ask filters" onClick={e=>{ if (e.target === e.currentTarget) leave(); }}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label="Filters" tabIndex={-1} onKeyDown={onKey}>
        <div className="filters-head">
          <h2>Filters</h2>
          <button disabled={!lookCount(draft) && !draft.unlocked.length && !draft.every.length} onClick={()=>setDraft({...NO_LOOK, text: draft.text})}>Reset</button>
        </div>
        <div className="filters-body">
          <FilterPicks draft={draft} setDraft={setDraft} pool={pool}/>
        </div>
        <div className="filters-foot"><button className="btn quiet" onClick={()=>leave()}>Cancel</button><button className="btn" onClick={()=>leave(draft)}><span aria-live="polite">{hits ? `See ${hits.toLocaleString()} Pokémon` : "Nobody matches"}</span></button></div>
      </div>
    </div>
  );
}

// Opens the filters; it goes beside the search
function FilterButton({look, pool, onChange}) {
  const [open, setOpen] = useState(false), n = lookCount(look);
  return (
    <React.Fragment>
      <button className="filter-open" aria-haspopup="dialog" aria-label={n ? `Filters, ${n} on` : "Filters"} data-on={n > 0 || undefined} onClick={()=>setOpen(true)}><Icon name="funnel" size={20}/><span>Filters</span>{n > 0 && <b>{n}</b>}</button>
      {open && <FilterSheet look={look} pool={pool} onDone={onChange} onClose={()=>setOpen(false)}/>}
    </React.Fragment>
  );
}
// The ones used most, always in sight, and under them what else is on, each with its way out
function QuickFilters({look, shiny, onChange}) {
  const quick = ["Berries", "Ingredients", "Skills"], titles = Object.entries(LOOK_FOR);
  const on = titles.flatMap(([k]) => look[k].map(v => ({k, v}))).filter(x => !(x.k === "specialty" && quick.includes(x.v)));
  const rules = titles.flatMap(([k, f]) => [look[k].length > 0 && look.unlocked.includes(k) && ["unlocked", k, `${f.title}: unlocked`], look[k].length > 1 && look.every.includes(k) && ["every", k, `${f.title}: all of these`]]).filter(Boolean);
  const out = (key, k, v, text) => <button key={k + v + key} className="chip" aria-label={`Remove ${text}`} onClick={()=>onChange({...look, [key]: toggled(look[key], v)})}>{key === k && lookIcon[k]?.(v, 22)}{text} <Icon name="x-circle" size={16}/></button>;
  return (
    <React.Fragment>
      <div className="chips quick-filters" role="group" aria-label="Show">
        {quick.map(k => <button key={k} className="chip" aria-pressed={look.specialty.includes(k)} onClick={()=>onChange({...look, specialty: toggled(look.specialty, k)})}><SpecialtyDot specialty={k} size={18}/>{k}</button>)}
        {(shiny || look.shiny) && <button className="chip" aria-pressed={look.shiny} onClick={()=>onChange({...look, shiny: !look.shiny})}><Icon name="sparkle" size={15}/><span>Shiny</span></button>}
      </div>
      {on.length > 0 && (
        <div className="chips filter-on" role="group" aria-label="Filters on">
          {on.map(({k, v}) => out(k, k, v, k === "specialty" ? specialtyName(v) : v))}
          {rules.map(([option, k, text]) => out(option, "", k, text))}
          <button className="chip" onClick={()=>onChange({...NO_LOOK, text: look.text})}>Clear all</button>
        </div>
      )}
    </React.Fragment>
  );
}

const boxMemory = {look: NO_LOOK, sort: "score"};

// The Box in parts, by what it's sorted by, so a long one has places to stop at. [title, list]; one part without a title when it's short
const PLACES = [[10, "Top 10"], [50, "11 to 50"], [100, "51 to 100"], [200, "101 to 200"], [Infinity, "The rest"]];
function boxSections(list, sort) {
  if (list.length < 40) return [["", list]];
  const partOf = /^(score|potential)$/.test(sort) ? (p, i) => PLACES.find(([to]) => i < to)[1]
    : /^rp/.test(sort) ? p => { const k = Math.floor((+p.rp || 0) / 1000); return k ? `RP ${k},000 to ${k},999` : "RP under 1,000"; }
    : /^name/.test(sort) ? p => { const c = plainText(p.name.trim())[0]?.toUpperCase(); return /[A-Z]/.test(c || "") ? c : "Others"; }
    : sort === "dex" ? p => REGIONS.find(r => dexNumber(p.species) >= r.min && dexNumber(p.species) <= r.max)?.name || "Others"
    : sort === "levelDesc" ? p => { const k = Math.floor((p.level || 0) / 10); return k ? `Lv. ${k}0 to ${k}9` : "Under Lv. 10"; }
    : p => specialtyName(p.specialty);
  const parts = new Map();
  list.forEach((p, i) => { const k = partOf(p, i); parts.has(k) ? parts.get(k).push(p) : parts.set(k, [p]); });
  return [...parts];
}
// Whether something that sticks under the header is stuck there now, and so has the list passing behind it
function useStuck(ref) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const see = () => setStuck(!!ref.current && window.scrollY > 40 && ref.current.getBoundingClientRect().top <= 62);
    window.addEventListener("scroll", see, {passive: true}); see();
    return () => window.removeEventListener("scroll", see);
  }, []);
  return stuck;
}
// Back to the start of a long list
function ToTop() {
  const [far, setFar] = useState(false);
  useEffect(() => {
    const see = () => setFar(window.scrollY > 1400);
    window.addEventListener("scroll", see, {passive: true}); see();
    return () => window.removeEventListener("scroll", see);
  }, []);
  return far ? <button className="to-top" aria-label="Back to the top" onClick={()=>window.scrollTo({top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"})}><Icon name="arrow-up" size={22}/></button> : null;
}

const SYNC_WORDS = {starting: "Connecting…", synced: "Synced", saving: "Saving…", offline: "Offline: syncs when you're back", error: "Sync paused: try again later", ask: "Choose a Box to keep"};
function RosterView({roster, cloud, onRemove, onEdit, onGoAdd, onGo, onImport, onUpdateIngredient, onUpdateField, onDone, openId, onOpen, onClose}) {
  const fileRef = useRef();
  const [look, setLook] = useState(boxMemory.look);
  const [sortKey, setSortKey] = useState(boxMemory.sort);
  const [fillIn, setFillIn] = useState(boxMemory.fillIn);
  const [mode, setMode] = useState("cards");
  const wide = useWide(), [side, setSide] = useState(boxMemory.side);
  Object.assign(boxMemory, {look, sort: sortKey, fillIn, side});
  const bar = useRef(), stuck = useStuck(bar);

  const sort = ROSTER_SORTS[sortKey];
  const unfilled = React.useMemo(() => roster.filter(missesIngredients), [roster]);
  const onlyUnfilled = fillIn && unfilled.length > 0;
  const shinies = React.useMemo(() => roster.filter(p => p.isShiny), [roster]);
  const pool = onlyUnfilled ? unfilled : roster, sorted = pool.filter(p => fitsLook(p, look)).sort(sort.cmp);
  const showPower = /^(score|potential)$/.test(sortKey);
  const opened = openId && roster.find(p => p.id === openId);
  const importInput = <ImportInput inputRef={fileRef} onImport={onImport}/>;

  if (roster.length === 0) return (
    <div className="narrow">
      <PageHead title="Box"/>
      <Empty title="Your Box is empty" action="Add my first Pokémon" onAction={onGoAdd} other={["Bring in a saved copy", () => fileRef.current?.click()]}>
        Add the Pokémon you have in the game to see which ones are your best.</Empty>
      {importInput}
    </div>
  );

  // Its own page inside the Box, with the same Back as the others
  if (mode === "bulk") return (
    <div>
      <PageHead title="Edit many" inner onBack={()=>setMode("cards")}>Change a few details of many Pokémon at once</PageHead>
      <BulkEditTable roster={roster} onUpdateField={onUpdateField}/>
    </div>
  );

  return (
    <div>
      <PageHead title="Box" right={<button className="btn quiet small" onClick={()=>setMode("bulk")}><Icon name="table" size={18}/> Edit many</button>}><span style={{whiteSpace:"nowrap"}}>{sorted.length < roster.length ? `${sorted.length} of ${roster.length}` : roster.length} Pokémon</span>{cloud.status !== "off" && SYNC_WORDS[cloud.status] && (
        <span style={{display:"block",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}><Icon name={cloud.status === "synced" ? "cloud-check" : cloud.status === "offline" || cloud.status === "error" ? "cloud-slash" : "cloud"} size={14}
          style={{verticalAlign:"-2px",color:cloud.status === "error" ? "var(--warn)" : "var(--text-muted)"}}/> {SYNC_WORDS[cloud.status]}</span>)}</PageHead>

          <div className="box-tools">
            <button className="btn quiet" onClick={()=>onGo(VIEWS.COMPARE)}><ScreenArt of={VIEWS.COMPARE}/> Compare</button>
            <button className="btn quiet" onClick={()=>onGo(VIEWS.SEEDS)}><ScreenArt of={VIEWS.SEEDS}/> Seeds & Mints</button>
            <button className="btn quiet" onClick={()=>onGo(VIEWS.GO)}><ScreenArt of={VIEWS.GO}/> Who can go</button>
          </div>
          {unfilled.length > 0 && (
            <section className="card" style={{marginBottom:12,padding:"8px 8px 8px 14px"}}>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <span style={{flex:1,minWidth:0,fontSize:15,fontWeight:700}}>{unfilled.length === 1 ? "1 Pokémon is missing ingredients" : `${unfilled.length} Pokémon are missing ingredients`}</span>
                <button className="btn quiet" style={{flex:"0 0 auto",minHeight:44,padding:"8px 16px",fontSize:14}} aria-pressed={onlyUnfilled} onClick={()=>setFillIn(v => !v)}>{onlyUnfilled ? "Show everyone" : "Show them"}</button>
              </div>
              {onlyUnfilled && (
                <p className="hint" style={{fontSize:14,margin:"6px 6px 4px 0"}}>
                  Open one and tap each ? to choose its ingredient, or <button onClick={onGoAdd} style={{background:"none",border:"none",padding:0,color:"var(--accent-strong)",fontWeight:700,textDecoration:"underline",fontSize:14}}>scan them again</button> and they'll fill in by themselves.
                </p>
              )}
            </section>
          )}
          <div ref={bar} className="box-search" data-stuck={stuck || undefined}>
            <div><Icon name="search" size={18}/>
            <input type="search" value={look.text} onChange={e=>setLook({...look, text: e.target.value})} aria-label="Search your Box" placeholder="Name or species"/></div>
          </div>
          <div className="box-bar">
            <div className="box-find">
              <select aria-label="Sort by" value={sortKey} onChange={e=>setSortKey(e.target.value)}>
                {Object.entries(ROSTER_SORTS).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              {wide ? <button className="filter-open" aria-expanded={!!side} data-on={lookCount(look) > 0 || undefined} onClick={()=>setSide(v => !v)}><Icon name="funnel" size={20}/><span>Filters</span>{lookCount(look) > 0 && <b>{lookCount(look)}</b>}</button>
                : <FilterButton look={look} pool={pool} onChange={setLook}/>}
            </div>
            <QuickFilters look={look} shiny={shinies.length > 0} onChange={setLook}/>
          </div>
          <div className={wide && side ? "box-cols" : undefined}>
          {wide && side && <FilterSide look={look} pool={pool} onChange={setLook} onClose={()=>setSide(false)}/>}
          <div>
          {look.shiny && shinies.length > 0 && <p role="status" className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{shinies.length} shiny Pokémon, {new Set(shinies.map(p => p.species)).size} species</p>}
          {sorted.length === 0 ? (
            <div className="card" style={{textAlign:"center"}}>
              <p style={{marginBottom:12}}>Nobody here matches.</p>
              <button className="btn quiet" onClick={()=>{ setLook(NO_LOOK); setFillIn(false); }}>Show everyone</button>
            </div>
          ) : boxSections(sorted, sortKey).map(([title, list]) => (
            <section key={title || "all"} aria-label={title || "Your Pokémon"}>
              {title && <h2 className="box-section">{title}<span>{list.length}</span></h2>}
              <div className="tiles">
                {list.map(p => {
                  const sp = GAME.species[p.species];
                  return (
                    <button key={p.id} className="tile" onClick={()=>onOpen(p.id)}>
                      <span className="tile-top"><span className="lv">Lv. {p.level}</span>
                        {sp && <span className="tile-kind"><SpecialtyDot specialty={sp.specialty} size={20}/><span className="sr-only">{specialtyName(sp.specialty)}</span>
                          {sp.berry && <React.Fragment><BerryIcon name={sp.berry} size={20}/><span className="sr-only">{sp.berry} berry</span></React.Fragment>}</span>}</span>
                      <PokemonSprite species={p.species} size={60} isShiny={p.isShiny}/>
                      <span className="nm">{nameParts(p.name).map((t, i) => i ? <small key={i}>{t}</small> : t)}</span>
                      <span className="val">{showPower ? "Power" : "RP"} <b>{showPower ? Math.round(powerOf(p, sort.target).total).toLocaleString() : (+p.rp || 0).toLocaleString()}</b></span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          </div>
          </div>
          <ToTop/>
      {opened && <PokemonSheet pokemon={opened} list={sorted} roster={roster} onGo={onGo} atLevel={sort.target} onShow={onOpen} onClose={onClose} onEdit={onEdit} onRemove={id=>{ onClose(); onRemove(id); }} onUpdateIngredient={onUpdateIngredient} onDone={onDone}/>}
    </div>
  );
}

// ── Settings ─────────────────────────────────────────────────────────────────
// One line of Settings. on: it's a switch; action: the word on its button; neither: only something to read
const LANG_KEY = "pks_lang"; // "es": the app in Spanish, see spanish.js
function Setting({icon, title, children, on, action, disabled, onClick}) {
  const words = <span className="set-words"><b>{title}</b>{children && <small>{children}</small>}</span>, pic = <Icon name={icon} size={22}/>;
  return on !== undefined ? <button className="set" role="switch" aria-checked={on} disabled={disabled} onClick={onClick}>{pic}{words}<span className="knob" aria-hidden="true"/></button>
    : <div className="set">{pic}{words}{action && <button className="btn quiet small" disabled={disabled} aria-label={`${action}: ${title}`} onClick={onClick}>{action}</button>}</div>;
}
// What isn't for every day: copies, sync, notifications, look and sound. What deletes goes last
function SettingsView({onBack, cloud, roster, savedAt, onExport, onImport, onExportPhotos, showBoard, shared, notify, onExportBoard, onImportBoard, theme, onTheme, sound, onSound, onScan, scanning}) {
  const box = useRef(), board = useRef(), [sure, setSure] = useState(false);
  return (
    <div className="narrow work settings">
      <PageHead art={VIEWS.SETTINGS} title="Settings" onBack={onBack}/>
      <div className="work-cols">
        <div>
          <h2 className="bar">Your Box</h2>
          <div className="card set-list">
            <Setting icon="download" title="Save a copy" action="Save" disabled={!roster.length} onClick={onExport}>{roster.length.toLocaleString()} Pokémon in a file{savedAt ? `. Last saved ${shortDate(window.Sync.groupDay(new Date(savedAt)))}` : ""}</Setting>
            <Setting icon="upload" title="Bring in a saved copy" action="Choose" onClick={()=>box.current?.click()}>It asks before changing any you already have</Setting>
            <Setting icon="calendar-blank" title="Your weeks" action="Save" onClick={onExportPhotos}>How your Box and your team were each week, in a file. Your group doesn't see it</Setting>
            {CAN_SCAN && <Setting icon="device-mobile" title="PC scanner" action={scanning ? "Disconnect" : "Connect"} onClick={onScan}>Reads your Pokémon through Phone Link</Setting>}
          </div>
          {showBoard && (
            <React.Fragment>
              <h2 className="bar">Board</h2>
              <div className="card set-list">
                {shared && shared.name && !shared.broken && <BoardReminder shared={shared} notify={notify}/>}
                <Setting icon="download" title="Save the Board" action="Save" onClick={onExportBoard}>Weeks and shinies, in a file</Setting>
                <Setting icon="upload" title="Bring in a saved Board" action="Choose" onClick={()=>board.current?.click()}>It takes the place of the one here</Setting>
              </div>
            </React.Fragment>
          )}
        </div>
        <div>
          <h2 className="bar">Look and sound</h2>
          <div className="card set-list">
            <Setting icon="moon-stars" title="Dark theme" on={theme === "dark"} onClick={onTheme}/>
            <Setting icon={sound ? "speaker-high" : "speaker-slash"} title="Sounds" on={!!sound} onClick={onSound}/>
            <Setting icon="globe" title="En español" on={window.Spanish.on} onClick={()=>{ store.set(LANG_KEY, window.Spanish.on ? "en" : "es"); window.location.reload(); }}>Los nombres del juego siguen en inglés</Setting>
          </div>
          {(cloud.ready || cloud.user) && (
            <React.Fragment>
              <h2 className="bar">Google sync</h2>
              <div className="card set-list">
                {cloud.user ? <Setting icon="cloud-check" title={SYNC_WORDS[cloud.status] || "Synced"} action="Stop" onClick={cloud.signOut}>{cloud.user.email}</Setting>
                  : <Setting icon="google-logo" title="Sign in with Google" action="Sign in" onClick={cloud.signIn}>The same Box on your phone and your computer</Setting>}
              </div>
            </React.Fragment>
          )}
          <h2 className="bar">About</h2>
          <div className="card set-list">
            <a className="set" href="./privacy.html"><Icon name="lock" size={22}/><span className="set-words"><b>Privacy</b><small>What's kept, and where</small></span><Icon name="caret-right" size={18}/></a>
            <Setting icon="info" title="Unofficial fan app">Not made or approved by Nintendo or The Pokémon Company</Setting>
          </div>
          {cloud.user && (
            <React.Fragment>
              <h2 className="bar">Delete</h2>
              <div className="card set-list">
                {sure ? (
                  <div className="set-sure" role="alertdialog" aria-label="Delete the cloud copy">
                    <p><b>Delete your Box from the cloud, your sync account, and your name and results on the Board?</b></p>
                    <p className="hint">The Box on this device stays. This can't be undone.</p>
                    <button className="btn danger solid wide" onClick={()=>{ setSure(false); cloud.deleteAccount(); }}><Icon name="trash" size={18}/> Delete</button>
                    <button className="btn quiet wide" autoFocus onClick={()=>setSure(false)}>Cancel</button>
                  </div>
                ) : <Setting icon="trash" title="Delete the cloud copy" action="Delete" onClick={()=>setSure(true)}>It asks first. The Box on this device stays</Setting>}
              </div>
            </React.Fragment>
          )}
        </div>
      </div>
      <ImportInput inputRef={box} onImport={onImport}/>
      <ImportInput inputRef={board} onImport={onImportBoard}/>
    </div>
  );
}

function ImportInput({inputRef, onImport}) {
  return <input ref={inputRef} type="file" accept=".json" style={{display:"none"}} aria-hidden="true" tabIndex={-1}
    onChange={e => {
      const f = e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = ev => onImport(ev.target.result);
      r.readAsText(f);
      e.target.value = "";
    }}/>;
}

// ── Home ─────────────────────────────────────────────────────────────────────
// ── To do this week ───────────────────────────────────────────────────────────
// One list on Home with the best move from each screen: Nap Island, candies, a Good Sleep Day
// and seeds or mints. Each Pokémon gets one job, so the list never says the same name twice.
// naps: who to send to Nap Island (useNapPicks), null while it's unknown. raises: who adds the most to this week's Dream Team (useRaises); null while it's unknown, false without a week chosen. boost: the kind of Candy Boost they count; by: their area bonus this week (withArea)
// "951,956 Dream Shards" for a candy step, and how far what they typed goes when it isn't enough
function candyPrice(p, s, boost) {
  const F = window.Formulas, have = openWeek().have || {}, line = F.candyOf(p.species), candy = have.candy?.[line], shards = have.shards;
  const less = [candy >= 0 && candy < s.candy && `${shortNumber(candy)} candies`, shards >= 0 && shards < s.shards && `${shortNumber(shards)} Dream Shards`].filter(Boolean);
  if (!less.length) return {price: `${shortNumber(s.shards)} Dream Shards`, note: ""};
  const reach = F.levelWithin(p, Math.min(candy ?? Infinity, boost ? boost.perDay * boost.days : Infinity), shards ?? Infinity, boost);
  return {price: `${shortNumber(s.shards)} Dream Shards`, note: `You have ${less.join(" and ")}: ${reach > p.level ? `enough for Lv.\u00a0${reach}` : "not enough for a level yet"}`};
}
function weekTodo(roster, today = window.SleepEvents.gameDay(), raises = false, boost = "", by = 1, naps = false) {
  const F = window.Formulas, used = new Set(), out = [];
  const pct = r => Math.max(1, Math.round(r.gain / r.before * 100));
  // Someone already on Nap Island: when to bring them back, instead of who to send
  const there = napStays().map(s => ({stay: s, pokemon: roster.find(p => p.id === s.id)})).filter(x => x.pokemon);
  for (const x of there) {
    const s = F.napStay(x.stay.since, today);
    used.add(x.pokemon.id);
    out.push({key: "nap-" + x.pokemon.id, pokemon: x.pokemon, view: VIEWS.NAP,
      title: s.ready ? `Bring ${x.pokemon.name} back from Nap Island` : `${x.pokemon.name} is on Nap Island`,
      text: s.ready ? "The full week is done" : `Day ${s.days} of 7 · ready ${dayLabel(s.readyOn)}`});
  }
  const pick = !there.length && naps ? F.napOrder(roster, naps, false, thisWeeksTeam(openWeek(), raises)).find(r => !r.busy) : null;
  const nap = there.length || naps !== false ? null : expGains(roster, p => F.napExpPerDay(p.nature, false) * NAP_WEEK)[0];
  if (pick) {
    used.add(pick.pokemon.id);
    out.push({key: "nap", pokemon: pick.pokemon, view: VIEWS.NAP, title: `Send ${pick.pokemon.name} to Nap Island`, text: `${napUse(pick)} · ${napWay(pick)}`});
  } else if (nap) {
    used.add(nap.pokemon.id);
    out.push({key: "nap", pokemon: nap.pokemon, view: VIEWS.NAP, title: `Send ${nap.pokemon.name} to Nap Island`,
      text: `Back at Lv. ${nap.to} · +${pct(nap)}% Power`});
  }
  const step = kinds => { const s = raises && raises.steps.find(s => kinds.includes(s.kind) && !used.has(s.id) && roster.some(p => p.id === s.id)); return s && {...s, pokemon: roster.find(p => p.id === s.id)}; };
  const raise = step(["candy"]), candy = raises === false && F.bestCandySteps(roster, used)[0];
  if (raise) {
    used.add(raise.pokemon.id);
    out.push({key: "candy", pokemon: raise.pokemon, open: true, title: `Give ${raise.pokemon.name} ${shortNumber(raise.candy)} candies`, ...candyPrice(raise.pokemon, raise, boostPlan(boost, today)), text: `To Lv. ${raise.to}${raise.plain ? ` · ${BOOST_NAMES[boost]}` : ""} · ${stepGain(raise, by)}${stepIslands(raise)}`});
  } else if (candy) {
    used.add(candy.pokemon.id);
    out.push({key: "candy", pokemon: candy.pokemon, open: true, title: `Give ${candy.pokemon.name} ${shortNumber(candy.candy)} candies`,
      ...candyPrice(candy.pokemon, candy), text: `Lv. ${candy.to}: its ${unlockName(candy.to)} · +${pct({gain: candy.gain, before: powerOf(candy.pokemon).total || 1})}% Power`});
  }
  const [g] = window.SleepEvents.goodSleepDays(today, 1);
  if (daysUntil(g.start, today) <= 7) {
    const nightsExp = g.nights.reduce((a, n) => a + n.exp, 0);
    const moon = expGains(roster.filter(p => !used.has(p.id)), p => SLEEP_EXP * nightsExp * sleepExpRate(p.nature))[0];
    if (moon) {
      used.add(moon.pokemon.id);
      out.push({key: "moon", pokemon: moon.pokemon, view: VIEWS.EVENTS, title: `Bring ${moon.pokemon.name} on the full moon`,
        text: `${dayLabel(g.start)} – ${dayLabel(g.end)} · reaches Lv. ${moon.to}`});
    }
  }
  const useful = step(["main", "sub", "mint"]);
  if (useful) out.push({key: "seed", pokemon: useful.pokemon, open: true, title: `Got a ${SEED_ITEMS[useful.kind].label}? Use it on ${useful.pokemon.name}`, text: stepGain(useful, by) + stepIslands(useful)});
  const seed = !useful && raises !== null && Object.keys(SEED_ITEMS).map(item => ({item, r: F.rankItem(roster, item).find(r => !used.has(r.pokemon.id))}))
    .filter(s => s.r).sort((a, b) => b.r.gain / b.r.before - a.r.gain / a.r.before)[0];
  if (seed) out.push({key: "seed", pokemon: seed.r.pokemon, view: VIEWS.SEEDS, item: seed.item,
    title: `Got a ${SEED_ITEMS[seed.item].label}? Use it on ${seed.r.pokemon.name}`, text: `+${pct(seed.r)}% Power`});
  return out;
}

function WeekTodo({roster, onGo}) {
  const today = window.SleepEvents.gameDay();
  const boost = window.SleepEvents.candyBoost(today); // on Home only once it can be used
  const raises = useRaises(roster, openWeek(), false, boost?.on ? boostPlan(boost.kind, today) : undefined);
  const [week] = useWeek(), by = withArea(week, week.island);
  const naps = useNapPicks(roster, raises === null || !!week.nap?.length);
  const list = React.useMemo(() => weekTodo(roster, today, raises, boost?.kind, by, naps), [roster, today, raises, boost?.kind, by, naps, week]);
  if (!list.length) return null;
  return (
    <section className="card home-todo">
      <h2 style={{fontSize:19,fontWeight:800,marginBottom:8}}>To do this week</h2>
      <ul style={{listStyle:"none",display:"grid",gridTemplateColumns:"minmax(0, 1fr)",gap:6}}>
        {list.map(t => (
          <li key={t.key}>
            <button onClick={()=>{ if (t.item) seedsShown = {item: t.item, all: false}; t.open ? onGo(VIEWS.ROSTER, t.pokemon.id) : onGo(t.view); }}
              style={{width:"100%",display:"flex",alignItems:"center",gap:10,padding:"5px 10px 5px 6px",borderRadius:"var(--radius-control)",border:"1px solid var(--border)",
                background:"var(--surface)",color:"var(--text-primary)",textAlign:"left"}}>
              <PokemonSprite species={t.pokemon.species} size={38} isShiny={t.pokemon.isShiny}/>
              <span style={{flex:1,minWidth:0}}>
                <span style={{display:"block",fontSize:14,fontWeight:800,lineHeight:1.25,overflowWrap:"anywhere"}}>{t.title}</span>
                <span style={{display:"block",fontSize:13,lineHeight:1.3,color:"var(--text-secondary)"}}>
                  {[t.price, ...t.text.split(" · ")].filter(Boolean).map((part, i) => <React.Fragment key={i}>{i > 0 && " · "}<span style={{whiteSpace:"nowrap"}}>{part}</span></React.Fragment>)}
                </span>
                {t.note && <span className="todo-note">{t.note}</span>}
              </span>
              <Icon name="caret-right" size={14}/>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// A quiet row under This week's main button: news and the Board, a step below the button itself
function HomeRow({icon, onClick, children}) {
  return (
    <button className="home-row" onClick={onClick}>
      <Icon name={icon} size={18} style={{color:"var(--accent-strong)",flexShrink:0}}/><span style={{flex:1,minWidth:0}}>{children}</span><Icon name="caret-right" size={14}/>
    </button>
  );
}
// A player's Pokémon with a face for how they're doing: first, mid, last or party. Nothing for who has no drawing
function PlayerFace({name, mood}) {
  const at = window.DishArt.playerFace(name, mood);
  return at ? <span className="player-face" data-mood={mood} aria-hidden="true"><i style={{backgroundPosition:at}}/>{mood === "first" && <span className="player-crown" dangerouslySetInnerHTML={{__html: window.DishArt.crown()}}/>}</span> : null;
}
// Someone's place: their face with the number on its left corner, or only the number for who has no drawing
function PlaceFace({name, place, mood, won}) {
  const face = !!window.DishArt.playerFace(name, mood);
  const medal = <span className="medal" data-place={place || undefined}>{place || "–"}{won && !face && <Icon name="crown" size={18}/>}</span>;
  return face ? <span className="place-face"><PlayerFace name={name} mood={mood}/>{medal}</span> : medal;
}
// On a phone, someone's place in two lines, so everyone fits without scrolling: the rest opens with a tap
function RaceTap({r, me, mood, open, onOpen}) {
  return (
    <li data-me={r.name === me || undefined} data-first={r.place === 1 || undefined} data-won={r.won || undefined}>
      <button className="race-tap" aria-expanded={open} onClick={onOpen}>
        <span className="race-top">
          <PlaceFace name={r.name} place={r.place} mood={mood} won={r.won}/>
          <span className="race-lines">
            <span><span className="race-name">{r.name}</span>{r.spot}<span className="race-value">{r.value}</span></span>
            <span><small>{r.place ? r.gap || (r.won ? "Won the week" : "In the lead") : "Not posted yet"}</small>{r.rankShort}<Icon name={open ? "caret-up" : "caret-down"} size={14}/></span>
            {r.older && <span><OlderNumber day={r.older}/></span>}
          </span>
        </span>
        <WeekShinies list={r.shinies}/>
        {r.place > 0 && <span className="race-bar" aria-hidden="true"><span style={{width:`${Math.round(Math.min(1, r.share || 0) * 1000) / 10}%`}}/></span>}
      </button>
      {open && <div className="race-more">
        {r.where && <p>{r.where}</p>}{r.dish && <p>{r.dish}</p>}{r.rank && <p>{r.rank}</p>}
        {r.right && <p>{r.right}</p>}{r.place > 0 && r.left && <p>{r.left}</p>}
        {r.fair && <p><b>Fair score {powerText(r.fair.score)}</b>{r.fair.first && " · the highest"}</p>}
        {r.fair && <FairNote fair={{[r.name]: r.fair}}/>}
      </div>}
    </li>
  );
}
// Someone's number from before the newest one: it can't be compared as it is
const OlderNumber = ({day}) => <span className="older"><Icon name="clock" size={14}/>{`${dayName(day)}'s number`}</span>;
// Everyone's place, first to last. tap: on a phone, in short (RaceTap). rows: {name, place (0 without a number), share (0 to 1 of the first one's), value, rank, gap, where, dish, left, right, fair (Sync.fairScores), older (the day of a number that isn't from the newest one's),
// spot and rankShort (the place and the rank, in short)}
function Race({rows, me, up, tap}) {
  const narrow = !useWide(900), [open, setOpen] = useState("");
  if (tap && narrow) return <ol className="race" data-tap data-up={up || undefined}>{rows.map(r => <RaceTap key={r.name} r={r} me={me} mood={r.won ? "party" : window.DishArt.moodOf(r.place, rows.map(x => x.place))} open={open === r.name} onOpen={()=>setOpen(open === r.name ? "" : r.name)}/>)}</ol>;
  return (
    <ol className="race" data-up={up || undefined}>
      {rows.map(r => (
        <li key={r.name} data-me={r.name === me || undefined} data-first={r.place === 1 || undefined} data-won={r.won || undefined}>
          <span className="race-top">
            <PlaceFace name={r.name} place={r.place} mood={r.won ? "party" : window.DishArt.moodOf(r.place, rows.map(x => x.place))} won={r.won}/>
            <span className="race-name">{r.name}{r.where && <small>{r.where}</small>}{r.dish && <small>{r.dish}</small>}<WeekShinies list={r.shinies}/>{r.gap && <small>{r.gap}</small>}{r.older && <OlderNumber day={r.older}/>}</span>
            <span className="race-value">{r.value}{r.rank}</span>
          </span>
          {r.place > 0 && <span className="race-bar" aria-hidden="true"><span style={{width:`${Math.round(Math.min(1, r.share || 0) * 1000) / 10}%`}}/></span>}
          {(r.left || r.right) && <span className="race-note"><span>{r.left}</span><span>{r.right}</span></span>}
          {r.fair && <span className="race-note"><span><b>Fair score {powerText(r.fair.score)}</b>{r.fair.first && " · the highest"}</span></span>}
        </li>
      ))}
    </ol>
  );
}
// The shinies someone found in a week, as pictures; nothing if there were none
const WeekShinies = ({list}) => list?.length ? <span className="week-shinies" role="img" aria-label={`Shinies: ${list.map(s => s.species).join(", ")}`}>
  {list.map(s => <span key={s.id} title={s.species}><PokemonSprite species={s.species} size={34} isShiny/></span>)}</span> : null;
// "Taupe Hollow +55%": the island someone plays on and their area bonus there
// short: only the picture and the bonus, where the name would take three lines
const PlaceName = ({place, short}) => place ? <span className="place"><IslandPicture name={place.island} size={22} named={short}/>{short ? place.bonus !== null && `+${place.bonus}%` : placeText(place)}</span> : null;
// The kind of dish someone's Snorlax wants this week
const DISH_TYPE_ICON = {"Curries & Stews": "cooking-pot", "Salads": "bowl-food", "Desserts & Drinks": "cake"};
// The game's picture of each kind of dish (its Mixed Curry, Salad and Juice); an icon stands in if it can't load
function DishTypePicture({type, size}) {
  const [broken, setBroken] = useState(""), name = window.DishArt.MIXED[type];
  if (!name || broken === name) return <span className="dish-type" aria-hidden="true" style={{width:size,height:size}}><Icon name={DISH_TYPE_ICON[type] || "cooking-pot"} size={Math.round(size * .7)}/></span>;
  return <img className="dish-type" key={name} src={window.DishArt.pictureUrl(name)} alt="" width={size} height={size} crossOrigin="anonymous" decoding="async" onError={()=>setBroken(name)} style={{width:size,height:size}}/>;
}
const DishType = ({type}) => <span className="place"><DishTypePicture type={type} size={22}/><span>{type}</span></span>;
const placeText = p => p && p.island + (p.bonus !== null ? ` +${p.bonus}%` : "");
// A season's points and the weeks won, always both and always apart: a tied week is shared, so they can differ
const wonText = n => n === 1 ? "1 week won" : `${n} weeks won`;
const FairNote = ({fair}) => Object.keys(fair).length > 0 && <p className="hint" style={{fontSize:13,marginTop:8}}>Fair score is the number without the area bonus, to compare different islands. It's only for reference: the highest Drowsy Power wins.</p>;
const PaceNote = ({children}) => <p className="pace"><Icon name="trend-up" size={20}/><span>{children}</span></p>;
// All Monday, the first day of a new week: who won the one that just closed
function Champion({week, scores, meta, me}) {
  const S = window.Sync, names = S.winnersOf(scores || []);
  if (!names.length || S.boardDay(new Date()) !== S.addDays(week, 7)) return null;
  const place = names.length === 1 && S.placeOf(meta, names[0]);
  return <WeekWinner title="Last week's winner" names={names} scores={scores} me={me} label={S.weekLabel(week)}>{place && <p><PlaceName place={place}/></p>}</WeekWinner>;
}
// Who won a week, celebrating. scores: [{name, power}], empty when only `power`, the winner's number, was noted, or not even that
function WeekWinner({title, names, scores, power: noted, me, label, children}) {
  const mine = names.includes(me), power = Math.max(0, noted || 0, ...scores.map(s => s.power));
  const faces = names.filter(n => window.DishArt.playerFace(n, "party")); // celebrating, or our cup if nobody who won has a drawing
  const second = Math.max(0, ...scores.filter(s => s.power < power).map(s => s.power));
  return (
    <section className="champion" data-mine={mine || undefined} aria-label={title}>
      {mine && <Sparks/>}
      {faces.length ? <span className="champion-faces" data-many={faces.length > 1 || undefined}>{faces.map(n => <PlayerFace key={n} name={n} mood="party"/>)}</span>
        : <span aria-hidden="true" dangerouslySetInnerHTML={{__html: window.DishArt.trophy()}}/>}
      <div>
        <span className="tag"><Icon name="calendar-blank" size={14}/>{label}</span>
        <h2>{mine && names.length === 1 ? "You won the week!" : `${window.SleepEvents.listed(names.map(n => n === me ? "You" : n))} ${names.length > 1 ? "tied for the week!" : "won the week!"}`}</h2>
        {power > 0 && <p className="champion-power">{powerText(power)}</p>}
        {second > 0 && <p>{powerText(power - second)} ahead of second place</p>}
        {children}
      </div>
    </section>
  );
}
// On Home, last week's numbers are only asked for on Mondays, for the cup. The rest of the week it's one line, from the Board
function HomeChampion({shared}) {
  const S = window.Sync, now = new Date(), week = S.postingWeek(now), last = S.addDays(week, -7), monday = S.boardDay(now) === week;
  const [scores, setScores] = useState(null), [meta, setMeta] = useState({});
  useEffect(() => monday ? window.Cloud.listenBoardWeek(shared.user, last, true, {meta: setMeta, posted: () => {}, mine: () => {}, scores: setScores}, e => console.warn("Board:", e)) : undefined, [last, monday]);
  return monday ? <Champion week={last} scores={scores} meta={meta} me={shared.name}/> : null;
}
// How everyone stands this week, live. {scores, meta, ranked, at, text, daysLeft}: at is this person's place in ranked, -1 without a number; null for who isn't on the Board
function useBoardNow(shared) {
  const S = window.Sync, on = !!(shared && shared.name), week = S.postingWeek(new Date());
  const [scores, setScores] = useState(null), [meta, setMeta] = useState({});
  useEffect(() => on ? window.Cloud.listenBoardWeek(shared.user, week, true, {meta: setMeta, posted: () => {}, mine: () => {}, scores: setScores},
    e => console.warn("Board:", e)) : undefined, [week, on]);
  if (!on) return null;
  const ranked = [...(scores || [])].sort((a, b) => b.power - a.power), at = ranked.findIndex(s => s.name === shared.name), top = ranked[0];
  const text = !scores ? "Seeing how this week is going…"
    : !top ? "Nobody has posted yet. Be the first"
    : at < 0 ? `${top.name} leads. You haven't posted yet`
    : at === 0 ? (ranked[1] ? `You're ahead by ${powerText(top.power - ranked[1].power)}` : "You're ahead, and the only one so far")
    : `You're ${powerText(top.power - ranked[at].power)} behind ${top.name}`;
  return {scores, meta, ranked, at, top, text, daysLeft: 7 - S.weekDays(week).indexOf(S.boardDay(new Date()))};
}
const placeWord = n => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
const daysLeftText = n => n > 1 ? `${n} days left` : "Last day";
// The place they had this week the last time they looked. Returns true once, when they've gone up since
const PLACE_KEY = "pks_place"; // {week, place}
function useMovedUp(week, place) {
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!place) return;
    const was = store.json(PLACE_KEY);
    if (was?.week === week && place < was.place) setUp(true);
    if (was?.week !== week || was.place !== place) store.set(PLACE_KEY, JSON.stringify({week, place}));
  }, [week, place]);
  return up;
}
const MovedUp = ({place}) => <p className="tag best moved-up" role="status"><Icon name="arrow-fat-up" size={14}/>You moved up to {placeWord(place)}</p>;
// The competition, on Home
function HomeBoard({shared, now, board, onGo}) {
  const S = window.Sync, {scores, meta, ranked, at, top, text, daysLeft} = now, pace = scores && chaseText(scores, shared.name);
  const place = s => ranked.findIndex(x => x.power === s.power) + 1, up = useMovedUp(S.postingWeek(new Date()), at >= 0 ? place(ranked[at]) : 0);
  const last = S.addDays(S.postingWeek(new Date()), -7), closed = S.boardDay(new Date()) !== S.addDays(last, 7) && board.weeks.find(w => w.id === "week_" + last && w.winners.length);
  return (
    <section className="card home-board">
      <h2 className="card-title" style={{marginBottom:2,display:"flex",alignItems:"center",gap:8}}><Icon name="poke-trophy" size={22}/> This week<span className="tag" style={{marginLeft:"auto"}}>{daysLeftText(daysLeft)}</span></h2>
      {up && <MovedUp place={place(ranked[at])}/>}
      <p style={{fontSize:15,color:"var(--text-secondary)"}}>{text}</p>
      {ranked.length > 0 && <Race up={up} me={shared.name} rows={ranked.map(s => ({name: s.name, place: place(s), share: s.power / top.power, value: powerText(s.power), where: S.placeOf(meta, s.name) && <PlaceName short place={S.placeOf(meta, s.name)}/>, rank: <Rank island={S.placeOf(meta, s.name)?.island} power={s.power} short/>}))}/>}
      {pace && <PaceNote>{pace}</PaceNote>}
      <button className="btn wide" style={{marginTop:10}} onClick={()=>{ boardTab = "week"; onGo(VIEWS.BOARD); }}>{scores && at < 0 ? "Post my number" : "Open the Board"}</button>
      {closed && <p className="last-week">{closed.winners.some(n => window.DishArt.playerFace(n, "party")) ? closed.winners.map(n => <PlayerFace key={n} name={n} mood="party"/>) : <Icon name="crown" size={16}/>}Last week: {closed.winners.map(n => n === shared.name ? "you" : n).join(" and ")} won{closed.scores && ` with ${powerText(Math.max(...Object.values(closed.scores)))}`}</p>}
    </section>
  );
}
// The five of the last Dream Team they looked at, if it's still for this week's island and dish type
function HomeTeam({week, roster}) {
  const last = store.json(TEAM_KEY), byId = new Map(roster.map(p => [p.id, p]));
  if (!last || last.island !== week.island || last.meal !== week.meal || !Array.isArray(last.members) || !last.members.some(m => byId.has(m.id))) return null;
  return (
    <div style={{marginTop:10}}>
      <TeamFaces members={last.members} byId={byId} size={46}/>
      <p style={{marginTop:4,fontSize:14,color:"var(--text-secondary)"}}>{last.name}{last.dish ? ` for ${last.dish}` : ""}{last.versus < -0.005 && `, ${versusText(last.versus)} than your strongest`}</p>
      {last.total > 0 && <StrengthTap parts={last} eventName={last.events} bonus={areaOf(week, week.island)} island={week.island}/>}
    </div>
  );
}
function HomeView({onBack, roster, board, onGo, onImport, onSignIn, signingIn, shared}) {
  const fileRef = useRef();
  const onBoard = !!(shared && shared.name); // in the competition: it goes first
  const now = useBoardNow(shared);
  const week = openWeek();
  const meal = Object.keys(DISH_TYPE_TO_KEY).find(k => DISH_TYPE_TO_KEY[k] === week.meal);
  const best = React.useMemo(() => [...roster].sort(ROSTER_SORTS.score.cmp).slice(0, 5), [roster]);
  const today = window.SleepEvents.gameDay(), planned = window.SleepEvents.eventToPlan(today);
  // This week's screens that aren't in the phone's bar; the rest are in More
  const shortcut = (title, view) => (
    <ScreenLink className="home-shortcut" to={view} onGo={onGo}>
      <ScreenArt of={view}/>{title}
    </ScreenLink>
  );
  const help = (
    <details className="card home-help" style={{paddingTop:4,paddingBottom:4,marginTop:16}}>
      <summary>What do the numbers mean?</summary>
      <div style={{display:"grid",gap:10,paddingBottom:12}}>
        <p><b>RP</b> is the number you see in the game.</p>
        <p><b>Power</b> is ours. It starts from the game's RP formula but leaves out bonuses that don't help your team, like Sleep EXP or Dream Shards. The higher it is, the more berries, ingredients and skill you get.</p>
        <p><b>Dream Team</b> looks for the five Pokémon that give Snorlax the most strength this week, or for the biggest dishes you can cook.</p>
      </div>
    </details>
  );
  const credits = (
    <p className="hint home-credits" style={{textAlign:"center",margin:"22px 8px 0"}}>
      DrowsyCraft is an unofficial fan app, not connected to The Pokémon Company, Nintendo or SELECT BUTTON. Game data from Neroli's Lab and nitoyon's pokesleep-tool; pictures from PokéAPI. Version {GAME.meta.version} · <a href="./privacy.html">Privacy</a>
    </p>
  );

  if (roster.length === 0) return (
    <div className="narrow">
      <div className="card" style={{padding:"22px 20px"}}>
        <div style={{display:"flex",alignItems:"center",gap:14}}>
          <img src="./icon-header.png" alt="" width={64} height={64} style={{borderRadius:"50%"}}/>
          <h1 className="display" style={{fontSize:23,fontWeight:800,lineHeight:1.2}}>Welcome to DrowsyCraft</h1>
        </div>
        <p style={{marginTop:12}}>Your helper for Pokémon Sleep. It tells you which Pokémon to raise and which team to use each week.</p>
        <ol className="steps">
          <li><b>Add your Pokémon</b>Record your screen in the game, or type them in.</li>
          <li><b>Tell us about your week</b>Your island and what Snorlax wants to eat.</li>
          <li><b>Get your Dream Team</b>The five that give Snorlax the most strength, and what they cook.</li>
        </ol>
        <button className="btn wide" onClick={()=>onGo(VIEWS.ADD)}>Add my first Pokémon</button>
        <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>fileRef.current?.click()}>I have a saved copy</button>
        {onSignIn && (
          <React.Fragment>
            <button className="btn quiet wide" style={{marginTop:10}} onClick={onSignIn} disabled={signingIn} aria-busy={signingIn}>
              <Icon name="google-logo" size={18}/> {signingIn ? "Signing in…" : "Sign in with Google"}</button>
            <p className="hint" style={{textAlign:"center",marginTop:6}}>Brings your Box from another device. For invited players. <a href="./privacy.html">What sync keeps</a></p>
          </React.Fragment>
        )}
        <ImportInput inputRef={fileRef} onImport={onImport}/>
      </div>
      {help}
      {credits}
    </div>
  );

  return (
    <div className={"narrow home-page" + (onBoard ? " with-board" : "")}>
      {onBack && <PageHead title="My week" onBack={onBack}/>}
      <header className="hero">
        <span className="tag"><Icon name="calendar-blank" size={14}/>{window.Sync.weekLabel(window.Sync.postingWeek(new Date()))}</span>
        <h1>{week.island && <IslandPicture name={week.island} size={36}/>}<span>{week.island || "Your week"}</span></h1>
        <p className={meal && "hero-dish"}>{meal && <DishTypePicture type={meal} size={36}/>}<span>{meal || "Choose your island to get your Dream Team"}</span></p>
        {now?.at >= 0 && <p className="hero-stand"><span className="medal" data-place={now.at + 1}>{now.at + 1}</span><span><b>{placeWord(now.at + 1)} place</b>{now.text.replace("You're ", "").replace(/^./, c => c.toUpperCase())} · {daysLeftText(now.daysLeft).toLowerCase()}</span></p>}
      </header>

      <div className="home-col">
      <WeekTodo roster={roster} onGo={onGo}/>
      {onBoard && <div className="home-rank"><HomeChampion shared={shared}/><HomeBoard shared={shared} now={now} board={board} onGo={onGo}/></div>}
      </div>

      <div className="home-col">
      <section className="card">
        <div style={{display:"flex",alignItems:"center",gap:12}}>
          <div style={{flex:1,minWidth:0}}>
            <h2 className="card-title" style={{marginBottom:0}}>Dream Team</h2>
            {!(week.island && meal) && <p style={{fontSize:15,color:"var(--text-secondary)"}}>Tell us your island and what Snorlax wants to eat.</p>}
            {campOn(week) && <p style={{marginTop:2,display:"flex",alignItems:"center",gap:6,fontSize:13,fontWeight:700,color:"var(--info)"}}><Icon name="ticket" size={16}/> Good Camp Ticket until {campEnd(week)}</p>}
          </div>
          {GAME.recipes.some(r => r.name === week.dish && r.type === week.meal) && <DishPicture name={week.dish} size={52}/>}
        </div>
        <HomeTeam week={week} roster={roster}/>
        <button className={onBoard ? "btn quiet wide" : "btn wide"} style={{marginTop:10}} onClick={()=>onGo(VIEWS.TEAM)}>{week.island && meal ? "See my Dream Team" : "Find my Dream Team"}</button>
        {GAME_LINK && <a className="btn quiet wide" href={GAME_LINK.href} style={{marginTop:8,textDecoration:"none"}}>
          <Icon name="game-controller" size={18}/> {GAME_LINK.label}</a>}
      </section>
      <HomeEvents key={planned?.id} e={planned} today={today} roster={roster} onGo={onGo}/>
      <nav className="home-shortcuts" aria-label="Other screens">
        {shortcut("Island plan", VIEWS.PLAN)}
        {shortcut("Dishes", VIEWS.DISHES)}
        {shortcut("Seeds & Mints", VIEWS.SEEDS)}
      </nav>

      <section className="card home-best">
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,marginBottom:6}}>
          <h2 className="card-title" style={{marginBottom:0}}>Your strongest</h2>
          <button onClick={()=>onGo(VIEWS.ROSTER)} style={{minHeight:44,border:"none",background:"none",color:"var(--accent-strong)",fontSize:14,fontWeight:700,display:"flex",alignItems:"center",gap:4}}>
            {roster.length} in your Box <Icon name="caret-right" size={14}/></button>
        </div>
        <div className="best-row">
          {best.map(p => (
            <button key={p.id} onClick={()=>onGo(VIEWS.ROSTER, p.id)} aria-label={p.name}>
              <PokemonSprite species={p.species} size={54} isShiny={p.isShiny}/>
              <span>{nameParts(p.name)[0].replace(/\*+$/, "")}</span>
            </button>
          ))}
        </div>
      </section>
      </div>
      {help}
      {credits}
    </div>
  );
}

// ── What you're missing ───────────────────────────────────────────────────────
const SLEEP_TYPES = ["Dozing", "Snoozing", "Slumbering"];
const mainSkillGroup = s => (s || "").replace(/^.*\((.+)\)$/, "$1").replace(/ Range$/, "");
// What Compare can group species by. `of` gives the value(s) a species has.
const DEX_FACETS = {
  region:     { label: "Region",     of: s => [regionFor(s.pokedexNumber || 0)], order: REGIONS.map(r => r.name) },
  sleep:      { label: "Sleep type", of: s => [s.sleepType || "Unknown"], order: SLEEP_TYPES },
  type:       { label: "Type",       of: s => [s.type] },
  specialty:  { label: "Specialty",  of: s => [s.specialty], order: ["Berries", "Ingredients", "Skills", "All"] },
  skill:      { label: "Main Skill", of: s => [mainSkillGroup(s.mainSkill)] },
};

function dexValues(facet) {
  const all = [...new Set(Object.values(GAME.species).flatMap(facet.of))];
  const at = v => { const i = (facet.order || []).indexOf(v); return i < 0 ? 999 : i; };
  return all.sort((a, b) => at(a) - at(b) || a.localeCompare(b));
}

const COVER_GROUPS = [
  { state: "missing", title: "Nobody brings it" },
  { state: "weak",    title: "Could be better" },
  { state: "good",    title: "You're covered" },
];
const COVERED_FROM = 0.7; // of a really good one: under this there's still something worth doing about it
const coverState = r => !r.have.length ? "missing" : r.share < COVERED_FROM ? "weak" : "good";
let missingShown = "ingredients"; // kept while going to a Pokémon and back
const islandsOf = berry => Object.entries(GAME.islands).filter(([, i]) => !i.expert && i.berries.includes(berry)).map(([name]) => name);

function CoverRow({row, berries, copies, onOpen}) {
  const {name, have, raise, look} = row, state = coverState(row);
  const share = Math.min(100, Math.round(row.share * 100)), island = berries && islandsOf(name)[0];
  const evolves = raise && raise.into !== raise.pokemon.species;
  const level = window.Formulas.COVER_LEVEL;
  const step = raise && `raise ${raise.pokemon.name}${raise.pokemon.level < level ? ` to Lv. ${level}` : ""}${evolves ? `${raise.pokemon.level < level ? " as" : " into"} ${raise.into}` : ""}`;
  // One piece of advice. Having the best species already isn't enough by itself: theirs may not bring this, or bring little
  const mine = copies[look[0]] || 0;
  const advice = state === "good" ? `${have[0].pokemon.name} has it covered` : raise ? `R${step.slice(1)}`
    : mine ? `Look for another ${look[0]}: ${mine > 1 ? `your ${mine} bring` : "yours brings"} too little${berries ? "" : ` ${name}`}` : `Look for ${look[0]}`;
  return (
    <li>
      <details className="card cover">
        <summary>
          <span className="bubble" style={{width:48,height:48}}>{berries ? <BerryIcon name={name} size={32}/> : <IngredientIcon name={name} size={32}/>}</span>
          <span style={{flex:1,minWidth:0}}>
            <span className="cover-name"><b>{name}{berries && " Berry"}</b>{state !== "missing" && <span data-state={state}>{share}%</span>}</span>
            <span style={{display:"block",fontSize:14,lineHeight:1.35,color:"var(--text-secondary)",overflowWrap:"anywhere"}}>{advice}</span>
            <span className="cover-bar" role="img" aria-label={`${share}% of a really good one`}><span data-state={state} style={{width:`${share}%`}}/></span>
          </span>
          <Icon name="caret-down" size={14} style={{color:"var(--text-secondary)"}}/>
        </summary>
        <div className="cover-more">
          {island && <p className="hint" style={{fontSize:14}}>A favorite on {island}</p>}
          {have.length > 0 && <h3>Who brings the most today</h3>}
          {have.slice(0, 3).map(h => (
            <button key={h.pokemon.id} className="home-row" onClick={()=>onOpen(h.pokemon.id)}>
              <PokemonSprite species={h.pokemon.species} size={36} isShiny={h.pokemon.isShiny}/>
              <span style={{flex:1,minWidth:0,overflowWrap:"anywhere"}}><NameLv p={h.pokemon}/></span>
              <span style={{color:"var(--text-secondary)"}}>{Math.round(h.share * 100)}%</span><Icon name="caret-right" size={14}/>
            </button>
          ))}
          {raise && <h3>{state === "good" ? "Even better" : "Worth raising"}</h3>}
          {raise && (
            <button className="home-row" onClick={()=>onOpen(raise.pokemon.id)}>
              <PokemonSprite species={raise.pokemon.species} size={36} isShiny={raise.pokemon.isShiny}/>
              <span style={{flex:1,minWidth:0,overflowWrap:"anywhere"}}><NameLv p={raise.pokemon}/>
                {evolves && <span style={{display:"block",fontSize:13,fontWeight:500,color:"var(--text-secondary)"}}>Evolved into {raise.into}</span>}</span>
              <span style={{color:"var(--gain)"}}>{Math.round(raise.share * 100)}%</span><Icon name="caret-right" size={14}/>
            </button>
          )}
          <h3>Best species for it</h3>
          <ul className="cover-look">
            {look.map(sp => (
              <li key={sp}><PokemonSprite species={sp} size={44}/><span>{sp}</span>
                <span className="hint">{copies[sp] ? `You have ${copies[sp]}` : "Not in your Box"}</span></li>
            ))}
          </ul>
        </div>
      </details>
    </li>
  );
}

function MissingView({roster, onBack, onGoAdd, onOpen}) {
  const [kind, setKind] = useState(missingShown);
  const choose = k => { missingShown = k; setKind(k); };
  const rows = React.useMemo(() => window.Formulas.coverage(roster, kind), [roster, kind]);
  const copies = React.useMemo(() => roster.reduce((m, p) => { m[p.species] = (m[p.species] || 0) + 1; return m; }, {}), [roster]);
  if (roster.length === 0) return (
    <div className="narrow">
      <PageHead art={VIEWS.MISSING} title="Missing" onBack={onBack}/>
      <Empty title="Nothing to check yet" action="Add Pokémon" onAction={onGoAdd}>Add the Pokémon you have in the game, then see here which ingredients and berries you still need someone for.</Empty>
    </div>
  );
  return (
    <div className="narrow seeds-page">
      <PageHead art={VIEWS.MISSING} title="Missing" onBack={onBack}>Who to raise or look for next</PageHead>
      <div className="chips fit seg" role="group" aria-label="Show">
        {[["ingredients", "Ingredients"], ["berries", "Berries"]].map(([k, label]) => <button key={k} className="chip" aria-pressed={kind === k} onClick={()=>choose(k)}>{label}</button>)}
      </div>
      <p className="hint" style={{margin:"0 2px 14px",fontSize:14}}>The % compares your best one today with a really good one: the best species for it at Lv. {window.Formulas.COVER_LEVEL}, with a Nature and Sub Skill that help.</p>
      {COVER_GROUPS.map(g => ({...g, list: rows.filter(r => coverState(r) === g.state)})).filter(g => g.list.length).map(g => (
        <section key={g.state}>
          <h2 className="bar">{g.title} ({g.list.length})</h2>
          <ul className="cover-list">
            {g.list.map(r => <CoverRow key={kind + r.name} row={r} berries={kind === "berries"} copies={copies} onOpen={onOpen}/>)}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ── Team Builder ──────────────────────────────────────────────────────────────
const DISH_TYPE_TO_KEY = { "Curries & Stews": "curry", "Salads": "salad", "Desserts & Drinks": "dessert" };


// Berries are PokeAPI's Dream World item art ("<name>-berry", all 18 checked), the closest to the game's.
// If it can't load (offline before it was ever seen), our own drawing (dishart.js) stands in.
const berryUrl = name => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/dream-world/${name.toLowerCase()}-berry.png`;
function BerryIcon({name, size}) {
  const s = size || 20, [broken, setBroken] = useState(false);
  if (!name) return <Icon name="cherries" size={s} style={{color:"var(--text-muted)"}}/>;
  if (broken) return <Drawing svg={window.DishArt.berry(name)} size={s}/>;
  return <img src={berryUrl(name)} alt="" width={s} height={s} loading="lazy" decoding="async" onError={()=>setBroken(true)}
    style={{width:s,height:s,objectFit:"contain",flexShrink:0,verticalAlign:"middle"}}/>;
}

// Sprite-based picker for Expert Mode's 3 favorite-berry fields - a native <select> can't
// show berry art, and users know berries by look more than by name.
// The berries open under the row of fields, as wide as it is.
function BerryPicker({label, value, onChange, disabledNames, open, setOpen}) {
  return (
    <React.Fragment>
    <div className="field">
      <div style={{fontSize:14,fontWeight:700,color:"var(--text-secondary)",marginBottom:5}}>{label}</div>
      <button type="button" aria-label={`${label}: ${value || "choose"}`} aria-expanded={open} onClick={()=>setOpen(!open)}
        style={{width:"100%",minHeight:46,display:"flex",alignItems:"center",gap:8,padding:"9px 12px",cursor:"pointer",
          background:"var(--surface)",border:`1px solid ${open?"var(--accent)":"var(--border)"}`,
          borderRadius:"var(--radius-control)"}}>
        <BerryIcon name={value} size={20}/>
        <span style={{fontSize:14,color:value?"var(--text-primary)":"var(--text-muted)"}}>{value || "Choose"}</span>
        <Icon name={open?"caret-up":"caret-down"} size={14} style={{marginLeft:"auto",color:"var(--accent-strong)"}}/>
      </button>
    </div>
      {open && (
        <div className="berry-list" role="group" aria-label={label}>
          {GAME.berries.map(b => {
            const disabled = disabledNames.includes(b.name) && b.name !== value;
            const selected = value === b.name;
            return (
              <button type="button" key={b.name} disabled={disabled} aria-pressed={selected} onClick={()=>{ onChange(b.name); setOpen(false); }}
                style={{minWidth:0,display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"7px 4px",
                  borderRadius:8,cursor:disabled?"not-allowed":"pointer",opacity:disabled?0.3:1,
                  background:selected?"var(--accent-soft)":"transparent",
                  border:`1px solid ${selected?"var(--accent)":"transparent"}`}}>
                <BerryIcon name={b.name} size={28}/>
                <span style={{fontSize:13,color:"var(--text-secondary)"}}>{b.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </React.Fragment>
  );
}

// Our own drawings, from dishart.js
const Drawing = ({svg, size}) => <span aria-hidden="true" style={{display:"inline-block",width:size,height:size,flexShrink:0,verticalAlign:"middle",lineHeight:0}} dangerouslySetInnerHTML={{__html: svg}}/>;
const IngredientIcon = ({name, size = 20}) => <Drawing svg={window.DishArt.ingredient(name)} size={size}/>;
// An island's scene. Decorative wherever its name is beside it; `named` when it stands for the name
const IslandPicture = ({name, size = 40, named}) => <span className="island-pic" {...(named ? {role: "img", "aria-label": name, title: name} : {"aria-hidden": true})} style={{width:size,height:size,borderRadius:Math.round(size * .28)}} dangerouslySetInnerHTML={{__html: window.DishArt.island(name)}}/>;
// What a specialty looks like everywhere: its color and its drawing
const SPECIALTY_ICON = {Berries: "cherries", Ingredients: "carrot", Skills: "lightning", All: "star"};
const SpecialtyDot = ({specialty, size = 20}) => <span className="type-dot" aria-hidden="true" style={{width:size,height:size,color:"var(--surface)",background:SPECIALTY_COLOR[specialty]}}><Icon name={SPECIALTY_ICON[specialty]} size={Math.round(size * .65)}/></span>;
// The game's own picture of a dish (window.DishArt.pictureUrl). If it can't load, our drawing stands in.
// crossOrigin lets the service worker keep it for when there's no internet.
function DishPicture({name, size}) {
  const [broken, setBroken] = useState(""), recipe = GAME.recipes.find(r => r.name === name);
  if (!recipe) return null;
  if (broken === name) return <Drawing svg={window.DishArt.dish(recipe)} size={size}/>;
  return <img key={name} src={window.DishArt.pictureUrl(name)} alt="" width={size} height={size} crossOrigin="anonymous" loading="lazy" decoding="async" onError={()=>setBroken(name)}
    style={{width:size,height:size,objectFit:"contain",flexShrink:0,verticalAlign:"middle"}}/>;
}

// ── Dream Team ───────────────────────────────────────────────────────────────
// This week's plan. The search runs in a worker (dreamteam-worker.js); this only collects
// the week's settings, which are remembered, and shows the answer.
const WEEK_KEY = "pks_week_v1";
const EMPTY_WEEK = { island: "", berries: ["", "", ""], meal: "", bonus: "", pot: 69, dish: "", kept: {}, excluded: [], campUntil: 0, goal: "strength", recipeLevel: "", recipeLevels: {}, areaBonus: {}, have: {}, keep: [], mine: [] }; // mine: ids of the team they're using, which stays from week to week; kept: {dish: ids they chose for it}; campUntil: when the Good Camp Ticket ends; goal: the part of Dream Team they look at, "strength", "dish" or "mine"; recipeLevel: their usual one, recipeLevels: {dish: its own}; have: {shards, candy: {first of the line: how many}}; keep: ids never to let go; estimates: {day: {island, strength, bonus}}, what the strongest team was expected to add that day, before the bonus
const dishTypeOf = meal => Object.keys(DISH_TYPE_TO_KEY).find(k => DISH_TYPE_TO_KEY[k] === meal) || "";
// The team they kept for strength was for that week: another island, dish type or berries starts over
const withPatch = (week, patch) => ({...week, ...patch,
  ...(["island", "meal", "berries"].some(k => k in patch && String(patch[k]) !== String(week[k])) ? {kept: {...week.kept, "": []}} : {})});
const islandPatch = island => ({island, berries: firstBerries(island), bonus: ""});
// What choosing the Board's island and dish changes in the week
const groupPatch = ({island, dishType}) => ({...(island ? islandPatch(island) : {}), ...(dishType ? {meal: DISH_TYPE_TO_KEY[dishType], dish: ""} : {})});
const EXPERT_BONUSES = { ingredient: "Ingredients", berry: "Berries", skill: "Skills" };
const isSunday = () => new Date().getDay() === 0;
const shortNumber = n => Math.round(n).toLocaleString();

// Until v45 the Pokémon kept were one list for every dish; they belong to the dish being looked at
function openWeek() {
  const {locked, ...saved} = store.json(WEEK_KEY) || {};
  // v103 to v111 called some candies by the baby or the regional form: Pichu's are Pikachu Candies
  if (saved.have?.candy) saved.have = {...saved.have, candy: Object.entries(saved.have.candy).reduce((all, [k, n]) => { const name = window.Formulas.candyOf(k); return {...all, [name]: name === k ? n : all[name] ?? n}; }, {})};
  // Before there was a ticket switch, people typed the pot with the ticket already in it
  const typedTicket = saved.campUntil === undefined && withoutTicket(saved.pot);
  return {...EMPTY_WEEK, ...(locked?.length && saved.dish ? {kept: {[saved.dish]: locked}} : {}), ...saved, ...(typedTicket ? {pot: typedTicket, campUntil: nextMonday()} : {})};
}

// ── Good Camp Ticket ─────────────────────────────────────────────────────────
// Lasts 7 days, so it turns itself off. What it does to a team is in dreamteam.js (CAMP).
const CAMP_LENGTH = 7 * 24 * 3600 * 1000, BIGGEST_POT = 87;
// For a ticket already in use, whose first day we don't know: the end of the game's week
const nextMonday = () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return d.setHours(4, 0, 0, 0); };
const campOn = week => week?.campUntil > Date.now();
const campEnd = week => new Date(week.campUntil).toLocaleDateString("en-US", {weekday: "long", month: "short", day: "numeric"});
// A pot too big for the game has the ticket in it: 122 is 81 with it. 0 if that doesn't explain it.
const withoutTicket = pot => pot > BIGGEST_POT && Math.round(pot / 1.5) <= BIGGEST_POT ? Math.round(pot / 1.5) : 0;
const potToday = (week, sunday) => window.DreamTeam.potRoom({pot: week.pot, sunday, camp: campOn(week)});

function CampSwitch({week, onChange}) {
  const on = campOn(week);
  return (
    <button className="camp" role="switch" aria-checked={on} onClick={()=>onChange({campUntil: on ? 0 : Date.now() + CAMP_LENGTH})}>
      <Icon name="ticket" size={26}/>
      <span style={{flex:1,minWidth:0}}>
        <b>Good Camp Ticket</b>
        <small>{on ? `Counted until ${campEnd(week)}. Bigger pot, faster helpers, and they carry more.` : "Using one this week? Turn it on."}</small>
      </span>
      <span className="knob" aria-hidden="true"/>
    </button>
  );
}

// Stops a search nobody waits for anymore. One stopped while its file is still loading says it failed, which isn't an answer.
function stopWorker(worker) { if (worker) { worker.onerror = worker.onmessage = null; worker.terminate(); } }
function useDreamTeam(roster, week, ready) {
  const [answer, setAnswer] = useState({});
  const worker = useRef(null);
  const request = useRef(0);
  useEffect(() => () => stopWorker(worker.current), []);
  useEffect(() => {
    if (!ready) { request.current++; setAnswer({}); return; }
    const id = ++request.current;
    setAnswer(a => ({...a, busy: true, error: false}));
    const timer = setTimeout(() => {
      if (!worker.current) {
        worker.current = new Worker("./dreamteam-worker.js");
        worker.current.postMessage({game: GAME});
      }
      worker.current.onmessage = ({data}) => { if (data.id === request.current) setAnswer(data.error ? {error: true} : {plan: data.plan, more: data.partial}); };
      worker.current.onerror = () => { worker.current = null; setAnswer({error: true}); };
      worker.current.postMessage({id, roster, week});
    }, 200);
    return () => clearTimeout(timer);
  }, [roster, week, ready]);
  return answer;
}

// The team they chose themselves (DreamTeam.check), worked out off the page: {ids, team, adds, seats, steps}, null until it's known,
// or false when it can't be. While a new one is worked out it gives the one before, with busy
function useTeamCheck(roster, question, ids, ready) {
  const ask = ready && question.goal ? JSON.stringify(ids) : "", [answer, setAnswer] = useState(null);
  const mine = answer && answer.ask === ask && answer.roster === roster && answer.question === question;
  useEffect(() => {
    if (!ask) return;
    let worker;
    const timer = setTimeout(() => {
      const say = found => setAnswer({ask, roster, question, found});
      worker = new Worker("./dreamteam-worker.js");
      worker.onmessage = ({data}) => { worker.terminate(); say(data.error ? false : data.found); };
      worker.onerror = () => say(false);
      worker.postMessage({game: GAME});
      worker.postMessage({check: ids, roster, week: question});
    }, 100);
    return () => { clearTimeout(timer); stopWorker(worker); };
  }, [ask, roster, question]);
  return {found: !ask ? null : answer && answer.found, busy: !!ask && !mine};
}

// Who to raise for this week's strongest team (DreamTeam.raises), worked out off the page and kept on this device
// until the Box or the week changes. Returns {total, steps}, null until it's known, or false when there's no answer to give.
// boost: a Candy Boost to spend them in (boostPlan).
const RAISE_KEY = "pks_raise_v1", RAISES_KEPT = 4;
const keptRaises = () => { const list = store.json(RAISE_KEY); return Array.isArray(list) ? list : []; };
function useRaises(roster, week, wait, boost) {
  const island = GAME.islands[week.island], berries = (week.berries || []).filter(Boolean);
  const ready = roster.length >= 5 && !!island && !!week.meal && week.pot > 0 && (!(island.expert || island.weeklyBerries) || berries.length === 3);
  const event = window.SleepEvents.joinBonus(weekEvents(week.island).here.filter(e => !eventOff(week, e.id)));
  const ask = JSON.stringify({island: week.island, meal: week.meal, berries: week.berries, bonus: week.bonus, pot: week.pot, excluded: week.excluded,
    recipeLevel: week.recipeLevel, recipeLevels: week.recipeLevels, camp: campOn(week), event, boost, parts: true}); // parts: since v120 the answer says what the strength is made of
  const key = React.useMemo(() => ready ? window.Sync.hash(ask + GAME.meta.updated + JSON.stringify(roster)) : "", [ask, roster, ready]);
  const [answer, setAnswer] = useState(null);
  const kept = React.useMemo(() => keptRaises().find(a => a.key === key), [key]);
  const now = answer && answer.key === key ? answer : kept;
  const mine = !!now, known = mine && !now.partial;
  useEffect(() => {
    if (!key || wait || known) return;
    let worker;
    const timer = setTimeout(() => {
      worker = new Worker("./dreamteam-worker.js");
      worker.onmessage = ({data}) => {
        const next = {key, partial: data.partial, ...(data.error ? {error: true} : data.found)};
        if (!data.partial) { worker.terminate(); if (!data.error) store.set(RAISE_KEY, JSON.stringify([next, ...keptRaises().filter(a => a.key !== key)].slice(0, RAISES_KEPT))); }
        setAnswer(next);
      };
      worker.onerror = () => setAnswer({key, error: true});
      worker.postMessage({game: GAME});
      worker.postMessage({raise: true, roster, week: JSON.parse(ask)});
    }, 400);
    return () => { clearTimeout(timer); stopWorker(worker); };
  }, [key, wait, known]);
  useEffect(() => { // for the week's photo
    if (known && now.team) window.dispatchEvent(new CustomEvent("pks-team-found", {detail: {island: week.island, meal: week.meal, total: now.total, berries: now.berries, skills: now.skills, event: now.event, team: now.team}}));
  }, [known, key]);
  return !ready || mine && now.error ? false : now || null;
}
// The plan for every island (DreamTeam.islandPlan), kept on this device until the Box, the pot or the recipe levels change.
// {islands, of, builds, partial}, null until something is known, or false when it can't be worked out.
const PLAN_KEY = "pks_plan_v1";
function useIslandPlan(roster, wait) { // wait: only what is already known
  const week = openWeek(), ready = roster.length >= 5;
  const ask = JSON.stringify({pot: week.pot, recipeLevel: week.recipeLevel, recipeLevels: week.recipeLevels});
  const key = React.useMemo(() => ready ? window.Sync.hash(ask + GAME.meta.updated + JSON.stringify(roster)) : "", [ask, roster, ready]);
  const [answer, setAnswer] = useState(() => store.json(PLAN_KEY));
  const now = answer && answer.key === key ? answer : null, known = !!now && !now.partial;
  useEffect(() => {
    if (!key || wait || known) return;
    const worker = new Worker("./dreamteam-worker.js");
    worker.onmessage = ({data}) => {
      const next = {key, partial: data.partial, ...(data.error ? {error: true} : data.found)};
      if (!data.partial) { worker.terminate(); if (!data.error) store.set(PLAN_KEY, JSON.stringify(next)); }
      setAnswer(next);
    };
    worker.onerror = () => setAnswer({key, error: true});
    worker.postMessage({game: GAME});
    worker.postMessage({islandPlan: true, roster, week: JSON.parse(ask)});
    return () => stopWorker(worker);
  }, [key, wait, known]);
  return !ready || now?.error ? false : now;
}
// Who to send to Nap Island (DreamTeam.napPicks), kept on this device until the Box, the pot or the recipe levels change.
// [{id, uses, goals}] for Formulas.napOrder, null until it's known, or false when it can't be worked out.
const NAP_KEY = "pks_nap_v1";
function useNapPicks(roster, wait) {
  const week = openWeek(), ready = roster.length >= 5;
  const ask = JSON.stringify({pot: week.pot, recipeLevel: week.recipeLevel, recipeLevels: week.recipeLevels});
  const key = React.useMemo(() => ready ? window.Sync.hash(ask + GAME.meta.updated + JSON.stringify(roster)) : "", [ask, roster, ready]);
  const [answer, setAnswer] = useState(() => store.json(NAP_KEY));
  const now = answer && answer.key === key ? answer : null, known = !!now;
  useEffect(() => {
    if (!key || wait || known) return;
    let worker;
    const timer = setTimeout(() => {
      worker = new Worker("./dreamteam-worker.js");
      worker.onmessage = ({data}) => {
        worker.terminate();
        const next = {key, ...(data.error ? {error: true} : data.found)};
        if (!data.error) store.set(NAP_KEY, JSON.stringify(next));
        setAnswer(next);
      };
      worker.onerror = () => setAnswer({key, error: true});
      worker.postMessage({game: GAME});
      worker.postMessage({napPicks: true, roster, week: JSON.parse(ask)});
    }, 400);
    return () => { clearTimeout(timer); stopWorker(worker); };
  }, [key, wait, known]);
  return !ready || now?.error ? false : now && now.picks;
}
// Who is on this week's team: the strongest one (useRaises), those they chose to keep on it, and the team they're using
const thisWeeksTeam = (week, raises) => new Set([...(raises && raises.team || []), ...((week.kept || {})[""] || []), ...(week.mine || [])]);
// ── Keep it? ─────────────────────────────────────────────────────────────────
// What each new Pokémon would bring to their teams (DreamTeam.newcomers), off the page: {id: {now, later}}, null until it's
// known, or false if it can't be. list: the new ones, not in the Box yet.
const MANY_NEW = 30; // more at once is someone filling in their Box, not deciding who to keep
function useNewcomers(roster, list) {
  const ready = list.length > 0 && list.length <= MANY_NEW && roster.length >= 5, week = openWeek();
  const ask = ready ? JSON.stringify({list, week: {pot: week.pot, recipeLevel: week.recipeLevel, recipeLevels: week.recipeLevels}}) : "";
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    if (!ask) return;
    let worker;
    const timer = setTimeout(() => {
      const {list, week} = JSON.parse(ask);
      worker = new Worker("./dreamteam-worker.js");
      worker.onmessage = ({data}) => { worker.terminate(); setAnswer({ask, roster, found: data.error ? false : data.found}); };
      worker.onerror = () => setAnswer({ask, roster, found: false});
      worker.postMessage({game: GAME});
      worker.postMessage({newcomers: list, roster, week});
    }, 500);
    return () => { clearTimeout(timer); stopWorker(worker); };
  }, [ask, roster]);
  return !ready ? false : answer && answer.ask === ask && answer.roster === roster ? answer.found : null;
}
// The answer for one of them. teams: what it'd bring (useNewcomers), null while that's being worked out
function KeepIt({pokemon: p, roster, teams}) {
  const F = window.Formulas, text = JSON.stringify(p);
  const r = React.useMemo(() => F.newcomer(roster, p), [roster, text]);
  const special = p.isShiny ? "It's shiny." : F.LEGENDARY.has(p.species) ? "It's a legendary." : isEventForm(p.species) ? "It's an event Pokémon." : "";
  const adds = t => `${Math.max(1, Math.round(t.share * 100))}% to your best team on ${t.island}`, later = teams?.later;
  const grown = `of the ${r.of} you'd have in its line`;
  const full = p.ingredients?.[30] && p.ingredients?.[60];
  const [answer, why] = teams?.now ? ["Keep it", `As it is, it adds ${adds(teams.now)}.`]
    : later ? ["Keep it", `${later.into !== p.species ? `As ${later.into}` : "Raised"} at Lv. ${Math.max(F.COVER_LEVEL, p.level)}, it would add ${adds(later)}.`]
    : special ? ["Keep it", special]
    : teams === null ? ["Keep it?", "Checking your teams…"]
    : r.better ? ["You can let it go", `Your ${r.better.better.name} (Lv. ${r.better.better.level}) does the same job better${r.better.more >= 0.005 ? `, with ${Math.round(r.better.more * 100)}% more Power at Lv. ${F.COVER_LEVEL}` : ""}.`]
    : r.of === 1 ? ["Keep it", "It's the first of its line in your Box."]
    : r.place === 1 ? ["Keep it", `It would be the strongest ${grown} at Lv. ${F.COVER_LEVEL}.`]
    : ["Up to you", `It would be number ${r.place} ${grown} at Lv. ${F.COVER_LEVEL}, and it wouldn't join your best teams.`];
  return (
    <div className="keep-it" role="status" data-answer={answer === "Keep it" ? "keep" : answer === "You can let it go" ? "go" : undefined}>
      <Icon name={answer === "Keep it" ? "check-circle" : answer === "You can let it go" ? "hand-waving" : "scales"} size={22}/>
      <div style={{minWidth:0}}>
        <b>{answer}</b>
        <p>{why}</p>
        {r.instead.length > 0 && <p>It's better than your {r.instead.slice(0, 2).map(x => `${x.name} (Lv. ${x.level})`).join(" and ")}{r.instead.length > 2 ? ` and ${r.instead.length - 2} more` : ""}, so you could let {r.instead.length > 1 ? "those" : "that one"} go.</p>}
        {!full && !special && teams !== null && <p className="hint">Its ingredients are missing, so this can change.</p>}
      </div>
    </div>
  );
}
// A Candy Boost to plan with: the event's own if there is one of that kind, or else what the game usually gives, for a week
const BOOST_NAMES = {mini: "Mini Candy Boost", full: "Candy Boost"};
function boostPlan(kind, today = window.SleepEvents.gameDay()) {
  if (!kind) return undefined;
  const E = window.SleepEvents, now = E.candyBoost(today), {exp, shards, perDay, days} = now && now.kind === kind ? now : {...E.BOOSTS[kind], days: 7};
  return {exp, shards, perDay, days};
}
// "860 candies to Lv. 60", "Main Skill Seed: level 3 to 4"
const stepTitle = s => s.kind === "candy" ? `${shortNumber(s.candy)} candies to Lv.\u00a0${s.to}${s.days ? ` · ${s.days} ${s.days > 1 ? "days" : "day"}` : ""}` : s.kind === "main" ? `${SEED_ITEMS.main.label}: level ${s.from} to ${s.to}` : SEED_ITEMS[s.kind].label;
const stepGain = (s, by) => `+${roughly(s.gain * by)} strength a day`; // by: their area bonus (withArea)
const stepIslands = s => !s.of ? "" : s.also ? ` · on ${s.also} more ${s.also > 1 ? "islands" : "island"} too` : " · only on this island";
// One Pokémon and what to do with it. gain: what that brings, in bold; more: the small print
// One Pokémon worth raising: what it takes and what it gives; the rest opens with a tap
function RaiseRow({step, pokemon: p, gain, more, onOpen, onDone, children}) {
  const seed = step.kind !== "candy" && window.Formulas.seedable(p, step.kind);
  const dones = step.kind === "candy" ? [["I did it", {level: step.to}, `is Lv. ${step.to} now`, step]]
    : !seed ? [] : step.kind === "main" ? [["I did it", seed.changes[0], `has its Main Skill at level ${step.to}`]]
    : step.kind === "mint" ? [["I did it", seed.changes[0], "has no Nature effects now"]]
    : seed.changes.map((c, i) => [seed.changes.length > 1 ? `I got ${seed.what.subs[i].to}` : "I did it", c, `has ${seed.what.subs[i].to}`]);
  return (
    <li className="raise">
      <details>
        <summary>
          <PokemonSprite species={p.species} size={46} isShiny={p.isShiny}/>
          <span style={{flex:1,minWidth:0}}>
            <b style={{fontSize:16,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={p}/></b>
            <span>{stepTitle(step)}</span>
            <span style={{fontWeight:800,color:"var(--gain)"}}>{gain}</span>
          </span>
          <Icon name="caret-down" size={14}/>
        </summary>
        <div className="raise-more">
          {step.plain && <p>{shortNumber(step.shards)} Dream Shards. Without the boost, {shortNumber(step.plain.candy)} candies and {shortNumber(step.plain.shards)} Dream Shards.</p>}
          {more.filter(Boolean).map(t => <p key={t}>{t}</p>)}
          <div style={{display:"flex",flexWrap:"wrap",gap:"0 8px"}}>
            {dones.map(([label, change, words, price]) => <button key={label} className={dones.length > 1 ? "btn quiet" : "btn"} onClick={()=>onDone(p, change, words, price)}>{label}</button>)}
            <button className="btn quiet" onClick={()=>onOpen(p.id)}>See {p.name}</button>
          </div>
        </div>
      </details>
      {children}
    </li>
  );
}
const RAISE_PAGE = 10;
let raiseLook = NO_LOOK, raiseBoost = null, raisePay = false; // kept while going to a Pokémon and back
const listStyle = {listStyle:"none",display:"grid",gridTemplateColumns:"minmax(0, 1fr)",gap:8};
// Who to raise with the candies and Dream Shards they say they have. rows: RaiseRow's props, the best first
function PayList({rows, have, onHave, boost, count, onMore}) {
  const F = window.Formulas, shards = have.shards, days = boost ? boost.perDay * boost.days : Infinity;
  const groups = {now: [], ask: [], later: []};
  for (const r of rows) {
    const s = r.step, line = F.candyOf(r.pokemon.species), candy = have.candy?.[line];
    const noShards = shards >= 0 && s.shards > shards, noCandy = candy >= 0 && s.candy > candy;
    const short = [noCandy && `${shortNumber(s.candy - candy)} candies`, noShards && `${shortNumber(s.shards - shards)} Dream Shards`].filter(Boolean).join(" and ");
    const reach = short && candy >= 0 && shards >= 0 ? F.levelWithin(r.pokemon, Math.min(candy, days), shards, boost) : 0;
    groups[short ? "later" : candy >= 0 && shards >= 0 ? "now" : "ask"].push({...r, line, candy, note: short && `Missing ${short}.${reach > r.pokemon.level ? ` You have enough for Lv. ${reach}.` : ""}`});
  }
  groups.later.sort((a, b) => (b.candy >= 0) - (a.candy >= 0)); // the ones they typed candies for go first
  const list = (key, title, text, all) => groups[key].length > 0 && (
    <section aria-label={title}>
      <h3 style={{fontSize:15,margin:"14px 2px 4px"}}>{title} ({groups[key].length})</h3>
      <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{text}</p>
      <ul className="raise-list" style={listStyle}>
        {groups[key].slice(0, all ? undefined : count).map(({line, candy, note, ...r}) => (
          <RaiseRow key={r.pokemon.id} {...r}>
            <div className="raise-pay">
              {note && <p>{note}</p>}
              <NumberRow id={"candy-" + r.pokemon.id} label={`Your ${line} candies`} value={candy} placeholder="?" onSave={n => { const {[line]: _, ...others} = have.candy || {}; onHave({...have, candy: n === undefined ? others : {...others, [line]: n}}); }}/>
            </div>
          </RaiseRow>
        ))}
      </ul>
      {!all && groups[key].length > count && <button className="btn quiet" style={{marginTop:10}} onClick={onMore}>Show more ({shortNumber(groups[key].length - count)} left)</button>}
    </section>
  );
  return (
    <React.Fragment>
      {!(shards >= 0) && <p className="hint" style={{fontSize:14,margin:"0 2px"}}>Type your Dream Shards above, then your candies below each Pokémon.</p>}
      {list("now", "You can do these now", "Each counts on its own: what you spend on one leaves less for the next. Tap I did it after raising one and your numbers go down by themselves.", true)}
      {list("ask", "Type your candies", "Everything else is enough. The best ones go first.")}
      {list("later", "Not yet", "You need more for the next step.")}
    </React.Fragment>
  );
}

function RaiseList({raises, by, byId, roster, excluded, island, onOpen, boostKind, onBoost, have, onHave, onDone}) {
  const [look, setLook] = useState(raiseLook), [count, setCount] = useState(RAISE_PAGE), [pay, setPay] = useState(raisePay);
  const change = patch => { raiseLook = {...look, ...patch}; setLook(raiseLook); setCount(RAISE_PAGE); };
  const looking = !!look.text.trim() || lookCount(look) > 0, fits = p => fitsLook(p, look);
  const boost = boostPlan(boostKind), name = BOOST_NAMES[boostKind], event = window.SleepEvents.candyBoost(window.SleepEvents.gameDay());
  const steps = raises ? raises.steps.filter(s => byId.has(s.id) && (!boost || s.kind === "candy") && fits(byId.get(s.id))) : [];
  // Everyone else, by how good they'd be: few change the strongest team, but others may be worth raising for later
  const order = React.useMemo(() => window.Formulas.raiseOrder(roster, boost), [roster, JSON.stringify(boost)]);
  const rest = raises ? order.filter(s => !excluded.includes(s.id) && !steps.some(x => x.id === s.id && x.kind === "candy") && fits(s.pokemon)) : [];
  const row = (s, best) => {
    const p = byId.get(s.id);
    return {step: s, pokemon: p, onOpen, onDone, ...(best ? {gain: <React.Fragment><Icon name="barbell" size={15} style={{verticalAlign:"-2px"}}/> {stepGain(s, by)} ({Math.round(s.gain / raises.total * 100)}%)</React.Fragment>,
      more: [s.kind === "candy" && unlockName(s.to) && `Unlocks its ${unlockName(s.to)}`, s.kind === "sub" && s.subs.map(x => `${x.from} becomes ${x.to.slice(-1)}`).join(" or "), s.joins && "Joins your team",
        s.of > 0 && (s.also ? `Helps on ${s.also} of ${s.of} other islands too` : "Only helps on this island")]}
      : {gain: `+${Math.max(1, Math.round(s.gain / s.before * 100))}% Power`, more: [`${shortNumber(s.at60)} Power at Lv. 60`, unlockName(s.to) && `Unlocks its ${unlockName(s.to)}`, mainSkillGroup(p.mainSkill)]})};
  };
  const when = name && (event && event.kind === boostKind ? event.on ? `${event.event.name} has it until ${dayLabel(event.event.end)}, 4 a.m.` : `It starts ${dayLabel(event.event.start)} with ${event.event.name}.` : "Planned for a week with it.");
  return (
    <section aria-label="Who to raise" style={{marginBottom:16}}>
      <h2 className="bar">Who to raise</h2>
      <div className="chips fit seg" role="group" aria-label="Candy Boost">
        {["", "mini", "full"].map(k => <button key={k} className="chip" aria-pressed={boostKind === k} onClick={()=>onBoost(k)}>{k === "mini" ? "Mini Boost" : k ? "Candy Boost" : "No boost"}</button>)}
      </div>
      <div className="chips fit seg" role="group" aria-label="Who to show">
        {[[false, "Everyone"], [true, "What I can pay"]].map(([v, label]) => <button key={label} className="chip" aria-pressed={pay === v} onClick={()=>{ raisePay = v; setPay(v); setCount(RAISE_PAGE); }}>{label}</button>)}
      </div>
      {pay && <div style={{marginBottom:10}}><NumberRow id="have-shards" label="Your Dream Shards" wide value={have.shards} placeholder="e.g. 250000" onSave={shards => onHave({...have, shards})}/></div>}
      <div style={{display:"flex",gap:8,marginBottom:10}}>
        <input type="search" value={look.text} onChange={e=>change({text: e.target.value})} aria-label="Search who to raise" placeholder="Name or species" style={{flex:1,minWidth:0}}/>
        <FilterButton look={look} pool={roster} onChange={change}/>
      </div>
      <QuickFilters look={look} shiny={roster.some(p => p.isShiny)} onChange={change}/>
      {boost && <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{`${name}: ${boost.exp === 2 ? "double" : `${boost.exp} times the`} EXP from candies for ${boost.shards} times the Dream Shards, up to ${boost.perDay} candies a day in all. ${when}`}</p>}
      {!raises ? <p role="status" className="hint" style={{textAlign:"center",fontSize:14}}>Looking for who to raise…</p>
        : looking && !steps.length ? <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{rest.length ? `None of them adds much to your strongest team on ${island}.` : "Nobody in your Box matches, or they can't go any higher."}</p>
        : pay ? null : boost ? <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{steps.length ? `Who to use it on for your strongest team on ${island}. The most for each Dream Shard goes first.` : `Nobody adds much to your strongest team on ${island} in that time.`}</p>
        : <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{steps.length ? `What one more step on each would add to your strongest team on ${island}. The most for each candy goes first.` : `No single step adds much to your strongest team on ${island} right now.`}</p>}
      {raises && raises.partial && <p role="status" className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>Still checking…</p>}
      {pay && raises ? <PayList rows={[...steps.filter(s => s.kind === "candy").map(s => row(s, true)), ...rest.map(s => row(s))]} have={have} onHave={onHave} boost={boost} count={count} onMore={()=>setCount(c => c + RAISE_PAGE)}/> : <React.Fragment>
      <ul className="raise-list" style={listStyle}>
        {steps.map(s => <RaiseRow key={s.kind + s.id} {...row(s, true)}/>)}
      </ul>
      {rest.length > 0 && (
        <React.Fragment>
          <h3 style={{fontSize:15,margin:"18px 2px 4px"}}>{looking ? "Others that match" : "More from your Box"}</h3>
          <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>They add little or nothing to this week's team. The strongest at Lv. 60 go first.</p>
          <ul className="raise-list" style={listStyle}>
            {rest.slice(0, count).map(s => <RaiseRow key={s.id} {...row(s)}/>)}
          </ul>
          {rest.length > count && <button className="btn quiet" style={{marginTop:10}} onClick={()=>setCount(c => c + RAISE_PAGE)}>Show more ({shortNumber(rest.length - count)} left)</button>}
        </React.Fragment>
      )}
      </React.Fragment>}
      {steps.length + rest.length > 0 && <p className="hint" style={{fontSize:13,margin:"8px 2px 0"}}>An estimate. Evolving isn't counted here (see Island plan), and candies, seeds and mints can't be taken back.</p>}
    </section>
  );
}

// This game week's events with a bonus, and which of them count on this island
const weekEvents = island => {
  const E = window.SleepEvents, all = E.weekEvents(E.gameDay());
  return {here: all.filter(e => E.counts(e, island)), away: all.filter(e => !E.counts(e, island))};
};
const eventOff = (week, id) => (week.skipEvents || []).includes(id) || week.skipEvent === id; // skipEvent: until v91, only one
const eventFavorites = island => weekEvents(island).here.filter(e => e.bonus.favorite);

// Where Snorlax's favorites change every week, an event's berry is always one of them. Where it goes
// doesn't matter except in Expert Mode, whose main favorite only they can tell.
const firstBerries = name => {
  const berry = GAME.islands[name]?.weeklyBerries && eventFavorites(name)[0]?.bonus.favorite;
  return [berry || "", "", ""];
};

// A whole number they type, saved when they leave the box: onSave gets it, or undefined when they empty it
function NumberRow({id, label, value, onSave, wide, ...rest}) {
  const [text, setText] = useState(null);
  const save = () => {
    if (text === null) return;
    const n = parseInt(text, 10);
    setText(null);
    if ((n >= 0 ? n : undefined) !== value) onSave(n >= 0 ? n : undefined);
  };
  return (
    <div style={{display:"flex",alignItems:"center",gap:10,marginTop:4}}>
      <label htmlFor={id} style={{flex:1,minWidth:0,fontSize:14}}>{label}</label>
      <input id={id} inputMode="numeric" value={text ?? (value >= 0 ? shortNumber(value) : "")} style={{width:wide ? 130 : 84}} {...rest}
        onFocus={e=>{ const box = e.target; setText(value >= 0 ? String(value) : ""); setTimeout(() => box.select()); }} onChange={e=>setText(e.target.value.replace(/\D/g, "").slice(0, 9))} onBlur={save} onKeyDown={e=>{ if (e.key === "Enter") e.target.blur(); }}/>
    </div>
  );
}
// A recipe's level, saved when they leave the box: each change looks for the teams again
function LevelInput({value, onSave, ...rest}) {
  const [text, setText] = useState(String(value || ""));
  useEffect(() => setText(String(value || "")), [value]);
  const most = window.DreamTeam.RECIPE_LEVELS.length;
  const save = () => {
    const n = Math.round(+text), next = text.trim() && n > 0 ? Math.min(most, n) : "";
    setText(String(next));
    if (next !== (value || "")) onSave(next);
  };
  return <input type="number" inputMode="numeric" min="1" max={most} value={text} onChange={e=>setText(e.target.value)} onBlur={save}
    onKeyDown={e=>{ if (e.key === "Enter") e.target.blur(); }} {...rest}/>;
}

function WeekForm({week, onChange}) {
  const [berryOpen, setBerryOpen] = useState(null);
  const island = GAME.islands[week.island];
  const pickBerries = island && (island.expert || island.weeklyBerries);
  const setBerry = (i, v) => onChange({berries: week.berries.map((b, j) => j === i ? v : b)});
  const labels = island?.expert ? ["Main favorite", "Favorite 2", "Favorite 3"] : ["Favorite 1", "Favorite 2", "Favorite 3"];
  return (
    <div className="week-form">
      <div role="group" aria-label="What Snorlax wants">
      <div className="field">
        <label htmlFor="dt-island">Island</label>
        <select id="dt-island" value={week.island} onChange={e=>onChange(islandPatch(e.target.value))}>
          <option value="">Choose this week's island</option>
          {Object.keys(GAME.islands).map(i => <option key={i} value={i}>{i}</option>)}
        </select>
      </div>
      {pickBerries && (
        <div className="berry-fields">
          {labels.map((l, i) => <BerryPicker key={l} label={l + " berry"} open={berryOpen === i} setOpen={on=>setBerryOpen(on ? i : null)} value={week.berries[i]} onChange={v=>setBerry(i, v)} disabledNames={[...week.berries.filter((_, j) => j !== i), ...(i === 0 && island.mainBerries ? GAME.berries.map(b => b.name).filter(n => !island.mainBerries.includes(n)) : [])]}/>)}
        </div>
      )}
      {pickBerries && eventFavorites(week.island).filter(e => !week.berries.includes(e.bonus.favorite)).map(e => (
        <div key={e.id} role="status" className="hint" style={{fontSize:14,margin:"-4px 0 12px"}}><b>{e.bonus.favorite}</b> is one of Snorlax's favorites during {e.name}.</div>
      ))}
      {island?.expert && (
        <div className="field">
          <label>This week's bonus</label>
          <div className="chips seg" role="group" aria-label="This week's bonus" style={{marginBottom:0}}>
            {Object.entries(EXPERT_BONUSES).map(([key, label]) => (
              <button key={key} className="chip" aria-pressed={week.bonus===key} onClick={()=>onChange({bonus: week.bonus === key ? "" : key})}>{label}</button>
            ))}
          </div>
          <div className="hint" style={{fontSize:14,marginTop:5}}>Expert Mode's bonus for Pokémon with a favorite berry.</div>
        </div>
      )}
      <div className="field">
        <label id="dt-meal">What Snorlax wants to eat</label>
        <div className="chips seg" role="group" aria-labelledby="dt-meal" style={{marginBottom:0}}>
          {Object.entries(DISH_TYPE_TO_KEY).map(([label, key]) => (
            <button key={key} className="chip" aria-pressed={week.meal===key} onClick={()=>onChange({meal: key, dish: ""})}>{label}</button>
          ))}
        </div>
      </div>
      </div>
      <div role="group" aria-label="Your kitchen">
      <h3>Your kitchen</h3>
      <div className="field">
        <label htmlFor="dt-pot">Pot size</label>
        <input id="dt-pot" type="number" inputMode="numeric" min="1" max="200" value={week.pot} onChange={e=>onChange({pot: e.target.value === "" ? "" : Math.max(0, Math.min(200, +e.target.value))})}/>
        <div className="hint" style={{fontSize:14,marginTop:5}}>Your pot on a normal day, without a camp ticket. Sunday's double pot is counted for you.</div>
        {week.pot > BIGGEST_POT && (
          <div role="status" style={{marginTop:8,padding:"10px 12px",borderRadius:"var(--radius-control)",background:"var(--warn-bg)",border:"1px solid var(--warn)",color:"var(--warn)",fontSize:14}}>
            The game's biggest pot is {BIGGEST_POT}.{withoutTicket(week.pot) > 0 && <React.Fragment> {week.pot} looks like a pot of {withoutTicket(week.pot)} with a Good Camp Ticket.
              <button className="btn quiet" onClick={()=>onChange({pot: withoutTicket(week.pot), campUntil: campOn(week) ? week.campUntil : Date.now() + CAMP_LENGTH})} style={{display:"flex",marginTop:8,minHeight:44,fontSize:14}}>Yes, use {withoutTicket(week.pot)} and the ticket</button></React.Fragment>}
          </div>
        )}
      </div>
      <div className="field">
        <label htmlFor="dt-recipes">Your recipes' usual level</label>
        <LevelInput id="dt-recipes" value={week.recipeLevel} placeholder={`e.g. ${window.DreamTeam.USUAL_LEVEL}`} onSave={v=>onChange({recipeLevel: v})}/>
        <div className="hint" style={{fontSize:14,marginTop:5}}>About what most of them are. You can set each dish's own level in your team's menu.</div>
      </div>
      <CampSwitch week={week} onChange={onChange}/>
      </div>
    </div>
  );
}

function swapText({times, strength}, sunday) {
  const dishes = Math.round(times * 10) / 10, parts = [];
  if (dishes) parts.push(`${dishes > 0 ? "+" : "−"}${Math.abs(dishes)} ${sunday ? "Sunday dishes" : "dishes a day"}`);
  if (Math.abs(strength) >= 50) parts.push(`${strength > 0 ? "+" : "−"}${shortNumber(Math.abs(strength))} strength`);
  return parts.join(", ") || "about the same";
}

// What a member brings each day, a drawing and a number for each: berries, ingredients and main skill
const DOES = {strength: "lightning", any: "shuffle", energy: "battery-charging", pot: "cooking-pot", tasty: "fork-knife", helps: "hands-clapping", berries: "cherries", ingredients: "carrot", shards: "diamond", other: "lightning"};
function Brings({member: m, pokemon: p}) {
  const skill = m.does && (m.skill > 0 ? {power: true, value: shortNumber(m.skill), text: "from its skill", said: `${p.mainSkill}: ${shortNumber(m.skill)} strength a day`}
    : {value: m.does.times >= 0.75 ? `${Math.round(m.does.times)}x` : "<1x", text: m.counted ? "its skill a day" : "skill, not counted", said: `${p.mainSkill}: about ${m.does.times >= 0.75 ? Math.round(m.does.times) : "less than 1"} times a day`});
  const one = (key, kind, picture, value, text, said, power) => (
    <li key={key} data-kind={kind}>
      <span className="brings-pic" aria-hidden="true">{picture}{kind === "favorite" && <Icon name="heart" size={13}/>}</span>
      <span aria-hidden="true"><b>{power && <Icon name="barbell" size={13}/>}{value}</b><small>{text}</small></span><span className="sr-only">{said}</span>
    </li>
  );
  return (
    <ul className="brings">
      {one("berry", m.favorite ? "favorite" : "berry", <BerryIcon name={p.berry} size={26}/>, shortNumber(m.berries), `from ${p.berry}`, `${p.berry} berries${m.favorite ? ", a favorite" : ""}: ${shortNumber(m.berries)} strength a day`, true)}
      {(m.finds || []).map(([name, n]) => one(name, "ingredient", <IngredientIcon name={name} size={26}/>, n, `${name} a day`, `${n} ${name} a day`))}
      {skill && one("skill", "skill", <Icon name={DOES[m.does.kind]} size={20}/>, skill.value, skill.text, skill.said, skill.power)}
    </ul>
  );
}

// The same as Brings in one line, for a closed row
function BringsLine({member: m, pokemon: p}) {
  return (
    <span className="brings-line" aria-hidden="true">
      <span data-favorite={m.favorite || undefined}><BerryIcon name={p.berry} size={18}/>{shortNumber(m.berries)}{m.favorite && <Icon name="heart" size={11}/>}</span>
      {(m.finds || []).map(([name, n]) => <span key={name}><IngredientIcon name={name} size={18}/>{n}</span>)}
      {m.does && <span><Icon name={DOES[m.does.kind]} size={15}/>{m.skill > 0 ? shortNumber(m.skill) : m.does.times >= 0.75 ? `${Math.round(m.does.times)}x` : "<1x"}</span>}
    </span>
  );
}
// Someone on a team: a row that opens with a tap. note: at its right; children: what's inside, under what it brings
function MemberRow({member, pokemon, open, onToggle, note, children}) {
  return (
    <li className="member" data-open={open || undefined}>
      <button className="member-top" aria-expanded={open} onClick={onToggle}>
        <span className="face"><PokemonSprite species={pokemon.species} size={46} isShiny={pokemon.isShiny}/>{member.boosted && <span className="face-event"><Icon name="calendar-star" size={12}/></span>}</span>
        <span className="member-name">
          <b><NameLv p={pokemon}/>{member.locked && <span className="kept" title="Kept in this team"><Icon name="lock-simple" size={14}/><span className="sr-only">Kept in this team</span></span>}</b>
          {!open && <BringsLine member={member} pokemon={pokemon}/>}
          {open && pokemon.name !== pokemon.species && <small>{pokemon.species}</small>}
        </span>
        {note}
        <Icon name={open ? "caret-up" : "caret-down"} size={14}/>
      </button>
      {open && (
        <div className="member-in">
          {member.boosted && <p className="member-event"><Icon name="calendar-star" size={16}/> {member.skillLevel > (pokemon.mainSkillLevel || 1) ? `Main skill Lv. ${member.skillLevel} with the event` : "Event bonus"}</p>}
          <Brings member={member} pokemon={pokemon}/>
          {children}
        </div>
      )}
    </li>
  );
}

function DreamMember({open, onToggle, member, pokemon, byId, sunday, onOpen, onPin, onLeaveOut, onSwap}) {
  const [panel, setPanel] = useState("");
  const tool = (icon, label, on, click) => (
    <button className="chip" onClick={click} aria-label={`${label} ${pokemon.name}`} aria-pressed={on}><Icon name={icon} size={19}/> {label}</button>
  );
  return (
    <MemberRow member={member} pokemon={pokemon} open={open} onToggle={onToggle}>
      <div className="dt-tools">
        {tool(member.locked ? "lock-simple-open" : "lock-simple", member.locked ? "Free" : "Keep", undefined, onPin)}
        {tool("arrows-left-right", "Swap", panel === "swap", ()=>setPanel(p => p === "swap" ? "" : "swap"))}
        {tool("prohibit", "Leave out", undefined, onLeaveOut)}
        {tool("info", "Details", panel === "info", ()=>setPanel(p => p === "info" ? "" : "info"))}
      </div>
      {panel === "swap" && (
        <div style={{marginTop:12,paddingTop:12,borderTop:"1px solid var(--border)"}}>
          {member.swaps.length === 0 && <div style={{fontSize:14,color:"var(--text-secondary)"}}>Nobody else fits this spot.</div>}
          {member.swaps.filter(o => byId.has(o.id)).map(o => {
            const p = byId.get(o.id);
            return (
              <button key={o.id} onClick={()=>{ setPanel(""); onSwap(o.id); }}
                style={{width:"100%",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"7px 10px",marginBottom:6,textAlign:"left",
                  background:"var(--surface-alt)",border:"1px solid var(--border)",borderRadius:"var(--radius-control)",color:"var(--text-primary)"}}>
                <PokemonSprite species={p.species} size={30} isShiny={p.isShiny}/>
                <span style={{flex:"1 1 130px",minWidth:0,fontSize:14,fontWeight:600}}>{p.name} <span style={{fontWeight:400,color:"var(--text-secondary)"}}>{p.name !== p.species && `${p.species} · `}Lv.{"\u00a0"}{p.level}</span></span>
                <span style={{fontSize:14,color:"var(--text-secondary)"}}>{swapText(o, sunday)}</span>
              </button>
            );
          })}
        </div>
      )}
      {panel === "info" && (
        <div style={{marginTop:12}}>
          <ul className="member-more">{member.reasons.map(r => <li key={r}>{r}</li>)}{!member.counted && <li>Its main skill gives candies, so it isn't counted.</li>}</ul>
          <button className="btn quiet" style={{minHeight:44,padding:"8px 16px",fontSize:14}} onClick={onOpen}>Open {pokemon.name}</button>
        </div>
      )}
    </MemberRow>
  );
}

// "2.8 a day", "every meal", "about 4 a week"
function howOften(times, sunday) {
  if (times < 0.1) return "not with this team";
  if (sunday) return times >= 2.95 ? "all 3 Sunday meals" : times >= 0.95 ? `${Math.floor(times + 0.05)} of 3 Sunday meals` : "not quite one on Sunday";
  if (times >= 2.95) return "every meal";
  if (times >= 0.95) return `about ${Math.round(times * 10) / 10} a day`;
  return `about ${Math.max(1, Math.round(times * 7))} a week`;
}

// One of a dish's teams, as its five Pokémon in a row, so several fit on the screen
const TEAM_NAMES = {yours: "With your changes", best: "Best team", usual: "Without the event", other: "Another option", dish: "Biggest dish"};
const teamName = (team, events, forStrength) => team.kinds[0] === "yours" && team.kinds.includes("best") ? "You already use the best team" : team.strongest ? "Strongest overall" : team.kinds[0] === "best" && !forStrength ? "Best for this dish" : team.kinds[0] === "event" ? `${events} team` : forStrength && team.kinds[0] === "best" ? "Strongest team" : TEAM_NAMES[team.kinds[0]];
const versusText = v => Math.abs(v) < 0.005 ? "about as strong" : `${Math.max(1, Math.round(Math.abs(v) * 100))}% ${v < 0 ? "weaker" : "stronger"}`;

function TeamFaces({members, byId, size}) {
  return (
    <span className="faces">
      {members.filter(m => byId.has(m.id)).map(m => {
        const p = byId.get(m.id);
        return (
          <span key={m.id} className="face" title={p.name}>
            <PokemonSprite species={p.species} size={size} isShiny={p.isShiny}/>
            {m.boosted && <span className="face-event"><Icon name="calendar-star" size={12}/></span>}
          </span>
        );
      })}
    </span>
  );
}

// One of the teams to choose from, in a line: what it is, its five and how it does beside the best. mine: it's also the one they're using
function TeamPick({name, event, members, byId, share, value, said, on, mine, onPick}) {
  return (
    <button className="team-pick" aria-pressed={on} data-event={event || undefined} onClick={onPick}
      aria-label={`${name}: ${members.filter(m => byId.has(m.id)).map(m => byId.get(m.id).name).join(", ")}. ${said}`}>
      <span className="team-pick-name">{event && <Icon name="calendar-star" size={15}/>}<b>{name}</b>{mine && <small><Icon name="user" size={12}/> My team</small>}</span>
      <TeamFaces members={members} byId={byId} size={32}/>
      <span className="team-pick-value">{value}</span>
      {share > 0 && <span className="team-pick-bar"><span style={{width:`${Math.min(100, share * 100)}%`}}/></span>}
    </button>
  );
}
const lessText = v => Math.abs(v) < 0.005 ? "same" : `${v < 0 ? "−" : "+"}${Math.max(1, Math.round(Math.abs(v) * 100))}%`;
const sameFive = (a, b) => a.length === b.length && a.every(id => b.includes(id));
// The five of a kind of team, as TeamPicks. The best one says its strength (or how often it cooks the dish), and the others how far they are
function TeamPicks({teams, team, byId, events, sunday, forStrength, mine, label, onPick, children}) {
  return (
    <div className="team-picks" role="group" aria-label={label}>
      {teams.map(t => {
        const event = t.kinds.includes("event"), best = t.kinds.includes("best");
        return <TeamPick key={t.kinds[0]} name={t.kinds[0] === "event" ? "Event team" : t.kinds[0] === "best" && !forStrength ? "Best team" : teamName(t, events, forStrength)} event={event} members={t.members} byId={byId} on={t === team}
          mine={mine.length > 0 && sameFive(t.members.map(m => m.id), mine)} share={forStrength ? 1 + t.versusBest : 0}
          value={forStrength ? best ? roughly(t.total) : lessText(t.versusBest) : howOften(t.times, sunday)}
          said={forStrength ? best ? `${roughly(t.total)} strength ${sunday ? "on Sunday" : "a day"}` : `${versusText(t.versusBest)} than the best`.replace("strong than", "strong as") : howOften(t.times, sunday)} onPick={()=>onPick(t)}/>;
      })}
      {children}
    </div>
  );
}

// A team's strength, and how much of it comes from berries, skills and dishes
// Island plan is where area bonuses are typed. An island that isn't there has its box here
function TeamStrength({children, team, sunday, bonus, island, events, onPlan, week, onSave}) {
  const planned = inPlan(island);
  return (
    <section className="card team-sum" aria-label="Strength">
      {children}
      <p className="total"><Icon name="barbell" size={26}/> {roughly(team.total)} <small>strength {sunday ? "on Sunday" : "a day"}</small></p>
      <StrengthParts {...team.plain} eventName={events} bonus={bonus} island={island} onPlan={planned ? onPlan : undefined}/>
      {!planned && <AreaBonus island={island} week={week} onSave={onSave}/>}
      {!planned && bonus === null && <p className="hint">Type it once to count it. The game shows it on the island's map.</p>}
      {planned && !sunday && <p className="hint">For this week's kind of dish. Island plan shows an average of all three.</p>}
    </section>
  );
}

// The last team they looked at, for Home. Only on this device: it can always be worked out again.
const TEAM_KEY = "pks_team_v1"; // its total is without the area bonus, which can change

// The search doesn't know the area bonus, which raises everything the same: these are its answers with it, to show
const whole = n => Math.round(n).toLocaleString("en-US"); // as DreamTeam writes them
const timesArea = (by, m) => ({...m, berries: m.berries * by, skill: m.skill * by, ...(m.swaps ? {swaps: m.swaps.map(o => ({...o, strength: o.strength * by}))} : {}),
  ...(m.reasons ? {reasons: m.reasons.map(r => r.replace(/[\d,]+(?= strength a day)/, n => shortNumber(([m.berries, m.skill].find(x => whole(x) === n) ?? +n.replace(/,/g, "")) * by)))} : {})});
const teamWithArea = (by, t) => ({...t, plain: t, total: t.total * by, berries: t.berries * by, skills: t.skills * by, members: t.members.map(m => timesArea(by, m))});

let changeWeekFirst = false; // open Dream Team on Change week: another screen asked for it
let conditionsOpen = false; // Dream Team's Conditions, kept while going to a Pokémon and back
// The search answers the ones they kept and the best ones apart. When they're the same five it's one team, and the one with
// the most strength says so, whatever it was found for
function tidyTeams(teams, forStrength) {
  const five = t => t.members.map(m => m.id).sort().join(), yours = teams.find(t => t.kinds[0] === "yours"), best = teams.find(t => t.kinds.includes("best"));
  const one = yours && best && yours !== best && five(yours) === five(best);
  const list = one ? teams.filter(t => t !== best).map(t => t === yours ? {...t, kinds: ["yours", ...best.kinds]} : t) : teams;
  const top = Math.max(...list.map(t => t.total));
  return forStrength ? list : list.map(t => t.kinds[0] === "other" && t.total === top && t.versusBest >= 0.005 ? {...t, strongest: true} : t);
}
// ── My team ──────────────────────────────────────────────────────────────────
// Who goes in a spot of the team they're using. seat: the spot tapped; a filled one is changed for someone else and it closes,
// and the empty ones are filled one after another. check: useTeamCheck's answer, which says what each one would add
function TeamPicker({roster, ids, seat, check, by, onChange, onClose}) {
  const frame = useRef(), [look, setLook] = useState(NO_LOOK), [count, setCount] = useState(TEAM_PAGE), [out] = useState(ids[seat]);
  const leave = useBackCloses(onClose), onKey = useOverScreen(frame, () => leave()), byId = new Map(roster.map(p => [p.id, p]));
  const size = window.DreamTeam.TEAM_SIZE, rest = ids.filter(id => id !== out), old = byId.get(out);
  const known = check && sameFive(check.ids, ids) && check.seats.find(s => s.out === (out || null)), gains = new Map((known ? known.options : []).map(o => [o.id, o.strength * by]));
  const list = React.useMemo(() => {
    const power = new Map(roster.map(p => [p.id, powerOf(p).total]));
    return roster.filter(p => p.id !== out && fitsLook(p, look)).sort((a, b) => out ? (gains.get(b.id) ?? -Infinity) - (gains.get(a.id) ?? -Infinity) || power.get(b.id) - power.get(a.id) : power.get(b.id) - power.get(a.id));
  }, [roster, look, out, !!out && !!known]);
  const tap = p => {
    if (out) { leave(() => onChange(ids.map(id => id === out ? p.id : id))); return; }
    onChange(ids.includes(p.id) ? ids.filter(id => id !== p.id) : [...ids, p.id]);
  };
  const title = old ? `Change ${old.name}` : "Who's on your team?";
  return (
    <div className="ask filters team-picker" onClick={e=>{ if (e.target === e.currentTarget) leave(); }}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={onKey}>
        <div className="filters-head"><h2>{title}</h2>{!old && <b aria-live="polite">{ids.length} of {size}</b>}</div>
        <div className="team-picker-top">
          {!old && (
            <div className="faces">
              {Array.from({length: size}, (_, i) => byId.get(ids[i])).map((p, i) => p
                ? <button key={p.id} className="slot" aria-label={`Take ${p.name} out`} onClick={()=>onChange(ids.filter(id => id !== p.id))}><PokemonSprite species={p.species} size={44} isShiny={p.isShiny}/><Icon name="x-circle" size={16}/></button>
                : <span key={i} className="slot" data-empty={true}/>)}
            </div>
          )}
          <input type="search" value={look.text} onChange={e=>{ setLook({...look, text: e.target.value}); setCount(TEAM_PAGE); }} aria-label="Search your Box" placeholder="Name or species"/>
          <QuickFilters look={look} shiny={roster.some(p => p.isShiny)} onChange={next=>{ setLook(next); setCount(TEAM_PAGE); }}/>
        </div>
        <div className="filters-body">
          {list.length === 0 && <p className="hint" style={{padding:"16px 0",margin:0}}>Nobody matches.</p>}
          <ul className="picker-list">
            {list.slice(0, count).map(p => {
              const on = rest.includes(p.id), alone = !on && !window.DreamTeam.together([...rest.map(id => byId.get(id).species), p.species]), full = !out && !on && ids.length >= size, n = gains.get(p.id);
              return (
                <li key={p.id}>
                  <button aria-pressed={out ? undefined : on} disabled={alone || full || !!out && on} onClick={()=>tap(p)}>
                    <PokemonSprite species={p.species} size={42} isShiny={p.isShiny}/>
                    <span className="member-name"><b><NameLv p={p}/></b><small>{alone ? "Only one legendary in each team" : on && out ? "Already on your team" : p.name !== p.species ? p.species : p.mainSkill}</small></span>
                    {on ? <Icon name="check-fat" size={20}/> : n !== undefined && !alone && <span className="picker-gain" data-up={n >= 50 || undefined}>{n >= 50 ? "+" : n <= -50 ? "−" : ""}{roughly(Math.abs(n))}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {list.length > count && <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>setCount(count + TEAM_PAGE)}>Show more ({shortNumber(list.length - count)} left)</button>}
        </div>
        <div className="picker-foot">
          <p className="hint">{out ? "How much strength a day your team would gain or lose with each one." : ids.length >= size ? "Your team is complete. Take someone out to add another." : "The number is the strength a day each one would add."}</p>
          <button className={old ? "btn quiet wide" : "btn wide"} onClick={()=>leave()}>{old ? "Cancel" : "Done"}</button>
        </div>
      </div>
    </div>
  );
}
const TEAM_PAGE = 40;

// What their team does well and what it lacks, one line each
function TeamNotes({team, byId, adds, by, events, sunday}) {
  const members = team.members.filter(m => byId.has(m.id)), name = m => byId.get(m.id).name, all = members.length, favorite = members.filter(m => m.favorite).length, boosted = members.filter(m => m.boosted).length;
  const healers = members.filter(m => m.does && m.does.kind === "energy").map(name), meals = Math.round(team.menu.reduce((t, d) => t + d.times, 0) * 10) / 10;
  const least = all > 1 && [...members].sort((a, b) => adds[a.id] - adds[b.id])[0];
  const notes = [
    ["favorite", favorite >= all / 2, `${favorite} of ${all} have a favorite berry`, favorite >= all / 2 ? "" : "The favorites count double on this island."],
    ["energy", !team.tired, team.tired ? "Nobody here restores the team's energy" : healers.length ? `${window.SleepEvents.listed(healers)} can restore the team's energy` : "The team restores its own energy", team.tired ? "The estimate already counts them slowing down." : ""],
    ["meals", meals >= 2, meals >= 2.95 ? `Cooks all 3 meals ${sunday ? "on Sunday" : "a day"}` : meals > 0 ? `Cooks ${meals} of 3 meals ${sunday ? "on Sunday" : "a day"}` : "Not enough ingredients for a full recipe", meals < 2 ? "Someone who finds more ingredients would help." : ""],
    events && ["event", boosted > 0, boosted ? `${boosted} with the event's bonus` : "Nobody gets the event's bonus", ""],
    least && ["least", null, `${name(least)} adds the least: ${roughly(Math.max(0, adds[least.id] * by))} strength ${sunday ? "on Sunday" : "a day"}`, ""],
  ].filter(Boolean);
  return (
    <ul className="team-notes">
      {notes.map(([key, good, text, more]) => (
        <li key={key} data-good={good === null ? undefined : good}><Icon name={good === null ? "info" : good ? "check-fat" : "warning"} size={18}/><span><b>{text}</b>{more && <small>{more}</small>}</span></li>
      ))}
    </ul>
  );
}

// Their total beside the strongest team's
function TeamVersus({total, best, byId, ids}) {
  const top = Math.max(total, best.total), v = total / best.total - 1, missing = best.members.filter(m => !ids.includes(m.id) && byId.has(m.id));
  const bar = (name, n, kind) => <li data-kind={kind}><span>{name}</span><b>{roughly(n)}</b><span className="versus-bar" aria-hidden="true"><span style={{width:`${n / top * 100}%`}}/></span></li>;
  return (
    <div className="team-versus">
      <ul>{bar("My team", total, "mine")}{bar("Strongest team", best.total)}</ul>
      <p><b>{missing.length === 0 ? "You already use the best team" : `${versusText(v)} than your strongest team`.replace("strong than", "strong as")}</b></p>
      {missing.length > 0 && <div className="versus-missing"><span>Not on yours:</span><TeamFaces members={missing} byId={byId} size={34}/></div>}
    </div>
  );
}

// The changes of one Pokémon that add the most, each with its button
const CHANGES_SHOWN = 3, CHANGE_WORTH = 0.01; // under 1% it's smaller than the estimate's own error
const apart = list => list.reduce((all, o) => all.some(x => x.id === o.id || x.out === o.out) ? all : [...all, o], []); // not the same one twice, in or out
function TeamChanges({check, by, byId, sunday, onChange}) {
  const ids = check.ids, open = check.seats.find(s => s.out === null), when = sunday ? "on Sunday" : "a day";
  const options = (open ? open.options.slice(0, CHANGES_SHOWN).map(o => ({out: null, ...o})) : apart(check.seats.flatMap(s => s.options.slice(0, 2 * CHANGES_SHOWN).map(o => ({out: s.out, ...o}))).filter(o => o.strength > check.team.total * CHANGE_WORTH).sort((a, b) => b.strength - a.strength)).slice(0, CHANGES_SHOWN))
    .filter(o => byId.has(o.id) && (!o.out || byId.has(o.out)));
  return (
    <section className="card" aria-label="Changes that help">
      <h2 className="card-title">{open ? "Who to add" : "Changes that help"}</h2>
      {options.length === 0 ? <p className="hint" style={{fontSize:14}}>{open ? "Nobody else in your Box can join." : "No single change from your Box makes it clearly stronger."}</p> : (
        <ul className="team-changes">
          {options.map(o => {
            const p = byId.get(o.id), was = o.out && byId.get(o.out);
            return (
              <li key={(o.out || "") + o.id}>
                <span className="change-faces">{was && <React.Fragment><PokemonSprite species={was.species} size={34} isShiny={was.isShiny}/><Icon name="arrow-right" size={14}/></React.Fragment>}<PokemonSprite species={p.species} size={42} isShiny={p.isShiny}/></span>
                <span className="change-text"><b>{was ? `${p.name} in for ${was.name}` : p.name}</b><span>{o.strength >= 0 ? "+" : "−"}{roughly(Math.abs(o.strength * by))} strength {when}</span></span>
                <button className="btn quiet" aria-label={was ? `Change ${was.name} for ${p.name}` : `Add ${p.name}`} onClick={()=>onChange(was ? ids.map(id => id === o.out ? o.id : id) : [...ids, o.id])}>{was ? "Change" : "Add"}</button>
              </li>
            );
          })}
        </ul>
      )}
      {options.length > 1 && <p className="hint" style={{fontSize:14,marginTop:8}}>Each one counts on its own: after one, the others change.</p>}
    </section>
  );
}

// What a team cooks, with each recipe's level to type
function TeamMenu({team, sunday, week, onSave}) {
  return (
    <section aria-label="Menu" className="card" style={{marginTop:16}}>
      <h2 className="card-title">What it cooks</h2>
      {team.menu.length === 0 && <p className="hint" style={{fontSize:14}}>Not enough ingredients for a full recipe. Its strength is all from berries and skills.</p>}
      {team.menu.map(d => (
        <div key={d.name} className="menu-dish">
          <DishPicture name={d.name} size={48}/>
          <span style={{flex:1,minWidth:0}}>
            <b style={{display:"block",lineHeight:1.25}}>{d.name}</b>
            <span style={{color:"var(--text-secondary)"}}>{howOften(d.times, sunday).replace(/^./, c => c.toUpperCase())}{d.needsPotSkill ? ", when a skill makes the pot bigger" : ""}</span>
          </span>
          <label>Lv. <LevelInput aria-label={`Your level for ${d.name}`} value={week.recipeLevels[d.name]} placeholder={String(d.level)}
            onSave={v=>{ const {[d.name]: _, ...rest} = week.recipeLevels; onSave({recipeLevels: v ? {...rest, [d.name]: v} : rest}); }}/></label>
        </div>
      ))}
      {team.menu.length > 0 && <p className="hint" style={{fontSize:14,marginTop:8}}>{team.menu.length > 1 ? "Save ingredients for the first ones: they add the most. " : ""}If a dish has another level in your game, set it here.</p>}
    </section>
  );
}

function DreamTeamView({roster, onGoAdd, onOpen, onGoPlan, onGoDishes, onDone, group}) {
  const [week, setWeek] = useState(openWeek);
  useEffect(() => {
    const text = JSON.stringify(week);
    if (text === store.get(WEEK_KEY)) return;
    store.set(WEEK_KEY, text);
    window.dispatchEvent(new Event("pks-week-saved")); // the cloud copy follows (useCloud)
  }, [week]);
  useEffect(() => { // the week changed on another device
    const take = () => setWeek(openWeek());
    window.addEventListener("pks-week-arrived", take);
    return () => window.removeEventListener("pks-week-arrived", take);
  }, []);
  const [sunday, setSunday] = useState(isSunday);
  const island = GAME.islands[week.island];
  const needsBerries = island && (island.expert || island.weeklyBerries);
  const ready = roster.length > 0 && !!island && !!week.meal && week.pot > 0 && (!needsBerries || week.berries.every(Boolean));
  const [editing, setEditing] = useState(!ready || changeWeekFirst), before = useRef(ready && changeWeekFirst ? week : null);
  useEffect(() => { changeWeekFirst = false; }, []); // before: the week as it was when they opened Change week, for Cancel
  const edit = () => { before.current = week; setEditing(true); };
  const chose = useRef(false); // they chose this week's island or dish here, so the Board has them too
  // Choosing which dish to look at doesn't need a new search
  const {dish, team: teamKind, campUntil, skipEvent, skipEvents, goal: savedGoal, areaBonus, have, keep: keptForever, estimates, mine: savedMine, ...asked} = week;
  const goal = savedGoal === "dish" ? "dish" : "strength", forStrength = goal === "strength", onMine = savedGoal === "mine"; // theirs is compared with the strongest
  const camp = campOn(week);
  // Events count by themselves where they apply, unless they're turned off
  const {here, away} = weekEvents(week.island), counted = here.filter(e => !eventOff(week, e.id));
  const event = window.SleepEvents.joinBonus(counted);
  const question = React.useMemo(() => ({...asked, goal, sunday, camp, event}), [JSON.stringify(asked), goal, sunday, camp, JSON.stringify(event)]);
  const {plan: found, busy, more, error} = useDreamTeam(roster, question, ready);
  const bonus = areaOf(week, week.island), by = withArea(week, week.island);
  const plan = React.useMemo(() => found && {...found, options: found.options.map(o => ({...o, teams: tidyTeams((o.teams || []).map(t => teamWithArea(by, t)), forStrength)}))}, [found, by, forStrength]);
  const mine = (savedMine || []).filter(id => roster.some(p => p.id === id)).slice(0, window.DreamTeam.TEAM_SIZE);
  const {found: check, busy: checking} = useTeamCheck(roster, question, mine, ready && forStrength && (onMine || mine.length > 0));
  const [picking, setPicking] = useState(null), [undo, setUndo] = useState(null), [openMember, setOpenMember] = useState(""); // picking: the spot being filled; undo: the five before a change made for them
  const setMine = (ids, patch) => { setUndo(null); change({...patch, mine: ids}); };
  const swapMine = (ids, patch) => { setMine(ids, patch); setUndo({ids: mine, now: ids}); };
  // A Candy Boost that is on or about to start is chosen by itself
  const [boostPick, setBoostPick] = useState(raiseBoost), setBoostKind = k => { raiseBoost = k; setBoostPick(k); };
  const boostKind = boostPick ?? (window.SleepEvents.candyBoost(window.SleepEvents.gameDay())?.kind || "");
  const raises = useRaises(roster, week, !plan || busy || more, boostPlan(boostKind));
  const change = patch => setWeek(w => withPatch(w, patch));
  const byId = new Map(roster.map(p => [p.id, p]));
  const options = plan ? plan.options : [];
  const option = options.find(o => o.dish === week.dish) || options[0];
  const teams = option ? option.teams : [];
  const team = teams.find(t => t.kinds.includes(week.team)) || teams[0];
  const teamTop = useRef(null);
  // Events for some helpers only, which are the ones with a team of their own
  const eventNames = counted.filter(e => (e.bonus.rules || []).some(r => r.types || r.species || r.specialties)).map(e => e.name).join(" and ");
  const best = forStrength ? teams.find(t => t.kinds.includes("best")) : null, checked = check && check.team && sameFive(check.ids, mine) ? teamWithArea(by, check.team) : null;
  useEffect(() => { // for Home
    if (onMine) { if (checked && best && !busy && !checking) store.set(TEAM_KEY, JSON.stringify({island: week.island, meal: week.meal, dish: "", name: "My team", versus: check.team.total / best.plain.total - 1, total: sunday ? 0 : check.team.total, berries: check.team.berries, skills: check.team.skills, event: check.team.event, events: counted.map(e => e.name).join(" and "), members: checked.members.map(({id, boosted}) => ({id, boosted}))})); }
    else if (team && !busy) store.set(TEAM_KEY, JSON.stringify({island: week.island, meal: week.meal, dish: option.dish || "", name: teamName(team, eventNames, forStrength), versus: team.versusBest || 0, total: sunday ? 0 : team.plain.total, berries: team.plain.berries, skills: team.plain.skills, event: team.plain.event, events: counted.map(e => e.name).join(" and "), members: team.members.map(({id, boosted}) => ({id, boosted}))}));
  }, [team, busy, onMine, check, checking]);

  if (roster.length === 0) return (
    <div className="narrow">
      <PageHead title="Dream Team"/>
      <Empty title="It starts with your Box" action="Add Pokémon" onAction={onGoAdd}>Add the Pokémon you have in the game, then see here the team that gives Snorlax the most strength.</Empty>
    </div>
  );

  const members = team ? team.members.filter(m => byId.has(m.id)) : [];
  const ids = members.map(m => m.id);
  const kept = (option && week.kept[option.dish || ""] || []).filter(id => byId.has(id));
  const pick = (o, t) => {
    change({dish: o.dish || "", team: t.kinds[0]});
    // On a phone the team is below the list
    if (window.innerWidth < 1100) setTimeout(() => teamTop.current?.scrollIntoView({block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}), 60);
  };
  const keep = list => change({dish: option.dish || "", team: list.length ? "yours" : "best", kept: {...week.kept, [option.dish || ""]: list}});
  const favorites = !island ? [] : needsBerries ? week.berries.filter(Boolean) : island.berries;
  const mealLabel = dishTypeOf(week.meal);
  // Their island on the Board, when it isn't this one
  const theirs = group.info?.island, other = GAME.islands[theirs] && theirs !== week.island ? theirs : "";
  const pill = {padding:"8px 14px",borderRadius:"var(--radius-pill)",fontSize:14,fontWeight:700,background:"var(--surface-alt)",border:"1px solid var(--border-strong)",color:"var(--text-primary)"};
  const mineApart = forStrength && !!checked && !!best && mine.length === window.DreamTeam.TEAM_SIZE && !teams.some(t => sameFive(t.members.map(m => m.id), mine));
  const passed = team?.passed && byId.get(team.passed.id);
  const listNames = a => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0];

  const [conditions] = useState(conditionsOpen);
  const conditionsText = [sunday ? "Sunday" : "Monday to Saturday", camp && "camp ticket", ...counted.map(e => e.name)].filter(Boolean).join(" · ") + (here.length > counted.length ? ` · ${here.length - counted.length} event off` : "");
  const open = ready && !editing, showing = open && !onMine && !!team, showingMine = open && onMine;
  const busyStyle = {opacity:busy?0.55:1,transition:"opacity .15s"};
  // What the estimate leaves out, said only when it applies
  const notCounted = ["ingredients already in your bag", bonus === null && "your area bonus (not typed yet)", !camp && "a camp ticket",
    island?.expert && !week.bonus && "this week's Expert Mode bonus (choose it in Change week)"].filter(Boolean);

  return (
    <div className="dt-page">
      <PageHead title="Dream Team">{onMine ? "The five you're using, and how they do this week" : forStrength ? "The teams that give Snorlax the most strength this week" : "The biggest dishes you can cook this week, with teams for each"}</PageHead>

      <div className={showing || showingMine ? "dt-cols" : undefined}>
      <div>
      <section aria-label="This week" className={"card" + (editing || !ready ? " dt-editing" : "")} style={{marginBottom:16}}>
        {editing || !ready ? (
          <React.Fragment>
            <h2 className="card-title">Your week <span className="tag">{window.Sync.weekLabel(window.Sync.postingWeek(new Date()))}</span></h2>
            <WeekForm week={week} onChange={p => { if (p.island || p.meal) chose.current = true; change(p); }}/>
            <button className="btn wide" disabled={!ready} onClick={()=>{ setEditing(false); before.current = null; if (chose.current) group.fill({island: week.island, dishType: mealLabel}); chose.current = false; }} style={{marginTop:16}}>
              {ready ? "Show my Dream Team" : !island ? "Choose the island to start" : needsBerries && !week.berries.every(Boolean) ? "Choose the three favorite berries" : !week.meal ? "Choose what Snorlax wants to eat" : "Fill in your pot size"}
            </button>
            {before.current && <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>{ setWeek(before.current); before.current = null; chose.current = false; setEditing(false); }}>Cancel</button>}
          </React.Fragment>
        ) : (
          <React.Fragment>
            <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:4}}>
              <IslandPicture name={week.island} size={48}/>
              <div style={{flex:1,minWidth:0}}>
                <h2 className="card-title" style={{marginBottom:0}}>{week.island}</h2>
                <p className="hint" style={{fontSize:14}}>{mealLabel}</p>
              </div>
              <button className="btn quiet" onClick={edit} style={{minHeight:44,padding:"8px 14px",fontSize:14,flexShrink:0}}>Change week</button>
            </div>
            {other && (
              <div role="status" style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",marginTop:12,padding:"10px 12px",borderRadius:"var(--radius-control)",background:"var(--surface-alt)",border:"1px solid var(--border)",fontSize:14}}>
                <span style={{flex:"1 1 160px"}}>On the Board this week: <b>{other}</b></span>
                <button className="btn quiet" style={{minHeight:44,padding:"8px 14px",fontSize:14}} onClick={()=>change(groupPatch({island: other}))}>Use it</button>
              </div>
            )}
            <div className="chips seg dt-switch" role="group" aria-label="What to look for" style={{marginTop:14,marginBottom:0}}>
              {[["strength", "Strongest team", "barbell"], ["dish", "Biggest dish", "cooking-pot"], ["mine", "My team", "user"]].map(([v, label, icon]) => (
                <button key={v} className="chip" aria-pressed={(onMine ? "mine" : goal)===v} onClick={()=>{ setUndo(null); setOpenMember(""); change({goal: v, team: ""}); }}><Icon name={icon} size={18}/>{label}</button>
              ))}
            </div>
            <details className="conditions" open={conditions} onToggle={e=>{ conditionsOpen = e.currentTarget.open; }}>
              <summary><Icon name="sliders-horizontal" size={18}/><span><b>Conditions</b><small>{conditionsText}</small></span><Icon name="caret-down" size={14}/></summary>
              <div className="hint" style={{fontSize:14}}>
                {sunday ? `Sunday pot: ${potToday(week, sunday)} (double)` : `Pot: ${potToday(week, sunday)}`}{camp ? ", with the ticket" : ""}{island.expert && week.bonus ? ` · ${EXPERT_BONUSES[week.bonus]} bonus` : ""} · Recipes: Lv. {week.recipeLevel || window.DreamTeam.USUAL_LEVEL}
              </div>
              {favorites.length > 0 && (
                <div className="hint" style={{fontSize:14,display:"flex",alignItems:"center",gap:"2px 8px",flexWrap:"wrap",marginTop:2}}>
                  <span>Favorite berries:</span>
                  {favorites.map(b => <span key={b} style={{display:"inline-flex",alignItems:"center",gap:3}}><BerryIcon name={b} size={18}/>{b}</span>)}
                </div>
              )}
            <div className="chips seg" role="group" aria-label="Cooking day" style={{marginTop:10,marginBottom:0}}>
              {[[false, "Monday to Saturday"], [true, "Sunday"]].map(([v, label]) => (
                <button key={label} className="chip" aria-pressed={sunday===v} onClick={()=>setSunday(v)}>{label}</button>
              ))}
            </div>
            <div style={{marginTop:10}}><CampSwitch week={week} onChange={change}/></div>
            {here.map(e => {
              const on = !eventOff(week, e.id);
              return (
                <button key={e.id} className="camp" role="switch" aria-checked={on} style={{marginTop:10}}
                  onClick={()=>change({skipEvent: "", skipEvents: on ? [...(week.skipEvents || []), e.id] : (week.skipEvents || []).filter(x => x !== e.id)})}>
                  <Icon name="calendar-star" size={26}/>
                  <span style={{flex:1,minWidth:0}}>
                    <b>{e.name}</b>
                    <small>{on ? `Counted: ${window.SleepEvents.bonusText(e.bonus)}.` : "Not counted. Turn it on to plan with its bonus."}</small>
                  </span>
                  <span className="knob" aria-hidden="true"/>
                </button>
              );
            })}
            {away.map(e => <p key={e.id} className="hint" style={{fontSize:14,marginTop:10}}>{e.name}'s bonus only counts on {window.SleepEvents.listed(e.bonus.islands)}.</p>)}
            </details>
          </React.Fragment>
        )}
      </section>

      {ready && !editing && error && (
        <div role="alert" style={{background:"var(--warn-bg)",border:"1px solid var(--warn)",color:"var(--warn)",borderRadius:"var(--radius-control)",padding:"14px 16px"}}>
          Your team couldn't be calculated. Reload the app and try again.
        </div>
      )}
      {ready && !editing && !onMine && !plan && busy && <div role="status" style={{textAlign:"center",padding:40,color:"var(--text-secondary)"}}>{forStrength ? "Finding your strongest teams…" : "Finding your biggest dishes…"}</div>}

      {showing && (
        <section className="dt-choose" aria-label={forStrength ? "Teams to compare" : "Your biggest dishes"} aria-busy={!!busy} style={busyStyle}>
          {forStrength || !option.dish ? (
            <React.Fragment>
              {!forStrength && <p className="heads-up-note">No team from your Box can supply a full recipe by itself. These are your strongest teams.</p>}
              <h2 className="bar">{teams.length > 1 || mineApart ? "Teams to compare" : "Only one team"}</h2>
              <TeamPicks teams={teams} team={team} byId={byId} events={eventNames} sunday={sunday} forStrength mine={mine} label="Teams" onPick={t=>pick(option, t)}>
                {mineApart && <TeamPick name="My team" members={checked.members} byId={byId} share={checked.total / best.total} value={lessText(checked.total / best.total - 1)} said={`${versusText(checked.total / best.total - 1)} than the best`.replace("strong than", "strong as")} on={false} onPick={()=>change({goal: "mine"})}/>}
              </TeamPicks>
            </React.Fragment>
          ) : (
            <React.Fragment>
              <h2 className="bar">Your biggest dishes</h2>
              <div className="dish-picks">
                {options.map(o => {
                  const on = o === option, first = o.teams.find(t => t.kinds.includes("best")) || o.teams[0];
                  return (
                    <section key={o.dish} className="dish-pick" data-on={on || undefined} aria-label={o.dish}>
                      <button aria-pressed={on} onClick={()=>pick(o, o.teams[0])}>
                        <DishPicture name={o.dish} size={60}/>
                        <span className="dish-pick-text">
                          <b>{o.dish}</b>
                          <small>{howOften(first.times, sunday).replace(/^./, c => c.toUpperCase())} · {roughly(first.total)} strength</small>
                          {o.needsPotSkill && <small>Only when a skill makes the pot bigger</small>}
                          {!(on && o.teams.length > 1) && <TeamFaces members={first.members} byId={byId} size={32}/>}
                        </span>
                      </button>
                      {on && o.teams.length > 1 && <TeamPicks teams={o.teams} team={team} byId={byId} events={eventNames} sunday={sunday} mine={mine} label={`Teams for ${o.dish}`} onPick={t=>pick(o, t)}/>}
                    </section>
                  );
                })}
              </div>
            </React.Fragment>
          )}
          {more && <p role="status" className="hint" style={{textAlign:"center",fontSize:14,margin:"10px 0 0"}}>Looking for other teams…</p>}
          {forStrength && !week.recipeLevel && <p className="hint" style={{fontSize:14,margin:"10px 0 0"}}>Recipes count as Lv. {window.DreamTeam.USUAL_LEVEL} until you set yours in Change week. It can change which team wins.</p>}
        </section>
      )}

      </div>

      {showingMine && mine.length === 0 && (
        <div className="dt-team">
          <Empty title="Which team are you using?" action="Choose my team" onAction={()=>setPicking(0)} other={best && ["Start with the strongest team", ()=>swapMine(best.members.map(m => m.id))]}>Put in the five you have in the game. You'll see their strength, what they lack and which changes help.</Empty>
        </div>
      )}
      {showingMine && mine.length > 0 && (
        <div className="dt-team" aria-busy={checking} style={{opacity:checking?0.6:1,transition:"opacity .15s"}}>
          {undo && <div role="status" className="team-undo"><Icon name="check-fat" size={18}/><span>Your team changed.</span>{undo.ids.length > 0 && <button className="btn quiet" onClick={()=>setMine(undo.ids)}>Undo</button>}</div>}
          <section className="card team-sum" aria-label="Strength">
            <div className="faces team-slots">
              {Array.from({length: window.DreamTeam.TEAM_SIZE}, (_, i) => byId.get(mine[i])).map((p, i) => p
                ? <button key={p.id} className="slot" aria-label={`Change ${p.name}`} onClick={()=>setPicking(i)}><PokemonSprite species={p.species} size={52} isShiny={p.isShiny}/><Icon name="pencil-simple" size={12}/></button>
                : <button key={i} className="slot" data-empty={true} aria-label="Add someone to your team" onClick={()=>setPicking(mine.length)}><Icon name="plus" size={20}/></button>)}
            </div>
            {checked ? (
              <React.Fragment>
                <p className="total"><Icon name="barbell" size={26}/> {roughly(checked.total)} <small>strength {sunday ? "on Sunday" : "a day"}</small></p>
                <StrengthParts {...checked.plain} eventName={counted.map(e => e.name).join(" and ")} bonus={bonus} island={week.island} onPlan={inPlan(week.island) ? onGoPlan : undefined}/>
                {!inPlan(week.island) && <AreaBonus island={week.island} week={week} onSave={change}/>}
              </React.Fragment>
            ) : check === false ? <p role="alert">Your team couldn't be calculated. Reload the app and try again.</p> : <p role="status" className="hint">Looking at your team…</p>}
          </section>
          {checked && (
            <section className="card" aria-label="How it does" style={{marginBottom:12}}>
              <h2 className="card-title">How it does</h2>
              {best && !busy ? <TeamVersus total={checked.total} best={best} byId={byId} ids={mine}/> : <p role="status" className="hint" style={{fontSize:14}}>Finding your strongest team to compare…</p>}
              <TeamNotes team={checked} byId={byId} adds={check.adds} by={by} events={eventNames} sunday={sunday}/>
            </section>
          )}
          {checked && <TeamChanges check={check} by={by} byId={byId} sunday={sunday} onChange={swapMine}/>}
        </div>
      )}
      {showingMine && checked && (
        <div className="dt-more" aria-busy={checking} style={{opacity:checking?0.6:1,transition:"opacity .15s"}}>
          <h2 className="bar">What each one brings</h2>
          <ul className="card members">
            {checked.members.filter(m => byId.has(m.id)).map(m => (
              <MemberRow key={m.id} member={m} pokemon={byId.get(m.id)} open={openMember === m.id} onToggle={()=>setOpenMember(openMember === m.id ? "" : m.id)}>
                <p className="member-adds">Without {byId.get(m.id).name}, your team loses <b>{roughly(Math.max(0, check.adds[m.id] * by))}</b> strength {sunday ? "on Sunday" : "a day"}.</p>
                <div className="dt-tools three">
                  <button className="chip" aria-label={`Change ${byId.get(m.id).name}`} onClick={()=>setPicking(mine.indexOf(m.id))}><Icon name="arrows-left-right" size={19}/> Change</button>
                  <button className="chip" aria-label={`Take ${byId.get(m.id).name} out`} onClick={()=>swapMine(mine.filter(id => id !== m.id))}><Icon name="x-circle" size={19}/> Take out</button>
                  <button className="chip" aria-label={`Open ${byId.get(m.id).name}`} onClick={()=>onOpen(m.id)}><Icon name="info" size={19}/> Details</button>
                </div>
              </MemberRow>
            ))}
          </ul>
          {check.steps.some(s => byId.has(s.id)) && (
            <section aria-label="Who to raise on it" style={{marginTop:20}}>
              <h2 className="bar">Who to raise on it</h2>
              <ul className="raise-list" style={listStyle}>
                {check.steps.filter(s => byId.has(s.id)).slice(0, CHANGES_SHOWN).map(s => <RaiseRow key={s.id + s.kind} step={s} pokemon={byId.get(s.id)} gain={<React.Fragment><Icon name="barbell" size={15} style={{verticalAlign:"-2px"}}/> {`+${roughly(s.gain * by)} strength ${sunday ? "on Sunday" : "a day"}`}</React.Fragment>} more={[s.kind === "candy" && `${shortNumber(s.shards)} Dream Shards.`]} onOpen={onOpen} onDone={onDone}/>)}
              </ul>
            </section>
          )}
          <TeamMenu team={checked} sunday={sunday} week={week} onSave={change}/>
          <p className="hint" style={{fontSize:14,lineHeight:1.5,margin:"16px 0"}}>Estimates assume a full night's sleep{sunday ? " and count what the team saves during the week" : ""}. Not counted: {listNames(notCounted)}.</p>
        </div>
      )}
      {picking !== null && <TeamPicker roster={roster} ids={mine} seat={picking} check={check} by={by} onChange={ids=>setMine(ids)} onClose={()=>setPicking(null)}/>}

      {showing && (
        <div className="dt-team" aria-busy={!!busy} style={busyStyle}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",marginBottom:10}}>
            <div>
              <h2 ref={teamTop} style={{fontSize:19,fontWeight:800,scrollMarginTop:80}}>{teamName(team, eventNames, forStrength)}</h2>
              {!forStrength && <div className="hint" style={{fontSize:14}}>{option.dish ? <React.Fragment>For <b>{option.dish}</b>, {howOften(team.times, sunday)}</React.Fragment> : "From berries and skills"}</div>}
            </div>
            {kept.length > 0 && <button className="btn quiet" onClick={()=>keep([])} style={{minHeight:44,padding:"8px 14px",fontSize:14}}>Back to the best team</button>}
          </div>
          <TeamStrength team={team} sunday={sunday} bonus={bonus} island={week.island} events={counted.map(e => e.name).join(" and ")} onPlan={onGoPlan} week={week} onSave={change}><TeamFaces members={members} byId={byId} size={52}/></TeamStrength>
          {sameFive(ids, mine) ? <p className="team-used"><Icon name="check-fat" size={18}/> This is the team you're using</p>
            : <button className="btn quiet wide team-use" onClick={()=>swapMine(ids, {goal: "mine", team: ""})}><Icon name="user" size={18}/> Use as my team</button>}
          {team.tired && (
            <div style={{background:"var(--warn-bg)",border:"1px solid var(--warn)",color:"var(--warn)",borderRadius:"var(--radius-control)",padding:"12px 14px",fontSize:14,marginBottom:10}}>
              Nobody here restores the team's energy. The estimate already counts them slowing down.
            </div>
          )}
          <ul className="card members">{members.map(m => (
            <DreamMember key={m.id} open={openMember === m.id} onToggle={()=>setOpenMember(openMember === m.id ? "" : m.id)} member={m} pokemon={byId.get(m.id)} byId={byId} sunday={sunday} onOpen={()=>onOpen(m.id)}
              onPin={()=>keep(m.locked ? kept.filter(x => x !== m.id) : [...kept, m.id])}
              onLeaveOut={()=>change({excluded: [...week.excluded, m.id]})}
              onSwap={id=>keep(ids.map(x => x === m.id ? id : x))}/>
          ))}</ul>
          {passed && (
            <p className="hint" style={{fontSize:14,margin:"0 0 12px",lineHeight:1.5}}>
              {passed.name} would score a little higher, but {team.passed.berry} isn't a favorite berry this week, so it was left out.
            </p>
          )}
          {week.excluded.some(id => byId.has(id)) && (
            <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",fontSize:14,marginBottom:14}}>
              <span style={{color:"var(--text-secondary)"}}>Left out:</span>
              {week.excluded.filter(id => byId.has(id)).map(id => (
                <button key={id} className="chip" style={{flex:"0 0 auto"}} onClick={()=>change({excluded: week.excluded.filter(x => x !== id)})} aria-label={`Allow ${byId.get(id).name} again`}>
                  {byId.get(id).name} <Icon name="x-circle" size={16}/></button>
              ))}
            </div>
          )}

          <p className="hint" style={{fontSize:14,lineHeight:1.5,margin:"16px 0"}}>
            Estimates assume a full night's sleep{sunday ? " and count what the team saves during the week" : ""}. Not counted: {listNames(notCounted)}.
          </p>
        </div>
      )}
      {showing && (
        <div className="dt-more" aria-busy={!!busy} style={busyStyle}>
          {forStrength && <TeamMenu team={team} sunday={sunday} week={week} onSave={change}/>}
          {option.dish && (
            <section aria-label="Ingredients" className="card" style={{marginTop:16}}>
              <h2 className="card-title">For {option.dish}</h2>
              <div style={{display:"flex",justifyContent:"space-between",gap:10,fontSize:13,fontWeight:700,color:"var(--text-secondary)",paddingBottom:4}}>
                <span>Recipe</span><span>This team finds</span>
              </div>
              {team.needs.map(n => {
                const short = n.found / n.need === Math.min(...team.needs.map(x => x.found / x.need)) && team.times < 2.95;
                return (
                  <div key={n.name} style={{display:"flex",alignItems:"center",gap:10,padding:"5px 0",fontSize:14,borderTop:"1px solid var(--border)"}}>
                    <IngredientIcon name={n.name} size={26}/>
                    <span style={{flex:1,minWidth:0}}><b>{n.need}</b> {n.name}{short && <span style={{color:"var(--text-secondary)"}}> · runs out first</span>}</span>
                    <span style={{color:"var(--text-secondary)",whiteSpace:"nowrap"}}>{shortNumber(n.found)} {sunday ? "in a week" : "a day"}</span>
                  </div>
                );
              })}
            </section>
          )}
          <div className="card go-on"><HomeRow icon="cooking-pot" onClick={onGoDishes}>Dishes: the best team for each one</HomeRow><HomeRow icon="map-trifold" onClick={onGoPlan}>Island plan: who to build for every island</HomeRow></div>
        </div>
      )}
      {/* The last one, across the whole page on a computer */}
      {showing && (raises || raises === null && !more && !busy) && (
        <div className="dt-raise" aria-busy={!!busy} style={busyStyle}>
          <RaiseList raises={raises} by={by} byId={byId} roster={roster} excluded={week.excluded || []} island={week.island} onOpen={onOpen} boostKind={boostKind} onBoost={setBoostKind} have={week.have || {}} onHave={have => change({have})} onDone={onDone}/>
        </div>
      )}
      </div>
    </div>
  );
}

// ── Dishes ───────────────────────────────────────────────────────────────────
// Every dish in the game with the best team for it from their Box (DreamTeam.dishTeams), for the week set in Dream Team.
// {of, dishes, partial}, null until something is known, or false when it can't be worked out.
const dishTeamsKnown = new Map(); // while the app is open: going to a Pokémon and back doesn't work them out again
function useDishTeams(roster, week, meal, wait) {
  const event = window.SleepEvents.joinBonus(weekEvents(week.island).here.filter(e => !eventOff(week, e.id)));
  // Without an island yet, no berry is a favorite
  const ask = JSON.stringify({island: GAME.islands[week.island] ? week.island : "Greengrass Isle", meal, berries: GAME.islands[week.island] ? week.berries : [], bonus: week.bonus, pot: week.pot || EMPTY_WEEK.pot,
    excluded: week.excluded, recipeLevel: week.recipeLevel, recipeLevels: week.recipeLevels, camp: campOn(week), event});
  const key = React.useMemo(() => roster.length ? window.Sync.hash(ask + JSON.stringify(roster)) : "", [ask, roster]);
  const [answer, setAnswer] = useState(null);
  const now = dishTeamsKnown.get(key) || (answer?.key === key ? answer : null);
  useEffect(() => {
    if (!key || wait || dishTeamsKnown.has(key)) return;
    const worker = new Worker("./dreamteam-worker.js");
    worker.onmessage = ({data}) => {
      const next = {key, partial: data.partial, ...(data.error ? {error: true} : data.found)};
      if (!data.partial) { worker.terminate(); if (!data.error) dishTeamsKnown.set(key, next); }
      setAnswer(next);
    };
    worker.onerror = () => setAnswer({key, error: true});
    worker.postMessage({game: GAME});
    worker.postMessage({dishTeams: true, roster, week: JSON.parse(ask)});
    return () => stopWorker(worker);
  }, [key]);
  return now?.error ? false : now;
}

const dishGroup = (d, room) => d.times >= 0.95 ? "daily" : d.times >= 0.1 ? "sometimes" : d.size > room ? "big" : "short";
const dishMemory = {meal: "", open: "", text: "", fits: true}; // kept while going to a Pokémon and back

function DishesView({roster, onBack, onGoAdd, onOpen, onChangeWeek}) {
  const [week] = useWeek(), [meal, setMeal] = useState(dishMemory.meal || week.meal || "curry"), [open, setOpen] = useState(dishMemory.open);
  const [text, setText] = useState(dishMemory.text), [fits, setFits] = useState(dishMemory.fits), wide = useWide();
  const found = useDishTeams(roster, week, meal), byId = new Map(roster.map(p => [p.id, p])), room = potToday({...week, pot: week.pot || EMPTY_WEEK.pot}, false);
  const toggle = dish => { dishMemory.open = dish === open && !wide ? "" : dish; setOpen(dishMemory.open); };
  if (roster.length === 0) return (
    <div className="narrow">
      <PageHead art={VIEWS.DISHES} title="Dishes" onBack={onBack}/>
      <Empty action="Add Pokémon" onAction={onGoAdd}>Add the Pokémon you have in the game, then see here the best team for each dish.</Empty>
    </div>
  );
  const dishes = found ? found.dishes : [], by = withArea(week, week.island);
  // The strongest first. Only those that fit the pot, unless they ask for all
  const said = d => [d.dish, ...d.needs.map(n => n.name)].join(" ").toLowerCase(), words = text.trim().toLowerCase();
  const list = dishes.filter(d => (!fits || d.size <= room) && said(d).includes(words)).sort((a, b) => b.strong - a.strong), big = dishes.filter(d => d.size > room).length;
  const shown = list.find(d => d.dish === open) || (wide ? list[0] : null);
  const events = weekEvents(week.island).here.filter(e => !eventOff(week, e.id)).map(e => e.name);
  return (
    <div className="narrow dishes-page">
      <PageHead art={VIEWS.DISHES} title="Dishes" onBack={onBack}>The best team from your Box for each dish</PageHead>
      <div className="chips seg" role="group" aria-label="Kind of dish">
        {Object.entries(DISH_TYPE_TO_KEY).map(([label, key]) => <button key={key} className="chip" aria-pressed={meal===key} onClick={()=>{ dishMemory.meal = key; setMeal(key); }}>{label}</button>)}
      </div>
      <p className="hint" style={{fontSize:14,margin:"0 2px 12px"}}>{[week.island || "No island chosen", `pot: ${room}${campOn(week) ? ", with the ticket" : ""}`, `recipes: Lv. ${week.recipeLevel || window.DreamTeam.USUAL_LEVEL}`, ...events].join(" · ")}. <button className="link" onClick={onChangeWeek}>Change them</button></p>
      <div className="box-find">
        <input type="search" value={text} onChange={e=>{ dishMemory.text = e.target.value; setText(e.target.value); }} aria-label="Search dishes" placeholder="Dish or ingredient" style={{flex:1,minWidth:0}}/>
        <button className="chip" style={{flex:"0 0 auto"}} aria-pressed={fits} onClick={()=>{ dishMemory.fits = !fits; setFits(!fits); }}><Icon name={fits ? "check-fat" : "cooking-pot"} size={16}/> Fits my pot</button>
      </div>
      {found === false && <div className="card" role="alert">The teams couldn't be worked out. Reload the app and try again.</div>}
      {found !== false && (!found || found.partial) ? <p role="status" className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>Finding the team for each dish{found ? `: ${dishes.length} of ${found.of}` : ""}…</p>
        : found && <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{list.length ? `${countText(list.length, "dish").replace("dishs", "dishes")}, the strongest first.` : "No dish matches."}{fits && big > 0 ? ` ${big} more need a bigger pot.` : ""}</p>}
      <div className="dish-cols">
        <ul className="dish-list">{list.map(d => <DishRow key={d.dish} dish={d} by={by} group={dishGroup(d, room)} room={room} byId={byId} on={shown === d} wide={wide} onToggle={()=>toggle(d.dish)} onOpen={onOpen}/>)}</ul>
        {wide && shown && <section className="card dish-side" aria-label={shown.dish}><div className="dish-row-top"><DishPicture name={shown.dish} size={84}/><h2 className="card-title" style={{marginBottom:0}}>{shown.dish}</h2></div><DishMore dish={shown} by={by} room={room} byId={byId} onOpen={onOpen}/></section>}
      </div>
      {dishes.length > 0 && <p className="hint" style={{margin:"18px 2px 0",fontSize:14,lineHeight:1.5}}>Estimates for Monday to Saturday with a full night's sleep, if the team cooks only that dish. Ingredients already in your bag aren't counted.</p>}
    </div>
  );
}

function DishRow({dish: d, by, group, room, byId, on, wide, onToggle, onOpen}) {
  const members = d.members.filter(m => byId.has(m.id)), missing = d.needs.filter(n => n.found < 0.5).map(n => n.name);
  const often = group === "big" ? `Needs a pot of ${d.size}` : group === "short" ? (missing.length ? `Nobody finds ${window.SleepEvents.listed(missing)}` : "Less than one a week")
    : howOften(d.times).replace(/^./, c => c.toUpperCase());
  return (
    <li className="island-row dish-row" data-on={on || undefined}>
      <button aria-expanded={on} onClick={onToggle}>
        <span className="dish-row-top">
          <DishPicture name={d.dish} size={72}/>
          <span style={{flex:1,minWidth:0}}>
            <b style={{display:"block",lineHeight:1.25}}>{d.dish}</b>
            <span className="dish-often" data-group={group}><Icon name="barbell" size={15}/><b>{shortNumber(d.strong)}</b> · {often}</span>
            <span className="dish-needs">{d.needs.map(n => <span key={n.name}><IngredientIcon name={n.name} size={20}/><span className="sr-only">{n.name} </span>{n.need}</span>)}</span>
          </span>
          <Icon name={wide ? "caret-right" : on ? "caret-up" : "caret-down"} size={14}/>
        </span>
        <TeamFaces members={members} byId={byId} size={46}/>
      </button>
      {on && !wide && <DishMore dish={d} by={by} room={room} byId={byId} onOpen={onOpen}/>}
    </li>
  );
}
// What an open dish says: its recipe, and what each of the five brings
function DishMore({dish: d, by, room, byId, onOpen}) {
  const members = d.members.filter(m => byId.has(m.id)), least = Math.min(...d.needs.map(n => n.found / n.need));
  return (
        <div className="island-more">
          <p style={{fontSize:14}}><b>{shortNumber(d.strong)}</b> strength at Lv. {d.level} · {d.size} ingredients{d.needsPotSkill ? `. Your pot holds ${room}, so it only fits when a skill makes it bigger.` : ""}</p>
          <div>
            <div className="dish-found dish-found-head"><span>Recipe</span><span>This team finds</span></div>
            {d.needs.map(n => (
              <div key={n.name} className="dish-found">
                <IngredientIcon name={n.name} size={26}/>
                <span style={{flex:1,minWidth:0}}><b>{n.need}</b> {n.name}{least < 2.95 && n.found / n.need === least && n.found >= 0.5 && <span className="hint" style={{fontSize:14}}> · runs out first</span>}</span>
                <span className="hint" style={{fontSize:14,whiteSpace:"nowrap"}}>{shortNumber(n.found)} a day</span>
              </div>
            ))}
          </div>
          <ul className="dish-members">
            {members.map(m => { const p = byId.get(m.id); return (
              <li key={m.id}>
                <button onClick={()=>onOpen(p.id)} aria-label={`Open ${p.name}`}><PokemonSprite species={p.species} size={42} isShiny={p.isShiny}/><span style={{flex:1,minWidth:0,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={p}/></span><Icon name="caret-right" size={14}/></button>
                <Brings member={timesArea(by, m)} pokemon={p}/>
              </li>
            ); })}
          </ul>
        </div>
  );
}

// ── Island plan ──────────────────────────────────────────────────────────────
// How strong their best team is on every island whose favorites don't change, and who to evolve and raise next.
const BUILDS_SHOWN = 6, HERE_SHOWN = 3, DISH_WORDS = {curry: "curries", salad: "salads", dessert: "desserts"};
let planIsland = ""; // the island open in the list, kept while going to a Pokémon and back
function IslandPlanView({roster, onBack, onGoAdd, onOpen}) {
  const plan = useIslandPlan(roster), [week, save] = useWeek(), today = window.SleepEvents.gameDay();
  const now = useEventIslands(null, today, roster, week);
  const events = window.SleepEvents.weekEvents(today).map(e => e.name).join(" and ");
  const [open, setOpen] = useState(planIsland), [all, setAll] = useState(false), [most, setMost] = useState(false);
  const choose = island => { planIsland = island === open ? "" : island; setOpen(planIsland); setAll(false); };
  const byId = new Map(roster.map(p => [p.id, p]));
  // This week's own number, for its island: the same as the Dream Team's strongest team and the Board
  const boost = window.SleepEvents.candyBoost(today), raises = useRaises(roster, week, open !== week.island || !now || now.partial, boost?.on ? boostPlan(boost.kind, today) : undefined);
  if (roster.length < 5) return (
    <div className="narrow">
      <PageHead art={VIEWS.PLAN} title="Island plan" onBack={onBack}/>
      <Empty action="Add Pokémon" onAction={onGoAdd}>Add at least five Pokémon, then see here how strong your team is on each island and who to build next.</Empty>
    </div>
  );
  // The number is the island's strength this week (useEventIslands); who to build looks at the long run, without events
  const bonusOf = i => areaOf(week, i), daily = i => i.total * withArea(week, i.island);
  const allTyped = now ? now.islands.every(i => bonusOf(i.island) !== null) : false;
  const names = Object.keys(GAME.islands).filter(inPlan), off = Object.keys(GAME.islands).filter(i => !inPlan(i)), untyped = names.filter(i => bonusOf(i) === null).length, [tableOpen] = useState(untyped > 0);
  // Until all are known they stay in the game's order, without numbers, so the list doesn't move under the finger
  const working = now !== false && (!now || now.islands.length < now.of);
  const islands = working ? names.map(island => ({island, total: 0, team: []})) : now ? [...now.islands].sort((a, b) => allTyped ? daily(b) - daily(a) : b.total - a.total) : []; // by the column they can be compared on
  const usual = plan ? plan.islands : [];
  const share = (b, i) => b.gains[i.island] / i.total;
  const here = usual.find(i => i.island === open);
  const known = !plan || !plan.builds ? [] : plan.builds.filter(b => byId.has(b.id)), builds = [...known].sort((a, b) => b.share - a.share);
  const hereBuilds = here ? known.filter(b => share(b, here) >= 0.01).sort((a, b) => share(b, here) - share(a, here)) : [];
  const shown = builds.slice(0, most ? undefined : BUILDS_SHOWN);
  return (
    <div className="narrow work">
      <PageHead art={VIEWS.PLAN} title="Island plan" onBack={onBack}>Your best team on each island, and who to build next</PageHead>
      {(plan === false || now === false) && <div className="card" role="alert">The plan couldn't be worked out. Reload the app and try again.</div>}
      <div className="work-cols"><div>
      {now !== false && <details className="card area-table" open={tableOpen}>
        <summary><span><b>Your area bonuses</b><small>{untyped ? `${untyped} still missing. The game shows it on each island's map.` : "All typed. Change one when it goes up."}</small></span><Icon name="caret-down" size={14}/></summary>
        <div>{names.map(i => <label key={i}><IslandPicture name={i} size={34}/><span>{i}</span><BonusInput island={i} week={week} onSave={save}/><span>%</span></label>)}</div>
      </details>}
      {now !== false && <h2 className="bar">Your islands</h2>}
      {now !== false && working && <p role="status" className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>Working out your team on each island…</p>}
      {now !== false && <React.Fragment>
        {!working && <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{allTyped ? "In order of strength with your bonus." : "In order of strength without the bonus, until you've typed the bonus of every island."}</p>}
        <div className="island-cols" aria-hidden="true"><span><Icon name="barbell" size={16}/> Strength a day</span><span data-by={!allTyped || undefined}>No bonus</span><span data-by={allTyped || undefined}>Your bonus</span></div>
      </React.Fragment>}
      <ul style={listStyle}>
        {islands.map(i => {
          const on = i.island === open, bonus = bonusOf(i.island), known = bonus !== null;
          return (
            <li key={i.island} className="island-row" data-on={on || undefined}>
              <button aria-expanded={on} disabled={working} onClick={()=>choose(i.island)}>
                <IslandPicture name={i.island} size={44}/>
                <span style={{flex:1,minWidth:0}}>
                  <b style={{display:"block",lineHeight:1.25}}>{i.island}</b>
                  <span style={{display:"flex",gap:4,marginTop:2}}>{GAME.islands[i.island].berries.map(b => <BerryIcon key={b} name={b} size={18}/>)}</span>
                </span>
                <span className="island-number" data-by={!allTyped || undefined}><span className="sr-only">Without the bonus: </span>{working ? "…" : roughly(i.total)}</span>
                <span className="island-number" data-by={allTyped || undefined}><span className="sr-only">With your bonus: </span>{working ? "…" : known ? roughly(daily(i)) : "–"}{known && <small>+{bonus}%</small>}</span>
                <Icon name={on ? "caret-up" : "caret-down"} size={14}/>
              </button>
              {on && (
                <div className="island-more">
                  <TeamFaces members={i.team.map(id => ({id}))} byId={byId} size={42}/>
                  <StrengthParts {...i} bonus={bonus} eventName={events}/>
                  {i.island === week.island && raises && <p className="island-week"><span>This week, with {DISH_WORDS[week.meal]}</span><StrengthADay n={raises.total * withArea(week, week.island)}/></p>}
                  {known && <p style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,fontSize:14}}><span>In a whole week</span><span className="power-rank" style={{fontWeight:800}}>{roughly(daily(i) * 7)}<Rank island={i.island} power={daily(i) * 7}/></span></p>}
                  {!known && <p className="hint" style={{fontSize:13}}>Type its area bonus above to count it and see the rank you'd reach in a week.</p>}
                  {here && plan.builds && <React.Fragment>
                    <h3 style={{marginTop:6,fontSize:16}}>Who to build for it</h3>
                    {hereBuilds.length ? <ul style={listStyle}>{hereBuilds.slice(0, all ? undefined : HERE_SHOWN).map(b => <BuildRow key={b.id} build={b} pokemon={byId.get(b.id)} islands={[here]} share={share} have={week.have || {}} onOpen={onOpen}/>)}</ul>
                      : <p className="hint" style={{fontSize:14}}>Nobody would add much to your best team here by evolving or reaching Lv. 60.</p>}
                    {!all && hereBuilds.length > HERE_SHOWN && <button className="btn quiet wide" onClick={()=>setAll(true)}>Show {hereBuilds.length - HERE_SHOWN} more</button>}
                  </React.Fragment>}
                </div>
              )}
            </li>
          );
        })}
        <li className="island-row island-off"><div>
          <IslandPicture name={off[0]} size={44}/>
          <span><b>{window.SleepEvents.listed(off)}</b><small>Their favorite berries change every week, so they can't be compared. Choose one in Dream Team to see your strength there.</small></span>
        </div></li>
      </ul>
      </div><div>
      {plan && plan.islands.length === plan.of && (
        <React.Fragment>
          <h2 className="bar">Who to build</h2>
          {plan.partial && <p role="status" className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{plan.builds ? "Taking a closer look. The numbers may change a little…" : "Looking for who to build…"}</p>}
          {plan.builds && <p className="hint" style={{fontSize:14,margin:"0 2px 10px"}}>{builds.length ? "What each would add to your best teams once evolved and at Lv. 60. The most over all your islands goes first. Tap an island to see only its own." : "Nobody would add much to your best teams by evolving or reaching Lv. 60."}</p>}
          <ul style={listStyle}>
            {shown.map(b => <BuildRow key={b.id} build={b} pokemon={byId.get(b.id)} islands={usual} share={share} have={week.have || {}} onOpen={onOpen}/>)}
          </ul>
          {builds.length > shown.length && <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>setMost(true)}>Show {builds.length - shown.length} more</button>}
        </React.Fragment>
      )}
      </div></div>
      <p className="hint" style={{margin:"18px 2px 0",fontSize:14}}>Estimates: the average of curries, salads and desserts, with your pot and recipe levels from Dream Team{events ? `, and ${events}` : ""}. Who to build doesn't count events.</p>
    </div>
  );
}
function BuildRow({build: b, pokemon: p, islands, share, have, onOpen}) {
  const candies = b.candy + b.evolve, line = window.Formulas.candyOf(p.species), mine = have.candy?.[line];
  const helps = islands.filter(i => share(b, i) >= 0.01).sort((x, y) => share(b, y) - share(b, x)).map(i => ({island: i.island, plus: `+${Math.round(share(b, i) * 100)}%`}));
  return (
    <li>
      <button className="seed" onClick={()=>onOpen(p.id)}>
        <PokemonSprite species={p.species} size={46} isShiny={p.isShiny}/>
        <span style={{flex:1,minWidth:0}}>
          <span style={{display:"block",fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={p}/></span>
          <span style={{display:"block",fontSize:14,fontWeight:700}}>{[b.into !== p.species && `Evolve into ${b.into}`, b.to > p.level && `raise to Lv. ${b.to}`].filter(Boolean).join(" and ").replace(/^./, c => c.toUpperCase())}</span>
          <span className="helps">{helps.map(h => <span key={h.island}><IslandPicture name={h.island} size={24} named/>{h.plus}</span>)}</span>
          <span className="costs"><span><Icon name="candy" size={15}/><span className="sr-only">Candies: </span>{shortNumber(candies)}{b.evolve > 0 ? ` (${b.evolve} to evolve)` : ""}</span><span><Icon name="diamond" size={15}/><span className="sr-only">Dream Shards: </span>{shortNumber(b.shards)}</span>{b.needs.map(n => <span key={n}>+ {n}</span>)}{mine >= 0 && <span>You have {shortNumber(mine)} candies</span>}</span>
        </span>
        <Icon name="caret-right" size={14}/>
      </button>
    </li>
  );
}

// ── Who can go ───────────────────────────────────────────────────────────────
// Pokémon that another of theirs can replace (Formulas.canGo). Nothing is removed from here.
const GO_SHOWN = 10;
function WhoCanGoView({roster, onBack, onOpen, onCompare, notify}) {
  const plan = useIslandPlan(roster), [week, save] = useWeek(), [count, setCount] = useState(GO_SHOWN);
  const small = roster.length < 5, checked = small || plan && !plan.partial, keep = (week.keep || []).filter(id => roster.some(p => p.id === id));
  const found = React.useMemo(() => {
    if (!checked) return null;
    const used = [...keep, ...(week.nap || []).map(s => s.id), ...Object.values(week.kept || {}).flat(), ...(week.mine || []), ...(store.json(TEAM_KEY)?.members || []).map(m => m.id), ...keptRaises().flatMap(r => [...(r.team || []), ...(r.steps || []).map(s => s.id)]),
      ...(small ? [] : [...plan.islands.flatMap(i => Object.values(i.teams).flat()), ...plan.builds.map(b => b.id)])];
    return window.Formulas.canGo(roster, new Set(used));
  }, [roster, checked, plan, week]);
  const list = found ? found.list : [];
  return (
    <div className="narrow work">
      <PageHead art={VIEWS.GO} title="Who can go" onBack={onBack}>Another of yours does their job better</PageHead>
      <details className="rules">
        <summary>How they're chosen</summary>
        <ul>
          <li><b>Another of the same line is better.</b> At least the same level, more or equal Power at Lv. 60, and nothing lost in its specialty or its team Sub Skills.</li>
          <li><b>Some never show.</b> Shinies, legendaries, event Pokémon, anyone on your teams or worth building on any island, and the ones you keep.</li>
          <li><b>Look before letting one go.</b> It can be a little behind in the rest, and the game can't bring it back.{found && found.unknown > 0 ? ` ${found.unknown} with missing details ${found.unknown > 1 ? "aren't" : "isn't"} counted.` : ""}</li>
        </ul>
      </details>
      {!small && plan === false && <div className="card" role="alert">Your teams couldn't be checked, so nobody is suggested. Reload the app and try again.</div>}
      {!checked && plan !== false && <p role="status" className="hint" style={{textAlign:"center",fontSize:14}}>Checking your teams on every island first…</p>}
      {found && list.length === 0 && <Empty title="Nobody to let go">Everyone in your Box has something the others don't.</Empty>}
      {list.length > 0 && <h2 className="bar">{list.length} Pokémon</h2>}
      <ul className="go-list">
        {list.slice(0, count).map(({pokemon: p, better, more}) => (
          <li key={p.id} className="go">
            <details>
              <summary>
                <PokemonSprite species={p.species} size={60}/>
                <span style={{flex:1,minWidth:0}}>
                  <b style={{display:"block",fontSize:17,fontWeight:800,overflowWrap:"anywhere"}}><NameLv p={p}/></b>
                  <span className="go-better"><PokemonSprite species={better.species} size={34} isShiny={better.isShiny}/><span>Better: <b><NameLv p={better}/></b><small>{more >= 0.005 ? `${Math.round(more * 100)}% more Power at Lv. 60 with today's Main Skill` : "The same Power at Lv. 60"}</small></span></span>
                </span>
                <Icon name="caret-down" size={14}/>
              </summary>
              <div>
                <ScreenLink className="btn quiet small" to={VIEWS.ROSTER} onGo={()=>onOpen(p.id)}>See {p.name}</ScreenLink>
                <ScreenLink className="btn quiet small" to={VIEWS.ROSTER} onGo={()=>onOpen(better.id)}>See the better one, Lv. {better.level}</ScreenLink>
                <button className="btn quiet small" aria-label={`Keep ${p.name}`} onClick={()=>{ const before = keep; save({keep: [...keep, p.id]}); notify(`${p.name} stays: it won't show here again`, () => save({keep: before})); }}><Icon name="lock" size={16}/> Keep it</button>
              </div>
            </details>
            <button className="btn quiet wide small" aria-label={`Compare ${p.name} with ${better.name}`} onClick={()=>onCompare([p, better])}><Icon name="poke-compare" size={18}/> Compare the two</button>
          </li>
        ))}
      </ul>
      {list.length > count && <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>setCount(c => c + GO_SHOWN)}>Show more ({list.length - count} left)</button>}
      {keep.length > 0 && (
        <section aria-label="Kept" style={{marginTop:18}}>
          <h2 className="bar">You're keeping</h2>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            {keep.map(id => { const p = roster.find(p => p.id === id); return <button key={id} className="chip" style={{flex:"0 0 auto"}} aria-label={`Stop keeping ${p.name}`} onClick={()=>save({keep: keep.filter(x => x !== id)})}>{p.name} <Icon name="x-circle" size={16}/></button>; })}
          </div>
        </section>
      )}
    </div>
  );
}

// ── Weekly Results Board ─────────────────────────────────────────────────────
// Replaces the manual log Omar/Luis/Jeriel have kept by hand since Aug 2024. Own
// localStorage key + its own export/import JSON, same pattern as the roster - each
// device keeps a copy, one person is the scribe (no backend, individual-use decision).
// Players come from the shared Board when someone in the group signs in, never from this file
const EMPTY_BOARD = { players: [], weeks: [], shinyLog: [], shinyBaseCounts: {} };
const EMPTY_WEEK_FORM = { dateLabel: "", year: "", island: "", winners: [], dishType: "", winnerRP: "", closenessMargin: "", note: "" };
const EMPTY_SHINY_FORM = { player: "", species: "", date: "", note: "" };

function weekPoints(week, player) {
  if (!week.winners.includes(player)) return 0;
  return 1 / week.winners.length; // ties split evenly (2-way tie = 0.5 each)
}

function computeStandings(board) {
  return board.players.map(player => {
    const points = board.weeks.reduce((s,w) => s + weekPoints(w, player), 0);
    const wins = board.weeks.filter(w => w.winners.includes(player)).length;
    return { player, points: Math.round(points * 10) / 10, wins };
  }).sort((a,b) => b.points - a.points);
}

// Streaks are computed over weeks in the order they were entered (oldest first is
// assumed to be index 0, matching how the "add week" form appends to the end).
function computeStreaks(board, player) {
  let current = 0, best = 0, running = 0;
  board.weeks.forEach(w => {
    if (w.winners.includes(player)) { running++; best = Math.max(best, running); }
    else running = 0;
  });
  current = running;
  return { current, best };
}

function computeDishCounts(board) {
  const counts = {};
  board.weeks.forEach(w => { if (w.dishType) counts[w.dishType] = (counts[w.dishType]||0) + 1; });
  return counts;
}

function BoardBar({label, value, max, color}) {
  return (
    <div style={{marginBottom:8}}>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:3}}>
        <span style={{fontSize:13,color:"var(--text-secondary)"}}>{label}</span>
        <span style={{fontSize:13,color,fontWeight:700}}>{value}</span>
      </div>
      <div style={{height:8,background:"var(--surface-alt)",borderRadius:4}}>
        <div style={{height:"100%",width:`${max>0?Math.min(100,(value/max)*100):0}%`,background:color,borderRadius:4}}/>
      </div>
    </div>
  );
}

function WeekEntryForm({board, onAdd}) {
  const [form, setForm] = useState(EMPTY_WEEK_FORM);
  function set(k,v){ setForm(prev=>({...prev,[k]:v})); }
  function toggleWinner(p) {
    set("winners", form.winners.includes(p) ? form.winners.filter(w=>w!==p) : [...form.winners, p]);
  }
  const valid = form.dateLabel.trim() && form.island && form.winners.length > 0;
  function handleAdd() {
    if (!valid) return;
    if (onAdd({...form, id: makeId("week"), year: parseInt(form.year) || window.Sync.seasonFor(form.dateLabel), winnerRP: form.winnerRP ? parseInt(form.winnerRP) : undefined}))
      setForm(EMPTY_WEEK_FORM);
  }
  return (
    <div style={{paddingTop:8}}>
      <div style={{display:"flex",gap:10}}>
        <div className="field" style={{flex:2}}>
          <label htmlFor="week-label">Week</label>
          <input id="week-label" value={form.dateLabel} placeholder="e.g. Jul 1 - Jul 7"
            onChange={e=>set("dateLabel", e.target.value)}/>
        </div>
        <div className="field" style={{flex:1}}>
          <label htmlFor="week-year">Season</label>
          <input id="week-year" type="number" inputMode="numeric" value={form.year} placeholder={String(window.Sync.seasonNow())}
            onChange={e=>set("year", e.target.value)}/>
        </div>
      </div>
      <div className="field">
        <label htmlFor="week-island">Island</label>
        <select id="week-island" value={form.island} onChange={e=>set("island", e.target.value)}>
          <option value="">Choose</option>
          {Object.keys(GAME.islands).map(i => <option key={i} value={i}>{i}</option>)}
          <option value="Mix">Mix</option>
        </select>
      </div>
      <div className="field">
        <label id="week-winners">Winner (tap all who tied)</label>
        <div role="group" aria-labelledby="week-winners" style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {board.players.map(p => (
            <button key={p} className="chip" style={{flex:"0 0 auto"}} aria-pressed={form.winners.includes(p)} onClick={()=>toggleWinner(p)}>{p}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="week-dish">Dish type</label>
        <select id="week-dish" value={form.dishType} onChange={e=>set("dishType", e.target.value)}>
          <option value="">Choose</option>
          {Object.keys(DISH_TYPE_TO_KEY).map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="week-power">Winner's Drowsy Power</label>
        <input id="week-power" type="number" inputMode="numeric" value={form.winnerRP} placeholder="optional"
          onChange={e=>set("winnerRP", e.target.value)}/>
      </div>
      <div className="field">
        <label htmlFor="week-margin">Margin</label>
        <input id="week-margin" value={form.closenessMargin} placeholder="optional, e.g. won by 3.2M"
          onChange={e=>set("closenessMargin", e.target.value)}/>
      </div>
      <div className="field">
        <label htmlFor="week-note">Note</label>
        <input id="week-note" value={form.note} placeholder="optional"
          onChange={e=>set("note", e.target.value)}/>
      </div>
      <button className="btn wide" onClick={handleAdd} disabled={!valid}><Icon name="medal" size={18}/> Log week</button>
    </div>
  );
}

// What the game's name for a Pokémon and all its line comes down to: Vaporeon and Eevee are the same
function lineOf(species) {
  let name = species;
  if (!GAME.species[name]) name = Object.keys(GAME.species).find(n => plainText(n) === plainText(species).trim()) || name;
  while (GAME.species[name]?.evolvesFrom) name = GAME.species[name].evolvesFrom;
  return plainText(name).trim();
}
// What tells one Pokémon from another of its species, whatever its level: nature and the five sub skills in order.
// Shortened, because the group's log keeps it. Null when any is missing: then it proves nothing.
function markOf(p) {
  const subs = SLOT_LEVELS.map(lv => p.subskills?.[lv]?.name).filter(Boolean);
  if (!p.nature || subs.length < SLOT_LEVELS.length) return null;
  let h = 5381n;
  for (const c of [lineOf(p.species), p.nature, ...subs].join("|")) h = (h * 33n ^ BigInt(c.codePointAt(0))) & 0xffffffffffffn;
  return h.toString(36);
}
// Shinies that are in the Box twice: the same mark and the same RP
const shinyTwins = roster => {
  const seen = new Set(), key = p => markOf(p) && `${markOf(p)} ${+p.rp || ""}`;
  return [...new Set(roster.filter(p => p.isShiny && key(p) && (seen.has(key(p)) || !seen.add(key(p)))).map(p => p.species))];
};
// Where this person's log and their Box don't agree: what to add and what to take out, all with one button
function LogAndBox({match, twins, before, onTidy}) {
  const {missing, extra} = match;
  const [out, setOut] = useState([]); // Pokémon left out of the log, by id
  const [picks, setPicks] = useState({}); // entries tapped: whether to take them out. Likely repeats start marked.
  const goes = x => picks[x.entry.id] ?? x.repeat;
  const add = missing.filter(p => !out.includes(p.id)), drop = extra.filter(goes).map(x => x.entry);
  const does = [add.length && `Add ${add.length}`, drop.length && `Take out ${drop.length}`].filter(Boolean).join(" · ") || "Leave it like this";
  return (
    <section className="card log-and-box" style={{marginBottom:16}}>
      <h2 className="card-title" style={{marginBottom:2}}>Your log and your Box</h2>
      <p className="hint" style={{fontSize:14,marginBottom:10}}>{match.logged + before} in your log, {match.inBox} shiny in your Box.</p>
      {twins.length > 0 && <p className="hint" style={{fontSize:14,marginBottom:10}}>{window.SleepEvents.listed(twins)} {twins.length > 1 ? "are" : "is"} in your Box twice, with the same nature, sub skills and RP. Remove the extra one from your Box first.</p>}
      {missing.length > 0 && <>
        <h3>In your Box, not in your log</h3>
        <p className="hint">Marked ones go into the log{before > 0 ? ", and come out of your count from before the log" : ""}.</p>
        <div className="shiny-grid">
          {missing.map(p => (
            <button key={p.id} className="shiny-tile" aria-pressed={!out.includes(p.id)} onClick={()=>setOut(l => l.includes(p.id) ? l.filter(x => x !== p.id) : [...l, p.id])}>
              <PokemonSprite species={p.species} size={48} isShiny/><span>{p.species}</span><span className="hint">{p.rp ? `${(+p.rp).toLocaleString("en-US")} RP` : `Lv. ${p.level}`}</span>
            </button>
          ))}
        </div>
      </>}
      {extra.length > 0 && <>
        <h3>In your log, not in your Box</h3>
        <p className="hint">Marked ones come out of the log. The ones marked now look like repeats: every one of that Pokémon in your Box already has its place.</p>
        <div className="shiny-grid">
          {extra.map(x => (
            <button key={x.entry.id} className="shiny-tile leaves" aria-pressed={goes(x)} onClick={()=>setPicks(l => ({...l, [x.entry.id]: !goes(x)}))}>
              <PokemonSprite species={x.entry.species} size={48} isShiny/><span>{x.entry.species}</span><span className="hint">{x.entry.date ? shortDate(x.entry.date) : "No date"}</span>
            </button>
          ))}
        </div>
      </>}
      {(missing.length > 0 || extra.length > 0) && <button className="btn wide" style={{marginTop:12}} onClick={()=>onTidy(match, {add, skip: missing.filter(p => out.includes(p.id)), drop, keep: extra.filter(x => !goes(x)).map(x => x.entry)})}>
        <Icon name="sparkle" size={18}/> {does}</button>}
    </section>
  );
}
// Shinies that have the day they were logged: their player taps the ones found that day, and the rest stay without a date
function ShinyDates({entries, onConfirm}) {
  const [found, setFound] = useState([]);
  const flip = id => setFound(l => l.includes(id) ? l.filter(x => x !== id) : [...l, id]);
  const yes = entries.filter(s => found.includes(s.id)).length, no = entries.length - yes;
  return (
    <section className="card shiny-dates" style={{marginBottom:16}}>
      <h2 className="card-title" style={{marginBottom:2}}>Which ones did you find that day?</h2>
      <p className="hint" style={{fontSize:14,marginBottom:10}}>These have the day they went into the log, not always the day you found them. Tap the ones with the right date. The rest stay in your log without one.</p>
      <div className="shiny-grid">
        {[...entries].sort((a, b) => b.date.localeCompare(a.date)).map(s => (
          <button key={s.id} className="shiny-tile" aria-pressed={found.includes(s.id)} onClick={()=>flip(s.id)}>
            <PokemonSprite species={s.species} size={48} isShiny/><span>{s.species}</span><span className="hint">{shortDate(s.date)}</span>
          </button>
        ))}
      </div>
      <button className="btn wide" style={{marginTop:12}} onClick={()=>onConfirm(entries.map(s => s.id), found)}>
        <Icon name="check-circle" size={18}/> {!yes ? "None of them" : !no ? "All of them" : `${yes} right · ${no} without a date`}</button>
    </section>
  );
}
// By hand: for whoever doesn't keep their Box here
function ShinyLogForm({board, me, onAdd}) {
  const empty = () => ({...EMPTY_SHINY_FORM, player: me || "", date: window.Sync.boardDay(new Date())});
  const [form, setForm] = useState(empty);
  function set(k,v){ setForm(prev=>({...prev,[k]:v})); }
  const valid = form.player && form.species;
  function handleAdd() {
    if (!valid) return;
    onAdd({...form, id: makeId("shiny")});
    setForm({...empty(), player: form.player});
  }
  return (
    <details className="card fold" style={{marginTop:16}}>
      <summary>Log a shiny by hand</summary>
      <div style={{paddingTop:8}}>
        <div className="field">
          <label id="shiny-who">Who found it</label>
          <div role="group" aria-labelledby="shiny-who" style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {board.players.map(p => (
              <button key={p} className="chip" style={{flex:"0 0 auto"}} aria-pressed={form.player===p} onClick={()=>set("player", p)}>{p}</button>
            ))}
          </div>
        </div>
        <SpeciesInput id="shiny-species" value={form.species} onSelect={v=>set("species", v)}/>
        <div className="field">
          <label htmlFor="shiny-date">Date</label>
          <input id="shiny-date" type="date" value={form.date} onChange={e=>set("date", e.target.value)}/>
        </div>
        <button className="btn wide" onClick={handleAdd} disabled={!valid}><Icon name="sparkle" size={18}/> Add shiny</button>
      </div>
    </details>
  );
}
// One player's shinies, folded so the lists don't fill the screen: newest first and the ones without a date last.
// Tapping one opens its date and Remove; Select several does both for many at once.
const SHINIES_SHOWN = 12;
function PlayerShinies({player, entries, before, onDate, onRemove}) {
  const [open, setOpen] = useState(null), [all, setAll] = useState(false), [many, setMany] = useState(null), [day, setDay] = useState(""); // many: ids, while selecting
  const sorted = entries.map((s, i) => [s, i]).sort(([a, i], [b, j]) => (b.date || "").localeCompare(a.date || "") || j - i).map(([s]) => s);
  const shown = all || many || sorted.length <= SHINIES_SHOWN ? sorted : sorted.slice(0, SHINIES_SHOWN);
  const one = !many && entries.find(s => s.id === open), chosen = many ? entries.filter(s => many.includes(s.id)).map(s => s.id) : [];
  const flip = id => setMany(l => l.includes(id) ? l.filter(x => x !== id) : [...l, id]);
  // Two from the Box are two different Pokémon: only one typed by hand can be a repeat
  const byHand = s => !String(s.id).startsWith("shiny_box_");
  const twice = [...new Set(entries.filter((s, i) => entries.some((x, k) => k < i && x.species === s.species && (x.date || "") === (s.date || "") && (byHand(s) || byHand(x)))).map(s => s.species))];
  const [Fold, Head] = entries.length ? ["details", "summary"] : ["section", "div"]; // nothing to open without shinies
  return (
    <Fold className="card fold player-shinies">
      <Head>
        <span className="who"><h2>{player}</h2>
          {!entries.length ? <span className="hint">No shinies logged yet</span> : before > 0 && <span className="hint">{before} before the log</span>}</span>
        <span className="latest" aria-hidden="true">{sorted.slice(0, 3).map(s => <PokemonSprite key={s.id} species={s.species} size={32} isShiny/>)}</span>
        <span className="many"><Icon name="sparkle" size={16} style={{color:"var(--gold-icon)"}}/> {entries.length + before}<span className="sr-only"> shinies</span></span>
        {entries.length > 0 && <Icon name="caret-down" size={16}/>}
      </Head>
      {twice.length > 0 && <p className="hint" style={{fontSize:14,marginBottom:10}}>{window.SleepEvents.listed(twice)} {twice.length > 1 ? "are" : "is"} here more than once with the same date, or without one. If it's a repeat, open it and remove it.</p>}
      <div className="shiny-grid">
        {shown.map(s => (
          <button key={s.id} className="shiny-tile" {...(many ? {"aria-pressed": many.includes(s.id)} : {"aria-expanded": open === s.id})} onClick={()=>many ? flip(s.id) : setOpen(o => o === s.id ? null : s.id)}>
            <PokemonSprite species={s.species} size={48} isShiny/><span>{s.species}</span><span className="hint">{s.date ? shortDate(s.date) : "No date"}</span>
          </button>
        ))}
      </div>
      {one && (
        <div className="shiny-open">
          <label>{one.species}, found on
            <input type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(one.date || "") ? one.date : ""} onChange={e=>onDate([one.id], e.target.value)}/></label>
          <RemoveButton key={one.id} className="btn danger" style={{minHeight:46,padding:"0 14px",fontSize:14}} onRemove={()=>{ setOpen(null); onRemove([one.id]); }}/>
        </div>
      )}
      {many && (
        <div className="shiny-open many-open" role="group" aria-label="Selected shinies">
          <p role="status">{chosen.length ? `${chosen.length} selected` : "Tap the ones you want"}</p>
          <label>Date for all of them
            <input type="date" value={day} onChange={e=>setDay(e.target.value)}/></label>
          <button className="btn quiet" disabled={!chosen.length || !day} onClick={()=>{ onDate(chosen, day); setMany([]); setDay(""); }}>Set date</button>
          {chosen.length > 0 && <RemoveButton key={chosen.join()} className="btn danger" onRemove={()=>{ setMany([]); onRemove(chosen); }}/>}
        </div>
      )}
      {entries.length > 1 && <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>{ setOpen(null); setMany(l => l ? null : []); }}>{many ? "Done" : "Select several"}</button>}
      {shown.length < sorted.length && <button className="btn quiet wide" style={{marginTop:10}} onClick={()=>setAll(true)}>Show {sorted.length - shown.length} more</button>}
    </Fold>
  );
}
function ShinyLog({board, me, roster, medals, unsure, onAdd, onTidy, onDate, onConfirm, onRemove}) {
  const match = React.useMemo(() => me ? window.Sync.matchLog(board, me, roster, lineOf, markOf) : null, [board, me, roster]);
  const twins = React.useMemo(() => me ? shinyTwins(roster) : [], [me, roster]);
  const count = p => board.shinyLog.filter(s => s.player === p).length + (board.shinyBaseCounts?.[p] || 0);
  const players = [...board.players].sort((a, b) => (b === me) - (a === me) || count(b) - count(a));
  return (
    <div>
      {unsure.length > 0 && <ShinyDates entries={unsure} onConfirm={onConfirm}/>}
      {match && (match.missing.length > 0 || match.extra.length > 0 || twins.length > 0) && <LogAndBox match={match} twins={twins} before={board.shinyBaseCounts?.[me] || 0} onTidy={onTidy}/>}
      {me && <p className="hint" style={{fontSize:14,margin:"0 2px 12px"}}>A shiny you add or scan into your Box goes into your log by itself.</p>}
      <div className="card-grid">
        {players.map(p => <PlayerShinies key={p} player={p} entries={board.shinyLog.filter(s => s.player === p)} before={board.shinyBaseCounts?.[p] || 0} onDate={onDate} onRemove={onRemove}/>)}
      </div>
      {board.shinyLog.length > 0 && <details className="card fold" style={{marginTop:16}}>
        <summary>Shinies by type</summary>
        <MedalTable medals={medals} rows={medals.rows.filter(r => r.kind === "shiny-type")} label="Shinies by type"/>
      </details>}
      <ShinyLogForm board={board} me={me} onAdd={onAdd}/>
    </div>
  );
}

// ── This week on the shared Board ──
// Everyone posts their Drowsy Power and sees everyone's as it comes in. The week closes Monday at
// 4 a.m., when it's written into the Board with its winner.
const powerText = n => Number(n).toLocaleString("en-US");
// "120,000 behind Ana": the distance to the next player up, nothing for who's first
function gapText(scores, name) {
  const gap = window.Sync.gapAbove(scores, name);
  return gap && `${powerText(gap.by)} behind ${gap.names.join(" and ")}`;
}
const roughly = n => powerText(Number(n.toPrecision(3)));
const dayName = id => new Date(id + "T12:00:00Z").toLocaleDateString("en-US", {weekday: "long", timeZone: "UTC"});
// What this person needs a day to win the week, if everyone keeps their pace
function chaseText(scores, name) {
  const S = window.Sync, now = new Date(), c = S.chase(scores, name, S.postingWeek(now));
  if (!c) return null;
  const since = c.from < S.boardDay(now) ? ` Counted from your last update, on ${dayName(c.from)}.` : "";
  const text = c.ahead
    ? c.need > 0 ? `To stay ahead of ${c.rival}, add about ${roughly(c.need)} strength a day until Sunday. You're adding ${roughly(c.pace)}.` : "At this pace, nobody catches you."
    : c.need <= c.pace ? `At your pace, about ${roughly(c.pace)} strength a day, you'd pass ${c.rival} by Sunday.`
    : `To pass ${c.rival}, add about ${roughly(c.need)} strength a day until Sunday. You're adding ${roughly(c.pace)}.`;
  return text + since;
}
// Where each line's name goes at its end ("at"): the ones that would touch are spread around the middle of them all, inside the
// chart. ends: [{y}], from the top down
function spreadEnds(ends, gap, top, bottom) {
  const middle = g => Math.min(bottom - (g.length - 1) * gap / 2, Math.max(top + (g.length - 1) * gap / 2, g.reduce((t, l) => t + l.y, 0) / g.length));
  const groups = [];
  for (const l of ends) {
    groups.push([l]);
    for (let n = groups.length; n > 1 && middle(groups[n - 1]) - middle(groups[n - 2]) < (groups[n - 1].length + groups[n - 2].length) * gap / 2; n--) groups.splice(n - 2, 2, [...groups[n - 2], ...groups[n - 1]]);
  }
  for (const g of groups) g.forEach((l, i) => { l.at = middle(g) + (i - (g.length - 1) / 2) * gap; });
}
const compact = n => n.toLocaleString("en-US", {notation: "compact", maximumSignificantDigits: 3});
// The week as a line for each player, and dashed where each would end on Sunday at their pace. Always the same color for the
// same person: lavender is this one, the others go in the Board's order. Day by day, under it, has the numbers.
function WeekChart({scores, week, me, order}) {
  const S = window.Sync, box = useRef(), [w, setW] = useState(0), [on, setOn] = useState(null);
  const days = S.weekDays(week), others = order.filter(n => n !== me);
  const lines = scores.filter(s => s.power > 0 && Object.values(s.days || {}).some(n => n > 0)).map(s => {
    const at = days.map((d, i) => [i + 1, (s.days || {})[d]]).filter(([, n]) => n > 0), end = at[at.length - 1][0];
    const slot = s.name === me ? 1 : 2 + others.indexOf(s.name);
    return {name: s.name, points: at, last: at[at.length - 1], to: S.hasPace(s, week) && end < 7 ? s.power + S.paceOf(s, week) * (7 - end) : null, color: slot > 4 || slot < 1 ? "var(--race)" : `var(--line-${slot})`};
  });
  const shown = lines.some(l => l.last[0] > 1);
  useEffect(() => {
    if (!box.current) return;
    const see = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    see.observe(box.current);
    return () => see.disconnect();
  }, [shown]);
  if (!shown) return null;
  const H = 200, left = 38, right = w > 460 ? 104 : 58, top = 18, bottom = 24, most = Math.max(...lines.map(l => Math.max(l.last[1], l.to || 0)));
  const unit = 10 ** Math.floor(Math.log10(most)), step = [0.5, 1, 2, 5].map(n => n * unit).find(n => most / n <= 4), max = Math.ceil(most / step) * step;
  const x = d => left + (w - left - right) * d / 7, y = n => H - bottom - (H - top - bottom) * n / max;
  const path = list => list.map(([d, n], i) => `${i ? "L" : "M"}${x(d).toFixed(1)} ${y(n).toFixed(1)}`).join("");
  // Each line ends in its player's Pokémon, with the face for their place now and, where there's room, their name. The points
  // stay as dots: with everyone almost level, a drawing on each hides the lines. Who has no drawing gets the name alone
  const face = l => !!window.DishArt.playerFace(l.name, "mid"), places = lines.map(l => 1 + lines.filter(o => o.last[1] > l.last[1]).length);
  const mineLast = [...lines].sort((a, b) => (a.name === me) - (b.name === me));
  const gap = lines.some(face) ? Math.min(34, (H - top - bottom) / lines.length) : 16, size = gap - 4;
  const ends = lines.map((l, i) => ({...l, face: face(l), mood: window.DishArt.moodOf(places[i], places), x: x(l.to ? 7 : l.last[0]), y: y(l.to || l.last[1])})).sort((a, b) => a.y - b.y);
  spreadEnds(ends, gap, top, H - bottom);
  const move = e => { const r = box.current.getBoundingClientRect(), d = Math.round((e.clientX - r.left - left) / (w - left - right) * 7); setOn(d >= 1 && d <= 7 ? d : null); };
  const said = on && lines.map(l => [l, (l.points.find(p => p[0] === on) || [])[1]]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  return (
    <figure className="week-chart">
      <figcaption>How the week is going<span><i/>so far<i data-dash/>at each one's pace</span></figcaption>
      <div ref={box} onPointerMove={move} onPointerDown={move} onPointerLeave={()=>setOn(null)}>
        {w > 0 && <svg width={w} height={H} role="img" aria-label={lines.map(l => `${l.name}: ${compact(l.last[1])}${l.to ? `, about ${compact(l.to)} by Sunday` : ""}`).join(". ")}>
          {Array.from({length: Math.round(max / step) + 1}, (_, i) => <g key={i}><line x1={left} x2={w - right} y1={y(i * step)} y2={y(i * step)} className="grid"/><text x={left - 6} y={y(i * step) + 4} textAnchor="end">{i ? compact(i * step) : "0"}</text></g>)}
          {days.map((d, i) => <text key={d} x={x(i + 1)} y={H - 6} textAnchor="middle" data-on={on === i + 1 || undefined}>{dayName(d).slice(0, w > 460 ? 3 : 1)}</text>)}
          {on && <line x1={x(on)} x2={x(on)} y1={top} y2={H - bottom} className="cross"/>}
          {mineLast.map(l => <g key={l.name} style={{color: l.color}}>
            {l.to && <path d={path([l.last, [7, l.to]])} className="pace-line"/>}
            <path d={path([[0, 0], ...l.points])} className="line"/>
            {l.points.map(([d, n]) => <circle key={d} cx={x(d)} cy={y(n)} r={d === l.last[0] || d === on ? 5 : 3}/>)}
          </g>)}
          {ends.filter(l => l.face).map(l => <path key={l.name} d={`M${l.x + 6} ${l.y}L${l.x + 15} ${l.at}`} className="lead" style={{color: l.color}}/>)}
          {ends.filter(l => !l.face || w > 460).map(l => <text key={l.name} x={l.x + (l.face ? size + 22 : 9)} y={l.at + 4} className="who" data-me={l.name === me || undefined}>{l.name.length > 7 ? l.name.slice(0, 6) + "…" : l.name}</text>)}
        </svg>}
        {w > 0 && ends.filter(l => l.face).map(l => (
          <span key={l.name} className="chart-face" style={{left: l.x + 15 + size / 2, top: l.at, width: size, height: size, color: l.color}}><PlayerFace name={l.name} mood={l.mood}/></span>))}
        {on && said.length > 0 && <div className="chart-tip" style={x(on) > w / 2 ? {right: w - x(on) + 10} : {left: x(on) + 10}}><b>{dayName(days[on - 1])}</b>{said.map(([l, n]) => <span key={l.name}><i style={{background: l.color}}/>{l.name}<b>{powerText(n)}</b></span>)}</div>}
      </div>
    </figure>
  );
}
// The season as a line for each player: their points, adding up week by week. With a single week there's nothing to compare yet
function SeasonChart({board, me}) {
  const S = window.Sync, box = useRef(), [w, setW] = useState(0), [on, setOn] = useState(null);
  const steps = S.pointsByWeek(board.weeks, board.players), shown = steps.length > 1, others = board.players.filter(n => n !== me);
  useEffect(() => {
    if (!box.current) return;
    const see = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    see.observe(box.current);
    return () => see.disconnect();
  }, [shown]);
  if (!shown) return null;
  const last = steps[steps.length - 1].points, H = 210, left = 30, right = w > 460 ? 104 : 58, top = 18, bottom = 24, most = Math.max(...Object.values(last));
  const step = [1, 2, 5, 10, 20, 50].find(n => most / n <= 5) || 100, max = Math.max(1, Math.ceil(most / step)) * step;
  const x = i => left + (w - left - right) * i / steps.length, y = n => H - bottom - (H - top - bottom) * n / max;
  const places = board.players.map(p => 1 + board.players.filter(o => last[o] > last[p]).length);
  const lines = board.players.map((name, i) => {
    const slot = name === me ? 1 : 2 + others.indexOf(name);
    return {name, points: last[name], color: slot > 4 ? "var(--race)" : `var(--line-${slot})`, face: !!window.DishArt.playerFace(name, "mid"), mood: window.DishArt.moodOf(places[i], places),
      path: `M${x(0)} ${y(0)}` + steps.map((s, k) => `L${x(k + 1).toFixed(1)} ${y(s.points[name]).toFixed(1)}`).join(""), y: y(last[name])};
  });
  const gap = lines.some(l => l.face) ? Math.min(34, (H - top - bottom) / lines.length) : 16, size = gap - 4, end = x(steps.length);
  const ends = [...lines].sort((a, b) => a.y - b.y);
  spreadEnds(ends, gap, top, H - bottom);
  // A month under its first week, where there's room
  const months = steps.map((s, i) => { const monday = S.mondayOfWeek(s.week); return monday && [monday.slice(0, 7), i]; }).filter((m, i, all) => m && m[0] !== all[i - 1]?.[0])
    .reduce((kept, m) => kept.length && x(m[1] + 1) - x(kept[kept.length - 1][1] + 1) < 34 ? kept : [...kept, m], []);
  const move = e => { const r = box.current.getBoundingClientRect(), i = Math.round((e.clientX - r.left - left) / (w - left - right) * steps.length); setOn(i >= 1 && i <= steps.length ? i : null); };
  const said = on && steps[on - 1];
  return (
    <figure className="week-chart">
      <figcaption>Points, week by week</figcaption>
      <div ref={box} onPointerMove={move} onPointerDown={move} onPointerLeave={()=>setOn(null)}>
        {w > 0 && <svg width={w} height={H} role="img" aria-label={lines.map(l => `${l.name}: ${countText(l.points, "point")}`).join(". ")}>
          {Array.from({length: Math.round(max / step) + 1}, (_, i) => <g key={i}><line x1={left} x2={end} y1={y(i * step)} y2={y(i * step)} className="grid"/><text x={left - 6} y={y(i * step) + 4} textAnchor="end">{i * step}</text></g>)}
          {months.map(([m, i]) => <text key={m} x={x(i + 1)} y={H - 6} textAnchor="middle">{MONTH_NAMES[+m.slice(5) - 1].slice(0, 3)}</text>)}
          {on && <line x1={x(on)} x2={x(on)} y1={top} y2={H - bottom} className="cross"/>}
          {[...lines].sort((a, b) => (a.name === me) - (b.name === me)).map(l => <g key={l.name} style={{color: l.color}}><path d={l.path} className="line"/><circle cx={end} cy={l.y} r={5}/>{on && <circle cx={x(on)} cy={y(said.points[l.name])} r={4}/>}</g>)}
          {ends.filter(l => l.face).map(l => <path key={l.name} d={`M${end + 6} ${l.y}L${end + 15} ${l.at}`} className="lead" style={{color: l.color}}/>)}
          {ends.filter(l => !l.face || w > 460).map(l => <text key={l.name} x={end + (l.face ? size + 22 : 9)} y={l.at + 4} className="who" data-me={l.name === me || undefined}>{l.name.length > 7 ? l.name.slice(0, 6) + "…" : l.name}</text>)}
        </svg>}
        {w > 0 && ends.filter(l => l.face).map(l => (
          <span key={l.name} className="chart-face" style={{left: end + 15 + size / 2, top: l.at, width: size, height: size, color: l.color}}><PlayerFace name={l.name} mood={l.mood}/></span>))}
        {on && <div className="chart-tip" style={x(on) > w / 2 ? {right: w - x(on) + 10} : {left: x(on) + 10}}><b>{weekName(said.week)}</b>{[...lines].sort((a, b) => said.points[b.name] - said.points[a.name]).map(l => <span key={l.name}><i style={{background: l.color}}/>{l.name}<b>{said.points[l.name]}</b></span>)}</div>}
      </div>
    </figure>
  );
}
// Everyone's number at the end of each day, once there are two days to compare
function DayByDay({scores, week}) {
  const S = window.Sync, players = scores.filter(s => s.power > 0).sort((a, b) => b.power - a.power);
  const days = S.weekDays(week).filter(d => players.some(s => (s.days || {})[d] > 0));
  if (days.length < 2) return null;
  const short = n => n > 0 ? compact(n) : "–";
  return (
    <details>
      <summary style={{fontSize:14,fontWeight:700,padding:"11px 0",color:"var(--accent-strong)"}}>Day by day, in numbers</summary>
      <div style={{overflowX:"auto"}}>
        <table className="board-table">
          <thead><tr><th scope="col">Day</th>{players.map(s => <th key={s.name} scope="col">{s.name}</th>)}</tr></thead>
          <tbody>{days.map(d => <tr key={d}><th scope="row">{dayName(d).slice(0, 3)}</th>{players.map(s => <td key={s.name}>{short((s.days || {})[d])}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}
// When the week closes, on this device's clock: Monday at 4 a.m. where the group plays
const revealWords = d => {
  return `${d.toLocaleDateString("en-US", {weekday: "long", month: "short", day: "numeric"})} at ${d.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"}).replace(/\s?AM/, " a.m.").replace(/\s?PM/, " p.m.")}`; };

// The Board's notifications: every night at 9 p.m., who's winning and your place (scripts/board-reminder.cjs), and its
// news, someone passing you and Monday's result (scripts/board-news.cjs)
const isIPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
function BoardReminder({shared, notify}) {
  const C = window.Cloud;
  const [state, setState] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    C.reminderState(shared.user).then(s => { if (!gone) setState(s); }).catch(() => {});
    C.refreshReminder(shared.user, shared.name).catch(e => console.warn("Reminder:", e));
    return () => { gone = true; };
  }, []);
  if (!state || state === "no-key") return null;
  async function turn(on) {
    setBusy(true);
    try { await C.setReminder(shared.user, shared.name, on); setState(on ? "on" : "off"); notify(on ? "Notifications on." : "Notifications off."); }
    catch (e) { console.warn("Reminder:", e); const s = e.message === "blocked" ? "blocked" : e.message === "unsupported" ? "unsupported" : null;
      if (s) setState(s); else notify("Couldn't turn it on. Try again with internet.", null, true); }
    setBusy(false);
  }
  const why = state === "unsupported" ? (isIPhone ? "On iPhone, add DrowsyCraft to your Home Screen first (Share, then Add to Home Screen) and open it from there."
      : "This browser can't show notifications.")
    : state === "blocked" ? "Notifications are blocked for DrowsyCraft. Allow them in your phone or browser settings, then come back." : null;
  return (
    <Setting icon={state === "on" ? "bell-ringing" : "bell"} title="Notifications" on={why ? undefined : state === "on"} disabled={busy} onClick={why ? undefined : ()=>turn(state !== "on")}>
      {why || "Who's winning every night at 9 p.m., when someone passes you, and who won on Monday."}</Setting>
  );
}

// Where they'd end on Sunday: at their pace, and with this week's strongest team. The team's strength needs their
// area bonus, which the game doesn't let us work out: it's typed once for each island and kept with their week.
const MOST_AREA_BONUS = 250, ESTIMATES_KEPT = 60;
// Typed once for each island and kept with the week. Emptying the box leaves it as it was.
function AreaBonus({island, week, onSave}) {
  return <NumberRow id="area-bonus" label={`Your area bonus on ${island}, in %`} value={week.areaBonus?.[island]} placeholder="e.g. 55"
    onSave={n => n >= 0 && onSave({areaBonus: {...week.areaBonus, [island]: Math.min(MOST_AREA_BONUS, n)}})}/>;
}
// The same, as a box alone, for a table
function BonusInput({island, week, onSave}) {
  const kept = week.areaBonus?.[island], [text, setText] = useState(kept >= 0 ? String(kept) : "");
  useEffect(() => setText(kept >= 0 ? String(kept) : ""), [kept]);
  const save = () => { const n = parseInt(text, 10); if (n >= 0) { if (n !== kept) onSave({areaBonus: {...openWeek().areaBonus, [island]: Math.min(MOST_AREA_BONUS, n)}}); } else setText(kept >= 0 ? String(kept) : ""); };
  return <input inputMode="numeric" aria-label={`Your area bonus on ${island}, in %`} placeholder="?" value={text} onChange={e=>setText(e.target.value.replace(/\D/g, "").slice(0, 3))} onBlur={save} onKeyDown={e=>{ if (e.key === "Enter") e.currentTarget.blur(); }}/>;
}
function WeekGoal({roster, score, island, week, onRaises}) {
  const S = window.Sync, [mine, save] = useWeek();
  const same = mine.island === island, bonus = mine.areaBonus?.[island], known = bonus >= 0;
  const boost = window.SleepEvents.candyBoost(window.SleepEvents.gameDay());
  const raises = useRaises(roster, mine, !same || !known, boost?.on ? boostPlan(boost.kind) : undefined); // the same list as Home, so it's worked out once
  useEffect(() => onRaises?.(raises), [raises]);
  // Each day's estimate is kept, to compare it later with what they really added
  const strength = same && known && raises && !raises.partial ? raises.total : 0;
  useEffect(() => {
    const kept = openWeek().estimates || {}, today = S.boardDay(new Date());
    if (!(strength > 0) || kept[today]) return;
    const days = Object.keys(kept).sort().slice(1 - ESTIMATES_KEPT);
    save({estimates: {...Object.fromEntries(days.map(d => [d, kept[d]])), [today]: {island, strength: Math.round(strength), bonus}}});
  }, [strength]);
  const end = S.weekEnd(score, week, same && known && raises ? raises.total * (1 + bonus / 100) : 0);
  if (!end || !island || !same && !end.pace) return null;
  const row = (label, power) => (
    <li style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,padding:"6px 0"}}>
      <span style={{minWidth:0}}>{label}</span><span className="power-rank" style={{fontWeight:800}}>{roughly(power)}<Rank island={island} power={power}/></span>
    </li>
  );
  return (
    <section aria-label="By Sunday" style={{marginTop:12,padding:"10px 12px",borderRadius:"var(--radius-control)",background:"var(--surface-alt)",fontSize:15}}>
      <h3 style={{fontSize:15}}>By Sunday you'd reach about</h3>
      <ul style={{listStyle:"none"}}>
        {end.pace && row("At your pace", end.pace)}
        {end.goal && row(end.left < 7 ? "With your strongest team from now on" : "With your strongest team all week", end.goal)}
      </ul>
      {end.goal && <StrengthTap parts={raises} eventName={weekEvents(island).here.filter(e => !eventOff(mine, e.id)).map(e => e.name).join(" and ")} bonus={bonus} island={island}/>}
      {same && known && raises === null && <p role="status" className="hint" style={{fontSize:14}}>Working out your strongest team…</p>}
      {same && known && raises === false && roster.length >= 5 && <p className="hint" style={{fontSize:14}}>Finish this week's choices in Dream Team to see your strongest team's.</p>}
      <p className="hint" style={{fontSize:13,marginTop:6}}>{end.left === 6 && "Your pace shows from Tuesday's number on: Monday alone says too little. "}{!same ? `Your Dream Team is on ${mine.island || "no island"}, so only your pace is counted.`
        : !known ? "Type your area bonus above to see how far your strongest team would take you."
        : end.goal && end.pace > end.goal ? "You're adding more than your team's estimate, which doesn't count Sunday's bigger pot or your bag. Check your recipe levels in Dream Team and your area bonus."
        : "An estimate. It doesn't count Sunday's bigger pot or ingredients already in your bag. Change the bonus when it goes up."}</p>
    </section>
  );
}

// ── Match Point ──────────────────────────────────────────────────────────────
// How the week looks against the group, in words, and whether spending anything is worth it (matchpoint.js). A trial that
// nobody else sees: it only shows on a device where it was opened with #matchpoint, and nothing of it is sent anywhere.
const MATCH_ON = "pks_match_on", MATCH_KEY = "pks_match_v1";
const MATCH_WORDS = {favorite: ["Favorite", "Things look good for you"], even: ["Even", "It could go either way"], uphill: ["Uphill", "You'd need a better week than theirs"]};
const MATCH_HELP = {same: "Hardly changes your week", little: "Helps a little", lot: "Helps a lot"};
const MATCH_WAIT = {tuesday: "Monday alone says too little. Come back with Tuesday's numbers.", rivals: "Nobody else has a number to compare with yet.", me: "Post your number, or finish your Dream Team, to see how the week looks."};
function MatchCard({shared, scores, week, weeks, players, team, step, onHide}) {
  const M = window.MatchPoint, S = window.Sync;
  const text = JSON.stringify([scores, week, players, team, step?.gain]);
  const answer = React.useMemo(() => M.read({scores, me: shared.name, week, weeks, players, team, step}), [text, weeks]);
  const [record, setRecord] = useState(() => { const r = store.json(MATCH_KEY); return Array.isArray(r) ? r : []; });
  useEffect(() => { const next = M.note(record, week, answer); if (next !== record) { store.set(MATCH_KEY, JSON.stringify(next)); setRecord(next); } }, [answer]);
  const past = M.results(record, weeks, shared.name).filter(r => r.week !== week), judged = past.filter(r => r.won !== null);
  const title = {stay: "Don't spend anything", team: "Use your strongest team", raise: step && `Give ${step.pokemon.name} ${shortNumber(step.candy)} candies`};
  const note = {stay: "Keep playing as you are", team: "It costs nothing: choose it in Dream Team", raise: step && [`Up to Lv. ${step.to}`, step.price.price, step.price.note].filter(Boolean).join(" · ")};
  const [word, about] = MATCH_WORDS[answer.word] || [], most = answer.players && Math.max(...answer.players.map(p => p.high));
  return (
    <section className="card match" aria-label="Match Point">
      <div className="match-head"><h2 className="card-title">Match Point</h2><span className="tag"><Icon name="eye-slash" size={14}/>Only on this device</span></div>
      {answer.wait ? <p>{MATCH_WAIT[answer.wait]}</p> : (
        <React.Fragment>
          <p className="match-word" data-word={answer.word}><Icon name={answer.word === "favorite" ? "trend-up" : answer.word === "even" ? "scales" : "mountains"} size={30}/><span><b>{word}</b><small>{about}</small></span></p>
          <h3>Where each one could end</h3>
          <ul className="match-range">{answer.players.map((p, i) => (
            <li key={p.name}><span>{p.name}</span><span className="match-bar" aria-hidden="true"><i data-me={!i || undefined} style={{left: `${p.low / most * 100}%`, width: `max(6px, ${(p.high - p.low) / most * 100}%)`}}/></span><b>{compact(p.low)} to {compact(p.high)}</b></li>
          ))}</ul>
          <h3>What you could do</h3>
          <ol className="match-moves">{answer.moves.map(m => (
            <li key={m.key} data-best={m.best || undefined}><Icon name={m.key === "stay" ? "piggy-bank" : m.key === "team" ? "poke-dream" : "trend-up"} size={24}/>
              <span><b>{title[m.key]}</b><small>{note[m.key]}</small>{m.help && <small data-help={m.help}>{MATCH_HELP[m.help]}</small>}</span>{m.best && <em>Best now</em>}</li>
          ))}</ol>
          <p className="hint">A guess from everyone's pace and last weeks. It doesn't know what the others will do.</p>
        </React.Fragment>
      )}
      <details><summary>How it has done</summary>
        {!past.length ? <p className="hint">Each week's first answer is kept here, next to how it ended.</p> : (
          <React.Fragment>
            {judged.length > 0 && <p>{judged.filter(r => r.inRange).length} of {judged.length} ended inside the range it gave.</p>}
            <ul className="match-past">{past.map(r => <li key={r.week}><span>{S.weekLabel(r.week)}</span><b>{MATCH_WORDS[r.word][0]}</b><span>{r.won === null ? "Not closed yet" : `${r.won ? "You won" : "You didn't win"}${r.total ? ` · ${compact(r.total)}` : ""}`}</span></li>)}</ul>
          </React.Fragment>
        )}
        <button className="btn quiet small" onClick={onHide}>Hide Match Point here</button>
      </details>
    </section>
  );
}

// todo: the row to what to do this week. standings: the season's, beside last week on a computer
function BoardWeek({shared, board, fullBoard, setBoard, notify, roster, todo, standings}) {
  const S = window.Sync, C = window.Cloud, wide = useWide(900);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  const week = S.postingWeek(new Date(now)), prev = S.addDays(week, -7);
  const [meta, setMeta] = useState({}), [posted, setPosted] = useState([]), [mine, setMine] = useState(null), [scores, setScores] = useState([]);
  const [prevMeta, setPrevMeta] = useState({}), [prevScores, setPrevScores] = useState(null), [prevSure, setPrevSure] = useState(false);
  const [draft, setDraft] = useState("");
  const warn = e => console.warn("Board:", e), skip = () => {};
  useEffect(() => { setMeta({}); setPosted([]); setMine(null); setScores([]);
    return C.listenBoardWeek(shared.user, week, true, {meta: setMeta, posted: setPosted, mine: setMine, scores: setScores}, warn); }, [week]);
  useEffect(() => { setPrevMeta({}); setPrevScores(null); setPrevSure(false);
    return C.listenBoardWeek(shared.user, prev, true, {meta: setPrevMeta, posted: skip, mine: skip, scores: (list, sure) => { setPrevScores(list); setPrevSure(sure); }}, warn); }, [prev]);
  // Only with the server's numbers: the ones this device remembers may be from the middle of that week
  useEffect(() => { if (prevSure && prevScores && prevScores.length) setBoard(b => S.closeWeek(b, prev, prevMeta, prevScores)); }, [prevScores, prevMeta, prevSure]);
  // Earlier weeks that ended without anyone opening the Board afterwards, up to two months back
  useEffect(() => {
    const missing = [2, 3, 4, 5, 6, 7, 8].map(n => S.addDays(week, -7 * n)).filter(w => !S.hasWeek(fullBoard, w));
    let gone = false;
    if (missing.length) C.readPastWeeks(missing).then(found => {
      if (!gone) setBoard(b => found.reduce((now, w) => S.hasWeek(now, w.week) ? now : S.closeWeek(now, w.week, w.meta, w.scores), b));
    }).catch(warn);
    return () => { gone = true; };
  }, [week]);

  const reveal = S.revealAt(week), typed = parseInt(draft.replace(/\D/g, ""), 10) || 0;
  function post() {
    if (!typed) return;
    C.postPower(shared.user, week, shared.name, typed, reveal).catch(e => { warn(e); notify("Couldn't save your number. Try again.", null, true); });
    setDraft("");
    notify("Saved. Everyone in your group can see it now.");
  }
  const [myWeek, saveWeek] = useWeek(), here = S.placeOf(meta, shared.name);
  // Match Point goes by the same answer as By Sunday, so it's worked out once
  const [match, setMatch] = useState(() => store.get(MATCH_ON) === "1"), [raises, setRaises] = useState(null);
  const known = myWeek.island === here?.island && areaOf(myWeek, here?.island) !== null, by = known ? withArea(myWeek, here.island) : 0;
  const raise = known && raises ? raises.steps.find(x => x.kind === "candy") : null, raised = raise && roster.find(p => p.id === raise.id);
  const chooseDish = dishType => {
    C.setPlace(shared.user, week, {name: shared.name, dishType}, warn);
    if (dishType && dishType !== dishTypeOf(openWeek().meal)) saveWeek(withPatch(openWeek(), groupPatch({dishType})));
  };
  const chooseIsland = island => C.setPlace(shared.user, week, placeOn(shared.name, island), warn);
  const postedBy = name => posted.find(p => p.name === name);
  const powerOfPlayer = name => { const s = scores.find(x => x.name === name); return s ? s.power : null; };
  const myRank = rankOn(here?.island, mine);
  const pace = chaseText(scores, shared.name), shinies = S.weekShinies(fullBoard, week), prevShinies = S.weekShinies(fullBoard, prev), fair = S.fairScores(meta, scores), prevFair = S.fairScores(prevMeta, prevScores || []), older = S.olderNumbers(scores, week);
  // Highest number first; who hasn't posted yet goes last
  const players = [...board.players, ...posted.map(p => p.name).filter(n => !board.players.includes(n))]
    .sort((a, b) => (powerOfPlayer(b) ?? -1) - (powerOfPlayer(a) ?? -1));
  const myPower = powerOfPlayer(shared.name), myPlace = myPower > 0 ? scores.filter(x => x.power > myPower).length + 1 : 0, up = useMovedUp(week, myPlace);
  const sorted = prevScores ? [...prevScores].sort((a, b) => b.power - a.power) : [];
  const winners = S.winnersOf(sorted);
  const when = at => new Date(at).toLocaleString("en-US", {weekday: "short", hour: "numeric", minute: "2-digit"});

  return (
    <React.Fragment>
      <Champion week={prev} scores={prevScores} meta={prevMeta} me={shared.name}/>
      <div className="board-cols"><div>
      <section className="card" style={{marginBottom:16}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:10}}>
          <h2 className="card-title" style={{marginBottom:0}}>This week</h2>
          <span className="tag"><Icon name="calendar-blank" size={14}/>{S.weekLabel(week)}</span>
        </div>
        <div className="post">
          <label htmlFor="my-power">Your Drowsy Power today</label>
          <div style={{display:"flex",gap:8}}>
            <input id="my-power" inputMode="numeric" value={draft} placeholder={mine != null ? powerText(mine) : "e.g. 12,345,678"}
              onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{ if (e.key === "Enter") post(); }} style={{flex:1,minWidth:0}}/>
            <button className="btn" onClick={post} disabled={!typed} style={{padding:"10px 22px"}}>Post</button>
          </div>
          <p className="hint">{wide ? `Snorlax's strength right now. The week closes ${revealWords(reveal)}, and whoever is ahead then wins it.` : `Closes ${revealWords(reveal)}`}</p>
        </div>
        {up && <MovedUp place={myPlace}/>}
        <Race tap up={up} me={shared.name} rows={players.map(name => {
          const p = postedBy(name), place = S.placeOf(meta, name), power = powerOfPlayer(name), score = scores.find(x => x.name === name);
          return {name, place: power > 0 ? scores.filter(x => x.power > power).length + 1 : 0, share: power / Math.max(1, ...scores.map(x => x.power)), gap: gapText(scores, name),
            value: power != null ? powerText(power) : "–", older: older[name], spot: <PlaceName short place={place}/>, rankShort: <Rank island={place?.island} power={power} short/>, rank: <Rank island={place?.island} power={power}/>, where: place ? <PlaceName place={place}/> : "Island not chosen yet", dish: S.dishOf(meta, name) ? <DishType type={S.dishOf(meta, name)}/> : "Dish not chosen yet", shinies: shinies[name],
            left: p ? `Updated ${when(p.at)}` : "Not posted yet", right: power > 0 && S.hasPace(score, week) && <StrengthADay about n={S.paceOf(score, week)}/>, fair: fair[name]};
        })}/>
        {pace && <PaceNote>{pace}</PaceNote>}
        {todo}
        <WeekChart scores={scores} week={week} me={shared.name} order={fullBoard.players}/>
        <DayByDay scores={scores} week={week}/>
        {wide && <FairNote fair={fair}/>}
        <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:16}}>
          <div className="field" style={{flex:"1 1 200px",minWidth:0,marginBottom:0}}>
            <label htmlFor="my-island">Your island</label>
            <select id="my-island" value={here?.island || ""} onChange={e=>chooseIsland(e.target.value)}>
              {!here && <option value="">Choose</option>}
              {Object.keys(GAME.islands).map(i => <option key={i} value={i}>{i}</option>)}
            </select>
          </div>
          <div className="field" style={{flex:"1 1 200px",minWidth:0,marginBottom:0}}>
            <label htmlFor="my-dish">What your Snorlax wants to eat</label>
            <select id="my-dish" value={S.dishOf(meta, shared.name)} onChange={e=>chooseDish(e.target.value)}>
              {!S.dishOf(meta, shared.name) && <option value="">Choose</option>}
              {Object.keys(DISH_TYPE_TO_KEY).map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        </div>
        {here && <AreaBonus island={here.island} week={myWeek} onSave={saveWeek}/>}
        {here && here.bonus === null && <p className="hint" style={{fontSize:13}}>The game shows it on the island's map. Everyone in your group sees it.</p>}
        {myRank ? <p className="rank-now"><Rank island={here.island} power={mine}/>
            <span>{myRank.next ? `${powerText(myRank.next.left)} more for ${myRank.next.name}` : "The highest rank on this island"}</span></p>
          : mine > 0 && !here && <p className="hint" style={{fontSize:13,marginTop:6}}>Choose your island to see your rank.</p>}
        <WeekGoal roster={roster} score={scores.find(s => s.name === shared.name)} island={here?.island} week={week} onRaises={setRaises}/>
      </section>
      </div><div>
      {match && <MatchCard shared={shared} scores={scores} week={week} weeks={fullBoard.weeks} players={players} team={known && raises ? raises.total * by : 0}
        step={raised ? {...raise, gain: raise.gain * by, pokemon: raised, price: candyPrice(raised, raise)} : null} onHide={()=>{ store.remove(MATCH_ON); setMatch(false); notify("Match Point is hidden on this device"); }}/>}

      <section className="card" style={{marginBottom:16}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:10}}>
          <h2 className="card-title" style={{marginBottom:0}}>Last week</h2>
          <span className="tag"><Icon name="calendar-blank" size={14}/>{S.weekLabel(prev)}</span>
        </div>
        {prevScores === null ? <p className="hint" style={{marginTop:8}}>Loading…</p>
          : !sorted.length ? <p className="hint" style={{marginTop:8}}>Nobody posted a number.</p> : (
          <Race tap me={shared.name} rows={sorted.map(s => ({name: s.name, won: winners.includes(s.name), place: sorted.filter(x => x.power > s.power).length + 1,
            share: s.power / Math.max(1, sorted[0].power), gap: winners.length > 1 && winners.includes(s.name) ? "Tie" : gapText(sorted, s.name), value: powerText(s.power), where: S.placeOf(prevMeta, s.name) && <PlaceName place={S.placeOf(prevMeta, s.name)}/>, dish: S.dishOf(prevMeta, s.name) && <DishType type={S.dishOf(prevMeta, s.name)}/>, shinies: prevShinies[s.name], spot: <PlaceName short place={S.placeOf(prevMeta, s.name)}/>, rankShort: <Rank island={S.islandIn(prevMeta, s.name)} power={s.power} short/>, rank: <Rank island={S.islandIn(prevMeta, s.name)} power={s.power}/>, fair: prevFair[s.name]}))}/>
        )}
        {prevMeta.island && !prevMeta.places && <p className="hint" style={{fontSize:13,marginTop:8}}>{prevMeta.island}</p>}
      </section>
      {wide && standings}
      </div></div>
    </React.Fragment>
  );
}

// How to play together, for people who haven't joined the shared Board
function BoardJoin({cloud}) {
  const C = window.Cloud;
  const signedIn = ["synced", "saving", "offline", "starting"].includes(cloud.status);
  return (
    <section className="card" style={{marginBottom:16}}>
      <h2 className="card-title" style={{marginBottom:0}}>Play with your group</h2>
      <p style={{margin:"4px 0 10px"}}>
        {signedIn ? "Getting the shared Board…" : "Sign in with Google to share this Board: each of you posts your Drowsy Power, everyone sees who's ahead, and when the week closes, Monday at 4 a.m., DrowsyCraft writes down the winner."}
      </p>
      {!signedIn && C && C.ready && <button className="btn quiet wide" onClick={cloud.signIn}><Icon name="google-logo" size={18}/> Sign in with Google</button>}
    </section>
  );
}

// "Dec 7 - Dec 13", as older weeks were typed, the way this week's says it: "Dec 7 – 13"
// A week's dates, always written the same way: from its Monday when it's known, whatever was typed by hand
const weekName = w => { const monday = window.Sync.mondayOfWeek(w); return monday ? window.Sync.weekLabel(monday) : shortWeek(w.dateLabel); };
const shortWeek = text => String(text).replace(/^([A-Z][a-z]{2}) (\d+) ?[-–] ?(?:([A-Z][a-z]{2}) )?(\d+)$/, (_, m, a, n, b) => `${m} ${a} – ${n && n !== m ? n + " " : ""}${b}`);
const countText = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
// A date picked in the Shiny Log ("2026-10-02") the way the rest of the app says it ("Oct 2")
function shortDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || "");
  if (!m) return text;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.toLocaleDateString("en-US", {month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? {year: "numeric"} : {})});
}

// A finished season in a few lines: who won it and each player's bests (Sync.seasonRecap)
const MONTH_NAMES = Array.from({length: 12}, (_, i) => new Date(2026, i, 1).toLocaleDateString("en-US", {month: "long"}));
function SeasonRecap({board, year}) {
  const S = window.Sync, recap = React.useMemo(() => S.seasonRecap(board, year), [board, year]);
  if (!recap) return null;
  const [first, ...others] = recap.players, next = others.find(p => p.points < first.points), {listed} = window.SleepEvents;
  const lead = next && Math.round((first.points - next.points) * 10) / 10;
  // One or two names, or how many when there are more
  const names = (list, one) => list.length > 2 ? `in ${list.length} different ${one}s` : listed(list);
  const bests = p => [
    p.streak && ["Best streak", `${p.streak.length} weeks in a row${p.streak.from && p.streak.to ? `, ${dayLabel(p.streak.from).replace(/^\w+, /, "")} to ${dayLabel(S.addDays(p.streak.to, 6)).replace(/^\w+, /, "")}` : ""}`],
    p.islands.wins > 0 && ["Best island", p.islands.names.length > 2 ? `${countText(p.islands.wins, "win")} ${names(p.islands.names, "island")}`
      : `${names(p.islands.names)}, ${countText(p.islands.wins, "win")} in ${countText(p.islands.played, "week")}${p.islands.names.length > 1 ? " each" : ""}`],
    p.months.wins > 1 && ["Best month", p.months.names.length > 2 ? `${countText(p.months.wins, "win")} ${names(p.months.names, "month")}`
      : `${names(p.months.names.map(m => MONTH_NAMES[m]))}, ${countText(p.months.wins, "win")}${p.months.names.length > 1 ? " each" : ""}`],
    p.top && ["Best week", `${powerText(p.top.power)}${p.top.island ? ` on ${p.top.island}` : ""}, ${weekName({...p.top, year})}`],
    p.shinies > 0 && ["Shinies", `${p.shinies} with a date in the Shiny Log`],
  ].filter(Boolean);
  return (
    <section className="card" aria-label={`${year} season recap`} style={{marginBottom:16}}>
      <h2 className="card-title">{year} season recap</h2>
      <p style={{display:"flex",alignItems:"center",gap:8,fontSize:18,fontWeight:800}}><Icon name="crown" size={20} style={{color:"var(--gold-icon)"}}/> {listed(recap.champions)} won {year}</p>
      <p className="hint" style={{fontSize:14,margin:"4px 0 12px"}}>{[
        `${countText(recap.weeks, "week")} played`, lead > 0 && `${countText(lead, "point")} ahead of ${listed(others.filter(p => p.points === next.points).map(p => p.name))}`,
        recap.since && `in front for good since the week of ${dayLabel(recap.since).replace(/^\w+, /, "")}`,
        recap.island.count > 1 && recap.island.names.length < 3 && `most played: ${listed(recap.island.names)}, ${countText(recap.island.count, "week")}${recap.island.names.length > 1 ? " each" : ""}`,
      ].filter(Boolean).join(" · ")}</p>
      {recap.players.map(p => (
        <div key={p.name} style={{padding:"10px 0",borderTop:"1px solid var(--border)"}}>
          <h3 style={{display:"flex",justifyContent:"space-between",gap:10,fontSize:16}}>
            <span style={{overflowWrap:"anywhere"}}>{p.name}</span>
            <span style={{fontSize:14,fontWeight:700,color:"var(--text-secondary)",whiteSpace:"nowrap"}}>{countText(p.points, "point")} · {wonText(p.wins)}</span>
          </h3>
          <dl style={{display:"grid",gridTemplateColumns:"auto minmax(0, 1fr)",gap:"4px 14px",margin:"6px 0 0",fontSize:14}}>
            {bests(p).map(([label, text]) => <React.Fragment key={label}><dt className="hint" style={{fontSize:14}}>{label}</dt><dd style={{margin:0,fontWeight:700}}>{text}</dd></React.Fragment>)}
          </dl>
        </div>
      ))}
    </section>
  );
}

// ── History ──
const WEEKS_SHOWN = 9;
// One finished week. What isn't known is said in gray, so every card has the same lines
const notNoted = text => <span className="none">{text}</span>;
// Where someone played a finished week. Before v131 only the island it was won on was kept
const playedOn = (w, places, name) => places ? places[name]?.island || "" : w.island;
function WeekCard({w, onRemove}) {
  const places = window.Sync.weekPlaces(w), none = notNoted;
  // Winners who tied can have had different ones
  const theirs = (k, known) => known ? [known] : [...new Set(w.winners.map(n => places?.[n]?.[k]).filter(Boolean))];
  const islands = theirs("island", w.island), dishes = theirs("dishType", w.dishType), faces = w.winners.filter(n => window.DishArt.playerFace(n, "party"));
  return (
    <section className="card week-card">
      <div className="week-top">
        <h2>{weekName(w)}</h2>
        <RemoveButton className="btn danger small" what={`Remove the week of ${weekName(w)}`} onRemove={onRemove}/>
      </div>
      <p className="week-won">{faces.length ? faces.map(n => <PlayerFace key={n} name={n} mood="party"/>) : <Icon name="crown" size={18}/>}{w.winners.join(" & ")}</p>
      {islands.length ? islands.map(i => <p key={i} className="hint place"><IslandPicture name={i} size={24}/>{i}</p>) : <p className="hint">{none("Island not noted")}</p>}
      <p className="hint">{dishes.join(" · ") || none("Dish not noted")}</p>
      {w.scores ? <ul className="week-scores">
        {Object.entries(w.scores).sort((a, b) => b[1] - a[1]).map(([n, v]) => <li key={n}><span>{n}</span><Rank island={playedOn(w, places, n)} power={v} short/><span>{powerText(v)}</span></li>)}</ul>
        : <p className="hint">{w.winnerRP || w.closenessMargin ? [w.winnerRP && powerText(w.winnerRP), w.closenessMargin].filter(Boolean).join(" · ") : none("Numbers not noted")}</p>}
      {w.note && <p className="hint">{w.note}</p>}
    </section>
  );
}
// A finished week over the screen: who won it and, for each player, their last number, their island and their kind of dish
function WeekSummary({w, board, me, onRemove, onClose}) {
  const S = window.Sync, frame = useRef(), leave = useBackCloses(onClose), onKey = useOverScreen(frame, () => leave());
  const places = S.weekPlaces(w), scores = Object.entries(w.scores || {}).map(([name, power]) => ({name, power})).sort((a, b) => b.power - a.power);
  const place = n => places?.[n]?.island ? places[n] : null, shinies = S.weekShinies(board, S.mondayOfWeek(w));
  const others = Object.keys(shinies).filter(n => !(n in (w.scores || {}))); // who found one without posting a number, or whose number wasn't noted
  return (
    <div className="ask week-summary" onClick={e=>{ if (e.target === e.currentTarget) leave(); }}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label={`Week of ${weekName(w)}`} tabIndex={-1} onKeyDown={onKey}>
        <WeekWinner title="Who won" names={w.winners} scores={scores} power={+w.winnerRP} me={me} label={weekName(w)}>
          {!scores.length && w.closenessMargin && <p>{w.closenessMargin}</p>}
          {!places && <React.Fragment>
            <p>{w.island ? <PlaceName place={{island: w.island, bonus: null}}/> : notNoted("Island not noted")}</p>
            <p>{w.dishType ? <DishType type={w.dishType}/> : notNoted("Dish not noted")}</p>
          </React.Fragment>}
        </WeekWinner>
        {scores.length ? <Race me={me} rows={scores.map(s => ({name: s.name, won: w.winners.includes(s.name), place: scores.filter(x => x.power > s.power).length + 1, share: s.power / Math.max(1, scores[0].power),
          gap: w.winners.length > 1 && w.winners.includes(s.name) ? "Tie" : gapText(scores, s.name), value: powerText(s.power), rank: <Rank island={playedOn(w, places, s.name)} power={s.power}/>,
          where: places && (place(s.name) ? <PlaceName place={place(s.name)}/> : "Island not noted"), dish: places && (places[s.name]?.dishType ? <DishType type={places[s.name].dishType}/> : "Dish not noted"), shinies: shinies[s.name]}))}/>
          : !w.winnerRP && <p className="hint">{notNoted("Numbers not noted")}</p>}
        {others.length > 0 && <ul className="other-shinies">{others.map(n => <li key={n}><b>{n}</b><WeekShinies list={shinies[n]}/></li>)}</ul>}
        {w.note && <p className="hint">{w.note}</p>}
        <button className="btn wide" onClick={()=>leave()}>Close</button>
        <RemoveButton className="btn danger wide" what="Remove this week" onRemove={()=>leave(() => { onRemove(); onClose(); })}/>
      </div>
    </div>
  );
}
// The year at a glance: a square for each week, in its winner's color (the same as in the week's chart) with their Pokémon
function YearMap({years, board, me, onPick}) {
  const S = window.Sync, order = [me, ...board.players.filter(p => p !== me)].filter(Boolean), slot = p => order.indexOf(p) + (me ? 1 : 2);
  const color = p => slot(p) >= 1 && slot(p) <= 4 ? `var(--line-${slot(p)})` : "var(--race)";
  const rows = years.map(y => ({y, weeks: board.weeks.filter(w => S.seasonOf(w) === y)})).filter(r => r.weeks.length);
  const seen = order.filter(p => rows.some(r => r.weeks.some(w => w.winners.includes(p))));
  return (
    <section className="card year-map" aria-label="Who won each week">
      <ul className="map-key">{seen.map(p => <li key={p}><i style={{background: color(p)}}/>{p}</li>)}</ul>
      {rows.map(r => (
        <div key={r.y} className="map-year">
          {years.length > 1 && <b>{r.y}</b>}
          <div>{r.weeks.map(w => (
            <button key={w.id} aria-haspopup="dialog" data-tie={w.winners.length > 1 || undefined} aria-label={`${weekName(w)}: ${w.winners.join(" and ")}`} title={`${weekName(w)}: ${w.winners.join(" and ")}`} onClick={()=>onPick(w.id)}
              ><span style={{background: w.winners.length > 1 ? `linear-gradient(135deg, ${w.winners.map((p, i) => `${color(p)} ${i / w.winners.length * 100}% ${(i + 1) / w.winners.length * 100}%`).join(", ")})` : color(w.winners[0])}}>{w.winners.map(p => window.DishArt.playerFace(p, "party") ? <PlayerFace key={p} name={p} mood="party"/> : <b key={p}>{p[0]}</b>)}</span></button>
          ))}</div>
        </div>
      ))}
      <p className="hint">Each square is a week. Tap one to see how it ended.</p>
    </section>
  );
}

// ── Medals ──
// One for whoever leads each count, and milestones each one reaches on their own (medals.js). They need the group: of the
// others' Boxes only the totals they share are known.
const MEDAL_ICON = {shiny: "sparkle", "shiny-species": "shapes", "shiny-gold": "sun", "shiny-types": "palette", all: "package", species: "books", rp: "gauge", topRp: "barbell", level: "trend-up", gold: "star", gold3: "crown-simple", skill: "lightning", wins: "trophy", streak: "flame", power: "moon-stars"};
const MEDAL_WORDS = {
  shiny: ["Master Shiny Hunter", "Most shinies"], "shiny-species": ["Shiny Collector", "Most kinds of shiny"], "shiny-gold": ["Golden Shiny", "Most shinies with a gold sub skill"],
  all: ["Box Master", "Most Pokémon"], species: ["Species Master", "Most species"], rp: ["RP Master", "Most with 2,000 RP or more"], topRp: ["Heavyweight", "The highest RP"],
  level: ["Level Master", "Most at Lv. 50 or more"], gold: ["Gold Master", "Most with a gold sub skill"], gold3: ["Triple Gold", "Most with three gold sub skills"], skill: ["Skill Master", "Most with the main skill at its top level"],
  wins: ["Week Champion", "Most weeks won"], streak: ["Unstoppable", "Most weeks won in a row"], power: ["Record Holder", "The highest Drowsy Power"],
};
const medalName = r => r.type ? (r.kind === "shiny-type" ? `${r.type} Shiny Master` : `${r.type} Master`) : MEDAL_WORDS[r.key][0];
const MILESTONE_WORDS = {shiny: "Shinies", "shiny-types": "Types with a shiny", all: "Pokémon in the Box", species: "Different species", rp: "With 2,000 RP or more", level: "At Lv. 50 or more", gold: "With a gold sub skill", wins: "Weeks won"};
const typeOfShiny = species => (GAME.species[species] || GAME.species[Object.keys(GAME.species).find(n => plainText(n) === plainText(species).trim())])?.type;
// A medal: its ribbon and, in the middle, what it's for. tier: 1 bronze to 4 master; without one it's for being the first
function MedalPicture({icon, type, tier, size = 44}) {
  return (
    <span className="award" data-tier={tier} aria-hidden="true" style={{width:size,height:size * 1.2}}>
      <span className="award-face" style={{width:size * .84,height:size * .84}}>{type ? <TypeIcon type={type} size={Math.round(size * .62)}/> : <Icon name={icon} size={Math.round(size * .46)}/>}</span>
      {tier === 4 && <span className="player-crown" dangerouslySetInnerHTML={{__html: window.DishArt.crown()}}/>}
    </span>
  );
}
const rowPicture = (r, size) => <MedalPicture icon={MEDAL_ICON[r.key]} type={r.type} size={size}/>;

// Everyone's totals, as shared by each one's own app. Theirs come from their Box on this device, so they're always up to date
function useMedals(board, roster, shared) {
  const C = window.Cloud, M = window.Medals, on = !!(shared && shared.name && !shared.broken), [boxes, setBoxes] = useState({});
  useEffect(() => { setBoxes({}); return on ? C.listenTotals(setBoxes, e => console.warn("Medals:", e)) : undefined; }, [on]);
  return React.useMemo(() => {
    const known = Object.fromEntries(Object.entries(boxes).map(([name, text]) => [name, M.readTotals(text)]).filter(([, b]) => b));
    if (on && roster.length) known[shared.name] = M.totals(roster, GAME);
    return M.read({board, boxes: known, types: Object.keys(TYPE_ICONS), typeOf: typeOfShiny});
  }, [board, boxes, roster, on]);
}
// Sends the group the totals of this person's Box when they change. Only with the account's Box already here, so a device that is
// still opening doesn't send half of it
const TOTALS_SENT_KEY = "pks_totals_sent", TOTALS_WAIT = 4000;
function useShareTotals(roster, cloud, shared, ready) {
  const on = ready && cloud.status === "synced" && !!(shared && shared.name && !shared.broken) && roster.length > 0;
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => {
      const text = window.Sync.canon(window.Medals.totals(roster, GAME)), mark = `${shared.user.uid} ${shared.name} ${text}`;
      if (mark === store.get(TOTALS_SENT_KEY)) return;
      window.Cloud.shareTotals(shared.user, shared.name, text).then(() => store.set(TOTALS_SENT_KEY, mark)).catch(e => console.warn("Medals:", e));
    }, TOTALS_WAIT);
    return () => clearTimeout(timer);
  }, [roster, on]);
}

// Each player with how many medals they have; tapping one opens their profile. most: the crown goes to whoever has the most
function MedalPlayers({medals, onPick}) {
  const most = Math.max(1, ...medals.players.map(p => p.medals.length));
  return (
    <ul className="medal-players">
      {medals.players.map(p => (
        <li key={p.name}><button aria-haspopup="dialog" onClick={()=>onPick(p.name)}>
          {window.DishArt.playerFace(p.name, "mid") ? <PlayerFace name={p.name} mood={p.medals.length === most ? "first" : "mid"}/> : <span className="medal">{p.name[0]}</span>}
          <b>{p.name}</b>
          <span className="medal-count"><Icon name="medal" size={16}/>{countText(p.medals.length, "medal")}</span>
        </button></li>
      ))}
    </ul>
  );
}
const medalNumber = n => n === null ? "–" : n >= 100000 ? compact(n) : n.toLocaleString("en-US");
// Everyone's numbers side by side, with the medal's holder marked
function MedalTable({medals, rows, label}) {
  return (
    <div className="medal-scroll">
      <table className="board-table medal-table" data-named={rows.some(r => !r.type) || undefined} aria-label={label}>
        <thead><tr><th scope="col"><span className="sr-only">Medal</span></th>{medals.players.map(p => <th key={p.name} scope="col">{p.name}</th>)}</tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.key}>
            <th scope="row"><span className="medal-row">{r.type ? <TypeIcon type={r.type} size={26}/> : rowPicture(r, 34)}<span>{r.type || medalName(r)}{!r.type && <small>{MEDAL_WORDS[r.key][1]}</small>}</span></span></th>
            {r.values.map((n, i) => { const won = r.winners.includes(medals.players[i].name);
              return <td key={medals.players[i].name} data-top={won}><span className="whose" aria-hidden="true">{medals.players[i].name}</span>{won && <Icon name="medal" size={14}/>}{medalNumber(n)}{won && <span className="sr-only"> has the medal</span>}</td>; })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
function MedalsTab({medals, onPick}) {
  const [shiny, setShiny] = useState(true), rows = kind => medals.rows.filter(r => r.kind === kind);
  const {listed} = window.SleepEvents, some = medals.players.length - medals.missing.length > 1;
  return (
    <div>
      <MedalPlayers medals={medals} onPick={onPick}/>
      <p className="hint" style={{fontSize:14,margin:"0 2px 14px"}}>Each medal goes to whoever leads right now, so it can change hands. Tap a player to see theirs.</p>
      {medals.missing.length > 0 && <p className="heads-up" style={{marginBottom:14}}><Icon name="info" size={18}/><span>{some ? "" : "The Box medals need two players to compare. "}{listed(medals.missing)} will show up here after opening the new version of DrowsyCraft.</span></p>}
      <div className="medal-cols"><div>
        <section className="card"><h2 className="card-title">Shiny medals</h2><MedalTable medals={medals} rows={rows("shiny")} label="Shiny medals"/></section>
        <section className="card"><h2 className="card-title">Box medals</h2><MedalTable medals={medals} rows={rows("box")} label="Box medals"/></section>
      </div><div>
        <section className="card"><h2 className="card-title">Board medals</h2><MedalTable medals={medals} rows={rows("board")} label="Board medals"/></section>
        <section className="card"><h2 className="card-title">Medals by type</h2>
          <div className="chips seg" role="group" aria-label="Which Pokémon">
            <button className="chip" aria-pressed={shiny} onClick={()=>setShiny(true)}>Shinies</button>
            <button className="chip" aria-pressed={!shiny} onClick={()=>setShiny(false)}>All Pokémon</button>
          </div>
          <MedalTable medals={medals} rows={rows(shiny ? "shiny-type" : "box-type")} label="Medals by type"/>
        </section>
      </div></div>
      <p className="hint" style={{fontSize:13,margin:"14px 2px 0"}}>Your group sees these totals of your Box, never which Pokémon you have.</p>
    </div>
  );
}
// Someone's medals and how far each milestone is, over the screen
function PlayerProfile({player: p, medals, onClose}) {
  const frame = useRef(), leave = useBackCloses(onClose), onKey = useOverScreen(frame, () => leave()), M = window.Medals;
  const mine = medals.rows.filter(r => p.medals.includes(r.key)), named = mine.filter(r => !r.type), typed = mine.filter(r => r.type);
  const tile = r => <li key={r.key}>{rowPicture(r, 48)}<b>{medalName(r)}</b><small>{medalNumber(r.values[medals.players.indexOf(p)])}{r.winners.length > 1 && <span> · <span>Tied</span></span>}</small></li>;
  return (
    <div className="ask player-profile" onClick={e=>{ if (e.target === e.currentTarget) leave(); }}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label={`${p.name}'s medals`} tabIndex={-1} onKeyDown={onKey}>
        <div className="profile-head"><PlayerFace name={p.name} mood={mine.length ? "party" : "mid"}/><div><h2>{p.name}</h2><p>{countText(mine.length, "medal")}</p></div></div>
        {mine.length === 0 && <p className="hint">No medals yet. The milestones below don't depend on anyone else.</p>}
        {named.length > 0 && <ul className="medal-grid">{named.map(tile)}</ul>}
        {typed.length > 0 && <React.Fragment><h3>By type</h3><ul className="medal-grid">{typed.map(tile)}</ul></React.Fragment>}
        <h3>Milestones</h3>
        <ul className="milestones">{p.milestones.map(m => (
          <li key={m.key}><MedalPicture icon={MEDAL_ICON[m.key]} tier={m.tier} size={38}/>
            <span><b>{MILESTONE_WORDS[m.key]}</b><small>{m.tier ? <span>{M.TIERS[m.tier - 1]}</span> : null}{m.next ? <span>{medalNumber(m.next - m.value)} to go for {M.TIERS[m.tier]}</span> : <span>The highest one</span>}</small>
              <i className="milestone-bar" aria-hidden="true"><i style={{width:`${Math.min(1, m.next ? m.value / m.next : 1) * 100}%`}}/></i></span>
            <b>{medalNumber(m.value)}</b></li>
        ))}</ul>
        {!p.box && <p className="hint">Their Box isn't shared yet, so its medals and milestones are missing.</p>}
        <button className="btn wide" onClick={()=>leave()}>Close</button>
      </div>
    </div>
  );
}

// The part of the Board they were in, until the app is opened again
let boardTab = "week";
// Opening a part from This week is a step in the history, so the phone's Back button returns to This week instead of leaving the Board
function useBoardTab() {
  const at = () => window.history.state || {}, [tab, setTab] = useState(() => at().tab || boardTab);
  useEffect(() => {
    if (!at().tab) window.history.replaceState({...at(), tab}, "");
    const onPop = e => { if (e.state?.view === VIEWS.BOARD && e.state.tab) { boardTab = e.state.tab; setTab(e.state.tab); } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  function pick(to) {
    if (to === tab) return;
    const state = at();
    if (to === "week" && state.over) return window.history.back();
    if (tab === "week") window.history.pushState({...state, tab: to, over: true, deep: (state.deep || 0) + 1}, "");
    else window.history.replaceState({...state, tab: to}, "");
    boardTab = to; setTab(to);
  }
  return [tab, pick];
}
// The season's points in one line, at the top of This week on a phone; a tap opens the standings
function SeasonStrip({season, standings, onOpen}) {
  return (
    <button className="card season-strip" aria-label={`${season} season: ${standings.map(s => `${s.player} ${s.points}`).join(", ")}`} onClick={onOpen}>
      <span><b>{season}</b><small>points</small></span>
      <span>{standings.map(s => <span key={s.player}>{window.DishArt.playerFace(s.player, "mid") ? <PlayerFace name={s.player} mood="mid"/> : <small>{s.player}</small>}<b>{s.points}</b></span>)}</span>
      <Icon name="caret-right" size={14}/>
    </button>
  );
}

function BoardView({onGo, board: fullBoard, onAddWeek, onRemoveWeek, shiny, roster, shared, cloud, setBoard, notify}) {
  const [tab, setTab] = useBoardTab(), wide = useWide(900);
  // Each year is a season that starts from zero; "all" is every week ever
  const S = window.Sync, current = S.seasonNow();
  const [picked, setSeason] = useState(null);
  const seasons = [...new Set([current, ...fullBoard.weeks.map(S.seasonOf).filter(Boolean)])].sort((a, b) => b - a);
  // Until the new season has its first week, the Board opens on the last one that has any
  const latest = seasons.find(y => fullBoard.weeks.some(w => S.seasonOf(w) === y)) || current, season = picked ?? latest;
  const inSeason = y => ({...fullBoard, weeks: fullBoard.weeks.filter(w => S.seasonOf(w) === y)});
  const board = season === "all" ? fullBoard : inSeason(season);
  const champions = seasons.filter(y => y < current).map(y => {
    const st = computeStandings(inSeason(y)), top = st[0] ? st[0].points : 0;
    return {year: y, names: st.filter(s => top > 0 && s.points === top).map(s => s.player), points: top};
  }).filter(c => c.names.length);
  const seasonPicker = (
    <div className="chips seg" role="group" aria-label="Season">
      {[...seasons, "all"].map(y => (
        <button key={y} className="chip" aria-pressed={season === y} onClick={()=>setSeason(y)}>{y === "all" ? "All time" : y}</button>
      ))}
    </div>
  );
  // Everyone's points in a season, on Standings and, on a computer, beside this week
  const pointsCard = (of, more) => {
    const from = of === "all" ? fullBoard : inSeason(of), standings = computeStandings(from), most = Math.max(1, ...standings.map(s => s.points));
    const closed = of !== "all" && S.groupDay(new Date()).slice(0, 4) > String(of); // over on the calendar too
    return (
      <section className="card" style={{marginBottom:16}}>
        <h2 className="card-title">{of === "all" ? "All-time standings" : of === current ? `${of} season` : `${of} season${closed ? ", final" : ""}`}</h2>
        <Race me={shared && shared.name} rows={standings.map(s => ({name: s.player, place: s.points > 0 ? standings.filter(x => x.points > s.points).length + 1 : 0, share: s.points / most,
          value: countText(s.points, "point"), left: wonText(s.wins)}))}/>
        {standings.some(s => s.points !== s.wins) && <p className="hint" style={{marginTop:8}}>A tied week is shared: each one gets part of its point.</p>}
        {of !== "all" && of < current && <p className="hint" style={{marginTop:8}}>{closed ? `The ${of} season is over.` : `Every week of ${of} is in. This week already counts for ${current}.`}</p>}
        {standings.every(s => s.points === 0) && <p className="hint">{of === current && fullBoard.weeks.length ? `The ${of} season starts from zero: no weeks yet.` : "No weeks logged yet."}</p>}
        {more}
      </section>
    );
  };
  const todo = roster.length > 0 && <HomeRow icon="list" onClick={()=>onGo(VIEWS.HOME)}>See what to do this week</HomeRow>;
  const dishCounts = computeDishCounts(board);
  const recentWeeks = [...board.weeks].reverse();
  const [weeksShown, setWeeksShown] = useState(WEEKS_SHOWN), shownWeeks = recentWeeks.slice(0, weeksShown);
  const [seen, setSeen] = useState(null), seenWeek = seen && fullBoard.weeks.find(w => w.id === seen); // the week open over the screen
  // Wins by island: one row per island, one column per player
  const islandRows = [...new Set(board.weeks.map(w => w.island).filter(Boolean))].map(island => ({
    island, wins: board.players.map(p => board.weeks.filter(w => w.island === island && w.winners.includes(p)).length)}))
    .sort((a, b) => Math.max(...b.wins) - Math.max(...a.wins) || b.wins.reduce((x, y) => x + y, 0) - a.wins.reduce((x, y) => x + y, 0));

  const TABS = [
    { key: "week",      label: "This week", icon: "calendar-blank" },
    { key: "season",    label: "Standings", icon: "medal" },
    { key: "shiny",     label: "Shiny Log", icon: "sparkle" },
    { key: "medals",    label: "Medals",    icon: "trophy" },
  ];
  const unsure = shared && shared.name && !shared.broken ? S.unsureShinies(fullBoard, shared.name) : [];
  const medals = useMedals(fullBoard, roster, shared), [profile, setProfile] = useState(null), profiled = profile && medals.players.find(p => p.name === profile);

  return (
    <div>
      <PageHead title="Board">{(wide || tab !== "week") && `${countText(fullBoard.weeks.length, "week")} of results`}</PageHead>

      <div className="chips seg board-tabs" role="group" aria-label="Board" style={{marginBottom:16}}>
        {TABS.map(t => (
          <button key={t.key} className="chip" aria-pressed={tab === t.key} onClick={()=>setTab(t.key)}>
            <Icon name={t.icon} size={16}/> {t.label}
          </button>
        ))}
      </div>

      {tab === "week" && (
        <div>
          {!(shared && shared.name) && todo && <section className="card board-todo">{todo}</section>}
          {!wide && fullBoard.weeks.length > 0 && <SeasonStrip season={latest} standings={computeStandings(inSeason(latest))} onOpen={()=>{ setSeason(null); setTab("season"); }}/>}
          {unsure.length > 0 && <ShinyDates entries={unsure} onConfirm={shiny.onConfirm}/>}
          {shared && shared.broken ? <Notice tone="warn" title="The shared Board can't be read" actions={[]}>It was left as it is so nothing is lost, and what you log here stays on this device for now. Tell whoever set up DrowsyCraft.</Notice>
            : shared && shared.name ? <BoardWeek shared={shared} board={board} fullBoard={fullBoard} setBoard={setBoard} notify={notify} roster={roster} todo={todo && <div className="board-todo">{todo}</div>}
                standings={fullBoard.weeks.length > 0 && pointsCard(latest, <button className="btn quiet wide" style={{marginTop:12}} onClick={()=>{ setSeason(null); setTab("season"); }}>See the whole season</button>)}/>
            : shared ? <Notice tone="warn" title="Your account has no Board name yet" actions={[]}>Ask whoever set up DrowsyCraft to add a name to your account, then open the Board again.</Notice>
            : <BoardJoin cloud={cloud}/>}
        </div>
      )}

      {tab === "season" && (
        <div>
          {seasonPicker}
          <div className="board-cols">
          <div>
            {pointsCard(season)}
            {champions.length > 0 && (
              <section className="card" style={{marginBottom:16}}>
                <h2 className="card-title">Champions</h2>
                {champions.map(c => (
                  <div key={c.year} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 0",borderTop:"1px solid var(--border)"}}>
                    <Icon name="crown" size={16} style={{color:"var(--gold-icon)"}}/>
                    <span style={{fontWeight:800,width:44}}>{c.year}</span>
                    <span style={{flex:1,fontWeight:700}}>{c.names.join(" & ")}</span>
                    <span style={{fontSize:14,color:"var(--text-secondary)"}}>{countText(c.points, "point")}</span>
                  </div>
                ))}
              </section>
            )}
          </div>
          <div>
            {S.pointsByWeek(board.weeks, board.players).length > 1 && <section className="card season-chart"><SeasonChart board={board} me={shared && shared.name}/></section>}
            {/* A finished season, or the last one while the new one has no weeks yet */}
            {season !== "all" && (season < current || board.weeks.length === 0) && <SeasonRecap board={fullBoard} year={season < current ? season : current - 1}/>}
          </div>
          </div>
          {recentWeeks.length === 0 ? (
            <Empty title="No weeks here yet">When a week closes, it goes into this list with who won it.</Empty>
          ) : (<React.Fragment>
            <YearMap years={season === "all" ? seasons : [season]} board={fullBoard} me={shared && shared.name} onPick={setSeen}/>
            {seenWeek && <WeekSummary w={seenWeek} board={fullBoard} me={shared && shared.name} onRemove={()=>onRemoveWeek(seen)} onClose={()=>setSeen(null)}/>}
            <details className="card fold week-list">
              <summary>Every week, one by one</summary>
              <div className="card-grid">
                {shownWeeks.map(w => <WeekCard key={w.id} w={w} onRemove={()=>onRemoveWeek(w.id)}/>)}
              </div>
              {shownWeeks.length < recentWeeks.length && <button className="btn quiet wide" style={{marginTop:14}} onClick={()=>setWeeksShown(n => n + WEEKS_SHOWN)}>Show {Math.min(WEEKS_SHOWN, recentWeeks.length - shownWeeks.length)} more weeks</button>}
            </details></React.Fragment>
          )}
          <div className="board-stats">
          <div className="board-more">
            <section className="card" style={{marginBottom:16}}>
              <h2 className="card-title">Streaks</h2>
              {board.players.map(p => {
                const {current, best} = computeStreaks(board, p);
                return (
                  <div key={p} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,
                    padding:"8px 0",borderTop:"1px solid var(--border)"}}>
                    <span style={{fontWeight:700}}>{p}</span>
                    <span style={{fontSize:14,color:"var(--text-secondary)",display:"flex",alignItems:"center",gap:10}}>
                      {current > 0 && <span style={{color:"var(--gold-icon)",fontWeight:700,display:"flex",alignItems:"center",gap:4}}><Icon name="flame" size={14}/> {current} in a row</span>}
                      <span>Best {best}</span>
                    </span>
                  </div>
                );
              })}
            </section>

            <section className="card" style={{marginBottom:16}}>
              <h2 className="card-title">Wins by island</h2>
              {islandRows.length === 0 ? <p className="hint">No weeks logged yet.</p> : (
                <table className="board-table">
                  <thead><tr><th scope="col">Island</th>{board.players.map(p => <th key={p} scope="col">{p}</th>)}</tr></thead>
                  <tbody>
                    {islandRows.map(r => {
                      const top = Math.max(...r.wins);
                      return (
                        <tr key={r.island}>
                          <th scope="row"><span className="place"><IslandPicture name={r.island} size={26}/>{r.island}</span></th>
                          {r.wins.map((n, i) => <td key={board.players[i]} data-top={n > 0 && n === top}>{n || "–"}</td>)}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>

            {Object.keys(dishCounts).length > 0 && (
              <section className="card" style={{marginBottom:16}}>
                <h2 className="card-title">Dish types</h2>
                {Object.entries(dishCounts).sort((a, b) => b[1] - a[1]).map(([dish,count]) => (
                  <BoardBar key={dish} label={dish} value={count} max={Math.max(...Object.values(dishCounts))} color="var(--from-dishes)"/>
                ))}
              </section>
            )}

            {board.weeks.some(S.weekPower) && (
              <section className="card" style={{marginBottom:16}}>
                <h2 className="card-title">Top Drowsy Power</h2>
                {board.weeks.filter(S.weekPower).sort((a,b)=>S.weekPower(b)-S.weekPower(a)).slice(0,5).map(w => (
                  <div key={w.id} style={{display:"flex",justifyContent:"space-between",gap:10,fontSize:14,padding:"8px 0",
                    borderTop:"1px solid var(--border)"}}>
                    <span><b>{w.winners.join(" & ")}</b> · {weekName(w)}</span>
                    <span style={{fontWeight:800}}>{powerText(S.weekPower(w))}</span>
                  </div>
                ))}
              </section>
            )}
          </div>
          </div>
          <details className="card fold" style={{marginBottom:16}}>
            <summary>Log a week by hand</summary>
            <WeekEntryForm board={board} onAdd={onAddWeek}/>
          </details>
        </div>
      )}

      {tab === "shiny" && <ShinyLog unsure={unsure} board={fullBoard} me={shared && !shared.broken ? shared.name : null} roster={roster} medals={medals} {...shiny}/>}
      {tab === "medals" && <MedalsTab medals={medals} onPick={setProfile}/>}
      {profiled && <PlayerProfile player={profiled} medals={medals} onClose={()=>setProfile(null)}/>}

    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────
const MENU_KNOWN = "pks_menu_known"; // they've read, once, where everything is
function App() {
  const [gameLoaded, setGameLoaded] = useState(false);
  const [gameError, setGameError]   = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [splashFading, setSplashFading]       = useState(false);
  const [, forceRerender]           = useState(0);
  const [view, setView]             = useState(viewFromAddress);
  const openedPlain = useRef(!window.location.hash); // opened by itself, not by a link to one of its screens
  const [sheet, setSheet]           = useState(null); // id of the Pokémon open in the Box
  const [addOpened, setAddOpened]   = useState(false); // Add stays alive in the background, so a draft or a scan isn't lost
  const [addTab, setAddTab]         = useState("scan"); // "scan" or "manual"
  const [compared, setCompared]     = useState([]);
  const [editTarget, setEditTarget] = useState(null);
  const [toast, setToast]           = useState(null); // {msg, undo}
  const [newShiny, setNewShiny]     = useState(null); // {species, id}
  const [dayAsked, setDayAsked]     = useState([]); // entries just logged from the Box: were they found today?
  const [updateReady, setUpdateReady] = useState(false);
  const [soundOn, setSoundOn] = useState(() => window.Sound.isOn());
  // Bells on a Good Sleep Day's full moon, once that day, when sounds are on
  useEffect(() => {
    const E = window.SleepEvents, today = E.gameDay();
    if (E.goodSleepDays(today, 1)[0].moon !== today || store.get("pks_moon_rung") === today) return;
    const ring = () => { if (window.Sound.isOn()) { window.Sound.play("moon"); store.set("pks_moon_rung", today); } };
    window.addEventListener("pointerdown", ring, {once: true}); // browsers play sound only after a tap
    return () => window.removeEventListener("pointerdown", ring);
  }, []);
  const [theme, setTheme]           = useState(() => {
    const saved = store.get("pks_theme");
    if (saved) return saved;
    return (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  });
  const [roster, setRoster]         = useState(openRoster);
  React.useMemo(() => window.Spanish.keepAlways(roster.map(p => p.name)), [roster]);
  const [board, setBoard]           = useState(openBoard);
  const [damaged, setDamaged]       = useState(() => [ROSTER_KEY, BOARD_KEY].filter(k => store.get(DAMAGED[k]) !== null));
  const [backup, setBackup]         = useState(() => store.json(BACKUP_KEY) || {});
  const rosterUnsaved = useSaved(ROSTER_KEY, roster, setRoster, text => { const r = window.SafeData.readRoster(text); return r.damaged ? null : r.list; });
  const boardUnsaved  = useSaved(BOARD_KEY, board, setBoard, readBoard);
  const cloud = useCloud(roster, setRoster, (...args) => showToast(...args), name => setBoard(b => window.Sync.removePlayer(b, name)));
  const shared = useSharedBoard(cloud, board, setBoard);
  useWeekPhotos(roster, cloud, gameLoaded);
  useShareTotals(roster, cloud, shared, gameLoaded);
  const group = useGroupWeek(gameLoaded ? shared : null);

  // ── Moving around ──
  // Every step is in the browser's history, so the phone's Back button works. `sheet` is the
  // Pokémon open in the Box, and `deep` tells whether there's somewhere inside the app to go back to.
  const scrolls = useRef({});
  const [menuKnown, setMenuKnown] = useState(() => store.get(MENU_KNOWN) === "1");
  const [more, setMore] = useState(false); // the list of the other screens, on a phone; Back closes it
  function openMore() {
    const state = window.history.state || {};
    scrolls.current[view] = window.scrollY;
    window.history.pushState({...state, deep: (state.deep || 0) + 1}, "");
    setMore(true);
  }
  useEffect(() => {
    window.history.scrollRestoration = "manual";
    window.history.replaceState({view, deep: 0}, "", "#" + view);
    const onPop = e => {
      const to = e.state?.view ? knownView(e.state.view) : viewFromAddress();
      setView(to); setSheet(e.state?.sheet || null); setMore(false);
      if (to !== VIEWS.ADD || !e.state?.edit) setEditTarget(null);
      setTimeout(() => window.scrollTo(0, scrolls.current[to] || 0), 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  function go(to, openId) {
    if (more && to === view) return window.history.back();
    scrolls.current[view] = window.scrollY;
    const deep = (window.history.state?.deep || 0) + (more ? 0 : 1);
    if (to !== view || openId || editTarget) window.history[more ? "replaceState" : "pushState"]({view: to, sheet: openId, deep}, "", "#" + to);
    if (to !== view) window.Sound.play("tab");
    setEditTarget(null); setView(to); setSheet(openId || null); setMore(false);
    window.scrollTo(0, 0);
  }
  function goBack(otherwise) {
    if (window.history.state?.deep) window.history.back(); else go(otherwise);
  }
  function openSheet(id) {
    const state = window.history.state || {};
    if (sheet) window.history.replaceState({...state, sheet: id}, "");
    else { scrolls.current[view] = window.scrollY; window.history.pushState({view, sheet: id, deep: (state.deep || 0) + 1}, ""); }
    setSheet(id);
  }
  useEffect(() => { if (view === VIEWS.ADD) setAddOpened(true); }, [view]);

  // Scanner: "off", "looking" for it, or "on". A delivery is a scan waiting for approval here.
  const [scan, setScan]             = useState("off");
  const [delivery, setDelivery]     = useState(null);
  const rosterRef = useRef(roster);
  rosterRef.current = roster;
  const deliveryRef = useRef(null);
  deliveryRef.current = delivery;
  const handledRef = useRef(null);

  useEffect(() => {
    if (scan === "off") return;
    let stopped = false, busy = false, misses = 0, timer;
    async function step() {
      clearTimeout(timer);
      if (stopped || busy) return;
      busy = true;
      try {
        if (scan === "looking") {
          // Long wait: the browser may be asking the user for permission
          await askScanner("connect", {roster: rosterRef.current}, 30000);
          if (!stopped) setScan("on");
        } else {
          const d = await askScanner("poll", {have: deliveryRef.current?.id});
          misses = 0;
          if (!stopped && d.backedUp) noteBackup({at: d.backedUp});
          if (!stopped && d.id !== handledRef.current) {
            if (!d.id) setDelivery(null); else if (d.entries) setDelivery(d);
          }
        }
      } catch {
        if (scan === "on" && ++misses >= 3 && !stopped) { setDelivery(null); setScan("looking"); }
      }
      busy = false;
      if (!stopped) timer = setTimeout(step, 1500);
    }
    step();
    document.addEventListener("visibilitychange", step);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", step); };
  }, [scan]);

  // Keep the scanner comparing against the roster as it is now
  useEffect(() => {
    if (scan !== "on") return;
    const t = setTimeout(() => askScanner("connect", {roster}).catch(() => {}), 800);
    return () => clearTimeout(t);
  }, [roster, scan]);

  // Load game data
  useEffect(() => {
    // The events kept here come with the game data; then what the site says now (sw.js answers "no-store" from the site)
    let asked = 0; // when the site last answered: once an hour is enough
    const events = options => fetch("./events.json", options).then(r => r.ok ? r.json() : null)
      .then(data => { if (options && data) asked = Date.now(); if (window.SleepEvents.setEvents(data)) forceRerender(v => v+1); window.Spanish.keepAlways(window.SleepEvents.EVENTS.map(e => e.name)); }).catch(() => {}); // no internet: the ones it has
    const latest = () => { if (!document.hidden && Date.now() - asked > 36e5) events({cache: "no-store"}); };
    const kept = events();
    kept.then(latest);
    document.addEventListener("visibilitychange", latest);
    fetch("./gameData.json")
      .then(r => r.json())
      .then(data => kept.then(() => data))
      .then(data => window.Spanish.ready.then(() => data))
      .then(data => { GAME = data; window.Spanish.keep(data); window.Formulas.setGame(data); setGameLoaded(true); })
      .catch(() => setGameError(true));
    fetch("./species-sprite-ids.json")
      .then(r => r.json())
      .then(data => { SPRITE_IDS = data; forceRerender(v => v+1); })
      .catch(() => { SPRITE_IDS = {}; });
    return () => document.removeEventListener("visibilitychange", latest);
  }, []);

  // The splash waits for a tap (or Enter), once everything has loaded
  function leaveSplash() {
    if (!gameLoaded || splashFading) return;
    setSplashFading(true);
    setTimeout(() => setSplashDismissed(true), 280);
  }
  const splashRef = useRef(null);
  useEffect(() => { if (gameLoaded) splashRef.current?.focus({preventScroll: true}); }, [gameLoaded]);

  // Register service worker
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let registration;
    navigator.serviceWorker.register("./sw.js").then(r => { registration = r; }).catch(e => console.log("SW error:", e));
    // A new version took over while this page still runs the old one
    const hadOne = !!navigator.serviceWorker.controller;
    const onChange = () => { if (hadOne) setUpdateReady(true); };
    const onReturn = () => { if (!document.hidden) registration?.update().catch(() => {}); };
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
    document.addEventListener("visibilitychange", onReturn);
    return () => { navigator.serviceWorker.removeEventListener("controllerchange", onChange); document.removeEventListener("visibilitychange", onReturn); };
  }, []);

  const openedRoster = useRef(roster);
  useEffect(() => {
    if (roster === openedRoster.current) return;
    store.set(CHANGED_KEY, String(Date.now()));
    // Asks the browser, once, not to clear this site's data when the device runs low on space
    if (roster.length && !store.get("pks_keep_asked")) { store.set("pks_keep_asked", "1"); navigator.storage?.persist?.().catch(() => {}); }
  }, [roster]);

  function noteBackup(patch) {
    setBackup(old => {
      if (Object.keys(patch).every(k => old[k] === patch[k])) return old;
      const now = {...old, ...patch};
      store.set(BACKUP_KEY, JSON.stringify(now));
      return now;
    });
  }

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    store.set("pks_theme", theme);
    const meta = document.getElementById("theme-color-meta");
    if (meta) meta.setAttribute("content", theme === "dark" ? "#283756" : "#FFFDF9");
  }, [theme]);

  function showToast(msg, undo, bad) {
    setToast({msg, bad, undo: undo && (() => { undo(); showToast("Undone"); }), time: undo ? 8000 : Math.max(bad ? 5000 : 2200, msg.length * 70)});
  }
  // Its time counts once it's on the screen: one that comes during the splash waits for the tap
  useEffect(() => {
    if (!toast || !splashDismissed) return;
    const t = setTimeout(() => setToast(null), toast.time);
    return () => clearTimeout(t);
  }, [toast, splashDismissed]);

  // Puts an item back where it was, unless it's there again
  const putBack = (list, item, at) => list.some(x => x.id === item.id) ? list : [...list.slice(0, at), item, ...list.slice(at)];

  // Adds a scan or a file to the roster, and lets it be undone
  function applyPlan(plan, update, msg, fromScan, gone = []) {
    const leaves = new Set(gone), whole = roster;
    const added = new Set(plan.news.map(p => p.id));
    const before = new Map(update ? plan.changed.map(p => [p.id, roster.find(o => o.id === p.id)]) : []);
    if (added.size || before.size || leaves.size) window.Sound.play("save");
    setRoster(prev => plan.apply(prev, update).filter(p => !leaves.has(p.id)));
    const found = !fromScan ? [] : plan.apply(roster, update).filter(p => p.isShiny && (added.has(p.id) || (before.has(p.id) && !before.get(p.id).isShiny)));
    // More than a few at once is someone filling in their Box, not what they found today: the Board asks about those
    const unlog = found.length <= 3 ? logNew(found, leaves) : null;
    if (unlog) setNewShiny(found[0]);
    showToast(unlog ? `${msg} · ${unlog.count} in the Shiny Log` : msg, (added.size || before.size || leaves.size) && (() => { unlog?.undo(); setRoster(prev => leaves.size ? whole : prev.filter(p => !added.has(p.id)).map(p => before.get(p.id) || p)); }));
  }

  // ── Shiny Log from the Box ──
  // Shinies that just came into the Box, with their Date Met or today's date (until 4 a.m. it's still the day before, like the week); one the log had under another id keeps its place and day.
  // gone: ids leaving the Box in the same save. Returns {count, undo}, or null if none was new to the log or this
  // person isn't on the shared Board (then the Shiny Log offers them later).
  function logNew(list, gone = new Set()) {
    const S = window.Sync, ids = new Set(list.map(p => p.id)), old = board, me = shared?.name;
    if (!me || shared.broken || !list.length) return null;
    const match = S.matchLog(board, me, [...roster.filter(p => !ids.has(p.id) && !gone.has(p.id)), ...list], lineOf, markOf);
    const pairs = match.pairs.filter(x => ids.has(x.pokemon.id) && (x.sure || !String(x.entry.id).startsWith("shiny_box_")));
    const had = new Set([...match.linked, ...pairs].map(x => x.pokemon.id)), news = list.filter(p => p.isShiny && !had.has(p.id));
    if (!news.length && !pairs.length) return null;
    setBoard(prev => S.logShinies(S.relinkShinies(prev, pairs, markOf), me, news, S.boardDay(new Date()), [], markOf));
    setDayAsked(news.filter(p => !p.metOn).map(p => S.shinyId(p.id)));
    return news.length ? {count: news.length, undo: () => setBoard(prev => S.undoLog(prev, old, me))} : null;
  }
  function tidyLog(match, choice) {
    const old = board, me = shared.name, {add, drop} = choice;
    setBoard(prev => window.Sync.tidyLog(prev, me, match, choice, lineOf, markOf));
    showToast([add.length && `${add.length} added`, drop.length && `${drop.length} taken out`].filter(Boolean).join(" · ") || "They won't be asked about again", () => setBoard(prev => window.Sync.undoLog(prev, old, me)));
  }
  function dateShinies(ids, date) {
    setBoard(prev => ({...prev, shinyLog: prev.shinyLog.map(s => ids.includes(s.id) ? {...s, date, sure: !!date} : s)}));
  }
  // Which of these shinies were found on the day the log gave them; the others lose it
  function confirmShinies(ids, found) {
    const S = window.Sync, old = new Map(board.shinyLog.filter(s => ids.includes(s.id)).map(s => [s.id, s])), met = new Map(roster.filter(p => p.metOn).map(p => [S.shinyId(p.id), p.metOn]));
    setBoard(prev => S.confirmDates(prev, ids, found, s => met.get(s.id)));
    showToast("Dates saved", () => setBoard(prev => ({...prev, shinyLog: prev.shinyLog.map(s => old.get(s.id) || s)})));
  }
  function removeShinies(ids) {
    const gone = board.shinyLog.filter(s => ids.includes(s.id));
    if (!gone.length) return;
    setBoard(prev => ids.reduce(window.Sync.removeShiny, prev));
    showToast(`${gone.length === 1 ? gone[0].species : `${gone.length} shinies`} removed from the log`, () => setBoard(prev => gone.reduce(window.Sync.restoreShiny, prev)));
  }

  function saveToRoster(pokemon) {
    window.Sound.play("save");
    setRoster(prev => {
      const idx = prev.findIndex(p => p.id === pokemon.id);
      if (idx >= 0) {
        const copy = [...prev]; copy[idx] = pokemon; return copy;
      }
      return [...prev, pokemon];
    });
    // Marked shiny now, it goes into the Shiny Log; unmarked, what came from it goes out. Returns whether it was logged.
    const was = roster.find(p => p.id === pokemon.id);
    if (was?.isShiny && !pokemon.isShiny) setBoard(prev => window.Sync.removeShiny(prev, window.Sync.shinyId(pokemon.id)));
    const logged = pokemon.isShiny && !was?.isShiny && logNew([pokemon]);
    if (pokemon.isShiny && !was?.isShiny) setNewShiny(pokemon);
    if (logged && was) showToast(`${pokemon.species} is in the Shiny Log`);
    return !!logged;
  }

  // Add's own Undo: the Pokémon goes, and so does its place in the Shiny Log
  function undoSave(id) {
    removeFromRoster(id);
    setBoard(prev => window.Sync.removeShiny(prev, window.Sync.shinyId(id)));
  }

  function removeFromRoster(id) {
    setRoster(prev => prev.filter(p => p.id !== id));
  }

  function removeWithUndo(id) {
    const at = roster.findIndex(p => p.id === id);
    if (at < 0) return;
    const gone = roster[at];
    removeFromRoster(id);
    showToast(`${gone.name} removed`, () => setRoster(prev => putBack(prev, gone, at)));
  }

  // Something they did to it in the game (Formulas.done), taking its price off the candies and Dream Shards they typed
  // A mint asks first: it can't be taken back in the game, and it changes the Pokémon's numbers
  const [minting, setMinting] = useState(null);
  function didIt(pokemon, change, words, price) { change.minted ? setMinting([pokemon, change, words, price]) : applyIt(pokemon, change, words, price); }
  function applyIt(pokemon, change, words, price) {
    const next = window.Formulas.done(pokemon, change), taken = spendFrom(openWeek().have || {}, pokemon.species, price || {}), takes = takenText(taken);
    const put = have => {
      store.set(WEEK_KEY, JSON.stringify({...(store.json(WEEK_KEY) || {}), have}));
      window.dispatchEvent(new Event("pks-week-saved")); // the cloud copy follows (useCloud)
      window.dispatchEvent(new Event("pks-week-arrived")); // and the screen that is open
    };
    window.Sound.play("save");
    setRoster(prev => prev.map(p => p.id === pokemon.id ? next : p));
    if (takes) put(taken.have);
    showToast(`${pokemon.name} ${words}${takes ? ` · ${takes} less` : ""}`, () => {
      setRoster(prev => prev.map(p => p.id === pokemon.id ? pokemon : p));
      if (!takes) return;
      const have = openWeek().have || {}, line = window.Formulas.candyOf(pokemon.species);
      put({...have, ...(taken.shards ? {shards: (have.shards || 0) + taken.shards} : {}), ...(taken.candy ? {candy: {...have.candy, [line]: (have.candy?.[line] || 0) + taken.candy}} : {})});
    });
  }

  // Patches just one pokemon's ingredient roll in place, from the roster card's
  // quick-edit selects - avoids round-tripping through the full Add/Edit form when
  // fixing many members' ingredients back-to-back.
  function updateIngredient(id, slotKey, value) {
    setRoster(prev => prev.map(p => p.id === id
      ? {...p, ingredients: {...p.ingredients, [slotKey]: value}}
      : p));
  }

  // Backing function for the Bulk Edit table - one cell edit patches one pokemon's
  // one field, so 150+ roster members can be corrected row-by-row without ever
  // leaving the table (no per-Pokémon form navigation).
  function updateRosterField(id, field, value) {
    setRoster(prev => prev.map(p => {
      if (p.id !== id) return p;
      switch (field) {
        case "level": return {...p, level: Math.min(window.SafeData.MAX_LEVEL, Math.max(0, parseInt(value) || 0))};
        case "nature": return {...p, nature: value};
        case "sub10": return {...p, subskills: {...p.subskills, 10: value ? {name: value} : undefined}};
        case "sub25": return {...p, subskills: {...p.subskills, 25: value ? {name: value} : undefined}};
        case "ing30": return {...p, ingredients: {...p.ingredients, "30": value}};
        case "ing60": return {...p, ingredients: {...p.ingredients, "60": value}};
        default: return p;
      }
    }));
  }

  function addToCompare(pokemon) {
    setCompared(prev => [...prev, pokemon]);
  }

  function startEdit(pokemon) {
    scrolls.current[view] = window.scrollY;
    window.history.pushState({view: VIEWS.ADD, edit: true, deep: (window.history.state?.deep || 0) + 1}, "", "#" + VIEWS.ADD);
    setEditTarget(pokemon); setSheet(null); setView(VIEWS.ADD);
    window.scrollTo(0, 0);
  }

  function exportRoster() {
    downloadFile(`pks-roster-${today()}.json`, JSON.stringify(roster, null, 2));
    noteBackup({at: Date.now()});
  }

  // Anything that would break scoring or a screen is refused here, before it reaches the roster.
  const vetEntries = arr => window.SafeData.checkEntries(arr, GAME);

  function planDelivery() {
    const entries = Array.isArray(delivery.entries) ? delivery.entries : [];
    const { valid } = vetEntries(entries);
    return { ...window.Formulas.planImport(roster, valid), rejected: entries.length - valid.length };
  }

  function finishDelivery(plan, accepted) {
    const { id } = delivery;
    handledRef.current = id;
    if (accepted) applyPlan(plan, true, `${plan.news.length} added · ${plan.changed.length} updated`, true);
    setDelivery(null);
    askScanner("done", {id, accepted, news: plan.news.length, updated: plan.changed.length}).catch(() => {});
  }

  function toggleScan() {
    if (scan === "off") return setScan("looking");
    if (scan === "on") askScanner("bye").catch(() => {});
    setDelivery(null);
    setScan("off");
  }

  // gone: the ids of those that weren't in a recording of the whole Box
  function applyScan(entries, gone = []) {
    const plan = window.Formulas.planImport(roster, vetEntries(entries).valid);
    applyPlan(plan, true, `${plan.news.length} added · ${plan.changed.length} updated${gone.length ? ` · ${gone.length} removed` : ""}`, true, gone);
  }

  function scannerPanel() {
    if (scan === "off") return null;
    const plan = delivery && planDelivery();
    return <ScannerPanel status={scan} plan={plan} onClose={toggleScan}
      onAccept={()=>finishDelivery(plan, true)} onDiscard={()=>finishDelivery(plan, false)}/>;
  }

  const [importing, setImporting] = useState(null); // a file waiting for an answer about the Pokémon that differ
  useEffect(() => setImporting(null), [view]);
  const answerImport = update => { setImporting(null); update === null ? showToast("Nothing was brought in") : importing.finish(update); };

  function importRoster(text) {
    try {
      const arr = JSON.parse(text);
      if (!Array.isArray(arr)) throw new Error();
      const { valid, reasons } = vetEntries(arr);
      // Entries already in the roster update it only with an explicit OK.
      const plan = window.Formulas.planImport(roster, valid);
      const { news, changed } = plan;
      const finish = applyChanges => {
        const dupes = valid.length - news.length - (applyChanges ? changed.length : 0);
        const rejected = arr.length - valid.length;
        let msg = `${news.length} imported`;
        if (applyChanges) msg += ` · ${changed.length} updated`;
        if (dupes > 0) msg += ` · ${dupes} already owned`;
        if (rejected > 0) msg += ` · ${rejected} rejected (${Object.entries(reasons).map(([r,c]) => c > 1 ? `${r} ×${c}` : r).join(", ")})`;
        applyPlan(plan, applyChanges, msg);
      };
      if (changed.length) setImporting({count: changed.length, news: news.length, finish}); else finish(false);
    } catch {
      showToast("That isn't a DrowsyCraft file", null, true);
    }
  }

  function addWeek(week) {
    const S = window.Sync, monday = S.mondayOfWeek(week);
    if (monday && board.weeks.some(w => S.mondayOfWeek(w) === monday)) { showToast("That week is already in History", null, true); return false; }
    setBoard(prev => ({...prev, weeks: S.insertWeek(prev.weeks, week)}));
    showToast("Week logged");
    return true;
  }

  function removeWeek(id) {
    const S = window.Sync, before = board;
    if (!before.weeks.some(w => w.id === id)) return;
    setBoard(prev => S.removeWeek(prev, id));
    showToast("Week removed", () => setBoard(prev => S.restoreWeek(prev, before, id)));
  }

  function addShiny(entry) {
    setBoard(prev => ({...prev, shinyLog: [...prev.shinyLog, entry]}));
    showToast("Shiny logged");
  }

  // The account has every week; this device, the ones still to go up or all of them without an account
  async function exportPhotos() {
    const user = cloud.user && window.Cloud.currentUser();
    try {
      const there = user ? await window.Cloud.readPhotos(user) : {}, all = {...there, ...keptPhotos()};
      if (!Object.keys(all).length) return showToast("No weeks kept yet. The first one is kept by itself in a moment");
      downloadFile(`pks-weeks-${today()}.json`, JSON.stringify(window.Photos.toFile(all), null, 2));
      showToast("Copy saved to your downloads");
    } catch (e) { console.warn("Week photo:", e); showToast("Couldn't get your weeks. Try again with internet.", null, true); }
  }

  function exportBoard() {
    downloadFile(`pks-board-${today()}.json`, JSON.stringify(board, null, 2));
  }

  function importBoard(text) {
    const data = readBoard(text), before = board;
    if (!data) return showToast("That isn't a DrowsyCraft board file", null, true);
    setBoard(data);
    showToast(`Board imported · ${data.weeks.length} ${data.weeks.length === 1 ? "week" : "weeks"}`, () => setBoard(before));
  }

  // ── Saved data that couldn't be read ──
  function forgetDamage(key) {
    // The good part replaces the damaged original
    store.set(key, JSON.stringify(key === ROSTER_KEY ? roster : board));
    store.remove(DAMAGED[key]);
    setDamaged(list => list.filter(k => k !== key));
  }

  function bringBack(list) {
    const plan = window.Formulas.planImport(roster, list);
    setRoster(prev => plan.apply(prev, false));
    store.remove(DAMAGED[ROSTER_KEY]);
    setDamaged(keys => keys.filter(k => k !== ROSTER_KEY));
    showToast(`${plan.news.length} Pokémon are back`);
  }

  function dataNotices() {
    const point = damaged.includes(ROSTER_KEY) ? store.json(RESTORE_KEY) : null;
    const saved = point ? window.SafeData.readRoster(JSON.stringify(point.list)).list : [];
    const missing = saved.filter(p => !roster.some(o => o.id === p.id));
    const keepFile = key => ["Save the damaged file", () => downloadFile(`damaged-${key}-${today()}.json`, store.get(DAMAGED[key]) || store.get(key) || "")];
    // What went wrong always shows; the rest one at a time, the most important first
    const wrong = rosterUnsaved || boardUnsaved || damaged.length > 0 || !!cloud.refused, calm = !wrong && !cloud.ask;
    return (
      <React.Fragment>
        {(rosterUnsaved || boardUnsaved) && (
          <Notice tone="warn" title="Your changes aren't being saved"
            actions={[["Save a copy now", () => { if (rosterUnsaved) exportRoster(); if (boardUnsaved) exportBoard(); }]]}>
            This device has no room left for DrowsyCraft, or the browser blocks it from saving. Save a copy before closing, then free up some space.
          </Notice>
        )}
        {damaged.includes(ROSTER_KEY) && (
          <Notice tone="warn" title={roster.length ? "Some of your Box couldn't be read" : "Your saved Box couldn't be read"}
            actions={[...(missing.length ? [[`Bring back ${missing.length} Pokémon`, () => bringBack(missing)]] : []), keepFile(ROSTER_KEY), ["Continue without them", () => forgetDamage(ROSTER_KEY)]]}>
            {missing.length ? `There's a copy from ${shortDate(window.Sync.groupDay(new Date(point.at)))} on this device. Changes made after that may be missing.`
              : "There's no copy on this device. If you saved one before, bring it in from Settings."}
          </Notice>
        )}
        {damaged.includes(BOARD_KEY) && (
          <Notice tone="warn" title="Your saved Board couldn't be read" actions={[keepFile(BOARD_KEY), ["Continue without it", () => forgetDamage(BOARD_KEY)]]}>
            If you saved one before, bring it in from Settings.
          </Notice>
        )}
        {cloud.ask && (
          <Notice tone="info" icon="cloud" title="Your account already has a Box"
            actions={[["Join them", () => cloud.choose("join"), "Keeps everyone"],
              [`Use the account's ${cloud.ask.cloud}`, () => cloud.choose("cloud"), cloud.ask.losses?.cloud > 0 && `Removes ${cloud.ask.losses.cloud} from this device`],
              [`Use this device's ${cloud.ask.local}`, () => cloud.choose("local"), cloud.ask.losses?.local > 0 && `Removes ${cloud.ask.losses.local} from the account`]]}>
            Your account has {cloud.ask.cloud} Pokémon and this device {cloud.ask.local}. Joining keeps everyone; if the same Pokémon differs, the account's wins. Both will then match, and you can undo it for a few seconds.
          </Notice>
        )}
        {cloud.refused && (
          <Notice tone="warn" title="This account can't sync yet"
            actions={[["Try another account", cloud.signIn], ["Not now", cloud.dismissRefused]]}>
            {cloud.refused} isn't one of DrowsyCraft's invited players. Ask whoever invited you to add it, or sign in with another Google account.
          </Notice>
        )}
        {calm && !updateReady && view === VIEWS.BOARD && !menuKnown && (
          <div role="status" className="notice-line phone-only">
            <span>The app opens here, on the Board. What you use most is in the bar below, and the rest in Menu.</span>
            <button className="btn quiet" onClick={()=>{ store.set(MENU_KNOWN, "1"); setMenuKnown(true); }}>Got it</button>
          </div>
        )}
        {calm && updateReady && (
          <div role="status" className="notice-line">
            <span>A new version of DrowsyCraft is ready</span>
            <button className="btn" onClick={()=>scanNow.state?.busy || scanNow.state?.done ? showToast("Finish your scan first. Updating now would lose it.", null, true) : window.location.reload()}>Update</button>
          </div>
        )}
        {calm && !updateReady && scan === "off" && view === VIEWS.ROSTER && !cloud.user && window.SafeData.needsBackup({count: roster.length, savedAt: backup.at, changedAt: +store.get(CHANGED_KEY), snoozedUntil: backup.snoozedUntil}, Date.now()) && (
          <Notice tone="info" compact title="Keep a copy of your Box"
            actions={[["Save a copy", () => { exportRoster(); showToast("Copy saved to your downloads"); }], ["Later", () => noteBackup({snoozedUntil: Date.now() + 7 * 864e5})]]}>
            Your {roster.length} Pokémon are only on this device.
          </Notice>
        )}
      </React.Fragment>
    );
  }

  const rosterIds = new Set(roster.map(p => p.id));

  // The Board belongs to the group: shown once someone signs in or has weeks logged
  const showBoard = !!(cloud.user || shared || board.weeks.length || board.shinyLog.length);
  // The screen the app opens on, which the name at the top goes back to. With a Board, Home is "My week", so there's only one start
  const START = showBoard ? VIEWS.BOARD : VIEWS.HOME;
  useEffect(() => {
    const swap = to => { window.history.replaceState({view: to, deep: 0}, "", "#" + to); setView(to); };
    if (view === VIEWS.BOARD && !showBoard) swap(VIEWS.HOME);
    // On a new device the account can take a moment: while the welcome is still up, the Board is back in time
    else if (view === VIEWS.HOME && showBoard && openedPlain.current && !splashDismissed) swap(VIEWS.BOARD);
  }, [view, showBoard]);
  useEffect(() => {
    const name = view === VIEWS.HOME && showBoard ? "My week" : SCREEN_TITLES[view];
    document.title = window.Spanish.say(name ? `${name} · DrowsyCraft` : "DrowsyCraft · Pokémon Sleep companion");
    document.body.dataset.view = view;
  }, [view, gameLoaded, showBoard]);
  // Every screen has one name and one place: these groups are the sidebar on a computer, and Menu on a phone
  const SCREENS = {
    [VIEWS.HOME]: "poke-home", [VIEWS.BOARD]: "poke-trophy", [VIEWS.TEAM]: "poke-dream", [VIEWS.EVENTS]: "moon-stars", [VIEWS.PLAN]: "map-trifold", [VIEWS.DISHES]: "cooking-pot",
    [VIEWS.ROSTER]: "poke-roster", [VIEWS.ADD]: "poke-add", [VIEWS.MISSING]: "poke-search", [VIEWS.COMPARE]: "poke-compare", [VIEWS.SEEDS]: "plant", [VIEWS.GO]: "hand-waving", [VIEWS.NAP]: "island", [VIEWS.SETTINGS]: "gear-six",
  };
  const screen = id => ({id, icon: SCREENS[id], label: id === VIEWS.HOME ? (showBoard ? "My week" : "Home") : SCREEN_TITLES[id]});
  const GROUPS = [
    ["This week", [...(showBoard ? [VIEWS.BOARD] : []), VIEWS.HOME, VIEWS.TEAM, VIEWS.EVENTS, VIEWS.PLAN, VIEWS.DISHES]],
    ["My Box", [VIEWS.ROSTER, VIEWS.ADD, VIEWS.MISSING, VIEWS.NAP]],
    ["Help me choose", [VIEWS.COMPARE, VIEWS.SEEDS, VIEWS.GO]],
    ["App", [VIEWS.SETTINGS]],
  ].map(([title, ids]) => [title, ids.map(screen)]);
  // The phone's bar: where the app opens, the three used most, and Menu, which has the rest
  const TABS = [START, VIEWS.ROSTER, VIEWS.ADD, VIEWS.TEAM].map(id => ({...screen(id), main: id === VIEWS.ADD}));
  const MENU = GROUPS.map(([title, list]) => [title, list.filter(n => !TABS.some(t => t.id === n.id))]).filter(([, list]) => list.length);
  // Editing starts from the Box, so that's the one lit up
  const lit = view === VIEWS.ADD && editTarget ? VIEWS.ROSTER : view, inMenu = !TABS.some(t => t.id === lit);
  if (gameError) return (
    <main className="load-error">
      <Empty title="DrowsyCraft couldn't load" action="Try again" onAction={()=>window.location.reload()}>Check your internet connection. Your saved Pokémon are safe on this device.</Empty>
    </main>
  );

  const cover = "./holiday-friends.jpg";
  if (!splashDismissed) return (
    <button ref={splashRef} className={`splash-screen${splashFading ? " splash-fade-out" : ""}`} onClick={leaveSplash} aria-disabled={!gameLoaded}>
      <img src={cover} alt="" className="splash-around"/>
      <img src={cover} alt=""/>
      <span className="splash-words"><b className="display">DrowsyCraft</b>{gameLoaded ? <span className="splash-tap">Tap to continue</span> : <><Icon name="moon-stars" size={18}/> Putting your week together&hellip;</>}</span>
    </button>
  );

  return (
    <div style={{minHeight:"100vh"}}>
      <a className="skip-link" href="#content" onClick={e => { e.preventDefault(); document.getElementById("content")?.focus(); }}>Skip to content</a>

      {importing && (
        <Ask title={importing.count === 1 ? "1 Pokémon is different in this file" : `${importing.count} Pokémon are different in this file`} onClose={()=>answerImport(null)}
          actions={[["Keep mine", ()=>answerImport(false)], ["Use the file's", ()=>answerImport(true)], ["Cancel", ()=>answerImport(null)]]}>
          They're already in your Box with other details, like their level.{importing.news > 0 && ` ${importing.news === 1 ? "The new one goes" : `The ${importing.news} new ones go`} in either way.`}
        </Ask>
      )}
      {minting && <MintAsk pokemon={minting[0]} change={minting[1]} onClose={()=>setMinting(null)} onYes={()=>{ applyIt(...minting); setMinting(null); }}/>}
      {more && <MenuSheet groups={MENU} view={view} go={go} onClose={()=>window.history.back()}/>}
      {newShiny && <ShinyMoment key={newShiny.id} species={newShiny.species} onEnd={()=>setNewShiny(null)}/>}
      {!newShiny && shared?.name && <FoundToday entries={window.Sync.unsureShinies(board, shared.name).filter(s => dayAsked.includes(s.id))} onConfirm={confirmShinies} onClose={()=>setDayAsked([])}/>}
      {toast && <Toast msg={toast.msg} onUndo={toast.undo} bad={toast.bad}/>}

      <div style={{position:"sticky",top:0,zIndex:20}}>
      <header style={{background:"var(--surface)",borderBottom:"1px solid var(--border)",
        padding:"8px 16px",
        display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <button onClick={()=>go(START)} aria-label={showBoard ? "DrowsyCraft, go to the Board" : "DrowsyCraft, go to Home"} style={{display:"flex",alignItems:"center",gap:8,fontSize:18,fontWeight:800,color:"var(--text-primary)",background:"none",border:"none",minHeight:44}}>
          <img src="./icon-header.png" alt="" width={32} height={32} style={{borderRadius:"50%"}}/> <span className="brand">DrowsyCraft</span>
        </button>
        <div style={{display:"flex",alignItems:"center",gap:6}}>
          <button className="round-button" role="switch" aria-checked={soundOn} aria-label="Sounds" title={soundOn ? "Sounds on" : "Sounds off"}
            onClick={()=>{ window.Sound.setOn(!soundOn); setSoundOn(!soundOn); showToast(soundOn ? "Sounds off" : "Sounds on"); }}>
            <BarArt of="sound" off={!soundOn}/>
          </button>
          <button className="round-button" onClick={()=>setTheme(t => t === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
            <BarArt of="theme"/>
          </button>
        </div>
      </header>
      {(view !== VIEWS.ADD || editTarget || addTab !== "scan") && <ScanBar onOpen={() => { setAddTab("scan"); if (view !== VIEWS.ADD || editTarget) go(VIEWS.ADD); }}/>}
      </div>

      <nav className="app-nav" aria-label="Main menu">
        <div className="tabs">{TABS.map(n => (
          <ScreenLink key={n.id} to={n.id} onGo={go} data-active={lit === n.id} data-main={n.main || undefined} aria-current={lit === n.id ? "page" : undefined}>
            <span>{BAR_ART.includes(n.id) ? <BarArt of={n.id}/> : <ScreenArt of={n.id}/>}</span>
            <span>{n.id === VIEWS.ADD ? "Add" : n.label}</span>
          </ScreenLink>
        ))}
          <button className="tab-menu" aria-haspopup="dialog" data-active={inMenu} onClick={openMore}><span><BarArt of="more"/></span><span>Menu</span></button>
        </div>
        <div className="side">
          {GROUPS.map(([title, list]) => (
            <div key={title} role="group" aria-label={title}>
              <p aria-hidden="true">{title}</p>
              {list.map(n => (
                <ScreenLink key={n.id} to={n.id} onGo={go} data-active={lit === n.id} aria-current={lit === n.id ? "page" : undefined}>
                  <span>{BAR_ART.includes(n.id) ? <BarArt of={n.id}/> : <ScreenArt of={n.id}/>}</span>
                  <span>{n.label}</span>
                </ScreenLink>
              ))}
            </div>
          ))}
        </div>
        <p className="nav-foot">Unofficial fan app<br/><a href="./privacy.html">Privacy</a></p>
      </nav>

      <main className="app-content" id="content" tabIndex={-1}>
        {dataNotices()}
        <ErrorGuard key={view}>
        {(view === VIEWS.SETTINGS || delivery) && scannerPanel()}
        {view === VIEWS.HOME && <HomeView onBack={showBoard ? ()=>goBack(START) : null} roster={roster} onGo={go} onImport={importRoster} onSignIn={cloud.ready && !cloud.user ? cloud.signIn : null} signingIn={cloud.status === "starting"} shared={shared} board={board}/>}
        {view === VIEWS.ADD && editTarget && (
          <AddView key={editTarget.id} onSave={saveToRoster} editTarget={editTarget} roster={roster} onDoneEdit={() => goBack(VIEWS.ROSTER)}/>
        )}
        {view === VIEWS.COMPARE && (
          <CompareView onBack={()=>goBack(VIEWS.ROSTER)} compared={compared} roster={roster} onChange={setCompared} onAddToRoster={p => { saveToRoster(p); }}
            rosterIds={rosterIds} onClear={()=>{ const before = compared; setCompared([]); showToast("Comparison cleared", () => setCompared(before)); }}
            onGoAdd={()=>go(VIEWS.ADD)}/>
        )}
        {view === VIEWS.EVENTS && <EventsView roster={roster} onBack={()=>goBack(START)} onGo={go} onOpen={id=>go(VIEWS.ROSTER, id)}/>}
        {view === VIEWS.NAP && <NapIslandView roster={roster} onBack={()=>goBack(START)} onGoAdd={()=>go(VIEWS.ADD)} onOpen={id=>go(VIEWS.ROSTER, id)} notify={showToast}/>}
        {view === VIEWS.SEEDS && <SeedsView roster={roster} onBack={()=>goBack(VIEWS.ROSTER)} onGoAdd={()=>go(VIEWS.ADD)} onOpen={id=>go(VIEWS.ROSTER, id)}/>}
        {view === VIEWS.PLAN && <IslandPlanView roster={roster} onBack={()=>goBack(VIEWS.TEAM)} onGoAdd={()=>go(VIEWS.ADD)} onOpen={id=>go(VIEWS.ROSTER, id)}/>}
        {view === VIEWS.DISHES && <DishesView roster={roster} onBack={()=>goBack(VIEWS.TEAM)} onChangeWeek={()=>{ changeWeekFirst = true; go(VIEWS.TEAM); }} onGoAdd={()=>go(VIEWS.ADD)} onOpen={id=>go(VIEWS.ROSTER, id)}/>}
        {view === VIEWS.GO && <WhoCanGoView notify={showToast} roster={roster} onBack={()=>goBack(VIEWS.ROSTER)} onOpen={id=>go(VIEWS.ROSTER, id)} onCompare={list=>{ compareAt = "now"; setCompared(list); go(VIEWS.COMPARE); }}/>}
        {view === VIEWS.ROSTER && (
          <RosterView roster={roster} cloud={cloud} onRemove={removeWithUndo} onEdit={startEdit}
            openId={sheet} onOpen={openSheet} onClose={()=>goBack(VIEWS.ROSTER)} onGo={go}
            onGoAdd={()=>go(VIEWS.ADD)} onImport={importRoster}
            onUpdateIngredient={updateIngredient} onUpdateField={updateRosterField} onDone={didIt}/>
        )}
        {view === VIEWS.SETTINGS && (
          <SettingsView onBack={()=>goBack(START)} cloud={cloud} roster={roster} savedAt={backup.at} onExport={()=>{ exportRoster(); showToast("Copy saved to your downloads"); }} onImport={importRoster} onExportPhotos={exportPhotos}
            showBoard={showBoard} shared={shared} notify={showToast} onExportBoard={()=>{ exportBoard(); showToast("Copy saved to your downloads"); }} onImportBoard={importBoard}
            theme={theme} onTheme={()=>setTheme(t => t === "dark" ? "light" : "dark")} sound={soundOn} onSound={()=>{ window.Sound.setOn(!soundOn); setSoundOn(!soundOn); }}
            onScan={toggleScan} scanning={scan !== "off"}/>
        )}
        {view === VIEWS.MISSING && <MissingView onBack={()=>goBack(START)} roster={roster} onGoAdd={()=>go(VIEWS.ADD)} onOpen={id=>go(VIEWS.ROSTER, id)}/>}
        {view === VIEWS.TEAM && (
          <DreamTeamView roster={roster} group={group} onDone={didIt} onOpen={id=>go(VIEWS.ROSTER, id)} onGoAdd={()=>go(VIEWS.ADD)} onGoPlan={()=>go(VIEWS.PLAN)} onGoDishes={()=>go(VIEWS.DISHES)}/>
        )}
        {view === VIEWS.BOARD && (
          <BoardView onGo={go} board={board} onAddWeek={addWeek} onRemoveWeek={removeWeek}
            shiny={{onAdd: addShiny, onTidy: tidyLog, onDate: dateShinies, onConfirm: confirmShinies, onRemove: removeShinies}} roster={roster}
            shared={shared} cloud={cloud} setBoard={setBoard} notify={showToast}/>
        )}
        </ErrorGuard>
        {(addOpened || view === VIEWS.ADD) && (
          <div hidden={view !== VIEWS.ADD || !!editTarget}>
            <ErrorGuard>
              <AddView onSave={saveToRoster} onCompareAdd={addToCompare} onUndo={undoSave} roster={roster} tab={addTab} setTab={setAddTab}
                onApplyScan={applyScan} onSaveCopy={exportRoster} scanning={scan !== "off"} scanPanel={delivery || view !== VIEWS.ADD ? null : scannerPanel()} onScan={toggleScan}/>
            </ErrorGuard>
          </div>
        )}
      </main>
    </div>
  );
}

ReactDOM.render(<ErrorGuard whole><App/></ErrorGuard>, document.getElementById("root"));
