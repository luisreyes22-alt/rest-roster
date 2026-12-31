# AGENTS.md

Guidance for coding agents (Codex, Claude Code and others) working in this repository. CLAUDE.md only points here: edit this file.

## What this is

DrowsyCraft (RestRoster) — a personal, unofficial Progressive Web App companion for the sleep-tracking game Pokemon Sleep. Manage a helper roster, compare investment candidates, and build optimal weekly teams. Everything runs client-side and data persists in `localStorage`; signing in with Google adds optional sync through Firebase. Deployed as a static site on GitHub Pages at https://luisreyes22-alt.github.io/rest-roster/.

## Running the app

React and ReactDOM are loaded from CDN in [index.html](index.html). You edit [app.jsx](app.jsx), but the page runs `app.js`, built from it ahead of time: **after any change to app.jsx, run `npm run build:app`** (esbuild; `npm install` once first). `tests/build.test.cjs` fails while app.js is out of date. Commit both files.

To preview locally, serve the directory root with any static file server (e.g. `npx serve .` or `python -m http.server`) and open `index.html` — opening the file directly (`file://`) will break fetches for `gameData.json`/`species-sprite-ids.json`.

Port 5173 is the usual one: `npx -y serve -l 5173 .`. Two addresses, two sets of data in the browser:
- `http://127.0.0.1:5173` is for tests. Load made-up Pokémon with `node scripts/make-test-roster.cjs` and import `test-roster.json`.
- `http://localhost:5173` and the live site may hold the owner's real Google account and Box, and edits sync to everyone on the Board: look, don't change anything.

`npm run dev` / `npm run build` (Vite, `src/main.jsx`) are an old scaffold, not the app that is deployed.

## Checks

