const { useState, useEffect, useRef } = React;

// ── Tier config ───────────────────────────────────────────────────────────────
const TIER_COLORS = { S:"var(--tier-s)", A:"var(--tier-a)", B:"var(--tier-b)", C:"var(--tier-c)", D:"var(--tier-d)" };
const TIER_BG = { S:"var(--tier-s-bg)", A:"var(--tier-a-bg)", B:"var(--tier-b-bg)", C:"var(--tier-c-bg)", D:"var(--tier-d-bg)" };
// Pure scoring/team-building formulas live in formulas.js (loaded as a plain <script>
// before this file - see index.html) so they can be covered by node --test without a
// build step. This app only wires them to GAME/UI; never redefine them here.
const { TIER_SCORES, SLOT_WEIGHTS, SLOT_LEVELS, getTier, isSubskillLocked,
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
const VIEWS = { ADD:"add", COMPARE:"compare", ROSTER:"roster", POKEDEX:"pokedex", TEAM:"team", BOARD:"board" };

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
  // A party list
  "poke-roster": <g><Ball x={5} y={4.6} r={3.6}/><Ball x={5} y={12} r={3.6}/><Ball x={5} y={19.4} r={3.6}/><rect x="11" y="3.1" width="12" height="3" rx="1.5"/><rect x="11" y="10.5" width="12" height="3" rx="1.5"/><rect x="11" y="17.9" width="12" height="3" rx="1.5"/></g>,
  // The classic Pokédex
  "poke-dex": <g><path fillRule="evenodd" d="M6 1h12a2.6 2.6 0 0 1 2.6 2.6v16.8A2.6 2.6 0 0 1 18 23H6a2.6 2.6 0 0 1-2.6-2.6V3.600A2.600 2.600 0 0 1 6 1zM8 2.800a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400zM6.600 10h10.800v6H6.600zM14.300 17.400v1.300H13v1.500h1.300v1.300h1.500v-1.300h1.300v-1.500h-1.300v-1.300z"/><circle cx="8" cy="5.500" r="1.500"/><rect x="7.900" y="11.300" width="8.200" height="3.400" rx=".6" opacity=".55"/><g fill="var(--icon-bg, var(--surface))"><circle cx="13" cy="4.300" r=".9"/><circle cx="15.600" cy="4.300" r=".9"/><circle cx="18.200" cy="4.300" r=".9"/><rect x="6.600" y="18.700" width="4" height="1.400" rx=".7"/></g></g>,
  // A Poké Ball asleep in the moon
  "poke-dream": <g><path d="M11.500 1.500A10.700 10.700 0 1 0 22.600 14.600 8.700 8.700 0 0 1 11.500 1.500z" opacity=".55"/><Ball x={17} y={8} r={5.800}/></g>,
  // Trophy with a Poké Ball
  "poke-trophy": <g><path fillRule="evenodd" d="M5.500 1.500h13v2H22v3a5 5 0 0 1-4.300 5 6.500 6.500 0 0 1-4.200 3.300v3.700H17a1 1 0 0 1 1 1v3H6v-3a1 1 0 0 1 1-1h3.500v-3.700a6.500 6.500 0 0 1-4.200-3.300A5 5 0 0 1 2 6.500v-3h3.500zm-1.700 3.700v1.300a3.200 3.200 0 0 0 1.700 2.800V5.200zm16.400 0h-1.700v4.100a3.200 3.200 0 0 0 1.700-2.800z"/><circle cx="12" cy="7.600" r="4.900" fill="var(--icon-bg, var(--surface))"/><Ball x={12} y={7.600} r={4.200}/></g>,
};

function Icon({name, size, style}) {
  if (POKE_ICONS[name]) return <svg viewBox="0 0 24 24" width={size||16} height={size||16} fill="currentColor" aria-hidden="true" style={{flexShrink:0,...style}}>{POKE_ICONS[name]}</svg>;
  return <i className={`ph-fill ph-${name}`} style={{fontSize:size||16,lineHeight:1,...style}} aria-hidden="true"/>;
}

function PokemonSprite({species, size, isShiny}) {
  const [broken, setBroken] = useState(false);
  const url = spriteUrl(species, isShiny);
  const s = size || 40;
  if (!url || broken) {
    return (
      <div style={{width:s,height:s,borderRadius:"50%",background:"var(--surface-alt)",
        border:"1px solid var(--border)",display:"flex",alignItems:"center",justifyContent:"center",
        flexShrink:0,fontSize:s*0.4,fontWeight:700,color:"var(--text-muted)",position:"relative"}}>
        {species?.[0] || "?"}
        {isShiny && <Icon name="sparkle" size={s*0.32} style={{position:"absolute",top:-2,right:-2,color:"var(--tier-s)"}}/>}
      </div>
    );
  }
  return (
    <div style={{width:s,height:s,borderRadius:"50%",background:"var(--surface-alt)",
      border:`1px solid ${isShiny?"var(--tier-s)":"var(--border)"}`,overflow:"hidden",flexShrink:0,position:"relative"}}>
      <img src={url} alt={species} loading="lazy" onError={()=>setBroken(true)}
        style={{width:"100%",height:"100%",objectFit:"contain"}}/>
      {isShiny && <Icon name="sparkle" size={s*0.32} style={{position:"absolute",top:-2,right:-2,color:"var(--tier-s)",
        filter:"drop-shadow(0 0 2px var(--surface))"}}/>}
    </div>
  );
}

function SubskillBadge({name, locked, level}) {
  if (!name) return null;
  const tier = getTier(name);
  return (
    <div style={{display:"flex",alignItems:"center",gap:6,padding:"5px 10px",borderRadius:8,
      background:locked?"var(--surface-alt)":TIER_BG[tier],
      border:`1px solid ${locked?"var(--border)":TIER_COLORS[tier]}`,
      opacity:locked?0.6:1,marginBottom:5}}>
      {locked
        ? <Icon name="lock" size={12} style={{color:"var(--text-muted)"}}/>
        : <span style={{fontSize:10,fontWeight:700,color:TIER_COLORS[tier],
            fontFamily:"'JetBrains Mono', monospace",minWidth:14}}>{tier}</span>}
      <span style={{fontSize:11,color:locked?"var(--text-muted)":"var(--text-primary)"}}>{name}</span>
      <span style={{fontSize:9,color:"var(--text-secondary)",marginLeft:"auto",fontFamily:"'JetBrains Mono', monospace"}}>Lv.{level}</span>
    </div>
  );
}

function RadarBar({label, value, max, color}) {
  return (
    <div style={{marginBottom:6}}>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:2}}>
        <span style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>{label}</span>
        <span style={{fontSize:10,color,fontFamily:"'JetBrains Mono', monospace",fontWeight:700}}>{value}</span>
      </div>
      <div style={{height:4,background:"var(--surface-alt)",borderRadius:2}}>
        <div style={{height:"100%",width:`${Math.min(100,(value/max)*100)}%`,background:color,borderRadius:2}}/>
      </div>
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
  warn: ["var(--danger-bg)", "var(--danger)", "warning"],
  info: ["var(--accent-soft)", "var(--accent)", "floppy-disk"],
};
// A message that stays until it's dealt with. actions: [label, onClick], the first is the main one.
function Notice({tone, title, children, actions}) {
  const [bg, line, icon] = NOTICE_TONES[tone];
  return (
    <section role={tone === "warn" ? "alert" : "status"} style={{background:bg,border:`1px solid ${line}`,borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:16}}>
      <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
        <Icon name={icon} size={20} style={{color:tone === "warn" ? "var(--danger)" : "var(--accent-strong)",marginTop:1}}/>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:15,fontWeight:700}}>{title}</div>
          <div style={{fontSize:14,lineHeight:1.45,marginTop:2}}>{children}</div>
        </div>
      </div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}>
        {actions.map(([label, onClick], i) => (
          <button key={label} onClick={onClick} style={{flex:"1 1 130px",padding:"11px 14px",borderRadius:"var(--radius-pill)",fontSize:14,fontWeight:700,
            border:`1px solid ${i ? "var(--border-strong)" : "var(--accent)"}`,background:i ? "var(--surface)" : "var(--accent)",color:i ? "var(--text-primary)" : "var(--on-accent)"}}>{label}</button>
        ))}
      </div>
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
          actions={[["Reload DrowsyCraft", () => window.location.reload()], ...(text ? [["Save a copy of my roster", () => downloadFile(`pks-roster-${today()}.json`, text)]] : [])]}>
          {text ? "Your saved Pokémon are still on this device." : "Reloading usually fixes it."}{this.props.whole ? "" : " You can also keep using the other screens."}
        </Notice>
      </div>
    );
  }
}

function Toast({msg, onUndo}) {
  return (
    <div role="status" style={{position:"fixed",top:70,left:"50%",transform:"translateX(-50%)",
      background:"var(--success)",color:"var(--on-danger)",padding:"10px 20px",
      borderRadius:20,fontSize:13,fontWeight:600,zIndex:100,
      boxShadow:"0 4px 16px rgba(43,36,23,0.2)",width:"max-content",maxWidth:"calc(100vw - 32px)",display:"flex",alignItems:"center",gap:12}}>
      <span style={{flex:1}}>{msg}</span>
      {onUndo && <button onClick={onUndo} style={{padding:"8px 16px",borderRadius:"var(--radius-pill)",border:"none",background:"var(--surface)",color:"var(--text-primary)",fontSize:14,fontWeight:700}}>Undo</button>}
    </div>
  );
}

