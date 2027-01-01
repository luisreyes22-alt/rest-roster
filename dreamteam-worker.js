// Runs the Dream Team search off the page's thread. First message: {game}; then {id, roster, week}.
// It answers twice: the best teams first (partial), then with the other teams for each dish.
importScripts("./formulas.js", "./dreamteam.js");
let game;
onmessage = ({ data }) => {
  if (data.game) { game = data.game; return; }
  if (data.raise) { // who to raise, then on how many other islands it helps too
    try {
      const found = DreamTeam.raises(game, data.roster, data.week, found => postMessage({ found, partial: true }));
      postMessage({ found, partial: true });
      postMessage({ found: { ...found, steps: DreamTeam.raisesElsewhere(game, data.roster, data.week, found.steps) } });
    } catch (e) { console.error(e); postMessage({ error: true }); }
    return;
  }
  if (data.check) { // a team they chose themselves
    try { postMessage({ found: DreamTeam.check(game, data.roster, data.week, data.check) }); }
    catch (e) { console.error(e); postMessage({ error: true }); }
    return;
  }
  if (data.dishTeams) { // the best team for every dish of one kind
    try { postMessage({ found: DreamTeam.dishTeams(game, data.roster, data.week, found => postMessage({ found, partial: true })) }); }
    catch (e) { console.error(e); postMessage({ error: true }); }
    return;
  }
  if (data.newcomers) { // what each new Pokemon would bring
    try { postMessage({ found: DreamTeam.newcomers(game, data.roster, data.week, data.newcomers) }); }
    catch (e) { console.error(e); postMessage({ error: true }); }
    return;
  }
  if (data.islandPlan) { // the strongest team on each island, then who to build
    try {
      const found = DreamTeam.islandPlan(game, data.roster, data.week, found => postMessage({ found, partial: true }));
      postMessage({ found });
    } catch (e) { console.error(e); postMessage({ error: true }); }
    return;
  }
  if (data.napPicks) { // who to send to Nap Island
    try { postMessage({ found: { picks: DreamTeam.napPicks(game, data.roster, data.week, Formulas.napGoals) } }); }
    catch (e) { console.error(e); postMessage({ error: true }); }
    return;
  }
  if (data.eventIslands) { // how strong their team is on each island during an event
    try {
      const found = DreamTeam.eventIslands(game, data.roster, data.week, data.eventIslands, found => postMessage({ found, partial: true }));
      postMessage({ found });
    } catch (e) { console.error(e); postMessage({ error: true }); }
    return;
  }
  try { postMessage({ id: data.id, plan: DreamTeam.plan(game, data.roster, data.week, plan => postMessage({ id: data.id, plan, partial: true })) }); }
  catch (e) { console.error(e); postMessage({ id: data.id, error: true }); }
};