- `npm test` runs everything in `tests/` (Node's own runner, no browser or network needed).
- `npm run test:screens` opens the app in a browser (Playwright; `npx playwright install chromium` once) and checks every screen and the main actions: [tests/screens/](tests/screens/). A new screen goes in its `SCREENS` list.
- GitHub runs both on every pull request (.github/workflows/tests.yml), with `node scripts/check-release.cjs`, which fails when the app's files change and `CACHE_NAME` doesn't.
- After a UI change, look at it in a browser at phone (375 px) and computer (1440 px) widths, in light and dark.
- `git diff` may warn about LF/CRLF on Windows; harmless.

## Publishing

GitHub Pages serves `main`, so merging to main publishes to real users.
1. Show the change running locally and wait for the owner's explicit yes. Never publish without it.
2. For any change to the app's files: `npm run build:app`, bump `CACHE_NAME` in sw.js, and add a dated line to the decision log in docs/ROADMAP.md. Update docs/USER_GUIDE.md if people will notice, and privacy.html (and its date) if what is stored or synced changes.
3. `feature/` or `fix/` branch, PR, wait for its tests to pass, merge, then check that the live files match the repo.
4. Changes to firestore.rules aren't deployed by the merge. Test them in Firebase → Firestore → Rules → Rules Playground, then paste and publish by hand.

## Privacy: this repo is public

- Never commit real people's emails, locations or Pokémon data, nor new names or nicknames of players, test fixtures included. Invent them, and read the added lines before each commit.
- Personal data (official roster, screenshots, scans, project notes) lives in the sibling folder `../drowsycraft-personal`, a private repo. If it's there, read its HANDOFF.md first. Don't copy anything from it here.
- Never print or commit the Firebase service account (GitHub secret `FIREBASE_SERVICE_ACCOUNT`).

## Style

- The app's text is short, plain English; each new text also gets its line in `spanish.txt`. Reply to the owner in Spanish.
- Design tokens only, no hardcoded colors and no emoji as icons (docs/DESIGN_SYSTEM.md).
- Game numbers come from Neroli's Lab or the game itself, never guessed.
- Prefer automatic answers over new settings.

## Data regeneration scripts (Node, run from repo root)

- `node scripts/build-roster.cjs` — regenerates `luis-roster.json` (gitignored, personal data) from `screenshots/_extraction-progress.json` and `screenshots/_extraction-progress-batch2.json`, validated against `gameData.json`. **Never reorder or delete entries in the extraction files** — entry order fixes each pokemon's id (`luis_<index>_<Species>`), which the app's import dedup relies on. Fix bad data in place instead.
- `node scripts/make-test-roster.cjs` — regenerates `test-roster.json` (gitignored): synthetic varied roster for exercising the UI (mixed specialties/natures/levels/shinies).

## Architecture

- **Global game data**: `GAME` (parsed from [gameData.json](gameData.json): species, subskills, natures, main skills, islands, recipes) and `SPRITE_IDS` (from [species-sprite-ids.json](species-sprite-ids.json)) are module-level mutable globals populated by an async fetch in `App()`, not React state — components read them directly (`GAME?.subskills?.[...]`).
- **Scoring model** (`scoreSubskills`, `scoreMainSkill`, `natureMods`, `totalScore`): a weighted formula combining subskill tier × slot-level weight, help frequency, and main-skill curve value, modified by nature multipliers sourced from Neroli's Lab (not guessed — see comments in app.jsx for the exact values). Subskill lock state is always derived live from `pokemon.level` vs slot level (`isSubskillLocked`), never trusted from stored data, since a stored `locked` flag goes stale once a pokemon levels up.
- **Moving around**: `go(view, openId)`, `openSheet` and `goBack` in `App()` keep every screen in the browser history; don't call `setView` directly.
- **Cloud sync** (optional, Firebase project `drowsycraft-eb517`): `useCloud` in app.jsx mirrors the roster and the Dream Team week to Firestore (`users/{uid}/pokemon/{id}` holding each Pokémon's JSON text). What to send/take is pure logic in [sync.js](sync.js) (tested); Firebase calls are in [cloud.js](cloud.js), whose SDK loads only for signed-in people. Who may sync is the `allowed` collection in Firestore (emails live only there, never in the repo); [firestore.rules](firestore.rules) must be pasted into the console when changed. The Board is shared the same way (`useSharedBoard`, `boards/main`): one text, and each change goes on top of what the server has in a transaction (`Sync.mergeChanges`, `Cloud.changeBoard`), plus `weeks/{monday}/scores/{uid}` that everyone in the group reads live; a week closes the Monday after at 4 a.m. in the group's time, UTC-4 on every device (`Sync.revealAt`), and until 4 a.m. a number counts for the day before (`Sync.boardDay`). Only people whose `allowed` document has a `name` are on the Board.
- **Week photos**: [photos.js](photos.js) keeps how the Box, the suggested team and the week were, one per Board week, in `users/{uid}/weeks/{monday}` (private, `useWeekPhotos` in app.jsx). Nothing else keeps them, so don't drop fields.
- **Medals**: [medals.js](medals.js) works out who leads each count and each player's milestones, from the Board and from the totals of each Box, which every signed-in player's app sends to `boards/main/weeks/totals` (`useShareTotals`). Only totals: never send which Pokémon someone has.
- **Events**: [events.json](events.json) holds the game's events, typed from the official news; its fields are explained at the top of [events.js](events.js), which checks each one before using it. The app reads the file again when it opens, so a change to events.json alone needs no build, `CACHE_NAME` bump or decision log line: run `node --test tests/events.test.cjs`, show it and publish it with the owner's yes like anything else.
- **Offline/PWA**: [sw.js](sw.js) is a hand-written cache-first service worker; bump `CACHE_NAME` (e.g. `sleep-optimizer-v90`) whenever cached asset contents change, or clients will keep serving stale files. [manifest.json](manifest.json) defines install metadata.

- **Nightly reminder**: [scripts/board-reminder.cjs](scripts/board-reminder.cjs), run by [.github/workflows/board-reminder.yml](.github/workflows/board-reminder.yml), sends everyone with it on a push at 9 p.m. UTC-4. GitHub starts scheduled runs hours late, so several are scheduled from 1:17 p.m.; one waits for 9 p.m. and notes the day in `boards/main/jobs/reminder`. A manual run is a dry run unless `dry_run` is off; with it off it sends to real phones, so ask first.
- **Board news**: [scripts/board-news.cjs](scripts/board-news.cjs) tells the same people when someone passes them and who won on Monday; it looks every 15 minutes, each run starting the next after the wait timer of the repo's `board-wait` environment, and while the reminder waits. A manual run is a dry run too. Both use [scripts/board-push.cjs](scripts/board-push.cjs), which never prints names: the logs are public.
- **Scanner**: `npm run scan` reads Pokémon from the game on a PC ([scripts/scan/](scripts/scan/)); [scanreader.js](scanreader.js) does it from a recording in the browser. Both share [scanparse.js](scanparse.js).

## Docs

- [docs/ROADMAP.md](docs/ROADMAP.md) — living checkpoint of current state, known debt, and prioritized next features. Update it as decisions change rather than letting it rot; it's the source of truth for "what's next" and "why", not this file.
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) — look and wording rules; read it before changing the UI.
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — user-facing explanation of scoring, ingredients, and import behavior.
