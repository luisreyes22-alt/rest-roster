// The app in Spanish, for who turns it on in Settings (pks_lang = "es" on their device). The app is written in English
// and stays that way: here, what React is about to put on the screen is looked up in spanish.txt, one "English = Spanish"
// per line, with {} for what changes ({1}, {2}… when the order changes). What isn't there shows in English, as the
// game's own names do on purpose. Off, none of this runs.
(function () {
  const PROPS = ["title", "aria-label", "placeholder", "alt", "label"], MARK = 0xE000, isMark = c => c >= "\uE000" && c <= "\uF8FF";
  const MONTHS = {Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", May: "may", Jun: "jun", Jul: "jul", Aug: "ago", Sep: "sep", Oct: "oct", Nov: "nov", Dec: "dic",
    January: "enero", February: "febrero", March: "marzo", April: "abril", June: "junio", July: "julio", August: "agosto", September: "septiembre", October: "octubre", November: "noviembre", December: "diciembre"};
  const DAYS = {Sun: "dom", Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb"};
  const M = Object.keys(MONTHS).join("|"), D = Object.keys(DAYS).join("|");
  const exact = new Map(), patterns = [], kept = new Set(), cache = new Map(), missing = new Set(), KEPT = c => /[A-Za-z]{2}/.test(c) && !kept.has(c);
  let inside = 0; // looking up a piece of a phrase, like a name: not knowing it is normal
  const plain = s => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ");
  const upper = s => s.replace(/^(\W*)(\p{L})/u, (_, a, b) => a + b.toUpperCase());

  function learn(text) {
    for (const line of text.split("\n")) {
      const at = line.indexOf(" = ");
      if (at < 1) continue;
      const en = line.slice(0, at), es = line.slice(at + 3);
      if (!/\{d?\}/.test(en)) { exact.set(en, es); continue; }
      const parts = en.replace("{d}", "{}").split("{}").map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      patterns.push({re: new RegExp("^" + parts.join(en.includes("{d}") ? `((?:(?:${D}),? )?(?:${M}) \\d.*)` : "(.+?)") + "$"), es, weight: en.replace(/\{d?\}/g, "").length + en.includes("{d}"), start: en.split(/\{d?\}/)[0]});
    }
    cache.clear(); missing.clear();
    patterns.sort((a, b) => b.weight - a.weight);
  }
  function dates(s) {
    let m = new RegExp(`^(${M}) (\\d+)(?:, (\\d{4}))?$`).exec(s);
    if (m) return `${m[2]} ${MONTHS[m[1]]}${m[3] ? " " + m[3] : ""}`;
    m = new RegExp(`^(${M}) (\\d+) ?([–-]) ?(\\d+)$`).exec(s);
    if (m) return `${m[2]} ${m[3]} ${m[4]} ${MONTHS[m[1]]}`;
    m = new RegExp(`^(${M}) (\\d+) ([–-]) (${M}) (\\d+)$`).exec(s);
    if (m) return `${m[2]} ${MONTHS[m[1]]} ${m[3]} ${m[5]} ${MONTHS[m[4]]}`;
    m = new RegExp(`^((?:${D}), .+) ([–-]) ((?:${D}), .+)$`).exec(s);
    if (m) { const from = dates(m[1]), to = dates(m[3]); if (from && to) return `${from} ${m[2]} ${to}`; }
    m = new RegExp(`^(${D}),? (.+)$`).exec(s);
    if (m) { const rest = dates(m[2]); if (rest) return `${DAYS[m[1]]} ${rest}`; }
    return MONTHS[s] || DAYS[s] || null;
  }
  // A name, a number or a phrase of ours: what can stand where a pattern has {}
  const NAMES = /^[\p{Lu}\uE000-\uF8FF"(]\S*( ([\p{Lu}\uE000-\uF8FF"(]\S*|of|and|y|[\d,.]+))*$/u;
  function known(c) {
    if (!/[A-Za-z]{2}/.test(c) || kept.has(c)) return true;
    if (/[\uE000-\uF8FF]/.test(c)) return false; // an icon beside a word: better without the icon
    inside++;
    const is = !/ /.test(c.trim()) || find(c) !== null || (NAMES.test(c) && !/^(New|No|All|Your|The|In)\b/.test(c));
    inside--;
    return is;
  }
  // One phrase, or null when it isn't known
  function phrase(s) {
    if (exact.has(s)) return exact.get(s);
    const day = dates(s);
    if (day) return day;
    for (const p of patterns) {
      if (p.start && !s.startsWith(p.start)) continue;
      const m = p.re.exec(s);
      // Not when what changes holds the end of a sentence, or is a phrase nobody knows in a pattern that says little
      if (!m || m.slice(1).some(c => /[^.](?<!\b(?:Lv|vs))[.!?] | · /.test(c)) || (p.weight < 12 && m.slice(1).some(c => !known(c)))) continue;
      let n = 0;
      inside++;
      const out = p.es.replace(/\{(\d?)\}/g, (_, i) => say(m[i ? +i : ++n]));
      inside--;
      return out;
    }
    return null;
  }
  const lower = s => /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
  function find(s) {
    let out = phrase(s);
    if (out !== null) return out;
    if (lower(s) !== s && (out = phrase(lower(s))) !== null) return upper(out);
    // One sentence after another, or several things in one: "Lv. 30 · 2 days left"
    const split = (cut, join) => {
      const parts = s.split(cut);
      if (parts.length < 2) return null;
      const each = parts.map(find);
      if (each.every(e => e === null)) return null;
      if (!inside) each.forEach((e, i) => { if (e === null && KEPT(parts[i])) missing.add(parts[i]); });
      return each.map((e, i) => e === null ? parts[i] : e).join(join);
    };
    if ((out = split(/(?<=[.!?…])(?<!\b(?:Lv|vs)\.) (?=["+A-Z\d\uE000-\uF8FF])/, " ")) !== null) return out;
    // Icons and other elements at the ends aren't part of the phrase
    let m = /^([\uE000-\uF8FF\s·]*)(.*?)([\uE000-\uF8FF\s·]*)$/s.exec(s);
    if (m[2] && m[2] !== s && (out = find(m[2])) !== null) return m[1] + out + m[3];
    if ((out = split(" · ", " · ")) !== null || (out = split(", ", ", ")) !== null) return out;
    // The comma, the colon or the bracket around it
    m = /^([,(+]\s*)?(.*?)([,.:)]*)$/s.exec(s);
    if (m[2] !== s && (out = find(m[2])) !== null) return (m[1] || "") + out + m[3];
    return null;
  }
  // Text as it goes on the screen. Names of Pokémon, dishes and the like stay
  function say(text) {
    if (cache.has(text)) return cache.get(text);
    const s = plain(text), core = s.trim();
    let out = text;
    if (KEPT(core)) {
      const found = find(core);
      if (found === null) { if (!inside) missing.add(core); }
      else out = (s[0] === " " ? " " : "") + found.replace(/\b(Lv\.) (?=[\d\uE000-\uF8FF])/g, "$1\u00a0") + (s.length > 1 && s.at(-1) === " " ? " " : "");
    }
    if (cache.size > 5000) cache.clear();
    cache.set(text, out);
    return out;
  }
  // A sentence can come in pieces, with numbers and elements (a bold word, a link) between them: it's looked up whole
  function children(list) {
    if (!list.some(c => typeof c === "string" && c.trim())) return list.map(c => Array.isArray(c) ? children(c) : c);
    const held = [];
    const whole = list.map(c => {
      if (c === null || c === undefined || typeof c === "boolean" || c === "") return "";
      if (typeof c === "string" || typeof c === "number") return String(c);
      held.push(Array.isArray(c) ? children(c) : c);
      return String.fromCharCode(MARK + held.length - 1);
    }).join("");
    const said = say(whole);
    if (said === whole && held.length) {
      const out = list.map(c => typeof c === "string" ? say(c) : Array.isArray(c) ? children(c) : c);
      missing.delete(plain(whole).trim()); // what's missing is the pieces, if any
      return out;
    }
    if (!held.length) return [said];
    return said.split(/([\uE000-\uF8FF])/).filter(Boolean).map(p => p.length === 1 && isMark(p) ? held[p.charCodeAt(0) - MARK] : p);
  }
  function wrap(React) {
    const make = React.createElement;
    React.createElement = function (type, props, ...kids) {
      if (type === React.Fragment) return make(type, props, ...children(kids));
      if (typeof type !== "string" || type === "style" || type === "textarea") return make(type, props, ...kids);
      let next = props;
      for (const k of PROPS) if (props && typeof props[k] === "string") next = {...next, [k]: say(props[k])};
      if (type === "option" && (!props || props.value === undefined)) next = {...next, value: kids.filter(k => k !== null && k !== undefined && typeof k !== "boolean").join("")};
      if (!kids.length && props && typeof props.children === "string") kids = [props.children];
      return make(type, next, ...children(kids));
    };
  }
  let on = false;
  try { on = localStorage.getItem("pks_lang") === "es"; } catch { /* private window */ }
  window.Spanish = {
    on, missing,
    say: s => on ? say(s) : s,
    // These are names, not words to translate
    keep(data) {
      const each = v => { if (typeof v === "string") { if (!exact.has(v)) kept.add(v); } else if (v && typeof v === "object") for (const k in v) { each(k); each(v[k]); } };
      if (on) each(data);
    },
    keepAlways(names) { if (on) for (const n of names) kept.add(n); },
    // For the tests: with a list already read
    test(text) { on = true; learn(text); return {say, children, exact, patterns}; },
    ready: !on ? Promise.resolve() : fetch("./spanish.txt").then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(text => {
      learn(text); wrap(window.React); document.documentElement.lang = "es";
    }).catch(e => { console.warn("Spanish:", e); }),
  };
})();
