// Runs the Dream Team search off the page's thread. First message: {game}; then {id, roster, week}.
// It answers twice: the best teams first (partial), then with the other teams for each dish.
importScripts("./formulas.js", "./dreamteam.js");
let game;
onmessage = ({ data }) => {
  if (data.game) { game = data.game; return; }
  try { postMessage({ id: data.id, plan: DreamTeam.plan(game, data.roster, data.week, plan => postMessage({ id: data.id, plan, partial: true })) }); }
  catch (e) { console.error(e); postMessage({ id: data.id, error: true }); }
};
