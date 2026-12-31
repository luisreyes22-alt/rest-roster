// The Spanish layer (spanish.js) with its list (spanish.txt)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r\n/g, "\n");
const LIST = read("spanish.txt");
function load() {
  const box = { window: {}, localStorage: { getItem: () => null }, document: {}, console };
  vm.runInNewContext(read("spanish.js"), box);
  const S = box.window.Spanish, t = S.test(LIST);
  S.keep(JSON.parse(read("gameData.json")));
  return { S, ...t };
}

test("each line has both languages, once, and gives back everything it was given", () => {
  const seen = new Set(), wrong = [];
  for (const line of LIST.trim().split("\n")) {
    const at = line.indexOf(" = "), en = line.slice(0, at), es = line.slice(at + 3), holes = s => (s.match(/\{\w?\}/g) || []).length;
    if (at < 1 || !es.trim() || seen.has(en) || holes(en) !== holes(es)) wrong.push(line);
    seen.add(en);
  }
  assert.deepStrictEqual(wrong, []);
});

test("numbers, names and dates go inside the sentence; the game's names stay", () => {
  const { say } = load();
  assert.strictEqual(say("You're 950,000 behind Ben"), "Estás a 950,000 de Ben");
  assert.strictEqual(say("Raise Pikachu to Lv.\u00a060 as Raichu"), "Sube a Pikachu a Lv.\u00a060 como Raichu");
  assert.strictEqual(say("Dec 28 – Jan 3"), "28 dic – 3 ene");
  assert.strictEqual(say("Thu, Jan 7 – Sat, Jan 9"), "jue 7 ene – sáb 9 ene");
  assert.strictEqual(say("Back at Lv. 30 · +38% Power"), "Vuelve con Lv.\u00a030 · +38% Power");
  assert.strictEqual(say("An estimate. Change the bonus when it goes up."), "Es una estimación. Cambia el bono cuando suba.");
  for (const name of ["Charge Strength S", "Fancy Apple", "Bulbasaur", "Something nobody wrote down"]) assert.strictEqual(say(name), name);
});

test("a sentence with elements in the middle is looked up whole and keeps them", () => {
  const { children } = load(), link = { type: "b" };
  assert.deepStrictEqual([...children([link, " is the number you see in the game."])], [link, " es el número que ves en el juego."]);
  assert.deepStrictEqual([...children(["Show ", 12, " more"])], ["Mostrar 12 más"]);
  assert.deepStrictEqual([...children([link, null, 5])], [link, null, 5]);
});
