// Our own drawings of the ingredients and dishes, as SVG text. Nothing here is copied from the game.
//
// An ingredient is drawn once, in a 24x24 box. A dish is a shape (plate, bowl, glass, cake...)
// picked from its name, colored by what it's made of and topped with its ingredients, so a new
// recipe gets a drawing without doing anything. Plain script, like dreamteam.js.
(function (root) {
  "use strict";

  const e = (x, y, rx, ry, fill, more = "") => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${more}/>`;
  const c = (x, y, r, fill, more) => e(x, y, r, r, fill, more);
  const p = (d, fill, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
  const l = (d, stroke, w = 1.5, more = "") => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
  const r = (x, y, w, h, rx, fill, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${more}/>`;
  const shine = (x, y, rx, ry, turn = -30) => e(x, y, rx, ry, "#fff", `opacity=".55" transform="rotate(${turn} ${x} ${y})"`);

  const INGREDIENTS = {
    "Fancy Apple": p("M12 7C8 4.500 3 6.500 3 12.500S7.500 22 9.500 22c1.200 0 1.500-.6 2.500-.6s1.300.6 2.500.6c2 0 6.500-3.500 6.500-9.500S16 4.500 12 7z", "#E4483B") + l("M12 7.500c0-2 .5-3.600 1.800-5", "#7A4A25", 1.8) + p("M13.500 5.500c1-2.600 3.600-3.400 5.800-3-.4 2.600-2.600 4.200-5.800 3z", "#5FB04A") + shine(7, 11, 1.4, 2.6, 20),
    "Moomoo Milk": p("M8.500 6h7l2.300 4.500V20a2 2 0 0 1-2 2H8.200a2 2 0 0 1-2-2v-9.500z", "#F7FAFF", `stroke="#9DB8D6" stroke-width="1.200"`) + r(8, 2, 8, 4.4, 1.2, "#4F93D8") + p("M6.800 13h10.400v6H6.800z", "#8CC3F0") + c(10, 15.500, 1.5, "#fff") + c(14, 16.800, 1.2, "#fff"),
    "Greengrass Soybeans": p("M2.500 17.500C5 8 12 3 21 4c.8 0 1 .8.5 1.400C17 10.500 11 18.500 4 20c-1.200.2-1.800-1-1.500-2.500z", "#6DB844") + c(7.500, 15, 2.700, "#A6DB72") + c(12, 11, 2.700, "#A6DB72") + c(16.300, 7.700, 2.200, "#A6DB72"),
    "Honey": r(4, 7, 16, 15, 4.5, "#F5A81C") + r(5.500, 3, 13, 4.500, 1.500, "#B9793A") + p("M4 12c3 2.500 5-1.500 8 .5s5 1 8-.5v5.500A4.500 4.500 0 0 1 15.500 22h-7A4.500 4.500 0 0 1 4 17.500z", "#E08A0B") + shine(7.300, 11, 1, 2, 10),
    "Bean Sausage": `<g transform="rotate(-35 12 12)">` + r(2, 7.500, 20, 9, 4.500, "#C8553D") + l("M7 9.200v5.600M12 9.200v5.600M17 9.200v5.600", "#8E3423", 1.4) + shine(9.500, 9.200, 3, .7, 0) + `</g>`,
    "Warming Ginger": p("M4 15c-2.500-2 0-5.500 3-4.500C6.500 6.500 9 4.500 11 6c1 1 .8 2.500.8 3.500 2-1 3.200-3.500 5.700-3 2.800.7 2.500 4 .3 5.500 2.700 0 4.200 2.500 2.700 4.500-1.500 1.800-4 1-5-.5-.5 3-2.500 5-5 4.500-2-.4-2.500-2.200-2.200-4C7 17 5.500 16.500 4 15z", "#E2B765") + l("M8 12c.8.8 1.800.9 2.800.5M14.500 12.500c.4 1 .2 1.700-.3 2.500", "#B98837", 1.1),
    "Snoozy Tomato": e(12, 14, 9.300, 8, "#E8402E") + p("M12 8.500 8.500 10l.6-3L5.500 5.500l4.300-.4L12 2l2.200 3.100 4.300.4L14.900 7l.6 3z", "#4F9E3C") + shine(6.800, 13, 1.300, 2.300, 20),
    "Fancy Egg": p("M12 2.500c4 0 7.500 6 7.500 11a7.500 7.500 0 0 1-15 0c0-5 3.500-11 7.500-11z", "#FFF1D6", `stroke="#DDBB83" stroke-width="1.100"`) + c(9, 14, 1.600, "#E9C48B") + c(14.800, 11, 1.300, "#E9C48B") + c(14, 17, 1.100, "#E9C48B"),
    "Pure Oil": p("M10 2h4v5.500l3.500 4V20a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-8.500l3.500-4z", "#F7D64A") + r(9.300, 1.300, 5.400, 3, 1, "#8A6A3C") + p("M6.500 14.500h11v4.500h-11z", "#fff", `opacity=".85"`) + p("M12 14.800c1 1.200 1.600 1.900 1.600 2.600a1.600 1.600 0 0 1-3.200 0c0-.7.600-1.400 1.600-2.600z", "#E3A90F"),
    "Soft Potato": e(12, 13, 9.500, 7.300, "#D9A866", `transform="rotate(-15 12 13)"`) + c(8, 12, .9, "#A97A3F") + c(13, 10, .9, "#A97A3F") + c(16, 14, .9, "#A97A3F") + c(10.500, 16.500, .9, "#A97A3F"),
    "Fiery Herb": p("M12 22c-1-4-7-5-8-12 3 .5 4.500 2 5.500 4C9 9.500 9.500 5.500 12 2c2.500 3.500 3 7.500 2.500 12 1-2 2.500-3.500 5.500-4-1 7-7 8-8 12z", "#E5402B") + l("M12 8v12M7 12.500l4.500 5M17 12.500l-4.500 5", "#FFB199", 1),
    "Greengrass Corn": e(12, 10.500, 5.500, 9, "#FFD23E") + l("M9.500 4v13M12 2.500v15M14.500 4v13M7 7.500h10M6.700 11h10.600M7 14.500h10", "#E3A51B", .8) + p("M12 22.500C6 21 4 15.500 4.500 10c3.500 2 6 6 7.500 12.500z", "#6DB844") + p("M12 22.500c6-1.500 8-7 7.500-12.500-3.500 2-6 6-7.500 12.500z", "#4F9E3C"),
    "Soothing Cacao": `<g transform="rotate(-35 12 12)">` + e(12, 12, 10.500, 6.500, "#8A4B2A") + l("M3 12h18M5 8.700c4.500-1.500 9.500-1.500 14 0M5 15.300c4.500 1.500 9.500 1.500 14 0", "#5E2F17", 1.1) + `</g>`,
    "Rousing Coffee": e(8.500, 10, 5, 6.800, "#6B4028", `transform="rotate(-25 8.500 10)"`) + l("M6.500 4.800c2.500 3 1 7 4 10.200", "#3E2213", 1.3) + e(16, 15.500, 4.500, 6, "#835033", `transform="rotate(30 16 15.500)"`) + l("M19 10.700c-3.500 2-1.500 6-5.800 9.500", "#4A2917", 1.3),
    "Glossy Avocado": p("M12 2c3 0 4 3 5.500 6.500S20 14 18.500 17.500 14.500 22 12 22s-5-1-6.500-4.500S5 12 6.500 8.500 9 2 12 2z", "#3F7F35") + p("M12 4.500c2 0 2.700 2.300 3.900 5.200s2 4.800.8 7.200-2.700 3-4.700 3-3.500-.6-4.700-3-.4-4.300.8-7.200S10 4.500 12 4.500z", "#DDEB8A") + c(12, 14.500, 3.600, "#8A5A34") + shine(10.800, 13.300, .8, 1.2),
    "Tasty Mushroom": p("M8.700 12h6.600l.9 7.500c.2 1.700-1.700 2.500-4.200 2.500s-4.400-.8-4.200-2.500z", "#FBE9CE") + p("M12 2.500c6 0 10 4 10 8 0 2.200-2 2.800-3.500 2.800h-13C4 13.300 2 12.700 2 10.500c0-4 4-8 10-8z", "#B9653B") + c(8, 8, 1.700, "#F3CFA8") + c(14, 6, 1.400, "#F3CFA8") + c(17.500, 10, 1.200, "#F3CFA8"),
    "Large Leek": l("M5 21 13 11", "#F4F7E8", 5) + l("M11 13.500 15 8.500", "#B7DB8C", 5) + p("M13 11c-1-3.500 1-7 4.500-9.500.5 3 0 5-.8 6.500 1.500-1 3.500-1.600 6-1.300-2 4-5 6.300-7.700 6.300z", "#4F9E3C") + l("M5 21l-1.500 1.500M5 21l-2.500-.2M5 21l.3 2", "#C9B98A", .9),
    "Plump Pumpkin": e(6.500, 14.500, 4.700, 6.500, "#E9822A") + e(17.500, 14.500, 4.700, 6.500, "#E9822A") + e(12, 14.500, 5.500, 7.300, "#F59A3C") + l("M12 8c0-2 .3-3.500 2-5", "#4F8E3A", 2.400) + p("M13 6.500c2-2 4.500-2 6.500-1-1.500 2-4 2.500-6.500 1z", "#6DB844"),
    "Slowpoke Tail": l("M4 20.500c6 1 8-3 8.500-7S15 6 18 5.500", "#F49AB5", 5.500) + c(18.700, 5.300, 3.700, "#FFF6E8", `stroke="#EBC9B4" stroke-width=".8"`) + l("M6 19.200c3.500 0 4.800-2 5.300-4.500", "#FFC6D6", 1.2),
    "Snackable Nuts": e(8.500, 15, 5.500, 6.500, "#C98B4E") + p("M2.600 12.500C3 9 6 7.500 8.500 7.500s5.500 1.500 5.900 5c-3 1.400-8.800 1.400-11.800 0z", "#7E4E2A") + l("M8.500 7.500V5.300", "#7E4E2A", 1.6) + e(16.500, 16.500, 5, 4.500, "#E0AE70") + l("M13.500 14.500c2 1.500 4.500 1.500 6 .3", "#A87439", 1),
  };
  const UNKNOWN = c(12, 12, 8, "#C9CFC4") + c(9, 10, 1.500, "#fff");

  // What each ingredient turns a sauce, drink or cream into
  const TINT = {
    "Fancy Apple": "#F2B84B", "Moomoo Milk": "#FFF3DC", "Greengrass Soybeans": "#D9D08A", "Honey": "#F0A52A", "Bean Sausage": "#A9582F", "Warming Ginger": "#E0A63C",
    "Snoozy Tomato": "#E2593A", "Fancy Egg": "#FFD766", "Pure Oil": "#E6B94A", "Soft Potato": "#D9A34F", "Fiery Herb": "#CF4526", "Greengrass Corn": "#F2C33C", "Soothing Cacao": "#6E3C22",
    "Rousing Coffee": "#5A3523", "Glossy Avocado": "#A9C95C", "Tasty Mushroom": "#B98A5E", "Large Leek": "#B5C46A", "Plump Pumpkin": "#EE8F2F", "Slowpoke Tail": "#E98AA6", "Snackable Nuts": "#B97B43",
  };

  // ── Dishes, in a 100x100 box ───────────────────────────────────────────────
  const shadow = e(50, 88, 40, 5, "#000", `opacity=".10"`);
  // Ingredients of the dish placed at [x, y, size, turn]
  const put = (names, spots) => spots.map(([x, y, size, turn = 0], i) => {
    const art = INGREDIENTS[names[i % names.length]] || UNKNOWN;
    return `<g transform="translate(${x - size / 2} ${y - size / 2}) rotate(${turn} ${size / 2} ${size / 2}) scale(${size / 24})">${art}</g>`;
  }).join("");
  const plate = e(50, 66, 46, 22, "#fff", `stroke="#CBD6DD" stroke-width="2"`) + e(50, 64, 37, 16, "#EDF2F4");
  const bowl = (color, rim, fill) => p("M8 48h84c0 22-14 38-30 38H38C22 86 8 70 8 48z", color) + e(50, 48, 42, 14, rim) + e(50, 48.500, 37, 11, fill);
  const steam = l("M36 22c-4-5 4-8 0-14M50 18c-4-5 4-8 0-14M64 22c-4-5 4-8 0-14", "#B9C4C9", 2.500, `opacity=".7"`);
  const leaves = p("M14 46c-2-10 8-14 14-10 2-9 14-10 18-4 5-8 17-6 19 2 8-5 20 0 20 12-10 12-60 12-71 0z", "#7CC35A") + p("M24 46c2-8 10-9 14-5 4-7 14-6 16 0 5-5 15-3 17 5-10 7-38 7-47 0z", "#A5DB7B");
  const glass = (fill, top) => p("M28 18h44l-6 64a5 5 0 0 1-5 4.500H39a5 5 0 0 1-5-4.500z", "#EAF4F8", `stroke="#B9CFDA" stroke-width="2"`) + p("M31 32h38l-4.800 48a4 4 0 0 1-4 3.500H39.800a4 4 0 0 1-4-3.500z", fill) + e(50, 32, 19, 4.500, top || fill) + l("M58 34 66 6l8-2", "#F07E9B", 4);
  const mug = fill => l("M72 46c14-4 18 22 0 24", "#F7F3EA", 7) + l("M72 46c14-4 18 22 0 24", "#D8CDB8", 1.200) + p("M22 36h52v36a14 14 0 0 1-14 14H36a14 14 0 0 1-14-14z", "#FFFDF7", `stroke="#D8CDB8" stroke-width="2"`) + e(48, 36, 26, 8, "#F3EBDB") + e(48, 37, 22, 6, fill) + steam;
  const dish = e(50, 80, 44, 9, "#fff", `stroke="#CBD6DD" stroke-width="2"`);

  const SHAPES = {
    plateCurry: (n, t) => plate + p("M14 60c0-16 14-24 26-22 10 2 14 10 12 22-2 10-38 10-38 0z", "#fff", `stroke="#E3E3DC" stroke-width="1.500"`) + l("M22 52l3 2M30 46l3 2M38 50l3 2M27 59l3 1M39 60l3 1", "#D9D9D0", 1.500)
      + p("M42 58c-2-10 10-13 20-12 14 1 26 6 26 15S74 78 58 77c-12-1-15-9-16-19z", t) + e(64, 53, 14, 3, "#fff", `opacity=".22"`) + put(n, [[56, 60, 22], [75, 60, 20, 15], [65, 69, 18, -15]]),
    stew: (n, t) => steam + bowl("#D8694B", "#EE8E72", t) + put(n, [[34, 46, 21], [53, 43, 22, 12], [69, 49, 19, -12]]),
    gratin: (n, t) => p("M6 50h88l-7 28a8 8 0 0 1-8 6H21a8 8 0 0 1-8-6z", "#4F86B5") + e(50, 50, 44, 15, "#7FB0D8") + e(50, 49, 39, 12, t) + e(34, 46, 9, 3, "#C98532", `opacity=".6"`) + e(64, 53, 11, 3, "#C98532", `opacity=".6"`) + put(n, [[33, 46, 19], [52, 42, 21], [70, 47, 18]]) + steam,
    noodles: (n, t) => steam + bowl("#3E5E8C", "#6788B5", t) + l("M20 50c8-8 14 6 24-1s14 7 24 0 8 2 12-2M24 55c8-6 14 4 24-1s16 4 26-1M28 44c8-5 14 4 22 0s14 3 22 0", "#FFF3D2", 4) + put(n, [[36, 44, 18], [54, 41, 20], [70, 47, 17]]) + l("M60 30 94 8M66 34 97 14", "#B4753C", 3),
    naan: (n, t) => dish + p("M46 70C44 46 58 18 78 14c12-2 16 10 12 24-5 18-18 34-30 38-6 2-14 0-14-6z", "#EBC588", `stroke="#C9995A" stroke-width="2"`) + e(72, 34, 6, 4, "#C9995A", `opacity=".6"`) + e(62, 54, 6, 4, "#C9995A", `opacity=".6"`) + p("M8 50h46c0 18-9 28-23 28S8 68 8 50z", "#B9C4C9") + e(31, 50, 23, 8, "#DCE4E8") + e(31, 50, 19, 6, t) + put(n, [[24, 47, 15], [39, 48, 15]]),
    bun: (n, t) => dish + e(50, 56, 36, 25, "#D98C3A") + e(50, 52, 33, 20, "#EDA957") + l("M30 44c6-4 12-5 18-5M58 40c5 1 9 3 13 7", "#FFD9A0", 3) + p("M34 68c8-9 24-9 32 0-6 7-26 7-32 0z", t) + put(n, [[44, 67, 11], [57, 67, 11]]),
    salad: (n) => bowl("#F3EDE1", "#fff", "#8BCB66") + leaves + put(n, [[33, 42, 22], [54, 36, 23, 10], [70, 45, 20, -12], [47, 52, 17]]),
    wrap: (n) => dish + p("M22 76 34 30c2-8 30-8 32 0l12 46c-12 8-44 8-56 0z", "#F0D3A0", `stroke="#CFA768" stroke-width="2"`) + `<g transform="translate(15 2) scale(.7 .62)">${leaves}</g>` + put(n, [[38, 28, 18], [52, 23, 19], [64, 30, 17]]) + p("M24 70 33 40c12 6 24 6 34 0l9 30c-12 9-40 9-52 0z", "#F7E2BB") + l("M38 60l4 2M56 54l4 2M50 68l4 1", "#CFA768", 2),
    chips: (n, t) => dish + p("M8 70 24 34l18 30zM58 64 78 32l14 38zM26 74 48 40l20 34z", "#F2BC4A", `stroke="#D3932A" stroke-width="2" stroke-linejoin="round"`) + p("M30 58h40c0 14-8 22-20 22s-20-8-20-22z", "#6B4B3A") + e(50, 58, 20, 7, "#8A6450") + e(50, 57.500, 17, 5, t) + put(n, [[43, 54, 13], [57, 54, 13]]),
    glass: (n, t) => glass(t) + put(n, [[33, 24, 20, -12], [51, 21, 18]]),
    soda: (n, t) => glass(t) + c(42, 50, 2.500, "#fff", `opacity=".7"`) + c(55, 60, 3, "#fff", `opacity=".7"`) + c(47, 70, 2, "#fff", `opacity=".7"`) + c(58, 45, 2, "#fff", `opacity=".7"`) + r(38, 36, 11, 11, 2, "#fff", `opacity=".55" transform="rotate(15 43 41)"`) + put(n, [[30, 24, 20, -10]]),
    mug: (n, t) => mug(t) + put(n, [[22, 78, 21, -8], [78, 80, 19, 10]]),
    cake: (n, t) => dish + p("M14 44 76 34v36L14 78z", "#F6DDB0") + p("M14 54 76 46v8l-62 7z", t) + p("M14 44C30 28 62 22 76 34l-62 10z", "#FFF8EA") + p("M14 40 76 30v7L14 48z", t) + p("M76 30c8 4 12 10 12 16v26l-12-2z", "#E5C48B") + put(n, [[36, 27, 19], [57, 23, 19]]),
    pie: (n, t) => dish + e(50, 62, 40, 19, "#C98437") + e(50, 56, 38, 16, "#EDB264") + e(50, 55, 31, 12, t) + l("M24 50l46 14M36 44l42 12M30 64l46-16M21 57l38-14M42 67l34-11", "#EDB264", 4.500) + put(n, [[50, 40, 22]]),
    tart: (n, t) => dish + p("M12 54h76l-8 22a6 6 0 0 1-6 4H26a6 6 0 0 1-6-4z", "#D9994B") + e(50, 54, 38, 13, "#EDB264") + e(50, 53, 32, 9.500, t) + put(n, [[34, 48, 18], [52, 44, 20], [68, 49, 17]]),
    sweetPotato: (n, t) => dish + p("M12 62c4-18 30-26 46-20 14 5 32 8 30 20-3 14-70 18-76 0z", "#A8567A") + p("M20 60c6-12 26-17 38-13 10 4 24 7 22 13-4 8-54 11-60 0z", "#FFC84E") + l("M28 58c10-6 22-6 30-2", "#FFE7A3", 3) + put(n.slice(1).length ? n.slice(1) : n, [[78, 40, 22]]) + steam,
    softCake: (n, t) => dish + p("M16 48c0-14 68-14 68 0v22c0 13-68 13-68 0z", "#F9E2A6") + e(50, 46, 34, 11, "#E6B257") + e(42, 43, 12, 3, "#fff", `opacity=".3"`) + put(n, [[40, 36, 18], [59, 37, 18]]),
    malasada: (n) => dish + e(36, 62, 25, 17, "#C77F32") + e(36, 58, 24, 14, "#E5A24F") + e(66, 60, 24, 17, "#C77F32") + e(66, 56, 23, 14, "#EDB264") + [[28, 54], [38, 50], [44, 58], [60, 50], [70, 54], [76, 48], [64, 60]].map(([x, y]) => c(x, y, 1.600, "#fff")).join("") + put(n, [[50, 36, 22]]),
    donuts: (n, t) => dish + [[34, 60], [64, 56]].map(([x, y]) => e(x, y + 3, 24, 16, "#D9994B") + e(x, y - 1, 23, 13.500, t) + e(x, y - 1, 8, 4.500, "#FFF7EA") + l(`M${x - 14} ${y - 4}l3 1M${x + 12} ${y - 6}l2 2M${x - 2} ${y - 10}l3 0M${x + 13} ${y + 4}l3-1`, "#FFD766", 2)).join("") + put(n, [[49, 32, 21]]),
    chocoCake: (n, t) => dish + r(18, 42, 64, 36, 8, t) + p("M18 50c0-12 64-12 64 0 0 8-6 3-8 9s-7 2-10-3-7 8-12 3-6-5-10 1-8 4-10-2-14 2-14-8z", "#FFF3E0") + put(n, [[36, 34, 20], [60, 33, 20]]),
    cookies: (n, t) => dish + [[32, 62, 20], [66, 64, 20], [50, 46, 20]].map(([x, y, s]) => e(x, y, s, s * .72, "#C98437") + e(x, y - 2, s, s * .7, "#E9B266") + c(x - 7, y - 5, 2.400, "#6E3C22") + c(x + 6, y - 2, 2.400, "#6E3C22") + c(x - 1, y + 4, 2.400, "#6E3C22")).join("") + put(n, [[78, 34, 20]]),
    popcorn: () => p("M24 42h52l-7 42a4 4 0 0 1-4 3H35a4 4 0 0 1-4-3z", "#fff") + p("M24 42h10l3 45h-2a4 4 0 0 1-4-3zM45 42h10l-1 45h-8zM66 42h10l-7 42a4 4 0 0 1-4 3h-2z", "#E5533F") + [[28, 38], [40, 32], [52, 36], [64, 31], [73, 38], [34, 24], [47, 20], [59, 22], [50, 10], [84, 20], [16, 22]].map(([x, y], i) => c(x - 4, y, 6, i % 3 ? "#FFF3C4" : "#FFE08A") + c(x + 4, y + 1, 6, "#FFF9E3") + c(x, y - 4, 6, "#FFF3C4")).join(""),
    jelly: (n, t) => p("M26 34h48l-5 40H31z", "#EAF4F8", `stroke="#B9CFDA" stroke-width="2"`) + p("M28 46h44l-3.500 26h-37z", t) + p("M27 38h46l-1 10c-8 4-14-3-22 0s-14 3-22 0z", "#FFF8EA") + r(46, 74, 8, 8, 0, "#D6E5EC") + e(50, 84, 18, 4.500, "#D6E5EC") + put(n, [[41, 30, 20], [59, 31, 19]]),
    flan: (n, t) => dish + p("M28 42h44l10 32c-8 7-56 7-64 0z", "#FFD766") + p("M28 42h44l4 13c-5 5-8-2-13 2s-9 6-14 0-8 3-12 2-9-1-13-4z", "#A8592A") + e(50, 42, 22, 6, "#C97A3A") + put(n, [[50, 30, 22], [86, 66, 18]]),
    layers: (n, t) => dish + r(18, 36, 64, 42, 5, "#F8E3B5") + r(18, 47, 64, 8, 0, t) + r(18, 63, 64, 8, 0, t) + r(18, 32, 64, 9, 4, "#6E3C22") + put(n, [[36, 26, 19], [60, 25, 19]]),
    scones: (n, t) => dish + p("M10 74c-2-20 10-30 23-30s25 10 23 30z", "#E3A552") + p("M14 58c4-12 32-14 38 0-10 5-28 5-38 0z", "#F3C883") + p("M48 76c-2-20 8-28 21-28s23 10 21 28z", "#D9984A") + p("M52 61c4-11 28-12 34 0-9 5-25 5-34 0z", "#EDB96E") + put(n, [[49, 33, 21], [75, 36, 18]]),
    macarons: (n) => dish + [[32, 62, "#8A5A3C"], [66, 64, "#F3A6BC"], [49, 40, "#F7D774"]].map(([x, y, k]) => r(x - 19, y - 14, 38, 14, 8, k) + r(x - 18, y - 2, 36, 6, 2, "#FFF6E6") + r(x - 19, y + 2, 38, 13, 7, k) + e(x - 6, y - 10, 8, 1.800, "#fff", `opacity=".5"`)).join("") + put(n, [[84, 36, 18]]),
    eclair: (n, t) => dish + `<g transform="rotate(-12 50 56)">` + r(10, 48, 80, 26, 13, "#D9994B") + r(14, 57, 72, 7, 3, "#FFF3DC") + r(11, 42, 78, 17, 9, t) + l("M22 46c12 6 18-3 28 2s18-2 28 2", "#FFF3DC", 2.500) + `</g>` + put(n, [[30, 28, 20], [72, 24, 19]]),
    waffles: (n, t) => dish + r(18, 38, 64, 40, 8, "#C98437") + r(18, 33, 64, 40, 8, "#EDB264") + [0, 1, 2].map(i => [0, 1, 2, 3].map(j => r(23 + j * 14.500, 37 + i * 11.500, 11, 8.500, 2, "#D2903F")).join("")).join("") + p("M30 34c10-6 34-6 42 1 4 5-3 7-4 14s-6 5-7-1-7-2-10 2-6 10-9 1-18-9-12-17z", t) + put(n, [[38, 28, 18], [58, 26, 19]]),
    pancakes: (n, t) => dish + [70, 60, 50].map(y => e(50, y + 4, 34, 11, "#C98437") + e(50, y, 34, 11, "#F0C078")).join("") + p("M24 48c6-9 46-9 52 0 3 6-5 5-6 13s-7 7-8-1-9-4-13 0-7 12-11 2-18-7-14-14z", t) + put(n, [[40, 36, 20], [59, 34, 21]]),
    roll: (n, t) => dish + r(28, 36, 58, 42, 20, "#E5B063") + e(34, 57, 22, 21, "#F8E3B5", `stroke="#D9994B" stroke-width="2.500"`) + l("M34 57c0-5 7-4 7 1s-8 9-14 4-3-17 8-17 17 8 14 18", t, 4) + put(n, [[60, 28, 20], [77, 33, 18]]),
  };

  // First match wins; the rest go by type
  const BY_NAME = [
    [/Curry Udon/, "noodles"], [/Naan/, "naan"], [/Curry Bun/, "bun"], [/Gratin/, "gratin"], [/Chowder|Stew/, "stew"],
    [/Wrap/, "wrap"], [/Guacamole/, "chips"],
    [/Soda|Cola/, "soda"], [/Juice|Smoothie/, "glass"], [/Tea\b|Warm Moomoo/, "mug"], [/Apple Pie/, "pie"], [/Sweet Potatoes/, "sweetPotato"], [/Soy Cake/, "softCake"],
    [/Malasada/, "malasada"], [/Donuts/, "donuts"], [/Chocolate Cake/, "chocoCake"], [/Tart/, "tart"], [/Cookies/, "cookies"], [/Popcorn/, "popcorn"], [/Jelly$/, "jelly"], [/Flan/, "flan"],
    [/Tiramisu/, "layers"], [/Scones/, "scones"], [/Macarons/, "macarons"], [/clair/, "eclair"], [/Waffles/, "waffles"], [/Pancakes/, "pancakes"], [/Roll Cake/, "roll"],
  ];
  // Dishes whose color isn't their main ingredient's
  const COLORS = [[/Coffee Jelly|Tiramisu/, "#5A3523"], [/Chocolate|Donuts|clair/, "#6E3C22"], [/Protein Smoothie/, "#B98A6A"], [/Lovely Kiss/, "#F4B6C4"], [/Leaf Tornado/, "#A9C95C"], [/Soda/, "#8FD3EE"], [/Cola/, "#7A3F22"],
    [/Pancakes|Honey Curry/, "#E8961E"], [/Udon/, "#C98032"], [/Gratin/, "#F7DFA0"], [/Guacamole/, "#A9C95C"], [/Perk-Up/, "#B5532C"], [/Ginger Tea|Restorative Tea/, "#D98B2E"], [/Curry Bun|Keema|Naan/, "#B5602A"], [/Roll Cake/, "#F3A0B8"]];

  function shapeOf(recipe) {
    const hit = BY_NAME.find(([re]) => re.test(recipe.name));
    return hit ? hit[1] : recipe.type === "salad" ? "salad" : recipe.type === "dessert" ? "tart" : "plateCurry";
  }
  function colorOf(recipe) {
    const hit = COLORS.find(([re]) => re.test(recipe.name));
    if (hit) return hit[1];
    const main = [...recipe.ingredients].sort((a, b) => b.amount - a.amount)[0];
    const tint = (main && TINT[main.ingredient]) || "#B5703A";
    // Plain curries stay curry-colored unless what they're made of is strong
    return recipe.type === "curry" && /Apple|Honey|Egg|Leek|Soybeans|Potato|Sausage|Mushroom/.test(main?.ingredient || "") && !/Chowder/.test(recipe.name) ? "#B9702F" : tint;
  }

  const wrap = (box, body) => `<svg viewBox="0 0 ${box} ${box}" width="100%" height="100%" aria-hidden="true" focusable="false">${body}</svg>`;
  const ingredient = name => wrap(24, INGREDIENTS[name] || UNKNOWN);
  function dishSvg(recipe) {
    const names = [...recipe.ingredients].sort((a, b) => b.amount - a.amount).map(i => i.ingredient);
    return wrap(100, shadow + SHAPES[shapeOf(recipe)](names.length ? names : [""], colorOf(recipe)));
  }

  root.DishArt = { ingredient, dish: dishSvg, shapeOf, INGREDIENTS };
})(typeof self !== "undefined" ? self : globalThis);
