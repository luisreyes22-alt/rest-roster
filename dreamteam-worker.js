// Runs the Dream Team search off the page's thread. First message: {game}; then {id, roster, week}.
importScripts("./formulas.js", "./dreamteam.js");
let game;
onmessage = ({ data }) => {
  if (data.game) { game = data.game; return; }
  try { postMessage({ id: data.id, plan: DreamTeam.plan(game, data.roster, data.week) }); }
  catch (e) { console.error(e); postMessage({ id: data.id, error: true }); }
};
