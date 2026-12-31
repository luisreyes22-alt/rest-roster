// Tells a shiny Pokémon by its colors. The game writes nothing about it on a Pokémon's page:
// only its small picture is painted differently. Neroli's Lab has that same picture, normal and
// shiny, so the two are laid over the one seen and only the parts that change color are looked at:
// that tells even a shiny that barely changes. When those pictures don't load or don't fit, it
// falls back on comparing overall colors with PokéAPI's pictures, which misses many.
// When it can't tell, it says null.
// Plain script: window.ShinyLook (globalThis.ShinyLook in tests).
(function (root) {
  "use strict";
  // The small picture's circle on a 1080-px-wide Pokémon page
  const SPOT = { x: 134, y: 230, r: 56 };

  // Where the game draws the picture on that page, and the size it's compared at (half)
  const ART = { x: 64, y: 164, w: 144, h: 131 }, AW = 72, AH = 66, SHIFT = 3;
  const BUBBLE = [254, 253, 238]; // the circle behind it

  // seen: AW x AH picture, 3 numbers a pixel. normal, shiny: the same as the game paints them, 4 numbers a pixel
  // (RGBA). Returns { shiny, t, off }. t: where the colors that change are, from 0 (normal) to 1 (shiny). off: how
  // far the picture is from either. shiny: true, false, null (can't tell) or undefined (it isn't this picture).
  function compare(seen, normal, shiny) {
    const over = p => { const o = new Float32Array(AW * AH * 3); for (let i = 0; i < AW * AH; i++) for (let q = 0, a = p[i * 4 + 3] / 255; q < 3; q++) o[i * 3 + q] = p[i * 4 + q] * a + BUBBLE[q] * (1 - a); return o; };
    const N = over(normal), S = over(shiny), spots = [];
    for (let i = 0; i < AW * AH; i++) {
      if (Math.min(normal[i * 4 + 3], shiny[i * 4 + 3]) < 250) continue;
      const r = N[i * 3], g = N[i * 3 + 1], b = N[i * 3 + 2], d = Math.abs(r - S[i * 3]) + Math.abs(g - S[i * 3 + 1]) + Math.abs(b - S[i * 3 + 2]);
      // The game's shadow is paler than theirs
      if (d < 12 && Math.max(r, g, b) - Math.min(r, g, b) < 12 && r > 90 && r < 190) continue;
      spots.push(i);
    }
    // A video or a night filter tints everything: the empty circle around it, whose color is known, says how much
    const back = [0, 0, 0]; let empty = 0;
    for (let i = 0; i < AW * AH; i++) if (!normal[i * 4 + 3] && (i % AW - AW / 2) ** 2 + ((i / AW | 0) - AH / 2) ** 2 < 29 ** 2) { empty++; for (let q = 0; q < 3; q++) back[q] += seen[i * 3 + q]; }
    const gain = back.map((v, q) => empty > 40 ? Math.max(0.8, Math.min(1.3, BUBBLE[q] * empty / v)) : 1);
    seen = Float32Array.from(seen, (v, i) => v * gain[i % 3]);
    let best = null;
    for (let dy = -SHIFT; dy <= SHIFT; dy++) for (let dx = -SHIFT; dx <= SHIFT; dx++) {
      let top = 0, low = 0;
      const at = [];
      for (const i of spots) {
        const x = i % AW + dx, y = (i / AW | 0) + dy;
        if (x < 0 || y < 0 || x >= AW || y >= AH) continue;
        const j = (y * AW + x) * 3; at.push(i * 3, j);
        for (let q = 0; q < 3; q++) { const d = S[i * 3 + q] - N[i * 3 + q]; top += (seen[j + q] - N[i * 3 + q]) * d; low += d * d; }
      }
      if (!at.length) continue;
      const t = low ? top / low : 0, k = Math.max(0, Math.min(1, t));
      let off = 0;
      for (let a = 0; a < at.length; a += 2) for (let q = 0; q < 3; q++) off += Math.abs(seen[at[a + 1] + q] - N[at[a] + q] - k * (S[at[a] + q] - N[at[a] + q]));
      off /= at.length / 2 * 3;
      if (!best || off < best.off) best = { t, off, low };
    }
    if (!best) return { shiny: undefined };
    best.shiny = best.off > 20 ? undefined : best.low < 12000 ? null : best.t >= 0.68 ? true : best.t <= 0.32 ? false : null;
    return best;
  }

  // The name of a species' picture at Neroli's Lab: "Ninetales (Alolan Form)" -> "ninetales_alolan"
  function artName(species) {
    const s = species.toLowerCase().replace(/['’.]/g, ""), m = /^(.+?) \((.+?)(?: form| variety)?\)$/.exec(s);
    return (m ? m[1] + "_" + m[2] : s).replace(/[ -]/g, "_");
  }

  // 12 hue steps of 30 degrees, counting only clearly colored pixels, plus (13th) how much of
  // the area was colored. rgba: RGBA bytes of a width-wide image; r < 0 counts the whole image.
  function hues(rgba, width, height, cx, cy, r) {
    const out = new Array(13).fill(0);
    let n = 0, all = 0;
    const [x0, x1, y0, y1] = r < 0 ? [0, width, 0, height] : [cx - r, cx + r, cy - r, cy + r];
    for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) {
      if (r >= 0 && (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      const i = (y * width + x) * 4;
      if (rgba[i + 3] < 200) continue;
      all++;
      const R = rgba[i] / 255, G = rgba[i + 1] / 255, B = rgba[i + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      if (mx < 0.25 || (mx - mn) / mx < 0.35) continue;
      let h = mx === R ? ((G - B) / (mx - mn)) % 6 : mx === G ? (B - R) / (mx - mn) + 2 : (R - G) / (mx - mn) + 4;
      h = (h * 60 + 360) % 360;
      out[Math.floor(h / 30) % 12]++; n++;
    }
    for (let i = 0; i < 12; i++) out[i] = n ? out[i] / n : 0;
    out[12] = n / Math.max(1, all);
    return out;
  }

  // Neighbouring hues count a little for each other: the game's paint and PokéAPI's differ slightly
  const smooth = v => v.slice(0, 12).map((x, i) => 0.5 * x + 0.25 * v[(i + 11) % 12] + 0.25 * v[(i + 1) % 12]);
  const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
  const alike = (a, b) => { const p = unit(smooth(a)), q = unit(smooth(b)); return p.reduce((t, x, i) => t + x * q[i], 0); };

  // true = shiny, false = normal, null = can't tell
  function verdict(seen, normal, shiny) {
    if (!seen || !normal || !shiny) return null;
    if (Math.min(seen[12], normal[12], shiny[12]) < 0.002 || alike(normal, shiny) > 0.9) return null;
    const a = alike(seen, normal), b = alike(seen, shiny);
    if (b - a >= 0.15 && b >= 0.5) return true;
    if (a - b >= 0.15 && a >= 0.5) return false;
    return null;
  }

  // Average of several readings of the same Pokémon
  function average(list) {
    const ok = list.filter(Boolean), mean = key => Array.from(ok[0][key], (_, i) => ok.reduce((t, v) => t + v[key][i], 0) / ok.length);
    return ok.length ? { hues: mean("hues"), art: mean("art") } : null;
  }

  // ── In a browser ─────────────────────────────────────────────────────────
  // Part of a picture at AW x AH. By halves: a canvas alone would skip pixels when it shrinks a lot
  function shrink(src, x, y, w, h) {
    let c = src;
    while (true) {
      const last = w <= AW * 2, nw = last ? AW : Math.round(w / 2), nh = last ? AH : Math.round(h / 2), o = document.createElement("canvas");
      o.width = nw; o.height = nh;
      const g = o.getContext("2d", { willReadFrequently: true });
      g.imageSmoothingQuality = "high"; g.drawImage(c, x, y, w, h, 0, 0, nw, nh);
      if (last) return g.getImageData(0, 0, AW, AH).data;
      c = o; x = y = 0; w = nw; h = nh;
    }
  }
  // The colors of the small picture in a 1080-wide page (a canvas, image or bitmap)
  function seenIn(src) {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas"), w = SPOT.r * 2;
    c.width = c.height = w;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(src, SPOT.x - SPOT.r, SPOT.y - SPOT.r, w, w, 0, 0, w, w);
    const all = hues(g.getImageData(0, 0, w, w).data, w, w, SPOT.r, SPOT.r, SPOT.r);
    const px = shrink(src, ART.x, ART.y, ART.w, ART.h), art = new Uint8ClampedArray(AW * AH * 3);
    for (let i = 0; i < AW * AH; i++) for (let q = 0; q < 3; q++) art[i * 3 + q] = px[i * 4 + q];
    return { hues: all, art };
  }

  const BASE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/";
  const refs = {};
  function picture(url) {
    return new Promise((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = url; });
  }
  async function colorsOf(url) {
    const i = await picture(url), c = document.createElement("canvas"), w = 160, h = Math.round(i.height * 160 / i.width);
    c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(i, 0, 0, w, h);
    return hues(g.getImageData(0, 0, w, h).data, w, h, 0, 0, -1);
  }
  // PokéAPI's normal and shiny colors of a sprite id, fetched once
  function reference(id) {
    return refs[id] ||= Promise.all([colorsOf(BASE + id + ".png"), colorsOf(BASE + "shiny/" + id + ".png")])
      .catch(e => { delete refs[id]; throw e; });
  }
  // The game's own picture, always the same version of the files (as dishart.js does)
  const GAME_ART = "https://raw.githubusercontent.com/SleepAPI/SleepAPI/ab14a7058ffe75ede8cb71e387e971d01146d70c/frontend/public/images/pokemon/";
  const arts = {};
  const artOf = file => picture(GAME_ART + file + ".png").then(i => shrink(i, 0, 0, i.width, i.height));
  // [normal, shiny]. shiny is null when there's only the normal one: the game has no shiny of it yet
  function gameArt(species) {
    const file = artName(species);
    return arts[file] ||= artOf(file).then(async normal => [normal, await artOf(file + "_shiny").catch(() => null)])
      .then(r => { if (!r[1]) delete arts[file]; return r; }, e => { delete arts[file]; throw e; });
  }
  // Whether what a scan saw looks shiny for this species (and its sprite id); null when offline or unclear
  async function looksShiny(seen, species, id) {
    if (!seen) return null;
    try {
      const [normal, shiny] = await gameArt(species);
      if (!shiny) return null;
      const { shiny: is } = compare(seen.art, normal, shiny);
      if (is !== undefined) return is;
    } catch { /* offline, or a species they don't have yet */ }
    if (!id) return null;
    try { const [normal, shiny] = await reference(id); return verdict(seen.hues, normal, shiny); }
    catch { return null; }
  }

  root.ShinyLook = { SPOT, ART, AW, AH, compare, artName, hues, verdict, average, seenIn, looksShiny };
})(typeof window !== "undefined" ? window : globalThis);