// Lets a roster card's ingredient rolls be corrected in place - no need to open the
// full Add/Edit form - since the desktop grid is built to review/fix many members'
// ingredients back-to-back while testing dish recommendations. Only rendered where
// onUpdateIngredient is supplied (roster-backed views); read-only elsewhere (Compare/Team).
function IngredientQuickEdit({pokemon, speciesData, onUpdateIngredient}) {
  const level = parseInt(pokemon.level) || 0;
  const baseIngredient = speciesData.ingredient0[0]?.ingredient;
  const base = [...new Set(speciesData.ingredient0.map(i=>i.ingredient))].join(", ");
  const slots = [["30", 30, "ingredient30"], ["60", 60, "ingredient60"]];
  return (
    <div style={{marginTop:14}}>
      <div style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:8,
        letterSpacing:"0.08em"}}>INGREDIENTS{onUpdateIngredient ? " (quick edit)" : ""}</div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <div style={{flex:"1 1 100px"}}>
          <div style={{fontSize:9,color:"var(--text-muted)",fontFamily:"'JetBrains Mono', monospace",marginBottom:3}}>BASE</div>
          <div style={{display:"flex",alignItems:"center",gap:6,padding:"8px 10px",background:"var(--surface-alt)",
            border:"1px solid var(--border)",borderRadius:8,fontSize:11,color:"var(--text-secondary)"}}>
            <IngredientIcon name={baseIngredient} size={15}/> {base}
          </div>
        </div>
        {slots.map(([key, slotLevel, gameKey]) => {
          const locked = level < slotLevel;
          const options = [...new Set(speciesData[gameKey].map(i=>i.ingredient))];
          const value = pokemon.ingredients?.[key] || "";
          if (!onUpdateIngredient) {
            return (
              <div key={key} style={{flex:"1 1 100px"}}>
                <div style={{fontSize:9,color:"var(--text-muted)",fontFamily:"'JetBrains Mono', monospace",marginBottom:3}}>
                  LV.{slotLevel}{locked ? " (locked)" : ""}
                </div>
                <div style={{display:"flex",alignItems:"center",gap:6,padding:"8px 10px",background:"var(--surface-alt)",
                  border:"1px solid var(--border)",borderRadius:8,fontSize:11,color:locked?"var(--text-muted)":"var(--text-secondary)"}}>
                  {!locked && <IngredientIcon name={value} size={14}/>}
                  {locked ? "—" : (value || "unknown")}
                </div>
              </div>
            );
          }
          return (
            <div key={key} style={{flex:"1 1 130px"}}>
              <IngredientPicker label={`Lv.${slotLevel}`} value={value} options={options} locked={locked}
                onChange={v=>onUpdateIngredient(pokemon.id, key, v)}/>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PokemonCard({pokemon, rank, isWinner, onAddToRoster, inRoster, onRemoveFromRoster, onEdit, onUpdateIngredient, collapsible, role, defaultOpen, comparison, powerTarget}) {
  const power = comparison ? comparison.power : powerOf(pokemon, powerTarget);
  const barMax = comparison ? comparison.max : Math.max(1, power.berries, power.ingredients, power.skill);
  const rankLabels = ["#1 RECOMMENDED","#2","#3","#4","#5"];
  const nat = (!pokemon.minted && GAME?.natures?.[pokemon.nature]) || {};
  const speciesData = GAME?.species?.[pokemon.species];
  const [open, setOpen] = useState(!collapsible || !!defaultOpen);
  const [confirmRemove, setConfirmRemove] = useState(false);

  return (
    <div style={{
      background:isWinner?"var(--accent-soft)":"var(--surface)",
      border:`${isWinner?2:1}px solid ${isWinner?"var(--accent)":"var(--border)"}`,
      borderRadius:"var(--radius-card)",padding:collapsible && !open ? "12px 16px" : 20,
      boxShadow:"var(--shadow-card)",
      position:"relative",marginBottom:collapsible ? 10 : 20}}>

      {rank !== undefined && (
        <div style={{position:"absolute",top:-10,left:16,
          background:rank===0?"var(--accent)":"var(--border-strong)",color:rank===0?"var(--on-accent)":"var(--text-primary)",
          fontSize:10,fontWeight:700,padding:"3px 10px",borderRadius:20}}>
          {rankLabels[rank]||`#${rank+1}`}
        </div>
      )}
      {role && (
        <div title={pokemon.pickReason || undefined}
          style={{position:"absolute",top:-10,right:16,zIndex:5,
          background:"var(--surface)",border:"1px solid var(--border-strong)",
          fontSize:10,fontWeight:600,padding:"3px 10px",borderRadius:20,
          color:"var(--text-primary)",fontFamily:"'JetBrains Mono', monospace",display:"flex",alignItems:"center",gap:4,
          cursor:pokemon.pickReason?"help":"default"}}>
          <Icon name={ROLE_ICONS[role]||"star"} size={11}/> {role}
        </div>
      )}

      <div onClick={collapsible ? ()=>setOpen(o=>!o) : undefined}
        style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",
        marginTop:rank!==undefined||role?8:0,marginBottom:open?16:0,
        cursor:collapsible?"pointer":"default",gap:10}}>
        <div style={{display:"flex",alignItems:"center",gap:10,minWidth:0}}>
          <PokemonSprite species={pokemon.species} size={collapsible && !open ? 36 : 44} isShiny={pokemon.isShiny}/>
          <div style={{minWidth:0}}>
            <div className="display" style={{fontSize:collapsible && !open ? 15 : 20,fontWeight:700,color:"var(--text-primary)",
              overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{pokemon.name}</div>
            <div style={{fontSize:12,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>
              {pokemon.species} · Lv.{pokemon.level} ·{" "}
              <span style={{color:SPECIALTY_COLOR[pokemon.specialty]||"inherit"}}>{pokemon.specialty}</span>
            </div>
            {open && pokemon.berry && (
              <div style={{display:"flex",alignItems:"center",gap:4,fontSize:10,color:"var(--text-muted)",fontFamily:"'JetBrains Mono', monospace",marginTop:2}}>
                <Icon name="cherries" size={11}/> {pokemon.berry} · {pokemon.mainSkill} {pokemon.mainSkillLevel ? `Lv.${pokemon.mainSkillLevel}` : ""}
              </div>
            )}
          </div>
        </div>
        <div style={{textAlign:"right",display:"flex",alignItems:"center",gap:10,flexShrink:0}}>
          <div>
            <div style={{fontSize:collapsible && !open ? 12 : 14,fontWeight:600,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>
              {(pokemon.rp||0).toLocaleString()}
            </div>
            <div style={{fontSize:10,color:"var(--text-muted)",fontFamily:"'JetBrains Mono', monospace"}}>RP</div>
          </div>
          <div>
            <div className="display" style={{fontSize:collapsible && !open ? 16 : 21,fontWeight:700,color:"var(--accent-strong)"}}>
              {Math.round(power.total).toLocaleString()}
            </div>
            <div style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>{!comparison && powerTarget > pokemon.level ? `AT LV.${powerTarget}` : "POWER"}</div>
          </div>
          {collapsible && (
            <Icon name={open?"caret-up":"caret-down"} size={16} style={{color:"var(--text-muted)"}}/>
          )}
        </div>
      </div>

      {open && (
      <React.Fragment>
      <div style={{background:"var(--surface-alt)",borderRadius:10,padding:12,marginBottom:14}}>
        <RadarBar label="BERRIES"     value={Math.round(power.berries)}     max={barMax} color="var(--specialty-berries)"/>
        <RadarBar label="INGREDIENTS" value={Math.round(power.ingredients)} max={barMax} color="var(--specialty-ingredients)"/>
        <RadarBar label={`MAIN SKILL (LV.${power.skillLevel || 1})`} value={Math.round(power.skill)} max={barMax} color="var(--specialty-skills)"/>
        {comparison ? (
          <React.Fragment>
            {comparison.mintTotal >= comparison.power.total * 1.03 && (
              <div style={{display:"flex",alignItems:"center",gap:5,marginTop:8,fontSize:11,color:"var(--success)"}}>
                <Icon name="leaf" size={13}/> With a mint: {Math.round(comparison.mintTotal).toLocaleString()} (+{Math.round((comparison.mintTotal / comparison.power.total - 1) * 100)}%)
              </div>
            )}
          </React.Fragment>
        ) : (
          <RadarBar label="CARRY LIMIT" value={pokemon.carryLimit||0} max={60} color="var(--text-secondary)"/>
        )}
      </div>

      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12,padding:"6px 10px",
        background:"var(--surface-alt)",borderRadius:8,flexWrap:"wrap"}}>
        <span style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>NATURE</span>
        <span style={{fontSize:12,color:"var(--text-primary)"}}>{pokemon.nature}{pokemon.minted ? " (mint)" : ""}</span>
        {nat.buff && (
          <span style={{display:"flex",alignItems:"center",gap:2,fontSize:10,color:"var(--success)",marginLeft:"auto"}}>
            <Icon name="arrow-up" size={11}/> {nat.buff}
          </span>
        )}
        {nat.nerf && (
          <span style={{display:"flex",alignItems:"center",gap:2,fontSize:10,color:"var(--danger)"}}>
            <Icon name="arrow-down" size={11}/> {nat.nerf}
          </span>
        )}
        {!nat.buff && !nat.nerf && <span style={{fontSize:10,color:"var(--text-muted)",marginLeft:"auto"}}>neutral</span>}
      </div>

      <div style={{display:"flex",justifyContent:"space-between",marginBottom:14,
        padding:"6px 10px",background:"var(--surface-alt)",borderRadius:8}}>
        <span style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>FREQUENCY</span>
        <span style={{fontSize:12,color:"var(--text-primary)",fontFamily:"'JetBrains Mono', monospace"}}>{pokemon.frequency}</span>
      </div>

      <div style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:8,
        letterSpacing:"0.08em"}}>SUBSKILLS</div>
      {SLOT_LEVELS.map(lv => {
        const entry = pokemon.subskills?.[lv];
        return entry?.name
          ? <SubskillBadge key={lv} name={entry.name} locked={isSubskillLocked(pokemon.level, lv)} level={lv}/>
          : null;
      })}

      {speciesData && (
        <IngredientQuickEdit pokemon={pokemon} speciesData={speciesData} onUpdateIngredient={onUpdateIngredient}/>
      )}

      <div style={{display:"flex",gap:8,marginTop:14}}>
        {onAddToRoster && !inRoster && (
          <button onClick={()=>onAddToRoster(pokemon)}
            style={{flex:1,padding:"10px",background:"var(--success-bg)",
              border:"1px solid var(--success)",borderRadius:10,color:"var(--success)",
              fontSize:12,fontWeight:600,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            <Icon name="plus" size={14}/> ADD TO ROSTER
          </button>
        )}
        {onAddToRoster && inRoster && (
          <div style={{flex:1,padding:"10px",textAlign:"center",
            background:"var(--success-bg)",border:"1px solid var(--border)",
            borderRadius:10,color:"var(--success)",fontSize:12,fontWeight:600,
            display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            <Icon name="check" size={14}/> IN YOUR ROSTER
          </div>
        )}
        {onEdit && (
          <button onClick={()=>onEdit(pokemon)}
            style={{flex:1,padding:"10px",background:"var(--surface-alt)",
              border:"1px solid var(--border-strong)",borderRadius:10,color:"var(--text-primary)",
              fontSize:12,fontWeight:600,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            <Icon name="pencil-simple" size={14}/> EDIT
          </button>
        )}
        {onRemoveFromRoster && (
          <button
            onClick={()=>{
              if (!confirmRemove) {
                setConfirmRemove(true);
                setTimeout(()=>setConfirmRemove(false), 3000);
              } else {
                onRemoveFromRoster(pokemon.id);
              }
            }}
            style={{flex:1,padding:"10px",
              background:confirmRemove?"var(--danger)":"var(--danger-bg)",
              border:"1px solid var(--danger)",borderRadius:10,
              color:confirmRemove?"var(--on-danger)":"var(--danger)",
              fontSize:12,fontWeight:600,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            <Icon name="trash" size={14}/> {confirmRemove ? "TAP AGAIN TO REMOVE" : "REMOVE"}
          </button>
        )}
      </div>
      </React.Fragment>
      )}
    </div>
  );
}

// ── Species Autocomplete ──────────────────────────────────────────────────────
function SpeciesInput({value, onSelect}) {
  const [text, setText] = useState(value || "");
  const [open, setOpen] = useState(false);
  useEffect(() => setText(value || ""), [value]);

  const matches = text.length >= 1 && GAME
    ? Object.keys(GAME.species).filter(s => s.toLowerCase().startsWith(text.toLowerCase())).slice(0, 8)
    : [];

  return (
    <div style={{position:"relative"}}>
      <div style={{position:"relative"}}>
        <Icon name="magnifying-glass" size={16} style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"var(--text-muted)"}}/>
        <input value={text} placeholder="e.g. Latios" style={{paddingLeft:36}}
          onChange={e => { setText(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}/>
      </div>
      {open && matches.length > 0 && (
        <div className="autocomplete-list">
          {matches.map(s => (
            <div key={s} className="autocomplete-item"
              onClick={() => { onSelect(s); setText(s); setOpen(false); }}>
              <span style={{fontWeight:600}}>{s}</span>
              <span style={{fontSize:10,color:"var(--text-secondary)",marginLeft:8,fontFamily:"'JetBrains Mono', monospace"}}>
                {GAME.species[s].specialty} · {GAME.species[s].berry}
              </span>
            </div>
          ))}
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
  ing30: "", ing60: "", isShiny: false, minted: false
};

const RECORD_STEPS = [
  "In the game, open a Pokémon and scroll until Frequency is right below its small picture.",
  "Start your phone's screen recorder.",
  "Swipe through your Pokémon, pausing a second on each one.",
  "Stop recording and choose the video here. Screenshots work too.",
];

// Reads a recording or screenshots on this device and lets the user approve what was found.
function RecordingScan({roster, onApply}) {
  const [work, setWork] = useState(null);     // {part, found, phase} while reading
  const [result, setResult] = useState(null); // {found, problems, pages}
  const [picks, setPicks] = useState({});     // key -> {on, as, species, isShiny}
  const [error, setError] = useState("");
  const abort = useRef(null), input = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function start(files) {
    if (!files.length) return;
    const ctrl = abort.current = new AbortController();
    setError(""); setResult(null); setPicks({}); setWork({part: 0, found: [], phase: "loading"});
    let lock = null;
    try { lock = await navigator.wakeLock?.request("screen"); } catch { /* not essential */ }
    try {
      const r = await window.ScanReader.scanFiles(files, {game: GAME, signal: ctrl.signal, onProgress: setWork});
      if (abort.current === ctrl) setResult(r);
    } catch (e) {
      console.error(e);
      setError("The reader couldn't start. The first time, it needs an internet connection.");
    }
    lock?.release?.().catch(() => {});
    setWork(null);
  }

  // What each Pokémon found is, unless the user says otherwise
  const P = window.ScanParse;
  const cards = React.useMemo(() => (result ? result.found : []).map(c => {
    const m = P.matchRoster(c.p, roster);
    const options = m.kind === "owned" ? [m.owned] : m.candidates || [];
    return {...c, kind: m.kind, options, guesses: m.kind === "owned" ? [] : P.guessSpecies(c.p, GAME)};
  }), [result, roster]);
  const pickOf = c => {
    const x = {as: c.kind === "owned" ? c.options[0].id : c.kind === "new" ? "new" : "", species: c.guesses.length === 1 ? c.guesses[0] : "", isShiny: false, ...picks[c.key]};
    const owned = roster.find(p => p.id === x.as);
    x.owned = owned;
    x.missing = P.missing(c.p, x.species).filter(f => f !== "mainSkill");
    x.empty = P.emptySlots(c.p, x.species) ? P.FIELDS.filter(f => f.startsWith("sub") && !c.p[f]) : [];
    x.changes = owned ? P.changes(P.ownedPatch(c.p, owned, GAME), owned).filter(h => !["specialty", "berry"].includes(h.field)) : [];
    x.ready = owned ? x.changes.length > 0 : x.as === "new" && !!GAME.species[x.species] && !x.missing.length;
    x.on = x.ready && (picks[c.key]?.on ?? true);
    return x;
  };
  const set = (c, patch) => setPicks(s => ({...s, [c.key]: {...s[c.key], ...patch}}));
  const rows = cards.map(c => ({c, x: pickOf(c)}));
  const chosen = rows.filter(r => r.x.on);
  const same = rows.filter(r => r.x.owned && !r.x.changes.length);
  const shown = rows.filter(r => !same.includes(r));
  const FIELD = {rp: "RP", carryLimit: "carry limit", mainSkill: "main skill", mainSkillLevel: "skill level", minted: "mint used"};
  const nice = f => FIELD[f] || f.replace(/^sub(\d\d)$/, "Lv.$1 subskill");

  function apply() {
    const taken = new Set(), stamp = Date.now();
    const entries = chosen.map(({c, x}, i) => {
      if (x.owned) {
        if (taken.has(x.owned.id)) return null;
        taken.add(x.owned.id);
        const patch = P.ownedPatch(c.p, x.owned, GAME);
        return {...x.owned, ...patch, _update: Object.keys(patch)};
      }
      const sp = GAME.species[x.species];
      return {id: `scan_${stamp}_${i}_${x.species.replace(/[^a-zA-Z0-9]/g, "")}`, name: c.p.name, species: x.species, specialty: sp.specialty, berry: sp.berry,
        ...P.patchFrom(c.p, null), mainSkill: sp.mainSkill, isShiny: !!x.isShiny, ingredients: {}};
    }).filter(Boolean);
    onApply(entries);
    setResult(null); setPicks({});
  }

  const big = {width:"100%",padding:13,border:"none",borderRadius:"var(--radius-pill)",fontSize:14,fontWeight:700,background:"var(--accent)",color:"var(--on-accent)",
    display:"flex",alignItems:"center",justifyContent:"center",gap:8};
  const quiet = {...big,background:"transparent",border:"1px solid var(--border)",color:"var(--text-secondary)",marginTop:8};
  const box = {background:"var(--surface)",border:"1px solid var(--border)",borderRadius:"var(--radius-card)",padding:"18px 20px",marginBottom:14};

  if (work) return (
    <div style={box} role="status" aria-live="polite">
      <div className="display" style={{fontSize:17,fontWeight:700}}>{work.phase === "loading" ? "Getting the reader ready…" : `Reading… ${work.found.length} found`}</div>
      <div style={{fontSize:13,color:"var(--text-secondary)",margin:"2px 0 10px"}}>{work.phase === "loading" ? "The first time, it downloads a few MB." : work.found.length ? work.found.slice(-3).join(", ") : "Looking for Pokémon"}</div>
      <div role="progressbar" aria-label="Reading" aria-valuenow={Math.round(work.part*100)} aria-valuemin={0} aria-valuemax={100} style={{height:8,borderRadius:8,background:"var(--surface-alt)",overflow:"hidden"}}>
        <div style={{width:`${work.part*100}%`,height:"100%",background:"var(--accent)"}}/>
      </div>
      <div style={{fontSize:12,color:"var(--text-secondary)",marginTop:8}}>Keep DrowsyCraft open until it finishes.</div>
      {work.phase === "reading" && <button style={quiet} onClick={()=>abort.current?.abort()}>Stop and use what it found</button>}
    </div>
  );

  if (result) return (
    <div>
      <div style={box}>
        <div className="display" style={{fontSize:17,fontWeight:700}}>{cards.length ? `${cards.length} Pokémon found` : "No Pokémon found"}</div>
        <div style={{fontSize:13,color:"var(--text-secondary)",lineHeight:1.5}}>
          {cards.length ? [chosen.length && `${chosen.length} to save`, same.length && `${same.length} already up to date`].filter(Boolean).join(" · ")
            : "Each one needs its Frequency, subskills and Nature on screen at the same time, with its small picture at the top."}
          {result.problems.length > 0 && <div style={{color:"var(--danger)"}}>Couldn't open: {result.problems.join(", ")}</div>}
        </div>
        {!cards.length && <button style={{...big,marginTop:12}} onClick={()=>setResult(null)}>Try again</button>}
      </div>
      {shown.map(({c, x}) => (
        <div key={c.key} style={{...box,padding:"14px 16px",border:`1px solid ${x.on?"var(--accent)":"var(--border)"}`}}>
          <div style={{display:"flex",gap:12,alignItems:"flex-start"}}>
            <input type="checkbox" checked={x.on} disabled={!x.ready} aria-label={`Save ${c.p.name}`} onChange={e=>set(c, {on: e.target.checked})} style={{width:20,height:20,flexShrink:0,marginTop:2}}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:15,fontWeight:700}}>{c.p.name} <span style={{fontWeight:400,color:"var(--text-secondary)"}}>Lv. {c.p.level} · RP {c.p.rp.toLocaleString()}</span></div>
              <img src={c.picture} alt={`${c.p.name} in the recording`} style={{width:200,maxWidth:"100%",borderRadius:8,margin:"6px 0",display:"block"}}/>
              {x.owned && x.changes.map(h => <div key={h.field} style={{fontSize:13}}>{h.field === "species" ? "Evolved" : nice(h.field)}: <s style={{color:"var(--text-secondary)"}}>{String(h.from ?? "empty")}</s> → <b>{h.to === true ? "yes" : h.to}</b></div>)}
              {x.as === "new" && x.empty.length > 0 && <div style={{fontSize:13,color:"var(--text-secondary)"}}>Empty slots: {x.empty.map(nice).join(", ")}</div>}
              {x.as === "new" && x.missing.length > 0 && <div style={{fontSize:13,color:"var(--danger)"}}>Couldn't read: {x.missing.map(nice).join(", ")}. Record it again to add it.</div>}
              {c.kind !== "owned" && (
                <div style={{display:"grid",gap:8,marginTop:6}}>
                  {c.kind === "unsure" && (
                    <select aria-label="Who is this?" value={x.as} onChange={e=>set(c, {as: e.target.value})}>
                      <option value="">Who is this?</option>
                      {c.options.map(o => <option key={o.id} value={o.id}>{o.name} ({o.species}, Lv. {o.level})</option>)}
                      <option value="new">A new Pokémon</option>
                    </select>
                  )}
                  {x.as === "new" && (
                    <React.Fragment>
                      <select aria-label="Species" value={x.species} onChange={e=>set(c, {species: e.target.value})}>
                        <option value="">New: choose its species</option>
                        {c.guesses.length > 0 && <optgroup label="Most likely">{c.guesses.map(n => <option key={n} value={n}>New {n}</option>)}</optgroup>}
                        <optgroup label="All species">{Object.keys(GAME.species).filter(n => !c.guesses.includes(n)).sort().map(n => <option key={n} value={n}>{n}</option>)}</optgroup>
                      </select>
                      <label style={{display:"flex",alignItems:"center",gap:8,textTransform:"none",fontSize:13,letterSpacing:0,margin:0}}>
                        <input type="checkbox" checked={x.isShiny} onChange={e=>set(c, {isShiny: e.target.checked})} style={{width:18,height:18}}/> Shiny
                      </label>
                    </React.Fragment>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ))}
      {cards.length > 0 && (
        <div>
          {chosen.length > 0 && <button style={big} onClick={apply}>Save {chosen.length} to roster</button>}
          <button style={quiet} onClick={()=>setResult(null)}>{chosen.length ? "Discard" : "Done"}</button>
        </div>
      )}
    </div>
  );

  return (
    <div style={box}>
      <div className="display" style={{fontSize:17,fontWeight:700,marginBottom:8}}>From a screen recording</div>
      <ol style={{margin:0,paddingLeft:22,fontSize:14,lineHeight:1.55}}>{RECORD_STEPS.map(t => <li key={t} style={{marginBottom:6}}>{t}</li>)}</ol>
      <input ref={input} type="file" accept="video/*,image/*" multiple style={{display:"none"}} onChange={e=>{ const f = [...e.target.files]; e.target.value = ""; start(f); }}/>
      <button style={{...big,marginTop:12}} onClick={()=>input.current.click()}><Icon name="video-camera" size={17}/> Choose recording or screenshots</button>
      <div style={{fontSize:12,color:"var(--text-secondary)",marginTop:8}}>It's read on this device. Nothing is uploaded.</div>
      {error && <div role="alert" style={{fontSize:13,color:"var(--danger)",marginTop:8}}>{error}</div>}
    </div>
  );
}

const SCAN_STEPS = [
  "Mirror your phone on this computer with Phone Link.",
  "Open DrowsyCraft Scanner from your Desktop, then connect it here.",
  "Press Start in the scanner and swipe through your Pokémon in the game.",
  "Press Send to DrowsyCraft. You'll approve what's added here.",
];

function ScanTab({panel, scanning, onConnect, roster, onApply}) {
  return (
    <div>
      {panel}
      <RecordingScan roster={roster} onApply={onApply}/>
      {CAN_SCAN && (
        <div style={{background:"var(--surface)",border:"1px solid var(--border)",borderRadius:"var(--radius-card)",padding:"18px 20px"}}>
          <div className="display" style={{fontSize:17,fontWeight:700,marginBottom:8}}>Live, with Phone Link</div>
          <ol style={{margin:0,paddingLeft:22,fontSize:14,lineHeight:1.55}}>
            {SCAN_STEPS.map(t => <li key={t} style={{marginBottom:6}}>{t}</li>)}
          </ol>
          {!scanning && (
            <button onClick={onConnect}
              style={{width:"100%",marginTop:12,padding:13,border:"1px solid var(--accent)",borderRadius:"var(--radius-pill)",fontSize:14,fontWeight:700,
                background:"var(--accent-soft)",color:"var(--accent-strong)",display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
              <Icon name="device-mobile" size={17}/> Connect scanner
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function AddView({onSave, onCompareAdd, onUndo, editTarget, onDoneEdit, roster, onApplyScan, scanning, scanPanel, onScan}) {
  const [tab, setTab] = useState("scan");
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
      isShiny: !!form.isShiny,
      minted: !!form.minted
    };
  }

  const missing = [];
  if (!form.species) missing.push("species");
  const maxLevel = window.SafeData.MAX_LEVEL;
  if (!(level >= 1 && level <= maxLevel)) missing.push(form.level ? `a level from 1 to ${maxLevel}` : "level");
  if (!form.nature) missing.push("nature");
  const slotsCanBeEmpty = window.ScanParse.emptySlots({}, form.species);
  if (!form.sub10 && !slotsCanBeEmpty) missing.push("Lv.10 subskill");
  if (!form.sub25 && !slotsCanBeEmpty) missing.push("Lv.25 subskill");
  const valid = missing.length === 0;

  function handleSave() {
    if (!valid) return;
    const p = buildPokemon();
    onSave(p);
    setLastSavedId(p.id);
    setSessionCount(c => c + 1);
    if (isEdit) { onDoneEdit(); showToast("✓ Pokémon updated"); }
    else { setForm(EMPTY_FORM); showToast("✓ Saved to roster"); }
  }

  function handleUndo() {
    if (!lastSavedId) return;
    onUndo(lastSavedId);
    setLastSavedId(null);
    setSessionCount(c => Math.max(0, c - 1));
    showToast("↩ Last save undone");
  }

  function handleAddCompare() {
    if (!valid) return;
    onCompareAdd(buildPokemon());
    setForm(EMPTY_FORM);
    showToast("✓ Added to comparison");
  }

  function SubSelect({slotKey, slotLevel}) {
    const locked = level > 0 && level < slotLevel;
    return (
      <div className="field" style={{flex:1,minWidth:"46%"}}>
        <label style={{display:"flex",alignItems:"center",gap:4}}>Lv.{slotLevel} {locked && <Icon name="lock" size={10}/>}</label>
        <select value={form[slotKey]} onChange={e=>set(slotKey, e.target.value)}
          style={{opacity: locked ? 0.6 : 1, fontSize:12, padding:"9px 8px"}}>
          <option value="">— empty —</option>
          {subskillNames.map(s => (
            <option key={s} value={s} disabled={chosen.includes(s) && form[slotKey] !== s}>
              [{GAME.subskills[s].tier}] {s}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div>
      {toast && <Toast msg={toast}/>}
      <div style={{textAlign:"center",padding:"14px 0 18px"}}>
        <div className="display" style={{fontSize:20,fontWeight:600,marginBottom:4}}>
          {isEdit ? "Edit Pokémon" : "Add Pokémon"}
        </div>
        <div style={{fontSize:12,color:"var(--text-secondary)"}}>
          {isEdit ? `Editing ${editTarget.name}` : "Scan them from your phone or enter one manually"}
        </div>
      </div>

      {!isEdit && (
        <div role="group" aria-label="How to add" style={{display:"flex",gap:8,marginBottom:16}}>
          {[["scan", "Scan", "device-mobile"], ["manual", "Enter manually", "pencil-simple"]].map(([id, label, icon]) => (
            <button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}
              style={{flex:1,padding:"11px 8px",borderRadius:"var(--radius-control)",fontSize:14,fontWeight:700,
                display:"flex",alignItems:"center",justifyContent:"center",gap:7,
                border:`1px solid ${tab===id?"var(--accent)":"var(--border)"}`,background:tab===id?"var(--accent-soft)":"var(--surface)",
                color:tab===id?"var(--accent-strong)":"var(--text-secondary)"}}><Icon name={icon} size={16}/> {label}</button>
          ))}
        </div>
      )}
      {!isEdit && tab === "scan" && <ScanTab roster={roster} onApply={onApplyScan} panel={scanPanel} scanning={scanning} onConnect={onScan}/>}

      {(isEdit || tab === "manual") && (
      <React.Fragment>

      {!isEdit && sessionCount > 0 && (
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,
          padding:"8px 12px",background:"var(--success-bg)",border:"1px solid var(--success)",
          borderRadius:8,marginBottom:16,fontSize:12,color:"var(--success)",fontFamily:"'JetBrains Mono', monospace"}}>
          <span style={{display:"flex",alignItems:"center",gap:5}}>
            <Icon name="check" size={13}/> {sessionCount} saved this session
          </span>
          {lastSavedId && (
            <button onClick={handleUndo}
              style={{background:"transparent",border:"1px solid var(--success)",borderRadius:14,
                padding:"3px 10px",color:"var(--success)",fontSize:11,fontWeight:600,
                display:"flex",alignItems:"center",gap:4}}>
              <Icon name="arrow-u-up-left" size={12}/> UNDO LAST
            </button>
          )}
        </div>
      )}

      {/* Species */}
      <div className="field">
        <label>Species *</label>
        <SpeciesInput value={form.species}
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
        {speciesData && (
          <div style={{marginTop:6,padding:"8px 10px",background:"var(--success-bg)",
            border:"1px solid var(--success)",borderRadius:8,fontSize:11,
            color:"var(--success)",fontFamily:"'JetBrains Mono', monospace"}}>
            <div style={{display:"flex",alignItems:"center",gap:4}}>
              <Icon name="check" size={12}/> {speciesData.specialty} · <Icon name="cherries" size={12}/> {speciesData.berry}
            </div>
            {speciesData.ingredientPercent != null && (
              <div style={{marginTop:4,color:"var(--text-secondary)",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                <span style={{display:"flex",alignItems:"center",gap:3}}><Icon name="bowl-food" size={12}/> ing {speciesData.ingredientPercent}%</span>
                <span style={{display:"flex",alignItems:"center",gap:3}}><Icon name="lightning" size={12}/> skill {speciesData.skillPercent}%</span>
                {speciesData.baseFrequency ? <span style={{display:"flex",alignItems:"center",gap:3}}><Icon name="clock" size={12}/> base {Math.floor(speciesData.baseFrequency/60)}m {speciesData.baseFrequency%60}s</span> : ""}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Skill — autofilled from species, but pickable if the game data looks wrong */}
      <div className="field">
        <label>Main Skill</label>
        <select value={form.mainSkill} onChange={e=>set("mainSkill", e.target.value)}>
          <option value="">— select —</option>
          {GAME && Object.keys(GAME.mainSkills).sort().map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <div style={{marginTop:6,fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>
          Auto-filled when you pick a species — change it only if it doesn't match what you see in-game
        </div>
      </div>

      {/* Main Skill Level — critical for comparison weight */}
      <div className="field">
        <label>Main Skill Level</label>
        <select value={form.mainSkillLevel} onChange={e=>set("mainSkillLevel", e.target.value)}>
          {[1,2,3,4,5,6,7,8].map(lv => {
            const skillMax = GAME?.mainSkills?.[form.mainSkill]?.maxLevel || 6;
            return <option key={lv} value={lv} disabled={lv > skillMax}>
              Lv.{lv}{lv > skillMax ? " (not available)" : ""}
            </option>;
          })}
        </select>
        <div style={{marginTop:6,fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",lineHeight:1.5}}>
          Increases with Main Skill Seeds or automatically on evolution
        </div>
      </div>

      {/* Nickname + level */}
      <div style={{display:"flex",gap:10}}>
        <div className="field" style={{flex:2}}>
          <label>Nickname</label>
          <input value={form.name} placeholder="e.g. Pochi" onChange={e=>set("name", e.target.value)}/>
        </div>
        <div className="field" style={{flex:1}}>
          <label>Level *</label>
          <input type="number" inputMode="numeric" min="1" max={maxLevel} value={form.level} placeholder="27"
            onChange={e=>set("level", e.target.value)}/>
        </div>
      </div>

      {/* Shiny toggle */}
      <div className="field">
        <label
          onClick={()=>set("isShiny", !form.isShiny)}
          style={{display:"flex",alignItems:"center",gap:8,cursor:"pointer",
            padding:"10px 12px",background:form.isShiny?"var(--tier-s-bg)":"var(--surface)",
            border:`1px solid ${form.isShiny?"var(--tier-s)":"var(--border)"}`,borderRadius:"var(--radius-control)",
            textTransform:"none",fontFamily:"inherit",fontSize:13,color:"var(--text-primary)"}}>
          <input type="checkbox" checked={form.isShiny} onChange={e=>set("isShiny", e.target.checked)}
            style={{width:16,height:16,flexShrink:0}}/>
          <Icon name="sparkle" size={15} style={{color:form.isShiny?"var(--tier-s)":"var(--text-muted)"}}/>
          Is shiny
        </label>
      </div>

      {/* RP + carry */}
      <div style={{display:"flex",gap:10}}>
        <div className="field" style={{flex:1}}>
          <label>RP</label>
          <input type="number" inputMode="numeric" value={form.rp} placeholder="1427"
            onChange={e=>set("rp", e.target.value)}/>
        </div>
        <div className="field" style={{flex:1}}>
          <label>Carry Limit</label>
          <input type="number" inputMode="numeric" value={form.carryLimit} placeholder="19"
            onChange={e=>set("carryLimit", e.target.value)}/>
        </div>
      </div>

      {/* Frequency */}
      <div style={{display:"flex",gap:10}}>
        <div className="field" style={{flex:1}}>
          <label>Frequency — Mins</label>
          <input type="number" inputMode="numeric" value={form.freqMins} placeholder="38"
            onChange={e=>set("freqMins", e.target.value)}/>
        </div>
        <div className="field" style={{flex:1}}>
          <label>Secs</label>
          <input type="number" inputMode="numeric" value={form.freqSecs} placeholder="2"
            onChange={e=>set("freqSecs", e.target.value)}/>
        </div>
      </div>
      <div style={{margin:"-6px 0 10px",fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>
        {isEdit ? "If it evolved, update this and the carry limit from the game" : "Auto-filled with the species base — adjust it if your Pokémon differs"}
      </div>

      {/* Nature */}
      <div className="field">
        <label>Nature *</label>
        <select value={form.nature} onChange={e=>set("nature", e.target.value)}>
          <option value="">— select —</option>
          {GAME && Object.keys(GAME.natures).map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <label style={{display:"flex",alignItems:"center",gap:8,marginTop:8,cursor:"pointer"}}>
          <input type="checkbox" checked={form.minted} onChange={e=>set("minted", e.target.checked)} style={{width:"auto"}}/>
          Mint used (nature has no effect)
        </label>
        {natureData && (natureData.buff || natureData.nerf) && (
          <div style={{marginTop:6,display:"flex",gap:12,fontSize:11,fontFamily:"'JetBrains Mono', monospace"}}>
            {natureData.buff && <span style={{display:"flex",alignItems:"center",gap:3,color:"var(--success)"}}><Icon name="arrow-up" size={12}/> {natureData.buff}</span>}
            {natureData.nerf && <span style={{display:"flex",alignItems:"center",gap:3,color:"var(--danger)"}}><Icon name="arrow-down" size={12}/> {natureData.nerf}</span>}
          </div>
        )}
        {natureData && !natureData.buff && !natureData.nerf && (
          <div style={{marginTop:6,fontSize:11,color:"var(--text-muted)",fontFamily:"'JetBrains Mono', monospace"}}>neutral nature</div>
        )}
      </div>

      {/* Subskills */}
      <div style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",margin:"6px 0 8px",
        letterSpacing:"0.08em"}}>SUBSKILLS {slotsCanBeEmpty ? "(leave empty slots empty)" : "(Lv.10 and Lv.25 required)"}</div>
      <div style={{display:"flex",flexWrap:"wrap",gap:10}}>
        <SubSelect slotKey="sub10" slotLevel={10}/>
        <SubSelect slotKey="sub25" slotLevel={25}/>
        <SubSelect slotKey="sub50" slotLevel={50}/>
        <SubSelect slotKey="sub70" slotLevel={70}/>
        <SubSelect slotKey="sub80" slotLevel={80}/>
      </div>

      {/* Ingredients — which of the species' possible rolls THIS pokemon got.
          Optional: unknown slots fall back to the whole species pool in the
          Team Builder, so leaving these empty is safe, just less precise. */}
      {speciesData && (
        <React.Fragment>
          <div style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",margin:"14px 0 8px",
            letterSpacing:"0.08em"}}>INGREDIENTS (optional — sharpens dish matching)</div>
          <div style={{display:"flex",gap:10}}>
            <div className="field" style={{flex:1}}>
              <label>Base</label>
              <div style={{display:"flex",alignItems:"center",gap:8,padding:"9px 12px",background:"var(--surface-alt)",
                border:"1px solid var(--border)",borderRadius:"var(--radius-control)"}}>
                <IngredientIcon name={speciesData.ingredient0[0]?.ingredient} size={18}/>
                <span style={{fontSize:12,color:"var(--text-secondary)"}}>
                  {[...new Set(speciesData.ingredient0.map(i=>i.ingredient))].join(", ")}
                </span>
              </div>
            </div>
            {[["ing30",30,"ingredient30"],["ing60",60,"ingredient60"]].map(([key, slotLevel, gameKey]) => {
              const locked = level > 0 && level < slotLevel;
              const options = [...new Set(speciesData[gameKey].map(i=>i.ingredient))];
              return (
                <div key={key} style={{flex:1}}>
                  <IngredientPicker label={`Lv.${slotLevel}`} value={form[key]} options={options} locked={locked}
                    onChange={v=>set(key, v)}/>
                </div>
              );
            })}
          </div>
        </React.Fragment>
      )}

      {/* Actions */}
      <div style={{display:"flex",gap:10,marginTop:16}}>
        {!isEdit && (
          <button onClick={handleAddCompare} disabled={!valid}
            style={{flex:1,padding:13,border:`1px solid ${valid?"var(--accent)":"var(--border)"}`,borderRadius:"var(--radius-control)",fontSize:13,fontWeight:600,
              background:valid?"var(--accent-soft)":"var(--surface-alt)",
              color:valid?"var(--accent-strong)":"var(--text-muted)",
              display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            <Icon name="poke-compare" size={16}/> COMPARE
          </button>
        )}
        <button onClick={handleSave} disabled={!valid}
          style={{flex:1,padding:13,border:"none",borderRadius:"var(--radius-pill)",fontSize:13,fontWeight:700,
            background:valid?"var(--accent)":"var(--surface-alt)",
            color:valid?"var(--on-accent)":"var(--text-muted)",
            boxShadow:valid?"var(--shadow-card-hover)":"none",
            display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
          <Icon name={isEdit ? "floppy-disk" : "poke-roster"} size={15}/>
          {isEdit ? "SAVE CHANGES" : "SAVE TO ROSTER"}
        </button>
      </div>
      {!valid && missing.length > 0 && (
        <div style={{marginTop:8,fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",
          display:"flex",alignItems:"center",gap:5}}>
          <Icon name="info" size={13}/> Missing: {missing.join(", ")}
        </div>
      )}
      {isEdit && (
        <button onClick={onDoneEdit}
          style={{width:"100%",marginTop:10,padding:12,background:"transparent",
            border:"1px solid var(--border)",borderRadius:"var(--radius-control)",color:"var(--text-secondary)",fontSize:13}}>
          Cancel editing
        </button>
      )}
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
function ComparePicker({roster, compared, onChange, onDone}) {
  const [search, setSearch] = useState("");
  const picked = new Set(compared.map(p => p.id));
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

  return (
    <div>
      <div style={{position:"relative",marginBottom:14}}>
        <Icon name="magnifying-glass" size={14} style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"var(--text-muted)"}}/>
        <input value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search your roster"
          placeholder="Search by name or species" style={{paddingLeft:32}}/>
      </div>

      {query && matches.length === 0 && (
        <div style={{fontSize:13,color:"var(--text-secondary)",padding:"8px 0 16px"}}>No Pokémon in your roster match "{search.trim()}".</div>
      )}
      {query && matches.slice(0, PICKER_LIMIT).map(p => {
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
              <span style={{display:"block",fontSize:11,color:"var(--text-secondary)"}}>{p.species} · Lv. {p.level} · Power {Math.round(powerOf(p).total).toLocaleString()}</span>
            </span>
            <Icon name={on?"check-circle":"plus-circle"} size={20} style={{color:on?"var(--accent-strong)":"var(--text-muted)"}}/>
          </button>
        );
      })}
      {query && matches.length > PICKER_LIMIT && (
        <div style={{fontSize:12,color:"var(--text-muted)",padding:"4px 0 12px"}}>Showing {PICKER_LIMIT} of {matches.length}. Type more to narrow it down.</div>
      )}

      {!query && repeated.length > 0 && (
        <React.Fragment>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:"6px 12px",flexWrap:"wrap",margin:"4px 0 12px"}}>
            <div style={{fontSize:14,fontWeight:700}}>Species you have more than one of <span style={{fontWeight:400,color:"var(--text-secondary)"}}>{repeated.length}</span></div>
            <select aria-label="Show species by" value={view} onChange={e=>chooseView(e.target.value)} style={{width:"auto",flex:"0 1 190px",padding:"9px 10px",fontSize:13}}>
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
              <button key={species} aria-label={`Compare your ${list.length} ${species}`}
                onClick={()=>{ onChange([...compared.filter(c => !list.some(p => p.id === c.id)), ...list]); if (onDone) onDone(); }}
                style={{position:"relative",display:"flex",flexDirection:"column",alignItems:"center",gap:6,padding:"12px 6px",
                  background:"var(--surface)",border:"1px solid var(--border)",borderRadius:"var(--radius-control)",color:"var(--text-primary)"}}>
                <PokemonSprite species={species} size={44}/>
                <span style={{fontSize:11,fontWeight:600,lineHeight:1.2,textAlign:"center"}}>{species}</span>
                <span style={{position:"absolute",top:6,right:6,background:"var(--accent)",color:"var(--on-accent)",
                  fontSize:10,fontWeight:700,borderRadius:10,padding:"1px 7px"}}>{list.length}</span>
              </button>
            ))}
          </div>
          </div>
          ))}
        </React.Fragment>
      )}
    </div>
  );
}

function CompareView({compared, roster, onChange, onAddToRoster, rosterIds, onClear, onGoAdd}) {
  const [adding, setAdding] = useState(false);
  const pickerOpen = adding && compared.length > 0;
  const highest = Math.max(1, ...compared.map(p => p.level || 1));
  const levels = COMPARE_LEVELS.filter(lv => lv >= highest);
  const [chosen, setTarget] = useState(null);
  const target = chosen === "now" || levels.includes(chosen) ? chosen : (levels[0] || "now");
  if (compared.length === 0 && roster.length > 0) return (
    <div>
      <div style={{textAlign:"center",padding:"14px 0 18px"}}>
        <div className="display" style={{fontSize:20,fontWeight:600,marginBottom:4}}>What do you want to compare?</div>
        <div style={{fontSize:12,color:"var(--text-secondary)"}}>Tap a species to compare all your copies, or search for any Pokémon</div>
      </div>
      {/* Keep the picker open after the first pick, so several can be chosen in a row */}
      <ComparePicker roster={roster} compared={compared} onChange={list => { onChange(list); setAdding(list.length === 1); }}/>
      <div style={{textAlign:"center",marginTop:20}}>
        <button onClick={onGoAdd}
          style={{padding:"10px 18px",background:"transparent",border:"1px solid var(--border)",borderRadius:"var(--radius-control)",
            color:"var(--text-secondary)",fontSize:12,fontWeight:600,display:"inline-flex",alignItems:"center",gap:6}}>
          <Icon name="plus" size={13}/> Compare one that isn't in your roster
        </button>
      </div>
    </div>
  );

  if (compared.length === 0) return (
    <div style={{textAlign:"center",padding:"60px 20px"}}>
      <Icon name="poke-compare" size={40} style={{color:"var(--text-muted)",marginBottom:16}}/>
      <div className="display" style={{fontSize:18,fontWeight:600,marginBottom:8}}>Nothing to compare yet</div>
      <div style={{fontSize:13,color:"var(--text-secondary)",marginBottom:24}}>
        Add Pokémon with "Compare" from the form
      </div>
      <button onClick={onGoAdd}
        style={{padding:"12px 24px",background:"var(--accent)",
          border:"none",borderRadius:"var(--radius-control)",color:"var(--on-accent)",fontSize:13,fontWeight:600,
          display:"inline-flex",alignItems:"center",gap:6}}>
        <Icon name="plus" size={15}/> ADD POKÉMON
      </button>
    </div>
  );

  const ranked = window.Formulas.rankProduction(compared, target);
  const [first, second] = ranked;
  const lead = second && second.power.total > 0 ? first.power.total / second.power.total - 1 : null;
  const max = Math.max(1, ...ranked.flatMap(r => [r.power.berries, r.power.ingredients, r.power.skill]));
  // Someone who would overtake the leader once minted (the leader may be minted too)
  const bestMinted = [...ranked].sort((a,b) => (b.mintTotal || b.power.total) - (a.mintTotal || a.power.total))[0];
  const when = target === "now" ? "right now" : `at Lv. ${target}`;
  const mintGain = bestMinted.mintTotal ? Math.round((bestMinted.mintTotal / first.power.total - 1) * 100) : 0;
  return (
    <div>
      <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",marginBottom:12}}>
        {compared.map(p => (
          <button key={p.id} onClick={()=>{ onChange(compared.filter(c => c.id !== p.id)); if (compared.length === 1) setAdding(false); }}
            aria-label={`Remove ${p.name} from the comparison`}
            style={{display:"inline-flex",alignItems:"center",gap:5,padding:"5px 10px",borderRadius:14,fontSize:12,fontWeight:600,
              background:"var(--surface)",border:"1px solid var(--border)",color:"var(--text-primary)"}}>
            {p.name} <Icon name="x" size={11} style={{color:"var(--text-muted)"}}/>
          </button>
        ))}
        <button onClick={()=>setAdding(a => !a)} aria-expanded={pickerOpen}
          style={{display:"inline-flex",alignItems:"center",gap:5,padding:"5px 12px",borderRadius:14,fontSize:12,fontWeight:600,
            background:"var(--accent-soft)",border:"1px solid var(--accent)",color:"var(--accent-strong)"}}>
          <Icon name={pickerOpen?"check":"plus"} size={12}/> {pickerOpen ? "Done" : "Add"}
        </button>
      </div>
      {pickerOpen && (
        <div style={{background:"var(--surface-alt)",borderRadius:"var(--radius-control)",padding:14,marginBottom:16}}>
          <ComparePicker roster={roster} compared={compared} onChange={onChange} onDone={()=>setAdding(false)}/>
        </div>
      )}
      <div role="group" aria-label="Compare at" style={{display:"flex",gap:8,marginBottom:12,flexWrap:"wrap"}}>
        {["now", ...levels].map(t => (
          <button key={t} onClick={()=>setTarget(t)} aria-pressed={t===target}
            style={{flex:1,padding:"9px 10px",borderRadius:"var(--radius-control)",fontSize:12,fontWeight:600,
              background:t===target?"var(--accent)":"var(--surface)",color:t===target?"var(--on-accent)":"var(--text-secondary)",
              border:`1px solid ${t===target?"var(--accent)":"var(--border)"}`}}>
            {t === "now" ? "Now" : `Lv. ${t}`}
          </button>
        ))}
      </div>
      <div style={{background:"var(--accent-soft)",border:"1px solid var(--accent)",
        borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:20,
        display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <div style={{minWidth:0,marginRight:12}}>
          <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:2}}>BEST {when.toUpperCase()}</div>
          <div style={{fontSize:16,fontWeight:600,color:"var(--accent-strong)"}}>{first.pokemon.name}</div>
          {lead !== null && (
            <div style={{fontSize:12,color:"var(--text-secondary)",marginTop:2}}>
              {lead < 0.05 ? `Nearly tied with ${second.pokemon.name} (+${Math.round(lead * 100)}%)` : `${Math.round(lead * 100)}% ahead of ${second.pokemon.name}`}
            </div>
          )}
          {mintGain >= 3 && (
            <div style={{display:"flex",alignItems:"center",gap:5,fontSize:12,color:"var(--success)",marginTop:4}}>
              <Icon name="leaf" size={13}/> {bestMinted === first
                ? `A mint would add ${mintGain}% more`
                : `With a mint, ${bestMinted.pokemon.name} would be ${mintGain}% better`}
            </div>
          )}
        </div>
        <button onClick={onClear}
          style={{background:"var(--danger-bg)",border:"1px solid var(--danger)",
            borderRadius:8,padding:"6px 12px",fontSize:11,color:"var(--danger)",fontFamily:"'JetBrains Mono', monospace"}}>
          CLEAR
        </button>
      </div>
      <div className="card-grid">
      {ranked.map(({pokemon: p, power, mintTotal}, i) => (
        <PokemonCard key={p.id} pokemon={p} rank={i} isWinner={i===0} comparison={{power, mintTotal, max}}
          onAddToRoster={onAddToRoster} inRoster={rosterIds.has(p.id)}/>
      ))}
      </div>
      <div style={{padding:12,background:"var(--surface-alt)",borderRadius:8,
        fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",lineHeight:1.6}}>
        * Power = berries + ingredients + main skill, using the game's own RP formula without bonuses that don't help your team (Sleep EXP, Research EXP, Dream Shard, Inventory).{target !== "now" && " Level comparisons use the subskills unlocked by then and a maxed main skill, in their current evolution."}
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

// Fields that get re-entered/corrected after initial import and commonly go stale:
// level, nature, the two required subskill slots, and the level-gated ingredient
// rolls (only "missing" once the pokemon is actually old enough to have rolled them).
// Drives both the Bulk Edit table's red-cell highlighting and its default
// "missing anything" filter.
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

const BULK_EDIT_COLUMNS = ["Pokémon","Level","Nature","Sub Lv.10","Sub Lv.25","Ing Lv.30","Ing Lv.60"];

function BulkEditRow({pokemon, onUpdateField}) {
  const speciesData = GAME?.species?.[pokemon.species];
  const missing = pokemonMissingFields(pokemon);
  const level = parseInt(pokemon.level) || 0;
  const subskillNames = GAME ? Object.keys(GAME.subskills) : [];
  const cell = field => ({padding:"6px 10px",borderBottom:"1px solid var(--border)",
    background: field && missing.includes(field) ? "var(--danger-bg)" : "transparent"});
  const selectStyle = {fontSize:12,padding:"6px 8px"};

  return (
    <tr>
      <td style={{...cell(), minWidth:170}}>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <PokemonSprite species={pokemon.species} size={26} isShiny={pokemon.isShiny}/>
          <div style={{minWidth:0}}>
            <div style={{fontSize:12,fontWeight:700,color:"var(--text-primary)",whiteSpace:"nowrap",
              overflow:"hidden",textOverflow:"ellipsis",maxWidth:130}}>{pokemon.name}</div>
            <div style={{fontSize:10,color:"var(--text-muted)"}}>{pokemon.species}</div>
          </div>
        </div>
      </td>
      <td style={{...cell("level"),width:64}}>
        <input type="number" inputMode="numeric" value={pokemon.level||""} style={{...selectStyle,width:"100%"}}
          onChange={e=>onUpdateField(pokemon.id,"level",e.target.value)}/>
      </td>
      <td style={{...cell("nature"),width:112}}>
        <select value={pokemon.nature||""} style={selectStyle} onChange={e=>onUpdateField(pokemon.id,"nature",e.target.value)}>
          <option value="">—</option>
          {GAME && Object.keys(GAME.natures).map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </td>
      <td style={{...cell("sub10"),width:150}}>
        <select value={pokemon.subskills?.[10]?.name||""} style={selectStyle} onChange={e=>onUpdateField(pokemon.id,"sub10",e.target.value)}>
          <option value="">—</option>
          {subskillNames.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </td>
      <td style={{...cell("sub25"),width:150}}>
        <select value={pokemon.subskills?.[25]?.name||""} style={selectStyle} onChange={e=>onUpdateField(pokemon.id,"sub25",e.target.value)}>
          <option value="">—</option>
          {subskillNames.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </td>
      <td style={{...cell("ing30"),width:150}}>
        {speciesData && level >= 30 ? (
          <div style={{display:"flex",alignItems:"center",gap:5}}>
            <IngredientIcon name={pokemon.ingredients?.["30"]} size={14}/>
            <select value={pokemon.ingredients?.["30"]||""} style={selectStyle} onChange={e=>onUpdateField(pokemon.id,"ing30",e.target.value)}>
              <option value="">—</option>
              {[...new Set(speciesData.ingredient30.map(i=>i.ingredient))].map(ing => <option key={ing} value={ing}>{ing}</option>)}
            </select>
          </div>
        ) : <Icon name="lock" size={12} style={{color:"var(--text-muted)"}}/>}
      </td>
      <td style={{...cell("ing60"),width:150}}>
        {speciesData && level >= 60 ? (
          <div style={{display:"flex",alignItems:"center",gap:5}}>
            <IngredientIcon name={pokemon.ingredients?.["60"]} size={14}/>
            <select value={pokemon.ingredients?.["60"]||""} style={selectStyle} onChange={e=>onUpdateField(pokemon.id,"ing60",e.target.value)}>
              <option value="">—</option>
              {[...new Set(speciesData.ingredient60.map(i=>i.ingredient))].map(ing => <option key={ing} value={ing}>{ing}</option>)}
            </select>
          </div>
        ) : <Icon name="lock" size={12} style={{color:"var(--text-muted)"}}/>}
      </td>
    </tr>
  );
}

// Spreadsheet-style bulk editor: every row stays inline-editable with no expand/collapse,
// so correcting many Pokémon (missing ingredients after a mass import, a leveling pass,
// etc.) is a straight tab-through instead of open-card -> edit -> collapse -> repeat.
function BulkEditTable({roster, onUpdateField}) {
  const [search, setSearch] = useState("");
  const [missingOnly, setMissingOnly] = useState(true);

  const q = search.trim().toLowerCase();
  const rows = roster
    .filter(p => !q || p.name.toLowerCase().includes(q) || p.species.toLowerCase().includes(q))
    .filter(p => !missingOnly || pokemonMissingFields(p).length > 0)
    .sort((a,b) => pokemonMissingFields(b).length - pokemonMissingFields(a).length || a.name.localeCompare(b.name));

  return (
    <div>
      <div style={{display:"flex",gap:10,marginBottom:12,flexWrap:"wrap",alignItems:"center"}}>
        <div style={{flex:"1 1 200px",position:"relative"}}>
          <Icon name="magnifying-glass" size={14} style={{position:"absolute",left:11,top:12,color:"var(--text-muted)"}}/>
          <input value={search} onChange={e=>setSearch(e.target.value)}
            placeholder="Search by name or species" style={{paddingLeft:32}}/>
        </div>
        <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:"var(--text-secondary)",
          cursor:"pointer",whiteSpace:"nowrap",textTransform:"none",fontWeight:400}}>
          <input type="checkbox" checked={missingOnly} onChange={e=>setMissingOnly(e.target.checked)}
            style={{width:16,height:16,flexShrink:0}}/>
          Missing anything only
        </label>
      </div>

      <div style={{fontSize:12,color:"var(--text-secondary)",marginBottom:10}}>
        {rows.length} {missingOnly ? "need attention" : "shown"}
      </div>

      {rows.length === 0 ? (
        <div style={{textAlign:"center",padding:"40px 20px",color:"var(--text-secondary)",fontSize:13}}>
          {missingOnly
            ? "Nothing missing — every Pokémon has level, nature, subskills, and ingredients filled in."
            : `No Pokémon match "${search}"`}
        </div>
      ) : (
        <div style={{overflowX:"auto",border:"1px solid var(--border)",borderRadius:"var(--radius-card)"}}>
          <table style={{borderCollapse:"collapse",width:"100%",minWidth:840}}>
            <thead>
              <tr style={{background:"var(--surface-alt)"}}>
                {BULK_EDIT_COLUMNS.map(h => (
                  <th key={h} style={{position:"sticky",top:0,background:"var(--surface-alt)",textAlign:"left",
                    padding:"10px 10px",fontSize:10,color:"var(--text-secondary)",fontWeight:700,
                    letterSpacing:"0.05em",textTransform:"uppercase",borderBottom:"1px solid var(--border)"}}>{h}</th>
                ))}
              </tr>
            </thead>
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
  const button = (main) => ({padding:"9px 16px",borderRadius:"var(--radius-control)",fontSize:12,fontWeight:700,
    background:main?"var(--accent)":"var(--surface)",color:main?"var(--on-accent)":"var(--text-secondary)",
    border:`1px solid ${main?"var(--accent)":"var(--border)"}`});
  const total = plan ? plan.news.length + plan.changed.length : 0;
  return (
    <section aria-label="Scanner" aria-live="polite" style={{background:plan?"var(--accent-soft)":"var(--surface-alt)",border:`1px solid ${plan?"var(--accent)":"var(--border)"}`,
      borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:16,display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
      <Icon name={status === "on" ? "check-circle" : "magnifying-glass"} size={22} style={{color:status === "on" ? "var(--success)" : "var(--text-muted)"}}/>
      <div style={{flex:1,minWidth:200}}>
        <div style={{fontSize:15,fontWeight:700}}>
          {plan ? (total ? "The scanner sent your Pokémon" : "Your roster already has all of it")
            : status === "on" ? "Scanner connected" : "Looking for the scanner…"}
        </div>
        <div style={{fontSize:12,color:"var(--text-secondary)",marginTop:2,lineHeight:1.5}}>
          {plan ? (
            <React.Fragment>
              {plan.news.length > 0 && <div><b>{plan.news.length} new:</b> {listNames(plan.news)}</div>}
              {plan.changed.length > 0 && <div><b>{plan.changed.length} updated:</b> {listNames(plan.changed)}</div>}
              {plan.rejected > 0 && <div style={{color:"var(--danger)"}}>{plan.rejected} can't be added: this app doesn't know their data yet.</div>}
            </React.Fragment>
          ) : status === "on" ? "Scan your Pokémon, then press Send to DrowsyCraft in the scanner."
            : "Open DrowsyCraft Scanner from your Desktop. If the browser asks to access apps or devices on this computer, choose Allow."}
        </div>
      </div>
      <div style={{display:"flex",gap:8}}>
        {plan && total > 0 && <button onClick={onAccept} style={button(true)}>Add to roster</button>}
        {plan ? <button onClick={onDiscard} style={button(false)}>{total > 0 ? "Discard" : "OK"}</button>
          : <button onClick={onClose} style={button(false)}>{status === "on" ? "Disconnect" : "Cancel"}</button>}
      </div>
    </section>
  );
}

function RosterView({roster, onScan, scanning, onRemove, onEdit, onGoAdd, onExport, onImport, onUpdateIngredient, onUpdateField}) {
  const fileRef = useRef();
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState("score");
  const [mode, setMode] = useState("cards");

  const filtered = roster.filter(p => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return p.name.toLowerCase().includes(q) || p.species.toLowerCase().includes(q);
  });
  const sorted = [...filtered].sort(ROSTER_SORTS[sortKey].cmp);

  return (
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
        <div>
          <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>YOUR ROSTER</div>
          <div className="display" style={{fontSize:18,fontWeight:600}}>{roster.length} Pokémon</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <div style={{display:"flex",border:"1px solid var(--border)",borderRadius:16,overflow:"hidden"}}>
            {["cards","bulk"].map(m => (
              <button key={m} onClick={()=>setMode(m)}
                style={{padding:"8px 12px",border:"none",
                  background:mode===m?"var(--accent-soft)":"transparent",
                  color:mode===m?"var(--accent-strong)":"var(--text-secondary)",
                  fontSize:11,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
                <Icon name={m==="cards"?"squares-four":"table"} size={13}/> {m==="cards"?"CARDS":"BULK EDIT"}
              </button>
            ))}
          </div>
          {CAN_SCAN && (
            <button onClick={onScan} aria-pressed={scanning}
              style={{padding:"8px 12px",background:scanning?"var(--accent)":"var(--accent-soft)",
                border:"1px solid var(--accent)",borderRadius:16,color:scanning?"var(--on-accent)":"var(--accent-strong)",
                fontSize:11,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
              <Icon name="device-mobile" size={13}/> SCAN
            </button>
          )}
          <button onClick={onExport}
            style={{padding:"8px 12px",background:"var(--surface-alt)",
              border:"1px solid var(--border-strong)",borderRadius:16,color:"var(--text-primary)",
              fontSize:11,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
            <Icon name="download" size={13}/> EXPORT
          </button>
          <button onClick={()=>fileRef.current?.click()}
            style={{padding:"8px 12px",background:"var(--surface-alt)",
              border:"1px solid var(--border-strong)",borderRadius:16,color:"var(--text-primary)",
              fontSize:11,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
            <Icon name="upload" size={13}/> IMPORT
          </button>
          <input ref={fileRef} type="file" accept=".json" style={{display:"none"}}
            onChange={e => {
              const f = e.target.files[0];
              if (!f) return;
              const r = new FileReader();
              r.onload = ev => onImport(ev.target.result);
              r.readAsText(f);
              e.target.value = "";
            }}/>
        </div>
      </div>

      {roster.length > 0 && mode === "bulk" ? (
        <BulkEditTable roster={roster} onUpdateField={onUpdateField}/>
      ) : roster.length === 0 ? (
        <div style={{textAlign:"center",padding:"50px 20px"}}>
          <img src="./icon-header.png" alt="" width={48} height={48}
            style={{borderRadius:"50%",border:"1px solid var(--border)",marginBottom:16}}/>
          <div className="display" style={{fontSize:18,fontWeight:600,marginBottom:8}}>Your roster is empty</div>
          <div style={{fontSize:13,color:"var(--text-secondary)",marginBottom:24}}>
            Add your first Pokémon to get started
          </div>
          <button onClick={onGoAdd}
            style={{padding:"12px 24px",background:"var(--accent)",
              border:"none",borderRadius:"var(--radius-control)",color:"var(--on-accent)",fontSize:13,fontWeight:600,
              display:"inline-flex",alignItems:"center",gap:6}}>
            <Icon name="plus" size={15}/> ADD POKÉMON
          </button>
        </div>
      ) : (
        <React.Fragment>
          <div style={{display:"flex",gap:8,marginBottom:14}}>
            <div style={{flex:1,position:"relative"}}>
              <Icon name="magnifying-glass" size={14} style={{position:"absolute",left:11,top:12,color:"var(--text-muted)"}}/>
              <input value={search} onChange={e=>setSearch(e.target.value)}
                placeholder="Search by name or species"
                style={{paddingLeft:32}}/>
            </div>
            <select value={sortKey} onChange={e=>setSortKey(e.target.value)} style={{width:"auto",flexShrink:0}}>
              {Object.entries(ROSTER_SORTS).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          {sorted.length === 0 ? (
            <div style={{textAlign:"center",padding:"30px 20px",color:"var(--text-secondary)",fontSize:13}}>
              No Pokémon match "{search}"
            </div>
          ) : (
            <div className="card-grid">
              {sorted.map(p => (
                <PokemonCard powerTarget={ROSTER_SORTS[sortKey].target} key={p.id} pokemon={p} onRemoveFromRoster={onRemove} onEdit={onEdit}
                  onUpdateIngredient={onUpdateIngredient} collapsible/>
              ))}
            </div>
          )}
        </React.Fragment>
      )}
    </div>
  );
}

// ── Pokedex View ──────────────────────────────────────────────────────────────
const SLEEP_TYPES = ["Dozing", "Snoozing", "Slumbering"];
const mainSkillGroup = s => (s || "").replace(/^.*\((.+)\)$/, "$1").replace(/ Range$/, "");
// What the Pokédex can filter and group by. `of` gives the value(s) a species has.
const DEX_FACETS = {
  region:     { label: "Region",     any: "All regions",     of: s => [regionFor(s.pokedexNumber || 0)], order: REGIONS.map(r => r.name), group: true },
  sleep:      { label: "Sleep type", any: "All sleep types", of: s => [s.sleepType || "Unknown"], order: SLEEP_TYPES, group: true },
  type:       { label: "Type",       any: "All types",       of: s => [s.type], group: true },
  specialty:  { label: "Specialty",  any: "All specialties", of: s => [s.specialty], order: ["Berries", "Ingredients", "Skills", "All"], group: true },
  ingredient: { label: "Ingredient", any: "All ingredients", of: s => [...new Set([...s.ingredient0, ...s.ingredient30, ...s.ingredient60].filter(i => i.amount > 0).map(i => i.ingredient))] },
  skill:      { label: "Main skill", any: "All main skills", of: s => [mainSkillGroup(s.mainSkill)] },
  stage:      { label: "Evolution",  any: "All stages",      of: s => [s.remainingEvolutions > 0 ? "Can still evolve" : "Fully evolved"] },
};

function dexValues(facet) {
  const all = [...new Set(Object.values(GAME.species).flatMap(facet.of))];
  const at = v => { const i = (facet.order || []).indexOf(v); return i < 0 ? 999 : i; };
  return all.sort((a, b) => at(a) - at(b) || a.localeCompare(b));
}

function PokedexView({roster, onRemove, onEdit, onGoAdd, onCompareFromRoster, onUpdateIngredient}) {
  const [shiny, setShiny] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({});
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [groupBy, setGroupBy] = useState("region");
  const [showFilters, setShowFilters] = useState(false);

  if (roster.length === 0) return (
    <div style={{textAlign:"center",padding:"50px 20px"}}>
      <Icon name="poke-dex" size={48} style={{color:"var(--text-muted)",marginBottom:16}}/>
      <div className="display" style={{fontSize:18,fontWeight:600,marginBottom:8}}>Your Pokédex is empty</div>
      <div style={{fontSize:13,color:"var(--text-secondary)",marginBottom:24}}>
        Every species you own will show up here
      </div>
      <button onClick={onGoAdd}
        style={{padding:"12px 24px",background:"var(--accent)",
          border:"none",borderRadius:"var(--radius-control)",color:"var(--on-accent)",fontSize:13,fontWeight:600,
          display:"inline-flex",alignItems:"center",gap:6}}>
        <Icon name="plus" size={15}/> ADD POKÉMON
      </button>
    </div>
  );

  const collect = list => list.reduce((m, p) => { (m[p.species] = m[p.species] || []).push(p); return m; }, {});
  const everyone = collect(roster), shinies = collect(roster.filter(p => p.isShiny));
  const mine = shiny ? shinies : everyone;
  // A species whose shiny isn't in the game only counts if they somehow have it
  const inDex = (sp, isShiny) => !isShiny || !GAME.species[sp].shinyLocked || !!shinies[sp];
  const dexOrder = Object.keys(GAME.species).sort((a, b) => (GAME.species[a].pokedexNumber || 9999) - (GAME.species[b].pokedexNumber || 9999));
  const count = isShiny => {
    const list = dexOrder.filter(sp => inDex(sp, isShiny));
    return { have: list.filter(sp => (isShiny ? shinies : everyone)[sp]).length, total: list.length };
  };
  const progress = count(shiny);

  const q = search.trim().toLowerCase();
  const visible = dexOrder.filter(sp => inDex(sp, shiny) && (!ownedOnly || mine[sp])
    && (!q || sp.toLowerCase().includes(q) || String(GAME.species[sp].pokedexNumber) === q.replace(/^#?0*/, "") || (mine[sp] || []).some(p => p.name.toLowerCase().includes(q)))
    && Object.entries(filters).every(([k, v]) => !v || DEX_FACETS[k].of(GAME.species[sp]).includes(v)));
  const groups = groupBy === "none" ? [["", visible]]
    : dexValues(DEX_FACETS[groupBy]).map(v => [v, visible.filter(sp => DEX_FACETS[groupBy].of(GAME.species[sp]).includes(v))]).filter(g => g[1].length);
  const active = Object.values(filters).filter(Boolean).length;
  const filtering = active > 0 || ownedOnly || !!q;
  const clear = () => { setFilters({}); setOwnedOnly(false); setSearch(""); };
  const select = {padding:"9px 10px",fontSize:13,minWidth:0,width:"100%"};
  const found = visible.filter(sp => mine[sp]).length;

  return (
    <div>
      <div role="group" aria-label="Which Pokédex" style={{display:"flex",gap:8,marginBottom:16}}>
        {[[false, "Pokédex", "poke-dex"], [true, "Shiny Dex", "sparkle"]].map(([v, label, icon]) => {
          const on = shiny === v, n = count(v), color = v ? "var(--tier-s)" : "var(--accent-strong)";
          return (
            <button key={label} aria-pressed={on} onClick={()=>{ setShiny(v); setExpanded(null); }}
              style={{flex:1,padding:"11px 8px",borderRadius:"var(--radius-control)",fontSize:14,fontWeight:700,
                display:"flex",alignItems:"center",justifyContent:"center",gap:8,flexWrap:"wrap",
                "--icon-bg":on?"var(--accent-soft)":"var(--surface)",border:`1px solid ${on?(v?"var(--tier-s)":"var(--accent)"):"var(--border)"}`,
                background:on?(v?"var(--tier-s-bg)":"var(--accent-soft)"):"var(--surface)",color:on?color:"var(--text-secondary)"}}>
              <Icon name={icon} size={18}/> {label} <span style={{fontWeight:600,fontSize:12}}>{n.have}/{n.total}</span>
            </button>
          );
        })}
      </div>

      <div style={{marginBottom:14}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:10,marginBottom:6}}>
          <div className="display" style={{fontSize:18,fontWeight:700}}>{shiny ? "Shiny species found" : "Species found"}</div>
          <div style={{fontSize:13,color:"var(--text-secondary)"}}>{Object.values(mine).flat().length} {shiny ? "shiny Pokémon" : "Pokémon"}</div>
        </div>
        <div role="progressbar" aria-label={shiny ? "Shiny Dex progress" : "Pokédex progress"} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.have}
          style={{height:8,borderRadius:8,background:"var(--surface-alt)",overflow:"hidden"}}>
          <div style={{width:`${progress.have / progress.total * 100}%`,height:"100%",background:shiny?"var(--tier-s)":"var(--accent)"}}/>
        </div>
      </div>

      <div style={{display:"flex",gap:8,marginBottom:8,flexWrap:"wrap"}}>
        <div style={{flex:"1 1 200px",position:"relative"}}>
          <Icon name="magnifying-glass" size={14} style={{position:"absolute",left:11,top:13,color:"var(--text-muted)"}}/>
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name or number" aria-label="Search the Pokédex" style={{paddingLeft:32}}/>
        </div>
        <select aria-label="Group by" value={groupBy} onChange={e=>setGroupBy(e.target.value)} style={{...select,flex:"1 1 140px",width:"auto"}}>
          {Object.entries(DEX_FACETS).filter(([, f]) => f.group).map(([k, f]) => <option key={k} value={k}>By {f.label.toLowerCase()}</option>)}
          <option value="none">By number</option>
        </select>
        <button aria-expanded={showFilters} onClick={()=>setShowFilters(s => !s)}
          style={{padding:"9px 14px",borderRadius:"var(--radius-control)",fontSize:13,fontWeight:700,display:"flex",alignItems:"center",gap:6,
            border:`1px solid ${active||ownedOnly?"var(--accent)":"var(--border)"}`,background:active||ownedOnly?"var(--accent-soft)":"var(--surface)",
            color:active||ownedOnly?"var(--accent-strong)":"var(--text-primary)"}}>
          <Icon name="funnel" size={15}/> Filters{active + ownedOnly > 0 && ` (${active + ownedOnly})`}
        </button>
      </div>

      {showFilters && (
        <div style={{background:"var(--surface)",border:"1px solid var(--border)",borderRadius:"var(--radius-control)",padding:12,marginBottom:8}}>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill, minmax(140px, 1fr))",gap:8}}>
            {Object.entries(DEX_FACETS).map(([k, f]) => (
              <select key={k} aria-label={f.label} value={filters[k] || ""} onChange={e=>{ setFilters(x => ({...x, [k]: e.target.value})); setExpanded(null); }}
                style={{...select,borderColor:filters[k]?"var(--accent)":undefined}}>
                <option value="">{f.any}</option>
                {dexValues(f).map(v => <option key={v} value={v}>{k === "specialty" && v === "All" ? "All-rounder" : v}</option>)}
              </select>
            ))}
          </div>
          <label style={{display:"flex",alignItems:"center",gap:8,margin:"12px 2px 0",textTransform:"none",fontSize:13,fontWeight:600,letterSpacing:0,cursor:"pointer"}}>
            <input type="checkbox" checked={ownedOnly} onChange={e=>setOwnedOnly(e.target.checked)} style={{width:18,height:18,flexShrink:0}}/>
            Only the ones I have
          </label>
        </div>
      )}

      {filtering && (
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,fontSize:13,color:"var(--text-secondary)",marginBottom:6}}>
          <span role="status">{visible.length} species, you have {found}</span>
          <button onClick={clear} style={{background:"transparent",border:"none",color:"var(--accent-strong)",fontSize:13,fontWeight:700,padding:"6px 4px"}}>Clear filters</button>
        </div>
      )}
      <div style={{height:8}}/>

      {visible.length === 0 ? (
        <div style={{textAlign:"center",padding:"30px 20px",color:"var(--text-secondary)",fontSize:13}}>No species match these filters</div>
      ) : groups.map(([group, list]) => (
        <div key={group} style={{marginBottom:20}}>
          {group && (
            <h2 style={{fontSize:14,fontWeight:700,display:"flex",alignItems:"center",gap:7,margin:"0 0 10px"}}>
              {groupBy === "type" && <BerryIcon name={GAME.species[list[0]].berry} size={20}/>}
              {groupBy === "specialty" && group === "All" ? "All-rounder" : group}
              <span style={{fontWeight:400,color:"var(--text-secondary)"}}>{list.filter(sp => mine[sp]).length} of {list.length}</span>
            </h2>
          )}
          <div className="dex-grid">
            {list.map(sp => {
              const owned = mine[sp];
              const isOpen = !!owned && expanded === sp;
              const dexNo = GAME.species[sp].pokedexNumber;
              return (
                <React.Fragment key={sp}>
                  <button disabled={!owned} aria-expanded={owned ? isOpen : undefined} onClick={()=>setExpanded(isOpen ? null : sp)}
                    aria-label={`${sp}, ${owned ? `you have ${owned.length}${shiny ? " shiny" : ""}` : "not yet"}`}
                    style={{background:isOpen?"var(--accent-soft)":"var(--surface)",font:"inherit",
                      border:`1px solid ${isOpen?"var(--accent)":"var(--border)"}`,minWidth:0,width:"100%",
                      borderRadius:"var(--radius-control)",padding:"12px 6px 10px",
                      cursor:owned?"pointer":"default",opacity:owned?1:0.45,
                      display:"flex",flexDirection:"column",alignItems:"center",gap:6,position:"relative"}}>
                    {owned && owned.length > 1 && (
                      <div style={{position:"absolute",top:-7,right:-4,background:shiny?"var(--tier-s)":"var(--accent)",
                        color:shiny?"var(--bg)":"var(--on-accent)",fontSize:10,fontWeight:700,fontFamily:"'JetBrains Mono', monospace",
                        padding:"2px 7px",borderRadius:20}}>x{owned.length}</div>
                    )}
                    <div style={{filter:owned?"none":shiny?"brightness(0.35) grayscale(1)":"grayscale(1)"}}>
                      <PokemonSprite key={String(shiny)} species={sp} size={44} isShiny={!!owned && owned.some(p=>p.isShiny)}/>
                    </div>
                    <div style={{textAlign:"center",minWidth:0,width:"100%"}}>
                      <div style={{fontSize:11,fontWeight:600,color:"var(--text-primary)",
                        overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{sp}</div>
                      <div style={{fontSize:10,color:"var(--text-secondary)"}}>#{String(dexNo).padStart(3,"0")}</div>
                    </div>
                  </button>
                  {isOpen && (
                    <div style={{gridColumn:"1 / -1"}}>
                      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,margin:"4px 0 8px"}}>
                        <div style={{fontSize:13,color:"var(--text-secondary)"}}>
                          <b style={{color:"var(--text-primary)"}}>Your {shiny ? "shiny " : ""}{sp} ({owned.length})</b>
                          {" "}{[GAME.species[sp].type, GAME.species[sp].sleepType].filter(Boolean).join(" · ")}
                        </div>
                        {owned.length >= 2 && onCompareFromRoster && (
                          <button onClick={()=>onCompareFromRoster(owned)}
                            style={{padding:"5px 10px",background:"var(--accent-soft)",
                              border:"1px solid var(--accent)",borderRadius:14,color:"var(--accent-strong)",
                              fontSize:10,fontWeight:600,display:"flex",alignItems:"center",gap:4}}>
                            <Icon name="poke-compare" size={13}/> COMPARE THESE {owned.length}
                          </button>
                        )}
                      </div>
                      <div className="card-grid">
                        {[...owned].sort((a,b) => powerOf(b).total - powerOf(a).total).map(p => (
                          <PokemonCard key={p.id} pokemon={p} onRemoveFromRoster={onRemove} onEdit={onEdit}
                            onUpdateIngredient={onUpdateIngredient} collapsible/>
                        ))}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Team Builder ──────────────────────────────────────────────────────────────
const DISH_TYPE_TO_KEY = { "Curries & Stews": "curry", "Salads": "salad", "Desserts & Drinks": "dessert" };


const ROLE_ICONS = { "Dish engine":"bowl-food", "Ingredients":"bowl-food", "Cooking support":"lightning",
  "Berries (island)":"cherries", "Berries (main favorite)":"cherries", "Berries (sub favorite)":"cherries",
  "Best available":"star" };


// PokeAPI item sprites use a plain lowercase "<name>-berry" slug for all 18 berries - no
// name remapping needed (verified against gameData.json's berry list).
function berryIconUrl(name) {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${name.toLowerCase()}-berry.png`;
}

function BerryIcon({name, size}) {
  const [broken, setBroken] = useState(false);
  const s = size || 20;
  if (!name || broken) return <Icon name="cherries" size={s} style={{color:"var(--text-muted)"}}/>;
  return <img src={berryIconUrl(name)} width={s} height={s} alt="" onError={()=>setBroken(true)}
    style={{objectFit:"contain"}}/>;
}

// Sprite-based picker for Expert Mode's 3 favorite-berry fields - a native <select> can't
// show berry art, and users know berries by look more than by name.
function BerryPicker({label, value, onChange, disabledNames}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <label>{label}</label>
      <div onClick={()=>setOpen(o=>!o)}
        style={{display:"flex",alignItems:"center",gap:8,padding:"9px 12px",cursor:"pointer",
          background:"var(--surface)",border:`1px solid ${open?"var(--accent)":"var(--border)"}`,
          borderRadius:"var(--radius-control)"}}>
        <BerryIcon name={value} size={20}/>
        <span style={{fontSize:13,color:value?"var(--text-primary)":"var(--text-muted)"}}>{value || "— select —"}</span>
        <Icon name={open?"caret-up":"caret-down"} size={14} style={{marginLeft:"auto",color:"var(--text-muted)"}}/>
      </div>
      {open && (
        <div style={{display:"grid",gridTemplateColumns:"repeat(4, 1fr)",gap:6,marginTop:8,
          padding:10,background:"var(--surface-alt)",borderRadius:10,border:"1px solid var(--border)"}}>
          {GAME.berries.map(b => {
            const disabled = disabledNames.includes(b.name) && b.name !== value;
            const selected = value === b.name;
            return (
              <div key={b.name} onClick={()=>{ if (disabled) return; onChange(b.name); setOpen(false); }}
                style={{display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"7px 4px",
                  borderRadius:8,cursor:disabled?"not-allowed":"pointer",opacity:disabled?0.3:1,
                  background:selected?"var(--accent-soft)":"transparent",
                  border:`1px solid ${selected?"var(--accent)":"transparent"}`}}>
                <BerryIcon name={b.name} size={28}/>
                <span style={{fontSize:9,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>{b.name}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Pokemon Sleep's 19 cooking ingredients are game-specific assets - unlike berries
// (real Pokemon items already hosted on PokeAPI), no open sprite source exists for
// these. Each maps to the closest-fit icon in Phosphor's existing generic set
// (verified present in the library, not guessed) rather than hotlinking a
// wiki's game-art scans of uncertain license.
const INGREDIENT_ICON = {
  "Fancy Apple": "orange",
  "Moomoo Milk": "cow",
  "Greengrass Soybeans": "leaf",
  "Honey": "jar",
  "Bean Sausage": "cooking-pot",
  "Warming Ginger": "flame",
  "Snoozy Tomato": "orange-slice",
  "Fancy Egg": "egg",
  "Pure Oil": "drop",
  "Soft Potato": "carrot",
  "Fiery Herb": "pepper",
  "Greengrass Corn": "grains",
  "Soothing Cacao": "coffee-bean",
  "Rousing Coffee": "coffee",
  "Glossy Avocado": "avocado",
  "Tasty Mushroom": "potted-plant",
  "Large Leek": "plant",
  "Plump Pumpkin": "acorn",
  "Slowpoke Tail": "fish",
};

function IngredientIcon({name, size}) {
  return <Icon name={INGREDIENT_ICON[name] || "bowl-food"} size={size || 20}
    style={{color:name?"var(--accent-strong)":"var(--text-muted)"}}/>;
}

// Sprite-based picker for ingredient slots, same interaction pattern as BerryPicker -
// shows an icon per option instead of relying on players knowing 19 game-specific
// item names by text alone.
function IngredientPicker({label, value, options, onChange, locked}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <label style={{display:"flex",alignItems:"center",gap:4}}>{label} {locked && <Icon name="lock" size={10}/>}</label>
      <div onClick={()=>!locked && setOpen(o=>!o)}
        style={{display:"flex",alignItems:"center",gap:8,padding:"9px 12px",cursor:locked?"default":"pointer",
          background:"var(--surface)",border:`1px solid ${open?"var(--accent)":"var(--border)"}`,
          borderRadius:"var(--radius-control)",opacity:locked?0.6:1}}>
        <IngredientIcon name={value} size={18}/>
        <span style={{fontSize:12,color:value?"var(--text-primary)":"var(--text-muted)",overflow:"hidden",
          textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{value || "— unknown —"}</span>
        {!locked && <Icon name={open?"caret-up":"caret-down"} size={14} style={{marginLeft:"auto",color:"var(--text-muted)",flexShrink:0}}/>}
      </div>
      {open && !locked && (
        <div style={{display:"grid",gridTemplateColumns:"repeat(3, 1fr)",gap:6,marginTop:8,
          padding:10,background:"var(--surface-alt)",borderRadius:10,border:"1px solid var(--border)"}}>
          <div onClick={()=>{onChange(""); setOpen(false);}}
            style={{display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"7px 4px",
              borderRadius:8,cursor:"pointer",background:!value?"var(--accent-soft)":"transparent",
              border:`1px solid ${!value?"var(--accent)":"transparent"}`}}>
            <IngredientIcon name={null} size={22}/>
            <span style={{fontSize:9,color:"var(--text-secondary)"}}>—</span>
          </div>
          {options.map(ing => {
            const selected = value === ing;
            return (
              <div key={ing} onClick={()=>{onChange(ing); setOpen(false);}}
                style={{display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"7px 4px",
                  borderRadius:8,cursor:"pointer",background:selected?"var(--accent-soft)":"transparent",
                  border:`1px solid ${selected?"var(--accent)":"transparent"}`}}>
                <IngredientIcon name={ing} size={22}/>
                <span style={{fontSize:8,color:"var(--text-secondary)",textAlign:"center",lineHeight:1.2}}>{ing}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Dream Team ───────────────────────────────────────────────────────────────
// This week's plan. The search runs in a worker (dreamteam-worker.js); this only collects
// the week's settings, which are remembered, and shows the answer.
const WEEK_KEY = "pks_week_v1";
const EMPTY_WEEK = { island: "", berries: ["", "", ""], meal: "", bonus: "", pot: 69, oneLegendary: true, dish: "", locked: [], excluded: [] };
const EXPERT_BONUSES = { ingredient: "Ingredients", berry: "Berries", skill: "Skills" };
const isSunday = () => new Date().getDay() === 0;
const shortNumber = n => Math.round(n).toLocaleString();

function useDreamTeam(roster, week, ready) {
  const [answer, setAnswer] = useState({});
  const worker = useRef(null);
  const request = useRef(0);
  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => {
    if (!ready) { request.current++; setAnswer({}); return; }
    const id = ++request.current;
    setAnswer(a => ({...a, busy: true, error: false}));
    const timer = setTimeout(() => {
      if (!worker.current) {
        worker.current = new Worker("./dreamteam-worker.js");
        worker.current.postMessage({game: GAME});
      }
      worker.current.onmessage = ({data}) => { if (data.id === request.current) setAnswer(data.error ? {error: true} : {plan: data.plan}); };
      worker.current.onerror = () => { worker.current = null; setAnswer({error: true}); };
      worker.current.postMessage({id, roster, week});
    }, 200);
    return () => clearTimeout(timer);
  }, [roster, week, ready]);
  return answer;
}

function WeekForm({week, onChange}) {

  const island = GAME.islands[week.island];
  const pickBerries = island && (island.expert || island.weeklyBerries);
  const setBerry = (i, v) => onChange({berries: week.berries.map((b, j) => j === i ? v : b)});
  const labels = island?.expert ? ["Main favorite", "Favorite 2", "Favorite 3"] : ["Favorite 1", "Favorite 2", "Favorite 3"];
  return (
    <div>
      <div className="field">
        <label htmlFor="dt-island">Island</label>
        <select id="dt-island" value={week.island} onChange={e=>onChange({island: e.target.value, berries: ["", "", ""], bonus: ""})}>
          <option value="">Choose this week's island</option>
          {Object.keys(GAME.islands).map(i => <option key={i} value={i}>{i}</option>)}
        </select>
      </div>
      {pickBerries && (
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(150px, 1fr))",gap:"0 10px"}}>
          {labels.map((l, i) => <BerryPicker key={l} label={l + " berry"} value={week.berries[i]} onChange={v=>setBerry(i, v)} disabledNames={[...week.berries.filter((_, j) => j !== i), ...(i === 0 && island.mainBerries ? GAME.berries.map(b => b.name).filter(n => !island.mainBerries.includes(n)) : [])]}/>)}
        </div>
      )}
      {island?.expert && (
        <div className="field">
          <label>This week's bonus</label>
          <div role="group" aria-label="This week's bonus" style={{display:"flex",gap:8}}>
            {Object.entries(EXPERT_BONUSES).map(([key, label]) => (
              <button key={key} aria-pressed={week.bonus===key} onClick={()=>onChange({bonus: week.bonus === key ? "" : key})}
                style={{flex:1,minWidth:0,padding:"11px 6px",borderRadius:"var(--radius-control)",fontSize:13,fontWeight:600,
                  border:`1px solid ${week.bonus===key?"var(--accent)":"var(--border)"}`,
                  background:week.bonus===key?"var(--accent-soft)":"var(--surface)",
                  color:week.bonus===key?"var(--accent-strong)":"var(--text-secondary)"}}>{label}</button>
            ))}
          </div>
          <div style={{fontSize:12,color:"var(--text-secondary)",marginTop:5}}>Expert Mode's bonus for Pokémon with a favorite berry.</div>
        </div>
      )}
      <div className="field">
        <label>What Snorlax wants to eat</label>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {Object.entries(DISH_TYPE_TO_KEY).map(([label, key]) => (
            <button key={key} aria-pressed={week.meal===key} onClick={()=>onChange({meal: key, dish: ""})}
              style={{flex:1,minWidth:0,padding:"11px 6px",borderRadius:"var(--radius-control)",fontSize:13,fontWeight:600,
                border:`1px solid ${week.meal===key?"var(--accent)":"var(--border)"}`,
                background:week.meal===key?"var(--accent-soft)":"var(--surface)",
                color:week.meal===key?"var(--accent-strong)":"var(--text-secondary)"}}>{label}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="dt-pot">Pot size</label>
        <input id="dt-pot" type="number" inputMode="numeric" min="1" max="200" value={week.pot} onChange={e=>onChange({pot: e.target.value === "" ? "" : Math.max(0, Math.min(200, +e.target.value))})}/>
        <div style={{fontSize:12,color:"var(--text-secondary)",marginTop:5}}>Your pot on a normal day. Sunday's double pot is counted for you.</div>
      </div>
      <label style={{display:"flex",alignItems:"center",gap:8,textTransform:"none",fontSize:13,fontWeight:600,letterSpacing:0,cursor:"pointer"}}>
        <input type="checkbox" checked={week.oneLegendary} onChange={e=>onChange({oneLegendary: e.target.checked})} style={{width:18,height:18,flexShrink:0}}/>
        Only one legendary per team (Latias and Latios may go together)
      </label>
    </div>
  );
}

function swapText({times, strength}, sunday) {
  const dishes = Math.round(times * 10) / 10, parts = [];
  if (dishes) parts.push(`${dishes > 0 ? "+" : "−"}${Math.abs(dishes)} ${sunday ? "Sunday dishes" : "dishes a day"}`);
  if (Math.abs(strength) >= 50) parts.push(`${strength > 0 ? "+" : "−"}${shortNumber(Math.abs(strength))} strength`);
  return parts.join(", ") || "about the same";
}

function DreamMember({member, pokemon, byId, sunday, onPin, onLeaveOut, onSwap}) {
  const [panel, setPanel] = useState("");
  const tool = (icon, label, on, click) => (
    <button onClick={click} aria-label={`${label} ${pokemon.name}`} aria-pressed={on} title={label}
      style={{width:38,height:38,borderRadius:"50%",display:"grid",placeItems:"center",border:`1px solid ${on?"var(--accent)":"var(--border)"}`,
        background:on?"var(--accent-soft)":"transparent",color:on?"var(--accent-strong)":"var(--text-secondary)"}}><Icon name={icon} size={17}/></button>
  );
  return (
    <div style={{background:"var(--surface)",border:`1px solid ${member.locked?"var(--accent)":"var(--border)"}`,borderRadius:"var(--radius-card)",padding:"14px 16px",marginBottom:10,boxShadow:"var(--shadow-card)"}}>
      <div style={{display:"flex",gap:12,alignItems:"flex-start",flexWrap:"wrap"}}>
        <PokemonSprite species={pokemon.species} size={52} isShiny={pokemon.isShiny}/>
        <div style={{flex:"1 1 180px",minWidth:0}}>
          <div className="display" style={{fontSize:17,fontWeight:700,lineHeight:1.2}}>{pokemon.name}</div>
          <div style={{fontSize:12,color:"var(--text-secondary)",marginBottom:6,display:"flex",alignItems:"center",gap:5,flexWrap:"wrap"}}>
            {pokemon.species} · Lv. {pokemon.level}
            {member.favorite && <span style={{display:"inline-flex",alignItems:"center",gap:3,color:"var(--specialty-berries)",fontWeight:700}}>· <BerryIcon name={pokemon.berry} size={16}/> Favorite berry</span>}
          </div>
          {member.reasons.map(r => <div key={r} style={{fontSize:13,lineHeight:1.45}}>{r}</div>)}
          {!member.counted && <div style={{fontSize:12,color:"var(--text-muted)"}}>Its main skill isn't counted: its effect varies too much.</div>}
        </div>
        <div style={{marginLeft:"auto",display:"flex",gap:6}}>
          {tool("push-pin", member.locked ? "Unpin" : "Keep", member.locked, onPin)}
          {tool("arrows-left-right", "Swap", panel === "swap", ()=>setPanel(p => p === "swap" ? "" : "swap"))}
          {tool("prohibit", "Leave out", false, onLeaveOut)}
          {tool("info", "Details of", panel === "info", ()=>setPanel(p => p === "info" ? "" : "info"))}
        </div>
      </div>
      {panel === "swap" && (
        <div style={{marginTop:12,paddingTop:12,borderTop:"1px solid var(--border)"}}>
          {member.swaps.length === 0 && <div style={{fontSize:13,color:"var(--text-secondary)"}}>Nobody else fits this spot.</div>}
          {member.swaps.filter(o => byId.has(o.id)).map(o => {
            const p = byId.get(o.id);
            return (
              <button key={o.id} onClick={()=>{ setPanel(""); onSwap(o.id); }}
                style={{width:"100%",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"7px 10px",marginBottom:6,textAlign:"left",
                  background:"var(--surface-alt)",border:"1px solid var(--border)",borderRadius:"var(--radius-control)",color:"var(--text-primary)"}}>
                <PokemonSprite species={p.species} size={30} isShiny={p.isShiny}/>
                <span style={{flex:"1 1 130px",minWidth:0,fontSize:13,fontWeight:600}}>{p.name} <span style={{fontWeight:400,color:"var(--text-secondary)"}}>{p.species} · Lv. {p.level}</span></span>
                <span style={{fontSize:12,color:"var(--text-secondary)"}}>{swapText(o, sunday)}</span>
              </button>
            );
          })}
        </div>
      )}
      {panel === "info" && <div style={{marginTop:12}}><PokemonCard pokemon={pokemon}/></div>}
    </div>
  );
}

// "2.8 a day", "every meal", "about 4 a week"
function howOften(times, sunday) {
  if (sunday) return times >= 2.95 ? "all 3 Sunday meals" : times >= 0.95 ? `${Math.floor(times + 0.05)} of 3 Sunday meals` : "not quite one on Sunday";
  if (times >= 2.95) return "every meal";
  if (times >= 0.95) return `about ${Math.round(times * 10) / 10} a day`;
  return `about ${Math.max(1, Math.round(times * 7))} a week`;
}

function DreamTeamView({roster, onGoAdd}) {
  const [week, setWeek] = useState(() => {
    try { return {...EMPTY_WEEK, ...JSON.parse(localStorage.getItem(WEEK_KEY))}; } catch { return EMPTY_WEEK; }
  });
  useEffect(() => { try { localStorage.setItem(WEEK_KEY, JSON.stringify(week)); } catch { /* private window */ } }, [week]);
  const [sunday, setSunday] = useState(isSunday);
  const island = GAME.islands[week.island];
  const needsBerries = island && (island.expert || island.weeklyBerries);
  const ready = roster.length > 0 && !!island && !!week.meal && week.pot > 0 && (!needsBerries || week.berries.every(Boolean));
  const [editing, setEditing] = useState(!ready);
  // Choosing which dish to look at doesn't need a new search
  const {dish, ...asked} = week;
  const question = React.useMemo(() => ({...asked, sunday}), [JSON.stringify(asked), sunday]);
  const {plan, busy, error} = useDreamTeam(roster, question, ready);
  const change = patch => setWeek(w => ({...w, ...patch}));
  const byId = new Map(roster.map(p => [p.id, p]));

  if (roster.length === 0) return (
    <div style={{textAlign:"center",padding:"60px 20px"}}>
      <Icon name="poke-dream" size={40} style={{color:"var(--text-muted)",marginBottom:16}}/>
      <div className="display" style={{fontSize:18,fontWeight:600,marginBottom:8}}>Your Dream Team starts with your roster</div>
      <div style={{fontSize:13,color:"var(--text-secondary)",marginBottom:24}}>Add or import your Pokémon first</div>
      <button onClick={onGoAdd} style={{padding:"12px 24px",background:"var(--accent)",border:"none",borderRadius:"var(--radius-control)",
        color:"var(--on-accent)",fontSize:13,fontWeight:600}}>Add Pokémon</button>
    </div>
  );

  const options = plan ? plan.options : [];
  const option = options.find(o => o.dish === week.dish) || options[0];
  const members = option ? option.members.filter(m => byId.has(m.id)) : [];
  const ids = members.map(m => m.id);
  const custom = week.locked.length > 0 || week.excluded.length > 0;
  const favorites = !island ? [] : needsBerries ? week.berries.filter(Boolean) : island.berries;
  const mealLabel = Object.keys(DISH_TYPE_TO_KEY).find(k => DISH_TYPE_TO_KEY[k] === week.meal);
  const pill = {padding:"8px 14px",borderRadius:"var(--radius-pill)",fontSize:12,fontWeight:700,background:"var(--surface-alt)",border:"1px solid var(--border-strong)",color:"var(--text-primary)"};
  const passed = option?.passed && byId.get(option.passed.id);

  return (
    <div style={{maxWidth:860,margin:"0 auto"}}>
      <div style={{marginBottom:16}}>
        <h1 className="display" style={{fontSize:26,fontWeight:700,lineHeight:1.2}}>Dream Team</h1>
        <div style={{fontSize:14,color:"var(--text-secondary)"}}>The biggest dishes you can cook this week, and the team for each</div>
      </div>

      <section aria-label="This week" style={{background:"var(--surface)",border:"1px solid var(--border)",borderRadius:"var(--radius-card)",padding:"16px 18px",marginBottom:16}}>
        {editing || !ready ? (
          <React.Fragment>
            <WeekForm week={week} onChange={change}/>
            <button disabled={!ready} onClick={()=>setEditing(false)}
              style={{width:"100%",marginTop:16,padding:13,borderRadius:"var(--radius-pill)",border:"none",fontSize:14,fontWeight:700,
                background:ready?"var(--accent)":"var(--surface-alt)",color:ready?"var(--on-accent)":"var(--text-muted)"}}>
              {ready ? "Show my Dream Team" : !island ? "Choose the island to start" : needsBerries && !week.berries.every(Boolean) ? "Choose the three favorite berries" : !week.meal ? "Choose what Snorlax wants to eat" : "Fill in your pot size"}
            </button>
          </React.Fragment>
        ) : (
          <React.Fragment>
            <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
              <div style={{flex:1,minWidth:180}}>
                <div className="display" style={{fontSize:17,fontWeight:700}}>{week.island}</div>
                <div style={{fontSize:13,color:"var(--text-secondary)",display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                  <span>{mealLabel} · pot of {sunday ? week.pot * 2 : week.pot}{island.expert && week.bonus ? ` · ${EXPERT_BONUSES[week.bonus]} bonus` : ""}</span>
                  {favorites.map(b => <span key={b} style={{display:"inline-flex",alignItems:"center",gap:3}}><BerryIcon name={b} size={18}/>{b}</span>)}
                </div>
              </div>
              <button onClick={()=>setEditing(true)} style={pill}>Change week</button>
            </div>
            <div role="group" aria-label="Cooking day" style={{display:"flex",gap:8,marginTop:14}}>
              {[[false, "Monday to Saturday"], [true, "Sunday"]].map(([v, label]) => (
                <button key={label} aria-pressed={sunday===v} onClick={()=>setSunday(v)}
                  style={{flex:1,padding:"9px 8px",borderRadius:"var(--radius-control)",fontSize:13,fontWeight:600,
                    border:`1px solid ${sunday===v?"var(--accent)":"var(--border)"}`,background:sunday===v?"var(--accent-soft)":"transparent",
                    color:sunday===v?"var(--accent-strong)":"var(--text-secondary)"}}>{label}</button>
              ))}
            </div>
          </React.Fragment>
        )}
      </section>

      {ready && !editing && error && (
        <div role="alert" style={{background:"var(--danger-bg)",border:"1px solid var(--danger)",color:"var(--danger)",borderRadius:"var(--radius-control)",padding:"14px 16px"}}>
          Your team couldn't be calculated. Reload the app and try again.
        </div>
      )}
      {ready && !editing && !plan && busy && <div role="status" style={{textAlign:"center",padding:40,color:"var(--text-secondary)"}}>Finding your biggest dishes…</div>}

      {ready && !editing && option && (
        <div aria-busy={!!busy} style={{opacity:busy?0.55:1,transition:"opacity .15s"}}>
          {option.dish ? (
            <React.Fragment>
              <h2 className="display" style={{fontSize:18,fontWeight:700,marginBottom:10}}>Your biggest dishes</h2>
              <div role="group" aria-label="Dish" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(230px, 1fr))",gap:10,marginBottom:20}}>
                {options.map(o => {
                  const on = o === option;
                  return (
                    <button key={o.dish} aria-pressed={on} onClick={()=>change({dish: o.dish})}
                      style={{textAlign:"left",padding:"14px 16px",borderRadius:"var(--radius-card)",color:"var(--text-primary)",
                        border:`2px solid ${on?"var(--accent)":"var(--border)"}`,background:on?"var(--accent-soft)":"var(--surface)"}}>
                      <div className="display" style={{fontSize:16,fontWeight:700,lineHeight:1.25}}>{o.dish}</div>
                      <div style={{fontSize:13,color:"var(--text-secondary)"}}>{o.size} ingredients · {shortNumber(o.value)} base strength</div>
                      <div style={{fontSize:14,fontWeight:700,marginTop:5,color:"var(--accent-strong)"}}>{howOften(o.times, sunday)}</div>
                      {o.needsPotSkill && <div style={{fontSize:12,color:"var(--text-secondary)"}}>Only when a skill makes the pot bigger</div>}
                    </button>
                  );
                })}
              </div>

              <section aria-label="Ingredients" style={{background:"var(--surface)",border:"1px solid var(--border)",borderRadius:"var(--radius-card)",padding:"14px 18px",marginBottom:20}}>
                {option.needs.map(n => {
                  const short = n.found / n.need === Math.min(...option.needs.map(x => x.found / x.need)) && option.times < 2.95;
                  return (
                    <div key={n.name} style={{display:"flex",alignItems:"center",gap:10,padding:"5px 0",fontSize:14}}>
                      <IngredientIcon name={n.name} size={18}/>
                      <span style={{flex:1,minWidth:0}}><b>{n.need}</b> {n.name}{short && <span style={{fontSize:12,color:"var(--text-secondary)"}}> · runs out first</span>}</span>
                      <span style={{color:"var(--text-secondary)",fontSize:13,whiteSpace:"nowrap"}}>finds {shortNumber(n.found)} {sunday ? "in a week" : "a day"}</span>
                    </div>
                  );
                })}
              </section>
            </React.Fragment>
          ) : (
            <div style={{background:"var(--tier-s-bg)",border:"1px solid var(--tier-s)",color:"var(--tier-s)",borderRadius:"var(--radius-control)",padding:"12px 14px",fontSize:13,marginBottom:16}}>
              No team from your roster can supply a full recipe by itself. This is your strongest team.
            </div>
          )}

          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",marginBottom:10}}>
            <div>
              <h2 className="display" style={{fontSize:18,fontWeight:700}}>The team</h2>
              <div style={{fontSize:13,color:"var(--text-secondary)"}}>Besides the dish, about {shortNumber(option.berries + option.skills)} strength a day from berries and skills</div>
            </div>
            {custom && <button onClick={()=>change({locked: [], excluded: []})} style={pill}>Back to the best team</button>}
          </div>
          {members.map(m => (
            <DreamMember key={m.id} member={m} pokemon={byId.get(m.id)} byId={byId} sunday={sunday}
              onPin={()=>change({locked: m.locked ? week.locked.filter(x => x !== m.id) : [...week.locked.filter(x => ids.includes(x)), m.id]})}
              onLeaveOut={()=>change({locked: week.locked.filter(x => x !== m.id), excluded: [...week.excluded, m.id]})}
              onSwap={id=>change({dish: option.dish || "", locked: ids.map(x => x === m.id ? id : x)})}/>
          ))}
          {passed && (
            <div style={{fontSize:13,color:"var(--text-secondary)",margin:"0 0 12px",lineHeight:1.5}}>
              {passed.name} would score a little higher, but {option.passed.berry} isn't a favorite berry this week, so it was left out.
            </div>
          )}
          {option.tired && (
            <div style={{background:"var(--tier-s-bg)",border:"1px solid var(--tier-s)",color:"var(--tier-s)",borderRadius:"var(--radius-control)",padding:"12px 14px",fontSize:13,marginBottom:12}}>
              Nobody here restores the team's energy. The estimate already counts them slowing down.
            </div>
          )}
          {week.excluded.some(id => byId.has(id)) && (
            <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",fontSize:13,marginBottom:14}}>
              <span style={{color:"var(--text-secondary)"}}>Left out:</span>
              {week.excluded.filter(id => byId.has(id)).map(id => (
                <button key={id} onClick={()=>change({excluded: week.excluded.filter(x => x !== id)})} aria-label={`Allow ${byId.get(id).name} again`}
                  style={{...pill,padding:"5px 11px"}}>{byId.get(id).name} <Icon name="x" size={10}/></button>
              ))}
            </div>
          )}

          <p style={{fontSize:12,color:"var(--text-muted)",lineHeight:1.6,margin:"16px 0"}}>
            Estimates from what each team finds{sunday ? " and saves during the week" : ""}, with a full night's sleep. They don't include ingredients already in your bag, camp tickets or events{island.expert && !week.bonus ? ", or this week's Expert Mode bonus (choose it in Change week)" : ""}.
          </p>
        </div>
      )}
    </div>
  );
}

// ── Weekly Results Board ─────────────────────────────────────────────────────
// Replaces the manual log Omar/Luis/Jeriel have kept by hand since Aug 2024. Own
// localStorage key + its own export/import JSON, same pattern as the roster - each
// device keeps a copy, one person is the scribe (no backend, individual-use decision).
const EMPTY_BOARD = { players: ["Omar", "Luis", "Jeriel"], weeks: [], shinyLog: [], shinyBaseCounts: {} };
const EMPTY_WEEK_FORM = { dateLabel: "", island: "", winners: [], dishType: "", winnerRP: "", closenessMargin: "", note: "" };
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

function computeIslandWins(board, player) {
  const counts = {};
  board.weeks.filter(w => w.winners.includes(player)).forEach(w => {
    if (w.island) counts[w.island] = (counts[w.island]||0) + 1;
  });
  return counts;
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
        <span style={{fontSize:11,color:"var(--text-secondary)"}}>{label}</span>
        <span style={{fontSize:11,color,fontFamily:"'JetBrains Mono', monospace",fontWeight:700}}>{value}</span>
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
    onAdd({...form, id: makeId("week"), winnerRP: form.winnerRP ? parseInt(form.winnerRP) : undefined});
    setForm(EMPTY_WEEK_FORM);
  }
  return (
    <div style={{background:"var(--surface-alt)",border:"1px solid var(--border)",
      borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:20}}>
      <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:10,
        letterSpacing:"0.05em"}}>LOG THIS WEEK'S RESULT</div>
      <div className="field">
        <label>Week / date range *</label>
        <input value={form.dateLabel} placeholder="e.g. Jul 1 - Jul 7, 2026"
          onChange={e=>set("dateLabel", e.target.value)}/>
      </div>
      <div className="field">
        <label>Island *</label>
        <select value={form.island} onChange={e=>set("island", e.target.value)}>
          <option value="">— select —</option>
          {Object.keys(GAME.islands).map(i => <option key={i} value={i}>{i}</option>)}
          <option value="Mix">Mix</option>
        </select>
      </div>
      <div className="field">
        <label>Winner(s) * — tap all that tied</label>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {board.players.map(p => (
            <button key={p} onClick={()=>toggleWinner(p)}
              style={{padding:"8px 14px",borderRadius:20,fontSize:12,fontWeight:600,
                border:`1px solid ${form.winners.includes(p)?"var(--accent)":"var(--border)"}`,
                background:form.winners.includes(p)?"var(--accent-soft)":"var(--surface)",
                color:form.winners.includes(p)?"var(--accent-strong)":"var(--text-secondary)"}}>
              {p}
            </button>
          ))}
        </div>
      </div>
      <div style={{display:"flex",gap:10}}>
        <div className="field" style={{flex:1}}>
          <label>Dish type</label>
          <select value={form.dishType} onChange={e=>set("dishType", e.target.value)}>
            <option value="">—</option>
            {Object.keys(DISH_TYPE_TO_KEY).map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="field" style={{flex:1}}>
          <label>Winner RP</label>
          <input type="number" inputMode="numeric" value={form.winnerRP} placeholder="optional"
            onChange={e=>set("winnerRP", e.target.value)}/>
        </div>
      </div>
      <div className="field">
        <label>Closeness margin</label>
        <input value={form.closenessMargin} placeholder="e.g. won by 3,200 RP"
          onChange={e=>set("closenessMargin", e.target.value)}/>
      </div>
      <div className="field" style={{marginBottom:10}}>
        <label>Note</label>
        <input value={form.note} placeholder="optional"
          onChange={e=>set("note", e.target.value)}/>
      </div>
      <button onClick={handleAdd} disabled={!valid}
        style={{width:"100%",padding:12,border:"none",borderRadius:"var(--radius-control)",fontSize:13,fontWeight:600,
          background:valid?"var(--accent)":"var(--surface)",color:valid?"var(--on-accent)":"var(--text-muted)",
          display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
        <Icon name="medal" size={15}/> LOG WEEK
      </button>
    </div>
  );
}

function ShinyLogForm({board, onAdd}) {
  const [form, setForm] = useState(EMPTY_SHINY_FORM);
  function set(k,v){ setForm(prev=>({...prev,[k]:v})); }
  const valid = form.player && form.species.trim();
  function handleAdd() {
    if (!valid) return;
    onAdd({...form, id: makeId("shiny")});
    setForm(EMPTY_SHINY_FORM);
  }
  return (
    <div style={{background:"var(--surface-alt)",border:"1px solid var(--border)",
      borderRadius:"var(--radius-control)",padding:"14px 16px",marginBottom:16}}>
      <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:10,
        letterSpacing:"0.05em"}}>LOG A SHINY</div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
        {board.players.map(p => (
          <button key={p} onClick={()=>set("player", p)}
            style={{padding:"8px 14px",borderRadius:20,fontSize:12,fontWeight:600,
              border:`1px solid ${form.player===p?"var(--tier-s)":"var(--border)"}`,
              background:form.player===p?"var(--tier-s-bg)":"var(--surface)",
              color:form.player===p?"var(--tier-s)":"var(--text-secondary)"}}>
            {p}
          </button>
        ))}
      </div>
      <div style={{display:"flex",gap:10}}>
        <div className="field" style={{flex:1}}>
          <label>Species</label>
          <input value={form.species} placeholder="e.g. Vaporeon" onChange={e=>set("species", e.target.value)}/>
        </div>
        <div className="field" style={{flex:1}}>
          <label>Date</label>
          <input value={form.date} placeholder="optional" onChange={e=>set("date", e.target.value)}/>
        </div>
      </div>
      <button onClick={handleAdd} disabled={!valid}
        style={{width:"100%",padding:11,border:"none",borderRadius:"var(--radius-control)",fontSize:12,fontWeight:600,
          background:valid?"var(--tier-s)":"var(--surface)",color:valid?"var(--on-accent)":"var(--text-muted)",
          display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
        <Icon name="sparkle" size={14}/> ADD TO SHINY LOG
      </button>
    </div>
  );
}

function BoardView({board, onAddWeek, onRemoveWeek, onAddShiny, onExport, onImport}) {
  const fileRef = useRef();
  const [tab, setTab] = useState("standings");
  const standings = computeStandings(board);
  const dishCounts = computeDishCounts(board);
  const maxPoints = Math.max(1, ...standings.map(s=>s.points));
  const recentWeeks = [...board.weeks].reverse();

  const TABS = [
    { key: "standings", label: "Standings", icon: "medal" },
    { key: "history",   label: "History",   icon: "list" },
    { key: "shiny",     label: "Shiny Log", icon: "sparkle" },
  ];

  return (
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
        <div>
          <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>WEEKLY RESULTS BOARD</div>
          <div className="display" style={{fontSize:18,fontWeight:600}}>{board.weeks.length} weeks logged</div>
        </div>
        <div style={{display:"flex",gap:8}}>
          <button onClick={onExport}
            style={{padding:"8px 12px",background:"var(--surface-alt)",border:"1px solid var(--border-strong)",
              borderRadius:16,color:"var(--text-primary)",fontSize:11,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
            <Icon name="download" size={13}/> EXPORT
          </button>
          <button onClick={()=>fileRef.current?.click()}
            style={{padding:"8px 12px",background:"var(--surface-alt)",border:"1px solid var(--border-strong)",
              borderRadius:16,color:"var(--text-primary)",fontSize:11,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
            <Icon name="upload" size={13}/> IMPORT
          </button>
          <input ref={fileRef} type="file" accept=".json" style={{display:"none"}}
            onChange={e => {
              const f = e.target.files[0];
              if (!f) return;
              const r = new FileReader();
              r.onload = ev => onImport(ev.target.result);
              r.readAsText(f);
              e.target.value = "";
            }}/>
        </div>
      </div>

      <div style={{display:"flex",gap:6,marginBottom:16}}>
        {TABS.map(t => (
          <button key={t.key} onClick={()=>setTab(t.key)}
            style={{flex:1,padding:"8px 4px",borderRadius:8,fontSize:11,fontWeight:600,
              border:`1px solid ${tab===t.key?"var(--accent)":"var(--border)"}`,
              background:tab===t.key?"var(--accent-soft)":"var(--surface)",
              color:tab===t.key?"var(--accent-strong)":"var(--text-secondary)",
              display:"flex",alignItems:"center",justifyContent:"center",gap:5}}>
            <Icon name={t.icon} size={13}/> {t.label}
          </button>
        ))}
      </div>

      {tab === "standings" && (
        <React.Fragment>
          <WeekEntryForm board={board} onAdd={onAddWeek}/>

          <div style={{background:"var(--surface)",border:"1px solid var(--border)",
            borderRadius:"var(--radius-card)",padding:16,marginBottom:16}}>
            <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:10,
              letterSpacing:"0.05em"}}>STANDINGS</div>
            {standings.map((s,i) => (
              <div key={s.player} style={{marginBottom:10}}>
                <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:3}}>
                  {i===0 && s.points>0 && <Icon name="medal" size={13} style={{color:"var(--tier-s)"}}/>}
                  <span style={{fontSize:13,fontWeight:600,color:"var(--text-primary)"}}>{s.player}</span>
                  <span style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginLeft:"auto"}}>
                    {s.points} pts · {s.wins} wins
                  </span>
                </div>
                <div style={{height:8,background:"var(--surface-alt)",borderRadius:4}}>
                  <div style={{height:"100%",width:`${maxPoints>0?(s.points/maxPoints)*100:0}%`,
                    background:i===0?"var(--tier-s)":"var(--accent)",borderRadius:4}}/>
                </div>
              </div>
            ))}
            {standings.every(s=>s.points===0) && (
              <div style={{fontSize:12,color:"var(--text-muted)"}}>No weeks logged yet — add one above</div>
            )}
          </div>

          <div style={{background:"var(--surface)",border:"1px solid var(--border)",
            borderRadius:"var(--radius-card)",padding:16,marginBottom:16}}>
            <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:10,
              letterSpacing:"0.05em"}}>STREAKS</div>
            {board.players.map(p => {
              const {current, best} = computeStreaks(board, p);
              return (
                <div key={p} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                  padding:"6px 0",borderBottom:"1px solid var(--border)"}}>
                  <span style={{fontSize:12,color:"var(--text-primary)"}}>{p}</span>
                  <span style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",display:"flex",alignItems:"center",gap:10}}>
                    {current > 0 && <span style={{color:"var(--danger)",display:"flex",alignItems:"center",gap:3}}><Icon name="flame" size={12}/> {current} current</span>}
                    <span>best {best}</span>
                  </span>
                </div>
              );
            })}
          </div>

          <div style={{background:"var(--surface)",border:"1px solid var(--border)",
            borderRadius:"var(--radius-card)",padding:16,marginBottom:16}}>
            <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:10,
              letterSpacing:"0.05em"}}>WINS BY ISLAND</div>
            {board.players.map(p => {
              const islandWins = computeIslandWins(board, p);
              const entries = Object.entries(islandWins);
              if (entries.length === 0) return null;
              const max = Math.max(...entries.map(([,v])=>v));
              return (
                <div key={p} style={{marginBottom:12}}>
                  <div style={{fontSize:12,fontWeight:600,color:"var(--text-primary)",marginBottom:4}}>{p}</div>
                  {entries.map(([island,count]) => (
                    <BoardBar key={island} label={island} value={count} max={max} color="var(--info)"/>
                  ))}
                </div>
              );
            })}
            {board.weeks.length === 0 && <div style={{fontSize:12,color:"var(--text-muted)"}}>—</div>}
          </div>

          {Object.keys(dishCounts).length > 0 && (
            <div style={{background:"var(--surface)",border:"1px solid var(--border)",
              borderRadius:"var(--radius-card)",padding:16,marginBottom:16}}>
              <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:10,
                letterSpacing:"0.05em"}}>DISH TYPE COUNTS</div>
              {Object.entries(dishCounts).map(([dish,count]) => (
                <BoardBar key={dish} label={dish} value={count} max={Math.max(...Object.values(dishCounts))} color="var(--success)"/>
              ))}
            </div>
          )}

          {board.weeks.some(w=>w.winnerRP) && (
            <div style={{background:"var(--surface)",border:"1px solid var(--border)",
              borderRadius:"var(--radius-card)",padding:16}}>
              <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",marginBottom:10,
                letterSpacing:"0.05em"}}>RP RECORDS</div>
              {[...board.weeks].filter(w=>w.winnerRP).sort((a,b)=>b.winnerRP-a.winnerRP).slice(0,5).map(w => (
                <div key={w.id} style={{display:"flex",justifyContent:"space-between",fontSize:12,padding:"5px 0",
                  borderBottom:"1px solid var(--border)"}}>
                  <span style={{color:"var(--text-primary)"}}>{w.winners.join(" & ")} · {w.dateLabel}</span>
                  <span style={{color:"var(--text-primary)",fontFamily:"'JetBrains Mono', monospace",fontWeight:600}}>{w.winnerRP.toLocaleString()} RP</span>
                </div>
              ))}
            </div>
          )}
        </React.Fragment>
      )}

      {tab === "history" && (
        <div>
          {recentWeeks.length === 0 ? (
            <div style={{textAlign:"center",padding:"40px 20px",color:"var(--text-secondary)",fontSize:13}}>
              No weeks logged yet
            </div>
          ) : recentWeeks.map(w => (
            <div key={w.id} style={{background:"var(--surface)",border:"1px solid var(--border)",
              borderRadius:"var(--radius-card)",padding:"14px 16px",marginBottom:10}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}>
                <div>
                  <div style={{fontSize:14,fontWeight:600,color:"var(--text-primary)"}}>{w.dateLabel}</div>
                  <div style={{fontSize:11,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace"}}>{w.island}</div>
                </div>
                <button onClick={()=>onRemoveWeek(w.id)} aria-label={`Remove ${w.dateLabel}`}
                  style={{background:"var(--danger-bg)",border:"1px solid var(--danger)",borderRadius:8,
                    padding:"4px 8px",color:"var(--danger)"}}>
                  <Icon name="trash" size={12}/>
                </button>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:"var(--tier-s)",marginBottom:4}}>
                <Icon name="medal" size={13}/> {w.winners.join(w.winners.length>1 ? " & " : "")}
              </div>
              <div style={{fontSize:11,color:"var(--text-secondary)",display:"flex",gap:10,flexWrap:"wrap"}}>
                {w.dishType && <span>{w.dishType}</span>}
                {w.winnerRP && <span>{w.winnerRP.toLocaleString()} RP</span>}
                {w.closenessMargin && <span>{w.closenessMargin}</span>}
              </div>
              {w.note && <div style={{fontSize:11,color:"var(--text-muted)",marginTop:4,fontStyle:"italic"}}>{w.note}</div>}
            </div>
          ))}
        </div>
      )}

      {tab === "shiny" && (
        <div>
          <ShinyLogForm board={board} onAdd={onAddShiny}/>
          {board.players.map(p => {
            const entries = board.shinyLog.filter(s => s.player === p);
            const baseCount = board.shinyBaseCounts?.[p] || 0;
            return (
              <div key={p} style={{background:"var(--surface)",border:"1px solid var(--border)",
                borderRadius:"var(--radius-card)",padding:"14px 16px",marginBottom:10}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                  <span style={{fontSize:14,fontWeight:600,color:"var(--text-primary)"}}>{p}</span>
                  <span style={{fontSize:12,color:"var(--tier-s)",fontFamily:"'JetBrains Mono', monospace",fontWeight:700,
                    display:"flex",alignItems:"center",gap:4}}>
                    <Icon name="sparkle" size={13}/> {entries.length + baseCount} total
                    {baseCount > 0 && <span style={{color:"var(--text-muted)",fontWeight:400}}>({baseCount} pre-log)</span>}
                  </span>
                </div>
                {entries.length === 0 ? (
                  <div style={{fontSize:11,color:"var(--text-muted)"}}>No logged shinies yet</div>
                ) : entries.map(s => (
                  <div key={s.id} style={{display:"flex",alignItems:"center",gap:8,padding:"5px 0",
                    borderBottom:"1px solid var(--border)"}}>
                    <PokemonSprite species={s.species} size={26} isShiny/>
                    <span style={{fontSize:12,color:"var(--text-primary)",flex:1}}>{s.species}</span>
                    {s.date && <span style={{fontSize:10,color:"var(--text-muted)",fontFamily:"'JetBrains Mono', monospace"}}>{s.date}</span>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────
function App() {
  const [gameLoaded, setGameLoaded] = useState(false);
  const [gameError, setGameError]   = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [splashFading, setSplashFading]       = useState(false);
  const [, forceRerender]           = useState(0);
  const [view, setView]             = useState(VIEWS.ADD);
  const [compared, setCompared]     = useState([]);
  const [editTarget, setEditTarget] = useState(null);
  const [toast, setToast]           = useState(null); // {msg, undo}
  const [updateReady, setUpdateReady] = useState(false);
  const [theme, setTheme]           = useState(() => {
    const saved = store.get("pks_theme");
    if (saved) return saved;
    return (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  });
  const [roster, setRoster]         = useState(openRoster);
  const [board, setBoard]           = useState(openBoard);
  const [damaged, setDamaged]       = useState(() => [ROSTER_KEY, BOARD_KEY].filter(k => store.get(DAMAGED[k]) !== null));
  const [backup, setBackup]         = useState(() => store.json(BACKUP_KEY) || {});
  const rosterUnsaved = useSaved(ROSTER_KEY, roster, setRoster, text => { const r = window.SafeData.readRoster(text); return r.damaged ? null : r.list; });
  const boardUnsaved  = useSaved(BOARD_KEY, board, setBoard, readBoard);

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
    fetch("./gameData.json")
      .then(r => r.json())
      .then(data => { GAME = data; window.Formulas.setGame(data); setGameLoaded(true); })
      .catch(() => setGameError(true));
    fetch("./species-sprite-ids.json")
      .then(r => r.json())
      .then(data => { SPRITE_IDS = data; forceRerender(v => v+1); })
      .catch(() => { SPRITE_IDS = {}; });
  }, []);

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
    if (meta) meta.setAttribute("content", theme === "dark" ? "#1B1730" : "#FFF8ED");
  }, [theme]);

  const toastTimer = useRef();
  function showToast(msg, undo) {
    clearTimeout(toastTimer.current);
    setToast({msg, undo: undo && (() => { undo(); showToast("↩ Undone"); })});
    toastTimer.current = setTimeout(() => setToast(null), undo ? 8000 : Math.max(2200, msg.length * 70));
  }

  // Puts an item back where it was, unless it's there again
  const putBack = (list, item, at) => list.some(x => x.id === item.id) ? list : [...list.slice(0, at), item, ...list.slice(at)];

  // Adds a scan or a file to the roster, and lets it be undone
  function applyPlan(plan, update, msg) {
    const added = new Set(plan.news.map(p => p.id));
    const before = new Map(update ? plan.changed.map(p => [p.id, roster.find(o => o.id === p.id)]) : []);
    setRoster(prev => plan.apply(prev, update));
    showToast(msg, (added.size || before.size) && (() => setRoster(prev => prev.filter(p => !added.has(p.id)).map(p => before.get(p.id) || p))));
  }

  function saveToRoster(pokemon) {
    setRoster(prev => {
      const idx = prev.findIndex(p => p.id === pokemon.id);
      if (idx >= 0) {
        const copy = [...prev]; copy[idx] = pokemon; return copy;
      }
      return [...prev, pokemon];
    });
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

  function compareFromRoster(pokemonList) {
    setCompared(pokemonList);
    setView(VIEWS.COMPARE);
  }

  function startEdit(pokemon) {
    setEditTarget(pokemon);
    setView(VIEWS.ADD);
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
    if (accepted) applyPlan(plan, true, `✓ ${plan.news.length} added · ${plan.changed.length} updated`);
    setDelivery(null);
    askScanner("done", {id, accepted, news: plan.news.length, updated: plan.changed.length}).catch(() => {});
  }

  function toggleScan() {
    if (scan === "off") return setScan("looking");
    if (scan === "on") askScanner("bye").catch(() => {});
    setDelivery(null);
    setScan("off");
  }

  function applyScan(entries) {
    const plan = window.Formulas.planImport(roster, vetEntries(entries).valid);
    applyPlan(plan, true, `✓ ${plan.news.length} added · ${plan.changed.length} updated`);
  }

  function scannerPanel() {
    if (scan === "off") return null;
    const plan = delivery && planDelivery();
    return <ScannerPanel status={scan} plan={plan} onClose={toggleScan}
      onAccept={()=>finishDelivery(plan, true)} onDiscard={()=>finishDelivery(plan, false)}/>;
  }

  function importRoster(text) {
    try {
      const arr = JSON.parse(text);
      if (!Array.isArray(arr)) throw new Error();
      const { valid, reasons } = vetEntries(arr);
      // Entries already in the roster update it only with an explicit OK.
      const plan = window.Formulas.planImport(roster, valid);
      const { news, changed } = plan;
      const applyChanges = changed.length > 0 && window.confirm(
        `${changed.length} Pokémon in this file differ from your roster. Update them with the file's values?\n\nCancel keeps your roster's versions.`);
      const dupes = valid.length - news.length - (applyChanges ? changed.length : 0);
      const rejected = arr.length - valid.length;
      let msg = `✓ ${news.length} imported`;
      if (applyChanges) msg += ` · ${changed.length} updated`;
      if (dupes > 0) msg += ` · ${dupes} already owned`;
      if (rejected > 0) msg += ` · ${rejected} rejected (${Object.entries(reasons).map(([r,c]) => c > 1 ? `${r} ×${c}` : r).join(", ")})`;
      applyPlan(plan, applyChanges, msg);
    } catch {
      showToast("⚠ That isn't a DrowsyCraft file");
    }
  }

  function addWeek(week) {
    setBoard(prev => ({...prev, weeks: [...prev.weeks, week]}));
    showToast("✓ Week logged");
  }

  function removeWeek(id) {
    const at = board.weeks.findIndex(w => w.id === id), gone = board.weeks[at];
    if (!gone) return;
    setBoard(prev => ({...prev, weeks: prev.weeks.filter(w => w.id !== id)}));
    showToast("Week removed", () => setBoard(prev => ({...prev, weeks: putBack(prev.weeks, gone, at)})));
  }

  function addShiny(entry) {
    setBoard(prev => ({...prev, shinyLog: [...prev.shinyLog, entry]}));
    showToast("✓ Shiny logged");
  }

  function exportBoard() {
    downloadFile(`pks-board-${today()}.json`, JSON.stringify(board, null, 2));
  }

  function importBoard(text) {
    const data = readBoard(text), before = board;
    if (!data) return showToast("⚠ That isn't a DrowsyCraft board file");
    setBoard(data);
    showToast(`✓ Board imported · ${data.weeks.length} ${data.weeks.length === 1 ? "week" : "weeks"}`, () => setBoard(before));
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
    showToast(`✓ ${plan.news.length} Pokémon are back`);
  }

  function dataNotices() {
    const point = damaged.includes(ROSTER_KEY) ? store.json(RESTORE_KEY) : null;
    const saved = point ? window.SafeData.readRoster(JSON.stringify(point.list)).list : [];
    const missing = saved.filter(p => !roster.some(o => o.id === p.id));
    const keepFile = key => ["Save the damaged file", () => downloadFile(`damaged-${key}-${today()}.json`, store.get(DAMAGED[key]) || store.get(key) || "")];
    return (
      <React.Fragment>
        {(rosterUnsaved || boardUnsaved) && (
          <Notice tone="warn" title="Your changes aren't being saved"
            actions={[["Save a copy now", () => { if (rosterUnsaved) exportRoster(); if (boardUnsaved) exportBoard(); }]]}>
            This device has no room left for DrowsyCraft, or the browser blocks it from saving. Save a copy before closing, then free up some space.
          </Notice>
        )}
        {damaged.includes(ROSTER_KEY) && (
          <Notice tone="warn" title={roster.length ? "Some of your roster couldn't be read" : "Your saved roster couldn't be read"}
            actions={[...(missing.length ? [[`Bring back ${missing.length} Pokémon`, () => bringBack(missing)]] : []), keepFile(ROSTER_KEY), ["Continue without them", () => forgetDamage(ROSTER_KEY)]]}>
            {missing.length ? `There's a copy from ${new Date(point.at).toLocaleDateString()} on this device. Changes made after that may be missing.`
              : "There's no copy on this device. If you saved one before, use Import in Roster."}
          </Notice>
        )}
        {damaged.includes(BOARD_KEY) && (
          <Notice tone="warn" title="Your saved Board couldn't be read" actions={[keepFile(BOARD_KEY), ["Continue without it", () => forgetDamage(BOARD_KEY)]]}>
            If you saved a copy before, use Import in Board.
          </Notice>
        )}
        {view === VIEWS.ROSTER && !rosterUnsaved && window.SafeData.needsBackup({count: roster.length, savedAt: backup.at, changedAt: +store.get(CHANGED_KEY), snoozedUntil: backup.snoozedUntil}, Date.now()) && (
          <Notice tone="info" title="Keep a copy of your roster"
            actions={[["Save a copy", () => { exportRoster(); showToast("✓ Copy saved to your downloads"); }], ["Later", () => noteBackup({snoozedUntil: Date.now() + 7 * 864e5})]]}>
            Your {roster.length} Pokémon are saved only on this device. With a copy, you can get them back using Import.
          </Notice>
        )}
      </React.Fragment>
    );
  }

  const rosterIds = new Set(roster.map(p => p.id));

  const NAV = [
    { id: VIEWS.ADD,     label: "Add",      icon: "poke-add" },
    { id: VIEWS.COMPARE, label: "Compare",  icon: "poke-compare" },
    { id: VIEWS.ROSTER,  label: "Roster",   icon: "poke-roster" },
    { id: VIEWS.POKEDEX, label: "Pokedex",  icon: "poke-dex" },
    { id: VIEWS.TEAM,    label: "Dream Team", icon: "poke-dream" },
    { id: VIEWS.BOARD,   label: "Board",    icon: "poke-trophy" },
  ];

  if (gameError) return (
    <div style={{padding:40,textAlign:"center"}}>
      <Icon name="warning" size={40} style={{color:"var(--danger)",marginBottom:16}}/>
      <div style={{fontSize:18,fontWeight:700}}>DrowsyCraft couldn't load</div>
      <div style={{fontSize:14,color:"var(--text-secondary)",margin:"8px 0 20px"}}>Check your internet connection and try again. Your saved Pokémon are safe.</div>
      <button onClick={()=>window.location.reload()} style={{padding:"12px 24px",borderRadius:"var(--radius-pill)",border:"none",background:"var(--accent)",color:"var(--on-accent)",fontSize:14,fontWeight:700}}>Try again</button>
    </div>
  );

  if (!splashDismissed) return (
    <div className={`splash-screen${splashFading ? " splash-fade-out" : ""}`}
      onClick={() => {
        if (!gameLoaded || splashFading) return;
        setSplashFading(true);
        setTimeout(() => setSplashDismissed(true), 280);
      }}
      style={{minHeight:"100vh",display:"flex",flexDirection:"column",alignItems:"center",
        justifyContent:"center",gap:18,padding:"40px 24px",background:"var(--bg)",textAlign:"center",
        cursor:gameLoaded?"pointer":"default"}}>
      <img src="./splash.jpg" alt="" style={{width:"min(280px, 70vw)",borderRadius:"var(--radius-card)",
        boxShadow:"var(--shadow-card-hover)"}}/>
      <div className="display" style={{fontSize:26,fontWeight:700,color:"var(--text-primary)"}}>DrowsyCraft</div>
      <div style={{fontSize:15,color:"var(--text-secondary)",maxWidth:280}}>
        Shhh&hellip; the whole crew's out cold. 😴
      </div>
      {gameLoaded ? (
        <div className="splash-tap-hint" style={{fontSize:12,color:"var(--accent-strong)",
          fontFamily:"'JetBrains Mono', monospace",letterSpacing:"0.08em",fontWeight:700,marginTop:8}}>
          TAP ANYWHERE TO WAKE THE ROSTER UP ⚡
        </div>
      ) : (
        <div style={{fontSize:13,color:"var(--text-muted)",fontFamily:"'JetBrains Mono', monospace",letterSpacing:"0.06em"}}>
          Loading game data...
        </div>
      )}
    </div>
  );

  return (
    <div style={{minHeight:"100vh",background:"var(--bg)"}}>

      {toast && <Toast msg={toast.msg} onUndo={toast.undo}/>}

      <div style={{background:"var(--surface)",borderBottom:"2px solid var(--brand)",
        padding:"14px 16px",position:"sticky",top:0,zIndex:20,
        display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <div>
          <div className="display" style={{display:"flex",alignItems:"center",gap:8,fontSize:19,fontWeight:700,color:"var(--text-primary)"}}>
            <img src="./icon-header.png" alt="" width={28} height={28}
              style={{borderRadius:"50%",border:"2px solid var(--brand)"}}/> DrowsyCraft
          </div>
          <div style={{fontSize:10,color:"var(--text-secondary)",fontFamily:"'JetBrains Mono', monospace",letterSpacing:"0.1em"}}>
            PWA · OFFLINE READY · v{GAME.meta.version}
          </div>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <button onClick={()=>setTheme(t => t === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            style={{background:"var(--surface-alt)",border:"1px solid var(--border)",borderRadius:"50%",
              width:36,height:36,display:"flex",alignItems:"center",justifyContent:"center"}}>
            <Icon name={theme === "dark" ? "sun" : "moon-stars"} size={17} style={{color:"var(--text-secondary)"}}/>
          </button>
        </div>
      </div>

      <div className="app-content">
        {updateReady && (
          <div role="status" style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",background:"var(--accent-soft)",border:"1px solid var(--accent)",
            borderRadius:"var(--radius-control)",padding:"12px 16px",marginBottom:16}}>
            <span style={{flex:1,minWidth:160,fontSize:14,fontWeight:700}}>A new version of DrowsyCraft is ready</span>
            <button onClick={()=>window.location.reload()} style={{padding:"9px 18px",borderRadius:"var(--radius-pill)",border:"none",background:"var(--accent)",color:"var(--on-accent)",fontSize:13,fontWeight:700}}>Update</button>
          </div>
        )}
        {dataNotices()}
        <ErrorGuard key={view}>
        {(view === VIEWS.ROSTER || delivery) && scannerPanel()}
        {view === VIEWS.ADD && (
          <AddView
            onSave={p => { saveToRoster(p); }}
            onCompareAdd={addToCompare}
            onUndo={removeFromRoster}
            editTarget={editTarget}
            onDoneEdit={() => { setEditTarget(null); setView(VIEWS.ROSTER); }}
            roster={roster} onApplyScan={applyScan} scanning={scan !== "off"} scanPanel={delivery ? null : scannerPanel()} onScan={toggleScan}/>
        )}
        {view === VIEWS.COMPARE && (
          <CompareView compared={compared} roster={roster} onChange={setCompared} onAddToRoster={p => { saveToRoster(p); }}
            rosterIds={rosterIds} onClear={()=>setCompared([])}
            onGoAdd={()=>setView(VIEWS.ADD)}/>
        )}
        {view === VIEWS.ROSTER && (
          <RosterView roster={roster} onScan={toggleScan} scanning={scan !== "off"} onRemove={removeWithUndo} onEdit={startEdit}
            onGoAdd={()=>setView(VIEWS.ADD)} onExport={exportRoster} onImport={importRoster}
            onUpdateIngredient={updateIngredient} onUpdateField={updateRosterField}/>
        )}
        {view === VIEWS.POKEDEX && (
          <PokedexView roster={roster} onRemove={removeWithUndo} onEdit={startEdit}
            onGoAdd={()=>setView(VIEWS.ADD)} onCompareFromRoster={compareFromRoster}
            onUpdateIngredient={updateIngredient}/>
        )}
        {view === VIEWS.TEAM && (
          <DreamTeamView roster={roster} onGoAdd={()=>setView(VIEWS.ADD)}/>
        )}
        {view === VIEWS.BOARD && (
          <BoardView board={board} onAddWeek={addWeek} onRemoveWeek={removeWeek}
            onAddShiny={addShiny} onExport={exportBoard} onImport={importBoard}/>
        )}
        </ErrorGuard>
      </div>

      <div className="app-nav">
        {NAV.map(n => (
          <button key={n.id} data-active={view===n.id}
            onClick={()=>{ setView(n.id); if (n.id !== VIEWS.ADD) setEditTarget(null); }}
            style={{background:"transparent",border:"none",
              color:view===n.id?"var(--accent-strong)":"var(--text-secondary)",
              display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
            <Icon name={n.icon} size={22}/>
            <span style={{fontSize:10,fontWeight:600,letterSpacing:n.label.length > 8 ? 0 : "0.05em",whiteSpace:"nowrap"}}>{n.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

ReactDOM.render(<ErrorGuard whole><App/></ErrorGuard>, document.getElementById("root"));
