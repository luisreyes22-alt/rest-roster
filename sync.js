// What to send to the cloud and what to take from it, with no Firebase in sight, so node --test
// covers it. Each Pokémon is one cloud document holding its JSON text, so the cloud never has to
// understand (or mangle) our fields. Plain script: window.Sync.
(function (root) {
  "use strict";

  // The same Pokémon always gives the same text, whatever order its fields were written in
  function canon(value) {
    if (Array.isArray(value)) return "[" + value.map(canon).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).filter(k => value[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ":" + canon(value[k])).join(",") + "}";
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  // last: Map id -> text, as the cloud has it. Returns what to write, what to delete, and the new map.
  function diffRoster(last, roster) {
    const next = new Map(), set = [], remove = [];
    for (const p of roster) {
      if (!p || !p.id || next.has(p.id)) continue;
      const text = canon(p);
      next.set(p.id, text);
      if (last.get(p.id) !== text) set.push({ id: p.id, text });
    }
    for (const id of last.keys()) if (!next.has(id)) remove.push(id);
    return { set, remove, next };
  }

  // changes: [{type: "added" | "modified" | "removed", id, text}] from another device.
  // Keeps the Box's order: changed ones stay in place, new ones go at the end.
  function applyRemote(roster, changes) {
    const removed = new Set(), byId = new Map();
    for (const c of changes) {
      if (c.type === "removed") { removed.add(c.id); byId.delete(c.id); }
      else {
        try { byId.set(c.id, JSON.parse(c.text)); removed.delete(c.id); } catch (e) { /* unreadable: skip it */ }
      }
    }
    const out = [];
    for (const p of roster) {
      if (removed.has(p.id)) continue;
      if (byId.has(p.id)) { out.push(byId.get(p.id)); byId.delete(p.id); } else out.push(p);
    }
    for (const p of byId.values()) out.push(p);
    return out;
  }

  // The first sign-in on a device that already has Pokémon, when the account has some too.
  // "join": everyone; when the same Pokémon differs, the account's wins.
  function mergeRosters(cloud, local, choice) {
    if (choice === "cloud") return cloud.slice();
    if (choice === "local") return local.slice();
    const inCloud = new Set(cloud.map(p => p.id));
    return cloud.concat(local.filter(p => !inCloud.has(p.id)));
  }

  // What the first sign-in on this device should do without asking
  function firstStep(cloudCount, localCount) {
    if (!localCount) return "download";
    if (!cloudCount) return "upload";
    return "ask";
  }

  // A short fingerprint of a Pokémon's text, to remember what was last synced without a second copy of the Box
  function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  }

  // A device that synced before opens again: what changed here goes up, what changed elsewhere
  // comes down. base: {id: hash} as of the last sync; remote: [{id, text}]. If the same Pokémon
  // changed in both places, the account's version wins.
  function reconcile(base, local, remote) {
    const remoteById = new Map(remote.map(r => [r.id, r.text]));
    const localById = new Map(local.map(p => [p.id, canon(p)]));
    const changes = [], set = [], remove = [];
    for (const [id, text] of localById) {
      const was = base[id], there = remoteById.get(id);
      const changedHere = was === undefined || hash(text) !== was;
      if (there === undefined) {
        if (was === undefined || changedHere) set.push({ id, text }); // new here, or edited here after being removed elsewhere
        else changes.push({ type: "removed", id });                  // removed on another device
      } else if (text !== there) {
        const changedThere = was === undefined || hash(there) !== was;
        if (changedHere && !changedThere) set.push({ id, text });
        else changes.push({ type: "modified", id, text: there });
      }
    }
    for (const [id, text] of remoteById) {
      if (localById.has(id)) continue;
      if (base[id] !== undefined && hash(text) === base[id]) remove.push(id); // removed here
      else changes.push({ type: "added", id, text });
    }
    return { roster: applyRemote(local, changes), set, remove };
  }

  // The fingerprints to remember once the Box and the account agree
  function baseOf(roster) {
    const out = {};
    for (const p of roster) if (p && p.id) out[p.id] = hash(canon(p));
    return out;
  }

  root.Sync = { canon, hash, diffRoster, applyRemote, mergeRosters, firstStep, reconcile, baseOf };
})(typeof self !== "undefined" ? self : globalThis);
