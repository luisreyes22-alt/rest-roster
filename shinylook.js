// Tells a shiny Pokémon by its colors. The game writes nothing about it on a Pokémon's page:
// only its small picture is painted differently. That picture's colors are compared with
// PokéAPI's normal and shiny pictures of the same species (the ones the app already shows).
// Checked against 152 real screenshots: 12 of 18 shinies found, no normal one taken for shiny.
// When it can't tell (grey Pokémon, shinies that barely change), it says null.
// Plain script: window.ShinyLook (globalThis.ShinyLook in tests).
(function (root) {
  "use strict";
  // The small picture's circle on a 1080-px-wide Pokémon page
  const SPOT = { x: 134, y: 230, r: 56 };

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
    const ok = list.filter(Boolean);
    if (!ok.length) return null;
    return ok[0].map((_, i) => ok.reduce((t, v) => t + v[i], 0) / ok.length);
  }

  // ── In a browser ─────────────────────────────────────────────────────────
  // The colors of the small picture in a 1080-wide page (a canvas, image or bitmap)
  function seenIn(src) {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas"), w = SPOT.r * 2;
    c.width = c.height = w;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(src, SPOT.x - SPOT.r, SPOT.y - SPOT.r, w, w, 0, 0, w, w);
    return hues(g.getImageData(0, 0, w, w).data, w, w, SPOT.r, SPOT.r, SPOT.r);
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
  // Whether colors seen in a scan look shiny for this sprite id; null when offline or unclear
  async function looksShiny(seen, id) {
    if (!seen || !id) return null;
    try { const [normal, shiny] = await reference(id); return verdict(seen, normal, shiny); }
    catch { return null; }
  }

  root.ShinyLook = { SPOT, hues, verdict, average, seenIn, looksShiny };
})(typeof window !== "undefined" ? window : globalThis);
