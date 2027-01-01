// Reads Pokemon from a screen recording or screenshots, on this device: nothing is uploaded.
// Finds the game's Pokemon page in a 1080-wide picture and lays its fields out for the text
// reader (Tesseract, downloaded the first time). scanparse.js then makes sense of the text.
(function (root) {
  const W = 1080;
  // The page's two green section bars, "Main Skill & Sub Skills" and "Additional Stats"
  function findBars(data, w, h) {
    const bars = [];
    let from = -1;
    for (let y = 300; y <= h; y++) {
      let n = 0, hit = 0;
      if (y < h) for (let x = 620; x < 980; x += 12) { const i = (y * w + x) * 4; n++; if (data[i + 1] > 190 && data[i] < 140 && data[i + 2] < 190 && data[i + 1] - data[i] > 80) hit++; }
      const on = n && hit / n > 0.9;
      if (on && from < 0) from = y;
      if (!on && from >= 0) { if (y - from > 35 && y - from < 90) bars.push((from + y) / 2); from = -1; }
    }
    for (const a of bars) for (const b of bars) if (b - a > 850 && b - a < 1400) return { main: a, extra: b };
    return null;
  }
  // [field, x, y, width, height] in the picture. y is the top.
  function fieldsOf({ main, extra }) {
    const sub = (row, col) => [col ? 590 : 100, extra - 199 - row * 170 - 24, 400, 54];
    return [
      ["rp", 316, 166, 270, 68], ["level", 228, 234, 100, 58], ["name", 328, 234, 272, 58],
      ["frequency", 455, main - 355, 570, 72], ["carry", 440, main - 222, 220, 72],
      ["skill", 262, main + 128, 730, Math.min(extra - main - 798, 420)],
      ["sub10", ...sub(2, 0)], ["sub25", ...sub(2, 1)], ["sub50", ...sub(1, 0)], ["sub70", ...sub(1, 1)], ["sub80", ...sub(0, 0)],
      ["nature", 120, extra + 145, 350, 58], ["effect", 555, extra + 120, 470, 130],
    ].map(([f, x, y, w, h]) => ({ f, x, y: Math.round(y), w, h: Math.round(h) })).filter(r => r.h > 20);
  }
  // One tall image with every field on its own row, so a single reading covers them all
  function layOut(src, bars, scale, only) {
    const rows = fieldsOf(bars).filter(r => !only || only.includes(r.f)), GAP = 26, M = 24;
    let y = M;
    for (const r of rows) { r.k = scale * (r.f === "rp" || r.f === "carry" ? 0.8 : /^sub/.test(r.f) ? 1.2 : 1); r.top = y; y += r.h * r.k + GAP; }
    const c = document.createElement("canvas"); c.width = 800 * scale + M * 2; c.height = Math.ceil(y);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high";
    for (const r of rows) {
      const w = Math.ceil(r.w * r.k), h = Math.ceil(r.h * r.k);
      g.drawImage(src, r.x, r.y, r.w, r.h, M, r.top, w, h);
      // Stretch contrast: pale (locked) and colored text become dark on white
      const im = g.getImageData(M, r.top, w, h), d = im.data, hist = new Uint32Array(256);
      for (let i = 0; i < d.length; i += 4) { const v = r.f === "level" ? d[i] : Math.round(d[i] * .4 + d[i + 1] * .4 + d[i + 2] * .2); d[i] = v; hist[v]++; }
      const n = d.length / 4; let lo = 0, hi = 255, t = 0;
      for (; lo < 255 && (t += hist[lo]) < n * .006; lo++); t = 0;
      for (hi = 255; hi > 0 && (t += hist[hi]) < n * .4; hi--);
      const span = Math.max(25, hi - lo);
      for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, (d[i] - lo) / span * 255)); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      g.putImageData(im, M, r.top);
    }
    return { canvas: c, rows, scale, margin: M, bars };
  }
  // Read lines -> what ScanParse.parseRead expects
  function toLines(plan, lines) {
    const out = [], by = {};
    for (const l of lines) {
      const cy = (l.bbox.y0 + l.bbox.y1) / 2, r = plan.rows.find(r => cy >= r.top - 8 && cy <= r.top + r.h * r.k + 8);
      const t = l.text.trim(); if (!r || !t) continue;
      (by[r.f] ??= []).push({ t, x: r.x + (l.bbox.x0 - plan.margin) / r.k, y: r.y + (cy - r.top) / r.k });
    }
    const one = f => (by[f] || []).map(l => l.t).join(" ");
    const header = [];
    const rp = one("rp").match(/\d{1,2}[,.]?\s?\d{3}|\d{2,4}/); if (rp) header.push({ t: rp[0].replace(/\s/g, "") });
    // Without "Lv." this isn't the little card that shows while scrolled down
    const lv = one("level").match(/^\W*[Ll1I][vy]\W*(\d{1,3})/), name = one("name"); if (lv && name) header.push({ t: "Lv." + lv[1] + " " + name }); else if (lv) header.push({ t: "Lv." + lv[1] });
    out.push({ t: "Main Skill & Sub Skills", x: 107, y: plan.bars.main }, { t: "Additional Stats", x: 107, y: plan.bars.extra });
    const at = f => plan.rows.find(r => r.f === f), put = (f, t, x) => { const r = at(f); if (t) out.push({ t, x: x ?? r.x + 20, y: r.y + r.h / 2 }); };
    put("frequency", one("frequency").replace(/^.*?(?=Every)/i, "").replace(/se[c¢€]/i, "sec"));
    const carry = one("carry").match(/\d{1,3}/); if (carry) put("carry", carry[0], 468);
    for (const l of by.skill || []) {
      const m = l.t.match(/^(.*?)[\s~—-]*\bL[vy]\.?\s*([\dlI|])\W*$/);
      if (m) { if (m[1]) out.push({ ...l, t: m[1].trim() }); out.push({ t: "Lv." + m[2], x: 902, y: l.y }); } else out.push(l);
    }
    for (const s of ["sub10", "sub25", "sub50", "sub70", "sub80"]) put(s, one(s).replace(/[5$§>]\W*$/, "S").replace(/[^A-Za-z\s]/g, " ").replace(/\s+/g, " ").trim());
    for (const l of by.nature || []) put("nature", l.t.replace(/[^A-Za-z]/g, "")); put("effect", one("effect"));
    return { lines: out, header };
  }

  // ── Ingredients ────────────────────────────────────────────────────────────
  // The game shows them as pictures, so they're told apart by their colors: a 6x5 grid of how far
  // each part is from the bubble behind it. A locked one is only paler, which makes no difference
  // once scaled. LOOKS are averages of real readings ((value + .64) x 200, in base64).
  const GRID = { cols: 6, rows: 5, w: 18, h: 17 }, BUBBLE = [254, 251, 226];
  const LOOKS = {
    mean: "gH98h4qIj5iXkpyfjJaYhIWDg4SBi5iZiZWbjJWejpqiiI6OhYiHiJebhpSeiJahjJuliZGThIaFi5qfiJWdh5eei5qfh42MgYF+i5KUi5idipeciZKUgoOA",
    "Fancy Apple": "f4CDlZijlHqVjnp8cGJXdG1teHJ0c4N3b62Lf7CEaJ12dHZvdmtpdqiLc7KDbq97YJ9tc5GCdWxscpt9cbOIdq6FbqaDf5ONfHp9cnptdZ+IdJ2Ke6ecgYWH",
    "Moomoo Milk": "gH57eHJuqa6Su7F6j49/e3dzfXl1gnpzeWpVc2RQgn13dmxmenNuioFzfWpOemtPh35xdWhge3ZxjINwnpJkjIpspJp5eG1ofnx5hYV8dWNQdmRWiIiKfnp3",
    "Greengrass Soybeans": "f39+dW1raltWcHF6f5CdeXNxe3V0gYOMgoWNfIuPaXWHj5qrkpqmeH2UhHuNh3eEfHGMj5itlqO0kYOwlouugnmaaXOKhJGVfXt6a1xRclpHgX1xfpGZho2O",
    Honey: "f39/l4mGkXB1gWJhn3VqfXt6e3V1oHZuvmtZsmlUt2pTe3RvfHdzenGQe3ume3qfaXWbfHd+fHh2dXWOcn6vdHuta3+rgYCLfXt7e3p6dICcc4Onf46kgIGB",
    "Bean Sausage": "f39/b2VjcXN1X32Fcp+mhI+PenR0dWNddYCAaoZ+ZpCLgJOReXFtfoqKd42GdIyAdZ2Lc2hfiI6NbI6Qc5uYfKSce3lqcF5ag4WGi7q2fq2kgY1/alNIe3d3",
    "Warming Ginger": "gICBh520coKTYXKRX3Svi52oe3Z2dIKseI6uYXeabISecmZfcWRggH2IcHeXbX6Xan2RfICGfHh2bXeXbHWZdnyfeoiWe3p+fn1+epCoeZGqfH+ibllNenV1",
    "Snoozy Tomato": "f4CCeX18f4iKg3x4eHdsdnFxfnt9baSPmq2VqaSMZqB4eJSIgYF/aqqIb7eCarB2W51nc6aTenV0bJ5+a66Db6Z+Y6SAfZ2We3p8a2tdcpd2dqiEdZWBfn6A",
    "Fancy Egg": "f314fXhyi5SJfn1whYR6enRufHdxjIuBc19Jb11GiYh7dWhfeXBpjoh8dl1LdFxIiIZ9dWleenNsjIp/dmRfeGZmjpied2xlfnp1fHZskJ6dkaSrjpmXfXhz",
    "Pure Oil": "gH58dGtnlo2QqY+XcGBWeXNvfHZzf3NwhHijfnCji4WPcmRcd25piXt/gW2mgW6uk4CicGFXeXFtfm5bfV9OiGRgh255dWlkfnt4hoWMfGaKgmmNmZK7fnt5",
    "Soft Potato": "f359gIWHa3mLZHB+dnh4eXRxh4qKcICjZXGQXHKHWm2Hhp2pjqCmbHiecH2SaXaHXWh7gqK8goOBf521cYejeYilc4yvjaKte3h3dHBog5KTip2hg4uJe3d1",
    "Fiery Herb": "gIGDb2VlY1dSZJh0b7OQiZmXh42OfqeQh6uId7aEbq99e3t0f317i7CQip2Eh7CBe49ka1dOf4B+eoF0gYaBgquAdayCgY2HfHt9e4GMfH9pfp17foN1e3d5",
    "Greengrass Corn": "gIGCiImOal9gaGKDbWiRiZOVfnt8mH6PfHKcaVyTa2eQdGpml5aksHOcimmZcGCTem6Ki3qCiouPqGOUlWabdW2cj3aKiH2EjpKYsH+sm3CbmH2YcmJbfHh5",
    "Soothing Cacao": "f4CCdG5vaniHZHyJlKCegH6AeXR1d4CLboaZa4yRio2JtKCsfXh3d4iXfZOTeZGJl45+w6OvgYGBcoeOgJqUhpaQinhrmY2RgICDg5yaf4N1emhWZUk9enZ4",
    "Rousing Coffee": "f4CBeHR0dIGLam90bV1Vd3FxfXp7gHh0ho6LeX92gH9vgYB9i5ebgHp8nKGRl5yFjI97lqemkqivgIB+n6KVoqCPh4J9m62zhImLfn94e2pZf25flJ2Ymauu",
    "Glossy Avocado": "gIGCq5yxromikHGMhoSSeXV0goKDpYycimiVgVaPgVaLfHNydm5siWqEi1eRj1eQlVWFgXFzd3Fvl2yIiVWJkVWLl1qJgXd6fXx9iXh/qW6Vo2eRn4CXfXt8",
    "Tasty Mushroom": "f3+Aho6PgJuhdZeUfpONenZ2e3Z2kJaWlqyki6qchqCSgISAdmxpd1xOkpSHlqGRkaCMhouGd3BucFREdm1xkIV1iIB0e3RyfXt8bmBXeXd6eWtfbFZNfHh4",
    "Large Leek": "gH+AdnFweXFxnoKKr5Cbn6GnfHl5cF5ZgnVsvYOTvoWRmZCTeXNxdmJZh3lwonqHpYSBhnx7enZ1fXFognNtgG5je2hfenJwjJWVjI6OgHZvc19Uc2VffXt7",
    "Plump Pumpkin": "g4WGf5KecX+QfnqAcHh+foGCi5yrZG+ccn6YdYGQXm6Ke5Ksg5q2bHWdcXSRbHOMYWqEc461hZSnZGeQbXWYcG6UZnGVfZq7g4aIdYKcb3OUbm6WeI+oh5Oc",
    "Slowpoke Tail": "hYiQibOgZ4dkepR/cmVlenZ9kJ+kbohic4xdg6iBhIV1iZKQjJqcc4ted41YiaZ9hH5qhYp+f3+Ef6B7dY1bd4dXcFpDj5qSfn2EfYN/hauIgauBipWGjpyg",
    "Snackable Nuts": "gIB3fHtydHByW2CAgX1wipWVl7WyepKYd4OQeZOSaFhafpWtlLate6CZi6SSg4B2aWpxgaGokKCViqyWfYSEdW9/eoqOeHJmfHtwe3xogYh/gJWXfoR4enVr",
  };
  const unpack = s => Array.from(atob(s), c => (c.charCodeAt(0) - 128) / 200);
  const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
  let looks = null;
  // The ingredient in the bubble centered at cx, cy of the picture, or null if it isn't clear
  function ingredientAt(data, w, h, cx, cy) {
    const x0 = Math.round(cx) - 55, y0 = Math.round(cy) - 43, seen = [];
    if (y0 < 0 || x0 < 0 || y0 + GRID.rows * GRID.h > h || x0 + GRID.cols * GRID.w > w) return null;
    for (let r = 0; r < GRID.rows; r++) for (let c = 0; c < GRID.cols; c++) {
      const s = [0, 0, 0]; let n = 0;
      for (let y = 0; y < GRID.h; y += 2) for (let x = 0; x < GRID.w; x += 2, n++) {
        const i = ((y0 + r * GRID.h + y) * w + x0 + c * GRID.w + x) * 4;
        for (let q = 0; q < 3; q++) s[q] += BUBBLE[q] - data[i + q];
      }
      seen.push(...s.map(v => v / n));
    }
    return nameOf(seen);
  }
  // seen: the 90 numbers of the grid. The PC scanner measures them by itself (scripts/scan/capture.ps1).
  function nameOf(seen) {
    if (Math.hypot(...seen) < 60) return null; // an empty bubble
    if (!looks) { const { mean, ...all } = LOOKS; looks = { mean: unpack(mean), all: Object.entries(all).map(([n, s]) => [n, unit(unpack(s))]) }; }
    const mine = unit(unit(seen).map((x, i) => x - looks.mean[i]));
    const [best, next] = looks.all.map(([n, v]) => [n, v.reduce((t, x, i) => t + x * mine[i], 0)]).sort((a, b) => b[1] - a[1]);
    return best[1] >= 0.7 && best[1] - next[1] >= 0.05 ? best[0] : null;
  }
  // Those of Lv. 30 and 60 sit to the right of the little card, above Frequency
  function readIngredients(src, bars) {
    const { data } = src.getContext("2d").getImageData(0, 0, src.width, Math.min(src.height, 700)), out = {};
    const y = bars.main - 496;
    for (const [f, x] of [["ing30", 712], ["ing60", 890]]) { const n = ingredientAt(data, src.width, Math.min(src.height, 700), x, y); if (n) out[f] = n; }
    return out;
  }

  // ── Reading ────────────────────────────────────────────────────────────────
  const OCR = "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js";
  const OCR_HASH = "sha384-r1ru3tcf6FhnCFR4B7pIFG+BhFF9LlFtz/P1y4pblWn3AGs9y3lBx5SKLNf4+rED";
  let loading = null;
  function loadReader() {
    return loading ||= new Promise((ok, no) => {
      if (root.Tesseract) return ok();
      const s = document.createElement("script");
      Object.assign(s, { src: OCR, integrity: OCR_HASH, crossOrigin: "anonymous", onload: () => ok(), onerror: () => no(new Error("offline")) });
      document.head.append(s);
    }).catch(e => { loading = null; throw e; });
  }

  const BLOCK = { tessedit_pageseg_mode: "6", tessedit_char_whitelist: "" };
  const DIGITS = { tessedit_pageseg_mode: "7", tessedit_char_whitelist: "0123456789," };

  // Repeated 1s ("7,611") often get lost, so suspicious numbers are read again, larger.
  async function rereadNumber(worker, src, field, ok) {
    let best = "";
    await worker.setParameters(DIGITS);
    for (const k of [1, 1.5]) {
      const c = document.createElement("canvas"); c.width = field.w * k + 60; c.height = field.h * k + 40;
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(src, field.x, field.y, field.w, field.h, 30, 20, field.w * k, field.h * k);
      const t = (await worker.recognize(c)).data.text.trim();
      if (ok.test(t) && t.length > best.length) best = t;
    }
    await worker.setParameters(BLOCK);
    return best;
  }

  async function readPage(worker, src, bars, game) {
    const plan = layOut(src, bars, 1);
    const { data } = await worker.recognize(plan.canvas, {}, { blocks: true });
    const lines = (data.blocks || []).flatMap(b => b.paragraphs).flatMap(x => x.lines);
    const input = toLines(plan, lines), textOf = f => { const x = plan.rows.find(y => y.f === f); return lines.filter(l => { const cy = (l.bbox.y0 + l.bbox.y1) / 2; return cy >= x.top && cy <= x.top + x.h * x.k; }).map(l => l.text.trim()).join(""); };
    const p = root.ScanParse.parseRead(input, game);
    if (!p.level || !p.name) return p;
    Object.assign(p, readIngredients(src, bars));
    if (!/^(\d{1,2},\d{3}|\d{3})$/.test(textOf("rp"))) { const t = await rereadNumber(worker, src, plan.rows.find(x => x.f === "rp"), /^(\d{1,2},?\d{3}|\d{2,3})$/); if (t) p.rp = +t.replace(",", ""); else delete p.rp; }
    if (!/^\d{2}$/.test(textOf("carry"))) { const t = await rereadNumber(worker, src, plan.rows.find(x => x.f === "carry"), /^\d{1,2}$/); if (t && t.length > String(p.carryLimit || "").length) p.carryLimit = +t; }
    return p;
  }

  // ── Date Met ───────────────────────────────────────────────────────────────
  // It's further down than the rest, so it shows only when someone scrolls to it. Its place isn't
  // fixed: the label is looked for in all the screen below the little card, which says whose it is.
  async function readCard(worker, src) {
    const plan = layOut(src, { main: 0, extra: 0 }, 1, ["rp", "level", "name"]);
    const { data } = await worker.recognize(plan.canvas, {}, { blocks: true });
    const { header } = toLines(plan, (data.blocks || []).flatMap(b => b.paragraphs).flatMap(x => x.lines));
    const { name, level, rp } = root.ScanParse.parseRead({ lines: [], header }, null);
    return name && level && rp ? { name, level, rp } : null;
  }
  async function readText(worker, src, y, h, k, mode) {
    const c = document.createElement("canvas"); c.width = Math.round(W * k); c.height = Math.round(h * k);
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(src, 0, y, W, h, 0, 0, c.width, c.height);
    await worker.setParameters({ ...BLOCK, tessedit_pageseg_mode: mode });
    const { data } = await worker.recognize(c, {}, { blocks: true });
    await worker.setParameters(BLOCK);
    return (data.blocks || []).flatMap(b => b.paragraphs).flatMap(x => x.lines).map(l => ({ t: l.text.trim(), x: l.bbox.x0 / k, y: y + (l.bbox.y0 + l.bbox.y1) / 2 / k }));
  }
  async function readMet(worker, src, from) {
    if (src.height - from < 80) return null;
    const P = root.ScanParse, all = await readText(worker, src, from, src.height - from, 0.7, "11"), at = P.metSpot(all);
    if (!at) return null;
    // Again, only that part and larger: a date has to be exact
    const top = Math.max(from, Math.round(at.y - 50)), near = await readText(worker, src, top, Math.min(src.height - top, 180), 1.4, "11");
    return P.metOn(near) || P.metOn(all);
  }

  // A small brightness map, to tell when the screen has stopped moving
  function signature(src) {
    const c = document.createElement("canvas"); c.width = 54; c.height = Math.round(src.height / 20);
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(src, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(d.length / 4);
    for (let i = 0; i < o.length; i++) o[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    return o;
  }
  const difference = (a, b) => { if (!a || !b || a.length !== b.length) return 999; let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

  // The words of the little card (RP, level, name), in more detail. Two of the same species one after the
  // other are almost the same screen: the brightness map can't tell them apart, and this can.
  function cardMark(src) {
    const c = document.createElement("canvas"); c.width = 64; c.height = 24;
    const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(src, 216, 158, 384, 144, 0, 0, 64, 24);
    const d = g.getImageData(0, 0, 64, 24).data, o = new Uint8Array(64 * 24);
    for (let i = 0; i < o.length; i++) o[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    return o;
  }
  const sameCard = (a, b) => { if (!a || !b) return false; let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 32) n++; return n < 4; };
  const sameScreen = (a, b) => !!a && !!b && difference(a.all, b.all) < 1.2 && sameCard(a.card, b.card);

  // The little card with the Pokemon's picture, to recognize it when reviewing
  function thumbnail(src) {
    const c = document.createElement("canvas"); c.width = 300; c.height = 92;
    c.getContext("2d").drawImage(src, 36, 138, 580, 178, 0, 0, 300, 92);
    return c.toDataURL("image/jpeg", 0.8);
  }

  let keys = 0;
  const newKey = () => "s" + ++keys;
  // Counts every reading of a Pokemon and keeps the most common value of each field
  function remember(found, p, src) {
    const P = root.ScanParse;
    let c = found.find(x => P.sameScan(x.p, p));
    if (!c) found.push(c = { key: newKey(), votes: {}, reads: 0, p, picture: thumbnail(src) });
    c.reads++;
    // The small picture's colors, to tell a shiny (shinylook.js)
    const seen = root.ShinyLook && root.ShinyLook.seenIn(src);
    if (seen && (c.seen ||= []).length < 6) { c.seen.push(seen); c.colors = root.ShinyLook.average(c.seen); }
    if (p.noEffect) c.noEffect = true;
    for (const f of [...P.FIELDS, ...P.ING_FIELDS, ...P.OPTIONAL]) if (p[f] != null) { const v = (c.votes[f] ||= {}); (v[p[f]] ||= { v: p[f], n: 0 }).n++; }
    const best = {};
    for (const f of [...P.FIELDS, ...P.ING_FIELDS, ...P.OPTIONAL]) { const o = Object.values(c.votes[f] || {}).sort((a, b) => b.n - a.n || (f === "level" ? b.v - a.v : 0)); if (o.length) best[f] = o[0].v; }
    if (c.noEffect) best.noEffect = true;
    c.p = best;
    return c;
  }

  const within = (ms, start) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("timeout")), ms); start(x => { clearTimeout(t); ok(x); }, e => { clearTimeout(t); no(e); }); });

  // Resolves once this page is on screen again
  const shown = signal => new Promise(ok => {
    if (!document.hidden || signal.aborted) return ok();
    const check = () => { if (!document.hidden || signal.aborted) { document.removeEventListener("visibilitychange", check); ok(); } };
    document.addEventListener("visibilitychange", check);
  });

  // files: recordings and/or screenshots. onProgress({ part: 0..1, found: [names], phase }).
  // Returns { found: [{ key, p, picture, reads, colors }] }. dateOnly: only its card and its Date Met were seen. Stops early, keeping what it has, if signal aborts.
  // into: what an earlier call found, to add to it.
  async function scanFiles(files, { into = [], game, onProgress = () => {}, signal = {} }) {
    onProgress({ phase: "loading", part: 0, found: [] });
    await loadReader();
    const worker = await root.Tesseract.createWorker("eng", 1);
    const found = into.filter(c => !c.dateOnly), problems = [], met = into.filter(c => c.dateOnly).map(c => ({ ...c.p, picture: c.picture, colors: c.colors })); // met: Date Mets, each with the card on top
    let pages = 0;
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true });
    const show = (src, w, h) => { canvas.width = W; canvas.height = Math.round(h * W / w); g.drawImage(src, 0, 0, W, canvas.height); return findBars(g.getImageData(0, 0, W, canvas.height).data, W, canvas.height); };
    const look = async bars => {
      pages++;
      const p = root.ScanParse.fixLevel(await readPage(worker, canvas, bars, game), game);
      return p.name && p.level && p.rp ? remember(found, p, canvas) : null;
    };
    // One that was on screen for a moment only. The card and the page could be of two different ones, mid-swipe:
    // it counts only if its numbers agree with each other, as they do for one real Pokemon.
    const glimpse = async ({ picture, bars }) => {
      pages++;
      const P = root.ScanParse, p = P.fixLevel(await readPage(worker, picture, bars, game), game);
      if (p.name && p.level && p.rp && !P.missing(p).length && P.guessSpecies(p, game).length) remember(found, p, picture);
    };
    const lookUnder = async (c, bars) => {
      const day = await readMet(worker, canvas, Math.round(bars.extra + 270));
      if (day) { c.votes.metOn = { [day]: { v: day, n: 1 } }; c.p.metOn = day; }
    };
    // The rest of the page, for its Date Met
    const lookDown = async () => {
      const P = root.ScanParse, card = await readCard(worker, canvas);
      if (!card || P.byCard(card, met)) return;
      const day = await readMet(worker, canvas, 330);
      if (day) met.push({ ...card, metOn: day, picture: thumbnail(canvas), colors: root.ShinyLook && root.ShinyLook.seenIn(canvas) });
    };
    try {
      await worker.setParameters(BLOCK);
      for (let i = 0; i < files.length && !signal.aborted; i++) {
        const tell = inner => onProgress({ phase: "reading", part: (i + inner) / files.length, found: [...found.map(c => c.p), ...met.filter(m => !root.ScanParse.byCard(m, found, x => x.p))].map(p => p.name) });
        tell(0);
        try {
          if (files[i].type.startsWith("image/")) {
            const b = await createImageBitmap(files[i]);
            const bars = show(b, b.width, b.height); b.close();
            const seen = bars ? await look(bars) : await lookDown();
            if (seen && !seen.p.metOn) await lookUnder(seen, bars);
            continue;
          }
          const v = document.createElement("video"), url = URL.createObjectURL(files[i]);
          try {
            Object.assign(v, { muted: true, playsInline: true, preload: "auto" });
            await within(20000, (ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error("video")); v.src = url; });
            const length = v.duration;
            let last = null, done = null, again = 0, step = 0.25, passing = null; // step: seconds to the next look, shorter while the screen moves; passing: a page seen once so far
            for (let t = 0; t < length && !signal.aborted; t += step) {
              // Phones stop videos while another app is open: wait, then try that moment again
              let left = document.hidden;
              const leaving = () => { left = true; };
              document.addEventListener("visibilitychange", leaving);
              try { await within(8000, ok => { v.onseeked = ok; v.currentTime = t; }); }
              catch { if (left) { await shown(signal); t -= step; } continue; }
              finally { document.removeEventListener("visibilitychange", leaving); }
              const bars = show(v, v.videoWidth, v.videoHeight);
              tell(t / length);
              const sig = { all: signature(canvas), card: cardMark(canvas) }, still = sameScreen(sig, last);
              last = sig;
              step = still ? 0.25 : 0.12;
              if (!still) {
                const gone = passing;
                passing = null;
                if (bars && !sameScreen(sig, done)) {
                  const picture = document.createElement("canvas"); picture.width = canvas.width; picture.height = canvas.height;
                  picture.getContext("2d", { willReadFrequently: true }).drawImage(canvas, 0, 0);
                  passing = { picture, bars };
                }
                if (gone) await glimpse(gone);
                continue;
              }
              passing = null;
              // Read each still screen twice, so one bad reading can be outvoted
              if (!sameScreen(sig, done)) { done = sig; again = 0; } else if (++again > 1) continue;
              if (!bars) { if (!again) await lookDown(); continue; }
              const seen = await look(bars);
              // A long phone may show it under the Nature already
              if (seen && again && !seen.p.metOn) await lookUnder(seen, bars);
              tell(t / length);
            }
          } finally { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
        } catch (e) { problems.push(files[i].name); console.error(e); }
      }
    } finally { worker.terminate(); }
    for (const { metOn, picture, colors, ...card } of met) {
      const c = root.ScanParse.byCard(card, found, x => x.p);
      if (c) c.p.metOn = metOn;
      else if (!found.some(x => x.p.rp === card.rp && x.p.level === card.level)) found.push({ key: newKey(), p: { ...card, metOn }, picture, colors, reads: 1, dateOnly: true });
    }
    return { found, problems, pages, stopped: !!signal.aborted };
  }

  root.ScanReader = { sameCard, scanFiles, findBars, fieldsOf, nameOf, ingredientAt, readIngredients };
})(typeof self !== "undefined" ? self : globalThis);
